/**
 * Per-step loop guard for tap-to-untap activations.
 *
 * CR 602.2 lets a seat activate `{T}: Untap another target permanent.` as often
 * as it can pay the cost. Two such permanents (two Kiora's Followers) can untap
 * each other forever: `activationValue` credits the untap at `tapValue +
 * boardCreatureValue(target)` while the source's own tap costs only
 * `tapPaymentValueShare` (0.25) of the same scale, so each swap of which one is
 * tapped nets positive and an unbounded bot returns to the same position until
 * the driver hits its decision budget.
 *
 * The guard is deterministic per bot instance, resets on every `(turn, step)`
 * transition, and is a no-op for every action that is not a zero-mana, tap-self
 * activation whose effect untaps a permanent:
 *  - each source may activate such an ability at most `MAX_TAP_UNTAPS_PER_STEP`
 *    times in one step;
 *  - once a source has untapped a given permanent in this step it will not
 *    untap that same permanent again in the same step.
 *
 * Games without a tap-to-untap ability never enter the guard and replay
 * bit-identically.
 */
import { effectsForActivatedAbility, manaValue } from '@mtg/dsl';
import type { Action, AgentView, GameState, ObjectId } from '@mtg/kernel';
import { currentActivatedAbilityAt } from '@mtg/kernel';

/** Maximum tap-to-untap activations one source may take in one step. */
export const MAX_TAP_UNTAPS_PER_STEP = 2;

/** True when `option` activates a zero-mana, tap-self ability that untaps a permanent. */
export function isTapUntapOption(state: GameState, option: Action): boolean {
  if (option.type !== 'activateAbility') return false;
  const ability = currentActivatedAbilityAt(state, option.oid, option.abilityIndex);
  if (ability === undefined || ability.cost.tapSelf !== true) return false;
  if (manaValue(ability.cost.mana) !== 0) return false;
  return effectsForActivatedAbility(ability, option.mode ?? null).some(
    (effect) => effect.kind === 'untapPermanent' || effect.kind === 'untapPermanents',
  );
}

export interface TapUntapGuard {
  /** Whether this option is still permitted by the per-step tap-untap bound. */
  allows(state: GameState, option: Action): boolean;
  /** Returns `view` unchanged unless a bounded-out tap-untap option must be hidden. */
  filterView<TView extends AgentView>(view: TView): TView;
  /** Records a chosen action if it is a tap-untap activation. */
  record(state: GameState, action: Action): void;
}

/** Creates a deterministic per-agent-instance guard for tap-to-untap activations. */
export function createTapUntapGuard(maxPerStep: number = MAX_TAP_UNTAPS_PER_STEP): TapUntapGuard {
  let trackedTurn = -1;
  let trackedStep = '';
  const usesBySource = new Map<string, number>();
  const visitedTargetsBySource = new Map<string, Set<ObjectId>>();

  function syncStep(state: GameState): void {
    if (state.turn.number === trackedTurn && state.turn.step === trackedStep) return;
    trackedTurn = state.turn.number;
    trackedStep = state.turn.step;
    usesBySource.clear();
    visitedTargetsBySource.clear();
  }

  function sourceKey(option: Extract<Action, { type: 'activateAbility' }>): string {
    return `${option.oid}:${String(option.abilityIndex)}`;
  }

  function allows(state: GameState, option: Action): boolean {
    if (!isTapUntapOption(state, option)) return true;
    if (option.type !== 'activateAbility') return true;
    syncStep(state);
    const key = sourceKey(option);
    if ((usesBySource.get(key) ?? 0) >= maxPerStep) return false;
    const visited = visitedTargetsBySource.get(key);
    if (visited === undefined) return true;
    return !option.targets.some(
      (target) => target !== null && target.kind === 'permanent' && visited.has(target.oid),
    );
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
    if (!isTapUntapOption(state, action)) return;
    if (action.type !== 'activateAbility') return;
    syncStep(state);
    const key = sourceKey(action);
    usesBySource.set(key, (usesBySource.get(key) ?? 0) + 1);
    let visited = visitedTargetsBySource.get(key);
    if (visited === undefined) {
      visited = new Set();
      visitedTargetsBySource.set(key, visited);
    }
    for (const target of action.targets) {
      if (target !== null && target.kind === 'permanent') visited.add(target.oid);
    }
  }

  return { allows, filterView, record };
}
