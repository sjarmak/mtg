/** Live static rules that affect a player rather than a battlefield object. */
import {
  isCyclingFamilyAbility,
  printedCardTypes,
  type Card,
  type CastableCard,
  type StaticPlayerRule,
} from '@mtg/dsl';
import type { ObjectId, PlayerId } from './ids';
import { abilitiesOf, characteristicsOf, controllerOf } from './layers';
import { printedCardSubtypes } from './characteristics';
import { counterCount } from './continuous';
import { liveStaticConditionHolds } from './live-static';
import { cardMatchesCardFilter, selectPrintedByCardFilter } from './zone-filter';
import type { GameState } from './state';
import { hasNoMaximumHandSizeEmblem } from './emblems';
import { hasQuickEmblem } from './quick-emblems';
import { playerOf, putObject } from './trace';
import { getObject, tryObject } from './zones';

function playerMeetsRuleCondition(state: GameState, player: PlayerId, rule: StaticPlayerRule): boolean {
  switch (rule) {
    case 'cantAttackWithCreaturesIfCastSpellThisTurn':
    case 'cantCastMoreThanOneSpellEachTurn':
      return state.turn.playersWhoCastSpellThisTurn.includes(player);
    case 'cantCastSpellsIfAttackedWithCreatureThisTurn':
      return state.turn.playersWhoAttackedWithCreatureThisTurn.includes(player);
    case 'cantDrawMoreThanOneCardEachTurn':
    case 'cantPlayLands':
    case 'hasHexproof':
    case 'castSpellsAsThoughFlash':
    case 'castSpellsOnlyAsSorcery':
    case 'castSpellsFromHandWithoutPayingManaCost':
    case 'cardsToGraveyardAreExiled':
    case 'creatureCardsToGraveyardAreExiled':
    case 'cardsOrTokensToGraveyardAreExiled':
    case 'instantOrSorceryCardsToGraveyardAreExiled':
    case 'noMaximumHandSize':
    case 'playWithTopLibraryRevealed':
    case 'playWithHandRevealed':
    case 'castCreatureSpellsFromTopOfLibrary':
    case 'playAdditionalLand':
    case 'playLandsFromTopOfLibrary':
    case 'playLandsAndCastSpellsFromLinkedExile':
    case 'untapCreaturesAndLandsDuringEachOtherPlayersUntapStep':
    case 'doubleCreatedTokens':
    case 'winInsteadOfEmptyLibraryDraw':
    case 'attackControllerOrPlaneswalkersTaxedByControlledEnchantments':
    case 'spellsCostMoreToCast':
    case 'cantCastOrActivateArtifactCreatureEnchantmentOnOpponentsTurn':
    case 'cantCastSpellsDuringYourTurn':
    case 'preventAllDamageDuringYourTurn':
    case 'opponentsCantCastSameNameAsLinkedExile':
    case 'spellsCantBeCountered':
    case 'artifactsAndCreaturesEnterTapped':
    case 'opponentsSpellsAndAbilitiesCantCauseSacrifice':
    case 'lifeTotalCantChange':
    case 'cantSearchLibraries':
    case 'untapArtifactsDuringEachOtherPlayersUntapStep':
    case 'cantGetPoisonCounters':
    case 'creaturesYouControlCantHaveMinusOneMinusOneCounters':
    case 'cantLoseForZeroOrLessLife':
    case 'damageToYouAsThoughInfectWhenLifeZeroOrLess':
    case 'creaturesOpponentsControlEnterTapped':
    case 'artifactsCreaturesAndLandsOpponentsControlEnterTapped':
    case 'onceEachTurnFreeCastUpToSourceTimeCounters':
    case 'onceEachTurnFreeCastFromExile':
    case 'onceEachTurnPayLifeInsteadOfManaCost':
    case 'triggeredAbilitiesTriggerAdditionalTime':
    case 'playersCantActivatePlaneswalkerLoyaltyAbilities':
    case 'playersHaveNoMaximumHandSize':
    case 'creaturesYouControlUntapEachOtherUntapStep':
    case 'nonlandPermanentsAndSpellsAreEnchantments':
    case 'noncombatDamageToOpponentPlusTwo':
    case 'creaturesYouControlBasePtEqualCreatureCount':
    case 'creatureSpellsYouControlHaveConvoke':
    case 'attackControllerOrPlaneswalkersTaxedPhyrexianWhite':
    case 'cantCastSpellsWithNameAsLinkedExile':
    case 'equipmentYouControlHaveEquipZero':
    case 'instantAndSorcerySpellsHaveRebound':
    case 'opponentsCantCauseYouToSacrifice':
    case 'opponentsCantActivateCreatureAbilities':
    case 'maxSpeedDrawTwoInstead':
    case 'maxSpeedSpellsCostOneLess':
    case 'maxSpeedSourceDamagePlusOneToOpponents':
    case 'noncreatureDamagePlusTwoToCreatureBattleOrOpponent':
    case 'noncreatureSpellsCostSpeedLess':
    case 'otherCreaturesYouControlGetSpeedPower':
    case 'nonHumanAssignCombatDamageAsUnblocked':
    case 'noncreatureSpellsHaveConvoke':
    case 'selfIsAlsoLandOnBattlefield':
    case 'otherTransformedPermanentsTrampleWardTwo':
    case 'creatureTokensGetPlusOneZeroAndLifelink':
    case 'flashbackCostsYouPayTwoLess':
    case 'flashbackCostsOpponentsPayTwoMore':
    case 'dashCostsYouPayTwoLess':
    case 'cantAttackOrBlockUnlessMaxSpeed':
    case 'maxSpeedTsaganDeathtouchAndOthersFirstStrike':
    case 'epharaLifelinkIndestructibleIfThreeOtherEnchantments':
    case 'lazotepConvertEnterCopyGraveyard':
    case 'opponentsCantCastSpellsOfChosenColor':
    case 'lookAtTopCardOfLibraryAnyTime':
    case 'replaceDrawWithTutor':
    case 'creatureCardsCantEnterFromGraveyardsOrLibraries':
    case 'cantCastSpellsFromGraveyardsOrLibraries':
    case 'nonHumanWerewolvesCantTransform':
    case 'attackControllerOrPlaneswalkersTaxedByOne':
    case 'lookAtTopOfLibrary':
    case 'castInstantOrSorcerySpellsFromTopOfLibrary':
    case 'planeswalkersYouControlHaveHexproof':
    case 'controllerCantLose':
    case 'castSpellsWithWubrgAlternativeCost':
    case 'activatePlaneswalkerLoyaltyAbilitiesTwiceEachTurn':
    case 'spellsCostMorePerOtherSpellCastThisTurn':
    case 'multiManaLandsProduceColorless':
    case 'doubleControlledSubtypeEntryTriggers':
    case 'playOneOfEachPermanentTypeFromGraveyardEachTurn':
    case 'chosenNameSpellsCantBeCast':
    case 'mayPayZeroForFilteredSpells':
    case 'doubleExtraDraws':
    case 'opponentsCantCastChosenName':
    case 'chosenNameSpellsYouCastCostTwoLess':
    case 'creaturesCantAttackYou':
    case 'nonmanaActivatedAbilitiesCostTwoMore':
    case 'doubleEffectCountersOnControlledPermanents':
    case 'creatureSpellsMayPayExtraManaForCounters':
    case 'crownOfConvergenceTopCreatureBuff':
    case 'opponentsCantCastSameNameAsCardExiledWithSource':
    case 'attackControllerOrPlaneswalkersTaxed':
    case 'blockTaxed':
    case 'lookAtTopLibraryAndOpponentsFaceDown':
    case 'extraPlusOneCounterOnCreatures':
    case 'untapPlusOneCreaturesDuringEachOtherPlayersUntapStep':
    case 'exileSelfAndTakeExtraTurnInsteadOfGraveyard':
    case 'creaturesEnterTapped':
    case 'creaturesEnteringDontCauseTriggers':
    case 'cantCastOrActivateFromGraveyards':
    case 'assignCombatDamageEqualToToughness':
    case 'mustAttackWithAtLeastOneCreature':
    case 'opponentsSpellsTargetingSubtypeCostMore':
    case 'opponentsAbilitiesTargetingSubtypeCostMore':
    case 'opponentsSpellsTargetingKeywordCostMore':
    case 'castOneCreatureOfSubtypeFromGraveyardEachTurn':
    case 'creaturesYouControlPlusOnePerCommanderCast':
    case 'opponentsSearchTopFourCardsOnly':
    case 'preventAllDamageFromChosenNameToYouAndYourPermanents':
    case 'castCyclingSpellsFromGraveyard':
    case 'exileNonCycledCyclingCardsGoingToGraveyard':
    case 'otherCreaturesYouControlEnterWithCountersEqualToSourceCounters':
    case 'playLandsFromGraveyard':
    case 'opponentArtifactsEnterTapped':
    case 'preventOneDamageFromOpponentSourcesToYou':
    case 'preventOneDamageToControlledPlaneswalkers':
    case 'graveyardCreatureAbilitiesCostOneLess':
    case 'spendManaOfAnyTypeForCreatureSpells':
    case 'cyclingCostsZeroWithSevenInHand':
    case 'playersCantGetCounters':
    case 'permanentsCantHaveCountersPutOnThem':
    case 'minusOneCountersOnYourCreaturesMinusOne':
    case 'noncombatDamageToOpponentCreaturesAsMinusOneCounters':
    case 'flyingCreaturesCantAttackYou':
    case 'worship':
    case 'islandsDontUntap':
    case 'nonartifactSpellsHaveImprovise':
    case 'artifactOrCreatureEtbTriggersAdditionalTime':
    case 'spellsCostMoreOnOpponentsTurn':
    case 'creaturesPowerThreeOrMoreDontUntap':
    case 'allCreaturesDontUntap':
    case 'creaturesPowerGreaterThanHandCantAttack':
    case 'untapAtMostTwoPermanentsWhileUntapped':
    case 'exileToAvoidLosingSetStartingLife':
    case 'unspentManaBecomesColorless':
    case 'preventAllDamageToAttackingCreaturesYouControl':
    case 'revealFirstDrawEachTurnLandDrawsNonlandDamages':
    case 'instantSorceryCostsLessPerCreatureTarget':
    case 'unspentGreenManaDoesntEmpty':
    case 'midnightOilMaxHandSize':
    case 'chosenTypeOtherControlledEntersPlusCounter':
    case 'selfCanOnlyAttackAlone':
    case 'noncreatureSpellsCostTwoLess':
    case 'creatureSpellsPower4OrMoreCostTwoLess':
    case 'playAnyNumberOfLands':
    case 'preventCombatDamageToAttackingArtifactCreatures':
    case 'replaceCreatureTokensWithAngels':
    case 'skeletonsAndOtherZombiesGetPlusOneAndDeathtouch':
    case 'nontokenCreaturesYouControlHaveRiot':
    case 'preventAllButOneDamageToOtherDinosaurs':
    case 'controlledCreatureDamageTriggersAdditionalTime':
    case 'creaturesYouControlCanBoastTwice':
    case 'treasuresYouControlAddTwoMana':
    case 'combatDamageByCreaturesYouControlCantBePrevented':
    case 'oddManaValueSourcesYouControlDoubleDamage':
    case 'youAndCreaturesYouControlHaveProtectionFromChosenCardType':
    case 'eminenceOtherDragonSpellsCostOneLess':
    case 'chosenTypeCreatureSpellsCostOneLess':
    case 'opponentsSpellsTargetingYouOrControlledPermanentCostTwoMore':
    case 'instantSorceryAndDragonSpellsCantBeCountered':
    case 'elementalPermanentSpellsFromHandGainEvokeFour':
    case 'castChosenTypeCreatureSpellsFromTopOfLibrary':
    case 'creatureTokensYouControlHaveTapAddAnyColor':
    case 'permanentEtbTriggersAdditionalTime':
    case 'onceEachTurnMayPayZeroForColorlessSpellFromHand':
    case 'castArtifactAndColorlessSpellsFromTopOfLibrary':
    case 'castColorlessSpellsAsThoughFlash':
    case 'colorlessSpellsYouCastCostTwoLess':
    case 'commanderCreaturesYouControlGetPlusTwoAndHaste':
    case 'lookAtAndPlayCardsExiledWithSource':
    case 'controlledCreaturesWithDivinityCounterHaveIndestructible':
    case 'activateSelfLoyaltyAsInstantTurnEntered':
    case 'kaitoAnimatedNinjaHexproofDuringYourTurn':
    case 'opponentsCantCauseDiscardOrSacrifice':
    case 'serraParagonGraveyardPlay':
    case 'spellsNotFromHandCostOneLess':
    case 'legendRuleDoesntApplyToControlledCreatures':
    case 'artifactActivatedAbilitiesCostOneLessMinOne':
    case 'oneOrFewerHandDrawPlusOne':
    case 'nonlandGraveyardCardsHaveEscapeThree':
    case 'spendManaAnyColorForCreatureAbilities':
    case 'plusOneCounterCreaturesHaveLinkedExileActivatedAbilities':
    case 'keenEyedCuratorFourExiledTypesBuff':
    case 'nonlandPermanentsInGraveyardHaveRetraceDuringYourTurn':
    case 'nonmanaActivatedAbilitiesYouActivateCostTwoLessMinOne':
    case 'superiorSpiderManMindSwap':
    case 'castPermanentMvTwoOrLessFromGraveyardOncePerTurn':
    case 'naduControlledCreaturesTargetedTrigger':
    case 'graveyardWithMountainCreaturesHaveHaste':
    case 'warChoosersCreaturesGetPlusThreeZero':
    case 'peaceChoosersCreaturesGetPlusZeroThree':
    case 'allCreaturesDoubleStrikeAndAttackEachCombat':
    case 'playersCantCastSpellsDuringCombat':
    case 'blackCreaturesCantBlock':
    case 'opponentsCantSearchLibraries':
    case 'opponentsSkipExtraTurns':
    case 'landsYouControlEnterUntapped':
    case 'duringYourTurnPlayLinkedExiledIfSacrificedNontokenThisTurn':
    case 'creaturesYouControlGetPlusOneZeroPerAttackThisTurn':
    case 'covenCastCreatureSpellsFromTopOfLibrary':
    case 'merfolkAndDruidGraveyardCardsHaveRetrace':
    case 'castMerfolkSpellsFromTopOfLibrary':
    case 'eachOtherWizardCreatureYouControlEntersWithPlusOneCounter':
    case 'selfIndestructibleIfControlTwoOtherMerfolk':
    case 'otherMerfolkYouControlHaveWardOne':
    case 'exploreDoubled':
    case 'hearthhullStationEightTier':
    case 'stationThreeExtraLandDrop':
    case 'explorationBroodshipStationEightTier':
      return true;
  }
}

