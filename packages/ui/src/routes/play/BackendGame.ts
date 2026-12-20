/**
 * A backend-neutral live session on the same board as generated-set play.
 *
 * The neutral projection carries fewer facts than the kernel, so this surface
 * leaves blocker relationships, attachments, derived keywords and staged
 * declarations absent. It carries the backend's explicit attacking flag, and
 * never guesses the relationships the projection does not expose. It never
 * branches on a backend id, decision kind, phase spelling, step spelling,
 * event detail or move id.
 */
import { createElement, useCallback, useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import type { ReactElement, ReactNode } from 'react';
import type {
  GameBackend,
  MoveLabel,
  PendingDecision,
  PlayInteraction,
  SeatId,
  SessionError,
  SessionSpec,
  TableView,
  TextDecisionInput,
} from '@mtg/engine';
import { labelDecision, seatViewOf, textSubmission } from '@mtg/engine';
import type { BeatKind, BeatSet, CombatBeat } from '@mtg/kernel';
import { DEFAULT_AUTO_PASS, DEFAULT_BEATS } from '@mtg/kernel';
import { BASIC_LAND_PRINTINGS } from '../../card/basic-land-printings';
import { symbolizeLine } from '../../card/SymbolText';
import type { PrintedCardPresentation } from '../../card/printed-card-art';
import { OFFICIAL_TOKEN_PRINTINGS } from '../../card/token-printings';
import type { PrintedPresentationSource } from '../../lab/printed-presentation-source';
import { seatPossessiveLeading, seatVerb } from '../../seat';
import { summarizePlayableChoices } from './ask-flyout';
import type { AskSlot } from './ask-flyout';
import { attackPlan, attackTargeting, describeDefender } from './attack-targets';
import type { AttackDefender } from './attack-targets';
import {
  backendBoardPosition,
  catalogIndex,
  movesBySeat,
  unpresentedNames,
  visibleObjects,
  zoneCard,
} from './backend-position';
import { withoutBridgeIdentifiers } from './choice-text';
import { attackControls, NO_STAGING } from './combat';
import type { AttackStaging } from './combat';
import { findInspected } from './inspect';
import { automaticBackendPass } from './backend-auto-pass';
import { automaticBackendMove } from './backend-auto-move';
import { useBackendBlocks } from './backend-blocks';
import { BackendEventLog } from './BackendEventLog';
import { BackendOpening } from './BackendOpening';
import {
  describeBackendOpenFailure,
  GATEWAY_STARTING_RETRY_MS,
  isGatewayStarting,
} from '../../net/gateway-starting';
import { onPageLeft } from './page-leave';
import { usePassKey } from './pass-key';
import { useCoarsePointer } from './pointer';
import { beatOnBoard } from './beat-motion';
import { inlineCastControls } from './cast-panel';
import { CombatDamageMove } from './CombatDamageMove';
import type { PlayChoice, PlayPrompt } from './prompt';
import { choicesByObject } from './prompt';
import { priorityFoot, priorityHolderText } from './priority';
import { LEGAL_MOVES_LABEL, promptPanel } from './rail';
import { orderBackendChoices } from './choice-order';
import { PlayContextRail } from './PlayRail';
import { PlaySurface } from './PlaySurface';
import { useEnumeratedSelection } from './selection';
import { useShardPrintings } from './shard-printings';
import type { TableSelection, TargetControl } from './selection';
import {
  createPlaySessionController,
  type PlaySessionController,
  type PlaySessionControllerState,
  type SessionFeed,
} from './session-controller';
import { stepBar } from './toolbar';
import { useStackHold } from './stack-hold';
import {
  backendStackPresentationKey,
  LEARNING_FIRST_TIME_NOTE,
  READ_PAUSE_NO_RESPONSE_NOTE,
  useReadPace,
} from './read-pace';

export const OPENING_SESSION_LABEL = 'Opening game…';
export const SUBMITTING_MOVE_LABEL = 'Submitting move…';
export const CLOSED_SESSION_LABEL = 'Game closed';
export const CLOSE_GAME_LABEL = 'Close game';
export const UNDO_COMMIT_REFUSAL = 'Completed actions and priority passes cannot be undone.';
export const UNDO_IN_FLIGHT_REFUSAL = 'Wait for the current move to finish before taking anything back.';
export const CARD_FACES_FAILED_LABEL = 'Some card faces could not be loaded';
export const GAME_STOPPED_LABEL = 'Game stopped';
export const GAME_STOPPED_TEXT = 'The engine failed, so this game cannot continue.';

/**
 * Submit failures after which the backend cannot be asked again (mtg-lab issue 338).
 * A refusal leaves the position playable; a dead or desynced process does not,
 * because Forge may already have applied the move whose answer was lost. A
 * table in this state says so and offers its exits instead of a board that
 * looks live with every control disabled.
 */
const FATAL_SUBMIT_ERRORS: ReadonlySet<SessionError['kind']> = new Set(['backend-failure', 'timeout']);

const NO_PRINTINGS: readonly PrintedCardPresentation[] = [];
const NO_NAMES: readonly string[] = [];

function isBasicLandPrinting(card: PrintedCardPresentation): boolean {
  return /^Basic Land\b/i.test(card.typeLine);
}

function eagerPrintingList(supplied: readonly PrintedCardPresentation[]): readonly PrintedCardPresentation[] {
  const suppliedBasics = new Set(
    supplied.filter(isBasicLandPrinting).map((card) => card.name.toLocaleLowerCase()),
  );
  return [
    ...BASIC_LAND_PRINTINGS.filter((card) => !suppliedBasics.has(card.name.toLocaleLowerCase())),
    ...OFFICIAL_TOKEN_PRINTINGS,
    ...supplied,
  ];
}

export interface BackendGameProps {
  readonly backend: GameBackend;
  readonly table: SessionSpec;
  /** Exact printing data used only to present observed named objects. */
  readonly printedCards?: readonly PrintedCardPresentation[];
  readonly presentationSource?: PrintedPresentationSource | undefined;
  /** Returns to the owning deck builder after the held session is released. */
  readonly onClose?: () => void;
  readonly onNewGame?: () => void;
  /** Dealer-owned route control, in the same strip used by generated play. */
  readonly toolbar?: ReactNode;
  /** Lets a builder recover from an open refusal without hiding the reason. */
  readonly onOpenFailure?: (message: string) => void;
  /** Positions the other seat reaches, for a table played over the network. */
  readonly feed?: SessionFeed;
}

const OPENING_STATE: PlaySessionControllerState = {
  phase: 'opening',
  session: null,
  error: null,
};

function openingSnapshot(): PlaySessionControllerState {
  return OPENING_STATE;
}

function subscribeToNothing(): () => void {
  return (): void => undefined;
}

type ForgeGameEndReason =
  'AllOpponentsLost' | 'Draw' | 'WinsGameSpellEffect' | 'AllHumansLost' | 'AllOpposingTeamsLost';

const FORGE_END_REASON_WORDS: Readonly<Record<ForgeGameEndReason, string>> = {
  AllOpponentsLost: 'all opponents lost',
  Draw: 'no player won',
  WinsGameSpellEffect: 'a spell or ability won the game',
  AllHumansLost: 'all human players lost',
  AllOpposingTeamsLost: 'all opposing teams lost',
};

function endReasonText(reason: string): string {
  const forgeReason = FORGE_END_REASON_WORDS[reason as ForgeGameEndReason];
  if (forgeReason !== undefined) return forgeReason;
  return reason
    .replace(/([A-Z]+)([A-Z][a-z])/g, '$1 $2')
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .toLowerCase();
}

function resultText(state: Extract<PlaySessionControllerState, { readonly phase: 'finished' }>): string {
  const result = state.session.result;
  if (result === null) return 'Game finished';
  const ending = `on turn ${String(result.endedOnTurn)}: ${endReasonText(result.reason)}`;
  if (result.winner === null) return `Game drawn ${ending}`;
  const winner = seatViewOf(state.session.view, result.winner).name;
  return `${winner} ${seatVerb(winner, 'wins', 'win')} ${ending}`;
}

function backendPrompt(
  decision: PendingDecision,
  labels: readonly MoveLabel[],
  play: PlayInteraction | undefined,
  explain: string,
  objectOids: readonly string[],
  view?: TableView,
  viewer?: number,
): PlayPrompt {
  const isStartingChoice = play?.automatic?.reason === 'local-starts';
  const playFirst = play?.automatic?.move;
  const byMove = new Map(decision.options.map((option) => [option.id, option]));
  const sourceOids = new Map<string, string[]>();
  const sourceCategories = new Map<
    string,
    Set<NonNullable<PlayInteraction['objectActions'][number]['category']>>
  >();
  for (const action of play?.objectActions ?? []) {
    const held = sourceOids.get(action.move) ?? [];
    if (!held.includes(action.oid)) held.push(action.oid);
    sourceOids.set(action.move, held);
    if (action.category !== undefined) {
      const categories = sourceCategories.get(action.move) ?? new Set();
      categories.add(action.category);
      sourceCategories.set(action.move, categories);
    }
  }
  const baseTexts = labels.map((label) =>
    withoutBridgeIdentifiers(label.text, [
      label.id,
      ...(byMove.get(label.id)?.targets.map((target) => target.oid) ?? []),
      ...objectOids,
    ]),
  );
  const totalByText = new Map<string, number>();
  for (const baseText of baseTexts) totalByText.set(baseText, (totalByText.get(baseText) ?? 0) + 1);
  const seenByText = new Map<string, number>();
  const choices = labels.map((label, index): PlayChoice => {
    const option = byMove.get(label.id);
    const categories = [...(sourceCategories.get(label.id) ?? [])];
    const objectKind: PlayChoice['kind'] =
      categories.length !== 1
        ? 'other'
        : categories[0] === 'play'
          ? 'playLand'
          : categories[0] === 'cast'
            ? 'castSpell'
            : categories[0] === 'ability'
              ? 'activateAbility'
              : categories[0] === 'mana'
                ? 'activateManaAbility'
                : 'declareAttackers';
    const kind: PlayChoice['kind'] =
      label.id === play?.passPriority ? 'passPriority' : label.id === play?.concede ? 'concede' : objectKind;
    const baseText = baseTexts[index] ?? label.text;
    const total = totalByText.get(baseText) ?? 1;
    const position = (seenByText.get(baseText) ?? 0) + 1;
    seenByText.set(baseText, position);
    return {
      index,
      label: isStartingChoice
        ? label.id === playFirst
          ? 'Play first'
          : 'Play second'
        : total > 1
          ? `${baseText} (${String(position)} of ${String(total)})`
          : baseText,
      detail: null,
      kind,
      oids: sourceOids.get(label.id) ?? [],
      aimedAt: option?.targets.map((target) => target.oid) ?? [],
    };
  });
  const ordered =
    !isStartingChoice && view !== undefined && viewer !== undefined
      ? orderBackendChoices(choices, view, viewer)
      : { choices, searchable: null };
  return {
    headline: isStartingChoice
      ? 'Choose who plays first'
      : play?.promptRole === 'opening-hand'
        ? 'Opening hand'
        : 'Choose an action',
    explain: isStartingChoice ? '' : explain,
    choices: ordered.choices,
    textInput: null,
    ...(ordered.searchable === null ? {} : { searchable: ordered.searchable }),
    truncated: !decision.complete,
    truncationWarning: 'The backend capped this enumeration, so some legal moves are not listed.',
  };
}

/** The contract supplies both validation bounds and the opaque-id constructor. */
function TextMove(props: {
  readonly input: TextDecisionInput;
  readonly submitting: boolean;
  readonly submit: (id: string) => void;
}): ReactElement {
  const [value, setValue] = useState('');
  const answer = value.trim();
  const valid = answer.length >= props.input.minLength && answer.length <= props.input.maxLength;
  return createElement(
    'form',
    {
      className: 'mtg-choices mtg-choices__text',
      role: 'group',
      'aria-label': LEGAL_MOVES_LABEL,
      onSubmit: (event: { preventDefault(): void }): void => {
        event.preventDefault();
        if (valid && !props.submitting) props.submit(textSubmission(props.input, answer));
      },
    },
    createElement(
      'label',
      { className: 'mtg-choices__group-title', htmlFor: 'mtg-backend-answer' },
      ...symbolizeLine(props.input.label),
    ),
    createElement('input', {
      className: 'mtg-input',
      id: 'mtg-backend-answer',
      name: 'backend-answer',
      type: 'text',
      value,
      minLength: props.input.minLength,
      maxLength: props.input.maxLength,
      autoComplete: 'off',
      onChange: (event: { currentTarget: { value: string } }): void => setValue(event.currentTarget.value),
    }),
    createElement(
      'button',
      { type: 'submit', className: 'mtg-btn', disabled: !valid || props.submitting },
      'Submit answer',
    ),
  );
}

function resultPanel(
  text: string,
  onNewGame: (() => void) | undefined,
  stopped: { readonly onClose: () => void } | null = null,
): ReactElement {
  return createElement(
    'section',
    { className: 'mtg-panel mtg-prompt' },
    createElement(
      'div',
      { className: 'mtg-panel__head' },
      createElement(
        'span',
        { className: 'mtg-panel__title' },
        stopped === null ? 'Game over' : GAME_STOPPED_LABEL,
      ),
    ),
    createElement(
      'div',
      { className: 'mtg-panel__body' },
      createElement('p', null, text),
      onNewGame === undefined
        ? null
        : createElement('button', { type: 'button', className: 'mtg-btn', onClick: onNewGame }, 'New game'),
      stopped === null
        ? null
        : createElement(
            'button',
            { type: 'button', className: 'mtg-btn', onClick: stopped.onClose },
            CLOSE_GAME_LABEL,
          ),
    ),
  );
}

function openingRollText(names: readonly [string, string], active: SeatId): string {
  const first = names[active === 0 ? 0 : 1];
  return `${first} ${seatVerb(first, 'plays', 'play')} first`;
}

function phaseStatus(state: PlaySessionControllerState, quietMove: string | null = null): ReactNode {
  if (state.phase === 'submitting') {
    return state.move === quietMove ? null : createElement('p', { role: 'status' }, SUBMITTING_MOVE_LABEL);
  }
  if (state.phase === 'error') {
    return createElement(
      'p',
      { className: 'mtg-prompt__warning', role: 'alert' },
      describeBackendOpenFailure(state.error),
    );
  }
  return null;
}

interface ObservedBeat {
  readonly kind: BeatKind;
  readonly key: string;
  readonly sentence: string;
}

/**
 * The other seat's play on top of the stack, held before the pass that lets it
 * resolve (issue 359).
 *
 * The backend already stops here: priority passes to the viewer with the
 * object on the stack (CR 117.3c), and only `automaticBackendPass` settled it
 * before the projection was ever painted. So this is the projection's own fact,
 * read off `stack` and `controller`, with no bridge change behind it. The key is
 * the object, so the hold is spent once per object and a second one put above it
 * gets its own.
 */
function observedStackBeat(view: TableView, viewer: SeatId, beats: BeatSet): ObservedBeat | null {
  if (!beats.has('stack')) return null;
  const top = view.stack.at(-1);
  if (top === undefined || top.controller === viewer) return null;
  const seat = seatViewOf(view, top.controller).name;
  return {
    kind: 'stack',
    key: `stack:${String(view.turn.number)}:${top.oid}`,
    sentence: `${seatPossessiveLeading(seat)} ${top.name} is on the stack.`,
  };
}

/**
 * The combat frame an observed projection can prove from shared facts alone.
 *
 * Priority follows each turn-based combat action, so an exact automatic pass
 * at one of these steps is the same no-question boundary where kernel play
 * pauses. At least one projected attacker is required: merely entering an
 * empty combat step is not something the normal table stops to show.
 */
function observedCombatBeat(
  view: TableView,
  play: PlayInteraction | undefined,
  beats: BeatSet,
): ObservedBeat | null {
  const attacking = seatViewOf(view, view.turn.active).battlefield.filter((object) => object.attacking);
  if (attacking.length === 0) return null;
  let kind: CombatBeat | null = null;
  if (play?.turnStep === 'declareAttackers') kind = 'attackers';
  if (play?.turnStep === 'declareBlockers') kind = 'blockers';
  if (play?.turnStep === 'firstStrikeDamage' || play?.turnStep === 'combatDamage') kind = 'damage';
  if (kind === null || !beats.has(kind)) return null;
  const attacker = seatViewOf(view, view.turn.active).name;
  const creatures = attacking.length === 1 ? '1 creature' : `${String(attacking.length)} creatures`;
  const sentence =
    kind === 'attackers'
      ? `${attacker} ${seatVerb(attacker, 'is', 'are')} attacking with ${creatures}.`
      : kind === 'blockers'
        ? 'Blockers have been declared.'
        : 'Combat damage is dealt.';
  return {
    kind,
    key: `${String(view.turn.number)}:${String(view.turn.active)}:${kind}`,
    sentence,
  };
}

/** Opens one backend session per mounted component and releases it on cleanup. */
export function BackendGame(props: BackendGameProps): ReactElement {
  const [opening] = useState(() => ({ backend: props.backend, table: props.table, feed: props.feed }));
  const [controller, setController] = useState<PlaySessionController | null>(null);
  const [autoPass, setAutoPass] = useState(DEFAULT_AUTO_PASS);
  const beats = DEFAULT_BEATS;
  // Every beat already shown, by key. A set rather than the last one, because a
  // stack object can be shown, covered by another and uncovered again, and it
  // was already read the first time.
  const [acknowledgedBeats, setAcknowledgedBeats] = useState<ReadonlySet<string>>(() => new Set());
  const [stageAllAttackers, setStageAllAttackers] = useState(false);
  // Who the next attacker is sent at, and who each staged one was. Both empty
  // until the player answers, which is the point (`./attack-targets.ts`).
  const [pickedDefender, setPickedDefender] = useState<string | null>(null);
  const [assignedDefenders, setAssignedDefenders] = useState<ReadonlyMap<string, AttackDefender>>(
    () => new Map(),
  );
  const [undoRefusal, setUndoRefusal] = useState<{
    readonly submitted: number;
    readonly projectionVersion: number;
    readonly text: string;
  } | null>(null);
  const [pregame, setPregame] = useState<'unseen' | 'seen' | 'chosen'>('unseen');
  const [openingRoll, setOpeningRoll] = useState<string | null>(null);
  const [openingDone, setOpeningDone] = useState(false);
  const coarse = useCoarsePointer();

  // React development StrictMode runs a setup/cleanup/setup cycle in one
  // commit. Defer creation by one microtask so that discarded setup can cancel
  // before it starts a real backend subprocess. The surviving setup still owns
  // and releases the one live session on an actual unmount.
  useEffect((): (() => void) => {
    let active = true;
    let next: PlaySessionController | null = null;
    queueMicrotask(() => {
      if (!active) return;
      next = createPlaySessionController(
        opening.backend,
        opening.table,
        opening.feed === undefined ? {} : { feed: opening.feed },
      );
      setController(next);
    });
    const stopWatching = onPageLeft(() => {
      if (next !== null) void next.close();
    });
    return () => {
      active = false;
      stopWatching();
      if (next !== null) void next.close();
    };
  }, [opening]);

  const state = useSyncExternalStore(
    controller?.subscribe ?? subscribeToNothing,
    controller?.getSnapshot ?? openingSnapshot,
    controller?.getSnapshot ?? openingSnapshot,
  );
  const session = state.session;
  const decision = session?.decision ?? null;
  const viewer: SeatId = session?.localSeats[0] ?? 0;
  const eagerPrintings = useMemo(
    () => eagerPrintingList(props.printedCards ?? NO_PRINTINGS),
    [props.printedCards],
  );
  const shardPrintings = useShardPrintings(
    props.presentationSource,
    props.presentationSource === undefined || session === null
      ? NO_NAMES
      : unpresentedNames(session.view, eagerPrintings),
  );
  useEffect((): void => {
    if (session === null || session.play === undefined) return;
    if (session.play.automatic?.reason === 'local-starts') {
      setPregame('chosen');
      return;
    }
    if (session.play.turnStep === null) {
      setPregame((seen) => (seen === 'unseen' ? 'seen' : seen));
      return;
    }
    if (
      pregame !== 'unseen' &&
      openingRoll === null &&
      session.view.turn.number === 1 &&
      session.view.seats.length === 2
    ) {
      setOpeningRoll(
        openingRollText([session.view.seats[0].name, session.view.seats[1].name], session.view.turn.active),
      );
    }
  }, [openingRoll, pregame, session, viewer]);
  const openingPending =
    !openingDone &&
    pregame !== 'unseen' &&
    session?.play !== undefined &&
    session.play.turnStep !== null &&
    session.view.turn.number === 1 &&
    session.view.seats.length === 2;
  const routineAutomatic = session === null ? null : automaticBackendMove(session, viewer);
  const passAutomatic =
    session === null || routineAutomatic !== null ? null : automaticBackendPass(session, viewer, autoPass);
  const proposedBeat =
    session === null || passAutomatic === null
      ? null
      : (observedStackBeat(session.view, viewer, beats) ??
        observedCombatBeat(session.view, session.play, beats));
  const shownBeat = proposedBeat === null || acknowledgedBeats.has(proposedBeat.key) ? null : proposedBeat;
  const automatic = openingPending ? null : (routineAutomatic ?? (shownBeat === null ? passAutomatic : null));
  const hiddenAutomatic = routineAutomatic ?? passAutomatic;
  // A routine adapter/controller move is not a human choice. Keep its old
  // decision hidden while the exact submission is in flight as well as during
  // the first effect pass, so setup and payment cannot flash a fallback panel.
  const interactiveDecision = state.phase === 'awaiting' && hiddenAutomatic === null ? decision : null;
  const declaredPass = session?.play?.passPriority ?? null;
  const passId =
    state.phase === 'awaiting' &&
    interactiveDecision !== null &&
    interactiveDecision.seat === viewer &&
    session?.view.priority === viewer &&
    declaredPass !== null &&
    interactiveDecision.options.some((option) => option.id === declaredPass)
      ? declaredPass
      : null;
  const onPass = useCallback((): void => {
    if (passId !== null) void controller?.submit(passId);
  }, [controller, passId]);
  const onContinue = useCallback((): void => {
    if (openingPending || shownBeat === null || passAutomatic === null) return;
    const key = shownBeat.key;
    setAcknowledgedBeats((seen) => new Set([...seen, key]));
    void controller?.submit(passAutomatic);
  }, [openingPending, shownBeat, controller, passAutomatic]);
  const readPace = useReadPace();
  const topStack = session?.view.stack.at(-1);
  const stackPresentationKey =
    !openingPending && shownBeat?.kind === 'stack' && topStack !== undefined
      ? backendStackPresentationKey(topStack)
      : null;
  const stackHold = useStackHold(
    !openingPending && shownBeat?.kind === 'stack' ? shownBeat.key : null,
    readPace.pace,
    onContinue,
    stackPresentationKey,
  );
  const stackContinueNote =
    !openingPending && shownBeat?.kind === 'stack'
      ? stackHold.learningFirstTime
        ? LEARNING_FIRST_TIME_NOTE
        : READ_PAUSE_NO_RESPONSE_NOTE
      : null;
  const declaredUndo = session?.play?.undo ?? null;
  const undoId =
    state.phase === 'awaiting' &&
    interactiveDecision !== null &&
    interactiveDecision.seat === viewer &&
    declaredUndo !== null &&
    interactiveDecision.options.some((option) => option.id === declaredUndo)
      ? declaredUndo
      : null;
  const onUndo = useCallback((): void => {
    if (undoId !== null) {
      setUndoRefusal(null);
      void controller?.submit(undoId);
      return;
    }
    if (session === null) return;
    setUndoRefusal({
      submitted: session.submitted,
      projectionVersion: session.view.version,
      text: state.phase === 'submitting' || automatic !== null ? UNDO_IN_FLIGHT_REFUSAL : UNDO_COMMIT_REFUSAL,
    });
  }, [automatic, controller, session, state.phase, undoId]);
  const passKeyNote = usePassKey({
    pass: openingPending ? null : shownBeat === null ? (passId === null ? null : onPass) : onContinue,
    decisions: session?.submitted ?? 0,
  });
  const labels =
    session === null || interactiveDecision === null ? [] : labelDecision(interactiveDecision, session.view);
  const names = session === null ? null : session.view.seats.map((seat) => seat.name);
  const declaredPriority =
    session !== null &&
    names !== null &&
    interactiveDecision !== null &&
    declaredPass !== null &&
    session.view.priority === interactiveDecision.seat &&
    interactiveDecision.options.some((option) => option.id === declaredPass);
  const prompt =
    session === null || interactiveDecision === null || interactiveDecision.input !== undefined
      ? null
      : backendPrompt(
          interactiveDecision,
          labels,
          session.play,
          declaredPriority ? priorityHolderText(session.view.priority, names!) : interactiveDecision.prompt,
          visibleObjects(session.view).map((object) => object.oid),
          session.view,
          viewer,
        );
  const offered = new Set(interactiveDecision?.options.map((option) => option.id) ?? []);
  const attackerRole = session?.play?.attackers ?? null;
  const attackerActions =
    state.phase === 'awaiting' &&
    interactiveDecision?.seat === viewer &&
    session?.play?.turnStep === 'declareAttackers' &&
    attackerRole !== null &&
    offered.has(attackerRole.confirm)
      ? session.play.objectActions.filter((action) => action.category === 'combat')
      : [];
  // A question outside a priority window opens the ask by itself, as it does in
  // a kernel game (`./ask-opens.ts`, the playtester 2026-10-19): a shockland's life
  // payment, a mana payment, a target. Priority and an attack the board stages
  // stay shut, per her 2026-08-20 ruling, because the board is how those are played.
  const asksOutsidePriority =
    interactiveDecision !== null &&
    interactiveDecision.seat === viewer &&
    attackerRole === null &&
    (declaredPass === null || !offered.has(declaredPass));
  const stagedAttackers = new Set(attackerRole?.staged ?? []);
  const attackPlanned =
    session === null || attackerRole === null
      ? null
      : attackPlan(attackerActions, offered, stagedAttackers, describeDefender(session.view));
  const attackConfirm =
    attackPlanned !== null && attackerRole !== null
      ? labels.findIndex((label) => label.id === attackerRole.confirm)
      : -1;
  // Whom the next creature goes at, and whom each staged one was sent at. Only
  // this surface knows the second: the projection says a creature attacks and
  // not at whom, so what was submitted is what is shown.
  const attackTargeted =
    attackPlanned === null
      ? null
      : attackTargeting(attackPlanned, stagedAttackers, assignedDefenders, pickedDefender, setPickedDefender);
  const attackPicked = attackTargeted?.picked ?? null;
  const attackQuestion = attackTargeted !== null;
  const attackEligible =
    attackPlanned === null || attackConfirm < 0
      ? new Set<string>()
      : new Set(
          [...attackPlanned.creatures].filter(
            (oid) =>
              attackPlanned.move(oid, attackPicked) !== null &&
              (!attackQuestion || attackPicked !== null || stagedAttackers.has(oid)),
          ),
        );
  const stageAttacker = (oid: string): void => {
    const move = attackPlanned?.move(oid, attackPicked) ?? null;
    if (move === null) return;
    // Recorded before it is sent, so the count on the picker is never behind
    // the click. A creature taken back out forgets its defender.
    setAssignedDefenders((was) => {
      const next = new Map(was);
      const defender = attackTargeted?.options.find((option) => option.key === attackPicked);
      if (stagedAttackers.has(oid) || defender === undefined) next.delete(oid);
      else next.set(oid, defender);
      return next;
    });
    void controller?.submit(move);
  };
  const staging: AttackStaging =
    attackConfirm < 0
      ? NO_STAGING
      : {
          eligible: attackEligible,
          staged: stagedAttackers,
          toggle: stageAttacker,
          stageAll: (): void => setStageAllAttackers(true),
          confirm: attackConfirm,
          ...(attackTargeted === null ? {} : { targets: attackTargeted }),
        };
  useEffect((): void => {
    if (attackerRole !== null) return;
    // The declaration is over, so the next one asks again from nothing.
    setPickedDefender(null);
    setAssignedDefenders((was) => (was.size === 0 ? was : new Map()));
  }, [attackerRole]);
  useEffect((): void => {
    if (!stageAllAttackers) return;
    if (state.phase === 'submitting' || state.phase === 'opening') return;
    if (attackConfirm < 0) {
      setStageAllAttackers(false);
      return;
    }
    const next = [...attackEligible].find((oid) => !stagedAttackers.has(oid));
    if (next === undefined) {
      setStageAllAttackers(false);
      return;
    }
    stageAttacker(next);
  });
  const byObject = prompt === null ? new Map<string, readonly PlayChoice[]>() : choicesByObject(prompt);
  const byPlayer = new Map(
    [...movesBySeat(viewer, interactiveDecision, session?.play)].map(([seat, ids]) => [
      seat,
      ids.flatMap((id) => {
        const index = labels.findIndex((label) => label.id === id);
        return index < 0 || prompt === null ? [] : [prompt.choices[index]!];
      }),
    ]),
  );
  const targetSets =
    interactiveDecision?.options.map((option) => option.targets.map((target) => target.oid)) ?? [];
  const distinctTargetSets = new Set(targetSets.map((keys) => JSON.stringify([...keys].sort())));
  const contextualTargets = new Set(
    targetSets.length < 2
      ? []
      : targetSets[0]?.filter((key) => targetSets.every((keys) => keys.includes(key))),
  );
  const blocks = useBackendBlocks(
    asksOutsidePriority ? interactiveDecision : null,
    session?.play,
    session?.submitted ?? 0,
    (move) => {
      void controller?.submit(move);
    },
  );
  const objectActions = session?.play?.objectActions ?? [];
  const selectingCombatant =
    objectActions.length > 0 &&
    objectActions.every((action) => action.category === 'combat') &&
    targetSets.every((keys) => keys.length === 1) &&
    distinctTargetSets.size === targetSets.length;
  const cardDecision =
    asksOutsidePriority &&
    blocks === null &&
    attackerRole === null &&
    (objectActions.length === 0 || selectingCombatant) &&
    (targetSets.length === 1 || distinctTargetSets.size > 1) &&
    interactiveDecision?.options.some((option) => option.targets.length > 0) === true;
  const [cardPick, setCardPick] = useState<{
    readonly at: number;
    readonly keys: readonly string[];
    readonly choice: number | null;
  } | null>(null);
  const pickedCards = cardPick?.at === session?.submitted ? (cardPick?.keys ?? []) : [];
  const selectionChoices = (prompt?.choices ?? []).map((choice) => ({
    ...choice,
    aimedAt: choice.aimedAt?.filter((key) => !contextualTargets.has(key)) ?? [],
  }));
  const cardOptions = selectionChoices.filter(
    (choice) =>
      (choice.aimedAt?.length ?? 0) > 0 && pickedCards.every((key) => choice.aimedAt?.includes(key)),
  );
  const completeCardOptions = cardOptions.filter((choice) =>
    choice.aimedAt?.every((key) => pickedCards.includes(key)),
  );
  const pickedChoice =
    (cardPick?.at === session?.submitted
      ? selectionChoices.find((choice) => choice.index === cardPick?.choice)
      : undefined) ?? (completeCardOptions.length === 1 ? completeCardOptions[0] : undefined);
  function pickCard(key: string): void {
    if (session === null) return;
    const keys = pickedCards.includes(key) ? pickedCards.filter((one) => one !== key) : [...pickedCards, key];
    if (!selectionChoices.some((choice) => keys.every((one) => choice.aimedAt.includes(one)))) return;
    setCardPick({ at: session.submitted, keys, choice: null });
  }
  const selection = useEnumeratedSelection({
    decisions: session?.submitted ?? 0,
    byObject,
    staged: {
      has: (key): boolean => byObject.get(key)?.length === 1 && byObject.get(key)?.[0]?.kind === 'castSpell',
      reset: (): void => {},
      render: (key, dismiss, cardName): ReactNode => {
        const choice = byObject.get(key)?.[0];
        const id = choice === undefined ? undefined : labels[choice.index]?.id;
        if (id === undefined) return null;
        return inlineCastControls(
          cardName,
          () => {
            dismiss();
            void controller?.submit(id);
          },
          dismiss,
          null,
          undefined,
          key,
        );
      },
    },
    onChoose: (index): void => {
      const id = labels[index]?.id;
      if (id !== undefined) void controller?.submit(id);
    },
  });
  const stopped =
    state.phase === 'error' && state.session !== null && FATAL_SUBMIT_ERRORS.has(state.error.kind)
      ? GAME_STOPPED_TEXT
      : null;
  const slot: AskSlot =
    shownBeat !== null
      ? { kind: 'board' }
      : interactiveDecision === null
        ? state.phase === 'finished' || stopped !== null
          ? { kind: 'report' }
          : { kind: 'idle' }
        : {
            kind: 'decision',
            count: labels.length,
            ...(prompt === null ? {} : { summary: summarizePlayableChoices(prompt.choices) }),
          };
  useEffect((): void => {
    if (state.phase !== 'error' || state.session !== null) return;
    if (isGatewayStarting(state.error)) return;
    props.onOpenFailure?.(describeBackendOpenFailure(state.error));
  }, [props.onOpenFailure, state]);
  useEffect((): (() => void) | void => {
    if (state.phase !== 'error' || state.session !== null) return;
    if (!isGatewayStarting(state.error)) return;
    const timer = setTimeout(() => controller?.retryOpen(), GATEWAY_STARTING_RETRY_MS);
    return () => clearTimeout(timer);
  }, [controller, state]);
  useEffect((): void => {
    if (state.phase !== 'awaiting') return;
    if (automatic !== null) void controller?.submit(automatic);
  }, [automatic, controller, state.phase]);

  if (state.phase === 'opening') {
    return createElement('p', { role: 'status' }, OPENING_SESSION_LABEL);
  }
  if (state.phase === 'closed') {
    return createElement('p', { role: 'status' }, CLOSED_SESSION_LABEL);
  }
  if (session === null) {
    return createElement(
      'div',
      { className: 'mtg-live', 'data-session-phase': state.phase },
      phaseStatus(state),
      createElement(
        'button',
        {
          type: 'button',
          className: 'mtg-btn',
          onClick: (): void => {
            void controller?.close();
            props.onClose?.();
          },
        },
        CLOSE_GAME_LABEL,
      ),
    );
  }

  const viewerName = seatViewOf(session.view, viewer).name;
  const result = state.phase === 'finished' ? resultText(state) : null;
  const close = (): void => {
    void controller?.close();
    props.onClose?.();
  };
  const choosingStart =
    session.play?.automatic?.reason === 'local-starts' && decision !== null && decision.seat === viewer;
  if (stopped === null && result === null && (choosingStart || openingPending)) {
    const startingLabels = choosingStart ? labelDecision(decision, session.view) : [];
    return createElement(BackendOpening, {
      names: session.view.seats.map((seat) => seat.name),
      viewer,
      selected: choosingStart ? viewer : session.view.turn.active,
      headline: choosingStart
        ? `${viewerName} ${seatVerb(viewerName, 'chooses', 'choose')} who plays first`
        : openingRollText([session.view.seats[0].name, session.view.seats[1].name], session.view.turn.active),
      choices: choosingStart ? backendPrompt(decision, startingLabels, session.play, '', []).choices : [],
      busy: state.phase === 'submitting',
      error: state.error?.message ?? null,
      onChoose: (index): void => {
        const id = startingLabels[index]?.id;
        if (id !== undefined) void controller?.submit(id);
      },
      onBegin: (): void => setOpeningDone(true),
      onClose: close,
    });
  }
  const combatDamage = session.play?.combatDamage ?? null;
  const graveyardKeys = new Set((session.view.seats[viewer]?.graveyard ?? []).map((object) => object.oid));
  const decisionContent =
    shownBeat !== null
      ? null
      : interactiveDecision === null
        ? stopped !== null
          ? resultPanel(stopped, props.onNewGame, { onClose: close })
          : result === null
            ? null
            : resultPanel(result, props.onNewGame)
        : interactiveDecision.input === undefined
          ? promptPanel(
              cardDecision
                ? {
                    ...prompt!,
                    choices: prompt!.choices.filter((choice) => (choice.aimedAt?.length ?? 0) > 0),
                  }
                : {
                    ...prompt!,
                    choices: prompt!.choices.filter(
                      (choice) =>
                        choice.kind !== 'concede' &&
                        !(
                          (choice.kind === 'activateAbility' || choice.kind === 'castSpell') &&
                          choice.oids.length > 0 &&
                          graveyardKeys.has(choice.oids[0]!)
                        ),
                    ),
                  },
              (choice) => {
                if (typeof choice !== 'number') return;
                const id = labels[choice]?.id;
                if (id !== undefined) void controller?.submit(id);
              },
              session.submitted,
            )
          : createElement(
              'section',
              {
                className:
                  combatDamage === null ? 'mtg-panel mtg-prompt' : 'mtg-panel mtg-prompt mtg-prompt--damage',
              },
              createElement(
                'div',
                { className: 'mtg-panel__head' },
                createElement(
                  'span',
                  { className: 'mtg-panel__title' },
                  combatDamage === null ? 'Supply an answer' : 'Assign combat damage',
                ),
                createElement(
                  'span',
                  { className: 'mtg-panel__note' },
                  combatDamage === null ? 'Free text' : `${String(combatDamage.total)} total`,
                ),
              ),
              createElement(
                'div',
                { key: `decision-${String(session.submitted)}`, className: 'mtg-panel__body' },
                createElement(
                  'p',
                  { className: 'mtg-prompt__explain' },
                  ...symbolizeLine(interactiveDecision.prompt),
                ),
                combatDamage === null
                  ? createElement(TextMove, {
                      input: interactiveDecision.input,
                      submitting: state.phase === 'submitting',
                      submit: (id): void => {
                        void controller?.submit(id);
                      },
                    })
                  : createElement(CombatDamageMove, {
                      assignment: combatDamage,
                      input: interactiveDecision.input,
                      submitting: state.phase === 'submitting',
                      submit: (id): void => {
                        void controller?.submit(id);
                      },
                    }),
              ),
            );
  const stepText = `${session.view.turn.phase} · ${session.view.turn.step}`;
  const fixedPriority = (askCollapsed: boolean): ReactElement =>
    priorityFoot({
      holder: session.view.priority,
      names: names!,
      stackDepth: session.view.stack.length,
      overYourOwn: passId !== null && session.view.stack.at(-1)?.controller === viewer,
      askCollapsed,
      stepText,
      passAt: passId === null ? null : 0,
      onPass,
      onContinue: shownBeat === null ? undefined : onContinue,
      continueNote: shownBeat === null ? null : stackContinueNote,
      keyNote: passKeyNote,
      ...(session.status === 'awaiting' && session.play !== undefined
        ? { canUndo: undoId !== null, onUndo }
        : {}),
    });
  const toolbar =
    props.toolbar ??
    createElement('button', { type: 'button', className: 'mtg-btn', onClick: close }, CLOSE_GAME_LABEL);
  // At the end of the phase bar on a fine pointer, as on a kernel table (`./PlayView.ts`).
  const dealerInBar = !coarse;
  const steps =
    session.play === undefined
      ? null
      : stepBar({
          ...(dealerInBar ? { tail: toolbar } : {}),
          step: session.play.turnStep,
          turnText: `Turn ${String(session.view.turn.number)}: ${seatViewOf(session.view, session.view.turn.active).name}`,
          stepText,
          autoPass,
          onAutoPass: setAutoPass,
          canYield: false,
          beats,
          readPace,
        });
  const position = backendBoardPosition(
    session.view,
    viewer,
    [...eagerPrintings, ...shardPrintings.cards],
    session.play,
  );
  const castSource = position.you.hand?.cards.find(
    ({ key }) =>
      key === selection.openKey &&
      byObject.get(key)?.length === 1 &&
      byObject.get(key)?.[0]?.kind === 'castSpell',
  );
  const cardTargeting: TargetControl | null = !cardDecision
    ? null
    : {
        oid: 'card-choice',
        stage: {
          candidates: [
            ...interactiveDecision!.options
              .filter((option) => cardOptions.some((choice) => labels[choice.index]?.id === option.id))
              .flatMap((option) =>
                option.targets
                  .filter((target) => !contextualTargets.has(target.oid))
                  .map((target) => ({
                    target: position.stack.entries.some((entry) => entry.key === target.oid)
                      ? { kind: 'spell' as const, oid: target.oid }
                      : { kind: 'card' as const, oid: target.oid },
                    label: target.name,
                  })),
              ),
            ...([0, 1] as const).flatMap((player) =>
              byPlayer.has(player)
                ? [
                    {
                      target: { kind: 'player' as const, player },
                      label: session.view.seats[player]!.name,
                    },
                  ]
                : [],
            ),
          ],
        },
        selected: new Set(pickedCards),
        aim: pickCard,
        aimSpell: pickCard,
        aimPlayer: (player): void => {
          const choices = byPlayer.get(player);
          if (choices?.length === 1)
            setCardPick({ at: session.submitted, keys: [], choice: choices[0]!.index });
        },
      };
  const cardControls = !cardDecision
    ? null
    : createElement(
        'div',
        {
          className: 'mtg-cast',
          role: 'group',
          'aria-label': 'Card selection',
        },
        createElement('p', { className: 'mtg-cast__ask', role: 'status' }, interactiveDecision!.prompt),
        ...(completeCardOptions.length > 1 ? completeCardOptions : []).map((choice) =>
          createElement(
            'button',
            {
              key: `mode-${String(choice.index)}`,
              type: 'button',
              className: 'mtg-btn',
              'aria-pressed': pickedChoice?.index === choice.index,
              onClick: (): void =>
                setCardPick({ at: session.submitted, keys: pickedCards, choice: choice.index }),
            },
            choice.label,
          ),
        ),
        createElement(
          'button',
          {
            key: 'confirm',
            type: 'button',
            className: 'mtg-btn',
            disabled: pickedChoice === undefined,
            onClick: (): void => {
              if (pickedChoice !== undefined) selection.choose(pickedChoice.index);
            },
          },
          'Confirm',
        ),
        createElement(
          'button',
          {
            key: 'cancel',
            type: 'button',
            className: 'mtg-btn',
            disabled: pickedCards.length === 0 && pickedChoice === undefined,
            onClick: (): void => setCardPick(null),
          },
          'Clear',
        ),
        ...selectionChoices
          .filter((choice) => (choice.aimedAt?.length ?? 0) === 0)
          .map((choice) =>
            createElement(
              'button',
              {
                key: choice.index,
                type: 'button',
                className: 'mtg-btn',
                'aria-pressed': pickedChoice?.index === choice.index,
                onClick: (): void => setCardPick({ at: session.submitted, keys: [], choice: choice.index }),
              },
              choice.label,
            ),
          ),
      );
  const tableSelection: TableSelection = {
    ...selection,
    pickerFor: castSource === undefined ? selection.pickerFor : () => null,
    targetBar:
      cardControls ??
      (castSource === undefined ? null : selection.pickerFor(castSource.key, castSource.card.name)),
    declaration: null,
    ordering: null,
    targeting: cardTargeting,
    paying: interactiveDecision?.kind === 'mana-payment',
  };
  const currentUndoRefusal =
    undoRefusal?.submitted === session.submitted && undoRefusal.projectionVersion === session.view.version
      ? createElement('p', { className: 'mtg-prompt__warning', role: 'alert' }, undoRefusal.text)
      : null;
  const shardFailure =
    shardPrintings.failure === null
      ? null
      : createElement(
          'p',
          { className: 'mtg-page-note', role: 'status' },
          `${CARD_FACES_FAILED_LABEL}: ${shardPrintings.failure}`,
        );

  return createElement(
    'div',
    { className: 'mtg-live', 'data-session-phase': state.phase },
    createElement(PlaySurface, {
      seatName: viewerName,
      slot: cardDecision || blocks !== null ? { kind: 'board' } : slot,
      panel:
        cardDecision || blocks !== null
          ? createElement('div', { className: 'mtg-sr-only' }, decisionContent)
          : decisionContent,
      priority: fixedPriority,
      steps,
      stepText,
      choicesMade: session.submitted,
      decisions: session.submitted,
      events: session.events.length,
      openingHand: session.play?.promptRole === 'opening-hand',
      opensItself:
        session.play?.promptRole === 'opening-hand' ||
        session.play?.automatic?.reason === 'local-starts' ||
        asksOutsidePriority,
      ...(dealerInBar && steps !== null ? {} : { toolbar }),
      status:
        phaseStatus(state, declaredPass) ??
        currentUndoRefusal ??
        shardFailure ??
        (openingRoll !== null && session.view.turn.number === 1
          ? createElement('p', { className: 'mtg-page-note' }, openingRoll)
          : null),
      projectionVersion: session.view.version,
      inspect: (key): ReturnType<typeof findInspected> => {
        const drawn = findInspected(position, key);
        if (drawn !== null || key === null) return drawn;
        const object = interactiveDecision?.options
          .flatMap((option) => option.targets)
          .find((target) => target.oid === key)?.object;
        if (object === undefined) return null;
        const card = zoneCard(object, catalogIndex([...eagerPrintings, ...shardPrintings.cards]));
        return { ...card, art: card.art ?? null };
      },
      contextRail: (inspected, reveal): ReactNode =>
        createElement(PlayContextRail, {
          entries: position.stack.entries,
          onConcede:
            session.play?.concede === undefined || session.play.concede === null
              ? undefined
              : () => {
                  const id = session.play?.concede;
                  if (id !== undefined && id !== null) void controller?.submit(id);
                },
          history: createElement(BackendEventLog, {
            events: session.events,
            localSeat: viewerName,
            openingRoll,
          }),
          inspected,
          reveal,
        }),
      table: {
        position,
        viewer,
        byObject,
        byPlayer,
        selection: blocks === null ? tableSelection : { ...tableSelection, targeting: blocks.targeting },
        staging,
        combat:
          blocks?.controls ??
          attackControls(staging, (choice): void => {
            if (typeof choice !== 'number') return;
            const id = labels[choice]?.id;
            if (id !== undefined) void controller?.submit(id);
          }),
        onResolve: passId === null ? null : onPass,
        beat: shownBeat === null ? null : beatOnBoard(shownBeat.kind, shownBeat.sentence, null),
      },
      onEscape: (): boolean => {
        if (selection.openKey === null) return false;
        selection.dismiss();
        return true;
      },
    }),
  );
}
