import { describe, expect, it } from 'vitest';
import { renderOracleText, safeParseCard, type CardInput } from '@mtg/dsl';

const ENTRY = {
  kind: 'entersWithCounters',
  counter: 'plusOnePlusOne',
  count: 2,
  onlyIfOpponentDealtDamageThisTurn: true,
} as const;

function creature(entryReplacement: object, overrides: object = {}): CardInput {
  return {
    kind: 'creature',
    id: 'tst-bloodthirst-creature',
    name: 'Thirsty Brute',
    rarity: 'common',
    set: { code: 'TST', collectorNumber: 1 },
    manaCost: { R: 1, generic: 1 },
    colors: ['R'],
    power: 1,
    toughness: 1,
    keywords: ['trample'],
    entryReplacement,
    ...overrides,
  } as unknown as CardInput;
}

describe('Bloodthirst card shape', () => {
  it('prints the keyword line with its reminder above the other keywords', () => {
    const parsed = safeParseCard(creature(ENTRY));
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    expect(renderOracleText(parsed.card)).toBe(
      'Bloodthirst 2 (If an opponent was dealt damage this turn, this creature enters with two +1/+1 counters on it.)\nTrample',
    );
  });

  it.each([
    ['a -1/-1 counter', { ...ENTRY, counter: 'minusOneMinusOne' }],
    ['a chosen X count', { ...ENTRY, count: { kind: 'chosenX' } }],
    ['the revolt condition too', { ...ENTRY, onlyIfPermanentLeftThisTurn: true }],
  ])('rejects bloodthirst with %s', (_label, entry) => {
    expect(safeParseCard(creature(entry)).ok).toBe(false);
  });

  it('rejects bloodthirst on an artifact', () => {
    const artifact = {
      kind: 'artifact',
      id: 'tst-bloodthirst-artifact',
      name: 'Thirsty Idol',
      rarity: 'common',
      set: { code: 'TST', collectorNumber: 2 },
      manaCost: { generic: 2 },
      colors: [],
      abilities: [],
      entryReplacement: ENTRY,
    } as unknown as CardInput;
    expect(safeParseCard(artifact).ok).toBe(false);
  });
});

describe('Bloodthirst granted to a cast spell', () => {
  const grant = { subtype: 'Vampire', count: 3 };
  const trigger = (overrides: object = {}) => ({
    kind: 'triggered',
    condition: 'youCastSpell',
    effects: [],
    castCreatureSpellGainsBloodthirst: grant,
    ...overrides,
  });
  const lord = (ability: object): CardInput =>
    creature(
      { ...ENTRY, count: 3 },
      { name: 'Test Lord', keywords: ['flying'], subtypes: ['Vampire'], abilities: [ability] },
    );

  it('prints the Vampire trigger under the keyword lines', () => {
    const parsed = safeParseCard(lord(trigger()));
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    expect(renderOracleText(parsed.card)).toBe(
      'Bloodthirst 3 (If an opponent was dealt damage this turn, this creature enters with three +1/+1 counters on it.)\nFlying\nWhenever you cast a Vampire creature spell, it gains bloodthirst 3.',
    );
  });

  it.each([
    ['another trigger condition', { condition: 'selfEnters' }],
    ['an effect beside it', { effects: [{ kind: 'drawCards', count: 1, target: { kind: 'noTarget' } }] }],
    ['a may clause', { optional: true }],
    ['a color refinement', { spellColors: ['B'] }],
  ])('rejects the grant with %s', (_label, overrides) => {
    expect(safeParseCard(lord(trigger(overrides))).ok).toBe(false);
  });
});
