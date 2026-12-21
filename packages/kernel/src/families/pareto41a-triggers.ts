/**
 * Pareto 41A — CR-faithful kernel execution for high-frequency `trigger.event`,
 * `trigger.entry`, and `trigger.step` clusters (`pareto41aTriggerAttackAndCombat`,
 * `pareto41aTriggerCastAndFlow`).
 */
import {
  cardManaValue,
  COUNTER_KINDS,
  isGrantableKeywordAbilityKind,
  mana,
  printedCardTypes,
  type CounterKind,
  type EffectOf,
  type GrantableKeyword,
  type ManaCost,
} from '@mtg/dsl';
import { refreshTransformStatics } from '../abilities';
import {
  counterCount,
  objectFilter,
  onlyObject,
  type AbilityChangeEffect,
  type ContinuousEffect,
  type EffectDuration,
  type PtModEffect,
  type PtSetEffect,
  type TypeChangeEffect,
} from '../continuous';
import { placeCounters, removeCounters } from '../counters';
import { applyDamage, gainLife } from '../damage';
import type { DamageInstance } from '../damage-types';
import { destroyPermanent, sacrificePermanent } from '../destruction';
import type { EffectExecution } from '../effects';
import { grantExileCastsIndefinitely, grantExileCastsThisTurn } from '../exile-casting';
import { canPlayerLoseGame } from '../game-rules';
import { continuousEffectId, opponentOf, preventionEffectId, type ObjectId, type PlayerId } from '../ids';
import {
  characteristicsOf,
  controllerOf,
  hasCardType,
  hasSubtype,
  isCreatureObject,
  powerOf,
  toughnessOf,
} from '../layers';
import { loseLife, setLife } from '../life';
import { executePayment, planPayment } from '../mana';
import { endGameWith } from '../sba';
import { discardFromHand } from '../scry';
import { copySpellOnStack } from '../stack-spell-targets';
import type { GameObject, GameState } from '../state';
import { emit, playerOf, putObject, updatePlayer, withState, type Trace } from '../trace';
import { canTransformPermanent, flippedPermanent } from '../transform';
import { drawCards, millCards, moveObject, tapObject, tryObject, untapObject } from '../zones';

type AttackCombatEffect = EffectOf<'pareto41aTriggerAttackAndCombat'>;
type CastFlowEffect = EffectOf<'pareto41aTriggerCastAndFlow'>;
type ApplyContext41a = Parameters<EffectExecution<'pareto41aTriggerAttackAndCombat'>['apply']>[1];

const KNOWN_COUNTER_KINDS = new Set<string>(COUNTER_KINDS);

function resolveCounterKind(name: string | undefined, fallback: CounterKind = 'charge'): CounterKind {
  if (name !== undefined && KNOWN_COUNTER_KINDS.has(name)) {
    return name as CounterKind;
  }
  return fallback;
}

function targetOidOf(target: ApplyContext41a['target']): ObjectId | undefined {
  return target !== null && target.kind !== 'player' ? target.oid : undefined;
}

function targetPlayerOf(target: ApplyContext41a['target']): PlayerId | undefined {
  return target !== null && target.kind === 'player' ? target.player : undefined;
}

function battlefieldObjects(state: GameState): readonly GameObject[] {
  const out: GameObject[] = [];
  for (const oid of state.battlefield) {
    const obj = tryObject(state, oid);
    if (obj !== undefined) out.push(obj);
  }
  return out;
}

function appendContinuous(trace: Trace, effect: ContinuousEffect): Trace {
  return withState(trace, {
    ...trace.state,
    nextId: trace.state.nextId + 1,
    continuous: [...trace.state.continuous, effect],
  });
}

function addPtMod(
  trace: Trace,
  sourceOid: ObjectId,
  oids: readonly ObjectId[],
  power: number,
  toughness: number,
  duration: EffectDuration,
): Trace {
  if (oids.length === 0 || (power === 0 && toughness === 0)) return trace;
  const eff: PtModEffect = {
    id: continuousEffectId(trace.state.nextId),
    sourceOid,
    timestamp: trace.state.nextId,
    duration,
    affects: objectFilter({ oids: [...oids] }),
    enabledWhile: null,
    kind: 'ptMod',
    layer: '7c',
    power,
    toughness,
  };
  return appendContinuous(trace, eff);
}

function grantKeywords(
  trace: Trace,
  sourceOid: ObjectId,
  oids: readonly ObjectId[],
  keywords: readonly GrantableKeyword[],
  duration: EffectDuration,
): Trace {
  if (oids.length === 0 || keywords.length === 0) return trace;
  const plain = keywords.filter((k) => !isGrantableKeywordAbilityKind(k));
  const abilities = keywords.filter((k) => isGrantableKeywordAbilityKind(k)).map((k) => ({ kind: k }));
  const eff: AbilityChangeEffect = {
    id: continuousEffectId(trace.state.nextId),
    sourceOid,
    timestamp: trace.state.nextId,
    duration,
    affects: objectFilter({ oids: [...oids] }),
    enabledWhile: null,
    kind: 'abilityChange',
    layer: '6',
    addKeywords: plain,
    removeKeywords: [],
    addKeywordAbilities: abilities,
    removeKeywordAbilities: [],
    addAbilities: [],
    prohibitActivation: false,
    removeAll: false,
  };
  return appendContinuous(trace, eff);
}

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
    combat: false,
    deathtouch: false,
    lifelink: false,
    preventable: true,
  };
}

