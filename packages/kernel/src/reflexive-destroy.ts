import type { Effect } from '@mtg/dsl';
import { sacrificePermanent } from './destruction';
import { tallyThrough } from './effects';
import type { ObjectId } from './ids';
import { controllerOf, isCreatureObject } from './layers';
import { applyResolutionEffects } from './scry';
import type { GameState, PendingOptionalSacrifice } from './state';
import type { Trace } from './trace';
import { withState } from './trace';
import type { PendingTrigger } from './triggers';
import { withTurn } from './turn';
import { tryObject } from './zones';

export const REFLEXIVE_DESTROY_EFFECTS: readonly Effect[] = [
  {
    kind: 'destroyPermanent',
    target: { kind: 'targetPermanent', filter: { cardTypes: ['creature', 'planeswalker'] } },
  },
];

export function optionalSacrificeCandidate(
  state: GameState,
  pending: PendingOptionalSacrifice,
  oid: ObjectId,
): boolean {
  const candidate = pending.permanents.find((item) => item.oid === oid);
  const object = tryObject(state, oid);
  return (
    candidate !== undefined &&
    object?.zone === 'battlefield' &&
    (object.incarnation ?? 0) === candidate.incarnation &&
    controllerOf(state, oid) === pending.player &&
    isCreatureObject(state, oid)
  );
}

export function awaitOptionalSacrifice(trace: Trace, pending: PendingOptionalSacrifice): Trace {
  if (pending.permanents.length === 0) return resumeOptionalSacrifice(trace, pending, []);
  return withState(trace, {
    ...withTurn(trace.state, {
      awaiting: 'optionalSacrifice',
      awaitingPlayer: pending.player,
      priority: null,
    }),
    pendingOptionalSacrifice: pending,
  });
}

function reflexiveTrigger(pending: PendingOptionalSacrifice): PendingTrigger {
  const step = pending.provenance;
  return {
    sourceOid: pending.sourceOid,
    sourceCard: pending.sourceSnapshot,
    index: step.sourceAbilityIndex ?? 0,
    controller: pending.controller,
    condition: 'reflexiveSacrifice',
    reflexiveDestroy: true,
    sourceCharacteristics: step.sourceCharacteristics ?? {
      colors: pending.sourceSnapshot.colors,
      subtypes: pending.sourceSnapshot.subtypes,
      keywords: pending.sourceSnapshot.keywords,
    },
    ...(step.sourceBattlefieldIncarnation === undefined
      ? {}
      : { sourceBattlefieldIncarnation: step.sourceBattlefieldIncarnation }),
    ...(step.sourceIncarnationAtStackCreation === undefined
      ? {}
      : { sourceIncarnationAtStackCreation: step.sourceIncarnationAtStackCreation }),
  };
}

function resumeOptionalSacrifice(
  trace: Trace,
  pending: PendingOptionalSacrifice,
  created: readonly PendingTrigger[],
): Trace {
  return applyResolutionEffects(
    trace,
    pending.sourceOid,
    pending.controller,
    pending.remaining,
    pending.x,
    pending.objectToGraveyard,
    tallyThrough(trace, 0, pending.tally),
    [...pending.deferredTriggers, ...created],
    pending.sourceCard,
    0,
  );
}

export function answerOptionalSacrifice(trace: Trace, oid: ObjectId | null): Trace {
  const pending = trace.state.pendingOptionalSacrifice;
  if (pending === undefined) throw new Error('no optional sacrifice is pending');
  const { pendingOptionalSacrifice: _answered, ...state } = trace.state;
  let current = withState(trace, withTurn(state, { awaiting: null, awaitingPlayer: null }));
  if (oid === null || !optionalSacrificeCandidate(current.state, pending, oid))
    return resumeOptionalSacrifice(current, pending, []);
  const before = tryObject(current.state, oid)!;
  current = sacrificePermanent(current, oid, pending.player);
  const after = tryObject(current.state, oid);
  const sacrificed = after?.zone !== 'battlefield' || (after.incarnation ?? 0) !== (before.incarnation ?? 0);
  return resumeOptionalSacrifice(current, pending, sacrificed ? [reflexiveTrigger(pending)] : []);
}
