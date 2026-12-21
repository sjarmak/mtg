import { umbraArmorAurasOn } from './attach';
import { counterCount, setCounterCount } from './continuous';
import type { DestroyReason } from './events';
import type { ObjectId, PlayerId } from './ids';
import { opponentOf } from './ids';
import { controllerOf, hasCardType, hasKeywordAbility } from './layers';
import { lookupObject } from './object-table';
import type { ReplacementChooser } from './replacement';
import { applyReplacements, earliestTimestamp } from './replacement';
import type { ReplacementEffect, ReplacementModification } from './replacement-effects';
import type { GameState } from './state';
import type { Trace } from './trace';
import { emit, putObject, withState } from './trace';
import { noteReplacements } from './damage';
import { departTogether, getObject, isOnBattlefield, moveObject, tapObject } from './zones';
import { removeObjectFromCombat } from './combat-state';

export interface PendingDestruction {
  readonly oid: ObjectId;
  readonly reason: DestroyReason;
  readonly noRegenerate?: true;
}

export function createRegenerationShield(trace: Trace, oid: ObjectId, controller: PlayerId): Trace {
  if (!isOnBattlefield(trace.state, oid)) return trace;
  const id = `regeneration:${String(trace.state.nextId)}`;
  const effect: ReplacementEffect = {
    id,
    sourceOid: oid,
    controller,
    timestamp: trace.state.nextId,
    duration: 'endOfTurn',
    // CR 614.15 / 616.1: a regeneration shield is not a self-replacement effect;
    // the affected permanent's controller chooses between it and other destroy
    // replacements such as Umbra armor.
    selfReplacement: false,
    trigger: { kind: 'destroy', oid },
    modification: { kind: 'regenerate' },
  };
  return withState(trace, {
    ...trace.state,
    nextId: trace.state.nextId + 1,
    replacements: [...trace.state.replacements, effect],
  });
}

/**
 * CR 702.89a: derives live attachment-bound Umbra armor destruction
 * replacements for `host` from the current battlefield state and incarnations.
 *
 * Because each effect is derived from the live attachment and validated against
 * both incarnations and layer-6 characteristics, detachment, movement, zone
 * change, or loss of abilities ends the protection immediately.
 */
export function umbraArmorReplacementsFor(state: GameState, host: ObjectId): readonly ReplacementEffect[] {
  const hostObject = lookupObject(state.objects, host);
  if (hostObject === undefined || hostObject.zone !== 'battlefield') return [];
  const hostIncarnation = hostObject.incarnation ?? 0;
  const effects: ReplacementEffect[] = [];
  for (const auraOid of umbraArmorAurasOn(state, host)) {
    const auraObject = lookupObject(state.objects, auraOid);
    if (auraObject === undefined || auraObject.zone !== 'battlefield' || auraObject.attachedTo !== host) {
      continue;
    }
    const auraIncarnation = auraObject.incarnation ?? 0;
    effects.push({
      id: `umbra:${auraOid}:${String(auraIncarnation)}:${host}:${String(hostIncarnation)}`,
      sourceOid: auraOid,
      controller: controllerOf(state, auraOid),
      timestamp: auraObject.battlefieldTimestamp ?? 0,
      duration: 'whileAttached',
      selfReplacement: false,
      trigger: { kind: 'destroy', oid: host },
      modification: {
        kind: 'umbraArmor',
        auraOid,
        auraIncarnation,
        hostOid: host,
        hostIncarnation,
      },
    });
  }
  return effects;
}

