import { parseCard } from '@mtg/dsl';
import { describe, expect, it } from 'vitest';
import { mustTranspile } from './helpers';

describe('Captain of the Mists trigger export', () => {
  it('writes the subtype entry selector Forge ships, excluding the source and other controllers', () => {
    const card = parseCard({
      kind: 'creature',
      id: 'avr-56-captain-forge',
      name: 'Captain of the Mists',
      rarity: 'rare',
      set: { code: 'AVR', collectorNumber: 56 },
      manaCost: { generic: 2, U: 1 },
      colors: ['U'],
      subtypes: ['Human', 'Wizard'],
      power: 2,
      toughness: 3,
      abilities: [
        {
          kind: 'triggered',
          condition: 'anotherControlledCreatureSubtypeEnters',
          creatureSubtype: 'Human',
          effects: [{ kind: 'untapPermanent', target: { kind: 'selfCreature' } }],
        },
      ],
    });
    const script = mustTranspile(card);
    expect(script).toContain('Mode$ ChangesZone');
    expect(script).toContain('ValidCard$ Human.Other+YouCtrl');
    expect(script).toContain('TriggerZones$ Battlefield');
    expect(script).toContain(
      'TriggerDescription$ Whenever another Human you control enters, untap this creature.',
    );
  });
});
