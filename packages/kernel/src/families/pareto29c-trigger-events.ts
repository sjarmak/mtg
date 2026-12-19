/**
 * Pareto 29C CR-faithful kernel executions for generalized `trigger.event`,
 * `trigger.step`, and `trigger.entry` effect families.
 */
import {
  isGrantableKeywordAbilityKind,
  printedCardTypes,
  type Color,
  type EffectOf,
  type GrantableKeyword,
} from '@mtg/dsl';
import { objectFilter, onlyObject, type AbilityChangeEffect, type ContinuousEffect } from '../continuous';
import { placeCounters, removeCounters } from '../counters';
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
import { executePayment, planPayment } from '../mana';
import { discardFromHand } from '../scry';
import type { DelayedTokenDeparture, StackEntry } from '../state';
import { playerOf, putObject, withState, type Trace } from '../trace';
import {
  drawCards,
  getObject,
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

function addAssignsNoCombatDamage(trace: Trace, oid: ObjectId): Trace {
  const obj = tryObject(trace.state, oid);
  if (obj === undefined || obj.zone !== 'battlefield') return trace;
  const inc = obj.incarnation ?? 0;
  const existing = trace.state.turn.assignsNoCombatDamageThisTurn ?? [];
  if (existing.some((entry) => entry.oid === oid && entry.incarnation === inc)) return trace;
  return withState(trace, {
    ...trace.state,
    turn: {
      ...trace.state.turn,
      assignsNoCombatDamageThisTurn: [...existing, { oid, incarnation: inc }],
    },
  });
}

function grantKeywordEot(
  trace: Trace,
  sourceOid: ObjectId,
  oids: readonly ObjectId[],
  keyword: GrantableKeyword,
): Trace {
  if (oids.length === 0) return trace;
  const id = continuousEffectId(trace.state.nextId);
  const mod: AbilityChangeEffect = {
    id,
    kind: 'abilityChange',
    layer: '6',
    affects: objectFilter({ oids: [...oids] }),
    addKeywords: isGrantableKeywordAbilityKind(keyword) ? [] : [keyword],
    removeKeywords: [],
    addKeywordAbilities: isGrantableKeywordAbilityKind(keyword) ? [{ kind: keyword }] : [],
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

function pumpCreatureEot(
  trace: Trace,
  sourceOid: ObjectId,
  oid: ObjectId,
  power: number,
  toughness: number,
): Trace {
  const id = continuousEffectId(trace.state.nextId);
  const mod: ContinuousEffect = {
    id,
    kind: 'ptMod',
    layer: '7c',
    affects: onlyObject(oid),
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

function copyTopSpellOnStack(trace: Trace, controller: PlayerId): Trace {
  let idx = -1;
  for (let i = trace.state.stack.length - 1; i >= 0; i -= 1) {
    if (trace.state.stack[i]!.ability === null) {
      idx = i;
      break;
    }
  }
  if (idx < 0) return trace;
  const original = trace.state.stack[idx]!;
  const copy: StackEntry = {
    ...original,
    controller,
    isCopy: true,
    sourceCard: original.sourceCard ?? tryObject(trace.state, original.oid)?.card,
  } as StackEntry;
  return withState(trace, {
    ...trace.state,
    stack: [...trace.state.stack, copy],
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

function chooseColorForProtection(trace: Trace, controller: PlayerId): Color {
  const opp = opponentOf(controller);
  const counts: Record<Color, number> = { W: 0, U: 0, B: 0, R: 0, G: 0 };
  for (const oid of trace.state.battlefield) {
    if (controllerOf(trace.state, oid) !== opp) continue;
    for (const c of characteristicsOf(trace.state, oid).colors) {
      counts[c] += 1;
    }
  }
  const palette: Color[] = ['W', 'U', 'B', 'R', 'G'];
  palette.sort((a, b) => counts[b] - counts[a]);
  return palette[0] ?? 'W';
}

export const pareto29cTriggerEventsExecution = {
  endOfCombatTriggeringCreatureAction: {
    recheck: 'untargeted',
    apply: (effect: EffectOf<'endOfCombatTriggeringCreatureAction'>, ctx) => {
      const targetOid = ctx.triggeringCreature;
      if (targetOid === undefined) return ctx.trace;
      const obj = tryObject(ctx.trace.state, targetOid);
      if (obj?.zone !== 'battlefield') return ctx.trace;
      const sourceObj = tryObject(ctx.trace.state, ctx.sourceOid);
      const sourceCard = ctx.delayedSourceCard ?? ctx.sourceCard ?? sourceObj?.card;
      if (sourceCard === undefined) return ctx.trace;
      const { step, number } = ctx.trace.state.turn;
      const pastWindow =
        step === 'endCombat' || step === 'postcombatMain' || step === 'end' || step === 'cleanup';
      const id = ctx.trace.state.nextId;
      const record: DelayedTokenDeparture = {
        id,
        sourceOid: ctx.sourceOid,
        sourceCard,
        sourceAbilityIndex: ctx.sourceAbilityIndex ?? 0,
        controller: ctx.controller,
        tokens: [{ oid: targetOid, incarnation: obj.incarnation ?? 0 }],
        when: 'endOfCombat',
        action: effect.mode,
        dueTurn: pastWindow ? number + 1 : number,
      };
      return withState(ctx.trace, {
        ...ctx.trace.state,
        nextId: id + 1,
        delayedTokenDepartures: [...(ctx.trace.state.delayedTokenDepartures ?? []), record],
      });
    },
  } satisfies EffectExecution<'endOfCombatTriggeringCreatureAction'>,

  triggeringPlayerAction: {
    recheck: 'untargeted',
    apply: (effect: EffectOf<'triggeringPlayerAction'>, ctx) => {
      const player = ctx.triggeringPlayer ?? opponentOf(ctx.controller);
      let current = ctx.trace;
      const n = effect.amount ?? 1;
      switch (effect.mode) {
        case 'discardCards': {
          const toDiscard = playerOf(current.state, player).hand.slice(0, n);
          if (toDiscard.length === 0) return current;
          return discardFromHand(current, player, toDiscard, null);
        }
        case 'discardHandAndDrawThatMany': {
          const hand = [...playerOf(current.state, player).hand];
          if (hand.length === 0) return current;
          current = discardFromHand(current, player, hand, null);
          return drawCards(current, player, hand.length);
        }
        case 'millCards': {
          const toMill = playerOf(current.state, player).library.slice(0, n);
          for (const oid of toMill) {
            current = moveObject(current, oid, 'graveyard');
          }
          return current;
        }
        case 'drawCards':
          return drawCards(current, player, n);
        case 'loseLife':
          return loseLife(current, player, n);
        case 'loseLifeEqualToDamage': {
          const amt = ctx.triggeringDamageAmount ?? 0;
          if (amt <= 0) return current;
          if (effect.alsoYouGain === true) {
            current = gainLife(current, ctx.controller, amt, false);
          }
          return loseLife(current, player, amt);
        }
        case 'loseLifePerGraveyard': {
          const amt = playerOf(current.state, player).graveyard.length;
          return amt > 0 ? loseLife(current, player, amt) : current;
        }
        case 'dealDamagePerHand': {
          const amt = playerOf(current.state, player).hand.length;
          return amt > 0
            ? applyDamage(current, [
                noncombatDamage(ctx.sourceOid, ctx.controller, { kind: 'player', player }, amt),
              ])
            : current;
        }
        case 'dealDamagePerControlledType': {
          const cardType = effect.cardType ?? 'artifact';
          const amt = current.state.battlefield.filter(
            (oid) => controllerOf(current.state, oid) === player && hasCardType(current.state, oid, cardType),
          ).length;
          return amt > 0
            ? applyDamage(current, [
                noncombatDamage(ctx.sourceOid, ctx.controller, { kind: 'player', player }, amt),
              ])
            : current;
        }
        case 'dealDamage':
          return applyDamage(current, [
            noncombatDamage(ctx.sourceOid, ctx.controller, { kind: 'player', player }, n),
          ]);
        case 'dealDamageToCreatureAndController': {
          const creature = ctx.triggeringCreature;
          const instances: DamageInstance[] = [];
          if (creature !== undefined && tryObject(current.state, creature)?.zone === 'battlefield') {
            instances.push(
              noncombatDamage(ctx.sourceOid, ctx.controller, { kind: 'permanent', oid: creature }, n),
            );
          }
          instances.push(noncombatDamage(ctx.sourceOid, ctx.controller, { kind: 'player', player }, n));
          return applyDamage(current, instances);
        }
        case 'sacrificePermanent': {
          const kind = effect.permanentKind ?? 'permanent';
          const candidate = current.state.battlefield.find((oid) => {
            if (controllerOf(current.state, oid) !== player) return false;
            if (kind === 'permanent') return true;
            if (kind === 'nonlandPermanent') return !hasCardType(current.state, oid, 'land');
            return hasCardType(current.state, oid, kind);
          });
          return candidate !== undefined ? sacrificePermanent(current, candidate, player) : current;
        }
        case 'returnCreatureToHand': {
          const candidate = current.state.battlefield.find(
            (oid) => controllerOf(current.state, oid) === player && isCreatureObject(current.state, oid),
          );
          return candidate !== undefined ? moveObject(current, candidate, 'hand') : current;
        }
        case 'eachOpponentMayDraw': {
          const opp = opponentOf(player);
          return drawCards(current, opp, 1);
        }
        case 'dealDamageEqualToNoncreatureSpellsCast': {
          const count = current.state.turn.noncreatureSpellsCastThisTurn?.[player] ?? 0;
          return count > 0
            ? applyDamage(current, [
                noncombatDamage(ctx.sourceOid, ctx.controller, { kind: 'player', player }, count),
              ])
            : current;
        }
        case 'revealUntilLandsToGraveyard': {
          const lib = [...playerOf(current.state, player).library];
          let landsFound = 0;
          const milled: ObjectId[] = [];
          for (const oid of lib) {
            milled.push(oid);
            if (printedCardTypes(getObject(current.state, oid).card).includes('land')) {
              landsFound += 1;
              if (landsFound >= n) break;
            }
          }
          for (const oid of milled) {
            current = moveObject(current, oid, 'graveyard');
          }
          return current;
        }
      }
    },
  } satisfies EffectExecution<'triggeringPlayerAction'>,

  unlessTriggeringPlayerPays: {
    recheck: 'untargeted',
    apply: (effect: EffectOf<'unlessTriggeringPlayerPays'>, ctx) => {
      const payer = ctx.triggeringPlayer ?? opponentOf(ctx.controller);
      const plan = planPayment(ctx.trace.state, payer, effect.cost);
      if (plan !== null) {
        return executePayment(ctx.trace, payer, effect.cost, plan);
      }
      switch (effect.action) {
        case 'youMayDraw':
          return drawCards(ctx.trace, ctx.controller, 1);
        case 'sacrificePermanent': {
          const perm = ctx.trace.state.battlefield.find(
            (oid) => controllerOf(ctx.trace.state, oid) === payer,
          );
          return perm !== undefined ? sacrificePermanent(ctx.trace, perm, payer) : ctx.trace;
        }
        case 'sacrificeCreature': {
          const creature = ctx.trace.state.battlefield.find(
            (oid) => controllerOf(ctx.trace.state, oid) === payer && isCreatureObject(ctx.trace.state, oid),
          );
          return creature !== undefined ? sacrificePermanent(ctx.trace, creature, payer) : ctx.trace;
        }
        case 'loseLife':
          return loseLife(ctx.trace, payer, effect.amount ?? 1);
      }
    },
  } satisfies EffectExecution<'unlessTriggeringPlayerPays'>,

  triggeringCombatAction: {
    recheck: 'untargeted',
    apply: (effect: EffectOf<'triggeringCombatAction'>, ctx) => {
      let current = ctx.trace;
      switch (effect.mode) {
        case 'selfAssignsNoCombatDamageAndDealPowerToTarget': {
          const target = ctx.target;
          if (target?.kind !== 'permanent' || tryObject(current.state, target.oid)?.zone !== 'battlefield') {
            return current;
          }
          const srcObj = tryObject(current.state, ctx.sourceOid);
          if (srcObj?.zone !== 'battlefield') return current;
          const pwr = Math.max(0, powerOf(current.state, ctx.sourceOid));
          if (pwr > 0) {
            current = applyDamage(current, [
              noncombatDamage(ctx.sourceOid, ctx.controller, { kind: 'permanent', oid: target.oid }, pwr),
            ]);
          }
          return addAssignsNoCombatDamage(current, ctx.sourceOid);
        }
        case 'selfAssignsNoCombatDamageAndDraw': {
          current = drawCards(current, ctx.controller, 1);
          return addAssignsNoCombatDamage(current, ctx.sourceOid);
        }
        case 'selfAssignsNoCombatDamageAndDestroyTargetArtifact': {
          const target = ctx.target;
          if (target?.kind !== 'permanent' || tryObject(current.state, target.oid)?.zone !== 'battlefield') {
            return current;
          }
          current = destroyPermanent(current, target.oid, 'destroyEffect');
          return addAssignsNoCombatDamage(current, ctx.sourceOid);
        }
        case 'tapAnyNumberCreaturesPumpSelf': {
          const untapped = current.state.battlefield.filter((oid) => {
            if (oid === ctx.sourceOid) return false;
            const obj = tryObject(current.state, oid);
            return (
              obj?.zone === 'battlefield' &&
              !obj.tapped &&
              controllerOf(current.state, oid) === ctx.controller &&
              isCreatureObject(current.state, oid)
            );
          });
          for (const oid of untapped) {
            current = tapObject(current, oid);
          }
          if (untapped.length > 0 && tryObject(current.state, ctx.sourceOid)?.zone === 'battlefield') {
            current = pumpCreatureEot(
              current,
              ctx.sourceOid,
              ctx.sourceOid,
              (effect.power ?? 1) * untapped.length,
              (effect.toughness ?? 1) * untapped.length,
            );
          }
          return current;
        }
        case 'dealDamageEqualToDamageToEachOtherOpponent': {
          // Two-player kernel has no other opponent besides the damaged player.
          return current;
        }
        case 'mayDealDamageToTargetCreatureThatPlayerControls': {
          const target = ctx.target;
          const dmg = effect.amount ?? 1;
          if (target?.kind !== 'permanent' || tryObject(current.state, target.oid)?.zone !== 'battlefield') {
            return current;
          }
          return applyDamage(current, [
            noncombatDamage(ctx.sourceOid, ctx.controller, { kind: 'permanent', oid: target.oid }, dmg),
          ]);
        }
        case 'selfGetsPumpUntilEndOfCombat': {
          if (tryObject(current.state, ctx.sourceOid)?.zone !== 'battlefield') return current;
          return pumpCreatureEot(
            current,
            ctx.sourceOid,
            ctx.sourceOid,
            effect.power ?? 0,
            effect.toughness ?? 0,
          );
        }
        case 'destroyTargetControlledByTriggeringPlayer': {
          const target = ctx.target;
          if (target?.kind !== 'permanent' || tryObject(current.state, target.oid)?.zone !== 'battlefield') {
            return current;
          }
          return destroyPermanent(current, target.oid, 'destroyEffect');
        }
        case 'tapTargetControlledByTriggeringPlayerFreeze': {
          const target = ctx.target;
          if (target?.kind !== 'permanent' || tryObject(current.state, target.oid)?.zone !== 'battlefield') {
            return current;
          }
          current = tapObject(current, target.oid);
          return skipNextUntap(current, target.oid);
        }
        case 'counterTriggeringSpellOrAbility': {
          return counterTopStackObject(current, effect.spellsOnly === true);
        }
        case 'drawCardsEqualToSelfPower': {
          const srcObj = tryObject(current.state, ctx.sourceOid);
          const pwr = srcObj?.zone === 'battlefield' ? Math.max(0, powerOf(current.state, ctx.sourceOid)) : 0;
          return pwr > 0 ? drawCards(current, ctx.controller, pwr) : current;
        }
        case 'drawEqualToDamageThenDiscard': {
          const dmg = ctx.triggeringDamageAmount ?? 0;
          if (dmg > 0) {
            current = drawCards(current, ctx.controller, dmg);
          }
          const disc = playerOf(current.state, ctx.controller).hand.slice(0, effect.amount ?? 1);
          return disc.length > 0 ? discardFromHand(current, ctx.controller, disc, null) : current;
        }
        case 'gainLifeEqualToTriggeringSpellMv': {
          const mv = ctx.triggeringDamageAmount ?? 0;
          return mv > 0 ? gainLife(current, ctx.controller, mv, false) : current;
        }
        case 'dealDamageEqualToTriggeringSpellMv': {
          const mv = ctx.triggeringDamageAmount ?? 0;
          if (mv <= 0 || ctx.target === null) return current;
          const recipient: DamageInstance['recipient'] =
            ctx.target.kind === 'player'
              ? { kind: 'player', player: ctx.target.player }
              : { kind: 'permanent', oid: ctx.target.oid };
          return applyDamage(current, [noncombatDamage(ctx.sourceOid, ctx.controller, recipient, mv)]);
        }
        case 'dealDamageEqualToTriggeringSpellColors': {
          let topSpellOid: ObjectId | undefined;
          for (let i = current.state.stack.length - 1; i >= 0; i -= 1) {
            if (current.state.stack[i]!.ability === null) {
              topSpellOid = current.state.stack[i]!.oid;
              break;
            }
          }
          const spellObj = topSpellOid !== undefined ? tryObject(current.state, topSpellOid) : undefined;
          const colorCount = (spellObj?.faceCard?.colors ?? spellObj?.card.colors ?? []).length;
          if (colorCount <= 0 || ctx.target === null) return current;
          const recipient: DamageInstance['recipient'] =
            ctx.target.kind === 'player'
              ? { kind: 'player', player: ctx.target.player }
              : { kind: 'permanent', oid: ctx.target.oid };
          return applyDamage(current, [
            noncombatDamage(ctx.sourceOid, ctx.controller, recipient, colorCount),
          ]);
        }
        case 'triggeringCreatureDealsPowerDamage': {
          const pwr = Math.max(
            0,
            ctx.referentPower ??
              (ctx.triggeringCreature !== undefined &&
              tryObject(current.state, ctx.triggeringCreature)?.zone === 'battlefield'
                ? powerOf(current.state, ctx.triggeringCreature)
                : 0),
          );
          if (pwr <= 0 || ctx.target === null) return current;
          const recipient: DamageInstance['recipient'] =
            ctx.target.kind === 'player'
              ? { kind: 'player', player: ctx.target.player }
              : { kind: 'permanent', oid: ctx.target.oid };
          const source = ctx.triggeringCreature ?? ctx.sourceOid;
          return applyDamage(current, [noncombatDamage(source, ctx.controller, recipient, pwr)]);
        }
      }
    },
  } satisfies EffectExecution<'triggeringCombatAction'>,

  bottomHandAndDrawThatMany: {
    recheck: 'untargeted',
    apply: (_effect: EffectOf<'bottomHandAndDrawThatMany'>, ctx) => {
      const hand = [...playerOf(ctx.trace.state, ctx.controller).hand];
      if (hand.length === 0) return ctx.trace;
      let current = ctx.trace;
      for (const oid of hand) {
        current = putOnLibrary(current, oid, 'bottom');
      }
      return drawCards(current, ctx.controller, hand.length);
    },
  } satisfies EffectExecution<'bottomHandAndDrawThatMany'>,

  reflexiveTriggerCostAction: {
    recheck: 'untargeted',
    apply: (effect: EffectOf<'reflexiveTriggerCostAction'>, ctx) => {
      let current = ctx.trace;
      // 1. Pay optional cost if able
      switch (effect.cost.kind) {
        case 'tapUntappedCreatures': {
          const untapped = current.state.battlefield.filter((oid) => {
            const obj = tryObject(current.state, oid);
            return (
              obj?.zone === 'battlefield' &&
              !obj.tapped &&
              controllerOf(current.state, oid) === ctx.controller &&
              isCreatureObject(current.state, oid)
            );
          });
          if (untapped.length < effect.cost.count) return current;
          for (const oid of untapped.slice(0, effect.cost.count)) {
            current = tapObject(current, oid);
          }
          break;
        }
        case 'removeSourceCounter': {
          const src = tryObject(current.state, ctx.sourceOid);
          if (src?.zone !== 'battlefield') return current;
          const before = src.counters[effect.cost.counter] ?? 0;
          if (before < 1) return current;
          current = removeCounters(current, ctx.sourceOid, effect.cost.counter, 1).trace;
          break;
        }
        case 'payMana': {
          const plan = planPayment(current.state, ctx.controller, effect.cost.mana);
          if (plan === null) return current;
          current = executePayment(current, ctx.controller, effect.cost.mana, plan);
          break;
        }
        case 'discardHand': {
          const hand = [...playerOf(current.state, ctx.controller).hand];
          if (hand.length > 0) {
            current = discardFromHand(current, ctx.controller, hand, null);
          }
          break;
        }
        case 'sacrificeSelf': {
          const src = tryObject(current.state, ctx.sourceOid);
          if (src?.zone !== 'battlefield') return current;
          current = sacrificePermanent(current, ctx.sourceOid, ctx.controller);
          break;
        }
      }

      // 2. Apply reflexive outcome
      switch (effect.outcome.kind) {
        case 'drawCards':
          return drawCards(current, ctx.controller, effect.outcome.count);
        case 'copyTriggeringSpell':
          return copyTopSpellOnStack(current, ctx.controller);
        case 'putCounterOnEachOtherControlledCreature': {
          for (const oid of current.state.battlefield) {
            if (oid === ctx.sourceOid) continue;
            if (
              controllerOf(current.state, oid) !== ctx.controller ||
              !isCreatureObject(current.state, oid)
            ) {
              continue;
            }
            current = placeCounters(current, oid, effect.outcome.counter, 1, ctx.controller);
          }
          return current;
        }
        case 'putCounterOnTargetAndGrantKeyword': {
          const targetOid =
            ctx.target?.kind === 'permanent'
              ? ctx.target.oid
              : current.state.battlefield.find(
                  (oid) =>
                    controllerOf(current.state, oid) === ctx.controller &&
                    isCreatureObject(current.state, oid),
                );
          if (targetOid === undefined || tryObject(current.state, targetOid)?.zone !== 'battlefield') {
            return current;
          }
          current = placeCounters(current, targetOid, effect.outcome.counter, 1, ctx.controller);
          return grantKeywordEot(current, ctx.sourceOid, [targetOid], effect.outcome.keyword);
        }
        case 'putCounterPerSubtypeOnTarget': {
          const sub = effect.outcome.subtype;
          const count = current.state.battlefield.filter(
            (oid) =>
              controllerOf(current.state, oid) === ctx.controller && hasSubtype(current.state, oid, sub),
          ).length;
          const targetOid =
            ctx.target?.kind === 'permanent'
              ? ctx.target.oid
              : current.state.battlefield.find(
                  (oid) =>
                    controllerOf(current.state, oid) === ctx.controller &&
                    hasSubtype(current.state, oid, sub),
                );
          if (
            count <= 0 ||
            targetOid === undefined ||
            tryObject(current.state, targetOid)?.zone !== 'battlefield'
          ) {
            return current;
          }
          return placeCounters(current, targetOid, 'plusOnePlusOne', count, ctx.controller);
        }
        case 'drawEqualToSpellsCastThisTurn': {
          const castCount = current.state.turn.spellsCastThisTurn?.[ctx.controller] ?? 0;
          return castCount > 0 ? drawCards(current, ctx.controller, castCount) : current;
        }
        case 'destroyUpToTwoTargetLands': {
          const opp = opponentOf(ctx.controller);
          const targets =
            ctx.multiTarget && ctx.multiTarget.length > 0
              ? ctx.multiTarget
                  .filter(
                    (t): t is { readonly kind: 'permanent'; readonly oid: ObjectId } =>
                      t.kind === 'permanent',
                  )
                  .map((t) => t.oid)
              : current.state.battlefield
                  .filter(
                    (oid) =>
                      controllerOf(current.state, oid) === opp && hasCardType(current.state, oid, 'land'),
                  )
                  .slice(0, 2);
          for (const oid of targets) {
            if (tryObject(current.state, oid)?.zone === 'battlefield') {
              current = destroyPermanent(current, oid, 'destroyEffect');
            }
          }
          return current;
        }
        case 'destroyTargetCreature': {
          const targetOid =
            ctx.target?.kind === 'permanent'
              ? ctx.target.oid
              : current.state.battlefield.find(
                  (oid) =>
                    controllerOf(current.state, oid) === opponentOf(ctx.controller) &&
                    isCreatureObject(current.state, oid),
                );
          if (targetOid === undefined || tryObject(current.state, targetOid)?.zone !== 'battlefield') {
            return current;
          }
          return destroyPermanent(current, targetOid, 'destroyEffect');
        }
        case 'gainLife':
          return gainLife(current, ctx.controller, effect.outcome.amount, false);
        case 'untapTargetPermanent': {
          const targetOid =
            ctx.target?.kind === 'permanent'
              ? ctx.target.oid
              : current.state.battlefield.find((oid) => {
                  const obj = tryObject(current.state, oid);
                  return (
                    obj?.zone === 'battlefield' &&
                    obj.tapped &&
                    controllerOf(current.state, oid) === ctx.controller
                  );
                });
          if (targetOid === undefined || tryObject(current.state, targetOid)?.zone !== 'battlefield') {
            return current;
          }
          return untapObject(current, targetOid);
        }
        case 'pumpSelfAndGrantTeamKeyword': {
          if (tryObject(current.state, ctx.sourceOid)?.zone === 'battlefield') {
            current = pumpCreatureEot(
              current,
              ctx.sourceOid,
              ctx.sourceOid,
              effect.outcome.power,
              effect.outcome.toughness,
            );
          }
          const team = current.state.battlefield.filter(
            (oid) =>
              controllerOf(current.state, oid) === ctx.controller && isCreatureObject(current.state, oid),
          );
          return grantKeywordEot(current, ctx.sourceOid, team, effect.outcome.keyword);
        }
      }
    },
  } satisfies EffectExecution<'reflexiveTriggerCostAction'>,

  selfAnimateUntilEot: {
    recheck: 'untargeted',
    apply: (effect: EffectOf<'selfAnimateUntilEot'>, ctx) => {
      if (tryObject(ctx.trace.state, ctx.sourceOid)?.zone !== 'battlefield') return ctx.trace;
      let current = ctx.trace;
      const typeId = continuousEffectId(current.state.nextId);
      const typeMod: ContinuousEffect = {
        id: typeId,
        kind: 'typeChange',
        layer: '4',
        affects: onlyObject(ctx.sourceOid),
        addTypes: effect.alsoArtifact === true ? ['artifact', 'creature'] : ['creature'],
        removeTypes: [],
        addSubtypes: [...effect.subtypes],
        removeAllSubtypes: effect.inAdditionToOtherTypes !== true,
        duration: 'endOfTurn',
        timestamp: current.state.nextId,
        sourceOid: ctx.sourceOid,
        enabledWhile: null,
      };
      const ptId = continuousEffectId(current.state.nextId + 1);
      const ptMod: ContinuousEffect = {
        id: ptId,
        kind: 'ptSet',
        layer: '7b',
        affects: onlyObject(ctx.sourceOid),
        power: effect.power,
        toughness: effect.toughness,
        duration: 'endOfTurn',
        timestamp: current.state.nextId + 1,
        sourceOid: ctx.sourceOid,
        enabledWhile: null,
      };
      current = withState(current, {
        ...current.state,
        nextId: current.state.nextId + 2,
        continuous: [...current.state.continuous, typeMod, ptMod],
      });
      for (const kw of effect.keywords ?? []) {
        current = grantKeywordEot(current, ctx.sourceOid, [ctx.sourceOid], kw);
      }
      return current;
    },
  } satisfies EffectExecution<'selfAnimateUntilEot'>,

  selfGainProtectionFromChosenColorUntilEot: {
    recheck: 'untargeted',
    apply: (_effect: EffectOf<'selfGainProtectionFromChosenColorUntilEot'>, ctx) => {
      if (tryObject(ctx.trace.state, ctx.sourceOid)?.zone !== 'battlefield') return ctx.trace;
      const color = chooseColorForProtection(ctx.trace, ctx.controller);
      const id = continuousEffectId(ctx.trace.state.nextId);
      const mod: AbilityChangeEffect = {
        id,
        kind: 'abilityChange',
        layer: '6',
        affects: onlyObject(ctx.sourceOid),
        addKeywords: [],
        removeKeywords: [],
        addKeywordAbilities: [{ kind: 'protection', quality: { kind: 'color', color } }],
        removeKeywordAbilities: [],
        addAbilities: [],
        prohibitActivation: false,
        removeAll: false,
        duration: 'endOfTurn',
        timestamp: ctx.trace.state.nextId,
        sourceOid: ctx.sourceOid,
        enabledWhile: null,
      };
      return withState(ctx.trace, {
        ...ctx.trace.state,
        nextId: ctx.trace.state.nextId + 1,
        continuous: [...ctx.trace.state.continuous, mod],
      });
    },
  } satisfies EffectExecution<'selfGainProtectionFromChosenColorUntilEot'>,

  revealTopCardTypeToHandRestBottom: {
    recheck: 'untargeted',
    apply: (effect: EffectOf<'revealTopCardTypeToHandRestBottom'>, ctx) => {
      const top = playerOf(ctx.trace.state, ctx.controller).library.slice(0, effect.count);
      let current = ctx.trace;
      const toBottom: ObjectId[] = [];
      for (const oid of top) {
        const types = printedCardTypes(getObject(current.state, oid).card);
        if (types.includes(effect.cardType)) {
          current = moveObject(current, oid, 'hand');
        } else {
          toBottom.push(oid);
        }
      }
      for (const oid of toBottom) {
        if (playerOf(current.state, ctx.controller).library.includes(oid)) {
          current = putOnLibrary(current, oid, 'bottom');
        }
      }
      return current;
    },
  } satisfies EffectExecution<'revealTopCardTypeToHandRestBottom'>,

  millCardIfLandGainLifeElseDamageEachOpponent: {
    recheck: 'untargeted',
    apply: (effect: EffectOf<'millCardIfLandGainLifeElseDamageEachOpponent'>, ctx) => {
      const top = playerOf(ctx.trace.state, ctx.controller).library[0];
      if (top === undefined) return ctx.trace;
      const isLand = printedCardTypes(getObject(ctx.trace.state, top).card).includes('land');
      const milled = moveObject(ctx.trace, top, 'graveyard');
      if (isLand) {
        return gainLife(milled, ctx.controller, effect.life, false);
      }
      return applyDamage(milled, [
        noncombatDamage(
          ctx.sourceOid,
          ctx.controller,
          { kind: 'player', player: opponentOf(ctx.controller) },
          effect.damage,
        ),
      ]);
    },
  } satisfies EffectExecution<'millCardIfLandGainLifeElseDamageEachOpponent'>,

  tapOrPutStunCounterOnTarget: {
    recheck: 'printedMode',
    apply: (_effect: EffectOf<'tapOrPutStunCounterOnTarget'>, ctx) => {
      if (ctx.target?.kind !== 'permanent') return ctx.trace;
      const obj = tryObject(ctx.trace.state, ctx.target.oid);
      if (obj?.zone !== 'battlefield') return ctx.trace;
      if (obj.tapped) {
        return placeCounters(ctx.trace, ctx.target.oid, 'stun', 1, ctx.controller);
      }
      return tapObject(ctx.trace, ctx.target.oid);
    },
  } satisfies EffectExecution<'tapOrPutStunCounterOnTarget'>,

  exileTopUntilNonlandMayCastFree: {
    recheck: 'untargeted',
    apply: (_effect: EffectOf<'exileTopUntilNonlandMayCastFree'>, ctx) => {
      const lib = [...playerOf(ctx.trace.state, ctx.controller).library];
      let current = ctx.trace;
      for (const oid of lib) {
        current = moveObject(current, oid, 'exile');
        const obj = tryObject(current.state, oid);
        if (obj === undefined) continue;
        if (!printedCardTypes(obj.card).includes('land')) {
          current = grantExileCastsThisTurn(current, ctx.controller, [oid]);
          break;
        }
      }
      return current;
    },
  } satisfies EffectExecution<'exileTopUntilNonlandMayCastFree'>,

  exileTopIfSubtypeMayCastUntilNextTurn: {
    recheck: 'untargeted',
    apply: (effect: EffectOf<'exileTopIfSubtypeMayCastUntilNextTurn'>, ctx) => {
      const top = playerOf(ctx.trace.state, ctx.controller).library[0];
      if (top === undefined) return ctx.trace;
      const current = moveObject(ctx.trace, top, 'exile');
      const obj = tryObject(current.state, top);
      if (obj?.zone !== 'exile') return current;
      const isMatchingCreature =
        printedCardTypes(obj.card).includes('creature') && obj.card.subtypes.includes(effect.subtype);
      if (!isMatchingCreature) return current;
      const throughTurn = current.state.turn.number + (current.state.turn.active === ctx.controller ? 2 : 1);
      return withState(
        current,
        putObject(current.state, {
          ...obj,
          exilePlayPermission: {
            player: ctx.controller,
            turn: current.state.turn.number,
            throughTurn,
          },
        }),
      );
    },
  } satisfies EffectExecution<'exileTopIfSubtypeMayCastUntilNextTurn'>,
} as const;
