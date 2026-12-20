/**
 * Fetches and calibrates public community Limited ratings onto Draftmancer's
 * [0.0, 5.0] scale for our staged native Draft/Sealed sets:
 * - Draftsim human-curated Limited set ratings (`draftsim.com/generated/<SET>.js`)
 *   for sets published directly by Draftsim (e.g. AKH, HOU, KLD, AER, DOM, XLN, ORI).
 * - Draftmancer / CubeCobra community Elo (`Senryoku/Draftmancer` `cubecobra-ratings.json`)
 *   with within-set z-score calibration onto [0.5, 4.8] for pre-Arena and other
 *   sets (e.g. ISD, DKA, AVR, RTR, GTC, DGM, ROE, ZEN, SOM, MBS, NPH, THS, BNG, JOU, M10-M15).
 *
 * Usage:
 *   npx tsx packages/metrics/tools/ingest-community-ratings.ts
 */
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

interface CatalogCard {
  readonly name: string;
  readonly oracleId: string;
  readonly typeLine: string;
  readonly faces?: readonly { readonly name: string }[];
}

interface CatalogDoc {
  readonly cards: readonly CatalogCard[];
}

export interface StagedCommunitySetRatings {
  readonly source: string;
  readonly sourceUrl: string;
  readonly ratings: Readonly<Record<string, number>>;
}

export interface StagedCommunityRatingsFile {
  readonly schemaVersion: 1;
  readonly sets: Readonly<Record<string, StagedCommunitySetRatings>>;
}

const DATA_DIR = 'packages/data/data';
const PRINTED_FORMATS_PATH = 'packages/data/data/printed-formats-v1.json';
const OUT_PATH = 'packages/metrics/data/community-limited-ratings-v1.json';

const DRAFTSIM_URL = (code: string): string => `https://draftsim.com/generated/${code}.js`;
const CUBECOCBRA_URL =
  'https://raw.githubusercontent.com/Senryoku/Draftmancer/master/data/cubecobra-ratings.json';

const BASIC_NAMES = new Set(['plains', 'island', 'swamp', 'mountain', 'forest', 'wastes']);
const SPECIAL_SET_CODES = new Set(['MP2', 'MPS', 'EXP', 'MOM', 'SCD']);

function normKey(name: string): string {
  return name.trim().toLowerCase();
}

function alphaKey(name: string): string {
  return name.toLowerCase().replace(/[^a-z0-9]/g, '');
}

function roundTwo(value: number): number {
  return Math.round(value * 100) / 100;
}

function clampRating(value: number): number {
  return Math.max(0, Math.min(5, value));
}

function discoverCatalogs(dataDir: string): ReadonlyMap<string, readonly CatalogCard[]> {
  const result = new Map<string, readonly CatalogCard[]>();
  const walk = (dir: string): void => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const full = join(dir, entry.name);
      if (entry.isDirectory()) {
        walk(full);
        continue;
      }
      const match = /^([a-z0-9]{2,5})-printed-catalog-v1\.json$/i.exec(entry.name);
      if (match?.[1] === undefined) continue;
      const code = match[1].toUpperCase();
      if (SPECIAL_SET_CODES.has(code)) continue;
      const doc = JSON.parse(readFileSync(full, 'utf8')) as CatalogDoc;
      result.set(code, doc.cards);
    }
  };
  walk(dataDir);
  return result;
}

function targetSetCodes(catalogs: ReadonlyMap<string, readonly CatalogCard[]>): readonly string[] {
  const codes = new Set<string>();
  if (existsSync(PRINTED_FORMATS_PATH)) {
    const reg = JSON.parse(readFileSync(PRINTED_FORMATS_PATH, 'utf8')) as {
      readonly formats: readonly {
        readonly id: string;
        readonly catalogs: readonly { readonly file: string }[];
      }[];
    };
    for (const fmt of reg.formats) {
      if (fmt.id === 'commander-precons' || fmt.id === 'momir-basic' || fmt.id === 'scd') continue;
      for (const cat of fmt.catalogs) {
        const m = /^([a-z0-9]{2,5})-printed-catalog-v1\.json$/i.exec(cat.file);
        if (m?.[1] === undefined) continue;
        const upper = m[1].toUpperCase();
        if (catalogs.has(upper)) codes.add(upper);
      }
    }
  }
  return [...codes].sort();
}

function recordCardRating(
  out: Record<string, number>,
  cardName: string,
  frontName: string | undefined,
  rating: number,
): void {
  const rounded = roundTwo(clampRating(rating));
  out[normKey(cardName)] = rounded;
  if (frontName !== undefined && frontName.length > 0 && normKey(frontName) !== normKey(cardName)) {
    out[normKey(frontName)] = rounded;
  }
}

