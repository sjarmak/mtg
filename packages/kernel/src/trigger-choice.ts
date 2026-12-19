/**
 * The two decisions a triggered ability can owe: its targets, and its "you may".
 *
 * CR 603.3d chooses a triggered ability's targets at the moment it is *put on
 * the stack*, and CR 603.3b's "you may" is answered as it *resolves*. They are
 * two questions at two different moments in one ability's life, so they are two
 * `AwaitKind`s and two `Decision` variants rather than one of each with a phase
 * field — an ability can owe the first, be responded to, lose its target, and
 * never reach the second.
 *
 * ## Why the state carries no new field
 *
 * Both questions are derived from the stack rather than recorded on it. An
 * ability entry that still owes targets is one whose printed trigger chooses
 * some and whose `targets` list is empty, because a trigger is pushed with an
 * empty list (`triggers.ts`) and answering fills it to one slot per effect. An
 * ability that owes a yes/no resolution choice is identified from the trigger
 * on top of the stack. For an ordinary "you may", accepting resolves it and
 * declining removes it. Faerie Impostor uses the same answer surface for its
 * optional return cost: accepting continues to the creature choice, while
 * declining resolves the printed sacrifice. In either case, "answered" is
 * never a state anything has to store.
 *
 * That is worth the indirection. A field on `StackEntry` would land in
 * `stateFingerprint`, in every replay snapshot, and in `@mtg/ui`'s strict
 * `StackEntrySchema`, which means every recorded game would have to be
 * re-recorded to say "this trigger was never optional". Deriving it costs a
 * lookup and changes no bytes anywhere.
 *
 * ## Order
 *
 * Targets are answered bottom-up, which is the order the abilities were put on
 * the stack, which is APNAP (`apnapOrder` in `triggers.ts`). CR 603.3b puts the
 * active player's triggers on the stack first and chooses each one's targets as
 * it goes, so answering the bottom-most unanswered entry first is that sequence
 * read back off the stack.
 */
import type { Effect, ExertOnAttackAbility, StateTriggeredAbility, TriggeredAbility } from '@mtg/dsl';
import {
  effectChoosesTarget,
  effectsForTriggeredAbility,
  hasTarget,
  isModalTriggeredAbility,
  isGuildFeudAbility,
  isReturnOwnedCreatureUnlessOpponentPaysLifeAbility,
  isMultipleTargetSpec,
  isOptionalTrigger,
  isReturnAnotherCreatureOrSacrificeSelfAbility,
  triggerChoosesTargets,
} from '@mtg/dsl';
import { stackedAbilityAt, stackEntryTargetingController } from './abilities';
import type { ObjectId } from './ids';
import { allocationTotal, pluralTargetMinimum } from './plural-targets';
import type { GameState, StackEntry, Target } from './state';
import {
  everySlotHasAChoice,
  multipleTargetCandidates,
  targetChoicesForEffects,
  targetSlotEffect,
} from './target-choices';
import type { Trace } from './trace';
import { multiTargetIncarnationsOf, targetIncarnationsOf } from './target-incarnations';
import { emit, withState } from './trace';
import { lookupObject } from './object-table';
import { REFLEXIVE_DESTROY_EFFECTS } from './reflexive-destroy';

/** Synthetic single-creature targeting spec for CR 702.55a Haunt triggers. */
export const HAUNT_TARGET_EFFECTS: readonly Effect[] = [
  { kind: 'tapPermanent', target: { kind: 'targetCreature' } },
];

/**
 * One stack entry, the printed trigger it came from, and the permanent that
 * printed it.
 *
 * The source rides along rather than being read back out of `entry.ability`,
 * which is nullable for the spells this record can never be built from. Every
 * consumer wants all three.
 */
