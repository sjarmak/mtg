/**
 * Resolution of the pinned spell-effect primitives.
 *
 * `EFFECT_EXECUTION` is one declaration per primitive — how CR 608.2b rechecks
 * its target, and what resolving it does — mapped over the whole of
 * `AnyEffectKind`. The moment the DSL grows a primitive this file fails to
 * compile, which is the co-design invariant enforced by the type system rather
 * than by discipline; it was two `switch`es with `assertNever` defaults, which
 * enforced the same thing at twice the cost of adding one.
 */
import type {
  AnyEffectKind,
  Card,
  CounterKind,
  CountFilter,
  Effect,
  EffectScope,
  GraveyardArrivalGrant,
  PlayerScope,
  PumpAmount,
  TargetedEffect,
  TargetFilter,
  TargetKind,
  TargetSpec,
  TokenSpec,
} from '@mtg/dsl';
import {
  assertNever,
  EFFECT_SCOPE_SUBJECT,
  hasTarget,
  isGrantableKeywordAbilityKind,
  isLiteralAmount,
  isReferentTarget,
  isSourceAttachmentTarget,
  isSourceBodyOnlyTarget,
  isSpellTargetEffect,
  isOverloadOnlyEffect,
  overloadEffectForMember,
  isTargetedFight,
  isAuraCard,
  isPermanentCard,
  manaValue,
  type OverloadEffect,
  requiresDistinctTarget,
  targetFilterOf,
  targetRestrictionOf,
  ZERO_MANA_COST,
} from '@mtg/dsl';
import type { ContinuousEffect, ControlEffect, TypeChangeEffect } from './continuous';
import { ANY_PERMANENT, counterCount, objectFilter, onlyObject } from './continuous';
import { placeCounters } from './counters';
import { filteredCountValue, selectMatching } from './characteristics';
import type { ObjectId, PlayerId } from './ids';
import { emblemId } from './ids';
import { continuousEffectId, opponentOf, preventionEffectId } from './ids';
import {
  characteristicsOf,
  controllerOf,
  derivedCharacteristics,
  hasCardType,
  hasKeyword,
  hasKeywordAbility,
  isCreatureObject,
  powerOf,
} from './layers';
import { canBeTargetedBy, canPlayerBeTargetedBy, type ProtectionSource } from './keyword-abilities';
import { canGraveyardCardsBeTargeted, canPlayerLoseGame, canPlayerWinGame } from './game-rules';
import { satisfiesTargetRestriction } from './target-restrictions';
import {
  graveyardCardSatisfiesFilter,
  isAttacking,
  satisfiesTargetFilter,
  spellSatisfiesFilter,
} from './target-filter';
import type {
  GameState,
  LinkedExileReference,
  ResolutionTally,
  SourceCharacteristics,
  Target,
} from './state';
import { apnapOrder, NOTHING_TALLIED } from './state';
import type { Trace } from './trace';
import { emit, withState } from './trace';
import { counterStackEntry } from './counter';
import type { DamageInstance } from './damage';
import { applyDamage, gainLife } from './damage';
import { loseLife, setLife } from './life';
import { rollForLootBox } from './loot-box';
import { nextBelow } from './rng';
import type { ReplacementEffect } from './replacement-effects';
import { addManaToPool } from './mana';
import { devotionAmount, sourcePowerAmount } from './amount-evaluation';
import { countZoneCards, graveyardMembers, printedFilter, selectPrinted } from './zone-filter';
import { isLegalAuraEntryHost } from './attach';
import { bindEntryBatchEventsToFinalState } from './battlefield-entry';
import { createRegenerationShield, destroyPermanent, sacrificePermanent } from './destruction';
import { endGameWith } from './sba';
import { moveExactSourceFromZone } from './exact-source-move';
import { linkExileToSource, moveLinkedExile } from './source-linked-exile';
import { targetIsCurrentIncarnation } from './target-incarnations';
import { targetSlotEffect } from './target-choices';
import { detainPermanent } from './detention';
import {
  createCopiedToken,
  createToken,
  departTogether,
  drawCards,
  exileGraveyard,
  exileHandsAndGraveyards,
  getObject,
  holdTapped,
  isOnBattlefield,
  millCards,
  moveObject,
  moveObjectsToBattlefieldSimultaneously,
  putOnLibrary,
  putObjectsOnOwnersLibrariesThenShuffle,
  revealTopCards,
  revealTopCardToHand,
  revealUntilCreatureCards,
  revealUntilLandToGraveyard,
  shuffleHandAndGraveyardIntoLibrary,
  shuffleGraveyardIntoLibrary,
  shuffleLibrary,
  skipNextUntap,
  tapObject,
  tryObject,
  untapObject,
  updateObject,
} from './zones';
import { lookupObject } from './object-table';

const CLUE_TOKEN: TokenSpec = {
  name: 'Clue',
  colors: [],
  subtypes: ['Clue'],
  keywords: [],
  abilities: [
    {
      kind: 'activated',
      cost: { mana: { ...ZERO_MANA_COST, generic: 2 }, sacrificeSelf: true, tapSelf: false },
      effects: [{ kind: 'drawCards', count: 1, target: { kind: 'noTarget' } }],
    },
  ],
};

/** Structural equality of two chosen targets. */
/**
 * Are these the same target?
 *
 * Exported for `legal.ts`, which needs it to check that a sequenced answer to a
 * trigger's targets repeats the slots already settled rather than rewriting
 * them.
 */
export function sameTarget(a: Target, b: Target): boolean {
  switch (a.kind) {
    case 'player':
      return b.kind === 'player' && a.player === b.player;
    case 'permanent':
    case 'card':
    case 'spell':
      return b.kind === a.kind && a.oid === b.oid;
    default:
      return assertNever(a, 'sameTarget');
  }
}

/**
 * Does this target still answer the printed targeting mode?
 *
 * `chooser` is who is asking, and only the controller-restricted kind reads it.
 * CR 608.2b rechecks a target's legality as the spell or ability resolves,
 * against the same restrictions it was chosen under, so "you control" has to
 * mean the same player at both moments — the one who put the object on the
 * stack, not whoever controls the target now.
 */
function matchesTargetKind(
  state: GameState,
  wanted: TargetKind,
  target: Target | null,
  chooser: PlayerId,
): boolean {
  if (wanted === 'noTarget') return target === null;
  if (wanted === 'triggeringCreature') {
    return target !== null && target.kind === 'permanent' && isOnBattlefield(state, target.oid);
  }
  if (wanted === 'triggeringPlayer') return target !== null && target.kind === 'player';
  if (isSourceBodyOnlyTarget(wanted)) {
    // The slot never carries a real target — `target-choices.ts` fills it with
    // the same `null` placeholder `noTarget` uses, because the referent is the
    // ability's own source and not a choice submitted alongside the action.
    // `planResolution`'s dedicated source-body branch (`stack.ts`) resolves the
    // actual referent off `entry.ability.sourceOid` and never reaches this
    // function; this arm only answers `validateActivation` and
    // `validateTriggerTargets`, which walk every effect through it before that
    // branch runs. Unlike `triggeringCreature` above, this arm requires
    // `target === null` rather than a live permanent, because unlike that
    // kind's retained event object, this slot's placeholder never becomes a
    // real `Target` at any point in its life.
    //
    // Both members answer here identically, and that is the point of asking
    // the list: `selfPermanent` (`mtg-rji`) differs from `selfCreature` only
    // in the noun its oracle text prints and in which card types may carry it,
    // and neither of those is a fact the kernel's target machinery reads.
    return target === null;
  }
  if (isSourceAttachmentTarget(wanted)) return target === null;
  if (isReferentTarget(wanted)) {
    // The third retained referent, and it answers exactly as the source-body
    // arm above does and for the same reason: the slot carries the `null`
    // placeholder `target-choices.ts` fills it with, because what it names was
    // chosen by an earlier slot of the same list rather than submitted
    // alongside the action. `planResolution`'s own referent branch (`stack.ts`)
    // reads that earlier slot and projects the controller when the phrase asks
    // for one, and never reaches this function; this arm answers `validateCast`
    // and `validateActivation`, which walk every slot through it before any
    // resolution happens. `mtg-nhyv.75`.
    return target === null;
  }
  if (wanted === 'targetCardInYourGraveyard') {
    return (
      target?.kind === 'card' &&
      state.players[chooser].graveyard.includes(target.oid) &&
      lookupObject(state.objects, target.oid)?.zone === 'graveyard'
    );
  }
  if (wanted === 'targetCardInAGraveyard') {
    return target?.kind === 'card' && lookupObject(state.objects, target.oid)?.zone === 'graveyard';
  }
  if (wanted === 'targetCardInOpponentsGraveyard') {
    return (
      target?.kind === 'card' &&
      !state.players[chooser].graveyard.includes(target.oid) &&
      lookupObject(state.objects, target.oid)?.zone === 'graveyard'
    );
  }
  if (target === null || target.kind === 'spell') return false;
  const legalCreature =
    target.kind === 'permanent' && isOnBattlefield(state, target.oid) && isCreatureObject(state, target.oid);
  if (wanted === 'targetPlayer') return target.kind === 'player';
  // CR 115.4. Opponency is a relation to the chooser, and the chooser is the
  // player who put the object on the stack — the same reading
  // `targetCreatureYouControl` takes below, and for the same CR 608.2b reason.
  if (wanted === 'targetOpponent') return target.kind === 'player' && target.player !== chooser;
  if (wanted === 'targetCreature') return legalCreature;
  if (wanted === 'targetCreatureDefendingPlayerControls') {
    // The CR 608.2b recheck of the space `targetChoicesForEffects` enumerated,
    // and it is written as the same derivation rather than a second one: the
    // defending player is the chooser's one opponent (see that function for why
    // that is exact rather than approximate), so a creature that changed hands
    // after the trigger went on the stack has stopped being a legal target.
    return legalCreature && target.kind === 'permanent' && controllerOf(state, target.oid) !== chooser;
  }
  if (wanted === 'targetCreatureYouControl') {
    // Layer 2's answer, so a creature that changed hands after the ability went
    // on the stack has stopped being a legal target and CR 608.2b drops it.
    return legalCreature && target.kind === 'permanent' && controllerOf(state, target.oid) === chooser;
  }
  if (wanted === 'targetCreatureYouDontControl') {
    // Layer 2's answer negated, which is the whole difference from the arm
    // above: a creature that changed hands after the trigger went on the stack
    // has stopped being a legal target, in either direction. The comparison is
    // against `chooser` rather than against "an opponent" for the CR 608.2b
    // reason the two arms around it give, and in a two-player game the two
    // readings coincide.
    return legalCreature && target.kind === 'permanent' && controllerOf(state, target.oid) !== chooser;
  }
  if (wanted === 'targetCreatureOpponentControls') {
    return (
      legalCreature && target.kind === 'permanent' && controllerOf(state, target.oid) === opponentOf(chooser)
    );
  }
  if (wanted === 'targetNonlandPermanentOpponentControls' || wanted === 'targetPermanentOpponentControls') {
    return (
      target.kind === 'permanent' &&
      isOnBattlefield(state, target.oid) &&
      (wanted === 'targetPermanentOpponentControls' || !hasCardType(state, target.oid, 'land')) &&
      controllerOf(state, target.oid) === opponentOf(chooser)
    );
  }
  if (wanted === 'targetNonlandPermanentYouDontControl') {
    return (
      target.kind === 'permanent' &&
      isOnBattlefield(state, target.oid) &&
      !hasCardType(state, target.oid, 'land') &&
      controllerOf(state, target.oid) !== chooser
    );
  }
  if (wanted === 'targetPermanentYouNeitherOwnNorControl') {
    return (
      target.kind === 'permanent' &&
      isOnBattlefield(state, target.oid) &&
      controllerOf(state, target.oid) !== chooser &&
      tryObject(state, target.oid)?.owner !== chooser
    );
  }
  if (wanted === 'targetArtifactOrEnchantment') {
    // The CR 608.2b recheck of the third space `targetChoicesForEffects`
    // enumerates, asked the same way that enumeration asks it: through
    // `hasCardType`, so a permanent whose types a continuous effect changed is
    // what it currently is rather than what it was printed as. Without this arm
    // the kind fell through to the `anyTarget` line below, which admits a
    // creature, a player and a planeswalker and refuses an artifact — so the
    // kernel offered a Disenchant its target and then refused the cast.
    return (
      target.kind === 'permanent' &&
      isOnBattlefield(state, target.oid) &&
      (hasCardType(state, target.oid, 'artifact') || hasCardType(state, target.oid, 'enchantment'))
    );
  }
  if (wanted === 'targetArtifactYouDontControl') {
    return (
      target.kind === 'permanent' &&
      isOnBattlefield(state, target.oid) &&
      hasCardType(state, target.oid, 'artifact') &&
      controllerOf(state, target.oid) !== chooser
    );
  }
  const legalPlaneswalker =
    target.kind === 'permanent' &&
    isOnBattlefield(state, target.oid) &&
    hasCardType(state, target.oid, 'planeswalker');
  const legalBattle =
    target.kind === 'permanent' &&
    isOnBattlefield(state, target.oid) &&
    hasCardType(state, target.oid, 'battle');
  if (wanted === 'targetPermanent') {
    // The widest object space, so the kind itself asks only "is it still a
    // permanent" — CR 110.1, an object on the battlefield. Everything that
    // narrows it is in the slot's filter, and `isTargetStillLegal` rechecks
    // that separately, so this arm stays true when a Bramblegrip's noncreature
    // filter is the thing that stopped matching. Splitting them that way is
    // what lets the filter recheck read one function that the enumeration also
    // reads.
    return target.kind === 'permanent' && isOnBattlefield(state, target.oid);
  }
  if (wanted === 'targetPlayerOrPlaneswalker') {
    // Lava Axe's space (CR 115.1: "target player or planeswalker"). Written as
    // its own arm rather than left to fall through to `anyTarget` below,
    // because that line also admits a creature, and a Lava Axe pointed at a
    // Grizzly Bears is a card whose text and behavior disagree.
    return target.kind === 'player' || legalPlaneswalker;
  }
  return target.kind === 'player' || legalCreature || legalPlaneswalker || legalBattle;
}

/** True when no slot before `index` already chose `target`. */
function isFreshTarget(targets: readonly (Target | null)[], index: number, target: Target): boolean {
  for (let earlier = 0; earlier < index; earlier += 1) {
    const chosen = targets[earlier];
    if (chosen !== undefined && chosen !== null && sameTarget(chosen, target)) return false;
  }
  return true;
}

/**
 * Is the target chosen for slot `index` still a legal target right now?
 *
 * The whole tuple is passed rather than the one target because a `distinct`
 * slot is legal only relative to what the same spell already chose (CR 601.2c
 * is about one instance of "target"; this is the "another target creature"
 * template). Slot legality is therefore not a per-slot question, and callers
 * that ask it per-slot would enforce half the rule.
 *
 * `chooser` is the player who chose the tuple, which one targeting mode needs
 * and the rest ignore. It is a parameter rather than something read off the
 * board because the board no longer knows: an ability resolves with its source
 * already sacrificed, which is exactly Fuse, so "the controller of the
 * permanent this effect came from" has no answer by the time CR 608.2b asks.
 */
export function isTargetStillLegal(
  state: GameState,
  printed: Effect,
  targets: readonly (Target | null)[],
  index: number,
  chooser: PlayerId,
  source?: ProtectionSource,
  targetIncarnation?: number | null,
): boolean {
  const effect = targetSlotEffect(printed);
  const target = targets[index] ?? null;
  if (
    target !== null &&
    targetIncarnation !== undefined &&
    targetIncarnation !== null &&
    !targetIsCurrentIncarnation(state, target, targetIncarnation)
  ) {
    return false;
  }
  const recheck: TargetRecheck = EFFECT_EXECUTION[effect.kind].recheck;
  switch (recheck) {
    case 'untargeted':
      return true;
    case 'spellOnStack': {
      // Still on the stack, and still a spell: a counter aimed at an object
      // that has become a triggered ability's entry has no legal target.
      if (
        target === null ||
        target.kind !== 'spell' ||
        !state.stack.some((e) => e.oid === target.oid && e.ability === null)
      ) {
        return false;
      }
      // CR 608.2b again, for the half of "target creature spell" that is not
      // the word "spell". A spell's characteristics are its printed ones plus
      // whatever is copiable about it; nothing in this vocabulary changes them
      // while it is on the stack, so the recheck can only fail on the object
      // having stopped being a spell — which the lines above already caught.
      // It is written anyway because the day a vocabulary member does change a
      // spell's type, the recheck that was never written is the bug.
      const spellFilter = isSpellTargetEffect(effect) ? effect.spellFilter : undefined;
      const targetEntry = state.stack.find((entry) => entry.oid === target.oid);
      if (
        (effect.kind === 'counterSpell' &&
          'spellSelection' in effect &&
          effect.spellSelection === 'targetSpellYouDontControl' &&
          targetEntry?.controller === chooser) ||
        (effect.kind === 'copySpell' &&
          effect.spellSelection === 'targetSpellYouControl' &&
          targetEntry?.controller !== chooser)
      ) {
        return false;
      }
      return spellFilter === undefined || spellSatisfiesFilter(state, target.oid, spellFilter);
    }
    case 'printedMode': {
      // Unreachable: `EffectExecution.recheck` only admits `printedMode` for a
      // primitive whose effect carries a `target`, so this narrowing always
      // succeeds. It is written rather than asserted because the type that
      // proves it is on the declaration and the narrowing is needed here.
      if (!hasTarget(effect)) return true;
      if (!isLegalSingleObject(state, effect, target, chooser, source)) return false;
      if (target === null || !requiresDistinctTarget(effect.target)) return true;
      return isFreshTarget(targets, index, target);
    }
    default:
      return assertNever(recheck, 'isTargetStillLegal');
  }
}

/**
 * The CR 608.2b recheck for one candidate object against a printed slot's
 * kind, restriction and filter — everything `isTargetStillLegal`'s
 * `'printedMode'` branch checked inline except the `distinct` half, which is
 * a fact about a *slot* relative to its siblings rather than about one
 * object, and so belongs to that caller and not to this one.
 *
 * Extracted for `survivingMultipleTargets`, which rechecks every member of a
 * plural target slot through
 * the exact rule a single-target slot is rechecked by, rather than a second,
 * hand-copied version of it that could drift. `distinct` never reaches a
 * plural slot at all — `checkTargetCardinality` (`@mtg/dsl`) refuses the
 * combination — so there is nothing that caller is missing by skipping it.
 */
function isLegalSingleObject(
  state: GameState,
  effect: TargetedEffect,
  target: Target | null,
  chooser: PlayerId,
  source?: ProtectionSource,
): boolean {
  if (effect.kind === 'exileTarget' && effect.creatureBattlefieldOrGraveyard === true) {
    if (target?.kind === 'permanent') {
      return (
        target.oid !== source &&
        isOnBattlefield(state, target.oid) &&
        hasCardType(state, target.oid, 'creature') &&
        (source === undefined || canBeTargetedBy(state, target.oid, source, chooser))
      );
    }
    if (target?.kind !== 'card' || !canGraveyardCardsBeTargeted(state)) return false;
    const object = tryObject(state, target.oid);
    return (
      object?.zone === 'graveyard' && graveyardCardSatisfiesFilter(state, target.oid, effect.target.filter!)
    );
  }
  if (effect.kind === 'dealDamage' && effect.opponentPlayerOrPlaneswalkerOnly === true) {
    if (target?.kind === 'player' && target.player !== opponentOf(chooser)) return false;
  }
  if (
    effect.kind === 'exileTarget' &&
    effect.sameNameCohort !== undefined &&
    target?.kind === 'permanent' &&
    characteristicsOf(state, target.oid).name === effect.sameNameCohort.excludedName
  ) {
    return false;
  }
  return isLegalTargetSpec(state, effect.target, target, chooser, source);
}

