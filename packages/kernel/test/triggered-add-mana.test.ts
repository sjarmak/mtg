import { describe, expect, it } from 'vitest';
import { parseCard, renderOracleText, safeParseCard, type CardInput } from '@mtg/dsl';
import {
  legalActions,
  pendingDecision,
  reduce,
  reduceAll,
  scenario,
  type GameState,
  type PlayerId,
} from '@mtg/kernel';
import { lands, MOUNTAIN } from './cards';

const satyr = (produces: string[] = ['R'], amount: number | undefined = 3): CardInput =>
  ({
    kind: 'creature',
    id: 'tst-satyr-hedonist',
    name: 'Satyr Hedonist',
    rarity: 'common',
    set: { code: 'TST', collectorNumber: 24 },
    manaCost: { generic: 1, G: 1 },
    colors: ['G'],
    subtypes: ['Satyr'],
    power: 1,
    toughness: 1,
    abilities: [
      {
        kind: 'triggered',
        condition: 'selfEnters',
        printedSourceReference: 'thisCreature',
        effects: [{ kind: 'addMana', produces, ...(amount === undefined ? {} : { amount }) }],
      },
    ],
  }) as unknown as CardInput;

const enter = (): GameState => {
  const start = scenario({
    active: 0,
    battlefield: lands(MOUNTAIN, 2).map((c) => ({ card: c, controller: 0 as PlayerId })),
    hands: [
      [parseCard({ ...(satyr() as object), manaCost: { generic: 2 }, colors: [] } as unknown as CardInput)],
      [],
    ],
  }).state;
  let state = reduce(
    start,
    legalActions(start).find((a) => a.type === 'castSpell')!,
  ).state;
  state = reduceAll(state, [
    { type: 'passPriority', player: 0 },
    { type: 'passPriority', player: 1 },
  ]).state;
  expect(pendingDecision(state)).not.toBeNull();
  return state;
};

describe('a triggered ability that adds mana (CR 605.1b)', () => {
  it('validates and prints the Oracle line', () => {
    expect(safeParseCard(satyr()).ok).toBe(true);
    expect(renderOracleText(parseCard(satyr()))).toContain('When this creature enters, add {R}{R}{R}.');
  });

  it('goes on the stack, then puts the mana in the pool when it resolves', () => {
    const afterCast = enter();
    expect(afterCast.stack).toHaveLength(1);
    expect(afterCast.players[0].pool).toEqual(expect.objectContaining({}));
    const total = (state: GameState) =>
      Object.values(state.players[0].pool).reduce((a: number, b) => a + (b as number), 0);
    expect(total(afterCast)).toBe(0);
    const resolved = reduceAll(afterCast, [
      { type: 'passPriority', player: 0 },
      { type: 'passPriority', player: 1 },
    ]).state;
    expect(resolved.stack).toHaveLength(0);
    expect(resolved.players[0].pool.R).toBe(3);
  });

  it('asks for the color as the trigger resolves, then adds one mana of it', () => {
    const cobra = satyr(['W', 'U', 'B', 'R', 'G'], 1);
    const start = scenario({
      active: 0,
      battlefield: lands(MOUNTAIN, 2).map((c) => ({ card: c, controller: 0 as PlayerId })),
      hands: [
        [parseCard({ ...(cobra as object), manaCost: { generic: 2 }, colors: [] } as unknown as CardInput)],
        [],
      ],
    }).state;
    let state = reduce(
      start,
      legalActions(start).find((a) => a.type === 'castSpell')!,
    ).state;
    state = reduceAll(state, [
      { type: 'passPriority', player: 0 },
      { type: 'passPriority', player: 1 },
    ]).state;
    state = reduceAll(state, [
      { type: 'passPriority', player: 0 },
      { type: 'passPriority', player: 1 },
    ]).state;
    expect(pendingDecision(state)?.kind).toBe('manaColor');
    expect(state.players[0].pool.U ?? 0).toBe(0);
    const choose = legalActions(state).find((a) => JSON.stringify(a).includes('"U"'))!;
    const done = reduce(state, choose).state;
    expect(done.players[0].pool.U).toBe(1);
    expect(done.players[0].pool.R ?? 0).toBe(0);
  });
});