export interface StaticPlayerRuleInstance {
  readonly sourceOid: ObjectId;
  readonly sourceController: PlayerId;
  readonly abilityIndex: number;
  /** Battlefield entry order, the deterministic default order for CR 616.1. */
  readonly timestamp: number;
}

interface IndexedPlayerRule extends StaticPlayerRuleInstance {
  readonly ability: Extract<ReturnType<typeof abilitiesOf>[number], { readonly kind: 'staticPlayerRule' }>;
}

const STATIC_PLAYER_RULE_INDEX = new WeakMap<
  GameState,
  ReadonlyMap<StaticPlayerRule, readonly IndexedPlayerRule[]>
>();

function staticPlayerRuleIndex(
  state: GameState,
): ReadonlyMap<StaticPlayerRule, readonly IndexedPlayerRule[]> {
  const cached = STATIC_PLAYER_RULE_INDEX.get(state);
  if (cached !== undefined) return cached;
  const byRule = new Map<StaticPlayerRule, IndexedPlayerRule[]>();
  for (let timestamp = 0; timestamp < state.battlefield.length; timestamp += 1) {
    const sourceOid = state.battlefield[timestamp]!;
    let sourceController: PlayerId | undefined;
    const abilities = abilitiesOf(state, sourceOid);
    for (let abilityIndex = 0; abilityIndex < abilities.length; abilityIndex += 1) {
      const ability = abilities[abilityIndex]!;
      if (ability.kind !== 'staticPlayerRule') continue;
      sourceController ??= controllerOf(state, sourceOid);
      let list = byRule.get(ability.rule);
      if (list === undefined) {
        list = [];
        byRule.set(ability.rule, list);
      }
      list.push({ sourceOid, sourceController, abilityIndex, timestamp, ability });
    }
  }
  STATIC_PLAYER_RULE_INDEX.set(state, byRule);
  return byRule;
}

