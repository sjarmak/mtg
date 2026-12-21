/** Live rules governing game results, life gain, and damage prevention. */
import { assertNever, type StaticGameRule } from '@mtg/dsl';
import type { PlayerId } from './ids';
import { abilitiesOf, characteristicsOf, controllerOf } from './layers';
import { staticPlayerRuleApplies } from './player-rules';
import type { GameState } from './state';

function preventsLoss(rule: StaticGameRule, controller: PlayerId, player: PlayerId): boolean {
  switch (rule) {
    case 'controllerCantLoseAndOpponentsCantWin':
      return player === controller;
    case 'controllerCantWinAndOpponentsCantLose':
      return player !== controller;
    case 'playersCantGainLife':
    case 'opponentsCantGainLife':
    case 'damageCantBePrevented':
    case 'cardsInGraveyardsCantBeTargets':
    case 'graveyardCreatureCardsHaveScavenge':
    case 'aurasOnControlledPermanentsHaveUmbraArmor':
    case 'creaturesEnteringDontTrigger':
    case 'playersCantPayLifeOrSacrificeCreaturesForCosts':
    case 'opponentLifeGainBecomesLifeLoss':
    case 'opponentsHexproofCreaturesCanBeTargeted':
    case 'mayLookAtLinkedExiledCards':
    case 'skipExtraTurns':
    case 'assignCombatDamageByToughness':
    case 'noncreatureSpellsMv4OrMoreCantBeCast':
    case 'noncreatureSpellsWithXCantBeCast':
    case 'activateCreatureAbilitiesAsThoughHaste':
    case 'greatestManaValueCreaturesHaveProtectionFromEachColor':
    case 'counteredSpellsExiledAndPlayableFree':
    case 'preventDamageToOtherControlledCreaturesPutCounters':
    case 'preventSpellDamageToOpponentCreateElementalTokens':
    case 'preventNoncombatDamageToYouAndGainLife':
    case 'skipYourDrawStep':
    case 'controllerMaxOneSpellPerTurn':
    case 'playCardsExiledWithSource':
    case 'oddEvenParityHaste':
    case 'oddEvenParityEnterTapped':
    case 'graveyardCreatureKeywordsOnSelf':
    case 'preventCombatDamageToAttackingCreaturesYouControl':
    case 'creaturesAssignCombatDamageByToughness':
    case 'playersCantDrawCards':
    case 'creaturesEnteringDontCauseTriggers':
    case 'noncreatureNonEquipmentArtifactsAreEquipment':
    case 'opponentsMaxHandSizeReducedBySeven':
    case 'castSpellsExiledWithSource':
    case 'redInstantSorcerySpellsHaveLifelink':
    case 'exileNontokenCreaturesEnteringWithoutBeingCast':
    case 'allNonlandPermanentsAreLegendary':
    case 'briberyCountersCantAttackOrBlock':
    case 'paintersServantChosenColor':
    case 'duplicantImprintStats':
    case 'trinisphereMinimumCostThree':
    case 'spellOrAbilityLifegainBecomesLifeLoss':
    case 'opponentAllCreaturesAttackIfOneAttacks':
    case 'hellbentDoubleDamageDealtByControlledSources':
    case 'whiteAndBlueSpellsYouCastCostOneLess':
      return false;
    default:
      return assertNever(rule, 'preventsLoss');
  }
}

