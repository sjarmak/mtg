import { describe, expect, it } from 'vitest';
import { parseCard, renderOracleText, type CardInput } from '../src';

const lord = {
  kind: 'creature',
  id: 'lord-of-the-accursed-probe',
  name: 'Lord of the Accursed',
  rarity: 'rare',
  set: { code: 'TST', collectorNumber: 1 },
  manaCost: { generic: 2, B: 1 },
  colors: ['B'],
  subtypes: ['Zombie'],
  power: 2,
  toughness: 2,
  abilities: [
    {
      kind: 'activated',
      cost: { mana: { generic: 1, B: 1 }, tapSelf: true },
      effects: [
        {
          kind: 'grantKeywordUntilEndOfTurn',
          keyword: 'menace',
          target: { kind: 'noTarget' },
          scope: 'allPermanents',
          scopeFilter: { subtypes: ['Zombie'] },
        },
      ],
    },
  ],
} as unknown as CardInput;

describe('Lord of the Accursed', () => {
  it('prints an all-Zombies temporary grant', () => {
    expect(renderOracleText(parseCard(lord))).toContain(
      '{1}{B}, {T}: All Zombies gain menace until end of turn.',
    );
  });
});
