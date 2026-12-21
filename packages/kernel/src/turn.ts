/**
 * Turn structure: steps, turn-based actions, and who gets priority when.
 *
 * The step list is the full CR 500 sequence for the slice. Entering a step
 * performs its turn-based actions (CR 703) and then either hands priority to
 * the active player or leaves priority `null`, which tells the settle loop in
 * `reduce.ts` that the step can advance on its own (untap and cleanup).
 */
import { assertNever, printedEntryReplacement } from '@mtg/dsl';
import type { PlayerId } from './ids';
import { opponentOf } from './ids';
import { expireDetentionsBeforeTurn } from './detention';
import { expireDamageRetaliationsBeforeTurn } from './damage-retaliation';
import { expireAttackDebuffsBeforeTurn } from './attack-debuff';
import { drainDelayedEndOfCombatDestroyAttachedEquipment } from './families/pareto26a-close-limited';
import {
  clearExpiredUntilNextTurnPreventions,
  drainPareto28aEndStepEffects,
} from './families/pareto28a-close-limited';
import { familyStepEntryHooks } from './families';
import { phaseInAndExpireTeferisProtection } from './families/pareto44c-commander-wave5';
import { advanceDayNightOnTurnStart } from './families/pareto25b-transform';
import { hasAttachmentModification, hasAuraOtherPlayerUntap } from './attach';
import { combatNeedsFirstStrikeStep, dealCombatDamage, eligibleAttackers, eligibleBlockers } from './combat';
import {
  abilitiesOf,
  controllerOf,
  copiableValuesOf,
  hasCardType,
  hasSubtype,
  isCreatureObject,
  powerOf,
} from './layers';
import { placeCounters, removeCounters } from './counters';
import { counterCount } from './continuous';
import { sacrificePermanent } from './destruction';
import { emptyManaPools, executePayment, planPayment as planManaPayment } from './mana';
import { areExtraTurnsSkipped, canPlayerLoseGame, playerSkipsDrawStep } from './game-rules';
import { cleanupDiscardCount, staticPlayerRuleApplies, staticPlayerRuleInstances } from './player-rules';
import { checkStateBasedActions, endGameWith } from './sba';
import { addPrecombatMainLoreCounters } from './saga';
import { collectStateTriggers, collectTriggers } from './triggers';
import { copiableCardOf } from './state';
import { lookupObject } from './object-table';
import type { AwaitKind, GameState, Step, TurnState } from './state';
import { EMPTY_COMBAT } from './state';
import type { Trace } from './trace';
import { emit, updatePlayer, withState } from './trace';
import { getObject, moveObject, tryObject, untapObject } from './zones';
import { runDrawStepWithDredge } from './dredge';
import { pruneExpiredControlledSourceUntapHolds } from './untap-holds';
import { resolveBlazeCounterDamage } from './wave18i-zen-effects';
import { objectTable, tableEntries, withObjects } from './object-table';

export function withTurn(state: GameState, patch: Partial<TurnState>): GameState {
  return { ...state, turn: { ...state.turn, ...patch } };
}

/** Hands priority to a player and resets the pass counter (CR 117.3). */
export function givePriority(trace: Trace, player: PlayerId): Trace {
  const state = withTurn(trace.state, { priority: player, passes: 0, awaiting: null, awaitingPlayer: null });
  return emit(withState(trace, state), { type: 'priorityGained', player });
}

function awaitDecision(trace: Trace, kind: AwaitKind, player: PlayerId): Trace {
  const state = withTurn(trace.state, { priority: null, awaiting: kind, awaitingPlayer: player });
  return withState(trace, state);
}

/** Grants post-damage priority now, or records where a CR 615.7 stop resumes. */
function priorityAfterDamage(trace: Trace, player: PlayerId): Trace {
  const pending = trace.state.pendingDamagePrevention;
  if (pending === undefined) return givePriority(trace, player);
  return withState(trace, {
    ...trace.state,
    pendingDamagePrevention: { ...pending, resumePriority: player },
  });
}

/** The step that follows `step`, or `'endTurn'` when the turn is over. */
export function nextStepAfter(state: GameState, step: Step): Step | 'endTurn' {
  switch (step) {
    case 'untap':
      return 'upkeep';
    case 'upkeep':
      return 'draw';
    case 'draw':
      return 'precombatMain';
    case 'precombatMain':
      return (state.skipNextCombatPhases?.[state.turn.active] ?? 0) > 0 ? 'postcombatMain' : 'beginCombat';
    case 'beginCombat':
      return 'declareAttackers';
    case 'declareAttackers':
      // CR 508.5: with no attackers, the rest of combat is skipped.
      return state.combat.attacks.length === 0 ? 'endCombat' : 'declareBlockers';
    case 'declareBlockers':
      return combatNeedsFirstStrikeStep(state) ? 'firstStrikeDamage' : 'combatDamage';
    case 'firstStrikeDamage':
      return 'combatDamage';
    case 'combatDamage':
      return 'endCombat';
    case 'endCombat':
      if (state.turn.inPostcombatExtraCombat === true) {
        return (state.turn.postcombatAdditionalCombatPhases ?? 0) > 0 ? 'beginCombat' : 'end';
      }
      return (state.turn.additionalCombatPhases ?? 0) > 0 ? 'beginCombat' : 'postcombatMain';
    case 'postcombatMain':
      return (state.turn.postcombatAdditionalCombatPhases ?? 0) > 0 ? 'beginCombat' : 'end';
    case 'end':
      return 'cleanup';
    case 'cleanup':
      return 'endTurn';
    default:
      return assertNever(step, 'nextStepAfter');
  }
}

