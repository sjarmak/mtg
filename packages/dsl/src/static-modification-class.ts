/**
 * Which of `StaticModificationSchema`'s three machines a record belongs to.
 *
 * `STATIC_MODIFICATION_KINDS` carries three unrelated machines under one
 * union: six members the layer system applies (CR 613), four the replacement
 * system applies (CR 614 — an event is rewritten before it happens and never
 * touches a characteristic), and eleven the combat-legality machine
 * applies (CR 508/509 — a restriction or requirement on which attack- and
 * block-declarations are legal, which is neither a characteristic change nor
 * an event rewrite). Four consumers have to split on that difference and none
 * of them can read it off the record's shape: `@mtg/kernel`'s
 * `effectForModification` builds a `ContinuousEffect` and has nothing to
 * build for a replacement or a combat restriction,
 * `static-replacements.ts`'s `replacementsForAbility` registers a
 * `ReplacementEffect` and must not be handed a combat kind either,
 * `oracle.ts`'s `renderStaticAbility` prints a different sentence shape per
 * class, and `validate/abilities.ts`'s `checkStaticScope` holds a rule about
 * creature characteristics that neither a replacement nor a combat
 * restriction is about.
 *
 * Written as a total switch rather than a boolean predicate over one member
 * name, for the reason every other table in this package is total: a
 * further modification kind should stop the compiler and make somebody say
 * which machine runs it. `kind !== 'doubleDamage'` would answer that
 * question by default, and the default is the layer walk, which would then
 * be handed a record it cannot turn into a continuous effect.
 */
import type {
  AttachModification,
  CombatModification,
  DamagePreventionModification,
  TransformModification,
  UntapModification,
} from './ability-shape';
import type { LayeredStaticModification, StaticModification } from './abilities';
import { assertNever } from './vocabulary';

export type StaticModificationClass =
  'layered' | 'replacement' | 'combat' | 'damagePrevention' | 'transform' | 'untap';

/**
 * `StaticModification` narrowed to the CR 614 replacement kinds, named so
 * a function that only prints or only registers replacements can say so in
 * its signature. Written as the complement of the other two classes rather
 * than as its own list, because the three must partition `StaticModification`
 * exactly and a second hand-written list is a second place for that to stop
 * being true.
 */
export type ReplacementStaticModification = Exclude<
  StaticModification,
  | LayeredStaticModification
  | CombatModification
  | DamagePreventionModification
  | TransformModification
  | UntapModification
>;

