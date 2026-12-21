/**
 * Native 3-match "Tour this era" mode over qualified Classic historical cohorts.
 *
 * Uses only already-qualified playable cohorts (starting with 2013 Return to
 * Ravnica · GP Miami 2013 Top 8) and existing historical match launch +
 * LocalCheckpoint infrastructure. Keeps Learning Set and Learn to Play
 * completely separate, adds no altered rules or economy, and maintains strict
 * idempotency across reloads and mid-game checkpoints.
 */
import { createElement as h, Fragment, useEffect, useMemo, useRef, useState } from 'react';
import type { ReactElement } from 'react';
import type { Card, Color } from '@mtg/dsl';
import { z } from 'zod';
import { resolveCardArt, type ArtResolver } from '../../lab/art-manifest';
import { ReadCard } from './full-view';
import {
  historicalCohortById,
  historicalDeckDisplayName,
  isHistoricalDeckPlayable,
  type CompiledHistoricalCohort,
  type CompiledHistoricalDeck,
  type CompiledHistoricalDecks,
} from '../../lab/historical-decks';
import { deckColorPips } from '../deck/DeckCard';
import { listStoredKeys, readStored, removeStored, writeStored } from '../deck/local-store';
import { useDismissable } from './dismiss';
import type { ContainerNode } from './focus';
import { discardCheckpoint } from './local-checkpoint';
import { createFreshSeed } from './play-library-history';
import type { PlayLibraryLaunchTarget, PlayLibraryStyle } from './play-library-model';

export const ERA_TOUR_STORAGE_KEY = 'mtg-lab-era-tour-v1';
export const ERA_TOUR_DEFAULT_ID = 'gp-miami-2013';
export const ERA_TOUR_HONEST_LABEL = 'App-curated 3-match tour · Fresh deals · Single game (no sideboarding)';

export type EraTourRoundIndex = 0 | 1 | 2;
export type EraTourProgressRound = 0 | 1 | 2 | 3;

export interface EraTourDeckProfile {
  readonly deckId: string;
  readonly style: PlayLibraryStyle;
  readonly colors: readonly Color[];
  readonly summary: string;
  readonly scoutingNote: string;
  readonly keyCards: readonly string[];
}

export interface EraTourPathSpec {
  readonly playerDeckId: string;
  readonly openerDeckId: string;
  readonly semifinalOpponentDeckIds: readonly [string, string];
  readonly finalsDeckId: string;
}

export interface EraTourDefinition {
  readonly id: string;
  readonly cohortId: string;
  readonly eraGroupHeading: string;
  readonly badgeCode?: string;
  readonly cohortLabel?: string;
  readonly title: string;
  readonly subtitle: string;
  readonly honestLabel: string;
  readonly featuredPlayerDeckIds: readonly string[];
  readonly paths: Readonly<Record<string, EraTourPathSpec>>;
  readonly deckProfiles: Readonly<Record<string, EraTourDeckProfile>>;
}

export interface EraTourMatchResult {
  readonly matchId: string;
  readonly roundIndex: EraTourRoundIndex;
  readonly opponentDeckId: string;
  readonly won: boolean;
  readonly completedAt: number;
}

export interface EraTourActiveMatch {
  readonly matchId: string;
  readonly roundIndex: EraTourRoundIndex;
  readonly opponentDeckId: string;
  readonly seed: string;
}

export interface EraTourState {
  readonly tourId: string;
  readonly playerDeckId: string;
  readonly roundIndex: EraTourProgressRound;
  readonly completed: boolean;
  readonly activeMatch: EraTourActiveMatch | null;
  readonly completedMatchIds: readonly string[];
  readonly results: readonly EraTourMatchResult[];
}

const EraTourRoundIndexSchema = z.union([z.literal(0), z.literal(1), z.literal(2)]);
const EraTourProgressRoundSchema = z.union([z.literal(0), z.literal(1), z.literal(2), z.literal(3)]);

const EraTourActiveMatchSchema = z.strictObject({
  matchId: z.string().min(1),
  roundIndex: EraTourRoundIndexSchema,
  opponentDeckId: z.string().min(1),
  seed: z.string().min(1),
});

const EraTourMatchResultSchema = z.strictObject({
  matchId: z.string().min(1),
  roundIndex: EraTourRoundIndexSchema,
  opponentDeckId: z.string().min(1),
  won: z.boolean(),
  completedAt: z.number().nonnegative(),
});

const EraTourStateSchema = z.strictObject({
  tourId: z.string().min(1),
  playerDeckId: z.string().min(1),
  roundIndex: EraTourProgressRoundSchema,
  completed: z.boolean().optional(),
  activeMatch: EraTourActiveMatchSchema.nullable(),
  completedMatchIds: z.array(z.string().min(1)).readonly(),
  results: z.array(EraTourMatchResultSchema).readonly(),
});

const EraTourStoreSchema = z.strictObject({
  version: z.literal(1),
  tours: z.record(z.string(), EraTourStateSchema),
});