async function fetchDraftsimSet(
  code: string,
  catalogCards: readonly CatalogCard[],
): Promise<StagedCommunitySetRatings | null> {
  const url = DRAFTSIM_URL(code);
  const res = await fetch(url);
  if (!res.ok) return null;
  const text = await res.text();
  const matches = [...text.matchAll(/name:"([^"]+)"[^}]*?myrating:"([^"]+)"/g)];
  if (matches.length === 0) return null;

  const catalogByAlpha = new Map<string, CatalogCard>();
  for (const card of catalogCards) {
    catalogByAlpha.set(alphaKey(card.name), card);
    const front = card.faces?.[0]?.name;
    if (front !== undefined) catalogByAlpha.set(alphaKey(front), card);
  }

  const ratings: Record<string, number> = {};
  for (const match of matches) {
    const rawName = match[1]?.replace(/_/g, ' ') ?? '';
    const parsed = Number.parseFloat(match[2] ?? '');
    if (!rawName || !Number.isFinite(parsed)) continue;
    const matched = catalogByAlpha.get(alphaKey(rawName));
    if (BASIC_NAMES.has(normKey(rawName))) {
      ratings[normKey(rawName)] = 0;
    } else if (matched !== undefined) {
      recordCardRating(ratings, matched.name, matched.faces?.[0]?.name, parsed);
    } else {
      ratings[normKey(rawName)] = roundTwo(clampRating(parsed));
    }
  }
  for (const card of catalogCards) {
    if (/^Basic Land\b/.test(card.typeLine)) {
      ratings[normKey(card.name)] = 0;
    }
  }
  return Object.keys(ratings).length >= 50
    ? { source: 'Draftsim Limited set ratings', sourceUrl: url, ratings }
    : null;
}

function buildCubeCobraSet(
  catalogCards: readonly CatalogCard[],
  ccRatings: Readonly<Record<string, number>>,
): StagedCommunitySetRatings | null {
  const nonBasics: { readonly card: CatalogCard; readonly raw: number }[] = [];
  for (const card of catalogCards) {
    if (/^Basic Land\b/.test(card.typeLine)) continue;
    const raw = ccRatings[card.oracleId];
    if (typeof raw === 'number' && Number.isFinite(raw)) {
      nonBasics.push({ card, raw });
    }
  }
  if (nonBasics.length < 30) return null;

  const mean = nonBasics.reduce((sum, item) => sum + item.raw, 0) / nonBasics.length;
  const variance =
    nonBasics.reduce((sum, item) => sum + (item.raw - mean) * (item.raw - mean), 0) / nonBasics.length;
  const std = Math.max(0.05, Math.sqrt(variance));

  const ratings: Record<string, number> = {};
  for (const card of catalogCards) {
    if (/^Basic Land\b/.test(card.typeLine)) {
      ratings[normKey(card.name)] = 0;
      continue;
    }
    const raw = ccRatings[card.oracleId];
    if (typeof raw !== 'number' || !Number.isFinite(raw)) continue;
    const z = (raw - mean) / std;
    const calibrated = Math.max(0.5, Math.min(4.8, 2.3 + z * 0.95));
    recordCardRating(ratings, card.name, card.faces?.[0]?.name, calibrated);
  }
  return {
    source: 'Draftmancer / CubeCobra community Elo',
    sourceUrl: CUBECOCBRA_URL,
    ratings,
  };
}

async function main(): Promise<void> {
  const catalogs = discoverCatalogs(DATA_DIR);
  const codes = targetSetCodes(catalogs);
  const ccRes = await fetch(CUBECOCBRA_URL);
  if (!ccRes.ok) {
    throw new Error(`Failed to fetch CubeCobra community ratings: ${String(ccRes.status)}`);
  }
  const ccRatings = (await ccRes.json()) as Record<string, number>;

  const sets: Record<string, StagedCommunitySetRatings> = {};
  for (const code of codes) {
    const cards = catalogs.get(code) ?? [];
    const fromDraftsim = await fetchDraftsimSet(code, cards);
    if (fromDraftsim !== null) {
      sets[code] = fromDraftsim;
      console.log(
        `${code}: ${String(Object.keys(fromDraftsim.ratings).length)} entries (${fromDraftsim.source})`,
      );
      continue;
    }
    const fromCubeCobra = buildCubeCobraSet(cards, ccRatings);
    if (fromCubeCobra !== null) {
      sets[code] = fromCubeCobra;
      console.log(
        `${code}: ${String(Object.keys(fromCubeCobra.ratings).length)} entries (${fromCubeCobra.source})`,
      );
    } else {
      console.warn(`${code}: skipped (insufficient matches)`);
    }
  }

  const out: StagedCommunityRatingsFile = {
    schemaVersion: 1,
    sets,
  };
  writeFileSync(OUT_PATH, `${JSON.stringify(out, null, 2)}\n`, 'utf8');
  console.log(`Wrote ${String(Object.keys(sets).length)} sets to ${OUT_PATH}`);
}

void main();
