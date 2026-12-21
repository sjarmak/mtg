/**
 * Object lookup and zone movement.
 *
 * Zones are ordered id lists; the object record is the single home for object
 * data, so a move is "drop the id from one list, add it to another, rewrite one
 * object". Library index 0 is the top of the library.
 */
import {
  COUNTER_KINDS,
  SAGA_SUBTYPE,
  type BasicLandType,
  type Card,
  type Color,
  type KeywordAbility,
  type LandCard,
  type LandEntryCondition,
  type LibraryPosition,
  type TokenSpec,
} from '@mtg/dsl';
import {
  adventureFaceOf,
  cardManaValue,
  hasTransformBackFace,
  isAuraCard,
  isSpellCard,
  isSplitRoom,
  printedCardTypes,
  printedEntryReplacement,
  tokenCard,
  transformedPermanentFaceOf,
} from '@mtg/dsl';
import { devourCountersFor, recordGraveyardEntryMetadata } from './families/pareto26d-commander-keywords';
import { printedCardSubtypes } from './characteristics';
import { selectPrintedByCardFilter } from './zone-filter';
import { effectsRegisteredBy, registerStatics } from './abilities';
import { attachAuraTo, attachAuraToPlayer, detached, isLegalAuraEntryHost, unattachFromHost } from './attach';
import { conditionHolds } from './characteristics';
import type { ContinuousEffect, Counters } from './continuous';
import {
  addCounters,
  counterCount,
  detachEffectsFromSubject,
  hasCounters,
  NO_COUNTERS,
  objectFilter,
  onlyObject,
  setCounterCount,
} from './continuous';
import { costModifiersRegisteredBy, registerCostModifiers } from './cost';
import {
  battlefieldEntryCounterAndSubtypeReplacementsFor,
  graveyardEntryCounterReplacementsFor,
  registerStaticReplacements,
  staticReplacementsRegisteredBy,
} from './static-replacements';
import type { ObjectId, PlayerId } from './ids';
import { abilityObjectId, continuousEffectId, objectId } from './ids';
import { lifeGainedThisTurn, lifeLostByOpponentsThisTurn } from './life-history';
import {
  abilitiesOf,
  characteristicsOf,
  copiableValuesOf,
  copySnapshotOf,
  controllerOf,
  derivedCharacteristics,
  hasCardType,
  hasKeyword,
  hasSubtype,
  isCreatureObject,
  powerOf,
  startingLoyaltyOf,
  startingDefenseOf,
} from './layers';
import { applyReplacements, earliestTimestamp } from './replacement';
import type { ReplacementEffect } from './replacement-effects';
import { nextBelow, shuffle } from './rng';
import { pruneExpiredControlledSourceUntapHolds } from './untap-holds';
import type {
  DeathRecurrence,
  DelayedRebound,
  EncodedCipherLink,
  GameObject,
  GameState,
  EntryCounterKind,
  PendingBattlefieldEntry,
  PendingBattlefieldEntryBatch,
  ZoneId,
} from './state';
import { copiableCardOf } from './state';
import type { Trace } from './trace';
import { emit, playerOf, putObject, updatePlayer, withState } from './trace';
import { zoneChangeReplacementsFor } from './zone-change-replacements';
import { sweepDetentionsForSubject } from './detention';
import { processUginTokenLeftBattlefield } from './families/pareto44c-commander-wave5';
import { battleProtector } from './siege';
import { loseLife } from './life';
import { clearRingBearerForObject } from './ring';
import { sacrificePermanent } from './destruction';
import { removeObjectFromCombat } from './combat-state';
import {
  answerBattlefieldEntryBatch,
  bindEntryBatchEventsToFinalState,
  answerEntryTimestampNext as answerEntryTimestampNextInBatch,
  awaitEntryChoice,
  cardWithCopyException,
  cardWithEntryCharacteristics,
  entryBatchEvaluationState,
  entryChoiceFor,
  mergeEntryBatchReplacements,
  startBattlefieldEntryBatch,
  type ResolvedEntryChoices,
} from './battlefield-entry';
import { lookupObject } from './object-table';
import { cardHasCyclingAbility, staticPlayerRuleApplies, staticPlayerRuleInstances } from './player-rules';
import { canPlayerWinGame, exileNonCastNontokenCreaturesApplies, playersCanDrawCards } from './game-rules';
import { endGameWith } from './sba';
import { opponentOf } from './ids';
import { countZoneCards } from './zone-filter';

export function tryObject(state: GameState, oid: ObjectId): GameObject | undefined {
  return lookupObject(state.objects, oid);
}

/** Throws on a missing id: a dangling reference is a kernel invariant break. */
export function getObject(state: GameState, oid: ObjectId): GameObject {
  const object = lookupObject(state.objects, oid);
  if (object === undefined) throw new Error(`unknown game object: ${oid}`);
  return object;
}

export function updateObject(
  state: GameState,
  oid: ObjectId,
  fn: (object: GameObject) => GameObject,
): GameState {
  return putObject(state, fn(getObject(state, oid)));
}

/** Every object currently on the battlefield, in entry order. */
export function battlefieldObjects(state: GameState): readonly GameObject[] {
  return state.battlefield.map((oid) => getObject(state, oid));
}

/**
 * Creatures on the battlefield, by *derived* type (layer 4), not by printed
 * card type — an animated artifact is a creature here, and a creature whose
 * type was stripped is not.
 */
export function creaturesOnBattlefield(state: GameState): readonly GameObject[] {
  return battlefieldObjects(state).filter((object) => isCreatureObject(state, object.oid));
}

/** Control is layer 2's answer, so a control-change effect moves these lists. */
export function creaturesControlledBy(state: GameState, player: PlayerId): readonly GameObject[] {
  return creaturesOnBattlefield(state).filter((object) => controllerOf(state, object.oid) === player);
}

export function landsControlledBy(state: GameState, player: PlayerId): readonly GameObject[] {
  return battlefieldObjects(state).filter(
    (object) => controllerOf(state, object.oid) === player && hasCardType(state, object.oid, 'land'),
  );
}

export function isOnBattlefield(state: GameState, oid: ObjectId): boolean {
  const object = tryObject(state, oid);
  return object !== undefined && object.zone === 'battlefield';
}

function removeFromZone(state: GameState, object: GameObject): GameState {
  const drop = (ids: readonly ObjectId[]): ObjectId[] => ids.filter((id) => id !== object.oid);
  switch (object.zone) {
    case 'battlefield':
      return { ...state, battlefield: drop(state.battlefield) };
    case 'exile':
      return { ...state, exile: drop(state.exile) };
    case 'stack':
      return { ...state, stack: state.stack.filter((entry) => entry.oid !== object.oid) };
    case 'command':
      return state;
    case 'landStation':
      return updatePlayer(state, object.owner, (p) => ({
        ...p,
        ...(p.landStation === undefined ? {} : { landStation: drop(p.landStation) }),
      }));
    case 'library':
      return updatePlayer(state, object.owner, (p) => ({ ...p, library: drop(p.library) }));
    case 'hand':
      return updatePlayer(state, object.owner, (p) => ({ ...p, hand: drop(p.hand) }));
    case 'graveyard':
      return updatePlayer(state, object.owner, (p) => ({ ...p, graveyard: drop(p.graveyard) }));
  }
}

function addToZone(state: GameState, object: GameObject, zone: ZoneId): GameState {
  switch (zone) {
    case 'battlefield':
      return { ...state, battlefield: [...state.battlefield, object.oid] };
    case 'exile':
      return { ...state, exile: [...state.exile, object.oid] };
    case 'stack':
      // Stack entries are appended by `stack.ts`, which owns target bookkeeping.
      return state;
    case 'command':
      return state;
    case 'landStation':
      return updatePlayer(state, object.owner, (p) => ({
        ...p,
        landStation: [...(p.landStation ?? []), object.oid],
      }));
    case 'library':
      return updatePlayer(state, object.owner, (p) => ({ ...p, library: [...p.library, object.oid] }));
    case 'hand':
      return updatePlayer(state, object.owner, (p) => ({ ...p, hand: [...p.hand, object.oid] }));
    case 'graveyard':
      return updatePlayer(state, object.owner, (p) => ({ ...p, graveyard: [...p.graveyard, object.oid] }));
  }
}

/**
 * How a permanent arrives on the battlefield, after CR 614 replacement effects
 * have had their say ("enters tapped", "enters with a +1/+1 counter" — both are
 * replacement effects modifying the entry event, not triggers).
 */
interface Arrival {
  readonly state: GameState;
  readonly tapped: boolean;
  readonly counters: Counters;
  readonly appliedIds: readonly string[];
  readonly addSubtypes?: readonly string[];
}

/**
 * Unbreathing Horde's count, taken as the permanent arrives: the other creatures of
 * the subtype the controller controls now, and the cards of that subtype in their
 * graveyard, which includes the entering card itself when it comes from there.
 */
function subtypeControlledAndInGraveyard(
  state: GameState,
  entering: ObjectId,
  controller: PlayerId,
  subtype: string,
): number {
  const controlled = state.battlefield.filter(
    (oid) => oid !== entering && controllerOf(state, oid) === controller && hasSubtype(state, oid, subtype),
  ).length;
  const buried = state.players[controller].graveyard.filter((oid) => hasSubtype(state, oid, subtype)).length;
  return controlled + buried;
}

/**
 * `forcedTapped` is an effect saying "tapped" about *this* arrival, which is
 * not the same fact as a card printing "enters tapped" and is why it is a
 * parameter rather than another `printedEntryReplacement` kind. Farseek's land
 * has nothing printed on it; the search put it down tapped. Both end at the
 * same intrinsic CR 614 modification below, so an "enters untapped"
 * replacement — none exists yet — would see one event to replace rather than
 * two ways of arriving.
 */
function hasRevealableSubtypeCard(
  state: GameState,
  player: PlayerId,
  subtype: string,
  secondSubtype?: string,
): boolean {
  return state.players[player].hand.some((cardOid) => {
    const candidate = tryObject(state, cardOid);
    if (candidate === undefined) return false;
    const subtypes = printedCardSubtypes(candidate.card, true);
    return subtypes.includes(subtype) || (secondSubtype !== undefined && subtypes.includes(secondSubtype));
  });
}

function landEntryConditionHolds(
  state: GameState,
  controller: PlayerId,
  condition: LandEntryCondition,
): boolean {
  switch (condition.kind) {
    case 'opponentsAtLeast':
      // In 2-player 1v1 games there is 1 opponent, so >= 2 opponents is false (enters tapped).
      return state.players.length - 1 >= condition.count;
    case 'controlsPlaneswalker':
      return state.battlefield.some(
        (candidate) =>
          controllerOf(state, candidate) === controller && hasCardType(state, candidate, 'planeswalker'),
      );
    case 'anyPlayerLifeAtMost':
      return state.players.some((seat) => seat.life <= condition.life);
    case 'opponentsControlLandsAtLeast': {
      const count = state.battlefield.filter(
        (candidate) => controllerOf(state, candidate) !== controller && hasCardType(state, candidate, 'land'),
      ).length;
      return count >= condition.count;
    }
    case 'controlsBasicLand':
      return state.battlefield.some((candidate) => {
        if (controllerOf(state, candidate) !== controller || !hasCardType(state, candidate, 'land')) {
          return false;
        }
        const obj = tryObject(state, candidate);
        return (
          obj !== undefined &&
          (obj.card.supertypes.includes('basic') ||
            (obj.card.kind === 'land' && obj.card.basicLandType !== undefined))
        );
      });
    case 'controlsLegendaryCreature':
      return state.battlefield.some(
        (candidate) =>
          controllerOf(state, candidate) === controller &&
          hasCardType(state, candidate, 'creature') &&
          characteristicsOf(state, candidate).supertypes.includes('legendary'),
      );
    case 'controlsBasicLandSubtypeAtLeast': {
      const count = state.battlefield.filter(
        (candidate) =>
          controllerOf(state, candidate) === controller && hasSubtype(state, candidate, condition.landType),
      ).length;
      return count >= condition.count;
    }
    case 'turnNumberAtMost': {
      // Each player's 1st, 2nd, or 3rd turn corresponds to global turn <= count * players.length.
      return state.turn.number <= condition.count * state.players.length;
    }
    case 'controlsColorPermanent':
      return state.battlefield.some(
        (candidate) =>
          controllerOf(state, candidate) === controller &&
          characteristicsOf(state, candidate).colors.some((c) => condition.colors.includes(c)),
      );
    case 'controlsSubtype':
      return state.battlefield.some(
        (candidate) =>
          controllerOf(state, candidate) === controller &&
          (hasSubtype(state, candidate, condition.subtype) ||
            (condition.secondSubtype !== undefined && hasSubtype(state, candidate, condition.secondSubtype))),
      );
  }
}

