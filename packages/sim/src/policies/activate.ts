/**
 * Activation policy: which printed ability to pay for, at what, and whether to
 * pay for it at all.
 *
 * The kernel has already enumerated every activation this seat could pay for,
 * with every legal target tuple, exactly as it enumerates casts — so this
 * policy never has to know what is legal, only what is good. That is the same
 * division `chooseCast` works under, and it is why an ability's targets are
 * scored by the same `effectScore` switch a spell's are: a bot that valued the
 * damage from an ability differently from the damage from a bolt would be two
 * heuristics wearing one name.
 *
 * An equip ability is the one activation whose value is not in its effect list,
 * because CR 702.6b prints none: `attachmentValue` below is what it is scored
 * on instead, and it is the same scale a printed static's modification is
 * scored on rather than a second one.
 *
 * Risk 3 of `docs/design/dsl-v1-ability-model.md` is what this file answers. A
 * balance run over a set whose mechanic the bots never use reports healthy
 * numbers for a format nobody has played, and the way that happens is not a bug
 * in the kernel — it is an enumerated action nothing scores.
 */
import type { ActivatedAbility, AttachingAbility, Color, Effect, GrantableKeyword } from '@mtg/dsl';
import {
  adventureFaceOf,
  cardManaValue,
  fusedSplitSpellFaceOf,
  modalBackFaceOf,
  COLORS,
  effectsForActivatedAbility,
  hasTarget,
  isAttachingAbility,
  isCastable,
  isCyclingFamilyAbility,
  isGrantableKeywordAbilityKind,
  isLiteralAmount,
  isPermanentCard,
  manaValue,
  settlePhyrexian,
  splitSpellFaceOf,
  spellEffectsFor,
} from '@mtg/dsl';
import type { Action, AgentView, ContinuousEffect, GameState, ObjectId } from '@mtg/kernel';
import {
  attachmentOf,
  availableMana,
  beneficialPumpDetails,
  controllerOf,
  counterCount,
  creaturesControlledBy,
  currentActivatedAbilityAt,
  effectiveActivationManaCost,
  eligibleAttackers,
  hasCardType,
  isCombatPumpWindow,
  landsControlledBy,
  NO_COUNTERS,
  objectFilter,
  opponentOf,
  pendingStackStatBonuses,
  playerOf,
  powerOf,
  repeatablePumpSteps,
  simulateCombatForCreature,
  toughnessOf,
  tryObject,
} from '@mtg/kernel';
import type { GreedyBotConfig } from '../config';
import {
  boardCreatureValue,
  handToBattlefieldCardValue,
  isLethalDamage,
  modificationValue,
  modificationValueOn,
  standingPermanentValue,
} from '../evaluate';
import { chooseAttackers } from './attack';
import { castTimingAllows } from './cast';
import { blockersNeeded, legalBlockersFor } from './combat';
import {
  battlefieldFetchValue,
  cardMatchesPrintedFilter,
  genericSearchLibraryScore,
  isBattlefieldLandSearch,
  type SearchLibraryEffect,
} from './library';
import { scoreEffectTargets } from './target';
import {
  bestMomirX,
  controlledColorCounts,
  momirDiscardScore,
  momirPoolStats,
  momirTargetLands,
  stealsMomirMana,
} from './momir';

type ActivateAction = Extract<Action, { type: 'activateAbility' }>;
type MomirAction = Extract<Action, { type: 'activateMomir' }>;
type JhoiraAction = Extract<Action, { type: 'activateJhoira' }>;

function stackEntrySearchesLibrary(state: GameState, entry: GameState['stack'][number]): boolean {
  if (entry.ability === null) {
    const card = entry.sourceCard ?? tryObject(state, entry.oid)?.card;
    if (card === undefined || !isCastable(card)) return false;
    return spellEffectsFor(card, entry.mode, 'ordinary').some((effect) => effect.kind === 'searchLibrary');
  }
  const sourceCard = entry.sourceCard ?? tryObject(state, entry.ability.sourceOid)?.card;
  const ability = sourceCard?.abilities[entry.ability.index];
  if (ability === undefined) return false;
  if (ability.kind === 'activated') {
    return (
      !isAttachingAbility(ability) &&
      effectsForActivatedAbility(ability, entry.mode).some((effect) => effect.kind === 'searchLibrary')
    );
  }
  return false;
}

/**
 * True when this priority window offers a castable instant that `chooseCast`
 * declined only because `holdInstants` is waiting for combat or the opponent's
 * turn. Used to avoid tapping out on our own turn for a mana-costing tapped
 * fetch (like a Panorama) when we can crack it on the opponent's end step for
 * the same untap timing.
 */
function hasHeldCastableInstant(view: AgentView, config: GreedyBotConfig): boolean {
  if (!config.cast.holdInstants) return false;
  if (view.state.turn.active !== view.player || view.state.stack.length > 0) return false;
  for (const option of view.decision.options) {
    if (option.type !== 'castSpell' && option.type !== 'beginCastSpell') continue;
    const physicalCard = tryObject(view.state, option.oid)?.card;
    const card =
      physicalCard === undefined
        ? undefined
        : option.splitFace === 'both'
          ? (fusedSplitSpellFaceOf(physicalCard) ?? physicalCard)
          : option.splitFace !== undefined
            ? (splitSpellFaceOf(physicalCard, option.splitFace) ?? physicalCard)
            : option.adventure === true
              ? (adventureFaceOf(physicalCard) ?? physicalCard)
              : option.modalBack === true
                ? (modalBackFaceOf(physicalCard) ?? physicalCard)
                : physicalCard;
    if (card === undefined || card.kind !== 'instant') continue;
    if (
      !castTimingAllows(view.state, view.player, card, option.mode ?? null, config.cast, option.castingCost)
    ) {
      return true;
    }
  }
  return false;
}

