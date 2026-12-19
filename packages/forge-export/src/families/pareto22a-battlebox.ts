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

export const pareto22aBattleboxForge = {
  fields: {
    pumpPerBasicLandTypeControlled: unmappedFields('domainWord kind powerPer target toughnessPer', true),
    drawCardsAtNextUpkeep: unmappedFields('count kind', false),
    sacrificeSelfUnlessManaColorSpent: unmappedFields('color kind', false),
    returnTargetCreatureDamagedPlayerControlsToHand: unmappedFields('kind target', true),
    returnTargetCreatureYouOwnToHand: unmappedFields('kind target', true),
    lookAtTopThreeOneHandOneTopOneBottom: unmappedFields('kind', false),
    reorderTopCardsOfTargetPlayerLibrary: unmappedFields('count kind target', true),
    returnTargetCreatureUnlessPays: unmappedFields('generic kind target', true),
    targetPlayerDiscardsOrMorbidChooseDiscard: unmappedFields('count kind target', true),
    exchangeLifeTotalWithSourceToughness: unmappedFields('kind', false),
    pumpSelfAndBecomeChosenColorUntilEndOfTurn: unmappedFields('kind power toughness', false),
    untapTargetAttackingAndPreventCombatDamage: unmappedFields('kind target', true),
    returnSelfTransformedAtNextEndStep: unmappedFields('kind', false),
    exileGraveyardCreatureBecomeCopyKeepingAbility: unmappedFields('kind target', true),
    counterTargetSpellExileWithSuspend: unmappedFields('kind timeCounters', false),
    changeSingleTargetSpellTarget: unmappedFields('kind', false),
  } satisfies Readonly<Record<string, ForgeEffectShape>>,
  effects: {
    pumpPerBasicLandTypeControlled: unmappedEffect('pumpPerBasicLandTypeControlled'),
    drawCardsAtNextUpkeep: unmappedEffect('drawCardsAtNextUpkeep'),
    sacrificeSelfUnlessManaColorSpent: unmappedEffect('sacrificeSelfUnlessManaColorSpent'),
    returnTargetCreatureDamagedPlayerControlsToHand: unmappedEffect(
      'returnTargetCreatureDamagedPlayerControlsToHand',
    ),
    returnTargetCreatureYouOwnToHand: unmappedEffect('returnTargetCreatureYouOwnToHand'),
    lookAtTopThreeOneHandOneTopOneBottom: unmappedEffect('lookAtTopThreeOneHandOneTopOneBottom'),
    reorderTopCardsOfTargetPlayerLibrary: unmappedEffect('reorderTopCardsOfTargetPlayerLibrary'),
    returnTargetCreatureUnlessPays: unmappedEffect('returnTargetCreatureUnlessPays'),
    targetPlayerDiscardsOrMorbidChooseDiscard: unmappedEffect('targetPlayerDiscardsOrMorbidChooseDiscard'),
    exchangeLifeTotalWithSourceToughness: unmappedEffect('exchangeLifeTotalWithSourceToughness'),
    pumpSelfAndBecomeChosenColorUntilEndOfTurn: unmappedEffect('pumpSelfAndBecomeChosenColorUntilEndOfTurn'),
    untapTargetAttackingAndPreventCombatDamage: unmappedEffect('untapTargetAttackingAndPreventCombatDamage'),
    returnSelfTransformedAtNextEndStep: unmappedEffect('returnSelfTransformedAtNextEndStep'),
    exileGraveyardCreatureBecomeCopyKeepingAbility: unmappedEffect(
      'exileGraveyardCreatureBecomeCopyKeepingAbility',
    ),
    counterTargetSpellExileWithSuspend: unmappedEffect('counterTargetSpellExileWithSuspend'),
    changeSingleTargetSpellTarget: unmappedEffect('changeSingleTargetSpellTarget'),
  },
} as const;
