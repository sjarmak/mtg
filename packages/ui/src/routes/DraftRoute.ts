/**
 * Native offline Limited drafting: Standard pod draft, Chaos Draft (3 sets), and
 * Supreme Draft (18 fresh packs × 2 picks solo).
 *
 * The tab opens on a choice rather than on a pack (`mtg-tewc.7`): a seed in the
 * URL is a draft in progress and is drawn as one, and no seed at all is
 * `./draft/DraftChooser.ts` — New draft, Chaos Draft, Supreme Draft, and Continue
 * when the browser is holding a standard draft.
 */
import { createElement, Fragment, useMemo, useState } from 'react';
import type { ReactElement } from 'react';
import type { Card as DslCard } from '@mtg/dsl';
import type { QuickFormatEmblem } from '@mtg/kernel';
import type { PackCollation } from '@mtg/deckbuild';
import {
  combineChaosCards,
  DEFAULT_NATIVE_DRAFT_BOT_POLICY,
  DraftError,
  draftedPool,
  pickRandomChaosPacks,
  prepareChaosDraft,
  prepareDraft,
  runHumanSupremeDraft,
  runPreparedHumanDraft,
} from '@mtg/draft-export';
import type { ChaosPackSet, DraftPick, PreparedDraft } from '@mtg/draft-export';
import { renderCopy } from '../copy';
import { cubeById, cubePoolStem, prepareCubeDraft } from '../lab/cube-catalog';
import type { StagedCollation } from '../lab/staged-collation';
import { COLLATION_UNUSABLE_TITLE } from './PlayRoute';
import { DraftGame, kernelSplitKey, SupremeDraftGame } from './draft/DraftGame';
import type { DeckSetRef } from './deck/library';
import { DraftPack } from './draft/DraftPack';
import { buildDslSetGuide } from './draft/set-guide';
import { DRAFT_RESUME_BUTTON_LABEL, DraftChooser } from './draft/DraftChooser';
import type { ChaosSetOption, DraftOffer, DraftSavedResume } from './draft/DraftChooser';
import { draftResumeNote } from './draft/DraftChooser';
import {
  clearDraftSession,
  readDraftSession,
  resumeDraft,
  writeDraftSession,
  type DraftSession,
} from './draft/draft-session';
import {
  clearDraftSessionSource,
  inferStemFromCardIds,
  readDraftSessionSource,
  writeDraftSessionSource,
} from './play/play-library-model';
import {
  CHAOS_DRAFT_MODE,
  encodeChaosPacks,
  encodePickIndices,
  encodePickLog,
  readDraftInputs,
  REVIEW_VIEW,
  SUPREME_DRAFT_MODE,
} from './draft/params';
import type { DraftRouteParams } from './draft/params';
import type { PositionArt } from './play/position';
import { newSeed } from './play/seed';
import { stagedRatingByNameForSet } from '../lab/community-ratings';

export { encodeChaosPacks, encodePickLog } from './draft/params';
export type { DraftMode, DraftRouteParams } from './draft/params';
export type { ChaosSetOption } from './draft/DraftChooser';

const CURRENT_CHAOS_STEM = 'current';

function poolFoilsFromPicks(picks: readonly DraftPick[]): readonly boolean[] | null {
  if (picks.length === 0 || picks.some((pick) => pick.foil === undefined)) return null;
  return picks.map((pick) => pick.foil === true);
}

function buildStagedRatingOverrides(
  cards: readonly DslCard[] | null,
): ReadonlyMap<string, number> | undefined {
  if (cards === null || cards.length === 0) return undefined;
  const lookupCache = new Map<string, ReturnType<typeof stagedRatingByNameForSet>>();
  const overrides = new Map<string, number>();
  for (const card of cards) {
    const code = card.set.code.toUpperCase();
    let staged = lookupCache.get(code);
    if (!lookupCache.has(code)) {
      staged = stagedRatingByNameForSet(code);
      lookupCache.set(code, staged);
    }
    const rating = staged?.ratingOfName(card.name);
    if (rating !== undefined) overrides.set(card.id, rating);
  }
  return overrides.size > 0 ? overrides : undefined;
}

export type DraftSetState =
  | { readonly status: 'loading' }
  | { readonly status: 'ready'; readonly cards: readonly DslCard[] }
  | { readonly status: 'absent' }
  | { readonly status: 'failed'; readonly message: string };

