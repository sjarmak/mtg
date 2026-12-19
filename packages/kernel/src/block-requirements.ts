/** Exact joint optimization for CR 509.1c block requirements. */
import type { BlockDeclaration } from './actions';
import {
  blockCohortRestriction,
  blockerCapacity,
  canBlock,
  eligibleBlockers,
  cannotActAlone,
  hasCombatModificationMatching,
  hasTurnCombatRule,
  validateBlocks,
} from './combat';
import type { ObjectId } from './ids';
import { opponentOf } from './ids';
import { hasKeyword } from './layers';
import { hasAuraModification } from './attach';
import { lookupObject } from './object-table';
import type { GameState } from './state';

interface FlowEdge {
  readonly to: number;
  readonly reverse: number;
  readonly capacity: number;
  flow: number;
}

function blockersRequired(state: GameState, attacker: ObjectId): number {
  return hasKeyword(state, attacker, 'menace') ? 2 : 1;
}

export type BlockRequirement =
  | { readonly kind: 'attacker'; readonly oid: ObjectId }
  | { readonly kind: 'blocker'; readonly oid: ObjectId }
  | { readonly kind: 'pair'; readonly blocker: ObjectId; readonly attacker: ObjectId };

interface RequirementSolution {
  readonly coverage: number;
  readonly blocks: readonly BlockDeclaration[];
}

/**
 * Attackers carrying the Lure sentence ("All creatures able to block ... do
 * so", the bare `mustBeBlockedIfAble`): every eligible blocker able to take
 * them must do so (CR 509.1c), so each eligible pair is its own requirement.
 */
function allAbleAttackers(state: GameState): readonly ObjectId[] {
  return state.combat.attacks
    .map((attack) => attack.oid)
    .filter(
      (attacker) =>
        hasCombatModificationMatching(
          state,
          attacker,
          (modification) =>
            (modification.kind === 'mustBeBlockedIfAble' && modification.printedSentence === undefined) ||
            modification.kind === 'mustBeBlockedByAllSelfOrEnchanted',
        ) ||
        state.battlefield.some((aOid) => {
          const aObj = lookupObject(state.objects, aOid);
          return (
            aObj?.attachedTo === attacker &&
            hasCombatModificationMatching(
              state,
              aOid,
              (modification) => modification.kind === 'mustBeBlockedByAllSelfOrEnchanted',
            )
          );
        }) ||
        hasAuraModification(state, attacker, 'mustBeBlockedByAll') ||
        state.turnCombatRules.some(
          (rule) => rule.rule === 'mustBeBlockedByAllThisTurn' && rule.subject === attacker,
        ),
    );
}

/**
 * Attackers carrying the singular sentence ("... must be blocked if able",
 * `printedSentence: 'mustBeBlocked'`): one block suffices, so each attacker is
 * one requirement satisfied at one block (two for menace).
 */
function singularMustBeBlockedAttackers(state: GameState): readonly ObjectId[] {
  return state.combat.attacks
    .map((attack) => attack.oid)
    .filter(
      (attacker) =>
        hasCombatModificationMatching(
          state,
          attacker,
          (modification) =>
            modification.kind === 'mustBeBlockedIfAble' && modification.printedSentence === 'mustBeBlocked',
        ) || hasTurnCombatRule(state, attacker, 'mustBeBlockedThisTurnIfAble'),
    );
}

/** Every CR 509.1c requirement in the declaration, without family priority. */
export function blockRequirements(state: GameState): readonly BlockRequirement[] {
  const eligible = eligibleBlockers(state);
  const attackers = singularMustBeBlockedAttackers(state).map((oid): BlockRequirement => ({
    kind: 'attacker',
    oid,
  }));
  const pairMap = new Map<string, BlockRequirement>();
  for (const attacker of allAbleAttackers(state)) {
    for (const blocker of eligible) {
      if (!canBlock(state, blocker, attacker)) continue;
      pairMap.set(pairKey(blocker, attacker), { kind: 'pair', blocker, attacker });
    }
  }
  const eligibleSet = new Set(eligible);
  const attacking = new Set(state.combat.attacks.map((attack) => attack.oid));
  for (const rule of state.turnCombatRules) {
    if (rule.rule !== 'blocksAttackerThisTurnIfAble') continue;
    if (!eligibleSet.has(rule.subject) || !attacking.has(rule.attacker)) continue;
    pairMap.set(pairKey(rule.subject, rule.attacker), {
      kind: 'pair',
      blocker: rule.subject,
      attacker: rule.attacker,
    });
  }
  const blockers = eligible
    .filter(
      (blocker) =>
        hasTurnCombatRule(state, blocker, 'blocksThisTurnIfAble') ||
        hasCombatModificationMatching(
          state,
          blocker,
          (modification) => modification.kind === 'blocksEachCombatIfAble',
        ) ||
        hasAuraModification(state, blocker, 'blocksEachCombatIfAble'),
    )
    .map((oid): BlockRequirement => ({ kind: 'blocker', oid }));
  return [...attackers, ...pairMap.values(), ...blockers];
}