/**
 * CR 701.17a: the permanent's controller moves it to its owner's graveyard.
 *
 * Deliberately not a call into `destroyPermanent` below, and this is the load-
 * bearing line of the file. A sacrifice is not a destruction, so none of that
 * function's three refusals applies to it:
 *
 *   - Indestructible (CR 702.12b) stops a permanent from being *destroyed*.
 *     A sacrificed indestructible creature goes to the graveyard.
 *   - A regeneration shield (CR 701.15) is a replacement for a destroy event.
 *     No destroy event is raised here, so an existing shield is neither used
 *     nor spent.
 *   - `applyReplacements` is not consulted at all, for the same reason.
 *
 * It cannot be regenerated back into a `permanentDestroyed`, either: the event
 * this emits is `permanentSacrificed`, which is what `selfDiesNotSacrificed`
 * reads to tell the two deaths apart (CR 603.6c's distinction, already in the
 * trigger vocabulary).
 *
 * The three callers are the two activation-cost sites in `reduce.ts` — an
 * ability whose cost sacrifices the source, and one that sacrifices other
 * permanents (CR 601.2h) — and the `sacrificeSelf` effect's handler in
 * `effects.ts`. All three were the same three lines before this existed, and
 * the effect's arrival is what made a shared function worth naming: a fourth
 * copy is a fourth chance for one of them to reach for `destroyPermanent`.
 *
 * `player` is who sacrificed it, which CR 701.17a fixes as the permanent's
 * controller — no other player may sacrifice it, and no effect in this
 * vocabulary asks one to.
 */
export function sacrificePermanent(trace: Trace, oid: ObjectId, player: PlayerId): Trace {
  if (!isOnBattlefield(trace.state, oid)) return trace;
  const obj = getObject(trace.state, oid);
  let next = trace;
  if (obj.token !== true) {
    const prev = trace.state.turn.nontokenPermanentsSacrificedThisTurn ?? { 0: 0, 1: 0 };
    next = withState(trace, {
      ...trace.state,
      turn: {
        ...trace.state.turn,
        nontokenPermanentsSacrificedThisTurn: {
          ...prev,
          [player]: (prev[player] ?? 0) + 1,
        },
      },
    });
  }
  return moveObject(emit(next, { type: 'permanentSacrificed', oid, player }), oid, 'graveyard');
}

function isUmbraArmorEffect(effect: ReplacementEffect | undefined): effect is ReplacementEffect & {
  readonly modification: Extract<ReplacementModification, { readonly kind: 'umbraArmor' }>;
} {
  return effect?.modification.kind === 'umbraArmor';
}

/**
 * Central simultaneous destruction pipeline (CR 701.7, CR 614.6, CR 616.1, CR 702.89a).
 *
 * Evaluates destroy replacements against the pre-departure board state before
 * moving any permanent off the battlefield, so a simultaneous destruction of
 * both an Aura with Umbra armor and its host still lets the Aura save the host
 * regardless of battlefield order.
 */
