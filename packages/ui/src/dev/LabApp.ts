/**
 * The reference wiring: the default views over two logs and one card list, in
 * one shell.
 *
 * This is what `vite build` builds and what `vite dev` serves. It is also the
 * worked example for the surfaces built on this package — each of them replaces
 * one entry in `views` and inherits everything else.
 *
 * # Two logs, and which tab each one answers for
 *
 * `analysisUrl` is what the Analysis tab reads: measured runs, each carrying a
 * `@mtg/metrics` health block and the fairness verdict over it, written by
 * `npm run analyze`. That tab used to summarize the statistics JSONL below
 * instead, which could say how long games ran but never whether the set was
 * fair, because the bands a gate is judged against are not in that log.
 *
 * `replayUrl` is `@mtg/sim`'s statistics JSONL: one row per game of 17lands
 * columns, per-turn aggregates and nothing per action. `AnalysisRoute` reads it
 * and is where the per-game drill-down belongs (`mtg-2ayr`); it is not the
 * Analysis tab's own input any more.
 *
 * `eventLogUrl` is the decision-level event log (`tools/record-replay.ts`): one
 * record per kernel decision, with the enumerated options, the events and a
 * board snapshot. The Replay tab reads that one, because "what happened in this
 * game" is a question about actions and the statistics log holds none — the
 * per-game view over it printed an em dash for everything it does not carry,
 * and the two views were competing for one tab on the same question with one of
 * them holding a tenth of the record. The per-game walk over the statistics log
 * now sits beside its own log, as the drill-down under the Analysis tab's Games
 * section (`../routes/analysis/game-detail.ts`), and the route that used to
 * hold it is gone: `mtg-2ayr`.
 */
import { createElement, Fragment, useEffect, useMemo, useRef, useState } from 'react';
import type { ReactElement } from 'react';
import type { Card as DslCard } from '@mtg/dsl';
import { parseCard } from '@mtg/dsl';
import type { GameBackend } from '@mtg/engine';
import { App } from '../app/App';
import type { UiView, UiViews } from '../app/App';
import { AnalysisStyles, analysisView } from '../routes/analysis';
import type { AnalysisRunView, AnalysisRunsState } from '../routes/analysis';
import { AnalysisDataError, readAnalysisRun } from '../routes/analysis';
import { renderCopy } from '../copy';
import { readEvidenceSnapshot } from '../routes/analysis/evidence-record';
import type { EvidenceState } from '../routes/analysis/evidence-record';
import {
  canonicalJsonText,
  classifyCalibration,
  classifyRetune,
  sha256Text,
} from '../routes/analysis/calibration-read';
import type {
  CalibrationArtifact,
  CalibrationState,
  RetuneState,
} from '../routes/analysis/calibration-model';
import type { AnalysisLogState } from '../routes/AnalysisRoute';
import { PlayRoute } from '../routes/PlayRoute';
import type { PlaySetState, PreconState } from '../routes/PlayRoute';
import type { PreconSelection } from '../routes/play/PreconGame';
import { readPreconFile } from '../lab/precon-file';
import { CardsRoute } from '../routes/CardsRoute';
import { DesignRoute } from '../routes/design/DesignRoute';
import { DECK_OPEN_PARAM } from '../routes/deck/open';
import type { CardsLibrary, CardsLibrarySet, CardsSource } from '../routes/CardsRoute';
import { useShelfPresence } from '../routes/play/built-decks';
import { DeckRoute } from '../routes/DeckRoute';
import type { DeckState } from '../routes/DeckRoute';
import { DEFAULT_NATIVE_DRAFT_BOT_POLICY } from '@mtg/draft-export';
import { DraftRoute } from '../routes/DraftRoute';
import type { ChaosSetOption, ChaosSetsState, DraftSetState, LoadedChaosSet } from '../routes/DraftRoute';
import {
  CHAOS_DRAFT_MODE,
  SUPREME_DRAFT_MODE,
  encodeChaosPacks,
  encodePickIndices,
  encodePickLog,
  readChaosPacks,
} from '../routes/draft/params';
import { clearDraftSession, isDraftSessionComplete, readDraftSession } from '../routes/draft/draft-session';
import { httpObservedBackend } from '../net/backend-gateway';
import { useGatewayReadiness } from '../net/gateway-readiness';
import { parsePrintedTokenPrintings, type PrintedTokenPrinting } from '@mtg/printed-card';
import { LegacyCubeRoute } from '../routes/legacy-cube/LegacyCubeRoute';
import { CUBE_SET_NAME, CubeCardsRoute } from '../routes/legacy-cube/CubeCardsRoute';
import {
  printedFormatRows,
  usePrintedFormatIndex,
  usePrintedSelection,
} from '../routes/printed/use-printed-format';
import { AGAINST_PARAM } from '../routes/play/availability';
import type { AvailabilityFacts } from '../routes/play/availability';
import { LanForgeStart, lanForgeSection } from '../routes/play/LanForgeStart';
import { PLAY_UNNAMED_SET, PlayLanding } from '../routes/play/PlayLanding';
import { playSourceEngineLabel, SourceChoice } from '../routes/play/SourceChoice';
import { LocalCommander } from '../routes/play/LocalCommander';
import { CommanderTableSchema, commanderTableName, type CommanderTable } from '../lab/commander-table';
import { preconLanPlay } from '../routes/printed/lan-precon';
import { PRECON_DECK_PARAM, PRECON_OPPONENT_PARAM } from '../routes/printed/PrintedPreconRoute';
import type { NativeConstructedLaunch } from '../routes/printed/PrintedPreconRoute';
import {
  NATIVE_CONSTRUCTED_FORMATS,
  nativeConstructedQualified,
  nativeFormatPinned,
  readNativeConstructedInventory,
} from '../lab/native-constructed';
import type { NativeConstructedInventory } from '../lab/native-constructed';
import {
  clearNativeMatch,
  NATIVE_MATCH_PARAM,
  nativeMatchCheckpointKey,
  readNativeMatch,
  saveNativeMatch,
} from '../routes/printed/native-saved-decks';
import { dealDeckMatch, dealNativeConstructedGame } from '../routes/play/deal';
import { useOpponent, type OpponentKind } from '../routes/play/opponent';
import { LiveGame, type LiveGameProps } from '../routes/play/LiveGame';
import type { PlayConfig } from '../routes/play/use-session';
import { newSeed } from '../routes/play/seed';
import { playButton } from '../routes/play/PlayLanding';
import {
  discardCheckpoint,
  localCheckpointKey,
  OLDER_RULES_MESSAGE,
  openCheckpoint,
  START_OVER_LABEL,
} from '../routes/play/local-checkpoint';
import type { LocalCheckpoint } from '../routes/play/local-checkpoint';
import { forgeFormatId, movedPlaySource, playSources, resolvePlaySource } from '../routes/play/sources';
import type { ForgeSource } from '../routes/play/sources';
import { CuratedMomirRoute, useCompiledMomirState } from '../routes/play/CuratedMomirRoute';
import { COMPILED_MOMIR_STEM, compiledMomirName } from '../lab/compiled-momir';
import type { MomirVariant } from '../lab/compiled-momir';
import { BattleBoxRoute, useCompiledBattleBoxState } from '../routes/play/BattleBoxRoute';
import { battleBoxPresetChipName } from '../lab/battle-box';
import {
  jumpstartArtById,
  jumpstartArtByName,
  pickBotJumpstartPacks,
  pickRandomJumpstartPacks,
  resolveJumpstartPack,
} from '../lab/jumpstart';
import {
  HISTORICAL_SOURCE_PREFIX,
  historicalCohortById,
  resolveHistoricalDeckList,
  type CompiledHistoricalDecks,
} from '../lab/historical-decks';
import { useCompiledHistoricalDecks } from '../routes/play/use-historical-decks';
import { PlayLibrary } from '../routes/play/PlayLibrary';
import { eraTourCheckpointKey, recordEraTourMatchResult } from '../routes/play/era-tour';
import {
  LEARN_TO_PLAY_SOURCE_PREFIX,
  learnToPlayArtById,
  learnToPlayArtByName,
  resolveLearnToPlayDeckList,
  resolveLearnToPlayLevel,
  setLearnToPlayLevelCompleted,
} from '../routes/play/learn-to-play';
import { cohortFormatCode, inferLimitedSetStem } from '../routes/play/play-library-catalog';
import {
  CUBE_ART_RESOLVER,
  CUBE_CATALOG,
  PLAYABLE_CUBES,
  cubeById,
  cubeDraftHref,
  cubePackCollation,
  cubePoolStem,
  cubeSourceStem,
} from '../lab/cube-catalog';
import {
  classicLimitedArtById,
  classicLimitedArtByName,
  classicLimitedBackArtById,
  dealLimitedShowcaseMatch,
  isClassicLimitedCohortId,
  resolveClassicLimitedEvent,
} from '../routes/play/classic-limited-events';
import {
  clearDraftSessionSource,
  clearSealedSessionSource,
  readDraftSessionSource,
  readSealedSessionSource,
  type PlayLibraryDeviceSnapshot,
  type PlayLibraryLaunchTarget,
  type PlayLibraryResume,
} from '../routes/play/play-library-model';
import {
  decodeQuickEmblemsParam,
  encodeQuickEmblemsParam,
  QUICK_EMBLEM_PARAM,
} from '../routes/play/quick-emblems';
import { clearSealedSession, readSealedSession } from '../routes/play/sealed-session';
import { preconMatchRules } from '../routes/printed/precon-match';
import { useTableServer } from '../net/invite';
import { staticAssetUrl } from '../net/static-client';
import { DEFAULT_TABLE_BASE } from '../routes/PlayRoute';
import {
  playOpponentProps,
  playPrintedPage,
  playSub,
  printedSelection,
  routeSeats,
  routeSeatsObserved,
  routeTakesThePage,
  seatParams,
} from './section-views';
import { useAdvisorCalibration } from '../routes/legacy-cube/calibration';
import type {
  LegacyCubeCatalogState,
  LegacyCubeForgeReadyState,
} from '../routes/legacy-cube/LegacyCubeRoute';
import { readLegacyCubeForgeReadyPool } from '../routes/legacy-cube/model';
import { LEGACY_CUBE_FORMAT, readLegacyCubeCatalog } from '../routes/legacy-cube/model';
import { ReplayViewer } from '../routes/replay/ReplayViewer';
import type { ReplayState } from '../routes/replay/ReplayViewer';
import { EventLogError, readEventLog } from '../routes/replay/read-log';
import { readDeckArtifact } from '../lab/deck-artifact';
import {
  artMapsFromCards,
  artResolver,
  readArtManifest,
  withArtMapFallback,
  withNativeInventoryArtFallback,
} from '../lab/art-manifest';
import type { ArtResolver, CardArtMaps } from '../lab/art-manifest';
import { composeArtResolvers, officialTokenSheetUrls, withTokenArtFallback } from '../lab/token-art';
import { readReduction, reducedNoticeText } from '../lab/reduced-notice';
import type { SetReduction } from '../lab/reduced-notice';
import { readStagedCollation } from '../lab/staged-collation';
import type { StagedCollation } from '../lab/staged-collation';
import { safeFilenameStem, shareOrDownloadFile } from '../export-file';
import {
  exportEventLogJson,
  exportSavedGameReplayJson,
  listSavedGameRecords,
  readSavedGameRecord,
  reconstructSavedGameEventLog,
  seatsForSavedGame,
  summarizeSavedGame,
  type SavedGameRecord,
} from '../replay/saved-games';
import { readSetIndex, selectedRow } from '../lab/set-index';
import type { SetIndex, StagedSetRow } from '../lab/set-index';
import { setDisplayName, setKindFact } from '../lab/set-label';
import { setKindLabel, setOrigin } from '../lab/set-origin';
import type { SetOrigin } from '../lab/set-origin';
import { SetPicker } from '../app/SetPicker';
import { DEFAULT_SUBS, routeHash, UI_SUBS, useHashRoute } from '../app/router';
import type { UiRouter, UiSub } from '../app/router';
import { DeckGallery } from '../routes/cards/DeckGallery';
import { readReplayLog } from '../replay/timeline';

export interface LabAppProps {
  readonly commanderTable?: CommanderTable | null;
  readonly hiddenSubs?: readonly UiSub[];
  /** Restricts Play sources to native DSL sets/formats and skips Legacy Cube & Forge gateway checks. */
  readonly nativeOnly?: boolean;
  /** URL of a statistics JSONL written by `@mtg/sim`; the Analysis tab reads it. */
  readonly replayUrl?: string;
  /**
   * URL of a decision-level event log, staged by `npm run play`. Absent leaves
   * the Replay tab naming the command that records one, which is the state of a
   * checkout that has only ever run `vite dev`.
   */
  readonly eventLogUrl?: string;
  readonly cards: readonly DslCard[];
  readonly compiledMomirUrl?: string;
  readonly compiledBattleBoxUrl?: string;
  readonly compiledHistoricalDecksUrl?: string;
  readonly compiledHistoricalDecks?: CompiledHistoricalDecks | null;
  readonly nativeTableArtUrl?: string;
  /**
   * URL of a set document to deal sealed packs from, staged by `npm run play`.
   * Absent or missing falls back to dealing from `cards`, which keeps the dev
   * server useful without a generated set — and says so on the tab, because a
   * pool nobody can tell apart from the staged one is `mtg-c4h`.
   *
   * The fallback for a page with no staged *index*: when `setIndexUrl` resolves,
   * every set url on this page comes off the selected row instead.
   */
  readonly setUrl?: string;
  /**
   * URL of the staged set index, written by `npm run play` alongside the
   * bundles it stages. Its rows carry the set, art and precon urls for each
   * staged set, and the shell draws a picker over them.
   *
   * Absent or missing leaves this component exactly as it was: the flat
   * `setUrl`/`artUrl`/`preconUrl` props, and no picker. That is the state of a
   * plain `vite dev`, and of a page staged by a launcher older than the index.
   */
  readonly setIndexUrl?: string;
  readonly nativeConstructedInventoryUrl?: string;
  /**
   * URL of a deck artifact, staged by `npm run lab`. Absent or missing leaves
   * the Deck tab telling you how to stage one, which is the normal state of a
   * checkout that has only ever run `npm run play`.
   */
  readonly deckUrl?: string;
  /**
   * URL of a precon document for the staged set, staged by `npm run play`.
   * Absent or missing leaves the Play tab exactly as it was: a sealed pool and
   * nothing else, which is the state of a set nobody has written decks for.
   */
  readonly preconUrl?: string;
  /**
   * URL of an art manifest for the staged set, staged by `npm run play`. Absent
   * or missing renders every card's pending frame, which is the honest state of
   * a set whose art has not been generated.
   */
  readonly artUrl?: string;
  /**
   * URL of the analysis documents, written by `npm run analyze`. Absent or
   * missing leaves the Analysis tab naming that command, which is the state of
   * a checkout that has never measured a set.
   */
  readonly analysisUrl?: string;
  /** Checked static reference evidence staged for the same set by `npm run play`. */
  readonly calibrationUrl?: string;
  /** Optional before/after proposal; a missing file is an explicit absent state. */
  readonly retuneUrl?: string;
  /**
   * The evidence snapshot `npm run play` scans from the ledgers under `out/`
   * and the recorded games under `data/gameplay/`. Absent or missing leaves the
   * Analysis tab's evidence section naming the command that writes it.
   */
  readonly evidenceUrl?: string;
  /** Portable printed-card artifact staged independently of executable set.json. */
  readonly legacyCubeUrl?: string;
  readonly printedFormatIndexUrl?: string;
  readonly legacyCubeCalibrationUrl?: string;
  /** Read-only admission projection staged beside the printed-card artifact. */
  readonly legacyCubeForgeReadyUrl?: string;
  /** The token sheet staged beside the catalog; without it no cube token draws its art. */
  readonly legacyCubeTokensUrl?: string;
  /** Unified official token sheet staged for cross-set and Momir fallback. */
  readonly officialTokensUrl?: string;
  /** Injectable in tests; the page ordinarily uses the observed HTTP Forge gateway. */
  readonly legacyCubeBackend?: GameBackend;
  readonly title?: string;
}

/**
 * What the play tab says over a pool it opened from the example cards.
 *
 * A checkout that has never staged a set is a real and ordinary state, and the
 * lab is worth opening in it: the DSL's example cards fill six boosters and play
 * a whole game. What is not acceptable is that pool being indistinguishable from
 * the staged one, which is what `mtg-c4h` was — so the tab names the cards it
 * dealt and the command that stages a real set, and `npm run play` prints every
 * place it looked for one on the way past.
 */
const STAND_IN_HINT =
  'No set is staged, so this pool was opened from the DSL example cards. Run `npm run play` to stage a generated set and deal from that instead.';

/**
 * What a kernel section says when the only thing staged is a printed format.
 *
 * `mtg-a982g.5`. The four Play sections no longer play the same things
 * (`../routes/play/sources.ts`): a lab holding printed formats and no generated
 * set has a Constructed section with nothing to deal and three sections that
 * deal. The stand-in sentence is the wrong one to draw there. It says no set is
 * staged when one is, and it names example cards this page did not open,
 * because a lab with something staged does not fall back to them at all.
 */
const PRINTED_ONLY_HINT =
  'No generated set is staged, so this section has nothing to deal. The staged printed formats are drafted on Draft, opened on Sealed and played on Commander; run `npm run play` to stage a generated set as well.';

const NATIVE_ANALYSIS_TITLE = 'No set report bundled yet';
const NATIVE_ANALYSIS_HINT =
  'No set report is bundled for this set yet. Play matches in The Taproom or bundle an analysis report to view set metrics here.';
const WEB_ANALYSIS_HINT =
  'Run `npm run analyze` to play a seeded sweep over the staged set and write its analysis document. It takes a few seconds and answers whether the set is fair.';
const NATIVE_REPLAY_HINT =
  'No recorded game is bundled for this set yet. Play matches in The Taproom or bundle a game recording to step through replays here.';

function isNativeApp(): boolean {
  return typeof (globalThis as { readonly __TAURI__?: unknown }).__TAURI__ !== 'undefined';
}

export function isMobileNativeApp(
  nav: { readonly userAgent?: string; readonly maxTouchPoints?: number } | undefined = (
    globalThis as {
      readonly navigator?: { readonly userAgent?: string; readonly maxTouchPoints?: number };
    }
  ).navigator,
): boolean {
  if (!isNativeApp() || nav === undefined) return false;
  const ua = nav.userAgent ?? '';
  if (/iPhone|iPad|iPod|Android/i.test(ua)) return true;
  return /Macintosh/i.test(ua) && (nav.maxTouchPoints ?? 0) > 1;
}

export function resolveMobileHiddenSubs(
  hiddenSubs: readonly UiSub[] | undefined,
  mobileNative: boolean = isMobileNativeApp(),
): readonly UiSub[] | undefined {
  if (!mobileNative) return hiddenSubs;
  if (hiddenSubs?.includes('sets') === true) return hiddenSubs;
  return [...(hiddenSubs ?? []), 'sets'];
}

function analysisEmptyPage(title: string, body: string): ReactElement {
  return createElement(
    'div',
    { className: 'mtg-analysis' },
    createElement(AnalysisStyles, null),
    createElement(
      'div',
      { className: 'mtg-page-head' },
      createElement('h1', { className: 'mtg-page-title' }, 'Set analysis'),
    ),
    createElement(
      'div',
      { className: 'mtg-empty' },
      createElement('span', { className: 'mtg-empty__title' }, title),
      createElement('span', { className: 'mtg-empty__body' }, renderCopy(body)),
    ),
  );
}

/**
 * What the staged-set fetch knows, split by who reads it.
 *
 * `state` is the play route's four-state union, because that route deals a pool
 * off it and must not deal one from a guess. `name` is the shell title's, and it
 * is beside the union rather than inside it so `PlaySetState` stays the set of
 * facts the route acts on: the route never draws the set's name, and a field
 * only the caller reads is a field the next reader has to rule out.
 */
interface StagedSet {
  readonly state: PlaySetState;
  readonly origin: SetOrigin;
  /** The set's own name, when the staged document names one; the shell title reads this. */
  readonly name: string | null;
  /** The artifact boundary uses this to reject another set's calibration. */
  readonly code: string | null;
  /** Content address of the exact staged set document, independent of whitespace. */
  readonly fingerprint: string | null;
  /**
   * The reduction record when the staged document is a reduced reference build,
   * `null` for every ordinary set and for a block too damaged to compose a
   * sentence from. The shell draws a disclosure off this on every route.
   */
  readonly reduction: SetReduction | null;
}

/** The checked identity carried beside `@mtg/setgen`'s executable card list. */
function setIdentityOf(raw: object): {
  readonly code: string | null;
  readonly name: string | null;
  readonly origin: SetOrigin;
} {
  if (!('set' in raw)) return { code: null, name: null, origin: 'custom' };
  const { set } = raw as { set: unknown };
  if (typeof set !== 'object' || set === null) return { code: null, name: null, origin: 'custom' };
  const value = set as {
    readonly code?: unknown;
    readonly name?: unknown;
    readonly origin?: unknown;
    readonly reduced?: unknown;
  };
  return {
    code: typeof value.code === 'string' && value.code.length > 0 ? value.code : null,
    name: typeof value.name === 'string' && value.name.length > 0 ? value.name : null,
    origin: setOrigin(value),
  };
}

/**
 * Is this response a JSON document, or the dev server's fallback page?
 *
 * **A missing `set.json` under `vite dev` is a 200, not a 404**, measured in
 * chrome-headless-shell against this package's own server: Vite answers any
 * unmatched path with `index.html` so a deep link into the app reloads, and
 * `public/set.json` is gitignored, so the clean-checkout state is a request for
 * a file that does not exist yet. Reading the status alone therefore calls that
 * "a staged set", and the parse then fails on a leading `<` — which reports a
 * broken set to somebody who has never staged one. The content type is what
 * actually separates the two, so it is checked rather than inferred.
 *
 * A response with no discoverable content type parses anyway: the useful default
 * is to try, and a body that is genuinely not a set fails the parse below with a
 * message about the set. Only a type that is present and is not JSON is treated
 * as nothing having been staged.
 *
 * Reached structurally, because the workspace tsconfig has no `lib: dom` and
 * `Headers` is not nameable here — the same reason `loadDeck` never types its
 * `Response`.
 */
function servesJson(response: unknown): boolean {
  if (typeof response !== 'object' || response === null || !('headers' in response)) return true;
  const { headers } = response as { headers: unknown };
  if (typeof headers !== 'object' || headers === null || !('get' in headers)) return true;
  const { get } = headers as { get: unknown };
  if (typeof get !== 'function') return true;
  const value: unknown = (get as (name: string) => unknown).call(headers, 'content-type');
  if (typeof value !== 'string') return true;
  return value.toLowerCase().includes('json');
}

/**
 * Whether the server answered with the page instead of the file asked for.
 *
 * `servesJson`'s question turned around, for the two readers that ask for a
 * `.jsonl` and therefore cannot ask for JSON: Vite answers a missing file under
 * `public/` with `index.html` at 200, and it labels a real `.jsonl` with no
 * content type at all, so "is this JSON" calls a staged event log missing while
 * "is this the page" does not.
 */
function servesPage(response: unknown): boolean {
  if (typeof response !== 'object' || response === null || !('headers' in response)) return false;
  const { headers } = response as { headers: unknown };
  if (typeof headers !== 'object' || headers === null || !('get' in headers)) return false;
  const { get } = headers as { get: unknown };
  if (typeof get !== 'function') return false;
  const value: unknown = (get as (name: string) => unknown).call(headers, 'content-type');
  if (typeof value !== 'string') return false;
  return value.toLowerCase().includes('text/html');
}

const SET_PARSE_CHUNK_SIZE = 32;

interface CachedSetEntry {
  readonly raw: unknown;
  readonly cards: readonly DslCard[];
  readonly name: string | null;
  readonly code: string | null;
  readonly origin: SetOrigin;
  readonly reduction: SetReduction | null;
  readonly collation: StagedCollation;
  fingerprint: string | null;
}

type FetchFn = typeof globalThis.fetch;

interface InFlightSetLoad {
  readonly controller: { readonly signal: { readonly aborted: boolean }; abort(): void };
  waiters: number;
  readonly promise: Promise<CachedSetEntry | StagedRead>;
}

const stagedSetCacheByFetch = new WeakMap<FetchFn, Map<string, CachedSetEntry>>();
const stagedSetInFlightByFetch = new WeakMap<FetchFn, Map<string, InFlightSetLoad>>();
const artResolverCacheByFetch = new WeakMap<FetchFn, Map<string, ArtResolver>>();
const tokenSheetCacheByFetch = new WeakMap<FetchFn, Map<string, Promise<readonly PrintedTokenPrinting[]>>>();

function cacheForFetch<V>(weak: WeakMap<FetchFn, Map<string, V>>): Map<string, V> {
  const fn = globalThis.fetch;
  let map = weak.get(fn);
  if (map === undefined) {
    map = new Map<string, V>();
    weak.set(fn, map);
  }
  return map;
}

let foregroundSetLoads = 0;

function yieldToMainThread(): Promise<void> {
  return new Promise((resolve) => {
    globalThis.setTimeout(resolve, 0);
  });
}

async function pauseIfForegroundLoading(signal?: { readonly aborted: boolean }): Promise<void> {
  while (foregroundSetLoads > 0 && signal?.aborted !== true) {
    await new Promise((resolve) => {
      globalThis.setTimeout(resolve, 16);
    });
  }
}

function makeAbortController(): { readonly signal: { readonly aborted: boolean }; abort(): void } {
  const Ctor = (
    globalThis as {
      readonly AbortController?: new () => { readonly signal: { readonly aborted: boolean }; abort(): void };
    }
  ).AbortController;
  if (Ctor !== undefined) return new Ctor();
  const signal = { aborted: false };
  return {
    signal,
    abort() {
      signal.aborted = true;
    },
  };
}

function isAbortFailure(cause: unknown, signal?: { readonly aborted: boolean }): boolean {
  if (signal?.aborted === true) return true;
  return cause instanceof Error && cause.name === 'AbortError';
}

