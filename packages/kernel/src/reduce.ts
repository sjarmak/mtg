/**
 * The reducer: `reduce(state, action) -> { state, events }`.
 *
 * Pure. No I/O, no globals, no mutation of the input — the returned state is a
 * new object graph that structurally shares everything the action did not
 * touch, so the caller's `state` is still perfectly valid afterwards (that is
 * the whole basis of O(1) forking).
 *
 * An action is applied and then the game *settles*: state-based actions run,
 * and any step that requires no decision from anybody advances on its own. The
 * reducer returns only when a player owes a decision or the game is over, so
 * an agent never has to submit a "do nothing" action to make the turn move.
 *
 * ## The contract and the two trigger stops
 *
 * That sentence was written when every decision the kernel could ask for was a
 * priority window or a combat declaration, and the design document
 * (`docs/design/dsl-v1-ability-model.md` §9, risk 2) priced targeted triggers as
 * a change to it. Read against what landed, the contract holds and needed no
 * restating: a trigger being put on the stack owes CR 603.3d's targets and an
 * optional trigger owes CR 603.3b's "you may", and both of those *are* decisions
 * a player owes. What changed is not when the reducer returns — it still returns
 * exactly when somebody owes something — but *where inside settling* that can
 * first become true. `settle` could already return with `awaiting` set, because
 * `cleanupStep` sets a discard from inside it; the trigger stops are two more
 * kinds of the same thing, one raised while abilities go on the stack and one
 * raised by a resolution (`stack.ts`).
 *
 * The sentence that did need restating is the narrower claim `settle`'s own
 * docblock made about its ordering, and it is restated below.
 */
import type { Action } from './actions';
import {
  applyAttackedPumpTrampleEmblems,
  payAttackReturnPermanentCosts,
} from './families/pareto28a-close-limited';
import { saddleMount } from './families/pareto35d-mechanics-pack';
import {
  cardManaValue,
  effectsForActivatedAbility,
  manaValue,
  hasTarget,
  isCastable,
  isCyclingFamilyAbility,
  isLoyaltyAbility,
  isMultipleTargetSpec,
  isPermanentCard,
  isSpellCard,
  loyaltyCostChange,
  modalLandFaceOf,
  settlePhyrexian,
  printedCardTypes,
  type Card,
  type Effect,
} from '@mtg/dsl';
import { stackEntryTargetingController } from './abilities';
import { actionCastFace, castFaceOf, IllegalActionError } from './actions';
import { canonicalCastAction } from './action-identity';
import { bestowAuraOf } from './bestow';
import {
  eligibleAttackers,
  eligibleBlockers,
  groupBlocks,
  groupAttackerOrders,
  tapAttackers,
  attackersNeedingOrder,
  blockersNeedingAttackerOrder,
} from './combat';
import { costAfterConvoke } from './convoke';
import { costAfterDelve } from './delve';
import { costAfterImprovise } from './improvise';
import {
  effectiveActivationManaCost,
  effectiveFlashbackCost,
  replicateUnitCost,
  selectedCastingManaCost,
} from './cost';
import { countTargetInstances } from './target-count';
import { nextPluralStage, resolvedTargetCount, shouldStagePluralTargets } from './plural-targets';
import { pendingPluralContext } from './pending-plural-context';
import { sacrificePermanent } from './destruction';
import { settledAction } from './damage-order';
import { placeCounters } from './counters';
import { answerDamagePrevention } from './damage';
import { tallyThrough, tapRetainedDamageCohort } from './effects';
import type { GameEvent } from './events';
import type { ObjectId, PlayerId } from './ids';
import { continuousEffectId, opponentOf } from './ids';
import { pendingDecision, pendingFreeCastCandidate, validateAction, validateBlockDeclaration } from './legal';
import { watchForcedRun } from './mandatory-loop';
import { addManaToPool, executePayment, executePaymentWithSpentColors, planPayment } from './mana';
import { staticPlayerRuleApplies } from './player-rules';
import { attackTaxCost, blockTaxCost } from './attack-tax';
import { copySpellOnStack } from './stack-spell-targets';
import { activateManaSource, continueManaCombination } from './mana-ability';
import { activateJhoira, activateMomir } from './momir';
import { suspendCard } from './suspend';
import { foretellCard } from './families/pareto26d-commander-keywords';
import { castMorph, turnFaceUp } from './morph';
import { unlockDoor } from './pareto27b-triggers-split';
import { activateNinjutsu } from './ninjutsu';
import { askMulligan, cardsToBottom, keepHand, takeMulligan } from './mulligan';
import { answerOpeningHandAction } from './opening-hand';
import { answerOptionalSacrifice } from './reflexive-destroy';
import { checkStateBasedActions, endGameWith, keepLegend } from './sba';
import { loseLife } from './life';
import { isRingBearer, ringTierOf } from './ring';
import {
  collectStateTriggers,
  collectTriggers,
  orderTriggers,
  putTriggersOnStack,
  triggerOrderQuestion,
  triggersInterchangeable,
} from './triggers';
import { answerMiracleReveal, askForMiracleReveal } from './miracle';
import {
  removeTriggersWithoutTargets,
  triggerOnStack,
  triggerQuestion,
  withChosenMode,
  withChosenTargets,
} from './trigger-choice';
import { copiableCardOf } from './state';
import { objectFilter } from './continuous';
import { satisfiesTargetFilter } from './target-filter';
import type {
  Attack,
  AttackerOrder,
  Block,
  CombatState,
  GameState,
  LinkedExileReference,
  PendingPluralTargets,
  Target,
} from './state';
import {
  pushAbility,
  pushCommanderTypeScryTrigger,
  pushCopiedCardSpell,
  pushSpell,
  pushVivienSearchTrigger,
  resolveAnswered,
  resolveMayAnswered,
  resolveTop,
  resolveUnlessAnswered,
} from './stack';
import { printedCardSubtypes } from './characteristics';
import { answerResolutionChoice } from './resolution-choice';
import type { Trace } from './trace';
import { beginTrace, emit, playerOf, putObject, updatePlayer, withState } from './trace';
import { activationLimitKey } from './transform';
import { advanceStep, finishCleanup, givePriority, withTurn } from './turn';
import {
  cleanupDiscardCount,
  freeCastFromHandPermissionApplies,
  staticPlayerRuleInstances,
} from './player-rules';
import {
  answerEntryAura,
  answerEntryCharacteristics,
  answerEntryOptionalCounter,
  answerEntryPayLife,
  answerEntryRevealSubtype,
  answerEntryLandSacrifice,
  answerEntryPlayer,
  answerEntryCreatureType,
  answerEntryBasicLandType,
  answerEntryCardName,
  answerEntryColors,
  answerEntryCopy,
  answerEntryCounter,
  answerEntryTimestampNext,
  CommanderZoneChoice,
  createToken,
  departTogether,
  drawCards,
  getObject,
  millCards,
  moveObject,
  putOnLibrary,
  tapObject,
  untapObject,
  tryObject,
} from './zones';
import { addCounters, counterCount } from './continuous';
import { removeCounters } from './counters';
import { nextBelow } from './rng';
import { spendEnergy } from './player-counters';
import {
  abilitiesOf,
  characteristicsOf,
  controllerOf,
  copiableValuesOf,
  currentActivatedAbilityAt,
  hasSubtype,
  isCreatureObject,
  hasCardType,
  powerOf,
  toughnessOf,
} from './layers';
import {
  answerCardName,
  answerNamedZoneExile,
  answerGraveyardChoice,
  answerBattlefieldChoice,
  answerSoulbondPair,
  answerPermanentPileAssignment,
  answerPermanentToKeep,
  answerSacrificePile,
  answerPopulate,
  answerHandDiscard,
  answerMayLoot,
  answerManaColor,
  answerDamageSource,
  answerDredge,
  answerGrantKeyword,
  answerBasicLandType,
  answerProtectionColor,
  answerTapOrUntap,
  answerCounterKindAdjustment,
  answerPayEnergy,
  answerPayXReveal,
  answerLinkedExileCreatureChoice,
  answerRevealedHandChoice,
  answerPermanentSacrifice,
  answerPermanentUntap,
  answerProliferate,
  answerScry,
  answerTopLibraryOrder,
  answerTopLibraryShuffle,
  answerTopLibrarySelect,
  continueGuildFeudContest,
  answerTopLibraryPartition,
  answerTopLibraryPile,
  answerSpellTargets,
  answerSearch,
  answerSearchDestination,
  applyResolutionEffects,
  discardFromHand,
  declineFreeCast,
  finishFreeCast,
} from './scry';
import { lookupObject, withObjects } from './object-table';

export interface ReduceResult {
  readonly state: GameState;
  readonly events: readonly GameEvent[];
}

const MAX_SETTLE_STEPS = 10_000;

/**
 * Runs state-based actions, puts waiting triggered abilities on the stack, and
 * auto-advances every step that needs no decision, stopping as soon as somebody
 * owes one (or the game ends).
 *
 * The order is CR 704.3 and CR 603.3b's: state-based actions, then the
 * triggers that have been waiting, then priority — and then the whole check
 * again, because resolving one of those things can produce another.
 *
 * Putting a trigger on the stack is three steps rather than one, and the order
 * of those three is CR 603.3d's. The abilities go on in APNAP order; any of them
 * with no legal target to choose is removed on the spot, before anybody is asked
 * anything; and only then is the controller of the bottom-most ability that owes
 * targets asked to aim it. Asking is a stop, so `settle` returns there and
 * `reduce` is called again with the answer — which is why the targets are read
 * back off the stack rather than kept in a local: this function's watermark is a
 * local and does not survive the return.
 *
 * The priority grant stays ahead of the question for the same reason it is
 * there at all: `givePriority` clears `awaiting`, so a question raised before it
 * would be erased by it. Which player is asked first is unaffected — a stop
 * outranks a priority window in `pendingDecision` — and the priority is waiting
 * where CR 117.3b wants it once the aiming is done.
 *
 * The scan watermark is a local rather than a state field, and that is sound
 * because of a property worth stating: `settle` is the only exit from `reduce`,
 * and it never returns while an event is unscanned. Every trace begins at zero
 * events (`beginTrace`) and `reduce` applies the action before settling, so the
 * events already here when it is called are this reduction's own and no trigger
 * has looked at them.
 */
/**
 * Whether the kernel is stopped *inside* a resolution rather than between two.
 *
 * The members are the pauses `scry.ts` raises, and they are the stops that
 * outrank a settling pass: CR 704.4 and CR 603.3 both wait for the spell or
 * ability to finish resolving, and a resolution asking its controller (or, for
 * `'permanentSacrifice'`, the effect's target) a question has not finished.
 * Every other `awaiting` value is raised between resolutions, where
 * state-based actions and triggers are exactly what should run.
 *
 * A predicate rather than one comparison per member in two places, because the
 * two places must agree: `settle` refusing to run while `finishResolution`
 * runs would put a trigger on the stack underneath a half-resolved spell, and
 * that is a disagreement no type catches.
 */
function pausedMidResolution(state: GameState): boolean {
  return (
    state.turn.awaiting === 'scry' ||
    state.turn.awaiting === 'manaColor' ||
    state.turn.awaiting === 'tapOrUntap' ||
    state.turn.awaiting === 'resolutionChoice' ||
    state.turn.awaiting === 'adjustCounterKind' ||
    state.turn.awaiting === 'payEnergy' ||
    state.turn.awaiting === 'payXReveal' ||
    state.turn.awaiting === 'linkedExileCreature' ||
    state.turn.awaiting === 'protectionColor' ||
    state.turn.awaiting === 'basicLandType' ||
    state.turn.awaiting === 'grantKeyword' ||
    state.turn.awaiting === 'dredge' ||
    state.turn.awaiting === 'damageSource' ||
    state.turn.awaiting === 'topLibraryOrder' ||
    state.turn.awaiting === 'topLibraryShuffle' ||
    state.turn.awaiting === 'topLibrarySelect' ||
    state.turn.awaiting === 'topLibraryPartition' ||
    state.turn.awaiting === 'topLibraryPile' ||
    state.turn.awaiting === 'searchLibrary' ||
    state.turn.awaiting === 'searchDestination' ||
    state.turn.awaiting === 'handDiscard' ||
    state.turn.awaiting === 'revealedHandChoice' ||
    state.turn.awaiting === 'graveyardChoice' ||
    state.turn.awaiting === 'battlefieldChoice' ||
    state.turn.awaiting === 'soulbondPair' ||
    state.turn.awaiting === 'populate' ||
    state.turn.awaiting === 'permanentSacrifice' ||
    state.turn.awaiting === 'optionalSacrifice' ||
    state.turn.awaiting === 'permanentToKeep' ||
    state.turn.awaiting === 'permanentPiles' ||
    state.turn.awaiting === 'permanentUntap' ||
    state.turn.awaiting === 'proliferate' ||
    state.turn.awaiting === 'entryCopy' ||
    state.turn.awaiting === 'entryCounter' ||
    state.turn.awaiting === 'entryAura' ||
    state.turn.awaiting === 'entryTimestampOrder' ||
    state.turn.awaiting === 'entryCharacteristics' ||
    state.turn.awaiting === 'entryOptionalCounter' ||
    state.turn.awaiting === 'entryPayLife' ||
    state.turn.awaiting === 'entryLandSacrifice' ||
    state.turn.awaiting === 'entryPlayer' ||
    state.turn.awaiting === 'entryCreatureType' ||
    state.turn.awaiting === 'entryBasicLandType' ||
    state.turn.awaiting === 'entryColors' ||
    state.turn.awaiting === 'spellTargets' ||
    state.turn.awaiting === 'freeCast' ||
    state.turn.awaiting === 'damagePrevention' ||
    state.turn.awaiting === 'cardName' ||
    state.turn.awaiting === 'namedZoneExile'
  );
}

function bankTriggers(trace: Trace, scanned: number): Trace {
  const fired = collectTriggers(trace, scanned);
  if (fired.length === 0) return trace;
  return withState(trace, {
    ...trace.state,
    deferredTriggers: [...(trace.state.deferredTriggers ?? []), ...fired],
  });
}

export function settle(trace: Trace): Trace {
  let current = trace;
  let scanned = 0;
  for (let iteration = 0; iteration < MAX_SETTLE_STEPS; iteration += 1) {
    // A scry or search choice is part of an effect that is still resolving.
    // State-based actions and triggered abilities wait until the whole spell or
    // ability is finished (CR 704.4, 603.3), so this stop outranks every
    // settling pass.
    if (pausedMidResolution(current.state)) {
      const entry = current.state.pendingBattlefieldEntryBatch;
      // Resolution continuations already bank their events. An entry choice
      // caused by a cost or an SBA outside that loop has no such continuation.
      return entry !== undefined && entry.resolution === undefined ? bankTriggers(current, scanned) : current;
    }
    // CR 103 pregame actions happen before any player would receive priority.
    // State-based actions therefore wait, and triggers caused by one action
    // must survive across reducer calls until the first priority window.
    if (current.state.turn.awaiting === 'openingHandAction') return bankTriggers(current, scanned);
    if (current.state.turn.awaiting === 'exertChoice') return bankTriggers(current, scanned);
    current = checkStateBasedActions(current, scanned);
    if (current.state.result !== null) return current;
    // CR 704.5j asked its controller a question, and CR 704.3 finishes the
    // state-based actions before CR 603.3b puts anything on the stack. Returning
    // here rather than falling through is what keeps that order: a trigger
    // pushed now would sit on the stack behind a board still in violation.
    //
    // What has already triggered is carried rather than left unscanned (#358):
    // the answer arrives in a later `reduce` with a fresh trace, so the events
    // of this one — the arriving copy's `permanentEntered` above all — would
    // never be read again, and CR 603.6a says that copy triggered on entering
    // whichever copy the legend rule then buries.
    if (current.state.turn.awaiting === 'legendRule' || pausedMidResolution(current.state)) {
      return bankTriggers(current, scanned);
    }
    const returning = current.state.commander?.returns[0];
    if (returning !== undefined && current.state.turn.awaiting === null) {
      return bankTriggers(
        withState(
          current,
          withTurn(current.state, {
            awaiting: 'commanderReturn',
            awaitingPlayer: getObject(current.state, returning).owner,
          }),
        ),
        scanned,
      );
    }

    const carried = current.state.deferredTriggers ?? [];
    if (current.state.deferredTriggers !== undefined) {
      const { deferredTriggers: _consumed, ...withoutDeferredTriggers } = current.state;
      current = withState(current, withoutDeferredTriggers);
    }
    const fired = orderTriggers(current.state, [
      ...carried,
      ...collectTriggers(current, scanned),
      ...collectStateTriggers(current.state),
    ]);
    scanned = current.events.length;
    if (fired.length > 0 && current.state.turn.step === 'untap') {
      current = withState(current, { ...current.state, deferredTriggers: fired });
    } else if (fired.length > 0) {
      const ordering = triggerOrderQuestion(current.state, fired);
      if (ordering !== null) {
        return withState(current, {
          ...withTurn(current.state, {
            priority: null,
            awaiting: 'triggerOrder',
            awaitingPlayer: ordering.player,
          }),
          pendingTriggerOrder: ordering,
        });
      }
      current = putTriggersOnStack(current, fired);
      current = removeTriggersWithoutTargets(current);
      // CR 117.3b: once abilities are on the stack somebody gets priority.
      // No DSL v1 card reaches this branch — every step a trigger can fire in
      // has already assigned priority by the time the scan runs, and the one
      // window that looked open is closed by `cleanupTurnEffects` clearing
      // damage and expiring effects in a single state, so nothing dies to a
      // pump wearing off. It is written anyway because the alternative is an
      // ability sitting on the stack in a step nobody can act in, which is a
      // silent stall rather than a visible failure.
      if (current.state.turn.priority === null && current.state.turn.awaiting === null) {
        current = givePriority(current, current.state.turn.active);
      }
      continue;
    }

    current = askForTriggerTargets(current);
    if (current.state.turn.awaiting !== null) return current;
    if (current.state.turn.priority !== null) return current;
    current = advanceStep(current);
  }
  throw new Error('settle did not converge; the turn machine is looping');
}

