/**
 * Battle Box / Danger Room rules helpers and standard 10-land station.
 *
 * Each player begins with a 4-card opening hand from a spell-only library and
 * an outside-the-game land station holding 10 lands: one of each basic land
 * (Plains, Island, Swamp, Mountain, Forest) plus the 5 allied ETB-tapped dual
 * lands (Coastal Tower, Salt Marsh, Urborg Volcano, Shivan Oasis, Elfhame Palace).
 * During their own main phase with an empty stack and remaining land plays
 * (CR 305.2), a player may play one land per turn directly from their land
 * station using the normal `playLand` action.
 */
import { createHash } from 'node:crypto';
import type { Card, CardInput, Color } from '@mtg/dsl';
import { BASIC_LAND_TYPES, basicLand, canonicalJson, parseCard } from '@mtg/dsl';
import type { GameState } from './state';

export const BATTLE_BOX_OPENING_HAND_SIZE = 4;

const BATTLE_BOX_SET_CODE = 'BBX';

const ALLIED_TAPPED_DUAL_SPECS: readonly {
  readonly id: string;
  readonly name: string;
  readonly colors: readonly [Color, Color];
  readonly collectorNumber: number;
}[] = [
  { id: 'bbx-coastal-tower', name: 'Coastal Tower', colors: ['W', 'U'], collectorNumber: 6 },
  { id: 'bbx-salt-marsh', name: 'Salt Marsh', colors: ['U', 'B'], collectorNumber: 7 },
  { id: 'bbx-urborg-volcano', name: 'Urborg Volcano', colors: ['B', 'R'], collectorNumber: 8 },
  { id: 'bbx-shivan-oasis', name: 'Shivan Oasis', colors: ['R', 'G'], collectorNumber: 9 },
  { id: 'bbx-elfhame-palace', name: 'Elfhame Palace', colors: ['G', 'W'], collectorNumber: 10 },
];

export const BATTLE_BOX_BASIC_LANDS: readonly Card[] = BASIC_LAND_TYPES.map((type, index) =>
  basicLand(type, BATTLE_BOX_SET_CODE, index + 1),
);

export const BATTLE_BOX_ALLIED_DUALS: readonly Card[] = ALLIED_TAPPED_DUAL_SPECS.map((spec) =>
  parseCard({
    kind: 'land',
    id: spec.id,
    name: spec.name,
    rarity: 'uncommon',
    set: { code: BATTLE_BOX_SET_CODE, collectorNumber: spec.collectorNumber },
    producesMana: [spec.colors[0], spec.colors[1]],
    entryReplacement: { kind: 'entersTapped' },
  } satisfies CardInput),
);

/** The standard 10-card Battle Box land station: 5 basics + 5 allied tapped duals. */
export const BATTLE_BOX_LANDS: readonly Card[] = [...BATTLE_BOX_BASIC_LANDS, ...BATTLE_BOX_ALLIED_DUALS];

/** Returns the standard 10-card Battle Box land station for one seat. */
export function battleBoxLands(): readonly Card[] {
  return [...BATTLE_BOX_LANDS];
}

export type SetupLandStation = readonly Card[] | readonly [readonly Card[], readonly Card[]];

/** Normalizes a shared or per-seat `GameSetup.landStation` into a two-seat pair. */
export function resolveSetupLandStation(
  landStation: SetupLandStation,
): readonly [readonly Card[], readonly Card[]] {
  if (landStation.length === 2 && Array.isArray(landStation[0]) && Array.isArray(landStation[1])) {
    return [landStation[0] as readonly Card[], landStation[1] as readonly Card[]];
  }
  const shared = landStation as readonly Card[];
  return [shared, shared];
}

/** True when at least one seat in this game was set up with a Battle Box land station. */
export function hasLandStation(state: GameState): boolean {
  return state.players[0].landStation !== undefined || state.players[1].landStation !== undefined;
}

/** Content-addressed identifier for a Battle Box spell pool. */
export function battleBoxPoolCode(pool: readonly Card[]): string {
  return `battle-box-${createHash('sha256').update(canonicalJson(pool)).digest('hex')}`;
}
