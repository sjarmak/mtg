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

export const pareto26dCommanderKeywordsForge = {
  fields: {
    devourCountEffect: unmappedFields('kind mode multiplier subtype target', true),
    conditionalForetellEffect: unmappedFields(
      'baseAmount bonusAmount kind mode scryCount subtype target token tokenCount',
      true,
    ),
    returnDiscardedOrMilledCardToHand: unmappedFields('kind', false),
    krarkFlipReturnOrCopyTriggeringSpell: unmappedFields('kind', false),
    returnPermanentFromGraveyardCopyIfCastFromGraveyard: unmappedFields('kind maxManaValue target', true),
    scryThenRevealTopLandToBattlefieldOrDraw: unmappedFields('kind scryCount', false),
    returnOpponentsCreaturesLessToughnessThanExploited: unmappedFields('kind', false),
    exileAllFlashbackFromTargetGraveyard: unmappedFields('kind target', true),
    createTokensWithNonHandBonusCounters: unmappedFields(
      'bonusCounters bonusTarget conditionMode count kind subtype token',
      false,
    ),
    grantTeamLifelinkIndestructibleProtectionFromEachColor: unmappedFields('kind', false),
    blinkNonlegendaryWithControllerBranch: unmappedFields('kind target', true),
    destroyCreaturesWithManaValueEqualToSourceCounters: unmappedFields(
      'cantBeRegenerated counter kind sourceNoun',
      false,
    ),
  } satisfies Readonly<Record<string, ForgeEffectShape>>,
  effects: {
    devourCountEffect: unmappedEffect('devourCountEffect'),
    conditionalForetellEffect: unmappedEffect('conditionalForetellEffect'),
    returnDiscardedOrMilledCardToHand: unmappedEffect('returnDiscardedOrMilledCardToHand'),
    krarkFlipReturnOrCopyTriggeringSpell: unmappedEffect('krarkFlipReturnOrCopyTriggeringSpell'),
    returnPermanentFromGraveyardCopyIfCastFromGraveyard: unmappedEffect(
      'returnPermanentFromGraveyardCopyIfCastFromGraveyard',
    ),
    scryThenRevealTopLandToBattlefieldOrDraw: unmappedEffect('scryThenRevealTopLandToBattlefieldOrDraw'),
    returnOpponentsCreaturesLessToughnessThanExploited: unmappedEffect(
      'returnOpponentsCreaturesLessToughnessThanExploited',
    ),
    exileAllFlashbackFromTargetGraveyard: unmappedEffect('exileAllFlashbackFromTargetGraveyard'),
    createTokensWithNonHandBonusCounters: unmappedEffect('createTokensWithNonHandBonusCounters'),
    grantTeamLifelinkIndestructibleProtectionFromEachColor: unmappedEffect(
      'grantTeamLifelinkIndestructibleProtectionFromEachColor',
    ),
    blinkNonlegendaryWithControllerBranch: unmappedEffect('blinkNonlegendaryWithControllerBranch'),
    destroyCreaturesWithManaValueEqualToSourceCounters: unmappedEffect(
      'destroyCreaturesWithManaValueEqualToSourceCounters',
    ),
  },
} as const;
