/**
 * The interruptible resolution runner, and the resolutions that pause.
 *
 * CR 608.2 resolves a spell's instructions in printed order and does not stop
 * to ask the reducer anything. Several of ours have to: CR 701.18 scry orders
 * cards its controller alone may look at, CR 701.19 search hands its
 * controller a library and asks which card comes out of it, CR 701.8 discard
 * asks somebody which cards leave a hand, `chooseFromGraveyard` asks which one
 * card comes back out of a graveyard, CR 701.17's `sacrificePermanent`
 * asks a target player which of their own creatures leaves the battlefield,
 * and a group untap asks its controller which tappable permanents to affect.
 * None of those answers is derivable, all are choices, and a choice in this
 * kernel is an `Action` a seat submits — never a callback, never a heuristic
 * the resolver runs on the player's behalf.
 *
 * The public-zone choices are worth
 * saying out loud because three files' worth of concealment machinery does not
 * apply to them: a graveyard is readable by both seats (CR 400.2) and so is
 * a battlefield (CR 403.2), so `PendingGraveyardChoice`,
 * `PendingPermanentSacrifice`, and `PendingPermanentUntap` have no arm in
 * `visibility.ts` and nothing about those questions is hidden from the seat not
 * being asked. What makes them stop is the choice, not the secret.
 *
 * So `applyResolutionEffects` runs a resolution until it reaches one of those
 * effects and then *banks* the rest of it: the remaining steps, the `x` it
 * was cast for, the object headed for the graveyard when it finishes, the
 * exile tally a later step may count, and the triggers collected so far. That
 * bank is `PendingScry`, `PendingSearch`, `PendingHandDiscard`,
 * `PendingGraveyardChoice`, `PendingPermanentSacrifice`, or
 * `PendingPermanentUntap` (`state.ts`),
 * `turn.awaiting` names which, and `legal.ts` offers exactly the matching
 * `Decision`. The answer comes back through `answerScry`, `answerSearch`,
 * `answerHandDiscard`, `answerGraveyardChoice`, `answerPermanentSacrifice`, or
 * `answerPermanentUntap`,
 * which apply it and call straight back into `applyResolutionEffects` with the
 * banked remainder.
 *
 * **One pending record per question, not per effect kind.** The alternative — a
 * single `PendingChoice` with a discriminated payload — was rejected for the
 * reason `@mtg/engine`'s `RecordedBackend`/`ObservedBackend` split gives: a
 * scry has a `count` and a card *order*, a search has a `filter`, a
 * `destination` and one card or none, and a shared record would let
 * `answerScry` typecheck against a pending search. The test is what the
 * *question* carries, not how many effect kinds reach it, which is why
 * `discardCards` and `chooseDiscard` share `PendingHandDiscard`: both ask
 * choose `count` of these cards, and the seat being asked and the hand's owner
 * are fields on the record rather than a reason for a second one. What is
 * shared across all of them is the *shape* — bank the remainder, set `awaiting`,
 * resume through one function — and that is shared by construction here, not
 * by convention.
 */
import { grantExileCastsThisTurn } from './exile-casting';
import { landPlaysAllowed, searchLibraryTopLimit, staticPlayerRuleApplies } from './player-rules';
import { exploreCountForPlayer } from './families/pareto45c-commander-wave6';
import type {
  Amount,
  BasicLandType,
  CardFilter,
  Card,
  CastableCard,
  Color,
  CounterKind,
  Effect,
  GrantableKeyword,
  GraveyardOwner,
  InstantCard,
  SearchDestination,
  SearchDestinationPlan,
  SearchFilterQuota,
  SacrificeFilter,
  SorceryCard,
  TargetFilter,
} from '@mtg/dsl';
import {
  cardManaValue,
  COLORS,
  COUNTER_KINDS,
  CREATURE_TYPES,
  hasTarget,
  isCastable,
  isLiteralAmount,
  isPermanentCard,
  isSourceBodyOnlyTarget,
  manaValue,
  printedCardTypes,
} from '@mtg/dsl';
import { answerSevenPermanentsChoice } from './loyalty-spirit-dragon';
import { resolveLinkedExileCreatureChoice } from './families/put-linked-exile-creature';
import { awaitOptionalSacrifice } from './reflexive-destroy';
import { opponentOf, preventionEffectId } from './ids';
import type { ObjectId, PlayerId } from './ids';
import type { ZoneId } from './state';
import {
  applyEffect,
  resolveDrawCalls,
  evaluateAmount,
  fightCreatures,
  grantKeywordToGroupUntilEndOfTurn,
  grantOnGraveyardArrival,
  grantPlayerProtectionUntilEndOfTurn,
  grantProtectionUntilEndOfTurn,
  playersInSweep,
  sameTarget,
  tallyThrough,
} from './effects';
import { counterCount, onlyObject } from './continuous';
import { placeCounters, removeCounters } from './counters';
import { givePlayerCounters, spendEnergy } from './player-counters';
import { executePayment, planPayment } from './mana';
import { scheduleTokenDeparture } from './token-departure';
import type {
  DelayedRebound,
  EncodedCipherLink,
  GameState,
  ChosenCardName,
  PendingCardNameChoice,
  PendingDamageSourceChoice,
  PendingNamedZoneExile,
  PendingBattlefieldChoice,
  PendingSoulbondPair,
  PendingPermanentToKeep,
  PendingPopulate,
  PendingProtectionColorChoice,
  PendingGrantKeywordChoice,
  PendingPopulateCandidate,
  PendingCardCopyCast,
  PendingExiledBatchCard,
  PendingFreeCast,
  PendingMiracle,
  PendingGraveyardChoice,
  PendingHandDiscard,
  PendingManaColorChoice,
  PendingOriginalFreeCast,
  PendingRevealedHandChoice,
  PendingPermanentPiles,
  PendingPermanentSacrifice,
  PendingPermanentSacrificeChoice,
  PendingPermanentSacrificeGroup,
  PendingPermanentUntap,
  PendingPermanentUntapChoice,
  ProliferationChoice,
  PendingResolutionEffect,
  PendingScry,
  PendingSpellTargets,
  PendingSearch,
  PendingTopLibrary,
  ResolutionTally,
  Target,
} from './state';
import { apnapOrder, NOTHING_TALLIED } from './state';
import { isAuraCard } from '@mtg/dsl';
import { attachAuraTo, isLegalAuraHost } from './attach';
import { isProtectedFrom } from './keyword-abilities';
import { sacrificePermanent } from './destruction';
import { resolveManaProduces } from './mana';
import { currentSoulbondPartners, pairCandidates, pairCreatures } from './pairing';
import type { Trace } from './trace';
import { emit, putObject, updatePlayer, withState } from './trace';
import { linkExileToSource } from './source-linked-exile';
import { collectTriggers, type PendingTrigger } from './triggers';
import { withTurn } from './turn';
import { familyResolutionPauses } from './families';
import type { ResolutionPause } from './families/pause';
import { conditionHolds, printedCardSubtypes } from './characteristics';
import {
  characteristicsOf,
  controllerOf,
  copiableValuesOf,
  derivedCharacteristics,
  hasCardType,
  hasKeyword,
  hasSubtype,
  isCreatureObject,
  powerOf,
  toughnessOf,
} from './layers';
import { satisfiesTargetFilter } from './target-filter';
import { applyReplacements } from './replacement';
import type { DiscardCause, ReplacementEffect } from './replacement-effects';
import { handDiscardReplacementsFor } from './static-replacements';
import { nextBelow, shuffle } from './rng';
import { counterStackEntry } from './counter';
import { changeSpellTargetsOnStack, copySpellOnStack } from './stack-spell-targets';
import {
  freeCastOptionsForCard,
  miracleOptionsForCard,
  paidCastOptionsForCard,
  isCurrentBattlefieldChoiceCandidate,
  isCurrentPopulateCandidate,
  isCurrentPermanentUntapCandidate,
} from './legal';

/** The one member of the effect union this file's graveyard arm ever holds. */
type GraveyardChoiceEffect = Extract<Effect, { readonly kind: 'chooseFromGraveyard' }>;
import { graveyardMembers, selectPrintedByCardFilter } from './zone-filter';
import {
  drawCards,
  exileNonbasicGraveyard,
  canUntapObject,
  createCopiedToken,
  createToken,
  creaturesControlledBy,
  finishResolvedSpell,
  departTogether,
  eligibleDredgeCandidates,
  isOnBattlefield,
  updateObject,
  moveObject,
  moveObjectsToBattlefieldSimultaneously,
  putOnLibrary,
  revealTopCards,
  shuffleLibrary,
  tapObject,
  tryObject,
  untapObject,
} from './zones';
import { applyDredgeChoice, runResolutionDrawsWithDredge } from './dredge';
import { applyDamage, gainLife } from './damage';
import { unattach } from './attach';
import { loseLife } from './life';
import { lookupObject } from './object-table';
import { continuousEffectId } from './ids';
import { targetSlotEffect } from './target-choices';
import { targetIsCurrentIncarnation } from './target-incarnations';
import { transformSourceOf } from './transform';

function awaitScry(
  trace: Trace,
  sourceOid: ObjectId,
  controller: PlayerId,
  count: number,
  remaining: readonly PendingResolutionEffect[],
  x: number | null,
  objectToGraveyard: ObjectId | null,
  tally: ResolutionTally,
  deferredTriggers: readonly PendingTrigger[],
  sourceCard?: InstantCard | SorceryCard,
  mode?: 'surveil',
): Trace {
  const cards = trace.state.players[controller].library.slice(0, count);
  const pendingScry: PendingScry = {
    player: controller,
    ...(mode === undefined ? {} : { mode }),
    count,
    cards,
    sourceOid,
    ...(sourceCard === undefined ? {} : { sourceCard }),
    controller,
    remaining,
    x,
    objectToGraveyard,
    tally,
    deferredTriggers,
  };
  return withState(trace, {
    ...withTurn(trace.state, { priority: null, awaiting: 'scry', awaitingPlayer: controller }),
    pendingScry,
  });
}

function awaitManaColor(
  trace: Trace,
  sourceOid: ObjectId,
  controller: PlayerId,
  effect: Extract<Effect, { readonly kind: 'addMana' }>,
  remaining: readonly PendingResolutionEffect[],
  x: number | null,
  objectToGraveyard: ObjectId | null,
  tally: ResolutionTally,
  deferredTriggers: readonly PendingTrigger[],
  sourceCard?: InstantCard | SorceryCard,
): Trace {
  const pendingManaColorChoice: PendingManaColorChoice = {
    player: controller,
    colors: resolveManaProduces(trace.state, controller, effect.produces),
    effect,
    sourceOid,
    ...(sourceCard === undefined ? {} : { sourceCard }),
    controller,
    remaining,
    x,
    objectToGraveyard,
    tally,
    deferredTriggers,
  };
  return withState(trace, {
    ...withTurn(trace.state, { priority: null, awaiting: 'manaColor', awaitingPlayer: controller }),
    pendingManaColorChoice,
  });
}

function awaitTopLibrary(
  trace: Trace,
  sourceOid: ObjectId,
  controller: PlayerId,
  kind: PendingTopLibrary['kind'],
  cards: readonly ObjectId[],
  remaining: readonly PendingResolutionEffect[],
  x: number | null,
  objectToGraveyard: ObjectId | null,
  tally: ResolutionTally,
  deferredTriggers: readonly PendingTrigger[],
  sourceCard?: InstantCard | SorceryCard,
  eligible?: readonly ObjectId[],
  selectionRest?: 'bottom' | 'graveyard' | 'randomBottom',
  selectionPublic?: true,
  pileRest?: 'bottom',
  orderDestination?: 'bottom',
  guildFeud?: PendingTopLibrary['guildFeud'],
  selectionOwnerOrder?: true,
  selectionFallback?: PendingTopLibrary['selectionFallback'],
  selectionMandatory?: true,
  selectionTake?: 2,
  controllerSeparates?: true,
  selectionDestination?: 'top' | 'battlefield',
): Trace {
  const chooser = kind === 'partition' && controllerSeparates !== true ? opponentOf(controller) : controller;
  const pendingTopLibrary: PendingTopLibrary = {
    player: controller,
    chooser,
    kind,
    cards,
    ...(eligible === undefined ? {} : { eligible }),
    ...(selectionRest === undefined ? {} : { selectionRest }),
    ...(selectionPublic === undefined ? {} : { selectionPublic }),
    ...(pileRest === undefined ? {} : { pileRest }),
    ...(orderDestination === undefined ? {} : { orderDestination }),
    ...(guildFeud === undefined ? {} : { guildFeud }),
    ...(selectionOwnerOrder === undefined ? {} : { selectionOwnerOrder }),
    ...(selectionFallback === undefined ? {} : { selectionFallback }),
    ...(selectionMandatory === undefined ? {} : { selectionMandatory }),
    ...(selectionTake === undefined ? {} : { selectionTake }),
    ...(selectionDestination === undefined ? {} : { selectionDestination }),
    ...(controllerSeparates === true ? { pileChooser: opponentOf(controller) } : {}),
    sourceOid,
    ...(sourceCard === undefined ? {} : { sourceCard }),
    controller,
    remaining,
    x,
    objectToGraveyard,
    tally,
    deferredTriggers,
  };
  const awaiting =
    kind === 'order' || kind === 'orderThenMayShuffle'
      ? 'topLibraryOrder'
      : kind === 'select'
        ? 'topLibrarySelect'
        : kind === 'partition'
          ? 'topLibraryPartition'
          : 'topLibraryPile';
  return withState(trace, {
    ...withTurn(trace.state, { priority: null, awaiting, awaitingPlayer: chooser }),
    pendingTopLibrary,
  });
}

/** Opens one public Guild Feud top-three creature choice. */
function awaitGuildFeudSelection(
  trace: Trace,
  pending: PendingTopLibrary,
  player: PlayerId,
  phase: 'opponentSelection' | 'controllerSelection',
  firstCreature?: { readonly oid: ObjectId; readonly incarnation: number },
): Trace {
  const cards = trace.state.players[player].library.slice(0, 3);
  const revealed = revealTopCards(trace, player, 3);
  const waiting = awaitTopLibrary(
    revealed,
    pending.sourceOid,
    pending.controller,
    'select',
    cards,
    pending.remaining,
    pending.x,
    pending.objectToGraveyard,
    pending.tally,
    pending.deferredTriggers,
    pending.sourceCard,
    selectPrintedByCardFilter(revealed.state, cards, { cardTypes: ['creature'] }),
    'graveyard',
    true,
    undefined,
    undefined,
    {
      phase,
      opponent: pending.guildFeud?.opponent ?? player,
      ...(firstCreature === undefined ? {} : { firstCreature }),
    },
  );
  const next = waiting.state.pendingTopLibrary;
  if (next === undefined) throw new Error('awaitGuildFeudSelection: top-library choice disappeared');
  return withState(waiting, {
    ...withTurn(waiting.state, { awaitingPlayer: player }),
    pendingTopLibrary: { ...next, player, chooser: player },
  });
}

/** Begins Guild Feud after its one opponent target has survived resolution recheck. */
export function beginGuildFeudContest(
  trace: Trace,
  sourceOid: ObjectId,
  controller: PlayerId,
  opponent: PlayerId,
): Trace {
  const cards = trace.state.players[opponent].library.slice(0, 3);
  const revealed = revealTopCards(trace, opponent, 3);
  const waiting = awaitTopLibrary(
    revealed,
    sourceOid,
    controller,
    'select',
    cards,
    [],
    null,
    null,
    NOTHING_TALLIED,
    [],
    undefined,
    selectPrintedByCardFilter(revealed.state, cards, { cardTypes: ['creature'] }),
    'graveyard',
    true,
    undefined,
    undefined,
    { phase: 'opponentSelection', opponent },
  );
  const pending = waiting.state.pendingTopLibrary;
  if (pending === undefined) throw new Error('beginGuildFeudContest: top-library choice disappeared');
  return withState(waiting, {
    ...withTurn(waiting.state, { awaitingPlayer: opponent }),
    pendingTopLibrary: { ...pending, player: opponent, chooser: opponent },
  });
}

/** Opens Jace's source-attested three-card opponent partition. */
export function beginJaceArchitectPiles(trace: Trace, sourceOid: ObjectId, controller: PlayerId): Trace {
  const cards = trace.state.players[controller].library.slice(0, 3);
  const revealed = revealTopCards(trace, controller, 3);
  return awaitTopLibrary(
    revealed,
    sourceOid,
    controller,
    'partition',
    cards,
    [],
    null,
    null,
    NOTHING_TALLIED,
    [],
    undefined,
    undefined,
    undefined,
    undefined,
    'bottom',
  );
}

export function awaitSpellTargets(
  trace: Trace,
  sourceOid: ObjectId,
  controller: PlayerId,
  spell: ObjectId,
  operation: PendingSpellTargets['operation'],
  remaining: readonly PendingResolutionEffect[],
  x: number | null,
  objectToGraveyard: ObjectId | null,
  tally: ResolutionTally,
  deferredTriggers: readonly PendingTrigger[],
  sourceCard?: InstantCard | SorceryCard,
  copiesAfter?: number,
): Trace {
  const pendingSpellTargets: PendingSpellTargets = {
    player: controller,
    spell,
    operation,
    ...(copiesAfter === undefined || copiesAfter <= 0 ? {} : { copiesAfter }),
    sourceOid,
    ...(sourceCard === undefined ? {} : { sourceCard }),
    controller,
    remaining,
    x,
    objectToGraveyard,
    tally,
    deferredTriggers,
  };
  return withState(trace, {
    ...withTurn(trace.state, { priority: null, awaiting: 'spellTargets', awaitingPlayer: controller }),
    pendingSpellTargets,
  });
}

function awaitFreeCast(
  trace: Trace,
  sourceOid: ObjectId,
  controller: PlayerId,
  player: PlayerId,
  oid: ObjectId,
  remaining: readonly PendingResolutionEffect[],
  x: number | null,
  objectToGraveyard: ObjectId | null,
  tally: ResolutionTally,
  deferredTriggers: readonly PendingTrigger[],
  optional: boolean,
  sourceCard?: InstantCard | SorceryCard,
  from: 'hand' | 'library' | 'graveyard' = 'hand',
  uncastDestination: 'bottom' | 'exile' = 'bottom',
): Trace {
  const selected = tryObject(trace.state, oid);
  if (selected === undefined || !isCastable(selected.card)) {
    throw new Error('awaitFreeCast: selected card cannot be cast');
  }
  const pendingFreeCast: PendingFreeCast = {
    player,
    oid,
    from,
    ...(from === 'library'
      ? uncastDestination === 'exile'
        ? { exileIfUncast: true as const }
        : { bottomIfUncast: true as const }
      : {}),
    card: selected.card,
    sourceOid,
    ...(sourceCard === undefined ? {} : { sourceCard }),
    controller,
    remaining,
    x,
    objectToGraveyard,
    tally,
    deferredTriggers,
    ...(optional ? { optional: true } : {}),
  };
  return withState(trace, {
    ...withTurn(trace.state, { priority: null, awaiting: 'freeCast', awaitingPlayer: player }),
    pendingFreeCast,
  });
}

function copiedCardCandidates(trace: Trace, since: number): readonly PendingCardCopyCast[] {
  return trace.events.slice(since).flatMap((event): readonly PendingCardCopyCast[] => {
    if (event.type !== 'zoneChanged' || event.from !== 'graveyard' || event.to !== 'exile') return [];
    const object = tryObject(trace.state, event.oid);
    if (object === undefined || object.zone !== 'exile') return [];
    if (object.card.kind !== 'instant' && object.card.kind !== 'sorcery') return [];
    return [{ oid: event.oid, incarnation: object.incarnation ?? 0, card: object.card }];
  });
}

function awaitCopiedCardCasts(
  trace: Trace,
  candidates: readonly PendingCardCopyCast[],
  continuation: Omit<PendingFreeCast, 'player' | 'oid' | 'from' | 'copyCandidates'>,
): Trace | null {
  const first = candidates[0];
  if (first === undefined) return null;
  const pendingFreeCast: PendingFreeCast = {
    ...continuation,
    player: continuation.controller,
    oid: first.oid,
    from: 'exile',
    copyCandidates: candidates,
  };
  const pending = withState(trace, {
    ...withTurn(trace.state, {
      priority: null,
      awaiting: 'freeCast',
      awaitingPlayer: continuation.controller,
    }),
    pendingFreeCast,
  });
  const hasCast = candidates.some(
    (candidate) =>
      freeCastOptionsForCard(pending.state, continuation.controller, candidate.oid, candidate.card, 1).items
        .length > 0,
  );
  return hasCast ? pending : null;
}

function cleanExiledBatch(trace: Trace, batch: readonly PendingExiledBatchCard[]): Trace {
  return batch.reduce((current, candidate) => {
    const object = tryObject(current.state, candidate.oid);
    return object?.zone === 'exile' && (object.incarnation ?? 0) === candidate.incarnation
      ? moveObject(current, candidate.oid, 'graveyard')
      : current;
  }, trace);
}

function awaitOriginalCardCasts(
  trace: Trace,
  candidates: readonly PendingOriginalFreeCast[],
  cleanupExileBatch: readonly PendingExiledBatchCard[] | undefined,
  continuation: Omit<
    PendingFreeCast,
    'player' | 'oid' | 'from' | 'originalCandidates' | 'cleanupExileBatch' | 'optional' | 'paid'
  >,
  paid = false,
): Trace | null {
  const first = candidates[0];
  if (first === undefined) return null;
  const pendingFreeCast: PendingFreeCast = {
    ...continuation,
    player: continuation.controller,
    oid: first.oid,
    from: 'exile',
    originalCandidates: candidates,
    ...(cleanupExileBatch === undefined ? {} : { cleanupExileBatch }),
    optional: true,
    ...(paid ? { paid: true as const } : {}),
  };
  const pending = withState(trace, {
    ...withTurn(trace.state, {
      priority: null,
      awaiting: 'freeCast',
      awaitingPlayer: continuation.controller,
    }),
    pendingFreeCast,
  });
  const hasCast = candidates.some(
    (candidate) =>
      (paid ? paidCastOptionsForCard : freeCastOptionsForCard)(
        pending.state,
        continuation.controller,
        candidate.oid,
        candidate.card,
        1,
      ).items.length > 0,
  );
  return hasCast ? pending : null;
}

/** Pauses a Siege defeat resolution on its optional transformed cast. */
export function awaitTransformedFreeCast(
  trace: Trace,
  player: PlayerId,
  oid: ObjectId,
  card: CastableCard,
  deferredTriggers: readonly PendingTrigger[],
): Trace {
  const pendingFreeCast: PendingFreeCast = {
    player,
    oid,
    from: 'exile',
    card,
    optional: true,
    sourceOid: oid,
    controller: player,
    remaining: [],
    x: null,
    objectToGraveyard: null,
    tally: NOTHING_TALLIED,
    deferredTriggers,
  };
  return withState(trace, {
    ...withTurn(trace.state, { priority: null, awaiting: 'freeCast', awaitingPlayer: player }),
    pendingFreeCast,
  });
}

export function awaitSuspendFreeCast(
  trace: Trace,
  player: PlayerId,
  oid: ObjectId,
  card: CastableCard,
): Trace {
  const pendingFreeCast: PendingFreeCast = {
    player,
    oid,
    from: 'exile',
    card,
    optional: true,
    suspend: true,
    sourceOid: oid,
    controller: player,
    remaining: [],
    x: null,
    objectToGraveyard: null,
    tally: NOTHING_TALLIED,
    deferredTriggers: [],
  };
  return withState(trace, {
    ...withTurn(trace.state, { priority: null, awaiting: 'freeCast', awaitingPlayer: player }),
    pendingFreeCast,
  });
}

/** CR 702.85: stop at the first cheaper nonland even if it cannot be cast. */
export function resolveCascade(
  trace: Trace,
  controller: PlayerId,
  sourceOid: ObjectId,
  manaValue: number,
  since: number,
): Trace {
  const batch: PendingExiledBatchCard[] = [];
  let current = trace;
  for (const oid of trace.state.players[controller].library) {
    current = moveObject(current, oid, 'exile');
    const object = tryObject(current.state, oid);
    if (object?.zone !== 'exile') continue;
    const candidate = { oid, incarnation: object.incarnation ?? 0 };
    batch.push(candidate);
    const card = object.card;
    if (!isCastable(card) || cardManaValue(card) >= manaValue) continue;
    const pending = awaitOriginalCardCasts(current, [{ ...candidate, card }], undefined, {
      controller,
      sourceOid,
      remaining: [],
      x: null,
      objectToGraveyard: null,
      tally: NOTHING_TALLIED,
      deferredTriggers: collectTriggers(current, since),
      cascade: { manaValue, batch },
    });
    if (pending !== null) return pending;
    break;
  }
  return bottomCascadeBatch(current, controller, batch);
}

/**
 * CR 702.94a: as the revealed card's linked trigger resolves, its owner may cast
 * it for the miracle cost, ignoring timing, if it is still the card that was
 * drawn and is still in hand. A trigger that finds no legal cast simply ends.
 */
export function resolveMiracle(trace: Trace, miracle: PendingMiracle, since: number): Trace {
  const object = tryObject(trace.state, miracle.oid);
  if (
    object?.zone !== 'hand' ||
    object.owner !== miracle.player ||
    (object.incarnation ?? 0) !== miracle.incarnation ||
    !isCastable(object.card)
  ) {
    return trace;
  }
  const pendingFreeCast: PendingFreeCast = {
    player: miracle.player,
    oid: miracle.oid,
    from: 'hand',
    sourceOid: miracle.oid,
    controller: miracle.player,
    remaining: [],
    x: null,
    objectToGraveyard: null,
    tally: NOTHING_TALLIED,
    deferredTriggers: collectTriggers(trace, since),
    optional: true,
    miracle: true,
  };
  const pending = withState(trace, {
    ...withTurn(trace.state, { priority: null, awaiting: 'freeCast', awaitingPlayer: miracle.player }),
    pendingFreeCast,
  });
  return miracleOptionsForCard(pending.state, miracle.player, miracle.oid, object.card, 1).items.length > 0
    ? pending
    : trace;
}

/**
 * CR 702.88a: at the beginning of the spell's controller's next upkeep, they
 * may cast the exiled card from exile without paying its mana cost. If the
 * card is no longer that exile incarnation or cannot legally be cast (e.g. no
 * legal targets), the delayed trigger resolves without pausing.
 */
export function resolveCipher(
  trace: Trace,
  link: EncodedCipherLink,
  controller: PlayerId,
  since: number,
): Trace {
  const object = tryObject(trace.state, link.exiledOid);
  if (object?.zone !== 'exile' || (object.incarnation ?? 0) !== link.exiledIncarnation) {
    return trace;
  }
  const paused = awaitCopiedCardCasts(
    trace,
    [{ oid: link.exiledOid, incarnation: link.exiledIncarnation, card: link.sourceCard }],
    {
      optional: true,
      sourceOid: link.hostOid,
      controller,
      remaining: [],
      x: null,
      objectToGraveyard: null,
      tally: NOTHING_TALLIED,
      deferredTriggers: collectTriggers(trace, since),
    },
  );
  return paused ?? trace;
}

export function resolveRebound(trace: Trace, delayed: DelayedRebound, since: number): Trace {
  const object = tryObject(trace.state, delayed.oid);
  if (
    object?.zone !== 'exile' ||
    (object.incarnation ?? 0) !== delayed.incarnation ||
    !isCastable(object.card)
  ) {
    return trace;
  }
  const pendingFreeCast: PendingFreeCast = {
    player: delayed.controller,
    oid: delayed.oid,
    from: 'exile',
    card: object.card,
    optional: true,
    rebound: true,
    sourceOid: delayed.oid,
    controller: delayed.controller,
    remaining: [],
    x: null,
    objectToGraveyard: null,
    tally: NOTHING_TALLIED,
    deferredTriggers: collectTriggers(trace, since),
  };
  const pending = withState(trace, {
    ...withTurn(trace.state, { priority: null, awaiting: 'freeCast', awaitingPlayer: delayed.controller }),
    pendingFreeCast,
  });
  return freeCastOptionsForCard(pending.state, delayed.controller, delayed.oid, object.card, 1).items.length >
    0
    ? pending
    : trace;
}

function bottomCascadeBatch(trace: Trace, player: PlayerId, batch: readonly PendingExiledBatchCard[]): Trace {
  const survivors = new Set(
    batch.flatMap(({ oid, incarnation }) => {
      const object = tryObject(trace.state, oid);
      return object?.zone === 'exile' && (object.incarnation ?? 0) === incarnation ? [oid] : [];
    }),
  );
  // Publish the zone changes in the known exile order, not the hidden bottom order.
  let moved = trace;
  for (const oid of survivors) moved = putOnLibrary(moved, oid, 'bottom');
  const library = moved.state.players[player].library;
  const [bottom, rng] = shuffle(
    library.filter((oid) => survivors.has(oid)),
    moved.state.rng,
  );
  return withState(
    moved,
    updatePlayer({ ...moved.state, rng }, player, (seat) => ({
      ...seat,
      library: [...library.filter((oid) => !survivors.has(oid)), ...bottom],
    })),
  );
}

