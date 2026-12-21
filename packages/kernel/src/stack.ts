/**
 * The stack: putting spells on it, and resolving them LIFO.
 *
 * Targets are chosen when the spell is put on the stack and rechecked when it
 * resolves (CR 608.2b): a spell whose every target has become illegal doesn't
 * resolve at all, and an individual illegal target only skips its own effect.
 */
import type {
  AttachingAbility,
  Card,
  CastableCard,
  Color,
  Effect,
  InstantCard,
  SorceryCard,
  TokenSpec,
} from '@mtg/dsl';
import { returnTokenLinkedExile } from './token-linked-exile';
import {
  resolveAfterlifeDeath,
  resolveMobilizeAttack,
  tokenSpecFromProfile,
} from './families/pareto26c-tokens-mana';
import { resolveJhoira, resolveMomir, resolveStonehewer } from './momir';
import { resolveTokenDeparture } from './token-departure';
import {
  cardManaValue,
  effectsForActivatedAbility,
  effectsForTriggeredAbility,
  hasAbilityEffects,
  hasTarget,
  isAttachingAbility,
  isAuraCard,
  isCounterTargetSpellUnlessAbility,
  isCounterTriggeringSpellOrAbilityAbility,
  isDamageTargetAndCreaturesWithSameNameAbility,
  isCombatDamageRetaliationAbility,
  isJaceArchitectAttackDebuffAbility,
  isJaceArchitectPilesAbility,
  isJaceArchitectSearchAndCastAbility,
  isGuildFeudAbility,
  isSourceLinkedMatchingPlayCompletionAbility,
  isSourceLinkedTopFiveExileAbility,
  isOptionalTrigger,
  isOpponentCreatureDiesReturnAbility,
  isReturnOwnedCreatureUnlessOpponentPaysLifeAbility,
  isPaidOptionalTrigger,
  isOptionalDiscardThenDrawAbility,
  isOverloadOnlyEffect,
  isPutCounterThenWinAtThresholdAbility,
  isControllerDamageRemovesSourceCounterAbility,
  isPermanentCard,
  printedCardTypes,
  isReferentTarget,
  isRegenerationAbility,
  isSelfTransformAbility,
  isReturnAnotherCreatureOrSacrificeSelfAbility,
  isSacrificeSelfUnlessControllerPaysAbility,
  isSacrificeEnchantedPermanentUnlessControllerPaysManaValueAbility,
  isSourceAttachmentTarget,
  isSourceBodyOnlyTarget,
  manaValue,
  effectUsesThatCreatureToughness,
  effectUsesThatCreaturePower,
  effectUsesThatPermanentManaValue,
  effectUsesRetainedController,
  retainedControllerSourceIndex,
  effectUsesThatPlayersHandSize,
  effectUsesTriggeringCreaturePower,
  effectUsesTriggeringCreatureToughness,
  referentAmountSourceIndex,
  playerReferentAmountSourceIndex,
  referentSourceIndex,
  isReferentBite,
  isReferentFight,
  isTargetedBite,
  isTargetedFight,
  effectChoosesTarget,
  spellEffectsFor,
  targetCountOf,
  transformedBackFaceOf,
  isCastable,
} from '@mtg/dsl';
import {
  attachEquipmentByEffect,
  attachTo,
  hasAttachmentModification,
  isLegalAuraHost,
  isLegalHost,
  unattach,
} from './attach';
import { withoutBestow } from './bestow';
import { lastTurnSpellsHold, transformSourceOf } from './transform';
import type { ObjectId, PlayerId } from './ids';
import { applyDamage, gainLife } from './damage';
import {
  applyDamageToTargetAndCreaturesWithSameName,
  applyEffect,
  applyOverloadEffects,
  grantOnGraveyardArrival,
  isTargetStillLegal,
  sameTarget,
  survivingMultipleTargets,
} from './effects';
import {
  applyResolutionEffects,
  awaitReturnAnotherCreatureChoice,
  awaitSpellTargets,
  awaitSuspendFreeCast,
  awaitTransformedFreeCast,
  beginJaceArchitectPiles,
  beginJaceArchitectSearchAndCast,
  beginGuildFeudContest,
  resolveCascade,
  resolveCipher,
  resolveMiracle,
  resolveRebound,
} from './scry';
import { canBeTargetedBy, canPlayerBeTargetedBy } from './keyword-abilities';
import { removeTimeCounter } from './suspend';
import { abilityObjectId, continuousEffectId, copiedSpellObjectId, opponentOf } from './ids';
import { objectFilter } from './continuous';
import { copySpellOnStack } from './stack-spell-targets';
export { copySpellOnStack };
import { mayChooser } from './may-choice';
import { loseLife } from './life';
import { canPay, executePayment, planPayment } from './mana';
import type { TolledStackObject } from './unless-choice';
import { stackAwaitingUnless, stackUnless } from './unless-choice';
import type {
  AbilityOnStack,
  CastingCostChoice,
  GameState,
  LinkedExileReference,
  PendingResolutionEffect,
  SourceCharacteristics,
  StackEntry,
  Target,
} from './state';
import { NOTHING_TALLIED, copiableCardOf } from './state';
import type { Trace } from './trace';
import { emit, putObject, withState } from './trace';
import { withTurn } from './turn';
import {
  createToken,
  finishResolvedSpell,
  getObject,
  moveObject,
  moveObjectsToBattlefieldSimultaneously,
  returnToBattlefieldWithCounter,
  tryObject,
} from './zones';
import { createRegenerationShield, sacrificePermanent } from './destruction';
import { registerDamageRetaliation } from './damage-retaliation';
import { registerAttackDebuff } from './attack-debuff';
import { linkExileToSource, moveLinkedExile } from './source-linked-exile';
import {
  abilitiesOf,
  characteristicsOf,
  conditionHolds,
  controllerOf,
  derivedCharacteristics,
  hasCardType,
  hasSubtype,
  isCreatureObject,
  powerOf,
  toughnessOf,
} from './layers';
import { counterStackEntry } from './counter';
import { REFLEXIVE_DESTROY_EFFECTS } from './reflexive-destroy';
import { HAUNT_TARGET_EFFECTS } from './trigger-choice';
import type { RulesSource } from './rules-source';
import { stackedAbilityAt, stackEntryTargetingController } from './abilities';
import { collectTriggers, evolveWouldTrigger } from './triggers';
import { clearSiegeDefeatPending } from './siege';
import { spellCard } from './stack-spell';
import { placeCounters, removeCounters } from './counters';
import { counterCount, onlyObject } from './continuous';
import { canPlayerWinGame } from './game-rules';
import { endGameWith } from './sba';
import { multiTargetIncarnationsOf, targetIncarnationOf, targetIncarnationsOf } from './target-incarnations';
import { isPluralTargetEffect } from './plural-targets';
import { returnAnotherCreatureCandidates } from './return-another-creature';
import { lookupObject, withObjects } from './object-table';
import { FOR_MIRRODIN_REBEL_TOKEN, JOB_SELECT_HERO_TOKEN } from './families/pareto24c-keywords';
import { cumulativeUpkeepManaCostForAge } from './families/pareto26d-commander-keywords';

export function topOfStack(state: GameState): StackEntry | undefined {
  return state.stack[state.stack.length - 1];
}

/** Resolve an Aura or Equipment source's live attachment without retaining an old host. */
function attachmentReferentHost(state: GameState, sourceOid: ObjectId, kind: string): ObjectId | null {
  const source = tryObject(state, sourceOid);
  if (source === undefined || source.zone !== 'battlefield' || source.attachedTo === undefined) return null;
  if (kind === 'enchantedCreature' || kind === 'enchantedPermanent') {
    return isLegalAuraHost(state, source.card, source.attachedTo, controllerOf(state, sourceOid))
      ? source.attachedTo
      : null;
  }
  if (kind !== 'equippedCreature') return null;
  const equipment = source.card.kind === 'artifact' && source.card.subtypes.includes('Equipment');
  return equipment && isCreatureObject(state, source.attachedTo) ? source.attachedTo : null;
}

/**
 * Moves a card from hand onto the stack with its chosen targets, and its
 * chosen mode if it has one (CR 700.2), locked in.
 *
 * `mode` is `null` rather than `undefined` for the same reason `ability` is:
 * `StackEntry` is plain state that must `structuredClone` and fingerprint
 * cleanly, and `null` is this codebase's spelling for "fixed, and there is no
 * such choice on this card" (`state.ts`'s `attachedTo` states the same
 * convention). A non-modal card's entry always carries `mode: null`, which is
 * what lets `@mtg/dsl`'s `spellEffectsFor` read every spell's selected effect
 * list through one call, modal or not.
 */
export function pushSpell(
  trace: Trace,
  player: PlayerId,
  oid: ObjectId,
  targets: readonly (Target | null)[],
  mode: number | null,
  x: number | null,
  multiTargets?: Readonly<Record<number, readonly Target[]>>,
  damageAllocations?: Readonly<Record<number, readonly number[]>>,
  paidSacrificePower?: number,
  paidSacrificeToughness?: number,
  castingCost?: CastingCostChoice,
  face?: CastableCard,
  kicked?: number,
  paidRevealManaValue?: number,
  paidSacrificeGraveyardCard?: { readonly oid: ObjectId; readonly incarnation: number },
  manaColorsSpent?: readonly Color[],
  replicate?: number,
  paidTapCount?: number,
  cannotBeCountered?: true,
  paidExilePower?: number,
  buyback?: true,
  splicedEffects?: readonly Effect[],
  kickerBranch?: 'first' | 'second' | 'both',
  sourceLinkedExile?: readonly LinkedExileReference[],
): Trace {
  const prior = getObject(trace.state, oid);
  const castFromHand = prior.zone === 'hand' && prior.owner === player;
  const fromZone = prior.zone;
  const castFromGraveyard = prior.zone === 'graveyard';
  const castFromExile = prior.zone === 'exile';
  const wasForetold = castingCost === 'foretell';
  const noManaSpentToCast = prior.noManaSpentToCast === true;
  const grantActivatedTo =
    prior.zone === 'graveyard' &&
    prior.graveyardCastPermission?.player === player &&
    prior.graveyardCastPermission.turn === trace.state.turn.number
      ? prior.graveyardCastPermission.grantActivatedAbilitiesTo
      : undefined;
  const grantExileOnlyGraveyard =
    castingCost === 'grantedFlashback' && prior.flashbackGrant?.exileOnlyFromGraveyard === true;
  const movedBase = moveObject(trace, oid, 'stack');
  const moved = castFromHand
    ? withState(movedBase, {
        ...movedBase.state,
        objects: withObjects(movedBase.state.objects, {
          [oid]: { ...getObject(movedBase.state, oid), castFromHand: true as const },
        }),
      })
    : movedBase;
  const object = getObject(moved.state, oid);
  const castPlayers = moved.state.turn.playersWhoCastSpellThisTurn;
  const castCard = face ?? copiableCardOf(object);
  const nextCreatureIdx =
    castCard.kind === 'creature' ? (moved.state.turn.nextCreatureSpellModifiers ?? []).indexOf(player) : -1;
  const consumesSavageSummoning = nextCreatureIdx >= 0;
  const remainingCreatureModifiers = consumesSavageSummoning
    ? (moved.state.turn.nextCreatureSpellModifiers ?? []).filter((_, i) => i !== nextCreatureIdx)
    : undefined;
  const nextUncounterableIdx = (moved.state.turn.nextSpellCantBeCountered ?? []).indexOf(player);
  const consumesNextUncounterable = nextUncounterableIdx >= 0;
  const remainingNextUncounterable = consumesNextUncounterable
    ? (moved.state.turn.nextSpellCantBeCountered ?? []).filter((_, i) => i !== nextUncounterableIdx)
    : undefined;
  const castSubtypes = 'subtypes' in castCard ? castCard.subtypes : [];
  const nextChosenTypeIdx = (moved.state.turn.nextChosenTypeFlashPermissions ?? []).findIndex(
    (entry) => entry.player === player && castSubtypes.includes(entry.subtype),
  );
  const consumesChosenTypeFlash = nextChosenTypeIdx >= 0;
  const remainingChosenTypeFlash = consumesChosenTypeFlash
    ? (moved.state.turn.nextChosenTypeFlashPermissions ?? []).filter((_, i) => i !== nextChosenTypeIdx)
    : undefined;
  const prevSpellNames = moved.state.spellNamesCastThisGame ?? [[], []];
  const nextSpellNames = prevSpellNames.map((names, idx) =>
    idx === player ? [...names, castCard.name] : names,
  );
  const prevGameCastPlayers = moved.state.playersWhoCastSpellThisGame ?? [];
  const state: GameState = {
    ...moved.state,
    spellNamesCastThisGame: nextSpellNames,
    playersWhoCastSpellThisGame: prevGameCastPlayers.includes(player)
      ? prevGameCastPlayers
      : [...prevGameCastPlayers, player],
    ...(consumesSavageSummoning || consumesNextUncounterable || consumesChosenTypeFlash
      ? {
          turn: {
            ...moved.state.turn,
            ...(consumesSavageSummoning ? { nextCreatureSpellModifiers: remainingCreatureModifiers } : {}),
            ...(consumesNextUncounterable ? { nextSpellCantBeCountered: remainingNextUncounterable } : {}),
            ...(consumesChosenTypeFlash ? { nextChosenTypeFlashPermissions: remainingChosenTypeFlash } : {}),
          },
        }
      : {}),
    objects: withObjects(moved.state.objects, {
      [oid]: {
        ...object,
        ...(consumesSavageSummoning
          ? { cantBeCountered: true as const, entersWithExtraPlusOnePlusOne: 1 }
          : consumesNextUncounterable
            ? { cantBeCountered: true as const }
            : {}),
        controller: player,
        ...(face === undefined ? {} : { faceCard: face }),
        ...(castingCost === 'bestow' ? { bestowed: true as const } : {}),
        ...(kicked === undefined ? {} : { kicked }),
        ...(kickerBranch === undefined ? {} : { kickerBranch }),
        ...(replicate === undefined ? {} : { replicate }),
        ...(buyback === undefined ? {} : { buyback }),
        ...(manaColorsSpent !== undefined && manaColorsSpent.length > 0
          ? { manaColorsSpent: [...manaColorsSpent] }
          : {}),
        ...(castingCost === 'flashback' ||
        castingCost === 'jumpStart' ||
        (castingCost === 'grantedFlashback' && !grantExileOnlyGraveyard)
          ? { flashbackCast: true as const }
          : {}),
        ...(buyback === true ? { buybackPaid: true as const } : {}),
        ...(castingCost === 'escape' ? { escaped: true as const } : {}),
        ...(grantExileOnlyGraveyard ? { exileIfWouldGoToGraveyard: true as const } : {}),
        ...(castFromHand ? { castFromHand: true as const } : {}),
        ...(castFromGraveyard ? { castFromGraveyard: true as const } : {}),
        ...(castFromExile ? { castFromExile: true as const } : {}),
        ...(wasForetold ? { wasForetold: true as const } : {}),
        ...(noManaSpentToCast ? { noManaSpentToCast: true as const } : {}),
        ...(castingCost === 'evoke' ? { evoked: true as const } : {}),
        ...(castingCost === 'alternative' &&
        castCard.kind === 'creature' &&
        !('alternativeCost' in castCard && castCard.alternativeCost !== undefined) &&
        castCard.keywordAbilities?.some((ability) => ability.kind === 'dash') === true
          ? { dashed: true as const }
          : {}),
      },
    }),
    turn: {
      ...moved.state.turn,
      playersWhoCastSpellThisTurn: castPlayers.includes(player) ? castPlayers : [...castPlayers, player],
      spellsCastThisTurn: withSpellCast(moved.state.turn.spellsCastThisTurn, player),
      castSpellsThisTurn: [
        ...(moved.state.turn.castSpellsThisTurn ?? []),
        { player, colors: castCard.colors, cardTypes: printedCardTypes(castCard) },
      ],
      ...(castCard.colors.length > 0
        ? {
            spellColorsCastThisTurn:
              player === 0
                ? ([
                    [
                      ...new Set([
                        ...(moved.state.turn.spellColorsCastThisTurn?.[0] ?? []),
                        ...castCard.colors,
                      ]),
                    ],
                    moved.state.turn.spellColorsCastThisTurn?.[1] ?? [],
                  ] as const)
                : ([
                    moved.state.turn.spellColorsCastThisTurn?.[0] ?? [],
                    [
                      ...new Set([
                        ...(moved.state.turn.spellColorsCastThisTurn?.[1] ?? []),
                        ...castCard.colors,
                      ]),
                    ],
                  ] as const),
          }
        : {}),
      ...(castCard.kind === 'creature'
        ? {
            creatureSpellsCastThisTurn: withSpellCast(moved.state.turn.creatureSpellsCastThisTurn, player),
          }
        : {}),
      ...(castCard.kind === 'instant' || castCard.kind === 'sorcery'
        ? {
            playersWhoCastInstantOrSorceryThisTurn: [
              ...new Set([...(moved.state.turn.playersWhoCastInstantOrSorceryThisTurn ?? []), player]),
            ],
          }
        : {}),
      ...(printedCardTypes(castCard).includes('artifact') ||
      castCard.supertypes.includes('legendary') ||
      castCard.subtypes.includes('Saga')
        ? {
            playersWhoCastHistoricSpellThisTurn: [
              ...new Set([...(moved.state.turn.playersWhoCastHistoricSpellThisTurn ?? []), player]),
            ],
          }
        : {}),
      ...(castCard.kind !== 'creature'
        ? {
            playersWhoCastNoncreatureSpellThisTurn: [
              ...new Set([...(moved.state.turn.playersWhoCastNoncreatureSpellThisTurn ?? []), player]),
            ],
            noncreatureSpellsCastThisTurn: [
              (moved.state.turn.noncreatureSpellsCastThisTurn?.[0] ?? 0) + (player === 0 ? 1 : 0),
              (moved.state.turn.noncreatureSpellsCastThisTurn?.[1] ?? 0) + (player === 1 ? 1 : 0),
            ] as const,
          }
        : {}),
    },
    stack: [
      ...moved.state.stack,
      {
        oid,
        controller: player,
        targets,
        targetIncarnations: targetIncarnationsOf(moved.state, targets),
        ...(multiTargets !== undefined ? { multiTargets } : {}),
        ...(multiTargets !== undefined
          ? { multiTargetIncarnations: multiTargetIncarnationsOf(moved.state, multiTargets) }
          : {}),
        ...(damageAllocations !== undefined ? { damageAllocations } : {}),
        ability: null,
        mode,
        triggerContext: null,
        x,
        ...(castingCost === undefined ? {} : { castingCost }),
        ...(wasForetold ? { wasForetold: true as const } : {}),
        ...(castFromExile ? { castFromExile: true as const } : {}),
        ...(kicked === undefined ? {} : { kicked }),
        ...(kickerBranch === undefined ? {} : { kickerBranch }),
        ...(replicate === undefined ? {} : { replicate }),
        ...(buyback === undefined ? {} : { buyback }),
        sourceCharacteristics: null,
        ...(paidSacrificePower === undefined ? {} : { paidSacrificePower }),
        ...(paidSacrificeToughness === undefined ? {} : { paidSacrificeToughness }),
        ...(paidRevealManaValue === undefined ? {} : { paidRevealManaValue }),
        ...(paidExilePower === undefined ? {} : { paidExilePower }),
        ...(paidSacrificeGraveyardCard === undefined ? {} : { paidSacrificeGraveyardCard }),
        ...(paidTapCount === undefined ? {} : { paidTapCount }),
        ...(cannotBeCountered === undefined ? {} : { cannotBeCountered }),
        ...(splicedEffects !== undefined && splicedEffects.length > 0 ? { splicedEffects } : {}),
        ...(sourceLinkedExile === undefined ? {} : { sourceLinkedExile }),
        castOrderThisTurn:
          (moved.state.turn.spellsCastThisTurn?.[0] ?? 0) +
          (moved.state.turn.spellsCastThisTurn?.[1] ?? 0) +
          1,
      },
    ],
  };
  let finalState = state;
  if (
    grantActivatedTo !== undefined &&
    finalState.battlefield.includes(grantActivatedTo) &&
    castCard.abilities.some((ability) => ability.kind === 'activated')
  ) {
    const granted = castCard.abilities.filter((ability) => ability.kind === 'activated');
    const timestamp = finalState.nextId;
    finalState = {
      ...finalState,
      nextId: timestamp + 1,
      continuous: [
        ...finalState.continuous,
        {
          id: continuousEffectId(timestamp),
          timestamp,
          sourceOid: grantActivatedTo,
          duration: 'endOfTurn',
          affects: onlyObject(grantActivatedTo),
          enabledWhile: null,
          kind: 'abilityChange',
          layer: '6',
          addKeywords: [],
          removeKeywords: [],
          addKeywordAbilities: [],
          removeKeywordAbilities: [],
          addAbilities: granted,
          prohibitActivation: false,
          removeAll: false,
        },
      ],
    };
  }
  return emit(withState(moved, finalState), {
    type: 'spellCast',
    player,
    oid,
    targets,
    ...(multiTargets === undefined ? {} : { multiTargets }),
    ...(damageAllocations === undefined ? {} : { damageAllocations }),
    chosenX: x,
    fromZone,
  });
}

