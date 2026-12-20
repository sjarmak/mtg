/**
 * Pareto 35A CR-faithful kernel executions for generalized `trigger.event`
 * effect families:
 * - `triggerOptionalSacrificeOrCostAction`
 * - `triggerCompoundSelfAction`
 * - `triggerEventRefAction`
 */
import {
  isGrantableKeywordAbilityKind,
  printedCardTypes,
  type EffectOf,
  type GrantableKeyword,
} from '@mtg/dsl';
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
  toughnessOf,
} from '../layers';
import { loseLife } from '../life';
import { addManaToPool, executePayment, planPayment } from '../mana';
import { becomeMonarch } from '../monarch';
import { discardFromHand } from '../scry';
import type { StackEntry } from '../state';
import { emit, playerOf, putObject, updatePlayer, withState, type Trace } from '../trace';
import { transformSourceOf } from '../transform';
import {
  drawCards,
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

function counterTopSpellOnStack(trace: Trace): Trace {
  let idx = -1;
  for (let i = trace.state.stack.length - 1; i >= 0; i -= 1) {
    if (trace.state.stack[i]!.ability === null) {
      idx = i;
      break;
    }
  }
  if (idx < 0) return trace;
  const removed = trace.state.stack[idx]!;
  const stack = [...trace.state.stack.slice(0, idx), ...trace.state.stack.slice(idx + 1)];
  let next = withState(trace, { ...trace.state, stack });
  const obj = tryObject(next.state, removed.oid);
  if (obj !== undefined && obj.zone === 'stack') {
    next = moveObject(next, removed.oid, 'graveyard');
  }
  return next;
}

function grantExilePlayThroughTurn(
  trace: Trace,
  player: PlayerId,
  oid: ObjectId,
  throughTurn: number,
): Trace {
  const obj = tryObject(trace.state, oid);
  if (obj === undefined || obj.zone !== 'exile') return trace;
  return withState(
    trace,
    putObject(trace.state, {
      ...obj,
      exilePlayPermission: { player, turn: trace.state.turn.number, throughTurn },
    }),
  );
}

function isHistoric(trace: Trace, oid: ObjectId): boolean {
  return (
    hasCardType(trace.state, oid, 'artifact') ||
    hasSubtype(trace.state, oid, 'Saga') ||
    characteristicsOf(trace.state, oid).supertypes.includes('legendary')
  );
}

function battlefieldObjects(state: Trace['state']) {
  const out = [];
  for (const oid of state.battlefield) {
    const obj = tryObject(state, oid);
    if (obj !== undefined && obj.zone === 'battlefield') out.push(obj);
  }
  return out;
}

function topSpellController(trace: Trace): PlayerId | undefined {
  for (let i = trace.state.stack.length - 1; i >= 0; i -= 1) {
    const entry = trace.state.stack[i]!;
    if (entry.ability === null) return entry.controller;
  }
  return undefined;
}

function isModifiedPermanent(trace: Trace, oid: ObjectId, controller: PlayerId): boolean {
  const obj = tryObject(trace.state, oid);
  if (obj === undefined || obj.zone !== 'battlefield') return false;
  if (Object.values(obj.counters).some((v) => typeof v === 'number' && v > 0)) return true;
  return battlefieldObjects(trace.state).some(
    (att) =>
      att.attachedTo === oid &&
      (hasSubtype(trace.state, att.oid, 'Equipment') ||
        (hasSubtype(trace.state, att.oid, 'Aura') && controllerOf(trace.state, att.oid) === controller)),
  );
}

function resolveSimpleScryOrSurveil(trace: Trace, player: PlayerId, count: number, surveil: boolean): Trace {
  let current = trace;
  const lib = playerOf(current.state, player).library;
  const look = lib.slice(-Math.min(count, lib.length));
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

export const pareto35aTriggerEventsExecution = {
  triggerOptionalSacrificeOrCostAction: {
    recheck: 'untargeted',
    apply: (effect: EffectOf<'triggerOptionalSacrificeOrCostAction'>, ctx) => {
      let current = ctx.trace;
      let paid = false;
      let discardedCount = 0;

      // 1. Attempt to pay optional cost
      switch (effect.cost) {
        case 'sacrificeAnotherCreature': {
          const candidate = battlefieldObjects(current.state).find(
            (o) =>
              o.zone === 'battlefield' &&
              o.oid !== ctx.sourceOid &&
              controllerOf(current.state, o.oid) === ctx.controller &&
              isCreatureObject(current.state, o.oid),
          );
          if (candidate !== undefined) {
            current = sacrificePermanent(current, candidate.oid, ctx.controller);
            paid = true;
          }
          break;
        }
        case 'sacrificeAnotherArtifactOrCreature': {
          const candidate = battlefieldObjects(current.state).find(
            (o) =>
              o.zone === 'battlefield' &&
              o.oid !== ctx.sourceOid &&
              controllerOf(current.state, o.oid) === ctx.controller &&
              (isCreatureObject(current.state, o.oid) || hasCardType(current.state, o.oid, 'artifact')),
          );
          if (candidate !== undefined) {
            current = sacrificePermanent(current, candidate.oid, ctx.controller);
            paid = true;
          }
          break;
        }
        case 'sacrificeArtifact': {
          const candidate = battlefieldObjects(current.state).find(
            (o) =>
              o.zone === 'battlefield' &&
              controllerOf(current.state, o.oid) === ctx.controller &&
              hasCardType(current.state, o.oid, 'artifact'),
          );
          if (candidate !== undefined) {
            current = sacrificePermanent(current, candidate.oid, ctx.controller);
            paid = true;
          }
          break;
        }
        case 'sacrificeSubtype': {
          const sub = effect.costSubtype ?? 'Food';
          const candidate = battlefieldObjects(current.state).find(
            (o) =>
              o.zone === 'battlefield' &&
              controllerOf(current.state, o.oid) === ctx.controller &&
              hasSubtype(current.state, o.oid, sub),
          );
          if (candidate !== undefined) {
            current = sacrificePermanent(current, candidate.oid, ctx.controller);
            paid = true;
          }
          break;
        }
        case 'sacrificeSelf': {
          const selfObj = tryObject(current.state, ctx.sourceOid);
          if (selfObj !== undefined && selfObj.zone === 'battlefield') {
            current = sacrificePermanent(current, ctx.sourceOid, ctx.controller);
            paid = true;
          }
          break;
        }
        case 'sacrificeArtifactOrDiscardCard': {
          const artifact = battlefieldObjects(current.state).find(
            (o) =>
              o.zone === 'battlefield' &&
              o.oid !== ctx.sourceOid &&
              controllerOf(current.state, o.oid) === ctx.controller &&
              hasCardType(current.state, o.oid, 'artifact'),
          );
          if (artifact !== undefined) {
            current = sacrificePermanent(current, artifact.oid, ctx.controller);
            paid = true;
          } else {
            const hand = playerOf(current.state, ctx.controller).hand;
            if (hand.length > 0) {
              current = discardFromHand(current, ctx.controller, [hand[0]!], null);
              discardedCount = 1;
              paid = true;
            }
          }
          break;
        }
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
        case 'payEnergy': {
          const needed = effect.costAmount ?? 1;
          const have = playerOf(current.state, ctx.controller).energy ?? 0;
          if (have >= needed) {
            const nextEnergy = have - needed;
            current = emit(
              withState(
                current,
                updatePlayer(current.state, ctx.controller, (seat) => ({ ...seat, energy: nextEnergy })),
              ),
              { type: 'energyChanged', player: ctx.controller, delta: -needed, total: nextEnergy },
            );
            paid = true;
          }
          break;
        }
        case 'payManaAndDiscardCard': {
          const cost = effect.costMana;
          const hand = playerOf(current.state, ctx.controller).hand;
          if (cost !== undefined && hand.length > 0) {
            const plan = planPayment(current.state, ctx.controller, cost);
            if (plan !== null) {
              current = executePayment(current, ctx.controller, cost, plan);
              current = discardFromHand(current, ctx.controller, [hand[0]!], null);
              discardedCount = 1;
              paid = true;
            }
          }
          break;
        }
        case 'discardCard': {
          const hand = playerOf(current.state, ctx.controller).hand;
          if (hand.length > 0) {
            current = discardFromHand(current, ctx.controller, [hand[0]!], null);
            discardedCount = 1;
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
            discardedCount = hand.length;
            paid = true;
          }
          break;
        }
        case 'removeSelfCounters': {
          const needed = effect.costAmount ?? 1;
          const counter = effect.costCounter ?? 'plusOnePlusOne';
          const selfObj = tryObject(current.state, ctx.sourceOid);
          const have = selfObj?.counters[counter] ?? 0;
          if (selfObj !== undefined && selfObj.zone === 'battlefield' && have >= needed) {
            const nextCounters = { ...selfObj.counters, [counter]: have - needed };
            current = withState(current, putObject(current.state, { ...selfObj, counters: nextCounters }));
            paid = true;
          }
          break;
        }
      }

      if (!paid) return current;

      // 2. Apply outcome
      const n = effect.amount ?? 1;
      const counter = effect.counter ?? 'plusOnePlusOne';
      const selfOnBf = tryObject(current.state, ctx.sourceOid)?.zone === 'battlefield';
      const targetOid = ctx.target?.kind === 'permanent' ? ctx.target.oid : undefined;
      const targetPlayer = ctx.target?.kind === 'player' ? ctx.target.player : undefined;

      switch (effect.outcome) {
        case 'pumpSelfUntilEot':
          return selfOnBf
            ? pumpOidsEot(current, ctx.sourceOid, [ctx.sourceOid], effect.power ?? 1, effect.toughness ?? 1)
            : current;
        case 'grantSelfKeywordsUntilEot':
          return selfOnBf
            ? grantKeywordsEot(current, ctx.sourceOid, [ctx.sourceOid], effect.keywords ?? ['firstStrike'])
            : current;
        case 'selfUnblockableUntilEot':
          return selfOnBf
            ? addTurnCombatRule(current, 'cantBeBlockedThisTurn', ctx.sourceOid, ctx.sourceOid)
            : current;
        case 'putCountersOnSelf':
          return selfOnBf ? placeCounters(current, ctx.sourceOid, counter, n) : current;
        case 'putCounterOnSelfAndGrantKeywordsUntilEot':
          if (!selfOnBf) return current;
          current = placeCounters(current, ctx.sourceOid, counter, n);
          return grantKeywordsEot(current, ctx.sourceOid, [ctx.sourceOid], effect.keywords ?? ['menace']);
        case 'drawAndPutCounterOnSelf':
          current = drawCards(current, ctx.controller, n);
          return tryObject(current.state, ctx.sourceOid)?.zone === 'battlefield'
            ? placeCounters(current, ctx.sourceOid, counter, 1)
            : current;
        case 'drawAndPumpSelfUntilEot':
          current = drawCards(current, ctx.controller, n);
          return tryObject(current.state, ctx.sourceOid)?.zone === 'battlefield'
            ? pumpOidsEot(current, ctx.sourceOid, [ctx.sourceOid], effect.power ?? 2, effect.toughness ?? 0)
            : current;
        case 'drawAndSelfUnblockableUntilEot':
          current = drawCards(current, ctx.controller, n);
          return tryObject(current.state, ctx.sourceOid)?.zone === 'battlefield'
            ? addTurnCombatRule(current, 'cantBeBlockedThisTurn', ctx.sourceOid, ctx.sourceOid)
            : current;
        case 'drawCards':
          return drawCards(current, ctx.controller, n);
        case 'drawThenDiscard': {
          current = drawCards(current, ctx.controller, n);
          const hand = playerOf(current.state, ctx.controller).hand;
          return hand.length > 0 ? discardFromHand(current, ctx.controller, [hand[0]!], null) : current;
        }
        case 'drawEqualToDiscarded':
          return discardedCount > 0 ? drawCards(current, ctx.controller, discardedCount) : current;
        case 'scry':
          return resolveSimpleScryOrSurveil(current, ctx.controller, n, false);
        case 'surveil':
          return resolveSimpleScryOrSurveil(current, ctx.controller, n, true);
        case 'pumpAttackingCreaturesAndKeywordsUntilEot': {
          const attackers = (current.state.combat?.attacks ?? [])
            .map((a) => a.oid)
            .filter((oid) => tryObject(current.state, oid)?.zone === 'battlefield');
          current = pumpOidsEot(current, ctx.sourceOid, attackers, effect.power ?? 1, effect.toughness ?? 1);
          return effect.keywords && effect.keywords.length > 0
            ? grantKeywordsEot(current, ctx.sourceOid, attackers, effect.keywords)
            : current;
        }
        case 'pumpControlledCreaturesPerHistoricUntilEot': {
          const historicCount = battlefieldObjects(current.state).filter(
            (o) =>
              o.zone === 'battlefield' &&
              controllerOf(current.state, o.oid) === ctx.controller &&
              isHistoric(current, o.oid),
          ).length;
          if (historicCount === 0) return current;
          const creatures = battlefieldObjects(current.state)
            .filter(
              (o) =>
                o.zone === 'battlefield' &&
                controllerOf(current.state, o.oid) === ctx.controller &&
                isCreatureObject(current.state, o.oid),
            )
            .map((o) => o.oid);
          return pumpOidsEot(current, ctx.sourceOid, creatures, historicCount, historicCount);
        }
        case 'destroyTarget':
          return targetOid !== undefined && tryObject(current.state, targetOid)?.zone === 'battlefield'
            ? destroyPermanent(current, targetOid, 'destroyEffect')
            : current;
        case 'tapTarget':
          return targetOid !== undefined && tryObject(current.state, targetOid)?.zone === 'battlefield'
            ? tapObject(current, targetOid)
            : current;
        case 'tapOrUntapTarget': {
          if (targetOid === undefined) return current;
          const obj = tryObject(current.state, targetOid);
          if (obj === undefined || obj.zone !== 'battlefield') return current;
          return obj.tapped ? untapObject(current, targetOid) : tapObject(current, targetOid);
        }
        case 'targetCantBlockUntilEot':
          return targetOid !== undefined && tryObject(current.state, targetOid)?.zone === 'battlefield'
            ? addTurnCombatRule(current, 'cantBlockThisTurn', ctx.sourceOid, targetOid)
            : current;
        case 'targetUnblockableUntilEot':
          return targetOid !== undefined && tryObject(current.state, targetOid)?.zone === 'battlefield'
            ? addTurnCombatRule(current, 'cantBeBlockedThisTurn', ctx.sourceOid, targetOid)
            : current;
        case 'pumpAndGrantTargetKeywordsUntilEot': {
          if (targetOid === undefined || tryObject(current.state, targetOid)?.zone !== 'battlefield') {
            return current;
          }
          current = pumpOidsEot(
            current,
            ctx.sourceOid,
            [targetOid],
            effect.power ?? 1,
            effect.toughness ?? 0,
          );
          return effect.keywords && effect.keywords.length > 0
            ? grantKeywordsEot(current, ctx.sourceOid, [targetOid], effect.keywords)
            : current;
        }
        case 'grantTargetKeywordsUntilEot':
          return targetOid !== undefined && tryObject(current.state, targetOid)?.zone === 'battlefield'
            ? grantKeywordsEot(current, ctx.sourceOid, [targetOid], effect.keywords ?? ['lifelink'])
            : current;
        case 'gainControlOfTarget':
          return targetOid !== undefined && tryObject(current.state, targetOid)?.zone === 'battlefield'
            ? grantPermanentControl(current, ctx.sourceOid, targetOid, ctx.controller)
            : current;
        case 'targetPlayerLosesLifeAndYouGain': {
          const victim = targetPlayer ?? opponentOf(ctx.controller);
          current = loseLife(current, victim, n);
          return gainLife(current, ctx.controller, n, false);
        }
        case 'triggeringPlayerDiscards':
        case 'defendingPlayerDiscards': {
          const victim =
            effect.outcome === 'triggeringPlayerDiscards'
              ? (ctx.triggeringPlayer ?? opponentOf(ctx.controller))
              : opponentOf(ctx.controller);
          for (let i = 0; i < n; i += 1) {
            const hand = playerOf(current.state, victim).hand;
            if (hand.length === 0) break;
            current = discardFromHand(current, victim, [hand[0]!], null);
          }
          return current;
        }
        case 'putCounterOnTriggeringCreature': {
          const trigOid = ctx.triggeringCreature;
          if (trigOid === undefined || tryObject(current.state, trigOid)?.zone !== 'battlefield') {
            return current;
          }
          const bonus =
            effect.bonusSubtype !== undefined && hasSubtype(current.state, trigOid, effect.bonusSubtype)
              ? 1
              : 0;
          return placeCounters(current, trigOid, counter, n + bonus);
        }
        case 'returnTriggeringCardFromGraveyardToBattlefield': {
          const trigOid = ctx.triggeringCreature;
          const obj = trigOid !== undefined ? tryObject(current.state, trigOid) : undefined;
          return obj !== undefined && obj.zone === 'graveyard'
            ? moveObject(current, obj.oid, 'battlefield')
            : current;
        }
        case 'returnTriggeringCardFromGraveyardToHand': {
          const trigOid = ctx.triggeringCreature;
          const obj = trigOid !== undefined ? tryObject(current.state, trigOid) : undefined;
          return obj !== undefined && obj.zone === 'graveyard'
            ? moveObject(current, obj.oid, 'hand')
            : current;
        }
        case 'copyTriggeringSpell':
          return copyTopSpellOnStack(current, ctx.controller);
        case 'millAndPutPermanentToHand': {
          const lib = playerOf(current.state, ctx.controller).library;
          const toMill = lib.slice(-Math.min(n, lib.length)).reverse();
          const milled: ObjectId[] = [];
          for (const oid of toMill) {
            current = moveObject(current, oid, 'graveyard');
            milled.push(oid);
          }
          const perm = milled.find((oid) => {
            const o = tryObject(current.state, oid);
            return (
              o !== undefined &&
              o.zone === 'graveyard' &&
              printedCardTypes(o.card).some((t) => t !== 'instant' && t !== 'sorcery')
            );
          });
          return perm !== undefined ? moveObject(current, perm, 'hand') : current;
        }
        case 'exileSelfReturnTransformed': {
          const selfObj = tryObject(current.state, ctx.sourceOid);
          if (selfObj === undefined || selfObj.zone !== 'battlefield') return current;
          current = moveObject(current, ctx.sourceOid, 'exile');
          current = moveObject(current, ctx.sourceOid, 'battlefield');
          return transformSourceOf(
            current,
            { sourceIncarnationAtStackCreation: selfObj.incarnation ?? 0 },
            ctx.sourceOid,
          );
        }
        case 'putCountersEqualToEventAmountOnTarget': {
          const amt = Math.max(0, ctx.triggeringDamageAmount ?? 0);
          return amt > 0 &&
            targetOid !== undefined &&
            tryObject(current.state, targetOid)?.zone === 'battlefield'
            ? placeCounters(current, targetOid, counter, amt)
            : current;
        }
        case 'searchTriggeringPlayerLibraryAndExile': {
          const victim = ctx.triggeringPlayer ?? opponentOf(ctx.controller);
          const lib = playerOf(current.state, victim).library;
          if (lib.length > 0) {
            current = moveObject(current, lib[lib.length - 1]!, 'exile');
          }
          return shuffleLibrary(current, victim);
        }
      }
    },
  } satisfies EffectExecution<'triggerOptionalSacrificeOrCostAction'>,

  triggerCompoundSelfAction: {
    recheck: 'untargeted',
    apply: (effect: EffectOf<'triggerCompoundSelfAction'>, ctx) => {
      let current = ctx.trace;
      const n = effect.amount ?? 1;
      const life = effect.life ?? 1;
      const cards = effect.cards ?? 1;
      const scry = effect.scry ?? 1;
      const counter = effect.counter ?? 'plusOnePlusOne';
      const selfOnBf = tryObject(current.state, ctx.sourceOid)?.zone === 'battlefield';
      const targetOid = ctx.target?.kind === 'permanent' ? ctx.target.oid : undefined;
      const targetPlayer = ctx.target?.kind === 'player' ? ctx.target.player : undefined;

      switch (effect.mode) {
        case 'putCounterOnSelfAndGainLife':
          if (selfOnBf) current = placeCounters(current, ctx.sourceOid, counter, n);
          return gainLife(current, ctx.controller, life, false);
        case 'putCounterOnSelfAndDraw':
          if (selfOnBf) current = placeCounters(current, ctx.sourceOid, counter, n);
          return drawCards(current, ctx.controller, cards);
        case 'putCounterOnSelfAndUntapSelf':
          if (!selfOnBf) return current;
          current = placeCounters(current, ctx.sourceOid, counter, n);
          return untapObject(current, ctx.sourceOid);
        case 'putCounterOnSelfAndAddMana': {
          if (selfOnBf) current = placeCounters(current, ctx.sourceOid, counter, n);
          const mana = effect.mana ?? {
            generic: 0,
            W: 0,
            U: 0,
            B: 0,
            R: 1,
            G: 0,
            hasX: false,
          };
          for (const color of ['W', 'U', 'B', 'R', 'G'] as const) {
            if (mana[color] > 0) {
              current = addManaToPool(current, ctx.controller, ctx.sourceOid, color, mana[color]);
            }
          }
          if (mana.generic > 0) {
            current = addManaToPool(current, ctx.controller, ctx.sourceOid, 'C', mana.generic);
          }
          return current;
        }
        case 'putCounterOnSelfThenScry':
          if (selfOnBf) current = placeCounters(current, ctx.sourceOid, counter, n);
          return resolveSimpleScryOrSurveil(current, ctx.controller, scry, false);
        case 'scryAndPutCounterOnSelf':
          current = resolveSimpleScryOrSurveil(current, ctx.controller, scry, false);
          return tryObject(current.state, ctx.sourceOid)?.zone === 'battlefield'
            ? placeCounters(current, ctx.sourceOid, counter, n)
            : current;
        case 'scryThenDraw':
          current = resolveSimpleScryOrSurveil(current, ctx.controller, scry, false);
          return drawCards(current, ctx.controller, cards);
        case 'drawAndLoseLife':
          current = drawCards(current, ctx.controller, cards);
          return loseLife(current, ctx.controller, life);
        case 'eachOpponentLosesLifeAndDraw':
          current = loseLife(current, opponentOf(ctx.controller), life);
          return drawCards(current, ctx.controller, cards);
        case 'drawAndSelfUnblockableUntilEot':
          current = drawCards(current, ctx.controller, cards);
          return tryObject(current.state, ctx.sourceOid)?.zone === 'battlefield'
            ? addTurnCombatRule(current, 'cantBeBlockedThisTurn', ctx.sourceOid, ctx.sourceOid)
            : current;
        case 'mayDrawThenDiscard': {
          current = drawCards(current, ctx.controller, cards);
          const hand = playerOf(current.state, ctx.controller).hand;
          return hand.length > 0 ? discardFromHand(current, ctx.controller, [hand[0]!], null) : current;
        }
        case 'mayDrawPowerThenDiscardSame': {
          const pwr = Math.max(0, powerOf(current.state, ctx.sourceOid));
          if (pwr === 0) return current;
          current = drawCards(current, ctx.controller, pwr);
          for (let i = 0; i < pwr; i += 1) {
            const hand = playerOf(current.state, ctx.controller).hand;
            if (hand.length === 0) break;
            current = discardFromHand(current, ctx.controller, [hand[0]!], null);
          }
          return current;
        }
        case 'dealDamageToTargetAndGainLife': {
          const recipient: DamageInstance['recipient'] =
            targetOid !== undefined
              ? { kind: 'permanent', oid: targetOid }
              : { kind: 'player', player: targetPlayer ?? opponentOf(ctx.controller) };
          current = applyDamage(current, [noncombatDamage(ctx.sourceOid, ctx.controller, recipient, n)]);
          return gainLife(current, ctx.controller, life, false);
        }
        case 'exileTopPlayUntilNextEndStep':
        case 'exileTopPlayThisTurn': {
          const lib = playerOf(current.state, ctx.controller).library;
          if (lib.length === 0) return current;
          const top = lib[lib.length - 1]!;
          current = moveObject(current, top, 'exile');
          return grantExileCastsThisTurn(current, ctx.controller, [top]);
        }
        case 'exileTopPlayUntilEndOfNextTurn': {
          const lib = playerOf(current.state, ctx.controller).library;
          if (lib.length === 0) return current;
          const top = lib[lib.length - 1]!;
          current = moveObject(current, top, 'exile');
          return grantExilePlayThroughTurn(current, ctx.controller, top, current.state.turn.number + 1);
        }
        case 'mayExileTriggeringCardAndPlayThisTurn': {
          const trigOid = ctx.triggeringCreature;
          const obj = trigOid !== undefined ? tryObject(current.state, trigOid) : undefined;
          if (obj === undefined || obj.zone !== 'graveyard') return current;
          current = moveObject(current, obj.oid, 'exile');
          return grantExileCastsThisTurn(current, ctx.controller, [obj.oid]);
        }
        case 'putCountersOnEachControlledSubtype': {
          const subs = effect.subtypes ?? [];
          const oids = battlefieldObjects(current.state)
            .filter(
              (o) =>
                o.zone === 'battlefield' &&
                controllerOf(current.state, o.oid) === ctx.controller &&
                (effect.other !== true || o.oid !== ctx.sourceOid) &&
                (subs.length === 0
                  ? isCreatureObject(current.state, o.oid)
                  : subs.some((s) => hasSubtype(current.state, o.oid, s))),
            )
            .map((o) => o.oid);
          for (const oid of oids) {
            current = placeCounters(current, oid, counter, n);
          }
          return current;
        }
        case 'pumpControlledSubtypesAndKeywordsUntilEot': {
          const subs = effect.subtypes ?? [];
          const oids = battlefieldObjects(current.state)
            .filter(
              (o) =>
                o.zone === 'battlefield' &&
                controllerOf(current.state, o.oid) === ctx.controller &&
                (subs.length === 0
                  ? isCreatureObject(current.state, o.oid)
                  : subs.some((s) => hasSubtype(current.state, o.oid, s))),
            )
            .map((o) => o.oid);
          if (effect.power !== undefined || effect.toughness !== undefined) {
            current = pumpOidsEot(current, ctx.sourceOid, oids, effect.power ?? 0, effect.toughness ?? 0);
          }
          if (effect.keywords && effect.keywords.length > 0) {
            current = grantKeywordsEot(current, ctx.sourceOid, oids, effect.keywords);
          }
          return current;
        }
        case 'grantControlledWithCountersKeywordsUntilEot': {
          const oids = battlefieldObjects(current.state)
            .filter(
              (o) =>
                o.zone === 'battlefield' &&
                controllerOf(current.state, o.oid) === ctx.controller &&
                isCreatureObject(current.state, o.oid) &&
                Object.values(o.counters).some((v) => typeof v === 'number' && v > 0),
            )
            .map((o) => o.oid);
          return grantKeywordsEot(current, ctx.sourceOid, oids, effect.keywords ?? ['doubleStrike']);
        }
        case 'targetUnblockableUntilEot':
          return targetOid !== undefined && tryObject(current.state, targetOid)?.zone === 'battlefield'
            ? addTurnCombatRule(current, 'cantBeBlockedThisTurn', ctx.sourceOid, targetOid)
            : current;
        case 'blinkUpToOneOtherControlledCreature': {
          if (targetOid === undefined || tryObject(current.state, targetOid)?.zone !== 'battlefield') {
            return current;
          }
          current = moveObject(current, targetOid, 'exile');
          return moveObject(current, targetOid, 'battlefield');
        }
        case 'removeCounterFromSelf': {
          const selfObj = tryObject(current.state, ctx.sourceOid);
          if (selfObj === undefined || selfObj.zone !== 'battlefield') return current;
          const have = selfObj.counters[counter] ?? 0;
          if (have === 0) return current;
          return withState(
            current,
            putObject(current.state, {
              ...selfObj,
              counters: { ...selfObj.counters, [counter]: Math.max(0, have - n) },
            }),
          );
        }
        case 'putCounterOnSelf':
          return selfOnBf ? placeCounters(current, ctx.sourceOid, counter, n) : current;
        case 'becomeMonarch':
          return becomeMonarch(current, ctx.controller);
        case 'gainLifeAndMayDraw':
          current = gainLife(current, ctx.controller, life, false);
          return drawCards(current, ctx.controller, cards);
      }
    },
  } satisfies EffectExecution<'triggerCompoundSelfAction'>,

  triggerEventRefAction: {
    recheck: 'untargeted',
    apply: (effect: EffectOf<'triggerEventRefAction'>, ctx) => {
      let current = ctx.trace;
      const n = effect.amount ?? 1;
      const counter = effect.counter ?? 'plusOnePlusOne';
      const targetOid = ctx.target?.kind === 'permanent' ? ctx.target.oid : undefined;

      switch (effect.mode) {
        case 'triggeringPlayerReturnsLandToHand': {
          const victim = ctx.triggeringPlayer ?? topSpellController(current) ?? opponentOf(ctx.controller);
          const land = battlefieldObjects(current.state).find(
            (o) => controllerOf(current.state, o.oid) === victim && hasCardType(current.state, o.oid, 'land'),
          );
          return land !== undefined ? moveObject(current, land.oid, 'hand') : current;
        }
        case 'dealSelfPowerDamageToTriggeringPlayer': {
          const victim = ctx.triggeringPlayer ?? topSpellController(current) ?? opponentOf(ctx.controller);
          const pwr = Math.max(0, powerOf(current.state, ctx.sourceOid));
          return pwr > 0
            ? applyDamage(current, [
                noncombatDamage(ctx.sourceOid, ctx.controller, { kind: 'player', player: victim }, pwr),
              ])
            : current;
        }
        case 'dealDamageToTriggeringPlayerUnlessPays': {
          const victim = ctx.triggeringPlayer ?? topSpellController(current) ?? opponentOf(ctx.controller);
          if (effect.mana !== undefined) {
            const plan = planPayment(current.state, victim, effect.mana);
            if (plan !== null) {
              return executePayment(current, victim, effect.mana, plan);
            }
          }
          return applyDamage(current, [
            noncombatDamage(ctx.sourceOid, ctx.controller, { kind: 'player', player: victim }, n),
          ]);
        }
        case 'triggeringCreatureControllerLosesLifeAndYouGain': {
          const trigOid = ctx.triggeringCreature;
          const victim =
            trigOid !== undefined
              ? controllerOf(current.state, trigOid)
              : (ctx.triggeringPlayer ?? opponentOf(ctx.controller));
          current = loseLife(current, victim, n);
          return gainLife(current, ctx.controller, effect.life ?? n, false);
        }
        case 'copyTriggeringSpell':
          return copyTopSpellOnStack(current, ctx.controller);
        case 'counterTriggeringSpell':
          return counterTopSpellOnStack(current);
        case 'returnTriggeringCardToOwnerHand': {
          const trigOid = ctx.triggeringCreature;
          const obj = trigOid !== undefined ? tryObject(current.state, trigOid) : undefined;
          return obj !== undefined && obj.zone === 'graveyard'
            ? moveObject(current, obj.oid, 'hand')
            : current;
        }
        case 'putTriggeringCardOnBottomOfLibrary': {
          const trigOid = ctx.triggeringCreature;
          const obj = trigOid !== undefined ? tryObject(current.state, trigOid) : undefined;
          return obj !== undefined && obj.zone === 'graveyard'
            ? putOnLibrary(current, obj.oid, 'bottom')
            : current;
        }
        case 'doubleCountersOnTriggeringCreature': {
          const trigOid = ctx.triggeringCreature;
          const obj = trigOid !== undefined ? tryObject(current.state, trigOid) : undefined;
          if (obj === undefined || obj.zone !== 'battlefield') return current;
          const have = obj.counters[counter] ?? 0;
          return have > 0 ? placeCounters(current, trigOid!, counter, have) : current;
        }
        case 'gainLifeEqualToTriggeringToughness': {
          const trigOid = ctx.triggeringCreature;
          if (trigOid === undefined) return current;
          const t = Math.max(0, toughnessOf(current.state, trigOid));
          return t > 0 ? gainLife(current, ctx.controller, t, false) : current;
        }
        case 'gainLifeEqualToEventAmount': {
          const amt = Math.max(0, ctx.triggeringDamageAmount ?? 0);
          return amt > 0 ? gainLife(current, ctx.controller, amt, false) : current;
        }
        case 'putCounterOnEachAttackingTriggeringCreature': {
          const attackers = (current.state.combat?.attacks ?? [])
            .map((a) => a.oid)
            .filter(
              (oid) =>
                tryObject(current.state, oid)?.zone === 'battlefield' &&
                (effect.subtype === undefined || hasSubtype(current.state, oid, effect.subtype)),
            );
          for (const oid of attackers) {
            current = placeCounters(current, oid, counter, n);
          }
          return current;
        }
        case 'returnTriggeringCreatureToOwnerControlAndDraw': {
          const trigOid = ctx.triggeringCreature;
          const obj = trigOid !== undefined ? tryObject(current.state, trigOid) : undefined;
          if (obj !== undefined && obj.zone === 'graveyard') {
            current = moveObject(current, obj.oid, 'battlefield');
          }
          return drawCards(current, ctx.controller, 1);
        }
        case 'untapTriggeringCreatureAndAdditionalCombatIfFirst': {
          const trigOid = ctx.triggeringCreature;
          if (trigOid !== undefined && tryObject(current.state, trigOid)?.zone === 'battlefield') {
            current = untapObject(current, trigOid);
          }
          if ((current.state.turn.additionalCombatPhases ?? 0) === 0) {
            current = withState(current, {
              ...current.state,
              turn: {
                ...current.state.turn,
                additionalCombatPhases: (current.state.turn.additionalCombatPhases ?? 0) + 1,
              },
            });
          }
          return current;
        }
        case 'pumpTriggeringCreatureAndTapTarget': {
          const trigOid = ctx.triggeringCreature;
          if (trigOid !== undefined && tryObject(current.state, trigOid)?.zone === 'battlefield') {
            current = pumpOidsEot(
              current,
              ctx.sourceOid,
              [trigOid],
              effect.power ?? 1,
              effect.toughness ?? 1,
            );
          }
          if (targetOid !== undefined && tryObject(current.state, targetOid)?.zone === 'battlefield') {
            current = tapObject(current, targetOid);
          }
          return current;
        }
        case 'untapControlledCreaturesAndAdditionalCombat': {
          const oids = battlefieldObjects(current.state)
            .filter(
              (o) =>
                o.zone === 'battlefield' &&
                controllerOf(current.state, o.oid) === ctx.controller &&
                isCreatureObject(current.state, o.oid) &&
                (effect.modifiedOnly !== true || isModifiedPermanent(current, o.oid, ctx.controller)),
            )
            .map((o) => o.oid);
          for (const oid of oids) {
            current = untapObject(current, oid);
          }
          return withState(current, {
            ...current.state,
            turn: {
              ...current.state.turn,
              additionalCombatPhases: (current.state.turn.additionalCombatPhases ?? 0) + 1,
            },
          });
        }
        case 'putCounterOnTriggeringAndSurveilCounters': {
          const trigOid = ctx.triggeringCreature;
          if (trigOid === undefined || tryObject(current.state, trigOid)?.zone !== 'battlefield') {
            return current;
          }
          current = placeCounters(current, trigOid, counter, n);
          const updated = tryObject(current.state, trigOid);
          const totalCounters = updated ? Object.values(updated.counters).reduce((acc, v) => acc + v, 0) : 0;
          return totalCounters > 0
            ? resolveSimpleScryOrSurveil(current, ctx.controller, totalCounters, true)
            : current;
        }
        case 'dealDamagePerEquippedToDefendingPlayer': {
          const equippedCount = battlefieldObjects(current.state).filter(
            (o) =>
              controllerOf(current.state, o.oid) === ctx.controller &&
              isCreatureObject(current.state, o.oid) &&
              battlefieldObjects(current.state).some(
                (att) => att.attachedTo === o.oid && hasSubtype(current.state, att.oid, 'Equipment'),
              ),
          ).length;
          return equippedCount > 0
            ? applyDamage(current, [
                noncombatDamage(
                  ctx.sourceOid,
                  ctx.controller,
                  { kind: 'player', player: opponentOf(ctx.controller) },
                  equippedCount,
                ),
              ])
            : current;
        }
        case 'pumpSelfPerControlledSubtypeUntilEot': {
          const sub = effect.subtype ?? 'Locus';
          const count = battlefieldObjects(current.state).filter(
            (o) =>
              o.zone === 'battlefield' &&
              controllerOf(current.state, o.oid) === ctx.controller &&
              hasSubtype(current.state, o.oid, sub),
          ).length;
          if (count === 0 || tryObject(current.state, ctx.sourceOid)?.zone !== 'battlefield') {
            return current;
          }
          return pumpOidsEot(
            current,
            ctx.sourceOid,
            [ctx.sourceOid],
            (effect.power ?? 1) * count,
            (effect.toughness ?? 0) * count,
          );
        }
        case 'pumpTargetPerAttackingCreaturesUntilEot': {
          if (targetOid === undefined || tryObject(current.state, targetOid)?.zone !== 'battlefield') {
            return current;
          }
          const attackers = (current.state.combat?.attacks ?? []).length;
          return attackers > 0
            ? pumpOidsEot(current, ctx.sourceOid, [targetOid], attackers, attackers)
            : current;
        }
        case 'tapAnyNumberUntappedToPumpOrDraw': {
          const candidates = battlefieldObjects(current.state)
            .filter(
              (o) =>
                o.zone === 'battlefield' &&
                !o.tapped &&
                o.oid !== ctx.sourceOid &&
                controllerOf(current.state, o.oid) === ctx.controller &&
                isCreatureObject(current.state, o.oid) &&
                (effect.subtype === undefined || hasSubtype(current.state, o.oid, effect.subtype)),
            )
            .map((o) => o.oid);
          for (const oid of candidates) {
            current = tapObject(current, oid);
          }
          if (candidates.length === 0) return current;
          if (effect.tapAction === 'draw') {
            return drawCards(current, ctx.controller, candidates.length);
          }
          return tryObject(current.state, ctx.sourceOid)?.zone === 'battlefield'
            ? pumpOidsEot(
                current,
                ctx.sourceOid,
                [ctx.sourceOid],
                (effect.power ?? 1) * candidates.length,
                (effect.toughness ?? 1) * candidates.length,
              )
            : current;
        }
        case 'lookTopPutMatchingToBattlefieldOrHand': {
          const lib = playerOf(current.state, ctx.controller).library;
          const looked = lib.slice(-Math.min(n, lib.length)).reverse();
          const want = effect.cardType ?? 'land';
          const picked = looked.find((oid) => {
            const obj = tryObject(current.state, oid);
            if (obj === undefined) return false;
            const types = printedCardTypes(obj.card);
            return want === 'permanent'
              ? types.some((t) => t !== 'instant' && t !== 'sorcery')
              : types.includes(want);
          });
          for (const oid of looked) {
            if (oid === picked) {
              const dest = effect.destination === 'hand' ? 'hand' : 'battlefield';
              current = moveObject(current, oid, dest);
              if (dest === 'battlefield' && effect.tapped === true) {
                current = tapObject(current, oid);
              }
            } else {
              current = putOnLibrary(current, oid, 'bottom');
            }
          }
          return current;
        }
        case 'grantControlledHexproofUntilEot': {
          const oids = battlefieldObjects(current.state)
            .filter(
              (o) =>
                o.zone === 'battlefield' &&
                controllerOf(current.state, o.oid) === ctx.controller &&
                isCreatureObject(current.state, o.oid),
            )
            .map((o) => o.oid);
          return grantKeywordsEot(current, ctx.sourceOid, oids, ['hexproof']);
        }
        case 'dealDamageToEachNonflyingDefendingCreature': {
          const defender = opponentOf(ctx.controller);
          const targets = battlefieldObjects(current.state)
            .filter(
              (o) =>
                o.zone === 'battlefield' &&
                controllerOf(current.state, o.oid) === defender &&
                isCreatureObject(current.state, o.oid) &&
                !characteristicsOf(current.state, o.oid).keywords.includes('flying'),
            )
            .map((o) => o.oid);
          if (targets.length === 0) return current;
          return applyDamage(
            current,
            targets.map((oid) =>
              noncombatDamage(ctx.sourceOid, ctx.controller, { kind: 'permanent', oid }, n),
            ),
          );
        }
        case 'blockingCreatureGetsPumpUntilEot': {
          const trigOid = ctx.triggeringCreature;
          return trigOid !== undefined && tryObject(current.state, trigOid)?.zone === 'battlefield'
            ? pumpOidsEot(current, ctx.sourceOid, [trigOid], effect.power ?? 1, effect.toughness ?? 1)
            : current;
        }
      }
    },
  } satisfies EffectExecution<'triggerEventRefAction'>,
};
