/**
 * What a family that pauses a resolution is handed, and what it answers.
 *
 * `applyResolutionEffects` in `scry.ts` walks a resolving instruction list and
 * stops at an effect that needs a decision. A family states that stop in its
 * own file instead of adding an `if` arm to that loop. This module is types
 * only, so a family file and `scry.ts` can both name them without a run-time
 * edge between them.
 */
import type { ObjectId, PlayerId } from '../ids';
import type { PendingResolutionEffect, ResolutionTally } from '../state';
import type { Trace } from '../trace';
import type { PendingTrigger } from '../triggers';
import type { Amount, InstantCard, SorceryCard } from '@mtg/dsl';

export interface ResolutionPauseContext {
  /** The trace as the loop holds it when it reaches this effect. */
  readonly current: Trace;
  readonly step: PendingResolutionEffect;
  readonly sourceOid: ObjectId;
  readonly controller: PlayerId;
  readonly sourceCard: InstantCard | SorceryCard | undefined;
  /** The effects after this one, which the continuation must resume. */
  readonly remaining: readonly PendingResolutionEffect[];
  readonly x: number | null;
  readonly objectToGraveyard: ObjectId | null;
  /** Evaluates a DSL `Amount` against the current resolution state. */
  readonly number?: (amount: Amount) => number;
  /** What this resolution has already done, banked at the pause. */
  readonly tally: () => ResolutionTally;
  /** Triggers raised so far, banked at the pause (see `applyResolutionEffects`). */
  readonly bankedTriggers: () => readonly PendingTrigger[];
}

/** A paused trace to return, `'continue'` to skip to the next effect, or `'apply'` to fall through to `applyEffect`. */
export type ResolutionPause = (context: ResolutionPauseContext) => Trace | 'continue' | 'apply';
