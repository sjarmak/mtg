import { describe, expect, it } from 'vitest';
import { parseCard, renderOracleText, validateCard } from '@mtg/dsl';

export const CYCLOPS = {
  kind: 'creature',
  id: 'tst-cyclops',
  name: 'Cyclops Gladiator',
  rarity: 'rare',
  set: { code: 'TST', collectorNumber: 1 },
  manaCost: { generic: 3, R: 2 },
  colors: ['R'],
  subtypes: ['Cyclops', 'Gladiator'],
  power: 4,
  toughness: 4,
  abilities: [
    {
      kind: 'triggered',
      condition: 'selfAttacks',
      printedSourceReference: 'thisCreature',
      optional: true,
      effects: [
        {
          kind: 'dealDamage',
          amount: { kind: 'sourcePower' },
          target: { kind: 'targetCreatureDefendingPlayerControls' },
        },
        {
          kind: 'dealDamage',
          source: 'thatCreature',
          amount: { kind: 'thatCreaturePower' },
          target: { kind: 'selfPermanent' },
        },
      ],
    },
  ],
} as never;

describe('Cyclops Gladiator', () => {
  it('prints its two sequential damage instructions', () => {
    const card = parseCard(CYCLOPS);
    expect(validateCard(card)).toEqual([]);
    expect(renderOracleText(card)).toBe(
      'Whenever this creature attacks, you may have it deal damage equal to its power to target creature defending player controls. If you do, that creature deals damage equal to its power to this creature.',
    );
  });
});
