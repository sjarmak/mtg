/**
 * Browsable Play Library Editorial Hub (`Play -> Browse`).
 *
 * The default Play landing across iPhone and iPad:
 * - Quiet conditional `Continue` shelf (hidden completely when no saves,
 *   last matchup, or active Era Tour checkpoint exist).
 * - Clean search bar paired with a single compact `Filters` toggle (collapsed
 *   by default, tucking Era, Play style, Supported mode, and Show tracked /
 *   upcoming cleanly out of the top header).
 * - Single-row horizontal Category strip (`All`, `Classics`, `Draft & Sealed`,
 *   `Commander`, `Learn to Play`, `Quick Modes`, `Set Themes`) with a
 *   lightweight contextual Era row when browsing Classics.
 * - Curated horizontal-rail (mobile) / editorial-grid (iPad+) sections in the
 *   default unfiltered view, smoothly transitioning to era-grouped full results
 *   whenever Search, a Category, or a Filter is active.
 */
import { createElement as h, Fragment, useEffect, useMemo, useRef, useState } from 'react';
import type { ReactElement } from 'react';
import { COLORS, type Card } from '@mtg/dsl';
import type { QuickFormatEmblem } from '@mtg/kernel';
import { colorsToIdentity, framePair } from '../../card/identity';
import { setIconHref } from '../../card/set-icon';
import { historicalCohortById } from '../../lab/historical-decks';
import { artMapsFromCards, resolveArtHref, withArtMapFallback } from '../../lab/art-manifest';
import type { ArtResolver } from '../../lab/art-manifest';
import {
  JHOIRA_AVATAR_ART_URL,
  MOMIR_AVATAR_ART_URL,
  STONEHEWER_AVATAR_ART_URL,
} from '../../lab/compiled-momir';
import { JUMPSTART_BUNDLE, jumpstartArtById, jumpstartArtByName } from '../../lab/jumpstart';
import { CUBES_BUNDLE, cubeById } from '../../lab/cube-catalog';
import { deckColorPips } from '../deck/DeckCard';
import { deleteSavedGameRecord, listSavedGameRecords } from '../../replay/saved-games';
import { readStored, writeStored } from '../deck/local-store';
import {
  clearDraftSession,
  draftTotalPicks,
  isDraftSessionComplete,
  readDraftSession,
} from '../draft/draft-session';
import { draftResumeNote } from '../draft/DraftChooser';
import type { ChaosSetOption } from '../draft/DraftChooser';
import { clearAllNativeMatches, clearNativeMatch, readNativeMatch } from '../printed/native-saved-decks';
import type { Opponent } from './availability';
import { buildPlayLibraryCatalog, inferLimitedSetStem } from './play-library-catalog';
import { getMatchupBriefing } from './play-library-briefings';
import { QuickEmblemToggles } from './quick-emblems';
import { clearSealedSession, readSealedSession } from './sealed-session';
import { resumeNote } from './SealedChooser';
import {
  clearLastMatchup,
  createFreshSeed,
  isSeededLaunchTarget,
  readLastMatchup,
  saveLastMatchup,
  summarizeMatchupLaunch,
  withLaunchSeed,
} from './play-library-history';
import type { PlayLibraryLastMatchup } from './play-library-history';
import {
  clearDraftSessionSource,
  clearSealedSessionSource,
  DEFAULT_PLAY_LIBRARY_FILTERS,
  explorePoolStemForEntry,
  matchesPlayLibraryFilters,
  PLAY_LIBRARY_ERAS,
  PLAY_LIBRARY_MODES,
  PLAY_LIBRARY_STYLES,
  readDraftSessionSource,
  readSealedSessionSource,
} from './play-library-model';
import { CubeBrowser } from '../draft/CubeBrowser';
import {
  collectConstructedSets,
  collectConstructedYears,
  ConstructedExplorerBar,
  DEFAULT_CONSTRUCTED_EXPLORER_FILTERS,
  isConstructedEntry,
  matchesConstructedExplorer,
  sortConstructedEntries,
  type ConstructedExplorerFilters,
  type ConstructedFormatFilter,
} from './constructed-explorer';
import type {
  PlayLibraryDeviceSnapshot,
  PlayLibraryEntry,
  PlayLibraryEraFilter,
  PlayLibraryFilters,
  PlayLibraryLaunchTarget,
  PlayLibraryModeFilter,
  PlayLibraryResume,
  PlayLibraryStyleFilter,
} from './play-library-model';
import {
  LEARN_TO_PLAY_BUNDLE,
  LEARN_TO_PLAY_SHELF_LABEL,
  learnToPlayArtById,
  learnToPlayArtByName,
  readCompletedLearnToPlayLevels,
  renderLearnToPlayCard,
  toggleLearnToPlayLevelCompleted,
} from './learn-to-play';
import {
  ERA_TOURS,
  eraTourForClassicGroup,
  eraTourRecordSummary,
  EraTourSheet,
  eraTourStatusLine,
  getEraTourDefinition,
  isEraTourPlayable,
  readEraTourState,
  renderEraTourBanner,
} from './era-tour';
import { PlayLibraryDetail } from './PlayLibraryDetail';
import {
  CLASSIC_LIMITED_FORMAT_FILTERS,
  CLASSIC_LIMITED_GROUP_MODES,
  classicLimitedArtById,
  classicLimitedArtByName,
  classicLimitedBackArtById,
  classicLimitedCards,
  groupClassicsEntries,
  isClassicLimitedEventEntry,
  matchesClassicFormatFilter,
  renderClassicLimitedEventActions,
  type ClassicLimitedFormatFilter,
  type ClassicLimitedGroupMode,
} from './classic-limited-events';

export const PLAY_LIBRARY_HEADING = 'Browse Play Library';
export const PLAY_LIBRARY_CLASSIC_SHELF = 'Play a Classic';
export const PLAY_LIBRARY_TRACKED_TOGGLE = 'Show tracked / upcoming';
export const PLAY_LIBRARY_QUICK_BAND = 'Continue';
export const PLAY_LIBRARY_FILTERS_TOGGLE = 'Filters';
export const PLAY_LIBRARY_SAVES_COLLAPSED_KEY = 'mtg-lab-lib-saves-collapsed';

export interface PlayLibraryProps {
  /** Pre-built entries (overrides `snapshot` when provided, e.g. from an upstream collection contract). */
  readonly entries?: readonly PlayLibraryEntry[];
  /** Staged device inventory snapshot used by `buildPlayLibraryCatalog`. */
  readonly snapshot?: PlayLibraryDeviceSnapshot;
  readonly chaosOptions?: readonly ChaosSetOption[];
  readonly lastMatchup?: PlayLibraryLastMatchup | null;
  readonly artFor?: ArtResolver;
  readonly initialTourId?: string | null;
  readonly onTourOpenChange?: (tourId: string | null) => void;
  readonly onLaunch: (target: PlayLibraryLaunchTarget, opponent: Opponent) => void;
  readonly onResume?: (resume: PlayLibraryResume) => void;
  readonly onClearLastMatchup?: () => void;
  readonly onExploreCards?: (poolStem: string) => void;
}

type EditorialCategory =
  | 'All'
  | 'Constructed'
  | 'Classics'
  | 'Limited'
  | 'Commander'
  | 'Learn to Play'
  | 'Quick Modes'
  | 'Set Theme Decks';

const EDITORIAL_CATEGORIES: readonly { readonly id: EditorialCategory; readonly label: string }[] = [
  { id: 'All', label: 'All' },
  { id: 'Constructed', label: 'Constructed' },
  { id: 'Classics', label: 'Classics' },
  { id: 'Limited', label: 'Draft & Sealed' },
  { id: 'Commander', label: 'Commander' },
  { id: 'Learn to Play', label: 'Learn to Play' },
  { id: 'Quick Modes', label: 'Quick Modes' },
  { id: 'Set Theme Decks', label: 'Set Themes' },
];

const CONTEXTUAL_CLASSIC_ERAS: readonly PlayLibraryEraFilter[] = [
  'All',
  '2011 Caw-Blade',
  '2013 ISD–RTR',
  '2014 THS–KTK',
  'Modern 2012–2016',
  '2011–2017 Classics',
];

const CURATED_CLASSIC_IDS: readonly string[] = [
  'historical:caw-blade-2011:pt-paris-finals',
  'historical:gp-miami-2013:finals',
  'historical:pt-ktk-2014:finals',
  'historical:pt-dka-2012:kibler-vs-finkel',
  'historical:pt-ths-2013:devotion-clash',
  'historical:pt-rtr-2012-modern:finals',
  'historical:pt-xln-2017:finals',
  'historical:gp-la-2016-modern:finals',
];

const CURATED_LIMITED_IDS: readonly string[] = [
  'limited:cube:taproom-classics-cube',
  'limited:legacy-cube',
  'limited:cube:taproom-pauper-classics-cube',
  'draft:ktk',
  'draft:isd',
  'draft:akh-hou',
  'draft:dom',
  'draft:rtr',
  'quick:chaos-draft',
  'quick:supreme-draft',
];

const CURATED_COMMANDER_IDS: readonly string[] = ['commander:scd', 'commander:commander-precons'];

const CURATED_QUICK_IDS: readonly string[] = [
  'quick:jumpstart',
  'quick:jumpstart-random',
  'momir:basic',
  'momir:mojhosto',
  'battle-box:taproom-battle-box',
  'quick:pack-wars',
  'quick:chaos-draft',
  'momir:mojho',
];

const CURATED_SET_THEME_IDS: readonly string[] = [
  'constructed:rtr',
  'constructed:isd',
  'constructed:akh-hou',
  'constructed:ktk',
  'constructed:roe',
  'constructed:ori',
  'constructed:m13',
  'constructed:m11',
];

const EDITORIAL_CLASSIC_LIMIT = 6;
const EDITORIAL_LIMITED_LIMIT = 6;
const EDITORIAL_COMMANDER_LIMIT = 6;
const EDITORIAL_LEARN_LIMIT = 3;
const EDITORIAL_QUICK_LIMIT = 8;
const EDITORIAL_SET_THEME_LIMIT = 5;

const SHELF_LABELS: Readonly<
  Record<Exclude<PlayLibraryEntry['shelf'], 'classic' | 'learn-to-play'>, string>
> = {
  'standard-historical': 'Standard (Historical)',
  'modern-classics': 'Modern Classics',
  'set-theme': 'Set Theme Decks',
  limited: 'Draft & Sealed',
  commander: 'Commander',
  quick: 'Quick Modes',
};

const SHELF_ORDER: readonly Exclude<PlayLibraryEntry['shelf'], 'classic' | 'learn-to-play'>[] = [
  'standard-historical',
  'modern-classics',
  'limited',
  'commander',
  'quick',
  'set-theme',
];

const CLASSIC_ERA_ORDER: readonly string[] = [
  '2011 · Caw-Blade / Scars era',
  '2012 · Dark Ascension / Innistrad–M13 era',
  '2013 · Return to Ravnica / Gatecrash–Theros era',
  '2014 · Khans of Tarkir era',
  '2015 · Magic Origins era',
  '2011–2017 · Standard Classics',
  '2017 · Amonkhet & Hour of Devastation era',
  '2017 · Ixalan era',
  '2012–2016 · Modern Classics',
  'All-Time Draft Classics',
  'Vanguard & Quick Classics',
];

function categoryLabel(category: EditorialCategory): string {
  return EDITORIAL_CATEGORIES.find((item) => item.id === category)?.label ?? category;
}

function matchesCategory(entry: PlayLibraryEntry, category: EditorialCategory): boolean {
  if (category === 'All') return true;
  if (category === 'Constructed') {
    return isConstructedEntry(entry);
  }
  if (category === 'Classics') {
    return (
      entry.format === 'Standard (Historical)' ||
      entry.format === 'Modern Classics' ||
      isClassicLimitedEventEntry(entry)
    );
  }
  return entry.format === category;
}

function pickCuratedEntries(
  entries: readonly PlayLibraryEntry[],
  preferredIds: readonly string[],
  limit: number,
): readonly PlayLibraryEntry[] {
  const byId = new Map<string, PlayLibraryEntry>();
  for (const entry of entries) byId.set(entry.id, entry);
  const picked: PlayLibraryEntry[] = [];
  const seen = new Set<string>();
  for (const id of preferredIds) {
    const match = byId.get(id);
    if (match !== undefined && !seen.has(match.id)) {
      picked.push(match);
      seen.add(match.id);
      if (picked.length >= limit) return picked;
    }
  }
  for (const entry of entries) {
    if (seen.has(entry.id)) continue;
    picked.push(entry);
    seen.add(entry.id);
    if (picked.length >= limit) break;
  }
  return picked;
}

function pickCuratedLearnEntries(
  entries: readonly PlayLibraryEntry[],
  completedIds: ReadonlySet<string>,
): readonly PlayLibraryEntry[] {
  if (entries.length <= EDITORIAL_LEARN_LIMIT) return entries;
  const firstIncomplete = entries.findIndex((entry) => !completedIds.has(entry.id));
  if (firstIncomplete <= 1) return entries.slice(0, EDITORIAL_LEARN_LIMIT);
  const start = Math.min(firstIncomplete - 1, entries.length - EDITORIAL_LEARN_LIMIT);
  return entries.slice(Math.max(0, start), Math.max(0, start) + EDITORIAL_LEARN_LIMIT);
}

