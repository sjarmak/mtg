/** Immutable counter placement/removal and the events those game actions expose. */
import { COUNTER_KINDS, type CounterKind } from '@mtg/dsl';
import { addCounters, counterCount, setCounterCount } from './continuous';
import type { ObjectId, PlayerId } from './ids';
import { abilitiesOf, hasCardType, isCreatureObject } from './layers';
import { staticPlayerRuleApplies, staticPlayerRuleInstances } from './player-rules';
import { applyReplacements } from './replacement';
import { removeDefenseCounters } from './siege';
import type { GameState } from './state';
import { getObject, tryObject } from './zones';
import type { Trace } from './trace';
import { emit, withState } from './trace';
import { withObjects } from './object-table';

function reportCounterTotals(trace: Trace, oid: ObjectId, kind: CounterKind): Trace {
  const object = tryObject(trace.state, oid);
  if (object === undefined) return trace;
  if (kind !== 'plusOnePlusOne' && kind !== 'minusOneMinusOne' && kind !== 'loyalty' && kind !== 'defense') {
    return trace;
  }
  return emit(trace, {
    type: 'countersChanged',
    oid,
    plusOnePlusOne: object.counters.plusOnePlusOne,
    minusOneMinusOne: object.counters.minusOneMinusOne,
    ...(kind === 'loyalty' ? { loyalty: counterCount(object.counters, 'loyalty') } : {}),
    ...(kind === 'defense' ? { defense: counterCount(object.counters, 'defense') } : {}),
  });
}

/** Put counters on a live permanent; a departed object receives nothing. */
export function placeCounters(
  trace: Trace,
  oid: ObjectId,
  kind: CounterKind,
  count: number,
  by?: PlayerId,
): Trace {
  if (!Number.isInteger(count) || count <= 0) return trace;
  const object = tryObject(trace.state, oid);
  if (object === undefined || object.zone !== 'battlefield') return trace;
  if (
    abilitiesOf(trace.state, oid).some(
      (ability) => ability.kind === 'static' && ability.modification.kind === 'cantHaveCounters',
    ) ||
    (kind === 'minusOneMinusOne' &&
      isCreatureObject(trace.state, oid) &&
      staticPlayerRuleApplies(
        trace.state,
        object.controller,
        'creaturesYouControlCantHaveMinusOneMinusOneCounters',
      ))
  ) {
    return trace;
  }
  if (
    staticPlayerRuleApplies(trace.state, object.controller, 'permanentsCantHaveCountersPutOnThem') &&
    (hasCardType(trace.state, oid, 'artifact') ||
      hasCardType(trace.state, oid, 'creature') ||
      hasCardType(trace.state, oid, 'enchantment') ||
      hasCardType(trace.state, oid, 'land'))
  ) {
    return trace;
  }
  let adjustedCount = count;
  if (kind === 'minusOneMinusOne' && isCreatureObject(trace.state, oid)) {
    const reducers = staticPlayerRuleInstances(
      trace.state,
      object.controller,
      'minusOneCountersOnYourCreaturesMinusOne',
    ).length;
    adjustedCount = Math.max(0, adjustedCount - reducers);
    if (adjustedCount <= 0) return trace;
  }
  const replacement = applyReplacements(trace.state, {
    kind: 'counterPlacement',
    oid,
    controller: object.controller,
    counter: kind,
    count: adjustedCount,
  });
  const event = replacement.event;
  if (event === null || event.kind !== 'counterPlacement' || event.count <= 0) return trace;
  const hardenedBonus =
    kind === 'plusOnePlusOne' && hasCardType(trace.state, oid, 'creature')
      ? staticPlayerRuleInstances(trace.state, object.controller, 'extraPlusOneCounterOnCreatures').length
      : 0;
  const doublingSeasonCount = staticPlayerRuleInstances(
    trace.state,
    object.controller,
    'doubleEffectCountersOnControlledPermanents',
  ).length;
  const finalCount = (event.count + hardenedBonus) * 2 ** doublingSeasonCount;
  const counters = addCounters(object.counters, kind, finalCount);
  const prevPlusOne = trace.state.turn.putPlusOneCounterOnOwnPermanentThisTurn ?? [];
  const nextTurn =
    kind === 'plusOnePlusOne' && !prevPlusOne.includes(object.controller)
      ? {
          ...trace.state.turn,
          putPlusOneCounterOnOwnPermanentThisTurn: [...prevPlusOne, object.controller],
        }
      : trace.state.turn;
  const state: GameState = {
    ...trace.state,
    turn: nextTurn,
    replacements: replacement.replacements,
    objects: withObjects(trace.state.objects, { [oid]: { ...object, counters } }),
  };
  const reported = reportCounterTotals(withState(trace, state), oid, kind);
  return emit(reported, {
    type: 'countersPlaced',
    oid,
    counter: kind,
    count: finalCount,
    by: by ?? object.controller,
  });
}

