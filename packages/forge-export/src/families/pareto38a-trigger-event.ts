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

export const pareto38aTriggerEventForge = {
  fields: {
    pareto38aTriggerCombatAndCounters: unmappedFields(
      'addCardTypes addColors addSubtypes basePower baseToughness cantBeBlocked cantBeBlockedExceptKeyword cantBlock chooseCounterKind chooseOneKeyword combatOp combatScope copySameCountersAsTriggering copyTriggeringPt counter counterCount counterName grantDelayedTriggerNote interveningCheck keywords kind loseKeyword may mode moveAllCountersFromTriggering optionalDiscard optionalEnergyCost optionalManaCost permanentAnimation powerDelta scaleBy scalePowerOnly scaleSign setColor sourceNoun subtype subtypes target thresholdAction thresholdCount toughnessDelta upToCount',
      true,
    ),
    pareto38aTriggerLibraryAndCardFlow: unmappedFields(
      'alsoPutCounterOnSelfOrCast alsoPutCounterOnTriggering amount anyColorMana cardCategory cardFlowOp destination exileUntilMatch faceDown fallbackCounterOnSelf fallbackScry freeCast gainToughnessLosePower grantKeywordUntilEot interveningCheck lessThanX libraryOwner lookCount maxManaValueEqualsTriggering may mode optionalBottomGraveyardCard optionalManaCost optionalSacrificeOther restTo revealUntilMatch sameManaValueAsTriggering sameTotalPtAsTriggering scaleBy secondAmount sourceNoun subtype subtypes target thresholdSubtypeCount withKeyword',
      true,
    ),
    pareto38aTriggerGraveyardAndRemoval: unmappedFields(
      'affectedPlayer amount assignsNoCombatDamage boardOp cardCategory delayedDeparture excludeSubtype exileInsteadOfGraveyard exileOp extraCastCost gyOp interveningCheck keywords kind lesserManaValueThanTriggering may mode optionalManaCost payXEqualsManaValue phaseTransformOp pumpSelfPowerBySpellMv sourceNoun subtype target withCounter withHaste',
      true,
    ),
    pareto38aTriggerDamageLifeManaAndCopy: unmappedFields(
      'alsoGainLife amount copyGrantsHasteAndEndStepSac copyOp copyTokenPt copyTokenSubtype interveningCheck kind lifeOp manaOp may mode optionalManaCost optionalPaySameLife recipient scaleBy secondAmount sourceNoun target unlessPayMana',
      true,
    ),
  } satisfies Readonly<Record<string, ForgeEffectShape>>,
  effects: {
    pareto38aTriggerCombatAndCounters: unmappedEffect('pareto38aTriggerCombatAndCounters'),
    pareto38aTriggerLibraryAndCardFlow: unmappedEffect('pareto38aTriggerLibraryAndCardFlow'),
    pareto38aTriggerGraveyardAndRemoval: unmappedEffect('pareto38aTriggerGraveyardAndRemoval'),
    pareto38aTriggerDamageLifeManaAndCopy: unmappedEffect('pareto38aTriggerDamageLifeManaAndCopy'),
  },
} as const;