function classicEraHeadingFor(entry: PlayLibraryEntry): string {
  if (entry.classicEraGroup !== undefined) return entry.classicEraGroup;
  if (entry.mode === 'Draft' || entry.mode === 'Sealed') return 'All-Time Draft Classics';
  if (entry.format === 'Modern Classics') return '2012–2016 · Modern Classics';
  if (entry.format === 'Quick Modes') return 'Vanguard & Quick Classics';
  return entry.era;
}

function groupClassicsByEra(
  entries: readonly PlayLibraryEntry[],
): readonly { readonly heading: string; readonly items: readonly PlayLibraryEntry[] }[] {
  const grouped = new Map<string, PlayLibraryEntry[]>();
  for (const entry of entries) {
    const heading = classicEraHeadingFor(entry);
    const bucket = grouped.get(heading);
    if (bucket !== undefined) bucket.push(entry);
    else grouped.set(heading, [entry]);
  }
  const ordered: { readonly heading: string; readonly items: readonly PlayLibraryEntry[] }[] = [];
  for (const heading of CLASSIC_ERA_ORDER) {
    const items = grouped.get(heading);
    if (items !== undefined && items.length > 0) {
      ordered.push({ heading, items });
      grouped.delete(heading);
    }
  }
  for (const [heading, items] of grouped) {
    if (items.length > 0) ordered.push({ heading, items });
  }
  return ordered;
}

const BASIC_LAND_NAMES = new Set(['plains', 'island', 'swamp', 'mountain', 'forest']);

/** Iconic card art URLs for official sets, localized offline via `resolveArtHref` when bundled. */
const SET_HERO_ART_URLS: Readonly<Record<string, string>> = {
  isd: 'https://cards.scryfall.io/art_crop/front/9/e/9e5b279e-4670-4a1e-87d0-3cab7e4f9e58.jpg',
  ktk: 'https://cards.scryfall.io/art_crop/front/9/0/9011126a-20bd-4c86-a63b-1691f79ac247.jpg',
  roe: 'https://cards.scryfall.io/art_crop/front/6/7/67600383-bbb8-411c-b8e6-2296650bc747.jpg',
  rtr: 'https://cards.scryfall.io/art_crop/front/f/1/f10d82f7-7759-457e-a9bb-f9a5bd968f82.jpg',
  m11: 'https://cards.scryfall.io/art_crop/front/f/e/feee9327-b937-46ba-a2aa-6c015ab6cdd5.jpg',
  m13: 'https://cards.scryfall.io/art_crop/front/d/0/d0476e0f-61df-46a6-aaf1-8ee79c701160.jpg',
  m15: 'https://cards.scryfall.io/art_crop/front/0/3/03543d10-202b-4b07-a34b-64216a745d84.jpg',
  ori: 'https://cards.scryfall.io/art_crop/front/7/9/791c21fb-fc78-4106-9a42-abc73f41ab8b.jpg',
  som: 'https://cards.scryfall.io/art_crop/front/3/3/33672990-4860-4aa6-ac1b-f9da66f5da59.jpg',
  mbs: 'https://cards.scryfall.io/art_crop/front/7/9/7928bb14-7631-4830-a756-26d1ea832ba2.jpg',
  nph: 'https://cards.scryfall.io/art_crop/front/f/9/f9287151-95df-4f5a-b32a-4b0aea825452.jpg',
  dka: 'https://cards.scryfall.io/art_crop/front/a/a/aae6fb12-b252-453b-bca7-1ea2a0d6c8dc.jpg',
  avr: 'https://cards.scryfall.io/art_crop/front/b/a/ba149706-cd17-4da6-8403-ccfe2d6cb437.jpg',
  gtc: 'https://cards.scryfall.io/art_crop/front/4/e/4ec18e35-05e4-4bfc-b32b-c3e71c95a71d.jpg',
  dgm: 'https://cards.scryfall.io/art_crop/front/0/7/07246783-d475-4f61-99ac-e2b574072349.jpg',
  m10: 'https://cards.scryfall.io/art_crop/front/6/7/6764ea7b-ccb3-4f39-b8ba-654a186210b9.jpg',
  m12: 'https://cards.scryfall.io/art_crop/front/f/d/fd6ddbca-b943-49d6-b341-509bb72dd5a6.jpg',
  m14: 'https://cards.scryfall.io/art_crop/front/5/3/531cba81-afd7-4be4-adec-87edb77ba2a9.jpg',
  ths: 'https://cards.scryfall.io/art_crop/front/f/d/fd5b1633-c41d-42b1-af1b-4a872077ffbd.jpg',
  bng: 'https://cards.scryfall.io/art_crop/front/f/5/f54eb705-6326-4bac-bf0e-68d42db7a270.jpg',
  jou: 'https://cards.scryfall.io/art_crop/front/a/6/a6c10816-e825-452a-90b0-80eb9f20bd6d.jpg',
  zen: 'https://cards.scryfall.io/art_crop/front/1/9/19adde22-e5eb-4815-beb6-c520b3274cc9.jpg',
  wwk: 'https://cards.scryfall.io/art_crop/front/0/e/0e606072-a3aa-4300-ba90-ec92a721fa76.jpg',
  rav: 'https://cards.scryfall.io/art_crop/front/9/4/94f7a441-bf2d-46fb-a7b6-9bd6137f86d9.jpg',
  gpt: 'https://cards.scryfall.io/art_crop/front/5/9/5994d98a-090b-4203-b44f-b6517b6a83ea.jpg?1783943476',
  dis: 'https://cards.scryfall.io/art_crop/front/a/2/a2ac328b-923f-48dd-a4f5-de389ade9125.jpg?1783943401',
  lrw: 'https://cards.scryfall.io/art_crop/front/3/d/3df8c148-e87d-4043-9d8b-ec72bf8b6d5d.jpg',
  xln: 'https://cards.scryfall.io/art_crop/front/3/b/3bd78731-949c-464a-826a-92f86d784911.jpg',
  'kld-aer': 'https://cards.scryfall.io/art_crop/front/d/5/d52868cb-087e-4f91-91bc-455f2e2e7cd7.jpg',
  kld: 'https://cards.scryfall.io/art_crop/front/d/5/d52868cb-087e-4f91-91bc-455f2e2e7cd7.jpg',
  aer: 'https://cards.scryfall.io/art_crop/front/b/8/b89cab47-25fb-49ea-bb43-90a0089b6b20.jpg',
  'akh-hou': 'https://cards.scryfall.io/art_crop/front/6/2/621cfd79-be4e-41e3-95ce-62b0eeff5baf.jpg',
  akh: 'https://cards.scryfall.io/art_crop/front/6/2/621cfd79-be4e-41e3-95ce-62b0eeff5baf.jpg',
  dom: 'https://cards.scryfall.io/art_crop/front/9/3/93be6799-7b9d-44d4-84dc-2961692b5a85.jpg',
  m20: 'https://api.scryfall.com/cards/62f69602-b5fd-46d6-8dae-d77df35e378c?format=image&version=art_crop',
  mh2: 'https://api.scryfall.com/cards/ad9723a1-7c5f-49ea-a8c6-24ee572d839f?format=image&version=art_crop',
};

function entryColorAttributes(colors: readonly string[]): Record<string, string> {
  const valid = COLORS.filter((color) => colors.includes(color));
  const identity = colorsToIdentity(valid);
  const attrs: Record<string, string> = { 'data-identity': identity };
  if (valid.length === 2) {
    const pair = framePair(valid.join(''), null);
    if (pair !== undefined) attrs['data-frame-pair'] = pair;
  } else if (valid.length >= 3) {
    attrs['data-colors'] = valid.join('').toLowerCase();
  }
  return attrs;
}

function entrySetIcon(entry: PlayLibraryEntry): string | null {
  const code = entry.formatCode;
  if (code === undefined || code.length === 0) return null;
  const direct = setIconHref(code);
  if (direct !== null) return direct;
  const head = code.split('-')[0];
  return head !== undefined && head.length > 0 ? setIconHref(head) : null;
}

function entryMonogram(entry: PlayLibraryEntry): string {
  if (entry.formatCode !== undefined && entry.formatCode.length > 0) {
    return entry.formatCode.split('-')[0] ?? entry.formatCode;
  }
  switch (entry.launch.kind) {
    case 'momir':
      return 'MOM';
    case 'battle-box':
      return 'BBX';
    case 'commander-1v1':
    case 'printed-commander':
      return 'CMD';
    case 'chaos-draft':
    case 'supreme-draft':
    case 'cube-draft':
    case 'native-cube-draft':
      return 'DRF';
    case 'pack-wars':
      return 'PKW';
    case 'jumpstart':
      return 'JMP';
    default:
      return entry.title
        .split(/\s+/u)
        .slice(0, 2)
        .map((word) => word[0] ?? '')
        .join('')
        .toUpperCase();
  }
}

function resolveArtFromCardName(
  cardName: string,
  cardsByName: ReadonlyMap<string, Card>,
  artFor: ArtResolver,
): string | null {
  const card = cardsByName.get(cardName.trim().toLocaleLowerCase());
  if (card === undefined) return null;
  const art = artFor(card);
  return art !== null && art.src.length > 0 ? art.src : null;
}

function resolveEntryArtSrc(
  entry: PlayLibraryEntry,
  snapshot: PlayLibraryDeviceSnapshot | undefined,
  cardsByName: ReadonlyMap<string, Card>,
  artFor: ArtResolver,
  hasExplicitArtFor: boolean,
): string | null {
  if (entry.launch.kind === 'historical-match') {
    const briefing = getMatchupBriefing(entry.id);
    if (briefing !== null) {
      for (const deck of briefing.decks) {
        for (const keyCard of deck.keyCards) {
          const found = resolveArtFromCardName(keyCard, cardsByName, artFor);
          if (found !== null) return found;
        }
      }
    }
    if (entry.contents.kind === 'decklist') {
      const nonBasic = entry.contents.main.find((slot) => !BASIC_LAND_NAMES.has(slot.name.toLowerCase()));
      const candidate = nonBasic ?? entry.contents.main[0];
      if (candidate !== undefined) {
        const found = resolveArtFromCardName(candidate.name, cardsByName, artFor);
        if (found !== null) return found;
      }
    }
    return null;
  }

  if (entry.launch.kind === 'learn-to-play' && entry.contents.kind === 'decklist') {
    const nonBasic = entry.contents.main.find((slot) => !BASIC_LAND_NAMES.has(slot.name.toLowerCase()));
    const candidate = nonBasic ?? entry.contents.main[0];
    if (candidate !== undefined) {
      return resolveArtFromCardName(candidate.name, cardsByName, artFor);
    }
    return null;
  }

  if (entry.launch.kind === 'momir' && snapshot?.compiledMomir?.art !== undefined) {
    const avatarUrl =
      entry.launch.variant === 'mojho'
        ? JHOIRA_AVATAR_ART_URL
        : entry.launch.variant === 'mojhosto'
          ? STONEHEWER_AVATAR_ART_URL
          : MOMIR_AVATAR_ART_URL;
    return resolveArtHref(avatarUrl);
  }

  if (entry.launch.kind === 'battle-box' && snapshot?.compiledBattleBox?.art !== undefined) {
    const presetId = entry.launch.presetId;
    const preset = snapshot.compiledBattleBox.presets.find((item) => item.id === presetId);
    const bbArt = snapshot.compiledBattleBox.art;
    if (preset !== undefined) {
      for (const card of preset.cards) {
        const raw = bbArt[card.id];
        if (raw !== undefined && raw.length > 0) return resolveArtHref(raw);
      }
    }
    return null;
  }

  if (entry.launch.kind === 'jumpstart') {
    const heroName = entry.launch.randomize === true ? 'Goldspan Dragon' : 'Baneslayer Angel';
    return resolveArtFromCardName(heroName, cardsByName, artFor);
  }

  if (entry.launch.kind === 'commander-1v1' || entry.launch.kind === 'printed-commander') {
    if (snapshot?.commanderTable?.art !== undefined) {
      const targetId =
        entry.launch.kind === 'commander-1v1'
          ? (entry.launch.commanderId ?? entry.launch.deckId)
          : entry.launch.deckId;
      const deck =
        snapshot.commanderTable.decks.find(
          (candidate) => candidate.commander.id === targetId || candidate.id === targetId,
        ) ?? snapshot.commanderTable.decks[0];
      if (deck !== undefined) {
        const raw = snapshot.commanderTable.art[deck.commander.id];
        if (raw !== undefined && raw.length > 0) return resolveArtHref(raw);
      }
    }
    if (entry.contents.kind === 'decklist') {
      const commanderSlot = entry.contents.main[0];
      if (commanderSlot !== undefined) {
        const cleaned = commanderSlot.name.replace(/\s*\(Commander\)\s*$/i, '');
        const found = resolveArtFromCardName(cleaned, cardsByName, artFor);
        if (found !== null) return found;
      }
    }
    return null;
  }

  if (entry.cubeMeta !== undefined) {
    const cube = cubeById(entry.cubeMeta.cubeId);
    if (cube?.heroArtSrc !== undefined && cube.heroArtSrc !== null) {
      return cube.heroArtSrc;
    }
  }

  if (hasExplicitArtFor && entry.contents.kind === 'decklist' && entry.contents.main.length > 0) {
    const nonBasic = entry.contents.main.find((slot) => !BASIC_LAND_NAMES.has(slot.name.toLowerCase()));
    const candidate = nonBasic ?? entry.contents.main[0];
    if (candidate !== undefined) {
      const explicit = resolveArtFromCardName(candidate.name, cardsByName, artFor);
      if (explicit !== null) return explicit;
    }
  }

  const formatKey = (
    ('formatId' in entry.launch && typeof entry.launch.formatId === 'string'
      ? entry.launch.formatId
      : undefined) ??
    entry.formatCode ??
    ''
  )
    .trim()
    .toLowerCase();
  const heroUrl = SET_HERO_ART_URLS[formatKey];
  if (heroUrl !== undefined) {
    return resolveArtHref(heroUrl);
  }
  return null;
}