/**
 * Raises CR 603.3d's question for the bottom-most trigger that still owes its
 * targets, or leaves the trace alone when none does.
 *
 * Written as a pass over the whole stack rather than as a hand-off from the push
 * because the answer arrives in a later `reduce` call: two triggers that fired
 * together are aimed one at a time, and the second one's question has to be
 * raised by a settle that never saw them fire.
 */
function askForTriggerTargets(start: Trace): Trace {
  if (start.state.turn.awaiting !== null) return start;
  // CR 702.94a: a first-drawn miracle card is revealed, or not, before any
  // trigger it would create exists, so this question comes before the others.
  const trace = askForMiracleReveal(start);
  if (trace.state.turn.awaiting !== null) return trace;
  // A modal trigger's mode (CR 603.3c) is asked here too, before its targets
  // and in the same bottom-up order (mtg-lab #145).
  const question = triggerQuestion(trace.state);
  if (question === null) return trace;
  return withState(
    trace,
    withTurn(trace.state, {
      awaiting: question.kind,
      awaitingPlayer: stackEntryTargetingController(trace.state, question.pending.entry),
    }),
  );
}

function onChooseTriggerNext(trace: Trace, action: Extract<Action, { type: 'chooseTriggerNext' }>): Trace {
  const pending = trace.state.pendingTriggerOrder;
  const chosen = pending?.remaining[action.position];
  if (pending === undefined || chosen === undefined) {
    throw new IllegalActionError(action, 'no trigger order is being chosen');
  }
  const rest = pending.remaining.filter((_, position) => position !== action.position);
  const siblings = rest.filter((trigger) => triggersInterchangeable(trigger, chosen));
  const remaining = rest.filter((trigger) => !siblings.includes(trigger));
  const finished = remaining.every((trigger) => triggersInterchangeable(trigger, remaining[0]!));
  const ordered = [...pending.ordered, chosen, ...siblings, ...(finished ? remaining : [])];
  if (!finished) {
    return withState(trace, {
      ...trace.state,
      pendingTriggerOrder: { ...pending, ordered, remaining },
    });
  }
  const settled = [...pending.before, ...ordered];
  const next = triggerOrderQuestion(trace.state, pending.after, settled);
  if (next !== null) {
    return withState(trace, {
      ...withTurn(trace.state, { awaitingPlayer: next.player }),
      pendingTriggerOrder: next,
    });
  }
  const { pendingTriggerOrder: _answered, ...withoutPending } = trace.state;
  const cleared = withState(trace, withTurn(withoutPending, { awaiting: null, awaitingPlayer: null }));
  const stacked = removeTriggersWithoutTargets(putTriggersOnStack(cleared, [...settled, ...pending.after]));
  return givePriority(stacked, stacked.state.turn.active);
}

function retainPriority(trace: Trace, player: PlayerId): Trace {
  return withState(trace, withTurn(trace.state, { priority: player, passes: 0 }));
}

function onPass(trace: Trace, player: PlayerId): Trace {
  const passed = emit(trace, { type: 'priorityPassed', player });
  const passes = passed.state.turn.passes + 1;
  if (passes < 2) {
    const next = opponentOf(player);
    const state = withTurn(passed.state, { passes, priority: next });
    return emit(withState(passed, state), { type: 'priorityGained', player: next });
  }

  const quiet = withState(passed, withTurn(passed.state, { passes: 0, priority: null }));
  if (quiet.state.stack.length === 0) return advanceStep(quiet);

  const resolved = resolveTop(quiet);
  return finishResolution(resolved);
}

/**
 * What happens after the top of the stack has resolved: state-based actions,
 * then priority to the active player (CR 117.3b).
 *
 * The early return is the optional trigger's stop. `resolveTop` can hand back a
 * resolution that has not happened yet because its controller has been asked
 * whether to take it, and `givePriority` clears `awaiting` — so granting
 * priority here would erase the question and leave the ability on the stack with
 * nobody owing anything. The player who answers runs this same tail
 * (`onAnswerOptionalTrigger`), which is what puts priority back where CR 117.3b
 * wants it.
 */
function finishResolution(trace: Trace, priority = trace.state.turn.active): Trace {
  if (pausedMidResolution(trace.state)) return trace;
  const checked = checkStateBasedActions(trace, 0);
  if (checked.state.result !== null) return checked;
  if (checked.state.turn.awaiting !== null) return checked;
  return givePriority(checked, priority);
}

function onScry(trace: Trace, action: Extract<Action, { type: 'scry' | 'surveil' }>): Trace {
  return finishResolution(
    answerScry(trace, action.top, action.type === 'scry' ? action.bottom : action.graveyard),
  );
}

/** Resumes the stack object after its controller names the mana it produces. */
function onChooseManaColor(trace: Trace, action: Extract<Action, { type: 'chooseManaColor' }>): Trace {
  return finishResolution(answerManaColor(trace, action.player, action.color));
}

function onTopLibrary(
  trace: Trace,
  action: Extract<
    Action,
    { type: 'orderTopLibrary' | 'selectFromTopLibrary' | 'separateTopLibraryPiles' | 'chooseTopLibraryPile' }
  >,
): Trace {
  const answered =
    action.type === 'orderTopLibrary'
      ? answerTopLibraryOrder(trace, action.cards)
      : action.type === 'selectFromTopLibrary'
        ? answerTopLibrarySelect(trace, action.chosen, action.rest, action.alsoChosen)
        : action.type === 'separateTopLibraryPiles'
          ? answerTopLibraryPartition(trace, action.first, action.second)
          : answerTopLibraryPile(trace, action.pile);
  return action.type === 'separateTopLibraryPiles' ? answered : finishResolution(answered);
}

function onSearchLibrary(trace: Trace, action: Extract<Action, { type: 'searchLibrary' }>): Trace {
  return finishResolution(answerSearch(trace, action.found, action.answer));
}

function onChooseSearchDestination(
  trace: Trace,
  action: Extract<Action, { type: 'chooseSearchDestination' }>,
): Trace {
  return finishResolution(answerSearchDestination(trace, action.one));
}

function onChooseFromGraveyard(
  trace: Trace,
  action: Extract<Action, { type: 'chooseFromGraveyard' }>,
): Trace {
  return finishResolution(answerGraveyardChoice(trace, action.chosen));
}

function onChooseSoulbondPair(trace: Trace, action: Extract<Action, { type: 'chooseSoulbondPair' }>): Trace {
  return finishResolution(answerSoulbondPair(trace, action.partner));
}

function onChooseFromBattlefield(
  trace: Trace,
  action: Extract<Action, { type: 'chooseFromBattlefield' }>,
): Trace {
  return finishResolution(answerBattlefieldChoice(trace, action.chosen));
}

function onChoosePopulateToken(
  trace: Trace,
  action: Extract<Action, { type: 'choosePopulateToken' }>,
): Trace {
  return finishResolution(answerPopulate(trace, action.token));
}

function onSacrificePermanent(trace: Trace, action: Extract<Action, { type: 'sacrificePermanent' }>): Trace {
  return finishResolution(answerPermanentSacrifice(trace, action.oid));
}

function onChoosePermanentToUntap(
  trace: Trace,
  action: Extract<Action, { type: 'choosePermanentToUntap' }>,
): Trace {
  return finishResolution(answerPermanentUntap(trace, action.oid));
}

function onChooseCardName(trace: Trace, action: Extract<Action, { type: 'chooseCardName' }>): Trace {
  if (trace.state.pendingEntryCardNameChoice !== undefined) {
    return finishEntryAnswer(trace, answerEntryCardName(trace, action.name));
  }
  return finishResolution(answerCardName(trace, action.name));
}

function onChooseNamedZoneExile(
  trace: Trace,
  action: Extract<Action, { type: 'chooseNamedZoneExile' }>,
): Trace {
  return finishResolution(answerNamedZoneExile(trace, action.oid));
}

function onChooseSpellTargets(trace: Trace, action: Extract<Action, { type: 'chooseSpellTargets' }>): Trace {
  return finishResolution(
    answerSpellTargets(trace, action.targets, action.multiTargets, action.damageAllocations),
  );
}

function onChooseEntryCopy(trace: Trace, action: Extract<Action, { type: 'chooseEntryCopy' }>): Trace {
  return finishEntryAnswer(trace, answerEntryCopy(trace, action.copyOf));
}

function onChooseEntryCounterPermanent(
  trace: Trace,
  action: Extract<Action, { type: 'chooseEntryCounterPermanent' }>,
): Trace {
  return finishEntryAnswer(trace, answerEntryCounter(trace, action.permanent));
}

function onChooseEntryCharacteristics(
  trace: Trace,
  action: Extract<Action, { type: 'chooseEntryCharacteristics' }>,
): Trace {
  return finishEntryAnswer(trace, answerEntryCharacteristics(trace, action.mode));
}

function onChooseEntryOptionalCounter(
  trace: Trace,
  action: Extract<Action, { type: 'chooseEntryOptionalCounter' }>,
): Trace {
  return finishEntryAnswer(trace, answerEntryOptionalCounter(trace, action.accept));
}

function onChooseEntryPayLife(trace: Trace, action: Extract<Action, { type: 'chooseEntryPayLife' }>): Trace {
  return finishEntryAnswer(trace, answerEntryPayLife(trace, action.pay));
}

function onChooseEntryLandSacrifice(
  trace: Trace,
  action: Extract<Action, { type: 'chooseEntryLandSacrifice' }>,
): Trace {
  return finishEntryAnswer(trace, answerEntryLandSacrifice(trace, action.sacrifices));
}

function onChooseEntryPlayer(trace: Trace, action: Extract<Action, { type: 'chooseEntryPlayer' }>): Trace {
  return finishEntryAnswer(trace, answerEntryPlayer(trace, action.chosen));
}

function onChooseEntryCreatureType(
  trace: Trace,
  action: Extract<Action, { type: 'chooseEntryCreatureType' }>,
): Trace {
  return finishEntryAnswer(trace, answerEntryCreatureType(trace, action.creatureType));
}

function onChooseEntryBasicLandType(
  trace: Trace,
  action: Extract<Action, { type: 'chooseEntryBasicLandType' }>,
): Trace {
  return finishEntryAnswer(trace, answerEntryBasicLandType(trace, action.basicLandType));
}

function onChooseEntryColors(trace: Trace, action: Extract<Action, { type: 'chooseEntryColors' }>): Trace {
  return finishEntryAnswer(trace, answerEntryColors(trace, action.colors));
}

function onChooseEntryAuraHost(
  trace: Trace,
  action: Extract<Action, { type: 'chooseEntryAuraHost' }>,
): Trace {
  return finishEntryAnswer(trace, answerEntryAura(trace, action.host));
}

function onChooseEntryTimestampNext(
  trace: Trace,
  action: Extract<Action, { type: 'chooseEntryTimestampNext' }>,
): Trace {
  return finishEntryAnswer(trace, answerEntryTimestampNext(trace, action.oid));
}

/** Resumes a spell or ability after the last choice in a simultaneous entry batch. */
function finishEntryAnswer(before: Trace, answered: Trace): Trace {
  const continuation = before.state.pendingBattlefieldEntryBatch?.resolution;
  if (answered.state.pendingBattlefieldEntryBatch !== undefined) return answered;
  const guildFeudPhase = answered.state.pendingTopLibrary?.guildFeud?.phase;
  if (guildFeudPhase === 'opponentEntry' || guildFeudPhase === 'controllerEntry') {
    return finishResolution(continueGuildFeudContest(answered));
  }
  if (continuation === undefined) return finishResolution(answered, before.state.turn.priority ?? undefined);
  const resumed = applyResolutionEffects(
    answered,
    continuation.sourceOid,
    continuation.controller,
    continuation.remaining,
    continuation.x,
    continuation.objectToGraveyard,
    tallyThrough(answered, 0, continuation.tally),
    continuation.deferredTriggers,
    continuation.sourceCard,
    0,
  );
  return finishResolution(resumed);
}

/** Applies one CR 615.7 share and resumes the interrupted rules action when complete. */
function onAllocateDamagePrevention(
  trace: Trace,
  action: Extract<Action, { type: 'allocateDamagePrevention' }>,
): Trace {
  const pending = trace.state.pendingDamagePrevention;
  if (pending === undefined) throw new IllegalActionError(action, 'no damage allocation is pending');
  const since = trace.events.length;
  let answered = answerDamagePrevention(trace, action.sourceOid, action.amount);
  if (answered.state.pendingDamagePrevention !== undefined) return answered;
  if (pending.postDamageTaps !== undefined) {
    answered = tapRetainedDamageCohort(answered, pending.postDamageTaps);
  }
  if (pending.postDamageCantBlockSource !== undefined) {
    const hitOids = [
      ...new Set(
        answered.events
          .slice(since)
          .flatMap((event) =>
            event.type === 'damageDealt' && event.target.kind === 'permanent' && event.amount > 0
              ? [event.target.oid]
              : [],
          ),
      ),
    ];
    if (hitOids.length > 0) {
      answered = withState(answered, {
        ...answered.state,
        turnCombatRules: [
          ...answered.state.turnCombatRules,
          ...hitOids.map((subject) => ({
            rule: 'cantBlockThisTurn' as const,
            sourceOid: pending.postDamageCantBlockSource!,
            subject,
          })),
        ],
      });
    }
  }
  const continuation = pending.resolution;
  if (continuation === undefined) {
    return pending.resumePriority === null ? answered : givePriority(answered, pending.resumePriority);
  }
  const resumed = applyResolutionEffects(
    answered,
    continuation.sourceOid,
    continuation.controller,
    continuation.remaining,
    continuation.x,
    continuation.objectToGraveyard,
    tallyThrough(answered, since, continuation.tally),
    continuation.deferredTriggers,
    continuation.sourceCard,
    since,
  );
  return finishResolution(resumed);
}

/**
 * CR 701.8: a resolution's discard, performed when the last card is named.
 *
 * `onDiscard`'s two-arm shape at a different rule, and the shared arm is the
 * one that matters: a wide discard answered one card at a time holds its names
 * on `pendingSelection` and moves nothing until the selection is whole, so the
 * five-click discard and the one-click discard are the same log.
 *
 * The count comes off the pending record rather than off the hand, which is the
 * one line that differs from the cleanup discard and the reason these are two
 * functions. A cleanup discard's count is `hand.length - maximumHandSize` and
 * shrinks as cards leave; this one is printed on the card, was clamped to the
 * hand when the resolution stopped, and must not be re-derived from a hand a
 * `chooseDiscard`'s chooser does not even own.
 */
function onHandDiscard(trace: Trace, action: Extract<Action, { type: 'chooseDiscards' }>): Trace {
  const pending = trace.state.pendingHandDiscard;
  if (pending === undefined) throw new IllegalActionError(action, 'no discard is resolving');
  const isUnlessSingle =
    pending.unlessSingleOids !== undefined &&
    (trace.state.pendingSelection ?? []).length === 0 &&
    action.oids.length === 1 &&
    pending.unlessSingleOids.includes(action.oids[0]!);
  if (!isUnlessSingle && action.oids.length < pending.count) return holdSelection(trace, action.oids);
  return finishResolution(answerHandDiscard(trace, action.oids));
}

function onRevealedHandChoice(
  trace: Trace,
  action: Extract<Action, { type: 'chooseFromRevealedHand' }>,
): Trace {
  return finishResolution(answerRevealedHandChoice(trace, action.chosen));
}

/**
 * CR 603.3c: the mode a modal triggered ability was put on the stack with,
 * written onto its entry (mtg-lab #145). The entry's `mode` is what
 * resolution, targeting and replay read; the next settle asks for the chosen
 * mode's targets, if it has any.
 */
function onChooseTriggerMode(trace: Trace, action: Extract<Action, { type: 'chooseTriggerMode' }>): Trace {
  const pending = triggerOnStack(trace.state, action.oid);
  if (pending === null) throw new IllegalActionError(action, 'that trigger is not on the stack');
  let stateWithMode = withChosenMode(trace.state, action.oid, action.mode);
  if (
    pending.ability !== null &&
    pending.ability.kind === 'triggered' &&
    pending.ability.chooseOneNotYetChosen === true
  ) {
    const sourceObj = lookupObject(stateWithMode.objects, pending.source);
    if (sourceObj?.zone === 'battlefield') {
      const prior = sourceObj.chosenTriggerModes?.[pending.index] ?? [];
      stateWithMode = {
        ...stateWithMode,
        objects: withObjects(stateWithMode.objects, {
          [pending.source]: {
            ...sourceObj,
            chosenTriggerModes: {
              ...sourceObj.chosenTriggerModes,
              [pending.index]: [...prior, action.mode],
            },
          },
        }),
      };
    }
  }
  const chosen = withState(trace, stateWithMode);
  const emitted = emit(chosen, {
    type: 'triggerModeChosen',
    oid: action.oid,
    source: pending.source,
    mode: action.mode,
  });
  return withState(emitted, withTurn(emitted.state, { awaiting: null, awaitingPlayer: null }));
}

