/**
 * Runtime catalog, filtering, art resolution, and singleton pod drafting
 * helpers for Popular Cubes (`Taproom Classics`, `MTGO Legacy Cube 2021`,
 * `Taproom Pauper Classics`, `MTGO Vintage Cube`, `The Pauper Cube`,
 * `Spooty Peasant Cube`, and `Jank Diver Peasant Cube`).
 */
import type { PackCollation } from '@mtg/deckbuild';
import {
  DEFAULT_NATIVE_DRAFT_BOT_POLICY,
  DraftError,
  prepareDraftWithRoundSources,
  type DraftOptions,
  type PackDeal,
  type PackDealSource,
  type PreparedDraft,
} from '@mtg/draft-export';
import type { Card } from '@mtg/dsl';
import { createRng, shuffle } from '@mtg/kernel';
import { artMapsFromCards, resolveArtHref, withArtMapFallback, type ArtResolver } from './art-manifest';
import rawCubesBundle from './cubes-bundle.json';
import {
  CUBE_FAVORITE_SETS,
  CUBE_ORIGINS,
  CUBE_POOL_PREFIX,
  CUBE_POWER_LEVELS,
  CUBE_SOURCE_PREFIX,
  CUBE_SPECS,
  CubesBundleSchema,
  type CubeArchetypeOverview,
  type CubeExpectedBuild,
  type CubeOrigin,
  type CubeOriginFilter,
  type CubePackRules,
  type CubePowerLevel,
  type CubePowerLevelFilter,
  type CubeSpec,
  type CubesBundle,
} from './cube-specs';

export {
  CUBE_FAVORITE_SETS,
  CUBE_ORIGINS,
  CUBE_POOL_PREFIX,
  CUBE_POWER_LEVELS,
  CUBE_SOURCE_PREFIX,
  CUBE_SPECS,
  CubesBundleSchema,
  type CubeArchetypeOverview,
  type CubeExpectedBuild,
  type CubeOrigin,
  type CubeOriginFilter,
  type CubePackRules,
  type CubePowerLevel,
  type CubePowerLevelFilter,
  type CubeSpec,
  type CubesBundle,
};

export const CUBES_BUNDLE: CubesBundle = CubesBundleSchema.parse(rawCubesBundle);

const CARDS_BY_ID: ReadonlyMap<string, Card> = new Map(CUBES_BUNDLE.cards.map((card) => [card.id, card]));
const BUNDLE_BY_ID = new Map(CUBES_BUNDLE.cubes.map((entry) => [entry.id, entry]));

const ART_MAPS = artMapsFromCards(CUBES_BUNDLE.cards, CUBES_BUNDLE.art, CUBES_BUNDLE.backArt);

export const CUBE_ART_RESOLVER: ArtResolver = withArtMapFallback(
  () => null,
  CUBES_BUNDLE.art,
  'official',
  ART_MAPS?.artByName,
  {
    backArtById: CUBES_BUNDLE.backArt,
    backArtByName: ART_MAPS?.backArtByName,
    frontNameByBackName: ART_MAPS?.frontNameByBackName,
  },
);

export interface CubeEntry extends CubeSpec {
  readonly cards: readonly Card[];
  readonly heroArtSrc: string | null;
}

export const CUBE_CATALOG: readonly CubeEntry[] = CUBE_SPECS.map((spec): CubeEntry => {
  const bundle = BUNDLE_BY_ID.get(spec.id);
  const cards = (bundle?.cardIds ?? [])
    .map((id) => CARDS_BY_ID.get(id))
    .filter((card): card is Card => card !== undefined);
  const compiledCount = bundle?.compiledCount ?? spec.compiledCount;
  const totalCount = bundle?.totalCount ?? spec.cardCount;
  const coveragePct = totalCount > 0 ? Math.round((compiledCount / totalCount) * 1000) / 10 : 0;
  const playable = bundle?.playable ?? spec.playable;
  const explorable = cards.length > 0;
  const heroKey = spec.heroCardName.trim().toLocaleLowerCase();
  const rawHero =
    ART_MAPS?.artByName[heroKey] ?? (cards[0] !== undefined ? CUBES_BUNDLE.art[cards[0].id] : undefined);
  const heroArtSrc = rawHero !== undefined && rawHero.length > 0 ? resolveArtHref(rawHero) : null;
  return {
    ...spec,
    compiledCount,
    cardCount: totalCount,
    coveragePct,
    playable,
    explorable,
    cards,
    heroArtSrc,
  };
});

