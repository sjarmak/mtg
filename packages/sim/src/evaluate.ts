/**
 * Shared evaluators.
 *
 * Every policy scores the same things the same way (Forge's `ComputerUtil*` /
 * `CreatureEvaluator` split — `docs/research/prior-art-mtg-ai.md` §2.1), so a
 * creature is worth the same number whether we are deciding to cast it, attack
 * with it, block with it, or point removal at it.
 *
 * Two evaluators exist for creatures on purpose: `printedCreatureValue` reads
 * the DSL card (used for cards in hand, which have no game object yet) and
 * `boardCreatureValue` reads through the kernel's layer system (used for
 * permanents, so pump effects and damage are reflected).
 */
import type {
  Ability,
  Card,
  EngineStaticScope,
  GrantableKeyword,
  Keyword,
  StaticModification,
} from '@mtg/dsl';
import {
  assertNever,
  cardManaValue,
  isAttachingAbility,
  isGrantableKeywordAbilityKind,
  isLayeredStaticModification,
  isSagaCard,
  KEYWORDS,
  manaValue,
} from '@mtg/dsl';
import type { GameObject, GameState, ObjectId, PlayerId } from '@mtg/kernel';
import {
  copiableValuesOf,
  creaturesControlledBy,
  getObject,
  hasAttachmentModification,
  hasCombatModification,
  hasGrantableKeyword,
  hasKeyword,
  hasKeywordAbility,
  isDetained,
  opponentOf,
  powerOf,
  toughnessOf,
  tryObject,
} from '@mtg/kernel';
import type { CastPolicyConfig } from './config';

/** Sum of the configured value of each keyword in the list. */
export function keywordValue(config: CastPolicyConfig, keywords: readonly Keyword[]): number {
  let total = 0;
  for (const keyword of keywords) total += config.keywordValue[keyword];
  return total;
}

/**
 * What granting one name is worth, from whichever of the two tables holds it.
 *
 * The modification names one thing and the config prices two lists, for the
 * reason `CastPolicyConfig.grantedKeywordAbilityValue` gives: an evergreen
 * keyword and a keyword ability land in different halves of a permanent's
 * characteristics, so they are priced in different tables and read through the
 * same split `effectForModification` makes.
 */
function grantValue(config: CastPolicyConfig, keyword: GrantableKeyword): number {
  return isGrantableKeywordAbilityKind(keyword)
    ? config.grantedKeywordAbilityValue[keyword]
    : config.keywordValue[keyword];
}

/**
 * What one static modification is worth on one permanent, in the units a body
 * is valued in.
 *
 * One owner, because two things ask it: a lord's printed static, valued for a
 * card still in hand, and an equip clause, valued for the creature the
 * activation policy is choosing to attach to (`policies/activate.ts`). CR 613
 * gives them the same two layers and the kernel registers the same record for
 * both, so a second scale here would price a +2/+0 on a weapon differently from
 * a +2/+0 on an anthem.
 */
