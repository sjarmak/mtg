import { expect, it } from 'vitest';
import { cardManaValue, parseCard, renderOracleText, safeParseCard } from '@mtg/dsl';

const front = {
  id: 'tst-ledge',
  name: 'Ledge Survey',
  kind: 'creature',
  rarity: 'uncommon',
  set: { code: 'TST', collectorNumber: 7 },
  colors: ['G'],
  manaCost: { generic: 2, G: 1 },
  power: 2,
  toughness: 3,
  keywords: ['reach'],
};
const land = { name: 'Quiet Ledge', kind: 'land', colors: [], producesMana: ['U'] };

it('validates both modal faces without giving the land a second physical identity', () => {
  const card = parseCard({ ...front, modalLand: land });
  expect(card).toMatchObject({ id: 'tst-ledge', kind: 'creature', modalLand: land });
  expect(cardManaValue(card)).toBe(3);
  expect(safeParseCard({ ...front, modalLand: { ...land, id: 'second-card' } }).ok).toBe(false);
  expect(safeParseCard({ ...front, modalLand: { ...land, kind: 'creature' } }).ok).toBe(false);
  expect(safeParseCard({ ...front, modalLand: { ...land, manaCost: {} } }).ok).toBe(false);
});

it('renders both modal faces in printed order', () => {
  expect(renderOracleText(parseCard({ ...front, modalLand: land }))).toBe('Reach\n//\n{T}: Add {U}.');
});
