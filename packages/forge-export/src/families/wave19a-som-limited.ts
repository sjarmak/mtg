import type { ForgeEffectShape } from '../effect-fields';
import type { ForgeEffectMapping } from '../effect-script';
import { rejection } from '../rejection';

type UnmappedApi =
  | 'ChangeZone'
  | 'Destroy'
  | 'Pump'
  | 'DealDamage'
  | 'Token'
  | 'Counter'
  | 'Sacrifice'
  | 'Tap'
  | 'Untap'
  | 'PreventDamage'
  | 'GainLife'
  | 'LoseLife'
  | 'PutCounter'
  | 'Animate'
  | 'CopySpell'
  | 'Shuffle'
  | 'Reveal';

function unmapped<K extends string>(kind: K, api: UnmappedApi = 'ChangeZone'): ForgeEffectMapping<K & never> {
  return {
    api,
    targets: [],
    deckHas: null,
    script: (_effect: unknown, ctx: { cardId: string; path: string }) => ({
      ok: false,
      rejections: [
        rejection('UNMAPPED_EFFECT_KIND', ctx.cardId, ctx.path, `${kind} has no exact Forge mapping yet`),
      ],
    }),
  } as unknown as ForgeEffectMapping<K & never>;
}

const FIELDS = {
  destroyNonlandPermanentsMvXDamagedControllers: { '': 'kind printedSourceReference' },
  destroyNonlandPermanentsMvEqualsSourceCounters: { '': 'counter kind printedSourceReference' },
  destroyAllOtherPermanentsExcept: { '': 'excludeCardTypes excludeTokens kind' },
  destroyAllTappedCreatures: { '': 'kind' },
  targetPlayerSacrificesAttackingCreatures: { '': 'count kind metalcraftCount target' },
  tapTargetsAndUnattachEquipment: { '': 'count kind' },
  exileUntilNextEndStep: { '': 'kind printedSourceReference returnController target' },
  sacrificeSelfUnlessBounceControlled: { '': 'cardType kind' },
  sacrificeSelfUnlessDiscardCard: { '': 'kind printedSourceReference' },
  createTokensForEachAttachedEquipment: { '': 'color kind power printedSourceShortName subtype toughness' },
  preventAllDamageDealtByTargets: { '': 'kind maxTargets minTargets' },
  preventAllDamageFromChosenSourceToYou: { '': 'kind' },
  payXToGainXLife: { '': 'kind' },
  payManaToDealDamage: { '': 'amount kind manaCost printedSourceReference target' },
  returnTriggeringPermanentToOwnersHand: { '': 'kind' },
  loseLifeUnlessDiscard: { '': 'amount kind' },
  addCardTypeUntilEndOfTurn: { '': 'cardType kind target' },
  grantProtectionFromCardTypeUntilEndOfTurn: { '': 'cardType kind target' },
  creatureDealsPowerDamageToTargetWithKeyword: { '': 'keyword kind' },
  dealDamageToTwoDistinctTargets: { '': 'firstAmount kind secondAmount' },
  destroyLandAndDamageController: { '': 'amount kind' },
  destroyArtifactAndPumpSelfByManaValue: { '': 'kind printedSourceReference' },
  returnCardTypeFromGraveyardAndGainManaValueLife: { '': 'cardType kind' },
  destroyCreatureControllerLosesLifeCreaturesDiedThisTurn: { '': 'kind' },
  eachOpponentLosesXLifeYouGainLifeLost: { '': 'kind' },
  discardCardReturnSelfIfLand: { '': 'kind target' },
  revealTopDealMvDamageAndReturnIfLand: { '': 'kind target' },
  eachPlayerShufflesHandDrawsSameMetalcraftDamage: { '': 'kind' },
  sacrificeTargetThenRevealUntilPutOntoBattlefield: { '': 'cardType kind' },
  revealTopXPutPermanentsMvAtMostXRestGraveyard: { '': 'kind' },
  gainControlOfEquipmentAndAttachUntilEndOfTurn: { '': 'kind printedSourceReference' },
  tapXUntappedSubtypePumpAndDamage: { '': 'kind printedSourceReference subtype' },
  returnOpponentGraveyardCardMvXTappedAndMillX: { '': 'cardTypes kind' },
  putCountersOnEachCreatureTargetPlayerControls: { '': 'count counter kind target' },
  putCountersOnEachOtherCreature: { '': 'count counter kind' },
  putCountersOnAnyNumberControlledLands: { '': 'color count counter kind power subtype toughness' },
  becomeArtifactCreatureWithCounterPt: { '': 'counter kind printedSourceReference subtype' },
  imprintExileCardFromHand: { '': 'filter kind' },
  imprintLookTopExileFaceDownRestBottom: { '': 'count kind' },
  turnLinkedExileFaceUpPutIfCreature: { '': 'kind' },
  imprintExileTriggeringCardReplacingPrevious: { '': 'kind printedSourceReference' },
  createTokenCopyOfLinkedExile: {
    '': 'exileAtNextEndStep grantHaste kind printedSourceReference printedXIsManaValue',
  },
  imprintSearchLibraryLand: { '': 'kind' },
  returnTriggeringCardAndAttachSelfIfPaid: { '': 'kind manaCost printedSourceReference' },
  sacrificeUnattachedPermanent: { '': 'kind' },
  copySpellTargetingOnlySingleSubtype: { '': 'kind subtype' },
  tapTargetArtifactLockWhileSourceTapped: { '': 'kind printedSourceReference' },
  untapEachOtherMatchingYouControl: { '': 'cardType kind subtype' },
  counterTargetSpellTargetingControlledPermanent: { '': 'kind' },
  nameNonlandCardAndExileAllPlayerZones: { '': 'kind target' },
} satisfies Readonly<Record<string, ForgeEffectShape>>;