export function modificationValue(config: CastPolicyConfig, modification: StaticModification): number {
  switch (modification.kind) {
    case 'statBonus':
      return modification.power * config.powerWeight + modification.toughness * config.toughnessWeight;
    case 'grantKeyword':
      return grantValue(config, modification.keyword);
    case 'grantKeywordAbilities':
      return modification.grants.reduce(
        (total, grant) =>
          total +
          (grant.kind === 'keyword'
            ? grantValue(config, grant.keyword)
            : grant.kind === 'landwalk'
              ? config.grantedLandwalkValue
              : 0),
        0,
      );
    case 'definePt': {
      const count = config.definePtAssumedCount;
      return (
        (count + modification.powerOffset) * config.powerWeight +
        (count + modification.toughnessOffset) * config.toughnessWeight
      );
    }
    case 'statBonusPer': {
      // The same assumed count `definePt` above spends, for the same reason:
      // both are a live tally this function has no board to read. It is on the
      // body scale rather than at zero because the modification *is* a body
      // change — the arms below are zero because a replacement and a combat
      // restriction are not, which is a different fact about them and not a
      // shared shrug.
      const count = config.definePtAssumedCount;
      return (
        modification.power * count * config.powerWeight +
        modification.toughness * count * config.toughnessWeight
      );
    }
    case 'statBonusPerColor':
      return modification.power * config.definePtAssumedCount * config.powerWeight;
    // Zero, and the scale is why. Every term above is power and toughness: this
    // function prices a modification as the body it changes, and a CR 614
    // replacement changes no body at all. There is no number here to multiply —
    // its value is a future damage, life-gain, or discard event, which is not a
    // characteristic and not on this scale. `@mtg/deckbuild`'s
    // `staticModificationValue` reaches the same zero from the deck-shaped
    // argument.
    case 'doubleDamage':
    case 'doubleLifeGain':
    case 'doublePlusOnePlusOneCountersOnCreaturesYouControl':
    case 'addCountersOnControlledPermanents':
    case 'addCountersOnYou':
    case 'damageCannotReduceControllerLifeBelow':
    case 'discardedByOpponentEntersBattlefield':
    case 'creaturesYouControlEnterWithPlusOnePlusOneCounterFromGraveyard':
    case 'otherCreaturesYouControlEnterWithCountersEqualToPower':
    case 'preventDamageToSelfAndRemoveCounters':
    case 'preventDamageToYouFromOpponentSources':
    case 'shuffleIntoLibraryInsteadOfGraveyard':
    case 'exileInsteadOfDying':
      return 0;
    // The combat class (`static-modification-class.ts`) is zero for the same
    // scale reason as the replacement effects above: this function prices a
    // modification as the power/toughness it changes, and none of the nine
    // change power or toughness. `cantAttack`, `cantBlock`, `cantBeBlocked`,
    // `attacksEachCombatIfAble`, `mustBeBlockedIfAble`,
    // `canBlockAnyNumber`, `blockOnlyCreaturesWithKeyword`,
    // `cantBeBlockedBySubtype` and `cantAttackWithoutAnyOf` are
    // combat-legality facts (CR 508/509), not characteristics, and this
    // evaluator has a body-shaped scale to spend them on and none to spend. A
    // bot policy that needs to weigh a combat restriction reads it where it
    // decides whether to attack or block
    // (`legal.ts` already refuses an illegal choice before the policy sees
    // it), not here where a card in hand is scored as a body.
    case 'cantAttack':
    case 'cantBlock':
    case 'cantBeBlocked':
    case 'attacksEachCombatIfAble':
    case 'mustBeBlockedIfAble':
    case 'canBlockAnyNumber':
    case 'canBlockAdditionalCreature':
    case 'canAttackAsThoughNoDefender':
    case 'blockOnlyCreaturesWithKeyword':
    case 'cantBeBlockedBySubtype':
    case 'cantBeBlockedExceptBySubtype':
    case 'cantBeBlockedByFilter':
    case 'cantBeBlockedByLowerPowerThanSource':
    case 'cantBeBlockedExceptByMinBlockers':
    case 'cantAttackUnlessDefendingControls':
    case 'cantAttackDuringExtraTurns':
    case 'addSubtype':
    case 'addChosenCreatureType':
    case 'addChosenBasicLandType':
    case 'grantKeywordToCombatPartners':
    case 'removeKeywordAbility':
    case 'assignCombatDamageAsThoughUnblocked':
    case 'statBonusFromLinkedExile':
    case 'becomesArtifactCreature':
    case 'notACreature':
    case 'loseAndCantHaveKeyword':
    case 'cantAttackWithoutAnyOf':
    case 'cantAttackOrBlock':
    case 'cantAttackOrBlockAlone':
    case 'cantAttackUnlessDefendingPlayerControlsLandType':
    case 'statBonusPerSharedCreatureType':
    case 'cantBeBlockedByMoreThanOne':
    case 'preventCombatDamage':
    case 'cantTransform':
    case 'grantTriggeredAbility':
    case 'grantActivatedAbility':
    case 'grantAnyColorManaAbility':
    case 'grantManaAbility':
    case 'gainActivatedAbilitiesOfOtherCreaturesWithCounter':
    case 'addCardType':
    case 'hasActivatedAbilitiesOfLinkedExile':
    case 'cantHaveCounters':
    case 'preventDamagePutMinusOneCounters':
    case 'addColorsAndCreatureType':
    case 'cantBlockSubtype':
    case 'cantBeBlockedByKeyword':
    case 'selfDamageCantBePrevented':
    case 'doubleDamageToOpponentsAndPreventHalfToYou':
    case 'preventCombatDamageToSelfAndExileTopLibrary':
    case 'hasActivatedAbilitiesOfExiledCreatureCards':
    case 'mayChooseNotToUntap':
    case 'gainsActivatedAbilitiesFromAllGraveyardCreatures':
    case 'landsWithCounterAreCreatures':
    case 'cantBeBlockedExceptByCount':
    case 'doesNotUntap':
    case 'reduceActivatedAbilityCost':
    case 'preventDamageToYouAndCreaturesYouControl':
    case 'opponentsCreaturesEnterTapped':
    case 'addDamageFromControlledSources':
    case 'cantBlockWithPowerAtMost':
    case 'grantSacrificeSourceDamageAbility':
    case 'nonbasicLandwalk':
    case 'cantBeBlockedBySubtypes':
    case 'becomesBasicLandType':
    case 'ifSelfWouldDiePutOnBottomOfLibrary':
    case 'creaturesYouControlEnterAsCopyOfSelf':
    case 'subtypeCombatDamageToPlayerMillsInstead':
    case 'doesNotUntapDuringUntapStep':
    case 'preventDamageToYouFromCreatures':
    case 'animateOtherNonAuraEnchantments':
    case 'cantBeBlockedExceptByAtLeast':
    case 'cantAttackUnlessReturnPermanent':
    case 'cantBeBlockedUnlessAllBlock':
    case 'cantBeBlockedByPowerLessThanLandCount':
    case 'cantAttackUnlessDefendingControlsEnchantmentOrEnchanted':
    case 'blocksEachCombatIfAble':
    case 'mustBeBlockedByAllSelfOrEnchanted':
    case 'protectionFromChosenColor':
    case 'addLifeGain':
    case 'creaturesDamagedBySelfExileIfDie':
    case 'preventNoncombatDamageToOtherControlledCreatures':
    case 'preventDamageFromBlockedCreatures':
    case 'redirectAllDamageFromControllerToSelf':
    case 'exileNoncastNontokenCreatures':
    case 'dynamicSelfStatBonus':
    case 'animateSelfDuringYourTurn':
    case 'preventAllDamageToSelfDuringYourTurn':
    case 'copyLinkedExileCreatureStatsAndTypesKeepingSubtype':
    case 'halveAllDamageRoundedDown':
    case 'preventDamageToControlledCreaturesFromControlledSources':
    case 'preventDamageFromSelfToRedCreatures':
    case 'damageToSelfBecomesPlusOneCounters':
    case 'selfCombatDamageToPlayerCountersAndMill':
    case 'eachLandGetsPlusTwoWhileCreature':
    case 'enchantedFlameKinBuff':
    case 'hellbentGobhobblerBuff':
    case 'characteristicAllColors':
      return 0;
    case 'statBonusOfChosenColor':
    case 'eachLegendaryCreatureGetsBonusPerOther':
      return (modification.power + modification.toughness) * 1.5;
    default:
      return assertNever(modification, 'modificationValue');
  }
}

