/**
 * Pareto 36A CR-faithful kernel executions for generalized `trigger.event`
 * effect families:
 * - `pareto36aTriggerCombatAction`
 * - `pareto36aTriggerEventResponse`
 * - `pareto36aTriggerOptionalCostAndChoice`
 * - `pareto36aTriggerZoneAndCardFlow`
 */
import {
  COLORS,
  isGrantableKeywordAbilityKind,
  manaValue,
  printedCardTypes,
  type Color,
  type EffectOf,
  type GrantableKeyword,
} from '@mtg/dsl';
import { attachEquipmentByEffect, attachedSources, isModifiedPermanent } from '../attach';
import {
  objectFilter,
  onlyObject,
  type AbilityChangeEffect,
  type ContinuousEffect,
  type ControlEffect,
} from '../continuous';
import { placeCounters } from '../counters';
import { applyDamage, gainLife } from '../damage';
import type { DamageInstance } from '../damage-types';
import { destroyPermanent, sacrificePermanent } from '../destruction';
import { fightCreatures, type EffectExecution } from '../effects';
import { grantExileCastsThisTurn } from '../exile-casting';
import { continuousEffectId, opponentOf, type ObjectId, type PlayerId } from '../ids';
import {
  characteristicsOf,
  controllerOf,
  hasCardType,
  hasSubtype,
  isCreatureObject,
  powerOf,
  toughnessOf,
} from '../layers';
import { loseLife } from '../life';
import { addManaToPool, executePayment, planPayment } from '../mana';
import { isMonarch } from '../monarch';
import { givePlayerCounters, spendEnergy } from '../player-counters';
import { discardFromHand } from '../scry';
import type { GameObject, GameState, StackEntry } from '../state';
import { playerOf, putObject, withState, type Trace } from '../trace';

type ApplyContext = Parameters<EffectExecution<'pareto36aTriggerCombatAction'>['apply']>[1];
import { drawCards, moveObject, putOnLibrary, tapObject, tryObject, untapObject } from '../zones';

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

