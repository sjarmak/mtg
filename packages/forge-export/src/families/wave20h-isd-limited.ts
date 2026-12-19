import type { ForgeEffectShape } from '../effect-fields';
import type { ForgeEffectMapping } from '../effect-script';
import { rejection } from '../rejection';

const TARGET_FIELDS = {
  target: 'anyNumber count distinct excludeSource filter kind minimum restriction',
  'target.filter':
    'allCardTypes cardTypes colors combat dealtDamageThisTurn excludeCardTypes excludeColors excludeKeywords excludeSubtypes excludeSupertypes keywordAbilities keywords levelUp maxManaValue maxPower maxToughness minManaValue minPower minToughness monocolored orSelf subtypeOrCardType subtypes supertypes wasDealtDamageThisTurn',
  'target.restriction': 'counter keyword kind power printedThatHas toughness',
} as const;

const FILTER_FIELDS =
  'allCardTypes cardTypes colors excludeCardTypes excludeColors excludeSubtypes excludeSupertypes hasXInManaCost maxManaValue minManaValue minPower subtypes supertypes';

const unmapped = (kind: string, cardId: string, path: string) => ({
  ok: false as const,
  rejections: [rejection('UNMAPPED_EFFECT_KIND', cardId, path, `${kind} has no exact Forge mapping yet`)],
});