export function classifyStaticModification(modification: StaticModification): StaticModificationClass {
  switch (modification.kind) {
    case 'statBonus':
    case 'grantKeyword':
    case 'loseAndCantHaveKeyword':
    case 'grantKeywordAbilities':
    case 'grantTriggeredAbility':
    case 'grantActivatedAbility':
    case 'grantAnyColorManaAbility':
    case 'grantManaAbility':
    case 'definePt':
    case 'statBonusPer':
    case 'statBonusPerColor':
    case 'addSubtype':
    case 'addChosenCreatureType':
    case 'addCardType':
    case 'addChosenBasicLandType':
    case 'grantKeywordToCombatPartners':
    case 'removeKeywordAbility':
    case 'statBonusFromLinkedExile':
    case 'statBonusOfChosenColor':
    case 'becomesArtifactCreature':
    case 'notACreature':
    case 'statBonusPerSharedCreatureType':
    case 'gainActivatedAbilitiesOfOtherCreaturesWithCounter':
    case 'addColorsAndCreatureType':
    case 'hasActivatedAbilitiesOfExiledCreatureCards':
    case 'mayChooseNotToUntap':
    case 'gainsActivatedAbilitiesFromAllGraveyardCreatures':
    case 'landsWithCounterAreCreatures':
    case 'becomesBasicLandType':
    case 'grantSacrificeSourceDamageAbility':
    case 'animateOtherNonAuraEnchantments':
    case 'eachLegendaryCreatureGetsBonusPerOther':
    case 'protectionFromChosenColor':
    case 'dynamicSelfStatBonus':
    case 'animateSelfDuringYourTurn':
    case 'copyLinkedExileCreatureStatsAndTypesKeepingSubtype':
      return 'layered';
    case 'doubleDamage':
    case 'doubleLifeGain':
    case 'doublePlusOnePlusOneCountersOnCreaturesYouControl':
    case 'addCountersOnControlledPermanents':
    case 'addCountersOnYou':
    case 'damageCannotReduceControllerLifeBelow':
    case 'discardedByOpponentEntersBattlefield':
    case 'creaturesYouControlEnterWithPlusOnePlusOneCounterFromGraveyard':
    case 'otherCreaturesYouControlEnterWithCountersEqualToPower':
    case 'preventDamageToSelfAndRemoveCounters':
    case 'preventDamageToYouFromOpponentSources':
    case 'preventDamageToYouFromCreatures':
    case 'addDamageFromControlledSources':
    case 'shuffleIntoLibraryInsteadOfGraveyard':
    case 'cantHaveCounters':
    case 'preventDamagePutMinusOneCounters':
    case 'selfDamageCantBePrevented':
    case 'doubleDamageToOpponentsAndPreventHalfToYou':
    case 'preventCombatDamageToSelfAndExileTopLibrary':
    case 'exileInsteadOfDying':
    case 'preventDamageToYouAndCreaturesYouControl':
    case 'opponentsCreaturesEnterTapped':
    case 'ifSelfWouldDiePutOnBottomOfLibrary':
    case 'creaturesYouControlEnterAsCopyOfSelf':
    case 'subtypeCombatDamageToPlayerMillsInstead':
    case 'addLifeGain':
    case 'creaturesDamagedBySelfExileIfDie':
    case 'preventNoncombatDamageToOtherControlledCreatures':
    case 'preventDamageFromBlockedCreatures':
    case 'redirectAllDamageFromControllerToSelf':
    case 'exileNoncastNontokenCreatures':
    case 'preventAllDamageToSelfDuringYourTurn':
    case 'halveAllDamageRoundedDown':
    case 'preventDamageToControlledCreaturesFromControlledSources':
    case 'preventDamageFromSelfToRedCreatures':
    case 'damageToSelfBecomesPlusOneCounters':
    case 'selfCombatDamageToPlayerCountersAndMill':
      return 'replacement';
    case 'hasActivatedAbilitiesOfLinkedExile':
    case 'eachLandGetsPlusTwoWhileCreature':
    case 'enchantedFlameKinBuff':
    case 'hellbentGobhobblerBuff':
    case 'characteristicAllColors':
      return 'layered';
    case 'cantAttack':
    case 'cantBlock':
    case 'cantBeBlocked':
    case 'attacksEachCombatIfAble':
    case 'mustBeBlockedIfAble':
    case 'canBlockAnyNumber':
    case 'assignCombatDamageAsThoughUnblocked':
    case 'canBlockAdditionalCreature':
    case 'canAttackAsThoughNoDefender':
    case 'blockOnlyCreaturesWithKeyword':
    case 'cantBeBlockedBySubtype':
    case 'cantBeBlockedExceptByMinBlockers':
    case 'cantAttackUnlessDefendingControls':
    case 'cantAttackDuringExtraTurns':
    case 'cantBeBlockedBySubtypes':
    case 'nonbasicLandwalk':
    case 'cantBeBlockedExceptBySubtype':
    case 'cantBeBlockedByFilter':
    case 'cantBeBlockedExceptByAtLeast':
    case 'cantBeBlockedByLowerPowerThanSource':
    case 'cantBeBlockedByMoreThanOne':
    case 'cantBeBlockedExceptByCount':
    case 'cantAttackWithoutAnyOf':
    case 'cantAttackOrBlock':
    case 'cantAttackOrBlockAlone':
    case 'cantAttackUnlessDefendingPlayerControlsLandType':
    case 'cantBlockSubtype':
    case 'cantBeBlockedByKeyword':
    case 'doesNotUntap':
    case 'reduceActivatedAbilityCost':
    case 'cantBlockWithPowerAtMost':
    case 'doesNotUntapDuringUntapStep':
    case 'cantAttackUnlessReturnPermanent':
    case 'cantBeBlockedUnlessAllBlock':
    case 'cantBeBlockedByPowerLessThanLandCount':
    case 'cantAttackUnlessDefendingControlsEnchantmentOrEnchanted':
    case 'blocksEachCombatIfAble':
    case 'mustBeBlockedByAllSelfOrEnchanted':
      return 'combat';
    case 'preventCombatDamage':
      return 'damagePrevention';
    case 'cantTransform':
      return 'transform';
    default:
      return assertNever(modification, 'classifyStaticModification');
  }
}