/** One loaded native Limited set bundle for Chaos Draft. */
export interface LoadedChaosSet {
  readonly stem: string;
  readonly name: string;
  readonly cards: readonly DslCard[];
  readonly collation?: PackCollation;
  readonly artFor?: PositionArt;
}

export type ChaosSetsState =
  | { readonly status: 'idle' }
  | { readonly status: 'loading' }
  | { readonly status: 'ready'; readonly sets: readonly LoadedChaosSet[] }
  | { readonly status: 'failed'; readonly message: string };

export interface DraftRouteProps {
  readonly set: DraftSetState;
  readonly params: DraftRouteParams;
  readonly onSetParams: (params: Readonly<Record<string, string>>) => void;
  /**
   * That same set as the deck library records it, for a deck kept off the
   * build screen. Absent where the page has no index row to read an origin off.
   */
  readonly setRef?: DeckSetRef;
  /**
   * The printing's own sheets, absent, or present and undealable (`mtg-nmqp`).
   */
  readonly collation?: StagedCollation;
  readonly artFor?: PositionArt;
  /** All natively available Limited sets offered in the Chaos Draft Pack 1/2/3 pickers. */
  readonly chaosOptions?: readonly ChaosSetOption[];
  /** Stem of the currently selected native Limited set (defaults Pack 1 in Chaos setup). */
  readonly defaultChaosStem?: string;
  /** Loaded card/collation/art bundles for the active Chaos Draft packs. */
  readonly chaosSets?: ChaosSetsState;
  /** Source stem & set code for the active set, saved alongside the draft session for cross-set resume. */
  readonly sourceStem?: string;
  readonly setCode?: string;
  /** Optional cross-set resume callback when the saved draft belongs to a different set than currently selected. */
  readonly onResumeSavedDraft?: (session: DraftSession, sourceStem: string | null) => void;
  readonly quickEmblems?: readonly QuickFormatEmblem[];
  /** Active cube id when drafting a singleton cube natively (8 seats × 3×15). */
  readonly cubeId?: string;
  readonly initialCubesOpen?: boolean;
  readonly onSelectCube?: (cubeId: string) => void;
  readonly onExploreCubeCards?: (poolStem: string) => void;
}

function useDraftOffer(
  set: DraftSetState,
  onSetParams: (params: Readonly<Record<string, string>>) => void,
  sheets: PackCollation | null,
  activeDraft: boolean,
  cubeId: string | undefined,
): DraftOffer {
  return useMemo((): DraftOffer => {
    if (activeDraft || set.status !== 'ready') return { kind: 'none' };
    const session = readDraftSession();
    if (session === null) return { kind: 'none' };
    const prepareOverride =
      cubeId === undefined
        ? undefined
        : (seed: string, botPolicy: typeof session.botPolicy) =>
            prepareCubeDraft(set.cards, { seed, botPolicy });
    const resumed = resumeDraft(session, set.cards, sheets ?? undefined, prepareOverride);
    if (!resumed.ok) return { kind: 'none' };
    return {
      kind: 'offer',
      note: draftResumeNote(resumed.picks.length, resumed.totalPicks),
      onResume: (): void => {
        onSetParams({
          mode: '',
          packs: '',
          seed: resumed.seed,
          picks: encodePickLog([...resumed.picks]),
          ...(resumed.pickIndices === undefined
            ? {}
            : { pickIndices: encodePickIndices(resumed.pickIndices) }),
          bot: resumed.botPolicy,
        });
      },
    };
  }, [activeDraft, set, onSetParams, sheets]);
}

function empty(title: string, message: string): ReactElement {
  return createElement(
    'div',
    { className: 'mtg-empty' },
    createElement('h2', { className: 'mtg-empty__title' }, title),
    createElement('p', { className: 'mtg-empty__body' }, renderCopy(message)),
  );
}