/** One printed target selector, shared by ordinary and ordered-pair slots. */
function isLegalTargetSpec(
  state: GameState,
  spec: TargetSpec,
  target: Target | null,
  chooser: PlayerId,
  source?: ProtectionSource,
): boolean {
  if (!matchesTargetKind(state, spec.kind, target, chooser)) return false;
  if (target?.kind === 'card' && !canGraveyardCardsBeTargeted(state)) return false;
  if (
    spec.excludeSource === true &&
    typeof source === 'string' &&
    target?.kind === 'permanent' &&
    target.oid === source
  ) {
    return false;
  }
  if (target?.kind === 'player' && !canPlayerBeTargetedBy(state, target.player, chooser)) return false;
  if (
    source !== undefined &&
    target?.kind === 'permanent' &&
    !canBeTargetedBy(state, target.oid, source, chooser)
  ) {
    return false;
  }
  // CR 608.2b rechecks every restriction the spell printed, not only the
  // one the kind carries: a creature that grew past "power 3 or less" after
  // being targeted is no longer a legal target, and the spell fizzles.
  const restriction = targetRestrictionOf(spec);
  if (
    restriction !== null &&
    ((target?.kind === 'permanent' && !satisfiesTargetRestriction(state, target.oid, restriction)) ||
      (target?.kind === 'player' && !satisfiesTargetRestriction(state, target.player, restriction)))
  ) {
    return false;
  }
  // And every filter, for the same reason and through the same function
  // `targetChoicesForEffects` enumerated with. A creature that stopped
  // attacking after Divine Verdict targeted it is no longer a legal target
  // (CR 506.4), and a permanent a continuous effect turned black is no
  // longer a legal Doom Blade target — both fall out of asking the layer
  // walk rather than the printed card.
  const filter = targetFilterOf(spec);
  if (filter !== null) {
    if (
      target?.kind === 'permanent' &&
      !satisfiesTargetFilter(state, target.oid, filter, typeof source === 'string' ? source : undefined)
    )
      return false;
    if (target?.kind === 'card' && !graveyardCardSatisfiesFilter(state, target.oid, filter)) return false;
  }
  return true;
}

/**
 * CR 608.2b's partial-survivor half of a plural target slot: every chosen
 * member is rechecked
 * independently, and whichever are still legal are the ones the effect
 * applies to. The slot itself is never all-or-nothing the way
 * `isTargetStillLegal`'s boolean contract is — a spell that tapped one
 * legal creature and one that has since left the battlefield still taps the
 * one that remains, the same way "destroy target artifact or enchantment.
 * You gain 4 life" keeps its life gain when the artifact is gone.
 *
 * `stack.ts`'s `planResolution` is the only caller: it needs the survivors
 * themselves to fold into the effect's apply, a different question than
 * "is this slot still legal", the one every submission-time validator in
 * `legal.ts` asks through `isTargetStillLegal`. Two functions rather than one
 * overloaded to answer both, because a boolean and a filtered list are not
 * the same contract and validating code that only wants the boolean should
 * not have to discard a list to get it.
 */
export function survivingMultipleTargets(
  state: GameState,
  effect: TargetedEffect,
  members: readonly Target[],
  chooser: PlayerId,
  source?: ProtectionSource,
  incarnations?: readonly (number | null)[],
): readonly Target[] {
  return members.filter((target, index) => {
    const legal = isTargetedFight(effect)
      ? isLegalTargetSpec(state, index === 0 ? effect.fighter : effect.target, target, chooser, source)
      : isLegalSingleObject(state, effect, target, chooser, source);
    if (!legal) return false;
    if (target.kind !== 'permanent' || incarnations === undefined) return true;
    const chosen = incarnations[index];
    return (
      chosen !== null &&
      chosen !== undefined &&
      (lookupObject(state.objects, target.oid)?.incarnation ?? 0) === chosen
    );
  });
}

/** True when every `distinct` slot in `targets` avoids the earlier slots' targets. */
export function honoursDistinctSlots(
  effects: readonly Effect[],
  targets: readonly (Target | null)[],
): boolean {
  return effects.every((effect, index) => {
    if (!hasTarget(effect) || !requiresDistinctTarget(effect.target)) return true;
    const target = targets[index] ?? null;
    return target === null || isFreshTarget(targets, index, target);
  });
}

function playerTarget(target: Target | null, fallback: PlayerId): PlayerId {
  return target !== null && target.kind === 'player' ? target.player : fallback;
}

function permanentTarget(target: Target | null): ObjectId | null {
  return target !== null && target.kind === 'permanent' ? target.oid : null;
}

function graveyardCardTarget(target: Target | null): ObjectId | null {
  return target !== null && target.kind === 'card' ? target.oid : null;
}

/** Apply additive color/type grants to one card just moved from a graveyard. */
export function grantOnGraveyardArrival(
  trace: Trace,
  oid: ObjectId,
  grant: GraveyardArrivalGrant | undefined,
  sourceOid: ObjectId,
): Trace {
  if (grant === undefined) return trace;
  const affects = onlyObject(oid);
  const records: ContinuousEffect[] = [];
  const colors = grant.colors ?? [];
  const subtypes = grant.subtypes ?? [];
  let counter = trace.state.nextId;
  if (colors.length > 0) {
    records.push({
      id: continuousEffectId(counter),
      kind: 'colorChange',
      layer: '5',
      affects,
      setColors: null,
      addColors: colors,
      duration: 'whileSubjectRemains',
      timestamp: counter,
      sourceOid,
      enabledWhile: null,
    });
    counter += 1;
  }
  if (subtypes.length > 0) {
    records.push({
      id: continuousEffectId(counter),
      kind: 'typeChange',
      layer: '4',
      affects,
      addTypes: [],
      removeTypes: [],
      addSubtypes: subtypes,
      removeAllSubtypes: false,
      duration: 'whileSubjectRemains',
      timestamp: counter,
      sourceOid,
      enabledWhile: null,
    });
    counter += 1;
  }
  if (records.length === 0) return trace;
  const withRecords = withState(trace, {
    ...trace.state,
    nextId: counter,
    continuous: [...trace.state.continuous, ...records],
  });
  return records.reduce(
    (current, record) =>
      emit(current, {
        type: 'continuousEffectAdded',
        id: record.id,
        targetOid: oid,
        power: 0,
        toughness: 0,
        layer: record.layer,
      }),
    withRecords,
  );
}

/**
 * The group a one-shot scope names, read once, in zone order.
 *
 * Three decisions live in this function and none is a default.
 *
 * CR 609.2: an effect that affects a group affects the group as it was when the
 * spell resolved. The list is therefore computed before the first `moveObject`
 * and never recomputed — which matters because the moves themselves change the
 * zone list, and a re-derived filter would walk a shrinking array while indexing
 * it. It also settles what a creature that stops being a creature mid-resolution
 * does, which is nothing: it is in the set or it is not.
 *
 * Zone order, because `selectMatching` preserves it and both `state.battlefield`
 * and a player's `hand` are themselves deterministic — appended in the order
 * objects arrived. Replay is the whole record in this engine (seed plus choice
 * list), so an effect that reached several objects has to reach them in an order
 * derived from state rather than from a set's iteration order or a controller's
 * hand.
 *
 * **Which zone is the scope's to say**, which is the whole reason this is a
 * vocabulary and not a filter. A scope over the battlefield asks the layer
 * system what a permanent currently *is*, so a creature by way of a layer-4
 * effect is taken. A scope over a hand or a graveyard cannot: nothing in the
 * layer system applies to a card off the battlefield or the stack (CR 611.2c),
 * so the only honest answer there is the printed card type — and reading the
 * derived characteristics of an object that has none would silently return an
 * empty group. The graveyard arm reuses `zone-filter.ts`'s `graveyardMembers` /
 * `selectPrinted` rather than repeating the hand arm's inline filter, because
 * that module exists precisely to be the printed-values-only path a
 * non-battlefield zone gets; the hand arm predates it and is left as its own
 * inline filter to keep this change to the zone the bead measured.
 *
 * Exported because the sim's targeting policy scores a sweep by summing what it
 * would score each member at, and a policy that derived the group a second way
 * could value a sweep the resolution does not perform.
 */
export function objectsInEffectScope(
  state: GameState,
  scope: EffectScope,
  player: PlayerId,
  filter?: TargetFilter,
): readonly ObjectId[] {
  switch (scope) {
    case 'creaturesThatPlayerControls':
      return selectMatching(state, state.battlefield, derivedCharacteristics(state), {
        ...ANY_PERMANENT,
        cardTypes: ['creature'],
        controller: player,
      });
    case 'creatureCardsInPlayerHand':
      return state.players[player].hand.filter((oid) => tryObject(state, oid)?.card.kind === 'creature');
    case 'creatureCardsInPlayerGraveyard':
      return selectPrinted(
        state,
        graveyardMembers(state, player),
        printedFilter({ cardTypes: ['creature'] }),
      );
    case 'creatureCardsInAllGraveyards':
      return selectPrinted(
        state,
        ([0, 1] as const).flatMap((owner) => graveyardMembers(state, owner)),
        printedFilter({ cardTypes: ['creature'] }),
      );
    case 'targetAndPermanentsItsPlayerControls':
      return selectMatching(state, state.battlefield, derivedCharacteristics(state), {
        ...ANY_PERMANENT,
        controller: player,
      }).filter((oid) => filter === undefined || satisfiesTargetFilter(state, oid, filter));
    case 'allPermanents':
    case 'permanentsYouControl':
    case 'permanentsOpponentsControl':
      return selectMatching(
        state,
        state.battlefield,
        derivedCharacteristics(state),
        scope === 'allPermanents'
          ? ANY_PERMANENT
          : {
              ...ANY_PERMANENT,
              controller: scope === 'permanentsYouControl' ? player : opponentOf(player),
            },
      ).filter((oid) => filter === undefined || satisfiesTargetFilter(state, oid, filter));
    default:
      return assertNever(scope, 'objectsInEffectScope');
  }
}

/**
 * The player a scope reads its group off.
 *
 * `EFFECT_SCOPE_SUBJECT` is the table, and this is the one place that consults
 * it: the three older scopes name a targeted player and the three space scopes
 * name the resolving controller, so "which player" is a property of the scope
 * rather than of the primitive using it. `null` means the sentence has no
 * subject to read — a targeted-player scope whose target slot resolved to
 * nothing — and every caller treats that as the empty group, which is what a
 * spell whose only target was removed does anyway (CR 608.2b).
 *
 * `opponentsControl` reduces to one opponent inside `objectsInEffectScope`
 * rather than here, because that is where the seat count lives: `opponentOf` is
 * the two-player identity this kernel is built on, and a multiplayer kernel
 * changes that function and nothing in this file.
 */
function effectScopeSubject(
  state: GameState,
  scope: EffectScope,
  target: Target | null,
  controller: PlayerId,
): PlayerId | null {
  const subject = EFFECT_SCOPE_SUBJECT[scope];
  if (subject === 'resolvingController' || subject === 'allPlayers') return controller;
  if (target === null) return null;
  if (subject === 'targetedPlayer') return target.kind === 'player' ? target.player : null;
  return target.kind === 'player' ? target.player : controllerOf(state, target.oid);
}

/**
 * The group a scoped effect reaches, however it reads it.
 *
 * One function for both halves of the vocabulary, and that is the point:
 * enumeration (the sim's targeting policy), resolution (every arm below) and
 * the group a continuous effect is built over all call this, so a sweep is
 * priced against the objects it actually hits. Two derivations of one group is
 * two chances for the score and the resolution to disagree.
 *
 * Fixed here, once, at resolution: CR 609.2 says the set of objects a
 * resolution affects is determined when it resolves and does not change as the
 * resolution proceeds, so callers that then move or destroy members work down
 * this list rather than re-reading the board between steps.
 */
export function scopedGroup(
  state: GameState,
  scope: EffectScope,
  filter: TargetFilter | undefined,
  target: Target | null,
  controller: PlayerId,
): readonly ObjectId[] {
  const subject = effectScopeSubject(state, scope, target, controller);
  return subject === null ? [] : objectsInEffectScope(state, scope, subject, filter);
}

/** One flat OR branch over a scoped permanent group, deduped in battlefield order. */
export function scopedDamageGroup(
  state: GameState,
  scope: EffectScope,
  filter: TargetFilter | undefined,
  additionalFilter: TargetFilter | undefined,
  target: Target | null,
  controller: PlayerId,
): readonly ObjectId[] {
  const primary = scopedGroup(state, scope, filter, target, controller);
  if (additionalFilter === undefined) return primary;
  const additional = scopedGroup(state, scope, additionalFilter, target, controller);
  const selected = new Set([...primary, ...additional]);
  return state.battlefield.filter((oid) => selected.has(oid));
}

export interface RetainedDamageCohortMember {
  readonly oid: ObjectId;
  readonly incarnation: number;
}

/** Taps only the battlefield incarnations captured before the damage batch. */
export function tapRetainedDamageCohort(trace: Trace, cohort: readonly RetainedDamageCohortMember[]): Trace {
  return cohort.reduce((current, member) => {
    const object = tryObject(current.state, member.oid);
    return object?.zone === 'battlefield' && (object.incarnation ?? 0) === member.incarnation
      ? tapObject(current, member.oid)
      : current;
  }, trace);
}

/**
 * "Exile all creatures target opponent controls", and every other sentence
 * shaped like it: one step, performed once per member of a scoped group.
 *
 * Five primitives run through here now — scoped exile, destruction, tapping,
 * counter placement, and return from a graveyard — and the shared part is
 * everything except which step to take. Hoisting `step` out is what keeps the
 * per-member recheck below from being written three times, each with its own
 * chance to forget it.
 *
 * In a targeted-player scope the player is the target and the objects are not
 * (CR 115.1), so hexproof and shroud on the bodies are irrelevant and there is
 * one choice for the whole sweep. Controller-relative spaces and all-player
 * zones target nobody. Each move goes through `moveObject` one at a time rather
 * than through a batch primitive, which keeps every consequence exile already
 * has — no death trigger, dropped continuous effects, CR 400.7's new object —
 * true of each member without a second implementation. The cohort is captured
 * before the first move and no decision or priority window occurs between
 * members. The hand scope needs no arm of its own here for exactly that reason:
 * `moveObject`'s switches are total over `ZoneId`, so a card leaving a hand is
 * already a case it handles.
 *
 * `tryObject` is rechecked per member because a member can leave between moves:
 * an Aura or Equipment attached to an exiled creature does not follow it, but a
 * token that ceased to exist would already be gone, and re-reading is cheaper
 * than reasoning about which.
 */
function overEffectScope(
  trace: Trace,
  scope: EffectScope,
  filter: TargetFilter | undefined,
  target: Target | null,
  controller: PlayerId,
  step: (current: Trace, oid: ObjectId) => Trace,
): Trace {
  const group = scopedGroup(trace.state, scope, filter, target, controller);
  return departTogether(trace, (start) =>
    group.reduce(
      (current, oid) => (tryObject(current.state, oid) === undefined ? current : step(current, oid)),
      start,
    ),
  );
}

/**
 * The bodies one until-end-of-turn continuous effect reaches: the permanent it
 * targeted, or the group its scope reads off a player, or the region of the
 * board its scope names outright.
 *
 * Split out rather than inlined because the arms that call it build one
 * continuous effect either way, and the only thing the three forms disagree
 * about is the list. One list covers all of them, because `onlyObject(oid)` is
 * spelled `objectFilter({ oids: [oid] })` and a one-member group builds exactly
 * that.
 *
 * Two primitives ask it — the layer-7c pump and the layer-6 keyword grant — and
 * that is the point rather than a coincidence: they are the same sentence in
 * two layers, Overrun prints both halves at once over one group, and a second
 * derivation of the group would be a second chance for the pump and the grant
 * on one card to reach different creatures.
 */
function continuousEffectGroup(
  effect: EffectOf<'pumpUntilEndOfTurn'> | EffectOf<'grantKeywordUntilEndOfTurn'>,
  ctx: {
    readonly trace: Trace;
    readonly target: Target | null;
    readonly controller: PlayerId;
    readonly referentOid?: ObjectId;
  },
): readonly ObjectId[] {
  if (effect.scope === undefined) {
    const oid = permanentTarget(ctx.target);
    return oid === null ? [] : [oid];
  }
  const group = scopedGroup(ctx.trace.state, effect.scope, effect.scopeFilter, ctx.target, ctx.controller);
  if (effect.kind !== 'pumpUntilEndOfTurn' || effect.excludeReferent !== true) return group;
  return ctx.referentOid === undefined ? group : group.filter((oid) => oid !== ctx.referentOid);
}

/**
 * The seats a player sweep names, in the order they act.
 *
 * A `switch` over the vocabulary rather than a direct call, for the reason
 * every other table in this file is total: `PLAYER_SCOPES` grew its second
 * member the day a card said "each opponent" (Liliana's Specter, M11 104), and
 * this stopped compiling then rather than silently dealing that card every
 * player's cards.
 *
 * Both arms walk APNAP (CR 101.4) rather than seat order, and `eachOpponent`
 * filters that order rather than calling `opponentOf`: the two agree at two
 * seats and only one of them keeps agreeing at three, and the order is what a
 * replay depends on — two players drawing off their own libraries is two draws
 * against one RNG stream.
 *
 * Exported because the two discards are performed by the interruptible
 * resolution runner rather than by `EFFECT_EXECUTION.apply` (`scry.ts`), and a
 * second derivation of "which seats" there would be a second chance for the
 * printed line and the performed one to disagree.
 */
export function playersInSweep(
  state: GameState,
  scope: PlayerScope,
  controller: PlayerId,
): readonly PlayerId[] {
  switch (scope) {
    case 'eachPlayer':
      return apnapOrder(state);
    case 'eachOpponent':
      return apnapOrder(state).filter((player) => player !== controller);
    default:
      return assertNever(scope, 'playersInSweep');
  }
}

function damageInstance(
  state: GameState,
  sourceOid: ObjectId,
  controller: PlayerId,
  target: Target,
  amount: number,
  preventable: boolean,
  sourceCard?: Card,
  sourceCharacteristics?: SourceCharacteristics,
  sourceIncarnation?: number,
  exileDamagedCreatureIfItWouldDieThisTurn?: true,
): DamageInstance | null {
  const capturedSourceIncarnation =
    sourceIncarnation ?? lookupObject(state.objects, sourceOid)?.incarnation ?? 0;
  const sourceHas = (keyword: 'deathtouch' | 'lifelink'): boolean =>
    sourceCharacteristics?.keywords?.includes(keyword) ??
    sourceCard?.keywords.includes(keyword) ??
    (isOnBattlefield(state, sourceOid) && hasKeyword(state, sourceOid, keyword));
  const deathtouch = sourceHas('deathtouch');
  const lifelink = sourceHas('lifelink');
  if (target.kind === 'player') {
    return {
      sourceOid,
      sourceIncarnation: capturedSourceIncarnation,
      ...(sourceCard === undefined ? {} : { sourceCard }),
      controller,
      recipient: { kind: 'player', player: target.player },
      amount,
      deathtouch,
      lifelink,
      combat: false,
      preventable,
      ...(exileDamagedCreatureIfItWouldDieThisTurn === undefined
        ? {}
        : { exileDamagedCreatureIfItWouldDieThisTurn }),
    };
  }
  if (target.kind === 'spell') return null;
  return {
    sourceOid,
    sourceIncarnation: capturedSourceIncarnation,
    ...(sourceCard === undefined ? {} : { sourceCard }),
    controller,
    recipient: { kind: 'permanent', oid: target.oid },
    amount,
    deathtouch,
    lifelink,
    combat: false,
    preventable,
    ...(exileDamagedCreatureIfItWouldDieThisTurn === undefined
      ? {}
      : { exileDamagedCreatureIfItWouldDieThisTurn }),
  };
}

/** Resolve Izzet Staticaster's one simultaneous target-relative damage batch. */
export function applyDamageToTargetAndCreaturesWithSameName(
  trace: Trace,
  sourceOid: ObjectId,
  controller: PlayerId,
  targetOid: ObjectId,
  sourceCard?: Card,
  sourceCharacteristics?: SourceCharacteristics,
  sourceIncarnation?: number,
): Trace {
  if (!isCreatureObject(trace.state, targetOid)) return trace;
  const targetName = characteristicsOf(trace.state, targetOid).name;
  const instances = trace.state.battlefield
    .filter(
      (oid) => isCreatureObject(trace.state, oid) && characteristicsOf(trace.state, oid).name === targetName,
    )
    .map((oid) =>
      damageInstance(
        trace.state,
        sourceOid,
        controller,
        { kind: 'permanent', oid },
        1,
        true,
        sourceCard,
        sourceCharacteristics,
        sourceIncarnation,
      ),
    )
    .filter((instance): instance is DamageInstance => instance !== null);
  return instances.length === 0 ? trace : applyDamage(trace, instances);
}