/**
 * The toughness this clause is worth to whatever it is attached to.
 *
 * Only `statBonus` moves toughness in a clause this can be handed:
 * `grantKeyword` is layer 6, and `checkEquipAbility` refuses `definePt`
 * outright (a CDA sets its *source's* power and toughness, and an equipped
 * creature is not the source). So the delta is a sum over the clause and needs
 * no layer walk of its own.
 */
function clauseToughness(ability: AttachingAbility): number {
  return ability.attach.modifications.reduce(
    (sum, modification) => sum + (modification.kind === 'statBonus' ? modification.toughness : 0),
    0,
  );
}

/**
 * Would this creature's toughness moving by `delta` put it in the graveyard?
 *
 * Two conditions take a creature off the battlefield and the layer system
 * answers neither on its own: a toughness of 0 or less (CR 704.5e) and damage
 * marked at or above the toughness (CR 704.5f). The one expression covers both,
 * because damage is never negative — it is `pumpScore`'s in
 * `policies/target.ts`, which asks the same question of a negative-toughness
 * pump, and asking it a second way here would let the bot decline the spell and
 * pay for the equip that does the same thing.
 *
 * One function for both directions of an equip. `toughnessOf` reads through the
 * layer system, so a prospective host does not have the clause yet and a
 * current one already does: attaching is `+clauseToughness`, moving away is
 * `-clauseToughness`, and the arithmetic in between is the same rule.
 */
function diesAtToughnessDelta(state: GameState, oid: ObjectId, delta: number): boolean {
  const object = tryObject(state, oid);
  if (object === undefined) return false;
  return toughnessOf(state, oid) + delta - object.damage <= 0;
}

/**
 * What a creature is worth *carrying* this clause, as a multiple of what the
 * clause says.
 *
 * The printed modification is the same two points of power on every body on the
 * board, so with nothing else to say the bot armed whichever creature the kernel
 * enumerated first, and enumeration is battlefield order, which is arrival
 * order. This is the term that breaks that tie on something: whether the
 * defending board can block the host at all, and if it can, whether the host
 * lives through its best blocker (`mtg-oc5a`).
 *
 * A multiplier and not an added constant, and applied to both sides of a move.
 * An added `bodyWeight x boardCreatureValue(host)` would clear
 * `activate.minimumValue` on the constant alone, so the bot would pay mana to
 * equip a clause worth nothing to the creature it landed on — a keyword it
 * already has, at a cost. Multiplying keeps a worthless clause worthless on
 * every body. Applying it to the loss term as well is what keeps a move between
 * two equal hosts at exactly zero, which is the free-move guard `attachmentValue`
 * is built around.
 *
 * `attachedNow` says which side is being priced, because `toughnessOf` reads
 * through the layer system: the current host's toughness already contains the
 * clause and a prospective host's does not.
 *
 * Two stated limits. It reads the host as an attacker, so a weapon bought to
 * hold a ground stall is priced on a combat the bot is not planning; and it
 * prices the block the defending board can make *now*, not after the defender
 * untaps. Both are the same trade `attackCapableCreatures` makes one file over:
 * a bot that solved the real question would be a search, not a policy.
 */
function hostQuality(
  state: GameState,
  config: GreedyBotConfig,
  ability: AttachingAbility,
  host: ObjectId,
  attachedNow: boolean,
): number {
  const { hostUnblockedMultiplier, hostSurvivesMultiplier, hostTradesMultiplier } = config.activate;
  const object = tryObject(state, host);
  if (object === undefined) return hostTradesMultiplier;
  const defenders = creaturesControlledBy(state, opponentOf(object.controller)).map(({ oid }) => oid);
  const blockers = legalBlockersFor(state, host, defenders);
  if (blockers.length < blockersNeeded(state, host, 0)) return hostUnblockedMultiplier;
  const toughness = toughnessOf(state, host) + (attachedNow ? 0 : clauseToughness(ability)) - object.damage;
  const biggest = blockers.reduce((most, blocker) => Math.max(most, powerOf(state, blocker)), 0);
  return toughness > biggest ? hostSurvivesMultiplier : hostTradesMultiplier;
}

/**
 * What paying for this equip would change on the board (CR 702.6b).
 *
 * The effect list an equip ability prints is empty — the attach clause replaces
 * it — so the score every other activation gets from its targets is zero here,
 * and a weapon is declined at every board for as long as the game lasts. What
 * it is worth instead is what being attached does to the creature chosen,
 * measured on the same scale a printed static's modification is measured on
 * (`modificationValue`).
 *
 * Two terms, because an equip is a *move* as often as it is a pickup:
 *
 *  - the host gains what the clause grants it, read off the board, so a keyword
 *    it already has is worth nothing and the bot arms the creature that gains
 *    something;
 *  - the creature it is currently attached to loses that same clause, read off
 *    the printed modification rather than off the board. Asking the board there
 *    would read this weapon's own grant back as a keyword the old host already
 *    has, price the loss at zero, and buy a free move that changes nothing —
 *    which the bot would then pay for again next turn, and every turn after.
 *
 * Both terms are scaled by `hostQuality`, which is the only thing on this page
 * that distinguishes one legal host from another. The net is therefore zero for
 * a move between two creatures the clause is worth the same on, so a weapon is
 * picked up once and stays where it is, and positive only when the new body is
 * a better place for it than the old one — which is the whole of the move
 * behavior, and the reason the two lethality checks above have to be checks
 * rather than terms. Re-equipping the
 * creature it is already on is answered before either term, because the two
 * would disagree about it: nothing changes on that board, and the loss term
 * would price a bonus the creature keeps.
 *
 * Both terms are refused outright when the move would kill a creature we
 * control, in either direction, because neither of them can see that:
 *
 *  - the clause kills the creature it lands on. A `+6/-3` is six power less
 *    three toughness on every scale this file has, positive whatever the host
 *    is, so the bot armed a 2/2 with it and a state-based action took the
 *    creature before priority came back — every turn it had the mana, and at
 *    healthy numbers in the balance gate;
 *  - the clause leaving kills the creature it is on now. A weapon granting
 *    toughness is the only thing keeping some hosts alive, and the loss term
 *    prices it from the printed modification, which cannot tell a creature that
 *    shrugs the move off from one that dies to it (`mtg-nvte`).
 *
 * That second check is the one board read on the loss side, and it is
 * deliberately about lethality alone. Reading the board for the clause's
 * *value* there is the free-move bug the term above exists to avoid; asking
 * whether the creature survives is a different question, and it has no answer
 * in the print.
 *
 * Both are priced at `target.ownGoalPenalty`, which is what `pumpScore` charges
 * for the same clause arriving as a spell.
 */
