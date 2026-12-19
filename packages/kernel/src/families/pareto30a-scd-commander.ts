/**
 * Pareto 30A CR-faithful kernel executions for Starter Commander Decks (`scd`)
 * and generalized Commander patterns.
 */
import { cardManaValue, type EffectOf } from '@mtg/dsl';
import { onlyObject, type ContinuousEffect } from '../continuous';
import { applyDamage, gainLife } from '../damage';
import type { DamageInstance } from '../damage-types';
import { destroyPermanent } from '../destruction';
import type { EffectExecution } from '../effects';
import { continuousEffectId, opponentOf, type ObjectId, type PlayerId } from '../ids';
import { characteristicsOf, controllerOf, hasSubtype, isCreatureObject } from '../layers';
import { loseLife } from '../life';
import { nextBelow } from '../rng';
import { discardFromHand } from '../scry';
import { apnapOrder } from '../state';
import { putObject, withState } from '../trace';
import { drawCards, getObject, moveObject, shuffleLibrary, tryObject, untapObject } from '../zones';

function noncombatDamage(
  sourceOid: ObjectId,
  controller: PlayerId,
  recipient: DamageInstance['recipient'],
  amount: number,
): DamageInstance {
  return {
    sourceOid,
    controller,
    recipient,
    amount,
    deathtouch: false,
    lifelink: false,
    combat: false,
    preventable: true,
  };
}

function cardHasSubtype(
  card: {
    readonly subtypes: readonly string[];
    readonly keywordAbilities?: readonly { readonly kind: string }[] | undefined;
  },
  subtype: string,
): boolean {
  if (card.subtypes.includes(subtype)) return true;
  return card.keywordAbilities?.some((k) => k.kind === 'changeling') === true;
}