/** Requirements satisfied by one complete or partial declaration. */
export function blockRequirementCoverage(
  state: GameState,
  blocks: readonly BlockDeclaration[],
  requirements: readonly BlockRequirement[],
): number {
  const attackerCounts = new Map<ObjectId, number>();
  const usedBlockers = new Set<ObjectId>();
  const usedPairs = new Set<string>();
  for (const block of blocks) {
    attackerCounts.set(block.attacker, (attackerCounts.get(block.attacker) ?? 0) + 1);
    usedBlockers.add(block.blocker);
    usedPairs.add(pairKey(block.blocker, block.attacker));
  }
  return requirements.filter((requirement) => {
    if (requirement.kind === 'pair') {
      return usedPairs.has(pairKey(requirement.blocker, requirement.attacker));
    }
    return requirement.kind === 'attacker'
      ? (attackerCounts.get(requirement.oid) ?? 0) >= blockersRequired(state, requirement.oid)
      : usedBlockers.has(requirement.oid);
  }).length;
}

interface CostFlowEdge extends FlowEdge {
  readonly cost: number;
}

function addCostEdge(
  graph: CostFlowEdge[][],
  from: number,
  to: number,
  capacity: number,
  cost: number,
): CostFlowEdge {
  const forward: CostFlowEdge = {
    to,
    reverse: graph[to]?.length ?? 0,
    capacity,
    flow: 0,
    cost,
  };
  const reverse: CostFlowEdge = {
    to: from,
    reverse: graph[from]?.length ?? 0,
    capacity: 0,
    flow: 0,
    cost: -cost,
  };
  graph[from]?.push(forward);
  graph[to]?.push(reverse);
  return forward;
}

/** Sends a fixed flow along deterministic least-cost residual paths. */
function pushMinimumCostFlow(graph: CostFlowEdge[][], source: number, sink: number, amount: number): boolean {
  let sent = 0;
  while (sent < amount) {
    const distance = Array.from({ length: graph.length }, () => Number.POSITIVE_INFINITY);
    const parents: ({ readonly from: number; readonly edge: number } | null)[] = Array.from(
      { length: graph.length },
      () => null,
    );
    distance[source] = 0;
    for (let pass = 1; pass < graph.length; pass += 1) {
      let changed = false;
      for (let from = 0; from < graph.length; from += 1) {
        const fromDistance = distance[from];
        if (fromDistance === undefined || !Number.isFinite(fromDistance)) continue;
        for (const [edgeIndex, edge] of (graph[from] ?? []).entries()) {
          if (edge.capacity - edge.flow <= 0) continue;
          const candidate = fromDistance + edge.cost;
          if (candidate >= (distance[edge.to] ?? Number.POSITIVE_INFINITY)) continue;
          distance[edge.to] = candidate;
          parents[edge.to] = { from, edge: edgeIndex };
          changed = true;
        }
      }
      if (!changed) break;
    }
    if (parents[sink] === null) return false;
    let delta = amount - sent;
    for (let cursor = sink; cursor !== source;) {
      const parent = parents[cursor];
      if (parent === null || parent === undefined) return false;
      const edge = graph[parent.from]?.[parent.edge];
      if (edge === undefined) return false;
      delta = Math.min(delta, edge.capacity - edge.flow);
      cursor = parent.from;
    }
    for (let cursor = sink; cursor !== source;) {
      const parent = parents[cursor];
      if (parent === null || parent === undefined) return false;
      const edge = graph[parent.from]?.[parent.edge];
      if (edge === undefined) return false;
      edge.flow += delta;
      const reverse = graph[edge.to]?.[edge.reverse];
      if (reverse === undefined) return false;
      reverse.flow -= delta;
      cursor = parent.from;
    }
    sent += delta;
  }
  return true;
}

interface CostedRequirementOptions {
  /** Each available blocker's legal attackers, without the pairs already declared, in attack order. */
  readonly legal: ReadonlyMap<ObjectId, readonly ObjectId[]>;
  readonly blockedMenace: ReadonlySet<ObjectId>;
  readonly forcedBlocker?: ObjectId;
  readonly forbiddenBlocker?: ObjectId;
  /** Stop once the menace quotas are met, before declaration-level validation. */
  readonly quotasOnly?: boolean;
}

interface RequirementNetwork {
  readonly graph: CostFlowEdge[][];
  readonly source: number;
  readonly blockerOffset: number;
  readonly attackerOffset: number;
  readonly sink: number;
  readonly attackers: readonly ObjectId[];
  readonly available: readonly ObjectId[];
  readonly occupiedBlockers: ReadonlySet<ObjectId>;
  readonly occupiedBlockerCounts: ReadonlyMap<ObjectId, number>;
  readonly occupiedCounts: ReadonlyMap<ObjectId, number>;
  readonly requiredBlockers: ReadonlySet<ObjectId>;
  readonly requiredAttackers: ReadonlySet<ObjectId>;
  readonly requiredPairs: ReadonlySet<string>;
  readonly pairEdges: Map<string, CostFlowEdge>;
  readonly forcedMenaceEdges: Map<ObjectId, CostFlowEdge>;
  readonly forceCost: number;
}