/**
 * What a static modification is worth *on this permanent, right now* — the
 * board-reading half of the pair above, in the sense `boardCreatureValue` is
 * the board-reading half of `printedCreatureValue`.
 *
 * One term separates it from the printed figure: a keyword the permanent
 * already has is worth nothing to grant it again, which is the layer 6 half of
 * `boardCreatureValue`'s arithmetic (it sums the keywords the creature has, and
 * a second copy of one adds nothing). Layer 7c has no equivalent term, because
 * both P/T modifications DSL v1 expresses are additive.
 */
export function modificationValueOn(
  config: CastPolicyConfig,
  state: GameState,
  oid: ObjectId,
  modification: StaticModification,
): number {
  if (modification.kind === 'grantKeyword' && hasGrantableKeyword(state, oid, modification.keyword)) return 0;
  return modificationValue(config, modification);
}

/**
 * Value of one printed ability, in the same units a body is valued in: for a
 * static, what it grants times the permanents it is assumed to reach; for a
 * trigger, what its condition is worth (`CastPolicyConfig.triggerValue`).
 *
 * The bot has to want to cast a lord, and a lord in hand is a vanilla body plus
 * a line of text. Without this the policy scores "Merfolk Tidecaller, 2/2" exactly
 * as it scores a 2/2 bear, and `mtg-bc2.132`'s risk 3 lands: a seeded balance
 * run over a set whose mechanic the bots never use reports healthy numbers for
 * a format nobody has actually played.
 */