function attachmentValue(
  state: GameState,
  config: GreedyBotConfig,
  ability: AttachingAbility,
  option: ActivateAction,
): number {
  const target = option.targets[0];
  if (target === undefined || target === null || target.kind !== 'permanent') return 0;
  const current = attachmentOf(state, option.oid);
  if (current === target.oid) return 0;
  const toughness = clauseToughness(ability);
  if (diesAtToughnessDelta(state, target.oid, toughness)) return -config.target.ownGoalPenalty;
  if (current !== undefined && diesAtToughnessDelta(state, current, -toughness)) {
    return -config.target.ownGoalPenalty;
  }
  // Both terms sum over the clause, because a move carries every modification
  // on it at once: the new host gains all of them and the old host loses all of
  // them, so pricing one would buy a move on the strength of half the weapon.
  const modifications = ability.attach.modifications.filter(
    (
      modification,
    ): modification is Exclude<
      typeof modification,
      {
        kind:
          | 'grantSacrificeDamageAbility'
          | 'grantUpkeepDrawAbility'
          | 'loseKeyword'
          | 'preventAllNoncombatDamage'
          | 'grantKeywordIfHostHasSubtype'
          | 'doesNotUntap'
          | 'grantTapDamageAbility'
          | 'grantBecomesTargetOfSpellDamageAbility'
          | 'setColorAndAddSubtype'
          | 'statBonusPerSameNameAsLinkedExile'
          | 'grantScryAbility'
          | 'cantBeBlockedExceptBySubtype'
          | 'equippedSubtypeStatBonus'
          | 'grantTapDamageAbilities'
          | 'preventDamageToEquipped'
          | 'asLongAsEquippedCreatureIsSubtype'
          | 'cantBeBlockedBySubtypes'
          | 'doubleEquippedCombatDamage'
          | 'copyEquippedNonManaActivatedAbility'
          | 'grantPowerTeamPumpAbility'
          | 'allCreatureTypes'
          | 'grantDefender'
          | 'addCreatureType'
          | 'yourTurnStatBonus'
          | 'asLongAsEquippedHost'
          | 'redirectControllerDamageToEquipped'
          | 'statBonusPerSelfCounter'
          | 'statBonusPerControlledColors'
          | 'opponentsCantCastDuringYourTurnWhileAttached'
          | 'statBonusPerEquipmentAttached'
          | 'statBonusPerDynamicCount'
          | 'mustBeBlockedByAll'
          | 'cantBeBlockedByMoreThanOne'
          | 'cantBeBlockedByPowerRange'
          | 'addSubtypes'
          | 'setBasePt'
          | 'yourTurnOrOtherKeyword'
          | 'conditionalOpponentGraveyardBonus'
          | 'preventDamageAndPutPlusCounters'
          | 'protectionOutsideCommanderIdentity'
          | 'cantLoseAndOpponentsCantWin'
          | 'playFromTopOfLibraryWhileAttached'
          | 'equippedCreaturesYouControlBonus'
          | 'otherEquipCostsLess'
          | 'grantUnattachActivatedAbility'
          | 'grantSacrificeEquipmentActivatedAbility'
          | 'grantTapManaAnyColor'
          | 'grantTapSacrificeThreeMana';
      }
    > =>
      modification.kind !== 'grantSacrificeDamageAbility' &&
      modification.kind !== 'grantUpkeepDrawAbility' &&
      modification.kind !== 'loseKeyword' &&
      modification.kind !== 'preventAllNoncombatDamage' &&
      modification.kind !== 'grantKeywordIfHostHasSubtype' &&
      modification.kind !== 'doesNotUntap' &&
      modification.kind !== 'grantTapDamageAbility' &&
      modification.kind !== 'grantBecomesTargetOfSpellDamageAbility' &&
      modification.kind !== 'setColorAndAddSubtype' &&
      modification.kind !== 'statBonusPerSameNameAsLinkedExile' &&
      modification.kind !== 'grantScryAbility' &&
      modification.kind !== 'cantBeBlockedExceptBySubtype' &&
      modification.kind !== 'equippedSubtypeStatBonus' &&
      modification.kind !== 'grantTapDamageAbilities' &&
      modification.kind !== 'preventDamageToEquipped' &&
      modification.kind !== 'asLongAsEquippedCreatureIsSubtype' &&
      modification.kind !== 'cantBeBlockedBySubtypes' &&
      modification.kind !== 'doubleEquippedCombatDamage' &&
      modification.kind !== 'copyEquippedNonManaActivatedAbility' &&
      modification.kind !== 'grantPowerTeamPumpAbility' &&
      modification.kind !== 'allCreatureTypes' &&
      modification.kind !== 'grantDefender' &&
      modification.kind !== 'addCreatureType' &&
      modification.kind !== 'yourTurnStatBonus' &&
      modification.kind !== 'asLongAsEquippedHost' &&
      modification.kind !== 'redirectControllerDamageToEquipped' &&
      modification.kind !== 'statBonusPerSelfCounter' &&
      modification.kind !== 'statBonusPerControlledColors' &&
      modification.kind !== 'opponentsCantCastDuringYourTurnWhileAttached' &&
      modification.kind !== 'statBonusPerEquipmentAttached' &&
      modification.kind !== 'statBonusPerDynamicCount' &&
      modification.kind !== 'mustBeBlockedByAll' &&
      modification.kind !== 'cantBeBlockedByMoreThanOne' &&
      modification.kind !== 'cantBeBlockedByPowerRange' &&
      modification.kind !== 'addSubtypes' &&
      modification.kind !== 'setBasePt' &&
      modification.kind !== 'yourTurnOrOtherKeyword' &&
      modification.kind !== 'conditionalOpponentGraveyardBonus' &&
      modification.kind !== 'preventDamageAndPutPlusCounters' &&
      modification.kind !== 'protectionOutsideCommanderIdentity' &&
      modification.kind !== 'cantLoseAndOpponentsCantWin' &&
      modification.kind !== 'playFromTopOfLibraryWhileAttached' &&
      modification.kind !== 'equippedCreaturesYouControlBonus' &&
      modification.kind !== 'otherEquipCostsLess' &&
      modification.kind !== 'grantUnattachActivatedAbility' &&
      modification.kind !== 'grantSacrificeEquipmentActivatedAbility' &&
      modification.kind !== 'grantTapManaAnyColor' &&
      modification.kind !== 'grantTapSacrificeThreeMana',
  );
  const gained =
    modifications.reduce(
      (sum, modification) => sum + modificationValueOn(config.cast, state, target.oid, modification),
      0,
    ) * hostQuality(state, config, ability, target.oid, false);
  const lost =
    current === undefined
      ? 0
      : modifications.reduce((sum, modification) => sum + modificationValue(config.cast, modification), 0) *
        hostQuality(state, config, ability, current, true);
  return gained - lost;
}

