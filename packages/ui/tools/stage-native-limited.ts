import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { z } from 'zod';
import {
  nativeLimitedCapabilitySha256,
  nativeLimitedDocumentDigests,
  produceNativeLimitedJourney,
  validateNativeLimitedJourney,
} from '@mtg/dsl-coverage';
import {
  NATIVE_LIMITED_MODES,
  NATIVE_LIMITED_QUALIFICATION_FILENAME,
  readNativeLimitedQualification,
} from '../src/lab/native-limited-qualification';
import type { NativeLimitedJourney, NativeLimitedMode } from '../src/lab/native-limited-qualification';
import type { ResolvedSet } from './resolve-set';

interface NativeLimitedStaging {
  readonly modes: readonly NativeLimitedMode[];
  readonly refused: readonly string[];
}

function validateJourney(set: ResolvedSet, mode: NativeLimitedMode, journey: NativeLimitedJourney): void {
  const bytes = readFileSync(join(dirname(set.path), journey.evidence.path));
  if (createHash('sha256').update(bytes).digest('hex') !== journey.evidence.sha256)
    throw new Error(`native Limited evidence digest mismatch: ${journey.evidence.path}`);
  const match = validateNativeLimitedJourney(set.json, JSON.parse(bytes.toString('utf8')) as unknown);
  if (
    match.mode !== mode ||
    match.seed !== journey.seed ||
    match.poolSha256 !== journey.poolSha256 ||
    match.deckSha256.some((digest, seat) => digest !== journey.deckSha256[seat])
  )
    throw new Error(`native Limited journey binding mismatch: ${journey.evidence.path}`);
}

export const SELF_QUALIFYING_CODES: ReadonlySet<string> = new Set([
  'AVR',
  'BNG',
  'DOM',
  'GTC',
  'ISD',
  'JOU',
  'KTK',
  'LRW',
  'M10',
  'M11',
  'M12',
  'M13',
  'M14',
  'M15',
  'MBS',
  'NPH',
  'ORI',
  'ROE',
  'RTR',
  'SOM',
  'THS',
  'XLN',
  'ZEN',
]);
const QUALIFYING_SEEDS = [7, 8] as const;

function writeQualification(set: ResolvedSet): void {
  const modes: Record<string, { journeys: unknown[] }> = {};
  for (const mode of NATIVE_LIMITED_MODES) {
    const journeys = QUALIFYING_SEEDS.map((seed) => {
      const match = produceNativeLimitedJourney(set.json, mode, seed);
      validateNativeLimitedJourney(set.json, match);
      const path = `native-limited-evidence/${mode}/${String(seed)}/match.json`;
      const bytes = `${JSON.stringify(match, null, 2)}\n`;
      mkdirSync(dirname(join(dirname(set.path), path)), { recursive: true });
      writeFileSync(join(dirname(set.path), path), bytes);
      return {
        seed,
        poolSha256: match.poolSha256,
        deckSha256: match.deckSha256,
        evidence: { path, sha256: createHash('sha256').update(bytes).digest('hex') },
      };
    });
    modes[mode] = { journeys };
  }
  const receipt = {
    formatVersion: 1,
    ...nativeLimitedDocumentDigests(set.json),
    capabilitySha256: nativeLimitedCapabilitySha256(),
    modes,
  };
  writeFileSync(
    join(dirname(set.path), NATIVE_LIMITED_QUALIFICATION_FILENAME),
    `${JSON.stringify(receipt, null, 2)}\n`,
  );
}

function qualifyKnownSet(set: ResolvedSet): string | null {
  const code = z
    .object({
      set: z.object({ code: z.string() }),
      reduction: z.object({ collation: z.record(z.string(), z.unknown()) }),
    })
    .safeParse(JSON.parse(set.json) as unknown);
  if (!code.success || !SELF_QUALIFYING_CODES.has(code.data.set.code)) return null;
  const digests = nativeLimitedDocumentDigests(set.json);
  type Bound = { documentSha256?: string; collationSha256?: string; capabilitySha256?: string };
  let current: Bound | null = null;
  try {
    current = JSON.parse(
      readFileSync(join(dirname(set.path), NATIVE_LIMITED_QUALIFICATION_FILENAME), 'utf8'),
    ) as Bound;
  } catch {
    current = null;
  }
  if (
    current?.documentSha256 === digests.documentSha256 &&
    current.collationSha256 === digests.collationSha256 &&
    current.capabilitySha256 === nativeLimitedCapabilitySha256()
  )
    return null;
  try {
    writeQualification(set);
    return null;
  } catch (error: unknown) {
    return `${set.path} could not be qualified for native Limited: ${String(error)}`;
  }
}

export function stageNativeLimited(set: ResolvedSet): NativeLimitedStaging {
  const failure = qualifyKnownSet(set);
  if (failure !== null) return { modes: [], refused: [failure] };
  const path = join(dirname(set.path), NATIVE_LIMITED_QUALIFICATION_FILENAME);
  let raw: string;
  try {
    raw = readFileSync(path, 'utf8');
  } catch (error: unknown) {
    if (error instanceof Error && 'code' in error && error.code === 'ENOENT')
      return { modes: [], refused: [] };
    return { modes: [], refused: [`${path}: ${String(error)}`] };
  }
  try {
    const result = readNativeLimitedQualification(JSON.parse(raw) as unknown, path);
    if (!result.ok) throw new Error(result.message);
    const { receipt } = result;
    const digests = nativeLimitedDocumentDigests(set.json);
    if (
      receipt.documentSha256 !== digests.documentSha256 ||
      receipt.collationSha256 !== digests.collationSha256 ||
      receipt.capabilitySha256 !== nativeLimitedCapabilitySha256()
    )
      throw new Error('native Limited source or capability binding mismatch');
    const modes: NativeLimitedMode[] = [];
    for (const mode of NATIVE_LIMITED_MODES) {
      const evidence = receipt.modes[mode];
      if (evidence === undefined) continue;
      for (const journey of evidence.journeys) validateJourney(set, mode, journey);
      modes.push(mode);
    }
    return { modes, refused: [] };
  } catch (error: unknown) {
    return { modes: [], refused: [`${path} refused native Limited: ${String(error)}`] };
  }
}