function preventsWin(rule: StaticGameRule, controller: PlayerId, player: PlayerId): boolean {
  switch (rule) {
    case 'controllerCantLoseAndOpponentsCantWin':
      return player !== controller;
    case 'controllerCantWinAndOpponentsCantLose':
      return player === controller;
    case 'playersCantGainLife':
    case 'opponentsCantGainLife':
    case 'damageCantBePrevented':
    case 'cardsInGraveyardsCantBeTargets':
    case 'graveyardCreatureCardsHaveScavenge':
    case 'aurasOnControlledPermanentsHaveUmbraArmor':
    case 'creaturesEnteringDontTrigger':
    case 'playersCantPayLifeOrSacrificeCreaturesForCosts':
    case 'opponentLifeGainBecomesLifeLoss':
    case 'opponentsHexproofCreaturesCanBeTargeted':
    case 'mayLookAtLinkedExiledCards':
    case 'skipExtraTurns':
    case 'assignCombatDamageByToughness':
    case 'noncreatureSpellsMv4OrMoreCantBeCast':
    case 'noncreatureSpellsWithXCantBeCast':
    case 'activateCreatureAbilitiesAsThoughHaste':
    case 'greatestManaValueCreaturesHaveProtectionFromEachColor':
    case 'counteredSpellsExiledAndPlayableFree':
    case 'preventDamageToOtherControlledCreaturesPutCounters':
    case 'preventSpellDamageToOpponentCreateElementalTokens':
    case 'preventNoncombatDamageToYouAndGainLife':
    case 'skipYourDrawStep':
    case 'controllerMaxOneSpellPerTurn':
    case 'playCardsExiledWithSource':
    case 'oddEvenParityHaste':
    case 'oddEvenParityEnterTapped':
    case 'graveyardCreatureKeywordsOnSelf':
    case 'preventCombatDamageToAttackingCreaturesYouControl':
    case 'creaturesAssignCombatDamageByToughness':
    case 'playersCantDrawCards':
    case 'creaturesEnteringDontCauseTriggers':
    case 'noncreatureNonEquipmentArtifactsAreEquipment':
    case 'opponentsMaxHandSizeReducedBySeven':
    case 'castSpellsExiledWithSource':
    case 'redInstantSorcerySpellsHaveLifelink':
    case 'exileNontokenCreaturesEnteringWithoutBeingCast':
    case 'allNonlandPermanentsAreLegendary':
    case 'briberyCountersCantAttackOrBlock':
    case 'paintersServantChosenColor':
    case 'duplicantImprintStats':
    case 'trinisphereMinimumCostThree':
    case 'spellOrAbilityLifegainBecomesLifeLoss':
    case 'opponentAllCreaturesAttackIfOneAttacks':
    case 'hellbentDoubleDamageDealtByControlledSources':
    case 'whiteAndBlueSpellsYouCastCostOneLess':
      return false;
    default:
      return assertNever(rule, 'preventsWin');
  }
}

function hasGameRule(
  state: GameState,
  matches: (rule: StaticGameRule, controller: PlayerId) => boolean,
): boolean {
  return state.battlefield.some((source) => {
    const controller = controllerOf(state, source);
    return abilitiesOf(state, source).some(
      (ability) => ability.kind === 'staticGameRule' && matches(ability.rule, controller),
    );
  });
}

function hasPreventingRule(
  state: GameState,
  player: PlayerId,
  prevents: (rule: StaticGameRule, controller: PlayerId, player: PlayerId) => boolean,
): boolean {
  return hasGameRule(state, (rule, controller) => prevents(rule, controller, player));
}

/** CR 104 / Gideon of the Trials emblem: player controls an active planeswalker-subtype cant-lose emblem. */
function hasActivePlaneswalkerSubtypeCantLoseEmblem(state: GameState, player: PlayerId): boolean {
  return state.emblems.some((emblem) => {
    if (emblem.controller !== player || !('cantLoseWhileControlsPlaneswalkerSubtype' in emblem.spec)) {
      return false;
    }
    const wanted = emblem.spec.cantLoseWhileControlsPlaneswalkerSubtype;
    return state.battlefield.some((oid) => {
      if (controllerOf(state, oid) !== player) return false;
      const chars = characteristicsOf(state, oid);
      return chars.cardTypes.includes('planeswalker') && chars.subtypes.includes(wanted);
    });
  });
}

/** CR 101.2 / 104: whether a loss event is allowed for this player now. */
export function canPlayerLoseGame(state: GameState, player: PlayerId): boolean {
  if (staticPlayerRuleApplies(state, player, 'controllerCantLose')) return false;
  if (hasActivePlaneswalkerSubtypeCantLoseEmblem(state, player)) return false;
  return !hasPreventingRule(state, player, preventsLoss);
}

/** CR 101.2 / 104: whether a win event is allowed for this player now. */
export function canPlayerWinGame(state: GameState, player: PlayerId): boolean {
  for (const seat of state.players) {
    if (seat.id !== player && hasActivePlaneswalkerSubtypeCantLoseEmblem(state, seat.id)) return false;
  }
  return !hasPreventingRule(state, player, preventsWin);
}

