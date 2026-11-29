/**
 * CR 701.20, exile, in the kernel.
 *
 * `exileTarget` is `destroyPermanent`'s arm with one word changed, so the tests
 * worth writing are the ones about what that word costs and what it does not.
 * Three of the four below are about consequences nobody wrote code for: no
 * death trigger, an exiled token that stays put, and the continuous effect a
 * leaving permanent drops. All three are `moveObject`'s doing, and all three
 * would be silent if they broke — a death trigger that fired anyway is a set
 * whose central mechanic has no answer, and that is the reason this primitive
 * exists.
 */
import { describe, expect, it } from 'vitest';
import { parseCard, type Ability } from '@mtg/dsl';
import type { Action, GameState, Target } from '@mtg/kernel';
import {
  playerOf,
  reduce,
  reduceAll,
  scenario,
  lookupObject,
  pendingDecision,
  legalActions,
} from '@mtg/kernel';
import { creature, instant, PLAINS, sorcery } from './cards';

function pass(state: GameState): Action {
  const priority = state.turn.priority;
  if (priority === null) throw new Error('nobody has priority');
  return { type: 'passPriority', player: priority };
}

/** Casts the only card in player 0's hand and lets it resolve. */
function castAndResolve(start: GameState, targets: readonly (Target | null)[]): GameState {
  const oid = playerOf(start, 0).hand[0] ?? '';
  const cast = reduce(start, { type: 'castSpell', player: 0, oid, targets });
  return reduceAll(cast.state, [pass(cast.state), { type: 'passPriority', player: 1 }]).state;
}

function oidNamed(state: GameState, name: string): string {
  const found = state.battlefield.find((oid) => lookupObject(state.objects, oid)?.card.name === name);
  if (found === undefined) throw new Error(`no battlefield object named ${name}`);
  return found;
}

function plains(count: number, controller: 0 | 1): { card: typeof PLAINS; controller: 0 | 1 }[] {
  return Array.from({ length: count }, () => ({ card: PLAINS, controller }));
}

function banish(): ReturnType<typeof sorcery> {
  return sorcery('Banish to the Void', [{ kind: 'exileTarget', target: { kind: 'targetCreature' } }], {
    generic: 2,
    W: 1,
  });
}

