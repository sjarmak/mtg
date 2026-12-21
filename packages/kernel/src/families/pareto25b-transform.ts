/**
 * Pareto 25B kernel execution & Day/Night (CR 702.145 & CR 730) mechanics:
 * - CR 730.2 day/night turn-start transitions & CR 702.145d/g synchronous
 *   permanent transformations (`advanceDayNightOnTurnStart`, `syncDayNightTransformations`).
 * - General transform/Saga/Werewolf effect executions for `pareto25bTransformFamily`.
 */
import { hasTransformBackFace, isGrantableKeywordAbilityKind, type GrantableKeyword } from '@mtg/dsl';
import { refreshTransformStatics } from '../abilities';
import { onlyObject, type ContinuousEffect } from '../continuous';
import { placeCounters } from '../counters';
import { applyDamage } from '../damage';
import type { EffectExecutionTable } from '../effects';
import { continuousEffectId, type ObjectId, type PlayerId } from '../ids';
import { characteristicsOf, controllerOf, hasCardType, hasSubtype, toughnessOf } from '../layers';
import { lookupObject, withObjects } from '../object-table';
import { copiableCardOf, type GameObject, type GameState } from '../state';
import { emit, withState, type Trace } from '../trace';
import { canTransformPermanent, flippedPermanent, transformSourceOf } from '../transform';
import { millCards, moveObject, putOnLibrary, tryObject } from '../zones';

/**
 * CR 702.145d / 702.145g: simultaneously transform every battlefield permanent
 * whose current daybound/nightbound face disagrees with `state.dayNight`.
 */
