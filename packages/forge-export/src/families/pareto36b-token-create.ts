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

export const pareto36bTokenCreateForge = {
  fields: {
    tokenCreateCompound: unmappedFields(
      'altCondition altCount attachToTarget condSubtype condition count countCounter countSubtype delayedDeparture elseToken extraTokens grantHasteToTokens kind optional optionalAmount optionalCost optionalMana optionalSubtype postAction postCounterKind postSubtype preAction putPlusOneCountersOnTokens recipient target token',
      true,
    ),
    tokenCopyCompound: unmappedFields(
      'addSubtypes alsoArtifact alsoCreature attacking attachToTriggering condSubtype condition count createAtNextEndStep delayedDeparture elseCreateToken enterWithHalfCountersRoundedDown gainHaste gainHasteUntilNextTurn grantQuotedAbility grantToxic1 ifNotCreatureBecomes22RobotVillain kind notLegendary optional optionalAmount optionalCost optionalMana overrideColors overrideKeywords overrideName overridePt overrideSubtypes postAction preAction repeatOnce source tapped tappedAndAttacking target',
      true,
    ),
    tokenKeywordCompound: unmappedFields(
      'action amassSubtype condSubtype condition count kind optionalAmount optionalCost optionalMana preAction recipient target',
      true,
    ),
    grantTempTokenTriggerOrKeyword: unmappedFields(
      'attachRole grantHaste kind mode populateInstead powerDelta subtype target token toughnessDelta',
      true,
    ),
  } satisfies Readonly<Record<string, ForgeEffectShape>>,
  effects: {
    tokenCreateCompound: unmappedEffect('tokenCreateCompound'),
    tokenCopyCompound: unmappedEffect('tokenCopyCompound'),
    tokenKeywordCompound: unmappedEffect('tokenKeywordCompound'),
    grantTempTokenTriggerOrKeyword: unmappedEffect('grantTempTokenTriggerOrKeyword'),
  },
} as const;
