import { describe, expect, it } from 'vitest';
import type { AbilityInput, Card, Effect } from '@mtg/dsl';
import type { GameState, PlayerId, ReduceResult } from '@mtg/kernel';
import { beginTrace, moveObject, pendingDecision, powerOf, scenario, toughnessOf } from '@mtg/kernel';
import { creature, FOREST, lands } from './cards';
import { apply, oidOf } from './helpers';

const OTHERS = (power: number, toughness: number): Effect => ({
  kind: 'pumpUntilEndOfTurn',
  power,
  toughness,
  scope: 'permanentsYouControl',
  scopeFilter: { cardTypes: ['creature'] },
  excludeSource: true,
  target: { kind: 'noTarget' },
});

const ACTIVATED = (power: number, toughness: number): AbilityInput => ({
  kind: 'activated',
  cost: { mana: {}, tapSelf: true },
  effects: [OTHERS(power, toughness)],
});

const ENTERS = (power: number, toughness: number): AbilityInput => ({
  kind: 'triggered',
  condition: 'selfEnters',
  effects: [OTHERS(power, toughness)],
});

const other = (seat: PlayerId): PlayerId => (seat === 0 ? 1 : 0);

function board(caster: PlayerId, source: Card, hand: readonly Card[] = []): ReduceResult {
  const start = scenario({
    active: caster,
    turn: 4,
    battlefield: [
      ...(hand.length === 0 ? [{ card: source, controller: caster }] : []),
      { card: creature('Grizzly Bears', 2, 2), controller: caster },
      { card: creature('Hill Giant', 3, 3), controller: caster },
      { card: creature('Llanowar Elves', 1, 1), controller: other(caster) },
      ...lands(FOREST, 4).map((card) => ({ card, controller: caster })),
    ],
    hands: caster === 0 ? [hand, []] : [[], hand],
  });
  return { state: start.state, events: [...start.events] };
}

function settle(current: ReduceResult): ReduceResult {
  let result = current;
  for (let guard = 0; guard < 8 && result.state.stack.length > 0; guard += 1) {
    const decision = pendingDecision(result.state);
    if (decision === null || decision.kind !== 'priority') break;
    result = apply(result, { type: 'passPriority', player: decision.player });
  }
  return result;
}

const stats = (state: GameState, name: string) => {
  const oid = oidOf(state, name);
  return [powerOf(state, oid), toughnessOf(state, oid)];
};

