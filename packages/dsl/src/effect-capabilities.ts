/**
 * The policy facts downstream readers need when a new effect primitive lands.
 *
 * Execution, validation, Forge export, and pricing keep their own total tables
 * because those rows contain package-owned behavior. These two classifications
 * are different: they were repeated as exhaustive switches whose arms mostly
 * selected an existing policy family. Keeping that selection beside the effect
 * vocabulary makes one new primitive declare its intent once while each reader
 * still owns the implementation of the selected family.
 */
import type { AnyEffectKind } from './effects';
import { FAMILY_CAPABILITIES } from './families';

export type EffectHarmfulness = 'beneficial' | 'harmful' | 'counterDelta' | 'pumpDelta' | 'targetedGraveyard';

export type EffectTargetScoring =
  | 'animate'
  | 'animateLand'
  | 'basePt'
  | 'blink'
  | 'bounce'
  | 'chooseDiscard'
  | 'chooseFromRevealedHand'
  | 'control'
  | 'copyNext'
  | 'counterSpell'
  | 'counters'
  | 'damage'
  | 'destroy'
  | 'discard'
  | 'draw'
  | 'emblem'
  | 'exile'
  | 'fight'
  | 'flipCoin'
  | 'forceAttack'
  | 'gainLife'
  | 'grantKeyword'
  | 'graveyardExile'
  | 'graveyardPurge'
  | 'loseGame'
  | 'loseLife'
  | 'libraryDig'
  | 'lure'
  | 'mana'
  | 'monstrosity'
  | 'mill'
  | 'preventDamage'
  | 'pump'
  | 'reanimate'
  | 'removeAllCounters'
  | 'removeCounters'
  | 'adjustEachCounterKind'
  | 'returnToHand'
  | 'sacrifice'
  | 'setLife'
  | 'setPlayerLife'
  | 'sourceControlTransfer'
  | 'tap'
  | 'token'
  | 'unblockable'
  | 'untap'
  | 'zero';

export interface EffectCapability {
  readonly harmfulness: EffectHarmfulness;
  readonly targetScoring: EffectTargetScoring;
  /**
   * Explicit standard landing state for a kernel-complete primitive that has
   * not yet earned either a Forge form or generator promotion.
   *
   * Absence means the existing primitive is integrated at the Forge boundary.
   * The partial branch carries a reason so a partial primitive cannot hide
   * behind an empty policy value. Forge conformance binds this declaration to its
   * refusal row; model-schema tests bind it to the hand-authored-only side.
   */
  readonly implementation?: {
    readonly kind: 'declaredPartial';
    readonly reason: string;
  };
}