interface AbortSignalLike {
  readonly aborted: boolean;
  readonly addEventListener?: (
    type: string,
    listener: () => void,
    options?: { readonly once?: boolean },
  ) => void;
  readonly removeEventListener?: (type: string, listener: () => void) => void;
}

function raceWithAbort<T>(
  promise: Promise<T>,
  signal?: AbortSignalLike,
  onAbort?: () => void,
): Promise<T | null> {
  if (signal?.aborted) {
    onAbort?.();
    return Promise.resolve(null);
  }
  const addListener = signal?.addEventListener;
  if (signal === undefined || addListener === undefined) {
    return promise.then((value) => (signal?.aborted ? null : value));
  }
  return new Promise<T | null>((resolve, reject) => {
    let settled = false;
    const handleAbort = (): void => {
      if (settled) return;
      settled = true;
      signal.removeEventListener?.('abort', handleAbort);
      onAbort?.();
      resolve(null);
    };
    addListener.call(signal, 'abort', handleAbort, { once: true });
    promise.then(
      (value) => {
        if (settled) return;
        settled = true;
        signal.removeEventListener?.('abort', handleAbort);
        resolve(signal.aborted ? null : value);
      },
      (cause: unknown) => {
        if (settled) return;
        settled = true;
        signal.removeEventListener?.('abort', handleAbort);
        if (signal.aborted) {
          resolve(null);
        } else {
          reject(cause);
        }
      },
    );
  });
}

function getCachedSetEntry(url: string): CachedSetEntry | undefined {
  return cacheForFetch(stagedSetCacheByFetch).get(url);
}

function readCachedSetSync(url: string | undefined, computeFingerprint: boolean): StagedRead | null {
  if (url === undefined) return null;
  const cached = getCachedSetEntry(url);
  if (cached === undefined) return null;
  if (computeFingerprint && cached.fingerprint === null) return null;
  return {
    status: 'ready',
    cards: cached.cards,
    name: cached.name,
    code: cached.code,
    origin: cached.origin,
    fingerprint: cached.fingerprint ?? '',
    reduction: cached.reduction,
    collation: cached.collation,
  };
}

async function resolveCachedEntry(
  entry: CachedSetEntry,
  computeFingerprint: boolean,
  signal?: AbortSignalLike,
): Promise<StagedRead | null> {
  if (signal?.aborted) return null;
  if (computeFingerprint && entry.fingerprint === null) {
    entry.fingerprint = `sha256:${await sha256Text(canonicalJsonText(entry.raw))}`;
    if (signal?.aborted) return null;
  }
  return {
    status: 'ready',
    cards: entry.cards,
    name: entry.name,
    code: entry.code,
    origin: entry.origin,
    fingerprint: entry.fingerprint ?? '',
    reduction: entry.reduction,
    collation: entry.collation,
  };
}

/**
 * Reads a staged set document, keeping absent apart from broken.
 *
 * The same split `loadDeck` and `loadEventLog` make below, and it matters more
 * here than on either of them: nothing staged means nobody has run `npm run
 * play` and the lab should still open, while a document that fails `parseCard`
 * means somebody staged one and it is wrong, and dealing the example cards on
 * top of that would hand them a game they had every reason to think was theirs.
 *
 * Every card goes through `parseCard`, so a set that has drifted from the DSL
 * fails here with a message rather than halfway through rendering a board.
 *
 * Parses in yielding chunks and honors `AbortSignal` so switching sets or
 * navigating away cancels abandoned work immediately without blocking the UI.
 */
async function loadSetInternal(
  url: string,
  options: {
    readonly signal?: AbortSignalLike;
    readonly computeFingerprint?: boolean;
    readonly background?: boolean;
  } = {},
): Promise<StagedRead | null> {
  const signal = options.signal;
  const computeFingerprint = options.computeFingerprint ?? true;
  const background = options.background ?? false;
  if (signal?.aborted) return null;
  if (background) {
    await pauseIfForegroundLoading(signal);
    if (signal?.aborted) return null;
  }
  const cache = cacheForFetch(stagedSetCacheByFetch);
  const existing = cache.get(url);
  if (existing !== undefined) {
    return resolveCachedEntry(existing, computeFingerprint, signal);
  }
  const inFlightMap = cacheForFetch(stagedSetInFlightByFetch);
  if (!background) foregroundSetLoads += 1;
  try {
    let inFlight = inFlightMap.get(url);
    if (inFlight === undefined) {
      const sharedController = makeAbortController();
      const sharedSignal = sharedController.signal;
      const created: InFlightSetLoad = {
        controller: sharedController,
        waiters: 0,
        promise: (async (): Promise<CachedSetEntry | StagedRead> => {
          const response = await fetch(url, { signal: sharedSignal } as Parameters<typeof fetch>[1]).catch(
            (cause: unknown) => {
              if (isAbortFailure(cause, sharedSignal)) return 'aborted' as const;
              return null;
            },
          );
          if (response === 'aborted' || sharedSignal.aborted) return { status: 'absent' };
          if (response === null || !response.ok || !servesJson(response)) return { status: 'absent' };
          try {
            const raw: unknown = await response.json();
            if (sharedSignal.aborted) return { status: 'absent' };
            if (typeof raw !== 'object' || raw === null || !('cards' in raw)) {
              throw new Error(`${url} has no "cards" array`);
            }
            const { cards } = raw as { cards: unknown };
            if (!Array.isArray(cards) || cards.length === 0) {
              throw new Error(`${url} has an empty "cards" array`);
            }
            const identity = setIdentityOf(raw);
            const parsed: DslCard[] = [];
            for (let start = 0; start < cards.length; start += SET_PARSE_CHUNK_SIZE) {
              if (sharedSignal.aborted) return { status: 'absent' };
              if (background) {
                await pauseIfForegroundLoading(sharedSignal);
                if (sharedSignal.aborted) return { status: 'absent' };
              }
              const end = Math.min(cards.length, start + SET_PARSE_CHUNK_SIZE);
              for (let index = start; index < end; index += 1) {
                parsed.push(parseCard(cards[index]));
              }
              if (end < cards.length) {
                await yieldToMainThread();
                if (sharedSignal.aborted) return { status: 'absent' };
              }
            }
            const entry: CachedSetEntry = {
              raw,
              cards: parsed,
              name: identity.name,
              code: identity.code,
              origin: identity.origin,
              reduction: readReduction(raw),
              // Read here rather than at the route, because the answer depends on both
              // halves of this document: a sheet names a card id, and whether that id is
              // printed is a fact about the list that was just parsed. The reader probes
              // the pack opener rather than restating its rules, so a collation this
              // page accepts is one it has already dealt once.
              collation: readStagedCollation(raw, parsed),
              fingerprint: null,
            };
            if (sharedSignal.aborted) return { status: 'absent' };
            cache.set(url, entry);
            return entry;
          } catch (cause: unknown) {
            if (isAbortFailure(cause, sharedSignal)) return { status: 'absent' };
            const detail = cause instanceof Error ? cause.message : String(cause);
            return { status: 'failed', message: `${url} could not be read: ${detail}` };
          }
        })().finally(() => {
          if (inFlightMap.get(url) === created) inFlightMap.delete(url);
        }),
      };
      inFlight = created;
      inFlightMap.set(url, created);
    }
    inFlight.waiters += 1;
    let released = false;
    const release = (abortIfEmpty: boolean): void => {
      if (released) return;
      released = true;
      inFlight.waiters = Math.max(0, inFlight.waiters - 1);
      if (abortIfEmpty && inFlight.waiters === 0) {
        if (inFlightMap.get(url) === inFlight) inFlightMap.delete(url);
        inFlight.controller.abort();
      }
    };
    const result = await raceWithAbort(inFlight.promise, signal, () => release(true));
    release(false);
    if (result === null || signal?.aborted) return null;
    if ('cards' in result && 'raw' in result) {
      return resolveCachedEntry(result, computeFingerprint, signal);
    }
    return result;
  } finally {
    if (!background) foregroundSetLoads = Math.max(0, foregroundSetLoads - 1);
  }
}

async function loadSet(url: string): Promise<StagedRead> {
  return (await loadSetInternal(url, { computeFingerprint: true })) ?? { status: 'absent' };
}

/**
 * What the fetch found, before anything stands in for it.
 *
 * The stand-in is applied on render rather than stored, which keeps the effect
 * below watching `[url]` alone the way `useDeck` and `useEventLog` do. Folding
 * the fallback array into the stored state would put it in the dependency list,
 * and a caller that maps its card list every render would then refetch forever.
 */
type StagedRead =
  | { readonly status: 'loading' }
  | {
      readonly status: 'ready';
      readonly cards: readonly DslCard[];
      readonly name: string | null;
      readonly code: string | null;
      readonly origin: SetOrigin;
      readonly fingerprint: string;
      readonly reduction: SetReduction | null;
      readonly collation: StagedCollation;
    }
  | { readonly status: 'absent' }
  | { readonly status: 'failed'; readonly message: string };

/**
 * The staged set, as a state rather than a value.
 *
 * `loading` is the first render, and answering it with the fallback cards is the
 * whole of `mtg-c4h`: the play route dealt a sealed pool off that answer before
 * the fetch had said anything, and a dealt pool is not something a later render
 * can take back. A caller with no `setUrl` at all is `absent` from the start,
 * because nothing is on its way and there is nothing to wait for.
 *
 * The url arrives *late* on the page that has a picker, and the state has to
 * move with it in the same render rather than an effect later. The index is
 * fetched too, so the first render has no row and no set url, which is the
 * `absent` arm above; the render that learns the url used to keep the `absent`
 * it was born with until a passive effect corrected it, and the browser is free
 * to paint in between. It did: a screenshot of the Play tab over a staged
 * flagship set caught "No set is staged, so this pool was opened from the DSL
 * example cards" drawn under a heading naming the flagship set. Reconciling
 * during render re-renders before the paint, so the frame that says a false
 * thing about the set never reaches the screen.
 */
function useStagedSet(
  url: string | undefined,
  fallback: readonly DslCard[],
  computeFingerprint = true,
): StagedSet {
  const cachedNow = readCachedSetSync(url, computeFingerprint);
  const [read, setRead] = useState<StagedRead>(
    () => cachedNow ?? (url === undefined ? { status: 'absent' } : { status: 'loading' }),
  );
  const [readUrl, setReadUrl] = useState<string | undefined>(url);
  const requestIdRef = useRef(0);
  if (readUrl !== url) {
    setReadUrl(url);
    setRead(cachedNow ?? (url === undefined ? { status: 'absent' } : { status: 'loading' }));
  } else if (cachedNow !== null && read.status !== 'ready') {
    setRead(cachedNow);
  }
  // Back to `loading` before the fetch, not merely at first mount. The url is a
  // constant for the page that has no picker, and was for as long as the lab
  // showed one set; with a picker it changes under the reader, and a hook that
  // kept the previous set's `ready` across the change would hand the play route
  // a pool it could deal from the set that is no longer on screen. A dealt pool
  // is not something a later render can take back, which is `mtg-c4h`.
  useEffect(() => {
    // A url that goes *away* clears just as hard as one that changes. Every row
    // in today's index carries a set url, so this arm is only the index going
    // pending — but the three hooks below share the shape and one of them is
    // `mtg-aqxi.13`, where the arm is reachable and the stale document was
    // drawn as a paragraph of somebody else's card ids.
    if (url === undefined) {
      requestIdRef.current += 1;
      setRead({ status: 'absent' });
      return undefined;
    }
    const immediate = readCachedSetSync(url, computeFingerprint);
    if (immediate !== null) {
      setRead(immediate);
      return undefined;
    }
    const requestId = requestIdRef.current + 1;
    requestIdRef.current = requestId;
    const controller = makeAbortController();
    let live = true;
    setRead({ status: 'loading' });
    void loadSetInternal(url, { signal: controller.signal, computeFingerprint }).then((next) => {
      if (live && next !== null && requestIdRef.current === requestId) {
        setRead(next);
      }
    });
    return () => {
      live = false;
      controller.abort();
    };
  }, [url, computeFingerprint]);
  switch (read.status) {
    case 'ready':
      return {
        state: {
          status: 'ready',
          cards: read.cards,
          collation: read.collation,
        },
        name: read.name,
        code: read.code,
        origin: read.origin,
        fingerprint: read.fingerprint,
        reduction: read.reduction,
      };
    case 'absent':
      return {
        state: { status: 'absent', cards: fallback },
        origin: 'custom',
        name: null,
        code: null,
        fingerprint: null,
        reduction: null,
      };
    case 'failed':
      return {
        state: { status: 'failed', message: read.message },
        origin: 'custom',
        name: null,
        code: null,
        fingerprint: null,
        reduction: null,
      };
    case 'loading':
      return {
        state: { status: 'loading' },
        origin: 'custom',
        name: null,
        code: null,
        fingerprint: null,
        reduction: null,
      };
  }
}

/**
 * Reads the staged deck.
 *
 * A 404 is `absent` and a document that fails the schema is `failed`, because
 * the two want different things from the person reading the page: one is "run
 * the command", the other is "your artifact is stale, here is the field".
 *
 * `servesJson` is what keeps those two apart under a dev server, and it was
 * missing here while five other readers had it. A checkout that has never built
 * a deck asks for `deck.json`, Vite answers `index.html` at 200, and the Decks
 * tab said "That deck could not be read: deck.json is not valid JSON (Unexpected
 * token '<')" to somebody whose only mistake was not having staged one.
 */
async function loadDeck(url: string): Promise<DeckState> {
  // `catch(() => null)` rather than a `Response`-typed local: the workspace
  // tsconfig has no `lib: dom`, so the DOM type is not nameable here.
  const response = await fetch(url).catch(() => null);
  if (response === null || !response.ok || !servesJson(response)) return { status: 'absent' };
  let body: unknown;
  try {
    body = await response.json();
  } catch (cause: unknown) {
    const detail = cause instanceof Error ? cause.message : String(cause);
    return { status: 'failed', message: `${url} is not valid JSON (${detail}).` };
  }
  const parsed = readDeckArtifact(body, url);
  return parsed.ok ? { status: 'ready', deck: parsed.deck } : { status: 'failed', message: parsed.message };
}

/**
 * Reads the staged precon document.
 *
 * `servesJson` is checked here for the same measured reason `loadSet` checks
 * it: under `vite dev` a missing file in `public/` answers 200 with
 * `index.html`, so a clean checkout would otherwise report a broken precon file
 * to somebody who has never staged one.
 */
async function loadPrecons(url: string): Promise<PreconState> {
  const response = await fetch(url).catch(() => null);
  if (response === null || !response.ok || !servesJson(response)) return { status: 'absent' };
  let body: unknown;
  try {
    body = await response.json();
  } catch (cause: unknown) {
    const detail = cause instanceof Error ? cause.message : String(cause);
    return { status: 'failed', message: `${url} is not valid JSON (${detail}).` };
  }
  const parsed = readPreconFile(body, url);
  return parsed.ok ? { status: 'ready', file: parsed.file } : { status: 'failed', message: parsed.message };
}

function usePrecons(url: string | undefined): PreconState {
  const [state, setState] = useState<PreconState>(
    url === undefined ? { status: 'absent' } : { status: 'loading' },
  );
  useEffect(() => {
    // `mtg-aqxi.13`, and the one arm of this that a reader actually hit. Only
    // the flagship set is staged with decks, so selecting either reduced
    // reference set takes this url away rather than changing it — and the early
    // return left the flagship's precon file standing under Magic 2013, where
    // `PlayRoute`'s mismatch check measured it and printed sixteen `xmp-` ids
    // across the top of the page as if the reader had staged something broken.
    if (url === undefined) {
      setState({ status: 'absent' });
      return undefined;
    }
    let live = true;
    // For `useStagedSet`'s reason: the picker changes this url, and decks cut
    // from the set that just left the screen must not survive the change.
    setState({ status: 'loading' });
    void loadPrecons(url).then((next) => {
      if (live) setState(next);
    });
    return () => {
      live = false;
    };
  }, [url]);
  return state;
}

function useDeck(url: string | undefined): DeckState {
  const [state, setState] = useState<DeckState>(
    url === undefined ? { status: 'absent' } : { status: 'loading' },
  );
  useEffect(() => {
    if (url === undefined) {
      setState({ status: 'absent' });
      return undefined;
    }
    let live = true;
    void loadDeck(url).then((next) => {
      if (live) setState(next);
    });
    return () => {
      live = false;
    };
  }, [url]);
  return state;
}

/**
 * What the staged set index says, as the same four states everything else loads in.
 *
 * `absent` is the state of a plain `vite dev` and of any page staged by a
 * launcher older than the index, and it is not a failure: the flat `setUrl`,
 * `artUrl` and `preconUrl` props answer for that page exactly as they always
 * did, and no picker is drawn. `servesJson` is checked for the measured reason
 * `loadSet` checks it — under `vite dev` a missing file in `public/` answers 200
 * with `index.html`, so a status-only read would call the clean-checkout state a
 * broken index and say so to somebody who has never staged anything.
 */
type SetIndexState =
  | { readonly status: 'loading' }
  | { readonly status: 'ready'; readonly index: SetIndex }
  | { readonly status: 'absent' }
  | { readonly status: 'failed'; readonly message: string };

async function loadSetIndex(url: string): Promise<SetIndexState> {
  const response = await fetch(url).catch(() => null);
  if (response === null || !response.ok || !servesJson(response)) return { status: 'absent' };
  let body: unknown;
  try {
    body = await response.json();
  } catch (cause: unknown) {
    const detail = cause instanceof Error ? cause.message : String(cause);
    return { status: 'failed', message: `${url} is not valid JSON (${detail}).` };
  }
  const parsed = readSetIndex(body, url);
  return parsed.ok ? { status: 'ready', index: parsed.index } : { status: 'failed', message: parsed.message };
}

function useSetIndex(url: string | undefined): SetIndexState {
  const [state, setState] = useState<SetIndexState>(
    url === undefined ? { status: 'absent' } : { status: 'loading' },
  );
  useEffect(() => {
    if (url === undefined) return undefined;
    let live = true;
    void loadSetIndex(url).then((next) => {
      if (live) setState(next);
    });
    return () => {
      live = false;
    };
  }, [url]);
  return state;
}

/**
 * Reads the staged art manifest, or resolves to no art at all.
 *
 * Every failure is the same outcome here — pending frames — because every
 * failure has already been reported where someone can act on it: the launcher
 * validates the manifest before staging it and names what it could not stage.
 * This is the seam check, and a set with no art run is the ordinary case.
 */
function artCacheKey(url: string, origin: SetOrigin): string {
  return `${origin}\0${url}`;
}

async function loadArt(
  url: string,
  origin: SetOrigin,
  signal?: { readonly aborted: boolean },
): Promise<ArtResolver | null> {
  if (signal?.aborted) return null;
  const cache = cacheForFetch(artResolverCacheByFetch);
  const key = artCacheKey(url, origin);
  const cached = cache.get(key);
  if (cached !== undefined) return cached;
  const response = await (
    signal === undefined ? fetch(url) : fetch(url, { signal } as Parameters<typeof fetch>[1])
  ).catch(() => null);
  if (signal?.aborted) return null;
  if (response === null || !response.ok || !servesJson(response)) return artResolver(null, origin);
  const body: unknown = await response.json().catch(() => null);
  if (signal?.aborted) return null;
  const parsed = readArtManifest(body, url);
  const resolver = artResolver(parsed.ok ? parsed.manifest : null, origin);
  if (parsed.ok) cache.set(key, resolver);
  return resolver;
}

function useArt(url: string | undefined, origin: SetOrigin): ArtResolver {
  const cached =
    url === undefined ? undefined : cacheForFetch(artResolverCacheByFetch).get(artCacheKey(url, origin));
  const [resolver, setResolver] = useState<ArtResolver | null>(() => cached ?? null);
  const pending = useMemo(() => artResolver(null, origin), [origin]);
  useEffect(() => {
    // The row that names no manifest is the same statement as the row that
    // names a different one: this set's cards are not in the resolver we hold.
    if (url === undefined) {
      setResolver(() => null);
      return undefined;
    }
    const immediate = cacheForFetch(artResolverCacheByFetch).get(artCacheKey(url, origin));
    if (immediate !== undefined) {
      setResolver(() => immediate);
      return undefined;
    }
    const controller = makeAbortController();
    let live = true;
    // Cleared first. Card ids are per-set and nothing makes them unique across
    // sets, so a resolver held over from the previous manifest does not merely
    // resolve nothing — it can resolve the *wrong picture* for an id both sets
    // happen to print. The pending frame is the true statement in the gap.
    setResolver(() => null);
    void loadArt(url, origin, controller.signal).then((next) => {
      // Stored in a thunk: `setState` calls a function argument to compute the
      // next state, and the resolver *is* a function.
      if (live && next !== null) setResolver(() => next);
    });
    return () => {
      live = false;
      controller.abort();
    };
  }, [url, origin]);
  return cached ?? resolver ?? pending;
}

const EMPTY_TOKEN_PRINTINGS: readonly PrintedTokenPrinting[] = [];

function loadTokenArtSheet(url: string): Promise<readonly PrintedTokenPrinting[]> {
  const tokenSheetCache = cacheForFetch(tokenSheetCacheByFetch);
  const cached = tokenSheetCache.get(url);
  if (cached !== undefined) return cached;
  const read = fetch(url)
    .then(async (response): Promise<readonly PrintedTokenPrinting[]> => {
      if (!response.ok || !servesJson(response)) return EMPTY_TOKEN_PRINTINGS;
      const body: unknown = await response.json().catch(() => null);
      if (body === null) return EMPTY_TOKEN_PRINTINGS;
      return parsePrintedTokenPrintings(body).tokens;
    })
    .catch(() => {
      tokenSheetCache.delete(url);
      return EMPTY_TOKEN_PRINTINGS;
    });
  tokenSheetCache.set(url, read);
  return read;
}

function useTokenPrintings(urls: readonly string[]): readonly PrintedTokenPrinting[] {
  const key = urls.join('\n');
  const [tokens, setTokens] = useState<readonly PrintedTokenPrinting[]>(EMPTY_TOKEN_PRINTINGS);
  useEffect(() => {
    if (key.length === 0) {
      setTokens(EMPTY_TOKEN_PRINTINGS);
      return undefined;
    }
    let live = true;
    const requested = key.split('\n');
    void Promise.all(requested.map(loadTokenArtSheet)).then((sheets) => {
      if (live) setTokens(sheets.flat());
    });
    return () => {
      live = false;
    };
  }, [key]);
  return key.length === 0 ? EMPTY_TOKEN_PRINTINGS : tokens;
}

interface ArtSourceSpec {
  readonly url: string;
  readonly origin: SetOrigin;
}

const EMPTY_STAGED_ROWS: readonly StagedSetRow[] = [];

function useArtList(sources: readonly ArtSourceSpec[]): readonly ArtResolver[] {
  const key = sources.map((entry) => `${entry.origin}\0${entry.url}`).join('\n');
  const [state, setState] = useState<{
    readonly key: string;
    readonly resolvers: readonly ArtResolver[];
  }>({ key: '', resolvers: [] });
  useEffect(() => {
    if (key.length === 0) {
      setState({ key: '', resolvers: [] });
      return undefined;
    }
    let live = true;
    const requested = key.split('\n').map((line) => {
      const sep = line.indexOf('\0');
      return {
        origin: line.slice(0, sep) as SetOrigin,
        url: line.slice(sep + 1),
      };
    });
    void Promise.all(requested.map((entry) => loadArt(entry.url, entry.origin))).then((resolvers) => {
      if (live) setState({ key, resolvers: resolvers.filter((r): r is ArtResolver => r !== null) });
    });
    return () => {
      live = false;
    };
  }, [key]);
  return state.key === key ? state.resolvers : [];
}

function useNativeConstructedInventory(url: string | undefined): NativeConstructedInventory | null {
  const [read, setRead] = useState<{
    readonly url: string;
    readonly inventory: NativeConstructedInventory | null;
  } | null>(null);
  useEffect(() => {
    if (url === undefined) {
      setRead(null);
      return undefined;
    }
    let live = true;
    setRead({ url, inventory: null });
    void fetch(url)
      .then(async (response) => {
        if (!response.ok || !servesJson(response)) return null;
        return readNativeConstructedInventory(await response.json());
      })
      .catch(() => null)
      .then((inventory) => {
        if (live) setRead({ url, inventory });
      });
    return () => {
      live = false;
    };
  }, [url]);
  if (url === undefined) return null;
  return read !== null && read.url === url ? read.inventory : null;
}

function recordDeckSetCodes(record: SavedGameRecord): readonly string[] {
  const codes: string[] = [];
  const seen = new Set<string>();
  const push = (code: string | undefined): void => {
    if (code === undefined || code.length === 0) return;
    const normalized = code.trim().toLowerCase();
    if (normalized.length === 0 || seen.has(normalized)) return;
    seen.add(normalized);
    codes.push(normalized);
  };
  for (const deck of record.setup.decks) {
    if (deck.commander !== undefined) push(deck.commander.set?.code);
    for (const card of deck.cards) push(card.set?.code);
  }
  return codes;
}

function rowMatchesCode(row: StagedSetRow, normalizedCode: string): boolean {
  return row.code?.toLowerCase() === normalizedCode || row.stem.toLowerCase() === normalizedCode;
}

function findReplaySetRow(sets: readonly StagedSetRow[], record: SavedGameRecord): StagedSetRow | undefined {
  const target = record.setCode?.trim().toLowerCase();
  if (target !== undefined && target.length > 0) {
    const exact = sets.filter((row) => rowMatchesCode(row, target));
    if (record.format === 'commander') {
      const cmd = exact.find((row) => row.commanderTableUrl !== undefined);
      if (cmd !== undefined) return cmd;
    } else if (record.format === 'constructed') {
      const inv = exact.find((row) => row.nativeConstructedInventoryUrl !== undefined);
      if (inv !== undefined) return inv;
    }
    if (exact[0] !== undefined) return exact[0];
  }
  const deckCodes = recordDeckSetCodes(record);
  for (const code of deckCodes) {
    const byDeckCard = sets.find((row) => rowMatchesCode(row, code));
    if (byDeckCard !== undefined) return byDeckCard;
  }
  if (record.format === 'commander') {
    return sets.find((row) => row.commanderTableUrl !== undefined);
  }
  return undefined;
}