function tryPayMana(
  trace: Trace,
  player: PlayerId,
  cost: ManaCost,
): { readonly paid: boolean; readonly trace: Trace } {
  const plan = planPayment(trace.state, player, cost);
  if (plan === null) return { paid: false, trace };
  return { paid: true, trace: executePayment(trace, player, cost, plan) };
}

function applyAttackAndCombat(effect: AttackCombatEffect, ctx: ApplyContext41a): Trace {
  let current = ctx.trace;
  const { sourceOid, controller } = ctx;
  const tOid = targetOidOf(ctx.target);
  const opp = opponentOf(controller);

  switch (effect.mode) {
    case 'soloUnblockedLifeToOneAndNoCombatDamage': {
      const def = ctx.triggeringPlayer ?? opp;
      current = setLife(current, def, 1);
      const srcObj = tryObject(current.state, sourceOid);
      if (srcObj !== undefined && srcObj.zone === 'battlefield') {
        const existing = current.state.turn.assignsNoCombatDamageThisTurn ?? [];
        current = withState(current, {
          ...current.state,
          turn: {
            ...current.state.turn,
            assignsNoCombatDamageThisTurn: [
              ...existing,
              { oid: sourceOid, incarnation: srcObj.incarnation ?? 0 },
            ],
          },
        });
      }
      return current;
    }

    case 'selfPumpPerControlledSubtype': {
      const sub = effect.subtype ?? 'Goblin';
      const count = battlefieldObjects(current.state).filter(
        (o) =>
          controllerOf(current.state, o.oid) === controller &&
          hasSubtype(current.state, o.oid, sub) &&
          (!effect.otherNoun || o.oid !== sourceOid),
      ).length;
      if (count <= 0) return current;
      return addPtMod(
        current,
        sourceOid,
        [sourceOid],
        (effect.powerDelta ?? 1) * count,
        (effect.toughnessDelta ?? 1) * count,
        'endOfTurn',
      );
    }

    case 'putCounterAndDoubleAnyCreature': {
      const recipient = tOid ?? sourceOid;
      const obj = tryObject(current.state, recipient);
      if (obj?.zone !== 'battlefield') return current;
      current = placeCounters(current, recipient, 'plusOnePlusOne', 1, controller);
      const updated = tryObject(current.state, recipient);
      const existing = updated !== undefined ? counterCount(updated.counters, 'plusOnePlusOne') : 0;
      return existing > 0
        ? placeCounters(current, recipient, 'plusOnePlusOne', existing, controller)
        : current;
    }

    case 'putCountersOnFilteredCreatures': {
      const n = effect.amount ?? 1;
      const affected: ObjectId[] = [];
      for (const o of battlefieldObjects(current.state)) {
        if (controllerOf(current.state, o.oid) !== controller) continue;
        if (!isCreatureObject(current.state, o.oid)) continue;
        if (effect.filterKind === 'landCreature' && !hasCardType(current.state, o.oid, 'land')) continue;
        if (effect.filterKind === 'other' && o.oid === sourceOid) continue;
        if (effect.filterKind === 'otherTokenOrSubtype') {
          if (o.oid === sourceOid) continue;
          const isSub = effect.subtype !== undefined && hasSubtype(current.state, o.oid, effect.subtype);
          if (!o.token && !isSub) continue;
        }
        affected.push(o.oid);
      }
      for (const oid of affected) {
        current = placeCounters(current, oid, 'plusOnePlusOne', n, controller);
      }
      if (effect.keyword !== undefined && affected.length > 0) {
        current = grantKeywords(current, sourceOid, affected, [effect.keyword], 'endOfTurn');
      }
      if (effect.secondAmount !== undefined) {
        const totalPower = battlefieldObjects(current.state)
          .filter(
            (o) =>
              controllerOf(current.state, o.oid) === controller && isCreatureObject(current.state, o.oid),
          )
          .reduce((sum, o) => sum + Math.max(0, powerOf(current.state, o.oid)), 0);
        if (totalPower >= effect.secondAmount) {
          current = drawCards(current, controller, 1);
        }
      }
      return current;
    }

    case 'floodCounterLandIsIsland': {
      if (tOid === undefined || tryObject(current.state, tOid)?.zone !== 'battlefield') return current;
      current = placeCounters(current, tOid, 'flood', 1, controller);
      const eff: TypeChangeEffect = {
        id: continuousEffectId(current.state.nextId),
        sourceOid,
        timestamp: current.state.nextId,
        duration: 'permanent',
        affects: onlyObject(tOid),
        enabledWhile: { kind: 'targetHasCounter', counter: 'flood' },
        kind: 'typeChange',
        layer: '4',
        addTypes: [],
        removeTypes: [],
        addSubtypes: ['Island'],
        removeAllSubtypes: false,
      };
      return appendContinuous(current, eff);
    }

    case 'eachPlayerRadCounters': {
      const amt = effect.amount ?? 1;
      current = millCards(current, 0, amt);
      return millCards(current, 1, amt);
    }

    case 'exileUpToOneOtherAndReturn': {
      if (
        tOid === undefined ||
        tOid === sourceOid ||
        tryObject(current.state, tOid)?.zone !== 'battlefield'
      ) {
        return current;
      }
      const moved = moveObject(current, tOid, 'exile');
      if (tryObject(moved.state, tOid)?.zone !== 'exile') return moved;
      return moveObject(moved, tOid, 'battlefield');
    }

    case 'payXAndDrawOrGain': {
      const baseCost = effect.manaCost ?? mana({});
      const avail =
        playerOf(current.state, controller).pool.W +
        playerOf(current.state, controller).pool.U +
        playerOf(current.state, controller).pool.B +
        playerOf(current.state, controller).pool.R +
        playerOf(current.state, controller).pool.G +
        playerOf(current.state, controller).pool.C;
      const fixedTotal =
        baseCost.generic + (baseCost.C ?? 0) + baseCost.W + baseCost.U + baseCost.B + baseCost.R + baseCost.G;
      const maxX = Math.max(0, avail - fixedTotal);
      if (maxX === 0 && fixedTotal > 0) {
        const res = tryPayMana(current, controller, baseCost);
        return res.paid ? res.trace : current;
      }
      const payCost: ManaCost = { ...baseCost, generic: baseCost.generic + maxX };
      const res = tryPayMana(current, controller, payCost);
      if (!res.paid) return current;
      current = res.trace;
      if (effect.gainLifeToo && maxX > 0) current = gainLife(current, controller, maxX, false);
      return maxX > 0 ? drawCards(current, controller, maxX) : current;
    }

    case 'attackCollectEvidenceCounter': {
      const needed = effect.amount ?? 3;
      const gy = playerOf(current.state, controller).graveyard;
      let total = 0;
      const picks: ObjectId[] = [];
      for (const oid of gy) {
        const o = tryObject(current.state, oid);
        if (o === undefined) continue;
        picks.push(oid);
        total += cardManaValue(o.card);
        if (total >= needed) break;
      }
      if (total < needed) return current;
      for (const oid of picks) current = moveObject(current, oid, 'exile');
      const target =
        tOid !== undefined && tryObject(current.state, tOid)?.zone === 'battlefield' ? tOid : sourceOid;
      return placeCounters(current, target, 'plusOnePlusOne', 1, controller);
    }

    case 'attackCastFreeInstantSorceryFromGraveyardMvAtMostSelfPower': {
      if (tOid === undefined || tryObject(current.state, tOid)?.zone !== 'graveyard') return current;
      const card = tryObject(current.state, tOid)?.card;
      if (card === undefined || (card.kind !== 'instant' && card.kind !== 'sorcery')) return current;
      const srcPow = Math.max(0, powerOf(current.state, sourceOid));
      if (cardManaValue(card) > srcPow) return current;
      current = moveObject(current, tOid, 'exile');
      current = grantExileCastsThisTurn(current, controller, [tOid]);
      if (effect.putCounterIfCast) {
        current = placeCounters(current, sourceOid, 'plusOnePlusOne', 1, controller);
      }
      return current;
    }

    case 'attackCastFreeInstantSorceryFromLinkedExile': {
      const src = tryObject(current.state, sourceOid);
      const refs = src?.linkedExile ?? [];
      for (const ref of refs) {
        const exiled = tryObject(current.state, ref.oid);
        if (
          exiled?.zone === 'exile' &&
          exiled.linkedExileId === ref.linkId &&
          (exiled.card.kind === 'instant' || exiled.card.kind === 'sorcery')
        ) {
          return grantExileCastsThisTurn(current, controller, [ref.oid]);
        }
      }
      return current;
    }

    case 'attackSetOtherCreaturesBasePtToSelf': {
      const p = powerOf(current.state, sourceOid);
      const t = toughnessOf(current.state, sourceOid);
      const others = battlefieldObjects(current.state)
        .filter(
          (o) =>
            o.oid !== sourceOid &&
            controllerOf(current.state, o.oid) === controller &&
            isCreatureObject(current.state, o.oid),
        )
        .map((o) => o.oid);
      if (others.length === 0) return current;
      const eff: PtSetEffect = {
        id: continuousEffectId(current.state.nextId),
        sourceOid,
        timestamp: current.state.nextId,
        duration: 'endOfTurn',
        affects: objectFilter({ oids: others }),
        enabledWhile: null,
        kind: 'ptSet',
        layer: '7b',
        power: p,
        toughness: t,
      };
      return appendContinuous(current, eff);
    }

    case 'attackControlledMinPowerPumpAndKeyword': {
      const minP = effect.amount ?? 4;
      const targets = battlefieldObjects(current.state)
        .filter(
          (o) =>
            controllerOf(current.state, o.oid) === controller &&
            isCreatureObject(current.state, o.oid) &&
            powerOf(current.state, o.oid) >= minP,
        )
        .map((o) => o.oid);
      current = addPtMod(
        current,
        sourceOid,
        targets,
        effect.powerDelta ?? 1,
        effect.toughnessDelta ?? 1,
        'endOfTurn',
      );
      return effect.keyword !== undefined
        ? grantKeywords(current, sourceOid, targets, [effect.keyword], 'endOfTurn')
        : current;
    }

    case 'attackPumpAndDamageController': {
      const atk = ctx.triggeringCreature;
      if (atk !== undefined && tryObject(current.state, atk)?.zone === 'battlefield') {
        current = addPtMod(
          current,
          sourceOid,
          [atk],
          effect.powerDelta ?? 2,
          effect.toughnessDelta ?? 0,
          'endOfTurn',
        );
      }
      return applyDamage(current, [
        noncombatDamage(sourceOid, controller, { kind: 'player', player: controller }, effect.amount ?? 1),
      ]);
    }

    case 'combatDamagePlayerLosesGame': {
      const victim = ctx.triggeringPlayer ?? opp;
      return canPlayerLoseGame(current.state, victim)
        ? endGameWith(current, opponentOf(victim), victim, 'spellOrAbility')
        : current;
    }

    case 'combatDamageDestroyCantRegen': {
      const victim = tOid ?? ctx.triggeringCreature;
      if (victim === undefined || tryObject(current.state, victim)?.zone !== 'battlefield') return current;
      return destroyPermanent(current, victim, 'destroyEffect', true);
    }

    case 'combatDamageMutualDrawThatMany': {
      const amt = Math.max(0, ctx.triggeringDamageAmount ?? effect.amount ?? 1);
      if (amt <= 0) return current;
      const damaged = ctx.triggeringPlayer ?? opp;
      current = drawCards(current, controller, amt);
      return drawCards(current, damaged, amt);
    }

    case 'combatDamagePoisonCounters': {
      const victim = ctx.triggeringPlayer ?? opp;
      const amt = effect.amount ?? 2;
      const nextPoison = (playerOf(current.state, victim).poison ?? 0) + amt;
      return withState(
        current,
        updatePlayer(current.state, victim, (p) => ({ ...p, poison: nextPoison })),
      );
    }

    case 'combatDamageGoadEachControlled': {
      const victim = ctx.triggeringPlayer ?? opp;
      for (const o of battlefieldObjects(current.state)) {
        if (controllerOf(current.state, o.oid) === victim && isCreatureObject(current.state, o.oid)) {
          current = withState(current, putObject(current.state, { ...o, goadedUntilNextTurnBy: controller }));
        }
      }
      return current;
    }

    case 'combatDamageExileTopXCastFreeMvAtMostX': {
      const damaged = ctx.triggeringPlayer ?? opp;
      const amt = Math.max(0, ctx.triggeringDamageAmount ?? 0);
      if (amt <= 0) return current;
      const top = playerOf(current.state, damaged).library.slice(0, amt);
      const granted: ObjectId[] = [];
      for (const oid of top) {
        current = moveObject(current, oid, 'exile');
        const o = tryObject(current.state, oid);
        if (o?.zone === 'exile' && cardManaValue(o.card) <= amt) granted.push(oid);
      }
      return granted.length > 0 ? grantExileCastsThisTurn(current, controller, granted) : current;
    }

    case 'combatDamageUntapLandsExtraCombatLandCreaturesOnly': {
      for (const o of battlefieldObjects(current.state)) {
        if (
          controllerOf(current.state, o.oid) === controller &&
          o.tapped &&
          hasCardType(current.state, o.oid, 'land')
        ) {
          current = untapObject(current, o.oid);
        }
      }
      const existing = current.state.turn.additionalCombatPhases ?? 0;
      return withState(current, {
        ...current.state,
        turn: { ...current.state.turn, additionalCombatPhases: existing + 1 },
      });
    }

    case 'combatDamageExileTopFaceDownPlayable': {
      const damaged = ctx.triggeringPlayer ?? opp;
      const top = playerOf(current.state, damaged).library[0];
      if (top === undefined) return current;
      current = moveObject(current, top, 'exile');
      if (tryObject(current.state, top)?.zone !== 'exile') return current;
      return grantExileCastsIndefinitely(current, controller, [top]);
    }

    case 'combatDamagePointCounterWinCheck': {
      const src = tryObject(current.state, sourceOid);
      if (src?.zone !== 'battlefield') return current;
      const pointCounter = resolveCounterKind('point');
      current = placeCounters(current, sourceOid, pointCounter, 1, controller);
      const updated = tryObject(current.state, sourceOid);
      const pts = updated !== undefined ? counterCount(updated.counters, pointCounter) : 0;
      if (pts >= 10) {
        current = removeCounters(current, sourceOid, pointCounter, pts).trace;
        const damaged = ctx.triggeringPlayer ?? opp;
        if (canPlayerLoseGame(current.state, damaged)) {
          return endGameWith(current, opponentOf(damaged), damaged, 'spellOrAbility');
        }
      }
      return current;
    }

    case 'returnDiedCardToBfUnderYourControl': {
      const diedOid = ctx.triggeringCreature;
      if (diedOid === undefined || tryObject(current.state, diedOid)?.zone !== 'graveyard') return current;
      if (effect.manaCost !== undefined) {
        const res = tryPayMana(current, controller, effect.manaCost);
        if (!res.paid) return current;
        current = res.trace;
      }
      current = moveObject(current, diedOid, 'battlefield', { controller });
      if (effect.becomesZombie && tryObject(current.state, diedOid)?.zone === 'battlefield') {
        const eff: TypeChangeEffect = {
          id: continuousEffectId(current.state.nextId),
          sourceOid,
          timestamp: current.state.nextId,
          duration: 'permanent',
          affects: onlyObject(diedOid),
          enabledWhile: null,
          kind: 'typeChange',
          layer: '4',
          addTypes: [],
          removeTypes: [],
          addSubtypes: ['Zombie'],
          removeAllSubtypes: false,
        };
        current = appendContinuous(current, eff);
      }
      return current;
    }

    case 'attackingControllerMillOrLoseLife': {
      const atkCtrl =
        ctx.triggeringCreature !== undefined
          ? controllerOf(current.state, ctx.triggeringCreature)
          : (ctx.triggeringPlayer ?? opp);
      if (effect.secondAmount !== undefined) {
        return millCards(current, atkCtrl, effect.secondAmount);
      }
      return loseLife(current, atkCtrl, effect.amount ?? 1);
    }

    case 'youAttackSurveilAttackedOpponents': {
      const count = current.state.combat.attacks.length > 0 ? 1 : 0;
      return count > 0 ? millCards(current, controller, count) : current;
    }

    case 'youAttackGoadCantBlock': {
      if (tOid === undefined || tryObject(current.state, tOid)?.zone !== 'battlefield') return current;
      const obj = tryObject(current.state, tOid);
      if (obj !== undefined) {
        current = withState(current, putObject(current.state, { ...obj, goadedUntilNextTurnBy: controller }));
      }
      return current;
    }

    case 'youAttackDeathtouchAndDungeonBonus': {
      if (tOid === undefined || tryObject(current.state, tOid)?.zone !== 'battlefield') return current;
      return grantKeywords(current, sourceOid, [tOid], ['deathtouch'], 'endOfTurn');
    }

    case 'youAttackGrantProtCreaturesAndExplore': {
      if (tOid === undefined || tryObject(current.state, tOid)?.zone !== 'battlefield') return current;
      const top = playerOf(current.state, controller).library[0];
      if (top === undefined) {
        return emit(current, { type: 'explored', player: controller, oid: tOid, land: false });
      }
      const topObj = tryObject(current.state, top);
      const isLand = topObj !== undefined && printedCardTypes(topObj.card).includes('land');
      if (isLand) {
        current = moveObject(current, top, 'hand');
      } else {
        current = placeCounters(current, tOid, 'plusOnePlusOne', 1, controller);
      }
      return emit(current, { type: 'explored', player: controller, oid: tOid, land: isLand });
    }
  }
}