/** Named guard: a primitive cannot compile until both policies are declared. */
export const EFFECT_CAPABILITIES = {
  dealDamage: { harmfulness: 'harmful', targetScoring: 'damage' },
  destroyPermanent: { harmfulness: 'harmful', targetScoring: 'destroy' },
  pumpUntilEndOfTurn: { harmfulness: 'pumpDelta', targetScoring: 'pump' },
  drawCards: { harmfulness: 'beneficial', targetScoring: 'draw' },
  gainLife: { harmfulness: 'beneficial', targetScoring: 'gainLife' },
  counterSpell: { harmfulness: 'beneficial', targetScoring: 'counterSpell' },
  createToken: { harmfulness: 'beneficial', targetScoring: 'token' },
  createTokenMillRepeat: { harmfulness: 'beneficial', targetScoring: 'zero' },
  sacrificeCreatureForReflexiveDestroy: { harmfulness: 'beneficial', targetScoring: 'zero' },
  tapPermanent: { harmfulness: 'harmful', targetScoring: 'tap' },
  returnToHand: { harmfulness: 'harmful', targetScoring: 'returnToHand' },
  millCards: { harmfulness: 'harmful', targetScoring: 'mill' },
  putCounters: { harmfulness: 'counterDelta', targetScoring: 'counters' },
  exileTarget: { harmfulness: 'harmful', targetScoring: 'exile' },
  scry: { harmfulness: 'beneficial', targetScoring: 'zero' },
  surveil: { harmfulness: 'beneficial', targetScoring: 'zero' },
  explore: { harmfulness: 'beneficial', targetScoring: 'zero' },
  proliferate: { harmfulness: 'beneficial', targetScoring: 'zero' },
  investigate: { harmfulness: 'beneficial', targetScoring: 'zero' },
  returnFromGraveyard: { harmfulness: 'beneficial', targetScoring: 'reanimate' },
  populate: { harmfulness: 'beneficial', targetScoring: 'zero' },
  createTokenCopyOfSelf: { harmfulness: 'beneficial', targetScoring: 'zero' },
  revealHand: { harmfulness: 'harmful', targetScoring: 'zero' },
  revealRandomCardFromHand: { harmfulness: 'harmful', targetScoring: 'zero' },
  playRandomHandCardWithoutPayingManaCost: { harmfulness: 'beneficial', targetScoring: 'zero' },
  fight: { harmfulness: 'harmful', targetScoring: 'fight' },
  addMana: { harmfulness: 'beneficial', targetScoring: 'mana' },
  createEmblem: { harmfulness: 'beneficial', targetScoring: 'emblem' },
  giveEmblem: { harmfulness: 'harmful', targetScoring: 'emblem' },
  putThreeCountersAndAnimateArtifact: { harmfulness: 'beneficial', targetScoring: 'zero' },
  untapArtifactOrCreatureAndCounterIfArtifactCreature: { harmfulness: 'beneficial', targetScoring: 'zero' },
  shuffleLibrary: { harmfulness: 'beneficial', targetScoring: 'zero' },
  exileTopWithLinkedSpirit: { harmfulness: 'beneficial', targetScoring: 'zero' },
  revealTopCards: { harmfulness: 'beneficial', targetScoring: 'zero' },
  putOnLibrary: { harmfulness: 'harmful', targetScoring: 'bounce' },
  exileGraveyard: { harmfulness: 'targetedGraveyard', targetScoring: 'graveyardExile' },
  shuffleGraveyardIntoLibrary: { harmfulness: 'beneficial', targetScoring: 'zero' },
  shuffleTargetCardsFromGraveyardIntoLibrary: {
    harmfulness: 'targetedGraveyard',
    targetScoring: 'graveyardExile',
  },
  searchLibrary: { harmfulness: 'beneficial', targetScoring: 'libraryDig' },
  discardCards: { harmfulness: 'harmful', targetScoring: 'discard' },
  chooseDiscard: { harmfulness: 'harmful', targetScoring: 'chooseDiscard' },
  loseLife: { harmfulness: 'harmful', targetScoring: 'loseLife' },
  setLife: { harmfulness: 'beneficial', targetScoring: 'setLife' },
  setPlayerLifeTotal: { harmfulness: 'harmful', targetScoring: 'setPlayerLife' },
  preventCombatDamage: { harmfulness: 'beneficial', targetScoring: 'zero' },
  chooseBlockersThisCombat: { harmfulness: 'beneficial', targetScoring: 'zero' },
  chooseFromGraveyard: { harmfulness: 'beneficial', targetScoring: 'zero' },
  chooseFromHand: { harmfulness: 'beneficial', targetScoring: 'zero' },
  preventAllDamageToTarget: { harmfulness: 'beneficial', targetScoring: 'preventDamage' },
  preventNextDamage: { harmfulness: 'beneficial', targetScoring: 'preventDamage' },
  untapPermanent: { harmfulness: 'beneficial', targetScoring: 'untap' },
  tapOrUntapPermanent: { harmfulness: 'beneficial', targetScoring: 'zero' },
  sacrificeSelfIfEnchantedCreatureHasCounters: { harmfulness: 'harmful', targetScoring: 'zero' },
  grantProtectionFromChosenColorUntilEndOfTurn: { harmfulness: 'beneficial', targetScoring: 'grantKeyword' },
  grantChosenKeywordUntilEndOfTurn: { harmfulness: 'beneficial', targetScoring: 'grantKeyword' },
  removeAllCounters: { harmfulness: 'harmful', targetScoring: 'removeAllCounters' },
  exileTopLibrary: { harmfulness: 'harmful', targetScoring: 'zero' },
  untapPermanents: { harmfulness: 'beneficial', targetScoring: 'zero' },
  skipNextUntap: { harmfulness: 'harmful', targetScoring: 'tap' },
  grantKeywordUntilEndOfTurn: { harmfulness: 'beneficial', targetScoring: 'grantKeyword' },
  cantBeRegeneratedThisTurn: { harmfulness: 'harmful', targetScoring: 'zero' },
  cantBeBlockedThisTurn: { harmfulness: 'beneficial', targetScoring: 'unblockable' },
  cantBlockThisTurn: { harmfulness: 'harmful', targetScoring: 'lure' },
  blocksThisTurnIfAble: { harmfulness: 'harmful', targetScoring: 'lure' },
  canBlockAdditionalCreatureThisTurn: { harmfulness: 'beneficial', targetScoring: 'zero' },
  mustBeBlockedThisTurnIfAble: { harmfulness: 'beneficial', targetScoring: 'lure' },
  watchCreatureDiesThisTurn: { harmfulness: 'harmful', targetScoring: 'zero' },
  attacksYouThisTurnIfAble: { harmfulness: 'harmful', targetScoring: 'lure' },
  blocksSourceThisTurnIfAble: { harmfulness: 'harmful', targetScoring: 'lure' },
  cantBlockSourceThisTurn: { harmfulness: 'harmful', targetScoring: 'lure' },
  sacrificeSelf: { harmfulness: 'beneficial', targetScoring: 'zero' },
  sacrificePermanent: { harmfulness: 'harmful', targetScoring: 'sacrifice' },
  keepPermanentOfEachTypeThenSacrificeRest: { harmfulness: 'harmful', targetScoring: 'zero' },
  separateIntoPilesSacrifice: { harmfulness: 'harmful', targetScoring: 'zero' },
  setBasePtUntilEndOfTurn: { harmfulness: 'harmful', targetScoring: 'basePt' },
  returnSourceFromGraveyard: { harmfulness: 'beneficial', targetScoring: 'zero' },
  returnDepartedSourceToOwnerHand: { harmfulness: 'beneficial', targetScoring: 'zero' },
  putDepartedSourceOnTopOfOwnerLibrary: { harmfulness: 'beneficial', targetScoring: 'zero' },
  shuffleSourceIntoOwnerLibrary: { harmfulness: 'beneficial', targetScoring: 'zero' },
  setColorsUntilEndOfTurn: { harmfulness: 'beneficial', targetScoring: 'zero' },
  attacksThisTurnIfAble: { harmfulness: 'harmful', targetScoring: 'lure' },
  creaturesAttackSourceNextTurnIfAble: { harmfulness: 'harmful', targetScoring: 'forceAttack' },
  creatureAttacksSourceNextTurnIfAble: { harmfulness: 'harmful', targetScoring: 'zero' },
  shuffleHandsAndGraveyardsIntoLibraries: { harmfulness: 'beneficial', targetScoring: 'zero' },
  exileThisSpell: { harmfulness: 'beneficial', targetScoring: 'zero' },
  moveSourceLinkedExile: { harmfulness: 'beneficial', targetScoring: 'zero' },
  exileNonbasicGraveyardAndMatchingLibrary: { harmfulness: 'harmful', targetScoring: 'graveyardPurge' },
  eachPlayerNamesCardThenRevealsTop: { harmfulness: 'beneficial', targetScoring: 'zero' },
  nameNonlandCardAndExileMatchingOpponentZones: {
    harmfulness: 'harmful',
    targetScoring: 'graveyardPurge',
  },
  searchLibraryThenOwnerNamesCard: { harmfulness: 'harmful', targetScoring: 'zero' },
  revealUntilCreatureCards: { harmfulness: 'beneficial', targetScoring: 'zero' },
  revealTopCardsToHandMatching: { harmfulness: 'beneficial', targetScoring: 'zero' },
  revealTopCardToHandIfMatching: { harmfulness: 'beneficial', targetScoring: 'zero' },
  exileTopCardsMayPlay: { harmfulness: 'beneficial', targetScoring: 'libraryDig' },
  exileTopCardsPutOntoBattlefield: { harmfulness: 'beneficial', targetScoring: 'libraryDig' },
  canAttackThisTurnAsThoughNoDefender: { harmfulness: 'beneficial', targetScoring: 'zero' },
  gainControlUntilEndOfTurn: { harmfulness: 'harmful', targetScoring: 'control' },
  targetPlayerGainsControlOfSelfPermanent: {
    harmfulness: 'harmful',
    targetScoring: 'sourceControlTransfer',
  },
  preventAllDamageToYouAndCreaturesYouControl: { harmfulness: 'beneficial', targetScoring: 'zero' },
  cantCastSpellsThisTurn: { harmfulness: 'beneficial', targetScoring: 'zero' },
  castSorceriesAsThoughFlashUntilYourNextTurn: { harmfulness: 'beneficial', targetScoring: 'zero' },
  rollForLootBox: { harmfulness: 'beneficial', targetScoring: 'zero' },
  protectSpellsAndCreaturesFromSpellColorsThisTurn: { harmfulness: 'beneficial', targetScoring: 'zero' },
  changeSpellTargets: { harmfulness: 'beneficial', targetScoring: 'zero' },
  changeTargetToSelf: { harmfulness: 'beneficial', targetScoring: 'zero' },
  extraLandPlayThisTurn: { harmfulness: 'beneficial', targetScoring: 'zero' },
  copySpell: { harmfulness: 'beneficial', targetScoring: 'zero' },
  copyNextInstantOrSorceryThisTurn: { harmfulness: 'beneficial', targetScoring: 'copyNext' },
  flipCoin: { harmfulness: 'beneficial', targetScoring: 'flipCoin' },
  revealTopCardToHand: { harmfulness: 'beneficial', targetScoring: 'zero' },
  revealTopCardMayCastSharingType: { harmfulness: 'beneficial', targetScoring: 'zero' },
  preventNextDamageToYouAndRetaliate: { harmfulness: 'harmful', targetScoring: 'damage' },
  redirectNextDamageFromChosenSource: { harmfulness: 'harmful', targetScoring: 'damage' },
  animateLandWhileSourceOnBattlefield: { harmfulness: 'beneficial', targetScoring: 'animateLand' },
  animateSourceUntilEndOfTurn: { harmfulness: 'beneficial', targetScoring: 'animate' },
  animateTargetLands: { harmfulness: 'beneficial', targetScoring: 'animate' },
  gainControl: { harmfulness: 'harmful', targetScoring: 'control' },
  addSubtype: { harmfulness: 'beneficial', targetScoring: 'zero' },
  returnSourceAuraAttached: { harmfulness: 'harmful', targetScoring: 'destroy' },
  regeneratePermanent: { harmfulness: 'beneficial', targetScoring: 'zero' },
  loseGame: { harmfulness: 'harmful', targetScoring: 'loseGame' },
  takeExtraTurn: { harmfulness: 'beneficial', targetScoring: 'zero' },
  givePoisonCounters: { harmfulness: 'harmful', targetScoring: 'zero' },
  winGame: { harmfulness: 'beneficial', targetScoring: 'zero' },
  exileColoredPermanentsManaValueChosenX: { harmfulness: 'harmful', targetScoring: 'zero' },
  chooseUpToSevenPermanentsFromHand: { harmfulness: 'beneficial', targetScoring: 'zero' },
  doubleSourceCounters: { harmfulness: 'beneficial', targetScoring: 'zero' },
  monstrosity: { harmfulness: 'beneficial', targetScoring: 'monstrosity' },
  reorderTopLibrary: { harmfulness: 'beneficial', targetScoring: 'zero' },
  selectFromTopLibrary: { harmfulness: 'beneficial', targetScoring: 'zero' },
  separateTopLibraryIntoPiles: { harmfulness: 'beneficial', targetScoring: 'zero' },
  destroyAttachedPermanents: { harmfulness: 'harmful', targetScoring: 'zero' },
  exchangeControl: { harmfulness: 'beneficial', targetScoring: 'zero' },
  chooseFromBattlefield: { harmfulness: 'beneficial', targetScoring: 'zero' },
  pairCreatures: { harmfulness: 'beneficial', targetScoring: 'zero' },
  blinkPermanent: { harmfulness: 'beneficial', targetScoring: 'blink' },
  putSourceAndTargetOnOwnersLibrariesThenShuffle: { harmfulness: 'harmful', targetScoring: 'bounce' },
  petrifyCreature: { harmfulness: 'harmful', targetScoring: 'destroy' },
  preventCombatDamageToYou: { harmfulness: 'beneficial', targetScoring: 'zero' },
  transformCreatureUntilEndOfTurn: { harmfulness: 'harmful', targetScoring: 'destroy' },
  detainPermanent: { harmfulness: 'harmful', targetScoring: 'tap' },
  attachSource: { harmfulness: 'beneficial', targetScoring: 'zero' },
  returnSourceAuraToOwnerHand: { harmfulness: 'beneficial', targetScoring: 'zero' },
  additionalCombatPhase: { harmfulness: 'beneficial', targetScoring: 'zero' },
  grantFlashbackUntilEndOfTurn: { harmfulness: 'beneficial', targetScoring: 'zero' },
  transformSelf: { harmfulness: 'beneficial', targetScoring: 'zero' },
  revealTopCardMayPlayOrExile: { harmfulness: 'beneficial', targetScoring: 'zero' },
  revealTopCardBranchByType: { harmfulness: 'beneficial', targetScoring: 'zero' },
  eachPlayerDiscardsHandDrawsGreatest: { harmfulness: 'beneficial', targetScoring: 'zero' },
  chooseCardInHandDiscardRest: { harmfulness: 'harmful', targetScoring: 'discard' },
  setCreatureCharacteristicsUntilEndOfTurn: { harmfulness: 'harmful', targetScoring: 'zero' },
  sacrificeSelfAtEndOfCombat: { harmfulness: 'beneficial', targetScoring: 'zero' },
  skipNextCombatPhase: { harmfulness: 'harmful', targetScoring: 'zero' },
  endTheTurn: { harmfulness: 'beneficial', targetScoring: 'zero' },
  drawCardsWhenCreatureDealsCombatDamageThisTurn: { harmfulness: 'beneficial', targetScoring: 'zero' },
  controlPlayerNextTurn: { harmfulness: 'harmful', targetScoring: 'zero' },
  searchZonesForCardAndAttach: { harmfulness: 'beneficial', targetScoring: 'zero' },
  searchLibraryForCopiesOfControlledCreatures: { harmfulness: 'beneficial', targetScoring: 'zero' },
  scrambleControl: { harmfulness: 'beneficial', targetScoring: 'zero' },
  putSourceCardOnTopOfLibrary: { harmfulness: 'beneficial', targetScoring: 'zero' },
  transformMatching: { harmfulness: 'beneficial', targetScoring: 'zero' },
  preventCombatDamageExceptBySubtypes: { harmfulness: 'beneficial', targetScoring: 'zero' },
  dealDamageToTargetAndControlledCreature: { harmfulness: 'harmful', targetScoring: 'damage' },
  moveCounter: { harmfulness: 'beneficial', targetScoring: 'zero' },
  moveAura: { harmfulness: 'beneficial', targetScoring: 'zero' },
  revealTopCardLandToBattlefieldOrHand: { harmfulness: 'beneficial', targetScoring: 'zero' },
  searchLibraryExileThenOpponentMayReturnOrDraw: { harmfulness: 'beneficial', targetScoring: 'zero' },
  lookAtTopPutMatchingToBattlefield: { harmfulness: 'beneficial', targetScoring: 'zero' },
  lookAtTopRevealToHandRestBottom: { harmfulness: 'beneficial', targetScoring: 'zero' },
  returnAllFromYourGraveyardToHand: { harmfulness: 'beneficial', targetScoring: 'zero' },
  grantNoMaximumHandSizeForRestOfGame: { harmfulness: 'beneficial', targetScoring: 'zero' },
  lookAtTopMayCastFree: { harmfulness: 'beneficial', targetScoring: 'zero' },
  becomeCopyOfTargetExceptSelfAbility: { harmfulness: 'beneficial', targetScoring: 'zero' },
  animateTargetArtifact: { harmfulness: 'beneficial', targetScoring: 'animate' },
  createTokenCopyOfTriggeringObject: { harmfulness: 'beneficial', targetScoring: 'zero' },
  imprintEachPlayerTopCards: { harmfulness: 'beneficial', targetScoring: 'zero' },
  exileTriggeringSpellMayCastOtherLinked: { harmfulness: 'harmful', targetScoring: 'zero' },
  attachTargetEquipmentToTargetCreature: { harmfulness: 'beneficial', targetScoring: 'zero' },
  exileSelfUnlessSacrificeAnotherCreature: { harmfulness: 'harmful', targetScoring: 'zero' },
  opponentMayTakeDamageToSacrificeSelf: { harmfulness: 'harmful', targetScoring: 'zero' },
  sacrificeRandomPermanentRepeatIfNonland: { harmfulness: 'harmful', targetScoring: 'zero' },
  sacrificeSelfUnlessPayManaPerOtherCreature: { harmfulness: 'harmful', targetScoring: 'zero' },
  exileXPerPlayerPermanentsOrHand: { harmfulness: 'harmful', targetScoring: 'zero' },
  attachAurasToSelf: { harmfulness: 'beneficial', targetScoring: 'zero' },
  castSpellsAsThoughFlashThisTurn: { harmfulness: 'beneficial', targetScoring: 'zero' },
  putCardFromHandOnBottomOfLibrary: { harmfulness: 'beneficial', targetScoring: 'zero' },
  forEachCreatureSacrificeUnlessPayLife: { harmfulness: 'harmful', targetScoring: 'zero' },
  exileTopPermanentRepeat: { harmfulness: 'beneficial', targetScoring: 'zero' },
  orderedTypeSacrifice: { harmfulness: 'harmful', targetScoring: 'zero' },
  exileOpponentLibraryUntilNonlandMayCastFree: { harmfulness: 'beneficial', targetScoring: 'zero' },
  preventAllCombatDamageToAndBySourceThisTurn: { harmfulness: 'beneficial', targetScoring: 'zero' },
  preventAllCombatDamageByOtherCreaturesThisTurn: { harmfulness: 'beneficial', targetScoring: 'zero' },
  allCreaturesAbleToBlockTargetDoSoThisTurn: { harmfulness: 'beneficial', targetScoring: 'lure' },
  preventNextDamageToYouAndPermanentsAndRetaliate: { harmfulness: 'harmful', targetScoring: 'damage' },
  copyEnchantedCreatureOntoOtherNontokenControlledCreatures: {
    harmfulness: 'beneficial',
    targetScoring: 'zero',
  },
  switchPowerAndToughnessUntilEndOfTurn: { harmfulness: 'beneficial', targetScoring: 'zero' },
  becomeCopyUntilEndOfTurn: { harmfulness: 'beneficial', targetScoring: 'zero' },
  attachAuraToCreature: { harmfulness: 'beneficial', targetScoring: 'zero' },
  sacrificeAllMatching: { harmfulness: 'harmful', targetScoring: 'zero' },
  returnTriggeringCardToBattlefieldUnderYourControl: { harmfulness: 'beneficial', targetScoring: 'zero' },
  tapAnyNumberOfCreaturesGainLifePer: { harmfulness: 'beneficial', targetScoring: 'zero' },
  exileTopMayCastFree: { harmfulness: 'beneficial', targetScoring: 'zero' },
  castFromOutsideGame: { harmfulness: 'beneficial', targetScoring: 'zero' },
  lookAtTopLibrary: { harmfulness: 'beneficial', targetScoring: 'zero' },
  revealTopCardManaValuePayoff: { harmfulness: 'beneficial', targetScoring: 'zero' },
  revealUntilNonlandDealDamageAndPutInHand: { harmfulness: 'harmful', targetScoring: 'damage' },
  returnCardAtRandomFromGraveyard: { harmfulness: 'beneficial', targetScoring: 'zero' },
  searchLibraryOpponentSplitsToGraveyardAndHand: { harmfulness: 'beneficial', targetScoring: 'zero' },
  shuffleCardFromHandIntoLibrary: { harmfulness: 'beneficial', targetScoring: 'zero' },
  targetOpponentRevealsHandChooseToLibrary: { harmfulness: 'harmful', targetScoring: 'zero' },
  equalizeLifeToLowest: { harmfulness: 'harmful', targetScoring: 'zero' },
  exileXCardsFromGraveyardDrain: { harmfulness: 'harmful', targetScoring: 'zero' },
  removeKeywordUntilEndOfTurn: { harmfulness: 'harmful', targetScoring: 'zero' },
  eachControlledSubtypeDealsPowerDamage: { harmfulness: 'harmful', targetScoring: 'damage' },
  exileTargetsCreateTokenPerController: { harmfulness: 'harmful', targetScoring: 'zero' },
  counterSpellCreateToken: { harmfulness: 'harmful', targetScoring: 'zero' },
  createTokenEachOpponent: { harmfulness: 'harmful', targetScoring: 'zero' },
  damageCantBePreventedThisTurn: { harmfulness: 'beneficial', targetScoring: 'zero' },
  grantOpponentHexproofUntilEndOfTurn: { harmfulness: 'beneficial', targetScoring: 'grantKeyword' },
  loseKeywordUntilEndOfTurn: { harmfulness: 'harmful', targetScoring: 'zero' },
  chooseCardTypeEachPlayerSacrifices: { harmfulness: 'harmful', targetScoring: 'zero' },
  doubleTargetControllerLifeTotal: { harmfulness: 'beneficial', targetScoring: 'zero' },
  putSelfAndBlockedCreaturesOnOwnersLibrariesThenShuffle: {
    harmfulness: 'harmful',
    targetScoring: 'bounce',
  },
  sacrificeSelfUnlessReturnLand: { harmfulness: 'harmful', targetScoring: 'zero' },
  sacrificeSelfUnlessSacrificeLand: { harmfulness: 'harmful', targetScoring: 'zero' },
  revealAndChooseDiscard: { harmfulness: 'harmful', targetScoring: 'zero' },
  revealAllMatchingAndDiscard: { harmfulness: 'harmful', targetScoring: 'zero' },
  defendingPlayerRevealsTopIfLandToHand: { harmfulness: 'beneficial', targetScoring: 'zero' },
  untapAllAttackingCreatures: { harmfulness: 'beneficial', targetScoring: 'zero' },
  putBlazeCounterOnLand: { harmfulness: 'harmful', targetScoring: 'zero' },
  putMatchingCardFromHandOntoBattlefield: { harmfulness: 'beneficial', targetScoring: 'zero' },
  lookAtTopCardsMayPutCreatureOntoBattlefield: { harmfulness: 'beneficial', targetScoring: 'zero' },
  lookAtTopCardMayPutLandTapped: { harmfulness: 'beneficial', targetScoring: 'zero' },
  controlTargetPlayerNextTurn: { harmfulness: 'harmful', targetScoring: 'zero' },
  castMatchingFromGraveyardWithoutPayingManaCost: { harmfulness: 'beneficial', targetScoring: 'zero' },
  skipNextTurn: { harmfulness: 'harmful', targetScoring: 'zero' },
  loseHalfLifeRoundedUp: { harmfulness: 'harmful', targetScoring: 'damage' },
  destroyCreatureAndCreateTokenWithItsStats: { harmfulness: 'harmful', targetScoring: 'destroy' },
  copyTriggeringSpell: { harmfulness: 'beneficial', targetScoring: 'copyNext' },
  doubleDamageFromYourSourcesThisTurn: { harmfulness: 'beneficial', targetScoring: 'zero' },
  putCountersOnCreaturesEnteredThisTurn: { harmfulness: 'beneficial', targetScoring: 'zero' },
  exileAnyNumberOfTargetSpells: { harmfulness: 'harmful', targetScoring: 'zero' },
  // Rows a family declares in `./families` follow, in registry order.
  ...FAMILY_CAPABILITIES,
} satisfies Readonly<Record<AnyEffectKind, EffectCapability>>;

/** The literal key union carried by partial rows in the capability declaration. */
export type DeclaredPartialEffectKind = {
  [K in keyof typeof EFFECT_CAPABILITIES]: (typeof EFFECT_CAPABILITIES)[K] extends {
    readonly implementation: { readonly kind: 'declaredPartial' };
  }
    ? K
    : never;
}[keyof typeof EFFECT_CAPABILITIES];

/** Kernel-complete primitives intentionally stopped at the partial tier. */
export const DECLARED_PARTIAL_EFFECT_KINDS: readonly DeclaredPartialEffectKind[] = (
  Object.keys(EFFECT_CAPABILITIES) as (keyof typeof EFFECT_CAPABILITIES)[]
).filter((kind): kind is DeclaredPartialEffectKind => {
  const capability: EffectCapability = EFFECT_CAPABILITIES[kind];
  return capability.implementation?.kind === 'declaredPartial';
});
