/**
 * Attack policy: profitable attacks, lethal recognition, and race awareness.
 *
 * Four named heuristics, applied in order:
 *
 *  - `lethalSwing` — if the defender cannot block enough of the swing to
 *    survive it, attack with everything and ignore every other consideration.
 *    This is checked *through* blockers, not only against an empty board: a
 *    defender with one creature and three life dies to three attackers, and the
 *    previous version of this policy did not know that.
 *  - `attackValue` — evaluate each attacker against the defender's best block,
 *    but only against blocks the defender would actually make. An attack whose
 *    every block is a loss for the defender is worth its damage, not its
 *    worst-case exchange; scoring it as the exchange is how a policy talks
 *    itself out of a winning attack.
 *  - the race tolerance — while ahead on the clock (`assessRace`), accept
 *    `racingTradeLoss` more exchange loss than `acceptableTradeLoss` allows,
 *    because a won race is closed with damage rather than with value.
 *  - `holdBackBlockers` — keep bodies home only while we are *behind* on the
 *    clock, and only as many as survival actually needs, measured with
 *    `damageThroughBestBlocks` rather than counted one-per-attacker.
 *
 * And one refusal that sits before all four, because it is not a matter of
 * degree: `attackAccomplishesNothing` holds a creature whose attack has no
 * upside at all to weigh.
 *
 * The declaration is constructed rather than picked from `decision.options`:
 * the option list is a capped subset enumeration, and `validateAction` accepts
 * any legal declaration an agent builds itself. Legal includes CR 508.1d, which
 * none of the four heuristics knows about: a creature that attacks each combat
 * if able is not the policy's to hold back, however badly the attack scores, so
 * `withForcedAttackers` puts it back after they have all had their say.
 */
import type { AttackDeclaration, CombatDefender, GameState, ObjectId, PlayerId } from '@mtg/kernel';
import { canonicalJson } from '@mtg/dsl';
import {
  attackDeclarationTriggers,
  attackRequirement,
  attackCohortRestriction,
  canBlock,
  characteristicsOf,
  counterCount,
  hasKeyword,
  hasKeywordAbility,
  NO_COUNTERS,
  opponentOf,
  powerOf,
  requiredAttackers,
  lookupObject,
  validateAction,
} from '@mtg/kernel';
import type { GreedyBotConfig } from '../config';
import { boardCreatureValue, isLethalDamage, resolveExchange, untappedCreatures } from '../evaluate';
import { blockValue, doubleBlockValue } from './block';
import {
  damageThrough,
  damageThroughBestBlocks,
  legalBlockersFor,
  resolveDoubleBlock,
  topLegalBlockers,
} from './combat';
import type { RaceAssessment } from './race';
import { assessRace } from './race';

export interface AttackContext {
  readonly state: GameState;
  readonly me: PlayerId;
  readonly defender: PlayerId;
  readonly eligible: readonly ObjectId[];
  readonly blockers: readonly ObjectId[];
}

export function attackContext(state: GameState, me: PlayerId, eligible: readonly ObjectId[]): AttackContext {
  const defender = opponentOf(me);
  return {
    state,
    me,
    defender,
    eligible,
    blockers: untappedCreatures(state, defender).map((object) => object.oid),
  };
}

/**
 * Value of attacking with one creature, assuming the defender picks the block
 * that is worst for us *among the blocks they would take*.
 *
 * The filter is the substance. `blockValue` is the defender's own scoring
 * function, so asking it whether a block clears their threshold answers "would
 * they actually do this?" with the same arithmetic they will use when they are
 * asked for real. Blocks they would decline are not evidence against the
 * attack, and treating them as evidence is what freezes two similar boards.
 */