export interface TriggerOnStack {
  readonly entry: StackEntry;
  readonly ability: TriggeredAbility | StateTriggeredAbility | ExertOnAttackAbility | null;
  readonly source: ObjectId;
  /** Index into the source card values retained by the stack entry. */
  readonly index: number;
  /**
   * The effects this entry will resolve: the printed list, or the chosen
   * mode's list for a modal trigger, and none while that mode is still owed
   * (mtg-lab #145). Every caller that aims or resolves a trigger reads this
   * rather than `ability.effects`.
   */
  readonly effects: readonly Effect[];
}

/**
 * The printed triggered ability behind a stack entry, or `null` when the entry
 * is not one.
 *
 * Total rather than a cast: the entry may be a spell, an activated ability, or
 * a trigger whose source has left the battlefield. CR 608.2 still resolves that
 * last one — the stack entry retains the source card values from the firing
 * incarnation — so the `null` here is "this is not a trigger", never "the source
 * is gone".
 */
export function triggerOf(state: GameState, entry: StackEntry): TriggerOnStack | null {
  const ability = entry.ability;
  if (ability === null) return null;
  if (entry.reflexiveDestroy === true)
    return {
      entry,
      ability: null,
      source: ability.sourceOid,
      index: ability.index,
      effects: REFLEXIVE_DESTROY_EFFECTS,
    };
  if (entry.haunt !== undefined)
    return {
      entry,
      ability: null,
      source: ability.sourceOid,
      index: ability.index,
      effects: HAUNT_TARGET_EFFECTS,
    };
  if (entry.soulshift !== undefined)
    return {
      entry,
      ability: null,
      source: ability.sourceOid,
      index: ability.index,
      effects: [
        {
          kind: 'returnFromGraveyard',
          destination: 'hand',
          target: {
            kind: 'targetCardInYourGraveyard',
            filter: { subtypes: ['Spirit'], maxManaValue: entry.soulshift.count },
          },
        },
      ],
    };
  if (entry.mentor !== undefined)
    return {
      entry,
      ability: null,
      source: ability.sourceOid,
      index: ability.index,
      effects: [
        {
          kind: 'putCounters',
          counter: 'plusOnePlusOne',
          count: 1,
          target: {
            kind: 'targetCreature',
            excludeSource: true,
            filter: { combat: 'attacking', maxPower: entry.mentor.maxPower },
          },
        },
      ],
    };
  if (entry.graftEntered !== undefined)
    return {
      entry,
      ability: null,
      source: ability.sourceOid,
      index: ability.index,
      effects: [],
    };
  if (entry.stonehewer !== undefined) {
    return {
      entry,
      ability: null,
      source: ability.sourceOid,
      index: ability.index,
      effects: [],
    };
  }
  const printed = stackedAbilityAt(state, entry);
  if (printed === undefined) return null;
  if (printed.kind === 'exertOnAttack') {
    if (printed.effects.length === 0) return null;
    return {
      entry,
      ability: printed,
      source: ability.sourceOid,
      index: ability.index,
      effects: printed.effects,
    };
  }
  if (printed.kind !== 'triggered' && printed.kind !== 'stateTriggered') return null;
  return {
    entry,
    ability: printed,
    source: ability.sourceOid,
    index: ability.index,
    effects: effectsForTriggeredAbility(printed, entry.mode),
  };
}

/** The same lookup by the ability object's own id, for a caller holding one. */
export function triggerOnStack(state: GameState, oid: ObjectId): TriggerOnStack | null {
  const entry = state.stack.find((item) => item.oid === oid);
  return entry === undefined ? null : triggerOf(state, entry);
}