const pairKey = (blocker: ObjectId, attacker: ObjectId): string => `${blocker}\u0000${attacker}`;

function addBlockerSide(
  state: GameState,
  network: RequirementNetwork,
  options: CostedRequirementOptions,
): { readonly capacity: number; readonly forced: CostFlowEdge | null } | null {
  let capacity = 0;
  let forcedEdge: CostFlowEdge | null = null;
  for (const [index, blocker] of network.available.entries()) {
    if (blocker === options.forbiddenBlocker) continue;
    const legal = (options.legal.get(blocker) ?? []).filter(
      (attacker) =>
        !hasKeyword(state, attacker, 'menace') ||
        (network.occupiedCounts.get(attacker) ?? 0) >= 2 ||
        options.blockedMenace.has(attacker),
    );
    const usedCount = network.occupiedBlockerCounts.get(blocker) ?? 0;
    const used = usedCount > 0;
    const remaining = Math.max(0, blockerCapacity(state, blocker) - usedCount);
    const upper = Math.min(remaining, legal.length);
    if (options.forcedBlocker === blocker && !used && upper === 0) return null;
    if (upper === 0) continue;
    const reward = network.requiredBlockers.has(blocker) && !used ? 1 : 0;
    const forced = options.forcedBlocker === blocker && !used;
    const first = addCostEdge(
      network.graph,
      network.source,
      network.blockerOffset + index,
      1,
      -reward - (forced ? network.forceCost : 0),
    );
    if (forced) forcedEdge = first;
    if (upper > 1) addCostEdge(network.graph, network.source, network.blockerOffset + index, upper - 1, 0);
    capacity += upper;
    for (const attacker of legal) {
      const attackerIndex = network.attackers.indexOf(attacker);
      network.pairEdges.set(
        pairKey(blocker, attacker),
        addCostEdge(
          network.graph,
          network.blockerOffset + index,
          network.attackerOffset + attackerIndex,
          1,
          network.requiredPairs.has(pairKey(blocker, attacker)) ? -1 : 0,
        ),
      );
    }
  }
  return { capacity, forced: forcedEdge };
}

function addAttackerSide(
  state: GameState,
  network: RequirementNetwork,
  blockedMenace: ReadonlySet<ObjectId>,
): boolean {
  for (const [index, attacker] of network.attackers.entries()) {
    const occupiedCount = network.occupiedCounts.get(attacker) ?? 0;
    const menaceNeeded =
      hasKeyword(state, attacker, 'menace') && blockedMenace.has(attacker)
        ? Math.max(0, 2 - occupiedCount)
        : 0;
    const incoming = network.available.filter((blocker) =>
      network.pairEdges.has(pairKey(blocker, attacker)),
    ).length;
    if (menaceNeeded > incoming) return false;
    if (menaceNeeded > 0) {
      network.forcedMenaceEdges.set(
        attacker,
        addCostEdge(
          network.graph,
          network.attackerOffset + index,
          network.sink,
          menaceNeeded,
          -network.forceCost,
        ),
      );
    }
    const remaining = incoming - menaceNeeded;
    if (remaining <= 0) continue;
    const rewarded =
      !hasKeyword(state, attacker, 'menace') &&
      network.requiredAttackers.has(attacker) &&
      occupiedCount === 0;
    addCostEdge(
      network.graph,
      network.attackerOffset + index,
      network.sink,
      rewarded ? 1 : remaining,
      rewarded ? -1 : 0,
    );
    if (rewarded && remaining > 1) {
      addCostEdge(network.graph, network.attackerOffset + index, network.sink, remaining - 1, 0);
    }
  }
  return true;
}

function assignedBlocks(network: RequirementNetwork): readonly BlockDeclaration[] {
  return network.available.flatMap((blocker) =>
    network.attackers
      .filter((attacker) => (network.pairEdges.get(pairKey(blocker, attacker))?.flow ?? 0) > 0)
      .map((attacker) => ({ blocker, attacker })),
  );
}

