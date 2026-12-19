import { describe, expect, it } from 'vitest';
import type { Card, CardInput, Color } from '@mtg/dsl';
import { isLand, parseCard } from '@mtg/dsl';
import { legalBotDraftDeck } from '../../src/routes/draft/DraftGame';

function makeCreature(index: number, color: Color): Card {
  const cost: Record<Color, number> = { W: 0, U: 0, B: 0, R: 0, G: 0 };
  cost[color] = 1;
  return parseCard({
    kind: 'creature',
    id: `draft-creature-${color.toLowerCase()}-${String(index)}`,
    name: `Draft Creature ${color} ${String(index)}`,
    rarity: 'common',
    set: { code: 'TST', collectorNumber: index + 1 },
    manaCost: { generic: 1, ...cost },
    colors: [color],
    power: 2,
    toughness: 2,
  } satisfies CardInput);
}

function makeNonbasicLand(index: number): Card {
  return parseCard({
    kind: 'land',
    id: `draft-land-${String(index)}`,
    name: `Draft Land ${String(index)}`,
    rarity: 'common',
    set: { code: 'TST', collectorNumber: 100 + index },
    producesMana: ['C'],
  } satisfies CardInput);
}

describe('legalBotDraftDeck', () => {
  it('excludes drafted lands when padding a shallow 2-color pool to 23 spells', () => {
    // No 2-color pair reaches 23 playables (max 2-color pair has 16 spells), and
    // nonbasic lands sit at the front of the pool so naive padding would grab them.
    const pool: Card[] = [
      makeNonbasicLand(0),
      makeNonbasicLand(1),
      makeNonbasicLand(2),
      makeNonbasicLand(3),
      ...Array.from({ length: 8 }, (_unused, index) => makeCreature(index, 'W')),
      ...Array.from({ length: 8 }, (_unused, index) => makeCreature(index + 10, 'U')),
      ...Array.from({ length: 8 }, (_unused, index) => makeCreature(index + 20, 'B')),
      ...Array.from({ length: 4 }, (_unused, index) => makeCreature(index + 30, 'R')),
    ];

    const deck = legalBotDraftDeck(pool);
    expect(deck).toHaveLength(40);
    expect(deck.filter((card) => !isLand(card))).toHaveLength(23);
    expect(deck.filter(isLand)).toHaveLength(17);
  });
});
