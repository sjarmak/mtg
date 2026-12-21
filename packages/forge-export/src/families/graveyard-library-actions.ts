import type { ForgeEffectShape } from '../effect-fields';
import type { ForgeEffectMapping } from '../effect-script';
import { rejection } from '../rejection';

function unmapped(kind: string) {
  return {
    api: 'Generic' as const,
    targets: [] as const,
    deckHas: null,
    script: (_effect: unknown, ctx: { readonly cardId: string; readonly path: string }) => ({
      ok: false as const,
      rejections: [
        rejection('UNMAPPED_EFFECT_KIND', ctx.cardId, ctx.path, `${kind} has no exact Forge mapping yet`),
      ],
    }),
  };
}

export const graveyardLibraryActionsForge = {
  fields: {
    returnMatchingGraveyardToHand: { '': 'kind maxPower mode' },
    discardAnyNumberThenDraw: { '': 'kind' },
    lookTopMayPutCreatureElseHand: { '': 'kind' },
    exileTopPlayableUntilEndOfTurn: {
      '': 'count kind maxManaValue nonlandOnly shuffleFirst withoutPayingManaCost',
    },
    shuffleAllGraveyardsIntoLibraries: { '': 'kind' },
    returnUpToCyclingCardsFromGraveyard: { '': 'count kind' },
    exileUpToFromSingleGraveyard: { '': 'count kind' },
    drawThenDiscardUnlessReturnLand: { '': 'drawCount kind' },
    putOnLibraryFromTop: { '': 'kind positionFromTop spellOrNonlandPermanent target' },
    castInstantOrSorceryFromHandFree: { '': 'kind' },
    addManaForOpponentLifeLostThisTurn: { '': 'color kind' },
    removeAllCountersOrPutAndDrawElseAddMana: { '': 'counter kind mana' },
    revealTopTakeTwoTypesToHandRestGraveyard: { '': 'count firstType kind secondType' },
    searchZonesForNamedCardToBattlefield: { '': 'cardName kind' },
  } satisfies Readonly<Record<string, ForgeEffectShape>>,
  effects: {
    returnMatchingGraveyardToHand: unmapped(
      'returnMatchingGraveyardToHand',
    ) satisfies ForgeEffectMapping<'returnMatchingGraveyardToHand'>,
    discardAnyNumberThenDraw: unmapped(
      'discardAnyNumberThenDraw',
    ) satisfies ForgeEffectMapping<'discardAnyNumberThenDraw'>,
    lookTopMayPutCreatureElseHand: unmapped(
      'lookTopMayPutCreatureElseHand',
    ) satisfies ForgeEffectMapping<'lookTopMayPutCreatureElseHand'>,
    exileTopPlayableUntilEndOfTurn: unmapped(
      'exileTopPlayableUntilEndOfTurn',
    ) satisfies ForgeEffectMapping<'exileTopPlayableUntilEndOfTurn'>,
    shuffleAllGraveyardsIntoLibraries: unmapped(
      'shuffleAllGraveyardsIntoLibraries',
    ) satisfies ForgeEffectMapping<'shuffleAllGraveyardsIntoLibraries'>,
    returnUpToCyclingCardsFromGraveyard: unmapped(
      'returnUpToCyclingCardsFromGraveyard',
    ) satisfies ForgeEffectMapping<'returnUpToCyclingCardsFromGraveyard'>,
    exileUpToFromSingleGraveyard: unmapped(
      'exileUpToFromSingleGraveyard',
    ) satisfies ForgeEffectMapping<'exileUpToFromSingleGraveyard'>,
    drawThenDiscardUnlessReturnLand: unmapped(
      'drawThenDiscardUnlessReturnLand',
    ) satisfies ForgeEffectMapping<'drawThenDiscardUnlessReturnLand'>,
    putOnLibraryFromTop: {
      ...unmapped('putOnLibraryFromTop'),
      targets: ['noTarget', 'targetPermanent'] as const,
    } satisfies ForgeEffectMapping<'putOnLibraryFromTop'>,
    castInstantOrSorceryFromHandFree: unmapped(
      'castInstantOrSorceryFromHandFree',
    ) satisfies ForgeEffectMapping<'castInstantOrSorceryFromHandFree'>,
    addManaForOpponentLifeLostThisTurn: unmapped(
      'addManaForOpponentLifeLostThisTurn',
    ) satisfies ForgeEffectMapping<'addManaForOpponentLifeLostThisTurn'>,
    removeAllCountersOrPutAndDrawElseAddMana: unmapped(
      'removeAllCountersOrPutAndDrawElseAddMana',
    ) satisfies ForgeEffectMapping<'removeAllCountersOrPutAndDrawElseAddMana'>,
    revealTopTakeTwoTypesToHandRestGraveyard: unmapped(
      'revealTopTakeTwoTypesToHandRestGraveyard',
    ) satisfies ForgeEffectMapping<'revealTopTakeTwoTypesToHandRestGraveyard'>,
    searchZonesForNamedCardToBattlefield: unmapped(
      'searchZonesForNamedCardToBattlefield',
    ) satisfies ForgeEffectMapping<'searchZonesForNamedCardToBattlefield'>,
  },
} as const;
