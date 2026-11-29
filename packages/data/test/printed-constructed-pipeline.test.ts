import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { parsePrintedConstructedFormat, serializedPrintedConstructedFormatContent } from '@mtg/printed-card';
import {
  buildPrintedConstructedCandidate,
  finalizePrintedConstructedFormat,
  forgeCompletionResults,
} from '../src/printed-card/constructed-pipeline';

it('ships only admitted cards in every staged Standard constructed deck', () => {
  const read = (file: string) =>
    JSON.parse(readFileSync(new URL(`../data/${file}`, import.meta.url), 'utf8')) as unknown;
  const registry = read('printed-formats-v1.json') as {
    formats: { id: string; constructedFormatFile?: string; admissionDirectory?: string }[];
  };
  const refused: string[] = [];
  for (const entry of registry.formats) {
    if (entry.constructedFormatFile === undefined || entry.admissionDirectory === undefined) continue;
    const format = parsePrintedConstructedFormat(read(`${entry.id}/${entry.constructedFormatFile}`));
    if (format.rules.variant !== 'standard') continue;
    const admission = read(`${entry.id}/${entry.admissionDirectory}/admission.json`) as {
      cards: { id: string; review: string }[];
    };
    const admitted = new Set(
      admission.cards.filter((card) => card.review === 'reviewed').map((card) => card.id),
    );
    for (const deck of format.decks) {
      for (const slot of deck.cards) {
        if (!admitted.has(slot.physicalId)) refused.push(`${format.id}/${deck.id}: ${slot.name}`);
      }
    }
  }
  expect(refused).toEqual([]);
});

const sources = [
  {
    code: 'TST',
    catalogFormat: 'test-v1',
    catalogSha256: '1'.repeat(64),
    mtgjson: { url: 'https://example.com/TST.json', sha256: '2'.repeat(64), version: '1' },
  },
];

const basic = {
  physicalId: 'test-v1:0001:basic',
  correctedName: 'Plains',
  typeLine: 'Basic Land — Plains',
  oracleText: null,
};

const spell = {
  physicalId: 'test-v1:0002:spell',
  correctedName: 'Test Spell',
  typeLine: 'Creature — Test',
  oracleText: null,
};

/** More four-ofs: the fixture deck uses eight of them for 36 spells and 24 lands. */
const fillers = Array.from({ length: 10 }, (_, index) => ({
  physicalId: `test-v1:01${String(index)}:filler`,
  correctedName: `Test Filler ${String(index)}`,
  typeLine: 'Sorcery',
  oracleText: null,
}));

const nonbasicLand = {
  physicalId: 'test-v1:0003:land',
  correctedName: 'Test Haunt',
  typeLine: 'Land',
  oracleText: null,
};

const archetypes = {
  schemaVersion: 1 as const,
  formatId: 'test',
  archetypes: [
    {
      id: 'white-test',
      name: 'White Test',
      colors: ['W'] as const,
      signpost: { name: 'Test Spell', physicalId: spell.physicalId },
      plan: 'Cast Test Spell and attack.',
    },
  ],
};

function artifact(spellCount = 4, basicCount = 24) {
  return {
    schemaVersion: 1,
    kind: 'printed-constructed-deck',
    formatId: 'test',
    sourceCodes: ['TST'],
    archetype: {
      name: 'White Test',
      colors: ['W'],
      plan: 'Cast Test Spell and attack.',
    },
    spend: { spentUsd: 1, selectionUsd: 1, maxSpendUsd: 10 },
    deck: {
      id: 'white-test',
      name: 'White Test',
      commanders: [],
      cards: [
        { physicalId: spell.physicalId, name: spell.correctedName, count: spellCount },
        ...fillers
          .slice(0, 8)
          .map((filler) => ({ physicalId: filler.physicalId, name: filler.correctedName, count: 4 })),
        { physicalId: basic.physicalId, name: basic.correctedName, count: basicCount },
      ],
    },
  };
}

function loaded(value: unknown = artifact()) {
  return { archetypeId: 'white-test', status: 'loaded' as const, value };
}

const input = {
  id: 'test',
  name: 'Test Format',
  sources,
  archetypes,
  catalogs: [{ code: 'TST', cards: [basic, spell, nonbasicLand, ...fillers] }],
  admittedPhysicalIds: new Set([basic, spell, nonbasicLand, ...fillers].map((card) => card.physicalId)),
};