/**
 * Where one resolution began, so an effect can count what the resolution has
 * done so far.
 *
 * An index into `trace.events`, and it is an index rather than a running tally
 * because the events are the record. "The number of cards exiled this way" is a
 * question about a span of the log, and the span's start is the only thing the
 * caller has to know; every arm that asks reads the same span the same way, and
 * nothing has to be threaded through the resolution loop and kept in step with
 * it.
 *
 * Zero is a legal mark and means "count the whole game", which is what a caller
 * with no resolution to speak of gets. `applyEffect` demands the parameter
 * rather than defaulting it, because a default here is a card that silently
 * counts the wrong span.
 *
 * The mark answers the span *within one reduction*, which is every resolution
 * that runs to completion. A resolution that stops to ask a question (CR
 * 701.18 scry) resumes in a later `reduce` against a fresh event log, so the
 * span before the pause is unreachable from any index — that half arrives as
 * a `ResolutionTally` banked on `PendingScry` and its siblings. Mark plus
 * tally, never one or the other.
 */
export type ResolutionMark = number;

/**
 * The number of *cards* this resolution has put into exile.
 *
 * Cards, not objects: a token that was exiled ceased to be anything a card
 * could count, and Magic's own wording is "cards exiled this way". The
 * distinction is real on this card — the sweep that fills the count takes
 * tokens too — so it is read off the object rather than off the event.
 *
 * Read here and by `tallyThrough` below, which is what banks the span's answer
 * on a pending record. One definition, so the tally carried across a pause and
 * the tally read after it count the same thing.
 */
function exiledSince(trace: Trace, since: ResolutionMark): number {
  let count = 0;
  for (let index = since; index < trace.events.length; index += 1) {
    const event = trace.events[index];
    if (event === undefined || event.type !== 'zoneChanged' || event.to !== 'exile') continue;
    if (lookupObject(trace.state.objects, event.oid)?.token === true) continue;
    count += 1;
  }
  return count;
}

/** Battlefield objects this resolution exiled, including tokens. */
function permanentsExiledSince(trace: Trace, since: ResolutionMark): number {
  return trace.events
    .slice(since)
    .filter((event) => event.type === 'zoneChanged' && event.from === 'battlefield' && event.to === 'exile')
    .length;
}

/** Cards this resolution actually moved from a graveyard into a library. */
function graveyardCardsShuffledSince(trace: Trace, since: ResolutionMark): number {
  return trace.events
    .slice(since)
    .filter((event) => event.type === 'zoneChanged' && event.from === 'graveyard' && event.to === 'library')
    .length;
}

/** Permanents this resolution actually sacrificed. */
function permanentsSacrificedSince(trace: Trace, since: ResolutionMark): number {
  return trace.events.slice(since).filter((event) => event.type === 'permanentSacrificed').length;
}

/**
 * How many permanents in `controller`'s domain match `filter` right now. A
 * `null` controller is the whole battlefield.
 *
 * `@mtg/dsl`'s `CountFilterSchema` cannot import `ObjectFilter` — `@mtg/dsl`
 * has zero dependencies and `@mtg/kernel` depends on it, never the other way
 * — so this is the one place a DSL-authored `CountFilter` becomes a kernel
 * `ObjectFilter`: `undefined` becomes `null` ("no constraint") and
 * `controller` and source exclusion are supplied by the count rather than
 * carried on the characteristic filter. `objectsInEffectScope` makes the
 * analogous translation for `EffectScope`.
 */
function countMatching(
  state: GameState,
  filter: CountFilter,
  controller: PlayerId | null,
  excludeSource = false,
  sourceOid?: ObjectId,
  combat?: 'attacking',
): number {
  if (excludeSource && sourceOid === undefined) {
    throw new Error('a count excluding its source was evaluated without a source object');
  }
  return selectMatching(
    state,
    combat === 'attacking' ? state.battlefield.filter((oid) => isAttacking(state, oid)) : state.battlefield,
    derivedCharacteristics(state),
    objectFilter({
      cardTypes: filter.cardTypes ?? null,
      subtypes: filter.subtypes ?? null,
      names: filter.names ?? null,
      keywordAbilities: filter.keywordAbilities ?? null,
      controller,
      excludeOids: excludeSource && sourceOid !== undefined ? [sourceOid] : null,
    }),
  ).length;
}

/**
 * How many of the permanents a filter names are carrying one of the named
 * counters.
 *
 * Two questions against two sources, and they are asked separately because
 * they have to be: the filter is answered by `matchesFilter` off derived
 * characteristics, and a counter is not a derived characteristic — layer 7d
 * derives P/T *from* the counters, so the map cannot be asked for its own
 * input (`characteristics.ts`'s `conditionHolds` docblock argues it at
 * length). The counters therefore come straight off `state.objects`, which is
 * where they are stored.
 *
 * `some`, not `every`: a permanent carrying two of the named kinds is one
 * permanent, and this counts permanents.
 */
function countWithCounter(
  state: GameState,
  filter: CountFilter,
  counters: readonly CounterKind[],
  controller: PlayerId,
): number {
  const matching = selectMatching(
    state,
    state.battlefield,
    derivedCharacteristics(state),
    objectFilter({
      cardTypes: filter.cardTypes ?? null,
      subtypes: filter.subtypes ?? null,
      names: filter.names ?? null,
      controller,
    }),
  );
  return matching.filter((oid) => {
    const object = lookupObject(state.objects, oid);
    if (object === undefined) return false;
    return counters.some((kind) => counterCount(object.counters, kind) > 0);
  }).length;
}

/**
 * How many lands with one basic land type are on the battlefield.
 *
 * A second entry point into `selectMatching` rather than a `controller`
 * argument on `countMatching` above, because the two questions differ in
 * exactly the field a `CountFilter` does not have: `landsWithSubtype` carries
 * `whose`, and `CountFilter` is by decision always "you control"
 * (`CountFilterSchema`'s docblock). Widening the shared helper would have made
 * the side a parameter of every count in the file and left one caller passing
 * a value the DSL shape it translates cannot express.
 *
 * The subtype goes into the same `subtypes` slot a `countMatching` would use,
 * so a basic Swamp is counted through `derivedCharacteristics` exactly as a
 * Zombie is — `characteristics.ts` folds `basicLandType` into the derived
 * subtypes — and a CR 613 layer-4 effect that makes a Mountain into a Swamp
 * moves the count, which is the answer the rules give.
 */
function countLandsWithSubtype(state: GameState, subtype: string, controller: PlayerId | null): number {
  return selectMatching(
    state,
    state.battlefield,
    derivedCharacteristics(state),
    objectFilter({ cardTypes: ['land'], subtypes: [subtype], controller }),
  ).length;
}

/**
 * How much damage this resolution has dealt so far — "the damage dealt this
 * way".
 *
 * `exiledSince`'s sibling, and it reads the *events* rather than re-deriving
 * the printed figure on purpose: `damagePrevented` and the CR 614
 * `multiplyDamage` replacement both rewrite what actually happens, and a
 * `damageDealt` event is emitted with the amount that survived both. Summing
 * the events is therefore the only reading that keeps Corrupt's two clauses
 * equal to each other under a Furnace of Rath or a prevention shield.
 *
 * `exiledSince`'s pre-pause half is banked on the pending record and so is this
 * one: both are fields of the same `ResolutionTally`, which is what lets "deal
 * damage, scry 2, then deal damage equal to the damage dealt this way" print.
 * `@mtg/dsl` used to refuse that card by name (`DAMAGE_TALLY_ACROSS_PAUSE`)
 * because the field did not exist; it does now, and the rule is gone.
 */
function damageDealtSince(trace: Trace, since: ResolutionMark): number {
  let total = 0;
  for (const event of trace.events.slice(since)) {
    if (event.type !== 'damageDealt') continue;
    total += event.amount;
  }
  return total;
}

/**
 * Direct life loss this resolution has produced so far.
 *
 * `lifeChanged` is the finished event, so its negative delta is the amount the
 * player actually lost. The reason check is load-bearing: damage also lowers a
 * life total, but Blood Tithe's linked amount is Forge's `AFLifeLost`, which is
 * populated by `LoseLife` rather than by `DealDamage`.
 */
function lifeLostSince(trace: Trace, since: ResolutionMark): number {
  let total = 0;
  for (const event of trace.events.slice(since)) {
    if (event.type !== 'lifeChanged' || event.reason !== 'lifeLoss' || event.delta >= 0) continue;
    total -= event.delta;
  }
  return total;
}

/** The card a linked top-card reveal moved to this controller's hand. */
function revealedCardSince(trace: Trace, since: ResolutionMark, controller: PlayerId): Card | null {
  const events = trace.events.slice(since);
  for (const [index, event] of events.entries()) {
    if (event.type !== 'libraryTopRevealed' || event.player !== controller || event.oids.length !== 1) {
      continue;
    }
    const oid = event.oids[0];
    if (oid === undefined) continue;
    const moved = events
      .slice(index + 1)
      .some(
        (candidate) =>
          candidate.type === 'zoneChanged' &&
          candidate.oid === oid &&
          candidate.from === 'library' &&
          candidate.to === 'hand' &&
          candidate.owner === controller,
      );
    if (!moved) continue;
    return lookupObject(trace.state.objects, oid)?.card ?? null;
  }
  return null;
}

/**
 * What the resolution has done, banked half plus the half this reduction can
 * see.
 *
 * The one function `scry.ts` calls when it banks a tally at a pause, so the two
 * fields cannot fall out of step with each other or with the three `…Since`
 * readers above: adding another resolution-scoped amount means a field on
 * `ResolutionTally` and a line here, and nothing at any of the pausing sites.
 */
export function tallyThrough(trace: Trace, since: ResolutionMark, before: ResolutionTally): ResolutionTally {
  return {
    exiled: before.exiled + exiledSince(trace, since),
    exiledPermanents: before.exiledPermanents + permanentsExiledSince(trace, since),
    graveyardCardsShuffled: (before.graveyardCardsShuffled ?? 0) + graveyardCardsShuffledSince(trace, since),
    damage: before.damage + damageDealtSince(trace, since),
    lifeLost: before.lifeLost + lifeLostSince(trace, since),
    sacrificedPermanents: (before.sacrificedPermanents ?? 0) + permanentsSacrificedSince(trace, since),
    ...(before.sacrificedPermanentPower === undefined
      ? {}
      : { sacrificedPermanentPower: before.sacrificedPermanentPower }),
  };
}

/**
 * The greatest power among the permanents `filter` names, or 0 when it names
 * none.
 *
 * Power is read off `derivedCharacteristics`, so it is the number after the
 * whole CR 613 walk — an Overwhelming Stampede cast while a lord is out reads
 * the pumped figure, which is the answer the rules give. CR 107.3's reading of
 * a greatest-value quantity over an empty set is 0, and that is what an empty
 * battlefield returns here rather than `-Infinity`.
 */
function greatestPowerAmong(state: GameState, filter: CountFilter, controller: PlayerId): number {
  const map = derivedCharacteristics(state);
  const matching = selectMatching(
    state,
    state.battlefield,
    map,
    objectFilter({
      cardTypes: filter.cardTypes ?? null,
      subtypes: filter.subtypes ?? null,
      names: filter.names ?? null,
      controller,
    }),
  );
  let greatest = 0;
  for (const oid of matching) {
    const power = map.get(oid)?.power ?? 0;
    if (power > greatest) greatest = power;
  }
  return greatest;
}

/**
 * A printed quantity, resolved against the game as it stands.
 *
 * The evaluation point is the moment the effect applies, not the moment the
 * spell was cast or put on the stack: an effect that counts what an earlier
 * effect of the same spell did has to see that work, which is the whole shape
 * of "exile all creatures … then deal damage equal to the number exiled".
 *
 * `controller` is who the amount counts relative to. For `countMatching` it
 * is the caster, per `CountFilterSchema`'s "always you control" rule; for
 * `cardsInGraveyard` it resolves the `'you'` case — `@mtg/dsl`'s
 * `CardsInGraveyardSchema` docblock names this exact hand-off, since the
 * schema cannot carry a `PlayerId` without `@mtg/dsl` depending on
 * `@mtg/kernel`. `since` has no role for either: a graveyard's size and a
 * board count are both read fresh at the moment of evaluation, never a span
 * of the trace since resolution began the way `exiledThisResolution` reads
 * one (CR 611.2c — nothing continuous reaches a graveyard, so there is no
 * earlier value to diff against there either).
 */
export function evaluateAmount(
  trace: Trace,
  amount: PumpAmount,
  since: ResolutionMark,
  controller: PlayerId,
  before: ResolutionTally = NOTHING_TALLIED,
  sourceOid?: ObjectId,
  target?: Target | null,
): number {
  if (isLiteralAmount(amount)) return amount;
  switch (amount.kind) {
    case 'exiledThisResolution':
      return before.exiled + exiledSince(trace, since);
    case 'permanentsExiledThisResolution':
      return before.exiledPermanents + permanentsExiledSince(trace, since);
    case 'cardsShuffledFromGraveyardThisResolution':
      return (before.graveyardCardsShuffled ?? 0) + graveyardCardsShuffledSince(trace, since);
    case 'cardsInGraveyard':
      return graveyardMembers(trace.state, amount.whose === 'each' ? 'each' : controller).length;
    case 'countZoneCards':
      return countZoneCards(trace.state, controller, amount);
    case 'devotion': {
      const count = devotionAmount(trace.state, controller, amount.color);
      return 'negative' in amount ? -count : count;
    }
    case 'filteredCount': {
      const state = trace.state;
      const map = amount.zone === 'battlefield' ? derivedCharacteristics(state) : new Map();
      return filteredCountValue(
        { state, battlefield: state.battlefield, map },
        amount,
        controller,
        sourceOid,
      );
    }
    case 'controllerLifeTotal':
      return trace.state.players[controller].life;
    case 'countMatching':
      return countMatching(
        trace.state,
        amount.filter,
        amount.whose === 'each' ? null : controller,
        amount.excludeSource === true,
        sourceOid,
        amount.combat,
      );
    case 'countWithCounter':
      return countWithCounter(trace.state, amount.filter, amount.counters, controller);
    case 'countMatchingOpponent':
      // `opponentOf` is total in a two-player game, which is the whole of the
      // translation: the DSL says "your opponents" because that is what a card
      // prints, and this engine has exactly one of them.
      return countMatching(trace.state, amount.filter, opponentOf(controller));
    case 'landsWithSubtype':
      return countLandsWithSubtype(trace.state, amount.subtype, amount.whose === 'each' ? null : controller);
    case 'greatestPowerAmong':
      return greatestPowerAmong(trace.state, amount.among, controller);
    case 'damageDealtThisResolution':
      return before.damage + damageDealtSince(trace, since);
    case 'lifeLostThisResolution':
      return before.lifeLost + lifeLostSince(trace, since);
    case 'thatCreatureToughness':
      throw new Error(
        'that-creature-toughness amount resolved outside effect application; use ApplyContext.number',
      );
    case 'triggeringCreaturePower':
      throw new Error(
        'triggering-creature-power amount resolved outside effect application; use ApplyContext.number',
      );
    case 'triggeringCreatureToughness':
      throw new Error(
        'triggering-creature-toughness amount resolved outside effect application; use ApplyContext.number',
      );
    case 'triggeringDamageAmount':
      throw new Error('triggering-damage amount resolved outside trigger resolution planning');
    case 'paidSacrificePower':
      throw new Error(
        'paid-sacrifice-power amount resolved outside effect application; use ApplyContext.number',
      );
    case 'paidSacrificeToughness':
      throw new Error(
        'paid-sacrifice-toughness amount resolved outside effect application; use ApplyContext.number',
      );
    case 'paidDiscardManaValue':
      throw new Error(
        'paid-discard-mana-value amount resolved outside effect application; use ApplyContext.number',
      );
    case 'sacrificedPermanentPowerThisResolution':
      return Math.max(0, before.sacrificedPermanentPower ?? 0);
    case 'halfTargetLibraryRoundedDown':
      if (target === undefined || target === null || target.kind !== 'player') {
        throw new Error('half-target-library amount resolved without a player target');
      }
      return Math.floor(trace.state.players[target.player].library.length / 2);
    case 'revealedCardManaValueThisResolution': {
      const card = revealedCardSince(trace, since, controller);
      if (card === null || card.kind === 'land') return 0;
      return manaValue(card.manaCost);
    }
    case 'ratePer':
      // CR 609.2 in one multiplication. The count is read here, once, at the
      // moment the effect applies, and the number that leaves this function is
      // a plain integer with no memory of what it counted — which is exactly
      // what makes Mutilate's -1/-1 per Swamp stop moving when the Swamps do.
      // A rate that wanted to keep re-reading the board would not be an amount
      // at all; it would be `statBonusPer`, whose value the layer walk
      // recomputes on every pass.
      return amount.rate * evaluateAmount(trace, amount.each, since, controller, before, sourceOid, target);
    case 'chosenX':
      // The chosen X is a fact about the spell that is resolving, not about the
      // board `evaluateAmount` sees — it lives on the (already-popped)
      // `StackEntry` and is surfaced through `ApplyContext.number`, which
      // special-cases this kind before ever reaching here. A direct call
      // (outside effect application, e.g. from a policy that has no context)
      // is a caller bug, not a value this function can honestly produce.
      throw new Error('chosen-X amount resolved outside effect application; use ApplyContext.number');
    case 'triggeringSpellChosenColorCount':
      throw new Error('chosen-color count resolved outside trigger planning');
    case 'sourcePower':
      throw new Error('source power resolved outside effect application; use ApplyContext.number');
    default:
      return assertNever(amount, 'evaluateAmount');
  }
}

/**
 * How CR 608.2b rechecks one primitive's target as it resolves.
 *
 * A mode rather than a per-kind branch, because it is not a per-kind fact:
 * eleven of the thirteen primitives recheck identically, and the old `switch`
 * wrote them as an eleven-label arm that a twelfth primitive had to be added to
 * by hand. A new primitive now names an existing mode; only one that rechecks in
 * a genuinely new way adds a branch to `isTargetStillLegal`.
 */
type TargetRecheck =
  /** The printed targeting mode, plus the `distinct` rule where the slot asks. */
  | 'printedMode'
  /** Still on the stack and still a spell (CR 608.2b for a counter). */
  | 'spellOnStack'
  /** Nothing is targeted, so nothing can have become illegal. */
  | 'untargeted';

/** The one effect the union carries for a given kind. */
type EffectOf<K extends AnyEffectKind> = Extract<Effect, { readonly kind: K }>;

/** Everything one resolution needs that is not the effect itself. */
interface ApplyContext {
  readonly trace: Trace;
  readonly sourceOid: ObjectId;
  readonly controller: PlayerId;
  readonly target: Target | null;
  readonly since: ResolutionMark;
  /** The resolving spell's chosen X, or `null` for an ability or a fixed cost. */
  readonly x: number | null;
  /** Copiable characteristics when the resolving source is a spell copy. */
  readonly sourceCard?: Card;
  /** Source values retained solely for creating a delayed record. */
  readonly delayedSourceCard?: Card;
  /** Printed ability index retained from the stack object. */
  readonly sourceAbilityIndex?: number;
  /** Damage-relevant layer-6 values fixed before an ability source can leave. */
  readonly sourceCharacteristics?: SourceCharacteristics;
  /**
   * A printed quantity, resolved against the game as it stands at `trace`.
   *
   * `PumpAmount` rather than `Amount` because one slot in the vocabulary — the
   * pump's two stat deltas — also admits a rate, and a rate is resolved here
   * for the same reason every other computed amount is: this is the single
   * point at which a printed quantity becomes a number, and a caller that had
   * to reach past it would be reading the board on its own clock.
   */
  readonly number: (amount: PumpAmount) => number;
  /** Layer-derived LKI retained while the resolution plan still had the target. */
  readonly referentToughness?: number;
  /** Earlier legal player target whose hand is read live by a linked amount. */
  readonly referentPlayer?: PlayerId;
  /** Earlier creature target retained when a later scoped cohort excludes it. */
  readonly referentOid?: ObjectId;
  /**
   * Surviving members of a plural target slot. `undefined` for every ordinary
   * single-target or targetless effect; `target` stays `null` for a plural
   * slot regardless, so a row that does not read this field sees the
   * targetless case it already handles rather than a silently wrong single
   * target. Only effect kinds admitted by the DSL cardinality tables read it.
   */
  readonly multiTarget?: readonly Target[];
  /** Shares paired by index with `multiTarget` for divided-as-chosen damage. */
  readonly damageAllocation?: readonly number[];
  /** Source-linked exile retained by the trigger that is resolving. */
  readonly sourceLinkedExile?: readonly LinkedExileReference[];
  /** The resolving ability source incarnation that must still be current. */
  readonly sourceBattlefieldIncarnation?: number;
  /** The source incarnation fixed when the resolving ability entered the stack. */
  readonly sourceIncarnationAtStackCreation?: number;
}