/** Best vertex-reward block assignment for one all-or-nothing menace choice. */
function costedRequirementFlow(
  state: GameState,
  requirements: readonly BlockRequirement[],
  available: readonly ObjectId[],
  occupied: readonly BlockDeclaration[],
  options: CostedRequirementOptions,
): readonly BlockDeclaration[] | null {
  const attackers = state.combat.attacks.map((attack) => attack.oid);
  const occupiedBlockers = new Set(occupied.map((block) => block.blocker));
  const occupiedBlockerCounts = new Map<ObjectId, number>();
  const occupiedCounts = new Map<ObjectId, number>();
  for (const block of occupied) {
    occupiedBlockerCounts.set(block.blocker, (occupiedBlockerCounts.get(block.blocker) ?? 0) + 1);
    occupiedCounts.set(block.attacker, (occupiedCounts.get(block.attacker) ?? 0) + 1);
  }
  const requiredBlockers = new Set(
    requirements
      .filter((requirement) => requirement.kind === 'blocker')
      .map((requirement) => requirement.oid),
  );
  const requiredAttackers = new Set(
    requirements
      .filter((requirement) => requirement.kind === 'attacker')
      .map((requirement) => requirement.oid),
  );
  const requiredPairs = new Set(
    requirements
      .filter((requirement) => requirement.kind === 'pair')
      .map((requirement) => pairKey(requirement.blocker, requirement.attacker)),
  );

  const source = 0;
  const blockerOffset = 1;
  const attackerOffset = blockerOffset + available.length;
  const sink = attackerOffset + attackers.length;
  const network: RequirementNetwork = {
    graph: Array.from({ length: sink + 1 }, () => []),
    source,
    blockerOffset,
    attackerOffset,
    sink,
    attackers,
    available,
    occupiedBlockers,
    occupiedBlockerCounts,
    occupiedCounts,
    requiredBlockers,
    requiredAttackers,
    requiredPairs,
    pairEdges: new Map(),
    forcedMenaceEdges: new Map(),
    forceCost: requirements.length + available.length + attackers.length + 1,
  };
  const blockerSide = addBlockerSide(state, network, options);
  if (blockerSide === null) return null;
  if (
    options.forcedBlocker !== undefined &&
    !occupiedBlockers.has(options.forcedBlocker) &&
    blockerSide.forced === null
  ) {
    return null;
  }
  if (!addAttackerSide(state, network, options.blockedMenace)) return null;
  addCostEdge(network.graph, source, sink, blockerSide.capacity, 0);
  if (!pushMinimumCostFlow(network.graph, source, sink, blockerSide.capacity)) return null;
  if ((blockerSide.forced?.flow ?? 1) < 1) return null;
  for (const attacker of options.blockedMenace) {
    const needed = Math.max(0, 2 - (occupiedCounts.get(attacker) ?? 0));
    const supplied = network.forcedMenaceEdges.get(attacker)?.flow ?? 0;
    if (supplied < needed) return null;
  }
  const completed = [...occupied, ...assignedBlocks(network)];
  if (options.quotasOnly === true) return completed;
  return validateBlocks(state, opponentOf(state.turn.active), completed) === null ? completed : null;
}

function betterRequirementSolution(
  candidate: RequirementSolution | null,
  current: RequirementSolution | null,
): RequirementSolution | null {
  if (candidate === null) return current;
  if (current === null || candidate.coverage > current.coverage) return candidate;
  if (candidate.coverage < current.coverage) return current;
  const key = (solution: RequirementSolution): string =>
    solution.blocks.map((block) => `${block.blocker}:${block.attacker}`).join('|');
  return key(candidate) < key(current) ? candidate : current;
}

function solveMenaceChoice(
  state: GameState,
  requirements: readonly BlockRequirement[],
  available: readonly ObjectId[],
  occupied: readonly BlockDeclaration[],
  legal: ReadonlyMap<ObjectId, readonly ObjectId[]>,
  blockedMenace: ReadonlySet<ObjectId>,
): RequirementSolution | null {
  const solve = (forcedBlocker?: ObjectId, forbiddenBlocker?: ObjectId): RequirementSolution | null => {
    const blocks = costedRequirementFlow(state, requirements, available, occupied, {
      legal,
      blockedMenace,
      ...(forcedBlocker === undefined ? {} : { forcedBlocker }),
      ...(forbiddenBlocker === undefined ? {} : { forbiddenBlocker }),
    });
    return blocks === null
      ? null
      : { coverage: blockRequirementCoverage(state, blocks, requirements), blocks };
  };
  let best = solve();
  if (best !== null) return best;
  for (const blocker of available) best = betterRequirementSolution(solve(blocker), best);
  for (const blocker of available) best = betterRequirementSolution(solve(undefined, blocker), best);
  return best;
}

interface MenaceChoiceGroup {
  readonly members: readonly ObjectId[];
  readonly required: boolean;
}

function menacePairKey(left: number, right: number): string {
  return left < right ? `${String(left)}:${String(right)}` : `${String(right)}:${String(left)}`;
}