/**
 * CR 603.3d: the targets a triggered ability was aimed at, written onto its
 * entry.
 *
 * The ability is already on the stack — it went there before the question was
 * asked, which is the whole of CR 603.3d — so this changes one field and clears
 * the stop. Priority is not touched: it was granted before the question was
 * raised and is still owed to whoever had it.
 */
function onChooseTriggerTargets(
  trace: Trace,
  action: Extract<Action, { type: 'chooseTriggerTargets' }>,
): Trace {
  const pending = triggerOnStack(trace.state, action.oid);
  if (pending === null) throw new IllegalActionError(action, 'that trigger is not on the stack');
  if (shouldStagePluralTargets(pending.effects, action.multiTargets, action.damageAllocations)) {
    return beginTriggerPluralChoice(trace, action);
  }
  const aimed = withState(
    trace,
    withChosenTargets(trace.state, action.oid, action.targets, action.multiTargets, action.damageAllocations),
  );
  const emitted = emit(aimed, {
    type: 'triggerTargetsChosen',
    oid: action.oid,
    source: pending.source,
    targets: action.targets,
    ...(action.multiTargets === undefined ? {} : { multiTargets: action.multiTargets }),
    ...(action.damageAllocations === undefined ? {} : { damageAllocations: action.damageAllocations }),
  });
  return withState(emitted, withTurn(emitted.state, { awaiting: null, awaitingPlayer: null }));
}

/**
 * CR 603.3b: the answer to a "you may", which finishes the resolution the
 * question interrupted.
 *
 * `resolveAnswered` does what `resolveTop` would have done — accepting runs the
 * same tail a mandatory trigger runs, declining removes the ability and records
 * that it was declined — and then this runs `onPass`'s own tail, because the
 * resolution this completes is the one `onPass` started.
 */
function onAnswerOptionalTrigger(
  trace: Trace,
  action: Extract<Action, { type: 'answerOptionalTrigger' }>,
): Trace {
  const cleared = withState(trace, withTurn(trace.state, { awaiting: null, awaitingPlayer: null }));
  return finishResolution(resolveAnswered(cleared, action.accept));
}

/**
 * CR 601.2c: the answer to a spell's "you may", which finishes the resolution
 * the question interrupted. `onAnswerOptionalTrigger`'s tail exactly, for a
 * spell rather than a triggered ability — `resolveMayAnswered` is the half
 * that differs, and `action.player` is the chooser CR 601.2c asked, already
 * checked against the pending decision by `validateAction` before this runs.
 */
function onAnswerMay(trace: Trace, action: Extract<Action, { type: 'answerMay' }>): Trace {
  if (trace.state.pendingMayLoot !== undefined) {
    return finishResolution(answerMayLoot(trace, action.accept));
  }
  const cleared = withState(trace, withTurn(trace.state, { awaiting: null, awaitingPlayer: null }));
  return finishResolution(resolveMayAnswered(cleared, action.player, action.accept));
}

/**
 * CR 118.8: the answer to a spell's toll, which finishes the resolution the
 * question interrupted. `onAnswerMay` exactly, and the payment happens inside
 * `resolveUnlessAnswered` rather than here for the reason every other cost in
 * this kernel is charged where it is spent: a payment made in the reducer and
 * a resolution finished in `stack.ts` could disagree about whether the toll
 * bought anything.
 */
function onAnswerUnless(trace: Trace, action: Extract<Action, { type: 'answerUnless' }>): Trace {
  const cleared = withState(trace, withTurn(trace.state, { awaiting: null, awaitingPlayer: null }));
  return finishResolution(resolveUnlessAnswered(cleared, action.player, action.pay));
}

/**
 * CR 704.5j answered: the permanents the controller did not keep leave, and the
 * stop clears so the state-based actions can finish.
 *
 * Priority is not touched, for `onChooseTriggerTargets`' reason: it was never
 * taken away, so whoever held it when the sweep stopped still holds it. `settle`
 * runs `checkStateBasedActions` again immediately, which is where a second
 * collision is asked about and where the rest of this pass's actions happen.
 */
function onKeepLegend(trace: Trace, action: Extract<Action, { type: 'keepLegend' }>): Trace {
  const kept = keepLegend(trace, action.oid);
  return withState(kept, withTurn(kept.state, { awaiting: null, awaitingPlayer: null }));
}

function onPlayLand(trace: Trace, { player, oid, modalLand }: Extract<Action, { type: 'playLand' }>): Trace {
  const played = emit(trace, { type: 'landPlayed', player, oid });
  const face = modalLand === true ? modalLandFaceOf(getObject(trace.state, oid).card) : null;
  const moved = moveObject(
    played,
    oid,
    'battlefield',
    face === null ? { controller: player } : { controller: player, modalLandFace: face },
  );
  const state = withTurn(moved.state, { landsPlayed: moved.state.turn.landsPlayed + 1 });
  return retainPriority(withState(moved, state), player);
}

function awaitPendingPlural(trace: Trace, pending: PendingPluralTargets): Trace {
  const stage = nextPluralStage(pendingPluralContext(trace.state, pending).effects, pending);
  if (stage === null) return finishPendingPlural(trace, pending);
  const awaiting = stage.kind === 'targets' ? 'pluralTargets' : 'damageAllocation';
  return withState(trace, {
    ...trace.state,
    pendingPluralTargets: pending,
    turn: { ...trace.state.turn, awaiting, awaitingPlayer: pending.player },
  });
}

function clearPendingPlural(state: GameState): GameState {
  const { pendingPluralTargets: _finished, ...rest } = state;
  return withTurn(rest, { awaiting: null, awaitingPlayer: null });
}

function completedCastAction(pending: PendingPluralTargets): Extract<Action, { type: 'castSpell' }> {
  return {
    type: 'castSpell',
    player: pending.player,
    oid: pending.oid,
    targets: pending.targets,
    multiTargets: pending.multiTargets,
    ...(pending.adventure === true ? { adventure: true } : {}),
    ...(pending.modalBack === true ? { modalBack: true } : {}),
    ...(pending.splitFace === undefined ? {} : { splitFace: pending.splitFace }),
    ...(Object.keys(pending.damageAllocations).length === 0
      ? {}
      : { damageAllocations: pending.damageAllocations }),
    ...(pending.x === undefined ? {} : { x: pending.x }),
    ...(pending.lifePaid === undefined ? {} : { lifePaid: pending.lifePaid }),
    ...(pending.mode === undefined ? {} : { mode: pending.mode }),
    ...(pending.castingCost === undefined ? {} : { castingCost: pending.castingCost }),
    ...(pending.sacrifices === undefined ? {} : { sacrifices: pending.sacrifices }),
    ...(pending.discards === undefined ? {} : { discards: pending.discards }),
    ...(pending.kicked === undefined ? {} : { kicked: pending.kicked }),
    ...(pending.replicate === undefined ? {} : { replicate: pending.replicate }),
    ...(pending.buyback === undefined ? {} : { buyback: pending.buyback }),
    ...(pending.lifePaid === undefined ? {} : { lifePaid: pending.lifePaid }),
  };
}

function completedActivationAction(
  pending: PendingPluralTargets,
): Extract<Action, { type: 'activateAbility' }> {
  if (pending.abilityIndex === undefined) throw new Error('pending plural activation has no ability index');
  return {
    type: 'activateAbility',
    player: pending.player,
    oid: pending.oid,
    abilityIndex: pending.abilityIndex,
    targets: pending.targets,
    multiTargets: pending.multiTargets,
    ...(Object.keys(pending.damageAllocations).length === 0
      ? {}
      : { damageAllocations: pending.damageAllocations }),
    sacrifices: pending.sacrifices ?? [],
    ...(pending.taps === undefined ? {} : { taps: pending.taps }),
    ...(pending.discards === undefined ? {} : { discards: pending.discards }),
    ...(pending.exiledFromGraveyard === undefined
      ? {}
      : { exiledFromGraveyard: pending.exiledFromGraveyard }),
    ...(pending.x === undefined ? {} : { x: pending.x }),
    ...(pending.lifePaid === undefined ? {} : { lifePaid: pending.lifePaid }),
    ...(pending.mode === undefined ? {} : { mode: pending.mode }),
  };
}

function finishPendingPlural(trace: Trace, pending: PendingPluralTargets): Trace {
  const cleared = withState(trace, clearPendingPlural(trace.state));
  if (pending.origin === 'cast') return onCastSpell(cleared, completedCastAction(pending));
  if (pending.origin === 'activation') {
    return onActivateAbility(cleared, completedActivationAction(pending));
  }
  return onChooseTriggerTargets(cleared, {
    type: 'chooseTriggerTargets',
    player: pending.player,
    oid: pending.oid,
    targets: pending.targets,
    multiTargets: pending.multiTargets,
    ...(Object.keys(pending.damageAllocations).length === 0
      ? {}
      : { damageAllocations: pending.damageAllocations }),
  });
}

function onBeginActivateAbility(trace: Trace, action: Extract<Action, { type: 'activateAbility' }>): Trace {
  return awaitPendingPlural(trace, {
    origin: 'activation',
    player: action.player,
    oid: action.oid,
    abilityIndex: action.abilityIndex,
    targets: action.targets,
    multiTargets: {},
    damageAllocations: {},
    finishedTargetSlots: [],
    sacrifices: action.sacrifices,
    ...(action.taps === undefined ? {} : { taps: action.taps }),
    ...(action.discards === undefined ? {} : { discards: action.discards }),
    ...(action.exiledFromGraveyard === undefined ? {} : { exiledFromGraveyard: action.exiledFromGraveyard }),
    ...(action.x === undefined ? {} : { x: action.x }),
    ...(action.lifePaid === undefined ? {} : { lifePaid: action.lifePaid }),
    ...(action.mode === undefined ? {} : { mode: action.mode }),
  });
}

function onBeginCastSpell(trace: Trace, action: Extract<Action, { type: 'beginCastSpell' }>): Trace {
  return awaitPendingPlural(trace, {
    origin: 'cast',
    player: action.player,
    oid: action.oid,
    targets: action.targets,
    ...(action.adventure === true ? { adventure: true } : {}),
    ...(action.modalBack === true ? { modalBack: true } : {}),
    ...(action.splitFace === undefined ? {} : { splitFace: action.splitFace }),
    multiTargets: {},
    damageAllocations: {},
    finishedTargetSlots: [],
    ...(action.x === undefined ? {} : { x: action.x }),
    ...(action.lifePaid === undefined ? {} : { lifePaid: action.lifePaid }),
    ...(action.mode === undefined ? {} : { mode: action.mode }),
    ...(action.castingCost === undefined ? {} : { castingCost: action.castingCost }),
    ...(action.sacrifices === undefined ? {} : { sacrifices: action.sacrifices }),
    ...(action.discards === undefined ? {} : { discards: action.discards }),
    ...(action.kicked === undefined ? {} : { kicked: action.kicked }),
    ...(action.replicate === undefined ? {} : { replicate: action.replicate }),
    ...(action.buyback === undefined ? {} : { buyback: action.buyback }),
    ...(action.lifePaid === undefined ? {} : { lifePaid: action.lifePaid }),
  });
}

function beginTriggerPluralChoice(
  trace: Trace,
  action: Extract<Action, { type: 'chooseTriggerTargets' }>,
): Trace {
  const entry = trace.state.stack.find((candidate) => candidate.oid === action.oid);
  return awaitPendingPlural(trace, {
    origin: 'trigger',
    player: action.player,
    oid: action.oid,
    targets: action.targets,
    multiTargets: {},
    damageAllocations: {},
    finishedTargetSlots: [],
    ...(entry?.x === null || entry?.x === undefined ? {} : { x: entry.x }),
  });
}

function targetSlotFinishes(
  state: GameState,
  effect: Effect,
  controller: PlayerId,
  members: readonly Target[],
  target: Target | null,
  x?: number | null,
): boolean {
  if (target === null) return true;
  if (effect.kind === 'moveCounter' && effect.destination === 'otherTargetSameController') {
    return members.length >= 2;
  }
  if (!hasTarget(effect) || !isMultipleTargetSpec(effect.target)) return false;
  const fixed = resolvedTargetCount(state, effect.target, controller, x);
  return fixed !== null && members.length >= fixed;
}

function onChoosePluralTarget(trace: Trace, action: Extract<Action, { type: 'choosePluralTarget' }>): Trace {
  const pending = trace.state.pendingPluralTargets;
  if (pending === undefined) throw new IllegalActionError(action, 'no plural target choice is pending');
  const effects = pendingPluralContext(trace.state, pending).effects;
  const stage = nextPluralStage(effects, pending);
  if (stage === null || stage.kind !== 'targets') throw new IllegalActionError(action, 'wrong plural stage');
  const previous = pending.multiTargets[stage.index] ?? [];
  const members = action.target === null ? previous : [...previous, action.target];
  const finished = targetSlotFinishes(
    trace.state,
    effects[stage.index]!,
    pending.player,
    members,
    action.target,
    pending.x,
  );
  return awaitPendingPlural(trace, {
    ...pending,
    multiTargets: { ...pending.multiTargets, [stage.index]: members },
    finishedTargetSlots: finished
      ? [...pending.finishedTargetSlots, stage.index]
      : pending.finishedTargetSlots,
  });
}

function onAllocateDividedDamage(
  trace: Trace,
  action: Extract<Action, { type: 'allocateDividedDamage' }>,
): Trace {
  const pending = trace.state.pendingPluralTargets;
  if (pending === undefined) throw new IllegalActionError(action, 'no damage allocation is pending');
  const stage = nextPluralStage(pendingPluralContext(trace.state, pending).effects, pending);
  if (stage === null || stage.kind !== 'allocation')
    throw new IllegalActionError(action, 'wrong plural stage');
  const allocations = [...(pending.damageAllocations[stage.index] ?? []), action.amount];
  return awaitPendingPlural(trace, {
    ...pending,
    damageAllocations: { ...pending.damageAllocations, [stage.index]: allocations },
  });
}