export const PLAYABLE_CUBES: readonly CubeEntry[] = CUBE_CATALOG.filter((cube) => cube.playable);

export function cubeById(id: string): CubeEntry | undefined {
  return CUBE_CATALOG.find((cube) => cube.id === id);
}

export function cubePoolStem(id: string): string {
  return `${CUBE_POOL_PREFIX}${id}`;
}

export function cubeSourceStem(id: string): string {
  return `${CUBE_SOURCE_PREFIX}${id}`;
}

export function parseCubePoolId(stem: string | undefined): string | null {
  if (stem === undefined || !stem.startsWith(CUBE_POOL_PREFIX)) return null;
  const id = stem.slice(CUBE_POOL_PREFIX.length).trim();
  return id.length > 0 ? id : null;
}

export function parseCubeSourceId(stem: string | undefined): string | null {
  if (stem === undefined || !stem.startsWith(CUBE_SOURCE_PREFIX)) return null;
  const id = stem.slice(CUBE_SOURCE_PREFIX.length).trim();
  return id.length > 0 ? id : null;
}

export function cubeDraftHref(id: string): string {
  return `#/play/draft?cube=${encodeURIComponent(id)}`;
}

export function cubePoolCardsHref(id: string): string {
  return `#/cards?set=${encodeURIComponent(cubePoolStem(id))}`;
}

export function cubeAllSets(cubes: readonly CubeEntry[] = CUBE_CATALOG): readonly string[] {
  const seen = new Set<string>();
  const ordered: string[] = [];
  for (const fav of CUBE_FAVORITE_SETS) {
    if (cubes.some((cube) => cube.setsIncluded.includes(fav))) {
      seen.add(fav);
      ordered.push(fav);
    }
  }
  const rest = new Set<string>();
  for (const cube of cubes) {
    for (const setCode of cube.setsIncluded) {
      if (!seen.has(setCode)) rest.add(setCode);
    }
  }
  return [...ordered, ...[...rest].sort((a, b) => a.localeCompare(b))];
}

export interface CubeBrowserFilters {
  readonly powerLevel: CubePowerLevelFilter;
  readonly origin: CubeOriginFilter;
  readonly setCode: string | null;
  readonly query: string;
  readonly playableOnly?: boolean;
}

export const DEFAULT_CUBE_BROWSER_FILTERS: CubeBrowserFilters = {
  powerLevel: 'All',
  origin: 'All',
  setCode: null,
  query: '',
  playableOnly: false,
};

function matchesCubeSet(setsIncluded: readonly string[], requested: string): boolean {
  const target = requested.trim().toUpperCase();
  if (target.length === 0) return true;
  const normalized = setsIncluded.map((code) => code.trim().toUpperCase());
  if (normalized.includes(target)) return true;
  if (target === 'AKH-HOU') return normalized.includes('AKH') || normalized.includes('HOU');
  if (target === 'AKH' || target === 'HOU') return normalized.includes('AKH-HOU');
  if (target === 'KLD-AER') return normalized.includes('KLD') || normalized.includes('AER');
  if (target === 'KLD' || target === 'AER') return normalized.includes('KLD-AER');
  return false;
}