function untapStep(trace: Trace): Trace {
  const active = trace.state.turn.active;
  let current = withState(trace, pruneExpiredControlledSourceUntapHolds(trace.state));
  // CR 702.26a / Teferi's Protection: phase in permanents and expire protection before untapping.
  current = phaseInAndExpireTeferisProtection(current, active);
  // CR 701.38: clear goad marks imposed by `active` as `active`'s next turn begins.
  for (const oid of current.state.battlefield) {
    const obj = tryObject(current.state, oid);
    if (obj?.goadedUntilNextTurnBy === active) {
      const { goadedUntilNextTurnBy: _expired, ...restObj } = obj;
      current = withState(current, {
        ...current.state,
        objects: withObjects(current.state.objects, { [oid]: restObj }),
      });
    }
  }
  // Brine Elemental: skip active player's untap step if queued.
  if (current.state.skipNextUntapStep?.includes(active) === true) {
    const remaining = current.state.skipNextUntapStep.filter(
      (p, idx, arr) => p !== active || arr.indexOf(active) !== idx,
    );
    const { skipNextUntapStep: _old, ...rest } = current.state;
    return withState(current, remaining.length > 0 ? { ...rest, skipNextUntapStep: remaining } : rest);
  }
  // Blinding Beam: creatures don't untap during active player's next untap step.
  let creaturesLockedThisUntap = false;
  if (current.state.creaturesSkipNextUntapStep?.includes(active) === true) {
    creaturesLockedThisUntap = true;
    const remaining = current.state.creaturesSkipNextUntapStep.filter((p) => p !== active);
    const { creaturesSkipNextUntapStep: _old, ...rest } = current.state;
    current = withState(
      current,
      remaining.length > 0 ? { ...rest, creaturesSkipNextUntapStep: remaining } : rest,
    );
  }
  const orbActive =
    staticPlayerRuleInstances(current.state, active, 'untapAtMostTwoPermanentsWhileUntapped').some(
      (inst) => !getObject(current.state, inst.sourceOid).tapped,
    ) ||
    (current.state.opponentsUntapAtMostTwoEmblems?.some((owner) => owner !== active) ?? false);
  let untapsRemaining = orbActive ? 2 : Number.POSITIVE_INFINITY;
  const meekstoneActive = staticPlayerRuleApplies(
    current.state,
    active,
    'creaturesPowerThreeOrMoreDontUntap',
  );
  const allCreaturesDontUntap = staticPlayerRuleApplies(current.state, active, 'allCreaturesDontUntap');
  for (const oid of [...current.state.battlefield]) {
    const object = getObject(current.state, oid);
    const controller = controllerOf(current.state, oid);
    if (controller !== active && object.skipsUntapOf === active) {
      const { skipsUntapOf: _spent, ...released } = object;
      current = withState(current, {
        ...current.state,
        objects: withObjects(current.state.objects, { [oid]: released }),
      });
      continue;
    }
    if (controller !== active) {
      // Urban Burgeoning grants a turn-based-action permission rather than a
      // trigger: the enchanted land untaps during every *other* player's
      // untap step. This branch does not consume a next-controller-untap debt
      // or consult a controller-step prohibition, because neither names this
      // player's step. The attachment query keeps departure and control
      // changes live.
      //
      // Prophet of Kruphix says the same of every creature and land its controller has: a static
      // player rule, read per permanent so a permanent that stops being a creature or land stops untapping.
      const prophet =
        staticPlayerRuleApplies(
          current.state,
          controller,
          'untapCreaturesAndLandsDuringEachOtherPlayersUntapStep',
        ) &&
        (hasCardType(current.state, oid, 'creature') || hasCardType(current.state, oid, 'land'));
      const ivorytusk =
        staticPlayerRuleApplies(
          current.state,
          controller,
          'untapPlusOneCreaturesDuringEachOtherPlayersUntapStep',
        ) &&
        hasCardType(current.state, oid, 'creature') &&
        (object.counters.plusOnePlusOne ?? 0) > 0;
      const unwindingClock =
        staticPlayerRuleApplies(current.state, controller, 'untapArtifactsDuringEachOtherPlayersUntapStep') &&
        hasCardType(current.state, oid, 'artifact');
      const propRoom =
        staticPlayerRuleApplies(current.state, controller, 'creaturesYouControlUntapEachOtherUntapStep') &&
        hasCardType(current.state, oid, 'creature');
      const copiable = copiableValuesOf(current.state, oid);
      const selfUntap =
        copiable.kind === 'creature' && copiable.untapsDuringEachOtherPlayersUntapStep === true;
      if (
        !object.tapped ||
        !(
          hasAuraOtherPlayerUntap(current.state, oid) ||
          prophet ||
          ivorytusk ||
          unwindingClock ||
          propRoom ||
          selfUntap
        )
      ) {
        continue;
      }
      current = withState(current, {
        ...current.state,
        objects: withObjects(current.state.objects, { [oid]: { ...object, tapped: false } }),
      });
      current = emit(current, { type: 'permanentUntapped', oid });
      continue;
    }
    // CR 302.6 read off the attachment relation rather than off the permanent:
    // an Aura printing `doesNotUntap` holds its host down for as long as it
    // stays attached, and it is spent by nothing. Checked before the one-shot
    // debt below so that a permanent carrying both is held once and reported
    // once — the two are different rules and only one of them ends.
    // Grimgrin prints the hold on itself in the same clause as its entry: it never
    // untaps in its controller's untap step, whatever copiable values it has now.
    const holdsItself = printedEntryReplacement(copiableCardOf(object))?.kind === 'entersTappedDoesNotUntap';
    const meekstoneHeld =
      (allCreaturesDontUntap || (meekstoneActive && powerOf(current.state, oid) >= 3)) &&
      hasCardType(current.state, oid, 'creature');
    const tappedSourceHeld = (current.state.tappedSourceUntapHolds ?? []).some((hold) => {
      if (hold.oid !== oid || hold.incarnation !== (object.incarnation ?? 0)) return false;
      const src = lookupObject(current.state.objects, hold.sourceOid);
      return src?.zone === 'battlefield' && (src.incarnation ?? 0) === hold.sourceIncarnation && src.tapped;
    });
    const monarchAuraHeld = current.state.battlefield.some((aOid) => {
      const aObj = lookupObject(current.state.objects, aOid);
      if (aObj?.attachedTo !== oid) return false;
      const aCard = copiableCardOf(aObj);
      return (
        aCard.kind === 'enchantment' &&
        aCard.aura?.doesNotUntapUnlessMonarch === true &&
        current.state.monarch !== active
      );
    });
    const enchantedStill =
      holdsItself ||
      meekstoneHeld ||
      tappedSourceHeld ||
      monarchAuraHeld ||
      hasAttachmentModification(current.state, oid, 'doesNotUntap') ||
      abilitiesOf(current.state, oid).some(
        (ability) =>
          ability.kind === 'static' &&
          ability.scope === 'self' &&
          (ability.modification.kind === 'doesNotUntapDuringUntapStep' ||
            ability.modification.kind === 'doesNotUntap'),
      );
    const sourceHeldStill = (object.controlledSourceUntapHolds?.length ?? 0) > 0;
    const islandLocked =
      hasSubtype(current.state, oid, 'Island') &&
      staticPlayerRuleApplies(current.state, active, 'islandsDontUntap');
    const creaturesLocked = creaturesLockedThisUntap && hasCardType(current.state, oid, 'creature');
    // The debt is paid here whether or not it stopped anything, so a permanent
    // that was untapped by something else in between does not carry it into a
    // later turn: "its controller's *next* untap step" is this one either way.
    // The event fires only when the hold actually cost the permanent its untap,
    // because that is the turn-based action a viewer did not see happen.
    if (object.skipsNextUntap === true || object.skipsUntapOf === active) {
      const { skipsNextUntap: _held, skipsUntapOf: _bound, ...released } = object;
      current = withState(current, {
        ...current.state,
        objects: withObjects(current.state.objects, { [oid]: released }),
      });
      if (object.tapped) current = emit(current, { type: 'untapSkipped', oid });
    } else if (enchantedStill || sourceHeldStill || islandLocked || creaturesLocked || untapsRemaining <= 0) {
      if (object.tapped) current = emit(current, { type: 'untapSkipped', oid });
    } else if (object.tapped) {
      untapsRemaining -= 1;
      if (counterCount(object.counters, 'stun') > 0) {
        current = removeCounters(current, oid, 'stun', 1).trace;
        current = emit(current, { type: 'untapSkipped', oid });
      } else {
        current = withState(current, {
          ...current.state,
          objects: withObjects(current.state.objects, { [oid]: { ...object, tapped: false } }),
        });
        current = emit(current, { type: 'permanentUntapped', oid });
      }
    }
    const refreshed = getObject(current.state, oid);
    if (refreshed.summoningSick) {
      current = withState(current, {
        ...current.state,
        objects: withObjects(current.state.objects, { [oid]: { ...refreshed, summoningSick: false } }),
      });
      current = emit(current, { type: 'summoningSicknessCleared', oid });
    }
  }
  return current;
}