export function attackValue(context: AttackContext, attacker: ObjectId, config: GreedyBotConfig): number {
  const { state } = context;
  const power = Math.max(0, powerOf(state, attacker));
  const free = power * config.attack.unblockedDamageValue;
  const candidates = legalBlockersFor(state, attacker, context.blockers);
  if (candidates.length === 0) return free;

  const menace = hasKeyword(state, attacker, 'menace');
  if (menace && candidates.length < 2) return free;
  // A menace attacker costs the defender two bodies, so their bar is higher.
  const bar = config.block.minimumBlockValue + (menace ? config.block.menaceBlockPremium : 0);

  let worst = free;
  if (!menace) {
    for (const blocker of candidates) {
      if (blockValue(state, attacker, blocker, config.cast, config.block) < bar) continue;
      const exchange = resolveExchange(state, attacker, blocker);
      const gain = exchange.blockerDies ? boardCreatureValue(config.cast, state, blocker) : 0;
      const loss = exchange.attackerDies ? boardCreatureValue(config.cast, state, attacker) : 0;
      const spill = damageThrough(state, attacker, [blocker]) * config.attack.unblockedDamageValue;
      const value = gain - loss + spill;
      if (value < worst) worst = value;
    }
  }

  if (candidates.length >= 2) {
    const pool = topLegalBlockers(state, attacker, candidates);
    for (let i = 0; i < pool.length; i += 1) {
      const b1 = pool[i]!;
      for (let j = i + 1; j < pool.length; j += 1) {
        const b2 = pool[j]!;
        if (doubleBlockValue(state, attacker, b1, b2, config.cast, config.block) < bar) continue;
        const res = resolveDoubleBlock(state, attacker, b1, b2, config.cast);
        if (!menace && !res.attackerDies) continue;
        const attackerGain =
          (res.blockerADies ? boardCreatureValue(config.cast, state, b1) : 0) +
          (res.blockerBDies ? boardCreatureValue(config.cast, state, b2) : 0);
        const attackerLoss = res.attackerDies ? boardCreatureValue(config.cast, state, attacker) : 0;
        const spill = damageThrough(state, attacker, [b1, b2]) * config.attack.unblockedDamageValue;
        const value = attackerGain - attackerLoss + spill;
        if (value < worst) worst = value;
      }
    }
  }
  return worst;
}

/**
 * True when this creature's attack cannot produce anything, at any price the
 * defender pays.
 *
 * Reported from a played game: the bot attacked with a 0/4 Kraken Hatchling.
 * `attackValue` scores an attack as damage dealt plus the exchange the defender
 * would accept, and a creature with no power is zero on both halves — it deals
 * nothing through, and no block of it is worth the defender's bar, so the worst
 * case stays at zero. Zero then clears `acceptableTradeLoss`, because that
 * tolerance exists to admit a slightly losing *trade* and cannot tell one from
 * an attack that was never going to do anything. The cost the scoring never
 * saw is the one paid whatever the defender does: the creature taps, and a wall
 * that taps is a wall that does not block.
 *
 * The carve-out is the reason this is a predicate and not a clamp. An attack
 * with no damage in it can still be the whole point of the card — "whenever
 * this attacks" is printed on bodies that are not there to connect — so the
 * question is put to the kernel's own trigger matcher
 * (`attackDeclarationTriggers`) rather than to a list of attack-shaped
 * condition names copied into this package. Anything of ours that would fire is
 * an upside this evaluator cannot price but must not ignore, so the attack goes
 * back to `attackValue` to be scored on its merits.
 *
 * Not a general "is this attack pointless" test: a 1/1 walking into a 5/5 has
 * an upside, it is just a small one, and weighing small upsides against their
 * risks is exactly what the four heuristics below do. This one fires only where
 * there is no upside to weigh. It does not exempt a lethal swing either, and
 * does not need to: `chooseAttackers` declares that one before any creature is
 * filtered, so a body with no power still walks in beside the swing that wins.
 */
const BLOCKED_COMBAT_TRIGGER_CONDITIONS = new Set([
  'selfDealsCombatDamageToCreature',
  'selfBlocksOrIsBlockedByCreature',
  'selfBlocksOrIsBlockedByGreaterPower',
]);