/** CR 702.73a: a changeling shares every creature type, so the printed list already expands. */
function sharesControlledCreatureType(state: GameState, controller: PlayerId, card: Card): boolean {
  if (card.kind !== 'creature') return false;
  const printed = printedCardSubtypes(card).filter((type) => CREATURE_TYPES.includes(type));
  return creaturesControlledBy(state, controller).some((creature) =>
    characteristicsOf(state, creature.oid).subtypes.some((type) => printed.includes(type)),
  );
}

/** A card already in a library goes to that library's bottom; `putOnLibrary` would leave it in place. */
function moveLibraryCardToBottom(trace: Trace, oid: ObjectId): Trace {
  const object = tryObject(trace.state, oid);
  if (object === undefined) return trace;
  return withState(
    trace,
    updatePlayer(trace.state, object.owner, (seat) => ({
      ...seat,
      library: [...seat.library.filter((entry) => entry !== oid), oid],
    })),
  );
}

function finishFreeCastBatch(trace: Trace, pending: PendingFreeCast): Trace {
  if (pending.exileIfUncast === true) {
    return tryObject(trace.state, pending.oid)?.zone === 'library'
      ? moveObject(trace, pending.oid, 'exile')
      : trace;
  }
  if (pending.bottomIfUncast === true) {
    // The revealed card is still in the library exactly when it was not cast (CR 608.2c).
    return tryObject(trace.state, pending.oid)?.zone === 'library'
      ? moveLibraryCardToBottom(trace, pending.oid)
      : trace;
  }
  if (pending.cascade !== undefined) return bottomCascadeBatch(trace, pending.player, pending.cascade.batch);
  return pending.cleanupExileBatch === undefined ? trace : cleanExiledBatch(trace, pending.cleanupExileBatch);
}

/**
 * The cards in a library a `searchLibrary` filter may take (CR 701.19a).
 *
 * A library is a hidden zone, so no `CharacteristicMap` exists for anything in
 * it and CR 611.2c leaves each card exactly what is printed on it —
 * `selectPrintedByCardFilter` is the selector written for that, and this is a
 * second caller for it rather than a second matcher.
 */
export function searchableCards(
  state: GameState,
  player: PlayerId,
  filter: CardFilter,
  searcher: PlayerId = player,
): readonly ObjectId[] {
  const limit = searchLibraryTopLimit(state, searcher);
  const pool = limit === null ? state.players[player].library : state.players[player].library.slice(0, limit);
  return selectPrintedByCardFilter(state, pool, filter);
}

/**
 * The cards a `chooseFromGraveyard` may take, in seat order.
 *
 * `searchableCards` over the other zone, and the two differences are both in
 * the zone rather than in the predicate. A graveyard is public, so nothing here
 * is being un-concealed by building the list — it is the legal-answer list and
 * only that. And `whose` names one graveyard or both, where a search is always
 * the controller's own library, so the member list comes from
 * `graveyardMembers` (which walks `PLAYER_IDS` in seat order for `'each'`) and
 * the order two seats' cards appear in is a fact about the position rather than
 * about which literal was written first.
 */
export function graveyardChoiceCards(
  state: GameState,
  controller: PlayerId,
  whose: GraveyardOwner,
  filter: CardFilter,
): readonly ObjectId[] {
  const members =
    whose === 'each'
      ? graveyardMembers(state, 'each')
      : graveyardMembers(state, whose === 'you' ? controller : opponentOf(controller));
  return selectPrintedByCardFilter(state, members, filter);
}

/**
 * Where a search's destination puts a card, and whether it arrives tapped.
 *
 * The one place `SEARCH_DESTINATIONS`' third member is read back apart, which
 * is what its docblock in `@mtg/dsl` promises: everything upstream carries the
 * destination as one word, and `battlefieldTapped` becomes a zone plus a
 * boolean here and nowhere else. A second reader would be a second chance to
 * forget the tap.
 */
type SearchedCardZoneDestination = Exclude<SearchDestination, 'libraryTop'> | 'graveyard';

function searchDestinationZone(destination: SearchedCardZoneDestination): {
  zone: ZoneId;
  tapped: boolean;
} {
  return destination === 'hand'
    ? { zone: 'hand', tapped: false }
    : destination === 'graveyard'
      ? { zone: 'graveyard', tapped: false }
      : destination === 'exile'
        ? { zone: 'exile', tapped: false }
        : { zone: 'battlefield', tapped: destination === 'battlefieldTapped' };
}

/**
 * How many cards this search wants, resolved against the board it paused on.
 *
 * `evaluateAmount` with the `chosenX` arm answered here rather than there, for
 * the reason that function's own `chosenX` case gives: the chosen X is a fact
 * about the spell on the stack, and the runner is the caller that holds it.
 * Every other kind counts something `evaluateAmount` can see.
 *
 * Clamped at zero, because a computed count is arithmetic over a board and a
 * board can be empty. M13's mass-ramp sorcery searches for "X basic land cards,
 * where X is the number of lands you control", and cast with no lands it
 * searches for none, which under CR 701.19 is still a search: the seat is
 * offered only "find nothing", the shuffle still happens, and the log still
 * says a library was searched. Returning early instead would have made that
 * spell skip its own clause on an empty board.
 */
function searchCount(
  trace: Trace,
  count: Amount,
  since: number,
  controller: PlayerId,
  sourceOid: ObjectId,
  x: number | null,
  before: ResolutionTally,
): number {
  if (!isLiteralAmount(count) && count.kind === 'chosenX') return Math.max(0, x ?? 0);
  return Math.max(0, evaluateAmount(trace, count, since, controller, before, sourceOid));
}

/**
 * The matches still offerable once `taken` has been taken.
 *
 * `legal.ts`'s `selectionPool` at a different zone and for its exact reason:
 * the seat answers one card at a time, so "these two in either order" would be
 * two routes to one selection and two different recorded option indices for one
 * game. Restricting to the matches *after* the last one taken leaves one route,
 * and because `cards` is in library order the taken list is too.
 *
 * It slices the list the pause was built with rather than re-running
 * `searchableCards`, and that is not an optimization either: nothing moves
 * until the search finishes (`PendingSearch`), so the matched set is the same
 * set, and re-deriving it would be a second reading of one rule that could
 * disagree with the list the seat was actually shown.
 */
function searchCandidatesAfter(cards: readonly ObjectId[], last: ObjectId): readonly ObjectId[] {
  const at = cards.indexOf(last);
  // Unreachable: the answer was validated against this list before it arrived.
  if (at < 0) throw new Error(`searchCandidatesAfter: ${last} was found but is not a candidate`);
  return cards.slice(at + 1);
}

/** Sets `turn.awaiting` on the search question the record describes. */
function searchPause(trace: Trace, pendingSearch: PendingSearch): Trace {
  return withState(trace, {
    ...withTurn(trace.state, {
      priority: null,
      awaiting: 'searchLibrary',
      awaitingPlayer: pendingSearch.player,
    }),
    pendingSearch,
  });
}

function retainedControllerOf(step: PendingResolutionEffect): PlayerId {
  if (step.referentController === undefined) {
    throw new Error('a retained-controller search resolved without the destroyed permanent controller');
  }
  return step.referentController;
}

function awaitSearch(
  trace: Trace,
  sourceOid: ObjectId,
  controller: PlayerId,
  libraryOwner: PlayerId,
  selection:
    | { readonly kind: 'homogeneous'; readonly filter: CardFilter; readonly count: number }
    | { readonly kind: 'filterQuotas'; readonly quotas: readonly SearchFilterQuota[] },
  destination: SearchDestinationPlan,
  mayFail: boolean,
  reveal: boolean,
  remaining: readonly PendingResolutionEffect[],
  x: number | null,
  objectToGraveyard: ObjectId | null,
  tally: ResolutionTally,
  deferredTriggers: readonly PendingTrigger[],
  sourceBattlefieldIncarnation?: number,
  sourceCard?: InstantCard | SorceryCard,
  jaceArchitect?: {
    readonly ownersRemaining: readonly PlayerId[];
    readonly exiled: readonly PendingOriginalFreeCast[];
  },
  searchers?: {
    readonly searcher: PlayerId;
    readonly remaining: readonly PlayerId[];
    readonly optional: boolean;
  },
  castFoundWithoutManaUntilEndOfTurn?: true,
  nameGate?: 'search',
): Trace {
  const firstQuota = selection.kind === 'filterQuotas' ? selection.quotas[0] : undefined;
  if (selection.kind === 'filterQuotas' && firstQuota === undefined) {
    throw new Error('awaitSearch: a heterogeneous search needs at least one quota');
  }
  const filter = firstQuota?.filter ?? (selection.kind === 'homogeneous' ? selection.filter : {});
  const count =
    selection.kind === 'homogeneous'
      ? selection.count
      : selection.quotas.reduce((sum, quota) => sum + quota.count, 0);
  if (destination === 'libraryTop' && count !== 1) {
    throw new Error(
      'the library-top search destination places one chosen card on top; use a one-card search',
    );
  }
  const searchingSeat = searchers?.searcher ?? controller;
  const cards =
    count === 0 || searchers?.optional === true
      ? []
      : searchableCards(trace.state, libraryOwner, filter, searchingSeat);
  const pending: PendingSearch = {
    player: searchingSeat,
    libraryOwner,
    cards,
    destination,
    count,
    reveal,
    mayFail,
    taken: [],
    // The homogeneous arm only: a quota search's restriction is the quota's, and
    // it is already on the record twice over (`activeFilterQuota` and
    // `remainingFilterQuotas`). Writing both would leave a reader two fields
    // that can disagree.
    ...(selection.kind === 'homogeneous' ? { filter: selection.filter } : {}),
    ...(firstQuota === undefined
      ? {}
      : {
          activeFilterQuota: firstQuota,
          remainingFilterQuotas: selection.kind === 'filterQuotas' ? selection.quotas.slice(1) : [],
          activeFilterQuotaTaken: 0,
        }),
    sourceOid,
    ...(sourceCard === undefined ? {} : { sourceCard }),
    controller,
    remaining,
    x,
    objectToGraveyard,
    tally,
    deferredTriggers,
    ...(sourceBattlefieldIncarnation === undefined ? {} : { sourceBattlefieldIncarnation }),
    ...(jaceArchitect === undefined
      ? {}
      : {
          jaceArchitectOwnersRemaining: jaceArchitect.ownersRemaining,
          jaceArchitectExiled: jaceArchitect.exiled,
        }),
    ...(searchers === undefined ? {} : { searchersRemaining: searchers.remaining }),
    ...(searchers?.optional === true ? { optional: true as const } : {}),
    ...(castFoundWithoutManaUntilEndOfTurn === undefined ? {} : { castFoundWithoutManaUntilEndOfTurn }),
    ...(nameGate === undefined ? {} : { nameGate }),
  };
  if (cards.length > 0 || pending.mayFail || pending.optional === true) return searchPause(trace, pending);
  return completeSearch(
    emit(trace, { type: 'librarySearched', player: searchingSeat, found: false }),
    pending,
    [],
    null,
  );
}

/** Opens Jace's controller-chosen nonland search over both players' libraries. */
export function beginJaceArchitectSearchAndCast(
  trace: Trace,
  sourceOid: ObjectId,
  controller: PlayerId,
): Trace {
  const owners = [controller, opponentOf(controller)] as const;
  return awaitSearch(
    trace,
    sourceOid,
    controller,
    owners[0],
    { kind: 'homogeneous', filter: { excludeCardTypes: ['land'] }, count: 1 },
    'exile',
    true,
    false,
    [],
    null,
    null,
    NOTHING_TALLIED,
    [],
    undefined,
    undefined,
    { ownersRemaining: owners.slice(1), exiled: [] },
  );
}

/**
 * Banks the resolution and stops on the graveyard's question.
 *
 * `awaitSearch` with the library swapped out, and it is a separate function
 * rather than a widened one for the reason the two pending records are separate
 * types: a search shuffles afterwards and un-conceals a window, and this does
 * neither. Sharing the banker would have meant one function whose body is two
 * bodies behind a flag, which is what `state.ts`'s "one pending record per
 * question" is a rule against.
 *
 * The caller has already established that `cards` is non-empty. A choice with
 * only "take nothing" on it is a prompt with nothing on it, and
 * `awaitHandDiscard`'s docblock argues the case at the other pausing effect.
 *
 * It takes the whole effect where `awaitSearch` takes a destination, because
 * three of this effect's fields are read at the arrival rather than at the
 * pause and a fourth positional parameter for each of them is a signature
 * nobody can call correctly.
 */
function awaitGraveyardChoice(
  trace: Trace,
  sourceOid: ObjectId,
  controller: PlayerId,
  cards: readonly ObjectId[],
  effect: GraveyardChoiceEffect,
  remaining: readonly PendingResolutionEffect[],
  x: number | null,
  objectToGraveyard: ObjectId | null,
  tally: ResolutionTally,
  deferredTriggers: readonly PendingTrigger[],
  sourceCard?: InstantCard | SorceryCard,
  repeat?: true,
): Trace {
  const pendingGraveyardChoice: PendingGraveyardChoice = {
    player: controller,
    cards,
    filter: effect.filter,
    destination: effect.destination,
    ...(effect.control === undefined ? {} : { control: effect.control }),
    ...(effect.alsoBecomes === undefined ? {} : { alsoBecomes: effect.alsoBecomes }),
    ...(repeat === undefined ? {} : { repeat }),
    sourceOid,
    ...(sourceCard === undefined ? {} : { sourceCard }),
    controller,
    remaining,
    x,
    objectToGraveyard,
    tally,
    deferredTriggers,
  };
  return withState(trace, {
    ...withTurn(trace.state, {
      priority: null,
      awaiting: 'graveyardChoice',
      awaitingPlayer: controller,
    }),
    pendingGraveyardChoice,
  });
}

/**
 * Banks the resolution and stops on CR 701.8's question, or declines to stop.
 *
 * Returns `null` when there is nothing to ask, and the caller then carries on
 * with the next effect rather than pausing. Three ways that happens, and each
 * is a rule rather than a guard against a caller bug:
 *
 *  - the effect is not aimed at a player (CR 115.7's target has become illegal,
 *    or the printed text names a permanent), so no hand is named;
 *  - the hand is empty, or a printed filter matches none of it, and CR 701.8a's
 *    "discards as many as possible" is zero cards. A decision with one legal
 *    answer and that answer empty is a prompt with nothing on it;
 *  - the cards the chooser may name are at or below the count, so all of them
 *    go and no choice is involved. The caller discards them itself.
 *
 * The third case is why `choosable` arrives *clamped*: `count` is never larger
 * than that list here, so `legal.ts` can enumerate without re-deriving the rule
 * and `validateSelection` can compare against a number it trusts. It is a
 * parameter rather than something this function derives, because the caller has
 * already computed it to decide whether to stop at all, and deriving it twice is
 * two chances for the pause and the enumeration to disagree about what the card
 * offers.
 */
function awaitHandDiscard(
  trace: Trace,
  sourceOid: ObjectId,
  controller: PlayerId,
  chooser: PlayerId,
  owner: PlayerId,
  count: number,
  choosable: readonly ObjectId[],
  revealed: boolean,
  remaining: readonly PendingResolutionEffect[],
  x: number | null,
  objectToGraveyard: ObjectId | null,
  tally: ResolutionTally,
  deferredTriggers: readonly PendingTrigger[],
  sourceCard?: InstantCard | SorceryCard,
  unlessSingleOids?: readonly ObjectId[],
): Trace {
  const pendingHandDiscard: PendingHandDiscard = {
    player: chooser,
    owner,
    count,
    cards: [...trace.state.players[owner].hand],
    choosable: [...choosable],
    ...(unlessSingleOids !== undefined && unlessSingleOids.length > 0
      ? { unlessSingleOids: [...unlessSingleOids] }
      : {}),
    revealed,
    sourceOid,
    ...(sourceCard === undefined ? {} : { sourceCard }),
    controller,
    remaining,
    x,
    objectToGraveyard,
    tally,
    deferredTriggers,
  };
  return withState(trace, {
    ...withTurn(trace.state, {
      priority: null,
      awaiting: 'handDiscard',
      awaitingPlayer: chooser,
    }),
    pendingHandDiscard,
  });
}

function awaitRevealedHandChoice(
  trace: Trace,
  sourceOid: ObjectId,
  controller: PlayerId,
  owner: PlayerId,
  choosable: readonly ObjectId[],
  outcome: PendingRevealedHandChoice['outcome'],
  remaining: readonly PendingResolutionEffect[],
  x: number | null,
  objectToGraveyard: ObjectId | null,
  tally: ResolutionTally,
  deferredTriggers: readonly PendingTrigger[],
  sourceCard?: InstantCard | SorceryCard,
  linkToSource?: true,
  sourceBattlefieldIncarnation?: number,
): Trace {
  const pendingRevealedHandChoice: PendingRevealedHandChoice = {
    player: controller,
    owner,
    cards: [...trace.state.players[owner].hand],
    choosable: [...choosable],
    ...(linkToSource === true ? { linkToSource: true as const } : {}),
    ...(sourceBattlefieldIncarnation === undefined ? {} : { sourceBattlefieldIncarnation }),
    outcome,
    sourceOid,
    ...(sourceCard === undefined ? {} : { sourceCard }),
    controller,
    remaining,
    x,
    objectToGraveyard,
    tally,
    deferredTriggers,
  };
  return withState(trace, {
    ...withTurn(trace.state, {
      priority: null,
      awaiting: 'revealedHandChoice',
      awaitingPlayer: controller,
    }),
    pendingRevealedHandChoice,
  });
}

/**
 * Banks the resolution and stops on CR 701.17's question.
 *
 * `awaitGraveyardChoice` with the graveyard swapped for the battlefield, and
 * the caller has already established that `permanents` holds at least two
 * candidates — `applyResolutionEffects`'s branch below resolves zero and one
 * without asking, the same forced-answer test `awaitHandDiscard` applies to
 * CR 701.8a. No "decline" arm exists here because none is printed: CR 701.17a
 * leaves a controller with a legal filtered permanent no way to keep it.
 */
function awaitPermanentSacrifice(
  trace: Trace,
  sourceOid: ObjectId,
  controller: PlayerId,
  player: PlayerId,
  permanents: readonly ObjectId[],
  remainingCount: number,
  remainingGroups: readonly PendingPermanentSacrificeGroup[],
  chosen: readonly PendingPermanentSacrificeChoice[],
  remaining: readonly PendingResolutionEffect[],
  x: number | null,
  objectToGraveyard: ObjectId | null,
  tally: ResolutionTally,
  deferredTriggers: readonly PendingTrigger[],
  sourceCard?: InstantCard | SorceryCard,
): Trace {
  const pendingPermanentSacrifice: PendingPermanentSacrifice = {
    player,
    permanents,
    remainingCount,
    remainingGroups,
    chosen,
    sourceOid,
    ...(sourceCard === undefined ? {} : { sourceCard }),
    controller,
    remaining,
    x,
    objectToGraveyard,
    tally,
    deferredTriggers,
  };
  return withState(trace, {
    ...withTurn(trace.state, {
      priority: null,
      awaiting: 'permanentSacrifice',
      awaitingPlayer: player,
    }),
    pendingPermanentSacrifice,
  });
}

/** Banks one mandatory public-zone choice over controlled permanents. */
function awaitBattlefieldChoice(
  trace: Trace,
  sourceOid: ObjectId,
  controller: PlayerId,
  permanents: readonly PendingPermanentUntapChoice[],
  filter: TargetFilter,
  destination: 'hand',
  remaining: readonly PendingResolutionEffect[],
  x: number | null,
  objectToGraveyard: ObjectId | null,
  tally: ResolutionTally,
  deferredTriggers: readonly PendingTrigger[],
  sourceCard?: InstantCard | SorceryCard,
  surveilIfAnotherDesertReturned?: true,
  sourceIncarnationAtStackCreation?: number,
  moveAura?: { readonly auraOid: ObjectId; readonly auraIncarnation: number },
): Trace {
  const pendingBattlefieldChoice: PendingBattlefieldChoice = {
    player: controller,
    permanents,
    filter,
    destination,
    ...(moveAura === undefined ? {} : { moveAura }),
    sourceOid,
    ...(surveilIfAnotherDesertReturned === undefined ? {} : { surveilIfAnotherDesertReturned }),
    ...(sourceIncarnationAtStackCreation === undefined ? {} : { sourceIncarnationAtStackCreation }),
    ...(sourceCard === undefined ? {} : { sourceCard }),
    controller,
    remaining,
    x,
    objectToGraveyard,
    tally,
    deferredTriggers,
  };
  return withState(trace, {
    ...withTurn(trace.state, {
      priority: null,
      awaiting: 'battlefieldChoice',
      awaitingPlayer: controller,
    }),
    pendingBattlefieldChoice,
  });
}

/** Banks CR 702.95a's optional pairing for its controller's answer. */
function awaitSoulbondPair(
  trace: Trace,
  sourceOid: ObjectId,
  sourceIncarnation: number,
  controller: PlayerId,
  partners: readonly PendingPermanentUntapChoice[],
  remaining: readonly PendingResolutionEffect[],
  x: number | null,
  objectToGraveyard: ObjectId | null,
  tally: ResolutionTally,
  deferredTriggers: readonly PendingTrigger[],
  sourceCard?: InstantCard | SorceryCard,
): Trace {
  const pendingSoulbondPair: PendingSoulbondPair = {
    player: controller,
    partners,
    sourceOid,
    sourceIncarnation,
    ...(sourceCard === undefined ? {} : { sourceCard }),
    controller,
    remaining,
    x,
    objectToGraveyard,
    tally,
    deferredTriggers,
  };
  return withState(trace, {
    ...withTurn(trace.state, { priority: null, awaiting: 'soulbondPair', awaitingPlayer: controller }),
    pendingSoulbondPair,
  });
}

/** Banks the creature selected to pay Faerie Impostor's return cost. */
export function awaitReturnAnotherCreatureChoice(
  trace: Trace,
  sourceOid: ObjectId,
  controller: PlayerId,
  creatures: readonly ObjectId[],
): Trace {
  const permanents = creatures.map((oid): PendingPermanentUntapChoice => ({
    oid,
    incarnation: lookupObject(trace.state.objects, oid)?.incarnation ?? 0,
  }));
  return awaitBattlefieldChoice(
    trace,
    sourceOid,
    controller,
    permanents,
    { cardTypes: ['creature'] },
    'hand',
    [],
    null,
    null,
    NOTHING_TALLIED,
    [],
  );
}

/** Banks CR 701.30's mandatory choice without turning it into a target. */
function awaitPopulate(
  trace: Trace,
  sourceOid: ObjectId,
  controller: PlayerId,
  tokens: readonly PendingPopulateCandidate[],
  remaining: readonly PendingResolutionEffect[],
  x: number | null,
  objectToGraveyard: ObjectId | null,
  tally: ResolutionTally,
  deferredTriggers: readonly PendingTrigger[],
  sourceCard?: InstantCard | SorceryCard,
): Trace {
  const pendingPopulate: PendingPopulate = {
    player: controller,
    tokens,
    sourceOid,
    ...(sourceCard === undefined ? {} : { sourceCard }),
    controller,
    remaining,
    x,
    objectToGraveyard,
    tally,
    deferredTriggers,
  };
  return withState(trace, {
    ...withTurn(trace.state, { priority: null, awaiting: 'populate', awaitingPlayer: controller }),
    pendingPopulate,
  });
}

function awaitPermanentUntap(
  trace: Trace,
  sourceOid: ObjectId,
  controller: PlayerId,
  permanents: readonly PendingPermanentUntapChoice[],
  chosen: readonly PendingPermanentUntapChoice[],
  remainingCount: number,
  filter: TargetFilter,
  remaining: readonly PendingResolutionEffect[],
  x: number | null,
  objectToGraveyard: ObjectId | null,
  tally: ResolutionTally,
  deferredTriggers: readonly PendingTrigger[],
  sourceCard?: InstantCard | SorceryCard,
): Trace {
  const pendingPermanentUntap: PendingPermanentUntap = {
    permanents,
    chosen,
    remainingCount,
    filter,
    sourceOid,
    ...(sourceCard === undefined ? {} : { sourceCard }),
    controller,
    remaining,
    x,
    objectToGraveyard,
    tally,
    deferredTriggers,
  };
  return withState(trace, {
    ...withTurn(trace.state, { priority: null, awaiting: 'permanentUntap', awaitingPlayer: controller }),
    pendingPermanentUntap,
  });
}

function awaitCardNameChoice(
  trace: Trace,
  sourceOid: ObjectId,
  controller: PlayerId,
  player: PlayerId,
  remainingPlayers: readonly PlayerId[],
  chosen: readonly ChosenCardName[],
  remaining: readonly PendingResolutionEffect[],
  x: number | null,
  objectToGraveyard: ObjectId | null,
  tally: ResolutionTally,
  deferredTriggers: readonly PendingTrigger[],
  sourceCard?: InstantCard | SorceryCard,
  targetPlayer?: PlayerId,
  searchedCard?: ObjectId,
): Trace {
  const pendingCardNameChoice: PendingCardNameChoice = {
    player,
    remainingPlayers,
    chosen,
    ...(targetPlayer === undefined ? {} : { targetPlayer }),
    ...(searchedCard === undefined ? {} : { searchedCard }),
    sourceOid,
    ...(sourceCard === undefined ? {} : { sourceCard }),
    controller,
    remaining,
    x,
    objectToGraveyard,
    tally,
    deferredTriggers,
  };
  return withState(trace, {
    ...withTurn(trace.state, { priority: null, awaiting: 'cardName', awaitingPlayer: player }),
    pendingCardNameChoice,
  });
}

function awaitNamedZoneExile(trace: Trace, pendingNamedZoneExile: PendingNamedZoneExile): Trace {
  return withState(trace, {
    ...withTurn(trace.state, {
      priority: null,
      awaiting: 'namedZoneExile',
      awaitingPlayer: pendingNamedZoneExile.player,
    }),
    pendingNamedZoneExile,
  });
}

const DEFAULT_SACRIFICE_FILTER: TargetFilter = { cardTypes: ['creature'] };

type PermanentSacrificePlan =
  | {
      readonly kind: 'complete';
      readonly chosen: readonly PendingPermanentSacrificeChoice[];
    }
  | {
      readonly kind: 'choice';
      readonly group: PendingPermanentSacrificeGroup;
      readonly remainingGroups: readonly PendingPermanentSacrificeGroup[];
      readonly chosen: readonly PendingPermanentSacrificeChoice[];
    };

/** Freezes every affected player's legal candidates before anybody chooses. */
function permanentSacrificeGroups(
  state: GameState,
  players: readonly PlayerId[],
  count: number,
  filter: SacrificeFilter,
  excludedOid?: ObjectId,
  greatestPower?: boolean,
): readonly PendingPermanentSacrificeGroup[] {
  const { tokenStatus, ...characteristics } = filter;
  return players.map((player) => {
    const matching = state.battlefield.filter(
      (oid) =>
        oid !== excludedOid &&
        controllerOf(state, oid) === player &&
        satisfiesTargetFilter(state, oid, characteristics) &&
        (tokenStatus === undefined ||
          (lookupObject(state.objects, oid)?.token === true) === (tokenStatus === 'token')),
    );
    const permanents =
      greatestPower === true && matching.length > 1
        ? (() => {
            const maxPower = Math.max(...matching.map((oid) => powerOf(state, oid)));
            return matching.filter((oid) => powerOf(state, oid) === maxPower);
          })()
        : matching;
    return { player, permanents, count: Math.min(count, permanents.length) };
  });
}

/** Banks forced groups until the next real choice, or completes the selection. */
function advancePermanentSacrifice(
  groups: readonly PendingPermanentSacrificeGroup[],
  chosen: readonly PendingPermanentSacrificeChoice[],
): PermanentSacrificePlan {
  let banked = [...chosen];
  for (const [index, group] of groups.entries()) {
    if (group.count === 0) continue;
    if (group.permanents.length <= group.count) {
      banked = [
        ...banked,
        ...group.permanents.map((oid): PendingPermanentSacrificeChoice => ({ oid, player: group.player })),
      ];
      continue;
    }
    return { kind: 'choice', group, remainingGroups: groups.slice(index + 1), chosen: banked };
  }
  return { kind: 'complete', chosen: banked };
}

/** Applies one simultaneous sacrifice action after every APNAP choice is banked. */
/**
 * CR 701.17c: the controller could not sacrifice, so the printed consequence of
 * failing applies in place of it. The source is tapped only while it is still
 * the same object that put this ability on the stack.
 */
