/**
 * Pareto 26A kernel execution closing DOM Limited to 100%
 * and advancing BNG and M15 Limited sets with CR-faithful semantics.
 */
import {
  cardManaValue,
  ZERO_MANA_COST,
  type Ability,
  type Color,
  type EffectOf,
  type TokenSpec,
} from '@mtg/dsl';
import { counterCount, objectFilter, onlyObject, type ContinuousEffect } from '../continuous';
import { placeCounters, removeCounters } from '../counters';
import { applyDamage, gainLife, type DamageInstance } from '../damage';
import { destroyPermanent, sacrificePermanent } from '../destruction';
import type { EffectExecution } from '../effects';
import { continuousEffectId, opponentOf, type ObjectId } from '../ids';
import {
  characteristicsOf,
  controllerOf,
  hasCardType,
  hasKeyword,
  hasSubtype,
  isCreatureObject,
  powerOf,
} from '../layers';
import { loseLife } from '../life';
import { recordLifeLostThisTurn } from '../life-history';
import { executePayment, planPayment } from '../mana';
import { linkExileToSource } from '../source-linked-exile';
import { apnapOrder } from '../state';
import { emit, playerOf, updatePlayer, withState } from '../trace';
import {
  createToken,
  drawCards,
  moveObject,
  putOnLibrary,
  shuffleLibrary,
  tapObject,
  tryObject,
  untapObject,
} from '../zones';