const PROTECTIVE_KEYWORDS = new Set(['indestructible', 'hexproof', 'shroud']);

/**
 * When an activation's effects are purely temporary combat-enabling grants
 * (e.g. Gargoyle Sentinel removing defender and gaining flying, or a single-target
 * evasion/combat-keyword grant) on our own creature, verify that `chooseAttackers`
 * will actually declare at least one targeted creature as an attacker once those
 * effects apply. Returns:
 * - `'defer'` during `upkeep` / `draw` so we wait for `precombatMain` / `beginCombat`,
 * - `'decline'` if `chooseAttackers` leaves the targeted creature(s) at home,
 * - `'allow'` otherwise.
 */
function grantedKeywordContinuousEffect(
  oid: ObjectId,
  keyword: GrantableKeyword,
  removeKeywordAbility: 'defender' | 'hexproof' | undefined,
  nextId: number,
  sourceOid: ObjectId,
): ContinuousEffect {
  if (isGrantableKeywordAbilityKind(keyword)) {
    return {
      id: `ce-${nextId}`,
      kind: 'abilityChange',
      layer: '6',
      affects: objectFilter({ oids: [oid] }),
      addKeywords: [],
      addKeywordAbilities: [{ kind: keyword }],
      removeKeywords: [],
      removeKeywordAbilities: removeKeywordAbility === undefined ? [] : [{ kind: removeKeywordAbility }],
      addAbilities: [],
      prohibitActivation: false,
      removeAll: false,
      duration: 'endOfTurn',
      timestamp: nextId,
      sourceOid,
      enabledWhile: null,
    };
  }
  return {
    id: `ce-${nextId}`,
    kind: 'abilityChange',
    layer: '6',
    affects: objectFilter({ oids: [oid] }),
    addKeywords: [keyword],
    addKeywordAbilities: [],
    removeKeywords: [],
    removeKeywordAbilities: removeKeywordAbility === undefined ? [] : [{ kind: removeKeywordAbility }],
    addAbilities: [],
    prohibitActivation: false,
    removeAll: false,
    duration: 'endOfTurn',
    timestamp: nextId,
    sourceOid,
    enabledWhile: null,
  };
}

