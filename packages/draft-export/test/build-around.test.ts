/**
 * The build-around rating (`../src/build-around.ts`): a card in the best deck
 * its set can build for it, on the typical rating's scale.
 *
 * Three claims, each the one a reader of the pick view leans on. A card that
 * gains from its set's synergy reads higher built around than typically. A
 * card nothing in the set gains anything reads the same number twice, which
 * is what lets the view print the second number only when it says something.
 * And the second number is never lower: a deck built around a card is never
 * the deck that wastes it.
 */
import { describe, expect, it } from 'vitest';
import type { Card, CardInput } from '@mtg/dsl';
import { EXAMPLE_SET, parseCard } from '@mtg/dsl';
import { rateBuildAround, rateCards } from '../src/index';

let nextNumber = 1;
function card(input: Partial<CardInput> & { readonly id: string }): Card {
  nextNumber += 1;
  return parseCard({
    name: input.id,
    rarity: 'common',
    set: { code: 'BAR', collectorNumber: nextNumber },
    ...input,
  } as CardInput);
}

function creature(id: string, subtypes: readonly string[], colors: CardInput['colors'] = ['W']): Card {
  return card({
    id,
    kind: 'creature',
    manaCost: { generic: 1, W: colors.includes('W') ? 1 : 0, G: colors.includes('G') ? 1 : 0 },
    colors,
    subtypes: [...subtypes],
    power: 2,
    toughness: 2,
  });
}

const LORD = card({
  id: 'knight-banner',
  kind: 'enchantment',
  manaCost: { generic: 3, W: 1 },
  colors: ['W'],
  abilities: [
    {
      kind: 'static',
      scope: 'creaturesYouControl',
      subtype: 'Knight',
      modification: { kind: 'statBonus', power: 1, toughness: 1 },
    },
  ],
});

const KNIGHTS = Array.from({ length: 10 }, (_unused, index) => creature(`knight-${index}`, ['Knight']));
const FILLER = Array.from({ length: 20 }, (_unused, index) =>
  creature(`soldier-${index}`, ['Soldier'], ['G']),
);
const BEAR = creature('bear', ['Bear'], ['G']);
const SET: readonly Card[] = [LORD, BEAR, ...KNIGHTS, ...FILLER];

function ratingFor(id: string, cards: readonly Card[] = SET): ReturnType<typeof rateBuildAround>[number] {
  const found = rateBuildAround(cards).find((entry) => entry.card.id === id);
  if (found === undefined) throw new Error(`no rating for ${id}`);
  return found;
}

describe('rateBuildAround', () => {
  it('rates a subtype lord higher in a deck of its subtype than in no deck at all', () => {
    const lord = ratingFor(LORD.id);
    expect(lord.buildAround).toBeGreaterThan(lord.typical + 0.25);
    expect(lord.colors).toMatch(/W/);
  });

  it('gives a card nothing in its set gains the typical rating twice', () => {
    const bear = ratingFor(BEAR.id);
    expect(bear.buildAround).toBe(bear.typical);
    expect(bear.colors).toBeNull();
    // The lord too, once its set prints no Knight to build with.
    const alone = ratingFor(LORD.id, [LORD, BEAR, ...FILLER]);
    expect(alone.buildAround).toBe(alone.typical);
  });

  it("reports the typical rating as rateCards' own, and never a build-around below it", () => {
    for (const cards of [SET, EXAMPLE_SET]) {
      const typical = new Map(rateCards(cards).map((entry) => [entry.card.id, entry.rating]));
      for (const entry of rateBuildAround(cards)) {
        expect(entry.typical).toBe(typical.get(entry.card.id));
        expect(entry.buildAround).toBeGreaterThanOrEqual(entry.typical);
      }
    }
  });
});