export const RETURN_TO_RAVNICA_TOUR: EraTourDefinition = {
  id: 'gp-miami-2013',
  cohortId: 'gp-miami-2013',
  eraGroupHeading: '2013 · Return to Ravnica / Gatecrash–Theros era',
  title: '2013 · Return to Ravnica Era Tour',
  subtitle: 'Grand Prix Miami 2013 Top 8 · Quarterfinals → Semifinals → Finals',
  honestLabel: ERA_TOUR_HONEST_LABEL,
  featuredPlayerDeckIds: [
    'gp-miami-2013-230045',
    'gp-miami-2013-230039',
    'gp-miami-2013-230040',
    'gp-miami-2013-230041',
  ],
  paths: {
    'gp-miami-2013-230045': {
      playerDeckId: 'gp-miami-2013-230045',
      openerDeckId: 'gp-miami-2013-230044',
      semifinalOpponentDeckIds: ['gp-miami-2013-230040', 'gp-miami-2013-230041'],
      finalsDeckId: 'gp-miami-2013-230039',
    },
    'gp-miami-2013-230039': {
      playerDeckId: 'gp-miami-2013-230039',
      openerDeckId: 'gp-miami-2013-230042',
      semifinalOpponentDeckIds: ['gp-miami-2013-230040', 'gp-miami-2013-230041'],
      finalsDeckId: 'gp-miami-2013-230045',
    },
    'gp-miami-2013-230040': {
      playerDeckId: 'gp-miami-2013-230040',
      openerDeckId: 'gp-miami-2013-230043',
      semifinalOpponentDeckIds: ['gp-miami-2013-230041', 'gp-miami-2013-230038'],
      finalsDeckId: 'gp-miami-2013-230045',
    },
    'gp-miami-2013-230041': {
      playerDeckId: 'gp-miami-2013-230041',
      openerDeckId: 'gp-miami-2013-230044',
      semifinalOpponentDeckIds: ['gp-miami-2013-230040', 'gp-miami-2013-230039'],
      finalsDeckId: 'gp-miami-2013-230045',
    },
  },
  deckProfiles: {
    'gp-miami-2013-230045': {
      deckId: 'gp-miami-2013-230045',
      style: 'Midrange',
      colors: ['B', 'R', 'G'],
      summary:
        'Reid Duke’s champion Jund Midrange: Farseek ramp into Huntmaster, Olivia, Thragtusk, and Bonfire.',
      scoutingNote:
        'Expect Pillar of Flame, Tragic Slip, and Bonfire of the Damned clearing early boards before Thragtusk, Olivia Voldaren, and Rakdos’s Return take over.',
      keyCards: ['Huntmaster of the Fells', 'Thragtusk', 'Olivia Voldaren', 'Bonfire of the Damned'],
    },
    'gp-miami-2013-230039': {
      deckId: 'gp-miami-2013-230039',
      style: 'Combo',
      colors: ['W', 'B', 'G'],
      summary: 'Josh McClain’s Junk Reanimator: Arbor Elf + Mulch / Grisly Salvage into Unburial Rites.',
      scoutingNote:
        'Disrupt turn-1 mana elves or exile the graveyard early; once Mulch and Grisly Salvage fill the bin, Unburial Rites chains Angel of Serenity and Thragtusk.',
      keyCards: ['Unburial Rites', 'Grisly Salvage', 'Angel of Serenity', 'Restoration Angel'],
    },
    'gp-miami-2013-230040': {
      deckId: 'gp-miami-2013-230040',
      style: 'Midrange',
      colors: ['W', 'B', 'G'],
      summary:
        'Brad Nelson’s Junk Aristocrats: Lingering Souls, Cartel Aristocrat, Blood Artist, and Varolz.',
      scoutingNote:
        'Token flood plus Blood Artist punishes sweeping combat trades; watch for Tragic Slip enabled by Cartel Aristocrat sacrifices and Gavony Township late.',
      keyCards: ['Lingering Souls', 'Blood Artist', 'Cartel Aristocrat', 'Voice of Resurgence'],
    },
    'gp-miami-2013-230041': {
      deckId: 'gp-miami-2013-230041',
      style: 'Aggro',
      colors: ['W', 'U', 'G'],
      summary:
        'Valentin Mackl’s Bant Hexproof: Invisible Stalker and Geist of Saint Traft stacked with Auras.',
      scoutingNote:
        'Spot removal blanks against Invisible Stalker and Geist of Saint Traft; race early or hold sweepers/blockers before Ethereal Armor and Unflinching Courage scale out of reach.',
      keyCards: ['Invisible Stalker', 'Geist of Saint Traft', 'Ethereal Armor', 'Unflinching Courage'],
    },
    'gp-miami-2013-230042': {
      deckId: 'gp-miami-2013-230042',
      style: 'Control',
      colors: ['W', 'U', 'R'],
      summary:
        'Samuel Tharmaratnam’s UWr Midrange: Azorius Charm, Snapcaster Mage, Restoration Angel, and Thundermaw.',
      scoutingNote:
        'Plays at instant speed with Azorius Charm, Dissipate, and Restoration Angel before turning the corner with Thundermaw Hellkite and Sphinx’s Revelation.',
      keyCards: ['Restoration Angel', 'Thundermaw Hellkite', 'Snapcaster Mage', 'Azorius Charm'],
    },
    'gp-miami-2013-230043': {
      deckId: 'gp-miami-2013-230043',
      style: 'Aggro',
      colors: ['R', 'G', 'W'],
      summary:
        'Peter Ingram’s Naya Aggro: Voice of Resurgence, Loxodon Smiter, Domri Rade, and Thundermaw Hellkite.',
      scoutingNote:
        'Curving Avacyn’s Pilgrim into Loxodon Smiter, Boros Reckoner, and Domri Rade pressures shields relentlessly; Thundermaw Hellkite closes over Spirit blockers.',
      keyCards: ['Voice of Resurgence', 'Loxodon Smiter', 'Domri Rade', 'Boros Reckoner'],
    },
    'gp-miami-2013-230044': {
      deckId: 'gp-miami-2013-230044',
      style: 'Aggro',
      colors: ['R', 'G'],
      summary:
        'Christoffer Larsen’s Gruul Aggro: Stromkirk Noble, Burning-Tree Emissary, Hellrider, and Ghor-Clan Rampager.',
      scoutingNote:
        'Blistering turn-2 Burning-Tree Emissary starts backed by Searing Spear, Boros Reckoner, Hellrider triggers, and Ghor-Clan Rampager bloodrush.',
      keyCards: ['Burning-Tree Emissary', 'Boros Reckoner', 'Hellrider', 'Ghor-Clan Rampager'],
    },
    'gp-miami-2013-230038': {
      deckId: 'gp-miami-2013-230038',
      style: 'Control',
      colors: ['W', 'U', 'R'],
      summary:
        'Matthew Costa’s UWr Control: Supreme Verdict, Think Twice, Counterflux, and Sphinx’s Revelation.',
      scoutingNote:
        'Holds up Syncopate, Counterflux, and Azorius Charm while digging with Augur of Bolas and Think Twice toward late-game Sphinx’s Revelation.',
      keyCards: ["Sphinx's Revelation", 'Supreme Verdict', 'Restoration Angel', 'Counterflux'],
    },
  },
};