describe('exile', () => {
  it.each([
    [0, 'bounce'],
    [1, 'bounce'],
    [0, 'early'],
    [1, 'early'],
    [0, 'sweep'],
    [1, 'sweep'],
    [0, 'sweep-choice'],
    [1, 'sweep-choice'],
  ] as const)('handles source departure for seat %d (%s)', (player, departure) => {
    const opponent = player === 0 ? 1 : 0;
    const early = departure === 'early';
    const choice = departure === 'sweep-choice';
    const sweep = departure === 'sweep' || choice;
    const keeper = creature('Vault Keeper', 2, 2, {
      abilities: [
        {
          kind: 'triggered',
          condition: 'selfEnters',
          effects: [
            {
              kind: 'exileTarget',
              target: { kind: 'targetCreatureOpponentControls' },
              returnWhenSourceLeaves: true,
            },
          ],
        },
        ...(choice
          ? ([
              {
                kind: 'triggered',
                condition: 'selfDies',
                effects: [{ kind: 'drawCards', count: 1, target: { kind: 'noTarget' } }],
              },
            ] satisfies Ability[])
          : []),
      ],
    });
    const removal = instant(
      'Vault Breaker',
      sweep
        ? [
            {
              kind: 'destroyPermanent',
              target: { kind: 'noTarget' },
              scope: 'allPermanents',
              scopeFilter: { cardTypes: ['creature'] },
            },
          ]
        : [{ kind: 'returnToHand', target: { kind: 'targetCreature' } }],
    );
    const captive = creature('Vault Captive', 3, 3);
    const observer = creature('Vault Observer', 4, 4);
    const spellHand = sweep ? [keeper, observer] : [keeper];
    let { state } = scenario({
      active: player,
      battlefield: [
        ...plains(2, player),
        ...plains(1, opponent),
        {
          card: choice
            ? parseCard({ ...captive, entryReplacement: { kind: 'entersAsCopyOfCreature' } })
            : captive,
          controller: opponent,
        },
      ],
      hands: player === 0 ? [spellHand, [removal]] : [[removal], spellHand],
    });
    const source = playerOf(state, player).hand[0]!;
    const victim = oidNamed(state, captive.name);
    const resolveTop = (current: GameState): GameState => {
      const first = reduce(current, pass(current)).state;
      return reduce(first, pass(first)).state;
    };
    state = resolveTop(reduce(state, { type: 'castSpell', player, oid: source, targets: [] }).state);
    const decision = pendingDecision(state);
    if (decision?.kind !== 'triggerTargets')
      throw new Error('expected the exile trigger to ask for a target');
    state = reduce(state, {
      type: 'chooseTriggerTargets',
      player,
      oid: decision.oid,
      targets: [{ kind: 'permanent', oid: victim }],
    }).state;
    if (!early) {
      state = resolveTop(state);
      expect(state.exile).toContain(victim);
    }
    if (sweep) {
      state = resolveTop(
        reduce(state, { type: 'castSpell', player, oid: playerOf(state, player).hand[0]!, targets: [] })
          .state,
      );
    }
    state = reduce(state, pass(state)).state;
    const remove = legalActions(state).find(
      (move) =>
        move.type === 'castSpell' &&
        (sweep || move.targets.some((aim) => aim?.kind === 'permanent' && aim.oid === source)),
    );
    if (!remove) throw new Error('expected a legal source removal');
    state = reduce(state, remove).state;
    state = reduce(state, pass(state)).state;
    const resolved = reduce(state, pass(state));
    state = resolved.state;
    if (choice) {
      expect(state.exile).toContain(victim);
      expect(state.stack).toHaveLength(0);
      const entry = pendingDecision(state);
      expect(entry).toMatchObject({ kind: 'entryCopy', player: opponent });
      if (entry?.kind !== 'entryCopy') throw new Error('expected return copy choice');
      state = reduce(state, entry.options[0]!).state;
      expect(state.stack).toHaveLength(1);
      state = resolveTop(state);
      expect(playerOf(state, player).hand).toHaveLength(1);
    } else if (sweep) {
      expect(playerOf(state, player).graveyard).toContain(source);
      expect(
        resolved.events.filter((event) => event.type === 'zoneChanged').map(({ from, to }) => [from, to]),
      ).toEqual([
        ['battlefield', 'graveyard'],
        ['battlefield', 'graveyard'],
        ['exile', 'battlefield'],
        ['stack', 'graveyard'],
      ]);
    } else expect(playerOf(state, player).hand).toContain(source);
    expect(state.battlefield).toContain(victim);
    if (early) state = resolveTop(state);
    expect(state.exile).not.toContain(victim);
    expect(state.stack).toHaveLength(0);
    expect(lookupObject(state.objects, victim)?.incarnation ?? 0).toBe(early ? 0 : 2);
  });

  it('puts the creature in exile rather than in a graveyard', () => {
    const bear = creature('Void Bear', 2, 2, { cost: { generic: 1, G: 1 } });
    const start = scenario({
      battlefield: [...plains(3, 0), { card: bear, controller: 1 }],
      hands: [[banish()], []],
    });
    const victim = oidNamed(start.state, 'Void Bear');
    const after = castAndResolve(start.state, [{ kind: 'permanent', oid: victim }]);

    expect(after.exile).toContain(victim);
    expect(lookupObject(after.objects, victim)?.zone).toBe('exile');
    expect(after.battlefield).not.toContain(victim);
    expect(playerOf(after, 1).graveyard).not.toContain(victim);
  });

  /**
   * The reason the primitive exists. `selfDies` is derived from a
   * battlefield-to-graveyard move and from nothing else (`triggers.ts`), so a
   * creature exiled instead of destroyed never dies and its drop never happens.
   * the flagship set's economy is built on that trigger, which makes this the
   * one removal spell that does not pay the opponent on the way past.
   */
  it('does not fire a death trigger, because nothing died', () => {
    const dropper = creature('Void Hollow', 2, 2, {
      cost: { generic: 1, B: 1 },
      abilities: [
        {
          kind: 'triggered',
          condition: 'selfDies',
          effects: [{ kind: 'drawCards', count: 1, target: { kind: 'noTarget' } }],
        },
      ],
    });
    const start = scenario({
      battlefield: [...plains(3, 0), { card: dropper, controller: 1 }],
      hands: [[banish()], []],
    });
    const victim = oidNamed(start.state, 'Void Hollow');
    const before = playerOf(start.state, 1).hand.length;
    const after = castAndResolve(start.state, [{ kind: 'permanent', oid: victim }]);

    expect(lookupObject(after.objects, victim)?.zone).toBe('exile');
    expect(after.stack).toHaveLength(0);
    expect(playerOf(after, 1).hand).toHaveLength(before);
  });

  /**
   * CR 111.7 / 704.5d. A token that leaves the battlefield ceases to exist, and
   * the state-based action that ends it skips exile deliberately (`sba.ts`):
   * a token there has nowhere further to go, and sweeping it again is a pass
   * that reports a change and moves nothing, which is how that loop misses its
   * fixed point and throws. So an exiled token stays an object in exile.
   */
  it('leaves an exiled token sitting in exile rather than sweeping it again', () => {
    const spirit = creature('Void Spirit', 1, 1);
    const start = scenario({
      battlefield: [...plains(3, 0), { card: spirit, controller: 1, token: true }],
      hands: [[banish()], []],
    });
    const victim = oidNamed(start.state, 'Void Spirit');
    const after = castAndResolve(start.state, [{ kind: 'permanent', oid: victim }]);

    expect(lookupObject(after.objects, victim)?.zone).toBe('exile');
    expect(after.exile).toContain(victim);
  });

  /**
   * CR 604.3: a printed static exists exactly while its source is on the
   * battlefield, and `moveObject` drops the effect on every zone change rather
   * than on a destruction. The anthem's beneficiary shrinking is what proves
   * the exile went through the same choke point.
   */
  it('ends the static ability the exiled permanent had registered', () => {
    const lord = creature('Void Warden', 2, 2, {
      cost: { generic: 2, W: 1 },
      abilities: [
        {
          kind: 'static',
          scope: 'otherCreaturesYouControl',
          subtype: null,
          modification: { kind: 'statBonus', power: 2, toughness: 2 },
        },
      ],
    });
    const bear = creature('Void Cub', 1, 1);
    const start = scenario({
      battlefield: [...plains(3, 0), { card: lord, controller: 1 }, { card: bear, controller: 1 }],
      hands: [[banish()], []],
    });
    const warden = oidNamed(start.state, 'Void Warden');
    const cub = oidNamed(start.state, 'Void Cub');
    expect(start.state.continuous).toHaveLength(1);

    const after = castAndResolve(start.state, [{ kind: 'permanent', oid: warden }]);
    expect(lookupObject(after.objects, warden)?.zone).toBe('exile');
    expect(after.continuous).toHaveLength(0);
    expect(lookupObject(after.objects, cub)?.card.power).toBe(1);
  });
});
