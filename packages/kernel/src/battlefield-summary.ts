/**
 * Two questions the layer code asks of every battlefield permanent's copiable
 * card, kept here so the object table can count the answers on each write
 * (#310) and `layers.ts` can still walk with the same predicates when a count
 * cannot settle the question.
 */
import type { Card } from '@mtg/dsl';

/**
 * A card that changes characteristics with no continuous effect registered:
 * a characteristic-defining P/T, or a static ability the layer walk applies.
 * One of these on the battlefield means the full layer walk cannot be skipped.
 */
export function blocksLayerWalkSkip(card: Card): boolean {
  return (
    (card.kind === 'land' &&
      (card.eachLandIsAlsoBasicLandType !== undefined || card.everyNonbasicLandType === true)) ||
    (card.kind === 'creature' &&
      (card.characteristicPowerToughness !== undefined ||
        card.levelUp !== undefined ||
        card.nonbasicLandsAreBasicLandType !== undefined)) ||
    (card.kind === 'enchantment' &&
      (card.classLevels !== undefined ||
        card.backgroundGrant !== undefined ||
        card.nonbasicLandsAreBasicLandType !== undefined ||
        card.aura?.modifications.some((m) => m.kind === 'becomesBasicLandType') === true)) ||
    card.abilities.some(
      (ability) =>
        ability.kind === 'staticBundle' ||
        (ability.kind === 'staticGameRule' &&
          (ability.rule === 'aurasOnControlledPermanentsHaveUmbraArmor' ||
            ability.rule === 'noncreatureNonEquipmentArtifactsAreEquipment' ||
            ability.rule === 'allNonlandPermanentsAreLegendary' ||
            ability.rule === 'paintersServantChosenColor' ||
            ability.rule === 'duplicantImprintStats')) ||
        (ability.kind === 'staticPlayerRule' &&
          (ability.rule === 'equipmentYouControlHaveEquipZero' ||
            ability.rule === 'creaturesYouControlPlusOnePerCommanderCast' ||
            ability.rule === 'skeletonsAndOtherZombiesGetPlusOneAndDeathtouch' ||
            ability.rule === 'treasuresYouControlAddTwoMana' ||
            ability.rule === 'creatureTokensYouControlHaveTapAddAnyColor' ||
            ability.rule === 'crownOfConvergenceTopCreatureBuff' ||
            ability.rule === 'commanderCreaturesYouControlGetPlusTwoAndHaste' ||
            ability.rule === 'controlledCreaturesWithDivinityCounterHaveIndestructible' ||
            ability.rule === 'kaitoAnimatedNinjaHexproofDuringYourTurn' ||
            ability.rule === 'keenEyedCuratorFourExiledTypesBuff' ||
            ability.rule === 'plusOneCounterCreaturesHaveLinkedExileActivatedAbilities' ||
            ability.rule === 'warChoosersCreaturesGetPlusThreeZero' ||
            ability.rule === 'peaceChoosersCreaturesGetPlusZeroThree' ||
            ability.rule === 'allCreaturesDoubleStrikeAndAttackEachCombat' ||
            ability.rule === 'creaturesYouControlGetPlusOneZeroPerAttackThisTurn' ||
            ability.rule === 'selfIndestructibleIfControlTwoOtherMerfolk' ||
            ability.rule === 'otherMerfolkYouControlHaveWardOne' ||
            ability.rule === 'hearthhullStationEightTier' ||
            ability.rule === 'explorationBroodshipStationEightTier')) ||
        (ability.kind === 'static' &&
          (ability.modification.kind === 'addSubtype' ||
            ability.modification.kind === 'addChosenBasicLandType' ||
            ability.modification.kind === 'grantKeywordToCombatPartners' ||
            ability.modification.kind === 'addChosenCreatureType' ||
            ability.modification.kind === 'removeKeywordAbility' ||
            ability.modification.kind === 'statBonusFromLinkedExile' ||
            ability.modification.kind === 'statBonusOfChosenColor' ||
            ability.modification.kind === 'eachLegendaryCreatureGetsBonusPerOther' ||
            ability.modification.kind === 'protectionFromChosenColor' ||
            ability.modification.kind === 'dynamicSelfStatBonus' ||
            ability.modification.kind === 'animateSelfDuringYourTurn' ||
            ability.modification.kind === 'copyLinkedExileCreatureStatsAndTypesKeepingSubtype' ||
            ability.modification.kind === 'becomesArtifactCreature' ||
            ability.modification.kind === 'notACreature' ||
            ability.modification.kind === 'statBonusPerSharedCreatureType' ||
            ability.modification.kind === 'grantTriggeredAbility' ||
            ability.modification.kind === 'grantActivatedAbility' ||
            ability.modification.kind === 'grantManaAbility' ||
            ability.modification.kind === 'grantAnyColorManaAbility' ||
            ability.modification.kind === 'gainActivatedAbilitiesOfOtherCreaturesWithCounter' ||
            ability.modification.kind === 'animateOtherNonAuraEnchantments')),
    )
  );
}

/**
 * States whose battlefield list was rebuilt from a stored list rather than kept
 * by the zone moves, so the object table's battlefield counts do not bound it
 * (`entryBatchEvaluationState`). The layer code walks these instead.
 */
const rebuiltBattlefields = new WeakSet<object>();

export function markRebuiltBattlefield<T extends object>(state: T): T {
  rebuiltBattlefields.add(state);
  return state;
}

export function hasRebuiltBattlefield(state: object): boolean {
  return rebuiltBattlefields.has(state);
}

/** A card that prints a triggered ability, so a trigger scan has to consider it. */
export function bearsTriggeredAbility(card: Card): boolean {
  return (
    card.abilities.some(
      (ability) =>
        ability.kind === 'triggered' ||
        (ability.kind === 'staticPlayerRule' && ability.rule === 'hearthhullStationEightTier'),
    ) ||
    (card.kind === 'enchantment' &&
      (card.classLevels?.some((tier) => tier.abilities.some((ability) => ability.kind === 'triggered')) ===
        true ||
        card.backgroundGrant !== undefined))
  );
}
