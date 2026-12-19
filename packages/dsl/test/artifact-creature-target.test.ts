import { describe, expect, it } from 'vitest';
import { parseCard, renderOracleText, type CardInput } from '../src';

const pia = {
  kind: 'creature',
  id: 'pia-nalaar-probe',
  name: 'Pia Nalaar',
  rarity: 'rare',
  set: { code: 'TST', collectorNumber: 1 },
  manaCost: { generic: 2, R: 1 },
  colors: ['R'],
  power: 2,
  toughness: 2,
  abilities: [
    {
      kind: 'activated',
      cost: { mana: { generic: 1, R: 1 } },
      effects: [
        {
          kind: 'pumpUntilEndOfTurn',
          power: 1,
          toughness: 0,
          target: { kind: 'targetCreature', filter: { allCardTypes: ['artifact', 'creature'] } },
        },
      ],
    },
  ],
} as unknown as CardInput;

describe('Pia Nalaar', () => {
  it('prints the artifact creature target', () => {
    expect(renderOracleText(parseCard(pia))).toContain(
      '{1}{R}: Target artifact creature gets +1/+0 until end of turn.',
    );
  });
});
