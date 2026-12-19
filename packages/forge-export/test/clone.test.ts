import { describe, expect, it } from 'vitest';
import { parseCard } from '@mtg/dsl';
import { transpileCardScript } from '@mtg/forge-export';

const CLONE = parseCard({
  kind: 'creature',
  id: 'm11-clone',
  name: 'Clone',
  rarity: 'rare',
  set: { code: 'M11', collectorNumber: 49 },
  manaCost: { generic: 3, U: 1 },
  colors: ['U'],
  subtypes: ['Shapeshifter'],
  power: 0,
  toughness: 0,
  entryReplacement: { kind: 'entersAsCopyOfCreature' },
});

describe('Clone at the Forge parity boundary (mtg-nhyv.125)', () => {
  it('emits Forge current-script exact entry-copy machinery', () => {
    const result = transpileCardScript(CLONE);
    expect(result.ok).toBe(true);
    if (!result.ok) return;

    expect(result.value.lines).toContain('K:ETBReplacement:Copy:DBCopy:Optional');
    expect(result.value.lines).toContain(
      'SVar:DBCopy:DB$ Clone | Choices$ Creature.Other | SpellDescription$ You may have CARDNAME enter as a copy of any creature on the battlefield.',
    );
  });
  it('refuses a copy exception rather than exporting a script that drops it', () => {
    const result = transpileCardScript(
      parseCard({
        kind: 'creature',
        id: 'm12-phantasmal-image',
        name: 'Phantasmal Image',
        rarity: 'rare',
        set: { code: 'M12', collectorNumber: 73 },
        manaCost: { generic: 1, U: 1 },
        colors: ['U'],
        subtypes: ['Illusion'],
        power: 0,
        toughness: 0,
        entryReplacement: { kind: 'entersAsCopyOfCreature', except: { addSubtypes: ['Illusion'] } },
      }),
    );
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.rejections.map((entry) => entry.code)).toContain('UNMAPPED_ENTRY_REPLACEMENT');
  });
});
