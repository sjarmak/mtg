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

export const pareto35bTokenCreateForge = {
  fields: {
    createTokenGeneralized: unmappedFields(
      'alsoDrawCard alsoExileSelf alsoGainLifeEqualToArtifacts alsoGainLifeEqualToCreatures alsoPumpYourCreatures alsoPutCounterOnTarget alsoPutPlusOneOnEachYourCreature alsoPutPlusOneOnSource alsoSacrificeSource attachToTarget bonusTokenIfXAtLeast10 condColor condSubtype condition count countCounter countSubtype delayedDeparture dynamicPt grantHasteToTokens grantHasteToYourCreatures kind optional printedReminder putPlusOneCounters recipient secondToken tapped tappedAndAttacking target token',
      true,
    ),
    createTokenCopyGeneralized: unmappedFields(
      'alsoArtifact alsoCreature alsoDraw alsoMill alsoSacrificeArtifactOrCreature alsoSurveil condColor condSubtype condition count delayedDeparture gainHaste kind notLegendary optional overrideColors overrideKeywords overridePt overrideSubtypes source tapped tappedAndAttacking target',
      true,
    ),
    tokenKeywordGeneralized: unmappedFields(
      'action alsoGrantSubtypeKeywords amassSubtype condColor condSubtype condition count kind printedReminder thenCreateElementalWithClueCounters',
      false,
    ),
  } satisfies Readonly<Record<string, ForgeEffectShape>>,
  effects: {
    createTokenGeneralized: unmappedEffect('createTokenGeneralized'),
    createTokenCopyGeneralized: unmappedEffect('createTokenCopyGeneralized'),
    tokenKeywordGeneralized: unmappedEffect('tokenKeywordGeneralized'),
  },
} as const;