function drawStep(trace: Trace): Trace {
  const { turn, config } = trace.state;
  const skip =
    config.startingPlayerSkipsFirstDraw && turn.number === 1 && turn.active === config.startingPlayer;
  return skip ? trace : runDrawStepWithDredge(trace, turn.active);
}

/** Removes damage and end-of-turn continuous effects; CR 514.2. */
function withoutDepartures(turn: TurnState): TurnState {
  const {
    battlefieldDeparturesThisTurn: _departures,
    lifeGainLossListeners: _listeners,
    creatureDeathLifeGainListeners: _deathListeners,
    deflectNextDamageShields: _deflects,
    chosenSourcePreventionShields: _chosenSourceShields,
    preventAllDamageByOpponentsCreatures: _obscuringHaze,
    enKorRedirectShields: _enKorRedirects,
    castSpellsThisTurn: _castSpellsThisTurn,
    playersWhoGainedLifeThisTurn: _gainedLife,
    playersWhoCastNoncreatureSpellThisTurn: _castNoncreature,
    discardedThisTurn: _discarded,
    doubleDamageControllersThisTurn: _doubleDmg,
    damageCantBePreventedThisTurn: _noPrevent,
    ...rest
  } = turn;
  return rest;
}

export function cleanupTurnEffects(trace: Trace): Trace {
  const state = trace.state;
  const {
    delayedSpellCopies: _expiredSpellCopies,
    delayedCreatureDeaths: _expiredCreatureDeaths,
    delayedEndOfCombatSacrifices: _expiredEndOfCombatSacrifices,
    delayedCombatDamageDrawWatches: _expiredCombatDamageDrawWatches,
    delayedCombatDamageLootWatches: _expiredCombatDamageLootWatches,
    exilePlayableUntilEndOfTurn: _expiredExilePlayable,
    nextTurnCombatRules: pendingRules,
    ...withoutDelayedSpellCopies
  } = state;
  const futureRules = (pendingRules ?? []).filter((rule) => {
    if (rule.rule === 'creaturesAttackPlaneswalkerIfAble') return rule.turn > state.turn.number;
    const subject = tryObject(state, rule.subject);
    if (subject?.zone !== 'battlefield' || (subject.incarnation ?? 0) !== rule.subjectIncarnation)
      return false;
    return !(state.turn.number > rule.after && state.turn.active === controllerOf(state, rule.subject));
  });
  const expiring = state.continuous.filter((effect) => effect.duration === 'endOfTurn');
  const objects = objectTable(
    Object.fromEntries(
      tableEntries(state.objects).map(([oid, object]) => [
        oid,
        object.damage === 0 &&
        !object.deathtouched &&
        object.cantRegenerateThisTurn === undefined &&
        object.saddledThisTurn === undefined &&
        object.saddledByOids === undefined
          ? object
          : (({
              cantRegenerateThisTurn: _cleared,
              saddledThisTurn: _clearedSaddled,
              saddledByOids: _clearedSaddlers,
              ...rest
            }) => ({
              ...rest,
              damage: 0,
              deathtouched: false,
            }))(object),
      ]),
    ),
  );
  const cleaned: GameState = pruneExpiredControlledSourceUntapHolds({
    ...withoutDelayedSpellCopies,
    ...(futureRules.length === 0 ? {} : { nextTurnCombatRules: futureRules }),
    objects,
    continuous: state.continuous.filter((effect) => effect.duration !== 'endOfTurn'),
    replacements: state.replacements.filter((effect) => effect.duration !== 'endOfTurn'),
    // Every entry in this array is turn-scoped by construction — the array
    // exists precisely because CR 508/509 rules with a duration have nowhere
    // else to live — so cleanup empties it rather than filtering it.
    turnCombatRules: [],
    turnPlayerRules: [],
    combatDamageInvestigatesUntilEot: [],
    descendedThisTurn: [],
    playLandsAndCastSpellsFromGraveyardThisTurn: [],
    exileToGraveyardThisTurn: [],
    mayCastCreatureSpellsWithFlashThisTurn: [],
    nextSpellHasImproviseThisTurn: [],
    suppressOpponentHexproofThisTurn: [],
    ringTier3SacrificeAtEndOfCombat: [],
    dalkovanAttackTriggerThisTurn: [],
    preventAllDamageFromOidsThisTurn: [],
    cantBeBlockedByPlayerThisTurn: [],
    turn: {
      ...withoutDepartures(state.turn),
      damageSourcesThisTurn: [],
      damageSourcesToPlayersThisTurn: [],
      blockedPairsThisTurn: [],
      grantedCombatDrawTriggers: [],
      turnDelayedTriggers: [],
      delayedEndOfCombatTapBlockedBy: [],
      damagedBySourceThisTurn: [],
      playersWhoCastSpellThisTurn: [],
      playersWhoAttackedWithCreatureThisTurn: [],
      attackedThisTurn: [],
      battlefieldToGraveyardThisTurn: [],
      castSpellsAsThoughFlashThisTurn: [],
      nextChosenTypeFlashPermissions: [],
    },
  });
  let current = emit(withState(trace, cleaned), { type: 'damageCleared', turn: state.turn.number });
  if (expiring.length > 0) {
    current = emit(current, {
      type: 'continuousEffectsExpired',
      ids: expiring.map((effect) => effect.id),
    });
  }
  return current;
}

