/**
 * Pareto 32A CR-faithful kernel executions for generalized `trigger.event`
 * and `trigger.step` effect families.
 */
import { isGrantableKeywordAbilityKind, type Color, type EffectOf, type GrantableKeyword } from '@mtg/dsl';
import { objectFilter, onlyObject, type AbilityChangeEffect, type ContinuousEffect } from '../continuous';
import { placeCounters } from '../counters';
import { applyDamage, gainLife } from '../damage';
import type { DamageInstance } from '../damage-types';
import { destroyPermanent, sacrificePermanent } from '../destruction';
import type { EffectExecution } from '../effects';
import { grantExileCastsThisTurn } from '../exile-casting';
import { continuousEffectId, opponentOf, type ObjectId, type PlayerId } from '../ids';
import {
  characteristicsOf,
  controllerOf,
  hasCardType,
  hasSubtype,
  isCreatureObject,
  powerOf,
} from '../layers';
import { loseLife } from '../life';
import { addManaToPool, executePayment, planPayment } from '../mana';
import { endGameWith } from '../sba';
import { discardFromHand } from '../scry';
import type { DelayedTokenDeparture } from '../state';
import { emit, playerOf, putObject, updatePlayer, withState, type Trace } from '../trace';
import { transformSourceOf } from '../transform';
import {
  drawCards,
  moveObject,
  putOnLibrary,
  skipNextUntap,
  tapObject,
  tryObject,
  untapObject,
} from '../zones';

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

function grantKeywordsEot(
  trace: Trace,
  sourceOid: ObjectId,
  oids: readonly ObjectId[],
  keywords: readonly GrantableKeyword[],
): Trace {
  if (oids.length === 0 || keywords.length === 0) return trace;
  const id = continuousEffectId(trace.state.nextId);
  const plain = keywords.filter((k) => !isGrantableKeywordAbilityKind(k));
  const abilityKws = keywords.filter((k) => isGrantableKeywordAbilityKind(k)).map((k) => ({ kind: k }));
  const mod: AbilityChangeEffect = {
    id,
    kind: 'abilityChange',
    layer: '6',
    affects: objectFilter({ oids: [...oids] }),
    addKeywords: plain,
    removeKeywords: [],
    addKeywordAbilities: abilityKws,
    removeKeywordAbilities: [],
    addAbilities: [],
    prohibitActivation: false,
    removeAll: false,
    duration: 'endOfTurn',
    timestamp: trace.state.nextId,
    sourceOid,
    enabledWhile: null,
  };
  return withState(trace, {
    ...trace.state,
    nextId: trace.state.nextId + 1,
    continuous: [...trace.state.continuous, mod],
  });
}

function pumpOidsEot(
  trace: Trace,
  sourceOid: ObjectId,
  oids: readonly ObjectId[],
  power: number,
  toughness: number,
): Trace {
  if (oids.length === 0) return trace;
  const id = continuousEffectId(trace.state.nextId);
  const mod: ContinuousEffect = {
    id,
    kind: 'ptMod',
    layer: '7c',
    affects: oids.length === 1 ? onlyObject(oids[0]!) : objectFilter({ oids: [...oids] }),
    power,
    toughness,
    duration: 'endOfTurn',
    timestamp: trace.state.nextId,
    sourceOid,
    enabledWhile: null,
  };
  return withState(trace, {
    ...trace.state,
    nextId: trace.state.nextId + 1,
    continuous: [...trace.state.continuous, mod],
  });
}

function counterTopStackObject(trace: Trace, spellsOnly: boolean): Trace {
  let idx = -1;
  for (let i = trace.state.stack.length - 1; i >= 0; i -= 1) {
    const item = trace.state.stack[i]!;
    if (!spellsOnly || item.ability === null) {
      idx = i;
      break;
    }
  }
  if (idx < 0) return trace;
  const entry = trace.state.stack[idx]!;
  const remaining = [...trace.state.stack.slice(0, idx), ...trace.state.stack.slice(idx + 1)];
  let current = withState(trace, { ...trace.state, stack: remaining });
  if (entry.ability === null && tryObject(current.state, entry.oid)?.zone === 'stack') {
    current = moveObject(current, entry.oid, 'graveyard');
  }
  return current;
}

function addManaFromCost(
  trace: Trace,
  player: PlayerId,
  sourceOid: ObjectId,
  mana: {
    readonly generic: number;
    readonly W: number;
    readonly U: number;
    readonly B: number;
    readonly R: number;
    readonly G: number;
    readonly C?: number | undefined;
  },
): Trace {
  let current = trace;
  for (const color of ['W', 'U', 'B', 'R', 'G'] as const) {
    if (mana[color] > 0) {
      current = addManaToPool(current, player, sourceOid, color, mana[color]);
    }
  }
  if ((mana.C ?? 0) > 0) {
    current = addManaToPool(current, player, sourceOid, 'C', mana.C!);
  }
  return current;
}

function applyDamageToTarget(
  trace: Trace,
  sourceOid: ObjectId,
  controller: PlayerId,
  target: { readonly kind: string; readonly oid?: ObjectId; readonly player?: PlayerId } | null,
  amount: number,
): Trace {
  if (amount <= 0) return trace;
  if (target?.kind === 'permanent' && target.oid !== undefined) {
    return applyDamage(trace, [
      noncombatDamage(sourceOid, controller, { kind: 'permanent', oid: target.oid }, amount),
    ]);
  }
  const player =
    target?.kind === 'player' && target.player !== undefined ? target.player : opponentOf(controller);
  return applyDamage(trace, [noncombatDamage(sourceOid, controller, { kind: 'player', player }, amount)]);
}

function playerControlsCommander(trace: Trace, player: PlayerId): boolean {
  const cmdOid = trace.state.commander?.cards[player];
  return (
    cmdOid !== undefined &&
    trace.state.battlefield.includes(cmdOid) &&
    controllerOf(trace.state, cmdOid) === player
  );
}