export const MODERN_CLASSICS_TOUR: EraTourDefinition = {
  id: 'gp-la-2016-modern',
  cohortId: 'gp-la-2016-modern',
  eraGroupHeading: '2012–2016 · Modern Classics',
  badgeCode: 'GP LA',
  cohortLabel: 'GP Los Angeles 2016 Modern',
  title: '2012–2016 · Modern Classics Era Tour',
  subtitle: 'Grand Prix Los Angeles 2016 Top 8 · Quarterfinals → Semifinals → Finals',
  honestLabel: ERA_TOUR_HONEST_LABEL,
  featuredPlayerDeckIds: ['gp-la-2016-271903', 'gp-la-2016-271919', 'gp-la-2016-271918', 'gp-la-2016-271916'],
  paths: {
    'gp-la-2016-271903': {
      playerDeckId: 'gp-la-2016-271903',
      openerDeckId: 'gp-la-2016-271917',
      semifinalOpponentDeckIds: ['gp-la-2016-271918', 'gp-la-2016-271920'],
      finalsDeckId: 'gp-la-2016-271919',
    },
    'gp-la-2016-271919': {
      playerDeckId: 'gp-la-2016-271919',
      openerDeckId: 'gp-la-2016-271897',
      semifinalOpponentDeckIds: ['gp-la-2016-271918', 'gp-la-2016-271916'],
      finalsDeckId: 'gp-la-2016-271903',
    },
    'gp-la-2016-271918': {
      playerDeckId: 'gp-la-2016-271918',
      openerDeckId: 'gp-la-2016-271896',
      semifinalOpponentDeckIds: ['gp-la-2016-271917', 'gp-la-2016-271916'],
      finalsDeckId: 'gp-la-2016-271903',
    },
    'gp-la-2016-271916': {
      playerDeckId: 'gp-la-2016-271916',
      openerDeckId: 'gp-la-2016-271920',
      semifinalOpponentDeckIds: ['gp-la-2016-271918', 'gp-la-2016-271897'],
      finalsDeckId: 'gp-la-2016-271919',
    },
  },
  deckProfiles: {
    'gp-la-2016-271903': {
      deckId: 'gp-la-2016-271903',
      style: 'Aggro',
      colors: ['U'],
      summary:
        'Simon Slutsky’s champion Merfolk: Aether Vial, Spreading Seas, Lord of Atlantis, and Master of Waves.',
      scoutingNote:
        'Aether Vial flashes in overlapping +1/+1 Lords at instant speed while Spreading Seas grants islandwalk and punishes greedy mana.',
      keyCards: ['Aether Vial', 'Lord of Atlantis', 'Master of Waves', 'Spreading Seas'],
    },
    'gp-la-2016-271919': {
      deckId: 'gp-la-2016-271919',
      style: 'Aggro',
      colors: ['W', 'U', 'B', 'R'],
      summary:
        'Ethan Brown’s finalist Affinity: Mox Opal, Cranial Plating, Arcbound Ravager, and Etched Champion.',
      scoutingNote:
        'Dumps 0-cost artifacts on turn 1 for Metalcraft, threatening explosive Inkmoth Nexus or Vault Skirge kills with Cranial Plating and Galvanic Blast.',
      keyCards: ['Cranial Plating', 'Arcbound Ravager', 'Mox Opal', 'Etched Champion'],
    },
    'gp-la-2016-271917': {
      deckId: 'gp-la-2016-271917',
      style: 'Aggro',
      colors: ['W', 'U', 'G'],
      summary:
        'Pascal Maynard’s Bant Eldrazi: Noble Hierarch + Eldrazi Temple into Thought-Knot Seer and Reality Smasher.',
      scoutingNote:
        'Cavern of Souls and Eldrazi Temple accelerate uncounterable Thought-Knot Seers, Reality Smashers, and Eldrazi Displacer blink engines.',
      keyCards: ['Eldrazi Temple', 'Thought-Knot Seer', 'Reality Smasher', 'Eldrazi Displacer'],
    },
    'gp-la-2016-271918': {
      deckId: 'gp-la-2016-271918',
      style: 'Midrange',
      colors: ['B', 'R', 'G'],
      summary:
        'Javier Dominguez’s Jund: Thoughtseize, Tarmogoyf, Liliana of the Veil, and Kalitas, Traitor of Ghet.',
      scoutingNote:
        'Shreds hands with Inquisition of Kozilek and Thoughtseize before grinding behind Tarmogoyf, Liliana of the Veil, Kolaghan’s Command, and Raging Ravine.',
      keyCards: ['Tarmogoyf', 'Liliana of the Veil', "Kolaghan's Command", 'Kalitas, Traitor of Ghet'],
    },
    'gp-la-2016-271896': {
      deckId: 'gp-la-2016-271896',
      style: 'Aggro',
      colors: ['U', 'R'],
      summary:
        'Alex To’s Affinity: Thoughtcast card draw paired with Steel Overseer, Arcbound Ravager, and Cranial Plating.',
      scoutingNote:
        'Combines explosive Steel Overseer and Blinkmoth/Inkmoth Nexus starts with Thoughtcast refills to overwhelm spot removal.',
      keyCards: ['Cranial Plating', 'Steel Overseer', 'Thoughtcast', 'Inkmoth Nexus'],
    },
    'gp-la-2016-271897': {
      deckId: 'gp-la-2016-271897',
      style: 'Combo',
      colors: ['W', 'B', 'G'],
      summary:
        'Erik Carson’s Abzan Company: Collected Company, Chord of Calling, Kitchen Finks, and Melira combo.',
      scoutingNote:
        'Pressures the board with Gavony Township and Kitchen Finks while threatening infinite life or damage via Melira/Anafenza + Viscera Seer + Murderous Redcap.',
      keyCards: ['Collected Company', 'Chord of Calling', 'Kitchen Finks', 'Melira, Sylvok Outcast'],
    },
    'gp-la-2016-271920': {
      deckId: 'gp-la-2016-271920',
      style: 'Control',
      colors: ['U', 'B', 'R'],
      summary:
        'Corey Burkhart’s Grixis Control: Ancestral Vision, Snapcaster Mage, Tasigur, and Cryptic Command.',
      scoutingNote:
        'Suspends Ancestral Vision on turn 1, trades cleanly with Lightning Bolt and Terminate, and buries opponents under Kolaghan’s Command + Snapcaster Mage recursion.',
      keyCards: ['Snapcaster Mage', 'Ancestral Vision', 'Tasigur, the Golden Fang', 'Cryptic Command'],
    },
    'gp-la-2016-271916': {
      deckId: 'gp-la-2016-271916',
      style: 'Ramp',
      colors: ['R', 'G'],
      summary:
        'Joe Lossett’s UrzaTron: Expedition Map & Ancient Stirrings into Karn Liberated, Ugin, and Ulamog.',
      scoutingNote:
        'Assembles 7+ mana by turn 3–4 with Urza’s lands and Chromatic cantrips to drop Karn Liberated, Wurmcoil Engine, Ugin, and Ulamog, the Ceaseless Hunger.',
      keyCards: [
        'Karn Liberated',
        'Ugin, the Spirit Dragon',
        'Wurmcoil Engine',
        'Ulamog, the Ceaseless Hunger',
      ],
    },
  },
};

export const ERA_TOURS: readonly EraTourDefinition[] = [RETURN_TO_RAVNICA_TOUR, MODERN_CLASSICS_TOUR];

const ROUND_LABELS: readonly string[] = ['Quarterfinals', 'Semifinals', 'Finals'];

export function getEraTourDefinition(tourId: string): EraTourDefinition | undefined {
  return ERA_TOURS.find((tour) => tour.id === tourId);
}

export function eraTourForClassicGroup(heading: string): EraTourDefinition | undefined {
  return ERA_TOURS.find((tour) => tour.eraGroupHeading === heading);
}

export function eraTourCheckpointKey(tourId: string, matchId: string): string {
  return `era-tour/${tourId}/${matchId}`;
}