export function printedAbilityValue(config: CastPolicyConfig, ability: Ability): number {
  switch (ability.kind) {
    case 'static': {
      const reach = ability.scope === 'self' ? 1 : config.staticAbilityReach;
      return reach * modificationValue(config, ability.modification);
    }
    case 'triggered':
      return config.triggerValue[ability.condition];
    case 'activated':
      // A flat figure per ability, discounted by what activating costs, for the
      // same reason `triggerValue` is flat: nothing in this policy reads an
      // effect payload when it is valuing a card in hand. Whether to activate
      // *this* one, at *that* target, is the activation policy's question and
      // it reads the payload there (`policies/activate.ts`).
      return Math.max(0, config.activationValue - config.activationCostWeight * manaValue(ability.cost.mana));
    case 'staticPlayerRule':
      // This body-shaped evaluator has no opponent-action forecast to price a
      // conditional rule against. Legality still reads and enforces it live.
      return 0;
    case 'staticGameRule':
      // The kernel enforces this live board rule; this printed-card heuristic
      // has no result context in which to price it.
      return 0;
    case 'stateTriggered':
      // The live kernel executes it; this hand-value heuristic has no board.
      return 0;
    case 'staticBundle':
      // The live board and library decide both reach and uptime.
      return 0;
    case 'staticActivationRule':
      // The named opposing source is unavailable while this card is in hand.
      return 0;
    case 'exertOnAttack':
      return ability.effects.length === 0 ? 0.15 : 0.7;
    default:
      return assertNever(ability, 'printedAbilityValue');
  }
}

function printedAbilitiesValue(config: CastPolicyConfig, card: Card): number {
  return card.abilities.reduce((sum, ability) => sum + printedAbilityValue(config, ability), 0);
}

/** Value of a creature card as printed, for cards that are not on the battlefield yet. */
export function printedCreatureValue(config: CastPolicyConfig, card: Card): number {
  if (card.kind !== 'creature') return 0;
  return (
    config.creatureBaseValue +
    card.power * config.powerWeight +
    card.toughness * config.toughnessWeight +
    keywordValue(config, card.keywords) +
    printedAbilitiesValue(config, card)
  );
}

/**
 * How much of a static's reach this permanent's own body does not already show.
 *
 * `boardCreatureValue` reads `powerOf`, `toughnessOf` and `hasKeyword`, so
 * whatever a static grants *to its own source* is already in the figure. The
 * kernel's `staticFilterFor` says exactly which scopes do that: `self` is the
 * source alone, `creaturesYouControl` matches the source too when the source is
 * a creature, and `otherCreaturesYouControl` excludes it. So the board-side term
 * is the printed reach less the one permanent the layers already spoke for.
 */
function boardStaticReach(config: CastPolicyConfig, scope: EngineStaticScope): number {
  switch (scope) {
    case 'self':
      return 0;
    case 'creaturesYouControl':
      return Math.max(0, config.staticAbilityReach - 1);
    case 'otherCreaturesYouControl':
    case 'otherPermanentsYouControl':
      return config.staticAbilityReach;
    case 'landsYouControl':
    case 'allLands':
    case 'allCreatures':
    case 'allPermanents':
    case 'permanentsYouControl':
    case 'creaturesOpponentsControl':
    case 'pairedCreatures':
      return 0;
    default:
      return assertNever(scope, 'boardStaticReach');
  }
}

/**
 * What a permanent's printed abilities are worth on top of the body the layers
 * describe.
 *
 * `printedCreatureValue` has counted abilities since the ability model landed
 * and this evaluator has not, so a lord in hand was worth its line of text and
 * the same lord on the battlefield was a vanilla body — to the block policy
 * deciding whether to trade it, to the chump ordering deciding which creature is
 * cheapest to throw away, and to the targeting policy deciding which creature to
 * point removal at. Killing a permanent takes its text as well as its body.
 *
 * A trigger and an activation are worth what they are worth in hand: neither
 * leaves a trace in the layer system for `boardCreatureValue` to have read
 * already. A static does leave one, which is what `boardStaticReach` subtracts.
 */
function boardAbilityValue(config: CastPolicyConfig, ability: Ability): number {
  if (ability.kind !== 'static') return printedAbilityValue(config, ability);
  return boardStaticReach(config, ability.scope) * modificationValue(config, ability.modification);
}

/** Value of a permanent as it currently stands, layers and marked damage included. */
export function boardCreatureValue(config: CastPolicyConfig, state: GameState, oid: ObjectId): number {
  const object = tryObject(state, oid);
  if (object === undefined || object.card.kind !== 'creature') return 0;
  const remaining = Math.max(0, toughnessOf(state, oid) - object.damage);
  let keywords = 0;
  for (const keyword of KEYWORDS) {
    if (hasKeyword(state, oid, keyword)) keywords += config.keywordValue[keyword];
  }
  const abilities = object.card.abilities.reduce(
    (sum, ability) => sum + boardAbilityValue(config, ability),
    0,
  );
  return (
    config.creatureBaseValue +
    powerOf(state, oid) * config.powerWeight +
    remaining * config.toughnessWeight +
    keywords +
    abilities
  );
}