export const pareto30aScdCommanderExecution = {
  // 1. CR 701.38: Goad each creature target player controls (Geode Rager).
  goadTargetPlayersCreatures: {
    recheck: 'printedMode',
    apply: (_effect: EffectOf<'goadTargetPlayersCreatures'>, ctx) => {
      const targetPlayer = ctx.target?.kind === 'player' ? ctx.target.player : opponentOf(ctx.controller);
      let current = ctx.trace;
      for (const oid of current.state.battlefield) {
        if (controllerOf(current.state, oid) !== targetPlayer) continue;
        if (!isCreatureObject(current.state, oid)) continue;
        const obj = getObject(current.state, oid);
        current = withState(
          current,
          putObject(current.state, { ...obj, goadedUntilNextTurnBy: ctx.controller }),
        );
      }
      return current;
    },
  } satisfies EffectExecution<'goadTargetPlayersCreatures'>,

  // 2. Conditional enhanced damage if triggering permanent has a subtype (Akoum Hellkite).
  dealDamageEnhancedIfTriggeringPermanentSubtype: {
    recheck: 'printedMode',
    apply: (effect: EffectOf<'dealDamageEnhancedIfTriggeringPermanentSubtype'>, ctx) => {
      if (ctx.target === null) return ctx.trace;
      const triggering = ctx.triggeringCreature;
      const enhanced =
        triggering !== undefined &&
        (tryObject(ctx.trace.state, triggering)?.zone === 'battlefield'
          ? hasSubtype(ctx.trace.state, triggering, effect.subtype)
          : tryObject(ctx.trace.state, triggering)?.card.subtypes.includes(effect.subtype) === true);
      const dmg = enhanced ? effect.enhancedAmount : effect.amount;
      const recipient: DamageInstance['recipient'] | null =
        ctx.target.kind === 'player'
          ? { kind: 'player', player: ctx.target.player }
          : ctx.target.kind === 'permanent'
            ? { kind: 'permanent', oid: ctx.target.oid }
            : null;
      if (recipient === null) return ctx.trace;
      return applyDamage(ctx.trace, [noncombatDamage(ctx.sourceOid, ctx.controller, recipient, dmg)]);
    },
  } satisfies EffectExecution<'dealDamageEnhancedIfTriggeringPermanentSubtype'>,

  // 3. Exile top cards equal to combat damage dealt; cast spells (or play cards) until end of turn (Dream Pillager).
  exileTopEqualToDamageAndCastUntilEndOfTurn: {
    recheck: 'untargeted',
    apply: (effect: EffectOf<'exileTopEqualToDamageAndCastUntilEndOfTurn'>, ctx) => {
      const count = ctx.triggeringDamageAmount ?? 0;
      if (count <= 0) return ctx.trace;
      const top = ctx.trace.state.players[ctx.controller].library.slice(0, count);
      return top.reduce((current, oid) => {
        const moved = moveObject(current, oid, 'exile');
        const obj = getObject(moved.state, oid);
        if (obj.zone !== 'exile') return moved;
        return withState(
          moved,
          putObject(moved.state, {
            ...obj,
            exilePlayPermission: {
              player: ctx.controller,
              turn: moved.state.turn.number,
              ...(effect.allowPlayLands === true ? {} : { castOnly: true as const }),
            },
          }),
        );
      }, ctx.trace);
    },
  } satisfies EffectExecution<'exileTopEqualToDamageAndCastUntilEndOfTurn'>,

  // 4. Mill N cards; if at least one <Subtype> card is milled, each opponent loses M life and you gain M life (Liliana +1).
  millCardsAndDrainIfSubtypeMilled: {
    recheck: 'untargeted',
    apply: (effect: EffectOf<'millCardsAndDrainIfSubtypeMilled'>, ctx) => {
      const top = ctx.trace.state.players[ctx.controller].library.slice(0, effect.count);
      let current = ctx.trace;
      let matchedSubtype = false;
      for (const oid of top) {
        const card = getObject(current.state, oid).card;
        if (cardHasSubtype(card, effect.subtype)) matchedSubtype = true;
        current = moveObject(current, oid, 'graveyard');
      }
      if (!matchedSubtype) return current;
      const opp = opponentOf(ctx.controller);
      current = loseLife(current, opp, effect.life);
      current = gainLife(current, ctx.controller, effect.life, false);
      return current;
    },
  } satisfies EffectExecution<'millCardsAndDrainIfSubtypeMilled'>,

  // 5. Turn-scoped permission to cast spells of a subtype from your graveyard (Liliana -3).
  grantCastSubtypeFromGraveyardThisTurn: {
    recheck: 'untargeted',
    apply: (effect: EffectOf<'grantCastSubtypeFromGraveyardThisTurn'>, ctx) => {
      const prev = ctx.trace.state.turn.castSubtypeFromGraveyardThisTurn ?? [];
      return withState(ctx.trace, {
        ...ctx.trace.state,
        turn: {
          ...ctx.trace.state.turn,
          castSubtypeFromGraveyardThisTurn: [...prev, { player: ctx.controller, subtype: effect.subtype }],
        },
      });
    },
  } satisfies EffectExecution<'grantCastSubtypeFromGraveyardThisTurn'>,

  // 6. Delayed end-step counters on triggering creature (Foe-Razer Regent).
  putCountersOnTriggeringCreatureAtNextEndStep: {
    recheck: 'untargeted',
    apply: (effect: EffectOf<'putCountersOnTriggeringCreatureAtNextEndStep'>, ctx) => {
      const oid = ctx.triggeringCreature;
      if (oid === undefined) return ctx.trace;
      const obj = tryObject(ctx.trace.state, oid);
      if (obj === undefined || obj.zone !== 'battlefield') return ctx.trace;
      const prev = ctx.trace.state.delayedEndStepCounters ?? [];
      return withState(ctx.trace, {
        ...ctx.trace.state,
        delayedEndStepCounters: [
          ...prev,
          { oid, incarnation: obj.incarnation ?? 0, counter: effect.counter, count: effect.count },
        ],
      });
    },
  } satisfies EffectExecution<'putCountersOnTriggeringCreatureAtNextEndStep'>,

  // 7. Target player shuffles any number of target cards from their graveyard into their library (Loaming Shaman).
  targetPlayerShufflesGraveyardCardsIntoLibrary: {
    recheck: 'printedMode',
    apply: (_effect: EffectOf<'targetPlayerShufflesGraveyardCardsIntoLibrary'>, ctx) => {
      const targetPlayer = ctx.target?.kind === 'player' ? ctx.target.player : ctx.controller;
      const graveyard = [...ctx.trace.state.players[targetPlayer].graveyard];
      let current = ctx.trace;
      for (const oid of graveyard) {
        current = moveObject(current, oid, 'library');
      }
      return shuffleLibrary(current, targetPlayer);
    },
  } satisfies EffectExecution<'targetPlayerShufflesGraveyardCardsIntoLibrary'>,

  // 8. Destroy all creatures, return one put into a graveyard this way as a <color> <Subtype> in addition, exile self (Necromantic Selection).
  destroyAllCreaturesReturnOneAsColorSubtypeAndExileSelf: {
    recheck: 'untargeted',
    apply: (effect: EffectOf<'destroyAllCreaturesReturnOneAsColorSubtypeAndExileSelf'>, ctx) => {
      const creatures = ctx.trace.state.battlefield.filter((oid) => isCreatureObject(ctx.trace.state, oid));
      let current = ctx.trace;
      const killedCards: ObjectId[] = [];
      for (const oid of creatures) {
        const before = tryObject(current.state, oid);
        if (before === undefined || before.zone !== 'battlefield') continue;
        current = destroyPermanent(current, oid, 'destroyEffect');
        const after = tryObject(current.state, oid);
        if (
          after !== undefined &&
          after.zone === 'graveyard' &&
          !after.token &&
          after.card.kind === 'creature'
        ) {
          killedCards.push(oid);
        }
      }
      if (killedCards.length > 0) {
        // Choose highest mana value (tie-break by power) deterministically.
        killedCards.sort((a, b) => {
          const ca = getObject(current.state, a).card;
          const cb = getObject(current.state, b).card;
          const mvDiff = cardManaValue(cb) - cardManaValue(ca);
          if (mvDiff !== 0) return mvDiff;
          const pa = ca.kind === 'creature' ? (ca.power ?? 0) : 0;
          const pb = cb.kind === 'creature' ? (cb.power ?? 0) : 0;
          return pb - pa;
        });
        const chosen = killedCards[0]!;
        current = moveObject(current, chosen, 'battlefield', { controller: ctx.controller });
        const entered = tryObject(current.state, chosen);
        if (entered?.zone === 'battlefield') {
          let nextId = current.state.nextId;
          const addColor: ContinuousEffect = {
            id: continuousEffectId(nextId++),
            kind: 'colorChange',
            layer: '5',
            affects: onlyObject(chosen),
            setColors: null,
            addColors: [effect.color],
            duration: 'permanent',
            timestamp: nextId,
            sourceOid: ctx.sourceOid,
            enabledWhile: null,
          };
          const addSubtype: ContinuousEffect = {
            id: continuousEffectId(nextId++),
            kind: 'typeChange',
            layer: '4',
            affects: onlyObject(chosen),
            addTypes: [],
            removeTypes: [],
            addSubtypes: [effect.subtype],
            removeAllSubtypes: false,
            duration: 'permanent',
            timestamp: nextId,
            sourceOid: ctx.sourceOid,
            enabledWhile: null,
          };
          current = withState(current, {
            ...current.state,
            nextId,
            continuous: [...current.state.continuous, addColor, addSubtype],
          });
        }
      }
      const selfObj = tryObject(current.state, ctx.sourceOid);
      if (selfObj !== undefined && selfObj.zone === 'stack') {
        current = moveObject(current, ctx.sourceOid, 'exile');
      }
      return current;
    },
  } satisfies EffectExecution<'destroyAllCreaturesReturnOneAsColorSubtypeAndExileSelf'>,

  // 9. Put target creature card from defending player's graveyard onto the battlefield under your control (Rakshasa Debaser).
  reanimateTargetCreatureFromDefendingPlayerGraveyard: {
    recheck: 'printedMode',
    apply: (_effect: EffectOf<'reanimateTargetCreatureFromDefendingPlayerGraveyard'>, ctx) => {
      if (ctx.target?.kind !== 'card') return ctx.trace;
      const obj = tryObject(ctx.trace.state, ctx.target.oid);
      if (
        obj === undefined ||
        obj.zone !== 'graveyard' ||
        obj.owner === ctx.controller ||
        obj.card.kind !== 'creature'
      ) {
        return ctx.trace;
      }
      return moveObject(ctx.trace, ctx.target.oid, 'battlefield', { controller: ctx.controller });
    },
  } satisfies EffectExecution<'reanimateTargetCreatureFromDefendingPlayerGraveyard'>,

  // 10. Each opponent discards a card; each player who discarded greatest MV loses that much life (Scythe Specter).
  eachOpponentDiscardsGreatestMvLosesLife: {
    recheck: 'untargeted',
    apply: (_effect: EffectOf<'eachOpponentDiscardsGreatestMvLosesLife'>, ctx) => {
      const opp = opponentOf(ctx.controller);
      const hand = ctx.trace.state.players[opp].hand;
      if (hand.length === 0) return ctx.trace;
      // Opponent discards lowest-MV card deterministically.
      let pick = hand[0]!;
      let pickMv = cardManaValue(getObject(ctx.trace.state, pick).card);
      for (const oid of hand.slice(1)) {
        const mv = cardManaValue(getObject(ctx.trace.state, oid).card);
        if (mv < pickMv) {
          pick = oid;
          pickMv = mv;
        }
      }
      let current = discardFromHand(ctx.trace, opp, [pick], null);
      if (pickMv > 0) {
        current = loseLife(current, opp, pickMv);
      }
      return current;
    },
  } satisfies EffectExecution<'eachOpponentDiscardsGreatestMvLosesLife'>,

  // 11. Draw a card, each other player may draw, deal N damage to random opponent per draw (Explosion of Riches).
  drawAndEachOtherPlayerMayDrawDamageRandomOpponentPerDraw: {
    recheck: 'untargeted',
    apply: (effect: EffectOf<'drawAndEachOtherPlayerMayDrawDamageRandomOpponentPerDraw'>, ctx) => {
      let current = ctx.trace;
      let drawnCount = 0;
      if (current.state.players[ctx.controller].library.length > 0) {
        current = drawCards(current, ctx.controller, 1);
        drawnCount += 1;
      }
      const opp = opponentOf(ctx.controller);
      if (current.state.players[opp].library.length > 0) {
        current = drawCards(current, opp, 1);
        drawnCount += 1;
      }
      for (let i = 0; i < drawnCount; i++) {
        current = applyDamage(current, [
          noncombatDamage(ctx.sourceOid, ctx.controller, { kind: 'player', player: opp }, effect.damage),
        ]);
      }
      return current;
    },
  } satisfies EffectExecution<'drawAndEachOtherPlayerMayDrawDamageRandomOpponentPerDraw'>,

  // 12. Choose a player at random; they exile an instant or sorcery from their graveyard, copy it, cast free (Wildfire Devils).
  randomPlayerExilesInstantOrSorceryCopyCastFree: {
    recheck: 'untargeted',
    apply: (_effect: EffectOf<'randomPlayerExilesInstantOrSorceryCopyCastFree'>, ctx) => {
      const seats = apnapOrder(ctx.trace.state);
      const [idx, nextRng] = nextBelow(ctx.trace.state.rng, seats.length);
      let current = withState(ctx.trace, { ...ctx.trace.state, rng: nextRng });
      const chosenPlayer: PlayerId = seats[idx] ?? ctx.controller;
      const match = current.state.players[chosenPlayer].graveyard.find((oid) => {
        const kind = getObject(current.state, oid).card.kind;
        return kind === 'instant' || kind === 'sorcery';
      });
      if (match === undefined) return current;
      current = moveObject(current, match, 'exile');
      const exiled = tryObject(current.state, match);
      if (exiled === undefined || exiled.zone !== 'exile') return current;
      return withState(
        current,
        putObject(current.state, {
          ...exiled,
          exileCastPermission: { player: ctx.controller, turn: current.state.turn.number },
        }),
      );
    },
  } satisfies EffectExecution<'randomPlayerExilesInstantOrSorceryCopyCastFree'>,

  // 13. Triggering player draws N cards and gains control of source permanent; untap it (Coveted Jewel).
  triggeringPlayerDrawsGainsControlAndUntapsSelf: {
    recheck: 'untargeted',
    apply: (effect: EffectOf<'triggeringPlayerDrawsGainsControlAndUntapsSelf'>, ctx) => {
      const winner = ctx.triggeringPlayer ?? opponentOf(ctx.controller);
      let current = drawCards(ctx.trace, winner, effect.drawCount);
      const self = tryObject(current.state, ctx.sourceOid);
      if (
        self !== undefined &&
        self.zone === 'battlefield' &&
        (ctx.sourceBattlefieldIncarnation === undefined ||
          (self.incarnation ?? 0) === ctx.sourceBattlefieldIncarnation)
      ) {
        const nextId = current.state.nextId;
        const controlEffect: ContinuousEffect = {
          id: continuousEffectId(nextId),
          kind: 'control',
          layer: '2',
          affects: onlyObject(ctx.sourceOid),
          controller: winner,
          duration: 'permanent',
          timestamp: nextId,
          sourceOid: ctx.sourceOid,
          enabledWhile: null,
        };
        current = withState(current, {
          ...current.state,
          nextId: nextId + 1,
          continuous: [...current.state.continuous, controlEffect],
        });
        if (characteristicsOf(current.state, ctx.sourceOid).controller === winner) {
          current = untapObject(current, ctx.sourceOid);
        }
      }
      return current;
    },
  } satisfies EffectExecution<'triggeringPlayerDrawsGainsControlAndUntapsSelf'>,
} as const;