function applyNoSacrificeFallback(
  trace: Trace,
  sourceOid: ObjectId,
  controller: PlayerId,
  fallback: NonNullable<Extract<Effect, { readonly kind: 'sacrificePermanent' }>['ifNoneSacrificed']>,
  step: PendingResolutionEffect,
): Trace {
  const source = tryObject(trace.state, sourceOid);
  const afterTap =
    fallback.tapSource === true &&
    source?.zone === 'battlefield' &&
    (step.sourceIncarnationAtStackCreation === undefined ||
      (source.incarnation ?? 0) === step.sourceIncarnationAtStackCreation)
      ? tapObject(trace, sourceOid)
      : trace;
  const afterSac =
    fallback.sacrificeSelf === true &&
    lookupObject(afterTap.state.objects, sourceOid)?.zone === 'battlefield' &&
    (step.sourceIncarnationAtStackCreation === undefined ||
      (lookupObject(afterTap.state.objects, sourceOid)?.incarnation ?? 0) ===
        step.sourceIncarnationAtStackCreation)
      ? sacrificePermanent(afterTap, sourceOid, controller)
      : afterTap;
  return fallback.loseLife === undefined ? afterSac : loseLife(afterSac, controller, fallback.loseLife);
}

function sacrificeChosenPermanents(trace: Trace, chosen: readonly PendingPermanentSacrificeChoice[]): Trace {
  return departTogether(trace, (start) =>
    chosen.reduce((current, choice) => sacrificePermanent(current, choice.oid, choice.player), start),
  );
}

function advancePermanentToKeep(trace: Trace, pending: PendingPermanentToKeep): Trace {
  if (pending.groups.length > 0) {
    return withState(trace, {
      ...withTurn(trace.state, {
        priority: null,
        awaiting: 'permanentToKeep',
        awaitingPlayer: pending.player,
      }),
      pendingPermanentToKeep: pending,
    });
  }
  const { pendingPermanentToKeep: _answered, ...withoutPending } = trace.state;
  const cleared = withState(trace, withTurn(withoutPending, { awaiting: null, awaitingPlayer: null }));
  const sacrifices = pending.affected
    .filter((candidate) => {
      const object = lookupObject(cleared.state.objects, candidate.oid);
      return (
        !pending.kept.includes(candidate.oid) &&
        object?.zone === 'battlefield' &&
        (object.incarnation ?? 0) === candidate.incarnation &&
        controllerOf(cleared.state, candidate.oid) === pending.player
      );
    })
    .map(({ oid }) => ({ oid, player: pending.player }));
  const since = cleared.events.length;
  const sacrificed = sacrificeChosenPermanents(cleared, sacrifices);
  return applyResolutionEffects(
    sacrificed,
    pending.sourceOid,
    pending.controller,
    pending.remaining,
    pending.x,
    pending.objectToGraveyard,
    tallyThrough(sacrificed, since, pending.tally),
    pending.deferredTriggers,
    pending.sourceCard,
  );
}

function pendingPilesPlayer(pending: PendingPermanentPiles): PlayerId {
  return pending.phase === 'separate' ? pending.separator : pending.target;
}

function advancePermanentPiles(trace: Trace, pending: PendingPermanentPiles): Trace {
  const assigned = pending.pileA.length + pending.pileB.length;
  const next: PendingPermanentPiles =
    pending.phase === 'separate' && assigned === pending.permanents.length
      ? { ...pending, phase: 'choose' }
      : pending;
  return withState(trace, {
    ...withTurn(trace.state, {
      priority: null,
      awaiting: 'permanentPiles',
      awaitingPlayer: pendingPilesPlayer(next),
    }),
    pendingPermanentPiles: next,
  });
}

export function answerPermanentPileAssignment(trace: Trace, pile: 0 | 1): Trace {
  const pending = trace.state.pendingPermanentPiles;
  if (pending?.phase !== 'separate')
    throw new Error('answerPermanentPileAssignment: no separation is pending');
  const oid = pending.permanents[pending.pileA.length + pending.pileB.length];
  if (oid === undefined)
    throw new Error('answerPermanentPileAssignment: every permanent is already in a pile');
  return advancePermanentPiles(
    trace,
    pile === 0
      ? { ...pending, pileA: [...pending.pileA, oid] }
      : { ...pending, pileB: [...pending.pileB, oid] },
  );
}

export function answerSacrificePile(trace: Trace, pile: 0 | 1): Trace {
  const pending = trace.state.pendingPermanentPiles;
  if (pending?.phase !== 'choose') throw new Error('answerSacrificePile: no pile choice is pending');
  const { pendingPermanentPiles: _answered, ...withoutPending } = trace.state;
  const cleared = withState(trace, withTurn(withoutPending, { awaiting: null, awaitingPlayer: null }));
  const since = cleared.events.length;
  const sacrificed = sacrificeChosenPermanents(
    cleared,
    (pile === 0 ? pending.pileA : pending.pileB).map((oid) => ({ oid, player: pending.target })),
  );
  return applyResolutionEffects(
    sacrificed,
    pending.sourceOid,
    pending.controller,
    pending.remaining,
    pending.x,
    pending.objectToGraveyard,
    tallyThrough(sacrificed, since, pending.tally),
    pending.deferredTriggers,
    pending.sourceCard,
  );
}

export function answerPermanentToKeep(trace: Trace, oid: ObjectId): Trace {
  const pending = trace.state.pendingPermanentToKeep;
  if (pending === undefined) throw new Error('answerPermanentToKeep: no keep choice is pending');
  return advancePermanentToKeep(trace, {
    ...pending,
    groups: pending.groups.slice(1),
    kept: [...pending.kept, oid],
  });
}

/**
 * Performs one seat's named discard action and reports it.
 *
 * Shared by the resolution answer below and by the discard *cost* in
 * `reduce.ts`'s `onActivateAbility`, because CR 701.8 is one action however it
 * was reached. The proposed destination is the owner's graveyard; a printed
 * hand-active replacement may rewrite that destination before `moveObject`
 * performs the ordinary zone change. `cause` distinguishes a spell or ability
 * controlled by an opponent from a self-discard, a cost, or cleanup. The
 * `cardsDiscarded` action record remains one event whichever destinations its
 * selected cards reach.
 */
export function discardFromHand(
  trace: Trace,
  player: PlayerId,
  oids: readonly ObjectId[],
  cause: DiscardCause | null,
  fromCycling = false,
): Trace {
  let current = trace;
  for (const oid of oids) {
    const object = tryObject(current.state, oid);
    if (object === undefined) throw new Error(`discardFromHand: unknown object ${oid}`);
    const intrinsic = handDiscardReplacementsFor(object.card, oid, player);
    const outcome = applyReplacements(
      current.state,
      { kind: 'discard', oid, player, cause, destination: 'graveyard' },
      undefined,
      intrinsic,
    );
    current = withState(current, { ...current.state, replacements: outcome.replacements });
    for (const id of outcome.appliedIds) {
      current = emit(current, { type: 'replacementApplied', id, event: 'discard' });
    }
    if (outcome.event !== null && outcome.event.kind === 'discard') {
      const hasMadness =
        outcome.event.destination === 'graveyard' &&
        object.card.keywordAbilities?.some((ability) => ability.kind === 'madness') === true;
      const dest = hasMadness ? 'exile' : outcome.event.destination;
      current = moveObject(current, oid, dest, fromCycling ? { fromCycling: true } : {});
      let movedObj = tryObject(current.state, oid);
      if (hasMadness && movedObj !== undefined && movedObj.zone === 'exile') {
        current = withState(current, putObject(current.state, { ...movedObj, madnessExiledBy: player }));
        movedObj = tryObject(current.state, oid);
      }
      const existingDiscards = current.state.turn.discardedThisTurn ?? [];
      current = withState(current, {
        ...current.state,
        turn: {
          ...current.state.turn,
          discardedThisTurn: [...existingDiscards, { player, oid, incarnation: movedObj?.incarnation ?? 0 }],
        },
      });
    }
  }
  return emit(current, { type: 'cardsDiscarded', player, oids: [...oids] });
}

/**
 * Applies a resolution until it finishes or reaches its next pausing effect.
 *
 * `since` is a mark in *this* reduction's event log and is recomputed at each
 * call, because a resumed resolution runs against a fresh log (`beginTrace`)
 * in which the events from before the pause do not appear. What that mark
 * therefore cannot answer on its own is a printed quantity counting what the
 * resolution has already done — "exile that player's creatures, scry 2, then
 * deal damage equal to the number of cards exiled this way" would read the
 * damage as 0. So the tally is banked at the pause (`tally` on `PendingScry`),
 * arrives back here as `before`, and is added to the span this call can see.
 * Everything else a resolution needs is still derived rather than threaded.
 *
 * Triggers have the opposite need. `settle` scans this whole log once the
 * resolution finishes, so a trigger raised in it must be banked only when a
 * pause ends the log first. `unbankedFrom` is the first event of this log not
 * yet banked; a caller that stays in the same log, a re-entry below or a
 * resumed answer, passes it instead of banking the span itself. Banking it
 * and then finishing fired every trigger of that span twice (#355).
 */