function hasControlledAttackTrigger(context: AttackContext, attacker: ObjectId): boolean {
  const triggers = attackDeclarationTriggers(context.state, context.me, [
    { oid: attacker, defender: context.defender },
  ]);
  return triggers.some((trigger) => trigger.controller === context.me);
}

function hasBlockedCombatTrigger(state: GameState, attacker: ObjectId): boolean {
  const power = Math.max(0, powerOf(state, attacker));
  for (const ability of characteristicsOf(state, attacker).abilities) {
    if (ability.kind !== 'triggered' || !BLOCKED_COMBAT_TRIGGER_CONDITIONS.has(ability.condition)) continue;
    if (ability.condition === 'selfDealsCombatDamageToCreature' && power <= 0) continue;
    return true;
  }
  return false;
}

/**
 * True when attacking still produces upside (or costs nothing defensively) even
 * if an opposing blocker bounces the creature for zero damage and no deaths.
 */
function hasBounceUpside(context: AttackContext, attacker: ObjectId): boolean {
  const { state } = context;
  if (hasKeyword(state, attacker, 'vigilance')) return true;
  const power = Math.max(0, powerOf(state, attacker));
  if (
    power > 0 &&
    (hasKeyword(state, attacker, 'lifelink') || hasKeywordAbility(state, attacker, 'infect'))
  ) {
    return true;
  }
  if (hasControlledAttackTrigger(context, attacker)) return true;
  return hasBlockedCombatTrigger(state, attacker);
}

/**
 * True when `blocker` would voluntarily block `attacker` and bounce it cleanly:
 * neither creature dies and no combat damage spills over to the defender.
 */
function isFreeBounceBlock(
  state: GameState,
  attacker: ObjectId,
  blocker: ObjectId,
  config: GreedyBotConfig,
): boolean {
  if (blockValue(state, attacker, blocker, config.cast, config.block) < config.block.minimumBlockValue) {
    return false;
  }
  const exchange = resolveExchange(state, attacker, blocker);
  if (exchange.attackerDies || exchange.blockerDies) return false;
  const power = Math.max(0, powerOf(state, attacker));
  if (
    hasKeywordAbility(state, attacker, 'doubleStrike') &&
    isLethalDamage(state, blocker, power * 2, hasKeyword(state, attacker, 'deathtouch'))
  ) {
    return false;
  }
  return damageThrough(state, attacker, [blocker]) === 0;
}

/**
 * Blockers the defender still has spare after accounting for voluntary blocks
 * (and forced lethal-preventing chumps) against `firm` attackers.
 */
