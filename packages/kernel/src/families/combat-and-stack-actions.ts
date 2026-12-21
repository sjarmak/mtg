import { cardManaValue, isGrantableKeywordAbilityKind, mana, type TriggeredAbility } from '@mtg/dsl';
import {
  counterCount,
  objectFilter,
  onlyObject,
  type AbilityChangeEffect,
  type ControlEffect,
  type PtModEffect,
} from '../continuous';
import { placeCounters, removeCounters } from '../counters';
import { applyDamage } from '../damage';
import { destroyPermanent, sacrificePermanent } from '../destruction';
import type { EffectExecution } from '../effects';
import { continuousEffectId, opponentOf, type ObjectId, type PlayerId } from '../ids';
import { controllerOf, hasCardType, hasSubtype, isCreatureObject, powerOf } from '../layers';
import { recordLifeLostThisTurn } from '../life-history';
import { executePayment, planPayment } from '../mana';
import { lookupObject, withObjects } from '../object-table';
import { discardFromHand } from '../scry';
import { emit, playerOf, updatePlayer, withState } from '../trace';
import { drawCards, moveObject, tryObject } from '../zones';

function applySingleTorment(
  trace: Parameters<EffectExecution<'tormentChoice'>['apply']>[1]['trace'],
  victim: PlayerId,
  lifeLoss: number,
  sourceOid: ObjectId,
  controller: PlayerId,
  excludedOid?: ObjectId,
) {
  const seat = playerOf(trace.state, victim);
  const nonlands = trace.state.battlefield.filter(
    (oid) =>
      oid !== excludedOid &&
      controllerOf(trace.state, oid) === victim &&
      !hasCardType(trace.state, oid, 'land'),
  );
  if (seat.life > lifeLoss + 3) {
    const nextLife = seat.life - lifeLoss;
    const nextState = recordLifeLostThisTurn(
      updatePlayer(trace.state, victim, (p) => ({ ...p, life: nextLife })),
      victim,
      lifeLoss,
    );
    return emit(withState(trace, nextState), {
      type: 'lifeChanged',
      player: victim,
      delta: -lifeLoss,
      life: nextLife,
      reason: 'lifeLoss',
    });
  }
  if (seat.hand.length > 0) {
    return discardFromHand(trace, victim, [seat.hand[seat.hand.length - 1]!], {
      sourceOid,
      controller,
    });
  }
  if (nonlands.length > 0) {
    return sacrificePermanent(trace, nonlands[0]!, victim);
  }
  const nextLife = seat.life - lifeLoss;
  const nextState = recordLifeLostThisTurn(
    updatePlayer(trace.state, victim, (p) => ({ ...p, life: nextLife })),
    victim,
    lifeLoss,
  );
  return emit(withState(trace, nextState), {
    type: 'lifeChanged',
    player: victim,
    delta: -lifeLoss,
    life: nextLife,
    reason: 'lifeLoss',
  });
}