/**
 * What the kernel does with one effect primitive: how its target is rechecked,
 * and what resolving it does to the game.
 *
 * One declaration per primitive rather than two `switch`es over the same
 * discriminant in this file, for the reason `@mtg/dsl`'s `counters.ts` gives at
 * its own `DECLARATIONS`. The two facts arrive together — a primitive that
 * targets is a primitive whose target is rechecked — and splitting them made
 * adding one two edits a reader had to know to make in two places.
 *
 * `recheck` is `printedMode` only where the effect has a printed target, and
 * that is stated in the type rather than in a comment: for a kind carrying no
 * `target`, the conditional below removes `printedMode` from what the row may
 * say, so `counterSpell` cannot claim the mode that would read a field it does
 * not have.
 */
interface EffectExecution<K extends AnyEffectKind = AnyEffectKind> {
  readonly recheck: K extends 'exileGraveyard'
    ? TargetRecheck
    : Extract<EffectOf<K>, { readonly target: TargetSpec }> extends never
      ? Exclude<TargetRecheck, 'printedMode'>
      : TargetRecheck;
  readonly apply: (effect: EffectOf<K>, ctx: ApplyContext) => Trace;
}

/** One layer-6 until-end-of-turn grant over a group fixed at resolution. */
function grantKeywordToGroupUntilEndOfTurn(
  trace: Trace,
  sourceOid: ObjectId,
  group: readonly ObjectId[],
  keyword: EffectOf<'grantKeywordUntilEndOfTurn'>['keyword'],
  removedKeywordAbility: EffectOf<'grantKeywordUntilEndOfTurn'>['removeKeywordAbility'],
): Trace {
  if (group.length === 0) return trace;
  const id = continuousEffectId(trace.state.nextId);
  const removed =
    removedKeywordAbility === undefined
      ? new Set<ObjectId>()
      : new Set(group.filter((oid) => hasKeywordAbility(trace.state, oid, removedKeywordAbility)));
  const grantsKeywordAbility = isGrantableKeywordAbilityKind(keyword);
  const continuousEffect: ContinuousEffect = {
    id,
    kind: 'abilityChange',
    layer: '6',
    affects: objectFilter({ oids: [...group] }),
    addKeywords: grantsKeywordAbility ? [] : [keyword],
    addKeywordAbilities: grantsKeywordAbility ? [{ kind: keyword }] : [],
    removeKeywords: [],
    removeKeywordAbilities: removedKeywordAbility === undefined ? [] : [{ kind: removedKeywordAbility }],
    addAbilities: [],
    prohibitActivation: false,
    removeAll: false,
    duration: 'endOfTurn',
    timestamp: trace.state.nextId,
    sourceOid,
    enabledWhile: null,
  };
  const state: GameState = {
    ...trace.state,
    nextId: trace.state.nextId + 1,
    continuous: [...trace.state.continuous, continuousEffect],
  };
  return group.reduce(
    (current, oid) => {
      const afterRemoval = removed.has(oid)
        ? emit(current, {
            type: 'keywordAbilityRemoved',
            id,
            targetOid: oid,
            keywordAbility: 'defender',
            layer: '6',
          })
        : current;
      return emit(afterRemoval, {
        type: 'keywordGranted',
        id,
        targetOid: oid,
        keyword,
        layer: '6',
      });
    },
    withState(trace, state),
  );
}

/**
 * Every primitive the kernel runs. Mapped over the whole union, so a primitive
 * added to `@mtg/dsl` that the kernel cannot run is a compile error here — the
 * co-design invariant, enforced by the type system exactly as the `assertNever`
 * defaults it replaces enforced it.
 */
export type EffectExecutionTable = { readonly [K in AnyEffectKind]: EffectExecution<K> };

/**
 * One row with the caller's kind unknown: the union of the rows, not
 * `EffectExecution<AnyEffectKind>`. `apply`'s parameter is contravariant, so the
 * widened row is a type no row satisfies. `recheck` reads straight off it.
 */
type EffectExecutionRow = EffectExecutionTable[AnyEffectKind];

type DamageReplacementTrigger = Extract<ReplacementEffect['trigger'], { readonly kind: 'damage' }>;

/** Registers one nondepleting CR 615 shield through the shared replacement pipeline. */
function addTurnLongDamagePrevention(ctx: ApplyContext, trigger: DamageReplacementTrigger): Trace {
  const state = ctx.trace.state;
  const shield: ReplacementEffect = {
    id: preventionEffectId(state.nextId),
    sourceOid: ctx.sourceOid,
    controller: ctx.controller,
    timestamp: state.nextId,
    duration: 'endOfTurn',
    selfReplacement: false,
    trigger,
    modification: { kind: 'preventDamage', amount: 'all' },
  };
  return withState(ctx.trace, {
    ...state,
    replacements: [...state.replacements, shield],
    nextId: state.nextId + 1,
  });
}

/** Adds one layer-2 control record and its matching replay event. */
function addControlEffect(
  ctx: ApplyContext,
  targetOid: ObjectId,
  controller: PlayerId,
  duration: 'endOfTurn' | 'whileSubjectRemains',
): Trace {
  const id = continuousEffectId(ctx.trace.state.nextId);
  const continuousEffect: ControlEffect = {
    id,
    kind: 'control',
    layer: '2',
    affects: objectFilter({ oids: [targetOid] }),
    controller,
    duration,
    timestamp: ctx.trace.state.nextId,
    sourceOid: ctx.sourceOid,
    enabledWhile: null,
  };
  const state: GameState = {
    ...ctx.trace.state,
    nextId: ctx.trace.state.nextId + 1,
    continuous: [...ctx.trace.state.continuous, continuousEffect],
  };
  return emit(withState(ctx.trace, state), {
    type: 'controlEffectAdded',
    id,
    targetOid,
    controller,
    layer: continuousEffect.layer,
  });
}

/** Adds one target-incarnation-bound layer-4 subtype and its replay record. */
function addSubtypeEffect(ctx: ApplyContext, targetOid: ObjectId, subtype: string): Trace {
  const id = continuousEffectId(ctx.trace.state.nextId);
  const continuousEffect: TypeChangeEffect = {
    id,
    kind: 'typeChange',
    layer: '4',
    affects: objectFilter({ oids: [targetOid] }),
    addTypes: [],
    removeTypes: [],
    addSubtypes: [subtype],
    removeAllSubtypes: false,
    duration: 'whileSubjectRemains',
    timestamp: ctx.trace.state.nextId,
    sourceOid: ctx.sourceOid,
    enabledWhile: null,
  };
  const state: GameState = {
    ...ctx.trace.state,
    nextId: ctx.trace.state.nextId + 1,
    continuous: [...ctx.trace.state.continuous, continuousEffect],
  };
  return emit(withState(ctx.trace, state), {
    type: 'subtypeAdded',
    id,
    targetOid,
    subtype,
    layer: continuousEffect.layer,
  });
}

/** Applies CR 701.12 to two live creature incarnations as one damage event. */
export function fightCreatures(trace: Trace, first: ObjectId, second: ObjectId): Trace {
  const state = trace.state;
  const bothFight =
    isOnBattlefield(state, first) &&
    isCreatureObject(state, first) &&
    isOnBattlefield(state, second) &&
    isCreatureObject(state, second);
  if (!bothFight) return trace;
  const dealt = damageInstance(
    state,
    first,
    controllerOf(state, first),
    { kind: 'permanent', oid: second },
    powerOf(state, first),
    true,
    undefined,
    undefined,
    lookupObject(state.objects, first)?.incarnation ?? 0,
  );
  const struckBack = damageInstance(
    state,
    second,
    controllerOf(state, second),
    { kind: 'permanent', oid: first },
    powerOf(state, second),
    true,
    undefined,
    undefined,
    lookupObject(state.objects, second)?.incarnation ?? 0,
  );
  const instances = [dealt, struckBack].filter((made): made is DamageInstance => made !== null);
  return instances.length === 0 ? trace : applyDamage(trace, instances);
}