function checkTemporaryCombatActivation(
  state: GameState,
  view: AgentView,
  config: GreedyBotConfig,
  option: ActivateAction,
  effects: readonly Effect[],
): 'allow' | 'defer' | 'decline' {
  if (state.turn.active !== view.player || effects.length === 0) return 'allow';
  const step = state.turn.step;
  if (step !== 'upkeep' && step !== 'draw' && step !== 'precombatMain' && step !== 'beginCombat') {
    return 'allow';
  }

  let targetIndex = 0;
  const targetOids = new Set<ObjectId>();
  const addedContinuous: ContinuousEffect[] = [];
  const addedCombatRules: GameState['turnCombatRules'][number][] = [];
  let nextId = state.nextId;

  for (const effect of effects) {
    const target = hasTarget(effect) ? (option.targets[targetIndex++] ?? null) : null;
    if (effect.kind === 'grantKeywordUntilEndOfTurn') {
      if (effect.duration === 'whileYouControlSource' || effect.scope !== undefined) return 'allow';
      if (PROTECTIVE_KEYWORDS.has(effect.keyword) && effect.removeKeywordAbility !== 'defender') {
        return 'allow';
      }
      const oid =
        target?.kind === 'permanent'
          ? target.oid
          : effect.target.kind === 'selfCreature'
            ? option.oid
            : undefined;
      if (oid === undefined || controllerOf(state, oid) !== view.player) return 'allow';
      targetOids.add(oid);
      addedContinuous.push(
        grantedKeywordContinuousEffect(oid, effect.keyword, effect.removeKeywordAbility, nextId, option.oid),
      );
      nextId += 1;
    } else if (effect.kind === 'grantChosenKeywordUntilEndOfTurn') {
      if (effect.keywords.some((keyword) => PROTECTIVE_KEYWORDS.has(keyword))) return 'allow';
      const oid =
        target?.kind === 'permanent'
          ? target.oid
          : effect.target.kind === 'selfCreature'
            ? option.oid
            : undefined;
      if (oid === undefined || controllerOf(state, oid) !== view.player) return 'allow';
      targetOids.add(oid);
      const keyword = effect.keywords[0];
      if (keyword !== undefined) {
        addedContinuous.push(grantedKeywordContinuousEffect(oid, keyword, undefined, nextId, option.oid));
        nextId += 1;
      }
    } else if (effect.kind === 'cantBeBlockedThisTurn') {
      if (effect.allCreatures === true || effect.scope !== undefined) return 'allow';
      if (target === null || target.kind !== 'permanent') return 'allow';
      if (controllerOf(state, target.oid) !== view.player) return 'allow';
      targetOids.add(target.oid);
      addedCombatRules.push({
        rule: effect.by === 'tokens' ? 'cantBeBlockedByTokensThisTurn' : 'cantBeBlockedThisTurn',
        sourceOid: option.oid,
        subject: target.oid,
      });
    } else {
      return 'allow';
    }
  }

  if (targetOids.size === 0) return 'allow';
  if (step === 'upkeep' || step === 'draw') return 'defer';

  const hypotheticalState: GameState = {
    ...state,
    nextId,
    continuous: [...state.continuous, ...addedContinuous],
    turnCombatRules: [...state.turnCombatRules, ...addedCombatRules],
  };
  const eligible = eligibleAttackers(hypotheticalState);
  const declared = chooseAttackers(hypotheticalState, view.player, eligible, config);
  return declared.some((attack) => targetOids.has(attack.oid)) ? 'allow' : 'decline';
}

const LIFE_PAYMENT_WEIGHT = 0.5;

function combatPumpActivationValue(
  state: GameState,
  view: AgentView,
  config: GreedyBotConfig,
  option: ActivateAction,
  ability: ActivatedAbility,
  sacrificed: number,
  tapped: number,
  discardedCard: number,
): number | null {
  const pump = beneficialPumpDetails(state, option, ability);
  if (pump === null) return null;
  if (
    pump.keywords.includes('haste') ||
    pump.keywords.includes('flying') ||
    pump.keywords.includes('menace')
  ) {
    return null;
  }
  const immediateLifeCost = (ability.cost.payLife ?? 0) + (option.lifePaid?.length ?? 0) * 2;
  if (pump.sorceryOnly) {
    if (state.turn.step === 'postcombatMain' || immediateLifeCost > 0) return 0;
    return null;
  }
  if (!isCombatPumpWindow(state)) return 0;

  const bonuses = pendingStackStatBonuses(state);
  const steps = repeatablePumpSteps(state, view.player, ability, option, bonuses);
  if (steps.length === 0) return -config.target.ownGoalPenalty;

  const before = simulateCombatForCreature(state, pump.targetOid, bonuses);
  if (!before.inCombat) return 0;

  const beforeKills = new Set(before.killedOpponents);
  const isUnblocked =
    typeof before.defender === 'number' &&
    state.combat.blocks.every((block) => block.attacker !== pump.targetOid);
  const defenderLife =
    typeof before.defender === 'number' ? state.players[before.defender].life : Number.POSITIVE_INFINITY;
  if (isUnblocked && before.playerDamage >= defenderLife) return 0;
  const walkerLoyalty =
    typeof before.defender === 'object' && before.defender !== null
      ? counterCount(tryObject(state, before.defender.oid)?.counters ?? NO_COUNTERS, 'loyalty')
      : Number.POSITIVE_INFINITY;

  let best = 0;
  for (let count = 1; count <= steps.length; count += 1) {
    const step = steps[count - 1]!;
    const after = simulateCombatForCreature(
      state,
      pump.targetOid,
      bonuses,
      pump.powerDelta * count,
      pump.toughnessDelta * count,
      pump.keywords,
    );
    let killedValue = 0;
    for (const oppOid of after.killedOpponents) {
      if (beforeKills.has(oppOid)) continue;
      killedValue += boardCreatureValue(config.cast, state, oppOid) + config.target.killBonus;
    }
    const savedValue =
      before.selfDies && !after.selfDies ? boardCreatureValue(config.cast, state, pump.targetOid) : 0;
    const addedPlayerDamage = Math.max(0, after.playerDamage - before.playerDamage);
    const newlyLethalPlayer = before.playerDamage < defenderLife && after.playerDamage >= defenderLife;
    const newlyKilledWalker =
      before.planeswalkerDamage < walkerLoyalty && after.planeswalkerDamage >= walkerLoyalty;
    const playerValue =
      (newlyLethalPlayer ? config.target.lethalBonus : 0) +
      (step.totalLifeCost === 0 || newlyLethalPlayer
        ? addedPlayerDamage * config.target.faceDamageWeight
        : 0);
    const walkerValue = newlyKilledWalker
      ? config.target.killBonus +
        Math.min(walkerLoyalty, after.planeswalkerDamage) * config.target.faceDamageWeight
      : 0;
    const combatGain = killedValue + savedValue + playerValue + walkerValue;
    const cost =
      step.totalManaValue * config.activate.manaValueWeight +
      step.totalLifeCost * LIFE_PAYMENT_WEIGHT +
      sacrificed +
      tapped +
      discardedCard;
    const net = combatGain - cost;
    if (net > best) best = net;
  }
  return best;
}

