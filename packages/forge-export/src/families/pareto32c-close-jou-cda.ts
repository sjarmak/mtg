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

export const pareto32cCloseJouCdaForge = {
  fields: {
    exileTargetAndSurgicalSameName: unmappedFields(
      'allMatches drawPerHandExiled kind printedNoun requireSubtype target',
      true,
    ),
    counterSpellAndSurgicalSameName: unmappedFields('allMatches drawPerHandExiled kind spellFilter', false),
    mayDiscardSearchSameManaValue: unmappedFields('discardFilter kind searchFilter', false),
    searchLibraryMaxManaValueEqualCount: unmappedFields('count destination filter kind reveal', false),
    drawForEachColorAmongControlled: unmappedFields('excludeSource filter kind', false),
    createZeroZeroTokenWithXCountersAndAttach: unmappedFields('colors kind subtypes tokenName', false),
    returnFromGraveyardMaxManaValueX: unmappedFields('kind target', true),
    putGraveyardCardOnTopOfLibrary: unmappedFields('kind target', true),
  } satisfies Readonly<Record<string, ForgeEffectShape>>,
  effects: {
    exileTargetAndSurgicalSameName: unmappedEffect('exileTargetAndSurgicalSameName'),
    counterSpellAndSurgicalSameName: unmappedEffect('counterSpellAndSurgicalSameName'),
    mayDiscardSearchSameManaValue: unmappedEffect('mayDiscardSearchSameManaValue'),
    searchLibraryMaxManaValueEqualCount: unmappedEffect('searchLibraryMaxManaValueEqualCount'),
    drawForEachColorAmongControlled: unmappedEffect('drawForEachColorAmongControlled'),
    createZeroZeroTokenWithXCountersAndAttach: unmappedEffect('createZeroZeroTokenWithXCountersAndAttach'),
    returnFromGraveyardMaxManaValueX: unmappedEffect('returnFromGraveyardMaxManaValueX'),
    putGraveyardCardOnTopOfLibrary: unmappedEffect('putGraveyardCardOnTopOfLibrary'),
  },
} as const;
