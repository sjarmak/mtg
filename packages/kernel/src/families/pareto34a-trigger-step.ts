/**
 * Pareto 34A CR-faithful kernel executions for generalized `trigger.step` effects.
 */
import {
  BASIC_LAND_TYPES,
  cardManaValue,
  isGrantableKeywordAbilityKind,
  type EffectOf,
  type GrantableKeyword,
  type ManaCost,
  type TokenSpec,
} from '@mtg/dsl';
import {
  counterCount,
  objectFilter,
  type AbilityChangeEffect,
  type ContinuousEffect,
  type ControlEffect,
  type PtModEffect,
  type PtSetEffect,
  type TypeChangeEffect,
} from '../continuous';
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
  toughnessOf,
} from '../layers';
import { loseLife } from '../life';
import { addManaToPool, executePayment, planPayment } from '../mana';
import { nextBelow } from '../rng';
import { endGameWith } from '../sba';
import { discardFromHand } from '../scry';
import type { GameState, Target } from '../state';
import { emit, playerOf, putObject, updatePlayer, withState, type Trace } from '../trace';
import { transformSourceOf } from '../transform';
import {
  createToken,
  drawCards,
  moveObject,
  putOnLibrary,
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

function addContinuous(trace: Trace, effect: ContinuousEffect): Trace {
  return withState(trace, {
    ...trace.state,
    nextId: trace.state.nextId + 1,
    continuous: [...trace.state.continuous, effect],
  });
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
  return addContinuous(trace, mod);
}

function addPtModEot(
  trace: Trace,
  sourceOid: ObjectId,
  oids: readonly ObjectId[],
  power: number,
  toughness: number,
): Trace {
  if (oids.length === 0) return trace;
  const mod: PtModEffect = {
    id: continuousEffectId(trace.state.nextId),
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
  return addContinuous(trace, mod);
}

function animatePermanent(
  trace: Trace,
  sourceOid: ObjectId,
  oids: readonly ObjectId[],
  power: number,
  toughness: number,
  addSubtypes: readonly string[],
  duration: 'endOfTurn' | 'permanent',
  keyword?: GrantableKeyword,
): Trace {
  if (oids.length === 0) return trace;
  const typeMod: TypeChangeEffect = {
    id: continuousEffectId(trace.state.nextId),
    kind: 'typeChange',
    layer: '4',
    affects: objectFilter({ oids: [...oids] }),
    addTypes: ['creature'],
    removeTypes: [],
    addSubtypes: [...addSubtypes],
    removeAllSubtypes: false,
    duration,
    timestamp: trace.state.nextId,
    sourceOid,
    enabledWhile: null,
  };
  let next = addContinuous(trace, typeMod);
  const ptMod: PtSetEffect = {
    id: continuousEffectId(next.state.nextId),
    kind: 'ptSet',
    layer: '7b',
    affects: objectFilter({ oids: [...oids] }),
    power,
    toughness,
    duration,
    timestamp: next.state.nextId,
    sourceOid,
    enabledWhile: null,
  };
  next = addContinuous(next, ptMod);
  if (keyword !== undefined) {
    next = grantKeywordsEot(next, sourceOid, oids, [keyword]);
  }
  return next;
}

function addManaFromCost(trace: Trace, player: PlayerId, sourceOid: ObjectId, cost: ManaCost): Trace {
  let next = trace;
  for (const color of ['W', 'U', 'B', 'R', 'G'] as const) {
    const count = cost[color];
    if (count > 0) next = addManaToPool(next, player, sourceOid, color, count);
  }
  const colorless = (cost.C ?? 0) + cost.generic;
  if (colorless > 0) next = addManaToPool(next, player, sourceOid, 'C', colorless);
  return next;
}

function millCards(
  trace: Trace,
  player: PlayerId,
  count: number,
): { trace: Trace; milled: readonly ObjectId[] } {
  let next = trace;
  const milled: ObjectId[] = [];
  for (let i = 0; i < count; i += 1) {
    const lib = playerOf(next.state, player).library;
    const top = lib[0];
    if (top === undefined) break;
    next = moveObject(next, top, 'graveyard');
    milled.push(top);
  }
  return { trace: next, milled };
}

function tryPayMana(trace: Trace, player: PlayerId, cost: ManaCost): { paid: boolean; trace: Trace } {
  const plan = planPayment(trace.state, player, cost);
  if (plan === null) return { paid: false, trace };
  return { paid: true, trace: executePayment(trace, player, cost, plan) };
}

function objCounters(state: GameState, oid: ObjectId, counter: Parameters<typeof counterCount>[1]): number {
  const obj = tryObject(state, oid);
  return obj === undefined ? 0 : counterCount(obj.counters, counter);
}

function targetOidOf(target: Target | null): ObjectId | undefined {
  if (target === null) return undefined;
  if (target.kind === 'permanent' || target.kind === 'spell' || target.kind === 'card') {
    return target.oid;
  }
  return undefined;
}

function targetPlayerOf(target: Target | null): PlayerId | undefined {
  return target?.kind === 'player' ? target.player : undefined;
}

function queueExtraTurn(state: GameState, player: PlayerId): GameState {
  const existing = state.extraTurnSequence;
  const queue = existing !== undefined ? [player, ...existing.queue] : [player];
  const resume = existing !== undefined ? existing.resume : opponentOf(state.turn.active);
  return { ...state, extraTurnSequence: { queue, resume } };
}

function evaluateStepPredicate(
  pred: EffectOf<'stepConditionalAction'>['predicate'],
  trace: Trace,
  sourceOid: ObjectId,
  controller: PlayerId,
): boolean {
  const state = trace.state;
  const active = state.turn.active;
  const opp = opponentOf(controller);
  const srcObj = tryObject(state, sourceOid);

  switch (pred.kind) {
    case 'selfTapped':
      return srcObj?.tapped === true;
    case 'selfUntapped':
      return srcObj?.tapped === false;
    case 'handAtLeast': {
      const p = pred.who === 'you' ? controller : pred.who === 'opponent' ? opp : active;
      return playerOf(state, p).hand.length >= pred.count;
    }
    case 'handAtMost': {
      const p = pred.who === 'you' ? controller : pred.who === 'opponent' ? opp : active;
      return playerOf(state, p).hand.length <= pred.count;
    }
    case 'moreCardsInHandThanEachOpponent':
      return playerOf(state, controller).hand.length > playerOf(state, opp).hand.length;
    case 'controlsAtLeast': {
      const p = pred.who === 'you' ? controller : active;
      const matches = state.battlefield.filter((oid) => {
        if (controllerOf(state, oid) !== p) return false;
        if (
          pred.cardType !== undefined &&
          pred.cardType !== 'permanent' &&
          !hasCardType(state, oid, pred.cardType)
        ) {
          return false;
        }
        if (pred.subtype !== undefined && !hasSubtype(state, oid, pred.subtype)) return false;
        return true;
      });
      if (pred.distinctNames) {
        const names = new Set(matches.map((oid) => characteristicsOf(state, oid).name));
        return names.size >= pred.count;
      }
      return matches.length >= pred.count;
    }
    case 'controlsNoCreatures':
      return !state.battlefield.some(
        (oid) => controllerOf(state, oid) === controller && isCreatureObject(state, oid),
      );
    case 'controlsNoOtherPermanentsAndEmptyHand':
      return (
        playerOf(state, controller).hand.length === 0 &&
        !state.battlefield.some((oid) => oid !== sourceOid && controllerOf(state, oid) === controller)
      );
    case 'controlsEnchantedCreature':
      return state.battlefield.some(
        (oid) =>
          controllerOf(state, oid) === controller &&
          isCreatureObject(state, oid) &&
          state.battlefield.some(
            (a) => tryObject(state, a)?.attachedTo === oid && hasCardType(state, a, 'enchantment'),
          ),
      );
    case 'controlsCreatureWithGreatestPower': {
      const creatures = state.battlefield.filter((oid) => isCreatureObject(state, oid));
      if (creatures.length === 0) return false;
      const maxP = Math.max(...creatures.map((oid) => powerOf(state, oid)));
      return creatures.some((oid) => controllerOf(state, oid) === controller && powerOf(state, oid) === maxP);
    }
    case 'controlsMoreLandsThanEachOtherPlayer': {
      const activeLands = state.battlefield.filter(
        (oid) => controllerOf(state, oid) === active && hasCardType(state, oid, 'land'),
      ).length;
      const otherLands = state.battlefield.filter(
        (oid) => controllerOf(state, oid) === opponentOf(active) && hasCardType(state, oid, 'land'),
      ).length;
      return activeLands > otherLands;
    }
    case 'controlsNonblackNonland':
      return state.battlefield.some((oid) => {
        if (controllerOf(state, oid) !== active) return false;
        if (hasCardType(state, oid, 'land')) return false;
        return !characteristicsOf(state, oid).colors.includes('B');
      });
    case 'controlsBasicLandTypesAtLeast': {
      const found = new Set<string>();
      for (const oid of state.battlefield) {
        if (controllerOf(state, oid) !== active || !hasCardType(state, oid, 'land')) continue;
        for (const blt of BASIC_LAND_TYPES) {
          if (hasSubtype(state, oid, blt)) found.add(blt);
        }
      }
      return found.size >= pred.count;
    }
    case 'controlsColorsPair':
      return state.battlefield.some(
        (oid) =>
          controllerOf(state, oid) === controller &&
          (characteristicsOf(state, oid).colors.includes(pred.colorA) ||
            characteristicsOf(state, oid).colors.includes(pred.colorB)),
      );
    case 'battlefieldLandsAtLeast':
      return state.battlefield.filter((oid) => hasCardType(state, oid, 'land')).length >= pred.count;
    case 'graveyardCreaturesAtLeast':
      return (
        playerOf(state, controller).graveyard.filter((oid) => tryObject(state, oid)?.card.kind === 'creature')
          .length >= pred.count
      );
    case 'lifeAtMost': {
      if (pred.who === 'eachPlayer') {
        return playerOf(state, controller).life <= pred.amount && playerOf(state, opp).life <= pred.amount;
      }
      const p = pred.who === 'you' ? controller : active;
      return playerOf(state, p).life <= pred.amount;
    }
    case 'moreLifeThanOpponent':
      return playerOf(state, controller).life > playerOf(state, opp).life;
    case 'lifeGreaterThanStarting':
      return playerOf(state, controller).life > state.config.startingLife;
    case 'selfCountersAtLeast':
      return objCounters(state, sourceOid, pred.counter) >= pred.count;
    case 'didntPlayLandThisTurn':
      return state.turn.landsPlayed === 0;
    case 'didntCastSpellThisTurn': {
      const p = pred.who === 'you' ? controller : active;
      return (state.turn.spellsCastThisTurn?.[p] ?? 0) === 0;
    }
    case 'castSpellsThisTurnAtLeast':
      return (state.turn.spellsCastThisTurn?.[controller] ?? 0) >= pred.count;
    case 'anyPlayerLostLifeThisTurnAtLeast':
      return (
        state.turn.lifeLostThisTurn[controller] >= pred.amount ||
        state.turn.lifeLostThisTurn[opp] >= pred.amount
      );
    case 'playerOtherThanYouLostLifeThisTurn':
      return state.turn.lifeLostThisTurn[opp] > 0;
    case 'youGainedLifeThisTurn':
      return (state.turn.lifeGainedThisTurn?.[controller] ?? 0) > 0;
    case 'creatureDiedThisTurn':
      return (state.turn.battlefieldDeparturesThisTurn ?? []).some((d) => d.creature && d.died);
    case 'cardLeftYourGraveyardThisTurn':
      return state.turn.cardLeftGraveyardThisTurn?.[controller] === true;
    case 'enchantmentPutIntoGraveyardThisTurn':
      return (state.turn.battlefieldDeparturesThisTurn ?? []).some(
        (d) => d.controller === controller && d.died,
      );
    case 'descendedThisTurn':
      return state.descendedThisTurn?.includes(controller) === true;
    case 'noCreatureAttackedThisTurn':
      return (state.turn.attackedThisTurn ?? []).length === 0;
    case 'subtypeAttackedOrEnteredThisTurn':
      return (
        (state.turn.attackedThisTurn ?? []).some((entry) => hasSubtype(state, entry.oid, pred.subtype)) ||
        state.battlefield.some(
          (oid) =>
            controllerOf(state, oid) === controller &&
            tryObject(state, oid)?.enteredTurn === state.turn.number &&
            hasSubtype(state, oid, pred.subtype),
        )
      );
    case 'selfDealtDamageThisTurn':
      return (state.turn.damagedThisTurn ?? []).some((e) => e.oid === sourceOid);
    case 'selfAttackedOrBlockedThisTurn':
      return (
        (state.turn.attackedThisTurn ?? []).some((e) => e.oid === sourceOid) ||
        (state.turn.blockedPairsThisTurn ?? []).some((e) => e.blockerOid === sourceOid)
      );
    case 'isMonarch':
      return state.monarch === controller;
    case 'activePlayerHandEmptyAndSelfCountersAtLeast':
      return (
        playerOf(state, active).hand.length === 0 && objCounters(state, sourceOid, pred.counter) >= pred.count
      );
    case 'activePlayerIsOpponentAndHandAtLeast':
      return active === opp && playerOf(state, active).hand.length >= pred.count;
  }
}

function applyStepOutcome(
  outcome: EffectOf<'stepConditionalAction'>['action'],
  trace: Trace,
  sourceOid: ObjectId,
  controller: PlayerId,
  target: Target | null,
): Trace {
  const active = trace.state.turn.active;
  const opp = opponentOf(controller);

  switch (outcome.kind) {
    case 'gainLife':
      return gainLife(trace, outcome.who === 'activePlayer' ? active : controller, outcome.amount, false);
    case 'loseLife': {
      const who =
        outcome.who === 'activePlayer'
          ? active
          : outcome.who === 'targetPlayer'
            ? (targetPlayerOf(target) ?? opp)
            : controller;
      return loseLife(trace, who, outcome.amount);
    }
    case 'dealDamage': {
      const amount =
        outcome.amountSource === 'selfPower'
          ? Math.max(0, powerOf(trace.state, sourceOid))
          : (outcome.amount ?? 1);
      if (amount <= 0) return trace;
      if (outcome.to === 'you') {
        return applyDamage(trace, [
          noncombatDamage(sourceOid, controller, { kind: 'player', player: controller }, amount),
        ]);
      }
      if (outcome.to === 'activePlayer') {
        return applyDamage(trace, [
          noncombatDamage(sourceOid, controller, { kind: 'player', player: active }, amount),
        ]);
      }
      if (outcome.to === 'eachOpponent') {
        return applyDamage(trace, [
          noncombatDamage(sourceOid, controller, { kind: 'player', player: opp }, amount),
        ]);
      }
      const tOid = targetOidOf(target);
      if (tOid !== undefined && tryObject(trace.state, tOid)?.zone === 'battlefield') {
        return applyDamage(trace, [
          noncombatDamage(sourceOid, controller, { kind: 'permanent', oid: tOid }, amount),
        ]);
      }
      const tPlayer = targetPlayerOf(target) ?? opp;
      return applyDamage(trace, [
        noncombatDamage(sourceOid, controller, { kind: 'player', player: tPlayer }, amount),
      ]);
    }
    case 'draw': {
      let next = trace;
      if (outcome.alsoLoseLife !== undefined) {
        next = loseLife(next, controller, outcome.alsoLoseLife);
      }
      return drawCards(next, outcome.who === 'activePlayer' ? active : controller, outcome.amount);
    }
    case 'putCounter': {
      if (outcome.targetKind === 'self') {
        return tryObject(trace.state, sourceOid)?.zone === 'battlefield'
          ? placeCounters(trace, sourceOid, outcome.counter, outcome.amount)
          : trace;
      }
      if (outcome.targetKind === 'planeswalkerSubtype') {
        const pw = trace.state.battlefield.find(
          (oid) =>
            controllerOf(trace.state, oid) === controller &&
            hasCardType(trace.state, oid, 'planeswalker') &&
            (outcome.subtype === undefined || hasSubtype(trace.state, oid, outcome.subtype)),
        );
        return pw !== undefined ? placeCounters(trace, pw, outcome.counter, outcome.amount) : trace;
      }
      const tOid = targetOidOf(target);
      return tOid !== undefined && tryObject(trace.state, tOid)?.zone === 'battlefield'
        ? placeCounters(trace, tOid, outcome.counter, outcome.amount)
        : trace;
    }
    case 'winGame':
      return endGameWith(trace, controller, opponentOf(controller), 'spellOrAbility');
    case 'transformSelf': {
      const srcObj = tryObject(trace.state, sourceOid);
      return srcObj !== undefined ? transformSourceOf(trace, { sourceCard: srcObj.card }, sourceOid) : trace;
    }
    case 'sacrificeSelfAndExtraTurn': {
      const next =
        tryObject(trace.state, sourceOid)?.zone === 'battlefield'
          ? sacrificePermanent(trace, sourceOid, controller)
          : trace;
      return withState(next, queueExtraTurn(next.state, controller));
    }
    case 'sacrificeSelfAndDestroyAllLands': {
      let next =
        tryObject(trace.state, sourceOid)?.zone === 'battlefield'
          ? sacrificePermanent(trace, sourceOid, controller)
          : trace;
      const lands = next.state.battlefield.filter((oid) => hasCardType(next.state, oid, 'land'));
      for (const land of lands) {
        if (tryObject(next.state, land)?.zone === 'battlefield') {
          next = destroyPermanent(next, land, 'destroyEffect');
        }
      }
      return next;
    }
    case 'sacrificeSelfAndTargetOpponentDiscardsHand': {
      let next =
        tryObject(trace.state, sourceOid)?.zone === 'battlefield'
          ? sacrificePermanent(trace, sourceOid, controller)
          : trace;
      const targetP = targetPlayerOf(target) ?? opp;
      const hand = [...playerOf(next.state, targetP).hand];
      if (hand.length > 0) {
        next = discardFromHand(next, targetP, hand, null);
      }
      return next;
    }
    case 'sacrificeSelfAndReturnLinkedExiled': {
      const linked = tryObject(trace.state, sourceOid)?.linkedExile ?? [];
      let next =
        tryObject(trace.state, sourceOid)?.zone === 'battlefield'
          ? sacrificePermanent(trace, sourceOid, controller)
          : trace;
      for (const item of linked) {
        if (tryObject(next.state, item.oid)?.zone === 'exile') {
          next = moveObject(next, item.oid, 'battlefield', { controller });
        }
      }
      return next;
    }
    case 'returnFromGraveyardToHand': {
      if (outcome.scope === 'selfCard') {
        return tryObject(trace.state, sourceOid)?.zone === 'graveyard'
          ? moveObject(trace, sourceOid, 'hand')
          : trace;
      }
      const tOid = targetOidOf(target);
      return tOid !== undefined && tryObject(trace.state, tOid)?.zone === 'graveyard'
        ? moveObject(trace, tOid, 'hand')
        : trace;
    }
    case 'shuffleSelfIntoLibrary':
      return tryObject(trace.state, sourceOid)?.zone === 'battlefield'
        ? putOnLibrary(trace, sourceOid, 'top')
        : trace;
    case 'grantKeywordUntilEot':
      return tryObject(trace.state, sourceOid)?.zone === 'battlefield'
        ? grantKeywordsEot(trace, sourceOid, [sourceOid], [outcome.keyword])
        : trace;
    case 'animateSelfUntilEot':
      return tryObject(trace.state, sourceOid)?.zone === 'battlefield'
        ? animatePermanent(
            trace,
            sourceOid,
            [sourceOid],
            outcome.power,
            outcome.toughness,
            [outcome.subtype],
            'endOfTurn',
            outcome.keyword,
          )
        : trace;
    case 'createToken': {
      const who = outcome.who === 'activePlayer' ? active : controller;
      const spec: TokenSpec = {
        name: outcome.subtype,
        subtypes: [outcome.subtype],
        colors: [outcome.color],
        power: outcome.power,
        toughness: outcome.toughness,
        keywords: [],
        abilities: [],
      };
      return createToken(trace, who, spec);
    }
    case 'activePlayerSacrificesCreature': {
      const creature = trace.state.battlefield.find(
        (oid) => controllerOf(trace.state, oid) === active && isCreatureObject(trace.state, oid),
      );
      return creature !== undefined ? sacrificePermanent(trace, creature, active) : trace;
    }
    case 'gainLifeAndDistributeCountersEqualToDeaths': {
      const deaths = (trace.state.turn.battlefieldDeparturesThisTurn ?? []).filter(
        (d) => d.creature && d.died,
      ).length;
      if (deaths <= 0) return trace;
      let next = gainLife(trace, controller, deaths, false);
      const creature = next.state.battlefield.find(
        (oid) => controllerOf(next.state, oid) === controller && isCreatureObject(next.state, oid),
      );
      if (creature !== undefined) {
        next = placeCounters(next, creature, 'plusOnePlusOne', deaths);
      }
      return next;
    }
    case 'distributeCountersEqualToLifeGained': {
      const gained = trace.state.turn.lifeGainedThisTurn?.[controller] ?? 0;
      if (gained <= 0) return trace;
      const tOid =
        targetOidOf(target) ??
        trace.state.battlefield.find(
          (oid) =>
            oid !== sourceOid &&
            controllerOf(trace.state, oid) === controller &&
            isCreatureObject(trace.state, oid),
        );
      return tOid !== undefined && tryObject(trace.state, tOid)?.zone === 'battlefield'
        ? placeCounters(trace, tOid, 'plusOnePlusOne', gained)
        : trace;
    }
  }
}

export const pareto34aTriggerStepExecution = {
  stepConditionalAction: {
    recheck: 'untargeted',
    apply: (effect: EffectOf<'stepConditionalAction'>, ctx) => {
      const { trace, sourceOid, controller, target } = ctx;
      if (effect.placement === 'thenIf' && effect.fallbackAction !== undefined) {
        let next = applyStepOutcome(effect.fallbackAction, trace, sourceOid, controller, target);
        if (evaluateStepPredicate(effect.predicate, next, sourceOid, controller)) {
          next = applyStepOutcome(effect.action, next, sourceOid, controller, target);
        }
        return next;
      }
      if (effect.predicate.kind === 'controlsColorsPair' && effect.fallbackAction !== undefined) {
        const { colorA, colorB } = effect.predicate;
        const hasA = trace.state.battlefield.some(
          (oid) =>
            controllerOf(trace.state, oid) === controller &&
            characteristicsOf(trace.state, oid).colors.includes(colorA),
        );
        const hasB = trace.state.battlefield.some(
          (oid) =>
            controllerOf(trace.state, oid) === controller &&
            characteristicsOf(trace.state, oid).colors.includes(colorB),
        );
        if (hasA && hasB)
          return applyStepOutcome(effect.fallbackAction, trace, sourceOid, controller, target);
        if (hasA || hasB) return applyStepOutcome(effect.action, trace, sourceOid, controller, target);
        return trace;
      }
      if (evaluateStepPredicate(effect.predicate, trace, sourceOid, controller)) {
        return applyStepOutcome(effect.action, trace, sourceOid, controller, target);
      }
      if (effect.fallbackAction !== undefined) {
        return applyStepOutcome(effect.fallbackAction, trace, sourceOid, controller, target);
      }
      return trace;
    },
  } satisfies EffectExecution<'stepConditionalAction'>,

  stepActivePlayerAction: {
    recheck: 'untargeted',
    apply: (effect: EffectOf<'stepActivePlayerAction'>, ctx) => {
      const { trace, sourceOid, controller, target } = ctx;
      const state = trace.state;
      const active = state.turn.active;
      const opp = opponentOf(controller);

      switch (effect.mode) {
        case 'millEqualToHand':
          return millCards(trace, active, playerOf(state, active).hand.length).trace;
        case 'sacrificeChoice': {
          const candidate = state.battlefield.find((oid) => {
            if (controllerOf(state, oid) !== active) return false;
            if (effect.sacrificeFilter === 'artifactCreatureOrLand') {
              return (
                hasCardType(state, oid, 'artifact') ||
                hasCardType(state, oid, 'creature') ||
                hasCardType(state, oid, 'land')
              );
            }
            if (effect.sacrificeFilter === 'creature') return isCreatureObject(state, oid);
            if (effect.sacrificeFilter === 'nonland') return !hasCardType(state, oid, 'land');
            return true;
          });
          return candidate !== undefined ? sacrificePermanent(trace, candidate, active) : trace;
        }
        case 'destroyNonartifactCreature': {
          const tOid =
            targetOidOf(target) ??
            state.battlefield.find(
              (oid) =>
                controllerOf(state, oid) === active &&
                isCreatureObject(state, oid) &&
                !hasCardType(state, oid, 'artifact'),
            );
          return tOid !== undefined && tryObject(state, tOid)?.zone === 'battlefield'
            ? destroyPermanent(trace, tOid, 'destroyEffect', true)
            : trace;
        }
        case 'damageEqualToCount': {
          const targetP = effect.recipient === 'targetOpponent' ? (targetPlayerOf(target) ?? opp) : active;
          let count = 0;
          if (effect.countKind === 'swamps') {
            count = state.battlefield.filter(
              (oid) => controllerOf(state, oid) === targetP && hasSubtype(state, oid, 'Swamp'),
            ).length;
          } else if (effect.countKind === 'snowLands') {
            count = state.battlefield.filter(
              (oid) =>
                controllerOf(state, oid) === targetP &&
                hasCardType(state, oid, 'land') &&
                characteristicsOf(state, oid).supertypes.includes('snow'),
            ).length;
          } else if (effect.countKind === 'untappedLands') {
            count = state.battlefield.filter(
              (oid) =>
                controllerOf(state, oid) === targetP &&
                hasCardType(state, oid, 'land') &&
                tryObject(state, oid)?.tapped === false,
            ).length;
          } else if (effect.countKind === 'chosenColorNontoken') {
            const chosen = tryObject(state, sourceOid)?.chosenColors?.[0];
            count = state.battlefield.filter(
              (oid) =>
                controllerOf(state, oid) === targetP &&
                tryObject(state, oid)?.token !== true &&
                (chosen === undefined || characteristicsOf(state, oid).colors.includes(chosen)),
            ).length;
          } else if (effect.countKind === 'handDiffYouMinusOpponent') {
            count = Math.max(
              0,
              playerOf(state, controller).hand.length - playerOf(state, targetP).hand.length,
            );
          }
          return count > 0
            ? applyDamage(trace, [
                noncombatDamage(sourceOid, controller, { kind: 'player', player: targetP }, count),
              ])
            : trace;
        }
        case 'loseLifeEqualToCount': {
          const mult = effect.amount ?? 1;
          const who =
            effect.recipient === 'you' ? controller : effect.recipient === 'eachOpponent' ? opp : active;
          let count = 0;
          if (effect.countKind === 'handSize') {
            count = playerOf(state, who).hand.length * mult;
          } else if (effect.countKind === 'handDiffOpponentMinusYou') {
            count =
              Math.max(0, playerOf(state, who).hand.length - playerOf(state, controller).hand.length) * mult;
          } else if (effect.countKind === 'lifeLostThisTurn') {
            count = state.turn.lifeLostThisTurn[who] * mult;
          }
          if (count <= 0) return trace;
          let next = loseLife(trace, who, count);
          if (effect.alsoGainLife) {
            next = gainLife(next, controller, count, false);
          }
          return next;
        }
        case 'damageUnless': {
          const amt = effect.amount ?? 1;
          const players: readonly PlayerId[] =
            effect.recipient === 'eachPlayer' ? [controller, opp] : [active];
          let next = trace;
          for (const p of players) {
            let safe = false;
            if (effect.unlessKind === 'payManaOrMana') {
              if (effect.mana !== undefined) {
                const res = tryPayMana(next, p, effect.mana);
                if (res.paid) {
                  next = res.trace;
                  safe = true;
                }
              }
              if (!safe && effect.manaAlt !== undefined) {
                const res = tryPayMana(next, p, effect.manaAlt);
                if (res.paid) {
                  next = res.trace;
                  safe = true;
                }
              }
            } else if (effect.unlessKind === 'controlTwoBasicLands') {
              const basics = next.state.battlefield.filter(
                (oid) =>
                  controllerOf(next.state, oid) === p &&
                  hasCardType(next.state, oid, 'land') &&
                  characteristicsOf(next.state, oid).supertypes.includes('basic'),
              ).length;
              safe = basics >= 2;
            } else if (effect.unlessKind === 'opponentDealtDamageThisTurn') {
              safe = next.state.turn.playersDealtDamageThisTurn.includes(opponentOf(p));
            } else if (effect.unlessKind === 'handSizeThreeOrFour') {
              const hs = playerOf(next.state, p).hand.length;
              safe = hs === 3 || hs === 4;
            }
            if (!safe) {
              next = applyDamage(next, [
                noncombatDamage(sourceOid, controller, { kind: 'player', player: p }, amt),
              ]);
            }
          }
          return next;
        }
        case 'bouncePermanentUnlessPayLife': {
          const life = effect.amount ?? 2;
          if (playerOf(state, active).life > life) {
            return loseLife(trace, active, life);
          }
          const perm = state.battlefield.find((oid) => controllerOf(state, oid) === active);
          return perm !== undefined ? moveObject(trace, perm, 'hand') : trace;
        }
        case 'payManaOrLifeGainControlSelf': {
          if (tryObject(state, sourceOid)?.zone !== 'battlefield') return trace;
          if (effect.mana !== undefined) {
            const res = tryPayMana(trace, active, effect.mana);
            if (res.paid) {
              const ctrlMod: ControlEffect = {
                id: continuousEffectId(res.trace.state.nextId),
                kind: 'control',
                layer: '2',
                affects: objectFilter({ oids: [sourceOid] }),
                controller: active,
                duration: 'permanent',
                timestamp: res.trace.state.nextId,
                sourceOid,
                enabledWhile: null,
              };
              return addContinuous(res.trace, ctrlMod);
            }
          }
          return trace;
        }
        case 'addManaKeepUntilEot':
          return effect.mana !== undefined ? addManaFromCost(trace, active, sourceOid, effect.mana) : trace;
        case 'loseLifeAndPutCounterOnTarget': {
          let next = loseLife(trace, active, effect.amount ?? 1);
          const tOid = targetOidOf(target);
          if (tOid !== undefined && tryObject(next.state, tOid)?.zone === 'battlefield') {
            next = placeCounters(next, tOid, effect.counter ?? 'minusOneMinusOne', 1);
          }
          return next;
        }
        case 'putCounterOnTargetCreature': {
          const tOid = targetOidOf(target);
          return tOid !== undefined && tryObject(state, tOid)?.zone === 'battlefield'
            ? placeCounters(trace, tOid, effect.counter ?? 'plusOnePlusOne', 1)
            : trace;
        }
        case 'bounceCreaturesPowerGreaterThanHand': {
          const handSize = playerOf(state, active).hand.length;
          const toBounce = state.battlefield.filter(
            (oid) =>
              controllerOf(state, oid) === active &&
              isCreatureObject(state, oid) &&
              powerOf(state, oid) > handSize,
          );
          let next = trace;
          for (const oid of toBounce) {
            if (tryObject(next.state, oid)?.zone === 'battlefield') {
              next = moveObject(next, oid, 'hand');
            }
          }
          return next;
        }
        case 'tapSubtypeLandsAndDamage': {
          const sub = effect.subtype ?? 'Island';
          const untapped = state.battlefield.filter(
            (oid) =>
              controllerOf(state, oid) === active &&
              hasSubtype(state, oid, sub) &&
              tryObject(state, oid)?.tapped === false,
          );
          let next = trace;
          for (const oid of untapped) {
            next = tapObject(next, oid);
          }
          if (untapped.length > 0) {
            next = applyDamage(next, [
              noncombatDamage(sourceOid, controller, { kind: 'player', player: active }, untapped.length),
            ]);
          }
          return next;
        }
        case 'eachOpponentLosesLifeUnlessDiscards': {
          const isMon = effect.monarchEnhanced === true && state.monarch === controller;
          const lifeAmt = isMon ? (effect.amount ?? 3) * 2 : (effect.amount ?? 3);
          const discAmt = isMon ? (effect.secondaryAmount ?? 1) * 2 : (effect.secondaryAmount ?? 1);
          const oppHand = playerOf(state, opp).hand;
          if (oppHand.length >= discAmt) {
            return discardFromHand(trace, opp, oppHand.slice(0, discAmt), null);
          }
          return loseLife(trace, opp, lifeAmt);
        }
        case 'activePlayerCreatesAttackingToken': {
          const spec: TokenSpec = {
            name: effect.subtype ?? 'Goblin',
            subtypes: [effect.subtype ?? 'Goblin'],
            colors: [effect.color ?? 'R'],
            power: effect.power ?? 1,
            toughness: effect.toughness ?? 1,
            keywords: [],
            abilities: [],
          };
          return createToken(trace, active, spec);
        }
        case 'drawAdditionalWithSpellTax':
          return drawCards(trace, active, 1);
        case 'targetOpponentGainsControlSelf': {
          if (tryObject(state, sourceOid)?.zone !== 'battlefield') return trace;
          const targetP = targetPlayerOf(target) ?? opp;
          const ctrlMod: ControlEffect = {
            id: continuousEffectId(state.nextId),
            kind: 'control',
            layer: '2',
            affects: objectFilter({ oids: [sourceOid] }),
            controller: targetP,
            duration: 'permanent',
            timestamp: state.nextId,
            sourceOid,
            enabledWhile: null,
          };
          return addContinuous(trace, ctrlMod);
        }
      }
    },
  } satisfies EffectExecution<'stepActivePlayerAction'>,

  stepOptionalCostAction: {
    recheck: 'untargeted',
    apply: (effect: EffectOf<'stepOptionalCostAction'>, ctx) => {
      const { trace, sourceOid, controller, target } = ctx;
      const opp = opponentOf(controller);
      let next = trace;
      let paid = false;
      let xPaid = 0;
      let discardedCardTypes = 0;

      switch (effect.costKind) {
        case 'payMana': {
          const lifeReq = effect.life ?? 0;
          const exReq = effect.amount ?? 0;
          const gy = playerOf(next.state, controller).graveyard;
          if (playerOf(next.state, controller).life > lifeReq && gy.length >= exReq) {
            if (effect.mana !== undefined) {
              const res = tryPayMana(next, controller, effect.mana);
              if (res.paid) {
                next = res.trace;
                if (lifeReq > 0) next = loseLife(next, controller, lifeReq);
                for (let i = 0; i < exReq; i += 1) {
                  const cid = playerOf(next.state, controller).graveyard[0];
                  if (cid !== undefined) next = moveObject(next, cid, 'exile');
                }
                paid = true;
              }
            }
          }
          break;
        }
        case 'payEnergy': {
          const req = effect.amount ?? 1;
          const energy = playerOf(next.state, controller).energy ?? 0;
          if (energy >= req) {
            next = withState(
              next,
              updatePlayer(next.state, controller, (p) => ({ ...p, energy: (p.energy ?? 0) - req })),
            );
            paid = true;
          }
          break;
        }
        case 'removeCounterFromSelf': {
          const c = effect.counter ?? 'charge';
          const req = effect.amount ?? 1;
          if (objCounters(next.state, sourceOid, c) >= req) {
            next = removeCounters(next, sourceOid, c, req).trace;
            paid = true;
          }
          break;
        }
        case 'sacrifice': {
          let cand: ObjectId | undefined;
          if (effect.sacrificeFilter === 'self') {
            cand = tryObject(next.state, sourceOid)?.zone === 'battlefield' ? sourceOid : undefined;
          } else {
            cand = next.state.battlefield.find((oid) => {
              if (controllerOf(next.state, oid) !== controller) return false;
              if (effect.sacrificeFilter === 'otherCreature') {
                return oid !== sourceOid && isCreatureObject(next.state, oid);
              }
              if (effect.sacrificeFilter === 'nonartifactCreature') {
                return isCreatureObject(next.state, oid) && !hasCardType(next.state, oid, 'artifact');
              }
              if (effect.sacrificeFilter === 'artifact') return hasCardType(next.state, oid, 'artifact');
              if (effect.sacrificeFilter === 'artifactEnchantmentOrToken') {
                return (
                  hasCardType(next.state, oid, 'artifact') ||
                  hasCardType(next.state, oid, 'enchantment') ||
                  tryObject(next.state, oid)?.token === true
                );
              }
              return isCreatureObject(next.state, oid);
            });
          }
          if (cand !== undefined) {
            next = sacrificePermanent(next, cand, controller);
            paid = true;
          }
          break;
        }
        case 'exileFromGraveyard': {
          const req = effect.amount ?? 1;
          const pools = effect.anyGraveyard
            ? [...playerOf(next.state, controller).graveyard, ...playerOf(next.state, opp).graveyard]
            : [...playerOf(next.state, controller).graveyard];
          const matching = pools.filter((oid) => {
            const card = tryObject(next.state, oid)?.card;
            if (card === undefined) return false;
            if (effect.graveyardFilter === 'land') return card.kind === 'land';
            if (effect.graveyardFilter === 'creature') return card.kind === 'creature';
            return true;
          });
          if (matching.length >= req) {
            for (let i = 0; i < req; i += 1) {
              next = moveObject(next, matching[i]!, 'exile');
            }
            paid = true;
          }
          break;
        }
        case 'blight': {
          const req = effect.amount ?? 1;
          const cand = next.state.battlefield.find(
            (oid) => controllerOf(next.state, oid) === controller && isCreatureObject(next.state, oid),
          );
          if (cand !== undefined) {
            next = placeCounters(next, cand, 'minusOneMinusOne', req);
            paid = true;
          }
          break;
        }
        case 'tapUntapped': {
          const req = effect.amount ?? 2;
          const cands = next.state.battlefield.filter(
            (oid) =>
              controllerOf(next.state, oid) === controller &&
              tryObject(next.state, oid)?.tapped === false &&
              (isCreatureObject(next.state, oid) || hasSubtype(next.state, oid, 'Treasure')),
          );
          if (cands.length >= req) {
            for (let i = 0; i < req; i += 1) next = tapObject(next, cands[i]!);
            paid = true;
          }
          break;
        }
        case 'discardCard': {
          const cid = playerOf(next.state, controller).hand[0];
          if (cid !== undefined) {
            discardedCardTypes = 1;
            next = discardFromHand(next, controller, [cid], null);
            paid = true;
          }
          break;
        }
        case 'opponentMayExileFromGraveyard': {
          const oppGy = playerOf(next.state, opp).graveyard[0];
          if (oppGy !== undefined) {
            next = moveObject(next, oppGy, 'exile');
            paid = true;
          }
          break;
        }
        case 'exileTargetArtifactOrEnchantment': {
          const tOid = targetOidOf(target);
          if (tOid !== undefined && tryObject(next.state, tOid)?.zone === 'battlefield') {
            next = moveObject(next, tOid, 'exile');
            paid = true;
          }
          break;
        }
        case 'gainControlTargetPermanentUntilEot': {
          const tOid = targetOidOf(target);
          if (tOid !== undefined && tryObject(next.state, tOid)?.zone === 'battlefield') {
            const ctrlMod: ControlEffect = {
              id: continuousEffectId(next.state.nextId),
              kind: 'control',
              layer: '2',
              affects: objectFilter({ oids: [tOid] }),
              controller,
              duration: 'endOfTurn',
              timestamp: next.state.nextId,
              sourceOid,
              enabledWhile: null,
            };
            next = addContinuous(next, ctrlMod);
            paid = true;
          }
          break;
        }
        case 'payXLifeOpponentsDealtCombatDamage': {
          const damaged = (next.state.turn.combatDamageCreaturesByPlayerThisTurn ?? []).some(
            (e) => e.recipient === opp,
          )
            ? 1
            : 0;
          if (damaged > 0 && playerOf(next.state, controller).life > damaged) {
            next = loseLife(next, controller, damaged);
            xPaid = damaged;
            paid = true;
          }
          break;
        }
        case 'payXManaLifeGainedThisTurn': {
          const maxX = next.state.turn.lifeGainedThisTurn?.[controller] ?? 0;
          const pool = playerOf(next.state, controller).pool;
          const totalPool = pool.W + pool.U + pool.B + pool.R + pool.G + pool.C;
          const pay = Math.min(maxX, totalPool);
          if (pay > 0) {
            const res = tryPayMana(next, controller, {
              W: 0,
              U: 0,
              B: 0,
              R: 0,
              G: 0,
              generic: pay,
              hasX: false,
            });
            if (res.paid) {
              next = res.trace;
              xPaid = pay;
              paid = true;
            }
          }
          break;
        }
      }

      if (paid) {
        switch (effect.ifDoKind) {
          case 'none':
            return next;
          case 'transformSelf': {
            const srcObj = tryObject(next.state, sourceOid);
            return srcObj !== undefined
              ? transformSourceOf(next, { sourceCard: srcObj.card }, sourceOid)
              : next;
          }
          case 'gainLife':
            return gainLife(next, controller, effect.outcomeAmount ?? 1, false);
          case 'putCounterSelf':
            return tryObject(next.state, sourceOid)?.zone === 'battlefield'
              ? placeCounters(
                  next,
                  sourceOid,
                  effect.outcomeCounter ?? 'plusOnePlusOne',
                  effect.outcomeAmount ?? 1,
                )
              : next;
          case 'putCounterTarget': {
            const tOid = targetOidOf(target);
            return tOid !== undefined && tryObject(next.state, tOid)?.zone === 'battlefield'
              ? placeCounters(
                  next,
                  tOid,
                  effect.outcomeCounter ?? 'plusOnePlusOne',
                  effect.outcomeAmount ?? 1,
                )
              : next;
          }
          case 'supportN': {
            const cands = next.state.battlefield
              .filter((oid) => oid !== sourceOid && isCreatureObject(next.state, oid))
              .slice(0, effect.outcomeAmount ?? 2);
            for (const oid of cands) next = placeCounters(next, oid, 'plusOnePlusOne', 1);
            return next;
          }
          case 'dealDamageFixed':
          case 'dealDamageShrines':
          case 'dealDamageDiscardedCardTypes': {
            const amt =
              effect.ifDoKind === 'dealDamageShrines'
                ? next.state.battlefield.filter(
                    (oid) =>
                      controllerOf(next.state, oid) === controller && hasSubtype(next.state, oid, 'Shrine'),
                  ).length
                : effect.ifDoKind === 'dealDamageDiscardedCardTypes'
                  ? discardedCardTypes
                  : (effect.outcomeAmount ?? 2);
            if (amt <= 0) return next;
            const tOid = targetOidOf(target);
            if (tOid !== undefined && tryObject(next.state, tOid)?.zone === 'battlefield') {
              return applyDamage(next, [
                noncombatDamage(sourceOid, controller, { kind: 'permanent', oid: tOid }, amt),
              ]);
            }
            return applyDamage(next, [
              noncombatDamage(
                sourceOid,
                controller,
                { kind: 'player', player: targetPlayerOf(target) ?? opp },
                amt,
              ),
            ]);
          }
          case 'destroyCreatureToughnessAtMostShrines': {
            const shrines = next.state.battlefield.filter(
              (oid) => controllerOf(next.state, oid) === controller && hasSubtype(next.state, oid, 'Shrine'),
            ).length;
            const tOid =
              targetOidOf(target) ??
              next.state.battlefield.find(
                (oid) => isCreatureObject(next.state, oid) && toughnessOf(next.state, oid) <= shrines,
              );
            return tOid !== undefined &&
              tryObject(next.state, tOid)?.zone === 'battlefield' &&
              toughnessOf(next.state, tOid) <= shrines
              ? destroyPermanent(next, tOid, 'destroyEffect')
              : next;
          }
          case 'returnGraveyardCreatureMaxPower': {
            const maxP = effect.outcomeAmount ?? 2;
            const tOid =
              targetOidOf(target) ??
              playerOf(next.state, controller).graveyard.find((oid) => {
                const c = tryObject(next.state, oid)?.card;
                return c !== undefined && c.kind === 'creature' && (c.power ?? 0) <= maxP;
              });
            return tOid !== undefined && tryObject(next.state, tOid)?.zone === 'graveyard'
              ? moveObject(next, tOid, 'battlefield', { controller })
              : next;
          }
          case 'returnLinkedExiledToBattlefield': {
            const item = (tryObject(next.state, sourceOid)?.linkedExile ?? []).find(
              (e) => tryObject(next.state, e.oid)?.zone === 'exile',
            );
            return item !== undefined ? moveObject(next, item.oid, 'battlefield', { controller }) : next;
          }
          case 'grantKeywordTargetUntilEot': {
            const tOid = targetOidOf(target);
            return tOid !== undefined && tryObject(next.state, tOid)?.zone === 'battlefield'
              ? grantKeywordsEot(next, sourceOid, [tOid], [effect.outcomeKeyword ?? 'haste'])
              : next;
          }
          case 'drawFixed':
            return drawCards(next, controller, effect.outcomeAmount ?? 1);
          case 'drawX':
            return xPaid > 0 ? drawCards(next, controller, xPaid) : next;
          case 'putCounterSelfAndImpulseExile': {
            if (tryObject(next.state, sourceOid)?.zone === 'battlefield') {
              next = placeCounters(next, sourceOid, effect.outcomeCounter ?? 'plusOnePlusOne', 1);
            }
            const top = playerOf(next.state, controller).library[0];
            if (top !== undefined) {
              next = moveObject(next, top, 'exile');
              next = grantExileCastsThisTurn(next, controller, [top]);
            }
            return next;
          }
          case 'searchBasicLandToHandSkipDraw': {
            const lib = playerOf(next.state, controller).library;
            const land = lib.find((oid) => {
              const c = tryObject(next.state, oid)?.card;
              return c !== undefined && c.kind === 'land' && c.supertypes?.includes('basic') === true;
            });
            if (land !== undefined) next = moveObject(next, land, 'hand');
            return next;
          }
          case 'searchSubtypeToHand': {
            const sub = effect.outcomeSubtype ?? 'Demon';
            const lib = playerOf(next.state, controller).library;
            const card = lib.find((oid) => tryObject(next.state, oid)?.card.subtypes?.includes(sub) === true);
            return card !== undefined ? moveObject(next, card, 'hand') : next;
          }
          case 'untapAndHasteTarget': {
            const tOid = targetOidOf(target);
            if (tOid !== undefined && tryObject(next.state, tOid)?.zone === 'battlefield') {
              next = untapObject(next, tOid);
              next = grantKeywordsEot(next, sourceOid, [tOid], ['haste']);
            }
            return next;
          }
          case 'opponentGainsControlSelf': {
            if (tryObject(next.state, sourceOid)?.zone !== 'battlefield') return next;
            const ctrlMod: ControlEffect = {
              id: continuousEffectId(next.state.nextId),
              kind: 'control',
              layer: '2',
              affects: objectFilter({ oids: [sourceOid] }),
              controller: opp,
              duration: 'permanent',
              timestamp: next.state.nextId,
              sourceOid,
              enabledWhile: null,
            };
            return addContinuous(next, ctrlMod);
          }
        }
      }

      switch (effect.ifDontKind) {
        case 'tapSelf':
          return tryObject(next.state, sourceOid)?.zone === 'battlefield' ? tapObject(next, sourceOid) : next;
        case 'tapSelfAndDamageYou': {
          if (tryObject(next.state, sourceOid)?.zone === 'battlefield') {
            next = tapObject(next, sourceOid);
          }
          return applyDamage(next, [
            noncombatDamage(
              sourceOid,
              controller,
              { kind: 'player', player: controller },
              effect.outcomeAmount ?? 2,
            ),
          ]);
        }
        case 'loseLife':
          return loseLife(next, controller, effect.outcomeAmount ?? 3);
        case 'sacrificeSelf':
          return tryObject(next.state, sourceOid)?.zone === 'battlefield'
            ? sacrificePermanent(next, sourceOid, controller)
            : next;
        case 'mayDraw':
          return drawCards(next, controller, 1);
        case undefined:
          return next;
      }
    },
  } satisfies EffectExecution<'stepOptionalCostAction'>,

  stepBoardAndResourceAction: {
    recheck: 'untargeted',
    apply: (effect: EffectOf<'stepBoardAndResourceAction'>, ctx) => {
      const { trace, sourceOid, controller, target } = ctx;
      const state = trace.state;
      const opp = opponentOf(controller);

      switch (effect.mode) {
        case 'addManaForCount': {
          let count = 0;
          if (effect.countKind === 'subtype') {
            const sub = effect.subtype ?? 'Shrine';
            count = state.battlefield.filter(
              (oid) => controllerOf(state, oid) === controller && hasSubtype(state, oid, sub),
            ).length;
          } else if (effect.countKind === 'creaturesPower4OrGreater') {
            count = state.battlefield.filter(
              (oid) =>
                controllerOf(state, oid) === controller &&
                isCreatureObject(state, oid) &&
                powerOf(state, oid) >= 4,
            ).length;
          } else if (effect.countKind === 'opponentsLostLifeThisTurn') {
            count = state.turn.lifeLostThisTurn[opp] > 0 ? 1 : 0;
          } else if (effect.countKind === 'opponentSubtype') {
            const sub = effect.subtype ?? 'Island';
            count = state.battlefield.filter(
              (oid) => controllerOf(state, oid) === opp && hasSubtype(state, oid, sub),
            ).length;
          }
          if (count <= 0) return trace;
          const recipient = effect.countKind === 'opponentsLostLifeThisTurn' ? state.turn.active : controller;
          if (effect.anyOneColor) {
            return addManaToPool(trace, recipient, sourceOid, 'G', count);
          }
          let next = trace;
          for (let i = 0; i < count; i += 1) {
            if (effect.mana !== undefined) next = addManaFromCost(next, recipient, sourceOid, effect.mana);
          }
          return next;
        }
        case 'addRestrictedMana':
          return effect.mana !== undefined
            ? addManaFromCost(trace, controller, sourceOid, effect.mana)
            : trace;
        case 'scalingDiscard': {
          const sub = effect.subtype ?? 'Shrine';
          const count = state.battlefield.filter(
            (oid) => controllerOf(state, oid) === controller && hasSubtype(state, oid, sub),
          ).length;
          const targetP = targetPlayerOf(target) ?? opp;
          const hand = playerOf(state, targetP).hand.slice(0, count);
          return hand.length > 0 ? discardFromHand(trace, targetP, hand, null) : trace;
        }
        case 'scalingDrain': {
          const sub = effect.subtype ?? 'Shrine';
          const count = state.battlefield.filter(
            (oid) => controllerOf(state, oid) === controller && hasSubtype(state, oid, sub),
          ).length;
          if (count <= 0) return trace;
          let next = loseLife(trace, opp, count);
          next = gainLife(next, controller, count, false);
          return next;
        }
        case 'scalingDrawThenDiscard': {
          const sub = effect.subtype ?? 'Shrine';
          const count = state.battlefield.filter(
            (oid) => controllerOf(state, oid) === controller && hasSubtype(state, oid, sub),
          ).length;
          let next = count > 0 ? drawCards(trace, controller, count) : trace;
          const cid = playerOf(next.state, controller).hand[0];
          if (cid !== undefined) next = discardFromHand(next, controller, [cid], null);
          return next;
        }
        case 'putCounterEachControlledCreatureAndUntap': {
          const creatures = state.battlefield.filter(
            (oid) => controllerOf(state, oid) === controller && isCreatureObject(state, oid),
          );
          let next = trace;
          for (const oid of creatures) {
            next = placeCounters(next, oid, effect.counter ?? 'plusOnePlusOne', 1);
            next = untapObject(next, oid);
          }
          return next;
        }
        case 'putCounterForCreaturesDiedThisTurn': {
          const count = (state.turn.battlefieldDeparturesThisTurn ?? []).filter(
            (d) => d.creature && d.died && d.controller === controller,
          ).length;
          if (count <= 0) return trace;
          if (effect.onEachControlled) {
            let next = trace;
            for (const oid of state.battlefield) {
              if (controllerOf(next.state, oid) === controller && isCreatureObject(next.state, oid)) {
                next = placeCounters(next, oid, effect.counter ?? 'plusOnePlusOne', count);
              }
            }
            return next;
          }
          return tryObject(state, sourceOid)?.zone === 'battlefield'
            ? placeCounters(trace, sourceOid, effect.counter ?? 'plusOnePlusOne', count)
            : trace;
        }
        case 'putCounterSelfThenDrawPerCounter': {
          const c = effect.counter ?? 'charge';
          const next =
            tryObject(state, sourceOid)?.zone === 'battlefield'
              ? placeCounters(trace, sourceOid, c, 1)
              : trace;
          const total = objCounters(next.state, sourceOid, c);
          return total > 0 ? drawCards(next, controller, total) : next;
        }
        case 'putCountersTargetEqualLifeGainedPlusOne': {
          const tOid = targetOidOf(target);
          if (tOid === undefined || tryObject(state, tOid)?.zone !== 'battlefield') return trace;
          const x = 1 + (state.turn.lifeGainedThisTurn?.[controller] ?? 0);
          return placeCounters(trace, tOid, effect.counter ?? 'plusOnePlusOne', x);
        }
        case 'putCountersTargetAndOpponentTarget': {
          const amt = effect.amount ?? 3;
          let next = trace;
          const own =
            targetOidOf(target) ??
            state.battlefield.find(
              (oid) => controllerOf(state, oid) === controller && isCreatureObject(state, oid),
            );
          if (own !== undefined && tryObject(next.state, own)?.zone === 'battlefield') {
            next = placeCounters(next, own, effect.counter ?? 'plusOnePlusOne', amt);
          }
          const oppCreature = state.battlefield.find(
            (oid) => controllerOf(next.state, oid) === opp && isCreatureObject(next.state, oid),
          );
          if (oppCreature !== undefined) {
            next = placeCounters(next, oppCreature, effect.counter ?? 'plusOnePlusOne', amt);
          }
          return next;
        }
        case 'putCounterTargetAndMaybeTransform': {
          const tOid = targetOidOf(target);
          if (tOid === undefined || tryObject(state, tOid)?.zone !== 'battlefield') return trace;
          let next = placeCounters(trace, tOid, 'plusOnePlusOne', 1);
          if (objCounters(next.state, tOid, 'plusOnePlusOne') >= (effect.amount ?? 3)) {
            const srcObj = tryObject(next.state, sourceOid);
            if (srcObj !== undefined) next = transformSourceOf(next, { sourceCard: srcObj.card }, sourceOid);
          }
          return next;
        }
        case 'distributeCountersAndMonarchDouble': {
          const amt = effect.amount ?? 2;
          let next = trace;
          const tOid =
            targetOidOf(target) ??
            state.battlefield.find(
              (oid) => controllerOf(state, oid) === controller && isCreatureObject(state, oid),
            );
          if (tOid !== undefined && tryObject(next.state, tOid)?.zone === 'battlefield') {
            next = placeCounters(next, tOid, 'plusOnePlusOne', amt);
          }
          if (next.state.monarch === controller) {
            for (const oid of next.state.battlefield) {
              if (controllerOf(next.state, oid) === controller && isCreatureObject(next.state, oid)) {
                const cur = objCounters(next.state, oid, 'plusOnePlusOne');
                if (cur > 0) next = placeCounters(next, oid, 'plusOnePlusOne', cur);
              }
            }
          }
          return next;
        }
        case 'moveAnyNumberCountersFromSelf': {
          const c = effect.counter ?? 'plusOnePlusOne';
          const count = objCounters(state, sourceOid, c);
          if (count <= 0) return trace;
          const dest = state.battlefield.find(
            (oid) =>
              oid !== sourceOid && controllerOf(state, oid) === controller && isCreatureObject(state, oid),
          );
          if (dest === undefined) return trace;
          let next = removeCounters(trace, sourceOid, c, count).trace;
          next = placeCounters(next, dest, c, count);
          return next;
        }
        case 'pumpSubtypesAndDebuffOpponents': {
          let next = trace;
          const tOid = targetOidOf(target);
          if (tOid !== undefined && tryObject(state, tOid)?.zone === 'battlefield') {
            next = addPtModEot(next, sourceOid, [tOid], effect.power ?? 2, effect.toughness ?? 2);
          } else {
            const subs = effect.subtypes ?? (effect.subtype ? [effect.subtype] : []);
            const own = state.battlefield.filter(
              (oid) =>
                oid !== sourceOid &&
                controllerOf(state, oid) === controller &&
                isCreatureObject(state, oid) &&
                (subs.length === 0 || subs.some((s) => hasSubtype(state, oid, s))),
            );
            next = addPtModEot(next, sourceOid, own, effect.power ?? 2, effect.toughness ?? 2);
          }
          if (effect.oppPower !== undefined || effect.oppToughness !== undefined) {
            const oppC = next.state.battlefield.filter(
              (oid) => controllerOf(next.state, oid) === opp && isCreatureObject(next.state, oid),
            );
            next = addPtModEot(next, sourceOid, oppC, effect.oppPower ?? -1, effect.oppToughness ?? -1);
          }
          return next;
        }
        case 'animateOtherSubtypeUntilEot': {
          const sub = effect.subtype ?? 'Clue';
          const added = effect.subtypes?.[0] ?? 'Plant';
          const oids = state.battlefield.filter(
            (oid) =>
              oid !== sourceOid && controllerOf(state, oid) === controller && hasSubtype(state, oid, sub),
          );
          return animatePermanent(
            trace,
            sourceOid,
            oids,
            effect.power ?? 6,
            effect.toughness ?? 6,
            [added],
            'endOfTurn',
          );
        }
        case 'animateTargetArtifactWithCounters': {
          const tOid = targetOidOf(target);
          if (tOid === undefined || tryObject(state, tOid)?.zone !== 'battlefield') return trace;
          let next = animatePermanent(trace, sourceOid, [tOid], 0, 0, [], 'permanent');
          next = placeCounters(next, tOid, 'plusOnePlusOne', effect.amount ?? 4);
          return next;
        }
        case 'attachAllOwnedToTarget': {
          const tOid = targetOidOf(target);
          if (tOid === undefined || tryObject(state, tOid)?.zone !== 'battlefield') return trace;
          let next = trace;
          for (const oid of state.battlefield) {
            if (oid === tOid || controllerOf(next.state, oid) !== controller) continue;
            const isEquip = hasSubtype(next.state, oid, 'Equipment');
            const isAura = effect.attachKind === 'aurasAndEquipment' && hasSubtype(next.state, oid, 'Aura');
            if (!isEquip && !isAura) continue;
            const obj = tryObject(next.state, oid);
            if (obj === undefined) continue;
            next = withState(next, putObject(next.state, { ...obj, attachedTo: tOid }));
          }
          return next;
        }
        case 'flickerTarget': {
          const tOid = targetOidOf(target);
          if (tOid === undefined || tryObject(state, tOid)?.zone !== 'battlefield') return trace;
          const owner = tryObject(state, tOid)?.owner ?? controller;
          let next = moveObject(trace, tOid, 'exile');
          next = moveObject(next, tOid, 'battlefield', { controller: owner });
          return next;
        }
        case 'returnFromGraveyardFiltered': {
          const dest = effect.destination ?? 'hand';
          const gy = playerOf(state, controller).graveyard;
          const maxCount = effect.amount ?? 1;
          const subs = effect.subtypes ?? [];
          const matching = gy
            .filter((oid) => {
              const card = tryObject(state, oid)?.card;
              if (card === undefined) return false;
              if (subs.length > 0) {
                return (
                  subs.some((s) => card.subtypes?.includes(s) === true) ||
                  (subs.includes('land') && card.kind === 'land')
                );
              }
              if (effect.power !== undefined) {
                return card.kind === 'creature' && (card.power ?? 0) <= effect.power;
              }
              return card.kind === 'creature';
            })
            .slice(0, maxCount);
          let next = trace;
          for (const oid of matching) {
            next = moveObject(next, oid, dest, dest === 'battlefield' ? { controller } : undefined);
            if (dest === 'battlefield' && effect.counter !== undefined) {
              next = placeCounters(next, oid, effect.counter, 1);
            }
          }
          return next;
        }
        case 'returnLinkedExiledToHand': {
          const linked = (tryObject(state, sourceOid)?.linkedExile ?? []).filter(
            (e) => tryObject(state, e.oid)?.zone === 'exile',
          );
          const toReturn = effect.all ? linked : linked.slice(0, 1);
          let next = trace;
          for (const item of toReturn) {
            next = moveObject(next, item.oid, 'hand');
          }
          if (effect.alsoDraw) next = drawCards(next, controller, 1);
          return next;
        }
        case 'millAndDrawForLands': {
          const targetP = targetPlayerOf(target) ?? opp;
          const { trace: afterMill, milled } = millCards(trace, targetP, effect.amount ?? 3);
          const lands = milled.filter((oid) => tryObject(afterMill.state, oid)?.card.kind === 'land').length;
          return lands > 0 ? drawCards(afterMill, controller, lands) : afterMill;
        }
        case 'dealDamageEqualToSelfCounters': {
          const amt = objCounters(state, sourceOid, effect.counter ?? 'plusOnePlusOne');
          if (amt <= 0) return trace;
          const tOid = targetOidOf(target);
          if (tOid !== undefined && tryObject(state, tOid)?.zone === 'battlefield') {
            return applyDamage(trace, [
              noncombatDamage(sourceOid, controller, { kind: 'permanent', oid: tOid }, amt),
            ]);
          }
          return applyDamage(trace, [
            noncombatDamage(
              sourceOid,
              controller,
              { kind: 'player', player: targetPlayerOf(target) ?? opp },
              amt,
            ),
          ]);
        }
        case 'mayDealFixedDamage': {
          const amt = effect.amount ?? 1;
          const tOid = targetOidOf(target);
          if (tOid !== undefined && tryObject(state, tOid)?.zone === 'battlefield') {
            return applyDamage(trace, [
              noncombatDamage(sourceOid, controller, { kind: 'permanent', oid: tOid }, amt),
            ]);
          }
          return applyDamage(trace, [
            noncombatDamage(
              sourceOid,
              controller,
              { kind: 'player', player: targetPlayerOf(target) ?? opp },
              amt,
            ),
          ]);
        }
        case 'destroyLowestManaValue': {
          const nonlands = state.battlefield.filter((oid) => !hasCardType(state, oid, 'land'));
          if (nonlands.length === 0) return trace;
          let best = nonlands[0]!;
          let bestMv = cardManaValue(tryObject(state, best)!.card);
          for (const oid of nonlands.slice(1)) {
            const mv = cardManaValue(tryObject(state, oid)!.card);
            if (mv < bestMv) {
              best = oid;
              bestMv = mv;
            }
          }
          return destroyPermanent(trace, best, 'destroyEffect');
        }
        case 'damageLeastToughness': {
          const creatures = state.battlefield.filter((oid) => isCreatureObject(state, oid));
          if (creatures.length === 0) return trace;
          let best = creatures[0]!;
          let bestT = toughnessOf(state, best);
          for (const oid of creatures.slice(1)) {
            const t = toughnessOf(state, oid);
            if (t < bestT) {
              best = oid;
              bestT = t;
            }
          }
          return applyDamage(trace, [
            noncombatDamage(sourceOid, controller, { kind: 'permanent', oid: best }, effect.amount ?? 2),
          ]);
        }
        case 'millAndMaybePayToHand': {
          const { trace: afterMill, milled } = millCards(trace, controller, effect.amount ?? 3);
          if (milled.length === 0) return afterMill;
          const lifeReq = effect.life ?? 3;
          if (effect.mana !== undefined && playerOf(afterMill.state, controller).life > lifeReq) {
            const res = tryPayMana(afterMill, controller, effect.mana);
            if (res.paid) {
              let next = loseLife(res.trace, controller, lifeReq);
              next = moveObject(next, milled[0]!, 'hand');
              return next;
            }
          }
          return afterMill;
        }
        case 'randomGraveyardToBattlefieldOrHand': {
          const gy = playerOf(state, controller).graveyard;
          if (gy.length === 0) return trace;
          const [idx, nextRng] = nextBelow(state.rng, gy.length);
          let next = withState(trace, { ...state, rng: nextRng });
          const chosen = gy[idx]!;
          const isCreature = tryObject(next.state, chosen)?.card.kind === 'creature';
          next = moveObject(
            next,
            chosen,
            isCreature ? 'battlefield' : 'hand',
            isCreature ? { controller } : undefined,
          );
          return next;
        }
        case 'lookTopOpponentLibraryMayBottom':
          return trace;
        case 'combatForceAndPrevent':
          return trace;
        case 'destroyUntappedDidntAttack': {
          const attacked = new Set((state.turn.attackedThisTurn ?? []).map((e) => e.oid));
          const victims = state.battlefield.filter(
            (oid) =>
              isCreatureObject(state, oid) && tryObject(state, oid)?.tapped === false && !attacked.has(oid),
          );
          let next = trace;
          for (const oid of victims) {
            if (tryObject(next.state, oid)?.zone === 'battlefield') {
              next = destroyPermanent(next, oid, 'destroyEffect');
            }
          }
          return next;
        }
      }
    },
  } satisfies EffectExecution<'stepBoardAndResourceAction'>,

  delayedStepTriggerAction: {
    recheck: 'untargeted',
    apply: (effect: EffectOf<'delayedStepTriggerAction'>, ctx) => {
      const { trace, sourceOid, controller, target } = ctx;
      switch (effect.mode) {
        case 'extraTurnThenLoseAtEndStep': {
          const existingLose = trace.state.delayedLoseGameRules ?? [];
          return withState(trace, {
            ...queueExtraTurn(trace.state, controller),
            delayedLoseGameRules: [
              ...existingLose,
              {
                player: controller,
                timing: 'yourNextEndStep',
                createdTurn: trace.state.turn.number,
              },
            ],
          });
        }
        case 'exileGraveyardAtNextEndStep': {
          const count = effect.amount ?? 7;
          const gy = playerOf(trace.state, controller).graveyard.slice(0, count);
          let next = trace;
          for (const oid of gy) {
            next = moveObject(next, oid, 'exile');
          }
          return next;
        }
        case 'exileTargetReturnAtNextEndStep': {
          const tOid = targetOidOf(target);
          if (tOid === undefined || tryObject(trace.state, tOid)?.zone !== 'battlefield') return trace;
          const srcObj = tryObject(trace.state, sourceOid);
          if (srcObj === undefined) return trace;
          const afterExile = moveObject(trace, tOid, 'exile');
          const exiled = tryObject(afterExile.state, tOid);
          if (exiled === undefined) return afterExile;
          const existing = afterExile.state.delayedZoneChanges ?? [];
          let next = withState(afterExile, {
            ...afterExile.state,
            nextId: afterExile.state.nextId + 1,
            delayedZoneChanges: [
              ...existing,
              {
                id: afterExile.state.nextId,
                sourceOid,
                sourceCard: srcObj.card,
                sourceAbilityIndex: 0,
                controller,
                targetOid: tOid,
                targetIncarnation: exiled.incarnation ?? 0,
                dueTurn: afterExile.state.turn.number,
                from: 'exile',
                destination: 'battlefield',
                tapped: false,
                under: 'owner',
              },
            ],
          });
          if (effect.withCounter !== undefined) {
            const existingCounters = next.state.delayedCounterPlacements ?? [];
            next = withState(next, {
              ...next.state,
              nextId: next.state.nextId + 1,
              delayedCounterPlacements: [
                ...existingCounters,
                {
                  id: next.state.nextId,
                  sourceOid,
                  sourceCard: srcObj.card,
                  sourceAbilityIndex: 0,
                  controller,
                  targetOid: tOid,
                  targetIncarnation: exiled.incarnation ?? 0,
                  counter: effect.withCounter,
                  count: 1,
                  dueTurn: next.state.turn.number,
                },
              ],
            });
          }
          return next;
        }
        case 'counterSpellAddManaAtNextMain': {
          const tOid = targetOidOf(target);
          if (tOid === undefined) return trace;
          const stackEntry = trace.state.stack.find((e) => e.oid === tOid);
          const spellObj = tryObject(trace.state, tOid);
          const mv = spellObj !== undefined ? cardManaValue(spellObj.card) : 0;
          let next = trace;
          if (stackEntry !== undefined) {
            next = withState(next, {
              ...next.state,
              stack: next.state.stack.filter((e) => e.oid !== tOid),
            });
            next = emit(moveObject(next, tOid, 'graveyard'), {
              type: 'spellCountered',
              oid: tOid,
              by: sourceOid,
            });
          }
          if (mv > 0) {
            next = addManaToPool(next, controller, sourceOid, effect.anyColor ? 'G' : 'C', mv);
          }
          return next;
        }
      }
    },
  } satisfies EffectExecution<'delayedStepTriggerAction'>,
} as const;
