/**
 * Combat-pump projection helpers shared by kernel and sim agents.
 *
 * Repeatable pump abilities (such as `{R/P}: +1/+0 until end of turn`) have
 * step-function payoffs in combat: one activation may leave a 1/1 short of
 * killing a 4/3 blocker, while two activations cross the lethal toughness
 * threshold. This module projects stack-pending pumps and multi-activation
 * combat outcomes through the rules layer without mutating `GameState`.
 */
import type {
  ActivatedAbility,
  Color,
  Effect,
  GrantableKeyword,
  GrantableKeywordAbilityKind,
  ManaCost,
} from '@mtg/dsl';
import {
  addManaCost,
  effectsForActivatedAbility,
  isAttachingAbility,
  isGrantableKeywordAbilityKind,
  isLiteralAmount,
  manaValue,
  phyrexianPips,
  settlePhyrexian,
  spellEffectsFor,
} from '@mtg/dsl';
import type { Action } from './actions';
import { abilityAt } from './abilities';
import { effectiveActivationManaCost } from './cost';
import { objectsInEffectScope } from './effects';
import { creaturesAssignCombatDamageByToughness } from './game-rules';
import type { ObjectId, PlayerId } from './ids';
import { controllerOf, hasKeyword, hasKeywordAbility, powerOf, toughnessOf } from './layers';
import { canPay } from './mana';
import { lookupObject } from './object-table';
import { spellCardByOid } from './stack-spell';
import type { CombatDefender, GameState, StackEntry } from './state';
import { playerOf } from './trace';
import { isOnBattlefield } from './zones';

export interface StatBonus {
  readonly power: number;
  readonly toughness: number;
}

export interface BeneficialPumpInfo {
  readonly targetOid: ObjectId;
  readonly powerDelta: number;
  readonly toughnessDelta: number;
  readonly keywords: readonly GrantableKeyword[];
  readonly sorceryOnly: boolean;
}

export interface CombatProjection {
  readonly inCombat: boolean;
  readonly selfDies: boolean;
  readonly killedOpponents: readonly ObjectId[];
  readonly playerDamage: number;
  readonly planeswalkerDamage: number;
  readonly defender: CombatDefender | null;
}

export interface PumpStep {
  readonly stepManaValue: number;
  readonly stepLifeCost: number;
  readonly totalManaValue: number;
  readonly totalLifeCost: number;
}

const DEFAULT_MAX_PUMP_LOOKAHEAD = 12;

/** True when `state` is at a combat priority window before combat damage has been dealt. */
export function isCombatPumpWindow(state: GameState): boolean {
  return (
    state.turn.step === 'declareBlockers' ||
    (state.turn.step === 'firstStrikeDamage' && !state.combat.regularDamageDone)
  );
}

/**
 * Extracts single-creature beneficial `pumpUntilEndOfTurn` details from an
 * `activateAbility` action, or `null` for any other activation.
 */
export function beneficialPumpDetails(
  state: GameState,
  action: Extract<Action, { type: 'activateAbility' }>,
  ability: ActivatedAbility,
): BeneficialPumpInfo | null {
  if (isAttachingAbility(ability)) return null;
  if (ability.activateOnlyDuringYourUpkeep === true || ability.activateOnlyDuringEndOfCombat === true) {
    return null;
  }
  const effects = effectsForActivatedAbility(ability, action.mode ?? null);
  if (effects.length !== 1) return null;
  const effect = effects[0];
  if (effect === undefined || effect.kind !== 'pumpUntilEndOfTurn' || effect.scope !== undefined) {
    return null;
  }
  const powerDelta = isLiteralAmount(effect.power)
    ? effect.power
    : effect.power.kind === 'chosenX'
      ? (action.x ?? 0)
      : null;
  const toughnessDelta = isLiteralAmount(effect.toughness)
    ? effect.toughness
    : effect.toughness.kind === 'chosenX'
      ? (action.x ?? 0)
      : null;
  if (powerDelta === null || toughnessDelta === null) return null;
  if (powerDelta < 0 || toughnessDelta < 0 || (powerDelta === 0 && toughnessDelta === 0)) {
    return null;
  }
  const slotTarget = action.targets[0];
  const targetOid =
    slotTarget?.kind === 'permanent'
      ? slotTarget.oid
      : effect.target.kind === 'selfCreature'
        ? action.oid
        : undefined;
  if (targetOid === undefined || !isOnBattlefield(state, targetOid)) return null;
  if (controllerOf(state, targetOid) !== action.player) return null;
  const keywords: GrantableKeyword[] = [
    ...(effect.keyword === undefined ? [] : [effect.keyword]),
    ...(effect.additionalKeywords ?? []),
  ];
  return {
    targetOid,
    powerDelta,
    toughnessDelta,
    keywords,
    sorceryOnly: ability.activateOnlyAsSorcery === true,
  };
}