function libraryCard(
  entry: PlayLibraryEntry,
  artSrc: string | null,
  onArtError: (src: string) => void,
  onOpen: (entry: PlayLibraryEntry) => void,
  onExploreCards?: (poolStem: string) => void,
): ReactElement {
  const showExceptionPill = !entry.status.playable;
  const quietTag = entry.formatCode ?? entry.era;
  const colorAttrs = entryColorAttributes(entry.colors);
  const iconHref = entrySetIcon(entry);
  const showArt = artSrc !== null && artSrc.length > 0;
  const poolStem = explorePoolStemForEntry(entry);
  const canExplore = poolStem !== null && onExploreCards !== undefined;

  const thumb = h(
    'div',
    {
      className: 'mtg-lib-card__thumb',
      'aria-hidden': 'true',
      ...(canExplore ? { onClick: () => onOpen(entry) } : {}),
    },
    showArt
      ? h('img', {
          className: 'mtg-lib-card__thumb-img',
          src: artSrc,
          alt: '',
          loading: 'lazy',
          onError: () => onArtError(artSrc),
        })
      : iconHref !== null
        ? h('span', {
            className: 'mtg-lib-card__set-icon',
            style: { '--mtg-set-icon': `url("${iconHref}")` } as Record<string, string>,
          })
        : h('span', { className: 'mtg-lib-card__monogram' }, entryMonogram(entry)),
  );

  const infoChildren = [
    h(
      'div',
      { key: 'top', className: 'mtg-lib-card__top' },
      showExceptionPill
        ? h(
            'span',
            { className: 'mtg-lib-status-pill', 'data-status': entry.status.kind },
            entry.status.pillLabel,
          )
        : h('span', { className: 'mtg-lib-card__eyebrow' }, quietTag),
      entry.resume === undefined ? null : h('span', { className: 'mtg-lib-resume-pill' }, 'Resume'),
      deckColorPips(entry.colors),
    ),
    h('h3', { key: 'title', className: 'mtg-lib-card__title' }, entry.title),
    h('p', { key: 'subtitle', className: 'mtg-lib-card__subtitle' }, entry.subtitle),
  ];

  if (!canExplore) {
    return h(
      'button',
      {
        key: entry.id,
        type: 'button',
        className: 'mtg-lib-card',
        'data-playable': String(entry.status.playable),
        'data-status': entry.status.kind,
        ...colorAttrs,
        'aria-label': `${entry.title} — ${entry.status.pillLabel}`,
        onClick: () => onOpen(entry),
      },
      thumb,
      h('div', { className: 'mtg-lib-card__info' }, ...infoChildren),
    );
  }

  return h(
    'div',
    {
      key: entry.id,
      className: 'mtg-lib-card',
      'data-playable': String(entry.status.playable),
      'data-status': entry.status.kind,
      ...colorAttrs,
    },
    thumb,
    h(
      'div',
      { className: 'mtg-lib-card__info' },
      h(
        'button',
        {
          type: 'button',
          'aria-label': `${entry.title} — ${entry.status.pillLabel}`,
          style: {
            appearance: 'none',
            background: 'transparent',
            border: 0,
            padding: 0,
            margin: 0,
            font: 'inherit',
            color: 'inherit',
            textAlign: 'left',
            cursor: 'pointer',
            display: 'flex',
            flexDirection: 'column',
            gap: '3px',
            inlineSize: '100%',
          },
          onClick: () => onOpen(entry),
        },
        ...infoChildren,
      ),
      h(
        'div',
        { className: 'mtg-lib-card__actions-row', style: { marginTop: '4px' } },
        h(
          'button',
          {
            type: 'button',
            className: 'mtg-btn',
            onClick: () => onExploreCards(poolStem),
          },
          entry.cubeMeta !== undefined ? 'Explore cube cards' : 'Explore cards',
        ),
      ),
    ),
  );
}

function featuredDeckNames(
  entry: PlayLibraryEntry,
  swapped: boolean,
): {
  readonly yourName: string;
  readonly theirName: string;
  readonly launch: PlayLibraryLaunchTarget;
} | null {
  if (entry.contents.kind !== 'decklist') return null;
  const baseYourName = entry.contents.deckName;
  const baseTheirName = entry.contents.opponentDeckName;
  if (baseTheirName === undefined) return null;
  if (
    entry.launch.kind !== 'historical-match' &&
    entry.launch.kind !== 'learn-to-play' &&
    entry.launch.kind !== 'native-constructed' &&
    entry.launch.kind !== 'precon' &&
    entry.launch.kind !== 'printed-commander' &&
    !(
      entry.launch.kind === 'commander-1v1' &&
      entry.launch.deckId !== undefined &&
      entry.launch.opponentDeckId !== undefined
    )
  ) {
    return null;
  }
  const deckId = entry.launch.deckId;
  const opponentDeckId = entry.launch.opponentDeckId;
  if (deckId === undefined || opponentDeckId === undefined) return null;
  return swapped
    ? {
        yourName: baseTheirName,
        theirName: baseYourName,
        launch: {
          ...entry.launch,
          deckId: opponentDeckId,
          opponentDeckId: deckId,
        },
      }
    : {
        yourName: baseYourName,
        theirName: baseTheirName,
        launch: entry.launch,
      };
}

function featuredMatchupCard(
  entry: PlayLibraryEntry,
  swapped: boolean,
  artSrc: string | null,
  onArtError: (src: string) => void,
  onSwap: (entryId: string) => void,
  onLaunch: (entry: PlayLibraryEntry, target: PlayLibraryLaunchTarget, opponent: Opponent) => void,
  onOpen: (entry: PlayLibraryEntry) => void,
  onExploreCards?: (poolStem: string) => void,
  snapshot?: PlayLibraryDeviceSnapshot,
): ReactElement {
  const matchup = featuredDeckNames(entry, swapped);
  const eventLine = entry.eventLabel ?? entry.provenance.formatLabel;
  const primaryLabel =
    matchup !== null
      ? `Play as ${matchup.yourName}`
      : entry.launch.kind === 'draft'
        ? 'Start Draft'
        : `Play ${entry.title}`;
  const inspectLabel = matchup !== null ? 'Decklists' : 'Inspect';
  const showExceptionPill = !entry.status.playable;
  const colorAttrs = entryColorAttributes(entry.colors);
  const iconHref = entrySetIcon(entry);
  const showArt = artSrc !== null && artSrc.length > 0;
  const poolStem = explorePoolStemForEntry(entry);

  return h(
    'article',
    {
      key: entry.id,
      className: 'mtg-lib-card mtg-lib-card--featured',
      'data-playable': String(entry.status.playable),
      'data-status': entry.status.kind,
      ...colorAttrs,
      'aria-label': `${entry.title} featured setup`,
    },
    h(
      'div',
      {
        className: 'mtg-lib-card__hero',
        'data-has-art': String(showArt),
      },
      showArt
        ? h('img', {
            className: 'mtg-lib-card__hero-img',
            src: artSrc,
            alt: '',
            'aria-hidden': 'true',
            loading: 'lazy',
            onError: () => onArtError(artSrc),
          })
        : null,
      h('div', { className: 'mtg-lib-card__hero-scrim', 'aria-hidden': 'true' }),
      h(
        'div',
        { className: 'mtg-lib-card__hero-top' },
        showExceptionPill
          ? h(
              'span',
              { className: 'mtg-lib-status-pill', 'data-status': entry.status.kind },
              entry.status.pillLabel,
            )
          : h('p', { className: 'mtg-lib-card__event' }, eventLine),
        h(
          'div',
          { className: 'mtg-lib-card__hero-badges' },
          entry.resume === undefined ? null : h('span', { className: 'mtg-lib-resume-pill' }, 'Resume'),
          deckColorPips(entry.colors),
        ),
      ),
      !showArt && iconHref !== null
        ? h('span', {
            className: 'mtg-lib-card__hero-icon',
            'aria-hidden': 'true',
            style: { '--mtg-set-icon': `url("${iconHref}")` } as Record<string, string>,
          })
        : null,
    ),
    h(
      'div',
      { className: 'mtg-lib-card__body' },
      showExceptionPill ? h('p', { className: 'mtg-lib-card__event' }, eventLine) : null,
      h('h3', { className: 'mtg-lib-card__title' }, entry.title),
      matchup !== null
        ? h(
            'p',
            { className: 'mtg-lib-card__matchup' },
            h('strong', null, matchup.yourName),
            ' vs ',
            h('span', null, matchup.theirName),
          )
        : h('p', { className: 'mtg-lib-card__subtitle' }, entry.subtitle),
      h(
        'p',
        { className: 'mtg-lib-card__caption' },
        entry.provenance.pairingBadge === undefined
          ? null
          : h(
              Fragment,
              null,
              h('span', { className: 'mtg-lib-card__caption-item' }, entry.provenance.pairingBadge),
              h('span', { 'aria-hidden': 'true' }, ' · '),
            ),
        h('span', { className: 'mtg-lib-card__caption-item' }, entry.format),
      ),
      h(
        'div',
        { className: 'mtg-lib-card__actions' },
        h(
          'button',
          {
            type: 'button',
            className: 'mtg-btn mtg-lib-card__play',
            'data-variant': 'primary',
            disabled: !entry.status.playable,
            onClick: () => {
              if (!entry.status.playable) return;
              onLaunch(entry, matchup?.launch ?? entry.launch, 'bot');
            },
          },
          entry.status.playable ? primaryLabel : 'Unavailable on this device',
        ),
        h(
          'div',
          { className: 'mtg-lib-card__actions-row' },
          matchup === null
            ? null
            : h(
                'button',
                {
                  type: 'button',
                  className: 'mtg-btn mtg-lib-card__swap',
                  'aria-pressed': swapped,
                  onClick: () => onSwap(entry.id),
                },
                'Swap sides',
              ),
          h(
            'button',
            {
              type: 'button',
              className: 'mtg-btn mtg-lib-card__inspect',
              'aria-label': `Inspect ${entry.title}`,
              onClick: () => onOpen(entry),
            },
            inspectLabel,
          ),
          poolStem !== null && onExploreCards !== undefined
            ? h(
                'button',
                {
                  type: 'button',
                  className: 'mtg-btn',
                  onClick: () => onExploreCards(poolStem),
                },
                'Explore cards',
              )
            : null,
        ),
        renderClassicLimitedEventActions({ entry, snapshot, onLaunch }),
      ),
    ),
  );
}

function filterRow<T extends string>(
  label: string,
  options: readonly T[],
  active: T,
  onSelect: (next: T) => void,
  formatLabel?: (option: T) => string,
): ReactElement {
  return h(
    'div',
    { className: 'mtg-lib-filter-row', role: 'group', 'aria-label': label },
    h('span', { className: 'mtg-lib-filter-row__label' }, label),
    h(
      'div',
      { className: 'mtg-lib-filter-row__pills' },
      ...options.map((option) =>
        h(
          'button',
          {
            key: option,
            type: 'button',
            className: 'mtg-lib-pill',
            'aria-pressed': active === option,
            onClick: () => onSelect(option),
          },
          formatLabel === undefined ? option : formatLabel(option),
        ),
      ),
    ),
  );
}

function resumeKey(resume: PlayLibraryResume): string {
  switch (resume.target.kind) {
    case 'native-match':
      return `native:${resume.target.formatId}:${resume.target.matchId}`;
    case 'draft-session':
      return 'draft-session';
    case 'sealed-session':
      return 'sealed-session';
    case 'saved-game':
      return `saved-game:${resume.target.recordId}`;
  }
}

function clearSavedResume(resume: PlayLibraryResume): void {
  switch (resume.target.kind) {
    case 'native-match': {
      const match = readNativeMatch(resume.target.formatId, resume.target.matchId);
      clearNativeMatch(resume.target.formatId, resume.target.matchId);
      const clearedSeeds = new Set(clearAllNativeMatches(resume.target.formatId));
      if (match !== null) clearedSeeds.add(match.seed);
      const formatCode = resume.target.formatId.toUpperCase();
      for (const record of listSavedGameRecords()) {
        if (
          clearedSeeds.has(record.seed) ||
          (record.status === 'saved' &&
            record.result === null &&
            record.format === 'constructed' &&
            record.setCode?.toUpperCase() === formatCode)
        ) {
          deleteSavedGameRecord(record.id);
        }
      }
      return;
    }
    case 'draft-session':
      clearDraftSession();
      clearDraftSessionSource();
      return;
    case 'sealed-session':
      clearSealedSession();
      clearSealedSessionSource();
      return;
    case 'saved-game':
      deleteSavedGameRecord(resume.target.recordId);
      return;
  }
}