/** Composes per-set art resolvers for multi-set Chaos Draft cards and tokens. */
function composeChaosArt(
  sets: readonly LoadedChaosSet[],
  fallback: PositionArt | undefined,
): PositionArt | undefined {
  const byCardId = new Map<string, NonNullable<PositionArt>>();
  const resolvers: NonNullable<PositionArt>[] = [];
  for (const entry of sets) {
    if (entry.artFor === undefined || entry.artFor === null) continue;
    resolvers.push(entry.artFor);
    for (const card of entry.cards) {
      if (!byCardId.has(card.id)) byCardId.set(card.id, entry.artFor);
    }
  }
  if (byCardId.size === 0 && resolvers.length === 0) return fallback;
  return (card, copy) => {
    const owned = byCardId.get(card.id)?.(card, copy) ?? null;
    if (owned !== null && owned.src.length > 0) return owned;
    for (const resolver of resolvers) {
      const hit = resolver(card, copy);
      if (hit !== null && hit.src.length > 0) return hit;
    }
    return fallback?.(card, copy) ?? null;
  };
}

type PreparedOutcome =
  { readonly ok: true; readonly prepared: PreparedDraft } | { readonly ok: false; readonly message: string };

export function DraftRoute(props: DraftRouteProps): ReactElement {
  const [fallbackSeed] = useState(() => newSeed('lab/draft'));
  const collation = props.collation ?? { kind: 'none' };
  const sheets: PackCollation | null = collation.kind === 'ready' ? collation.collation : null;
  const notes = collation.kind === 'unusable' ? [`${COLLATION_UNUSABLE_TITLE}: ${collation.message}`] : [];
  const withNotes = (body: ReactElement): ReactElement =>
    notes.length === 0
      ? body
      : createElement(
          Fragment,
          null,
          ...notes.map((line, index) =>
            createElement(
              'p',
              { key: `note-${String(index)}`, className: 'mtg-page-note', role: 'status' },
              renderCopy(line),
            ),
          ),
          body,
        );
  const hasSeed = props.params.seed !== undefined && props.params.seed !== '';
  const offer = useDraftOffer(props.set, props.onSetParams, sheets, hasSeed, props.cubeId);
  const inputs = useMemo(
    () => (hasSeed ? readDraftInputs(props.params, fallbackSeed) : null),
    [hasSeed, props.params, fallbackSeed],
  );
  const standardCards = props.set.status === 'ready' ? props.set.cards : null;
  const standardRatingOverrides = useMemo(() => buildStagedRatingOverrides(standardCards), [standardCards]);
  const standardActive =
    inputs !== null &&
    inputs.ok &&
    inputs.mode !== SUPREME_DRAFT_MODE &&
    !(inputs.mode === CHAOS_DRAFT_MODE && inputs.packs !== undefined);
  const inputSeed = inputs !== null && inputs.ok ? inputs.seed : '';
  const inputBotPolicy = inputs !== null && inputs.ok ? inputs.botPolicy : DEFAULT_NATIVE_DRAFT_BOT_POLICY;
  const standardSeed = standardActive ? inputSeed : '';
  const preparedStandard = useMemo((): PreparedOutcome | null => {
    if (!standardActive || standardCards === null || standardSeed === '') return null;
    try {
      const prepared =
        props.cubeId !== undefined
          ? prepareCubeDraft(standardCards, {
              seed: standardSeed,
              botPolicy: inputBotPolicy,
              ...(standardRatingOverrides === undefined ? {} : { ratingOverrides: standardRatingOverrides }),
            })
          : prepareDraft(standardCards, {
              ...(sheets === null ? {} : { collation: sheets }),
              seed: standardSeed,
              botPolicy: inputBotPolicy,
              ...(standardRatingOverrides === undefined ? {} : { ratingOverrides: standardRatingOverrides }),
            });
      return { ok: true, prepared };
    } catch (cause: unknown) {
      return { ok: false, message: cause instanceof Error ? cause.message : String(cause) };
    }
  }, [
    standardActive,
    standardCards,
    props.cubeId,
    sheets,
    standardSeed,
    inputBotPolicy,
    standardRatingOverrides,
  ]);
  const standardPackIds = useMemo((): readonly string[] => {
    if (preparedStandard === null || !preparedStandard.ok) return [];
    return runPreparedHumanDraft(preparedStandard.prepared).nextPick?.cards.map((card) => card.id) ?? [];
  }, [preparedStandard]);
  const standardPicks = inputs !== null && inputs.ok ? inputs.picks : undefined;
  const standardPickIndices = inputs !== null && inputs.ok ? inputs.pickIndices : undefined;
  const standardDraftState = useMemo(() => {
    if (preparedStandard === null || !preparedStandard.ok) return null;
    try {
      return {
        ok: true as const,
        draft: runPreparedHumanDraft(preparedStandard.prepared, {
          ...(standardPicks === undefined ? {} : { picks: standardPicks }),
          ...(standardPickIndices === undefined ? {} : { pickIndices: standardPickIndices }),
        }),
      };
    } catch (cause: unknown) {
      return {
        ok: false as const,
        message: cause instanceof DraftError ? cause.message : String(cause),
      };
    }
  }, [preparedStandard, standardPicks, standardPickIndices]);

  const chaosState = props.chaosSets;
  const chaosPackList =
    inputs !== null && inputs.ok && inputs.mode === CHAOS_DRAFT_MODE ? inputs.packs : undefined;
  const chaosSeed = chaosPackList !== undefined ? inputSeed : '';
  const chaosBundle = useMemo(() => {
    if (chaosPackList === undefined || chaosSeed === '') return null;
    if (chaosState?.status === 'loading' || chaosState?.status === 'failed') return null;
    const loadedByStem = new Map<string, LoadedChaosSet>();
    if (chaosState?.status === 'ready') {
      for (const entry of chaosState.sets) loadedByStem.set(entry.stem, entry);
    }
    if (standardCards !== null) {
      const currentEntry: LoadedChaosSet = {
        stem: props.defaultChaosStem ?? CURRENT_CHAOS_STEM,
        name: props.setRef?.name ?? 'Current set',
        cards: standardCards,
        ...(sheets === null ? {} : { collation: sheets }),
        ...(props.artFor === undefined ? {} : { artFor: props.artFor }),
      };
      if (!loadedByStem.has(currentEntry.stem)) loadedByStem.set(currentEntry.stem, currentEntry);
      if (!loadedByStem.has(CURRENT_CHAOS_STEM)) loadedByStem.set(CURRENT_CHAOS_STEM, currentEntry);
    }
    const resolvedSets: LoadedChaosSet[] = [];
    for (const stem of chaosPackList) {
      const entry = loadedByStem.get(stem);
      if (entry === undefined) return { kind: 'missing-set' as const, stem };
      resolvedSets.push(entry);
    }
    const chaosPackSets: readonly ChaosPackSet[] = resolvedSets.map((entry) => ({
      id: entry.stem,
      name: entry.name,
      cards: entry.cards,
      ...(entry.collation === undefined ? {} : { collation: entry.collation }),
    }));
    const combinedCards = combineChaosCards(chaosPackSets);
    const chaosArtFor = composeChaosArt(resolvedSets, props.artFor);
    const chaosRatingOverrides = buildStagedRatingOverrides(combinedCards);
    try {
      const prepared = prepareChaosDraft(chaosPackSets, {
        seed: chaosSeed,
        botPolicy: inputBotPolicy,
        ...(chaosRatingOverrides === undefined ? {} : { ratingOverrides: chaosRatingOverrides }),
      });
      return { kind: 'ready' as const, resolvedSets, combinedCards, chaosArtFor, prepared };
    } catch (cause: unknown) {
      return { kind: 'error' as const, message: cause instanceof DraftError ? cause.message : String(cause) };
    }
  }, [
    chaosPackList,
    chaosState,
    standardCards,
    props.defaultChaosStem,
    props.setRef,
    sheets,
    props.artFor,
    chaosSeed,
    inputBotPolicy,
  ]);
  const chaosDraftState = useMemo(() => {
    if (chaosBundle?.kind !== 'ready') return null;
    try {
      return {
        ok: true as const,
        draft: runPreparedHumanDraft(chaosBundle.prepared, {
          ...(standardPicks === undefined ? {} : { picks: standardPicks }),
          ...(standardPickIndices === undefined ? {} : { pickIndices: standardPickIndices }),
        }),
      };
    } catch (cause: unknown) {
      return {
        ok: false as const,
        message: cause instanceof DraftError ? cause.message : String(cause),
      };
    }
  }, [chaosBundle, standardPicks, standardPickIndices]);
  const effectiveChaosOptions: readonly ChaosSetOption[] =
    props.chaosOptions !== undefined && props.chaosOptions.length > 0
      ? props.chaosOptions
      : props.set.status === 'ready'
        ? [{ stem: props.defaultChaosStem ?? CURRENT_CHAOS_STEM, name: props.setRef?.name ?? 'Current set' }]
        : [];
  const effectiveChaosStem = props.defaultChaosStem ?? effectiveChaosOptions[0]?.stem;

  const isChaosInProgress =
    props.params.mode === CHAOS_DRAFT_MODE && props.params.seed !== undefined && props.params.seed !== '';

  if (!isChaosInProgress) {
    if (props.set.status === 'loading') {
      return createElement(
        'div',
        null,
        empty('Reading set.json…', 'The draft will open after the staged set is parsed.'),
      );
    }
    if (props.set.status === 'absent') {
      return createElement(
        'div',
        null,
        empty('No set staged', 'Run `npm run play` to stage an executable set before drafting.'),
      );
    }
    if (props.set.status === 'failed') {
      return createElement('div', null, empty('That staged set could not be read', props.set.message));
    }
  }

  const startStandard = (): void => {
    clearDraftSession();
    clearDraftSessionSource();
    props.onSetParams({
      mode: '',
      packs: '',
      seed: newSeed('lab/draft'),
      picks: '',
      pickIndices: '',
      bot: DEFAULT_NATIVE_DRAFT_BOT_POLICY,
      view: '',
    });
  };
  const startChaos = (packs: readonly [string, string, string]): void => {
    props.onSetParams({
      mode: CHAOS_DRAFT_MODE,
      packs: encodeChaosPacks(packs),
      seed: newSeed('lab/chaos'),
      picks: '',
      pickIndices: '',
      bot: DEFAULT_NATIVE_DRAFT_BOT_POLICY,
      view: '',
    });
  };
  const startRandomChaos = (): void => {
    if (effectiveChaosOptions.length === 0) return;
    const seed = newSeed('lab/chaos');
    const chosen = pickRandomChaosPacks(
      effectiveChaosOptions.map((opt) => opt.stem),
      `${seed}/select`,
      3,
    );
    const [p1, p2, p3] = chosen;
    if (p1 === undefined || p2 === undefined || p3 === undefined) return;
    props.onSetParams({
      mode: CHAOS_DRAFT_MODE,
      packs: encodeChaosPacks([p1, p2, p3]),
      seed,
      picks: '',
      pickIndices: '',
      bot: DEFAULT_NATIVE_DRAFT_BOT_POLICY,
      view: '',
    });
  };
  const startSupreme = (): void => {
    props.onSetParams({
      mode: SUPREME_DRAFT_MODE,
      packs: '',
      seed: newSeed('lab/supreme'),
      picks: '',
      pickIndices: '',
      bot: '',
      view: '',
    });
  };

  // No seed is no draft: show the Draft chooser (Standard, Chaos Draft, Supreme Draft).
  if (!hasSeed || inputs === null) {
    const readyCards = props.set.status === 'ready' ? props.set.cards : null;
    const activeCube = props.cubeId === undefined ? undefined : cubeById(props.cubeId);
    const guideName = props.setRef?.name ?? readyCards?.[0]?.set.code ?? 'Set';
    const activeSourceName = activeCube !== undefined ? activeCube.name : props.setRef?.name;
    const activeSourceCode =
      activeCube !== undefined ? undefined : (props.setCode ?? readyCards?.[0]?.set.code);
    const activeSourceMeta =
      activeCube !== undefined
        ? `${activeCube.origin} · ${activeCube.powerLevel} · ${String(activeCube.cardCount)} cards`
        : readyCards !== null
          ? `${String(readyCards.length)} cards · 3×15 pod`
          : undefined;
    const storedDraft = readDraftSession();
    const storedSource = storedDraft === null ? null : readDraftSessionSource();
    const savedResume: DraftSavedResume | undefined =
      storedDraft === null
        ? undefined
        : offer.kind === 'offer'
          ? { label: DRAFT_RESUME_BUTTON_LABEL, note: offer.note, onResume: offer.onResume }
          : {
              label: DRAFT_RESUME_BUTTON_LABEL,
              note: `${storedSource?.setCode ? `${storedSource.setCode} · ` : ''}${String(storedDraft.picks.length)} picks made`,
              onResume: (): void => {
                const targetStem =
                  storedSource?.sourceStem !== undefined && storedSource.sourceStem.length > 0
                    ? storedSource.sourceStem
                    : inferStemFromCardIds(storedDraft.packIds, props.chaosOptions ?? []);
                if (props.onResumeSavedDraft !== undefined) {
                  props.onResumeSavedDraft(storedDraft, targetStem);
                  return;
                }
                props.onSetParams({
                  ...(targetStem !== null && targetStem.length > 0 ? { source: targetStem } : {}),
                  mode: '',
                  packs: '',
                  seed: storedDraft.seed,
                  picks: encodePickLog([...storedDraft.picks]),
                  ...(storedDraft.pickIndices === undefined
                    ? {}
                    : { pickIndices: encodePickIndices(storedDraft.pickIndices) }),
                  bot: storedDraft.botPolicy,
                });
              },
            };
    return withNotes(
      createElement(
        'div',
        null,
        createElement(DraftChooser, {
          offer,
          ...(savedResume === undefined ? {} : { savedResume }),
          confirmNewOverwrite: storedDraft !== null,
          ...(activeSourceName === undefined ? {} : { activeSourceName }),
          ...(activeSourceCode === undefined ? {} : { activeSourceCode }),
          ...(activeSourceMeta === undefined ? {} : { activeSourceMeta }),
          onNew: startStandard,
          ...(effectiveChaosOptions.length > 0
            ? {
                chaosOptions: effectiveChaosOptions,
                ...(effectiveChaosStem === undefined ? {} : { defaultChaosStem: effectiveChaosStem }),
                onStartChaos: startChaos,
                onRandomChaos: startRandomChaos,
              }
            : {}),
          onStartSupreme: startSupreme,
          ...(readyCards !== null && readyCards.length > 0
            ? { setGuide: (): ReturnType<typeof buildDslSetGuide> => buildDslSetGuide(guideName, readyCards) }
            : {}),
          ...(props.cubeId === undefined
            ? {}
            : { activeCubeId: props.cubeId, activeCubeExploreStem: cubePoolStem(props.cubeId) }),
          ...(props.initialCubesOpen === true ? { initialCubesOpen: true } : {}),
          ...(props.onSelectCube === undefined ? {} : { onSelectCube: props.onSelectCube }),
          ...(props.onExploreCubeCards === undefined ? {} : { onExploreCubeCards: props.onExploreCubeCards }),
        }),
      ),
    );
  }

  if (!inputs.ok) {
    return createElement('div', null, empty('The draft link is invalid', inputs.message));
  }

  const onBack = (): void => {
    props.onSetParams({
      mode: '',
      packs: '',
      seed: '',
      picks: '',
      pickIndices: '',
      bot: '',
      view: '',
    });
  };

  // --- Supreme Draft (18 fresh packs × 2 picks, solo, zero bot wait) ---
  if (inputs.mode === SUPREME_DRAFT_MODE) {
    if (props.set.status !== 'ready') {
      return createElement('div', null, empty('Reading set.json…', 'Loading set for Supreme Draft.'));
    }
    let supreme;
    try {
      supreme = runHumanSupremeDraft(props.set.cards, {
        ...(sheets === null ? {} : { collation: sheets }),
        seed: inputs.seed,
        picks: inputs.picks,
        ...(inputs.pickIndices === undefined ? {} : { pickIndices: inputs.pickIndices }),
      });
    } catch (cause: unknown) {
      const message = cause instanceof DraftError ? cause.message : String(cause);
      return createElement(
        'div',
        null,
        empty(
          inputs.picks.length === 0
            ? 'This set cannot fill Supreme Draft packs'
            : 'The Supreme Draft transcript does not match its seed',
          message,
        ),
      );
    }

    if (supreme.complete) {
      return withNotes(
        createElement(SupremeDraftGame, {
          key: `supreme/${supreme.seed}/${encodePickLog(supreme.picks)}`,
          supreme,
          set: props.set.cards,
          ...(sheets === null ? {} : { collation: sheets }),
          ...(props.setRef === undefined ? {} : { setRef: props.setRef }),
          ...(props.artFor === undefined ? {} : { artFor: props.artFor }),
          ...(props.quickEmblems === undefined ? {} : { quickEmblems: props.quickEmblems }),
          reviewing: props.params.view === REVIEW_VIEW,
          onReview: (open: boolean): void => props.onSetParams({ view: open ? REVIEW_VIEW : '' }),
        }),
      );
    }

    const next = supreme.nextPick;
    if (next === null) throw new Error('an unfinished Supreme Draft has no next pick');
    return withNotes(
      createElement(DraftPack, {
        draft: { picks: supreme.picks },
        next: {
          round: next.round,
          pickNumber: next.pickNumber,
          packSize: next.packSize,
          cards: next.cards,
          foils: next.foils ?? null,
        },
        pool: supreme.pool,
        poolFoils: poolFoilsFromPicks(supreme.picked),
        cards: props.set.cards,
        splitKey: kernelSplitKey(supreme.seed),
        onBack,
        stripMeta: {
          packLabel: `Pack ${String(next.round)}/${String(next.totalPacks)} · Pick ${String(next.pickNumber)}/${String(next.picksPerPack)}`,
          passNote: 'Supreme · pick 2, discard rest',
          compactNote: `Supreme · ${String(next.packSize)} left`,
        },
        onPick: (card: DslCard, index: number): void => {
          const picks = [...supreme.picks, card.id];
          const pickIndices = [...(inputs.pickIndices ?? supreme.picks.map(() => null)), index];
          props.onSetParams({
            mode: SUPREME_DRAFT_MODE,
            packs: '',
            seed: supreme.seed,
            picks: encodePickLog(picks),
            pickIndices: encodePickIndices(pickIndices),
          });
        },
        onNewDraft: startSupreme,
        ...(props.artFor === undefined ? {} : { artFor: props.artFor }),
      }),
    );
  }

  // --- Chaos Draft (Pack 1 / Pack 2 / Pack 3 from any native Limited sets) ---
  if (inputs.mode === CHAOS_DRAFT_MODE && inputs.packs !== undefined) {
    const chaosPacks = inputs.packs;
    if (chaosState?.status === 'loading') {
      return createElement(
        'div',
        null,
        empty('Opening Chaos packs…', 'Loading the three selected native sets for Chaos Draft.'),
      );
    }
    if (chaosState?.status === 'failed') {
      return createElement('div', null, empty('Chaos Draft packs could not be read', chaosState.message));
    }
    if (chaosBundle?.kind === 'missing-set') {
      return createElement(
        'div',
        null,
        empty(
          'Chaos Draft set not available',
          `Could not find native Limited set "${chaosBundle.stem}" for Chaos Draft.`,
        ),
      );
    }
    if (chaosBundle?.kind === 'error') {
      return createElement(
        'div',
        null,
        empty(
          inputs.picks.length === 0
            ? 'These sets cannot fill Chaos Draft packs'
            : 'The Chaos Draft transcript does not match its seed',
          chaosBundle.message,
        ),
      );
    }
    if (chaosBundle?.kind !== 'ready' || chaosDraftState === null) {
      return createElement('div', null, empty('Opening Chaos packs…', 'Preparing Chaos Draft packs.'));
    }
    if (!chaosDraftState.ok) {
      return createElement(
        'div',
        null,
        empty('The Chaos Draft transcript does not match its seed', chaosDraftState.message),
      );
    }
    const { resolvedSets, combinedCards, chaosArtFor } = chaosBundle;
    const chaosDraft = chaosDraftState.draft;

    if (chaosDraft.result !== null) {
      const lineup = resolvedSets.map((entry) => entry.name).join(' / ');
      return createElement(DraftGame, {
        key: `chaos/${chaosDraft.botPolicy}/${chaosDraft.seed}/${encodePickLog(chaosDraft.picks)}`,
        draft: chaosDraft,
        set: combinedCards,
        ...(props.setRef === undefined ? {} : { setRef: props.setRef }),
        ...(chaosArtFor === undefined ? {} : { artFor: chaosArtFor }),
        ...(props.quickEmblems === undefined ? {} : { quickEmblems: props.quickEmblems }),
        contextNote: `Chaos Draft finished · ${String(chaosDraft.picks.length)} picks (${lineup}) · Opponent: bot-drafted deck.`,
        reviewing: props.params.view === REVIEW_VIEW,
        onReview: (open: boolean): void => props.onSetParams({ view: open ? REVIEW_VIEW : '' }),
      });
    }

    const next = chaosDraft.nextPick;
    if (next === null) throw new Error('an unfinished Chaos Draft has no next pick');
    const seat = chaosDraft.seats[chaosDraft.humanSeat];
    if (seat === undefined) throw new Error('the human seat is missing from this Chaos Draft');
    const roundSet = resolvedSets[next.round - 1];
    return createElement(DraftPack, {
      draft: chaosDraft,
      next,
      pool: draftedPool(seat),
      poolFoils: poolFoilsFromPicks(seat.picks),
      cards: combinedCards,
      splitKey: kernelSplitKey(chaosDraft.seed),
      onBack,
      ...(roundSet === undefined ? {} : { stripMeta: { modeNote: `Chaos · ${roundSet.name}` } }),
      onPick: (card: DslCard, index: number): void => {
        const picks = [...chaosDraft.picks, card.id];
        const pickIndices = [...(standardPickIndices ?? chaosDraft.picks.map(() => null)), index];
        props.onSetParams({
          mode: CHAOS_DRAFT_MODE,
          packs: encodeChaosPacks(chaosPacks),
          seed: chaosDraft.seed,
          picks: encodePickLog(picks),
          pickIndices: encodePickIndices(pickIndices),
          bot: chaosDraft.botPolicy,
        });
      },
      onNewDraft: (): void => startChaos(chaosPacks),
      ...(chaosArtFor === undefined ? {} : { artFor: chaosArtFor }),
    });
  }

  // --- Standard 3-pack pod draft ---
  if (props.set.status !== 'ready') {
    return createElement(
      'div',
      null,
      empty('Reading set.json…', 'The draft will open after the staged set is parsed.'),
    );
  }

  if (preparedStandard !== null && !preparedStandard.ok) {
    return createElement('div', null, empty('This set cannot fill draft packs', preparedStandard.message));
  }
  if (standardDraftState === null) {
    return createElement('div', null, empty('Reading set.json…', 'Preparing draft packs.'));
  }
  if (!standardDraftState.ok) {
    return createElement(
      'div',
      null,
      empty('The draft transcript does not match its seed', standardDraftState.message),
    );
  }
  const packIds = standardPackIds;
  const draft = standardDraftState.draft;

  if (draft.result !== null) {
    return withNotes(
      createElement(DraftGame, {
        key: `${draft.botPolicy}/${draft.seed}/${encodePickLog(draft.picks)}`,
        draft,
        set: props.set.cards,
        ...(props.setRef === undefined ? {} : { setRef: props.setRef }),
        ...(props.artFor === undefined ? {} : { artFor: props.artFor }),
        ...(props.quickEmblems === undefined ? {} : { quickEmblems: props.quickEmblems }),
        reviewing: props.params.view === REVIEW_VIEW,
        onReview: (open: boolean): void => props.onSetParams({ view: open ? REVIEW_VIEW : '' }),
      }),
    );
  }

  const next = draft.nextPick;
  if (next === null) throw new Error('an unfinished draft has no next pick');
  const seat = draft.seats[draft.humanSeat];
  if (seat === undefined) throw new Error('the human seat is missing from this draft');
  return withNotes(
    createElement(DraftPack, {
      draft,
      next,
      pool: draftedPool(seat),
      poolFoils: poolFoilsFromPicks(seat.picks),
      cards: props.set.cards,
      splitKey: kernelSplitKey(draft.seed),
      onBack,
      onPick: (card: DslCard, index: number): void => {
        const picks = [...draft.picks, card.id];
        const pickIndices = [...(standardPickIndices ?? draft.picks.map(() => null)), index];
        const pickedFoil =
          next.foils === undefined || next.foils === null ? null : (next.foils[index] ?? false);
        const pickFoils = [...seat.picks.map((prior) => prior.foil ?? null), pickedFoil];
        writeDraftSession(draft.seed, picks, packIds, draft.botPolicy, { pickIndices, pickFoils });
        writeDraftSessionSource({
          sourceStem: props.sourceStem ?? '',
          ...(props.setCode === undefined ? {} : { setCode: props.setCode }),
          ...(props.setRef?.name === undefined ? {} : { setName: props.setRef.name }),
        });
        props.onSetParams({
          seed: draft.seed,
          picks: encodePickLog(picks),
          pickIndices: encodePickIndices(pickIndices),
          bot: draft.botPolicy,
        });
      },
      onNewDraft: startStandard,
      ...(props.artFor === undefined ? {} : { artFor: props.artFor }),
    }),
  );
}