export function filterCubes(cubes: readonly CubeEntry[], filters: CubeBrowserFilters): readonly CubeEntry[] {
  const q = filters.query.trim().toLocaleLowerCase();
  const tokens = q.length > 0 ? q.split(/\s+/u).filter((token) => token.length > 0) : [];
  return cubes.filter((cube) => {
    if (filters.playableOnly === true && !cube.playable) return false;
    if (filters.powerLevel !== 'All' && cube.powerLevel !== filters.powerLevel) return false;
    if (filters.origin !== 'All' && cube.origin !== filters.origin) return false;
    if (
      filters.setCode !== null &&
      filters.setCode !== '' &&
      !matchesCubeSet(cube.setsIncluded, filters.setCode)
    ) {
      return false;
    }
    if (tokens.length > 0) {
      const haystack = [
        cube.id,
        cube.name,
        cube.shortName,
        cube.subtitle,
        cube.blurb,
        cube.powerLevel,
        cube.origin,
        cube.creator,
        ...cube.setsIncluded,
        cube.expectedBuild.curveNotes,
        ...cube.archetypes.flatMap((arch) => [arch.colors, arch.name, arch.gameplan, ...arch.payoffs]),
      ]
        .join(' ')
        .toLocaleLowerCase();
      if (!tokens.every((token) => haystack.includes(token))) return false;
    }
    return true;
  });
}

/**
 * Uniform singleton collation for Sealed and Supreme Draft on a cube pool:
 * deals 15-card packs without duplicates within a pack.
 */
export function cubePackCollation(cards: readonly Card[], packSize = 15): PackCollation {
  const weights: Record<string, number> = {};
  for (const card of cards) weights[card.id] = 1;
  return {
    sheets: [{ name: 'cube', weights }],
    boosters: [{ contents: { cube: packSize }, weight: 1 }],
  };
}

export interface CubeDraftOptions {
  readonly seed?: string;
  readonly seats?: number;
  readonly packs?: number;
  readonly packSize?: number;
  readonly botPolicy?: DraftOptions['botPolicy'];
  readonly weights?: DraftOptions['weights'];
  readonly ratingOverrides?: DraftOptions['ratingOverrides'];
}

/**
 * Prepares a singleton 8-seat 3×15 pod draft over a cube pool so every pack in
 * the pod is drawn without replacement from one deterministic cube shuffle.
 */
export function prepareCubeDraft(cards: readonly Card[], options: CubeDraftOptions = {}): PreparedDraft {
  const seats = options.seats ?? 8;
  const rounds = options.packs ?? 3;
  const packSize = options.packSize ?? 15;
  const totalNeeded = seats * rounds * packSize;
  if (cards.length < totalNeeded) {
    throw new DraftError(
      `Cube needs at least ${String(totalNeeded)} compiled cards for ${String(seats)}×${String(rounds)}×${String(packSize)}, got ${String(cards.length)}`,
    );
  }
  const seed = options.seed ?? 'cube/v0';
  const [shuffled] = shuffle(cards, createRng(`${seed}/cube-shuffle`));
  const packByRoundAndSeat = new Map<string, readonly Card[]>();
  let cursor = 0;
  for (let round = 1; round <= rounds; round += 1) {
    for (let seat = 0; seat < seats; seat += 1) {
      packByRoundAndSeat.set(`${String(round)}/${String(seat)}`, shuffled.slice(cursor, cursor + packSize));
      cursor += packSize;
    }
  }

  const roundSource = (round: number): PackDealSource => {
    return (stream: string): PackDeal => {
      const seatSegment = stream.split('/').at(-1);
      const seatNum = seatSegment !== undefined ? Number(seatSegment) : Number.NaN;
      const key = `${String(round)}/${String(seatNum)}`;
      const dealt = packByRoundAndSeat.get(key);
      if (dealt !== undefined) return { cards: dealt, foils: null };
      const [fallbackShuffled] = shuffle(cards, createRng(stream));
      return { cards: fallbackShuffled.slice(0, packSize), foils: null };
    };
  };

  const roundSources = Array.from({ length: rounds }, (_unused, index) => roundSource(index + 1));
  return prepareDraftWithRoundSources(cards, roundSources, {
    seed,
    seats,
    botPolicy: options.botPolicy ?? DEFAULT_NATIVE_DRAFT_BOT_POLICY,
    ...(options.weights === undefined ? {} : { weights: options.weights }),
    ...(options.ratingOverrides === undefined ? {} : { ratingOverrides: options.ratingOverrides }),
  });
}
