import { describe, expect, it } from 'vitest';
import { renderOracleText, safeParseCard, validateCard, type CardInput } from '@mtg/dsl';

const union = (...subtypes: string[]) => ({ anyOf: subtypes.map((subtype) => ({ subtypes: [subtype] })) });

function profile(count: number, change: Record<string, unknown> = {}) {
  return {
    kind: 'selectFromTopLibrary',
    count,
    filter: union('Elf', 'Warrior', 'Tyvar'),
    optional: true,
    reveal: true,
    destination: 'hand',
    rest: 'randomBottom',
    ...change,
  };
}

function haraldWith(effect: Record<string, unknown>) {
  return safeParseCard({
    kind: 'creature',
    id: 'tst-harald',
    name: 'Harald',
    rarity: 'rare',
    set: { code: 'TST', collectorNumber: 9400 },
    manaCost: { generic: 1, B: 1, G: 1 },
    colors: ['B', 'G'],
    subtypes: ['Elf', 'Warrior'],
    power: 3,
    toughness: 2,
    abilities: [
      {
        kind: 'triggered',
        condition: 'selfEnters',
        printedSourceReference: 'thisCreature',
        effects: [effect],
      },
    ],
  } as unknown as CardInput);
}

const valid = (effect: Record<string, unknown>) => {
  const result = haraldWith(effect);
  return result.ok && validateCard(result.card).length === 0;
};

describe('top-library selection over a subtype union', () => {
  it.each([5, 7])('validates and renders the %i-card profile', (count) => {
    const result = haraldWith(profile(count));
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(validateCard(result.card)).toEqual([]);
    expect(renderOracleText(result.card)).toBe(
      `When this creature enters, look at the top ${count === 5 ? 'five' : 'seven'} cards of your library. You may reveal an Elf, Warrior, or Tyvar card from among them and put it into your hand. Put the rest on the bottom of your library in a random order.`,
    );
  });

  it('keeps the existing six-card ceiling for every other profile', () => {
    expect(valid(profile(6))).toBe(true);
    expect(valid(profile(7, { rest: 'bottom' }))).toBe(false);
    expect(valid(profile(7, { filter: { cardTypes: ['land'] } }))).toBe(false);
    expect(valid(profile(7, { filter: { subtypes: ['Elf'] } }))).toBe(false);
    expect(valid(profile(7, { filter: union('Elf') }))).toBe(false);
    expect(
      valid(profile(7, { filter: { anyOf: [{ subtypes: ['Elf', 'Warrior'] }, { subtypes: ['Tyvar'] }] } })),
    ).toBe(false);
    expect(valid(profile(7, { filter: { anyOf: [{ cardTypes: ['land'] }, { subtypes: ['Elf'] }] } }))).toBe(
      false,
    );
    expect(valid(profile(7, { rest: 'graveyard', revealAll: true }))).toBe(false);
    expect(valid(profile(7, { grislySalvageProfile: true }))).toBe(false);
    expect(valid(profile(7, { destination: 'battlefieldTapped', reveal: false }))).toBe(false);
    expect(valid(profile(8))).toBe(false);
  });
});
