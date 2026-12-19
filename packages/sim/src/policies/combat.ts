/**
 * Combat arithmetic shared by the attack and block policies.
 *
 * Both sides of combat need the same two answers, and until now only the block
 * policy had them: how much damage one attacker still delivers to a player past
 * the creatures blocking it, and how much a whole attack delivers once the
 * defender has blocked as well as they can. The attack policy needs the second
 * one to recognize lethal through blockers, and the race guard needs it to work
 * out how many bodies actually have to stay home. Two copies of that arithmetic
 * would be two chances to disagree about trample.
 *
 * The blocking model here is deliberately the defender's *best* one — every
 * blocker is spent wherever it prevents the most damage, chump blocks included.
 * That is the right pessimism for an attacker deciding whether a swing is
 * lethal, and the right realism for a defender deciding whether they survive.
 */
import type { GameState, ObjectId, PlayerId } from '@mtg/kernel';
import {
  canBlock,
  creaturesAssignCombatDamageByToughness,
  creaturesControlledBy,
  hasKeyword,
  hasKeywordAbility,
  lethalDamageFor,
  powerOf,
  toughnessOf,
} from '@mtg/kernel';
import type { CastPolicyConfig } from '../config';
import { boardCreatureValue, isLethalDamage } from '../evaluate';

/** Damage this attacker still deals to the defending player past its blockers. */
export function damageThrough(state: GameState, attacker: ObjectId, blockers: readonly ObjectId[]): number {
  const power = Math.max(
    0,
    creaturesAssignCombatDamageByToughness(state) ? toughnessOf(state, attacker) : powerOf(state, attacker),
  );
  if (blockers.length === 0) return power;
  if (!hasKeyword(state, attacker, 'trample')) return 0;
  const deathtouch = hasKeyword(state, attacker, 'deathtouch');
  let assigned = 0;
  for (const blocker of blockers) assigned += lethalDamageFor(state, blocker, deathtouch);
  return Math.max(0, power - assigned);
}

/** Blockers that could legally be assigned to this attacker (evasion applied). */
export function legalBlockersFor(
  state: GameState,
  attacker: ObjectId,
  blockers: readonly ObjectId[],
): readonly ObjectId[] {
  return blockers.filter((blocker) => canBlock(state, blocker, attacker));
}

/** Blockers this attacker needs before a block is legal at all (menace is two). */
export function blockersNeeded(state: GameState, attacker: ObjectId, alreadyBlocking: number): number {
  if (alreadyBlocking > 0) return 1;
  return hasKeyword(state, attacker, 'menace') ? 2 : 1;
}

interface Assignment {
  readonly attacker: ObjectId;
  readonly blockers: readonly ObjectId[];
  readonly reduction: number;
}

/**
 * Total damage `attackers` deliver to the defending player once `blockers` have
 * been spent as well as they can be.
 *
 * Greedy over "damage prevented per assignment", repeated until no assignment
 * prevents anything: at every step it takes the block that saves the most life.
 * Ties resolve by declaration order, so the result is a pure function of the
 * state and the two lists — which is what keeps a seeded sweep reproducible.
 *
 * Against a trampler the blockers with the most toughness absorb the most, so
 * they are offered first; against everything else any legal body stops the whole
 * attacker and the choice does not matter to the damage total.
 */
export function damageThroughBestBlocks(
  state: GameState,
  attackers: readonly ObjectId[],
  blockers: readonly ObjectId[],
): number {
  const assigned = new Map<ObjectId, ObjectId[]>();
  const spare = [...blockers];

  for (;;) {
    let best: Assignment | null = null;
    for (const attacker of attackers) {
      const current = assigned.get(attacker) ?? [];
      const before = damageThrough(state, attacker, current);
      if (before <= 0) continue;
      const usable = [...legalBlockersFor(state, attacker, spare)].sort(
        (a, b) => absorbency(state, attacker, b) - absorbency(state, attacker, a),
      );
      const needed = blockersNeeded(state, attacker, current.length);
      if (usable.length < needed) continue;
      const picked = usable.slice(0, needed);
      const reduction = before - damageThrough(state, attacker, [...current, ...picked]);
      if (reduction <= 0) continue;
      if (best === null || reduction > best.reduction) {
        best = { attacker, blockers: picked, reduction };
      }
    }
    if (best === null) break;
    assigned.set(best.attacker, [...(assigned.get(best.attacker) ?? []), ...best.blockers]);
    for (const blocker of best.blockers) {
      const index = spare.indexOf(blocker);
      if (index >= 0) spare.splice(index, 1);
    }
  }

  let total = 0;
  for (const attacker of attackers) total += damageThrough(state, attacker, assigned.get(attacker) ?? []);
  return total;
}