/** Builds the stack identity and retained card values for a copied-card cast. */
function copiedCardEntry(
  state: GameState,
  player: PlayerId,
  originalOid: ObjectId,
  card: InstantCard | SorceryCard,
  targets: readonly (Target | null)[],
  mode: number | null,
  x: number | null,
  multiTargets?: Readonly<Record<number, readonly Target[]>>,
  damageAllocations?: Readonly<Record<number, readonly number[]>>,
  paidSacrificePower?: number,
  paidSacrificeToughness?: number,
  castingCost?: CastingCostChoice,
  paidRevealManaValue?: number,
  paidSacrificeGraveyardCard?: { readonly oid: ObjectId; readonly incarnation: number },
): StackEntry {
  return {
    oid: copiedSpellObjectId(state.nextId),
    controller: player,
    targets,
    targetIncarnations: targetIncarnationsOf(state, targets),
    ...(multiTargets === undefined ? {} : { multiTargets }),
    ...(multiTargets === undefined
      ? {}
      : { multiTargetIncarnations: multiTargetIncarnationsOf(state, multiTargets) }),
    ...(damageAllocations === undefined ? {} : { damageAllocations }),
    ability: null,
    mode,
    triggerContext: null,
    x,
    ...(castingCost === undefined ? {} : { castingCost }),
    sourceCharacteristics: null,
    ...(paidSacrificePower === undefined ? {} : { paidSacrificePower }),
    ...(paidSacrificeToughness === undefined ? {} : { paidSacrificeToughness }),
    ...(paidRevealManaValue === undefined ? {} : { paidRevealManaValue }),
    ...(paidSacrificeGraveyardCard === undefined ? {} : { paidSacrificeGraveyardCard }),
    copiedSpell: { card, copiedFrom: originalOid, sourceOid: originalOid },
  };
}

/** Casts a transient copy of an exiled card without moving the original card. */
export function pushCopiedCardSpell(
  trace: Trace,
  player: PlayerId,
  originalOid: ObjectId,
  card: InstantCard | SorceryCard,
  targets: readonly (Target | null)[],
  mode: number | null,
  x: number | null,
  multiTargets?: Readonly<Record<number, readonly Target[]>>,
  damageAllocations?: Readonly<Record<number, readonly number[]>>,
  paidSacrificePower?: number,
  paidSacrificeToughness?: number,
  castingCost?: CastingCostChoice,
  paidRevealManaValue?: number,
  paidSacrificeGraveyardCard?: { readonly oid: ObjectId; readonly incarnation: number },
): Trace {
  const entry = copiedCardEntry(
    trace.state,
    player,
    originalOid,
    card,
    targets,
    mode,
    x,
    multiTargets,
    damageAllocations,
    paidSacrificePower,
    paidSacrificeToughness,
    castingCost,
    paidRevealManaValue,
    paidSacrificeGraveyardCard,
  );
  const castPlayers = trace.state.turn.playersWhoCastSpellThisTurn;
  const pushed = withState(trace, {
    ...trace.state,
    nextId: trace.state.nextId + 1,
    turn: {
      ...trace.state.turn,
      playersWhoCastSpellThisTurn: castPlayers.includes(player) ? castPlayers : [...castPlayers, player],
      spellsCastThisTurn: withSpellCast(trace.state.turn.spellsCastThisTurn, player),
      playersWhoCastInstantOrSorceryThisTurn: [
        ...new Set([...(trace.state.turn.playersWhoCastInstantOrSorceryThisTurn ?? []), player]),
      ],
      ...(card.supertypes.includes('legendary')
        ? {
            playersWhoCastHistoricSpellThisTurn: [
              ...new Set([...(trace.state.turn.playersWhoCastHistoricSpellThisTurn ?? []), player]),
            ],
          }
        : {}),
    },
    stack: [...trace.state.stack, entry],
  });
  return emit(pushed, {
    type: 'spellCast',
    player,
    oid: entry.oid,
    targets,
    ...(multiTargets === undefined ? {} : { multiTargets }),
    ...(damageAllocations === undefined ? {} : { damageAllocations }),
    chosenX: x,
  });
}

/**
 * Puts an activated ability on the stack as an object of its own (CR 113.7a).
 *
 * The id is minted from the same monotonic counter every other id comes from,
 * so an ability object can never collide with a card, and `ab7` in a log line
 * is visibly not a card. No `GameObject` is created: an ability on the stack is
 * an object without a card, which is why `resolveTop` branches on
 * `entry.ability` before it looks one up.
 *
 * The same shape `putTriggersOnStack` builds, with one difference that is the
 * whole of CR 601.2c: the targets were chosen by the player who activated it
 * and travel in the action, where a trigger's list is always empty.
 *
 * `abilityActivated` is emitted here rather than in the reducer for the reason
 * `spellCast` is emitted in `pushSpell`: the id the event reports is minted on
 * this line, and an event assembled anywhere else would be quoting a number it
 * had to be told.
 *
 * `x` is the value announced for the cost's `{X}` (CR 601.2b through CR
 * 602.2b), or `null` for the overwhelming majority of abilities, which print no
 * X. It arrives already paid: the reducer resolves it into the cost and charges
 * that before this function is reached, so the number banked here is a record
 * of what happened rather than a promise about what will. `applyResolution`
 * reads it back off the entry the same way it does for a cast spell, which is
 * why an activation needed no second field on `StackEntry`.
 *
 * `sourceBattlefieldIncarnation` is captured before costs are paid. The source
 * may leave while paying those costs and the ability still resolves, but a
 * source-bound instruction must not attach itself to a later incarnation that
 * happens to reuse the same object id.
 *
 * `paidSacrificePower` is the layered power of the sole permanent sacrificed
 * while paying this activation. The source can be that permanent, so the
 * reducer captures the value before the cost moves anything and this stack
 * object owns it for the rest of resolution.
 */
export function pushCommanderTypeScryTrigger(
  trace: Trace,
  player: PlayerId,
  sourceOid: ObjectId,
  count: number,
): Trace {
  const state = trace.state;
  const oid = abilityObjectId(state.nextId);
  const sourceObj = tryObject(state, sourceOid);
  const entry: StackEntry = {
    oid,
    controller: player,
    targets: [null],
    ability: { sourceOid, index: 0 },
    ...(sourceObj === undefined ? {} : { sourceCard: copiableCardOf(sourceObj) }),
    mode: null,
    triggerContext: null,
    x: null,
    sourceCharacteristics: null,
    commanderTypeScryCount: count,
  };
  return emit(
    withState(trace, {
      ...state,
      nextId: state.nextId + 1,
      stack: [...state.stack, entry],
    }),
    {
      type: 'abilityTriggered',
      player,
      oid,
      source: sourceOid,
      index: 0,
      condition: 'youCastSpell',
    },
  );
}

export function pushVivienSearchTrigger(
  trace: Trace,
  player: PlayerId,
  sourceOid: ObjectId,
  castMv: number,
): Trace {
  const state = trace.state;
  const oid = abilityObjectId(state.nextId);
  const sourceObj = tryObject(state, sourceOid);
  const entry: StackEntry = {
    oid,
    controller: player,
    targets: [null],
    ability: { sourceOid, index: 0 },
    ...(sourceObj === undefined ? {} : { sourceCard: copiableCardOf(sourceObj) }),
    mode: null,
    triggerContext: null,
    x: null,
    sourceCharacteristics: null,
    vivienSearchLesserMv: castMv,
  };
  return emit(
    withState(trace, {
      ...state,
      nextId: state.nextId + 1,
      stack: [...state.stack, entry],
    }),
    {
      type: 'abilityTriggered',
      player,
      oid,
      source: sourceOid,
      index: 0,
      condition: 'youCastSpell',
    },
  );
}

export function pushAbility(
  trace: Trace,
  player: PlayerId,
  sourceOid: ObjectId,
  index: number,
  mode: number | null,
  targets: readonly (Target | null)[],
  sourceCharacteristics: SourceCharacteristics,
  x: number | null,
  sourceBattlefieldIncarnation: number,
  sourceCard: Card,
  multiTargets?: Readonly<Record<number, readonly Target[]>>,
  damageAllocations?: Readonly<Record<number, readonly number[]>>,
  paidSacrificePower?: number,
  paidSacrificeToughness?: number,
  paidDiscardManaValue?: number,
  paidSacrificeSubtypes?: readonly string[],
  sourceLinkedExile?: readonly LinkedExileReference[],
  paidExileCard?: Card,
  paidDiscardSubtypes?: readonly string[],
  sourceAttachedTo?: ObjectId,
): Trace {
  const state = trace.state;
  const oid = abilityObjectId(state.nextId);
  const printed = sourceCard.kind === 'creature' ? sourceCard.abilities[index] : undefined;
  const readsSourcePower =
    printed?.kind === 'activated' &&
    printed.effects.some((effect) =>
      Object.values(effect).some(
        (value) =>
          value !== null && typeof value === 'object' && 'kind' in value && value.kind === 'sourcePower',
      ),
    );
  const sourceObjForChosen = tryObject(state, sourceOid);
  const sourceChosenPermanentOid =
    sourceObjForChosen?.chosenPermanentOid ?? sourceObjForChosen?.lastKnownChosenPermanentOid;
  const sourceChosenPermanentIncarnation =
    sourceObjForChosen?.chosenPermanentIncarnation ?? sourceObjForChosen?.lastKnownChosenPermanentIncarnation;
  const entry: StackEntry = {
    oid,
    controller: player,
    targets,
    targetIncarnations: targetIncarnationsOf(state, targets),
    ...(multiTargets === undefined ? {} : { multiTargets }),
    ...(multiTargets === undefined
      ? {}
      : { multiTargetIncarnations: multiTargetIncarnationsOf(state, multiTargets) }),
    ...(damageAllocations === undefined ? {} : { damageAllocations }),
    ability: { sourceOid, index },
    sourceCard,
    mode,
    triggerContext: null,
    x,
    sourceCharacteristics,
    sourceBattlefieldIncarnation,
    sourceIncarnationAtStackCreation: sourceBattlefieldIncarnation,
    ...(readsSourcePower ? { sourcePowerAtDeparture: null } : {}),
    ...(paidSacrificePower === undefined ? {} : { paidSacrificePower }),
    ...(paidSacrificeToughness === undefined ? {} : { paidSacrificeToughness }),
    ...(paidDiscardManaValue === undefined ? {} : { paidDiscardManaValue }),
    ...(paidSacrificeSubtypes === undefined ? {} : { paidSacrificeSubtypes }),
    ...(sourceChosenPermanentOid === undefined ? {} : { sourceChosenPermanentOid }),
    ...(sourceChosenPermanentIncarnation === undefined ? {} : { sourceChosenPermanentIncarnation }),
    ...(sourceAttachedTo === undefined ? {} : { sourceAttachedTo }),
    ...(sourceLinkedExile === undefined ? {} : { sourceLinkedExile }),
    ...(paidExileCard === undefined ? {} : { paidExileCard }),
    ...(paidDiscardSubtypes === undefined ? {} : { paidDiscardSubtypes }),
  };
  const activationKey = `${sourceOid}:${String(sourceBattlefieldIncarnation)}:${String(index)}`;
  const activations = state.turn.abilityActivationsThisTurn ?? {};
  const pushed = withState(trace, {
    ...state,
    nextId: state.nextId + 1,
    stack: [...state.stack, entry],
    turn: {
      ...state.turn,
      abilityActivationsThisTurn: {
        ...activations,
        [activationKey]: (activations[activationKey] ?? 0) + 1,
      },
    },
  });
  let activated = emit(pushed, {
    type: 'abilityActivated',
    oid,
    source: sourceOid,
    index,
    player,
    targets,
    ...(multiTargets === undefined ? {} : { multiTargets }),
    ...(damageAllocations === undefined ? {} : { damageAllocations }),
    chosenX: x,
  });
  // CR 707.10 / Illusionist's Bracers: copy non-mana activated abilities of equipped creature.
  if (hasAttachmentModification(activated.state, sourceOid, 'copyEquippedNonManaActivatedAbility')) {
    const copyOid = abilityObjectId(activated.state.nextId);
    const copyEntry: StackEntry = { ...entry, oid: copyOid };
    activated = withState(activated, {
      ...activated.state,
      nextId: activated.state.nextId + 1,
      stack: [...activated.state.stack, copyEntry],
    });
  }
  const printedActivated = abilitiesOf(activated.state, sourceOid)[index];
  if (
    printedActivated?.kind === 'activated' &&
    printedActivated.activateOnlyAsSorcery === true &&
    printedActivated.cost.tapSelf === true &&
    printedActivated.effects.length === 1 &&
    printedActivated.effects[0]?.kind === 'putCounters' &&
    printedActivated.effects[0].counter === 'plusOnePlusOne' &&
    printedActivated.effects[0].count === 1 &&
    printedActivated.effects[0].target.kind === 'selfCreature'
  ) {
    return emit(activated, { type: 'outlastActivated', oid: sourceOid, controller: player });
  }
  return activated;
}

interface ResolutionPlan {
  readonly effects: readonly (PendingResolutionEffect & { readonly index: number })[];
  readonly illegal: readonly { readonly index: number; readonly reason: string }[];
  readonly hadTargets: boolean;
  /**
   * Whether any one of those targets survived the recheck.
   *
   * Counted separately from `effects` because CR 608.2b asks about the word
   * "target" and not about the instruction list: "Destroy target artifact or
   * enchantment. You gain 4 life" keeps a life gain in `effects` whether or
   * not the artifact is still there, and a plan that read its own length would
   * conclude the spell still had something to do.
   */
  readonly keptTargets: boolean;
}

/**
 * Which of an object's effects still have a legal target, and which do not
 * (CR 608.2b). Written over an effect list because a spell's list and an
 * ability's are rechecked by identical rules — `isTargetStillLegal` never
 * learns which it is looking at, because the recorded target is all it needs.
 */