/** `classifyStaticModification` as the narrowing its callers actually want. */
export function isLayeredStaticModification<M extends StaticModification | AttachModification>(
  modification: M,
): modification is Extract<M, LayeredStaticModification> {
  return (
    modification.kind !== 'grantSacrificeDamageAbility' &&
    modification.kind !== 'grantSacrificeSourceDamageAbility' &&
    modification.kind !== 'grantUpkeepDrawAbility' &&
    modification.kind !== 'loseKeyword' &&
    modification.kind !== 'preventAllNoncombatDamage' &&
    modification.kind !== 'grantKeywordIfHostHasSubtype' &&
    modification.kind !== 'doesNotUntap' &&
    modification.kind !== 'grantTapDamageAbility' &&
    modification.kind !== 'grantBecomesTargetOfSpellDamageAbility' &&
    modification.kind !== 'setColorAndAddSubtype' &&
    modification.kind !== 'statBonusPerSameNameAsLinkedExile' &&
    modification.kind !== 'grantScryAbility' &&
    modification.kind !== 'cantBeBlockedExceptBySubtype' &&
    modification.kind !== 'equippedSubtypeStatBonus' &&
    modification.kind !== 'grantTapDamageAbilities' &&
    modification.kind !== 'preventDamageToEquipped' &&
    modification.kind !== 'asLongAsEquippedCreatureIsSubtype' &&
    modification.kind !== 'cantBeBlockedBySubtypes' &&
    modification.kind !== 'doubleEquippedCombatDamage' &&
    modification.kind !== 'copyEquippedNonManaActivatedAbility' &&
    modification.kind !== 'grantPowerTeamPumpAbility' &&
    modification.kind !== 'allCreatureTypes' &&
    modification.kind !== 'grantDefender' &&
    modification.kind !== 'addCreatureType' &&
    modification.kind !== 'yourTurnStatBonus' &&
    modification.kind !== 'asLongAsEquippedHost' &&
    modification.kind !== 'redirectControllerDamageToEquipped' &&
    modification.kind !== 'statBonusPerSelfCounter' &&
    modification.kind !== 'statBonusPerControlledColors' &&
    modification.kind !== 'opponentsCantCastDuringYourTurnWhileAttached' &&
    modification.kind !== 'statBonusPerEquipmentAttached' &&
    modification.kind !== 'statBonusPerDynamicCount' &&
    modification.kind !== 'mustBeBlockedByAll' &&
    modification.kind !== 'cantBeBlockedByMoreThanOne' &&
    modification.kind !== 'cantBeBlockedByPowerRange' &&
    modification.kind !== 'addSubtypes' &&
    modification.kind !== 'setBasePt' &&
    modification.kind !== 'yourTurnOrOtherKeyword' &&
    modification.kind !== 'conditionalOpponentGraveyardBonus' &&
    modification.kind !== 'preventDamageAndPutPlusCounters' &&
    modification.kind !== 'protectionOutsideCommanderIdentity' &&
    modification.kind !== 'cantLoseAndOpponentsCantWin' &&
    modification.kind !== 'playFromTopOfLibraryWhileAttached' &&
    modification.kind !== 'equippedCreaturesYouControlBonus' &&
    modification.kind !== 'otherEquipCostsLess' &&
    modification.kind !== 'grantUnattachActivatedAbility' &&
    modification.kind !== 'grantSacrificeEquipmentActivatedAbility' &&
    modification.kind !== 'grantTapManaAnyColor' &&
    modification.kind !== 'grantTapSacrificeThreeMana' &&
    classifyStaticModification(modification) === 'layered'
  );
}

/** `classifyStaticModification` as the narrowing its callers actually want. */
export function isCombatStaticModification(
  modification: StaticModification,
): modification is CombatModification {
  return classifyStaticModification(modification) === 'combat';
}

/** Narrows static event-local CR 615 prevention away from registered CR 614 replacements. */
export function isDamagePreventionStaticModification(
  modification: StaticModification,
): modification is DamagePreventionModification {
  return classifyStaticModification(modification) === 'damagePrevention';
}

/** Narrows static CR 701.28 transform prohibitions away from combat and CR 613 layers. */
export function isTransformStaticModification(
  modification: StaticModification,
): modification is TransformModification {
  return classifyStaticModification(modification) === 'transform';
}
