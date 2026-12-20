/**
 * Pareto 34C CR-faithful kernel executions for generalized `trigger.entry`
 * ETB effect families.
 */
import {
  colorsFromCost,
  isCastable,
  isGrantableKeywordAbilityKind,
  manaValue,
  type Card,
  type Color,
  type EffectOf,
  type GrantableKeyword,
} from '@mtg/dsl';
import {
  objectFilter,
  onlyObject,
  type AbilityChangeEffect,
  type ControlEffect,
  type PtModEffect,
  type PtSetEffect,
  type TypeChangeEffect,
} from '../continuous';
import { placeCounters, removeCounters } from '../counters';
import { applyDamage, gainLife } from '../damage';
import type { DamageInstance } from '../damage-types';
import { destroyPermanent, sacrificePermanent } from '../destruction';
import { devotionFromMap } from '../devotion';
import type { EffectExecution } from '../effects';
import { grantExileCastsIndefinitely, grantExileCastsThisTurn } from '../exile-casting';
import { continuousEffectId, opponentOf, type ObjectId, type PlayerId } from '../ids';
import { controllerOf, hasCardType, hasSubtype, isCreatureObject, powerOf } from '../layers';
import { loseLife } from '../life';
import { executePayment, planPayment } from '../mana';
import { tableObjects } from '../object-table';
import { temptWithRing } from '../ring';
import { discardFromHand } from '../scry';
import type { GameState } from '../state';
import { playerOf, putObject, updatePlayer, withState, type Trace } from '../trace';
import {
  battlefieldObjects,
  creaturesControlledBy,
  drawCards,
  holdTappedWhileSourceControlled,
  millCards,
  moveObject,
  putOnLibrary,
  shuffleLibrary,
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

function grantKeywords(
  trace: Trace,
  sourceOid: ObjectId,
  oids: readonly ObjectId[],
  keywords: readonly GrantableKeyword[],
  duration: 'endOfTurn' | 'whileOnBattlefield' | 'permanent',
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
    duration,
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

function addPumpEot(
  trace: Trace,
  sourceOid: ObjectId,
  oids: readonly ObjectId[],
  power: number,
  toughness: number,
): Trace {
  if (oids.length === 0) return trace;
  const id = continuousEffectId(trace.state.nextId);
  const mod: PtModEffect = {
    id,
    kind: 'ptMod',
    layer: '7c',
    affects: objectFilter({ oids: [...oids] }),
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

function proliferateOnce(trace: Trace, controller: PlayerId): Trace {
  let next = trace;
  for (const obj of battlefieldObjects(next.state)) {
    const isYours = controllerOf(next.state, obj.oid) === controller;
    if (isYours && (obj.counters.plusOnePlusOne ?? 0) > 0) {
      next = placeCounters(next, obj.oid, 'plusOnePlusOne', 1);
    } else if (!isYours && (obj.counters.minusOneMinusOne ?? 0) > 0) {
      next = placeCounters(next, obj.oid, 'minusOneMinusOne', 1);
    } else if (isYours && (obj.counters.loyalty ?? 0) > 0) {
      next = placeCounters(next, obj.oid, 'loyalty', 1);
    } else if (!isYours && (obj.counters.stun ?? 0) > 0) {
      next = placeCounters(next, obj.oid, 'stun', 1);
    }
  }
  const opp = opponentOf(controller);
  if ((playerOf(next.state, opp).poison ?? 0) > 0) {
    next = withState(
      next,
      updatePlayer(next.state, opp, (p) => ({ ...p, poison: (p.poison ?? 0) + 1 })),
    );
  }
  return next;
}

function blightControlled(trace: Trace, controller: PlayerId, count: number): Trace {
  const creatures = creaturesControlledBy(trace.state, controller);
  const chosen = creatures[0];
  if (!chosen) return trace;
  return placeCounters(trace, chosen.oid, 'minusOneMinusOne', count);
}

function cardMv(card: Card): number {
  return isCastable(card) ? manaValue(card.manaCost) : 0;
}

function cardMatchesType(card: Card, type: string): boolean {
  if (type === 'nonland') return card.kind !== 'land';
  if (type === 'historic') {
    return (
      card.kind === 'artifact' ||
      card.supertypes.includes('legendary') ||
      (card.kind === 'enchantment' && card.subtypes.includes('Saga'))
    );
  }
  return card.kind === type;
}

type ExecCtx = Parameters<EffectExecution<'entryOptionalCostAction'>['apply']>[1];

function ctxTargets(ctx: ExecCtx) {
  return ctx.multiTarget ?? (ctx.target ? [ctx.target] : []);
}

function targetObjectIds(ctx: ExecCtx): ObjectId[] {
  const out: ObjectId[] = [];
  for (const t of ctxTargets(ctx)) {
    if (t.kind !== 'player') out.push(t.oid);
  }
  return out;
}

function devotionForColor(state: GameState, controller: PlayerId, color: Color): number {
  const map = new Map<ObjectId, { readonly controller: PlayerId }>();
  for (const oid of state.battlefield) {
    map.set(oid, { controller: controllerOf(state, oid) });
  }
  return devotionFromMap(state, controller, [color], map);
}

export const pareto34cTriggerEntryExecution = {
  entryOptionalCostAction: {
    recheck: 'untargeted',
    apply: (effect: EffectOf<'entryOptionalCostAction'>, ctx) => {
      const { controller, sourceOid } = ctx;
      const targets = ctxTargets(ctx);
      const tOids = targetObjectIds(ctx);
      const opp = opponentOf(controller);
      let next = ctx.trace;
      let paid = false;
      let paidCount = 0;
      let paidMv = 0;
      let sacrificedPower = 0;

      const cost = effect.cost;
      switch (cost.kind) {
        case 'eldraziProcess': {
          const candidate = next.state.exile.find((oid) => tryObject(next.state, oid)?.owner === opp);
          if (candidate !== undefined) {
            next = moveObject(next, candidate, 'graveyard');
            paid = true;
            paidCount = 1;
          }
          break;
        }
        case 'forage': {
          const foods = battlefieldObjects(next.state).filter(
            (o) => controllerOf(next.state, o.oid) === controller && hasSubtype(next.state, o.oid, 'Food'),
          );
          if (foods[0] !== undefined) {
            next = sacrificePermanent(next, foods[0].oid, controller);
            paid = true;
            paidCount = 1;
          } else {
            const gy = playerOf(next.state, controller).graveyard;
            if (gy.length >= 3) {
              for (const oid of gy.slice(0, 3)) {
                next = moveObject(next, oid, 'exile');
              }
              paid = true;
              paidCount = 3;
            }
          }
          break;
        }
        case 'blight': {
          const creatures = creaturesControlledBy(next.state, controller);
          if (creatures[0] !== undefined) {
            next = placeCounters(next, creatures[0].oid, 'minusOneMinusOne', cost.count);
            paid = true;
            paidCount = cost.count;
          }
          break;
        }
        case 'payMana': {
          const plan = planPayment(next.state, controller, cost.mana);
          if (plan !== null) {
            next = executePayment(next, controller, cost.mana, plan);
            paid = true;
            paidCount = 1;
          }
          break;
        }
        case 'payLife': {
          if (playerOf(next.state, controller).life > cost.life) {
            next = loseLife(next, controller, cost.life);
            paid = true;
            paidCount = cost.life;
          }
          break;
        }
        case 'sacrifice': {
          const perms = battlefieldObjects(next.state).filter(
            (o) => controllerOf(next.state, o.oid) === controller,
          );
          const candidate = perms.find((o) => {
            switch (cost.what) {
              case 'token':
                return o.token;
              case 'creature':
                return isCreatureObject(next.state, o.oid);
              case 'otherCreature':
                return o.oid !== sourceOid && isCreatureObject(next.state, o.oid);
              case 'artifact':
                return hasCardType(next.state, o.oid, 'artifact');
              case 'creatureOrLand':
                return isCreatureObject(next.state, o.oid) || hasCardType(next.state, o.oid, 'land');
              case 'creatureOrVehicle':
                return isCreatureObject(next.state, o.oid) || hasSubtype(next.state, o.oid, 'Vehicle');
              case 'artifactOrCreature':
                return hasCardType(next.state, o.oid, 'artifact') || isCreatureObject(next.state, o.oid);
              case 'otherNonlandPermanent':
                return o.oid !== sourceOid && !hasCardType(next.state, o.oid, 'land');
            }
          });
          if (candidate !== undefined) {
            if (isCreatureObject(next.state, candidate.oid)) {
              sacrificedPower = Math.max(0, powerOf(next.state, candidate.oid));
            }
            next = sacrificePermanent(next, candidate.oid, controller);
            paid = true;
            paidCount = 1;
          }
          break;
        }
        case 'exileFromGraveyard': {
          const gy = playerOf(next.state, controller).graveyard;
          const eligible = gy.filter((oid) => {
            const obj = tryObject(next.state, oid);
            if (!obj) return false;
            return cost.filter === 'card' || obj.card.kind === 'creature';
          });
          if (cost.count === 'oneOrMore') {
            if (eligible.length > 0) {
              for (const oid of eligible) {
                next = moveObject(next, oid, 'exile');
              }
              paid = true;
              paidCount = eligible.length;
            }
          } else if (eligible.length >= cost.count) {
            for (const oid of eligible.slice(0, cost.count)) {
              next = moveObject(next, oid, 'exile');
            }
            paid = true;
            paidCount = cost.count;
          }
          break;
        }
        case 'exileTargetFromGraveyard': {
          const tOid = tOids[0];
          const obj = tOid !== undefined ? tryObject(next.state, tOid) : undefined;
          if (obj && obj.zone === 'graveyard' && (cost.filter === 'card' || obj.card.kind === 'creature')) {
            next = moveObject(next, obj.oid, 'exile');
            paid = true;
            paidCount = 1;
          }
          break;
        }
        case 'returnControlledPermanent': {
          const tOid = tOids[0];
          const obj = tOid !== undefined ? tryObject(next.state, tOid) : undefined;
          if (
            obj &&
            obj.zone === 'battlefield' &&
            controllerOf(next.state, obj.oid) === controller &&
            obj.oid !== sourceOid
          ) {
            paidMv = cardMv(obj.card);
            next = moveObject(next, obj.oid, 'hand');
            paid = true;
            paidCount = 1;
          }
          break;
        }
        case 'putTargetFromGraveyardOnTop': {
          const tOid = tOids[0];
          const obj = tOid !== undefined ? tryObject(next.state, tOid) : undefined;
          if (obj && obj.zone === 'graveyard' && obj.card.kind === cost.filter) {
            paidMv = cardMv(obj.card);
            next = putOnLibrary(next, obj.oid, 'top');
            paid = true;
            paidCount = 1;
          }
          break;
        }
        case 'discard': {
          const hand = playerOf(next.state, controller).hand;
          const eligible = hand.filter((oid) => {
            const obj = tryObject(next.state, oid);
            if (!obj) return false;
            return cost.filter === 'card' || obj.card.kind === 'land';
          });
          if (cost.count === 'anyNumber') {
            if (eligible.length > 0) {
              next = discardFromHand(next, controller, eligible, null);
              paid = true;
              paidCount = eligible.length;
            }
          } else if (eligible.length >= cost.count) {
            next = discardFromHand(next, controller, eligible.slice(0, cost.count), null);
            paid = true;
            paidCount = cost.count;
          }
          break;
        }
        case 'tapSelf': {
          const self = tryObject(next.state, sourceOid);
          if (self && self.zone === 'battlefield' && !self.tapped) {
            next = tapObject(next, sourceOid);
            paid = true;
            paidCount = 1;
          }
          break;
        }
        case 'selfDealDamage': {
          if (cost.to === 'you') {
            if (playerOf(next.state, controller).life > cost.amount) {
              next = applyDamage(next, [
                noncombatDamage(sourceOid, controller, { kind: 'player', player: controller }, cost.amount),
              ]);
              paid = true;
              paidCount = 1;
            }
          } else {
            const other = creaturesControlledBy(next.state, controller).find((c) => c.oid !== sourceOid);
            if (other !== undefined) {
              next = applyDamage(next, [
                noncombatDamage(sourceOid, controller, { kind: 'permanent', oid: other.oid }, cost.amount),
              ]);
              paid = true;
              paidCount = 1;
            }
          }
          break;
        }
        case 'removeCountersFromControlled': {
          let totalRemoved = 0;
          for (const c of creaturesControlledBy(next.state, controller)) {
            const have = c.counters[cost.counter] ?? 0;
            if (have > 0) {
              const res = removeCounters(next, c.oid, cost.counter, have);
              next = res.trace;
              totalRemoved += res.removed;
            }
          }
          if (totalRemoved > 0) {
            paid = true;
            paidCount = totalRemoved;
          }
          break;
        }
        case 'revealSubtypeFromHandOrControl': {
          const hasInHand = playerOf(next.state, controller).hand.some((oid) => {
            const obj = tryObject(next.state, oid);
            return obj !== undefined && 'subtypes' in obj.card && obj.card.subtypes.includes(cost.subtype);
          });
          const controlsOther = battlefieldObjects(next.state).some(
            (o) =>
              o.oid !== sourceOid &&
              controllerOf(next.state, o.oid) === controller &&
              hasSubtype(next.state, o.oid, cost.subtype),
          );
          if (hasInHand || controlsOther) {
            paid = true;
            paidCount = 1;
          }
          break;
        }
      }

      const shouldRunOutcome = effect.polarity === 'ifYouDont' ? !paid : paid;
      if (!shouldRunOutcome) return next;

      const o = effect.outcome;
      switch (o.kind) {
        case 'eachOpponentDiscards': {
          const oppHand = playerOf(next.state, opp).hand.slice(0, o.count);
          if (oppHand.length > 0) {
            next = discardFromHand(next, opp, oppHand, null);
          }
          break;
        }
        case 'returnTargetFromGraveyardToHand': {
          const tOid = tOids[0];
          const obj = tOid !== undefined ? tryObject(next.state, tOid) : undefined;
          if (obj && obj.zone === 'graveyard') {
            next = moveObject(next, obj.oid, 'hand');
          } else {
            const fallback = playerOf(next.state, controller).graveyard.find((oid) => {
              const c = tryObject(next.state, oid)?.card;
              if (!c) return false;
              if (o.filter === 'instantOrSorcery') return c.kind === 'instant' || c.kind === 'sorcery';
              if (o.filter === 'creature') return c.kind === 'creature';
              return c.kind !== 'instant' && c.kind !== 'sorcery';
            });
            if (fallback !== undefined) next = moveObject(next, fallback, 'hand');
          }
          break;
        }
        case 'returnTargetFromGraveyardToBattlefield': {
          const tOid = tOids[0];
          const obj = tOid !== undefined ? tryObject(next.state, tOid) : undefined;
          if (obj && obj.zone === 'graveyard' && obj.card.kind === 'creature') {
            next = moveObject(next, obj.oid, 'battlefield', { controller });
          } else {
            const fallback = playerOf(next.state, controller).graveyard.find(
              (oid) => tryObject(next.state, oid)?.card.kind === 'creature',
            );
            if (fallback !== undefined) next = moveObject(next, fallback, 'battlefield', { controller });
          }
          break;
        }
        case 'pumpTarget': {
          const affected = o.upToCount ? tOids.slice(0, paidCount) : tOids.slice(0, 1);
          const onBoard = affected.filter((oid) => tryObject(next.state, oid)?.zone === 'battlefield');
          if (onBoard.length > 0) {
            next = addPumpEot(next, sourceOid, onBoard, o.power, o.toughness);
          } else if (o.upToCount && paidCount > 0) {
            const oppCreatures = creaturesControlledBy(next.state, opp)
              .slice(0, paidCount)
              .map((c) => c.oid);
            next = addPumpEot(next, sourceOid, oppCreatures, o.power, o.toughness);
          }
          break;
        }
        case 'bounceTarget': {
          const tOid = tOids[0];
          if (tOid !== undefined && tryObject(next.state, tOid)?.zone === 'battlefield') {
            next = moveObject(next, tOid, 'hand');
          }
          break;
        }
        case 'exileTarget': {
          const tOid = tOids[0];
          if (tOid !== undefined && tryObject(next.state, tOid)?.zone === 'battlefield') {
            next = moveObject(next, tOid, 'exile');
          }
          break;
        }
        case 'destroyTarget': {
          const tOid = tOids[0];
          if (tOid !== undefined && tryObject(next.state, tOid)?.zone === 'battlefield') {
            next = destroyPermanent(next, tOid, 'destroyEffect', o.cantRegenerate ? true : undefined);
          }
          break;
        }
        case 'scry':
          break;
        case 'draw':
          next = drawCards(next, controller, o.count);
          break;
        case 'gainLife': {
          const amt = o.amount === 'paidMv' ? paidMv : o.amount;
          if (amt > 0) next = gainLife(next, controller, amt, false);
          break;
        }
        case 'gainLifeAndDraw': {
          if (sacrificedPower > 0) {
            next = gainLife(next, controller, sacrificedPower, false);
            next = drawCards(next, controller, sacrificedPower);
          }
          break;
        }
        case 'putCountersSelf': {
          const amt =
            o.count === 'paidCount' ? paidCount : o.count === 'twicePaidCount' ? paidCount * 2 : o.count;
          if (amt > 0 && tryObject(next.state, sourceOid)?.zone === 'battlefield') {
            next = placeCounters(next, sourceOid, o.counter, amt);
          }
          if (o.thenDrawPaid && paidCount > 0) {
            next = drawCards(next, controller, paidCount);
          }
          break;
        }
        case 'putCountersTarget': {
          const tOid = tOids[0];
          if (tOid !== undefined && tryObject(next.state, tOid)?.zone === 'battlefield') {
            next = placeCounters(next, tOid, o.counter, o.count);
          }
          if (o.thenDraw !== undefined && o.thenDraw > 0) {
            next = drawCards(next, controller, o.thenDraw);
          }
          break;
        }
        case 'tapTargetAndStun': {
          const tOid = tOids[0];
          if (tOid !== undefined && tryObject(next.state, tOid)?.zone === 'battlefield') {
            next = tapObject(next, tOid);
            next = placeCounters(next, tOid, 'stun', o.count);
          }
          break;
        }
        case 'tapAllOpponentCreaturesAndStun': {
          for (const c of creaturesControlledBy(next.state, opp)) {
            next = tapObject(next, c.oid);
            next = placeCounters(next, c.oid, 'stun', o.count);
          }
          break;
        }
        case 'dealDamageTarget': {
          const t = targets[0];
          if (t?.kind === 'player') {
            next = applyDamage(next, [
              noncombatDamage(sourceOid, controller, { kind: 'player', player: t.player }, o.amount),
            ]);
          } else if (t && tryObject(next.state, t.oid)?.zone === 'battlefield') {
            next = applyDamage(next, [
              noncombatDamage(sourceOid, controller, { kind: 'permanent', oid: t.oid }, o.amount),
            ]);
          }
          break;
        }
        case 'proliferate':
          next = proliferateOnce(next, controller);
          break;
        case 'allOtherCreaturesPumpMinusPaid': {
          if (paidCount > 0) {
            const others = battlefieldObjects(next.state)
              .filter((c) => c.oid !== sourceOid && isCreatureObject(next.state, c.oid))
              .map((c) => c.oid);
            next = addPumpEot(next, sourceOid, others, -paidCount, -paidCount);
          }
          break;
        }
        case 'blight':
          next = blightControlled(next, controller, o.count);
          break;
        case 'searchLibraryToHand': {
          const lib = playerOf(next.state, controller).library;
          const found = lib.find((oid) => tryObject(next.state, oid)?.card.kind === o.cardType);
          if (found !== undefined) {
            next = moveObject(next, found, 'hand');
          }
          next = shuffleLibrary(next, controller);
          break;
        }
      }
      return next;
    },
  } satisfies EffectExecution<'entryOptionalCostAction'>,

  entryCastFromGraveyardFree: {
    recheck: 'untargeted',
    apply: (effect: EffectOf<'entryCastFromGraveyardFree'>, ctx) => {
      const { controller } = ctx;
      const tOids = targetObjectIds(ctx);
      let next = ctx.trace;
      const maxMv =
        effect.maxManaValue === 'none'
          ? Number.POSITIVE_INFINITY
          : effect.maxManaValue === 'controlledSubtypeCount'
            ? battlefieldObjects(next.state).filter(
                (o) =>
                  controllerOf(next.state, o.oid) === controller &&
                  hasSubtype(next.state, o.oid, effect.subtype ?? 'Spirit'),
              ).length
            : effect.maxManaValue;

      const tOid = tOids[0];
      let chosen = tOid !== undefined ? tryObject(next.state, tOid) : undefined;
      if (!chosen || chosen.zone !== 'graveyard') {
        const pools =
          effect.whoseGraveyard === 'your'
            ? playerOf(next.state, controller).graveyard
            : [
                ...playerOf(next.state, controller).graveyard,
                ...playerOf(next.state, opponentOf(controller)).graveyard,
              ];
        const foundOid = pools.find((oid) => {
          const obj = tryObject(next.state, oid);
          if (!obj) return false;
          return effect.cardTypes.some((t) => cardMatchesType(obj.card, t)) && cardMv(obj.card) <= maxMv;
        });
        chosen = foundOid !== undefined ? tryObject(next.state, foundOid) : undefined;
      }
      if (!chosen || chosen.zone !== 'graveyard') return next;
      if (!effect.cardTypes.some((t) => cardMatchesType(chosen.card, t))) return next;
      if (cardMv(chosen.card) > maxMv) return next;

      next = moveObject(next, chosen.oid, 'exile');
      if (tryObject(next.state, chosen.oid)?.zone === 'exile') {
        next = grantExileCastsThisTurn(next, controller, [chosen.oid]);
      }
      return next;
    },
  } satisfies EffectExecution<'entryCastFromGraveyardFree'>,

  entryRevealTopPickToHand: {
    recheck: 'untargeted',
    apply: (effect: EffectOf<'entryRevealTopPickToHand'>, ctx) => {
      const { controller } = ctx;
      let next = ctx.trace;
      const lib = playerOf(next.state, controller).library;
      const topOids = lib.slice(0, effect.count);
      if (topOids.length === 0) return next;

      const picked: ObjectId[] = [];
      const seenBuckets = new Set<string>();

      for (const oid of topOids) {
        const obj = tryObject(next.state, oid);
        if (!obj) continue;
        const card = obj.card;
        switch (effect.pickMode) {
          case 'onePerColorPair': {
            const cols = isCastable(card) ? [...colorsFromCost(card.manaCost)].sort() : [];
            if (cols.length === 2) {
              const key = `${cols[0]!}:${cols[1]!}`;
              if (!seenBuckets.has(key)) {
                seenBuckets.add(key);
                picked.push(oid);
              }
            }
            break;
          }
          case 'onePerCardType': {
            if (!seenBuckets.has(card.kind)) {
              seenBuckets.add(card.kind);
              picked.push(oid);
            }
            break;
          }
          case 'anyNumberMatching': {
            const types = effect.cardTypes ?? ['creature'];
            if (types.some((t) => card.kind === t)) {
              picked.push(oid);
            }
            break;
          }
          case 'oneOfEachSubtype': {
            const subs = effect.subtypes ?? [];
            const cardSubs = 'subtypes' in card ? card.subtypes : [];
            const matchSub = subs.find((s) => cardSubs.includes(s) && !seenBuckets.has(s));
            if (matchSub !== undefined) {
              seenBuckets.add(matchSub);
              picked.push(oid);
            }
            break;
          }
          case 'upToOneMatching': {
            if (picked.length === 0) {
              const subs = effect.subtypes ?? [];
              const cardSubs = 'subtypes' in card ? card.subtypes : [];
              if (subs.some((s) => cardSubs.includes(s))) {
                picked.push(oid);
              }
            }
            break;
          }
        }
      }

      const pickedSet = new Set(picked);
      for (const oid of picked) {
        next = moveObject(next, oid, 'hand');
      }
      for (const oid of topOids) {
        if (!pickedSet.has(oid) && tryObject(next.state, oid)?.zone === 'library') {
          next = putOnLibrary(next, oid, 'bottom');
        }
      }
      return next;
    },
  } satisfies EffectExecution<'entryRevealTopPickToHand'>,

  entryHandDisruptionAction: {
    recheck: 'untargeted',
    apply: (effect: EffectOf<'entryHandDisruptionAction'>, ctx) => {
      const { controller } = ctx;
      const targets = ctxTargets(ctx);
      const opp = opponentOf(controller);
      let next = ctx.trace;
      switch (effect.mode) {
        case 'tuckNonlandAndDraw': {
          const targetPlayer = targets[0]?.kind === 'player' ? targets[0].player : opp;
          const hand = playerOf(next.state, targetPlayer).hand;
          const nonland = hand.find((oid) => tryObject(next.state, oid)?.card.kind !== 'land');
          if (nonland !== undefined) {
            next = putOnLibrary(next, nonland, 'bottom');
            next = drawCards(next, targetPlayer, 1);
          }
          break;
        }
        case 'eachOpponentExileCreatureUntilSelfLeaves': {
          const hand = playerOf(next.state, opp).hand;
          const creature = hand.find((oid) => tryObject(next.state, oid)?.card.kind === 'creature');
          if (creature !== undefined) {
            next = moveObject(next, creature, 'exile');
          }
          break;
        }
        case 'exileNonlandTaxedPlay': {
          const targetPlayer = targets[0]?.kind === 'player' ? targets[0].player : opp;
          const hand = playerOf(next.state, targetPlayer).hand;
          const nonland = hand.find((oid) => tryObject(next.state, oid)?.card.kind !== 'land');
          if (nonland !== undefined) {
            next = moveObject(next, nonland, 'exile');
            if (tryObject(next.state, nonland)?.zone === 'exile') {
              next = grantExileCastsIndefinitely(next, targetPlayer, [nonland]);
            }
          }
          break;
        }
      }
      return next;
    },
  } satisfies EffectExecution<'entryHandDisruptionAction'>,

  entryExileTopFreeCast: {
    recheck: 'untargeted',
    apply: (effect: EffectOf<'entryExileTopFreeCast'>, ctx) => {
      const { controller } = ctx;
      const tOids = targetObjectIds(ctx);
      let next = ctx.trace;
      switch (effect.mode) {
        case 'eachPlayerExileUntilNonlandCastFree': {
          const players: readonly PlayerId[] = [controller, opponentOf(controller)];
          const castableOids: ObjectId[] = [];
          for (const p of players) {
            const lib = [...playerOf(next.state, p).library];
            for (const oid of lib) {
              const obj = tryObject(next.state, oid);
              if (!obj) continue;
              next = moveObject(next, oid, 'exile');
              if (obj.card.kind !== 'land') {
                castableOids.push(oid);
                break;
              }
            }
          }
          const stillExiled = castableOids.filter((oid) => tryObject(next.state, oid)?.zone === 'exile');
          if (stillExiled.length > 0) {
            next = grantExileCastsThisTurn(next, controller, stillExiled);
          }
          break;
        }
        case 'exileTopPlayWhileControl': {
          const lib = playerOf(next.state, controller).library;
          const top = lib[0];
          if (top !== undefined) {
            next = moveObject(next, top, 'exile');
            if (tryObject(next.state, top)?.zone === 'exile') {
              next = grantExileCastsIndefinitely(next, controller, [top]);
            }
          }
          break;
        }
        case 'exileTargetGraveyardPlayWhileControl': {
          const tOid = tOids[0];
          const obj = tOid !== undefined ? tryObject(next.state, tOid) : undefined;
          if (obj && obj.zone === 'graveyard') {
            next = moveObject(next, obj.oid, 'exile');
            if (tryObject(next.state, obj.oid)?.zone === 'exile') {
              next = grantExileCastsIndefinitely(next, controller, [obj.oid]);
            }
          }
          break;
        }
      }
      return next;
    },
  } satisfies EffectExecution<'entryExileTopFreeCast'>,

  entryControlDurationAction: {
    recheck: 'printedMode',
    apply: (effect: EffectOf<'entryControlDurationAction'>, ctx) => {
      const { controller, sourceOid } = ctx;
      let next = ctx.trace;
      const tOid = targetObjectIds(ctx)[0];
      if (tOid === undefined || tryObject(next.state, tOid)?.zone !== 'battlefield') return next;
      switch (effect.mode) {
        case 'tapCantUntapWhileControl': {
          next = tapObject(next, tOid);
          const srcInc = tryObject(next.state, sourceOid)?.incarnation ?? 0;
          next = holdTappedWhileSourceControlled(next, tOid, sourceOid, srcInc, controller);
          break;
        }
        case 'grantIndestructibleWhileControl': {
          next = grantKeywords(next, sourceOid, [tOid], ['indestructible'], 'whileOnBattlefield');
          break;
        }
        case 'gainControlAndOptionalAttachEquipment': {
          const id = continuousEffectId(next.state.nextId);
          const ctrl: ControlEffect = {
            id,
            kind: 'control',
            layer: '2',
            affects: onlyObject(tOid),
            controller,
            duration: 'whileOnBattlefield',
            timestamp: next.state.nextId,
            sourceOid,
            enabledWhile: null,
          };
          next = withState(next, {
            ...next.state,
            nextId: next.state.nextId + 1,
            continuous: [...next.state.continuous, ctrl],
          });
          const eq = battlefieldObjects(next.state).find(
            (o) =>
              controllerOf(next.state, o.oid) === controller &&
              hasSubtype(next.state, o.oid, 'Equipment') &&
              o.attachedTo !== sourceOid,
          );
          if (eq !== undefined && tryObject(next.state, sourceOid)?.zone === 'battlefield') {
            next = withState(next, putObject(next.state, { ...eq, attachedTo: sourceOid }));
          }
          break;
        }
      }
      return next;
    },
  } satisfies EffectExecution<'entryControlDurationAction'>,

  entryBoardSweepOrMultiTargetAction: {
    recheck: 'untargeted',
    apply: (effect: EffectOf<'entryBoardSweepOrMultiTargetAction'>, ctx) => {
      const { controller, sourceOid } = ctx;
      const opp = opponentOf(controller);
      let next = ctx.trace;
      const tOids = targetObjectIds(ctx);

      switch (effect.mode) {
        case 'destroyAllOpponentMatchingGainLife': {
          const matches = battlefieldObjects(next.state).filter((o) => {
            if (controllerOf(next.state, o.oid) === controller) return false;
            if (effect.filterKind === 'artifactsAndEnchantments') {
              return (
                hasCardType(next.state, o.oid, 'artifact') || hasCardType(next.state, o.oid, 'enchantment')
              );
            }
            return isCreatureObject(next.state, o.oid) && o.tapped;
          });
          let destroyed = 0;
          for (const m of matches) {
            const before = tryObject(next.state, m.oid)?.zone;
            next = destroyPermanent(next, m.oid, 'destroyEffect');
            if (before === 'battlefield' && tryObject(next.state, m.oid)?.zone !== 'battlefield') {
              destroyed += 1;
            }
          }
          if (destroyed > 0) next = gainLife(next, controller, destroyed, false);
          break;
        }
        case 'forEachOpponentUpToOneTarget': {
          const tOid = tOids[0];
          const chosenOid =
            tOid !== undefined && tryObject(next.state, tOid)?.zone === 'battlefield'
              ? tOid
              : creaturesControlledBy(next.state, opp)[0]?.oid;
          if (chosenOid === undefined) break;
          switch (effect.subAction) {
            case undefined:
              break;
            case 'minusCountersGreatestGyMv': {
              const gy = playerOf(next.state, controller).graveyard;
              const maxMv = gy.reduce((acc, oid) => {
                const obj = tryObject(next.state, oid);
                return obj ? Math.max(acc, cardMv(obj.card)) : acc;
              }, 0);
              if (maxMv > 0) next = placeCounters(next, chosenOid, 'minusOneMinusOne', maxMv);
              break;
            }
            case 'tapAndStun': {
              next = tapObject(next, chosenOid);
              next = placeCounters(next, chosenOid, 'stun', 1);
              break;
            }
            case 'damage': {
              next = applyDamage(next, [
                noncombatDamage(
                  sourceOid,
                  controller,
                  { kind: 'permanent', oid: chosenOid },
                  effect.amount ?? 3,
                ),
              ]);
              break;
            }
            case 'threatenSubtypeHaste': {
              const obj = tryObject(next.state, chosenOid);
              if (!obj || cardMv(obj.card) > (effect.maxManaValue ?? 3)) break;
              const ctrlId = continuousEffectId(next.state.nextId);
              const ctrl: ControlEffect = {
                id: ctrlId,
                kind: 'control',
                layer: '2',
                affects: onlyObject(chosenOid),
                controller,
                duration: 'endOfTurn',
                timestamp: next.state.nextId,
                sourceOid,
                enabledWhile: null,
              };
              const typeId = continuousEffectId(next.state.nextId + 1);
              const typeMod: TypeChangeEffect = {
                id: typeId,
                kind: 'typeChange',
                layer: '4',
                affects: onlyObject(chosenOid),
                addTypes: [],
                removeTypes: [],
                addSubtypes: [effect.subtypes?.[0] ?? 'Warrior'],
                removeAllSubtypes: false,
                duration: 'endOfTurn',
                timestamp: next.state.nextId + 1,
                sourceOid,
                enabledWhile: null,
              };
              next = withState(next, {
                ...next.state,
                nextId: next.state.nextId + 2,
                continuous: [...next.state.continuous, ctrl, typeMod],
              });
              next = untapObject(next, chosenOid);
              next = grantKeywords(next, sourceOid, [chosenOid], ['haste'], 'endOfTurn');
              break;
            }
          }
          break;
        }
        case 'doubleOtherControlledPowerAndKeyword': {
          const others = creaturesControlledBy(next.state, controller).filter((c) => c.oid !== sourceOid);
          for (const c of others) {
            const p = powerOf(next.state, c.oid);
            if (p > 0) {
              next = addPumpEot(next, sourceOid, [c.oid], p, 0);
            }
          }
          if (effect.keyword !== undefined && others.length > 0) {
            next = grantKeywords(
              next,
              sourceOid,
              others.map((c) => c.oid),
              [effect.keyword],
              'endOfTurn',
            );
          }
          break;
        }
        case 'returnOtherNonlandEnteredThisTurn': {
          const turnNum = next.state.turn.number;
          const toBounce = battlefieldObjects(next.state).filter(
            (o) =>
              o.oid !== sourceOid && !hasCardType(next.state, o.oid, 'land') && o.enteredTurn === turnNum,
          );
          for (const o of toBounce) {
            next = moveObject(next, o.oid, 'hand');
          }
          break;
        }
        case 'eachPlayerSacrificeHalfNonSubtype': {
          const excluded = effect.subtypes?.[0] ?? 'God';
          for (const p of [controller, opp] as const) {
            const eligible = creaturesControlledBy(next.state, p).filter(
              (c) => !hasSubtype(next.state, c.oid, excluded),
            );
            const sacCount = Math.floor(eligible.length / 2);
            for (const c of eligible.slice(0, sacCount)) {
              next = sacrificePermanent(next, c.oid, p);
            }
          }
          break;
        }
        case 'flipCoinDestroyNonSubtypes': {
          const safeSubs = effect.subtypes ?? ['Demon', 'Devil', 'Imp'];
          const eligible = battlefieldObjects(next.state).filter(
            (o) =>
              isCreatureObject(next.state, o.oid) && !safeSubs.some((s) => hasSubtype(next.state, o.oid, s)),
          );
          let seed = (next.state.turn.number * 2654435761 + next.state.nextId * 2246822519) >>> 0;
          for (const c of eligible) {
            seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
            const tails = (seed & 1) === 1;
            if (tails) {
              next = destroyPermanent(next, c.oid, 'destroyEffect');
            }
          }
          break;
        }
        case 'gainControlAndUntapAllSubtype': {
          const sub = effect.subtypes?.[0] ?? 'Dragon';
          const matches = battlefieldObjects(next.state).filter((o) => hasSubtype(next.state, o.oid, sub));
          for (const m of matches) {
            if (controllerOf(next.state, m.oid) !== controller) {
              const id = continuousEffectId(next.state.nextId);
              const ctrl: ControlEffect = {
                id,
                kind: 'control',
                layer: '2',
                affects: onlyObject(m.oid),
                controller,
                duration: 'permanent',
                timestamp: next.state.nextId,
                sourceOid,
                enabledWhile: null,
              };
              next = withState(next, {
                ...next.state,
                nextId: next.state.nextId + 1,
                continuous: [...next.state.continuous, ctrl],
              });
            }
            next = untapObject(next, m.oid);
          }
          break;
        }
        case 'subtypeCreaturesGainKeywordUntilEot': {
          const subs = effect.subtypes ?? [];
          const kw = effect.keyword ?? 'indestructible';
          const oids = creaturesControlledBy(next.state, controller)
            .filter((c) => subs.some((s) => hasSubtype(next.state, c.oid, s)))
            .map((c) => c.oid);
          next = grantKeywords(next, sourceOid, oids, [kw], 'endOfTurn');
          break;
        }
        case 'targetPermanentKeywordAndTypeCounter': {
          const tOid = tOids[0];
          if (tOid === undefined || tryObject(next.state, tOid)?.zone !== 'battlefield') break;
          if (effect.keyword !== undefined) {
            next = grantKeywords(next, sourceOid, [tOid], [effect.keyword], 'endOfTurn');
          }
          if (isCreatureObject(next.state, tOid)) {
            next = placeCounters(next, tOid, 'plusOnePlusOne', 1);
          }
          if (hasCardType(next.state, tOid, 'planeswalker')) {
            next = placeCounters(next, tOid, 'loyalty', 1);
          }
          break;
        }
        case 'tuckTargetSecondOrBottom': {
          const tOid = tOids[0];
          if (tOid !== undefined && tryObject(next.state, tOid)?.zone === 'battlefield') {
            next = putOnLibrary(next, tOid, 'bottom');
          }
          break;
        }
        case 'exileAnyNumberControlledReturnEndStepLandsTapped': {
          const src = tryObject(next.state, sourceOid);
          for (const oid of tOids) {
            if (oid === sourceOid) continue;
            const obj = tryObject(next.state, oid);
            if (!obj || obj.zone !== 'battlefield' || controllerOf(next.state, oid) !== controller) continue;
            next = moveObject(next, oid, 'exile');
            const exiledObj = tryObject(next.state, oid);
            if (src && exiledObj && exiledObj.zone === 'exile') {
              const id = next.state.nextId;
              next = withState(next, {
                ...next.state,
                nextId: id + 1,
                delayedZoneChanges: [
                  ...(next.state.delayedZoneChanges ?? []),
                  {
                    id,
                    sourceOid,
                    sourceCard: src.card,
                    sourceAbilityIndex: 0,
                    controller,
                    targetOid: oid,
                    targetIncarnation: exiledObj.incarnation ?? 0,
                    from: 'exile',
                    destination: 'battlefield',
                    tapped: obj.card.kind === 'land',
                    under: 'owner',
                    dueTurn: next.state.turn.number,
                  },
                ],
              });
            }
          }
          break;
        }
        case 'targetLosesAbilitiesAndKeywordCounters': {
          const tOid = tOids[0];
          if (tOid === undefined || tryObject(next.state, tOid)?.zone !== 'battlefield') break;
          const id = continuousEffectId(next.state.nextId);
          const removeMod: AbilityChangeEffect = {
            id,
            kind: 'abilityChange',
            layer: '6',
            affects: onlyObject(tOid),
            addKeywords: [],
            removeKeywords: [],
            addKeywordAbilities: [],
            removeKeywordAbilities: [],
            addAbilities: [],
            prohibitActivation: false,
            removeAll: true,
            duration: 'permanent',
            timestamp: next.state.nextId,
            sourceOid,
            enabledWhile: null,
          };
          next = withState(next, {
            ...next.state,
            nextId: next.state.nextId + 1,
            continuous: [...next.state.continuous, removeMod],
          });
          if ((effect.keywords?.length ?? 0) > 0) {
            next = grantKeywords(next, sourceOid, [tOid], effect.keywords!, 'permanent');
          }
          break;
        }
        case 'suspectTarget': {
          const tOid = tOids[0];
          const obj = tOid !== undefined ? tryObject(next.state, tOid) : undefined;
          if (obj && obj.zone === 'battlefield') {
            next = withState(next, putObject(next.state, { ...obj, suspected: true }));
          }
          break;
        }
        case 'airbendTarget': {
          const tOid = tOids[0];
          const obj = tOid !== undefined ? tryObject(next.state, tOid) : undefined;
          if (obj && (obj.zone === 'battlefield' || obj.zone === 'stack')) {
            const owner = obj.owner;
            next = moveObject(next, obj.oid, 'exile');
            if (tryObject(next.state, obj.oid)?.zone === 'exile') {
              next = grantExileCastsIndefinitely(next, owner, [obj.oid]);
            }
          }
          break;
        }
        case 'bounceTargetSpellOrPermanent': {
          const tOid = tOids[0];
          const obj = tOid !== undefined ? tryObject(next.state, tOid) : undefined;
          if (obj && (obj.zone === 'battlefield' || obj.zone === 'stack')) {
            next = moveObject(next, obj.oid, 'hand');
          }
          break;
        }
      }
      return next;
    },
  } satisfies EffectExecution<'entryBoardSweepOrMultiTargetAction'>,

  entryZoneOrLibraryAction: {
    recheck: 'untargeted',
    apply: (effect: EffectOf<'entryZoneOrLibraryAction'>, ctx) => {
      const { controller, sourceOid } = ctx;
      const targets = ctxTargets(ctx);
      const tOids = targetObjectIds(ctx);
      const opp = opponentOf(controller);
      let next = ctx.trace;

      switch (effect.mode) {
        case 'returnGyCreatureAndCountersPerCreature': {
          const maxMv = effect.maxManaValue ?? 3;
          const tOid = tOids[0];
          const obj = tOid !== undefined ? tryObject(next.state, tOid) : undefined;
          if (obj && obj.zone === 'graveyard' && obj.card.kind === 'creature' && cardMv(obj.card) <= maxMv) {
            next = moveObject(next, obj.oid, 'battlefield', { controller });
          }
          const creatureCount = creaturesControlledBy(next.state, controller).length;
          if (creatureCount > 0 && tryObject(next.state, sourceOid)?.zone === 'battlefield') {
            next = placeCounters(next, sourceOid, 'plusOnePlusOne', creatureCount);
          }
          break;
        }
        case 'returnGyPermanentDiedThisTurnAndRingTempts': {
          const tOid = tOids[0];
          const obj = tOid !== undefined ? tryObject(next.state, tOid) : undefined;
          if (obj && obj.zone === 'graveyard') {
            next = moveObject(next, obj.oid, 'hand');
          }
          const candidates = creaturesControlledBy(next.state, controller).map((c) => ({
            oid: c.oid,
            power: powerOf(next.state, c.oid),
          }));
          next = temptWithRing(next, controller, candidates);
          break;
        }
        case 'counterTargetThenCounterEachWithCounter': {
          const tOid = tOids[0];
          if (tOid !== undefined && tryObject(next.state, tOid)?.zone === 'battlefield') {
            next = placeCounters(next, tOid, 'plusOnePlusOne', 1);
          }
          for (const c of creaturesControlledBy(next.state, controller)) {
            const hasAny = Object.values(c.counters).some((v) => (v ?? 0) > 0);
            if (hasAny) {
              next = placeCounters(next, c.oid, 'plusOnePlusOne', 1);
            }
          }
          break;
        }
        case 'bounceControlledIfArtifactCounterSelf': {
          const tOid = tOids[0];
          const obj = tOid !== undefined ? tryObject(next.state, tOid) : undefined;
          if (
            obj &&
            obj.zone === 'battlefield' &&
            controllerOf(next.state, obj.oid) === controller &&
            obj.oid !== sourceOid
          ) {
            const wasArtifact = hasCardType(next.state, obj.oid, 'artifact');
            next = moveObject(next, obj.oid, 'hand');
            if (wasArtifact && tryObject(next.state, sourceOid)?.zone === 'battlefield') {
              next = placeCounters(next, sourceOid, 'plusOnePlusOne', 1);
            }
          }
          break;
        }
        case 'millThenDoubleGyCreatureCountersSelf': {
          next = millCards(next, controller, effect.amount ?? 3);
          const gyCreatures = playerOf(next.state, controller).graveyard.filter(
            (oid) => tryObject(next.state, oid)?.card.kind === 'creature',
          ).length;
          if (gyCreatures > 0 && tryObject(next.state, sourceOid)?.zone === 'battlefield') {
            next = placeCounters(next, sourceOid, 'plusOnePlusOne', gyCreatures * 2);
          }
          break;
        }
        case 'returnGyCreatureHandOrBattlefieldIfGainedLife': {
          const tOid = tOids[0];
          const obj = tOid !== undefined ? tryObject(next.state, tOid) : undefined;
          if (
            obj &&
            obj.zone === 'graveyard' &&
            obj.card.kind === 'creature' &&
            cardMv(obj.card) <= (effect.maxManaValue ?? 3)
          ) {
            const gainedLife = (next.state.turn.lifeGainedThisTurn?.[controller] ?? 0) > 0;
            next = moveObject(
              next,
              obj.oid,
              gainedLife ? 'battlefield' : 'hand',
              gainedLife ? { controller } : undefined,
            );
          }
          break;
        }
        case 'searchBasicLandTopOrBattlefieldIfSubtype': {
          const lib = playerOf(next.state, controller).library;
          const basic = lib.find((oid) => {
            const c = tryObject(next.state, oid)?.card;
            return c !== undefined && c.kind === 'land' && c.supertypes.includes('basic');
          });
          if (basic !== undefined) {
            const hasSub = battlefieldObjects(next.state).some(
              (o) =>
                controllerOf(next.state, o.oid) === controller &&
                hasSubtype(next.state, o.oid, effect.subtype ?? 'Dragon'),
            );
            if (hasSub) {
              next = moveObject(next, basic, 'battlefield', { controller, tapped: true });
              next = shuffleLibrary(next, controller);
            } else {
              next = shuffleLibrary(next, controller);
              next = putOnLibrary(next, basic, 'top');
            }
          }
          break;
        }
        case 'searchArtifactHandIfSubtypeElseTop': {
          const lib = playerOf(next.state, controller).library;
          const art = lib.find((oid) => tryObject(next.state, oid)?.card.kind === 'artifact');
          if (art !== undefined) {
            const hasSub = battlefieldObjects(next.state).some(
              (o) =>
                controllerOf(next.state, o.oid) === controller &&
                hasSubtype(next.state, o.oid, effect.subtype ?? 'Assassin'),
            );
            next = shuffleLibrary(next, controller);
            next = hasSub ? moveObject(next, art, 'hand') : putOnLibrary(next, art, 'top');
          }
          break;
        }
        case 'optionalDiscardHandDrawDevotion': {
          const dev = devotionForColor(next.state, controller, effect.color ?? 'R');
          const hand = [...playerOf(next.state, controller).hand];
          if (dev > hand.length) {
            if (hand.length > 0) next = discardFromHand(next, controller, hand, null);
            next = drawCards(next, controller, dev);
          }
          break;
        }
        case 'optionalDiscardHandDrawDamageToTargetOpponent': {
          const targetPlayer = targets[0]?.kind === 'player' ? targets[0].player : opp;
          const dmg = next.state.turn.damageDealtToPlayersThisTurn?.[targetPlayer] ?? 0;
          const hand = [...playerOf(next.state, controller).hand];
          if (dmg > hand.length) {
            if (hand.length > 0) next = discardFromHand(next, controller, hand, null);
            next = drawCards(next, controller, dmg);
          }
          break;
        }
        case 'searchLibraryOrGyForNamedToHand': {
          const targetName = effect.cardName ?? '';
          const gyMatch = playerOf(next.state, controller).graveyard.find(
            (oid) => tryObject(next.state, oid)?.card.name === targetName,
          );
          if (gyMatch !== undefined) {
            next = moveObject(next, gyMatch, 'hand');
          } else {
            const libMatch = playerOf(next.state, controller).library.find(
              (oid) => tryObject(next.state, oid)?.card.name === targetName,
            );
            if (libMatch !== undefined) next = moveObject(next, libMatch, 'hand');
            next = shuffleLibrary(next, controller);
          }
          break;
        }
        case 'searchLibraryOrGyForVanillaCreatureToHand': {
          const isVanilla = (oid: ObjectId) => {
            const c = tryObject(next.state, oid)?.card;
            return (
              c !== undefined &&
              c.kind === 'creature' &&
              c.keywords.length === 0 &&
              c.abilities.length === 0 &&
              (c.keywordAbilities?.length ?? 0) === 0
            );
          };
          const gyMatch = playerOf(next.state, controller).graveyard.find(isVanilla);
          if (gyMatch !== undefined) {
            next = moveObject(next, gyMatch, 'hand');
          } else {
            const libMatch = playerOf(next.state, controller).library.find(isVanilla);
            if (libMatch !== undefined) next = moveObject(next, libMatch, 'hand');
            next = shuffleLibrary(next, controller);
          }
          break;
        }
        case 'searchLibraryAnyNumberSubtypeToGy': {
          const sub = effect.subtype ?? 'Spirit';
          const matches = playerOf(next.state, controller).library.filter((oid) => {
            const c = tryObject(next.state, oid)?.card;
            return c !== undefined && 'subtypes' in c && c.subtypes.includes(sub);
          });
          for (const oid of matches) {
            next = moveObject(next, oid, 'graveyard');
          }
          next = shuffleLibrary(next, controller);
          break;
        }
        case 'eachOpponentMayPutLegendaryCreatureFromHand': {
          const hand = playerOf(next.state, opp).hand;
          const leg = hand.find((oid) => {
            const c = tryObject(next.state, oid)?.card;
            return c !== undefined && c.kind === 'creature' && c.supertypes.includes('legendary');
          });
          if (leg !== undefined) {
            next = moveObject(next, leg, 'battlefield', { controller: opp });
          }
          break;
        }
        case 'removeUpToNCountersTarget': {
          const tOid = tOids[0];
          const obj = tOid !== undefined ? tryObject(next.state, tOid) : undefined;
          if (obj && obj.zone === 'battlefield') {
            let remaining = effect.amount ?? 3;
            for (const [kind, count] of Object.entries(obj.counters)) {
              if (remaining <= 0) break;
              const n = Math.min(remaining, count ?? 0);
              if (n > 0) {
                const res = removeCounters(next, obj.oid, kind as keyof typeof obj.counters, n);
                next = res.trace;
                remaining -= res.removed;
              }
            }
          }
          break;
        }
        case 'putAnyNumberCreaturesFromHand': {
          const hand = [...playerOf(next.state, controller).hand];
          for (const oid of hand) {
            if (tryObject(next.state, oid)?.card.kind === 'creature') {
              next = moveObject(next, oid, 'battlefield', { controller });
            }
          }
          break;
        }
        case 'putAuraOrEquipmentFromHandOrGyAttached': {
          const pools = [
            ...playerOf(next.state, controller).hand,
            ...playerOf(next.state, controller).graveyard,
          ];
          const found = pools.find((oid) => {
            const c = tryObject(next.state, oid)?.card;
            return (
              c !== undefined &&
              'subtypes' in c &&
              (c.subtypes.includes('Aura') || c.subtypes.includes('Equipment'))
            );
          });
          if (found !== undefined && tryObject(next.state, sourceOid)?.zone === 'battlefield') {
            next = moveObject(next, found, 'battlefield', { controller });
            const placed = tryObject(next.state, found);
            if (placed && placed.zone === 'battlefield') {
              next = withState(next, putObject(next.state, { ...placed, attachedTo: sourceOid }));
            }
          }
          break;
        }
        case 'putCreatureFromHandOrGyHasteBounceEndStep': {
          const maxMv = effect.maxManaValue ?? 3;
          const pools = [
            ...playerOf(next.state, controller).hand,
            ...playerOf(next.state, controller).graveyard,
          ];
          const found = pools.find((oid) => {
            const c = tryObject(next.state, oid)?.card;
            return c !== undefined && c.kind === 'creature' && cardMv(c) <= maxMv;
          });
          const src = tryObject(next.state, sourceOid);
          if (found !== undefined) {
            next = moveObject(next, found, 'battlefield', { controller });
            next = grantKeywords(next, sourceOid, [found], ['haste'], 'endOfTurn');
            const placed = tryObject(next.state, found);
            if (src && placed && placed.zone === 'battlefield') {
              const id = next.state.nextId;
              next = withState(next, {
                ...next.state,
                nextId: id + 1,
                delayedTokenDepartures: [
                  ...(next.state.delayedTokenDepartures ?? []),
                  {
                    id,
                    sourceOid,
                    sourceCard: src.card,
                    sourceAbilityIndex: 0,
                    controller,
                    tokens: [{ oid: found, incarnation: placed.incarnation ?? 0 }],
                    when: 'nextEndStep',
                    action: 'returnToHand',
                    dueTurn: next.state.turn.number,
                  },
                ],
              });
            }
          }
          break;
        }
        case 'putCommanderFromCommandZoneHasteReturnEndStep': {
          const cmd = tableObjects(next.state.objects).find(
            (o) => o.zone === 'command' && o.owner === controller,
          );
          if (cmd !== undefined) {
            next = moveObject(next, cmd.oid, 'battlefield', { controller });
            next = grantKeywords(next, sourceOid, [cmd.oid], ['haste'], 'endOfTurn');
          }
          break;
        }
        case 'drawUpToHandSize': {
          const targetSize = effect.amount ?? 4;
          const diff = targetSize - playerOf(next.state, controller).hand.length;
          if (diff > 0) next = drawCards(next, controller, diff);
          break;
        }
        case 'millAndReturnOneOfTypeToHand': {
          const count = effect.amount ?? 5;
          const lib = playerOf(next.state, controller).library;
          const milled = lib.slice(0, count);
          next = millCards(next, controller, count);
          const match = milled.find((oid) => {
            const obj = tryObject(next.state, oid);
            return (
              obj && obj.zone === 'graveyard' && cardMatchesType(obj.card, effect.cardType ?? 'enchantment')
            );
          });
          if (match !== undefined) {
            next = moveObject(next, match, 'hand');
          }
          break;
        }
        case 'drawThenDelayedUpkeepRandomDiscard': {
          next = drawCards(next, controller, effect.amount ?? 3);
          break;
        }
        case 'searchUpToNDifferentNamedSubtypeToHand': {
          const sub = effect.subtype ?? 'Dragon';
          const limit = effect.amount ?? 5;
          const selfName = tryObject(next.state, sourceOid)?.card.name ?? '';
          const seenNames = new Set<string>([selfName]);
          const found: ObjectId[] = [];
          for (const oid of playerOf(next.state, controller).library) {
            if (found.length >= limit) break;
            const c = tryObject(next.state, oid)?.card;
            if (!c || seenNames.has(c.name)) continue;
            if ('subtypes' in c && c.subtypes.includes(sub)) {
              seenNames.add(c.name);
              found.push(oid);
            }
          }
          for (const oid of found) {
            next = moveObject(next, oid, 'hand');
          }
          next = shuffleLibrary(next, controller);
          break;
        }
        case 'countersOnTargetLandBecomeCreature': {
          const tOid = tOids[0];
          const obj = tOid !== undefined ? tryObject(next.state, tOid) : undefined;
          if (obj && obj.zone === 'battlefield' && hasCardType(next.state, obj.oid, 'land')) {
            next = placeCounters(next, obj.oid, 'plusOnePlusOne', effect.amount ?? 3);
            const typeId = continuousEffectId(next.state.nextId);
            const ptId = continuousEffectId(next.state.nextId + 1);
            const typeMod: TypeChangeEffect = {
              id: typeId,
              kind: 'typeChange',
              layer: '4',
              affects: onlyObject(obj.oid),
              addTypes: ['creature'],
              removeTypes: [],
              addSubtypes: [effect.subtype ?? 'Elemental'],
              removeAllSubtypes: false,
              duration: 'permanent',
              timestamp: next.state.nextId,
              sourceOid,
              enabledWhile: null,
            };
            const ptMod: PtSetEffect = {
              id: ptId,
              kind: 'ptSet',
              layer: '7b',
              affects: onlyObject(obj.oid),
              power: 0,
              toughness: 0,
              duration: 'permanent',
              timestamp: next.state.nextId + 1,
              sourceOid,
              enabledWhile: null,
            };
            next = withState(next, {
              ...next.state,
              nextId: next.state.nextId + 2,
              continuous: [...next.state.continuous, typeMod, ptMod],
            });
            next = grantKeywords(next, sourceOid, [obj.oid], ['haste'], 'endOfTurn');
          }
          break;
        }
        case 'returnTargetGyCardToHandExcludeSubtype': {
          const tOid = tOids[0];
          const obj = tOid !== undefined ? tryObject(next.state, tOid) : undefined;
          if (obj && obj.zone === 'graveyard') {
            const sub = effect.subtype ?? 'God';
            const cardSubs = 'subtypes' in obj.card ? obj.card.subtypes : [];
            if (cardMatchesType(obj.card, effect.cardType ?? 'enchantment') && !cardSubs.includes(sub)) {
              next = moveObject(next, obj.oid, 'hand');
            }
          }
          break;
        }
        case 'targetPlayerLosesLifeEqualSelfCounters': {
          const self = tryObject(next.state, sourceOid);
          const count = self?.counters[effect.counter ?? 'plusOnePlusOne'] ?? 0;
          const targetPlayer = targets[0]?.kind === 'player' ? targets[0].player : opp;
          if (count > 0) {
            next = loseLife(next, targetPlayer, count);
          }
          break;
        }
      }
      return next;
    },
  } satisfies EffectExecution<'entryZoneOrLibraryAction'>,

  entryAdversaryMultiPayAction: {
    recheck: 'untargeted',
    apply: (effect: EffectOf<'entryAdversaryMultiPayAction'>, ctx) => {
      const { controller, sourceOid } = ctx;
      let next = ctx.trace;
      let timesPaid = 0;
      while (timesPaid < 10) {
        const plan = planPayment(next.state, controller, effect.mana);
        if (plan === null) break;
        next = executePayment(next, controller, effect.mana, plan);
        timesPaid += 1;
      }
      if (timesPaid === 0) return next;
      if (tryObject(next.state, sourceOid)?.zone === 'battlefield') {
        next = placeCounters(next, sourceOid, 'plusOnePlusOne', timesPaid);
      }
      switch (effect.mode) {
        case 'animateLands': {
          const lands = battlefieldObjects(next.state)
            .filter(
              (o) => controllerOf(next.state, o.oid) === controller && hasCardType(next.state, o.oid, 'land'),
            )
            .slice(0, timesPaid);
          for (const land of lands) {
            const typeId = continuousEffectId(next.state.nextId);
            const ptId = continuousEffectId(next.state.nextId + 1);
            const typeMod: TypeChangeEffect = {
              id: typeId,
              kind: 'typeChange',
              layer: '4',
              affects: onlyObject(land.oid),
              addTypes: ['creature'],
              removeTypes: [],
              addSubtypes: [effect.subtype ?? 'Wolf'],
              removeAllSubtypes: false,
              duration: 'permanent',
              timestamp: next.state.nextId,
              sourceOid,
              enabledWhile: null,
            };
            const ptMod: PtSetEffect = {
              id: ptId,
              kind: 'ptSet',
              layer: '7b',
              affects: onlyObject(land.oid),
              power: effect.power ?? 3,
              toughness: effect.toughness ?? 3,
              duration: 'permanent',
              timestamp: next.state.nextId + 1,
              sourceOid,
              enabledWhile: null,
            };
            next = withState(next, {
              ...next.state,
              nextId: next.state.nextId + 2,
              continuous: [...next.state.continuous, typeMod, ptMod],
            });
            next = grantKeywords(next, sourceOid, [land.oid], ['haste'], 'endOfTurn');
          }
          break;
        }
        case 'phaseOutPermanents': {
          const opp = opponentOf(controller);
          const permTargets = battlefieldObjects(next.state)
            .filter(
              (o) =>
                o.oid !== sourceOid &&
                controllerOf(next.state, o.oid) === opp &&
                (hasCardType(next.state, o.oid, 'artifact') ||
                  isCreatureObject(next.state, o.oid) ||
                  hasCardType(next.state, o.oid, 'enchantment')),
            )
            .slice(0, timesPaid);
          for (const t of permTargets) {
            next = moveObject(next, t.oid, 'exile');
          }
          break;
        }
        case 'exileCopyCastGySpells': {
          const maxMv = effect.maxManaValue ?? 3;
          const gy = playerOf(next.state, controller).graveyard;
          const eligible = gy
            .filter((oid) => {
              const c = tryObject(next.state, oid)?.card;
              return c !== undefined && (c.kind === 'instant' || c.kind === 'sorcery') && cardMv(c) <= maxMv;
            })
            .slice(0, timesPaid);
          for (const oid of eligible) {
            next = moveObject(next, oid, 'exile');
          }
          const exiled = eligible.filter((oid) => tryObject(next.state, oid)?.zone === 'exile');
          if (exiled.length > 0) {
            next = grantExileCastsThisTurn(next, controller, exiled);
          }
          break;
        }
      }
      return next;
    },
  } satisfies EffectExecution<'entryAdversaryMultiPayAction'>,
};
