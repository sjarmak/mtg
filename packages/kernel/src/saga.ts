/**
 * Saga rules (CR 714): precombat main lore counters, chapter crossings, and
 * final-chapter state-based sacrifice.
 *
 * CR 714.3a (entering with a lore counter) lives in `zones.ts`'s `arrivalOf`
 * replacement pipeline so counter-placement replacements apply to it the same
 * way they apply to every other entry counter. Every other Saga rule lives
 * here and reads the layer system (`hasCardType`, `hasSubtype`, `abilitiesOf`)
 * rather than printed fields, so type changes, clones, and ability removal all
 * follow CR 714 automatically.
 */
import { SAGA_SUBTYPE, chaptersOf, sagaFinalChapter } from '@mtg/dsl';
import { counterCount } from './continuous';
import { placeCounters } from './counters';
import type { GameEvent } from './events';
import type { ObjectId, PlayerId } from './ids';
import { abilitiesOf, controllerOf, hasCardType, hasSubtype } from './layers';
import { lookupObject } from './object-table';
import type { GameState } from './state';
import type { Trace } from './trace';
import type { PendingTrigger } from './triggers';

/** CR 714.1: true when a battlefield permanent is currently an Enchantment with subtype Saga. */
export function isSagaPermanent(state: GameState, oid: ObjectId): boolean {
  const object = lookupObject(state.objects, oid);
  return (
    object !== undefined &&
    object.zone === 'battlefield' &&
    hasCardType(state, oid, 'enchantment') &&
    hasSubtype(state, oid, SAGA_SUBTYPE)
  );
}

/**
 * CR 714.2b: the final chapter number among a Saga permanent's current chapter
 * abilities, or `null` when it is not a Saga or currently has no chapter
 * abilities (for example after losing all abilities).
 */
export function sagaFinalChapterOf(state: GameState, oid: ObjectId): number | null {
  if (!isSagaPermanent(state, oid)) return null;
  return sagaFinalChapter(abilitiesOf(state, oid));
}

/**
 * CR 714.3b: as a player's precombat main phase begins, that player puts a lore
 * counter on each Saga they control with one or more chapter abilities.
 * This turn-based action does not use the stack.
 */
export function addPrecombatMainLoreCounters(trace: Trace, active: PlayerId): Trace {
  const sagas = trace.state.battlefield.filter(
    (oid) => controllerOf(trace.state, oid) === active && sagaFinalChapterOf(trace.state, oid) !== null,
  );
  let current = trace;
  for (const oid of sagas) {
    current = placeCounters(current, oid, 'lore', 1, active);
  }
  return current;
}

/**
 * CR 714.2c: which of `chapters` were crossed by a `countersPlaced` lore event
 * on `oid` in `state` (the exact state immediately after the counters were placed).
 *
 * A chapter number `N` triggers when the count of lore counters on the Saga was
 * less than `N` and became at least `N`. Returning every crossed chapter handles
 * multi-counter jumps (e.g., Doubling Season / Proliferate) and grouped chapters
 * (`I, II — ...`) in one pass.
 */
export function crossedChaptersForEvent(
  state: GameState,
  event: GameEvent,
  oid: ObjectId,
  chapters: readonly number[],
): readonly number[] {
  if (event.type !== 'countersPlaced' || event.counter !== 'lore' || event.count <= 0 || event.oid !== oid) {
    return [];
  }
  const object = lookupObject(state.objects, oid);
  if (object === undefined || object.zone !== 'battlefield') return [];
  const after = counterCount(object.counters, 'lore');
  const before = after - event.count;
  return chapters.filter((chapter) => before < chapter && after >= chapter);
}

function isPendingChapterFor(trigger: PendingTrigger, oid: ObjectId, incarnation: number): boolean {
  if (trigger.sourceOid !== oid) return false;
  if (
    trigger.sourceBattlefieldIncarnation !== undefined &&
    trigger.sourceBattlefieldIncarnation !== incarnation
  ) {
    return false;
  }
  const ability = trigger.sourceCard.abilities[trigger.index];
  return ability !== undefined && chaptersOf(ability) !== null;
}

/**
 * CR 714.4: whether `oid` is currently the source of a chapter ability that has
 * triggered but not yet left the stack — either already on the stack, waiting in
 * `deferredTriggers` / `pendingTriggerOrder`, or triggered by an unscanned
 * `countersPlaced` event in `trace.events.slice(scanned)`.
 */
export function hasUnresolvedChapterAbility(trace: Trace, oid: ObjectId, scanned: number): boolean {
  const state = trace.state;
  const object = lookupObject(state.objects, oid);
  if (object === undefined || object.zone !== 'battlefield') return false;
  const incarnation = object.incarnation ?? 0;

  for (const entry of state.stack) {
    if (entry.ability === null || entry.ability.sourceOid !== oid) continue;
    if (
      entry.sourceBattlefieldIncarnation !== undefined &&
      entry.sourceBattlefieldIncarnation !== incarnation
    ) {
      continue;
    }
    const sourceCard = entry.sourceCard ?? object.card;
    const ability = sourceCard.abilities[entry.ability.index];
    if (ability !== undefined && chaptersOf(ability) !== null) return true;
  }

  for (const trigger of state.deferredTriggers ?? []) {
    if (isPendingChapterFor(trigger, oid, incarnation)) return true;
  }

  if (state.pendingTriggerOrder !== undefined) {
    for (const trigger of [
      ...state.pendingTriggerOrder.before,
      ...state.pendingTriggerOrder.ordered,
      ...state.pendingTriggerOrder.remaining,
      ...state.pendingTriggerOrder.after,
    ]) {
      if (isPendingChapterFor(trigger, oid, incarnation)) return true;
    }
  }

  for (let index = Math.max(0, scanned); index < trace.events.length; index += 1) {
    const event = trace.events[index];
    if (
      event === undefined ||
      event.type !== 'countersPlaced' ||
      event.counter !== 'lore' ||
      event.count <= 0 ||
      event.oid !== oid
    ) {
      continue;
    }
    const eventState = trace.eventStates?.[index] ?? state;
    const eventObject = lookupObject(eventState.objects, oid);
    if (eventObject === undefined || eventObject.zone !== 'battlefield') continue;
    if ((eventObject.incarnation ?? 0) !== incarnation) continue;
    for (const ability of abilitiesOf(eventState, oid)) {
      const chapters = chaptersOf(ability);
      if (chapters !== null && crossedChaptersForEvent(eventState, event, oid, chapters).length > 0) {
        return true;
      }
    }
  }

  return false;
}

/**
 * CR 714.4: every Saga on the battlefield with one or more chapter abilities
 * whose lore counters are at least its final chapter number and which is not
 * the source of a chapter ability that has triggered and not yet left the stack.
 */
export function doomedSagas(trace: Trace, scanned: number): readonly ObjectId[] {
  const doomed: ObjectId[] = [];
  for (const oid of trace.state.battlefield) {
    const finalChapter = sagaFinalChapterOf(trace.state, oid);
    if (finalChapter === null) continue;
    const object = lookupObject(trace.state.objects, oid);
    if (object === undefined) continue;
    if (counterCount(object.counters, 'lore') < finalChapter) continue;
    if (hasUnresolvedChapterAbility(trace, oid, scanned)) continue;
    doomed.push(oid);
  }
  return doomed;
}