export function applyResolutionEffects(
  trace: Trace,
  sourceOid: ObjectId,
  controller: PlayerId,
  effects: readonly PendingResolutionEffect[],
  x: number | null,
  objectToGraveyard: ObjectId | null,
  before: ResolutionTally = NOTHING_TALLIED,
  deferredTriggers: readonly PendingTrigger[] = [],
  sourceCard?: InstantCard | SorceryCard,
  unbankedFrom?: number,
): Trace {
  let current = trace;
  const since = current.events.length;
  const bankFrom = unbankedFrom ?? since;
  for (const [index, step] of effects.entries()) {
    if (
      step.requiresSacrificeThisResolution === true &&
      (tallyThrough(current, since, before).sacrificedPermanents ?? 0) === 0
    ) {
      continue;
    }
    if (
      step.target !== null &&
      step.targetIncarnation !== undefined &&
      !targetIsCurrentIncarnation(current.state, step.target, step.targetIncarnation)
    ) {
      continue;
    }
    if (step.effect.kind === 'flipCoin') {
      const [pick, rng] = nextBelow(current.state.rng, 2);
      const result = pick === 1 ? 'win' : 'loss';
      current = emit(withState(current, { ...current.state, rng }), {
        type: 'coinFlipped',
        player: controller,
        sourceOid,
        result,
      });
      const selected = result === 'win' ? step.effect.winEffects : step.effect.loseEffects;
      const source = tryObject(current.state, sourceOid);
      const sourceTarget: Target | null =
        source?.zone === 'battlefield' ? { kind: 'permanent', oid: sourceOid } : null;
      // The flip's one chosen target was locked in on the stack, before the
      // coin, so it goes to the branch effect that owns that slot and to no
      // other; a branch that lost the flip never sees it.
      const slotEffect = targetSlotEffect(step.effect);
      const branch: readonly PendingResolutionEffect[] = (selected ?? []).map((effect) => ({
        effect,
        target:
          effect === slotEffect
            ? step.target
            : hasTarget(effect) && isSourceBodyOnlyTarget(effect.target.kind)
              ? sourceTarget
              : null,
        ...(step.sourceCharacteristics === undefined
          ? {}
          : { sourceCharacteristics: step.sourceCharacteristics }),
      }));
      return applyResolutionEffects(
        current,
        sourceOid,
        controller,
        [...branch, ...effects.slice(index + 1)],
        x,
        objectToGraveyard,
        tallyThrough(current, since, before),
        deferredTriggers,
        sourceCard,
        bankFrom,
      );
    }
    if (step.effect.kind === 'explore') {
      const exploreIterations =
        step.effect.printedReminder === undefined &&
        (step as { readonly doubledExplore?: true }).doubledExplore === true
          ? 1
          : exploreCountForPlayer(current.state, controller);
      const remainingSteps =
        exploreIterations > 1
          ? [
              ...Array.from({ length: exploreIterations - 1 }, () => ({
                ...step,
                effect: { kind: 'explore' as const },
                doubledExplore: true as const,
              })),
              ...effects.slice(index + 1),
            ]
          : effects.slice(index + 1);
      const top = current.state.players[controller].library[0];
      const topCard = top === undefined ? undefined : tryObject(current.state, top)?.card;
      const land = topCard !== undefined && printedCardTypes(topCard).includes('land');
      const revealed = top === undefined ? current : revealTopCards(current, controller, 1);
      const reported = emit(revealed, { type: 'explored', player: controller, oid: sourceOid, land });
      if (top !== undefined && land) {
        current = moveObject(reported, top, 'hand');
        if (exploreIterations > 1) {
          return applyResolutionEffects(
            current,
            sourceOid,
            controller,
            remainingSteps,
            x,
            objectToGraveyard,
            before,
            deferredTriggers,
            sourceCard,
            since,
          );
        }
        continue;
      }
      const countered = placeCounters(reported, sourceOid, 'plusOnePlusOne', 1, controller);
      if (top === undefined) {
        current = countered;
        continue;
      }
      const asked = awaitScry(
        countered,
        sourceOid,
        controller,
        1,
        remainingSteps,
        x,
        objectToGraveyard,
        tallyThrough(countered, since, before),
        [...deferredTriggers, ...collectTriggers(countered, bankFrom)],
        sourceCard,
        'surveil',
      );
      const pendingScry = asked.state.pendingScry;
      return pendingScry === undefined
        ? asked
        : withState(asked, { ...asked.state, pendingScry: { ...pendingScry, explore: true } });
    }
    if (step.effect.kind === 'scry' || step.effect.kind === 'surveil') {
      if (
        step.effect.kind === 'scry' &&
        step.effect.onlyIf !== undefined &&
        !conditionHolds(
          {
            state: current.state,
            battlefield: current.state.battlefield,
            map: derivedCharacteristics(current.state),
          },
          step.effect.onlyIf.condition,
          sourceOid,
          controller,
        )
      ) {
        continue;
      }
      return awaitScry(
        current,
        sourceOid,
        controller,
        step.effect.count,
        effects.slice(index + 1),
        x,
        objectToGraveyard,
        tallyThrough(current, since, before),
        [...deferredTriggers, ...collectTriggers(current, bankFrom)],
        sourceCard,
        step.effect.kind === 'surveil' ? 'surveil' : undefined,
      );
    }
    if (
      step.effect.kind === 'addMana' &&
      step.effect.distribution === 'anyCombinationOfColors' &&
      !isLiteralAmount(step.effect.amount)
    ) {
      const { distribution: _combination, amount: _live, ...single } = step.effect;
      const owed = evaluateAmount(current, step.effect.amount, since, controller, before, sourceOid);
      if (owed <= 0) continue;
      const choice = { ...single, amount: 1 as const };
      return awaitManaColor(
        current,
        sourceOid,
        controller,
        choice,
        [
          ...Array.from({ length: owed - 1 }, () => ({ effect: choice, target: null })),
          ...effects.slice(index + 1),
        ],
        x,
        objectToGraveyard,
        tallyThrough(current, since, before),
        [...deferredTriggers, ...collectTriggers(current, bankFrom)],
        sourceCard,
      );
    }
    if (step.effect.kind === 'addMana' && step.effect.distribution !== 'fixed') {
      const colors = resolveManaProduces(current.state, controller, step.effect.produces);
      if (colors.length === 0) continue;
      if (colors.length > 1) {
        return awaitManaColor(
          current,
          sourceOid,
          controller,
          { ...step.effect, produces: [...colors] },
          effects.slice(index + 1),
          x,
          objectToGraveyard,
          tallyThrough(current, since, before),
          [...deferredTriggers, ...collectTriggers(current, bankFrom)],
          sourceCard,
        );
      }
    }
    if (step.effect.kind === 'reorderTopLibrary') {
      return awaitTopLibrary(
        current,
        sourceOid,
        controller,
        'mayShuffle' in step.effect && step.effect.mayShuffle === true ? 'orderThenMayShuffle' : 'order',
        current.state.players[controller].library.slice(0, step.effect.count),
        effects.slice(index + 1),
        x,
        objectToGraveyard,
        tallyThrough(current, since, before),
        [...deferredTriggers, ...collectTriggers(current, bankFrom)],
        sourceCard,
      );
    }
    if (step.effect.kind === 'revealTopCardsToHandMatching' && step.effect.rest === 'bottom') {
      const revealed = current.state.players[controller].library.slice(0, step.effect.count);
      const taken = new Set(selectPrintedByCardFilter(current.state, revealed, step.effect.filter));
      current = revealTopCards(current, controller, step.effect.count);
      for (const oid of revealed) {
        if (taken.has(oid)) current = moveObject(current, oid, 'hand');
      }
      const rest = revealed.filter((oid) => !taken.has(oid));
      if (rest.length === 0) continue;
      if (rest.length === 1) {
        const tail = current.state.players[controller].library.slice(1);
        current = withState(
          current,
          updatePlayer(current.state, controller, (player) => ({
            ...player,
            library: [...tail, ...rest],
          })),
        );
        continue;
      }
      return awaitTopLibrary(
        current,
        sourceOid,
        controller,
        'order',
        rest,
        effects.slice(index + 1),
        x,
        objectToGraveyard,
        tallyThrough(current, since, before),
        [...deferredTriggers, ...collectTriggers(current, bankFrom)],
        sourceCard,
        undefined,
        undefined,
        undefined,
        undefined,
        'bottom',
      );
    }
    if (step.effect.kind === 'selectFromTopLibrary') {
      const libraryOwner = step.effect.target !== undefined ? playerOf(step.target) : controller;
      if (libraryOwner === null) continue;
      const cards = current.state.players[libraryOwner].library.slice(0, step.effect.count);
      if (!step.effect.optional && cards.length === 0) continue;
      const eligible = selectPrintedByCardFilter(current.state, cards, step.effect.filter);
      if (step.effect.rest === 'graveyard' && step.effect.revealAll === true) {
        current = revealTopCards(current, libraryOwner, step.effect.count);
      }
      return awaitTopLibrary(
        current,
        sourceOid,
        controller,
        'select',
        cards,
        effects.slice(index + 1),
        x,
        objectToGraveyard,
        tallyThrough(current, since, before),
        [...deferredTriggers, ...collectTriggers(current, bankFrom)],
        sourceCard,
        eligible,
        step.effect.rest,
        step.effect.revealAll,
        undefined,
        undefined,
        undefined,
        step.effect.rest === 'graveyard' &&
          step.effect.grislySalvageProfile !== true &&
          step.effect.destination !== 'top' &&
          (step.effect.revealAll === true || !step.effect.optional)
          ? true
          : undefined,
        step.effect.ifNoneTaken,
        step.effect.optional ? undefined : true,
        step.effect.take,
        undefined,
        step.effect.destination === 'top' ? 'top' : undefined,
      );
    }
    if (step.effect.kind === 'separateTopLibraryIntoPiles') {
      const cards = current.state.players[controller].library.slice(0, step.effect.count);
      current = revealTopCards(current, controller, step.effect.count);
      return awaitTopLibrary(
        current,
        sourceOid,
        controller,
        'partition',
        cards,
        effects.slice(index + 1),
        x,
        objectToGraveyard,
        tallyThrough(current, since, before),
        [...deferredTriggers, ...collectTriggers(current, bankFrom)],
        sourceCard,
        undefined,
        undefined,
        undefined,
        undefined,
        undefined,
        undefined,
        undefined,
        undefined,
        undefined,
        undefined,
        step.effect.separator === 'you' ? true : undefined,
      );
    }
    if (step.effect.kind === 'playRandomHandCardWithoutPayingManaCost') {
      const player = playerOf(step.target);
      if (player === null) continue;
      const hand = current.state.players[player].hand;
      if (hand.length === 0) continue;
      const [pick, rng] = nextBelow(current.state.rng, hand.length);
      const oid = hand[pick];
      if (oid === undefined) throw new Error('random hand play selected outside the hand');
      current = emit(withState(current, { ...current.state, rng }), {
        type: 'handRevealed',
        player,
        oids: [oid],
      });
      const object = tryObject(current.state, oid);
      if (object !== undefined && printedCardTypes(object.card).includes('land')) {
        current = moveObject(current, oid, 'battlefield', { controller: player });
        continue;
      }
      if (object === undefined || !isCastable(object.card)) continue;
      const pending = awaitFreeCast(
        current,
        sourceOid,
        controller,
        player,
        oid,
        effects.slice(index + 1),
        x,
        objectToGraveyard,
        tallyThrough(current, since, before),
        [...deferredTriggers, ...collectTriggers(current, bankFrom)],
        false,
        sourceCard,
      );
      if (freeCastOptionsForCard(pending.state, player, oid, object.card, 1).items.length === 0) continue;
      return pending;
    }
    if (step.effect.kind === 'revealTopCardMayPlayOrExile') {
      const top = current.state.players[controller].library[0];
      if (top === undefined) continue;
      current = revealTopCards(current, controller, 1);
      const revealed = tryObject(current.state, top);
      if (revealed !== undefined && printedCardTypes(revealed.card).includes('land')) {
        current =
          current.state.turn.landsPlayed < landPlaysAllowed(current.state, controller)
            ? moveObject(current, top, 'battlefield', { controller })
            : moveObject(current, top, 'exile');
        continue;
      }
      if (revealed !== undefined && isCastable(revealed.card)) {
        const asked = awaitFreeCast(
          current,
          sourceOid,
          controller,
          controller,
          top,
          effects.slice(index + 1),
          x,
          objectToGraveyard,
          tallyThrough(current, since, before),
          [...deferredTriggers, ...collectTriggers(current, bankFrom)],
          true,
          sourceCard,
          'library',
          'exile',
        );
        if (freeCastOptionsForCard(asked.state, controller, top, revealed.card, 1).items.length > 0)
          return asked;
      }
      current = moveObject(current, top, 'exile');
      continue;
    }
    if (step.effect.kind === 'revealTopPlayFreeOrExile') {
      const top = current.state.players[controller].library[0];
      if (top === undefined) continue;
      current = revealTopCards(current, controller, 1);
      const revealed = tryObject(current.state, top);
      if (revealed !== undefined && isCastable(revealed.card)) {
        const asked = awaitFreeCast(
          current,
          sourceOid,
          controller,
          controller,
          top,
          effects.slice(index + 1),
          x,
          objectToGraveyard,
          tallyThrough(current, since, before),
          [...deferredTriggers, ...collectTriggers(current, bankFrom)],
          true,
          sourceCard,
          'library',
          'exile',
        );
        if (freeCastOptionsForCard(asked.state, controller, top, revealed.card, 1).items.length > 0)
          return asked;
      }
      current = moveObject(current, top, 'exile');
      continue;
    }
    if (step.effect.kind === 'chooseCardInHandDiscardRest') {
      const owner = step.target?.kind === 'player' ? step.target.player : undefined;
      if (owner === undefined) continue;
      const choosable = [...current.state.players[owner].hand];
      if (choosable.length <= 1) continue;
      return awaitHandDiscard(
        current,
        sourceOid,
        controller,
        owner,
        owner,
        choosable.length - 1,
        choosable,
        false,
        effects.slice(index + 1),
        x,
        objectToGraveyard,
        tallyThrough(current, since, before),
        [...deferredTriggers, ...collectTriggers(current, bankFrom)],
        sourceCard,
      );
    }
    if (step.effect.kind === 'revealTopCreatureToBattlefieldOrMayBottom') {
      const top = current.state.players[controller].library[0];
      if (top === undefined) continue;
      current = revealTopCards(current, controller, 1);
      const revealed = tryObject(current.state, top);
      if (revealed !== undefined && revealed.card.kind === 'creature') {
        current = moveObject(current, top, 'battlefield', { controller });
      }
      continue;
    }
    if (step.effect.kind === 'revealTopCardMayCastSharingType') {
      const top = current.state.players[controller].library[0];
      if (top === undefined) continue;
      current = revealTopCards(current, controller, 1);
      const revealed = tryObject(current.state, top);
      if (
        revealed !== undefined &&
        isCastable(revealed.card) &&
        sharesControlledCreatureType(current.state, controller, revealed.card)
      ) {
        const asked = awaitFreeCast(
          current,
          sourceOid,
          controller,
          controller,
          top,
          effects.slice(index + 1),
          x,
          objectToGraveyard,
          tallyThrough(current, since, before),
          [...deferredTriggers, ...collectTriggers(current, bankFrom)],
          true,
          sourceCard,
          'library',
        );
        if (freeCastOptionsForCard(asked.state, controller, top, revealed.card, 1).items.length > 0)
          return asked;
      }
      current = moveLibraryCardToBottom(current, top);
      continue;
    }
    if (step.effect.kind === 'castCopiesOfCardsExiledThisResolutionWithoutPayingManaCosts') {
      if (step.effect.topXOriginalsProfile === true) {
        const chosenX = x ?? 0;
        const tops = current.state.players[controller].library.slice(0, chosenX);
        current = tops.reduce((next, oid) => moveObject(next, oid, 'exile'), current);
        const batch = tops.flatMap((oid): readonly PendingExiledBatchCard[] => {
          const object = tryObject(current.state, oid);
          return object?.zone === 'exile' ? [{ oid, incarnation: object.incarnation ?? 0 }] : [];
        });
        const candidates = batch.flatMap((candidate): readonly PendingOriginalFreeCast[] => {
          const object = tryObject(current.state, candidate.oid);
          const card = object?.card;
          return card !== undefined &&
            (card.kind === 'instant' || card.kind === 'sorcery') &&
            manaValue(card.manaCost) <= chosenX
            ? [{ ...candidate, card }]
            : [];
        });
        const continuation = {
          sourceOid,
          ...(sourceCard === undefined ? {} : { sourceCard }),
          controller,
          remaining: effects.slice(index + 1),
          x,
          objectToGraveyard,
          tally: tallyThrough(current, since, before),
          deferredTriggers: [...deferredTriggers, ...collectTriggers(current, bankFrom)],
        };
        const pending = awaitOriginalCardCasts(current, candidates, batch, continuation);
        if (pending !== null) return pending;
        current = cleanExiledBatch(current, batch);
        continue;
      }
      const candidates = copiedCardCandidates(current, since);
      const pending = awaitCopiedCardCasts(current, candidates, {
        sourceOid,
        ...(sourceCard === undefined ? {} : { sourceCard }),
        controller,
        remaining: effects.slice(index + 1),
        x,
        objectToGraveyard,
        tally: tallyThrough(current, since, before),
        deferredTriggers: [...deferredTriggers, ...collectTriggers(current, bankFrom)],
      });
      if (pending !== null) return pending;
      continue;
    }
    if (step.effect.kind === 'grantFlashbackUntilEndOfTurn') {
      const turn = current.state.turn.number;
      if (step.effect.scope === 'yourGraveyardInstantOrSorcery') {
        const snapshot = [...current.state.players[controller].graveyard];
        for (const oid of snapshot) {
          const object = tryObject(current.state, oid);
          if (
            object?.zone === 'graveyard' &&
            object.owner === controller &&
            (object.card.kind === 'instant' || object.card.kind === 'sorcery')
          ) {
            const cost = object.card.manaCost;
            current = withState(
              current,
              updateObject(current.state, oid, (existing) => ({
                ...existing,
                flashbackGrant: { turn, cost },
              })),
            );
          }
        }
        continue;
      }
      if (step.target?.kind !== 'card') continue;
      const object = tryObject(current.state, step.target.oid);
      if (
        object?.zone === 'graveyard' &&
        object.owner === controller &&
        (object.card.kind === 'instant' || object.card.kind === 'sorcery')
      ) {
        const cost = object.card.manaCost;
        current = withState(
          current,
          updateObject(current.state, step.target.oid, (existing) => ({
            ...existing,
            flashbackGrant: { turn, cost },
          })),
        );
      }
      continue;
    }
    if (step.effect.kind === 'transformSelf') {
      if (step.effect.ifCreatureCardDiscardedThisWay === true) {
        const discardedCreature =
          before.discardedCreatureCard === true ||
          current.events
            .slice(since)
            .some(
              (event) =>
                event.type === 'cardsDiscarded' &&
                event.oids.some((oid) => tryObject(current.state, oid)?.card.kind === 'creature'),
            );
        if (!discardedCreature) continue;
      }
      const source = tryObject(current.state, sourceOid);
      if (
        source?.zone !== 'battlefield' ||
        (source.incarnation ?? 0) !== (step.sourceIncarnationAtStackCreation ?? source.incarnation ?? 0)
      ) {
        continue;
      }
      if (
        step.effect.onlyIf !== undefined &&
        !conditionHolds(
          {
            state: current.state,
            battlefield: current.state.battlefield,
            map: derivedCharacteristics(current.state),
          },
          step.effect.onlyIf.condition,
          sourceOid,
          controller,
        )
      ) {
        continue;
      }
      if (step.effect.unattachFirst === true) current = unattach(current, sourceOid);
      if (step.effect.untapFirst === true) current = untapObject(current, sourceOid);
      if (step.effect.tapFirst === true) current = tapObject(current, sourceOid);
      current = transformSourceOf(
        current,
        {
          ...(step.sourceIncarnationAtStackCreation === undefined
            ? {}
            : { sourceIncarnationAtStackCreation: step.sourceIncarnationAtStackCreation }),
          ...(sourceCard === undefined ? {} : { sourceCard }),
        },
        sourceOid,
      );
      if (step.effect.untapAfter === true) current = untapObject(current, sourceOid);
      continue;
    }
    if (step.effect.kind === 'changeSpellTargets' || step.effect.kind === 'copySpell') {
      if (step.target === null || step.target.kind !== 'spell') continue;
      const targetOid = step.target.oid;
      const spellOwner =
        step.effect.kind === 'copySpell' && step.effect.spellSelection === 'controllerCopies'
          ? (current.state.stack.find((item) => item.oid === targetOid)?.controller ?? controller)
          : controller;
      const copies =
        step.effect.kind === 'copySpell'
          ? step.effect.insteadIfCopies !== undefined &&
            conditionHolds(
              {
                state: current.state,
                battlefield: current.state.battlefield,
                map: derivedCharacteristics(current.state),
              },
              step.effect.insteadIfCopies.condition,
              sourceOid,
              controller,
            )
            ? step.effect.insteadIfCopies.copies
            : step.effect.copies
          : undefined;
      return awaitSpellTargets(
        current,
        sourceOid,
        spellOwner,
        targetOid,
        step.effect.kind,
        effects.slice(index + 1),
        x,
        objectToGraveyard,
        tallyThrough(current, since, before),
        [...deferredTriggers, ...collectTriggers(current, bankFrom)],
        sourceCard,
        copies !== undefined ? copies - 1 : undefined,
      );
    }
    if (step.effect.kind === 'searchLibrary') {
      if (
        current.state.turn.playersCantSearchLibrariesThisTurn === true ||
        (step.effect.searcher === undefined &&
          staticPlayerRuleApplies(current.state, controller, 'opponentsCantSearchLibraries'))
      ) {
        if (current.state.turn.playersCantSearchLibrariesThisTurn === true) {
          const searchers =
            step.effect.searcher === 'eachPlayer'
              ? apnapOrder(current.state)
              : step.effect.searcher === 'thatPermanentsController'
                ? [retainedControllerOf(step)]
                : step.effect.searcher === 'thatPermanentsControllerThenYou'
                  ? [retainedControllerOf(step), controller]
                  : [controller];
          for (const searcher of searchers) {
            current = shuffleLibrary(current, searcher);
          }
        }
        continue;
      }
      const banked = tallyThrough(current, since, before);
      const filterQuotas = step.effect.filterQuotas;
      const overriddenCount =
        step.effect.insteadIfCount !== undefined &&
        conditionHolds(
          {
            state: current.state,
            battlefield: current.state.battlefield,
            map: derivedCharacteristics(current.state),
          },
          step.effect.insteadIfCount.condition,
          sourceOid,
          controller,
        )
          ? step.effect.insteadIfCount.count
          : step.effect.count;
      const printedCount = filterQuotas === undefined ? overriddenCount : undefined;
      const filter = step.effect.filter;
      if (filterQuotas === undefined && filter === undefined) {
        throw new Error('a homogeneous search needs a card filter');
      }
      const homogeneousFilter =
        step.effect.maxManaValueFromChosenX === true && x !== null
          ? { ...(filter ?? {}), maxManaValue: x }
          : (filter ?? {});
      const selection =
        filterQuotas !== undefined
          ? ({ kind: 'filterQuotas', quotas: filterQuotas } as const)
          : ({
              kind: 'homogeneous',
              filter: homogeneousFilter,
              count:
                step.effect.anyNumber === true
                  ? searchableCards(current.state, controller, homogeneousFilter).length
                  : printedCount === undefined
                    ? 1
                    : searchCount(
                        current,
                        step.effect.countIfSpellMastery !== undefined &&
                          selectPrintedByCardFilter(
                            current.state,
                            current.state.players[controller].graveyard,
                            { cardTypes: ['instant', 'sorcery'] },
                          ).length >= 2
                          ? step.effect.countIfSpellMastery
                          : printedCount,
                        since,
                        controller,
                        sourceOid,
                        x,
                        banked,
                      ),
            } as const);
      const searchers =
        step.effect.searcher === 'eachPlayer'
          ? apnapOrder(current.state)
          : step.effect.searcher === 'thatPermanentsController'
            ? [retainedControllerOf(step)]
            : step.effect.searcher === 'thatPermanentsControllerThenYou'
              ? [retainedControllerOf(step), controller]
              : undefined;
      const [firstSearcher, ...laterSearchers] = searchers ?? [];
      const activeSearcher = firstSearcher ?? controller;
      const morbidDestination =
        step.effect.morbidMayPutOntoBattlefield === true &&
        (current.state.turn.battlefieldDeparturesThisTurn ?? []).some(
          (departure) => departure.creature && departure.died,
        )
          ? 'battlefield'
          : step.effect.destination;
      const recorded = withState(
        current,
        withTurn(current.state, {
          playersWhoSearchedLibraryThisTurn: [
            ...(current.state.turn.playersWhoSearchedLibraryThisTurn ?? []),
            activeSearcher,
          ],
        }),
      );
      return awaitSearch(
        recorded,
        sourceOid,
        controller,
        firstSearcher ?? controller,
        selection,
        morbidDestination,
        step.effect.anyNumber === true ||
          filterQuotas !== undefined ||
          Object.keys(homogeneousFilter).length > 0 ||
          (printedCount !== undefined && (!isLiteralAmount(printedCount) || printedCount !== 1)),
        step.effect.reveal === true,
        effects.slice(index + 1),
        x,
        objectToGraveyard,
        banked,
        [...deferredTriggers, ...collectTriggers(current, bankFrom)],
        step.effect.destination === 'sourceLinkedExile' ? step.sourceBattlefieldIncarnation : undefined,
        sourceCard,
        undefined,
        firstSearcher === undefined
          ? undefined
          : {
              searcher: firstSearcher,
              remaining: laterSearchers,
              optional: step.effect.searcher !== 'eachPlayer',
            },
        step.effect.castFoundWithoutManaUntilEndOfTurn,
      );
    }
    if (step.effect.kind === 'exileNonbasicGraveyardAndMatchingLibrary') {
      const target = playerOf(step.target);
      if (target === null) continue;
      const exiled = exileNonbasicGraveyard(current, target);
      current = exiled.trace;
      const banked = tallyThrough(current, since, before);
      if (exiled.names.length === 0) {
        return applyResolutionEffects(
          shuffleLibrary(current, target),
          sourceOid,
          controller,
          effects.slice(index + 1),
          x,
          objectToGraveyard,
          banked,
          deferredTriggers,
          sourceCard,
          bankFrom,
        );
      }
      const heldTriggers = [...deferredTriggers, ...collectTriggers(current, bankFrom)];
      return awaitSearch(
        current,
        sourceOid,
        controller,
        target,
        {
          kind: 'homogeneous',
          filter: { names: [...exiled.names] },
          count: current.state.players[target].library.length,
        },
        'exile',
        true,
        false,
        effects.slice(index + 1),
        x,
        objectToGraveyard,
        banked,
        heldTriggers,
        undefined,
        sourceCard,
      );
    }
    if (step.effect.kind === 'eachPlayerNamesCardThenRevealsTop') {
      const [first, ...rest] = apnapOrder(current.state);
      if (first === undefined) continue;
      return awaitCardNameChoice(
        current,
        sourceOid,
        controller,
        first,
        rest,
        [],
        effects.slice(index + 1),
        x,
        objectToGraveyard,
        tallyThrough(current, since, before),
        [...deferredTriggers, ...collectTriggers(current, bankFrom)],
        sourceCard,
      );
    }
    if (step.effect.kind === 'searchLibraryThenOwnerNamesCard') {
      const victim = playerOf(step.target);
      if (victim === null) continue;
      return awaitSearch(
        current,
        sourceOid,
        controller,
        victim,
        { kind: 'homogeneous', filter: {}, count: 1 },
        'battlefield',
        false,
        false,
        effects.slice(index + 1),
        x,
        objectToGraveyard,
        tallyThrough(current, since, before),
        [...deferredTriggers, ...collectTriggers(current, bankFrom)],
        undefined,
        sourceCard,
        undefined,
        undefined,
        undefined,
        'search',
      );
    }
    if (step.effect.kind === 'nameNonlandCardAndExileMatchingOpponentZones') {
      const targetPlayer = playerOf(step.target);
      if (targetPlayer === null) continue;
      return awaitCardNameChoice(
        current,
        sourceOid,
        controller,
        controller,
        [],
        [],
        effects.slice(index + 1),
        x,
        objectToGraveyard,
        tallyThrough(current, since, before),
        [...deferredTriggers, ...collectTriggers(current, bankFrom)],
        sourceCard,
        targetPlayer,
      );
    }
    if (step.effect.kind === 'exileTopCardsMayPlay' && step.effect.duration === 'duringResolution') {
      const top = current.state.players[controller].library[0];
      if (top === undefined) continue;
      current = moveObject(current, top, 'exile');
      const exiled = tryObject(current.state, top);
      if (exiled?.zone !== 'exile' || !isCastable(exiled.card)) continue;
      const paused = awaitOriginalCardCasts(
        current,
        [{ oid: top, incarnation: exiled.incarnation ?? 0, card: exiled.card }],
        undefined,
        {
          sourceOid,
          ...(sourceCard === undefined ? {} : { sourceCard }),
          controller,
          remaining: effects.slice(index + 1),
          x,
          objectToGraveyard,
          tally: tallyThrough(current, since, before),
          deferredTriggers: [...deferredTriggers, ...collectTriggers(current, bankFrom)],
        },
        true,
      );
      if (paused !== null) return paused;
      continue;
    }
    if (step.effect.kind === 'chooseFromGraveyard') {
      // The one pausing effect that can decline to pause, and it declines on a
      // *board* fact rather than on a target: an empty graveyard, or one
      // holding nothing the filter matches, leaves a choice with one answer and
      // that answer "nothing". `awaitHandDiscard` refuses the same way at CR
      // 701.8a, and both are rules rather than guards — Disentomb cast with no
      // creature in the graveyard does nothing, which is what a card that says
      // "return target creature card" does when no such card exists.
      const cards = graveyardChoiceCards(current.state, controller, step.effect.whose, step.effect.filter);
      if (cards.length === 0) continue;
      return awaitGraveyardChoice(
        current,
        sourceOid,
        controller,
        cards,
        step.effect,
        effects.slice(index + 1),
        x,
        objectToGraveyard,
        tallyThrough(current, since, before),
        [...deferredTriggers, ...collectTriggers(current, bankFrom)],
        sourceCard,
      );
    }
    if (step.effect.kind === 'exileTopCardsPutOntoBattlefield') {
      const effect = step.effect;
      const top = current.state.players[controller].library.slice(0, effect.count);
      let exiled = current;
      for (const oid of top) exiled = moveObject(exiled, oid, 'exile');
      current = exiled;
      const eligible = selectPrintedByCardFilter(
        current.state,
        top.filter((oid) => lookupObject(current.state.objects, oid)?.zone === 'exile'),
        effect.filter,
      );
      if (eligible.length === 0) continue;
      return awaitGraveyardChoice(
        current,
        sourceOid,
        controller,
        eligible,
        { kind: 'chooseFromGraveyard', whose: 'you', filter: effect.filter, destination: 'battlefield' },
        effects.slice(index + 1),
        x,
        objectToGraveyard,
        tallyThrough(current, since, before),
        [...deferredTriggers, ...collectTriggers(current, bankFrom)],
        sourceCard,
        true,
      );
    }
    if (step.effect.kind === 'pairCreatures') {
      // CR 702.95a and 702.95c: the pairing is read off the board as the
      // ability resolves. The source must still be the incarnation that
      // triggered, and the later-entrant form pairs only the creature that
      // entered; the soulbond-on-entry form offers every unpaired creature.
      const entrant =
        step.effect.target.kind === 'triggeringCreature' && step.target?.kind === 'permanent'
          ? step.target.oid
          : undefined;
      const incarnation = lookupObject(current.state.objects, sourceOid)?.incarnation ?? 0;
      const expected = step.sourceIncarnationAtStackCreation ?? incarnation;
      const eligible = incarnation === expected ? pairCandidates(current.state, sourceOid, controller) : [];
      const partners = (entrant === undefined ? eligible : eligible.filter((oid) => oid === entrant)).map(
        (oid): PendingPermanentUntapChoice => ({
          oid,
          incarnation: lookupObject(current.state.objects, oid)?.incarnation ?? 0,
        }),
      );
      if (partners.length === 0) continue;
      return awaitSoulbondPair(
        current,
        sourceOid,
        expected,
        controller,
        partners,
        effects.slice(index + 1),
        x,
        objectToGraveyard,
        tallyThrough(current, since, before),
        [...deferredTriggers, ...collectTriggers(current, bankFrom)],
        sourceCard,
      );
    }
    if (step.effect.kind === 'moveAura') {
      const auraOid = step.target?.kind === 'permanent' ? step.target.oid : null;
      const aura = auraOid === null ? undefined : lookupObject(current.state.objects, auraOid);
      const hostOid = aura?.attachedTo;
      const host = hostOid === undefined ? undefined : lookupObject(current.state.objects, hostOid);
      if (
        aura === undefined ||
        aura.zone !== 'battlefield' ||
        host === undefined ||
        host.zone !== 'battlefield'
      ) {
        continue;
      }
      const hostController = controllerOf(current.state, host.oid);
      const candidates = current.state.battlefield
        .filter(
          (oid) =>
            oid !== host.oid &&
            controllerOf(current.state, oid) === hostController &&
            isAuraCard(aura.card) &&
            isLegalAuraHost(current.state, aura.card, oid) &&
            !isProtectedFrom(current.state, oid, aura.oid),
        )
        .map((oid): PendingPermanentUntapChoice => ({
          oid,
          incarnation: lookupObject(current.state.objects, oid)?.incarnation ?? 0,
        }));
      if (candidates.length === 0) continue;
      if (candidates.length === 1) {
        const only = candidates[0];
        if (only !== undefined) {
          current = attachAuraTo(current, aura.oid, only.oid);
        }
        continue;
      }
      return awaitBattlefieldChoice(
        current,
        sourceOid,
        controller,
        candidates,
        {},
        'hand',
        effects.slice(index + 1),
        x,
        objectToGraveyard,
        tallyThrough(current, since, before),
        [...deferredTriggers, ...collectTriggers(current, bankFrom)],
        sourceCard,
        undefined,
        undefined,
        { auraOid: aura.oid, auraIncarnation: aura.incarnation ?? 0 },
      );
    }
    if (step.effect.kind === 'chooseFromBattlefield') {
      const effect = step.effect;
      const excluded =
        effect.excludeSource === true &&
        (step.sourceIncarnationAtStackCreation === undefined ||
          (lookupObject(current.state.objects, sourceOid)?.incarnation ?? 0) ===
            step.sourceIncarnationAtStackCreation)
          ? sourceOid
          : undefined;
      const candidates = current.state.battlefield
        .filter(
          (oid) =>
            oid !== excluded &&
            controllerOf(current.state, oid) === controller &&
            satisfiesTargetFilter(current.state, oid, effect.filter),
        )
        .map((oid): PendingPermanentUntapChoice => ({
          oid,
          incarnation: lookupObject(current.state.objects, oid)?.incarnation ?? 0,
        }));
      if (candidates.length === 0) continue;
      if (candidates.length === 1) {
        const only = candidates[0];
        if (only !== undefined) {
          const beforeReturn = current.state;
          current = moveObject(current, only.oid, effect.destination);
          if (
            effect.surveilIfAnotherDesertReturned === true &&
            returnedAnotherDesert(
              beforeReturn,
              current.state,
              only.oid,
              sourceOid,
              step.sourceIncarnationAtStackCreation,
            )
          ) {
            return awaitScry(
              current,
              sourceOid,
              controller,
              1,
              effects.slice(index + 1),
              x,
              objectToGraveyard,
              tallyThrough(current, since, before),
              [...deferredTriggers, ...collectTriggers(current, bankFrom)],
              sourceCard,
              'surveil',
            );
          }
        }
        continue;
      }
      return awaitBattlefieldChoice(
        current,
        sourceOid,
        controller,
        candidates,
        effect.filter,
        effect.destination,
        effects.slice(index + 1),
        x,
        objectToGraveyard,
        tallyThrough(current, since, before),
        [...deferredTriggers, ...collectTriggers(current, bankFrom)],
        sourceCard,
        effect.surveilIfAnotherDesertReturned,
        step.sourceIncarnationAtStackCreation,
      );
    }
    if (step.effect.kind === 'populate') {
      const tokens = current.state.battlefield
        .filter((oid) => {
          const object = lookupObject(current.state.objects, oid);
          return (
            object?.token === true &&
            controllerOf(current.state, oid) === controller &&
            isCreatureObject(current.state, oid)
          );
        })
        .map((oid): PendingPopulateCandidate => ({
          oid,
          incarnation: lookupObject(current.state.objects, oid)?.incarnation ?? 0,
        }));
      if (tokens.length === 0) continue;
      return awaitPopulate(
        current,
        sourceOid,
        controller,
        tokens,
        effects.slice(index + 1),
        x,
        objectToGraveyard,
        tallyThrough(current, since, before),
        [...deferredTriggers, ...collectTriggers(current, bankFrom)],
        sourceCard,
      );
    }
    // A discard that names seats instead of a target is rewritten into one
    // step per seat before the branch below ever sees it, and rewriting is the
    // only shape that works here: CR 701.8's choice belongs to each hand's
    // owner, so a sweep over two seats owes two questions, and
    // `PendingHandDiscard` banks a *list of effects* rather than a
    // half-finished one. Handing the branch below the shape it already knows —
    // a discard aimed at one player — means a pause on the first seat carries
    // the seats after it along in `remaining`, with no second continuation
    // record and no per-seat state anywhere.
    //
    // The re-entry banks the tally and takes `since` fresh, and carries
    // `bankFrom` unchanged: a re-entry stays in this log, so its triggers are
    // banked only if a later effect pauses (see `applyResolutionEffects`).
    if (step.effect.kind === 'discardCards' && step.effect.players !== undefined) {
      const { players, ...perSeat } = step.effect;
      const seats = playersInSweep(current.state, players, controller);
      return applyResolutionEffects(
        current,
        sourceOid,
        controller,
        [
          ...seats.map((player) => ({ effect: perSeat, target: { kind: 'player', player } as const })),
          ...effects.slice(index + 1),
        ],
        x,
        objectToGraveyard,
        tallyThrough(current, since, before),
        deferredTriggers,
        sourceCard,
        bankFrom,
      );
    }
    // "If you control no artifacts, discard a card.": the condition is read as the instruction is
    // carried out (CR 608.2c), after the draw before it, and a false one skips the discard.
    if (step.effect.kind === 'discardCards' && step.effect.onlyIf !== undefined) {
      const state = current.state;
      const context = { state, battlefield: state.battlefield, map: derivedCharacteristics(state) };
      if (!conditionHolds(context, step.effect.onlyIf.condition, sourceOid, controller)) continue;
    }
    if (step.effect.kind === 'discardCards' && step.effect.unlessCondition !== undefined) {
      const state = current.state;
      const context = { state, battlefield: state.battlefield, map: derivedCharacteristics(state) };
      if (conditionHolds(context, step.effect.unlessCondition, sourceOid, controller)) continue;
    }
    if (step.effect.kind === 'discardCards' || step.effect.kind === 'chooseDiscard') {
      // One branch for two kinds, because CR 701.8 is one action and the two
      // differ only in who answers it. `chooseDiscard` also performs CR
      // 701.16a's reveal first, and that reveal is what licenses asking a seat
      // about cards in a hidden zone it does not own.
      const chooseDiscard = step.effect.kind === 'chooseDiscard';
      const owner =
        step.effect.kind === 'discardCards' &&
        step.effect.players === undefined &&
        step.effect.target.kind === 'noTarget' &&
        step.target === null
          ? controller
          : playerOf(step.target);
      if (owner === null) continue;
      if (chooseDiscard) {
        current = emit(current, {
          type: 'handRevealed',
          player: owner,
          oids: [...current.state.players[owner].hand],
        });
      }
      const hand = current.state.players[owner].hand;
      if (hand.length === 0) continue;
      // Which of the revealed cards the printed sentence lets the chooser name.
      // Only a `chooseDiscard` can carry a filter — a `discardCards` is answered
      // by the hand's own owner, and no printed card tells a player which of
      // their own cards they may pitch — so the whole hand is the answer
      // everywhere else, and the arithmetic below is unchanged for it.
      const choosable =
        chooseDiscard && step.effect.filter !== undefined
          ? selectPrintedByCardFilter(current.state, hand, step.effect.filter)
          : hand;
      // The reveal has already happened, so a hand with nothing the filter
      // matches is a Duress that showed the opponent's hand and took none of
      // it. That is the printed outcome, not a degenerate one.
      if (choosable.length === 0) continue;
      const countFrom = step.effect.kind === 'discardCards' ? step.effect.countFrom : undefined;
      if (countFrom === 'chosenX' && x === null) {
        throw new Error('chosen-X discard resolved without an X value');
      }
      const sourceObj = countFrom === 'timesKicked' ? tryObject(current.state, sourceOid) : undefined;
      const timesKicked =
        sourceObj?.zone === 'battlefield' ? (sourceObj.kicked ?? 0) : (sourceObj?.lastKnownKicked ?? 0);
      const discardCount =
        step.effect.count === 'all'
          ? choosable.length
          : countFrom === 'chosenX'
            ? x!
            : countFrom === 'timesKicked'
              ? timesKicked
              : countFrom === 'paidSacrificePower'
                ? Math.max(0, step.paidSacrificePower ?? 0)
                : step.effect.count;
      if (discardCount === 0) continue;
      const unlessSingleOids =
        step.effect.kind === 'discardCards' && step.effect.unlessDiscardCardType !== undefined
          ? selectPrintedByCardFilter(current.state, choosable, {
              cardTypes: [step.effect.unlessDiscardCardType],
            })
          : [];
      if (unlessSingleOids.length > 0) {
        if (choosable.length === 1) {
          current = discardFromHand(current, owner, choosable, { sourceOid, controller });
          continue;
        }
        return awaitHandDiscard(
          current,
          sourceOid,
          controller,
          owner,
          owner,
          Math.min(discardCount, choosable.length),
          choosable,
          false,
          effects.slice(index + 1),
          x,
          objectToGraveyard,
          tallyThrough(current, since, before),
          [...deferredTriggers, ...collectTriggers(current, bankFrom)],
          sourceCard,
          unlessSingleOids,
        );
      }
      // CR 701.8a discards as many as possible when the count exceeds what can
      // be discarded, and a count that takes every card the chooser may name
      // leaves no choice to ask about — so that case is performed here rather
      // than banked. The comparison is against `choosable` rather than the hand
      // because those are the cards CR 701.8a can actually reach.
      if (choosable.length <= discardCount) {
        current = discardFromHand(current, owner, choosable, { sourceOid, controller });
        continue;
      }
      if (step.effect.kind === 'discardCards' && step.effect.random === true) {
        const pool = [...choosable];
        const chosen: ObjectId[] = [];
        let rng = current.state.rng;
        for (let remaining = discardCount; remaining > 0; remaining -= 1) {
          const [pick, advanced] = nextBelow(rng, pool.length);
          rng = advanced;
          const [oid] = pool.splice(pick, 1);
          if (oid === undefined) throw new Error('random discard selected outside the hand');
          chosen.push(oid);
        }
        current = withState(current, { ...current.state, rng });
        current = discardFromHand(current, owner, chosen, { sourceOid, controller });
        continue;
      }
      return awaitHandDiscard(
        current,
        sourceOid,
        controller,
        chooseDiscard ? controller : owner,
        owner,
        discardCount,
        choosable,
        chooseDiscard,
        effects.slice(index + 1),
        x,
        objectToGraveyard,
        tallyThrough(current, since, before),
        [...deferredTriggers, ...collectTriggers(current, bankFrom)],
        sourceCard,
      );
    }
    if (step.effect.kind === 'chooseUpToSevenPermanentsFromHand') {
      const choosable = current.state.players[controller].hand.filter((oid) =>
        isPermanentCard(tryObject(current.state, oid)!.card),
      );
      if (choosable.length === 0) continue;
      return awaitRevealedHandChoice(
        current,
        sourceOid,
        controller,
        controller,
        choosable,
        { kind: 'putUpToSevenPermanentsOntoBattlefield', chosen: [] },
        effects.slice(index + 1),
        x,
        objectToGraveyard,
        tallyThrough(current, since, before),
        [...deferredTriggers, ...collectTriggers(current, bankFrom)],
        sourceCard,
      );
    }
    if (step.effect.kind === 'putCreatureFromHand') {
      const effect = step.effect;
      const hand = current.state.players[controller].hand;
      const choosable = selectPrintedByCardFilter(current.state, hand, {
        cardTypes: ['creature'],
        ...(effect.subtype === undefined ? {} : { subtypes: [effect.subtype] }),
      });
      if (choosable.length === 0) continue;
      return awaitRevealedHandChoice(
        current,
        sourceOid,
        controller,
        controller,
        choosable,
        {
          kind: 'putOntoBattlefield',
          tapped: false,
          ...(effect.grantHasteUntilEndOfTurn === true ? { grantHasteUntilEndOfTurn: true as const } : {}),
          ...(effect.grantHaste === true ? { grantHaste: true as const } : {}),
          ...(effect.sacrificeAtNextEndStep === true ? { sacrificeAtNextEndStep: true as const } : {}),
        },
        effects.slice(index + 1),
        x,
        objectToGraveyard,
        tallyThrough(current, since, before),
        [...deferredTriggers, ...collectTriggers(current, bankFrom)],
        sourceCard,
        undefined,
        step.sourceBattlefieldIncarnation,
      );
    }
    if (step.effect.kind === 'playTargetFromGraveyardFree') {
      if (step.target === null || step.target.kind !== 'card') continue;
      const targetOid = step.target.oid;
      const candidate = tryObject(current.state, targetOid);
      if (candidate?.zone !== 'graveyard' || candidate.owner !== controller) continue;
      if (!isCastable(candidate.card)) continue;
      return awaitFreeCast(
        current,
        sourceOid,
        controller,
        controller,
        targetOid,
        effects.slice(index + 1),
        x,
        objectToGraveyard,
        tallyThrough(current, since, before),
        [...deferredTriggers, ...collectTriggers(current, bankFrom)],
        step.effect.optional === true,
        sourceCard,
        'graveyard',
      );
    }
    if (step.effect.kind === 'mayDrawThenDiscard') {
      const effect = step.effect;
      if (
        effect.onlyIf !== undefined &&
        !conditionHolds(
          {
            state: current.state,
            battlefield: current.state.battlefield,
            map: derivedCharacteristics(current.state),
          },
          effect.onlyIf.condition,
          sourceOid,
          controller,
        )
      ) {
        continue;
      }
      return withState(current, {
        ...withTurn(current.state, { priority: null, awaiting: 'may', awaitingPlayer: controller }),
        pendingMayLoot: {
          player: controller,
          sourceOid,
          controller,
          remaining: effects.slice(index + 1),
          x,
          objectToGraveyard,
          tally: tallyThrough(current, since, before),
          deferredTriggers: [...deferredTriggers, ...collectTriggers(current, bankFrom)],
          ...(sourceCard === undefined ? {} : { sourceCard }),
        },
      });
    }
    if (step.effect.kind === 'transformSelfAndAttachToTargetCreatureControlledByTriggeringPlayer') {
      const targetOid = step.target?.kind === 'permanent' ? step.target.oid : null;
      const source = tryObject(current.state, sourceOid);
      if (
        source?.zone !== 'battlefield' ||
        (source.incarnation ?? 0) !== (step.sourceIncarnationAtStackCreation ?? source.incarnation ?? 0)
      ) {
        continue;
      }
      current = transformSourceOf(
        current,
        {
          ...(step.sourceIncarnationAtStackCreation === undefined
            ? {}
            : { sourceIncarnationAtStackCreation: step.sourceIncarnationAtStackCreation }),
          ...(sourceCard === undefined ? {} : { sourceCard }),
        },
        sourceOid,
      );
      if (targetOid !== null && isOnBattlefield(current.state, targetOid)) {
        current = attachAuraTo(current, sourceOid, targetOid);
      }
      continue;
    }
    if (step.effect.kind === 'sacrificeSubtypeOrTapAndDamageYou') {
      const subtype = step.effect.subtype;
      const candidates = current.state.battlefield.filter(
        (oid) => controllerOf(current.state, oid) === controller && hasSubtype(current.state, oid, subtype),
      );
      if (candidates.length === 0) {
        if (isOnBattlefield(current.state, sourceOid)) {
          current = tapObject(current, sourceOid);
        }
        const srcObj = tryObject(current.state, sourceOid);
        const onField = srcObj?.zone === 'battlefield';
        current = applyDamage(current, [
          {
            sourceOid,
            ...(srcObj === undefined ? {} : { sourceIncarnation: srcObj.incarnation ?? 0 }),
            controller,
            recipient: { kind: 'player', player: controller },
            amount: step.effect.damage,
            deathtouch: onField ? hasKeyword(current.state, sourceOid, 'deathtouch') : false,
            lifelink: onField ? hasKeyword(current.state, sourceOid, 'lifelink') : false,
            combat: false,
            preventable: true,
          },
        ]);
        continue;
      }
      current = sacrificePermanent(current, candidates[0]!, controller);
      continue;
    }
    if (step.effect.kind === 'searchLibraryForDistinctCurseAttachToEnchantedPlayer') {
      const auraObj = lookupObject(current.state.objects, sourceOid);
      const enchantedPlayer = auraObj?.attachedToPlayer;
      if (enchantedPlayer === undefined) continue;
      const attachedNames = new Set(
        current.state.battlefield
          .filter((oid) => lookupObject(current.state.objects, oid)?.attachedToPlayer === enchantedPlayer)
          .filter((oid) => hasSubtype(current.state, oid, 'Curse'))
          .map((oid) => lookupObject(current.state.objects, oid)?.card.name)
          .filter((n): n is string => n !== undefined),
      );
      const library = current.state.players[controller].library;
      const match = library.find((oid) => {
        const c = lookupObject(current.state.objects, oid)?.card;
        return (
          c !== undefined &&
          c.kind === 'enchantment' &&
          c.subtypes.includes('Curse') &&
          !attachedNames.has(c.name)
        );
      });
      if (match !== undefined) {
        current = moveObject(current, match, 'battlefield', {
          controller,
          auraHostPlayer: enchantedPlayer,
        });
      }
      current = shuffleLibrary(current, controller);
      continue;
    }
    if (step.effect.kind === 'lookTopRemovedCountersPutOneHandRestBottom') {
      const count = x ?? 0;
      const library = current.state.players[controller].library;
      const topCards = library.slice(0, Math.min(count, library.length));
      if (topCards.length === 0) continue;
      if (topCards.length === 1) {
        current = moveObject(current, topCards[0]!, 'hand');
        continue;
      }
      return awaitTopLibrary(
        current,
        sourceOid,
        controller,
        'select',
        topCards,
        effects.slice(index + 1),
        x,
        objectToGraveyard,
        tallyThrough(current, since, before),
        [...deferredTriggers, ...collectTriggers(current, bankFrom)],
        sourceCard,
        topCards,
        'bottom',
        undefined,
        undefined,
        undefined,
        undefined,
        undefined,
        undefined,
        true,
      );
    }
    if (step.effect.kind === 'sacrificeNontokenCreatureCreateTokensEqualToToughness') {
      const candidates = current.state.battlefield.filter((oid) => {
        const obj = tryObject(current.state, oid);
        return (
          obj !== undefined &&
          !obj.token &&
          controllerOf(current.state, oid) === controller &&
          hasCardType(current.state, oid, 'creature')
        );
      });
      if (candidates.length === 0) continue;
      const chosen = candidates[0]!;
      const toughness = toughnessOf(current.state, chosen);
      current = sacrificePermanent(current, chosen, controller);
      if (toughness > 0) {
        for (let t = 0; t < toughness; t += 1) {
          current = createToken(current, controller, step.effect.token);
        }
      }
      continue;
    }
    if (step.effect.kind === 'counterSpellMayCastSharingCardTypeFromHandFree') {
      const target = step.target;
      if (target === null || target.kind !== 'spell') continue;
      const entry = current.state.stack.find((candidate) => candidate.oid === target.oid);
      if (entry === undefined || entry.ability !== null) continue;
      const targetCardTypes = characteristicsOf(current.state, target.oid).cardTypes;
      current = counterStackEntry(current, target.oid, sourceOid);
      const hand = current.state.players[controller].hand;
      const candidates: PendingOriginalFreeCast[] = [];
      for (const cardOid of hand) {
        const cardObj = tryObject(current.state, cardOid);
        if (cardObj === undefined || !isCastable(cardObj.card)) continue;
        if (targetCardTypes.includes(cardObj.card.kind)) {
          candidates.push({ oid: cardOid, card: cardObj.card, incarnation: cardObj.incarnation ?? 0 });
        }
      }
      const first = candidates[0];
      if (first !== undefined) {
        const pendingFreeCast: PendingFreeCast = {
          sourceOid,
          ...(sourceCard === undefined ? {} : { sourceCard }),
          controller,
          player: controller,
          oid: first.oid,
          from: 'hand',
          originalCandidates: candidates,
          optional: true,
          maxCasts: 1,
          remaining: effects.slice(index + 1),
          x,
          objectToGraveyard,
          tally: tallyThrough(current, since, before),
          deferredTriggers: [...deferredTriggers, ...collectTriggers(current, bankFrom)],
        };
        const pending = withState(current, {
          ...withTurn(current.state, {
            priority: null,
            awaiting: 'freeCast',
            awaitingPlayer: controller,
          }),
          pendingFreeCast,
        });
        const hasCast = candidates.some(
          (candidate) =>
            freeCastOptionsForCard(pending.state, controller, candidate.oid, candidate.card, 1).items.length >
            0,
        );
        if (hasCast) return pending;
      }
      continue;
    }
    if (step.effect.kind === 'triggeringPlayerExilesCardFromHandYouMayPlayWhileExiled') {
      const victim = step.referentPlayer ?? opponentOf(controller);
      const hand = current.state.players[victim].hand;
      if (hand.length === 0) continue;
      const chosen = hand[0]!;
      current = moveObject(current, chosen, 'exile');
      const exiled = tryObject(current.state, chosen);
      if (exiled?.zone === 'exile') {
        current = withState(
          current,
          updateObject(current.state, chosen, (obj) => ({
            ...obj,
            exilePlayPermission: {
              player: controller,
              turn: current.state.turn.number,
              whileExiled: true,
            },
          })),
        );
      }
      continue;
    }
    if (step.effect.kind === 'eachOtherPlayerMayCopyTriggeringSpell') {
      const otherPlayer = opponentOf(controller);
      const topSpell = current.state.stack.find(
        (entry) => entry.ability === null && entry.controller !== otherPlayer,
      );
      if (topSpell !== undefined) {
        return awaitSpellTargets(
          current,
          sourceOid,
          otherPlayer,
          topSpell.oid,
          'copySpell',
          effects.slice(index + 1),
          x,
          objectToGraveyard,
          tallyThrough(current, since, before),
          [...deferredTriggers, ...collectTriggers(current, bankFrom)],
          sourceCard,
        );
      }
      continue;
    }
    if (step.effect.kind === 'discardOrChooseFromRevealedHandIf') {
      const targetPlayer = playerOf(step.target);
      if (targetPlayer === null) continue;
      const holds = conditionHolds(
        {
          state: current.state,
          battlefield: current.state.battlefield,
          map: derivedCharacteristics(current.state),
        },
        step.effect.insteadIf.condition,
        sourceOid,
        controller,
      );
      if (holds) {
        const hand = current.state.players[targetPlayer].hand;
        current = emit(current, { type: 'handRevealed', player: targetPlayer, oids: [...hand] });
        if (hand.length === 0) continue;
        return awaitHandDiscard(
          current,
          sourceOid,
          controller,
          controller,
          targetPlayer,
          step.effect.count,
          [...hand],
          true,
          effects.slice(index + 1),
          x,
          objectToGraveyard,
          tallyThrough(current, since, before),
          [...deferredTriggers, ...collectTriggers(current, bankFrom)],
          sourceCard,
        );
      }
      const hand = current.state.players[targetPlayer].hand;
      if (hand.length === 0) continue;
      if (hand.length <= step.effect.count) {
        current = discardFromHand(current, targetPlayer, [...hand], {
          sourceOid,
          controller,
        });
        continue;
      }
      return awaitHandDiscard(
        current,
        sourceOid,
        controller,
        targetPlayer,
        targetPlayer,
        step.effect.count,
        [...hand],
        false,
        effects.slice(index + 1),
        x,
        objectToGraveyard,
        tallyThrough(current, since, before),
        [...deferredTriggers, ...collectTriggers(current, bankFrom)],
        sourceCard,
      );
    }
    if (step.effect.kind === 'lookTopPutSharingCreatureTypeWithEnchantedOntoBattlefield') {
      const auraObj = lookupObject(current.state.objects, sourceOid);
      const hostOid = auraObj?.attachedTo;
      const cards = current.state.players[controller].library.slice(0, step.effect.count);
      if (cards.length === 0) continue;
      const hostTraits =
        hostOid !== undefined && isOnBattlefield(current.state, hostOid)
          ? characteristicsOf(current.state, hostOid)
          : undefined;
      const hostIsChangeling = hostTraits?.keywordAbilities.some((ab) => ab.kind === 'changeling') === true;
      const hostSubtypes = new Set(hostTraits?.subtypes ?? []);
      const eligible =
        hostTraits === undefined
          ? []
          : cards.filter((oid) => {
              const card = lookupObject(current.state.objects, oid)?.card;
              if (card === undefined || card.kind !== 'creature') return false;
              if (hostIsChangeling) return true;
              if (card.keywordAbilities?.some((ab) => ab.kind === 'changeling') === true) return true;
              return card.subtypes.some((subtype) => hostSubtypes.has(subtype));
            });
      return awaitTopLibrary(
        current,
        sourceOid,
        controller,
        'select',
        cards,
        effects.slice(index + 1),
        x,
        objectToGraveyard,
        tallyThrough(current, since, before),
        [...deferredTriggers, ...collectTriggers(current, bankFrom)],
        sourceCard,
        eligible,
        'bottom',
        undefined,
        undefined,
        undefined,
        undefined,
        undefined,
        undefined,
        undefined,
        undefined,
        undefined,
        'battlefield',
      );
    }
    if (step.effect.kind === 'chooseFromRevealedHand' || step.effect.kind === 'chooseFromHand') {
      const effect = step.effect;
      const owner = effect.kind === 'chooseFromHand' ? controller : playerOf(step.target);
      if (owner === null) continue;
      const hand = current.state.players[owner].hand;
      if (effect.kind === 'chooseFromRevealedHand') {
        current = emit(current, { type: 'handRevealed', player: owner, oids: [...hand] });
      }
      if (
        effect.kind === 'chooseFromRevealedHand' &&
        effect.outcome.kind === 'exileChosenUntilSourceLeaves'
      ) {
        const source = tryObject(current.state, sourceOid);
        if (
          step.sourceBattlefieldIncarnation === undefined ||
          source?.zone !== 'battlefield' ||
          (source.incarnation ?? 0) !== step.sourceBattlefieldIncarnation
        ) {
          continue;
        }
      }
      const filter: CardFilter =
        effect.kind === 'chooseFromRevealedHand'
          ? effect.filter
          : effect.cardKind === 'basicLand'
            ? { cardTypes: ['land'], supertypes: ['basic'] }
            : {
                cardTypes: [effect.cardKind],
                ...(effect.color === undefined ? {} : { colors: [effect.color] }),
              };
      const choosable = selectPrintedByCardFilter(current.state, hand, filter);
      if (choosable.length === 0) continue;
      return awaitRevealedHandChoice(
        current,
        sourceOid,
        controller,
        owner,
        choosable,
        effect.kind === 'chooseFromRevealedHand'
          ? effect.outcome
          : { kind: 'putOntoBattlefield', tapped: effect.entersTapped === true },
        effects.slice(index + 1),
        x,
        objectToGraveyard,
        tallyThrough(current, since, before),
        [...deferredTriggers, ...collectTriggers(current, bankFrom)],
        sourceCard,
        effect.kind === 'chooseFromRevealedHand' ? effect.linkToSource : undefined,
        step.sourceBattlefieldIncarnation,
      );
    }
    if (step.effect.kind === 'keepPermanentOfEachTypeThenSacrificeRest') {
      const player = opponentOf(controller);
      const affected = current.state.battlefield
        .filter((oid) => controllerOf(current.state, oid) === player)
        .map((oid) => ({ oid, incarnation: lookupObject(current.state.objects, oid)?.incarnation ?? 0 }));
      const types = ['artifact', 'battle', 'creature', 'enchantment', 'land', 'planeswalker'] as const;
      const groups = types
        .map((cardType) => ({
          cardType,
          permanents: affected.filter(({ oid }) => hasCardType(current.state, oid, cardType)),
        }))
        .filter((group) => group.permanents.length > 0);
      return advancePermanentToKeep(current, {
        player,
        affected,
        groups,
        kept: [],
        sourceOid,
        controller,
        ...(sourceCard === undefined ? {} : { sourceCard }),
        remaining: effects.slice(index + 1),
        x,
        objectToGraveyard,
        tally: tallyThrough(current, since, before),
        deferredTriggers: [...deferredTriggers, ...collectTriggers(current, bankFrom)],
      });
    }
    if (step.effect.kind === 'separateIntoPilesSacrifice') {
      const target = playerOf(step.target);
      if (target === null) continue;
      const permanents = current.state.battlefield.filter(
        (oid) => controllerOf(current.state, oid) === target,
      );
      if (permanents.length === 0) continue;
      return advancePermanentPiles(current, {
        phase: 'separate',
        separator: controller,
        target,
        permanents,
        pileA: permanents.slice(0, 1),
        pileB: [],
        sourceOid,
        controller,
        ...(sourceCard === undefined ? {} : { sourceCard }),
        remaining: effects.slice(index + 1),
        x,
        objectToGraveyard,
        tally: tallyThrough(current, since, before),
        deferredTriggers: [...deferredTriggers, ...collectTriggers(current, bankFrom)],
      });
    }
    if (step.effect.kind === 'sacrificeCreatureForReflexiveDestroy') {
      const sourceSnapshot = step.delayedSourceCard ?? tryObject(current.state, sourceOid)?.card;
      if (sourceSnapshot === undefined) throw new Error('optional sacrifice lost its source snapshot');
      const permanents = current.state.battlefield
        .filter(
          (oid) => controllerOf(current.state, oid) === controller && isCreatureObject(current.state, oid),
        )
        .map((oid) => ({ oid, incarnation: tryObject(current.state, oid)!.incarnation ?? 0 }));
      if (permanents.length === 0) continue;
      return awaitOptionalSacrifice(current, {
        player: controller,
        controller,
        sourceOid,
        sourceSnapshot,
        provenance: step,
        permanents,
        remaining: effects.slice(index + 1),
        x,
        objectToGraveyard,
        tally: tallyThrough(current, since, before),
        deferredTriggers: [...deferredTriggers, ...collectTriggers(current, bankFrom)],
        ...(sourceCard === undefined ? {} : { sourceCard }),
      });
    }
    if (step.effect.kind === 'sacrificePermanent') {
      // CR 101.4: every affected seat chooses in APNAP order, then all chosen
      // permanents are sacrificed together. Candidate groups are frozen before
      // the first pause, so an early choice cannot remove a type-changing
      // permanent and change what a later seat was required to choose among.
      const targetedPlayer = playerOf(step.target);
      const players =
        step.effect.players === undefined
          ? targetedPlayer === null
            ? step.effect.target.kind === 'noTarget'
              ? [controller]
              : []
            : [targetedPlayer]
          : playersInSweep(current.state, step.effect.players, controller);
      const groups = permanentSacrificeGroups(
        current.state,
        players,
        step.effect.count ?? 1,
        step.effect.filter ?? DEFAULT_SACRIFICE_FILTER,
        step.effect.excludeSource === true &&
          lookupObject(current.state.objects, sourceOid)?.zone === 'battlefield' &&
          (step.sourceIncarnationAtStackCreation === undefined ||
            (lookupObject(current.state.objects, sourceOid)?.incarnation ?? 0) ===
              step.sourceIncarnationAtStackCreation)
          ? sourceOid
          : undefined,
        step.effect.greatestPower,
      );
      const plan = advancePermanentSacrifice(groups, []);
      if (plan.kind === 'complete') {
        const sacrificedPower = plan.chosen[0] === undefined ? 0 : powerOf(current.state, plan.chosen[0].oid);
        const sacrificedToughness =
          plan.chosen[0] === undefined ? 0 : toughnessOf(current.state, plan.chosen[0].oid);
        const sacrificed = sacrificeChosenPermanents(current, plan.chosen);
        const fallback = step.effect.ifNoneSacrificed;
        const settled =
          plan.chosen.length > 0 || fallback === undefined
            ? sacrificed
            : applyNoSacrificeFallback(sacrificed, sourceOid, controller, fallback, step);
        return applyResolutionEffects(
          settled,
          sourceOid,
          controller,
          effects.slice(index + 1),
          x,
          objectToGraveyard,
          {
            ...tallyThrough(settled, since, before),
            sacrificedPermanents: (before.sacrificedPermanents ?? 0) + plan.chosen.length,
            sacrificedPermanentPower: sacrificedPower,
            sacrificedPermanentToughness: sacrificedToughness,
          },
          deferredTriggers,
          sourceCard,
          bankFrom,
        );
      }
      return awaitPermanentSacrifice(
        current,
        sourceOid,
        controller,
        plan.group.player,
        plan.group.permanents,
        plan.group.count,
        plan.remainingGroups,
        plan.chosen,
        effects.slice(index + 1),
        x,
        objectToGraveyard,
        tallyThrough(current, since, before),
        [...deferredTriggers, ...collectTriggers(current, bankFrom)],
        sourceCard,
      );
    }
    if (step.effect.kind === 'proliferate') {
      const candidates: ProliferationChoice[] = [];
      for (const oid of current.state.battlefield) {
        const object = lookupObject(current.state.objects, oid);
        if (object !== undefined && COUNTER_KINDS.some((kind) => counterCount(object.counters, kind) > 0)) {
          candidates.push({ kind: 'permanent', oid });
        }
      }
      for (const seat of current.state.players) {
        if ((seat.poison ?? 0) > 0 || (seat.energy ?? 0) > 0) {
          candidates.push({ kind: 'player', player: seat.id });
        }
      }
      if (candidates.length === 0) continue;
      return withState(current, {
        ...withTurn(current.state, { priority: null, awaiting: 'proliferate', awaitingPlayer: controller }),
        pendingProliferate: {
          candidates,
          selected: [],
          sourceOid,
          controller,
          remaining: effects.slice(index + 1),
          x,
          objectToGraveyard,
          tally: tallyThrough(current, since, before),
          deferredTriggers: [...deferredTriggers, ...collectTriggers(current, bankFrom)],
          ...(sourceCard === undefined ? {} : { sourceCard }),
        },
      });
    }
    const familyPause = (familyResolutionPauses() as Readonly<Record<string, ResolutionPause | undefined>>)[
      step.effect.kind
    ];
    if (familyPause !== undefined) {
      const paused = familyPause({
        current,
        step,
        sourceOid,
        controller,
        sourceCard,
        remaining: effects.slice(index + 1),
        x,
        objectToGraveyard,
        number: (amount) =>
          !isLiteralAmount(amount) && amount.kind === 'chosenX'
            ? Math.max(0, x ?? 0)
            : evaluateAmount(current, amount, since, controller, before, sourceOid, step.target),
        tally: () => tallyThrough(current, since, before),
        bankedTriggers: () => [...deferredTriggers, ...collectTriggers(current, bankFrom)],
      });
      if (paused === 'continue') continue;
      if (paused !== 'apply') return paused;
    }
    if (step.effect.kind === 'redirectNextDamageFromChosenSource') {
      const target = step.target;
      if (target === null || target.kind === 'spell') continue;
      const sources = damageSourceCandidates(current.state, controller, sourceOid);
      if (sources.length === 0) continue;
      const pending: PendingDamageSourceChoice = {
        player: controller,
        sources,
        amount: step.effect.amount,
        to:
          target.kind === 'player'
            ? { kind: 'player', player: target.player }
            : { kind: 'permanent', oid: target.oid },
        ...(step.targetIncarnation === undefined ? {} : { toIncarnation: step.targetIncarnation }),
        sourceOid,
        controller,
        remaining: effects.slice(index + 1),
        x,
        objectToGraveyard,
        tally: tallyThrough(current, since, before),
        deferredTriggers: [...deferredTriggers, ...collectTriggers(current, bankFrom)],
        ...(sourceCard === undefined ? {} : { sourceCard }),
      };
      return withState(current, {
        ...withTurn(current.state, { priority: null, awaiting: 'damageSource', awaitingPlayer: controller }),
        pendingDamageSourceChoice: pending,
      });
    }
    if (step.effect.kind === 'grantProtectionFromChosenColorUntilEndOfTurn') {
      // Fateful hour (CR 207.2c) is read as the effect resolves, and it replaces the chosen permanent.
      const hasScope = step.effect.protectScope !== undefined;
      const recipients =
        step.effect.fatefulHour === true && current.state.players[controller].life <= FATEFUL_HOUR_LIFE
          ? 'controllerAndPermanents'
          : !hasScope && step.effect.target.kind === 'noTarget'
            ? 'controller'
            : 'permanent';
      if (!hasScope && recipients === 'permanent' && step.target?.kind !== 'permanent') continue;
      return withState(current, {
        ...withTurn(current.state, {
          priority: null,
          awaiting: 'protectionColor',
          awaitingPlayer: controller,
        }),
        pendingProtectionColorChoice: {
          player: controller,
          oid: step.target?.kind === 'permanent' ? step.target.oid : sourceOid,
          recipients,
          ...(step.effect.protectScope === undefined ? {} : { protectScope: step.effect.protectScope }),
          ...(step.effect.protectScopeFilter === undefined
            ? {}
            : { protectScopeFilter: step.effect.protectScopeFilter }),
          colors: COLORS,
          sourceOid,
          controller,
          remaining: effects.slice(index + 1),
          x,
          objectToGraveyard,
          tally: tallyThrough(current, since, before),
          deferredTriggers: [...deferredTriggers, ...collectTriggers(current, bankFrom)],
          ...(sourceCard === undefined ? {} : { sourceCard }),
        },
      });
    }
    if (step.effect.kind === 'grantChosenKeywordUntilEndOfTurn') {
      const targetOid =
        step.effect.target.kind === 'selfCreature'
          ? step.sourceIncarnationAtStackCreation !== undefined &&
            (lookupObject(current.state.objects, sourceOid)?.incarnation ?? 0) !==
              step.sourceIncarnationAtStackCreation
            ? undefined
            : sourceOid
          : step.target?.kind === 'permanent'
            ? step.target.oid
            : undefined;
      if (targetOid === undefined || lookupObject(current.state.objects, targetOid)?.zone !== 'battlefield') {
        continue;
      }
      const pending: PendingGrantKeywordChoice = {
        player: controller,
        oid: targetOid,
        keywords: step.effect.keywords,
        sourceOid,
        controller,
        remaining: effects.slice(index + 1),
        x,
        objectToGraveyard,
        tally: tallyThrough(current, since, before),
        deferredTriggers: [...deferredTriggers, ...collectTriggers(current, bankFrom)],
        ...(sourceCard === undefined ? {} : { sourceCard }),
      };
      return withState(current, {
        ...withTurn(current.state, {
          priority: null,
          awaiting: 'grantKeyword',
          awaitingPlayer: controller,
        }),
        pendingGrantKeywordChoice: pending,
      });
    }
    if (step.effect.kind === 'untapPermanents') {
      const effect = step.effect;
      const permanents = current.state.battlefield
        .filter(
          (oid) =>
            canUntapObject(current.state, oid) &&
            (effect.youControl !== true || controllerOf(current.state, oid) === controller) &&
            satisfiesTargetFilter(current.state, oid, effect.filter),
        )
        .map((oid) => ({ oid, incarnation: lookupObject(current.state.objects, oid)?.incarnation ?? 0 }));
      if (permanents.length === 0) continue;
      return awaitPermanentUntap(
        current,
        sourceOid,
        controller,
        permanents,
        [],
        effect.upTo,
        effect.filter,
        effects.slice(index + 1),
        x,
        objectToGraveyard,
        tallyThrough(current, since, before),
        [...deferredTriggers, ...collectTriggers(current, bankFrom)],
        sourceCard,
      );
    }
    if (step.effect.kind === 'drawCards') {
      const drawCalls = resolveDrawCalls(
        current,
        sourceOid,
        controller,
        step.effect,
        step.target,
        since,
        x,
        before,
        step.multiTarget,
        step.referentToughness,
        step.sourceBattlefieldIncarnation,
        step.paidSacrificePower,
        step.paidSacrificeToughness,
        step.paidDiscardManaValue,
        step.sourceIncarnationAtStackCreation,
        step.sourceCharacteristics,
        step.triggeringCreaturePower,
        step.triggeringCreatureToughness,
        step.sourcePowerAtDeparture,
        step.referentPower,
        step.referentManaValue,
        step.paidRevealManaValue,
        step.triggeringDamageAmount,
      );
      if (drawCalls.some((call) => eligibleDredgeCandidates(current.state, call.player).length > 0)) {
        const continuation = {
          sourceOid,
          controller,
          remaining: effects.slice(index + 1),
          x,
          objectToGraveyard,
          tally: tallyThrough(current, since, before),
          deferredTriggers: [...deferredTriggers, ...collectTriggers(current, bankFrom)],
          ...(sourceCard === undefined ? {} : { sourceCard }),
        };
        const drawStart = current.events.length;
        return runResolutionDrawsWithDredge(current, drawCalls, continuation, (resumed, next) =>
          applyResolutionEffects(
            resumed,
            next.sourceOid,
            next.controller,
            next.remaining,
            next.x,
            next.objectToGraveyard,
            next.tally,
            [...next.deferredTriggers, ...collectTriggers(resumed, drawStart)],
            next.sourceCard,
          ),
        );
      }
    }
    const spellTarget = step.target;
    const counterDiscardTarget =
      step.effect.kind === 'counterSpell' &&
      step.effect.controllerDiscards !== undefined &&
      spellTarget?.kind === 'spell'
        ? current.state.stack.find(
            (candidate) => candidate.oid === spellTarget.oid && candidate.ability === null,
          )?.controller
        : undefined;
    current = applyEffect(
      current,
      sourceOid,
      controller,
      step.effect,
      step.target,
      since,
      x,
      before,
      step.multiTarget,
      step.damageAllocation,
      step.referentToughness,
      step.sourceLinkedExile,
      step.sourceBattlefieldIncarnation,
      sourceCard,
      step.paidSacrificePower,
      step.paidSacrificeToughness,
      step.paidDiscardManaValue,
      step.sourceIncarnationAtStackCreation,
      step.sourceAbilityIndex,
      step.delayedSourceCard,
      step.sourceCharacteristics,
      step.triggeringCreaturePower,
      step.triggeringCreatureToughness,
      step.referentOid,
      step.referentPlayer,
      step.sourcePowerAtDeparture,
      step.referentPower,
      step.referentManaValue,
      step.paidRevealManaValue,
      step.paidSacrificeGraveyardCard,
      step.triggeringLifeLossAmount,
      step.paidTapCount,
      step.paidExilePower,
      step.paidExileCard,
      step.triggeringDamageAmount,
      step.triggeringCreature,
      step.triggeringPlayer,
      step.enchantedGraveyardCard,
      step.paidSacrificeSubtypes,
      step.sourceChosenPermanentOid,
      step.sourceChosenPermanentIncarnation,
      step.triggeringStackOid,
      step.paidDiscardSubtypes,
      step.triggeringCreatureIncarnation,
      step.triggeringCreatureWasToken,
      step.paidTappedPower,
    );
    if (
      step.effect.kind === 'counterSpell' &&
      step.effect.controllerDiscards !== undefined &&
      counterDiscardTarget !== undefined
    ) {
      const hand = current.state.players[counterDiscardTarget].hand;
      const discardCount = Math.min(step.effect.controllerDiscards, hand.length);
      if (discardCount > 0) {
        if (discardCount >= hand.length) {
          current = discardFromHand(current, counterDiscardTarget, [...hand], { sourceOid, controller });
        } else {
          return awaitHandDiscard(
            current,
            sourceOid,
            controller,
            counterDiscardTarget,
            counterDiscardTarget,
            discardCount,
            hand,
            false,
            effects.slice(index + 1),
            x,
            objectToGraveyard,
            tallyThrough(current, since, before),
            [...deferredTriggers, ...collectTriggers(current, bankFrom)],
            sourceCard,
          );
        }
      }
    }
    if (current.state.result !== null) return current;
    if (
      step.effect.kind === 'createToken' &&
      step.effect.count === 1 &&
      effects
        .slice(index + 1)
        .some(
          (later) =>
            later.effect.kind === 'pumpUntilEndOfTurn' && later.effect.target.kind === 'thatCreature',
        )
    ) {
      const createdOid = current.events
        .slice(since)
        .reverse()
        .find((event) => event.type === 'tokenCreated')?.oid;
      if (createdOid !== undefined) {
        const nextEffects = effects
          .slice(index + 1)
          .map((later) =>
            later.effect.kind === 'pumpUntilEndOfTurn' && later.effect.target.kind === 'thatCreature'
              ? { ...later, target: { kind: 'permanent' as const, oid: createdOid }, referentOid: createdOid }
              : later,
          );
        return applyResolutionEffects(
          current,
          sourceOid,
          controller,
          nextEffects,
          x,
          objectToGraveyard,
          tallyThrough(current, since, before),
          [...deferredTriggers, ...collectTriggers(current, bankFrom)],
          sourceCard,
          bankFrom,
        );
      }
    }
    if (current.state.pendingBattlefieldEntryBatch !== undefined) {
      const batch = current.state.pendingBattlefieldEntryBatch;
      return withState(current, {
        ...current.state,
        pendingBattlefieldEntryBatch: {
          ...batch,
          resolution: {
            sourceOid,
            ...(sourceCard === undefined ? {} : { sourceCard }),
            controller,
            remaining: effects.slice(index + 1),
            x,
            objectToGraveyard,
            tally: tallyThrough(current, since, before),
            deferredTriggers: [...deferredTriggers, ...collectTriggers(current, bankFrom)],
          },
        },
      });
    }
    if (current.state.turn.awaiting === 'damagePrevention') {
      const pending = current.state.pendingDamagePrevention;
      if (pending === undefined) {
        throw new Error('applyResolutionEffects: damage allocation has no pending batch');
      }
      return withState(current, {
        ...current.state,
        pendingDamagePrevention: {
          ...pending,
          resolution: {
            sourceOid,
            ...(sourceCard === undefined ? {} : { sourceCard }),
            controller,
            remaining: effects.slice(index + 1),
            x,
            objectToGraveyard,
            tally: tallyThrough(current, since, before),
            deferredTriggers: [...deferredTriggers, ...collectTriggers(current, bankFrom)],
          },
        },
      });
    }
  }
  if (deferredTriggers.length > 0) {
    current = withState(current, { ...current.state, deferredTriggers });
  }
  if (objectToGraveyard === null) return current;
  return finishResolvedSpell(current, objectToGraveyard);
}

