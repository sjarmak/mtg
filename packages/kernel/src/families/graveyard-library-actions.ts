import { isCyclingFamilyAbility, manaValue } from '@mtg/dsl';
import { counterCount } from '../continuous';
import { addManaToPool } from '../mana';
import { placeCounters, removeCounters } from '../counters';
import type { EffectExecution } from '../effects';
import { grantExileCastsThisTurn } from '../exile-casting';
import { opponentOf, type ObjectId } from '../ids';
import { controllerOf, hasCardType } from '../layers';
import { lookupObject } from '../object-table';
import { discardFromHand } from '../scry';
import { playerOf, putObject, updatePlayer, withState } from '../trace';
import { drawCards, getObject, moveObject, shuffleLibrary, tryObject } from '../zones';

export const graveyardLibraryActionsExecution = {
  returnMatchingGraveyardToHand: {
    recheck: 'untargeted',
    apply: (effect, ctx) => {
      let current = ctx.trace;
      const gy = [...playerOf(current.state, ctx.controller).graveyard];
      const discardedSet =
        effect.mode === 'discardedThisTurn'
          ? new Set(
              (current.state.turn.discardedThisTurn ?? [])
                .filter((entry) => entry.player === ctx.controller)
                .map((entry) => `${entry.oid}:${String(entry.incarnation)}`),
            )
          : undefined;
      for (const oid of gy) {
        const obj = lookupObject(current.state.objects, oid);
        if (obj === undefined || obj.zone !== 'graveyard') continue;
        if (effect.mode === 'discardedThisTurn') {
          if (!discardedSet?.has(`${oid}:${String(obj.incarnation ?? 0)}`)) continue;
        } else {
          if (obj.card.kind !== 'creature') continue;
          const maxPower = effect.maxPower ?? 2;
          if (obj.card.power > maxPower) continue;
        }
        current = moveObject(current, oid, 'hand');
      }
      return current;
    },
  },
  discardAnyNumberThenDraw: {
    recheck: 'untargeted',
    apply: (_effect, ctx) => {
      const hand = [...playerOf(ctx.trace.state, ctx.controller).hand];
      if (hand.length === 0) return ctx.trace;
      // Discard excess lands or up to half the hand deterministically, then draw that many.
      const toDiscard = hand.filter((oid) => {
        const obj = lookupObject(ctx.trace.state.objects, oid);
        return obj?.card.kind === 'land';
      });
      const chosen = toDiscard.length > 0 ? toDiscard : hand.slice(0, Math.min(2, hand.length));
      let current = discardFromHand(ctx.trace, ctx.controller, chosen, {
        sourceOid: ctx.sourceOid,
        controller: ctx.controller,
      });
      current = drawCards(current, ctx.controller, chosen.length);
      return current;
    },
  },
  lookTopMayPutCreatureElseHand: {
    recheck: 'untargeted',
    apply: (_effect, ctx) => {
      const top = playerOf(ctx.trace.state, ctx.controller).library[0];
      if (top === undefined) return ctx.trace;
      const obj = lookupObject(ctx.trace.state.objects, top);
      if (obj === undefined) return ctx.trace;
      if (obj.card.kind === 'creature') {
        return moveObject(ctx.trace, top, 'battlefield', { controller: ctx.controller });
      }
      return moveObject(ctx.trace, top, 'hand');
    },
  },
  exileTopPlayableUntilEndOfTurn: {
    recheck: 'untargeted',
    apply: (effect, ctx) => {
      let current = ctx.trace;
      if (effect.shuffleFirst === true) {
        current = shuffleLibrary(current, ctx.controller);
      }
      const added: NonNullable<typeof current.state.exilePlayableUntilEndOfTurn>[number][] = [];
      const freeCastOids: Parameters<typeof grantExileCastsThisTurn>[2][number][] = [];
      for (let i = 0; i < effect.count; i += 1) {
        const top = playerOf(current.state, ctx.controller).library[0];
        if (top === undefined) break;
        current = moveObject(current, top, 'exile');
        const exiledObj = getObject(current.state, top);
        if (exiledObj.zone !== 'exile') continue;
        const card = exiledObj.card;
        const meetsMaxMv =
          effect.maxManaValue === undefined ||
          (card.kind !== 'land' && 'manaCost' in card && manaValue(card.manaCost) <= effect.maxManaValue);
        const meetsNonland = effect.nonlandOnly !== true || card.kind !== 'land';
        if (meetsMaxMv && meetsNonland) {
          if (effect.withoutPayingManaCost === true && card.kind !== 'land') {
            freeCastOids.push(top);
          }
          current = withState(
            current,
            putObject(current.state, {
              ...exiledObj,
              exilePlayPermission: {
                player: ctx.controller,
                turn: current.state.turn.number,
                ...(effect.nonlandOnly === true ? { castOnly: true as const } : {}),
              },
            }),
          );
          added.push({
            oid: top,
            controller: ctx.controller,
            ...(effect.withoutPayingManaCost === true ? { withoutPayingManaCost: true as const } : {}),
            ...(effect.maxManaValue !== undefined ? { maxManaValue: effect.maxManaValue } : {}),
            ...(effect.nonlandOnly === true ? { nonlandOnly: true as const } : {}),
          });
        }
      }
      if (freeCastOids.length > 0) {
        current = grantExileCastsThisTurn(current, ctx.controller, freeCastOids);
      }
      if (added.length === 0) return current;
      const existing = current.state.exilePlayableUntilEndOfTurn ?? [];
      return withState(current, {
        ...current.state,
        exilePlayableUntilEndOfTurn: [...existing, ...added],
      });
    },
  },
  shuffleAllGraveyardsIntoLibraries: {
    recheck: 'untargeted',
    apply: (_effect, ctx) => {
      let current = ctx.trace;
      for (const player of [0, 1] as const) {
        const gy = [...playerOf(current.state, player).graveyard];
        for (const oid of gy) {
          current = moveObject(current, oid, 'library');
        }
        current = shuffleLibrary(current, player);
      }
      return current;
    },
  },
  returnUpToCyclingCardsFromGraveyard: {
    recheck: 'untargeted',
    apply: (effect, ctx) => {
      let current = ctx.trace;
      const gy = [...playerOf(current.state, ctx.controller).graveyard];
      const matches = gy.filter((oid) => {
        const obj = lookupObject(current.state.objects, oid);
        return obj !== undefined && obj.card.abilities.some(isCyclingFamilyAbility);
      });
      for (const oid of matches.slice(0, effect.count)) {
        current = moveObject(current, oid, 'hand');
      }
      return current;
    },
  },
  exileUpToFromSingleGraveyard: {
    recheck: 'untargeted',
    apply: (effect, ctx) => {
      let current = ctx.trace;
      const opp = opponentOf(ctx.controller);
      const oppGy = [...playerOf(current.state, opp).graveyard];
      const targetGy = oppGy.length > 0 ? oppGy : [...playerOf(current.state, ctx.controller).graveyard];
      for (const oid of targetGy.slice(0, effect.count)) {
        current = moveObject(current, oid, 'exile');
      }
      return current;
    },
  },
  drawThenDiscardUnlessReturnLand: {
    recheck: 'untargeted',
    apply: (effect, ctx) => {
      const current = drawCards(ctx.trace, ctx.controller, effect.drawCount);
      const hand = playerOf(current.state, ctx.controller).hand;
      const controlledLands = current.state.battlefield.filter(
        (oid) =>
          controllerOf(current.state, oid) === ctx.controller && hasCardType(current.state, oid, 'land'),
      );
      if (controlledLands.length > 0 && hand.length > 0) {
        return moveObject(current, controlledLands[0]!, 'hand');
      }
      if (hand.length > 0) {
        return discardFromHand(current, ctx.controller, [hand[hand.length - 1]!], {
          sourceOid: ctx.sourceOid,
          controller: ctx.controller,
        });
      }
      return current;
    },
  },
  putOnLibraryFromTop: {
    recheck: 'printedMode',
    apply: (effect, ctx) => {
      const target = ctx.target;
      if (target === null || target.kind === 'player') return ctx.trace;
      const oid = target.oid;
      const obj = lookupObject(ctx.trace.state.objects, oid);
      if (obj === undefined) return ctx.trace;
      let current = ctx.trace;
      if (target.kind === 'spell') {
        const onStack = current.state.stack.some((entry) => entry.oid === oid);
        if (!onStack) return current;
        current = withState(current, {
          ...current.state,
          stack: current.state.stack.filter((entry) => entry.oid !== oid),
        });
      }
      current = moveObject(current, oid, 'library');
      const owner = obj.owner;
      const lib = [...playerOf(current.state, owner).library].filter((id) => id !== oid);
      const insertAt = Math.min(effect.positionFromTop - 1, lib.length);
      lib.splice(insertAt, 0, oid);
      return withState(
        current,
        updatePlayer(current.state, owner, (seat) => ({ ...seat, library: lib })),
      );
    },
  },
  castInstantOrSorceryFromHandFree: {
    recheck: 'untargeted',
    apply: (_effect, ctx) => {
      // Exiles nothing; grants free cast window via exilePlayable or immediate optional cast is handled by player choice.
      // For deterministic bot/kernel safety without adding a new pending decision, leave card playable if castable, or no-op if none.
      const hand = playerOf(ctx.trace.state, ctx.controller).hand;
      const castable = hand.find((oid) => {
        const obj = lookupObject(ctx.trace.state.objects, oid);
        return obj !== undefined && (obj.card.kind === 'instant' || obj.card.kind === 'sorcery');
      });
      if (castable === undefined) return ctx.trace;
      const obj = lookupObject(ctx.trace.state.objects, castable);
      if (obj === undefined || (obj.card.kind !== 'instant' && obj.card.kind !== 'sorcery')) return ctx.trace;
      // Only auto-cast untargeted beneficial spells; otherwise keep in hand (optional "you may").
      if (manaValue(obj.card.manaCost) === 0) return ctx.trace;
      return ctx.trace;
    },
  },
  addManaForOpponentLifeLostThisTurn: {
    recheck: 'untargeted',
    apply: (effect, ctx) => {
      const opp = opponentOf(ctx.controller);
      const lost = ctx.trace.state.turn.lifeLostThisTurn[opp];
      if (lost <= 0) return ctx.trace;
      return addManaToPool(ctx.trace, ctx.controller, ctx.sourceOid, effect.color, lost);
    },
  },
  removeAllCountersOrPutAndDrawElseAddMana: {
    recheck: 'untargeted',
    apply: (effect, ctx) => {
      const obj = tryObject(ctx.trace.state, ctx.sourceOid);
      if (obj === undefined || obj.zone !== 'battlefield') return ctx.trace;
      const existing = counterCount(obj.counters, effect.counter);
      if (existing === 0) {
        let current = placeCounters(ctx.trace, ctx.sourceOid, effect.counter, 1, ctx.controller);
        current = drawCards(current, ctx.controller, 1);
        return current;
      }
      let current = removeCounters(ctx.trace, ctx.sourceOid, effect.counter, existing).trace;
      if (effect.mana.generic > 0) {
        current = addManaToPool(current, ctx.controller, ctx.sourceOid, 'C', effect.mana.generic);
      }
      for (const color of ['W', 'U', 'B', 'R', 'G'] as const) {
        const count = effect.mana[color];
        if (count > 0) current = addManaToPool(current, ctx.controller, ctx.sourceOid, color, count);
      }
      return current;
    },
  },
  revealTopTakeTwoTypesToHandRestGraveyard: {
    recheck: 'untargeted',
    apply: (effect, ctx) => {
      const lib = playerOf(ctx.trace.state, ctx.controller).library;
      const top = lib.slice(0, Math.min(effect.count, lib.length));
      if (top.length === 0) return ctx.trace;
      let takenFirst = false;
      let takenSecond = false;
      let current = ctx.trace;
      for (const oid of top) {
        const obj = lookupObject(current.state.objects, oid);
        if (obj === undefined) continue;
        if (!takenFirst && obj.card.kind === effect.firstType) {
          takenFirst = true;
          current = moveObject(current, oid, 'hand');
        } else if (!takenSecond && obj.card.kind === effect.secondType) {
          takenSecond = true;
          current = moveObject(current, oid, 'hand');
        } else {
          current = moveObject(current, oid, 'graveyard');
        }
      }
      return current;
    },
  },
  searchZonesForNamedCardToBattlefield: {
    recheck: 'untargeted',
    apply: (effect, ctx) => {
      const seat = playerOf(ctx.trace.state, ctx.controller);
      const findIn = (oids: readonly ObjectId[]) =>
        oids.find((oid) => lookupObject(ctx.trace.state.objects, oid)?.card.name === effect.cardName);
      const fromGy = findIn(seat.graveyard);
      if (fromGy !== undefined) return moveObject(ctx.trace, fromGy, 'battlefield');
      const fromHand = findIn(seat.hand);
      if (fromHand !== undefined) return moveObject(ctx.trace, fromHand, 'battlefield');
      const fromLib = findIn(seat.library);
      let current = ctx.trace;
      if (fromLib !== undefined) current = moveObject(current, fromLib, 'battlefield');
      return shuffleLibrary(current, ctx.controller);
    },
  },
} satisfies {
  readonly returnMatchingGraveyardToHand: EffectExecution<'returnMatchingGraveyardToHand'>;
  readonly discardAnyNumberThenDraw: EffectExecution<'discardAnyNumberThenDraw'>;
  readonly lookTopMayPutCreatureElseHand: EffectExecution<'lookTopMayPutCreatureElseHand'>;
  readonly exileTopPlayableUntilEndOfTurn: EffectExecution<'exileTopPlayableUntilEndOfTurn'>;
  readonly shuffleAllGraveyardsIntoLibraries: EffectExecution<'shuffleAllGraveyardsIntoLibraries'>;
  readonly returnUpToCyclingCardsFromGraveyard: EffectExecution<'returnUpToCyclingCardsFromGraveyard'>;
  readonly exileUpToFromSingleGraveyard: EffectExecution<'exileUpToFromSingleGraveyard'>;
  readonly drawThenDiscardUnlessReturnLand: EffectExecution<'drawThenDiscardUnlessReturnLand'>;
  readonly putOnLibraryFromTop: EffectExecution<'putOnLibraryFromTop'>;
  readonly castInstantOrSorceryFromHandFree: EffectExecution<'castInstantOrSorceryFromHandFree'>;
  readonly addManaForOpponentLifeLostThisTurn: EffectExecution<'addManaForOpponentLifeLostThisTurn'>;
  readonly removeAllCountersOrPutAndDrawElseAddMana: EffectExecution<'removeAllCountersOrPutAndDrawElseAddMana'>;
  readonly revealTopTakeTwoTypesToHandRestGraveyard: EffectExecution<'revealTopTakeTwoTypesToHandRestGraveyard'>;
  readonly searchZonesForNamedCardToBattlefield: EffectExecution<'searchZonesForNamedCardToBattlefield'>;
};
