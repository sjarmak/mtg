/** Departure LKI and controller-relative death triggers for RTR Death's Presence. */
import { describe, expect, it } from 'vitest';
import type { GameState, ObjectId, ReduceResult } from '@mtg/kernel';
import {
  beginTrace,
  collectTriggers,
  moveObject,
  pendingDecision,
  placeCounters,
  sacrificePermanent,
  scenario,
  settle,
  lookupObject,
  withObjects,
} from '@mtg/kernel';
import { artifact, creature, enchantment, instant, lands, sorcery, SWAMP } from './cards';
import { apply, handOidOf, oidOf, oidsOf } from './helpers';

const DEATHS_PRESENCE = enchantment("Death's Presence", { generic: 5, G: 1 }, [
  {
    kind: 'triggered',
    condition: 'controlledCreatureDies',
    effects: [
      {
        kind: 'putCounters',
        counter: 'plusOnePlusOne',
        count: { kind: 'triggeringCreaturePower' },
        target: { kind: 'targetCreatureYouControl' },
      },
    ],
  },
]);

const VICTIM = creature('Departing Centaur', 3, 3);
const FRIEND = creature('Surviving Saproling', 1, 1);
const ENEMY = creature('Enemy Watchwolf', 3, 3);

function passUntilQuiet(from: ReduceResult): ReduceResult {
  let current = from;
  for (let guard = 0; guard < 40; guard += 1) {
    const decision = pendingDecision(current.state);
    if (decision === null || decision.kind !== 'priority' || current.state.stack.length === 0) return current;
    current = apply(current, { type: 'passPriority', player: decision.player });
  }
  throw new Error("Death's Presence stack did not become quiet");
}

function death(card = VICTIM, controller: 0 | 1 = 0): ReduceResult {
  const start = scenario({
    battlefield: [
      { card: DEATHS_PRESENCE, controller: 0 },
      { card, controller },
      { card: FRIEND, controller: 0 },
      { card: ENEMY, controller: 1 },
    ],
  });
  const victim = oidOf(start.state, card.name);
  const moved = moveObject(beginTrace(start.state), victim, 'graveyard');
  return { state: settle(moved).state, events: [...start.events, ...moved.events] };
}

function triggerEntry(state: GameState): ObjectId {
  const entry = state.stack.find((candidate) => candidate.ability !== null);
  if (entry === undefined) throw new Error('no triggered ability on the stack');
  return entry.oid;
}

function aimAtFriend(fired: ReduceResult): ReduceResult {
  const friend = oidOf(fired.state, FRIEND.name);
  return apply(fired, {
    type: 'chooseTriggerTargets',
    player: 0,
    oid: triggerEntry(fired.state),
    targets: [{ kind: 'permanent', oid: friend }],
  });
}