export const pareto32aTriggerEventsExecution = {
  sacrificeSelfUnlessCost: {
    recheck: 'untargeted',
    apply: (effect: EffectOf<'sacrificeSelfUnlessCost'>, ctx) => {
      const src = tryObject(ctx.trace.state, ctx.sourceOid);
      if (src?.zone !== 'battlefield') return ctx.trace;
      const current = ctx.trace;
      switch (effect.cost.kind) {
        case 'payMana': {
          const plan = planPayment(current.state, ctx.controller, effect.cost.mana);
          if (plan !== null) {
            return executePayment(current, ctx.controller, effect.cost.mana, plan);
          }
          return sacrificePermanent(current, ctx.sourceOid, ctx.controller);
        }
        case 'payLife': {
          if (playerOf(current.state, ctx.controller).life > effect.cost.life) {
            return loseLife(current, ctx.controller, effect.cost.life);
          }
          return sacrificePermanent(current, ctx.sourceOid, ctx.controller);
        }
        case 'sacrificeSubtype': {
          const sub = effect.cost.subtype;
          const victim = current.state.battlefield.find(
            (oid) =>
              oid !== ctx.sourceOid &&
              controllerOf(current.state, oid) === ctx.controller &&
              hasSubtype(current.state, oid, sub),
          );
          if (victim !== undefined) {
            return sacrificePermanent(current, victim, ctx.controller);
          }
          return sacrificePermanent(current, ctx.sourceOid, ctx.controller);
        }
        case 'sacrificeCreature': {
          const victim = current.state.battlefield.find(
            (oid) =>
              oid !== ctx.sourceOid &&
              controllerOf(current.state, oid) === ctx.controller &&
              isCreatureObject(current.state, oid),
          );
          if (victim !== undefined) {
            return sacrificePermanent(current, victim, ctx.controller);
          }
          return sacrificePermanent(current, ctx.sourceOid, ctx.controller);
        }
        case 'discardCard': {
          const hand = playerOf(current.state, ctx.controller).hand;
          const candidate =
            effect.cost.cardType === 'land'
              ? hand.find((oid) => tryObject(current.state, oid)?.card.kind === 'land')
              : hand[0];
          if (candidate !== undefined) {
            return discardFromHand(current, ctx.controller, [candidate], null);
          }
          return sacrificePermanent(current, ctx.sourceOid, ctx.controller);
        }
      }
    },
  } satisfies EffectExecution<'sacrificeSelfUnlessCost'>,

  addBonusManaFromTappedLand: {
    recheck: 'untargeted',
    apply: (effect: EffectOf<'addBonusManaFromTappedLand'>, ctx) => {
      let current = ctx.trace;
      const recipient =
        effect.recipient === 'thatPlayer' ? (ctx.triggeringPlayer ?? ctx.controller) : ctx.controller;
      if (effect.mode === 'fixedMana' && effect.mana !== undefined) {
        current = addManaFromCost(current, recipient, ctx.sourceOid, effect.mana);
      } else {
        current = addManaToPool(current, recipient, ctx.sourceOid, 'G', 1);
      }
      if (effect.alsoDamagePlayer !== undefined && effect.alsoDamagePlayer > 0) {
        const dmgSource =
          effect.damageSource === 'tappedLand' && ctx.triggeringCreature !== undefined
            ? ctx.triggeringCreature
            : ctx.sourceOid;
        current = applyDamage(current, [
          noncombatDamage(
            dmgSource,
            ctx.controller,
            { kind: 'player', player: recipient },
            effect.alsoDamagePlayer,
          ),
        ]);
      }
      return current;
    },
  } satisfies EffectExecution<'addBonusManaFromTappedLand'>,

  triggeringEventScalingAction: {
    recheck: 'untargeted',
    apply: (effect: EffectOf<'triggeringEventScalingAction'>, ctx) => {
      const amount = Math.max(0, ctx.triggeringDamageAmount ?? 0);
      let current = ctx.trace;
      const counter = effect.counter ?? 'plusOnePlusOne';
      switch (effect.mode) {
        case 'putCountersEqualToEventAmountOnSelf': {
          if (amount <= 0) return current;
          if (tryObject(current.state, ctx.sourceOid)?.zone !== 'battlefield') return current;
          return placeCounters(current, ctx.sourceOid, counter, amount, ctx.controller);
        }
        case 'putCountersEqualToEventAmountOnEachControlledCreature': {
          if (amount <= 0) return current;
          for (const oid of current.state.battlefield) {
            if (controllerOf(current.state, oid) === ctx.controller && isCreatureObject(current.state, oid)) {
              current = placeCounters(current, oid, counter, amount, ctx.controller);
            }
          }
          return current;
        }
        case 'drawEqualToEventAmount':
          return amount > 0 ? drawCards(current, ctx.controller, amount) : current;
        case 'exileTopPlayThisTurnEqualToEventAmount': {
          if (amount <= 0) return current;
          const top = playerOf(current.state, ctx.controller).library.slice(0, amount);
          for (const cardOid of top) {
            current = moveObject(current, cardOid, 'exile');
          }
          return grantExileCastsThisTurn(current, ctx.controller, top);
        }
        case 'gainLifeEqualToEventAmount':
          return amount > 0 ? gainLife(current, ctx.controller, amount, false) : current;
        case 'dealDamageEqualToEventAmount':
          return applyDamageToTarget(current, ctx.sourceOid, ctx.controller, ctx.target, amount);
        case 'pumpSelfEqualToTriggeringSpellMv': {
          if (amount <= 0 || tryObject(current.state, ctx.sourceOid)?.zone !== 'battlefield') return current;
          return pumpOidsEot(current, ctx.sourceOid, [ctx.sourceOid], amount, amount);
        }
        case 'pumpTriggeringCreaturePerControlledSubtype': {
          const targetOid = ctx.triggeringCreature;
          if (targetOid === undefined || tryObject(current.state, targetOid)?.zone !== 'battlefield') {
            return current;
          }
          const sub = effect.subtype ?? '';
          const count = current.state.battlefield.filter(
            (oid) =>
              controllerOf(current.state, oid) === ctx.controller && hasSubtype(current.state, oid, sub),
          ).length;
          if (count === 0) return current;
          return pumpOidsEot(
            current,
            ctx.sourceOid,
            [targetOid],
            (effect.power ?? 1) * count,
            (effect.toughness ?? 0) * count,
          );
        }
        case 'pumpTriggeringCreaturePerControlledCreatures': {
          const targetOid = ctx.triggeringCreature;
          if (targetOid === undefined || tryObject(current.state, targetOid)?.zone !== 'battlefield') {
            return current;
          }
          const count = current.state.battlefield.filter(
            (oid) =>
              controllerOf(current.state, oid) === ctx.controller && isCreatureObject(current.state, oid),
          ).length;
          if (count === 0) return current;
          return pumpOidsEot(current, ctx.sourceOid, [targetOid], count, count);
        }
        case 'pumpSelfEqualToGreatestOtherPower': {
          if (tryObject(current.state, ctx.sourceOid)?.zone !== 'battlefield') return current;
          let maxP = 0;
          for (const oid of current.state.battlefield) {
            if (
              oid !== ctx.sourceOid &&
              controllerOf(current.state, oid) === ctx.controller &&
              isCreatureObject(current.state, oid)
            ) {
              maxP = Math.max(maxP, powerOf(current.state, oid));
            }
          }
          if (maxP <= 0) return current;
          return pumpOidsEot(current, ctx.sourceOid, [ctx.sourceOid], maxP, maxP);
        }
        case 'triggeringCreatureDealsPowerDamage': {
          const trigOid = ctx.triggeringCreature ?? ctx.sourceOid;
          const trigObj = tryObject(current.state, trigOid);
          const p =
            trigObj?.zone === 'battlefield'
              ? Math.max(0, powerOf(current.state, trigOid))
              : trigObj?.card.kind === 'creature'
                ? Math.max(0, trigObj.card.power)
                : 0;
          return applyDamageToTarget(current, trigOid, ctx.controller, ctx.target, p);
        }
        case 'eachOpponentLosesLifeEqualToAttackers': {
          const opp = opponentOf(ctx.controller);
          const count = current.state.combat.attacks.filter((a) => a.defender === opp).length;
          return count > 0 ? loseLife(current, opp, count) : current;
        }
        case 'putCountersEqualToSelfPowerOnTarget': {
          const targetOid = ctx.target?.kind === 'permanent' ? ctx.target.oid : undefined;
          if (targetOid === undefined || tryObject(current.state, targetOid)?.zone !== 'battlefield') {
            return current;
          }
          const p = Math.max(0, powerOf(current.state, ctx.sourceOid));
          return p > 0 ? placeCounters(current, targetOid, counter, p, ctx.controller) : current;
        }
        case 'millTargetEqualToSelfPower': {
          const p = Math.max(0, powerOf(current.state, ctx.sourceOid));
          const targetPlayer = ctx.target?.kind === 'player' ? ctx.target.player : opponentOf(ctx.controller);
          const toMill = playerOf(current.state, targetPlayer).library.slice(0, p);
          for (const cardOid of toMill) {
            current = moveObject(current, cardOid, 'graveyard');
          }
          return current;
        }
        case 'gainLifeAndDrainEqualToSagaMv': {
          if (amount <= 0) return current;
          current = loseLife(current, opponentOf(ctx.controller), amount);
          return gainLife(current, ctx.controller, amount, false);
        }
        case 'putCountersEqualToTriggeringCreaturePowerOnSelf': {
          const trigOid = ctx.triggeringCreature;
          if (trigOid === undefined || tryObject(current.state, trigOid)?.zone !== 'battlefield') {
            return current;
          }
          const p = Math.max(0, powerOf(current.state, trigOid));
          return p > 0 ? placeCounters(current, trigOid, counter, p, ctx.controller) : current;
        }
        case 'triggeringCreatureDealsPowerDamageToEachOpponent': {
          const trigOid = ctx.triggeringCreature ?? ctx.sourceOid;
          const trigObj = tryObject(current.state, trigOid);
          const p =
            trigObj?.zone === 'battlefield'
              ? Math.max(0, powerOf(current.state, trigOid))
              : trigObj?.card.kind === 'creature'
                ? Math.max(0, trigObj.card.power)
                : 0;
          if (p <= 0) return current;
          return applyDamage(current, [
            noncombatDamage(
              trigOid,
              ctx.controller,
              { kind: 'player', player: opponentOf(ctx.controller) },
              p,
            ),
          ]);
        }
      }
    },
  } satisfies EffectExecution<'triggeringEventScalingAction'>,

  triggeringPermanentAction: {
    recheck: 'untargeted',
    apply: (effect: EffectOf<'triggeringPermanentAction'>, ctx) => {
      const targetOid = ctx.triggeringCreature;
      let current = ctx.trace;
      const counter = effect.counter ?? 'plusOnePlusOne';
      const n = effect.amount ?? 1;
      if (targetOid === undefined) return current;
      const obj = tryObject(current.state, targetOid);
      switch (effect.mode) {
        case 'putCounters':
          if (obj?.zone !== 'battlefield') return current;
          return placeCounters(current, targetOid, counter, n, ctx.controller);
        case 'putCounterOnItAndSelf':
          if (obj?.zone === 'battlefield') {
            current = placeCounters(current, targetOid, counter, n, ctx.controller);
          }
          if (tryObject(current.state, ctx.sourceOid)?.zone === 'battlefield') {
            current = placeCounters(current, ctx.sourceOid, counter, n, ctx.controller);
          }
          return current;
        case 'putCounterAndGrantKeywordUntilEot':
          if (obj?.zone !== 'battlefield') return current;
          current = placeCounters(current, targetOid, counter, n, ctx.controller);
          return grantKeywordsEot(current, ctx.sourceOid, [targetOid], effect.keywords ?? ['haste']);
        case 'destroy':
          if (obj?.zone !== 'battlefield') return current;
          return destroyPermanent(current, targetOid, 'destroyEffect');
        case 'destroyUnlessControllerPays': {
          if (obj?.zone !== 'battlefield') return current;
          const ctrl = controllerOf(current.state, targetOid);
          if (effect.cost !== undefined) {
            const plan = planPayment(current.state, ctrl, effect.cost);
            if (plan !== null) return executePayment(current, ctrl, effect.cost, plan);
          }
          return destroyPermanent(current, targetOid, 'destroyEffect');
        }
        case 'exile':
          if (obj === undefined || obj.zone === 'exile') return current;
          return moveObject(current, targetOid, 'exile');
        case 'returnToHand':
          if (obj?.zone !== 'battlefield') return current;
          return moveObject(current, targetOid, 'hand');
        case 'untap':
          if (obj?.zone !== 'battlefield') return current;
          return untapObject(current, targetOid);
        case 'tapAndFreeze':
          if (obj?.zone !== 'battlefield') return current;
          current = tapObject(current, targetOid);
          return skipNextUntap(current, targetOid);
        case 'pumpUntilEot':
          if (obj?.zone !== 'battlefield') return current;
          return pumpOidsEot(current, ctx.sourceOid, [targetOid], effect.power ?? 1, effect.toughness ?? 1);
        case 'pumpAndGrantKeywordsUntilEot':
          if (obj?.zone !== 'battlefield') return current;
          current = pumpOidsEot(
            current,
            ctx.sourceOid,
            [targetOid],
            effect.power ?? 1,
            effect.toughness ?? 0,
          );
          return grantKeywordsEot(current, ctx.sourceOid, [targetOid], effect.keywords ?? ['haste']);
        case 'grantKeywordsUntilEot':
          if (obj?.zone !== 'battlefield') return current;
          return grantKeywordsEot(current, ctx.sourceOid, [targetOid], effect.keywords ?? ['trample']);
        case 'explore': {
          if (obj?.zone !== 'battlefield') return current;
          const ctrl = controllerOf(current.state, targetOid);
          const topOid = playerOf(current.state, ctrl).library[0];
          if (topOid === undefined) return current;
          const topCard = tryObject(current.state, topOid)?.card;
          if (topCard?.kind === 'land') {
            current = moveObject(current, topOid, 'hand');
            return emit(current, { type: 'explored', player: ctrl, oid: targetOid, land: true });
          }
          current = placeCounters(current, targetOid, 'plusOnePlusOne', 1, ctrl);
          return emit(current, { type: 'explored', player: ctrl, oid: targetOid, land: false });
        }
        case 'putOnTopOfLibrary':
          if (obj?.zone !== 'battlefield') return current;
          return putOnLibrary(current, targetOid, 'top');
        case 'gainControlUntilNextTurn': {
          if (obj?.zone !== 'battlefield') return current;
          const id = continuousEffectId(current.state.nextId);
          const ctrlEff: ContinuousEffect = {
            id,
            kind: 'control',
            layer: '2',
            affects: onlyObject(targetOid),
            controller: ctx.controller,
            duration: { untilNextTurnOf: ctx.controller },
            timestamp: current.state.nextId,
            sourceOid: ctx.sourceOid,
            enabledWhile: null,
          };
          return withState(current, {
            ...current.state,
            nextId: current.state.nextId + 1,
            continuous: [...current.state.continuous, ctrlEff],
          });
        }
        case 'gainControlAtEndOfCombat': {
          if (obj?.zone !== 'battlefield') return current;
          const id = continuousEffectId(current.state.nextId);
          const ctrlEff: ContinuousEffect = {
            id,
            kind: 'control',
            layer: '2',
            affects: onlyObject(targetOid),
            controller: ctx.controller,
            duration: 'permanent',
            timestamp: current.state.nextId,
            sourceOid: ctx.sourceOid,
            enabledWhile: null,
          };
          return withState(current, {
            ...current.state,
            nextId: current.state.nextId + 1,
            continuous: [...current.state.continuous, ctrlEff],
          });
        }
        case 'dealDamage':
          if (obj?.zone !== 'battlefield') return current;
          return applyDamage(current, [
            noncombatDamage(ctx.sourceOid, ctx.controller, { kind: 'permanent', oid: targetOid }, n),
          ]);
        case 'removeFromCombatAndUntap': {
          if (obj?.zone !== 'battlefield') return current;
          current = untapObject(current, targetOid);
          return withState(current, {
            ...current.state,
            combat: {
              ...current.state.combat,
              attacks: current.state.combat.attacks.filter((a) => a.oid !== targetOid),
              blocks: current.state.combat.blocks
                .filter((b) => b.attacker !== targetOid)
                .map((b) => ({ ...b, blockers: b.blockers.filter((id) => id !== targetOid) })),
            },
          });
        }
        case 'returnFromGraveyardToBattlefieldWithCounter': {
          if (obj?.zone !== 'graveyard') return current;
          current = moveObject(current, targetOid, 'battlefield', { controller: obj.owner });
          return placeCounters(current, targetOid, counter, n, ctx.controller);
        }
        case 'transformIt': {
          if (obj?.zone !== 'battlefield') return current;
          return transformSourceOf(current, { sourceCard: obj.card }, targetOid);
        }
      }
    },
  } satisfies EffectExecution<'triggeringPermanentAction'>,

  returnSelfFromGraveyardAction: {
    recheck: 'untargeted',
    apply: (effect: EffectOf<'returnSelfFromGraveyardAction'>, ctx) => {
      const obj = tryObject(ctx.trace.state, ctx.sourceOid);
      if (obj?.zone !== 'graveyard') return ctx.trace;
      let current = ctx.trace;
      if (effect.payMana !== undefined) {
        const plan = planPayment(current.state, ctx.controller, effect.payMana);
        if (plan === null) return current;
        current = executePayment(current, ctx.controller, effect.payMana, plan);
      }
      if (effect.payLife !== undefined) {
        if (playerOf(current.state, ctx.controller).life <= effect.payLife) return current;
        current = loseLife(current, ctx.controller, effect.payLife);
      }
      if (effect.destination === 'hand') {
        return moveObject(current, ctx.sourceOid, 'hand');
      }
      current = moveObject(current, ctx.sourceOid, 'battlefield', {
        controller: ctx.controller,
        tapped: effect.tappedAndAttacking === true,
      });
      if (effect.withCounter !== undefined) {
        current = placeCounters(current, ctx.sourceOid, effect.withCounter, 1, ctx.controller);
      }
      if (effect.tappedAndAttacking === true) {
        const opp = opponentOf(ctx.controller);
        current = withState(current, {
          ...current.state,
          combat: {
            ...current.state.combat,
            attacks: [...current.state.combat.attacks, { oid: ctx.sourceOid, defender: opp }],
          },
        });
      }
      return current;
    },
  } satisfies EffectExecution<'returnSelfFromGraveyardAction'>,

  triggeringPlayerEventAction: {
    recheck: 'untargeted',
    apply: (effect: EffectOf<'triggeringPlayerEventAction'>, ctx) => {
      const player = ctx.triggeringPlayer ?? opponentOf(ctx.controller);
      let current = ctx.trace;
      const n = effect.amount ?? 1;
      switch (effect.mode) {
        case 'loseLife':
          return loseLife(current, player, n);
        case 'loseLifeAndYouGain':
          current = loseLife(current, player, n);
          return gainLife(current, ctx.controller, n, false);
        case 'mayDraw':
        case 'drawAdditional':
          return drawCards(current, player, n);
        case 'drawAdditionalThenDiscard': {
          current = drawCards(current, player, n);
          const hand = playerOf(current.state, player).hand;
          return hand.length > 0 ? discardFromHand(current, player, [hand[0]!], null) : current;
        }
        case 'dealDamage':
          return applyDamage(current, [
            noncombatDamage(ctx.sourceOid, ctx.controller, { kind: 'player', player }, n),
          ]);
        case 'dealDamageUnlessControlsCommander':
          if (playerControlsCommander(current, player)) return current;
          return applyDamage(current, [
            noncombatDamage(ctx.sourceOid, ctx.controller, { kind: 'player', player }, n),
          ]);
        case 'addPoison':
          return withState(
            current,
            updatePlayer(current.state, player, (seat) => ({ ...seat, poison: (seat.poison ?? 0) + n })),
          );
        case 'tapAllLands': {
          for (const oid of current.state.battlefield) {
            if (controllerOf(current.state, oid) === player && hasCardType(current.state, oid, 'land')) {
              current = tapObject(current, oid);
            }
          }
          return current;
        }
        case 'counterUnlessPays': {
          if (effect.cost !== undefined) {
            const plan = planPayment(current.state, player, effect.cost);
            if (plan !== null) return executePayment(current, player, effect.cost, plan);
          }
          return counterTopStackObject(current, false);
        }
        case 'counterUnlessPaysSelfPower': {
          const p = Math.max(0, powerOf(current.state, ctx.sourceOid));
          const tax = { generic: p, W: 0, U: 0, B: 0, R: 0, G: 0, hasX: false as const };
          const plan = p > 0 ? planPayment(current.state, player, tax) : null;
          if (plan !== null) return executePayment(current, player, tax, plan);
          return drawCards(current, ctx.controller, 1);
        }
        case 'loseLifeEqualToSpellMv': {
          const mv = Math.max(0, ctx.triggeringDamageAmount ?? 0);
          return mv > 0 ? loseLife(current, player, mv) : current;
        }
        case 'addFixedMana':
          return effect.mana !== undefined
            ? addManaFromCost(current, player, ctx.sourceOid, effect.mana)
            : current;
        case 'youDrawAndLoseLife':
          current = drawCards(current, ctx.controller, n);
          return loseLife(current, ctx.controller, n);
        case 'putCardFromHandOnTop': {
          const topCard = playerOf(current.state, player).hand[0];
          return topCard !== undefined ? putOnLibrary(current, topCard, 'top') : current;
        }
        case 'youGainLifeUnlessPays': {
          if (effect.cost !== undefined) {
            const plan = planPayment(current.state, player, effect.cost);
            if (plan !== null) return executePayment(current, player, effect.cost, plan);
          }
          return gainLife(current, ctx.controller, n, false);
        }
        case 'creaturesDefendingPlayerControlsPumpUntilEot': {
          const defCreatures = current.state.battlefield.filter(
            (oid) => controllerOf(current.state, oid) === player && isCreatureObject(current.state, oid),
          );
          return pumpOidsEot(
            current,
            ctx.sourceOid,
            defCreatures,
            effect.power ?? -1,
            effect.toughness ?? -1,
          );
        }
        case 'eachOpponentLosesLifeIfNotControlsCommander':
          if (playerControlsCommander(current, player)) return current;
          return loseLife(current, player, n);
        case 'sacrificeFilteredPermanent': {
          const victim = current.state.battlefield.find((oid) => {
            if (controllerOf(current.state, oid) !== player) return false;
            const ch = characteristicsOf(current.state, oid);
            if (effect.permanentKind === 'artifact') return ch.cardTypes.includes('artifact');
            if (effect.permanentKind === 'nonbasicLand') {
              return ch.cardTypes.includes('land') && !ch.supertypes.includes('basic');
            }
            if (effect.permanentKind === 'monocoloredCreature') {
              return ch.cardTypes.includes('creature') && ch.colors.length === 1;
            }
            return true;
          });
          return victim !== undefined ? sacrificePermanent(current, victim, player) : current;
        }
        case 'gainLifeEqualToDamage': {
          const dmg = Math.max(0, ctx.triggeringDamageAmount ?? 0);
          return dmg > 0 ? gainLife(current, player, dmg, false) : current;
        }
      }
    },
  } satisfies EffectExecution<'triggeringPlayerEventAction'>,

  triggerOptionalCostAction: {
    recheck: 'untargeted',
    apply: (effect: EffectOf<'triggerOptionalCostAction'>, ctx) => {
      let current = ctx.trace;
      // Pay optional cost first
      switch (effect.cost) {
        case 'payMana': {
          if (effect.mana === undefined) return current;
          const plan = planPayment(current.state, ctx.controller, effect.mana);
          if (plan === null) return current;
          current = executePayment(current, ctx.controller, effect.mana, plan);
          break;
        }
        case 'payLife': {
          const life = effect.life ?? 1;
          if (playerOf(current.state, ctx.controller).life <= life) return current;
          current = loseLife(current, ctx.controller, life);
          break;
        }
        case 'discardCard':
        case 'discardCardAtRandom': {
          const hand = playerOf(current.state, ctx.controller).hand;
          if (hand.length === 0) return current;
          current = discardFromHand(current, ctx.controller, [hand[0]!], null);
          break;
        }
        case 'discardHand': {
          const hand = [...playerOf(current.state, ctx.controller).hand];
          if (hand.length === 0) return current;
          current = discardFromHand(current, ctx.controller, hand, null);
          break;
        }
        case 'sacrificeOtherCreatureOrArtifact': {
          const victim = current.state.battlefield.find(
            (oid) =>
              oid !== ctx.sourceOid &&
              controllerOf(current.state, oid) === ctx.controller &&
              (isCreatureObject(current.state, oid) || hasCardType(current.state, oid, 'artifact')),
          );
          if (victim === undefined) return current;
          current = sacrificePermanent(current, victim, ctx.controller);
          break;
        }
        case 'returnSelfToHand': {
          if (tryObject(current.state, ctx.sourceOid)?.zone !== 'battlefield') return current;
          current = moveObject(current, ctx.sourceOid, 'hand');
          break;
        }
        case 'none':
          break;
      }

      const n = effect.amount ?? 1;
      switch (effect.outcome) {
        case 'drawCards':
          return drawCards(current, ctx.controller, n);
        case 'gainLife':
          return gainLife(current, ctx.controller, n, false);
        case 'dealDamageAnyTarget':
          return applyDamageToTarget(current, ctx.sourceOid, ctx.controller, ctx.target, n);
        case 'dealDamageTargetCreatureAndGainLife':
          current = applyDamageToTarget(current, ctx.sourceOid, ctx.controller, ctx.target, n);
          return gainLife(current, ctx.controller, n, false);
        case 'putCounterOnSelf':
          if (tryObject(current.state, ctx.sourceOid)?.zone !== 'battlefield') return current;
          return placeCounters(current, ctx.sourceOid, 'plusOnePlusOne', n, ctx.controller);
        case 'putCounterOnSelfAndDraw':
          if (tryObject(current.state, ctx.sourceOid)?.zone === 'battlefield') {
            current = placeCounters(current, ctx.sourceOid, 'plusOnePlusOne', n, ctx.controller);
          }
          return drawCards(current, ctx.controller, 1);
        case 'putCounterOnTargetAttackingAndGrantKeyword': {
          const targetOid = ctx.target?.kind === 'permanent' ? ctx.target.oid : undefined;
          if (targetOid === undefined || tryObject(current.state, targetOid)?.zone !== 'battlefield') {
            return current;
          }
          current = placeCounters(current, targetOid, 'plusOnePlusOne', 1, ctx.controller);
          return grantKeywordsEot(current, ctx.sourceOid, [targetOid], [effect.keyword ?? 'trample']);
        }
        case 'pumpSelfUntilEot':
          if (tryObject(current.state, ctx.sourceOid)?.zone !== 'battlefield') return current;
          return pumpOidsEot(
            current,
            ctx.sourceOid,
            [ctx.sourceOid],
            effect.power ?? 1,
            effect.toughness ?? 1,
          );
        case 'selfGainKeywordUntilEot':
          if (tryObject(current.state, ctx.sourceOid)?.zone !== 'battlefield') return current;
          return grantKeywordsEot(current, ctx.sourceOid, [ctx.sourceOid], [effect.keyword ?? 'firstStrike']);
        case 'tapOrUntapTargetPermanent': {
          const targetOid = ctx.target?.kind === 'permanent' ? ctx.target.oid : undefined;
          if (targetOid === undefined) return current;
          const obj = tryObject(current.state, targetOid);
          if (obj?.zone !== 'battlefield') return current;
          return obj.tapped ? untapObject(current, targetOid) : tapObject(current, targetOid);
        }
        case 'flickerTargetArtifactOrCreature': {
          const targetOid = ctx.target?.kind === 'permanent' ? ctx.target.oid : undefined;
          if (targetOid === undefined) return current;
          const obj = tryObject(current.state, targetOid);
          if (obj?.zone !== 'battlefield') return current;
          const owner = obj.owner;
          current = moveObject(current, targetOid, 'exile');
          return moveObject(current, targetOid, 'battlefield', { controller: owner });
        }
        case 'lookTopTwoOneHandOneGy': {
          const lib = playerOf(current.state, ctx.controller).library;
          const first = lib[0];
          const second = lib[1];
          if (first !== undefined) current = moveObject(current, first, 'hand');
          if (second !== undefined) current = moveObject(current, second, 'graveyard');
          return current;
        }
        case 'eachOpponentSacrificesCreature': {
          const opp = opponentOf(ctx.controller);
          const victim = current.state.battlefield.find(
            (oid) => controllerOf(current.state, oid) === opp && isCreatureObject(current.state, oid),
          );
          return victim !== undefined ? sacrificePermanent(current, victim, opp) : current;
        }
        case 'eachOpponentLosesLifeAndYouGain':
          current = loseLife(current, opponentOf(ctx.controller), n);
          return gainLife(current, ctx.controller, n, false);
        case 'dealDamageEachNonColorCreature': {
          const excluded: Color = effect.color ?? 'W';
          const instances: DamageInstance[] = [];
          for (const oid of current.state.battlefield) {
            if (!isCreatureObject(current.state, oid)) continue;
            if (characteristicsOf(current.state, oid).colors.includes(excluded)) continue;
            instances.push(noncombatDamage(ctx.sourceOid, ctx.controller, { kind: 'permanent', oid }, n));
          }
          return instances.length > 0 ? applyDamage(current, instances) : current;
        }
        case 'putLandFromHandOntoBattlefield': {
          const landOid = playerOf(current.state, ctx.controller).hand.find(
            (oid) => tryObject(current.state, oid)?.card.kind === 'land',
          );
          if (landOid === undefined) return current;
          return moveObject(current, landOid, 'battlefield', {
            controller: ctx.controller,
            tapped: effect.tapped === true,
          });
        }
        case 'returnTriggeringCardToHand': {
          const trig = ctx.triggeringCreature;
          if (trig === undefined || tryObject(current.state, trig)?.zone !== 'graveyard') return current;
          return moveObject(current, trig, 'hand');
        }
        case 'returnTriggeringCreatureToBattlefieldUnderYourControl': {
          const trig = ctx.triggeringCreature;
          if (trig === undefined || tryObject(current.state, trig)?.zone !== 'graveyard') return current;
          return moveObject(current, trig, 'battlefield', { controller: ctx.controller });
        }
        case 'drawThenLoseLife':
          current = drawCards(current, ctx.controller, n);
          return loseLife(current, ctx.controller, effect.life ?? n);
        case 'transformSelf': {
          const srcObj = tryObject(current.state, ctx.sourceOid);
          if (srcObj?.zone !== 'battlefield') return current;
          return transformSourceOf(current, { sourceCard: srcObj.card }, ctx.sourceOid);
        }
      }
    },
  } satisfies EffectExecution<'triggerOptionalCostAction'>,

  winOrLoseGameAction: {
    recheck: 'untargeted',
    apply: (effect: EffectOf<'winOrLoseGameAction'>, ctx) => {
      if (effect.mode === 'youWin') {
        return endGameWith(ctx.trace, ctx.controller, opponentOf(ctx.controller), 'spellOrAbility');
      }
      return endGameWith(ctx.trace, opponentOf(ctx.controller), ctx.controller, 'spellOrAbility');
    },
  } satisfies EffectExecution<'winOrLoseGameAction'>,

  conditionalStepOrEventAction: {
    recheck: 'untargeted',
    apply: (effect: EffectOf<'conditionalStepOrEventAction'>, ctx) => {
      let current = ctx.trace;
      switch (effect.mode) {
        case 'drawIfNoHandElseDamageSelf':
        case 'addCounterAndDamageSelfOnNoCard': {
          if (playerOf(current.state, ctx.controller).hand.length === 0) {
            return drawCards(current, ctx.controller, 1);
          }
          return applyDamage(current, [
            noncombatDamage(
              ctx.sourceOid,
              ctx.controller,
              { kind: 'player', player: ctx.controller },
              effect.amount ?? 1,
            ),
          ]);
        }
        case 'drawIfNoHandElseDiscard': {
          const hand = playerOf(current.state, ctx.controller).hand;
          if (hand.length === 0) return drawCards(current, ctx.controller, 1);
          return discardFromHand(current, ctx.controller, [hand[0]!], null);
        }
        case 'drawIfGreatestPowerElsePutCounter': {
          let myMax = -Infinity;
          let allMax = -Infinity;
          let myFirst: ObjectId | undefined;
          for (const oid of current.state.battlefield) {
            if (!isCreatureObject(current.state, oid)) continue;
            const p = powerOf(current.state, oid);
            allMax = Math.max(allMax, p);
            if (controllerOf(current.state, oid) === ctx.controller) {
              myMax = Math.max(myMax, p);
              myFirst ??= oid;
            }
          }
          if (myMax >= allMax && myMax !== -Infinity) {
            return drawCards(current, ctx.controller, 1);
          }
          return myFirst !== undefined
            ? placeCounters(current, myFirst, 'plusOnePlusOne', 1, ctx.controller)
            : current;
        }
        case 'drawIfPowerAtLeast3ElseTwoCounters': {
          const trigOid = ctx.triggeringCreature;
          if (trigOid === undefined || tryObject(current.state, trigOid)?.zone !== 'battlefield') {
            return current;
          }
          if (powerOf(current.state, trigOid) >= 3) {
            return drawCards(current, ctx.controller, 1);
          }
          return placeCounters(current, trigOid, 'plusOnePlusOne', 2, ctx.controller);
        }
        case 'drawIfTriggeringHadCounterElsePutCounter': {
          const trigOid = ctx.triggeringCreature;
          if (trigOid === undefined) return current;
          const obj = tryObject(current.state, trigOid);
          if (obj?.zone !== 'battlefield') return current;
          if ((obj.counters.plusOnePlusOne ?? 0) > 0) {
            return drawCards(current, ctx.controller, 1);
          }
          return placeCounters(current, trigOid, 'plusOnePlusOne', 1, ctx.controller);
        }
        case 'drawIfAttackingElseEachOpponentLoses1': {
          const trigOid = ctx.triggeringCreature;
          const wasAttacking =
            trigOid !== undefined && current.state.combat.attacks.some((a) => a.oid === trigOid);
          if (wasAttacking) return drawCards(current, ctx.controller, 1);
          return loseLife(current, opponentOf(ctx.controller), 1);
        }
        case 'exileTopPlayUntilNextExile': {
          const top = playerOf(current.state, ctx.controller).library[0];
          if (top === undefined) return current;
          current = moveObject(current, top, 'exile');
          return grantExileCastsThisTurn(current, ctx.controller, [top]);
        }
        case 'exileTopTwoChooseOnePlayThisTurn': {
          const top = playerOf(current.state, ctx.controller).library.slice(0, 2);
          for (const oid of top) {
            current = moveObject(current, oid, 'exile');
          }
          return top[0] !== undefined ? grantExileCastsThisTurn(current, ctx.controller, [top[0]]) : current;
        }
        case 'revealTopIfCreaturePutOntoBattlefieldHasteSacEndStep': {
          const top = playerOf(current.state, ctx.controller).library[0];
          if (top === undefined) return current;
          const card = tryObject(current.state, top)?.card;
          if (card?.kind !== 'creature') return current;
          current = moveObject(current, top, 'battlefield', { controller: ctx.controller });
          current = grantKeywordsEot(current, ctx.sourceOid, [top], ['haste']);
          const enteredObj = tryObject(current.state, top);
          const sourceObj = tryObject(current.state, ctx.sourceOid);
          const sourceCard = ctx.delayedSourceCard ?? ctx.sourceCard ?? sourceObj?.card;
          if (enteredObj !== undefined && sourceCard !== undefined) {
            const id = current.state.nextId;
            const record: DelayedTokenDeparture = {
              id,
              sourceOid: ctx.sourceOid,
              sourceCard,
              sourceAbilityIndex: ctx.sourceAbilityIndex ?? 0,
              controller: ctx.controller,
              tokens: [{ oid: top, incarnation: enteredObj.incarnation ?? 0 }],
              when: 'nextEndStep',
              action: 'sacrifice',
              dueTurn: current.state.turn.number,
            };
            current = withState(current, {
              ...current.state,
              nextId: id + 1,
              delayedTokenDepartures: [...(current.state.delayedTokenDepartures ?? []), record],
            });
          }
          return current;
        }
        case 'revealTopIfCreaturePutCounter': {
          const top = playerOf(current.state, ctx.controller).library[0];
          if (top === undefined) return current;
          if (tryObject(current.state, top)?.card.kind !== 'creature') return current;
          if (tryObject(current.state, ctx.sourceOid)?.zone !== 'battlefield') return current;
          return placeCounters(current, ctx.sourceOid, effect.counter ?? 'quest', 1, ctx.controller);
        }
        case 'exileHandFaceDown': {
          const hand = [...playerOf(current.state, ctx.controller).hand];
          for (const oid of hand) {
            current = moveObject(current, oid, 'exile');
          }
          return current;
        }
        case 'untapAllCreaturesAndLands': {
          for (const oid of current.state.battlefield) {
            if (isCreatureObject(current.state, oid) || hasCardType(current.state, oid, 'land')) {
              current = untapObject(current, oid);
            }
          }
          return current;
        }
        case 'goadTargetControlledByTriggeringPlayer': {
          const targetOid = ctx.target?.kind === 'permanent' ? ctx.target.oid : undefined;
          if (targetOid === undefined) return current;
          const obj = tryObject(current.state, targetOid);
          if (obj?.zone !== 'battlefield') return current;
          return withState(
            current,
            putObject(current.state, { ...obj, goadedUntilNextTurnBy: ctx.controller }),
          );
        }
        case 'tapAndGoadTargetControlledByTriggeringPlayer': {
          const targetOid = ctx.target?.kind === 'permanent' ? ctx.target.oid : undefined;
          if (targetOid === undefined) return current;
          current = tapObject(current, targetOid);
          const obj = tryObject(current.state, targetOid);
          if (obj?.zone !== 'battlefield') return current;
          return withState(
            current,
            putObject(current.state, { ...obj, goadedUntilNextTurnBy: ctx.controller }),
          );
        }
        case 'putCounterAndDealCounterDamageToTriggeringPlayer': {
          const counter = effect.counter ?? 'charge';
          if (tryObject(current.state, ctx.sourceOid)?.zone === 'battlefield') {
            current = placeCounters(current, ctx.sourceOid, counter, 1, ctx.controller);
          }
          const count = tryObject(current.state, ctx.sourceOid)?.counters[counter] ?? 0;
          if (count <= 0) return current;
          const player = ctx.triggeringPlayer ?? opponentOf(ctx.controller);
          return applyDamage(current, [
            noncombatDamage(ctx.sourceOid, ctx.controller, { kind: 'player', player }, count),
          ]);
        }
        case 'gainLifeAndEnergy': {
          const amt = effect.amount ?? 1;
          current = gainLife(current, ctx.controller, amt, false);
          const nextEnergy = (playerOf(current.state, ctx.controller).energy ?? 0) + amt;
          current = withState(
            current,
            updatePlayer(current.state, ctx.controller, (seat) => ({ ...seat, energy: nextEnergy })),
          );
          return emit(current, {
            type: 'energyChanged',
            player: ctx.controller,
            delta: amt,
            total: nextEnergy,
          });
        }
        case 'surveilThenIfPowerAtLeast4Draw': {
          if (powerOf(current.state, ctx.sourceOid) >= 4) {
            return drawCards(current, ctx.controller, 1);
          }
          return emit(current, { type: 'cardsSurveilled', player: ctx.controller, count: 1, graveyard: 0 });
        }
        case 'bolster': {
          let bestOid: ObjectId | undefined;
          let minTough = Infinity;
          for (const oid of current.state.battlefield) {
            if (
              controllerOf(current.state, oid) !== ctx.controller ||
              !isCreatureObject(current.state, oid)
            ) {
              continue;
            }
            const t = characteristicsOf(current.state, oid).toughness ?? 0;
            if (t < minTough) {
              minTough = t;
              bestOid = oid;
            }
          }
          return bestOid !== undefined
            ? placeCounters(current, bestOid, 'plusOnePlusOne', effect.amount ?? 1, ctx.controller)
            : current;
        }
        case 'flipCoinLoseSacrificeSelf': {
          const seedHash = (current.state.turn.number + current.state.nextId) % 2;
          const won = seedHash === 0;
          current = emit(current, {
            type: 'coinFlipped',
            player: ctx.controller,
            sourceOid: ctx.sourceOid,
            result: won ? 'win' : 'loss',
          });
          if (!won && tryObject(current.state, ctx.sourceOid)?.zone === 'battlefield') {
            return sacrificePermanent(current, ctx.sourceOid, ctx.controller);
          }
          return current;
        }
        case 'eachOpponentLosesLifeEqualToLifeLostThisTurn': {
          const opp = opponentOf(ctx.controller);
          const lost = current.state.turn.lifeLostThisTurn[opp];
          return lost > 0 ? loseLife(current, opp, lost) : current;
        }
        case 'destroyAllArtifactsAndEnchantmentsNoRegen': {
          const victims = current.state.battlefield.filter(
            (oid) =>
              hasCardType(current.state, oid, 'artifact') || hasCardType(current.state, oid, 'enchantment'),
          );
          for (const oid of victims) {
            current = destroyPermanent(current, oid, 'destroyEffect');
          }
          return current;
        }
        case 'lifeTotalBecomesHalfStartingRoundedUp': {
          const targetLife = 10;
          const curLife = playerOf(current.state, ctx.controller).life;
          if (curLife > targetLife) return loseLife(current, ctx.controller, curLife - targetLife);
          if (curLife < targetLife) return gainLife(current, ctx.controller, targetLife - curLife, false);
          return current;
        }
        case 'gainLifePerAttackingCreature': {
          const count = current.state.combat.attacks.length;
          const amt = count * (effect.amount ?? 1);
          return amt > 0 ? gainLife(current, ctx.controller, amt, false) : current;
        }
        case 'sacrificeAnotherPermanent': {
          const victim = current.state.battlefield.find(
            (oid) => oid !== ctx.sourceOid && controllerOf(current.state, oid) === ctx.controller,
          );
          return victim !== undefined ? sacrificePermanent(current, victim, ctx.controller) : current;
        }
        case 'sacrificeLandAndDiscardHand': {
          const land = current.state.battlefield.find(
            (oid) =>
              controllerOf(current.state, oid) === ctx.controller && hasCardType(current.state, oid, 'land'),
          );
          if (land !== undefined) current = sacrificePermanent(current, land, ctx.controller);
          const hand = [...playerOf(current.state, ctx.controller).hand];
          return hand.length > 0 ? discardFromHand(current, ctx.controller, hand, null) : current;
        }
        case 'sacrificeSelfAndLoseLife': {
          if (tryObject(current.state, ctx.sourceOid)?.zone === 'battlefield') {
            current = sacrificePermanent(current, ctx.sourceOid, ctx.controller);
          }
          return loseLife(current, ctx.controller, effect.amount ?? 1);
        }
        case 'eachOpponentExilesTopCard': {
          const opp = opponentOf(ctx.controller);
          const top = playerOf(current.state, opp).library[0];
          return top !== undefined ? moveObject(current, top, 'exile') : current;
        }
        case 'loseLifeEqualToDamage': {
          const dmg = Math.max(0, ctx.triggeringDamageAmount ?? 0);
          return dmg > 0 ? loseLife(current, ctx.controller, dmg) : current;
        }
        case 'putCounterOnSelfAndUntap': {
          if (tryObject(current.state, ctx.sourceOid)?.zone !== 'battlefield') return current;
          current = placeCounters(current, ctx.sourceOid, 'plusOnePlusOne', 1, ctx.controller);
          return untapObject(current, ctx.sourceOid);
        }
        case 'loseLifeAndAddMana': {
          current = loseLife(current, ctx.controller, effect.amount ?? 1);
          return effect.mana !== undefined
            ? addManaFromCost(current, ctx.controller, ctx.sourceOid, effect.mana)
            : addManaToPool(current, ctx.controller, ctx.sourceOid, 'B', 1);
        }
      }
    },
  } satisfies EffectExecution<'conditionalStepOrEventAction'>,

  selfTransformOrStatChangeAction: {
    recheck: 'untargeted',
    apply: (effect: EffectOf<'selfTransformOrStatChangeAction'>, ctx) => {
      let current = ctx.trace;
      const obj = tryObject(current.state, ctx.sourceOid);
      if (obj?.zone !== 'battlefield') return current;
      switch (effect.mode) {
        case 'transformSelf':
          return transformSourceOf(current, { sourceCard: obj.card }, ctx.sourceOid);
        case 'exileAndReturnTransformed': {
          const owner = obj.owner;
          current = moveObject(current, ctx.sourceOid, 'exile');
          current = moveObject(current, ctx.sourceOid, 'battlefield', { controller: owner });
          return transformSourceOf(current, { sourceCard: obj.card }, ctx.sourceOid);
        }
        case 'loseDefenderAndGainKeywordUntilEot':
        case 'canAttackAsThoughNoDefenderUntilEot': {
          const id = continuousEffectId(current.state.nextId);
          const kws = effect.mode === 'loseDefenderAndGainKeywordUntilEot' ? (effect.keywords ?? []) : [];
          const mod: AbilityChangeEffect = {
            id,
            kind: 'abilityChange',
            layer: '6',
            affects: onlyObject(ctx.sourceOid),
            addKeywords: kws.filter((k) => !isGrantableKeywordAbilityKind(k)),
            removeKeywords: [],
            addKeywordAbilities: kws
              .filter((k) => isGrantableKeywordAbilityKind(k))
              .map((k) => ({ kind: k })),
            removeKeywordAbilities: [{ kind: 'defender' }],
            addAbilities: [],
            prohibitActivation: false,
            removeAll: false,
            duration: 'endOfTurn',
            timestamp: current.state.nextId,
            sourceOid: ctx.sourceOid,
            enabledWhile: null,
          };
          return withState(current, {
            ...current.state,
            nextId: current.state.nextId + 1,
            continuous: [...current.state.continuous, mod],
          });
        }
        case 'setBasePtAndGainKeywordsUntilEot': {
          const id = continuousEffectId(current.state.nextId);
          const ptEff: ContinuousEffect = {
            id,
            kind: 'ptSet',
            layer: '7b',
            affects: onlyObject(ctx.sourceOid),
            power: effect.power ?? 6,
            toughness: effect.toughness ?? 6,
            duration: 'endOfTurn',
            timestamp: current.state.nextId,
            sourceOid: ctx.sourceOid,
            enabledWhile: null,
          };
          current = withState(current, {
            ...current.state,
            nextId: current.state.nextId + 1,
            continuous: [...current.state.continuous, ptEff],
          });
          return grantKeywordsEot(current, ctx.sourceOid, [ctx.sourceOid], effect.keywords ?? ['trample']);
        }
      }
    },
  } satisfies EffectExecution<'selfTransformOrStatChangeAction'>,
} as const;