function onCastSpell(trace: Trace, action: Extract<Action, { type: 'castSpell' }>): Trace {
  const physical = getObject(trace.state, action.oid);
  const candidatePending =
    action.castingCost === 'withoutMana' ||
    action.castingCost === 'miracle' ||
    trace.state.pendingFreeCast?.paid === true
      ? trace.state.pendingFreeCast
      : undefined;
  const freeCandidate =
    candidatePending?.player === action.player
      ? pendingFreeCastCandidate(trace.state, candidatePending, action.oid)
      : null;
  const pending = freeCandidate === null ? undefined : candidatePending;
  const original = freeCandidate?.card ?? physical.card;
  const face = castFaceOf(original, actionCastFace(action));
  const card = face ?? original;
  if (!isCastable(card)) throw new IllegalActionError(action, 'lands are played, not cast');
  const castingCost = action.castingCost ?? 'mana';
  const hasDash = card.keywordAbilities?.some((ability) => ability.kind === 'dash') === true;
  if (castingCost === 'alternative' && card.alternativeCost === undefined && !hasDash) {
    throw new IllegalActionError(action, 'this spell has no alternative casting cost');
  }
  if (
    castingCost === 'overload' &&
    ((card.kind !== 'instant' && card.kind !== 'sorcery') || card.overload === undefined)
  ) {
    throw new IllegalActionError(action, 'this spell has no overload casting cost');
  }
  if (
    (castingCost === 'flashback' || castingCost === 'grantedFlashback') &&
    effectiveFlashbackCost(trace.state, action.oid, card, castingCost) === undefined
  ) {
    throw new IllegalActionError(action, 'this spell has no flashback cost');
  }
  if (
    action.replicate !== undefined &&
    (action.replicate < 1 ||
      !Number.isInteger(action.replicate) ||
      replicateUnitCost(trace.state, action.player, card, action.x) === undefined)
  ) {
    throw new IllegalActionError(action, 'this spell has no replicate cost');
  }
  if (
    castingCost === 'retrace' &&
    !(
      ((card.kind === 'instant' || card.kind === 'sorcery') && card.retrace === true) ||
      (staticPlayerRuleApplies(trace.state, action.player, 'merfolkAndDruidGraveyardCardsHaveRetrace') &&
        (card.subtypes.includes('Merfolk') ||
          card.subtypes.includes('Druid') ||
          card.keywordAbilities?.some((k) => k.kind === 'changeling') === true))
    )
  ) {
    throw new IllegalActionError(action, 'this spell has no retrace ability');
  }
  if (
    castingCost === 'jumpStart' &&
    ((card.kind !== 'instant' && card.kind !== 'sorcery') || card.jumpStart !== true)
  ) {
    throw new IllegalActionError(action, 'this spell has no jump-start ability');
  }
  if (castingCost === 'escape' && card.escape === undefined) {
    throw new IllegalActionError(action, 'this spell has no escape cost');
  }
  if (action.buyback === true && card.buyback === undefined) {
    throw new IllegalActionError(action, 'this spell has no buyback cost');
  }
  if (
    castingCost === 'miracle' &&
    ((card.kind !== 'instant' && card.kind !== 'sorcery') || card.miracle === undefined)
  ) {
    throw new IllegalActionError(action, 'this spell has no miracle cost');
  }
  // CR 601.2b then CR 601.2f: X is fixed into the cost before any reduction is
  // applied to the total, so the selected-price seam either does both in that
  // order or replaces the whole mana component with zero for CR 118.9.
  const targetCount = countTargetInstances(action.targets, action.multiTargets);
  const optionalSacReduction =
    (castingCost !== 'alternative' &&
    card.additionalCost !== undefined &&
    'optionalSacrificeAnyNumberForManaReduction' in card.additionalCost
      ? (action.sacrifices?.length ?? 0) *
        card.additionalCost.optionalSacrificeAnyNumberForManaReduction.reductionPerSacrificed
      : 0) +
    (castingCost !== 'alternative' &&
    card.additionalCost !== undefined &&
    'optionalExileFromGraveyardForManaReduction' in card.additionalCost
      ? (action.exiledFromGraveyard?.length ?? 0) *
        card.additionalCost.optionalExileFromGraveyardForManaReduction.reductionPerExiled
      : 0);
  let cost = selectedCastingManaCost(
    trace.state,
    action.player,
    card,
    action.x,
    castingCost,
    targetCount,
    action.oid,
    action.kicked ?? 0,
    action.lifePaid ?? [],
    action.replicate ?? 0,
    action.targets,
    (action.reveals?.length ?? 0) > 0,
    action.buyback === true,
    (card.kind === 'instant' || card.kind === 'sorcery') &&
      card.entwine !== undefined &&
      card.modes !== undefined &&
      action.mode === card.modes.length,
    optionalSacReduction,
    action.mode,
    action.kickerBranch,
  );
  const spliceOids = action.spliceOids ?? [];
  const splicedEffects: Effect[] = [];
  if (spliceOids.length > 0) {
    for (const sOid of spliceOids) {
      const sCard = getObject(trace.state, sOid).card;
      if ((sCard.kind === 'instant' || sCard.kind === 'sorcery') && sCard.splice !== undefined) {
        cost = {
          ...cost,
          generic: cost.generic + sCard.splice.cost.generic,
          W: cost.W + sCard.splice.cost.W,
          U: cost.U + sCard.splice.cost.U,
          B: cost.B + sCard.splice.cost.B,
          R: cost.R + sCard.splice.cost.R,
          G: cost.G + sCard.splice.cost.G,
        };
        splicedEffects.push(...sCard.effects);
      }
    }
  }
  const canonical = canonicalCastAction(action);
  const convoke = canonical.convoke ?? [];
  const tappedForConvoke = convoke.map(({ oid }) => oid);
  const afterConvoke =
    convoke.length === 0 ? cost : costAfterConvoke(trace.state, action.player, cost, convoke);
  if (afterConvoke === null) throw new IllegalActionError(action, 'invalid Convoke payment');
  const delve = canonical.delve ?? [];
  const afterDelve =
    delve.length === 0
      ? afterConvoke
      : costAfterDelve(trace.state, action.player, action.oid, afterConvoke, delve);
  if (afterDelve === null) throw new IllegalActionError(action, 'invalid Delve payment');
  const improvise = canonical.improvise ?? [];
  const remaining =
    improvise.length === 0
      ? afterDelve
      : costAfterImprovise(trace.state, action.player, afterDelve, improvise);
  if (remaining === null) throw new IllegalActionError(action, 'invalid Improvise payment');
  const tappedForAssist = [...tappedForConvoke, ...improvise];
  const castingCard = castingCost === 'bestow' ? (bestowAuraOf(card) ?? card) : card;
  const isKicked = (canonical.kicked ?? 0) > 0;
  const plan = planPayment(
    trace.state,
    action.player,
    remaining,
    action.oid,
    tappedForAssist,
    castingCard,
    isKicked,
  );
  if (plan === null) throw new IllegalActionError(action, 'cannot pay the mana cost');
  const hasteManaBefore = playerOf(trace.state, action.player).pool.hasteC ?? 0;
  const uncounterableBefore = (playerOf(trace.state, action.player).pool.restrictedMana ?? [])
    .filter((entry) => entry.cannotBeCountered === true)
    .reduce((sum, entry) => sum + entry.amount, 0);
  const isFlashbackFromGraveyard =
    getObject(trace.state, action.oid).zone === 'graveyard' &&
    (castingCost === 'flashback' || castingCost === 'grantedFlashback');
  // Gisa and Geralf: consume one unused once-per-turn graveyard subtype cast source when casting a matching creature from graveyard without flashback/escape/turn-wide grant.
  let castTrace = trace;
  if (
    getObject(trace.state, action.oid).zone === 'graveyard' &&
    castingCost === 'mana' &&
    castingCard.kind === 'creature' &&
    trace.state.turn.active === action.player &&
    castingCard.castFromGraveyard === undefined &&
    !(trace.state.turn.castSubtypeFromGraveyardThisTurn ?? []).some(
      (entry) =>
        entry.player === action.player &&
        (castingCard.subtypes.includes(entry.subtype) ||
          castingCard.keywordAbilities?.some((k) => k.kind === 'changeling') === true),
    )
  ) {
    const used = trace.state.turn.usedGraveyardSubtypeCastSources ?? [];
    const matchingInstance = staticPlayerRuleInstances(
      trace.state,
      action.player,
      'castOneCreatureOfSubtypeFromGraveyardEachTurn',
    ).find((instance) => {
      const sourceObj = lookupObject(trace.state.objects, instance.sourceOid);
      if (sourceObj === undefined) return false;
      const key = `${instance.sourceOid}:${String(sourceObj.incarnation ?? 0)}`;
      if (used.includes(key)) return false;
      const ability = abilitiesOf(trace.state, instance.sourceOid)[instance.abilityIndex];
      if (ability?.kind !== 'staticPlayerRule' || ability.subtype === undefined) return false;
      return (
        castingCard.subtypes.includes(ability.subtype) ||
        castingCard.keywordAbilities?.some((k) => k.kind === 'changeling') === true
      );
    });
    if (matchingInstance !== undefined) {
      const srcObj = lookupObject(trace.state.objects, matchingInstance.sourceOid);
      const key = `${matchingInstance.sourceOid}:${String(srcObj?.incarnation ?? 0)}`;
      castTrace = withState(trace, {
        ...trace.state,
        turn: {
          ...trace.state.turn,
          usedGraveyardSubtypeCastSources: [...used, key],
        },
      });
    }
  }
  // Exploration Broodship 8+: consume one once-per-turn graveyard permanent cast when casting from graveyard.
  if (
    getObject(castTrace.state, action.oid).zone === 'graveyard' &&
    castingCost === 'mana' &&
    isPermanentCard(castingCard) &&
    castTrace.state.turn.active === action.player &&
    castingCard.castFromGraveyard === undefined
  ) {
    const usedBroodship = castTrace.state.turn.broodshipGraveyardCastUsedSourceOids ?? [];
    const broodshipInstance = staticPlayerRuleInstances(
      castTrace.state,
      action.player,
      'explorationBroodshipStationEightTier',
    ).find((instance) => {
      const srcObj = lookupObject(castTrace.state.objects, instance.sourceOid);
      if (srcObj === undefined || counterCount(srcObj.counters, 'charge') < 8) return false;
      const key = `${instance.sourceOid}:${String(srcObj.incarnation ?? 0)}`;
      return !usedBroodship.includes(key);
    });
    if (broodshipInstance !== undefined) {
      const srcObj = lookupObject(castTrace.state.objects, broodshipInstance.sourceOid);
      const key = `${broodshipInstance.sourceOid}:${String(srcObj?.incarnation ?? 0)}`;
      castTrace = withState(castTrace, {
        ...castTrace.state,
        turn: {
          ...castTrace.state.turn,
          broodshipGraveyardCastUsedSourceOids: [...usedBroodship, key],
        },
      });
    }
  }
  // Serpent's Soul-Jar: consume one turn-scoped linked-exile cast permission when casting a matching card from exile.
  if (
    getObject(castTrace.state, action.oid).zone === 'exile' &&
    getObject(castTrace.state, action.oid).linkedExileId !== undefined
  ) {
    const exiledObj = getObject(castTrace.state, action.oid);
    const perms = castTrace.state.turn.linkedExileCastPermissions ?? [];
    const idx = perms.findIndex((perm) => {
      if (perm.player !== action.player || perm.remainingCasts <= 0) return false;
      if (!printedCardTypes(castingCard).includes(perm.cardType)) return false;
      const src = lookupObject(castTrace.state.objects, perm.sourceOid);
      const refs =
        src?.zone === 'battlefield' && (src.incarnation ?? 0) === perm.sourceIncarnation
          ? src.linkedExile
          : src?.lastKnownLinkedExile;
      return (refs ?? []).some(
        (reference) => reference.oid === action.oid && reference.linkId === exiledObj.linkedExileId,
      );
    });
    if (idx >= 0) {
      const nextPerms = perms.map((perm, i) =>
        i === idx ? { ...perm, remainingCasts: perm.remainingCasts - 1 } : perm,
      );
      castTrace = withState(castTrace, {
        ...castTrace.state,
        turn: { ...castTrace.state.turn, linkedExileCastPermissions: nextPerms },
      });
    }
  }
  // Darksteel Monolith: consume one once-each-turn {0} colorless-from-hand permission when casting without mana from hand.
  if (
    action.castingCost === 'withoutMana' &&
    getObject(castTrace.state, action.oid).zone === 'hand' &&
    (('devoid' in castingCard && castingCard.devoid === true) || castingCard.colors.length === 0) &&
    !freeCastFromHandPermissionApplies(castTrace.state, action.player)
  ) {
    const used = castTrace.state.turn.freeColorlessSpellUsedSourceOids ?? [];
    const monolithOid = castTrace.state.battlefield.find(
      (oid) =>
        controllerOf(castTrace.state, oid) === action.player &&
        !used.includes(oid) &&
        abilitiesOf(castTrace.state, oid).some(
          (ab) =>
            ab.kind === 'staticPlayerRule' && ab.rule === 'onceEachTurnMayPayZeroForColorlessSpellFromHand',
        ),
    );
    if (monolithOid !== undefined) {
      castTrace = withState(castTrace, {
        ...castTrace.state,
        turn: {
          ...castTrace.state.turn,
          freeColorlessSpellUsedSourceOids: [...used, monolithOid],
        },
      });
    }
  }
  const {
    trace: manaSpent,
    spentColors,
    spentColorless,
  } = executePaymentWithSpentColors(
    castTrace,
    action.player,
    remaining,
    plan,
    castingCard,
    isFlashbackFromGraveyard,
    isKicked,
  );
  const uncounterableAfter = (playerOf(manaSpent.state, action.player).pool.restrictedMana ?? [])
    .filter((entry) => entry.cannotBeCountered === true)
    .reduce((sum, entry) => sum + entry.amount, 0);
  const cannotBeCounteredByMana = uncounterableAfter < uncounterableBefore;
  const hasteManaSpent =
    castingCard.kind === 'creature' &&
    (playerOf(manaSpent.state, action.player).pool.hasteC ?? 0) < hasteManaBefore;
  const spellManaSpent = manaValue(remaining);
  const noManaSpent = spellManaSpent === 0;
  const prevSpent = manaSpent.state.turn.manaSpentOnSpellsThisTurn ?? ([0, 0] as const);
  const nextSpent: readonly [number, number] =
    action.player === 0
      ? [prevSpent[0] + spellManaSpent, prevSpent[1]]
      : [prevSpent[0], prevSpent[1] + spellManaSpent];
  const delvedInstantSorceryCount = delve.filter((delveOid) => {
    const delveCard = tryObject(trace.state, delveOid)?.card;
    return delveCard !== undefined && (delveCard.kind === 'instant' || delveCard.kind === 'sorcery');
  }).length;
  const castAsSorcery =
    trace.state.turn.active === action.player &&
    (trace.state.turn.step === 'precombatMain' || trace.state.turn.step === 'postcombatMain') &&
    trace.state.stack.length === 0;
  const necroCleanup =
    card.kind === 'enchantment' && card.flashUnlessCleanupSacrifice === true && !castAsSorcery;
  const manaPaid = withState(manaSpent, {
    ...manaSpent.state,
    turn:
      spellManaSpent > 0
        ? { ...manaSpent.state.turn, manaSpentOnSpellsThisTurn: nextSpent }
        : manaSpent.state.turn,
    objects: withObjects(manaSpent.state.objects, {
      [action.oid]: {
        ...getObject(manaSpent.state, action.oid),
        ...(spellManaSpent > 0 ? { spellManaSpent } : {}),
        ...(spentColorless > 0 ? { colorlessManaSpent: spentColorless } : {}),
        ...(hasteManaSpent ? { hastedBySpentMana: true as const } : {}),
        ...(noManaSpent ? { noManaSpentToCast: true as const } : {}),
        ...(tappedForConvoke.length > 0 ? { convokedByOids: tappedForConvoke } : {}),
        ...(delvedInstantSorceryCount > 0 ? { delvedInstantSorceryCount } : {}),
        ...(necroCleanup ? { sacrificeAtNextCleanup: true as const } : {}),
      },
    }),
  });
  const convoked = delve.reduce(
    (current, oid) => moveObject(current, oid, 'exile'),
    [...tappedForConvoke, ...(action.tappedPermanents ?? [])].reduce(tapObject, manaPaid),
  );
  const paidTapCount =
    action.tappedPermanents !== undefined && action.tappedPermanents.length > 0
      ? action.tappedPermanents.length
      : undefined;
  const lifeForAlternative =
    castingCost === 'alternative' &&
    card.alternativeCost !== undefined &&
    card.alternativeCost.kind !== 'conditionalMana' &&
    card.alternativeCost.kind !== 'manaAndTapMatching' &&
    card.alternativeCost.kind !== 'returnPermanentToHand' &&
    card.alternativeCost.payLife !== undefined
      ? loseLife(convoked, action.player, card.alternativeCost.payLife)
      : convoked;
  const lifeForPayX =
    castingCost !== 'alternative' &&
    card.additionalCost !== undefined &&
    'payXLife' in card.additionalCost &&
    action.x !== undefined &&
    action.x > 0
      ? loseLife(lifeForAlternative, action.player, action.x)
      : lifeForAlternative;
  const lifeForFlashback =
    castingCost === 'flashback' &&
    (card.kind === 'instant' || card.kind === 'sorcery') &&
    card.flashbackCost?.payLife !== undefined
      ? loseLife(lifeForPayX, action.player, card.flashbackCost.payLife)
      : lifeForPayX;
  const lifeForBuyback =
    action.buyback === true && card.buyback?.payLife !== undefined
      ? loseLife(lifeForFlashback, action.player, card.buyback.payLife)
      : lifeForFlashback;
  const paid =
    (action.lifePaid ?? []).length === 0
      ? lifeForBuyback
      : loseLife(lifeForBuyback, action.player, 2 * (action.lifePaid ?? []).length);
  const discards = canonical.discards ?? [];
  const discarded = discards.length === 0 ? paid : discardFromHand(paid, action.player, discards, null);
  const lifeForDiscardOrPay =
    castingCost !== 'alternative' &&
    card.additionalCost !== undefined &&
    'discardOrPayLife' in card.additionalCost &&
    discards.length === 0
      ? loseLife(discarded, action.player, card.additionalCost.discardOrPayLife.life)
      : discarded;
  const exiles = canonical.exiles ?? [];
  const exiledFromHand = exiles.reduce(
    (current, oid) => moveObject(current, oid, 'exile'),
    lifeForDiscardOrPay,
  );
  const exiledFromGraveyard = canonical.exiledFromGraveyard ?? [];
  const onlyExiledFromGraveyard = exiledFromGraveyard.length === 1 ? exiledFromGraveyard[0] : undefined;
  const exiledCardObj =
    onlyExiledFromGraveyard === undefined
      ? undefined
      : lookupObject(exiledFromHand.state.objects, onlyExiledFromGraveyard);
  const paidExilePower = exiledCardObj?.card.kind === 'creature' ? exiledCardObj.card.power : undefined;
  const exiledCostsRaw = [...exiledFromGraveyard]
    .sort()
    .reduce((current, oid) => moveObject(current, oid, 'exile'), exiledFromHand);
  let exiledCosts = exiledCostsRaw;
  const spellLinkedExile: LinkedExileReference[] = [];
  if (
    castingCost !== 'alternative' &&
    card.additionalCost !== undefined &&
    'optionalExileFromGraveyardForManaReduction' in card.additionalCost &&
    exiledFromGraveyard.length > 0
  ) {
    let linkId = exiledCosts.state.nextLinkedExileId ?? 0;
    let objs = exiledCosts.state.objects;
    for (const gyOid of [...exiledFromGraveyard].sort()) {
      const exiledObj = lookupObject(objs, gyOid);
      if (exiledObj?.zone !== 'exile') continue;
      objs = withObjects(objs, { [gyOid]: { ...exiledObj, linkedExileId: linkId } });
      spellLinkedExile.push({ oid: gyOid, linkId });
      linkId += 1;
    }
    exiledCosts = withState(exiledCosts, {
      ...exiledCosts.state,
      nextLinkedExileId: linkId,
      objects: objs,
    });
  }
  const reveals = canonical.reveals ?? [];
  const onlyReveal = reveals.length === 1 ? reveals[0] : undefined;
  const paidRevealManaValue =
    onlyReveal === undefined ? undefined : cardManaValue(getObject(exiledCosts.state, onlyReveal).card);
  const revealedFromHand =
    reveals.length === 0
      ? exiledCosts
      : emit(exiledCosts, { type: 'handRevealed', player: action.player, oids: reveals });
  const sacrifices = canonical.sacrifices ?? [];
  const onlySacrifice = sacrifices.length === 1 ? sacrifices[0] : undefined;
  const paidSacrificePower =
    onlySacrifice === undefined ? undefined : powerOf(revealedFromHand.state, onlySacrifice);
  const paidSacrificeToughness =
    onlySacrifice === undefined ? undefined : toughnessOf(revealedFromHand.state, onlySacrifice);
  let sacrificed = departTogether(revealedFromHand, (start) =>
    sacrifices.reduce((current, oid) => sacrificePermanent(current, oid, action.player), start),
  );
  if (spliceOids.length > 0) {
    sacrificed = emit(sacrificed, { type: 'handRevealed', player: action.player, oids: spliceOids });
  }
  if (card.additionalCost !== undefined && 'returnPermanentToHand' in card.additionalCost) {
    const filter = card.additionalCost.returnPermanentToHand.filter;
    const bounceOid = sacrificed.state.battlefield.find((permOid) => {
      if (controllerOf(sacrificed.state, permOid) !== action.player) return false;
      const types = filter.cardTypes;
      return types === undefined || types.some((t) => hasCardType(sacrificed.state, permOid, t));
    });
    if (bounceOid !== undefined) {
      sacrificed = moveObject(sacrificed, bounceOid, 'hand');
    }
  }
  if (castingCost === 'alternative' && card.alternativeCost?.kind === 'returnPermanentToHand') {
    const altFilter = card.alternativeCost.filter;
    const chosen =
      action.returnPermanents !== undefined && action.returnPermanents.length > 0
        ? action.returnPermanents
        : sacrificed.state.battlefield
            .filter(
              (permOid) =>
                controllerOf(sacrificed.state, permOid) === action.player &&
                satisfiesTargetFilter(sacrificed.state, permOid, altFilter),
            )
            .slice(0, card.alternativeCost.count);
    for (const bounceOid of chosen) {
      sacrificed = moveObject(sacrificed, bounceOid, 'hand');
    }
  }
  sacrificed = withState(sacrificed, {
    ...sacrificed.state,
    turn: {
      ...sacrificed.state.turn,
      spellNamesCastThisTurn: [...(sacrificed.state.turn.spellNamesCastThisTurn ?? []), card.name],
    },
  });
  const sacrificedObject =
    onlySacrifice === undefined ? undefined : lookupObject(sacrificed.state.objects, onlySacrifice);
  const paidSacrificeGraveyardCard =
    sacrificedObject !== undefined && !sacrificedObject.token && sacrificedObject.zone === 'graveyard'
      ? { oid: sacrificedObject.oid, incarnation: sacrificedObject.incarnation ?? 0 }
      : undefined;
  const faced =
    pending?.card === undefined
      ? sacrificed
      : withState(sacrificed, {
          ...sacrificed.state,
          objects: withObjects(sacrificed.state.objects, {
            [action.oid]: { ...getObject(sacrificed.state, action.oid), faceCard: pending.card },
          }),
        });
  let cast =
    freeCandidate?.copy === null || freeCandidate === null
      ? pushSpell(
          faced,
          action.player,
          action.oid,
          action.targets,
          action.mode ?? null,
          action.x ?? null,
          action.multiTargets,
          action.damageAllocations,
          paidSacrificePower,
          paidSacrificeToughness,
          action.castingCost,
          face ?? undefined,
          action.kicked,
          paidRevealManaValue,
          paidSacrificeGraveyardCard,
          spentColors,
          action.replicate,
          paidTapCount,
          cannotBeCounteredByMana ? true : undefined,
          paidExilePower,
          action.buyback,
          splicedEffects.length > 0 ? splicedEffects : undefined,
          action.kickerBranch,
          spellLinkedExile.length > 0 ? spellLinkedExile : undefined,
        )
      : pushCopiedCardSpell(
          faced,
          action.player,
          action.oid,
          face !== null && isSpellCard(face) ? face : freeCandidate.copy.card,
          action.targets,
          action.mode ?? null,
          action.x ?? null,
          action.multiTargets,
          action.damageAllocations,
          paidSacrificePower,
          paidSacrificeToughness,
          action.castingCost,
          paidRevealManaValue,
          paidSacrificeGraveyardCard,
        );
  if (
    card.kind === 'creature' &&
    !card.manaCost.hasX &&
    action.x !== undefined &&
    action.x > 0 &&
    staticPlayerRuleApplies(trace.state, action.player, 'creatureSpellsMayPayExtraManaForCounters')
  ) {
    const obj = getObject(cast.state, action.oid);
    cast = withState(cast, {
      ...cast.state,
      objects: withObjects(cast.state.objects, {
        [action.oid]: {
          ...obj,
          entersWithExtraPlusOnePlusOne: (obj.entersWithExtraPlusOnePlusOne ?? 0) + action.x,
        },
      }),
    });
  }
  if (cast.state.spellTargetStealEmblems?.includes(action.player) === true) {
    const targetedPermOids = new Set<ObjectId>();
    for (const t of action.targets) {
      if (t?.kind === 'permanent') targetedPermOids.add(t.oid);
    }
    for (const group of Object.values(action.multiTargets ?? {})) {
      for (const t of group) {
        if (t?.kind === 'permanent') targetedPermOids.add(t.oid);
      }
    }
    for (const permOid of targetedPermOids) {
      const obj = lookupObject(cast.state.objects, permOid);
      if (obj?.zone !== 'battlefield') continue;
      const id = continuousEffectId(cast.state.nextId);
      cast = withState(cast, {
        ...cast.state,
        nextId: cast.state.nextId + 1,
        continuous: [
          ...cast.state.continuous,
          {
            id,
            kind: 'control',
            layer: '2',
            affects: objectFilter({ oids: [permOid] }),
            controller: action.player,
            duration: 'whileSubjectRemains',
            timestamp: cast.state.nextId,
            sourceOid: action.oid,
            enabledWhile: null,
          },
        ],
      });
    }
  }
  if (card.additionalCost !== undefined && 'optionalRevealFromHand' in card.additionalCost) {
    const reqSubtypes = card.additionalCost.optionalRevealFromHand.subtypes ?? [];
    const matchedSubtypes = reqSubtypes.filter(
      (sub) =>
        reveals.length > 0 ||
        cast.state.battlefield.some(
          (bfOid) => controllerOf(cast.state, bfOid) === action.player && hasSubtype(cast.state, bfOid, sub),
        ),
    );
    if (matchedSubtypes.length > 0) {
      cast = withState(cast, {
        ...cast.state,
        objects: withObjects(cast.state.objects, {
          [action.oid]: {
            ...getObject(cast.state, action.oid),
            revealedOrControlledSubtypesAsCast: matchedSubtypes,
          },
        }),
      });
    }
  }
  const commander = cast.state.commander;
  if (physical.zone === 'command' && commander?.cards[action.player] === action.oid) {
    const [first, second] = commander.casts;
    const casts = action.player === 0 ? ([first + 1, second] as const) : ([first, second + 1] as const);
    cast = withState(cast, { ...cast.state, commander: { ...commander, casts } });
  }
  if (pending?.suspend === true && card.kind === 'creature') {
    cast = withState(cast, {
      ...cast.state,
      objects: withObjects(cast.state.objects, {
        [action.oid]: { ...getObject(cast.state, action.oid), suspendHasteFor: action.player },
      }),
    });
  }
  const copyMana = trace.state.players[action.player].pool.copySpellMana;
  if (copyMana !== undefined && copyMana.length > 0 && (card.kind === 'instant' || card.kind === 'sorcery')) {
    const matching = copyMana.filter(
      (entry) => card.colors.includes(entry.spellColor) && entry.cardTypes.includes(card.kind),
    );
    const remaining = copyMana.filter(
      (entry) => !(card.colors.includes(entry.spellColor) && entry.cardTypes.includes(card.kind)),
    );
    if (matching.length > 0) {
      cast = withState(
        cast,
        updatePlayer(cast.state, action.player, (seat) => {
          const { copySpellMana: _old, ...restPool } = seat.pool;
          return {
            ...seat,
            pool: remaining.length === 0 ? restPool : { ...restPool, copySpellMana: remaining },
          };
        }),
      );
      const castEntry = cast.state.stack.find((e) => e.oid === action.oid);
      if (castEntry !== undefined) {
        for (let i = 0; i < matching.length; i += 1) {
          cast = copySpellOnStack(cast, castEntry.oid, { controller: action.player });
        }
      }
    }
  }
  const scryMana = trace.state.players[action.player].pool.commanderTypeScryMana;
  if (scryMana !== undefined && scryMana.length > 0) {
    const beforePool = trace.state.players[action.player].pool;
    const afterPool = cast.state.players[action.player].pool;
    const remainingBudget: Record<string, number> = {
      W: Math.max(0, beforePool.W - afterPool.W),
      U: Math.max(0, beforePool.U - afterPool.U),
      B: Math.max(0, beforePool.B - afterPool.B),
      R: Math.max(0, beforePool.R - afterPool.R),
      G: Math.max(0, beforePool.G - afterPool.G),
      C: Math.max(0, beforePool.C - afterPool.C),
    };
    const spentEntries: (typeof scryMana)[number][] = [];
    const keptEntries: (typeof scryMana)[number][] = [];
    for (const entry of scryMana) {
      const budget = remainingBudget[entry.color] ?? 0;
      if (budget > 0) {
        remainingBudget[entry.color] = budget - 1;
        spentEntries.push(entry);
      } else {
        keptEntries.push(entry);
      }
    }
    if (spentEntries.length > 0) {
      cast = withState(
        cast,
        updatePlayer(cast.state, action.player, (seat) => {
          const { commanderTypeScryMana: _old, ...restPool } = seat.pool;
          return {
            ...seat,
            pool: keptEntries.length === 0 ? restPool : { ...restPool, commanderTypeScryMana: keptEntries },
          };
        }),
      );
      if (card.kind === 'creature' && cast.state.commander !== undefined) {
        const commanderObj = lookupObject(cast.state.objects, cast.state.commander.cards[action.player]);
        if (commanderObj !== undefined) {
          const commanderTypes = printedCardSubtypes(commanderObj.card, true);
          const spellTypes = printedCardSubtypes(card, true);
          if (spellTypes.some((subtype) => commanderTypes.includes(subtype))) {
            for (const entry of spentEntries) {
              cast = pushCommanderTypeScryTrigger(cast, action.player, entry.sourceOid, entry.count);
            }
          }
        }
      }
    }
  }
  if (card.kind === 'creature') {
    const delayed = cast.state.turn.delayedNextCreatureCastSearch ?? [];
    const matchCount = delayed.filter((p) => p === action.player).length;
    if (matchCount > 0) {
      const remaining = delayed.filter((p) => p !== action.player);
      cast = withState(cast, {
        ...cast.state,
        turn: { ...cast.state.turn, delayedNextCreatureCastSearch: remaining },
      });
      const baseMv = cardManaValue(card);
      const castMv =
        'manaCost' in card && card.manaCost.hasX
          ? baseMv + Math.max(0, action.x ?? 0) * Math.max(1, card.manaCost.xSymbols ?? 1)
          : baseMv;
      for (let i = 0; i < matchCount; i += 1) {
        cast = pushVivienSearchTrigger(cast, action.player, action.oid, castMv);
      }
    }
  }
  return pending === undefined
    ? retainPriority(cast, action.player)
    : finishResolution(finishFreeCast(cast, action.oid));
}