export const EFFECT_EXECUTION: EffectExecutionTable = {
  dealDamage: {
    recheck: 'printedMode',
    // `scope` and `players` turn the same primitive into a sweeper, and this is
    // the one of the four that does *not* go through `overEffectScope`. CR
    // 120.3: damage one source deals to several objects and players at once is
    // dealt simultaneously, and `applyDamage` already takes a list precisely
    // so it can do that — it aggregates lifelink into one life gain and checks
    // protection per recipient. Looping one group or one instance at a time
    // would split one event into several and change the card.
    apply: (effect, ctx) => {
      const amount = ctx.number(effect.amount);
      const instance = (target: Target, targetAmount = amount): DamageInstance | null =>
        damageInstance(
          ctx.trace.state,
          ctx.sourceOid,
          ctx.controller,
          target,
          targetAmount,
          effect.preventable !== false,
          ctx.sourceCard,
          ctx.sourceCharacteristics,
          ctx.sourceIncarnationAtStackCreation,
          effect.exileDamagedCreatureIfItWouldDieThisTurn,
        );
      if (effect.eachScopedPermanentDealsToItsController === true) {
        if (effect.scope === undefined) return ctx.trace;
        const sources = scopedDamageGroup(
          ctx.trace.state,
          effect.scope,
          effect.scopeFilter,
          effect.additionalScopeFilter,
          ctx.target,
          ctx.controller,
        );
        const instances = sources
          .map((sourceOid) => {
            const object = tryObject(ctx.trace.state, sourceOid);
            if (object?.zone !== 'battlefield') return null;
            const controller = controllerOf(ctx.trace.state, sourceOid);
            return damageInstance(
              ctx.trace.state,
              sourceOid,
              controller,
              { kind: 'player', player: controller },
              amount,
              effect.preventable !== false,
              undefined,
              undefined,
              object.incarnation ?? 0,
            );
          })
          .filter((made): made is DamageInstance => made !== null);
        return instances.length === 0 ? ctx.trace : applyDamage(ctx.trace, instances);
      }
      if (effect.scope !== undefined || effect.players !== undefined) {
        const permanentOids =
          effect.scope === undefined
            ? []
            : scopedDamageGroup(
                ctx.trace.state,
                effect.scope,
                effect.scopeFilter,
                effect.additionalScopeFilter,
                ctx.target,
                ctx.controller,
              );
        const retained =
          effect.tapScopeGroup === true
            ? permanentOids.map((oid) => ({
                oid,
                incarnation: tryObject(ctx.trace.state, oid)?.incarnation ?? 0,
              }))
            : [];
        const permanentTargets = permanentOids.map((oid): Target => ({ kind: 'permanent', oid }));
        const playerTargets =
          effect.players === undefined
            ? []
            : playersInSweep(ctx.trace.state, effect.players, ctx.controller).map((player): Target => ({
                kind: 'player',
                player,
              }));
        const directTargets =
          effect.scope === 'targetAndPermanentsItsPlayerControls' && ctx.target !== null ? [ctx.target] : [];
        const scopedAmount = effect.scopeAmount === undefined ? amount : ctx.number(effect.scopeAmount);
        const instances = [
          ...directTargets.map((target) => instance(target, amount)),
          ...permanentTargets.map((target) => instance(target, scopedAmount)),
          ...playerTargets.map((target) => instance(target, amount)),
        ].filter((made): made is DamageInstance => made !== null);
        if (instances.length === 0) return ctx.trace;
        const damaged = applyDamage(ctx.trace, instances);
        if (retained.length === 0) return damaged;
        const pending = damaged.state.pendingDamagePrevention;
        return pending === undefined
          ? tapRetainedDamageCohort(damaged, retained)
          : withState(damaged, {
              ...damaged.state,
              pendingDamagePrevention: { ...pending, postDamageTaps: retained },
            });
      }
      if (ctx.multiTarget !== undefined) {
        if (ctx.multiTarget.length === 0) return ctx.trace;
        const amounts =
          effect.division?.kind === 'each'
            ? ctx.multiTarget.map(() => amount)
            : effect.division?.kind === 'evenlyRoundedDown'
              ? ctx.multiTarget.map(() => Math.floor(amount / ctx.multiTarget!.length))
              : (ctx.damageAllocation ?? []);
        const instances = ctx.multiTarget
          .map((target, index) => {
            const targetAmount = amounts[index];
            if (targetAmount === undefined) {
              throw new Error(`missing damage amount for plural target ${String(index)}`);
            }
            return instance(target, targetAmount);
          })
          .filter((made): made is DamageInstance => made !== null);
        return instances.length === 0 ? ctx.trace : applyDamage(ctx.trace, instances);
      }
      const target: Target | null =
        ctx.target ?? (effect.target.kind === 'noTarget' ? { kind: 'player', player: ctx.controller } : null);
      if (target === null) return ctx.trace;
      const single = instance(target);
      return single === null ? ctx.trace : applyDamage(ctx.trace, [single]);
    },
  },
  fight: {
    recheck: 'printedMode',
    // CR 701.12a: each creature deals damage equal to its power to the other.
    // Three things about that sentence are load-bearing here.
    //
    // Both, or neither (CR 701.12c). If either creature has left the
    // battlefield or has stopped being a creature by the time the effect would
    // happen, no damage is dealt at all — not "the survivor still swings". The
    // recheck above catches the *target* leaving, because a fight names one;
    // it cannot catch the *source* leaving, because the source is not a target
    // and nothing rechecks it. So this arm asks about both bodies itself.
    //
    // Simultaneously (CR 120.3). The two instances go to `applyDamage` in one
    // call rather than two, which is what makes a 2/2 and a 2/2 trade: state-
    // based actions are checked once, after both are marked, so each has been
    // dealt lethal damage when the check runs. Two calls would kill the target,
    // then look for a creature that is no longer there to deal damage back.
    //
    // Each source is itself. `damageInstance` reads deathtouch and lifelink off
    // the object dealing that instance, so the target's deathtouch kills the
    // source and the source's lifelink gains its own controller life, without
    // either being special-cased. A 0-power fighter deals no damage rather than
    // an instance of zero: `applyDamage` skips a non-positive amount.
    apply: (effect, ctx) => {
      const pair = isTargetedFight(effect) ? ctx.multiTarget : undefined;
      const sourceOid = pair === undefined ? ctx.sourceOid : permanentTarget(pair[0] ?? null);
      const oid = pair === undefined ? permanentTarget(ctx.target) : permanentTarget(pair[1] ?? null);
      if (sourceOid === null || oid === null || (pair !== undefined && pair.length !== 2)) return ctx.trace;
      return fightCreatures(ctx.trace, sourceOid, oid);
    },
  },
  destroyPermanent: {
    recheck: 'printedMode',
    // `scope` turns the same primitive into a one-sided wrath, through the same
    // per-member runner the scoped exile takes and for the same reason: each
    // body goes through `destroyPermanent` one at a time, so regeneration, the
    // `permanentDestroyed` event and every death trigger stay true of each
    // member without a second implementation of any of them. The members are
    // not targets (CR 115.1), so hexproof on a body is irrelevant here and the
    // one choice recorded for the whole sweep is which player it read.
    apply: (effect, ctx) => {
      if (effect.scope !== undefined) {
        return overEffectScope(
          ctx.trace,
          effect.scope,
          effect.scopeFilter,
          ctx.target,
          ctx.controller,
          (current, oid) => destroyPermanent(current, oid, 'destroyEffect'),
        );
      }
      const oid = permanentTarget(ctx.target);
      if (oid === null) return ctx.trace;
      if (effect.controllerLibraryFollowup === 'revealUntilLandToGraveyard') {
        const player = controllerOf(ctx.trace.state, oid);
        return revealUntilLandToGraveyard(destroyPermanent(ctx.trace, oid, 'destroyEffect'), player);
      }
      return destroyPermanent(ctx.trace, oid, 'destroyEffect');
    },
  },
  destroyAttachedPermanents: {
    recheck: 'printedMode',
    apply: (effect, ctx) => {
      const host = permanentTarget(ctx.target);
      if (host === null) return ctx.trace;
      const attached = ctx.trace.state.battlefield.filter((oid) => {
        const object = tryObject(ctx.trace.state, oid);
        return object?.attachedTo === host && satisfiesTargetFilter(ctx.trace.state, oid, effect.filter);
      });
      return departTogether(ctx.trace, (start) =>
        attached.reduce((current, oid) => destroyPermanent(current, oid, 'destroyEffect'), start),
      );
    },
  },
  exileTarget: {
    recheck: 'printedMode',
    // CR 701.20. `destroyPermanent` above with one word changed, and the word
    // is all of it: `moveObject` is the kernel's only zone-movement primitive,
    // its switches are already total over `ZoneId`, and CR 400.7's status
    // reset, the unattachment and `continuousEffectsExpired` come with it. No
    // `permanentDestroyed` event, because nothing was destroyed — exile is
    // reported by the `zoneChanged` the move emits.
    //
    // Two consequences are already right without being asked for. No death
    // trigger fires, because `selfDies` is derived from a battlefield-to-
    // graveyard move alone (`triggers.ts`), which is what makes this the answer
    // to a set built on dying being good. And an exiled token is not swept
    // again by the ceased-tokens state-based action, because exile is in that
    // sweep's skip list (`sba.ts`).
    //
    // `scope` turns the same primitive into a sweep. What changes is which
    // object the target names — the player rather than the permanent — and that
    // is why the group can be larger than one and can contain bodies a targeted
    // spell could not touch.
    apply: (effect, ctx) => {
      if (effect.scope !== undefined) {
        return overEffectScope(
          ctx.trace,
          effect.scope,
          effect.scopeFilter,
          ctx.target,
          ctx.controller,
          (current, oid) => moveObject(current, oid, 'exile'),
        );
      }
      if (effect.creatureBattlefieldOrGraveyard === true && ctx.multiTarget !== undefined) {
        const oids = ctx.multiTarget.flatMap((target) =>
          target.kind === 'permanent' || target.kind === 'card' ? [target.oid] : [],
        );
        const movedToExile = oids.reduce(
          (current, candidate) => moveObject(current, candidate, 'exile'),
          ctx.trace,
        );
        return linkExileToSource(movedToExile, ctx.sourceOid, ctx.sourceBattlefieldIncarnation, oids);
      }
      const oid = permanentTarget(ctx.target) ?? graveyardCardTarget(ctx.target);
      const before = oid === null ? undefined : tryObject(ctx.trace.state, oid);
      if (oid === null || before === undefined) return ctx.trace;
      if (effect.returnWhenSourceLeaves === true) {
        const source = tryObject(ctx.trace.state, ctx.sourceOid);
        // CR 610.3a: an already-ended duration never moves the target.
        if (
          ctx.sourceBattlefieldIncarnation === undefined ||
          source?.zone !== 'battlefield' ||
          (source.incarnation ?? 0) !== ctx.sourceBattlefieldIncarnation
        )
          return ctx.trace;
        const moved = moveObject(ctx.trace, oid, 'exile');
        const exile = tryObject(moved.state, oid);
        const incarnation = (before.incarnation ?? 0) + 1;
        if (exile?.zone !== 'exile' || exile.incarnation !== incarnation || exile.token) return moved;
        return withState(
          moved,
          updateObject(moved.state, source.oid, (current) => ({
            ...current,
            returnFromExileOnDeparture: [...(current.returnFromExileOnDeparture ?? []), { oid, incarnation }],
          })),
        );
      }
      const cohort =
        effect.sameNameCohort === undefined || before.zone !== 'battlefield'
          ? [oid]
          : (() => {
              const targetName = characteristicsOf(ctx.trace.state, oid).name;
              return ctx.trace.state.battlefield.filter(
                (candidate) => characteristicsOf(ctx.trace.state, candidate).name === targetName,
              );
            })();
      const movedToExile = cohort.reduce(
        (current, candidate) => moveObject(current, candidate, 'exile'),
        ctx.trace,
      );
      const moved =
        effect.linkToSource === true
          ? linkExileToSource(movedToExile, ctx.sourceOid, ctx.sourceBattlefieldIncarnation, cohort)
          : movedToExile;
      if (effect.returnAtNextEndStep === undefined) return moved;
      const exiled = tryObject(moved.state, oid);
      if (
        exiled === undefined ||
        exiled.zone !== 'exile' ||
        (exiled.incarnation ?? 0) !== (before.incarnation ?? 0) + 1
      ) {
        return moved;
      }
      const sourceCard =
        ctx.delayedSourceCard ?? ctx.sourceCard ?? tryObject(moved.state, ctx.sourceOid)?.card;
      if (sourceCard === undefined) return moved;
      const id = moved.state.nextId;
      const dueTurn =
        moved.state.turn.step === 'end' || moved.state.turn.step === 'cleanup'
          ? moved.state.turn.number + 1
          : moved.state.turn.number;
      const delayed = {
        id,
        sourceOid: ctx.sourceOid,
        sourceCard,
        sourceAbilityIndex: ctx.sourceAbilityIndex ?? 0,
        controller: ctx.controller,
        targetOid: oid,
        targetIncarnation: exiled.incarnation ?? 0,
        dueTurn,
        from: 'exile' as const,
        destination: 'battlefield' as const,
        tapped: true as const,
        under: 'owner' as const,
      };
      const scheduled = withState(moved, {
        ...moved.state,
        nextId: id + 1,
        delayedZoneChanges: [...(moved.state.delayedZoneChanges ?? []), delayed],
      });
      return emit(scheduled, {
        type: 'delayedZoneChangeScheduled',
        id,
        source: ctx.sourceOid,
        target: oid,
        targetIncarnation: delayed.targetIncarnation,
        dueTurn,
      });
    },
  },
  pumpUntilEndOfTurn: {
    recheck: 'printedMode',
    // `scope` turns the combat trick into Overrun, and this arm is the third
    // shape a sweep takes in this table — neither the per-member runner the
    // zone moves use nor the batched instance list damage uses, but **one**
    // continuous effect over a group.
    //
    // CR 609.2 is why it is one: an effect that affects a group affects the
    // group as it was when the spell resolved, so the members are read once and
    // frozen into the filter's `oids`. A creature that arrives later is not
    // pumped and a creature that leaves takes nothing with it, which is what a
    // per-member effect list would also give — but this way there is a single
    // timestamp, a single layer-7c entry and a single id for
    // `continuousEffectsExpired` to name at end of turn.
    //
    // The event stays one per affected object, because it is a narration event
    // ("X gets +3/+3 in layer 7c") and there is no wording for a group in the
    // replay log's schema. They share the effect's id, which is the truth: one
    // effect, several bodies.
    apply: (effect, ctx) => {
      const group = continuousEffectGroup(effect, ctx);
      if (group.length === 0) return ctx.trace;
      const id = continuousEffectId(ctx.trace.state.nextId);
      // CR 613.4c, layer 7c: modifies P/T without setting it. This is the one
      // continuous effect DSL v0 can emit, and it goes into the same list, in
      // the same layer, as every effect the kernel-level constructs in the
      // tests build — there is no second mechanism for it.
      const continuousEffect: ContinuousEffect = {
        id,
        kind: 'ptMod',
        layer: '7c',
        affects: objectFilter({ oids: [...group] }),
        power: ctx.number(effect.power),
        toughness: ctx.number(effect.toughness),
        duration: 'endOfTurn',
        timestamp: ctx.trace.state.nextId,
        sourceOid: ctx.sourceOid,
        // CR 611.2c: no DSL effect can print a condition on a pump; that is a
        // static ability's vocabulary (`enabledWhile`), not a resolved effect's.
        enabledWhile: null,
      };
      const state: GameState = {
        ...ctx.trace.state,
        nextId: ctx.trace.state.nextId + 1,
        continuous: [...ctx.trace.state.continuous, continuousEffect],
      };
      const pumped = group.reduce(
        (current, oid) =>
          emit(current, {
            type: 'continuousEffectAdded',
            id,
            targetOid: oid,
            power: continuousEffect.power,
            toughness: continuousEffect.toughness,
            layer: '7c',
          }),
        withState(ctx.trace, state),
      );
      // The keyword rider (`@mtg/dsl`'s `PUMP_KEYWORD_FIELD`), and it is a
      // second continuous effect rather than a wider first one: layer 6 and
      // layer 7c are different layers (CR 613.1f, CR 613.4c) and a
      // `ContinuousEffect` names exactly one. Two records, one resolution, one
      // chosen body — which is the whole of what the rider buys over writing a
      // pump and a grant side by side, since two *effects* would be two target
      // slots and two independently chosen creatures.
      //
      // Written over `group` rather than over `group[0]`, so the bodies the
      // keyword reaches are derived exactly once and cannot disagree with the
      // bodies the pump reached. The validator refuses the rider beside a
      // `scope`, so `group` is one body in every card that can reach here; this
      // arm does not restate that rule, because a kernel restating a
      // vocabulary rule is a second place for it to be wrong.
      const keyword = effect.keyword;
      if (keyword === undefined) return pumped;
      const keywordId = continuousEffectId(pumped.state.nextId);
      const granted: ContinuousEffect = {
        id: keywordId,
        kind: 'abilityChange',
        layer: '6',
        affects: objectFilter({ oids: [...group] }),
        addKeywords: [keyword],
        addKeywordAbilities: [],
        removeKeywords: [],
        removeKeywordAbilities: [],
        addAbilities: [],
        prohibitActivation: false,
        removeAll: false,
        duration: 'endOfTurn',
        timestamp: pumped.state.nextId,
        sourceOid: ctx.sourceOid,
        enabledWhile: null,
      };
      const withKeyword = withState(pumped, {
        ...pumped.state,
        nextId: pumped.state.nextId + 1,
        continuous: [...pumped.state.continuous, granted],
      });
      return group.reduce(
        (current, oid) =>
          emit(current, {
            type: 'keywordGranted',
            id: keywordId,
            targetOid: oid,
            keyword,
            layer: '6',
          }),
        withKeyword,
      );
    },
  },
  drawCards: {
    recheck: 'printedMode',
    // `players` turns the same primitive into Temple Bell: it names everybody at
    // the table instead of one player, so the target slot goes unread and the
    // seats are walked in APNAP order (CR 101.4). Order is not cosmetic here --
    // two players drawing off their own libraries is two `drawCards` calls
    // against one RNG stream, so a kernel that walked seat order rather than
    // turn order would deal different cards on an odd turn than on an even one.
    apply: (effect, ctx) => {
      const count = ctx.number(effect.count);
      if (effect.players === undefined) {
        if (ctx.multiTarget !== undefined) {
          const selected = new Set(
            ctx.multiTarget.flatMap((target) => (target.kind === 'player' ? [target.player] : [])),
          );
          return apnapOrder(ctx.trace.state)
            .filter((player) => selected.has(player))
            .reduce((current, player) => drawCards(current, player, count), ctx.trace);
        }
        return drawCards(ctx.trace, playerTarget(ctx.target, ctx.controller), count);
      }
      return playersInSweep(ctx.trace.state, effect.players, ctx.controller).reduce(
        (current, player) => drawCards(current, player, count),
        ctx.trace,
      );
    },
  },
  gainLife: {
    recheck: 'printedMode',
    apply: (effect, ctx) => {
      let amount: number;
      if (effect.amountFrom === 'thatPlayersHandSize') {
        if (ctx.referentPlayer === undefined) {
          throw new Error('that-player-hand-size gain resolved without a retained player');
        }
        amount = ctx.trace.state.players[ctx.referentPlayer].hand.length;
      } else {
        amount = ctx.number(effect.amount);
      }
      if (ctx.multiTarget !== undefined) {
        return ctx.multiTarget.reduce(
          (current, target) =>
            target.kind === 'player' ? gainLife(current, target.player, amount, false) : current,
          ctx.trace,
        );
      }
      return gainLife(ctx.trace, playerTarget(ctx.target, ctx.controller), amount, false);
    },
  },
  revealHand: {
    recheck: 'printedMode',
    // CR 701.16a: showing the cards is the whole effect, and it is over the
    // moment it is done. One event carrying what was shown, and no state — a
    // `revealed` flag would be a lasting property the rules do not have, and
    // `seatEvent` letting this through unredacted is what makes the reveal a
    // reveal rather than a note in one player's log.
    apply: (_effect, ctx) => {
      const { target, trace } = ctx;
      if (target === null || target.kind !== 'player') return trace;
      return emit(trace, {
        type: 'handRevealed',
        player: target.player,
        oids: [...trace.state.players[target.player].hand],
      });
    },
  },
  revealRandomCardFromHand: {
    recheck: 'printedMode',
    // The hand stays hidden except for the one oid carried by the reveal event.
    // An empty hand has no random outcome, so it advances neither state nor RNG.
    apply: (_effect, ctx) => {
      const { target, trace } = ctx;
      if (target === null || target.kind !== 'player') return trace;
      const hand = trace.state.players[target.player].hand;
      if (hand.length === 0) return trace;
      const [index, rng] = nextBelow(trace.state.rng, hand.length);
      const oid = hand[index];
      if (oid === undefined) throw new Error('random hand reveal selected outside the hand');
      const advanced = withState(trace, { ...trace.state, rng });
      return emit(advanced, { type: 'handRevealed', player: target.player, oids: [oid] });
    },
  },
  playRandomHandCardWithoutPayingManaCost: {
    recheck: 'printedMode',
    apply: () => {
      throw new Error(
        'playRandomHandCardWithoutPayingManaCost must be applied through the interruptible resolution runner',
      );
    },
  },
  // CR 701.19 is applied by the interruptible resolution runner, not by this
  // table — scrying involves a choice (order the top cards) that has to
  // suspend resolution and wait on a player, which `EFFECT_EXECUTION.apply`'s
  // synchronous `(effect, ctx) => Trace` signature cannot express. This row
  // exists so a `scry` primitive still type-checks against the table's total
  // map over `AnyEffectKind`; reaching `apply` here is a caller bug.
  scry: {
    recheck: 'untargeted',
    apply: () => {
      throw new Error('scry must be applied through the interruptible resolution runner');
    },
  },
  surveil: {
    recheck: 'untargeted',
    apply: () => {
      throw new Error('surveil must be applied through the interruptible resolution runner');
    },
  },
  counterSpell: {
    recheck: 'spellOnStack',
    // CR 706.11: a copy has no last known information and cannot go to a
    // graveyard, because a copy is never in any zone the game tracks (it just
    // ceases to exist when it leaves the stack). `copiedSpell` is how a copy
    // is told apart from a countered original at this point: the original
    // still resolves the ordinary way (moved to its owner's graveyard), the
    // copy is simply removed from the stack.
    apply: (effect, ctx) => {
      const { target, trace } = ctx;
      if (target === null || target.kind !== 'spell') return trace;
      if (effect.dealDamageToControllerEqualToSpellPower !== true) {
        return counterStackEntry(
          trace,
          target.oid,
          ctx.sourceOid,
          ctx.sourceCard ?? ctx.sourceOid,
          effect.destination ?? 'graveyard',
        );
      }
      const entry = trace.state.stack.find((candidate) => candidate.oid === target.oid);
      if (entry === undefined || entry.ability !== null) return trace;
      const power = characteristicsOf(trace.state, target.oid).power ?? 0;
      const countered = counterStackEntry(
        trace,
        target.oid,
        ctx.sourceOid,
        ctx.sourceCard ?? ctx.sourceOid,
        effect.destination ?? 'graveyard',
      );
      const instance = damageInstance(
        countered.state,
        ctx.sourceOid,
        ctx.controller,
        { kind: 'player', player: entry.controller },
        power,
        true,
        ctx.sourceCard,
        ctx.sourceCharacteristics,
        ctx.sourceIncarnationAtStackCreation,
      );
      return instance === null ? countered : applyDamage(countered, [instance]);
    },
  },
  changeSpellTargets: {
    recheck: 'spellOnStack',
    apply: () => {
      throw new Error('changeSpellTargets must be applied through the interruptible resolution runner');
    },
  },
  copySpell: {
    recheck: 'spellOnStack',
    apply: () => {
      throw new Error('copySpell must be applied through the interruptible resolution runner');
    },
  },
  copyNextInstantOrSorceryThisTurn: {
    recheck: 'untargeted',
    apply: (_effect, ctx) => {
      if (ctx.delayedSourceCard === undefined) return ctx.trace;
      const id = ctx.trace.state.nextId;
      const delayed = {
        id,
        sourceOid: ctx.sourceOid,
        sourceCard: ctx.delayedSourceCard,
        sourceAbilityIndex: ctx.sourceAbilityIndex ?? 0,
        controller: ctx.controller,
      };
      const scheduled = withState(ctx.trace, {
        ...ctx.trace.state,
        nextId: id + 1,
        delayedSpellCopies: [...(ctx.trace.state.delayedSpellCopies ?? []), delayed],
      });
      return emit(scheduled, {
        type: 'delayedSpellCopyScheduled',
        id,
        source: ctx.sourceOid,
        player: ctx.controller,
      });
    },
  },
  investigate: {
    recheck: 'untargeted',
    apply: (effect, ctx) => {
      let current = ctx.trace;
      for (let index = 0; index < effect.count; index += 1) {
        current = createToken(current, ctx.controller, CLUE_TOKEN);
      }
      return current;
    },
  },
  createToken: {
    recheck: 'untargeted',
    apply: (effect, ctx) => {
      let current = ctx.trace;
      const count = ctx.number(effect.count);
      const token =
        effect.token.creationPowerToughness === undefined
          ? effect.token
          : {
              ...effect.token,
              power: ctx.number(effect.token.creationPowerToughness),
              toughness: ctx.number(effect.token.creationPowerToughness),
            };
      const from = current.events.length;
      // A token prints the set of the card that made it (an ability's source,
      // or the spell itself, which is still an object while it resolves).
      const setCode = tryObject(current.state, ctx.sourceOid)?.card.set.code;
      for (let index = 0; index < count; index += 1) {
        current = createToken(current, ctx.controller, token, setCode);
      }
      // CR 603.6a, 603.10a: one effect's tokens enter together, so every
      // token's enters trigger sees all of its batchmates, as a card batch's do.
      const cohort = current.events
        .slice(from)
        .flatMap((event) => (event.type === 'tokenCreated' ? [event.oid] : []));
      return bindEntryBatchEventsToFinalState(current, from, cohort);
    },
  },
  createTokenCopyOfSelf: {
    recheck: 'untargeted',
    apply: (_effect, ctx) => {
      if (ctx.delayedSourceCard === undefined) {
        throw new Error('createTokenCopyOfSelf resolved without retained source copiable values');
      }
      return createCopiedToken(ctx.trace, ctx.controller, ctx.delayedSourceCard);
    },
  },
  createEmblem: {
    recheck: 'untargeted',
    apply: (effect, ctx) => {
      const id = emblemId(ctx.trace.state.nextId);
      const state: GameState = {
        ...ctx.trace.state,
        nextId: ctx.trace.state.nextId + 1,
        emblems: [...ctx.trace.state.emblems, { id, controller: ctx.controller, spec: effect.emblem }],
      };
      return emit(withState(ctx.trace, state), {
        type: 'emblemCreated',
        id,
        player: ctx.controller,
        name: effect.emblem.name,
      });
    },
  },
  tapPermanent: {
    recheck: 'printedMode',
    // "Tap all creatures target opponent controls", through the same runner the
    // scoped exile and the scoped destroy take. `tapObject` already no-ops on a
    // permanent that is tapped, so the sweep needs no arm for a board that is
    // half tapped already.
    //
    // The rider swaps the runner rather than adding a second pass, because the
    // hold has to reach a permanent the sweep found already tapped and a second
    // pass over the same scope would have to re-derive the group. `holdTapped`
    // is `tapObject` with that one difference and it says so.
    apply: (effect, ctx) => {
      const tap = effect.doesNotUntap === true ? holdTapped : tapObject;
      if (effect.scope !== undefined) {
        return overEffectScope(ctx.trace, effect.scope, effect.scopeFilter, ctx.target, ctx.controller, tap);
      }
      // A `TargetSpec.count` slot ("up to two target creatures", `mtg-kg44`)
      // resolves through `ctx.multiTarget` rather than `ctx.target`, which
      // `planResolution` leaves `null` for a counted slot — see
      // `ApplyContext.multiTarget`'s docblock. Each surviving member (CR
      // 608.2b already filtered these in `stack.ts`) is tapped in turn.
      if (ctx.multiTarget !== undefined) {
        let current = ctx.trace;
        for (const target of ctx.multiTarget) {
          if (target.kind === 'permanent') current = tap(current, target.oid);
        }
        return current;
      }
      const oid = permanentTarget(ctx.target);
      return oid === null ? ctx.trace : tap(ctx.trace, oid);
    },
  },
  returnToHand: {
    recheck: 'printedMode',
    apply: (effect, ctx) => {
      if (effect.scope !== undefined) {
        const { state } = ctx.trace;
        const group = scopedGroup(state, effect.scope, effect.scopeFilter, ctx.target, ctx.controller);
        const derived = effect.excludeSubtypes === undefined ? undefined : derivedCharacteristics(state);
        const members = group.filter((oid) => {
          if (effect.excludeSource && oid === ctx.sourceOid) return false;
          if (
            effect.withoutPlusOneCounter &&
            counterCount(getObject(state, oid).counters, 'plusOnePlusOne') > 0
          )
            return false;
          return !effect.excludeSubtypes?.some((subtype) => derived?.get(oid)?.subtypes.includes(subtype));
        });
        return departTogether(ctx.trace, (start) =>
          members.reduce((current, oid) => moveObject(current, oid, 'hand'), start),
        );
      }
      const { multiTarget } = ctx;
      if (multiTarget !== undefined) {
        return departTogether(ctx.trace, (start) =>
          multiTarget.reduce((current, target) => {
            const oid = permanentTarget(target);
            return oid === null ? current : moveObject(current, oid, 'hand');
          }, start),
        );
      }
      const oid = permanentTarget(ctx.target) ?? graveyardCardTarget(ctx.target);
      if (oid === null || tryObject(ctx.trace.state, oid) === undefined) return ctx.trace;
      return moveObject(ctx.trace, oid, 'hand');
    },
  },
  moveSourceLinkedExile: {
    recheck: 'untargeted',
    apply: (effect, ctx) => moveLinkedExile(ctx.trace, ctx.sourceLinkedExile ?? [], effect.destination),
  },
  millCards: {
    recheck: 'printedMode',
    apply: (effect, ctx) =>
      millCards(ctx.trace, playerTarget(ctx.target, ctx.controller), ctx.number(effect.count)),
  },
  putCounters: {
    recheck: 'printedMode',
    // `scope` turns the same primitive into a sweeper, exactly as it does one
    // row up on `exileTarget`: unscoped it counts out counters onto the
    // permanent it named, scoped it reads a group off the *player* it named or
    // off a region of the board and does the same thing to every member.
    // `placeCounters` is one function rather than an inlined body and a loop, so
    // the group arm cannot drift from the single arm in what it does to an
    // object or in what it reports.
    //
    // The `scopeFilter` is passed through rather than dropped, which is what
    // makes Steel Overseer's own board readable at all: `permanentsYouControl`
    // names the region and the filter names the bodies, and an `undefined` here
    // would put a +1/+1 counter on every land the caster controls.
    //
    // The optional keyword rider consumes this same frozen group rather than
    // deriving the board a second time. That is Ajani's “those creatures”:
    // counters persist, the keyword expires, and neither follows a later
    // entrant or a new incarnation of a member that left.
    apply: (effect, ctx) => {
      const count = ctx.number(effect.count);
      if (count <= 0) return ctx.trace;
      const targetOid = permanentTarget(ctx.target);
      if (effect.timing === 'nextEndStep') {
        if (
          targetOid === null ||
          ctx.sourceIncarnationAtStackCreation === undefined ||
          ctx.delayedSourceCard === undefined
        ) {
          return ctx.trace;
        }
        const target = tryObject(ctx.trace.state, targetOid);
        if (
          target?.zone !== 'battlefield' ||
          (target.incarnation ?? 0) !== ctx.sourceIncarnationAtStackCreation
        ) {
          return ctx.trace;
        }
        const id = ctx.trace.state.nextId;
        const dueTurn =
          ctx.trace.state.turn.step === 'end' || ctx.trace.state.turn.step === 'cleanup'
            ? ctx.trace.state.turn.number + 1
            : ctx.trace.state.turn.number;
        const delayed = {
          id,
          sourceOid: ctx.sourceOid,
          sourceCard: ctx.delayedSourceCard,
          sourceAbilityIndex: ctx.sourceAbilityIndex ?? 0,
          controller: ctx.controller,
          targetOid,
          targetIncarnation: target.incarnation ?? 0,
          dueTurn,
          counter: effect.counter,
          count,
        };
        const scheduled = withState(ctx.trace, {
          ...ctx.trace.state,
          nextId: id + 1,
          delayedCounterPlacements: [...(ctx.trace.state.delayedCounterPlacements ?? []), delayed],
        });
        return emit(scheduled, {
          type: 'delayedCounterPlacementScheduled',
          id,
          source: ctx.sourceOid,
          target: targetOid,
          targetIncarnation: delayed.targetIncarnation,
          dueTurn,
          counter: effect.counter,
          count,
        });
      }
      const group =
        effect.scope === undefined
          ? targetOid === null
            ? []
            : [targetOid]
          : scopedGroup(ctx.trace.state, effect.scope, effect.scopeFilter, ctx.target, ctx.controller);
      const recipientColor = effect.recipientCondition?.color;
      const eligible =
        recipientColor === undefined
          ? group
          : group.filter((oid) => characteristicsOf(ctx.trace.state, oid).colors.includes(recipientColor));
      const withCounters = eligible.reduce(
        (current, oid) => placeCounters(current, oid, effect.counter, count),
        ctx.trace,
      );
      return effect.keyword === undefined
        ? withCounters
        : grantKeywordToGroupUntilEndOfTurn(withCounters, ctx.sourceOid, eligible, effect.keyword, undefined);
    },
  },
  petrifyCreature: {
    recheck: 'printedMode',
    apply: (_effect, ctx) => {
      const oid = permanentTarget(ctx.target);
      if (oid === null) return ctx.trace;
      const marked = placeCounters(ctx.trace, oid, 'petrification', 1);
      const object = tryObject(marked.state, oid);
      if (object?.zone !== 'battlefield') return marked;
      const timestamp = marked.state.nextId;
      const common = {
        timestamp,
        sourceOid: ctx.sourceOid,
        duration: 'whileSubjectRemains' as const,
        affects: onlyObject(oid),
        enabledWhile: null,
      };
      const effects: readonly ContinuousEffect[] = [
        {
          ...common,
          id: continuousEffectId(timestamp),
          kind: 'typeChange',
          layer: '4',
          addTypes: ['artifact'],
          removeTypes: [],
          addSubtypes: [],
          removeAllSubtypes: false,
        },
        {
          ...common,
          id: continuousEffectId(timestamp + 1),
          kind: 'colorChange',
          layer: '5',
          setColors: [],
          addColors: [],
        },
        {
          ...common,
          id: continuousEffectId(timestamp + 2),
          kind: 'abilityChange',
          layer: '6',
          addKeywords: [],
          removeKeywords: [],
          addKeywordAbilities: [{ kind: 'defender' }],
          removeKeywordAbilities: [],
          addAbilities: [],
          prohibitActivation: true,
          removeAll: false,
        },
      ];
      return withState(marked, {
        ...marked.state,
        nextId: timestamp + effects.length,
        continuous: [...marked.state.continuous, ...effects],
      });
    },
  },
  doubleSourceCounters: {
    recheck: 'untargeted',
    apply: (effect, ctx) => {
      const source = tryObject(ctx.trace.state, ctx.sourceOid);
      const expectedIncarnation = ctx.sourceIncarnationAtStackCreation;
      if (
        expectedIncarnation === undefined ||
        source?.zone !== 'battlefield' ||
        (source.incarnation ?? 0) !== expectedIncarnation
      ) {
        return ctx.trace;
      }
      return placeCounters(
        ctx.trace,
        ctx.sourceOid,
        effect.counter,
        counterCount(source.counters, effect.counter),
      );
    },
  },
  regeneratePermanent: {
    recheck: 'printedMode',
    apply: (effect, ctx) => {
      if (effect.scope !== undefined) {
        return overEffectScope(
          ctx.trace,
          effect.scope,
          effect.scopeFilter,
          ctx.target,
          ctx.controller,
          (current, oid) => createRegenerationShield(current, oid, controllerOf(current.state, oid)),
        );
      }
      const oid = permanentTarget(ctx.target);
      if (oid === null) return ctx.trace;
      return createRegenerationShield(ctx.trace, oid, controllerOf(ctx.trace.state, oid));
    },
  },
  returnFromGraveyard: {
    recheck: 'printedMode',
    // CR 400.7: each card leaves the graveyard and arrives on the battlefield as
    // a *new object*, and `moveObject` is what makes that true rather than
    // anything written here — it resets status, clears damage and counters,
    // marks the arrival summoning-sick and mints the arrival its enter-the-
    // battlefield triggers fire from. It is also what decides whose the creature
    // is: absent `control`, a card sitting in a graveyard is controlled by its
    // owner and `moveObject` carries that controller onto the battlefield.
    // `control: 'you'` is the explicit exception used by effects that raise an
    // opponent's card under the resolving controller while preserving owner.
    //
    // The identity consequence is the one worth naming out loud, because
    // something outside the kernel reads it: an object's *copy number* is fixed
    // when the object comes into existence, and `@mtg/ui` paints a basic land's
    // illustration off it. A reanimated card is a new object with a new copy
    // number, which is the same answer CR 400.7 gives and the same answer a
    // replay of the game will give again.
    //
    // The `'hand'` arm is the same move with the destination changed, and the
    // CR 400.7 sentence above is why it needs no other difference: a card that
    // arrives in a hand is a new object there too, and every consequence the
    // battlefield arm spells out is `moveObject`'s rather than this row's.
    apply: (effect, ctx) => {
      if (effect.fromBattlefieldThisTurn === true) {
        const cohort = ctx.trace.state.turn.battlefieldToGraveyardThisTurn.filter((entry) => {
          const object = tryObject(ctx.trace.state, entry.oid);
          return (
            object?.zone === 'graveyard' &&
            object.owner === ctx.controller &&
            object.token === false &&
            (object.incarnation ?? 0) === entry.incarnation &&
            isPermanentCard(object.card)
          );
        });
        return moveObjectsToBattlefieldSimultaneously(
          ctx.trace,
          cohort.map((entry) => ({ oid: entry.oid })),
        );
      }
      if (effect.scope === undefined) {
        const oid = graveyardCardTarget(ctx.target);
        if (oid === null) return ctx.trace;
        const moved = moveObject(
          ctx.trace,
          oid,
          effect.destination === 'hand' ? 'hand' : 'battlefield',
          effect.control === 'you' ? { controller: ctx.controller } : {},
        );
        return grantOnGraveyardArrival(moved, oid, effect.alsoBecomes, ctx.sourceOid);
      }
      return overEffectScope(ctx.trace, effect.scope, undefined, ctx.target, ctx.controller, (current, oid) =>
        moveObject(
          current,
          oid,
          effect.destination === 'hand' ? 'hand' : 'battlefield',
          effect.control === 'you' ? { controller: ctx.controller } : {},
        ),
      );
    },
  },
  addMana: {
    recheck: 'untargeted',
    // The mana goes to `ctx.controller`, which is the ability's controller for
    // an activation and the caster for a ritual — CR 106.4's pool is per
    // player, and "add mana to target player's pool" is not a sentence Magic
    // prints, so there is no target to recheck.
    //
    // Fixed bundles have one mana per printed pip. All other resolving mana
    // effects have one color: `activateManaSource` narrows a choice before
    // calling `applyEffect`, and a resolving spell cannot offer a choice.
    //
    // No tap here. A ritual has nothing to turn sideways, and an ability's
    // source was tapped as its cost was paid; `addManaToPool` is the half of
    // `produceMana` that is only the mana, split out for exactly this.
    apply: (effect, ctx) => {
      if (effect.distribution === 'fixed') {
        return effect.produces.reduce(
          (trace, color) => addManaToPool(trace, ctx.controller, ctx.sourceOid, color, 1),
          ctx.trace,
        );
      }
      const color = effect.produces[0];
      if (color === undefined) return ctx.trace;
      const amount = ctx.number(effect.amount);
      if (amount <= 0) return ctx.trace;
      return addManaToPool(ctx.trace, ctx.controller, ctx.sourceOid, color, amount);
    },
  },
  shuffleLibrary: {
    recheck: 'untargeted',
    // The one shuffle primitive, which is what keeps a game reproducible from
    // its seed: `shuffleLibrary` draws from `GameState.rng` and puts the
    // advanced generator back, so the shuffle is part of the position rather
    // than something that happened to it (`zones.ts` and `rng.ts` argue it).
    apply: (_effect, ctx) => shuffleLibrary(ctx.trace, ctx.controller),
  },
  revealTopCards: {
    recheck: 'untargeted',
    // Untargeted for the reason the DSL factory gives — it is always the
    // controller's own library — and `ctx.controller` is where that word comes
    // from, the same place `shuffleLibrary` above reads it.
    apply: (effect, ctx) => revealTopCards(ctx.trace, ctx.controller, effect.count),
  },
  revealTopCardToHand: {
    recheck: 'untargeted',
    apply: (_effect, ctx) => revealTopCardToHand(ctx.trace, ctx.controller),
  },
  revealUntilCreatureCards: {
    recheck: 'untargeted',
    apply: (effect, ctx) => revealUntilCreatureCards(ctx.trace, ctx.controller, ctx.number(effect.count)),
  },
  putOnLibrary: {
    recheck: 'printedMode',
    apply: (effect, ctx) => {
      const oid = permanentTarget(ctx.target) ?? graveyardCardTarget(ctx.target);
      if (oid === null || tryObject(ctx.trace.state, oid) === undefined) return ctx.trace;
      return putOnLibrary(ctx.trace, oid, effect.position);
    },
  },
  putSourceAndTargetOnOwnersLibrariesThenShuffle: {
    recheck: 'printedMode',
    apply: (_effect, ctx) => {
      const target = permanentTarget(ctx.target);
      if (target === null) return ctx.trace;
      const source = tryObject(ctx.trace.state, ctx.sourceOid);
      const sourceIsCurrent =
        ctx.sourceBattlefieldIncarnation !== undefined &&
        source?.zone === 'battlefield' &&
        (source.incarnation ?? 0) === ctx.sourceBattlefieldIncarnation;
      return putObjectsOnOwnersLibrariesThenShuffle(ctx.trace, [
        ...(sourceIsCurrent ? [ctx.sourceOid] : []),
        target,
      ]);
    },
  },
  exileGraveyard: {
    recheck: 'printedMode',
    // `'each'` is two calls rather than one pass over a merged list, because a
    // graveyard is a per-player array and merging them would invent an order
    // between two seats that no rule states. Owner order — this player, then
    // the other — is the order `players` is in, which is derived from the
    // position and therefore reproduces on replay.
    apply: (effect, ctx) => {
      if (hasTarget(effect)) return exileGraveyard(ctx.trace, playerTarget(ctx.target, ctx.controller));
      const opponent = opponentOf(ctx.controller);
      if (effect.whose === 'you') return exileGraveyard(ctx.trace, ctx.controller);
      if (effect.whose === 'opponent') return exileGraveyard(ctx.trace, opponent);
      return exileGraveyard(exileGraveyard(ctx.trace, ctx.controller), opponent);
    },
  },
  shuffleGraveyardIntoLibrary: {
    recheck: 'untargeted',
    // The source is looked up rather than assumed to still be on the
    // battlefield: an ability whose cost sacrificed its own permanent resolves
    // with the object already in a graveyard, and Elixir's does not, so the one
    // thing this may not do is decide where the source is. `tryObject` returns
    // undefined for an object that has stopped existing at all — a token that
    // paid a cost and left as a state-based action — and the effect then does
    // the graveyard half alone rather than throwing on a card that printed a
    // legal sentence.
    apply: (effect, ctx) => {
      const extra =
        effect.includeSelf === true && tryObject(ctx.trace.state, ctx.sourceOid) !== undefined
          ? ctx.sourceOid
          : null;
      return shuffleGraveyardIntoLibrary(ctx.trace, ctx.controller, extra);
    },
  },
  // CR 701.19 is applied by the interruptible resolution runner for `scry`'s
  // stated reason, one row of this table over: choosing which card a search
  // finds is a decision a player owes mid-resolution, and
  // `EFFECT_EXECUTION.apply`'s synchronous `(effect, ctx) => Trace` signature
  // has nowhere to put a question. This row exists so the primitive still
  // type-checks against the table's total map over `AnyEffectKind`; reaching
  // `apply` here is a caller bug.
  searchLibrary: {
    recheck: 'untargeted',
    apply: () => {
      throw new Error('searchLibrary must be applied through the interruptible resolution runner');
    },
  },
  // Its first zone move supplies a dynamic filter and its second half asks the
  // searching player a CR 701.23b question, so this reaches the interruptible
  // runner before the synchronous table for the same reason `searchLibrary`
  // does. The target remains a printed target and is rechecked normally.
  exileNonbasicGraveyardAndMatchingLibrary: {
    recheck: 'printedMode',
    apply: () => {
      throw new Error('linked graveyard/library search reached synchronous effect execution');
    },
  },
  eachPlayerNamesCardThenRevealsTop: {
    recheck: 'untargeted',
    apply: () => {
      throw new Error('card-name choice reached synchronous effect execution');
    },
  },
  nameNonlandCardAndExileMatchingOpponentZones: {
    recheck: 'printedMode',
    apply: () => {
      throw new Error('named opponent-zone exile reached synchronous effect execution');
    },
  },
  // CR 701.8's two discards are applied by the interruptible resolution runner
  // for the reason the two rows above give, with one addition: the choice is
  // owed by a seat that is not always the resolution's controller.
  // `chooseDiscard` asks the controller about the *opponent's* hand, so the
  // question cannot even be phrased inside `EFFECT_EXECUTION.apply`, whose
  // `ctx` names one controller and one target and has nowhere to put the
  // asymmetry. Both rows recheck `printedMode` rather than `untargeted`,
  // because unlike a scry or a search these effects do name a target and CR
  // 115.7 must be able to find it illegal — a discard whose player has left the
  // game does nothing, and `applyResolutionEffects` reads that as a null
  // target and moves on. Reaching `apply` here is a caller bug.
  discardCards: {
    recheck: 'printedMode',
    apply: () => {
      throw new Error('discardCards must be applied through the interruptible resolution runner');
    },
  },
  chooseDiscard: {
    recheck: 'printedMode',
    apply: () => {
      throw new Error('chooseDiscard must be applied through the interruptible resolution runner');
    },
  },
  chooseFromRevealedHand: {
    recheck: 'printedMode',
    apply: () => {
      throw new Error('chooseFromRevealedHand must be applied through the interruptible resolution runner');
    },
  },
  chooseFromHand: {
    recheck: 'untargeted',
    apply: () => {
      throw new Error('chooseFromHand must be applied through the interruptible resolution runner');
    },
  },
  // CR 701.17's edict, applied by the interruptible resolution runner for
  // `discardCards`' exact reason one row up: which of the target player's own
  // creatures leaves is that player's choice (CR 601.2h's converse), never the
  // caster's, so the question cannot be answered inside `EFFECT_EXECUTION`'s
  // synchronous `(effect, ctx) => Trace` signature. `recheck: 'printedMode'`
  // for the identical reason `discardCards` reads it rather than
  // `'untargeted'`: this effect does name a target, and CR 115.7 must be able
  // to find it illegal — a card whose named player has left the game
  // sacrifices nothing. Reaching `apply` here is a caller bug.
  sacrificePermanent: {
    recheck: 'printedMode',
    apply: () => {
      throw new Error('sacrificePermanent must be applied through the interruptible resolution runner');
    },
  },
  // Life loss, and the reason it is not `dealDamage` with a smaller table row:
  // damage is prevented, redirected, doubled, marked until cleanup and stopped
  // by protection, and a drain is none of those (CR 119.3). `life.ts` says the
  // rest.
  //
  // `players` is Howling Banshee, and it is `drawCards`' arm exactly: the loss
  // names everybody at the table instead of one seat, so the target slot goes
  // unread and `playersInSweep` walks APNAP order (CR 101.4). Order costs
  // nothing to observe here — no life loss reads a library — but it is the
  // order the rules put these in, and a state-based check between the two
  // losses is what makes it observable the day one of the seats is at 3.
  loseLife: {
    recheck: 'printedMode',
    apply: (effect, ctx) => {
      if (effect.players === undefined) {
        const player = playerTarget(ctx.target, ctx.controller);
        const amount =
          effect.amountFrom === 'triggeringPlayerLifeHalfRoundedUp'
            ? Math.ceil(ctx.trace.state.players[player].life / 2)
            : ctx.number(effect.amount);
        return loseLife(ctx.trace, player, amount);
      }
      const amount = ctx.number(effect.amount);
      return playersInSweep(ctx.trace.state, effect.players, ctx.controller).reduce(
        (current, player) => loseLife(current, player, amount),
        ctx.trace,
      );
    },
  },
  // CR 118.5. Untargeted: absence names the controller and a scope walks APNAP.
  setLife: {
    recheck: 'untargeted',
    apply: (effect, ctx) => {
      const amount = ctx.number(effect.amount);
      if (effect.players === undefined) return setLife(ctx.trace, ctx.controller, amount);
      return playersInSweep(ctx.trace.state, effect.players, ctx.controller).reduce(
        (current, player) => setLife(current, player, amount),
        ctx.trace,
      );
    },
  },
  loseGame: {
    recheck: 'printedMode',
    apply: (_effect, ctx) => {
      const player = playerTarget(ctx.target, ctx.controller);
      return canPlayerLoseGame(ctx.trace.state, player)
        ? endGameWith(ctx.trace, opponentOf(player), player, 'spellOrAbility')
        : ctx.trace;
    },
  },
  winGame: {
    recheck: 'untargeted',
    apply: (_effect, ctx) =>
      canPlayerWinGame(ctx.trace.state, ctx.controller)
        ? endGameWith(ctx.trace, ctx.controller, opponentOf(ctx.controller), 'spellOrAbility')
        : ctx.trace,
  },
  // Fog (CR 615.1), and the whole of it is one registered replacement effect.
  //
  // Every field of the trigger is the "any" null except `combatOnly`, because
  // the printed card filters nothing else: all combat damage, whoever deals it
  // and whoever it is dealt to. `duration: 'endOfTurn'` is what makes "this
  // turn" true — `cleanupTurnEffects` (`turn.ts`) already sweeps replacements
  // by that duration, so this row registers a shield and nothing has to
  // remember to take it down.
  //
  // `preventDamage` with `amount: 'all'` rather than a pool: `consume`
  // (`replacement.ts`) retires a numeric shield once it is spent, and a Fog is
  // not spent by the first creature through — it stops the whole combat damage
  // step and the second one too.
  preventCombatDamage: {
    recheck: 'untargeted',
    apply: (_effect, ctx) =>
      addTurnLongDamagePrevention(ctx, {
        kind: 'damage',
        toPlayer: null,
        toPermanent: null,
        toController: null,
        toPermanentCardType: null,
        fromSource: null,
        fromSpellSource: null,
        combatOnly: true,
      }),
  },
  // Druid's Deliverance is Fog's one-sided sibling. `toPlayer` fixes the
  // resolving controller as the only recipient, while `combatOnly` preserves
  // the printed restriction and leaves damage to permanents and noncombat
  // damage untouched. The effect targets nothing: the controller is carried
  // by the resolving stack entry rather than chosen when the spell is cast.
  preventCombatDamageToYou: {
    recheck: 'untargeted',
    apply: (_effect, ctx) =>
      addTurnLongDamagePrevention(ctx, {
        kind: 'damage',
        toPlayer: ctx.controller,
        toPermanent: null,
        toController: null,
        toPermanentCardType: null,
        fromSource: null,
        fromSpellSource: null,
        combatOnly: true,
      }),
  },
  detainPermanent: {
    recheck: 'printedMode',
    apply: (_effect, ctx) => {
      const targets = ctx.multiTarget ?? (ctx.target === null ? [] : [ctx.target]);
      return targets.reduce((current, target) => {
        const subject = permanentTarget(target);
        return subject === null
          ? current
          : withState(current, detainPermanent(current.state, ctx.sourceOid, subject, ctx.controller));
      }, ctx.trace);
    },
  },
  // Dawn Charm's first mode, and the row above with two fields swapped rather
  // than a new primitive. `toPermanent` names the target's own object id
  // instead of `preventCombatDamage`'s `null`, so `triggerMatches` only ever
  // fires the shield for damage aimed at this one object — an object id that
  // has since left the battlefield matches nothing, so a creature that dies
  // mid-turn takes its own shield down with it, nothing here has to notice.
  // `combatOnly: false` is the other swap: the printed line says "all damage",
  // not "all combat damage", so a burn spell is stopped exactly as a blocker's
  // damage would be. `recheck: 'printedMode'` (CR 608.2b) rather than
  // `preventCombatDamage`'s `untargeted`, because this row has a target to
  // recheck and the others beside it that do (`destroyPermanent`,
  // `exileTarget`) all read the same way.
  preventAllDamageToTarget: {
    recheck: 'printedMode',
    apply: (_effect, ctx) => {
      const oid = permanentTarget(ctx.target);
      if (oid === null) return ctx.trace;
      return addTurnLongDamagePrevention(ctx, {
        kind: 'damage',
        toPlayer: null,
        toPermanent: oid,
        toController: null,
        toPermanentCardType: null,
        fromSource: null,
        fromSpellSource: null,
        combatOnly: false,
      });
    },
  },
  chooseBlockersThisCombat: {
    recheck: 'untargeted',
    apply: (_effect, ctx) =>
      withState(ctx.trace, {
        ...ctx.trace.state,
        combat: { ...ctx.trace.state.combat, blockDeclarationAuthority: ctx.controller },
      }),
  },
  // Safe Passage's state-aware sibling to the two shields above. One
  // replacement record covers both printed recipients: `toController` matches
  // the protected player directly and resolves the controller of a permanent
  // when damage would be dealt; the card-type field narrows only that permanent
  // half to creatures. No object list is frozen at resolution, so a later
  // control change moves a creature into or out of the shield exactly when the
  // continuous prevention effect says it should.
  preventAllDamageToYouAndCreaturesYouControl: {
    recheck: 'untargeted',
    apply: (_effect, ctx) =>
      addTurnLongDamagePrevention(ctx, {
        kind: 'damage',
        toPlayer: null,
        toPermanent: null,
        toController: ctx.controller,
        toPermanentCardType: 'creature',
        fromSource: null,
        fromSpellSource: null,
        combatOnly: false,
      }),
  },
  // Vengeful Archon's numeric CR 615 shield. The target is rechecked while
  // the activation resolves and then retained on the replacement record; the
  // prevention recipient is the activating player, not that target. X=0
  // installs nothing, while a positive pool is consumed by the shared
  // replacement pipeline across as many later damage events as it reaches.
  preventNextDamageToYouAndRetaliate: {
    recheck: 'printedMode',
    apply: (effect, ctx) => {
      const amount = ctx.number(effect.amount);
      const plainShield = effect.target.kind === 'noTarget';
      if (amount <= 0) return ctx.trace;
      const state = ctx.trace.state;
      const source = tryObject(state, ctx.sourceOid);
      let followUp: ReplacementEffect['damageReplacementFollowUp'];
      if (!plainShield) {
        const chosen = ctx.target;
        if (chosen === null || chosen.kind === 'spell') return ctx.trace;
        const target = chosen.kind === 'permanent' ? tryObject(state, chosen.oid) : undefined;
        if (chosen.kind === 'permanent' && target === undefined) return ctx.trace;
        followUp =
          chosen.kind === 'player'
            ? {
                kind: 'dealDamage',
                target: { kind: 'player', player: chosen.player },
                sourceBattlefieldIncarnation:
                  ctx.sourceIncarnationAtStackCreation ?? source?.incarnation ?? 0,
                amountFrom: 'preventedDamage',
              }
            : {
                kind: 'dealDamage',
                target: { kind: 'permanent', oid: chosen.oid },
                sourceBattlefieldIncarnation:
                  ctx.sourceIncarnationAtStackCreation ?? source?.incarnation ?? 0,
                amountFrom: 'preventedDamage',
                targetBattlefieldIncarnation: target?.incarnation ?? 0,
              };
      }
      const shield: ReplacementEffect = {
        id: preventionEffectId(state.nextId),
        sourceOid: ctx.sourceOid,
        controller: ctx.controller,
        timestamp: state.nextId,
        duration: 'endOfTurn',
        selfReplacement: false,
        trigger: {
          kind: 'damage',
          toPlayer: ctx.controller,
          toPermanent: null,
          toController: null,
          toPermanentCardType: null,
          fromSource: null,
          fromSpellSource: null,
          combatOnly: false,
        },
        modification: { kind: 'preventDamage', amount },
        ...(followUp === undefined ? {} : { damageReplacementFollowUp: followUp }),
      };
      return withState(ctx.trace, {
        ...state,
        replacements: [...state.replacements, shield],
        nextId: state.nextId + 1,
      });
    },
  },
  // Silence changes whether a player may begin casting; it does not touch a
  // spell already on the stack. Store the affected seats at resolution so the
  // rule survives the source spell moving to the graveyard and so a later
  // control change cannot rewrite who the printed "your opponents" named.
  // The d20 draws from the game RNG only here, and loot-box.ts owns the tier
  // table and the natural-1 popularity, so this row only creates the token the
  // roll picked.
  rollForLootBox: {
    recheck: 'untargeted',
    apply: (effect, ctx) => {
      const rolled = rollForLootBox(ctx.trace, ctx.controller, ctx.sourceOid, effect.bonus ?? 0);
      if (rolled.tier === null) return rolled.trace;
      const from = rolled.trace.events.length;
      const setCode = tryObject(rolled.trace.state, ctx.sourceOid)?.card.set.code;
      const created = createToken(rolled.trace, ctx.controller, effect[rolled.tier], setCode);
      const cohort = created.events
        .slice(from)
        .flatMap((event) => (event.type === 'tokenCreated' ? [event.oid] : []));
      return bindEntryBatchEventsToFinalState(created, from, cohort);
    },
  },
  cantCastSpellsThisTurn: {
    recheck: 'untargeted',
    apply: (effect, ctx) => {
      const state = ctx.trace.state;
      const rules = playersInSweep(state, effect.players, ctx.controller).map((player) => ({
        rule: 'cantCastSpells' as const,
        sourceOid: ctx.sourceOid,
        player,
      }));
      return withState(ctx.trace, {
        ...state,
        turnPlayerRules: [...state.turnPlayerRules, ...rules],
      });
    },
  },
  protectSpellsAndCreaturesFromSpellColorsThisTurn: {
    recheck: 'untargeted',
    apply: (effect, ctx) => {
      const state = ctx.trace.state;
      const common = {
        sourceOid: ctx.sourceOid,
        player: ctx.controller,
        colors: [...effect.colors],
      };
      return withState(ctx.trace, {
        ...state,
        turnPlayerRules: [
          ...state.turnPlayerRules,
          { rule: 'spellsCantBeCounteredBySpellColors', ...common },
          { rule: 'creaturesCantBeTargetedBySpellColors', ...common },
        ],
      });
    },
  },
  // The interruptible runner owns the RNG transition and then feeds the
  // selected ordinary effects back through itself. Keeping this row throwing
  // makes the total execution table honest without creating a second, partial
  // effect interpreter here.
  flipCoin: {
    recheck: 'untargeted',
    apply: () => {
      throw new Error('flipCoin must be applied through the interruptible resolution runner');
    },
  },
  // `chooseFromGraveyard` is applied by the interruptible resolution runner for
  // `searchLibrary`'s stated reason: which card comes out of a graveyard is a
  // decision a player owes mid-resolution, and `apply`'s synchronous
  // `(effect, ctx) => Trace` signature has nowhere to put a question. This row
  // exists so the primitive still type-checks against the table's total map
  // over `AnyEffectKind`; reaching `apply` here is a caller bug.
  //
  // `untargeted` rather than `printedMode`, and it is the accurate answer
  // rather than a shortcut: the effect names a graveyard through an enum and
  // has no `target` field at all, so CR 115.7 has nothing to find illegal. The
  // check that corresponds to a target recheck is done at the pause instead —
  // the runner reads the matching cards when it stops and declines to stop when
  // there are none.
  chooseFromGraveyard: {
    recheck: 'untargeted',
    apply: () => {
      throw new Error('chooseFromGraveyard must be applied through the interruptible resolution runner');
    },
  },
  chooseFromBattlefield: {
    recheck: 'untargeted',
    apply: () => {
      throw new Error('chooseFromBattlefield must be applied through the interruptible resolution runner');
    },
  },
  populate: {
    recheck: 'untargeted',
    apply: () => {
      throw new Error('populate must be applied through the interruptible resolution runner');
    },
  },
  returnSourceFromGraveyard: {
    recheck: 'untargeted',
    apply: (effect, ctx) => {
      const source = tryObject(ctx.trace.state, ctx.sourceOid);
      if (source === undefined || source.zone !== 'graveyard' || source.owner !== ctx.controller) {
        return ctx.trace;
      }
      return moveExactSourceFromZone(
        ctx.trace,
        source.oid,
        ctx.sourceIncarnationAtStackCreation,
        'graveyard',
        effect.destination === 'hand' ? 'hand' : 'battlefield',
        effect.destination === 'hand' ? {} : { tapped: true, controller: source.owner },
      );
    },
  },
  returnDepartedSourceToOwnerHand: {
    recheck: 'untargeted',
    apply: (_effect, ctx) =>
      moveExactSourceFromZone(
        ctx.trace,
        ctx.sourceOid,
        ctx.sourceIncarnationAtStackCreation,
        'graveyard',
        'hand',
      ),
  },
  putDepartedSourceOnTopOfOwnerLibrary: {
    recheck: 'untargeted',
    apply: (_effect, ctx) => {
      const source = tryObject(ctx.trace.state, ctx.sourceOid);
      if (
        source === undefined ||
        source.zone !== 'graveyard' ||
        ctx.sourceIncarnationAtStackCreation === undefined ||
        (source.incarnation ?? 0) !== ctx.sourceIncarnationAtStackCreation
      ) {
        return ctx.trace;
      }
      return putOnLibrary(ctx.trace, source.oid, 'top');
    },
  },
  shuffleSourceIntoOwnerLibrary: {
    recheck: 'untargeted',
    apply: (_effect, ctx) => {
      const source = tryObject(ctx.trace.state, ctx.sourceOid);
      if (
        source === undefined ||
        source.zone !== 'graveyard' ||
        ctx.sourceIncarnationAtStackCreation === undefined ||
        (source.incarnation ?? 0) !== ctx.sourceIncarnationAtStackCreation
      ) {
        return ctx.trace;
      }
      const moved = moveExactSourceFromZone(
        ctx.trace,
        ctx.sourceOid,
        ctx.sourceIncarnationAtStackCreation,
        'graveyard',
        'library',
      );
      return shuffleLibrary(moved, source.owner);
    },
  },
  returnSourceAuraAttached: {
    recheck: 'printedMode',
    apply: (_effect, ctx) => {
      const target = permanentTarget(ctx.target);
      const source = tryObject(ctx.trace.state, ctx.sourceOid);
      const expected = ctx.sourceIncarnationAtStackCreation;
      const sourceCard = ctx.sourceCard ?? source?.card;
      if (
        target === null ||
        source === undefined ||
        source.zone !== 'graveyard' ||
        expected === undefined ||
        (source.incarnation ?? 0) !== expected + 1 ||
        sourceCard === undefined ||
        !isAuraCard(sourceCard) ||
        !isLegalAuraEntryHost(ctx.trace.state, sourceCard, target)
      ) {
        return ctx.trace;
      }
      return moveObject(ctx.trace, source.oid, 'battlefield', {
        controller: source.owner,
        auraHost: target,
      });
    },
  },
  setColorsUntilEndOfTurn: {
    recheck: 'printedMode',
    apply: (effect, ctx) => {
      const oid = permanentTarget(ctx.target);
      if (oid === null) return ctx.trace;
      const state = ctx.trace.state;
      const colorChange: ContinuousEffect = {
        id: continuousEffectId(state.nextId),
        kind: 'colorChange',
        layer: '5',
        affects: objectFilter({ oids: [oid] }),
        setColors: [...effect.colors],
        addColors: [],
        duration: 'endOfTurn',
        timestamp: state.nextId,
        sourceOid: ctx.sourceOid,
        enabledWhile: null,
      };
      return withState(ctx.trace, {
        ...state,
        continuous: [...state.continuous, colorChange],
        nextId: state.nextId + 1,
      });
    },
  },
  attacksThisTurnIfAble: {
    recheck: 'printedMode',
    apply: (_effect, ctx) => {
      const oid = permanentTarget(ctx.target);
      if (oid === null) return ctx.trace;
      const state = ctx.trace.state;
      return withState(ctx.trace, {
        ...state,
        turnCombatRules: [
          ...state.turnCombatRules,
          { rule: 'attacksThisTurnIfAble', sourceOid: ctx.sourceOid, subject: oid },
        ],
      });
    },
  },
  cantBlockThisTurn: {
    recheck: 'printedMode',
    apply: (effect, ctx) => {
      const target = permanentTarget(ctx.target);
      const subjects =
        effect.scope === undefined
          ? target === null
            ? []
            : [target]
          : scopedGroup(ctx.trace.state, effect.scope, effect.scopeFilter, ctx.target, ctx.controller);
      if (subjects.length === 0) return ctx.trace;
      const state = ctx.trace.state;
      return withState(ctx.trace, {
        ...state,
        turnCombatRules: [
          ...state.turnCombatRules,
          ...subjects.map((subject) => ({
            rule: 'cantBlockThisTurn' as const,
            sourceOid: ctx.sourceOid,
            subject,
          })),
        ],
      });
    },
  },
  blocksThisTurnIfAble: {
    recheck: 'printedMode',
    apply: (effect, ctx) => {
      const target = permanentTarget(ctx.target);
      const subjects =
        effect.scope === undefined
          ? target === null
            ? []
            : [target]
          : scopedGroup(ctx.trace.state, effect.scope, effect.scopeFilter, ctx.target, ctx.controller);
      if (subjects.length === 0) return ctx.trace;
      const state = ctx.trace.state;
      return withState(ctx.trace, {
        ...state,
        turnCombatRules: [
          ...state.turnCombatRules,
          ...subjects.map((subject) => ({
            rule: 'blocksThisTurnIfAble' as const,
            sourceOid: ctx.sourceOid,
            subject,
          })),
        ],
      });
    },
  },
  shuffleHandsAndGraveyardsIntoLibraries: {
    recheck: 'untargeted',
    apply: (_effect, ctx) =>
      playersInSweep(ctx.trace.state, 'eachPlayer', ctx.controller).reduce(
        (current, player) => shuffleHandAndGraveyardIntoLibrary(current, player),
        ctx.trace,
      ),
  },
  exileHandsAndGraveyards: {
    recheck: 'untargeted',
    apply: (_effect, ctx) =>
      exileHandsAndGraveyards(ctx.trace, playersInSweep(ctx.trace.state, 'eachPlayer', ctx.controller)),
  },
  exileThisSpell: {
    recheck: 'untargeted',
    apply: (_effect, ctx) => {
      const source = tryObject(ctx.trace.state, ctx.sourceOid);
      return source?.zone === 'stack' ? moveObject(ctx.trace, source.oid, 'exile') : ctx.trace;
    },
  },
  castCopiesOfCardsExiledThisResolutionWithoutPayingManaCosts: {
    recheck: 'untargeted',
    // The interruptible resolution runner owns this instruction because each
    // copy needs a complete cast declaration before the resolution can resume.
    apply: (_effect, ctx) => ctx.trace,
  },
  grantKeywordUntilEndOfTurn: {
    recheck: 'printedMode',
    // `pumpUntilEndOfTurn`'s arm one layer up, with the arithmetic swapped for
    // an ability: one continuous effect, one id, `duration: 'endOfTurn'`, and
    // one narration event per body. The differences are the two the layers
    // care about — layer 6 rather than 7c (CR 613.1f), and a record
    // `abilities.ts` already knows how to build from a printed `grantKeyword`,
    // so a granted keyword reads identically to `hasKeyword` whichever half of
    // the DSL granted it.
    //
    // `scope` turns the combat trick into the second half of Overwhelming
    // Stampede, and the group is read by the same `continuousEffectGroup` the
    // pump reads: the permanent it targeted, or the region of the board its
    // scope names. `SCOPES_LEGAL_ON` admits one scope here and it is a space
    // one, so a scoped grant chooses nobody (CR 115.1) and the group is the
    // caster's creatures as the spell resolves.
    //
    // One continuous effect over the whole group rather than one per body, for
    // the reason the pump arm gives at length: CR 609.2 fixes the affected set
    // at resolution, so the members are read once and frozen into the filter's
    // `oids`. A creature that arrives afterward is not granted the keyword —
    // CR 611.2c, and the whole difference between a one-shot's continuous
    // effect and a printed lord's static — and a creature that leaves takes
    // nothing with it. One timestamp, one layer-6 entry, one id for
    // `continuousEffectsExpired` to name at end of turn.
    //
    // The event stays one per affected object, sharing the effect's id, which
    // is `pumpUntilEndOfTurn`'s arrangement and the truth: one effect, several
    // bodies, and no wording for a group in the replay log's schema.
    //
    // `removeAll: false` and an empty `removeKeywords`, said outright rather
    // than spread from a default, because a layer-6 record that removes
    // abilities is a different card and this file should not be the place
    // somebody discovers which way the flag was pointing.
    //
    // Which of the two lists the name lands in is `isGrantableKeywordAbilityKind`'s
    // decision, and it is the same call `abilities.ts` makes for the printed
    // static — one reader for one question, so Cleaver Riot's one-shot and a
    // lord's printed line cannot disagree about where double strike lives.
    // Writing it into `addKeywords` instead compiles and renders and exports,
    // and then every rule that consumes it reads the wrong list:
    // `hasKeywordAbility` is what `combat.ts` asks at the first-strike step and
    // what the CR 704.5g sweep asks, and neither looks at `keywords`.
    apply: (effect, ctx) => {
      const group = continuousEffectGroup(effect, ctx);
      return [effect.keyword, ...(effect.additionalKeywords ?? [])].reduce(
        (current, keyword) =>
          grantKeywordToGroupUntilEndOfTurn(
            current,
            ctx.sourceOid,
            group,
            keyword,
            keyword === effect.keyword ? effect.removeKeywordAbility : undefined,
          ),
        ctx.trace,
      );
    },
  },
  // The unblockable and defender-naming turn-scoped CR 508/509 rules below.
  // Each writes one record into
  // `state.turnCombatRules` (`state.ts` argues why that array exists rather
  // than a `ContinuousEffect` member or a duration on the static) and neither
  // emits an event, following `preventAllDamageToTarget` above: what changed is
  // a legality, and the log already shows the legality's consequence when the
  // declaration is made.
  //
  // `recheck: 'printedMode'` for each, the same answer `grantKeywordUntilEndOfTurn`
  // gives: each has a target, so CR 608.2b has something to find illegal, and a
  // creature that left the battlefield between announcement and resolution
  // should not pick up a rule.
  cantBeBlockedThisTurn: {
    recheck: 'printedMode',
    apply: (_effect, ctx) => {
      const oid = permanentTarget(ctx.target);
      if (oid === null) return ctx.trace;
      const state = ctx.trace.state;
      return withState(ctx.trace, {
        ...state,
        turnCombatRules: [
          ...state.turnCombatRules,
          { rule: 'cantBeBlockedThisTurn', sourceOid: ctx.sourceOid, subject: oid },
        ],
      });
    },
  },
  // `ctx.controller` is CR 109.5's "you" — the controller of the ability that
  // is resolving — and it is read here, once, rather than off the source later.
  // That is the whole reason `TurnCombatRule` stores a player instead of
  // deriving one: the requirement names whoever controlled the Siren when it
  // resolved, and a Siren that changes hands afterwards does not redirect it.
  attacksYouThisTurnIfAble: {
    recheck: 'printedMode',
    apply: (_effect, ctx) => {
      const oid = permanentTarget(ctx.target);
      if (oid === null) return ctx.trace;
      const state = ctx.trace.state;
      return withState(ctx.trace, {
        ...state,
        turnCombatRules: [
          ...state.turnCombatRules,
          {
            rule: 'attacksYouThisTurnIfAble',
            sourceOid: ctx.sourceOid,
            subject: oid,
            defender: ctx.controller,
          },
        ],
      });
    },
  },
  untapPermanent: {
    recheck: 'printedMode',
    // `untapObject` and nothing else. It no-ops on a permanent that is already
    // untapped, so an effect that arrives after somebody else untapped the
    // target reports nothing rather than emitting a second `permanentUntapped`
    // for a turn that never happened -- which is `tapObject`'s arrangement one
    // row down, read the other way.
    //
    // No sweep arm and no counted arm, because the schema offers neither: this
    // kind carries no `scope`, and `TARGET_COUNT_EFFECT_KINDS` names the tap
    // alone. Adding either here would be an arm nothing can reach, and an
    // unreachable arm is where the two definitions of an effect start to drift.
    apply: (_effect, ctx) => {
      const oid = permanentTarget(ctx.target);
      return oid === null ? ctx.trace : untapObject(ctx.trace, oid);
    },
  },
  untapPermanents: {
    recheck: 'untargeted',
    apply: () => {
      throw new Error('untapPermanents must be applied through the interruptible resolution runner');
    },
  },
  proliferate: {
    recheck: 'untargeted',
    apply: () => {
      throw new Error('proliferate must be applied through the interruptible resolution runner');
    },
  },
  skipNextUntap: {
    recheck: 'printedMode',
    apply: (_effect, ctx) => {
      const oid = permanentTarget(ctx.target);
      return oid === null ? ctx.trace : skipNextUntap(ctx.trace, oid);
    },
  },
  // CR 701.17, and `sacrificePermanent` rather than `destroyPermanent` is the
  // whole of it: a sacrifice ignores indestructible and does not spend a
  // regeneration shield, because it raises no destroy event for either to
  // answer. `destruction.ts` states that at length beside the function that
  // does honor them.
  //
  // `permanentTarget` returns the source itself here. The schema admits only
  // `selfCreature` and `selfPermanent`, `planResolution` fills a source-body
  // target from the ability's own `sourceOid`, and it drops the effect outright
  // when the source has already left the battlefield -- so the `null` arm is
  // the ordinary CR 608.2b case of a subject that is no longer there, not a
  // card aimed somewhere unexpected.
  //
  // The sacrificing player is the permanent's controller, which CR 701.17a
  // fixes: no other player may sacrifice it. Read off the object rather than
  // taken from `ctx.controller` so a permanent that changed hands after its
  // ability triggered is still sacrificed by whoever holds it now.
  sacrificeSelf: {
    recheck: 'printedMode',
    apply: (_effect, ctx) => {
      const oid = permanentTarget(ctx.target);
      if (oid === null) return ctx.trace;
      return sacrificePermanent(ctx.trace, oid, controllerOf(ctx.trace.state, oid));
    },
  },
  // Diminish (M11 52), and the arm is `pumpUntilEndOfTurn`'s with one field
  // changed and one layer changed. That one layer is the entire card.
  //
  // CR 613.4b sets, CR 613.4c modifies, and they are applied in that order, so
  // `ptSet` over `ptMod` is not a spelling choice: a 5/5 given base 1/1 and
  // then +2/+2 is 3/3, and the same board written as a `-4/-4` `ptMod` is 3/3
  // only until something else touches the creature. A +1/+1 counter (7d) and a
  // `statBonusPer` static (7c) both apply *after* this record whatever its
  // timestamp, and both apply after a delta only when the timestamps happen to
  // fall that way. `packages/kernel/test/base-pt-layer.test.ts` measures the
  // boards the two spellings produce rather than asserting the layer.
  //
  // No `continuousEffectGroup` call: the kind carries no `scope`
  // (`@mtg/dsl`'s factory states why), so the group is the one permanent the
  // spell targeted or nothing at all.
  //
  // One `continuousEffectAdded` event, sharing the record's id, which is the
  // pump's arrangement. The `power` and `toughness` it carries are the base
  // values rather than deltas and the `layer` field is what says so — the
  // narrator branches on it (`@mtg/ui`'s `narrate.ts`), because "gets +1/+1"
  // is a false sentence about a layer-7b record.
  setBasePtUntilEndOfTurn: {
    recheck: 'printedMode',
    apply: (effect, ctx) => {
      const oid = permanentTarget(ctx.target);
      if (oid === null) return ctx.trace;
      const id = continuousEffectId(ctx.trace.state.nextId);
      const continuousEffect: ContinuousEffect = {
        id,
        kind: 'ptSet',
        layer: '7b',
        affects: objectFilter({ oids: [oid] }),
        power: effect.power,
        toughness: effect.toughness,
        duration: 'endOfTurn',
        timestamp: ctx.trace.state.nextId,
        sourceOid: ctx.sourceOid,
        // The pump arm's reason verbatim: a condition on a resolved effect is a
        // static ability's vocabulary, not a one-shot's.
        enabledWhile: null,
      };
      const state: GameState = {
        ...ctx.trace.state,
        nextId: ctx.trace.state.nextId + 1,
        continuous: [...ctx.trace.state.continuous, continuousEffect],
      };
      return emit(withState(ctx.trace, state), {
        type: 'continuousEffectAdded',
        id,
        targetOid: oid,
        power: continuousEffect.power,
        toughness: continuousEffect.toughness,
        // Read off the record rather than written again, which is what makes
        // the narration a fact about the record instead of a second claim
        // beside it: a rewrite of this arm that changed the layer and left the
        // literal behind would log a 7b set the game never wrote.
        layer: continuousEffect.layer,
      });
    },
  },
  animateLandWhileSourceOnBattlefield: {
    recheck: 'printedMode',
    apply: (effect, ctx) => {
      const target = permanentTarget(ctx.target);
      const source = tryObject(ctx.trace.state, ctx.sourceOid);
      if (
        target === null ||
        ctx.sourceBattlefieldIncarnation === undefined ||
        source?.zone !== 'battlefield' ||
        (source.incarnation ?? 0) !== ctx.sourceBattlefieldIncarnation
      ) {
        return ctx.trace;
      }
      const state = ctx.trace.state;
      const timestamp = state.nextId;
      const common = {
        timestamp,
        sourceOid: ctx.sourceOid,
        duration: 'whileSourceAndSubjectRemain' as const,
        affects: onlyObject(target),
        enabledWhile: null,
      };
      const effects: readonly ContinuousEffect[] = [
        {
          ...common,
          id: continuousEffectId(timestamp),
          kind: 'typeChange',
          layer: '4',
          addTypes: ['creature'],
          removeTypes: [],
          addSubtypes: [...effect.subtypes],
          removeAllSubtypes: false,
        },
        {
          ...common,
          id: continuousEffectId(timestamp + 1),
          kind: 'colorChange',
          layer: '5',
          setColors: [...effect.colors],
          addColors: [],
        },
        {
          ...common,
          id: continuousEffectId(timestamp + 2),
          kind: 'ptSet',
          layer: '7b',
          power: effect.power,
          toughness: effect.toughness,
        },
      ];
      const installed = withState(ctx.trace, {
        ...state,
        nextId: timestamp + effects.length,
        continuous: [...state.continuous, ...effects],
      });
      return emit(installed, {
        type: 'permanentAnimated',
        effectIds: effects.map((record) => record.id),
        sourceOid: ctx.sourceOid,
        targetOid: target,
        power: effect.power,
        toughness: effect.toughness,
        colors: effect.colors,
        subtypes: effect.subtypes,
      });
    },
  },
  animateSourceUntilEndOfTurn: {
    recheck: 'printedMode',
    apply: (effect, ctx) => {
      const target = permanentTarget(ctx.target);
      const source = tryObject(ctx.trace.state, ctx.sourceOid);
      if (
        target === null ||
        target !== ctx.sourceOid ||
        ctx.sourceBattlefieldIncarnation === undefined ||
        source?.zone !== 'battlefield' ||
        (source.incarnation ?? 0) !== ctx.sourceBattlefieldIncarnation
      ) {
        return ctx.trace;
      }
      const state = ctx.trace.state;
      const timestamp = state.nextId;
      const common = {
        timestamp,
        sourceOid: ctx.sourceOid,
        duration: 'endOfTurn' as const,
        affects: onlyObject(target),
        enabledWhile: null,
      };
      const effects: readonly ContinuousEffect[] = [
        {
          ...common,
          id: continuousEffectId(timestamp),
          kind: 'typeChange',
          layer: '4',
          addTypes: ['creature'],
          removeTypes: [],
          addSubtypes: [...effect.subtypes],
          removeAllSubtypes: effect.sourceLand !== true,
        },
        {
          ...common,
          id: continuousEffectId(timestamp + 1),
          kind: 'colorChange',
          layer: '5',
          setColors: [...effect.colors],
          addColors: [],
        },
        {
          ...common,
          id: continuousEffectId(timestamp + 2),
          kind: 'abilityChange',
          layer: '6',
          addKeywords: [...effect.keywords],
          removeKeywords: [],
          addKeywordAbilities: [],
          removeKeywordAbilities: [],
          addAbilities: [],
          prohibitActivation: false,
          removeAll: false,
        },
        {
          ...common,
          id: continuousEffectId(timestamp + 3),
          kind: 'ptSet',
          layer: '7b',
          power: effect.power,
          toughness: effect.toughness,
        },
      ];
      const installed = withState(ctx.trace, {
        ...state,
        nextId: timestamp + effects.length,
        continuous: [...state.continuous, ...effects],
      });
      return emit(installed, {
        type: 'permanentAnimated',
        effectIds: effects.map((record) => record.id),
        sourceOid: ctx.sourceOid,
        targetOid: target,
        power: effect.power,
        toughness: effect.toughness,
        colors: effect.colors,
        subtypes: effect.subtypes,
      });
    },
  },
  gainControlUntilEndOfTurn: {
    recheck: 'printedMode',
    // CR 613.1b: control-changing effects live in layer 2. The record is the
    // same one an attached control Aura writes; only its lifetime differs.
    // Keeping the primitive this small lets cards compose control, untap, and
    // haste without a card-shaped execution branch.
    apply: (_effect, ctx) => {
      const oid = permanentTarget(ctx.target);
      if (oid === null) return ctx.trace;
      return addControlEffect(ctx, oid, ctx.controller, 'endOfTurn');
    },
  },
  gainControl: {
    recheck: 'printedMode',
    apply: (_effect, ctx) => {
      const oid = permanentTarget(ctx.target);
      if (oid === null) return ctx.trace;
      return addControlEffect(ctx, oid, ctx.controller, 'whileSubjectRemains');
    },
  },
  exchangeControl: {
    recheck: 'printedMode',
    apply: (effect, ctx) => {
      const pair =
        effect.exchangeSource === true
          ? ctx.sourceBattlefieldIncarnation === undefined ||
            tryObject(ctx.trace.state, ctx.sourceOid)?.zone !== 'battlefield' ||
            (tryObject(ctx.trace.state, ctx.sourceOid)?.incarnation ?? 0) !== ctx.sourceBattlefieldIncarnation
            ? null
            : ([{ kind: 'permanent', oid: ctx.sourceOid }, ctx.target] as const)
          : ctx.multiTarget;
      if (pair?.length !== 2) return ctx.trace;
      const first = permanentTarget(pair[0] ?? null);
      const second = permanentTarget(pair[1] ?? null);
      if (first === null || second === null) return ctx.trace;
      const firstController = controllerOf(ctx.trace.state, first);
      const secondController = controllerOf(ctx.trace.state, second);
      if (firstController === secondController) return ctx.trace;
      const firstChanged = addControlEffect(ctx, first, secondController, 'whileSubjectRemains');
      return addControlEffect(
        { ...ctx, trace: firstChanged },
        second,
        firstController,
        'whileSubjectRemains',
      );
    },
  },
  addSubtype: {
    recheck: 'printedMode',
    apply: (effect, ctx) => {
      const oid = permanentTarget(ctx.target);
      if (oid === null) return ctx.trace;
      return addSubtypeEffect(ctx, oid, effect.subtype);
    },
  },
  targetPlayerGainsControlOfSelfPermanent: {
    recheck: 'printedMode',
    apply: (_effect, ctx) => {
      const source = tryObject(ctx.trace.state, ctx.sourceOid);
      if (
        ctx.sourceBattlefieldIncarnation === undefined ||
        source?.zone !== 'battlefield' ||
        (source.incarnation ?? 0) !== ctx.sourceBattlefieldIncarnation ||
        ctx.target?.kind !== 'player'
      ) {
        return ctx.trace;
      }
      return addControlEffect(ctx, ctx.sourceOid, ctx.target.player, 'whileSubjectRemains');
    },
  },
  reorderTopLibrary: { recheck: 'untargeted', apply: (_effect, ctx) => ctx.trace },
  selectFromTopLibrary: { recheck: 'untargeted', apply: (_effect, ctx) => ctx.trace },
  separateTopLibraryIntoPiles: { recheck: 'untargeted', apply: (_effect, ctx) => ctx.trace },
};

