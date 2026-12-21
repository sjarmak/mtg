/**
 * General CR-faithful kernel executions and resolution pauses for Wave 21
 * Commander precon mechanics (Invent Superiority & Mardu Surge).
 */
import { printedCardTypes, type EffectOf } from '@mtg/dsl';
import { placeCounters } from '../counters';
import { destroyPermanent, sacrificePermanent } from '../destruction';
import type { EffectExecution } from '../effects';
import { grantExileCastsThisTurn } from '../exile-casting';
import { canPayLifeOrSacrificeCreatureForCost } from '../game-rules';
import { opponentOf, type ObjectId } from '../ids';
import { controllerOf, isCreatureObject } from '../layers';
import { loseLife } from '../life';
import { playerOf, putObject, withState } from '../trace';
import { createToken, drawCards, moveObject, tryObject } from '../zones';
import type { ResolutionPause } from './pause';
import { pauseWithChoice } from './wave18h-resolution-choices';

type Wave21Effect = EffectOf<'wave21CommanderAction'>;

function discardOrSacrificeOptions(state: Parameters<ResolutionPause>[0]['current']['state'], player: 0 | 1) {
  const hand = playerOf(state, player).hand.map((oid) => `hand:${oid}`);
  const perms = state.battlefield
    .filter((oid) => controllerOf(state, oid) === player)
    .map((oid) => `sac:${oid}`);
  return [...hand, ...perms];
}

export const wave21CommanderPreconsExecution = {
  wave21CommanderAction: {
    recheck: 'printedMode',
    apply: (effect: Wave21Effect, ctx) => {
      switch (effect.mode) {
        case 'drawXThenDiscardUnlessSacrifice':
          return drawCards(ctx.trace, ctx.controller, Math.max(0, ctx.x ?? 0));

        case 'drawEqualToHandSizeThenDiscardSame': {
          const handCount = playerOf(ctx.trace.state, ctx.controller).hand.length;
          return handCount > 0 ? drawCards(ctx.trace, ctx.controller, handCount) : ctx.trace;
        }

        case 'destroyTargetCreatureAndDrawLoseLifeEqualToCounters': {
          if (ctx.target?.kind !== 'permanent') return ctx.trace;
          const targetOid = ctx.target.oid;
          const obj = tryObject(ctx.trace.state, targetOid);
          if (
            obj === undefined ||
            obj.zone !== 'battlefield' ||
            !isCreatureObject(ctx.trace.state, targetOid)
          ) {
            return ctx.trace;
          }
          const totalCounters = Object.values(obj.counters).reduce((sum, n) => sum + (n ?? 0), 0);
          let current = destroyPermanent(ctx.trace, targetOid, 'destroyEffect');
          if (totalCounters > 0) {
            current = drawCards(current, ctx.controller, totalCounters);
            current = loseLife(current, ctx.controller, totalCounters);
          }
          return current;
        }

        case 'drawAndLoseLifeEqualToSelfCounters': {
          const obj = tryObject(ctx.trace.state, ctx.sourceOid);
          if (obj === undefined) return ctx.trace;
          const counter = effect.counter ?? 'plusOnePlusOne';
          const count =
            obj.zone === 'battlefield'
              ? (obj.counters[counter] ?? 0)
              : counter === 'plusOnePlusOne'
                ? (obj.lastKnownPlusOnePlusOneCounters ?? obj.lastKnownCounters?.[counter] ?? 0)
                : counter === 'charge'
                  ? (obj.lastKnownChargeCounters ?? obj.lastKnownCounters?.[counter] ?? 0)
                  : (obj.lastKnownCounters?.[counter] ?? 0);
          if (count <= 0) return ctx.trace;
          const afterDraw = drawCards(ctx.trace, ctx.controller, count);
          return loseLife(afterDraw, ctx.controller, count);
        }

        case 'triggeringCreatureControllerMayPayLifeDraw':
          return ctx.trace;

        case 'exileTopXOpponentLibraryPlayFree': {
          const targetPlayer = ctx.target?.kind === 'player' ? ctx.target.player : opponentOf(ctx.controller);
          const x = Math.max(0, ctx.x ?? 0);
          if (x <= 0) return ctx.trace;
          const top = playerOf(ctx.trace.state, targetPlayer).library.slice(0, x);
          let current = ctx.trace;
          const castable: ObjectId[] = [];
          for (const oid of top) {
            current = moveObject(current, oid, 'exile');
            const obj = tryObject(current.state, oid);
            if (obj === undefined || obj.zone !== 'exile') continue;
            if (printedCardTypes(obj.card).includes('land')) {
              current = withState(
                current,
                putObject(current.state, {
                  ...obj,
                  exilePlayPermission: {
                    player: ctx.controller,
                    turn: current.state.turn.number,
                  },
                }),
              );
            } else {
              castable.push(oid);
            }
          }
          return castable.length === 0 ? current : grantExileCastsThisTurn(current, ctx.controller, castable);
        }

        case 'putCounterOnUpToOneToken': {
          if (ctx.target?.kind !== 'permanent') return ctx.trace;
          const obj = tryObject(ctx.trace.state, ctx.target.oid);
          if (obj === undefined || obj.zone !== 'battlefield') return ctx.trace;
          return placeCounters(
            ctx.trace,
            ctx.target.oid,
            effect.counter ?? 'plusOnePlusOne',
            effect.count ?? 1,
            ctx.controller,
          );
        }

        case 'exileAllGraveyardsCreateSpiritPerCard': {
          let current = ctx.trace;
          const graveyardCards = [
            ...playerOf(current.state, 0).graveyard,
            ...playerOf(current.state, 1).graveyard,
          ];
          let exiledCount = 0;
          for (const oid of graveyardCards) {
            current = moveObject(current, oid, 'exile');
            if (tryObject(current.state, oid)?.zone === 'exile') {
              exiledCount += 1;
            }
          }
          if (exiledCount <= 0) return current;
          const tokenSpec = {
            name: effect.tokenSubtypes?.[0] ?? 'Spirit',
            power: effect.tokenPower ?? 1,
            toughness: effect.tokenToughness ?? 1,
            colors: [effect.tokenColor ?? 'W'],
            subtypes: [...(effect.tokenSubtypes ?? ['Spirit'])],
            keywords: [...(effect.tokenKeywords ?? ['flying'])],
          };
          for (let i = 0; i < exiledCount; i += 1) {
            current = createToken(current, ctx.controller, tokenSpec);
          }
          return current;
        }
      }
    },
  } satisfies EffectExecution<'wave21CommanderAction'>,
} as const;

