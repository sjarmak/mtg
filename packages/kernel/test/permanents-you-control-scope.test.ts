import { describe, expect, it } from 'vitest';
import { parseCard, type CardInput } from '@mtg/dsl';
import { characteristicsOf, scenario, type GameState, type ObjectId } from '@mtg/kernel';
import { artifact, creature } from './cards';

const ARCHANGEL = parseCard({
  kind: 'creature',
  id: 'tst-perm-archangel',
  name: 'Test Archangel',
  rarity: 'rare',
  set: { code: 'TST', collectorNumber: 1 },
  manaCost: { generic: 3, W: 2 },
  colors: ['W'],
  subtypes: ['Angel'],
  power: 4,
  toughness: 4,
  abilities: [
    {
      kind: 'static',
      scope: 'permanentsYouControl',
      subtype: null,
      filter: { cardTypes: ['artifact', 'land'] },
      modification: { kind: 'grantKeyword', keyword: 'shroud' },
    },
  ],
} as unknown as CardInput);

const board = scenario({
  battlefield: [
    { card: ARCHANGEL, controller: 0 },
    { card: artifact('My Relic'), controller: 0 },
    { card: creature('My Bear', 2, 2), controller: 0 },
    { card: artifact('Their Relic'), controller: 1 },
  ],
}).state;

function hasShroud(state: GameState, name: string): boolean {
  const oid = state.battlefield.find(
    (id: ObjectId) => characteristicsOf(state, id).name === name,
  );
  if (oid === undefined) throw new Error(`${name} is not on the battlefield`);
  const current = characteristicsOf(state, oid);
  return (
    current.keywords.includes('shroud' as never) || current.keywordAbilities.some((k) => k.kind === 'shroud')
  );
}

describe('a static over permanents you control of listed card types (CR 613.1f)', () => {
  it('reaches your artifacts', () => {
    expect(hasShroud(board, 'My Relic')).toBe(true);
  });
  it('skips your creatures, including the source, and the opponent artifacts', () => {
    expect(hasShroud(board, 'My Bear')).toBe(false);
    expect(hasShroud(board, 'Test Archangel')).toBe(false);
    expect(hasShroud(board, 'Their Relic')).toBe(false);
  });
});