export function activationValue(
  view: AgentView,
  config: GreedyBotConfig,
  option: ActivateAction,
): number | null {
  const state = view.state;
  const ability = currentActivatedAbilityAt(state, option.oid, option.abilityIndex);
  if (ability === undefined) return null;
  if (state.momir !== undefined && stealsMomirMana(state, view.player, option)) return null;
  const immediateLifeCost = (ability.cost.payLife ?? 0) + (option.lifePaid?.length ?? 0) * 2;
  if (immediateLifeCost > 0 && immediateLifeCost >= state.players[view.player].life) {
    return -config.target.ownGoalPenalty;
  }
  const effects = isAttachingAbility(ability) ? [] : effectsForActivatedAbility(ability, option.mode ?? null);
  // A self-animation is a no-op once the source is already a creature or one
  // of its own copies is still on the stack (Haunted Plate Mail's {0}), and
  // its effect scores positive every time it is read: an unbounded bot stacked
  // copies until the driver hit its decision budget.
  if (
    effects.some((effect) => effect.kind === 'animateSourceUntilEndOfTurn') &&
    (hasCardType(state, option.oid, 'creature') ||
      state.stack.some(
        (entry) =>
          entry.controller === view.player &&
          entry.ability !== null &&
          entry.ability.sourceOid === option.oid &&
          entry.ability.index === option.abilityIndex,
      ))
  ) {
    return null;
  }
  const combatCheck = checkTemporaryCombatActivation(state, view, config, option, effects);
  if (combatCheck === 'defer') return null;
  if (combatCheck === 'decline') return 0;
  const damage = effects.length === 1 ? effects[0] : undefined;
  // Instants wait until combat on our turn on an empty stack. Do not spend a
  // one-shot burn source first and unlock a response that needed that damage.
  // A kill or a game-winning shot is a reason to act now; chip damage is not.
  if (
    state.turn.active === view.player &&
    ['upkeep', 'draw', 'precombatMain', 'beginCombat'].includes(state.turn.step) &&
    state.stack.length === 0 &&
    ability.cost.sacrificeSelf &&
    damage?.kind === 'dealDamage' &&
    isLiteralAmount(damage.amount)
  ) {
    const target = option.targets[0];
    if (
      target?.kind === 'player'
        ? damage.amount < state.players[target.player].life
        : target?.kind === 'permanent' && !isLethalDamage(state, target.oid, damage.amount, false)
    )
      return null;
  }
  const landFetches: SearchLibraryEffect[] = isAttachingAbility(ability)
    ? []
    : effects.filter(
        (effect): effect is SearchLibraryEffect =>
          effect.kind === 'searchLibrary' && isBattlefieldLandSearch(effect),
      );
  if (landFetches.length > 0) {
    // Let our own pending library search on the stack resolve before cracking
    // another fetch land: resolving it updates colors, land count, and whether
    // any matching lands remain in the library.
    if (
      state.stack.some((entry) => entry.controller === view.player && stackEntrySearchesLibrary(state, entry))
    ) {
      return null;
    }
    const sourceCard = tryObject(state, option.oid)?.card;
    const sourceProducesMana =
      ability.cost.sacrificeSelf === true &&
      sourceCard?.kind === 'land' &&
      sourceCard.producesMana.length > 0;
    const spendsManaNow = manaValue(ability.cost.mana) > 0 || sourceProducesMana;
    const allEnterTapped = landFetches.every((effect) => effect.destination === 'battlefieldTapped');
    if (spendsManaNow && allEnterTapped && hasHeldCastableInstant(view, config)) return null;
  }
  const sacrifices = [...option.sacrifices, ...(ability.cost.sacrificeSelf ? [option.oid] : [])];
  let payload = isAttachingAbility(ability)
    ? attachmentValue(state, config, ability, option)
    : scoreEffectTargets(
        state,
        view.player,
        effects,
        option.targets,
        config.cast,
        config.target,
        config.race,
        // The announced X sizes what an X ability does, so price the option at the X it names.
        option.x ?? 0,
        option.oid,
        option.multiTargets,
        option.damageAllocations,
        sacrifices,
      );
  for (const effect of effects) {
    if (effect.kind !== 'activatedCardZoneAction' || effect.mode !== 'putCardFromHandOntoBattlefield') {
      continue;
    }
    const targetMv = option.x ?? 0;
    let bestHandValue = 0;
    for (const oid of playerOf(state, view.player).hand) {
      const card = tryObject(state, oid)?.card;
      if (card === undefined || !isPermanentCard(card)) continue;
      if (effect.mvEqualsX === true && cardManaValue(card) !== targetMv) continue;
      if (effect.cardFilter !== undefined && !cardMatchesPrintedFilter(card, effect.cardFilter)) continue;
      bestHandValue = Math.max(bestHandValue, handToBattlefieldCardValue(config.cast, card));
    }
    payload += bestHandValue;
  }
  for (const effect of landFetches) {
    payload -= genericSearchLibraryScore(state, view.player, effect, config.target.cardDrawValue);
    payload += battlefieldFetchValue(
      state,
      view.player,
      effect,
      config,
      option.oid,
      ability.cost.sacrificeSelf === true,
    );
  }
  // What a sacrifice gives up is the creature as it stands, so one a lockdown
  // Aura has disabled is the cheap payment (`standingPermanentValue`).
  const sacrificed = sacrifices.reduce(
    (sum, oid) => sum + standingPermanentValue(config.cast, config.target.auraCombatDenialShare, state, oid),
    0,
  );
  const tapped =
    (option.taps ?? []).reduce(
      (sum, oid) => sum + config.target.tapValue + boardCreatureValue(config.cast, state, oid),
      0,
    ) * config.activate.tapPaymentValueShare;
  // Discarding this card from hand for a combat trick (e.g. Bloodrush) spends a full card;
  // price it beside mana so bots don't pitch creatures for marginal pump before blockers.
  const discardedCard =
    ability.cost.discardSelf === true && !isCyclingFamilyAbility(ability) ? config.target.cardDrawValue : 0;
  const combatPump = combatPumpActivationValue(
    state,
    view,
    config,
    option,
    ability,
    sacrificed,
    tapped,
    discardedCard,
  );
  if (combatPump !== null) return combatPump;
  const resolvedMana = effectiveActivationManaCost(
    state,
    view.player,
    option.oid,
    ability,
    option.x ?? 0,
    option.targets,
  );
  const settledMana = settlePhyrexian(resolvedMana, option.lifePaid ?? []) ?? resolvedMana;
  return (
    payload -
    manaValue(settledMana) * config.activate.manaValueWeight -
    immediateLifeCost * LIFE_PAYMENT_WEIGHT -
    sacrificed -
    tapped -
    discardedCard
  );
}