describe("RTR #121 Death's Presence", () => {
  it('retains departing power and only offers a surviving creature you control', () => {
    const fired = death();
    const decision = pendingDecision(fired.state);
    if (decision?.kind !== 'triggerTargets') throw new Error("Death's Presence did not ask for a target");

    expect(
      decision.options.map((option) => (option.type === 'chooseTriggerTargets' ? option.targets[0] : null)),
    ).toEqual([{ kind: 'permanent', oid: oidOf(fired.state, FRIEND.name) }]);

    const friend = oidOf(fired.state, FRIEND.name);
    const aimed = aimAtFriend(fired);
    const done = passUntilQuiet(aimed);
    expect(lookupObject(done.state.objects, friend)?.counters.plusOnePlusOne).toBe(3);
  });

  it('does not fire for an opposing creature or a noncreature departure', () => {
    expect(death(VICTIM, 1).state.stack).toHaveLength(0);
    expect(death(artifact('Departing Relic', { generic: 2 }), 0).state.stack).toHaveLength(0);
  });

  it('fires for zero departing power without treating it as absent', () => {
    const fired = death(creature('Departing Zero', 0, 2));
    const friend = oidOf(fired.state, FRIEND.name);
    const done = passUntilQuiet(aimAtFriend(fired));
    expect(lookupObject(done.state.objects, friend)?.counters.plusOnePlusOne ?? 0).toBe(0);
  });

  it('retains negative layered power without treating it as absent', () => {
    const withering = enchantment('Withering Field', {}, [
      {
        kind: 'static',
        scope: 'creaturesYouControl',
        subtype: null,
        modification: { kind: 'statBonus', power: -2, toughness: 0 },
      },
    ]);
    const start = scenario({
      battlefield: [
        { card: DEATHS_PRESENCE, controller: 0 },
        { card: withering, controller: 0 },
        { card: creature('Departing Negative', 1, 2), controller: 0 },
        { card: FRIEND, controller: 0 },
      ],
    });
    const victim = oidOf(start.state, 'Departing Negative');
    const fired = settle(moveObject(beginTrace(start.state), victim, 'graveyard'));
    expect(collectTriggers(fired, 0)[0]?.triggeringCreaturePower).toBe(-1);
    expect(pendingDecision(fired.state)?.kind).toBe('triggerTargets');
  });

  it('uses last-known controller rather than card owner', () => {
    const start = scenario({
      battlefield: [
        { card: DEATHS_PRESENCE, controller: 0 },
        { card: VICTIM, controller: 0 },
        { card: FRIEND, controller: 0 },
      ],
    });
    const victim = oidOf(start.state, VICTIM.name);
    const object = lookupObject(start.state.objects, victim);
    if (object === undefined) throw new Error('missing controlled victim');
    const controlledState: GameState = {
      ...start.state,
      objects: withObjects(start.state.objects, { [victim]: { ...object, owner: 1 } }),
    };
    const moved = moveObject(beginTrace(controlledState), victim, 'graveyard');
    const fired = settle(moved);
    expect(pendingDecision(fired.state)?.kind).toBe('triggerTargets');
  });

  it('creates one trigger with distinct retained power for each death in one scan', () => {
    const larger = creature('Departing Rhino', 5, 5);
    const start = scenario({
      battlefield: [
        { card: DEATHS_PRESENCE, controller: 0 },
        { card: VICTIM, controller: 0 },
        { card: larger, controller: 0 },
        { card: FRIEND, controller: 0 },
      ],
    });
    const first = moveObject(beginTrace(start.state), oidOf(start.state, VICTIM.name), 'graveyard');
    const second = moveObject(first, oidOf(first.state, larger.name), 'graveyard');
    expect(
      collectTriggers(second, 0)
        .filter((trigger) => trigger.condition === 'controlledCreatureDies')
        .map((trigger) => trigger.triggeringCreaturePower),
    ).toEqual([3, 5]);
  });

  it('still resolves after its source leaves and does not follow a blinked target', () => {
    const fired = death();
    const friend = oidOf(fired.state, FRIEND.name);
    const aimed = aimAtFriend(fired);
    const source = oidOf(aimed.state, DEATHS_PRESENCE.name);
    const sourceGone = moveObject(beginTrace(aimed.state), source, 'graveyard');
    const friendGone = moveObject(sourceGone, friend, 'graveyard');
    const friendReturned = moveObject(friendGone, friend, 'battlefield');
    const done = passUntilQuiet({
      state: friendReturned.state,
      events: [...aimed.events, ...friendReturned.events],
    });

    expect(lookupObject(done.state.objects, friend)?.counters.plusOnePlusOne ?? 0).toBe(0);
  });
});

/**
 * CR 603.10a: "whenever a creature you control dies" looks back in time, so a
 * creature that prints it sees its own death (#355). Forge's script for the
 * same condition names `Creature.YouCtrl` with no `Other`, so the two engines
 * now agree.
 */
