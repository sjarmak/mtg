import { describe, expect, it } from 'vitest';
import { cardManaValue, parseCard, renderOracleText, safeParseCard } from '@mtg/dsl';

const creature = {
  id: 'tst-journey',
  name: 'Returning Scout',
  kind: 'creature',
  rarity: 'common',
  set: { code: 'TST', collectorNumber: 1 },
  colors: ['G'],
  manaCost: { generic: 2, G: 1 },
  subtypes: ['Scout'],
  power: 2,
  toughness: 3,
  keywords: ['reach'],
};
const adventure = {
  name: 'Take the Shortcut',
  kind: 'instant',
  colors: ['U'],
  manaCost: { U: 1 },
  effects: [{ kind: 'drawCards', count: 1, target: { kind: 'noTarget' } }],
  printedAdventureReminder: true,
};

describe('creature Adventure', () => {
  it('keeps ordinary characteristics while rendering both faces in order', () => {
    const card = parseCard({ ...creature, adventure });
    expect(card.name).toBe('Returning Scout');
    expect(cardManaValue(card)).toBe(3);
    expect(renderOracleText(card)).toBe(
      'Reach\n//\nDraw a card. (Then exile this card. You may cast the creature later from exile.)',
    );
  });

  it('checks Adventure spell semantics and rejects foreign face identity', () => {
    expect(safeParseCard({ ...creature, adventure }).ok).toBe(true);
    expect(safeParseCard({ ...creature, adventure: { ...adventure, id: 'second-physical-id' } }).ok).toBe(
      false,
    );
    expect(safeParseCard({ ...creature, adventure: { ...adventure, kind: 'creature' } }).ok).toBe(false);
    expect(safeParseCard({ ...creature, adventure: { ...adventure, effects: [] } }).ok).toBe(false);
    expect(safeParseCard({ ...creature, adventure: { ...adventure, subtypes: ['Arcane'] } })).toMatchObject({
      ok: false,
      violations: [{ code: 'SUBTYPE_ILLEGAL_ON_CARD_TYPE', path: 'adventure.subtypes' }],
    });
  });
});