/**
 * The activation to make right now, or `null` when nothing on the board is
 * worth its cost.
 *
 * Ties go to enumeration order, which is battlefield order then ability index
 * then target order, so the bot is deterministic at a seed the way every other
 * policy here is.
 */
export function chooseActivation(view: AgentView, config: GreedyBotConfig): ActivateAction | null {
  let best: ActivateAction | null = null;
  let bestValue = 0;
  for (const option of view.decision.options) {
    if (option.type !== 'activateAbility') continue;
    const value = activationValue(view, config, option);
    if (value === null || value <= 0 || value < config.activate.minimumValue) continue;
    if (best === null || value > bestValue) {
      best = option;
      bestValue = value;
    }
  }
  return best;
}

/**
 * Momir Basic activation policy:
 *  - Enforce Momir card economy (`hand.length + lands >= targetLands + 1`) so
 *    the seat reaches `targetLands` without running out of cards to discard.
 *  - Provide a board-pressure emergency valve when the opponent threatens an
 *    unanswered clock (`oppPower >= 3` with 0 creatures, or lethal within
 *    `<= 3` turns).
 *  - Pick the legal populated `X` with the highest expected creature value in
 *    `momir.pool` (avoiding trap MVs and weak high MVs).
 *  - Discard the most expendable land while preserving WUBRG color diversity.
 */
export function chooseMomirActivation(view: AgentView): MomirAction | null {
  const momir = view.state.momir;
  if (momir === undefined) return null;
  const stats = momirPoolStats(momir.pool);
  if (stats.populatedMvs.length === 0) return null;

  const momirOptions: MomirAction[] = [];
  for (const option of view.decision.options) {
    if (option.type === 'activateMomir') momirOptions.push(option);
  }
  if (momirOptions.length === 0) return null;

  const state = view.state;
  const me = view.player;
  const opp = opponentOf(me);
  const hand = state.players[me].hand;
  const lands = landsControlledBy(state, me).length;
  const target = momirTargetLands(momir.pool);

  const economyMet = hand.length + lands >= target + 1;
  const myCreatures = creaturesControlledBy(state, me);
  const oppCreatures = creaturesControlledBy(state, opp);
  let oppPower = 0;
  for (const creature of oppCreatures) {
    oppPower += Math.max(0, powerOf(state, creature.oid));
  }
  const myLife = state.players[me].life;
  const desperate = oppPower > 0 && myLife <= oppPower * 3;
  const underPressure = oppPower >= 3 && myCreatures.length === 0;

  if (!economyMet && !desperate && !underPressure) return null;

  const minX = desperate ? 1 : Math.min(2, stats.maxPoolMv);
  const chosenX = bestMomirX(momir.pool, momirOptions, minX);
  if (chosenX === null) return null;

  const controlledColors = controlledColorCounts(state, me);
  const handColorCounts: Record<Color, number> = { W: 0, U: 0, B: 0, R: 0, G: 0 };
  for (const oid of hand) {
    const card = tryObject(state, oid)?.card;
    if (card === undefined || card.kind !== 'land') continue;
    for (const color of COLORS) {
      if (card.producesMana.includes(color)) handColorCounts[color] += 1;
    }
  }

  let best: MomirAction | null = null;
  let bestDiscard = Number.NEGATIVE_INFINITY;
  for (const option of momirOptions) {
    if (option.x !== chosenX) continue;
    const score = momirDiscardScore(state, me, option.discard, controlledColors, handColorCounts);
    if (best === null || score > bestDiscard) {
      best = option;
      bestDiscard = score;
    }
  }
  return best;
}