export interface CounterRemoval {
  readonly trace: Trace;
  readonly removed: number;
}

/** Remove no more counters than exist and report the actual removed quantity. */
export function removeCounters(
  trace: Trace,
  oid: ObjectId,
  kind: CounterKind,
  requested: number,
): CounterRemoval {
  if (!Number.isInteger(requested) || requested <= 0) return { trace, removed: 0 };
  const object = tryObject(trace.state, oid);
  if (object === undefined || object.zone !== 'battlefield') return { trace, removed: 0 };
  const available = counterCount(object.counters, kind);
  const removed = Math.min(available, requested);
  if (removed === 0) return { trace, removed: 0 };
  const defenseRemoval =
    kind === 'defense' && hasCardType(trace.state, oid, 'battle')
      ? removeDefenseCounters(trace.state, oid, removed)
      : null;
  const state: GameState = defenseRemoval?.state ?? {
    ...trace.state,
    objects: withObjects(trace.state.objects, {
      [oid]: {
        ...object,
        counters: setCounterCount(object.counters, kind, available - removed),
      },
    }),
  };
  const changed = emit(withState(trace, state), {
    type: 'counterRemoved',
    oid,
    counter: kind,
    count: removed,
  });
  const reported = reportCounterTotals(changed, oid, kind);
  return {
    trace: defenseRemoval?.defeated === true ? emit(reported, { type: 'battleDefeated', oid }) : reported,
    removed,
  };
}

/** CR 122.1: remove all counters of every kind from one battlefield permanent. */
export function removeAllCounters(trace: Trace, oid: ObjectId): Trace {
  const object = tryObject(trace.state, oid);
  if (object === undefined || object.zone !== 'battlefield') return trace;
  let current = trace;
  for (const kind of COUNTER_KINDS) {
    const available = counterCount(getObject(current.state, oid).counters, kind);
    if (available > 0) {
      current = removeCounters(current, oid, kind, available).trace;
    }
  }
  return current;
}

/** CR 704.5q removes opposing P/T counters simultaneously from one permanent. */
export function removeOpposedCounters(trace: Trace, oid: ObjectId): Trace {
  const object = tryObject(trace.state, oid);
  if (object === undefined || object.zone !== 'battlefield') return trace;
  const removed = Math.min(object.counters.plusOnePlusOne, object.counters.minusOneMinusOne);
  if (removed === 0) return trace;

  const counters = setCounterCount(
    setCounterCount(object.counters, 'plusOnePlusOne', object.counters.plusOnePlusOne - removed),
    'minusOneMinusOne',
    object.counters.minusOneMinusOne - removed,
  );
  const state: GameState = {
    ...trace.state,
    objects: withObjects(trace.state.objects, { [oid]: { ...object, counters } }),
  };
  const plusRemoved = emit(withState(trace, state), {
    type: 'counterRemoved',
    oid,
    counter: 'plusOnePlusOne',
    count: removed,
  });
  const minusRemoved = emit(plusRemoved, {
    type: 'counterRemoved',
    oid,
    counter: 'minusOneMinusOne',
    count: removed,
  });
  return reportCounterTotals(minusRemoved, oid, 'minusOneMinusOne');
}