/**
 * What keeping this permanent is worth, which is its body less what a live
 * restriction has taken from it.
 *
 * `boardCreatureValue` reads the layers, so a pump, a counter, a shrink and
 * marked damage are already in it, and a combat restriction is not: CR 508 and
 * 509 permissions are not characteristics. That made a creature under "can't
 * attack or block" score exactly what its free twin scores, and a choice between
 * the two fell to enumeration order. This is the evaluator for a choice between
 * permanents the seat already controls — which one survives the legend rule,
 * which one goes to a sacrifice — and it reads the same live queries combat
 * legality does (`combat.ts`'s `cannotAttack` and `cannotBlock`), so an Aura, a
 * static and detention all count.
 *
 * Each restriction costs `denialShare` of the body, the share `auraScore` charges
 * per clause when it puts the same Aura on a creature, so the two policies read
 * one scale. A permanent that does not untap loses the whole body, for that
 * function's reason: it is held out of both halves of combat and every tap cost.
 */
export function standingPermanentValue(
  config: CastPolicyConfig,
  denialShare: number,
  state: GameState,
  oid: ObjectId,
): number {
  const body = boardCreatureValue(config, state, oid);
  if (body === 0) return 0;
  if (hasAttachmentModification(state, oid, 'doesNotUntap')) return 0;
  const detained = isDetained(state, oid);
  const both = hasCombatModification(state, oid, 'cantAttackOrBlock');
  const cantAttack =
    detained ||
    both ||
    hasAttachmentModification(state, oid, 'cantAttack') ||
    hasCombatModification(state, oid, 'cantAttack');
  const cantBlock =
    detained ||
    both ||
    hasAttachmentModification(state, oid, 'cantBlock') ||
    hasCombatModification(state, oid, 'cantBlock');
  const lost = (cantAttack ? denialShare : 0) + (cantBlock ? denialShare : 0);
  return body * (1 - Math.min(1, lost));
}

/**
 * What a copy of this permanent is worth: its copiable values (CR 707.2) priced
 * as a printed card.
 *
 * A copy takes what is printed, as modified by other copy effects, and nothing
 * else, so an Aura's pump, a counter and marked damage on the original stay
 * where they are. Ranking a copy choice by the original's current body made a
 * 1/1 under a +4/+4 Aura look like the best creature to copy.
 */
export function copiedCreatureValue(config: CastPolicyConfig, state: GameState, oid: ObjectId): number {
  return tryObject(state, oid) === undefined ? 0 : printedCreatureValue(config, copiableValuesOf(state, oid));
}

/**
 * Baseline value of casting a card, before its targets are scored. Creatures are
 * valued as bodies; noncreature spells get a flat base and earn the rest of
 * their score from the targeting policy.
 */
export function printedCardValue(config: CastPolicyConfig, card: Card): number {
  if (card.kind === 'creature') return printedCreatureValue(config, card);
  if (card.kind === 'land') return 0;
  if (card.kind === 'artifact' || (card.kind === 'enchantment' && isSagaCard(card))) {
    return config.spellBaseValue + cardManaValue(card) * 0.5 + printedAbilitiesValue(config, card);
  }
  return config.spellBaseValue;
}

/**
 * Value of putting a matching permanent card directly from hand onto the battlefield
 * without paying its mana cost (accounting for ETB triggers, Living Weapon, and Equipment pump).
 */
export function handToBattlefieldCardValue(config: CastPolicyConfig, card: Card): number {
  let total = printedCardValue(config, card) + cardManaValue(card) * 0.5;
  if (card.keywordAbilities?.some((ka) => ka.kind === 'livingWeapon')) {
    total += config.creatureBaseValue + 1;
  }
  for (const ability of card.abilities) {
    if (isAttachingAbility(ability)) {
      for (const mod of ability.attach.modifications) {
        if (isLayeredStaticModification(mod)) {
          total += modificationValue(config, mod);
        } else if (mod.kind === 'yourTurnStatBonus') {
          total += Math.max(0, mod.power * config.powerWeight + mod.toughness * config.toughnessWeight);
        } else if (mod.kind === 'doubleEquippedCombatDamage') {
          total += 2;
        }
      }
    } else if (
      ability.kind === 'triggered' &&
      (ability.condition === 'selfEnters' ||
        ability.condition === 'selfEntersOrAttacks' ||
        ability.condition === 'selfEntersOrTransformsInto')
    ) {
      total += config.triggerValue[ability.condition];
    }
  }
  return total;
}