/** Every live, layer-derived ability imposing `rule` on `player`. */
export function staticPlayerRuleInstances(
  state: GameState,
  player: PlayerId,
  rule: StaticPlayerRule,
): readonly StaticPlayerRuleInstance[] {
  if (!playerMeetsRuleCondition(state, player, rule)) return [];
  const entries = staticPlayerRuleIndex(state).get(rule);
  if (entries === undefined) return [];
  const matches: StaticPlayerRuleInstance[] = [];
  for (const { sourceOid, sourceController, abilityIndex, timestamp, ability } of entries) {
    const inScope =
      ability.players === 'controller'
        ? sourceController === player
        : ability.players === 'eachOpponent'
          ? sourceController !== player
          : true;
    if (!inScope) continue;
    if (
      ability.enabledWhile !== undefined &&
      !liveStaticConditionHolds(state, ability.enabledWhile, sourceOid)
    ) {
      continue;
    }
    matches.push({ sourceOid, sourceController, abilityIndex, timestamp });
  }
  return matches;
}

/**
 * Whether a current battlefield source imposes one rule on `player`, its
 * declared player scope reaches that player, and any turn condition is true.
 *
 * Nothing is registered on entry: the source controller, layer-derived
 * abilities, and turn fact are re-read on every legality query. Entering,
 * leaving, changing controller, copying, or losing abilities therefore changes
 * the answer immediately.
 */
