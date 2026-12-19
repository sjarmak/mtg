import { onlyObject, type AbilityChangeEffect, type PtModEffect } from '../continuous';
import type { EffectExecution } from '../effects';
import { controllerOf, hasCardType } from '../layers';
import { recordLifeLostThisTurn } from '../life-history';
import { continuousEffectId, opponentOf } from '../ids';
import { lookupObject, withObjects } from '../object-table';
import { emit, playerOf, updatePlayer, withState } from '../trace';
import { moveObject, tryObject } from '../zones';

export const delayedResolutionsExecution = {
  returnSelfToHandAtNextEndStep: {
    recheck: 'untargeted',
    apply: (_effect, ctx) => {
      const obj = tryObject(ctx.trace.state, ctx.sourceOid);
      if (obj === undefined || obj.zone !== 'graveyard') return ctx.trace;
      const existing = ctx.trace.state.delayedReturnToHandAtEndStep ?? [];
      return withState(ctx.trace, {
        ...ctx.trace.state,
        delayedReturnToHandAtEndStep: [...existing, { oid: obj.oid, incarnation: obj.incarnation ?? 0 }],
      });
    },
  },
  delayedLoseGame: {
    recheck: 'untargeted',
    apply: (effect, ctx) => {
      const existing = ctx.trace.state.delayedLoseGameRules ?? [];
      return withState(ctx.trace, {
        ...ctx.trace.state,
        delayedLoseGameRules: [
          ...existing,
          {
            player: ctx.controller,
            timing: effect.timing,
            createdTurn: ctx.trace.state.turn.number,
            ...(effect.unlessPay !== undefined ? { unlessPay: effect.unlessPay } : {}),
          },
        ],
      });
    },
  },
  skipControlledLandsNextUntap: {
    recheck: 'untargeted',
    apply: (_effect, ctx) => {
      let state = ctx.trace.state;
      const updates: Record<string, NonNullable<ReturnType<typeof lookupObject>>> = {};
      for (const oid of state.battlefield) {
        if (controllerOf(state, oid) !== ctx.controller || !hasCardType(state, oid, 'land')) continue;
        const obj = lookupObject(state.objects, oid);
        if (obj === undefined) continue;
        updates[oid] = { ...obj, skipsUntapOf: ctx.controller };
      }
      if (Object.keys(updates).length === 0) return ctx.trace;
      state = { ...state, objects: withObjects(state.objects, updates) };
      return withState(ctx.trace, state);
    },
  },
  setLifeTotalToStarting: {
    recheck: 'untargeted',
    apply: (_effect, ctx) => {
      const seat = playerOf(ctx.trace.state, ctx.controller);
      const startingLife = ctx.trace.state.config.startingLife;
      const delta = startingLife - seat.life;
      if (delta === 0) return ctx.trace;
      let nextState = updatePlayer(ctx.trace.state, ctx.controller, (p) => ({ ...p, life: startingLife }));
      if (delta < 0) {
        nextState = recordLifeLostThisTurn(nextState, ctx.controller, -delta);
      } else {
        const gained = nextState.turn.playersWhoGainedLifeThisTurn ?? [];
        if (!gained.includes(ctx.controller)) {
          nextState = {
            ...nextState,
            turn: { ...nextState.turn, playersWhoGainedLifeThisTurn: [...gained, ctx.controller] },
          };
        }
      }
      return emit(withState(ctx.trace, nextState), {
        type: 'lifeChanged',
        player: ctx.controller,
        delta,
        life: startingLife,
        reason: delta > 0 ? 'gainLife' : 'lifeLoss',
      });
    },
  },
  doubleDamageAndCantPreventThisTurn: {
    recheck: 'untargeted',
    apply: (_effect, ctx) => {
      const existing = ctx.trace.state.turn.doubleDamageControllersThisTurn ?? [];
      return withState(ctx.trace, {
        ...ctx.trace.state,
        turn: {
          ...ctx.trace.state.turn,
          doubleDamageControllersThisTurn: [...existing, ctx.controller],
          damageCantBePreventedThisTurn: true,
        },
      });
    },
  },
  chooseCardNameOpponentsCantCastUntilNextTurn: {
    recheck: 'untargeted',
    apply: (_effect, ctx) => {
      const opponent = opponentOf(ctx.controller);
      // Deterministically name the highest-MV nonland card in opponent's hand/graveyard if known,
      // or a fallback non-matching sentinel when none is visible.
      const oppSeat = playerOf(ctx.trace.state, opponent);
      const visible = [...oppSeat.graveyard, ...oppSeat.hand]
        .map((oid) => lookupObject(ctx.trace.state.objects, oid))
        .filter((obj): obj is NonNullable<typeof obj> => obj !== undefined && obj.card.kind !== 'land');
      const chosenName = visible[0]?.card.name;
      if (chosenName === undefined) return ctx.trace;
      const existing = ctx.trace.state.cantCastCardNamesUntilNextTurn ?? [];
      return withState(ctx.trace, {
        ...ctx.trace.state,
        cantCastCardNamesUntilNextTurn: [
          ...existing,
          {
            cardName: chosenName,
            opponent,
            untilTurnOf: ctx.controller,
            createdTurn: ctx.trace.state.turn.number,
          },
        ],
      });
    },
  },
  grantDeathReturnTappedUntilEndOfTurn: {
    recheck: 'printedMode',
    apply: (effect, ctx) => {
      if (ctx.target?.kind !== 'permanent') return ctx.trace;
      const obj = tryObject(ctx.trace.state, ctx.target.oid);
      if (obj === undefined || obj.zone !== 'battlefield') return ctx.trace;
      const counter = ctx.trace.state.nextId + 1;
      const pump: PtModEffect = {
        id: continuousEffectId(counter),
        sourceOid: ctx.sourceOid,
        duration: 'endOfTurn',
        timestamp: counter,
        affects: onlyObject(obj.oid),
        enabledWhile: null,
        kind: 'ptMod',
        layer: '7c',
        power: effect.power,
        toughness: effect.toughness,
      };
      const watches = ctx.trace.state.turn.deathReturnTappedThisTurn ?? [];
      return withState(ctx.trace, {
        ...ctx.trace.state,
        nextId: counter,
        continuous: [...ctx.trace.state.continuous, pump],
        turn: {
          ...ctx.trace.state.turn,
          deathReturnTappedThisTurn: [...watches, { oid: obj.oid, incarnation: obj.incarnation ?? 0 }],
        },
      });
    },
  },
  pumpHasteAndDelayedSacrifice: {
    recheck: 'printedMode',
    apply: (effect, ctx) => {
      if (ctx.target?.kind !== 'permanent') return ctx.trace;
      const obj = tryObject(ctx.trace.state, ctx.target.oid);
      if (obj === undefined || obj.zone !== 'battlefield') return ctx.trace;
      const id1 = ctx.trace.state.nextId + 1;
      const id2 = id1 + 1;
      const pump: PtModEffect = {
        id: continuousEffectId(id1),
        sourceOid: ctx.sourceOid,
        duration: 'endOfTurn',
        timestamp: id1,
        affects: onlyObject(obj.oid),
        enabledWhile: null,
        kind: 'ptMod',
        layer: '7c',
        power: effect.power,
        toughness: effect.toughness,
      };
      const haste: AbilityChangeEffect = {
        id: continuousEffectId(id2),
        sourceOid: ctx.sourceOid,
        duration: 'endOfTurn',
        timestamp: id2,
        affects: onlyObject(obj.oid),
        enabledWhile: null,
        kind: 'abilityChange',
        layer: '6',
        addKeywords: ['haste'],
        removeKeywords: [],
        addKeywordAbilities: [],
        removeKeywordAbilities: [],
        addAbilities: [],
        prohibitActivation: false,
        removeAll: false,
      };
      const sacs = ctx.trace.state.delayedSacrificeAtEndStep ?? [];
      return withState(ctx.trace, {
        ...ctx.trace.state,
        nextId: id2,
        continuous: [...ctx.trace.state.continuous, pump, haste],
        delayedSacrificeAtEndStep: [
          ...sacs,
          { oid: obj.oid, incarnation: obj.incarnation ?? 0, controller: ctx.controller },
        ],
      });
    },
  },
  exileAndReturnAtNextEndStep: {
    recheck: 'printedMode',
    apply: (effect, ctx) => {
      const oid =
        effect.target.kind === 'selfCreature'
          ? ctx.sourceOid
          : ctx.target?.kind === 'permanent'
            ? ctx.target.oid
            : undefined;
      if (oid === undefined) return ctx.trace;
      const moved = moveObject(ctx.trace, oid, 'exile');
      const exiled = tryObject(moved.state, oid);
      if (exiled === undefined || exiled.zone !== 'exile') return moved;
      const existing = moved.state.delayedReturnFromExileAtEndStep ?? [];
      return withState(moved, {
        ...moved.state,
        delayedReturnFromExileAtEndStep: [...existing, { oid, incarnation: exiled.incarnation ?? 0 }],
      });
    },
  },
} satisfies {
  readonly returnSelfToHandAtNextEndStep: EffectExecution<'returnSelfToHandAtNextEndStep'>;
  readonly delayedLoseGame: EffectExecution<'delayedLoseGame'>;
  readonly skipControlledLandsNextUntap: EffectExecution<'skipControlledLandsNextUntap'>;
  readonly setLifeTotalToStarting: EffectExecution<'setLifeTotalToStarting'>;
  readonly doubleDamageAndCantPreventThisTurn: EffectExecution<'doubleDamageAndCantPreventThisTurn'>;
  readonly chooseCardNameOpponentsCantCastUntilNextTurn: EffectExecution<'chooseCardNameOpponentsCantCastUntilNextTurn'>;
  readonly grantDeathReturnTappedUntilEndOfTurn: EffectExecution<'grantDeathReturnTappedUntilEndOfTurn'>;
  readonly pumpHasteAndDelayedSacrifice: EffectExecution<'pumpHasteAndDelayedSacrifice'>;
  readonly exileAndReturnAtNextEndStep: EffectExecution<'exileAndReturnAtNextEndStep'>;
};