export function requiredDeckIdsForTour(tour: EraTourDefinition): readonly string[] {
  const ids = new Set<string>();
  for (const playerDeckId of tour.featuredPlayerDeckIds) {
    ids.add(playerDeckId);
    const path = tour.paths[playerDeckId];
    if (path !== undefined) {
      ids.add(path.openerDeckId);
      ids.add(path.semifinalOpponentDeckIds[0]);
      ids.add(path.semifinalOpponentDeckIds[1]);
      ids.add(path.finalsDeckId);
    }
  }
  return [...ids];
}

export function isEraTourPlayable(
  tour: EraTourDefinition,
  bundle: CompiledHistoricalDecks | null | undefined,
): boolean {
  const cohort = historicalCohortById(bundle, tour.cohortId);
  if (cohort === undefined) return false;
  const playableIds = new Set(cohort.decks.filter(isHistoricalDeckPlayable).map((deck) => deck.id));
  if (tour.featuredPlayerDeckIds.length === 0) return false;
  for (const deckId of requiredDeckIdsForTour(tour)) {
    if (!playableIds.has(deckId)) return false;
  }
  return true;
}

export function getEraTourPath(tourId: string, playerDeckId: string): EraTourPathSpec | null {
  const tour = getEraTourDefinition(tourId);
  if (tour === undefined) return null;
  return tour.paths[playerDeckId] ?? null;
}

function normalizeTourState(raw: z.infer<typeof EraTourStateSchema>): EraTourState | null {
  const tour = getEraTourDefinition(raw.tourId);
  if (tour === undefined || tour.paths[raw.playerDeckId] === undefined) return null;
  const completed = raw.completed ?? (raw.roundIndex >= 3 || raw.results.length >= 3);
  const roundIndex: EraTourProgressRound = completed ? 3 : raw.roundIndex;
  return {
    tourId: raw.tourId,
    playerDeckId: raw.playerDeckId,
    roundIndex,
    completed,
    activeMatch: completed ? null : raw.activeMatch,
    completedMatchIds: [...raw.completedMatchIds],
    results: [...raw.results],
  };
}

function readAllStoredTours(): Readonly<Record<string, EraTourState>> {
  const raw = readStored(ERA_TOUR_STORAGE_KEY);
  if (raw === null || raw.length === 0) return {};
  try {
    const parsed: unknown = JSON.parse(raw);
    const storeAttempt = EraTourStoreSchema.safeParse(parsed);
    if (storeAttempt.success) {
      const normalized: Record<string, EraTourState> = {};
      for (const [id, entry] of Object.entries(storeAttempt.data.tours)) {
        const clean = normalizeTourState(entry);
        if (clean !== null && clean.tourId === id) normalized[id] = clean;
      }
      return normalized;
    }
    const singleAttempt = EraTourStateSchema.safeParse(parsed);
    if (singleAttempt.success) {
      const clean = normalizeTourState(singleAttempt.data);
      if (clean !== null) return { [clean.tourId]: clean };
    }
    return {};
  } catch {
    return {};
  }
}

function writeAllStoredTours(tours: Readonly<Record<string, EraTourState>>): boolean {
  if (Object.keys(tours).length === 0) {
    removeStored(ERA_TOUR_STORAGE_KEY);
    return true;
  }
  return writeStored(ERA_TOUR_STORAGE_KEY, JSON.stringify({ version: 1, tours }));
}

export function readEraTourState(tourId: string = ERA_TOUR_DEFAULT_ID): EraTourState | null {
  const tours = readAllStoredTours();
  return tours[tourId] ?? null;
}

export function startEraTour(tourId: string, playerDeckId: string): EraTourState {
  const tour = getEraTourDefinition(tourId);
  if (tour === undefined) {
    throw new Error(`Unknown Era Tour "${tourId}".`);
  }
  if (!tour.featuredPlayerDeckIds.includes(playerDeckId) || tour.paths[playerDeckId] === undefined) {
    throw new Error(`Deck "${playerDeckId}" is not a featured player deck for tour "${tourId}".`);
  }
  const previous = readEraTourState(tourId);
  if (previous?.activeMatch !== null && previous?.activeMatch !== undefined) {
    discardCheckpoint(eraTourCheckpointKey(tourId, previous.activeMatch.matchId));
  }
  const next: EraTourState = {
    tourId,
    playerDeckId,
    roundIndex: 0,
    completed: false,
    activeMatch: null,
    completedMatchIds: [],
    results: [],
  };
  const tours = { ...readAllStoredTours(), [tourId]: next };
  writeAllStoredTours(tours);
  return next;
}

export function allowedOpponentDeckIdsForRound(
  path: EraTourPathSpec,
  roundIndex: EraTourRoundIndex,
): readonly string[] {
  switch (roundIndex) {
    case 0:
      return [path.openerDeckId];
    case 1:
      return path.semifinalOpponentDeckIds;
    case 2:
      return [path.finalsDeckId];
  }
}

export function beginEraTourMatch(
  tourId: string,
  opponentDeckId?: string,
  seed?: string,
): { readonly state: EraTourState; readonly match: EraTourActiveMatch } {
  const state = readEraTourState(tourId);
  if (state === null) {
    throw new Error(`No active Era Tour found for "${tourId}".`);
  }
  if (state.completed || state.roundIndex >= 3) {
    throw new Error(`Era Tour "${tourId}" is already completed.`);
  }
  const roundIndex = state.roundIndex as EraTourRoundIndex;
  if (
    state.activeMatch !== null &&
    !state.completedMatchIds.includes(state.activeMatch.matchId) &&
    state.activeMatch.roundIndex === roundIndex &&
    (opponentDeckId === undefined || opponentDeckId === state.activeMatch.opponentDeckId)
  ) {
    return { state, match: state.activeMatch };
  }
  const path = getEraTourPath(tourId, state.playerDeckId);
  if (path === null) {
    throw new Error(`Missing tour path for deck "${state.playerDeckId}".`);
  }
  const allowed = allowedOpponentDeckIdsForRound(path, roundIndex);
  const chosenOpponentId = opponentDeckId ?? (allowed.length === 1 ? allowed[0] : undefined);
  if (chosenOpponentId === undefined || !allowed.includes(chosenOpponentId)) {
    throw new Error(
      `Opponent "${String(opponentDeckId)}" is not valid for round ${String(roundIndex + 1)} of "${tourId}".`,
    );
  }
  const matchId = createFreshSeed(`r${String(roundIndex + 1)}`);
  const matchSeed = seed ?? createFreshSeed(`era-tour/${tourId}/r${String(roundIndex + 1)}`);
  const match: EraTourActiveMatch = {
    matchId,
    roundIndex,
    opponentDeckId: chosenOpponentId,
    seed: matchSeed,
  };
  const next: EraTourState = {
    ...state,
    activeMatch: match,
  };
  writeAllStoredTours({ ...readAllStoredTours(), [tourId]: next });
  return { state: next, match };
}