/** Applies the ordered partition and resumes the interrupted resolution. */
export function answerScry(trace: Trace, top: readonly ObjectId[], bottom: readonly ObjectId[]): Trace {
  const pending = trace.state.pendingScry;
  if (pending === undefined) throw new Error('answerScry: no scry is pending');
  const tail = trace.state.players[pending.player].library.slice(pending.cards.length);
  const reordered = updatePlayer(trace.state, pending.player, (player) => ({
    ...player,
    library: [...top, ...tail, ...bottom],
  }));
  const clearedState = withTurn(reordered, { awaiting: null, awaitingPlayer: null });
  const { pendingScry: _answered, ...withoutPendingScry } = clearedState;
  let cleared = withState(trace, withoutPendingScry);
  if (pending.mode === 'surveil') for (const oid of bottom) cleared = moveObject(cleared, oid, 'graveyard');
  const reported =
    pending.explore === true
      ? cleared
      : emit(
          cleared,
          pending.mode === 'surveil'
            ? {
                type: 'cardsSurveilled',
                player: pending.player,
                count: pending.count,
                graveyard: bottom.length,
              }
            : { type: 'cardsScried', player: pending.player, count: pending.count, bottom: bottom.length },
        );
  return applyResolutionEffects(
    reported,
    pending.sourceOid,
    pending.controller,
    pending.remaining,
    pending.x,
    pending.objectToGraveyard,
    pending.tally,
    pending.deferredTriggers,
    pending.sourceCard,
    trace.events.length,
  );
}