function planResolution(state: GameState, effects: readonly Effect[], entry: StackEntry): ResolutionPlan {
  const kept: ResolutionPlan['effects'][number][] = [];
  const illegal: { index: number; reason: string }[] = [];
  let hadTargets = false;
  let keptTargets = false;
  const source = entry.ability === null ? undefined : tryObject(state, entry.ability.sourceOid);
  const sourceBattlefieldIncarnation =
    entry.sourceBattlefieldIncarnation !== undefined &&
    source?.zone === 'battlefield' &&
    (source.incarnation ?? 0) === entry.sourceBattlefieldIncarnation
      ? entry.sourceBattlefieldIncarnation
      : undefined;
  const targetingController = stackEntryTargetingController(state, entry);
  const printedAbility = stackedAbilityAt(state, entry);
  for (const [index, effect] of effects.entries()) {
    // "If the sacrificed creature was a Human, ...": decided from the subtypes the
    // paid permanent had on the battlefield, which no longer exists to be asked.
    if (
      effect.kind === 'putCounters' &&
      effect.onlyIfPaidSacrificeHadSubtype !== undefined &&
      !(entry.paidSacrificeSubtypes ?? []).includes(effect.onlyIfPaidSacrificeHadSubtype)
    ) {
      continue;
    }
    const amountSourceIndex = referentAmountSourceIndex(effects, index);
    let referentToughness: number | undefined;
    let referentPower: number | undefined;
    let referentManaValue: number | undefined;
    let referentSubtypes: readonly string[] | undefined;
    let damageSourceOid: ObjectId | undefined;
    if (amountSourceIndex !== null) {
      const amountSource = effects[amountSourceIndex];
      const referred = entry.targets[amountSourceIndex] ?? null;
      if (
        amountSource !== undefined &&
        referred?.kind === 'permanent' &&
        isTargetStillLegal(
          state,
          amountSource,
          entry.targets,
          amountSourceIndex,
          targetingController,
          targetingSource(state, entry),
          entry.targetIncarnations?.[amountSourceIndex],
          entry.x,
        )
      ) {
        // Read before any instruction applies. Condemn moves the permanent in
        // effect 0 and reads this value in effect 1, so a live lookup at the
        // latter point would have no battlefield object left to ask. This is
        // CR 608.2h's last-known value, including the full layer walk.
        if (effectUsesThatPermanentManaValue(effect)) {
          referentManaValue = cardManaValue(copiableCardOf(getObject(state, referred.oid)));
        } else {
          referentToughness = toughnessOf(state, referred.oid);
          referentPower = powerOf(state, referred.oid);
          referentSubtypes = characteristicsOf(state, referred.oid).subtypes;
          if (effect.kind === 'dealDamage' && effect.source === 'thatCreature')
            damageSourceOid = referred.oid;
        }
      }
    }
    // A validated linked amount always has a source index. If that source is
    // no longer legal, the amount has no information to read; drop this
    // dependent instruction just as the referent-target branch below does.
    if (effectUsesThatCreatureToughness(effect) && referentToughness === undefined) continue;
    if (effectUsesThatCreaturePower(effect) && referentPower === undefined) continue;
    if (effectUsesThatPermanentManaValue(effect) && referentManaValue === undefined) continue;
    if (
      effect.kind === 'gainLife' &&
      effect.onlyIfTargetHadSubtype !== undefined &&
      (referentSubtypes === undefined || !referentSubtypes.includes(effect.onlyIfTargetHadSubtype))
    ) {
      continue;
    }
    if (
      effect.kind === 'scry' &&
      effect.ifPriorTargetManaValueAtMost !== undefined &&
      (referentManaValue === undefined || referentManaValue > effect.ifPriorTargetManaValueAtMost)
    ) {
      continue;
    }
    let referentController: PlayerId | undefined;
    const controllerSourceIndex = retainedControllerSourceIndex(effects, index);
    if (controllerSourceIndex !== null) {
      const controllerSource = effects[controllerSourceIndex];
      const referred = entry.targets[controllerSourceIndex] ?? null;
      if (
        controllerSource !== undefined &&
        referred?.kind === 'permanent' &&
        isTargetStillLegal(
          state,
          controllerSource,
          entry.targets,
          controllerSourceIndex,
          targetingController,
          targetingSource(state, entry),
          entry.targetIncarnations?.[controllerSourceIndex],
          entry.x,
        )
      ) {
        referentController = controllerOf(state, referred.oid);
      }
    }
    if (effectUsesRetainedController(effect) && referentController === undefined) continue;
    const playerAmountSourceIndex = playerReferentAmountSourceIndex(effects, index);
    let referentPlayer: PlayerId | undefined;
    if (playerAmountSourceIndex !== null) {
      const amountSource = effects[playerAmountSourceIndex];
      const referred = entry.targets[playerAmountSourceIndex] ?? null;
      if (
        amountSource !== undefined &&
        referred?.kind === 'player' &&
        (isTargetStillLegal(
          state,
          amountSource,
          entry.targets,
          playerAmountSourceIndex,
          targetingController,
          targetingSource(state, entry),
          entry.targetIncarnations?.[playerAmountSourceIndex],
        ) ||
          (effect.kind === 'wave22CommanderAction' &&
            effect.mode === 'pumpCreaturePerReferencedPlayerSubtype'))
      ) {
        referentPlayer = referred.player;
      }
    }
    if (effectUsesThatPlayersHandSize(effect) && referentPlayer === undefined) continue;
    let triggeringCreaturePower: number | undefined;
    if (effectUsesTriggeringCreaturePower(effect)) {
      const context = entry.triggerContext;
      if (context !== null && 'triggeringCreature' in context && context.triggeringCreature !== undefined) {
        const object = tryObject(state, context.triggeringCreature);
        triggeringCreaturePower =
          object?.zone === 'battlefield' &&
          (object.incarnation ?? 0) === context.triggeringCreatureIncarnation
            ? powerOf(state, context.triggeringCreature)
            : 'triggeringCreaturePower' in context
              ? context.triggeringCreaturePower
              : undefined;
      }
      if (triggeringCreaturePower === undefined) continue;
    }
    let triggeringCreatureToughness: number | undefined;
    if (effectUsesTriggeringCreatureToughness(effect)) {
      const context = entry.triggerContext;
      if (context !== null && 'triggeringCreature' in context && context.triggeringCreature !== undefined) {
        const object = tryObject(state, context.triggeringCreature);
        triggeringCreatureToughness =
          object?.zone === 'battlefield' &&
          (object.incarnation ?? 0) === context.triggeringCreatureIncarnation
            ? toughnessOf(state, context.triggeringCreature)
            : 'triggeringCreatureToughness' in context
              ? context.triggeringCreatureToughness
              : undefined;
      }
      if (triggeringCreatureToughness === undefined) continue;
    }
    let executableEffect = effect;
    if (
      (effect.kind === 'dealDamage' ||
        effect.kind === 'triggeringCreatureDealsTriggeringDamageToController') &&
      typeof effect.amount !== 'number' &&
      effect.amount.kind === 'triggeringDamageAmount'
    ) {
      const context = entry.triggerContext;
      if (
        context?.kind !== 'selfIsDealtDamage' &&
        context?.kind !== 'structured' &&
        context?.kind !== 'enchantedCreatureIsDealtDamage'
      )
        continue;
      if (context.triggeringDamageAmount === undefined) continue;
      executableEffect = { ...effect, amount: context.triggeringDamageAmount };
    }
    if (
      effect.kind === 'loseLife' &&
      typeof effect.amount !== 'number' &&
      effect.amount.kind === 'triggeringDamageAmount'
    ) {
      const context = entry.triggerContext;
      if (context?.kind !== 'youGainLife') continue;
      executableEffect = { ...effect, amount: context.triggeringDamageAmount };
    }
    if (
      (effect.kind === 'millCards' || effect.kind === 'createToken' || effect.kind === 'drawCards') &&
      typeof effect.count !== 'number' &&
      (effect.count.kind === 'triggeringDamageAmount' || effect.count.kind === 'triggeringCounterCount')
    ) {
      const context = entry.triggerContext;
      if (
        (context?.kind !== 'selfDealsCombatDamageToPlayer' && context?.kind !== 'structured') ||
        context.triggeringDamageAmount === undefined
      ) {
        continue;
      }
      executableEffect = { ...effect, count: context.triggeringDamageAmount };
    }
    if (
      effect.kind === 'getEnergy' &&
      typeof effect.amount !== 'number' &&
      effect.amount.kind === 'triggeringDamageAmount'
    ) {
      const context = entry.triggerContext;
      if (
        (context?.kind !== 'selfDealsCombatDamageToPlayer' && context?.kind !== 'structured') ||
        context.triggeringDamageAmount === undefined
      ) {
        continue;
      }
      executableEffect = { ...effect, amount: context.triggeringDamageAmount };
    }
    if (
      effect.kind === 'putCounters' &&
      typeof effect.count !== 'number' &&
      effect.count.kind === 'triggeringDamageAmount'
    ) {
      const context = entry.triggerContext;
      if (
        context?.kind !== 'controlledCreatureDealsCombatDamageToPlayer' ||
        context.triggeringDamageAmount === undefined
      ) {
        continue;
      }
      executableEffect = { ...effect, count: context.triggeringDamageAmount };
    }
    if (
      effect.kind === 'gainLife' &&
      typeof effect.amount !== 'number' &&
      effect.amount.kind === 'triggeringDamageAmount'
    ) {
      const context = entry.triggerContext;
      if (context?.kind !== 'structured' || context.triggeringDamageAmount === undefined) {
        continue;
      }
      executableEffect = { ...effect, amount: context.triggeringDamageAmount };
    }
    if (
      effect.kind === 'gainLife' &&
      typeof effect.amount !== 'number' &&
      effect.amount.kind === 'triggeringSpellChosenColorCount'
    ) {
      const context = entry.triggerContext;
      if (context?.kind !== 'youCastSpell' || context.triggeringSpellChosenColorCount === undefined) {
        continue;
      }
      executableEffect = { ...effect, amount: context.triggeringSpellChosenColorCount };
    }
    const trigCreature =
      entry.triggerContext !== null &&
      'triggeringCreature' in entry.triggerContext &&
      entry.triggerContext.triggeringCreature !== undefined
        ? entry.triggerContext.triggeringCreature
        : undefined;
    const trigCreatureIncarnation =
      entry.triggerContext !== null &&
      'triggeringCreatureIncarnation' in entry.triggerContext &&
      entry.triggerContext.triggeringCreatureIncarnation !== undefined
        ? entry.triggerContext.triggeringCreatureIncarnation
        : undefined;
    const trigCreatureWasToken =
      entry.triggerContext !== null &&
      'triggeringCreatureWasToken' in entry.triggerContext &&
      entry.triggerContext.triggeringCreatureWasToken === true
        ? (true as const)
        : undefined;
    const trigPlayer =
      entry.triggerContext !== null &&
      'triggeringPlayer' in entry.triggerContext &&
      entry.triggerContext.triggeringPlayer !== undefined
        ? entry.triggerContext.triggeringPlayer
        : undefined;
    const effectiveReferentManaValue =
      referentManaValue ??
      ((effect.kind === 'revealTopByDamagePutSubtypeCreatures' ||
        effect.kind === 'revealTopBySpellManaValueCastFree') &&
      entry.triggerContext !== undefined &&
      entry.triggerContext !== null &&
      'triggeringDamageAmount' in entry.triggerContext
        ? entry.triggerContext.triggeringDamageAmount
        : undefined);
    const retained = {
      ...(trigCreature === undefined ? {} : { triggeringCreature: trigCreature }),
      ...(trigCreatureIncarnation === undefined
        ? {}
        : { triggeringCreatureIncarnation: trigCreatureIncarnation }),
      ...(trigCreatureWasToken === true ? { triggeringCreatureWasToken: true as const } : {}),
      ...(trigPlayer === undefined ? {} : { triggeringPlayer: trigPlayer }),
      ...(referentToughness === undefined ? {} : { referentToughness }),
      ...(referentPower === undefined ? {} : { referentPower }),
      ...(effectiveReferentManaValue === undefined ? {} : { referentManaValue: effectiveReferentManaValue }),
      ...(damageSourceOid === undefined ? {} : { referentOid: damageSourceOid }),
      ...(referentController === undefined ? {} : { referentController }),
      ...(referentPlayer === undefined ? {} : { referentPlayer }),
      ...(triggeringCreaturePower === undefined ? {} : { triggeringCreaturePower }),
      ...(triggeringCreatureToughness === undefined ? {} : { triggeringCreatureToughness }),
      ...(entry.sourceLinkedExile === undefined ? {} : { sourceLinkedExile: [...entry.sourceLinkedExile] }),
      ...(sourceBattlefieldIncarnation === undefined ? {} : { sourceBattlefieldIncarnation }),
      ...(entry.sourceIncarnationAtStackCreation === undefined
        ? {}
        : { sourceIncarnationAtStackCreation: entry.sourceIncarnationAtStackCreation }),
      ...(typeof entry.sourcePowerAtDeparture === 'number'
        ? { sourcePowerAtDeparture: entry.sourcePowerAtDeparture }
        : {}),
      ...(entry.paidSacrificePower === undefined ? {} : { paidSacrificePower: entry.paidSacrificePower }),
      ...(entry.paidSacrificeToughness === undefined
        ? {}
        : { paidSacrificeToughness: entry.paidSacrificeToughness }),
      ...(entry.paidSacrificeGraveyardCard === undefined
        ? {}
        : { paidSacrificeGraveyardCard: entry.paidSacrificeGraveyardCard }),
      ...(entry.paidSacrificeSubtypes === undefined
        ? {}
        : { paidSacrificeSubtypes: entry.paidSacrificeSubtypes }),
      ...(entry.paidDiscardSubtypes === undefined ? {} : { paidDiscardSubtypes: entry.paidDiscardSubtypes }),
      ...(entry.sourceChosenPermanentOid === undefined
        ? {}
        : { sourceChosenPermanentOid: entry.sourceChosenPermanentOid }),
      ...(entry.sourceChosenPermanentIncarnation === undefined
        ? {}
        : { sourceChosenPermanentIncarnation: entry.sourceChosenPermanentIncarnation }),
      ...(entry.triggeringStackOid === undefined
        ? entry.triggerContext !== null &&
          'triggeringStackObject' in entry.triggerContext &&
          entry.triggerContext.triggeringStackObject !== undefined
          ? { triggeringStackOid: entry.triggerContext.triggeringStackObject }
          : {}
        : { triggeringStackOid: entry.triggeringStackOid }),
      ...(entry.paidTapCount === undefined ? {} : { paidTapCount: entry.paidTapCount }),
      ...(entry.paidTappedPower === undefined ? {} : { paidTappedPower: entry.paidTappedPower }),
      ...(entry.triggerContext?.kind === 'opponentLosesLife'
        ? { triggeringLifeLossAmount: entry.triggerContext.triggeringLifeLossAmount }
        : {}),
      ...(entry.triggerContext !== null &&
      'enchantedPermanent' in entry.triggerContext &&
      entry.triggerContext.enchantedPermanent !== undefined
        ? {
            enchantedGraveyardCard: {
              oid: entry.triggerContext.enchantedPermanent,
              incarnation: entry.triggerContext.enchantedPermanentIncarnation ?? 0,
            },
          }
        : {}),
      ...(entry.paidDiscardManaValue === undefined
        ? {}
        : { paidDiscardManaValue: entry.paidDiscardManaValue }),
      ...(entry.paidRevealManaValue === undefined ? {} : { paidRevealManaValue: entry.paidRevealManaValue }),
      ...(entry.paidExilePower === undefined ? {} : { paidExilePower: entry.paidExilePower }),
      ...(entry.paidExileCard === undefined ? {} : { paidExileCard: entry.paidExileCard }),
      ...(entry.triggerContext !== null &&
      'triggeringDamageAmount' in entry.triggerContext &&
      entry.triggerContext.triggeringDamageAmount !== undefined
        ? { triggeringDamageAmount: entry.triggerContext.triggeringDamageAmount }
        : {}),
      ...(entry.triggerContext !== null &&
      'triggeringCreature' in entry.triggerContext &&
      entry.triggerContext.triggeringCreature !== undefined
        ? {
            referentOid: entry.triggerContext.triggeringCreature,
            triggeringCreature: entry.triggerContext.triggeringCreature,
          }
        : {}),
      ...(entry.triggerContext !== null &&
      'triggeringPlayer' in entry.triggerContext &&
      entry.triggerContext.triggeringPlayer !== undefined
        ? { referentPlayer: entry.triggerContext.triggeringPlayer }
        : {}),
      ...(entry.sourceCard === undefined ? {} : { delayedSourceCard: entry.sourceCard }),
      ...(entry.ability === null ? {} : { sourceAbilityIndex: entry.ability.index }),
      ...(entry.sourceCharacteristics === null ? {} : { sourceCharacteristics: entry.sourceCharacteristics }),
      ...(printedAbility?.kind === 'triggered' &&
      printedAbility.opponentMaySacrificeCreatureThenTapAndCounterSelf === true &&
      index > 0
        ? { requiresSacrificeThisResolution: true as const }
        : {}),
    };
    const triggerReferentOid =
      ((effect.kind === 'pumpUntilEndOfTurn' &&
        effect.excludeReferent === true &&
        entry.triggerContext?.kind === 'selfAttacks') ||
        // CR 120.3: the retained creature is the damage source, so it travels as the referent.
        (effect.kind === 'dealDamage' && effect.sourceIsTriggeringCreature === true)) &&
      entry.triggerContext !== null &&
      'triggeringCreature' in entry.triggerContext
        ? entry.triggerContext.triggeringCreature
        : undefined;
    if (hasTarget(effect) && effect.target.kind === 'triggeringCreature') {
      // Any retained referent answers the slot: `TriggerContext` exists only
      // for conditions that retain one, so the presence of a context is the
      // whole question and its `kind` is not read here.
      const context = entry.triggerContext;
      if (
        context === null ||
        !('triggeringCreature' in context) ||
        context.triggeringCreature === undefined ||
        context.triggeringCreatureIncarnation === undefined
      ) {
        continue;
      }
      const object = tryObject(state, context.triggeringCreature);
      if (
        printedAbility?.kind === 'triggered' &&
        printedAbility.condition === 'enchantedCreatureDies' &&
        effect.kind === 'returnToHand'
      ) {
        if (
          object === undefined ||
          object.token ||
          object.zone !== 'graveyard' ||
          (object.incarnation ?? 0) !== context.triggeringCreatureIncarnation + 1
        ) {
          continue;
        }
        kept.push({
          index,
          effect: executableEffect,
          target: { kind: 'card', oid: context.triggeringCreature },
          ...retained,
        });
        continue;
      }
      if (
        object === undefined ||
        object.zone !== 'battlefield' ||
        (object.incarnation ?? 0) !== context.triggeringCreatureIncarnation
      ) {
        continue;
      }
      kept.push({
        index,
        effect: executableEffect,
        target: { kind: 'permanent', oid: context.triggeringCreature },
        ...retained,
      });
      continue;
    }
    if (hasTarget(effect) && effect.target.kind === 'triggeringPlayer') {
      const context = entry.triggerContext;
      const triggeringPlayer =
        printedAbility?.kind === 'triggered' &&
        printedAbility.opponentMaySacrificeCreatureThenTapAndCounterSelf === true
          ? opponentOf(entry.controller)
          : context !== null && 'triggeringPlayer' in context
            ? context.triggeringPlayer
            : undefined;
      if (triggeringPlayer === undefined) continue;
      kept.push({
        index,
        effect: executableEffect,
        target: { kind: 'player', player: triggeringPlayer },
        ...retained,
      });
      continue;
    }
    if (hasTarget(effect) && effect.target.kind === 'chosenPlayer') {
      const context = entry.triggerContext;
      if (context?.kind !== 'selfIsDealtDamage') continue;
      kept.push({
        index,
        effect: executableEffect,
        target: { kind: 'player', player: context.chosenPlayer },
        ...retained,
      });
      continue;
    }
    if (hasTarget(effect) && isSourceBodyOnlyTarget(effect.target.kind)) {
      // Retained from the ability itself rather than from an event —
      // `entry.ability` is null only for a resolving spell, and a spell
      // cannot carry either of these kinds (`checkEffectTarget` refuses the
      // whole list), so the source is always present here in practice; the
      // `?.` is defensive rather than a documented escape hatch.
      //
      // One branch for both members, because what it does is read an oid and
      // check the object is still on the battlefield, and neither step asks
      // what card type that object has. `selfPermanent` (`mtg-rji`) needed no
      // kernel work at all beyond being named here: the CR 608.2b-shaped
      // fallback below — a source that has left the battlefield makes the
      // effect a no-op rather than an illegal one — is already the right
      // answer for a Trisigil artifact that got destroyed in response to its
      // own upkeep trigger.
      const sourceOid = entry.ability?.sourceOid;
      if (sourceOid === undefined || sourceBattlefieldIncarnation === undefined) continue;
      const object = tryObject(state, sourceOid);
      if (
        object === undefined ||
        object.zone !== 'battlefield' ||
        (object.incarnation ?? 0) !== sourceBattlefieldIncarnation
      ) {
        continue;
      }
      kept.push({
        index,
        effect,
        target: { kind: 'permanent', oid: sourceOid },
        ...retained,
      });
      continue;
    }
    if (hasTarget(effect) && isSourceAttachmentTarget(effect.target.kind)) {
      const sourceOid = entry.ability?.sourceOid;
      if (sourceOid === undefined) continue;
      if (sourceBattlefieldIncarnation === undefined) {
        if (
          entry.sourceAttachedTo !== undefined &&
          tryObject(state, entry.sourceAttachedTo)?.zone === 'battlefield'
        ) {
          kept.push({
            index,
            effect,
            target: { kind: 'permanent', oid: entry.sourceAttachedTo },
            ...retained,
          });
        }
        continue;
      }
      const host = attachmentReferentHost(state, sourceOid, effect.target.kind);
      if (host === null) continue;
      kept.push({ index, effect, target: { kind: 'permanent', oid: host }, ...retained });
      continue;
    }
    if (isReferentFight(effect) || isReferentBite(effect)) {
      const sourceIndex = referentSourceIndex(effects, index);
      const chooser = sourceIndex === null ? undefined : effects[sourceIndex];
      const referentIsFighter = effect.fighter.kind === 'thatCreature';
      const chosen = entry.targets[index] ?? null;
      const referred = sourceIndex === null ? null : (entry.targets[sourceIndex] ?? null);
      if (chosen !== null) hadTargets = true;
      const chosenLegal = isTargetStillLegal(
        state,
        effect,
        entry.targets,
        index,
        targetingController,
        targetingSource(state, entry),
        entry.targetIncarnations?.[index],
        entry.x,
      );
      if (chosenLegal && chosen !== null) keptTargets = true;
      if (!chosenLegal) illegal.push({ index, reason: 'target is no longer legal' });
      if (
        !chosenLegal ||
        chosen === null ||
        sourceIndex === null ||
        chooser === undefined ||
        referred === null ||
        !isTargetStillLegal(
          state,
          chooser,
          entry.targets,
          sourceIndex,
          targetingController,
          targetingSource(state, entry),
          entry.targetIncarnations?.[sourceIndex],
          entry.x,
        )
      ) {
        continue;
      }
      const fighter = referentIsFighter ? referred : chosen;
      const fought = referentIsFighter ? chosen : referred;
      kept.push({ index, effect, target: fought, multiTarget: [fighter, fought], ...retained });
      continue;
    }
    if (hasTarget(effect) && isReferentTarget(effect.target.kind)) {
      // The sibling-list retained referents, and the only ones retained from
      // *this same effect list* (`mtg-nhyv.75`). Which slot it reads is derived
      // by `referentSourceIndex` (`@mtg/dsl`), the identical call
      // `checkReferentTargets` makes at validation time — so a card that
      // validated has exactly one earlier chooser here, and the two ends cannot
      // disagree about which slot the printed phrase names. The `null` guard is
      // defensive for the reason the source-body branch above has one: the
      // validator has already refused the shape that produces it.
      //
      // Nothing here touches `hadTargets` or `keptTargets`. A back-reference is
      // not a target (CR 115.1 — the caster chose one object, once), so CR
      // 608.2b must not count it: Chandra's Outrage has exactly one target, and
      // counting the referent as a second would make the spell resolve its
      // damage-to-controller half after the creature had left, which is the
      // opposite of what the rules and the printed card do.
      const sourceIndex = referentSourceIndex(effects, index);
      if (sourceIndex === null) continue;
      const chooser = effects[sourceIndex];
      if (chooser === undefined) continue;
      if (isPluralTargetEffect(chooser) && effect.target.kind === 'thatCreature') {
        const members = entry.multiTargets?.[sourceIndex] ?? [];
        const survivors = survivingMultipleTargets(
          state,
          chooser,
          members,
          targetingController,
          targetingSource(state, entry),
          entry.multiTargetIncarnations?.[sourceIndex],
        );
        if (survivors.length > 0) {
          kept.push({ index, effect, target: null, multiTarget: survivors, ...retained });
        }
        continue;
      }
      // The referent inherits the earlier slot's CR 608.2b verdict rather than
      // getting its own. If the chosen creature is no longer a legal target the
      // phrase has nothing to name, so the effect is dropped — and on a card
      // whose only target was that creature the spell has already fizzled by
      // the time this matters, because that slot's own recheck below is what
      // sets `keptTargets`.
      if (
        !isTargetStillLegal(
          state,
          chooser,
          entry.targets,
          sourceIndex,
          targetingController,
          targetingSource(state, entry),
          entry.targetIncarnations?.[sourceIndex],
          entry.x,
        )
      ) {
        continue;
      }
      const referred = entry.targets[sourceIndex] ?? null;
      if (referred === null) continue;
      if (effect.target.kind === 'thatCreaturesController') {
        // The one projection in this branch, and it lives here rather than in
        // the effect arms: `dealDamage` takes a `Target` and CR 120.3 lets that
        // be a player or an object, so filling the slot with the player is what
        // keeps "read the controller off this object" out of every primitive
        // that can name a person. A player-kind chooser cannot reach this arm —
        // `referentSourceSpace` asks for a creature slot — so a non-permanent
        // referent here is a validator bug rather than a case to guess at.
        if (referred.kind !== 'permanent') continue;
        kept.push({
          index,
          effect,
          target: { kind: 'player', player: controllerOf(state, referred.oid) },
          ...(effect.kind === 'pumpUntilEndOfTurn' && effect.excludeReferent === true
            ? { referentOid: referred.oid }
            : {}),
          ...retained,
        });
        continue;
      }
      if (effect.target.kind === 'thatPlayerOrPlaneswalkerController') {
        const player = referred.kind === 'player' ? referred.player : controllerOf(state, referred.oid);
        kept.push({ index, effect, target: { kind: 'player', player }, ...retained });
        continue;
      }
      kept.push({ index, effect, target: referred, ...retained });
      continue;
    }
    if (isPluralTargetEffect(effect)) {
      // A plural target slot (`count` or `anyNumber`)
      // is CR 608.2b's partial-survivor case: each chosen member is
      // rechecked on its own, and whichever survive are what the effect
      // applies to. A submitted zero-member choice is legal and resolves with
      // nothing to apply to. A nonempty choice with zero survivors is the
      // ordinary all-targets-illegal fizzle and must retain that reason in the
      // event log.
      const members = entry.multiTargets?.[index] ?? [];
      if (members.length > 0) hadTargets = true;
      const survivors = survivingMultipleTargets(
        state,
        effect,
        members,
        targetingController,
        targetingSource(state, entry),
        entry.multiTargetIncarnations?.[index],
      );
      if (members.length > 0 && survivors.length === 0) {
        illegal.push({ index, reason: 'all chosen targets are no longer legal' });
        continue;
      }
      const allocations = entry.damageAllocations?.[index];
      const survivingAllocations =
        allocations === undefined
          ? undefined
          : members.flatMap((member, memberIndex) => {
              if (!survivors.some((survivor) => sameTarget(survivor, member))) return [];
              const allocation = allocations[memberIndex];
              if (allocation === undefined) {
                throw new Error(`missing damage allocation for plural target ${String(memberIndex)}`);
              }
              return [allocation];
            });
      if (survivors.length > 0) keptTargets = true;
      if (
        !isTargetedFight(effect) &&
        !isTargetedBite(effect) &&
        !(effect.kind === 'moveCounter' && effect.destination === 'otherTargetSameController') &&
        hasTarget(effect) &&
        targetCountOf(effect.target) === 1
      ) {
        kept.push({
          index,
          effect,
          target: survivors[0] ?? null,
          ...retained,
        });
        continue;
      }
      kept.push({
        index,
        effect,
        target: null,
        multiTarget: survivors,
        ...(survivingAllocations === undefined ? {} : { damageAllocation: survivingAllocations }),
        ...retained,
      });
      continue;
    }
    const target = entry.targets[index] ?? null;
    if (target !== null) hadTargets = true;
    if (
      isTargetStillLegal(
        state,
        effect,
        entry.targets,
        index,
        targetingController,
        targetingSource(state, entry),
        entry.targetIncarnations?.[index],
        entry.x,
      )
    ) {
      const priorTarget =
        effect.kind === 'pareto40cSpellAndTriggerActions' &&
        effect.mode === 'putCounterAndForceOtherTargetBlock' &&
        triggerReferentOid === undefined &&
        index > 0
          ? entry.targets[index - 1]
          : undefined;
      const effectiveReferentOid =
        priorTarget !== undefined && priorTarget !== null && priorTarget.kind === 'permanent'
          ? priorTarget.oid
          : triggerReferentOid;
      const targetIncarnation = targetIncarnationOf(state, target);
      kept.push({
        index,
        effect: executableEffect,
        target,
        ...(targetIncarnation === null ? {} : { targetIncarnation }),
        ...(effectiveReferentOid === undefined ? {} : { referentOid: effectiveReferentOid }),
        ...retained,
      });
      if (target !== null) keptTargets = true;
    } else {
      illegal.push({ index, reason: 'target is no longer legal' });
    }
  }
  return { effects: kept, illegal, hadTargets, keptTargets };
}