function incompatibleMenaceGroups(
  state: GameState,
  groups: readonly MenaceChoiceGroup[],
  available: readonly ObjectId[],
  occupied: readonly BlockDeclaration[],
  legal: ReadonlyMap<ObjectId, readonly ObjectId[]>,
): ReadonlySet<string> {
  const incompatible = new Set<string>();
  for (let leftIndex = 0; leftIndex < groups.length; leftIndex += 1) {
    const left = groups[leftIndex]?.members[0];
    if (left === undefined) continue;
    const firstRight = groups[leftIndex]?.members[1];
    const candidates = [
      ...(firstRight === undefined ? [] : [{ index: leftIndex, attacker: firstRight }]),
      ...groups.slice(leftIndex + 1).flatMap((group, offset) => {
        const attacker = group.members[0];
        return attacker === undefined ? [] : [{ index: leftIndex + offset + 1, attacker }];
      }),
    ];
    for (const right of candidates) {
      const blocks = costedRequirementFlow(state, [], available, occupied, {
        legal,
        blockedMenace: new Set([left, right.attacker]),
      });
      if (blocks === null) incompatible.add(menacePairKey(leftIndex, right.index));
    }
  }
  return incompatible;
}

interface RelaxationContext {
  readonly state: GameState;
  readonly available: readonly ObjectId[];
  readonly attackers: readonly ObjectId[];
  /** Each available blocker's legal attackers, without the pairs already declared. */
  readonly legal: ReadonlyMap<ObjectId, readonly ObjectId[]>;
  readonly occupiedBlockers: ReadonlySet<ObjectId>;
  readonly occupiedBlockerCounts: ReadonlyMap<ObjectId, number>;
  readonly occupiedCounts: ReadonlyMap<ObjectId, number>;
  readonly requiredAttackers: ReadonlySet<ObjectId>;
  readonly requiredBlockers: ReadonlySet<ObjectId>;
  /** Eligible all-able (blocker, attacker) pairs, as `pairKey` strings. */
  readonly requiredPairs: ReadonlySet<string>;
  /** Requirements the declared pairs already satisfy. */
  readonly satisfied: number;
}

function unionRoot(parents: number[], node: number): number {
  let root = node;
  while (parents[root] !== root) root = parents[root] ?? root;
  return root;
}

/**
 * An upper bound on the coverage of every declaration whose blocked menace
 * attackers all lie in `allowedMenace`.
 *
 * The relaxation keeps each blocker's capacity and each legal pair, and drops
 * menace's lower quota, the forced menace choices and the cohort restrictions.
 * An unsatisfied requirement earns its point on its first unit (a blocker, an
 * ordinary attacker) or half a point on each of the two units a menace attacker
 * needs. All-able pairs earn their point on their own pair edge. Every legal
 * declaration is an integral flow of that network earning at
 * least its coverage, so the maximum-reward flow bounds it; coverage is an
 * integer within each connected component, so each component's share rounds
 * down on its own. Rewards are doubled to stay integral. Pairs that can earn
 * nothing are left out, which changes no maximum and splits components further.
 */
function relaxedCoverageBound(context: RelaxationContext, allowedMenace: ReadonlySet<ObjectId>): number {
  const { state, available, attackers, occupiedBlockers, occupiedBlockerCounts, occupiedCounts } = context;
  const need = (attacker: ObjectId): number =>
    context.requiredAttackers.has(attacker)
      ? Math.max(0, blockersRequired(state, attacker) - (occupiedCounts.get(attacker) ?? 0))
      : 0;
  const blockable = (attacker: ObjectId): boolean =>
    !hasKeyword(state, attacker, 'menace') ||
    (occupiedCounts.get(attacker) ?? 0) >= 2 ||
    allowedMenace.has(attacker);
  const earns = (blocker: ObjectId): boolean =>
    context.requiredBlockers.has(blocker) && !occupiedBlockers.has(blocker);
  const source = 0;
  const attackerOffset = 1 + available.length;
  const sink = attackerOffset + attackers.length;
  const graph: CostFlowEdge[][] = Array.from({ length: sink + 1 }, () => []);
  const parents = Array.from({ length: sink + 1 }, (_, node) => node);
  const incoming = attackers.map(() => 0);
  const rewards: { readonly node: number; readonly edge: CostFlowEdge }[] = [];
  let capacity = 0;
  for (const [index, blocker] of available.entries()) {
    const node = 1 + index;
    const pairs = (context.legal.get(blocker) ?? []).filter(
      (attacker) =>
        blockable(attacker) &&
        (earns(blocker) || need(attacker) > 0 || context.requiredPairs.has(pairKey(blocker, attacker))),
    );
    const usedCount = occupiedBlockerCounts.get(blocker) ?? 0;
    const remaining = Math.max(0, blockerCapacity(state, blocker) - usedCount);
    const upper = Math.min(remaining, pairs.length);
    if (upper === 0) continue;
    capacity += upper;
    const reward = earns(blocker) ? 1 : 0;
    if (reward > 0) rewards.push({ node, edge: addCostEdge(graph, source, node, 1, -2) });
    if (upper > reward) addCostEdge(graph, source, node, upper - reward, 0);
    for (const attacker of pairs) {
      const attackerIndex = attackers.indexOf(attacker);
      const edge = addCostEdge(
        graph,
        node,
        attackerOffset + attackerIndex,
        1,
        context.requiredPairs.has(pairKey(blocker, attacker)) ? -2 : 0,
      );
      if (context.requiredPairs.has(pairKey(blocker, attacker))) rewards.push({ node, edge });
      incoming[attackerIndex] = (incoming[attackerIndex] ?? 0) + 1;
      parents[unionRoot(parents, node)] = unionRoot(parents, attackerOffset + attackerIndex);
    }
  }
  for (const [index, attacker] of attackers.entries()) {
    const units = incoming[index] ?? 0;
    const needed = need(attacker);
    const node = attackerOffset + index;
    const rewarded = needed > 0 && units >= needed;
    if (rewarded) rewards.push({ node, edge: addCostEdge(graph, node, sink, needed, -2 / needed) });
    const rest = rewarded ? units - needed : units;
    if (rest > 0) addCostEdge(graph, node, sink, rest, 0);
  }
  addCostEdge(graph, source, sink, capacity, 0);
  pushMinimumCostFlow(graph, source, sink, capacity);
  const earned = new Map<number, number>();
  for (const { node, edge } of rewards) {
    const root = unionRoot(parents, node);
    earned.set(root, (earned.get(root) ?? 0) - edge.cost * edge.flow);
  }
  let bound = context.satisfied;
  for (const doubled of earned.values()) bound += Math.floor(doubled / 2);
  return bound;
}