function spareBlockersAfterFirm(
  context: AttackContext,
  firm: readonly ObjectId[],
  blockers: readonly ObjectId[],
  config: GreedyBotConfig,
): readonly ObjectId[] {
  const { state } = context;
  const spare = [...blockers];
  const ordered = [...firm].sort((a, b) => powerOf(state, b) - powerOf(state, a));
  let firmDamage = 0;
  const unblockedFirm: ObjectId[] = [];
  for (const attacker of ordered) {
    const candidates = legalBlockersFor(state, attacker, spare)
      .map((blocker) => ({
        blocker,
        value: blockValue(state, attacker, blocker, config.cast, config.block),
      }))
      .sort((a, b) => b.value - a.value);
    const first = candidates[0];
    if (first === undefined) {
      firmDamage += damageThrough(state, attacker, []);
      unblockedFirm.push(attacker);
      continue;
    }
    if (!hasKeyword(state, attacker, 'menace')) {
      if (first.value >= config.block.minimumBlockValue) {
        const index = spare.indexOf(first.blocker);
        if (index >= 0) spare.splice(index, 1);
        firmDamage += damageThrough(state, attacker, [first.blocker]);
      } else {
        firmDamage += damageThrough(state, attacker, []);
        unblockedFirm.push(attacker);
      }
      continue;
    }
    const second = candidates[1];
    if (
      second !== undefined &&
      first.value + second.value >= config.block.minimumBlockValue + config.block.menaceBlockPremium
    ) {
      for (const used of [first.blocker, second.blocker]) {
        const index = spare.indexOf(used);
        if (index >= 0) spare.splice(index, 1);
      }
      firmDamage += damageThrough(state, attacker, [first.blocker, second.blocker]);
    } else {
      firmDamage += damageThrough(state, attacker, []);
      unblockedFirm.push(attacker);
    }
  }

  const defenderLife = state.players[context.defender].life;
  if (firmDamage >= defenderLife && spare.length > 0) {
    const cheapest = [...spare].sort(
      (a, b) => boardCreatureValue(config.cast, state, a) - boardCreatureValue(config.cast, state, b),
    );
    for (const attacker of unblockedFirm) {
      if (firmDamage < defenderLife || cheapest.length === 0) break;
      const needed = hasKeyword(state, attacker, 'menace') ? 2 : 1;
      const chumps = cheapest.filter((oid) => canBlock(state, oid, attacker)).slice(0, needed);
      if (chumps.length < needed) continue;
      const reduction = damageThrough(state, attacker, []) - damageThrough(state, attacker, chumps);
      if (reduction <= 0) continue;
      firmDamage -= reduction;
      for (const used of chumps) {
        const cIdx = cheapest.indexOf(used);
        if (cIdx >= 0) cheapest.splice(cIdx, 1);
        const sIdx = spare.indexOf(used);
        if (sIdx >= 0) spare.splice(sIdx, 1);
      }
    }
  }

  return spare;
}

/** Maximum matching size between bounced attackers and spare bounce blockers. */
function maxBounceMatches(
  attackers: readonly ObjectId[],
  edges: ReadonlyMap<ObjectId, readonly ObjectId[]>,
): number {
  const owner = new Map<ObjectId, ObjectId>();
  const augment = (attacker: ObjectId, seen: Set<ObjectId>): boolean => {
    for (const blocker of edges.get(attacker) ?? []) {
      if (seen.has(blocker)) continue;
      seen.add(blocker);
      const current = owner.get(blocker);
      if (current === undefined || augment(current, seen)) {
        owner.set(blocker, attacker);
        return true;
      }
    }
    return false;
  };
  let matches = 0;
  for (const attacker of attackers) {
    if (augment(attacker, new Set())) matches += 1;
  }
  return matches;
}

/**
 * Drops attackers whose attack is a pure zero-EV bounce: a spare opposing
 * blocker will block them cleanly (neither dies, zero damage through) and they
 * have no vigilance, lifelink, infect, or attack/combat trigger upside.
 *
 * Evaluated across the attacking cohort so wide boards (e.g. two 1/3s into one
 * 1/3) still push unblocked damage through, while a lone 1/3 into a 1/3 — or a
 * 1/3 beside a 4/4 that the 1/3 blocker declines to chump — stays home untapped.
 */
function pruneZeroEvBounces(
  context: AttackContext,
  attackers: readonly ObjectId[],
  config: GreedyBotConfig,
): readonly ObjectId[] {
  const { state } = context;
  if (attackers.length === 0 || context.blockers.length === 0) return attackers;

  const firm: ObjectId[] = [];
  const bounced: ObjectId[] = [];
  for (const oid of attackers) {
    if (hasKeyword(state, oid, 'menace') || hasBounceUpside(context, oid)) {
      firm.push(oid);
      continue;
    }
    const bounces = legalBlockersFor(state, oid, context.blockers).filter((blocker) =>
      isFreeBounceBlock(state, oid, blocker, config),
    );
    if (bounces.length > 0) bounced.push(oid);
    else firm.push(oid);
  }
  if (bounced.length === 0) return attackers;

  const spare = spareBlockersAfterFirm(context, firm, context.blockers, config);
  if (spare.length === 0) return attackers;

  const edges = new Map<ObjectId, readonly ObjectId[]>(
    bounced.map((oid) => [
      oid,
      legalBlockersFor(state, oid, spare).filter((blocker) => isFreeBounceBlock(state, oid, blocker, config)),
    ]),
  );

  const kept = [...bounced];
  const byDropOrder = [...bounced].sort(
    (a, b) =>
      powerOf(state, a) - powerOf(state, b) ||
      boardCreatureValue(config.cast, state, a) - boardCreatureValue(config.cast, state, b),
  );
  let unbounced = kept.length - maxBounceMatches(kept, edges);
  for (const oid of byDropOrder) {
    if (unbounced === 0) {
      kept.length = 0;
      break;
    }
    const without = kept.filter((candidate) => candidate !== oid);
    const nextUnbounced = without.length - maxBounceMatches(without, edges);
    if (nextUnbounced >= unbounced) {
      const index = kept.indexOf(oid);
      if (index >= 0) kept.splice(index, 1);
      unbounced = nextUnbounced;
    }
  }
  if (kept.length === bounced.length) return attackers;
  const keepSet = new Set([...firm, ...kept]);
  return attackers.filter((oid) => keepSet.has(oid));
}

