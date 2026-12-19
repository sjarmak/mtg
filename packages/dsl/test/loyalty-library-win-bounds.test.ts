import { describe, expect, it } from 'vitest';
import { ModelEffectSchema, safeParseCard } from '../src';

const BASE = {
  rarity: 'rare',
  set: { code: 'TST', collectorNumber: 1 },
  manaCost: {},
  id: 'library-bounds',
  name: 'Library Bounds',
};
const DRAW = { kind: 'drawCards', count: 7, target: { kind: 'noTarget' } };
const WIN = { kind: 'winGame', onlyIfLibraryEmpty: true };
const ULTIMATE = { kind: 'activated', cost: { mana: {} }, loyaltyCost: -8, effects: [DRAW, WIN] };
const WALKER = { ...BASE, kind: 'planeswalker', startingLoyalty: 4, abilities: [ULTIMATE] };

describe('closed seven-card loyalty draw boundary', () => {
  it('admits only the exact loyalty draw-then-empty-library-win bundle', () => {
    expect(safeParseCard(WALKER).ok).toBe(true);
    for (const changes of [
      { loyaltyCost: -7 },
      { loyaltyCost: 8 },
      { loyaltyCost: undefined },
      { cost: { mana: { generic: 1 } } },
      { cost: { mana: {}, tapSelf: true } },
      { effects: [WIN, DRAW] },
      { effects: [DRAW] },
      { effects: [DRAW, { kind: 'winGame' }] },
      { effects: [DRAW, WIN, { kind: 'gainLife', amount: 1, target: { kind: 'noTarget' } }] },
      { effects: [DRAW, WIN], modes: [{ label: 'Win', effects: [DRAW, WIN] }] },
    ])
      expect(
        safeParseCard({ ...WALKER, abilities: [{ ...ULTIMATE, ...changes }] }).ok,
        JSON.stringify(changes),
      ).toBe(false);
  });

  it('refuses spell, triggered, ordinary activated and modal seven-card bypasses', () => {
    for (const card of [
      { ...BASE, kind: 'sorcery', effects: [DRAW, WIN] },
      { ...BASE, kind: 'sorcery', effects: [], modes: [{ label: 'Draw', effects: [DRAW, WIN] }] },
      { ...BASE, kind: 'artifact', abilities: [ULTIMATE] },
      {
        ...BASE,
        kind: 'artifact',
        abilities: [{ kind: 'activated', cost: { mana: {} }, effects: [DRAW, WIN] }],
      },
      {
        ...BASE,
        kind: 'enchantment',
        abilities: [
          { kind: 'triggered', event: { kind: 'beginUpkeep', player: 'controller' }, effects: [DRAW, WIN] },
        ],
      },
      { ...WALKER, abilities: [ULTIMATE], effects: [DRAW] },
      { ...WALKER, abilities: [{ ...ULTIMATE, effects: [{ ...DRAW, count: 8 }, WIN] }] },
      {
        ...WALKER,
        abilities: [{ ...ULTIMATE, effects: [{ ...DRAW, target: { kind: 'targetPlayer' } }, WIN] }],
      },
    ])
      expect(safeParseCard(card).ok, JSON.stringify(card)).toBe(false);
  });

  it('keeps ordinary six-card draws and existing seven-card player sweeps while excluding wins from model output', () => {
    expect(safeParseCard({ ...BASE, kind: 'sorcery', effects: [{ ...DRAW, count: 6 }] }).ok).toBe(true);
    expect(
      safeParseCard({ ...BASE, kind: 'sorcery', effects: [{ ...DRAW, players: 'eachPlayer' }] }).ok,
    ).toBe(true);
    expect(ModelEffectSchema.safeParse(WIN).success).toBe(false);
    expect(ModelEffectSchema.safeParse({ kind: 'winGame' }).success).toBe(false);
    for (const players of ['eachPlayer', 'eachOpponent'])
      expect(
        safeParseCard({
          ...WALKER,
          abilities: [{ kind: 'staticPlayerRule', rule: 'winInsteadOfEmptyLibraryDraw', players }],
        }).ok,
      ).toBe(false);
  });
});
