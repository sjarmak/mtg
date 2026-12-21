import type { AnyEffectKind } from '@mtg/dsl';
import type { ForgeEffectShape } from '../effect-fields';
import type { ForgeEffectMapping } from '../effect-script';
import { rejection } from '../rejection';

function unmapped<K extends AnyEffectKind>(kind: K): ForgeEffectMapping<K> {
  return {
    api: 'Generic',
    targets: [],
    deckHas: null,
    script: (_effect, ctx) => ({
      ok: false,
      rejections: [
        rejection('UNMAPPED_EFFECT_KIND', ctx.cardId, ctx.path, `${kind} has no exact Forge mapping yet`),
      ],
    }),
  };
}

const TARGET_SHAPE =
  'kind restriction filter excludeSource distinct count minimum anyNumber countDevotion printedDevotionReminder';

export const wave20eXlnForge = {
  fields: {
    exchangeLifeTotals: { '': 'kind printedHave target', target: TARGET_SHAPE },
    searchLibrarySameNameToHand: { '': 'kind' },
    mayRevealSubtypeFromHandGainLife: { '': 'kind subtype life' },
    putThisSpellOnBottomOfLibrary: { '': 'kind' },
    exileAttackingCreaturesSearchBasicLands: { '': 'kind target', target: TARGET_SHAPE },
    eachOpponentMaySearchBasicLandTapped: { '': 'kind' },
    lookTopRevealMatchingToHand: { '': 'kind count cardTypes subtypes excludeCardTypes' },
    blinkCreatureDrawIfSubtype: { '': 'kind subtype target', target: TARGET_SHAPE },
    counterSpellOrAbilityTargetingYouOrControlledCreature: { '': 'kind' },
    returnOneOfEachSubtypeFromGraveyard: { '': 'kind subtypes' },
    drawDiscardRandomCountersIfSharedType: { '': 'kind drawCount discardCount counterCount' },
    putXCountersAndAnimateLand: {
      '': 'kind subtype basePower baseToughness keyword target',
      target: TARGET_SHAPE,
    },
    revealTopByDamagePutSubtypeCreatures: { '': 'kind subtype' },
    exileUntilSourceLeavesMayCastAnyMana: { '': 'kind target', target: TARGET_SHAPE },
    mayDiscardToUntapSelf: { '': 'kind printedSourceReference' },
    revealTopBySpellManaValueCastFree: { '': 'kind' },
    revealTopPunisherPayLifeToExile: { '': 'kind count lifePayment' },
    exileGraveyardCreaturesOpponentPilesReanimate: { '': 'kind target', target: TARGET_SHAPE },
    grantCombatDamageLootUntilEndOfTurn: { '': 'kind' },
    createTokenWithSpellTargetSacrifice: { '': 'kind power toughness color subtype' },
    createNonlegendaryTokenCopiesOfSelf: { '': 'kind count' },
    searchLibraryOrGraveyardNamedCardToHand: { '': 'kind cardName printedThen' },
    subtypeCreatureBite: { '': 'kind subtype target', target: TARGET_SHAPE },
    pumpWithPlaneswalkerSubtypeBonus: {
      '': 'kind power toughness bonusPower bonusToughness planeswalkerSubtype target',
      target: TARGET_SHAPE,
    },
    surveilThenMayTransformIfGraveyardAtLeast: { '': 'kind surveilCount threshold printedReminder' },
    putCounterThenTransformIfAtLeast: {
      '': 'kind counter threshold optional scryCount treasureCount printedReminder',
    },
    scheduleExileReturnSelfTransformedAtEndOfCombat: { '': 'kind' },
    untapAndRemoveFromCombat: { '': 'kind target', target: TARGET_SHAPE },
    addManaAndCopyNextInstantOrSorcery: { '': 'kind' },
  } satisfies Readonly<Record<string, ForgeEffectShape>>,
  effects: {
    exchangeLifeTotals: unmapped('exchangeLifeTotals'),
    searchLibrarySameNameToHand: unmapped('searchLibrarySameNameToHand'),
    mayRevealSubtypeFromHandGainLife: unmapped('mayRevealSubtypeFromHandGainLife'),
    putThisSpellOnBottomOfLibrary: unmapped('putThisSpellOnBottomOfLibrary'),
    exileAttackingCreaturesSearchBasicLands: unmapped('exileAttackingCreaturesSearchBasicLands'),
    eachOpponentMaySearchBasicLandTapped: unmapped('eachOpponentMaySearchBasicLandTapped'),
    lookTopRevealMatchingToHand: unmapped('lookTopRevealMatchingToHand'),
    blinkCreatureDrawIfSubtype: unmapped('blinkCreatureDrawIfSubtype'),
    counterSpellOrAbilityTargetingYouOrControlledCreature: unmapped(
      'counterSpellOrAbilityTargetingYouOrControlledCreature',
    ),
    returnOneOfEachSubtypeFromGraveyard: unmapped('returnOneOfEachSubtypeFromGraveyard'),
    drawDiscardRandomCountersIfSharedType: unmapped('drawDiscardRandomCountersIfSharedType'),
    putXCountersAndAnimateLand: unmapped('putXCountersAndAnimateLand'),
    revealTopByDamagePutSubtypeCreatures: unmapped('revealTopByDamagePutSubtypeCreatures'),
    exileUntilSourceLeavesMayCastAnyMana: unmapped('exileUntilSourceLeavesMayCastAnyMana'),
    mayDiscardToUntapSelf: unmapped('mayDiscardToUntapSelf'),
    revealTopBySpellManaValueCastFree: unmapped('revealTopBySpellManaValueCastFree'),
    revealTopPunisherPayLifeToExile: unmapped('revealTopPunisherPayLifeToExile'),
    exileGraveyardCreaturesOpponentPilesReanimate: unmapped('exileGraveyardCreaturesOpponentPilesReanimate'),
    grantCombatDamageLootUntilEndOfTurn: unmapped('grantCombatDamageLootUntilEndOfTurn'),
    createTokenWithSpellTargetSacrifice: unmapped('createTokenWithSpellTargetSacrifice'),
    createNonlegendaryTokenCopiesOfSelf: unmapped('createNonlegendaryTokenCopiesOfSelf'),
    searchLibraryOrGraveyardNamedCardToHand: unmapped('searchLibraryOrGraveyardNamedCardToHand'),
    subtypeCreatureBite: unmapped('subtypeCreatureBite'),
    pumpWithPlaneswalkerSubtypeBonus: unmapped('pumpWithPlaneswalkerSubtypeBonus'),
    surveilThenMayTransformIfGraveyardAtLeast: unmapped('surveilThenMayTransformIfGraveyardAtLeast'),
    putCounterThenTransformIfAtLeast: unmapped('putCounterThenTransformIfAtLeast'),
    scheduleExileReturnSelfTransformedAtEndOfCombat: unmapped(
      'scheduleExileReturnSelfTransformedAtEndOfCombat',
    ),
    untapAndRemoveFromCombat: unmapped('untapAndRemoveFromCombat'),
    addManaAndCopyNextInstantOrSorcery: unmapped('addManaAndCopyNextInstantOrSorcery'),
  },
} as const;
