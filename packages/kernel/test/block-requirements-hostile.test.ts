/**
 * Hostile corpus for the CR 509.1c joint maximum (`block-requirements.ts`).
 *
 * Two halves. The exactness half plays seeded small boards built to be awkward
 * (menace attackers with distinct legal-blocker neighborhoods, a shared
 * bottleneck, `canBlockAnyNumber`, `cantAttackOrBlockAlone`, evasion,
 * protection, tapped blockers, subtype restrictions and competing blocker
 * requirements) and checks
 * the solver's coverage against a brute force over every declaration
 * `validateBlocks` accepts. The budget half times boards whose menace
 * neighborhoods form odd rings, chained rings and random sparse graphs, which
 * is where the search is exponential.
 *
 * Budget, measured on ds-5090 under no other load (before is c241132b):
 *
 * | board                         | before   | after  |
 * | ----------------------------- | -------- | ------ |
 * | odd ring, 17 menace           | 11,393ms | 71ms   |
 * | odd ring, 25 menace           | >60s     | 211ms  |
 * | four chained 7-rings          | >60s     | 773ms  |
 * | random 22 menace, degree 2-3  | n/a      | 133ms  |
 *
 * Each case fails at 5s, which is the budget this corpus names; that leaves
 * room for a loaded box without letting the exponential cases back in.
 */
import type { AbilityInput, Keyword } from '@mtg/dsl';
import { reduce, scenario, type GameState, type ObjectId } from '@mtg/kernel';
import { describe, expect, it } from 'vitest';
import { blockRequirements, maximizeBlockRequirements } from '../src/block-requirements';
import { canBlock, canBlockAnyNumber, eligibleBlockers, validateBlocks } from '../src/combat';
import type { TurnCombatRule as CombatRule } from '../src/state';
import { hasKeyword } from '../src/layers';
import { creature } from './cards';
import { oidOf } from './helpers';

const BUDGET = { timeout: 5_000 };
const TAGS = ['Alpha', 'Beta', 'Gamma', 'Delta'] as const;

const stat = (modification: object): AbilityInput =>
  ({ kind: 'static', scope: 'self', subtype: null, modification }) as AbilityInput;
const MUST = stat({ kind: 'mustBeBlockedIfAble', printedSentence: 'mustBeBlocked' });
const shun = (subtype: string): AbilityInput => stat({ kind: 'cantBeBlockedBySubtype', subtype });
const shunTag = (index: number): string =>
  `Shun${String.fromCharCode(97 + Math.floor(index / 26))}${String.fromCharCode(97 + (index % 26))}`;

function declared(
  start: GameState,
  attackerNames: readonly string[],
  rules: readonly CombatRule[],
): GameState {
  const state = { ...start, turnCombatRules: [...start.turnCombatRules, ...rules] };
  return reduce(state, {
    type: 'declareAttackers',
    player: 0,
    attackers: attackerNames.map((name) => ({ oid: oidOf(state, name), defender: 1 as const })),
  }).state;
}

function selfRule(oid: ObjectId): CombatRule {
  return { rule: 'blocksThisTurnIfAble', sourceOid: oid, subject: oid } as CombatRule;
}

/** Required menace attacker `i` is blockable only by the blockers in `neighborhoods[i]`. */
function neighborhoodBoard(neighborhoods: readonly (readonly number[])[], blockers: number): GameState {
  const label = `N${String(neighborhoods.length)}x${String(blockers)}`;
  const attackers = neighborhoods.map((_, index) =>
    creature(`${label} Menace ${String(index)}`, 2, 2, {
      keywords: ['menace'],
      abilities: [MUST, shun(shunTag(index))],
    }),
  );
  const defenders = Array.from({ length: blockers }, (_, slot) =>
    creature(`${label} Blocker ${String(slot)}`, 1, 1, {
      subtypes: neighborhoods.flatMap((hood, index) => (hood.includes(slot) ? [] : [shunTag(index)])),
    }),
  );
  const start = scenario({
    battlefield: [
      ...attackers.map((card) => ({ card, controller: 0 as const })),
      ...defenders.map((card) => ({ card, controller: 1 as const })),
    ],
    step: 'declareAttackers',
  });
  return declared(
    start.state,
    attackers.map((card) => card.name),
    [],
  );
}

function solve(state: GameState): number {
  return maximizeBlockRequirements(state, blockRequirements(state), eligibleBlockers(state)).coverage;
}

function ring(size: number, offset = 0): number[][] {
  return Array.from({ length: size }, (_, index) => [offset + index, offset + ((index + 1) % size)]);
}

describe('menace requirement budget on hostile neighborhoods', () => {
  // An odd ring of n blockers holds (n - 1) / 2 disjoint pairs, and only a
  // disjoint pair blocks a menace attacker whose two legal blockers are
  // adjacent ring members.
  for (const size of [17, 25]) {
    it(`solves an odd ring of ${String(size)} menace attackers`, BUDGET, () => {
      expect(solve(neighborhoodBoard(ring(size), size))).toBe((size - 1) / 2);
    });
  }

  // Seven-rings chained through one extra neighbor each: every block takes two
  // of the 7k blockers, so floor(7k / 2) bounds the coverage, and the chain
  // links are what let that bound be reached.
  for (const count of [3, 4]) {
    it(`solves ${String(count)} chained seven-rings`, BUDGET, () => {
      const hoods = Array.from({ length: count }, (_, index) => ring(7, index * 7)).flat();
      for (let link = 1; link < count; link += 1) hoods[link * 7]?.push((link - 1) * 7 + 3);
      expect(solve(neighborhoodBoard(hoods, count * 7))).toBe(Math.floor((count * 7) / 2));
    });
  }

  it('solves 22 menace attackers with random sparse neighborhoods', BUDGET, () => {
    let seed = 7;
    const next = (): number => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648;
    const hoods = Array.from({ length: 22 }, () => {
      const hood = new Set<number>();
      while (hood.size < 2 + Math.floor(next() * 2)) hood.add(Math.floor(next() * 22));
      return [...hood];
    });
    const coverage = solve(neighborhoodBoard(hoods, 22));
    expect(coverage).toBeGreaterThan(0);
    expect(coverage).toBeLessThanOrEqual(11);
  });
});