export function attackAccomplishesNothing(context: AttackContext, attacker: ObjectId): boolean {
  if (powerOf(context.state, attacker) > 0) return false;
  return !hasControlledAttackTrigger(context, attacker);
}

/**
 * True when swinging with everything kills the defender through their best
 * blocks. `damageThroughBestBlocks` spends every one of their creatures where it
 * saves the most life, chump blocks included, so a `true` here means no legal
 * blocking assignment saves them.
 */
export function lethalSwing(context: AttackContext): boolean {
  const { state, me, defender, eligible, blockers } = context;
  const damage = damageThroughBestBlocks(state, eligible, blockers);
  if (damage >= state.players[defender].life) return true;
  const commander = state.commander;
  if (commander === undefined) return false;
  const myCommander = commander.cards[me];
  if (!eligible.includes(myCommander)) return false;
  const remaining = 21 - commander.damage[defender][me];
  return damageThroughBestBlocks(state, [myCommander], blockers) >= remaining;
}

/** Damage the opponent's next swing puts on us if only `home` stays back to block. */
function incomingDamage(context: AttackContext, home: readonly ObjectId[]): number {
  return damageThroughBestBlocks(context.state, context.blockers, home);
}

/** True when the opponent's return swing is lethal by life OR commander damage. */
function incomingLethal(context: AttackContext, home: readonly ObjectId[]): boolean {
  const { state, me, defender, blockers } = context;
  if (incomingDamage(context, home) >= state.players[me].life) return true;
  const commander = state.commander;
  if (commander === undefined) return false;
  const theirCommander = commander.cards[defender];
  if (!blockers.includes(theirCommander)) return false;
  const remaining = 21 - commander.damage[me][defender];
  return damageThroughBestBlocks(state, [theirCommander], home) >= remaining;
}

/**
 * Race guard.
 *
 * Two conditions gate it now. The opponent's power still has to be large
 * relative to our life (`defensiveThreatRatio`, unchanged), *and* we have to be
 * behind on the clock — holding blockers home while ahead is how a winning board
 * turns into a turn-cap draw. When it does fire it gives up attacks cheapest
 * first, and stops the moment the creatures left at home are enough to survive
 * the return swing, rather than keeping one body per opposing creature whatever
 * their sizes.
 */