function arrivalOf(
  state: GameState,
  oid: ObjectId,
  controller: PlayerId,
  forcedTapped = false,
  copiedCard?: Card,
  chosenX = 0,
  optionalCounter?: { readonly counter: EntryCounterKind; readonly count: number },
  paidEntryLife?: boolean,
  tributeCounters?: number,
  revealedEntryCard?: boolean,
  extraCounters?: { readonly counter: EntryCounterKind; readonly count: number },
): Arrival {
  const object = getObject(state, oid);
  // Every card kind that prints an entry clause, read through the one
  // derivation in `@mtg/dsl` (`printedEntryReplacement`). This asked
  // `card.kind === 'land'` until `mtg-hgmz`, which is why a mana rock could
  // not buy its discount with a turn of tempo: the machinery below never cared
  // which kind produced the modification, and the question was the limit.
  const enteringCard = copiedCard ?? copiableCardOf(object);
  const enteringTypes = printedCardTypes(enteringCard);
  const opponentTappedRule =
    ((enteringTypes.includes('artifact') || enteringTypes.includes('creature')) &&
      staticPlayerRuleApplies(state, controller, 'artifactsAndCreaturesEnterTapped')) ||
    (enteringTypes.includes('creature') &&
      staticPlayerRuleApplies(state, controller, 'creaturesEnterTapped')) ||
    (enteringTypes.includes('artifact') &&
      staticPlayerRuleApplies(state, controller, 'opponentArtifactsEnterTapped'));
  const opponentForcesCreatureTapped =
    enteringTypes.includes('creature') &&
    state.battlefield.some((sourceOid) => {
      const sourceObj = lookupObject(state.objects, sourceOid);
      if (sourceObj === undefined || sourceObj.zone !== 'battlefield') return false;
      const sourceController = controllerOf(state, sourceOid);
      if (sourceController === controller) return false;
      return abilitiesOf(state, sourceOid).some(
        (ability) =>
          ability.kind === 'static' && ability.modification.kind === 'opponentsCreaturesEnterTapped',
      );
    });
  const printed = printedEntryReplacement(enteringCard);
  const gatesUntapped =
    enteringCard.subtypes.includes('Gate') &&
    state.battlefield.some((candidate) => {
      if (controllerOf(state, candidate) !== controller) return false;
      const c = copiableCardOf(getObject(state, candidate));
      return c.kind === 'land' && c.gatesEnterUntapped === true;
    });
  const landsEnterUntapped =
    enteringTypes.includes('land') &&
    staticPlayerRuleApplies(state, controller, 'landsYouControlEnterUntapped');
  const entersTapped =
    !gatesUntapped &&
    !landsEnterUntapped &&
    (forcedTapped ||
      opponentTappedRule ||
      opponentForcesCreatureTapped ||
      printed?.kind === 'entersTapped' ||
      printed?.kind === 'entersTappedDoesNotUntap' ||
      printed?.kind === 'entersTappedChooseColor' ||
      printed?.kind === 'entersTappedAsCopyOfLand' ||
      (printed?.kind === 'entersWithCounters' && printed.alsoEntersTapped === true) ||
      (printed?.kind === 'payLifeOrEntersTapped' && paidEntryLife !== true) ||
      (printed?.kind === 'chooseBasicLandTypeAndPayLifeOrEntersTapped' && paidEntryLife !== true) ||
      (printed?.kind === 'entersTappedUnlessAndChooseBasicLandType' &&
        landsControlledBy(state, controller).filter((l) => l.oid !== oid).length > printed.maxOtherLands) ||
      (printed?.kind === 'entersTappedUnlessRevealFromHand' &&
        !(
          printed.orControlsSubtype === true &&
          state.battlefield.some(
            (candidate) =>
              controllerOf(state, candidate) === controller && hasSubtype(state, candidate, printed.subtype),
          )
        ) &&
        (revealedEntryCard !== true ||
          !hasRevealableSubtypeCard(state, controller, printed.subtype, printed.secondSubtype))) ||
      (printed?.kind === 'entersTappedUnlessCondition' &&
        !landEntryConditionHolds(state, controller, printed.condition)) ||
      (printed?.kind === 'entersTappedUnless' &&
        !conditionHolds(
          { state, battlefield: state.battlefield, map: derivedCharacteristics(state) },
          printed.condition,
          oid,
          controller,
        )) ||
      (printed?.kind === 'entersTappedUnlessControlsLandSubtype' &&
        !landsControlledBy(state, controller).some((land) =>
          printed.landTypes.some((type) => hasSubtype(state, land.oid, type)),
        )));
  const entersAsSaga =
    enteringTypes.includes('enchantment') && printedCardSubtypes(enteringCard, true).includes(SAGA_SUBTYPE);
  const intrinsics: readonly ReplacementEffect[] = [
    ...(entersTapped
      ? [
          {
            id: `intrinsic:${oid}:entry`,
            sourceOid: oid,
            controller,
            timestamp: -2,
            duration: 'whileOnBattlefield' as const,
            selfReplacement: true,
            trigger: { kind: 'enters' as const, oid, controller },
            modification: { kind: 'entersTapped' as const },
          },
        ]
      : []),
    ...(entersAsSaga
      ? [
          {
            id: `intrinsic:${oid}:entry:saga-lore`,
            sourceOid: oid,
            controller,
            timestamp: -1,
            duration: 'whileOnBattlefield' as const,
            selfReplacement: true,
            trigger: { kind: 'enters' as const, oid, controller },
            modification: {
              kind: 'entersWithCounters' as const,
              counter: 'lore' as const,
              count: 1,
            },
          },
        ]
      : []),
    ...(printed?.kind === 'entersWithCounters' &&
    (printed.onlyIfPermanentLeftThisTurn !== true ||
      (state.turn.battlefieldDeparturesThisTurn ?? []).some(
        (departure) => departure.controller === controller,
      )) &&
    (printed.onlyIfOpponentDealtDamageThisTurn !== true ||
      state.turn.playersDealtDamageThisTurn.includes(opponentOf(controller))) &&
    (printed.onlyIfControllerAttackedThisTurn !== true ||
      state.turn.playersWhoAttackedWithCreatureThisTurn.includes(controller)) &&
    (printed.onlyIfCreatureDiedThisTurn !== true ||
      (state.turn.battlefieldDeparturesThisTurn ?? []).some(
        (departure) => departure.creature && departure.died,
      )) &&
    (printed.onlyIfKicked !== true || (object.kicked ?? 0) > 0)
      ? [
          {
            id: `intrinsic:${oid}:entry:counters`,
            sourceOid: oid,
            controller,
            timestamp: -1,
            duration: 'whileOnBattlefield' as const,
            selfReplacement: true,
            trigger: { kind: 'enters' as const, oid, controller },
            modification: {
              kind: 'entersWithCounters' as const,
              counter: printed.counter,
              count: (() => {
                const base =
                  typeof printed.count === 'number'
                    ? printed.count
                    : printed.count.kind === 'chosenX'
                      ? chosenX
                      : printed.count.kind === 'timesKicked'
                        ? printed.count.each * (object.kicked ?? 0)
                        : printed.count.kind === 'otherSubtypeControlledAndInGraveyard'
                          ? subtypeControlledAndInGraveyard(state, oid, controller, printed.count.subtype)
                          : printed.count.kind === 'countZoneCards'
                            ? countZoneCards(state, controller, printed.count)
                            : printed.count.kind === 'creaturesDiedThisTurn'
                              ? (state.turn.battlefieldDeparturesThisTurn ?? []).filter(
                                  (departure) => departure.creature && departure.died,
                                ).length
                              : printed.count.kind === 'lifeGainedThisTurn'
                                ? lifeGainedThisTurn(state, controller)
                                : printed.count.kind === 'manaSpentToCast'
                                  ? (object.spellManaSpent ?? 0)
                                  : printed.count.kind === 'colorsOfManaSpentToCast'
                                    ? (object.manaColorsSpent?.length ?? 0)
                                    : printed.count.kind === 'graveyardSubtypeCount'
                                      ? ((sub: string) =>
                                          state.players[controller].graveyard.filter((gyOid) =>
                                            printedCardSubtypes(getObject(state, gyOid).card).includes(sub),
                                          ).length)(printed.count.subtype)
                                      : printed.count.kind === 'otherRedAndGreenCreaturesYouControl'
                                        ? state.battlefield.reduce((total, candidate) => {
                                            if (
                                              candidate === oid ||
                                              controllerOf(state, candidate) !== controller ||
                                              !hasCardType(state, candidate, 'creature')
                                            ) {
                                              return total;
                                            }
                                            const colors = characteristicsOf(state, candidate).colors;
                                            return (
                                              total +
                                              (colors.includes('R') ? 1 : 0) +
                                              (colors.includes('G') ? 1 : 0)
                                            );
                                          }, 0)
                                        : printed.count.kind === 'delvedInstantOrSorceryCount'
                                          ? (object.delvedInstantSorceryCount ?? 0)
                                          : printed.count.kind === 'nonbasicLandsOpponentsControl'
                                            ? state.battlefield.filter(
                                                (candidate) =>
                                                  controllerOf(state, candidate) !== controller &&
                                                  hasCardType(state, candidate, 'land') &&
                                                  !characteristicsOf(state, candidate).supertypes.includes(
                                                    'basic',
                                                  ),
                                              ).length
                                            : printed.count.kind === 'damageDealtToOpponentsThisTurn'
                                              ? (state.turn.damageDealtToPlayersThisTurn?.[
                                                  opponentOf(controller)
                                                ] ?? 0)
                                              : printed.count.kind === 'greatestControlledCreatures'
                                                ? state.players.reduce((best, seat) => {
                                                    const count = state.battlefield.filter(
                                                      (candidate) =>
                                                        controllerOf(state, candidate) === seat.id &&
                                                        hasCardType(state, candidate, 'creature'),
                                                    ).length;
                                                    return Math.max(best, count);
                                                  }, 0)
                                                : lifeLostByOpponentsThisTurn(state, controller);
                const doublingCount = staticPlayerRuleInstances(
                  state,
                  controller,
                  'doubleEffectCountersOnControlledPermanents',
                ).length;
                if (
                  base <= 0 ||
                  printed.counter !== 'plusOnePlusOne' ||
                  !enteringTypes.includes('creature')
                ) {
                  return base > 0 ? base * 2 ** doublingCount : base;
                }
                return (
                  (base +
                    staticPlayerRuleInstances(state, controller, 'extraPlusOneCounterOnCreatures').length) *
                  2 ** doublingCount
                );
              })(),
            },
          },
        ]
      : []),
    ...(object.entersWithExtraPlusOnePlusOne !== undefined && object.entersWithExtraPlusOnePlusOne > 0
      ? [
          {
            id: `intrinsic:${oid}:entry:extra-plus-one`,
            sourceOid: oid,
            controller,
            timestamp: -1,
            duration: 'whileOnBattlefield' as const,
            selfReplacement: true,
            trigger: { kind: 'enters' as const, oid, controller },
            modification: {
              kind: 'entersWithCounters' as const,
              counter: 'plusOnePlusOne' as const,
              count:
                object.entersWithExtraPlusOnePlusOne *
                2 **
                  staticPlayerRuleInstances(state, controller, 'doubleEffectCountersOnControlledPermanents')
                    .length,
            },
          },
        ]
      : []),
    ...((object.gainedBloodthirst ?? 0) > 0 &&
    state.turn.playersDealtDamageThisTurn.includes(opponentOf(controller))
      ? [
          {
            id: `intrinsic:${oid}:entry:gained-bloodthirst`,
            sourceOid: oid,
            controller,
            timestamp: -1,
            duration: 'whileOnBattlefield' as const,
            selfReplacement: true,
            trigger: { kind: 'enters' as const, oid, controller },
            modification: {
              kind: 'entersWithCounters' as const,
              counter: 'plusOnePlusOne' as const,
              count: object.gainedBloodthirst ?? 0,
            },
          },
        ]
      : []),
    ...(optionalCounter === undefined
      ? []
      : [
          {
            id: `intrinsic:${oid}:entry:optional-counter`,
            sourceOid: oid,
            controller,
            timestamp: 0,
            duration: 'whileOnBattlefield' as const,
            selfReplacement: true,
            trigger: { kind: 'enters' as const, oid, controller },
            modification: {
              kind: 'entersWithCounters' as const,
              counter: optionalCounter.counter,
              count: optionalCounter.count,
            },
          },
        ]),
    ...(tributeCounters === undefined || tributeCounters <= 0
      ? []
      : [
          {
            id: `intrinsic:${oid}:entry:tribute`,
            sourceOid: oid,
            controller,
            timestamp: 0,
            duration: 'whileOnBattlefield' as const,
            selfReplacement: true,
            trigger: { kind: 'enters' as const, oid, controller },
            modification: {
              kind: 'entersWithCounters' as const,
              counter: 'plusOnePlusOne' as const,
              count: tributeCounters,
            },
          },
        ]),
    ...((copiedCard ?? copiableCardOf(object)).keywordAbilities ?? []).flatMap(
      (keyword, index): ReplacementEffect[] =>
        keyword.kind === 'graft'
          ? [
              {
                id: `intrinsic:${oid}:entry:graft:${String(index)}`,
                sourceOid: oid,
                controller,
                timestamp: 0,
                duration: 'whileOnBattlefield' as const,
                selfReplacement: true,
                trigger: { kind: 'enters' as const, oid, controller },
                modification: {
                  kind: 'entersWithCounters' as const,
                  counter: 'plusOnePlusOne' as const,
                  count: keyword.count,
                },
              },
            ]
          : keyword.kind === 'vanishing'
            ? [
                {
                  id: `intrinsic:${oid}:entry:vanishing:${String(index)}`,
                  sourceOid: oid,
                  controller,
                  timestamp: 0,
                  duration: 'whileOnBattlefield' as const,
                  selfReplacement: true,
                  trigger: { kind: 'enters' as const, oid, controller },
                  modification: {
                    kind: 'entersWithCounters' as const,
                    counter: 'time' as const,
                    count: keyword.count,
                  },
                },
              ]
            : [],
    ),
    ...(extraCounters === undefined || extraCounters.count <= 0
      ? []
      : [
          {
            id: `intrinsic:${oid}:entry:extra-counters`,
            sourceOid: oid,
            controller,
            timestamp: 0,
            duration: 'whileOnBattlefield' as const,
            selfReplacement: true,
            trigger: { kind: 'enters' as const, oid, controller },
            modification: {
              kind: 'entersWithCounters' as const,
              counter: extraCounters.counter,
              count: extraCounters.count,
            },
          },
        ]),
    ...graveyardEntryCounterReplacementsFor(state, oid, controller, copiedCard ?? copiableCardOf(object)),
    ...battlefieldEntryCounterAndSubtypeReplacementsFor(
      state,
      oid,
      controller,
      copiedCard ?? copiableCardOf(object),
    ),
  ];
  const prepared: GameState =
    intrinsics.length === 0 ? state : { ...state, replacements: [...state.replacements, ...intrinsics] };
  const outcome = applyReplacements(prepared, {
    kind: 'enters',
    oid,
    controller,
    tapped: false,
    plusOnePlusOne: 0,
    minusOneMinusOne: 0,
    charge: 0,
    wish: 0,
    lore: 0,
    time: 0,
    arrowhead: 0,
  });
  const intrinsicIds = new Set(intrinsics.map((effect) => effect.id));
  const withEffects: GameState = {
    ...state,
    replacements:
      intrinsics.length === 0
        ? outcome.replacements
        : outcome.replacements.filter((effect) => !intrinsicIds.has(effect.id)),
  };
  const event = outcome.event;
  const appliedIds = outcome.appliedIds;
  if (event === null || event.kind !== 'enters') {
    return { state: withEffects, tapped: false, counters: NO_COUNTERS, appliedIds };
  }
  // Entry replacements first determine how many counters the permanent would
  // receive. Battlefield counter-placement replacements then rewrite that
  // proposal while their sources are live. The entering object has not yet
  // registered its own static abilities, so Corpsejack cannot double its own
  // entry counters; another Corpsejack already on the battlefield can.
  const recipientCard = copiedCard ?? copiableCardOf(object);
  const plusOutcome = applyReplacements(withEffects, {
    kind: 'counterPlacement',
    oid,
    controller,
    counter: 'plusOnePlusOne',
    count: event.plusOnePlusOne,
    recipientCard,
  });
  const plusEvent = plusOutcome.event;
  const minusState = { ...withEffects, replacements: plusOutcome.replacements };
  const minusOutcome = applyReplacements(minusState, {
    kind: 'counterPlacement',
    oid,
    controller,
    counter: 'minusOneMinusOne',
    count: event.minusOneMinusOne,
    recipientCard,
  });
  const minusEvent = minusOutcome.event;
  const chargeState = { ...withEffects, replacements: minusOutcome.replacements };
  const chargeOutcome = applyReplacements(chargeState, {
    kind: 'counterPlacement',
    oid,
    controller,
    counter: 'charge',
    count: event.charge,
    recipientCard,
  });
  const chargeEvent = chargeOutcome.event;
  const wishState = { ...withEffects, replacements: chargeOutcome.replacements };
  const wishOutcome = applyReplacements(wishState, {
    kind: 'counterPlacement',
    oid,
    controller,
    counter: 'wish',
    count: event.wish,
    recipientCard,
  });
  const wishEvent = wishOutcome.event;
  const loreState = { ...withEffects, replacements: wishOutcome.replacements };
  const loreOutcome = applyReplacements(loreState, {
    kind: 'counterPlacement',
    oid,
    controller,
    counter: 'lore',
    count: event.lore,
    recipientCard,
  });
  const loreEvent = loreOutcome.event;
  const timeState = { ...withEffects, replacements: loreOutcome.replacements };
  const timeOutcome = applyReplacements(timeState, {
    kind: 'counterPlacement',
    oid,
    controller,
    counter: 'time',
    count: event.time,
    recipientCard,
  });
  const timeEvent = timeOutcome.event;
  const arrowheadState = { ...withEffects, replacements: timeOutcome.replacements };
  const arrowheadOutcome = applyReplacements(arrowheadState, {
    kind: 'counterPlacement',
    oid,
    controller,
    counter: 'arrowhead',
    count: event.arrowhead,
    recipientCard,
  });
  const arrowheadEvent = arrowheadOutcome.event;
  let entryCounters = setCounterCount(
    setCounterCount(
      setCounterCount(
        setCounterCount(
          setCounterCount(
            {
              ...NO_COUNTERS,
              plusOnePlusOne:
                plusEvent?.kind === 'counterPlacement' && plusEvent.counter === 'plusOnePlusOne'
                  ? plusEvent.count
                  : 0,
              minusOneMinusOne:
                minusEvent?.kind === 'counterPlacement' && minusEvent.counter === 'minusOneMinusOne'
                  ? minusEvent.count
                  : 0,
            },
            'charge',
            chargeEvent?.kind === 'counterPlacement' && chargeEvent.counter === 'charge'
              ? chargeEvent.count
              : 0,
          ),
          'wish',
          wishEvent?.kind === 'counterPlacement' && wishEvent.counter === 'wish' ? wishEvent.count : 0,
        ),
        'lore',
        loreEvent?.kind === 'counterPlacement' && loreEvent.counter === 'lore' ? loreEvent.count : 0,
      ),
      'time',
      timeEvent?.kind === 'counterPlacement' && timeEvent.counter === 'time' ? timeEvent.count : 0,
    ),
    'arrowhead',
    arrowheadEvent?.kind === 'counterPlacement' && arrowheadEvent.counter === 'arrowhead'
      ? arrowheadEvent.count
      : 0,
  );
  if ((event.depletion ?? 0) > 0)
    entryCounters = setCounterCount(entryCounters, 'depletion', event.depletion!);
  if ((event.mining ?? 0) > 0) entryCounters = setCounterCount(entryCounters, 'mining', event.mining!);
  if ((event.ice ?? 0) > 0) entryCounters = setCounterCount(entryCounters, 'ice', event.ice!);
  if ((event.soul ?? 0) > 0) entryCounters = setCounterCount(entryCounters, 'soul', event.soul!);
  if ((event.oil ?? 0) > 0) entryCounters = setCounterCount(entryCounters, 'oil', event.oil!);
  if ((event.shield ?? 0) > 0) entryCounters = setCounterCount(entryCounters, 'shield', event.shield!);
  if ((event.fade ?? 0) > 0) entryCounters = setCounterCount(entryCounters, 'fade', event.fade!);
  if ((event.suspect ?? 0) > 0) entryCounters = setCounterCount(entryCounters, 'suspect', event.suspect!);
  if ((event.stun ?? 0) > 0) entryCounters = setCounterCount(entryCounters, 'stun', event.stun!);
  return {
    state: { ...withEffects, replacements: arrowheadOutcome.replacements },
    tapped: event.tapped,
    counters: entryCounters,
    appliedIds,
    ...(event.addSubtypes === undefined || event.addSubtypes.length === 0
      ? {}
      : { addSubtypes: event.addSubtypes }),
  };
}

/**
 * Everything an arrival owes once the object sits on the battlefield: the
 * printed statics it registers (CR 604.3) and the events its entry emits.
 *
 * One path, two callers. `moveObject` arrives by changing zones and
 * `createToken` arrives by creating an object (CR 111.3), and the whole
 * difference between them is `zoneChanged`, which stays with the caller: a
 * token comes from no zone, and an event saying it moved from one would be a
 * record of something that did not happen. Every other entry-time obligation
 * belongs here, so the next one is written once rather than twice (`mtg-4vf`).
 *
 * The CR 601.2f cost modifier a printed reduction registers rides the same
 * pre-pass, for the same reason: `registerCostModifiers` reads the object off
 * the state by id exactly as `registerStatics` does, so it has to run after
 * the record exists and before anything downstream asks what this permanent
 * costs its controller to trigger with.
 */
function completeArrival(
  trace: Trace,
  oid: ObjectId,
  arrival: Arrival,
  auraHost?: ObjectId,
  auraHostPlayer?: PlayerId,
): Trace {
  const preAttached =
    auraHostPlayer === undefined
      ? trace
      : withState(
          trace,
          putObject(trace.state, { ...getObject(trace.state, oid), attachedToPlayer: auraHostPlayer }),
        );
  // CR 707.2 / Essence of the Wild: creatures entering under a player's control enter as a copy of the source.
  const arrivingObj = getObject(preAttached.state, oid);
  const enteringIsCreature = printedCardTypes(copiableCardOf(arrivingObj)).includes('creature');
  let preState = preAttached.state;
  if (enteringIsCreature) {
    const essenceSource = preState.battlefield.find(
      (candidate) =>
        candidate !== oid &&
        controllerOf(preState, candidate) === arrivingObj.controller &&
        abilitiesOf(preState, candidate).some(
          (ability) =>
            ability.kind === 'static' && ability.modification.kind === 'creaturesYouControlEnterAsCopyOfSelf',
        ),
    );
    if (essenceSource !== undefined) {
      const timestamp = preState.nextId;
      preState = {
        ...preState,
        nextId: timestamp + 1,
        continuous: [
          ...preState.continuous,
          {
            id: continuousEffectId(timestamp),
            sourceOid: essenceSource,
            kind: 'copy',
            layer: '1',
            timestamp,
            duration: 'whileOnBattlefield',
            affects: onlyObject(oid),
            enabledWhile: null,
            copyOf: essenceSource,
          },
        ],
      };
    }
  }
  // The CR 614 replacement a printed doubler registers rides the same pre-pass
  // as the other two, for the third time and the same reason
  // (`static-replacements.ts` states it).
  let state = registerStaticReplacements(registerCostModifiers(registerStatics(preState, oid), oid), oid);
  if (arrival.addSubtypes !== undefined && arrival.addSubtypes.length > 0) {
    const timestamp = state.nextId;
    state = {
      ...state,
      nextId: timestamp + 1,
      continuous: [
        ...state.continuous,
        {
          id: continuousEffectId(timestamp),
          sourceOid: oid,
          kind: 'typeChange',
          layer: '4',
          timestamp,
          duration: 'whileOnBattlefield',
          affects: onlyObject(oid),
          enabledWhile: null,
          addTypes: [],
          removeTypes: [],
          addSubtypes: [...arrival.addSubtypes],
          removeAllSubtypes: false,
        },
      ],
    };
  }
  const registered = withState(trace, state);
  const attached =
    auraHost !== undefined
      ? attachAuraTo(registered, oid, auraHost)
      : auraHostPlayer !== undefined
        ? attachAuraToPlayer(registered, oid, auraHostPlayer)
        : registered;
  let object = getObject(attached.state, oid);
  let withCounters = attached;
  const entryRep = printedEntryReplacement(object.card);
  if (entryRep?.kind === 'chooseBasicLandType' && object.chosenBasicLandType === undefined) {
    const updatedObj: GameObject = { ...object, chosenBasicLandType: 'Island' };
    withCounters = withState(withCounters, putObject(withCounters.state, updatedObj));
    object = updatedObj;
  } else if (entryRep?.kind === 'entersWithCountersEqualToGreatestOtherCreaturePower') {
    let maxPower = 0;
    for (const c of creaturesControlledBy(withCounters.state, object.controller)) {
      if (c.oid === oid) continue;
      maxPower = Math.max(maxPower, powerOf(withCounters.state, c.oid));
    }
    if (maxPower > 0) {
      const updatedObj: GameObject = {
        ...object,
        counters: {
          ...object.counters,
          [entryRep.counter]: counterCount(object.counters, entryRep.counter) + maxPower,
        },
      };
      withCounters = withState(withCounters, putObject(withCounters.state, updatedObj));
      object = updatedObj;
    }
  }
  if (
    withCounters.state.turn.number > 0 &&
    characteristicsOf(withCounters.state, oid)?.cardTypes.includes('creature') === true
  ) {
    const prev = withCounters.state.turn.creaturesEnteredThisTurn ?? [0, 0];
    const nextCounts: readonly [number, number] =
      object.controller === 0 ? [prev[0] + 1, prev[1]] : [prev[0], prev[1] + 1];
    const prevOids = withCounters.state.turn.creaturesEnteredThisTurnOids ?? [[], []];
    const nextOids: readonly [readonly ObjectId[], readonly ObjectId[]] =
      object.controller === 0 ? [[...prevOids[0], oid], prevOids[1]] : [prevOids[0], [...prevOids[1], oid]];
    const enteredColors = characteristicsOf(withCounters.state, oid)?.colors ?? [];
    const prevColors = withCounters.state.turn.creatureColorsEnteredThisTurn ?? [[], []];
    const nextColors: readonly [readonly Color[], readonly Color[]] =
      object.controller === 0
        ? [[...new Set([...prevColors[0], ...enteredColors])], prevColors[1]]
        : [prevColors[0], [...new Set([...prevColors[1], ...enteredColors])]];
    withCounters = withState(withCounters, {
      ...withCounters.state,
      turn: {
        ...withCounters.state.turn,
        creaturesEnteredThisTurn: nextCounts,
        creaturesEnteredThisTurnOids: nextOids,
        creatureColorsEnteredThisTurn: nextColors,
      },
    });
  }
  if (attached.state.turn.number > 0) {
    const chars = characteristicsOf(withCounters.state, oid);
    const prevEntered = withCounters.state.turn.permanentsEnteredThisTurn ?? [];
    const nextEntered = [
      ...prevEntered.filter((entry) => entry.oid !== oid),
      { oid, incarnation: object.incarnation ?? 0 },
    ];
    const prevLands = withCounters.state.turn.landsEnteredThisTurn ?? [0, 0];
    const nextLands: readonly [number, number] = chars?.cardTypes.includes('land')
      ? object.controller === 0
        ? [prevLands[0] + 1, prevLands[1]]
        : [prevLands[0], prevLands[1] + 1]
      : prevLands;
    const prevArtifacts = withCounters.state.turn.artifactsEnteredThisTurn ?? [0, 0];
    const nextArtifacts: readonly [number, number] = chars?.cardTypes.includes('artifact')
      ? object.controller === 0
        ? [prevArtifacts[0] + 1, prevArtifacts[1]]
        : [prevArtifacts[0], prevArtifacts[1] + 1]
      : prevArtifacts;
    withCounters = withState(withCounters, {
      ...withCounters.state,
      turn: {
        ...withCounters.state.turn,
        permanentsEnteredThisTurn: nextEntered,
        ...(nextLands !== prevLands ? { landsEnteredThisTurn: nextLands } : {}),
        ...(nextArtifacts !== prevArtifacts ? { artifactsEnteredThisTurn: nextArtifacts } : {}),
      },
    });
  }
  let entered = emit(withCounters, {
    type: 'permanentEntered',
    oid,
    controller: object.controller,
  });
  if (isSplitRoom(object.card) && object.unlockedDoors !== undefined) {
    if (object.unlockedDoors[0]) {
      entered = emit(entered, { type: 'doorUnlocked', oid, door: 0, controller: object.controller });
    }
    if (object.unlockedDoors[1]) {
      entered = emit(entered, { type: 'doorUnlocked', oid, door: 1, controller: object.controller });
    }
  }
  if (arrival.tapped) entered = emit(entered, { type: 'permanentTapped', oid });
  if (hasCounters(arrival.counters)) {
    const loyalty = counterCount(arrival.counters, 'loyalty');
    const defense = counterCount(arrival.counters, 'defense');
    entered = emit(entered, {
      type: 'countersChanged',
      oid,
      plusOnePlusOne: arrival.counters.plusOnePlusOne,
      minusOneMinusOne: arrival.counters.minusOneMinusOne,
      ...(loyalty === 0 ? {} : { loyalty }),
      ...(defense === 0 ? {} : { defense }),
    });
    for (const kind of COUNTER_KINDS) {
      const count = counterCount(arrival.counters, kind);
      if (count > 0) {
        entered = emit(entered, {
          type: 'countersPlaced',
          oid,
          counter: kind,
          count,
          by: object.controller,
        });
      }
    }
  }
  return entered;
}