/**
 * Pays for an activation and puts it on the stack (CR 602.2a).
 *
 * `onCastSpell` with the ability's cost in place of the card's, plus the two
 * halves of it a card's mana cost has no room for. The mana is paid before the
 * source is tapped. A land may be both a mana source and the source of this
 * ability, so a tap-self cost excludes it from the auto-payment plan.
 *
 * ## Why the sacrifice is paid last
 *
 * CR 601.2h pays the whole cost as one act, so the rules put no order on the
 * four. The reducer must, and only one order is sound: `moveObject` resets a
 * permanent's battlefield status on the way out (CR 400.7), so sacrificing
 * first and tapping second would turn a card in the graveyard sideways and
 * report a `permanentTapped` for it. The source therefore leaves last, after
 * every part of the cost that needs it to still be a permanent.
 *
 * The sacrifice emits `permanentSacrificed` and then its zone change, inside
 * this reduction and ahead of `abilityActivated`, so a replay can see the whole
 * cost paid before the ability existed. CR 701.17b says a sacrificed permanent
 * is not destroyed, and emitting `permanentDestroyed` for it would tell every
 * death-watching trigger the opposite of what happened — which is why the
 * announcement is its own event rather than a reuse of that one. It used to
 * emit nothing at all, on the argument that a sacrifice is a zone change and
 * nothing more; that argument was true of the rules and false of the log, and
 * `selfDiesNotSacrificed` is the trigger it left unwriteable (`triggers.ts`).
 *
 * A token pays it into the same graveyard a card does. It stops existing there
 * a moment later, when state-based actions next run (CR 111.7 and CR 704.5d,
 * `sba.ts`), which is late enough that a `selfDies` trigger printed on the
 * token has already been derived from the zone change. the flagship set's
 * parts are tokens, so that is the common case, not the exotic one.
 *
 * Either way the ability resolves: `pushAbility` records the same `sourceOid`
 * it would have recorded anyway and `resolveAbility` reads the printed text off
 * the object record rather than off a zone, so the ability resolves with its
 * source already gone exactly as CR 608.2 requires.
 *
 * The throws are unreachable through `reduce`, which validates first; they are
 * the guard for a caller that applies an action directly, and each fires before
 * anything has been emitted rather than leaving a half-paid state.
 *
 * ## The announced X is resolved into the cost before anything is paid
 *
 * CR 602.2b runs an activation through CR 601.2, so the `{X}` is announced (CR
 * 601.2b) at the top of the process and the mana is paid last (CR 601.2h) —
 * which means by the time this function charges anything, X is a known number
 * and `{X}{G}{G}` is `{6}{G}{G}`. `resolveX` is the function that does that
 * conversion for a cast spell, and it is the same one here rather than a second
 * spelling, so a payment planner that never learned about X keeps not needing
 * to. It is a no-op for a cost with no `{X}`, which is nearly every ability, so
 * there is no branch: an unannounced activation resolves against zero and comes
 * out with the cost it went in with.
 *
 * `effectiveManaCost` is deliberately *not* used, unlike `onCastSpell` one
 * function up. Cost modifiers in this kernel reduce what a *spell* costs to
 * cast, and an activated ability is not a spell (CR 602.2a puts it on the stack
 * as an ability); applying them here would make an ability cheaper than what
 * `validateActivation` and `activationOptions` priced it at, and the enumerated
 * X values would stop matching what the reducer charges.
 */
