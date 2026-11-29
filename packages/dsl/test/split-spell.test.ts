import { expect, it } from 'vitest';
import {
  cardManaValue,
  parseCard,
  printedCardTypes,
  renderOracleText,
  safeParseCard,
  splitSpellFaceOf,
} from '@mtg/dsl';

const split = {
  id: 'tst-split',
  name: 'Take the Shortcut // Returning Scout',
  kind: 'instant',
  rarity: 'common',
  set: { code: 'TST', collectorNumber: 1 },
  colors: ['U', 'G'],
  manaCost: { U: 1, generic: 2, G: 1 },
  splitSpell: {
    aftermath: true,
    faces: [
      {
        name: 'Take the Shortcut',
        kind: 'instant',
        colors: ['U'],
        manaCost: { U: 1 },
        effects: [{ kind: 'drawCards', count: 1, target: { kind: 'noTarget' } }],
      },
      {
        name: 'Returning Scout',
        kind: 'sorcery',
        colors: ['G'],
        manaCost: { generic: 2, G: 1 },
        effects: [{ kind: 'gainLife', amount: 3, target: { kind: 'noTarget' } }],
      },
    ] as const,
  },
};

it('uses both halves for the printed card and renders Aftermath on the second half only', () => {
  const card = parseCard(split);
  expect(cardManaValue(card)).toBe(4);
  expect(printedCardTypes(card)).toEqual(['instant', 'sorcery']);
  expect(renderOracleText(card)).toBe(
    'Draw a card.\n//\nAftermath (Cast this spell only from your graveyard. Then exile it.)\nYou gain 3 life.',
  );
  expect(safeParseCard({ ...split, manaCost: { U: 1 } }).ok).toBe(false);
});

it('keeps each half at its own mana value while rejecting a wrong combined cost', () => {
  const [front, back] = split.splitSpell.faces;
  for (let left = 0; left < 8; left += 1) {
    for (let right = 0; right < 8; right += 1) {
      const input = {
        ...split,
        manaCost: { U: 1, G: 1, generic: left + right },
        splitSpell: {
          ...split.splitSpell,
          faces: [
            { ...front, manaCost: { U: 1, generic: left } },
            { ...back, manaCost: { G: 1, generic: right } },
          ],
        },
      };
      const card = parseCard(input);
      expect(cardManaValue(card)).toBe(left + right + 2);
      expect(cardManaValue(splitSpellFaceOf(card, 0)!)).toBe(left + 1);
      expect(cardManaValue(splitSpellFaceOf(card, 1)!)).toBe(right + 1);
      expect(safeParseCard({ ...input, manaCost: { U: 1, G: 1, generic: left + right + 1 } }).ok).toBe(false);
    }
  }
});