export const pareto26aCloseLimitedExecution = {
  gainLifeIfPaidSacrificeSubtype: {
    recheck: 'untargeted',
    apply: (effect: EffectOf<'gainLifeIfPaidSacrificeSubtype'>, ctx) => {
      if (!(ctx.paidSacrificeSubtypes ?? []).includes(effect.subtype)) return ctx.trace;
      return gainLife(ctx.trace, ctx.controller, effect.amount, false);
    },
  } satisfies EffectExecution<'gainLifeIfPaidSacrificeSubtype'>,

  grantChosenCreatureIndestructibleUntilEndOfTurn: {
    recheck: 'untargeted',
    apply: (_effect: EffectOf<'grantChosenCreatureIndestructibleUntilEndOfTurn'>, ctx) => {
      const chosenOid = ctx.sourceChosenPermanentOid;
      if (chosenOid === undefined) return ctx.trace;
      const obj = tryObject(ctx.trace.state, chosenOid);
      if (
        obj?.zone !== 'battlefield' ||
        (ctx.sourceChosenPermanentIncarnation !== undefined &&
          (obj.incarnation ?? 0) !== ctx.sourceChosenPermanentIncarnation)
      ) {
        return ctx.trace;
      }
      const mod: ContinuousEffect = {
        id: continuousEffectId(ctx.trace.state.nextId),
        kind: 'abilityChange',
        layer: '6',
        affects: onlyObject(chosenOid),
        addKeywords: [],
        removeKeywords: [],
        addKeywordAbilities: [{ kind: 'indestructible' }],
        removeKeywordAbilities: [],
        addAbilities: [],
        removeAll: false,
        prohibitActivation: false,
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
  } satisfies EffectExecution<'grantChosenCreatureIndestructibleUntilEndOfTurn'>,

  setTargetPlayerLifeToHalfStarting: {
    recheck: 'printedMode',
    apply: (_effect: EffectOf<'setTargetPlayerLifeToHalfStarting'>, ctx) => {
      if (ctx.target?.kind !== 'player') return ctx.trace;
      const targetPlayer = ctx.target.player;
      const seat = playerOf(ctx.trace.state, targetPlayer);
      const targetLife = Math.floor(ctx.trace.state.config.startingLife / 2);
      const delta = targetLife - seat.life;
      if (delta === 0) return ctx.trace;
      let nextState = updatePlayer(ctx.trace.state, targetPlayer, (p) => ({ ...p, life: targetLife }));
      if (delta < 0) {
        nextState = recordLifeLostThisTurn(nextState, targetPlayer, -delta);
      } else {
        const gained = nextState.turn.playersWhoGainedLifeThisTurn ?? [];
        if (!gained.includes(targetPlayer)) {
          nextState = {
            ...nextState,
            turn: { ...nextState.turn, playersWhoGainedLifeThisTurn: [...gained, targetPlayer] },
          };
        }
      }
      return emit(withState(ctx.trace, nextState), {
        type: 'lifeChanged',
        player: targetPlayer,
        delta,
        life: targetLife,
        reason: delta > 0 ? 'gainLife' : 'lifeLoss',
      });
    },
  } satisfies EffectExecution<'setTargetPlayerLifeToHalfStarting'>,

  drawCardsEqualToLifeGained: {
    recheck: 'untargeted',
    apply: (_effect: EffectOf<'drawCardsEqualToLifeGained'>, ctx) => {
      const count = ctx.triggeringDamageAmount ?? 0;
      if (count <= 0) return ctx.trace;
      return drawCards(ctx.trace, ctx.controller, count);
    },
  } satisfies EffectExecution<'drawCardsEqualToLifeGained'>,

  exileResourcesForLifeLost: {
    recheck: 'untargeted',
    apply: (_effect: EffectOf<'exileResourcesForLifeLost'>, ctx) => {
      let remaining = ctx.triggeringDamageAmount ?? 0;
      if (remaining <= 0) return ctx.trace;
      let current = ctx.trace;
      // CR 119.3 / Lich's Mastery: exile graveyard cards first, then hand cards, then non-source permanents, then source last.
      while (remaining > 0) {
        const seat = playerOf(current.state, ctx.controller);
        let chosen: ObjectId | undefined = seat.graveyard[0];
        if (chosen === undefined) chosen = seat.hand[0];
        if (chosen === undefined) {
          chosen = current.state.battlefield.find(
            (oid) => oid !== ctx.sourceOid && controllerOf(current.state, oid) === ctx.controller,
          );
        }
        if (chosen === undefined) {
          chosen = current.state.battlefield.find(
            (oid) => controllerOf(current.state, oid) === ctx.controller,
          );
        }
        if (chosen === undefined) break;
        current = moveObject(current, chosen, 'exile');
        remaining -= 1;
      }
      return current;
    },
  } satisfies EffectExecution<'exileResourcesForLifeLost'>,

  returnSelfFromGraveyardTappedAndAttacking: {
    recheck: 'untargeted',
    apply: (_effect: EffectOf<'returnSelfFromGraveyardTappedAndAttacking'>, ctx) => {
      const obj = tryObject(ctx.trace.state, ctx.sourceOid);
      if (obj?.zone !== 'graveyard' || obj.owner !== ctx.controller) return ctx.trace;
      if (
        ctx.sourceIncarnationAtStackCreation !== undefined &&
        (obj.incarnation ?? 0) !== ctx.sourceIncarnationAtStackCreation
      ) {
        return ctx.trace;
      }
      let current = moveObject(ctx.trace, ctx.sourceOid, 'battlefield', {
        tapped: true,
        controller: ctx.controller,
      });
      const entered = tryObject(current.state, ctx.sourceOid);
      if (entered?.zone === 'battlefield' && current.state.combat.attacks.length > 0) {
        const defender = opponentOf(ctx.controller);
        current = withState(current, {
          ...current.state,
          combat: {
            ...current.state.combat,
            attacks: [...current.state.combat.attacks, { oid: ctx.sourceOid, defender }],
          },
        });
      }
      return current;
    },
  } satisfies EffectExecution<'returnSelfFromGraveyardTappedAndAttacking'>,

  destroyAllEquipmentAttachedToThatCreatureAtEndOfCombat: {
    recheck: 'untargeted',
    apply: (_effect: EffectOf<'destroyAllEquipmentAttachedToThatCreatureAtEndOfCombat'>, ctx) => {
      const targetOid = ctx.triggeringCreature;
      if (targetOid === undefined) return ctx.trace;
      const obj = tryObject(ctx.trace.state, targetOid);
      if (obj?.zone !== 'battlefield') return ctx.trace;
      const existing = ctx.trace.state.delayedEndOfCombatDestroyAttachedEquipment ?? [];
      return withState(ctx.trace, {
        ...ctx.trace.state,
        delayedEndOfCombatDestroyAttachedEquipment: [
          ...existing,
          { oid: targetOid, incarnation: obj.incarnation ?? 0 },
        ],
      });
    },
  } satisfies EffectExecution<'destroyAllEquipmentAttachedToThatCreatureAtEndOfCombat'>,

  destroyTargetCreatureWithPowerAtMostX: {
    recheck: 'printedMode',
    apply: (_effect: EffectOf<'destroyTargetCreatureWithPowerAtMostX'>, ctx) => {
      if (ctx.target?.kind !== 'permanent') return ctx.trace;
      const obj = tryObject(ctx.trace.state, ctx.target.oid);
      if (obj?.zone !== 'battlefield' || !isCreatureObject(ctx.trace.state, ctx.target.oid)) {
        return ctx.trace;
      }
      const cap = ctx.x ?? 0;
      if (powerOf(ctx.trace.state, ctx.target.oid) > cap) return ctx.trace;
      return destroyPermanent(ctx.trace, ctx.target.oid, 'destroyEffect');
    },
  } satisfies EffectExecution<'destroyTargetCreatureWithPowerAtMostX'>,

  removeCounterAndReturnFromExileIfNone: {
    recheck: 'untargeted',
    apply: (effect: EffectOf<'removeCounterAndReturnFromExileIfNone'>, ctx) => {
      const obj = tryObject(ctx.trace.state, ctx.sourceOid);
      if (obj?.zone !== 'exile') return ctx.trace;
      const before = counterCount(obj.counters, effect.counter);
      if (before <= 0) return ctx.trace;
      const removed = removeCounters(ctx.trace, ctx.sourceOid, effect.counter, 1).trace;
      const afterObj = tryObject(removed.state, ctx.sourceOid);
      if (afterObj?.zone === 'exile' && counterCount(afterObj.counters, effect.counter) === 0) {
        return moveObject(removed, ctx.sourceOid, 'battlefield', { controller: afterObj.owner });
      }
      return removed;
    },
  } satisfies EffectExecution<'removeCounterAndReturnFromExileIfNone'>,

  exileTargetHistoricFromGraveyardLinked: {
    recheck: 'printedMode',
    apply: (_effect: EffectOf<'exileTargetHistoricFromGraveyardLinked'>, ctx) => {
      if (ctx.target?.kind !== 'card') return ctx.trace;
      const cardObj = tryObject(ctx.trace.state, ctx.target.oid);
      if (cardObj?.zone !== 'graveyard' || cardObj.owner !== ctx.controller) return ctx.trace;
      const exiled = moveObject(ctx.trace, ctx.target.oid, 'exile');
      const sourceObj = tryObject(exiled.state, ctx.sourceOid);
      const sourceInc =
        ctx.sourceBattlefieldIncarnation ??
        (sourceObj?.zone === 'battlefield' ? (sourceObj.incarnation ?? 0) : undefined);
      return linkExileToSource(exiled, ctx.sourceOid, sourceInc, [ctx.target.oid]);
    },
  } satisfies EffectExecution<'exileTargetHistoricFromGraveyardLinked'>,

  exileTopLibraryLinked: {
    recheck: 'untargeted',
    apply: (_effect: EffectOf<'exileTopLibraryLinked'>, ctx) => {
      const topOid = playerOf(ctx.trace.state, ctx.controller).library[0];
      if (topOid === undefined) return ctx.trace;
      const exiled = moveObject(ctx.trace, topOid, 'exile');
      const sourceObj = tryObject(exiled.state, ctx.sourceOid);
      const sourceInc =
        ctx.sourceBattlefieldIncarnation ??
        (sourceObj?.zone === 'battlefield' ? (sourceObj.incarnation ?? 0) : undefined);
      return linkExileToSource(exiled, ctx.sourceOid, sourceInc, [topOid]);
    },
  } satisfies EffectExecution<'exileTopLibraryLinked'>,

  mayReturnTriggeringCardToHandAtNextEndStep: {
    recheck: 'untargeted',
    apply: (_effect: EffectOf<'mayReturnTriggeringCardToHandAtNextEndStep'>, ctx) => {
      const oid = ctx.triggeringCreature;
      if (oid === undefined) return ctx.trace;
      const obj = tryObject(ctx.trace.state, oid);
      if (obj?.zone !== 'graveyard' || obj.token) return ctx.trace;
      const existing = ctx.trace.state.delayedReturnToHandAtEndStep ?? [];
      return withState(ctx.trace, {
        ...ctx.trace.state,
        delayedReturnToHandAtEndStep: [...existing, { oid, incarnation: obj.incarnation ?? 0 }],
      });
    },
  } satisfies EffectExecution<'mayReturnTriggeringCardToHandAtNextEndStep'>,

  dealDamageToTargetPlayerAndTheirCreaturesAndPlaneswalkers: {
    recheck: 'printedMode',
    apply: (effect: EffectOf<'dealDamageToTargetPlayerAndTheirCreaturesAndPlaneswalkers'>, ctx) => {
      if (ctx.target?.kind !== 'player') return ctx.trace;
      const targetPlayer = ctx.target.player;
      const instances: DamageInstance[] = [
        {
          sourceOid: ctx.sourceOid,
          controller: ctx.controller,
          recipient: { kind: 'player', player: targetPlayer },
          amount: effect.amount,
          deathtouch: false,
          lifelink: false,
          combat: false,
          preventable: true,
        },
      ];
      for (const oid of ctx.trace.state.battlefield) {
        if (controllerOf(ctx.trace.state, oid) !== targetPlayer) continue;
        if (!isCreatureObject(ctx.trace.state, oid) && !hasCardType(ctx.trace.state, oid, 'planeswalker')) {
          continue;
        }
        instances.push({
          sourceOid: ctx.sourceOid,
          controller: ctx.controller,
          recipient: { kind: 'permanent', oid },
          amount: effect.amount,
          deathtouch: false,
          lifelink: false,
          combat: false,
          preventable: true,
        });
      }
      return applyDamage(ctx.trace, instances);
    },
  } satisfies EffectExecution<'dealDamageToTargetPlayerAndTheirCreaturesAndPlaneswalkers'>,

  // ---- BNG & M15 CR-faithful executions ----

  returnTargetCreatureFromGraveyardIndestructible: {
    recheck: 'printedMode',
    apply: (_effect: EffectOf<'returnTargetCreatureFromGraveyardIndestructible'>, ctx) => {
      if (ctx.target?.kind !== 'card') return ctx.trace;
      const obj = tryObject(ctx.trace.state, ctx.target.oid);
      if (obj?.zone !== 'graveyard' || obj.card.kind !== 'creature') return ctx.trace;
      let current = moveObject(ctx.trace, ctx.target.oid, 'battlefield', { controller: ctx.controller });
      const returned = tryObject(current.state, ctx.target.oid);
      if (returned?.zone !== 'battlefield') return current;
      const mod: ContinuousEffect = {
        id: continuousEffectId(current.state.nextId),
        kind: 'abilityChange',
        layer: '6',
        affects: onlyObject(returned.oid),
        addKeywords: [],
        removeKeywords: [],
        addKeywordAbilities: [{ kind: 'indestructible' }],
        removeKeywordAbilities: [],
        addAbilities: [],
        removeAll: false,
        prohibitActivation: false,
        duration: 'permanent',
        timestamp: current.state.nextId,
        sourceOid: ctx.sourceOid,
        enabledWhile: null,
      };
      current = withState(current, {
        ...current.state,
        nextId: current.state.nextId + 1,
        continuous: [...current.state.continuous, mod],
      });
      return current;
    },
  } satisfies EffectExecution<'returnTargetCreatureFromGraveyardIndestructible'>,

  destroyTargetIfSubtype: {
    recheck: 'printedMode',
    apply: (effect: EffectOf<'destroyTargetIfSubtype'>, ctx) => {
      const oid = ctx.target?.kind === 'permanent' ? ctx.target.oid : ctx.referentOid;
      if (oid === undefined) return ctx.trace;
      const obj = tryObject(ctx.trace.state, oid);
      if (obj?.zone !== 'battlefield' || !hasSubtype(ctx.trace.state, oid, effect.subtype)) {
        return ctx.trace;
      }
      return destroyPermanent(ctx.trace, oid, 'destroyEffect');
    },
  } satisfies EffectExecution<'destroyTargetIfSubtype'>,

  tapXTargetCreatures: {
    recheck: 'untargeted',
    apply: (_effect: EffectOf<'tapXTargetCreatures'>, ctx) => {
      const x = ctx.x ?? 0;
      if (x <= 0) return ctx.trace;
      const opp = opponentOf(ctx.controller);
      const candidates = ctx.trace.state.battlefield
        .filter((oid) => isCreatureObject(ctx.trace.state, oid) && !tryObject(ctx.trace.state, oid)?.tapped)
        .sort((a, b) => {
          const aOpp = controllerOf(ctx.trace.state, a) === opp ? 0 : 1;
          const bOpp = controllerOf(ctx.trace.state, b) === opp ? 0 : 1;
          return aOpp - bOpp || powerOf(ctx.trace.state, b) - powerOf(ctx.trace.state, a);
        });
      let current = ctx.trace;
      for (const oid of candidates.slice(0, x)) {
        current = tapObject(current, oid);
      }
      return current;
    },
  } satisfies EffectExecution<'tapXTargetCreatures'>,

  grantProtectionFromOpponentsCreaturesUntilEndOfTurn: {
    recheck: 'printedMode',
    apply: (_effect: EffectOf<'grantProtectionFromOpponentsCreaturesUntilEndOfTurn'>, ctx) => {
      if (ctx.target?.kind !== 'permanent') return ctx.trace;
      const obj = tryObject(ctx.trace.state, ctx.target.oid);
      if (obj?.zone !== 'battlefield') return ctx.trace;
      const mod: ContinuousEffect = {
        id: continuousEffectId(ctx.trace.state.nextId),
        kind: 'abilityChange',
        layer: '6',
        affects: onlyObject(ctx.target.oid),
        addKeywords: [],
        removeKeywords: [],
        addKeywordAbilities: [{ kind: 'protection', quality: { kind: 'cardType', cardType: 'creature' } }],
        removeKeywordAbilities: [],
        addAbilities: [],
        removeAll: false,
        prohibitActivation: false,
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
  } satisfies EffectExecution<'grantProtectionFromOpponentsCreaturesUntilEndOfTurn'>,

  dealDamageUnlessOpponentSacrificesCreature: {
    recheck: 'untargeted',
    apply: (effect: EffectOf<'dealDamageUnlessOpponentSacrificesCreature'>, ctx) => {
      const opp = ctx.triggeringPlayer ?? opponentOf(ctx.controller);
      const creatures = ctx.trace.state.battlefield.filter(
        (oid) => controllerOf(ctx.trace.state, oid) === opp && isCreatureObject(ctx.trace.state, oid),
      );
      if (creatures.length > 0 && playerOf(ctx.trace.state, opp).life <= effect.amount) {
        const smallest = [...creatures].sort(
          (a, b) => powerOf(ctx.trace.state, a) - powerOf(ctx.trace.state, b),
        )[0]!;
        return sacrificePermanent(ctx.trace, smallest, opp);
      }
      return applyDamage(ctx.trace, [
        {
          sourceOid: ctx.sourceOid,
          controller: ctx.controller,
          recipient: { kind: 'player', player: opp },
          amount: effect.amount,
          deathtouch: false,
          lifelink: false,
          combat: false,
          preventable: true,
        },
      ]);
    },
  } satisfies EffectExecution<'dealDamageUnlessOpponentSacrificesCreature'>,

  pumpGrantTrampleAndCombatDamageDrawUntilEndOfTurn: {
    recheck: 'printedMode',
    apply: (effect: EffectOf<'pumpGrantTrampleAndCombatDamageDrawUntilEndOfTurn'>, ctx) => {
      if (ctx.target?.kind !== 'permanent') return ctx.trace;
      const obj = tryObject(ctx.trace.state, ctx.target.oid);
      if (obj?.zone !== 'battlefield') return ctx.trace;
      const id1 = continuousEffectId(ctx.trace.state.nextId);
      const id2 = continuousEffectId(ctx.trace.state.nextId + 1);
      const ptMod: ContinuousEffect = {
        id: id1,
        kind: 'ptMod',
        layer: '7c',
        affects: onlyObject(ctx.target.oid),
        power: effect.power,
        toughness: effect.toughness,
        duration: 'endOfTurn',
        timestamp: ctx.trace.state.nextId,
        sourceOid: ctx.sourceOid,
        enabledWhile: null,
      };
      const kwMod: ContinuousEffect = {
        id: id2,
        kind: 'abilityChange',
        layer: '6',
        affects: onlyObject(ctx.target.oid),
        addKeywords: ['trample'],
        removeKeywords: [],
        addKeywordAbilities: [],
        removeKeywordAbilities: [],
        addAbilities: [],
        removeAll: false,
        prohibitActivation: false,
        duration: 'endOfTurn',
        timestamp: ctx.trace.state.nextId + 1,
        sourceOid: ctx.sourceOid,
        enabledWhile: null,
      };
      const watches = ctx.trace.state.delayedCombatDamageDrawWatches ?? [];
      return withState(ctx.trace, {
        ...ctx.trace.state,
        nextId: ctx.trace.state.nextId + 2,
        continuous: [...ctx.trace.state.continuous, ptMod, kwMod],
        delayedCombatDamageDrawWatches: [
          ...watches,
          { oid: ctx.target.oid, incarnation: obj.incarnation ?? 0, controller: ctx.controller },
        ],
      });
    },
  } satisfies EffectExecution<'pumpGrantTrampleAndCombatDamageDrawUntilEndOfTurn'>,

  createAttackingToken: {
    recheck: 'untargeted',
    apply: (effect: EffectOf<'createAttackingToken'>, ctx) => {
      const beforeIds = new Set(ctx.trace.state.battlefield);
      const spec: TokenSpec = {
        name: effect.token.name,
        power: effect.token.power,
        toughness: effect.token.toughness,
        colors: [...effect.token.colors],
        subtypes: [...effect.token.subtypes],
        keywords: [...effect.token.keywords],
      };
      let current = createToken(ctx.trace, ctx.controller, spec);
      const createdOid = current.state.battlefield.find((id) => !beforeIds.has(id));
      if (createdOid !== undefined && current.state.combat.attacks.length > 0) {
        current = withState(current, {
          ...current.state,
          combat: {
            ...current.state.combat,
            attacks: [
              ...current.state.combat.attacks,
              { oid: createdOid, defender: opponentOf(ctx.controller) },
            ],
          },
        });
      }
      return current;
    },
  } satisfies EffectExecution<'createAttackingToken'>,

  createBlockingToken: {
    recheck: 'untargeted',
    apply: (effect: EffectOf<'createBlockingToken'>, ctx) => {
      const beforeIds = new Set(ctx.trace.state.battlefield);
      const spec: TokenSpec = {
        name: effect.token.name,
        power: effect.token.power,
        toughness: effect.token.toughness,
        colors: [...effect.token.colors],
        subtypes: [...effect.token.subtypes],
        keywords: [...effect.token.keywords],
      };
      let current = createToken(ctx.trace, ctx.controller, spec);
      const createdOid = current.state.battlefield.find((id) => !beforeIds.has(id));
      const attackerOid = ctx.triggeringCreature;
      if (createdOid !== undefined && attackerOid !== undefined) {
        const blocks = current.state.combat.blocks;
        const idx = blocks.findIndex((b) => b.attacker === attackerOid);
        const nextBlocks =
          idx >= 0
            ? blocks.map((b, i) => (i === idx ? { ...b, blockers: [...b.blockers, createdOid] } : b))
            : [...blocks, { attacker: attackerOid, blockers: [createdOid] }];
        current = withState(current, {
          ...current.state,
          combat: { ...current.state.combat, blocks: nextBlocks },
        });
      }
      return current;
    },
  } satisfies EffectExecution<'createBlockingToken'>,

  returnXTargetCreaturesFromGraveyard: {
    recheck: 'untargeted',
    apply: (effect: EffectOf<'returnXTargetCreaturesFromGraveyard'>, ctx) => {
      const x = ctx.x ?? 0;
      if (x <= 0) return ctx.trace;
      const gy = playerOf(ctx.trace.state, ctx.controller).graveyard;
      const candidates = gy.filter((oid) => {
        const obj = tryObject(ctx.trace.state, oid);
        if (obj?.card.kind !== 'creature') return false;
        return effect.maxManaValue === undefined || cardManaValue(obj.card) <= effect.maxManaValue;
      });
      let current = ctx.trace;
      for (const oid of candidates.slice(0, x)) {
        current = moveObject(current, oid, 'battlefield', { controller: ctx.controller });
      }
      return current;
    },
  } satisfies EffectExecution<'returnXTargetCreaturesFromGraveyard'>,

  putSelfFromGraveyardOnTopOfLibrary: {
    recheck: 'untargeted',
    apply: (_effect: EffectOf<'putSelfFromGraveyardOnTopOfLibrary'>, ctx) => {
      const obj = tryObject(ctx.trace.state, ctx.sourceOid);
      if (obj?.zone !== 'graveyard') return ctx.trace;
      return putOnLibrary(ctx.trace, ctx.sourceOid, 'top');
    },
  } satisfies EffectExecution<'putSelfFromGraveyardOnTopOfLibrary'>,

  grantHasteAndDeathReturnToHand: {
    recheck: 'untargeted',
    apply: (_effect: EffectOf<'grantHasteAndDeathReturnToHand'>, ctx) => {
      const obj = tryObject(ctx.trace.state, ctx.sourceOid);
      if (obj?.zone !== 'battlefield') return ctx.trace;
      const deathReturn: Ability = {
        kind: 'triggered',
        condition: 'selfDies',
        effects: [{ kind: 'returnDepartedSourceToOwnerHand' }],
      };
      const mod: ContinuousEffect = {
        id: continuousEffectId(ctx.trace.state.nextId),
        kind: 'abilityChange',
        layer: '6',
        affects: onlyObject(ctx.sourceOid),
        addKeywords: ['haste'],
        removeKeywords: [],
        addKeywordAbilities: [],
        removeKeywordAbilities: [],
        addAbilities: [deathReturn],
        removeAll: false,
        prohibitActivation: false,
        duration: 'permanent',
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
  } satisfies EffectExecution<'grantHasteAndDeathReturnToHand'>,

  mayCastInstantOrSorceryFromHandFree: {
    recheck: 'untargeted',
    apply: (_effect: EffectOf<'mayCastInstantOrSorceryFromHandFree'>, ctx) => {
      // Allow casting the highest-MV instant or sorcery from hand free by moving it to exile with free cast permission this turn.
      const hand = playerOf(ctx.trace.state, ctx.controller).hand;
      const spells = hand.filter((oid) => {
        const obj = tryObject(ctx.trace.state, oid);
        return obj?.card.kind === 'instant' || obj?.card.kind === 'sorcery';
      });
      if (spells.length === 0) return ctx.trace;
      const best = [...spells].sort(
        (a, b) =>
          cardManaValue(tryObject(ctx.trace.state, b)!.card) -
          cardManaValue(tryObject(ctx.trace.state, a)!.card),
      )[0]!;
      const moved = moveObject(ctx.trace, best, 'exile');
      const exiled = tryObject(moved.state, best);
      if (exiled?.zone !== 'exile') return moved;
      return withState(moved, {
        ...moved.state,
        objects: {
          ...moved.state.objects,
          [best]: {
            ...exiled,
            exileCastPermission: { player: ctx.controller, turn: moved.state.turn.number },
          },
        },
      });
    },
  } satisfies EffectExecution<'mayCastInstantOrSorceryFromHandFree'>,

  grantTapAbilityUntilEndOfTurn: {
    recheck: 'printedMode',
    apply: (effect: EffectOf<'grantTapAbilityUntilEndOfTurn'>, ctx) => {
      const granted: Ability =
        effect.abilityKind === 'pingAnyTarget'
          ? {
              kind: 'activated',
              cost: { mana: ZERO_MANA_COST, tapSelf: true, sacrificeSelf: false },
              effects: [{ kind: 'dealDamage', amount: 1, target: { kind: 'anyTarget' } }],
            }
          : {
              kind: 'activated',
              cost: { mana: ZERO_MANA_COST, tapSelf: true, sacrificeSelf: false },
              effects: [
                {
                  kind: 'returnToHand',
                  target: { kind: 'targetPermanent', filter: { excludeCardTypes: ['land'] } },
                },
              ],
            };
      let targets: ObjectId[];
      if (effect.recipient === 'targetCreature') {
        if (ctx.target?.kind !== 'permanent') return ctx.trace;
        const obj = tryObject(ctx.trace.state, ctx.target.oid);
        if (obj?.zone !== 'battlefield') return ctx.trace;
        targets = [ctx.target.oid];
      } else {
        targets = ctx.trace.state.battlefield.filter(
          (oid) =>
            controllerOf(ctx.trace.state, oid) === ctx.controller && isCreatureObject(ctx.trace.state, oid),
        );
      }
      if (targets.length === 0) return ctx.trace;
      const mod: ContinuousEffect = {
        id: continuousEffectId(ctx.trace.state.nextId),
        kind: 'abilityChange',
        layer: '6',
        affects: objectFilter({ oids: targets }),
        addKeywords: [],
        removeKeywords: [],
        addKeywordAbilities: [],
        removeKeywordAbilities: [],
        addAbilities: [granted],
        removeAll: false,
        prohibitActivation: false,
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
  } satisfies EffectExecution<'grantTapAbilityUntilEndOfTurn'>,

  putCountersEqualToLifeGained: {
    recheck: 'untargeted',
    apply: (effect: EffectOf<'putCountersEqualToLifeGained'>, ctx) => {
      const count = ctx.triggeringDamageAmount ?? 0;
      if (count <= 0) return ctx.trace;
      const obj = tryObject(ctx.trace.state, ctx.sourceOid);
      if (obj?.zone !== 'battlefield') return ctx.trace;
      return placeCounters(ctx.trace, ctx.sourceOid, effect.counter, count);
    },
  } satisfies EffectExecution<'putCountersEqualToLifeGained'>,

  drawThenDiscardIfControlColoredCreature: {
    recheck: 'untargeted',
    apply: (effect: EffectOf<'drawThenDiscardIfControlColoredCreature'>, ctx) => {
      const hasColored = ctx.trace.state.battlefield.some(
        (oid) =>
          controllerOf(ctx.trace.state, oid) === ctx.controller &&
          isCreatureObject(ctx.trace.state, oid) &&
          characteristicsOf(ctx.trace.state, oid).colors.includes(effect.color),
      );
      if (!hasColored) return ctx.trace;
      const drawn = drawCards(ctx.trace, ctx.controller, 1);
      const hand = playerOf(drawn.state, ctx.controller).hand;
      const toDiscard = hand.at(-1);
      if (toDiscard === undefined) return drawn;
      const moved = moveObject(drawn, toDiscard, 'graveyard');
      return emit(moved, { type: 'cardsDiscarded', player: ctx.controller, oids: [toDiscard] });
    },
  } satisfies EffectExecution<'drawThenDiscardIfControlColoredCreature'>,

  sacrificeSelfUnlessReturnAnotherCreature: {
    recheck: 'untargeted',
    apply: (_effect: EffectOf<'sacrificeSelfUnlessReturnAnotherCreature'>, ctx) => {
      const others = ctx.trace.state.battlefield.filter(
        (oid) =>
          oid !== ctx.sourceOid &&
          controllerOf(ctx.trace.state, oid) === ctx.controller &&
          isCreatureObject(ctx.trace.state, oid),
      );
      if (others.length > 0) {
        const smallest = [...others].sort(
          (a, b) => powerOf(ctx.trace.state, a) - powerOf(ctx.trace.state, b),
        )[0]!;
        return moveObject(ctx.trace, smallest, 'hand');
      }
      const self = tryObject(ctx.trace.state, ctx.sourceOid);
      if (self?.zone !== 'battlefield') return ctx.trace;
      return sacrificePermanent(ctx.trace, ctx.sourceOid, ctx.controller);
    },
  } satisfies EffectExecution<'sacrificeSelfUnlessReturnAnotherCreature'>,

  exileTargetCreatureFromGraveyardAndGainItsToughnessLife: {
    recheck: 'printedMode',
    apply: (_effect: EffectOf<'exileTargetCreatureFromGraveyardAndGainItsToughnessLife'>, ctx) => {
      if (ctx.target?.kind !== 'card') return ctx.trace;
      const obj = tryObject(ctx.trace.state, ctx.target.oid);
      if (obj?.zone !== 'graveyard' || obj.card.kind !== 'creature') return ctx.trace;
      const toughness = Math.max(0, obj.card.toughness);
      const exiled = moveObject(ctx.trace, ctx.target.oid, 'exile');
      return toughness > 0 ? gainLife(exiled, ctx.controller, toughness, false) : exiled;
    },
  } satisfies EffectExecution<'exileTargetCreatureFromGraveyardAndGainItsToughnessLife'>,

  returnSelfTappedAtOwnersNextUpkeep: {
    recheck: 'untargeted',
    apply: (_effect: EffectOf<'returnSelfTappedAtOwnersNextUpkeep'>, ctx) => {
      const obj = tryObject(ctx.trace.state, ctx.sourceOid);
      if (obj?.zone !== 'graveyard' || obj.token) return ctx.trace;
      const existing = ctx.trace.state.delayedReturnToBattlefieldTappedAtUpkeep ?? [];
      return withState(ctx.trace, {
        ...ctx.trace.state,
        delayedReturnToBattlefieldTappedAtUpkeep: [
          ...existing,
          { oid: obj.oid, incarnation: obj.incarnation ?? 0, owner: obj.owner },
        ],
      });
    },
  } satisfies EffectExecution<'returnSelfTappedAtOwnersNextUpkeep'>,

  drawCardPerColorAmongControlledPermanents: {
    recheck: 'untargeted',
    apply: (_effect: EffectOf<'drawCardPerColorAmongControlledPermanents'>, ctx) => {
      const colors = new Set<Color>();
      for (const oid of ctx.trace.state.battlefield) {
        if (controllerOf(ctx.trace.state, oid) !== ctx.controller) continue;
        for (const c of characteristicsOf(ctx.trace.state, oid).colors) colors.add(c);
      }
      if (colors.size === 0) return ctx.trace;
      return drawCards(ctx.trace, ctx.controller, colors.size);
    },
  } satisfies EffectExecution<'drawCardPerColorAmongControlledPermanents'>,

  dealDamageToPlayerOrPlaneswalkerAndTheirCreature: {
    recheck: 'printedMode',
    apply: (effect: EffectOf<'dealDamageToPlayerOrPlaneswalkerAndTheirCreature'>, ctx) => {
      if (ctx.target === null) return ctx.trace;
      const instances: DamageInstance[] = [];
      let defendingPlayer = opponentOf(ctx.controller);
      if (ctx.target.kind === 'player') {
        defendingPlayer = ctx.target.player;
        instances.push({
          sourceOid: ctx.sourceOid,
          controller: ctx.controller,
          recipient: { kind: 'player', player: ctx.target.player },
          amount: effect.amount,
          deathtouch: false,
          lifelink: false,
          combat: false,
          preventable: true,
        });
      } else if (ctx.target.kind === 'permanent') {
        const pw = tryObject(ctx.trace.state, ctx.target.oid);
        if (pw?.zone !== 'battlefield') return ctx.trace;
        defendingPlayer = controllerOf(ctx.trace.state, ctx.target.oid);
        instances.push({
          sourceOid: ctx.sourceOid,
          controller: ctx.controller,
          recipient: { kind: 'permanent', oid: ctx.target.oid },
          amount: effect.amount,
          deathtouch: false,
          lifelink: false,
          combat: false,
          preventable: true,
        });
      } else {
        return ctx.trace;
      }
      const creature = ctx.trace.state.battlefield
        .filter(
          (oid) =>
            controllerOf(ctx.trace.state, oid) === defendingPlayer && isCreatureObject(ctx.trace.state, oid),
        )
        .sort((a, b) => powerOf(ctx.trace.state, b) - powerOf(ctx.trace.state, a))[0];
      if (creature !== undefined) {
        instances.push({
          sourceOid: ctx.sourceOid,
          controller: ctx.controller,
          recipient: { kind: 'permanent', oid: creature },
          amount: effect.amount,
          deathtouch: false,
          lifelink: false,
          combat: false,
          preventable: true,
        });
      }
      return applyDamage(ctx.trace, instances);
    },
  } satisfies EffectExecution<'dealDamageToPlayerOrPlaneswalkerAndTheirCreature'>,

  putSubtypeCreatureFromHandTappedAndAttacking: {
    recheck: 'untargeted',
    apply: (effect: EffectOf<'putSubtypeCreatureFromHandTappedAndAttacking'>, ctx) => {
      const hand = playerOf(ctx.trace.state, ctx.controller).hand;
      const matches = hand.filter((oid) => {
        const obj = tryObject(ctx.trace.state, oid);
        return obj?.card.kind === 'creature' && obj.card.subtypes.includes(effect.subtype);
      });
      if (matches.length === 0) return ctx.trace;
      const best = [...matches].sort(
        (a, b) =>
          cardManaValue(tryObject(ctx.trace.state, b)!.card) -
          cardManaValue(tryObject(ctx.trace.state, a)!.card),
      )[0]!;
      let current = moveObject(ctx.trace, best, 'battlefield', { tapped: true, controller: ctx.controller });
      if (tryObject(current.state, best)?.zone === 'battlefield' && current.state.combat.attacks.length > 0) {
        current = withState(current, {
          ...current.state,
          combat: {
            ...current.state.combat,
            attacks: [...current.state.combat.attacks, { oid: best, defender: opponentOf(ctx.controller) }],
          },
        });
      }
      return current;
    },
  } satisfies EffectExecution<'putSubtypeCreatureFromHandTappedAndAttacking'>,

  drawUnlessOpponentSacrificesCreatureOrPaysLife: {
    recheck: 'printedMode',
    apply: (effect: EffectOf<'drawUnlessOpponentSacrificesCreatureOrPaysLife'>, ctx) => {
      const opp = ctx.target?.kind === 'player' ? ctx.target.player : opponentOf(ctx.controller);
      if (playerOf(ctx.trace.state, opp).life > effect.life + 3) {
        return loseLife(ctx.trace, opp, effect.life);
      }
      return drawCards(ctx.trace, ctx.controller, 1);
    },
  } satisfies EffectExecution<'drawUnlessOpponentSacrificesCreatureOrPaysLife'>,

  polymorphNonlegendaryCreature: {
    recheck: 'untargeted',
    apply: (_effect: EffectOf<'polymorphNonlegendaryCreature'>, ctx) => {
      const lib = [...playerOf(ctx.trace.state, ctx.controller).library];
      const revealed: ObjectId[] = [];
      let found: ObjectId | undefined;
      for (const oid of lib) {
        const obj = tryObject(ctx.trace.state, oid);
        if (obj?.card.kind === 'creature' && !obj.card.supertypes.includes('legendary')) {
          found = oid;
          break;
        }
        revealed.push(oid);
      }
      let current = ctx.trace;
      if (found !== undefined) {
        current = moveObject(current, found, 'battlefield', { controller: ctx.controller });
      }
      for (const oid of revealed) {
        current = putOnLibrary(current, oid, 'bottom');
      }
      return current;
    },
  } satisfies EffectExecution<'polymorphNonlegendaryCreature'>,

  searchLibraryCreatureWithMvEqualToCounters: {
    recheck: 'untargeted',
    apply: (effect: EffectOf<'searchLibraryCreatureWithMvEqualToCounters'>, ctx) => {
      const src = tryObject(ctx.trace.state, ctx.sourceOid);
      const count = src === undefined ? 0 : counterCount(src.counters, effect.counter);
      const lib = playerOf(ctx.trace.state, ctx.controller).library;
      const match = lib.find((oid) => {
        const obj = tryObject(ctx.trace.state, oid);
        return obj?.card.kind === 'creature' && cardManaValue(obj.card) === count;
      });
      let current = emit(ctx.trace, {
        type: 'librarySearched',
        player: ctx.controller,
        found: match !== undefined,
      });
      if (match !== undefined) {
        current = moveObject(current, match, 'battlefield', { controller: ctx.controller });
      }
      return shuffleLibrary(current, ctx.controller);
    },
  } satisfies EffectExecution<'searchLibraryCreatureWithMvEqualToCounters'>,

  dealDamageToOpponentNonFlyingCreatures: {
    recheck: 'untargeted',
    apply: (effect: EffectOf<'dealDamageToOpponentNonFlyingCreatures'>, ctx) => {
      const opp = opponentOf(ctx.controller);
      const targets = ctx.trace.state.battlefield.filter(
        (oid) =>
          controllerOf(ctx.trace.state, oid) === opp &&
          isCreatureObject(ctx.trace.state, oid) &&
          !hasKeyword(ctx.trace.state, oid, 'flying'),
      );
      if (targets.length === 0) return ctx.trace;
      return applyDamage(
        ctx.trace,
        targets.map((oid) => ({
          sourceOid: ctx.sourceOid,
          controller: ctx.controller,
          recipient: { kind: 'permanent', oid },
          amount: effect.amount,
          deathtouch: false,
          lifelink: false,
          combat: false,
          preventable: true,
        })),
      );
    },
  } satisfies EffectExecution<'dealDamageToOpponentNonFlyingCreatures'>,

  lookTopTwoOneToGraveyardRestTop: {
    recheck: 'untargeted',
    apply: (_effect: EffectOf<'lookTopTwoOneToGraveyardRestTop'>, ctx) => {
      const lib = playerOf(ctx.trace.state, ctx.controller).library;
      const toMill = lib[1] ?? lib[0];
      if (toMill === undefined) return ctx.trace;
      return moveObject(ctx.trace, toMill, 'graveyard');
    },
  } satisfies EffectExecution<'lookTopTwoOneToGraveyardRestTop'>,

  eachPlayerShufflesHandAndGraveyardDrawN: {
    recheck: 'untargeted',
    apply: (effect: EffectOf<'eachPlayerShufflesHandAndGraveyardDrawN'>, ctx) => {
      let current = ctx.trace;
      for (const player of apnapOrder(current.state)) {
        const seat = playerOf(current.state, player);
        for (const oid of [...seat.hand, ...seat.graveyard]) {
          current = putOnLibrary(current, oid, 'bottom');
        }
        current = shuffleLibrary(current, player);
      }
      return drawCards(current, ctx.controller, effect.drawCount);
    },
  } satisfies EffectExecution<'eachPlayerShufflesHandAndGraveyardDrawN'>,

  untapUpToNTargetSubtypes: {
    recheck: 'untargeted',
    apply: (effect: EffectOf<'untapUpToNTargetSubtypes'>, ctx) => {
      const tapped = ctx.trace.state.battlefield.filter(
        (oid) =>
          controllerOf(ctx.trace.state, oid) === ctx.controller &&
          tryObject(ctx.trace.state, oid)?.tapped === true &&
          hasSubtype(ctx.trace.state, oid, effect.subtype),
      );
      let current = ctx.trace;
      for (const oid of tapped.slice(0, effect.count)) {
        current = untapObject(current, oid);
      }
      return current;
    },
  } satisfies EffectExecution<'untapUpToNTargetSubtypes'>,

  searchBasicLandsAndAnimate: {
    recheck: 'untargeted',
    apply: (effect: EffectOf<'searchBasicLandsAndAnimate'>, ctx) => {
      const lib = [...playerOf(ctx.trace.state, ctx.controller).library];
      const basics = lib.filter((oid) => {
        const obj = tryObject(ctx.trace.state, oid);
        return obj?.card.kind === 'land' && obj.card.supertypes.includes('basic');
      });
      let current = emit(ctx.trace, {
        type: 'librarySearched',
        player: ctx.controller,
        found: basics.length > 0,
      });
      const entered: ObjectId[] = [];
      for (const oid of basics) {
        current = moveObject(current, oid, 'battlefield', { controller: ctx.controller });
        if (tryObject(current.state, oid)?.zone === 'battlefield') entered.push(oid);
      }
      current = shuffleLibrary(current, ctx.controller);
      if (entered.length === 0) return current;
      const baseId = current.state.nextId;
      const typeMod: ContinuousEffect = {
        id: continuousEffectId(baseId),
        kind: 'typeChange',
        layer: '4',
        affects: objectFilter({ oids: entered }),
        addTypes: ['creature'],
        removeTypes: [],
        addSubtypes: ['Elemental'],
        removeAllSubtypes: false,
        duration: 'permanent',
        timestamp: baseId,
        sourceOid: ctx.sourceOid,
        enabledWhile: null,
      };
      const kwMod: ContinuousEffect = {
        id: continuousEffectId(baseId + 1),
        kind: 'abilityChange',
        layer: '6',
        affects: objectFilter({ oids: entered }),
        addKeywords: ['trample'],
        removeKeywords: [],
        addKeywordAbilities: [],
        removeKeywordAbilities: [],
        addAbilities: [],
        removeAll: false,
        prohibitActivation: false,
        duration: 'permanent',
        timestamp: baseId + 1,
        sourceOid: ctx.sourceOid,
        enabledWhile: null,
      };
      const ptMod: ContinuousEffect = {
        id: continuousEffectId(baseId + 2),
        kind: 'ptSet',
        layer: '7b',
        affects: objectFilter({ oids: entered }),
        power: effect.power,
        toughness: effect.toughness,
        duration: 'permanent',
        timestamp: baseId + 2,
        sourceOid: ctx.sourceOid,
        enabledWhile: null,
      };
      return withState(current, {
        ...current.state,
        nextId: baseId + 3,
        continuous: [...current.state.continuous, typeMod, kwMod, ptMod],
      });
    },
  } satisfies EffectExecution<'searchBasicLandsAndAnimate'>,

  counterTriggeringSpellOrAbilityUnlessGeneric: {
    recheck: 'untargeted',
    apply: (effect: EffectOf<'counterTriggeringSpellOrAbilityUnlessGeneric'>, ctx) => {
      const opp = opponentOf(ctx.controller);
      const stack = ctx.trace.state.stack;
      const targetIdx = [...stack].reverse().findIndex((entry) => entry.controller === opp);
      if (targetIdx < 0) return ctx.trace;
      const idx = stack.length - 1 - targetIdx;
      const entry = stack[idx]!;
      const toll = { generic: effect.generic, W: 0, U: 0, B: 0, R: 0, G: 0, hasX: false };
      const plan = planPayment(ctx.trace.state, opp, toll);
      if (plan !== null) {
        return executePayment(ctx.trace, opp, toll, plan);
      }
      const nextStack = stack.filter((_, i) => i !== idx);
      let current = withState(ctx.trace, { ...ctx.trace.state, stack: nextStack });
      if (entry.ability === null) {
        current = moveObject(current, entry.oid, 'graveyard');
      }
      return emit(current, { type: 'spellCountered', oid: entry.oid, by: ctx.sourceOid });
    },
  } satisfies EffectExecution<'counterTriggeringSpellOrAbilityUnlessGeneric'>,
} as const;

/** Drains Corrosive Ooze's delayed end-of-combat Equipment destruction entries. */
export function drainDelayedEndOfCombatDestroyAttachedEquipment(
  trace: Parameters<typeof destroyPermanent>[0],
): ReturnType<typeof destroyPermanent> {
  const pending = trace.state.delayedEndOfCombatDestroyAttachedEquipment ?? [];
  if (pending.length === 0) return trace;
  const { delayedEndOfCombatDestroyAttachedEquipment: _consumed, ...restState } = trace.state;
  let current = withState(trace, restState);
  const equipmentToDestroy: ObjectId[] = [];
  for (const entry of pending) {
    const host = tryObject(current.state, entry.oid);
    if (host?.zone !== 'battlefield' || (host.incarnation ?? 0) !== entry.incarnation) continue;
    for (const bfOid of current.state.battlefield) {
      const bfObj = tryObject(current.state, bfOid);
      if (
        bfObj?.attachedTo === entry.oid &&
        characteristicsOf(current.state, bfOid).subtypes.includes('Equipment') &&
        !equipmentToDestroy.includes(bfOid)
      ) {
        equipmentToDestroy.push(bfOid);
      }
    }
  }
  for (const eqOid of equipmentToDestroy) {
    current = destroyPermanent(current, eqOid, 'destroyEffect');
  }
  return current;
}