export function holdBackBlockers(
  context: AttackContext,
  attackers: readonly ObjectId[],
  config: GreedyBotConfig,
  assessment: RaceAssessment = assessRace(context.state, context.me, config.race),
): readonly ObjectId[] {
  const { state, me, defender, blockers } = context;
  const life = state.players[me].life;
  const threat = assessment.theirPower;
  const commander = state.commander;
  const theirCommander = commander?.cards[defender];
  const commanderThreat =
    theirCommander !== undefined && blockers.includes(theirCommander)
      ? Math.max(0, powerOf(state, theirCommander))
      : 0;
  const commanderRemaining =
    commander !== undefined ? Math.max(1, 21 - commander.damage[me][defender]) : Number.POSITIVE_INFINITY;
  const lifeThreatened = threat >= life * config.attack.defensiveThreatRatio;
  const commanderThreatened = commanderThreat >= commanderRemaining * config.attack.defensiveThreatRatio;
  if (!lifeThreatened && !commanderThreatened) return attackers;
  if (assessment.winning && !config.race.holdBackWhileWinning) return attackers;

  const attacking = new Set(attackers);
  const mine = untappedCreatures(state, me).map((object) => object.oid);
  const home = mine.filter((oid) => !attacking.has(oid) || hasKeyword(state, oid, 'vigilance'));
  if (!incomingLethal(context, home)) return attackers;

  // Give up the least valuable attacks first; vigilance attackers never count
  // against us because they stay untapped and block anyway.
  const ranked = [...attackers]
    .filter((oid) => !(config.attack.vigilanceAlwaysAttacks && hasKeyword(state, oid, 'vigilance')))
    .sort((a, b) => boardCreatureValue(config.cast, state, a) - boardCreatureValue(config.cast, state, b));

  const dropped = new Set<ObjectId>();
  for (const oid of ranked) {
    dropped.add(oid);
    if (!home.includes(oid)) home.push(oid);
    if (!incomingLethal(context, home)) break;
  }
  return attackers.filter((oid) => !dropped.has(oid));
}

/**
 * CR 508.1d: the attacks the policy chose, plus the ones it does not get to
 * choose.
 *
 * `eligible` is the kernel's own list of creatures that *can* attack — untapped,
 * unsick or hasty, not a defender, not under `cantAttack` — so "if able" is
 * already settled by the time a policy sees the board, and the requirement
 * reduces to refusing the leave-it-home outcome for the creatures carrying it.
 * Which creatures carry one is the kernel's `requiredAttackers`, the set its
 * validator holds a declaration to: the printed `attacksEachCombatIfAble`, and
 * the turn-scoped `attacksThisTurnIfAble` and lure an effect left behind. This
 * read only the printed static until mtg-lab#366, and a rollout died on the
 * kernel refusing the turn-scoped ones. The result is rebuilt in `eligible`
 * order rather than appended to, so the declaration stays a function of the
 * board and not of which heuristic dropped a creature first.
 */
function withForcedAttackers(
  state: GameState,
  eligible: readonly ObjectId[],
  chosen: readonly ObjectId[],
  defenders: readonly CombatDefender[],
): readonly ObjectId[] {
  const attacking = new Set(chosen);
  const required = requiredAttackers(state, eligible, defenders);
  const compelled = (oid: ObjectId): boolean => !attacking.has(oid) && required.has(oid);
  if (!eligible.some(compelled)) return chosen;
  return eligible.filter((oid) => attacking.has(oid) || compelled(oid));
}

/**
 * The players a lure on `oid` lets it attack, or `null` when nothing narrows
 * its defender.
 *
 * The same record the kernel's `luredDefenders` reads, intersected with this
 * combat's defenders the way its `attackRequirement` does; an intersection that
 * comes up empty is CR 508.1a's unobeyable requirement, which narrows nothing.
 */
function luredTo(
  state: GameState,
  oid: ObjectId,
  defenders: readonly CombatDefender[],
): readonly CombatDefender[] | null {
  const requirement = attackRequirement(state, oid, defenders);
  return requirement.lured ? requirement.allowed : null;
}

/**
 * The attack declaration to submit.
 *
 * Face remains the default. A walker is chosen only when the selected attackers'
 * visible power can remove it outright, with lowest loyalty and object id as
 * deterministic ties. This is deliberately a policy heuristic, not legality:
 * `defenders` comes from the kernel decision and the reducer checks the result.
 */
