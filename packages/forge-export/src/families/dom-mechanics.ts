import type { ForgeEffectShape } from '../effect-fields';
import type { ForgeEffectMapping } from '../effect-script';
import { rejection } from '../rejection';

function unmapped(kind: string) {
  return {
    api: 'Effect',
    targets: [],
    deckHas: null,
    script: (_effect: unknown, ctx: { readonly cardId: string; readonly path: string }) => ({
      ok: false as const,
      rejections: [
        rejection('UNMAPPED_EFFECT_KIND', ctx.cardId, ctx.path, `${kind} has no exact Forge mapping yet`),
      ],
    }),
  };
}

export const domMechanicsForge = {
  fields: {
    doublePowerAndToughness: { '': 'kind target' },
    exchangeLifeWithSourcePower: { '': 'kind' },
    damageBonusFromColorThisTurn: { '': 'amount color kind' },
    returnAllMatchingFromGraveyard: { '': 'destination filter kind putThereThisTurn' },
    animateControlledPermanents: {
      '': 'addKeywordAbilities addKeywords addSubtypes duration filter keepArtifactCreature kind power stillLands toughness',
    },
    addBasicLandTypeUntilEndOfTurn: { '': 'kind target' },
    copyInstantOrSorcerySpellsThisTurn: { '': 'kind' },
    searchLibrarySplitHandAndGraveyard: { '': 'count kind' },
    eachPlayerReturnsFromGraveyard: { '': 'count destination filter kind' },
    addCardTypePermanently: { '': 'cardType kind target' },
    sacrificeMatchingThenEffects: { '': 'damageEachCreature filter kind' },
    grantManaAbilityUntilNextTurn: { '': 'group kind' },
    mayReturnCardFromGraveyard: { '': 'destination filter kind' },
    sacrificeAnotherCreatureOrDamage: { '': 'amount kind' },
    createTokenWithRules: {
      '': 'artifact colors computedSize countFrom dealsDamageEqualToPowerToController exileAtEndStep keywords kind name power statBonusPerControlledArtifacts subtypes toughness upkeepSacrificeAnotherOrDamage',
    },
    attachSourceToTarget: { '': 'kind target' },
    createTokenCopyOfSubject: { '': 'grantHaste kind nonlegendary target' },
    putCardFromHandOntoBattlefield: { '': 'filter kind optional' },
    discardUnlessExileFromGraveyard: { '': 'filter kind' },
    conditionalGrantKeywordIfLegendary: { '': 'keyword kind target' },
    conditionalPutCounterIfLegendary: { '': 'count counter kind target' },
    discardAtRandomOrControllerDraws: { '': 'kind target' },
    flipTwoCoinsAttackBonus: { '': 'kind' },
    exileTopUntilNonlandRepeatAtManaValue: { '': 'damagePerCard kind threshold' },
    lookTopPutMatchingOntoBattlefield: {
      '': 'count includeLands includeLegendaryPermanents kind maxManaValueEqualsX rest',
    },
    addManaPerAttackingCreature: { '': 'colors kind retainsUntilEndOfTurn' },
    untapLandsAtNextEndStep: { '': 'count kind' },
    discardUpToThenDrawThatMany: { '': 'kind max' },
    revealTopOpponentPicksHandExileWithCounter: { '': 'count counter kind' },
    returnExiledWithCounterToHand: { '': 'counter kind' },
    shuffleUpToCardsFromGraveyardIntoLibrary: { '': 'kind max target' },
    putCountersOnOpponentsNonenchantments: { '': 'count counter kind' },
    destroyRandomOpponentPermanentWithCounter: { '': 'counter kind minCount' },
  } satisfies Readonly<Record<string, ForgeEffectShape>>,
  effects: {
    doublePowerAndToughness: unmapped(
      'doublePowerAndToughness',
    ) satisfies ForgeEffectMapping<'doublePowerAndToughness'>,
    exchangeLifeWithSourcePower: unmapped(
      'exchangeLifeWithSourcePower',
    ) satisfies ForgeEffectMapping<'exchangeLifeWithSourcePower'>,
    damageBonusFromColorThisTurn: unmapped(
      'damageBonusFromColorThisTurn',
    ) satisfies ForgeEffectMapping<'damageBonusFromColorThisTurn'>,
    returnAllMatchingFromGraveyard: unmapped(
      'returnAllMatchingFromGraveyard',
    ) satisfies ForgeEffectMapping<'returnAllMatchingFromGraveyard'>,
    animateControlledPermanents: unmapped(
      'animateControlledPermanents',
    ) satisfies ForgeEffectMapping<'animateControlledPermanents'>,
    addBasicLandTypeUntilEndOfTurn: unmapped(
      'addBasicLandTypeUntilEndOfTurn',
    ) satisfies ForgeEffectMapping<'addBasicLandTypeUntilEndOfTurn'>,
    copyInstantOrSorcerySpellsThisTurn: unmapped(
      'copyInstantOrSorcerySpellsThisTurn',
    ) satisfies ForgeEffectMapping<'copyInstantOrSorcerySpellsThisTurn'>,
    searchLibrarySplitHandAndGraveyard: unmapped(
      'searchLibrarySplitHandAndGraveyard',
    ) satisfies ForgeEffectMapping<'searchLibrarySplitHandAndGraveyard'>,
    eachPlayerReturnsFromGraveyard: unmapped(
      'eachPlayerReturnsFromGraveyard',
    ) satisfies ForgeEffectMapping<'eachPlayerReturnsFromGraveyard'>,
    addCardTypePermanently: unmapped(
      'addCardTypePermanently',
    ) satisfies ForgeEffectMapping<'addCardTypePermanently'>,
    sacrificeMatchingThenEffects: unmapped(
      'sacrificeMatchingThenEffects',
    ) satisfies ForgeEffectMapping<'sacrificeMatchingThenEffects'>,
    grantManaAbilityUntilNextTurn: unmapped(
      'grantManaAbilityUntilNextTurn',
    ) satisfies ForgeEffectMapping<'grantManaAbilityUntilNextTurn'>,
    mayReturnCardFromGraveyard: unmapped(
      'mayReturnCardFromGraveyard',
    ) satisfies ForgeEffectMapping<'mayReturnCardFromGraveyard'>,
    sacrificeAnotherCreatureOrDamage: unmapped(
      'sacrificeAnotherCreatureOrDamage',
    ) satisfies ForgeEffectMapping<'sacrificeAnotherCreatureOrDamage'>,
    createTokenWithRules: unmapped(
      'createTokenWithRules',
    ) satisfies ForgeEffectMapping<'createTokenWithRules'>,
    attachSourceToTarget: unmapped(
      'attachSourceToTarget',
    ) satisfies ForgeEffectMapping<'attachSourceToTarget'>,
    createTokenCopyOfSubject: unmapped(
      'createTokenCopyOfSubject',
    ) satisfies ForgeEffectMapping<'createTokenCopyOfSubject'>,
    putCardFromHandOntoBattlefield: unmapped(
      'putCardFromHandOntoBattlefield',
    ) satisfies ForgeEffectMapping<'putCardFromHandOntoBattlefield'>,
    discardUnlessExileFromGraveyard: unmapped(
      'discardUnlessExileFromGraveyard',
    ) satisfies ForgeEffectMapping<'discardUnlessExileFromGraveyard'>,
    conditionalGrantKeywordIfLegendary: unmapped(
      'conditionalGrantKeywordIfLegendary',
    ) satisfies ForgeEffectMapping<'conditionalGrantKeywordIfLegendary'>,
    conditionalPutCounterIfLegendary: unmapped(
      'conditionalPutCounterIfLegendary',
    ) satisfies ForgeEffectMapping<'conditionalPutCounterIfLegendary'>,
    discardAtRandomOrControllerDraws: unmapped(
      'discardAtRandomOrControllerDraws',
    ) satisfies ForgeEffectMapping<'discardAtRandomOrControllerDraws'>,
    flipTwoCoinsAttackBonus: unmapped(
      'flipTwoCoinsAttackBonus',
    ) satisfies ForgeEffectMapping<'flipTwoCoinsAttackBonus'>,
    exileTopUntilNonlandRepeatAtManaValue: unmapped(
      'exileTopUntilNonlandRepeatAtManaValue',
    ) satisfies ForgeEffectMapping<'exileTopUntilNonlandRepeatAtManaValue'>,
    lookTopPutMatchingOntoBattlefield: unmapped(
      'lookTopPutMatchingOntoBattlefield',
    ) satisfies ForgeEffectMapping<'lookTopPutMatchingOntoBattlefield'>,
    addManaPerAttackingCreature: unmapped(
      'addManaPerAttackingCreature',
    ) satisfies ForgeEffectMapping<'addManaPerAttackingCreature'>,
    untapLandsAtNextEndStep: unmapped(
      'untapLandsAtNextEndStep',
    ) satisfies ForgeEffectMapping<'untapLandsAtNextEndStep'>,
    discardUpToThenDrawThatMany: unmapped(
      'discardUpToThenDrawThatMany',
    ) satisfies ForgeEffectMapping<'discardUpToThenDrawThatMany'>,
    revealTopOpponentPicksHandExileWithCounter: unmapped(
      'revealTopOpponentPicksHandExileWithCounter',
    ) satisfies ForgeEffectMapping<'revealTopOpponentPicksHandExileWithCounter'>,
    returnExiledWithCounterToHand: unmapped(
      'returnExiledWithCounterToHand',
    ) satisfies ForgeEffectMapping<'returnExiledWithCounterToHand'>,
    shuffleUpToCardsFromGraveyardIntoLibrary: unmapped(
      'shuffleUpToCardsFromGraveyardIntoLibrary',
    ) satisfies ForgeEffectMapping<'shuffleUpToCardsFromGraveyardIntoLibrary'>,
    putCountersOnOpponentsNonenchantments: unmapped(
      'putCountersOnOpponentsNonenchantments',
    ) satisfies ForgeEffectMapping<'putCountersOnOpponentsNonenchantments'>,
    destroyRandomOpponentPermanentWithCounter: unmapped(
      'destroyRandomOpponentPermanentWithCounter',
    ) satisfies ForgeEffectMapping<'destroyRandomOpponentPermanentWithCounter'>,
  },
} as const;