/** The characteristics a target sees from a spell or ability on the stack. */
function targetingSource(state: GameState, entry: StackEntry): RulesSource {
  if (entry.copiedSpell !== undefined) return entry.copiedSpell.card;
  const sourceOid = entry.ability?.sourceOid;
  if (sourceOid === undefined) return entry.oid;
  const sourceObject = lookupObject(state.objects, sourceOid);
  if (
    sourceObject?.zone === 'battlefield' &&
    (entry.sourceIncarnationAtStackCreation === undefined ||
      (sourceObject.incarnation ?? 0) === entry.sourceIncarnationAtStackCreation)
  ) {
    return sourceOid;
  }
  if (entry.sourceCharacteristics === null) return entry.sourceCard ?? sourceOid;
  return entry.sourceCard === undefined
    ? entry.sourceCharacteristics
    : { ...entry.sourceCharacteristics, name: entry.sourceCard.name };
}

/**
 * Resolves an ability on the stack (CR 608.2m): its effects happen and then it
 * simply ceases to exist. There is no zone move, because an ability on the
 * stack was never in a zone anything else can hold.
 *
 * The printed text is read from the copiable source values retained when the
 * ability joined the stack. The physical card may have changed zones more than
 * once since then, but CR 608.2 resolves this ability incarnation anyway. The
 * case that does nothing is a retained ability with no effects, which is a
 * static; no DSL card can put one on the stack, and the lookup stays total so a
 * malformed entry cannot become a crash.
 *
 * Targets are rechecked here, and both kinds go through the same check for the
 * same reason. A trigger's list was chosen as it was put on the stack (CR
 * 603.3d) and an activation's when the player paid for it (CR 601.2c); CR
 * 608.2b removes the whole ability when every one of those targets has since
 * become illegal — the whole ability, so an instruction on the same ability
 * that named no target is removed with it rather than resolving alone.
 *
 * ## The one place resolution stops
 *
 * A triggered ability's yes/no resolution choice asks its controller here, and
 * the question is asked *after* the target recheck rather than before it. For
 * most abilities this is CR 603.3b's "you may"; Faerie Impostor uses it for the
 * optional return cost before its sacrifice instruction. An ability whose
 * every target has gone is removed by CR 608.2b before its controller is ever
 * asked anything, and asking first would offer a player a choice between two
 * identical futures — a "may" they can only answer wrong.
 *
 * Nothing is emitted at the stop and the entry stays exactly where it is, so
 * the answer resumes the resolution rather than repeating it: `resolveAnswered`
 * below is the same tail this function runs, reached from `reduce.ts` with the
 * answer in hand. That is what keeps `resolutionBegan` at one per resolution.
 */
function resolveAbility(trace: Trace, entry: StackEntry, ability: AbilityOnStack): Trace {
  if (entry.reflexiveDestroy === true) {
    const began = emit(trace, { type: 'resolutionBegan', oid: entry.oid });
    return applyResolution(
      began,
      entry,
      ability,
      planResolution(trace.state, REFLEXIVE_DESTROY_EFFECTS, entry),
    );
  }
  if (entry.commanderTypeScryCount !== undefined) {
    const began = emit(trace, { type: 'resolutionBegan', oid: entry.oid });
    return applyResolution(
      began,
      entry,
      ability,
      planResolution(trace.state, [{ kind: 'scry', count: entry.commanderTypeScryCount }], entry),
    );
  }
  if (entry.vivienSearchLesserMv !== undefined) {
    const began = emit(trace, { type: 'resolutionBegan', oid: entry.oid });
    if (entry.vivienSearchLesserMv <= 0) {
      return popStackEntry(began, entry.oid);
    }
    return applyResolution(
      began,
      entry,
      ability,
      planResolution(
        began.state,
        [
          {
            kind: 'wave22LegacyAction',
            mode: 'delayedNextCreatureCastSearchLesserMv',
            target: { kind: 'noTarget' },
            count: entry.vivienSearchLesserMv,
          },
        ],
        entry,
      ),
    );
  }
  if (entry.delayedZoneChange !== undefined) return resolveDelayedZoneChange(trace, entry);
  if (entry.tokenLinkedExile !== undefined) {
    const popped = popStackEntry(emit(trace, { type: 'resolutionBegan', oid: entry.oid }), entry.oid);
    return returnTokenLinkedExile(popped, entry.tokenLinkedExile);
  }
  if (entry.siegeDefeat === true) return resolveSiegeDefeat(trace, entry, ability);
  if (entry.cascadeManaValue !== undefined) {
    const began = emit(trace, { type: 'resolutionBegan', oid: entry.oid });
    return resolveCascade(
      popStackEntry(began, entry.oid),
      entry.controller,
      ability.sourceOid,
      entry.cascadeManaValue,
      trace.events.length,
    );
  }
  if (entry.miracle !== undefined) {
    const began = emit(trace, { type: 'resolutionBegan', oid: entry.oid });
    return resolveMiracle(popStackEntry(began, entry.oid), entry.miracle, trace.events.length);
  }
  if (entry.bloodthirstGrant !== undefined)
    return resolveBloodthirstGrant(trace, entry, entry.bloodthirstGrant);
  if (entry.livingWeapon === true)
    return resolveTokenAttachEquipment(trace, entry, ability.sourceOid, GERM_TOKEN);
  if (entry.forMirrodin === true)
    return resolveTokenAttachEquipment(trace, entry, ability.sourceOid, FOR_MIRRODIN_REBEL_TOKEN);
  if (entry.jobSelect === true)
    return resolveTokenAttachEquipment(trace, entry, ability.sourceOid, JOB_SELECT_HERO_TOKEN);
  if (entry.bushido !== undefined) return resolveBushido(trace, entry, ability.sourceOid);
  if (entry.flanking !== undefined) return resolveFlanking(trace, entry, ability.sourceOid);
  if (entry.soulshift !== undefined) return resolveSoulshift(trace, entry);
  if (entry.afterlife !== undefined) {
    const popped = popStackEntry(emit(trace, { type: 'resolutionBegan', oid: entry.oid }), entry.oid);
    return resolveAfterlifeDeath(popped, entry.controller, entry.afterlife.count);
  }
  if (entry.mobilize !== undefined) {
    const popped = popStackEntry(emit(trace, { type: 'resolutionBegan', oid: entry.oid }), entry.oid);
    const sourceOid = entry.ability?.sourceOid ?? entry.oid;
    const sourceCard = entry.sourceCard ?? tryObject(popped.state, sourceOid)?.card;
    return sourceCard === undefined
      ? popped
      : resolveMobilizeAttack(popped, sourceOid, sourceCard, entry.controller, entry.mobilize.count);
  }
  if (entry.mentor !== undefined) return resolveMentor(trace, entry, ability.sourceOid);
  if (entry.training !== undefined) return resolveTraining(trace, entry, ability.sourceOid);
  if (entry.recurrence !== undefined) return resolveRecurrence(trace, entry, ability.sourceOid);
  if (entry.suspendTrigger !== undefined) return resolveSuspendTrigger(trace, entry, ability.sourceOid);
  if (entry.evokeSacrifice !== undefined) return resolveEvokeSacrifice(trace, entry, ability.sourceOid);
  if (entry.echoTrigger !== undefined) return resolveEchoTrigger(trace, entry);
  if (entry.cumulativeUpkeepTrigger !== undefined) {
    return resolveCumulativeUpkeepTrigger(trace, entry, ability.sourceOid);
  }
  if (entry.exploitTrigger !== undefined) {
    return resolveExploitTrigger(trace, entry, ability.sourceOid);
  }
  if (entry.partnerWithTrigger !== undefined) {
    return resolvePartnerWithTrigger(trace, entry, ability.sourceOid);
  }
  if (entry.vanishingTrigger !== undefined) return resolveVanishingTrigger(trace, entry, ability.sourceOid);
  if (entry.haunt !== undefined) return resolveHaunt(trace, entry, ability.sourceOid);
  if (entry.evolveEntered !== undefined) {
    const popped = popStackEntry(emit(trace, { type: 'resolutionBegan', oid: entry.oid }), entry.oid);
    const source = tryObject(popped.state, ability.sourceOid);
    if (source?.zone !== 'battlefield' || (source.incarnation ?? 0) !== entry.sourceBattlefieldIncarnation)
      return popped;
    const entered =
      entry.evolveEntered.oid !== undefined ? tryObject(popped.state, entry.evolveEntered.oid) : undefined;
    const comparison =
      entered !== undefined &&
      entered.zone === 'battlefield' &&
      (entered.incarnation ?? 0) === entry.evolveEntered.incarnation
        ? { power: powerOf(popped.state, entered.oid), toughness: toughnessOf(popped.state, entered.oid) }
        : entry.evolveEntered;
    if (!evolveWouldTrigger(popped.state, source.oid, comparison)) return popped;
    return placeCounters(popped, source.oid, 'plusOnePlusOne', 1, entry.controller);
  }
  if (entry.graftEntered !== undefined) {
    const source = tryObject(trace.state, ability.sourceOid);
    const entered = tryObject(trace.state, entry.graftEntered.oid);
    if (
      source?.zone !== 'battlefield' ||
      (source.incarnation ?? 0) !== entry.sourceBattlefieldIncarnation ||
      counterCount(source.counters, 'plusOnePlusOne') <= 0 ||
      entered?.zone !== 'battlefield' ||
      (entered.incarnation ?? 0) !== entry.graftEntered.incarnation
    ) {
      return popStackEntry(emit(trace, { type: 'resolutionBegan', oid: entry.oid }), entry.oid);
    }
    return awaitOptionalTrigger(trace, entry);
  }
  if (entry.renownCount !== undefined) {
    const popped = popStackEntry(emit(trace, { type: 'resolutionBegan', oid: entry.oid }), entry.oid);
    const source = tryObject(popped.state, ability.sourceOid);
    if (
      source?.zone !== 'battlefield' ||
      (source.incarnation ?? 0) !== entry.sourceBattlefieldIncarnation ||
      source.renowned === true
    )
      return popped;
    const counted = placeCounters(popped, source.oid, 'plusOnePlusOne', entry.renownCount, entry.controller);
    return emit(
      withState(
        counted,
        putObject(counted.state, { ...getObject(counted.state, source.oid), renowned: true }),
      ),
      { type: 'becameRenowned', oid: source.oid, count: entry.renownCount },
    );
  }
  if (entry.annihilator !== undefined) {
    const popped = popStackEntry(emit(trace, { type: 'resolutionBegan', oid: entry.oid }), entry.oid);
    const effect: Effect = {
      kind: 'sacrificePermanent',
      count: entry.annihilator.count,
      filter: {},
      target: { kind: 'targetPlayer' },
    };
    return applyResolutionEffects(
      popped,
      ability.sourceOid,
      entry.controller,
      [
        {
          effect,
          target: { kind: 'player', player: entry.annihilator.defendingPlayer },
          ...(entry.sourceIncarnationAtStackCreation === undefined
            ? {}
            : { sourceIncarnationAtStackCreation: entry.sourceIncarnationAtStackCreation }),
        },
      ],
      null,
      null,
    );
  }
  if (entry.afflict !== undefined) {
    const popped = popStackEntry(emit(trace, { type: 'resolutionBegan', oid: entry.oid }), entry.oid);
    const effect: Effect = {
      kind: 'loseLife',
      amount: entry.afflict.count,
      target: { kind: 'targetPlayer' },
    };
    return applyResolutionEffects(
      popped,
      ability.sourceOid,
      entry.controller,
      [
        {
          effect,
          target: { kind: 'player', player: entry.afflict.defendingPlayer },
          ...(entry.sourceIncarnationAtStackCreation === undefined
            ? {}
            : { sourceIncarnationAtStackCreation: entry.sourceIncarnationAtStackCreation }),
        },
      ],
      null,
      null,
    );
  }
  if (entry.ward !== undefined) {
    const pending = stackUnless(trace.state);
    if (pending?.kind !== 'ward') {
      return popStackEntry(emit(trace, { type: 'resolutionBegan', oid: entry.oid }), entry.oid);
    }
    if (stackAwaitingUnless(trace.state) !== null) return awaitUnless(trace, pending.payer);
    return finishWardUnless(trace, pending, false, pending.payer);
  }
  if (entry.delayedCounterPlacement !== undefined) return resolveDelayedCounterPlacement(trace, entry);
  if (entry.delayedTokenDeparture !== undefined) {
    const popped = popStackEntry(emit(trace, { type: 'resolutionBegan', oid: entry.oid }), entry.oid);
    return resolveTokenDeparture(popped, entry.delayedTokenDeparture);
  }
  if (entry.delayedSpellCopy !== undefined) return resolveDelayedSpellCopy(trace, entry);
  if (entry.replicateTrigger !== undefined) return resolveReplicate(trace, entry);
  if (entry.delayedCreatureDeath !== undefined) return resolveDelayedCreatureDeath(trace, entry);
  if (entry.delayedLifeGainLoss !== undefined) {
    const popped = popStackEntry(emit(trace, { type: 'resolutionBegan', oid: entry.oid }), entry.oid);
    const amount = entry.delayedLifeGainLoss.amount;
    if (amount <= 0) return popped;
    return loseLife(popped, opponentOf(entry.controller), amount);
  }
  if (entry.delayedDeathLifeGain !== undefined) {
    const popped = popStackEntry(emit(trace, { type: 'resolutionBegan', oid: entry.oid }), entry.oid);
    const amount = entry.delayedDeathLifeGain.amount;
    if (amount <= 0) return popped;
    return gainLife(popped, entry.controller, amount, false);
  }
  if (entry.delayedRebound !== undefined) {
    const began = emit(trace, { type: 'resolutionBegan', oid: entry.oid });
    return resolveRebound(popStackEntry(began, entry.oid), entry.delayedRebound, trace.events.length);
  }
  if (entry.encodedCipher !== undefined) {
    const began = emit(trace, { type: 'resolutionBegan', oid: entry.oid });
    return resolveCipher(
      popStackEntry(began, entry.oid),
      entry.encodedCipher,
      entry.controller,
      trace.events.length,
    );
  }
  const printed = stackedAbilityAt(trace.state, entry);
  if (
    ability.index === -1 &&
    entry.sourceCard?.keywordAbilities?.some((keyword) => keyword.kind === 'crew') === true
  ) {
    const began = emit(trace, { type: 'resolutionBegan', oid: entry.oid });
    return applyResolution(
      began,
      entry,
      ability,
      planResolution(trace.state, [{ kind: 'becomeArtifactCreatureUntilEndOfTurn' }], entry),
    );
  }
  if (printed !== undefined && isRegenerationAbility(printed)) {
    const began = emit(trace, { type: 'resolutionBegan', oid: entry.oid });
    return createRegenerationShield(popStackEntry(began, entry.oid), ability.sourceOid, entry.controller);
  }
  if (printed !== undefined && isSelfTransformAbility(printed)) {
    if (isOptionalTrigger(printed)) return awaitOptionalTrigger(trace, entry);
    const began = emit(trace, { type: 'resolutionBegan', oid: entry.oid });
    const popped = popStackEntry(began, entry.oid);
    // CR 603.4: the werewolf condition is checked again as the trigger resolves.
    if (printed.kind === 'triggered' && !lastTurnSpellsHold(popped.state, printed)) return popped;
    const resolved =
      printed.effects.length === 0
        ? popped
        : applyResolution(began, entry, ability, planResolution(trace.state, printed.effects, entry));
    return resolved.state.result === null ? transformSourceOf(resolved, entry, ability.sourceOid) : resolved;
  }
  if (printed !== undefined && isCounterTriggeringSpellOrAbilityAbility(printed)) {
    const pending = stackUnless(trace.state);
    if (pending?.kind !== 'counterTriggeringSpellOrAbility') {
      return popStackEntry(emit(trace, { type: 'resolutionBegan', oid: entry.oid }), entry.oid);
    }
    if (stackAwaitingUnless(trace.state) !== null) return awaitUnless(trace, pending.payer);
    return finishCounterUnless(trace, pending, false);
  }
  const modalFirstEffect =
    printed !== undefined && printed.kind === 'activated' && entry.mode !== null && entry.mode !== undefined
      ? printed.modes?.[entry.mode]?.effects[0]
      : undefined;
  const isModalActivatedCounterUnless =
    modalFirstEffect?.kind === 'counterSpell' && modalFirstEffect.unlessCost !== undefined;
  const isTriggeredCounterTargetUnless =
    printed?.kind === 'triggered' &&
    printed.effects.length === 1 &&
    printed.effects[0]?.kind === 'counterSpell' &&
    printed.effects[0].unlessCost !== undefined &&
    !('kind' in printed.effects[0].unlessCost);
  if (
    printed !== undefined &&
    (isCounterTargetSpellUnlessAbility(printed) ||
      isModalActivatedCounterUnless ||
      isTriggeredCounterTargetUnless)
  ) {
    const pending = stackUnless(trace.state);
    if (pending?.kind !== 'counterTargetSpell') {
      return popStackEntry(emit(trace, { type: 'resolutionBegan', oid: entry.oid }), entry.oid);
    }
    if (stackAwaitingUnless(trace.state) !== null) return awaitUnless(trace, pending.payer);
    return finishCounterUnless(trace, pending, false);
  }
  if (printed !== undefined && isSacrificeSelfUnlessControllerPaysAbility(printed)) {
    const pending = stackUnless(trace.state);
    if (pending?.kind !== 'sacrificeSelf') {
      return popStackEntry(emit(trace, { type: 'resolutionBegan', oid: entry.oid }), entry.oid);
    }
    if (stackAwaitingUnless(trace.state) !== null) return awaitUnless(trace, pending.payer);
  }
  if (printed !== undefined && isSacrificeEnchantedPermanentUnlessControllerPaysManaValueAbility(printed)) {
    const pending = stackUnless(trace.state);
    if (pending?.kind !== 'sacrificeEnchantedPermanent') {
      return popStackEntry(emit(trace, { type: 'resolutionBegan', oid: entry.oid }), entry.oid);
    }
    if (stackAwaitingUnless(trace.state) !== null) return awaitUnless(trace, pending.payer);
    return finishSacrificeEnchantedPermanentUnless(trace, pending, false, pending.payer);
  }
  if (printed !== undefined && isReturnAnotherCreatureOrSacrificeSelfAbility(printed)) {
    const candidates = returnAnotherCreatureCandidates(trace.state, ability.sourceOid, entry.controller);
    if (candidates.length > 0) return awaitOptionalTrigger(trace, entry);
  }
  if (printed !== undefined && isOpponentCreatureDiesReturnAbility(printed)) {
    return resolveOpponentCreatureDiesReturn(trace, entry, printed);
  }
  if (printed !== undefined && isReturnOwnedCreatureUnlessOpponentPaysLifeAbility(printed)) {
    const target = entry.targets[0];
    if (
      target?.kind !== 'player' ||
      target.player === entry.controller ||
      !canPlayerBeTargetedBy(trace.state, target.player, entry.controller)
    ) {
      const skipped = emit(trace, {
        type: 'effectSkipped',
        oid: entry.oid,
        index: 0,
        why: 'target is no longer legal',
      });
      return popStackEntry(skipped, entry.oid);
    }
    const pending = stackUnless(trace.state);
    if (pending?.kind !== 'returnOwnedCreatureUnlessOpponentPaysLife') {
      return popStackEntry(emit(trace, { type: 'resolutionBegan', oid: entry.oid }), entry.oid);
    }
    if (stackAwaitingUnless(trace.state) !== null) return awaitUnless(trace, pending.payer);
    return finishReturnOwnedCreatureUnless(trace, pending, false, pending.payer);
  }
  if (printed !== undefined && isSourceLinkedTopFiveExileAbility(printed)) {
    return resolveSourceLinkedTopFiveExile(trace, entry, ability);
  }
  if (printed !== undefined && isSourceLinkedMatchingPlayCompletionAbility(printed)) {
    const matching = matchingSearchCityReferences(trace.state, entry);
    if (matching.length > 0) return awaitOptionalTrigger(trace, entry);
    return resolveSearchCityCompletion(trace, entry, ability, false);
  }
  if (printed !== undefined && isGuildFeudAbility(printed)) {
    const began = emit(trace, { type: 'resolutionBegan', oid: entry.oid });
    const popped = popStackEntry(began, entry.oid);
    const target = entry.targets[0];
    if (
      target?.kind !== 'player' ||
      target.player === entry.controller ||
      !canPlayerBeTargetedBy(trace.state, target.player, entry.controller)
    ) {
      return popped;
    }
    return beginGuildFeudContest(popped, ability.sourceOid, entry.controller, target.player);
  }
  if (
    printed !== undefined &&
    isJaceArchitectAttackDebuffAbility(printed) &&
    entry.sourceCard !== undefined &&
    entry.sourceBattlefieldIncarnation !== undefined &&
    entry.sourceCharacteristics !== null
  ) {
    const popped = popStackEntry(emit(trace, { type: 'resolutionBegan', oid: entry.oid }), entry.oid);
    return withState(
      popped,
      registerAttackDebuff(popped.state, {
        sourceOid: ability.sourceOid,
        sourceBattlefieldIncarnation: entry.sourceBattlefieldIncarnation,
        sourceCard: entry.sourceCard,
        sourceAbilityIndex: ability.index,
        sourceCharacteristics: entry.sourceCharacteristics,
        controller: entry.controller,
        expirySeat: entry.controller,
      }),
    );
  }
  if (printed !== undefined && isJaceArchitectPilesAbility(printed)) {
    const popped = popStackEntry(emit(trace, { type: 'resolutionBegan', oid: entry.oid }), entry.oid);
    return beginJaceArchitectPiles(popped, ability.sourceOid, entry.controller);
  }
  if (printed !== undefined && isJaceArchitectSearchAndCastAbility(printed)) {
    const popped = popStackEntry(emit(trace, { type: 'resolutionBegan', oid: entry.oid }), entry.oid);
    return beginJaceArchitectSearchAndCast(popped, ability.sourceOid, entry.controller);
  }
  if (printed === undefined || !hasAbilityEffects(printed)) {
    return popStackEntry(emit(trace, { type: 'resolutionBegan', oid: entry.oid }), entry.oid);
  }
  const began = emit(trace, { type: 'resolutionBegan', oid: entry.oid });
  // CR 603.4 + CR 702.33g / CR 601.2h: whether a spell was kicked or what colors of mana
  // were spent to cast it is fixed as it was cast and survives via LKI even if the permanent
  // leaves the battlefield before its ETB resolves.
  if (
    printed.kind === 'triggered' &&
    printed.interveningIf !== undefined &&
    printed.interveningIf.kind !== 'sourceKicked' &&
    printed.interveningIf.kind !== 'tributeNotPaid' &&
    printed.interveningIf.kind !== 'manaColorSpent'
  ) {
    const holds =
      printed.interveningIf.kind === 'triggeringPermanentIsCreature'
        ? entry.triggerContext !== null &&
          entry.triggerContext !== undefined &&
          'triggeringCreature' in entry.triggerContext &&
          entry.triggerContext.triggeringCreature !== undefined &&
          hasCardType(trace.state, entry.triggerContext.triggeringCreature, 'creature')
        : conditionHolds(
            {
              state: trace.state,
              battlefield: trace.state.battlefield,
              map: derivedCharacteristics(trace.state),
            },
            printed.interveningIf,
            ability.sourceOid,
            entry.controller,
            entry.sourceBattlefieldIncarnation,
          );
    if (!holds) {
      return popStackEntry(began, entry.oid);
    }
  }
  if (printed.kind === 'triggered' && printed.triggeringPlayerHandAtMost !== undefined) {
    const context = entry.triggerContext;
    const triggeringPlayer =
      context !== null && context !== undefined && 'triggeringPlayer' in context
        ? context.triggeringPlayer
        : undefined;
    if (
      triggeringPlayer === undefined ||
      trace.state.players[triggeringPlayer].hand.length > printed.triggeringPlayerHandAtMost
    ) {
      return popStackEntry(began, entry.oid);
    }
  }
  if (isAttachingAbility(printed)) return resolveAttach(began, entry, ability.sourceOid, printed);

  const plan = planResolution(
    trace.state,
    printed.kind === 'activated'
      ? effectsForActivatedAbility(printed, entry.mode)
      : printed.kind === 'exertOnAttack'
        ? printed.effects
        : effectsForTriggeredAbility(printed, entry.mode),
    entry,
  );
  if (
    (isOptionalTrigger(printed) || (printed.kind === 'exertOnAttack' && printed.optionalTrigger === 'you')) &&
    !fizzled(plan)
  ) {
    return awaitOptionalTrigger(trace, entry);
  }
  return applyResolution(began, entry, ability, plan);
}

