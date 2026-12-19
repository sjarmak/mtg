import type { AnyEffectKind } from '@mtg/dsl';
import type { ForgeEffectShape } from '../effect-fields';
import type { ForgeEffectMapping } from '../effect-script';
import { rejection } from '../rejection';

const TARGET_FIELDS = 'anyNumber count distinct excludeSource filter kind minimum restriction';
const TARGET_FILTER_FIELDS =
  'allCardTypes cardTypes colorless colors combat dealtDamageThisTurn excludeCardTypes excludeColors excludeKeywords excludeSubtypes excludeSupertypes historic keywordAbilities keywords levelUp manaValue manaValueEqualsChosenX maxManaValue maxPower maxToughness minManaValue minPower minToughness monocolored multicolored nontoken orSelf subtypes supertypes tapped untapped wasDealtDamageThisTurn';
const TARGET_RESTRICTION_FIELDS = 'counter keyword kind power printedThatHas toughness';
const CARD_FILTER_FIELDS =
  'anyOf cardTypes colorless colors excludeCardTypes excludeSupertypes historic keywords maxManaValue maxPower minManaValue minPower names subtypes supertypes';
const TOKEN_FIELDS = 'artifact colors keywords name power subtypes toughness';

function unmappedFields(
  rootKeys: string,
  opts: {
    readonly target?: boolean;
    readonly token?: boolean;
    readonly cardFilter?: boolean;
  } = {},
): ForgeEffectShape {
  return {
    '': rootKeys,
    ...(opts.target === true
      ? {
          target: TARGET_FIELDS,
          'target.filter': TARGET_FILTER_FIELDS,
          'target.restriction': TARGET_RESTRICTION_FIELDS,
        }
      : {}),
    ...(opts.token === true ? { token: TOKEN_FIELDS } : {}),
    ...(opts.cardFilter === true ? { filter: CARD_FILTER_FIELDS } : {}),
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

export const pareto33aClassicStandardUnlocksForge = {
  fields: {
    dealDamageToPlayerOrPlaneswalkerAndControlledCreature: unmappedFields(
      'abilityWord amount enhancedAmount enhancedCondition kind target upToOne',
      { target: true },
    ),
    preventNextDamageFromChosenSourceToYouAndPermanentsAndRetaliate: unmappedFields('amount kind target', {
      target: true,
    }),
    preventAllDamageByOpponentsCreaturesThisTurn: unmappedFields('kind'),
    exileTargetAndCreateDelayedExileTokenCopy: unmappedFields('kind target', { target: true }),
    createTokenExileAtYourNextEndStep: unmappedFields('kind token', { token: true }),
    putCardFromHandWithDelayedSacrifice: unmappedFields('filter kind optional', { cardFilter: true }),
    pumpAttackingCreaturesDynamicUntilEot: unmappedFields('amountSource kind pumpToughness whose'),
    grantProtectionFromColorlessOrChosenColorUntilEot: unmappedFields('kind target', { target: true }),
    grantCastTargetGraveyardCardThisTurn: unmappedFields('kind target', { target: true }),
    setControlledCreaturesBasePtEqualToHandSizeUntilEot: unmappedFields('kind'),
    millThenOpponentReturnsNonlandFromYourGraveyardToHand: unmappedFields('kind millCount'),
    lookAtTopMayPutMatchingCreatureOntoBattlefield: unmappedFields('count kind minPower'),
    lookAtTopOfTargetOpponentsLibraryExileOne: unmappedFields('count kind target', { target: true }),
    targetPlayerLosesLifeAndRevealsHand: unmappedFields('amount kind randomCard target', { target: true }),
    creaturesWithManaValueXCantAttackOrBlockThisTurn: unmappedFields('kind'),
    redirectNextDamageFromSelfToTargetCreatureThisTurn: unmappedFields('amount kind target', {
      target: true,
    }),
  },
  effects: {
    dealDamageToPlayerOrPlaneswalkerAndControlledCreature: unmappedEffect(
      'dealDamageToPlayerOrPlaneswalkerAndControlledCreature',
    ),
    preventNextDamageFromChosenSourceToYouAndPermanentsAndRetaliate: unmappedEffect(
      'preventNextDamageFromChosenSourceToYouAndPermanentsAndRetaliate',
    ),
    preventAllDamageByOpponentsCreaturesThisTurn: unmappedEffect(
      'preventAllDamageByOpponentsCreaturesThisTurn',
    ),
    exileTargetAndCreateDelayedExileTokenCopy: unmappedEffect('exileTargetAndCreateDelayedExileTokenCopy'),
    createTokenExileAtYourNextEndStep: unmappedEffect('createTokenExileAtYourNextEndStep'),
    putCardFromHandWithDelayedSacrifice: unmappedEffect('putCardFromHandWithDelayedSacrifice'),
    pumpAttackingCreaturesDynamicUntilEot: unmappedEffect('pumpAttackingCreaturesDynamicUntilEot'),
    grantProtectionFromColorlessOrChosenColorUntilEot: unmappedEffect(
      'grantProtectionFromColorlessOrChosenColorUntilEot',
    ),
    grantCastTargetGraveyardCardThisTurn: unmappedEffect('grantCastTargetGraveyardCardThisTurn'),
    setControlledCreaturesBasePtEqualToHandSizeUntilEot: unmappedEffect(
      'setControlledCreaturesBasePtEqualToHandSizeUntilEot',
    ),
    millThenOpponentReturnsNonlandFromYourGraveyardToHand: unmappedEffect(
      'millThenOpponentReturnsNonlandFromYourGraveyardToHand',
    ),
    lookAtTopMayPutMatchingCreatureOntoBattlefield: unmappedEffect(
      'lookAtTopMayPutMatchingCreatureOntoBattlefield',
    ),
    lookAtTopOfTargetOpponentsLibraryExileOne: unmappedEffect('lookAtTopOfTargetOpponentsLibraryExileOne'),
    targetPlayerLosesLifeAndRevealsHand: unmappedEffect('targetPlayerLosesLifeAndRevealsHand'),
    creaturesWithManaValueXCantAttackOrBlockThisTurn: unmappedEffect(
      'creaturesWithManaValueXCantAttackOrBlockThisTurn',
    ),
    redirectNextDamageFromSelfToTargetCreatureThisTurn: unmappedEffect(
      'redirectNextDamageFromSelfToTargetCreatureThisTurn',
    ),
  },
} as const;