/** How much of this attacker's damage the blocker soaks up before trample spills. */
function absorbency(state: GameState, attacker: ObjectId, blocker: ObjectId): number {
  return lethalDamageFor(state, blocker, hasKeyword(state, attacker, 'deathtouch'));
}

/** Is this creature currently declared as an attacker? */
export function isAttacking(state: GameState, oid: ObjectId): boolean {
  return state.combat.attacks.some((attack) => attack.oid === oid);
}

/**
 * Creatures that can put damage on a player next combat: everything untapped,
 * plus anything already attacking (tapped now, but it untaps before it swings
 * again). Ignoring the attackers is what makes a naive threat count read a
 * player who is being attacked right now as facing no threat at all, which is
 * exactly the position the block policy has to judge.
 */
export function attackCapableCreatures(state: GameState, player: PlayerId): readonly ObjectId[] {
  return creaturesControlledBy(state, player)
    .filter((object) => !object.tapped || isAttacking(state, object.oid))
    .map((object) => object.oid);
}

/** Combat outcome of one attacker meeting two blockers in a gang block. */
export interface DoubleBlockExchange {
  readonly attackerDies: boolean;
  readonly blockerADies: boolean;
  readonly blockerBDies: boolean;
}

/**
 * Top `limit` legal blockers for `attacker`, ranked by `power + toughness`
 * descending. Used by both block and attack policies so pair evaluation stays
 * bounded and both sides evaluate the same candidate pool.
 */
export function topLegalBlockers(
  state: GameState,
  attacker: ObjectId,
  blockers: readonly ObjectId[],
  limit = 6,
): readonly ObjectId[] {
  return [...legalBlockersFor(state, attacker, blockers)]
    .sort((a, b) => powerOf(state, b) + toughnessOf(state, b) - (powerOf(state, a) + toughnessOf(state, a)))
    .slice(0, limit);
}

/**
 * Resolves one attacker against two blockers, simulating a first-strike step
 * (when any participant has first strike or double strike) followed by a
 * regular damage step.
 *
 * The attacker assigns its combat damage optimally to maximize the total
 * `boardCreatureValue` of killed mortal blockers, skipping indestructible
 * blockers when choosing who to kill first. Blockers deal their combined power
 * to the attacker, with creatures killed in first strike dealing 0 regular
 * damage.
 */
