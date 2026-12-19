import type { AnyEffectKind } from '@mtg/dsl';
import type { ForgeEffectShape } from '../effect-fields';
import type { ForgeEffectMapping } from '../effect-script';
import { rejection } from '../rejection';

const TARGET_FIELDS = 'anyNumber count distinct excludeSource filter kind minimum restriction';
const TARGET_FILTER_FIELDS =
  'allCardTypes cardTypes colors combat dealtDamageThisTurn excludeCardTypes excludeColors excludeKeywords excludeSubtypes excludeSupertypes keywordAbilities keywords levelUp manaValueEqualsChosenX maxManaValue maxPower maxToughness minManaValue minPower minToughness monocolored nontoken orSelf subtypes supertypes token wasDealtDamageThisTurn';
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

export const pareto26cTokensManaForge = {
  fields: {
    addManaConditional: unmappedFields(
      'baseAmount baseProduces bonusAmount bonusProduces condition kind landCouldProduce',
      false,
    ),
    addManaDifferentColors: unmappedFields('amount kind spendRestriction', false),
    becomeCopyOfTargetNontokenArtifactMvX: unmappedFields('kind target', true),
    createRoleToken: unmappedFields('kind printedReminder role target upToOne', true),
    mayDiscardDrawCards: unmappedFields('discardCount drawCount kind', false),
    incubate: unmappedFields('count kind printedReminder', false),
    endure: unmappedFields('count kind printedReminder printedSubjectIt', false),
    createPredefinedArtifactToken: unmappedFields('count kind printedReminder tapped tokenKind', false),
    createTokenUnlessControllerPays: unmappedFields(
      'count kind printedReminder printedYouCreate token unlessMana whoPays',
      false,
    ),
    createTokenWithCounters: unmappedFields('counter counterCount kind token', false),
    whenTargetDiesThisTurnCreateToken: unmappedFields('count kind printedDamagedClause token', false),
  } satisfies Readonly<Record<string, ForgeEffectShape>>,
  effects: {
    addManaConditional: unmappedEffect('addManaConditional'),
    addManaDifferentColors: unmappedEffect('addManaDifferentColors'),
    becomeCopyOfTargetNontokenArtifactMvX: unmappedEffect('becomeCopyOfTargetNontokenArtifactMvX'),
    createRoleToken: unmappedEffect('createRoleToken'),
    mayDiscardDrawCards: unmappedEffect('mayDiscardDrawCards'),
    incubate: unmappedEffect('incubate'),
    endure: unmappedEffect('endure'),
    createPredefinedArtifactToken: unmappedEffect('createPredefinedArtifactToken'),
    createTokenUnlessControllerPays: unmappedEffect('createTokenUnlessControllerPays'),
    createTokenWithCounters: unmappedEffect('createTokenWithCounters'),
    whenTargetDiesThisTurnCreateToken: unmappedEffect('whenTargetDiesThisTurnCreateToken'),
  },
} as const;