function stackEntryEffects(state: GameState, entry: StackEntry): readonly Effect[] {
  if (entry.ability === null) {
    const card = entry.sourceCard ?? spellCardByOid(state, entry.oid);
    if (card === null) return [];
    if (card.kind === 'land' || entry.castingCost === 'overload') return [];
    return spellEffectsFor(card, entry.mode, 'ordinary');
  }
  const ability =
    entry.sourceCard?.abilities[entry.ability.index] ??
    abilityAt(state, entry.ability.sourceOid, entry.ability.index);
  if (ability === undefined) return [];
  if (ability.kind === 'activated') return effectsForActivatedAbility(ability, entry.mode);
  if (ability.kind === 'triggered') return ability.effects;
  return [];
}

/**
 * Sums pending `pumpUntilEndOfTurn` stat changes currently sitting on
 * `state.stack` for each battlefield permanent.
 */
export function pendingStackStatBonuses(state: GameState): ReadonlyMap<ObjectId, StatBonus> {
  const bonuses = new Map<ObjectId, { power: number; toughness: number }>();
  const addBonus = (oid: ObjectId, power: number, toughness: number): void => {
    const current = bonuses.get(oid);
    if (current === undefined) bonuses.set(oid, { power, toughness });
    else {
      current.power += power;
      current.toughness += toughness;
    }
  };

  for (const entry of state.stack) {
    const effects = stackEntryEffects(state, entry);
    for (const [index, effect] of effects.entries()) {
      if (effect.kind !== 'pumpUntilEndOfTurn') continue;
      const power = isLiteralAmount(effect.power)
        ? effect.power
        : effect.power.kind === 'chosenX'
          ? (entry.x ?? 0)
          : null;
      const toughness = isLiteralAmount(effect.toughness)
        ? effect.toughness
        : effect.toughness.kind === 'chosenX'
          ? (entry.x ?? 0)
          : null;
      if (power === null || toughness === null) continue;
      const slotTarget = entry.targets[index] ?? null;
      if (effect.scope === undefined) {
        const targetOid =
          slotTarget?.kind === 'permanent'
            ? slotTarget.oid
            : effect.target.kind === 'selfCreature' || effect.target.kind === 'selfPermanent'
              ? entry.ability?.sourceOid
              : undefined;
        if (targetOid === undefined || !isOnBattlefield(state, targetOid)) continue;
        if (slotTarget?.kind === 'permanent') {
          const incarnation = entry.targetIncarnations?.[index];
          const liveIncarnation = lookupObject(state.objects, targetOid)?.incarnation ?? 0;
          if (incarnation !== undefined && incarnation !== null && incarnation !== liveIncarnation) {
            continue;
          }
        }
        addBonus(targetOid, power, toughness);
        continue;
      }
      const scopePlayer = slotTarget?.kind === 'player' ? slotTarget.player : entry.controller;
      const group = objectsInEffectScope(state, effect.scope, scopePlayer, effect.scopeFilter);
      for (const oid of group) {
        if (effect.excludeReferent === true && slotTarget?.kind === 'permanent' && oid === slotTarget.oid) {
          continue;
        }
        if (effect.excludeSource === true && entry.ability?.sourceOid === oid) {
          continue;
        }
        addBonus(oid, power, toughness);
      }
    }
  }
  return bonuses;
}

interface CombatantStats {
  readonly oid: ObjectId;
  readonly power: number;
  readonly toughness: number;
  readonly strikePower: number;
  readonly damage: number;
  readonly firstStrike: boolean;
  readonly regularStrike: boolean;
  readonly deathtouch: boolean;
  readonly trample: boolean;
  readonly indestructible: boolean;
}

