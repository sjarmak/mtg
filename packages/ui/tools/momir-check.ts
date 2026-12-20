import { writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import type { Card, Rarity } from '@mtg/dsl';
import { canonicalJson, isAttachingAbility, parseCard } from '@mtg/dsl';
import { botSeat, createSession, replaySession, simpleAgent, stateFingerprint } from '@mtg/kernel';
import { compileCatalogs } from '../../dsl-coverage/tools/native-catalog';
import { dryadArborCard } from '../src/lab/compiled-momir';
import { MOMIR_DECK } from '../src/lab/curated-momir';
import { stageCuratedMomir } from './stage-curated-momir';

const GAMES = 12;

type Row = ReturnType<typeof compileCatalogs>['rows'][number];

export interface MomirCoverage {
  readonly creatures: number;
  readonly compiled: number;
  readonly share: number;
  readonly byManaValue: Record<string, { creatures: number; compiled: number }>;
  readonly emptyBuckets: number[];
}

export interface MomirCurated {
  readonly entries: number;
  readonly stale: string[];
}

export interface MomirGames {
  readonly pool: number;
  readonly games: number;
  readonly failures: string[];
}

const isCreature = (row: Row): boolean => /\bCreature\b/.test(row.source.typeLine);
const isInstantOrSorcery = (row: Row): boolean => /\b(Instant|Sorcery)\b/.test(row.source.typeLine);
const isEquipment = (row: Row): boolean => /\bEquipment\b/.test(row.source.typeLine);
const compiled = (row: Row): boolean => Boolean(row.rules) && !row.refusal;

/** Every creature card in the printed catalogs, and how many of them the native compiler defines. */
export function momirCoverage(rows: readonly Row[]): MomirCoverage {
  const byManaValue: Record<string, { creatures: number; compiled: number }> = {};
  let done = 0;
  const creatures = rows.filter(isCreature);
  for (const row of creatures) {
    const bucket = (byManaValue[String(row.source.manaValue)] ??= { creatures: 0, compiled: 0 });
    bucket.creatures += 1;
    if (compiled(row)) {
      bucket.compiled += 1;
      done += 1;
    }
  }
  const highest = Math.max(...creatures.map((row) => row.source.manaValue));
  const emptyBuckets = Array.from({ length: highest + 1 }, (_, x) => x).filter(
    (x) => (byManaValue[String(x)]?.compiled ?? 0) === 0,
  );
  return {
    creatures: creatures.length,
    compiled: done,
    share: done / creatures.length,
    byManaValue,
    emptyBuckets,
  };
}

function rulesOf(card: Card): string {
  const { id: _id, set: _set, rarity: _rarity, ...rules } = card as Card & Record<string, unknown>;
  return canonicalJson(rules);
}

/** Each creature the app ships for Momir must equal what the compiler emits today. */
export function curatedMomirCurrent(rows: readonly Row[], repoRoot: string): MomirCurated {
  const entries = stageCuratedMomir(repoRoot).entries;
  const byOracle = new Map(rows.map((row) => [row.oracleId, row]));
  const stale = entries
    .filter(({ oracleId, card }) => {
      const row = byOracle.get(oracleId);
      return row === undefined || !compiled(row) || canonicalJson(row.rules) !== rulesOf(card);
    })
    .map(({ card }) => card.name);
  return { entries: entries.length, stale };
}

export interface MomirPrintingMeta {
  readonly setCode: string;
  readonly rarity: Rarity;
}

const PRINTED_PHYSICAL_ID_SET_RE = /^([a-z0-9]{3,5})-printed-v1:/i;

function printingFor(
  row: Row,
  printingByName?: ReadonlyMap<string, MomirPrintingMeta>,
): MomirPrintingMeta | undefined {
  const fromCatalog =
    printingByName?.get(row.source.name) ?? printingByName?.get(row.source.faces[0]?.name ?? '');
  if (fromCatalog !== undefined) return fromCatalog;
  for (const printing of row.printings) {
    const match = PRINTED_PHYSICAL_ID_SET_RE.exec(printing.physicalId);
    if (match?.[1] !== undefined) {
      return { setCode: match[1].toUpperCase(), rarity: 'uncommon' };
    }
  }
  return undefined;
}

/** Compiled creatures that can enter as a Momir token: the same entry rules the stager enforces. */
export function compiledMomirPool(
  rows: readonly Row[],
  printingByName?: ReadonlyMap<string, MomirPrintingMeta>,
): Card[] {
  const pool: Card[] = [];
  for (const row of rows.filter((entry) => isCreature(entry) && compiled(entry))) {
    const printing = printingFor(row, printingByName);
    const card = parseCard({
      ...row.rules,
      id: `momir-${pool.length + 1}`,
      set: { code: printing?.setCode ?? 'CUB', collectorNumber: pool.length + 1 },
      rarity: printing?.rarity ?? 'common',
    } as never);
    if (
      card.kind === 'creature' &&
      (card.entryReplacement === undefined || card.entryReplacement.kind === 'entersTapped') &&
      !card.keywordAbilities?.some(({ kind }) => kind === 'unleash')
    ) {
      pool.push(card);
    }
  }
  if (!pool.some((card) => card.name === 'Dryad Arbor')) {
    const number = pool.length + 1;
    pool.push(dryadArborCard(`momir-${number}`, { code: 'FUT', collectorNumber: 174 }));
  }
  return pool;
}

/** Compiled instants and sorceries for the Jhoira of the Ghitu Avatar pool. */
export function compiledJhoiraPool(
  rows: readonly Row[],
  printingByName?: ReadonlyMap<string, MomirPrintingMeta>,
): Card[] {
  const pool: Card[] = [];
  for (const row of rows.filter((entry) => isInstantOrSorcery(entry) && compiled(entry))) {
    const printing = printingFor(row, printingByName);
    const card = parseCard({
      ...row.rules,
      id: `jhoira-${pool.length + 1}`,
      set: { code: printing?.setCode ?? 'CUB', collectorNumber: pool.length + 1 },
      rarity: printing?.rarity ?? 'common',
    } as never);
    if (card.kind === 'instant' || card.kind === 'sorcery') {
      pool.push(card);
    }
  }
  return pool;
}

/** Compiled Equipment artifacts with an equip/attaching ability for the Stonehewer Giant Avatar pool. */
export function compiledStonehewerPool(
  rows: readonly Row[],
  printingByName?: ReadonlyMap<string, MomirPrintingMeta>,
): Card[] {
  const pool: Card[] = [];
  for (const row of rows.filter((entry) => isEquipment(entry) && compiled(entry))) {
    const printing = printingFor(row, printingByName);
    const card = parseCard({
      ...row.rules,
      id: `stonehewer-${pool.length + 1}`,
      set: { code: printing?.setCode ?? 'CUB', collectorNumber: pool.length + 1 },
      rarity: printing?.rarity ?? 'common',
    } as never);
    if (
      card.kind === 'artifact' &&
      card.subtypes.includes('Equipment') &&
      card.abilities.some(isAttachingAbility) &&
      (card.entryReplacement === undefined || card.entryReplacement.kind === 'entersTapped')
    ) {
      pool.push(card);
    }
  }
  return pool;
}

/** Seeded Momir games between two bots; each is replayed from its seed and must reach the same state. */
export function playMomirGames(label: string, pool: readonly Card[], games = GAMES): MomirGames {
  const failures: string[] = [];
  const decks = [
    { name: 'A', cards: MOMIR_DECK },
    { name: 'B', cards: MOMIR_DECK },
  ] as const;
  const seats = [botSeat(simpleAgent('A')), botSeat(simpleAgent('B'))] as const;
  for (let index = 0; index < games; index += 1) {
    const setup = { seed: `momir-${label}-${index}`, decks, momirPool: pool };
    try {
      const first = createSession(setup, seats);
      const again = replaySession(setup, seats, first.choices);
      const made = first.events.filter((event) => event.type === 'tokenCreated').length;
      if (first.pending !== null || first.state.result === undefined)
        failures.push(`${label} #${index}: the game did not end`);
      else if (made === 0) failures.push(`${label} #${index}: no Momir creature entered`);
      else if (stateFingerprint(first.state) !== stateFingerprint(again.state)) {
        failures.push(`${label} #${index}: replay from the seed diverged`);
      }
    } catch (error) {
      failures.push(`${label} #${index}: ${String(error).slice(0, 300)}`);
    }
  }
  return { pool: pool.length, games, failures };
}

export function momirReport(repoRoot: string) {
  const rows = compileCatalogs(`${repoRoot}/packages/data/data`).rows;
  const curated = stageCuratedMomir(repoRoot).entries.map(({ card }) => card);
  return {
    coverage: momirCoverage(rows),
    curated: curatedMomirCurrent(rows, repoRoot),
    curatedGames: playMomirGames('curated', curated),
    compiledGames: playMomirGames('compiled', compiledMomirPool(rows)),
  };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const report = momirReport(process.cwd());
  const path = process.argv[2];
  if (path) writeFileSync(path, `${JSON.stringify(report, null, 2)}\n`);
  const { coverage, curated, curatedGames, compiledGames } = report;
  const failures = [...curatedGames.failures, ...compiledGames.failures];
  process.stdout.write(
    `momir: ${coverage.compiled}/${coverage.creatures} creatures compile (${(coverage.share * 100).toFixed(1)}%); empty buckets ${coverage.emptyBuckets.join(',') || 'none'}; curated ${curated.entries} entries, ${curated.stale.length} stale; games ${curatedGames.games}+${compiledGames.games} on pools ${curatedGames.pool}/${compiledGames.pool}; ${failures.length} failures\n`,
  );
  for (const failure of failures) process.stderr.write(`momir: ${failure}\n`);
  process.exitCode = failures.length === 0 ? 0 : 1;
}
