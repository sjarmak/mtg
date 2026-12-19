import type { Card, KeywordAbility } from '@mtg/dsl';
import type { Action } from './actions';
import type { ObjectId, PlayerId } from './ids';
import { canPay, executePayment, planPayment } from './mana';
import type { GameObject, GameState } from './state';
import { emit, putObject, withState, type Trace } from './trace';
import { getObject, moveObject, tryObject } from './zones';

export type SuspendAbility = Extract<KeywordAbility, { kind: 'suspend' }>;

export function suspendAbilityOf(card: Card): SuspendAbility | undefined {
  const found = card.keywordAbilities?.find((ability) => ability.kind === 'suspend');
  return found?.kind === 'suspend' ? found : undefined;
}

export function isSuspended(object: GameObject): boolean {
  return (
    object.zone === 'exile' && (object.timeCounters ?? 0) > 0 && suspendAbilityOf(object.card) !== undefined
  );
}

export function suspendCostError(state: GameState, player: PlayerId, oid: ObjectId): string | null {
  const object = tryObject(state, oid);
  if (object === undefined || object.zone !== 'hand' || object.owner !== player) {
    return 'card is not in your hand';
  }
  const ability = suspendAbilityOf(object.card);
  if (ability === undefined) return 'this card has no suspend';
  return canPay(state, player, ability.cost) ? null : 'cannot pay the suspend cost';
}

export function suspendCard(trace: Trace, { player, oid }: Extract<Action, { type: 'suspendCard' }>): Trace {
  const ability = suspendAbilityOf(getObject(trace.state, oid).card);
  if (ability === undefined) throw new Error('suspendCard: card has no suspend');
  const plan = planPayment(trace.state, player, ability.cost);
  if (plan === null) throw new Error('suspendCard: cannot pay the suspend cost');
  const paid = executePayment(trace, player, ability.cost, plan);
  const exiled = moveObject(paid, oid, 'exile');
  const object = getObject(exiled.state, oid);
  return emit(withState(exiled, putObject(exiled.state, { ...object, timeCounters: ability.time })), {
    type: 'cardSuspended',
    player,
    oid,
    time: ability.time,
  });
}

export function removeTimeCounter(trace: Trace, oid: ObjectId, incarnation: number): Trace {
  const object = tryObject(trace.state, oid);
  if (object === undefined || !isSuspended(object) || (object.incarnation ?? 0) !== incarnation) return trace;
  const remaining = (object.timeCounters ?? 0) - 1;
  const { timeCounters: _removed, ...rest } = object;
  const updated = remaining > 0 ? { ...rest, timeCounters: remaining } : rest;
  return emit(withState(trace, putObject(trace.state, updated)), {
    type: 'timeCounterRemoved',
    player: object.owner,
    oid,
    remaining,
  });
}