/**
 * Records a completed tour match idempotently.
 *
 * Always checks `completedMatchIds.includes(matchId)` before advancing `roundIndex`
 * or appending a result, so finishing, reloading, or resuming a finished match
 * can never double-advance the tour.
 */
export function recordEraTourMatchResult(tourId: string, matchId: string, won: boolean): EraTourState | null {
  const state = readEraTourState(tourId);
  if (state === null) return null;
  if (state.completedMatchIds.includes(matchId)) return state;
  if (state.completed || state.roundIndex >= 3) return state;
  if (state.activeMatch === null || state.activeMatch.matchId !== matchId) return state;

  const finishedRound = state.activeMatch.roundIndex;
  const nextRound = (finishedRound + 1) as EraTourProgressRound;
  const completed = nextRound >= 3;
  const resultEntry: EraTourMatchResult = {
    matchId,
    roundIndex: finishedRound,
    opponentDeckId: state.activeMatch.opponentDeckId,
    won,
    completedAt: Date.now(),
  };
  const next: EraTourState = {
    ...state,
    roundIndex: nextRound,
    completed,
    activeMatch: null,
    completedMatchIds: [...state.completedMatchIds, matchId],
    results: [...state.results, resultEntry],
  };
  writeAllStoredTours({ ...readAllStoredTours(), [tourId]: next });
  return next;
}

export function resetEraTour(tourId: string = ERA_TOUR_DEFAULT_ID): void {
  const tours = { ...readAllStoredTours() };
  delete tours[tourId];
  writeAllStoredTours(tours);
  const prefix = `era-tour/${tourId}/`;
  for (const key of listStoredKeys(prefix)) {
    removeStored(key);
  }
}

export function eraTourRecordSummary(state: EraTourState): {
  readonly wins: number;
  readonly losses: number;
  readonly label: string;
} {
  let wins = 0;
  let losses = 0;
  for (const result of state.results) {
    if (result.won) wins += 1;
    else losses += 1;
  }
  return {
    wins,
    losses,
    label: `${String(wins)}–${String(losses)}`,
  };
}

export function eraTourStatusLine(
  state: EraTourState | null,
  cohort: CompiledHistoricalCohort | undefined,
  tour?: EraTourDefinition,
): string {
  if (state === null) {
    const label = tour?.cohortLabel ?? 'GP Miami';
    return `Pick a ${label} Top 8 deck and play Quarterfinals → Semifinals (choose 1 of 2) → Finals.`;
  }
  const deck = cohort?.decks.find((candidate) => candidate.id === state.playerDeckId);
  const deckLabel = deck === undefined ? state.playerDeckId : `${deck.player} (${deck.archetype})`;
  const record = eraTourRecordSummary(state);
  if (state.completed) {
    return `Tour complete (${record.label}) with ${deckLabel}.`;
  }
  if (state.activeMatch !== null) {
    const roundName =
      ROUND_LABELS[state.activeMatch.roundIndex] ?? `Match ${String(state.activeMatch.roundIndex + 1)}`;
    return `${roundName} in progress · ${record.label} · ${deckLabel}`;
  }
  const nextRoundName = ROUND_LABELS[state.roundIndex] ?? `Match ${String(state.roundIndex + 1)}`;
  return `Up next: ${nextRoundName} (${String(state.roundIndex + 1)} of 3) · ${record.label} · ${deckLabel}`;
}

export interface EraTourBannerProps {
  readonly tour: EraTourDefinition;
  readonly state: EraTourState | null;
  readonly cohort: CompiledHistoricalCohort | undefined;
  readonly onOpenTour: (tourId: string) => void;
}

export function renderEraTourBanner(props: EraTourBannerProps): ReactElement {
  const { tour, state, cohort } = props;
  const ctaText =
    state === null ? 'Tour this era' : state.completed ? 'View Tour Summary' : 'Continue Era Tour';

  return h(
    'article',
    {
      className: 'mtg-era-tour-banner',
      'aria-label': tour.title,
    },
    h(
      'div',
      { className: 'mtg-era-tour-banner__body' },
      h(
        'div',
        { className: 'mtg-era-tour-banner__badges' },
        h('span', { className: 'mtg-lib-provenance-pill' }, '3-Match Era Tour'),
        h('span', { className: 'mtg-lib-tag' }, tour.badgeCode ?? 'GP MIA'),
        state === null
          ? null
          : h(
              'span',
              { className: 'mtg-lib-status-pill', 'data-status': state.completed ? 'playable' : 'playable' },
              state.completed
                ? `Completed · ${eraTourRecordSummary(state).label}`
                : `Match ${String(Math.min(state.roundIndex + 1, 3))} of 3 · ${eraTourRecordSummary(state).label}`,
            ),
      ),
      h('h4', { className: 'mtg-era-tour-banner__title' }, tour.title),
      h('p', { className: 'mtg-era-tour-banner__status' }, eraTourStatusLine(state, cohort, tour)),
      h('p', { className: 'mtg-era-tour-banner__note' }, tour.honestLabel),
    ),
    h(
      'div',
      { className: 'mtg-era-tour-banner__actions' },
      h(
        'button',
        {
          type: 'button',
          className: 'mtg-btn mtg-era-tour__banner-btn',
          'data-variant': 'primary',
          onClick: () => props.onOpenTour(tour.id),
        },
        ctaText,
      ),
    ),
  );
}

export interface EraTourSheetProps {
  readonly tour: EraTourDefinition;
  readonly compiledHistoricalDecks: CompiledHistoricalDecks | null | undefined;
  readonly cardsByName?: ReadonlyMap<string, Card>;
  readonly artFor?: ArtResolver;
  readonly onClose: () => void;
  readonly onLaunchMatch: (
    target: Extract<PlayLibraryLaunchTarget, { readonly kind: 'historical-match' }>,
  ) => void;
  readonly onStateChanged?: () => void;
}

function renderDecklistInspector(
  deck: CompiledHistoricalDeck,
  onInspectCard: (name: string) => void,
  cardsByName?: ReadonlyMap<string, Card>,
): ReactElement {
  return h(
    'div',
    { className: 'mtg-era-tour__decklist' },
    h(
      'div',
      { className: 'mtg-lib-detail__list-head' },
      h('span', { className: 'mtg-lib-detail__list-title' }, `${deck.player} — ${deck.archetype}`),
      h(
        'span',
        { className: 'mtg-lib-detail__list-count' },
        `${String(deck.totalMain)}+${String(deck.totalSideboard)}`,
      ),
    ),
    h(
      'ul',
      { className: 'mtg-lib-detail__slots' },
      ...deck.mainboard.map((slot, index) => {
        const resolved = cardsByName?.get(slot.name.trim().toLocaleLowerCase()) ?? null;
        return h(
          'li',
          { key: `${slot.name}-${String(index)}`, className: 'mtg-lib-detail__slot' },
          h(
            'button',
            {
              type: 'button',
              className: 'mtg-lib-detail__slot-btn',
              'data-inspectable': String(resolved !== null),
              'aria-label': `Inspect ${slot.name}`,
              onClick: () => onInspectCard(slot.name),
            },
            h('span', { className: 'mtg-lib-detail__slot-count' }, `${String(slot.count)}×`),
            h('span', { className: 'mtg-lib-detail__slot-name' }, slot.name),
          ),
        );
      }),
    ),
  );
}