/** Exile and link exactly the top five cards available as the entry trigger resolves. */
function resolveSourceLinkedTopFiveExile(trace: Trace, entry: StackEntry, ability: AbilityOnStack): Trace {
  const popped = popStackEntry(emit(trace, { type: 'resolutionBegan', oid: entry.oid }), entry.oid);
  const top = popped.state.players[entry.controller].library.slice(0, 5);
  const exiled = top.reduce((current, oid) => moveObject(current, oid, 'exile'), popped);
  return linkExileToSource(exiled, ability.sourceOid, entry.sourceBattlefieldIncarnation, top);
}

/** Current exile incarnations retained by one matching-play trigger. */
function liveSearchCityReferences(state: GameState, entry: StackEntry): readonly LinkedExileReference[] {
  return (entry.sourceLinkedExile ?? []).filter((reference) => {
    const object = tryObject(state, reference.oid);
    return object?.zone === 'exile' && object.linkedExileId === reference.linkId;
  });
}

function matchingSearchCityReferences(state: GameState, entry: StackEntry): readonly LinkedExileReference[] {
  return liveSearchCityReferences(state, entry);
}

/** Resolve the optional return, then the mandatory empty-link sacrifice and turn grant. */
function resolveSearchCityCompletion(
  trace: Trace,
  entry: StackEntry,
  ability: AbilityOnStack,
  takeMatchingCard: boolean,
): Trace {
  const began = emit(trace, { type: 'resolutionBegan', oid: entry.oid });
  let current = popStackEntry(began, entry.oid);
  const matching = matchingSearchCityReferences(current.state, entry);
  if (takeMatchingCard && matching[0] !== undefined) {
    current = moveLinkedExile(current, [matching[0]], 'hand');
  }
  const source = tryObject(current.state, ability.sourceOid);
  const sameSource =
    source?.zone === 'battlefield' &&
    entry.sourceBattlefieldIncarnation !== undefined &&
    (source.incarnation ?? 0) === entry.sourceBattlefieldIncarnation;
  if (!sameSource) return current;
  const remaining = (source.linkedExile ?? []).filter((reference) => {
    const linked = tryObject(current.state, reference.oid);
    return linked?.zone === 'exile' && linked.linkedExileId === reference.linkId;
  });
  current = withState(
    current,
    putObject(current.state, {
      ...source,
      linkedExile: remaining,
    }),
  );
  if (remaining.length > 0) return current;
  if (controllerOf(current.state, ability.sourceOid) !== entry.controller) return current;
  const sacrificed = sacrificePermanent(current, ability.sourceOid, entry.controller);
  const moved = tryObject(sacrificed.state, ability.sourceOid)?.zone !== 'battlefield';
  if (!moved) return sacrificed;
  const prior = sacrificed.state.extraTurnSequence;
  return withState(sacrificed, {
    ...sacrificed.state,
    extraTurnSequence: {
      queue: [entry.controller, ...(prior?.queue ?? [])],
      resume: prior?.resume ?? opponentOf(sacrificed.state.turn.active),
    },
  });
}

/** Resolves Grave Betrayal's closed death-event bundle into one delayed record. */
function resolveOpponentCreatureDiesReturn(
  trace: Trace,
  entry: StackEntry,
  ability: Extract<Card['abilities'][number], { kind: 'triggered' }>,
): Trace {
  const popped = popStackEntry(emit(trace, { type: 'resolutionBegan', oid: entry.oid }), entry.oid);
  const context = entry.triggerContext;
  if (!isOpponentCreatureDiesReturnAbility(ability) || context?.kind !== 'controlledCreatureDies') {
    return popped;
  }
  const target = tryObject(popped.state, context.triggeringCreature);
  const graveyardIncarnation = context.triggeringCreatureIncarnation + 1;
  const sourceOid = entry.ability?.sourceOid;
  if (
    target === undefined ||
    target.token ||
    target.zone !== 'graveyard' ||
    (target.incarnation ?? 0) !== graveyardIncarnation ||
    entry.sourceCard === undefined ||
    sourceOid === undefined
  ) {
    return popped;
  }
  const id = popped.state.nextId;
  const dueTurn =
    popped.state.turn.step === 'end' || popped.state.turn.step === 'cleanup'
      ? popped.state.turn.number + 1
      : popped.state.turn.number;
  const bundle = ability.opponentCreatureDiesReturnAtNextEndStep;
  const delayed = {
    id,
    sourceOid,
    sourceCard: entry.sourceCard,
    sourceAbilityIndex: entry.ability?.index ?? 0,
    controller: entry.controller,
    targetOid: context.triggeringCreature,
    targetIncarnation: graveyardIncarnation,
    dueTurn,
    from: 'graveyard' as const,
    destination: 'battlefield' as const,
    tapped: false as const,
    under: 'controller' as const,
    counter: bundle.counter,
    count: bundle.count,
    alsoBecomes: bundle.alsoBecomes,
  };
  const scheduled = withState(popped, {
    ...popped.state,
    nextId: id + 1,
    delayedZoneChanges: [...(popped.state.delayedZoneChanges ?? []), delayed],
  });
  return emit(scheduled, {
    type: 'delayedZoneChangeScheduled',
    id,
    source: delayed.sourceOid,
    target: delayed.targetOid,
    targetIncarnation: delayed.targetIncarnation,
    dueTurn,
  });
}

/** Resolves CR 310.11b against the exact Battle incarnation that triggered. */
function resolveSiegeDefeat(trace: Trace, entry: StackEntry, ability: AbilityOnStack): Trace {
  const since = trace.events.length;
  const began = emit(trace, { type: 'resolutionBegan', oid: entry.oid });
  const popped = popStackEntry(began, entry.oid);
  const source = tryObject(popped.state, ability.sourceOid);
  if (
    source?.zone !== 'battlefield' ||
    entry.sourceBattlefieldIncarnation === undefined ||
    (source.incarnation ?? 0) !== entry.sourceBattlefieldIncarnation
  ) {
    return popped;
  }
  const back = source.card.kind === 'battle' ? transformedBackFaceOf(source.card) : null;
  const exiled = moveObject(popped, ability.sourceOid, 'exile');
  if (back === null) return exiled;
  return awaitTransformedFreeCast(
    exiled,
    entry.controller,
    ability.sourceOid,
    back,
    collectTriggers(exiled, since),
  );
}

const GERM_TOKEN: TokenSpec = {
  name: 'Phyrexian Germ',
  power: 0,
  toughness: 0,
  colors: ['B'],
  subtypes: ['Phyrexian', 'Germ'],
  keywords: [],
};

function resolveBloodthirstGrant(
  trace: Trace,
  entry: StackEntry,
  grant: NonNullable<StackEntry['bloodthirstGrant']>,
): Trace {
  const popped = popStackEntry(emit(trace, { type: 'resolutionBegan', oid: entry.oid }), entry.oid);
  const spell = tryObject(popped.state, grant.spell);
  if (spell?.zone !== 'stack') return popped;
  return withState(
    popped,
    putObject(popped.state, { ...spell, gainedBloodthirst: (spell.gainedBloodthirst ?? 0) + grant.count }),
  );
}

function resolveEvokeSacrifice(trace: Trace, entry: StackEntry, sourceOid: ObjectId): Trace {
  const popped = popStackEntry(emit(trace, { type: 'resolutionBegan', oid: entry.oid }), entry.oid);
  const source = tryObject(popped.state, sourceOid);
  if (
    entry.evokeSacrifice === undefined ||
    source?.zone !== 'battlefield' ||
    (source.incarnation ?? 0) !== entry.evokeSacrifice.incarnation
  ) {
    return popped;
  }
  return sacrificePermanent(popped, sourceOid, source.controller);
}

function clearEchoPending(trace: Trace, sourceOid: ObjectId): Trace {
  const obj = tryObject(trace.state, sourceOid);
  if (obj === undefined || obj.echoPending !== true) return trace;
  const updated = { ...obj };
  delete updated.echoPending;
  return withState(trace, putObject(trace.state, updated));
}

function resolveEchoTrigger(trace: Trace, entry: StackEntry): Trace {
  const pending = stackUnless(trace.state);
  if (pending?.kind !== 'echo') {
    return popStackEntry(emit(trace, { type: 'resolutionBegan', oid: entry.oid }), entry.oid);
  }
  if (stackAwaitingUnless(trace.state) !== null) return awaitUnless(trace, pending.payer);
  return finishEchoUnless(trace, pending, false, pending.payer);
}

function finishEchoUnless(
  trace: Trace,
  pending: Extract<TolledStackObject, { readonly kind: 'echo' }>,
  pay: boolean,
  player: PlayerId,
): Trace {
  const cleared = clearEchoPending(trace, pending.sourceOid);
  if (pay) {
    const payment = planPayment(cleared.state, player, pending.cost);
    if (payment === null) throw new Error(`${player} cannot pay echo on ${pending.entry.oid}`);
    const paid = executePayment(cleared, player, pending.cost, payment);
    const recorded = emit(paid, {
      type: 'unlessPaid',
      oid: pending.entry.oid,
      player,
      source: pending.sourceOid,
    });
    return popStackEntry(recorded, pending.entry.oid);
  }
  const popped = popStackEntry(
    emit(cleared, { type: 'resolutionBegan', oid: pending.entry.oid }),
    pending.entry.oid,
  );
  const source = tryObject(popped.state, pending.sourceOid);
  if (source?.zone !== 'battlefield' || (source.incarnation ?? 0) !== pending.incarnation) return popped;
  return sacrificePermanent(popped, pending.sourceOid, source.controller);
}

function resolveCumulativeUpkeepTrigger(trace: Trace, entry: StackEntry, sourceOid: ObjectId): Trace {
  const popped = popStackEntry(emit(trace, { type: 'resolutionBegan', oid: entry.oid }), entry.oid);
  const cu = entry.cumulativeUpkeepTrigger;
  const source = tryObject(popped.state, sourceOid);
  if (cu === undefined || source?.zone !== 'battlefield' || (source.incarnation ?? 0) !== cu.incarnation) {
    return popped;
  }
  // CR 702.24a: first put an age counter on this permanent, then sacrifice it unless paid for each age counter.
  const aged = placeCounters(popped, sourceOid, 'age', 1);
  const afterAge = tryObject(aged.state, sourceOid);
  if (afterAge?.zone !== 'battlefield') return aged;
  const ageCount = counterCount(afterAge.counters, 'age');
  const controller = entry.controller;
  const manaCost = cumulativeUpkeepManaCostForAge(cu.ability, ageCount, aged.state, controller);
  if (manaCost !== undefined && !canPay(aged.state, controller, manaCost)) {
    return sacrificePermanent(aged, sourceOid, controller);
  }
  if (
    cu.ability.payLife !== undefined &&
    aged.state.players[controller].life < cu.ability.payLife * ageCount
  ) {
    return sacrificePermanent(aged, sourceOid, controller);
  }
  return withState(aged, {
    ...withTurn(aged.state, {
      priority: null,
      awaiting: 'resolutionChoice',
      awaitingPlayer: controller,
    }),
    pendingResolutionChoice: {
      sourceOid,
      controller,
      remaining: [],
      x: null,
      objectToGraveyard: null,
      tally: NOTHING_TALLIED,
      deferredTriggers: [],
      player: controller,
      prompt: `Pay cumulative upkeep for ${String(ageCount)} age counter(s) or sacrifice`,
      options: ['pay', 'sacrifice'],
      payload: {
        kind: 'cumulativeUpkeepNonMana',
        sourceIncarnation: cu.incarnation,
        ageCount,
        ability: cu.ability,
      },
    },
  });
}

function resolveExploitTrigger(trace: Trace, entry: StackEntry, sourceOid: ObjectId): Trace {
  const popped = popStackEntry(emit(trace, { type: 'resolutionBegan', oid: entry.oid }), entry.oid);
  const ex = entry.exploitTrigger;
  if (ex === undefined) return popped;
  const controller = entry.controller;
  const creatures = popped.state.battlefield.filter(
    (oid) => controllerOf(popped.state, oid) === controller && isCreatureObject(popped.state, oid),
  );
  if (creatures.length === 0) return popped;
  return withState(popped, {
    ...withTurn(popped.state, {
      priority: null,
      awaiting: 'resolutionChoice',
      awaitingPlayer: controller,
    }),
    pendingResolutionChoice: {
      sourceOid,
      controller,
      remaining: [],
      x: null,
      objectToGraveyard: null,
      tally: NOTHING_TALLIED,
      deferredTriggers: [],
      player: controller,
      prompt: 'Exploit: you may sacrifice a creature',
      options: ['decline', ...creatures.map((id) => `sac:${id}`)],
      payload: {
        kind: 'exploitSacrifice',
        sourceIncarnation: ex.incarnation,
      },
    },
  });
}

function resolvePartnerWithTrigger(trace: Trace, entry: StackEntry, sourceOid: ObjectId): Trace {
  const popped = popStackEntry(emit(trace, { type: 'resolutionBegan', oid: entry.oid }), entry.oid);
  const pw = entry.partnerWithTrigger;
  if (pw === undefined) return popped;
  const controller = entry.controller;
  const matches = popped.state.players[controller].library.filter(
    (cardOid) => tryObject(popped.state, cardOid)?.card.name === pw.partnerWith,
  );
  if (matches.length === 0) return popped;
  return withState(popped, {
    ...withTurn(popped.state, {
      priority: null,
      awaiting: 'resolutionChoice',
      awaitingPlayer: controller,
    }),
    pendingResolutionChoice: {
      sourceOid,
      controller,
      remaining: [],
      x: null,
      objectToGraveyard: null,
      tally: NOTHING_TALLIED,
      deferredTriggers: [],
      player: controller,
      prompt: `Partner with ${pw.partnerWith}: put it into your hand from your library?`,
      options: ['decline', ...matches.map((id) => `take:${id}`)],
      payload: {
        kind: 'partnerWithSearch',
        partnerWith: pw.partnerWith,
        targetPlayer: controller,
      },
    },
  });
}

