import type { Card, DelayedTokenDeparture as DelayedTokenDepartureSpec } from '@mtg/dsl';
import { destroyPermanent, sacrificePermanent } from './destruction';
import type { ObjectId, PlayerId } from './ids';
import type { DelayedTokenDeparture } from './state';
import type { Trace } from './trace';
import { withState } from './trace';
import { moveObject, tryObject } from './zones';

interface DepartureSource {
  readonly sourceOid: ObjectId;
  readonly sourceCard: Card | undefined;
  readonly sourceAbilityIndex: number;
  readonly controller: PlayerId;
}

export function scheduleTokenDeparture(
  trace: Trace,
  source: DepartureSource,
  departure: DelayedTokenDepartureSpec,
  created: readonly ObjectId[],
): Trace {
  const tokens = created.flatMap((oid) => {
    const object = tryObject(trace.state, oid);
    return object?.zone === 'battlefield' ? [{ oid, incarnation: object.incarnation ?? 0 }] : [];
  });
  if (source.sourceCard === undefined || tokens.length === 0) return trace;
  const { step, number } = trace.state.turn;
  const pastWindow =
    departure.when === 'nextEndStep'
      ? step === 'end' || step === 'cleanup'
      : step === 'endCombat' || step === 'postcombatMain' || step === 'end' || step === 'cleanup';
  const id = trace.state.nextId;
  const record: DelayedTokenDeparture = {
    id,
    sourceOid: source.sourceOid,
    sourceCard: source.sourceCard,
    sourceAbilityIndex: source.sourceAbilityIndex,
    controller: source.controller,
    tokens,
    when: departure.when,
    action: departure.action,
    dueTurn: pastWindow ? number + 1 : number,
  };
  return withState(trace, {
    ...trace.state,
    nextId: id + 1,
    delayedTokenDepartures: [...(trace.state.delayedTokenDepartures ?? []), record],
  });
}

export function resolveTokenDeparture(trace: Trace, delayed: DelayedTokenDeparture): Trace {
  let current = trace;
  for (const token of delayed.tokens) {
    const object = tryObject(current.state, token.oid);
    if (object?.zone !== 'battlefield' || (object.incarnation ?? 0) !== token.incarnation) continue;
    current =
      delayed.action === 'sacrifice'
        ? sacrificePermanent(current, token.oid, object.controller)
        : delayed.action === 'destroy'
          ? destroyPermanent(current, token.oid, 'destroyEffect')
          : delayed.action === 'returnToHand'
            ? moveObject(current, token.oid, 'hand')
            : moveObject(current, token.oid, 'exile');
  }
  return current;
}
