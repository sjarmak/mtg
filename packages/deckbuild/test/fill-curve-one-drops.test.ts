import { describe, expect, it } from 'vitest';
import type { CardInput } from '@mtg/dsl';
import { parseCard } from '@mtg/dsl';
import {
  DEFAULT_DECK_BUILD_CONFIG,
  DEFAULT_SCORE_WEIGHTS,
  evaluatePool,
  playablesFor,
  selectSpells,
} from '@mtg/deckbuild';

let serial = 900;

function creature(
  name: string,
  manaCost: Extract<CardInput, { kind: 'creature' }>['manaCost'],
  power: number,
  toughness: number,
): CardInput {
  serial += 1;
  return {
    kind: 'creature',
    id: `curve1-${name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}-${String(serial)}`,
    name,
    rarity: 'common',
    set: { code: 'CRV', collectorNumber: serial },
    colors: ['W'],
    manaCost,
    power,
    toughness,
    subtypes: ['Soldier'],
  };
}

describe('fillCurve 1-drop quality floor', () => {
  it('does not force weak MV-1 filler over markedly stronger MV-2/3 playables', () => {
    const cards = [
      // 3 weak 1-drops (sorcery: gain 1 life)
      ...Array.from({ length: 3 }, (_, i) =>
        parseCard({
          kind: 'sorcery',
          id: `curve1-weak-${String(i)}`,
          name: `Weak One ${i}`,
          rarity: 'common',
          set: { code: 'CRV', collectorNumber: 900 + i },
          colors: ['W'],
          manaCost: { generic: 0, W: 1, U: 0, B: 0, R: 0, G: 0 },
          effects: [{ kind: 'gainLife', amount: 1, target: { kind: 'noTarget' } }],
        }),
      ),
      // 10 strong 2-drops (3/2 creatures)
      ...Array.from({ length: 10 }, (_, i) =>
        parseCard(creature(`Strong Two ${i}`, { generic: 1, W: 1, U: 0, B: 0, R: 0, G: 0 }, 3, 2)),
      ),
      // 10 strong 3-drops (3/3 creatures)
      ...Array.from({ length: 10 }, (_, i) =>
        parseCard(creature(`Strong Three ${i}`, { generic: 2, W: 1, U: 0, B: 0, R: 0, G: 0 }, 3, 3)),
      ),
      // 4 four-drops
      ...Array.from({ length: 4 }, (_, i) =>
        parseCard(creature(`Four ${i}`, { generic: 3, W: 1, U: 0, B: 0, R: 0, G: 0 }, 4, 4)),
      ),
    ];

    const playables = playablesFor(evaluatePool(cards, DEFAULT_SCORE_WEIGHTS), ['W', 'U']);
    const result = selectSpells(playables, DEFAULT_DECK_BUILD_CONFIG);

    expect(result.spells).toHaveLength(23);
    const oneDrops = result.spells.filter((spell) => spell.manaValue === 1);
    expect(oneDrops).toHaveLength(0);
  });

  it('still includes strong MV-1 creatures on curve alongside MV-2/3 playables', () => {
    const cards = [
      // 2 strong 1-drops (2/1 creatures)
      ...Array.from({ length: 2 }, (_, i) =>
        parseCard(creature(`Strong One ${i}`, { generic: 0, W: 1, U: 0, B: 0, R: 0, G: 0 }, 2, 1)),
      ),
      // 10 normal 2-drops (2/2 creatures)
      ...Array.from({ length: 10 }, (_, i) =>
        parseCard(creature(`Bear ${i}`, { generic: 1, W: 1, U: 0, B: 0, R: 0, G: 0 }, 2, 2)),
      ),
      // 10 normal 3-drops (3/3 creatures)
      ...Array.from({ length: 10 }, (_, i) =>
        parseCard(creature(`Hill ${i}`, { generic: 2, W: 1, U: 0, B: 0, R: 0, G: 0 }, 3, 3)),
      ),
      // 4 four-drops
      ...Array.from({ length: 4 }, (_, i) =>
        parseCard(creature(`Four ${i}`, { generic: 3, W: 1, U: 0, B: 0, R: 0, G: 0 }, 4, 4)),
      ),
    ];

    const playables = playablesFor(evaluatePool(cards, DEFAULT_SCORE_WEIGHTS), ['W', 'U']);
    const result = selectSpells(playables, DEFAULT_DECK_BUILD_CONFIG);

    expect(result.spells).toHaveLength(23);
    const oneDrops = result.spells.filter((spell) => spell.manaValue === 1);
    expect(oneDrops).toHaveLength(2);
  });
});