function preventsLifeGain(rule: StaticGameRule, controller: PlayerId, player: PlayerId): boolean {
  switch (rule) {
    case 'playersCantGainLife':
      return true;
    case 'opponentsCantGainLife':
      return player !== controller;
    case 'controllerCantLoseAndOpponentsCantWin':
    case 'controllerCantWinAndOpponentsCantLose':
    case 'damageCantBePrevented':
    case 'cardsInGraveyardsCantBeTargets':
    case 'graveyardCreatureCardsHaveScavenge':
    case 'aurasOnControlledPermanentsHaveUmbraArmor':
    case 'creaturesEnteringDontTrigger':
    case 'playersCantPayLifeOrSacrificeCreaturesForCosts':
    case 'opponentLifeGainBecomesLifeLoss':
    case 'opponentsHexproofCreaturesCanBeTargeted':
    case 'mayLookAtLinkedExiledCards':
    case 'skipExtraTurns':
    case 'assignCombatDamageByToughness':
    case 'noncreatureSpellsMv4OrMoreCantBeCast':
    case 'noncreatureSpellsWithXCantBeCast':
    case 'activateCreatureAbilitiesAsThoughHaste':
    case 'greatestManaValueCreaturesHaveProtectionFromEachColor':
    case 'counteredSpellsExiledAndPlayableFree':
    case 'preventDamageToOtherControlledCreaturesPutCounters':
    case 'preventSpellDamageToOpponentCreateElementalTokens':
    case 'preventNoncombatDamageToYouAndGainLife':
    case 'skipYourDrawStep':
    case 'controllerMaxOneSpellPerTurn':
    case 'playCardsExiledWithSource':
    case 'oddEvenParityHaste':
    case 'oddEvenParityEnterTapped':
    case 'graveyardCreatureKeywordsOnSelf':
    case 'preventCombatDamageToAttackingCreaturesYouControl':
    case 'creaturesAssignCombatDamageByToughness':
    case 'playersCantDrawCards':
    case 'creaturesEnteringDontCauseTriggers':
    case 'noncreatureNonEquipmentArtifactsAreEquipment':
    case 'opponentsMaxHandSizeReducedBySeven':
    case 'castSpellsExiledWithSource':
    case 'redInstantSorcerySpellsHaveLifelink':
    case 'exileNontokenCreaturesEnteringWithoutBeingCast':
    case 'allNonlandPermanentsAreLegendary':
    case 'briberyCountersCantAttackOrBlock':
    case 'paintersServantChosenColor':
    case 'duplicantImprintStats':
    case 'trinisphereMinimumCostThree':
    case 'spellOrAbilityLifegainBecomesLifeLoss':
    case 'opponentAllCreaturesAttackIfOneAttacks':
    case 'hellbentDoubleDamageDealtByControlledSources':
    case 'whiteAndBlueSpellsYouCastCostOneLess':
      return false;
    default:
      return assertNever(rule, 'preventsLifeGain');
  }
}

/** CR 101.2 / 119: whether a life-gain event is allowed for this player now. */
export function canPlayerGainLife(state: GameState, player: PlayerId): boolean {
  if (state.turn.playersCantGainLifeThisTurn === true) return false;
  if (state.turn.cantGainLifePlayersThisTurn?.includes(player) === true) return false;
  if (state.cantGainLifePlayersForGame?.includes(player) === true) return false;
  return !hasPreventingRule(state, player, preventsLifeGain);
}

/** CR 101.2 / 615: whether prevention effects may apply to damage now. */
export function canDamageBePrevented(state: GameState): boolean {
  return (
    state.turn.damageCantBePreventedThisTurn !== true &&
    !hasGameRule(state, (rule) => rule === 'damageCantBePrevented')
  );
  if (state.turn.damageCantBePreventedThisTurn === true) return false;
  return !hasGameRule(state, (rule) => rule === 'damageCantBePrevented');
}

/** CR 614.1a: whether an opponent's life gain is replaced by life loss instead (Tainted Remedy). */
export function opponentLifeGainBecomesLifeLoss(state: GameState, player: PlayerId): boolean {
  return hasGameRule(
    state,
    (rule, controller) => rule === 'opponentLifeGainBecomesLifeLoss' && controller !== player,
  );
}

