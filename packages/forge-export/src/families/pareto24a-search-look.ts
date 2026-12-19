import type { AnyEffectKind } from '@mtg/dsl';
import type { ForgeEffectShape } from '../effect-fields';
import type { ForgeEffectMapping } from '../effect-script';
import { rejection } from '../rejection';

const TARGET_FIELDS = 'anyNumber count distinct excludeSource filter kind minimum restriction';
const TARGET_FILTER_FIELDS =
  'allCardTypes cardTypes colors combat dealtDamageThisTurn excludeCardTypes excludeColors excludeKeywords excludeSubtypes excludeSupertypes keywordAbilities keywords levelUp maxManaValue maxPower maxToughness minManaValue minPower minToughness monocolored orSelf subtypes supertypes wasDealtDamageThisTurn';
const TARGET_RESTRICTION_FIELDS = 'counter keyword kind power printedThatHas toughness';

function unmappedEffect<K extends AnyEffectKind>(kind: K): ForgeEffectMapping<K> {
  return {
    api: 'Effect',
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

export const pareto24aSearchLookForge = {
  fields: {
    searchLibraryToGraveyard: {
      '': 'count filter filterQuotas hasKeywordAbility kind printedClause printedThatCard upTo',
    },
    searchLibraryConstrained: {
      '': 'allCardTypes anyNumber count countFromPlayersWithMoreLands destination differentNames differentPowers discardAtRandom exactManaValueFromChosenX filter filterQuotas hasKeywordAbility hasManaAbilityOrBasicLand kind maxManaValueFromDevotion maxToughness minPowerOrToughness multicolored orderTop positionFromTop printedClause reveal sameNameAsControlledCreature shareLandType totalManaValueAtMost upTo',
    },
    searchLibrarySameNameAsTarget: {
      '': 'count destination kind permanentOnly printedClause reveal target upTo',
      target: TARGET_FIELDS,
      'target.filter': TARGET_FILTER_FIELDS,
      'target.restriction': TARGET_RESTRICTION_FIELDS,
    },
    searchLibraryAndGraveyard: {
      '': 'count destination filter finalePumpIfXAtLeastTen kind maxManaValueFromChosenX names optional printedClause reveal upTo',
    },
    lookTopSelect: {
      '': 'bonusIfPutMvAtMost chooseCreatureOrLand count destination fallbackCounterOnSelf fallbackPutAnyToHand filter kind maxManaValueFromChosenX optional printedClause rest revealAll revealChosen secondDestination secondFilter take winIfCountAtLeastLibrary',
    },
    lookTopSplitZones: {
      '': 'count kind mode',
    },
    lookTargetPlayerTopLibrary: {
      '': 'action count kind printedClause target',
      target: TARGET_FIELDS,
      'target.filter': TARGET_FILTER_FIELDS,
      'target.restriction': TARGET_RESTRICTION_FIELDS,
    },
    lookTopOneBranch: {
      '': 'elseDestination elseOptional filter kind matchDestination printedClause revealOnMatch',
    },
  } satisfies Readonly<Record<string, ForgeEffectShape>>,
  effects: {
    searchLibraryToGraveyard: unmappedEffect('searchLibraryToGraveyard'),
    searchLibraryConstrained: unmappedEffect('searchLibraryConstrained'),
    searchLibrarySameNameAsTarget: unmappedEffect('searchLibrarySameNameAsTarget'),
    searchLibraryAndGraveyard: unmappedEffect('searchLibraryAndGraveyard'),
    lookTopSelect: unmappedEffect('lookTopSelect'),
    lookTopSplitZones: unmappedEffect('lookTopSplitZones'),
    lookTargetPlayerTopLibrary: unmappedEffect('lookTargetPlayerTopLibrary'),
    lookTopOneBranch: unmappedEffect('lookTopOneBranch'),
  },
} as const;
