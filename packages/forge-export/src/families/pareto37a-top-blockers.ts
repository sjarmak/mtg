import type { AnyEffectKind } from '@mtg/dsl';
import type { ForgeEffectShape } from '../effect-fields';
import type { ForgeEffectMapping } from '../effect-script';
import { rejection } from '../rejection';

const TARGET_FIELDS = 'anyNumber count distinct excludeSource filter kind minimum restriction';
const TARGET_FILTER_FIELDS =
  'allCardTypes cardTypes colors combat dealtDamageThisTurn excludeCardTypes excludeColors excludeKeywords excludeSubtypes excludeSupertypes keywordAbilities keywords levelUp maxManaValue maxPower maxToughness minManaValue minPower minToughness monocolored orSelf subtypes supertypes wasDealtDamageThisTurn';
const TARGET_RESTRICTION_FIELDS = 'counter keyword kind power printedThatHas toughness';

function unmappedFields(rootKeys: string, hasTarget: boolean, hasSecondaryTarget = false): ForgeEffectShape {
  return hasTarget
    ? {
        '': rootKeys,
        target: TARGET_FIELDS,
        'target.filter': TARGET_FILTER_FIELDS,
        'target.restriction': TARGET_RESTRICTION_FIELDS,
        ...(hasSecondaryTarget
          ? {
              secondaryTarget: TARGET_FIELDS,
              'secondaryTarget.filter': TARGET_FILTER_FIELDS,
              'secondaryTarget.restriction': TARGET_RESTRICTION_FIELDS,
            }
          : {}),
      }
    : { '': rootKeys };
}

function unmappedEffect<K extends AnyEffectKind>(kind: K): ForgeEffectMapping<K> {
  return {
    api: 'Pump',
    targets: [],
    deckHas: null,
    script: (_effect, ctx) => ({
      ok: false,
      rejections: [
        rejection('UNMAPPED_EFFECT_KIND', ctx.cardId, ctx.path, `${kind} has no exact Forge mapping yet`),
      ],
    }),
  } as ForgeEffectMapping<K>;
}

export const pareto37aTopBlockersForge = {
  fields: {
    pareto37aTriggerCombatAndDamage: unmappedFields(
      'addExtraCombat amount basePower baseToughness bounceSelfAndBlock combatScope copySelfPt costKind countSource counter counterIfAttackingBattle deathtouchIfToken destroyCreatureAndLand destroyTargetArtifact doesntUntapNextUntap doublePower drainMode drawCards drawIfPowerAtLeast dynamicPt energyCost excludeSubtype exileIfAlreadySuspected exileInstead extraCounter gainControlTarget goadAllSuspected keepAbility keepCountersOnSelf keepSelfName keywords kind lesserPowerThanSelf life loseKeyword makeLegendary manaCost may millCount mode onlyFirstCombat permanentKind power proliferateAfter radCounter recipient restriction sacrificeAtNextEndStep scaleByDamage scryCount secondaryAmount secondarySubtype secondaryTarget sourceNoun stillEnchantment subtype subtypes surveilCount surveilOnDeath target toughness untapTarget untilYourNextTurn',
      true,
      true,
    ),
    pareto37aTriggerZoneCardAndStack: unmappedFields(
      'allControlledOnly allSameNameEachPlayer alsoGainLifePerCount alsoLoseLife amount anyColorMana attachAllFromTriggering cardKind chorusCastThreshold coinFlipToCounter condKind countSource counter counterIfReturnedUnderYourControl createBirdsEqualToMv delayedNextEndStep destination drawIfControlledDestroyed drawIfNotCast duration eachOpponentDiscardsElseDraw eachPlayerDiscardsDrawPerType eachPlayerExilesUntilMatching exileRandomFromGy filterKind foretoldFaceDown freeCast fromOpponentHand kind lesserMvThanTriggering libraryScope life lootOptional manaCost maxMvByGreatestPower maxMvBySelfPower maxMvFixed maxPowerFixed may mode moveCountersFromTriggering noncreatureCounterOnSelf ownerMayCastWhileExiled paySelfPowerCounters payX pumpOtherAttackerAfterAttach putBottomIfNotCreature putCounterOnSubtypeOnDiscard putGyIfNotHand putIntoGyThisTurn putRestIntoGraveyard randomBottom removeLoreCountersFromSagas returnManifestedFromGy returnSelfToHand ringTempts scryBefore scryThenDraw secondaryAmount shuffleFirst sourceNoun subtype suspendCounters target turnTriggerKind underOwnersControlAndDraw underYourControl unlessControllerTakesSelfPowerDamage unlessOpponentPaysLife untilSelfLeaves withCorpseOrFinalityCounter',
      true,
    ),
    pareto37aTokenAndReplacement: unmappedFields(
      'alsoSecondaryWurmcoil artifactCreature colors copySource count countSource equipmentToken exileAtEndOfCombat exileWhenSelfLeaves forTriggeringPlayer getEnergy keywords kind legendaryToken loseLife millCount mode nonlegendaryCopy payoffKind power preAction predefined quotedAbility returnNamedCard sacrificeAtEndStep secondaryPredefined sourceNoun staticKind subtypes tapped tappedAndAttacking target threshold tokenName toughness',
      true,
    ),
    pareto37aActivatedAndChoice: unmappedFields(
      'amount basePower baseToughness boardAction choiceAction color colors costKind counter counterSource keywords kind mode namedCard outcome secondaryAmount sourceNoun subtype subtypes target',
      true,
    ),
  } satisfies Readonly<Record<string, ForgeEffectShape>>,
  effects: {
    pareto37aTriggerCombatAndDamage: unmappedEffect('pareto37aTriggerCombatAndDamage'),
    pareto37aTriggerZoneCardAndStack: unmappedEffect('pareto37aTriggerZoneCardAndStack'),
    pareto37aTokenAndReplacement: unmappedEffect('pareto37aTokenAndReplacement'),
    pareto37aActivatedAndChoice: unmappedEffect('pareto37aActivatedAndChoice'),
  },
} as const;