function findReplayCommanderRow(
  sets: readonly StagedSetRow[],
  record: SavedGameRecord,
  propsCommanderTable: CommanderTable | null | undefined,
): StagedSetRow | undefined {
  const withTable = sets.filter((row) => row.commanderTableUrl !== undefined);
  if (withTable.length === 0) return undefined;
  const target = record.setCode?.trim().toLowerCase();
  if (target !== undefined && target.length > 0) {
    const bySetCode = withTable.find((row) => rowMatchesCode(row, target));
    if (bySetCode !== undefined) return bySetCode;
    if (propsCommanderTable?.setCode.trim().toLowerCase() === target) return undefined;
  }
  const deckCodes = recordDeckSetCodes(record);
  for (const code of deckCodes) {
    const byDeckCard = withTable.find((row) => rowMatchesCode(row, code));
    if (byDeckCard !== undefined) return byDeckCard;
  }
  if (propsCommanderTable !== null && propsCommanderTable !== undefined) {
    const savedCmdIds = new Set(
      record.setup.decks.map((deck) => deck.commander?.id).filter((id): id is string => id !== undefined),
    );
    const inPropsTable = propsCommanderTable.decks.some((deck) =>
      [deck.commander, ...deck.alternativeCommanders].some((card) => savedCmdIds.has(card.id)),
    );
    if (inPropsTable) return undefined;
  }
  return withTable[0];
}

function findReplayNativeRow(
  sets: readonly StagedSetRow[],
  record: SavedGameRecord,
): StagedSetRow | undefined {
  const withInv = sets.filter((row) => row.nativeConstructedInventoryUrl !== undefined);
  if (withInv.length === 0) return undefined;
  const target = record.setCode?.trim().toLowerCase();
  if (target !== undefined && target.length > 0) {
    const bySetCode = withInv.find((row) => rowMatchesCode(row, target));
    if (bySetCode !== undefined) return bySetCode;
  }
  const deckCodes = recordDeckSetCodes(record);
  for (const code of deckCodes) {
    const byDeckCard = withInv.find((row) => rowMatchesCode(row, code));
    if (byDeckCard !== undefined) return byDeckCard;
  }
  return undefined;
}

function artMapsFromDecks(
  decks: readonly {
    readonly commander?: DslCard;
    readonly alternativeCommanders?: readonly DslCard[];
    readonly cards: readonly DslCard[];
  }[],
  artMap: Readonly<Record<string, string>> | null | undefined,
  backArtMap?: Readonly<Record<string, string>> | null,
): CardArtMaps | null {
  return artMapsFromCards(
    decks.flatMap((deck) => [
      ...(deck.commander === undefined ? [] : [deck.commander]),
      ...(deck.alternativeCommanders ?? []),
      ...deck.cards,
    ]),
    artMap,
    backArtMap,
  );
}

function composeArtChain(resolvers: readonly (ArtResolver | null)[]): ArtResolver {
  let current: ArtResolver = () => null;
  for (let i = resolvers.length - 1; i >= 0; i -= 1) {
    const next = resolvers[i];
    if (next !== undefined && next !== null) {
      current = composeArtResolvers(next, current);
    }
  }
  return current;
}

/**
 * Every staged bundle's cards, for the one tab that browses across sets.
 *
 * `mtg-tewc.8`. The Play, Draft and Deck tabs read the selected bundle and
 * nothing else, because dealing a pool out of two sets at once is not a thing
 * any of them means. The Cards tab is a browser, and a person who types a word
 * into a card browser means every card the lab holds.
 *
 * Read when the Cards tab is open and not before, which is the cost the bead
 * asked to watch: this checkout stages 371 + 162 + 145 cards, and a lab opened
 * on Play has no reason to have parsed the two sets it is not playing. Once read
 * it is kept, so moving off the tab and back does not refetch.
 *
 * A bundle that fails to parse is dropped rather than reported. The selected one
 * already has a route that says so in full (`CardsSource`), and a *second* set
 * failing is a sentence about a set nobody asked to look at; the set filter
 * simply does not offer it. Each entry carries its own art resolver for the
 * reason `useArt` clears its own: card ids are per-set, so one manifest over a
 * mixed gallery can paint the wrong picture rather than none.
 */
interface LibraryEntry {
  readonly row: StagedSetRow;
  readonly cards: readonly DslCard[];
  readonly collation: StagedCollation;
  readonly artFor: ArtResolver | null;
}

async function loadLibraryEntry(
  row: StagedSetRow,
  signal?: { readonly aborted: boolean },
  background = false,
): Promise<LibraryEntry | null> {
  const read = await loadSetInternal(row.setUrl, {
    ...(signal === undefined ? {} : { signal }),
    computeFingerprint: false,
    background,
  });
  if (read === null || read.status !== 'ready') return null;
  if (signal?.aborted) return null;
  const artFor =
    row.artUrl === undefined ? artResolver(null, row.origin) : await loadArt(row.artUrl, row.origin, signal);
  if (signal?.aborted) return null;
  return { row, cards: read.cards, collation: read.collation, artFor };
}

/** Lazily loads only the unique native Limited sets referenced by an active Chaos Draft. */
function useChaosDraftSets(
  index: SetIndexState,
  stems: readonly string[] | null,
  tokens: readonly PrintedTokenPrinting[],
): ChaosSetsState {
  const uniqueKey = stems === null ? '' : [...new Set(stems)].sort().join('\n');
  const [state, setState] = useState<{ readonly key: string; readonly value: ChaosSetsState }>({
    key: '',
    value: { status: 'idle' },
  });
  const rows = index.status === 'ready' ? index.index.sets : null;

  useEffect(() => {
    if (uniqueKey.length === 0) {
      setState({ key: '', value: { status: 'idle' } });
      return undefined;
    }
    if (index.status === 'loading') {
      setState({ key: uniqueKey, value: { status: 'loading' } });
      return undefined;
    }
    if (rows === null) {
      setState({ key: uniqueKey, value: { status: 'idle' } });
      return undefined;
    }
    const wanted = uniqueKey.split('\n');
    const selectedRows: StagedSetRow[] = [];
    for (const stem of wanted) {
      const row = rows.find((candidate) => candidate.stem === stem);
      if (row === undefined) {
        setState({
          key: uniqueKey,
          value: { status: 'failed', message: `Native Limited set "${stem}" is not staged.` },
        });
        return undefined;
      }
      selectedRows.push(row);
    }
    let live = true;
    setState({ key: uniqueKey, value: { status: 'loading' } });
    void Promise.all(selectedRows.map((row) => loadLibraryEntry(row))).then((entries) => {
      if (!live) return;
      const loaded: LoadedChaosSet[] = [];
      for (let i = 0; i < selectedRows.length; i += 1) {
        const row = selectedRows[i];
        const entry = entries[i];
        if (row === undefined || entry === undefined || entry === null) {
          setState({
            key: uniqueKey,
            value: {
              status: 'failed',
              message: `Could not read ${row?.setUrl ?? 'Chaos Draft set'} for Chaos Draft.`,
            },
          });
          return;
        }
        const resolvedArt =
          entry.artFor === null ? undefined : withTokenArtFallback(entry.artFor, tokens, row.origin);
        loaded.push({
          stem: row.stem,
          name: setDisplayName(row),
          cards: entry.cards,
          ...(entry.collation.kind === 'ready' ? { collation: entry.collation.collation } : {}),
          ...(resolvedArt === undefined ? {} : { artFor: resolvedArt }),
        });
      }
      setState({ key: uniqueKey, value: { status: 'ready', sets: loaded } });
    });
    return () => {
      live = false;
    };
  }, [uniqueKey, index.status, rows, tokens]);

  if (uniqueKey.length === 0) return { status: 'idle' };
  return state.key === uniqueKey ? state.value : { status: 'loading' };
}

const LIBRARY_LOAD_CONCURRENCY = 2;
const LIBRARY_LARGE_SET_THRESHOLD = 1000;

function useSetLibrary(
  index: SetIndexState,
  wanted: boolean,
  prioritySetUrl: string | undefined,
): readonly LibraryEntry[] {
  const [entries, setEntries] = useState<readonly LibraryEntry[]>([]);
  // The urls rather than the rows: a new index object with the same bundles in
  // it is the same library, and the effect below refetches every set it names.
  const urls = index.status === 'ready' ? index.index.sets.map((row) => row.setUrl).join('\n') : '';
  const rows = index.status === 'ready' ? index.index.sets : null;
  useEffect(() => {
    if (!wanted || rows === null) return undefined;
    const controller = makeAbortController();
    let live = true;
    const ordered = [...rows].sort((left, right) => {
      const leftPriority =
        left.setUrl === prioritySetUrl ? 0 : (left.cardCount ?? 0) > LIBRARY_LARGE_SET_THRESHOLD ? 2 : 1;
      const rightPriority =
        right.setUrl === prioritySetUrl ? 0 : (right.cardCount ?? 0) > LIBRARY_LARGE_SET_THRESHOLD ? 2 : 1;
      return leftPriority - rightPriority;
    });
    const results = new Array<LibraryEntry | null>(rows.length).fill(null);
    const indexByUrl = new Map(rows.map((row, idx) => [row.setUrl, idx]));
    let cursor = 0;
    let completed = 0;
    const flush = (): void => {
      if (!live || controller.signal.aborted) return;
      setEntries(results.filter((entry): entry is LibraryEntry => entry !== null));
    };
    const worker = async (): Promise<void> => {
      while (live && !controller.signal.aborted) {
        const idx = cursor;
        cursor += 1;
        const row = ordered[idx];
        if (row === undefined) break;
        const entry = await loadLibraryEntry(row, controller.signal, true);
        if (!live || controller.signal.aborted) break;
        const origIdx = indexByUrl.get(row.setUrl);
        if (origIdx !== undefined) results[origIdx] = entry;
        completed += 1;
        if (
          row.setUrl === prioritySetUrl ||
          completed <= 3 ||
          (completed % 4 === 0 && completed < ordered.length)
        ) {
          flush();
        }
        if (cursor < ordered.length) await yieldToMainThread();
      }
    };
    const workers = Array.from({ length: Math.min(LIBRARY_LOAD_CONCURRENCY, ordered.length) }, () =>
      worker(),
    );
    void Promise.all(workers).then(() => {
      if (live && !controller.signal.aborted) flush();
    });
    return () => {
      live = false;
      controller.abort();
    };
    // `rows` is the value `urls` stands for, and it is a fresh array on every
    // render of a ready index; depending on it would refetch every set forever.
  }, [urls, wanted]);
  return entries;
}

/**
 * Reads the staged event log, keeping absent apart from broken.
 *
 * The same split `loadDeck` makes above, and the reason is the same one turn
 * further along: a 404 means nobody has recorded a game here yet and wants the
 * command, while a file that fails `readEventLog` wants the line the reader
 * refused — `EventLogError` carries one, and a person holding a stale log needs
 * to know which record went wrong rather than that something did.
 */
async function loadEventLog(url: string): Promise<ReplayState> {
  const response = await fetch(url).catch(() => null);
  if (response === null || !response.ok || servesPage(response)) return { status: 'absent' };
  const text = await response.text().catch(() => null);
  if (text === null) return { status: 'failed', message: `${url} could not be read to the end.` };
  try {
    return { status: 'ready', log: readEventLog(text) };
  } catch (cause: unknown) {
    if (cause instanceof EventLogError) return { status: 'failed', message: `${url}: ${cause.message}` };
    throw cause;
  }
}

function useEventLog(url: string | undefined): ReplayState {
  const [state, setState] = useState<ReplayState>(
    url === undefined ? { status: 'absent' } : { status: 'loading' },
  );
  useEffect(() => {
    if (url === undefined) {
      setState({ status: 'absent' });
      return undefined;
    }
    let live = true;
    setState({ status: 'loading' });
    void loadEventLog(url).then((next) => {
      if (live) setState(next);
    });
    return () => {
      live = false;
    };
  }, [url]);
  return state;
}

/**
 * The statistics log, as the same four states everything else here loads in.
 *
 * It used to be three, and the third was thrown away at the call site. A 404 is
 * `absent` — a checkout that has never run `npm run slice` has no log and
 * nothing is wrong — while a body the reader refuses is `failed` and carries
 * why.
 */
async function loadLog(url: string): Promise<AnalysisLogState> {
  const response = await fetch(url).catch(() => null);
  if (response === null || !response.ok || servesPage(response)) return { status: 'absent' };
  try {
    return { status: 'ready', log: readReplayLog(await response.text()) };
  } catch (cause: unknown) {
    return { status: 'failed', message: `${url}: ${cause instanceof Error ? cause.message : String(cause)}` };
  }
}

function useReplayLog(url: string | undefined): AnalysisLogState {
  const [state, setState] = useState<AnalysisLogState>(
    url === undefined ? { status: 'absent' } : { status: 'loading' },
  );
  useEffect(() => {
    if (url === undefined) {
      setState({ status: 'absent' });
      return undefined;
    }
    let live = true;
    setState({ status: 'loading' });
    void loadLog(url).then((next) => {
      if (live) setState(next);
    });
    return () => {
      live = false;
    };
  }, [url]);
  return state;
}

/**
 * The analysis documents, as a four-state load.
 *
 * `mtg-ey8g`: this is the hook whose three-state result used to be flattened
 * to `ReplayLog | null` plus a hint string at the call site, so "still reading"
 * and "could not read" reached the route only as prose and `absent` did not
 * exist at all. It exists here — a checkout that has never run `npm run
 * analyze` has no document, which is an ordinary state and a different one from
 * a document the reader refused.
 *
 * A 404 is `absent` rather than `failed` for the same reason `loadDeck` treats
 * it that way: nothing is wrong, the file has simply never been written.
 */
async function loadAnalysis(url: string): Promise<AnalysisRunsState> {
  const response = await fetch(url).catch(() => null);
  if (response === null || !response.ok || !servesJson(response)) return { status: 'absent' };
  let body: unknown;
  try {
    body = await response.json();
  } catch (cause: unknown) {
    const detail = cause instanceof Error ? cause.message : String(cause);
    return { status: 'failed', message: `${url} is not valid JSON (${detail}).` };
  }
  const { runs } = (body ?? {}) as { runs?: unknown };
  if (!Array.isArray(runs)) {
    return { status: 'failed', message: `${url} has no "runs" array, so it is not an analysis document.` };
  }
  try {
    const views: readonly AnalysisRunView[] = runs.map((run, index) => ({
      run: readAnalysisRun(run, `runs[${String(index)}]`),
      // The set file is staged separately and keyed to whatever `npm run play`
      // opened, which is not necessarily the set this run measured. Composition
      // says so rather than charting one set's cards under another's label.
      set: null,
    }));
    return { status: 'ready', runs: views };
  } catch (cause: unknown) {
    const detail = cause instanceof AnalysisDataError ? cause.message : String(cause);
    return { status: 'failed', message: detail };
  }
}

function useAnalysis(url: string | undefined): AnalysisRunsState {
  const [read, setRead] = useState<{ readonly url: string; readonly state: AnalysisRunsState } | null>(null);
  useEffect(() => {
    if (url === undefined) return undefined;
    let live = true;
    setRead({ url, state: { status: 'loading' } });
    void loadAnalysis(url).then((next) => {
      if (live) setRead({ url, state: next });
    });
    return () => {
      live = false;
    };
  }, [url]);
  if (url === undefined) return { status: 'absent' };
  return read?.url === url ? read.state : { status: 'loading' };
}

/**
 * The evidence snapshot, read by the same rule as `loadAnalysis`: a 404 or a
 * non-JSON answer is `absent`, and a file the reader refuses carries the
 * reader's own sentence, which names the field it tripped on.
 */
async function loadEvidence(url: string): Promise<EvidenceState> {
  const response = await fetch(url).catch(() => null);
  if (response === null || !response.ok || !servesJson(response)) return { status: 'absent' };
  let body: unknown;
  try {
    body = await response.json();
  } catch (cause: unknown) {
    const detail = cause instanceof Error ? cause.message : String(cause);
    return { status: 'failed', message: `${url} is not valid JSON (${detail}).` };
  }
  const read = readEvidenceSnapshot(body, url);
  return read.ok ? { status: 'ready', snapshot: read.snapshot } : { status: 'failed', message: read.message };
}

function useEvidence(url: string | undefined): EvidenceState {
  const [state, setState] = useState<EvidenceState>(
    url === undefined ? { status: 'absent' } : { status: 'loading' },
  );
  useEffect(() => {
    if (url === undefined) {
      setState({ status: 'absent' });
      return undefined;
    }
    let live = true;
    setState({ status: 'loading' });
    void loadEvidence(url).then((next) => {
      if (live) setState(next);
    });
    return () => {
      live = false;
    };
  }, [url]);
  return state;
}

async function loadCalibration(
  url: string,
  set: { readonly code: string; readonly fingerprint: string },
): Promise<CalibrationState> {
  const response = await fetch(url).catch(() => null);
  if (response === null || !response.ok || !servesJson(response)) return { status: 'absent' };
  let body: unknown;
  try {
    body = await response.json();
  } catch (cause: unknown) {
    return {
      status: 'invalid',
      message: `${url} is not valid JSON (${cause instanceof Error ? cause.message : String(cause)}).`,
    };
  }
  return classifyCalibration(body, set);
}

function useCalibration(
  url: string | undefined,
  setCode: string | null,
  setFingerprint: string | null,
  setStatus: PlaySetState['status'],
): CalibrationState {
  const [state, setState] = useState<CalibrationState>(
    url === undefined ? { status: 'absent' } : { status: 'loading' },
  );
  useEffect(() => {
    if (url === undefined) {
      setState({ status: 'absent' });
      return undefined;
    }
    if (setStatus === 'loading') return undefined;
    if (setCode === null || setFingerprint === null) {
      setState({ status: 'absent' });
      return undefined;
    }
    let live = true;
    setState({ status: 'loading' });
    void loadCalibration(url, { code: setCode, fingerprint: setFingerprint }).then((next) => {
      if (live) setState(next);
    });
    return () => {
      live = false;
    };
  }, [setCode, setFingerprint, setStatus, url]);
  return state;
}

async function loadRetune(url: string, calibration: CalibrationArtifact): Promise<RetuneState> {
  const response = await fetch(url).catch(() => null);
  if (response === null || !response.ok || !servesJson(response)) return { status: 'absent' };
  let body: unknown;
  try {
    body = await response.json();
  } catch (cause: unknown) {
    return {
      status: 'invalid',
      message: `${url} is not valid JSON (${cause instanceof Error ? cause.message : String(cause)}).`,
    };
  }
  return classifyRetune(body, calibration);
}

function useRetune(url: string | undefined, calibration: CalibrationState): RetuneState {
  const [state, setState] = useState<RetuneState>(
    calibration.status === 'ready' && url === undefined
      ? { status: 'absent' }
      : calibration.status === 'loading'
        ? { status: 'loading' }
        : calibration.status === 'ready'
          ? { status: 'loading' }
          : {
              status: 'blocked',
              message: 'Calibration must be ready before retune evidence can be examined.',
            },
  );
  useEffect(() => {
    if (calibration.status === 'loading') return undefined;
    if (calibration.status !== 'ready') {
      setState({
        status: 'blocked',
        message: 'Calibration must be ready before retune evidence can be examined.',
      });
      return undefined;
    }
    if (url === undefined) {
      setState({ status: 'absent' });
      return undefined;
    }
    let live = true;
    setState({ status: 'loading' });
    void loadRetune(url, calibration.artifact).then((next) => {
      if (live) setState(next);
    });
    return () => {
      live = false;
    };
  }, [calibration, url]);
  return state;
}

/** The state a set is in while the index that names its url is still on its way. */
const SET_PENDING: StagedSet = {
  state: { status: 'loading' },
  origin: 'custom',
  name: null,
  code: null,
  fingerprint: null,
  reduction: null,
};

/**
 * The urls this render reads its set, art and decks from.
 *
 * A bundle answers for all three of its parts or for none of them, and the
 * `??` that would look natural here is the bug: a selected set with no art
 * manifest falling back to the flat `art.json` is the previous set's art
 * resolved against this set's card ids, which is exactly the failure the bundle
 * was introduced to end. So the flat props answer only when there is no index
 * at all.
 */
interface SetSources {
  readonly setUrl: string | undefined;
  readonly artUrl: string | undefined;
  readonly preconUrl: string | undefined;
  readonly analysisUrl: string | undefined;
  readonly replayUrl: string | undefined;
  readonly calibrationUrl: string | undefined;
  /** True while the index is still loading, so nothing is fetched or dealt yet. */
  readonly pending: boolean;
  /** The selected row, or null when nothing indexed this page. */
  readonly row: StagedSetRow | null;
}

function setSources(index: SetIndexState, stem: string | null, props: LabAppProps): SetSources {
  if (index.status === 'loading') {
    return {
      setUrl: undefined,
      artUrl: undefined,
      preconUrl: undefined,
      analysisUrl: undefined,
      replayUrl: undefined,
      calibrationUrl: undefined,
      pending: true,
      row: null,
    };
  }
  if (index.status !== 'ready') {
    return {
      setUrl: props.setUrl,
      artUrl: props.artUrl,
      preconUrl: props.preconUrl,
      analysisUrl: props.analysisUrl,
      replayUrl: props.replayUrl,
      calibrationUrl: props.calibrationUrl,
      pending: false,
      row: null,
    };
  }
  const row = selectedRow(index.index, stem);
  const isDefault = row.stem === index.index.selected;
  return {
    setUrl: staticAssetUrl(row.setUrl),
    artUrl: staticAssetUrl(row.artUrl),
    preconUrl: staticAssetUrl(row.preconUrl),
    analysisUrl: staticAssetUrl(row.analysisUrl) ?? (isDefault ? props.analysisUrl : undefined),
    replayUrl: staticAssetUrl(row.replayUrl) ?? (isDefault ? props.replayUrl : undefined),
    calibrationUrl: staticAssetUrl(row.calibrationUrl) ?? props.calibrationUrl,
    pending: false,
    row,
  };
}

/**
 * The kernel sets a Play section offers.
 *
 * `mtg-a982g.5`. The index is the list when there is one. Without an index
 * there is still a set when the launcher passed one flat, and it is a source
 * with no row: `setSources` already reads the empty stem as *the flat props*,
 * and one source draws no chips at all (`../routes/play/SourceChoice.ts`), so
 * the name it carries is only ever read when a printed format is staged beside
 * a flat set, which no launcher does.
 */
function kernelSourceRows(
  index: SetIndexState,
  props: LabAppProps,
): readonly (Pick<
  StagedSetRow,
  'stem' | 'name' | 'origin' | 'nativeLimitedModes' | 'nativeConstructedInventoryUrl'
> &
  Partial<Pick<StagedSetRow, 'code' | 'commanderTableUrl' | 'artUrl'>>)[] {
  if (index.status === 'ready') return index.index.sets;
  if (index.status === 'loading' || props.setUrl === undefined) return [];
  return [{ stem: '', name: PLAY_UNNAMED_SET, origin: 'custom' }];
}

type StagedCommanderState =
  | { readonly status: 'absent' | 'loading' }
  | { readonly status: 'failed'; readonly message: string }
  | { readonly status: 'ready'; readonly table: CommanderTable };

function useStagedCommanderTable(url: string | undefined): StagedCommanderState {
  const [read, setRead] = useState<{ readonly url: string; readonly state: StagedCommanderState } | null>(
    null,
  );
  useEffect(() => {
    if (url === undefined) return;
    let live = true;
    setRead({ url, state: { status: 'loading' } });
    void fetch(url)
      .then(async (response) => {
        if (!response.ok || !servesJson(response)) {
          return {
            status: 'failed' as const,
            message: `${url} could not be read: commander table is missing`,
          };
        }
        const parsed = CommanderTableSchema.safeParse((await response.json()) as unknown);
        if (!parsed.success) {
          return { status: 'failed' as const, message: `${url} is not a valid Commander table` };
        }
        const table: CommanderTable = {
          setCode: parsed.data.setCode,
          decks: parsed.data.decks,
          ...(parsed.data.art === undefined ? {} : { art: parsed.data.art }),
          ...(parsed.data.backArt === undefined ? {} : { backArt: parsed.data.backArt }),
        };
        return { status: 'ready' as const, table };
      })
      .catch((cause: unknown) => ({
        status: 'failed' as const,
        message: `${url} could not be read: ${cause instanceof Error ? cause.message : String(cause)}`,
      }))
      .then((next) => {
        if (live) setRead({ url, state: next });
      });
    return () => {
      live = false;
    };
  }, [url]);
  if (url === undefined) return { status: 'absent' };
  return read !== null && read.url === url ? read.state : { status: 'loading' };
}

/**
 * The catalog, and the token sheet when one is named. A named sheet that
 * cannot be read fails the cube rather than opening it: a cube whose tokens
 * silently draw the pending frame is the state the sheet exists to end.
 */
export async function loadLegacyCube(
  url: string,
  tokensUrl: string | undefined,
): Promise<LegacyCubeCatalogState> {
  const response = await fetch(url).catch(() => null);
  if (response === null || !response.ok || !servesJson(response)) return { status: 'absent' };
  try {
    const body: unknown = await response.json();
    const catalog = await readLegacyCubeCatalog(body);
    if (tokensUrl === undefined) return { status: 'ready', catalog };
    const sheet = await fetch(tokensUrl).catch(() => null);
    if (sheet === null || !sheet.ok || !servesJson(sheet)) {
      return { status: 'failed', message: `${tokensUrl} could not be read: the token sheet is not staged` };
    }
    return { status: 'ready', catalog, tokens: parsePrintedTokenPrintings(await sheet.json()).tokens };
  } catch (cause: unknown) {
    return {
      status: 'failed',
      message: `${url} could not be read: ${cause instanceof Error ? cause.message : String(cause)}`,
    };
  }
}

