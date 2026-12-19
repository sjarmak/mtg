/** CR 107.3: a printed `{X}{X}` cost pays the one announced X twice (issue 515). */
import { describe, expect, it } from 'vitest';
import { formatManaCost, manaValue, mana, parseCard, ModelManaCostSchema, resolveX } from '@mtg/dsl';
import type { Action, ReduceResult } from '@mtg/kernel';
import { counterCount, eventsOfType, legalActions, lookupObject, reduce, scenario } from '@mtg/kernel';
import { lands, MOUNTAIN } from './cards';
import { apply, handOidOf, oidOf } from './helpers';

const BALLISTA = parseCard({
  kind: 'creature',
  id: 'tst-double-x-ballista',
  name: 'Doubled Automaton',
  rarity: 'rare',
  set: { code: 'TST', collectorNumber: 515 },
  manaCost: { hasX: true, xSymbols: 2 },
  colors: [],
  subtypes: ['Construct'],
  artifact: true,
  power: 0,
  toughness: 0,
  entryReplacement: { kind: 'entersWithCounters', counter: 'plusOnePlusOne', count: { kind: 'chosenX' } },
});

function board(mountains: number): ReduceResult {
  return scenario({
    battlefield: lands(MOUNTAIN, mountains).map((land) => ({ card: land, controller: 0 as const })),
    hands: [[BALLISTA], []],
  });
}

function castActions(from: ReduceResult): readonly Extract<Action, { type: 'castSpell' }>[] {
  return legalActions(from.state).filter(
    (action): action is Extract<Action, { type: 'castSpell' }> => action.type === 'castSpell',
  );
}

function castAndResolve(from: ReduceResult, x: number): ReduceResult {
  let current = apply(from, {
    type: 'castSpell',
    player: 0,
    oid: handOidOf(from.state, 0, BALLISTA.name),
    targets: [],
    x,
  });
  current = apply(current, { type: 'passPriority', player: 0 });
  return apply(current, { type: 'passPriority', player: 1 });
}

describe('{X}{X} cost representation', () => {
  it('prints and prices the two symbols, with X zero off the stack', () => {
    const cost = mana({ hasX: true, xSymbols: 2, R: 1 });
    expect(formatManaCost(cost)).toBe('{X}{X}{R}');
    expect(manaValue(cost)).toBe(1);
    expect(resolveX(cost, 3)).toEqual({ generic: 6, W: 0, U: 0, B: 0, R: 1, G: 0, hasX: false });
    expect(formatManaCost(mana({ hasX: true, R: 1 }))).toBe('{X}{R}');
    expect(resolveX(mana({ hasX: true, R: 1 }), 3).generic).toBe(3);
  });

  it('keeps the field off every single-X cost and out of the model-facing cost', () => {
    expect(Object.keys(mana({ hasX: true, R: 1 }))).not.toContain('xSymbols');
    expect(Object.keys(ModelManaCostSchema.shape)).not.toContain('xSymbols');
  });
});

describe('{X}{X} casting', () => {
  it('offers only values whose doubled cost is payable', () => {
    expect(castActions(board(5)).map((action) => action.x)).toEqual([0, 1, 2]);
    expect(castActions(board(6)).map((action) => action.x)).toEqual([0, 1, 2, 3]);
    expect(castActions(board(1)).map((action) => action.x)).toEqual([0]);
  });

  it('pays two mana per point of X and enters with X counters', () => {
    const cast = castAndResolve(board(5), 2);
    const paid = eventsOfType(cast.events, 'manaPaid').at(-1)?.cost;
    expect(paid).toEqual({ generic: 4, W: 0, U: 0, B: 0, R: 0, G: 0, hasX: false });
    const object = lookupObject(cast.state.objects, oidOf(cast.state, BALLISTA.name));
    expect(counterCount(object!.counters, 'plusOnePlusOne')).toBe(2);
  });

  it('refuses an X that only a single-symbol cost could pay', () => {
    const start = board(5);
    expect(() =>
      reduce(start.state, {
        type: 'castSpell',
        player: 0,
        oid: handOidOf(start.state, 0, BALLISTA.name),
        targets: [],
        x: 3,
      }),
    ).toThrow();
  });
});
