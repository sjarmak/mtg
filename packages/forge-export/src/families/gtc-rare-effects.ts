import type { ForgeEffectShape } from '../effect-fields';
import type { ForgeEffectMapping } from '../effect-script';
import { rejection } from '../rejection';

const TARGET_FIELDS = {
  target: 'anyNumber count distinct excludeSource filter kind minimum restriction',
  'target.filter':
    'allCardTypes cardTypes colors combat dealtDamageThisTurn excludeCardTypes excludeColors excludeKeywords excludeSubtypes excludeSupertypes keywordAbilities keywords levelUp maxManaValue maxPower maxToughness minManaValue minPower minToughness monocolored orSelf subtypes supertypes wasDealtDamageThisTurn',
  'target.restriction': 'counter keyword kind power printedThatHas toughness',
} as const;

function unmapped<K extends string>(
  api: ForgeEffectMapping<never>['api'],
  targets: readonly string[],
  kind: K,
) {
  return {
    api,
    targets,
    deckHas: null,
    script: (_effect: unknown, ctx: { readonly cardId: string; readonly path: string }) => ({
      ok: false as const,
      rejections: [
        rejection('UNMAPPED_EFFECT_KIND', ctx.cardId, ctx.path, `${kind} has no exact Forge mapping yet`),
      ],
    }),
  };
}