/** The official cube is an independent printed artifact, never a DSL-card fallback. */
function useLegacyCube(url: string | undefined, tokensUrl: string | undefined): LegacyCubeCatalogState {
  const [state, setState] = useState<LegacyCubeCatalogState>(
    url === undefined ? { status: 'absent' } : { status: 'loading' },
  );
  useEffect(() => {
    if (url === undefined) {
      setState({ status: 'absent' });
      return undefined;
    }
    let live = true;
    setState({ status: 'loading' });
    void loadLegacyCube(url, tokensUrl).then((next) => {
      if (live) setState(next);
    });
    return () => {
      live = false;
    };
  }, [url, tokensUrl]);
  return state;
}

function useLegacyCubeForgeReady(
  url: string | undefined,
  catalog: LegacyCubeCatalogState,
): LegacyCubeForgeReadyState {
  const [state, setState] = useState<LegacyCubeForgeReadyState>(
    url === undefined ? { status: 'absent' } : { status: 'loading' },
  );
  const catalogHash = catalog.status === 'ready' ? catalog.catalog.contentSha256 : null;
  useEffect(() => {
    if (url === undefined) {
      setState({ status: 'absent' });
      return undefined;
    }
    if (catalog.status !== 'ready') {
      setState({ status: 'loading' });
      return undefined;
    }
    let live = true;
    setState({ status: 'loading' });
    void fetch(url)
      .then(async (response) => {
        if (!response.ok || !servesJson(response)) return { status: 'absent' } as const;
        const body: unknown = await response.json();
        return {
          status: 'ready',
          pool: await readLegacyCubeForgeReadyPool(body, catalog.catalog),
        } as const;
      })
      .catch((cause: unknown) => ({
        status: 'failed' as const,
        message: `${url} could not be read: ${cause instanceof Error ? cause.message : String(cause)}`,
      }))
      .then((next) => {
        if (live) setState(next);
      });
    return () => {
      live = false;
    };
  }, [url, catalogHash]);
  return state;
}

type NativeConstructedState =
  | { readonly status: 'absent' | 'loading' }
  | { readonly status: 'failed'; readonly message: string }
  | {
      readonly status: 'ready';
      readonly inventory: NativeConstructedInventory;
      readonly cards: ReadonlyMap<string, DslCard>;
    };

function useNativeConstructed(
  inventoryUrl: string | undefined,
  setUrl: string | undefined,
  formatId: string | undefined,
): NativeConstructedState {
  const key =
    inventoryUrl === undefined || setUrl === undefined ? null : JSON.stringify([inventoryUrl, setUrl]);
  const [read, setRead] = useState<{ readonly key: string; readonly state: NativeConstructedState } | null>(
    null,
  );
  useEffect(() => {
    if (key === null || inventoryUrl === undefined || setUrl === undefined || formatId === undefined) return;
    const label = formatId.toUpperCase();
    let live = true;
    setRead({ key, state: { status: 'loading' } });
    void Promise.all([fetch(inventoryUrl), loadSet(setUrl)])
      .then(async ([response, set]): Promise<NativeConstructedState> => {
        if (!response.ok || !servesJson(response)) throw new Error(`${inventoryUrl} is not available.`);
        const inventory = readNativeConstructedInventory(await response.json());
        if (set.status !== 'ready')
          throw new Error(set.status === 'failed' ? set.message : `${setUrl} is not available.`);
        if (set.code !== label) throw new Error(`Native ${label} requires the matching executable set.`);
        if (!(await nativeConstructedQualified(inventory, set.cards)))
          throw new Error(`Native ${label} assets do not match the qualified Constructed decks.`);
        return { status: 'ready', inventory, cards: new Map(set.cards.map((card) => [card.id, card])) };
      })
      .catch((cause: unknown): NativeConstructedState => ({
        status: 'failed',
        message: `Native Constructed could not be loaded: ${cause instanceof Error ? cause.message : String(cause)}`,
      }))
      .then((state) => {
        if (live) setRead({ key, state });
      });
    return () => {
      live = false;
    };
  }, [key, inventoryUrl, setUrl]);
  return key === null ? { status: 'absent' } : read?.key === key ? read.state : { status: 'loading' };
}