function combatantStatsOf(
  state: GameState,
  oid: ObjectId,
  targetOid: ObjectId,
  pendingBonuses: ReadonlyMap<ObjectId, StatBonus>,
  extraPower: number,
  extraToughness: number,
  extraKeywords: readonly GrantableKeyword[],
  byToughness: boolean,
): CombatantStats {
  const object = lookupObject(state.objects, oid);
  const bonus = pendingBonuses.get(oid);
  const isSelf = oid === targetOid;
  const power = Math.max(0, powerOf(state, oid) + (bonus?.power ?? 0) + (isSelf ? extraPower : 0));
  const toughness = toughnessOf(state, oid) + (bonus?.toughness ?? 0) + (isSelf ? extraToughness : 0);
  const hasKw = (kw: GrantableKeyword): boolean => {
    if (isSelf && extraKeywords.includes(kw)) return true;
    return isGrantableKeywordAbilityKind(kw)
      ? hasKeywordAbility(state, oid, kw as GrantableKeywordAbilityKind)
      : hasKeyword(state, oid, kw);
  };
  const doubleStrike = hasKw('doubleStrike');
  const firstOnly = hasKw('firstStrike');
  return {
    oid,
    power,
    toughness,
    strikePower: byToughness ? Math.max(0, toughness) : power,
    damage: object?.damage ?? 0,
    firstStrike: (firstOnly || doubleStrike) && !state.combat.firstStrikeDamageDone,
    regularStrike: (!firstOnly || doubleStrike) && !state.combat.regularDamageDone,
    deathtouch: hasKw('deathtouch'),
    trample: hasKw('trample'),
    indestructible: hasKw('indestructible'),
  };
}

function resolveCombatSide(
  self: CombatantStats,
  opponents: readonly CombatantStats[],
  selfIsAttacker: boolean,
  defender: CombatDefender | null,
): CombatProjection {
  let damageOnSelf = self.damage;
  let deathtouchOnSelf = false;
  let selfDies = !self.indestructible && (self.toughness <= 0 || self.damage >= self.toughness);
  const damageOnOpp = new Map<ObjectId, number>(opponents.map((opp) => [opp.oid, opp.damage]));
  const deathtouchOnOpp = new Map<ObjectId, boolean>();
  const oppDies = new Map<ObjectId, boolean>(
    opponents.map((opp) => [
      opp.oid,
      !opp.indestructible && (opp.toughness <= 0 || opp.damage >= opp.toughness),
    ]),
  );
  let spillDamage = 0;

  const assignSelfDamage = (pool: number): void => {
    if (pool <= 0) return;
    let remaining = pool;
    for (let index = 0; index < opponents.length; index += 1) {
      const opp = opponents[index]!;
      if (oppDies.get(opp.oid) === true || remaining <= 0) continue;
      const marked = damageOnOpp.get(opp.oid) ?? 0;
      const needed = self.deathtouch
        ? marked > 0 || deathtouchOnOpp.get(opp.oid) === true
          ? 0
          : 1
        : Math.max(0, opp.toughness - marked);
      const isLast = index === opponents.length - 1;
      const assigned =
        selfIsAttacker && self.trample
          ? Math.min(remaining, needed)
          : isLast
            ? remaining
            : Math.min(remaining, needed);
      if (assigned > 0) {
        damageOnOpp.set(opp.oid, marked + assigned);
        if (self.deathtouch) deathtouchOnOpp.set(opp.oid, true);
        remaining -= assigned;
      }
    }
    if (remaining > 0 && selfIsAttacker && self.trample) {
      spillDamage += remaining;
    }
  };

  const checkDeaths = (): void => {
    if (!selfDies && !self.indestructible) {
      if (deathtouchOnSelf || damageOnSelf >= self.toughness) selfDies = true;
    }
    for (const opp of opponents) {
      if (oppDies.get(opp.oid) === true || opp.indestructible) continue;
      const marked = damageOnOpp.get(opp.oid) ?? 0;
      if (deathtouchOnOpp.get(opp.oid) === true || marked >= opp.toughness) {
        oppDies.set(opp.oid, true);
      }
    }
  };

  if (self.firstStrike || opponents.some((opp) => opp.firstStrike)) {
    if (self.firstStrike && !selfDies) assignSelfDamage(self.strikePower);
    for (const opp of opponents) {
      if (oppDies.get(opp.oid) === true || !opp.firstStrike || opp.strikePower <= 0) continue;
      damageOnSelf += opp.strikePower;
      if (opp.deathtouch) deathtouchOnSelf = true;
    }
    checkDeaths();
  }

  if (self.regularStrike && !selfDies) assignSelfDamage(self.strikePower);
  for (const opp of opponents) {
    if (oppDies.get(opp.oid) === true || !opp.regularStrike || opp.strikePower <= 0) continue;
    damageOnSelf += opp.strikePower;
    if (opp.deathtouch) deathtouchOnSelf = true;
  }
  checkDeaths();

  return {
    inCombat: true,
    selfDies,
    killedOpponents: opponents.filter((opp) => oppDies.get(opp.oid) === true).map((opp) => opp.oid),
    playerDamage: typeof defender === 'number' ? spillDamage : 0,
    planeswalkerDamage: typeof defender === 'object' && defender !== null ? spillDamage : 0,
    defender,
  };
}