export const wave20hIsdLimitedForge = {
  fields: {
    returnRandomFromGraveyard: {
      '': 'count destination exileSelfFirst filter kind',
      filter: FILTER_FIELDS,
    },
    putCounterAndIfAtLeastRemoveAndTransform: { '': 'atLeast counter kind' },
    lookTopMayRevealMatchingTransform: { '': 'filter kind', filter: FILTER_FIELDS },
    dealTriggeringDamageToDamagedPlayersCreatures: { '': 'kind' },
    eachPlayerChoosesCreatureDestroyRest: { '': 'kind' },
    choosePermanentTypeReturnFromGraveyard: { '': 'kind' },
    millAndDealGreatestManaValueDamage: { '': 'count kind target', ...TARGET_FIELDS },
    shuffleSelfRevealSameNameToBattlefieldMillRest: { '': 'kind' },
    exchangeLifeWithSourceToughness: { '': 'kind' },
    millBottomIfCreatureCreateToken: {
      '': 'color kind power subtype target tokenName toughness',
      ...TARGET_FIELDS,
    },
    exileGraveyardCardIfCreatureGainLife: { '': 'amount kind target', ...TARGET_FIELDS },
    returnAllCreaturesFromAllGraveyardsAsBlackZombies: { '': 'kind' },
    putCounterAndCreateLinkedCounterToken: { '': 'counter kind tokenColor tokenSubtype' },
    defendingPlayerRevealUntilLandMillAndPump: { '': 'kind' },
    destroyAllAttachedToController: { '': 'kind subtype' },
    dealDamageAndTargetDealsPowerToSource: {
      '': 'amount kind printedSourcePronoun target',
      ...TARGET_FIELDS,
    },
    sacrificeCreatureThenSearchCreatureToHand: { '': 'kind' },
    exileTriggeringCardAndCreateToken: { '': 'color kind power subtype tokenName toughness' },
    exileFromGraveyardCount: { '': 'count kind target', ...TARGET_FIELDS },
    dealDamageToEnchantedPlayerOrPlaneswalker: { '': 'amount kind' },
    grantProtectionFromNonSubtypeCreaturesUntilEndOfTurn: { '': 'kind subtype' },
    searchLibraryForAuraSubtypeAttachToTargetPlayer: { '': 'kind subtype target', ...TARGET_FIELDS },
  } satisfies Readonly<Record<string, ForgeEffectShape>>,
  effects: {
    returnRandomFromGraveyard: {
      api: 'ChangeZone',
      targets: [],
      deckHas: null,
      script: (_effect, ctx) => unmapped('returnRandomFromGraveyard', ctx.cardId, ctx.path),
    } satisfies ForgeEffectMapping<'returnRandomFromGraveyard'>,
    putCounterAndIfAtLeastRemoveAndTransform: {
      api: 'PutCounter',
      targets: [],
      deckHas: null,
      script: (_effect, ctx) => unmapped('putCounterAndIfAtLeastRemoveAndTransform', ctx.cardId, ctx.path),
    } satisfies ForgeEffectMapping<'putCounterAndIfAtLeastRemoveAndTransform'>,
    lookTopMayRevealMatchingTransform: {
      api: 'Dig',
      targets: [],
      deckHas: null,
      script: (_effect, ctx) => unmapped('lookTopMayRevealMatchingTransform', ctx.cardId, ctx.path),
    } satisfies ForgeEffectMapping<'lookTopMayRevealMatchingTransform'>,
    dealTriggeringDamageToDamagedPlayersCreatures: {
      api: 'DamageAll',
      targets: [],
      deckHas: null,
      script: (_effect, ctx) =>
        unmapped('dealTriggeringDamageToDamagedPlayersCreatures', ctx.cardId, ctx.path),
    } satisfies ForgeEffectMapping<'dealTriggeringDamageToDamagedPlayersCreatures'>,
    eachPlayerChoosesCreatureDestroyRest: {
      api: 'DestroyAll',
      targets: [],
      deckHas: null,
      script: (_effect, ctx) => unmapped('eachPlayerChoosesCreatureDestroyRest', ctx.cardId, ctx.path),
    } satisfies ForgeEffectMapping<'eachPlayerChoosesCreatureDestroyRest'>,
    choosePermanentTypeReturnFromGraveyard: {
      api: 'ChangeZoneAll',
      targets: [],
      deckHas: null,
      script: (_effect, ctx) => unmapped('choosePermanentTypeReturnFromGraveyard', ctx.cardId, ctx.path),
    } satisfies ForgeEffectMapping<'choosePermanentTypeReturnFromGraveyard'>,
    millAndDealGreatestManaValueDamage: {
      api: 'Mill',
      targets: ['anyTarget'],
      deckHas: null,
      script: (_effect, ctx) => unmapped('millAndDealGreatestManaValueDamage', ctx.cardId, ctx.path),
    } satisfies ForgeEffectMapping<'millAndDealGreatestManaValueDamage'>,
    shuffleSelfRevealSameNameToBattlefieldMillRest: {
      api: 'DigUntil',
      targets: [],
      deckHas: null,
      script: (_effect, ctx) =>
        unmapped('shuffleSelfRevealSameNameToBattlefieldMillRest', ctx.cardId, ctx.path),
    } satisfies ForgeEffectMapping<'shuffleSelfRevealSameNameToBattlefieldMillRest'>,
    exchangeLifeWithSourceToughness: {
      api: 'SetLife',
      targets: [],
      deckHas: null,
      script: (_effect, ctx) => unmapped('exchangeLifeWithSourceToughness', ctx.cardId, ctx.path),
    } satisfies ForgeEffectMapping<'exchangeLifeWithSourceToughness'>,
    millBottomIfCreatureCreateToken: {
      api: 'Mill',
      targets: ['targetPlayer'],
      deckHas: null,
      script: (_effect, ctx) => unmapped('millBottomIfCreatureCreateToken', ctx.cardId, ctx.path),
    } satisfies ForgeEffectMapping<'millBottomIfCreatureCreateToken'>,
    exileGraveyardCardIfCreatureGainLife: {
      api: 'ChangeZone',
      targets: ['targetPlayer'],
      deckHas: null,
      script: (_effect, ctx) => unmapped('exileGraveyardCardIfCreatureGainLife', ctx.cardId, ctx.path),
    } satisfies ForgeEffectMapping<'exileGraveyardCardIfCreatureGainLife'>,
    returnAllCreaturesFromAllGraveyardsAsBlackZombies: {
      api: 'ChangeZoneAll',
      targets: [],
      deckHas: null,
      script: (_effect, ctx) =>
        unmapped('returnAllCreaturesFromAllGraveyardsAsBlackZombies', ctx.cardId, ctx.path),
    } satisfies ForgeEffectMapping<'returnAllCreaturesFromAllGraveyardsAsBlackZombies'>,
    putCounterAndCreateLinkedCounterToken: {
      api: 'PutCounter',
      targets: [],
      deckHas: null,
      script: (_effect, ctx) => unmapped('putCounterAndCreateLinkedCounterToken', ctx.cardId, ctx.path),
    } satisfies ForgeEffectMapping<'putCounterAndCreateLinkedCounterToken'>,
    defendingPlayerRevealUntilLandMillAndPump: {
      api: 'DigUntil',
      targets: [],
      deckHas: null,
      script: (_effect, ctx) => unmapped('defendingPlayerRevealUntilLandMillAndPump', ctx.cardId, ctx.path),
    } satisfies ForgeEffectMapping<'defendingPlayerRevealUntilLandMillAndPump'>,
    destroyAllAttachedToController: {
      api: 'DestroyAll',
      targets: [],
      deckHas: null,
      script: (_effect, ctx) => unmapped('destroyAllAttachedToController', ctx.cardId, ctx.path),
    } satisfies ForgeEffectMapping<'destroyAllAttachedToController'>,
    dealDamageAndTargetDealsPowerToSource: {
      api: 'DealDamage',
      targets: ['targetCreature'],
      deckHas: null,
      script: (_effect, ctx) => unmapped('dealDamageAndTargetDealsPowerToSource', ctx.cardId, ctx.path),
    } satisfies ForgeEffectMapping<'dealDamageAndTargetDealsPowerToSource'>,
    sacrificeCreatureThenSearchCreatureToHand: {
      api: 'Sacrifice',
      targets: [],
      deckHas: null,
      script: (_effect, ctx) => unmapped('sacrificeCreatureThenSearchCreatureToHand', ctx.cardId, ctx.path),
    } satisfies ForgeEffectMapping<'sacrificeCreatureThenSearchCreatureToHand'>,
    exileTriggeringCardAndCreateToken: {
      api: 'ChangeZone',
      targets: [],
      deckHas: null,
      script: (_effect, ctx) => unmapped('exileTriggeringCardAndCreateToken', ctx.cardId, ctx.path),
    } satisfies ForgeEffectMapping<'exileTriggeringCardAndCreateToken'>,
    exileFromGraveyardCount: {
      api: 'ChangeZone',
      targets: ['triggeringPlayer', 'targetPlayer'],
      deckHas: null,
      script: (_effect, ctx) => unmapped('exileFromGraveyardCount', ctx.cardId, ctx.path),
    } satisfies ForgeEffectMapping<'exileFromGraveyardCount'>,
    dealDamageToEnchantedPlayerOrPlaneswalker: {
      api: 'DealDamage',
      targets: [],
      deckHas: null,
      script: (_effect, ctx) => unmapped('dealDamageToEnchantedPlayerOrPlaneswalker', ctx.cardId, ctx.path),
    } satisfies ForgeEffectMapping<'dealDamageToEnchantedPlayerOrPlaneswalker'>,
    grantProtectionFromNonSubtypeCreaturesUntilEndOfTurn: {
      api: 'PumpAll',
      targets: [],
      deckHas: null,
      script: (_effect, ctx) =>
        unmapped('grantProtectionFromNonSubtypeCreaturesUntilEndOfTurn', ctx.cardId, ctx.path),
    } satisfies ForgeEffectMapping<'grantProtectionFromNonSubtypeCreaturesUntilEndOfTurn'>,
    searchLibraryForAuraSubtypeAttachToTargetPlayer: {
      api: 'ChangeZone',
      targets: ['targetPlayer'],
      deckHas: null,
      script: (_effect, ctx) =>
        unmapped('searchLibraryForAuraSubtypeAttachToTargetPlayer', ctx.cardId, ctx.path),
    } satisfies ForgeEffectMapping<'searchLibraryForAuraSubtypeAttachToTargetPlayer'>,
  },
} as const;
