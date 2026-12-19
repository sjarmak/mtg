import type { ForgeEffectShape } from '../effect-fields';
import type { ForgeEffectMapping } from '../effect-script';
import { rejection } from '../rejection';

const TARGET_FIELDS = {
  target: 'anyNumber count distinct excludeSource filter kind minimum restriction',
  'target.filter':
    'allCardTypes cardTypes colors combat dealtDamageThisTurn excludeCardTypes excludeColors excludeKeywords excludeSubtypes excludeSupertypes keywordAbilities keywords levelUp maxManaValue maxPower maxToughness minManaValue minPower minToughness monocolored orSelf subtypes supertypes wasDealtDamageThisTurn',
  'target.restriction': 'counter keyword kind power printedThatHas toughness',
} as const;

const CARD_FILTER_FIELDS =
  'cardTypes colors excludeCardTypes excludeColors excludeSubtypes excludeSupertypes maxManaValue minManaValue minPower minToughness monocolored names subtypes supertypes';

const unmapped = (kind: string, cardId: string, path: string) => ({
  ok: false as const,
  rejections: [rejection('UNMAPPED_EFFECT_KIND', cardId, path, `${kind} has no exact Forge mapping yet`)],
});

export const wave20iOriLimitedForge = {
  fields: {
    exileUncastEnteringCreaturesUntilEndOfTurn: { '': 'kind' },
    millCardsRepeatIfNonlandShareColor: { '': 'count kind target', ...TARGET_FIELDS },
    revealOpponentTopCastSpellsFree: {
      '': 'cardTypes castCount castCountIfSpellMastery count kind target',
      ...TARGET_FIELDS,
    },
    revealTopXPutLandsOntoBattlefieldTapped: { '': 'kind untapIfSpellMastery' },
    revealTopToHandRestGraveyard: {
      '': 'count filter kind take takeIfSpellMastery',
      filter: CARD_FILTER_FIELDS,
    },
    revealHandMayChooseCardDiscardElseDiscard: {
      '': 'fallbackCount filter kind target',
      filter: CARD_FILTER_FIELDS,
      ...TARGET_FIELDS,
    },
    eachOpponentWithoutSubtypeLosesLife: { '': 'amount kind subtype' },
    targetCreatureDealsPowerDamageToEachOtherCreatureAndEachOpponent: { '': 'kind target', ...TARGET_FIELDS },
    createTokenCopyOfTriggeringCreatureHasteExileEndStep: { '': 'kind' },
    preventCombatDamageByFilterThisTurn: { '': 'kind maxPower' },
    shuffleHandAndOwnedPermanentsDrawPutLands: { '': 'kind' },
    revealTopIfCreatureDrawPowerGainToughness: { '': 'kind' },
    returnNonlandPermanentsManaValueChosenXOrLess: { '': 'kind' },
    dealDamageToEachOpponentAndGiveUpkeepDamageEmblem: {
      '': 'damage emblemDamage kind printedSourceReference',
    },
    returnTriggeringCreatureAtNextEndStep: { '': 'kind' },
    regenerateAllOtherControlledCreatures: {
      '': 'kind onlyIf',
      onlyIf: 'abilityWord condition printedAlso',
    },
    pumpTriggeringCreaturePerOtherControlledCreature: { '': 'kind powerPer toughnessPer' },
    untapTargetIfRenowned: { '': 'kind target', ...TARGET_FIELDS },
    addManaPerRemovedCounter: { '': 'counter kind produces' },
    watchTargetCreatureDamageDiesControllerLosesLife: { '': 'kind lifeLoss target', ...TARGET_FIELDS },
  } satisfies Readonly<Record<string, ForgeEffectShape>>,
  effects: {
    exileUncastEnteringCreaturesUntilEndOfTurn: {
      api: 'Effect',
      targets: [],
      deckHas: null,
      script: (_effect, ctx) => unmapped('exileUncastEnteringCreaturesUntilEndOfTurn', ctx.cardId, ctx.path),
    } satisfies ForgeEffectMapping<'exileUncastEnteringCreaturesUntilEndOfTurn'>,
    millCardsRepeatIfNonlandShareColor: {
      api: 'Mill',
      targets: ['targetOpponent', 'targetPlayer'],
      deckHas: null,
      script: (_effect, ctx) => unmapped('millCardsRepeatIfNonlandShareColor', ctx.cardId, ctx.path),
    } satisfies ForgeEffectMapping<'millCardsRepeatIfNonlandShareColor'>,
    revealOpponentTopCastSpellsFree: {
      api: 'Dig',
      targets: ['targetOpponent'],
      deckHas: null,
      script: (_effect, ctx) => unmapped('revealOpponentTopCastSpellsFree', ctx.cardId, ctx.path),
    } satisfies ForgeEffectMapping<'revealOpponentTopCastSpellsFree'>,
    revealTopXPutLandsOntoBattlefieldTapped: {
      api: 'Dig',
      targets: [],
      deckHas: null,
      script: (_effect, ctx) => unmapped('revealTopXPutLandsOntoBattlefieldTapped', ctx.cardId, ctx.path),
    } satisfies ForgeEffectMapping<'revealTopXPutLandsOntoBattlefieldTapped'>,
    revealTopToHandRestGraveyard: {
      api: 'Dig',
      targets: [],
      deckHas: null,
      script: (_effect, ctx) => unmapped('revealTopToHandRestGraveyard', ctx.cardId, ctx.path),
    } satisfies ForgeEffectMapping<'revealTopToHandRestGraveyard'>,
    revealHandMayChooseCardDiscardElseDiscard: {
      api: 'Discard',
      targets: ['targetOpponent'],
      deckHas: null,
      script: (_effect, ctx) => unmapped('revealHandMayChooseCardDiscardElseDiscard', ctx.cardId, ctx.path),
    } satisfies ForgeEffectMapping<'revealHandMayChooseCardDiscardElseDiscard'>,
    eachOpponentWithoutSubtypeLosesLife: {
      api: 'LoseLife',
      targets: [],
      deckHas: null,
      script: (_effect, ctx) => unmapped('eachOpponentWithoutSubtypeLosesLife', ctx.cardId, ctx.path),
    } satisfies ForgeEffectMapping<'eachOpponentWithoutSubtypeLosesLife'>,
    targetCreatureDealsPowerDamageToEachOtherCreatureAndEachOpponent: {
      api: 'DamageAll',
      targets: ['targetCreatureYouControl'],
      deckHas: null,
      script: (_effect, ctx) =>
        unmapped('targetCreatureDealsPowerDamageToEachOtherCreatureAndEachOpponent', ctx.cardId, ctx.path),
    } satisfies ForgeEffectMapping<'targetCreatureDealsPowerDamageToEachOtherCreatureAndEachOpponent'>,
    createTokenCopyOfTriggeringCreatureHasteExileEndStep: {
      api: 'CopyPermanent',
      targets: [],
      deckHas: null,
      script: (_effect, ctx) =>
        unmapped('createTokenCopyOfTriggeringCreatureHasteExileEndStep', ctx.cardId, ctx.path),
    } satisfies ForgeEffectMapping<'createTokenCopyOfTriggeringCreatureHasteExileEndStep'>,
    preventCombatDamageByFilterThisTurn: {
      api: 'Fog',
      targets: [],
      deckHas: null,
      script: (_effect, ctx) => unmapped('preventCombatDamageByFilterThisTurn', ctx.cardId, ctx.path),
    } satisfies ForgeEffectMapping<'preventCombatDamageByFilterThisTurn'>,
    shuffleHandAndOwnedPermanentsDrawPutLands: {
      api: 'ChangeZoneAll',
      targets: [],
      deckHas: null,
      script: (_effect, ctx) => unmapped('shuffleHandAndOwnedPermanentsDrawPutLands', ctx.cardId, ctx.path),
    } satisfies ForgeEffectMapping<'shuffleHandAndOwnedPermanentsDrawPutLands'>,
    revealTopIfCreatureDrawPowerGainToughness: {
      api: 'Reveal',
      targets: [],
      deckHas: null,
      script: (_effect, ctx) => unmapped('revealTopIfCreatureDrawPowerGainToughness', ctx.cardId, ctx.path),
    } satisfies ForgeEffectMapping<'revealTopIfCreatureDrawPowerGainToughness'>,
    returnNonlandPermanentsManaValueChosenXOrLess: {
      api: 'ChangeZoneAll',
      targets: [],
      deckHas: null,
      script: (_effect, ctx) =>
        unmapped('returnNonlandPermanentsManaValueChosenXOrLess', ctx.cardId, ctx.path),
    } satisfies ForgeEffectMapping<'returnNonlandPermanentsManaValueChosenXOrLess'>,
    dealDamageToEachOpponentAndGiveUpkeepDamageEmblem: {
      api: 'DamageEach',
      targets: [],
      deckHas: null,
      script: (_effect, ctx) =>
        unmapped('dealDamageToEachOpponentAndGiveUpkeepDamageEmblem', ctx.cardId, ctx.path),
    } satisfies ForgeEffectMapping<'dealDamageToEachOpponentAndGiveUpkeepDamageEmblem'>,
    returnTriggeringCreatureAtNextEndStep: {
      api: 'DelayedTrigger',
      targets: [],
      deckHas: null,
      script: (_effect, ctx) => unmapped('returnTriggeringCreatureAtNextEndStep', ctx.cardId, ctx.path),
    } satisfies ForgeEffectMapping<'returnTriggeringCreatureAtNextEndStep'>,
    regenerateAllOtherControlledCreatures: {
      api: 'RegenerateAll',
      targets: [],
      deckHas: null,
      script: (_effect, ctx) => unmapped('regenerateAllOtherControlledCreatures', ctx.cardId, ctx.path),
    } satisfies ForgeEffectMapping<'regenerateAllOtherControlledCreatures'>,
    pumpTriggeringCreaturePerOtherControlledCreature: {
      api: 'Pump',
      targets: [],
      deckHas: null,
      script: (_effect, ctx) =>
        unmapped('pumpTriggeringCreaturePerOtherControlledCreature', ctx.cardId, ctx.path),
    } satisfies ForgeEffectMapping<'pumpTriggeringCreaturePerOtherControlledCreature'>,
    untapTargetIfRenowned: {
      api: 'Untap',
      targets: ['thatCreature', 'targetCreature'],
      deckHas: null,
      script: (_effect, ctx) => unmapped('untapTargetIfRenowned', ctx.cardId, ctx.path),
    } satisfies ForgeEffectMapping<'untapTargetIfRenowned'>,
    addManaPerRemovedCounter: {
      api: 'Mana',
      targets: [],
      deckHas: null,
      script: (_effect, ctx) => unmapped('addManaPerRemovedCounter', ctx.cardId, ctx.path),
    } satisfies ForgeEffectMapping<'addManaPerRemovedCounter'>,
    watchTargetCreatureDamageDiesControllerLosesLife: {
      api: 'DelayedTrigger',
      targets: ['thatCreature', 'targetCreatureYouControl', 'targetCreature'],
      deckHas: null,
      script: (_effect, ctx) =>
        unmapped('watchTargetCreatureDamageDiesControllerLosesLife', ctx.cardId, ctx.path),
    } satisfies ForgeEffectMapping<'watchTargetCreatureDamageDiesControllerLosesLife'>,
  },
} as const;
