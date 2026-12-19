import { describe, expect, it } from 'vitest';
import { parseCard, renderOracleText, type CardInput } from '../src';

const drown = {
  kind: 'sorcery',
  id: 'drown-in-filth-probe',
  name: 'Drown in Filth',
  rarity: 'common',
  set: { code: 'TST', collectorNumber: 1 },
  manaCost: { generic: 1, B: 1 },
  colors: ['B'],
  effects: [
    { kind: 'millCards', count: 4, target: { kind: 'noTarget' } },
    {
      kind: 'pumpUntilEndOfTurn',
      target: { kind: 'targetCreature' },
      power: {
        kind: 'ratePer',
        rate: -1,
        each: { kind: 'filteredCount', zone: 'graveyard', whose: 'you', filter: { cardTypes: ['land'] } },
      },
      toughness: {
        kind: 'ratePer',
        rate: -1,
        each: { kind: 'filteredCount', zone: 'graveyard', whose: 'you', filter: { cardTypes: ['land'] } },
      },
    },
  ],
} as unknown as CardInput;

describe('Drown in Filth', () => {
  it("prints the Oracle text, with 'Choose target creature.' leading", () => {
    expect(renderOracleText(parseCard(drown))).toBe(
      'Choose target creature. Mill four cards, then that creature gets -1/-1 until end of turn for each land card in your graveyard.',
    );
  });
});