function pairwiseCompatible(
  attackers: readonly ObjectId[],
  groupOf: ReadonlyMap<ObjectId, number>,
  incompatible: ReadonlySet<string>,
): boolean {
  for (let leftIndex = 0; leftIndex < attackers.length; leftIndex += 1) {
    const left = groupOf.get(attackers[leftIndex] ?? '');
    if (left === undefined) continue;
    if (
      attackers
        .slice(leftIndex + 1)
        .some((attacker) => incompatible.has(menacePairKey(left, groupOf.get(attacker) ?? -1)))
    ) {
      return false;
    }
  }
  return true;
}

/**
 * Exact maximum across attacker-relative and blocker-relative CR 509.1c requirements.
 *
 * Complexity boundary (#119). Without menace the maximum is one min-cost flow.
 * Menace (CR 702.110b) makes an attacker's legal blocker count {0, 2, 3, ...},
 * a lower quota with the posts able to stay closed. Arulselvan, Cseh, Gross,
 * Manlove and Matuschke, "Matchings with lower quotas" (arXiv:1412.0325,
 * Algorithmica 2018) show that family APX-complete once quotas reach 3
 * (Theorem 2), but menace's degree set has a single gap of length one, which is
 * the case Cornuejols ("General factors of graphs", JCTB 1988) decides in
 * polynomial time and Dudycz and Paluch ("Optimal general matchings",
 * arXiv:1706.07418) optimize. Those algorithms are blossom-style augmenting-path
 * methods over edge weights; they do not take this solver's vertex rewards,
 * `canBlockAnyNumber` capacities or cohort restrictions without new gadgets, so
 * this function stays an exact branch and bound rather than claiming them.
 *
 * The search branches on how many members of each menace neighborhood group are
 * blocked, so its leaves are bounded by the product of (group size + 1), and
 * each node costs a constant number of Bellman-Ford min-cost flows over the
 * blocker-attacker network. Two prunes keep hostile boards far below that bound
 * without changing the answer or its tie-break: a quota-only flow refuses any
 * menace set that cannot all receive two blockers (infeasibility is monotone in
 * the set), and `relaxedCoverageBound` cuts a subtree whose relaxed maximum is
 * strictly below the incumbent. `block-requirements-hostile.test.ts` holds the
 * named budget: odd rings, chained rings and random sparse neighborhoods each
 * solve within 5s, and seeded small boards match a brute force exactly.
 */