const row = <K extends keyof typeof FIELDS>(kind: K, api: UnmappedApi = 'ChangeZone') =>
  unmapped(kind, api) as unknown as ForgeEffectMapping<K>;

export const wave19aSomLimitedForge = {
  fields: FIELDS,
  effects: {
    destroyNonlandPermanentsMvXDamagedControllers: row(
      'destroyNonlandPermanentsMvXDamagedControllers',
      'Destroy',
    ),
    destroyNonlandPermanentsMvEqualsSourceCounters: row(
      'destroyNonlandPermanentsMvEqualsSourceCounters',
      'Destroy',
    ),
    destroyAllOtherPermanentsExcept: row('destroyAllOtherPermanentsExcept', 'Destroy'),
    destroyAllTappedCreatures: row('destroyAllTappedCreatures', 'Destroy'),
    targetPlayerSacrificesAttackingCreatures: row('targetPlayerSacrificesAttackingCreatures', 'Sacrifice'),
    tapTargetsAndUnattachEquipment: row('tapTargetsAndUnattachEquipment', 'Tap'),
    exileUntilNextEndStep: row('exileUntilNextEndStep', 'ChangeZone'),
    sacrificeSelfUnlessBounceControlled: row('sacrificeSelfUnlessBounceControlled', 'Sacrifice'),
    sacrificeSelfUnlessDiscardCard: row('sacrificeSelfUnlessDiscardCard', 'Sacrifice'),
    createTokensForEachAttachedEquipment: row('createTokensForEachAttachedEquipment', 'Token'),
    preventAllDamageDealtByTargets: row('preventAllDamageDealtByTargets', 'PreventDamage'),
    preventAllDamageFromChosenSourceToYou: row('preventAllDamageFromChosenSourceToYou', 'PreventDamage'),
    payXToGainXLife: row('payXToGainXLife', 'GainLife'),
    payManaToDealDamage: row('payManaToDealDamage', 'DealDamage'),
    returnTriggeringPermanentToOwnersHand: row('returnTriggeringPermanentToOwnersHand', 'ChangeZone'),
    loseLifeUnlessDiscard: row('loseLifeUnlessDiscard', 'LoseLife'),
    addCardTypeUntilEndOfTurn: row('addCardTypeUntilEndOfTurn', 'Animate'),
    grantProtectionFromCardTypeUntilEndOfTurn: row('grantProtectionFromCardTypeUntilEndOfTurn', 'Pump'),
    creatureDealsPowerDamageToTargetWithKeyword: row(
      'creatureDealsPowerDamageToTargetWithKeyword',
      'DealDamage',
    ),
    dealDamageToTwoDistinctTargets: row('dealDamageToTwoDistinctTargets', 'DealDamage'),
    destroyLandAndDamageController: row('destroyLandAndDamageController', 'Destroy'),
    destroyArtifactAndPumpSelfByManaValue: row('destroyArtifactAndPumpSelfByManaValue', 'Destroy'),
    returnCardTypeFromGraveyardAndGainManaValueLife: row(
      'returnCardTypeFromGraveyardAndGainManaValueLife',
      'ChangeZone',
    ),
    destroyCreatureControllerLosesLifeCreaturesDiedThisTurn: row(
      'destroyCreatureControllerLosesLifeCreaturesDiedThisTurn',
      'Destroy',
    ),
    eachOpponentLosesXLifeYouGainLifeLost: row('eachOpponentLosesXLifeYouGainLifeLost', 'LoseLife'),
    discardCardReturnSelfIfLand: row('discardCardReturnSelfIfLand', 'ChangeZone'),
    revealTopDealMvDamageAndReturnIfLand: row('revealTopDealMvDamageAndReturnIfLand', 'DealDamage'),
    eachPlayerShufflesHandDrawsSameMetalcraftDamage: row(
      'eachPlayerShufflesHandDrawsSameMetalcraftDamage',
      'Shuffle',
    ),
    sacrificeTargetThenRevealUntilPutOntoBattlefield: row(
      'sacrificeTargetThenRevealUntilPutOntoBattlefield',
      'Reveal',
    ),
    revealTopXPutPermanentsMvAtMostXRestGraveyard: row(
      'revealTopXPutPermanentsMvAtMostXRestGraveyard',
      'Reveal',
    ),
    gainControlOfEquipmentAndAttachUntilEndOfTurn: row(
      'gainControlOfEquipmentAndAttachUntilEndOfTurn',
      'ChangeZone',
    ),
    tapXUntappedSubtypePumpAndDamage: row('tapXUntappedSubtypePumpAndDamage', 'DealDamage'),
    returnOpponentGraveyardCardMvXTappedAndMillX: row(
      'returnOpponentGraveyardCardMvXTappedAndMillX',
      'ChangeZone',
    ),
    putCountersOnEachCreatureTargetPlayerControls: row(
      'putCountersOnEachCreatureTargetPlayerControls',
      'PutCounter',
    ),
    putCountersOnEachOtherCreature: row('putCountersOnEachOtherCreature', 'PutCounter'),
    putCountersOnAnyNumberControlledLands: row('putCountersOnAnyNumberControlledLands', 'PutCounter'),
    becomeArtifactCreatureWithCounterPt: row('becomeArtifactCreatureWithCounterPt', 'Animate'),
    imprintExileCardFromHand: row('imprintExileCardFromHand', 'ChangeZone'),
    imprintLookTopExileFaceDownRestBottom: row('imprintLookTopExileFaceDownRestBottom', 'ChangeZone'),
    turnLinkedExileFaceUpPutIfCreature: row('turnLinkedExileFaceUpPutIfCreature', 'ChangeZone'),
    imprintExileTriggeringCardReplacingPrevious: row(
      'imprintExileTriggeringCardReplacingPrevious',
      'ChangeZone',
    ),
    createTokenCopyOfLinkedExile: row('createTokenCopyOfLinkedExile', 'Token'),
    imprintSearchLibraryLand: row('imprintSearchLibraryLand', 'ChangeZone'),
    returnTriggeringCardAndAttachSelfIfPaid: row('returnTriggeringCardAndAttachSelfIfPaid', 'ChangeZone'),
    sacrificeUnattachedPermanent: row('sacrificeUnattachedPermanent', 'Sacrifice'),
    copySpellTargetingOnlySingleSubtype: row('copySpellTargetingOnlySingleSubtype', 'CopySpell'),
    tapTargetArtifactLockWhileSourceTapped: row('tapTargetArtifactLockWhileSourceTapped', 'Tap'),
    untapEachOtherMatchingYouControl: row('untapEachOtherMatchingYouControl', 'Untap'),
    counterTargetSpellTargetingControlledPermanent: row(
      'counterTargetSpellTargetingControlledPermanent',
      'Counter',
    ),
    nameNonlandCardAndExileAllPlayerZones: row('nameNonlandCardAndExileAllPlayerZones', 'ChangeZone'),
  },
} as const;