/**
 * Puts `count` counters of one kind on one object, and reports the move.
 *
 * The zone recheck is not belt-and-braces: `putCounters` may be aimed at a
 * permanent that has left the battlefield since the ability went on the stack,
 * and a counter on a card in a graveyard is a fact CR 611.2c gives no meaning
 * to.
 */
/**
 * Applies one resolved effect. Targets have already been rechecked.
 *
 * `x` is the spell's chosen X, read back off the `StackEntry` that resolved
 * (`readonly x: number | null` — `state.ts`'s docblock on the field says why
 * an ability never carries one). It never reaches `evaluateAmount`: a
 * `chosenX` `Amount` is answered here, in the closure, because the value is a
 * fact about which spell is resolving rather than a fact `evaluateAmount` can
 * derive from the board `trace.state` describes.
 *
 * `before` is what this resolution had already done when a scry or a search
 * paused it, and it is `NOTHING_TALLIED` for every resolution that was never
 * paused — which is every caller but `scry.ts`. See `ResolutionMark` for why
 * the mark cannot carry it.
 */
export function applyEffect(
  trace: Trace,
  sourceOid: ObjectId,
  controller: PlayerId,
  effect: Effect,
  target: Target | null,
  since: ResolutionMark,
  x: number | null = null,
  before: ResolutionTally = NOTHING_TALLIED,
  multiTarget?: readonly Target[],
  damageAllocation?: readonly number[],
  referentToughness?: number,
  sourceLinkedExile?: readonly LinkedExileReference[],
  sourceBattlefieldIncarnation?: number,
  sourceCard?: Card,
  paidSacrificePower?: number,
  paidSacrificeToughness?: number,
  paidDiscardManaValue?: number,
  sourceIncarnationAtStackCreation?: number,
  sourceAbilityIndex?: number,
  delayedSourceCard?: Card,
  sourceCharacteristics?: SourceCharacteristics,
  triggeringCreaturePower?: number,
  triggeringCreatureToughness?: number,
  referentOid?: ObjectId,
  referentPlayer?: PlayerId,
  sourcePowerAtDeparture?: number,
): Trace {
  const ctx: ApplyContext = {
    trace,
    sourceOid,
    controller,
    target,
    since,
    x,
    // `exactOptionalPropertyTypes` refuses an explicit `undefined` for an
    // optional field, so an absent `multiTarget` argument has to omit the key
    // rather than set it — the same conditional-spread shape the rest of this
    // file already uses for optional context fields.
    ...(multiTarget !== undefined ? { multiTarget } : {}),
    ...(damageAllocation !== undefined ? { damageAllocation } : {}),
    ...(referentToughness !== undefined ? { referentToughness } : {}),
    ...(referentPlayer !== undefined ? { referentPlayer } : {}),
    ...(referentOid !== undefined ? { referentOid } : {}),
    ...(sourceLinkedExile !== undefined ? { sourceLinkedExile } : {}),
    ...(sourceBattlefieldIncarnation !== undefined ? { sourceBattlefieldIncarnation } : {}),
    ...(sourceCard !== undefined ? { sourceCard } : {}),
    ...(sourceCharacteristics !== undefined ? { sourceCharacteristics } : {}),
    ...(sourceIncarnationAtStackCreation !== undefined ? { sourceIncarnationAtStackCreation } : {}),
    ...(sourceAbilityIndex !== undefined ? { sourceAbilityIndex } : {}),
    ...(delayedSourceCard !== undefined ? { delayedSourceCard } : {}),
    number: (amount) => {
      if (!isLiteralAmount(amount) && amount.kind === 'chosenX') {
        if (x === null) throw new Error('chosen-X amount resolved without an X spell value');
        return x;
      }
      if (!isLiteralAmount(amount) && amount.kind === 'sourcePower') {
        if (sourceIncarnationAtStackCreation === undefined)
          throw new Error('source power resolved without a stack source incarnation');
        return sourcePowerAmount(
          trace.state,
          sourceOid,
          sourceIncarnationAtStackCreation,
          sourcePowerAtDeparture,
        );
      }
      if (!isLiteralAmount(amount) && amount.kind === 'thatCreatureToughness') {
        if (referentToughness === undefined) {
          throw new Error('that-creature-toughness amount resolved without retained LKI');
        }
        return referentToughness;
      }
      if (!isLiteralAmount(amount) && amount.kind === 'triggeringCreaturePower') {
        if (triggeringCreaturePower === undefined) {
          throw new Error('triggering-creature-power amount resolved without retained LKI');
        }
        return triggeringCreaturePower;
      }
      if (!isLiteralAmount(amount) && amount.kind === 'triggeringCreatureToughness') {
        if (triggeringCreatureToughness === undefined) {
          throw new Error('triggering-creature-toughness amount resolved without retained LKI');
        }
        return triggeringCreatureToughness;
      }
      if (!isLiteralAmount(amount) && amount.kind === 'paidSacrificePower') {
        if (paidSacrificePower === undefined) {
          throw new Error('paid-sacrifice-power amount resolved without retained LKI');
        }
        return paidSacrificePower;
      }
      if (!isLiteralAmount(amount) && amount.kind === 'paidSacrificeToughness') {
        if (paidSacrificeToughness === undefined) {
          throw new Error('paid-sacrifice-toughness amount resolved without retained LKI');
        }
        return paidSacrificeToughness;
      }
      if (!isLiteralAmount(amount) && amount.kind === 'paidDiscardManaValue') {
        if (paidDiscardManaValue === undefined) {
          throw new Error('paid-discard-mana-value amount resolved without retained cost value');
        }
        return paidDiscardManaValue;
      }
      return evaluateAmount(trace, amount, since, controller, before, sourceOid, target);
    },
  };
  const execution: EffectExecutionRow = EFFECT_EXECUTION[effect.kind];
  // The one assertion in this file. `EFFECT_EXECUTION` is keyed by the same
  // discriminant `effect` carries, so `execution` is by construction the row for
  // `effect.kind` and its `apply` takes exactly this effect; TypeScript cannot
  // correlate the two across an index lookup. Each row's `apply` is still
  // checked against its own effect shape at the definition site above, which is
  // where a mistake would actually be made.
  const run = execution.apply as (e: Effect, c: ApplyContext) => Trace;
  return run(effect, ctx);
}