function onActivateAbility(trace: Trace, action: Extract<Action, { type: 'activateAbility' }>): Trace {
  const ability = currentActivatedAbilityAt(trace.state, action.oid, action.abilityIndex);
  if (ability === undefined) throw new IllegalActionError(action, 'that ability is not an activated one');
  const effects = effectsForActivatedAbility(ability, action.mode ?? null);
  if (shouldStagePluralTargets(effects, action.multiTargets, action.damageAllocations)) {
    return onBeginActivateAbility(trace, action);
  }
  const sourceBattlefieldIncarnation = getObject(trace.state, action.oid).incarnation ?? 0;
  const source = characteristicsOf(trace.state, action.oid);
  // The announced stack object retains the ability incarnation the player
  // actually activated. Layer-6 grants are not printed on the source card, so
  // retaining only copiable values would make the numeric slot disappear at
  // resolution. Trigger collection banks its live ability list for the same
  // reason.
  const sourceCard: Card = {
    ...copiableValuesOf(trace.state, action.oid),
    abilities: [
      ...(getObject(trace.state, action.oid).zone === 'graveyard'
        ? abilitiesOf(trace.state, action.oid)
        : source.abilities),
    ],
  };
  const sourceCharacteristics = {
    colors: [...source.colors],
    subtypes: [...source.subtypes],
    keywords: [...source.keywords],
  };
  const chosenX = action.x ?? null;
  let resolvedMana = effectiveActivationManaCost(
    trace.state,
    action.player,
    action.oid,
    ability,
    chosenX ?? 0,
    action.multiTargets?.[0] ?? action.targets,
  );
  let paidExileCard: Card | undefined;
  if (ability.cost.exileCreatureFromGraveyardAndPayManaCost === true) {
    const exiledOid = action.exiledFromGraveyard?.[0];
    const exiledObj = exiledOid === undefined ? undefined : lookupObject(trace.state.objects, exiledOid);
    if (exiledObj === undefined || exiledObj.card.kind !== 'creature') {
      throw new IllegalActionError(action, 'missing creature card to exile from graveyard');
    }
    paidExileCard = exiledObj.card;
    resolvedMana = { ...exiledObj.card.manaCost, hasX: false };
  }
  const cost = settlePhyrexian(resolvedMana, action.lifePaid ?? []);
  if (cost === null) throw new IllegalActionError(action, 'invalid Phyrexian life payment');
  const plan = planPayment(trace.state, action.player, cost, undefined, [
    ...(ability.cost.tapSelf ? [action.oid] : []),
    ...(action.taps ?? []),
  ]);
  if (plan === null) throw new IllegalActionError(action, 'cannot pay the mana cost');
  let manaPaid = executePayment(trace, action.player, cost, plan);
  const equipAltCost = ability.attach?.equipCostAlternative;
  if (equipAltCost !== undefined) {
    if (
      equipAltCost.kind === 'discardCard' ||
      (equipAltCost.kind === 'payManaOrDiscardCard' &&
        cost.generic === 0 &&
        cost.W === 0 &&
        cost.U === 0 &&
        cost.B === 0 &&
        cost.R === 0 &&
        cost.G === 0)
    ) {
      const hand = manaPaid.state.players[action.player].hand;
      if (hand.length > 0) {
        manaPaid = discardFromHand(manaPaid, action.player, [hand[0]!], null);
      }
    } else if (equipAltCost.kind === 'removeCounter') {
      const eqObj = getObject(manaPaid.state, action.oid);
      const nextCounters = addCounters(eqObj.counters, equipAltCost.counter, -1);
      manaPaid = withState(manaPaid, {
        ...manaPaid.state,
        objects: withObjects(manaPaid.state.objects, { [action.oid]: { ...eqObj, counters: nextCounters } }),
      });
    } else if (equipAltCost.kind === 'payLife') {
      manaPaid = loseLife(manaPaid, action.player, equipAltCost.life);
    } else if (equipAltCost.kind === 'sacrificeCreature') {
      const victim = manaPaid.state.battlefield.find(
        (b) => controllerOf(manaPaid.state, b) === action.player && isCreatureObject(manaPaid.state, b),
      );
      if (victim !== undefined) manaPaid = sacrificePermanent(manaPaid, victim, action.player);
    } else if (equipAltCost.kind === 'sacrificeAnotherNonland') {
      const victim = manaPaid.state.battlefield.find(
        (b) =>
          b !== action.oid &&
          controllerOf(manaPaid.state, b) === action.player &&
          !hasCardType(manaPaid.state, b, 'land'),
      );
      if (victim !== undefined) manaPaid = sacrificePermanent(manaPaid, victim, action.player);
    } else if (
      equipAltCost.kind === 'payEnergy' ||
      (equipAltCost.kind === 'payManaOrEnergy' &&
        cost.generic === 0 &&
        cost.W === 0 &&
        cost.U === 0 &&
        cost.B === 0 &&
        cost.R === 0 &&
        cost.G === 0)
    ) {
      const currentEnergy = manaPaid.state.players[action.player].energy ?? 0;
      const nextEnergy = Math.max(0, currentEnergy - equipAltCost.energy);
      manaPaid = withState(
        manaPaid,
        updatePlayer(manaPaid.state, action.player, (seat) => ({ ...seat, energy: nextEnergy })),
      );
    }
  }
  const totalLifePaid = (ability.cost.payLife ?? 0) + 2 * (action.lifePaid ?? []).length;
  const paid = totalLifePaid === 0 ? manaPaid : loseLife(manaPaid, action.player, totalLifePaid);
  let tapped = ability.cost.tapSelf ? tapObject(paid, action.oid) : paid;
  if (ability.cost.untapSelf === true) tapped = untapObject(tapped, action.oid);
  // CR 601.2h/602.2b: the whole chosen cohort is a cost, so it is tapped now,
  // before the ability reaches the stack or either player receives priority.
  // Canonical order makes two unordered spellings of the same payment emit the
  // same replay sequence as well as sharing one action identity.
  for (const oid of [...(action.taps ?? [])].sort()) tapped = tapObject(tapped, oid);
  if (isLoyaltyAbility(ability)) {
    const object = getObject(tapped.state, action.oid);
    const counters = addCounters(object.counters, 'loyalty', loyaltyCostChange(ability.loyaltyCost, chosenX));
    const prevLoyalty = tapped.state.turn.loyaltyActivatedThisTurn ?? [];
    const state: GameState = {
      ...tapped.state,
      turn: {
        ...tapped.state.turn,
        loyaltyActivatedThisTurn: prevLoyalty.includes(action.player)
          ? prevLoyalty
          : [...prevLoyalty, action.player],
      },
      objects: withObjects(tapped.state.objects, {
        [action.oid]: {
          ...object,
          counters,
          loyaltyActivatedTurn: tapped.state.turn.number,
          loyaltyActivationsThisTurn:
            object.loyaltyActivatedTurn === tapped.state.turn.number
              ? (object.loyaltyActivationsThisTurn ?? 1) + 1
              : 1,
        },
      }),
    };
    tapped = emit(withState(tapped, state), {
      type: 'countersChanged',
      oid: action.oid,
      plusOnePlusOne: counters.plusOnePlusOne,
      minusOneMinusOne: counters.minusOneMinusOne,
      loyalty: counterCount(counters, 'loyalty'),
    });
  }
  const removedCounter = ability.cost.removeCounter;
  if (removedCounter !== undefined) {
    tapped = removeCounters(tapped, action.oid, removedCounter.counter, removedCounter.count).trace;
  }
  let removedAllCountersCount: number | undefined;
  if (ability.cost.removeAllCounters !== undefined) {
    const count = counterCount(getObject(tapped.state, action.oid).counters, ability.cost.removeAllCounters);
    removedAllCountersCount = count;
    if (count > 0) {
      tapped = removeCounters(tapped, action.oid, ability.cost.removeAllCounters, count).trace;
    }
  }
  let removedAnyCount: number | undefined;
  if (ability.cost.removeAnyNumberCounters !== undefined) {
    const available = counterCount(
      getObject(tapped.state, action.oid).counters,
      ability.cost.removeAnyNumberCounters,
    );
    if (available > 0) {
      tapped = removeCounters(tapped, action.oid, ability.cost.removeAnyNumberCounters, available).trace;
      removedAnyCount = available;
    }
  }
  const removeCtrl = ability.cost.removeCounterFromControlledCreature;
  if (removeCtrl !== undefined) {
    if (removeCtrl.fromAmong === true) {
      let remaining = removeCtrl.count;
      for (const cOid of tapped.state.battlefield) {
        if (remaining <= 0) break;
        if (removeCtrl.excludeSource === true && cOid === action.oid) continue;
        if (controllerOf(tapped.state, cOid) !== action.player || !isCreatureObject(tapped.state, cOid))
          continue;
        const avail = counterCount(getObject(tapped.state, cOid).counters, removeCtrl.counter);
        const take = Math.min(avail, remaining);
        if (take > 0) {
          tapped = removeCounters(tapped, cOid, removeCtrl.counter, take).trace;
          remaining -= take;
        }
      }
    } else {
      const bearerOid = tapped.state.battlefield.find(
        (cOid) =>
          (removeCtrl.excludeSource !== true || cOid !== action.oid) &&
          controllerOf(tapped.state, cOid) === action.player &&
          isCreatureObject(tapped.state, cOid) &&
          counterCount(getObject(tapped.state, cOid).counters, removeCtrl.counter) >= removeCtrl.count,
      );
      if (bearerOid !== undefined) {
        tapped = removeCounters(tapped, bearerOid, removeCtrl.counter, removeCtrl.count).trace;
      }
    }
  }
  const removeOneOrMore = ability.cost.removeOneOrMoreCounters;
  if (removeOneOrMore !== undefined) {
    if (removeOneOrMore.from === 'self') {
      const avail = counterCount(getObject(tapped.state, action.oid).counters, removeOneOrMore.counter);
      const countToRemove = Math.min(avail, Math.max(1, action.x ?? 1));
      if (countToRemove > 0) {
        tapped = removeCounters(tapped, action.oid, removeOneOrMore.counter, countToRemove).trace;
      }
    } else {
      let remaining = Math.max(1, action.x ?? 1);
      for (const cOid of tapped.state.battlefield) {
        if (remaining <= 0) break;
        if (controllerOf(tapped.state, cOid) !== action.player || !isCreatureObject(tapped.state, cOid))
          continue;
        const avail = counterCount(getObject(tapped.state, cOid).counters, removeOneOrMore.counter);
        const take = Math.min(avail, remaining);
        if (take > 0) {
          tapped = removeCounters(tapped, cOid, removeOneOrMore.counter, take).trace;
          remaining -= take;
        }
      }
    }
  }
  if (ability.cost.millSelf !== undefined) {
    tapped = millCards(tapped, action.player, ability.cost.millSelf);
  }
  if (ability.cost.payEnergy !== undefined) {
    tapped = spendEnergy(tapped, action.player, ability.cost.payEnergy);
  }
  if (ability.cost.exertSelf === true) {
    const object = getObject(tapped.state, action.oid);
    const incarnation = object.incarnation ?? 0;
    const turnExerted = tapped.state.turn.exertedThisTurn ?? [];
    tapped = withState(tapped, {
      ...tapped.state,
      objects: withObjects(tapped.state.objects, {
        [action.oid]: { ...object, skipsUntapOf: action.player },
      }),
      turn: {
        ...tapped.state.turn,
        exertedThisTurn: turnExerted.some(
          (entry) => entry.oid === action.oid && entry.incarnation === incarnation,
        )
          ? turnExerted
          : [...turnExerted, { oid: action.oid, incarnation }],
      },
    });
    tapped = emit(tapped, {
      type: 'creatureExerted',
      player: action.player,
      oid: action.oid,
      incarnation,
    });
  }
  if (ability.activateOnlyOnceEachTurn === true || ability.forecast !== undefined) {
    const object = getObject(tapped.state, action.oid);
    tapped = withState(tapped, {
      ...tapped.state,
      objects: withObjects(tapped.state.objects, {
        [action.oid]: {
          ...object,
          activationLimitedTurns: {
            ...object.activationLimitedTurns,
            [activationLimitKey(object, action.abilityIndex)]: tapped.state.turn.number,
          },
        },
      }),
    });
  }
  // CR 601.2h pays the discard with the rest of the costs, before anything is
  // put on the stack. It goes after the mana and the tap and before the
  // sacrifices for one reason: a discard is the only cost here that can change
  // what the *targets* would have been legal against if it were interleaved
  // differently, and paying every cost before `pushAbility` is what makes the
  // order unobservable. `discardFromHand` is the same move CR 701.8 makes when
  // an effect discards, because a discard is a discard however it was reached.
  let discarded = tapped;
  if (ability.cost.discardHand === true) {
    discarded = discardFromHand(tapped, action.player, [...playerOf(tapped.state, action.player).hand], null);
  } else if (ability.cost.discardSelf === true) {
    discarded = discardFromHand(tapped, action.player, [action.oid], null, isCyclingFamilyAbility(ability));
  } else if (ability.cost.discardRandom === true && ability.cost.discard !== undefined) {
    const chosen: ObjectId[] = [];
    const pool = [...playerOf(tapped.state, action.player).hand];
    let rng = tapped.state.rng;
    for (let i = 0; i < ability.cost.discard && pool.length > 0; i += 1) {
      const [idx, nextRng] = nextBelow(rng, pool.length);
      rng = nextRng;
      const picked = pool.splice(idx, 1)[0];
      if (picked !== undefined) chosen.push(picked);
    }
    const withRng = withState(tapped, { ...tapped.state, rng });
    discarded = chosen.length > 0 ? discardFromHand(withRng, action.player, chosen, null) : withRng;
  } else if (action.discards !== undefined && action.discards.length > 0) {
    discarded = discardFromHand(tapped, action.player, action.discards, null);
  }
  const spent =
    ability.cost.discardSelf === true && isCyclingFamilyAbility(ability)
      ? emit(discarded, {
          type: 'cardCycled',
          player: action.player,
          oid: action.oid,
          ...(action.x === undefined ? {} : { x: action.x }),
        })
      : discarded;
  const onlyPaidDiscard = action.discards?.length === 1 ? action.discards[0] : undefined;
  const paidDiscardManaValue =
    onlyPaidDiscard === undefined ? undefined : cardManaValue(getObject(tapped.state, onlyPaidDiscard).card);
  const paidDiscardSubtypes =
    onlyPaidDiscard === undefined ? undefined : getObject(tapped.state, onlyPaidDiscard).card.subtypes;
  const paidPermanents = [...action.sacrifices, ...(ability.cost.sacrificeSelf ? [action.oid] : [])];
  const onlyPaidPermanent = paidPermanents.length === 1 ? paidPermanents[0] : undefined;
  const paidSacrificePower =
    onlyPaidPermanent === undefined ? undefined : powerOf(spent.state, onlyPaidPermanent);
  const paidSacrificeToughness =
    onlyPaidPermanent === undefined ? undefined : toughnessOf(spent.state, onlyPaidPermanent);
  const paidSacrificeSubtypes =
    onlyPaidPermanent === undefined ? undefined : characteristicsOf(spent.state, onlyPaidPermanent).subtypes;
  const sourceLinkedExile = getObject(spent.state, action.oid).linkedExile;
  const sourceAttachedTo = getObject(spent.state, action.oid).attachedTo;
  // The named permanents leave before the source does, which keeps the rule
  // above whole: everything that needed the source to still be a permanent has
  // happened by the time it goes. Each is a zone change and nothing more, for
  // the same CR 701.17b reason the source's is.
  const given = departTogether(spent, (start) => {
    const eaten = action.sacrifices.reduce(
      (current, sacrificed) => sacrificePermanent(current, sacrificed, action.player),
      start,
    );
    return ability.cost.sacrificeSelf ? sacrificePermanent(eaten, action.oid, action.player) : eaten;
  });
  let exiled = ability.cost.exileSelf ? moveObject(given, action.oid, 'exile') : given;
  if (ability.cost.returnSelfToOwnerHand === true) {
    exiled = moveObject(exiled, action.oid, 'hand');
  }
  if (ability.cost.putCardFromHandOnTopOfLibrary === true) {
    const handCard = playerOf(exiled.state, action.player).hand[0];
    if (handCard !== undefined) {
      exiled = putOnLibrary(exiled, handCard, 'top');
    }
  }
  if (ability.cost.returnLandSubtypeToHand !== undefined) {
    const subtype = ability.cost.returnLandSubtypeToHand;
    const landOid = exiled.state.battlefield.find(
      (candidate) =>
        controllerOf(exiled.state, candidate) === action.player &&
        hasSubtype(exiled.state, candidate, subtype),
    );
    if (landOid !== undefined) {
      exiled = moveObject(exiled, landOid, 'hand');
    }
  }
  if (ability.cost.putCounterOnSelf !== undefined) {
    exiled = placeCounters(
      exiled,
      action.oid,
      ability.cost.putCounterOnSelf.counter,
      ability.cost.putCounterOnSelf.count,
      action.player,
    );
  }
  if (ability.cost.returnControlledPermanentsToHand !== undefined) {
    const { count, cardType, tappedOnly } = ability.cost.returnControlledPermanentsToHand;
    const bounceable = exiled.state.battlefield
      .filter(
        (candidate) =>
          controllerOf(exiled.state, candidate) === action.player &&
          hasCardType(exiled.state, candidate, cardType) &&
          (tappedOnly !== true || getObject(exiled.state, candidate).tapped),
      )
      .slice(0, count);
    for (const bounced of bounceable) {
      exiled = moveObject(exiled, bounced, 'hand');
    }
  }
  if (ability.cost.payLifeEqualCommanderColors === true) {
    const cmdOid = exiled.state.commander?.cards[action.player];
    const lifeCost = cmdOid !== undefined ? getObject(exiled.state, cmdOid).card.colors.length : 0;
    if (lifeCost > 0) {
      exiled = loseLife(exiled, action.player, lifeCost);
    }
  }
  if (ability.cost.sacrificeAllLands === true) {
    const lands = exiled.state.battlefield.filter(
      (candidate) =>
        controllerOf(exiled.state, candidate) === action.player &&
        hasCardType(exiled.state, candidate, 'land'),
    );
    for (const landOid of lands) {
      exiled = sacrificePermanent(exiled, landOid, action.player);
    }
  }
  if (ability.cost.sacrificeSelfAndMatching !== undefined) {
    const partner = exiled.state.battlefield.find(
      (candidate) =>
        candidate !== action.oid &&
        controllerOf(exiled.state, candidate) === action.player &&
        satisfiesTargetFilter(exiled.state, candidate, ability.cost.sacrificeSelfAndMatching!.filter),
    );
    if (tryObject(exiled.state, action.oid)?.zone === 'battlefield') {
      exiled = sacrificePermanent(exiled, action.oid, action.player);
    }
    if (partner !== undefined && tryObject(exiled.state, partner)?.zone === 'battlefield') {
      exiled = sacrificePermanent(exiled, partner, action.player);
    }
  }
  if (ability.cost.removeXCountersFromControlledCreatures !== undefined && (action.x ?? 0) > 0) {
    const counterKind = ability.cost.removeXCountersFromControlledCreatures;
    let remaining = action.x ?? 0;
    for (const candidate of [...exiled.state.battlefield]) {
      if (remaining <= 0) break;
      if (
        controllerOf(exiled.state, candidate) !== action.player ||
        !hasCardType(exiled.state, candidate, 'creature')
      ) {
        continue;
      }
      const obj = getObject(exiled.state, candidate);
      const avail = obj.counters[counterKind] ?? 0;
      if (avail <= 0) continue;
      const take = Math.min(avail, remaining);
      exiled = removeCounters(exiled, candidate, counterKind, take).trace;
      remaining -= take;
    }
  }
  for (const cardOid of [...(action.exiledFromGraveyard ?? [])].sort()) {
    exiled = moveObject(exiled, cardOid, 'exile');
  }
  const stackPayment =
    ability.cost.exileControlledInstantOrSorcerySpell === true ? action.targets[0] : undefined;
  const stackPaid =
    stackPayment?.kind !== 'spell'
      ? exiled
      : lookupObject(exiled.state.objects, stackPayment.oid)?.zone === 'stack'
        ? moveObject(exiled, stackPayment.oid, 'exile')
        : withState(exiled, {
            ...exiled.state,
            stack: exiled.state.stack.filter((entry) => entry.oid !== stackPayment.oid),
          });
  const resolutionTargets =
    ability.cost.exileControlledInstantOrSorcerySpell === true
      ? ability.effects.map(() => null)
      : action.targets;
  const paidTappedPower =
    action.taps !== undefined && action.taps.length > 0
      ? action.taps.reduce((sum, tapOid) => sum + Math.max(0, powerOf(tapped.state, tapOid)), 0)
      : undefined;
  const pushedRaw = pushAbility(
    stackPaid,
    action.player,
    action.oid,
    action.abilityIndex,
    action.mode ?? null,
    resolutionTargets,
    sourceCharacteristics,
    removedAllCountersCount ?? removedAnyCount ?? chosenX,
    sourceBattlefieldIncarnation,
    sourceCard,
    action.multiTargets,
    action.damageAllocations,
    paidSacrificePower,
    paidSacrificeToughness,
    paidDiscardManaValue,
    paidSacrificeSubtypes,
    sourceLinkedExile,
    paidExileCard,
    paidDiscardSubtypes,
    sourceAttachedTo,
  );
  const pushed =
    paidTappedPower !== undefined && pushedRaw.state.stack.length > 0
      ? withState(pushedRaw, {
          ...pushedRaw.state,
          stack: pushedRaw.state.stack.map((item, idx) =>
            idx === pushedRaw.state.stack.length - 1 ? { ...item, paidTappedPower } : item,
          ),
        })
      : pushedRaw;
  return retainPriority(pushed, action.player);
}