export function maximizeBlockRequirements(
  state: GameState,
  requirements: readonly BlockRequirement[],
  available: readonly ObjectId[],
  occupied: readonly BlockDeclaration[] = [],
): RequirementSolution {
  if (requirements.length === 0 && occupied.length === 0) return { coverage: 0, blocks: [] };
  const occupiedCounts = new Map<ObjectId, number>();
  const occupiedPairs = new Set<string>();
  const occupiedBlockers = new Set<ObjectId>();
  const occupiedBlockerCounts = new Map<ObjectId, number>();
  for (const block of occupied) {
    occupiedCounts.set(block.attacker, (occupiedCounts.get(block.attacker) ?? 0) + 1);
    occupiedPairs.add(`${block.blocker}\u0000${block.attacker}`);
    occupiedBlockers.add(block.blocker);
    occupiedBlockerCounts.set(block.blocker, (occupiedBlockerCounts.get(block.blocker) ?? 0) + 1);
  }
  const fallback = (): RequirementSolution => ({
    coverage: blockRequirementCoverage(state, occupied, requirements),
    blocks: occupied,
  });
  const requiredAttackers = new Set(
    requirements
      .filter((requirement) => requirement.kind === 'attacker')
      .map((requirement) => requirement.oid),
  );
  const allAbleAttackers = new Set(
    requirements
      .filter((requirement) => requirement.kind === 'pair')
      .map((requirement) => requirement.attacker),
  );
  const requiredMenace = new Set(
    [...requiredAttackers].filter((attacker) => hasKeyword(state, attacker, 'menace')),
  );
  const allAbleMenace = new Set(
    [...allAbleAttackers].filter((attacker) => hasKeyword(state, attacker, 'menace')),
  );
  const unmetRequiredBlockers = new Set(
    requirements
      .filter((requirement) => requirement.kind === 'blocker')
      .map((requirement) => requirement.oid)
      .filter((blocker) => !occupiedBlockers.has(blocker)),
  );
  const cohortMayMatter =
    blockCohortRestriction(state, occupied) !== null ||
    available.some(
      (blocker) =>
        cannotActAlone(state, blocker, 'block') &&
        (unmetRequiredBlockers.has(blocker) ||
          [...requiredAttackers, ...allAbleAttackers].some((attacker) => canBlock(state, blocker, attacker))),
    );
  const scoringMenace: ObjectId[] = [];
  const cohortOnlyMenace: ObjectId[] = [];
  for (const attack of state.combat.attacks) {
    const attacker = attack.oid;
    const occupiedCount = occupiedCounts.get(attacker) ?? 0;
    if (!hasKeyword(state, attacker, 'menace') || occupiedCount >= 2) continue;
    const legal = available.filter(
      (blocker) =>
        !occupiedPairs.has(`${blocker}\u0000${attacker}`) &&
        (occupiedBlockerCounts.get(blocker) ?? 0) < blockerCapacity(state, blocker) &&
        canBlock(state, blocker, attacker),
    );
    const affectsScore =
      requiredMenace.has(attacker) ||
      allAbleMenace.has(attacker) ||
      legal.some((blocker) => unmetRequiredBlockers.has(blocker));
    if (!affectsScore && !cohortMayMatter && occupiedCount === 0) continue;
    if (legal.length < 2 - occupiedCount) {
      if (occupiedCount > 0) return fallback();
      continue;
    }
    if (affectsScore || occupiedCount > 0) scoringMenace.push(attacker);
    else cohortOnlyMenace.push(attacker);
  }
  const attackers = state.combat.attacks.map((attack) => attack.oid);
  const legalPairs = new Map(
    available.map((blocker) => [
      blocker,
      attackers.filter(
        (attacker) => !occupiedPairs.has(`${blocker}\u0000${attacker}`) && canBlock(state, blocker, attacker),
      ),
    ]),
  );
  const availableCapacity = available.reduce((sum, blocker) => {
    const legal = legalPairs.get(blocker)?.length ?? 0;
    const remaining = Math.max(
      0,
      blockerCapacity(state, blocker) - (occupiedBlockerCounts.get(blocker) ?? 0),
    );
    return sum + Math.min(remaining, legal);
  }, 0);
  let fixedUpper = 0;
  const menaceNeeds: number[] = [];
  for (const requirement of requirements) {
    if (requirement.kind === 'blocker') {
      if (
        occupiedBlockers.has(requirement.oid) ||
        (available.includes(requirement.oid) &&
          attackers.some((attacker) => canBlock(state, requirement.oid, attacker)))
      ) {
        fixedUpper += 1;
      }
      continue;
    }
    // Pairs join the maximum through the pair count below, not here: one pair
    // is one point with no quota, so no per-requirement satisfiability applies.
    if (requirement.kind === 'pair') continue;
    const occupiedCount = occupiedCounts.get(requirement.oid) ?? 0;
    const needed = Math.max(0, blockersRequired(state, requirement.oid) - occupiedCount);
    if (needed === 0) {
      fixedUpper += 1;
      continue;
    }
    const legal = available.filter(
      (blocker) =>
        !occupiedPairs.has(`${blocker}\u0000${requirement.oid}`) && canBlock(state, blocker, requirement.oid),
    ).length;
    if (legal < needed) continue;
    if (hasKeyword(state, requirement.oid, 'menace')) menaceNeeds.push(needed);
    else fixedUpper += 1;
  }
  let menaceSlots = 0;
  let menaceUpper = 0;
  for (const needed of menaceNeeds.sort((left, right) => left - right)) {
    if (menaceSlots + needed > availableCapacity) break;
    menaceSlots += needed;
    menaceUpper += 1;
  }
  const coverageUpper =
    fixedUpper + menaceUpper + requirements.filter((requirement) => requirement.kind === 'pair').length;
  let best: RequirementSolution | null = null;
  const blocked = new Set<ObjectId>();
  const optionalScoringMenace = scoringMenace.filter((attacker) => {
    if ((occupiedCounts.get(attacker) ?? 0) === 0) return true;
    blocked.add(attacker);
    return false;
  });
  const grouped = new Map<string, { members: ObjectId[]; required: boolean }>();
  for (const attacker of optionalScoringMenace) {
    const legal = available.filter(
      (blocker) =>
        !occupiedPairs.has(`${blocker}\u0000${attacker}`) &&
        (occupiedBlockerCounts.get(blocker) ?? 0) < blockerCapacity(state, blocker) &&
        canBlock(state, blocker, attacker),
    );
    // Singular-required and all-able menace attackers earn differently (one
    // attacker point versus one point per pair), so they never share a group:
    // `visit` takes a group's first members as interchangeable, which holds
    // only within one earning shape and one neighborhood.
    const kind = requiredMenace.has(attacker)
      ? 'required'
      : allAbleMenace.has(attacker)
        ? 'allAble'
        : 'auxiliary';
    const key = `${kind}|${legal.join(',')}`;
    const existing = grouped.get(key);
    if (existing === undefined) grouped.set(key, { members: [attacker], required: kind !== 'auxiliary' });
    else grouped.set(key, { members: [...existing.members, attacker], required: existing.required });
  }
  const groups: readonly MenaceChoiceGroup[] = [...grouped.values()].sort(
    (left, right) => Number(right.required) - Number(left.required),
  );
  const groupOf = new Map(
    groups.flatMap((group, index) => group.members.map((attacker) => [attacker, index])),
  );
  const incompatible = incompatibleMenaceGroups(state, groups, available, occupied, legalPairs);
  const relaxation: RelaxationContext = {
    state,
    available,
    attackers,
    legal: legalPairs,
    occupiedBlockers,
    occupiedBlockerCounts,
    occupiedCounts,
    requiredAttackers,
    requiredBlockers: new Set(
      requirements
        .filter((requirement) => requirement.kind === 'blocker')
        .map((requirement) => requirement.oid),
    ),
    requiredPairs: new Set(
      requirements
        .filter((requirement) => requirement.kind === 'pair')
        .map((requirement) => pairKey(requirement.blocker, requirement.attacker)),
    ),
    satisfied: blockRequirementCoverage(state, occupied, requirements),
  };
  const reachable = (index: number): number =>
    relaxedCoverageBound(
      relaxation,
      new Set([...blocked, ...groups.slice(index).flatMap((group) => group.members), ...cohortOnlyMenace]),
    );
  const evaluate = (): void => {
    best = betterRequirementSolution(
      solveMenaceChoice(state, requirements, available, occupied, legalPairs, blocked),
      best,
    );
    for (const attacker of cohortOnlyMenace) {
      if (best !== null && best.coverage >= coverageUpper) break;
      blocked.add(attacker);
      best = betterRequirementSolution(
        solveMenaceChoice(state, requirements, available, occupied, legalPairs, blocked),
        best,
      );
      blocked.delete(attacker);
    }
  };
  const visit = (index: number, usedSlots: number): void => {
    if (best !== null && best.coverage >= coverageUpper) return;
    // Strictly below: a subtree that can only tie may still hold the earlier tie-break.
    if (best !== null && reachable(index) < best.coverage) return;
    if (index === groups.length) {
      evaluate();
      return;
    }
    const group = groups[index];
    if (group === undefined) return;
    const maximum = Math.min(group.members.length, Math.floor((availableCapacity - usedSlots) / 2));
    const counts = group.required
      ? Array.from({ length: maximum + 1 }, (_, offset) => maximum - offset)
      : Array.from({ length: maximum + 1 }, (_, count) => count);
    for (const count of counts) {
      const chosen = group.members.slice(0, count);
      if (!pairwiseCompatible([...blocked, ...chosen], groupOf, incompatible)) continue;
      for (const attacker of chosen) blocked.add(attacker);
      // Monotone: a menace set that cannot each get two blockers has no feasible superset.
      const feasible =
        count === 0 ||
        costedRequirementFlow(state, [], available, occupied, {
          legal: legalPairs,
          blockedMenace: blocked,
          quotasOnly: true,
        }) !== null;
      if (feasible) visit(index + 1, usedSlots + count * 2);
      for (const attacker of chosen) blocked.delete(attacker);
      if (best !== null && best.coverage >= coverageUpper) return;
    }
  };
  const forcedSlots = [...blocked].reduce(
    (sum, attacker) => sum + Math.max(0, 2 - (occupiedCounts.get(attacker) ?? 0)),
    0,
  );
  visit(0, forcedSlots);
  return best ?? fallback();
}

/** Whether the unasked blockers can still reach the precomputed joint maximum. */
export function blockRequirementsReachable(
  state: GameState,
  blocks: readonly BlockDeclaration[],
  requirements: readonly BlockRequirement[],
  target: number,
  later: readonly ObjectId[],
): boolean {
  const defender = opponentOf(state.turn.active);
  if (
    blockRequirementCoverage(state, blocks, requirements) >= target &&
    validateBlocks(state, defender, blocks) === null
  ) {
    return true;
  }
  const solution = maximizeBlockRequirements(state, requirements, later, blocks);
  return solution.coverage >= target && validateBlocks(state, defender, solution.blocks) === null;
}