export function staticPlayerRuleApplies(state: GameState, player: PlayerId, rule: StaticPlayerRule): boolean {
  return staticPlayerRuleInstances(state, player, rule).length > 0;
}

export function landPlaysAllowed(state: GameState, player: PlayerId): number {
  if (staticPlayerRuleApplies(state, player, 'cantPlayLands')) return 0;
  if (staticPlayerRuleApplies(state, player, 'playAnyNumberOfLands')) return 9999;
  const stationThreeLands = staticPlayerRuleInstances(state, player, 'stationThreeExtraLandDrop').filter(
    (instance) => {
      const obj = tryObject(state, instance.sourceOid);
      return obj !== undefined && counterCount(obj.counters, 'charge') >= 3;
    },
  ).length;
  return (
    1 +
    staticPlayerRuleInstances(state, player, 'playAdditionalLand').length +
    stationThreeLands +
    (state.turn.extraLandPlaysThisTurn?.[player] ?? 0)
  );
}

export function mayPlayLandFromLibraryTop(state: GameState, player: PlayerId, oid: ObjectId): boolean {
  const card = tryObject(state, oid)?.card;
  return (
    playerOf(state, player).library[0] === oid &&
    staticPlayerRuleApplies(state, player, 'playLandsFromTopOfLibrary') &&
    card !== undefined &&
    printedCardTypes(card).includes('land')
  );
}