function resolveVanishingTrigger(trace: Trace, entry: StackEntry, sourceOid: ObjectId): Trace {
  const popped = popStackEntry(emit(trace, { type: 'resolutionBegan', oid: entry.oid }), entry.oid);
  const vt = entry.vanishingTrigger;
  const source = tryObject(popped.state, sourceOid);
  if (vt === undefined || source?.zone !== 'battlefield' || (source.incarnation ?? 0) !== vt.incarnation) {
    return popped;
  }
  if (vt.kind === 'tick') {
    const before = counterCount(source.counters, 'time');
    if (before <= 0) return popped;
    const removed = removeCounters(popped, sourceOid, 'time', 1).trace;
    const remaining = counterCount(getObject(removed.state, sourceOid).counters, 'time');
    return emit(removed, {
      type: 'timeCounterRemoved',
      player: source.controller,
      oid: sourceOid,
      remaining,
    });
  }
  return sacrificePermanent(popped, sourceOid, source.controller);
}

function resolveSuspendTrigger(trace: Trace, entry: StackEntry, sourceOid: ObjectId): Trace {
  const popped = popStackEntry(emit(trace, { type: 'resolutionBegan', oid: entry.oid }), entry.oid);
  const { suspendTrigger } = entry;
  if (suspendTrigger === undefined) return popped;
  if (suspendTrigger.kind === 'tick') return removeTimeCounter(popped, sourceOid, suspendTrigger.incarnation);
  const card = tryObject(popped.state, sourceOid);
  if (
    card?.zone !== 'exile' ||
    (card.incarnation ?? 0) !== suspendTrigger.incarnation ||
    !isCastable(card.card)
  ) {
    return popped;
  }
  return awaitSuspendFreeCast(popped, entry.controller, sourceOid, card.card);
}

function resolveHaunt(trace: Trace, entry: StackEntry, sourceOid: ObjectId): Trace {
  const plan = planResolution(trace.state, HAUNT_TARGET_EFFECTS, entry);
  let current = emit(trace, { type: 'resolutionBegan', oid: entry.oid });
  for (const skipped of plan.illegal) {
    current = emit(current, {
      type: 'effectSkipped',
      oid: entry.oid,
      index: skipped.index,
      why: skipped.reason,
    });
  }
  const popped = popStackEntry(current, entry.oid);
  if (fizzled(plan)) return popped;
  const target = plan.effects[0]?.target;
  const { haunt } = entry;
  const card = tryObject(popped.state, sourceOid);
  if (
    haunt === undefined ||
    target?.kind !== 'permanent' ||
    card?.zone !== 'graveyard' ||
    card.token ||
    (card.incarnation ?? 0) !== haunt.incarnation
  ) {
    return popped;
  }
  const moved = moveObject(popped, sourceOid, 'exile');
  const exiled = tryObject(moved.state, sourceOid);
  const haunted = tryObject(moved.state, target.oid);
  if (exiled?.zone !== 'exile' || haunted?.zone !== 'battlefield') return moved;
  return withState(
    moved,
    putObject(moved.state, {
      ...exiled,
      haunting: { oid: target.oid, incarnation: haunted.incarnation ?? 0 },
    }),
  );
}

function resolveRecurrence(trace: Trace, entry: StackEntry, sourceOid: ObjectId): Trace {
  const popped = popStackEntry(emit(trace, { type: 'resolutionBegan', oid: entry.oid }), entry.oid);
  const { recurrence } = entry;
  const card = tryObject(popped.state, sourceOid);
  if (
    recurrence === undefined ||
    card?.zone !== 'graveyard' ||
    card.token ||
    (card.incarnation ?? 0) !== recurrence.incarnation
  ) {
    return popped;
  }
  return returnToBattlefieldWithCounter(popped, sourceOid, recurrence.counter);
}

function resolveTokenAttachEquipment(
  trace: Trace,
  entry: StackEntry,
  sourceOid: ObjectId,
  tokenSpec: TokenSpec,
): Trace {
  const popped = popStackEntry(emit(trace, { type: 'resolutionBegan', oid: entry.oid }), entry.oid);
  const source = tryObject(popped.state, sourceOid);
  const setCode = source?.card.set.code;
  const from = popped.events.length;
  const created = createToken(popped, entry.controller, tokenSpec, setCode);
  const tokenOid = created.events
    .slice(from)
    .flatMap((event) => (event.type === 'tokenCreated' ? [event.oid] : []))[0];
  if (tokenOid === undefined) return created;
  if (
    source?.zone !== 'battlefield' ||
    entry.sourceBattlefieldIncarnation === undefined ||
    (source.incarnation ?? 0) !== entry.sourceBattlefieldIncarnation
  ) {
    return created;
  }
  return attachEquipmentByEffect(created, sourceOid, tokenOid);
}

/** CR 702.45a: Bushido N gives the creature +N/+N until end of turn. */
function resolveBushido(trace: Trace, entry: StackEntry, sourceOid: ObjectId): Trace {
  const popped = popStackEntry(emit(trace, { type: 'resolutionBegan', oid: entry.oid }), entry.oid);
  const bushido = entry.bushido;
  const source = tryObject(popped.state, sourceOid);
  if (
    bushido === undefined ||
    source?.zone !== 'battlefield' ||
    (source.incarnation ?? 0) !== bushido.incarnation
  ) {
    return popped;
  }
  const id = continuousEffectId(popped.state.nextId);
  return withState(popped, {
    ...popped.state,
    nextId: popped.state.nextId + 1,
    continuous: [
      ...popped.state.continuous,
      {
        id,
        sourceOid,
        timestamp: popped.state.nextId,
        duration: 'endOfTurn',
        enabledWhile: null,
        affects: onlyObject(sourceOid),
        kind: 'ptMod',
        layer: '7c',
        power: bushido.count,
        toughness: bushido.count,
      },
    ],
  });
}

/** CR 702.25a: Flanking gives the blocking creature -1/-1 until end of turn. */
function resolveFlanking(trace: Trace, entry: StackEntry, sourceOid: ObjectId): Trace {
  const popped = popStackEntry(emit(trace, { type: 'resolutionBegan', oid: entry.oid }), entry.oid);
  const flanking = entry.flanking;
  const blocker = flanking === undefined ? undefined : tryObject(popped.state, flanking.blockerOid);
  if (
    flanking === undefined ||
    blocker?.zone !== 'battlefield' ||
    (blocker.incarnation ?? 0) !== flanking.blockerIncarnation
  ) {
    return popped;
  }
  const id = continuousEffectId(popped.state.nextId);
  return withState(popped, {
    ...popped.state,
    nextId: popped.state.nextId + 1,
    continuous: [
      ...popped.state.continuous,
      {
        id,
        sourceOid,
        timestamp: popped.state.nextId,
        duration: 'endOfTurn',
        enabledWhile: null,
        affects: onlyObject(blocker.oid),
        kind: 'ptMod',
        layer: '7c',
        power: -1,
        toughness: -1,
      },
    ],
  });
}

/** CR 702.46a: Soulshift N returns the targeted Spirit card with MV <= N from graveyard to hand. */
function resolveSoulshift(trace: Trace, entry: StackEntry): Trace {
  const soulshift = entry.soulshift;
  if (soulshift === undefined) return popStackEntry(trace, entry.oid);
  const effects: readonly Effect[] = [
    {
      kind: 'returnFromGraveyard',
      destination: 'hand',
      target: {
        kind: 'targetCardInYourGraveyard',
        filter: { subtypes: ['Spirit'], maxManaValue: soulshift.count },
      },
    },
  ];
  const plan = planResolution(trace.state, effects, entry);
  let current = emit(trace, { type: 'resolutionBegan', oid: entry.oid });
  for (const skipped of plan.illegal) {
    current = emit(current, {
      type: 'effectSkipped',
      oid: entry.oid,
      index: skipped.index,
      why: skipped.reason,
    });
  }
  const popped = popStackEntry(current, entry.oid);
  if (fizzled(plan)) return popped;
  const target = plan.effects[0]?.target;
  if (target?.kind !== 'card') return popped;
  const obj = tryObject(popped.state, target.oid);
  if (obj?.zone !== 'graveyard') return popped;
  return moveObject(popped, target.oid, 'hand');
}

/** CR 702.134a: Mentor puts a +1/+1 counter on target attacking creature with lesser power. */
function resolveMentor(trace: Trace, entry: StackEntry, sourceOid: ObjectId): Trace {
  const mentor = entry.mentor;
  if (mentor === undefined) return popStackEntry(trace, entry.oid);
  const effects: readonly Effect[] = [
    {
      kind: 'putCounters',
      counter: 'plusOnePlusOne',
      count: 1,
      target: {
        kind: 'targetCreature',
        excludeSource: true,
        filter: { combat: 'attacking', maxPower: mentor.maxPower },
      },
    },
  ];
  const plan = planResolution(trace.state, effects, entry);
  let current = emit(trace, { type: 'resolutionBegan', oid: entry.oid });
  for (const skipped of plan.illegal) {
    current = emit(current, {
      type: 'effectSkipped',
      oid: entry.oid,
      index: skipped.index,
      why: skipped.reason,
    });
  }
  const popped = popStackEntry(current, entry.oid);
  if (fizzled(plan)) return popped;
  const target = plan.effects[0]?.target;
  if (target?.kind !== 'permanent') return popped;
  const source = tryObject(popped.state, sourceOid);
  const liveSourcePower =
    source?.zone === 'battlefield' && (source.incarnation ?? 0) === mentor.sourceIncarnation
      ? powerOf(popped.state, sourceOid)
      : mentor.maxPower + 1;
  if (powerOf(popped.state, target.oid) >= liveSourcePower) return popped;
  return placeCounters(popped, target.oid, 'plusOnePlusOne', 1);
}

/** CR 702.149a: Training puts a +1/+1 counter on this creature. */
function resolveTraining(trace: Trace, entry: StackEntry, sourceOid: ObjectId): Trace {
  const popped = popStackEntry(emit(trace, { type: 'resolutionBegan', oid: entry.oid }), entry.oid);
  const training = entry.training;
  const source = tryObject(popped.state, sourceOid);
  if (
    training === undefined ||
    source?.zone !== 'battlefield' ||
    (source.incarnation ?? 0) !== training.incarnation
  ) {
    return popped;
  }
  return placeCounters(popped, sourceOid, 'plusOnePlusOne', 1);
}

/** Resolves one source-incarnation-bound delayed counter placement. */
function resolveDelayedCounterPlacement(trace: Trace, entry: StackEntry): Trace {
  const delayed = entry.delayedCounterPlacement;
  if (delayed === undefined) return trace;
  const popped = popStackEntry(emit(trace, { type: 'resolutionBegan', oid: entry.oid }), entry.oid);
  const target = tryObject(popped.state, delayed.targetOid);
  if (target?.zone !== 'battlefield' || (target.incarnation ?? 0) !== delayed.targetIncarnation) {
    return popped;
  }
  return placeCounters(popped, delayed.targetOid, delayed.counter, delayed.count, delayed.controller);
}

/** Resolves a CR 603.7 delayed dies-this-turn trigger independently of its source. */
function resolveDelayedCreatureDeath(trace: Trace, entry: StackEntry): Trace {
  const delayed = entry.delayedCreatureDeath;
  if (delayed === undefined) return trace;
  const popped = popStackEntry(emit(trace, { type: 'resolutionBegan', oid: entry.oid }), entry.oid);
  const since = popped.events.length;
  const run = (effect: Effect, target: Target | null): Trace =>
    applyEffect(
      popped,
      delayed.sourceOid,
      delayed.controller,
      effect,
      target,
      since,
      null,
      NOTHING_TALLIED,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      delayed.sourceCard,
      undefined,
      undefined,
      undefined,
      undefined,
      delayed.sourceAbilityIndex,
      delayed.sourceCard,
    );
  if (delayed.createTokenOnDeath !== undefined) {
    return run(
      {
        kind: 'createToken',
        count: delayed.createTokenOnDeath.count,
        token: tokenSpecFromProfile(delayed.createTokenOnDeath.token),
      },
      null,
    );
  }
  const { delayedEffect, diedController } = delayed;
  switch (delayedEffect.kind) {
    case 'gainLife':
      return run({ kind: 'gainLife', amount: delayedEffect.amount, target: { kind: 'noTarget' } }, null);
    case 'dealDamageToController':
      return run(
        { kind: 'dealDamage', amount: delayedEffect.amount, target: { kind: 'targetPlayer' } },
        { kind: 'player', player: diedController },
      );
    case 'exileControllerGraveyard':
      return run(
        { kind: 'exileGraveyard', target: { kind: 'targetPlayer' } },
        { kind: 'player', player: diedController },
      );
    case 'givePoisonToController':
      return run(
        { kind: 'givePoisonCounters', count: delayedEffect.count, target: { kind: 'targetPlayer' } },
        { kind: 'player', player: diedController },
      );
    case 'returnToOwnersHand': {
      const died = tryObject(popped.state, delayed.watchedOid);
      if (died?.zone === 'graveyard' && !died.token) {
        return moveObject(popped, delayed.watchedOid, 'hand');
      }
      return popped;
    }
  }
}

/** CR 702.56a: copies the replicated spell once for each paid replicate cost. */
function resolveReplicate(trace: Trace, entry: StackEntry): Trace {
  const replicated = entry.replicateTrigger;
  if (replicated === undefined || replicated.copies <= 0) return trace;
  const popped = popStackEntry(emit(trace, { type: 'resolutionBegan', oid: entry.oid }), entry.oid);
  const original = popped.state.stack.find(
    (item) => item.oid === replicated.spellOid && item.ability === null,
  );
  if (original === undefined) return popped;
  const card = spellCard(popped.state, original);
  if (card === null || (card.kind !== 'instant' && card.kind !== 'sorcery')) return popped;
  const hasTargets =
    original.targets.some((target) => target !== null) ||
    Object.values(original.multiTargets ?? {}).some((list) => list.length > 0);
  if (!hasTargets) {
    let current = popped;
    for (let i = 0; i < replicated.copies; i += 1) {
      current = copySpellOnStack(current, replicated.spellOid, {
        targets: original.targets,
        ...(original.multiTargets === undefined ? {} : { multiTargets: original.multiTargets }),
        ...(original.damageAllocations === undefined
          ? {}
          : { damageAllocations: original.damageAllocations }),
        controller: entry.controller,
      });
    }
    return current;
  }
  return awaitSpellTargets(
    popped,
    replicated.spellOid,
    entry.controller,
    replicated.spellOid,
    'copySpell',
    [],
    null,
    null,
    NOTHING_TALLIED,
    [],
    card,
    replicated.copies - 1,
  );
}

/** Resolves a retained next-spell trigger independently of Chandra's survival. */
function resolveDelayedSpellCopy(trace: Trace, entry: StackEntry): Trace {
  const delayed = entry.delayedSpellCopy;
  if (delayed === undefined) return trace;
  const popped = popStackEntry(emit(trace, { type: 'resolutionBegan', oid: entry.oid }), entry.oid);
  const original = tryObject(popped.state, delayed.spellOid);
  if (original?.zone !== 'stack' || (original.card.kind !== 'instant' && original.card.kind !== 'sorcery')) {
    return popped;
  }
  return awaitSpellTargets(
    popped,
    delayed.sourceOid,
    delayed.controller,
    delayed.spellOid,
    'copySpell',
    [],
    null,
    null,
    NOTHING_TALLIED,
    [],
  );
}

/** Resolves one exact delayed exile return independently of its source. */
function resolveDelayedZoneChange(trace: Trace, entry: StackEntry): Trace {
  const delayed = entry.delayedZoneChange;
  if (delayed === undefined) return trace;
  const popped = popStackEntry(emit(trace, { type: 'resolutionBegan', oid: entry.oid }), entry.oid);
  if ('when' in delayed) {
    if (delayed.from === 'battlefield') {
      const obj = tryObject(popped.state, delayed.targetOid);
      if (
        obj === undefined ||
        obj.zone !== 'battlefield' ||
        (obj.incarnation ?? 0) !== delayed.targetIncarnation
      ) {
        return popped;
      }
      return moveObject(popped, delayed.targetOid, delayed.destination);
    }
    if (delayed.from === 'exile') {
      const target = tryObject(popped.state, delayed.targetOid);
      if (
        target === undefined ||
        target.token ||
        target.zone !== 'exile' ||
        (target.incarnation ?? 0) !== delayed.targetIncarnation
      ) {
        return popped;
      }
      const moved = moveObject(popped, delayed.targetOid, 'battlefield', {
        tapped: false,
        controller: target.owner,
      });
      if (delayed.grantHaste !== true) return moved;
      const id = continuousEffectId(moved.state.nextId);
      return withState(moved, {
        ...moved.state,
        nextId: moved.state.nextId + 1,
        continuous: [
          ...moved.state.continuous,
          {
            id,
            kind: 'abilityChange',
            layer: '6',
            affects: objectFilter({ oids: [delayed.targetOid] }),
            addKeywords: ['haste'],
            addKeywordAbilities: [],
            removeKeywords: [],
            removeKeywordAbilities: [],
            addAbilities: [],
            prohibitActivation: false,
            removeAll: false,
            duration: 'whileSubjectRemains',
            timestamp: moved.state.nextId,
            sourceOid: delayed.sourceOid,
            enabledWhile: null,
          },
        ],
      });
    }
    const candidates = [
      { oid: delayed.targetOid, incarnation: delayed.targetIncarnation },
      ...(delayed.extraTargets ?? []),
    ];
    const entries = candidates
      .filter(({ oid, incarnation }) => {
        const obj = tryObject(popped.state, oid);
        return (
          obj !== undefined &&
          !obj.token &&
          obj.zone === delayed.from &&
          (obj.incarnation ?? 0) === incarnation
        );
      })
      .map(({ oid }) => ({ oid, entry: { controller: delayed.controller } }));
    return entries.length === 0 ? popped : moveObjectsToBattlefieldSimultaneously(popped, entries);
  }
  const target = tryObject(popped.state, delayed.targetOid);
  if (
    target === undefined ||
    (delayed.destination === 'battlefield' && target.token) ||
    target.zone !== delayed.from ||
    (target.incarnation ?? 0) !== delayed.targetIncarnation
  ) {
    return popped;
  }
  const moved = moveObject(popped, delayed.targetOid, delayed.destination, {
    tapped: delayed.tapped,
    controller: delayed.under === 'owner' ? target.owner : delayed.controller,
    ...('transformed' in delayed && delayed.transformed === true ? { transformed: true } : {}),
  });
  if (delayed.from === 'exile' || delayed.from === 'battlefield' || !('counter' in delayed)) return moved;
  const arrived = tryObject(moved.state, delayed.targetOid);
  if (arrived?.zone !== 'battlefield' || (arrived.incarnation ?? 0) !== delayed.targetIncarnation + 1) {
    return moved;
  }
  const countered = placeCounters(
    moved,
    delayed.targetOid,
    delayed.counter,
    delayed.count,
    delayed.controller,
  );
  return grantOnGraveyardArrival(countered, delayed.targetOid, delayed.alsoBecomes, delayed.sourceOid);
}

/**
 * CR 608.2b: it had targets, and not one of them is legal any more.
 *
 * The rule is written over the targets rather than over the instructions, and
 * the difference is a whole spell: Solemn Offering's life gain names no target,
 * so a test that asked whether any instruction survived would resolve the gain
 * on a spell the rules never resolve at all.
 */
function fizzled(plan: ResolutionPlan): boolean {
  return plan.hadTargets && !plan.keptTargets;
}

/**
 * Hands the game back so the controller can answer a "you may".
 *
 * `priority` is left exactly as `onPass` set it. A resolution happens with
 * nobody holding priority, and the player who gets it afterwards (CR 117.3b, the
 * active player) is granted it by whoever finishes the resolution — which is
 * `reduce.ts`'s answer handler rather than `onPass`, since `onPass` is returning
 * early with the question outstanding.
 */
function awaitOptionalTrigger(trace: Trace, entry: StackEntry): Trace {
  return withState(
    trace,
    withTurn(trace.state, { awaiting: 'optionalTrigger', awaitingPlayer: entry.controller }),
  );
}

/**
 * The tail of an ability resolution: report the skipped effects, leave the
 * stack, and apply what is left.
 *
 * Split out so an optional trigger that was accepted runs the same code an
 * ordinary one does. A second copy would be a second set of rules about when
 * `effectSkipped` is emitted and when the entry leaves the stack.
 *
 * `entry.x` is passed where a hardcoded `null` used to be. That constant was
 * true for as long as no ability could announce an X, and `mtg-nhyv.17` made it
 * false: Silklash Spider's damage is a `chosenX` amount, `applyEffect` answers
 * one out of the value threaded here, and a `null` reaching it throws rather
 * than deals zero. A trigger still passes `null` and always will, because it
 * has no cost to announce anything against — the field says which, so this line
 * does not have to ask.
 */
