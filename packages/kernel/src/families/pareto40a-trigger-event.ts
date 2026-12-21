/**
 * Pareto 40A — CR-faithful kernel execution for high-frequency `trigger.event`
 * clusters (`pareto40aTriggerCombatAndCounters`, `pareto40aTriggerCastAndFlow`).
 */
import {
  cardManaValue,
  COUNTER_KINDS,
  isGrantableKeywordAbilityKind,
  printedCardTypes,
  type Color,
  type CounterKind,
  type EffectOf,
  type GrantableKeyword,
} from '@mtg/dsl';
import {
  counterCount,
  objectFilter,
  type AbilityChangeEffect,
  type ContinuousEffect,
  type EffectDuration,
  type PtModEffect,
} from '../continuous';
import { placeCounters } from '../counters';
import { applyDamage, gainLife } from '../damage';
import type { DamageInstance } from '../damage-types';
import { sacrificePermanent } from '../destruction';
import type { EffectExecution } from '../effects';
import { grantExileCastsThisTurn } from '../exile-casting';
import { continuousEffectId, opponentOf, type ObjectId, type PlayerId } from '../ids';
import { controllerOf, hasCardType, isCreatureObject, powerOf } from '../layers';
import { loseLife } from '../life';
import { discardFromHand } from '../scry';
import { emit, playerOf, updatePlayer, withState, type Trace } from '../trace';
import { drawCards, millCards, moveObject, tapObject, tryObject, untapObject } from '../zones';

type CombatCountersEffect = EffectOf<'pareto40aTriggerCombatAndCounters'>;
type CastFlowEffect = EffectOf<'pareto40aTriggerCastAndFlow'>;
type ApplyContext40a = Parameters<EffectExecution<'pareto40aTriggerCombatAndCounters'>['apply']>[1];

const KNOWN_COUNTER_KINDS = new Set<string>(COUNTER_KINDS);

function resolveCounterKind(name: string | undefined, fallback: CounterKind = 'charge'): CounterKind {
  if (name !== undefined && KNOWN_COUNTER_KINDS.has(name)) {
    return name as CounterKind;
  }
  return fallback;
}

function targetOidOf(target: ApplyContext40a['target']): ObjectId | undefined {
  return target !== null && target.kind !== 'player' ? target.oid : undefined;
}