export function EraTourSheet(props: EraTourSheetProps): ReactElement {
  const { tour } = props;
  const dialogRef = useRef<ContainerNode | null>(null);
  const cardPeekRef = useRef<ContainerNode | null>(null);
  const [tourState, setTourState] = useState<EraTourState | null>(() => readEraTourState(tour.id));
  const [selectedPlayerDeckId, setSelectedPlayerDeckId] = useState<string>(
    () => readEraTourState(tour.id)?.playerDeckId ?? tour.featuredPlayerDeckIds[0]!,
  );
  const [inspectedDeckId, setInspectedDeckId] = useState<string | null>(null);
  const [inspectedCardName, setInspectedCardName] = useState<string | null>(null);
  const [confirmReset, setConfirmReset] = useState(false);

  const cohort = useMemo(
    () => historicalCohortById(props.compiledHistoricalDecks, tour.cohortId),
    [props.compiledHistoricalDecks, tour.cohortId],
  );
  const tourPlayable = useMemo(
    () => isEraTourPlayable(tour, props.compiledHistoricalDecks),
    [tour, props.compiledHistoricalDecks],
  );
  const decksById = useMemo(
    () => new Map<string, CompiledHistoricalDeck>((cohort?.decks ?? []).map((deck) => [deck.id, deck])),
    [cohort],
  );

  useEffect(() => {
    setTourState(readEraTourState(tour.id));
  }, [tour.id]);

  useDismissable({
    open: inspectedCardName === null,
    within: () => dialogRef.current,
    outside: false,
    onDismiss: () => props.onClose(),
  });

  useDismissable({
    open: inspectedCardName !== null,
    within: () => cardPeekRef.current,
    outside: false,
    onDismiss: () => setInspectedCardName(null),
  });

  const inspectedCard: Card | null = useMemo(() => {
    if (inspectedCardName === null) return null;
    const key = inspectedCardName.trim().toLocaleLowerCase();
    const fromMap = props.cardsByName?.get(key);
    if (fromMap !== undefined) return fromMap;
    return (
      props.compiledHistoricalDecks?.cards.find((card) => card.name.trim().toLocaleLowerCase() === key) ??
      null
    );
  }, [inspectedCardName, props.cardsByName, props.compiledHistoricalDecks]);

  const inspectedArt = inspectedCard !== null ? resolveCardArt(props.artFor, inspectedCard) : null;

  const launchTourMatch = (stateSnapshot: EraTourState, opponentDeckId: string): void => {
    const { state: nextState, match } = beginEraTourMatch(tour.id, opponentDeckId);
    setTourState(nextState);
    props.onStateChanged?.();
    props.onLaunchMatch({
      kind: 'historical-match',
      cohortId: tour.cohortId,
      deckId: stateSnapshot.playerDeckId,
      opponentDeckId: match.opponentDeckId,
      seed: match.seed,
      tourId: tour.id,
      tourMatchId: match.matchId,
    });
  };

  const handleStartTour = (): void => {
    const started = startEraTour(tour.id, selectedPlayerDeckId);
    setTourState(started);
    setConfirmReset(false);
    setInspectedDeckId(null);
    props.onStateChanged?.();
  };

  const handleResetTour = (): void => {
    resetEraTour(tour.id);
    setTourState(null);
    setConfirmReset(false);
    setInspectedDeckId(null);
    props.onStateChanged?.();
  };

  const renderOpponentCard = (
    opponentDeckId: string,
    options: {
      readonly badge: string;
      readonly ctaLabel: string;
      readonly onPlay: () => void;
    },
  ): ReactElement => {
    const deck = decksById.get(opponentDeckId);
    const profile = tour.deckProfiles[opponentDeckId];
    const isExpanded = inspectedDeckId === opponentDeckId;
    const title = deck !== undefined ? historicalDeckDisplayName(deck) : opponentDeckId;
    const colors = deck?.colors ?? profile?.colors ?? [];
    return h(
      'article',
      {
        key: opponentDeckId,
        className: 'mtg-era-tour__opp-card',
        'aria-label': `${options.badge}: ${title}`,
      },
      h(
        'div',
        { className: 'mtg-era-tour__opp-head' },
        h(
          'div',
          { className: 'mtg-era-tour__opp-badges' },
          h('span', { className: 'mtg-lib-provenance-pill' }, options.badge),
          profile === undefined ? null : h('span', { className: 'mtg-lib-tag' }, profile.style),
          deckColorPips(colors),
        ),
        h('h4', { className: 'mtg-era-tour__opp-title' }, title),
      ),
      profile === undefined ? null : h('p', { className: 'mtg-era-tour__opp-summary' }, profile.summary),
      profile === undefined ? null : h('p', { className: 'mtg-era-tour__opp-scout' }, profile.scoutingNote),
      profile === undefined
        ? null
        : h(
            'div',
            { className: 'mtg-lib-briefing__keycards' },
            ...profile.keyCards.map((cardName) =>
              h(
                'button',
                {
                  key: cardName,
                  type: 'button',
                  className: 'mtg-chip mtg-lib-briefing__card-chip',
                  onClick: () => setInspectedCardName(cardName),
                },
                cardName,
              ),
            ),
          ),
      h(
        'div',
        { className: 'mtg-era-tour__opp-actions' },
        h(
          'button',
          {
            type: 'button',
            className: 'mtg-btn mtg-era-tour__opp-play',
            'data-variant': 'primary',
            disabled: !tourPlayable,
            onClick: options.onPlay,
          },
          options.ctaLabel,
        ),
        deck === undefined
          ? null
          : h(
              'button',
              {
                type: 'button',
                className: 'mtg-btn mtg-era-tour__inspect-btn',
                'aria-expanded': isExpanded,
                onClick: () =>
                  setInspectedDeckId((prev) => (prev === opponentDeckId ? null : opponentDeckId)),
              },
              isExpanded ? 'Hide 60+15 list' : 'Inspect 60+15 list',
            ),
      ),
      isExpanded && deck !== undefined
        ? renderDecklistInspector(deck, setInspectedCardName, props.cardsByName)
        : null,
    );
  };

  const activePlayerDeck = tourState !== null ? decksById.get(tourState.playerDeckId) : undefined;
  const activePath = tourState !== null ? getEraTourPath(tour.id, tourState.playerDeckId) : null;
  const hasUnfinishedActiveMatch =
    tourState !== null &&
    tourState.activeMatch !== null &&
    !tourState.completedMatchIds.includes(tourState.activeMatch.matchId);
  const record = tourState === null ? null : eraTourRecordSummary(tourState);

  return h(
    'div',
    {
      className: 'mtg-lib-sheet-backdrop',
      role: 'presentation',
      onClick: (event: { target: unknown; currentTarget: unknown }) => {
        if (event.target === event.currentTarget && inspectedCardName === null) props.onClose();
      },
    },
    h(
      'section',
      {
        ref: (node: unknown) => {
          dialogRef.current = node as ContainerNode | null;
        },
        className: 'mtg-lib-sheet mtg-era-tour-sheet',
        role: 'dialog',
        'aria-modal': 'true',
        'aria-label': tour.title,
      },
      h(
        'header',
        { className: 'mtg-lib-sheet__head' },
        h(
          'div',
          { className: 'mtg-lib-sheet__title-wrap' },
          h(
            'div',
            { className: 'mtg-lib-sheet__badges' },
            h('span', { className: 'mtg-lib-provenance-pill' }, '3-Match Era Tour'),
            h('span', { className: 'mtg-lib-tag' }, tour.badgeCode ?? 'GP MIA'),
            record === null
              ? null
              : h(
                  'span',
                  { className: 'mtg-lib-status-pill', 'data-status': 'playable' },
                  `Record ${record.label}`,
                ),
          ),
          h('h2', { className: 'mtg-lib-sheet__title' }, tour.title),
          h('p', { className: 'mtg-lib-sheet__subtitle' }, tour.subtitle),
        ),
        h(
          'button',
          {
            type: 'button',
            className: 'mtg-btn mtg-lib-sheet__close',
            'aria-label': 'Close Era Tour',
            onClick: props.onClose,
          },
          'Close',
        ),
      ),
      h(
        'div',
        { className: 'mtg-lib-sheet__body' },
        h('p', { className: 'mtg-era-tour__honest' }, tour.honestLabel),
        h(
          'ol',
          { className: 'mtg-era-tour__stepper', 'aria-label': 'Tour progress' },
          ...[0, 1, 2].map((index) => {
            const round = index as EraTourRoundIndex;
            const result = tourState?.results.find((item) => item.roundIndex === round);
            const isCurrent = tourState !== null && !tourState.completed && tourState.roundIndex === round;
            const status =
              result !== undefined ? (result.won ? 'won' : 'lost') : isCurrent ? 'current' : 'upcoming';
            const statusLabel =
              result !== undefined ? (result.won ? 'Won' : 'Lost') : isCurrent ? 'Up next' : 'Upcoming';
            return h(
              'li',
              {
                key: round,
                className: 'mtg-era-tour__step',
                'data-status': status,
              },
              h('span', { className: 'mtg-era-tour__step-num' }, `Match ${String(round + 1)}`),
              h('strong', { className: 'mtg-era-tour__step-name' }, ROUND_LABELS[round]),
              h('span', { className: 'mtg-era-tour__step-state' }, statusLabel),
            );
          }),
        ),
        props.compiledHistoricalDecks === null
          ? h(
              'p',
              { className: 'mtg-lib-detail__hint', role: 'status' },
              `Loading ${tour.cohortLabel ?? 'GP Miami 2013'} tournament decks…`,
            )
          : !tourPlayable
            ? h(
                'p',
                { className: 'mtg-lib-sheet__blocker', role: 'alert' },
                `The ${tour.cohortLabel ?? 'GP Miami 2013'} historical cohort is not fully staged on this device.`,
              )
            : tourState === null
              ? h(
                  'div',
                  { className: 'mtg-era-tour__stage' },
                  h(
                    'h3',
                    { className: 'mtg-lib-detail__section-title' },
                    `Choose your ${tour.cohortLabel ?? 'GP Miami 2013'} deck`,
                  ),
                  h(
                    'div',
                    {
                      className: 'mtg-era-tour__deck-grid',
                      role: 'group',
                      'aria-label': 'Featured player decks',
                    },
                    ...tour.featuredPlayerDeckIds.map((deckId) => {
                      const deck = decksById.get(deckId);
                      const profile = tour.deckProfiles[deckId];
                      const selected = selectedPlayerDeckId === deckId;
                      const expanded = inspectedDeckId === deckId;
                      const title = deck !== undefined ? historicalDeckDisplayName(deck) : deckId;
                      return h(
                        'div',
                        {
                          key: deckId,
                          className: 'mtg-era-tour__deck-card',
                          'data-selected': String(selected),
                        },
                        h(
                          'div',
                          { className: 'mtg-era-tour__opp-badges' },
                          profile === undefined
                            ? null
                            : h('span', { className: 'mtg-lib-tag' }, profile.style),
                          deckColorPips(deck?.colors ?? profile?.colors ?? []),
                        ),
                        h('h4', { className: 'mtg-era-tour__opp-title' }, title),
                        profile === undefined
                          ? null
                          : h('p', { className: 'mtg-era-tour__opp-summary' }, profile.summary),
                        h(
                          'div',
                          { className: 'mtg-era-tour__opp-actions' },
                          h(
                            'button',
                            {
                              type: 'button',
                              className: 'mtg-btn mtg-era-tour__deck-btn',
                              'aria-pressed': selected,
                              onClick: () => setSelectedPlayerDeckId(deckId),
                            },
                            selected ? 'Selected' : 'Select deck',
                          ),
                          deck === undefined
                            ? null
                            : h(
                                'button',
                                {
                                  type: 'button',
                                  className: 'mtg-btn mtg-era-tour__inspect-btn',
                                  'aria-expanded': expanded,
                                  onClick: () =>
                                    setInspectedDeckId((prev) => (prev === deckId ? null : deckId)),
                                },
                                expanded ? 'Hide list' : 'Inspect list',
                              ),
                        ),
                        expanded && deck !== undefined
                          ? renderDecklistInspector(deck, setInspectedCardName, props.cardsByName)
                          : null,
                      );
                    }),
                  ),
                )
              : h(
                  'div',
                  { className: 'mtg-era-tour__stage' },
                  activePlayerDeck === undefined
                    ? null
                    : h(
                        'div',
                        { className: 'mtg-era-tour__your-deck' },
                        h(
                          'div',
                          { className: 'mtg-era-tour__your-deck-head' },
                          h('span', null, `Your deck: ${historicalDeckDisplayName(activePlayerDeck)}`),
                          h(
                            'button',
                            {
                              type: 'button',
                              className: 'mtg-btn mtg-era-tour__inspect-btn',
                              'aria-expanded': inspectedDeckId === activePlayerDeck.id,
                              onClick: () =>
                                setInspectedDeckId((prev) =>
                                  prev === activePlayerDeck.id ? null : activePlayerDeck.id,
                                ),
                            },
                            inspectedDeckId === activePlayerDeck.id ? 'Hide your list' : 'Inspect your list',
                          ),
                        ),
                        inspectedDeckId === activePlayerDeck.id
                          ? renderDecklistInspector(activePlayerDeck, setInspectedCardName, props.cardsByName)
                          : null,
                      ),
                  hasUnfinishedActiveMatch && tourState.activeMatch !== null
                    ? h(
                        Fragment,
                        null,
                        h(
                          'h3',
                          { className: 'mtg-lib-detail__section-title' },
                          `Match ${String(tourState.activeMatch.roundIndex + 1)} (${ROUND_LABELS[tourState.activeMatch.roundIndex]}) in progress`,
                        ),
                        renderOpponentCard(tourState.activeMatch.opponentDeckId, {
                          badge: 'Active match',
                          ctaLabel: 'Resume Match',
                          onPlay: () => launchTourMatch(tourState, tourState.activeMatch!.opponentDeckId),
                        }),
                      )
                    : tourState.completed
                      ? h(
                          'div',
                          { className: 'mtg-era-tour__complete', role: 'status' },
                          h(
                            'h3',
                            { className: 'mtg-lib-detail__section-title' },
                            `Tour Complete · Final Record ${record?.label ?? ''}`,
                          ),
                          h(
                            'ul',
                            { className: 'mtg-era-tour__results' },
                            ...tourState.results.map((item) => {
                              const opp = decksById.get(item.opponentDeckId);
                              const oppLabel =
                                opp !== undefined ? historicalDeckDisplayName(opp) : item.opponentDeckId;
                              return h(
                                'li',
                                { key: item.matchId, className: 'mtg-era-tour__result-row' },
                                h('span', { className: 'mtg-lib-tag' }, ROUND_LABELS[item.roundIndex]),
                                h('span', { className: 'mtg-era-tour__result-opp' }, oppLabel),
                                h(
                                  'span',
                                  {
                                    className: 'mtg-lib-status-pill',
                                    'data-status': item.won ? 'playable' : 'tracked-preview',
                                  },
                                  item.won ? 'Won' : 'Lost',
                                ),
                              );
                            }),
                          ),
                        )
                      : activePath === null
                        ? null
                        : tourState.roundIndex === 0
                          ? h(
                              Fragment,
                              null,
                              h(
                                'h3',
                                { className: 'mtg-lib-detail__section-title' },
                                'Match 1 · Quarterfinals Opener',
                              ),
                              renderOpponentCard(activePath.openerDeckId, {
                                badge: 'Match 1 · Quarterfinals',
                                ctaLabel: 'Play Match 1',
                                onPlay: () => launchTourMatch(tourState, activePath.openerDeckId),
                              }),
                            )
                          : tourState.roundIndex === 1
                            ? h(
                                Fragment,
                                null,
                                h(
                                  'h3',
                                  { className: 'mtg-lib-detail__section-title' },
                                  'Checkpoint · Choose your Semifinals opponent (1 of 2)',
                                ),
                                h(
                                  'div',
                                  { className: 'mtg-era-tour__opp-choices' },
                                  ...activePath.semifinalOpponentDeckIds.map((oppId, idx) =>
                                    renderOpponentCard(oppId, {
                                      badge: `Semifinals Option ${String(idx + 1)}`,
                                      ctaLabel: `Play Match 2 vs ${decksById.get(oppId)?.player ?? 'Opponent'}`,
                                      onPlay: () => launchTourMatch(tourState, oppId),
                                    }),
                                  ),
                                ),
                              )
                            : h(
                                Fragment,
                                null,
                                h(
                                  'h3',
                                  { className: 'mtg-lib-detail__section-title' },
                                  'Match 3 · Championship Finals',
                                ),
                                renderOpponentCard(activePath.finalsDeckId, {
                                  badge: 'Match 3 · Finals Boss',
                                  ctaLabel: 'Play Finals',
                                  onPlay: () => launchTourMatch(tourState, activePath.finalsDeckId),
                                }),
                              ),
                ),
      ),
      h(
        'footer',
        { className: 'mtg-lib-sheet__foot' },
        h(
          'div',
          { className: 'mtg-lib-sheet__actions' },
          tourState === null
            ? h(
                'button',
                {
                  type: 'button',
                  className: 'mtg-btn',
                  'data-variant': 'primary',
                  disabled: !tourPlayable,
                  onClick: handleStartTour,
                },
                'Start 3-Match Tour',
              )
            : tourState.completed
              ? h(
                  'button',
                  {
                    type: 'button',
                    className: 'mtg-btn',
                    'data-variant': 'primary',
                    onClick: handleResetTour,
                  },
                  'Start New Tour',
                )
              : h(
                  'button',
                  {
                    type: 'button',
                    className: 'mtg-btn',
                    onClick: () => {
                      if (!confirmReset) {
                        setConfirmReset(true);
                        return;
                      }
                      handleResetTour();
                    },
                    onBlur: () => {
                      if (confirmReset) setConfirmReset(false);
                    },
                  },
                  confirmReset ? 'Confirm Reset Tour?' : 'Reset Tour',
                ),
        ),
      ),
    ),
    inspectedCardName === null
      ? null
      : h(
          'div',
          {
            className: 'mtg-lib-cardpeek-backdrop',
            role: 'presentation',
            onClick: (event: { target: unknown; currentTarget: unknown }) => {
              if (event.target === event.currentTarget) setInspectedCardName(null);
            },
          },
          h(
            'div',
            {
              ref: (node: unknown) => {
                cardPeekRef.current = node as ContainerNode | null;
              },
              className: 'mtg-lib-cardpeek',
              role: 'dialog',
              'aria-modal': 'true',
              'aria-label': `Card inspector: ${inspectedCardName}`,
            },
            inspectedCard !== null
              ? h(ReadCard, {
                  inspected: {
                    key: `era-tour-peek-${inspectedCard.id}`,
                    card: inspectedCard,
                    art: inspectedArt,
                  },
                })
              : h(
                  'div',
                  { className: 'mtg-lib-cardpeek__fallback' },
                  h('h3', { className: 'mtg-lib-cardpeek__title' }, inspectedCardName),
                  h(
                    'p',
                    { className: 'mtg-lib-detail__hint' },
                    'Full compiled card face is not staged in this test or preview bundle.',
                  ),
                ),
            h(
              'button',
              {
                type: 'button',
                className: 'mtg-btn mtg-lib-cardpeek__close',
                onClick: () => setInspectedCardName(null),
              },
              'Close card preview',
            ),
          ),
        ),
  );
}