export function mayPlayLandFromGraveyard(state: GameState, player: PlayerId, oid: ObjectId): boolean {
  const obj = tryObject(state, oid);
  return (
    obj?.zone === 'graveyard' &&
    playerOf(state, player).graveyard.includes(oid) &&
    (staticPlayerRuleApplies(state, player, 'playLandsFromGraveyard') ||
      state.playLandsAndCastSpellsFromGraveyardThisTurn?.includes(player) === true) &&
    printedCardTypes(obj.card).includes('land')
  );
}

/** CR 514.1's live excess-card count, with "no maximum" represented by zero. */
export function cleanupDiscardCount(state: GameState, player: PlayerId): number {
  if (
    staticPlayerRuleApplies(state, player, 'noMaximumHandSize') ||
    staticPlayerRuleApplies(state, player, 'playersHaveNoMaximumHandSize') ||
    state.noMaximumHandSizePlayers?.includes(player) === true ||
    hasNoMaximumHandSizeEmblem(state, player) ||
    state.noMaxHandSizeUntilNextTurn?.includes(player) === true
  ) {
    return 0;
  }
  const handReduction =
    state.battlefield.filter((sourceOid) => {
      const sourceController = controllerOf(state, sourceOid);
      return (
        sourceController !== player &&
        abilitiesOf(state, sourceOid).some(
          (ability) =>
            ability.kind === 'staticGameRule' && ability.rule === 'opponentsMaxHandSizeReducedBySeven',
        )
      );
    }).length * 7;
  const midnightOilInstances = staticPlayerRuleInstances(state, player, 'midnightOilMaxHandSize');
  let maxHand = Math.max(0, state.config.maximumHandSize - handReduction);
  if (midnightOilInstances.length > 0) {
    const latest = midnightOilInstances[midnightOilInstances.length - 1]!;
    const sourceObj = tryObject(state, latest.sourceOid);
    if (sourceObj !== undefined) {
      maxHand = Math.max(0, counterCount(sourceObj.counters, 'hour') - handReduction);
    }
  }
  return Math.max(0, state.players[player].hand.length - maxHand);
}