function applyResolution(
  trace: Trace,
  entry: StackEntry,
  ability: AbilityOnStack,
  plan: ResolutionPlan,
): Trace {
  const printed = stackedAbilityAt(trace.state, entry);
  let current = trace;
  for (const skipped of plan.illegal) {
    current = emit(current, {
      type: 'effectSkipped',
      oid: entry.oid,
      index: skipped.index,
      why: skipped.reason,
    });
  }
  current = popStackEntry(current, entry.oid);
  // CR 608.2b takes the whole ability, so an instruction that named no target
  // does not happen either. The skips above are already the log of why.
  if (fizzled(plan)) return current;
  if (
    printed !== undefined &&
    isCombatDamageRetaliationAbility(printed) &&
    entry.sourceCard !== undefined &&
    entry.sourceBattlefieldIncarnation !== undefined &&
    entry.sourceCharacteristics !== null
  ) {
    return withState(
      current,
      registerDamageRetaliation(current.state, {
        sourceOid: ability.sourceOid,
        sourceBattlefieldIncarnation: entry.sourceBattlefieldIncarnation,
        sourceCard: entry.sourceCard,
        sourceAbilityIndex: ability.index,
        sourceCharacteristics: entry.sourceCharacteristics,
        controller: entry.controller,
        expirySeat: entry.controller,
      }),
    );
  }
  if (printed !== undefined && isDamageTargetAndCreaturesWithSameNameAbility(printed)) {
    const target = entry.targets[0];
    if (target?.kind !== 'permanent') return current;
    return applyDamageToTargetAndCreaturesWithSameName(
      current,
      ability.sourceOid,
      entry.controller,
      target.oid,
      entry.sourceCard,
      entry.sourceCharacteristics ?? undefined,
      entry.sourceIncarnationAtStackCreation,
    );
  }
  // Where this resolution starts in the event log. An effect that counts what
  // the resolution has already done ("the number of cards exiled this way")
  // reads the span from here, and it is taken after the skips and the pop so
  // that the span holds the effects and nothing else.
  let resolved = applyResolutionEffects(
    current,
    ability.sourceOid,
    entry.controller,
    plan.effects,
    entry.x,
    null,
  );
  if (
    entry.sourceCard?.kind === 'planeswalker' &&
    entry.sourceCard.entryReplacement?.kind === 'createTibaltEmblem' &&
    resolved.state.tibaltEmblemPlayers?.includes(entry.controller) === true
  ) {
    for (const event of resolved.events.slice(current.events.length)) {
      if (event.type !== 'zoneChanged' || event.to !== 'exile') continue;
      const exiledObj = tryObject(resolved.state, event.oid);
      if (exiledObj?.zone !== 'exile') continue;
      resolved = withState(
        resolved,
        putObject(resolved.state, {
          ...exiledObj,
          exilePlayPermission: {
            player: entry.controller,
            turn: null,
            whileExiled: true as const,
            anyColorMana: true as const,
          },
        }),
      );
    }
  }
  const source = tryObject(resolved.state, ability.sourceOid);
  const sameSource =
    source?.zone === 'battlefield' &&
    entry.sourceBattlefieldIncarnation !== undefined &&
    (source.incarnation ?? 0) === entry.sourceBattlefieldIncarnation;
  if (sameSource && printed !== undefined && isControllerDamageRemovesSourceCounterAbility(printed)) {
    resolved = removeCounters(
      resolved,
      ability.sourceOid,
      printed.controllerDamageRemovesSourceCounter.counter,
      1,
    ).trace;
  }
  if (sameSource && printed !== undefined && isPutCounterThenWinAtThresholdAbility(printed)) {
    const clause = printed.putCounterThenWinAtThreshold;
    const currentSource = tryObject(resolved.state, ability.sourceOid);
    if (
      currentSource?.zone === 'battlefield' &&
      counterCount(currentSource.counters, clause.counter) >= clause.atLeast &&
      canPlayerWinGame(resolved.state, entry.controller)
    ) {
      resolved = endGameWith(resolved, entry.controller, opponentOf(entry.controller), 'spellOrAbility');
    }
  }
  return resolved;
}

/**
 * Finishes the resolution of the yes/no trigger choice on top of the stack,
 * with the answer its controller gave.
 *
 * For an ordinary CR 603.3b optional trigger, accepting resolves the ability
 * exactly as a mandatory trigger resolves. Declining removes it and says so:
 * `triggerDeclined` is the record that the ability was on the stack, was
 * answered, and did nothing — a fact no other event in the log carries, and
 * the difference between a declined trigger and a trigger that never fired.
 * Faerie Impostor is the effect-specific exception: accepting banks the return
 * choice, while declining resolves the printed sacrifice.
 *
 * The plan is recomputed rather than carried across the stop, and it cannot have
 * moved: the only action the kernel will accept while this question stands is
 * the answer to it (`validateAction`), so no state change can have happened in
 * between.
 */
export function resolveAnswered(trace: Trace, accept: boolean): Trace {
  const entry = topOfStack(trace.state);
  const ability = entry?.ability;
  if (entry === undefined || ability === undefined || ability === null) return trace;
  const printed = stackedAbilityAt(trace.state, entry);
  if (printed !== undefined && isSourceLinkedMatchingPlayCompletionAbility(printed)) {
    if (entry.ability === null) return trace;
    return resolveSearchCityCompletion(trace, entry, entry.ability, accept);
  }
  if (printed !== undefined && isReturnAnotherCreatureOrSacrificeSelfAbility(printed)) {
    if (!accept) {
      const began = emit(trace, { type: 'resolutionBegan', oid: entry.oid });
      return applyResolution(began, entry, ability, planResolution(trace.state, printed.effects, entry));
    }
    const candidates = returnAnotherCreatureCandidates(trace.state, ability.sourceOid, entry.controller);
    if (candidates.length === 0) throw new Error(`${entry.oid} has no creature to return`);
    const began = emit(trace, { type: 'resolutionBegan', oid: entry.oid });
    const popped = popStackEntry(began, entry.oid);
    return awaitReturnAnotherCreatureChoice(popped, ability.sourceOid, entry.controller, candidates);
  }
  const sourceGone =
    tryObject(trace.state, ability.sourceOid)?.zone !== 'battlefield' ||
    (entry.sourceBattlefieldIncarnation !== undefined &&
      (tryObject(trace.state, ability.sourceOid)?.incarnation ?? 0) !== entry.sourceBattlefieldIncarnation);
  if ((!accept || sourceGone) && printed?.kind === 'triggered' && printed.declinedEffects !== undefined) {
    const began = emit(trace, { type: 'resolutionBegan', oid: entry.oid });
    return applyResolution(
      began,
      entry,
      ability,
      planResolution(trace.state, printed.declinedEffects, entry),
    );
  }
  if (!accept) {
    const declined = emit(trace, {
      type: 'triggerDeclined',
      oid: entry.oid,
      source: ability.sourceOid,
    });
    return popStackEntry(declined, entry.oid);
  }
  let paid = trace;
  let resolvedEntry = entry;
  if (printed !== undefined && isPaidOptionalTrigger(printed)) {
    const cost = printed.optionalControllerPayment.cost;
    if (printed.optionalControllerPayment.payLife !== undefined) {
      paid = loseLife(paid, entry.controller, printed.optionalControllerPayment.payLife);
    }
    if (cost.hasX) {
      let chosenX = 0;
      const baseCost = { ...cost, hasX: false };
      let bestPayment = planPayment(trace.state, entry.controller, baseCost);
      for (let x = 1; x <= 20; x += 1) {
        const candidateCost = { ...baseCost, generic: baseCost.generic + x };
        const candidate = planPayment(trace.state, entry.controller, candidateCost);
        if (candidate === null) break;
        chosenX = x;
        bestPayment = candidate;
      }
      if (bestPayment === null) {
        throw new Error(`${String(entry.controller)} cannot pay ${entry.oid}'s optional X cost`);
      }
      paid = executePayment(
        trace,
        entry.controller,
        { ...baseCost, generic: baseCost.generic + chosenX },
        bestPayment,
      );
      resolvedEntry = { ...entry, x: chosenX };
    } else {
      const payment = planPayment(trace.state, entry.controller, cost);
      if (payment === null)
        throw new Error(`${String(entry.controller)} cannot pay ${entry.oid}'s optional cost`);
      paid = executePayment(trace, entry.controller, cost, payment);
    }
  }
  if (printed?.kind === 'triggered' && printed.optionalControllerDiscard !== undefined) {
    const hand = paid.state.players[entry.controller].hand;
    if (hand.length === 0) {
      return popStackEntry(paid, entry.oid);
    }
    const cardOid = hand[0]!;
    paid = moveObject(paid, cardOid, 'graveyard');
    paid = emit(paid, { type: 'cardsDiscarded', player: entry.controller, oids: [cardOid] });
  }
  if (printed?.kind === 'triggered' && printed.optionalSacrificeSelf === true) {
    const sourceObj = tryObject(paid.state, ability.sourceOid);
    if (sourceObj?.zone !== 'battlefield') {
      return popStackEntry(paid, entry.oid);
    }
    paid = sacrificePermanent(paid, ability.sourceOid, entry.controller);
  }
  const began = emit(paid, { type: 'resolutionBegan', oid: resolvedEntry.oid });
  if (resolvedEntry.graftEntered !== undefined) {
    const popped = popStackEntry(began, resolvedEntry.oid);
    const source = tryObject(popped.state, ability.sourceOid);
    const entered = tryObject(popped.state, resolvedEntry.graftEntered.oid);
    if (
      source?.zone !== 'battlefield' ||
      (source.incarnation ?? 0) !== resolvedEntry.sourceBattlefieldIncarnation ||
      counterCount(source.counters, 'plusOnePlusOne') <= 0 ||
      entered?.zone !== 'battlefield' ||
      (entered.incarnation ?? 0) !== resolvedEntry.graftEntered.incarnation
    ) {
      return popped;
    }
    const removed = removeCounters(popped, source.oid, 'plusOnePlusOne', 1).trace;
    return placeCounters(removed, entered.oid, 'plusOnePlusOne', 1, resolvedEntry.controller);
  }
  if (printed !== undefined && isSelfTransformAbility(printed)) {
    return transformSourceOf(popStackEntry(began, resolvedEntry.oid), resolvedEntry, ability.sourceOid);
  }
  if (printed === undefined || !hasAbilityEffects(printed)) return popStackEntry(began, resolvedEntry.oid);
  // Viashino Racketeer's draw is conditional on actually discarding a card.
  // With an empty hand the discard cost cannot be paid, so accepting the UI's
  // optional branch still resolves the trigger without applying either effect.
  if (
    printed.kind === 'triggered' &&
    isOptionalDiscardThenDrawAbility(printed) &&
    trace.state.players[resolvedEntry.controller].hand.length === 0
  ) {
    return popStackEntry(began, resolvedEntry.oid);
  }
  return applyResolution(
    began,
    resolvedEntry,
    ability,
    planResolution(trace.state, printed.effects, resolvedEntry),
  );
}

/**
 * Resolves an equip ability (CR 702.6b): the source becomes attached to the
 * creature the player chose when they paid for it.
 *
 * The target is rechecked here for the reason every other target is (CR
 * 608.2b): the creature may have died, stopped being a creature or changed
 * hands while the ability waited, and an ability whose only target has become
 * illegal does not resolve. `isLegalHost` is the check the enumeration and
 * `validateActivation` already used, so all three agree by construction.
 *
 * The source is checked too, and that is not the same question: CR 701.3a
 * attaches a *permanent*, so a weapon that left the battlefield in response
 * attaches nothing. The skip is reported as `effectSkipped` at index 0 rather
 * than through a new event, because the attachment is this ability's only slot
 * and a replay reading "skipped, target is no longer legal" is exactly what
 * happened.
 */
function resolveAttach(
  trace: Trace,
  entry: StackEntry,
  sourceOid: ObjectId,
  ability: AttachingAbility,
): Trace {
  // CR 702.151a: Reconfigure unattach resolves with empty targets.
  if (ability.attach.reconfigure === true && entry.targets.length === 0) {
    return unattach(popStackEntry(trace, entry.oid), sourceOid);
  }
  const target = entry.targets[0] ?? null;
  const host = target !== null && target.kind === 'permanent' ? target.oid : null;
  const source = tryObject(trace.state, sourceOid);
  const legal =
    host !== null &&
    source !== undefined &&
    source.zone === 'battlefield' &&
    isLegalHost(trace.state, entry.controller, host, sourceOid);
  if (!legal) {
    const skipped = emit(trace, {
      type: 'effectSkipped',
      oid: entry.oid,
      index: 0,
      why: 'target is no longer legal',
    });
    return popStackEntry(skipped, entry.oid);
  }
  return attachTo(popStackEntry(trace, entry.oid), sourceOid, host, ability);
}

/**
 * Resolves the top object of the stack. Permanent spells enter the
 * battlefield; instants and sorceries apply their effects and go to the
 * graveyard; a triggered ability runs its effects and stops existing.
 *
 * ## The one place a spell's resolution stops
 *
 * A "you may" spell (CR 601.2c) asks its named chooser here, mirroring
 * `resolveAbility`'s optional-trigger stop exactly (see its docblock): the
 * question is asked *after* the target recheck, because a spell whose every
 * target is gone fizzles under CR 608.2b before anyone is asked anything, and
 * `resolutionBegan` is not emitted for the pause — it is emitted once, either
 * here on an unconditional spell or in `resolveMayAnswered` when the answer
 * comes back "yes", so a "you may" spell's resolution starts exactly once
 * however it is answered.
 */
export function resolveTop(trace: Trace): Trace {
  const entry = topOfStack(trace.state);
  if (entry === undefined) return trace;
  if (entry.momirX !== undefined) {
    const popped = popStackEntry(emit(trace, { type: 'resolutionBegan', oid: entry.oid }), entry.oid);
    return resolveMomir(popped, entry.controller, entry.momirX);
  }
  if (entry.jhoiraKind !== undefined) {
    const popped = popStackEntry(emit(trace, { type: 'resolutionBegan', oid: entry.oid }), entry.oid);
    return resolveJhoira(popped, entry.controller, entry.jhoiraKind);
  }
  if (entry.stonehewer !== undefined) {
    const popped = popStackEntry(emit(trace, { type: 'resolutionBegan', oid: entry.oid }), entry.oid);
    return resolveStonehewer(popped, entry.controller, entry.stonehewer);
  }
  if (entry.ability !== null) return resolveAbility(trace, entry, entry.ability);
  const object = entry.copiedSpell === undefined ? getObject(trace.state, entry.oid) : null;
  const card = spellCard(trace.state, entry);
  if (card === null) throw new Error(`spell ${entry.oid} has no card`);

  const isPermanentSpell = isPermanentCard(card);
  if (isPermanentSpell) {
    if (object === null) throw new Error('a copied permanent spell is outside this stack primitive');
    if (isAuraCard(card)) {
      const target = entry.targets[0] ?? null;
      if (card.aura.enchant === 'player' || card.aura.enchant === 'opponent') {
        const legalPlayer =
          target !== null &&
          target.kind === 'player' &&
          (card.aura.enchant !== 'opponent' || target.player !== entry.controller) &&
          canPlayerBeTargetedBy(trace.state, target.player, entry.controller, entry.oid);
        if (!legalPlayer) {
          const fizzledTrace = emit(trace, { type: 'spellFizzled', oid: entry.oid });
          const popped = popStackEntry(fizzledTrace, entry.oid);
          return moveObject(popped, entry.oid, 'graveyard');
        }
        const began = emit(trace, { type: 'resolutionBegan', oid: entry.oid });
        const popped = popStackEntry(began, entry.oid);
        return moveObject(popped, entry.oid, 'battlefield', {
          chosenX: entry.x ?? 0,
          auraHostPlayer: target.player,
        });
      }
      const legal =
        target !== null &&
        target.kind === 'permanent' &&
        (object.bestowed !== true ||
          entry.targetIncarnations?.[0] === undefined ||
          entry.targetIncarnations[0] === (tryObject(trace.state, target.oid)?.incarnation ?? 0)) &&
        isLegalAuraHost(trace.state, card, target.oid, entry.controller) &&
        canBeTargetedBy(trace.state, target.oid, entry.oid, entry.controller);
      if (!legal) {
        if (object.bestowed === true) {
          const creature = withState(trace, putObject(trace.state, withoutBestow(object)));
          const popped = popStackEntry(
            emit(creature, { type: 'resolutionBegan', oid: entry.oid }),
            entry.oid,
          );
          return moveObject(popped, entry.oid, 'battlefield', { chosenX: entry.x ?? 0 });
        }
        const fizzledTrace = emit(trace, { type: 'spellFizzled', oid: entry.oid });
        const popped = popStackEntry(fizzledTrace, entry.oid);
        return moveObject(popped, entry.oid, 'graveyard');
      }
      const began = emit(trace, { type: 'resolutionBegan', oid: entry.oid });
      const popped = popStackEntry(began, entry.oid);
      return moveObject(popped, entry.oid, 'battlefield', {
        chosenX: entry.x ?? 0,
        auraHost: target.oid,
      });
    }
    if (entry.castingCost === 'mutate') {
      const target = entry.targets[0] ?? null;
      const targetObj = target?.kind === 'permanent' ? tryObject(trace.state, target.oid) : undefined;
      const legal =
        target !== null &&
        target.kind === 'permanent' &&
        targetObj !== undefined &&
        targetObj.zone === 'battlefield' &&
        targetObj.owner === entry.controller &&
        (entry.targetIncarnations?.[0] === undefined ||
          entry.targetIncarnations[0] === (targetObj.incarnation ?? 0)) &&
        isCreatureObject(trace.state, target.oid) &&
        !hasSubtype(trace.state, target.oid, 'Human') &&
        canBeTargetedBy(trace.state, target.oid, entry.oid, entry.controller);
      const began = emit(trace, { type: 'resolutionBegan', oid: entry.oid });
      const popped = popStackEntry(began, entry.oid);
      if (!legal || target === null || target.kind !== 'permanent' || targetObj === undefined) {
        // CR 702.140b: if the target of a mutating creature spell is illegal, it resolves as a regular creature.
        return moveObject(popped, entry.oid, 'battlefield', { chosenX: entry.x ?? 0 });
      }
      // CR 702.140c / 725.2: merge the mutating creature over the target permanent, inheriting all abilities underneath.
      const prevHost = getObject(popped.state, target.oid);
      const mergedHost = {
        ...prevHost,
        card: object.card,
        mutatedBaseCard: prevHost.mutatedBaseCard ?? prevHost.card,
        mutatedCards: [...(prevHost.mutatedCards ?? []), prevHost.card],
        mutatedComponentOids: [...(prevHost.mutatedComponentOids ?? []), entry.oid],
      };
      const merged = withState(popped, putObject(popped.state, mergedHost));
      return emit(merged, {
        type: 'creatureMutated',
        oid: target.oid,
        mutatingOid: entry.oid,
        controller: entry.controller,
      });
    }
    const current = popStackEntry(emit(trace, { type: 'resolutionBegan', oid: entry.oid }), entry.oid);
    if (object.buybackPaid === true) {
      return moveObject(current, entry.oid, 'hand');
    }
    let entered = moveObject(current, entry.oid, 'battlefield', {
      chosenX: entry.x ?? 0,
      ...(entry.castingCost === 'disturb' ? { transformed: true as const } : {}),
    });
    if (entry.sourceLinkedExile !== undefined && entry.sourceLinkedExile.length > 0) {
      const bfEntered = tryObject(entered.state, entry.oid);
      if (bfEntered?.zone === 'battlefield') {
        entered = withState(
          entered,
          putObject(entered.state, {
            ...bfEntered,
            linkedExile: [...(bfEntered.linkedExile ?? []), ...entry.sourceLinkedExile],
          }),
        );
      }
    }
    if (object.dashed !== true) {
      return entered;
    }
    const bfObj = tryObject(entered.state, entry.oid);
    if (bfObj?.zone !== 'battlefield') {
      return entered;
    }
    return withState(entered, {
      ...entered.state,
      delayedReturnToHandAtEndStep: [
        ...(entered.state.delayedReturnToHandAtEndStep ?? []),
        { oid: entry.oid, incarnation: bfObj.incarnation ?? 0, fromBattlefield: true },
      ],
    });
  }

  if (entry.castingCost === 'overload') {
    if (card.kind !== 'instant' && card.kind !== 'sorcery') {
      throw new Error('a permanent spell retained an overload profile');
    }
    const began = emit(trace, { type: 'resolutionBegan', oid: entry.oid });
    const popped = popStackEntry(began, entry.oid);
    const overloadedEffects = spellEffectsFor(card, null, 'overload');
    if (!overloadedEffects.some(isOverloadOnlyEffect)) {
      const steps = (overloadedEffects as readonly Effect[]).map((effect, index) => ({
        index,
        effect,
        target: null,
      }));
      return applyResolutionEffects(
        popped,
        entry.oid,
        entry.controller,
        steps,
        entry.x,
        entry.copiedSpell === undefined ? entry.oid : null,
        undefined,
        undefined,
        entry.copiedSpell?.card,
      );
    }
    const applied = applyOverloadEffects(
      popped,
      entry.oid,
      entry.controller,
      overloadedEffects,
      entry.x,
      entry.copiedSpell?.card,
    );
    return entry.copiedSpell === undefined ? finishResolvedSpell(applied, entry.oid) : applied;
  }
  const plan = planResolution(trace.state, resolvingSpellEffects(card, entry), entry);
  if (!fizzled(plan)) {
    if (card.may !== undefined) return awaitMay(trace, mayChooser(card.may, entry.controller));
    const tolled = stackAwaitingUnless(trace.state);
    if (tolled !== null) return awaitUnless(trace, tolled.payer);
  }
  const began = emit(trace, { type: 'resolutionBegan', oid: entry.oid });
  return finishSpellResolution(began, entry, plan);
}

