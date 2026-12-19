import { describe, expect, it } from 'vitest';
import { renderOracleText, safeParseCard, type CardInput } from '@mtg/dsl';

const sphere = (entry: object = {}): CardInput =>
  ({
    kind: 'artifact',
    id: 'tst-sphere',
    name: 'Sphere of the Suns',
    rarity: 'uncommon',
    set: { code: 'TST', collectorNumber: 11 },
    manaCost: { generic: 2 },
    colors: [],
    printedEntryReference: 'thisArtifact',
    entryReplacement: {
      kind: 'entersWithCounters',
      counter: 'charge',
      count: 3,
      alsoEntersTapped: true,
      ...entry,
    },
    abilities: [
      {
        kind: 'activated',
        cost: { mana: {}, tapSelf: true, removeCounter: { counter: 'charge', count: 1 } },
        effects: [{ kind: 'addMana', produces: ['W', 'U', 'B', 'R', 'G'], amount: 1 }],
      },
    ],
  }) as unknown as CardInput;

const anatomist = (second: object): CardInput =>
  ({
    kind: 'creature',
    id: 'tst-anatomist',
    name: 'Vedalken Anatomist',
    rarity: 'uncommon',
    set: { code: 'TST', collectorNumber: 12 },
    manaCost: { generic: 2, U: 1 },
    colors: ['U'],
    power: 1,
    toughness: 2,
    abilities: [
      {
        kind: 'activated',
        cost: { mana: { generic: 2, U: 1 }, tapSelf: true },
        effects: [
          { kind: 'putCounters', counter: 'minusOneMinusOne', count: 1, target: { kind: 'targetCreature' } },
          second,
        ],
      },
    ],
  }) as unknown as CardInput;

describe('enters tapped with counters, and tap-or-untap that creature', () => {
  it('prints the combined entry line, and the plain one without the flag', () => {
    const tapped = safeParseCard(sphere());
    expect(tapped.ok).toBe(true);
    if (tapped.ok)
      expect(renderOracleText(tapped.card)).toContain(
        'This artifact enters tapped and with three charge counters on it.',
      );
    const plain = safeParseCard({
      ...(sphere() as object),
      entryReplacement: { kind: 'entersWithCounters', counter: 'charge', count: 3 },
    } as never);
    expect(plain.ok).toBe(true);
    if (plain.ok)
      expect(renderOracleText(plain.card)).toContain('This artifact enters with three charge counters');
  });

  it('accepts tap-or-untap on the creature an earlier effect chose', () => {
    expect(
      safeParseCard(anatomist({ kind: 'tapOrUntapPermanent', target: { kind: 'thatCreature' } })).ok,
    ).toBe(true);
  });

  it('refuses tap-or-untap on that creature when nothing earlier chose one', () => {
    const lone = anatomist({ kind: 'tapOrUntapPermanent', target: { kind: 'thatCreature' } }) as unknown as {
      abilities: { effects: unknown[] }[];
    };
    lone.abilities[0]!.effects = [lone.abilities[0]!.effects[1]];
    expect(safeParseCard(lone as never).ok).toBe(false);
  });
});