/** Whether one hand object receives a live cast-as-though-Flash permission. */
export function flashCastingPermissionApplies(
  state: GameState,
  player: PlayerId,
  candidateOid: ObjectId,
  candidateFace: Card,
): boolean {
  if (state.turn.castSpellsAsThoughFlashThisTurn?.includes(player) === true) return true;
  if (candidateFace.kind === 'sorcery' && state.sorceryFlashUntilNextTurn?.includes(player) === true) {
    return true;
  }
  if (candidateFace.kind === 'creature' && state.turn.nextCreatureSpellModifiers?.includes(player) === true) {
    return true;
  }
  if (
    state.turn.nextChosenTypeFlashPermissions?.some(
      (entry) => entry.player === player && printedCardSubtypes(candidateFace).includes(entry.subtype),
    ) === true
  ) {
    return true;
  }
  if (
    staticPlayerRuleApplies(state, player, 'castColorlessSpellsAsThoughFlash') &&
    (('devoid' in candidateFace && candidateFace.devoid === true) || candidateFace.colors.length === 0)
  ) {
    return true;
  }
  return staticPlayerRuleInstances(state, player, 'castSpellsAsThoughFlash').some((instance) => {
    const ability = abilitiesOf(state, instance.sourceOid)[instance.abilityIndex];
    if (ability?.kind !== 'staticPlayerRule' || ability.rule !== 'castSpellsAsThoughFlash') return false;
    if (ability.spellFilter === undefined) return true;
    const object = getObject(state, candidateOid);
    const view = candidateFace === object.card ? state : putObject(state, { ...object, card: candidateFace });
    return selectPrintedByCardFilter(view, [candidateOid], ability.spellFilter).length === 1;
  });
}

/** Whether a live battlefield rule or Quick Format Emblem lets this player cast hand spells without paying mana. */
export function freeCastFromHandPermissionApplies(state: GameState, player: PlayerId): boolean {
  return (
    hasQuickEmblem(state, 'omniscience') ||
    staticPlayerRuleApplies(state, player, 'castSpellsFromHandWithoutPayingManaCost')
  );
}

/** CR 118.9 / Rooftop Storm / Darksteel Monolith: controller may pay {0} rather than the mana cost for matching spells. */
export function mayPayZeroForSpell(
  state: GameState,
  player: PlayerId,
  card: CastableCard,
  candidateOid?: ObjectId,
): boolean {
  const fromHand = candidateOid !== undefined && tryObject(state, candidateOid)?.zone === 'hand';
  const colorless = ('devoid' in card && card.devoid === true) || card.colors.length === 0;
  const usedMonoliths = state.turn.freeColorlessSpellUsedSourceOids ?? [];
  return state.battlefield.some((sourceOid) => {
    if (controllerOf(state, sourceOid) !== player) return false;
    return abilitiesOf(state, sourceOid).some((ability) => {
      if (ability.kind !== 'staticPlayerRule') return false;
      if (ability.rule === 'mayPayZeroForFilteredSpells') {
        return ability.spellFilter === undefined || cardMatchesCardFilter(card, player, ability.spellFilter);
      }
      if (ability.rule === 'onceEachTurnMayPayZeroForColorlessSpellFromHand') {
        return fromHand && colorless && !usedMonoliths.includes(sourceOid);
      }
      return false;
    });
  });
}

export function spellCostIncreaseAmount(state: GameState, player: PlayerId, card: CastableCard): number {
  let increase = 0;
  for (const instance of staticPlayerRuleInstances(state, player, 'spellsCostMoreToCast')) {
    const ability = abilitiesOf(state, instance.sourceOid)[instance.abilityIndex];
    if (
      ability?.kind !== 'staticPlayerRule' ||
      ability.rule !== 'spellsCostMoreToCast' ||
      ability.costIncrease === undefined
    ) {
      continue;
    }
    if (ability.spellFilter !== undefined && !cardMatchesCardFilter(card, player, ability.spellFilter)) {
      continue;
    }
    increase += ability.costIncrease;
  }
  for (const _instance of staticPlayerRuleInstances(
    state,
    player,
    'spellsCostMorePerOtherSpellCastThisTurn',
  )) {
    increase += state.turn.spellsCastThisTurn?.[player] ?? 0;
  }
  if (state.turn.active !== player) {
    increase += 3 * staticPlayerRuleInstances(state, player, 'spellsCostMoreOnOpponentsTurn').length;
  }
  if (card.kind !== 'creature') {
    for (const tax of state.noncreatureSpellTaxes ?? []) {
      if (tax.player === player) increase += tax.amount;
    }
  }
  return increase;
}