function applyCastAndFlow(effect: CastFlowEffect, ctx: ApplyContext41a): Trace {
  let current = ctx.trace;
  const { sourceOid, controller } = ctx;
  const tOid = targetOidOf(ctx.target);
  const tPlayer = targetPlayerOf(ctx.target);
  const opp = opponentOf(controller);

  switch (effect.mode) {
    case 'copyTriggeringSpellWithOptions': {
      const topSpell = [...current.state.stack].reverse().find((s) => s.ability === null);
      if (topSpell === undefined) return current;
      if (effect.unlessMana !== undefined) {
        const res = tryPayMana(current, topSpell.controller, effect.unlessMana);
        if (res.paid) return res.trace;
      }
      const obj = tryObject(current.state, topSpell.oid);
      if (obj === undefined) return current;
      const copies = effect.stormPreviousInstantSorcery
        ? Math.max(0, (current.state.turn.spellsCastThisTurn?.[controller] ?? 1) - 1)
        : 1;
      if (obj.card.kind === 'instant' || obj.card.kind === 'sorcery') {
        for (let i = 0; i < copies; i += 1) {
          current = copySpellOnStack(current, topSpell.oid, { controller });
        }
      }
      return current;
    }

    case 'counterSpellUnlessSacrificeCreature': {
      const idx = [...current.state.stack]
        .map((s, i) => ({ s, i }))
        .reverse()
        .find((e) => e.s.ability === null)?.i;
      if (idx === undefined) return current;
      const spell = current.state.stack[idx]!;
      const sacCandidate = battlefieldObjects(current.state).find(
        (o) =>
          controllerOf(current.state, o.oid) === spell.controller && isCreatureObject(current.state, o.oid),
      );
      if (sacCandidate !== undefined) {
        return sacrificePermanent(current, sacCandidate.oid, spell.controller);
      }
      const restStack = current.state.stack.filter((_, i) => i !== idx);
      current = withState(current, { ...current.state, stack: restStack });
      return moveObject(current, spell.oid, 'graveyard');
    }

    case 'putCounterOnSelfOrTarget': {
      const recipient =
        tOid !== undefined && tryObject(current.state, tOid)?.zone === 'battlefield' ? tOid : sourceOid;
      if (tryObject(current.state, recipient)?.zone !== 'battlefield') return current;
      const kind = resolveCounterKind(effect.counterName, effect.counter ?? 'plusOnePlusOne');
      return placeCounters(current, recipient, kind, effect.amount ?? 1, controller);
    }

    case 'putCountersEqualSpellMvOnTarget': {
      if (tOid === undefined || tryObject(current.state, tOid)?.zone !== 'battlefield') return current;
      const spellObj =
        ctx.triggeringStackOid !== undefined ? tryObject(current.state, ctx.triggeringStackOid) : undefined;
      const mv = ctx.referentManaValue ?? (spellObj !== undefined ? cardManaValue(spellObj.card) : 0);
      return mv > 0 ? placeCounters(current, tOid, 'plusOnePlusOne', mv, controller) : current;
    }

    case 'putCountersEqualSpellMvOnSelf': {
      if (tryObject(current.state, sourceOid)?.zone !== 'battlefield') return current;
      const spellObj =
        ctx.triggeringStackOid !== undefined ? tryObject(current.state, ctx.triggeringStackOid) : undefined;
      const mv = ctx.referentManaValue ?? (spellObj !== undefined ? cardManaValue(spellObj.card) : 0);
      const kind = resolveCounterKind(effect.counterName, effect.counter ?? 'charge');
      return mv > 0 ? placeCounters(current, sourceOid, kind, mv, controller) : current;
    }

    case 'grantTurnDelayedTrigger': {
      const srcObj = tryObject(current.state, sourceOid);
      if (srcObj === undefined) return current;
      const watch =
        effect.delayedKind === 'creatureEntersPutCounterAndHaste'
          ? ('creatureYouControlEnters' as const)
          : effect.delayedKind === 'creatureAttacksGainLifelink'
            ? ('creatureAttacks' as const)
            : ('youCastSpell' as const);
      const effects =
        effect.delayedKind === 'creatureEntersPutCounterAndHaste'
          ? [
              {
                kind: 'putCounters' as const,
                counter: 'plusOnePlusOne' as const,
                count: 1,
                target: { kind: 'triggeringCreature' as const },
              },
              {
                kind: 'grantKeywordUntilEndOfTurn' as const,
                keyword: 'haste' as const,
                target: { kind: 'triggeringCreature' as const },
              },
            ]
          : effect.delayedKind === 'creatureAttacksGainLifelink'
            ? [
                {
                  kind: 'grantKeywordUntilEndOfTurn' as const,
                  keyword: 'lifelink' as const,
                  target: { kind: 'triggeringCreature' as const },
                },
              ]
            : [
                {
                  kind: 'putCounters' as const,
                  counter: 'plusOnePlusOne' as const,
                  count: 1,
                  target: { kind: 'targetCreatureYouControl' as const },
                },
              ];
      const existing = current.state.turn.turnDelayedTriggers ?? [];
      const ch = characteristicsOf(current.state, sourceOid);
      return withState(current, {
        ...current.state,
        turn: {
          ...current.state.turn,
          turnDelayedTriggers: [
            ...existing,
            {
              controller,
              sourceOid,
              sourceCard: srcObj.card,
              sourceCharacteristics: { colors: [...ch.colors], subtypes: [...ch.subtypes] },
              sourceBattlefieldIncarnation: srcObj.incarnation ?? 0,
              watch,
              effects,
            },
          ],
        },
      });
    }

    case 'dilemmaEachOppLosesAndYouGain': {
      const amt = effect.amount ?? 1;
      current = loseLife(current, opp, amt);
      return gainLife(current, controller, amt, false);
    }

    case 'scryLookedCountersOrTap': {
      const amt = Math.max(0, ctx.triggeringDamageAmount ?? 1);
      if (tOid === undefined || tryObject(current.state, tOid)?.zone !== 'battlefield') return current;
      if (effect.scryOp === 'tap') return tapObject(current, tOid);
      return amt > 0 ? placeCounters(current, tOid, 'plusOnePlusOne', 1, controller) : current;
    }

    case 'scryRevealTopLandToBfTapped': {
      const top = playerOf(current.state, controller).library[0];
      if (top === undefined) return current;
      const obj = tryObject(current.state, top);
      if (obj !== undefined && printedCardTypes(obj.card).includes('land')) {
        return moveObject(current, top, 'battlefield', { tapped: true, controller });
      }
      return current;
    }

    case 'scryOrSurveilCastTopFree': {
      const top = playerOf(current.state, controller).library[0];
      return top !== undefined ? moveObject(current, top, 'hand') : current;
    }

    case 'councilDeliberationExileGyDraw': {
      if (tryObject(current.state, sourceOid)?.zone !== 'graveyard') return current;
      current = moveObject(current, sourceOid, 'exile');
      return drawCards(current, controller, 1);
    }

    case 'diesReturnAtNextEndStep': {
      const diedOid = ctx.triggeringCreature;
      const diedObj = diedOid !== undefined ? tryObject(current.state, diedOid) : undefined;
      if (diedObj?.zone !== 'graveyard') return current;
      const existing = current.state.delayedEndStepGraveyardReturns ?? [];
      return withState(current, {
        ...current.state,
        delayedEndStepGraveyardReturns: [
          ...existing,
          { oid: diedOid!, incarnation: diedObj.incarnation ?? 0, controller },
        ],
      });
    }

    case 'diesReturnWithCounterFlyingAngel': {
      const diedOid = ctx.triggeringCreature;
      const diedObj = diedOid !== undefined ? tryObject(current.state, diedOid) : undefined;
      if (diedObj?.zone !== 'graveyard') return current;
      current = moveObject(current, diedOid!, 'battlefield', { controller: diedObj.owner });
      if (tryObject(current.state, diedOid!)?.zone !== 'battlefield') return current;
      current = placeCounters(current, diedOid!, 'plusOnePlusOne', 1, controller);
      const eff: TypeChangeEffect = {
        id: continuousEffectId(current.state.nextId),
        sourceOid,
        timestamp: current.state.nextId,
        duration: 'permanent',
        affects: onlyObject(diedOid!),
        enabledWhile: null,
        kind: 'typeChange',
        layer: '4',
        addTypes: [],
        removeTypes: [],
        addSubtypes: ['Angel'],
        removeAllSubtypes: false,
      };
      current = appendContinuous(current, eff);
      return grantKeywords(current, sourceOid, [diedOid!], ['flying'], 'permanent');
    }

    case 'diesSearchSameName': {
      const diedOid = ctx.triggeringCreature;
      const diedObj = diedOid !== undefined ? tryObject(current.state, diedOid) : undefined;
      if (diedObj === undefined) return current;
      const match = playerOf(current.state, controller).library.find(
        (oid) => tryObject(current.state, oid)?.card.name === diedObj.card.name,
      );
      if (match !== undefined) current = moveObject(current, match, 'hand');
      return current;
    }

    case 'diesCastInstantFromGraveyardExile': {
      if (tOid === undefined || tryObject(current.state, tOid)?.zone !== 'graveyard') return current;
      const obj = tryObject(current.state, tOid);
      if (obj?.card.kind !== 'instant') return current;
      current = moveObject(current, tOid, 'exile');
      return grantExileCastsThisTurn(current, controller, [tOid]);
    }

    case 'diesDrawAndCounterSelf': {
      current = drawCards(current, controller, 1);
      return tryObject(current.state, sourceOid)?.zone === 'battlefield'
        ? placeCounters(current, sourceOid, 'plusOnePlusOne', 1, controller)
        : current;
    }

    case 'diesOppLosesAndYouGain': {
      const amt = effect.amount ?? 1;
      const target = tPlayer ?? opp;
      current = loseLife(current, target, amt);
      return gainLife(current, controller, amt, false);
    }

    case 'diesSearchBasicLandTapped': {
      const basic = playerOf(current.state, controller).library.find((oid) => {
        const c = tryObject(current.state, oid)?.card;
        return c !== undefined && printedCardTypes(c).includes('land') && c.supertypes.includes('basic');
      });
      return basic !== undefined
        ? moveObject(current, basic, 'battlefield', { tapped: true, controller })
        : current;
    }

    case 'titanLittjaraDrawDiscard': {
      const srcObj = tryObject(current.state, sourceOid);
      const srcSubs = characteristicsOf(current.state, sourceOid).subtypes;
      const matches = battlefieldObjects(current.state).filter(
        (o) =>
          o.oid !== sourceOid &&
          controllerOf(current.state, o.oid) === controller &&
          isCreatureObject(current.state, o.oid) &&
          characteristicsOf(current.state, o.oid).subtypes.some((s) => srcSubs.includes(s)),
      ).length;
      if (srcObj === undefined || matches <= 0) return current;
      current = drawCards(current, controller, matches);
      const hand = playerOf(current.state, controller).hand;
      const drop = hand[hand.length - 1];
      return drop !== undefined ? discardFromHand(current, controller, [drop], null) : current;
    }

    case 'castNoncreatureBecomeArtifactCreature': {
      if (tryObject(current.state, sourceOid)?.zone !== 'battlefield') return current;
      const eff: TypeChangeEffect = {
        id: continuousEffectId(current.state.nextId),
        sourceOid,
        timestamp: current.state.nextId,
        duration: 'endOfTurn',
        affects: onlyObject(sourceOid),
        enabledWhile: null,
        kind: 'typeChange',
        layer: '4',
        addTypes: ['creature'],
        removeTypes: [],
        addSubtypes: [],
        removeAllSubtypes: false,
      };
      return appendContinuous(current, eff);
    }

    case 'exileTopCardFaceDown': {
      const top = playerOf(current.state, controller).library[0];
      return top !== undefined ? moveObject(current, top, 'exile') : current;
    }

    case 'exileTopLibraryOfTriggeringOppAndDraw': {
      const target = ctx.triggeringPlayer ?? opp;
      const n = effect.amount ?? 2;
      for (const oid of playerOf(current.state, target).library.slice(0, n)) {
        current = moveObject(current, oid, 'exile');
      }
      return drawCards(current, controller, n);
    }

    case 'stepDealDamageToTriggeringPlayer': {
      const target = ctx.triggeringPlayer ?? opp;
      return applyDamage(current, [
        noncombatDamage(sourceOid, controller, { kind: 'player', player: target }, effect.amount ?? 2),
      ]);
    }

    case 'stepCollectEvidence': {
      const needed = effect.amount ?? 4;
      let total = 0;
      const picks: ObjectId[] = [];
      for (const oid of playerOf(current.state, controller).graveyard) {
        const o = tryObject(current.state, oid);
        if (o === undefined) continue;
        picks.push(oid);
        total += cardManaValue(o.card);
        if (total >= needed) break;
      }
      if (total < needed) return current;
      for (const oid of picks) current = moveObject(current, oid, 'exile');
      return current;
    }

    case 'stepBoreCounterAndTransform': {
      const src = tryObject(current.state, sourceOid);
      if (src?.zone !== 'battlefield') return current;
      const boreCounter = resolveCounterKind('bore');
      current = placeCounters(current, sourceOid, boreCounter, 1, controller);
      const updated = tryObject(current.state, sourceOid);
      const bores = updated !== undefined ? counterCount(updated.counters, boreCounter) : 0;
      if (bores >= 3 && canTransformPermanent(current.state, sourceOid, true)) {
        current = removeCounters(current, sourceOid, boreCounter, bores).trace;
        const objAfter = tryObject(current.state, sourceOid);
        const flipped = objAfter !== undefined ? flippedPermanent(objAfter) : null;
        if (flipped !== null) {
          current = withState(current, putObject(current.state, flipped));
          current = withState(current, refreshTransformStatics(current.state, sourceOid));
        }
      }
      return current;
    }

    case 'stepPayManaTransformSelf': {
      const cost = effect.manaCost ?? mana({ G: 1 });
      const res = tryPayMana(current, controller, cost);
      if (!res.paid) return current;
      current = res.trace;
      const obj = tryObject(current.state, sourceOid);
      if (obj?.zone === 'battlefield' && canTransformPermanent(current.state, sourceOid, true)) {
        const flipped = flippedPermanent(obj);
        if (flipped !== null) {
          current = withState(current, putObject(current.state, flipped));
          current = withState(current, refreshTransformStatics(current.state, sourceOid));
        }
      }
      return current;
    }

    case 'stepDealPlaneswalkerCountDamageEachOpp': {
      const pwCount = battlefieldObjects(current.state).filter(
        (o) =>
          controllerOf(current.state, o.oid) === controller &&
          hasCardType(current.state, o.oid, 'planeswalker'),
      ).length;
      if (pwCount <= 0) return current;
      return applyDamage(current, [
        noncombatDamage(sourceOid, controller, { kind: 'player', player: opp }, pwCount),
      ]);
    }

    case 'entryMillPickArtifactOrLand': {
      const amt = effect.amount ?? 3;
      const before = new Set(playerOf(current.state, controller).graveyard);
      current = millCards(current, controller, amt);
      const picked = playerOf(current.state, controller).graveyard.find((oid) => {
        if (before.has(oid)) return false;
        const c = tryObject(current.state, oid)?.card;
        return (
          c !== undefined &&
          (printedCardTypes(c).includes('artifact') || printedCardTypes(c).includes('land'))
        );
      });
      return picked !== undefined ? moveObject(current, picked, 'hand') : current;
    }

    case 'entryDevotionBounceOrRegrowth': {
      if (tOid === undefined) return current;
      const obj = tryObject(current.state, tOid);
      if (effect.devotionColors === 'sultai') {
        return obj?.zone === 'graveyard' ? moveObject(current, tOid, 'hand') : current;
      }
      return obj?.zone === 'battlefield' ? moveObject(current, tOid, 'hand') : current;
    }

    case 'entryRevealHandRansom': {
      const oppHand = playerOf(current.state, opp).hand;
      const nonland = oppHand.find((oid) => {
        const c = tryObject(current.state, oid)?.card;
        return c !== undefined && !printedCardTypes(c).includes('land');
      });
      return nonland !== undefined ? moveObject(current, nonland, 'exile') : current;
    }

    case 'payManaDrawAndEachOppLosesLife': {
      const cost = effect.manaCost ?? mana({ generic: 1 });
      const res = tryPayMana(current, controller, cost);
      if (!res.paid) return current;
      current = drawCards(res.trace, controller, 1);
      return loseLife(current, opp, effect.amount ?? 1);
    }

    case 'damageSelfDealNToYou':
      return applyDamage(current, [
        noncombatDamage(sourceOid, controller, { kind: 'player', player: controller }, effect.amount ?? 1),
      ]);

    case 'untapControlledPermanentsWithCounter': {
      for (const o of battlefieldObjects(current.state)) {
        if (controllerOf(current.state, o.oid) !== controller || !o.tapped) continue;
        const hasAny = Object.values(o.counters).some((n) => (n ?? 0) > 0);
        if (hasAny) current = untapObject(current, o.oid);
      }
      return current;
    }

    case 'selfEntersPreventAllDamageThisTurn': {
      const shield = {
        id: preventionEffectId(current.state.nextId),
        sourceOid,
        controller,
        timestamp: current.state.nextId,
        duration: 'endOfTurn' as const,
        selfReplacement: false,
        trigger: {
          kind: 'damage' as const,
          toPlayer: controller,
          toPermanent: null,
          toController: null,
          toPermanentCardType: null,
          fromSource: null,
          fromSpellSource: null,
          combatOnly: false,
        },
        modification: { kind: 'preventDamage' as const, amount: 'all' as const },
      };
      return withState(current, {
        ...current.state,
        replacements: [...current.state.replacements, shield],
        nextId: current.state.nextId + 1,
      });
    }

    case 'preventedDamagePutCountersOnSelf': {
      const amt = Math.max(0, ctx.triggeringDamageAmount ?? 1);
      return tryObject(current.state, sourceOid)?.zone === 'battlefield' && amt > 0
        ? placeCounters(current, sourceOid, 'plusOnePlusOne', amt, controller)
        : current;
    }

    case 'castColorlessSpellSelfTrampleAndPumpMv': {
      if (tryObject(current.state, sourceOid)?.zone !== 'battlefield') return current;
      const spellObj =
        ctx.triggeringStackOid !== undefined ? tryObject(current.state, ctx.triggeringStackOid) : undefined;
      const mv = ctx.referentManaValue ?? (spellObj !== undefined ? cardManaValue(spellObj.card) : 0);
      current = grantKeywords(current, sourceOid, [sourceOid], ['trample'], 'endOfTurn');
      return mv > 0 ? addPtMod(current, sourceOid, [sourceOid], mv, mv, 'endOfTurn') : current;
    }

    case 'exileTopLibraryOfTargetPlayer': {
      const target = tPlayer ?? opp;
      const top = playerOf(current.state, target).library[0];
      return top !== undefined ? moveObject(current, top, 'exile') : current;
    }

    case 'returnSelfFromGraveyardAction': {
      if (tryObject(current.state, sourceOid)?.zone !== 'graveyard') return current;
      if (effect.manaCost !== undefined) {
        const res = tryPayMana(current, controller, effect.manaCost);
        if (!res.paid) return current;
        current = res.trace;
      }
      return moveObject(current, sourceOid, effect.destination === 'battlefield' ? 'battlefield' : 'hand', {
        controller,
      });
    }
  }
}

export const pareto41aTriggerExecution = {
  pareto41aTriggerAttackAndCombat: {
    recheck: 'untargeted',
    apply: applyAttackAndCombat,
  } satisfies EffectExecution<'pareto41aTriggerAttackAndCombat'>,
  pareto41aTriggerCastAndFlow: {
    recheck: 'untargeted',
    apply: applyCastAndFlow,
  } satisfies EffectExecution<'pareto41aTriggerCastAndFlow'>,
} as const;
