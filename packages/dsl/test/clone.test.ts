import { describe, expect, it } from 'vitest';
import { parseCard, printedEntryReplacement, renderOracleText } from '@mtg/dsl';

const CLONE = {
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
} as const;

describe('Clone entry replacement (mtg-nhyv.125)', () => {
  it('parses the hand-authored copy-as-entry clause and prints current Oracle text', () => {
    const card = parseCard(CLONE);

    expect(printedEntryReplacement(card)).toEqual({ kind: 'entersAsCopyOfCreature' });
    expect(renderOracleText(card)).toBe(
      'You may have this creature enter as a copy of any creature on the battlefield.',
    );
  });
  it('prints a copy exception for the added type and the granted triggered ability', () => {
    const card = parseCard({
      ...CLONE,
      id: 'm12-phantasmal-image',
      name: 'Phantasmal Image',
      manaCost: { generic: 1, U: 1 },
      subtypes: ['Illusion'],
      entryReplacement: {
        kind: 'entersAsCopyOfCreature',
        except: {
          addSubtypes: ['Illusion'],
          addTriggeredAbilities: [
            {
              kind: 'triggered',
              condition: 'selfBecomesTarget',
              printedSourceReference: 'thisCreature',
              effects: [{ kind: 'sacrificeSelf', target: { kind: 'selfCreature' } }],
            },
          ],
        },
      },
    });

    expect(renderOracleText(card)).toBe(
      'You may have this creature enter as a copy of any creature on the battlefield, except it\'s an Illusion in addition to its other types and it has "When this creature becomes the target of a spell or ability, sacrifice it."',
    );
  });

  it('prints a subtype-only copy exception and rejects an empty one', () => {
    const only = parseCard({
      ...CLONE,
      entryReplacement: { kind: 'entersAsCopyOfCreature', except: { addSubtypes: ['Illusion'] } },
    });
    expect(renderOracleText(only)).toBe(
      "You may have this creature enter as a copy of any creature on the battlefield, except it's an Illusion in addition to its other types.",
    );
    expect(() =>
      parseCard({ ...CLONE, entryReplacement: { kind: 'entersAsCopyOfCreature', except: {} } }),
    ).toThrow();
  });
});