function cleanupHasPendingWork(before: Trace, after: Trace): boolean {
  if (after.events.length !== before.events.length) return true;
  if ((after.state.deferredTriggers ?? []).length > 0) return true;
  const began = after.events.findLastIndex((event) => event.type === 'stepBegan' && event.step === 'cleanup');
  return (
    collectTriggers(after, Math.max(began, 0)).length > 0 || collectStateTriggers(after.state).length > 0
  );
}

export function finishCleanup(trace: Trace): Trace {
  const cleaned = cleanupTurnEffects(
    withState(trace, withTurn(trace.state, { awaiting: null, awaitingPlayer: null })),
  );
  const checked = checkStateBasedActions(cleaned);
  if (checked.state.result !== null || checked.state.turn.awaiting !== null) return checked;
  if (cleanupHasPendingWork(cleaned, checked)) return givePriority(checked, checked.state.turn.active);
  const ended = emit(checked, { type: 'stepEnded', turn: checked.state.turn.number, step: 'cleanup' });
  return beginQueuedOrOrdinaryTurn(ended);
}

/** Consume inserted turns, then resume the ordinary successor they displaced. */
function beginQueuedOrOrdinaryTurn(trace: Trace): Trace {
  const sequence = trace.state.extraTurnSequence;
  if (sequence === undefined) return beginTurn(trace, opponentOf(trace.state.turn.active));
  let queue = sequence.queue;
  while (queue.length > 0) {
    const [extra, ...remaining] = queue;
    queue = remaining;
    if (
      extra !== undefined &&
      !areExtraTurnsSkipped(trace.state) &&
      !staticPlayerRuleApplies(trace.state, extra, 'opponentsSkipExtraTurns')
    ) {
      return beginTurn(
        withState(trace, {
          ...trace.state,
          extraTurnSequence: { ...sequence, queue: remaining },
        }),
        extra,
        true,
      );
    }
  }
  const { extraTurnSequence: _consumed, ...state } = trace.state;
  return beginTurn(withState(trace, state), sequence.resume);
}

function cleanupStep(trace: Trace): Trace {
  const active = trace.state.turn.active;
  if (cleanupDiscardCount(trace.state, active) > 0) {
    return awaitDecision(trace, 'discard', active);
  }
  return finishCleanup(trace);
}

/**
 * Enters a step: empties pools from the previous step, runs turn-based
 * actions, then sets priority or a pending decision.
 */