export const gtcRareEffectsForge = {
  fields: {
    forEachOpponentPrimordial: { '': 'action kind' },
    becomeCopyOfTargetLandKeepingAbility: { '': 'kind target', ...TARGET_FIELDS },
    becomeCopyOfTriggeringCreatureCardKeepingTraits: { '': 'keepHexproof kind' },
    putLoyaltyPerTargetOpponentCreature: { '': 'kind target', ...TARGET_FIELDS },
    animatePlaneswalkerEqualToLoyalty: { '': 'kind subtypes' },
    exileAllOtherPermanents: { '': 'kind' },
    lookAtTopMayRevealCardTypeToHand: { '': 'cardType kind' },
    counterSpellUnlessPaysGreatestPower: { '': 'kind' },
    chooseCombatKeywordForTeam: { '': 'keywords kind' },
    drawLibraryPutOneOnTopNoMaxHandSize: { '': 'kind' },
    exileTopAndPutCreatureOntoBattlefield: { '': 'count kind' },
    gainControlOfAllArtifactsPlayerControls: { '': 'kind' },
    dividedXDamageTapAndLockNoncreature: { '': 'amount kind' },
    drawThenExileFromHandLinked: { '': 'kind' },
    returnLinkedExiledToHand: { '': 'kind' },
    revealTopPutMatchingToHandRestGraveyard: { '': 'cardType count kind' },
    createTokenWithReanimateNamedAbility: { '': 'colors cost kind power subtype toughness' },
    createDelayedOpponentGraveyardLifeLoss: { '': 'amount kind' },
    eachPlayerRevealTopLoseLifeAndDraw: { '': 'kind' },
    searchDistinctCreaturesRandomToHand: { '': 'count kind' },
    shuffleRevealTopCastOrPutLandAndBounce: { '': 'kind' },
    payAnyLifeRevealHandExileOne: { '': 'kind target', ...TARGET_FIELDS },
    defendingPlayerDiscards: { '': 'count kind' },
    destroyArtifactOrEnchantmentDefendingPlayerControls: { '': 'kind' },
    controllerSacrificesSourceAndDraws: { '': 'drawCount kind' },
    enchantedLandControllerAddsAnyColorMana: { '': 'kind' },
  } satisfies Readonly<Record<string, ForgeEffectShape>>,
  effects: {
    forEachOpponentPrimordial: unmapped(
      'Effect',
      [],
      'forEachOpponentPrimordial',
    ) as ForgeEffectMapping<'forEachOpponentPrimordial'>,
    becomeCopyOfTargetLandKeepingAbility: unmapped(
      'CopyPermanent',
      ['targetPermanent'],
      'becomeCopyOfTargetLandKeepingAbility',
    ) as ForgeEffectMapping<'becomeCopyOfTargetLandKeepingAbility'>,
    becomeCopyOfTriggeringCreatureCardKeepingTraits: unmapped(
      'CopyPermanent',
      [],
      'becomeCopyOfTriggeringCreatureCardKeepingTraits',
    ) as ForgeEffectMapping<'becomeCopyOfTriggeringCreatureCardKeepingTraits'>,
    putLoyaltyPerTargetOpponentCreature: unmapped(
      'PutCounter',
      ['targetOpponent'],
      'putLoyaltyPerTargetOpponentCreature',
    ) as ForgeEffectMapping<'putLoyaltyPerTargetOpponentCreature'>,
    animatePlaneswalkerEqualToLoyalty: unmapped(
      'Animate',
      [],
      'animatePlaneswalkerEqualToLoyalty',
    ) as ForgeEffectMapping<'animatePlaneswalkerEqualToLoyalty'>,
    exileAllOtherPermanents: unmapped(
      'ChangeZoneAll',
      [],
      'exileAllOtherPermanents',
    ) as ForgeEffectMapping<'exileAllOtherPermanents'>,
    lookAtTopMayRevealCardTypeToHand: unmapped(
      'Dig',
      [],
      'lookAtTopMayRevealCardTypeToHand',
    ) as ForgeEffectMapping<'lookAtTopMayRevealCardTypeToHand'>,
    counterSpellUnlessPaysGreatestPower: unmapped(
      'Counter',
      [],
      'counterSpellUnlessPaysGreatestPower',
    ) as ForgeEffectMapping<'counterSpellUnlessPaysGreatestPower'>,
    chooseCombatKeywordForTeam: unmapped(
      'PumpAll',
      [],
      'chooseCombatKeywordForTeam',
    ) as ForgeEffectMapping<'chooseCombatKeywordForTeam'>,
    drawLibraryPutOneOnTopNoMaxHandSize: unmapped(
      'Draw',
      [],
      'drawLibraryPutOneOnTopNoMaxHandSize',
    ) as ForgeEffectMapping<'drawLibraryPutOneOnTopNoMaxHandSize'>,
    exileTopAndPutCreatureOntoBattlefield: unmapped(
      'Dig',
      [],
      'exileTopAndPutCreatureOntoBattlefield',
    ) as ForgeEffectMapping<'exileTopAndPutCreatureOntoBattlefield'>,
    gainControlOfAllArtifactsPlayerControls: unmapped(
      'GainControl',
      [],
      'gainControlOfAllArtifactsPlayerControls',
    ) as ForgeEffectMapping<'gainControlOfAllArtifactsPlayerControls'>,
    dividedXDamageTapAndLockNoncreature: unmapped(
      'DealDamage',
      [],
      'dividedXDamageTapAndLockNoncreature',
    ) as ForgeEffectMapping<'dividedXDamageTapAndLockNoncreature'>,
    drawThenExileFromHandLinked: unmapped(
      'Draw',
      [],
      'drawThenExileFromHandLinked',
    ) as ForgeEffectMapping<'drawThenExileFromHandLinked'>,
    returnLinkedExiledToHand: unmapped(
      'ChangeZone',
      [],
      'returnLinkedExiledToHand',
    ) as ForgeEffectMapping<'returnLinkedExiledToHand'>,
    revealTopPutMatchingToHandRestGraveyard: unmapped(
      'Dig',
      [],
      'revealTopPutMatchingToHandRestGraveyard',
    ) as ForgeEffectMapping<'revealTopPutMatchingToHandRestGraveyard'>,
    createTokenWithReanimateNamedAbility: unmapped(
      'Token',
      [],
      'createTokenWithReanimateNamedAbility',
    ) as ForgeEffectMapping<'createTokenWithReanimateNamedAbility'>,
    createDelayedOpponentGraveyardLifeLoss: unmapped(
      'Effect',
      [],
      'createDelayedOpponentGraveyardLifeLoss',
    ) as ForgeEffectMapping<'createDelayedOpponentGraveyardLifeLoss'>,
    eachPlayerRevealTopLoseLifeAndDraw: unmapped(
      'Dig',
      [],
      'eachPlayerRevealTopLoseLifeAndDraw',
    ) as ForgeEffectMapping<'eachPlayerRevealTopLoseLifeAndDraw'>,
    searchDistinctCreaturesRandomToHand: unmapped(
      'ChangeZone',
      [],
      'searchDistinctCreaturesRandomToHand',
    ) as ForgeEffectMapping<'searchDistinctCreaturesRandomToHand'>,
    shuffleRevealTopCastOrPutLandAndBounce: unmapped(
      'Dig',
      [],
      'shuffleRevealTopCastOrPutLandAndBounce',
    ) as ForgeEffectMapping<'shuffleRevealTopCastOrPutLandAndBounce'>,
    payAnyLifeRevealHandExileOne: unmapped(
      'ChangeZone',
      ['targetOpponent'],
      'payAnyLifeRevealHandExileOne',
    ) as ForgeEffectMapping<'payAnyLifeRevealHandExileOne'>,
    defendingPlayerDiscards: unmapped(
      'Discard',
      [],
      'defendingPlayerDiscards',
    ) as ForgeEffectMapping<'defendingPlayerDiscards'>,
    destroyArtifactOrEnchantmentDefendingPlayerControls: unmapped(
      'Destroy',
      [],
      'destroyArtifactOrEnchantmentDefendingPlayerControls',
    ) as ForgeEffectMapping<'destroyArtifactOrEnchantmentDefendingPlayerControls'>,
    controllerSacrificesSourceAndDraws: unmapped(
      'Sacrifice',
      [],
      'controllerSacrificesSourceAndDraws',
    ) as ForgeEffectMapping<'controllerSacrificesSourceAndDraws'>,
    enchantedLandControllerAddsAnyColorMana: unmapped(
      'Mana',
      [],
      'enchantedLandControllerAddsAnyColorMana',
    ) as ForgeEffectMapping<'enchantedLandControllerAddsAnyColorMana'>,
  },
} as const;
