import { describe, expect, it } from 'vitest';
import { parseCard, renderOracleText, type CardInput } from '../src';

const mummy = {
  kind: 'creature',
  id: 'unraveling-mummy-probe',
  name: 'Unraveling Mummy',
  rarity: 'uncommon',
  set: { code: 'TST', collectorNumber: 1 },
  manaCost: { generic: 3, B: 1 },
  colors: ['B'],
  subtypes: ['Zombie'],
  power: 3,
  toughness: 3,
  abilities: [
    {
      kind: 'activated',
      cost: { mana: { generic: 1, W: 1 } },
      effects: [
        {
          kind: 'grantKeywordUntilEndOfTurn',
          keyword: 'lifelink',
          target: { kind: 'targetCreature', filter: { subtypes: ['Zombie'], combat: 'attacking' } },
        },
      ],
    },
  ],
} as unknown as CardInput;

describe('Unraveling Mummy', () => {
  it('prints "target attacking Zombie" without a trailing creature noun', () => {
    expect(renderOracleText(parseCard(mummy))).toContain(
      '{1}{W}: Target attacking Zombie gains lifelink until end of turn.',
    );
  });
});
