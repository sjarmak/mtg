/**
 * CR 701.28 transform, for the closed transforming-creature subset.
 *
 * Transforming turns the same permanent to its other face. It is not a zone
 * change (CR 701.28d's "same object"), so the oid, the incarnation, counters,
 * damage, attachments, tapped and summoning-sickness status all stay; only
 * `faceCard`, the active face the layer system reads first, changes. The
 * front face is the absence of `faceCard`, so a permanent that has never
 * transformed canonicalizes exactly as it did before transforming existed,
 * and `moveObject` clearing `faceCard` on every zone change returns a card
 * that leaves the battlefield to its front face (CR 712.14).
 */
import { transformedPermanentFaceOf, type TriggeredAbility } from '@mtg/dsl';
import type { ObjectId } from './ids';
import { withObjects } from './object-table';
import { copiableCardOf, type GameObject, type GameState, type StackEntry } from './state';
import { emit, withState, type Trace } from './trace';
import { tryObject } from './zones';

/** Keep front indexes stable and reserve negative keys for the other face's abilities. */
export function activationLimitKey(source: GameObject, index: number): number {
  return source.faceCard === undefined ? index : -(index + 1);
}

/** The werewolf pair's intervening-if, read off the turn that just ended. */
export function lastTurnSpellsHold(state: GameState, ability: TriggeredAbility): boolean {
  return ability.lastTurnSpells === undefined || state.turn.previousTurnSpells === ability.lastTurnSpells;
}

/**
 * Resolves "transform this creature" for the stack entry that said it.
 *
 * The source must be the battlefield incarnation that put the ability on the
 * stack, and CR 701.28f makes a second instruction from an ability that was
 * already on the stack when the permanent transformed do nothing: the face
 * named by the captured source card must still be the current one. A
 * permanent whose physical card has no back face does not transform
 * (CR 701.28c), which is also what a copy of a transforming creature is.
 */
export function transformSourceOf(trace: Trace, entry: StackEntry, sourceOid: ObjectId): Trace {
  const source = tryObject(trace.state, sourceOid);
  if (
    source?.zone !== 'battlefield' ||
    (source.incarnation ?? 0) !== (entry.sourceIncarnationAtStackCreation ?? source.incarnation ?? 0)
  ) {
    return trace;
  }
  const card = source.card;
  if (card.kind !== 'creature' || card.backFace === undefined) return trace;
  const from = copiableCardOf(source);
  if (entry.sourceCard !== undefined && entry.sourceCard.name !== from.name) return trace;
  const back = source.faceCard === undefined ? transformedPermanentFaceOf(card) : null;
  const { faceCard: _face, ...front } = source;
  const next = back === null ? front : { ...front, faceCard: back };
  const transformed = withState(trace, {
    ...trace.state,
    objects: withObjects(trace.state.objects, { [sourceOid]: next }),
  });
  return emit(transformed, {
    type: 'permanentTransformed',
    oid: sourceOid,
    from: from.name,
    to: copiableCardOf(next).name,
  });
}