/**
 * Every trigger on the stack that still owes its targets, bottom first.
 *
 * Two callers want different elements of this list, and they shared one
 * function that returned the first. `triggerAwaitingTargets` wants the trigger
 * to ask about, which is the first; CR 603.3d's removal pass wants the first
 * that cannot be aimed at all, which is not. Collapsing the two made the
 * removal pass stop at any trigger it found aimable and leave a later
 * unaimable one on the stack, where it became a question with no legal answer.
 *
 * "Still owes" is a length comparison rather than "has nothing written", because
 * a trigger may be aimed one slot at a time. `triggerTargetsDecision` lists the
 * whole target product when it fits under the enumeration cap and asks for one
 * slot at a time when it does not, so a stack entry can legitimately carry a
 * prefix. A fully aimed trigger carries one entry per effect — `validateTriggerTargets`
 * refuses anything longer and `chooseTriggerTargets` writes nothing shorter than
 * what it was handed — so the settled length is the whole of the marker.
 */
function triggersAwaitingTargets(state: GameState): readonly TriggerOnStack[] {
  const awaiting: TriggerOnStack[] = [];
  for (const entry of state.stack) {
    const pending = triggerOf(state, entry);
    if (pending === null) continue;
    const choosesTargets =
      (pending.ability === null ||
      (pending.ability.kind !== 'exertOnAttack' && isModalTriggeredAbility(pending.ability))
        ? pending.effects.some((effect) => effectChoosesTarget(effect))
        : triggerChoosesTargets(pending.ability)) ||
      pending.effects.some(
        (effect) => effect.kind === 'flipCoin' && effectChoosesTarget(targetSlotEffect(effect)),
      );
    if (!choosesTargets) continue;
    const targetSlots =
      pending.ability !== null &&
      (isGuildFeudAbility(pending.ability) ||
        isReturnOwnedCreatureUnlessOpponentPaysLifeAbility(pending.ability))
        ? 1
        : pending.effects.length;
    if (entry.targets.length >= targetSlots) continue;
    awaiting.push(pending);
  }
  return awaiting;
}

/**
 * The trigger that owes its targets, closest to the bottom of the stack, or
 * `null` when none does.
 */
export function triggerAwaitingTargets(state: GameState): TriggerOnStack | null {
  return triggersAwaitingTargets(state)[0] ?? null;
}

/**
 * Every modal trigger on the stack whose mode is still owed, bottom first
 * (mtg-lab #145). Derived like the target question: a modal trigger is pushed
 * with `mode: null`, and answering writes the index.
 */
function triggersAwaitingMode(state: GameState): readonly TriggerOnStack[] {
  return state.stack.flatMap((entry) => {
    const pending = triggerOf(state, entry);
    return pending !== null &&
      pending.ability !== null &&
      pending.ability.kind !== 'exertOnAttack' &&
      isModalTriggeredAbility(pending.ability) &&
      entry.mode === null
      ? [pending]
      : [];
  });
}

/** The modal trigger that owes its mode, closest to the bottom of the stack. */
export function triggerAwaitingMode(state: GameState): TriggerOnStack | null {
  return triggersAwaitingMode(state)[0] ?? null;
}

/**
 * The printed modes of a modal trigger that can be chosen: CR 700.2a lets a
 * player choose a mode only if every target it needs has a legal choice.
 */
export function legalTriggerModes(state: GameState, pending: TriggerOnStack): readonly number[] {
  if (
    pending.ability === null ||
    pending.ability.kind === 'exertOnAttack' ||
    !isModalTriggeredAbility(pending.ability)
  )
    return [];
  if (pending.ability.modeRange !== undefined) {
    const range = pending.ability.modeRange;
    const modes = pending.ability.modes;
    const legal: number[] = [];
    for (let mask = 0; mask < 2 ** modes.length; mask += 1) {
      const selected = modes.filter((_, index) => (mask & (1 << index)) !== 0);
      if (selected.length < range.min || selected.length > range.max) continue;
      const combined = selected.flatMap((entry) => entry.effects);
      if (combined.length === 0 || triggerHasLegalTargets(state, { ...pending, effects: combined })) {
        legal.push(mask);
      }
    }
    return legal;
  }
  const alreadyChosen =
    pending.ability.chooseOneNotYetChosen === true
      ? (lookupObject(state.objects, pending.source)?.chosenTriggerModes?.[pending.index] ?? [])
      : [];
  return pending.ability.modes.flatMap((mode, index) =>
    !alreadyChosen.includes(index) && triggerHasLegalTargets(state, { ...pending, effects: mode.effects })
      ? [index]
      : [],
  );
}

