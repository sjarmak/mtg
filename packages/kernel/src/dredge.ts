/**
 * CR 702.52: dredge.
 *
 * "Dredge N" is a static ability that functions only while the card with dredge
 * is in a player's graveyard. As long as that player has at least N cards in
 * their library, if they would draw a card, they may instead mill N cards and
 * return this card from their graveyard to their hand (CR 702.52a).
 *
 * Because CR 121.2 performs multi-card draws one card at a time, each
 * individual draw re-checks the drawer's live graveyard and library: dredging
 * on the first draw of a multi-draw effect can mill another dredge card that
 * immediately becomes eligible for the second draw.
 */
import type { ObjectId, PlayerId } from './ids';
import type {
  DredgeContinuation,
  PendingDrawCall,
  PendingDredge,
  PendingResolutionContinuation,
} from './state';
import type { Trace } from './trace';
import { withState } from './trace';
import {
  eligibleDredgeCandidates,
  millCards,
  moveObject,
  performSingleDraw,
  prepareDrawReplacements,
} from './zones';

export type ResumeAfterDredge = (trace: Trace, continuation: PendingResolutionContinuation) => Trace;

function advanceDraws(
  trace: Trace,
  player: PlayerId | null,
  alreadyApplied: readonly string[],
  remainingDrawsForPlayer: number,
  queuedDrawCalls: readonly PendingDrawCall[],
  continuation: DredgeContinuation,
  resumeResolution?: ResumeAfterDredge,
): Trace {
  let current = trace;
  let activePlayer = player;
  let applied = alreadyApplied;
  let remaining = remainingDrawsForPlayer;
  const queue: PendingDrawCall[] = [...queuedDrawCalls];

  while (current.state.result === null) {
    if (remaining <= 0) {
      const nextCall = queue.shift();
      if (nextCall === undefined) break;
      if (nextCall.count <= 0) continue;
      if (nextCall.count > 1) {
        queue.unshift({ player: nextCall.player, count: nextCall.count - 1 });
      }
      const prepared = prepareDrawReplacements(current, nextCall.player, []);
      current = prepared.trace;
      if (current.state.result !== null || prepared.count <= 0) continue;
      activePlayer = nextCall.player;
      applied = prepared.alreadyApplied;
      remaining = prepared.count;
    }

    if (activePlayer === null) break;
    const candidates = eligibleDredgeCandidates(current.state, activePlayer);
    if (candidates.length === 0) {
      current = performSingleDraw(current, activePlayer, applied);
      remaining -= 1;
      continue;
    }

    const pending: PendingDredge = {
      player: activePlayer,
      candidates,
      alreadyApplied: applied,
      remainingDrawsForPlayer: remaining - 1,
      queuedDrawCalls: queue,
      continuation,
    };
    return withState(current, {
      ...current.state,
      turn: {
        ...current.state.turn,
        priority: null,
        awaiting: 'dredge',
        awaitingPlayer: activePlayer,
      },
      pendingDredge: pending,
    });
  }

  if (continuation.kind === 'resolution') {
    if (resumeResolution === undefined) {
      throw new Error('dredge resolution continuation requires a resume callback');
    }
    return resumeResolution(current, continuation);
  }
  return current;
}

/** Runs the draw-step turn-based draw, pausing if the active player may dredge. */
export function runDrawStepWithDredge(trace: Trace, player: PlayerId): Trace {
  return advanceDraws(trace, null, [], 0, [{ player, count: 1 }], { kind: 'drawStep' });
}

/** Runs a resolving draw sequence, pausing if any drawer may dredge. */
export function runResolutionDrawsWithDredge(
  trace: Trace,
  drawCalls: readonly PendingDrawCall[],
  continuation: PendingResolutionContinuation,
  resumeResolution: ResumeAfterDredge,
): Trace {
  return advanceDraws(
    trace,
    null,
    [],
    0,
    drawCalls,
    { kind: 'resolution', ...continuation },
    resumeResolution,
  );
}

/** Applies the player's dredge choice (normal draw when `oid === null`) and resumes remaining draws. */
export function applyDredgeChoice(
  trace: Trace,
  player: PlayerId,
  oid: ObjectId | null,
  resumeResolution: ResumeAfterDredge,
): Trace {
  const pending = trace.state.pendingDredge;
  if (pending === undefined || pending.player !== player) {
    throw new Error('applyDredgeChoice: no matching dredge decision is pending');
  }
  const { pendingDredge: _answered, ...withoutPending } = trace.state;
  let current = withState(trace, {
    ...withoutPending,
    turn: {
      ...withoutPending.turn,
      awaiting: null,
      awaitingPlayer: null,
    },
  });

  if (oid === null) {
    current = performSingleDraw(current, player, pending.alreadyApplied);
  } else {
    const chosen = pending.candidates.find((candidate) => candidate.oid === oid);
    if (chosen === undefined) {
      throw new Error('applyDredgeChoice: chosen card is not an eligible dredge candidate');
    }
    current = millCards(current, player, chosen.count);
    current = moveObject(current, chosen.oid, 'hand');
  }

  return advanceDraws(
    current,
    player,
    pending.alreadyApplied,
    pending.remainingDrawsForPlayer,
    pending.queuedDrawCalls,
    pending.continuation,
    resumeResolution,
  );
}