/** Applies one legal color and resumes the interrupted ordinary resolution. */
export function answerManaColor(
  trace: Trace,
  player: PlayerId,
  color: PendingManaColorChoice['colors'][number],
): Trace {
  const pending = trace.state.pendingManaColorChoice;
  if (pending === undefined || pending.player !== player || !pending.colors.includes(color)) {
    throw new Error('answerManaColor: no matching mana-color choice is pending');
  }
  const clearedState = withTurn(trace.state, { awaiting: null, awaitingPlayer: null });
  const { pendingManaColorChoice: _answered, ...withoutPending } = clearedState;
  return applyResolutionEffects(
    withState(trace, withoutPending),
    pending.sourceOid,
    pending.controller,
    [{ effect: { ...pending.effect, produces: [color] }, target: null }, ...pending.remaining],
    pending.x,
    pending.objectToGraveyard,
    pending.tally,
    pending.deferredTriggers,
    pending.sourceCard,
  );
}

/** The printed Fateful hour threshold: 5 or less life. */
const FATEFUL_HOUR_LIFE = 5;

function grantProtectionToRecipients(
  trace: Trace,
  pending: PendingProtectionColorChoice,
  color: Color,
): Trace {
  const permanents =
    pending.protectScope !== undefined
      ? trace.state.battlefield.filter(
          (oid) =>
            (pending.protectScope !== 'creaturesYouControl' ||
              controllerOf(trace.state, oid) === pending.controller) &&
            hasCardType(trace.state, oid, 'creature') &&
            (pending.protectScopeFilter === undefined ||
              satisfiesTargetFilter(trace.state, oid, pending.protectScopeFilter)),
        )
      : pending.recipients === 'permanent'
        ? [pending.oid]
        : pending.recipients === 'controllerAndPermanents'
          ? trace.state.battlefield.filter((oid) => controllerOf(trace.state, oid) === pending.controller)
          : [];
  const withPlayer =
    pending.recipients === 'permanent' || pending.protectScope !== undefined
      ? trace
      : grantPlayerProtectionUntilEndOfTurn(trace, pending.sourceOid, pending.controller, color);
  return permanents.reduce(
    (current, oid) => grantProtectionUntilEndOfTurn(current, pending.sourceOid, oid, color),
    withPlayer,
  );
}

/**
 * The sources a "a source of your choice" effect may name: permanents on the battlefield and spells
 * on the stack. The resolving spell itself is not offered, and sources in other zones are not
 * modeled. The order is the order of usefulness for a redirect, which is only a default for a bot:
 * the opponent's spells, then their creatures from the biggest down, then everything else of theirs,
 * then the caster's own sources in the same order.
 */
function damageSourceCandidates(state: GameState, controller: PlayerId, resolving: ObjectId): ObjectId[] {
  const spells = new Set(state.stack.filter((entry) => entry.ability === null).map((entry) => entry.oid));
  const ownerOf = (oid: ObjectId): PlayerId | undefined =>
    spells.has(oid) ? lookupObject(state.objects, oid)?.controller : controllerOf(state, oid);
  const threat = (oid: ObjectId): number =>
    spells.has(oid) ? 1000 : hasCardType(state, oid, 'creature') ? powerOf(state, oid) : -1;
  const all = [...state.battlefield, ...spells]
    .filter((oid) => oid !== resolving)
    .sort((left, right) => threat(right) - threat(left));
  return [
    ...all.filter((oid) => ownerOf(oid) !== controller),
    ...all.filter((oid) => ownerOf(oid) === controller),
  ];
}

/**
 * Installs the turn-long redirect for the named source (CR 614, CR 609.7) and resumes the
 * interrupted resolution. The shield covers damage to the controller and permanents they control from
 * that exact source object, and is spent by the damage it moves, so a leftover amount waits.
 */
export function answerDamageSource(trace: Trace, player: PlayerId, oid: ObjectId): Trace {
  const pending = trace.state.pendingDamageSourceChoice;
  if (pending === undefined || pending.player !== player || !pending.sources.includes(oid)) {
    throw new Error('answerDamageSource: no matching damage-source choice is pending');
  }
  const cleared = withTurn(trace.state, { awaiting: null, awaitingPlayer: null });
  const { pendingDamageSourceChoice: _answered, ...withoutPending } = cleared;
  const shield: ReplacementEffect = {
    id: preventionEffectId(withoutPending.nextId),
    sourceOid: pending.sourceOid,
    controller: pending.controller,
    timestamp: withoutPending.nextId,
    duration: 'endOfTurn',
    selfReplacement: false,
    trigger: {
      kind: 'damage',
      toPlayer: null,
      toPermanent: null,
      toController: pending.controller,
      toPermanentCardType: null,
      fromSource: oid,
      fromSourceIncarnation: lookupObject(withoutPending.objects, oid)?.incarnation ?? 0,
      fromSpellSource: null,
      combatOnly: false,
    },
    modification: {
      kind: 'redirectDamageUpTo',
      amount: pending.amount,
      to: pending.to,
      ...(pending.toIncarnation === undefined ? {} : { toIncarnation: pending.toIncarnation }),
    },
  };
  return applyResolutionEffects(
    withState(trace, {
      ...withoutPending,
      replacements: [...withoutPending.replacements, shield],
      nextId: withoutPending.nextId + 1,
    }),
    pending.sourceOid,
    pending.controller,
    pending.remaining,
    pending.x,
    pending.objectToGraveyard,
    pending.tally,
    pending.deferredTriggers,
    pending.sourceCard,
  );
}

/** Applies the named color as a layer-6 protection grant and resumes the interrupted resolution. */
export function answerProtectionColor(trace: Trace, player: PlayerId, color: Color): Trace {
  const pending = trace.state.pendingProtectionColorChoice;
  if (pending === undefined || pending.player !== player || !pending.colors.includes(color)) {
    throw new Error('answerProtectionColor: no matching protection-color choice is pending');
  }
  const cleared = withTurn(trace.state, { awaiting: null, awaitingPlayer: null });
  const { pendingProtectionColorChoice: _answered, ...withoutPending } = cleared;
  return applyResolutionEffects(
    grantProtectionToRecipients(withState(trace, withoutPending), pending, color),
    pending.sourceOid,
    pending.controller,
    pending.remaining,
    pending.x,
    pending.objectToGraveyard,
    pending.tally,
    pending.deferredTriggers,
    pending.sourceCard,
  );
}

/** CR 305.7: applies the chosen basic land type until end of turn and resumes resolution. */
export function answerBasicLandType(trace: Trace, player: PlayerId, landType: BasicLandType): Trace {
  const pending = trace.state.pendingBasicLandTypeChoice;
  if (pending === undefined || pending.player !== player || !pending.landTypes.includes(landType)) {
    throw new Error('answerBasicLandType: no matching basic-land-type choice is pending');
  }
  const cleared = withTurn(trace.state, { awaiting: null, awaitingPlayer: null });
  const { pendingBasicLandTypeChoice: _answered, ...withoutPending } = cleared;
  const applied =
    lookupObject(withoutPending.objects, pending.oid)?.zone === 'battlefield'
      ? withState(trace, {
          ...withoutPending,
          nextId: withoutPending.nextId + 1,
          continuous: [
            ...withoutPending.continuous,
            {
              id: continuousEffectId(withoutPending.nextId),
              timestamp: withoutPending.nextId,
              sourceOid: pending.sourceOid,
              duration: 'endOfTurn',
              affects: onlyObject(pending.oid),
              enabledWhile: null,
              kind: 'typeChange',
              layer: '4',
              addTypes: [],
              removeTypes: [],
              addSubtypes: [],
              removeAllSubtypes: false,
              replaceLandTypesWithBasic: landType,
            },
          ],
        })
      : withState(trace, withoutPending);
  return applyResolutionEffects(
    applied,
    pending.sourceOid,
    pending.controller,
    pending.remaining,
    pending.x,
    pending.objectToGraveyard,
    pending.tally,
    pending.deferredTriggers,
    pending.sourceCard,
  );
}

/** Applies the player's dredge choice (CR 702.52) and resumes remaining draws/resolution. */
export function answerDredge(trace: Trace, player: PlayerId, oid: ObjectId | null): Trace {
  const before = trace.events.length;
  return applyDredgeChoice(trace, player, oid, (resumed, continuation) =>
    applyResolutionEffects(
      resumed,
      continuation.sourceOid,
      continuation.controller,
      continuation.remaining,
      continuation.x,
      continuation.objectToGraveyard,
      continuation.tally,
      [...continuation.deferredTriggers, ...collectTriggers(resumed, before)],
      continuation.sourceCard,
    ),
  );
}

/** Applies the named keyword as a layer-6 grant until end of turn and resumes the interrupted resolution. */
export function answerGrantKeyword(trace: Trace, player: PlayerId, keyword: GrantableKeyword): Trace {
  const pending = trace.state.pendingGrantKeywordChoice;
  if (pending === undefined || pending.player !== player || !pending.keywords.includes(keyword)) {
    throw new Error('answerGrantKeyword: no matching keyword choice is pending');
  }
  const cleared = withTurn(trace.state, { awaiting: null, awaitingPlayer: null });
  const { pendingGrantKeywordChoice: _answered, ...withoutPending } = cleared;
  const granted =
    lookupObject(withoutPending.objects, pending.oid)?.zone === 'battlefield'
      ? grantKeywordToGroupUntilEndOfTurn(
          withState(trace, withoutPending),
          pending.sourceOid,
          [pending.oid],
          keyword,
          undefined,
          'endOfTurn',
        )
      : withState(trace, withoutPending);
  return applyResolutionEffects(
    granted,
    pending.sourceOid,
    pending.controller,
    pending.remaining,
    pending.x,
    pending.objectToGraveyard,
    pending.tally,
    pending.deferredTriggers,
    pending.sourceCard,
  );
}

export function answerTapOrUntap(trace: Trace, choice: 'tap' | 'untap' | 'decline'): Trace {
  const pending = trace.state.pendingTapOrUntap;
  if (pending === undefined) throw new Error('answerTapOrUntap: no choice is pending');
  const cleared = withTurn(trace.state, { awaiting: null, awaitingPlayer: null });
  const { pendingTapOrUntap: _answered, ...withoutPending } = cleared;
  const remaining = pending.remaining;
  return applyResolutionEffects(
    withState(trace, withoutPending),
    pending.sourceOid,
    pending.controller,
    choice === 'decline'
      ? remaining
      : [
          {
            effect: {
              kind: choice === 'tap' ? 'tapPermanent' : 'untapPermanent',
              target: { kind: 'targetPermanent' },
            },
            target: { kind: 'permanent', oid: pending.oid },
          },
          ...remaining,
        ],
    pending.x,
    pending.objectToGraveyard,
    pending.tally,
    pending.deferredTriggers,
    pending.sourceCard,
  );
}

export function answerLinkedExileCreatureChoice(trace: Trace, oid: ObjectId): Trace {
  const pending = trace.state.pendingLinkedExileCreature;
  if (pending === undefined) throw new Error('answerLinkedExileCreatureChoice: no choice is pending');
  if (!pending.candidates.includes(oid)) {
    throw new Error('answerLinkedExileCreatureChoice: chosen card is not an eligible linked creature');
  }
  const cleared = withTurn(trace.state, { awaiting: null, awaitingPlayer: null });
  const { pendingLinkedExileCreature: _answered, ...withoutPending } = cleared;
  const beforeMove = trace.events.length;
  const moved = resolveLinkedExileCreatureChoice(
    withState(trace, withoutPending),
    oid,
    pending.controller,
    pending.sourceOid,
    pending.addSubtype,
  );
  const nextTriggers = [...pending.deferredTriggers, ...collectTriggers(moved, beforeMove)];
  return applyResolutionEffects(
    moved,
    pending.sourceOid,
    pending.controller,
    pending.remaining,
    pending.x,
    pending.objectToGraveyard,
    pending.tally,
    nextTriggers,
    pending.sourceCard,
  );
}

export function answerCounterKindAdjustment(
  trace: Trace,
  oid: ObjectId,
  counter: CounterKind,
  direction: 'add' | 'remove',
): Trace {
  const pending = trace.state.pendingCounterKindAdjustment;
  if (pending === undefined) throw new Error('answerCounterKindAdjustment: no choice is pending');
  const [expectedCounter, ...restKinds] = pending.remainingKinds;
  if (oid !== pending.oid || counter !== expectedCounter) {
    throw new Error('answerCounterKindAdjustment: answer does not match current counter kind');
  }
  const cleared = withTurn(trace.state, { awaiting: null, awaitingPlayer: null });
  const { pendingCounterKindAdjustment: _answered, ...withoutPending } = cleared;
  const beforeAdjust = trace.events.length;
  const target = tryObject(withoutPending, pending.oid);
  const stillSameTarget =
    target?.zone === 'battlefield' && (target.incarnation ?? 0) === pending.targetIncarnation;
  const adjusted = !stillSameTarget
    ? withState(trace, withoutPending)
    : direction === 'add'
      ? placeCounters(withState(trace, withoutPending), pending.oid, counter, 1, pending.controller)
      : removeCounters(withState(trace, withoutPending), pending.oid, counter, 1).trace;
  const nextTriggers = [...pending.deferredTriggers, ...collectTriggers(adjusted, beforeAdjust)];
  const afterTarget = tryObject(adjusted.state, pending.oid);
  const canContinueKinds =
    restKinds.length > 0 &&
    afterTarget?.zone === 'battlefield' &&
    (afterTarget.incarnation ?? 0) === pending.targetIncarnation;
  if (canContinueKinds) {
    return withState(adjusted, {
      ...withTurn(adjusted.state, {
        priority: null,
        awaiting: 'adjustCounterKind',
        awaitingPlayer: pending.controller,
      }),
      pendingCounterKindAdjustment: {
        ...pending,
        remainingKinds: restKinds,
        deferredTriggers: nextTriggers,
      },
    });
  }
  return applyResolutionEffects(
    adjusted,
    pending.sourceOid,
    pending.controller,
    pending.remaining,
    pending.x,
    pending.objectToGraveyard,
    pending.tally,
    pending.deferredTriggers,
    pending.sourceCard,
    adjusted.events.length,
  );
}

/** Resolve a pending `payEnergy` choice (optional fixed, unless-sacrifice-self, or variable pump). */
export function answerPayEnergy(trace: Trace, player: PlayerId, amount: number): Trace {
  const pending = trace.state.pendingPayEnergy;
  if (pending === undefined) throw new Error('answerPayEnergy: no energy choice is pending');
  if (player !== pending.controller) {
    throw new Error('answerPayEnergy: wrong player answered energy choice');
  }
  const cleared = withTurn(trace.state, { awaiting: null, awaitingPlayer: null });
  const { pendingPayEnergy: _answered, ...withoutPending } = cleared;
  const before = trace.events.length;
  let resolved = withState(trace, withoutPending);

  if (pending.mode === 'optional') {
    if (amount !== 0 && amount !== pending.cost) {
      throw new Error(`answerPayEnergy: expected 0 or ${String(pending.cost)}, got ${String(amount)}`);
    }
    if (amount === pending.cost) {
      resolved = spendEnergy(resolved, player, pending.cost);
      const onPay = pending.onPay;
      if (onPay.kind === 'drawAndLoseLife') {
        resolved = drawCards(resolved, player, onPay.draw);
        resolved = loseLife(resolved, player, onPay.life);
      } else if (onPay.kind === 'putCountersOnSelf') {
        const selfObj = tryObject(resolved.state, pending.sourceOid);
        if (selfObj?.zone === 'battlefield' && (selfObj.incarnation ?? 0) === pending.sourceIncarnation) {
          resolved = placeCounters(resolved, pending.sourceOid, onPay.counter, onPay.count, player);
        }
      } else if (onPay.kind === 'createToken') {
        resolved = createToken(resolved, player, {
          name: onPay.token.name,
          power: onPay.token.power,
          toughness: onPay.token.toughness,
          colors: [...onPay.token.colors],
          subtypes: [...onPay.token.subtypes],
          keywords: [...(onPay.token.keywords ?? [])],
          ...(onPay.token.artifact === true ? { artifact: true as const } : {}),
        });
      } else if (onPay.kind === 'pumpSelf') {
        const selfObj = tryObject(resolved.state, pending.sourceOid);
        if (selfObj?.zone === 'battlefield' && (selfObj.incarnation ?? 0) === pending.sourceIncarnation) {
          const timestamp = resolved.state.nextId;
          resolved = withState(resolved, {
            ...resolved.state,
            nextId: timestamp + 1,
            continuous: [
              ...resolved.state.continuous,
              {
                id: continuousEffectId(timestamp),
                timestamp,
                sourceOid: pending.sourceOid,
                duration: 'endOfTurn',
                affects: onlyObject(pending.sourceOid),
                enabledWhile: null,
                kind: 'ptMod',
                layer: '7c',
                power: onPay.power,
                toughness: onPay.toughness,
              },
            ],
          });
          if (onPay.keyword !== undefined) {
            resolved = grantKeywordToGroupUntilEndOfTurn(
              resolved,
              pending.sourceOid,
              [pending.sourceOid],
              onPay.keyword,
              undefined,
            );
          }
        }
      } else if (onPay.kind === 'grantKeywordTarget') {
        if (pending.targetOid !== undefined) {
          const target = tryObject(resolved.state, pending.targetOid);
          if (target?.zone === 'battlefield' && (target.incarnation ?? 0) === pending.targetIncarnation) {
            resolved = grantKeywordToGroupUntilEndOfTurn(
              resolved,
              pending.sourceOid,
              [pending.targetOid],
              onPay.keyword,
              undefined,
            );
          }
        }
      } else if (onPay.kind === 'cantBlockTarget') {
        if (pending.targetOid !== undefined) {
          const target = tryObject(resolved.state, pending.targetOid);
          if (target?.zone === 'battlefield' && (target.incarnation ?? 0) === pending.targetIncarnation) {
            resolved = withState(resolved, {
              ...resolved.state,
              turnCombatRules: [
                ...resolved.state.turnCombatRules,
                {
                  rule: 'cantBlockThisTurn',
                  sourceOid: pending.sourceOid,
                  subject: pending.targetOid,
                },
              ],
            });
          }
        }
      } else if (onPay.kind === 'putCounterOnSelfAndTapTarget') {
        const selfObj = tryObject(resolved.state, pending.sourceOid);
        if (selfObj?.zone === 'battlefield' && (selfObj.incarnation ?? 0) === pending.sourceIncarnation) {
          resolved = placeCounters(resolved, pending.sourceOid, onPay.counter, onPay.count, player);
        }
        if (pending.targetOid !== undefined) {
          const target = tryObject(resolved.state, pending.targetOid);
          if (target?.zone === 'battlefield' && (target.incarnation ?? 0) === pending.targetIncarnation) {
            resolved = tapObject(resolved, pending.targetOid);
          }
        }
      } else if (onPay.kind === 'untapCreaturesAndExtraCombat') {
        for (const creature of creaturesControlledBy(resolved.state, player)) {
          if (creature.tapped) {
            resolved = untapObject(resolved, creature.oid);
          }
        }
        resolved = withState(resolved, {
          ...resolved.state,
          turn: {
            ...resolved.state.turn,
            additionalCombatPhases: (resolved.state.turn.additionalCombatPhases ?? 0) + 1,
          },
        });
      }
    }
  } else if (pending.mode === 'unlessSacrificeSelf') {
    if (amount > 0 && !pending.autoDecline) {
      if (amount !== pending.cost) {
        throw new Error(`answerPayEnergy: expected 0 or ${String(pending.cost)}, got ${String(amount)}`);
      }
      resolved = spendEnergy(resolved, player, pending.cost);
    } else {
      const selfObj = tryObject(resolved.state, pending.sourceOid);
      if (selfObj?.zone === 'battlefield' && (selfObj.incarnation ?? 0) === pending.sourceIncarnation) {
        resolved = sacrificePermanent(resolved, pending.sourceOid, player);
      }
    }
  } else if (pending.mode === 'targetManaValueGainControl') {
    if (amount !== 0 && amount !== pending.cost) {
      throw new Error(`answerPayEnergy: expected 0 or ${String(pending.cost)}, got ${String(amount)}`);
    }
    if (amount > 0 || (amount === 0 && pending.cost === 0)) {
      if (amount > 0) resolved = spendEnergy(resolved, player, amount);
      const target = tryObject(resolved.state, pending.targetOid);
      if (target?.zone === 'battlefield' && (target.incarnation ?? 0) === pending.targetIncarnation) {
        const timestamp = resolved.state.nextId;
        resolved = withState(resolved, {
          ...resolved.state,
          nextId: timestamp + 1,
          continuous: [
            ...resolved.state.continuous,
            {
              id: continuousEffectId(timestamp),
              timestamp,
              sourceOid: pending.sourceOid,
              duration: 'permanent',
              affects: onlyObject(pending.targetOid),
              enabledWhile: null,
              kind: 'control',
              layer: '2',
              controller: player,
            },
          ],
        });
      }
    }
  } else if (pending.mode === 'anyAmountTargetDamage') {
    if (amount < pending.min || amount > pending.max) {
      throw new Error(
        `answerPayEnergy: expected amount in [${String(pending.min)}, ${String(pending.max)}], got ${String(amount)}`,
      );
    }
    if (amount > 0) {
      resolved = spendEnergy(resolved, player, amount);
      const target = tryObject(resolved.state, pending.targetOid);
      if (target?.zone === 'battlefield' && (target.incarnation ?? 0) === pending.targetIncarnation) {
        resolved = applyDamage(resolved, [
          {
            sourceOid: pending.sourceOid,
            ...(pending.sourceCard === undefined ? {} : { sourceCard: pending.sourceCard }),
            controller: player,
            recipient: { kind: 'permanent', oid: pending.targetOid },
            amount,
            deathtouch: false,
            lifelink: false,
            combat: false,
            preventable: true,
          },
        ]);
      }
    }
  } else {
    if (amount < pending.min || amount > pending.max) {
      throw new Error(
        `answerPayEnergy: expected amount in [${String(pending.min)}, ${String(pending.max)}], got ${String(amount)}`,
      );
    }
    if (amount > 0) {
      resolved = spendEnergy(resolved, player, amount);
      const target = tryObject(resolved.state, pending.targetOid);
      if (target?.zone === 'battlefield' && (target.incarnation ?? 0) === pending.targetIncarnation) {
        const timestamp = resolved.state.nextId;
        resolved = withState(resolved, {
          ...resolved.state,
          nextId: timestamp + 1,
          continuous: [
            ...resolved.state.continuous,
            {
              id: continuousEffectId(timestamp),
              timestamp,
              sourceOid: pending.sourceOid,
              duration: 'endOfTurn',
              affects: onlyObject(pending.targetOid),
              enabledWhile: null,
              kind: 'ptMod',
              layer: '7c',
              power: pending.powerPerEnergy * amount,
              toughness: pending.toughnessPerEnergy * amount,
            },
          ],
        });
      }
    }
  }

  const nextTriggers = [...pending.deferredTriggers, ...collectTriggers(resolved, before)];
  return applyResolutionEffects(
    resolved,
    pending.sourceOid,
    pending.controller,
    pending.remaining,
    pending.x,
    pending.objectToGraveyard,
    pending.tally,
    nextTriggers,
    pending.sourceCard,
    resolved.events.length,
  );
}

/** Resolve a pending `payXReveal` choice (Depala, Pilot Exemplar). */
export function answerPayXReveal(trace: Trace, player: PlayerId, x: number): Trace {
  const pending = trace.state.pendingPayXReveal;
  if (pending === undefined) throw new Error('answerPayXReveal: no pay-X reveal choice is pending');
  if (player !== pending.controller) {
    throw new Error('answerPayXReveal: wrong player answered pay-X reveal choice');
  }
  if (!Number.isInteger(x) || x < 0 || x > pending.maxX) {
    throw new Error(`answerPayXReveal: expected x in [0, ${String(pending.maxX)}], got ${String(x)}`);
  }
  const cleared = withTurn(trace.state, { awaiting: null, awaitingPlayer: null });
  const { pendingPayXReveal: _answered, ...withoutPending } = cleared;
  const before = trace.events.length;
  let resolved = withState(trace, withoutPending);

  if (x > 0) {
    const cost = { generic: x, W: 0, U: 0, B: 0, R: 0, G: 0, hasX: false };
    const plan = planPayment(resolved.state, player, cost);
    if (plan === null) {
      throw new Error(`answerPayXReveal: cannot pay {${String(x)}}`);
    }
    resolved = executePayment(resolved, player, cost, plan);
    const revealed = resolved.state.players[player].library.slice(0, x);
    const rest: ObjectId[] = [];
    for (const oid of revealed) {
      const obj = lookupObject(resolved.state.objects, oid);
      if (obj === undefined) continue;
      const subtypes = printedCardSubtypes(obj.card);
      if (pending.subtypes.some((subtype) => subtypes.includes(subtype))) {
        resolved = moveObject(resolved, oid, 'hand');
      } else {
        rest.push(oid);
      }
    }
    if (rest.length > 0) {
      const [shuffled, nextRng] = shuffle(rest, resolved.state.rng);
      const restSet = new Set(rest);
      const remainingLib = resolved.state.players[player].library.filter((oid) => !restSet.has(oid));
      resolved = withState(resolved, {
        ...updatePlayer(resolved.state, player, (seat) => ({
          ...seat,
          library: [...remainingLib, ...shuffled],
        })),
        rng: nextRng,
      });
    }
  }

  const nextTriggers = [...pending.deferredTriggers, ...collectTriggers(resolved, before)];
  return applyResolutionEffects(
    resolved,
    pending.sourceOid,
    pending.controller,
    pending.remaining,
    pending.x,
    pending.objectToGraveyard,
    pending.tally,
    nextTriggers,
    pending.sourceCard,
    resolved.events.length,
  );
}

function resumeTopLibrary(trace: Trace, pending: PendingTopLibrary): Trace {
  const clearedState = withTurn(trace.state, { awaiting: null, awaitingPlayer: null });
  const { pendingTopLibrary: _answered, ...withoutPending } = clearedState;
  return applyResolutionEffects(
    withState(trace, withoutPending),
    pending.sourceOid,
    pending.controller,
    pending.remaining,
    pending.x,
    pending.objectToGraveyard,
    pending.tally,
    pending.deferredTriggers,
    pending.sourceCard,
  );
}

export function answerTopLibraryOrder(trace: Trace, cards: readonly ObjectId[]): Trace {
  const pending = trace.state.pendingTopLibrary;
  if (pending?.kind !== 'order' && pending?.kind !== 'orderThenMayShuffle') {
    throw new Error('answerTopLibraryOrder: no order is pending');
  }
  const tail = trace.state.players[pending.player].library.slice(pending.cards.length);
  const ordered = withState(
    trace,
    updatePlayer(trace.state, pending.player, (p) => ({
      ...p,
      library: pending.orderDestination === 'bottom' ? [...tail, ...cards] : [...cards, ...tail],
    })),
  );
  if (pending.kind === 'order') return resumeTopLibrary(ordered, pending);
  return withState(ordered, {
    ...withTurn(ordered.state, { awaiting: 'topLibraryShuffle', awaitingPlayer: pending.chooser }),
    pendingTopLibrary: { ...pending, kind: 'shuffle', cards: [] },
  });
}