/** Would `damage` from a source with `deathtouch` finish this creature off? */
export function isLethalDamage(
  state: GameState,
  oid: ObjectId,
  damage: number,
  deathtouch: boolean,
): boolean {
  if (damage <= 0) return false;
  if (deathtouch) return true;
  const object = tryObject(state, oid);
  if (object === undefined) return false;
  return object.damage + damage >= toughnessOf(state, oid);
}

/** Untapped creatures a player controls — the pool that can block next turn. */
export function untappedCreatures(state: GameState, player: PlayerId): readonly GameObject[] {
  return creaturesControlledBy(state, player).filter((object) => !object.tapped);
}

export function totalPower(state: GameState, oids: readonly ObjectId[]): number {
  let total = 0;
  for (const oid of oids) total += Math.max(0, powerOf(state, oid));
  return total;
}

/**
 * How much damage the opponent could swing for on their next turn, ignoring
 * summoning sickness (a conservative race estimate: it treats every untapped
 * body as a potential attacker).
 */
export function opponentThreat(state: GameState, me: PlayerId): number {
  const them = opponentOf(me);
  return totalPower(
    state,
    untappedCreatures(state, them).map((object) => object.oid),
  );
}

/** Combat outcome of a single attacker meeting a single blocker. */
export interface CombatExchange {
  readonly attackerDies: boolean;
  readonly blockerDies: boolean;
}

/**
 * Resolves one attacker against one blocker, respecting first strike, double
 * strike, deathtouch, and indestructible. First-strike damage is resolved
 * before regular damage so a creature that dies in step 1 deals no step-2
 * damage back.
 */
export function resolveExchange(state: GameState, attacker: ObjectId, blocker: ObjectId): CombatExchange {
  const attackerPower = Math.max(0, powerOf(state, attacker));
  const blockerPower = Math.max(0, powerOf(state, blocker));
  const attackerDeathtouch = hasKeyword(state, attacker, 'deathtouch');
  const blockerDeathtouch = hasKeyword(state, blocker, 'deathtouch');
  const attackerDouble = hasKeywordAbility(state, attacker, 'doubleStrike');
  const blockerDouble = hasKeywordAbility(state, blocker, 'doubleStrike');
  const attackerFirst = hasKeyword(state, attacker, 'firstStrike') || attackerDouble;
  const blockerFirst = hasKeyword(state, blocker, 'firstStrike') || blockerDouble;
  const attackerRegular = !hasKeyword(state, attacker, 'firstStrike') || attackerDouble;
  const blockerRegular = !hasKeyword(state, blocker, 'firstStrike') || blockerDouble;
  const attackerIndestructible = hasKeywordAbility(state, attacker, 'indestructible');
  const blockerIndestructible = hasKeywordAbility(state, blocker, 'indestructible');

  let damageToBlocker = 0;
  let damageToAttacker = 0;

  if (attackerFirst || blockerFirst) {
    if (attackerFirst) damageToBlocker += attackerPower;
    if (blockerFirst) damageToAttacker += blockerPower;
    const blockerDiesFirst =
      !blockerIndestructible && isLethalDamage(state, blocker, damageToBlocker, attackerDeathtouch);
    const attackerDiesFirst =
      !attackerIndestructible && isLethalDamage(state, attacker, damageToAttacker, blockerDeathtouch);
    if (attackerDiesFirst || blockerDiesFirst) {
      return { attackerDies: attackerDiesFirst, blockerDies: blockerDiesFirst };
    }
  }

  if (attackerRegular) damageToBlocker += attackerPower;
  if (blockerRegular) damageToAttacker += blockerPower;
  const blockerDies =
    !blockerIndestructible && isLethalDamage(state, blocker, damageToBlocker, attackerDeathtouch);
  const attackerDies =
    !attackerIndestructible && isLethalDamage(state, attacker, damageToAttacker, blockerDeathtouch);
  return { attackerDies, blockerDies };
}

/** Convenience: the DSL card behind an object id. */
export function cardOf(state: GameState, oid: ObjectId): Card {
  return getObject(state, oid).card;
}