describe('a creature that prints "a creature you control dies" (CR 603.10a)', () => {
  const MOURNER = creature('Grieving Captain', 2, 2, {
    abilities: [
      {
        kind: 'triggered',
        condition: 'controlledCreatureDies',
        effects: [{ kind: 'gainLife', amount: 1, target: { kind: 'noTarget' } }],
      },
    ],
  });

  function ownTriggers(events: ReduceResult['events'], source: ObjectId): number {
    return events.filter(
      (event) =>
        event.type === 'abilityTriggered' &&
        event.source === source &&
        event.condition === 'controlledCreatureDies',
    ).length;
  }

  it.each(['destroyed', 'sacrificed'] as const)('triggers on its own death when %s', (how) => {
    const start = scenario({
      battlefield: [
        { card: MOURNER, controller: 0 },
        { card: FRIEND, controller: 0 },
      ],
    });
    const mourner = oidOf(start.state, MOURNER.name);
    const moved =
      how === 'sacrificed'
        ? sacrificePermanent(beginTrace(start.state), mourner, 0)
        : moveObject(beginTrace(start.state), mourner, 'graveyard');
    const settled = settle(moved);
    expect(ownTriggers(settled.events, mourner)).toBe(1);
    const done = passUntilQuiet({ state: settled.state, events: settled.events });
    expect(done.state.players[0].life).toBe(21);
  });

  it('still triggers for another creature you control, and not for an opposing one', () => {
    const start = scenario({
      battlefield: [
        { card: MOURNER, controller: 0 },
        { card: FRIEND, controller: 0 },
        { card: ENEMY, controller: 1 },
      ],
    });
    const mourner = oidOf(start.state, MOURNER.name);
    const friendDied = settle(
      moveObject(beginTrace(start.state), oidOf(start.state, FRIEND.name), 'graveyard'),
    );
    expect(ownTriggers(friendDied.events, mourner)).toBe(1);
    const enemyDied = settle(
      moveObject(beginTrace(start.state), oidOf(start.state, ENEMY.name), 'graveyard'),
    );
    expect(ownTriggers(enemyDied.events, mourner)).toBe(0);
  });

  /** Every "creature you control dies" trigger the two copies raised, together. */
  function captainTriggers(events: ReduceResult['events']): number {
    return events.filter(
      (event) => event.type === 'abilityTriggered' && event.condition === 'controlledCreatureDies',
    ).length;
  }

  // #365: a sweep moves its members one at a time, and a copy that left first
  // used to miss every death after its own.
  it('sees every creature that dies in the same sweep, itself and the ones after it', () => {
    const wrath = sorcery(
      'Even Ground',
      [
        {
          kind: 'destroyPermanent',
          scope: 'allPermanents',
          scopeFilter: { cardTypes: ['creature'] },
          target: { kind: 'noTarget' },
        },
      ],
      { generic: 1, B: 1 },
    );
    const start = scenario({
      battlefield: [
        { card: MOURNER, controller: 0 },
        { card: MOURNER, controller: 0 },
        { card: FRIEND, controller: 0 },
        ...lands(SWAMP, 2).map((card) => ({ card, controller: 0 as const })),
      ],
      hands: [[wrath], []],
    });
    const cast = apply(start, {
      type: 'castSpell',
      player: 0,
      oid: handOidOf(start.state, 0, wrath.name),
      targets: [null],
    });
    const swept = apply(apply(cast, { type: 'passPriority', player: 0 }), {
      type: 'passPriority',
      player: 1,
    });
    expect(oidsOf(swept.state, MOURNER.name)).toEqual([]);
    // Two sources, three deaths each.
    expect(captainTriggers(swept.events)).toBe(6);
    expect(passUntilQuiet(swept).state.players[0].life).toBe(26);
  });

  it('sees both deaths of one state-based pass', () => {
    const start = scenario({
      battlefield: [
        { card: MOURNER, controller: 0, damage: 2 },
        { card: MOURNER, controller: 0, damage: 2 },
      ],
    });
    expect(oidsOf(start.state, MOURNER.name)).toEqual([]);
    expect(captainTriggers(start.events)).toBe(4);
    expect(passUntilQuiet(start).state.players[0].life).toBe(24);
  });

  it('does not see a death that happens after its own, in a separate event', () => {
    const start = scenario({
      battlefield: [
        { card: MOURNER, controller: 0 },
        { card: MOURNER, controller: 0 },
      ],
    });
    const [first, second] = oidsOf(start.state, MOURNER.name);
    if (first === undefined || second === undefined)
      throw new Error('both copies should be on the battlefield');
    const firstDied = settle(moveObject(beginTrace(start.state), first, 'graveyard'));
    const secondDied = settle(moveObject(beginTrace(firstDied.state), second, 'graveyard'));
    // The first death is seen by both copies, the second only by itself.
    expect(captainTriggers([...firstDied.events, ...secondDied.events])).toBe(3);
  });
});