/** CR 101.2 / 115: whether a card object in any graveyard may be targeted now. */
export function canGraveyardCardsBeTargeted(state: GameState): boolean {
  return !hasGameRule(state, (rule) => rule === 'cardsInGraveyardsCantBeTargets');
}

/** CR 118.12 / 701.17: whether players may pay life or sacrifice creatures for casting/activation costs. */
export function canPayLifeOrSacrificeCreatureForCost(state: GameState): boolean {
  return !hasGameRule(state, (rule) => rule === 'playersCantPayLifeOrSacrificeCreaturesForCosts');
}

export function aurasHaveGrantedUmbraArmor(state: GameState, player: PlayerId): boolean {
  return hasGameRule(
    state,
    (rule, controller) => rule === 'aurasOnControlledPermanentsHaveUmbraArmor' && controller === player,
  );
}

/** CR 603.2 / Hushwing Gryff: whether creatures entering the battlefield don't cause abilities to trigger. */
export function creaturesEnteringDontTrigger(state: GameState): boolean {
  return hasGameRule(state, (rule) => rule === 'creaturesEnteringDontTrigger');
}
/** CR 101.2 / Glaring Spotlight: whether `chooser` can target opponents' hexproof creatures. */
export function opponentsHexproofIgnoredBy(state: GameState, chooser: PlayerId): boolean {
  return hasGameRule(
    state,
    (rule, controller) => rule === 'opponentsHexproofCreaturesCanBeTargeted' && controller === chooser,
  );
}
/** CR 500.7 / 614.1a: whether extra turns are skipped (Ugin's Nexus). */
export function areExtraTurnsSkipped(state: GameState): boolean {
  return hasGameRule(state, (rule) => rule === 'skipExtraTurns');
}

/** CR 510.1a (Doran): creatures assign combat damage equal to toughness rather than power. */
export function assignsCombatDamageByToughness(state: GameState): boolean {
  return hasGameRule(state, (rule) => rule === 'assignCombatDamageByToughness');
}

/** Gaddock Teeg: noncreature spells with MV >= 4 or {X} in mana cost can't be cast. */
export function isNoncreatureSpellBlockedByGameRule(
  state: GameState,
  manaValue: number,
  hasX: boolean,
): boolean {
  return hasGameRule(
    state,
    (rule) =>
      (rule === 'noncreatureSpellsMv4OrMoreCantBeCast' && manaValue >= 4) ||
      (rule === 'noncreatureSpellsWithXCantBeCast' && hasX),
  );
}

/** Thousand-Year Elixir: activate tap abilities of creatures you control as though they had haste. */
export function canActivateCreatureAbilitiesAsThoughHaste(state: GameState, player: PlayerId): boolean {
  return hasGameRule(
    state,
    (rule, controller) => rule === 'activateCreatureAbilitiesAsThoughHaste' && controller === player,
  );
}

/** Dolmen Gate: prevent all combat damage that would be dealt to attacking creatures you control. */
export function preventsCombatDamageToAttackingCreatures(state: GameState, player: PlayerId): boolean {
  return hasGameRule(
    state,
    (rule, controller) =>
      rule === 'preventCombatDamageToAttackingCreaturesYouControl' && controller === player,
  );
}

/** Purity: prevent noncombat damage to you and gain that much life. */
export function preventsNoncombatDamageToPlayerWithLifeGain(state: GameState, player: PlayerId): boolean {
  return hasGameRule(
    state,
    (rule, controller) => rule === 'preventNoncombatDamageToYouAndGainLife' && controller === player,
  );
}

/** Vigor: prevent damage to another creature you control and put +1/+1 counters on it. */
export function hasOtherCreatureDamageToCountersRule(state: GameState, player: PlayerId): boolean {
  return hasGameRule(
    state,
    (rule, controller) =>
      rule === 'preventDamageToOtherControlledCreaturesPutCounters' && controller === player,
  );
}

/** Hostility: prevent spell damage to an opponent and create 3/1 Elemental Shaman haste tokens. */
export function hasSpellDamageToOpponentTokensRule(state: GameState, player: PlayerId): boolean {
  return hasGameRule(
    state,
    (rule, controller) =>
      rule === 'preventSpellDamageToOpponentCreateElementalTokens' && controller === player,
  );
}

/** Colfenor's Plans: skip your draw step / max one spell per turn. */
export function playerSkipsDrawStep(state: GameState, player: PlayerId): boolean {
  return hasGameRule(state, (rule, controller) => rule === 'skipYourDrawStep' && controller === player);
}