export function answerTopLibraryShuffle(trace: Trace, shuffle: boolean): Trace {
  const pending = trace.state.pendingTopLibrary;
  if (pending?.kind !== 'shuffle') throw new Error('answerTopLibraryShuffle: no shuffle is pending');
  return resumeTopLibrary(shuffle ? shuffleLibrary(trace, pending.player) : trace, pending);
}

export function answerTopLibrarySelect(
  trace: Trace,
  chosen: ObjectId | null,
  rest: readonly ObjectId[],
  alsoChosen: readonly ObjectId[] = [],
): Trace {
  const pending = trace.state.pendingTopLibrary;
  if (pending?.kind !== 'select') throw new Error('answerTopLibrarySelect: no selection is pending');
  if (
    pending.guildFeud?.phase === 'opponentSelection' ||
    pending.guildFeud?.phase === 'controllerSelection'
  ) {
    const nextPhase = pending.guildFeud.phase === 'opponentSelection' ? 'opponentEntry' : 'controllerEntry';
    const staged = withState(trace, {
      ...withTurn(trace.state, { awaiting: null, awaitingPlayer: null }),
      pendingTopLibrary: {
        ...pending,
        guildFeud: { ...pending.guildFeud, phase: nextPhase, ...(chosen === null ? {} : { chosen }) },
      },
    });
    if (chosen === null) return continueGuildFeudContest(staged);
    const entered = moveObject(staged, chosen, 'battlefield', { controller: pending.player });
    return entered.state.turn.awaiting === null ? continueGuildFeudContest(entered) : entered;
  }
  if (pending.selectionRest === 'graveyard') {
    let current = trace;
    if (chosen !== null && pending.selectionDestination !== 'top') {
      for (const oid of [chosen, ...alsoChosen]) current = moveObject(current, oid, 'hand');
    }
    for (const oid of rest) current = moveObject(current, oid, 'graveyard');
    return resumeTopLibrary(current, pending);
  }
  const tail = trace.state.players[pending.player].library.slice(pending.cards.length);
  const taken = chosen === null ? [] : [chosen, ...alsoChosen];
  const reported =
    chosen === null || pending.selectionPublic === true || pending.selectionMandatory === true
      ? trace
      : emit(trace, { type: 'libraryCardsRevealed', player: pending.player, oids: [chosen] });
  const [bottom, rng] =
    pending.selectionRest === 'randomBottom'
      ? shuffle(
          pending.cards.filter((oid) => oid !== chosen),
          reported.state.rng,
        )
      : [rest, reported.state.rng];
  let current = withState(
    reported,
    updatePlayer({ ...reported.state, rng }, pending.player, (p) => ({
      ...p,
      library: [...tail, ...bottom],
    })),
  );
  for (const oid of taken) {
    current =
      pending.selectionDestination === 'battlefield'
        ? moveObject(current, oid, 'battlefield', { controller: pending.player })
        : moveObject(current, oid, 'hand');
  }
  if (chosen === null && pending.selectionFallback === 'drawCard') {
    return resumeTopLibrary(current, {
      ...pending,
      remaining: [
        {
          effect: { kind: 'drawCards', count: 1, target: { kind: 'targetPlayer' } },
          target: { kind: 'player', player: pending.player },
        },
        ...pending.remaining,
      ],
    });
  }
  if (chosen === null && pending.selectionFallback === 'gainFourLife') {
    current = gainLife(current, pending.player, 4, false);
  }
  if (
    pending.selectionFallback === 'proliferate' &&
    !taken.some((oid) => current.state.players[pending.player].hand.includes(oid))
  ) {
    return resumeTopLibrary(current, {
      ...pending,
      remaining: [{ effect: { kind: 'proliferate' }, target: null }, ...pending.remaining],
    });
  }
  return resumeTopLibrary(current, pending);
}

/** Resumes Guild Feud after one selected creature has completed all as-entry choices. */
export function continueGuildFeudContest(trace: Trace): Trace {
  const pending = trace.state.pendingTopLibrary;
  const contest = pending?.guildFeud;
  if (
    pending?.kind !== 'select' ||
    contest === undefined ||
    (contest.phase !== 'opponentEntry' && contest.phase !== 'controllerEntry')
  ) {
    return trace;
  }
  let current = trace;
  const chosen = contest.chosen;
  const object = chosen === undefined ? undefined : tryObject(current.state, chosen);
  const entered =
    object?.zone === 'battlefield' && isCreatureObject(current.state, chosen!)
      ? { oid: chosen!, incarnation: object.incarnation ?? 0 }
      : undefined;
  for (const oid of pending.cards) {
    if (oid !== chosen && tryObject(current.state, oid)?.zone === 'library') {
      current = moveObject(current, oid, 'graveyard');
    }
  }
  const carriedTriggers = [...pending.deferredTriggers, ...collectTriggers(current, 0)];
  const carried: PendingTopLibrary = { ...pending, deferredTriggers: carriedTriggers };
  if (contest.phase === 'opponentEntry') {
    return awaitGuildFeudSelection(current, carried, pending.controller, 'controllerSelection', entered);
  }
  const { pendingTopLibrary: _answered, ...withoutPending } = withTurn(current.state, {
    awaiting: null,
    awaitingPlayer: null,
  });
  current = withState(current, withoutPending);
  const first = contest.firstCreature;
  const firstObject = first === undefined ? undefined : tryObject(current.state, first.oid);
  const secondObject = entered === undefined ? undefined : tryObject(current.state, entered.oid);
  const bothCurrent =
    first !== undefined &&
    entered !== undefined &&
    firstObject?.zone === 'battlefield' &&
    (firstObject.incarnation ?? 0) === first.incarnation &&
    secondObject?.zone === 'battlefield' &&
    (secondObject.incarnation ?? 0) === entered.incarnation;
  if (bothCurrent) current = fightCreatures(current, first.oid, entered.oid);
  return applyResolutionEffects(
    current,
    pending.sourceOid,
    pending.controller,
    pending.remaining,
    pending.x,
    pending.objectToGraveyard,
    tallyThrough(current, 0, pending.tally),
    pending.deferredTriggers,
    pending.sourceCard,
  );
}

export function answerTopLibraryPartition(
  trace: Trace,
  first: readonly ObjectId[],
  second: readonly ObjectId[],
): Trace {
  const pending = trace.state.pendingTopLibrary;
  if (pending?.kind !== 'partition') throw new Error('answerTopLibraryPartition: no partition is pending');
  const next: PendingTopLibrary = {
    ...pending,
    kind: 'pile',
    chooser: pending.pileChooser ?? pending.controller,
    piles: [first, second],
  };
  return withState(trace, {
    ...withTurn(trace.state, {
      awaiting: 'topLibraryPile',
      awaitingPlayer: pending.pileChooser ?? pending.controller,
    }),
    pendingTopLibrary: next,
  });
}

export function answerTopLibraryPile(trace: Trace, pile: 0 | 1): Trace {
  const pending = trace.state.pendingTopLibrary;
  if (pending?.kind !== 'pile' || pending.piles === undefined)
    throw new Error('answerTopLibraryPile: no pile choice is pending');
  const hand = pending.piles[pile];
  const rest = pending.piles[pile === 0 ? 1 : 0];
  let current = trace;
  for (const oid of hand) current = moveObject(current, oid, 'hand');
  if (pending.pileRest === 'bottom') {
    if (rest.length <= 1) {
      const tail = current.state.players[pending.player].library.slice(rest.length);
      return resumeTopLibrary(
        withState(
          current,
          updatePlayer(current.state, pending.player, (player) => ({
            ...player,
            library: [...tail, ...rest],
          })),
        ),
        pending,
      );
    }
    const next: PendingTopLibrary = {
      ...pending,
      kind: 'order',
      chooser: pending.controller,
      cards: rest,
      orderDestination: 'bottom',
    };
    return withState(current, {
      ...withTurn(current.state, { awaiting: 'topLibraryOrder', awaitingPlayer: pending.controller }),
      pendingTopLibrary: next,
    });
  }
  for (const oid of rest) current = moveObject(current, oid, 'graveyard');
  return resumeTopLibrary(current, pending);
}

/** Applies the final target tuple, creates a copy when asked, and resumes. */
export function answerSpellTargets(
  trace: Trace,
  targets: readonly (Target | null)[],
  multiTargets?: Readonly<Record<number, readonly Target[]>>,
  damageAllocations?: Readonly<Record<number, readonly number[]>>,
): Trace {
  const pending = trace.state.pendingSpellTargets;
  if (pending === undefined) throw new Error('answerSpellTargets: no spell target choice is pending');
  const clearedState = withTurn(trace.state, { awaiting: null, awaitingPlayer: null });
  const { pendingSpellTargets: _answered, ...withoutPending } = clearedState;
  const cleared = withState(trace, withoutPending);
  const since = cleared.events.length;
  const tuple = {
    targets,
    ...(multiTargets === undefined ? {} : { multiTargets }),
    ...(damageAllocations === undefined ? {} : { damageAllocations }),
  };
  const changed =
    pending.operation === 'copySpell'
      ? copySpellOnStack(cleared, pending.spell, { ...tuple, controller: pending.controller })
      : changeSpellTargetsOnStack(cleared, pending.player, pending.spell, tuple);
  if (pending.copiesAfter !== undefined) {
    return awaitSpellTargets(
      changed,
      pending.sourceOid,
      pending.controller,
      pending.spell,
      pending.operation,
      pending.remaining,
      pending.x,
      pending.objectToGraveyard,
      pending.tally,
      [...pending.deferredTriggers, ...collectTriggers(changed, since)],
      pending.sourceCard,
      pending.copiesAfter - 1,
    );
  }
  return applyResolutionEffects(
    changed,
    pending.sourceOid,
    pending.controller,
    pending.remaining,
    pending.x,
    pending.objectToGraveyard,
    pending.tally,
    pending.deferredTriggers,
    pending.sourceCard,
    since,
  );
}

/** Finishes the interrupted instruction after its required cast declaration. */
export function finishFreeCast(trace: Trace, chosenOid: ObjectId): Trace {
  const pending = trace.state.pendingFreeCast;
  if (pending === undefined) throw new Error('finishFreeCast: no free cast is pending');
  const clearedState = withTurn(trace.state, { awaiting: null, awaitingPlayer: null });
  const { pendingFreeCast: _answered, ...withoutPending } = clearedState;
  const cleared = withState(trace, withoutPending);
  const remainingCopies =
    pending.jhoira !== undefined
      ? undefined
      : pending.copyCandidates?.filter((candidate) => candidate.oid !== chosenOid);
  if (remainingCopies !== undefined) {
    const next = awaitCopiedCardCasts(cleared, remainingCopies, {
      sourceOid: pending.sourceOid,
      ...(pending.sourceCard === undefined ? {} : { sourceCard: pending.sourceCard }),
      controller: pending.controller,
      remaining: pending.remaining,
      x: pending.x,
      objectToGraveyard: pending.objectToGraveyard,
      tally: pending.tally,
      deferredTriggers: [...pending.deferredTriggers, ...collectTriggers(cleared, 0)],
    });
    if (next !== null) return next;
  }
  const remainingOriginals =
    pending.maxCasts === 1 || pending.castAtMostOne === true
      ? undefined
      : pending.originalCandidates?.filter((candidate) => candidate.oid !== chosenOid);
  if (remainingOriginals !== undefined) {
    const next = awaitOriginalCardCasts(cleared, remainingOriginals, pending.cleanupExileBatch, {
      sourceOid: pending.sourceOid,
      ...(pending.sourceCard === undefined ? {} : { sourceCard: pending.sourceCard }),
      controller: pending.controller,
      remaining: pending.remaining,
      x: pending.x,
      objectToGraveyard: pending.objectToGraveyard,
      tally: pending.tally,
      deferredTriggers: [...pending.deferredTriggers, ...collectTriggers(cleared, 0)],
    });
    if (next !== null) return next;
  }
  const afterBatch = finishFreeCastBatch(cleared, pending);
  const afterDeclineMove =
    pending.toHandOnDecline === true && tryObject(afterBatch.state, pending.oid)?.zone === 'exile'
      ? moveObject(afterBatch, pending.oid, 'hand')
      : afterBatch;
  const resumed =
    pending.bottomRemainingLibrary !== undefined && pending.bottomRemainingLibrary.length > 0
      ? moveLibraryCardsToBottomRandom(afterDeclineMove, pending.player, pending.bottomRemainingLibrary)
      : afterDeclineMove;
  return applyResolutionEffects(
    resumed,
    pending.sourceOid,
    pending.controller,
    pending.remaining,
    pending.x,
    pending.objectToGraveyard,
    pending.paid === true
      ? { ...pending.tally, exiledCardsCast: (pending.tally.exiledCardsCast ?? 0) + 1 }
      : pending.tally,
    pending.deferredTriggers,
    pending.sourceCard,
    0,
  );
}

function moveLibraryCardsToBottomRandom(trace: Trace, player: PlayerId, cards: readonly ObjectId[]): Trace {
  const lib = trace.state.players[player].library;
  const present = cards.filter((id) => lib.includes(id));
  if (present.length === 0) return trace;
  const remaining = lib.filter((id) => !present.includes(id));
  const [ordered, rng] = shuffle(present, trace.state.rng);
  return withState(trace, {
    ...updatePlayer(trace.state, player, (seat) => ({
      ...seat,
      library: [...remaining, ...ordered],
    })),
    rng,
  });
}

/** Declines an optional free-cast permission and finishes its resolution. */
export function declineFreeCast(trace: Trace): Trace {
  const pending = trace.state.pendingFreeCast;
  if (pending?.optional !== true) throw new Error('declineFreeCast: no optional free cast is pending');
  const clearedState = withTurn(trace.state, { awaiting: null, awaitingPlayer: null });
  const { pendingFreeCast: _answered, ...withoutPending } = clearedState;
  const cleared = emit(withState(trace, withoutPending), {
    type: 'freeCastDeclined',
    oid: pending.oid,
    player: pending.player,
  });
  const afterBatch = finishFreeCastBatch(cleared, pending);
  const afterDeclineMove =
    pending.toHandOnDecline === true && tryObject(afterBatch.state, pending.oid)?.zone === 'exile'
      ? moveObject(afterBatch, pending.oid, 'hand')
      : afterBatch;
  const resumed =
    pending.bottomRemainingLibrary !== undefined && pending.bottomRemainingLibrary.length > 0
      ? moveLibraryCardsToBottomRandom(afterDeclineMove, pending.player, pending.bottomRemainingLibrary)
      : afterDeclineMove;
  return applyResolutionEffects(
    resumed,
    pending.sourceOid,
    pending.controller,
    pending.remaining,
    pending.x,
    pending.objectToGraveyard,
    pending.tally,
    pending.deferredTriggers,
    pending.sourceCard,
  );
}

/**
 * Takes the chosen cards out of the library, shuffles, and resumes — or asks
 * again, when the search wants more than one and can still have it.
 *
 * The order is the order the oracle text prints (`oracle.ts` renders "search
 * your library for …, put it into your hand, then shuffle") and it is
 * load-bearing rather than cosmetic: the shuffle is what makes a search safe
 * to log. `librarySearched` carries a boolean and no id, so the opponent
 * learns that a search happened and whether it found something; the shuffle
 * then destroys the one inference a public failure would otherwise leave, that
 * the top of the library is where it was before.
 *
 * **The shuffle is unconditional**, including when nothing was found. CR
 * 701.19c shuffles whether or not a card was taken, and a shuffle skipped on
 * an empty search would tell both seats which branch was taken by the shape of
 * the event stream even though the event itself says so honestly.
 *
 * It draws from `shuffleLibrary` (`zones.ts`) and therefore from the seeded
 * generator in `GameState` — there is one shuffle primitive in this kernel for
 * exactly this reason, and a search that rolled its own would be the second
 * place a game could stop reproducing from its seed.
 */
export function answerSearch(trace: Trace, found: ObjectId | null, answer?: 'accept' | 'decline'): Trace {
  const pending = trace.state.pendingSearch;
  if (pending === undefined) throw new Error('answerSearch: no search is pending');
  if (pending.nameGate === 'put') {
    return completeSearch(trace, pending, found === null ? [] : [found], found);
  }
  if (pending.optional === true && pending.accepted !== true) {
    if (answer === 'decline') return completeSearch(trace, pending, [], null, false);
    return searchPause(trace, {
      ...pending,
      accepted: true,
      cards: searchableCards(trace.state, pending.libraryOwner, pending.filter ?? {}, pending.player),
    });
  }
  const taken = found === null ? pending.taken : [...pending.taken, found];
  if (pending.activeFilterQuota !== undefined) {
    const quotaTaken = (pending.activeFilterQuotaTaken ?? 0) + (found === null ? 0 : 1);
    if (found !== null && quotaTaken < pending.activeFilterQuota.count) {
      const next = searchCandidatesAfter(pending.cards, found);
      if (next.length > 0) {
        return searchPause(trace, {
          ...pending,
          cards: next,
          taken,
          activeFilterQuotaTaken: quotaTaken,
        });
      }
    }
    const [nextQuota, ...remainingFilterQuotas] = pending.remainingFilterQuotas ?? [];
    if (nextQuota !== undefined) {
      const cards = searchableCards(
        trace.state,
        pending.libraryOwner,
        nextQuota.filter,
        pending.player,
      ).filter((oid) => !taken.includes(oid));
      return searchPause(trace, {
        ...pending,
        cards,
        taken,
        activeFilterQuota: nextQuota,
        remainingFilterQuotas,
        activeFilterQuotaTaken: 0,
      });
    }
  }
  // A search for more than one is asked again rather than answered wider, and
  // the two ways it stops early are both CR 701.19b's: the seat declines, or the
  // matches after the last one taken run out. Neither is an error and neither
  // needs a flag — a search that took one of two took one.
  if (pending.activeFilterQuota === undefined && found !== null && taken.length < pending.count) {
    const next = searchCandidatesAfter(pending.cards, found);
    if (next.length > 0) return searchPause(trace, { ...pending, cards: next, taken });
  }
  const reported = emit(trace, {
    type: 'librarySearched',
    player: pending.player,
    found: taken.length > 0,
  });
  // CR 701.16a, and it is emitted here — after the search is reported, before
  // anything moves — because that is the printed order and because the ids it
  // names have to be ids of cards still in the library. A reveal after the move
  // would be a second, later claim about cards the opponent may by then be
  // unable to see.
  const shown =
    pending.reveal && taken.length > 0
      ? emit(reported, { type: 'librarySearchRevealed', player: pending.player, oids: taken })
      : reported;
  if (typeof pending.destination !== 'string' && taken.length > 1) {
    return withState(shown, {
      ...withTurn(shown.state, {
        priority: null,
        awaiting: 'searchDestination',
        awaitingPlayer: pending.player,
      }),
      pendingSearch: { ...pending, cards: [], taken },
    });
  }
  return completeSearch(shown, pending, taken, taken[0] ?? null);
}

/** Assigns the controller's chosen card, then completes the interrupted search. */
export function answerSearchDestination(trace: Trace, one: ObjectId): Trace {
  const pending = trace.state.pendingSearch;
  if (pending === undefined) {
    throw new Error('answerSearchDestination: no search destination is pending');
  }
  return completeSearch(trace, pending, pending.taken, one);
}

function moveSearchedCards(
  trace: Trace,
  destination: SearchedCardZoneDestination,
  cards: readonly ObjectId[],
): Trace {
  const { zone, tapped } = searchDestinationZone(destination);
  return cards.reduce((current, oid) => moveObject(current, oid, zone, { tapped }), trace);
}

function completeSearch(
  trace: Trace,
  pending: PendingSearch,
  taken: readonly ObjectId[],
  one: ObjectId | null,
  searched = true,
): Trace {
  const clearedState = withTurn(trace.state, { awaiting: null, awaitingPlayer: null });
  const { pendingSearch: _answered, ...withoutPendingSearch } = clearedState;
  const cleared = withState(trace, withoutPendingSearch);
  if (pending.nameGate === 'search') {
    const found = taken[0];
    if (found === undefined) {
      return applyResolutionEffects(
        shuffleLibrary(cleared, pending.libraryOwner),
        pending.sourceOid,
        pending.controller,
        pending.remaining,
        pending.x,
        pending.objectToGraveyard,
        pending.tally,
        pending.deferredTriggers,
        pending.sourceCard,
      );
    }
    return awaitCardNameChoice(
      cleared,
      pending.sourceOid,
      pending.controller,
      pending.libraryOwner,
      [],
      [],
      pending.remaining,
      pending.x,
      pending.objectToGraveyard,
      pending.tally,
      pending.deferredTriggers,
      pending.sourceCard,
      undefined,
      found,
    );
  }
  if (pending.nameGate === 'put') {
    const entered =
      one === null ? cleared : moveObject(cleared, one, 'battlefield', { controller: pending.controller });
    return applyResolutionEffects(
      shuffleLibrary(entered, pending.libraryOwner),
      pending.sourceOid,
      pending.controller,
      pending.remaining,
      pending.x,
      pending.objectToGraveyard,
      pending.tally,
      pending.deferredTriggers,
      pending.sourceCard,
    );
  }
  if (pending.destination === 'libraryTop') {
    const shuffled = shuffleLibrary(cleared, pending.libraryOwner);
    const placed =
      one === null
        ? shuffled
        : withState(
            shuffled,
            updatePlayer(shuffled.state, pending.libraryOwner, (player) => ({
              ...player,
              library: [one, ...player.library.filter((oid) => oid !== one)],
            })),
          );
    return applyResolutionEffects(
      placed,
      pending.sourceOid,
      pending.controller,
      pending.remaining,
      pending.x,
      pending.objectToGraveyard,
      pending.tally,
      pending.deferredTriggers,
      pending.sourceCard,
    );
  }
  let moved: Trace;
  if (pending.destination === 'sourceLinkedExile') {
    const exiled = taken.reduce((current, oid) => moveObject(current, oid, 'exile'), cleared);
    moved = linkExileToSource(exiled, pending.sourceOid, pending.sourceBattlefieldIncarnation, taken);
  } else if (typeof pending.destination === 'string') {
    moved = moveSearchedCards(cleared, pending.destination, taken);
  } else if (taken.length === 0) {
    moved = cleared;
  } else {
    if (one === null || !taken.includes(one)) {
      throw new Error('completeSearch: the one destination needs a card found by this search');
    }
    const withOne = moveSearchedCards(cleared, pending.destination.one, [one]);
    const restDestination =
      pending.destination.kind === 'oneToHandRestToGraveyard' ? 'graveyard' : pending.destination.rest;
    moved = moveSearchedCards(
      withOne,
      restDestination,
      taken.filter((oid) => oid !== one),
    );
  }
  if (pending.castFoundWithoutManaUntilEndOfTurn === true) {
    moved = grantExileCastsThisTurn(moved, pending.controller, taken);
  }
  const shuffled = searched ? shuffleLibrary(moved, pending.libraryOwner) : moved;
  const [nextSearcher, ...laterSearchers] = pending.searchersRemaining ?? [];
  if (nextSearcher !== undefined) {
    return awaitSearch(
      shuffled,
      pending.sourceOid,
      pending.controller,
      nextSearcher,
      { kind: 'homogeneous', filter: pending.filter ?? {}, count: pending.count },
      pending.destination,
      pending.mayFail,
      pending.reveal,
      pending.remaining,
      pending.x,
      pending.objectToGraveyard,
      pending.tally,
      pending.deferredTriggers,
      undefined,
      pending.sourceCard,
      undefined,
      { searcher: nextSearcher, remaining: laterSearchers, optional: pending.optional === true },
    );
  }
  if (pending.jaceArchitectOwnersRemaining !== undefined) {
    const newlyExiled = taken.flatMap((oid): readonly PendingOriginalFreeCast[] => {
      const object = tryObject(shuffled.state, oid);
      return object?.zone === 'exile' && isCastable(object.card)
        ? [{ oid, incarnation: object.incarnation ?? 0, card: object.card }]
        : [];
    });
    const exiled = [...(pending.jaceArchitectExiled ?? []), ...newlyExiled];
    const [nextOwner, ...ownersRemaining] = pending.jaceArchitectOwnersRemaining;
    if (nextOwner !== undefined) {
      return awaitSearch(
        shuffled,
        pending.sourceOid,
        pending.controller,
        nextOwner,
        { kind: 'homogeneous', filter: { excludeCardTypes: ['land'] }, count: 1 },
        'exile',
        true,
        false,
        pending.remaining,
        pending.x,
        pending.objectToGraveyard,
        pending.tally,
        pending.deferredTriggers,
        undefined,
        pending.sourceCard,
        { ownersRemaining, exiled },
      );
    }
    const freeCast = awaitOriginalCardCasts(shuffled, exiled, undefined, {
      sourceOid: pending.sourceOid,
      ...(pending.sourceCard === undefined ? {} : { sourceCard: pending.sourceCard }),
      controller: pending.controller,
      remaining: pending.remaining,
      x: pending.x,
      objectToGraveyard: pending.objectToGraveyard,
      tally: pending.tally,
      deferredTriggers: pending.deferredTriggers,
    });
    if (freeCast !== null) return freeCast;
  }
  return applyResolutionEffects(
    shuffled,
    pending.sourceOid,
    pending.controller,
    pending.remaining,
    pending.x,
    pending.objectToGraveyard,
    pending.tally,
    pending.deferredTriggers,
    pending.sourceCard,
  );
}

/**
 * Moves the chosen card out of the graveyard and resumes.
 *
 * No shuffle and no event of its own, which is the whole difference from
 * `answerSearch` and both halves fall out of the zone being public.
 * `librarySearched` exists because a search happens inside a hidden zone and
 * the opponent is otherwise told nothing; a card leaving a graveyard emits
 * `zoneChanged` from `moveObject` like every other move, and both seats could
 * already read the zone it left, so a second event would report a fact the log
 * already carries. The shuffle is CR 701.19c's and belongs to searching a
 * library — it is what destroys the inference a public failure would leave —
 * and there is no such inference to destroy here.
 *
 * **The card arrives under its owner's control unless the effect said
 * otherwise**, which is what `control: 'you'` says and what Rise from the Grave
 * prints. Absent the field the old sentence still holds: a card in a graveyard
 * is controlled by its owner, and `moveObject` carries that controller onto the
 * battlefield. Control and ownership stay two properties either way (CR 108.4,
 * CR 110.2) — the reanimated creature is controlled by the seat that cast the
 * spell and still owned by the seat whose graveyard it came from, so it goes
 * back to that graveyard when it dies and goes home if the game ends. Nothing
 * here writes `owner`.
 *
 * `alsoBecomes` is the "in addition to its other colors and types" clause, and
 * it lands in the CR 613 layer walk rather than on the card: two records, layer
 * 5 for the colors and layer 4 for the subtypes, both pinned to the arriving
 * permanent. Printed characteristics are not touched, which is what "in
 * addition" means — the creature keeps every color and type it was printed
 * with, and `characteristicsOf` unions the grant on top.
 *
 * `null` is the "take nothing" answer and it is not a no-op with a different
 * name: the resolution still resumes, so the effects printed after the choice
 * still run and the spell still finishes into its graveyard.
 */
export function answerGraveyardChoice(trace: Trace, chosen: ObjectId | null): Trace {
  const pending = trace.state.pendingGraveyardChoice;
  if (pending === undefined) throw new Error('answerGraveyardChoice: no graveyard choice is pending');
  const clearedState = withTurn(trace.state, { awaiting: null, awaitingPlayer: null });
  const { pendingGraveyardChoice: _answered, ...withoutPending } = clearedState;
  const cleared = withState(trace, withoutPending);
  const taken = chosen === null ? cleared : takeFromGraveyard(cleared, chosen, pending);
  if (pending.repeat === true && chosen !== null) {
    const offered = pending.cards.filter(
      (oid) => oid !== chosen && lookupObject(taken.state.objects, oid)?.zone === 'exile',
    );
    if (offered.length > 0)
      return awaitGraveyardChoice(
        taken,
        pending.sourceOid,
        pending.controller,
        offered,
        {
          kind: 'chooseFromGraveyard',
          whose: 'you',
          filter: pending.filter,
          destination: pending.destination,
        },
        pending.remaining,
        pending.x,
        pending.objectToGraveyard,
        pending.tally,
        pending.deferredTriggers,
        pending.sourceCard,
        true,
      );
  }
  return applyResolutionEffects(
    taken,
    pending.sourceOid,
    pending.controller,
    pending.remaining,
    pending.x,
    pending.objectToGraveyard,
    pending.tally,
    pending.deferredTriggers,
    pending.sourceCard,
  );
}

