import type { AnyEffectKind } from '@mtg/dsl';
import type { ForgeEffectShape } from '../effect-fields';
import type { ForgeEffectMapping } from '../effect-script';
import { rejection } from '../rejection';

const TARGET_FIELDS = 'anyNumber count distinct excludeSource filter kind minimum restriction';
const TARGET_FILTER_FIELDS =
  'allCardTypes cardTypes colors combat dealtDamageThisTurn excludeCardTypes excludeColors excludeKeywords excludeSubtypes excludeSupertypes keywordAbilities keywords levelUp maxManaValue maxPower maxToughness minManaValue minPower minToughness monocolored orSelf subtypes supertypes wasDealtDamageThisTurn';
const TARGET_RESTRICTION_FIELDS = 'counter keyword kind power printedThatHas toughness';

function unmappedFields(rootKeys: string, hasTarget: boolean): ForgeEffectShape {
  return hasTarget
    ? {
        '': rootKeys,
        target: TARGET_FIELDS,
        'target.filter': TARGET_FILTER_FIELDS,
        'target.restriction': TARGET_RESTRICTION_FIELDS,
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

export const pareto37bTokenAbilityForge = {
  fields: {
    pareto37bTokenCreate: unmappedFields(
      'altCountIfCondition amassCountSource amassSubtype chooseTokens condition conditionColors conditionCounter conditionName conditionSubtype conditionThreshold costReductionKind count countChosenX delayedDeparture extraCost extraCostCount extraCostSubtype extraRestriction extraToken grantKind kind mode optionalCost optionalManaCost postAction preAction preAmount preCounter recipient roleKind target thirdToken token voteCounterKind xTargets',
      true,
    ),
    pareto37bTokenCopy: unmappedFields(
      'addCardTypes addKeywords addSubtypes copyMode copyPlusOneCountersFromSelf count countChosenX delayedDeparture doubleIfSubtype etbFightIfColorsSpent extraCost extraRestriction grantMyriad haste kind nonlegendary onlyArtifactSubtype postAction preAction recipient setColors setPower setSubtypes setToughness source tapped tappedAndAttacking target villainousLifeLoss',
      true,
    ),
    pareto37bActivatedCombatAndEvolution: unmappedFields(
      'addColors addSubtypes basePower baseToughness becomesBlocked cantBeBlocked cantBeBlockedExceptFlyingOrReach cantBlock chooseKeyword coinFlipKind combatScope copyKind costReductionKind countChosenX counterFilter delayedBounceAtEndStep delayedDamageAtEndOfCombat delayedSacSelfWhenTargetLeaves drawCount duration extraCost extraCostColor extraCostCount extraCostSubtype extraRestriction grantBanding grantLandwalk grantQuotedAbility ifSelfSubtype keywords kind loseKeywords loseLifeCount makeLegendaryName mode opponentMayDraw powerDelta putCounter putCounterCount regenerateSelf revealTopIfLandGrant scaleBy secondSubtype secondTarget setColors setSubtypes skipNextUntapStep subtype target toughnessDelta treasureOrThreeColorCounterUpgrade xTargets',
      true,
    ),
    pareto37bActivatedZoneAndResource: unmappedFields(
      'actionOp amount cardFilter castGrantOp colors costReductionKind countChosenX counter counterOp drawOp exileOp exileTopSixRevealNamedToHand extraCost extraCostColor extraCostColors extraCostCount extraCostSubtype extraRestriction handTopOp keeperKind kind libraryPositionFromTop manaOp manaValueEqualsChosenX martyrKind maxManaValueFromChosenX mode reanimateOp sacAnyLandsSearchThatMany searchCardName searchCardType searchDestination searchLegendaryOnly searchSubtype secondAmount secondTarget subtype target xTargets',
      true,
    ),
  } satisfies Readonly<Record<string, ForgeEffectShape>>,
  effects: {
    pareto37bTokenCreate: unmappedEffect('pareto37bTokenCreate'),
    pareto37bTokenCopy: unmappedEffect('pareto37bTokenCopy'),
    pareto37bActivatedCombatAndEvolution: unmappedEffect('pareto37bActivatedCombatAndEvolution'),
    pareto37bActivatedZoneAndResource: unmappedEffect('pareto37bActivatedZoneAndResource'),
  },
} as const;