export function LabApp(props: LabAppProps): ReactElement {
  const sourceRouter = useHashRoute();
  const { mode: browsingMode, sub: browsingSub } = sourceRouter.route;
  const analysisActive = browsingMode === 'analysis';
  const replayActive = analysisActive && browsingSub === 'replay';
  const evidence = useEvidence(analysisActive ? props.evidenceUrl : undefined);
  const setIndex = useSetIndex(props.setIndexUrl);
  const legacyCube = useLegacyCube(props.legacyCubeUrl, props.legacyCubeTokensUrl);
  const legacyCubeCalibration = useAdvisorCalibration(
    props.legacyCubeCalibrationUrl,
    legacyCube.status === 'ready' ? legacyCube.catalog.contentSha256 : undefined,
  );
  const legacyCubeForgeReady = useLegacyCubeForgeReady(props.legacyCubeForgeReadyUrl, legacyCube);
  const legacyForgeId =
    legacyCube.status === 'ready' ? `forge-${legacyCube.catalog.forgeVersion}` : 'forge-2.0.14';
  const defaultLegacyBackend = useMemo(() => httpObservedBackend({ id: legacyForgeId }), [legacyForgeId]);
  const legacyCubeBackend = props.legacyCubeBackend ?? defaultLegacyBackend;
  // The shell reads the same hash a moment later and this subscribes to it a
  // second time, which costs one listener: the whole of what this render needs
  // from the route is whether the Cards tab is the one being drawn, and that
  // decides whether the other staged bundles are fetched at all.
  // Three tabs read every staged set rather than one: the Cards gallery browses
  // them, the Constructed pool is their union (`mtg-nwn1`), and the Play tab
  // offers the decks the workbench built, which are not cut from the set this
  // tab happens to be showing — Vessari-v3 names four staged sets and its lands are
  // M11 printings (`mtg-pxdo`). Without them the union is empty there and every
  // built deck resolves to nothing.
  //
  // **Play pays that cost only when there is something to spend it on.**
  // `mtg-tewc.8` bought the read for the Cards tab on the argument that a lab
  // opened on Play has no reason to parse the two sets it is not playing, and
  // that argument still holds with no deck server: one cheap request settles it
  // before any set is fetched.
  const savedRouteId =
    sourceRouter.route.mode === 'analysis' && sourceRouter.route.sub === 'replay'
      ? (sourceRouter.route.params['saved'] ?? null)
      : null;
  const savedRouteRecord = useMemo(
    () => (savedRouteId === null || savedRouteId === '' ? null : readSavedGameRecord(savedRouteId)),
    [savedRouteId],
  );
  const resumedSavedGameId =
    sourceRouter.route.mode === 'play' ? (sourceRouter.route.params['savedGame'] ?? null) : null;
  const resumedSavedGameRecord = useMemo(
    () =>
      resumedSavedGameId === null || resumedSavedGameId === ''
        ? null
        : readSavedGameRecord(resumedSavedGameId),
    [resumedSavedGameId],
  );
  const activeSavedRecord = savedRouteRecord ?? resumedSavedGameRecord;
  const onSavedReplay = activeSavedRecord !== null;
  const stagedSetRows = setIndex.status === 'ready' ? setIndex.index.sets : EMPTY_STAGED_ROWS;
  const replayMatchedRow = useMemo(
    () => (activeSavedRecord === null ? undefined : findReplaySetRow(stagedSetRows, activeSavedRecord)),
    [activeSavedRecord, stagedSetRows],
  );
  const replayCommanderRow = useMemo(
    () =>
      activeSavedRecord === null || activeSavedRecord.format !== 'commander'
        ? undefined
        : findReplayCommanderRow(stagedSetRows, activeSavedRecord, props.commanderTable),
    [activeSavedRecord, stagedSetRows, props.commanderTable],
  );
  const replayNativeRow = useMemo(
    () => (activeSavedRecord === null ? undefined : findReplayNativeRow(stagedSetRows, activeSavedRecord)),
    [activeSavedRecord, stagedSetRows],
  );
  const mobileNative = isMobileNativeApp();
  const effectiveHiddenSubs = useMemo<readonly UiSub[] | undefined>(
    () => resolveMobileHiddenSubs(props.hiddenSubs, mobileNative),
    [props.hiddenSubs, mobileNative],
  );
  // Whether the Decks section has a game on its table, so the shell keeps its
  // standing notice off the board there the way it does on Play (`../app/App.ts`).
  const [seated, setSeated] = useState(false);
  // The same fact for a printed landing: the Commander decks seat a Forge table
  // in their own state rather than in the hash, so the frame is told rather than
  // reading it off the route (`../routes/play/PlayLanding.ts` drops its header
  // and its chips while a game is on).
  const [printedPlaying, setPrintedPlaying] = useState(false);
  const hasBuiltDecks = useShelfPresence();
  const browsing =
    browsingMode === 'cards' ||
    ((browsingMode === 'play' || (browsingMode === 'customize' && browsingSub === 'decks')) && hasBuiltDecks);
  const printedIndex = usePrintedFormatIndex(props.printedFormatIndexUrl);
  const printedRows = printedFormatRows(printedIndex);
  const compiledMomirState = useCompiledMomirState(props.compiledMomirUrl);
  const compiledBattleBoxState = useCompiledBattleBoxState(props.compiledBattleBoxUrl);
  const compiledMomir = compiledMomirState.status === 'ready' ? compiledMomirState.data : null;
  const compiledBattleBox = compiledBattleBoxState.status === 'ready' ? compiledBattleBoxState.data : null;
  const fetchedHistoricalDecks = useCompiledHistoricalDecks(
    props.compiledHistoricalDecks === undefined ? props.compiledHistoricalDecksUrl : undefined,
  );
  const compiledHistoricalDecks =
    props.compiledHistoricalDecks !== undefined ? props.compiledHistoricalDecks : fetchedHistoricalDecks;
  const historicalSourceParam = sourceRouter.route.params['source'] ?? null;
  const historicalCohortId =
    sourceRouter.route.mode === 'play' &&
    sourceRouter.route.sub === 'constructed' &&
    historicalSourceParam !== null &&
    historicalSourceParam.startsWith(HISTORICAL_SOURCE_PREFIX)
      ? historicalSourceParam.slice(HISTORICAL_SOURCE_PREFIX.length)
      : null;
  const learnToPlayLevelId =
    sourceRouter.route.mode === 'play' &&
    sourceRouter.route.sub === 'constructed' &&
    historicalSourceParam !== null &&
    historicalSourceParam.startsWith(LEARN_TO_PLAY_SOURCE_PREFIX)
      ? historicalSourceParam.slice(LEARN_TO_PLAY_SOURCE_PREFIX.length)
      : null;
  const jumpstartActive =
    sourceRouter.route.mode === 'play' &&
    sourceRouter.route.sub === 'library' &&
    sourceRouter.route.params['view'] === 'jumpstart';
  const linkedStem =
    sourceRouter.route.params['cube'] === LEGACY_CUBE_FORMAT
      ? LEGACY_CUBE_FORMAT
      : (sourceRouter.route.params['source'] ?? null);
  /**
   * What this Play section can be played with, and which of them it is showing.
   *
   * `mtg-a982g.5`. The four sections do not offer the same things -- Constructed
   * is the kernel's, Draft adds every printed format that deals one and the
   * cube, Commander is the printed decks -- so the list is worked out per
   * section (`../routes/play/sources.ts`) and the hash is narrowed to it. A
   * `?source=` naming something this section does not offer is a link made on
   * another tab rather than an error, so it resolves to the staged set instead
   * of drawing a page that cannot deal.
   *
   * Off Play the hash still names the source outright: Cards and Customize
   * browse one set at a time and the header's picker is what chooses it there.
   */
  const playList = playSources(playSub(sourceRouter.route), {
    kernel: kernelSourceRows(setIndex, props),
    printed: printedRows,
    cube: props.nativeOnly === true ? false : props.legacyCubeUrl !== undefined,
    localCommander:
      props.commanderTable !== undefined && props.commanderTable !== null
        ? commanderTableName(props.commanderTable)
        : false,
    ...(compiledMomir === null ? {} : { compiledMomir: compiledMomirName(compiledMomir) }),
    ...(compiledBattleBox === null
      ? {}
      : {
          battleBoxes: compiledBattleBox.presets.map((preset) => ({
            stem: preset.id,
            name: battleBoxPresetChipName(preset),
          })),
        }),
    nativeCubes: PLAYABLE_CUBES.map((cube) => ({
      id: cube.id,
      name: cube.name,
      origin: cube.origin === 'Taproom Curated' ? ('custom' as const) : ('official' as const),
    })),
    ...(props.nativeOnly === true ? { nativeOnly: true } : {}),
  });
  const onPlay = sourceRouter.route.mode === 'play';
  // Nothing is resolved while the generated index is still on its way. A lab
  // that stages both would otherwise open a printed format for the one frame
  // before the index lands and then swap the page out from under the reader,
  // which is the same rule `setSources` follows for the set document itself.
  const playSource =
    onPlay && setIndex.status !== 'loading'
      ? resolvePlaySource(
          sourceRouter.route.params,
          playList,
          setIndex.status === 'ready' ? setIndex.index.selected : null,
        )
      : null;
  const activeNativeCube = playSource?.kind === 'native-cube' ? (cubeById(playSource.cubeId) ?? null) : null;
  const chosenStem = onPlay ? (playSource?.stem ?? null) : linkedStem;
  const cubeSelected = chosenStem === LEGACY_CUBE_FORMAT;
  const printed = usePrintedSelection(printedIndex, chosenStem);
  const gatewayReadiness = useGatewayReadiness(
    props.nativeOnly === true ? null : onPlay && printed.selected ? printed.formatId : null,
  );
  const nativeFormatId =
    printed.formatId !== null && NATIVE_CONSTRUCTED_FORMATS.has(printed.formatId)
      ? printed.formatId
      : undefined;
  const nativeLabel = (nativeFormatId ?? 'm11').toUpperCase();
  const nativeEligible =
    onPlay &&
    sourceRouter.route.sub === 'constructed' &&
    nativeFormatId !== undefined &&
    playOpponentProps(sourceRouter).opponent === 'bot';
  const nativeRow =
    setIndex.status === 'ready'
      ? setIndex.index.sets.find(
          (row) =>
            row.code === nativeLabel &&
            row.origin === 'official' &&
            row.nativeConstructedInventoryUrl !== undefined,
        )
      : undefined;
  const nativeInventoryUrl = nativeEligible
    ? setIndex.status === 'ready'
      ? nativeRow?.nativeConstructedInventoryUrl
      : setIndex.status === 'absent'
        ? props.nativeConstructedInventoryUrl
        : undefined
    : undefined;
  const nativeSetUrl =
    setIndex.status === 'ready' ? (nativeRow?.nativeConstructedSetUrl ?? nativeRow?.setUrl) : props.setUrl;
  const nativeConstructed = useNativeConstructed(nativeInventoryUrl, nativeSetUrl, nativeFormatId);
  const baseNativeArtFor = useArt(
    nativeInventoryUrl === undefined ? undefined : nativeRow?.artUrl,
    'official',
  );
  const nativeTokenUrls = useMemo(
    () =>
      nativeInventoryUrl === undefined
        ? []
        : officialTokenSheetUrls(
            printedRows,
            nativeRow?.stem ?? nativeFormatId ?? 'm11',
            props.legacyCubeTokensUrl,
            props.officialTokensUrl,
          ),
    [nativeInventoryUrl, printedRows, nativeRow?.stem, props.legacyCubeTokensUrl, props.officialTokensUrl],
  );
  const nativeTokens = useTokenPrintings(nativeTokenUrls);
  const nativeInventory = nativeConstructed.status === 'ready' ? nativeConstructed.inventory : null;
  const nativeArtFor = useMemo(
    () =>
      withTokenArtFallback(
        withNativeInventoryArtFallback(baseNativeArtFor, nativeInventory, 'official'),
        nativeTokens,
        'official',
      ),
    [baseNativeArtFor, nativeInventory, nativeTokens],
  );
  const { route: sourceRoute, landing: sourceLanding, setParams: setSourceParams } = sourceRouter;
  const nativeGameKey = useMemo(() => {
    const params: Record<string, string> = { ...sourceRoute.params };
    delete params['autoplay'];
    return JSON.stringify([
      routeHash({ ...sourceRoute, params }),
      sourceLanding,
      nativeInventoryUrl,
      nativeSetUrl,
    ]);
  }, [sourceRoute, sourceLanding, nativeInventoryUrl, nativeSetUrl]);
  const [nativeGame, setNativeGame] = useState<{
    readonly key: string;
    readonly config: PlayConfig;
    readonly checkpoint: { readonly key: string; readonly saved: LocalCheckpoint | null };
  } | null>(null);
  if (nativeGame !== null && (nativeGame.key !== nativeGameKey || !nativeEligible)) setNativeGame(null);
  const printedNativeFormat =
    printed.state.status === 'ready'
      ? (printed.state.value.kind === 'constructed'
          ? printed.state.value.loaded
          : printed.state.value.constructed
        )?.format
      : undefined;
  const nativeReady =
    nativeEligible &&
    nativeConstructed.status === 'ready' &&
    nativeFormatId !== undefined &&
    printedNativeFormat !== undefined &&
    nativeFormatPinned(nativeFormatId, printedNativeFormat.contentSha256)
      ? nativeConstructed
      : null;
  const nativeMatchId = sourceRouter.route.params[NATIVE_MATCH_PARAM];
  const yourNativeId = sourceRouter.route.params[PRECON_DECK_PARAM];
  const theirNativeId = sourceRouter.route.params[PRECON_OPPONENT_PARAM];
  const nativeSourceKey = JSON.stringify(['printed-native', nativeInventoryUrl, nativeSetUrl]);
  const kernelOpponent = useOpponent();
  const [startedOver, setStartedOver] = useState<readonly string[]>([]);
  const [eraTourFinishedMatchKey, setEraTourFinishedMatchKey] = useState<string | null>(null);
  const activeRouteQuickEmblemsParam = sourceRouter.route.params[QUICK_EMBLEM_PARAM];
  const activeRouteQuickEmblems = useMemo(
    () => decodeQuickEmblemsParam(activeRouteQuickEmblemsParam),
    [activeRouteQuickEmblemsParam],
  );
  const savedNativeGame = useMemo(() => {
    if (nativeMatchId === undefined || nativeReady === null || nativeFormatId === undefined) return null;
    const snapshot = readNativeMatch(nativeFormatId, nativeMatchId);
    if (
      snapshot === null ||
      snapshot.requested[0] !== (yourNativeId ?? null) ||
      snapshot.requested[1] !== (theirNativeId ?? null)
    )
      return null;
    const key = nativeMatchCheckpointKey(nativeSourceKey, nativeMatchId, snapshot.decks, snapshot.seed);
    try {
      const dealFor = (opponent: OpponentKind) =>
        dealNativeConstructedGame(
          nativeReady.inventory,
          nativeReady.cards,
          nativeFormatId,
          snapshot.decks,
          snapshot.seed,
          {
            opponent,
            ...(activeRouteQuickEmblems.length > 0 ? { quickEmblems: activeRouteQuickEmblems } : {}),
          },
        );
      if (startedOver.includes(key)) {
        return {
          config: dealFor(kernelOpponent.kind),
          key,
          checkpoint: { key, saved: null },
          older: false,
        };
      }
      const opened = openCheckpoint(key, snapshot.seed, (read) => dealFor(read.strong ? 'strong' : 'greedy'));
      if ('refused' in opened) {
        return {
          config: dealFor(kernelOpponent.kind),
          key,
          checkpoint: { key, saved: null },
          older: true,
        };
      }
      if (opened.saved === null) return null;
      return {
        config: dealFor(opened.saved.strong ? 'strong' : 'greedy'),
        key,
        checkpoint: { key, saved: opened.saved },
        older: false,
      };
    } catch {
      return null;
    }
  }, [
    nativeMatchId,
    nativeReady,
    nativeSourceKey,
    nativeFormatId,
    yourNativeId,
    theirNativeId,
    startedOver,
    kernelOpponent.kind,
    activeRouteQuickEmblems,
  ]);
  const nativeLaunch = useMemo<NativeConstructedLaunch | undefined>(() => {
    if (nativeReady === null || nativeFormatId === undefined) return undefined;
    return {
      formatId: nativeFormatId,
      parityVerified: true,
      cards: nativeReady.cards,
      availableDeckIds:
        nativeReady.inventory.formats
          .find((format) => format.id === nativeFormatId)
          ?.decks.filter((deck) => deck.native.kind === 'available')
          .map((deck) => deck.id) ?? [],
      onPlay: (deckIds) => {
        const seed = sourceRoute.params['seed'] ?? newSeed(`${nativeFormatId}/match`);
        const dealFor = (opponent: OpponentKind) =>
          dealNativeConstructedGame(nativeReady.inventory, nativeReady.cards, nativeFormatId, deckIds, seed, {
            opponent,
            ...(activeRouteQuickEmblems.length > 0 ? { quickEmblems: activeRouteQuickEmblems } : {}),
          });
        const config = dealFor(kernelOpponent.kind);
        // A game started without a seed in its link, which is every game in a shell that cannot
        // take a link, is kept as a saved match so the Resume list can reopen it.
        if (
          typeof deckIds[0] !== 'string' ||
          typeof deckIds[1] !== 'string' ||
          sourceRoute.params['seed'] === undefined
        ) {
          const id = newSeed(`${nativeFormatId}/saved-match`);
          if (
            !saveNativeMatch(nativeFormatId, id, {
              seed: config.setup.seed,
              requested: [yourNativeId ?? null, theirNativeId ?? null],
              decks: [...deckIds],
            })
          )
            throw new Error(`This device could not save the ${nativeLabel} match.`);
          const params: Record<string, string> = {
            ...sourceRoute.params,
            [NATIVE_MATCH_PARAM]: id,
          };
          delete params['autoplay'];
          const key = nativeMatchCheckpointKey(nativeSourceKey, id, deckIds, config.setup.seed);
          setNativeGame({
            key: JSON.stringify([
              routeHash({ ...sourceRoute, params }),
              sourceLanding,
              nativeInventoryUrl,
              nativeSetUrl,
            ]),
            config,
            checkpoint: { key, saved: null },
          });
          setSourceParams({ [NATIVE_MATCH_PARAM]: id, autoplay: '' });
          return;
        }
        const key = localCheckpointKey(nativeSourceKey, deckIds[0], deckIds[1], config.setup.seed);
        const opened = openCheckpoint(key, config.setup.seed, (read) =>
          dealFor(read.strong ? 'strong' : 'greedy'),
        );
        if ('refused' in opened)
          throw new Error(
            `This ${nativeLabel} game has a saved checkpoint on older rules that cannot be reopened.`,
          );
        setNativeGame({
          key: nativeGameKey,
          config: opened.saved === null ? config : dealFor(opened.saved.strong ? 'strong' : 'greedy'),
          checkpoint: { key, saved: opened.saved },
        });
        if (sourceRoute.params['autoplay'] !== undefined) {
          setSourceParams({ autoplay: '' });
        }
      },
    };
  }, [
    nativeReady,
    nativeFormatId,
    nativeLabel,
    nativeSourceKey,
    nativeGameKey,
    nativeInventoryUrl,
    nativeSetUrl,
    sourceRoute,
    sourceLanding,
    setSourceParams,
    yourNativeId,
    theirNativeId,
    kernelOpponent.kind,
  ]);
  const autoplayNative = sourceRoute.params['autoplay'] === '1';
  const autoplayedNativeKeyRef = useRef<string | null>(null);
  useEffect(() => {
    if (!autoplayNative) {
      autoplayedNativeKeyRef.current = null;
      return;
    }
    if (nativeLaunch === undefined || nativeMatchId !== undefined) return;
    if (nativeGame?.key === nativeGameKey || autoplayedNativeKeyRef.current === nativeGameKey) return;
    const available = nativeLaunch.availableDeckIds;
    const deck0 =
      yourNativeId !== undefined && available.includes(yourNativeId) ? yourNativeId : available[0];
    const deck1 =
      theirNativeId !== undefined && available.includes(theirNativeId)
        ? theirNativeId
        : (available.find((id) => id !== deck0) ?? deck0);
    if (deck0 === undefined || deck1 === undefined) return;
    autoplayedNativeKeyRef.current = nativeGameKey;
    nativeLaunch.onPlay([deck0, deck1]);
  }, [
    autoplayNative,
    nativeLaunch,
    nativeMatchId,
    nativeGame?.key,
    nativeGameKey,
    yourNativeId,
    theirNativeId,
  ]);
  // Asked once, here rather than in the cell, because the answer decides whether
  // the network column is live at all and the cell that would ask is the one the
  // answer draws (`../routes/play/OpponentChoice.ts` mounts the open column's
  // body only when it can deal).
  const tableServer = useTableServer(DEFAULT_TABLE_BASE);
  // A precon table is Commander, and a table opened without saying so is a
  // twenty-life game with no command zone. Only the loaded selection knows the
  // format's rules, so they are read here and handed to the start control.
  const forgeRules =
    printed.state.status === 'ready' && printed.state.value.kind === 'constructed'
      ? preconMatchRules(printed.state.value.loaded.format)
      : undefined;
  const stagedCommanderUrl =
    playSource?.kind === 'commander-table'
      ? playSource.commanderTableUrl
      : replayCommanderRow?.commanderTableUrl;
  const stagedCommander = useStagedCommanderTable(stagedCommanderUrl);
  const localCommander =
    chosenStem === 'local-commander'
      ? (props.commanderTable ?? null)
      : playSource?.kind === 'commander-table' && stagedCommander.status === 'ready'
        ? stagedCommander.table
        : null;
  const replayCommanderTable =
    onSavedReplay && activeSavedRecord.format === 'commander'
      ? stagedCommander.status === 'ready'
        ? stagedCommander.table
        : (props.commanderTable ?? null)
      : null;
  const activeCommanderTable = localCommander ?? replayCommanderTable;
  const commanderArtScope: SetOrigin =
    playSource?.kind === 'commander-table'
      ? playSource.origin
      : onSavedReplay
        ? (replayCommanderRow?.origin ?? replayMatchedRow?.origin ?? 'official')
        : 'custom';
  const commanderArtUrl =
    playSource?.kind === 'commander-table'
      ? (playSource.artUrl ??
        (setIndex.status === 'ready'
          ? setIndex.index.sets.find((row) => row.stem === playSource.tableStem)?.artUrl
          : undefined))
      : activeCommanderTable !== null && setIndex.status === 'ready'
        ? (replayCommanderRow?.artUrl ??
          replayMatchedRow?.artUrl ??
          setIndex.index.sets.find(
            (row) => row.code?.toUpperCase() === activeCommanderTable.setCode.toUpperCase(),
          )?.artUrl ??
          setIndex.index.sets.find(
            (row) =>
              row.origin === 'custom' &&
              row.artUrl !== undefined &&
              activeCommanderTable.decks.some((deck) =>
                deck.cards.some((card) => card.set.code === row.code),
              ),
          )?.artUrl)
        : undefined;
  const askedCardsSet =
    sourceRouter.route.mode === 'cards' && sourceRouter.route.sub === 'gallery'
      ? (sourceRouter.route.params['set'] ?? '')
      : '';
  const viewingFormatPool = askedCardsSet.startsWith('pool:');
  const onTablePlaySub =
    sourceRouter.route.mode === 'play' &&
    (sourceRouter.route.sub === 'momir' ||
      sourceRouter.route.sub === 'battle-box' ||
      sourceRouter.route.sub === 'commander');
  const tableArtNeeded =
    onTablePlaySub ||
    localCommander !== null ||
    playSource?.kind === 'commander-table' ||
    playSource?.kind === 'compiled-momir' ||
    playSource?.kind === 'battle-box' ||
    playSource?.kind === 'native-cube' ||
    historicalCohortId !== null ||
    learnToPlayLevelId !== null ||
    jumpstartActive ||
    onSavedReplay ||
    viewingFormatPool;
  const baseTableArtFor = useArt(
    tableArtNeeded ? (props.nativeTableArtUrl ?? commanderArtUrl) : undefined,
    'custom',
  );
  const commanderFallbackArtFor = useArt(
    (activeCommanderTable !== null || playSource?.kind === 'commander-table') &&
      commanderArtUrl !== undefined &&
      commanderArtUrl !== props.nativeTableArtUrl
      ? commanderArtUrl
      : undefined,
    commanderArtScope,
  );
  const commanderTableArtMaps = useMemo(
    () =>
      artMapsFromDecks(
        activeCommanderTable?.decks ?? [],
        activeCommanderTable?.art,
        activeCommanderTable?.backArt,
      ),
    [activeCommanderTable],
  );
  const replayTokenStem = onSavedReplay
    ? (replayCommanderRow?.stem ?? replayMatchedRow?.stem ?? activeSavedRecord.setCode)
    : null;
  const tableTokenUrls = useMemo(
    () =>
      tableArtNeeded
        ? officialTokenSheetUrls(
            printedRows,
            replayTokenStem,
            props.legacyCubeTokensUrl,
            props.officialTokensUrl,
          )
        : [],
    [tableArtNeeded, printedRows, replayTokenStem, props.legacyCubeTokensUrl, props.officialTokensUrl],
  );
  const tableTokens = useTokenPrintings(tableTokenUrls);
  const tableArtFor = useMemo(() => {
    const manifestComposed =
      (activeCommanderTable !== null || playSource?.kind === 'commander-table') &&
      commanderArtUrl !== undefined &&
      commanderArtUrl !== props.nativeTableArtUrl
        ? composeArtResolvers(commanderFallbackArtFor, baseTableArtFor)
        : baseTableArtFor;
    const withMap = withArtMapFallback(
      manifestComposed,
      activeCommanderTable?.art,
      commanderArtScope,
      commanderTableArtMaps?.artByName,
      {
        backArtById: activeCommanderTable?.backArt,
        backArtByName: commanderTableArtMaps?.backArtByName,
        frontNameByBackName: commanderTableArtMaps?.frontNameByBackName,
      },
    );
    return withTokenArtFallback(withMap, tableTokens, commanderArtScope);
  }, [
    baseTableArtFor,
    commanderFallbackArtFor,
    commanderArtScope,
    commanderTableArtMaps,
    activeCommanderTable,
    playSource?.kind,
    commanderArtUrl,
    props.nativeTableArtUrl,
    tableTokens,
  ]);
  const compiledMomirArtMaps = useMemo(() => {
    if (compiledMomir === null) return null;
    const allCards = [
      ...compiledMomir.cards,
      ...(compiledMomir.jhoiraCards ?? []),
      ...(compiledMomir.stonehewerCards ?? []),
    ];
    return artMapsFromCards(allCards, compiledMomir.art, compiledMomir.backArt);
  }, [compiledMomir]);
  const compiledMomirArtFor = useMemo(
    () =>
      withArtMapFallback(tableArtFor, compiledMomir?.art, 'official', compiledMomirArtMaps?.artByName, {
        backArtById: compiledMomir?.backArt,
        backArtByName: compiledMomirArtMaps?.backArtByName,
        frontNameByBackName: compiledMomirArtMaps?.frontNameByBackName,
      }),
    [tableArtFor, compiledMomir?.art, compiledMomir?.backArt, compiledMomirArtMaps],
  );
  const compiledBattleBoxArtMaps = useMemo(() => {
    if (compiledBattleBox === null) return null;
    return artMapsFromCards(
      [...compiledBattleBox.lands, ...compiledBattleBox.presets.flatMap((preset) => preset.cards)],
      compiledBattleBox.art,
      compiledBattleBox.backArt,
    );
  }, [compiledBattleBox]);
  const compiledBattleBoxArtFor = useMemo(
    () =>
      withArtMapFallback(
        tableArtFor,
        compiledBattleBox?.art,
        'official',
        compiledBattleBoxArtMaps?.artByName,
        {
          backArtById: compiledBattleBox?.backArt,
          backArtByName: compiledBattleBoxArtMaps?.backArtByName,
          frontNameByBackName: compiledBattleBoxArtMaps?.frontNameByBackName,
        },
      ),
    [tableArtFor, compiledBattleBox?.art, compiledBattleBox?.backArt, compiledBattleBoxArtMaps],
  );
  const compiledHistoricalArtMaps = useMemo(() => {
    if (compiledHistoricalDecks === null) return null;
    return artMapsFromCards(
      compiledHistoricalDecks.cards,
      compiledHistoricalDecks.art,
      compiledHistoricalDecks.backArt,
    );
  }, [compiledHistoricalDecks]);
  const compiledHistoricalArtFor = useMemo(
    () =>
      withArtMapFallback(
        withArtMapFallback(
          tableArtFor,
          compiledHistoricalDecks?.art,
          'official',
          compiledHistoricalArtMaps?.artByName,
          {
            backArtById: compiledHistoricalDecks?.backArt,
            backArtByName: compiledHistoricalArtMaps?.backArtByName,
            frontNameByBackName: compiledHistoricalArtMaps?.frontNameByBackName,
          },
        ),
        classicLimitedArtById(),
        'official',
        classicLimitedArtByName(),
        { backArtById: classicLimitedBackArtById() },
      ),
    [tableArtFor, compiledHistoricalDecks?.art, compiledHistoricalDecks?.backArt, compiledHistoricalArtMaps],
  );
  const learnToPlayArtFor = useMemo(
    () => withArtMapFallback(tableArtFor, learnToPlayArtById(), 'official', learnToPlayArtByName()),
    [tableArtFor],
  );
  const jumpstartArtFor = useMemo(
    () => withArtMapFallback(tableArtFor, jumpstartArtById(), 'official', jumpstartArtByName()),
    [tableArtFor],
  );
  const learnToPlayMatchView = useMemo(() => {
    if (learnToPlayLevelId === null) return null;
    const level = resolveLearnToPlayLevel(learnToPlayLevelId);
    if (level === undefined) {
      return {
        status: 'failed' as const,
        message: `Learn to Play level "${learnToPlayLevelId}" was not found.`,
      };
    }
    const deckParam = sourceRouter.route.params['deck'] ?? level.decks[0].id;
    const againstParam = sourceRouter.route.params[AGAINST_PARAM] ?? level.decks[1].id;
    try {
      const yours = resolveLearnToPlayDeckList(learnToPlayLevelId, deckParam);
      const theirs = resolveLearnToPlayDeckList(learnToPlayLevelId, againstParam);
      const seed = sourceRouter.route.params['seed'] ?? `learn-to-play/${learnToPlayLevelId}`;
      const dealt = dealDeckMatch(yours.list, theirs.list, {
        seed,
        opponent: kernelOpponent.kind,
        youName: yours.list.name,
        opponentName: theirs.list.name,
      });
      return {
        status: 'ready' as const,
        levelId: learnToPlayLevelId,
        key: `${learnToPlayLevelId}:${deckParam}:${againstParam}:${seed}:${kernelOpponent.kind}`,
        config: dealt.config,
      };
    } catch (cause: unknown) {
      return {
        status: 'failed' as const,
        message: cause instanceof Error ? cause.message : String(cause),
      };
    }
  }, [learnToPlayLevelId, sourceRouter.route.params, kernelOpponent.kind]);
  const historicalMatchView = useMemo(() => {
    if (historicalCohortId === null) return null;
    if (isClassicLimitedCohortId(historicalCohortId)) {
      try {
        const { spec, showcase } = resolveClassicLimitedEvent(historicalCohortId);
        const deckParam = sourceRouter.route.params['deck'] ?? showcase.decks[0].id;
        const againstParam = sourceRouter.route.params[AGAINST_PARAM] ?? showcase.decks[1].id;
        const seed = sourceRouter.route.params['seed'] ?? `historical/${historicalCohortId}`;
        const dealt = dealLimitedShowcaseMatch(historicalCohortId, deckParam, againstParam, {
          seed,
          opponent: kernelOpponent.kind,
          ...(activeRouteQuickEmblems.length > 0 ? { quickEmblems: activeRouteQuickEmblems } : {}),
        });
        return {
          status: 'ready' as const,
          setCode: spec.setCode,
          key: `${historicalCohortId}:${deckParam}:${againstParam}:${seed}:${kernelOpponent.kind}`,
          config: dealt.config,
        };
      } catch (cause: unknown) {
        return {
          status: 'failed' as const,
          message: cause instanceof Error ? cause.message : String(cause),
        };
      }
    }
    if (compiledHistoricalDecks === null) return { status: 'loading' as const };
    const cohort = historicalCohortById(compiledHistoricalDecks, historicalCohortId);
    if (cohort === undefined) {
      return {
        status: 'failed' as const,
        message: `Historical tournament cohort "${historicalCohortId}" is not staged on this device.`,
      };
    }
    const deckParam = sourceRouter.route.params['deck'];
    const againstParam = sourceRouter.route.params[AGAINST_PARAM];
    if (deckParam === undefined || againstParam === undefined) {
      return {
        status: 'failed' as const,
        message: `Select both tournament decks from ${cohort.name} in the Play Library before launching.`,
      };
    }
    try {
      const yours = resolveHistoricalDeckList(compiledHistoricalDecks, deckParam);
      const theirs = resolveHistoricalDeckList(compiledHistoricalDecks, againstParam);
      const seed = sourceRouter.route.params['seed'] ?? `historical/${historicalCohortId}`;
      const tourParam = sourceRouter.route.params['tour'];
      const tourMatchParam = sourceRouter.route.params['tourMatch'];
      const tourMeta =
        tourParam !== undefined &&
        tourParam.length > 0 &&
        tourMatchParam !== undefined &&
        tourMatchParam.length > 0
          ? { tourId: tourParam, matchId: tourMatchParam }
          : null;
      const dealFor = (opponent: OpponentKind) =>
        dealDeckMatch(yours.list, theirs.list, {
          seed,
          opponent,
          youName: yours.list.name,
          opponentName: theirs.list.name,
          ...(activeRouteQuickEmblems.length > 0 ? { quickEmblems: activeRouteQuickEmblems } : {}),
        });
      if (tourMeta !== null) {
        const checkpointKey = eraTourCheckpointKey(tourMeta.tourId, tourMeta.matchId);
        if (startedOver.includes(checkpointKey)) {
          return {
            status: 'ready' as const,
            setCode: cohortFormatCode(cohort),
            key: checkpointKey,
            config: dealFor(kernelOpponent.kind).config,
            checkpoint: { key: checkpointKey, saved: null },
            tour: tourMeta,
          };
        }
        const opened = openCheckpoint(
          checkpointKey,
          seed,
          (read) => dealFor(read.strong ? 'strong' : 'greedy').config,
        );
        if ('refused' in opened) {
          return {
            status: 'older' as const,
            checkpointKey,
            tour: tourMeta,
          };
        }
        const config =
          opened.saved === null
            ? dealFor(kernelOpponent.kind).config
            : dealFor(opened.saved.strong ? 'strong' : 'greedy').config;
        return {
          status: 'ready' as const,
          setCode: cohortFormatCode(cohort),
          key: checkpointKey,
          config,
          checkpoint: { key: checkpointKey, saved: opened.saved },
          tour: tourMeta,
        };
      }
      const dealt = dealFor(kernelOpponent.kind);
      return {
        status: 'ready' as const,
        setCode: cohortFormatCode(cohort),
        key: `${historicalCohortId}:${deckParam}:${againstParam}:${seed}:${kernelOpponent.kind}`,
        config: dealt.config,
      };
    } catch (cause: unknown) {
      return {
        status: 'failed' as const,
        message: cause instanceof Error ? cause.message : String(cause),
      };
    }
  }, [
    historicalCohortId,
    compiledHistoricalDecks,
    sourceRouter.route.params,
    kernelOpponent.kind,
    startedOver,
  ]);
  const sources = setSources(setIndex, cubeSelected || printed.selected ? null : chosenStem, props);
  /**
   * Pressing a chip: the set this section plays, and nothing the last one left
   * behind.
   *
   * A seed, a pick list, a bot policy, a pool, a path and a deck all name
   * something inside the set being left, and a table or a room token is an
   * address at a game in it. `vs` stays: which opponent you are choosing is a
   * fact about the person rather than about the set. `?cube=` goes with them
   * because it is the older spelling of this same param and would outrank what
   * the press just wrote (`../app/router.ts`).
   */
  const chooseSource = (stem: string): void => {
    sourceRouter.setParams({
      source: stem,
      cube: '',
      mode: '',
      packs: '',
      seed: '',
      picks: '',
      bot: '',
      pool: '',
      path: '',
      deck: '',
      commander: '',
      [AGAINST_PARAM]: '',
      [QUICK_EMBLEM_PARAM]: '',
      table: '',
      room: '',
    });
  };
  // The evidence section's one join key: the cube's format id, a printed
  // format's id, or the staged set's code, whichever the picker has selected.
  const subjectKey = cubeSelected
    ? LEGACY_CUBE_FORMAT
    : printed.selected
      ? printed.formatId
      : (sources.row?.code ?? null);
  // The statistics log and the recorded event log are staged once, for the set
  // the launcher opened, and neither carries a check that would reject another
  // set's — the log is chosen by set code and the recorded game is played from
  // whichever decks that set had. So they are withheld while a different set is
  // selected, and each tab says so in the log's own words (`logSets` below). The
  // calibration artifact needs no such rule: it is addressed by the fingerprint
  // of the exact document it was drawn against and refuses a mismatch by name.
  const showsDefaultSet =
    !cubeSelected &&
    !printed.selected &&
    (setIndex.status !== 'ready' || sources.row === null || sources.row.stem === setIndex.index.selected);
  /**
   * The two sets behind a withheld log, or `null` when nothing is being withheld.
   *
   * `mtg-ahr5`. Withholding was already right; withholding silently was not.
   * Both tabs fell to their own empty state, which reads as "nobody has ever run
   * this" — a checkout that has never played a game and a lab whose log is one
   * picker move away drew the same page, and only one of them has anything to do
   * about it. So each log states its lifetime as a state of its own: it belongs
   * to the set it was recorded or measured against, it is withheld the moment
   * the picker leaves that set, and the tab names both sets and the way back.
   *
   * `null` when no log is staged at all, because "the log is another set's" is
   * only true when there is a log.
   */
  const dealtSetName =
    setIndex.status === 'ready' ? setDisplayName({ name: selectedRow(setIndex.index, null).name }) : null;
  const browsedSetName = printed.selected
    ? printed.title
    : cubeSelected
      ? CUBE_SET_NAME
      : sources.row === null
        ? null
        : setDisplayName({ name: sources.row.name });
  const logSets =
    showsDefaultSet || dealtSetName === null || browsedSetName === null
      ? null
      : { belongsTo: dealtSetName, showing: browsedSetName };
  const fetchedAnalysis = useAnalysis(
    !analysisActive || cubeSelected || printed.selected || sources.pending ? undefined : sources.analysisUrl,
  );
  const analysis: AnalysisRunsState = sources.pending ? { status: 'loading' } : fetchedAnalysis;
  const hasRowReplayUrl = sources.row?.replayUrl !== undefined;
  const fetchedRunLog = useReplayLog(
    !analysisActive || cubeSelected || printed.selected || sources.pending ? undefined : sources.replayUrl,
  );
  const runLog: AnalysisLogState = sources.pending
    ? { status: 'loading' }
    : hasRowReplayUrl || logSets === null || props.replayUrl === undefined
      ? fetchedRunLog
      : { status: 'elsewhere', ...logSets };

  // The staged set when there is one, the example cards otherwise, so the Play
  // tab always has something to deal — but as a state, so the Play tab can tell
  // "not yet" from "not at all" and deal nothing until it knows which.
  /**
   * What a section with no staged set deals from.
   *
   * The DSL example cards are a legitimate stand-in for a checkout that has
   * never run `npm run play`, and the wrong answer for a lab that has staged a
   * printed format: something is staged there, it is simply not what this
   * section plays, and a pool of example cards under it reads as the lab having
   * lost the set. `../routes/PlayRoute.ts` takes the stand-in from its caller
   * for exactly this decision, and an empty list is its empty state.
   */
  const standIn = printedRows.length > 0 ? [] : props.cards;
  const fetchedSet = useStagedSet(
    cubeSelected || printed.selected ? undefined : sources.setUrl,
    standIn,
    analysisActive,
  );
  const stagedSet = sources.pending ? SET_PENDING : fetchedSet;
  // A printed-only preview has no generated default. Make its first displayed
  // choice the actual route source instead of silently dealing example cards.
  const defaultPrintedSource = printed.rows[0]?.stem;
  useEffect(() => {
    if (
      linkedStem !== null ||
      setIndex.status !== 'absent' ||
      stagedSet.state.status !== 'absent' ||
      defaultPrintedSource === undefined ||
      sourceRouter.route.params['room'] !== undefined ||
      sourceRouter.route.params['table'] !== undefined
    )
      return;
    sourceRouter.navigate({
      ...sourceRouter.route,
      params: { ...sourceRouter.route.params, source: defaultPrintedSource },
    });
  }, [linkedStem, setIndex.status, stagedSet.state.status, defaultPrintedSource, sourceRouter]);
  // A link kept from before Momir Basic had its own section (issue 308) names it
  // under Constructed or Commander. Only the address the page opened at is
  // moved, once the printed rows can say what it names: a section link carries
  // `source` across, so moving every route would send somebody pressing
  // Constructed from the Momir section straight back.
  const openedAt = useRef<{ readonly hash: string; settled: boolean }>({
    hash: routeHash(sourceRouter.route),
    settled: false,
  });
  useEffect(() => {
    const opened = openedAt.current;
    if (opened.settled) return;
    if (routeHash(sourceRouter.route) !== opened.hash) {
      opened.settled = true;
      return;
    }
    if (sourceRouter.route.mode !== 'play' || printedRows.length === 0) return;
    opened.settled = true;
    const moved = movedPlaySource(sourceRouter.route.sub, sourceRouter.route.params, printedRows);
    if (moved !== null) sourceRouter.goToSub(moved);
  }, [sourceRouter, printedRows]);
  useEffect(() => {
    if (effectiveHiddenSubs?.includes(sourceRouter.route.sub)) {
      const fallbackDefault = DEFAULT_SUBS[sourceRouter.route.mode];
      const modeSubs = UI_SUBS[sourceRouter.route.mode] as readonly UiSub[];
      const nextSub = effectiveHiddenSubs.includes(fallbackDefault)
        ? (modeSubs.find((candidate) => !effectiveHiddenSubs.includes(candidate)) ?? fallbackDefault)
        : fallbackDefault;
      sourceRouter.goToSub(nextSub);
    }
  }, [effectiveHiddenSubs, sourceRouter]);
  // Without the `(reduced)` suffix the document carries in its own name: what
  // that suffix says is said by the kind line under it, and saying it twice put
  // a build word in the largest text on the page. `setDisplayName` is the one
  // place that decision lives (`../lab/set-label.ts`).
  const playSetRawName = sources.row?.name ?? stagedSet.name;
  const playSetName = playSetRawName === null ? null : setDisplayName({ name: playSetRawName });
  /**
   * The same list with the flat-props set named.
   *
   * `kernelSourceRows` has no index row to take a name off when the lab was
   * given a set document and nothing else, and by the time the chips are drawn
   * the document has usually arrived. A chip reading `This set` beside one
   * reading `Amonkhet / Hour of Devastation` says the wrong thing about a page
   * that is showing Magic 2011, so the name is filled in here, after the
   * document, rather than fed back into the resolution above -- which stem wins
   * is decided before any of them has a name.
   */
  const chipSources = playList.map((source) =>
    source.kind === 'kernel' && source.stem === '' && playSetName !== null
      ? { ...source, name: playSetName }
      : source,
  );
  const calibration = useCalibration(
    !analysisActive || sources.pending ? undefined : sources.calibrationUrl,
    stagedSet.code,
    stagedSet.fingerprint,
    stagedSet.state.status,
  );
  const retune = useRetune(analysisActive ? props.retuneUrl : undefined, calibration);
  // The Cards tab takes a list rather than a state, and that stays right for the
  // same reason the Play tab needed changing: a gallery is a pure function of its
  // cards, so a list that arrives one frame late redraws as the right list and
  // nothing was minted from the wrong one. Only a dealt pool cannot be taken back.
  const cardsTabSet =
    stagedSet.state.status === 'ready' || stagedSet.state.status === 'absent'
      ? stagedSet.state.cards
      : props.cards;
  // What the list *is*, which the list itself does not say (`mtg-ihtz`). The
  // route needs the set's name as well as the status, and the name lives beside
  // the union rather than in it, so the two are joined here.
  // Through `setDisplayName` for the reason the Play tab's heading goes through
  // it: the document's own name ends in `(reduced)`, and the page head is the
  // largest text on the route. What is missing is said by the notice above it.
  const cardsTabSource: CardsSource =
    stagedSet.state.status === 'ready'
      ? { status: 'ready', name: stagedSet.name === null ? null : setDisplayName({ name: stagedSet.name }) }
      : stagedSet.state;
  const deck = useDeck(browsingMode === 'cards' ? undefined : props.deckUrl);
  const fetchedPrecons = usePrecons(cubeSelected ? undefined : sources.preconUrl);
  const precons: PreconState = sources.pending ? { status: 'loading' } : fetchedPrecons;
  const origin = sources.row?.origin ?? stagedSet.origin;
  const baseArtFor = useArt(cubeSelected ? undefined : sources.artUrl, origin);
  const activeTokenUrls = useMemo(
    () =>
      !cubeSelected && origin === 'official'
        ? officialTokenSheetUrls(
            printedRows,
            sources.row?.stem,
            props.legacyCubeTokensUrl,
            props.officialTokensUrl,
          )
        : [],
    [
      cubeSelected,
      origin,
      printedRows,
      sources.row?.stem,
      props.legacyCubeTokensUrl,
      props.officialTokensUrl,
    ],
  );
  const activeTokens = useTokenPrintings(activeTokenUrls);
  const artFor = useMemo(
    () => withTokenArtFallback(baseArtFor, activeTokens, origin),
    [baseArtFor, activeTokens, origin],
  );
  // The art of the set this lab's *server* deals, which is not always the set
  // this tab is reading.
  //
  // All three dealers are built once, from the set the launcher opened, before
  // a single bundle is staged (`tools/play.ts`), so switching the picker changes
  // what this tab browses and changes nothing about what a table or a room is
  // dealt from. `mtg-77i6` settled the cards that way round — the room serves
  // the set its own pool is printed in — and this is the same sentence about the
  // pictures: a room opened from a tab browsing another set drew the labeled
  // pending frame on every card in the pool, because the only manifest in hand
  // was keyed to the browsed set's ids (`mtg-5h78`).
  //
  // Fetched a second time only when the two rows name different manifests, which
  // is the only case this exists for. `null` is an answer here rather than a
  // missing one — the dealt set may have had no art run at all — so it is passed
  // down as itself instead of falling back to the browsed set's resolver, which
  // would paint one set's pictures onto another set's ids.
  const dealtRow = setIndex.status === 'ready' ? selectedRow(setIndex.index, null) : null;
  const dealtArtUrl = dealtRow?.artUrl;
  const dealtOrigin = dealtRow?.origin ?? origin;
  const dealtIsBrowsed = dealtArtUrl === sources.artUrl && dealtOrigin === origin;
  const baseOtherArtFor = useArt(dealtIsBrowsed ? undefined : dealtArtUrl, dealtOrigin);
  const dealtTokenUrls = useMemo(
    () =>
      !dealtIsBrowsed && dealtOrigin === 'official'
        ? officialTokenSheetUrls(
            printedRows,
            dealtRow?.stem,
            props.legacyCubeTokensUrl,
            props.officialTokensUrl,
          )
        : [],
    [
      dealtIsBrowsed,
      dealtOrigin,
      printedRows,
      dealtRow?.stem,
      props.legacyCubeTokensUrl,
      props.officialTokensUrl,
    ],
  );
  const dealtTokens = useTokenPrintings(dealtTokenUrls);
  const otherArtFor = useMemo(
    () => withTokenArtFallback(baseOtherArtFor, dealtTokens, dealtOrigin),
    [baseOtherArtFor, dealtTokens, dealtOrigin],
  );
  const dealtArtFor = dealtIsBrowsed ? artFor : otherArtFor;

  const replaySetArtUrl = onSavedReplay ? replayMatchedRow?.artUrl : undefined;
  const replaySetOrigin = replayMatchedRow?.origin ?? origin;
  const replaySetArtFor = useArt(replaySetArtUrl, replaySetOrigin);
  const replayNativeInventoryUrl = onSavedReplay
    ? (replayNativeRow?.nativeConstructedInventoryUrl ??
      (setIndex.status === 'absent' && activeSavedRecord.format === 'constructed'
        ? props.nativeConstructedInventoryUrl
        : undefined))
    : undefined;
  const replayNativeInventory = useNativeConstructedInventory(replayNativeInventoryUrl);
  const replayNativeSetArtUrl =
    onSavedReplay && replayNativeRow?.artUrl !== undefined && replayNativeRow.artUrl !== replaySetArtUrl
      ? replayNativeRow.artUrl
      : undefined;
  const replayNativeBaseArtFor = useArt(replayNativeSetArtUrl, replayNativeRow?.origin ?? 'official');
  const replayNativeArtFor = useMemo(
    () =>
      withNativeInventoryArtFallback(
        replayNativeSetArtUrl !== undefined ? replayNativeBaseArtFor : replaySetArtFor,
        replayNativeInventory,
        replayNativeRow?.origin ?? 'official',
      ),
    [
      replayNativeSetArtUrl,
      replayNativeBaseArtFor,
      replaySetArtFor,
      replayNativeInventory,
      replayNativeRow?.origin,
    ],
  );
  const replayExtraArtSources = useMemo((): readonly ArtSourceSpec[] => {
    if (
      activeSavedRecord === null ||
      activeSavedRecord.artById !== undefined ||
      setIndex.status !== 'ready'
    ) {
      return [];
    }
    const codes = new Set(recordDeckSetCodes(activeSavedRecord));
    const out: ArtSourceSpec[] = [];
    const seenUrls = new Set<string>();
    if (replaySetArtUrl !== undefined) seenUrls.add(replaySetArtUrl);
    if (replayNativeSetArtUrl !== undefined) seenUrls.add(replayNativeSetArtUrl);
    if (commanderArtUrl !== undefined) seenUrls.add(commanderArtUrl);
    for (const row of setIndex.index.sets) {
      if (row.artUrl === undefined || seenUrls.has(row.artUrl)) continue;
      const rowCode = row.code?.toLowerCase();
      if ((rowCode !== undefined && codes.has(rowCode)) || codes.has(row.stem.toLowerCase())) {
        seenUrls.add(row.artUrl);
        out.push({ url: row.artUrl, origin: row.origin });
      }
    }
    return out;
  }, [activeSavedRecord, setIndex, replaySetArtUrl, replayNativeSetArtUrl, commanderArtUrl]);
  const replayExtraSetArtResolvers = useArtList(replayExtraArtSources);
  const propsCommanderArtMaps = useMemo(
    () =>
      artMapsFromDecks(
        props.commanderTable?.decks ?? [],
        props.commanderTable?.art,
        props.commanderTable?.backArt,
      ),
    [props.commanderTable],
  );
  const propsCommanderArtFor = useMemo(
    () =>
      withArtMapFallback(
        () => null,
        props.commanderTable?.art,
        commanderArtScope,
        propsCommanderArtMaps?.artByName,
        {
          backArtById: props.commanderTable?.backArt,
          backArtByName: propsCommanderArtMaps?.backArtByName,
          frontNameByBackName: propsCommanderArtMaps?.frontNameByBackName,
        },
      ),
    [props.commanderTable?.art, props.commanderTable?.backArt, propsCommanderArtMaps, commanderArtScope],
  );
  const savedRecordArtMaps = useMemo(
    () =>
      activeSavedRecord === null
        ? null
        : artMapsFromDecks(
            activeSavedRecord.setup.decks,
            activeSavedRecord.artById,
            activeSavedRecord.backArtById,
          ),
    [activeSavedRecord],
  );
  const replayArtFor = useMemo((): ArtResolver => {
    if (activeSavedRecord === null) return artFor;
    const replayOrigin: SetOrigin =
      replayCommanderRow?.origin ??
      replayMatchedRow?.origin ??
      replayNativeRow?.origin ??
      (activeSavedRecord.format === 'momir' ||
      activeSavedRecord.format === 'battle-box' ||
      activeSavedRecord.format === 'jumpstart'
        ? 'official'
        : origin);
    const formatResolvers: readonly (ArtResolver | null)[] =
      activeSavedRecord.format === 'commander'
        ? [tableArtFor, propsCommanderArtFor, replaySetArtFor, replayNativeArtFor]
        : activeSavedRecord.format === 'momir'
          ? [compiledMomirArtFor]
          : activeSavedRecord.format === 'battle-box'
            ? [compiledBattleBoxArtFor]
            : activeSavedRecord.format === 'jumpstart'
              ? [jumpstartArtFor]
              : activeSavedRecord.seed.startsWith('learn-to-play')
                ? [learnToPlayArtFor, replaySetArtFor, replayNativeArtFor]
                : activeSavedRecord.seed.startsWith('historical')
                  ? [compiledHistoricalArtFor, replaySetArtFor, replayNativeArtFor]
                  : [replayNativeArtFor, replaySetArtFor, nativeArtFor];
    const fallbackResolvers: readonly (ArtResolver | null)[] = [
      ...formatResolvers,
      ...replayExtraSetArtResolvers,
      replayNativeArtFor,
      replaySetArtFor,
      nativeArtFor,
      tableArtFor,
      propsCommanderArtFor,
      compiledHistoricalArtFor,
      compiledBattleBoxArtFor,
      compiledMomirArtFor,
      learnToPlayArtFor,
      jumpstartArtFor,
      artFor,
    ];
    const composed = composeArtChain(fallbackResolvers);
    const withTokens = withTokenArtFallback(composed, tableTokens, replayOrigin);
    return withArtMapFallback(
      withTokens,
      activeSavedRecord.artById,
      replayOrigin,
      savedRecordArtMaps?.artByName,
      {
        backArtById: activeSavedRecord.backArtById,
        backArtByName: savedRecordArtMaps?.backArtByName,
        frontNameByBackName: savedRecordArtMaps?.frontNameByBackName,
      },
    );
  }, [
    activeSavedRecord,
    artFor,
    replayCommanderRow?.origin,
    replayMatchedRow?.origin,
    replayNativeRow?.origin,
    origin,
    tableArtFor,
    propsCommanderArtFor,
    replaySetArtFor,
    replayNativeArtFor,
    compiledMomirArtFor,
    compiledBattleBoxArtFor,
    learnToPlayArtFor,
    jumpstartArtFor,
    compiledHistoricalArtFor,
    nativeArtFor,
    replayExtraSetArtResolvers,
    tableTokens,
    savedRecordArtMaps,
  ]);
  const libraryEntries = useSetLibrary(setIndex, browsing, sources.setUrl);
  // Undefined rather than an empty library, because the two say different
  // things to the route: no library at all is the page with no index, which
  // keeps the single-set gallery it always had.
  const selectedStem = sources.row?.stem ?? null;
  // The Legacy Cube as a picker row, which the header and the gallery's set
  // filter both list (issue 348).
  const cubeRows =
    props.legacyCubeUrl === undefined && !cubeSelected
      ? []
      : [{ stem: LEGACY_CUBE_FORMAT, name: CUBE_SET_NAME, origin: 'official' as const, cardCount: 600 }];
  // Switching the source every browsing tab reads: the header's picker, and the
  // gallery's set filter when it is asked for a set the gallery does not draw.
  // A room or a table belongs to a kernel set, so neither survives a move to a
  // printed set or the cube.
  const openSource = (source: string): void => {
    const params = sourceRouter.route.params;
    const leavesKernel = source === LEGACY_CUBE_FORMAT || source.startsWith('printed:');
    const room = leavesKernel ? undefined : params['room'];
    const table = leavesKernel ? undefined : params['table'];
    sourceRouter.navigate({
      mode: sourceRouter.route.mode,
      sub: sourceRouter.route.sub,
      params: {
        source,
        ...(room === undefined ? {} : { room }),
        ...(table === undefined ? {} : { table }),
      },
    });
  };
  const elsewhere = [...printed.rows, ...cubeRows];
  const formatPoolSets = useMemo<readonly CardsLibrarySet[]>(() => {
    const dedupePoolCardGroups = (
      ...groups: readonly (readonly DslCard[] | undefined)[]
    ): readonly DslCard[] => {
      const seenIds = new Set<string>();
      const seenNames = new Set<string>();
      const result: DslCard[] = [];
      for (const group of groups) {
        if (group === undefined) continue;
        const groupNames: string[] = [];
        for (const card of group) {
          if (seenIds.has(card.id)) continue;
          const normalizedName = card.name.trim().toLocaleLowerCase();
          if (seenNames.has(normalizedName)) continue;
          seenIds.add(card.id);
          groupNames.push(normalizedName);
          result.push(card);
        }
        for (const name of groupNames) seenNames.add(name);
      }
      return result;
    };
    const pools: CardsLibrarySet[] = [];
    if (compiledMomir !== null) {
      const momirCards = dedupePoolCardGroups(compiledMomir.cards);
      pools.push({
        stem: 'pool:momir',
        name: 'Momir Basic',
        origin: 'official',
        kind: 'format-pool',
        cardCount: momirCards.length,
        subtitle: `${momirCards.length.toLocaleString('en-US')} compiled creatures`,
        playHref: '#/play/momir',
        cards: momirCards,
        artFor: compiledMomirArtFor,
      });
      if ((compiledMomir.jhoiraCards?.length ?? 0) > 0) {
        const mojhoCards = dedupePoolCardGroups(compiledMomir.cards, compiledMomir.jhoiraCards);
        pools.push({
          stem: 'pool:mojho',
          name: 'MoJho',
          origin: 'official',
          kind: 'format-pool',
          cardCount: mojhoCards.length,
          subtitle: `${compiledMomir.cards.length.toLocaleString('en-US')} creatures + ${compiledMomir.jhoiraCards!.length.toLocaleString('en-US')} instants & sorceries`,
          playHref: '#/play/momir?variant=mojho',
          cards: mojhoCards,
          artFor: compiledMomirArtFor,
        });
        if ((compiledMomir.stonehewerCards?.length ?? 0) > 0) {
          const mojhostoCards = dedupePoolCardGroups(
            compiledMomir.cards,
            compiledMomir.jhoiraCards,
            compiledMomir.stonehewerCards,
          );
          pools.push({
            stem: 'pool:mojhosto',
            name: 'MoJhoSto',
            origin: 'official',
            kind: 'format-pool',
            cardCount: mojhostoCards.length,
            subtitle: `${compiledMomir.cards.length.toLocaleString('en-US')} creatures + ${compiledMomir.jhoiraCards!.length.toLocaleString('en-US')} spells + ${compiledMomir.stonehewerCards!.length.toLocaleString('en-US')} Equipment`,
            playHref: '#/play/momir?variant=mojhosto',
            cards: mojhostoCards,
            artFor: compiledMomirArtFor,
          });
        }
      }
    }
    if (compiledBattleBox !== null) {
      for (const preset of compiledBattleBox.presets) {
        const cards = dedupePoolCardGroups(preset.cards, compiledBattleBox.lands);
        pools.push({
          stem: `pool:battle-box:${preset.id}`,
          name: preset.name,
          origin: 'official',
          kind: 'format-pool',
          cardCount: cards.length,
          subtitle: `${preset.cards.length.toLocaleString('en-US')} spells + ${compiledBattleBox.lands.length.toLocaleString('en-US')} land station cards`,
          playHref: `#/play/battle-box?source=${encodeURIComponent(preset.id)}`,
          cards,
          artFor: compiledBattleBoxArtFor,
        });
      }
    }
    for (const cube of CUBE_CATALOG) {
      if (!cube.explorable || cube.cards.length === 0) continue;
      pools.push({
        stem: cubePoolStem(cube.id),
        name: cube.name,
        origin: cube.origin === 'Taproom Curated' ? 'custom' : 'official',
        kind: 'format-pool',
        cardCount: cube.cards.length,
        subtitle: cube.playable
          ? `${cube.powerLevel} · ${cube.origin} · ${String(cube.compiledCount)}/${String(cube.cardCount)} compiled`
          : `${cube.powerLevel} · ${cube.origin} · ${String(cube.compiledCount)}/${String(cube.cardCount)} compiled (${String(cube.coveragePct)}%)`,
        playHref: cube.playable ? cubeDraftHref(cube.id) : '#/play/draft?view=cubes',
        cards: cube.cards,
        artFor: CUBE_ART_RESOLVER,
      });
    }
    return pools;
  }, [compiledMomir, compiledMomirArtFor, compiledBattleBox, compiledBattleBoxArtFor]);
  const library = useMemo<CardsLibrary | undefined>(() => {
    if ((libraryEntries.length === 0 || selectedStem === null) && formatPoolSets.length === 0) {
      return undefined;
    }
    const regularSets =
      libraryEntries.length === 0 || selectedStem === null
        ? []
        : libraryEntries.map((entry): CardsLibrarySet => ({
            stem: entry.row.stem,
            // The display name, without the `(reduced)` the document carries: the
            // shell's notice already says what a reduced build is missing, and the
            // picker beside this one made the same cut for the same reason.
            name: setDisplayName(entry.row),
            origin: entry.row.origin,
            cardCount: entry.row.cardCount,
            cards: entry.cards,
            ...(entry.artFor === null ? {} : { artFor: entry.artFor }),
          }));
    return {
      selected: regularSets.length > 0 && selectedStem !== null ? selectedStem : '',
      sets: [...regularSets, ...formatPoolSets],
      elsewhere,
      onOpen: openSource,
    };
    // `elsewhere` is rebuilt every render; its stems are what it stands for.
    // `openSource` reads the router at call time, so a stale copy is harmless.
  }, [libraryEntries, selectedStem, formatPoolSets, elsewhere.map((row) => row.stem).join('\n')]);
  const fetchedEvents = useEventLog(replayActive && showsDefaultSet ? props.eventLogUrl : undefined);
  const events: ReplayState =
    logSets === null || props.eventLogUrl === undefined ? fetchedEvents : { status: 'elsewhere', ...logSets };

  const draftSet: DraftSetState =
    stagedSet.state.status === 'absent'
      ? { status: 'absent' }
      : stagedSet.state.status === 'ready'
        ? { status: 'ready', cards: stagedSet.state.cards }
        : stagedSet.state;

  const chaosOptions = useMemo<readonly ChaosSetOption[]>(() => {
    if (setIndex.status !== 'ready') return [];
    return setIndex.index.sets
      .filter((row) => row.origin === 'custom' || row.nativeLimitedModes?.includes('draft') === true)
      .map((row) => ({
        stem: row.stem,
        name: setDisplayName(row),
        code: row.code,
        origin: row.origin,
      }));
  }, [setIndex]);
  const activeChaosStems = useMemo<readonly string[] | null>(() => {
    if (
      sourceRouter.route.mode !== 'play' ||
      sourceRouter.route.sub !== 'draft' ||
      sourceRouter.route.params['mode'] !== CHAOS_DRAFT_MODE
    ) {
      return null;
    }
    const parsed = readChaosPacks(sourceRouter.route.params['packs']);
    return typeof parsed === 'string' ? null : parsed;
  }, [sourceRouter.route]);
  const activeChaosHasOfficial = useMemo(() => {
    if (activeChaosStems === null || setIndex.status !== 'ready') return false;
    return activeChaosStems.some(
      (stem) => setIndex.index.sets.find((row) => row.stem === stem)?.origin === 'official',
    );
  }, [activeChaosStems, setIndex]);
  const chaosTokenUrls = useMemo(
    () =>
      activeChaosHasOfficial && activeTokenUrls.length === 0
        ? officialTokenSheetUrls(printedRows, null, props.legacyCubeTokensUrl, props.officialTokensUrl)
        : [],
    [
      activeChaosHasOfficial,
      activeTokenUrls.length,
      printedRows,
      props.legacyCubeTokensUrl,
      props.officialTokensUrl,
    ],
  );
  const extraChaosTokens = useTokenPrintings(chaosTokenUrls);
  const chaosTokens = activeTokens.length > 0 ? activeTokens : extraChaosTokens;
  const chaosSets = useChaosDraftSets(setIndex, activeChaosStems, chaosTokens);

  const activeCubeArtFor = useMemo(
    () => (activeNativeCube === null ? artFor : composeArtResolvers(CUBE_ART_RESOLVER, tableArtFor)),
    [activeNativeCube, artFor, tableArtFor],
  );
  const effectivePlaySetState: PlaySetState = useMemo(() => {
    if (activeNativeCube === null) return stagedSet.state;
    const packSize = activeNativeCube.packRules.packSize;
    return {
      status: 'ready',
      cards: activeNativeCube.cards,
      collation: {
        kind: 'ready',
        collation: cubePackCollation(activeNativeCube.cards, packSize),
        basicLands: {
          droppedSheets: [],
          thinnedSheets: [],
          unfillableBoosters: 0,
          printedPackSizes: [packSize],
          dealtPackSizes: [packSize],
        },
      },
    };
  }, [activeNativeCube, stagedSet.state]);
  const effectiveDraftSet: DraftSetState =
    activeNativeCube !== null ? { status: 'ready', cards: activeNativeCube.cards } : draftSet;

  // One body per section, then the four modes dispatch on `route.sub` below.
  const sections = {
    // The art manifest reaches the table as well as the Cards tab: a board
    // face always draws its window, so a set with art staged shows it in play.
    // `?seed=` names a game. Without it the builder draws a fresh seed per
    // mount, so the lab deals a different sealed pool each time it is opened;
    // with it, an exact table comes back — the same bargain `#/replay?seq=`
    // makes. Passing the param through rather than generating one here keeps
    // the single unseeded call in `play/seed.ts` where it is documented.
    // `?table=` is a seat at a table on a server (`@mtg/netplay`), which is the
    // whole of what a second machine needs from this page: the link is the seat,
    // and everything else about the game is on the far side of it. Without it
    // this tab is the local lab it has always been: one person against a bot.
    // `?deck=` and `?against=` name the two preconstructed decks at the table, and
    // they ride beside `?seed=` because they are the same kind of thing: with a
    // fixed list on both sides, the seed and the two ids are the entire input
    // to the deal, so the three of them together name a game that can be
    // reopened. Pressing Play writes the two deck ids and *no* seed, so the
    // link is to a table rather than to one shuffle and opening it again deals
    // a fresh game; `Kaelen to this game` at the table adds the seed and pins it,
    // and `Reshuffle` takes it back off. Seed present means pinned, seed absent
    // means fresh, and `PreconGame`'s docblock argues why.
    play: (router): ReactElement =>
      createElement(PlayRoute, {
        set: effectivePlaySetState,
        sourceHint: printedRows.length > 0 ? PRINTED_ONLY_HINT : STAND_IN_HINT,
        // The mark in the corner and the Play tab both mean the same thing, and
        // neither of them can say it in the hash while a game is on. `router.ts`
        // argues the number; this is the one route that reads it.
        landing: router.landing,
        // Which section this is and which column is open, off the hash. Under
        // the Draft section the bot column is the staged set's own chooser.
        ...playOpponentProps(router),
        // The sets this section can play and which of them it is on, so the
        // chips above the landing are drawn from the same list the page was
        // resolved out of (`../routes/play/sources.ts`).
        sources: chipSources,
        selectedSource: playSource?.stem ?? null,
        onSource: chooseSource,
        ...(router.route.sub === 'draft' ? { draft: sections.draft(router) } : {}),
        // The same staged sets the Decks route takes, so the decks the workbench
        // built can be picked here beside the set's written ones, and drawn with
        // the art of whichever set each of their cards came from (`mtg-pxdo`).
        ...(library === undefined
          ? {}
          : (() => {
              const regularPoolSets = library.sets.filter((set) => set.kind !== 'format-pool');
              return regularPoolSets.length === 0 ? {} : { poolSets: regularPoolSets };
            })()),
        // What the chooser's header says it is showing. The name comes off the
        // index row when there is one and off the document when there is not,
        // because the flat-props path has no row and still knows its own name;
        // the category comes only off the row, since `setOrigin` reads the
        // document the index was built from and nothing else here has read it.
        ...(activeNativeCube !== null
          ? {
              setName: activeNativeCube.name,
              setKind: `${activeNativeCube.powerLevel} · ${activeNativeCube.origin}`,
              setRef: {
                name: activeNativeCube.name,
                origin:
                  activeNativeCube.origin === 'Taproom Curated' ? ('custom' as const) : ('official' as const),
              },
            }
          : {
              ...(playSetName === null ? {} : { setName: playSetName }),
              ...(sources.row === null
                ? {}
                : {
                    setKind:
                      props.nativeOnly === true
                        ? setKindFact(sources.row)
                        : `${setKindFact(sources.row)} · ${playSourceEngineLabel('kernel')}`,
                  }),
              // The same reference the Decks route records on a saved deck, so a deck
              // kept off the sealed build screen shelves beside the ones built on the
              // Decks tab rather than under no set at all. Same condition as there:
              // both halves or neither, since an origin with no name is not a set
              // anybody can look up.
              ...(sources.row === null || playSetName === null
                ? {}
                : { setRef: { name: playSetName, origin: sources.row.origin } }),
            }),
        precons: {
          state: activeNativeCube !== null ? { status: 'absent' } : precons,
          ...(router.route.params['deck'] === undefined ? {} : { deckId: router.route.params['deck'] }),
          ...(router.route.params[AGAINST_PARAM] === undefined
            ? {}
            : { opponentDeckId: router.route.params[AGAINST_PARAM] }),
          onSelect: (selection: PreconSelection): void => {
            // An absent seed is written *away* rather than left alone: an empty
            // value deletes the key (`setParams`), so a reshuffle cannot leave a
            // stale `?seed=` in the bar naming a game nobody is playing.
            router.setParams({
              deck: selection.deck,
              [AGAINST_PARAM]: selection.against,
              seed: selection.seed ?? '',
            });
          },
        },
        ...(router.route.params['seed'] === undefined ? {} : { seed: router.route.params['seed'] }),
        ...(router.route.params['start'] === 'new' ||
        router.route.params['start'] === 'pack-wars' ||
        router.route.params['start'] === 'resume'
          ? {
              sealedStart: router.route.params['start'],
              onClearSealedStart: () => router.setParams({ start: '' }),
            }
          : {}),
        onResumeSavedSealed: (session, savedStem) => {
          const targetStem =
            savedStem !== null && savedStem.length > 0
              ? savedStem
              : inferLimitedSetStem(session.poolIds, stagedSetRows);
          router.navigate({
            mode: 'play',
            sub: 'sealed',
            params: {
              ...(targetStem !== null && targetStem.length > 0 ? { source: targetStem } : {}),
              start: 'resume',
            },
          });
        },
        ...(router.route.params['table'] === undefined ? {} : { table: router.route.params['table'] }),
        // `?room=` is the same kind of address one phase earlier: a seat in a
        // room, where both players cut a deck out of their own sealed pool
        // before there is a game — or draft for it first, which is the same
        // room one phase earlier still. Two params rather than one because the
        // link is what says which of the two a person followed.
        ...(router.route.params['room'] === undefined ? {} : { room: router.route.params['room'] }),
        // Pressing *Start a LAN table* deals one and hands back the host's
        // seat; writing it here is what turns that seat into an address, and
        // `seatParams` says what is written away in the same breath.
        onTable: (token: string): void => router.setParams(seatParams('table', token)),
        onRoom: (token: string): void => router.setParams(seatParams('room', token)),
        // A drafting room writes the same param, because it is the same seat:
        // the packs, the build screen and the game that follows them all answer
        // to this one token. What the screen draws is read off the room's phase
        // rather than off a second address nobody would keep in sync.
        onDraft: (token: string): void => router.setParams(seatParams('room', token)),
        ...(activeCubeArtFor === null ? {} : { artFor: activeCubeArtFor }),
        // Passed even when it is null, unlike `artFor` above: the two say
        // different things here, and "the dealt set has no art" has to reach the
        // room rather than be read as "nothing was passed".
        dealtArtFor,
        ...(activeRouteQuickEmblems.length > 0 ? { quickEmblems: activeRouteQuickEmblems } : {}),
      }),
    draft: (router): ReactElement => {
      if (printed.selected) return printedSelection(printed, 'draft', router, legacyCubeBackend);
      if (cubeSelected) {
        return createElement(LegacyCubeRoute, {
          catalog: legacyCube,
          calibration: legacyCubeCalibration,
          forgeReady: legacyCubeForgeReady,
          params: router.route.params,
          onSetParams: router.setParams,
          backend: legacyCubeBackend,
        });
      }
      return createElement(DraftRoute, {
        set: effectiveDraftSet,
        params: {
          ...(router.route.params['seed'] === undefined ? {} : { seed: router.route.params['seed'] }),
          ...(router.route.params['start'] === 'new' ||
          router.route.params['start'] === 'pack-wars' ||
          router.route.params['start'] === 'resume'
            ? {
                sealedStart: router.route.params['start'],
                onClearSealedStart: () => router.setParams({ start: '' }),
              }
            : {}),
          ...(router.route.params['picks'] === undefined ? {} : { picks: router.route.params['picks'] }),
          ...(router.route.params['bot'] === undefined ? {} : { bot: router.route.params['bot'] }),
          ...(router.route.params['view'] === undefined ? {} : { view: router.route.params['view'] }),
          ...(router.route.params['mode'] === undefined ? {} : { mode: router.route.params['mode'] }),
          ...(router.route.params['packs'] === undefined ? {} : { packs: router.route.params['packs'] }),
        },
        onSetParams: router.setParams,
        ...(chaosOptions.length > 0 ? { chaosOptions } : {}),
        ...(selectedStem === null ? {} : { defaultChaosStem: selectedStem }),
        ...(chaosSets.status === 'idle' ? {} : { chaosSets }),
        // The printing's own sheets when the staged document carries them, so
        // this tab opens the pack the Play tab opens (`mtg-nmqp`).
        ...(activeNativeCube !== null
          ? {
              collation: {
                kind: 'ready' as const,
                collation: cubePackCollation(activeNativeCube.cards, activeNativeCube.packRules.packSize),
                basicLands: {
                  droppedSheets: [],
                  thinnedSheets: [],
                  unfillableBoosters: 0,
                  printedPackSizes: [activeNativeCube.packRules.packSize],
                  dealtPackSizes: [activeNativeCube.packRules.packSize],
                },
              },
              cubeId: activeNativeCube.id,
              setRef: {
                name: activeNativeCube.name,
                origin:
                  activeNativeCube.origin === 'Taproom Curated' ? ('custom' as const) : ('official' as const),
              },
              setCode: 'CUBE',
            }
          : {
              ...(stagedSet.state.status === 'ready' ? { collation: stagedSet.state.collation } : {}),
              // A drafted deck records the set it was drafted out of, on the same
              // terms as the sealed one above.
              ...(sources.row === null || playSetName === null
                ? {}
                : { setRef: { name: playSetName, origin: sources.row.origin } }),
              ...(() => {
                const draftSetCode = sources.row?.code ?? stagedSet.code;
                return draftSetCode === null ? {} : { setCode: draftSetCode };
              })(),
            }),
        ...(playSource === null ? {} : { sourceStem: playSource.stem }),
        ...(activeRouteQuickEmblems.length > 0 ? { quickEmblems: activeRouteQuickEmblems } : {}),
        initialCubesOpen: router.route.params['view'] === 'cubes',
        onSelectCube: (cubeId: string): void => {
          clearDraftSession();
          clearDraftSessionSource();
          router.navigate({
            mode: 'play',
            sub: 'draft',
            params: {
              source: cubeSourceStem(cubeId),
              seed: newSeed('lab/cube'),
              bot: DEFAULT_NATIVE_DRAFT_BOT_POLICY,
            },
          });
        },
        onExploreCubeCards: (poolStem: string): void => {
          router.navigate({ mode: 'cards', params: { set: poolStem } });
        },
        onResumeSavedDraft: (session, savedStem) => {
          const targetStem =
            savedStem !== null && savedStem.length > 0
              ? savedStem
              : inferLimitedSetStem(session.packIds, stagedSetRows);
          router.navigate({
            mode: 'play',
            sub: 'draft',
            params: {
              ...(targetStem !== null && targetStem.length > 0 ? { source: targetStem } : {}),
              seed: session.seed,
              picks: encodePickLog([...session.picks]),
              ...(session.pickIndices === undefined
                ? {}
                : { pickIndices: encodePickIndices(session.pickIndices) }),
              bot: session.botPolicy,
            },
          });
        },
        ...(activeCubeArtFor === null ? {} : { artFor: activeCubeArtFor }),
      });
    },
    decks: (router) =>
      printed.selected
        ? printedSelection(printed, 'decks', router, legacyCubeBackend)
        : cubeSelected
          ? cubeDecksNotice()
          : createElement(DeckRoute, {
              state: deck,
              precons,
              onPlayingChange: setSeated,
              ...(router.route.params[DECK_OPEN_PARAM] === undefined
                ? {}
                : { open: router.route.params[DECK_OPEN_PARAM] }),
              ...(stagedSet.state.status === 'ready' ? { cards: stagedSet.state.cards } : {}),
              // The set the decks tab shelves its decks under, and records on every
              // deck saved there. Off the index row rather than off the document, for
              // the reason the Play header's category is: `setOrigin` reads the
              // document the index was built from, and nothing else here has read it.
              // Absent on the flat-props path, where there is no row and so no honest
              // category to record.
              ...(sources.row === null || playSetName === null
                ? {}
                : { set: { name: playSetName, origin: sources.row.origin } }),
              ...(artFor === null ? {} : { artFor }),
              // Scope the Customize deck editor pool to the currently selected set
              // (#538, #537) instead of merging every staged set (including large
              // art-less promotion pools like NPF). Built workbench variations still
              // receive the full staged library when a deck server is live.
              ...(hasBuiltDecks && library !== undefined ? { workbenchPoolSets: library.sets } : {}),
            }),
    // The dashboard over measured documents, with the statistics log alongside
    // it as its `games` section. Both are four-state and neither is flattened.
    analysis: (router) => {
      const native = isNativeApp();
      const localSet =
        !cubeSelected && !printed.selected && stagedSet.state.status === 'ready'
          ? {
              code: stagedSet.code ?? sources.row?.code ?? 'SET',
              name: playSetName ?? sources.row?.name ?? 'Set',
              cards: stagedSet.state.cards,
            }
          : null;
      const localGames = listSavedGameRecords(
        subjectKey !== null && subjectKey !== '' ? { setCode: subjectKey } : undefined,
      ).map(summarizeSavedGame);
      const hasLocalFallback = localSet !== null || localGames.length > 0;
      const hasRuns = analysis.status === 'ready' && analysis.runs.length > 0;
      const hasOtherData =
        calibration.status === 'ready' || evidence.status === 'ready' || runLog.status === 'ready';
      const hasFailure =
        analysis.status === 'failed' ||
        calibration.status === 'invalid' ||
        calibration.status === 'stale' ||
        evidence.status === 'failed' ||
        runLog.status === 'failed';
      const isLoading =
        analysis.status === 'loading' || calibration.status === 'loading' || evidence.status === 'loading';
      if (!hasRuns && !hasOtherData && !hasFailure && !hasLocalFallback) {
        if (native) {
          return isLoading
            ? analysisEmptyPage('Reading set report…', 'One moment.')
            : analysisEmptyPage(NATIVE_ANALYSIS_TITLE, NATIVE_ANALYSIS_HINT);
        }
        const sectionParam = router.route.params['section'];
        if (sectionParam !== 'calibration' && sectionParam !== 'evidence') {
          return analysis.status === 'loading'
            ? analysisEmptyPage('Reading the analysis document…', 'One moment.')
            : analysisEmptyPage('Nothing measured yet', WEB_ANALYSIS_HINT);
        }
      }
      const localOptions = {
        localSet,
        localGames,
        onWatchReplay: (id: string) => {
          router.navigate({ mode: 'analysis', sub: 'replay', params: { saved: id } });
        },
      };
      const view =
        native && analysis.status !== 'loading'
          ? analysisView(
              analysis,
              runLog,
              calibration,
              retune,
              evidence,
              subjectKey,
              NATIVE_ANALYSIS_HINT,
              localOptions,
            )
          : analysisView(
              analysis,
              runLog,
              calibration,
              retune,
              evidence,
              subjectKey,
              undefined,
              localOptions,
            );
      return view(router);
    },
    // `#/replay?game=&seq=` is the whole of where you are in a game: the frame
    // is a pure function of the log and those two numbers, so a link to a
    // decision is a link to the same decision tomorrow.
    replay: (router) => {
      const native = isNativeApp();
      const savedSummaries = listSavedGameRecords().map(summarizeSavedGame);
      const activeSavedId = router.route.params['saved'] ?? null;
      const effectiveState: ReplayState =
        reconstructedSavedReplay !== null
          ? reconstructedSavedReplay
          : native && events.status === 'elsewhere' && fetchedEvents.status !== 'ready'
            ? { status: 'absent' }
            : events;
      const onSelectSaved = (id: string | null): void => {
        setReplayExportNote(null);
        router.setParams({ saved: id ?? '', game: '0', seq: '0' });
      };
      const onExportReplay =
        effectiveState.status === 'ready'
          ? (): void => {
              const gameParam = Number.parseInt(router.route.params['game'] ?? '0', 10);
              const gameIdx = Number.isInteger(gameParam) ? gameParam : 0;
              const content =
                savedRouteRecord !== null
                  ? exportSavedGameReplayJson(savedRouteRecord)
                  : exportEventLogJson(effectiveState.log, gameIdx);
              const stem = safeFilenameStem(
                savedRouteRecord !== null
                  ? `${savedRouteRecord.setCode ?? 'game'}-${savedRouteRecord.format}-replay`
                  : `${effectiveState.log.games[gameIdx]?.seed ?? 'replay'}-replay`,
              );
              const filename = `${stem}.json`;
              void shareOrDownloadFile({
                filename,
                content,
                mimeType: 'application/json',
                title: 'Game Replay JSON',
              }).then((outcome) => {
                if (outcome === 'shared') setReplayExportNote(`Shared ${filename}`);
                else if (outcome === 'downloaded') setReplayExportNote(`Downloaded ${filename}`);
                else if (outcome === 'unavailable')
                  setReplayExportNote('Export is not available in this browser.');
              });
            }
          : undefined;

      if (
        reconstructedSavedReplay === null &&
        native &&
        events.status === 'elsewhere' &&
        fetchedEvents.status === 'ready' &&
        savedSummaries.length === 0
      ) {
        return createElement(
          'div',
          { className: 'mtg-empty' },
          createElement('span', { className: 'mtg-empty__title' }, 'The recorded game is of another set'),
          createElement(
            'span',
            { className: 'mtg-empty__body' },
            `The bundled recording is of ${events.belongsTo}, and this tab is showing ${events.showing}. Choose ${events.belongsTo} in the set picker to watch it.`,
          ),
        );
      }
      const replayViewerArtFor = savedRouteRecord !== null ? replayArtFor : artFor;
      return createElement(ReplayViewer, {
        state: effectiveState,
        route: router.route,
        onSetParams: router.setParams,
        ...(native ? { sourceHint: NATIVE_REPLAY_HINT } : {}),
        ...(replayViewerArtFor === null ? {} : { artFor: replayViewerArtFor }),
        ...(savedSummaries.length > 0
          ? {
              savedGames: savedSummaries,
              selectedSavedId: activeSavedId === '' ? null : activeSavedId,
              hasStagedLog: events.status === 'ready',
              onSelectSaved,
            }
          : {}),
        ...(onExportReplay === undefined ? {} : { onExportReplay }),
        ...(replayExportNote === null ? {} : { exportNote: replayExportNote }),
      });
    },
    // The staged set rather than the example cards, so the tab shows the set
    // being played and the art manifest — keyed by that set's card ids — has
    // something to resolve against. It is handed the state as well as the list,
    // because the two lists look alike and only one of them is a set.
    cards: (router) => {
      if (printed.selected) return printedSelection(printed, 'gallery', router, legacyCubeBackend);
      if (cubeSelected) {
        return createElement(CubeCardsRoute, {
          catalog: legacyCube,
          route: router.route,
          onSetParams: router.setParams,
        });
      }
      const askedSet = router.route.params['set'];
      let effectiveCardsSource: CardsSource = cardsTabSource;
      if (askedSet !== undefined && askedSet.startsWith('pool:')) {
        const matchedPool = formatPoolSets.find((pool) => pool.stem === askedSet);
        if (matchedPool !== undefined) {
          effectiveCardsSource = { status: 'ready', name: matchedPool.name };
        } else if (askedSet === 'pool:momir' || askedSet === 'pool:mojho' || askedSet === 'pool:mojhosto') {
          if (compiledMomirState.status === 'loading') effectiveCardsSource = { status: 'loading' };
          else if (compiledMomirState.status === 'failed') {
            effectiveCardsSource = { status: 'failed', message: compiledMomirState.message };
          } else {
            effectiveCardsSource = {
              status: 'failed',
              message: 'This Momir format pool is not staged on this device. Run `npm run play` to stage it.',
            };
          }
        } else if (askedSet.startsWith('pool:battle-box:')) {
          if (compiledBattleBoxState.status === 'loading') effectiveCardsSource = { status: 'loading' };
          else if (compiledBattleBoxState.status === 'failed') {
            effectiveCardsSource = { status: 'failed', message: compiledBattleBoxState.message };
          } else {
            effectiveCardsSource = {
              status: 'failed',
              message: 'This Battle Box pool is not staged on this device. Run `npm run play` to stage it.',
            };
          }
        } else if (askedSet.startsWith('pool:cube:')) {
          const cubeId = askedSet.slice('pool:cube:'.length);
          const cube = cubeById(cubeId);
          effectiveCardsSource = {
            status: 'failed',
            message:
              cube !== undefined
                ? `${cube.name} card list is not bundled on this device yet.`
                : `Cube pool "${askedSet}" is not available on this device.`,
          };
        } else {
          effectiveCardsSource = {
            status: 'failed',
            message: `Format pool "${askedSet}" is not available on this device.`,
          };
        }
      }
      return createElement(CardsRoute, {
        cards: cardsTabSet,
        source: effectiveCardsSource,
        ...(library === undefined ? {} : { library }),
        route: router.route,
        onSetParams: router.setParams,
        ...(artFor === null ? {} : { artFor }),
        // What this build left out, listed under the same search that narrows
        // the gallery (`mtg-f1b0`). Null for every set that is not a reduced
        // reference build.
        reduction: stagedSet.reduction,
      });
    },
    // The one tab that is about a set that does not exist yet, and the only one
    // that reads nothing off the staged document: a brief is written against the
    // generator's own schema, which answers over `/design-api` because it cannot
    // be bundled into a browser. With no server behind that prefix the tab still
    // edits and says which command starts one.
    design: () => createElement(DesignRoute),
  } satisfies Readonly<Record<string, UiView>>;

  /**
   * One landing, whatever the set is.
   *
   * `mtg-a982g.5`. A printed format and the cube used to draw pages of their
   * own -- a bare *Start draft* under a page title, a workspace notice with two
   * links -- and the staged set drew the boxed section with the two opponent
   * cells. The frame is the staged set's shape and this is where the other two
   * are put inside it: the route's own body becomes the bot column and
   * everything above it is drawn once (`../routes/play/PlayLanding.ts`).
   *
   * Whether this network can seat the game is the lab's fact rather than the
   * format's, so the answer is handed down from here, and what it is made of is
   * what the lab's own `/api/health` advertised: Forge seats a table for the
   * formats it lists and for no others (`../routes/play/LanForgeStart.ts`).
   *
   * `cells` is false on the one landing whose body carries both presses itself,
   * which is the Commander section's; `../routes/play/PlayLanding.ts` says why
   * a cell nobody can open is worse than no cell.
   */
  const landingFrame = (
    router: UiRouter,
    source: ForgeSource,
    body: ReactElement,
    cells: boolean = true,
  ): ReactElement => {
    const opponents = playOpponentProps(router);
    const row = printedRows.find((entry) => `printed:${entry.id}` === source.stem);
    const format = forgeFormatId(source);
    const facts: AvailabilityFacts = {
      lan: lanForgeSection(tableServer.running, tableServer.observed, format),
      ...(row === undefined ? {} : { printed: row.availability }),
    };
    return createElement(PlayLanding, {
      setName: source.name,
      setLabel:
        props.nativeOnly === true
          ? setKindLabel('official')
          : `${setKindLabel('official')} · ${playSourceEngineLabel(source)}`,
      setKind: source.kind,
      format: opponents.sub,
      sources: chipSources,
      selected: source.stem,
      onSource: chooseSource,
      opponent: opponents.opponent,
      onOpponent: opponents.onOpponent,
      facts,
      playing: printedPlaying,
      cells,
      commanderRoster:
        !cells &&
        printed.state.status === 'ready' &&
        printed.state.value.kind === 'constructed' &&
        printed.state.value.loaded.format.rules.variant === 'commander',
      bot: body,
      // The one mount of the start control. It used to be written into each of
      // the four routes that could seat a table, which drew it under the bot
      // column's body and once per page that offered the format; the cell it
      // belongs under is here, and the routes draw the seat rather than the
      // start (`../routes/play/ObservedSeat.ts`).
      lan: createElement(LanForgeStart, {
        base: DEFAULT_TABLE_BASE,
        format,
        content: { kind: 'printed', format },
        compact: opponents.sub === 'draft' || opponents.sub === 'sealed',
        ...(forgeRules === undefined ? {} : { rules: forgeRules }),
        onStarted: (opened) => {
          router.setParams({ table: opened.host });
        },
      }),
    });
  };

  const playLibraryView = (router: UiRouter): ReactElement => {
    const snapshot: PlayLibraryDeviceSnapshot = {
      stagedSets: setIndex.status === 'ready' ? setIndex.index.sets : [],
      printedFormats: printedRows,
      compiledMomir,
      compiledBattleBox,
      compiledHistoricalDecks,
      commanderTable: props.commanderTable ?? null,
      hasLegacyCube: props.nativeOnly !== true && props.legacyCubeUrl !== undefined,
      nativeOnly: props.nativeOnly === true,
      lanAvailable: true,
      qualifiedConstructedFormats: NATIVE_CONSTRUCTED_FORMATS,
      fallbackCards:
        stagedSet.state.status === 'ready' || stagedSet.state.status === 'absent'
          ? stagedSet.state.cards
          : props.cards,
      fallbackSetReady: stagedSet.state.status === 'ready',
      fallbackSetName: playSetName,
      fallbackSetCode: sources.row?.code ?? stagedSet.code,
      fallbackPrecons: precons.status === 'ready' ? precons.file : null,
      draftSession: readDraftSession(),
      draftSessionSource: readDraftSessionSource(),
      sealedSession: readSealedSession(),
      sealedSessionSource: readSealedSessionSource(),
      savedGames: listSavedGameRecords(),
      chaosStems: chaosOptions.map((option) => option.stem),
    };
    const launchFromLibrary = (target: PlayLibraryLaunchTarget, opponentChoice: 'bot' | 'lan'): void => {
      const encodedEmblems = 'quickEmblems' in target ? encodeQuickEmblemsParam(target.quickEmblems) : '';
      const emblemParams = encodedEmblems.length > 0 ? { [QUICK_EMBLEM_PARAM]: encodedEmblems } : {};
      switch (target.kind) {
        case 'historical-match':
          router.navigate({
            mode: 'play',
            sub: 'constructed',
            params: {
              source: `${HISTORICAL_SOURCE_PREFIX}${target.cohortId}`,
              deck: target.deckId,
              [AGAINST_PARAM]: target.opponentDeckId,
              seed: target.seed ?? newSeed(`historical/${target.cohortId}`),
              autoplay: '1',
              ...(target.tourId === undefined ? {} : { tour: target.tourId }),
              ...(target.tourMatchId === undefined ? {} : { tourMatch: target.tourMatchId }),
              ...emblemParams,
            },
          });
          return;
        case 'learn-to-play':
          router.navigate({
            mode: 'play',
            sub: 'constructed',
            params: {
              source: `${LEARN_TO_PLAY_SOURCE_PREFIX}${target.levelId}`,
              deck: target.deckId,
              [AGAINST_PARAM]: target.opponentDeckId,
              seed: target.seed ?? newSeed(`learn-to-play/${target.levelId}`),
              autoplay: '1',
            },
          });
          return;
        case 'native-constructed':
          router.navigate({
            mode: 'play',
            sub: 'constructed',
            params: {
              source: target.sourceStem,
              deck: target.deckId,
              [AGAINST_PARAM]: target.opponentDeckId,
              ...(opponentChoice === 'lan'
                ? { vs: 'lan' }
                : {
                    autoplay: '1',
                    ...(target.seed === undefined ? {} : { seed: target.seed }),
                    ...emblemParams,
                  }),
            },
          });
          return;
        case 'precon':
          router.navigate({
            mode: 'play',
            sub: 'constructed',
            params: {
              ...(target.sourceStem.length > 0 ? { source: target.sourceStem } : {}),
              deck: target.deckId,
              [AGAINST_PARAM]: target.opponentDeckId,
              ...(target.seed === undefined ? {} : { seed: target.seed }),
              ...(opponentChoice === 'lan' ? { vs: 'lan' } : emblemParams),
            },
          });
          return;
        case 'draft': {
          if (opponentChoice === 'lan') {
            router.navigate({
              mode: 'play',
              sub: 'draft',
              params: { ...(target.sourceStem.length > 0 ? { source: target.sourceStem } : {}), vs: 'lan' },
            });
            return;
          }
          const existingDraft = readDraftSession();
          const existingMeta = readDraftSessionSource();
          const matchesExisting =
            existingDraft !== null &&
            existingDraft.packIds.length > 0 &&
            (target.sourceStem.length === 0 ||
              existingMeta?.sourceStem === target.sourceStem ||
              inferLimitedSetStem(existingDraft.packIds, stagedSetRows) === target.sourceStem);
          if (
            target.newDraft !== true &&
            target.replaySeed !== true &&
            existingDraft !== null &&
            matchesExisting &&
            isDraftSessionComplete(existingDraft)
          ) {
            const targetStem =
              target.sourceStem.length > 0
                ? target.sourceStem
                : existingMeta?.sourceStem || inferLimitedSetStem(existingDraft.packIds, stagedSetRows) || '';
            router.navigate({
              mode: 'play',
              sub: 'draft',
              params: {
                ...(targetStem.length > 0 ? { source: targetStem } : {}),
                seed: existingDraft.seed,
                picks: encodePickLog([...existingDraft.picks]),
                bot: existingDraft.botPolicy,
                ...emblemParams,
              },
            });
            return;
          }
          if (target.newDraft === true) {
            clearDraftSession();
            clearDraftSessionSource();
          }
          router.navigate({
            mode: 'play',
            sub: 'draft',
            params: {
              ...(target.sourceStem.length > 0 ? { source: target.sourceStem } : {}),
              seed: target.seed ?? newSeed('lab/draft'),
              bot: DEFAULT_NATIVE_DRAFT_BOT_POLICY,
              ...emblemParams,
            },
          });
          return;
        }
        case 'chaos-draft':
          router.navigate({
            mode: 'play',
            sub: 'draft',
            params: {
              mode: CHAOS_DRAFT_MODE,
              packs: encodeChaosPacks(target.packs),
              seed: target.seed ?? newSeed('lab/chaos'),
              bot: DEFAULT_NATIVE_DRAFT_BOT_POLICY,
              ...emblemParams,
            },
          });
          return;
        case 'supreme-draft':
          router.navigate({
            mode: 'play',
            sub: 'draft',
            params: {
              ...(target.sourceStem.length > 0 ? { source: target.sourceStem } : {}),
              mode: SUPREME_DRAFT_MODE,
              seed: target.seed ?? newSeed('lab/supreme'),
              bot: DEFAULT_NATIVE_DRAFT_BOT_POLICY,
              ...emblemParams,
            },
          });
          return;
        case 'sealed':
          clearSealedSession();
          clearSealedSessionSource();
          router.navigate({
            mode: 'play',
            sub: 'sealed',
            params: {
              ...(target.sourceStem.length > 0 ? { source: target.sourceStem } : {}),
              ...(target.seed === undefined ? {} : { seed: target.seed }),
              ...(opponentChoice === 'lan' ? { vs: 'lan' } : { start: 'new', ...emblemParams }),
            },
          });
          return;
        case 'pack-wars':
          router.navigate({
            mode: 'play',
            sub: 'sealed',
            params: {
              ...(target.sourceStem.length > 0 ? { source: target.sourceStem } : {}),
              ...(target.seed === undefined ? {} : { seed: target.seed }),
              start: 'pack-wars',
              ...emblemParams,
            },
          });
          return;
        case 'commander-1v1':
          router.navigate({
            mode: 'play',
            sub: 'commander',
            params: {
              source: target.sourceStem ?? 'local-commander',
              ...(target.commanderId !== undefined && target.commanderId.length > 0
                ? { commander: target.commanderId }
                : {}),
              ...(target.deckId !== undefined && target.deckId.length > 0 ? { deck: target.deckId } : {}),
              ...(target.opponentDeckId !== undefined && target.opponentDeckId.length > 0
                ? { opponent: target.opponentDeckId }
                : {}),
              seed: target.seed ?? newSeed('commander'),
              ...emblemParams,
            },
          });
          return;
        case 'printed-commander':
          router.navigate({
            mode: 'play',
            sub: 'commander',
            params: {
              source: target.sourceStem,
              deck: target.deckId,
              [AGAINST_PARAM]: target.opponentDeckId,
              ...(target.seed === undefined ? {} : { seed: target.seed }),
              ...(opponentChoice === 'lan' ? { vs: 'lan' } : {}),
            },
          });
          return;
        case 'momir':
          router.navigate({
            mode: 'play',
            sub: 'momir',
            params: {
              source: COMPILED_MOMIR_STEM,
              variant: target.variant,
              ...(target.seed === undefined ? {} : { seed: target.seed }),
              ...emblemParams,
              start: '1',
            },
          });
          return;
        case 'battle-box':
          router.navigate({
            mode: 'play',
            sub: 'battle-box',
            params: {
              source: target.presetId,
              ...(target.seed === undefined ? {} : { seed: target.seed }),
              ...emblemParams,
              start: '1',
            },
          });
          return;
        case 'jumpstart': {
          const seed = target.seed ?? newSeed('jumpstart');
          const [p1, p2] = target.randomize
            ? pickRandomJumpstartPacks(seed)
            : [resolveJumpstartPack(target.pack1Id), resolveJumpstartPack(target.pack2Id)];
          const [b1, b2] =
            target.botPack1Id !== undefined && target.botPack2Id !== undefined
              ? [resolveJumpstartPack(target.botPack1Id), resolveJumpstartPack(target.botPack2Id)]
              : pickBotJumpstartPacks(seed, [p1.id, p2.id]);
          router.navigate({
            mode: 'play',
            sub: 'library',
            params: {
              view: 'jumpstart',
              pack1: p1.id,
              pack2: p2.id,
              bot1: b1.id,
              bot2: b2.id,
              seed,
              start: '1',
              ...emblemParams,
            },
          });
          return;
        }
        case 'cube-draft':
        case 'native-cube-draft': {
          const targetCubeId = target.cubeId ?? LEGACY_CUBE_FORMAT;
          const useForgeLegacy =
            target.kind === 'cube-draft' &&
            targetCubeId === LEGACY_CUBE_FORMAT &&
            props.nativeOnly !== true &&
            props.legacyCubeUrl !== undefined;
          if (!useForgeLegacy && target.seed === undefined) {
            clearDraftSession();
            clearDraftSessionSource();
          }
          router.navigate({
            mode: 'play',
            sub: 'draft',
            params: {
              source: useForgeLegacy ? LEGACY_CUBE_FORMAT : cubeSourceStem(targetCubeId),
              ...(!useForgeLegacy && target.seed === undefined
                ? {
                    seed: newSeed('lab/cube'),
                    bot: DEFAULT_NATIVE_DRAFT_BOT_POLICY,
                  }
                : target.seed === undefined
                  ? {}
                  : { seed: target.seed }),
              ...(useForgeLegacy && opponentChoice === 'lan' ? { vs: 'lan' } : {}),
            },
          });
          return;
        }
        case 'unavailable':
          return;
      }
    };
    const resumeFromLibrary = (resume: PlayLibraryResume): void => {
      switch (resume.target.kind) {
        case 'native-match':
          router.navigate({
            mode: 'play',
            sub: 'constructed',
            params: {
              source: resume.target.sourceStem,
              deck: resume.target.deckId,
              [AGAINST_PARAM]: resume.target.opponentDeckId,
              [NATIVE_MATCH_PARAM]: resume.target.matchId,
            },
          });
          return;
        case 'draft-session': {
          const savedDraft = readDraftSession();
          const savedMeta = readDraftSessionSource();
          const targetStem =
            resume.target.sourceStem.length > 0
              ? resume.target.sourceStem
              : savedMeta?.sourceStem ||
                (savedDraft === null ? null : inferLimitedSetStem(savedDraft.packIds, stagedSetRows)) ||
                '';
          router.navigate({
            mode: 'play',
            sub: 'draft',
            params: {
              ...(targetStem.length > 0 ? { source: targetStem } : {}),
              ...(savedDraft === null
                ? {}
                : {
                    seed: savedDraft.seed,
                    picks: encodePickLog([...savedDraft.picks]),
                    ...(savedDraft.pickIndices === undefined
                      ? {}
                      : { pickIndices: encodePickIndices(savedDraft.pickIndices) }),
                    bot: savedDraft.botPolicy,
                  }),
            },
          });
          return;
        }
        case 'sealed-session': {
          const savedSealed = readSealedSession();
          const savedMeta = readSealedSessionSource();
          const targetStem =
            resume.target.sourceStem.length > 0
              ? resume.target.sourceStem
              : savedMeta?.sourceStem ||
                (savedSealed === null ? null : inferLimitedSetStem(savedSealed.poolIds, stagedSetRows)) ||
                '';
          router.navigate({
            mode: 'play',
            sub: 'sealed',
            params: {
              ...(targetStem.length > 0 ? { source: targetStem } : {}),
              start: 'resume',
            },
          });
          return;
        }
        case 'saved-game': {
          const savedRecord = readSavedGameRecord(resume.target.recordId);
          if (savedRecord?.format === 'jumpstart') {
            router.navigate({
              mode: 'play',
              sub: 'library',
              params: { view: 'jumpstart', savedGame: resume.target.recordId },
            });
            return;
          }
          const targetSub: UiSub =
            savedRecord?.format === 'commander' ||
            savedRecord?.format === 'momir' ||
            savedRecord?.format === 'battle-box' ||
            savedRecord?.format === 'draft' ||
            savedRecord?.format === 'sealed'
              ? savedRecord.format
              : 'constructed';
          router.navigate({
            mode: 'play',
            sub: targetSub,
            params: { savedGame: resume.target.recordId },
          });
          return;
        }
      }
    };
    const initialTourId = router.route.params['tour'] ?? null;
    return createElement(PlayLibrary, {
      snapshot,
      artFor: compiledHistoricalArtFor,
      ...(chaosOptions.length > 0 ? { chaosOptions } : {}),
      initialTourId,
      onTourOpenChange: (tourId) => router.setParams({ tour: tourId ?? '' }),
      onLaunch: launchFromLibrary,
      onResume: resumeFromLibrary,
      onExploreCards: (poolStem) => router.navigate({ mode: 'cards', params: { set: poolStem } }),
    });
  };

  /**
   * Which body the Play page draws: the section's landing, or the thing the
   * section dealt.
   *
   * The staged set's route holds its own frame and its own game and decides
   * between them in state, so it is drawn whole; the one state it hands the
   * page back for is a dealt draft, which is the Draft route rather than a
   * column of the chooser. A printed format and the cube are routes beside
   * their landing rather than around it, so the landing wraps them until the
   * hash says something was dealt (`./section-views.ts` reads that).
   */
  const playView = (router: UiRouter): ReactElement => {
    const sub = playSub(router.route);
    if (resumedSavedGameId !== null && resumedSavedGameId !== '') {
      if (resumedSavedGameRecord === null) {
        return createElement(
          'section',
          null,
          createElement(
            'p',
            { role: 'alert' },
            `Saved game "${resumedSavedGameId}" was not found on this device.`,
          ),
          playButton('Back to Play Library', null, () => router.navigate({ mode: 'play', sub: 'library' })),
        );
      }
      const resumedConfig: PlayConfig = {
        setup: resumedSavedGameRecord.setup,
        seats: seatsForSavedGame(resumedSavedGameRecord),
        viewer: resumedSavedGameRecord.viewer,
        names: resumedSavedGameRecord.names,
        choices: resumedSavedGameRecord.choices,
        botThinks: resumedSavedGameRecord.botPolicy === 'strong',
        ...(resumedSavedGameRecord.botPolicy === 'human'
          ? {}
          : { botPolicy: resumedSavedGameRecord.botPolicy }),
      };
      return createElement(LiveGame, {
        key: `saved-game:${resumedSavedGameRecord.id}`,
        config: resumedConfig,
        report: null,
        setCode: resumedSavedGameRecord.setCode,
        format: resumedSavedGameRecord.format,
        artFor: replayArtFor,
        ...(resumedSavedGameRecord.seed.startsWith('learn-to-play/')
          ? { defaultReadPace: 'learning' as const }
          : {}),
        toolbar: playButton('Back to Play Library', null, () =>
          router.navigate({ mode: 'play', sub: 'library' }),
        ),
      });
    }
    if (sub === 'library' && !routeSeats(router.route)) {
      if (router.route.params['view'] === 'jumpstart') {
        const pack1 = router.route.params['pack1'];
        const pack2 = router.route.params['pack2'];
        const bot1 = router.route.params['bot1'];
        const bot2 = router.route.params['bot2'];
        const seed = router.route.params['seed'];
        return createElement(PlayRoute, {
          sub: 'library',
          artFor: jumpstartArtFor,
          jumpstart: {
            ...(pack1 === undefined ? {} : { initialPack1Id: pack1 }),
            ...(pack2 === undefined ? {} : { initialPack2Id: pack2 }),
            ...(bot1 === undefined ? {} : { initialBotPack1Id: bot1 }),
            ...(bot2 === undefined ? {} : { initialBotPack2Id: bot2 }),
            ...(activeRouteQuickEmblems.length > 0 ? { initialQuickEmblems: activeRouteQuickEmblems } : {}),
            ...(seed === undefined ? {} : { seed }),
            autoStart: router.route.params['start'] === '1',
            onExitAutoStart: () =>
              router.setParams({
                start: '',
                seed: '',
                bot1: '',
                bot2: '',
                [QUICK_EMBLEM_PARAM]: '',
              }),
            onBackToLibrary: () => router.navigate({ mode: 'play', sub: 'library' }),
            onStartMatch: (launch) => {
              const encoded = encodeQuickEmblemsParam(launch.quickEmblems);
              router.setParams({
                view: 'jumpstart',
                pack1: launch.pack1Id,
                pack2: launch.pack2Id,
                bot1: launch.botPack1Id,
                bot2: launch.botPack2Id,
                seed: launch.seed,
                start: '1',
                [QUICK_EMBLEM_PARAM]: encoded,
              });
            },
          },
        });
      }
      return playLibraryView(router);
    }
    if (sub === 'constructed' && learnToPlayMatchView !== null) {
      if (learnToPlayMatchView.status === 'failed') {
        return createElement(
          'section',
          null,
          createElement('p', { role: 'alert' }, learnToPlayMatchView.message),
          playButton('Back to Play Library', null, () => router.navigate({ mode: 'play', sub: 'library' })),
        );
      }
      return createElement(LiveGame, {
        key: learnToPlayMatchView.key,
        config: learnToPlayMatchView.config,
        report: null,
        setCode: 'LTP',
        artFor: learnToPlayArtFor,
        defaultReadPace: 'learning',
        onGameFinished: () => {
          setLearnToPlayLevelCompleted(learnToPlayMatchView.levelId, true);
        },
        toolbar: playButton('Back to Play Library', null, () =>
          router.navigate({ mode: 'play', sub: 'library' }),
        ),
      });
    }
    if (sub === 'constructed' && historicalMatchView !== null) {
      if (historicalMatchView.status === 'loading') {
        return createElement(
          'section',
          null,
          createElement('p', { role: 'status' }, 'Loading historical tournament decks…'),
          playButton('Back to Play Library', null, () => router.navigate({ mode: 'play', sub: 'library' })),
        );
      }
      if (historicalMatchView.status === 'failed') {
        return createElement(
          'section',
          null,
          createElement('p', { role: 'alert' }, historicalMatchView.message),
          playButton('Back to Play Library', null, () => router.navigate({ mode: 'play', sub: 'library' })),
        );
      }
      if (historicalMatchView.status === 'older') {
        const { checkpointKey, tour } = historicalMatchView;
        return createElement(
          'section',
          null,
          createElement('p', { role: 'status' }, OLDER_RULES_MESSAGE),
          playButton(START_OVER_LABEL, null, () => {
            discardCheckpoint(checkpointKey);
            setStartedOver((keys) => [...keys, checkpointKey]);
          }),
          playButton('Continue Era Tour', null, () =>
            router.navigate({ mode: 'play', sub: 'library', params: { tour: tour.tourId } }),
          ),
          playButton('Back to Play Library', null, () => router.navigate({ mode: 'play', sub: 'library' })),
        );
      }
      const tourContext = 'tour' in historicalMatchView ? historicalMatchView.tour : undefined;
      const tourCheckpoint = 'checkpoint' in historicalMatchView ? historicalMatchView.checkpoint : undefined;
      const onTourGameFinished: LiveGameProps['onGameFinished'] =
        tourContext === undefined
          ? undefined
          : (result) => {
              const won = result !== undefined && result.winner !== null && result.winner === result.viewer;
              recordEraTourMatchResult(tourContext.tourId, tourContext.matchId, won);
              setEraTourFinishedMatchKey(historicalMatchView.key);
            };
      return createElement(LiveGame, {
        key: historicalMatchView.key,
        config: historicalMatchView.config,
        report: null,
        setCode: historicalMatchView.setCode,
        artFor: compiledHistoricalArtFor,
        ...(tourCheckpoint === undefined ? {} : { checkpoint: tourCheckpoint }),
        ...(onTourGameFinished === undefined ? {} : { onGameFinished: onTourGameFinished }),
        toolbar:
          tourContext === undefined
            ? playButton('Back to Play Library', null, () =>
                router.navigate({ mode: 'play', sub: 'library' }),
              )
            : createElement(
                Fragment,
                null,
                createElement(
                  'button',
                  {
                    key: 'continue-era-tour',
                    type: 'button',
                    className: 'mtg-btn',
                    ...(eraTourFinishedMatchKey === historicalMatchView.key
                      ? { 'data-variant': 'primary' }
                      : {}),
                    onClick: () =>
                      router.navigate({
                        mode: 'play',
                        sub: 'library',
                        params: { tour: tourContext.tourId },
                      }),
                  },
                  'Continue Era Tour',
                ),
                createElement(
                  'button',
                  {
                    key: 'back-to-play-library',
                    type: 'button',
                    className: 'mtg-btn',
                    onClick: () => router.navigate({ mode: 'play', sub: 'library' }),
                  },
                  'Back to Play Library',
                ),
              ),
      });
    }
    const taken = routeTakesThePage(router.route);
    const localNativeGame = savedNativeGame ?? (nativeGame?.key === nativeGameKey ? nativeGame : null);
    if (nativeEligible && savedNativeGame?.older === true) {
      return createElement(
        'section',
        null,
        createElement('p', { role: 'status' }, OLDER_RULES_MESSAGE),
        playButton(START_OVER_LABEL, null, () => {
          discardCheckpoint(savedNativeGame.key);
          setStartedOver((keys) => [...keys, savedNativeGame.key]);
        }),
        playButton('Back to Constructed decks', null, () => router.setParams({ [NATIVE_MATCH_PARAM]: '' })),
      );
    }
    if (nativeEligible && localNativeGame !== null) {
      return createElement(LiveGame, {
        key: localNativeGame.checkpoint.key,
        config: localNativeGame.config,
        report: null,
        artFor: nativeArtFor,
        checkpoint: localNativeGame.checkpoint,
        onGameFinished: () => {
          if (nativeFormatId !== undefined && nativeMatchId !== undefined) {
            clearNativeMatch(nativeFormatId, nativeMatchId);
          }
        },
        gameUtilities: playButton('Back to Constructed decks', null, () => {
          if (nativeMatchId !== undefined) router.setParams({ [NATIVE_MATCH_PARAM]: '' });
          else setNativeGame(null);
        }),
      });
    }
    if (sub === 'constructed' && nativeMatchId !== undefined) {
      return createElement(
        'section',
        null,
        createElement(
          'p',
          { role: 'status' },
          nativeEligible && (nativeConstructed.status === 'loading' || printed.state.status === 'loading')
            ? `Loading the ${nativeLabel} match…`
            : `This ${nativeLabel} match could not be reopened on this device.`,
        ),
        playButton('Back to Constructed decks', null, () => router.setParams({ [NATIVE_MATCH_PARAM]: '' })),
      );
    }
    if (playSource === null) {
      if (sub === 'commander') {
        return props.hiddenSubs?.includes('commander') ? createElement(Fragment, null) : commanderNotice();
      }
      if (sub === 'momir') return momirNotice();
      if (sub === 'battle-box') return battleBoxNotice();
      return sections.play(router);
    }
    if (playSource.kind === 'commander-table' && localCommander === null && !routeSeats(router.route)) {
      return createElement(
        'div',
        { className: 'mtg-play-route' },
        createElement(SourceChoice, {
          sources: chipSources,
          selected: playSource.stem,
          onSource: chooseSource,
        }),
        createElement(
          'p',
          { role: 'status', className: 'mtg-page-note' },
          stagedCommander.status === 'failed'
            ? stagedCommander.message
            : `Loading ${playSource.name} Commander decks…`,
        ),
      );
    }
    if (localCommander !== null && !routeSeats(router.route)) {
      return createElement(
        'div',
        { className: 'mtg-play-route' },
        router.route.params['commander'] === undefined || router.route.params['seed'] === undefined
          ? createElement(SourceChoice, {
              sources: chipSources,
              selected: playSource.stem,
              onSource: chooseSource,
            })
          : null,
        createElement(LocalCommander, {
          table: localCommander,
          router,
          artFor: tableArtFor,
          sourceStem: playSource.stem,
          collectionName: playSource.name,
        }),
      );
    }
    if (playSource.kind === 'compiled-momir') {
      const opponents = playOpponentProps(router);
      const requestedVariant = router.route.params['variant'];
      const initialVariant: MomirVariant | undefined =
        requestedVariant === 'momir' || requestedVariant === 'mojho' || requestedVariant === 'mojhosto'
          ? requestedVariant
          : undefined;
      return compiledMomir === null
        ? momirNotice()
        : createElement(CuratedMomirRoute, {
            cards: compiledMomir.cards,
            ...(compiledMomir.jhoiraCards === undefined ? {} : { jhoiraCards: compiledMomir.jhoiraCards }),
            ...(compiledMomir.stonehewerCards === undefined
              ? {}
              : { stonehewerCards: compiledMomir.stonehewerCards }),
            name: compiledMomirName(compiledMomir),
            kind: 'compiled-momir',
            ...(initialVariant === undefined ? {} : { initialVariant }),
            ...(activeRouteQuickEmblems.length > 0 ? { initialQuickEmblems: activeRouteQuickEmblems } : {}),
            ...(router.route.params['start'] === '1'
              ? {
                  autoStart: true,
                  onExitAutoStart: () =>
                    router.setParams({ start: '', variant: '', [QUICK_EMBLEM_PARAM]: '' }),
                }
              : {}),
            artFor: compiledMomirArtFor,
            sources: chipSources,
            selected: playSource.stem,
            onSource: chooseSource,
            opponent: opponents.opponent,
            onOpponent: opponents.onOpponent,
            onExploreCards: (poolStem) => router.navigate({ mode: 'cards', params: { set: poolStem } }),
          });
    }
    if (playSource.kind === 'battle-box') {
      const opponents = playOpponentProps(router);
      const preset = compiledBattleBox?.presets.find((candidate) => candidate.id === playSource.stem);
      return compiledBattleBox === null || preset === undefined
        ? battleBoxNotice()
        : createElement(BattleBoxRoute, {
            preset,
            lands: compiledBattleBox.lands,
            ...(activeRouteQuickEmblems.length > 0 ? { initialQuickEmblems: activeRouteQuickEmblems } : {}),
            ...(router.route.params['start'] === '1'
              ? {
                  autoStart: true,
                  onExitAutoStart: () => router.setParams({ start: '', [QUICK_EMBLEM_PARAM]: '' }),
                }
              : {}),
            artFor: compiledBattleBoxArtFor,
            sources: chipSources,
            selected: playSource.stem,
            onSource: chooseSource,
            opponent: opponents.opponent,
            onOpponent: opponents.onOpponent,
            onExploreCards: (poolStem) => router.navigate({ mode: 'cards', params: { set: poolStem } }),
          });
    }
    // A seat at a kernel table is `../routes/PlayRoute.ts`'s page whatever is
    // showing, but a seat at a Forge table over the network is not: its deck is
    // built out of the printed format or the cube it was dealt from, on that
    // source's own page, so it goes on down to the route below.
    if (
      playSource.kind === 'kernel' ||
      playSource.kind === 'native-cube' ||
      (routeSeats(router.route) && !routeSeatsObserved(router.route))
    ) {
      return sub === 'draft' && taken ? sections.draft(router) : sections.play(router);
    }
    if (playSource.kind === 'commander-table') return sections.play(router);
    // `mtg-r9vgk`, the playtester 2026-09-17. The Commander landing's two presses --
    // a Forge match on this machine and a Forge table over the network -- both
    // belong beside the deck they play, so the LAN one is built here, where the
    // lab's address and its `/api/health` answer already are, and handed down
    // to the route (`../routes/printed/lan-precon.ts`). The opponent cells go
    // with it: the column they chose between is the page's own head bar now.
    const lanPlay =
      sub === 'commander' && playSource.kind === 'printed'
        ? preconLanPlay({
            base: DEFAULT_TABLE_BASE,
            format: forgeFormatId(playSource),
            rules: forgeRules,
            availability: lanForgeSection(
              tableServer.running,
              tableServer.observed,
              forgeFormatId(playSource),
            ),
            // `mtg-ei4n5`. Token and deck in one write: the seat page reads its
            // deck off the route and falls back to the format's first one, so a
            // table opened alone came up on whichever deck ships first instead
            // of the one the host had just chosen.
            seat: (token, hostDeckId) => {
              router.setParams({ table: token, [PRECON_DECK_PARAM]: hostDeckId });
            },
          })
        : undefined;
    const body =
      playSource.kind === 'cube'
        ? sections.draft(router)
        : printedSelection(
            printed,
            playPrintedPage(sub),
            router,
            legacyCubeBackend,
            setPrintedPlaying,
            lanPlay,
            gatewayReadiness,
            nativeLaunch,
          );
    const content =
      nativeConstructed.status === 'failed'
        ? createElement(
            Fragment,
            null,
            createElement('p', { role: 'alert' }, nativeConstructed.message),
            body,
          )
        : body;
    return taken ? content : landingFrame(router, playSource, content, lanPlay === undefined);
  };

  const [replayExportNote, setReplayExportNote] = useState<string | null>(null);
  const reconstructedSavedReplay: ReplayState | null = useMemo(() => {
    if (savedRouteId === null || savedRouteId === '') return null;
    if (savedRouteRecord === null) {
      return { status: 'failed', message: `Saved game "${savedRouteId}" was not found on this device.` };
    }
    try {
      return { status: 'ready', log: reconstructSavedGameEventLog(savedRouteRecord) };
    } catch (cause: unknown) {
      return {
        status: 'failed',
        message: `Could not reconstruct saved replay: ${cause instanceof Error ? cause.message : String(cause)}`,
      };
    }
  }, [savedRouteId, savedRouteRecord]);

  // Which body a section draws.
  const views: UiViews = {
    play: playView,
    customize: (router) =>
      router.route.sub === 'sets' && !(effectiveHiddenSubs?.includes('sets') ?? false)
        ? sections.design()
        : sections.decks(router),
    cards: (router) =>
      router.route.sub === 'decks'
        ? createElement(DeckGallery, {
            state: deck,
            precons,
            ...(stagedSet.state.status === 'ready' ? { cards: stagedSet.state.cards } : {}),
            // The set the gallery names on each precon tile and files a saved
            // deck under, on the same terms `sections.decks` above records it.
            ...(sources.row === null || playSetName === null
              ? {}
              : { set: { name: playSetName, origin: sources.row.origin } }),
          })
        : sections.cards(router),
    analysis: (router) =>
      router.route.sub === 'replay' ? sections.replay(router) : sections.analysis(router),
  };

  const partialNotice = stagedSet.reduction === null ? null : reducedNoticeText(stagedSet.reduction);
  return createElement(App, {
    views,
    seated,
    // The mark is the lab's name and it stays the lab's name (`mtg-aqxi.17`).
    // It used to be the staged set's, on the argument that "MTG Lab" over a
    // named set says nothing about what you are looking at. What that cost is
    // what the playtester read off a phone: the one fixed point in the chrome moved
    // every time the picker did, and the mark is now a control — the way back to
    // Play — so a caption that renames itself is a button that renames itself.
    // Which set is staged is on the picker beside it.
    //
    // Nothing else rides here. The bar used to carry `foundation` under the mark
    // and `XMP · 2,700 games analyzed` on the right, and both were descriptions
    // of the application aimed at somebody already inside it. The games count is
    // a measurement and it belongs on Analysis, which is the route that can say
    // which set it measured and when; see `../routes/analysis/AnalysisView.ts`.
    title: props.title ?? 'The Taproom',
    ...(effectiveHiddenSubs === undefined ? {} : { hiddenSubs: effectiveHiddenSubs }),
    // Never on Play. That section chooses its own set, out of what it can
    // actually deal, and the chips above the landing are that choice
    // (`../routes/play/SourceChoice.ts`). One dropdown naming a set for every
    // tab at once is what put the Starter Commander decks in a list of sets and
    // offered a printed format under a section that deals no draft.
    //
    // Drawn on every other route: Cards, Customize and Analysis each read one
    // staged set, so a picker that lived on one of them would leave the others
    // showing the set somebody just switched away from.
    ...(!onPlay &&
    (setIndex.status === 'ready' ||
      props.legacyCubeUrl !== undefined ||
      cubeSelected ||
      printed.selected ||
      printed.rows.length > 0)
      ? {
          setPicker: createElement(SetPicker, {
            sets: [...(setIndex.status === 'ready' ? setIndex.index.sets : []), ...printed.rows, ...cubeRows],
            selected: printed.selected
              ? (printed.stem ?? chosenStem!)
              : cubeSelected
                ? LEGACY_CUBE_FORMAT
                : (sources.row?.stem ?? ''),
            onSelect: openSource,
          }),
        }
      : {}),
    // A reduced reference build has collector positions missing and renders
    // exactly like a set that does not, so the shell says which on every route
    // rather than only on stdout at launch (`mtg-h2rj`). Absent for every
    // ordinary set, which is the ordinary case rather than a failure.
    ...(cubeSelected || printed.selected || partialNotice === null ? {} : { notice: partialNotice }),
  });
}

