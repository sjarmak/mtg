/**
 * Per-step loop guard for zero-cost Equip activations (`Equip {0}`).
 *
 * CR 702.6b allows activating `Equip {0}` any number of times at sorcery speed
 * onto different creatures you control. A human player can legitimately equip a
 * creature for haste or move shroud aside before targeting, while an unbounded
 * bot — especially a random sampler or a search refinement whose evaluator
 * disagrees with greedy's host-quality weighting — can bounce a zero-cost
 * Equipment back and forth between creatures in the same main phase until the
 * driver hits its decision budget.
 *
 * The guard is deterministic per bot instance, resets on every `(turn, step)`
 * transition, and is a no-op for every action that is not a zero-cost equip:
 *  - each zero-cost Equipment may activate at most `MAX_FREE_EQUIPS_PER_STEP`
 *    times in one step;
 *  - once a zero-cost Equipment has been attached to or moved off a host in
 *    this step, it will not re-target that same host again in the same step.
 *
 * Games without `Equip {0}` never enter the guard and replay bit-identically.
 */
import { isAttachingAbility, manaValue } from '@mtg/dsl';
import type { Action, AgentView, GameState, ObjectId } from '@mtg/kernel';
import { attachmentOf, currentActivatedAbilityAt } from '@mtg/kernel';

/** Maximum free-equip activations one bot may take with one Equipment in one step. */
export const MAX_FREE_EQUIPS_PER_STEP = 2;

/** True when `option` activates a zero-mana, non-tapping Equip ability. */
export function isFreeEquipOption(state: GameState, option: Action): boolean {
  if (option.type !== 'activateAbility') return false;
  const ability = currentActivatedAbilityAt(state, option.oid, option.abilityIndex);
  if (ability === undefined || !isAttachingAbility(ability)) return false;
  return manaValue(ability.cost.mana) === 0 && !ability.cost.tapSelf;
}

export interface FreeEquipGuard {
  /** Whether this option is still permitted by the per-step free-equip bound. */
  allows(state: GameState, option: Action): boolean;
  /** Returns `view` unchanged unless a bounded-out free-equip option must be hidden. */
  filterView<TView extends AgentView>(view: TView): TView;
  /** Records a chosen action if it is a free-equip activation. */
  record(state: GameState, action: Action): void;
}

/** Creates a deterministic per-agent-instance guard for zero-cost Equip activations. */
export function createFreeEquipGuard(maxPerStep: number = MAX_FREE_EQUIPS_PER_STEP): FreeEquipGuard {
  let trackedTurn = -1;
  let trackedStep = '';
  const usesByEquipment = new Map<ObjectId, number>();
  const visitedHostsByEquipment = new Map<ObjectId, Set<ObjectId>>();

  function syncStep(state: GameState): void {
    if (state.turn.number === trackedTurn && state.turn.step === trackedStep) return;
    trackedTurn = state.turn.number;
    trackedStep = state.turn.step;
    usesByEquipment.clear();
    visitedHostsByEquipment.clear();
  }

  function allows(state: GameState, option: Action): boolean {
    if (!isFreeEquipOption(state, option)) return true;
    if (option.type !== 'activateAbility') return true;
    syncStep(state);
    const uses = usesByEquipment.get(option.oid) ?? 0;
    if (uses >= maxPerStep) return false;
    const target = option.targets[0];
    if (target?.kind === 'permanent') {
      const visited = visitedHostsByEquipment.get(option.oid);
      if (visited?.has(target.oid) === true) return false;
    }
    return true;
  }

  function filterView<TView extends AgentView>(view: TView): TView {
    if (view.decision.kind !== 'priority') return view;
    if (view.decision.options.every((option) => allows(view.state, option))) return view;
    const options = view.decision.options.filter((option) => allows(view.state, option));
    if (options.length === 0) return view;
    return {
      ...view,
      decision: {
        ...view.decision,
        options,
      },
    };
  }

  function record(state: GameState, action: Action): void {
    if (!isFreeEquipOption(state, action)) return;
    if (action.type !== 'activateAbility') return;
    syncStep(state);
    usesByEquipment.set(action.oid, (usesByEquipment.get(action.oid) ?? 0) + 1);
    let visited = visitedHostsByEquipment.get(action.oid);
    if (visited === undefined) {
      visited = new Set();
      visitedHostsByEquipment.set(action.oid, visited);
    }
    const previous = attachmentOf(state, action.oid);
    if (previous !== undefined) visited.add(previous);
    const target = action.targets[0];
    if (target?.kind === 'permanent') visited.add(target.oid);
  }

  return { allows, filterView, record };
}
