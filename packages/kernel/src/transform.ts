/**
 * CR 701.28 transform, for the closed transforming-creature subset.
 *
 * Transforming turns the same permanent to its other face. It is not a zone
 * change (CR 701.28d's "same object"), so the oid, the incarnation, counters,
 * and `moveObject` clearing `faceCard` on every zone change returns a card
 * that leaves the battlefield to its front face (CR 712.14).
 */
import {
  hasTransformBackFace,
  isTransformStaticModification,
  transformedPermanentFaceOf,
  type TriggeredAbility,
} from '@mtg/dsl';
import { refreshTransformStatics } from './abilities';
import type { ObjectId } from './ids';
import { abilitiesOf, characteristicsOf, hasSubtype } from './layers';
import { liveStaticAbilityAffects } from './live-static';
import { withObjects } from './object-table';
import { staticPlayerRuleApplies } from './player-rules';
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

function hasCantTransformStatic(state: GameState, target: ObjectId): boolean {
  for (const source of state.battlefield) {
    for (const ability of abilitiesOf(state, source)) {
      if (
        ability.kind === 'static' &&
        isTransformStaticModification(ability.modification) &&
        ability.modification.kind === 'cantTransform' &&
        liveStaticAbilityAffects(state, ability, source, target)
      ) {
        return true;
      }
    }
  }
  return false;
}

/** CR 701.28a/c: true iff this battlefield permanent is a transforming DFC and nothing prohibits transforming it. */
export function canTransformPermanent(state: GameState, oid: ObjectId, byDayNight = false): boolean {
  const object = tryObject(state, oid);
  if (object?.zone !== 'battlefield') return false;
  if (!hasTransformBackFace(object.card)) return false;
  if (!byDayNight) {
    const current = characteristicsOf(state, oid);
    if (current.keywordAbilities.some((kw) => kw.kind === 'daybound' || kw.kind === 'nightbound')) {
      return false;
    }
  }
  if (staticPlayerRuleApplies(state, object.controller, 'nonHumanWerewolvesCantTransform')) {
    const current = characteristicsOf(state, oid);
    if (current.subtypes.includes('Werewolf') && !current.subtypes.includes('Human')) return false;
  }
  return !hasCantTransformStatic(state, oid);
}

export function flippedPermanent(object: GameObject): GameObject | null {
  if (!hasTransformBackFace(object.card)) return null;
  const back = object.faceCard === undefined ? transformedPermanentFaceOf(object.card) : null;
  const { faceCard: _face, ...front } = object;
  return back === null ? front : { ...front, faceCard: back };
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
export function transformSourceOf(
  trace: Trace,
  entry: Pick<StackEntry, 'sourceIncarnationAtStackCreation' | 'sourceCard'>,
  sourceOid: ObjectId,
): Trace {
  const source = tryObject(trace.state, sourceOid);
  if (
    source?.zone !== 'battlefield' ||
    (source.incarnation ?? 0) !== (entry.sourceIncarnationAtStackCreation ?? source.incarnation ?? 0)
  ) {
    return trace;
  }
  if (!canTransformPermanent(trace.state, sourceOid)) return trace;
  const card = source.card;
  if (!hasTransformBackFace(card)) return trace;
  const from = copiableCardOf(source);
  if (entry.sourceCard !== undefined && entry.sourceCard.name !== from.name) return trace;
  const next = flippedPermanent(source);
  if (next === null) return trace;
  const transformed = withState(
    trace,
    refreshTransformStatics(
      {
        ...trace.state,
        objects: withObjects(trace.state.objects, { [sourceOid]: next }),
      },
      sourceOid,
    ),
  );
  return emit(transformed, {
    type: 'permanentTransformed',
    oid: sourceOid,
    from: from.name,
    to: copiableCardOf(next).name,
  });
}

/** CR 701.28: simultaneously transform every battlefield permanent matching any listed subtype. */
export function transformMatchingPermanents(trace: Trace, subtypes: readonly string[]): Trace {
  const candidates = trace.state.battlefield.filter(
    (oid) =>
      subtypes.some((subtype) => hasSubtype(trace.state, oid, subtype)) &&
      canTransformPermanent(trace.state, oid),
  );
  if (candidates.length === 0) return trace;
  const updates: Record<ObjectId, GameObject> = {};
  const transitions: { readonly oid: ObjectId; readonly from: string; readonly to: string }[] = [];
  for (const oid of candidates) {
    const object = tryObject(trace.state, oid);
    if (object === undefined) continue;
    const next = flippedPermanent(object);
    if (next === null) continue;
    updates[oid] = next;
    transitions.push({ oid, from: copiableCardOf(object).name, to: copiableCardOf(next).name });
  }
  if (transitions.length === 0) return trace;
  let nextState: GameState = {
    ...trace.state,
    objects: withObjects(trace.state.objects, updates),
  };
  for (const { oid } of transitions) {
    nextState = refreshTransformStatics(nextState, oid);
  }
  let current = withState(trace, nextState);
  for (const transition of transitions) {
    current = emit(current, {
      type: 'permanentTransformed',
      oid: transition.oid,
      from: transition.from,
      to: transition.to,
    });
  }
  return current;
}