/**
 * Records an answer to CR 508.1, and announces the attack when the last creature
 * has been asked.
 *
 * **The whole declaration is one event, whatever it took to say** — the same
 * rule `onOrderBlockers` follows and for the same reason. A prefix writes the
 * attacks it settled and the count of creatures answered for, taps nothing and
 * emits nothing; CR 508.1f taps the attacking creatures as part of the
 * declaration, and a creature tapped a question early would stop being eligible
 * for its own declaration. So the log of a sequenced attack is the log of the
 * same attack declared in one go, event for event.
 */
function eligibleExertAttackers(state: GameState, attacks: readonly Attack[]): readonly ObjectId[] {
  const exertedThisTurn = state.turn.exertedThisTurn ?? [];
  const eligible: ObjectId[] = [];
  for (const attack of attacks) {
    const object = lookupObject(state.objects, attack.oid);
    if (object === undefined || object.zone !== 'battlefield') continue;
    const incarnation = object.incarnation ?? 0;
    const alreadyExertedThisTurn = exertedThisTurn.some(
      (entry) => entry.oid === attack.oid && entry.incarnation === incarnation,
    );
    const canExert = abilitiesOf(state, attack.oid).some(
      (ability) =>
        ability.kind === 'exertOnAttack' &&
        (ability.onlyIfNotExertedThisTurn !== true || !alreadyExertedThisTurn),
    );
    if (canExert) eligible.push(attack.oid);
  }
  return eligible;
}

function onChooseExert(trace: Trace, player: PlayerId, exert: boolean): Trace {
  const pending = trace.state.combat.pendingExerts ?? [];
  const [oid, ...rest] = pending;
  if (oid === undefined) throw new Error('onChooseExert: no attacker awaiting exert choice');
  let current = trace;
  const exerted = [...(trace.state.combat.exertedThisDeclaration ?? [])];
  if (exert) {
    const object = getObject(current.state, oid);
    const incarnation = object.incarnation ?? 0;
    const turnExerted = current.state.turn.exertedThisTurn ?? [];
    current = withState(current, {
      ...current.state,
      objects: withObjects(current.state.objects, {
        [oid]: { ...object, skipsUntapOf: player },
      }),
      turn: {
        ...current.state.turn,
        exertedThisTurn: turnExerted.some((entry) => entry.oid === oid && entry.incarnation === incarnation)
          ? turnExerted
          : [...turnExerted, { oid, incarnation }],
      },
    });
    exerted.push(oid);
  }
  if (rest.length > 0) {
    return withState(current, {
      ...current.state,
      combat: {
        ...current.state.combat,
        pendingExerts: rest,
        exertedThisDeclaration: exerted,
      },
    });
  }
  const {
    pendingExerts: _done,
    exertedThisDeclaration: _doneExerted,
    ...finishedCombat
  } = current.state.combat;
  let finished = withState(current, {
    ...current.state,
    combat: finishedCombat,
  });
  finished = emit(finished, {
    type: 'attackersDeclared',
    player,
    attacks: finished.state.combat.attacks,
  });
  for (const exertedOid of exerted) {
    const incarnation = lookupObject(finished.state.objects, exertedOid)?.incarnation ?? 0;
    finished = emit(finished, {
      type: 'creatureExerted',
      player,
      oid: exertedOid,
      incarnation,
    });
  }
  return givePriority(finished, player);
}

function onDeclareAttackers(
  trace: Trace,
  player: PlayerId,
  attacks: readonly Attack[],
  settled: number,
): Trace {
  const attacker = trace.state.turn.active;
  const declarationCost = attackTaxCost(trace.state, attacker, attacks);
  const combat = { ...trace.state.combat, attacks };
  if (settled < eligibleAttackers(trace.state).length) {
    return withState(trace, { ...trace.state, combat: { ...combat, attacksSettled: settled } });
  }
  const { attacksSettled: _answered, ...finished } = combat;
  const attackedPlayers = trace.state.turn.playersWhoAttackedWithCreatureThisTurn;
  const priorAttacked = trace.state.turn.attackedThisTurn ?? [];
  const newlyAttacked = attacks
    .map((attack) => {
      const creature = lookupObject(trace.state.objects, attack.oid);
      return { oid: attack.oid, incarnation: creature?.incarnation ?? 0 };
    })
    .filter(
      (entry) =>
        !priorAttacked.some(
          (existing) => existing.oid === entry.oid && existing.incarnation === entry.incarnation,
        ),
    );
  const attackedThisTurn = newlyAttacked.length === 0 ? priorAttacked : [...priorAttacked, ...newlyAttacked];
  const combatAttackers = attacks.map((attack) => {
    const creature = lookupObject(trace.state.objects, attack.oid);
    return { oid: attack.oid, incarnation: creature?.incarnation ?? 0 };
  });
  const prevCounts = trace.state.turn.attackersDeclaredCountThisTurn ?? ([0, 0] as const);
  const nextCounts: readonly [number, number] =
    attacker === 0
      ? [prevCounts[0] + attacks.length, prevCounts[1]]
      : [prevCounts[0], prevCounts[1] + attacks.length];
  const prevCreatureAttackCounts = trace.state.turn.creatureAttackCountsThisTurn ?? {};
  const nextCreatureAttackCounts: Record<ObjectId, number> = { ...prevCreatureAttackCounts };
  for (const attack of attacks) {
    nextCreatureAttackCounts[attack.oid] = (nextCreatureAttackCounts[attack.oid] ?? 0) + 1;
  }
  const state: GameState = {
    ...trace.state,
    combat: finished,
    turn:
      attacks.length === 0
        ? { ...trace.state.turn, attackedThisCombat: [] }
        : {
            ...trace.state.turn,
            attackedThisCombat: combatAttackers,
            ...(attackedPlayers.includes(attacker)
              ? {}
              : { playersWhoAttackedWithCreatureThisTurn: [...attackedPlayers, attacker] }),
            ...(newlyAttacked.length === 0 ? {} : { attackedThisTurn }),
            attackersDeclaredCountThisTurn: nextCounts,
            creatureAttackCountsThisTurn: nextCreatureAttackCounts,
          },
  };
  let paid = withState(trace, state);
  if (declarationCost !== null) {
    const payment = planPayment(trace.state, attacker, declarationCost);
    if (payment === null) throw new Error('onDeclareAttackers: validated attack tax became unpayable');
    paid = executePayment(paid, attacker, declarationCost, payment);
  }
  const pendingExerts = eligibleExertAttackers(paid.state, attacks);
  if (pendingExerts.length > 0) {
    const tapped = tapAttackers(paid, attacks);
    return withState(tapped, {
      ...withTurn(tapped.state, {
        priority: null,
        awaiting: 'exertChoice',
        awaitingPlayer: attacker,
      }),
      combat: {
        ...tapped.state.combat,
        pendingExerts,
        exertedThisDeclaration: [],
      },
    });
  }
  let declared = emit(paid, { type: 'attackersDeclared', player: attacker, attacks });
  for (const attack of attacks) {
    const obj = lookupObject(declared.state.objects, attack.oid);
    if (obj?.card.kind === 'creature' && obj.card.firebending !== undefined) {
      declared = addManaToPool(declared, attacker, attack.oid, 'R', obj.card.firebending.amount);
    }
  }
  const returned = payAttackReturnPermanentCosts(
    declared,
    attacker,
    attacks.map((a) => a.oid),
  );
  const emblemed = applyAttackedPumpTrampleEmblems(returned, attacks);
  let tapped = tapAttackers(emblemed, attacks);
  // CR 701.52b Tier 2: Whenever your Ring-bearer attacks, draw a card, then discard a card.
  if (
    ringTierOf(tapped.state, attacker) >= 2 &&
    attacks.some((attack) => isRingBearer(tapped.state, attack.oid))
  ) {
    tapped = drawCards(tapped, attacker, 1);
    const hand = playerOf(tapped.state, attacker).hand;
    if (hand.length > 0) {
      tapped = moveObject(tapped, hand[hand.length - 1]!, 'graveyard');
    }
  }
  // Dalkovan Encampment: whenever you attack this turn, create two 1/1 red Warriors tapped and attacking.
  if (attacks.length > 0 && tapped.state.dalkovanAttackTriggerThisTurn?.includes(attacker) === true) {
    for (let i = 0; i < 2; i += 1) {
      tapped = createToken(tapped, attacker, {
        name: 'Warrior',
        subtypes: ['Warrior'],
        power: 1,
        toughness: 1,
        colors: ['R'],
        keywords: [],
      });
      const createdOid = tapped.state.battlefield.at(-1);
      if (createdOid !== undefined) {
        const obj = getObject(tapped.state, createdOid);
        const depId = tapped.state.nextId;
        tapped = withState(tapped, {
          ...putObject(tapped.state, { ...obj, tapped: true }),
          nextId: depId + 1,
          combat: {
            ...tapped.state.combat,
            attacks: [...tapped.state.combat.attacks, { oid: createdOid, defender: opponentOf(player) }],
          },
          delayedTokenDepartures: [
            ...(tapped.state.delayedTokenDepartures ?? []),
            {
              id: depId,
              sourceOid: createdOid,
              sourceCard: obj.card,
              sourceAbilityIndex: 0,
              controller: player,
              tokens: [{ oid: createdOid, incarnation: obj.incarnation ?? 0 }],
              when: 'nextEndStep',
              action: 'sacrifice',
              dueTurn: tapped.state.turn.number,
            },
          ],
        });
      }
    }
  }
  return givePriority(tapped, player);
}

/** `onDeclareAttackers` for CR 509.1; `blocksSettled` carries the same count. */
function withAttackerOrders(combat: CombatState, blocks: readonly Block[]): CombatState {
  const { attackerOrders: _oldOrders, attackersOrdered: _oldProgress, ...base } = combat;
  const attackerOrders = groupAttackerOrders(blocks);
  return attackerOrders.length === 0 ? { ...base, blocks } : { ...base, blocks, attackerOrders };
}

function beginAttackerOrder(trace: Trace): Trace {
  if (blockersNeedingAttackerOrder(trace.state).length === 0) {
    return givePriority(trace, trace.state.turn.active);
  }
  return withState(
    trace,
    withTurn(trace.state, {
      priority: null,
      awaiting: 'attackerOrder',
      awaitingPlayer: opponentOf(trace.state.turn.active),
    }),
  );
}

function onDeclareBlockers(
  trace: Trace,
  player: PlayerId,
  blocks: readonly Block[],
  settled: number,
  attackerChoicesSettled: number | undefined,
): Trace {
  const inProgress = withAttackerOrders(trace.state.combat, blocks);
  if (settled < eligibleBlockers(trace.state).length) {
    const { blockerAttacksSettled: _oldAttackerProgress, ...base } = inProgress;
    const combat =
      attackerChoicesSettled === undefined
        ? { ...base, blocksSettled: settled }
        : { ...base, blocksSettled: settled, blockerAttacksSettled: attackerChoicesSettled };
    return withState(trace, { ...trace.state, combat });
  }
  const { blocksSettled: _answered, blockerAttacksSettled: _answeredAttacks, ...combat } = inProgress;
  const priorBlocked = trace.state.turn.blockedThisTurn ?? [];
  const newlyBlocked = blocks
    .flatMap((block) => block.blockers)
    .map((blocker) => ({
      oid: blocker,
      incarnation: getObject(trace.state, blocker).incarnation ?? 0,
    }))
    .filter((entry) => !priorBlocked.some((p) => p.oid === entry.oid && p.incarnation === entry.incarnation));
  const state: GameState = {
    ...trace.state,
    combat,
    ...(newlyBlocked.length === 0
      ? {}
      : { turn: { ...trace.state.turn, blockedThisTurn: [...priorBlocked, ...newlyBlocked] } }),
  };
  const uniqueBlockers = [...new Set(blocks.flatMap((block) => block.blockers))];
  const blockCost = blockTaxCost(state, player, uniqueBlockers.length, uniqueBlockers);
  let blockPaid = withState(trace, state);
  if (blockCost !== null) {
    const payment = planPayment(state, player, blockCost);
    if (payment === null) throw new Error('onDeclareBlockers: validated block tax became unpayable');
    blockPaid = executePayment(blockPaid, player, blockCost, payment);
  }
  let declared = emit(blockPaid, { type: 'blockersDeclared', player, blocks });
  // CR 701.52b Tier 3: Whenever your Ring-bearer becomes blocked by a creature, that creature's controller sacrifices it at end of combat.
  const activeAttacker = declared.state.turn.active;
  if (ringTierOf(declared.state, activeAttacker) >= 3) {
    const markedBlockers: { readonly oid: ObjectId; readonly incarnation: number }[] = [];
    for (const block of blocks) {
      if (isRingBearer(declared.state, block.attacker)) {
        for (const blockerOid of block.blockers) {
          markedBlockers.push({
            oid: blockerOid,
            incarnation: getObject(declared.state, blockerOid).incarnation ?? 0,
          });
        }
      }
    }
    if (markedBlockers.length > 0) {
      declared = withState(declared, {
        ...declared.state,
        ringTier3SacrificeAtEndOfCombat: [
          ...(declared.state.ringTier3SacrificeAtEndOfCombat ?? []),
          ...markedBlockers,
        ],
      });
    }
  }
  const active = declared.state.turn.active;
  if (attackersNeedingOrder(declared.state).length > 0) {
    return withState(
      declared,
      withTurn(declared.state, {
        priority: null,
        awaiting: 'blockerOrder',
        awaitingPlayer: active,
      }),
    );
  }
  return beginAttackerOrder(declared);
}

/**
 * Settles a run of positions in the damage assignment order, and ends the
 * announcement when the last one is in.
 *
 * The order lives in `combat.blocks`, in the order the blockers are listed in,
 * and this writes each answered position there as it is answered.
 * `combat.ordered` carries the one thing the list cannot say about itself — how
 * much of it has been chosen — because a settled order and an undeclared one are
 * the same list of creatures (`legal.ts`'s `orderDecision` asks the rest).
 *
 * **The whole announcement is one event, whatever it took to say.** A
 * mid-sequence answer emits nothing: `blockerOrderChosen` is the announcement
 * CR 509.2 asks for, an ordering is not announced until it is finished, and a
 * log that carried a partial one would make a player who clicked six times look
 * like a player who announced six orders. So the log of a sequenced ordering is
 * the log of the same ordering answered in one go, event for event.
 *
 * The caller's spelling is settled against the board first, so a twin named at a
 * position lands on the creature the board is already holding there rather than
 * swapping two objects the position cannot tell apart (`damage-order.ts`).
 */
function onOrderBlockers(trace: Trace, action: Extract<Action, { type: 'orderBlockers' }>): Trace {
  const spelled = settledAction(trace.state, action);
  const orders = spelled.type === 'orderBlockers' ? spelled.orders : action.orders;
  const settled: Record<ObjectId, number> = { ...(trace.state.combat.ordered ?? {}) };
  const placed = trace.state.combat.blocks.map((block): Block => {
    const order = orders.find((entry) => entry.attacker === block.attacker);
    if (order === undefined) return block;
    settled[block.attacker] = order.blockers.length;
    const behind = block.blockers.filter((oid) => !order.blockers.includes(oid));
    return { attacker: block.attacker, blockers: [...order.blockers, ...behind] };
  });
  const combat = { ...trace.state.combat, blocks: placed };
  const outstanding = placed.some(
    (block) => block.blockers.length > 1 && (settled[block.attacker] ?? 0) < block.blockers.length,
  );
  if (outstanding) {
    return withState(trace, { ...trace.state, combat: { ...combat, ordered: settled } });
  }
  const { ordered: _announced, ...finished } = combat;
  let current = withState(trace, { ...trace.state, combat: finished });
  for (const block of attackersNeedingOrder(current.state)) {
    current = emit(current, {
      type: 'blockerOrderChosen',
      attacker: block.attacker,
      blockers: block.blockers,
    });
  }
  return beginAttackerOrder(current);
}