export function enterStep(trace: Trace, step: Step): Trace {
  const emptied = emptyManaPools(trace);
  const state = withTurn(emptied.state, {
    step,
    priority: null,
    passes: 0,
    awaiting: null,
    awaitingPlayer: null,
  });
  const active = state.turn.active;
  let current = emit(withState(emptied, state), {
    type: 'stepBegan',
    turn: state.turn.number,
    step,
    active,
  });
  for (const hook of familyStepEntryHooks()[step] ?? []) current = hook(current);

  switch (step) {
    case 'untap':
      // No priority in the untap step; the settle loop moves straight on.
      return untapStep(current);
    case 'draw':
      if (!playerSkipsDrawStep(current.state, active)) {
        current = drawStep(current);
      }
      return current.state.turn.awaiting === 'dredge' ? current : givePriority(current, active);
    case 'declareAttackers': {
      const dueReturns = (current.state.delayedAttackReturns ?? []).filter(
        (entry) => entry.controller === active && current.state.turn.number > entry.afterTurn,
      );
      if (dueReturns.length > 0) {
        const remaining = (current.state.delayedAttackReturns ?? []).filter(
          (entry) => !(entry.controller === active && current.state.turn.number > entry.afterTurn),
        );
        current = withState(current, {
          ...current.state,
          ...(remaining.length > 0 ? { delayedAttackReturns: remaining } : {}),
        });
        if (remaining.length === 0) {
          const { delayedAttackReturns: _cleared, ...restState } = current.state;
          current = withState(current, restState);
        }
        for (const ret of dueReturns) {
          const obj = tryObject(current.state, ret.oid);
          if (obj?.zone === 'exile' && (obj.incarnation ?? 0) === ret.incarnation) {
            current = moveObject(current, ret.oid, 'battlefield', {
              controller: ret.controller,
              tapped: true,
            });
            if (tryObject(current.state, ret.oid)?.zone === 'battlefield') {
              current = withState(current, {
                ...current.state,
                combat: {
                  ...current.state.combat,
                  attacks: [...current.state.combat.attacks, { oid: ret.oid, defender: opponentOf(active) }],
                },
              });
            }
          }
        }
      }
      if (eligibleAttackers(current.state).length === 0) return givePriority(current, active);
      return awaitDecision(current, 'attackers', current.state.turn.attackDeclarationAuthority ?? active);
    }
    case 'declareBlockers': {
      const defender = opponentOf(active);
      if (eligibleBlockers(current.state).length === 0) return givePriority(current, active);
      return awaitDecision(
        current,
        'blockers',
        current.state.combat.blockDeclarationAuthority ??
          current.state.turn.blockDeclarationAuthority ??
          defender,
      );
    }
    case 'firstStrikeDamage':
      current = dealCombatDamage(current, true);
      return priorityAfterDamage(current, active);
    case 'combatDamage':
      current = dealCombatDamage(current, false);
      return priorityAfterDamage(current, active);
    case 'cleanup':
      return cleanupStep(current);
    case 'beginCombat':
      return givePriority(current, active);
    case 'endCombat': {
      const pendingSacrifices = current.state.delayedEndOfCombatSacrifices ?? [];
      if (pendingSacrifices.length > 0) {
        const { delayedEndOfCombatSacrifices: _consumed, ...withoutSacs } = current.state;
        current = withState(current, withoutSacs);
        for (const sac of pendingSacrifices) {
          const obj = tryObject(current.state, sac.oid);
          if (obj?.zone === 'battlefield' && (obj.incarnation ?? 0) === sac.incarnation) {
            if (sac.exileReturnTransformed === true) {
              const owner = sac.controller ?? obj.owner;
              current = moveObject(current, sac.oid, 'exile');
              if (tryObject(current.state, sac.oid)?.zone === 'exile') {
                current = moveObject(current, sac.oid, 'battlefield', {
                  controller: owner,
                  transformed: true,
                });
              }
            } else {
              current = sacrificePermanent(current, sac.oid, controllerOf(current.state, sac.oid));
            }
          }
        }
      }
      const delayed = current.state.turn.delayedEndOfCombatTapBlockedBy ?? [];
      if (delayed.length > 0) {
        const pairs = current.state.turn.blockedPairsThisTurn ?? [];
        const attackerKeys = new Set<string>();
        for (const entry of delayed) {
          for (const b of entry.blockers) {
            for (const pair of pairs) {
              if (pair.blockerOid === b.oid && pair.blockerIncarnation === b.incarnation) {
                attackerKeys.add(`${pair.attackerOid}@${pair.attackerIncarnation}`);
              }
            }
          }
        }
        for (const key of attackerKeys) {
          const [oid, incStr] = key.split('@');
          const obj = oid ? lookupObject(current.state.objects, oid) : undefined;
          if (obj !== undefined && obj.zone === 'battlefield' && (obj.incarnation ?? 0) === Number(incStr)) {
            const wasTapped = obj.tapped;
            current = withState(current, {
              ...current.state,
              objects: withObjects(current.state.objects, {
                [obj.oid]: { ...obj, tapped: true, skipsNextUntap: true },
              }),
            });
            if (!wasTapped) current = emit(current, { type: 'permanentTapped', oid: obj.oid });
          }
        }
        current = withState(current, {
          ...current.state,
          turn: { ...current.state.turn, delayedEndOfCombatTapBlockedBy: [] },
        });
      }
      current = drainDelayedEndOfCombatDestroyAttachedEquipment(current);
      return givePriority(current, active);
    }
    case 'precombatMain':
    case 'postcombatMain': {
      if (step === 'precombatMain') {
        current = addPrecombatMainLoreCounters(current, active);
        // CR 714.3b: Legacy DOM Sagas using card.sagaChapters (without chapter abilities).
        for (const oid of [...current.state.battlefield]) {
          if (controllerOf(current.state, oid) !== active) continue;
          const card = copiableValuesOf(current.state, oid);
          if (
            (card.kind === 'enchantment' || (card.kind === 'land' && card.enchantment === true)) &&
            card.sagaChapters !== undefined &&
            !card.abilities.some((a) => a.kind === 'triggered' && a.event?.kind === 'chapter')
          ) {
            current = placeCounters(current, oid, 'lore', 1, active);
          }
        }
      }
      const queued = current.state.delayedMainPhaseColorlessMana ?? [];
      const due = queued.filter((entry) => entry.player === active);
      if (due.length > 0) {
        const remaining = queued.filter((entry) => entry.player !== active);
        const total = due.reduce((sum, entry) => sum + entry.amount, 0);
        current = withState(current, {
          ...updatePlayer(current.state, active, (p) => ({
            ...p,
            pool: { ...p.pool, C: p.pool.C + total },
          })),
          delayedMainPhaseColorlessMana: remaining,
        });
      }
      return givePriority(current, active);
    }
    case 'upkeep': {
      current = clearExpiredUntilNextTurnPreventions(current, active);
      current = resolveBlazeCounterDamage(current, active);
      // Clear Comply-style named-card prohibitions when their controller's next turn begins.
      const namedRules = current.state.cantCastCardNamesUntilNextTurn ?? [];
      if (namedRules.length > 0) {
        const remaining = namedRules.filter(
          (rule) => !(rule.untilTurnOf === active && current.state.turn.number > rule.createdTurn),
        );
        const { cantCastCardNamesUntilNextTurn: _oldNamed, ...withoutNamed } = current.state;
        current = withState(current, {
          ...withoutNamed,
          ...(remaining.length > 0 ? { cantCastCardNamesUntilNextTurn: remaining } : {}),
        });
      }
      const pendingUpkeepReturns = current.state.delayedReturnToBattlefieldTappedAtUpkeep ?? [];
      if (pendingUpkeepReturns.length > 0) {
        const due = pendingUpkeepReturns.filter((entry) => entry.owner === active);
        const remaining = pendingUpkeepReturns.filter((entry) => entry.owner !== active);
        if (due.length > 0) {
          const { delayedReturnToBattlefieldTappedAtUpkeep: _consumed, ...rest } = current.state;
          current = withState(current, {
            ...rest,
            ...(remaining.length > 0 ? { delayedReturnToBattlefieldTappedAtUpkeep: remaining } : {}),
          });
          for (const entry of due) {
            const obj = tryObject(current.state, entry.oid);
            if (obj?.zone === 'graveyard' && (obj.incarnation ?? 0) === entry.incarnation) {
              current = moveObject(current, entry.oid, 'battlefield', {
                tapped: true,
                controller: entry.owner,
              });
            }
          }
        }
      }
      // Process delayed upkeep lose-or-pay triggers (Pact of Negation, Slaughter Pact).
      const loseRules = current.state.delayedLoseGameRules ?? [];
      const dueUpkeep = loseRules.filter(
        (rule) =>
          rule.timing === 'yourNextUpkeep' &&
          rule.player === active &&
          current.state.turn.number > rule.createdTurn,
      );
      if (dueUpkeep.length > 0) {
        const remaining = loseRules.filter((rule) => !dueUpkeep.includes(rule));
        const { delayedLoseGameRules: _oldLose, ...withoutLose } = current.state;
        current = withState(current, {
          ...withoutLose,
          ...(remaining.length > 0 ? { delayedLoseGameRules: remaining } : {}),
        });
        for (const rule of dueUpkeep) {
          if (current.state.result !== null) break;
          if (rule.unlessPay !== undefined) {
            const plan = planManaPayment(current.state, rule.player, rule.unlessPay);
            if (plan !== null) {
              current = executePayment(current, rule.player, rule.unlessPay, plan);
              continue;
            }
          }
          if (canPlayerLoseGame(current.state, rule.player)) {
            current = endGameWith(current, opponentOf(rule.player), rule.player, 'spellOrAbility');
          }
        }
      }
      return current.state.result !== null ? current : givePriority(current, active);
    }
    case 'end': {
      current = drainPareto28aEndStepEffects(current, active);
      for (const oid of [...current.state.battlefield]) {
        const obj = lookupObject(current.state.objects, oid);
        if (
          obj?.exileOnLeaveOrEndStep !== undefined &&
          obj.exileOnLeaveOrEndStep.turn <= current.state.turn.number
        ) {
          current = moveObject(current, oid, 'exile');
        }
      }
      const pendingAuras = current.state.delayedReturnAuraAtEndStep ?? [];
      if (pendingAuras.length > 0) {
        const remainingAuras = pendingAuras.filter((entry) => entry.turn > current.state.turn.number);
        const dueAuras = pendingAuras.filter((entry) => entry.turn <= current.state.turn.number);
        current = withState(current, {
          ...current.state,
          delayedReturnAuraAtEndStep: remainingAuras,
        });
        for (const entry of dueAuras) {
          const auraObj = lookupObject(current.state.objects, entry.auraOid);
          const creatureObj = lookupObject(current.state.objects, entry.creatureOid);
          if (
            auraObj !== undefined &&
            auraObj.zone === 'graveyard' &&
            (auraObj.incarnation ?? 0) === entry.auraIncarnation &&
            creatureObj !== undefined &&
            creatureObj.zone === 'battlefield' &&
            (creatureObj.incarnation ?? 0) === entry.creatureIncarnation
          ) {
            current = moveObject(current, entry.auraOid, 'battlefield', {
              controller: auraObj.owner,
              auraHost: entry.creatureOid,
            });
          }
        }
      }
      const pendingUntaps = current.state.turn.delayedUntapLandsAtEndStep ?? [];
      if (pendingUntaps.length > 0) {
        const { delayedUntapLandsAtEndStep: _consumed, ...restTurn } = current.state.turn;
        current = withState(current, { ...current.state, turn: restTurn });
        for (const entry of pendingUntaps) {
          const tappedLands = current.state.battlefield.filter((oid) => {
            const obj = tryObject(current.state, oid);
            return (
              obj !== undefined &&
              obj.tapped &&
              controllerOf(current.state, oid) === entry.controller &&
              hasCardType(current.state, oid, 'land')
            );
          });
          for (const landOid of tappedLands.slice(0, entry.count)) {
            current = untapObject(current, landOid);
          }
        }
      }
      const dueExiles = (current.state.delayedEndOfTurnExiles ?? []).filter(
        (entry) => entry.controller === active,
      );
      if (dueExiles.length > 0) {
        const remaining = (current.state.delayedEndOfTurnExiles ?? []).filter(
          (entry) => entry.controller !== active,
        );
        const { delayedEndOfTurnExiles: _cleared, ...restState } = current.state;
        current = withState(
          current,
          remaining.length > 0 ? { ...restState, delayedEndOfTurnExiles: remaining } : restState,
        );
        for (const ex of dueExiles) {
          const obj = tryObject(current.state, ex.oid);
          if (obj?.zone === 'battlefield' && (obj.incarnation ?? 0) === ex.incarnation) {
            current = moveObject(current, ex.oid, 'exile');
          }
        }
      }
      const returns = current.state.delayedEndStepReturns ?? [];
      if (returns.length > 0) {
        current = withState(current, { ...current.state, delayedEndStepReturns: [] });
        for (const ret of returns) {
          const obj = lookupObject(current.state.objects, ret.oid);
          if (obj?.zone === 'exile' && obj.linkedExileId === ret.linkId && !obj.token) {
            current = moveObject(current, ret.oid, 'battlefield', { controller: ret.controller });
          }
        }
      }
      const gyReturns = current.state.delayedEndStepGraveyardReturns ?? [];
      if (gyReturns.length > 0) {
        current = withState(current, { ...current.state, delayedEndStepGraveyardReturns: [] });
        for (const ret of gyReturns) {
          const obj = lookupObject(current.state.objects, ret.oid);
          if (obj?.zone === 'graveyard' && (obj.incarnation ?? 0) === ret.incarnation && !obj.token) {
            current = moveObject(current, ret.oid, 'battlefield', { controller: ret.controller });
          }
        }
      }
      const exiles = current.state.delayedEndStepExiles ?? [];
      if (exiles.length > 0) {
        current = withState(current, { ...current.state, delayedEndStepExiles: [] });
        for (const ex of exiles) {
          const obj = lookupObject(current.state.objects, ex.oid);
          if (obj?.zone === 'battlefield' && (obj.incarnation ?? 0) === ex.incarnation) {
            current = moveObject(current, ex.oid, 'exile');
          }
        }
      }
      const delayedCounters = current.state.delayedEndStepCounters ?? [];
      if (delayedCounters.length > 0) {
        current = withState(current, { ...current.state, delayedEndStepCounters: [] });
        for (const entry of delayedCounters) {
          const obj = lookupObject(current.state.objects, entry.oid);
          if (obj?.zone === 'battlefield' && (obj.incarnation ?? 0) === entry.incarnation) {
            current = placeCounters(
              current,
              entry.oid,
              entry.counter,
              entry.count,
              controllerOf(current.state, entry.oid),
            );
          }
        }
      }
      // Process delayed end-step return-to-hand triggers (HOU Gods).
      const pendingReturns = current.state.delayedReturnToHandAtEndStep ?? [];
      if (pendingReturns.length > 0) {
        const { delayedReturnToHandAtEndStep: _consumed, ...withoutReturns } = current.state;
        current = withState(current, withoutReturns);
        for (const entry of pendingReturns) {
          const obj = tryObject(current.state, entry.oid);
          const expectedZone = entry.fromBattlefield === true ? 'battlefield' : 'graveyard';
          if (obj?.zone === expectedZone && (obj.incarnation ?? 0) === entry.incarnation) {
            current = moveObject(current, entry.oid, 'hand');
          }
        }
      }
      // Process delayed end-step return from exile to battlefield (Vizier of Deferment).
      const pendingExileReturns = current.state.delayedReturnFromExileAtEndStep ?? [];
      if (pendingExileReturns.length > 0) {
        const { delayedReturnFromExileAtEndStep: _consumedExile, ...withoutExileReturns } = current.state;
        current = withState(current, withoutExileReturns);
        for (const entry of pendingExileReturns) {
          const obj = tryObject(current.state, entry.oid);
          if (obj?.zone === 'exile' && (obj.incarnation ?? 0) === entry.incarnation) {
            current = moveObject(current, entry.oid, 'battlefield');
          }
        }
      }
      // Process delayed end-step sacrifices (Hazoret's Favor).
      const pendingSacrifices = current.state.delayedSacrificeAtEndStep ?? [];
      if (pendingSacrifices.length > 0) {
        const { delayedSacrificeAtEndStep: _consumedSac, ...withoutSacs } = current.state;
        current = withState(current, withoutSacs);
        for (const entry of pendingSacrifices) {
          const obj = tryObject(current.state, entry.oid);
          if (obj?.zone === 'battlefield' && (obj.incarnation ?? 0) === entry.incarnation) {
            current = moveObject(current, entry.oid, 'graveyard');
          }
        }
      }
      // Process delayed end-step lose-game triggers (Glorious End).
      const loseRules = current.state.delayedLoseGameRules ?? [];
      const dueEnd = loseRules.filter((rule) => rule.timing === 'yourNextEndStep' && rule.player === active);
      if (dueEnd.length > 0) {
        const remaining = loseRules.filter((rule) => !dueEnd.includes(rule));
        const { delayedLoseGameRules: _oldLose, ...withoutLose } = current.state;
        current = withState(current, {
          ...withoutLose,
          ...(remaining.length > 0 ? { delayedLoseGameRules: remaining } : {}),
        });
        for (const rule of dueEnd) {
          if (current.state.result !== null) break;
          if (canPlayerLoseGame(current.state, rule.player)) {
            current = endGameWith(current, opponentOf(rule.player), rule.player, 'spellOrAbility');
          }
        }
      }
      return current.state.result !== null ? current : givePriority(current, active);
    }
    default:
      return assertNever(step, 'enterStep');
  }
}