describe('controlled creature deaths retain last-known toughness', () => {
  const watcher = enchantment('Departing Toughness Watcher', {}, [
    {
      kind: 'triggered',
      condition: 'controlledCreatureDies',
      effects: [
        {
          kind: 'gainLife',
          amount: { kind: 'triggeringCreatureToughness' },
          target: { kind: 'noTarget' },
        },
      ],
    },
  ]);
  const removal = instant(
    'Departure Removal',
    [{ kind: 'destroyPermanent', target: { kind: 'targetCreature' } }],
    {},
  );

  function destroyed(seat: 0 | 1, toughness: number, counters: number, controller: 0 | 1): ReduceResult {
    const victim = creature('Departing Toughness Subject', 1, toughness);
    const start = scenario({
      active: seat,
      life: [19, 27],
      battlefield: [
        { card: watcher, controller: seat },
        { card: victim, controller },
      ],
      hands: seat === 0 ? [[removal], []] : [[], [removal]],
    });
    const oid = oidOf(start.state, victim.name);
    const grown = placeCounters(beginTrace(start.state), oid, 'plusOnePlusOne', counters);
    const cast = apply(
      { state: grown.state, events: [...start.events, ...grown.events] },
      {
        type: 'castSpell',
        player: seat,
        oid: handOidOf(start.state, seat, removal.name),
        targets: [{ kind: 'permanent', oid }],
      },
    );
    const done = passUntilQuiet(cast);
    expect(lookupObject(done.state.objects, oid)?.zone).toBe('graveyard');
    expect(done.state.stack).toHaveLength(0);
    return done;
  }

  it.each([0, 1] as const)(
    'gains the dying creature’s toughness after a real destroy spell from seat %s',
    (seat) => {
      const done = destroyed(seat, 3, 2, seat);
      expect(done.state.players[seat].life).toBe((seat === 0 ? 19 : 27) + 5);
      expect(done.state.players[1 - seat]?.life).toBe(seat === 0 ? 27 : 19);
      expect(done.events.filter((event) => event.type === 'abilityTriggered')).toHaveLength(1);
    },
  );

  it('bounded exhaustive: life gain is printed toughness plus counters only for the watcher’s controlled deaths', () => {
    for (const seat of [0, 1] as const)
      for (const controller of [0, 1] as const)
        for (const toughness of [1, 2, 4, 7])
          for (const counters of [0, 1, 3]) {
            const done = destroyed(seat, toughness, counters, controller);
            const gain = seat === controller ? toughness + counters : 0;
            expect(done.state.players[seat].life).toBe((seat === 0 ? 19 : 27) + gain);
            expect(done.state.players[1 - seat]?.life).toBe(seat === 0 ? 27 : 19);
          }
  }, 120_000);

  it('retains the layered toughness after sacrificing the creature and losing the toughness bonus source', () => {
    const bonus = enchantment('Departing Toughness Field', {}, [
      {
        kind: 'static',
        scope: 'creaturesYouControl',
        subtype: null,
        modification: { kind: 'statBonus', power: 0, toughness: 4 },
      },
    ]);
    const start = scenario({
      battlefield: [
        { card: watcher, controller: 0 },
        { card: bonus, controller: 0 },
        { card: VICTIM, controller: 0 },
      ],
    });
    const died = settle(sacrificePermanent(beginTrace(start.state), oidOf(start.state, VICTIM.name), 0));
    const fieldGone = moveObject(beginTrace(died.state), oidOf(died.state, bonus.name), 'graveyard');
    const done = passUntilQuiet({ state: fieldGone.state, events: [...died.events, ...fieldGone.events] });
    expect(done.state.players[0].life).toBe(27);
    expect(done.state.players[1].life).toBe(20);
  });
});