/** The Customize tab's answer for the cube: there is nothing here to edit. */
export const CUBE_NO_DECKS_TITLE = 'The Legacy Cube ships no decks';
const CUBE_NO_DECKS_BODY =
  'Draft the cube on the Play tab to build one, or browse all 600 cards on the Cards tab.';

/** What the Commander section says with no constructed format staged. */
export const COMMANDER_UNSTAGED_TITLE = 'Commander decks are not staged';
const COMMANDER_UNSTAGED_BODY = 'Run `npm run play` to stage the Starter Commander decks.';

/** What the Momir section says with no Momir Basic format staged. */
export const MOMIR_UNSTAGED_TITLE = 'Momir Basic is not staged';
const MOMIR_UNSTAGED_BODY = 'Run `npm run play` to stage Momir Basic.';

/** What the Battle Box section says with no Battle Box presets staged. */
export const BATTLE_BOX_UNSTAGED_TITLE = 'Battle Box is not staged';
const BATTLE_BOX_UNSTAGED_BODY = 'Run `npm run play` to stage the Battle Box presets.';

function emptyNotice(title: string, body: string): ReactElement {
  return createElement(
    'div',
    { className: 'mtg-empty' },
    createElement('h2', { className: 'mtg-empty__title' }, title),
    createElement('p', { className: 'mtg-empty__body' }, body),
  );
}