/** Leaves the current step and enters the next one, or starts the next turn. */
export function advanceStep(trace: Trace): Trace {
  const step = trace.state.turn.step;
  const ended = emit(trace, { type: 'stepEnded', turn: trace.state.turn.number, step });
  const next = nextStepAfter(ended.state, step);
  if (next === 'endTurn') return enterStep(ended, 'cleanup');
  if (step === 'precombatMain' && next === 'postcombatMain') {
    const active = ended.state.turn.active;
    const remaining = (ended.state.skipNextCombatPhases?.[active] ?? 1) - 1;
    const nextSkips = { ...(ended.state.skipNextCombatPhases ?? {}) };
    if (remaining > 0) nextSkips[active] = remaining;
    else delete nextSkips[active];
    const { skipNextCombatPhases: _oldSkips, ...restState } = ended.state;
    const skipped = withState(ended, {
      ...restState,
      ...(Object.keys(nextSkips).length === 0 ? {} : { skipNextCombatPhases: nextSkips }),
    });
    return enterStep(skipped, next);
  }
  const leavingCombat = step === 'endCombat';
  const leavingPostcombatForExtraCombat =
    step === 'postcombatMain' && (ended.state.turn.postcombatAdditionalCombatPhases ?? 0) > 0;
  const consumingPostcombatExtra =
    leavingPostcombatForExtraCombat ||
    (leavingCombat &&
      ended.state.turn.inPostcombatExtraCombat === true &&
      (ended.state.turn.postcombatAdditionalCombatPhases ?? 0) > 0);
  const consumingExtraCombat =
    leavingCombat &&
    ended.state.turn.inPostcombatExtraCombat !== true &&
    (ended.state.turn.additionalCombatPhases ?? 0) > 0;
  const remainingExtraCombats = consumingExtraCombat ? (ended.state.turn.additionalCombatPhases ?? 1) - 1 : 0;
  const remainingPostcombatExtras = consumingPostcombatExtra
    ? (ended.state.turn.postcombatAdditionalCombatPhases ?? 1) - 1
    : 0;
  let cleared = leavingCombat
    ? withState(ended, {
        ...ended.state,
        combat: EMPTY_COMBAT,
        ...(consumingExtraCombat
          ? {
              turn:
                remainingExtraCombats > 0
                  ? { ...ended.state.turn, additionalCombatPhases: remainingExtraCombats }
                  : (({ additionalCombatPhases: _done, ...rest }) => rest)(ended.state.turn),
            }
          : consumingPostcombatExtra
            ? {
                turn:
                  remainingPostcombatExtras > 0
                    ? {
                        ...ended.state.turn,
                        postcombatAdditionalCombatPhases: remainingPostcombatExtras,
                        inPostcombatExtraCombat: true as const,
                      }
                    : (({ postcombatAdditionalCombatPhases: _done, ...rest }) => ({
                        ...rest,
                        inPostcombatExtraCombat: true as const,
                      }))(ended.state.turn),
              }
            : ended.state.turn.inPostcombatExtraCombat === true
              ? {
                  turn: (({ inPostcombatExtraCombat: _done, ...rest }) => rest)(ended.state.turn),
                }
              : {}),
      })
    : leavingPostcombatForExtraCombat
      ? withState(ended, {
          ...ended.state,
          combat: EMPTY_COMBAT,
          turn:
            remainingPostcombatExtras > 0
              ? {
                  ...ended.state.turn,
                  postcombatAdditionalCombatPhases: remainingPostcombatExtras,
                  inPostcombatExtraCombat: true as const,
                }
              : (({ postcombatAdditionalCombatPhases: _done, ...rest }) => ({
                  ...rest,
                  inPostcombatExtraCombat: true as const,
                }))(ended.state.turn),
        })
      : ended;
  if (
    (consumingExtraCombat || consumingPostcombatExtra) &&
    (cleared.state.turn.untapCreaturesAtExtraCombatCount ?? 0) > 0
  ) {
    const activePlayer = cleared.state.turn.active;
    const remUntap = (cleared.state.turn.untapCreaturesAtExtraCombatCount ?? 1) - 1;
    cleared = withState(cleared, {
      ...cleared.state,
      turn:
        remUntap > 0
          ? { ...cleared.state.turn, untapCreaturesAtExtraCombatCount: remUntap }
          : (({ untapCreaturesAtExtraCombatCount: _done, ...rest }) => rest)(cleared.state.turn),
    });
    for (const cOid of cleared.state.battlefield) {
      if (controllerOf(cleared.state, cOid) === activePlayer && isCreatureObject(cleared.state, cOid)) {
        cleared = untapObject(cleared, cOid);
      }
    }
  }
  return enterStep(cleared, next);
}