/**
 * Moves an object between zones as a new object (CR 400.7): battlefield status
 * — tapped, damage, summoning sickness, counters — resets on every zone change.
 *
 * A token is moved like a card. It stops existing a moment later, in
 * `checkStateBasedActions`, and the gap between the two is where a death
 * trigger is derived.
 *
 * `entry` is what the *caller* decides about an arrival, as opposed to what the
 * card prints, and it is one record rather than two positional flags because
 * both of its fields are optional and a reader at a call site cannot tell
 * `moveObject(t, oid, 'battlefield', 1)` from `moveObject(t, oid,
 * 'battlefield', true)` without opening this file.
 *
 * `entry.tapped` is "put it onto the battlefield tapped". `entry.controller`
 * names the seat a permanent enters *under*, and it is a parameter rather than
 * a continuous effect because CR 110.2a makes control a property of the entry:
 * the permanent comes onto the battlefield already controlled by that player,
 * and there is no window in which it was controlled by someone else. It never
 * touches `owner` — CR 108.4 and CR 110.2 are two properties, the card still
 * belongs to whoever started the game with it, and a reanimated creature goes
 * back to its owner's graveyard when it dies.
 *
 * Both are ignored for every destination but the battlefield, because tapped is
 * a battlefield status and no other zone has a controller to name. Left absent,
 * the arrival is untapped under the controller the object already had, which
 * for a card sitting in a zone is its owner; that is what the dozens of callers
 * with no opinion want. See `arrivalOf` for why tapped is a parameter and not a
 * printed entry clause.
 */
export interface ArrivalEntry {
  readonly tapped?: boolean;
  readonly controller?: PlayerId;
  readonly modalLandFace?: LandCard;
  /** X announced for the permanent spell that is becoming this permanent. */
  readonly chosenX?: number;
  /** A non-spell Aura's CR 303.4f host, chosen before it changes zones. */
  readonly auraHost?: ObjectId;
  /** A player-enchanting Aura's (Curse's) target player, chosen before it enters. */
  readonly auraHostPlayer?: PlayerId;
  /** True when finishResolvedSpell moves a resolved instant/sorcery to its owner's graveyard. */
  readonly resolvedSpell?: true;
  /** CR 712.14: return a transforming double-faced card to the battlefield transformed. */
  readonly transformed?: true;
  /** CR 708.2: enter the battlefield face down as a 2/2 creature. */
  readonly faceDown?: true;
  /** CR 702.168: enter face down with ward {2} (Disguise). */
  readonly faceDownWard?: true;
  /** CR 614.1c: additional counters placed as the permanent enters (e.g. Necromantic Summons Spell mastery). */
  readonly extraCounters?: { readonly counter: EntryCounterKind; readonly count: number };
  /** True when moving to graveyard as part of activating a cycling ability (Abandoned Sarcophagus). */
  readonly fromCycling?: true;
  /** Optional as-entry card type override for `chooseCardType`. */
  readonly chosenCardType?: Card['kind'];
}

export function moveObject(
  trace: Trace,
  oid: ObjectId,
  requestedDestination: ZoneId,
  entry: ArrivalEntry = {},
): Trace {
  return moveObjectWithEntryChoices(trace, oid, requestedDestination, entry, {
    ...(entry.auraHost === undefined ? {} : { auraHost: entry.auraHost }),
    ...(entry.auraHostPlayer === undefined ? {} : { auraHostPlayer: entry.auraHostPlayer }),
    ...(entry.modalLandFace === undefined ? {} : { modalLandFace: entry.modalLandFace }),
  });
}

/**
 * CR 702.88a (Rebound) and CR 715.3d (Adventure): move a resolving instant or
 * sorcery from the stack to its final destination.
 */
export function finishResolvedSpell(trace: Trace, oid: ObjectId): Trace {
  const spell = tryObject(trace.state, oid);
  if (spell?.zone !== 'stack') return trace;
  const active = spell.faceCard ?? spell.card;
  if (spell.buybackPaid === true) {
    return moveObject(trace, oid, 'hand');
  }
  if (
    spell.castFromHand === true &&
    (active.kind === 'instant' || active.kind === 'sorcery') &&
    (active.rebound === true ||
      spell.reboundGranted === true ||
      staticPlayerRuleApplies(trace.state, spell.controller, 'instantAndSorcerySpellsHaveRebound'))
  ) {
    const moved = moveObject(trace, oid, 'exile');
    const exiled = getObject(moved.state, oid);
    if (exiled.zone !== 'exile') return moved;
    const delayed: DelayedRebound = {
      id: moved.state.nextId,
      oid,
      incarnation: exiled.incarnation ?? 0,
      controller: spell.controller,
      sourceCard: active,
    };
    return withState(moved, {
      ...moved.state,
      nextId: moved.state.nextId + 1,
      delayedRebounds: [...(moved.state.delayedRebounds ?? []), delayed],
    });
  }
  if (!spell.token && (active.kind === 'instant' || active.kind === 'sorcery') && active.cipher === true) {
    const creatures = creaturesControlledBy(trace.state, spell.controller);
    if (creatures.length > 0) {
      const host = creatures[0]!;
      const moved = moveObject(trace, oid, 'exile');
      const exiled = getObject(moved.state, oid);
      if (exiled.zone !== 'exile') return moved;
      const link: EncodedCipherLink = {
        id: moved.state.nextId,
        exiledOid: oid,
        exiledIncarnation: exiled.incarnation ?? 0,
        hostOid: host.oid,
        hostIncarnation: host.incarnation ?? 0,
        sourceCard: active,
      };
      return withState(moved, {
        ...moved.state,
        nextId: moved.state.nextId + 1,
        encodedCiphers: [...(moved.state.encodedCiphers ?? []), link],
      });
    }
  }
  const adventure = adventureFaceOf(spell.card);
  if (adventure === null || spell.faceCard === undefined || spell.faceCard.name !== adventure.name) {
    return moveObject(trace, oid, 'graveyard', { resolvedSpell: true });
  }
  if ('adventure' in spell.card && spell.card.adventure?.adventureVariant === 'omen') {
    return shuffleLibrary(putOnLibrary(trace, oid, 'top'), spell.owner);
  }
  const moved = moveObject(trace, oid, 'exile');
  const exiled = getObject(moved.state, oid);
  return exiled.zone === 'exile'
    ? withState(moved, putObject(moved.state, { ...exiled, adventureCaster: spell.controller }))
    : moved;
}

/** A departure cohort completes before any of its CR 610.3 returns. */
export function departTogether(trace: Trace, depart: (trace: Trace) => Trace): Trace {
  const from = trace.events.length;
  const outer = trace.departureReturns !== undefined;
  const departed = depart(outer ? trace : { ...trace, departureReturns: [] });
  const to = departed.events.length;
  const recorded =
    to - from < 2
      ? departed
      : {
          ...departed,
          departureCohorts: [...(departed.departureCohorts ?? []), [from, to] as const],
        };
  if (outer) return recorded;
  const { departureReturns, ...completed } = recorded;
  return returnExiledOnDeparture(completed, departureReturns ?? []);
}

function returnExiledOnDeparture(
  trace: Trace,
  references: NonNullable<GameObject['returnFromExileOnDeparture']>,
): Trace {
  const afterHand = references.reduce((current, { oid, incarnation, destination }) => {
    if (destination !== 'hand') return current;
    const card = tryObject(current.state, oid);
    return card?.zone === 'exile' && card.incarnation === incarnation && !card.token
      ? moveObject(current, oid, 'hand')
      : current;
  }, trace);
  const returns = references.flatMap(({ oid, incarnation, destination }) => {
    if (destination === 'hand') return [];
    const card = tryObject(afterHand.state, oid);
    return card?.zone === 'exile' && card.incarnation === incarnation && !card.token
      ? [{ oid, entry: { controller: card.owner } }]
      : [];
  });
  return returns.length === 0 ? afterHand : moveObjectsToBattlefieldSimultaneously(afterHand, returns);
}

function deathRecurrencesOf(
  abilities: readonly KeywordAbility[],
  counters: Counters,
): readonly DeathRecurrence[] {
  return abilities.flatMap((ability) =>
    ability.kind === 'persist' || ability.kind === 'undying'
      ? [
          {
            keyword: ability.kind,
            hadCounter:
              counterCount(counters, ability.kind === 'persist' ? 'minusOneMinusOne' : 'plusOnePlusOne') > 0,
          },
        ]
      : [],
  );
}

export function returnToBattlefieldWithCounter(
  trace: Trace,
  oid: ObjectId,
  counter: EntryCounterKind,
): Trace {
  const object = getObject(trace.state, oid);
  return moveObjectWithEntryChoices(
    trace,
    oid,
    'battlefield',
    { controller: object.owner },
    { optionalCounter: { counter, count: 1 } },
  );
}

function moveObjectWithEntryChoices(
  trace: Trace,
  oid: ObjectId,
  requested: ZoneId,
  entry: ArrivalEntry,
  resolved: ResolvedEntryChoices,
): Trace {
  const object = getObject(trace.state, oid);
  const split = isSpellCard(object.card) ? object.card.splitSpell : undefined;
  const uginNexusReplacement =
    object.zone === 'battlefield' &&
    requested === 'graveyard' &&
    abilitiesOf(trace.state, oid).some(
      (ability) =>
        ability.kind === 'staticPlayerRule' && ability.rule === 'exileSelfAndTakeExtraTurnInsteadOfGraveyard',
    );
  const lichExileReplacement =
    object.zone === 'battlefield' &&
    requested !== 'exile' &&
    object.exileInsteadOfLeavingBattlefield === true;
  const containmentPriestReplacement =
    requested === 'battlefield' &&
    !object.token &&
    object.zone !== 'stack' &&
    printedCardTypes(object.card).includes('creature') &&
    exileNonCastNontokenCreaturesApplies(trace.state);
  const abandonedSarcophagusReplacement =
    requested === 'graveyard' &&
    !object.token &&
    entry.fromCycling !== true &&
    cardHasCyclingAbility(object.card) &&
    staticPlayerRuleApplies(trace.state, object.owner, 'exileNonCycledCyclingCardsGoingToGraveyard');
  // CR 122.1h: if a permanent with a finality counter on it would be put into a graveyard from the battlefield, exile it instead.
  const finalityExileReplacement =
    object.zone === 'battlefield' &&
    requested === 'graveyard' &&
    counterCount(object.counters, 'finality') > 0;
  const dealtDamageExileReplacement =
    object.zone === 'battlefield' &&
    requested === 'graveyard' &&
    trace.state.turn.exileIfDiesThisTurn?.includes(oid) === true;
  // CR 702.127: the Aftermath half is exiled on leaving the stack, even when countered.
  const requestedDestination =
    uginNexusReplacement ||
    lichExileReplacement ||
    containmentPriestReplacement ||
    abandonedSarcophagusReplacement ||
    finalityExileReplacement ||
    dealtDamageExileReplacement ||
    (object.zone === 'stack' &&
      requested !== 'stack' &&
      ((split?.aftermath === true && object.faceCard?.name === split.faces[1].name) ||
        object.flashbackCast === true ||
        (object.exileIfWouldGoToGraveyard === true && requested === 'graveyard')))
      ? 'exile'
      : requested;
  if (uginNexusReplacement) {
    const nexusController = controllerOf(trace.state, oid);
    const prior = trace.state.extraTurnSequence;
    trace = withState(trace, {
      ...trace.state,
      extraTurnSequence: {
        queue: [nexusController, ...(prior?.queue ?? [])],
        resume: prior?.resume ?? opponentOf(trace.state.turn.active),
      },
    });
  }
  if (object.zone === requestedDestination) return trace;
  const nextController =
    requestedDestination === 'battlefield' ? (entry.controller ?? object.controller) : object.owner;
  if (requestedDestination === 'battlefield') {
    const item: PendingBattlefieldEntry = {
      oid,
      controller: nextController,
      tapped: entry.tapped ?? false,
      chosenX: entry.chosenX ?? 0,
      ...resolved,
    };
    const choice = entryChoiceFor(trace.state, oid, nextController, resolved);
    if (choice?.kind === 'auraUnavailable') return trace;
    if (choice?.kind === 'aura' && trace.state.pendingBattlefieldEntryBatch === undefined) {
      return startBattlefieldEntryBatch(trace, [item], commitBattlefieldEntry);
    }
    if (choice !== null) return awaitEntryChoice(trace, item, choice);
  }
  return commitMoveObject(trace, oid, requestedDestination, entry, resolved);
}

export class CommanderZoneChoice {
  constructor(readonly oid: ObjectId) {}
}