/**
 * Simulates the combat damage outcome for `oid` given pending stack pumps and
 * hypothetical `extraPower`/`extraToughness`/`extraKeywords`.
 */
export function simulateCombatForCreature(
  state: GameState,
  oid: ObjectId,
  pendingBonuses: ReadonlyMap<ObjectId, StatBonus>,
  extraPower = 0,
  extraToughness = 0,
  extraKeywords: readonly GrantableKeyword[] = [],
): CombatProjection {
  const byToughness = creaturesAssignCombatDamageByToughness(state);
  const attackEntry = state.combat.attacks.find((attack) => attack.oid === oid);
  if (attackEntry !== undefined) {
    const self = combatantStatsOf(
      state,
      oid,
      oid,
      pendingBonuses,
      extraPower,
      extraToughness,
      extraKeywords,
      byToughness,
    );
    const blockEntry = state.combat.blocks.find((block) => block.attacker === oid);
    const liveBlockers = (blockEntry?.blockers ?? []).filter((blocker) => isOnBattlefield(state, blocker));
    if (liveBlockers.length === 0) {
      const strikes = (self.firstStrike ? 1 : 0) + (self.regularStrike ? 1 : 0);
      const connects = blockEntry === undefined || self.trample;
      const damage = connects ? self.strikePower * strikes : 0;
      return {
        inCombat: true,
        selfDies: !self.indestructible && (self.toughness <= 0 || self.damage >= self.toughness),
        killedOpponents: [],
        playerDamage: typeof attackEntry.defender === 'number' ? damage : 0,
        planeswalkerDamage: typeof attackEntry.defender === 'object' ? damage : 0,
        defender: attackEntry.defender,
      };
    }
    const opponents = liveBlockers.map((blocker) =>
      combatantStatsOf(state, blocker, oid, pendingBonuses, 0, 0, [], byToughness),
    );
    return resolveCombatSide(self, opponents, true, attackEntry.defender);
  }

  const blockingEntries = state.combat.blocks.filter((block) => block.blockers.includes(oid));
  if (blockingEntries.length === 0) {
    return {
      inCombat: false,
      selfDies: false,
      killedOpponents: [],
      playerDamage: 0,
      planeswalkerDamage: 0,
      defender: null,
    };
  }
  const liveAttackers = blockingEntries
    .map((block) => block.attacker)
    .filter((attacker) => isOnBattlefield(state, attacker));
  if (liveAttackers.length === 0) {
    return {
      inCombat: false,
      selfDies: false,
      killedOpponents: [],
      playerDamage: 0,
      planeswalkerDamage: 0,
      defender: null,
    };
  }
  const self = combatantStatsOf(
    state,
    oid,
    oid,
    pendingBonuses,
    extraPower,
    extraToughness,
    extraKeywords,
    byToughness,
  );
  const opponents = liveAttackers.map((attacker) =>
    combatantStatsOf(state, attacker, oid, pendingBonuses, 0, 0, [], byToughness),
  );
  return resolveCombatSide(self, opponents, false, null);
}

/**
 * Projected unblocked/trample combat damage heading to `player` in the
 * current combat step, including pending stack pumps.
 */
export function combatIncomingPlayerDamage(
  state: GameState,
  player: PlayerId,
  pendingBonuses: ReadonlyMap<ObjectId, StatBonus>,
): number {
  let total = 0;
  for (const attack of state.combat.attacks) {
    if (attack.defender !== player) continue;
    const projection = simulateCombatForCreature(state, attack.oid, pendingBonuses);
    total += projection.playerDamage;
  }
  return total;
}

function phyrexianLifeSubsets(pips: readonly Color[]): readonly (readonly Color[])[] {
  let subsets: Color[][] = [[]];
  for (const color of pips) {
    subsets = [...subsets, ...subsets.map((subset) => [...subset, color])];
  }
  return subsets.sort((left, right) => left.length - right.length);
}