export function resolveDoubleBlock(
  state: GameState,
  attacker: ObjectId,
  blockerA: ObjectId,
  blockerB: ObjectId,
  castConfig: CastPolicyConfig,
): DoubleBlockExchange {
  const attackerPower = Math.max(0, powerOf(state, attacker));
  const powerA = Math.max(0, powerOf(state, blockerA));
  const powerB = Math.max(0, powerOf(state, blockerB));

  const attackerDeathtouch = hasKeyword(state, attacker, 'deathtouch');
  const deathtouchA = hasKeyword(state, blockerA, 'deathtouch');
  const deathtouchB = hasKeyword(state, blockerB, 'deathtouch');

  const attackerDouble = hasKeywordAbility(state, attacker, 'doubleStrike');
  const doubleA = hasKeywordAbility(state, blockerA, 'doubleStrike');
  const doubleB = hasKeywordAbility(state, blockerB, 'doubleStrike');

  const attackerFirst = hasKeyword(state, attacker, 'firstStrike') || attackerDouble;
  const firstA = hasKeyword(state, blockerA, 'firstStrike') || doubleA;
  const firstB = hasKeyword(state, blockerB, 'firstStrike') || doubleB;

  const attackerRegular = !hasKeyword(state, attacker, 'firstStrike') || attackerDouble;
  const regularA = !hasKeyword(state, blockerA, 'firstStrike') || doubleA;
  const regularB = !hasKeyword(state, blockerB, 'firstStrike') || doubleB;

  const attackerIndestructible = hasKeywordAbility(state, attacker, 'indestructible');
  const indestructibleA = hasKeywordAbility(state, blockerA, 'indestructible');
  const indestructibleB = hasKeywordAbility(state, blockerB, 'indestructible');

  const valueA = boardCreatureValue(castConfig, state, blockerA);
  const valueB = boardCreatureValue(castConfig, state, blockerB);

  let damageToAttacker = 0;
  let attackerHitByDeathtouch = false;
  let damageToA = 0;
  let damageToB = 0;
  let attackerDies = false;
  let blockerADies = false;
  let blockerBDies = false;

  const assignAttackerDamage = (pool: number): void => {
    if (pool <= 0) return;
    const mortalA = !blockerADies && !indestructibleA;
    const mortalB = !blockerBDies && !indestructibleB;
    const needA = mortalA
      ? Math.max(0, lethalDamageFor(state, blockerA, attackerDeathtouch) - damageToA)
      : Number.POSITIVE_INFINITY;
    const needB = mortalB
      ? Math.max(0, lethalDamageFor(state, blockerB, attackerDeathtouch) - damageToB)
      : Number.POSITIVE_INFINITY;

    if (mortalA && mortalB) {
      if (pool >= needA + needB) {
        damageToA += needA;
        damageToB += pool - needA;
        return;
      }
      const canKillA = pool >= needA;
      const canKillB = pool >= needB;
      if (canKillA && canKillB) {
        if (valueA >= valueB) {
          damageToA += needA;
          damageToB += pool - needA;
        } else {
          damageToB += needB;
          damageToA += pool - needB;
        }
        return;
      }
      if (canKillA) {
        damageToA += needA;
        damageToB += pool - needA;
        return;
      }
      if (canKillB) {
        damageToB += needB;
        damageToA += pool - needB;
        return;
      }
      if (valueA >= valueB) damageToA += pool;
      else damageToB += pool;
      return;
    }

    if (mortalA) {
      damageToA += pool;
    } else if (mortalB) {
      damageToB += pool;
    }
  };

  const checkDeaths = (): void => {
    if (!attackerDies && !attackerIndestructible) {
      attackerDies = isLethalDamage(state, attacker, damageToAttacker, attackerHitByDeathtouch);
    }
    if (!blockerADies && !indestructibleA) {
      blockerADies = isLethalDamage(state, blockerA, damageToA, attackerDeathtouch);
    }
    if (!blockerBDies && !indestructibleB) {
      blockerBDies = isLethalDamage(state, blockerB, damageToB, attackerDeathtouch);
    }
  };

  if (attackerFirst || firstA || firstB) {
    if (firstA && powerA > 0) {
      damageToAttacker += powerA;
      if (deathtouchA) attackerHitByDeathtouch = true;
    }
    if (firstB && powerB > 0) {
      damageToAttacker += powerB;
      if (deathtouchB) attackerHitByDeathtouch = true;
    }
    if (attackerFirst) assignAttackerDamage(attackerPower);
    checkDeaths();
  }

  if (!attackerDies && attackerRegular) {
    assignAttackerDamage(attackerPower);
  }
  if (!blockerADies && regularA && powerA > 0) {
    damageToAttacker += powerA;
    if (deathtouchA) attackerHitByDeathtouch = true;
  }
  if (!blockerBDies && regularB && powerB > 0) {
    damageToAttacker += powerB;
    if (deathtouchB) attackerHitByDeathtouch = true;
  }
  checkDeaths();

  return { attackerDies, blockerADies, blockerBDies };
}