function returnedAnotherDesert(
  before: GameState,
  after: GameState,
  chosen: ObjectId,
  sourceOid: ObjectId,
  sourceIncarnation: number | undefined,
): boolean {
  const object = lookupObject(before.objects, chosen);
  return (
    object !== undefined &&
    (chosen !== sourceOid ||
      (sourceIncarnation !== undefined && (object.incarnation ?? 0) !== sourceIncarnation)) &&
    satisfiesTargetFilter(before, chosen, { subtypes: ['Desert'] }) &&
    after.players[object.owner].hand.includes(chosen) &&
    lookupObject(after.objects, chosen)?.zone === 'hand'
  );
}

/** Moves the chosen controlled permanent and resumes the interrupted resolution. */
export function answerBattlefieldChoice(trace: Trace, chosen: ObjectId): Trace {
  const pending = trace.state.pendingBattlefieldChoice;
  if (pending === undefined) throw new Error('answerBattlefieldChoice: no battlefield choice is pending');
  const candidate = pending.permanents.find((entry) => entry.oid === chosen);
  if (candidate === undefined || !isCurrentBattlefieldChoiceCandidate(trace.state, pending, candidate)) {
    throw new Error(`answerBattlefieldChoice: ${chosen} is no longer an eligible permanent`);
  }
  const clearedState = withTurn(trace.state, { awaiting: null, awaitingPlayer: null });
  const { pendingBattlefieldChoice: _answered, ...withoutPending } = clearedState;
  const cleared = withState(trace, withoutPending);
  const moved =
    pending.moveAura === undefined
      ? moveObject(cleared, chosen, pending.destination)
      : attachAuraTo(cleared, pending.moveAura.auraOid, chosen);
  const remaining: readonly PendingResolutionEffect[] =
    pending.surveilIfAnotherDesertReturned === true &&
    returnedAnotherDesert(
      cleared.state,
      moved.state,
      chosen,
      pending.sourceOid,
      pending.sourceIncarnationAtStackCreation,
    )
      ? [{ effect: { kind: 'surveil', count: 1 }, target: null }, ...pending.remaining]
      : pending.remaining;
  return applyResolutionEffects(
    moved,
    pending.sourceOid,
    pending.controller,
    remaining,
    pending.x,
    pending.objectToGraveyard,
    pending.tally,
    pending.deferredTriggers,
    pending.sourceCard,
  );
}

/** CR 702.95b: pairs the source with the chosen creature, or declines, and resumes the resolution. */
export function answerSoulbondPair(trace: Trace, partner: ObjectId | null): Trace {
  const pending = trace.state.pendingSoulbondPair;
  if (pending === undefined) throw new Error('answerSoulbondPair: no soulbond pairing is pending');
  if (partner !== null && !currentSoulbondPartners(trace.state, pending).includes(partner)) {
    throw new Error(`answerSoulbondPair: ${partner} can no longer be paired`);
  }
  const clearedState = withTurn(trace.state, { awaiting: null, awaitingPlayer: null });
  const { pendingSoulbondPair: _answered, ...withoutPending } = clearedState;
  const cleared = withState(trace, withoutPending);
  const paired =
    partner === null ? cleared : pairCreatures(cleared, pending.sourceOid, partner, pending.player);
  return applyResolutionEffects(
    paired,
    pending.sourceOid,
    pending.controller,
    pending.remaining,
    pending.x,
    pending.objectToGraveyard,
    pending.tally,
    pending.deferredTriggers,
    pending.sourceCard,
  );
}

/** Copies the chosen token's copiable values, then resumes the interrupted resolution once. */
export function answerPopulate(trace: Trace, token: ObjectId): Trace {
  const pending = trace.state.pendingPopulate;
  if (pending === undefined) throw new Error('answerPopulate: no Populate choice is pending');
  const candidate = pending.tokens.find((entry) => entry.oid === token);
  if (candidate === undefined || !isCurrentPopulateCandidate(trace.state, pending, candidate)) {
    throw new Error(`answerPopulate: ${token} is no longer an eligible creature token`);
  }
  const copiedCard = copiableValuesOf(trace.state, token);
  const clearedState = withTurn(trace.state, { awaiting: null, awaitingPlayer: null });
  const { pendingPopulate: _answered, ...withoutPending } = clearedState;
  const created = createCopiedToken(withState(trace, withoutPending), pending.controller, copiedCard);
  return applyResolutionEffects(
    created,
    pending.sourceOid,
    pending.controller,
    pending.remaining,
    pending.x,
    pending.objectToGraveyard,
    pending.tally,
    pending.deferredTriggers,
    pending.sourceCard,
  );
}

/**
 * Moves the chosen card and applies whatever the effect said about its arrival.
 *
 * Split out of `answerGraveyardChoice` so the resume path stays one line:
 * everything here is about the card, and everything there is about the
 * resolution it interrupted.
 *
 * The control clause is an `entry` field on `moveObject` and the grant is two
 * continuous effects, and the asymmetry is the rules rather than a shortcut.
 * CR 110.2a makes control a property of the permanent as it enters, so there is
 * no moment at which it entered under someone else; a type or color change is a
 * continuous effect in CR 613's layers whenever it happens, and writing it onto
 * the object instead would put it below every other effect in the layer and
 * make it survive a `copy` that should have wiped it.
 */
function takeFromGraveyard(trace: Trace, chosen: ObjectId, pending: PendingGraveyardChoice): Trace {
  const moved = moveObject(trace, chosen, pending.destination, {
    ...(pending.control === 'you' ? { controller: pending.controller } : {}),
  });
  return grantOnGraveyardArrival(moved, chosen, pending.alsoBecomes, pending.sourceOid);
}

/**
 * The player a resolved target names, or `null` when it names none.
 *
 * `effects.ts`'s `playerTarget` falls back to the controller for the same
 * question, which is right for "you draw a card" printed with no target and
 * wrong here: a discard whose target became illegal must do nothing, and
 * falling back would silently make the controller discard instead of the
 * opponent the card named.
 */
function playerOf(target: Target | null): PlayerId | null {
  return target !== null && target.kind === 'player' ? target.player : null;
}

/**
 * Discards the named cards and resumes the interrupted resolution.
 *
 * The cards go to `pending.owner`'s graveyard, never `pending.player`'s: under
 * a `chooseDiscard` those two are different seats, and CR 701.8a puts a
 * discarded card into its *owner's* graveyard whoever chose it. That is the
 * one line in this file where reading the wrong field of the pending record
 * still typechecks, which is why the record names them differently.
 *
 * The cards are not re-derived from the hand. `pending.cards` is the hand as
 * it stood when the resolution stopped, and `legal.ts` enumerated the answers
 * from that list — a card that left the hand in between is a card the chooser
 * was offered, so `moveObject` is asked to move what was agreed rather than
 * what is there now. `validateAction` has already refused any oid outside that
 * list.
 */
export function answerHandDiscard(trace: Trace, oids: readonly ObjectId[]): Trace {
  const pending = trace.state.pendingHandDiscard;
  if (pending === undefined) throw new Error('answerHandDiscard: no discard is pending');
  const clearedState = withTurn(trace.state, { awaiting: null, awaitingPlayer: null });
  const { pendingHandDiscard: _answered, pendingSelection: _held, ...withoutPending } = clearedState;
  const cleared = withState(trace, withoutPending);
  const discarded = discardFromHand(cleared, pending.owner, oids, {
    sourceOid: pending.sourceOid,
    controller: pending.controller,
  });
  const discardedCreature = oids.some((oid) => tryObject(cleared.state, oid)?.card.kind === 'creature');
  const tally = discardedCreature
    ? { ...pending.tally, discardedCreatureCard: true as const }
    : pending.tally;
  return applyResolutionEffects(
    discarded,
    pending.sourceOid,
    pending.controller,
    pending.remaining,
    pending.x,
    pending.objectToGraveyard,
    tally,
    pending.deferredTriggers,
    pending.sourceCard,
  );
}

/** Answers a conditional optional draw-then-discard choice (Force Away). */
export function answerMayLoot(trace: Trace, accept: boolean): Trace {
  const pending = trace.state.pendingMayLoot;
  if (pending === undefined) {
    throw new Error('answerMayLoot: no optional loot is pending');
  }
  const { pendingMayLoot: _answered, ...withoutPending } = trace.state;
  const cleared = withState(trace, {
    ...withoutPending,
    turn: { ...withoutPending.turn, awaiting: null, awaitingPlayer: null },
  });
  if (!accept) {
    return applyResolutionEffects(
      cleared,
      pending.sourceOid,
      pending.controller,
      pending.remaining,
      pending.x,
      pending.objectToGraveyard,
      pending.tally,
      pending.deferredTriggers,
      pending.sourceCard,
    );
  }
  const before = cleared.events.length;
  const drawn = drawCards(cleared, pending.player, 1);
  const hand = drawn.state.players[pending.player].hand;
  if (hand.length === 0) {
    return applyResolutionEffects(
      drawn,
      pending.sourceOid,
      pending.controller,
      pending.remaining,
      pending.x,
      pending.objectToGraveyard,
      tallyThrough(drawn, before, pending.tally),
      pending.deferredTriggers,
      pending.sourceCard,
    );
  }
  return awaitHandDiscard(
    drawn,
    pending.sourceOid,
    pending.controller,
    pending.player,
    pending.player,
    1,
    [...hand],
    false,
    pending.remaining,
    pending.x,
    pending.objectToGraveyard,
    tallyThrough(drawn, before, pending.tally),
    pending.deferredTriggers,
    pending.sourceCard,
  );
}

/** Answers a linked revealed-hand choice and resumes or opens the native free-cast declaration. */
export function answerRevealedHandChoice(trace: Trace, chosen: ObjectId | null): Trace {
  const pending = trace.state.pendingRevealedHandChoice;
  if (pending === undefined) {
    throw new Error('answerRevealedHandChoice: no revealed-hand choice is pending');
  }
  if (pending.outcome.kind === 'putUpToSevenPermanentsOntoBattlefield')
    return answerSevenPermanentsChoice(trace, pending, chosen);
  const clearedState = withTurn(trace.state, { awaiting: null, awaitingPlayer: null });
  const { pendingRevealedHandChoice: _answered, ...withoutPending } = clearedState;
  const cleared = withState(trace, withoutPending);
  if (chosen === null) {
    return applyResolutionEffects(
      cleared,
      pending.sourceOid,
      pending.controller,
      pending.remaining,
      pending.x,
      pending.objectToGraveyard,
      pending.tally,
      pending.deferredTriggers,
      pending.sourceCard,
    );
  }
  const selected = tryObject(cleared.state, chosen);
  if (selected === undefined || selected.zone !== 'hand' || selected.owner !== pending.owner) {
    throw new Error(`answerRevealedHandChoice: ${chosen} is no longer in the revealed hand`);
  }
  if (pending.outcome.kind === 'mayCastWithoutPayingManaCost') {
    if (!isCastable(selected.card)) {
      throw new Error('answerRevealedHandChoice: selected card cannot be cast');
    }
    return awaitFreeCast(
      cleared,
      pending.sourceOid,
      pending.controller,
      pending.controller,
      chosen,
      pending.remaining,
      pending.x,
      pending.objectToGraveyard,
      pending.tally,
      pending.deferredTriggers,
      true,
      pending.sourceCard,
    );
  }

  if (pending.outcome.kind === 'putOntoBattlefield') {
    const entered = moveObjectsToBattlefieldSimultaneously(cleared, [
      { oid: chosen, entry: { controller: pending.player, tapped: pending.outcome.tapped } },
    ]);
    let after = entered;
    if (after.state.pendingBattlefieldEntryBatch === undefined) {
      if (pending.outcome.grantHaste === true) {
        const nextId = after.state.nextId + 1;
        after = withState(after, {
          ...after.state,
          nextId,
          continuous: [
            ...after.state.continuous,
            {
              id: continuousEffectId(nextId),
              sourceOid: pending.sourceOid,
              duration: 'permanent',
              timestamp: nextId,
              affects: onlyObject(chosen),
              enabledWhile: null,
              kind: 'abilityChange',
              layer: '6',
              addKeywords: ['haste'],
              removeKeywords: [],
              addKeywordAbilities: [],
              removeKeywordAbilities: [],
              addAbilities: [],
              prohibitActivation: false,
              removeAll: false,
            },
          ],
        });
      } else if (pending.outcome.grantHasteUntilEndOfTurn === true) {
        after = grantKeywordToGroupUntilEndOfTurn(after, pending.sourceOid, [chosen], 'haste', undefined);
      }
      if (pending.outcome.sacrificeAtNextEndStep === true) {
        const placed = tryObject(after.state, chosen);
        if (placed?.zone === 'battlefield') {
          after = scheduleTokenDeparture(
            after,
            {
              sourceOid: pending.sourceOid,
              sourceCard: pending.sourceCard,
              sourceAbilityIndex: 0,
              controller: pending.controller,
            },
            { when: 'nextEndStep', action: 'sacrifice' },
            [chosen],
          );
        }
      }
    }
    const batch = after.state.pendingBattlefieldEntryBatch;
    if (batch !== undefined) {
      const {
        player: _player,
        owner: _owner,
        cards: _cards,
        choosable: _choosable,
        outcome: _outcome,
        ...resolution
      } = pending;
      return withState(after, {
        ...after.state,
        pendingBattlefieldEntryBatch: { ...batch, resolution },
      });
    }
    return applyResolutionEffects(
      after,
      pending.sourceOid,
      pending.controller,
      pending.remaining,
      pending.x,
      pending.objectToGraveyard,
      tallyThrough(after, 0, pending.tally),
      pending.deferredTriggers,
      pending.sourceCard,
      0,
    );
  }

  if (pending.outcome.kind === 'discardChosen') {
    const discarded = discardFromHand(cleared, pending.owner, [chosen], {
      sourceOid: pending.sourceOid,
      controller: pending.controller,
    });
    return applyResolutionEffects(
      discarded,
      pending.sourceOid,
      pending.controller,
      pending.remaining,
      pending.x,
      pending.objectToGraveyard,
      tallyThrough(discarded, 0, pending.tally),
      pending.deferredTriggers,
      pending.sourceCard,
    );
  }
  if (pending.outcome.kind === 'exileChosen') {
    const exiledChosen = moveObject(cleared, chosen, 'exile');
    const linked =
      pending.linkToSource === true
        ? linkExileToSource(exiledChosen, pending.sourceOid, pending.sourceBattlefieldIncarnation, [chosen])
        : exiledChosen;
    return applyResolutionEffects(
      linked,
      pending.sourceOid,
      pending.controller,
      pending.remaining,
      pending.x,
      pending.objectToGraveyard,
      tallyThrough(linked, 0, pending.tally),
      pending.deferredTriggers,
      pending.sourceCard,
    );
  }
  if (pending.outcome.kind === 'exileChosenUntilSourceLeaves') {
    const source = tryObject(cleared.state, pending.sourceOid);
    const sourcePresent =
      pending.sourceBattlefieldIncarnation !== undefined &&
      source?.zone === 'battlefield' &&
      (source.incarnation ?? 0) === pending.sourceBattlefieldIncarnation;
    let resolved = cleared;
    if (sourcePresent) {
      const beforeIncarnation = selected.incarnation ?? 0;
      const moved = moveObject(cleared, chosen, 'exile');
      const exile = tryObject(moved.state, chosen);
      const incarnation = beforeIncarnation + 1;
      resolved =
        exile?.zone === 'exile' && exile.incarnation === incarnation && !exile.token
          ? withState(
              moved,
              updateObject(moved.state, source.oid, (current) => ({
                ...current,
                returnFromExileOnDeparture: [
                  ...(current.returnFromExileOnDeparture ?? []),
                  { oid: chosen, incarnation, destination: 'hand' as const },
                ],
              })),
            )
          : moved;
    }
    return applyResolutionEffects(
      resolved,
      pending.sourceOid,
      pending.controller,
      pending.remaining,
      pending.x,
      pending.objectToGraveyard,
      tallyThrough(resolved, 0, pending.tally),
      pending.deferredTriggers,
      pending.sourceCard,
    );
  }
  const name = selected.card.name;
  const owner = pending.owner;
  const members = [
    ...cleared.state.players[owner].hand,
    ...cleared.state.players[owner].graveyard,
    ...cleared.state.players[owner].library,
  ];
  const matching = selectPrintedByCardFilter(cleared.state, members, { names: [name] });
  const exiled = matching.reduce((current, oid) => moveObject(current, oid, 'exile'), cleared);
  const shuffled = shuffleLibrary(exiled, owner);
  return applyResolutionEffects(
    shuffled,
    pending.sourceOid,
    pending.controller,
    pending.remaining,
    pending.x,
    pending.objectToGraveyard,
    tallyThrough(shuffled, 0, pending.tally),
    pending.deferredTriggers,
    pending.sourceCard,
  );
}

/**
 * Sacrifices the chosen permanent and resumes the interrupted resolution.
 *
 * `pending.player` sacrifices, never `pending.controller`: that is the one
 * line where reading the wrong field of this record still typechecks (the two
 * coincide on every ordinary discard-style effect but never on an edict), and
 * it is why the record names them separately rather than reusing
 * `PendingGraveyardChoice`'s single `player`/`controller` pair by coincidence.
 *
 * `pending.permanents` is not re-checked here — `validatePermanentSacrifice`
 * (`legal.ts`) has already refused any oid outside it or off the battlefield
 * before this runs, the same division of labor `answerHandDiscard` and
 * `answerGraveyardChoice` keep with their own validators.
 */
export function answerPermanentSacrifice(trace: Trace, oid: ObjectId): Trace {
  const pending = trace.state.pendingPermanentSacrifice;
  if (pending === undefined) throw new Error('answerPermanentSacrifice: no sacrifice is pending');
  const clearedState = withTurn(trace.state, { awaiting: null, awaitingPlayer: null });
  const { pendingPermanentSacrifice: _answered, ...withoutPending } = clearedState;
  const cleared = withState(trace, withoutPending);
  const chosen: readonly PendingPermanentSacrificeChoice[] = [
    ...pending.chosen,
    { oid, player: pending.player },
  ];
  const remainingCount = pending.remainingCount - 1;
  const remainingCurrent = pending.permanents.filter((candidate) => candidate !== oid);
  const groups: readonly PendingPermanentSacrificeGroup[] = [
    ...(remainingCount > 0
      ? [{ player: pending.player, permanents: remainingCurrent, count: remainingCount }]
      : []),
    ...pending.remainingGroups,
  ];
  const plan = advancePermanentSacrifice(groups, chosen);
  if (plan.kind === 'choice') {
    return awaitPermanentSacrifice(
      cleared,
      pending.sourceOid,
      pending.controller,
      plan.group.player,
      plan.group.permanents,
      plan.group.count,
      plan.remainingGroups,
      plan.chosen,
      pending.remaining,
      pending.x,
      pending.objectToGraveyard,
      pending.tally,
      pending.deferredTriggers,
      pending.sourceCard,
    );
  }
  const sacrificedPower = plan.chosen[0] === undefined ? 0 : powerOf(cleared.state, plan.chosen[0].oid);
  const sacrificedToughness =
    plan.chosen[0] === undefined ? 0 : toughnessOf(cleared.state, plan.chosen[0].oid);
  const sacrificed = sacrificeChosenPermanents(cleared, plan.chosen);
  return applyResolutionEffects(
    sacrificed,
    pending.sourceOid,
    pending.controller,
    pending.remaining,
    pending.x,
    pending.objectToGraveyard,
    {
      ...pending.tally,
      sacrificedPermanents: (pending.tally.sacrificedPermanents ?? 0) + plan.chosen.length,
      sacrificedPermanentPower: sacrificedPower,
      sacrificedPermanentToughness: sacrificedToughness,
    },
    pending.deferredTriggers,
    pending.sourceCard,
  );
}

/** Applies the selected group in canonical selection order, then resumes. */
export function answerPermanentUntap(trace: Trace, oid: ObjectId | null): Trace {
  const pending = trace.state.pendingPermanentUntap;
  if (pending === undefined) throw new Error('answerPermanentUntap: no permanent untap is pending');
  const clearedState = withTurn(trace.state, { awaiting: null, awaitingPlayer: null });
  const { pendingPermanentUntap: _answered, ...withoutPending } = clearedState;
  const cleared = withState(trace, withoutPending);
  let selected: PendingPermanentUntapChoice | null = null;
  if (oid !== null) {
    selected = pending.permanents.find((candidate) => candidate.oid === oid) ?? null;
    if (selected === null) throw new Error(`answerPermanentUntap: ${oid} is not a pending candidate`);
  }
  const chosen = selected === null ? pending.chosen : [...pending.chosen, selected];
  const selectedIndex = selected === null ? -1 : pending.permanents.indexOf(selected);
  const candidates = oid === null ? [] : pending.permanents.slice(selectedIndex + 1);
  const remainingCount = pending.remainingCount - (oid === null ? 0 : 1);

  if (oid !== null && remainingCount > 0 && candidates.length > 0) {
    return awaitPermanentUntap(
      cleared,
      pending.sourceOid,
      pending.controller,
      candidates,
      chosen,
      remainingCount,
      pending.filter,
      pending.remaining,
      pending.x,
      pending.objectToGraveyard,
      pending.tally,
      pending.deferredTriggers,
      pending.sourceCard,
    );
  }

  let untapped = cleared;
  for (const selected of chosen) {
    if (isCurrentPermanentUntapCandidate(untapped.state, pending, selected)) {
      untapped = untapObject(untapped, selected.oid);
    }
  }
  return applyResolutionEffects(
    untapped,
    pending.sourceOid,
    pending.controller,
    pending.remaining,
    pending.x,
    pending.objectToGraveyard,
    pending.tally,
    pending.deferredTriggers,
    pending.sourceCard,
  );
}

/** CR 701.27: choose any number first, then increment each existing kind once. */
export function answerProliferate(trace: Trace, answer: ProliferationChoice | null): Trace {
  const pending = trace.state.pendingProliferate!;
  if (answer !== null) {
    return withState(trace, {
      ...trace.state,
      pendingProliferate: { ...pending, selected: [...pending.selected, answer] },
    });
  }
  const { pendingProliferate: _answered, ...withoutPending } = trace.state;
  let current = withState(trace, withTurn(withoutPending, { awaiting: null, awaitingPlayer: null }));
  for (const choice of pending.candidates) {
    if (!pending.selected.some((selected) => sameTarget(selected, choice))) continue;
    if (choice.kind === 'player') {
      const seat = current.state.players[choice.player];
      if ((seat.poison ?? 0) > 0) {
        current = givePlayerCounters(current, choice.player, 'poison', 1);
      }
      if ((seat.energy ?? 0) > 0) {
        current = givePlayerCounters(current, choice.player, 'energy', 1);
      }
    } else {
      const object = lookupObject(current.state.objects, choice.oid)!;
      for (const kind of COUNTER_KINDS) {
        if (counterCount(object.counters, kind) > 0) {
          current = placeCounters(current, choice.oid, kind, 1, pending.controller);
        }
      }
    }
  }
  return applyResolutionEffects(
    current,
    pending.sourceOid,
    pending.controller,
    pending.remaining,
    pending.x,
    pending.objectToGraveyard,
    pending.tally,
    pending.deferredTriggers,
    pending.sourceCard,
    trace.events.length,
  );
}

function canonicalCardName(name: string): string {
  return name.trim().normalize('NFKC').toLowerCase();
}

function answerSearchedCardName(
  cleared: Trace,
  pending: PendingCardNameChoice,
  found: ObjectId,
  name: string,
): Trace {
  const printed = lookupObject(cleared.state.objects, found)?.card;
  const mayPut =
    printed !== undefined &&
    printedCardTypes(printed).includes('creature') &&
    canonicalCardName(printed.name) !== canonicalCardName(name);
  if (!mayPut) {
    return applyResolutionEffects(
      shuffleLibrary(cleared, pending.player),
      pending.sourceOid,
      pending.controller,
      pending.remaining,
      pending.x,
      pending.objectToGraveyard,
      pending.tally,
      pending.deferredTriggers,
      pending.sourceCard,
    );
  }
  return searchPause(cleared, {
    player: pending.controller,
    libraryOwner: pending.player,
    cards: [found],
    destination: 'battlefield',
    count: 1,
    reveal: false,
    mayFail: true,
    taken: [],
    sourceOid: pending.sourceOid,
    ...(pending.sourceCard === undefined ? {} : { sourceCard: pending.sourceCard }),
    controller: pending.controller,
    remaining: pending.remaining,
    x: pending.x,
    objectToGraveyard: pending.objectToGraveyard,
    tally: pending.tally,
    deferredTriggers: pending.deferredTriggers,
    nameGate: 'put',
  });
}

/** Banks one name, then reveals and moves every player's top card together. */
export function answerCardName(trace: Trace, name: string): Trace {
  const pending = trace.state.pendingCardNameChoice;
  if (pending === undefined) throw new Error('answerCardName: no card-name choice is pending');
  const clearedState = withTurn(trace.state, { awaiting: null, awaitingPlayer: null });
  const { pendingCardNameChoice: _answered, ...withoutPending } = clearedState;
  const cleared = withState(trace, withoutPending);
  if (pending.searchedCard !== undefined)
    return answerSearchedCardName(cleared, pending, pending.searchedCard, name);
  const chosen: readonly ChosenCardName[] = [...pending.chosen, { player: pending.player, name }];
  const [next, ...rest] = pending.remainingPlayers;
  if (next !== undefined) {
    return awaitCardNameChoice(
      cleared,
      pending.sourceOid,
      pending.controller,
      next,
      rest,
      chosen,
      pending.remaining,
      pending.x,
      pending.objectToGraveyard,
      pending.tally,
      pending.deferredTriggers,
      pending.sourceCard,
      pending.targetPlayer,
    );
  }

  if (pending.targetPlayer !== undefined) {
    const target = cleared.state.players[pending.targetPlayer];
    const candidates = [...target.graveyard, ...target.hand, ...target.library].filter((oid) => {
      const printed = lookupObject(cleared.state.objects, oid)?.card.name;
      return printed !== undefined && canonicalCardName(printed) === canonicalCardName(name);
    });
    if (candidates.length === 0) {
      return applyResolutionEffects(
        shuffleLibrary(cleared, pending.targetPlayer),
        pending.sourceOid,
        pending.controller,
        pending.remaining,
        pending.x,
        pending.objectToGraveyard,
        pending.tally,
        pending.deferredTriggers,
        pending.sourceCard,
      );
    }
    return awaitNamedZoneExile(cleared, {
      player: pending.controller,
      targetPlayer: pending.targetPlayer,
      name,
      candidates,
      chosen: [],
      sourceOid: pending.sourceOid,
      ...(pending.sourceCard === undefined ? {} : { sourceCard: pending.sourceCard }),
      controller: pending.controller,
      remaining: pending.remaining,
      x: pending.x,
      objectToGraveyard: pending.objectToGraveyard,
      tally: pending.tally,
      deferredTriggers: pending.deferredTriggers,
    });
  }

  const tops = chosen.map(({ player, name: chosenName }) => ({
    player,
    chosenName,
    oid: cleared.state.players[player].library[0] ?? null,
  }));
  let moved = tops.reduce((current, top) => revealTopCards(current, top.player, 1), cleared);
  for (const top of tops) {
    const oid = top.oid;
    if (oid === null) continue;
    const printed = lookupObject(moved.state.objects, oid)?.card.name;
    if (printed !== undefined && canonicalCardName(printed) === canonicalCardName(top.chosenName)) {
      moved = moveObject(moved, oid, 'hand');
      continue;
    }
    moved = withState(
      moved,
      updatePlayer(moved.state, top.player, (player) => ({
        ...player,
        library: [...player.library.filter((entry) => entry !== oid), oid],
      })),
    );
  }
  return applyResolutionEffects(
    moved,
    pending.sourceOid,
    pending.controller,
    pending.remaining,
    pending.x,
    pending.objectToGraveyard,
    pending.tally,
    pending.deferredTriggers,
    pending.sourceCard,
  );
}

/** Banks one canonical subset member, or applies the chosen set and shuffles. */
export function answerNamedZoneExile(trace: Trace, oid: ObjectId | null): Trace {
  const pending = trace.state.pendingNamedZoneExile;
  if (pending === undefined) throw new Error('answerNamedZoneExile: no named-zone exile is pending');
  const clearedState = withTurn(trace.state, { awaiting: null, awaitingPlayer: null });
  const { pendingNamedZoneExile: _answered, ...withoutPending } = clearedState;
  const cleared = withState(trace, withoutPending);
  const index = oid === null ? -1 : pending.candidates.indexOf(oid);
  if (oid !== null && index < 0) throw new Error(`answerNamedZoneExile: ${oid} is not available`);
  const chosen = oid === null ? pending.chosen : [...pending.chosen, oid];
  const candidates = oid === null ? [] : pending.candidates.slice(index + 1);
  if (oid !== null && candidates.length > 0) {
    return awaitNamedZoneExile(cleared, { ...pending, candidates, chosen });
  }
  const exiled = chosen.reduce((current, selected) => moveObject(current, selected, 'exile'), cleared);
  return applyResolutionEffects(
    shuffleLibrary(exiled, pending.targetPlayer),
    pending.sourceOid,
    pending.controller,
    pending.remaining,
    pending.x,
    pending.objectToGraveyard,
    pending.tally,
    pending.deferredTriggers,
    pending.sourceCard,
  );
}