export function playerMaxOneSpellPerTurn(state: GameState, player: PlayerId): boolean {
  return hasGameRule(
    state,
    (rule, controller) => rule === 'controllerMaxOneSpellPerTurn' && controller === player,
  );
}

/** CR 614.1a / Rain of Gore: if a spell or ability would cause its controller to gain life, that player loses that much life instead. */
export function spellOrAbilityLifegainBecomesLifeLoss(state: GameState): boolean {
  return hasGameRule(state, (rule) => rule === 'spellOrAbilityLifegainBecomesLifeLoss');
}

/** CR 508.1d / War's Toll: if a creature an opponent controls attacks, all creatures that opponent controls attack if able. */
export function opponentAllCreaturesAttackIfOneAttacks(state: GameState, attackingPlayer: PlayerId): boolean {
  return hasGameRule(
    state,
    (rule, controller) => rule === 'opponentAllCreaturesAttackIfOneAttacks' && controller !== attackingPlayer,
  );
}

/** CR 614.1a / Anthem of Rakdos: count of active Hellbent double-damage rules for `controller`. */
export function hellbentDoubleDamageCount(state: GameState, controller: PlayerId): number {
  if (state.players[controller].hand.length !== 0) return 0;
  let count = 0;
  for (const oid of state.battlefield) {
    if (controllerOf(state, oid) !== controller) continue;
    for (const ability of abilitiesOf(state, oid)) {
      if (
        ability.kind === 'staticGameRule' &&
        ability.rule === 'hellbentDoubleDamageDealtByControlledSources'
      ) {
        count += 1;
      }
    }
  }
  return count;
}

/** CR 601.2f / Grand Arbiter Augustin IV: white spells you cast cost {1} less, blue spells you cast cost {1} less. */
export function grandArbiterSpellCostReduction(
  state: GameState,
  player: PlayerId,
  colors: readonly string[],
): number {
  const isWhite = colors.includes('W');
  const isBlue = colors.includes('U');
  if (!isWhite && !isBlue) return 0;
  const perSource = (isWhite ? 1 : 0) + (isBlue ? 1 : 0);
  let total = 0;
  for (const oid of state.battlefield) {
    if (controllerOf(state, oid) !== player) continue;
    for (const ability of abilitiesOf(state, oid)) {
      if (ability.kind === 'staticGameRule' && ability.rule === 'whiteAndBlueSpellsYouCastCostOneLess') {
        total += perSource;
      }
    }
  }
  return total;
}

/** Guile: if a spell or ability you control would counter a spell, exile it and you may play it free. */
export function hasCounterExileRule(state: GameState, player: PlayerId): boolean {
  return hasGameRule(
    state,
    (rule, controller) => rule === 'counteredSpellsExiledAndPlayableFree' && controller === player,
  );
}

/** CR 510.1a: whether creatures currently assign combat damage equal to toughness instead of power (Doran). */
export function creaturesAssignCombatDamageByToughness(state: GameState): boolean {
  return hasGameRule(state, (rule) => rule === 'creaturesAssignCombatDamageByToughness');
}

/** CR 121.2: whether Omen Machine / similar rule forbids all draws. */
export function playersCanDrawCards(state: GameState): boolean {
  return !hasGameRule(state, (rule) => rule === 'playersCantDrawCards');
}

/** CR 603.6a: whether Torpor Orb / similar rule suppresses creature ETB triggers. */
export function creaturesEnteringCauseTriggers(state: GameState): boolean {
  return !hasGameRule(state, (rule) => rule === 'creaturesEnteringDontCauseTriggers');
}

/** CR 614.1a / Containment Priest: nontoken creatures entering without being cast are exiled instead. */
export function exileNonCastNontokenCreaturesApplies(state: GameState): boolean {
  return hasGameRule(state, (rule) => rule === 'exileNontokenCreaturesEnteringWithoutBeingCast');
}

/** CR 508.1 / 509.1 / Gwafa Hazid: creatures with bribery counters on them can't attack or block. */
export function briberyCountersCantAttackOrBlockApplies(state: GameState): boolean {
  return hasGameRule(state, (rule) => rule === 'briberyCountersCantAttackOrBlock');
}