/**
 * Which trigger question comes first: the bottom-most entry owing either its
 * mode or its targets, because CR 603.3c and 603.3d answer both for one
 * ability before the next one is put on the stack.
 */
export function triggerQuestion(
  state: GameState,
): { readonly kind: 'triggerMode' | 'triggerTargets'; readonly pending: TriggerOnStack } | null {
  const mode = triggerAwaitingMode(state);
  const targets = triggerAwaitingTargets(state);
  if (mode === null) return targets === null ? null : { kind: 'triggerTargets', pending: targets };
  if (targets === null) return { kind: 'triggerMode', pending: mode };
  const at = (pending: TriggerOnStack): number => state.stack.indexOf(pending.entry);
  return at(mode) < at(targets)
    ? { kind: 'triggerMode', pending: mode }
    : { kind: 'triggerTargets', pending: targets };
}

/**
 * The optional trigger on top of the stack, or `null` when the top is anything
 * else.
 *
 * Only the top, because this question is asked *by* resolution: CR 608.2 begins
 * with the topmost object and nothing below it is resolving yet.
 */
export function optionalTriggerOnTop(state: GameState): TriggerOnStack | null {
  const entry = state.stack[state.stack.length - 1];
  if (entry === undefined) return null;
  const pending = triggerOf(state, entry);
  return pending !== null &&
    (pending.entry.graftEntered !== undefined ||
      (pending.ability !== null &&
        (isOptionalTrigger(pending.ability) ||
          (pending.ability.kind === 'exertOnAttack' && pending.ability.optionalTrigger === 'you') ||
          isReturnAnotherCreatureOrSacrificeSelfAbility(pending.ability))))
    ? pending
    : null;
}

/**
 * Every target space a trigger that owes one chooses from, parallel to its
 * printed effects.
 *
 * `targetChoicesForEffects` is the same enumeration a cast and an activation
 * run through, so a trigger cannot aim `destroyPermanent` somewhere a spell
 * could not.
 */
export function triggerTargetChoices(
  state: GameState,
  pending: TriggerOnStack,
): readonly (readonly (Target | null)[])[] {
  if (
    pending.ability !== null &&
    (isGuildFeudAbility(pending.ability) ||
      isReturnOwnedCreatureUnlessOpponentPaysLifeAbility(pending.ability))
  ) {
    return targetChoicesForEffects(
      state,
      [{ kind: 'revealHand', target: { kind: 'targetOpponent' } }],
      stackEntryTargetingController(state, pending.entry),
      lookupObject(state.objects, pending.source)?.zone === 'battlefield'
        ? pending.source
        : (pending.entry.sourceCharacteristics ?? pending.source),
    );
  }
  return targetChoicesForEffects(
    state,
    pending.effects,
    stackEntryTargetingController(state, pending.entry),
    lookupObject(state.objects, pending.source)?.zone === 'battlefield'
      ? pending.source
      : (pending.entry.sourceCharacteristics ?? pending.source),
    pending.source,
  );
}

/**
 * True when every target slot this trigger needs still has something to aim at.
 *
 * CR 603.3d: a triggered ability that cannot choose legal targets is removed
 * from the stack. That is not CR 608.2b's fizzle, which is about targets that
 * were legal when they were chosen and are not any more, and the two are
 * reported by two different events for exactly that reason.
 */
