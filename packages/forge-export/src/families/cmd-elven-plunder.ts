import type { AnyEffectKind } from '@mtg/dsl';
import type { ForgeEffectShape } from '../effect-fields';
import type { ForgeEffectMapping } from '../effect-script';
import { rejection } from '../rejection';

const TARGET_FIELDS = 'anyNumber count distinct excludeSource filter kind minimum restriction';
const TARGET_FILTER_FIELDS =
  'allCardTypes cardTypes colorless colors combat dealtDamageThisTurn excludeCardTypes excludeColors excludeKeywords excludeSubtypes excludeSupertypes historic keywordAbilities keywords levelUp manaValue manaValueEqualsChosenX maxManaValue maxPower maxToughness minManaValue minPower minToughness monocolored multicolored nontoken orSelf subtypes supertypes tapped untapped wasDealtDamageThisTurn';
const TARGET_RESTRICTION_FIELDS = 'counter keyword kind power printedThatHas toughness';

function unmappedFields(rootKeys: string, withTarget = false): ForgeEffectShape {
  return {
    '': rootKeys,
    ...(withTarget
      ? {
          target: TARGET_FIELDS,
          'target.filter': TARGET_FILTER_FIELDS,
          'target.restriction': TARGET_RESTRICTION_FIELDS,
        }
      : {}),
  };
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

export const cmdElvenPlunderForge = {
  fields: {
    payXXDistributeCountersAmongSubtype: unmappedFields('counter kind subtype'),
    millThenReturnCardOrSubtypeFromGraveyardOrDraw: unmappedFields(
      'cardType fallbackDraw kind millCount printedReminder subtype',
    ),
    exileTriggeringCardLinkedToSource: unmappedFields('kind'),
    grantCastOneFromLinkedExileThisTurn: unmappedFields('cardType kind sourceNoun'),
    getExperienceCounters: unmappedFields('count kind'),
    returnTargetGraveyardCreatureByExperienceCounters: unmappedFields('kind target', true),
    returnTargetGraveyardCardAndChosenOpponentReturnsOne: unmappedFields('kind target', true),
    drawAndLoseLifeEqualToTargetPlayerGraveyardCardType: unmappedFields('cardType kind target', true),
    eachPlayerMillsXCreateTokensPerMilledCardType: unmappedFields(
      'cardType color kind power printedReminder subtypes tapped tokenName toughness',
    ),
    returnTargetCreatureFromGraveyardLinkedToSource: unmappedFields('kind target', true),
    exileTriggeringCardAndReturnSourceToOwnersHand: unmappedFields('kind sourceNoun'),
    exileLinkedReanimatedCreature: unmappedFields('kind sourceNoun'),
  },
  effects: {
    payXXDistributeCountersAmongSubtype: unmappedEffect('payXXDistributeCountersAmongSubtype'),
    millThenReturnCardOrSubtypeFromGraveyardOrDraw: unmappedEffect(
      'millThenReturnCardOrSubtypeFromGraveyardOrDraw',
    ),
    exileTriggeringCardLinkedToSource: unmappedEffect('exileTriggeringCardLinkedToSource'),
    grantCastOneFromLinkedExileThisTurn: unmappedEffect('grantCastOneFromLinkedExileThisTurn'),
    getExperienceCounters: unmappedEffect('getExperienceCounters'),
    returnTargetGraveyardCreatureByExperienceCounters: unmappedEffect(
      'returnTargetGraveyardCreatureByExperienceCounters',
    ),
    returnTargetGraveyardCardAndChosenOpponentReturnsOne: unmappedEffect(
      'returnTargetGraveyardCardAndChosenOpponentReturnsOne',
    ),
    drawAndLoseLifeEqualToTargetPlayerGraveyardCardType: unmappedEffect(
      'drawAndLoseLifeEqualToTargetPlayerGraveyardCardType',
    ),
    eachPlayerMillsXCreateTokensPerMilledCardType: unmappedEffect(
      'eachPlayerMillsXCreateTokensPerMilledCardType',
    ),
    returnTargetCreatureFromGraveyardLinkedToSource: unmappedEffect(
      'returnTargetCreatureFromGraveyardLinkedToSource',
    ),
    exileTriggeringCardAndReturnSourceToOwnersHand: unmappedEffect(
      'exileTriggeringCardAndReturnSourceToOwnersHand',
    ),
    exileLinkedReanimatedCreature: unmappedEffect('exileLinkedReanimatedCreature'),
  },
} as const;