describe('other creatures you control get an until-end-of-turn pump', () => {
  it.each([0, 1] as const)(
    'an activated sweep spares its source and the opponent (caster seat %i)',
    (caster) => {
      const source = creature('Swift Cavalier', 2, 3, { abilities: [ACTIVATED(1, 1)] });
      const start = board(caster, source);
      const done = settle(
        apply(start, {
          type: 'activateAbility',
          player: caster,
          oid: oidOf(start.state, 'Swift Cavalier'),
          abilityIndex: 0,
          targets: [null],
          sacrifices: [],
        }),
      ).state;
      expect(stats(done, 'Swift Cavalier')).toEqual([2, 3]);
      expect(stats(done, 'Grizzly Bears')).toEqual([3, 3]);
      expect(stats(done, 'Hill Giant')).toEqual([4, 4]);
      expect(stats(done, 'Llanowar Elves')).toEqual([1, 1]);
    },
  );

  it.each([0, 1] as const)(
    'an enters trigger pumps what is already there but not the entering creature (caster seat %i)',
    (caster) => {
      const source = creature('Swift Cavalier', 2, 3, { cost: { G: 1 }, abilities: [ENTERS(0, 1)] });
      const start = board(caster, source, [source]);
      const cast = apply(start, {
        type: 'castSpell',
        player: caster,
        oid: start.state.players[caster].hand[0]!,
        targets: [],
      });
      const done = settle(cast).state;
      expect(stats(done, 'Swift Cavalier')).toEqual([2, 3]);
      expect(stats(done, 'Grizzly Bears')).toEqual([2, 3]);
      expect(stats(done, 'Hill Giant')).toEqual([3, 4]);
      expect(stats(done, 'Llanowar Elves')).toEqual([1, 1]);
    },
  );

  it('property: every pump size pumps exactly the other creatures, in both seats', () => {
    let checked = 0;
    for (const caster of [0, 1] as const)
      for (let power = 0; power <= 3; power += 1)
        for (let toughness = 0; toughness <= 3; toughness += 1) {
          if (power === 0 && toughness === 0) continue;
          const source = creature('Swift Cavalier', 2, 3, { abilities: [ACTIVATED(power, toughness)] });
          const start = board(caster, source);
          const done = settle(
            apply(start, {
              type: 'activateAbility',
              player: caster,
              oid: oidOf(start.state, 'Swift Cavalier'),
              abilityIndex: 0,
              targets: [null],
              sacrifices: [],
            }),
          ).state;
          expect(stats(done, 'Swift Cavalier')).toEqual([2, 3]);
          expect(stats(done, 'Grizzly Bears')).toEqual([2 + power, 2 + toughness]);
          expect(stats(done, 'Hill Giant')).toEqual([3 + power, 3 + toughness]);
          expect(stats(done, 'Llanowar Elves')).toEqual([1, 1]);
          checked += 1;
        }
    expect(checked).toBe(30);
  });

  it.each([0, 1] as const)(
    'treats a source that left and came back before resolution as another creature (caster seat %i)',
    (caster) => {
      const source = creature('Swift Cavalier', 2, 3, { abilities: [ACTIVATED(1, 1)] });
      const start = board(caster, source);
      const oid = oidOf(start.state, 'Swift Cavalier');
      const activated = apply(start, {
        type: 'activateAbility',
        player: caster,
        oid,
        abilityIndex: 0,
        targets: [null],
        sacrifices: [],
      });
      const bounced = moveObject(beginTrace(activated.state), oid, 'hand');
      const returned = moveObject(bounced, oid, 'battlefield', { controller: caster });
      const done = settle({ state: returned.state, events: activated.events }).state;
      expect(stats(done, 'Grizzly Bears')).toEqual([3, 3]);
      expect(stats(done, 'Swift Cavalier')).toEqual([3, 4]);
    },
  );

  it.each([0, 1] as const)(
    'leaves a source that stayed alone in its own sweep (caster seat %i)',
    (caster) => {
      const source = creature('Swift Cavalier', 2, 3, { abilities: [ACTIVATED(1, 1)] });
      const start = board(caster, source);
      const oid = oidOf(start.state, 'Swift Cavalier');
      const activated = apply(start, {
        type: 'activateAbility',
        player: caster,
        oid,
        abilityIndex: 0,
        targets: [null],
        sacrifices: [],
      });
      const done = settle(activated).state;
      expect(stats(done, 'Swift Cavalier')).toEqual([2, 3]);
    },
  );

  it.each([0, 1] as const)(
    'treats an entering source that left and came back under its own trigger as another creature (caster seat %i)',
    (caster) => {
      const source = creature('Swift Cavalier', 2, 3, { cost: { G: 1 }, abilities: [ENTERS(0, 1)] });
      const start = board(caster, source, [source]);
      let current = apply(start, {
        type: 'castSpell',
        player: caster,
        oid: start.state.players[caster].hand[0]!,
        targets: [],
      });
      current = apply(current, { type: 'passPriority', player: caster });
      current = apply(current, { type: 'passPriority', player: other(caster) });
      expect(current.state.stack).toHaveLength(1);
      const oid = oidOf(current.state, 'Swift Cavalier');
      const bounced = moveObject(beginTrace(current.state), oid, 'hand');
      const returned = moveObject(bounced, oid, 'battlefield', { controller: caster });
      const done = settle({ state: returned.state, events: current.events }).state;
      expect(stats(done, 'Swift Cavalier')).toEqual([2, 4]);
      expect(stats(done, 'Grizzly Bears')).toEqual([2, 3]);
    },
  );
});