function nextRepeatableUnitPayment(
  state: GameState,
  player: PlayerId,
  resolvedMana: ManaCost,
  basePayLife: number,
  cumulativeMana: ManaCost,
  cumulativeLife: number,
  maxLifeBudget: number,
  excludedSources: readonly ObjectId[],
): { readonly unitMana: ManaCost; readonly unitLife: number } | null {
  const pips = phyrexianPips(resolvedMana);
  if (pips.length === 0) {
    if (cumulativeLife + basePayLife > maxLifeBudget) return null;
    const candidate = addManaCost(cumulativeMana, resolvedMana);
    return canPay(state, player, candidate, excludedSources)
      ? { unitMana: resolvedMana, unitLife: basePayLife }
      : null;
  }
  for (const lifePaid of phyrexianLifeSubsets(pips)) {
    const stepLife = basePayLife + lifePaid.length * 2;
    if (cumulativeLife + stepLife > maxLifeBudget) break;
    const settled = settlePhyrexian(resolvedMana, lifePaid);
    if (settled === null) continue;
    const candidate = addManaCost(cumulativeMana, settled);
    if (canPay(state, player, candidate, excludedSources)) {
      return { unitMana: settled, unitLife: stepLife };
    }
  }
  return null;
}

/**
 * Computes the affordable activation sequence `1..maxSteps` for `option`,
 * respecting mana colors, Phyrexian life/mana choices, and self-lethal guards.
 */
export function repeatablePumpSteps(
  state: GameState,
  player: PlayerId,
  ability: ActivatedAbility,
  option: Extract<Action, { type: 'activateAbility' }>,
  pendingBonuses: ReadonlyMap<ObjectId, StatBonus>,
  maxSteps: number = DEFAULT_MAX_PUMP_LOOKAHEAD,
): readonly PumpStep[] {
  const myLife = playerOf(state, player).life;
  const defendingInCombat = isCombatPumpWindow(state) && state.turn.active !== player;
  const incoming = defendingInCombat ? combatIncomingPlayerDamage(state, player, pendingBonuses) : 0;
  const safeFloor = incoming > 0 && myLife > incoming ? incoming + 1 : 1;
  const maxLifeBudget = Math.max(0, myLife - safeFloor);

  const resolvedMana = effectiveActivationManaCost(
    state,
    player,
    option.oid,
    ability,
    option.x ?? 0,
    option.targets,
  );
  const step1Mana = settlePhyrexian(resolvedMana, option.lifePaid ?? []) ?? resolvedMana;
  const step1Life = (ability.cost.payLife ?? 0) + (option.lifePaid?.length ?? 0) * 2;
  if (step1Life > maxLifeBudget) return [];

  const step1ManaVal = manaValue(step1Mana);
  const steps: PumpStep[] = [
    {
      stepManaValue: step1ManaVal,
      stepLifeCost: step1Life,
      totalManaValue: step1ManaVal,
      totalLifeCost: step1Life,
    },
  ];

  const isSingleUse =
    ability.cost.tapSelf === true ||
    ability.cost.sacrificeSelf === true ||
    ability.activateOnlyOnceEachTurn === true ||
    ability.boast === true ||
    ability.activateMaxTimesPerTurn === 1 ||
    ability.cost.discardSelf === true ||
    ability.cost.sacrificeMatching !== undefined ||
    ability.cost.sacrificeXMatching !== undefined ||
    ability.cost.tapMatching !== undefined ||
    ability.cost.tapXMatching !== undefined ||
    ability.cost.discard !== undefined ||
    ability.cost.discardMatching !== undefined ||
    ability.cost.exileFromGraveyard !== undefined;
  if (isSingleUse) return steps;
  const maxTurnCap =
    ability.activateMaxTimesPerTurn !== undefined
      ? Math.min(maxSteps, ability.activateMaxTimesPerTurn)
      : maxSteps;

  const excludedSources = [...(ability.cost.tapSelf ? [option.oid] : []), ...(option.taps ?? [])];
  const basePayLife = ability.cost.payLife ?? 0;
  let cumulativeMana = step1Mana;
  let cumulativeLife = step1Life;
  let totalManaValue = step1ManaVal;

  for (let count = 2; count <= maxTurnCap; count += 1) {
    const next = nextRepeatableUnitPayment(
      state,
      player,
      resolvedMana,
      basePayLife,
      cumulativeMana,
      cumulativeLife,
      maxLifeBudget,
      excludedSources,
    );
    if (next === null) break;
    cumulativeMana = addManaCost(cumulativeMana, next.unitMana);
    cumulativeLife += next.unitLife;
    const unitMv = manaValue(next.unitMana);
    totalManaValue += unitMv;
    steps.push({
      stepManaValue: unitMv,
      stepLifeCost: next.unitLife,
      totalManaValue,
      totalLifeCost: cumulativeLife,
    });
  }
  return steps;
}