/** CR 509.3's reverse damage order, announced by the defending player. */
function onOrderAttackers(trace: Trace, action: Extract<Action, { type: 'orderAttackers' }>): Trace {
  const settled: Record<ObjectId, number> = { ...(trace.state.combat.attackersOrdered ?? {}) };
  const placed = (trace.state.combat.attackerOrders ?? []).map((block): AttackerOrder => {
    const order = action.orders.find((entry) => entry.blocker === block.blocker);
    if (order === undefined) return block;
    settled[block.blocker] = order.attackers.length;
    const behind = block.attackers.filter((oid) => !order.attackers.includes(oid));
    return { blocker: block.blocker, attackers: [...order.attackers, ...behind] };
  });
  const combat = { ...trace.state.combat, attackerOrders: placed };
  const outstanding = placed.some(
    (block) => block.attackers.length > 1 && (settled[block.blocker] ?? 0) < block.attackers.length,
  );
  if (outstanding) {
    return withState(trace, { ...trace.state, combat: { ...combat, attackersOrdered: settled } });
  }
  const { attackersOrdered: _announced, ...finished } = combat;
  let current = withState(trace, { ...trace.state, combat: finished });
  for (const block of blockersNeedingAttackerOrder(current.state)) {
    current = emit(current, {
      type: 'attackerOrderChosen',
      blocker: block.blocker,
      attackers: block.attackers,
    });
  }
  return givePriority(current, current.state.turn.active);
}

/**
 * Records part of a set selection, without moving a card.
 *
 * `state.pendingSelection` holds the cards named so far while a wide discard or
 * bottoming is answered one card at a time (`legal.ts`'s `selectionAnswers`).
 * Nothing moves and nothing is emitted until the last card is named, for the
 * reason CR 508.1f gives at the attack declaration: a card put in the graveyard
 * a question early would stop being in the hand its own selection is chosen
 * from, and the log of a selection made in five clicks would stop being the log
 * of the same selection made in one.
 */
function holdSelection(trace: Trace, oids: readonly ObjectId[]): Trace {
  return withState(trace, { ...trace.state, pendingSelection: oids });
}

/** The same state with no selection in progress, whatever there was before. */
function clearSelection(state: GameState): GameState {
  const { pendingSelection: _named, ...cleared } = state;
  return cleared;
}

/**
 * CR 514.1: the discard, announced when the last card has been named.
 *
 * `onDeclareAttackers`' rule at the other kind of sequence — the whole discard
 * is one `cardsDiscarded` event whatever it took to say, so a sequenced discard
 * and a discard made in one answer are the same log and raise the same
 * commitment floor at the same moment (`undo.ts`).
 */
function onDiscard(trace: Trace, player: PlayerId, oids: readonly ObjectId[]): Trace {
  const count = cleanupDiscardCount(trace.state, player);
  if (oids.length < count) return holdSelection(trace, oids);
  let current = withState(trace, clearSelection(trace.state));
  current = discardFromHand(current, player, oids, null);
  return finishCleanup(current);
}

/**
 * CR 103.4: an answer to the opening hand, and the question that follows it.
 *
 * Both answers end the same way, in `askMulligan`, which either asks the next
 * seat or begins turn 1 — so "who is asked next" is decided in one place rather
 * than at each answer. Nothing here touches priority: no player holds it during
 * the mulligan phase, and `beginTurn` is what grants the first one.
 *
 * A keep that names fewer cards than the position asks for is a step of a wide
 * bottoming and settles nothing else, exactly as a partial discard does. A
 * mulligan taken part-way through one throws the named cards away with the hand
 * they were named out of, which is why it clears the field rather than carrying
 * it into the redraw.
 */
function onOpeningHand(trace: Trace, action: Extract<Action, { type: 'mulligan' | 'keepHand' }>): Trace {
  if (action.type === 'keepHand' && action.bottom.length < cardsToBottom(trace.state, action.player)) {
    return holdSelection(trace, action.bottom);
  }
  const opened = withState(trace, clearSelection(trace.state));
  const answered =
    action.type === 'mulligan'
      ? takeMulligan(opened, action.player)
      : keepHand(opened, action.player, action.bottom);
  return askMulligan(answered);
}

function applyAction(trace: Trace, action: Action): Trace {
  switch (action.type) {
    case 'mulligan':
    case 'keepHand':
      return onOpeningHand(trace, action);
    case 'chooseOpeningHandAction':
      return answerOpeningHandAction(trace, action.player, action.oid);
    case 'passPriority':
      return onPass(trace, action.player);
    case 'playLand':
      return onPlayLand(trace, action);
    case 'castSpell':
      return onCastSpell(trace, action);
    case 'beginCastSpell':
      return onBeginCastSpell(trace, action);
    case 'choosePluralTarget':
      return onChoosePluralTarget(trace, action);
    case 'allocateDividedDamage':
      return onAllocateDividedDamage(trace, action);
    case 'activateMomir':
      return retainPriority(activateMomir(trace, action), action.player);
    case 'activateJhoira':
      return retainPriority(activateJhoira(trace, action), action.player);
    case 'suspendCard':
      return retainPriority(suspendCard(trace, action), action.player);
    case 'foretellCard':
      return retainPriority(foretellCard(trace, action), action.player);
    case 'castMorph':
      return retainPriority(castMorph(trace, action), action.player);
    case 'turnFaceUp':
      return retainPriority(turnFaceUp(trace, action), action.player);
    case 'unlockDoor':
      return retainPriority(unlockDoor(trace, action), action.player);
    case 'activateNinjutsu':
      return retainPriority(activateNinjutsu(trace, action), action.player);
    case 'answerEntryRevealSubtype':
      return finishEntryAnswer(trace, answerEntryRevealSubtype(trace, action.reveal));
    case 'activateManaAbility': {
      const produced =
        trace.state.pendingManaCombination === undefined
          ? activateManaSource(
              trace,
              action.player,
              action.oid,
              action.color,
              action.abilityIndex,
              action.taps,
              action.sacrifices,
            )
          : continueManaCombination(
              trace,
              action.player,
              action.oid,
              action.color as Exclude<typeof action.color, 'C'>,
            );
      return retainPriority(produced, action.player);
    }
    case 'chooseManaColor':
      return onChooseManaColor(trace, action);
    case 'chooseProtectionColor':
      return finishResolution(answerProtectionColor(trace, action.player, action.color));
    case 'chooseBasicLandType':
      return finishResolution(answerBasicLandType(trace, action.player, action.landType));
    case 'chooseGrantKeyword':
      return finishResolution(answerGrantKeyword(trace, action.player, action.keyword));
    case 'chooseDredge':
      return finishResolution(answerDredge(trace, action.player, action.oid));
    case 'chooseDamageSource':
      return finishResolution(answerDamageSource(trace, action.player, action.oid));
    case 'chooseTapOrUntap':
      return finishResolution(answerTapOrUntap(trace, action.choice));
    case 'answerResolutionChoice':
      return finishResolution(answerResolutionChoice(trace, action.player, action.option));
    case 'adjustCounterKind':
      return finishResolution(
        answerCounterKindAdjustment(trace, action.oid, action.counter, action.direction),
      );
    case 'payEnergy':
      return finishResolution(answerPayEnergy(trace, action.player, action.amount));
    case 'payXReveal':
      return finishResolution(answerPayXReveal(trace, action.player, action.x));
    case 'crewVehicle': {
      const vehicle = characteristicsOf(trace.state, action.oid);
      const vehicleObj = getObject(trace.state, action.oid);
      const sourceLinkedExile = vehicleObj.linkedExile;
      let crewed = trace;
      if (action.loyaltySourceOid !== undefined) {
        crewed = removeCounters(crewed, action.loyaltySourceOid, 'loyalty', 1).trace;
      } else {
        for (const crewOid of [...action.crewOids].sort()) {
          crewed = tapObject(crewed, crewOid);
          crewed = emit(crewed, {
            type: 'creatureCrewedVehicle',
            crewOid,
            vehicleOid: action.oid,
          });
        }
      }
      const pushed = pushAbility(
        crewed,
        action.player,
        action.oid,
        -1,
        null,
        [],
        {
          colors: [...vehicle.colors],
          subtypes: [...vehicle.subtypes],
          keywords: [...vehicle.keywords],
        },
        null,
        vehicleObj.incarnation ?? 0,
        copiableCardOf(vehicleObj),
        undefined,
        undefined,
        undefined,
        undefined,
        undefined,
        undefined,
        sourceLinkedExile,
      );
      return retainPriority(pushed, action.player);
    }
    case 'saddleMount': {
      const saddled = saddleMount(trace, action.player, action.oid, action.saddleOids);
      return retainPriority(saddled, action.player);
    }
    case 'chooseLinkedExileCreature':
      return finishResolution(answerLinkedExileCreatureChoice(trace, action.oid));
    case 'activateAbility':
      return onActivateAbility(trace, action);
    case 'chooseTriggerMode':
      return onChooseTriggerMode(trace, action);
    case 'chooseTriggerTargets':
      return onChooseTriggerTargets(trace, action);
    case 'answerOptionalTrigger':
      return onAnswerOptionalTrigger(trace, action);
    case 'answerMiracleReveal':
      return answerMiracleReveal(trace, action.reveal);
    case 'answerMay':
      return onAnswerMay(trace, action);
    case 'answerUnless':
      return onAnswerUnless(trace, action);
    case 'declineFreeCast':
      return finishResolution(declineFreeCast(trace));
    case 'keepLegend':
      return onKeepLegend(trace, action);
    case 'chooseCommanderReturn': {
      const commander = trace.state.commander!;
      const [oid, ...returns] = commander.returns;
      const cleared = withState(
        trace,
        withTurn(
          { ...trace.state, commander: { ...commander, returns } },
          {
            awaiting: null,
            awaitingPlayer: null,
          },
        ),
      );
      return action.returnToCommand ? moveObject(cleared, oid!, 'command') : cleared;
    }
    case 'scry':
    case 'surveil':
      return onScry(trace, action);
    case 'orderTopLibrary':
    case 'selectFromTopLibrary':
    case 'separateTopLibraryPiles':
    case 'chooseTopLibraryPile':
      return onTopLibrary(trace, action);
    case 'chooseTopLibraryShuffle':
      return finishResolution(answerTopLibraryShuffle(trace, action.shuffle));
    case 'searchLibrary':
      return onSearchLibrary(trace, action);
    case 'chooseSearchDestination':
      return onChooseSearchDestination(trace, action);
    case 'chooseFromGraveyard':
      return onChooseFromGraveyard(trace, action);
    case 'chooseFromBattlefield':
      return onChooseFromBattlefield(trace, action);
    case 'chooseSoulbondPair':
      return onChooseSoulbondPair(trace, action);
    case 'choosePopulateToken':
      return onChoosePopulateToken(trace, action);
    case 'sacrificePermanent':
      return onSacrificePermanent(trace, action);
    case 'chooseOptionalSacrifice':
      return finishResolution(answerOptionalSacrifice(trace, action.oid));
    case 'choosePermanentToKeep':
      return finishResolution(answerPermanentToKeep(trace, action.oid));
    case 'assignPermanentToPile':
      return answerPermanentPileAssignment(trace, action.pile);
    case 'chooseSacrificePile':
      return finishResolution(answerSacrificePile(trace, action.pile));
    case 'choosePermanentToUntap':
      return onChoosePermanentToUntap(trace, action);
    case 'chooseProliferate':
      return finishResolution(answerProliferate(trace, action.choice));
    case 'chooseCardName':
      return onChooseCardName(trace, action);
    case 'chooseNamedZoneExile':
      return onChooseNamedZoneExile(trace, action);
    case 'chooseSpellTargets':
      return onChooseSpellTargets(trace, action);
    case 'chooseEntryCopy':
      return onChooseEntryCopy(trace, action);
    case 'chooseEntryCounterPermanent':
      return onChooseEntryCounterPermanent(trace, action);
    case 'chooseEntryCharacteristics':
      return onChooseEntryCharacteristics(trace, action);
    case 'chooseEntryOptionalCounter':
      return onChooseEntryOptionalCounter(trace, action);
    case 'chooseEntryPayLife':
      return onChooseEntryPayLife(trace, action);
    case 'chooseEntryLandSacrifice':
      return onChooseEntryLandSacrifice(trace, action);
    case 'chooseEntryPlayer':
      return onChooseEntryPlayer(trace, action);
    case 'chooseEntryCreatureType':
      return onChooseEntryCreatureType(trace, action);
    case 'chooseEntryBasicLandType':
      return onChooseEntryBasicLandType(trace, action);
    case 'chooseEntryColors':
      return onChooseEntryColors(trace, action);
    case 'chooseEntryAuraHost':
      return onChooseEntryAuraHost(trace, action);
    case 'chooseEntryTimestampNext':
      return onChooseEntryTimestampNext(trace, action);
    case 'chooseTriggerNext':
      return onChooseTriggerNext(trace, action);
    case 'allocateDamagePrevention':
      return onAllocateDamagePrevention(trace, action);
    case 'chooseDiscards':
      return onHandDiscard(trace, action);
    case 'chooseFromRevealedHand':
      return onRevealedHandChoice(trace, action);
    case 'declareAttackers':
      return onDeclareAttackers(
        trace,
        action.player,
        action.attackers.map((declaration): Attack => ({
          oid: declaration.oid,
          defender: declaration.defender,
        })),
        action.settled ?? eligibleAttackers(trace.state).length,
      );
    case 'chooseExert':
      return onChooseExert(trace, action.player, action.exert);
    case 'declareBlockers': {
      const reason = validateBlockDeclaration(trace.state, action.player, action);
      if (reason !== null) throw new IllegalActionError(action, reason);
      const recordedPairs = [
        ...(trace.state.turn.blockedPairsThisTurn ?? []),
        ...action.blocks.map((assignment) => ({
          attackerOid: assignment.attacker,
          attackerIncarnation: lookupObject(trace.state.objects, assignment.attacker)?.incarnation ?? 0,
          blockerOid: assignment.blocker,
          blockerIncarnation: lookupObject(trace.state.objects, assignment.blocker)?.incarnation ?? 0,
        })),
      ];
      const withPairs =
        action.blocks.length === 0
          ? trace
          : withState(trace, {
              ...trace.state,
              turn: { ...trace.state.turn, blockedPairsThisTurn: recordedPairs },
            });
      return onDeclareBlockers(
        withPairs,
        action.player,
        groupBlocks(action.blocks),
        action.settled ?? eligibleBlockers(trace.state).length,
        action.attackerChoicesSettled,
      );
    }
    case 'orderBlockers':
      return onOrderBlockers(trace, action);
    case 'orderAttackers':
      return onOrderAttackers(trace, action);
    case 'discard':
      return onDiscard(trace, action.player, action.oids);
    case 'concede':
      return endGameWith(trace, opponentOf(action.player), action.player, 'concede');
  }
}

/**
 * The public reducer. Throws `IllegalActionError` rather than silently
 * ignoring an illegal action: a bot that submits one has a bug, and swallowing
 * it would desynchronize replays.
 */
export function reduce(state: GameState, action: Action): ReduceResult {
  const reason = validateAction(state, action);
  if (reason !== null) throw new IllegalActionError(action, reason);
  const redirect = state.commander?.redirect;
  let answers: readonly boolean[] = [];
  if (redirect !== undefined && action.type === 'chooseCommanderReturn') {
    const { redirect: _answered, ...commander } = state.commander!;
    state = { ...state, commander };
    answers = [...redirect.answers, action.returnToCommand];
    action = redirect.action;
  }
  const watched = action.type === 'concede' ? { run: null } : watchForcedRun(state, pendingDecision(state));
  if ('drawn' in watched) return { state: watched.drawn, events: watched.events };
  try {
    const applied = applyAction({ ...beginTrace(state), commanderRedirectAnswers: answers }, action);
    const settled = settle(applied);
    const { forcedRun: _previous, ...next } = settled.state;
    return {
      state: watched.run === null ? next : { ...next, forcedRun: watched.run },
      events: settled.events,
    };
  } catch (choice) {
    if (!(choice instanceof CommanderZoneChoice) || state.commander === undefined) throw choice;
    // Re-run the immutable transaction only once all replacements have answers.
    // No provisional events or private-zone objects cross the decision boundary.
    return {
      state: { ...state, commander: { ...state.commander, redirect: { oid: choice.oid, action, answers } } },
      events: [],
    };
  }
}

/** Applies a whole sequence, threading state and concatenating event logs. */
export function reduceAll(state: GameState, actions: readonly Action[]): ReduceResult {
  let current = state;
  const events: GameEvent[] = [];
  for (const action of actions) {
    const step = reduce(current, action);
    current = step.state;
    events.push(...step.events);
  }
  return { state: current, events };
}