interface Rng {
  readonly chance: (probability: number) => boolean;
  readonly between: (low: number, high: number) => number;
}

function rng(seed: number): Rng {
  let state = seed;
  const next = (): number => (state = (state * 1103515245 + 12345) % 2147483648) / 2147483648;
  return {
    chance: (probability) => next() < probability,
    between: (low, high) => low + Math.floor(next() * (high - low + 1)),
  };
}

function hostileBoard(trial: number, random: Rng): GameState {
  const attackers = Array.from({ length: random.between(1, 4) }, (_, index) => {
    const keywords: Keyword[] = [];
    if (random.chance(0.75)) keywords.push('menace');
    if (random.chance(0.2)) keywords.push('flying');
    const abilities: AbilityInput[] = [];
    if (random.chance(0.5)) abilities.push(MUST);
    for (const tag of TAGS) if (random.chance(0.3) && abilities.length < 4) abilities.push(shun(tag));
    const keywordAbilities = random.chance(0.25)
      ? [{ kind: 'protection' as const, quality: { kind: 'color' as const, color: 'R' as const } }]
      : [];
    return creature(`Hostile ${String(trial)} Attacker ${String(index)}`, 2, 2, {
      keywords,
      keywordAbilities,
      abilities,
    });
  });
  const blockers = Array.from({ length: random.between(1, 5) }, (_, index) => {
    const keywords: Keyword[] = [];
    if (random.chance(0.25)) keywords.push(random.chance(0.5) ? 'flying' : 'reach');
    const abilities: AbilityInput[] = [];
    if (random.chance(0.2)) abilities.push(stat({ kind: 'canBlockAnyNumber' }));
    if (random.chance(0.15)) abilities.push(stat({ kind: 'cantAttackOrBlockAlone' }));
    const card = creature(`Hostile ${String(trial)} Blocker ${String(index)}`, 1, 1, {
      keywords,
      abilities,
      subtypes: TAGS.filter(() => random.chance(0.35)),
      ...(random.chance(0.35) ? { cost: { R: 1 } } : {}),
    });
    return { card, tapped: random.chance(0.1), compelled: random.chance(0.4) };
  });
  const start = scenario({
    battlefield: [
      ...attackers.map((card) => ({ card, controller: 0 as const })),
      ...blockers.map((entry) => ({
        card: entry.card,
        controller: 1 as const,
        ...(entry.tapped ? { tapped: true } : {}),
      })),
    ],
    step: 'declareAttackers',
  });
  const rules = blockers
    .filter((entry) => entry.compelled)
    .map((entry) => selfRule(oidOf(start.state, entry.card.name)));
  return declared(
    start.state,
    attackers.map((card) => card.name),
    rules,
  );
}

/** Every declaration `validateBlocks` accepts, by brute force over each blocker's choices. */
function bruteForceMaximum(state: GameState): number {
  const attackers = state.combat.attacks.map((attack) => attack.oid);
  const blockers = eligibleBlockers(state);
  const requirements = blockRequirements(state);
  const choices = blockers.map((blocker) => {
    const legal = attackers.filter((attacker) => canBlock(state, blocker, attacker));
    if (!canBlockAnyNumber(state, blocker)) return [[], ...legal.map((attacker) => [attacker])];
    return Array.from({ length: 2 ** legal.length }, (_, mask) =>
      legal.filter((_, bit) => (mask >> bit) % 2 === 1),
    );
  });
  let best = -1;
  const walk = (index: number, blocks: { blocker: ObjectId; attacker: ObjectId }[]): void => {
    if (index === blockers.length) {
      if (validateBlocks(state, 1, blocks) !== null) return;
      const counts = new Map<ObjectId, number>();
      const pairs = new Set<string>();
      for (const block of blocks) {
        counts.set(block.attacker, (counts.get(block.attacker) ?? 0) + 1);
        pairs.add(`${block.blocker}\u0000${block.attacker}`);
      }
      const covered = requirements.filter((requirement) => {
        if (requirement.kind === 'pair') {
          return pairs.has(`${requirement.blocker}\u0000${requirement.attacker}`);
        }
        return requirement.kind === 'blocker'
          ? blocks.some((block) => block.blocker === requirement.oid)
          : (counts.get(requirement.oid) ?? 0) >= (hasKeyword(state, requirement.oid, 'menace') ? 2 : 1);
      }).length;
      best = Math.max(best, covered);
      return;
    }
    const blocker = blockers[index];
    for (const chosen of choices[index] ?? []) {
      if (blocker === undefined) return;
      walk(index + 1, [...blocks, ...chosen.map((attacker) => ({ blocker, attacker }))]);
    }
  };
  walk(0, []);
  return best;
}

describe('menace requirement exactness on hostile boards', () => {
  it('matches a brute force over every legal declaration', { timeout: 60_000 }, () => {
    const random = rng(119);
    let required = 0;
    for (let trial = 0; trial < 150; trial += 1) {
      const state = hostileBoard(trial, random);
      if (blockRequirements(state).length > 0) required += 1;
      expect(solve(state), `hostile board ${String(trial)}`).toBe(Math.max(0, bruteForceMaximum(state)));
    }
    expect(required).toBeGreaterThan(50);
  });
});
