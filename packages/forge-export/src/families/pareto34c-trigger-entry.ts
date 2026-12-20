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

export const pareto34cTriggerEntryForge = {
  fields: {
    entryOptionalCostAction: unmappedFields('cost kind outcome polarity sourceNoun target', true),
    entryCastFromGraveyardFree: unmappedFields(
      'cardTypes exileAndCopy exileInsteadOfGraveyard kind maxManaValue subtype target whoseGraveyard',
      true,
    ),
    entryRevealTopPickToHand: unmappedFields(
      'cardTypes count kind lookInsteadOfReveal pickMode subtypes',
      false,
    ),
    entryHandDisruptionAction: unmappedFields('kind mode target taxGeneric', true),
    entryExileTopFreeCast: unmappedFields('kind mode target', true),
    entryControlDurationAction: unmappedFields('kind mode sourceNoun target', true),
    entryBoardSweepOrMultiTargetAction: unmappedFields(
      'amount filterKind keyword keywords kind maxManaValue mode subAction subtypes target',
      true,
    ),
    entryZoneOrLibraryAction: unmappedFields(
      'amount cardName cardType color counter kind maxManaValue mode subtype target',
      true,
    ),
    entryAdversaryMultiPayAction: unmappedFields(
      'kind mana maxManaValue mode power subtype toughness',
      false,
    ),
  } satisfies Readonly<Record<string, ForgeEffectShape>>,
  effects: {
    entryOptionalCostAction: unmappedEffect('entryOptionalCostAction'),
    entryCastFromGraveyardFree: unmappedEffect('entryCastFromGraveyardFree'),
    entryRevealTopPickToHand: unmappedEffect('entryRevealTopPickToHand'),
    entryHandDisruptionAction: unmappedEffect('entryHandDisruptionAction'),
    entryExileTopFreeCast: unmappedEffect('entryExileTopFreeCast'),
    entryControlDurationAction: unmappedEffect('entryControlDurationAction'),
    entryBoardSweepOrMultiTargetAction: unmappedEffect('entryBoardSweepOrMultiTargetAction'),
    entryZoneOrLibraryAction: unmappedEffect('entryZoneOrLibraryAction'),
    entryAdversaryMultiPayAction: unmappedEffect('entryAdversaryMultiPayAction'),
  },
} as const;
