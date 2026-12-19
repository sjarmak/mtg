import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, unlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { EXAMPLE_SET, isBasicLand } from '@mtg/dsl';
import {
  nativeLimitedCapabilitySha256,
  nativeLimitedDocumentDigests,
  produceNativeLimitedJourney,
} from '@mtg/dsl-coverage';
import {
  NATIVE_LIMITED_MODES,
  NATIVE_LIMITED_QUALIFICATION_FILENAME,
} from '../../src/lab/native-limited-qualification';
import type {
  NativeLimitedJourney,
  NativeLimitedMode,
  NativeLimitedQualification,
} from '../../src/lab/native-limited-qualification';
import type { ResolvedSet } from '../../tools/resolve-set';
import { stageNativeLimited } from '../../tools/stage-native-limited';
import { stageSetBundles } from '../../tools/stage-set-bundles';

const document = JSON.stringify({
  set: { code: 'AAA', name: 'First Set', origin: 'official' },
  cards: EXAMPLE_SET,
  reduction: {
    collation: {
      sheets: [
        {
          name: 'spells',
          weights: Object.fromEntries(
            EXAMPLE_SET.filter((card) => !isBasicLand(card)).map((card) => [card.id, 1]),
          ),
        },
      ],
      boosters: [{ contents: { spells: 12 }, weight: 1 }],
    },
  },
});

const digest = (bytes: string): string => createHash('sha256').update(bytes).digest('hex');
const evidence = new Map<string, string>();
let qualified: NativeLimitedQualification;
let receipt: NativeLimitedQualification;
let root: string;
let set: ResolvedSet;

function receiptPath(): string {
  return join(root, NATIVE_LIMITED_QUALIFICATION_FILENAME);
}

function writeReceipt(): void {
  writeFileSync(receiptPath(), JSON.stringify(receipt));
}

function firstJourney(mode: NativeLimitedMode): NativeLimitedJourney {
  const journey = receipt.modes[mode]?.journeys[0];
  if (journey === undefined) throw new Error(`missing ${mode} journey`);
  return journey;
}

function replaceFirstJourney(mode: NativeLimitedMode, journey: NativeLimitedJourney): void {
  receipt = {
    ...receipt,
    modes: {
      ...receipt.modes,
      [mode]: { journeys: [journey, ...(receipt.modes[mode]?.journeys.slice(1) ?? [])] },
    },
  };
  writeReceipt();
}

function stage(): ReturnType<typeof stageSetBundles> {
  return stageSetBundles({ entries: [{ set, selected: true }], refused: [] }, join(root, 'public'), root);
}