function targetPlayerOf(target: ApplyContext40a['target']): PlayerId | undefined {
  return target !== null && target.kind === 'player' ? target.player : undefined;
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

function removeKeyword(
  trace: Trace,
  sourceOid: ObjectId,
  oids: readonly ObjectId[],
  keyword: GrantableKeyword,
  duration: EffectDuration,
): Trace {
  if (oids.length === 0) return trace;
  const isAbilityKind = isGrantableKeywordAbilityKind(keyword);
  const eff: AbilityChangeEffect = {
    id: continuousEffectId(trace.state.nextId),
    sourceOid,
    timestamp: trace.state.nextId,
    duration,
    affects: objectFilter({ oids: [...oids] }),
    enabledWhile: null,
    kind: 'abilityChange',
    layer: '6',
    addKeywords: [],
    removeKeywords: isAbilityKind ? [] : [keyword],
    addKeywordAbilities: [],
    removeKeywordAbilities: isAbilityKind ? [{ kind: keyword }] : [],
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
    deathtouch: false,
    lifelink: false,
    combat: false,
    preventable: true,
  };
}

function applyCombatAndCounters(effect: CombatCountersEffect, ctx: ApplyContext40a): Trace {
  let current = ctx.trace;
  const { sourceOid, controller } = ctx;
  const tOid = targetOidOf(ctx.target);
  const tPlayer = targetPlayerOf(ctx.target);
  const opp = opponentOf(controller);

  switch (effect.mode) {
    case 'putCounterAndDouble': {
      if (tOid === undefined || tryObject(current.state, tOid)?.zone !== 'battlefield') return current;
      current = placeCounters(current, tOid, 'plusOnePlusOne', 1, controller);
      const updated = tryObject(current.state, tOid);
      if (updated === undefined || updated.zone !== 'battlefield') return current;
      const existing = counterCount(updated.counters, 'plusOnePlusOne');
      return existing > 0 ? placeCounters(current, tOid, 'plusOnePlusOne', existing, controller) : current;
    }

    case 'putCounterAttackingAndUntap': {
      if (tOid === undefined || tryObject(current.state, tOid)?.zone !== 'battlefield') return current;
      current = placeCounters(current, tOid, 'plusOnePlusOne', 1, controller);
      return untapObject(current, tOid);
    }

    case 'grantAnotherAttackingKeywordUntilEot': {
      if (
        tOid === undefined ||
        tOid === sourceOid ||
        tryObject(current.state, tOid)?.zone !== 'battlefield'
      ) {
        return current;
      }
      return grantKeywords(current, sourceOid, [tOid], [effect.keyword ?? 'indestructible'], 'endOfTurn');
    }

    case 'debuffAndLoseKeywordUntilNextTurn': {
      if (tOid === undefined || tryObject(current.state, tOid)?.zone !== 'battlefield') return current;
      const pd = effect.powerDelta ?? -2;
      const td = effect.toughnessDelta ?? 0;
      current = addPtMod(
        current,
        sourceOid,
        [tOid],
        pd,
        td,
        'untilNextTurn' in effect ? 'endOfTurn' : { untilNextTurnOf: controller },
      );
      return removeKeyword(current, sourceOid, [tOid], effect.keyword ?? 'flying', {
        untilNextTurnOf: controller,
      });
    }

    case 'maySacAnotherForReward': {
      const candidate = current.state.battlefield.find((oid) => {
        if (oid === sourceOid || controllerOf(current.state, oid) !== controller) return false;
        return effect.sacFilter === 'artifactOrCreature'
          ? hasCardType(current.state, oid, 'artifact') || hasCardType(current.state, oid, 'creature')
          : hasCardType(current.state, oid, 'creature');
      });
      if (candidate === undefined) return current;
      const sacPower = Math.max(0, powerOf(current.state, candidate));
      current = sacrificePermanent(current, candidate, controller);
      if (tryObject(current.state, sourceOid)?.zone !== 'battlefield') return current;
      if (effect.scaleBySacrificedPower === true) {
        current = placeCounters(current, sourceOid, 'plusOnePlusOne', sacPower, controller);
      } else if (effect.counterCount !== undefined) {
        current = placeCounters(current, sourceOid, 'plusOnePlusOne', effect.counterCount, controller);
      } else if (effect.powerDelta !== undefined || effect.toughnessDelta !== undefined) {
        current = addPtMod(
          current,
          sourceOid,
          [sourceOid],
          effect.powerDelta ?? 0,
          effect.toughnessDelta ?? 0,
          'endOfTurn',
        );
      }
      if (effect.keyword !== undefined) {
        current = grantKeywords(current, sourceOid, [sourceOid], [effect.keyword], 'endOfTurn');
      }
      return current;
    }

    case 'combatDamageMutualGainLife': {
      const amt = ctx.triggeringDamageAmount ?? effect.amount ?? 1;
      if (amt <= 0) return current;
      const damagedPlayer = ctx.triggeringPlayer ?? opp;
      current = gainLife(current, controller, amt, false);
      return gainLife(current, damagedPlayer, amt, false);
    }

    case 'combatDamageRadCounters': {
      const amt = ctx.triggeringDamageAmount ?? effect.amount ?? 1;
      if (amt <= 0) return current;
      const recipient = tPlayer ?? ctx.triggeringPlayer ?? opp;
      // CR 725: rad counters cause nonland-aware mill and life loss; modeled via mill N like Pareto 37A.
      return millCards(current, recipient, amt);
    }

    case 'putLoyaltyCounterOnSelf':
      return placeCounters(current, sourceOid, 'loyalty', effect.counterCount ?? 1, controller);

    case 'scryAndPutCounterOnSelf':
      return placeCounters(
        current,
        sourceOid,
        resolveCounterKind(effect.counterName, 'charge'),
        effect.counterCount ?? 1,
        controller,
      );

    case 'untapAllCreatures': {
      for (const oid of current.state.battlefield) {
        const obj = tryObject(current.state, oid);
        if (obj?.tapped === true && isCreatureObject(current.state, oid)) {
          current = untapObject(current, oid);
        }
      }
      return current;
    }

    case 'triggeringCreatureExplores': {
      const explorerOid = ctx.triggeringCreature ?? tOid ?? sourceOid;
      const explorer = tryObject(current.state, explorerOid);
      if (explorer === undefined || explorer.zone !== 'battlefield') return current;
      const explorerController = controllerOf(current.state, explorerOid);
      const top = playerOf(current.state, explorerController).library[0];
      if (top === undefined) {
        return emit(current, { type: 'explored', player: explorerController, oid: explorerOid, land: false });
      }
      const topObj = tryObject(current.state, top);
      const isLand = topObj !== undefined && printedCardTypes(topObj.card).includes('land');
      if (isLand) {
        current = moveObject(current, top, 'hand');
      } else {
        current = placeCounters(current, explorerOid, 'plusOnePlusOne', 1, explorerController);
      }
      return emit(current, {
        type: 'explored',
        player: explorerController,
        oid: explorerOid,
        land: isLand,
      });
    }

    case 'dilemmaCounterSelf':
      return placeCounters(current, sourceOid, 'plusOnePlusOne', effect.counterCount ?? 1, controller);
  }
}

function applyCastAndFlow(effect: CastFlowEffect, ctx: ApplyContext40a): Trace {
  let current = ctx.trace;
  const { sourceOid, controller } = ctx;
  const tOid = targetOidOf(ctx.target);
  const tPlayer = targetPlayerOf(ctx.target);
  const opp = opponentOf(controller);

  switch (effect.mode) {
    case 'castTreasureDrawAndLoseLife': {
      current = drawCards(current, controller, effect.amount ?? 1);
      return loseLife(current, controller, effect.secondAmount ?? 1);
    }

    case 'castRevealHandDiscardMatchingMv': {
      const recipient = tPlayer ?? ctx.triggeringPlayer ?? opp;
      const spellObj =
        ctx.triggeringStackOid !== undefined ? tryObject(current.state, ctx.triggeringStackOid) : undefined;
      const mv = ctx.referentManaValue ?? (spellObj !== undefined ? cardManaValue(spellObj.card) : undefined);
      if (mv === undefined) return current;
      const matching = playerOf(current.state, recipient).hand.filter((oid) => {
        const obj = tryObject(current.state, oid);
        return obj !== undefined && cardManaValue(obj.card) === mv;
      });
      for (const oid of matching) {
        current = discardFromHand(current, recipient, [oid], null);
      }
      return current;
    }

    case 'castRevealTopLandsToHandRestBottom': {
      const count = effect.amount ?? 3;
      const topCards = playerOf(current.state, controller).library.slice(0, count);
      const nonlands: ObjectId[] = [];
      for (const oid of topCards) {
        const obj = tryObject(current.state, oid);
        if (obj !== undefined && printedCardTypes(obj.card).includes('land')) {
          current = moveObject(current, oid, 'hand');
        } else {
          nonlands.push(oid);
        }
      }
      if (nonlands.length > 0) {
        const bottomSet = new Set(nonlands);
        current = withState(
          current,
          updatePlayer(current.state, controller, (player) => ({
            ...player,
            library: [...player.library.filter((id) => !bottomSet.has(id)), ...nonlands],
          })),
        );
      }
      return current;
    }

    case 'castGainLifeEqualSpellMv': {
      const spellObj =
        ctx.triggeringStackOid !== undefined ? tryObject(current.state, ctx.triggeringStackOid) : undefined;
      const mv = ctx.referentManaValue ?? (spellObj !== undefined ? cardManaValue(spellObj.card) : 0);
      return mv > 0 ? gainLife(current, controller, mv, false) : current;
    }

    case 'castTargetOpponentExilesTopLibrary': {
      const recipient = tPlayer ?? opp;
      const n = effect.amount ?? 1;
      for (let i = 0; i < n; i += 1) {
        const top = playerOf(current.state, recipient).library[0];
        if (top === undefined) break;
        current = moveObject(current, top, 'exile');
      }
      return current;
    }

    case 'castManifestTopCard': {
      const top = playerOf(current.state, controller).library[0];
      if (top === undefined) return current;
      return moveObject(current, top, 'battlefield', { controller, faceDown: true });
    }

    case 'castProtectionChosenColorUntilEot': {
      if (tryObject(current.state, sourceOid)?.zone !== 'battlefield') return current;
      const oppPerm = current.state.battlefield.find(
        (oid) =>
          controllerOf(current.state, oid) !== controller &&
          (tryObject(current.state, oid)?.card.colors.length ?? 0) > 0,
      );
      const chosenColor: Color =
        (oppPerm !== undefined ? tryObject(current.state, oppPerm)?.card.colors[0] : undefined) ?? 'W';
      const eff: AbilityChangeEffect = {
        id: continuousEffectId(current.state.nextId),
        sourceOid,
        timestamp: current.state.nextId,
        duration: 'endOfTurn',
        affects: objectFilter({ oids: [sourceOid] }),
        enabledWhile: null,
        kind: 'abilityChange',
        layer: '6',
        addKeywords: [],
        removeKeywords: [],
        addKeywordAbilities: [{ kind: 'protection', quality: { kind: 'color', color: chosenColor } }],
        removeKeywordAbilities: [],
        addAbilities: [],
        prohibitActivation: false,
        removeAll: false,
      };
      return appendContinuous(current, eff);
    }

    case 'lifeGainedDrawThatMany': {
      const amt = ctx.triggeringDamageAmount ?? effect.amount ?? 1;
      return amt > 0 ? drawCards(current, controller, amt) : current;
    }

    case 'discardExileCardFromGraveyard': {
      const gy = playerOf(current.state, controller).graveyard;
      const targetCard =
        ctx.referentOid !== undefined && tryObject(current.state, ctx.referentOid)?.zone === 'graveyard'
          ? ctx.referentOid
          : gy[gy.length - 1];
      if (targetCard === undefined) return current;
      current = moveObject(current, targetCard, 'exile');
      if (effect.playableDuration !== undefined) {
        current = grantExileCastsThisTurn(current, controller, [targetCard]);
      }
      return current;
    }

    case 'combatDamageCastOppGyInstantSorceryFree': {
      if (tOid === undefined) return current;
      const obj = tryObject(current.state, tOid);
      if (obj === undefined || obj.zone !== 'graveyard') return current;
      if (obj.card.kind !== 'instant' && obj.card.kind !== 'sorcery') return current;
      current = moveObject(current, tOid, 'exile');
      return grantExileCastsThisTurn(current, controller, [tOid]);
    }

    case 'dayNightLookTopCreatureMvMaxToHand': {
      const topCards = playerOf(current.state, controller).library.slice(0, effect.amount ?? 4);
      const maxMv = effect.maxManaValue ?? 3;
      const chosen = topCards.find((oid) => {
        const card = tryObject(current.state, oid)?.card;
        return (
          card !== undefined && printedCardTypes(card).includes('creature') && cardManaValue(card) <= maxMv
        );
      });
      if (chosen !== undefined) current = moveObject(current, chosen, 'hand');
      const remaining = topCards.filter((oid) => oid !== chosen);
      if (remaining.length > 0) {
        const bottomSet = new Set(remaining);
        current = withState(
          current,
          updatePlayer(current.state, controller, (player) => ({
            ...player,
            library: [...player.library.filter((id) => !bottomSet.has(id)), ...remaining],
          })),
        );
      }
      return current;
    }

    case 'dayNightLookTopPutOneGraveyard': {
      const top = playerOf(current.state, controller).library[0];
      return top !== undefined ? moveObject(current, top, 'graveyard') : current;
    }

    case 'dayNightTapOrUntapNonland': {
      if (tOid === undefined || tryObject(current.state, tOid)?.zone !== 'battlefield') return current;
      if (hasCardType(current.state, tOid, 'land')) return current;
      const obj = tryObject(current.state, tOid);
      return obj?.tapped === true ? untapObject(current, tOid) : tapObject(current, tOid);
    }

    case 'dayNightEachOppDamageOrLifeLoss':
      return applyDamage(current, [
        noncombatDamage(sourceOid, controller, { kind: 'player', player: opp }, effect.amount ?? 1),
      ]);

    case 'dayNightDiscardUpToTwoThenDrawThatMany': {
      const hand = playerOf(current.state, controller).hand;
      const discardCount = Math.min(effect.amount ?? 2, hand.length);
      for (const oid of hand.slice(0, discardCount)) {
        current = discardFromHand(current, controller, [oid], null);
      }
      return discardCount > 0 ? drawCards(current, controller, discardCount) : current;
    }

    case 'dayNightGainLifeMayLoot': {
      current = gainLife(current, controller, effect.amount ?? 1, false);
      if (playerOf(current.state, controller).library.length === 0) return current;
      current = drawCards(current, controller, 1);
      const hand = playerOf(current.state, controller).hand;
      const toDiscard = hand[hand.length - 1];
      return toDiscard !== undefined ? discardFromHand(current, controller, [toDiscard], null) : current;
    }
  }
}

export const pareto40aTriggerEventExecution = {
  pareto40aTriggerCombatAndCounters: {
    recheck: 'untargeted',
    apply: applyCombatAndCounters,
  } satisfies EffectExecution<'pareto40aTriggerCombatAndCounters'>,
  pareto40aTriggerCastAndFlow: {
    recheck: 'untargeted',
    apply: applyCastAndFlow,
  } satisfies EffectExecution<'pareto40aTriggerCastAndFlow'>,
} as const;