/**
 * `mtg-a982g.5` deleted the workspace notice this replaces: a page title, a
 * paragraph and two links standing in for a section, drawn on Play and on
 * Customize both. The cube is drafted on Play and browsed on Cards, and both
 * of those are one press away in the bar, so what is left to say here is that
 * this tab has nothing for it.
 */
function cubeDecksNotice(): ReactElement {
  return emptyNotice(CUBE_NO_DECKS_TITLE, CUBE_NO_DECKS_BODY);
}

/**
 * The Commander section with nothing staged. The decks are a printed
 * constructed format (`../routes/play/sources.ts`), so a checkout that has
 * never staged one has no source at all rather than an empty deck list.
 */
function commanderNotice(): ReactElement {
  return emptyNotice(COMMANDER_UNSTAGED_TITLE, COMMANDER_UNSTAGED_BODY);
}

/** The Momir section with neither source staged. */
function momirNotice(): ReactElement {
  return emptyNotice(MOMIR_UNSTAGED_TITLE, MOMIR_UNSTAGED_BODY);
}

/** The Battle Box section with no presets staged. */
function battleBoxNotice(): ReactElement {
  return emptyNotice(BATTLE_BOX_UNSTAGED_TITLE, BATTLE_BOX_UNSTAGED_BODY);
}