/** Resolves an Overload replacement list without widening the ordinary Effect schema. */
export function applyOverloadEffects(
  trace: Trace,
  sourceOid: ObjectId,
  controller: PlayerId,
  effects: readonly OverloadEffect[],
  x: number | null,
  sourceCard?: Card,
): Trace {
  let current = trace;
  const since = trace.events.length;
  const applySelected = (effect: Effect, target: Target | null): Trace =>
    applyEffect(
      current,
      sourceOid,
      controller,
      effect,
      target,
      since,
      x,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      sourceCard,
    );
  for (const effect of effects) {
    if (!isOverloadOnlyEffect(effect)) {
      current = applySelected(effect, null);
      continue;
    }
    if (effect.kind === 'counterSpell') {
      const opposing = current.state.stack
        .filter((entry) => entry.ability === null && entry.controller !== controller)
        .map((entry) => entry.oid)
        .reverse();
      for (const oid of opposing) {
        current = counterStackEntry(current, oid, sourceOid, sourceCard ?? sourceOid);
      }
      continue;
    }
    if (effect.kind === 'dealDamage') {
      current = applySelected({ ...effect, scope: 'permanentsOpponentsControl' }, null);
      continue;
    }
    const ownSide = effect.kind === 'cantBeBlockedThisTurn';
    const group = current.state.battlefield
      .filter((oid) =>
        ownSide
          ? controllerOf(current.state, oid) === controller
          : controllerOf(current.state, oid) !== controller,
      )
      .filter((oid) => satisfiesTargetFilter(current.state, oid, effect.scopeFilter));
    const memberEffect = overloadEffectForMember(effect);
    for (const oid of group) {
      const target: Target = { kind: 'permanent', oid };
      current = applySelected(memberEffect, target);
    }
  }
  return current;
}