function handWubrgCounts(state: GameState, hand: readonly ObjectId[]): Record<Color, number> {
  const counts: Record<Color, number> = { W: 0, U: 0, B: 0, R: 0, G: 0 };
  for (const oid of hand) {
    const card = tryObject(state, oid)?.card;
    if (card === undefined || card.kind !== 'land') continue;
    for (const color of COLORS) {
      if (card.producesMana.includes(color)) counts[color] += 1;
    }
  }
  return counts;
}

/**
 * True when Jhoira should run before Momir this main phase: either we can
 * afford both Jhoira ({3}) and a meaningful Momir roll afterwards (so any
 * sweeper/draw spell resolves before we deploy a new creature), or we are
 * substantially behind on board and rolling 3 random spells has higher leverage.
 */
export function shouldPrioritizeJhoiraBeforeMomir(view: AgentView): boolean {
  const momir = view.state.momir;
  if (momir?.jhoiraPool === undefined) return false;
  if (momir.jhoiraLastActivationTurn === view.state.turn.number) return false;
  if (!view.decision.options.some((option) => option.type === 'activateJhoira')) return false;

  const state = view.state;
  const me = view.player;
  const opp = opponentOf(me);
  const hand = state.players[me].hand;
  const mana = availableMana(state, me);
  if (mana < 3 || hand.length === 0) return false;

  const myCreatures = creaturesControlledBy(state, me);
  const oppCreatures = creaturesControlledBy(state, opp);
  let myPower = 0;
  for (const creature of myCreatures) myPower += Math.max(0, powerOf(state, creature.oid));
  let oppPower = 0;
  for (const creature of oppCreatures) oppPower += Math.max(0, powerOf(state, creature.oid));

  // Can afford Jhoira ({3}) and still Momir for >= 3 afterwards: spin Jhoira first
  // so board wipes or draw spells land before committing a new creature.
  if (mana >= 6 && hand.length >= 2) return true;
  // Behind on board against multiple threats: rolling 3 sorceries/instants first can answer the board.
  if (
    oppCreatures.length >= 2 &&
    oppPower >= myPower + 4 &&
    (hand.length >= 2 || state.players[me].life <= oppPower * 3)
  ) {
    return true;
  }
  return false;
}

/**
 * Jhoira of the Ghitu Avatar activation policy for MoJho / MoJhoSto:
 *  - Activates when mana (`>= 3`), hand economy, and board favor rolling 3 spells.
 *  - Chooses between `'sorcery'` (sweepers, card advantage, big swings when behind
 *    or tied on creatures) and `'instant'` (spot removal / tricks when ahead on
 *    board or facing a single big threat).
 *  - Discards the most expendable land using WUBRG color-diversity scoring.
 */
export function chooseJhoiraActivation(view: AgentView): JhoiraAction | null {
  const momir = view.state.momir;
  if (momir?.jhoiraPool === undefined) return null;

  const jhoiraOptions: JhoiraAction[] = [];
  for (const option of view.decision.options) {
    if (option.type === 'activateJhoira') jhoiraOptions.push(option);
  }
  if (jhoiraOptions.length === 0) return null;

  const state = view.state;
  const me = view.player;
  const opp = opponentOf(me);
  const hand = state.players[me].hand;
  const lands = landsControlledBy(state, me).length;
  const mana = availableMana(state, me);
  if (mana < 3 || hand.length === 0) return null;

  const target = momirTargetLands(momir.pool);
  const momirUsedThisTurn = momir.lastActivationTurn === state.turn.number;
  const myCreatures = creaturesControlledBy(state, me);
  const oppCreatures = creaturesControlledBy(state, opp);
  let myPower = 0;
  for (const creature of myCreatures) myPower += Math.max(0, powerOf(state, creature.oid));
  let oppPower = 0;
  for (const creature of oppCreatures) oppPower += Math.max(0, powerOf(state, creature.oid));
  const myLife = state.players[me].life;

  const desperate = oppPower > 0 && myLife <= oppPower * 3;
  const behindOnBoard = oppCreatures.length >= 2 && oppPower >= myPower + 4;
  const economyMet = hand.length + lands >= target + 1;
  const surplusManaAndCards = mana >= 6 && hand.length >= 2;
  const postMomirValue = momirUsedThisTurn && (hand.length >= 2 || lands >= target || desperate);
  const lateGame = lands >= Math.max(5, target - 1) && hand.length >= 1;

  if (!economyMet && !desperate && !behindOnBoard && !surplusManaAndCards && !postMomirValue && !lateGame) {
    return null;
  }

  const hasInstant = jhoiraOptions.some((option) => option.kind === 'instant');
  const hasSorcery = jhoiraOptions.some((option) => option.kind === 'sorcery');
  let chosenKind: 'instant' | 'sorcery';
  if (hasInstant && !hasSorcery) {
    chosenKind = 'instant';
  } else if (hasSorcery && !hasInstant) {
    chosenKind = 'sorcery';
  } else if (oppCreatures.length >= 3 && oppPower > myPower) {
    chosenKind = 'sorcery';
  } else if (oppCreatures.length === 1 && oppPower >= 4) {
    chosenKind = 'instant';
  } else if (myCreatures.length > oppCreatures.length) {
    chosenKind = 'instant';
  } else {
    chosenKind = 'sorcery';
  }

  const controlledColors = controlledColorCounts(state, me);
  const handColorCounts = handWubrgCounts(state, hand);
  let best: JhoiraAction | null = null;
  let bestDiscard = Number.NEGATIVE_INFINITY;
  for (const option of jhoiraOptions) {
    if (option.kind !== chosenKind) continue;
    const score = momirDiscardScore(state, me, option.discard, controlledColors, handColorCounts);
    if (best === null || score > bestDiscard) {
      best = option;
      bestDiscard = score;
    }
  }
  return best;
}
