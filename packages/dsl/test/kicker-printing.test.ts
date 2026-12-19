import { describe, expect, it } from 'vitest';
import { mana, parseCard, renderOracleText, type CardInput } from '@mtg/dsl';

const entry = (counter: string, count: number) => ({
  kind: 'entersWithCounters',
  counter,
  count: { kind: 'timesKicked', each: count },
});

describe('kicked entry counters print as the pinned Oracle lines', () => {
  it('Everflowing Chalice: "This artifact enters with a charge counter on it for each time it was kicked."', () => {
    const chalice = parseCard({
      kind: 'artifact',
      id: 'tst-chalice',
      name: 'Everflowing Chalice',
      rarity: 'uncommon',
      set: { code: 'TST', collectorNumber: 1 },
      manaCost: mana({}),
      kicker: { cost: mana({ generic: 2 }), multi: true, printedReminder: true },
      printedEntryReference: 'thisArtifact',
      entryReplacement: entry('charge', 1),
    } as unknown as CardInput);
    expect(renderOracleText(chalice).split('\n')).toEqual([
      'Multikicker {2} (You may pay an additional {2} any number of times as you cast this spell.)',
      'This artifact enters with a charge counter on it for each time it was kicked.',
    ]);
  });

  it('Skyclave Shade: "If this creature was kicked, it enters with two +1/+1 counters on it."', () => {
    const shade = parseCard({
      kind: 'creature',
      id: 'tst-shade',
      name: 'Skyclave Shade',
      rarity: 'uncommon',
      set: { code: 'TST', collectorNumber: 2 },
      manaCost: mana({ generic: 1, B: 1 }),
      colors: ['B'],
      power: 3,
      toughness: 2,
      kicker: { cost: mana({ generic: 2, B: 1 }) },
      printedEntryReference: 'thisCreature',
      entryReplacement: entry('plusOnePlusOne', 2),
    } as unknown as CardInput);
    expect(renderOracleText(shade).split('\n')).toEqual([
      'Kicker {2}{B}',
      'If this creature was kicked, it enters with two +1/+1 counters on it.',
    ]);
  });

  it('Flametongue Yearling: a creature with multikicker prints "This creature enters with a +1/+1 counter on it for each time it was kicked."', () => {
    const yearling = parseCard({
      kind: 'creature',
      id: 'tst-yearling',
      name: 'Flametongue Yearling',
      rarity: 'uncommon',
      set: { code: 'TST', collectorNumber: 3 },
      manaCost: mana({ R: 2 }),
      colors: ['R'],
      power: 2,
      toughness: 2,
      kicker: { cost: mana({ generic: 2 }), multi: true, printedReminder: true },
      printedEntryReference: 'thisCreature',
      entryReplacement: entry('plusOnePlusOne', 1),
    } as unknown as CardInput);
    expect(renderOracleText(yearling).split('\n')).toContain(
      'This creature enters with a +1/+1 counter on it for each time it was kicked.',
    );
  });
});