/** CR 601.2f / 602.2b: extra generic mana cost when targeting a controlled permanent of the taxed subtype (e.g., Kopala). */
export function targetingTaxAmount(
  state: GameState,
  actor: PlayerId,
  targets: readonly ({ readonly kind: string; readonly oid?: ObjectId } | null)[] | undefined,
  kind: 'spell' | 'ability',
): number {
  if (targets === undefined || targets.length === 0) return 0;
  let increase = 0;
  if (kind === 'spell') {
    for (const instance of staticPlayerRuleInstances(
      state,
      actor,
      'opponentsSpellsTargetingYouOrControlledPermanentCostTwoMore',
    )) {
      const targetsProtected = targets.some((target) => {
        if (target === null) return false;
        if (target.kind === 'player' && 'player' in target) {
          return (target as { readonly player?: PlayerId }).player === instance.sourceController;
        }
        if (target.kind === 'permanent' && typeof target.oid === 'string') {
          return (
            state.battlefield.includes(target.oid) &&
            controllerOf(state, target.oid) === instance.sourceController
          );
        }
        return false;
      });
      if (targetsProtected) increase += 2;
    }
  }
  const rule =
    kind === 'spell'
      ? 'opponentsSpellsTargetingSubtypeCostMore'
      : 'opponentsAbilitiesTargetingSubtypeCostMore';
  const targetedPermanents = targets.filter(
    (t): t is { readonly kind: 'permanent'; readonly oid: ObjectId } =>
      t !== null && t.kind === 'permanent' && typeof t.oid === 'string',
  );
  if (targetedPermanents.length === 0) return increase;
  for (const instance of staticPlayerRuleInstances(state, actor, rule)) {
    const ability = abilitiesOf(state, instance.sourceOid)[instance.abilityIndex];
    if (
      ability?.kind !== 'staticPlayerRule' ||
      ability.rule !== rule ||
      ability.costIncrease === undefined ||
      ability.subtype === undefined
    ) {
      continue;
    }
    const matchesTarget = targetedPermanents.some(
      (target) =>
        state.battlefield.includes(target.oid) &&
        controllerOf(state, target.oid) === instance.sourceController &&
        characteristicsOf(state, target.oid).subtypes.includes(ability.subtype!),
    );
    if (matchesTarget) increase += ability.costIncrease;
  }
  if (kind === 'spell') {
    for (const instance of staticPlayerRuleInstances(
      state,
      actor,
      'opponentsSpellsTargetingKeywordCostMore',
    )) {
      const ability = abilitiesOf(state, instance.sourceOid)[instance.abilityIndex];
      if (
        ability?.kind !== 'staticPlayerRule' ||
        ability.rule !== 'opponentsSpellsTargetingKeywordCostMore' ||
        ability.costIncrease === undefined ||
        ability.keyword === undefined
      ) {
        continue;
      }
      const matchesTarget = targetedPermanents.some(
        (target) =>
          state.battlefield.includes(target.oid) &&
          controllerOf(state, target.oid) === instance.sourceController &&
          characteristicsOf(state, target.oid).cardTypes.includes('creature') &&
          characteristicsOf(state, target.oid).keywords.includes(ability.keyword!),
      );
      if (matchesTarget) increase += ability.costIncrease;
    }
  }
  return increase;
}

/** CR 614.1a / Aven Mindcensor: top-card search cap imposed on `player`, or `null` for full library. */
export function searchLibraryTopLimit(state: GameState, player: PlayerId): number | null {
  if (staticPlayerRuleApplies(state, player, 'opponentsCantSearchLibraries')) return 0;
  return staticPlayerRuleApplies(state, player, 'opponentsSearchTopFourCardsOnly') ? 4 : null;
}

/** True when `card` prints any cycling-family ability (CR 702.29; Abandoned Sarcophagus). */
export function cardHasCyclingAbility(card: Card): boolean {
  return card.abilities.some(isCyclingFamilyAbility);
}