export const wave21CommanderPreconsPause = {
  wave21CommanderAction: (ctx) => {
    const effect = ctx.step.effect;
    if (effect.kind !== 'wave21CommanderAction') return 'continue';

    if (effect.mode === 'drawXThenDiscardUnlessSacrifice') {
      const x = Math.max(0, ctx.x ?? 0);
      if (x <= 0) return 'continue';
      if (playerOf(ctx.current.state, ctx.controller).library.length === 0) return 'apply';
      const beforeEvents = ctx.current.events.length;
      const afterDraw = drawCards(ctx.current, ctx.controller, x);
      const drawn = afterDraw.events
        .slice(beforeEvents)
        .filter((e) => e.type === 'cardDrawn' && e.player === ctx.controller).length;
      if (drawn <= 0) return 'apply';
      const options = discardOrSacrificeOptions(afterDraw.state, ctx.controller);
      if (options.length === 0) return 'continue';
      return pauseWithChoice(
        { ...ctx, current: afterDraw },
        ctx.controller,
        `Discard a card or sacrifice a permanent (${String(drawn)} remaining)`,
        options,
        { kind: 'discardOrSacrificePerDrawn', remaining: drawn },
      );
    }

    if (effect.mode === 'drawEqualToHandSizeThenDiscardSame') {
      const handCount = playerOf(ctx.current.state, ctx.controller).hand.length;
      if (handCount <= 0) return 'continue';
      if (playerOf(ctx.current.state, ctx.controller).library.length === 0) return 'apply';
      const beforeEvents = ctx.current.events.length;
      const afterDraw = drawCards(ctx.current, ctx.controller, handCount);
      const drawn = afterDraw.events
        .slice(beforeEvents)
        .filter((e) => e.type === 'cardDrawn' && e.player === ctx.controller).length;
      if (drawn <= 0) return 'apply';
      const options = playerOf(afterDraw.state, ctx.controller).hand.map((oid) => `hand:${oid}`);
      if (options.length === 0) return 'continue';
      return pauseWithChoice(
        { ...ctx, current: afterDraw },
        ctx.controller,
        `Choose a card to discard (${String(drawn)} remaining)`,
        options,
        { kind: 'discardDrawnCards', remaining: drawn },
      );
    }

    if (effect.mode === 'triggeringCreatureControllerMayPayLifeDraw') {
      const triggering = ctx.step.triggeringCreature;
      const obj = triggering !== undefined ? tryObject(ctx.current.state, triggering) : undefined;
      const payingPlayer =
        triggering !== undefined && obj !== undefined
          ? obj.zone === 'battlefield'
            ? controllerOf(ctx.current.state, triggering)
            : (obj.lastKnownController ?? obj.controller)
          : ctx.controller;
      const life = effect.life ?? 1;
      const draw = effect.draw ?? 1;
      if (
        !canPayLifeOrSacrificeCreatureForCost(ctx.current.state) ||
        playerOf(ctx.current.state, payingPlayer).life < life
      ) {
        return 'continue';
      }
      return pauseWithChoice(
        ctx,
        payingPlayer,
        `Pay ${String(life)} life to draw ${draw === 1 ? 'a card' : `${String(draw)} cards`}?`,
        ['payLife', 'decline'],
        { kind: 'mayPayLifeToDraw', life, draw },
      );
    }

    return 'apply';
  },
} satisfies { readonly wave21CommanderAction: ResolutionPause };

export function applyDiscardOrSacrificeChoice(
  trace: Parameters<typeof sacrificePermanent>[0],
  player: 0 | 1,
  option: string,
  discardFn: (
    trace: Parameters<typeof sacrificePermanent>[0],
    player: 0 | 1,
    oids: readonly ObjectId[],
  ) => Parameters<typeof sacrificePermanent>[0],
): Parameters<typeof sacrificePermanent>[0] {
  if (option.startsWith('hand:')) {
    return discardFn(trace, player, [option.slice(5) as ObjectId]);
  }
  if (option.startsWith('sac:')) {
    return sacrificePermanent(trace, option.slice(4) as ObjectId, player);
  }
  return trace;
}
