/**
 * Falkenrath Aristocrat (DKA): "Sacrifice a creature: This creature gains
 * indestructible until end of turn. If the sacrificed creature was a Human, put a
 * +1/+1 counter on this creature."
 *
 * CR 602.2 pays the sacrifice as the ability is activated, so the creature is
 * gone when the ability resolves. CR 608.2h makes "was a Human" a question about
 * what it last was on the battlefield, changeling (CR 702.73a) included. Each
 * expectation is worked out from the printed text and those rules.
 */
import { describe, expect, it } from 'vitest';
import { parseCard } from '@mtg/dsl';
import type { CardInput } from '@mtg/dsl';
import {
  counterCount,
  getObject,
  hasKeywordAbility,
  legalActions,
  pendingDecision,
  reduce,
  scenario,
  lookupObject,
} from '@mtg/kernel';
import type { Action, GameState, ObjectId, ReduceResult } from '@mtg/kernel';
import { creature } from './cards';
import { oidOf } from './helpers';

const ARISTOCRAT = parseCard({
  kind: 'creature',
  id: 'dka-falkenrath-aristocrat-kernel',
  name: 'Falkenrath Aristocrat',
  rarity: 'mythic',
  set: { code: 'DKA', collectorNumber: 1 },
  manaCost: { generic: 2, B: 1, R: 1 },
  colors: ['B', 'R'],
  subtypes: ['Vampire', 'Noble'],
  keywords: ['flying', 'haste'],
  keywordAbilities: [],
  power: 4,
  toughness: 1,
  abilities: [
    {
      kind: 'activated',
      cost: {
        mana: { generic: 0, W: 0, U: 0, B: 0, R: 0, G: 0, hasX: false },
        tapSelf: false,
        sacrificeSelf: false,
        sacrificeMatching: { count: 1, filter: { cardTypes: ['creature'] } },
      },
      effects: [
        { kind: 'grantKeywordUntilEndOfTurn', keyword: 'indestructible', target: { kind: 'selfCreature' } },
        {
          kind: 'putCounters',
          counter: 'plusOnePlusOne',
          count: 1,
          target: { kind: 'selfCreature' },
          onlyIfPaidSacrificeHadSubtype: 'Human',
        },
      ],
      printedSourceReference: 'thisCreature',
    },
  ],
} as unknown as CardInput);

const PEASANT = creature('Fodder Peasant', 1, 1, { subtypes: ['Human', 'Peasant'] });
const WOLF = creature('Fodder Wolf', 2, 2, { subtypes: ['Wolf'] });
const SHIFTER = creature('Fodder Shifter', 1, 1, {
  subtypes: ['Shapeshifter'],
  keywordAbilities: [{ kind: 'changeling' }],
});

function board(): GameState {
  return scenario({
    battlefield: [
      { card: ARISTOCRAT, controller: 0 },
      { card: PEASANT, controller: 0 },
      { card: WOLF, controller: 0 },
      { card: SHIFTER, controller: 0 },
    ],
  }).state;
}

function sacrificeFor(state: GameState, paid: ObjectId): Extract<Action, { type: 'activateAbility' }> {
  const found = legalActions(state).find(
    (action): action is Extract<Action, { type: 'activateAbility' }> =>
      action.type === 'activateAbility' &&
      action.oid === oidOf(state, ARISTOCRAT.name) &&
      action.sacrifices.length === 1 &&
      action.sacrifices[0] === paid,
  );
  if (found === undefined) throw new Error('the Aristocrat did not offer that sacrifice');
  return found;
}

function resolveAll(from: ReduceResult): ReduceResult {
  let current = from;
  for (let guard = 0; guard < 20; guard += 1) {
    const decision = pendingDecision(current.state);
    if (decision === null || decision.kind !== 'priority' || current.state.stack.length === 0) return current;
    current = reduce(current.state, { type: 'passPriority', player: decision.player });
  }
  throw new Error('the stack did not empty');
}

function run(start: GameState, paid: ObjectId): ReduceResult {
  return resolveAll(reduce(start, sacrificeFor(start, paid)));
}

describe('Falkenrath Aristocrat', () => {
  it('offers each creature you control as the sacrifice, itself included', () => {
    const start = board();
    const paid = legalActions(start)
      .filter((action) => action.type === 'activateAbility' && action.oid === oidOf(start, ARISTOCRAT.name))
      .map((action) => (action.type === 'activateAbility' ? action.sacrifices[0] : undefined));

    expect(new Set(paid)).toEqual(
      new Set([ARISTOCRAT, PEASANT, WOLF, SHIFTER].map((card) => oidOf(start, card.name))),
    );
  });

  it('gains indestructible and a +1/+1 counter when a Human was sacrificed', () => {
    const start = board();
    const done = run(start, oidOf(start, PEASANT.name));
    const aristocrat = oidOf(done.state, ARISTOCRAT.name);

    expect(lookupObject(done.state.objects, oidOf(start, PEASANT.name))?.zone).toBe('graveyard');
    expect(counterCount(getObject(done.state, aristocrat).counters, 'plusOnePlusOne')).toBe(1);
    expect(hasKeywordAbility(done.state, aristocrat, 'indestructible')).toBe(true);
    expect(hasKeywordAbility(start, aristocrat, 'indestructible')).toBe(false);
  });

  it('gains indestructible but no counter when a non-Human was sacrificed', () => {
    const start = board();
    const done = run(start, oidOf(start, WOLF.name));
    const aristocrat = oidOf(done.state, ARISTOCRAT.name);

    expect(lookupObject(done.state.objects, oidOf(start, WOLF.name))?.zone).toBe('graveyard');
    expect(counterCount(getObject(done.state, aristocrat).counters, 'plusOnePlusOne')).toBe(0);
    expect(hasKeywordAbility(done.state, aristocrat, 'indestructible')).toBe(true);
  });

  it('counts a changeling as a Human', () => {
    const start = board();
    const done = run(start, oidOf(start, SHIFTER.name));

    expect(
      counterCount(getObject(done.state, oidOf(done.state, ARISTOCRAT.name)).counters, 'plusOnePlusOne'),
    ).toBe(1);
  });

  it('can sacrifice itself, a Vampire Noble, for no counter', () => {
    const start = board();
    const done = run(start, oidOf(start, ARISTOCRAT.name));

    expect(lookupObject(done.state.objects, oidOf(start, ARISTOCRAT.name))?.zone).toBe('graveyard');
  });
});
