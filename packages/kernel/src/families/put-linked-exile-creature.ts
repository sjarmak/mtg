import { cardManaValue, printedCardTypes } from '@mtg/dsl';
import { continuousEffectId, type ObjectId, type PlayerId } from '../ids';
import { onlyObject } from '../continuous';
import { linkedExileMembers } from '../source-linked-exile';
import type { EffectExecution } from '../effects';
import type { GameState } from '../state';
import type { Trace } from '../trace';
import { withState } from '../trace';
import { withTurn } from '../turn';
import { moveObject, tryObject } from '../zones';
import type { ResolutionPause } from './pause';

export function linkedExileCreatureCandidates(
  state: GameState,
  sourceOid: ObjectId,
  x: number | null,
): readonly ObjectId[] {
  if (x === null) return [];
  return linkedExileMembers(state, sourceOid).filter((oid) => {
    const object = tryObject(state, oid);
    if (object === undefined || object.zone !== 'exile') return false;
    return printedCardTypes(object.card).includes('creature') && cardManaValue(object.card) === x;
  });
}

export function resolveLinkedExileCreatureChoice(
  trace: Trace,
  oid: ObjectId,
  controller: PlayerId,
  sourceOid: ObjectId,
  addSubtype: string,
): Trace {
  const before = tryObject(trace.state, oid);
  if (before?.zone !== 'exile') return trace;
  const moved = moveObject(trace, oid, 'battlefield', { controller });
  const entered = tryObject(moved.state, oid);
  if (entered?.zone !== 'battlefield') return moved;
  const timestamp = moved.state.nextId;
  return withState(moved, {
    ...moved.state,
    nextId: timestamp + 1,
    continuous: [
      ...moved.state.continuous,
      {
        id: continuousEffectId(timestamp),
        sourceOid,
        timestamp,
        duration: 'whileSubjectRemains',
        affects: onlyObject(oid),
        enabledWhile: null,
        kind: 'typeChange',
        layer: '4',
        addTypes: [],
        removeTypes: [],
        addSubtypes: [addSubtype],
        removeAllSubtypes: false,
      },
    ],
  });
}

/** Rows for `EFFECT_EXECUTION`. */
export const putLinkedExileCreatureExecution = {
  putLinkedExileCreature: {
    recheck: 'untargeted',
    apply: (effect, ctx) => {
      const candidates = linkedExileCreatureCandidates(ctx.trace.state, ctx.sourceOid, ctx.x);
      if (candidates.length === 0) return ctx.trace;
      if (candidates.length === 1) {
        return resolveLinkedExileCreatureChoice(
          ctx.trace,
          candidates[0]!,
          ctx.controller,
          ctx.sourceOid,
          effect.addSubtype,
        );
      }
      throw new Error('putLinkedExileCreature with multiple candidates must pause before apply');
    },
  },
} satisfies { readonly putLinkedExileCreature: EffectExecution<'putLinkedExileCreature'> };

/** Pause only when 2+ linked creature cards match mana value X; 0 or 1 runs synchronously. */
export const putLinkedExileCreaturePause = {
  putLinkedExileCreature: ({
    current,
    step,
    sourceOid,
    controller,
    sourceCard,
    remaining,
    x,
    objectToGraveyard,
    tally,
    bankedTriggers,
  }) => {
    if (step.effect.kind !== 'putLinkedExileCreature') return 'continue';
    const candidates = linkedExileCreatureCandidates(current.state, sourceOid, x);
    if (candidates.length === 0) return 'continue';
    if (candidates.length === 1) return 'apply';
    return withState(current, {
      ...withTurn(current.state, {
        priority: null,
        awaiting: 'linkedExileCreature',
        awaitingPlayer: controller,
      }),
      pendingLinkedExileCreature: {
        candidates,
        addSubtype: step.effect.addSubtype,
        sourceOid,
        controller,
        remaining,
        x,
        objectToGraveyard,
        tally: tally(),
        deferredTriggers: bankedTriggers(),
        ...(sourceCard === undefined ? {} : { sourceCard }),
      },
    });
  },
} satisfies { readonly putLinkedExileCreature: ResolutionPause };
