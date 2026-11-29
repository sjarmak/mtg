/**
 * What the staged declaration would deal, said while it is being staged.
 *
 * The roster (`./declare-panel.ts`) lists who attacks or blocks and the confirm
 * counts them, but neither said how much damage the declaration adds up to, so
 * a player had to add power in their head, double a double striker and work out
 * what a trampler pushes past its blockers before every confirm. This states
 * those totals. It states them as facts about the staged declaration and gives
 * no advice: it does not say whether to attack, and it does not guess blocks
 * the opponent has not made.
 *
 * # One copy of the trample arithmetic
 *
 * How much an attacker deals past its blockers is `@mtg/sim`'s block-policy
 * question, answered by `damageThrough` (trample past each blocker's lethal
 * damage, deathtouch making one point lethal), and the table imports that
 * function through the `@mtg/sim/bot` subpath rather than keeping a second copy
 * that could disagree with the bot about trample. What this file adds is the
 * second hit of a double striker, which the bot does not need. Its rule is CR
 * 702.4 together with CR 510.1: a blocked creature stays blocked when its
 * blockers die, so the second hit deals nothing without trample, and with
 * trample it puts all of its power on the player once the first hit has killed
 * every blocker.
 *
 * # Only the staged creatures
 *
 * During attacks every staged attacker is unblocked, because nothing is blocked
 * yet, so the total reads as "if unblocked". During blocks the attackers are the
 * kernel's (`GameState.combat.attacks`) and the blockers are the ones staged, so
 * the total is what this block would let through.
 */
import type { GameState, ObjectId, PlayerId } from '@mtg/kernel';
import { creaturesControlledBy, hasKeyword, hasKeywordAbility, lethalDamageFor, powerOf } from '@mtg/kernel';
import { damageThrough } from '@mtg/sim/bot';
import { assignedKeys } from './declare';
import type { Assignment, DeclarationPlan } from './declare';

export interface CombatTotals {
  readonly kind: 'declareAttackers' | 'declareBlockers';
  readonly attackers: number;
  readonly blocked: number;
  readonly unblocked: number;
  /** Damage that reaches players and planeswalkers, double strike counted twice. */
  readonly damage: number;
  /** Whether a creature on either side of this combat has first or double strike. */
  readonly firstStrike: boolean;
}

function strikesFirst(state: GameState, oid: ObjectId): boolean {
  return hasKeyword(state, oid, 'firstStrike') || hasKeywordAbility(state, oid, 'doubleStrike');
}

/** Damage one attacker deals past these blockers across the whole combat. */
export function attackerDamage(state: GameState, attacker: ObjectId, blockers: readonly ObjectId[]): number {
  const first = damageThrough(state, attacker, blockers);
  if (!hasKeywordAbility(state, attacker, 'doubleStrike')) return first;
  if (blockers.length === 0) return first * 2;
  if (!hasKeyword(state, attacker, 'trample')) return 0;
  const deathtouch = hasKeyword(state, attacker, 'deathtouch');
  const lethal = blockers.reduce((sum, blocker) => sum + lethalDamageFor(state, blocker, deathtouch), 0);
  const power = Math.max(0, powerOf(state, attacker));
  // The first hit kills every blocker only when it covers all their lethal
  // damage; otherwise some survive and the second hit tramples the same way.
  return first + (power >= lethal ? power : damageThrough(state, attacker, blockers));
}

function defendingCreatures(state: GameState, attacker: PlayerId): readonly ObjectId[] {
  const defender: PlayerId = attacker === 0 ? 1 : 0;
  return creaturesControlledBy(state, defender).map((object) => object.oid);
}

/** The totals for the declaration staged so far, or null before anything is staged. */
export function combatTotals(
  state: GameState,
  plan: DeclarationPlan,
  assignment: Assignment,
): CombatTotals | null {
  if (plan.kind === 'declareAttackers') {
    const attackers = [...assignment.keys()];
    if (attackers.length === 0) return null;
    const damage = attackers.reduce((sum, oid) => sum + attackerDamage(state, oid, []), 0);
    const firstStrike = [...attackers, ...defendingCreatures(state, plan.player)].some((oid) =>
      strikesFirst(state, oid),
    );
    return {
      kind: plan.kind,
      attackers: attackers.length,
      blocked: 0,
      unblocked: attackers.length,
      damage,
      firstStrike,
    };
  }
  if (plan.kind !== 'declareBlockers') return null;
  const blockersOf = new Map<string, ObjectId[]>();
  for (const [blocker] of assignment) {
    for (const key of assignedKeys(assignment, blocker))
      blockersOf.set(key, [...(blockersOf.get(key) ?? []), blocker]);
  }
  const attacks = state.combat.attacks.map((attack) => attack.oid);
  if (attacks.length === 0) return null;
  let blocked = 0;
  let damage = 0;
  for (const attacker of attacks) {
    const blockers = blockersOf.get(String(attacker)) ?? [];
    if (blockers.length > 0) blocked += 1;
    damage += attackerDamage(state, attacker, blockers);
  }
  const firstStrike = [...attacks, ...assignment.keys()].some((oid) => strikesFirst(state, oid));
  return {
    kind: plan.kind,
    attackers: attacks.length,
    blocked,
    unblocked: attacks.length - blocked,
    damage,
    firstStrike,
  };
}

/** The totals in one sentence, for the line above the roster. */
export function combatTotalsText(totals: CombatTotals): string {
  const strike = totals.firstStrike ? ', first strike in combat' : '';
  const attackers = `${String(totals.attackers)} ${totals.attackers === 1 ? 'attacker' : 'attackers'}`;
  if (totals.kind === 'declareAttackers') {
    return `${attackers}, ${String(totals.damage)} damage if unblocked${strike}`;
  }
  return `${attackers}, ${String(totals.blocked)} blocked, ${String(totals.unblocked)} unblocked, ${String(totals.damage)} damage gets through${strike}`;
}