function commitMoveObject(
  trace: Trace,
  oid: ObjectId,
  requestedDestination: ZoneId,
  entry: ArrivalEntry,
  resolved: ResolvedEntryChoices,
  batch?: PendingBattlefieldEntryBatch,
): Trace {
  if (requestedDestination === 'battlefield' && resolved.paidEntryLands === false) {
    return commitMoveObject(trace, oid, 'graveyard', entry, {}, batch);
  }
  const {
    modalLandFace,
    copiedCard,
    counterPermanent,
    characteristicsMode,
    chosenPlayer,
    chosenCardName,
    chosenCreatureType,
    chosenBasicLandType,
    chosenColors,
    optionalCounter,
    tributePaid,
    tributeCounters,
    paidEntryLife,
    revealedEntryCard,
    devouredCount,
    devouredSubtypes,
  } = resolved;
  const object = getObject(trace.state, oid);
  if (object.zone === requestedDestination) return trace;
  const nextController =
    requestedDestination === 'battlefield' ? (entry.controller ?? object.controller) : object.owner;
  const face = modalLandFace ?? copiableCardOf(object);
  const currentEntryReplacement = printedEntryReplacement(copiedCard ?? face);
  const enteringCard =
    characteristicsMode === undefined
      ? copiedCard
      : cardWithEntryCharacteristics(copiedCard ?? face, characteristicsMode);
  const replacementState = batch === undefined ? trace.state : entryBatchEvaluationState(trace.state, batch);
  const entryCard = enteringCard ?? face;
  if (requestedDestination === 'battlefield' && isAuraCard(entryCard)) {
    if (entryCard.aura.enchant === 'player' || entryCard.aura.enchant === 'opponent') {
      if (resolved.auraHostPlayer === undefined) return trace;
    } else {
      if (resolved.auraHost === null) return trace;
      if (resolved.auraHost === undefined) {
        throw new Error(`commitMoveObject: Aura ${oid} has no resolved entry host`);
      }
      if (!isLegalAuraEntryHost(replacementState, entryCard, resolved.auraHost, nextController)) return trace;
    }
  }
  const proposed = {
    kind: 'zoneChange' as const,
    oid,
    owner: object.owner,
    from: object.zone,
    destination: requestedDestination,
  };
  const replacement = applyReplacements(
    replacementState,
    proposed,
    earliestTimestamp,
    zoneChangeReplacementsFor(replacementState, proposed),
  );
  let prepared = withState(trace, {
    ...trace.state,
    replacements:
      batch === undefined
        ? replacement.replacements
        : mergeEntryBatchReplacements(trace.state, replacement.replacements, batch),
  });
  for (const id of replacement.appliedIds) {
    prepared = emit(prepared, { type: 'replacementApplied', id, event: 'zoneChange' });
  }
  const replacedEvent = replacement.event;
  if (replacedEvent === null || replacedEvent.kind !== 'zoneChange') return prepared;
  let to = replacedEvent.destination;
  if (
    to === 'graveyard' &&
    object.card.kind === 'creature' &&
    object.card.replaceGraveyardFromAnywhereWithRevealAndShuffle === true
  ) {
    // CR 614.6: Blightsteel Colossus replacement — reveal and shuffle into owner's library instead.
    const revealed = emit(prepared, {
      type: 'libraryCardsRevealed',
      player: object.owner,
      oids: [oid],
    });
    const movedToLib = putOnLibrary(revealed, oid, 'top');
    return shuffleLibrary(movedToLib, object.owner);
  }
  if (to === 'graveyard' && trace.state.exileToGraveyardThisTurn?.includes(object.owner) === true) {
    to = 'exile';
  }
  if (
    object.zone === 'battlefield' &&
    to !== 'exile' &&
    ((trace.state.exileIfLeavesBattlefield ?? []).some(
      (entry) => entry.oid === oid && entry.incarnation === (object.incarnation ?? 0),
    ) ||
      object.exileOnLeaveOrEndStep !== undefined)
  ) {
    to = 'exile';
  }
  const shuffleIntoLibrary = replacement.appliedIds.some((id) =>
    id.endsWith(':graveyard-shuffle-into-library'),
  );
  const exileInsteadOfDyingCounters =
    object.zone === 'battlefield' &&
    to === 'exile' &&
    replacement.appliedIds.some((id) => id.endsWith(':exile-instead-of-dying'))
      ? abilitiesOf(trace.state, oid).find(
          (ability) =>
            ability.kind === 'static' &&
            ability.scope === 'self' &&
            ability.modification.kind === 'exileInsteadOfDying' &&
            ability.modification.withCounters !== undefined,
        )
      : undefined;
  const exileWithCounters =
    exileInsteadOfDyingCounters?.kind === 'static' &&
    exileInsteadOfDyingCounters.modification.kind === 'exileInsteadOfDying'
      ? exileInsteadOfDyingCounters.modification.withCounters
      : undefined;
  if (object.zone === to) {
    if (!shuffleIntoLibrary) return prepared;
    const revealed = emit(prepared, { type: 'handRevealed', player: object.owner, oids: [oid] });
    return shuffleLibrary(revealed, object.owner);
  }
  const isCommander = trace.state.commander?.cards.includes(oid) === true;
  if (isCommander && (to === 'hand' || to === 'library')) {
    const [answer, ...rest] = trace.commanderRedirectAnswers ?? [];
    if (answer === undefined) throw new CommanderZoneChoice(oid);
    prepared = { ...prepared, commanderRedirectAnswers: rest };
    if (answer) to = 'command';
  }
  const from = object.zone;
  if (
    to === 'battlefield' &&
    (from === 'graveyard' || from === 'library') &&
    object.card.kind === 'creature' &&
    staticPlayerRuleApplies(prepared.state, object.owner, 'creatureCardsCantEnterFromGraveyardsOrLibraries')
  ) {
    return prepared;
  }
  // CR 614.1c (Containment Priest): if a nontoken creature would enter and it wasn't cast, exile it instead.
  if (
    to === 'battlefield' &&
    from !== 'stack' &&
    !object.token &&
    printedCardTypes(object.card).includes('creature') &&
    prepared.state.battlefield.some((candidate) =>
      abilitiesOf(prepared.state, candidate).some(
        (ab) => ab.kind === 'static' && ab.modification.kind === 'exileNoncastNontokenCreatures',
      ),
    )
  ) {
    to = 'exile';
  }
  const attachmentSources =
    from === 'battlefield'
      ? trace.state.battlefield.filter(
          (source) => lookupObject(trace.state.objects, source)?.attachedTo === oid,
        )
      : [];
  const attachedSources = attachmentSources.length === 0 ? undefined : attachmentSources;
  const lastKnownController = attachedSources === undefined ? undefined : controllerOf(trace.state, oid);
  const departing = from === 'battlefield' ? characteristicsOf(trace.state, oid) : undefined;
  const departingCreature = departing?.cardTypes.includes('creature') === true ? departing : undefined;
  const departingCreaturePower = departingCreature?.power;
  const departingCreatureToughness = departingCreature?.toughness;
  const departingBattlefieldIncarnation =
    departingCreaturePower === undefined ? undefined : (object.incarnation ?? 0);
  if (from === 'battlefield') prepared = unattachFromHost(prepared, oid);
  const departingCharacteristics =
    departing === undefined
      ? undefined
      : {
          cardTypes: [...departing.cardTypes],
          colors: [...departing.colors],
          subtypes: [...departing.subtypes],
          keywords: [...departing.keywords],
          ...(departing.keywordAbilities.some(({ kind }) => kind === 'infect')
            ? { infect: true as const }
            : {}),
          ...(departing.keywordAbilities.some(({ kind }) => kind === 'wither')
            ? { wither: true as const }
            : {}),
          // CR 603.10a: a "when this dies" ability counts the counters the creature carried as it died.
          ...(Object.values(object.counters).some((count) => count > 0)
            ? { counters: { ...object.counters } }
            : {}),
          ...(departingCreatureToughness === undefined ? {} : { toughness: departingCreatureToughness }),
        };
  const departingAbilities = departing === undefined ? undefined : [...departing.abilities];
  const departingRecurrence =
    departing === undefined ? [] : deathRecurrencesOf(departing.keywordAbilities, object.counters);
  const departingHaunt =
    (departing !== undefined &&
      to === 'graveyard' &&
      departing.keywordAbilities.some((ability) => ability.kind === 'haunt')) ||
    (from === 'stack' &&
      to === 'graveyard' &&
      entry.resolvedSpell === true &&
      (object.faceCard ?? object.card).keywordAbilities?.some((ability) => ability.kind === 'haunt') ===
        true);
  const departingSoulshift =
    departing !== undefined && to === 'graveyard'
      ? departing.keywordAbilities
          .filter(
            (ability): ability is Extract<typeof ability, { kind: 'soulshift' }> =>
              ability.kind === 'soulshift',
          )
          .map((ability) => ability.count)
      : [];
  const departingAfterlife =
    departing !== undefined && to === 'graveyard'
      ? departing.keywordAbilities
          .filter(
            (ability): ability is Extract<typeof ability, { kind: 'afterlife' }> =>
              ability.kind === 'afterlife',
          )
          .map((ability) => ability.count)
      : [];
  const entering = to === 'battlefield';
  if (entering && counterPermanent !== undefined) {
    const recipient = getObject(prepared.state, counterPermanent);
    const replacement = currentEntryReplacement;
    if (recipient.zone === 'battlefield' && replacement?.kind === 'putCounterOnControlledPermanent') {
      prepared = withState(
        prepared,
        putObject(prepared.state, {
          ...recipient,
          counters: addCounters(recipient.counters, replacement.counter, replacement.count),
        }),
      );
    }
  }
  // The controller is settled before the replacement pass rather than after it,
  // because a CR 614 "enters tapped" or "enters with a counter" replacement is
  // read against the seat the permanent is entering under. Applying those as
  // the old controller and then handing the finished permanent to a new one
  // would be two different answers to `arrivalOf`'s question.
  const arrivalState =
    batch === undefined ? prepared.state : entryBatchEvaluationState(prepared.state, batch);
  const enterTransformedForNight =
    entering &&
    hasTransformBackFace(object.card) &&
    arrivalState.dayNight === 'night' &&
    (object.card.keywordAbilities ?? []).some((kw) => kw.kind === 'daybound');
  const transformedFace =
    entering && (entry.transformed === true || enterTransformedForNight) && hasTransformBackFace(object.card)
      ? (transformedPermanentFaceOf(object.card) ?? undefined)
      : undefined;
  const evaluatedArrival: Arrival = entering
    ? arrivalOf(
        arrivalState,
        oid,
        nextController,
        entry.tapped ?? false,
        transformedFace ?? enteringCard ?? modalLandFace,
        entry.chosenX ?? 0,
        optionalCounter ?? undefined,
        paidEntryLife,
        tributeCounters,
        revealedEntryCard,
        entry.extraCounters,
      )
    : { state: arrivalState, tapped: false, counters: NO_COUNTERS, appliedIds: [] };
  const arrival: Arrival =
    batch === undefined
      ? evaluatedArrival
      : {
          ...evaluatedArrival,
          state: {
            ...prepared.state,
            replacements: mergeEntryBatchReplacements(
              prepared.state,
              evaluatedArrival.state.replacements,
              batch,
            ),
          },
        };

  // CR 400.7: the object is new in the zone it arrives in, so every piece of
  // battlefield status resets. An attachment is one of them, which is what "an
  // Equipment that leaves the battlefield takes its attachment with it" means
  // here; the continuous effect it registered is dropped a few lines below by
  // `effectsRegisteredBy`, which every printed ability's record goes through.
  const reset = { ...object };
  const preserveFace = (from === 'exile' && to === 'stack') || (from === 'stack' && to === 'battlefield');
  const activeFace =
    transformedFace !== undefined
      ? transformedFace
      : entering && modalLandFace !== undefined
        ? modalLandFace
        : preserveFace
          ? object.faceCard
          : undefined;
  if (!(from === 'stack' && to === 'battlefield')) delete reset.bestowed;
  if (!(from === 'stack' && to === 'battlefield')) delete reset.suspendHasteFor;
  if (!(from === 'stack' && to === 'battlefield')) delete reset.evoked;
  if (!(from === 'stack' && to === 'battlefield')) delete reset.dashed;
  delete reset.echoPending;
  delete reset.timeCounters;
  delete reset.gainedBloodthirst;
  delete reset.entersWithExtraPlusOnePlusOne;
  delete reset.cantBeCountered;
  delete reset.faceCard;
  delete reset.attachedToPlayer;
  delete reset.adventureCaster;
  delete reset.flashbackCast;
  delete reset.buybackPaid;
  if (!(from === 'stack' && to === 'battlefield')) delete reset.escaped;
  delete reset.exileIfWouldGoToGraveyard;
  delete reset.flashbackGrant;
  delete reset.castFromHand;
  delete reset.castFromGraveyard;
  delete reset.foretold;
  if (!(from === 'stack' && to === 'battlefield')) {
    delete reset.wasForetold;
    delete reset.castFromExile;
  }
  delete reset.devouredCount;
  delete reset.devouredSubtypes;
  delete reset.lastExploited;
  delete reset.noManaSpentToCast;
  if (to !== 'stack') delete reset.spellManaSpent;
  delete reset.enteredTapped;
  delete reset.lastKnownCounters;
  delete reset.monstrous;
  if (to !== 'stack' && to !== 'battlefield') {
    delete reset.faceDown;
    delete reset.faceDownWard;
  }
  if (to !== 'battlefield') delete reset.exileInsteadOfLeavingBattlefield;
  if (to !== 'stack') delete reset.hastedBySpentMana;
  const departingMutatedComponents =
    from === 'battlefield' && to !== 'battlefield' ? object.mutatedComponentOids : undefined;
  if (to !== 'battlefield' && object.mutatedBaseCard !== undefined) {
    reset.card = object.mutatedBaseCard;
  }
  delete reset.mutatedCards;
  delete reset.mutatedComponentOids;
  delete reset.mutatedBaseCard;
  delete reset.exileCastPermission;
  delete reset.exilePlayPermission;
  delete reset.exileOnLeaveOrEndStep;
  delete reset.faceDownInExile;
  delete reset.graveyardCastPermission;
  const currentCopiableCard = from === 'battlefield' ? copiableValuesOf(trace.state, oid) : undefined;
  const departingCopiableCard = currentCopiableCard === object.card ? undefined : currentCopiableCard;
  delete reset.copiableCard;
  const departingKicked = from === 'battlefield' ? object.kicked : undefined;
  delete reset.kicked;
  delete reset.kickerBranch;
  delete reset.lastKnownKicked;
  delete reset.manaColorsSpent;
  delete reset.chosenPlayer;
  delete reset.chosenCardName;
  delete reset.castFromHand;
  delete reset.chosenCreatureType;
  delete reset.chosenCardType;
  if (!(to === 'stack' || (from === 'stack' && to === 'battlefield'))) {
    delete reset.convokedByOids;
    delete reset.delvedInstantSorceryCount;
    delete reset.sacrificeAtNextCleanup;
  }
  const departingChosenPermanentOid = from === 'battlefield' ? object.chosenPermanentOid : undefined;
  const departingChosenPermanentIncarnation =
    from === 'battlefield' ? object.chosenPermanentIncarnation : undefined;
  delete reset.chosenPermanentOid;
  delete reset.chosenPermanentIncarnation;
  delete reset.lastKnownChosenPermanentOid;
  delete reset.lastKnownChosenPermanentIncarnation;
  delete reset.chosenBasicLandType;
  delete reset.cantRegenerateThisTurn;
  delete reset.chosenColors;
  delete reset.enteredChosenX;
  delete reset.lastKnownCopiableCard;
  delete reset.lastKnownRecurrence;
  delete reset.lastKnownHaunt;
  delete reset.lastKnownSoulshift;
  delete reset.lastKnownAfterlife;
  delete reset.haunting;
  const departingLinkedExile = from === 'battlefield' ? object.linkedExile : undefined;
  delete reset.linkedExile;
  const departingLinkedReanimated = from === 'battlefield' ? object.linkedReanimated : undefined;
  delete reset.linkedReanimated;
  const returnOnDeparture = from === 'battlefield' ? object.returnFromExileOnDeparture : undefined;
  delete reset.returnFromExileOnDeparture;
  // A linked relation names the object this card became when the search moved
  // it to exile. Any later zone change creates a new object under CR 400.7,
  // even when this engine deliberately keeps the physical card's oid stable.
  delete reset.linkedExileId;
  delete reset.loyaltyActivatedTurn;
  delete reset.loyaltyActivationsThisTurn;
  delete reset.activationLimitedTurns;
  delete reset.battlefieldTimestamp;
  delete reset.protector;
  delete reset.siegeDefeatPending;
  delete reset.renowned;
  delete reset.tributePaid;
  delete reset.enteredTurn;
  delete reset.chosenTriggerModes;
  // A held permanent that changed zones is a new object and owes nothing
  // (CR 400.7). Bouncing your own creature out from under a Sleep is a real
  // line, and the debt following it back would be the kernel remembering a
  // permanent that no longer exists.
  delete reset.skipsNextUntap;
  // CR 702.95e: a creature that leaves the battlefield is no longer paired,
  // and the object that returns is a new one with no partner (CR 400.7).
  delete reset.pair;
  delete reset.skipsUntapOf;
  delete reset.controlledSourceUntapHolds;
  delete reset.unlockedDoors;
  delete reset.suspected;
  delete reset.goadedUntilNextTurnBy;
  const departingPlusOnePlusOneCounters =
    from === 'battlefield' ? counterCount(object.counters, 'plusOnePlusOne') : undefined;
  const departingChargeCounters =
    from === 'battlefield' ? counterCount(object.counters, 'charge') : undefined;
  if (entering) {
    delete reset.lastKnownSourceCharacteristics;
    delete reset.lastKnownAbilities;
    delete reset.lastKnownController;
    delete reset.lastKnownLinkedExile;
    delete reset.lastKnownLinkedReanimated;
    delete reset.lastKnownPlusOnePlusOneCounters;
    delete reset.lastKnownChargeCounters;
  }
  const battlefieldTimestamp = entering ? arrival.state.nextId : undefined;
  const enteringRoom = entering && isSplitRoom(object.card);
  const castRoomDoor: 0 | 1 | undefined =
    enteringRoom && from === 'stack' && object.faceCard !== undefined
      ? object.faceCard.name === object.card.splitRoom.faces[0].name
        ? 0
        : object.faceCard.name === object.card.splitRoom.faces[1].name
          ? 1
          : undefined
      : undefined;
  const initialUnlockedDoors: readonly [boolean, boolean] | undefined = enteringRoom
    ? castRoomDoor === 0
      ? [true, false]
      : castRoomDoor === 1
        ? [false, true]
        : [false, false]
    : undefined;
  let moved: GameObject = detached({
    ...reset,
    zone: to,
    incarnation: (object.incarnation ?? 0) + 1,
    controller: nextController,
    tapped:
      arrival.tapped ||
      (entering &&
        (arrival.state.turn.permanentsEnterTappedThisTurn === true ||
          (printedCardTypes(enteringCard ?? activeFace ?? object.card).includes('creature') &&
            staticPlayerRuleApplies(arrival.state, nextController, 'creaturesOpponentsControlEnterTapped')) ||
          (printedCardTypes(enteringCard ?? activeFace ?? object.card).some(
            (type) => type === 'artifact' || type === 'creature' || type === 'land',
          ) &&
            staticPlayerRuleApplies(
              arrival.state,
              nextController,
              'artifactsCreaturesAndLandsOpponentsControlEnterTapped',
            )))),
    damage: 0,
    deathtouched: false,
    counters: arrival.counters,
    summoningSick: entering,
    ...(entering && entry.faceDown === true ? { faceDown: true as const } : {}),
    ...(entering && entry.faceDownWard === true ? { faceDownWard: true as const } : {}),
    ...(activeFace === undefined || enteringRoom ? {} : { faceCard: activeFace }),
    ...(initialUnlockedDoors === undefined ? {} : { unlockedDoors: initialUnlockedDoors }),
    ...(entering && enteringCard !== null && enteringCard !== undefined
      ? { copiableCard: enteringCard }
      : {}),
    ...(from === 'stack' && entering && object.kicked !== undefined ? { kicked: object.kicked } : {}),
    ...(from === 'stack' && entering && object.kickerBranch !== undefined
      ? { kickerBranch: object.kickerBranch }
      : {}),
    ...(from === 'stack' && entering && object.castFromHand === true ? { castFromHand: true as const } : {}),
    ...(from === 'stack' && entering && object.wasForetold === true ? { wasForetold: true as const } : {}),
    ...(from === 'stack' && entering && object.castFromExile === true
      ? { castFromExile: true as const }
      : {}),
    ...(entering && devouredCount !== undefined ? { devouredCount } : {}),
    ...(entering && devouredSubtypes !== undefined ? { devouredSubtypes } : {}),
    ...(from === 'stack' && entering && object.manaColorsSpent !== undefined
      ? { manaColorsSpent: [...object.manaColorsSpent] }
      : {}),
    ...(entering && entry.chosenX !== undefined && 'manaCost' in object.card && object.card.manaCost.hasX
      ? { enteredChosenX: entry.chosenX }
      : {}),
    ...(entering && chosenPlayer !== undefined ? { chosenPlayer } : {}),
    ...(entering && chosenCardName !== undefined ? { chosenCardName } : {}),
    ...(entering && chosenCreatureType !== undefined ? { chosenCreatureType } : {}),
    ...(entering && chosenBasicLandType !== undefined ? { chosenBasicLandType } : {}),
    ...(entering && chosenColors !== undefined ? { chosenColors: [...chosenColors] } : {}),
    ...(entering && tributePaid !== undefined ? { tributePaid } : {}),
    ...(entering ? { enteredTurn: arrival.state.turn.number } : {}),
    ...(entering && arrival.tapped ? { enteredTapped: true as const } : {}),
    ...(from === 'battlefield' && Object.values(object.counters).some((v) => (v ?? 0) > 0)
      ? { lastKnownCounters: { ...object.counters } }
      : {}),
    ...(entering &&
    (enteringCard ?? activeFace ?? object.card).keywordAbilities?.some(({ kind }) => kind === 'echo') === true
      ? { echoPending: true as const }
      : {}),
    ...(battlefieldTimestamp === undefined ? {} : { battlefieldTimestamp }),
    ...(departingCharacteristics === undefined
      ? {}
      : { lastKnownSourceCharacteristics: departingCharacteristics }),
    ...(departingAbilities === undefined ? {} : { lastKnownAbilities: departingAbilities }),
    ...(departingPlusOnePlusOneCounters === undefined
      ? {}
      : { lastKnownPlusOnePlusOneCounters: departingPlusOnePlusOneCounters }),
    ...(departingChargeCounters === undefined ? {} : { lastKnownChargeCounters: departingChargeCounters }),
    ...(departingRecurrence.length === 0 ? {} : { lastKnownRecurrence: departingRecurrence }),
    ...(departingHaunt ? { lastKnownHaunt: true as const } : {}),
    ...(departingSoulshift.length > 0 ? { lastKnownSoulshift: departingSoulshift } : {}),
    ...(departingAfterlife.length > 0 ? { lastKnownAfterlife: departingAfterlife } : {}),
    ...(departing !== undefined
      ? { lastKnownController: departing.controller }
      : departingHaunt
        ? { lastKnownController: object.controller }
        : {}),
    ...(departingLinkedExile === undefined ? {} : { lastKnownLinkedExile: [...departingLinkedExile] }),
    ...(departingLinkedReanimated === undefined
      ? {}
      : { lastKnownLinkedReanimated: departingLinkedReanimated }),
    ...(departingKicked === undefined ? {} : { lastKnownKicked: departingKicked }),
    ...(departingCopiableCard === undefined ? {} : { lastKnownCopiableCard: departingCopiableCard }),
    ...(departingChosenPermanentOid === undefined
      ? {}
      : { lastKnownChosenPermanentOid: departingChosenPermanentOid }),
    ...(departingChosenPermanentIncarnation === undefined
      ? {}
      : { lastKnownChosenPermanentIncarnation: departingChosenPermanentIncarnation }),
  });

  // A token that leaves the battlefield goes where it was headed, like anything
  // else. "A token ceases to exist" (CR 111.7) is two steps rather than one:
  // the token is put into the zone the move names, and a state-based action
  // then removes it from existence (CR 704.5d, `sba.ts`). Doing the second step
  // here — redirecting a token to exile on the way out — is what this kernel
  // used to do, and it ate every token's death trigger, because `selfDies` is
  // derived from a `zoneChanged` into a graveyard (`triggers.ts`) and no token
  // ever emitted one. the flagship set's whole economy is a Monster dying and
  // leaving a part, so that was not a corner.
  let state = removeFromZone(arrival.state, object);
  const privateExile =
    from === 'exile'
      ? state.tokenLinkedExiles?.find(
          (reference) =>
            reference.card?.oid === oid && reference.card.incarnation === (object.incarnation ?? 0),
        )
      : undefined;
  if (privateExile?.triggered === true) {
    const remaining = state.tokenLinkedExiles!.filter((reference) => reference.id !== privateExile.id);
    const { tokenLinkedExiles: _departed, ...rest } = state;
    state = remaining.length === 0 ? rest : { ...rest, tokenLinkedExiles: remaining };
  }
  if (battlefieldTimestamp !== undefined) state = { ...state, nextId: battlefieldTimestamp + 1 };
  if (from === 'battlefield' && to !== 'battlefield') {
    state = clearRingBearerForObject(state, oid);
  }
  state = putObject(state, moved);
  state = addToZone(state, moved, to);
  // Ba Sing Se (Earthbend): if an earthbent land dies or is exiled, return it to battlefield tapped.
  if (
    from === 'battlefield' &&
    (to === 'graveyard' || to === 'exile') &&
    state.earthbendReturnOnLeave?.some(
      (entry) => entry.oid === oid && entry.incarnation === (object.incarnation ?? 0),
    ) === true
  ) {
    const remainingEarthbend = state.earthbendReturnOnLeave!.filter(
      (entry) => !(entry.oid === oid && entry.incarnation === (object.incarnation ?? 0)),
    );
    const cleanedEarthbendState: GameState = {
      ...state,
      earthbendReturnOnLeave: remainingEarthbend,
    };
    const returned = moveObject(withState(prepared, cleanedEarthbendState), oid, 'battlefield', {
      controller: object.owner,
      tapped: true,
    });
    return returned;
  }
  if (to === 'graveyard' && !moved.token) {
    state = recordGraveyardEntryMetadata(state, oid, from);
    state = {
      ...state,
      turn: {
        ...state.turn,
        graveyardEntriesThisTurn: [
          ...(state.turn.graveyardEntriesThisTurn ?? []),
          { oid, incarnation: moved.incarnation ?? 0 },
        ],
      },
    };
  }
  if (isCommander && state.commander !== undefined) {
    const returns = state.commander.returns.filter((card) => card !== oid);
    if (to === 'graveyard' || to === 'exile') returns.push(oid);
    state = { ...state, commander: { ...state.commander, returns } };
  }
  if (from === 'battlefield') state = removeObjectFromCombat(state, oid);
  if (from === 'battlefield') {
    const departedIncarnation = object.incarnation ?? 0;
    for (const exiledOid of state.exile) {
      const exiled = tryObject(state, exiledOid);
      if (exiled?.haunting?.oid === oid && exiled.haunting.incarnation === departedIncarnation) {
        const { haunting: _ended, ...unhaunted } = exiled;
        state = putObject(state, unhaunted);
      }
    }
  }
  if (from === 'battlefield' && departing !== undefined) {
    state = {
      ...state,
      turn: {
        ...state.turn,
        battlefieldDeparturesThisTurn: [
          ...(state.turn.battlefieldDeparturesThisTurn ?? []),
          {
            controller: departing.controller,
            creature: departing.cardTypes.includes('creature'),
            died: to === 'graveyard',
          },
        ],
      },
    };
  }
  if (from === 'battlefield' && to === 'graveyard') {
    state = {
      ...state,
      turn: {
        ...state.turn,
        battlefieldToGraveyardThisTurn: [
          ...state.turn.battlefieldToGraveyardThisTurn,
          { oid, incarnation: moved.incarnation ?? 0 },
        ],
        ...(departing?.cardTypes.includes('creature') === true
          ? {
              creaturesPutIntoGraveyardThisTurn: [
                ...(state.turn.creaturesPutIntoGraveyardThisTurn ?? []),
                object.owner,
              ],
            }
          : {}),
      },
    };
    const dyingWatchers = state.turn.watchCreatureDamageDiesLifeLoss;
    const damagePairs = state.turn.damagedByThisTurn;
    if (
      dyingWatchers !== undefined &&
      dyingWatchers.length > 0 &&
      damagePairs !== undefined &&
      departing !== undefined &&
      departing.cardTypes.includes('creature')
    ) {
      const deadIncarnation = object.incarnation ?? 0;
      let totalLoss = 0;
      for (const watch of dyingWatchers) {
        const hit = damagePairs.some(
          (pair) =>
            pair.targetOid === oid &&
            pair.targetIncarnation === deadIncarnation &&
            pair.sourceOid === watch.watcherOid &&
            pair.sourceIncarnation === watch.watcherIncarnation,
        );
        if (hit) totalLoss += watch.lifeLoss;
      }
      if (totalLoss > 0) {
        const seatController = departing.controller;
        state = updatePlayer(state, seatController, (seat) => ({
          ...seat,
          life: seat.life - totalLoss,
        }));
      }
    }
  }
  if (to === 'graveyard' && !moved.token) {
    const owner = moved.owner;
    const prevGy = state.turn.cardsPutIntoGraveyardThisTurn ?? [0, 0];
    const nextGy: readonly [number, number] =
      owner === 0 ? [prevGy[0] + 1, prevGy[1]] : [prevGy[0], prevGy[1] + 1];
    state = {
      ...state,
      turn: { ...state.turn, cardsPutIntoGraveyardThisTurn: nextGy },
    };
  }
  if (from === 'graveyard' && to !== 'graveyard' && !object.token) {
    const prevLeft = state.turn.cardLeftGraveyardThisTurn ?? ([false, false] as const);
    const nextLeft: readonly [boolean, boolean] =
      object.owner === 0 ? [true, prevLeft[1]] : [prevLeft[0], true];
    state = {
      ...state,
      turn: { ...state.turn, cardLeftGraveyardThisTurn: nextLeft },
    };
  }
  if (entering && characteristicsOf(state, oid)?.cardTypes.includes('artifact') === true) {
    const prevArt = state.turn.artifactEnteredThisTurn ?? ([false, false] as const);
    const nextArt: readonly [boolean, boolean] =
      nextController === 0 ? [true, prevArt[1]] : [prevArt[0], true];
    state = {
      ...state,
      turn: { ...state.turn, artifactEnteredThisTurn: nextArt },
    };
  }
  if (entering && characteristicsOf(state, oid)?.cardTypes.includes('land') === true) {
    const seats = state.turn.playersWhoHadLandEnterThisTurn ?? [];
    const counts = state.turn.landsEnteredThisTurnByPlayer ?? ([0, 0] as const);
    const nextCounts: readonly [number, number] =
      nextController === 0 ? [counts[0] + 1, counts[1]] : [counts[0], counts[1] + 1];
    state = {
      ...state,
      turn: {
        ...state.turn,
        landsEnteredThisTurnByPlayer: nextCounts,
        ...(seats.includes(nextController)
          ? {}
          : { playersWhoHadLandEnterThisTurn: [...seats, nextController] }),
      },
    };
  }
  let completedArrival = arrival;
  if (entering) {
    const enteringCardForLoyalty = copiableValuesOf(state, oid);
    const startingLoyalty =
      enteringCardForLoyalty.kind === 'planeswalker' && enteringCardForLoyalty.startingLoyaltyX === true
        ? (entry.chosenX ?? 0)
        : startingLoyaltyOf(state, oid);
    if (startingLoyalty !== null) {
      const liveCard = copiableValuesOf(state, oid);
      const dynamicLoyalty =
        liveCard.kind === 'planeswalker' && liveCard.entersWithLoyaltyEqualToLands === true
          ? state.battlefield.filter(
              (permOid) =>
                controllerOf(state, permOid) === nextController && hasCardType(state, permOid, 'land'),
            ).length
          : 0;
      const counters = setCounterCount(arrival.counters, 'loyalty', startingLoyalty + dynamicLoyalty);
      moved = { ...moved, counters };
      state = putObject(state, moved);
      completedArrival = { ...arrival, counters };
    }
    const startingDefense = startingDefenseOf(state, oid);
    if (startingDefense !== null) {
      const counters = setCounterCount(completedArrival.counters, 'defense', startingDefense);
      moved = {
        ...moved,
        counters,
        protector: battleProtector(copiableValuesOf(state, oid), nextController),
      };
      state = putObject(state, moved);
      completedArrival = { ...completedArrival, counters };
    }
    // CR 714.3a: a Saga enters the battlefield with a lore counter on it.
    const enteringCard = copiableValuesOf(state, oid);
    if (
      (enteringCard.kind === 'enchantment' ||
        (enteringCard.kind === 'land' && enteringCard.enchantment === true)) &&
      enteringCard.sagaChapters !== undefined
    ) {
      const counters = setCounterCount(completedArrival.counters, 'lore', 1);
      moved = { ...moved, counters };
      state = putObject(state, moved);
      completedArrival = { ...completedArrival, counters };
    }
    // CR 702.145b / CR 730.2: if a permanent with daybound or becomesDayIfNeither enters and it is neither day nor night, it becomes day.
    const enteringEntry =
      enteringCard.kind === 'creature' ||
      enteringCard.kind === 'artifact' ||
      enteringCard.kind === 'enchantment'
        ? enteringCard.entryReplacement
        : undefined;
    if (
      state.dayNight === undefined &&
      ((enteringCard.keywordAbilities ?? []).some((kw) => kw.kind === 'daybound') ||
        enteringEntry?.kind === 'becomesDayIfNeither')
    ) {
      state = { ...state, dayNight: 'day' };
    }
  }

  // A permanent's printed static abilities exist exactly while it is on the
  // battlefield (CR 604.3), so the removal half belongs here, at the single
  // choke point every zone change goes through; the registration half is
  // `completeArrival`'s, which every arrival runs.
  //
  // A grant made *to* this permanent ends on the same event, off the mirrored
  // operation: `effectsRegisteredBy` matches the records this object sourced,
  // while `detachEffectsFromSubject` removes this incarnation from records it
  // was explicitly affecting. The latter narrows a group record rather than
  // expiring it, so creatures that stayed on the battlefield keep the shared
  // effect. `expired` therefore names only whole records that ended.
  let expired: readonly ContinuousEffect[] = [];
  if (from === 'battlefield') {
    const sourceExpired = effectsRegisteredBy(state.continuous, oid);
    const withoutSource = state.continuous.filter((effect) => !sourceExpired.includes(effect));
    const detachedSubject = detachEffectsFromSubject(withoutSource, oid);
    expired = [...sourceExpired, ...detachedSubject.expired];
    state = pruneExpiredControlledSourceUntapHolds({ ...state, continuous: detachedSubject.effects });
  }
  if (from === 'battlefield') {
    // Two sweeps over one array, and the split is the point. The regeneration
    // shield is an activated ability's one-shot with no duration to key on, so
    // it is matched by modification kind; a printed static's replacement is
    // registered with `whileOnBattlefield` and matched by that, which is what
    // keeps the sweep off `damage.ts`'s ephemeral protection shields and
    // `zones.ts`'s own `intrinsic:<oid>:entry` effect.
    const expiredReplacements = staticReplacementsRegisteredBy(state.replacements, oid);
    state = {
      ...state,
      replacements: state.replacements.filter(
        (effect) =>
          !(effect.sourceOid === oid && effect.modification.kind === 'regenerate') &&
          !expiredReplacements.includes(effect),
      ),
    };
  }

  // A printed cost reduction has the identical CR 604.3 lifetime, so it drops
  // at the same choke point, off the same parallel array `cost.ts` argues for.
  const expiredCostModifiers =
    from === 'battlefield' ? costModifiersRegisteredBy(state.costModifiers, oid) : [];
  if (expiredCostModifiers.length > 0) {
    state = {
      ...state,
      costModifiers: state.costModifiers.filter((modifier) => !expiredCostModifiers.includes(modifier)),
    };
  }

  // A turn-scoped combat rule ends when its subject leaves the battlefield, the
  // subject-detachment half of the operation above and for that half's reason:
  // this kernel reuses an object's id across a zone change, so a rule left
  // behind would come back with the card. The source is deliberately not swept on —
  // both rules are one-shots that finished resolving, and the player
  // `attacksYouThisTurnIfAble` names was fixed then (CR 109.5), so the source
  // dying afterwards changes nothing.
  if (from === 'battlefield' && state.turnCombatRules.length > 0) {
    state = {
      ...state,
      turnCombatRules: state.turnCombatRules.filter(
        (imposed) => !('subject' in imposed) || imposed.subject !== oid,
      ),
    };
  }
  if (from === 'battlefield' && state.detentions.length > 0) {
    state = sweepDetentionsForSubject(state, oid);
  }

  if (departing !== undefined) {
    state = {
      ...state,
      stack: state.stack.map((entry) => {
        if (
          entry.sourcePowerAtDeparture === null &&
          entry.ability?.sourceOid === oid &&
          entry.sourceIncarnationAtStackCreation === (object.incarnation ?? 0)
        ) {
          return { ...entry, sourcePowerAtDeparture: departing.power };
        }
        return departingBattlefieldIncarnation !== undefined &&
          entry.triggerContext !== null &&
          'triggeringCreature' in entry.triggerContext &&
          entry.triggerContext.triggeringCreature === oid &&
          entry.triggerContext.triggeringCreatureIncarnation === departingBattlefieldIncarnation
          ? {
              ...entry,
              triggerContext: {
                ...entry.triggerContext,
                ...(departingCreaturePower === undefined
                  ? {}
                  : { triggeringCreaturePower: departingCreaturePower }),
                ...(departingCreatureToughness === undefined
                  ? {}
                  : { triggeringCreatureToughness: departingCreatureToughness }),
              },
            }
          : entry;
      }),
    };
  }

  const enteringPrivateExile =
    to === 'exile'
      ? state.tokenLinkedExiles?.find(
          (reference) => reference.card?.oid === oid && reference.card.incarnation === moved.incarnation,
        )
      : undefined;
  const identityVisibleTo =
    enteringPrivateExile?.controller ??
    (to === 'hand' || to === 'library' ? privateExile?.controller : undefined);
  let next = withState(prepared, state);
  for (const id of arrival.appliedIds) {
    next = emit(next, { type: 'replacementApplied', id, event: 'enters' });
  }
  if (from === 'battlefield') {
    next = { ...next, beforeDepartures: { ...next.beforeDepartures, [next.events.length]: trace.state } };
  }
  next = emit(next, {
    type: 'zoneChanged',
    oid,
    from,
    to,
    owner: object.owner,
    ...(identityVisibleTo === undefined ? {} : { identityVisibleTo }),
    ...(lastKnownController === undefined ? {} : { lastKnownController }),
    ...(attachedSources === undefined ? {} : { attachedSources }),
    ...(departingCreaturePower === undefined ? {} : { departingCreaturePower }),
    ...(departingCreatureToughness === undefined ? {} : { departingCreatureToughness }),
    ...(departingBattlefieldIncarnation === undefined ? {} : { departingBattlefieldIncarnation }),
  });
  if (from === 'graveyard' && to === 'exile') {
    next = emit(next, { type: 'cardsExiledFromGraveyard', player: object.owner, count: 1 });
  }
  if (from === 'battlefield' && to !== 'battlefield') {
    next = processUginTokenLeftBattlefield(next, oid, object.incarnation ?? 0);
  }
  if (expired.length > 0) {
    next = emit(next, { type: 'continuousEffectsExpired', ids: expired.map((effect) => effect.id) });
  }
  if (departingMutatedComponents !== undefined && departingMutatedComponents.length > 0) {
    for (const componentOid of departingMutatedComponents) {
      if (tryObject(next.state, componentOid) !== undefined) {
        next = moveObject(next, componentOid, to);
      }
    }
  }
  if (returnOnDeparture !== undefined) {
    // CR 610.3: this second one-shot effect happens immediately, not as a trigger.
    return next.departureReturns === undefined
      ? returnExiledOnDeparture(next, returnOnDeparture)
      : { ...next, departureReturns: [...next.departureReturns, ...returnOnDeparture] };
  }
  if (shuffleIntoLibrary) {
    const revealed = emit(next, { type: 'handRevealed', player: object.owner, oids: [oid] });
    return shuffleLibrary(revealed, object.owner);
  }
  if (exileWithCounters !== undefined && to === 'exile') {
    const exiledObj = tryObject(next.state, oid);
    if (exiledObj?.zone === 'exile') {
      return withState(
        next,
        putObject(next.state, {
          ...exiledObj,
          counters: setCounterCount(exiledObj.counters, exileWithCounters.counter, exileWithCounters.count),
        }),
      );
    }
  }
  if (from === 'battlefield' && to === 'graveyard' && !object.token) {
    const watches = next.state.turn.deathReturnTappedThisTurn ?? [];
    const matchIdx = watches.findIndex(
      (entry) => entry.oid === oid && entry.incarnation === (object.incarnation ?? 0),
    );
    if (matchIdx >= 0) {
      const remaining = watches.filter((_, i) => i !== matchIdx);
      const consumed = withState(next, {
        ...next.state,
        turn: { ...next.state.turn, deathReturnTappedThisTurn: remaining },
      });
      const currentObj = tryObject(consumed.state, oid);
      if (currentObj?.zone === 'graveyard') {
        return moveObject(consumed, oid, 'battlefield', { tapped: true });
      }
      return consumed;
    }
  }
  if (!entering) return next;
  let arrived = completeArrival(
    next,
    oid,
    completedArrival,
    resolved.auraHost ?? undefined,
    resolved.auraHostPlayer ?? entry.auraHostPlayer,
  );
  if (currentEntryReplacement?.kind === 'chooseAnotherCreatureYouControl') {
    const otherCreatures = arrived.state.battlefield.filter(
      (candidate) =>
        candidate !== oid &&
        controllerOf(arrived.state, candidate) === nextController &&
        isCreatureObject(arrived.state, candidate),
    );
    if (otherCreatures.length > 0) {
      const best = [...otherCreatures].sort(
        (a, b) => powerOf(arrived.state, b) - powerOf(arrived.state, a) || a.localeCompare(b),
      )[0]!;
      const bestObj = tryObject(arrived.state, best);
      const selfObj = tryObject(arrived.state, oid);
      if (selfObj !== undefined && bestObj !== undefined) {
        arrived = withState(
          arrived,
          putObject(arrived.state, {
            ...selfObj,
            chosenPermanentOid: best,
            chosenPermanentIncarnation: bestObj.incarnation ?? 0,
          }),
        );
      }
    }
  }
  if (currentEntryReplacement?.kind === 'removeAllCountersFromAllPermanentsAndEnterWithPlusOnePlusOne') {
    let removedTotal = 0;
    for (const permOid of arrived.state.battlefield) {
      if (permOid === oid) continue;
      const perm = tryObject(arrived.state, permOid);
      if (perm === undefined) continue;
      let permCount = 0;
      for (const value of Object.values(perm.counters)) {
        if (typeof value === 'number' && value > 0) permCount += value;
      }
      if (permCount > 0) {
        removedTotal += permCount;
        arrived = withState(arrived, putObject(arrived.state, { ...perm, counters: NO_COUNTERS }));
      }
    }
    if (removedTotal > 0) {
      const selfObj = tryObject(arrived.state, oid);
      if (selfObj !== undefined && selfObj.zone === 'battlefield') {
        arrived = withState(
          arrived,
          putObject(arrived.state, {
            ...selfObj,
            counters: addCounters(selfObj.counters, 'plusOnePlusOne', removedTotal),
          }),
        );
      }
    }
  }
  if (currentEntryReplacement?.kind === 'eachPlayerChoosesWarOrPeace') {
    const selfObj = tryObject(arrived.state, oid);
    if (selfObj !== undefined && selfObj.zone === 'battlefield' && selfObj.warOrPeaceByPlayer === undefined) {
      arrived = withState(
        arrived,
        putObject(arrived.state, {
          ...selfObj,
          warOrPeaceByPlayer: { 0: 'war', 1: 'peace' },
        }),
      );
    }
  }
  if (currentEntryReplacement?.kind === 'moltenSentryFlip') {
    const selfObj = tryObject(arrived.state, oid);
    if (selfObj !== undefined && selfObj.zone === 'battlefield') {
      const [flip, nextRng] = nextBelow(arrived.state.rng, 2);
      const isHeads = flip === 0;
      const baseId = arrived.state.nextId;
      arrived = withState(arrived, {
        ...arrived.state,
        rng: nextRng,
        nextId: baseId + 2,
        continuous: [
          ...arrived.state.continuous,
          {
            id: continuousEffectId(baseId),
            timestamp: baseId,
            sourceOid: oid,
            duration: 'whileOnBattlefield',
            enabledWhile: null,
            kind: 'ptSet',
            layer: '7b',
            affects: onlyObject(oid),
            power: isHeads ? 5 : 2,
            toughness: isHeads ? 2 : 5,
          },
          {
            id: continuousEffectId(baseId + 1),
            timestamp: baseId + 1,
            sourceOid: oid,
            duration: 'whileOnBattlefield',
            enabledWhile: null,
            kind: 'abilityChange',
            layer: '6',
            affects: onlyObject(oid),
            addKeywords: isHeads ? ['haste'] : [],
            removeKeywords: [],
            addKeywordAbilities: isHeads ? [] : [{ kind: 'defender' }],
            removeKeywordAbilities: [],
            addAbilities: [],
            prohibitActivation: false,
            removeAll: false,
          },
        ],
      });
    }
  }
  const riotObj = tryObject(arrived.state, oid);
  const riotCount =
    (currentEntryReplacement?.kind === 'riot' ? 1 : 0) +
    (riotObj !== undefined &&
    riotObj.token !== true &&
    printedCardTypes(copiableValuesOf(arrived.state, oid)).includes('creature')
      ? staticPlayerRuleInstances(arrived.state, nextController, 'nontokenCreaturesYouControlHaveRiot').length
      : 0);
  for (let riotIdx = 0; riotIdx < riotCount; riotIdx += 1) {
    // CR 702.136: enters with your choice of a +1/+1 counter or haste.
    const selfObj = tryObject(arrived.state, oid);
    if (selfObj !== undefined && selfObj.zone === 'battlefield') {
      const wantsHaste =
        arrived.state.turn.active === nextController &&
        arrived.state.turn.step === 'precombatMain' &&
        !hasKeyword(arrived.state, oid, 'haste');
      if (wantsHaste) {
        const effId = continuousEffectId(arrived.state.nextId);
        arrived = withState(arrived, {
          ...arrived.state,
          nextId: arrived.state.nextId + 1,
          continuous: [
            ...arrived.state.continuous,
            {
              id: effId,
              timestamp: arrived.state.nextId,
              sourceOid: oid,
              duration: 'whileOnBattlefield',
              enabledWhile: null,
              kind: 'abilityChange',
              layer: '6',
              affects: onlyObject(oid),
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
      } else {
        arrived = withState(
          arrived,
          putObject(arrived.state, {
            ...selfObj,
            counters: addCounters(selfObj.counters, 'plusOnePlusOne', 1),
          }),
        );
      }
    }
  }
  if (currentEntryReplacement?.kind === 'exileAnyNumberFromGraveyard') {
    const candidates = selectPrintedByCardFilter(
      arrived.state,
      arrived.state.players[nextController].graveyard,
      currentEntryReplacement.filter,
    );
    const linked: { readonly oid: ObjectId; readonly linkId: number }[] = [];
    for (const candidateOid of candidates) {
      arrived = moveObject(arrived, candidateOid, 'exile');
      const exiledObj = tryObject(arrived.state, candidateOid);
      if (exiledObj?.zone === 'exile') {
        const linkId = arrived.state.nextLinkedExileId ?? 0;
        arrived = withState(arrived, {
          ...putObject(arrived.state, { ...exiledObj, linkedExileId: linkId }),
          nextLinkedExileId: linkId + 1,
        });
        linked.push({ oid: candidateOid, linkId });
      }
    }
    if (linked.length > 0) {
      const sourceNow = tryObject(arrived.state, oid);
      if (sourceNow?.zone === 'battlefield') {
        arrived = withState(
          arrived,
          putObject(arrived.state, {
            ...sourceNow,
            linkedExile: [...(sourceNow.linkedExile ?? []), ...linked],
          }),
        );
      }
    }
  }
  // Ashling's Prerogative: default parity choice on entry, and tap non-matching entering creatures.
  if (currentEntryReplacement?.kind === 'chooseParity') {
    const entered = tryObject(arrived.state, oid);
    if (entered?.zone === 'battlefield') {
      arrived = withState(arrived, putObject(arrived.state, { ...entered, chosenParity: 'even' }));
    }
  }
  // CR 614.1c / chooseCardType: as this creature enters, choose a card type.
  if (currentEntryReplacement?.kind === 'chooseCardType') {
    const entered = tryObject(arrived.state, oid);
    if (entered?.zone === 'battlefield') {
      arrived = withState(
        arrived,
        putObject(arrived.state, { ...entered, chosenCardType: entry.chosenCardType ?? 'creature' }),
      );
    }
  }
  // CR 614.1c / Mox Diamond: discard a land card from hand or put this artifact into owner's graveyard instead.
  if (currentEntryReplacement?.kind === 'discardLandOrPutIntoGraveyard') {
    const entered = tryObject(arrived.state, oid);
    if (entered?.zone === 'battlefield') {
      const handLand = arrived.state.players[nextController].hand.find((cardOid) => {
        const c = tryObject(arrived.state, cardOid)?.card;
        return c !== undefined && c.kind === 'land';
      });
      if (handLand !== undefined) {
        arrived = moveObject(arrived, handLand, 'graveyard');
        arrived = emit(arrived, { type: 'cardsDiscarded', player: nextController, oids: [handLand] });
      } else {
        return moveObject(arrived, oid, 'graveyard');
      }
    }
  }
  // CR 701 / Strixhaven Prepare: enters prepared.
  {
    const entered = tryObject(arrived.state, oid);
    if (
      entered?.zone === 'battlefield' &&
      entered.card.kind === 'creature' &&
      entered.card.entersPrepared === true
    ) {
      arrived = withState(arrived, putObject(arrived.state, { ...entered, prepared: true }));
    }
  }
  // Dermotaxi: Imprint — As this Vehicle enters, exile a creature card from a graveyard.
  if (currentEntryReplacement?.kind === 'imprintExileGraveyardCreature') {
    const entered = tryObject(arrived.state, oid);
    if (entered?.zone === 'battlefield') {
      const graveyardCreatures = [
        ...arrived.state.players[nextController].graveyard,
        ...arrived.state.players[opponentOf(nextController)].graveyard,
      ].filter((cardOid) => {
        const c = tryObject(arrived.state, cardOid)?.card;
        return c !== undefined && printedCardTypes(c).includes('creature');
      });
      if (graveyardCreatures.length > 0) {
        const chosenOid = [...graveyardCreatures].sort((a, b) => {
          const ca = tryObject(arrived.state, a)?.card;
          const cb = tryObject(arrived.state, b)?.card;
          const pa = ca?.kind === 'creature' ? ca.power : 0;
          const pb = cb?.kind === 'creature' ? cb.power : 0;
          return pb - pa;
        })[0]!;
        arrived = moveObject(arrived, chosenOid, 'exile');
        const exiledObj = tryObject(arrived.state, chosenOid);
        const srcNow = tryObject(arrived.state, oid);
        if (exiledObj?.zone === 'exile' && srcNow?.zone === 'battlefield') {
          const linkId = arrived.state.nextLinkedExileId ?? 0;
          arrived = withState(arrived, {
            ...putObject(arrived.state, { ...exiledObj, linkedExileId: linkId }),
            nextLinkedExileId: linkId + 1,
          });
          const srcAfter = tryObject(arrived.state, oid)!;
          arrived = withState(
            arrived,
            putObject(arrived.state, {
              ...srcAfter,
              linkedExile: [...(srcAfter.linkedExile ?? []), { oid: chosenOid, linkId }],
            }),
          );
        }
      }
    }
  }
  // Tibalt, Cosmic Impostor: As Tibalt enters, you get an emblem.
  if (currentEntryReplacement?.kind === 'createTibaltEmblem') {
    const entered = tryObject(arrived.state, oid);
    if (entered?.zone === 'battlefield') {
      arrived = withState(arrived, {
        ...arrived.state,
        tibaltEmblemPlayers: [...(arrived.state.tibaltEmblemPlayers ?? []), nextController],
      });
    }
  }
  // Fate Reforged Siege cycle: as this enchantment enters, choose Khans or Dragons.
  {
    const entered = tryObject(arrived.state, oid);
    if (
      entered?.zone === 'battlefield' &&
      entered.card.kind === 'enchantment' &&
      entered.card.chooseKhansOrDragons === true
    ) {
      arrived = withState(arrived, putObject(arrived.state, { ...entered, chosenSiegeMode: 'Khans' }));
    }
  }
  {
    const entered = tryObject(arrived.state, oid);
    if (entered?.zone === 'battlefield' && entered.card.kind === 'creature' && !entered.tapped) {
      const paritySource = arrived.state.battlefield
        .map((id) => tryObject(arrived.state, id))
        .find(
          (o) =>
            o !== undefined &&
            o.chosenParity !== undefined &&
            o.card.abilities.some(
              (ab) => ab.kind === 'staticGameRule' && ab.rule === 'oddEvenParityEnterTapped',
            ),
        );
      if (paritySource?.chosenParity !== undefined) {
        const mv = cardManaValue(entered.card);
        const matches = paritySource.chosenParity === 'even' ? mv % 2 === 0 : mv % 2 === 1;
        if (!matches) {
          arrived = withState(arrived, putObject(arrived.state, { ...entered, tapped: true }));
        }
      }
    }
  }
  // CR 702.75: Hideaway N — look at top N cards of library, exile highest-MV face down linked to this permanent, rest on bottom.
  {
    const entered = tryObject(arrived.state, oid);
    const hideaway =
      entered?.zone === 'battlefield'
        ? entered.card.keywordAbilities?.find((k) => k.kind === 'hideaway')
        : undefined;
    if (entered?.zone === 'battlefield' && hideaway?.kind === 'hideaway') {
      const lib = arrived.state.players[nextController].library;
      const top = lib.slice(0, hideaway.count);
      if (top.length > 0) {
        const chosen = [...top].sort((a, b) => {
          const ca = tryObject(arrived.state, a)?.card;
          const cb = tryObject(arrived.state, b)?.card;
          return (cb === undefined ? 0 : cardManaValue(cb)) - (ca === undefined ? 0 : cardManaValue(ca));
        })[0]!;
        const rest = top.filter((id) => id !== chosen);
        arrived = withState(
          arrived,
          updatePlayer(arrived.state, nextController, (p) => ({
            ...p,
            library: [...p.library.slice(top.length), ...rest],
          })),
        );
        arrived = moveObject(arrived, chosen, 'exile');
        const exiledObj = tryObject(arrived.state, chosen);
        const srcNow = tryObject(arrived.state, oid);
        if (exiledObj?.zone === 'exile' && srcNow?.zone === 'battlefield') {
          const linkId = arrived.state.nextLinkedExileId ?? 0;
          arrived = withState(arrived, {
            ...putObject(arrived.state, { ...exiledObj, linkedExileId: linkId }),
            nextLinkedExileId: linkId + 1,
          });
          const srcAfter = tryObject(arrived.state, oid)!;
          arrived = withState(
            arrived,
            putObject(arrived.state, {
              ...srcAfter,
              linkedExile: [...(srcAfter.linkedExile ?? []), { oid: chosen, linkId }],
            }),
          );
        }
      }
    }
  }
  // CR 702.72: Champion — exile another matching permanent you control (returning on departure) or sacrifice self.
  {
    const entered = tryObject(arrived.state, oid);
    const champion =
      entered?.zone === 'battlefield'
        ? entered.card.keywordAbilities?.find((k) => k.kind === 'champion')
        : undefined;
    if (entered?.zone === 'battlefield' && champion?.kind === 'champion') {
      const candidate = arrived.state.battlefield.find((otherId) => {
        if (otherId === oid) return false;
        const other = tryObject(arrived.state, otherId);
        if (other === undefined || controllerOf(arrived.state, otherId) !== nextController) return false;
        return champion.filter === 'creature'
          ? hasCardType(arrived.state, otherId, 'creature')
          : hasSubtype(arrived.state, otherId, champion.filter);
      });
      if (candidate === undefined) {
        arrived = moveObject(arrived, oid, 'graveyard');
      } else {
        arrived = moveObject(arrived, candidate, 'exile');
        const exiled = tryObject(arrived.state, candidate);
        const srcNow = tryObject(arrived.state, oid);
        if (exiled?.zone === 'exile' && srcNow?.zone === 'battlefield') {
          arrived = withState(
            arrived,
            putObject(arrived.state, {
              ...srcNow,
              returnFromExileOnDeparture: [
                ...(srcNow.returnFromExileOnDeparture ?? []),
                { oid: candidate, incarnation: exiled.incarnation ?? 0 },
              ],
            }),
          );
          // Fire any `selfChampions` trigger (Mistbind Clique).
          const opp = nextController === 0 ? (1 as const) : (0 as const);
          for (let i = 0; i < srcNow.card.abilities.length; i += 1) {
            const ab = srcNow.card.abilities[i]!;
            if (
              ab.kind === 'triggered' &&
              ab.condition === 'structured' &&
              ab.event?.kind === 'selfChampions'
            ) {
              const stackNextId = arrived.state.nextId;
              arrived = withState(arrived, {
                ...arrived.state,
                nextId: stackNextId + 1,
                stack: [
                  ...arrived.state.stack,
                  {
                    oid: abilityObjectId(stackNextId),
                    controller: nextController,
                    targets: ab.effects.map((e) =>
                      e.kind === 'tapAllLandsTargetPlayerControls'
                        ? ({ kind: 'player', player: opp } as const)
                        : null,
                    ),
                    ability: { sourceOid: oid, index: i },
                    sourceCard: srcNow.card,
                    mode: null,
                    triggerContext: { kind: 'structured' },
                    x: null,
                    sourceCharacteristics: null,
                  },
                ],
              });
            }
          }
        }
      }
    }
  }
  return from === 'stack' && object.hastedBySpentMana === true
    ? grantHasteUntilEndOfTurn(arrived, oid)
    : arrived;
}

function grantHasteUntilEndOfTurn(trace: Trace, oid: ObjectId): Trace {
  const id = continuousEffectId(trace.state.nextId);
  const granted: ContinuousEffect = {
    id,
    kind: 'abilityChange',
    layer: '6',
    affects: objectFilter({ oids: [oid] }),
    addKeywords: ['haste'],
    addKeywordAbilities: [],
    removeKeywords: [],
    removeKeywordAbilities: [],
    addAbilities: [],
    prohibitActivation: false,
    removeAll: false,
    duration: 'endOfTurn',
    timestamp: trace.state.nextId,
    sourceOid: oid,
    enabledWhile: null,
  };
  const granting = withState(trace, {
    ...trace.state,
    nextId: trace.state.nextId + 1,
    continuous: [...trace.state.continuous, granted],
  });
  return emit(granting, { type: 'keywordGranted', id, targetOid: oid, keyword: 'haste', layer: '6' });
}

function commitBattlefieldEntry(
  trace: Trace,
  prepared: PendingBattlefieldEntry,
  batch: PendingBattlefieldEntryBatch,
): Trace {
  const object = getObject(trace.state, prepared.oid);
  if (object.token && !trace.state.battlefield.includes(prepared.oid)) {
    return commitTokenArrival(trace, prepared);
  }
  return commitMoveObject(
    trace,
    prepared.oid,
    'battlefield',
    {
      controller: prepared.controller,
      tapped: prepared.tapped,
      chosenX: prepared.chosenX,
    },
    prepared,
    batch,
  );
}

export interface SimultaneousBattlefieldEntry {
  readonly oid: ObjectId;
  readonly entry?: ArrivalEntry;
}

/**
 * Moves one public-zone cohort onto the battlefield as one CR 400.7 event.
 *
 * All as-entry choices are banked before any member moves. The commit then
 * evaluates every member against the same pre-entry battlefield, while still
 * carrying forward replacement effects consumed by an earlier member. No
 * decision, trigger, state-based action, or priority window occurs inside the
 * cohort.
 */
export function moveObjectsToBattlefieldSimultaneously(
  trace: Trace,
  entries: readonly SimultaneousBattlefieldEntry[],
): Trace {
  const seen = new Set<ObjectId>();
  const remaining: PendingBattlefieldEntry[] = [];
  for (const requested of entries) {
    if (seen.has(requested.oid)) {
      throw new Error(`moveObjectsToBattlefieldSimultaneously: duplicate object ${requested.oid}`);
    }
    seen.add(requested.oid);
    const object = getObject(trace.state, requested.oid);
    if (object.zone === 'battlefield') continue;
    remaining.push({
      oid: requested.oid,
      controller: requested.entry?.controller ?? object.controller,
      tapped: requested.entry?.tapped ?? false,
      chosenX: requested.entry?.chosenX ?? 0,
      ...(requested.entry?.auraHost === undefined ? {} : { auraHost: requested.entry.auraHost }),
    });
  }
  return startBattlefieldEntryBatch(trace, remaining, commitBattlefieldEntry);
}

/** Finishes the zone change banked by a copy-as-entry decision. */
export function answerEntryCopy(trace: Trace, copyOf: ObjectId | null): Trace {
  const pending = trace.state.pendingEntryCopy;
  if (pending === undefined) throw new Error('answerEntryCopy: no copy-as-entry choice is pending');
  const copiedCard =
    copyOf === null
      ? null
      : cardWithCopyException(
          copySnapshotOf(trace.state, copyOf),
          copiableCardOf(getObject(trace.state, pending.oid)),
          getObject(trace.state, pending.oid),
        );
  const { pendingEntryCopy: _answered, ...withoutPending } = trace.state;
  const cleared = withState(trace, {
    ...withoutPending,
    turn: { ...withoutPending.turn, awaiting: null, awaitingPlayer: null },
  });
  if (cleared.state.pendingBattlefieldEntryBatch !== undefined) {
    return answerBattlefieldEntryBatch(cleared, pending.oid, { copiedCard }, commitBattlefieldEntry);
  }
  return moveObjectWithEntryChoices(
    cleared,
    pending.oid,
    'battlefield',
    { controller: pending.controller, tapped: pending.tapped },
    { copiedCard },
  );
}

/** Finishes the zone change banked by an as-entry counter choice. */
export function answerEntryCounter(trace: Trace, permanent: ObjectId): Trace {
  const pending = trace.state.pendingEntryCounterChoice;
  if (pending === undefined) throw new Error('answerEntryCounter: no entry counter choice is pending');
  const { pendingEntryCounterChoice: _answered, ...withoutPending } = trace.state;
  const cleared = withState(trace, {
    ...withoutPending,
    turn: { ...withoutPending.turn, awaiting: null, awaitingPlayer: null },
  });
  if (cleared.state.pendingBattlefieldEntryBatch !== undefined) {
    return answerBattlefieldEntryBatch(
      cleared,
      pending.oid,
      { copiedCard: pending.copiedCard, counterPermanent: permanent },
      commitBattlefieldEntry,
    );
  }
  return moveObjectWithEntryChoices(
    cleared,
    pending.oid,
    'battlefield',
    { controller: pending.controller, tapped: pending.tapped },
    { copiedCard: pending.copiedCard, counterPermanent: permanent },
  );
}

/** Finishes the zone change banked by a characteristic-mode entry choice. */
export function answerEntryCharacteristics(trace: Trace, mode: number): Trace {
  const pending = trace.state.pendingEntryCharacteristicsChoice;
  if (pending === undefined) {
    throw new Error('answerEntryCharacteristics: no entry characteristic choice is pending');
  }
  const chosen = pending.modes[mode];
  if (chosen === undefined) throw new Error(`answerEntryCharacteristics: unknown mode ${String(mode)}`);
  const { pendingEntryCharacteristicsChoice: _answered, ...withoutPending } = trace.state;
  const cleared = withState(trace, {
    ...withoutPending,
    turn: { ...withoutPending.turn, awaiting: null, awaitingPlayer: null },
  });
  if (cleared.state.pendingBattlefieldEntryBatch !== undefined) {
    return answerBattlefieldEntryBatch(
      cleared,
      pending.oid,
      { copiedCard: pending.copiedCard, characteristicsMode: chosen },
      commitBattlefieldEntry,
    );
  }
  return moveObjectWithEntryChoices(
    cleared,
    pending.oid,
    'battlefield',
    { controller: pending.controller, tapped: pending.tapped },
    { copiedCard: pending.copiedCard, characteristicsMode: chosen },
  );
}

/** CR 702.82a: commits a creature entering after its Devour sacrifices are finished. */
export function finishDevourEntryChoice(
  trace: Trace,
  entry: PendingBattlefieldEntry,
  count: number | 'X',
  sacrificedCount: number,
  sacrificedSubtypes: readonly (readonly string[])[],
): Trace {
  const counters = devourCountersFor(count, sacrificedCount);
  const update: Partial<ResolvedEntryChoices> = {
    devouredCount: sacrificedCount,
    devouredSubtypes: sacrificedSubtypes,
    ...(counters > 0 ? { optionalCounter: { counter: 'plusOnePlusOne', count: counters } } : {}),
  };
  if (trace.state.pendingBattlefieldEntryBatch !== undefined) {
    return answerBattlefieldEntryBatch(trace, entry.oid, update, commitBattlefieldEntry);
  }
  const { oid, controller, tapped, chosenX, ...priorChoices } = entry;
  return moveObjectWithEntryChoices(
    trace,
    oid,
    'battlefield',
    { controller, tapped, chosenX },
    { ...priorChoices, ...update },
  );
}

/** Finishes an optional as-entry counter choice without moving the object early. */
export function answerEntryOptionalCounter(trace: Trace, accept: boolean): Trace {
  const pending = trace.state.pendingEntryOptionalCounterChoice;
  if (pending === undefined) {
    throw new Error('answerEntryOptionalCounter: no optional entry counter choice is pending');
  }
  const { pendingEntryOptionalCounterChoice: _answered, ...withoutPending } = trace.state;
  const cleared = withState(trace, {
    ...withoutPending,
    turn: { ...withoutPending.turn, awaiting: null, awaitingPlayer: null },
  });
  const update: Partial<ResolvedEntryChoices> =
    pending.tribute === true
      ? { tributePaid: accept, ...(accept ? { tributeCounters: pending.count } : {}) }
      : { optionalCounter: accept ? { counter: pending.counter, count: pending.count } : null };
  if (cleared.state.pendingBattlefieldEntryBatch !== undefined) {
    return answerBattlefieldEntryBatch(cleared, pending.entry.oid, update, commitBattlefieldEntry);
  }
  const { oid, controller, tapped, chosenX, ...priorChoices } = pending.entry;
  return moveObjectWithEntryChoices(
    cleared,
    oid,
    'battlefield',
    { controller, tapped, chosenX },
    { ...priorChoices, ...update },
  );
}

/** Pays or declines a land's as-entry life choice without moving it early. */
export function answerEntryPayLife(trace: Trace, pay: boolean): Trace {
  const pending = trace.state.pendingEntryPayLifeChoice;
  if (pending === undefined) {
    throw new Error('answerEntryPayLife: no entry life-payment choice is pending');
  }
  const { pendingEntryPayLifeChoice: _answered, ...withoutPending } = trace.state;
  const cleared = withState(trace, {
    ...withoutPending,
    turn: { ...withoutPending.turn, awaiting: null, awaitingPlayer: null },
  });
  const paid = pay ? loseLife(cleared, pending.player, pending.life) : cleared;
  if (paid.state.pendingBattlefieldEntryBatch !== undefined) {
    return answerBattlefieldEntryBatch(
      paid,
      pending.entry.oid,
      { paidEntryLife: pay },
      commitBattlefieldEntry,
    );
  }
  const { oid, controller, tapped, chosenX, ...priorChoices } = pending.entry;
  return moveObjectWithEntryChoices(
    paid,
    oid,
    'battlefield',
    { controller, tapped, chosenX },
    { ...priorChoices, paidEntryLife: pay },
  );
}

export function answerEntryRevealSubtype(trace: Trace, reveal: boolean): Trace {
  const pending = trace.state.pendingEntryRevealSubtypeChoice;
  if (pending === undefined) {
    throw new Error('answerEntryRevealSubtype: no entry reveal choice is pending');
  }
  const { pendingEntryRevealSubtypeChoice: _answered, ...withoutPending } = trace.state;
  const cleared = withState(trace, {
    ...withoutPending,
    turn: { ...withoutPending.turn, awaiting: null, awaitingPlayer: null },
  });
  if (cleared.state.pendingBattlefieldEntryBatch !== undefined) {
    return answerBattlefieldEntryBatch(
      cleared,
      pending.entry.oid,
      { revealedEntryCard: reveal },
      commitBattlefieldEntry,
    );
  }
  const { oid, controller, tapped, chosenX, ...priorChoices } = pending.entry;
  return moveObjectWithEntryChoices(
    cleared,
    oid,
    'battlefield',
    { controller, tapped, chosenX },
    { ...priorChoices, revealedEntryCard: reveal },
  );
}

export function answerEntryLandSacrifice(trace: Trace, sacrifices: readonly ObjectId[] | null): Trace {
  const pending = trace.state.pendingEntryLandSacrificeChoice;
  if (pending === undefined) throw new Error('answerEntryLandSacrifice: no entry sacrifice is pending');
  const { pendingEntryLandSacrificeChoice: _answered, ...withoutPending } = trace.state;
  const cleared = withState(trace, {
    ...withoutPending,
    turn: { ...withoutPending.turn, awaiting: null, awaitingPlayer: null },
  });
  const paid =
    sacrifices === null
      ? cleared
      : departTogether(cleared, (current) =>
          [...sacrifices]
            .sort()
            .reduce((next, oid) => sacrificePermanent(next, oid, pending.player), current),
        );
  const choices = { paidEntryLands: sacrifices !== null };
  if (paid.state.pendingBattlefieldEntryBatch !== undefined) {
    return answerBattlefieldEntryBatch(paid, pending.entry.oid, choices, commitBattlefieldEntry);
  }
  const { oid, controller, tapped, chosenX, ...priorChoices } = pending.entry;
  return moveObjectWithEntryChoices(
    paid,
    oid,
    'battlefield',
    { controller, tapped, chosenX },
    { ...priorChoices, ...choices },
  );
}

/** Finishes the zone change banked by a mandatory as-entry player choice. */
export function answerEntryPlayer(trace: Trace, player: PlayerId): Trace {
  const pending = trace.state.pendingEntryPlayerChoice;
  if (pending === undefined) throw new Error('answerEntryPlayer: no entry player choice is pending');
  const { pendingEntryPlayerChoice: _answered, ...withoutPending } = trace.state;
  const cleared = withState(trace, {
    ...withoutPending,
    turn: { ...withoutPending.turn, awaiting: null, awaitingPlayer: null },
  });
  const choices = { copiedCard: pending.copiedCard, chosenPlayer: player } as const;
  if (cleared.state.pendingBattlefieldEntryBatch !== undefined) {
    return answerBattlefieldEntryBatch(cleared, pending.oid, choices, commitBattlefieldEntry);
  }
  return moveObjectWithEntryChoices(
    cleared,
    pending.oid,
    'battlefield',
    { controller: pending.controller, tapped: pending.tapped },
    choices,
  );
}

/** Finishes the zone change banked by Tablet's mandatory two-color choice. */
export function answerEntryColors(trace: Trace, colors: readonly [Color, Color]): Trace {
  const pending = trace.state.pendingEntryColorsChoice;
  if (pending === undefined) throw new Error('answerEntryColors: no entry color choice is pending');
  const { pendingEntryColorsChoice: _answered, ...withoutPending } = trace.state;
  const cleared = withState(trace, {
    ...withoutPending,
    turn: { ...withoutPending.turn, awaiting: null, awaitingPlayer: null },
  });
  const choices = {
    copiedCard: pending.copiedCard,
    chosenColors: colors,
    ...(pending.auraHost === undefined ? {} : { auraHost: pending.auraHost }),
  } as const;
  if (cleared.state.pendingBattlefieldEntryBatch !== undefined) {
    return answerBattlefieldEntryBatch(cleared, pending.oid, choices, commitBattlefieldEntry);
  }
  return moveObjectWithEntryChoices(
    cleared,
    pending.oid,
    'battlefield',
    { controller: pending.controller, tapped: pending.tapped },
    choices,
  );
}

export function answerEntryCreatureType(trace: Trace, creatureType: string): Trace {
  const pending = trace.state.pendingEntryCreatureTypeChoice;
  if (pending === undefined)
    throw new Error('answerEntryCreatureType: no entry creature type choice is pending');
  const { pendingEntryCreatureTypeChoice: _answered, ...withoutPending } = trace.state;
  const cleared = withState(trace, {
    ...withoutPending,
    turn: { ...withoutPending.turn, awaiting: null, awaitingPlayer: null },
  });
  const choices = { copiedCard: pending.copiedCard, chosenCreatureType: creatureType } as const;
  if (cleared.state.pendingBattlefieldEntryBatch !== undefined) {
    return answerBattlefieldEntryBatch(cleared, pending.oid, choices, commitBattlefieldEntry);
  }
  return moveObjectWithEntryChoices(
    cleared,
    pending.oid,
    'battlefield',
    { controller: pending.controller, tapped: pending.tapped },
    choices,
  );
}

export function answerEntryBasicLandType(trace: Trace, basicLandType: BasicLandType): Trace {
  const pending = trace.state.pendingEntryBasicLandTypeChoice;
  if (pending === undefined)
    throw new Error('answerEntryBasicLandType: no entry basic land type choice is pending');
  const { pendingEntryBasicLandTypeChoice: _answered, ...withoutPending } = trace.state;
  const cleared = withState(trace, {
    ...withoutPending,
    turn: { ...withoutPending.turn, awaiting: null, awaitingPlayer: null },
  });
  const choices = {
    copiedCard: pending.copiedCard,
    chosenBasicLandType: basicLandType,
    ...(pending.auraHost === undefined ? {} : { auraHost: pending.auraHost }),
  } as const;
  if (cleared.state.pendingBattlefieldEntryBatch !== undefined) {
    return answerBattlefieldEntryBatch(cleared, pending.oid, choices, commitBattlefieldEntry);
  }
  return moveObjectWithEntryChoices(
    cleared,
    pending.oid,
    'battlefield',
    { controller: pending.controller, tapped: pending.tapped },
    choices,
  );
}

/** Finishes the zone change banked by a mandatory as-entry card-name choice. */
export function answerEntryCardName(trace: Trace, name: string): Trace {
  const pending = trace.state.pendingEntryCardNameChoice;
  if (pending === undefined) throw new Error('answerEntryCardName: no entry card-name choice is pending');
  const { pendingEntryCardNameChoice: _answered, ...withoutPending } = trace.state;
  const entryObj = lookupObject(trace.state.objects, pending.oid);
  const lookAtOpp =
    entryObj?.card.kind === 'artifact' &&
    entryObj.card.entryReplacement?.kind === 'chooseCardName' &&
    entryObj.card.entryReplacement.lookAtOpponentHand === true;
  let cleared = withState(trace, {
    ...withoutPending,
    turn: { ...withoutPending.turn, awaiting: null, awaitingPlayer: null },
  });
  if (lookAtOpp) {
    const opp: PlayerId = pending.controller === 0 ? 1 : 0;
    cleared = emit(cleared, {
      type: 'handRevealed',
      player: opp,
      oids: [...cleared.state.players[opp].hand],
    });
  }
  const choices = { copiedCard: pending.copiedCard, chosenCardName: name } as const;
  if (cleared.state.pendingBattlefieldEntryBatch !== undefined) {
    return answerBattlefieldEntryBatch(cleared, pending.oid, choices, commitBattlefieldEntry);
  }
  return moveObjectWithEntryChoices(
    cleared,
    pending.oid,
    'battlefield',
    { controller: pending.controller, tapped: pending.tapped },
    choices,
  );
}

/** Finishes the CR 303.4f host choice banked for a non-spell Aura entry. */
export function answerEntryAura(trace: Trace, host: ObjectId): Trace {
  const pending = trace.state.pendingEntryAuraChoice;
  if (pending === undefined) throw new Error('answerEntryAura: no Aura entry choice is pending');
  const { pendingEntryAuraChoice: _answered, ...withoutPending } = trace.state;
  const cleared = withState(trace, {
    ...withoutPending,
    turn: { ...withoutPending.turn, awaiting: null, awaitingPlayer: null },
  });
  if (cleared.state.pendingBattlefieldEntryBatch !== undefined) {
    return answerBattlefieldEntryBatch(
      cleared,
      pending.entry.oid,
      { auraHost: host },
      commitBattlefieldEntry,
    );
  }
  const { oid, controller, tapped, chosenX, ...priorChoices } = pending.entry;
  return moveObjectWithEntryChoices(
    cleared,
    oid,
    'battlefield',
    { controller, tapped, chosenX },
    { ...priorChoices, auraHost: host },
  );
}

/** Banks one next-earliest object in the active CR 613.7m controller group. */
export function answerEntryTimestampNext(trace: Trace, oid: ObjectId): Trace {
  return answerEntryTimestampNextInBatch(trace, oid, commitBattlefieldEntry);
}

export function tapObject(trace: Trace, oid: ObjectId): Trace {
  const object = getObject(trace.state, oid);
  if (object.tapped) return trace;
  const state = putObject(trace.state, { ...object, tapped: true });
  return emit(withState(trace, state), { type: 'permanentTapped', oid });
}

/**
 * Taps a permanent and holds it down through its controller's next untap step.
 *
 * Two departures from `tapObject`, both deliberate. It writes the flag onto a
 * permanent that is *already* tapped, where `tapObject` returns early: a sweep
 * that finds one creature tapped still stops that creature untapping, and
 * returning early would let a defender pre-tap its way out of the whole card.
 * And it emits `permanentTapped` only when the permanent actually turned, so
 * the log keeps meaning "this happened" rather than "this was asked for"; the
 * hold announces itself at the untap step it eats, which is where the game
 * action is.
 */
export function holdTapped(trace: Trace, oid: ObjectId, throughStepOf?: PlayerId): Trace {
  const object = getObject(trace.state, oid);
  const hold =
    throughStepOf === undefined ? { skipsNextUntap: true as const } : { skipsUntapOf: throughStepOf };
  const held = withState(trace, putObject(trace.state, { ...object, tapped: true, ...hold }));
  return object.tapped ? held : emit(held, { type: 'permanentTapped', oid });
}

export function holdTappedWhileSourceControlled(
  trace: Trace,
  oid: ObjectId,
  sourceOid: ObjectId,
  sourceIncarnation: number,
  controller: PlayerId,
): Trace {
  const object = getObject(trace.state, oid);
  const existing = object.controlledSourceUntapHolds ?? [];
  const duplicate = existing.some(
    (hold) =>
      hold.sourceOid === sourceOid &&
      hold.sourceIncarnation === sourceIncarnation &&
      hold.controller === controller,
  );
  const controlledSourceUntapHolds = duplicate
    ? existing
    : [...existing, { sourceOid, sourceIncarnation, controller }];
  const held = withState(
    trace,
    putObject(trace.state, { ...object, tapped: true, controlledSourceUntapHolds }),
  );
  return object.tapped ? held : emit(held, { type: 'permanentTapped', oid });
}

/**
 * Makes a permanent miss its controller's next untap step without tapping it.
 *
 * Wall of Frost supplies the distinction: an attacker is usually already
 * tapped, but vigilance may leave it untapped and the triggered ability does
 * not change that. `untapStep` owns consumption of the shared debt, including
 * clearing it when the permanent is already untapped, and zone changes already
 * strip the battlefield-only field under CR 400.7.
 */
export function skipNextUntap(trace: Trace, oid: ObjectId): Trace {
  const object = getObject(trace.state, oid);
  return withState(trace, putObject(trace.state, { ...object, skipsNextUntap: true }));
}

/** Whether CR 701.21 can untap this current battlefield object. */
export function canUntapObject(state: GameState, oid: ObjectId): boolean {
  const object = tryObject(state, oid);
  return object !== undefined && object.zone === 'battlefield' && object.tapped;
}

export function untapObject(trace: Trace, oid: ObjectId): Trace {
  const object = getObject(trace.state, oid);
  if (!object.tapped) return trace;
  const stuns = counterCount(object.counters, 'stun');
  if (stuns > 0) {
    const state = putObject(trace.state, {
      ...object,
      counters: setCounterCount(object.counters, 'stun', stuns - 1),
    });
    return emit(withState(trace, state), {
      type: 'counterRemoved',
      oid,
      counter: 'stun',
      count: 1,
    });
  }
  const state = putObject(trace.state, { ...object, tapped: false });
  return emit(withState(trace, state), { type: 'permanentUntapped', oid });
}

/**
 * Draws one card. An attempt to draw from an empty library does not lose the
 * game immediately (CR 104.3c); it sets a flag the state-based actions read.
 */
function performDraw(trace: Trace, player: PlayerId, alreadyApplied: readonly string[]): Trace {
  if (drawProhibited(trace.state, player)) return trace;
  const seat = playerOf(trace.state, player);
  const top = seat.library[0];
  if (top === undefined) {
    if (staticPlayerRuleApplies(trace.state, player, 'winInsteadOfEmptyLibraryDraw'))
      return replaceDraw(trace, player, alreadyApplied);
    const state = updatePlayer(trace.state, player, (p) => ({
      ...p,
      attemptedDrawFromEmptyLibrary: true,
    }));
    return emit(withState(trace, state), { type: 'drawFromEmptyLibrary', player });
  }
  const moved = moveObject(trace, top, 'hand');
  if (getObject(moved.state, top).zone !== 'hand') return moved;
  const counts = moved.state.turn.cardsDrawnThisTurn ?? [0, 0];
  const cardsDrawnThisTurn: readonly [number, number] =
    player === 0 ? [counts[0] + 1, counts[1]] : [counts[0], counts[1] + 1];
  const drawn = getObject(moved.state, top);
  // CR 702.94a: only a player's first draw of the turn may be revealed for miracle.
  // The opening hand is dealt before turn 1, so none of those cards qualifies.
  const miracle =
    moved.state.turn.number > 0 &&
    counts[player] === 0 &&
    (drawn.card.kind === 'instant' || drawn.card.kind === 'sorcery') &&
    drawn.card.miracle !== undefined;
  const isFirstDrawStepDraw =
    moved.state.turn.step === 'draw' &&
    moved.state.turn.active === player &&
    moved.state.turn.firstDrawStepCardDrawnThisTurn !== true;
  const state: GameState = {
    ...moved.state,
    turn: {
      ...moved.state.turn,
      cardsDrawnThisTurn,
      ...(isFirstDrawStepDraw ? { firstDrawStepCardDrawnThisTurn: true as const } : {}),
    },
    ...(miracle
      ? {
          pendingMiracles: [
            ...(moved.state.pendingMiracles ?? []),
            { player, oid: top, incarnation: drawn.incarnation ?? 0, turn: moved.state.turn.number },
          ],
        }
      : {}),
  };
  return emit(withState(moved, state), { type: 'cardDrawn', player, oid: top });
}

function drawProhibited(state: GameState, player: PlayerId): boolean {
  return (
    !playersCanDrawCards(state) ||
    ((state.turn.cardsDrawnThisTurn?.[player] ?? 0) >= 1 &&
      staticPlayerRuleApplies(state, player, 'cantDrawMoreThanOneCardEachTurn'))
  );
}

/**
 * A draw is a replaceable event (CR 121.2, 614): "skip your draw step" and
 * "draw an additional card" both rewrite it rather than reacting to it, so the
 * pipeline runs once and then the resulting number of draws is performed.
 */
export function drawCard(trace: Trace, player: PlayerId): Trace {
  return replaceDraw(trace, player, []);
}

function emptyLibraryDrawReplacements(state: GameState, player: PlayerId): readonly ReplacementEffect[] {
  return staticPlayerRuleInstances(state, player, 'winInsteadOfEmptyLibraryDraw').map((instance) => ({
    id: `${instance.sourceOid}:empty-library-draw:${instance.abilityIndex}`,
    sourceOid: instance.sourceOid,
    controller: instance.sourceController,
    timestamp: getObject(state, instance.sourceOid).battlefieldTimestamp ?? instance.timestamp,
    duration: 'whileOnBattlefield',
    selfReplacement: false,
    trigger: { kind: 'draw', player, onlyIfLibraryEmpty: true },
    modification: { kind: 'winInsteadOfDraw' },
  }));
}

export interface PreparedDraw {
  readonly trace: Trace;
  readonly count: number;
  readonly alreadyApplied: readonly string[];
}

/**
 * Runs non-dredge draw replacement effects (CR 614) for a single instructed
 * draw and returns how many individual card draws remain to be performed.
 */
export function prepareDrawReplacements(
  trace: Trace,
  player: PlayerId,
  alreadyApplied: readonly string[] = [],
): PreparedDraw {
  if (trace.state.result !== null || drawProhibited(trace.state, player)) {
    return { trace, count: 0, alreadyApplied };
  }
  const wins = emptyLibraryDrawReplacements(trace.state, player);
  const eligibleState = {
    ...trace.state,
    replacements: trace.state.replacements.filter((effect) => !alreadyApplied.includes(effect.id)),
  };
  const outcome = applyReplacements(
    eligibleState,
    { kind: 'draw', player, count: 1 },
    earliestTimestamp,
    wins.filter((effect) => !alreadyApplied.includes(effect.id)),
  );
  const replacements = trace.state.replacements.flatMap((effect) => {
    const retained = alreadyApplied.includes(effect.id)
      ? effect
      : outcome.replacements.find((next) => next.id === effect.id);
    return retained === undefined ? [] : [retained];
  });
  let current = withState(trace, { ...trace.state, replacements });
  for (const id of outcome.appliedIds) {
    current = emit(current, { type: 'replacementApplied', id, event: 'draw' });
  }
  if (wins.some((replacement) => outcome.appliedIds.includes(replacement.id))) {
    const ended = canPlayerWinGame(current.state, player)
      ? endGameWith(current, player, opponentOf(player), 'spellOrAbility')
      : current;
    return { trace: ended, count: 0, alreadyApplied: [...alreadyApplied, ...outcome.appliedIds] };
  }
  const event = outcome.event;
  if (event === null || event.kind !== 'draw') {
    return { trace: current, count: 0, alreadyApplied: [...alreadyApplied, ...outcome.appliedIds] };
  }
  const extraDrawDoublers = staticPlayerRuleInstances(current.state, player, 'doubleExtraDraws').filter(
    (inst) => !alreadyApplied.includes(`doubleExtraDraws:${inst.sourceOid}:${inst.abilityIndex}`),
  );
  const isFirstDrawStepCard =
    current.state.turn.step === 'draw' &&
    current.state.turn.active === player &&
    current.state.turn.firstDrawStepCardDrawnThisTurn !== true;
  const doubledCount =
    !isFirstDrawStepCard && extraDrawDoublers.length > 0
      ? event.count * 2 ** extraDrawDoublers.length
      : event.count;
  const doublerIds =
    !isFirstDrawStepCard && extraDrawDoublers.length > 0
      ? extraDrawDoublers.map((inst) => `doubleExtraDraws:${inst.sourceOid}:${inst.abilityIndex}`)
      : [];
  const riddlerBonuses = staticPlayerRuleInstances(current.state, player, 'oneOrFewerHandDrawPlusOne').filter(
    (inst) => !alreadyApplied.includes(`oneOrFewerHandDrawPlusOne:${inst.sourceOid}:${inst.abilityIndex}`),
  );
  const handSize = current.state.players[player].hand.length;
  const riddlerExtra = handSize <= 1 && doubledCount > 0 ? riddlerBonuses.length : 0;
  const riddlerIds =
    riddlerExtra > 0
      ? riddlerBonuses.map((inst) => `oneOrFewerHandDrawPlusOne:${inst.sourceOid}:${inst.abilityIndex}`)
      : [];
  return {
    trace: current,
    count: doubledCount + riddlerExtra,
    alreadyApplied: [...alreadyApplied, ...outcome.appliedIds, ...doublerIds, ...riddlerIds],
  };
}

/** Performs one individual card draw after replacements have settled. */
export function performSingleDraw(trace: Trace, player: PlayerId, alreadyApplied: readonly string[]): Trace {
  return performDraw(trace, player, alreadyApplied);
}

/** CR 702.52a: graveyard cards with Dredge N where the player's library has at least N cards. */
export function eligibleDredgeCandidates(
  state: GameState,
  player: PlayerId,
): readonly { readonly oid: ObjectId; readonly count: number }[] {
  if (state.result !== null || state.turn.number === 0 || drawProhibited(state, player)) return [];
  const seat = playerOf(state, player);
  const librarySize = seat.library.length;
  const candidates: { readonly oid: ObjectId; readonly count: number }[] = [];
  for (const oid of seat.graveyard) {
    const object = tryObject(state, oid);
    if (object === undefined) continue;
    const dredge = object.card.keywordAbilities?.find((ability) => ability.kind === 'dredge');
    if (dredge !== undefined && dredge.count <= librarySize) {
      candidates.push({ oid, count: dredge.count });
    }
  }
  return candidates;
}

function replaceDraw(trace: Trace, player: PlayerId, alreadyApplied: readonly string[]): Trace {
  const prepared = prepareDrawReplacements(trace, player, alreadyApplied);
  let drawn = prepared.trace;
  for (let index = 0; index < prepared.count && drawn.state.result === null; index += 1) {
    drawn = performDraw(drawn, player, prepared.alreadyApplied);
  }
  return drawn;
}

export function drawCards(trace: Trace, player: PlayerId, count: number): Trace {
  let current = trace;
  for (let index = 0; index < count; index += 1) {
    current = drawCard(current, player);
  }
  return current;
}

/**
 * Shuffles one player's library from the seeded generator in state.
 *
 * The one shuffle primitive, because there are now two callers — the opening
 * deal and every mulligan — and a second implementation would be a second place
 * for a game to stop reproducing from its seed. `rng.ts` bans `Math.random`
 * outright and this is what makes that ban keepable: the new generator state
 * goes back into `GameState`, so a shuffle is part of the position rather than
 * something that happened to it.
 */
export function shuffleLibrary(trace: Trace, player: PlayerId): Trace {
  const seat = playerOf(trace.state, player);
  const [shuffled, rng] = shuffle(seat.library, trace.state.rng);
  const withRng: GameState = { ...trace.state, rng };
  const state = updatePlayer(withRng, player, (existing) => ({ ...existing, library: shuffled }));
  return emit(withState(trace, state), { type: 'libraryShuffled', player, cards: shuffled.length });
}

/**
 * Puts one object on the top or the bottom of its owner's library (CR 701.19a).
 *
 * `moveObject` does the whole zone change, including the CR 400.7 reset and the
 * continuous effects a permanent registered, because a card headed for a
 * library is a card leaving wherever it was and that is one choke point rather
 * than two. What it cannot do is say *where* in the destination the card lands:
 * `addToZone` appends, and index 0 is the top, so a plain move is always a move
 * to the bottom. The top arm therefore rotates the moved id to the front
 * afterwards, reading it out of the list the move just produced instead of
 * rebuilding the list from a remembered position — the object's owner is what
 * decides which library it went to, and re-deriving that here would be a second
 * opinion about the same fact.
 */
export function putOnLibrary(trace: Trace, oid: ObjectId, position: LibraryPosition): Trace {
  const owner = getObject(trace.state, oid).owner;
  const moved = moveObject(trace, oid, 'library');
  if (position === 'bottom' || getObject(moved.state, oid).zone !== 'library') return moved;
  const rest = playerOf(moved.state, owner).library.filter((entry) => entry !== oid);
  const at =
    position === 'thirdFromTop'
      ? Math.min(2, rest.length)
      : position === 'secondFromTop'
        ? Math.min(1, rest.length)
        : 0;
  const state = updatePlayer(moved.state, owner, (player) => ({
    ...player,
    library: [...rest.slice(0, at), oid, ...rest.slice(at)],
  }));
  return withState(moved, state);
}

/**
 * Moves each distinct existing object to the top of its owner's library, then
 * shuffles each library that actually received at least one of those objects.
 *
 * The two phases are load-bearing: a multi-object instruction performs all
 * zone changes before any shuffle, and a same-owner pair causes one shuffle,
 * not one per object. Owners are captured before movement because cards outside
 * the battlefield have no controller; success is read afterwards so a
 * replacement that redirects a move does not invent an affected library.
 */
export function putObjectsOnOwnersLibrariesThenShuffle(trace: Trace, oids: readonly ObjectId[]): Trace {
  const distinct = oids.filter((oid, index) => oids.indexOf(oid) === index);
  const planned = distinct.flatMap((oid) => {
    const object = tryObject(trace.state, oid);
    return object === undefined ? [] : [{ oid, owner: object.owner }];
  });
  const moved = planned.reduce((current, entry) => putOnLibrary(current, entry.oid, 'top'), trace);
  const owners = planned
    .filter((entry) => tryObject(moved.state, entry.oid)?.zone === 'library')
    .map((entry) => entry.owner)
    .filter((owner, index, all) => all.indexOf(owner) === index);
  return owners.reduce((current, owner) => shuffleLibrary(current, owner), moved);
}

/**
 * Shows the top `count` cards of a library to both seats without moving them.
 *
 * The short-library case is the whole reason this reads a slice rather than
 * asserting a length: CR 701.16a reveals as many as are there, and a library
 * with two cards under a "reveal the top three" prints two. Emitting nothing
 * for an empty library is deliberate — `millCards` above takes the same
 * decision for the same reason, since an event naming no cards is a reveal that
 * did not happen.
 */
export function revealTopCards(trace: Trace, player: PlayerId, count: number): Trace {
  const oids = playerOf(trace.state, player).library.slice(0, count);
  if (oids.length === 0) return trace;
  return emit(trace, { type: 'libraryTopRevealed', player, oids });
}

/**
 * Reveals the current top card and moves that same physical card to hand.
 *
 * This is not a draw: no draw replacement applies, no `cardDrawn` trigger
 * fires, and an empty library does not set the failed-draw loss marker. The oid
 * is captured before either action, published by the existing reveal event,
 * and then handed to the ordinary zone-change choke point. `moveObject` keeps
 * the physical card id stable while incrementing its incarnation, which lets a
 * later resolution-scoped amount identify the card without retaining a stale
 * library position.
 */
export function revealTopCardToHand(trace: Trace, player: PlayerId): Trace {
  const top = playerOf(trace.state, player).library[0];
  if (top === undefined) return trace;
  return moveObject(revealTopCards(trace, player, 1), top, 'hand');
}

/**
 * Reveals the shortest library prefix containing `count` creature cards.
 *
 * A short library reveals fully. Creature cards move in revealed order through
 * `moveObject`, preserving the ordinary entry path and new-object semantics;
 * everything else was already in the library and joins the unrevealed suffix
 * in the one seeded shuffle. A zero count reveals nothing but still performs
 * the instructed shuffle.
 */
export function revealUntilCreatureCards(trace: Trace, player: PlayerId, count: number): Trace {
  const library = [...playerOf(trace.state, player).library];
  let found = 0;
  let length = 0;
  if (count > 0) {
    for (const oid of library) {
      length += 1;
      if (lookupObject(trace.state.objects, oid)?.card.kind === 'creature') found += 1;
      if (found >= count) break;
    }
  }
  const revealed = library.slice(0, length);
  let current = revealTopCards(trace, player, length);
  for (const oid of revealed) {
    if (lookupObject(current.state.objects, oid)?.card.kind === 'creature') {
      current = moveObject(current, oid, 'battlefield', { controller: player });
    }
  }
  return shuffleLibrary(current, player);
}

/** Reveals and mills the shortest top prefix that includes a land card. */
export function revealUntilLandToGraveyard(trace: Trace, player: PlayerId): Trace {
  const library = [...playerOf(trace.state, player).library];
  const firstLand = library.findIndex((oid) => {
    const card = lookupObject(trace.state.objects, oid)?.card;
    return card !== undefined && printedCardTypes(card).includes('land');
  });
  const length = firstLand < 0 ? library.length : firstLand + 1;
  const revealed = library.slice(0, length);
  const shown = revealTopCards(trace, player, length);
  return revealed.reduce((current, oid) => moveObject(current, oid, 'graveyard'), shown);
}

/**
 * Exiles every card in one player's graveyard, in graveyard order.
 *
 * Every card, not every creature card: `objectsInEffectScope`'s graveyard arm
 * filters by printed card type because the scopes it serves all narrow that
 * way, and this one narrows by nothing (`exileGraveyardEffect` argues why). It
 * reads the id list once before the first move for CR 609.2's reason, the same
 * as `overEffectScope` — the moves themselves shorten the array being walked.
 */
export function exileGraveyard(trace: Trace, player: PlayerId): Trace {
  const cards = playerOf(trace.state, player).graveyard;
  return cards.reduce((current, oid) => moveObject(current, oid, 'exile'), trace);
}

/** Exiles the pre-move cohort of the named players' hands and graveyards. */
export function exileHandsAndGraveyards(trace: Trace, players: readonly PlayerId[]): Trace {
  const cards = players.flatMap((player) => {
    const seat = playerOf(trace.state, player);
    return [...seat.hand, ...seat.graveyard];
  });
  return cards.reduce((current, oid) => moveObject(current, oid, 'exile'), trace);
}

export interface NamedGraveyardExile {
  readonly trace: Trace;
  /** Unique printed names of cards that actually reached exile. */
  readonly names: readonly string[];
}

/**
 * Exiles one graveyard except its basic land cards and reports the names that
 * really arrived in exile.
 *
 * The result, rather than the intended member list, supplies the names. That
 * is the “exiled this way” boundary: a future replacement that changes or
 * prevents one move must not let the redirected card seed a hidden-zone
 * search. Names are unique because the later predicate asks membership; two
 * graveyard copies widen nothing and must not create duplicate search paths.
 */
export function exileNonbasicGraveyard(trace: Trace, player: PlayerId): NamedGraveyardExile {
  const cards = [...playerOf(trace.state, player).graveyard];
  return cards.reduce<NamedGraveyardExile>(
    (current, oid) => {
      const object = getObject(current.trace.state, oid);
      if (object.card.supertypes.includes('basic')) return current;
      const moved = moveObject(current.trace, oid, 'exile');
      if (tryObject(moved.state, oid)?.zone !== 'exile' || current.names.includes(object.card.name)) {
        return { ...current, trace: moved };
      }
      return { trace: moved, names: [...current.names, object.card.name] };
    },
    { trace, names: [] },
  );
}

/**
 * Puts every card in one player's graveyard into their library and shuffles it
 * (CR 701.22), optionally taking one further object along.
 *
 * The shuffle is inside this function rather than left to the caller because
 * CR 701.22b makes the two one action: a library that briefly held the
 * graveyard in graveyard order is a library somebody could have been told the
 * top of, and no printed card offers that window. `shuffleLibrary` is reused
 * rather than reimplemented, so the reordering still comes out of the seeded
 * generator in state and a replay reproduces it.
 *
 * `extra` is Elixir of Immortality's own body, and it moves *first* for the
 * reason the ids are read first: it is a permanent leaving the battlefield, so
 * `moveObject` has a CR 400.7 reset and a continuous-effect deregistration to
 * do, and doing it after the shuffle would put a card into a library that was
 * already random and then shuffle a second time. It is moved to its owner's
 * library, never the resolving player's, which is `putOnLibrary`'s rule and is
 * `moveObject`'s behavior rather than a decision taken here.
 */
export function shuffleGraveyardIntoLibrary(trace: Trace, player: PlayerId, extra: ObjectId | null): Trace {
  const moved = extra === null ? trace : moveObject(trace, extra, 'library');
  const cards = playerOf(moved.state, player).graveyard;
  const gathered = cards.reduce((current, oid) => moveObject(current, oid, 'library'), moved);
  const owner = extra === null ? player : getObject(gathered.state, extra).owner;
  const shuffled = shuffleLibrary(gathered, player);
  return owner === player ? shuffled : shuffleLibrary(shuffled, owner);
}

/** Moves one player's hand and graveyard into their library, then shuffles it. */
export function shuffleHandAndGraveyardIntoLibrary(trace: Trace, player: PlayerId): Trace {
  const seat = playerOf(trace.state, player);
  const cards = [...seat.hand, ...seat.graveyard];
  const gathered = cards.reduce((current, oid) => moveObject(current, oid, 'library'), trace);
  return shuffleLibrary(gathered, player);
}

export function millCards(trace: Trace, player: PlayerId, count: number): Trace {
  const seat = playerOf(trace.state, player);
  const milled = seat.library.slice(0, count);
  let current = trace;
  for (const oid of milled) {
    current = moveObject(current, oid, 'graveyard');
  }
  if (milled.length === 0) return current;
  return emit(current, { type: 'cardsMilled', player, oids: milled });
}

/**
 * Materializes a token spec as a real permanent on the battlefield.
 *
 * The card is built by `@mtg/dsl`'s `tokenCard`, which is the one place a spec
 * becomes a card: it decides the type from the spec's body (stats mean a
 * creature token, no stats mean an artifact token) and copies the printed
 * abilities across. Everything downstream then treats the token as what it is.
 * `registerStatics`, reached through the `completeArrival` every arrival runs,
 * registers a token's static abilities like any permanent's;
 * `activationOptions` enumerates its activated ones off
 * `card.abilities` (`legal.ts`); `conditionsFrom` watches its triggers
 * (`triggers.ts`). None of those three learned anything about tokens, which is
 * the point — a token's ability goes through the path a card's ability goes
 * through, or it is a second implementation waiting to disagree.
 *
 * So "a token created by `createToken` fires ETB triggers" became true with
 * `mtg-bc2.132.7`: a token can now carry the `selfEnters` trigger that reads
 * the `permanentEntered` this function already emitted. What is still owed is
 * the other half — a permanent watching some *other* permanent arrive — because
 * every DSL v1 trigger condition is about its own source.
 */
function commitTokenArrival(trace: Trace, prepared: PendingBattlefieldEntry): Trace {
  const object = getObject(trace.state, prepared.oid);
  const face = prepared.modalLandFace ?? copiableCardOf(object);
  const enteringCard =
    prepared.characteristicsMode === undefined
      ? prepared.copiedCard
      : cardWithEntryCharacteristics(prepared.copiedCard ?? face, prepared.characteristicsMode);
  const effectiveCard = enteringCard ?? face;
  const arrival = arrivalOf(
    trace.state,
    prepared.oid,
    prepared.controller,
    prepared.tapped,
    enteringCard ?? undefined,
    prepared.chosenX,
    prepared.optionalCounter ?? undefined,
    prepared.paidEntryLife,
    prepared.tributeCounters,
    prepared.revealedEntryCard,
  );
  const arrived: GameObject = {
    ...object,
    tapped: arrival.tapped,
    counters: arrival.counters,
    ...(enteringCard !== null && enteringCard !== undefined ? { copiableCard: enteringCard } : {}),
    ...(prepared.chosenPlayer !== undefined ? { chosenPlayer: prepared.chosenPlayer } : {}),
    ...(prepared.chosenCardName !== undefined ? { chosenCardName: prepared.chosenCardName } : {}),
    ...(prepared.chosenCreatureType !== undefined ? { chosenCreatureType: prepared.chosenCreatureType } : {}),
    ...(prepared.chosenBasicLandType !== undefined
      ? { chosenBasicLandType: prepared.chosenBasicLandType }
      : {}),
    ...(prepared.chosenColors !== undefined ? { chosenColors: [...prepared.chosenColors] } : {}),
    ...(prepared.tributePaid !== undefined ? { tributePaid: prepared.tributePaid } : {}),
  };
  const placed: GameState = addToZone(putObject(arrival.state, arrived), arrived, 'battlefield');
  const prevTokens = placed.turn.tokensCreatedThisTurn ?? [false, false];
  const nextTokens: readonly [boolean, boolean] = [
    prevTokens[0] || prepared.controller === 0,
    prevTokens[1] || prepared.controller === 1,
  ];
  let next = withState(trace, {
    ...placed,
    turn: { ...placed.turn, tokensCreatedThisTurn: nextTokens },
  });
  next = emit(next, {
    type: 'tokenCreated',
    oid: prepared.oid,
    controller: prepared.controller,
    name: effectiveCard.name,
  });
  for (const id of arrival.appliedIds) {
    next = emit(next, { type: 'replacementApplied', id, event: 'enters' });
  }
  return completeArrival(next, prepared.oid, arrival);
}

function mintTokenObject(
  state: GameState,
  controller: PlayerId,
  card: Card,
  momirToken = false,
): { readonly state: GameState; readonly object: GameObject } {
  const counter = state.nextId;
  const oid = objectId(counter);
  const object: GameObject = {
    oid,
    card,
    owner: controller,
    controller,
    zone: 'battlefield',
    token: true,
    tapped: false,
    summoningSick: true,
    damage: 0,
    deathtouched: false,
    counters: NO_COUNTERS,
    battlefieldTimestamp: counter,
    ...(momirToken ? { momirToken: true as const } : {}),
  };
  return { state: putObject({ ...state, nextId: counter + 1 }, object), object };
}

function createSingleTokenCard(
  trace: Trace,
  controller: PlayerId,
  card: Card,
  tapped: boolean,
  momirToken = false,
): Trace {
  const { state: declared, object } = mintTokenObject(trace.state, controller, card, momirToken);
  const oid = object.oid;
  const choice = entryChoiceFor(declared, oid, controller, {});
  if (choice?.kind === 'auraUnavailable') return trace;
  if (choice !== null) {
    return startBattlefieldEntryBatch(
      withState(trace, declared),
      [{ oid, controller, tapped, chosenX: 0 }],
      commitBattlefieldEntry,
    );
  }

  // CR 111.3: a token is created on the battlefield rather than moved onto it,
  // so there is no zone change to report. Everything else an arrival owes is
  // owed here all the same — the CR 614 replacement pass, the statics the body
  // registers, and `permanentEntered`, which is what a triggered ability reads
  // to know the token arrived.
  const arrival = arrivalOf(declared, oid, controller, tapped);
  // Most tokens arrive exactly as minted, and then the record already in
  // `arrival.state` is the one to place: copying the whole object table again
  // to write an identical record is what made a batch of board-scaled tokens
  // cost the batch times the table (#307). `arrivalOf` builds a fresh counter
  // record every time, so "unchanged" is read off its contents: no counters,
  // and no key beyond the two zeroed ones `NO_COUNTERS` carries.
  const unchanged =
    arrival.tapped === object.tapped &&
    !hasCounters(arrival.counters) &&
    Object.keys(arrival.counters).length === Object.keys(NO_COUNTERS).length &&
    lookupObject(arrival.state.objects, oid) === object;
  const arrived: GameObject = unchanged
    ? object
    : { ...object, tapped: arrival.tapped, counters: arrival.counters };
  const placed: GameState = addToZone(
    unchanged ? arrival.state : putObject(arrival.state, arrived),
    arrived,
    'battlefield',
  );

  const prevTokens = placed.turn.tokensCreatedThisTurn ?? [false, false];
  const nextTokens: readonly [boolean, boolean] = [
    prevTokens[0] || controller === 0,
    prevTokens[1] || controller === 1,
  ];
  let next = withState(trace, {
    ...placed,
    turn: {
      ...placed.turn,
      tokensCreatedThisTurn: nextTokens,
      playersWhoCreatedTokenThisTurn: [
        ...new Set([...(placed.turn.playersWhoCreatedTokenThisTurn ?? []), controller]),
      ],
    },
  });
  next = emit(next, { type: 'tokenCreated', oid, controller, name: card.name });
  for (const id of arrival.appliedIds) {
    next = emit(next, { type: 'replacementApplied', id, event: 'enters' });
  }
  return completeArrival(next, oid, arrival);
}

function createTokenCard(
  trace: Trace,
  controller: PlayerId,
  card: Card,
  tapped = false,
  momirToken = false,
): Trace {
  const effectiveCard =
    staticPlayerRuleApplies(trace.state, controller, 'replaceCreatureTokensWithAngels') &&
    printedCardTypes(card).includes('creature')
      ? tokenCard(
          {
            name: 'Angel',
            power: 4,
            toughness: 4,
            colors: ['W'],
            subtypes: ['Angel'],
            keywords: ['flying', 'vigilance'],
          },
          card.set.code,
        )
      : card;
  const doublers =
    staticPlayerRuleInstances(trace.state, controller, 'doubleCreatedTokens').length +
    (trace.state.turn.doubleCreatedTokensUntilEndOfTurn?.[controller] ?? 0);
  const count = 2 ** doublers;
  if (count === 1) return createSingleTokenCard(trace, controller, effectiveCard, tapped, momirToken);
  const probe = mintTokenObject(trace.state, controller, effectiveCard, momirToken);
  const probeChoice = entryChoiceFor(probe.state, probe.object.oid, controller, {});
  if (probeChoice?.kind === 'auraUnavailable') return trace;
  if (probeChoice !== null) {
    let state = probe.state;
    const entries: PendingBattlefieldEntry[] = [{ oid: probe.object.oid, controller, tapped, chosenX: 0 }];
    for (let index = 1; index < count; index += 1) {
      const minted = mintTokenObject(state, controller, effectiveCard, momirToken);
      state = minted.state;
      entries.push({ oid: minted.object.oid, controller, tapped, chosenX: 0 });
    }
    return startBattlefieldEntryBatch(withState(trace, state), entries, commitBattlefieldEntry);
  }
  const from = trace.events.length;
  let current = trace;
  for (let index = 0; index < count; index += 1) {
    current = createSingleTokenCard(current, controller, effectiveCard, tapped, momirToken);
  }
  const cohort = current.events
    .slice(from)
    .flatMap((event) => (event.type === 'tokenCreated' ? [event.oid] : []));
  return bindEntryBatchEventsToFinalState(current, from, cohort);
}

/** `setCode` is the creating card's set, which the token prints; omitted, it is `TKN`. */
export function createToken(trace: Trace, controller: PlayerId, spec: TokenSpec, setCode?: string): Trace {
  if (
    trace.state.turn.exileUncastEnteringCreaturesThisTurn === true &&
    spec.power !== undefined &&
    spec.toughness !== undefined
  ) {
    return trace;
  }
  return createTokenCard(trace, controller, tokenCard(spec, setCode), spec.entersTapped === true);
}

/** Creates a token from already-derived copiable card values through the ordinary token arrival path. */
export function createCopiedToken(trace: Trace, controller: PlayerId, card: Card, momirToken = false): Trace {
  return createTokenCard(trace, controller, card, false, momirToken);
}