/**
 * The tail of a spell resolution: fizzle outright if every targeted effect's
 * target is gone (CR 608.2b, checked first — a fizzled spell never gets to
 * ask its "you may" either), or report the skipped effects, leave the stack
 * and apply what remains.
 *
 * Split out so a "you may" spell that was accepted (`resolveMayAnswered`)
 * runs the same code an unconditional spell does, the reason
 * `applyResolution` is split out from `resolveAbility` for abilities.
 */
function finishSpellResolution(trace: Trace, entry: StackEntry, plan: ResolutionPlan): Trace {
  const isCopy = entry.copiedSpell !== undefined;
  if (fizzled(plan)) {
    const declared = emit(trace, { type: 'spellFizzled', oid: entry.oid });
    const popped = popStackEntry(declared, entry.oid);
    return isCopy ? popped : moveObject(popped, entry.oid, 'graveyard');
  }
  let current = trace;
  for (const skipped of plan.illegal) {
    current = emit(current, {
      type: 'effectSkipped',
      oid: entry.oid,
      index: skipped.index,
      why: skipped.reason,
    });
  }
  // The spell leaves the stack before its effects run, so a spell that copies
  // or counts the stack sees the same thing the rules say it sees.
  current = popStackEntry(current, entry.oid);
  // CR 702.131b: spell with ascend checks 10+ permanents as it resolves before its other instructions.
  const resolvingCard = entry.copiedSpell?.card ?? tryObject(current.state, entry.oid)?.card;
  if (
    resolvingCard?.keywordAbilities?.some((kw) => kw.kind === 'ascend') === true &&
    current.state.citysBlessing?.includes(entry.controller) !== true
  ) {
    const controlledCount = current.state.battlefield.filter(
      (oid) => controllerOf(current.state, oid) === entry.controller,
    ).length;
    if (controlledCount >= 10) {
      current = withState(current, {
        ...current.state,
        citysBlessing: [...(current.state.citysBlessing ?? []), entry.controller],
      });
    }
  }
  return applyResolutionEffects(
    current,
    entry.oid,
    entry.controller,
    plan.effects,
    entry.x,
    isCopy ? null : entry.oid,
    undefined,
    undefined,
    entry.copiedSpell?.card,
  );
}

/**
 * Hands the game back so the named chooser can answer a spell's "you may".
 * `awaitOptionalTrigger`'s shape, for a spell rather than a triggered
 * ability — see that function's docblock for why `priority` is left alone.
 *
 * Takes the chooser directly rather than an entry to read `controller` off
 * of, unlike `awaitOptionalTrigger`: CR 601.2c's chooser is not always the
 * spell's controller (an opponent-choice card asks the opponent), so the
 * caller has already resolved `card.may` through `mayChooser` by the time
 * this runs, and there is nothing left here to derive from the entry itself.
 */
function awaitMay(trace: Trace, chooser: PlayerId): Trace {
  return withState(trace, withTurn(trace.state, { awaiting: 'may', awaitingPlayer: chooser }));
}

/**
 * Hands the game back so the player a spell is aimed at can answer its toll
 * (CR 118.8). `awaitMay`'s shape, and it takes the payer for `awaitMay`'s
 * reason one step further: the seat is not on the card at all, it is read off
 * the entry's targets, so the caller has already resolved it through
 * `spellAwaitingUnless` and there is nothing here left to derive.
 */
function awaitUnless(trace: Trace, payer: PlayerId): Trace {
  return withState(trace, withTurn(trace.state, { awaiting: 'unless', awaitingPlayer: payer }));
}

/**
 * Finishes the resolution of the "you may" spell on top of the stack, with
 * the answer its chooser gave (CR 601.2c). Mirrors `resolveAnswered` exactly,
 * for a spell rather than a triggered ability: declining pops it with a
 * record that it was asked and said no (`spellDeclined`) and sends it to the
 * graveyard — a spell, unlike an ability, was always a card in a zone, so
 * unlike `triggerDeclined` this has a zone to move to. Accepting resolves it
 * exactly as an unconditional spell resolves. Both arms read the card and the
 * departure zone past `entry.copiedSpell` first, for `resolveTop`'s reason: a
 * copy has no object in the table and no graveyard to be sent to.
 *
 * `player` is passed in rather than recomputed, because it was already
 * validated against the pending decision's chooser before this is called
 * (`validateAction`'s generic `decision.player !== action.player` guard); a
 * second `mayChooser` call here would only recompute a fact already checked.
 *
 * The plan is recomputed rather than carried across the stop, and it cannot
 * have moved, for the reason `resolveAnswered` gives: the only action the
 * kernel will accept while this question stands is the answer to it.
 */
export function resolveMayAnswered(trace: Trace, player: PlayerId, accept: boolean): Trace {
  const entry = topOfStack(trace.state);
  if (entry === undefined) return trace;
  if (!accept) {
    const declined = emit(trace, { type: 'spellDeclined', oid: entry.oid, player });
    const popped = popStackEntry(declined, entry.oid);
    return entry.copiedSpell === undefined ? finishResolvedSpell(popped, entry.oid) : popped;
  }
  const card = spellCard(trace.state, entry);
  if (card === null) throw new Error(`spell ${entry.oid} has no card`);
  const began = emit(trace, { type: 'resolutionBegan', oid: entry.oid });
  const plan = planResolution(trace.state, resolvingSpellEffects(card, entry), entry);
  return finishSpellResolution(began, entry, plan);
}

/**
 * Finishes the resolution of the tolled spell or triggered ability on top of
 * the stack, with the answer its payer gave (CR 118.8).
 *
 * `resolveMayAnswered`'s shape, and the two answers land the two ways that
 * function's do. Declining runs the spell exactly as an untolled spell runs,
 * which is the whole point of the clause: the toll bought nothing, so the
 * printed effect happens. Paying charges the mana, records `unlessPaid` and
 * sends the card to the graveyard without a `resolutionBegan` — the same
 * choice `resolveMayAnswered` makes for a declined "you may", and for the same
 * reason: `resolutionBegan` is the marker that a spell's effects are about to
 * run, and here they are not.
 *
 * The plan and the payer are both recomputed rather than carried across the
 * stop. `resolveMayAnswered`'s reason covers the plan (the only action the
 * kernel accepts while the question stands is the answer to it), and the payer
 * needs it more, not less: `validateUnless` re-derives the same seat from the
 * same board, so an agent holding a stale decision cannot pay a toll on behalf
 * of a player who is no longer the one being charged.
 *
 * A payment plan that comes back `null` throws rather than silently resolving
 * the stack object. `stackAwaitingUnless` refuses to ask a player who cannot
 * pay, and
 * nothing between the question and the answer can change what they can pay, so
 * a `null` here is a broken invariant and not a player who ran out of mana.
 */
export function resolveUnlessAnswered(trace: Trace, player: PlayerId, pay: boolean): Trace {
  const pending = stackUnless(trace.state);
  if (pending === null) return trace;
  if (pending.kind === 'ward') {
    return finishWardUnless(trace, pending, pay, player);
  }
  if (pending.kind === 'counterTriggeringSpellOrAbility' || pending.kind === 'counterTargetSpell') {
    return finishCounterUnless(trace, pending, pay, player);
  }
  if (pending.kind === 'echo') {
    return finishEchoUnless(trace, pending, pay, player);
  }
  if (pending.kind === 'sacrificeSelf') {
    return finishSacrificeSelfUnless(trace, pending, pay, player);
  }
  if (pending.kind === 'sacrificeEnchantedPermanent') {
    return finishSacrificeEnchantedPermanentUnless(trace, pending, pay, player);
  }
  if (pending.kind === 'returnOwnedCreatureUnlessOpponentPaysLife') {
    return finishReturnOwnedCreatureUnless(trace, pending, pay, player);
  }
  const entry = pending.entry;
  // `entry.copiedSpell` first, for `resolveTop`'s reason: a copied spell has no
  // object in the table, and a copy prints the toll the original printed.
  const card = spellCard(trace.state, entry);
  if (card === null) throw new Error(`spell ${entry.oid} has no card`);
  if (!pay) {
    const began = emit(trace, { type: 'resolutionBegan', oid: entry.oid });
    const plan = planResolution(trace.state, resolvingSpellEffects(card, entry), entry);
    return finishSpellResolution(began, entry, plan);
  }
  const payment = planPayment(trace.state, player, pending.cost);
  if (payment === null) throw new Error(`${player} cannot pay the toll on ${entry.oid}`);
  const paid = executePayment(trace, player, pending.cost, payment);
  const recorded = emit(paid, { type: 'unlessPaid', oid: entry.oid, player });
  const selected = resolvingSpellEffects(card, entry);
  const counterFollowUp =
    selected.length === 1 &&
    selected[0]?.kind === 'counterSpell' &&
    selected[0].controllerDiscards !== undefined
      ? selected[0].controllerDiscards
      : undefined;
  if (counterFollowUp !== undefined) {
    return finishSpellResolution(recorded, entry, {
      effects: [
        {
          index: 0,
          effect: { kind: 'discardCards', count: counterFollowUp, target: { kind: 'targetPlayer' } },
          target: { kind: 'player', player },
        },
      ],
      illegal: [],
      hadTargets: true,
      keptTargets: true,
    });
  }
  const followUpDamage =
    selected.length === 1 &&
    selected[0]?.kind === 'counterSpell' &&
    selected[0].dealXDamageToController === true &&
    (entry.x ?? 0) > 0
      ? applyDamage(recorded, [
          {
            sourceOid: entry.oid,
            controller: entry.controller,
            recipient: { kind: 'player', player },
            amount: entry.x ?? 0,
            deathtouch: false,
            lifelink: false,
            combat: false,
            preventable: true,
            sourceCard: card,
          },
        ])
      : recorded;
  const remaining = selected.slice(1);
  if (remaining.length > 0) {
    const began = emit(followUpDamage, { type: 'resolutionBegan', oid: entry.oid });
    const plan = planResolution(began.state, remaining, { ...entry, targets: entry.targets.slice(1) });
    return finishSpellResolution(began, entry, plan);
  }
  const popped = popStackEntry(followUpDamage, entry.oid);
  // A copy is not a card and has no graveyard to go to; it ceases to exist
  // where a real spell is moved (CR 707.10).
  return entry.copiedSpell === undefined ? finishResolvedSpell(popped, entry.oid) : popped;
}

/** Resolves Athreos's owned-creature return trigger after the targeted opponent answers. */
function finishReturnOwnedCreatureUnless(
  trace: Trace,
  pending: Extract<TolledStackObject, { readonly kind: 'returnOwnedCreatureUnlessOpponentPaysLife' }>,
  pay: boolean,
  player: PlayerId,
): Trace {
  const source = pending.entry.ability?.sourceOid;
  if (source === undefined) throw new Error(`${pending.entry.oid} is not a triggered ability`);
  if (pay) {
    const paid = loseLife(trace, player, pending.lifeCost);
    const recorded = emit(paid, {
      type: 'unlessPaid',
      oid: pending.entry.oid,
      player,
      source,
    });
    return popStackEntry(recorded, pending.entry.oid);
  }
  const began = emit(trace, { type: 'resolutionBegan', oid: pending.entry.oid });
  const popped = popStackEntry(began, pending.entry.oid);
  const returning = tryObject(popped.state, pending.returningOid);
  if (
    returning === undefined ||
    returning.token ||
    returning.zone !== 'graveyard' ||
    (returning.incarnation ?? 0) !== pending.returningGraveyardIncarnation
  ) {
    return popped;
  }
  return moveObject(popped, pending.returningOid, 'hand');
}

/** Resolves Transguild Promenade's retained trigger after its controller answers. */
function finishSacrificeSelfUnless(
  trace: Trace,
  pending: Extract<TolledStackObject, { readonly kind: 'sacrificeSelf' }>,
  pay: boolean,
  player: PlayerId,
): Trace {
  const source = pending.entry.ability?.sourceOid;
  if (source === undefined) throw new Error(`${pending.entry.oid} is not a triggered ability`);
  if (pay) {
    const payment = planPayment(trace.state, player, pending.cost);
    if (payment === null) throw new Error(`${player} cannot pay the toll on ${pending.entry.oid}`);
    const paid = executePayment(trace, player, pending.cost, payment);
    const recorded = emit(paid, {
      type: 'unlessPaid',
      oid: pending.entry.oid,
      player,
      source,
    });
    return popStackEntry(recorded, pending.entry.oid);
  }
  const began = emit(trace, { type: 'resolutionBegan', oid: pending.entry.oid });
  const plan = planResolution(trace.state, pending.ability.effects, pending.entry);
  return applyResolution(began, pending.entry, pending.entry.ability!, plan);
}

/** Resolves Soul Tithe's dynamic payment or sacrifices its retained live host. */
function finishSacrificeEnchantedPermanentUnless(
  trace: Trace,
  pending: Extract<TolledStackObject, { readonly kind: 'sacrificeEnchantedPermanent' }>,
  pay: boolean,
  player: PlayerId,
): Trace {
  const source = pending.entry.ability?.sourceOid;
  if (source === undefined) throw new Error(`${pending.entry.oid} is not a triggered ability`);
  if (pay) {
    const payment = planPayment(trace.state, player, pending.cost);
    if (payment === null) throw new Error(`${player} cannot pay the toll on ${pending.entry.oid}`);
    const paid = executePayment(trace, player, pending.cost, payment);
    return popStackEntry(
      emit(paid, { type: 'unlessPaid', oid: pending.entry.oid, player, source }),
      pending.entry.oid,
    );
  }
  const began = emit(trace, { type: 'resolutionBegan', oid: pending.entry.oid });
  const popped = popStackEntry(began, pending.entry.oid);
  const host = tryObject(popped.state, pending.permanent);
  return host?.zone === 'battlefield' && controllerOf(popped.state, pending.permanent) === player
    ? sacrificePermanent(popped, pending.permanent, player)
    : popped;
}

type CounterTriggerUnless = Extract<
  TolledStackObject,
  { readonly kind: 'counterTriggeringSpellOrAbility' | 'counterTargetSpell' }
>;

/** Resolves a CR 702.21a Ward trigger after an answer or automatic decline. */
function finishWardUnless(
  trace: Trace,
  pending: Extract<TolledStackObject, { readonly kind: 'ward' }>,
  pay: boolean,
  player: PlayerId,
): Trace {
  const source = pending.entry.ability?.sourceOid;
  if (source === undefined) throw new Error(`${pending.entry.oid} is not a triggered ability`);
  if (pay) {
    let current = trace;
    if (manaValue(pending.cost) > 0) {
      const payment = planPayment(current.state, player, pending.cost);
      if (payment === null) throw new Error(`${player} cannot pay the ward cost on ${pending.entry.oid}`);
      current = executePayment(current, player, pending.cost, payment);
    }
    if (pending.lifeCost > 0) {
      current = loseLife(current, player, pending.lifeCost);
    }
    if (pending.sacrificePermanent !== undefined) {
      const { kind, count } = pending.sacrificePermanent;
      const matches = current.state.battlefield
        .filter((oid) => {
          if (controllerOf(current.state, oid) !== player) return false;
          if (kind === 'permanent') return true;
          if (kind === 'nonlandPermanent') return !hasCardType(current.state, oid, 'land');
          if (kind === 'creature') return hasCardType(current.state, oid, 'creature');
          return characteristicsOf(current.state, oid).subtypes.includes('Food');
        })
        .slice(0, count);
      for (const permOid of matches) {
        current = sacrificePermanent(current, permOid, player);
      }
    }
    const recorded = emit(current, {
      type: 'unlessPaid',
      oid: pending.entry.oid,
      player,
      source,
    });
    const popped = popStackEntry(recorded, pending.entry.oid);
    if (pending.discardCards > 0) {
      const effect: Effect = {
        kind: 'discardCards',
        count: pending.discardCards,
        target: { kind: 'targetPlayer' },
      };
      return applyResolutionEffects(
        popped,
        source,
        pending.entry.controller,
        [{ effect, target: { kind: 'player', player } }],
        null,
        null,
      );
    }
    return popped;
  }
  const began = emit(trace, { type: 'resolutionBegan', oid: pending.entry.oid });
  const resolved = popStackEntry(began, pending.entry.oid);
  return counterStackEntry(resolved, pending.triggeringEntry.oid, source);
}

/** Resolves a retained-stack-object toll after an answer or automatic decline. */
function finishCounterUnless(
  trace: Trace,
  pending: CounterTriggerUnless,
  pay: boolean,
  player: PlayerId = pending.payer,
): Trace {
  if (pay) {
    const payment = planPayment(trace.state, player, pending.cost);
    if (payment === null) throw new Error(`${player} cannot pay the toll on ${pending.entry.oid}`);
    const paid = executePayment(trace, player, pending.cost, payment);
    const source = pending.entry.ability?.sourceOid;
    if (source === undefined) throw new Error(`${pending.entry.oid} is not a triggered ability`);
    const recorded = emit(paid, {
      type: 'unlessPaid',
      oid: pending.entry.oid,
      player,
      source,
    });
    const popped = popStackEntry(recorded, pending.entry.oid);
    if (pending.kind === 'counterTriggeringSpellOrAbility' && (pending.discardCards ?? 0) > 0) {
      const effect: Effect = {
        kind: 'discardCards',
        count: pending.discardCards!,
        target: { kind: 'targetPlayer' },
      };
      return applyResolutionEffects(
        popped,
        source,
        pending.entry.controller,
        [{ effect, target: { kind: 'player', player } }],
        null,
        null,
      );
    }
    return popped;
  }
  const began = emit(trace, { type: 'resolutionBegan', oid: pending.entry.oid });
  const resolved = popStackEntry(began, pending.entry.oid);
  const source = pending.entry.ability?.sourceOid;
  if (source === undefined) throw new Error(`${pending.entry.oid} is not a triggered ability`);
  const target =
    pending.kind === 'counterTriggeringSpellOrAbility' ? pending.triggeringEntry : pending.targetEntry;
  return counterStackEntry(resolved, target.oid, source);
}

/**
 * Removes an entry from the stack list. The object keeps `zone: 'stack'` until
 * `moveObject` places it, so the move still reports the right origin zone.
 */
function popStackEntry(trace: Trace, oid: ObjectId): Trace {
  const removed = trace.state.stack.find((entry) => entry.oid === oid);
  const withoutEntry: GameState = {
    ...trace.state,
    stack: trace.state.stack.filter((entry) => entry.oid !== oid),
  };
  const state =
    removed?.siegeDefeat === true && removed.ability !== null
      ? clearSiegeDefeatPending(withoutEntry, removed.ability.sourceOid, removed.sourceBattlefieldIncarnation)
      : withoutEntry;
  return withState(trace, state);
}

/** One more successfully cast spell for `player` this turn. */
function withSpellCast(
  counts: readonly [number, number] | undefined,
  player: PlayerId,
): readonly [number, number] {
  const [first, second] = counts ?? [0, 0];
  return player === 0 ? [first + 1, second] : [first, second + 1];
}

function resolvingSpellEffects(card: Card, entry: StackEntry): readonly Effect[] {
  const ordinary = spellEffectsFor(card, entry.mode, 'ordinary', entry.kicked);
  const kicked =
    entry.kicked !== undefined &&
    (card.kind === 'instant' || card.kind === 'sorcery') &&
    card.kickedEffects !== undefined &&
    !card.kickedEffects.some((effect) => effectChoosesTarget(effect))
      ? card.kickedEffects
      : [];
  const base = kicked.length === 0 ? ordinary : [...ordinary, ...kicked];
  return entry.splicedEffects === undefined || entry.splicedEffects.length === 0
    ? base
    : [...base, ...entry.splicedEffects];
}