export const combatAndStackActionsExecution = {
  tormentChoice: {
    recheck: 'printedMode',
    apply: (effect, ctx) => {
      const iterations = effect.repeat === 'chosenX' ? (ctx.x ?? 0) : (effect.repeat ?? 1);
      if (iterations <= 0) return ctx.trace;
      const victim: PlayerId = ctx.target?.kind === 'player' ? ctx.target.player : opponentOf(ctx.controller);
      let current = ctx.trace;
      for (let i = 0; i < iterations; i += 1) {
        current = applySingleTorment(current, victim, effect.lifeLoss, ctx.sourceOid, ctx.controller);
      }
      return current;
    },
  },
  grantCombatDamagePlayerTriggerUntilEndOfTurn: {
    recheck: 'printedMode',
    apply: (effect, ctx) => {
      const oids: ObjectId[] =
        effect.selection === 'creaturesYouControl'
          ? ctx.trace.state.battlefield.filter(
              (oid) =>
                controllerOf(ctx.trace.state, oid) === ctx.controller &&
                isCreatureObject(ctx.trace.state, oid),
            )
          : (ctx.multiTarget ?? (ctx.target !== null ? [ctx.target] : [])).flatMap((t) =>
              t.kind === 'permanent' ? [t.oid] : [],
            );
      if (oids.length === 0) return ctx.trace;
      const grantedTrigger: TriggeredAbility = {
        kind: 'triggered',
        condition: 'structured',
        event: { kind: 'combatDamageToPlayer', subject: { self: true, filter: {} } },
        effects:
          effect.action === 'drawCard'
            ? [{ kind: 'drawCards', count: 1, target: { kind: 'noTarget' } }]
            : [{ kind: 'discardCards', count: 1, target: { kind: 'triggeringPlayer' } }],
      };
      const counter = ctx.trace.state.nextId + 1;
      const grant: AbilityChangeEffect = {
        id: continuousEffectId(counter),
        sourceOid: ctx.sourceOid,
        duration: 'endOfTurn',
        timestamp: counter,
        affects: objectFilter({ oids }),
        enabledWhile: null,
        kind: 'abilityChange',
        layer: '6',
        addKeywords: effect.alsoKeyword !== undefined ? [effect.alsoKeyword] : [],
        removeKeywords: [],
        addKeywordAbilities: [],
        removeKeywordAbilities: [],
        addAbilities: [grantedTrigger],
        prohibitActivation: false,
        removeAll: false,
      };
      return withState(ctx.trace, {
        ...ctx.trace.state,
        nextId: counter,
        continuous: [...ctx.trace.state.continuous, grant],
      });
    },
  },
  counterAbility: {
    recheck: 'stackObject',
    apply: (_effect, ctx) => {
      const target = ctx.target;
      if (target?.kind !== 'spell') return ctx.trace;
      const index = ctx.trace.state.stack.findIndex(
        (entry) => entry.oid === target.oid && entry.ability !== null,
      );
      if (index < 0) return ctx.trace;
      const entry = ctx.trace.state.stack[index]!;
      const nextStack = ctx.trace.state.stack.filter((_, i) => i !== index);
      return emit(withState(ctx.trace, { ...ctx.trace.state, stack: nextStack }), {
        type: 'spellCountered',
        oid: entry.oid,
        by: ctx.sourceOid,
      });
    },
  },
  returnSpellToHand: {
    recheck: 'spellOnStack',
    apply: (_effect, ctx) => {
      const target = ctx.target;
      if (target?.kind !== 'spell') return ctx.trace;
      const entry = ctx.trace.state.stack.find((e) => e.oid === target.oid && e.ability === null);
      if (entry === undefined) return ctx.trace;
      const nextStack = ctx.trace.state.stack.filter((e) => e.oid !== entry.oid);
      const removed = withState(ctx.trace, { ...ctx.trace.state, stack: nextStack });
      return moveObject(removed, entry.oid, 'hand');
    },
  },
  dealDamageToSpellControllerEqualToManaValue: {
    recheck: 'spellOnStack',
    apply: (_effect, ctx) => {
      const target = ctx.target;
      if (target?.kind !== 'spell') return ctx.trace;
      const entry = ctx.trace.state.stack.find((e) => e.oid === target.oid && e.ability === null);
      if (entry === undefined) return ctx.trace;
      const obj = lookupObject(ctx.trace.state.objects, entry.oid);
      if (obj === undefined) return ctx.trace;
      const mv = cardManaValue(obj.card) + (entry.x ?? 0);
      if (mv <= 0) return ctx.trace;
      return applyDamage(ctx.trace, [
        {
          sourceOid: ctx.sourceOid,
          ...(ctx.sourceCard !== undefined ? { sourceCard: ctx.sourceCard } : {}),
          controller: ctx.controller,
          recipient: { kind: 'player', player: entry.controller },
          amount: mv,
          deathtouch: false,
          lifelink: false,
          combat: false,
          preventable: true,
        },
      ]);
    },
  },
  eachOpponentChoosesCreatureGainControl: {
    recheck: 'untargeted',
    apply: (_effect, ctx) => {
      const opp = opponentOf(ctx.controller);
      const oppCreatures = ctx.trace.state.battlefield
        .filter((oid) => controllerOf(ctx.trace.state, oid) === opp && isCreatureObject(ctx.trace.state, oid))
        .sort((a, b) => powerOf(ctx.trace.state, a) - powerOf(ctx.trace.state, b));
      const chosen = oppCreatures[0];
      if (chosen === undefined) return ctx.trace;
      const counter = ctx.trace.state.nextId + 1;
      const control: ControlEffect = {
        id: continuousEffectId(counter),
        sourceOid: ctx.sourceOid,
        duration: 'permanent',
        timestamp: counter,
        affects: onlyObject(chosen),
        enabledWhile: null,
        kind: 'control',
        layer: '2',
        controller: ctx.controller,
      };
      return withState(ctx.trace, {
        ...ctx.trace.state,
        nextId: counter,
        continuous: [...ctx.trace.state.continuous, control],
      });
    },
  },
  exileOpponentsGraveyardExceptTwo: {
    recheck: 'untargeted',
    apply: (_effect, ctx) => {
      const opp = opponentOf(ctx.controller);
      const gy = [...playerOf(ctx.trace.state, opp).graveyard];
      if (gy.length <= 2) return ctx.trace;
      let current = ctx.trace;
      for (const oid of gy.slice(0, gy.length - 2)) {
        current = moveObject(current, oid, 'exile');
      }
      return current;
    },
  },
  counterSpellUnlessPayGraveyardCount: {
    recheck: 'spellOnStack',
    apply: (_effect, ctx) => {
      const target = ctx.target;
      if (target?.kind !== 'spell') return ctx.trace;
      const entry = ctx.trace.state.stack.find((e) => e.oid === target.oid && e.ability === null);
      if (entry === undefined) return ctx.trace;
      const tax = playerOf(ctx.trace.state, ctx.controller).graveyard.length;
      if (tax > 0) {
        const taxCost = mana({ generic: tax });
        const plan = planPayment(ctx.trace.state, entry.controller, taxCost);
        if (plan !== null) {
          return executePayment(ctx.trace, entry.controller, taxCost, plan);
        }
      } else {
        return ctx.trace;
      }
      const nextStack = ctx.trace.state.stack.filter((e) => e.oid !== entry.oid);
      const removed = withState(ctx.trace, { ...ctx.trace.state, stack: nextStack });
      const moved = moveObject(removed, entry.oid, 'graveyard');
      return emit(moved, { type: 'spellCountered', oid: entry.oid, by: ctx.sourceOid });
    },
  },
  allCreaturesLoseKeywordUntilEndOfTurn: {
    recheck: 'untargeted',
    apply: (effect, ctx) => {
      const counter = ctx.trace.state.nextId + 1;
      const kw = effect.keyword;
      const remove: AbilityChangeEffect = {
        id: continuousEffectId(counter),
        sourceOid: ctx.sourceOid,
        duration: 'endOfTurn',
        timestamp: counter,
        affects: objectFilter({ cardTypes: ['creature'] }),
        enabledWhile: null,
        kind: 'abilityChange',
        layer: '6',
        addKeywords: [],
        removeKeywords: isGrantableKeywordAbilityKind(kw) ? [] : [kw],
        addKeywordAbilities: [],
        removeKeywordAbilities: isGrantableKeywordAbilityKind(kw) ? [{ kind: kw }] : [],
        addAbilities: [],
        prohibitActivation: false,
        removeAll: false,
      };
      return withState(ctx.trace, {
        ...ctx.trace.state,
        nextId: counter,
        continuous: [...ctx.trace.state.continuous, remove],
      });
    },
  },
  dealDamageToCreaturesAndPlaneswalkers: {
    recheck: 'untargeted',
    apply: (effect, ctx) => {
      const recipients = ctx.trace.state.battlefield.filter((oid) => {
        if (isCreatureObject(ctx.trace.state, oid)) return true;
        if (hasCardType(ctx.trace.state, oid, 'planeswalker')) {
          return (
            effect.excludePlaneswalkerSubtype === undefined ||
            !hasSubtype(ctx.trace.state, oid, effect.excludePlaneswalkerSubtype)
          );
        }
        return false;
      });
      if (recipients.length === 0) return ctx.trace;
      return applyDamage(
        ctx.trace,
        recipients.map((oid) => ({
          sourceOid: ctx.sourceOid,
          ...(ctx.sourceCard !== undefined ? { sourceCard: ctx.sourceCard } : {}),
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
  },
  targetPlayerDiscardsEqualToDamage: {
    recheck: 'untargeted',
    apply: (_effect, ctx) => {
      const count = ctx.number({ kind: 'triggeringDamageAmount' });
      const victim = ctx.target?.kind === 'player' ? ctx.target.player : opponentOf(ctx.controller);
      if (count <= 0) return ctx.trace;
      const hand = playerOf(ctx.trace.state, victim).hand;
      const chosen = hand.slice(-Math.min(count, hand.length));
      if (chosen.length === 0) return ctx.trace;
      return discardFromHand(ctx.trace, victim, chosen, {
        sourceOid: ctx.sourceOid,
        controller: ctx.controller,
      });
    },
  },
  putCountersEqualToSourceCounters: {
    recheck: 'printedMode',
    apply: (effect, ctx) => {
      if (ctx.target?.kind !== 'permanent') return ctx.trace;
      const sourceObj = lookupObject(ctx.trace.state.objects, ctx.sourceOid);
      const count = sourceObj !== undefined ? counterCount(sourceObj.counters, effect.counter) : 0;
      if (count <= 0) return ctx.trace;
      return placeCounters(ctx.trace, ctx.target.oid, effect.counter, count, ctx.controller);
    },
  },
  enchantedCreatureFightsTarget: {
    recheck: 'printedMode',
    apply: (_effect, ctx) => {
      if (ctx.target?.kind !== 'permanent') return ctx.trace;
      const auraObj = tryObject(ctx.trace.state, ctx.sourceOid);
      const host = auraObj?.attachedTo;
      if (host === null || host === undefined || !isCreatureObject(ctx.trace.state, host)) return ctx.trace;
      if (!isCreatureObject(ctx.trace.state, ctx.target.oid)) return ctx.trace;
      const hostPower = powerOf(ctx.trace.state, host);
      const targetPower = powerOf(ctx.trace.state, ctx.target.oid);
      const batch = [];
      if (hostPower > 0) {
        batch.push({
          sourceOid: host,
          controller: controllerOf(ctx.trace.state, host),
          recipient: { kind: 'permanent' as const, oid: ctx.target.oid },
          amount: hostPower,
          deathtouch: false,
          lifelink: false,
          combat: false,
          preventable: true,
        });
      }
      if (targetPower > 0) {
        batch.push({
          sourceOid: ctx.target.oid,
          controller: controllerOf(ctx.trace.state, ctx.target.oid),
          recipient: { kind: 'permanent' as const, oid: host },
          amount: targetPower,
          deathtouch: false,
          lifelink: false,
          combat: false,
          preventable: true,
        });
      }
      return batch.length === 0 ? ctx.trace : applyDamage(ctx.trace, batch);
    },
  },
  moveCounterBetweenCreatures: {
    recheck: 'printedMode',
    apply: (effect, ctx) => {
      if (ctx.target?.kind !== 'permanent') return ctx.trace;
      const fromObj = tryObject(ctx.trace.state, ctx.target.oid);
      if (fromObj === undefined || fromObj.zone !== 'battlefield') return ctx.trace;
      let current = ctx.trace;
      if (counterCount(fromObj.counters, effect.counter) > 0) {
        current = removeCounters(current, ctx.target.oid, effect.counter, 1).trace;
      }
      const opp = opponentOf(ctx.controller);
      const oppCreature = current.state.battlefield.find(
        (oid) => controllerOf(current.state, oid) === opp && isCreatureObject(current.state, oid),
      );
      if (oppCreature !== undefined) {
        current = placeCounters(current, oppCreature, effect.counter, 1, ctx.controller);
      }
      return current;
    },
  },
  forceOpponentsCreaturesToAttackAndSkipUntap: {
    recheck: 'printedMode',
    apply: (_effect, ctx) => {
      const opp = ctx.target?.kind === 'player' ? ctx.target.player : opponentOf(ctx.controller);
      const updates: Record<string, NonNullable<ReturnType<typeof lookupObject>>> = {};
      for (const oid of ctx.trace.state.battlefield) {
        if (controllerOf(ctx.trace.state, oid) !== opp || !isCreatureObject(ctx.trace.state, oid)) continue;
        const obj = lookupObject(ctx.trace.state.objects, oid);
        if (obj === undefined) continue;
        updates[oid] = { ...obj, skipsUntapOf: opp };
      }
      if (Object.keys(updates).length === 0) return ctx.trace;
      return withState(ctx.trace, {
        ...ctx.trace.state,
        objects: withObjects(ctx.trace.state.objects, updates),
      });
    },
  },
  targetedColorHoser: {
    recheck: 'printedMode',
    apply: (effect, ctx) => {
      let current = ctx.trace;
      let matchedBonus = false;
      let bonusOwner: PlayerId = opponentOf(ctx.controller);
      if (effect.action === 'counter') {
        const entry = current.state.stack.find(
          (e) => e.ability === null && (ctx.target?.kind === 'spell' ? e.oid === ctx.target.oid : true),
        );
        if (entry === undefined) return current;
        const obj = lookupObject(current.state.objects, entry.oid);
        if (
          obj !== undefined &&
          obj.card.kind === 'planeswalker' &&
          obj.card.subtypes.includes(effect.bonusSubtype)
        ) {
          matchedBonus = true;
        }
        const nextStack = current.state.stack.filter((e) => e.oid !== entry.oid);
        current = moveObject(
          withState(current, { ...current.state, stack: nextStack }),
          entry.oid,
          'graveyard',
        );
        current = emit(current, { type: 'spellCountered', oid: entry.oid, by: ctx.sourceOid });
      } else if (ctx.target?.kind === 'permanent') {
        const oid = ctx.target.oid;
        bonusOwner = controllerOf(current.state, oid);
        if (
          hasCardType(current.state, oid, 'planeswalker') &&
          hasSubtype(current.state, oid, effect.bonusSubtype)
        ) {
          matchedBonus = true;
        }
        if (effect.action === 'damage') {
          current = applyDamage(current, [
            {
              sourceOid: ctx.sourceOid,
              ...(ctx.sourceCard !== undefined ? { sourceCard: ctx.sourceCard } : {}),
              controller: ctx.controller,
              recipient: { kind: 'permanent', oid },
              amount: effect.amount ?? 0,
              deathtouch: false,
              lifelink: false,
              combat: false,
              preventable: true,
            },
          ]);
        } else if (effect.action === 'destroy') {
          current = destroyPermanent(current, oid, 'destroyEffect');
        } else if (effect.action === 'exile') {
          current = moveObject(current, oid, 'exile');
        }
      }
      if (!matchedBonus) return current;
      if (effect.bonus === 'draw1') return drawCards(current, ctx.controller, 1);
      if (effect.bonus === 'gainLife5') {
        const seat = playerOf(current.state, ctx.controller);
        const nextLife = seat.life + 5;
        return emit(
          withState(
            current,
            updatePlayer(current.state, ctx.controller, (p) => ({ ...p, life: nextLife })),
          ),
          { type: 'lifeChanged', player: ctx.controller, delta: 5, life: nextLife, reason: 'gainLife' },
        );
      }
      if (effect.bonus === 'loseLife3') {
        const seat = playerOf(current.state, bonusOwner);
        const nextLife = seat.life - 3;
        const nextState = recordLifeLostThisTurn(
          updatePlayer(current.state, bonusOwner, (p) => ({ ...p, life: nextLife })),
          bonusOwner,
          3,
        );
        return emit(withState(current, nextState), {
          type: 'lifeChanged',
          player: bonusOwner,
          delta: -3,
          life: nextLife,
          reason: 'lifeLoss',
        });
      }
      if (effect.bonus === 'loot') {
        const hand = playerOf(current.state, ctx.controller).hand;
        if (hand.length > 0) {
          current = discardFromHand(current, ctx.controller, [hand[hand.length - 1]!], {
            sourceOid: ctx.sourceOid,
            controller: ctx.controller,
          });
          current = drawCards(current, ctx.controller, 1);
        }
      }
      return current;
    },
  },
  exileTargetAndHandCopiesIfSubtype: {
    recheck: 'printedMode',
    apply: (effect, ctx) => {
      if (ctx.target?.kind !== 'permanent') return ctx.trace;
      const oid = ctx.target.oid;
      const owner = controllerOf(ctx.trace.state, oid);
      const isMatch = hasSubtype(ctx.trace.state, oid, effect.subtype);
      const targetName = lookupObject(ctx.trace.state.objects, oid)?.card.name;
      let current = moveObject(ctx.trace, oid, 'exile');
      if (isMatch && targetName !== undefined) {
        const handCopies = playerOf(current.state, owner).hand.filter(
          (cardOid) => lookupObject(current.state.objects, cardOid)?.card.name === targetName,
        );
        for (const copyOid of handCopies) {
          current = moveObject(current, copyOid, 'exile');
        }
      }
      return current;
    },
  },
  optionalSacrificeOtherCreatureDealPowerDamage: {
    recheck: 'printedMode',
    apply: (_effect, ctx) => {
      const candidates = ctx.trace.state.battlefield
        .filter(
          (oid) =>
            oid !== ctx.sourceOid &&
            controllerOf(ctx.trace.state, oid) === ctx.controller &&
            isCreatureObject(ctx.trace.state, oid),
        )
        .sort((a, b) => powerOf(ctx.trace.state, a) - powerOf(ctx.trace.state, b));
      if (candidates.length === 0 || ctx.target === null) return ctx.trace;
      const victim = candidates[0]!;
      const dmg = powerOf(ctx.trace.state, victim);
      const current = sacrificePermanent(ctx.trace, victim, ctx.controller);
      if (dmg <= 0) return current;
      const recipient =
        ctx.target.kind === 'player'
          ? { kind: 'player' as const, player: ctx.target.player }
          : ctx.target.kind === 'permanent'
            ? { kind: 'permanent' as const, oid: ctx.target.oid }
            : null;
      if (recipient === null) return current;
      return applyDamage(current, [
        {
          sourceOid: ctx.sourceOid,
          controller: ctx.controller,
          recipient,
          amount: dmg,
          deathtouch: false,
          lifelink: false,
          combat: false,
          preventable: true,
        },
      ]);
    },
  },
  untapUpToAndPumpAll: {
    recheck: 'printedMode',
    apply: (effect, ctx) => {
      const oids = (ctx.multiTarget ?? (ctx.target !== null ? [ctx.target] : [])).flatMap((t) =>
        t.kind === 'permanent' ? [t.oid] : [],
      );
      if (oids.length === 0) return ctx.trace;
      let current = ctx.trace;
      const updates: Record<string, NonNullable<ReturnType<typeof lookupObject>>> = {};
      for (const oid of oids) {
        const obj = lookupObject(current.state.objects, oid);
        if (obj?.zone === 'battlefield' && obj.tapped) {
          updates[oid] = { ...obj, tapped: false };
        }
      }
      if (Object.keys(updates).length > 0) {
        current = withState(current, {
          ...current.state,
          objects: withObjects(current.state.objects, updates),
        });
      }
      const counter = current.state.nextId + 1;
      const pump: PtModEffect = {
        id: continuousEffectId(counter),
        sourceOid: ctx.sourceOid,
        duration: 'endOfTurn',
        timestamp: counter,
        affects: objectFilter({ oids }),
        enabledWhile: null,
        kind: 'ptMod',
        layer: '7c',
        power: effect.power,
        toughness: effect.toughness,
      };
      return withState(current, {
        ...current.state,
        nextId: counter,
        continuous: [...current.state.continuous, pump],
      });
    },
  },
} satisfies {
  readonly tormentChoice: EffectExecution<'tormentChoice'>;
  readonly grantCombatDamagePlayerTriggerUntilEndOfTurn: EffectExecution<'grantCombatDamagePlayerTriggerUntilEndOfTurn'>;
  readonly counterAbility: EffectExecution<'counterAbility'>;
  readonly returnSpellToHand: EffectExecution<'returnSpellToHand'>;
  readonly dealDamageToSpellControllerEqualToManaValue: EffectExecution<'dealDamageToSpellControllerEqualToManaValue'>;
  readonly eachOpponentChoosesCreatureGainControl: EffectExecution<'eachOpponentChoosesCreatureGainControl'>;
  readonly exileOpponentsGraveyardExceptTwo: EffectExecution<'exileOpponentsGraveyardExceptTwo'>;
  readonly counterSpellUnlessPayGraveyardCount: EffectExecution<'counterSpellUnlessPayGraveyardCount'>;
  readonly allCreaturesLoseKeywordUntilEndOfTurn: EffectExecution<'allCreaturesLoseKeywordUntilEndOfTurn'>;
  readonly dealDamageToCreaturesAndPlaneswalkers: EffectExecution<'dealDamageToCreaturesAndPlaneswalkers'>;
  readonly targetPlayerDiscardsEqualToDamage: EffectExecution<'targetPlayerDiscardsEqualToDamage'>;
  readonly putCountersEqualToSourceCounters: EffectExecution<'putCountersEqualToSourceCounters'>;
  readonly enchantedCreatureFightsTarget: EffectExecution<'enchantedCreatureFightsTarget'>;
  readonly moveCounterBetweenCreatures: EffectExecution<'moveCounterBetweenCreatures'>;
  readonly forceOpponentsCreaturesToAttackAndSkipUntap: EffectExecution<'forceOpponentsCreaturesToAttackAndSkipUntap'>;
  readonly targetedColorHoser: EffectExecution<'targetedColorHoser'>;
  readonly exileTargetAndHandCopiesIfSubtype: EffectExecution<'exileTargetAndHandCopiesIfSubtype'>;
  readonly optionalSacrificeOtherCreatureDealPowerDamage: EffectExecution<'optionalSacrificeOtherCreatureDealPowerDamage'>;
  readonly untapUpToAndPumpAll: EffectExecution<'untapUpToAndPumpAll'>;
};
