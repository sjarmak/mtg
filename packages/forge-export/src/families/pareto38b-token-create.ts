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

export const pareto38bTokenCreateForge = {
  fields: {
    pareto38bTokenCreate: unmappedFields(
      'altCondition altCountIfCondition amassCountSource amassSubtype condition costReductionKind costReductionSubtype count countChosenX d20Max d20Min delayedDeparture extraCost extraCostNames incubateAmount kind mode onlyAsSorcery onlyOnceEachTurn optionalCost optionalCostAmount optionalCostSubtype optionalManaCost postAction preAction preAmount preCounter recipient secondToken target thirdToken token xTargets',
      true,
    ),
    pareto38bTokenCopy: unmappedFields(
      'addCardTypes addColors addKeywords addSubtypes blockingSourceAttacker condition copyMode count delayedDeparture extraCost fallbackToken grantFoodSacGain3 grantMyriad grantUpkeepSelfCopyIfNontoken haste kind losesSoulbond nonlegendary onlyAsSorcery onlyOnceEachTurn optionalCost optionalManaCost secondTarget setCardTypesOnly setColors setPower setSubtypes setToughness source tapped tappedAndAttacking target unlessManaCost xTargets',
      true,
    ),
    pareto38bTokenReplacementOrTrigger: unmappedFields(
      'amount appliesTo counter kind mode optional target tokenA tokenB tokenFilter',
      true,
    ),
    pareto38bTokenKeywordAndGrant: unmappedFields(
      'backupAmount casualtyPower count emblemStep filterScope grantDeathtouch grantPtBonus grantTrample instances kind loyaltyCost loyaltyPostSurveil loyaltyPreSacCreature manaCost mode nonlegendary optionalPayMana squadExtraCost suspendCount suspendTriggerKind target token',
      true,
    ),
  } satisfies Readonly<Record<string, ForgeEffectShape>>,
  effects: {
    pareto38bTokenCreate: unmappedEffect('pareto38bTokenCreate'),
    pareto38bTokenCopy: unmappedEffect('pareto38bTokenCopy'),
    pareto38bTokenReplacementOrTrigger: unmappedEffect('pareto38bTokenReplacementOrTrigger'),
    pareto38bTokenKeywordAndGrant: unmappedEffect('pareto38bTokenKeywordAndGrant'),
  },
} as const;