function readSavesCollapsed(): boolean {
  const stored = readStored(PLAY_LIBRARY_SAVES_COLLAPSED_KEY);
  return stored === '1' || stored === 'true';
}

export function PlayLibrary(props: PlayLibraryProps): ReactElement {
  const [category, setCategory] = useState<EditorialCategory>('All');
  const [classicFormat, setClassicFormat] = useState<ClassicLimitedFormatFilter>('All Classics');
  const [classicGroupBy, setClassicGroupBy] = useState<ClassicLimitedGroupMode>('By Era');
  const [filters, setFilters] = useState<PlayLibraryFilters>(DEFAULT_PLAY_LIBRARY_FILTERS);
  const [explorer, setExplorer] = useState<ConstructedExplorerFilters>(DEFAULT_CONSTRUCTED_EXPLORER_FILTERS);
  const [filtersOpen, setFiltersOpen] = useState<boolean>(false);
  const [savesCollapsed, setSavesCollapsed] = useState<boolean>(() => readSavesCollapsed());
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [activeTourId, setActiveTourId] = useState<string | null>(() => props.initialTourId ?? null);
  const [eraTourRevision, setEraTourRevision] = useState(0);
  const [swappedIds, setSwappedIds] = useState<ReadonlySet<string>>(() => new Set());
  const [failedArtUrls, setFailedArtUrls] = useState<ReadonlySet<string>>(() => new Set());
  const [clearedResumeKeys, setClearedResumeKeys] = useState<ReadonlySet<string>>(() => new Set());
  const [confirmClearKey, setConfirmClearKey] = useState<string | null>(null);
  const [completedLearnIds, setCompletedLearnIds] = useState<ReadonlySet<string>>(() =>
    readCompletedLearnToPlayLevels(),
  );
  const [storedLastMatchup, setStoredLastMatchup] = useState<PlayLibraryLastMatchup | null>(() =>
    readLastMatchup(),
  );
  const [quickEmblems, setQuickEmblems] = useState<readonly QuickFormatEmblem[]>([]);
  const [dismissedPropLastMatchup, setDismissedPropLastMatchup] = useState<PlayLibraryLastMatchup | null>(
    null,
  );
  const scrollRef = useRef<{ scrollTop: number } | null>(null);
  const savedScrollTop = useRef(0);

  useEffect(() => {
    if (props.initialTourId !== undefined) {
      setActiveTourId(props.initialTourId);
    }
  }, [props.initialTourId]);

  useEffect(() => {
    if (confirmClearKey === null) return undefined;
    const doc = (
      globalThis as {
        readonly document?: {
          addEventListener(type: string, listener: (event: { readonly key?: string }) => void): void;
          removeEventListener(type: string, listener: (event: { readonly key?: string }) => void): void;
        };
      }
    ).document;
    if (doc === undefined) return undefined;
    const onKeyDown = (event: { readonly key?: string }): void => {
      if (event.key === 'Escape') setConfirmClearKey(null);
    };
    doc.addEventListener('keydown', onKeyDown);
    return () => {
      doc.removeEventListener('keydown', onKeyDown);
    };
  }, [confirmClearKey]);

  const lastMatchup =
    props.lastMatchup !== undefined
      ? props.lastMatchup === dismissedPropLastMatchup
        ? null
        : props.lastMatchup
      : storedLastMatchup;

  const rawCatalog = useMemo((): readonly PlayLibraryEntry[] => {
    if (props.entries !== undefined) return props.entries;
    if (props.snapshot === undefined) return [];
    return buildPlayLibraryCatalog(props.snapshot);
  }, [props.entries, props.snapshot]);

  const catalog = useMemo((): readonly PlayLibraryEntry[] => {
    if (clearedResumeKeys.size === 0) return rawCatalog;
    return rawCatalog.map((entry) => {
      if (entry.resume === undefined || !clearedResumeKeys.has(resumeKey(entry.resume))) return entry;
      const { resume: _cleared, ...rest } = entry;
      return rest;
    });
  }, [rawCatalog, clearedResumeKeys]);

  const resumes = useMemo(() => {
    const byKey = new Map<string, { readonly title: string; readonly resume: PlayLibraryResume }>();
    for (const entry of catalog) {
      if (!entry.status.playable || entry.resume === undefined) continue;
      const key = resumeKey(entry.resume);
      if (!byKey.has(key)) byKey.set(key, { title: entry.title, resume: entry.resume });
    }

    const activeDraft =
      props.snapshot?.draftSession !== undefined ? props.snapshot.draftSession : readDraftSession();
    if (
      activeDraft !== null &&
      activeDraft.packIds.length > 0 &&
      !clearedResumeKeys.has('draft-session') &&
      !byKey.has('draft-session')
    ) {
      const sourceMeta =
        props.snapshot?.draftSessionSource !== undefined
          ? props.snapshot.draftSessionSource
          : readDraftSessionSource();
      const stem =
        sourceMeta?.sourceStem !== undefined && sourceMeta.sourceStem.length > 0
          ? sourceMeta.sourceStem
          : (inferLimitedSetStem(activeDraft.packIds, props.snapshot?.stagedSets ?? []) ?? '');
      const setLabel =
        sourceMeta?.setName ?? sourceMeta?.setCode ?? (stem.length > 0 ? stem.toUpperCase() : null);
      const totalPicks = draftTotalPicks(activeDraft);
      const completed = isDraftSessionComplete(activeDraft);
      byKey.set('draft-session', {
        title: setLabel !== null ? `${setLabel} Draft` : 'Saved Draft',
        resume: completed
          ? {
              label: 'Open draft deck',
              detail: `${draftResumeNote(activeDraft.picks.length, totalPicks)} · deck ready`,
              eyebrow: 'Draft Deck',
              actionLabel: 'Open Draft Deck',
              completed: true,
              target: { kind: 'draft-session', sourceStem: stem },
            }
          : {
              label: 'Resume saved draft',
              detail: draftResumeNote(activeDraft.picks.length, totalPicks),
              target: { kind: 'draft-session', sourceStem: stem },
            },
      });
    }

    const activeSealed =
      props.snapshot?.sealedSession !== undefined ? props.snapshot.sealedSession : readSealedSession();
    if (activeSealed !== null && !clearedResumeKeys.has('sealed-session') && !byKey.has('sealed-session')) {
      const sourceMeta =
        props.snapshot?.sealedSessionSource !== undefined
          ? props.snapshot.sealedSessionSource
          : readSealedSessionSource();
      const stem =
        sourceMeta?.sourceStem !== undefined && sourceMeta.sourceStem.length > 0
          ? sourceMeta.sourceStem
          : (inferLimitedSetStem(activeSealed.poolIds, props.snapshot?.stagedSets ?? []) ?? '');
      const setLabel =
        sourceMeta?.setName ?? sourceMeta?.setCode ?? (stem.length > 0 ? stem.toUpperCase() : null);
      byKey.set('sealed-session', {
        title: setLabel !== null ? `${setLabel} Sealed` : 'Saved Sealed Pool',
        resume: {
          label: 'Resume saved sealed',
          detail: resumeNote(
            activeSealed.poolIds.length > 0 ? activeSealed.poolIds.length : 84,
            activeSealed.chosen.length,
          ),
          target: { kind: 'sealed-session', sourceStem: stem },
        },
      });
    }

    const nativeSeeds = new Set<string>();
    for (const item of byKey.values()) {
      if (item.resume.target.kind === 'native-match') {
        const match = readNativeMatch(item.resume.target.formatId, item.resume.target.matchId);
        if (match !== null) nativeSeeds.add(match.seed);
      }
    }

    const activeTourSeeds = new Set(
      ERA_TOURS.map((tour) => readEraTourState(tour.id)?.activeMatch?.seed).filter(
        (seed): seed is string => seed !== undefined,
      ),
    );
    const savedGames =
      props.snapshot?.savedGames !== undefined ? props.snapshot.savedGames : listSavedGameRecords();
    for (const record of savedGames) {
      if (record.status !== 'saved' || record.result !== null || record.choices.length === 0) continue;
      if (nativeSeeds.has(record.seed)) continue;
      if (activeTourSeeds.has(record.seed)) continue;
      const key = `saved-game:${record.id}`;
      if (clearedResumeKeys.has(key) || byKey.has(key)) continue;
      const deckPair = `${record.setup.decks[0].name} vs ${record.setup.decks[1].name}`;
      const title =
        record.setCode !== null && record.setCode.length > 0 ? `${record.setCode} · ${deckPair}` : deckPair;
      byKey.set(key, {
        title,
        resume: {
          label: 'Resume saved match',
          detail: `Turn ${String(record.turns)} · ${record.format}`,
          target: { kind: 'saved-game', recordId: record.id },
        },
      });
    }

    return [...byKey.values()];
  }, [catalog, props.snapshot, clearedResumeKeys, eraTourRevision]);

  const activeQuickTours = useMemo(
    () =>
      ERA_TOURS.flatMap((tour) => {
        const state = readEraTourState(tour.id);
        if (state === null || !isEraTourPlayable(tour, props.snapshot?.compiledHistoricalDecks)) {
          return [];
        }
        return [
          {
            tour,
            state,
            cohort: historicalCohortById(props.snapshot?.compiledHistoricalDecks, tour.cohortId),
          },
        ];
      }),
    [eraTourRevision, activeTourId, props.snapshot?.compiledHistoricalDecks],
  );
  const hasContinueItems = resumes.length > 0 || lastMatchup !== null || activeQuickTours.length > 0;
  const spotlightTour = useMemo(
    () => ERA_TOURS.find((tour) => isEraTourPlayable(tour, props.snapshot?.compiledHistoricalDecks)) ?? null,
    [props.snapshot?.compiledHistoricalDecks],
  );
  const spotlightTourReady =
    spotlightTour !== null && isEraTourPlayable(spotlightTour, props.snapshot?.compiledHistoricalDecks);
  const spotlightTourState = spotlightTourReady ? readEraTourState(spotlightTour.id) : null;
  const spotlightTourCohort = spotlightTourReady
    ? historicalCohortById(props.snapshot?.compiledHistoricalDecks, spotlightTour.cohortId)
    : undefined;

  const showConstructedExplorer =
    category === 'Constructed' ||
    category === 'Classics' ||
    category === 'Set Theme Decks' ||
    filters.mode === 'Constructed';

  const constructedAvailableSets = useMemo(() => collectConstructedSets(catalog), [catalog]);
  const constructedAvailableYears = useMemo(() => collectConstructedYears(catalog), [catalog]);

  const filtered = useMemo(() => {
    const base = catalog.filter(
      (entry) =>
        matchesCategory(entry, category) &&
        (category !== 'Classics' || matchesClassicFormatFilter(entry, classicFormat)) &&
        matchesPlayLibraryFilters(entry, filters) &&
        (!showConstructedExplorer || matchesConstructedExplorer(entry, explorer)),
    );
    return showConstructedExplorer ? sortConstructedEntries(base, explorer.sort) : base;
  }, [catalog, category, classicFormat, filters, showConstructedExplorer, explorer]);

  const playableCatalog = useMemo(() => catalog.filter((entry) => entry.status.playable), [catalog]);
  const playableCount = playableCatalog.length;
  const trackedCount = catalog.length - playableCount;

  const secondaryFilterCount =
    (filters.era !== 'All' ? 1 : 0) +
    (filters.style !== 'All' ? 1 : 0) +
    (filters.mode !== 'All' ? 1 : 0) +
    (filters.showTracked ? 1 : 0);

  const explorerHasActiveFilter =
    showConstructedExplorer &&
    (explorer.format !== 'All Constructed' ||
      explorer.includeSet !== null ||
      explorer.year !== null ||
      explorer.sort !== 'popular');

  const hasActiveFilter =
    category !== 'All' ||
    filters.era !== 'All' ||
    filters.style !== 'All' ||
    filters.mode !== 'All' ||
    filters.query.trim().length > 0 ||
    explorerHasActiveFilter;

  const isEditorialHome = !hasActiveFilter && !filters.showTracked;

  // Curated shelves for the calm default Editorial Hub
  const editorialShelves = useMemo(() => {
    const allTournamentClassics = playableCatalog.filter(
      (entry) =>
        entry.featuredClassic &&
        (entry.format === 'Standard (Historical)' || entry.format === 'Modern Classics'),
    );
    const allLimited = playableCatalog.filter(
      (entry) => entry.format === 'Limited' && !isClassicLimitedEventEntry(entry),
    );
    const allCommander = playableCatalog.filter((entry) => entry.format === 'Commander');
    const allLearn = playableCatalog.filter((entry) => entry.shelf === 'learn-to-play');
    const allQuick = playableCatalog.filter((entry) => entry.format === 'Quick Modes');
    const allSetThemes = playableCatalog.filter((entry) => entry.format === 'Set Theme Decks');
    const fallbackPrecons = allSetThemes.filter((entry) => entry.launch.kind === 'precon');

    return {
      classics: {
        items: pickCuratedEntries(allTournamentClassics, CURATED_CLASSIC_IDS, EDITORIAL_CLASSIC_LIMIT),
        total: allTournamentClassics.length,
      },
      limited: {
        items: pickCuratedEntries(allLimited, CURATED_LIMITED_IDS, EDITORIAL_LIMITED_LIMIT),
        total: allLimited.length,
      },
      commander: {
        items: pickCuratedEntries(allCommander, CURATED_COMMANDER_IDS, EDITORIAL_COMMANDER_LIMIT),
        total: allCommander.length,
      },
      learn: {
        items: pickCuratedLearnEntries(allLearn, completedLearnIds),
        total: allLearn.length,
        completedCount: allLearn.filter((entry) => completedLearnIds.has(entry.id)).length,
      },
      quick: {
        items: pickCuratedEntries(allQuick, CURATED_QUICK_IDS, EDITORIAL_QUICK_LIMIT),
        total: allQuick.length,
      },
      setThemes: {
        items: pickCuratedEntries(
          allSetThemes,
          [...fallbackPrecons.map((entry) => entry.id), ...CURATED_SET_THEME_IDS],
          EDITORIAL_SET_THEME_LIMIT,
        ),
        total: allSetThemes.length,
      },
    };
  }, [playableCatalog, completedLearnIds]);

  const learnToPlayEntries = useMemo(
    () => filtered.filter((entry) => entry.shelf === 'learn-to-play'),
    [filtered],
  );
  const classics = useMemo(() => filtered.filter((entry) => entry.featuredClassic), [filtered]);
  const classicEraGroups = useMemo(
    () =>
      category === 'Classics'
        ? groupClassicsEntries(classics, classicGroupBy, groupClassicsByEra)
        : groupClassicsByEra(classics),
    [classics, category, classicGroupBy],
  );

  const cardsByName = useMemo((): ReadonlyMap<string, Card> => {
    const map = new Map<string, Card>();
    const addCards = (cards: readonly Card[] | undefined): void => {
      if (cards === undefined) return;
      for (const card of cards) {
        const key = card.name.trim().toLocaleLowerCase();
        if (!map.has(key)) map.set(key, card);
      }
    };
    addCards(props.snapshot?.compiledHistoricalDecks?.cards);
    addCards(classicLimitedCards());
    addCards(LEARN_TO_PLAY_BUNDLE.cards);
    addCards(JUMPSTART_BUNDLE.cards);
    addCards(CUBES_BUNDLE.cards);
    addCards(props.snapshot?.fallbackCards);
    if (props.snapshot?.compiledBattleBox !== undefined && props.snapshot.compiledBattleBox !== null) {
      addCards(props.snapshot.compiledBattleBox.lands);
      for (const preset of props.snapshot.compiledBattleBox.presets) addCards(preset.cards);
    }
    if (props.snapshot?.compiledMomir !== undefined && props.snapshot.compiledMomir !== null) {
      addCards(props.snapshot.compiledMomir.cards);
      addCards(props.snapshot.compiledMomir.jhoiraCards);
    }
    if (props.snapshot?.commanderTable !== undefined && props.snapshot.commanderTable !== null) {
      for (const deck of props.snapshot.commanderTable.decks) {
        addCards([deck.commander, ...deck.alternativeCommanders, ...deck.cards]);
      }
    }
    return map;
  }, [props.snapshot]);

  const historicalArtFor = useMemo((): ArtResolver => {
    const base: ArtResolver = props.artFor ?? (() => null);
    const historical = props.snapshot?.compiledHistoricalDecks;
    if (historical === undefined || historical === null) return base;
    const historicalMaps = artMapsFromCards(historical.cards, historical.art, historical.backArt);
    return withArtMapFallback(base, historical.art, 'official', historicalMaps?.artByName, {
      backArtById: historical.backArt,
      backArtByName: historicalMaps?.backArtByName,
      frontNameByBackName: historicalMaps?.frontNameByBackName,
    });
  }, [props.artFor, props.snapshot?.compiledHistoricalDecks]);

  const classicLimitedArtFor = useMemo(
    () =>
      withArtMapFallback(historicalArtFor, classicLimitedArtById(), 'official', classicLimitedArtByName(), {
        backArtById: classicLimitedBackArtById(),
      }),
    [historicalArtFor],
  );

  const selectedEntry = useMemo(
    () => (selectedId === null ? null : (catalog.find((entry) => entry.id === selectedId) ?? null)),
    [catalog, selectedId],
  );

  const detailArtFor = useMemo((): ArtResolver => {
    const withClassic =
      selectedEntry !== null && isClassicLimitedEventEntry(selectedEntry)
        ? classicLimitedArtFor
        : historicalArtFor;
    const withLearn = withArtMapFallback(
      withClassic,
      learnToPlayArtById(),
      'official',
      learnToPlayArtByName(),
    );
    const withJumpstart = withArtMapFallback(withLearn, jumpstartArtById(), 'official', jumpstartArtByName());
    const momir = props.snapshot?.compiledMomir;
    if (momir === undefined || momir === null) return withJumpstart;
    const momirMaps = artMapsFromCards(
      [...momir.cards, ...(momir.jhoiraCards ?? []), ...(momir.stonehewerCards ?? [])],
      momir.art,
      momir.backArt,
    );
    return withArtMapFallback(withJumpstart, momir.art, 'official', momirMaps?.artByName, {
      backArtById: momir.backArt,
      backArtByName: momirMaps?.backArtByName,
      frontNameByBackName: momirMaps?.frontNameByBackName,
    });
  }, [selectedEntry, classicLimitedArtFor, historicalArtFor, props.snapshot?.compiledMomir]);
  const activeEraTour = useMemo(
    () => (activeTourId === null ? null : (getEraTourDefinition(activeTourId) ?? null)),
    [activeTourId],
  );

  const openTour = (tourId: string): void => {
    setActiveTourId(tourId);
    props.onTourOpenChange?.(tourId);
  };

  const closeTour = (): void => {
    setActiveTourId(null);
    props.onTourOpenChange?.(null);
    setEraTourRevision((rev) => rev + 1);
  };

  const launchWithRecord = (
    entry: PlayLibraryEntry,
    target: PlayLibraryLaunchTarget,
    opponent: Opponent,
  ): void => {
    if (target.kind === 'unavailable') return;
    if (target.replaySeed === true && target.seed !== undefined) {
      props.onLaunch(target, opponent);
      return;
    }
    const previousSeed = lastMatchup?.seed;
    const freshSeed =
      target.seed !== undefined && target.seed !== previousSeed
        ? target.seed
        : isSeededLaunchTarget(target)
          ? createFreshSeed(target.kind, previousSeed)
          : undefined;
    const nextTarget = withLaunchSeed(target, freshSeed);
    const nextRecord: PlayLibraryLastMatchup = {
      entryId: entry.id,
      title: entry.title,
      summary: summarizeMatchupLaunch(entry, nextTarget, opponent),
      mode: entry.mode,
      opponent,
      target: nextTarget,
      ...(freshSeed === undefined ? {} : { seed: freshSeed }),
      updatedAt: Date.now(),
    };
    saveLastMatchup(nextRecord);
    setStoredLastMatchup(nextRecord);
    setDismissedPropLastMatchup(null);
    props.onLaunch(nextTarget, opponent);
  };

  const matchingDraftResume = useMemo((): PlayLibraryResume | null => {
    if (lastMatchup === null || lastMatchup.target.kind !== 'draft') return null;
    const found = resumes.find((item) => item.resume.target.kind === 'draft-session');
    if (found !== undefined) return found.resume;
    const activeDraft =
      props.snapshot?.draftSession !== undefined ? props.snapshot.draftSession : readDraftSession();
    if (activeDraft === null || activeDraft.packIds.length === 0 || clearedResumeKeys.has('draft-session')) {
      return null;
    }
    const sourceStem = lastMatchup.target.sourceStem;
    const completed = isDraftSessionComplete(activeDraft);
    const totalPicks = draftTotalPicks(activeDraft);
    return {
      label: completed ? 'Open draft deck' : 'Resume saved draft',
      detail: draftResumeNote(activeDraft.picks.length, totalPicks),
      ...(completed ? { eyebrow: 'Draft Deck', actionLabel: 'Open Draft Deck', completed: true } : {}),
      target: { kind: 'draft-session', sourceStem },
    };
  }, [lastMatchup, resumes, props.snapshot?.draftSession, clearedResumeKeys]);

  const handlePlayAgain = (): void => {
    if (lastMatchup === null) return;
    if (
      lastMatchup.target.kind === 'draft' &&
      matchingDraftResume !== null &&
      matchingDraftResume.completed === true &&
      props.onResume !== undefined
    ) {
      props.onResume(matchingDraftResume);
      return;
    }
    const freshSeed = createFreshSeed(lastMatchup.target.kind, lastMatchup.seed);
    const nextTarget = withLaunchSeed(lastMatchup.target, freshSeed);
    const nextRecord: PlayLibraryLastMatchup = {
      ...lastMatchup,
      target: nextTarget,
      seed: freshSeed,
      updatedAt: Date.now(),
    };
    saveLastMatchup(nextRecord);
    setStoredLastMatchup(nextRecord);
    setDismissedPropLastMatchup(null);
    props.onLaunch(nextTarget, lastMatchup.opponent);
  };

  const handleNewDraftFromLastMatchup = (): void => {
    if (lastMatchup === null || lastMatchup.target.kind !== 'draft') return;
    const freshSeed = createFreshSeed(lastMatchup.target.kind, lastMatchup.seed);
    const nextTarget = withLaunchSeed(lastMatchup.target, freshSeed);
    const nextRecord: PlayLibraryLastMatchup = {
      ...lastMatchup,
      target: nextTarget,
      seed: freshSeed,
      updatedAt: Date.now(),
    };
    saveLastMatchup(nextRecord);
    setStoredLastMatchup(nextRecord);
    setDismissedPropLastMatchup(null);
    props.onLaunch({ ...nextTarget, newDraft: true } as PlayLibraryLaunchTarget, lastMatchup.opponent);
  };

  const handleReplayIdenticalDeal = (): void => {
    if (lastMatchup === null || lastMatchup.seed === undefined) return;
    props.onLaunch(withLaunchSeed(lastMatchup.target, lastMatchup.seed, true), lastMatchup.opponent);
  };

  const handleClearLastMatchup = (): void => {
    clearLastMatchup();
    setStoredLastMatchup(null);
    if (props.lastMatchup !== undefined && props.lastMatchup !== null) {
      setDismissedPropLastMatchup(props.lastMatchup);
    }
    props.onClearLastMatchup?.();
  };

  const markArtFailed = (src: string): void => {
    setFailedArtUrls((prev) => {
      if (prev.has(src)) return prev;
      const next = new Set(prev);
      next.add(src);
      return next;
    });
  };

  const entryArtSrc = (entry: PlayLibraryEntry): string | null => {
    const resolver = isClassicLimitedEventEntry(entry)
      ? classicLimitedArtFor
      : entry.launch.kind === 'historical-match'
        ? historicalArtFor
        : detailArtFor;
    const resolved = resolveEntryArtSrc(
      entry,
      props.snapshot,
      cardsByName,
      resolver,
      props.artFor !== undefined,
    );
    if (resolved === null || failedArtUrls.has(resolved)) return null;
    return resolved;
  };

  const toggleSwap = (entryId: string): void => {
    setSwappedIds((prev) => {
      const next = new Set(prev);
      if (next.has(entryId)) next.delete(entryId);
      else next.add(entryId);
      return next;
    });
  };

  const toggleLearnComplete = (entryId: string): void => {
    setCompletedLearnIds(toggleLearnToPlayLevelCompleted(entryId));
  };

  const openEntry = (entry: PlayLibraryEntry): void => {
    if (scrollRef.current !== null) {
      savedScrollTop.current = scrollRef.current.scrollTop;
    }
    setSelectedId(entry.id);
  };

  const closeEntry = (): void => {
    setSelectedId(null);
    const top = savedScrollTop.current;
    const restore = (): void => {
      if (scrollRef.current !== null) scrollRef.current.scrollTop = top;
    };
    restore();
    const raf = (globalThis as { readonly requestAnimationFrame?: (cb: () => void) => number })
      .requestAnimationFrame;
    if (typeof raf === 'function') {
      raf(restore);
    }
  };

  const toggleSavesCollapsed = (): void => {
    setSavesCollapsed((prev) => {
      const next = !prev;
      writeStored(PLAY_LIBRARY_SAVES_COLLAPSED_KEY, next ? '1' : '0');
      return next;
    });
  };

  const selectCategory = (next: EditorialCategory): void => {
    setCategory(next);
    if (next !== 'Classics') {
      if (filters.era !== 'All') setFilters((prev) => ({ ...prev, era: 'All' }));
      setClassicFormat('All Classics');
      setClassicGroupBy('By Era');
    }
    if (next !== 'Constructed' && next !== 'Classics' && next !== 'Set Theme Decks') {
      setExplorer(DEFAULT_CONSTRUCTED_EXPLORER_FILTERS);
    } else if (next === 'Set Theme Decks') {
      setExplorer((prev) => ({ ...prev, format: 'Set Theme Decks' }));
    } else if (next === 'Classics' && explorer.format === 'Set Theme Decks') {
      setExplorer((prev) => ({ ...prev, format: 'All Constructed' }));
    } else if (next === 'Constructed' && category !== 'Constructed') {
      setExplorer((prev) => ({ ...prev, format: 'All Constructed' }));
    }
    if (scrollRef.current !== null) {
      scrollRef.current.scrollTop = 0;
    }
  };

  const resetAllFilters = (): void => {
    setCategory('All');
    setExplorer(DEFAULT_CONSTRUCTED_EXPLORER_FILTERS);
    setClassicFormat('All Classics');
    setClassicGroupBy('By Era');
    setFilters((prev) => ({
      ...DEFAULT_PLAY_LIBRARY_FILTERS,
      showTracked: prev.showTracked,
    }));
  };

  const handleExplorerFormatChange = (nextFormat: ConstructedFormatFilter): void => {
    if (nextFormat === 'Set Theme Decks') {
      if (category === 'Classics') setCategory('Constructed');
      setExplorer((prev) => ({ ...prev, format: 'Set Theme Decks' }));
      return;
    }
    if (nextFormat === 'All Constructed') {
      if (category === 'Set Theme Decks' || category === 'Classics') setCategory('Constructed');
      setExplorer((prev) => ({ ...prev, format: 'All Constructed' }));
      return;
    }
    if (category === 'Set Theme Decks') setCategory('Constructed');
    setExplorer((prev) => ({ ...prev, format: nextFormat }));
  };

  const activeSummaryTotal = filters.showTracked ? catalog.length : playableCount;
  const activeSummaryUnit = filters.showTracked ? 'entries' : 'playable';

  return h(
    'div',
    { className: 'mtg-lib-route' },
    h(
      'div',
      {
        ref: (node: unknown) => {
          scrollRef.current = node as { scrollTop: number } | null;
        },
        className: 'mtg-lib-scroll',
      },
      h(
        'div',
        { className: 'mtg-lib-content' },
        h(
          'header',
          { className: 'mtg-lib-head' },
          h(
            'div',
            { className: 'mtg-lib-head__titles' },
            h('h1', { className: 'mtg-lib-head__title' }, PLAY_LIBRARY_HEADING),
            h(
              'p',
              { className: 'mtg-lib-head__summary', role: 'status' },
              filters.showTracked
                ? `${String(filtered.length)} shown · ${String(playableCount)} playable · ${String(trackedCount)} tracked`
                : `${String(playableCount)} ready to play offline`,
            ),
          ),
          h(
            'div',
            { className: 'mtg-lib-head__actions' },
            h('input', {
              type: 'search',
              className: 'mtg-input mtg-lib-search',
              'aria-label': 'Search Play Library',
              placeholder: 'Search year, set, event, player, or deck…',
              value: filters.query,
              onChange: (event: { target: { value: string } }) =>
                setFilters((prev) => ({ ...prev, query: event.target.value })),
            }),
            h(
              'button',
              {
                type: 'button',
                className: 'mtg-btn mtg-lib-filters-toggle',
                'aria-expanded': filtersOpen,
                'aria-controls': 'mtg-lib-filters-panel',
                ...(secondaryFilterCount > 0 ? { 'data-has-active': 'true' } : {}),
                onClick: () => setFiltersOpen((prev) => !prev),
              },
              secondaryFilterCount > 0
                ? `${PLAY_LIBRARY_FILTERS_TOGGLE} (${String(secondaryFilterCount)})`
                : PLAY_LIBRARY_FILTERS_TOGGLE,
            ),
          ),
        ),
        h(
          'nav',
          { className: 'mtg-lib-categories', role: 'group', 'aria-label': 'Categories' },
          ...EDITORIAL_CATEGORIES.map((item) =>
            h(
              'button',
              {
                key: item.id,
                type: 'button',
                className: 'mtg-lib-category-pill',
                'aria-pressed': category === item.id,
                onClick: () => selectCategory(item.id),
              },
              item.label,
            ),
          ),
        ),
        category === 'Classics'
          ? h(
              'div',
              { className: 'mtg-lib-classics-bars' },
              h(
                'div',
                { className: 'mtg-lib-substrip', role: 'group', 'aria-label': 'Classic formats' },
                ...CLASSIC_LIMITED_FORMAT_FILTERS.map((formatFilter) =>
                  h(
                    'button',
                    {
                      key: formatFilter,
                      type: 'button',
                      className: 'mtg-lib-subpill',
                      'aria-pressed': classicFormat === formatFilter,
                      onClick: () => setClassicFormat(formatFilter),
                    },
                    formatFilter,
                  ),
                ),
              ),
              h(
                'div',
                { className: 'mtg-lib-substrip', role: 'group', 'aria-label': 'Classic eras' },
                ...CONTEXTUAL_CLASSIC_ERAS.map((era) =>
                  h(
                    'button',
                    {
                      key: era,
                      type: 'button',
                      className: 'mtg-lib-subpill',
                      'aria-pressed': filters.era === era,
                      onClick: () => setFilters((prev) => ({ ...prev, era })),
                    },
                    era === 'All' ? 'All eras' : era,
                  ),
                ),
              ),
              h(
                'div',
                { className: 'mtg-lib-substrip', role: 'group', 'aria-label': 'Group classics by' },
                ...CLASSIC_LIMITED_GROUP_MODES.map((groupMode) =>
                  h(
                    'button',
                    {
                      key: groupMode,
                      type: 'button',
                      className: 'mtg-lib-subpill',
                      'aria-pressed': classicGroupBy === groupMode,
                      onClick: () => setClassicGroupBy(groupMode),
                    },
                    groupMode,
                  ),
                ),
              ),
            )
          : null,
        showConstructedExplorer
          ? h(ConstructedExplorerBar, {
              filters: explorer,
              activeFormatLabel:
                category === 'Set Theme Decks' && explorer.format === 'All Constructed'
                  ? 'Set Theme Decks'
                  : explorer.format,
              availableSets: constructedAvailableSets,
              availableYears: constructedAvailableYears,
              matchCount: filtered.length,
              onChangeFormat: handleExplorerFormatChange,
              onChangeIncludeSet: (includeSet) => setExplorer((prev) => ({ ...prev, includeSet })),
              onChangeYear: (year) => setExplorer((prev) => ({ ...prev, year })),
              onChangeSort: (sort) => setExplorer((prev) => ({ ...prev, sort })),
              onReset: () => setExplorer(DEFAULT_CONSTRUCTED_EXPLORER_FILTERS),
            })
          : null,
        category === 'Quick Modes'
          ? h(
              'section',
              { className: 'mtg-lib-quick-emblems-bar', 'aria-label': 'Quick Format Emblem presets' },
              h(QuickEmblemToggles, {
                emblems: quickEmblems,
                onChange: setQuickEmblems,
                compact: true,
              }),
            )
          : null,
        h(
          'section',
          {
            id: 'mtg-lib-filters-panel',
            className: 'mtg-lib-filters',
            'data-open': String(filtersOpen),
            hidden: !filtersOpen,
            'aria-label': 'Library filters',
          },
          h(
            'div',
            { className: 'mtg-lib-filters__head' },
            h('span', { className: 'mtg-lib-filters__title' }, 'Filter Library'),
            h(
              'div',
              { className: 'mtg-lib-filters__head-actions' },
              secondaryFilterCount > 0
                ? h(
                    'button',
                    {
                      type: 'button',
                      className: 'mtg-btn mtg-lib-filters__reset',
                      onClick: () =>
                        setFilters((prev) => ({
                          ...DEFAULT_PLAY_LIBRARY_FILTERS,
                          query: prev.query,
                        })),
                    },
                    'Clear all',
                  )
                : null,
              h(
                'button',
                {
                  type: 'button',
                  className: 'mtg-btn mtg-lib-filters__done',
                  'data-variant': 'primary',
                  onClick: () => setFiltersOpen(false),
                },
                'Done',
              ),
            ),
          ),
          filterRow<PlayLibraryEraFilter>('Era', PLAY_LIBRARY_ERAS, filters.era, (era) =>
            setFilters((prev) => ({ ...prev, era })),
          ),
          filterRow<PlayLibraryStyleFilter>('Play style', PLAY_LIBRARY_STYLES, filters.style, (style) =>
            setFilters((prev) => ({ ...prev, style })),
          ),
          filterRow<PlayLibraryModeFilter>('Supported mode', PLAY_LIBRARY_MODES, filters.mode, (mode) =>
            setFilters((prev) => ({ ...prev, mode })),
          ),
          h(
            'div',
            { className: 'mtg-lib-filter-row mtg-lib-filter-row--tracked' },
            h('span', { className: 'mtg-lib-filter-row__label' }, 'Catalog'),
            h(
              'button',
              {
                type: 'button',
                className: 'mtg-btn mtg-lib-tracked-toggle',
                'aria-pressed': filters.showTracked,
                ...(filters.showTracked ? { 'data-variant': 'primary' } : {}),
                onClick: () => setFilters((prev) => ({ ...prev, showTracked: !prev.showTracked })),
              },
              PLAY_LIBRARY_TRACKED_TOGGLE,
            ),
            trackedCount > 0
              ? h(
                  'span',
                  { className: 'mtg-lib-filter-row__hint' },
                  `${String(trackedCount)} tracked or unbundled`,
                )
              : null,
          ),
        ),
        hasContinueItems
          ? h(
              'section',
              { className: 'mtg-lib-quickband', 'aria-label': PLAY_LIBRARY_QUICK_BAND },
              h(
                'div',
                { className: 'mtg-lib-quickband__head' },
                h(
                  'h2',
                  { className: 'mtg-lib-quickband__title' },
                  resumes.length > 0
                    ? `Unfinished Saves (${String(resumes.length)})`
                    : PLAY_LIBRARY_QUICK_BAND,
                ),
                resumes.length === 0
                  ? null
                  : h(
                      'div',
                      { className: 'mtg-lib-quickband__head-actions' },
                      savesCollapsed
                        ? h(
                            'button',
                            {
                              type: 'button',
                              className: 'mtg-btn',
                              'data-variant': 'primary',
                              disabled: props.onResume === undefined,
                              onClick: () => {
                                const latest = resumes[0];
                                if (latest !== undefined) props.onResume?.(latest.resume);
                              },
                            },
                            'Resume latest',
                          )
                        : null,
                      h(
                        'button',
                        {
                          type: 'button',
                          className: 'mtg-btn mtg-lib-quickband__toggle',
                          'aria-expanded': !savesCollapsed,
                          onClick: toggleSavesCollapsed,
                        },
                        savesCollapsed ? `Show (${String(resumes.length)})` : 'Hide',
                      ),
                    ),
              ),
              (resumes.length > 0 && !savesCollapsed) || lastMatchup !== null || activeQuickTours.length > 0
                ? h(
                    'div',
                    { className: 'mtg-lib-quickband__grid' },
                    ...(savesCollapsed
                      ? []
                      : resumes.map((item) => {
                          const key = resumeKey(item.resume);
                          const isConfirming = confirmClearKey === key;
                          return h(
                            'div',
                            { key, className: 'mtg-lib-quickcard mtg-lib-quickcard--resume' },
                            h(
                              'div',
                              { className: 'mtg-lib-quickcard__text' },
                              h(
                                'span',
                                { className: 'mtg-lib-quickcard__eyebrow' },
                                item.resume.eyebrow ?? 'Unfinished Save',
                              ),
                              h('strong', { className: 'mtg-lib-quickcard__title' }, item.title),
                              h(
                                'span',
                                { className: 'mtg-lib-quickcard__detail' },
                                item.resume.detail === undefined
                                  ? item.resume.label
                                  : `${item.resume.label} · ${item.resume.detail}`,
                              ),
                            ),
                            h(
                              'div',
                              { className: 'mtg-lib-quickcard__actions' },
                              h(
                                'button',
                                {
                                  type: 'button',
                                  className: 'mtg-btn',
                                  'data-variant': 'primary',
                                  disabled: props.onResume === undefined,
                                  onClick: () => props.onResume?.(item.resume),
                                },
                                item.resume.actionLabel ?? 'Resume',
                              ),
                              h(
                                'button',
                                {
                                  type: 'button',
                                  className: 'mtg-btn mtg-lib-quickcard__clear',
                                  title: `Clear ${item.title}`,
                                  'data-confirming': String(isConfirming),
                                  onBlur: () => {
                                    if (isConfirming) setConfirmClearKey(null);
                                  },
                                  onClick: () => {
                                    if (!isConfirming) {
                                      setConfirmClearKey(key);
                                      return;
                                    }
                                    clearSavedResume(item.resume);
                                    setClearedResumeKeys((prev) => new Set([...prev, key]));
                                    setConfirmClearKey(null);
                                  },
                                },
                                isConfirming ? 'Confirm clear?' : 'Clear',
                              ),
                            ),
                          );
                        })),
                    ...activeQuickTours.map(({ tour, state, cohort }) =>
                      h(
                        'div',
                        { key: tour.id, className: 'mtg-lib-quickcard mtg-lib-quickcard--tour' },
                        h(
                          'div',
                          { className: 'mtg-lib-quickcard__text' },
                          h('span', { className: 'mtg-lib-quickcard__eyebrow' }, 'Era Tour'),
                          h('strong', { className: 'mtg-lib-quickcard__title' }, tour.title),
                          h(
                            'span',
                            { className: 'mtg-lib-quickcard__detail' },
                            `${eraTourStatusLine(state, cohort, tour)} · ${eraTourRecordSummary(state).label}`,
                          ),
                        ),
                        h(
                          'div',
                          { className: 'mtg-lib-quickcard__actions' },
                          h(
                            'button',
                            {
                              type: 'button',
                              className: 'mtg-btn',
                              'data-variant': 'primary',
                              onClick: () => openTour(tour.id),
                            },
                            state.completed ? 'View Tour' : 'Continue Tour',
                          ),
                        ),
                      ),
                    ),
                    lastMatchup === null
                      ? null
                      : h(
                          'div',
                          { className: 'mtg-lib-quickcard mtg-lib-quickcard--again' },
                          h(
                            'div',
                            { className: 'mtg-lib-quickcard__text' },
                            h('span', { className: 'mtg-lib-quickcard__eyebrow' }, 'Last Matchup'),
                            h('strong', { className: 'mtg-lib-quickcard__title' }, lastMatchup.title),
                            h('span', { className: 'mtg-lib-quickcard__detail' }, lastMatchup.summary),
                          ),
                          h(
                            'div',
                            { className: 'mtg-lib-quickcard__actions' },
                            h(
                              'button',
                              {
                                type: 'button',
                                className: 'mtg-btn',
                                'data-variant': 'primary',
                                onClick: handlePlayAgain,
                              },
                              matchingDraftResume?.completed === true && props.onResume !== undefined
                                ? 'Open Draft Deck'
                                : 'Play Again',
                            ),
                            matchingDraftResume !== null && lastMatchup.target.kind === 'draft'
                              ? h(
                                  'button',
                                  {
                                    type: 'button',
                                    className: 'mtg-btn',
                                    onClick: handleNewDraftFromLastMatchup,
                                  },
                                  'New Draft',
                                )
                              : null,
                            lastMatchup.seed === undefined || matchingDraftResume?.completed === true
                              ? null
                              : h(
                                  'button',
                                  {
                                    type: 'button',
                                    className: 'mtg-btn',
                                    onClick: handleReplayIdenticalDeal,
                                  },
                                  'Replay identical deal',
                                ),
                            h(
                              'button',
                              {
                                type: 'button',
                                className: 'mtg-btn mtg-lib-quickcard__clear',
                                title: `Clear ${lastMatchup.title}`,
                                onClick: handleClearLastMatchup,
                              },
                              'Clear',
                            ),
                          ),
                        ),
                  )
                : null,
            )
          : null,
        hasActiveFilter
          ? h(
              'div',
              { className: 'mtg-lib-active-filters', role: 'region', 'aria-label': 'Active filters' },
              h(
                'span',
                { className: 'mtg-lib-active-filters__count', role: 'status' },
                `Showing ${String(filtered.length)} of ${String(activeSummaryTotal)} ${activeSummaryUnit}`,
              ),
              h(
                'div',
                { className: 'mtg-lib-active-filters__chips' },
                category !== 'All'
                  ? h(
                      'button',
                      {
                        type: 'button',
                        className: 'mtg-chip mtg-lib-active-chip',
                        'aria-label': `Remove Category filter: ${categoryLabel(category)}`,
                        onClick: () => selectCategory('All'),
                      },
                      `${categoryLabel(category)} ×`,
                    )
                  : null,
                category === 'Classics' && classicFormat !== 'All Classics'
                  ? h(
                      'button',
                      {
                        type: 'button',
                        className: 'mtg-chip mtg-lib-active-chip',
                        'aria-label': `Remove Classic format filter: ${classicFormat}`,
                        onClick: () => setClassicFormat('All Classics'),
                      },
                      `Format: ${classicFormat} ×`,
                    )
                  : null,
                filters.era !== 'All'
                  ? h(
                      'button',
                      {
                        type: 'button',
                        className: 'mtg-chip mtg-lib-active-chip',
                        'aria-label': `Remove Era filter: ${filters.era}`,
                        onClick: () => setFilters((prev) => ({ ...prev, era: 'All' })),
                      },
                      `Era: ${filters.era} ×`,
                    )
                  : null,
                filters.style !== 'All'
                  ? h(
                      'button',
                      {
                        type: 'button',
                        className: 'mtg-chip mtg-lib-active-chip',
                        'aria-label': `Remove Play style filter: ${filters.style}`,
                        onClick: () => setFilters((prev) => ({ ...prev, style: 'All' })),
                      },
                      `Style: ${filters.style} ×`,
                    )
                  : null,
                filters.mode !== 'All'
                  ? h(
                      'button',
                      {
                        type: 'button',
                        className: 'mtg-chip mtg-lib-active-chip',
                        'aria-label': `Remove Mode filter: ${filters.mode}`,
                        onClick: () => setFilters((prev) => ({ ...prev, mode: 'All' })),
                      },
                      `Mode: ${filters.mode} ×`,
                    )
                  : null,
                filters.query.trim().length > 0
                  ? h(
                      'button',
                      {
                        type: 'button',
                        className: 'mtg-chip mtg-lib-active-chip',
                        'aria-label': `Remove Search filter: ${filters.query.trim()}`,
                        onClick: () => setFilters((prev) => ({ ...prev, query: '' })),
                      },
                      `"${filters.query.trim()}" ×`,
                    )
                  : null,
                showConstructedExplorer && explorer.format !== 'All Constructed'
                  ? h(
                      'button',
                      {
                        type: 'button',
                        className: 'mtg-chip mtg-lib-active-chip',
                        'aria-label': `Remove Constructed format filter: ${explorer.format}`,
                        onClick: () => setExplorer((prev) => ({ ...prev, format: 'All Constructed' })),
                      },
                      `Format: ${explorer.format} ×`,
                    )
                  : null,
                showConstructedExplorer && explorer.includeSet !== null
                  ? h(
                      'button',
                      {
                        type: 'button',
                        className: 'mtg-chip mtg-lib-active-chip',
                        'aria-label': `Remove Includes set filter: ${explorer.includeSet}`,
                        onClick: () => setExplorer((prev) => ({ ...prev, includeSet: null })),
                      },
                      `Set: ${explorer.includeSet} ×`,
                    )
                  : null,
                showConstructedExplorer && explorer.year !== null
                  ? h(
                      'button',
                      {
                        type: 'button',
                        className: 'mtg-chip mtg-lib-active-chip',
                        'aria-label': `Remove Year filter: ${String(explorer.year)}`,
                        onClick: () => setExplorer((prev) => ({ ...prev, year: null })),
                      },
                      `Year: ${String(explorer.year)} ×`,
                    )
                  : null,
                h(
                  'button',
                  {
                    type: 'button',
                    className: 'mtg-btn mtg-lib-active-filters__reset',
                    onClick: resetAllFilters,
                  },
                  'Reset filters',
                ),
              ),
            )
          : null,
        filtered.length === 0
          ? h(
              'div',
              { className: 'mtg-empty mtg-lib-empty' },
              h('span', { className: 'mtg-empty__title' }, 'No matching entries'),
              h(
                'span',
                { className: 'mtg-empty__body' },
                filters.showTracked
                  ? 'Try clearing a filter pill or search query.'
                  : 'No playable entries on this device match those filters. Try clearing filters or showing tracked items.',
              ),
              h(
                'div',
                { className: 'mtg-lib-empty__actions' },
                hasActiveFilter
                  ? h(
                      'button',
                      {
                        type: 'button',
                        className: 'mtg-btn',
                        onClick: resetAllFilters,
                      },
                      'Reset filters',
                    )
                  : null,
                !filters.showTracked && trackedCount > 0
                  ? h(
                      'button',
                      {
                        type: 'button',
                        className: 'mtg-btn',
                        'data-variant': 'primary',
                        onClick: () => setFilters((prev) => ({ ...prev, showTracked: true })),
                      },
                      PLAY_LIBRARY_TRACKED_TOGGLE,
                    )
                  : null,
              ),
            )
          : isEditorialHome
            ? h(
                'div',
                { className: 'mtg-lib-shelves mtg-lib-shelves--editorial' },
                editorialShelves.classics.items.length > 0 || spotlightTourReady
                  ? h(
                      'section',
                      {
                        className: 'mtg-lib-shelf mtg-lib-shelf--editorial',
                        'aria-label': PLAY_LIBRARY_CLASSIC_SHELF,
                      },
                      h(
                        'div',
                        { className: 'mtg-lib-shelf__head' },
                        h(
                          'div',
                          { className: 'mtg-lib-shelf__titles' },
                          h('h2', { className: 'mtg-lib-shelf__title' }, PLAY_LIBRARY_CLASSIC_SHELF),
                          h(
                            'span',
                            { className: 'mtg-lib-shelf__caption' },
                            'Iconic Pro Tour & Grand Prix matchups',
                          ),
                        ),
                        editorialShelves.classics.total > 0
                          ? h(
                              'button',
                              {
                                type: 'button',
                                className: 'mtg-btn mtg-lib-shelf__more',
                                onClick: () => selectCategory('Classics'),
                              },
                              `Browse all classics (${String(editorialShelves.classics.total)})`,
                            )
                          : null,
                      ),
                      spotlightTourReady && spotlightTour !== null
                        ? h(
                            'div',
                            {
                              className: 'mtg-lib-era-spotlight',
                              role: 'region',
                              'aria-label': spotlightTour.eraGroupHeading,
                            },
                            renderEraTourBanner({
                              tour: spotlightTour,
                              state: spotlightTourState,
                              cohort: spotlightTourCohort,
                              onOpenTour: openTour,
                            }),
                          )
                        : null,
                      editorialShelves.classics.items.length > 0
                        ? h(
                            'div',
                            {
                              className: 'mtg-lib-rail mtg-lib-rail--featured',
                              'data-count': String(editorialShelves.classics.items.length),
                            },
                            ...editorialShelves.classics.items.map((entry) =>
                              featuredMatchupCard(
                                entry,
                                swappedIds.has(entry.id),
                                entryArtSrc(entry),
                                markArtFailed,
                                toggleSwap,
                                launchWithRecord,
                                openEntry,
                                props.onExploreCards,
                              ),
                            ),
                          )
                        : null,
                    )
                  : null,
                editorialShelves.limited.items.length > 0
                  ? h(
                      'section',
                      {
                        className: 'mtg-lib-shelf mtg-lib-shelf--editorial',
                        'aria-label': 'Draft & Sealed',
                      },
                      h(
                        'div',
                        { className: 'mtg-lib-shelf__head' },
                        h(
                          'div',
                          { className: 'mtg-lib-shelf__titles' },
                          h('h2', { className: 'mtg-lib-shelf__title' }, 'Draft & Sealed'),
                          h(
                            'span',
                            { className: 'mtg-lib-shelf__caption' },
                            'Booster draft tables & 6-pack sealed pools',
                          ),
                        ),
                        editorialShelves.limited.total > editorialShelves.limited.items.length
                          ? h(
                              'button',
                              {
                                type: 'button',
                                className: 'mtg-btn mtg-lib-shelf__more',
                                onClick: () => selectCategory('Limited'),
                              },
                              `See all Limited (${String(editorialShelves.limited.total)})`,
                            )
                          : null,
                      ),
                      h(
                        'div',
                        {
                          className: 'mtg-lib-rail',
                          'data-count': String(editorialShelves.limited.items.length),
                        },
                        ...editorialShelves.limited.items.map((entry) =>
                          libraryCard(
                            entry,
                            entryArtSrc(entry),
                            markArtFailed,
                            openEntry,
                            props.onExploreCards,
                          ),
                        ),
                      ),
                    )
                  : null,
                editorialShelves.commander.items.length > 0
                  ? h(
                      'section',
                      {
                        className: 'mtg-lib-shelf mtg-lib-shelf--editorial',
                        'aria-label': 'Commander',
                      },
                      h(
                        'div',
                        { className: 'mtg-lib-shelf__head' },
                        h(
                          'div',
                          { className: 'mtg-lib-shelf__titles' },
                          h('h2', { className: 'mtg-lib-shelf__title' }, 'Commander'),
                          h(
                            'span',
                            { className: 'mtg-lib-shelf__caption' },
                            '100-card 1v1 precons & custom tables',
                          ),
                        ),
                        editorialShelves.commander.total > editorialShelves.commander.items.length
                          ? h(
                              'button',
                              {
                                type: 'button',
                                className: 'mtg-btn mtg-lib-shelf__more',
                                onClick: () => selectCategory('Commander'),
                              },
                              `See all Commander (${String(editorialShelves.commander.total)})`,
                            )
                          : null,
                      ),
                      h(
                        'div',
                        {
                          className: 'mtg-lib-rail',
                          'data-count': String(editorialShelves.commander.items.length),
                        },
                        ...editorialShelves.commander.items.map((entry) =>
                          libraryCard(entry, entryArtSrc(entry), markArtFailed, openEntry),
                        ),
                      ),
                    )
                  : null,
                editorialShelves.learn.items.length > 0
                  ? h(
                      'section',
                      {
                        className: 'mtg-lib-shelf mtg-lib-shelf--editorial',
                        'aria-label': LEARN_TO_PLAY_SHELF_LABEL,
                      },
                      h(
                        'div',
                        { className: 'mtg-lib-shelf__head' },
                        h(
                          'div',
                          { className: 'mtg-lib-shelf__titles' },
                          h('h2', { className: 'mtg-lib-shelf__title' }, LEARN_TO_PLAY_SHELF_LABEL),
                          h(
                            'span',
                            { className: 'mtg-lib-shelf__count' },
                            `${String(editorialShelves.learn.completedCount)}/${String(editorialShelves.learn.total)} completed`,
                          ),
                        ),
                        editorialShelves.learn.total > editorialShelves.learn.items.length
                          ? h(
                              'button',
                              {
                                type: 'button',
                                className: 'mtg-btn mtg-lib-shelf__more',
                                onClick: () => selectCategory('Learn to Play'),
                              },
                              `See all ${String(editorialShelves.learn.total)} levels`,
                            )
                          : null,
                      ),
                      h(
                        'div',
                        {
                          className: 'mtg-lib-rail mtg-lib-rail--featured',
                          'data-count': String(editorialShelves.learn.items.length),
                        },
                        ...editorialShelves.learn.items.map((entry) =>
                          renderLearnToPlayCard({
                            entry,
                            swapped: swappedIds.has(entry.id),
                            completed: completedLearnIds.has(entry.id),
                            artSrc: entryArtSrc(entry),
                            colorAttrs: entryColorAttributes(entry.colors),
                            onArtError: markArtFailed,
                            onSwap: toggleSwap,
                            onToggleComplete: toggleLearnComplete,
                            onLaunch: launchWithRecord,
                            onOpen: openEntry,
                          }),
                        ),
                      ),
                    )
                  : null,
                editorialShelves.quick.items.length > 0
                  ? h(
                      'section',
                      {
                        className: 'mtg-lib-shelf mtg-lib-shelf--editorial',
                        'aria-label': 'Quick Modes',
                      },
                      h(
                        'div',
                        { className: 'mtg-lib-shelf__head' },
                        h(
                          'div',
                          { className: 'mtg-lib-shelf__titles' },
                          h('h2', { className: 'mtg-lib-shelf__title' }, 'Quick Modes'),
                          h(
                            'span',
                            { className: 'mtg-lib-shelf__caption' },
                            'Momir, Battle Box, Pack Wars & Chaos Draft',
                          ),
                        ),
                        editorialShelves.quick.total > editorialShelves.quick.items.length
                          ? h(
                              'button',
                              {
                                type: 'button',
                                className: 'mtg-btn mtg-lib-shelf__more',
                                onClick: () => selectCategory('Quick Modes'),
                              },
                              `See all (${String(editorialShelves.quick.total)})`,
                            )
                          : null,
                      ),
                      h(
                        'div',
                        {
                          className: 'mtg-lib-rail',
                          'data-count': String(editorialShelves.quick.items.length),
                        },
                        ...editorialShelves.quick.items.map((entry) =>
                          libraryCard(
                            entry,
                            entryArtSrc(entry),
                            markArtFailed,
                            openEntry,
                            props.onExploreCards,
                          ),
                        ),
                      ),
                    )
                  : null,
                editorialShelves.setThemes.items.length > 0
                  ? h(
                      'section',
                      {
                        className: 'mtg-lib-shelf mtg-lib-shelf--editorial',
                        'aria-label': 'Set Theme Decks',
                      },
                      h(
                        'div',
                        { className: 'mtg-lib-shelf__head' },
                        h(
                          'div',
                          { className: 'mtg-lib-shelf__titles' },
                          h('h2', { className: 'mtg-lib-shelf__title' }, 'Set Theme Decks'),
                          h(
                            'span',
                            { className: 'mtg-lib-shelf__caption' },
                            'Curated 60-card archetype pairings by set',
                          ),
                        ),
                        editorialShelves.setThemes.total > editorialShelves.setThemes.items.length
                          ? h(
                              'button',
                              {
                                type: 'button',
                                className: 'mtg-btn mtg-lib-shelf__more',
                                onClick: () => selectCategory('Set Theme Decks'),
                              },
                              `See all (${String(editorialShelves.setThemes.total)})`,
                            )
                          : null,
                      ),
                      h(
                        'div',
                        {
                          className: 'mtg-lib-rail',
                          'data-count': String(editorialShelves.setThemes.items.length),
                        },
                        ...editorialShelves.setThemes.items.map((entry) =>
                          libraryCard(entry, entryArtSrc(entry), markArtFailed, openEntry),
                        ),
                      ),
                    )
                  : null,
              )
            : category === 'Constructed' || (showConstructedExplorer && explorer.sort !== 'popular')
              ? h(
                  'div',
                  { className: 'mtg-lib-shelves' },
                  h(
                    'section',
                    {
                      className: 'mtg-lib-shelf',
                      'aria-label': 'Constructed Explorer results',
                    },
                    h(
                      'div',
                      { className: 'mtg-lib-shelf__head' },
                      h(
                        'div',
                        { className: 'mtg-lib-shelf__titles' },
                        h('h2', { className: 'mtg-lib-shelf__title' }, 'Constructed Explorer'),
                        h('span', { className: 'mtg-lib-shelf__count' }, String(filtered.length)),
                      ),
                    ),
                    h(
                      'div',
                      { className: 'mtg-lib-grid mtg-lib-grid--classic' },
                      ...filtered.map((entry) =>
                        entry.featuredClassic
                          ? featuredMatchupCard(
                              entry,
                              swappedIds.has(entry.id),
                              entryArtSrc(entry),
                              markArtFailed,
                              toggleSwap,
                              launchWithRecord,
                              openEntry,
                              props.onExploreCards,
                              props.snapshot,
                            )
                          : libraryCard(
                              entry,
                              entryArtSrc(entry),
                              markArtFailed,
                              openEntry,
                              props.onExploreCards,
                            ),
                      ),
                    ),
                  ),
                )
              : h(
                  'div',
                  { className: 'mtg-lib-shelves' },
                  learnToPlayEntries.length > 0
                    ? h(
                        'section',
                        {
                          className: 'mtg-lib-shelf',
                          'aria-label': LEARN_TO_PLAY_SHELF_LABEL,
                        },
                        h(
                          'div',
                          { className: 'mtg-lib-shelf__head' },
                          h(
                            'div',
                            { className: 'mtg-lib-shelf__titles' },
                            h('h2', { className: 'mtg-lib-shelf__title' }, LEARN_TO_PLAY_SHELF_LABEL),
                            h(
                              'span',
                              { className: 'mtg-lib-shelf__caption' },
                              `${String(learnToPlayEntries.length)} progressive 40-card levels · Learning read pace`,
                            ),
                          ),
                          h(
                            'span',
                            { className: 'mtg-lib-shelf__count' },
                            `${String(learnToPlayEntries.filter((entry) => completedLearnIds.has(entry.id)).length)}/${String(learnToPlayEntries.length)} completed`,
                          ),
                        ),
                        h(
                          'div',
                          { className: 'mtg-lib-grid mtg-lib-grid--classic' },
                          ...learnToPlayEntries.map((entry) =>
                            renderLearnToPlayCard({
                              entry,
                              swapped: swappedIds.has(entry.id),
                              completed: completedLearnIds.has(entry.id),
                              artSrc: entryArtSrc(entry),
                              colorAttrs: entryColorAttributes(entry.colors),
                              onArtError: markArtFailed,
                              onSwap: toggleSwap,
                              onToggleComplete: toggleLearnComplete,
                              onLaunch: launchWithRecord,
                              onOpen: openEntry,
                            }),
                          ),
                        ),
                      )
                    : null,
                  classics.length > 0
                    ? h(
                        'section',
                        {
                          className: 'mtg-lib-shelf',
                          'aria-label': PLAY_LIBRARY_CLASSIC_SHELF,
                        },
                        h(
                          'div',
                          { className: 'mtg-lib-shelf__head' },
                          h(
                            'div',
                            { className: 'mtg-lib-shelf__titles' },
                            h('h2', { className: 'mtg-lib-shelf__title' }, PLAY_LIBRARY_CLASSIC_SHELF),
                            h(
                              'span',
                              { className: 'mtg-lib-shelf__count', 'aria-label': 'Play a Classic count' },
                              String(classics.length),
                            ),
                          ),
                        ),
                        h(
                          'div',
                          { className: 'mtg-lib-era-groups' },
                          ...classicEraGroups.map((group) => {
                            const eraTour = eraTourForClassicGroup(group.heading);
                            const eraTourReady =
                              eraTour !== undefined &&
                              isEraTourPlayable(eraTour, props.snapshot?.compiledHistoricalDecks);
                            const eraTourState = eraTourReady ? readEraTourState(eraTour.id) : null;
                            const eraTourCohort = eraTourReady
                              ? historicalCohortById(
                                  props.snapshot?.compiledHistoricalDecks,
                                  eraTour.cohortId,
                                )
                              : undefined;
                            return h(
                              'div',
                              {
                                key: group.heading,
                                className: 'mtg-lib-era-group',
                                role: 'region',
                                'aria-label': group.heading,
                              },
                              h(
                                'div',
                                { className: 'mtg-lib-era-group__head' },
                                h('h3', { className: 'mtg-lib-era-group__title' }, group.heading),
                                h('span', { className: 'mtg-lib-shelf__count' }, String(group.items.length)),
                              ),
                              eraTourReady
                                ? renderEraTourBanner({
                                    tour: eraTour,
                                    state: eraTourState,
                                    cohort: eraTourCohort,
                                    onOpenTour: openTour,
                                  })
                                : null,
                              h(
                                'div',
                                { className: 'mtg-lib-grid mtg-lib-grid--classic' },
                                ...group.items.map((entry) =>
                                  featuredMatchupCard(
                                    entry,
                                    swappedIds.has(entry.id),
                                    entryArtSrc(entry),
                                    markArtFailed,
                                    toggleSwap,
                                    launchWithRecord,
                                    openEntry,
                                    props.onExploreCards,
                                    props.snapshot,
                                  ),
                                ),
                              ),
                            );
                          }),
                        ),
                      )
                    : null,
                  ...SHELF_ORDER.map((shelf) => {
                    const items = filtered.filter((entry) => entry.shelf === shelf && !entry.featuredClassic);
                    if (items.length === 0) return null;
                    return h(
                      'section',
                      { key: shelf, className: 'mtg-lib-shelf', 'aria-label': SHELF_LABELS[shelf] },
                      h(
                        'div',
                        { className: 'mtg-lib-shelf__head' },
                        h(
                          'div',
                          { className: 'mtg-lib-shelf__titles' },
                          h('h2', { className: 'mtg-lib-shelf__title' }, SHELF_LABELS[shelf]),
                          h('span', { className: 'mtg-lib-shelf__count' }, `${String(items.length)}`),
                        ),
                      ),
                      h(
                        'div',
                        { className: 'mtg-lib-grid' },
                        ...items.map((entry) =>
                          libraryCard(
                            entry,
                            entryArtSrc(entry),
                            markArtFailed,
                            openEntry,
                            props.onExploreCards,
                          ),
                        ),
                      ),
                    );
                  }),
                  category === 'Limited'
                    ? h(CubeBrowser, {
                        onSelectCube: (cubeId: string): void => {
                          const targetEntry = catalog.find((entry) => entry.cubeMeta?.cubeId === cubeId);
                          const launchTarget =
                            targetEntry?.launch.kind === 'cube-draft'
                              ? ({ kind: 'cube-draft', cubeId } as const)
                              : ({ kind: 'native-cube-draft', cubeId } as const);
                          if (targetEntry !== undefined) {
                            launchWithRecord(targetEntry, launchTarget, 'bot');
                          } else {
                            props.onLaunch(launchTarget, 'bot');
                          }
                        },
                        ...(props.onExploreCards === undefined
                          ? {}
                          : { onExploreCards: props.onExploreCards }),
                      })
                    : null,
                ),
      ),
    ),
    activeEraTour === null
      ? null
      : h(EraTourSheet, {
          tour: activeEraTour,
          compiledHistoricalDecks: props.snapshot?.compiledHistoricalDecks,
          cardsByName,
          artFor: detailArtFor,
          onClose: closeTour,
          onLaunchMatch: (target) => props.onLaunch(target, 'bot'),
          onStateChanged: () => setEraTourRevision((rev) => rev + 1),
        }),
    selectedEntry === null
      ? null
      : h(PlayLibraryDetail, {
          entry: selectedEntry,
          heroArtSrc: entryArtSrc(selectedEntry),
          initialSwapped: swappedIds.has(selectedEntry.id),
          ...(selectedEntry.format === 'Quick Modes' && quickEmblems.length > 0
            ? { initialQuickEmblems: quickEmblems }
            : {}),
          cardsByName,
          artFor: detailArtFor,
          lastMatchup,
          onPlayAgain: handlePlayAgain,
          ...(selectedEntry.learnToPlay === undefined
            ? {}
            : {
                learnCompleted: completedLearnIds.has(selectedEntry.id),
                onToggleLearnComplete: () => toggleLearnComplete(selectedEntry.id),
              }),
          ...(props.chaosOptions === undefined ? {} : { chaosOptions: props.chaosOptions }),
          onClose: closeEntry,
          onLaunch: (target, opponent) => launchWithRecord(selectedEntry, target, opponent),
          ...(props.onResume === undefined ? {} : { onResume: props.onResume }),
          ...(props.onExploreCards === undefined ? {} : { onExploreCards: props.onExploreCards }),
        }),
  );
}