describe('printed constructed pipeline', () => {
  it('builds a candidate only from exact legal archetype artifacts', () => {
    const candidate = buildPrintedConstructedCandidate({ ...input, artifacts: [loaded()] });
    expect(candidate.results).toEqual([{ archetypeId: 'white-test', status: 'passed' }]);
    const format = candidate.format;
    if (format === null) throw new Error('expected candidate format');
    expect(format.decks).toHaveLength(1);
    expect(format.contentSha256).toBe(
      createHash('sha256').update(serializedPrintedConstructedFormatContent(format)).digest('hex'),
    );
  });

  it('reports illegal and unadmitted decks without shipping them', () => {
    const illegal = buildPrintedConstructedCandidate({ ...input, artifacts: [loaded(artifact(5, 23))] });
    expect(illegal.results[0]).toMatchObject({ archetypeId: 'white-test', status: 'failed' });
    expect(illegal.results[0]?.reason).toMatch(/appears 5 times/u);
    expect(illegal.format).toBeNull();

    const unadmitted = buildPrintedConstructedCandidate({
      ...input,
      admittedPhysicalIds: new Set([basic.physicalId, ...fillers.map((filler) => filler.physicalId)]),
      artifacts: [loaded()],
    });
    expect(unadmitted.results[0]?.reason).toMatch(/not Forge-admitted/u);
    expect(unadmitted.format).toBeNull();
  });

  it('requires exactly sixty cards', () => {
    const base = artifact();
    for (const basicCount of [23, 25]) {
      const candidate = buildPrintedConstructedCandidate({
        ...input,
        artifacts: [
          loaded({
            ...base,
            deck: {
              ...base.deck,
              cards: [...base.deck.cards.slice(0, -1), { ...base.deck.cards.at(-1)!, count: basicCount }],
            },
          }),
        ],
      });
      expect(candidate.results[0]?.reason).toMatch(/requires exactly 60/u);
      expect(candidate.format).toBeNull();
    }
  });

  it('ships only a land count a 60-card deck runs, nonbasic lands included', () => {
    // 24 basics and 36 spells is the fixture; each case trades spell copies for
    // lands so the deck stays at 60 and only the land count can refuse it.
    const withLands = (basics: number, haunts: number) => {
      const base = artifact(4, basics);
      const spells = 60 - basics - haunts;
      const cards = [
        ...[spell, ...fillers].map((card, index) => ({
          physicalId: card.physicalId,
          name: card.correctedName,
          count: Math.max(0, Math.min(4, spells - 4 * index)),
        })),
        { physicalId: basic.physicalId, name: basic.correctedName, count: basics },
        { physicalId: nonbasicLand.physicalId, name: nonbasicLand.correctedName, count: haunts },
      ].filter((slot) => slot.count > 0);
      return buildPrintedConstructedCandidate({
        ...input,
        artifacts: [loaded({ ...base, deck: { ...base.deck, cards } })],
      });
    };
    for (const [basics, haunts] of [
      [20, 0],
      [23, 4],
    ] as const) {
      expect(withLands(basics, haunts).results[0]).toEqual({ archetypeId: 'white-test', status: 'passed' });
    }
    for (const [basics, haunts, lands] of [
      [19, 0, 19],
      [24, 4, 28],
      [36, 4, 40],
    ] as const) {
      const candidate = withLands(basics, haunts);
      expect(candidate.results[0]?.reason).toBe(
        `${String(lands)} lands; a 60-card archetype deck runs 20 to 27`,
      );
      expect(candidate.format).toBeNull();
    }
  });

  it('requires a completed Forge game for every deck in the final format', () => {
    const candidate = buildPrintedConstructedCandidate({ ...input, artifacts: [loaded()] });
    expect(() => finalizePrintedConstructedFormat(candidate, new Map())).toThrow(/completed Forge game/u);
    expect(
      finalizePrintedConstructedFormat(candidate, new Map([['white-test', 'completed']])).decks,
    ).toHaveLength(1);
  });

  it('binds Forge receipts to one format and one result per archetype', () => {
    const candidate = buildPrintedConstructedCandidate({ ...input, artifacts: [loaded()] });
    const format = candidate.format;
    if (format === null) throw new Error('expected candidate format');
    const receipt = {
      schemaVersion: 1,
      formatId: 'test',
      formatSha256: format.contentSha256,
      results: [{ archetypeId: 'white-test', status: 'completed', decisions: 12, elapsedMs: 34 }],
    };
    expect(forgeCompletionResults(format, receipt)).toEqual(new Map([['white-test', 'completed']]));
    expect(() => forgeCompletionResults({ ...format, id: 'other' }, receipt)).toThrow(/receipt is for test/u);
    expect(() => forgeCompletionResults({ ...format, contentSha256: '9'.repeat(64) }, receipt)).toThrow(
      /receipt proves format/u,
    );
    expect(() =>
      forgeCompletionResults(format, {
        ...receipt,
        results: [...receipt.results, ...receipt.results],
      }),
    ).toThrow(/duplicate Forge result/u);
  });

  it('rejects card names that differ from the catalog printing', () => {
    const original = artifact();
    const wrongName = {
      ...original,
      deck: {
        ...original.deck,
        cards: original.deck.cards.map((slot, index) =>
          index === 0 ? { ...slot, name: 'Different Spell' } : slot,
        ),
      },
    };
    const candidate = buildPrintedConstructedCandidate({ ...input, artifacts: [loaded(wrongName)] });
    expect(candidate.results[0]).toMatchObject({ archetypeId: 'white-test', status: 'failed' });
    expect(candidate.results[0]?.reason).toMatch(/name|printing/u);
    expect(candidate.format).toBeNull();
  });

  it('preserves valid decks when another archetype artifact cannot be read', () => {
    const candidate = buildPrintedConstructedCandidate({
      ...input,
      artifacts: [
        loaded(),
        { archetypeId: 'missing-test', status: 'failed' as const, reason: 'artifact file is missing' },
      ],
    });
    expect(candidate.results).toEqual([
      { archetypeId: 'white-test', status: 'passed' },
      { archetypeId: 'missing-test', status: 'failed', reason: 'artifact file is missing' },
    ]);
    expect(candidate.format?.decks).toHaveLength(1);
  });
});