export function chooseAttackers(
  state: GameState,
  me: PlayerId,
  eligible: readonly ObjectId[],
  config: GreedyBotConfig,
  defenders: readonly CombatDefender[] = [opponentOf(me)],
): readonly AttackDeclaration[] {
  const context = attackContext(state, me, eligible);
  const legalCohort = (oids: readonly ObjectId[]): readonly ObjectId[] => {
    if (attackCohortRestriction(state, oids) === null) return oids;
    const only = oids[0];
    if (only === undefined || !requiredAttackers(state, eligible, defenders).has(only)) return [];
    const companion = eligible
      .filter((oid) => oid !== only)
      .sort((left, right) => attackValue(context, right, config) - attackValue(context, left, config))[0];
    if (companion === undefined) return [];
    return eligible.filter((oid) => oid === only || oid === companion);
  };
  const declare = (
    oids: readonly ObjectId[],
    forcedDefender?: CombatDefender,
  ): readonly AttackDeclaration[] => {
    const cohort = legalCohort(oids);
    // A lured creature attacks the player its lure names, so it neither helps
    // remove a walker nor follows the rest of the swing to one.
    const lures = new Map(cohort.map((oid) => [oid, luredTo(state, oid, defenders)] as const));
    const power = cohort
      .filter((oid) => lures.get(oid) === null)
      .reduce((total, oid) => total + Math.max(0, powerOf(state, oid)), 0);
    const loyalty = (oid: ObjectId): number =>
      counterCount(lookupObject(state.objects, oid)?.counters ?? NO_COUNTERS, 'loyalty');
    const killableWalker = defenders
      .filter(
        (defender): defender is Extract<CombatDefender, { kind: 'planeswalker' }> =>
          typeof defender !== 'number' && loyalty(defender.oid) <= power,
      )
      .sort((left, right) => loyalty(left.oid) - loyalty(right.oid) || left.oid.localeCompare(right.oid))[0];
    const defender: CombatDefender = forcedDefender ?? killableWalker ?? context.defender;
    const declarations = cohort.map((oid) => {
      const lure = lures.get(oid) ?? null;
      if (lure === null || lure.some((entry) => canonicalJson(entry) === canonicalJson(defender)))
        return { oid, defender };
      return { oid, defender: lure[0] ?? defender };
    });
    if (
      state.turn.step !== 'declareAttackers' ||
      state.turn.active !== me ||
      validateAction(state, { type: 'declareAttackers', player: me, attackers: declarations }) === null
    ) {
      return declarations;
    }
    const required = requiredAttackers(state, eligible, defenders);
    const remaining = [...declarations];
    while (remaining.length > 0) {
      let dropIndex = 0;
      let dropRequired = required.has(remaining[0]!.oid);
      let dropValue = attackValue(context, remaining[0]!.oid, config);
      for (let index = 1; index < remaining.length; index += 1) {
        const oid = remaining[index]!.oid;
        const isRequired = required.has(oid);
        const value = attackValue(context, oid, config);
        if ((dropRequired && !isRequired) || (dropRequired === isRequired && value < dropValue)) {
          dropIndex = index;
          dropRequired = isRequired;
          dropValue = value;
        }
      }
      remaining.splice(dropIndex, 1);
      if (validateAction(state, { type: 'declareAttackers', player: me, attackers: remaining }) === null) {
        return remaining;
      }
    }
    return [];
  };

  if (config.attack.alwaysSwingForLethal && lethalSwing(context)) {
    return declare(eligible, context.defender);
  }

  const assessment = assessRace(state, me, config.race);
  const tolerance =
    config.attack.acceptableTradeLoss + (assessment.winning ? config.race.racingTradeLoss : 0);
  const profitable = eligible.filter(
    (oid) => !attackAccomplishesNothing(context, oid) && attackValue(context, oid, config) >= -tolerance,
  );
  const meaningful = pruneZeroEvBounces(context, profitable, config);
  const held = holdBackBlockers(context, meaningful, config, assessment);
  const chosen = held.length < meaningful.length ? pruneZeroEvBounces(context, held, config) : held;
  return declare(withForcedAttackers(state, eligible, chosen, defenders));
}