export function destroyPermanents(
  trace: Trace,
  requests: readonly PendingDestruction[],
  choose: ReplacementChooser = earliestTimestamp,
): Trace {
  const merged = new Map<ObjectId, PendingDestruction>();
  const order: ObjectId[] = [];
  for (const request of requests) {
    if (!isOnBattlefield(trace.state, request.oid)) continue;
    const prior = merged.get(request.oid);
    if (prior === undefined) {
      merged.set(request.oid, request);
      order.push(request.oid);
    } else if (request.noRegenerate === true && prior.noRegenerate !== true) {
      merged.set(request.oid, { ...prior, noRegenerate: true });
    }
  }
  if (order.length === 0) return trace;

  const queue: PendingDestruction[] = order.map((oid) => merged.get(oid)!);
  const queued = new Set<ObjectId>(order);
  let planningState = trace.state;
  const appliedReplacements: string[] = [];
  const umbraCleared: ObjectId[] = [];
  const shieldSaved: ObjectId[] = [];
  const regenerated: ObjectId[] = [];
  const destroyed: { readonly oid: ObjectId; readonly reason: DestroyReason }[] = [];

  for (let index = 0; index < queue.length; index += 1) {
    const request = queue[index]!;
    if (!isOnBattlefield(planningState, request.oid)) continue;
    if (request.reason === 'zeroToughness') {
      destroyed.push({ oid: request.oid, reason: request.reason });
      continue;
    }
    if (hasKeywordAbility(planningState, request.oid, 'indestructible')) continue;
    // CR 122.1c: if a permanent with a shield counter would be destroyed, remove a shield counter instead.
    const shieldCount = counterCount(getObject(planningState, request.oid).counters, 'shield');
    if (shieldCount > 0) {
      const obj = getObject(planningState, request.oid);
      planningState = putObject(planningState, {
        ...obj,
        counters: setCounterCount(obj.counters, 'shield', shieldCount - 1),
      });
      shieldSaved.push(request.oid);
      continue;
    }

    const umbraEffects = umbraArmorReplacementsFor(planningState, request.oid);
    const outcome = applyReplacements(
      planningState,
      {
        kind: 'destroy',
        oid: request.oid,
        ...(request.noRegenerate === true ||
        getObject(planningState, request.oid).cantRegenerateThisTurn === true
          ? { noRegenerate: true as const }
          : {}),
      },
      choose,
      umbraEffects,
    );
    const pool = [...planningState.replacements, ...umbraEffects];
    planningState = { ...planningState, replacements: outcome.replacements };
    appliedReplacements.push(...outcome.appliedIds);

    if (outcome.event === null) {
      const appliedUmbra = outcome.appliedIds
        .map((id) => pool.find((effect) => effect.id === id))
        .find(isUmbraArmorEffect);
      if (appliedUmbra !== undefined) {
        umbraCleared.push(request.oid);
        const auraOid = appliedUmbra.modification.auraOid;
        if (!queued.has(auraOid)) {
          queued.add(auraOid);
          queue.push({ oid: auraOid, reason: 'destroyEffect' });
        }
      } else {
        regenerated.push(request.oid);
      }
      continue;
    }

    destroyed.push({ oid: request.oid, reason: request.reason });
  }

  const applyOutcomes = (start: Trace): Trace => {
    let current = noteReplacements(
      withState(start, { ...start.state, replacements: planningState.replacements }),
      appliedReplacements,
      'destroy',
    );
    for (const oid of shieldSaved) {
      const obj = getObject(current.state, oid);
      const shieldCount = counterCount(obj.counters, 'shield');
      if (shieldCount > 0) {
        const nextCounters = setCounterCount(obj.counters, 'shield', shieldCount - 1);
        current = withState(
          current,
          putObject(current.state, {
            ...obj,
            counters: nextCounters,
          }),
        );
        current = emit(current, {
          type: 'countersChanged',
          oid,
          plusOnePlusOne: counterCount(nextCounters, 'plusOnePlusOne'),
          minusOneMinusOne: counterCount(nextCounters, 'minusOneMinusOne'),
        });
      }
    }
    for (const oid of umbraCleared) {
      const object = getObject(current.state, oid);
      current = withState(current, putObject(current.state, { ...object, damage: 0, deathtouched: false }));
    }
    for (const oid of regenerated) {
      current = tapObject(current, oid);
      const object = getObject(current.state, oid);
      current = withState(
        current,
        removeObjectFromCombat(
          putObject(current.state, {
            ...object,
            damage: 0,
            deathtouched: false,
          }),
          oid,
        ),
      );
      current = emit(current, { type: 'permanentRegenerated', oid });
    }
    for (const victim of destroyed) {
      const victimController = controllerOf(current.state, victim.oid);
      const isNoncreature = !hasCardType(current.state, victim.oid, 'creature');
      const byOpponent =
        victim.reason === 'destroyEffect' &&
        current.state.stack.at(-1)?.controller === opponentOf(victimController);
      if (isNoncreature && byOpponent) {
        current = withState(current, {
          ...current.state,
          turn: {
            ...current.state.turn,
            playersWithNoncreatureDestroyedByOpponentThisTurn: [
              ...(current.state.turn.playersWithNoncreatureDestroyedByOpponentThisTurn ?? []),
              victimController,
            ],
          },
        });
      }
      current = emit(current, { type: 'permanentDestroyed', oid: victim.oid, reason: victim.reason });
    }
    for (const victim of destroyed) {
      current = moveObject(current, victim.oid, 'graveyard');
    }
    return current;
  };

  return destroyed.length > 1 ? departTogether(trace, applyOutcomes) : applyOutcomes(trace);
}

export function destroyPermanent(
  trace: Trace,
  oid: ObjectId,
  reason: DestroyReason,
  noRegenerate?: true,
  choose: ReplacementChooser = earliestTimestamp,
): Trace {
  return destroyPermanents(
    trace,
    [{ oid, reason, ...(noRegenerate === true ? { noRegenerate: true as const } : {}) }],
    choose,
  );
}