export function beginTurn(trace: Trace, active: PlayerId, extraTurn = false): Trace {
  const skipIdx = (trace.state.skipNextTurn ?? []).indexOf(active);
  if (skipIdx >= 0) {
    const remainingSkips = (trace.state.skipNextTurn ?? []).filter((_, i) => i !== skipIdx);
    const { skipNextTurn: _old, ...rest } = trace.state;
    const skipped = withState(
      trace,
      remainingSkips.length > 0 ? { ...rest, skipNextTurn: remainingSkips } : rest,
    );
    return beginTurn(skipped, opponentOf(active));
  }
  const number = trace.state.turn.number + 1;
  if (number > trace.state.config.maximumTurns) {
    const state: GameState = {
      ...trace.state,
      result: { winner: null, loser: null, reason: 'turnLimit', endedOnTurn: trace.state.turn.number },
    };
    return emit(withState(trace, state), {
      type: 'gameEnded',
      winner: null,
      reason: 'turnLimit',
      turn: state.turn.number,
    });
  }
  const ending = trace.state.continuous.filter(
    (effect) => typeof effect.duration === 'object' && effect.duration.untilNextTurnOf === active,
  );
  const endingIds = new Set(ending.map((effect) => effect.id));
  const afterContinuous =
    ending.length === 0
      ? trace
      : emit(
          withState(trace, {
            ...trace.state,
            continuous: trace.state.continuous.filter((effect) => !endingIds.has(effect.id)),
          }),
          { type: 'continuousEffectsExpired', ids: [...endingIds] },
        );
  const {
    sorceryFlashUntilNextTurn: permissions,
    noMaxHandSizeUntilNextTurn: noMaxHandPermissions,
    preventAllDamageFromSourcesUntilNextTurn: preventSourceEntries,
    activeTurnControl: _prevControl,
    pendingTurnControls,
    ...withoutPermissions
  } = afterContinuous.state;
  const controlIndex = (pendingTurnControls ?? []).findIndex((entry) => entry.target === active);
  const nextControlEntry = controlIndex >= 0 ? pendingTurnControls![controlIndex] : undefined;
  const remainingControls =
    controlIndex >= 0
      ? (pendingTurnControls ?? []).filter((_, i) => i !== controlIndex)
      : (pendingTurnControls ?? []);
  const retained = (permissions ?? []).filter((player) => player !== active);
  const retainedNoMax = (noMaxHandPermissions ?? []).filter((player) => player !== active);
  const retainedPreventSources = (preventSourceEntries ?? []).filter((entry) => entry.controller !== active);
  const priorExtra = withoutPermissions.extraTurnSequence;
  const withControlledExtraTurn =
    nextControlEntry?.extraTurnAfter === true
      ? {
          extraTurnSequence: {
            queue: [active, ...(priorExtra?.queue ?? [])],
            resume: priorExtra?.resume ?? opponentOf(active),
          },
        }
      : {};
  const beforeTurn =
    permissions === undefined &&
    noMaxHandPermissions === undefined &&
    preventSourceEntries === undefined &&
    _prevControl === undefined &&
    nextControlEntry === undefined
      ? afterContinuous
      : withState(afterContinuous, {
          ...withoutPermissions,
          ...withControlledExtraTurn,
          ...(retained.length === 0 ? {} : { sorceryFlashUntilNextTurn: retained }),
          ...(retainedNoMax.length === 0 ? {} : { noMaxHandSizeUntilNextTurn: retainedNoMax }),
          ...(retainedPreventSources.length === 0
            ? {}
            : { preventAllDamageFromSourcesUntilNextTurn: retainedPreventSources }),
          ...(remainingControls.length === 0 ? {} : { pendingTurnControls: remainingControls }),
          ...(nextControlEntry === undefined
            ? {}
            : { activeTurnControl: { controlledPlayer: active, controller: nextControlEntry.controller } }),
        });
  const expired = expireAttackDebuffsBeforeTurn(
    expireDamageRetaliationsBeforeTurn(expireDetentionsBeforeTurn(beforeTurn.state, active), active),
    active,
  );
  const withHistory = updatePlayer(expired, active, (seat) => ({
    ...seat,
    turnsBegun: seat.turnsBegun + 1,
  }));
  const pendingControl = expired.pendingTurnControl ?? [];
  const controlIdx = pendingControl.findIndex((entry) => entry.target === active);
  const activeTurnController = controlIdx >= 0 ? pendingControl[controlIdx] : undefined;
  const remainingControl =
    controlIdx >= 0 ? pendingControl.filter((_, i) => i !== controlIdx) : pendingControl;
  const {
    pendingTurnControl: _oldPendingControl,
    activeTurnController: _oldActiveControl,
    lockedActivatedAbilitiesUntilNextTurn: prevLocks,
    cantCastNoncreatureUntilNextTurn: prevCastLocks,
    noncreatureSpellTaxes: prevNoncreatureTaxes,
    castSorceriesAsThoughFlashUntilNextTurn: prevSorceryFlash,
    ...withoutLocks
  } = withHistory;
  const remainingLocks = prevLocks?.filter((entry) => entry.expiresOnPlayer !== active);
  const remainingCastLocks = prevCastLocks?.filter((entry) => entry.expiresOnPlayer !== active);
  const remainingNoncreatureTaxes = prevNoncreatureTaxes?.filter((entry) => entry.expiresOnPlayer !== active);
  const remainingSorceryFlash = prevSorceryFlash?.filter((entry) => entry.expiresOnPlayer !== active);
  const state: GameState = {
    ...withoutLocks,
    ...(remainingControl.length > 0 ? { pendingTurnControl: remainingControl } : {}),
    ...(activeTurnController !== undefined ? { activeTurnController } : {}),
    ...(remainingLocks !== undefined && remainingLocks.length > 0
      ? { lockedActivatedAbilitiesUntilNextTurn: remainingLocks }
      : {}),
    ...(remainingCastLocks !== undefined && remainingCastLocks.length > 0
      ? { cantCastNoncreatureUntilNextTurn: remainingCastLocks }
      : {}),
    ...(remainingNoncreatureTaxes !== undefined && remainingNoncreatureTaxes.length > 0
      ? { noncreatureSpellTaxes: remainingNoncreatureTaxes }
      : {}),
    ...(remainingSorceryFlash !== undefined && remainingSorceryFlash.length > 0
      ? { castSorceriesAsThoughFlashUntilNextTurn: remainingSorceryFlash }
      : {}),
    combat: EMPTY_COMBAT,
    turn: {
      number,
      active,
      step: 'untap',
      priority: null,
      passes: 0,
      landsPlayed: 0,
      lifeLostThisTurn: [0, 0],
      lifeGainedThisTurn: [0, 0],
      playersDealtDamageThisTurn: [],
      damageSourcesThisTurn: [],
      damageSourcesToPlayersThisTurn: [],
      blockedPairsThisTurn: [],
      grantedCombatDrawTriggers: [],
      turnDelayedTriggers: [],
      delayedEndOfCombatTapBlockedBy: [],
      ...(extraTurn ? { isExtraTurn: true as const } : {}),
      damagedBySourceThisTurn: [],
      damagedThisTurn: [],
      playersWhoCastSpellThisTurn: [],
      playersWhoAttackedWithCreatureThisTurn: [],
      attackedThisTurn: [],
      battlefieldToGraveyardThisTurn: [],
      awaiting: null,
      awaitingPlayer: null,
      // Turn 0 is the pregame, not a turn: the first turn has no last turn.
      ...(expired.turn.number === 0 ? {} : previousTurnSpellsOf(expired.turn.spellsCastThisTurn)),
      ...(expired.turn.number === 0 ? {} : { previousTurnLifeLost: expired.turn.lifeLostThisTurn }),
      ...(expired.turn.number === 0 || expired.turn.creaturesEnteredThisTurnOids === undefined
        ? {}
        : { creaturesEnteredLastTurnOids: expired.turn.creaturesEnteredThisTurnOids }),
    },
  };
  const began = emit(withState(beforeTurn, state), { type: 'turnBegan', turn: number, active });
  const dayNightSynced = advanceDayNightOnTurnStart(began, expired.turn.number === 0 ? null : expired.turn);
  return enterStep(dayNightSynced, 'untap');
}

/** What the werewolf conditions read about the turn that just ended. */
function previousTurnSpellsOf(counts: readonly [number, number] | undefined): {
  readonly previousTurnSpells?: 'none' | 'twoOrMoreByOnePlayer';
} {
  if (counts === undefined || counts[0] + counts[1] === 0) return { previousTurnSpells: 'none' };
  return Math.max(counts[0], counts[1]) >= 2 ? { previousTurnSpells: 'twoOrMoreByOnePlayer' } : {};
}