export function syncDayNightTransformations(trace: Trace): Trace {
  const designation = trace.state.dayNight;
  if (designation === undefined) return trace;
  const updates: Record<ObjectId, GameObject> = {};
  const transitions: { readonly oid: ObjectId; readonly from: string; readonly to: string }[] = [];
  for (const oid of trace.state.battlefield) {
    const object = tryObject(trace.state, oid);
    if (object === undefined || !hasTransformBackFace(object.card)) continue;
    const current = characteristicsOf(trace.state, oid);
    const shouldFlipToNight =
      designation === 'night' &&
      object.faceCard === undefined &&
      current.keywordAbilities.some((kw) => kw.kind === 'daybound');
    const shouldFlipToDay =
      designation === 'day' &&
      object.faceCard !== undefined &&
      current.keywordAbilities.some((kw) => kw.kind === 'nightbound');
    if (!shouldFlipToNight && !shouldFlipToDay) continue;
    if (!canTransformPermanent(trace.state, oid, true)) continue;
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

/**
 * CR 730.2: as a new turn begins (before the untap step), check the previous
 * turn's active player's cast count to transition day <-> night, then
 * synchronously transform any daybound/nightbound permanents.
 */
export function advanceDayNightOnTurnStart(
  trace: Trace,
  previousTurn: {
    readonly active: PlayerId;
    readonly spellsCastThisTurn?: readonly [number, number];
  } | null,
): Trace {
  if (previousTurn === null || trace.state.dayNight === undefined) return trace;
  const castByPrevActive = previousTurn.spellsCastThisTurn?.[previousTurn.active] ?? 0;
  let nextDesignation = trace.state.dayNight;
  if (trace.state.dayNight === 'day' && castByPrevActive === 0) {
    nextDesignation = 'night';
  } else if (trace.state.dayNight === 'night' && castByPrevActive >= 2) {
    nextDesignation = 'day';
  }
  if (nextDesignation === trace.state.dayNight) return trace;
  const updated = emit(withState(trace, { ...trace.state, dayNight: nextDesignation }), {
    type: 'dayNightChanged',
    next: nextDesignation,
  });
  return syncDayNightTransformations(updated);
}

function grantKeywordEffect(
  sourceOid: ObjectId,
  targetOid: ObjectId,
  keyword: GrantableKeyword,
  nextId: number,
): ContinuousEffect {
  return isGrantableKeywordAbilityKind(keyword)
    ? {
        id: continuousEffectId(nextId),
        sourceOid,
        layer: '6',
        timestamp: nextId,
        duration: 'endOfTurn',
        affects: onlyObject(targetOid),
        enabledWhile: null,
        kind: 'abilityChange',
        addKeywords: [],
        removeKeywords: [],
        addKeywordAbilities: [{ kind: keyword }],
        removeKeywordAbilities: [],
        addAbilities: [],
        prohibitActivation: false,
        removeAll: false,
      }
    : {
        id: continuousEffectId(nextId),
        sourceOid,
        layer: '6',
        timestamp: nextId,
        duration: 'endOfTurn',
        affects: onlyObject(targetOid),
        enabledWhile: null,
        kind: 'abilityChange',
        addKeywords: [keyword],
        removeKeywords: [],
        addKeywordAbilities: [],
        removeKeywordAbilities: [],
        addAbilities: [],
        prohibitActivation: false,
        removeAll: false,
      };
}

export const pareto25bTransformExecution = {
  putCounterAndGrantKeywordToCreatureOrVehicle: {
    recheck: 'printedMode',
    apply: (effect, ctx) => {
      if (ctx.target?.kind !== 'permanent') return ctx.trace;
      const oid = ctx.target.oid;
      const obj = tryObject(ctx.trace.state, oid);
      if (obj?.zone !== 'battlefield') return ctx.trace;
      if (!hasCardType(ctx.trace.state, oid, 'creature') && !hasSubtype(ctx.trace.state, oid, 'Vehicle')) {
        return ctx.trace;
      }
      const placed = placeCounters(ctx.trace, oid, 'plusOnePlusOne', effect.count, ctx.controller);
      const id = placed.state.nextId;
      const grant = grantKeywordEffect(ctx.sourceOid, oid, effect.keyword, id);
      return withState(placed, {
        ...placed.state,
        continuous: [...placed.state.continuous, grant],
        nextId: id + 1,
      });
    },
  },

  eachPlayerGainsControlOfOwnedPermanents: {
    recheck: 'untargeted',
    apply: (_effect, ctx) => {
      let nextId = ctx.trace.state.nextId;
      const added: ContinuousEffect[] = [];
      for (const oid of ctx.trace.state.battlefield) {
        const obj = lookupObject(ctx.trace.state.objects, oid);
        if (obj === undefined) continue;
        if (controllerOf(ctx.trace.state, oid) === obj.owner) continue;
        added.push({
          id: continuousEffectId(nextId),
          sourceOid: ctx.sourceOid,
          layer: '2',
          timestamp: nextId,
          duration: 'permanent',
          affects: onlyObject(oid),
          enabledWhile: null,
          kind: 'control',
          controller: obj.owner,
        });
        nextId += 1;
      }
      if (added.length === 0) return ctx.trace;
      return withState(ctx.trace, {
        ...ctx.trace.state,
        continuous: [...ctx.trace.state.continuous, ...added],
        nextId,
      });
    },
  },

  putUpToOneTargetCardFromGraveyardOnTopOfLibrary: {
    recheck: 'printedMode',
    apply: (effect, ctx) => {
      const target =
        ctx.target?.kind === 'card' ? ctx.target : ctx.multiTarget?.find((item) => item.kind === 'card');
      if (target === undefined || target.kind !== 'card') return ctx.trace;
      const obj = tryObject(ctx.trace.state, target.oid);
      if (obj?.zone !== 'graveyard' || obj.owner !== ctx.controller) return ctx.trace;
      if (obj.card.kind !== effect.cardType) return ctx.trace;
      return putOnLibrary(ctx.trace, target.oid, 'top');
    },
  },

  pumpTargetPerControlledTypesUntilEndOfTurn: {
    recheck: 'printedMode',
    apply: (effect, ctx) => {
      if (ctx.target?.kind !== 'permanent') return ctx.trace;
      const oid = ctx.target.oid;
      const obj = tryObject(ctx.trace.state, oid);
      if (obj?.zone !== 'battlefield') return ctx.trace;
      let matches = 0;
      for (const permOid of ctx.trace.state.battlefield) {
        if (controllerOf(ctx.trace.state, permOid) !== ctx.controller) continue;
        if (effect.cardTypes.some((cardType) => hasCardType(ctx.trace.state, permOid, cardType))) {
          matches += 1;
        }
      }
      if (matches === 0) return ctx.trace;
      const id = ctx.trace.state.nextId;
      const mod: ContinuousEffect = {
        id: continuousEffectId(id),
        sourceOid: ctx.sourceOid,
        layer: '7c',
        timestamp: id,
        duration: 'endOfTurn',
        affects: onlyObject(oid),
        enabledWhile: null,
        kind: 'ptMod',
        power: effect.power * matches,
        toughness: effect.toughness * matches,
      };
      return withState(ctx.trace, {
        ...ctx.trace.state,
        continuous: [...ctx.trace.state.continuous, mod],
        nextId: id + 1,
      });
    },
  },

  pumpAndGrantTwoKeywordsUntilEndOfTurn: {
    recheck: 'printedMode',
    apply: (effect, ctx) => {
      if (ctx.target?.kind !== 'permanent') return ctx.trace;
      const oid = ctx.target.oid;
      const obj = tryObject(ctx.trace.state, oid);
      if (obj?.zone !== 'battlefield') return ctx.trace;
      let nextId = ctx.trace.state.nextId;
      const added: ContinuousEffect[] = [];
      if (effect.power !== 0 || effect.toughness !== 0) {
        added.push({
          id: continuousEffectId(nextId),
          sourceOid: ctx.sourceOid,
          layer: '7c',
          timestamp: nextId,
          duration: 'endOfTurn',
          affects: onlyObject(oid),
          enabledWhile: null,
          kind: 'ptMod',
          power: effect.power,
          toughness: effect.toughness,
        });
        nextId += 1;
      }
      for (const kw of effect.keywords) {
        added.push(grantKeywordEffect(ctx.sourceOid, oid, kw, nextId));
        nextId += 1;
      }
      return withState(ctx.trace, {
        ...ctx.trace.state,
        continuous: [...ctx.trace.state.continuous, ...added],
        nextId,
      });
    },
  },

  putCounterOnTargetThenTransformIfToughnessAtLeast: {
    recheck: 'printedMode',
    apply: (effect, ctx) => {
      if (ctx.target?.kind !== 'permanent') return ctx.trace;
      const oid = ctx.target.oid;
      const obj = tryObject(ctx.trace.state, oid);
      if (obj?.zone !== 'battlefield') return ctx.trace;
      const placed = placeCounters(ctx.trace, oid, 'plusOnePlusOne', effect.count, ctx.controller);
      const currentToughness = toughnessOf(placed.state, oid);
      if (currentToughness === null || currentToughness < effect.minToughness) return placed;
      return transformSourceOf(
        placed,
        {
          ...(ctx.sourceBattlefieldIncarnation === undefined
            ? {}
            : { sourceIncarnationAtStackCreation: ctx.sourceBattlefieldIncarnation }),
          ...(ctx.sourceCard === undefined ? {} : { sourceCard: ctx.sourceCard }),
        },
        ctx.sourceOid,
      );
    },
  },

  returnSelfTransformedFromGraveyard: {
    recheck: 'untargeted',
    apply: (effect, ctx) => {
      const source = tryObject(ctx.trace.state, ctx.sourceOid);
      if (source?.zone !== 'graveyard' || !hasTransformBackFace(source.card)) return ctx.trace;
      const targetController = effect.underYourControl === true ? ctx.controller : source.owner;
      return moveObject(ctx.trace, ctx.sourceOid, 'battlefield', {
        controller: targetController,
        transformed: true,
      });
    },
  },

  dealDamageAndDamagedCreatureCantBlockThisTurn: {
    recheck: 'printedMode',
    apply: (effect, ctx) => {
      if (ctx.target === null) return ctx.trace;
      const srcObj = tryObject(ctx.trace.state, ctx.sourceOid);
      const srcKeywords =
        srcObj?.zone === 'battlefield'
          ? characteristicsOf(ctx.trace.state, ctx.sourceOid).keywords
          : (ctx.sourceCard?.keywords ?? srcObj?.card.keywords ?? []);
      const deathtouch = srcKeywords.includes('deathtouch');
      const lifelink = srcKeywords.includes('lifelink');
      if (ctx.target.kind === 'player') {
        return applyDamage(ctx.trace, [
          {
            sourceOid: ctx.sourceOid,
            controller: ctx.controller,
            recipient: { kind: 'player', player: ctx.target.player },
            amount: effect.amount,
            combat: false,
            deathtouch,
            lifelink,
            preventable: true,
            ...(ctx.sourceBattlefieldIncarnation === undefined
              ? {}
              : { sourceIncarnation: ctx.sourceBattlefieldIncarnation }),
            ...(ctx.sourceCard === undefined ? {} : { sourceCard: ctx.sourceCard }),
          },
        ]);
      }
      if (ctx.target.kind !== 'permanent') return ctx.trace;
      const targetOid = ctx.target.oid;
      const beforeEvents = ctx.trace.events.length;
      const damaged = applyDamage(ctx.trace, [
        {
          sourceOid: ctx.sourceOid,
          controller: ctx.controller,
          recipient: { kind: 'permanent', oid: targetOid },
          amount: effect.amount,
          combat: false,
          deathtouch,
          lifelink,
          preventable: true,
          ...(ctx.sourceBattlefieldIncarnation === undefined
            ? {}
            : { sourceIncarnation: ctx.sourceBattlefieldIncarnation }),
          ...(ctx.sourceCard === undefined ? {} : { sourceCard: ctx.sourceCard }),
        },
      ]);
      const dealt = damaged.events
        .slice(beforeEvents)
        .some(
          (event) =>
            event.type === 'damageDealt' &&
            event.target.kind === 'permanent' &&
            event.target.oid === targetOid &&
            event.amount > 0,
        );
      if (!dealt || !hasCardType(damaged.state, targetOid, 'creature')) return damaged;
      return withState(damaged, {
        ...damaged.state,
        turnCombatRules: [
          ...damaged.state.turnCombatRules,
          { rule: 'cantBlockThisTurn' as const, sourceOid: ctx.sourceOid, subject: targetOid },
        ],
      });
    },
  },

  millAndTransformIfMilledMatches: {
    recheck: 'untargeted',
    apply: (effect, ctx) => {
      const beforeEvents = ctx.trace.events.length;
      const milled = millCards(ctx.trace, ctx.controller, effect.count);
      const matched = milled.events.slice(beforeEvents).some((event) => {
        if (event.type !== 'zoneChanged' || event.from !== 'library' || event.to !== 'graveyard') {
          return false;
        }
        const card = tryObject(milled.state, event.oid)?.card;
        return card !== undefined && effect.cardTypes.includes(card.kind);
      });
      if (!matched) return milled;
      return transformSourceOf(
        milled,
        {
          ...(ctx.sourceBattlefieldIncarnation === undefined
            ? {}
            : { sourceIncarnationAtStackCreation: ctx.sourceBattlefieldIncarnation }),
          ...(ctx.sourceCard === undefined ? {} : { sourceCard: ctx.sourceCard }),
        },
        ctx.sourceOid,
      );
    },
  },
} satisfies Partial<EffectExecutionTable>;
