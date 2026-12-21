/**
 * A dealt game, held and drawn.
 *
 * Both entry points render this — the route when a caller hands it a ready-made
 * game, the sealed screen for the game it just dealt — so the session and the
 * error line live in one place rather than in two that drift.
 *
 * The board is drawn from the seat being asked, and in a one-person game that
 * seat never moves: the session only ever stops on that person's seat. The
 * card that once covered the table while a shared screen changed hands left
 * with the shared-screen arm; two human seats survive only as a test fixture.
 */
import { createElement, Fragment, useCallback, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { ReactElement, ReactNode } from 'react';
import type { Card } from '@mtg/dsl';
import type { GameSetup, PlayerId } from '@mtg/kernel';
import { RenderBoundary } from '../../app/RenderBoundary';
import { routeHash } from '../../app/router';
import type { GameplayReport } from '../../net/gameplay';
import {
  SAVED_GAME_SCHEMA_VERSION,
  inferFormatFromSetup,
  inferSetCodeFromSetup,
  saveLocalGameRecord,
  savedGameId,
  type SavedGameBotPolicy,
  type SavedGameFormat,
} from '../../replay/saved-games';
import { resolveCardArt } from '../../lab/art-manifest';
import type { PositionArt } from './position';
import { OpeningRollBeat } from './OpeningRoll';
import { openingRollText, rollForFirst } from './opening-roll';
import { PlayView } from './PlayView';
import type { ReadPace } from './read-pace';
import { useGameplayReport } from './use-gameplay-report';
import { usePlaySession } from './use-session';
import type { PlayConfig } from './use-session';
import { saveCheckpoint } from './local-checkpoint';
import type { LocalCheckpoint } from './local-checkpoint';

export interface LiveGameProps {
  readonly config: PlayConfig;
  /**
   * Where the finished game is reported, or null for a surface that records
   * nothing. Required rather than defaulted, so a new surface states which it
   * is; `../../net/gameplay.ts` builds one from the format it dealt.
   */
  readonly report: GameplayReport | null;
  /** Controls belonging to whatever dealt the game; they join `PlayView`'s own strip. */
  readonly toolbar?: ReactNode;
  readonly gameUtilities?: ReactNode;
  /** Passed straight through to the table; see `PlayView`. */
  readonly artFor?: PositionArt;
  readonly checkpoint?: { readonly key: string; readonly saved: LocalCheckpoint | null };
  /** Optional set code for local saved-game replay indexing; inferred from deck cards when omitted. */
  readonly setCode?: string | null;
  /** Optional format for local saved-game replay indexing; inferred from report/setup when omitted. */
  readonly format?: SavedGameFormat;
  /** Optional navigation override when "Watch Replay" is pressed. */
  readonly onWatchReplay?: (savedGameId: string) => void;
  /** Optional initial card read pace override (e.g. `learning` for Learn to Play). */
  readonly defaultReadPace?: ReadPace;
  /** Optional callback fired once when the live game reaches a finished result. */
  readonly onGameFinished?: (result?: {
    readonly winner: PlayerId | null;
    readonly viewer: PlayerId;
  }) => void;
}

function navigateToSavedReplay(id: string): void {
  const hash = routeHash({ mode: 'analysis', sub: 'replay', params: { saved: id } });
  const loc = (globalThis as { readonly location?: { hash?: string } }).location;
  if (typeof loc === 'object' && loc !== null && typeof loc.hash === 'string') {
    loc.hash = hash;
  }
}

function botPolicyOf(config: PlayConfig): SavedGameBotPolicy {
  if (config.seats[0].kind === 'human' && config.seats[1].kind === 'human') return 'human';
  if (config.botPolicy !== undefined) return config.botPolicy;
  return config.botThinks === true ? 'strong' : 'greedy';
}

function collectSetupArtMaps(
  setup: GameSetup,
  artFor: PositionArt | undefined,
): {
  readonly artById?: Readonly<Record<string, string>>;
  readonly backArtById?: Readonly<Record<string, string>>;
} {
  if (artFor === undefined || artFor === null) return {};
  const seen = new Set<string>();
  const artById: Record<string, string> = {};
  const backArtById: Record<string, string> = {};
  const recordCard = (card: Card): void => {
    if (seen.has(card.id)) return;
    seen.add(card.id);
    const resolved = resolveCardArt(artFor, card, 0);
    if (resolved !== null && resolved.src.length > 0) {
      artById[card.id] = resolved.src;
    }
    if (resolved?.backArt !== undefined && resolved.backArt.src.length > 0) {
      backArtById[card.id] = resolved.backArt.src;
    }
  };
  for (const deck of setup.decks) {
    if (deck.commander !== undefined) recordCard(deck.commander);
    for (const card of deck.cards) recordCard(card);
  }
  if (setup.landStation !== undefined) {
    const station = setup.landStation;
    const stationCards =
      station.length === 2 && Array.isArray(station[0])
        ? [...(station[0] as readonly Card[]), ...(station[1] as readonly Card[])]
        : (station as readonly Card[]);
    for (const card of stationCards) recordCard(card);
  }
  return {
    ...(Object.keys(artById).length === 0 ? {} : { artById }),
    ...(Object.keys(backArtById).length === 0 ? {} : { backArtById }),
  };
}

/**
 * Records the session once the table has drawn it.
 *
 * It sits beside the table inside the game's own boundary, so its effect runs
 * only for a position that drew: when the table throws, the boundary replaces
 * both and this one never commits.
 */
function DrawnMark(props: { readonly onDraw: () => void }): null {
  useLayoutEffect(props.onDraw, [props.onDraw]);
  return null;
}

/**
 * Builds a fresh `PlayConfig` for a rematch after `New game` is pressed:
 * re-seeds the shuffle (and opening roll when present) and clears any initial
 * replay choices so the player gets a genuinely new game with the same decks.
 */
export function rematchConfig(config: PlayConfig, gameNumber: number, nonce: string): PlayConfig {
  const seed = `${config.setup.seed}/rematch-${String(gameNumber)}-${nonce}`;
  const openingRoll = config.openingRoll === undefined ? undefined : rollForFirst(seed);
  return {
    ...config,
    setup: {
      ...config.setup,
      seed,
      ...(openingRoll === undefined ? {} : { startingPlayer: openingRoll.winner }),
    },
    choices: undefined,
    ...(openingRoll === undefined ? {} : { openingRoll }),
  };
}

function LiveGameTable(props: LiveGameProps & { readonly onNewGame: () => void }): ReactElement {
  const {
    session,
    viewer,
    beat,
    resume,
    choose,
    error,
    autoPass,
    setAutoPass,
    watchBeats,
    yieldTo,
    triggerYields,
    yieldToTrigger,
    clearTriggerYield,
    undo,
    restore,
    canUndo,
    passStop,
    ignoredCards,
    toggleIgnoredCard,
    clearIgnoredCard,
    thinking,
  } = usePlaySession(props.config, props.checkpoint?.saved ?? undefined);
  // Reported once per finished game, and said on the root so a rig can read
  // whether the lab kept it without a network of its own.
  const gameplay = useGameplayReport(session, props.config, props.report);
  const names = props.config.names;
  // The last position the table drew, which `Try again` puts back when one
  // does not draw. Without it the route's boundary unmounted the game and the
  // retry dealt a new one.
  const drawn = useRef(session);
  const retry = useCallback((): void => {
    restore(drawn.current);
  }, [restore]);
  const [rolled, setRolled] = useState(props.checkpoint?.saved?.rolled ?? false);
  const [saveFailed, setSaveFailed] = useState(false);
  const [saveWarningDismissed, setSaveWarningDismissed] = useState(false);
  const finishedReported = useRef(false);
  const checkpointKey = props.checkpoint?.key;
  const strong = props.config.botThinks === true;
  const setCode = props.setCode !== undefined ? props.setCode : inferSetCodeFromSetup(props.config.setup);
  const format: SavedGameFormat =
    props.format ?? props.report?.format ?? inferFormatFromSetup(props.config.setup);
  const replayId = savedGameId(setCode, format, props.config.setup.seed);
  const botPolicy = botPolicyOf(props.config);
  const { artById, backArtById } = useMemo(
    () => collectSetupArtMaps(props.config.setup, props.artFor),
    [props.config.setup, props.artFor],
  );
  const canReplay = session.result !== null || session.choices.length > 0;
  const persistReplayRecord = useCallback((): void => {
    saveLocalGameRecord({
      schemaVersion: SAVED_GAME_SCHEMA_VERSION,
      id: replayId,
      setup: props.config.setup,
      seed: props.config.setup.seed,
      choices: [...session.choices],
      setCode,
      format,
      timestamp: new Date().toISOString(),
      result: session.result,
      viewer: props.config.viewer,
      names: [names[0], names[1]],
      botPolicy,
      turns: session.state.turn.number,
      decisions: session.decisions,
      status: session.result === null ? 'saved' : 'finished',
      ...(artById === undefined ? {} : { artById }),
      ...(backArtById === undefined ? {} : { backArtById }),
    });
  }, [
    replayId,
    props.config.setup,
    props.config.viewer,
    session.choices,
    session.result,
    session.state.turn.number,
    session.decisions,
    setCode,
    format,
    names,
    botPolicy,
    artById,
    backArtById,
  ]);
  const watchReplay = useCallback((): void => {
    persistReplayRecord();
    if (props.onWatchReplay !== undefined) {
      props.onWatchReplay(replayId);
    } else {
      navigateToSavedReplay(replayId);
    }
  }, [persistReplayRecord, props.onWatchReplay, replayId]);
  const markDrawn = useCallback(() => {
    drawn.current = session;
    if (session.result !== null && !finishedReported.current) {
      finishedReported.current = true;
      props.onGameFinished?.({ winner: session.result.winner, viewer: props.config.viewer });
    }
    if (session.result !== null || session.choices.length > 0) {
      persistReplayRecord();
    }
    if (checkpointKey === undefined) return;
    const { seats: _seats, ...position } = session;
    const failed = !saveCheckpoint(checkpointKey, {
      session: position,
      viewer,
      rolled,
      strong,
      autoPass,
      watchBeats,
    });
    setSaveFailed(failed);
    if (!failed) setSaveWarningDismissed(false);
  }, [
    checkpointKey,
    session,
    viewer,
    rolled,
    strong,
    autoPass,
    watchBeats,
    persistReplayRecord,
    props.onGameFinished,
  ]);
  const finishRoll = useCallback((): void => {
    setRolled(true);
  }, []);
  const roll = props.config.openingRoll;
  const rollBeat = roll !== undefined && (props.config.choices ?? []).length === 0 && !rolled;
  const rollNote =
    roll === undefined || session.state.turn.number > 1
      ? undefined
      : createElement('p', { className: 'mtg-page-note', role: 'status' }, openingRollText(roll, names));

  // Named for the same reason `PlayRoute`'s root is: this wrapper is a link in
  // the chain that carries the viewport's leftover height down to the table.
  return createElement(
    'div',
    {
      className: 'mtg-live',
      ...(gameplay === null ? {} : { 'data-mtg-gameplay': gameplay.status }),
      ...(gameplay?.status === 'recorded' ? { 'data-mtg-gameplay-id': gameplay.id } : {}),
      ...(gameplay?.status === 'refused' ? { 'data-mtg-gameplay-reason': gameplay.reason } : {}),
      ...(thinking ? { 'aria-busy': 'true' } : {}),
    },
    error === null ? null : createElement('p', { className: 'mtg-prompt__warning', role: 'alert' }, error),
    saveFailed && !saveWarningDismissed
      ? createElement(
          'div',
          { className: 'mtg-prompt__warning mtg-save-warning', role: 'alert' },
          createElement('span', null, 'This browser could not save the game. Reloading may lose progress.'),
          createElement(
            'button',
            {
              type: 'button',
              className: 'mtg-btn mtg-save-warning__dismiss',
              'aria-label': 'Dismiss save warning',
              onClick: () => setSaveWarningDismissed(true),
            },
            'Dismiss',
          ),
        )
      : null,
    rollBeat
      ? createElement(OpeningRollBeat, { roll, names, viewer: props.config.viewer, onDone: finishRoll })
      : null,
    createElement(
      RenderBoundary,
      { onRetry: retry },
      createElement(DrawnMark, { onDraw: markDrawn }),
      createElement(PlayView, {
        session,
        viewer,
        names,
        onChoose: choose,
        onNewGame: props.onNewGame,
        onWatchReplay: watchReplay,
        beat,
        onContinue: resume,
        // The auto-pass controls belong to whoever holds the session, which is
        // this component: they are settings for the seat being asked.
        autoPass,
        onAutoPass: setAutoPass,
        // Draw the session's pause markers without making them player settings.
        beats: watchBeats,
        onYield: yieldTo,
        // The third yield, from the same owner and for the same reason
        // (`./trigger-yields.ts`, `mtg-bz2.7`). All three of these arrive
        // together: the prompt's pair sets an answer, the panel's list is the
        // only way back out of one, and a view given one half would offer a
        // setting a player could not undo.
        onTriggerYield: yieldToTrigger,
        triggerYields,
        onClearTriggerYield: clearTriggerYield,
        // The rewind, from the component that owns the session. Its refusal
        // reaches the alert this file already draws above the table, which is
        // the whole reason the control presses through where `canUndo` is
        // false; `./undo.ts` argues it.
        onUndo: undo,
        canUndo,
        passStop,
        ignoredCards,
        onToggleIgnoredCard: toggleIgnoredCard,
        onClearIgnoredCard: clearIgnoredCard,
        ...(props.config.boardCap === undefined ? {} : { boardCap: props.config.boardCap }),
        ...(props.toolbar === undefined ? {} : { toolbar: props.toolbar }),
        ...(props.gameUtilities === undefined && !canReplay
          ? {}
          : {
              gameUtilities: createElement(
                Fragment,
                null,
                props.gameUtilities ?? null,
                canReplay
                  ? createElement(
                      'button',
                      { type: 'button', className: 'mtg-btn', onClick: watchReplay },
                      'Watch Replay',
                    )
                  : null,
              ),
            }),
        ...(props.artFor === undefined ? {} : { artFor: props.artFor }),
        ...(props.defaultReadPace === undefined ? {} : { defaultReadPace: props.defaultReadPace }),
        ...(thinking && session.result === null
          ? { awaitingName: names[props.config.viewer === 0 ? 1 : 0] }
          : {}),
        ...(rollNote === undefined ? {} : { status: rollNote }),
      }),
    ),
  );
}

export function LiveGame(props: LiveGameProps): ReactElement {
  const [rematch, setRematch] = useState<{ readonly count: number; readonly config: PlayConfig } | null>(
    null,
  );
  const startNewGame = useCallback((): void => {
    setRematch((current) => {
      const next = (current?.count ?? 0) + 1;
      const nonce = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
      return { count: next, config: rematchConfig(props.config, next, nonce) };
    });
  }, [props.config]);
  const activeConfig = rematch?.config ?? props.config;
  const activeCheckpoint =
    rematch === null
      ? props.checkpoint
      : props.checkpoint === undefined
        ? undefined
        : { key: props.checkpoint.key, saved: null };
  return createElement(LiveGameTable, {
    key: rematch?.count ?? 0,
    ...props,
    config: activeConfig,
    ...(activeCheckpoint === undefined ? {} : { checkpoint: activeCheckpoint }),
    onNewGame: startNewGame,
  });
}
