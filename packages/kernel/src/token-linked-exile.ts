import type { Card } from '@mtg/dsl';
import type { ObjectId, PlayerId } from './ids';
import type { TokenLinkedExileReference } from './state';
import type { Trace } from './trace';
import { withState } from './trace';
import { lookupObject } from './object-table';
import { createToken, moveObject } from './zones';

export function exileTopWithLinkedSpirit(
  trace: Trace,
  sourceOid: ObjectId,
  controller: PlayerId,
  sourceCard: Card,
  sourceAbilityIndex: number,
): Trace {
  const oid = trace.state.players[controller].library[0];
  const card = oid === undefined ? undefined : lookupObject(trace.state.objects, oid);
  const reference: TokenLinkedExileReference = {
    id: trace.state.nextId,
    sourceOid,
    sourceCard,
    sourceAbilityIndex,
    controller,
    card: card === undefined ? null : { oid: card.oid, incarnation: (card.incarnation ?? 0) + 1 },
    tokens: [],
    triggered: false,
  };
  let current = withState(trace, {
    ...trace.state,
    nextId: trace.state.nextId + 1,
    tokenLinkedExiles: [...(trace.state.tokenLinkedExiles ?? []), reference],
  });
  if (card !== undefined) current = moveObject(current, card.oid, 'exile');
  const from = current.events.length;
  current = createToken(
    current,
    controller,
    {
      name: 'Spirit',
      power: 2,
      toughness: 2,
      colors: [],
      subtypes: ['Spirit'],
      keywords: [],
    },
    sourceCard.set.code,
  );
  const tokens = current.events.slice(from).flatMap((event) => {
    if (event.type !== 'tokenCreated') return [];
    const token = lookupObject(current.state.objects, event.oid);
    return token === undefined ? [] : [{ oid: token.oid, incarnation: token.incarnation ?? 0 }];
  });
  return withState(current, {
    ...current.state,
    tokenLinkedExiles: current.state.tokenLinkedExiles!.map((entry) =>
      entry.id === reference.id ? { ...entry, tokens } : entry,
    ),
  });
}

export function returnTokenLinkedExile(trace: Trace, reference: TokenLinkedExileReference): Trace {
  const card = reference.card === null ? undefined : lookupObject(trace.state.objects, reference.card.oid);
  if (card?.zone !== 'exile' || (card.incarnation ?? 0) !== reference.card?.incarnation) {
    const remaining = (trace.state.tokenLinkedExiles ?? []).filter((entry) => entry.id !== reference.id);
    const { tokenLinkedExiles: _expired, ...state } = trace.state;
    return withState(trace, remaining.length === 0 ? state : { ...state, tokenLinkedExiles: remaining });
  }
  return moveObject(trace, card.oid, 'hand');
}