export function triggerHasLegalTargets(state: GameState, pending: TriggerOnStack): boolean {
  const source =
    lookupObject(state.objects, pending.source)?.zone === 'battlefield'
      ? pending.source
      : (pending.entry.sourceCharacteristics ?? pending.source);
  for (const effect of pending.effects) {
    if (!hasTarget(effect) || !isMultipleTargetSpec(effect.target)) continue;
    if (effect.kind === 'dealDamage' && effect.division?.kind === 'asYouChoose') {
      const total = allocationTotal(effect, pending.entry.x);
      if (total === null || pluralTargetMinimum(effect, pending.entry.x) > total) {
        return false;
      }
    }
    if (
      multipleTargetCandidates(state, effect, stackEntryTargetingController(state, pending.entry), source)
        .length < pluralTargetMinimum(effect, pending.entry.x)
    ) {
      return false;
    }
  }
  return everySlotHasAChoice(triggerTargetChoices(state, pending));
}

/**
 * Removes every just-triggered ability that has no legal target (CR 603.3d).
 *
 * Runs immediately after the triggers are put on the stack and before anybody is
 * asked anything, so an ability with nowhere to point never becomes a question.
 * A `triggerRemoved` event says so, because the alternative is a log in which a
 * printed trigger simply never happened.
 *
 * Scanning the whole stack rather than the entries just pushed is deliberate and
 * costs nothing: an entry that has already answered carries its targets, so the
 * pass cannot reach an older one and is idempotent.
 *
 * Every trigger that owes targets is checked, not the bottom one alone. One
 * aimable trigger used to end the pass, which is right only when a stack holds
 * at most one trigger owing targets. Two attackers with `selfAttacks` triggers
 * broke it in the flagship: the one aimed at `targetCreature` could point at an
 * attacker and ended the walk, and the one aimed at
 * `targetCreatureDefendingPlayerControls` stayed on a stack whose defending
 * player controlled nothing, so the greedy bot was handed an empty option list
 * and threw inside a sim worker.
 */
export function removeTriggersWithoutTargets(trace: Trace): Trace {
  let current = trace;
  for (;;) {
    const state = current.state;
    const doomed =
      triggersAwaitingTargets(state).find((pending) => !triggerHasLegalTargets(state, pending)) ??
      triggersAwaitingMode(state).find((pending) => legalTriggerModes(state, pending).length === 0);
    if (doomed === undefined) return current;
    const removed = emit(current, {
      type: 'triggerRemoved',
      oid: doomed.entry.oid,
      source: doomed.source,
      why: 'no legal targets',
    });
    current = withState(removed, removeEntry(removed.state, doomed.entry.oid));
  }
}

/** Drops one entry from the stack; an ability on the stack is in no zone. */
export function removeEntry(state: GameState, oid: ObjectId): GameState {
  return { ...state, stack: state.stack.filter((entry) => entry.oid !== oid) };
}

/** Writes the chosen mode onto a modal trigger's stack entry (CR 603.3c). */
export function withChosenMode(state: GameState, oid: ObjectId, mode: number): GameState {
  return {
    ...state,
    stack: state.stack.map((entry) => (entry.oid === oid ? { ...entry, mode } : entry)),
  };
}

/** Writes the chosen targets onto a trigger's stack entry (CR 603.3d). */
export function withChosenTargets(
  state: GameState,
  oid: ObjectId,
  targets: readonly (Target | null)[],
  multiTargets?: Readonly<Record<number, readonly Target[]>>,
  damageAllocations?: Readonly<Record<number, readonly number[]>>,
): GameState {
  return {
    ...state,
    stack: state.stack.map((entry) =>
      entry.oid === oid
        ? {
            ...entry,
            targets,
            targetIncarnations: targetIncarnationsOf(state, targets),
            ...(multiTargets === undefined ? {} : { multiTargets }),
            ...(multiTargets === undefined
              ? {}
              : { multiTargetIncarnations: multiTargetIncarnationsOf(state, multiTargets) }),
            ...(damageAllocations === undefined ? {} : { damageAllocations }),
          }
        : entry,
    ),
  };
}
