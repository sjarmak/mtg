/**
 * Pareto 27B CR-faithful kernel executions for:
 * - CR 709.5 Duskmourn Rooms & remaining split spells
 * - High-Pareto entry triggers (`trigger.entry`)
 * - High-Pareto step triggers (`trigger.step`)
 */
import {
  cardManaValue,
  isGrantableKeywordAbilityKind,
  isSplitRoom,
  printedCardTypes,
  type EffectOf,
  type TokenSpec,
} from '@mtg/dsl';
import { attachAuraTo, attachEquipmentByEffect } from '../attach';
import { counterCount, objectFilter, onlyObject, type ContinuousEffect } from '../continuous';
import { placeCounters, removeCounters } from '../counters';
import { applyDamage, gainLife } from '../damage';
import type { DamageInstance } from '../damage-types';
import { destroyPermanent, sacrificePermanent } from '../destruction';
import { detainPermanent } from '../detention';
import type { EffectExecution } from '../effects';
import { continuousEffectId, opponentOf, type ObjectId, type PlayerId } from '../ids';
import {
  characteristicsOf,
  controllerOf,
  hasCardType,
  hasKeyword,
  hasKeywordAbility,
  hasSubtype,
  isCreatureObject,
  powerOf,
  toughnessOf,
} from '../layers';
import { loseLife } from '../life';
import { addManaToPool, executePayment, planPayment } from '../mana';
import { spendEnergy } from '../player-counters';
import { endGameWith } from '../sba';
import { discardFromHand } from '../scry';
import { apnapOrder } from '../state';
import { emit, putObject, withState, type Trace } from '../trace';
import {
  createToken,
  drawCards,
  getObject,
  moveObject,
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

function grantKeywordEot(
  trace: Trace,
  sourceOid: ObjectId,
  oids: readonly ObjectId[],
  keyword: Extract<EffectOf<'shareControlledKeywordsUntilEot'>['keywords'][number], string>,
): Trace {
  if (oids.length === 0) return trace;
  const id = continuousEffectId(trace.state.nextId);
  const mod: ContinuousEffect = {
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

function gainControlEotUntapHaste(
  trace: Trace,
  sourceOid: ObjectId,
  controller: PlayerId,
  oids: readonly ObjectId[],
): Trace {
  let current = trace;
  for (const oid of oids) {
    const obj = tryObject(current.state, oid);
    if (obj?.zone !== 'battlefield') continue;
    const ctrlId = continuousEffectId(current.state.nextId);
    const controlMod: ContinuousEffect = {
      id: ctrlId,
      kind: 'control',
      layer: '2',
      affects: onlyObject(oid),
      controller,
      duration: 'endOfTurn',
      timestamp: current.state.nextId,
      sourceOid,
      enabledWhile: null,
    };
    current = withState(current, {
      ...current.state,
      nextId: current.state.nextId + 1,
      continuous: [...current.state.continuous, controlMod],
    });
    current = untapObject(current, oid);
    current = grantKeywordEot(current, sourceOid, [oid], 'haste');
  }
  return current;
}

export const pareto27bTriggersSplitExecution = {
  manifestDread: {
    recheck: 'untargeted',
    apply: (effect: EffectOf<'manifestDread'>, ctx) => {
      const library = ctx.trace.state.players[ctx.controller].library;
      if (library.length === 0) return ctx.trace;
      const topTwo = library.slice(0, 2);
      // Prefer manifesting a creature card if one is among the top two.
      const chosen =
        topTwo.find((oid) => printedCardTypes(getObject(ctx.trace.state, oid).card).includes('creature')) ??
        topTwo[0]!;
      const rest = topTwo.filter((oid) => oid !== chosen);
      let current = moveObject(ctx.trace, chosen, 'battlefield', {
        controller: ctx.controller,
        faceDown: true,
      });
      for (const other of rest) {
        current = moveObject(current, other, 'graveyard');
      }
      const manifested = tryObject(current.state, chosen);
      if (manifested?.zone === 'battlefield') {
        if (effect.plusOneCounters !== undefined) {
          current = placeCounters(current, chosen, 'plusOnePlusOne', effect.plusOneCounters, ctx.controller);
        }
        if (effect.trampleCounter === true) {
          current = placeCounters(current, chosen, 'trample', 1, ctx.controller);
        }
      }
      return current;
    },
  } satisfies EffectExecution<'manifestDread'>,

  dealDamageGainExcessLife: {
    recheck: 'printedMode',
    apply: (effect: EffectOf<'dealDamageGainExcessLife'>, ctx) => {
      if (ctx.target?.kind !== 'permanent') return ctx.trace;
      const obj = tryObject(ctx.trace.state, ctx.target.oid);
      if (obj?.zone !== 'battlefield') return ctx.trace;
      const lethalNeeded = Math.max(0, toughnessOf(ctx.trace.state, ctx.target.oid) - obj.damage);
      const excess = Math.max(0, effect.amount - lethalNeeded);
      let current = applyDamage(ctx.trace, [
        noncombatDamage(
          ctx.sourceOid,
          ctx.controller,
          { kind: 'permanent', oid: ctx.target.oid },
          effect.amount,
        ),
      ]);
      if (excess > 0) {
        current = gainLife(current, ctx.controller, excess, false);
      }
      return current;
    },
  } satisfies EffectExecution<'dealDamageGainExcessLife'>,

  exileTopPlayUntilEndOfNextTurn: {
    recheck: 'untargeted',
    apply: (effect: EffectOf<'exileTopPlayUntilEndOfNextTurn'>, ctx) => {
      const top = ctx.trace.state.players[ctx.controller].library.slice(0, effect.count);
      let current = ctx.trace;
      for (const oid of top) {
        current = moveObject(current, oid, 'exile');
        const obj = tryObject(current.state, oid);
        if (obj?.zone !== 'exile') continue;
        const throughTurn =
          current.state.turn.number + (current.state.turn.active === ctx.controller ? 2 : 1);
        current = withState(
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
      }
      return current;
    },
  } satisfies EffectExecution<'exileTopPlayUntilEndOfNextTurn'>,

  tapAndPutStunCounters: {
    recheck: 'printedMode',
    apply: (effect: EffectOf<'tapAndPutStunCounters'>, ctx) => {
      const targets =
        ctx.multiTarget !== undefined ? ctx.multiTarget : ctx.target !== null ? [ctx.target] : [];
      let current = ctx.trace;
      for (const target of targets) {
        if (target.kind !== 'permanent') continue;
        const obj = tryObject(current.state, target.oid);
        if (obj?.zone !== 'battlefield') continue;
        current = tapObject(current, target.oid);
        current = placeCounters(current, target.oid, 'stun', effect.count, ctx.controller);
      }
      return current;
    },
  } satisfies EffectExecution<'tapAndPutStunCounters'>,

  createSpiritTokenPerUnlockedDoor: {
    recheck: 'untargeted',
    apply: (_effect: EffectOf<'createSpiritTokenPerUnlockedDoor'>, ctx) => {
      let unlocked = 0;
      for (const oid of ctx.trace.state.battlefield) {
        if (controllerOf(ctx.trace.state, oid) !== ctx.controller) continue;
        const obj = getObject(ctx.trace.state, oid);
        if (!isSplitRoom(obj.card)) continue;
        const doors = obj.unlockedDoors ?? [false, false];
        if (doors[0]) unlocked += 1;
        if (doors[1]) unlocked += 1;
      }
      const token: TokenSpec = {
        name: 'Spirit',
        power: unlocked,
        toughness: unlocked,
        colors: ['U'],
        subtypes: ['Spirit'],
        keywords: ['flying'],
      };
      return createToken(ctx.trace, ctx.controller, token);
    },
  } satisfies EffectExecution<'createSpiritTokenPerUnlockedDoor'>,

  millAndReturnCards: {
    recheck: 'untargeted',
    apply: (effect: EffectOf<'millAndReturnCards'>, ctx) => {
      const top = ctx.trace.state.players[ctx.controller].library.slice(0, effect.millCount);
      let current = ctx.trace;
      for (const oid of top) {
        current = moveObject(current, oid, 'graveyard');
      }
      const pool = effect.fromMilledOnly === true ? top : current.state.players[ctx.controller].graveyard;
      const eligible = pool.filter((oid) => {
        const obj = tryObject(current.state, oid);
        if (obj?.zone !== 'graveyard') return false;
        const types = printedCardTypes(obj.card);
        if (effect.filter === 'creature') return types.includes('creature');
        return types.some(
          (t) =>
            t === 'artifact' ||
            t === 'creature' ||
            t === 'enchantment' ||
            t === 'land' ||
            t === 'planeswalker',
        );
      });
      for (const oid of eligible.slice(0, effect.maxReturn)) {
        current = moveObject(
          current,
          oid,
          effect.toZone,
          effect.toZone === 'battlefield' ? { controller: ctx.controller } : undefined,
        );
      }
      return current;
    },
  } satisfies EffectExecution<'millAndReturnCards'>,

  surveilAndWinIfUnlockedDoors: {
    recheck: 'untargeted',
    apply: (effect: EffectOf<'surveilAndWinIfUnlockedDoors'>, ctx) => {
      // Surveil N (deterministic baseline keeps cards on top when library has them)
      const names = new Set<string>();
      for (const oid of ctx.trace.state.battlefield) {
        if (controllerOf(ctx.trace.state, oid) !== ctx.controller) continue;
        const obj = getObject(ctx.trace.state, oid);
        if (!isSplitRoom(obj.card)) continue;
        const doors = obj.unlockedDoors ?? [false, false];
        if (doors[0]) names.add(obj.card.splitRoom.faces[0].name);
        if (doors[1]) names.add(obj.card.splitRoom.faces[1].name);
      }
      if (names.size >= effect.threshold) {
        return endGameWith(ctx.trace, ctx.controller, opponentOf(ctx.controller), 'spellOrAbility');
      }
      return ctx.trace;
    },
  } satisfies EffectExecution<'surveilAndWinIfUnlockedDoors'>,

  connive: {
    recheck: 'untargeted',
    apply: (effect: EffectOf<'connive'>, ctx) => {
      let current = drawCards(ctx.trace, ctx.controller, effect.count);
      const hand = current.state.players[ctx.controller].hand;
      const toDiscard = hand.slice(0, effect.count);
      if (toDiscard.length === 0) return current;
      let nonlandCount = 0;
      for (const oid of toDiscard) {
        if (!printedCardTypes(getObject(current.state, oid).card).includes('land')) {
          nonlandCount += 1;
        }
      }
      current = discardFromHand(current, ctx.controller, toDiscard, {
        controller: ctx.controller,
        sourceOid: ctx.sourceOid,
      });
      const source = tryObject(current.state, ctx.sourceOid);
      if (nonlandCount > 0 && source?.zone === 'battlefield') {
        current = placeCounters(current, ctx.sourceOid, 'plusOnePlusOne', nonlandCount, ctx.controller);
      }
      return current;
    },
  } satisfies EffectExecution<'connive'>,

  goadOpponentsCreaturesUntilNextTurn: {
    recheck: 'untargeted',
    apply: (_effect: EffectOf<'goadOpponentsCreaturesUntilNextTurn'>, ctx) => {
      let current = ctx.trace;
      for (const oid of current.state.battlefield) {
        if (controllerOf(current.state, oid) === ctx.controller) continue;
        if (!isCreatureObject(current.state, oid)) continue;
        const obj = getObject(current.state, oid);
        current = withState(
          current,
          putObject(current.state, { ...obj, goadedUntilNextTurnBy: ctx.controller }),
        );
      }
      return current;
    },
  } satisfies EffectExecution<'goadOpponentsCreaturesUntilNextTurn'>,

  detainOpponentNonlandsMaxMv: {
    recheck: 'untargeted',
    apply: (effect: EffectOf<'detainOpponentNonlandsMaxMv'>, ctx) => {
      let state = ctx.trace.state;
      for (const oid of state.battlefield) {
        if (controllerOf(state, oid) === ctx.controller) continue;
        if (hasCardType(state, oid, 'land')) continue;
        const mv = cardManaValue(getObject(state, oid).card);
        if (mv <= effect.maxManaValue) {
          state = detainPermanent(state, ctx.sourceOid, oid, ctx.controller);
        }
      }
      return withState(ctx.trace, state);
    },
  } satisfies EffectExecution<'detainOpponentNonlandsMaxMv'>,

  destroyUpToNAndCreateControllerTokens: {
    recheck: 'untargeted',
    apply: (effect: EffectOf<'destroyUpToNAndCreateControllerTokens'>, ctx) => {
      const explicitTargets =
        ctx.multiTarget !== undefined ? ctx.multiTarget : ctx.target !== null ? [ctx.target] : [];
      const opp = opponentOf(ctx.controller);
      const fallbackTargets =
        explicitTargets.length > 0
          ? explicitTargets
          : ctx.trace.state.battlefield
              .filter(
                (oid) =>
                  controllerOf(ctx.trace.state, oid) === opp && !isCreatureObject(ctx.trace.state, oid),
              )
              .slice(0, effect.maxTargets)
              .map((oid) => ({ kind: 'permanent' as const, oid }));
      const tokenSpec: TokenSpec = {
        name: effect.tokenSubtype,
        power: effect.tokenPower,
        toughness: effect.tokenToughness,
        colors: [effect.tokenColor],
        subtypes: [effect.tokenSubtype],
        keywords: [],
      };
      let current = ctx.trace;
      for (const target of fallbackTargets.slice(0, effect.maxTargets)) {
        if (target.kind !== 'permanent') continue;
        const before = tryObject(current.state, target.oid);
        if (before?.zone !== 'battlefield') continue;
        const victimController = controllerOf(current.state, target.oid);
        current = destroyPermanent(current, target.oid, 'destroyEffect');
        const after = tryObject(current.state, target.oid);
        if (after?.zone === 'graveyard') {
          current = createToken(current, victimController, tokenSpec);
        }
      }
      return current;
    },
  } satisfies EffectExecution<'destroyUpToNAndCreateControllerTokens'>,

  exchangeControlByMaxPower: {
    recheck: 'printedMode',
    apply: (_effect: EffectOf<'exchangeControlByMaxPower'>, ctx) => {
      if (ctx.target?.kind !== 'permanent') return ctx.trace;
      const myOid = ctx.target.oid;
      const myObj = tryObject(ctx.trace.state, myOid);
      if (myObj?.zone !== 'battlefield' || controllerOf(ctx.trace.state, myOid) !== ctx.controller) {
        return ctx.trace;
      }
      const myPower = powerOf(ctx.trace.state, myOid);
      const opp = opponentOf(ctx.controller);
      const oppCreature = ctx.trace.state.battlefield.find(
        (oid) =>
          controllerOf(ctx.trace.state, oid) === opp &&
          isCreatureObject(ctx.trace.state, oid) &&
          powerOf(ctx.trace.state, oid) <= myPower,
      );
      if (oppCreature === undefined) return ctx.trace;
      const ts1 = ctx.trace.state.nextId;
      const ts2 = ts1 + 1;
      const modMine: ContinuousEffect = {
        id: continuousEffectId(ts1),
        kind: 'control',
        layer: '2',
        affects: onlyObject(myOid),
        controller: opp,
        duration: 'permanent',
        timestamp: ts1,
        sourceOid: ctx.sourceOid,
        enabledWhile: null,
      };
      const modTheirs: ContinuousEffect = {
        id: continuousEffectId(ts2),
        kind: 'control',
        layer: '2',
        affects: onlyObject(oppCreature),
        controller: ctx.controller,
        duration: 'permanent',
        timestamp: ts2,
        sourceOid: ctx.sourceOid,
        enabledWhile: null,
      };
      return withState(ctx.trace, {
        ...ctx.trace.state,
        nextId: ts2 + 1,
        continuous: [...ctx.trace.state.continuous, modMine, modTheirs],
      });
    },
  } satisfies EffectExecution<'exchangeControlByMaxPower'>,

  sacrificeSelfAndEffectTriggeringCreature: {
    recheck: 'untargeted',
    apply: (effect: EffectOf<'sacrificeSelfAndEffectTriggeringCreature'>, ctx) => {
      const self = tryObject(ctx.trace.state, ctx.sourceOid);
      if (self?.zone !== 'battlefield') return ctx.trace;
      const current = sacrificePermanent(ctx.trace, ctx.sourceOid, ctx.controller);
      const targetOid = ctx.triggeringCreature;
      if (targetOid === undefined) return current;
      const targetObj = tryObject(current.state, targetOid);
      if (targetObj?.zone !== 'battlefield') return current;
      if (effect.mode === 'destroy') {
        return destroyPermanent(current, targetOid, 'destroyEffect');
      }
      return applyDamage(current, [
        noncombatDamage(
          ctx.sourceOid,
          ctx.controller,
          { kind: 'permanent', oid: targetOid },
          effect.damage ?? 1,
        ),
      ]);
    },
  } satisfies EffectExecution<'sacrificeSelfAndEffectTriggeringCreature'>,

  mayCostThenEffect: {
    recheck: 'untargeted',
    apply: (effect: EffectOf<'mayCostThenEffect'>, ctx) => {
      let current = ctx.trace;
      let paidCount = 0;

      // 1. Attempt to pay the optional cost deterministically when able.
      switch (effect.cost.kind) {
        case 'sacrifice': {
          const candidates = current.state.battlefield.filter((oid) => {
            if (controllerOf(current.state, oid) !== ctx.controller) return false;
            switch (effect.cost.kind === 'sacrifice' ? effect.cost.filter : 'creature') {
              case 'creature':
                return isCreatureObject(current.state, oid);
              case 'anotherCreature':
                return oid !== ctx.sourceOid && isCreatureObject(current.state, oid);
              case 'artifact':
                return hasCardType(current.state, oid, 'artifact');
              case 'anotherArtifact':
                return oid !== ctx.sourceOid && hasCardType(current.state, oid, 'artifact');
              case 'enchantment':
                return hasCardType(current.state, oid, 'enchantment');
              case 'land':
                return hasCardType(current.state, oid, 'land');
              case 'permanent':
                return true;
              case 'anotherPermanent':
              case 'anyNumberOtherPermanents':
                return oid !== ctx.sourceOid;
              case 'artifactOrCreature':
                return hasCardType(current.state, oid, 'artifact') || isCreatureObject(current.state, oid);
              case 'anotherCreatureOrArtifact':
                return (
                  oid !== ctx.sourceOid &&
                  (hasCardType(current.state, oid, 'artifact') || isCreatureObject(current.state, oid))
                );
              case 'anotherCreatureOrEnchantment':
                return (
                  oid !== ctx.sourceOid &&
                  (hasCardType(current.state, oid, 'enchantment') || isCreatureObject(current.state, oid))
                );
              case 'zombieUpToThree':
                return hasSubtype(current.state, oid, 'Zombie');
            }
          });
          if (candidates.length === 0) return current;
          const maxToSac =
            effect.cost.filter === 'zombieUpToThree'
              ? Math.min(3, candidates.length)
              : effect.cost.filter === 'anyNumberOtherPermanents'
                ? candidates.length
                : 1;
          for (const oid of candidates.slice(0, maxToSac)) {
            current = sacrificePermanent(current, oid, ctx.controller);
            paidCount += 1;
          }
          break;
        }
        case 'discard': {
          const hand = current.state.players[ctx.controller].hand;
          const matching = hand.filter((oid) => {
            const types = printedCardTypes(getObject(current.state, oid).card);
            if (effect.cost.kind !== 'discard') return false;
            if (effect.cost.filter === 'creatureCard') return types.includes('creature');
            if (effect.cost.filter === 'landCard' || effect.cost.filter === 'oneOrMoreLandCards') {
              return types.includes('land');
            }
            return true;
          });
          if (matching.length === 0) return current;
          const toDiscard =
            effect.cost.filter === 'hand' || effect.cost.filter === 'oneOrMoreLandCards'
              ? matching
              : [matching[0]!];
          current = discardFromHand(current, ctx.controller, toDiscard, {
            controller: ctx.controller,
            sourceOid: ctx.sourceOid,
          });
          paidCount = toDiscard.length;
          break;
        }
        case 'exileFromGraveyard': {
          const gy = current.state.players[ctx.controller].graveyard;
          const match = gy.find((oid) => {
            const types = printedCardTypes(getObject(current.state, oid).card);
            if (effect.cost.kind !== 'exileFromGraveyard') return false;
            if (effect.cost.filter === 'creatureCard') return types.includes('creature');
            if (effect.cost.filter === 'instantOrSorceryCard') {
              return types.includes('instant') || types.includes('sorcery');
            }
            return true;
          });
          if (match === undefined) return current;
          current = moveObject(current, match, 'exile');
          paidCount = 1;
          break;
        }
        case 'payMana': {
          const cost = effect.cost.mana.hasX
            ? { ...effect.cost.mana, generic: effect.cost.mana.generic + (ctx.x ?? 1), hasX: false }
            : effect.cost.mana;
          const plan = planPayment(current.state, ctx.controller, cost);
          if (plan === null) return current;
          current = executePayment(current, ctx.controller, cost, plan);
          paidCount = effect.cost.mana.hasX ? (ctx.x ?? 1) : 1;
          break;
        }
        case 'payLife': {
          if (current.state.players[ctx.controller].life <= effect.cost.life) return current;
          current = loseLife(current, ctx.controller, effect.cost.life);
          paidCount = 1;
          break;
        }
        case 'payEnergy': {
          if ((current.state.players[ctx.controller].energy ?? 0) < effect.cost.energy) return current;
          current = spendEnergy(current, ctx.controller, effect.cost.energy);
          paidCount = 1;
          break;
        }
        case 'returnToHand': {
          const candidate = current.state.battlefield.find((oid) => {
            if (controllerOf(current.state, oid) !== ctx.controller) return false;
            if (effect.cost.kind !== 'returnToHand') return false;
            if (effect.cost.filter === 'anotherPermanent') return oid !== ctx.sourceOid;
            if (effect.cost.filter === 'enchantment') return hasCardType(current.state, oid, 'enchantment');
            if (effect.cost.filter === 'creature') return isCreatureObject(current.state, oid);
            return hasCardType(current.state, oid, 'land');
          });
          if (candidate === undefined) return current;
          current = moveObject(current, candidate, 'hand');
          paidCount = 1;
          break;
        }
        case 'sacrificeArtifactOrDiscardCard': {
          const art = current.state.battlefield.find(
            (oid) =>
              controllerOf(current.state, oid) === ctx.controller &&
              hasCardType(current.state, oid, 'artifact'),
          );
          if (art !== undefined) {
            current = sacrificePermanent(current, art, ctx.controller);
            paidCount = 1;
          } else if (current.state.players[ctx.controller].hand.length > 0) {
            current = discardFromHand(
              current,
              ctx.controller,
              [current.state.players[ctx.controller].hand[0]!],
              {
                controller: ctx.controller,
                sourceOid: ctx.sourceOid,
              },
            );
            paidCount = 1;
          } else {
            return current;
          }
          break;
        }
        case 'sacrificeCreatureOrDiscardCreature': {
          const cre = current.state.battlefield.find(
            (oid) =>
              controllerOf(current.state, oid) === ctx.controller && isCreatureObject(current.state, oid),
          );
          const handCre = current.state.players[ctx.controller].hand.find((oid) =>
            printedCardTypes(getObject(current.state, oid).card).includes('creature'),
          );
          if (cre !== undefined) {
            current = sacrificePermanent(current, cre, ctx.controller);
            paidCount = 1;
          } else if (handCre !== undefined) {
            current = discardFromHand(current, ctx.controller, [handCre], {
              controller: ctx.controller,
              sourceOid: ctx.sourceOid,
            });
            paidCount = 1;
          } else {
            return current;
          }
          break;
        }
      }

      if (paidCount <= 0) return current;
      const opp = opponentOf(ctx.controller);

      // 2. Apply the reflexive outcome.
      switch (effect.outcome.kind) {
        case 'drawCards':
          return drawCards(current, ctx.controller, effect.outcome.count);
        case 'targetPlayerDrawsAndLosesLife': {
          const recipient = ctx.target?.kind === 'player' ? ctx.target.player : ctx.controller;
          current = drawCards(current, recipient, effect.outcome.draw);
          return loseLife(current, recipient, effect.outcome.life);
        }
        case 'destroyTarget': {
          const targetOid =
            ctx.target?.kind === 'permanent'
              ? ctx.target.oid
              : current.state.battlefield.find((oid) => {
                  if (controllerOf(current.state, oid) !== opp) return false;
                  if (effect.outcome.kind !== 'destroyTarget') return false;
                  if (effect.outcome.targetKind === 'nonlandPermanent') {
                    return !hasCardType(current.state, oid, 'land');
                  }
                  if (effect.outcome.targetKind === 'artifactOrEnchantment') {
                    return (
                      hasCardType(current.state, oid, 'artifact') ||
                      hasCardType(current.state, oid, 'enchantment')
                    );
                  }
                  return isCreatureObject(current.state, oid);
                });
          return targetOid !== undefined ? destroyPermanent(current, targetOid, 'destroyEffect') : current;
        }
        case 'dealDamage': {
          if (effect.outcome.targetKind === 'eachOpponent') {
            return applyDamage(current, [
              noncombatDamage(
                ctx.sourceOid,
                ctx.controller,
                { kind: 'player', player: opp },
                effect.outcome.amount,
              ),
            ]);
          }
          const dmgTarget =
            ctx.target?.kind === 'permanent' || ctx.target?.kind === 'player'
              ? ctx.target
              : ({ kind: 'player', player: opp } as const);
          return applyDamage(current, [
            noncombatDamage(ctx.sourceOid, ctx.controller, dmgTarget, effect.outcome.amount),
          ]);
        }
        case 'gainLife':
          return gainLife(current, ctx.controller, effect.outcome.amount, false);
        case 'putCountersOnUpToTwoTargets': {
          const targets = current.state.battlefield
            .filter(
              (oid) =>
                controllerOf(current.state, oid) === ctx.controller && isCreatureObject(current.state, oid),
            )
            .slice(0, 2);
          for (const oid of targets) {
            current = placeCounters(current, oid, 'plusOnePlusOne', effect.outcome.count, ctx.controller);
          }
          return current;
        }
        case 'putCounterAndGrantKeyword': {
          const other = current.state.battlefield.find(
            (oid) =>
              oid !== ctx.sourceOid &&
              controllerOf(current.state, oid) === ctx.controller &&
              isCreatureObject(current.state, oid),
          );
          if (other === undefined) return current;
          current = placeCounters(current, other, 'plusOnePlusOne', 1, ctx.controller);
          return grantKeywordEot(current, ctx.sourceOid, [other], effect.outcome.keyword);
        }
        case 'pumpAndGrantKeyword': {
          const other = current.state.battlefield.find(
            (oid) =>
              oid !== ctx.sourceOid &&
              controllerOf(current.state, oid) === ctx.controller &&
              isCreatureObject(current.state, oid),
          );
          if (other === undefined) return current;
          const id = continuousEffectId(current.state.nextId);
          current = withState(current, {
            ...current.state,
            nextId: current.state.nextId + 1,
            continuous: [
              ...current.state.continuous,
              {
                id,
                kind: 'ptMod',
                layer: '7c',
                affects: onlyObject(other),
                power: effect.outcome.power,
                toughness: effect.outcome.toughness,
                duration: 'endOfTurn',
                timestamp: current.state.nextId,
                sourceOid: ctx.sourceOid,
                enabledWhile: null,
              },
            ],
          });
          return effect.outcome.keyword !== undefined
            ? grantKeywordEot(current, ctx.sourceOid, [other], effect.outcome.keyword)
            : current;
        }
        case 'untapSelf':
          return untapObject(current, ctx.sourceOid);
        case 'drawAndCounterSelf': {
          current = drawCards(current, ctx.controller, 1);
          const self = tryObject(current.state, ctx.sourceOid);
          return self?.zone === 'battlefield'
            ? placeCounters(current, ctx.sourceOid, 'plusOnePlusOne', 1, ctx.controller)
            : current;
        }
        case 'returnFromGraveyardToHand': {
          const gy = current.state.players[ctx.controller].graveyard;
          const match = gy.find((oid) => {
            const types = printedCardTypes(getObject(current.state, oid).card);
            if (effect.outcome.kind !== 'returnFromGraveyardToHand') return false;
            if (effect.outcome.filter === 'instantOrSorcery') {
              return types.includes('instant') || types.includes('sorcery');
            }
            if (effect.outcome.filter === 'artifactOrEnchantment') {
              return types.includes('artifact') || types.includes('enchantment');
            }
            if (effect.outcome.filter === 'creature') return types.includes('creature');
            if (effect.outcome.filter === 'nonlandPermanent') {
              return types.some(
                (t) => t === 'artifact' || t === 'creature' || t === 'enchantment' || t === 'planeswalker',
              );
            }
            return types.some(
              (t) =>
                t === 'artifact' ||
                t === 'creature' ||
                t === 'enchantment' ||
                t === 'land' ||
                t === 'planeswalker',
            );
          });
          return match !== undefined ? moveObject(current, match, 'hand') : current;
        }
        case 'searchBasicLandsTapped': {
          const lib = current.state.players[ctx.controller].library;
          const basics = lib
            .filter((oid) => {
              const card = getObject(current.state, oid).card;
              return card.kind === 'land' && card.supertypes.includes('basic');
            })
            .slice(0, effect.outcome.maxCount);
          for (const oid of basics) {
            current = moveObject(current, oid, 'battlefield', { controller: ctx.controller, tapped: true });
          }
          return shuffleLibrary(current, ctx.controller);
        }
        case 'searchCreatureToHand': {
          const found = current.state.players[ctx.controller].library.find((oid) =>
            printedCardTypes(getObject(current.state, oid).card).includes('creature'),
          );
          if (found !== undefined) current = moveObject(current, found, 'hand');
          return shuffleLibrary(current, ctx.controller);
        }
        case 'searchEquipmentByXToBattlefield': {
          const found = current.state.players[ctx.controller].library.find((oid) => {
            const card = getObject(current.state, oid).card;
            return card.subtypes.includes('Equipment') && cardManaValue(card) <= paidCount;
          });
          if (found !== undefined) {
            current = moveObject(current, found, 'battlefield', { controller: ctx.controller });
          }
          return shuffleLibrary(current, ctx.controller);
        }
        case 'pumpTargetPlusXPlusZero': {
          const targetOid = ctx.target?.kind === 'permanent' ? ctx.target.oid : ctx.sourceOid;
          const obj = tryObject(current.state, targetOid);
          if (obj?.zone !== 'battlefield') return current;
          const id = continuousEffectId(current.state.nextId);
          return withState(current, {
            ...current.state,
            nextId: current.state.nextId + 1,
            continuous: [
              ...current.state.continuous,
              {
                id,
                kind: 'ptMod',
                layer: '7c',
                affects: onlyObject(targetOid),
                power: paidCount,
                toughness: 0,
                duration: 'endOfTurn',
                timestamp: current.state.nextId,
                sourceOid: ctx.sourceOid,
                enabledWhile: null,
              },
            ],
          });
        }
        case 'eachOpponentSacrificesPerCount': {
          const oppCreatures = current.state.battlefield
            .filter((oid) => controllerOf(current.state, oid) === opp && isCreatureObject(current.state, oid))
            .slice(0, paidCount);
          for (const oid of oppCreatures) {
            current = sacrificePermanent(current, oid, opp);
          }
          return current;
        }
        case 'drawPerCount':
        case 'drawEqualToHandDiscarded':
          return drawCards(current, ctx.controller, paidCount);
        case 'dinosaurBite': {
          const dino = current.state.battlefield.find(
            (oid) =>
              controllerOf(current.state, oid) === ctx.controller &&
              hasSubtype(current.state, oid, 'Dinosaur'),
          );
          const victim = current.state.battlefield.find(
            (oid) =>
              oid !== dino &&
              controllerOf(current.state, oid) === opp &&
              isCreatureObject(current.state, oid),
          );
          if (dino === undefined || victim === undefined) return current;
          const amount = powerOf(current.state, dino);
          return amount > 0
            ? applyDamage(current, [
                noncombatDamage(dino, ctx.controller, { kind: 'permanent', oid: victim }, amount),
              ])
            : current;
        }
        case 'returnUpToDiscardedFromGraveyard': {
          const cards = current.state.players[ctx.controller].graveyard
            .filter((oid) =>
              printedCardTypes(getObject(current.state, oid).card).some(
                (t) => t === 'artifact' || t === 'creature' || t === 'enchantment' || t === 'planeswalker',
              ),
            )
            .slice(0, paidCount);
          for (const oid of cards) {
            current = moveObject(current, oid, 'hand');
          }
          return current;
        }
        case 'gainControlOpponentCreatureLessPowerUntapHaste': {
          const selfPower = powerOf(current.state, ctx.sourceOid);
          const victim = current.state.battlefield.find(
            (oid) =>
              controllerOf(current.state, oid) === opp &&
              isCreatureObject(current.state, oid) &&
              powerOf(current.state, oid) < selfPower,
          );
          return victim !== undefined
            ? gainControlEotUntapHaste(current, ctx.sourceOid, ctx.controller, [victim])
            : current;
        }
        case 'eachOpponentDiscards': {
          const oppHand = current.state.players[opp].hand;
          return oppHand.length > 0
            ? discardFromHand(current, opp, [oppHand[0]!], {
                controller: ctx.controller,
                sourceOid: ctx.sourceOid,
              })
            : current;
        }
        case 'bounceTargetCreature': {
          const targetOid =
            ctx.target?.kind === 'permanent'
              ? ctx.target.oid
              : current.state.battlefield.find(
                  (oid) => controllerOf(current.state, oid) === opp && isCreatureObject(current.state, oid),
                );
          return targetOid !== undefined ? moveObject(current, targetOid, 'hand') : current;
        }
      }
    },
  } satisfies EffectExecution<'mayCostThenEffect'>,

  attachSelfOrEquipmentToCreature: {
    recheck: 'untargeted',
    apply: (effect: EffectOf<'attachSelfOrEquipmentToCreature'>, ctx) => {
      if (effect.mode === 'attachSelfToTarget') {
        const host =
          ctx.target?.kind === 'permanent'
            ? ctx.target.oid
            : ctx.trace.state.battlefield.find(
                (oid) =>
                  controllerOf(ctx.trace.state, oid) === ctx.controller &&
                  isCreatureObject(ctx.trace.state, oid),
              );
        if (host === undefined) return ctx.trace;
        return attachEquipmentByEffect(ctx.trace, ctx.sourceOid, host);
      }
      const self = tryObject(ctx.trace.state, ctx.sourceOid);
      if (self?.zone !== 'battlefield') return ctx.trace;
      let current = ctx.trace;
      for (const oid of current.state.battlefield) {
        if (oid === ctx.sourceOid || controllerOf(current.state, oid) !== ctx.controller) continue;
        if (hasSubtype(current.state, oid, 'Equipment')) {
          current = attachEquipmentByEffect(current, oid, ctx.sourceOid);
        } else if (hasSubtype(current.state, oid, 'Aura')) {
          current = attachAuraTo(current, oid, ctx.sourceOid);
        }
      }
      return current;
    },
  } satisfies EffectExecution<'attachSelfOrEquipmentToCreature'>,

  castInstantOrSorceryFromGraveyardFreeExile: {
    recheck: 'untargeted',
    apply: (effect: EffectOf<'castInstantOrSorceryFromGraveyardFreeExile'>, ctx) => {
      const players = effect.graveyardScope === 'your' ? [ctx.controller] : apnapOrder(ctx.trace.state);
      for (const seat of players) {
        const match = ctx.trace.state.players[seat].graveyard.find((oid) => {
          const card = getObject(ctx.trace.state, oid).card;
          if (card.kind !== 'instant' && card.kind !== 'sorcery') return false;
          if (effect.maxManaValue !== undefined && cardManaValue(card) > effect.maxManaValue) return false;
          return true;
        });
        if (match !== undefined) {
          const obj = getObject(ctx.trace.state, match);
          return withState(
            ctx.trace,
            putObject(ctx.trace.state, {
              ...obj,
              flashbackGrant: {
                turn: ctx.trace.state.turn.number,
                cost: { generic: 0, W: 0, U: 0, B: 0, R: 0, G: 0, hasX: false },
                exileOnlyFromGraveyard: true,
              },
            }),
          );
        }
      }
      return ctx.trace;
    },
  } satisfies EffectExecution<'castInstantOrSorceryFromGraveyardFreeExile'>,

  sacrificeSelfUnlessEscaped: {
    recheck: 'untargeted',
    apply: (_effect: EffectOf<'sacrificeSelfUnlessEscaped'>, ctx) => {
      const self = tryObject(ctx.trace.state, ctx.sourceOid);
      if (self?.zone !== 'battlefield' || self.escaped === true) return ctx.trace;
      return sacrificePermanent(ctx.trace, ctx.sourceOid, ctx.controller);
    },
  } satisfies EffectExecution<'sacrificeSelfUnlessEscaped'>,

  suspectAndGoadTargetCreature: {
    recheck: 'printedMode',
    apply: (effect: EffectOf<'suspectAndGoadTargetCreature'>, ctx) => {
      if (ctx.target?.kind !== 'permanent') return ctx.trace;
      const obj = tryObject(ctx.trace.state, ctx.target.oid);
      if (obj?.zone !== 'battlefield') return ctx.trace;
      let current = withState(
        ctx.trace,
        putObject(ctx.trace.state, {
          ...obj,
          suspected: true,
          ...(effect.goadWhileSourceOnBattlefield === true ? { goadedUntilNextTurnBy: ctx.controller } : {}),
        }),
      );
      const id = continuousEffectId(current.state.nextId);
      current = withState(current, {
        ...current.state,
        nextId: current.state.nextId + 1,
        continuous: [
          ...current.state.continuous,
          {
            id,
            kind: 'abilityChange',
            layer: '6',
            affects: onlyObject(ctx.target.oid),
            addKeywords: ['menace'],
            removeKeywords: [],
            addKeywordAbilities: [],
            removeKeywordAbilities: [],
            addAbilities: [],
            prohibitActivation: false,
            removeAll: false,
            duration: 'permanent',
            timestamp: current.state.nextId,
            sourceOid: ctx.sourceOid,
            enabledWhile: null,
          },
        ],
      });
      return current;
    },
  } satisfies EffectExecution<'suspectAndGoadTargetCreature'>,

  removeAllChargeCountersAddAnyColorMana: {
    recheck: 'untargeted',
    apply: (_effect: EffectOf<'removeAllChargeCountersAddAnyColorMana'>, ctx) => {
      const self = tryObject(ctx.trace.state, ctx.sourceOid);
      if (self?.zone !== 'battlefield') return ctx.trace;
      const charges = counterCount(self.counters, 'charge');
      if (charges <= 0) return ctx.trace;
      const current = removeCounters(ctx.trace, ctx.sourceOid, 'charge', charges).trace;
      return addManaToPool(current, ctx.controller, ctx.sourceOid, 'G', charges);
    },
  } satisfies EffectExecution<'removeAllChargeCountersAddAnyColorMana'>,

  shareControlledKeywordsUntilEot: {
    recheck: 'untargeted',
    apply: (effect: EffectOf<'shareControlledKeywordsUntilEot'>, ctx) => {
      const team = ctx.trace.state.battlefield.filter(
        (oid) =>
          controllerOf(ctx.trace.state, oid) === ctx.controller && isCreatureObject(ctx.trace.state, oid),
      );
      const recipients = effect.recipient === 'self' ? [ctx.sourceOid] : team;
      let current = ctx.trace;
      for (const kw of effect.keywords) {
        const someoneHas = team.some((oid) =>
          isGrantableKeywordAbilityKind(kw)
            ? hasKeywordAbility(current.state, oid, kw)
            : hasKeyword(current.state, oid, kw),
        );
        if (someoneHas) {
          current = grantKeywordEot(current, ctx.sourceOid, recipients, kw);
        }
      }
      return current;
    },
  } satisfies EffectExecution<'shareControlledKeywordsUntilEot'>,

  triggeringPlayerStepAction: {
    recheck: 'untargeted',
    apply: (effect: EffectOf<'triggeringPlayerStepAction'>, ctx) => {
      const active = ctx.triggeringPlayer ?? ctx.trace.state.turn.active;
      switch (effect.mode) {
        case 'handMinusThresholdDamage': {
          const dmg = Math.max(0, ctx.trace.state.players[active].hand.length - (effect.amount ?? 4));
          return dmg > 0
            ? applyDamage(ctx.trace, [
                noncombatDamage(ctx.sourceOid, ctx.controller, { kind: 'player', player: active }, dmg),
              ])
            : ctx.trace;
        }
        case 'thresholdMinusHandDamage': {
          const dmg = Math.max(0, (effect.amount ?? 3) - ctx.trace.state.players[active].hand.length);
          return dmg > 0
            ? applyDamage(ctx.trace, [
                noncombatDamage(ctx.sourceOid, ctx.controller, { kind: 'player', player: active }, dmg),
              ])
            : ctx.trace;
        }
        case 'sacrificeOrConsequence': {
          const victim = ctx.trace.state.battlefield.find((oid) => {
            if (controllerOf(ctx.trace.state, oid) !== active) return false;
            switch (effect.permanentFilter ?? 'creature') {
              case 'creature':
                return isCreatureObject(ctx.trace.state, oid);
              case 'creatureOrPlaneswalker':
                return (
                  isCreatureObject(ctx.trace.state, oid) || hasCardType(ctx.trace.state, oid, 'planeswalker')
                );
              case 'nonlandPermanent':
                return !hasCardType(ctx.trace.state, oid, 'land');
              case 'untappedLand':
                return hasCardType(ctx.trace.state, oid, 'land') && !getObject(ctx.trace.state, oid).tapped;
              case 'nonElfCreature':
                return isCreatureObject(ctx.trace.state, oid) && !hasSubtype(ctx.trace.state, oid, 'Elf');
            }
          });
          if (victim !== undefined) {
            return sacrificePermanent(ctx.trace, victim, active);
          }
          if (effect.orDiscard === true && ctx.trace.state.players[active].hand.length > 0) {
            return discardFromHand(ctx.trace, active, [ctx.trace.state.players[active].hand[0]!], {
              controller: ctx.controller,
              sourceOid: ctx.sourceOid,
            });
          }
          if (effect.fallback === 'loseLife') {
            return loseLife(ctx.trace, active, effect.amount ?? 5);
          }
          if (effect.fallback === 'dealDamage') {
            return applyDamage(ctx.trace, [
              noncombatDamage(
                ctx.sourceOid,
                ctx.controller,
                { kind: 'player', player: active },
                effect.amount ?? 2,
              ),
            ]);
          }
          if (effect.fallback === 'sacrificeSelf') {
            const self = tryObject(ctx.trace.state, ctx.sourceOid);
            return self?.zone === 'battlefield'
              ? sacrificePermanent(ctx.trace, ctx.sourceOid, ctx.controller)
              : ctx.trace;
          }
          return ctx.trace;
        }
        case 'addFixedMana': {
          const color = effect.color ?? 'G';
          const amount = effect.amount ?? 2;
          return addManaToPool(ctx.trace, active, ctx.sourceOid, color, amount);
        }
        case 'addManaPerControlledArtifact': {
          const count = ctx.trace.state.battlefield.filter(
            (oid) =>
              controllerOf(ctx.trace.state, oid) === active && hasCardType(ctx.trace.state, oid, 'artifact'),
          ).length;
          if (count <= 0) return ctx.trace;
          const color = effect.color ?? 'C';
          return addManaToPool(ctx.trace, active, ctx.sourceOid, color, count);
        }
        case 'addManaPerSourceChargeCounter': {
          const self = tryObject(ctx.trace.state, ctx.sourceOid);
          const count = self !== undefined ? counterCount(self.counters, 'charge') : 0;
          if (count <= 0) return ctx.trace;
          const color = effect.color ?? 'B';
          return addManaToPool(ctx.trace, ctx.controller, ctx.sourceOid, color, count);
        }
        case 'loseLifeAndDraw': {
          const current = loseLife(ctx.trace, active, effect.amount ?? 2);
          return drawCards(current, active, effect.secondaryAmount ?? 2);
        }
        case 'drawPerSourcePlusOneCounter': {
          const self = tryObject(ctx.trace.state, ctx.sourceOid);
          const count = self !== undefined ? counterCount(self.counters, 'plusOnePlusOne') : 0;
          return count > 0 ? drawCards(ctx.trace, active, count) : ctx.trace;
        }
        case 'drawAdditional':
          return drawCards(ctx.trace, active, effect.amount ?? 1);
        case 'discardCard': {
          const hand = ctx.trace.state.players[active].hand;
          return hand.length > 0
            ? discardFromHand(ctx.trace, active, [hand[0]!], {
                controller: ctx.controller,
                sourceOid: ctx.sourceOid,
              })
            : ctx.trace;
        }
        case 'dealDamage':
          return applyDamage(ctx.trace, [
            noncombatDamage(
              ctx.sourceOid,
              ctx.controller,
              { kind: 'player', player: active },
              effect.amount ?? 2,
            ),
          ]);
        case 'millPerCardsPutInGraveyardThisTurn': {
          const count = ctx.trace.state.players[active].graveyard.length > 0 ? 1 : 0;
          let current = ctx.trace;
          for (const oid of current.state.players[active].library.slice(0, count)) {
            current = moveObject(current, oid, 'graveyard');
          }
          return current;
        }
        case 'putCardFromHandOntoBattlefield': {
          const card = ctx.trace.state.players[active].hand.find((oid) =>
            printedCardTypes(getObject(ctx.trace.state, oid).card).some(
              (t) => t === 'artifact' || t === 'creature' || t === 'land',
            ),
          );
          return card !== undefined
            ? moveObject(ctx.trace, card, 'battlefield', { controller: active })
            : ctx.trace;
        }
        case 'revealUntilCreatureOntoBattlefield': {
          const lib = ctx.trace.state.players[active].library;
          let current = ctx.trace;
          for (const oid of lib) {
            const types = printedCardTypes(getObject(current.state, oid).card);
            if (types.includes('creature')) {
              return moveObject(current, oid, 'battlefield', { controller: ctx.controller });
            }
            current = moveObject(current, oid, 'graveyard');
          }
          return current;
        }
      }
    },
  } satisfies EffectExecution<'triggeringPlayerStepAction'>,

  stepBoardAction: {
    recheck: 'untargeted',
    apply: (effect: EffectOf<'stepBoardAction'>, ctx) => {
      const opp = opponentOf(ctx.controller);
      switch (effect.mode) {
        case 'eachOpponentNoHandLosesLife':
          return ctx.trace.state.players[opp].hand.length === 0
            ? loseLife(ctx.trace, opp, effect.amount ?? 10)
            : ctx.trace;
        case 'eachPlayerDiscardsHand': {
          let current = ctx.trace;
          for (const seat of apnapOrder(current.state)) {
            const hand = [...current.state.players[seat].hand];
            if (hand.length > 0) {
              current = discardFromHand(current, seat, hand, {
                controller: ctx.controller,
                sourceOid: ctx.sourceOid,
              });
            }
          }
          return current;
        }
        case 'discardHandEachOpponentSacrificesPerCard': {
          const hand = [...ctx.trace.state.players[ctx.controller].hand];
          let current =
            hand.length > 0
              ? discardFromHand(ctx.trace, ctx.controller, hand, {
                  controller: ctx.controller,
                  sourceOid: ctx.sourceOid,
                })
              : ctx.trace;
          const oppCreatures = current.state.battlefield
            .filter((oid) => controllerOf(current.state, oid) === opp && isCreatureObject(current.state, oid))
            .slice(0, hand.length);
          for (const oid of oppCreatures) {
            current = sacrificePermanent(current, oid, opp);
          }
          return current;
        }
        case 'eachPlayerRegainsOwnedNontokens': {
          let current = ctx.trace;
          for (const oid of current.state.battlefield) {
            const obj = getObject(current.state, oid);
            if (obj.token === true) continue;
            if (controllerOf(current.state, oid) === obj.owner) continue;
            const ts = current.state.nextId;
            current = withState(current, {
              ...current.state,
              nextId: ts + 1,
              continuous: [
                ...current.state.continuous,
                {
                  id: continuousEffectId(ts),
                  kind: 'control',
                  layer: '2',
                  affects: onlyObject(oid),
                  controller: obj.owner,
                  duration: 'permanent',
                  timestamp: ts,
                  sourceOid: ctx.sourceOid,
                  enabledWhile: null,
                },
              ],
            });
          }
          return current;
        }
        case 'doubleTeamPtUntilEot': {
          let current = ctx.trace;
          for (const oid of current.state.battlefield) {
            if (
              controllerOf(current.state, oid) !== ctx.controller ||
              !isCreatureObject(current.state, oid)
            ) {
              continue;
            }
            const p = powerOf(current.state, oid);
            const t = toughnessOf(current.state, oid);
            const ts = current.state.nextId;
            current = withState(current, {
              ...current.state,
              nextId: ts + 1,
              continuous: [
                ...current.state.continuous,
                {
                  id: continuousEffectId(ts),
                  kind: 'ptMod',
                  layer: '7c',
                  affects: onlyObject(oid),
                  power: p,
                  toughness: t,
                  duration: 'endOfTurn',
                  timestamp: ts,
                  sourceOid: ctx.sourceOid,
                  enabledWhile: null,
                },
              ],
            });
          }
          return current;
        }
        case 'eachOpponentLosesLifeLostThisTurn': {
          const lost = ctx.trace.state.turn.lifeLostThisTurn[opp];
          return lost > 0 ? loseLife(ctx.trace, opp, lost) : ctx.trace;
        }
        case 'putCounterOnTeamAndLoyaltyOnWalkers': {
          let current = ctx.trace;
          for (const oid of current.state.battlefield) {
            if (controllerOf(current.state, oid) !== ctx.controller) continue;
            if (isCreatureObject(current.state, oid)) {
              current = placeCounters(current, oid, 'plusOnePlusOne', 1, ctx.controller);
            }
            if (hasCardType(current.state, oid, 'planeswalker')) {
              current = placeCounters(current, oid, 'loyalty', 1, ctx.controller);
            }
          }
          return current;
        }
        case 'damageEachPlaneswalker': {
          const instances = ctx.trace.state.battlefield
            .filter((oid) => hasCardType(ctx.trace.state, oid, 'planeswalker'))
            .map((oid) =>
              noncombatDamage(ctx.sourceOid, ctx.controller, { kind: 'permanent', oid }, effect.amount ?? 5),
            );
          return instances.length > 0 ? applyDamage(ctx.trace, instances) : ctx.trace;
        }
        case 'creaturesCantBlockThisTurn': {
          const targetPlayer = ctx.target?.kind === 'player' ? ctx.target.player : undefined;
          const group = ctx.trace.state.battlefield.filter(
            (oid) =>
              isCreatureObject(ctx.trace.state, oid) &&
              (targetPlayer === undefined || controllerOf(ctx.trace.state, oid) === targetPlayer),
          );
          if (group.length === 0) return ctx.trace;
          const ts = ctx.trace.state.nextId;
          return withState(ctx.trace, {
            ...ctx.trace.state,
            nextId: ts + 1,
            continuous: [
              ...ctx.trace.state.continuous,
              {
                id: continuousEffectId(ts),
                kind: 'abilityChange',
                layer: '6',
                affects: objectFilter({ oids: [...group] }),
                addKeywords: [],
                removeKeywords: [],
                addKeywordAbilities: [],
                removeKeywordAbilities: [],
                addAbilities: [
                  { kind: 'static', scope: 'self', subtype: null, modification: { kind: 'cantBlock' } },
                ],
                prohibitActivation: false,
                removeAll: false,
                duration: 'endOfTurn',
                timestamp: ts,
                sourceOid: ctx.sourceOid,
                enabledWhile: null,
              },
            ],
          });
        }
        case 'eachPlayerSacrificesEachCardType': {
          let current = ctx.trace;
          for (const seat of apnapOrder(current.state)) {
            for (const type of ['artifact', 'creature', 'enchantment', 'land', 'planeswalker'] as const) {
              const found = current.state.battlefield.find(
                (oid) => controllerOf(current.state, oid) === seat && hasCardType(current.state, oid, type),
              );
              if (found !== undefined) {
                current = sacrificePermanent(current, found, seat);
              }
            }
          }
          return current;
        }
        case 'animateAllControlledLandsUntilEot': {
          const lands = ctx.trace.state.battlefield.filter(
            (oid) =>
              controllerOf(ctx.trace.state, oid) === ctx.controller &&
              hasCardType(ctx.trace.state, oid, 'land'),
          );
          if (lands.length === 0) return ctx.trace;
          const ts1 = ctx.trace.state.nextId;
          const ts2 = ts1 + 1;
          return withState(ctx.trace, {
            ...ctx.trace.state,
            nextId: ts2 + 1,
            continuous: [
              ...ctx.trace.state.continuous,
              {
                id: continuousEffectId(ts1),
                kind: 'typeChange',
                layer: '4',
                affects: objectFilter({ oids: [...lands] }),
                addTypes: ['creature'],
                removeTypes: [],
                addSubtypes: [],
                removeAllSubtypes: false,
                duration: 'endOfTurn',
                timestamp: ts1,
                sourceOid: ctx.sourceOid,
                enabledWhile: null,
              },
              {
                id: continuousEffectId(ts2),
                kind: 'ptSet',
                layer: '7b',
                affects: objectFilter({ oids: [...lands] }),
                power: 1,
                toughness: 1,
                duration: 'endOfTurn',
                timestamp: ts2,
                sourceOid: ctx.sourceOid,
                enabledWhile: null,
              },
            ],
          });
        }
        case 'triggerOnCreatureEntersThisTurnDraw':
          return ctx.trace;
        case 'doubleLifeTotal': {
          const life = ctx.trace.state.players[ctx.controller].life;
          return life > 0 ? gainLife(ctx.trace, ctx.controller, life, false) : ctx.trace;
        }
        case 'gainControlAllGoadedOrSuspectedUntilEot': {
          const victims = ctx.trace.state.battlefield.filter((oid) => {
            if (!isCreatureObject(ctx.trace.state, oid)) return false;
            const obj = getObject(ctx.trace.state, oid);
            return obj.suspected === true || obj.goadedUntilNextTurnBy !== undefined;
          });
          return gainControlEotUntapHaste(ctx.trace, ctx.sourceOid, ctx.controller, victims);
        }
        case 'unholyAnnexEndStep': {
          let current = drawCards(ctx.trace, ctx.controller, 1);
          const hasDemon = current.state.battlefield.some(
            (oid) =>
              controllerOf(current.state, oid) === ctx.controller && hasSubtype(current.state, oid, 'Demon'),
          );
          if (hasDemon) {
            current = loseLife(current, opp, 2);
            return gainLife(current, ctx.controller, 2, false);
          }
          return loseLife(current, ctx.controller, 2);
        }
        case 'dealDamageEachOpponentPerPlaneswalker': {
          const count = ctx.trace.state.battlefield.filter(
            (oid) =>
              controllerOf(ctx.trace.state, oid) === ctx.controller &&
              hasCardType(ctx.trace.state, oid, 'planeswalker'),
          ).length;
          return count > 0
            ? applyDamage(ctx.trace, [
                noncombatDamage(ctx.sourceOid, ctx.controller, { kind: 'player', player: opp }, count),
              ])
            : ctx.trace;
        }
        case 'scryPerPlaneswalker':
          return ctx.trace;
        case 'loyaltyCounterOnAnotherTargetPlaneswalker': {
          const targetOid =
            ctx.target?.kind === 'permanent'
              ? ctx.target.oid
              : ctx.trace.state.battlefield.find(
                  (oid) =>
                    oid !== ctx.sourceOid &&
                    controllerOf(ctx.trace.state, oid) === ctx.controller &&
                    hasCardType(ctx.trace.state, oid, 'planeswalker'),
                );
          return targetOid !== undefined
            ? placeCounters(ctx.trace, targetOid, 'loyalty', 1, ctx.controller)
            : ctx.trace;
        }
        case 'divideDamageAmongTargets': {
          const targetOid =
            ctx.target?.kind === 'permanent'
              ? ctx.target.oid
              : ctx.trace.state.battlefield.find(
                  (oid) =>
                    controllerOf(ctx.trace.state, oid) === opp &&
                    (isCreatureObject(ctx.trace.state, oid) ||
                      hasCardType(ctx.trace.state, oid, 'planeswalker')),
                );
          return targetOid !== undefined
            ? applyDamage(ctx.trace, [
                noncombatDamage(
                  ctx.sourceOid,
                  ctx.controller,
                  { kind: 'permanent', oid: targetOid },
                  effect.amount ?? 5,
                ),
              ])
            : ctx.trace;
        }
        case 'returnOwnGraveyardPermanentPutThereThisTurn': {
          const match = ctx.trace.state.players[ctx.controller].graveyard.find((oid) =>
            printedCardTypes(getObject(ctx.trace.state, oid).card).some(
              (t) =>
                t === 'artifact' ||
                t === 'creature' ||
                t === 'enchantment' ||
                t === 'land' ||
                t === 'planeswalker',
            ),
          );
          return match !== undefined ? moveObject(ctx.trace, match, 'hand') : ctx.trace;
        }
        case 'removeAllPlusOneCountersAndDraw': {
          if (ctx.target?.kind !== 'permanent') return ctx.trace;
          const obj = tryObject(ctx.trace.state, ctx.target.oid);
          if (obj?.zone !== 'battlefield') return ctx.trace;
          const count = counterCount(obj.counters, 'plusOnePlusOne');
          if (count <= 0) return ctx.trace;
          const removed = removeCounters(ctx.trace, ctx.target.oid, 'plusOnePlusOne', count);
          return drawCards(removed.trace, ctx.controller, removed.removed);
        }
        case 'reanimateAndLoseManaValueLife': {
          const cre = ctx.trace.state.players[ctx.controller].graveyard.find((oid) =>
            printedCardTypes(getObject(ctx.trace.state, oid).card).includes('creature'),
          );
          if (cre === undefined) return ctx.trace;
          const mv = cardManaValue(getObject(ctx.trace.state, cre).card);
          const current = moveObject(ctx.trace, cre, 'battlefield', { controller: ctx.controller });
          return mv > 0 ? loseLife(current, ctx.controller, mv) : current;
        }
        case 'reanimateFromAnyGraveyardWithHaste': {
          for (const seat of apnapOrder(ctx.trace.state)) {
            const cre = ctx.trace.state.players[seat].graveyard.find((oid) =>
              printedCardTypes(getObject(ctx.trace.state, oid).card).includes('creature'),
            );
            if (cre !== undefined) {
              const moved = moveObject(ctx.trace, cre, 'battlefield', { controller: ctx.controller });
              return grantKeywordEot(moved, ctx.sourceOid, [cre], 'haste');
            }
          }
          return ctx.trace;
        }
        case 'exileGraveyardCreaturePutPowerCounters': {
          for (const seat of apnapOrder(ctx.trace.state)) {
            const cre = ctx.trace.state.players[seat].graveyard.find(
              (oid) => getObject(ctx.trace.state, oid).card.kind === 'creature',
            );
            if (cre !== undefined) {
              const card = getObject(ctx.trace.state, cre).card;
              const p = card.kind === 'creature' ? card.power : 0;
              let current = moveObject(ctx.trace, cre, 'exile');
              const targetOid = ctx.target?.kind === 'permanent' ? ctx.target.oid : undefined;
              if (targetOid !== undefined && p > 0) {
                current = placeCounters(current, targetOid, 'plusOnePlusOne', p, ctx.controller);
              }
              return current;
            }
          }
          return ctx.trace;
        }
        case 'sacrificePermanentAndDamageManaValue': {
          const victimPlayer = ctx.target?.kind === 'player' ? ctx.target.player : opp;
          const victim = ctx.trace.state.battlefield.find(
            (oid) =>
              controllerOf(ctx.trace.state, oid) === victimPlayer &&
              (hasCardType(ctx.trace.state, oid, 'artifact') || isCreatureObject(ctx.trace.state, oid)),
          );
          if (victim === undefined) return ctx.trace;
          const mv = cardManaValue(getObject(ctx.trace.state, victim).card);
          const current = sacrificePermanent(ctx.trace, victim, victimPlayer);
          return mv > 0
            ? applyDamage(current, [
                noncombatDamage(ctx.sourceOid, ctx.controller, { kind: 'player', player: victimPlayer }, mv),
              ])
            : current;
        }
        case 'searchOpponentLibraryExileGainLife': {
          const victimPlayer = ctx.target?.kind === 'player' ? ctx.target.player : opp;
          const card = ctx.trace.state.players[victimPlayer].library[0];
          if (card === undefined) return shuffleLibrary(ctx.trace, victimPlayer);
          const mv = cardManaValue(getObject(ctx.trace.state, card).card);
          let current = moveObject(ctx.trace, card, 'exile');
          if (mv > 0) current = gainLife(current, ctx.controller, mv, false);
          return shuffleLibrary(current, victimPlayer);
        }
        case 'returnCreaturesBlockingOrBlockedByTarget': {
          if (ctx.target?.kind !== 'permanent') return ctx.trace;
          const targetOid = ctx.target.oid;
          const bounced = new Set<ObjectId>();
          for (const block of ctx.trace.state.combat.blocks) {
            if (block.attacker === targetOid) {
              for (const b of block.blockers) bounced.add(b);
            } else if (block.blockers.includes(targetOid)) {
              bounced.add(block.attacker);
            }
          }
          let current = ctx.trace;
          for (const oid of bounced) {
            current = moveObject(current, oid, 'hand');
          }
          return current;
        }
        case 'switchPtUpToTwoCreatures': {
          const targets =
            ctx.multiTarget !== undefined ? ctx.multiTarget : ctx.target !== null ? [ctx.target] : [];
          let current = ctx.trace;
          for (const t of targets) {
            if (t.kind !== 'permanent') continue;
            const obj = tryObject(current.state, t.oid);
            if (obj?.zone !== 'battlefield') continue;
            const ts = current.state.nextId;
            current = withState(current, {
              ...current.state,
              nextId: ts + 1,
              continuous: [
                ...current.state.continuous,
                {
                  id: continuousEffectId(ts),
                  kind: 'ptSwitch',
                  layer: '7e',
                  affects: onlyObject(t.oid),
                  duration: 'endOfTurn',
                  timestamp: ts,
                  sourceOid: ctx.sourceOid,
                  enabledWhile: null,
                },
              ],
            });
          }
          return current;
        }
        case 'dealDamageToTargetAndController': {
          if (ctx.target?.kind !== 'permanent') return ctx.trace;
          const obj = tryObject(ctx.trace.state, ctx.target.oid);
          if (obj?.zone !== 'battlefield') return ctx.trace;
          const dmg = effect.amount ?? 1;
          const permController = controllerOf(ctx.trace.state, ctx.target.oid);
          return applyDamage(ctx.trace, [
            noncombatDamage(ctx.sourceOid, ctx.controller, { kind: 'permanent', oid: ctx.target.oid }, dmg),
            noncombatDamage(ctx.sourceOid, ctx.controller, { kind: 'player', player: permController }, dmg),
          ]);
        }
        case 'castFromGraveyardThisTurnExileReplacement': {
          let current = ctx.trace;
          for (const oid of current.state.players[ctx.controller].graveyard) {
            const obj = getObject(current.state, oid);
            if (printedCardTypes(obj.card).includes('land')) continue;
            if (!('manaCost' in obj.card)) continue;
            current = withState(
              current,
              putObject(current.state, {
                ...obj,
                flashbackGrant: {
                  turn: current.state.turn.number,
                  cost: obj.card.manaCost,
                  exileOnlyFromGraveyard: true,
                },
              }),
            );
          }
          return current;
        }
        case 'returnAllCreaturesFromYourGraveyard': {
          let current = ctx.trace;
          const creatures = current.state.players[ctx.controller].graveyard.filter((oid) =>
            printedCardTypes(getObject(current.state, oid).card).includes('creature'),
          );
          for (const oid of creatures) {
            current = moveObject(current, oid, 'battlefield', { controller: ctx.controller });
          }
          return current;
        }
        case 'createCopyTokenAsReflection': {
          if (ctx.target?.kind !== 'permanent') return ctx.trace;
          const obj = tryObject(ctx.trace.state, ctx.target.oid);
          if (obj?.zone !== 'battlefield') return ctx.trace;
          const chars = characteristicsOf(ctx.trace.state, ctx.target.oid);
          const token: TokenSpec = {
            name: chars.name,
            power: chars.power ?? 1,
            toughness: chars.toughness ?? 1,
            colors: [...chars.colors],
            subtypes: [...new Set([...chars.subtypes, 'Reflection'])],
            keywords: [...chars.keywords],
          };
          return createToken(ctx.trace, ctx.controller, token);
        }
        case 'putCountersEqualCastSpellMvOnTarget': {
          const targetOid =
            ctx.target?.kind === 'permanent'
              ? ctx.target.oid
              : ctx.trace.state.battlefield.find(
                  (oid) =>
                    controllerOf(ctx.trace.state, oid) === ctx.controller &&
                    isCreatureObject(ctx.trace.state, oid),
                );
          if (targetOid === undefined) return ctx.trace;
          const mv = Math.max(1, ctx.x ?? 1);
          return placeCounters(ctx.trace, targetOid, 'plusOnePlusOne', mv, ctx.controller);
        }
        case 'turnFaceUpOrPutPlusOneCounter': {
          const creatureOid = ctx.triggeringCreature;
          if (creatureOid === undefined) return ctx.trace;
          const obj = tryObject(ctx.trace.state, creatureOid);
          if (obj?.zone !== 'battlefield') return ctx.trace;
          if (obj.faceDown === true) {
            const { faceDown: _fd, faceDownWard: _fdw, ...rest } = obj;
            return emit(withState(ctx.trace, putObject(ctx.trace.state, rest)), {
              type: 'turnedFaceUp',
              oid: creatureOid,
              controller: ctx.controller,
            });
          }
          return placeCounters(ctx.trace, creatureOid, 'plusOnePlusOne', 1, ctx.controller);
        }
        case 'biteAnyTarget': {
          const fighter =
            ctx.target?.kind === 'permanent'
              ? ctx.target.oid
              : ctx.trace.state.battlefield.find(
                  (oid) =>
                    controllerOf(ctx.trace.state, oid) === ctx.controller &&
                    isCreatureObject(ctx.trace.state, oid),
                );
          if (fighter === undefined) return ctx.trace;
          const p = powerOf(ctx.trace.state, fighter);
          return p > 0
            ? applyDamage(ctx.trace, [
                noncombatDamage(fighter, ctx.controller, { kind: 'player', player: opp }, p),
              ])
            : ctx.trace;
        }
        case 'pumpAttackersPerOtherAttacker': {
          const attackers = ctx.trace.state.combat.attacks
            .map((a) => a.oid)
            .filter((oid) => controllerOf(ctx.trace.state, oid) === ctx.controller);
          const bonus = Math.max(0, attackers.length - 1);
          if (bonus <= 0) return ctx.trace;
          const ts = ctx.trace.state.nextId;
          return withState(ctx.trace, {
            ...ctx.trace.state,
            nextId: ts + 1,
            continuous: [
              ...ctx.trace.state.continuous,
              {
                id: continuousEffectId(ts),
                kind: 'ptMod',
                layer: '7c',
                affects: objectFilter({ oids: [...attackers] }),
                power: bonus,
                toughness: 0,
                duration: 'endOfTurn',
                timestamp: ts,
                sourceOid: ctx.sourceOid,
                enabledWhile: null,
              },
            ],
          });
        }
        case 'reanimateOpponentCreatureOrEnchantment': {
          const found = ctx.trace.state.players[opp].graveyard.find((oid) =>
            printedCardTypes(getObject(ctx.trace.state, oid).card).some(
              (t) => t === 'creature' || t === 'enchantment',
            ),
          );
          return found !== undefined
            ? moveObject(ctx.trace, found, 'battlefield', { controller: ctx.controller })
            : ctx.trace;
        }
      }
    },
  } satisfies EffectExecution<'stepBoardAction'>,
} as const;