function battlefieldObjects(state: GameState): readonly GameObject[] {
  const out: GameObject[] = [];
  for (const oid of state.battlefield) {
    const obj = tryObject(state, oid);
    if (obj !== undefined && obj.zone === 'battlefield') out.push(obj);
  }
  return out;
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
    affects: oids.length === 1 ? onlyObject(oids[0]!) : objectFilter({ oids: [...oids] }),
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

function addTurnCombatRule(
  trace: Trace,
  rule: 'cantBeBlockedThisTurn' | 'cantBlockThisTurn',
  sourceOid: ObjectId,
  subject: ObjectId,
): Trace {
  return withState(trace, {
    ...trace.state,
    turnCombatRules: [...(trace.state.turnCombatRules ?? []), { rule, sourceOid, subject }],
  });
}

function grantPermanentControl(
  trace: Trace,
  sourceOid: ObjectId,
  targetOid: ObjectId,
  newController: PlayerId,
): Trace {
  const id = continuousEffectId(trace.state.nextId);
  const mod: ControlEffect = {
    id,
    kind: 'control',
    layer: '2',
    affects: onlyObject(targetOid),
    controller: newController,
    duration: 'permanent',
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

function totalCountersOn(obj: GameObject | undefined): number {
  if (obj === undefined) return 0;
  let sum = 0;
  for (const val of Object.values(obj.counters)) {
    if (typeof val === 'number' && val > 0) sum += val;
  }
  return sum;
}

function evaluateDynamicCount(
  state: GameState,
  ctx: ApplyContext,
  source:
    | 'selfPower'
    | 'selfToughness'
    | 'selfCounters'
    | 'attackingCreatures'
    | 'attackingWithFlying'
    | 'attachedAurasAndEquipment'
    | 'controlledSubtype'
    | 'controlledArtifacts'
    | 'cardsDiscardedThisTurn'
    | 'spellsCastThisTurn'
    | 'graveyardCreatureCards'
    | 'targetHandSize'
    | 'triggeringToughness'
    | 'triggeringPower'
    | 'triggeringDamageAmount'
    | 'blockingCreatures'
    | 'controlledCreatures'
    | undefined,
  subtype: string | undefined,
): number {
  switch (source) {
    case 'selfPower':
      return Math.max(0, powerOf(state, ctx.sourceOid));
    case 'selfToughness':
      return Math.max(0, toughnessOf(state, ctx.sourceOid));
    case 'selfCounters':
      return totalCountersOn(tryObject(state, ctx.sourceOid));
    case 'attackingCreatures':
      return (state.combat?.attacks ?? []).filter((a) => tryObject(state, a.oid)?.zone === 'battlefield')
        .length;
    case 'attackingWithFlying':
      return (state.combat?.attacks ?? []).filter((a) => {
        const obj = tryObject(state, a.oid);
        return (
          obj !== undefined &&
          obj.zone === 'battlefield' &&
          characteristicsOf(state, a.oid).keywords.includes('flying')
        );
      }).length;
    case 'attachedAurasAndEquipment':
      return attachedSources(state, ctx.sourceOid).filter(
        (oid) => hasSubtype(state, oid, 'Aura') || hasSubtype(state, oid, 'Equipment'),
      ).length;
    case 'controlledSubtype': {
      const sub = subtype ?? 'Creature';
      return battlefieldObjects(state).filter(
        (o) => controllerOf(state, o.oid) === ctx.controller && hasSubtype(state, o.oid, sub),
      ).length;
    }
    case 'controlledArtifacts':
      return battlefieldObjects(state).filter(
        (o) => controllerOf(state, o.oid) === ctx.controller && hasCardType(state, o.oid, 'artifact'),
      ).length;
    case 'cardsDiscardedThisTurn':
      return (state.turn.discardedThisTurn ?? []).filter((d) => d.player === ctx.controller).length;
    case 'spellsCastThisTurn': {
      const who = ctx.triggeringPlayer ?? ctx.controller;
      return state.turn.spellsCastThisTurn?.[who] ?? 0;
    }
    case 'graveyardCreatureCards':
      return playerOf(state, ctx.controller).graveyard.filter((oid) => {
        const obj = tryObject(state, oid);
        return obj !== undefined && printedCardTypes(obj.card).includes('creature');
      }).length;
    case 'targetHandSize': {
      const p = ctx.target?.kind === 'player' ? ctx.target.player : opponentOf(ctx.controller);
      return playerOf(state, p).hand.length;
    }
    case 'triggeringToughness':
      if (ctx.triggeringCreature !== undefined && tryObject(state, ctx.triggeringCreature) !== undefined) {
        return Math.max(0, toughnessOf(state, ctx.triggeringCreature));
      }
      return Math.max(0, ctx.referentToughness ?? 0);
    case 'triggeringPower':
      if (ctx.triggeringCreature !== undefined && tryObject(state, ctx.triggeringCreature) !== undefined) {
        return Math.max(0, powerOf(state, ctx.triggeringCreature));
      }
      return Math.max(0, ctx.referentPower ?? 0);
    case 'triggeringDamageAmount':
      return Math.max(0, ctx.triggeringDamageAmount ?? 0);
    case 'blockingCreatures': {
      const subject = ctx.triggeringCreature ?? ctx.sourceOid;
      const entry = (state.combat?.blocks ?? []).find((b) => b.attacker === subject);
      return entry?.blockers.length ?? 0;
    }
    case 'controlledCreatures':
      return battlefieldObjects(state).filter(
        (o) => controllerOf(state, o.oid) === ctx.controller && isCreatureObject(state, o.oid),
      ).length;
    default:
      return 0;
  }
}

function resolveSimpleScryOrSurveil(trace: Trace, player: PlayerId, count: number, surveil: boolean): Trace {
  let current = trace;
  if (count <= 0) return current;
  const lib = playerOf(current.state, player).library;
  const look = lib.slice(0, Math.min(count, lib.length));
  if (look.length === 0) return current;
  if (surveil) {
    const landCount = battlefieldObjects(current.state).filter(
      (o) => controllerOf(current.state, o.oid) === player && hasCardType(current.state, o.oid, 'land'),
    ).length;
    for (const oid of look) {
      const obj = tryObject(current.state, oid);
      if (obj !== undefined && landCount >= 5 && printedCardTypes(obj.card).includes('land')) {
        current = moveObject(current, oid, 'graveyard');
      }
    }
  }
  return current;
}

function resolveExploreCreature(trace: Trace, player: PlayerId, creatureOid: ObjectId): Trace {
  let current = trace;
  const topOid = playerOf(current.state, player).library[0];
  if (topOid === undefined) return current;
  const topObj = tryObject(current.state, topOid);
  if (topObj !== undefined && printedCardTypes(topObj.card).includes('land')) {
    return moveObject(current, topOid, 'hand');
  }
  if (tryObject(current.state, creatureOid)?.zone === 'battlefield') {
    current = placeCounters(current, creatureOid, 'plusOnePlusOne', 1);
  }
  return current;
}

function millTopCards(trace: Trace, player: PlayerId, count: number): { trace: Trace; milled: ObjectId[] } {
  let current = trace;
  const milled: ObjectId[] = [];
  for (let i = 0; i < count; i += 1) {
    const top = playerOf(current.state, player).library[0];
    if (top === undefined) break;
    current = moveObject(current, top, 'graveyard');
    milled.push(top);
  }
  return { trace: current, milled };
}

function bestColorBy(scores: Readonly<Record<Color, number>>): Color {
  let best: Color = 'W';
  let bestScore = -1;
  for (const c of COLORS) {
    if (scores[c] > bestScore) {
      bestScore = scores[c];
      best = c;
    }
  }
  return best;
}

function filterCombatOids(
  state: GameState,
  oids: readonly ObjectId[],
  effect: EffectOf<'pareto36aTriggerCombatAction'>,
): ObjectId[] {
  return oids.filter((oid) => {
    const obj = tryObject(state, oid);
    if (obj === undefined || obj.zone !== 'battlefield') return false;
    if (effect.filterSubtype !== undefined && !hasSubtype(state, oid, effect.filterSubtype)) return false;
    if (effect.filterModified === true && !isModifiedPermanent(state, oid)) return false;
    if (effect.filterKeyword !== undefined) {
      const ch = characteristicsOf(state, oid);
      if (
        !ch.keywords.includes(effect.filterKeyword as (typeof ch.keywords)[number]) &&
        !ch.keywordAbilities.some((k) => k.kind === effect.filterKeyword)
      ) {
        return false;
      }
    }
    return true;
  });
}

function scopeOidsForCombat(
  state: GameState,
  ctx: ApplyContext,
  effect: EffectOf<'pareto36aTriggerCombatAction'>,
): ObjectId[] {
  const targetOid = ctx.target?.kind === 'permanent' ? ctx.target.oid : undefined;
  switch (effect.combatScope) {
    case 'self':
      return tryObject(state, ctx.sourceOid)?.zone === 'battlefield' ? [ctx.sourceOid] : [];
    case 'target':
      return targetOid !== undefined &&
        (effect.excludeSourceTarget !== true || targetOid !== ctx.sourceOid) &&
        tryObject(state, targetOid)?.zone === 'battlefield'
        ? [targetOid]
        : [];
    case 'triggeringCreature':
      return ctx.triggeringCreature !== undefined &&
        tryObject(state, ctx.triggeringCreature)?.zone === 'battlefield'
        ? [ctx.triggeringCreature]
        : [];
    case 'attackingCreatures':
    case 'otherAttackingCreatures': {
      const raw = (state.combat?.attacks ?? [])
        .map((a) => a.oid)
        .filter((oid) => effect.combatScope !== 'otherAttackingCreatures' || oid !== ctx.sourceOid);
      return filterCombatOids(state, raw, effect);
    }
    case 'attackingControlledCreatures':
    case 'otherAttackingControlledCreatures': {
      const raw = (state.combat?.attacks ?? [])
        .map((a) => a.oid)
        .filter(
          (oid) =>
            controllerOf(state, oid) === ctx.controller &&
            (effect.combatScope !== 'otherAttackingControlledCreatures' || oid !== ctx.sourceOid),
        );
      return filterCombatOids(state, raw, effect);
    }
    case 'controlledSubtypes':
    case 'otherControlledSubtypes': {
      const sub = effect.filterSubtype;
      return battlefieldObjects(state)
        .filter(
          (o) =>
            controllerOf(state, o.oid) === ctx.controller &&
            (effect.combatScope !== 'otherControlledSubtypes' || o.oid !== ctx.sourceOid) &&
            (sub === undefined ? isCreatureObject(state, o.oid) : hasSubtype(state, o.oid, sub)),
        )
        .map((o) => o.oid);
    }
    case 'controlledCreaturesWithCounter':
      return battlefieldObjects(state)
        .filter(
          (o) =>
            controllerOf(state, o.oid) === ctx.controller &&
            isCreatureObject(state, o.oid) &&
            totalCountersOn(o) > 0,
        )
        .map((o) => o.oid);
    case 'controlledEquipment':
      return battlefieldObjects(state)
        .filter((o) => controllerOf(state, o.oid) === ctx.controller && hasSubtype(state, o.oid, 'Equipment'))
        .map((o) => o.oid);
    case 'nonSubtypeCreatures': {
      const sub = effect.filterSubtype ?? 'Zombie';
      return battlefieldObjects(state)
        .filter((o) => isCreatureObject(state, o.oid) && !hasSubtype(state, o.oid, sub))
        .map((o) => o.oid);
    }
    case 'controlledCreatures':
    default: {
      const raw = battlefieldObjects(state)
        .filter((o) => controllerOf(state, o.oid) === ctx.controller && isCreatureObject(state, o.oid))
        .map((o) => o.oid);
      return filterCombatOids(state, raw, effect);
    }
  }
}

export const pareto36aTriggerEventExecution = {
  pareto36aTriggerCombatAction: {
    recheck: 'untargeted',
    apply: (effect: EffectOf<'pareto36aTriggerCombatAction'>, ctx) => {
      let current = ctx.trace;
      const n = effect.amount ?? 1;
      const counter = effect.counter ?? 'plusOnePlusOne';
      const targetOid = ctx.target?.kind === 'permanent' ? ctx.target.oid : undefined;
      const targetPlayer = ctx.target?.kind === 'player' ? ctx.target.player : undefined;

      switch (effect.mode) {
        case 'pumpAndOrGrantGroupUntilEot': {
          const oids = scopeOidsForCombat(current.state, ctx, effect);
          if (oids.length === 0) return current;
          if (effect.dynamicPt !== undefined) {
            const x = evaluateDynamicCount(current.state, ctx, effect.countSource, effect.countSubtype);
            if (x !== 0) {
              current = pumpOidsEot(
                current,
                ctx.sourceOid,
                oids,
                x,
                effect.dynamicPt === 'plusXPlusX' ? x : 0,
              );
            }
          } else if (effect.power !== undefined || effect.toughness !== undefined) {
            current = pumpOidsEot(current, ctx.sourceOid, oids, effect.power ?? 0, effect.toughness ?? 0);
          }
          if (effect.keywords && effect.keywords.length > 0) {
            current = grantKeywordsEot(current, ctx.sourceOid, oids, effect.keywords);
          }
          return current;
        }
        case 'putCountersOnScope': {
          const oids = scopeOidsForCombat(current.state, ctx, effect);
          for (const oid of oids) {
            current = placeCounters(current, oid, counter, n);
          }
          if (effect.keywords && effect.keywords.length > 0 && oids.length > 0) {
            current = grantKeywordsEot(current, ctx.sourceOid, oids, effect.keywords);
          }
          if (effect.scryCount !== undefined) {
            current = resolveSimpleScryOrSurveil(current, ctx.controller, effect.scryCount, false);
          }
          if (effect.drawCards !== undefined) {
            current = drawCards(current, ctx.controller, effect.drawCards);
          }
          if (effect.dealSelfPowerDamageToTarget) {
            const pwr = Math.max(0, powerOf(current.state, ctx.sourceOid));
            if (pwr > 0) {
              const recipient: DamageInstance['recipient'] =
                targetOid !== undefined
                  ? { kind: 'permanent', oid: targetOid }
                  : { kind: 'player', player: targetPlayer ?? opponentOf(ctx.controller) };
              current = applyDamage(current, [
                noncombatDamage(ctx.sourceOid, ctx.controller, recipient, pwr),
              ]);
            }
          }
          return current;
        }
        case 'doublePowerUntilEot': {
          const oids = scopeOidsForCombat(current.state, ctx, effect);
          for (const oid of oids) {
            const pwr = powerOf(current.state, oid);
            if (pwr !== 0) current = pumpOidsEot(current, ctx.sourceOid, [oid], pwr, 0);
          }
          return current;
        }
        case 'doubleCountersOnTarget': {
          if (targetOid === undefined) return current;
          const obj = tryObject(current.state, targetOid);
          const have = obj?.counters[counter] ?? 0;
          return obj !== undefined && obj.zone === 'battlefield' && have > 0
            ? placeCounters(current, targetOid, counter, have)
            : current;
        }
        case 'removeCounterFromTarget': {
          if (targetOid === undefined) return current;
          const obj = tryObject(current.state, targetOid);
          if (obj === undefined || obj.zone !== 'battlefield') return current;
          const entries = Object.entries(obj.counters).filter(([, v]) => typeof v === 'number' && v > 0);
          if (entries.length === 0) return current;
          const [key, val] = entries[0]!;
          const nextCounters = { ...obj.counters, [key]: (val as number) - 1 };
          return withState(current, putObject(current.state, { ...obj, counters: nextCounters }));
        }
        case 'removeCounterFromSelf': {
          const selfObj = tryObject(current.state, ctx.sourceOid);
          if (selfObj === undefined || selfObj.zone !== 'battlefield') return current;
          const have = selfObj.counters[counter] ?? 0;
          if (have <= 0) return current;
          const nextCounters = { ...selfObj.counters, [counter]: Math.max(0, have - n) };
          return withState(current, putObject(current.state, { ...selfObj, counters: nextCounters }));
        }
        case 'combatRestriction': {
          switch (effect.restriction) {
            case 'targetCantBlockThisTurn':
              return targetOid !== undefined && tryObject(current.state, targetOid)?.zone === 'battlefield'
                ? addTurnCombatRule(current, 'cantBlockThisTurn', ctx.sourceOid, targetOid)
                : current;
            case 'targetCantBeBlockedThisTurn':
              return targetOid !== undefined && tryObject(current.state, targetOid)?.zone === 'battlefield'
                ? addTurnCombatRule(current, 'cantBeBlockedThisTurn', ctx.sourceOid, targetOid)
                : current;
            case 'targetCantBlockAndAllIfMonarch': {
              if (targetOid !== undefined && tryObject(current.state, targetOid)?.zone === 'battlefield') {
                current = addTurnCombatRule(current, 'cantBlockThisTurn', ctx.sourceOid, targetOid);
              }
              if (isMonarch(current.state, ctx.controller)) {
                for (const o of battlefieldObjects(current.state)) {
                  if (isCreatureObject(current.state, o.oid)) {
                    current = addTurnCombatRule(current, 'cantBlockThisTurn', ctx.sourceOid, o.oid);
                  }
                }
              }
              return current;
            }
            case 'selfCantBlockThisCombat':
              return tryObject(current.state, ctx.sourceOid)?.zone === 'battlefield'
                ? addTurnCombatRule(current, 'cantBlockThisTurn', ctx.sourceOid, ctx.sourceOid)
                : current;
            case 'selfPumpAndUnblockable':
            default: {
              if (tryObject(current.state, ctx.sourceOid)?.zone !== 'battlefield') return current;
              current = pumpOidsEot(
                current,
                ctx.sourceOid,
                [ctx.sourceOid],
                effect.power ?? -1,
                effect.toughness ?? 0,
              );
              return addTurnCombatRule(current, 'cantBeBlockedThisTurn', ctx.sourceOid, ctx.sourceOid);
            }
          }
        }
        case 'gainLifePerCount': {
          const x = evaluateDynamicCount(current.state, ctx, effect.countSource, effect.countSubtype);
          const total = x * (effect.life ?? 1);
          return total > 0 ? gainLife(current, ctx.controller, total, false) : current;
        }
        case 'drawPerCount': {
          const x = evaluateDynamicCount(current.state, ctx, effect.countSource, effect.countSubtype);
          return x > 0 ? drawCards(current, ctx.controller, x) : current;
        }
        case 'scryPerCount': {
          const x = evaluateDynamicCount(current.state, ctx, effect.countSource, effect.countSubtype);
          return x > 0 ? resolveSimpleScryOrSurveil(current, ctx.controller, x, false) : current;
        }
        case 'loseLifePerCount': {
          const x = evaluateDynamicCount(current.state, ctx, effect.countSource, effect.countSubtype);
          if (x <= 0) return current;
          const victim =
            effect.recipient === 'triggeringPlayer'
              ? (ctx.triggeringPlayer ?? opponentOf(ctx.controller))
              : (targetPlayer ?? opponentOf(ctx.controller));
          return loseLife(current, victim, x);
        }
        case 'dealDamagePerCount': {
          const x = evaluateDynamicCount(current.state, ctx, effect.countSource, effect.countSubtype);
          if (x <= 0) return current;
          const recipient: DamageInstance['recipient'] =
            targetOid !== undefined
              ? { kind: 'permanent', oid: targetOid }
              : {
                  kind: 'player',
                  player:
                    effect.recipient === 'triggeringPlayer'
                      ? (ctx.triggeringPlayer ?? opponentOf(ctx.controller))
                      : (targetPlayer ?? opponentOf(ctx.controller)),
                };
          return applyDamage(current, [noncombatDamage(ctx.sourceOid, ctx.controller, recipient, x)]);
        }
        case 'defendingPlayerDrain': {
          current = loseLife(current, opponentOf(ctx.controller), n);
          return gainLife(current, ctx.controller, effect.life ?? n, false);
        }
        case 'untapAttackingAndExtraCombat': {
          for (const atk of current.state.combat?.attacks ?? []) {
            if (tryObject(current.state, atk.oid)?.zone === 'battlefield') {
              current = untapObject(current, atk.oid);
            }
          }
          return withState(current, {
            ...current.state,
            turn: {
              ...current.state.turn,
              additionalCombatPhases: (current.state.turn.additionalCombatPhases ?? 0) + 1,
            },
          });
        }
        case 'tapAndStunTarget': {
          if (targetOid === undefined || tryObject(current.state, targetOid)?.zone !== 'battlefield') {
            return current;
          }
          current = tapObject(current, targetOid);
          return placeCounters(current, targetOid, 'stun', n);
        }
        case 'tapAndGoadTarget': {
          if (targetOid === undefined) return current;
          const obj = tryObject(current.state, targetOid);
          if (obj === undefined || obj.zone !== 'battlefield') return current;
          current = tapObject(current, targetOid);
          const refreshed = tryObject(current.state, targetOid);
          return refreshed !== undefined
            ? withState(
                current,
                putObject(current.state, { ...refreshed, goadedUntilNextTurnBy: ctx.controller }),
              )
            : current;
        }
        case 'phaseOutTriggeringAtEndOfCombat': {
          const trig = ctx.triggeringCreature;
          if (trig === undefined || tryObject(current.state, trig)?.zone !== 'battlefield') return current;
          return addTurnCombatRule(current, 'cantBlockThisTurn', ctx.sourceOid, trig);
        }
      }
    },
  } satisfies EffectExecution<'pareto36aTriggerCombatAction'>,

  pareto36aTriggerEventResponse: {
    recheck: 'untargeted',
    apply: (effect: EffectOf<'pareto36aTriggerEventResponse'>, ctx) => {
      let current = ctx.trace;
      const n = effect.amount ?? 1;
      const targetOid = ctx.target?.kind === 'permanent' ? ctx.target.oid : undefined;
      const targetPlayer = ctx.target?.kind === 'player' ? ctx.target.player : undefined;
      const trigCreature = ctx.triggeringCreature;
      const trigPlayer =
        ctx.triggeringPlayer ??
        (trigCreature !== undefined && tryObject(current.state, trigCreature) !== undefined
          ? controllerOf(current.state, trigCreature)
          : opponentOf(ctx.controller));

      switch (effect.mode) {
        case 'destroyTriggeringCreature':
          return trigCreature !== undefined && tryObject(current.state, trigCreature)?.zone === 'battlefield'
            ? destroyPermanent(current, trigCreature, 'destroyEffect')
            : current;
        case 'exileTriggeringCreature':
          return trigCreature !== undefined && tryObject(current.state, trigCreature)?.zone === 'battlefield'
            ? moveObject(current, trigCreature, 'exile')
            : current;
        case 'exileTriggeringCardFromGraveyard':
          return trigCreature !== undefined && tryObject(current.state, trigCreature)?.zone === 'graveyard'
            ? moveObject(current, trigCreature, 'exile')
            : current;
        case 'triggeringPlayerDiscardsHand': {
          const hand = [...playerOf(current.state, trigPlayer).hand];
          for (const cid of hand) {
            current = discardFromHand(current, trigPlayer, [cid], null);
          }
          return current;
        }
        case 'triggeringPlayerDiscardsCards': {
          for (let i = 0; i < n; i += 1) {
            const hand = playerOf(current.state, trigPlayer).hand;
            if (hand.length === 0) break;
            current = discardFromHand(current, trigPlayer, [hand[0]!], null);
          }
          return current;
        }
        case 'triggeringPlayerDiscardsRandomThenDraws': {
          const hand = playerOf(current.state, trigPlayer).hand;
          if (hand.length === 0) return current;
          current = discardFromHand(current, trigPlayer, [hand[0]!], null);
          return drawCards(current, trigPlayer, 1);
        }
        case 'triggeringPlayerMills':
          return millTopCards(current, trigPlayer, n).trace;
        case 'triggeringPlayerLosesLife':
          return loseLife(current, trigPlayer, n);
        case 'triggeringPlayerLosesLifePerSpellThisTurn': {
          const castCount = Math.max(1, current.state.turn.spellsCastThisTurn?.[trigPlayer] ?? 1);
          return loseLife(current, trigPlayer, castCount);
        }
        case 'triggeringPlayerGainsControlOfSelf':
          return tryObject(current.state, ctx.sourceOid)?.zone === 'battlefield'
            ? grantPermanentControl(current, ctx.sourceOid, ctx.sourceOid, trigPlayer)
            : current;
        case 'triggeringPlayerAddsMana': {
          const mana = effect.mana ?? { generic: 0, W: 0, U: 0, B: 0, R: 0, G: 1, hasX: false };
          for (const color of ['W', 'U', 'B', 'R', 'G'] as const) {
            if (mana[color] > 0) {
              current = addManaToPool(current, trigPlayer, ctx.sourceOid, color, mana[color]);
            }
          }
          if (mana.generic > 0) {
            current = addManaToPool(current, trigPlayer, ctx.sourceOid, 'C', mana.generic);
          }
          return current;
        }
        case 'triggeringPlayerDraws':
          return drawCards(current, trigPlayer, n);
        case 'eachOtherPlayerDraws':
          return drawCards(current, opponentOf(trigPlayer), n);
        case 'youAndTriggeringPlayerEachDraw': {
          current = drawCards(current, ctx.controller, n);
          return drawCards(current, trigPlayer, n);
        }
        case 'youDrawAndTriggeringPlayerDiscards': {
          current = drawCards(current, ctx.controller, n);
          const hand = playerOf(current.state, trigPlayer).hand;
          return hand.length > 0 ? discardFromHand(current, trigPlayer, [hand[0]!], null) : current;
        }
        case 'triggeringPlayerGetsPoison':
          return givePlayerCounters(current, trigPlayer, 'poison', n, ctx.sourceOid);
        case 'triggeringPlayerSacrificesCreatureOrLand': {
          const cand = battlefieldObjects(current.state).find(
            (o) =>
              controllerOf(current.state, o.oid) === trigPlayer &&
              (isCreatureObject(current.state, o.oid) || hasCardType(current.state, o.oid, 'land')),
          );
          return cand !== undefined ? sacrificePermanent(current, cand.oid, trigPlayer) : current;
        }
        case 'triggeringPlayerSacrificesTarget':
          return targetOid !== undefined && tryObject(current.state, targetOid)?.zone === 'battlefield'
            ? sacrificePermanent(current, targetOid, controllerOf(current.state, targetOid))
            : current;
        case 'defendingPlayerSacrificesLeastPowerCreature': {
          const opp = opponentOf(ctx.controller);
          const oppCreatures = battlefieldObjects(current.state).filter(
            (o) => controllerOf(current.state, o.oid) === opp && isCreatureObject(current.state, o.oid),
          );
          if (oppCreatures.length === 0) return current;
          let lowest = oppCreatures[0]!;
          let lowestPwr = powerOf(current.state, lowest.oid);
          for (const c of oppCreatures.slice(1)) {
            const p = powerOf(current.state, c.oid);
            if (p < lowestPwr) {
              lowestPwr = p;
              lowest = c;
            }
          }
          return sacrificePermanent(current, lowest.oid, opp);
        }
        case 'triggeringCreatureDealsDamageToController': {
          const amt = effect.amount ?? Math.max(1, ctx.triggeringDamageAmount ?? 1);
          return applyDamage(current, [
            noncombatDamage(
              trigCreature ?? ctx.sourceOid,
              ctx.controller,
              { kind: 'player', player: trigPlayer },
              amt,
            ),
          ]);
        }
        case 'selfDealsDamageToTriggeringControllerAndYou': {
          const dmg1 = n;
          const dmg2 = effect.secondaryAmount ?? n;
          return applyDamage(current, [
            noncombatDamage(ctx.sourceOid, ctx.controller, { kind: 'player', player: trigPlayer }, dmg1),
            noncombatDamage(ctx.sourceOid, ctx.controller, { kind: 'player', player: ctx.controller }, dmg2),
          ]);
        }
        case 'selfDealsPowerDamageToTriggeringCreature': {
          const pwr = Math.max(0, powerOf(current.state, ctx.sourceOid));
          return pwr > 0 &&
            trigCreature !== undefined &&
            tryObject(current.state, trigCreature)?.zone === 'battlefield'
            ? applyDamage(current, [
                noncombatDamage(ctx.sourceOid, ctx.controller, { kind: 'permanent', oid: trigCreature }, pwr),
              ])
            : current;
        }
        case 'triggeringCreatureControllerLosesLifeAndYouGain': {
          current = loseLife(current, trigPlayer, n);
          return gainLife(current, ctx.controller, effect.life ?? n, false);
        }
        case 'triggeringCreatureExplores':
          return resolveExploreCreature(current, ctx.controller, trigCreature ?? ctx.sourceOid);
        case 'triggeringCreatureControllerGainsEventAmountLife': {
          const amt = Math.max(0, ctx.triggeringDamageAmount ?? 0);
          return amt > 0 ? gainLife(current, trigPlayer, amt, false) : current;
        }
        case 'triggeringPlayerSkipsNextUntap':
          return withState(current, {
            ...current.state,
            skipNextUntapStep: [...(current.state.skipNextUntapStep ?? []), trigPlayer],
          });
        case 'tapAllDefendingLandsAndUntapYours': {
          const opp = ctx.triggeringPlayer ?? opponentOf(ctx.controller);
          for (const o of battlefieldObjects(current.state)) {
            if (!hasCardType(current.state, o.oid, 'land')) continue;
            if (controllerOf(current.state, o.oid) === opp) {
              current = tapObject(current, o.oid);
            } else if (controllerOf(current.state, o.oid) === ctx.controller) {
              current = untapObject(current, o.oid);
            }
          }
          return current;
        }
        case 'addManaEqualToEventAmount': {
          const amt = Math.max(0, ctx.triggeringDamageAmount ?? 0);
          if (amt <= 0) return current;
          if (effect.anyOneColor) {
            return addManaToPool(current, ctx.controller, ctx.sourceOid, 'R', amt);
          }
          const mana = effect.mana;
          const color =
            mana && mana.W > 0
              ? 'W'
              : mana && mana.U > 0
                ? 'U'
                : mana && mana.B > 0
                  ? 'B'
                  : mana && mana.R > 0
                    ? 'R'
                    : 'G';
          return addManaToPool(current, ctx.controller, ctx.sourceOid, color, amt);
        }
        case 'selfDealsMultiTargetDamage': {
          const primary: DamageInstance['recipient'] =
            targetOid !== undefined
              ? { kind: 'permanent', oid: targetOid }
              : { kind: 'player', player: targetPlayer ?? opponentOf(ctx.controller) };
          const instances: DamageInstance[] = [noncombatDamage(ctx.sourceOid, ctx.controller, primary, n)];
          const sec = effect.secondaryAmount ?? n;
          if (ctx.multiTarget !== undefined) {
            for (const extra of ctx.multiTarget.slice(0, 2)) {
              if (extra.kind === 'permanent') {
                instances.push(
                  noncombatDamage(ctx.sourceOid, ctx.controller, { kind: 'permanent', oid: extra.oid }, sec),
                );
              } else if (extra.kind === 'player') {
                instances.push(
                  noncombatDamage(
                    ctx.sourceOid,
                    ctx.controller,
                    { kind: 'player', player: extra.player },
                    sec,
                  ),
                );
              }
            }
          }
          return applyDamage(current, instances);
        }
        case 'proliferate': {
          for (const o of battlefieldObjects(current.state)) {
            if (controllerOf(current.state, o.oid) !== ctx.controller) continue;
            if ((o.counters.plusOnePlusOne ?? 0) > 0) {
              current = placeCounters(current, o.oid, 'plusOnePlusOne', 1);
            }
          }
          const opp = opponentOf(ctx.controller);
          if ((playerOf(current.state, opp).poison ?? 0) > 0) {
            current = givePlayerCounters(current, opp, 'poison', 1, ctx.sourceOid);
          }
          return current;
        }
        case 'targetOpponentGetsPoison':
          return givePlayerCounters(
            current,
            targetPlayer ?? opponentOf(ctx.controller),
            'poison',
            n,
            ctx.sourceOid,
          );
        case 'getExperienceCounter': {
          const prev = current.state.experienceCounters ?? [0, 0];
          const next: readonly [number, number] =
            ctx.controller === 0 ? [prev[0] + n, prev[1]] : [prev[0], prev[1] + n];
          return withState(current, { ...current.state, experienceCounters: next });
        }
        case 'returnSelfFromGraveyardToHand':
          return tryObject(current.state, ctx.sourceOid)?.zone === 'graveyard'
            ? moveObject(current, ctx.sourceOid, 'hand')
            : current;
        case 'returnSelfToOwnerHand':
          return tryObject(current.state, ctx.sourceOid)?.zone === 'battlefield'
            ? moveObject(current, ctx.sourceOid, 'hand')
            : current;
        case 'returnTriggeringCardToOwnerHand':
          return trigCreature !== undefined && tryObject(current.state, trigCreature)?.zone === 'graveyard'
            ? moveObject(current, trigCreature, 'hand')
            : current;
        case 'copyTriggeringSpell': {
          let idx = -1;
          for (let i = current.state.stack.length - 1; i >= 0; i -= 1) {
            if (current.state.stack[i]!.ability === null) {
              idx = i;
              break;
            }
          }
          if (idx < 0) return current;
          const orig = current.state.stack[idx]!;
          const copy: StackEntry = {
            ...orig,
            controller: ctx.controller,
            isCopy: true,
            sourceCard: orig.sourceCard ?? tryObject(current.state, orig.oid)?.card,
          } as StackEntry;
          return withState(current, { ...current.state, stack: [...current.state.stack, copy] });
        }
        case 'untapSelf':
          return tryObject(current.state, ctx.sourceOid)?.zone === 'battlefield'
            ? untapObject(current, ctx.sourceOid)
            : current;
        case 'targetPlayerMillsEventAmount': {
          const amt = Math.max(0, ctx.triggeringDamageAmount ?? 0);
          return amt > 0
            ? millTopCards(current, targetPlayer ?? opponentOf(ctx.controller), amt).trace
            : current;
        }
        case 'sacrificePermanentUnlessDiscard': {
          const hand = playerOf(current.state, ctx.controller).hand;
          if (hand.length > 0) {
            return discardFromHand(current, ctx.controller, [hand[0]!], null);
          }
          const cand = battlefieldObjects(current.state).find(
            (o) => controllerOf(current.state, o.oid) === ctx.controller,
          );
          return cand !== undefined ? sacrificePermanent(current, cand.oid, ctx.controller) : current;
        }
        case 'sacrificePermanent': {
          const cand = battlefieldObjects(current.state).find(
            (o) => controllerOf(current.state, o.oid) === ctx.controller,
          );
          return cand !== undefined ? sacrificePermanent(current, cand.oid, ctx.controller) : current;
        }
        case 'destroyAllWithTriggeringSpellManaValue': {
          let mv = ctx.referentManaValue;
          if (mv === undefined) {
            for (let i = current.state.stack.length - 1; i >= 0; i -= 1) {
              const entry = current.state.stack[i]!;
              if (entry.ability === null) {
                const obj = tryObject(current.state, entry.oid);
                if (obj !== undefined && 'manaCost' in obj.card && obj.card.manaCost !== undefined) {
                  mv = manaValue(obj.card.manaCost);
                }
                break;
              }
            }
          }
          if (mv === undefined) return current;
          for (const o of battlefieldObjects(current.state)) {
            const objMv =
              'manaCost' in o.card && o.card.manaCost !== undefined ? manaValue(o.card.manaCost) : 0;
            if (objMv === mv) {
              current = destroyPermanent(current, o.oid, 'destroyEffect');
            }
          }
          return current;
        }
        case 'destroyAllOtherSharingColorWithTriggering': {
          if (trigCreature === undefined) return current;
          const trigColors = characteristicsOf(current.state, trigCreature).colors;
          if (trigColors.length === 0) return current;
          for (const o of battlefieldObjects(current.state)) {
            if (o.oid === trigCreature || !isCreatureObject(current.state, o.oid)) continue;
            const oColors = characteristicsOf(current.state, o.oid).colors;
            if (oColors.some((c) => trigColors.includes(c))) {
              current = destroyPermanent(current, o.oid, 'destroyEffect');
            }
          }
          return current;
        }
        case 'gainLifeAndTriggeringFightsTarget': {
          current = gainLife(current, ctx.controller, effect.life ?? 3, false);
          if (
            trigCreature !== undefined &&
            targetOid !== undefined &&
            tryObject(current.state, trigCreature)?.zone === 'battlefield' &&
            tryObject(current.state, targetOid)?.zone === 'battlefield'
          ) {
            current = fightCreatures(current, trigCreature, targetOid);
          }
          return current;
        }
        case 'attachTargetEquipmentToTriggering': {
          if (
            targetOid !== undefined &&
            trigCreature !== undefined &&
            tryObject(current.state, targetOid)?.zone === 'battlefield' &&
            tryObject(current.state, trigCreature)?.zone === 'battlefield'
          ) {
            return attachEquipmentByEffect(current, targetOid, trigCreature);
          }
          return current;
        }
        case 'attachAnyEquipmentToSelf': {
          if (tryObject(current.state, ctx.sourceOid)?.zone !== 'battlefield') return current;
          for (const o of battlefieldObjects(current.state)) {
            if (hasSubtype(current.state, o.oid, 'Equipment') && o.attachedTo !== ctx.sourceOid) {
              current = attachEquipmentByEffect(current, o.oid, ctx.sourceOid);
            }
          }
          return current;
        }
      }
    },
  } satisfies EffectExecution<'pareto36aTriggerEventResponse'>,

  pareto36aTriggerOptionalCostAndChoice: {
    recheck: 'untargeted',
    apply: (effect: EffectOf<'pareto36aTriggerOptionalCostAndChoice'>, ctx) => {
      let current = ctx.trace;
      let paid = false;
      let paidCount = 0;

      // 1. Optional cost payment
      switch (effect.cost) {
        case 'payMana': {
          const cost = effect.costMana;
          if (cost !== undefined) {
            const plan = planPayment(current.state, ctx.controller, cost);
            if (plan !== null) {
              current = executePayment(current, ctx.controller, cost, plan);
              paid = true;
            }
          }
          break;
        }
        case 'payManaOrSacrificeSubtype': {
          const sub = effect.costSubtype ?? 'Food';
          const cand = battlefieldObjects(current.state).find(
            (o) =>
              controllerOf(current.state, o.oid) === ctx.controller && hasSubtype(current.state, o.oid, sub),
          );
          if (cand !== undefined) {
            current = sacrificePermanent(current, cand.oid, ctx.controller);
            paid = true;
          } else if (effect.costMana !== undefined) {
            const plan = planPayment(current.state, ctx.controller, effect.costMana);
            if (plan !== null) {
              current = executePayment(current, ctx.controller, effect.costMana, plan);
              paid = true;
            }
          }
          break;
        }
        case 'payManaAndLife': {
          const lifeNeeded = effect.costLife ?? 2;
          const cost = effect.costMana;
          if (cost !== undefined && playerOf(current.state, ctx.controller).life > lifeNeeded) {
            const plan = planPayment(current.state, ctx.controller, cost);
            if (plan !== null) {
              current = executePayment(current, ctx.controller, cost, plan);
              current = loseLife(current, ctx.controller, lifeNeeded);
              paid = true;
            }
          }
          break;
        }
        case 'payLife': {
          const lifeNeeded = effect.costLife ?? 2;
          if (playerOf(current.state, ctx.controller).life > lifeNeeded) {
            current = loseLife(current, ctx.controller, lifeNeeded);
            paid = true;
          }
          break;
        }
        case 'payEventAmountLife': {
          const lifeNeeded = Math.max(0, ctx.triggeringDamageAmount ?? 0);
          if (lifeNeeded > 0 && playerOf(current.state, ctx.controller).life > lifeNeeded) {
            current = loseLife(current, ctx.controller, lifeNeeded);
            paidCount = lifeNeeded;
            paid = true;
          }
          break;
        }
        case 'payEnergy': {
          const needed = effect.costAmount ?? 1;
          if ((playerOf(current.state, ctx.controller).energy ?? 0) >= needed) {
            current = spendEnergy(current, ctx.controller, needed);
            paid = true;
          }
          break;
        }
        case 'tapUntappedControlledCreatures': {
          const needed = effect.costAmount ?? 1;
          const cands = battlefieldObjects(current.state).filter(
            (o) =>
              o.oid !== ctx.sourceOid &&
              !o.tapped &&
              controllerOf(current.state, o.oid) === ctx.controller &&
              isCreatureObject(current.state, o.oid) &&
              (effect.costSubtype === undefined || hasSubtype(current.state, o.oid, effect.costSubtype)) &&
              (effect.costExcludeSubtype === undefined ||
                !hasSubtype(current.state, o.oid, effect.costExcludeSubtype)),
          );
          if (cands.length >= needed) {
            for (const c of cands.slice(0, needed)) {
              current = tapObject(current, c.oid);
            }
            paid = true;
          }
          break;
        }
        case 'returnControlledLandToHand': {
          const land = battlefieldObjects(current.state).find(
            (o) =>
              controllerOf(current.state, o.oid) === ctx.controller &&
              hasCardType(current.state, o.oid, 'land'),
          );
          if (land !== undefined) {
            current = moveObject(current, land.oid, 'hand');
            paid = true;
          }
          break;
        }
        case 'returnAnotherControlledCreatureToHand': {
          const cand = battlefieldObjects(current.state).find(
            (o) =>
              o.oid !== ctx.sourceOid &&
              controllerOf(current.state, o.oid) === ctx.controller &&
              isCreatureObject(current.state, o.oid),
          );
          if (cand !== undefined) {
            current = moveObject(current, cand.oid, 'hand');
            paid = true;
          }
          break;
        }
        case 'discardCreatureCard': {
          const cardOid = playerOf(current.state, ctx.controller).hand.find((oid) => {
            const obj = tryObject(current.state, oid);
            return obj !== undefined && printedCardTypes(obj.card).includes('creature');
          });
          if (cardOid !== undefined) {
            current = discardFromHand(current, ctx.controller, [cardOid], null);
            paid = true;
          }
          break;
        }
        case 'discardHand': {
          const hand = [...playerOf(current.state, ctx.controller).hand];
          if (hand.length > 0) {
            for (const cid of hand) {
              current = discardFromHand(current, ctx.controller, [cid], null);
            }
            paidCount = hand.length;
            paid = true;
          }
          break;
        }
        case 'sacrificeNonlandPermanent': {
          const cand = battlefieldObjects(current.state).find(
            (o) =>
              o.oid !== ctx.sourceOid &&
              controllerOf(current.state, o.oid) === ctx.controller &&
              !hasCardType(current.state, o.oid, 'land'),
          );
          if (cand !== undefined) {
            current = sacrificePermanent(current, cand.oid, ctx.controller);
            paid = true;
          }
          break;
        }
        case 'sacrificeArtifact': {
          const cand = battlefieldObjects(current.state).find(
            (o) =>
              controllerOf(current.state, o.oid) === ctx.controller &&
              hasCardType(current.state, o.oid, 'artifact'),
          );
          if (cand !== undefined) {
            current = sacrificePermanent(current, cand.oid, ctx.controller);
            paid = true;
          }
          break;
        }
        case 'exileCardsFromGraveyard': {
          const needed = effect.costAmount ?? 5;
          const gy = [...playerOf(current.state, ctx.controller).graveyard];
          const targetOid = ctx.target?.kind === 'permanent' ? ctx.target.oid : undefined;
          const eligible = gy.filter((oid) => oid !== targetOid);
          if (eligible.length >= needed) {
            for (const oid of eligible.slice(0, needed)) {
              current = moveObject(current, oid, 'exile');
            }
            paid = true;
          }
          break;
        }
        case 'triggeringPlayerMayPayMana': {
          const payer = ctx.triggeringPlayer ?? ctx.controller;
          const cost = effect.costMana;
          if (cost !== undefined) {
            const plan = planPayment(current.state, payer, cost);
            if (plan !== null) {
              current = executePayment(current, payer, cost, plan);
              paid = true;
            }
          }
          break;
        }
        case 'returnSelfToOwnerHand': {
          if (tryObject(current.state, ctx.sourceOid)?.zone === 'battlefield') {
            current = moveObject(current, ctx.sourceOid, 'hand');
            paid = true;
          }
          break;
        }
      }

      if (!paid) return current;

      // 2. Apply outcome
      const n = effect.amount ?? 1;
      const counter = effect.counter ?? 'plusOnePlusOne';
      const targetOid = ctx.target?.kind === 'permanent' ? ctx.target.oid : undefined;
      const selfOnBf = tryObject(current.state, ctx.sourceOid)?.zone === 'battlefield';

      switch (effect.outcome) {
        case 'putCountersOnTriggeringCreature':
          return ctx.triggeringCreature !== undefined &&
            tryObject(current.state, ctx.triggeringCreature)?.zone === 'battlefield'
            ? placeCounters(current, ctx.triggeringCreature, counter, n)
            : current;
        case 'putCountersOnTarget':
          return targetOid !== undefined && tryObject(current.state, targetOid)?.zone === 'battlefield'
            ? placeCounters(current, targetOid, counter, n)
            : current;
        case 'putCountersOnEachControlledCreature': {
          for (const o of battlefieldObjects(current.state)) {
            if (
              controllerOf(current.state, o.oid) === ctx.controller &&
              isCreatureObject(current.state, o.oid)
            ) {
              current = placeCounters(current, o.oid, counter, n);
            }
          }
          return current;
        }
        case 'putCountersAndKeywordOnTarget': {
          if (targetOid === undefined || tryObject(current.state, targetOid)?.zone !== 'battlefield') {
            return current;
          }
          current = placeCounters(current, targetOid, counter, n);
          if (effect.extraCounter !== undefined) {
            current = placeCounters(current, targetOid, effect.extraCounter, 1);
          }
          return current;
        }
        case 'selfUnblockableUntilEot':
          return selfOnBf
            ? addTurnCombatRule(current, 'cantBeBlockedThisTurn', ctx.sourceOid, ctx.sourceOid)
            : current;
        case 'pumpSelfAndKeywordsUntilEot': {
          if (!selfOnBf) return current;
          current = pumpOidsEot(
            current,
            ctx.sourceOid,
            [ctx.sourceOid],
            effect.power ?? 1,
            effect.toughness ?? 1,
          );
          return effect.keywords && effect.keywords.length > 0
            ? grantKeywordsEot(current, ctx.sourceOid, [ctx.sourceOid], effect.keywords)
            : current;
        }
        case 'grantTargetKeywordsUntilEot':
          return targetOid !== undefined && tryObject(current.state, targetOid)?.zone === 'battlefield'
            ? grantKeywordsEot(current, ctx.sourceOid, [targetOid], effect.keywords ?? ['flying'])
            : current;
        case 'tapTarget':
          return targetOid !== undefined && tryObject(current.state, targetOid)?.zone === 'battlefield'
            ? tapObject(current, targetOid)
            : current;
        case 'destroyTarget':
          return targetOid !== undefined && tryObject(current.state, targetOid)?.zone === 'battlefield'
            ? destroyPermanent(current, targetOid, 'destroyEffect')
            : current;
        case 'drawCards':
          return drawCards(
            current,
            ctx.controller,
            paidCount > 0 && effect.amount === undefined ? paidCount : n,
          );
        case 'drawPerCount': {
          const x = evaluateDynamicCount(current.state, ctx, effect.countSource, undefined);
          return x > 0 ? drawCards(current, ctx.controller, x) : current;
        }
        case 'triggeringPlayerDraws':
          return drawCards(current, ctx.triggeringPlayer ?? ctx.controller, n);
        case 'returnTargetFromGraveyardToBattlefield': {
          if (targetOid === undefined) return current;
          const obj = tryObject(current.state, targetOid);
          if (obj === undefined || obj.zone !== 'graveyard') return current;
          current = moveObject(current, targetOid, 'battlefield');
          if (effect.withFinalityCounter && tryObject(current.state, targetOid)?.zone === 'battlefield') {
            current = placeCounters(current, targetOid, 'finality', 1);
          }
          return current;
        }
        case 'chooseColorGainLifePerPermanent': {
          const counts: Record<Color, number> = { W: 0, U: 0, B: 0, R: 0, G: 0 };
          for (const o of battlefieldObjects(current.state)) {
            for (const c of characteristicsOf(current.state, o.oid).colors) counts[c] += 1;
          }
          const best = bestColorBy(counts);
          return counts[best] > 0 ? gainLife(current, ctx.controller, counts[best], false) : current;
        }
        case 'chooseColorBounceAllCreatures': {
          const opp = opponentOf(ctx.controller);
          const counts: Record<Color, number> = { W: 0, U: 0, B: 0, R: 0, G: 0 };
          for (const o of battlefieldObjects(current.state)) {
            if (!isCreatureObject(current.state, o.oid)) continue;
            const delta = controllerOf(current.state, o.oid) === opp ? 2 : -1;
            for (const c of characteristicsOf(current.state, o.oid).colors) counts[c] += delta;
          }
          const best = bestColorBy(counts);
          for (const o of battlefieldObjects(current.state)) {
            if (
              isCreatureObject(current.state, o.oid) &&
              characteristicsOf(current.state, o.oid).colors.includes(best)
            ) {
              current = moveObject(current, o.oid, 'hand');
            }
          }
          return current;
        }
        case 'chooseColorTriggeringPlayerDiscardsAll': {
          const victim = ctx.triggeringPlayer ?? opponentOf(ctx.controller);
          const counts: Record<Color, number> = { W: 0, U: 0, B: 0, R: 0, G: 0 };
          const hand = [...playerOf(current.state, victim).hand];
          for (const oid of hand) {
            const obj = tryObject(current.state, oid);
            if (obj === undefined) continue;
            for (const c of obj.card.colors) counts[c] += 1;
          }
          const best = bestColorBy(counts);
          for (const oid of hand) {
            const obj = tryObject(current.state, oid);
            if (obj !== undefined && obj.card.colors.includes(best)) {
              current = discardFromHand(current, victim, [oid], null);
            }
          }
          return current;
        }
        case 'putCreatureFromHandToBattlefield': {
          const cand = playerOf(current.state, ctx.controller).hand.find((oid) => {
            const obj = tryObject(current.state, oid);
            return obj !== undefined && printedCardTypes(obj.card).includes('creature');
          });
          return cand !== undefined ? moveObject(current, cand, 'battlefield') : current;
        }
      }
    },
  } satisfies EffectExecution<'pareto36aTriggerOptionalCostAndChoice'>,

  pareto36aTriggerZoneAndCardFlow: {
    recheck: 'untargeted',
    apply: (effect: EffectOf<'pareto36aTriggerZoneAndCardFlow'>, ctx) => {
      let current = ctx.trace;
      const n = effect.amount ?? 1;
      const targetOid = ctx.target?.kind === 'permanent' ? ctx.target.oid : undefined;
      const targetPlayer = ctx.target?.kind === 'player' ? ctx.target.player : undefined;

      switch (effect.mode) {
        case 'exileTopPlayWhileControlSelf':
        case 'exileTopPlayThisTurn': {
          const top = playerOf(current.state, ctx.controller).library[0];
          if (top === undefined) return current;
          current = moveObject(current, top, 'exile');
          return grantExileCastsThisTurn(current, ctx.controller, [top]);
        }
        case 'returnLandFromGraveyardTapped': {
          const pools: ObjectId[] = [...playerOf(current.state, ctx.controller).graveyard];
          if (effect.fromAnyGraveyard) {
            pools.push(...playerOf(current.state, opponentOf(ctx.controller)).graveyard);
          }
          if (effect.fromHandOrGraveyard) {
            pools.push(...playerOf(current.state, ctx.controller).hand);
          }
          const land = pools.find((oid) => {
            const obj = tryObject(current.state, oid);
            return obj !== undefined && printedCardTypes(obj.card).includes('land');
          });
          if (land === undefined) return current;
          current = moveObject(current, land, 'battlefield');
          if (tryObject(current.state, land)?.zone === 'battlefield') {
            current = tapObject(current, land);
          }
          return current;
        }
        case 'millOrSurveilThenReturnLandFromGraveyardTapped': {
          if (effect.surveilCount !== undefined) {
            current = resolveSimpleScryOrSurveil(current, ctx.controller, effect.surveilCount, true);
          } else {
            current = millTopCards(current, ctx.controller, effect.millCount ?? 3).trace;
          }
          const land = playerOf(current.state, ctx.controller).graveyard.find((oid) => {
            const obj = tryObject(current.state, oid);
            return obj !== undefined && printedCardTypes(obj.card).includes('land');
          });
          if (land === undefined) return current;
          current = moveObject(current, land, 'battlefield');
          if (tryObject(current.state, land)?.zone === 'battlefield') {
            current = tapObject(current, land);
          }
          return current;
        }
        case 'returnTargetFromGraveyardToBattlefield': {
          if (targetOid === undefined) return current;
          const obj = tryObject(current.state, targetOid);
          if (obj === undefined || obj.zone !== 'graveyard') return current;
          current = moveObject(current, targetOid, 'battlefield');
          if (effect.tapped && tryObject(current.state, targetOid)?.zone === 'battlefield') {
            current = tapObject(current, targetOid);
          }
          return current;
        }
        case 'returnTargetFromGraveyardToHand': {
          if (targetOid === undefined) return current;
          const obj = tryObject(current.state, targetOid);
          return obj !== undefined && obj.zone === 'graveyard'
            ? moveObject(current, targetOid, 'hand')
            : current;
        }
        case 'exileTargetControllerGainsPowerLife': {
          if (targetOid === undefined) return current;
          const obj = tryObject(current.state, targetOid);
          if (obj === undefined || obj.zone !== 'battlefield') return current;
          const ctrl = controllerOf(current.state, targetOid);
          const pwr = Math.max(0, powerOf(current.state, targetOid));
          current = moveObject(current, targetOid, 'exile');
          return pwr > 0 ? gainLife(current, ctrl, pwr, false) : current;
        }
        case 'blinkTargetOwnCreature': {
          if (targetOid === undefined || tryObject(current.state, targetOid)?.zone !== 'battlefield') {
            return current;
          }
          current = moveObject(current, targetOid, 'exile');
          return moveObject(current, targetOid, 'battlefield');
        }
        case 'blinkControlledNonlands': {
          const targets = (ctx.multiTarget ?? [])
            .filter((t): t is { kind: 'permanent'; oid: ObjectId } => t.kind === 'permanent')
            .map((t) => t.oid);
          const oids =
            targets.length > 0
              ? targets
              : targetOid !== undefined
                ? [targetOid]
                : battlefieldObjects(current.state)
                    .filter(
                      (o) =>
                        controllerOf(current.state, o.oid) === ctx.controller &&
                        !hasCardType(current.state, o.oid, 'land'),
                    )
                    .map((o) => o.oid);
          for (const oid of oids) {
            if (tryObject(current.state, oid)?.zone === 'battlefield') {
              current = moveObject(current, oid, 'exile');
              current = moveObject(current, oid, 'battlefield');
            }
          }
          return current;
        }
        case 'exileTargetOpponentGraveyardCard': {
          if (targetOid === undefined || tryObject(current.state, targetOid)?.zone !== 'graveyard') {
            return current;
          }
          return moveObject(current, targetOid, 'exile');
        }
        case 'manifestTopOfLibrary': {
          const top = playerOf(current.state, ctx.controller).library[0];
          return top !== undefined ? moveObject(current, top, 'battlefield', { faceDown: true }) : current;
        }
        case 'millDamageAndPutLandOrSagaToBattlefield': {
          const amt = Math.max(0, ctx.triggeringDamageAmount ?? 0);
          if (amt <= 0) return current;
          const res = millTopCards(current, ctx.controller, amt);
          current = res.trace;
          const saga = res.milled.find((oid) => {
            const o = tryObject(current.state, oid);
            return (
              o !== undefined &&
              o.zone === 'graveyard' &&
              'subtypes' in o.card &&
              (o.card.subtypes ?? []).includes('Saga')
            );
          });
          const land = res.milled.find((oid) => {
            const o = tryObject(current.state, oid);
            return o !== undefined && o.zone === 'graveyard' && printedCardTypes(o.card).includes('land');
          });
          if (saga !== undefined) current = moveObject(current, saga, 'battlefield');
          if (land !== undefined && land !== saga) current = moveObject(current, land, 'battlefield');
          return current;
        }
        case 'putGraveyardLandsToBattlefieldTapped': {
          const trig = ctx.triggeringCreature;
          const obj = trig !== undefined ? tryObject(current.state, trig) : undefined;
          if (obj !== undefined && obj.zone === 'graveyard' && printedCardTypes(obj.card).includes('land')) {
            current = moveObject(current, obj.oid, 'battlefield');
            if (tryObject(current.state, obj.oid)?.zone === 'battlefield') {
              current = tapObject(current, obj.oid);
            }
          }
          return current;
        }
        case 'lookTopPutCreatureTappedAndAttacking': {
          const lib = [...playerOf(current.state, ctx.controller).library];
          const look = lib.slice(0, Math.min(n, lib.length));
          const pick = look.find((oid) => {
            const o = tryObject(current.state, oid);
            if (o === undefined || !printedCardTypes(o.card).includes('creature')) return false;
            if (
              effect.maxManaValue !== undefined &&
              'manaCost' in o.card &&
              o.card.manaCost !== undefined &&
              manaValue(o.card.manaCost) > effect.maxManaValue
            ) {
              return false;
            }
            if (
              effect.subtype !== undefined &&
              !('subtypes' in o.card && (o.card.subtypes ?? []).includes(effect.subtype))
            ) {
              return false;
            }
            return true;
          });
          for (const oid of look) {
            if (oid === pick) {
              current = moveObject(current, oid, 'battlefield');
              if (tryObject(current.state, oid)?.zone === 'battlefield') {
                current = tapObject(current, oid);
              }
            } else {
              current = putOnLibrary(current, oid, 'bottom');
            }
          }
          return current;
        }
        case 'discardThenDrawPerDiscardedThisTurn': {
          const hand = playerOf(current.state, ctx.controller).hand;
          if (hand.length > 0) {
            current = discardFromHand(current, ctx.controller, [hand[0]!], null);
          }
          const count = (current.state.turn.discardedThisTurn ?? []).filter(
            (d) => d.player === ctx.controller,
          ).length;
          return count > 0 ? drawCards(current, ctx.controller, count) : current;
        }
        case 'drawThenFillHandToCount': {
          current = drawCards(current, ctx.controller, 1);
          const handSize = playerOf(current.state, ctx.controller).hand.length;
          const targetCount = effect.amount ?? 3;
          return handSize < targetCount
            ? drawCards(current, ctx.controller, targetCount - handSize)
            : current;
        }
        case 'mayDrawThenDiscardUnlessSelfEnteredThisTurn': {
          current = drawCards(current, ctx.controller, 1);
          const selfObj = tryObject(current.state, ctx.sourceOid);
          const enteredThisTurn = selfObj?.enteredTurn === current.state.turn.number;
          if (!enteredThisTurn) {
            const hand = playerOf(current.state, ctx.controller).hand;
            if (hand.length > 0) {
              current = discardFromHand(current, ctx.controller, [hand[0]!], null);
            }
          }
          return current;
        }
        case 'mayDrawCountersAndLoseSameLife': {
          const x = totalCountersOn(tryObject(current.state, ctx.sourceOid));
          if (x <= 0) return current;
          current = drawCards(current, ctx.controller, x);
          return loseLife(current, ctx.controller, x);
        }
        case 'mayCastSpellFromHandFree':
        case 'lookAtDefendingPlayersHand':
        case 'clashWithDefendingPlayer':
          return current;
        case 'revealTopToHandLoseManaValueLife': {
          const top = playerOf(current.state, ctx.controller).library[0];
          if (top === undefined) return current;
          const obj = tryObject(current.state, top);
          const mv =
            obj !== undefined && 'manaCost' in obj.card && obj.card.manaCost !== undefined
              ? manaValue(obj.card.manaCost)
              : 0;
          current = moveObject(current, top, 'hand');
          return mv > 0 ? loseLife(current, ctx.controller, mv) : current;
        }
        case 'revealUntilLandPutToBattlefield': {
          const lib = [...playerOf(current.state, ctx.controller).library];
          for (const oid of lib) {
            const obj = tryObject(current.state, oid);
            if (obj !== undefined && printedCardTypes(obj.card).includes('land')) {
              return moveObject(current, oid, 'battlefield');
            }
            current = moveObject(current, oid, 'graveyard');
          }
          return current;
        }
        case 'mayTargetPlayerDraw':
          return drawCards(current, targetPlayer ?? ctx.controller, n);
        case 'mayTargetPlayerMill':
          return millTopCards(current, targetPlayer ?? opponentOf(ctx.controller), n).trace;
        case 'mayTargetPlayerDiscard': {
          const victim = targetPlayer ?? opponentOf(ctx.controller);
          for (let i = 0; i < n; i += 1) {
            const hand = playerOf(current.state, victim).hand;
            if (hand.length === 0) break;
            current = discardFromHand(current, victim, [hand[0]!], null);
          }
          return current;
        }
        case 'maySelfDealDamageToTarget': {
          const recipient: DamageInstance['recipient'] =
            targetOid !== undefined
              ? { kind: 'permanent', oid: targetOid }
              : { kind: 'player', player: targetPlayer ?? opponentOf(ctx.controller) };
          return applyDamage(current, [noncombatDamage(ctx.sourceOid, ctx.controller, recipient, n)]);
        }
        case 'maySelfDealDamageToEachCreature': {
          const instances = battlefieldObjects(current.state)
            .filter((o) => isCreatureObject(current.state, o.oid))
            .map((o) => noncombatDamage(ctx.sourceOid, ctx.controller, { kind: 'permanent', oid: o.oid }, n));
          return instances.length > 0 ? applyDamage(current, instances) : current;
        }
        case 'gainLifeAndCounterIfTriggeringSubtype': {
          current = gainLife(current, ctx.controller, effect.life ?? 1, false);
          const trig = ctx.triggeringCreature;
          if (
            trig !== undefined &&
            effect.subtype !== undefined &&
            tryObject(current.state, trig)?.zone === 'battlefield' &&
            hasSubtype(current.state, trig, effect.subtype)
          ) {
            current = placeCounters(current, trig, 'plusOnePlusOne', 1);
          }
          return current;
        }
        case 'selfCopyTriggeringCreature':
          return current;
        case 'counterThenDrawOrLoseLife': {
          current = drawCards(current, ctx.controller, n);
          return loseLife(current, opponentOf(ctx.controller), effect.life ?? 1);
        }
        case 'drawIfTriggeringHasKeywordElsePutCounter': {
          const trig = ctx.triggeringCreature;
          if (trig === undefined || tryObject(current.state, trig)?.zone !== 'battlefield') {
            return current;
          }
          const kw = effect.keyword ?? 'flying';
          const ch = characteristicsOf(current.state, trig);
          const hasKw =
            ch.keywords.includes(kw as (typeof ch.keywords)[number]) ||
            ch.keywordAbilities.some((k) => k.kind === kw);
          if (hasKw) return drawCards(current, ctx.controller, 1);
          return placeCounters(current, trig, effect.counter ?? 'flying', 1);
        }
      }
    },
  } satisfies EffectExecution<'pareto36aTriggerZoneAndCardFlow'>,
} as const;