describe('source-bound native Limited staging', () => {
  beforeAll(() => {
    const journeys = (mode: NativeLimitedMode): NativeLimitedJourney[] =>
      [7, 8].map((seed) => {
        const match = produceNativeLimitedJourney(document, mode, seed);
        const path = `native-limited-evidence/${mode}/${String(seed)}/match.json`;
        const bytes = JSON.stringify(match);
        evidence.set(path, bytes);
        return {
          seed,
          poolSha256: match.poolSha256,
          deckSha256: match.deckSha256,
          evidence: { path, sha256: digest(bytes) },
        };
      });
    qualified = {
      formatVersion: 1,
      ...nativeLimitedDocumentDigests(document),
      capabilitySha256: nativeLimitedCapabilitySha256(),
      modes: { draft: { journeys: journeys('draft') }, sealed: { journeys: journeys('sealed') } },
    };
  }, 120000);

  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'mtg-limited-staging-'));
    set = {
      ok: true,
      path: join(root, 'set.json'),
      what: 'a qualified set',
      cardCount: EXAMPLE_SET.length,
      json: document,
    };
    writeFileSync(set.path, document);
    for (const [path, bytes] of evidence) {
      const file = join(root, path);
      mkdirSync(dirname(file), { recursive: true });
      writeFileSync(file, bytes);
    }
    receipt = qualified;
    writeReceipt();
  });

  afterEach(() => {
    rmSync(root, { recursive: true, force: true });
  });

  it('enables both Draft and Sealed after replaying their source-bound journeys', async () => {
    const result = await stage();
    expect(result.index.sets[0]?.nativeLimitedModes).toEqual(['draft', 'sealed']);
    expect(result.refused).toEqual([]);
  }, 120000);

  it.each(NATIVE_LIMITED_MODES)(
    'enables %s without inventing the other mode',
    async (mode) => {
      const journeys = receipt.modes[mode];
      if (journeys === undefined) throw new Error(`missing ${mode} evidence`);
      receipt = { ...receipt, modes: { [mode]: journeys } };
      writeReceipt();
      const result = await stage();
      expect(result.index.sets[0]?.nativeLimitedModes).toEqual([mode]);
      expect(result.refused).toEqual([]);
    },
    120000,
  );

  it('leaves modes unavailable without a receipt and reports no invalid evidence', async () => {
    unlinkSync(receiptPath());
    const result = await stage();
    expect(result.index.sets[0]?.nativeLimitedModes).toBeUndefined();
    expect(result.refused).toEqual([]);
  });

  it.each(NATIVE_LIMITED_MODES)(
    'refuses %s when its evidence file is missing',
    async (mode) => {
      unlinkSync(join(root, firstJourney(mode).evidence.path));
      const result = await stage();
      expect(result.index.sets[0]?.nativeLimitedModes ?? []).not.toContain(mode);
      expect(result.refused.join('\n')).toContain('ENOENT');
    },
    120000,
  );

  it.each(NATIVE_LIMITED_MODES)(
    'refuses %s when raw evidence bytes change',
    async (mode) => {
      const path = join(root, firstJourney(mode).evidence.path);
      writeFileSync(path, `${readFileSync(path, 'utf8')}\n`);
      const result = await stage();
      expect(result.index.sets[0]?.nativeLimitedModes ?? []).not.toContain(mode);
      expect(result.refused.join('\n')).toContain('evidence digest mismatch');
    },
    120000,
  );

  it.each(['documentSha256', 'collationSha256', 'capabilitySha256'] as const)(
    'refuses source-mismatched %s even with valid evidence files',
    async (field) => {
      receipt = { ...receipt, [field]: '0'.repeat(64) };
      writeReceipt();
      const result = await stage();
      expect(result.index.sets[0]?.nativeLimitedModes).toBeUndefined();
      expect(result.refused.join('\n')).toContain('source or capability binding mismatch');
    },
  );

  it('refuses evidence from another document even after the receipt source binding is refreshed', async () => {
    const json = document.replace('First Set', 'Second Set');
    expect(json).not.toEqual(document);
    set = { ...set, json };
    writeFileSync(set.path, json);
    receipt = { ...receipt, ...nativeLimitedDocumentDigests(json) };
    writeReceipt();
    const result = await stage();
    expect(result.index.sets[0]?.nativeLimitedModes).toBeUndefined();
    expect(result.refused.join('\n')).toContain('documentSha256');
  }, 120000);

  it.each(NATIVE_LIMITED_MODES)(
    'refuses %s forged replay with an updated byte hash',
    async (mode) => {
      const journey = firstJourney(mode);
      const bytes = evidence.get(journey.evidence.path);
      if (bytes === undefined) throw new Error('missing recorded evidence');
      const match = JSON.parse(bytes) as ReturnType<typeof produceNativeLimitedJourney>;
      const forged = JSON.stringify({
        ...match,
        replay: { ...match.replay, choices: match.replay.choices.slice(0, -1) },
      });
      writeFileSync(join(root, journey.evidence.path), forged);
      replaceFirstJourney(mode, {
        ...journey,
        evidence: { ...journey.evidence, sha256: digest(forged) },
      });
      const result = await stage();
      expect(result.index.sets[0]?.nativeLimitedModes ?? []).not.toContain(mode);
      expect(result.refused.join('\n')).toContain('native Limited');
    },
    120000,
  );

  it.each(['poolSha256', 'deckSha256'] as const)(
    'refuses a forged journey %s summary',
    async (field) => {
      const journey = firstJourney('draft');
      replaceFirstJourney('draft', {
        ...journey,
        ...(field === 'poolSha256'
          ? { poolSha256: '0'.repeat(64) }
          : { deckSha256: ['0'.repeat(64), journey.deckSha256[1]] as [string, string] }),
      });
      const result = await stage();
      expect(result.index.sets[0]?.nativeLimitedModes ?? []).not.toContain('draft');
      expect(result.refused.join('\n')).toContain('journey binding mismatch');
    },
    120000,
  );
});

describe('self-qualifying official sets', () => {
  it('leaves an M11 set without a collation block unqualified instead of throwing', () => {
    const dir = mkdtempSync(join(tmpdir(), 'self-qualify-none-'));
    try {
      const json = JSON.stringify({ set: { code: 'M11', name: 'x', origin: 'official' }, cards: [] });
      const path = join(dir, 'set.json');
      writeFileSync(path, json);
      expect(stageNativeLimited({ path, json } as ResolvedSet)).toEqual({ modes: [], refused: [] });
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('writes and then reuses a receipt for M11 and leaves other codes unqualified', () => {
    const dir = mkdtempSync(join(tmpdir(), 'self-qualify-'));
    try {
      const m11 = document.replace('"code":"AAA"', '"code":"M11"');
      const path = join(dir, 'set.json');
      writeFileSync(path, m11);
      const first = stageNativeLimited({ path, json: m11 } as ResolvedSet);
      expect(first).toEqual({ modes: ['draft', 'sealed'], refused: [] });
      const receiptFile = join(dir, NATIVE_LIMITED_QUALIFICATION_FILENAME);
      const written = readFileSync(receiptFile, 'utf8');
      expect(stageNativeLimited({ path, json: m11 } as ResolvedSet).modes).toEqual(['draft', 'sealed']);
      expect(readFileSync(receiptFile, 'utf8')).toBe(written);
      unlinkSync(receiptFile);
      const other = join(dir, 'other');
      mkdirSync(other);
      writeFileSync(join(other, 'set.json'), document);
      expect(stageNativeLimited({ path: join(other, 'set.json'), json: document } as ResolvedSet)).toEqual({
        modes: [],
        refused: [],
      });
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }, 120_000);
});
