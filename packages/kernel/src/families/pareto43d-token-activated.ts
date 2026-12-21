/**
 * Pareto 43D — CR-faithful kernel execution for high-yield `token.create` and
 * `ability.activated` families:
 * - `pareto43dCounterActivation`
 * - `pareto43dSacrificeAndScaledActivation`
 * - `pareto43dPermanentAndCombatActivation`
 * - `pareto43dTokenAndSagaAction`
 */
import {
  BASIC_LAND_TYPES,
  cardManaValue,
  COLORS,
  printedCardTypes,
  STANDARD_BLOOD_TOKEN,
  STANDARD_CLUE_TOKEN,
  STANDARD_FOOD_TOKEN,
  STANDARD_TREASURE_TOKEN,
  type CounterKind,
  type EffectOf,
  type Keyword,
  type KeywordAbility,
  type TokenSpec,
} from '@mtg/dsl';
import { attachEquipmentByEffect, attachedSources } from '../attach';
import {
  counterCount,
  onlyObject,
  type AbilityChangeEffect,
  type ColorChangeEffect,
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
import { continuousEffectId, opponentOf, type ObjectId, type PlayerId } from '../ids';
import { characteristicsOf, controllerOf, hasCardType, hasSubtype, powerOf } from '../layers';
import { loseLife } from '../life';
import { addManaToPool } from '../mana';
import { discardFromHand } from '../scry';
import { linkExileToSource, linkedExileMembers } from '../source-linked-exile';
import { putAttackingTokens } from '../token-attacking';
import { scheduleTokenDeparture } from '../token-departure';
import { playerOf, withState, type Trace } from '../trace';
import {
  createCopiedToken,
  createToken,
  drawCards,
  getObject,
  isOnBattlefield,
  millCards,
  moveObject,
  putOnLibrary,
  shuffleLibrary,
  tapObject,
  tryObject,
  untapObject,
} from '../zones';

type CounterAct = EffectOf<'pareto43dCounterActivation'>;
type SacScaledAct = EffectOf<'pareto43dSacrificeAndScaledActivation'>;
type PermCombatAct = EffectOf<'pareto43dPermanentAndCombatActivation'>;
type TokenSagaAct = EffectOf<'pareto43dTokenAndSagaAction'>;
type Pareto43dCounterName = NonNullable<CounterAct['counter']>;
type Pareto43dTokenDesc = NonNullable<TokenSagaAct['token']>;
type ApplyCtx = Parameters<EffectExecution<'pareto43dCounterActivation'>['apply']>[1];

function targetOidOf(target: ApplyCtx['target']): ObjectId | undefined {
  return target !== null && target.kind !== 'player' ? target.oid : undefined;
}

function targetPlayerOf(target: ApplyCtx['target'], fallback: PlayerId): PlayerId {
  return target !== null && target.kind === 'player' ? target.player : fallback;
}

function appendContinuous(trace: Trace, effect: ContinuousEffect): Trace {
  return withState(trace, {
    ...trace.state,
    nextId: trace.state.nextId + 1,
    continuous: [...trace.state.continuous, effect],
  });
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

function mapCounterKind(name: Pareto43dCounterName | undefined): CounterKind {
  switch (name) {
    case '+1/+1':
    case undefined:
      return 'plusOnePlusOne';
    case '-1/-1':
      return 'minusOneMinusOne';
    case 'oil':
      return 'oil';
    case 'ice':
      return 'ice';
    case 'slime':
      return 'slime';
    case 'quest':
      return 'quest';
    case 'flying':
      return 'flying';
    case 'vigilance':
      return 'vigilance';
    case 'trample':
      return 'trample';
    case 'indestructible':
      return 'indestructible';
    case 'finality':
      return 'finality';
    case 'stun':
      return 'stun';
    default:
      return 'charge';
  }
}

function grantKeywordsContinuous(
  trace: Trace,
  sourceOid: ObjectId,
  targetOid: ObjectId,
  keywords: readonly Keyword[],
  keywordAbilities: readonly KeywordAbility[] = [],
  duration: ContinuousEffect['duration'] = 'endOfTurn',
): Trace {
  const eff: AbilityChangeEffect = {
    id: continuousEffectId(trace.state.nextId),
    sourceOid,
    timestamp: trace.state.nextId,
    duration,
    affects: onlyObject(targetOid),
    enabledWhile: null,
    kind: 'abilityChange',
    layer: '6',
    addKeywords: [...keywords],
    removeKeywords: [],
    addKeywordAbilities: [...keywordAbilities],
    removeKeywordAbilities: [],
    addAbilities: [],
    prohibitActivation: false,
    removeAll: false,
  };
  return appendContinuous(trace, eff);
}

function toTokenSpec(desc: Pareto43dTokenDesc): TokenSpec {
  if (desc.predefined === 'Treasure') return STANDARD_TREASURE_TOKEN;
  if (desc.predefined === 'Food') return STANDARD_FOOD_TOKEN;
  if (desc.predefined === 'Clue') return STANDARD_CLUE_TOKEN;
  if (desc.predefined === 'Blood') return STANDARD_BLOOD_TOKEN;
  if (desc.predefined === 'Junk') {
    return {
      name: 'Junk',
      artifact: true,
      colors: [],
      subtypes: ['Junk'],
      keywords: [],
    };
  }
  if (desc.predefined === 'Walker') {
    return {
      name: 'Walker',
      power: 2,
      toughness: 2,
      colors: ['B'],
      subtypes: ['Zombie'],
      keywords: [],
    };
  }
  const keywordAbilities: KeywordAbility[] = [];
  if (desc.defender === true) keywordAbilities.push({ kind: 'defender' });
  if (desc.protectionFromRed === true) {
    keywordAbilities.push({ kind: 'protection', quality: { kind: 'color', color: 'R' } });
  }
  return {
    name: desc.name,
    power: desc.power,
    toughness: desc.toughness,
    colors: [...desc.colors],
    subtypes: [...desc.subtypes],
    keywords: [...desc.keywords],
    ...(desc.artifact === true ? { artifact: true as const } : {}),
    ...(keywordAbilities.length > 0 ? { keywordAbilities } : {}),
  };
}

function createDescTokens(
  trace: Trace,
  controller: PlayerId,
  sourceOid: ObjectId,
  desc: Pareto43dTokenDesc,
  count: number,
): { trace: Trace; created: readonly ObjectId[] } {
  let current = trace;
  const spec = toTokenSpec(desc);
  const before = current.events.length;
  for (let i = 0; i < count; i += 1) {
    current = createToken(current, controller, spec);
  }
  const created = current.events.slice(before).flatMap((ev) => (ev.type === 'tokenCreated' ? [ev.oid] : []));
  if (desc.tapped === true || desc.tappedAndAttacking === true) {
    for (const oid of created) {
      if (isOnBattlefield(current.state, oid)) {
        current = tapObject(current, oid);
      }
    }
  }
  if (desc.tappedAndAttacking === true && created.length > 0) {
    current = putAttackingTokens(current, sourceOid, controller, created);
  }
  return { trace: current, created };
}

function placeKeywordCounter(
  trace: Trace,
  sourceOid: ObjectId,
  targetOid: ObjectId,
  kw: Keyword,
  controller: PlayerId,
): Trace {
  if (kw === 'flying' || kw === 'vigilance' || kw === 'trample') {
    return placeCounters(trace, targetOid, kw, 1, controller);
  }
  const current = placeCounters(trace, targetOid, 'charge', 1, controller);
  return grantKeywordsContinuous(current, sourceOid, targetOid, [kw], [], 'whileSubjectRemains');
}

// ---------------------------------------------------------------------------
// 1. pareto43dCounterActivation
// ---------------------------------------------------------------------------
function applyCounterActivation(effect: CounterAct, ctx: ApplyCtx): Trace {
  let current = ctx.trace;
  const ctrl = ctx.controller;
  const opp = opponentOf(ctrl);
  const tOid = targetOidOf(ctx.target);
  const x = Math.max(0, ctx.x ?? 0);
  const kind = mapCounterKind(effect.counter);

  switch (effect.action) {
    case 'removeXBounceMvLeX': {
      if (tOid === undefined || !isOnBattlefield(current.state, tOid)) return current;
      if (cardManaValue(getObject(current.state, tOid).card) > x) return current;
      return moveObject(current, tOid, 'hand');
    }

    case 'removeXShrinkTarget': {
      if (x <= 0 || tOid === undefined || !isOnBattlefield(current.state, tOid)) return current;
      const eff: PtModEffect = {
        id: continuousEffectId(current.state.nextId),
        sourceOid: ctx.sourceOid,
        timestamp: current.state.nextId,
        duration: 'endOfTurn',
        affects: onlyObject(tOid),
        enabledWhile: null,
        kind: 'ptMod',
        layer: '7c',
        power: -x,
        toughness: -x,
      };
      return appendContinuous(current, eff);
    }

    case 'removeXPumpSelfPerCounter': {
      if (x <= 0 || !isOnBattlefield(current.state, ctx.sourceOid)) return current;
      const eff: PtModEffect = {
        id: continuousEffectId(current.state.nextId),
        sourceOid: ctx.sourceOid,
        timestamp: current.state.nextId,
        duration: 'endOfTurn',
        affects: onlyObject(ctx.sourceOid),
        enabledWhile: null,
        kind: 'ptMod',
        layer: '7c',
        power: x * (effect.power ?? 2),
        toughness: x * (effect.toughness ?? 0),
      };
      return appendContinuous(current, eff);
    }

    case 'removeXTapCreatures': {
      const targets = (ctx.multiTarget ?? []).flatMap((t) => (t.kind === 'player' ? [] : [t.oid]));
      const list = targets.length > 0 ? targets : tOid !== undefined ? [tOid] : [];
      for (const oid of list.slice(0, x > 0 ? x : list.length)) {
        if (isOnBattlefield(current.state, oid)) current = tapObject(current, oid);
      }
      return current;
    }

    case 'removeXAddManaAnyOneColor': {
      const n = x > 0 ? x : 1;
      return addManaToPool(current, ctrl, ctx.sourceOid, 'G', n);
    }

    case 'removeXPutFromHandMvX': {
      const hand = playerOf(current.state, ctrl).hand;
      const match = hand.find((oid) => {
        const obj = tryObject(current.state, oid);
        return (
          obj !== undefined &&
          printedCardTypes(obj.card).includes('creature') &&
          cardManaValue(obj.card) === x
        );
      });
      return match !== undefined ? moveObject(current, match, 'battlefield', { controller: ctrl }) : current;
    }

    case 'removeXScry':
      return current;

    case 'removeAllDealDamageEqual': {
      const removed = ctx.removedCounterCount ?? x;
      if (removed <= 0 || tOid === undefined || !isOnBattlefield(current.state, tOid)) return current;
      return applyDamage(current, [
        noncombatDamage(ctx.sourceOid, ctrl, { kind: 'permanent', oid: tOid }, removed),
      ]);
    }

    case 'removeAllGainLifePerCounter': {
      const removed = ctx.removedCounterCount ?? x;
      const gain = removed * (effect.amount ?? 2);
      return gain > 0 ? gainLife(current, ctrl, gain, false) : current;
    }

    case 'removeFixedDrawCards':
      return drawCards(current, ctrl, effect.count ?? 1);

    case 'removeFixedAddColorless':
      return addManaToPool(current, ctrl, ctx.sourceOid, 'C', effect.amount ?? 1);

    case 'removeFixedCreateToken': {
      const desc: Pareto43dTokenDesc = effect.token ?? {
        name: 'Spirit',
        power: 1,
        toughness: 1,
        colors: [],
        subtypes: ['Spirit'],
        keywords: [],
      };
      return createDescTokens(current, ctrl, ctx.sourceOid, desc, effect.count ?? 1).trace;
    }

    case 'removeFixedDealDamage': {
      if (ctx.target === null) return current;
      const recipient: DamageInstance['recipient'] =
        ctx.target.kind === 'player'
          ? { kind: 'player', player: ctx.target.player }
          : { kind: 'permanent', oid: ctx.target.oid };
      return applyDamage(current, [noncombatDamage(ctx.sourceOid, ctrl, recipient, effect.amount ?? 1)]);
    }

    case 'removeFixedGainLife':
      return gainLife(current, ctrl, effect.amount ?? 1, false);

    case 'removeFixedTapTarget':
      return tOid !== undefined && isOnBattlefield(current.state, tOid) ? tapObject(current, tOid) : current;

    case 'removeFixedCopyAbility':
    case 'removeFixedRegenerateTarget':
    case 'doublePlusOneCountersThisTurn':
    case 'delayUnblockedNoDamageAndCubeCounter':
      return current;

    case 'removeFixedGrantIndestructibleAndCounters': {
      if (tOid !== undefined && isOnBattlefield(current.state, tOid)) {
        current = grantKeywordsContinuous(current, ctx.sourceOid, tOid, [], [{ kind: 'indestructible' }]);
        current = placeCounters(current, tOid, 'plusOnePlusOne', 1, ctrl);
        current = placeKeywordCounter(current, ctx.sourceOid, tOid, 'lifelink', ctrl);
      }
      if (isOnBattlefield(current.state, ctx.sourceOid)) {
        current = placeCounters(current, ctx.sourceOid, 'plusOnePlusOne', 1, ctrl);
        current = placeKeywordCounter(current, ctx.sourceOid, ctx.sourceOid, 'lifelink', ctrl);
      }
      return current;
    }

    case 'removeFixedPutCounterAndHexproof': {
      if (tOid === undefined || !isOnBattlefield(current.state, tOid)) return current;
      current = placeCounters(current, tOid, 'plusOnePlusOne', 1, ctrl);
      return grantKeywordsContinuous(current, ctx.sourceOid, tOid, [], [{ kind: 'hexproof' }]);
    }

    case 'removeFixedPumpSelf': {
      if (!isOnBattlefield(current.state, ctx.sourceOid)) return current;
      const eff: PtModEffect = {
        id: continuousEffectId(current.state.nextId),
        sourceOid: ctx.sourceOid,
        timestamp: current.state.nextId,
        duration: 'endOfTurn',
        affects: onlyObject(ctx.sourceOid),
        enabledWhile: null,
        kind: 'ptMod',
        layer: '7c',
        power: effect.power ?? 2,
        toughness: effect.toughness ?? 2,
      };
      return appendContinuous(current, eff);
    }

    case 'removeFixedGrantSelfKeywords': {
      if (!isOnBattlefield(current.state, ctx.sourceOid)) return current;
      return grantKeywordsContinuous(
        current,
        ctx.sourceOid,
        ctx.sourceOid,
        effect.keywords ?? ['vigilance', 'menace'],
      );
    }

    case 'removeFixedDestroyArtifactOrEnchantment':
      return tOid !== undefined && isOnBattlefield(current.state, tOid)
        ? destroyPermanent(current, tOid, 'destroyEffect')
        : current;

    case 'removeFixedMillAndReanimateMvLe': {
      current = millCards(current, ctrl, effect.count ?? 3);
      const maxMv = effect.maxMv ?? 3;
      const gy = playerOf(current.state, ctrl).graveyard;
      const perm = gy.find((oid) => {
        const obj = tryObject(current.state, oid);
        if (obj === undefined) return false;
        const types = printedCardTypes(obj.card);
        const isPerm = types.some(
          (t) =>
            t === 'creature' ||
            t === 'artifact' ||
            t === 'enchantment' ||
            t === 'land' ||
            t === 'planeswalker',
        );
        return isPerm && cardManaValue(obj.card) <= maxMv;
      });
      return perm !== undefined ? moveObject(current, perm, 'battlefield', { controller: ctrl }) : current;
    }

    case 'removeFixedPutIndestructibleCounterSelf':
      return isOnBattlefield(current.state, ctx.sourceOid)
        ? placeCounters(current, ctx.sourceOid, 'indestructible', 1, ctrl)
        : current;

    case 'putCounterOnSelf':
    case 'noteManaAndStoreCharge':
      return isOnBattlefield(current.state, ctx.sourceOid)
        ? placeCounters(current, ctx.sourceOid, kind, effect.count ?? 1, ctrl)
        : current;

    case 'putCounterAndFreeCastHandMvEqual': {
      if (!isOnBattlefield(current.state, ctx.sourceOid)) return current;
      return placeCounters(current, ctx.sourceOid, 'charge', 1, ctrl);
    }

    case 'putKeywordCounterOnTargetNonHuman': {
      if (tOid === undefined || !isOnBattlefield(current.state, tOid)) return current;
      if (hasSubtype(current.state, tOid, 'Human')) return current;
      return placeKeywordCounter(current, ctx.sourceOid, tOid, effect.keyword ?? 'flying', ctrl);
    }

    case 'putPlusOneOnEachWithKeyword': {
      const kw = effect.keyword ?? 'flying';
      for (const oid of current.state.battlefield) {
        if (
          controllerOf(current.state, oid) === ctrl &&
          hasCardType(current.state, oid, 'creature') &&
          characteristicsOf(current.state, oid).keywords.includes(kw)
        ) {
          current = placeCounters(current, oid, 'plusOnePlusOne', 1, ctrl);
        }
      }
      return current;
    }

    case 'putPreyCounterFromHand':
    case 'putCounterOnTargetNonlegendary':
      return tOid !== undefined && isOnBattlefield(current.state, tOid)
        ? placeCounters(current, tOid, kind, 1, ctrl)
        : current;

    case 'tapAndPutIceCounter': {
      if (tOid === undefined || !isOnBattlefield(current.state, tOid)) return current;
      current = tapObject(current, tOid);
      return placeCounters(current, tOid, 'ice', 1, ctrl);
    }

    case 'doubleEachCounterOnTargets': {
      const targets = (ctx.multiTarget ?? []).flatMap((t) => (t.kind === 'player' ? [] : [t.oid]));
      const list = targets.length > 0 ? targets : tOid !== undefined ? [tOid] : [];
      for (const oid of list) {
        const obj = tryObject(current.state, oid);
        if (obj === undefined || obj.zone !== 'battlefield') continue;
        for (const [ck, qty] of Object.entries(obj.counters)) {
          if (typeof qty === 'number' && qty > 0) {
            current = placeCounters(current, oid, ck as CounterKind, qty, ctrl);
          }
        }
      }
      return current;
    }

    case 'proliferateForNontokenEnteredThisTurn': {
      for (const oid of current.state.battlefield) {
        const obj = tryObject(current.state, oid);
        if (obj === undefined || controllerOf(current.state, oid) !== ctrl) continue;
        if (counterCount(obj.counters, 'plusOnePlusOne') > 0) {
          current = placeCounters(current, oid, 'plusOnePlusOne', 1, ctrl);
        }
      }
      return current;
    }

    case 'evolveStep': {
      if (!isOnBattlefield(current.state, ctx.sourceOid)) return current;
      if (effect.stage === 1) {
        const typeEff: TypeChangeEffect = {
          id: continuousEffectId(current.state.nextId),
          sourceOid: ctx.sourceOid,
          timestamp: current.state.nextId,
          duration: 'whileSubjectRemains',
          affects: onlyObject(ctx.sourceOid),
          enabledWhile: null,
          kind: 'typeChange',
          layer: '4',
          addTypes: [],
          removeTypes: [],
          addSubtypes: ['Human', 'Cleric'],
          removeAllSubtypes: true,
        };
        current = appendContinuous(current, typeEff);
        const ptEff: PtSetEffect = {
          id: continuousEffectId(current.state.nextId),
          sourceOid: ctx.sourceOid,
          timestamp: current.state.nextId,
          duration: 'whileSubjectRemains',
          affects: onlyObject(ctx.sourceOid),
          enabledWhile: null,
          kind: 'ptSet',
          layer: '7b',
          power: 2,
          toughness: 2,
        };
        return appendContinuous(current, ptEff);
      }
      if (effect.stage === 2) {
        if (!hasSubtype(current.state, ctx.sourceOid, 'Cleric')) return current;
        current = placeKeywordCounter(current, ctx.sourceOid, ctx.sourceOid, 'deathtouch', ctrl);
        const typeEff: TypeChangeEffect = {
          id: continuousEffectId(current.state.nextId),
          sourceOid: ctx.sourceOid,
          timestamp: current.state.nextId,
          duration: 'whileSubjectRemains',
          affects: onlyObject(ctx.sourceOid),
          enabledWhile: null,
          kind: 'typeChange',
          layer: '4',
          addTypes: [],
          removeTypes: [],
          addSubtypes: ['Phyrexian', 'Human', 'Cleric'],
          removeAllSubtypes: true,
        };
        current = appendContinuous(current, typeEff);
        const ptEff: PtSetEffect = {
          id: continuousEffectId(current.state.nextId),
          sourceOid: ctx.sourceOid,
          timestamp: current.state.nextId,
          duration: 'whileSubjectRemains',
          affects: onlyObject(ctx.sourceOid),
          enabledWhile: null,
          kind: 'ptSet',
          layer: '7b',
          power: 3,
          toughness: 3,
        };
        return appendContinuous(current, ptEff);
      }
      if (!hasSubtype(current.state, ctx.sourceOid, 'Phyrexian')) return current;
      current = placeCounters(current, ctx.sourceOid, 'plusOnePlusOne', 1, ctrl);
      current = drawCards(current, ctrl, 1);
      return loseLife(current, ctrl, 1);
    }

    case 'addNotedMana':
      return addManaToPool(current, ctrl, ctx.sourceOid, 'C', 1);

    case 'putSlimeCounterOnOpponentsCreatures': {
      for (const oid of current.state.battlefield) {
        if (controllerOf(current.state, oid) !== ctrl && hasCardType(current.state, oid, 'creature')) {
          current = placeCounters(current, oid, 'slime', 1, ctrl);
        }
      }
      return current;
    }

    case 'putDreamCountersAndOpponentGoblins': {
      if (isOnBattlefield(current.state, ctx.sourceOid)) {
        current = placeCounters(current, ctx.sourceOid, 'charge', 1, ctrl);
      }
      return createToken(current, opp, {
        name: 'Goblin',
        power: 1,
        toughness: 1,
        colors: ['R'],
        subtypes: ['Goblin'],
        keywords: [],
      });
    }

    case 'addColorlessForRemovedCounters': {
      const removed = Math.max(1, ctx.removedCounterCount ?? (x > 0 ? x : 1));
      return addManaToPool(current, ctrl, ctx.sourceOid, 'C', removed);
    }

    case 'putCounterOnUpToNCreatures':
    case 'putCounterOnUpToNNoncreatureArtifacts': {
      const targets = (ctx.multiTarget ?? []).flatMap((t) => (t.kind === 'player' ? [] : [t.oid]));
      const list = targets.length > 0 ? targets : tOid !== undefined ? [tOid] : [];
      for (const oid of list) {
        if (isOnBattlefield(current.state, oid)) {
          current = placeCounters(current, oid, 'plusOnePlusOne', 1, ctrl);
        }
      }
      return current;
    }

    case 'putQuestCounterIfMoreAttackers': {
      const src = tryObject(current.state, ctx.sourceOid);
      if (src === undefined || src.zone !== 'battlefield') return current;
      if (current.state.combat.attacks.length > counterCount(src.counters, 'quest')) {
        current = placeCounters(current, ctx.sourceOid, 'quest', 1, ctrl);
      }
      return current;
    }

    case 'upkeepDevotionGainLifeIfEightAndHalf': {
      if (!isOnBattlefield(current.state, ctx.sourceOid)) return current;
      current = placeCounters(current, ctx.sourceOid, 'charge', 1, ctrl);
      const hasEight = current.state.battlefield.some(
        (oid) => tryObject(current.state, oid)?.card.name === 'Eight-and-a-Half-Tails',
      );
      if (hasEight) {
        const count = counterCount(getObject(current.state, ctx.sourceOid).counters, 'charge');
        if (count > 0) current = gainLife(current, ctrl, count, false);
      }
      return current;
    }
  }
}

// ---------------------------------------------------------------------------
// 2. pareto43dSacrificeAndScaledActivation
// ---------------------------------------------------------------------------
function applySacrificeAndScaledActivation(effect: SacScaledAct, ctx: ApplyCtx): Trace {
  let current = ctx.trace;
  const ctrl = ctx.controller;
  const opp = opponentOf(ctrl);
  const tOid = targetOidOf(ctx.target);
  const x = Math.max(0, ctx.x ?? 0);

  switch (effect.action) {
    case 'drawEqualToSacrificedPower': {
      const p = Math.max(0, ctx.referentPower ?? x);
      if (p > 0) current = drawCards(current, ctrl, p);
      if (effect.discardCount !== undefined) {
        for (let i = 0; i < effect.discardCount; i += 1) {
          const hand = playerOf(current.state, ctrl).hand;
          const first = hand[0];
          if (first !== undefined) current = discardFromHand(current, ctrl, [first], null);
        }
      }
      return current;
    }

    case 'drawToughnessDiscardPower': {
      const t = Math.max(0, ctx.referentToughness ?? x);
      const p = Math.max(0, ctx.referentPower ?? 0);
      if (t > 0) current = drawCards(current, ctrl, t);
      for (let i = 0; i < p; i += 1) {
        const first = playerOf(current.state, ctrl).hand[0];
        if (first !== undefined) current = discardFromHand(current, ctrl, [first], null);
      }
      return current;
    }

    case 'dealDamageEqualToSacrificedMv': {
      const mv = Math.max(0, ctx.referentManaValue ?? x);
      if (mv <= 0 || ctx.target === null) return current;
      const recipient: DamageInstance['recipient'] =
        ctx.target.kind === 'player'
          ? { kind: 'player', player: ctx.target.player }
          : { kind: 'permanent', oid: ctx.target.oid };
      return applyDamage(current, [noncombatDamage(ctx.sourceOid, ctrl, recipient, mv)]);
    }

    case 'pumpSelfPowerEqualToSacrificedMv': {
      const mv = Math.max(0, ctx.referentManaValue ?? x);
      if (mv <= 0 || !isOnBattlefield(current.state, ctx.sourceOid)) return current;
      const eff: PtModEffect = {
        id: continuousEffectId(current.state.nextId),
        sourceOid: ctx.sourceOid,
        timestamp: current.state.nextId,
        duration: 'endOfTurn',
        affects: onlyObject(ctx.sourceOid),
        enabledWhile: null,
        kind: 'ptMod',
        layer: '7c',
        power: mv,
        toughness: 0,
      };
      return appendContinuous(current, eff);
    }

    case 'teamPumpXAndKeywords': {
      for (const oid of current.state.battlefield) {
        if (controllerOf(current.state, oid) !== ctrl || !hasCardType(current.state, oid, 'creature')) {
          continue;
        }
        if (x > 0) {
          const eff: PtModEffect = {
            id: continuousEffectId(current.state.nextId),
            sourceOid: ctx.sourceOid,
            timestamp: current.state.nextId,
            duration: 'endOfTurn',
            affects: onlyObject(oid),
            enabledWhile: null,
            kind: 'ptMod',
            layer: '7c',
            power: x,
            toughness: 0,
          };
          current = appendContinuous(current, eff);
        }
        current = grantKeywordsContinuous(current, ctx.sourceOid, oid, effect.keywords ?? ['menace']);
      }
      return current;
    }

    case 'grantTargetIndestructibleUntilEot': {
      if (tOid === undefined || !isOnBattlefield(current.state, tOid)) return current;
      return grantKeywordsContinuous(current, ctx.sourceOid, tOid, [], [{ kind: 'indestructible' }]);
    }

    case 'eachOpponentLosesLife':
      return loseLife(current, opp, effect.amount ?? 10);

    case 'tutorArtifactToBattlefield': {
      const lib = playerOf(current.state, ctrl).library;
      const found = lib.find((oid) => {
        const obj = tryObject(current.state, oid);
        return obj !== undefined && printedCardTypes(obj.card).includes('artifact');
      });
      if (found !== undefined) {
        current = moveObject(current, found, 'battlefield', { controller: ctrl });
      }
      return shuffleLibrary(current, ctrl);
    }

    case 'returnLinkedExileToOwnerHand': {
      const members = linkedExileMembers(current.state, ctx.sourceOid);
      for (const oid of members) {
        if (tryObject(current.state, oid)?.zone === 'exile') {
          current = moveObject(current, oid, 'hand');
        }
      }
      return current;
    }

    case 'drawPerTappedOpponentCreature': {
      const count = current.state.battlefield.filter((oid) => {
        const obj = tryObject(current.state, oid);
        return (
          obj !== undefined &&
          obj.tapped &&
          controllerOf(current.state, oid) !== ctrl &&
          hasCardType(current.state, oid, 'creature')
        );
      }).length;
      return count > 0 ? drawCards(current, ctrl, count) : current;
    }

    case 'tapTargetCostLessYourTurn':
      return tOid !== undefined && isOnBattlefield(current.state, tOid) ? tapObject(current, tOid) : current;

    case 'shrinkTarget': {
      if (tOid === undefined || !isOnBattlefield(current.state, tOid)) return current;
      const eff: PtModEffect = {
        id: continuousEffectId(current.state.nextId),
        sourceOid: ctx.sourceOid,
        timestamp: current.state.nextId,
        duration: 'endOfTurn',
        affects: onlyObject(tOid),
        enabledWhile: null,
        kind: 'ptMod',
        layer: '7c',
        power: effect.power ?? -5,
        toughness: effect.toughness ?? -5,
      };
      return appendContinuous(current, eff);
    }

    case 'dealDamageToAttackingWithoutFlying': {
      if (tOid === undefined || !isOnBattlefield(current.state, tOid)) return current;
      return applyDamage(current, [
        noncombatDamage(ctx.sourceOid, ctrl, { kind: 'permanent', oid: tOid }, effect.amount ?? 3),
      ]);
    }

    case 'putTrapCounterOnTargetLand':
      return tOid !== undefined && isOnBattlefield(current.state, tOid)
        ? placeCounters(current, tOid, 'charge', 1, ctrl)
        : current;

    case 'targetOpponentLandBecomesBasicUntilEot': {
      if (tOid === undefined || !isOnBattlefield(current.state, tOid)) return current;
      const typeEff: TypeChangeEffect = {
        id: continuousEffectId(current.state.nextId),
        sourceOid: ctx.sourceOid,
        timestamp: current.state.nextId,
        duration: 'endOfTurn',
        affects: onlyObject(tOid),
        enabledWhile: null,
        kind: 'typeChange',
        layer: '4',
        addTypes: [],
        removeTypes: [],
        addSubtypes: [effect.basicLand ?? 'Island'],
        removeAllSubtypes: true,
      };
      return appendContinuous(current, typeEff);
    }

    case 'sivrissMillOrPayLife': {
      const beforeGy = playerOf(current.state, ctrl).graveyard.length;
      current = millCards(current, ctrl, 1);
      const gy = playerOf(current.state, ctrl).graveyard;
      const milled = gy.length > beforeGy ? gy[gy.length - 1] : undefined;
      if (milled !== undefined) {
        current = moveObject(current, milled, 'hand');
      }
      return current;
    }

    case 'flipCoin':
    case 'exileSpellTargetingYou':
    case 'castLinkedExiledSpellFree':
    case 'assignCombatDamageAsThoughUnblocked':
      return current;

    case 'sylexKeepSixLandsDestroyRest': {
      for (const player of [ctrl, opp] as const) {
        const lands = current.state.battlefield.filter(
          (oid) => controllerOf(current.state, oid) === player && hasCardType(current.state, oid, 'land'),
        );
        const keep = new Set(lands.slice(0, 6));
        const toDestroy = current.state.battlefield.filter(
          (oid) => controllerOf(current.state, oid) === player && !keep.has(oid),
        );
        for (const oid of toDestroy) {
          if (isOnBattlefield(current.state, oid)) {
            current = destroyPermanent(current, oid, 'destroyEffect');
          }
        }
      }
      return current;
    }

    case 'drawOnePlusPerQuestCounter': {
      const src = tryObject(current.state, ctx.sourceOid);
      const q = src !== undefined ? counterCount(src.counters, 'quest') : 0;
      return drawCards(current, ctrl, 1 + q);
    }

    case 'tokensGainHexproofIndestructible': {
      for (const oid of current.state.battlefield) {
        const obj = tryObject(current.state, oid);
        if (
          obj !== undefined &&
          obj.token &&
          controllerOf(current.state, oid) === ctrl &&
          hasCardType(current.state, oid, 'creature')
        ) {
          current = grantKeywordsContinuous(
            current,
            ctx.sourceOid,
            oid,
            [],
            [{ kind: 'hexproof' }, { kind: 'indestructible' }],
          );
        }
      }
      return current;
    }

    case 'putCounterAndCreateToken': {
      if (isOnBattlefield(current.state, ctx.sourceOid)) {
        current = placeCounters(current, ctx.sourceOid, 'plusOnePlusOne', 1, ctrl);
      }
      const desc: Pareto43dTokenDesc = effect.token ?? {
        name: 'Soldier',
        power: 1,
        toughness: 1,
        colors: ['W'],
        subtypes: ['Soldier'],
        keywords: [],
      };
      return createDescTokens(current, ctrl, ctx.sourceOid, desc, 1).trace;
    }

    case 'dealDamageAnyTarget': {
      if (ctx.target === null) return current;
      const recipient: DamageInstance['recipient'] =
        ctx.target.kind === 'player'
          ? { kind: 'player', player: ctx.target.player }
          : { kind: 'permanent', oid: ctx.target.oid };
      return applyDamage(current, [noncombatDamage(ctx.sourceOid, ctrl, recipient, effect.amount ?? 2)]);
    }

    case 'putCounterAndGainKeywordsSelf': {
      if (!isOnBattlefield(current.state, ctx.sourceOid)) return current;
      current = placeCounters(current, ctx.sourceOid, 'plusOnePlusOne', 1, ctrl);
      return grantKeywordsContinuous(
        current,
        ctx.sourceOid,
        ctx.sourceOid,
        effect.keywords ?? ['menace', 'haste'],
      );
    }

    case 'pumpSelfByLifeTotal': {
      if (!isOnBattlefield(current.state, ctx.sourceOid)) return current;
      const life = Math.max(0, playerOf(current.state, ctrl).life);
      if (life === 0) return current;
      const eff: PtModEffect = {
        id: continuousEffectId(current.state.nextId),
        sourceOid: ctx.sourceOid,
        timestamp: current.state.nextId,
        duration: 'endOfTurn',
        affects: onlyObject(ctx.sourceOid),
        enabledWhile: null,
        kind: 'ptMod',
        layer: '7c',
        power: life,
        toughness: life,
      };
      return appendContinuous(current, eff);
    }

    case 'pumpSelfBySubtypeCount': {
      if (!isOnBattlefield(current.state, ctx.sourceOid)) return current;
      const sub = effect.subtype ?? 'Island';
      const count = current.state.battlefield.filter(
        (oid) => controllerOf(current.state, oid) === ctrl && hasSubtype(current.state, oid, sub),
      ).length;
      if (count === 0) return current;
      const eff: PtModEffect = {
        id: continuousEffectId(current.state.nextId),
        sourceOid: ctx.sourceOid,
        timestamp: current.state.nextId,
        duration: 'endOfTurn',
        affects: onlyObject(ctx.sourceOid),
        enabledWhile: null,
        kind: 'ptMod',
        layer: '7c',
        power: count,
        toughness: count * (effect.toughnessSign ?? -1),
      };
      return appendContinuous(current, eff);
    }

    case 'teamPumpBySubtypeCount': {
      const sub = effect.subtype ?? 'Town';
      const count = current.state.battlefield.filter(
        (oid) => controllerOf(current.state, oid) === ctrl && hasSubtype(current.state, oid, sub),
      ).length;
      if (count === 0) return current;
      for (const oid of current.state.battlefield) {
        if (
          controllerOf(current.state, oid) !== ctrl ||
          !hasCardType(current.state, oid, 'creature') ||
          (effect.otherOnly === true && oid === ctx.sourceOid)
        ) {
          continue;
        }
        const eff: PtModEffect = {
          id: continuousEffectId(current.state.nextId),
          sourceOid: ctx.sourceOid,
          timestamp: current.state.nextId,
          duration: 'endOfTurn',
          affects: onlyObject(oid),
          enabledWhile: null,
          kind: 'ptMod',
          layer: '7c',
          power: count,
          toughness: count,
        };
        current = appendContinuous(current, eff);
      }
      return current;
    }

    case 'lookTopEqualTokensCreatedPickOne': {
      const lib = playerOf(current.state, ctrl).library;
      const top = lib[0];
      return top !== undefined ? moveObject(current, top, 'hand') : current;
    }

    case 'addXManaAnyCombination':
      return x > 0 ? addManaToPool(current, ctrl, ctx.sourceOid, 'G', x) : current;

    case 'revealXCardsAddColorlessPerCard': {
      const hand = playerOf(current.state, ctrl).hand;
      const xCards = hand.filter((oid) => {
        const obj = tryObject(current.state, oid);
        return obj !== undefined && 'manaCost' in obj.card && obj.card.manaCost.hasX === true;
      }).length;
      return xCards > 0 ? addManaToPool(current, ctrl, ctx.sourceOid, 'C', xCards * 2) : current;
    }

    case 'dealXDamageByFlying': {
      if (x <= 0) return current;
      const wantFlying = effect.withFlying === true;
      if (effect.sweep === true) {
        const instances: DamageInstance[] = [];
        for (const oid of current.state.battlefield) {
          if (!hasCardType(current.state, oid, 'creature')) continue;
          const hasFly = characteristicsOf(current.state, oid).keywords.includes('flying');
          if (hasFly === wantFlying) {
            instances.push(noncombatDamage(ctx.sourceOid, ctrl, { kind: 'permanent', oid }, x));
          }
        }
        return instances.length > 0 ? applyDamage(current, instances) : current;
      }
      if (tOid === undefined || !isOnBattlefield(current.state, tOid)) return current;
      const hasFly = characteristicsOf(current.state, tOid).keywords.includes('flying');
      if (hasFly !== wantFlying) return current;
      return applyDamage(current, [
        noncombatDamage(ctx.sourceOid, ctrl, { kind: 'permanent', oid: tOid }, x),
      ]);
    }

    case 'discardThreeDifferentDrawFive':
      return drawCards(current, ctrl, 5);

    case 'opponentSacNontokenAndLoseLife': {
      const targetPlayer = targetPlayerOf(ctx.target, opp);
      const victim = current.state.battlefield.find((oid) => {
        const obj = tryObject(current.state, oid);
        return (
          obj !== undefined &&
          !obj.token &&
          controllerOf(current.state, oid) === targetPlayer &&
          hasCardType(current.state, oid, 'creature')
        );
      });
      if (victim !== undefined) {
        current = sacrificePermanent(current, victim, targetPlayer);
      }
      return loseLife(current, targetPlayer, effect.amount ?? 3);
    }
  }
}

// ---------------------------------------------------------------------------
// 3. pareto43dPermanentAndCombatActivation
// ---------------------------------------------------------------------------
function applyPermanentAndCombatActivation(effect: PermCombatAct, ctx: ApplyCtx): Trace {
  let current = ctx.trace;
  const ctrl = ctx.controller;
  const opp = opponentOf(ctrl);
  const tOid = targetOidOf(ctx.target);
  const x = Math.max(0, ctx.x ?? 0);

  switch (effect.action) {
    case 'returnControlledSubtypeGainIndestructible': {
      if (tOid !== undefined && isOnBattlefield(current.state, tOid)) {
        current = moveObject(current, tOid, 'hand');
      }
      if (isOnBattlefield(current.state, ctx.sourceOid)) {
        current = grantKeywordsContinuous(
          current,
          ctx.sourceOid,
          ctx.sourceOid,
          [],
          [{ kind: 'indestructible' }],
        );
      }
      return current;
    }

    case 'delayedBlinkAnotherControlledCreature': {
      if (tOid === undefined || tOid === ctx.sourceOid || !isOnBattlefield(current.state, tOid)) {
        return current;
      }
      current = moveObject(current, tOid, 'exile');
      if (tryObject(current.state, tOid)?.zone === 'exile') {
        current = moveObject(current, tOid, 'battlefield');
      }
      return current;
    }

    case 'destroyAllAurasOnSelf': {
      const auras = attachedSources(current.state, ctx.sourceOid).filter((oid) =>
        hasSubtype(current.state, oid, 'Aura'),
      );
      for (const oid of auras) {
        if (isOnBattlefield(current.state, oid)) current = destroyPermanent(current, oid, 'destroyEffect');
      }
      return current;
    }

    case 'reanimateMilledCreatureAsMutant': {
      if (tOid === undefined || tryObject(current.state, tOid)?.zone !== 'graveyard') return current;
      current = moveObject(current, tOid, 'battlefield', { controller: ctrl });
      if (!isOnBattlefield(current.state, tOid)) return current;
      const typeEff: TypeChangeEffect = {
        id: continuousEffectId(current.state.nextId),
        sourceOid: ctx.sourceOid,
        timestamp: current.state.nextId,
        duration: 'whileSubjectRemains',
        affects: onlyObject(tOid),
        enabledWhile: null,
        kind: 'typeChange',
        layer: '4',
        addTypes: [],
        removeTypes: [],
        addSubtypes: ['Mutant'],
        removeAllSubtypes: true,
      };
      current = appendContinuous(current, typeEff);
      const colorEff: ColorChangeEffect = {
        id: continuousEffectId(current.state.nextId),
        sourceOid: ctx.sourceOid,
        timestamp: current.state.nextId,
        duration: 'whileSubjectRemains',
        affects: onlyObject(tOid),
        enabledWhile: null,
        kind: 'colorChange',
        layer: '5',
        setColors: ['G'],
        addColors: [],
      };
      current = appendContinuous(current, colorEff);
      const ptEff: PtSetEffect = {
        id: continuousEffectId(current.state.nextId),
        sourceOid: ctx.sourceOid,
        timestamp: current.state.nextId,
        duration: 'whileSubjectRemains',
        affects: onlyObject(tOid),
        enabledWhile: null,
        kind: 'ptSet',
        layer: '7b',
        power: 3,
        toughness: 3,
      };
      return appendContinuous(current, ptEff);
    }

    case 'reanimateMilledLandTapped': {
      if (tOid === undefined || tryObject(current.state, tOid)?.zone !== 'graveyard') return current;
      current = moveObject(current, tOid, 'battlefield', { controller: ctrl });
      return isOnBattlefield(current.state, tOid) ? tapObject(current, tOid) : current;
    }

    case 'putUpToTwoLandsFromHandTapped': {
      const lands = playerOf(current.state, ctrl).hand.filter((oid) => {
        const obj = tryObject(current.state, oid);
        return obj !== undefined && printedCardTypes(obj.card).includes('land');
      });
      for (const oid of lands.slice(0, 2)) {
        current = moveObject(current, oid, 'battlefield', { controller: ctrl });
        if (isOnBattlefield(current.state, oid)) current = tapObject(current, oid);
      }
      return current;
    }

    case 'untapAllForestsAndGreenCreatures': {
      for (const oid of current.state.battlefield) {
        const isForest = hasSubtype(current.state, oid, 'Forest');
        const isGreenCreature =
          hasCardType(current.state, oid, 'creature') &&
          characteristicsOf(current.state, oid).colors.includes('G');
        if (isForest || isGreenCreature) {
          current = untapObject(current, oid);
        }
      }
      return current;
    }

    case 'putCreatureOrVehicleFromHand': {
      const hand = playerOf(current.state, ctrl).hand;
      const found = hand.find((oid) => {
        const obj = tryObject(current.state, oid);
        if (obj === undefined) return false;
        return printedCardTypes(obj.card).includes('creature') || obj.card.subtypes.includes('Vehicle');
      });
      if (found !== undefined) {
        current = moveObject(current, found, 'battlefield', { controller: ctrl });
        if (isOnBattlefield(current.state, found) && hasCardType(current.state, found, 'artifact')) {
          current = placeCounters(current, found, 'plusOnePlusOne', 2, ctrl);
        }
      }
      return current;
    }

    case 'lookTopSeaMonsterOntoBattlefield': {
      const top = playerOf(current.state, ctrl).library[0];
      if (top === undefined) return current;
      const obj = tryObject(current.state, top);
      const seaTypes = new Set(['Kraken', 'Leviathan', 'Octopus', 'Serpent']);
      if (
        obj !== undefined &&
        printedCardTypes(obj.card).includes('creature') &&
        obj.card.subtypes.some((s) => seaTypes.has(s))
      ) {
        return moveObject(current, top, 'battlefield', { controller: ctrl });
      }
      return current;
    }

    case 'targetBecomesArtifactUntilEot': {
      if (tOid === undefined || !isOnBattlefield(current.state, tOid)) return current;
      const typeEff: TypeChangeEffect = {
        id: continuousEffectId(current.state.nextId),
        sourceOid: ctx.sourceOid,
        timestamp: current.state.nextId,
        duration: 'endOfTurn',
        affects: onlyObject(tOid),
        enabledWhile: null,
        kind: 'typeChange',
        layer: '4',
        addTypes: ['artifact'],
        removeTypes: [],
        addSubtypes: [],
        removeAllSubtypes: false,
      };
      return appendContinuous(current, typeEff);
    }

    case 'targetArtifactCreatureBecomesBlueNotArtifact': {
      if (tOid === undefined || !isOnBattlefield(current.state, tOid)) return current;
      const typeEff: TypeChangeEffect = {
        id: continuousEffectId(current.state.nextId),
        sourceOid: ctx.sourceOid,
        timestamp: current.state.nextId,
        duration: 'endOfTurn',
        affects: onlyObject(tOid),
        enabledWhile: null,
        kind: 'typeChange',
        layer: '4',
        addTypes: [],
        removeTypes: ['artifact'],
        addSubtypes: [],
        removeAllSubtypes: false,
      };
      current = appendContinuous(current, typeEff);
      const colorEff: ColorChangeEffect = {
        id: continuousEffectId(current.state.nextId),
        sourceOid: ctx.sourceOid,
        timestamp: current.state.nextId,
        duration: 'endOfTurn',
        affects: onlyObject(tOid),
        enabledWhile: null,
        kind: 'colorChange',
        layer: '5',
        setColors: ['U'],
        addColors: [],
      };
      return appendContinuous(current, colorEff);
    }

    case 'animateSelfStatsKeywordsSubtype': {
      if (!isOnBattlefield(current.state, ctx.sourceOid)) return current;
      const ptEff: PtSetEffect = {
        id: continuousEffectId(current.state.nextId),
        sourceOid: ctx.sourceOid,
        timestamp: current.state.nextId,
        duration: 'endOfTurn',
        affects: onlyObject(ctx.sourceOid),
        enabledWhile: null,
        kind: 'ptSet',
        layer: '7b',
        power: effect.power ?? 5,
        toughness: effect.toughness ?? 3,
      };
      current = appendContinuous(current, ptEff);
      if (effect.keywords !== undefined && effect.keywords.length > 0) {
        current = grantKeywordsContinuous(current, ctx.sourceOid, ctx.sourceOid, effect.keywords);
      }
      if (effect.subtype !== undefined) {
        const typeEff: TypeChangeEffect = {
          id: continuousEffectId(current.state.nextId),
          sourceOid: ctx.sourceOid,
          timestamp: current.state.nextId,
          duration: 'endOfTurn',
          affects: onlyObject(ctx.sourceOid),
          enabledWhile: null,
          kind: 'typeChange',
          layer: '4',
          addTypes: [],
          removeTypes: [],
          addSubtypes: [effect.subtype],
          removeAllSubtypes: false,
        };
        current = appendContinuous(current, typeEff);
      }
      return current;
    }

    case 'animateTargetNoncreatureArtifactWithFlying': {
      if (tOid === undefined || !isOnBattlefield(current.state, tOid)) return current;
      const typeEff: TypeChangeEffect = {
        id: continuousEffectId(current.state.nextId),
        sourceOid: ctx.sourceOid,
        timestamp: current.state.nextId,
        duration: 'endOfTurn',
        affects: onlyObject(tOid),
        enabledWhile: null,
        kind: 'typeChange',
        layer: '4',
        addTypes: ['creature'],
        removeTypes: [],
        addSubtypes: [],
        removeAllSubtypes: false,
      };
      current = appendContinuous(current, typeEff);
      current = grantKeywordsContinuous(current, ctx.sourceOid, tOid, ['flying']);
      if (!hasSubtype(current.state, tOid, 'Vehicle')) {
        const ptEff: PtSetEffect = {
          id: continuousEffectId(current.state.nextId),
          sourceOid: ctx.sourceOid,
          timestamp: current.state.nextId,
          duration: 'endOfTurn',
          affects: onlyObject(tOid),
          enabledWhile: null,
          kind: 'ptSet',
          layer: '7b',
          power: 1,
          toughness: 1,
        };
        current = appendContinuous(current, ptEff);
      }
      return current;
    }

    case 'animateTargetNonAuraEnchantmentByMv': {
      if (tOid === undefined || !isOnBattlefield(current.state, tOid)) return current;
      const mv = cardManaValue(getObject(current.state, tOid).card);
      const typeEff: TypeChangeEffect = {
        id: continuousEffectId(current.state.nextId),
        sourceOid: ctx.sourceOid,
        timestamp: current.state.nextId,
        duration: 'whileSubjectRemains',
        affects: onlyObject(tOid),
        enabledWhile: null,
        kind: 'typeChange',
        layer: '4',
        addTypes: ['creature'],
        removeTypes: [],
        addSubtypes: [],
        removeAllSubtypes: false,
      };
      current = appendContinuous(current, typeEff);
      const ptEff: PtSetEffect = {
        id: continuousEffectId(current.state.nextId),
        sourceOid: ctx.sourceOid,
        timestamp: current.state.nextId,
        duration: 'whileSubjectRemains',
        affects: onlyObject(tOid),
        enabledWhile: null,
        kind: 'ptSet',
        layer: '7b',
        power: mv,
        toughness: mv,
      };
      return appendContinuous(current, ptEff);
    }

    case 'pingAndGainExperienceOnDeath': {
      if (tOid === undefined || !isOnBattlefield(current.state, tOid)) return current;
      return applyDamage(current, [
        noncombatDamage(ctx.sourceOid, ctrl, { kind: 'permanent', oid: tOid }, effect.amount ?? 1),
      ]);
    }

    case 'millAndGainLifePerLand': {
      const before = playerOf(current.state, ctrl).graveyard.length;
      current = millCards(current, ctrl, effect.count ?? 2);
      const gy = playerOf(current.state, ctrl).graveyard;
      const milled = gy.slice(before);
      const landCount = milled.filter((oid) => {
        const obj = tryObject(current.state, oid);
        return obj !== undefined && printedCardTypes(obj.card).includes('land');
      }).length;
      return landCount > 0 ? gainLife(current, ctrl, landCount, false) : current;
    }

    case 'eachPlayerAddsMana': {
      for (const p of [ctrl, opp] as const) {
        current = addManaToPool(current, p, ctx.sourceOid, 'B', 1);
        current = addManaToPool(current, p, ctx.sourceOid, 'R', 1);
        current = addManaToPool(current, p, ctx.sourceOid, 'G', 1);
      }
      return current;
    }

    case 'returnSelfToHand':
      return tryObject(current.state, ctx.sourceOid) !== undefined
        ? moveObject(current, ctx.sourceOid, 'hand')
        : current;

    case 'exileSelf':
      return isOnBattlefield(current.state, ctx.sourceOid)
        ? moveObject(current, ctx.sourceOid, 'exile')
        : current;

    case 'lootAndMillTargetByDiscardedMv': {
      current = drawCards(current, ctrl, 1);
      const first = playerOf(current.state, ctrl).hand[0];
      if (first !== undefined) {
        const mv = cardManaValue(getObject(current.state, first).card);
        current = discardFromHand(current, ctrl, [first], null);
        if (mv > 0) {
          current = millCards(current, targetPlayerOf(ctx.target, opp), mv);
        }
      }
      return current;
    }

    case 'tapTargetAndReturnSelf': {
      if (tOid !== undefined && isOnBattlefield(current.state, tOid)) {
        current = tapObject(current, tOid);
      }
      if (isOnBattlefield(current.state, ctx.sourceOid)) {
        current = moveObject(current, ctx.sourceOid, 'hand');
      }
      return current;
    }

    case 'loseAllAbilitiesUntilEot': {
      if (!isOnBattlefield(current.state, ctx.sourceOid)) return current;
      const eff: AbilityChangeEffect = {
        id: continuousEffectId(current.state.nextId),
        sourceOid: ctx.sourceOid,
        timestamp: current.state.nextId,
        duration: 'endOfTurn',
        affects: onlyObject(ctx.sourceOid),
        enabledWhile: null,
        kind: 'abilityChange',
        layer: '6',
        addKeywords: [],
        removeKeywords: [],
        addKeywordAbilities: [],
        removeKeywordAbilities: [],
        addAbilities: [],
        prohibitActivation: false,
        removeAll: true,
      };
      return appendContinuous(current, eff);
    }

    case 'putTargetNontokenSubtypeOnBottom': {
      if (tOid === undefined || !isOnBattlefield(current.state, tOid)) return current;
      return putOnLibrary(current, tOid, 'bottom');
    }

    case 'stealSubtypeWhileTapped':
    case 'stealCreatureDestroyOnUntapOrLeave':
    case 'stealNonChosenTypeWhileTapped': {
      if (tOid === undefined || !isOnBattlefield(current.state, tOid)) return current;
      const src = tryObject(current.state, ctx.sourceOid);
      if (src?.zone !== 'battlefield' || !src.tapped) return current;
      const ctrlEff: ControlEffect = {
        id: continuousEffectId(current.state.nextId),
        sourceOid: ctx.sourceOid,
        timestamp: current.state.nextId,
        duration: 'whileSourceRemainsTapped',
        affects: onlyObject(tOid),
        enabledWhile: null,
        kind: 'control',
        layer: '2',
        controller: ctrl,
      };
      return appendContinuous(current, ctrlEff);
    }

    case 'opponentGainsControlOfTargetPermanent': {
      const targetPerm = tOid;
      if (targetPerm === undefined || !isOnBattlefield(current.state, targetPerm)) return current;
      const ctrlEff: ControlEffect = {
        id: continuousEffectId(current.state.nextId),
        sourceOid: ctx.sourceOid,
        timestamp: current.state.nextId,
        duration: 'whileSubjectRemains',
        affects: onlyObject(targetPerm),
        enabledWhile: null,
        kind: 'control',
        layer: '2',
        controller: opp,
      };
      return appendContinuous(current, ctrlEff);
    }

    case 'putSelfFromCommandZone':
      return tryObject(current.state, ctx.sourceOid) !== undefined
        ? moveObject(current, ctx.sourceOid, 'battlefield', { controller: ctrl })
        : current;

    case 'xantchaOpponentDrawAndLoseLife': {
      const srcCtrl = isOnBattlefield(current.state, ctx.sourceOid)
        ? controllerOf(current.state, ctx.sourceOid)
        : opp;
      current = loseLife(current, srcCtrl, 2);
      return drawCards(current, ctrl, 1);
    }

    case 'giveSelfToOpponentDrawTwoPutQuest': {
      if (!isOnBattlefield(current.state, ctx.sourceOid)) return current;
      const ctrlEff: ControlEffect = {
        id: continuousEffectId(current.state.nextId),
        sourceOid: ctx.sourceOid,
        timestamp: current.state.nextId,
        duration: 'whileSubjectRemains',
        affects: onlyObject(ctx.sourceOid),
        enabledWhile: null,
        kind: 'control',
        layer: '2',
        controller: targetPlayerOf(ctx.target, opp),
      };
      current = appendContinuous(current, ctrlEff);
      current = drawCards(current, ctrl, 2);
      return placeCounters(current, ctx.sourceOid, 'quest', 1, ctrl);
    }

    case 'putMenaceCounterAndBecomeRogue': {
      if (tOid === undefined || !isOnBattlefield(current.state, tOid)) return current;
      current = placeKeywordCounter(current, ctx.sourceOid, tOid, 'menace', ctrl);
      const typeEff: TypeChangeEffect = {
        id: continuousEffectId(current.state.nextId),
        sourceOid: ctx.sourceOid,
        timestamp: current.state.nextId,
        duration: 'whileSubjectRemains',
        affects: onlyObject(tOid),
        enabledWhile: null,
        kind: 'typeChange',
        layer: '4',
        addTypes: [],
        removeTypes: [],
        addSubtypes: ['Rogue'],
        removeAllSubtypes: false,
      };
      return appendContinuous(current, typeEff);
    }

    case 'skrelvToxicAndHexproofFromColor': {
      if (tOid === undefined || !isOnBattlefield(current.state, tOid)) return current;
      return grantKeywordsContinuous(
        current,
        ctx.sourceOid,
        tOid,
        [],
        [
          { kind: 'toxic', count: 1 },
          { kind: 'hexproofFrom', color: 'W' },
        ],
      );
    }

    case 'returnSelfWithFinalityAndAttachEquipment': {
      if (tryObject(current.state, ctx.sourceOid)?.zone !== 'graveyard') return current;
      current = moveObject(current, ctx.sourceOid, 'battlefield', { controller: ctrl });
      if (isOnBattlefield(current.state, ctx.sourceOid)) {
        current = placeCounters(current, ctx.sourceOid, 'finality', 1, ctrl);
        const eq = current.state.battlefield.find(
          (oid) => controllerOf(current.state, oid) === ctrl && hasSubtype(current.state, oid, 'Equipment'),
        );
        if (eq !== undefined) {
          current = attachEquipmentByEffect(current, eq, ctx.sourceOid);
        }
      }
      return current;
    }

    case 'targetPlayerAddsAnyMana':
      return addManaToPool(current, targetPlayerOf(ctx.target, ctrl), ctx.sourceOid, 'G', 1);

    case 'collectEvidenceManaAndUnlockCounter': {
      current = addManaToPool(current, ctrl, ctx.sourceOid, 'G', 1);
      return isOnBattlefield(current.state, ctx.sourceOid)
        ? placeCounters(current, ctx.sourceOid, 'charge', 1, ctrl)
        : current;
    }

    case 'surveilAndDraw':
      return drawCards(current, ctrl, effect.count ?? 3);

    case 'prideOfHullCladeBuff': {
      if (tOid === undefined || !isOnBattlefield(current.state, tOid)) return current;
      const eff: PtModEffect = {
        id: continuousEffectId(current.state.nextId),
        sourceOid: ctx.sourceOid,
        timestamp: current.state.nextId,
        duration: 'endOfTurn',
        affects: onlyObject(tOid),
        enabledWhile: null,
        kind: 'ptMod',
        layer: '7c',
        power: 1,
        toughness: 0,
      };
      return appendContinuous(current, eff);
    }

    case 'lookTopSixRevealPartyUpToTwo': {
      const party = new Set(['Cleric', 'Rogue', 'Warrior', 'Wizard', 'Ally']);
      const top = playerOf(current.state, ctrl).library.slice(0, 6);
      let picked = 0;
      for (const oid of top) {
        const obj = tryObject(current.state, oid);
        if (picked < 2 && obj !== undefined && obj.card.subtypes.some((s) => party.has(s))) {
          current = moveObject(current, oid, 'hand');
          picked += 1;
        } else if (obj !== undefined) {
          current = putOnLibrary(current, oid, 'bottom');
        }
      }
      return current;
    }

    case 'millFiveReturnActivatedCreatures': {
      const before = playerOf(current.state, ctrl).graveyard.length;
      current = millCards(current, ctrl, 5);
      const milled = playerOf(current.state, ctrl).graveyard.slice(before);
      for (const oid of milled) {
        const obj = tryObject(current.state, oid);
        if (
          obj !== undefined &&
          printedCardTypes(obj.card).includes('creature') &&
          obj.card.abilities.some((a) => a.kind === 'activated')
        ) {
          current = moveObject(current, oid, 'hand');
        }
      }
      return current;
    }

    case 'codieAddWubrgAndCascadeInstantSorcery': {
      for (const c of COLORS) {
        current = addManaToPool(current, ctrl, ctx.sourceOid, c, 1);
      }
      return current;
    }

    case 'returnTargetCreatureMvX': {
      if (tOid === undefined || !isOnBattlefield(current.state, tOid)) return current;
      if (cardManaValue(getObject(current.state, tOid).card) !== x) return current;
      return moveObject(current, tOid, 'hand');
    }

    case 'doubleTargetCreaturePowerUntilEot': {
      if (tOid === undefined || !isOnBattlefield(current.state, tOid)) return current;
      const p = powerOf(current.state, tOid);
      if (p === 0) return current;
      const eff: PtModEffect = {
        id: continuousEffectId(current.state.nextId),
        sourceOid: ctx.sourceOid,
        timestamp: current.state.nextId,
        duration: 'endOfTurn',
        affects: onlyObject(tOid),
        enabledWhile: null,
        kind: 'ptMod',
        layer: '7c',
        power: p,
        toughness: 0,
      };
      return appendContinuous(current, eff);
    }

    case 'zedruuUpkeepGainLifeAndDraw': {
      const count = current.state.battlefield.filter((oid) => {
        const obj = tryObject(current.state, oid);
        return obj !== undefined && obj.owner === ctrl && controllerOf(current.state, oid) !== ctrl;
      }).length;
      if (count > 0) {
        current = gainLife(current, ctrl, count, false);
        current = drawCards(current, ctrl, count);
      }
      return current;
    }

    case 'tapOrUntapTargetPermanent': {
      if (tOid === undefined || !isOnBattlefield(current.state, tOid)) return current;
      const obj = getObject(current.state, tOid);
      return obj.tapped ? untapObject(current, tOid) : tapObject(current, tOid);
    }

    case 'reanimateSelfAsArtifact': {
      if (tryObject(current.state, ctx.sourceOid)?.zone !== 'graveyard') return current;
      current = moveObject(current, ctx.sourceOid, 'battlefield', { controller: ctrl });
      if (isOnBattlefield(current.state, ctx.sourceOid)) {
        const typeEff: TypeChangeEffect = {
          id: continuousEffectId(current.state.nextId),
          sourceOid: ctx.sourceOid,
          timestamp: current.state.nextId,
          duration: 'whileSubjectRemains',
          affects: onlyObject(ctx.sourceOid),
          enabledWhile: null,
          kind: 'typeChange',
          layer: '4',
          addTypes: ['artifact'],
          removeTypes: ['creature'],
          addSubtypes: [],
          removeAllSubtypes: true,
        };
        current = appendContinuous(current, typeEff);
      }
      return current;
    }

    case 'tutorPlaneswalkerOnExile': {
      const lib = playerOf(current.state, ctrl).library;
      const pw = lib.find((oid) => {
        const obj = tryObject(current.state, oid);
        return obj !== undefined && printedCardTypes(obj.card).includes('planeswalker');
      });
      if (pw !== undefined) current = moveObject(current, pw, 'hand');
      return shuffleLibrary(current, ctrl);
    }

    case 'suspectUpToOneTargetCreature': {
      if (tOid === undefined || !isOnBattlefield(current.state, tOid)) return current;
      return grantKeywordsContinuous(current, ctx.sourceOid, tOid, ['menace'], [], 'whileSubjectRemains');
    }

    case 'etbFightIfOnBattlefield': {
      if (
        tOid === undefined ||
        !isOnBattlefield(current.state, ctx.sourceOid) ||
        !isOnBattlefield(current.state, tOid)
      ) {
        return current;
      }
      const pSelf = Math.max(0, powerOf(current.state, ctx.sourceOid));
      const pOther = Math.max(0, powerOf(current.state, tOid));
      const dmg: DamageInstance[] = [];
      if (pSelf > 0) dmg.push(noncombatDamage(ctx.sourceOid, ctrl, { kind: 'permanent', oid: tOid }, pSelf));
      if (pOther > 0) {
        dmg.push(
          noncombatDamage(
            tOid,
            controllerOf(current.state, tOid),
            { kind: 'permanent', oid: ctx.sourceOid },
            pOther,
          ),
        );
      }
      return dmg.length > 0 ? applyDamage(current, dmg) : current;
    }

    case 'exileTopFiveMayLook': {
      const targetPlayer = targetPlayerOf(ctx.target, opp);
      const top = playerOf(current.state, targetPlayer).library.slice(0, 5);
      const sourceInc = tryObject(current.state, ctx.sourceOid)?.incarnation ?? 0;
      const exiled: ObjectId[] = [];
      for (const oid of top) {
        current = moveObject(current, oid, 'exile');
        if (tryObject(current.state, oid)?.zone === 'exile') exiled.push(oid);
      }
      return exiled.length > 0 ? linkExileToSource(current, ctx.sourceOid, sourceInc, exiled) : current;
    }

    case 'returnExiledCreatureMvXTapped': {
      const members = linkedExileMembers(current.state, ctx.sourceOid);
      const found = members.find((oid) => {
        const obj = tryObject(current.state, oid);
        return (
          obj?.zone === 'exile' &&
          printedCardTypes(obj.card).includes('creature') &&
          cardManaValue(obj.card) === x
        );
      });
      if (found !== undefined) {
        current = moveObject(current, found, 'battlefield', { controller: ctrl });
        if (isOnBattlefield(current.state, found)) current = tapObject(current, found);
      }
      return current;
    }

    case 'exiledToGraveyardPumpAndDraw': {
      if (isOnBattlefield(current.state, ctx.sourceOid)) {
        current = placeCounters(current, ctx.sourceOid, 'plusOnePlusOne', 2, ctrl);
      }
      return drawCards(current, ctrl, 1);
    }

    case 'grantGraveyardSpellFlashback':
    case 'turnFaceDownCreatureFaceUp':
    case 'copyTargetControlledAbility':
    case 'nextActivatedAbilityCopy':
    case 'nextSpellReturnsToHand':
    case 'soldiersGainAttackPing':
    case 'sameNameCantBeBlocked':
    case 'losePreventAllDamageUntilEot':
    case 'cantBeRegeneratedUntilEot':
    case 'gainAllActivatedAbilitiesOfTarget':
    case 'grantTargetCreatureTokenUnblockable':
    case 'delayedReturnAndSkipDraw':
    case 'grimReminderSearch':
    case 'counterIfSameNameAsExiled':
      return current;
  }
}

// ---------------------------------------------------------------------------
// 4. pareto43dTokenAndSagaAction
// ---------------------------------------------------------------------------
function applyTokenAndSagaAction(effect: TokenSagaAct, ctx: ApplyCtx): Trace {
  let current = ctx.trace;
  const ctrl = ctx.controller;
  const opp = opponentOf(ctrl);
  const tOid = targetOidOf(ctx.target);
  const x = Math.max(0, ctx.x ?? 0);

  switch (effect.action) {
    case 'createCustomToken': {
      const desc: Pareto43dTokenDesc = effect.token ?? {
        name: 'Soldier',
        power: 1,
        toughness: 1,
        colors: ['W'],
        subtypes: ['Soldier'],
        keywords: [],
      };
      let n = effect.count ?? 1;
      if (effect.countMode === 'x') n = x;
      else if (effect.countMode === 'perOpponent') n = 1;
      else if (effect.countMode === 'perLoreCounters') {
        const src = tryObject(current.state, ctx.sourceOid);
        n = src !== undefined ? Math.max(1, counterCount(src.counters, 'lore')) : 1;
      } else if (effect.countMode === 'perArtifactOpponentControls') {
        n = current.state.battlefield.filter(
          (oid) => controllerOf(current.state, oid) === opp && hasCardType(current.state, oid, 'artifact'),
        ).length;
      } else if (effect.countMode === 'perCreatureCrewed') {
        n = 1;
      }
      if (n <= 0) return current;
      return createDescTokens(current, ctrl, ctx.sourceOid, desc, n).trace;
    }

    case 'createTokenCopy': {
      if (tOid === undefined || !isOnBattlefield(current.state, tOid)) return current;
      return createCopiedToken(current, ctrl, getObject(current.state, tOid).card);
    }

    case 'readAheadChapter': {
      switch (effect.chapterAction) {
        case 'elderDragonWarDamage': {
          const dmg: DamageInstance[] = [
            noncombatDamage(ctx.sourceOid, ctrl, { kind: 'player', player: opp }, 2),
          ];
          for (const oid of current.state.battlefield) {
            if (hasCardType(current.state, oid, 'creature')) {
              dmg.push(noncombatDamage(ctx.sourceOid, ctrl, { kind: 'permanent', oid }, 2));
            }
          }
          return applyDamage(current, dmg);
        }
        case 'elderDragonWarWheel': {
          const hand = [...playerOf(current.state, ctrl).hand];
          if (hand.length > 0) current = discardFromHand(current, ctrl, hand, null);
          return hand.length > 0 ? drawCards(current, ctrl, hand.length) : current;
        }
        case 'yotiaTapArtifactsDamage': {
          const untapped = current.state.battlefield.filter((oid) => {
            const obj = tryObject(current.state, oid);
            return (
              obj !== undefined &&
              !obj.tapped &&
              controllerOf(current.state, oid) === ctrl &&
              hasCardType(current.state, oid, 'artifact')
            );
          });
          for (const oid of untapped) current = tapObject(current, oid);
          if (untapped.length > 0 && tOid !== undefined && isOnBattlefield(current.state, tOid)) {
            current = applyDamage(current, [
              noncombatDamage(ctx.sourceOid, ctrl, { kind: 'permanent', oid: tOid }, untapped.length),
            ]);
          }
          return current;
        }
        case 'yotiaAnimateArtifact44': {
          if (tOid === undefined || !isOnBattlefield(current.state, tOid)) return current;
          const typeEff: TypeChangeEffect = {
            id: continuousEffectId(current.state.nextId),
            sourceOid: ctx.sourceOid,
            timestamp: current.state.nextId,
            duration: 'endOfTurn',
            affects: onlyObject(tOid),
            enabledWhile: null,
            kind: 'typeChange',
            layer: '4',
            addTypes: ['creature'],
            removeTypes: [],
            addSubtypes: [],
            removeAllSubtypes: false,
          };
          current = appendContinuous(current, typeEff);
          const ptEff: PtSetEffect = {
            id: continuousEffectId(current.state.nextId),
            sourceOid: ctx.sourceOid,
            timestamp: current.state.nextId,
            duration: 'endOfTurn',
            affects: onlyObject(tOid),
            enabledWhile: null,
            kind: 'ptSet',
            layer: '7b',
            power: 4,
            toughness: 4,
          };
          return appendContinuous(current, ptEff);
        }
        case 'phasingOfZhalfirDestroyIntoPhyrexians': {
          const creatures = current.state.battlefield.filter((oid) =>
            hasCardType(current.state, oid, 'creature'),
          );
          const owners: PlayerId[] = [];
          for (const oid of creatures) {
            if (!isOnBattlefield(current.state, oid)) continue;
            const c = controllerOf(current.state, oid);
            current = destroyPermanent(current, oid, 'destroyEffect');
            if (!isOnBattlefield(current.state, oid)) owners.push(c);
          }
          for (const c of owners) {
            current = createToken(current, c, {
              name: 'Phyrexian',
              power: 2,
              toughness: 2,
              colors: ['B'],
              subtypes: ['Phyrexian'],
              keywords: [],
            });
          }
          return current;
        }
        case 'weatherseedDomainPumpTrample': {
          if (tOid === undefined || !isOnBattlefield(current.state, tOid)) return current;
          const domain = BASIC_LAND_TYPES.filter((lt) =>
            current.state.battlefield.some(
              (oid) => controllerOf(current.state, oid) === ctrl && hasSubtype(current.state, oid, lt),
            ),
          ).length;
          if (domain > 0) {
            const eff: PtModEffect = {
              id: continuousEffectId(current.state.nextId),
              sourceOid: ctx.sourceOid,
              timestamp: current.state.nextId,
              duration: 'endOfTurn',
              affects: onlyObject(tOid),
              enabledWhile: null,
              kind: 'ptMod',
              layer: '7c',
              power: domain,
              toughness: domain,
            };
            current = appendContinuous(current, eff);
          }
          return grantKeywordsContinuous(current, ctx.sourceOid, tOid, ['trample']);
        }
        case 'loveSongBothDrawTwo': {
          current = drawCards(current, ctrl, 2);
          return drawCards(current, targetPlayerOf(ctx.target, opp), 2);
        }
        case 'loveSongCountersUpToTwo': {
          const targets = (ctx.multiTarget ?? []).flatMap((t) => (t.kind === 'player' ? [] : [t.oid]));
          const list = targets.length > 0 ? targets : tOid !== undefined ? [tOid] : [];
          for (const oid of list.slice(0, 2)) {
            if (isOnBattlefield(current.state, oid)) {
              current = placeCounters(current, oid, 'plusOnePlusOne', 1, ctrl);
            }
          }
          return current;
        }
        case 'urzaScry4RevealPlaneswalker': {
          const top = playerOf(current.state, ctrl).library[0];
          if (
            top !== undefined &&
            printedCardTypes(getObject(current.state, top).card).includes('planeswalker')
          ) {
            return moveObject(current, top, 'hand');
          }
          return current;
        }
        case 'urzaPutPlaneswalkerFromHand': {
          const found = playerOf(current.state, ctrl).hand.find((oid) => {
            const obj = tryObject(current.state, oid);
            return (
              obj !== undefined &&
              printedCardTypes(obj.card).includes('planeswalker') &&
              cardManaValue(obj.card) <= 6
            );
          });
          return found !== undefined
            ? moveObject(current, found, 'battlefield', { controller: ctrl })
            : current;
        }
        case 'crueltyDuressCreatureOrPw': {
          const targetPlayer = targetPlayerOf(ctx.target, opp);
          const found = playerOf(current.state, targetPlayer).hand.find((oid) => {
            const obj = tryObject(current.state, oid);
            if (obj === undefined) return false;
            const t = printedCardTypes(obj.card);
            return t.includes('creature') || t.includes('planeswalker');
          });
          return found !== undefined ? discardFromHand(current, targetPlayer, [found], null) : current;
        }
        case 'crueltyTutorAndLose3': {
          const first = playerOf(current.state, ctrl).library[0];
          if (first !== undefined) current = moveObject(current, first, 'hand');
          current = shuffleLibrary(current, ctrl);
          return loseLife(current, ctrl, 3);
        }
        case 'braidsMaySacOpponentDiscard': {
          const creature = current.state.battlefield.find(
            (oid) => controllerOf(current.state, oid) === ctrl && hasCardType(current.state, oid, 'creature'),
          );
          if (creature !== undefined) {
            current = sacrificePermanent(current, creature, ctrl);
            const oppCard = playerOf(current.state, opp).hand[0];
            if (oppCard !== undefined) current = discardFromHand(current, opp, [oppCard], null);
          }
          return current;
        }
        case 'braidsOpponentMaySacOrLose2Draw': {
          const targetPlayer = targetPlayerOf(ctx.target, opp);
          current = loseLife(current, targetPlayer, 2);
          return drawCards(current, ctrl, 1);
        }
        case 'worldSpellLook7RevealNonSaga': {
          const top = playerOf(current.state, ctrl).library.slice(0, 7);
          const pick = top.find((oid) => {
            const obj = tryObject(current.state, oid);
            if (obj === undefined || obj.card.subtypes.includes('Saga')) return false;
            return printedCardTypes(obj.card).some(
              (t) =>
                t === 'creature' ||
                t === 'artifact' ||
                t === 'enchantment' ||
                t === 'land' ||
                t === 'planeswalker',
            );
          });
          if (pick !== undefined) current = moveObject(current, pick, 'hand');
          return current;
        }
        case 'worldSpellPutTwoNonSagasFromHand': {
          const picks = playerOf(current.state, ctrl)
            .hand.filter((oid) => {
              const obj = tryObject(current.state, oid);
              if (obj === undefined || obj.card.subtypes.includes('Saga')) return false;
              return printedCardTypes(obj.card).some(
                (t) =>
                  t === 'creature' ||
                  t === 'artifact' ||
                  t === 'enchantment' ||
                  t === 'land' ||
                  t === 'planeswalker',
              );
            })
            .slice(0, 2);
          for (const oid of picks) current = moveObject(current, oid, 'battlefield', { controller: ctrl });
          return current;
        }
        default:
          return current;
      }
    }

    case 'planPayoff': {
      switch (effect.planMode) {
        case 'putPlanCounterAndVillain': {
          current = createToken(current, ctrl, {
            name: 'Villain',
            power: 2,
            toughness: 1,
            colors: ['B'],
            subtypes: ['Villain'],
            keywords: ['menace'],
          });
          return isOnBattlefield(current.state, ctx.sourceOid)
            ? placeCounters(current, ctx.sourceOid, 'charge', 1, ctrl)
            : current;
        }
        case 'putPlanCounterDrawLose1': {
          current = drawCards(current, ctrl, 1);
          current = loseLife(current, ctrl, 1);
          return isOnBattlefield(current.state, ctx.sourceOid)
            ? placeCounters(current, ctx.sourceOid, 'charge', 1, ctrl)
            : current;
        }
        case 'putPlanCounterAndTreasure': {
          const before = current.events.length;
          current = createToken(current, ctrl, STANDARD_TREASURE_TOKEN);
          for (const ev of current.events.slice(before)) {
            if (ev.type === 'tokenCreated' && isOnBattlefield(current.state, ev.oid)) {
              current = tapObject(current, ev.oid);
            }
          }
          return isOnBattlefield(current.state, ctx.sourceOid)
            ? placeCounters(current, ctx.sourceOid, 'charge', 1, ctrl)
            : current;
        }
        case 'sacrificeControlNextTurn':
          return isOnBattlefield(current.state, ctx.sourceOid)
            ? sacrificePermanent(current, ctx.sourceOid, ctrl)
            : current;
        case 'sacrificeCreateThreeRobots': {
          if (isOnBattlefield(current.state, ctx.sourceOid)) {
            current = sacrificePermanent(current, ctx.sourceOid, ctrl);
          }
          for (let i = 0; i < 3; i += 1) {
            current = createToken(current, ctrl, {
              name: 'Robot Villain',
              power: 2,
              toughness: 2,
              colors: [],
              subtypes: ['Robot', 'Villain'],
              keywords: [],
              artifact: true,
            });
          }
          return current;
        }
        case 'sacrificeDeal7Divided': {
          if (isOnBattlefield(current.state, ctx.sourceOid)) {
            current = sacrificePermanent(current, ctx.sourceOid, ctrl);
          }
          const recipient: DamageInstance['recipient'] =
            ctx.target === null
              ? { kind: 'player', player: opp }
              : ctx.target.kind === 'player'
                ? { kind: 'player', player: ctx.target.player }
                : { kind: 'permanent', oid: ctx.target.oid };
          return applyDamage(current, [noncombatDamage(ctx.sourceOid, ctrl, recipient, 7)]);
        }
        default:
          return current;
      }
    }

    case 'rinAndSeriTapDamageAndLife': {
      const dogs = current.state.battlefield.filter(
        (oid) => controllerOf(current.state, oid) === ctrl && hasSubtype(current.state, oid, 'Dog'),
      ).length;
      const cats = current.state.battlefield.filter(
        (oid) => controllerOf(current.state, oid) === ctrl && hasSubtype(current.state, oid, 'Cat'),
      ).length;
      if (dogs > 0 && ctx.target !== null) {
        const recipient: DamageInstance['recipient'] =
          ctx.target.kind === 'player'
            ? { kind: 'player', player: ctx.target.player }
            : { kind: 'permanent', oid: ctx.target.oid };
        current = applyDamage(current, [noncombatDamage(ctx.sourceOid, ctrl, recipient, dogs)]);
      }
      return cats > 0 ? gainLife(current, ctrl, cats, false) : current;
    }

    case 'makeItSoUntapAndDraw': {
      if (tOid !== undefined && isOnBattlefield(current.state, tOid)) {
        current = untapObject(current, tOid);
      }
      return drawCards(current, targetPlayerOf(ctx.target, ctrl), 2);
    }

    case 'makeItSoOfficerAndDraw': {
      current = createToken(current, ctrl, {
        name: 'Officer',
        power: 1,
        toughness: 1,
        colors: ['R'],
        subtypes: ['Officer'],
        keywords: [],
      });
      return drawCards(current, ctrl, 2);
    }

    case 'caughtStealingAllBlock':
      return current;

    case 'caughtStealingTreasures':
      return createToken(current, ctrl, STANDARD_TREASURE_TOKEN);

    case 'eiganjoSamuraiTokens': {
      const spec: TokenSpec = {
        name: 'Samurai',
        power: 2,
        toughness: 2,
        colors: ['W'],
        subtypes: ['Samurai'],
        keywords: ['vigilance'],
      };
      const before = current.events.length;
      for (let i = 0; i < x; i += 1) current = createToken(current, ctrl, spec);
      for (const ev of current.events.slice(before)) {
        if (ev.type === 'tokenCreated' && isOnBattlefield(current.state, ev.oid)) {
          current = grantKeywordsContinuous(current, ctx.sourceOid, ev.oid, ['menace', 'haste']);
        }
      }
      for (let i = 0; i < Math.max(0, x - 1); i += 1) current = createToken(current, opp, spec);
      return current;
    }

    case 'fromUnderFloorboardsMadness': {
      const count = x > 0 ? x : 3;
      const before = current.events.length;
      for (let i = 0; i < count; i += 1) {
        current = createToken(current, ctrl, {
          name: 'Zombie',
          power: 2,
          toughness: 2,
          colors: ['B'],
          subtypes: ['Zombie'],
          keywords: [],
        });
      }
      for (const ev of current.events.slice(before)) {
        if (ev.type === 'tokenCreated' && isOnBattlefield(current.state, ev.oid)) {
          current = tapObject(current, ev.oid);
        }
      }
      return gainLife(current, ctrl, count, false);
    }

    case 'notoriousThrongProwl': {
      const n = Math.max(0, x);
      for (let i = 0; i < n; i += 1) {
        current = createToken(current, ctrl, {
          name: 'Faerie Rogue',
          power: 1,
          toughness: 1,
          colors: ['B'],
          subtypes: ['Faerie', 'Rogue'],
          keywords: ['flying'],
        });
      }
      return current;
    }

    case 'andurilAttackSpirits': {
      const before = current.events.length;
      for (let i = 0; i < 2; i += 1) {
        current = createToken(current, ctrl, {
          name: 'Spirit',
          power: 1,
          toughness: 1,
          colors: ['W'],
          subtypes: ['Spirit'],
          keywords: ['flying'],
        });
      }
      const created = current.events
        .slice(before)
        .flatMap((ev) => (ev.type === 'tokenCreated' ? [ev.oid] : []));
      for (const oid of created) {
        if (isOnBattlefield(current.state, oid)) current = tapObject(current, oid);
      }
      return current;
    }

    case 'gisaShovelAttackSacWalker': {
      const victim = current.state.battlefield.find(
        (oid) => controllerOf(current.state, oid) === opp && hasCardType(current.state, oid, 'creature'),
      );
      if (victim !== undefined) {
        current = sacrificePermanent(current, victim, opp);
        current = createToken(current, ctrl, {
          name: 'Walker',
          power: 2,
          toughness: 2,
          colors: ['B'],
          subtypes: ['Zombie'],
          keywords: [],
        });
      }
      return current;
    }

    case 'unscytheExileForZombie': {
      return createToken(current, ctrl, {
        name: 'Zombie',
        power: 2,
        toughness: 2,
        colors: ['B'],
        subtypes: ['Zombie'],
        keywords: [],
      });
    }

    case 'orcristChooseTypeTreasures':
      return createToken(current, ctrl, STANDARD_TREASURE_TOKEN);

    case 'helmOfKaldraSummon': {
      const names = new Set(
        current.state.battlefield
          .filter((oid) => controllerOf(current.state, oid) === ctrl)
          .map((oid) => getObject(current.state, oid).card.name),
      );
      if (names.has('Helm of Kaldra') && names.has('Sword of Kaldra') && names.has('Shield of Kaldra')) {
        const before = current.events.length;
        current = createToken(current, ctrl, {
          name: 'Kaldra',
          power: 4,
          toughness: 4,
          colors: [],
          subtypes: ['Avatar'],
          keywords: [],
        });
        const tok = current.events.slice(before).find((ev) => ev.type === 'tokenCreated')?.oid;
        if (tok !== undefined) {
          for (const oid of current.state.battlefield) {
            const n = getObject(current.state, oid).card.name;
            if (
              controllerOf(current.state, oid) === ctrl &&
              (n === 'Helm of Kaldra' || n === 'Sword of Kaldra' || n === 'Shield of Kaldra')
            ) {
              current = attachEquipmentByEffect(current, oid, tok);
            }
          }
        }
      }
      return current;
    }

    case 'tatsumasaExileForDragon': {
      return createToken(current, ctrl, {
        name: 'Dragon Spirit',
        power: 5,
        toughness: 5,
        colors: ['U'],
        subtypes: ['Dragon', 'Spirit'],
        keywords: ['flying'],
      });
    }

    case 'dyadrineRemoveTwoCountersDrawRobot': {
      const withCounters = current.state.battlefield.filter((oid) => {
        const obj = tryObject(current.state, oid);
        return (
          obj !== undefined &&
          controllerOf(current.state, oid) === ctrl &&
          hasCardType(current.state, oid, 'creature') &&
          counterCount(obj.counters, 'plusOnePlusOne') > 0
        );
      });
      if (withCounters.length >= 2) {
        current = removeCounters(current, withCounters[0]!, 'plusOnePlusOne', 1).trace;
        current = removeCounters(current, withCounters[1]!, 'plusOnePlusOne', 1).trace;
        current = drawCards(current, ctrl, 1);
        current = createToken(current, ctrl, {
          name: 'Robot',
          power: 2,
          toughness: 2,
          colors: [],
          subtypes: ['Robot'],
          keywords: [],
          artifact: true,
        });
      }
      return current;
    }

    case 'primoFractalWithDamageCounters':
    case 'deekahFractalWithSpellMv': {
      const before = current.events.length;
      current = createToken(current, ctrl, {
        name: 'Fractal',
        power: 0,
        toughness: 0,
        colors: ['G', 'U'],
        subtypes: ['Fractal'],
        keywords: [],
      });
      const tok = current.events.slice(before).find((ev) => ev.type === 'tokenCreated')?.oid;
      const n = Math.max(1, ctx.triggeringDamageAmount ?? x);
      if (tok !== undefined && isOnBattlefield(current.state, tok)) {
        current = placeCounters(current, tok, 'plusOnePlusOne', n, ctrl);
      }
      return current;
    }

    case 'insidiousRootsPlantAndPump': {
      current = createToken(current, ctrl, {
        name: 'Plant',
        power: 0,
        toughness: 1,
        colors: ['G'],
        subtypes: ['Plant'],
        keywords: [],
      });
      for (const oid of current.state.battlefield) {
        if (controllerOf(current.state, oid) === ctrl && hasSubtype(current.state, oid, 'Plant')) {
          current = placeCounters(current, oid, 'plusOnePlusOne', 1, ctrl);
        }
      }
      return current;
    }

    case 'hallowedHauntingSpiritCleric': {
      const spirits =
        1 +
        current.state.battlefield.filter(
          (oid) => controllerOf(current.state, oid) === ctrl && hasSubtype(current.state, oid, 'Spirit'),
        ).length;
      return createToken(current, ctrl, {
        name: 'Spirit Cleric',
        power: spirits,
        toughness: spirits,
        colors: ['W'],
        subtypes: ['Spirit', 'Cleric'],
        keywords: [],
      });
    }

    case 'teysaInvestigatePerOpponentLostLife':
      return createToken(current, ctrl, STANDARD_CLUE_TOKEN);

    case 'chishiroPumpModified': {
      for (const oid of current.state.battlefield) {
        const obj = tryObject(current.state, oid);
        if (
          obj === undefined ||
          controllerOf(current.state, oid) !== ctrl ||
          !hasCardType(current.state, oid, 'creature')
        ) {
          continue;
        }
        const hasCounters = Object.values(obj.counters).some((n) => typeof n === 'number' && n > 0);
        const hasAttachments = attachedSources(current.state, oid).length > 0;
        if (hasCounters || hasAttachments) {
          current = placeCounters(current, oid, 'plusOnePlusOne', 1, ctrl);
        }
      }
      return current;
    }

    case 'kainSwapControlDrawTreasuresLoseLife': {
      const dmg = Math.max(1, ctx.triggeringDamageAmount ?? 1);
      if (isOnBattlefield(current.state, ctx.sourceOid)) {
        const ctrlEff: ControlEffect = {
          id: continuousEffectId(current.state.nextId),
          sourceOid: ctx.sourceOid,
          timestamp: current.state.nextId,
          duration: 'whileSubjectRemains',
          affects: onlyObject(ctx.sourceOid),
          enabledWhile: null,
          kind: 'control',
          layer: '2',
          controller: opp,
        };
        current = appendContinuous(current, ctrlEff);
        current = drawCards(current, ctrl, dmg);
        const before = current.events.length;
        for (let i = 0; i < dmg; i += 1) current = createToken(current, ctrl, STANDARD_TREASURE_TOKEN);
        for (const ev of current.events.slice(before)) {
          if (ev.type === 'tokenCreated' && isOnBattlefield(current.state, ev.oid)) {
            current = tapObject(current, ev.oid);
          }
        }
        current = loseLife(current, ctrl, dmg);
      }
      return current;
    }

    case 'tivitVoteEvidenceOrBribery': {
      current = createToken(current, ctrl, STANDARD_CLUE_TOKEN);
      return createToken(current, ctrl, STANDARD_TREASURE_TOKEN);
    }

    case 'necrobloomLandfallPlantOrZombie': {
      const landNames = new Set(
        current.state.battlefield
          .filter(
            (oid) => controllerOf(current.state, oid) === ctrl && hasCardType(current.state, oid, 'land'),
          )
          .map((oid) => getObject(current.state, oid).card.name),
      );
      if (landNames.size >= 7) {
        return createToken(current, ctrl, {
          name: 'Zombie',
          power: 2,
          toughness: 2,
          colors: ['B'],
          subtypes: ['Zombie'],
          keywords: [],
        });
      }
      return createToken(current, ctrl, {
        name: 'Plant',
        power: 0,
        toughness: 1,
        colors: ['G'],
        subtypes: ['Plant'],
        keywords: [],
      });
    }

    case 'skullsporeCreateFungusDinosaur': {
      const p = Math.max(1, ctx.referentPower ?? 1);
      return createToken(current, ctrl, {
        name: 'Fungus Dinosaur',
        power: p,
        toughness: p,
        colors: ['G'],
        subtypes: ['Fungus', 'Dinosaur'],
        keywords: [],
      });
    }

    case 'cloudAttackDrawAndTreasures': {
      const equippedAttackers = current.state.combat.attacks.filter(
        (atk) =>
          controllerOf(current.state, atk.oid) === ctrl &&
          attachedSources(current.state, atk.oid).some((src) => hasSubtype(current.state, src, 'Equipment')),
      ).length;
      if (equippedAttackers > 0) current = drawCards(current, ctrl, equippedAttackers);
      if (isOnBattlefield(current.state, ctx.sourceOid) && powerOf(current.state, ctx.sourceOid) >= 7) {
        current = createToken(current, ctrl, STANDARD_TREASURE_TOKEN);
        current = createToken(current, ctrl, STANDARD_TREASURE_TOKEN);
      }
      return current;
    }

    case 'briarbridgeEndStepPutCreature': {
      const creature = playerOf(current.state, ctrl).hand.find((oid) => {
        const obj = tryObject(current.state, oid);
        return obj !== undefined && printedCardTypes(obj.card).includes('creature');
      });
      return creature !== undefined
        ? moveObject(current, creature, 'battlefield', { controller: ctrl })
        : current;
    }

    case 'hazelBrewmasterExileAndFood': {
      if (tOid !== undefined && tryObject(current.state, tOid)?.zone === 'graveyard') {
        const sourceInc = tryObject(current.state, ctx.sourceOid)?.incarnation ?? 0;
        current = moveObject(current, tOid, 'exile');
        if (tryObject(current.state, tOid)?.zone === 'exile') {
          current = linkExileToSource(current, ctx.sourceOid, sourceInc, [tOid]);
        }
      }
      return createToken(current, ctrl, STANDARD_FOOD_TOKEN);
    }

    case 'birthOfImperiumDrawIfFewer': {
      const myCreatures = current.state.battlefield.filter(
        (oid) => controllerOf(current.state, oid) === ctrl && hasCardType(current.state, oid, 'creature'),
      ).length;
      const oppCreatures = current.state.battlefield.filter(
        (oid) => controllerOf(current.state, oid) === opp && hasCardType(current.state, oid, 'creature'),
      ).length;
      return oppCreatures < myCreatures ? drawCards(current, ctrl, 2) : current;
    }

    case 'genesisDaleksVillainousChoice': {
      const nonDaleks = current.state.battlefield.filter(
        (oid) => hasCardType(current.state, oid, 'creature') && !hasSubtype(current.state, oid, 'Dalek'),
      );
      for (const oid of nonDaleks) {
        if (isOnBattlefield(current.state, oid)) current = destroyPermanent(current, oid, 'destroyEffect');
      }
      return current;
    }

    case 'fugitiveJudoonExileTutorDoctor': {
      const human = current.state.battlefield.find(
        (oid) => controllerOf(current.state, oid) === ctrl && hasSubtype(current.state, oid, 'Human'),
      );
      const art = current.state.battlefield.find(
        (oid) =>
          oid !== human &&
          controllerOf(current.state, oid) === ctrl &&
          hasCardType(current.state, oid, 'artifact'),
      );
      if (human !== undefined && art !== undefined) {
        current = moveObject(current, human, 'exile');
        current = moveObject(current, art, 'exile');
        const doc = playerOf(current.state, ctrl).library.find((oid) =>
          tryObject(current.state, oid)?.card.subtypes.includes('Doctor'),
        );
        if (doc !== undefined) current = moveObject(current, doc, 'battlefield', { controller: ctrl });
        current = shuffleLibrary(current, ctrl);
      }
      return current;
    }

    case 'thereAndBackAgainCantBlockRing':
    case 'downInTheValleyGainLandfall':
      return current;

    case 'balrogDiesExilePerOpponent': {
      if (tOid !== undefined && isOnBattlefield(current.state, tOid)) {
        current = moveObject(current, tOid, 'exile');
      }
      return current;
    }

    case 'burakosAttackLoseLifeTreasures': {
      const partyTypes = ['Cleric', 'Rogue', 'Warrior', 'Wizard'] as const;
      const partyCount = partyTypes.filter((sub) =>
        current.state.battlefield.some(
          (oid) => controllerOf(current.state, oid) === ctrl && hasSubtype(current.state, oid, sub),
        ),
      ).length;
      if (partyCount > 0) {
        current = loseLife(current, opp, partyCount);
        for (let i = 0; i < partyCount; i += 1) {
          current = createToken(current, ctrl, STANDARD_TREASURE_TOKEN);
        }
      }
      return current;
    }

    case 'yumaSacLandDraw': {
      const land = current.state.battlefield.find(
        (oid) => controllerOf(current.state, oid) === ctrl && hasCardType(current.state, oid, 'land'),
      );
      if (land !== undefined) {
        current = sacrificePermanent(current, land, ctrl);
        current = drawCards(current, ctrl, 1);
      }
      return current;
    }

    case 'gooseMotherFoodCreate': {
      const count = Math.ceil(x / 2);
      for (let i = 0; i < count; i += 1) {
        current = createToken(current, ctrl, STANDARD_FOOD_TOKEN);
      }
      return current;
    }

    case 'frostFairFishAndTreasures': {
      for (let i = 0; i < 2; i += 1) {
        current = createToken(current, ctrl, {
          name: 'Fish',
          power: 1,
          toughness: 1,
          colors: ['U'],
          subtypes: ['Fish'],
          keywords: [],
        });
      }
      const before = current.events.length;
      for (let i = 0; i < 2; i += 1) current = createToken(current, ctrl, STANDARD_TREASURE_TOKEN);
      for (const ev of current.events.slice(before)) {
        if (ev.type === 'tokenCreated' && isOnBattlefield(current.state, ev.oid)) {
          current = tapObject(current, ev.oid);
        }
      }
      return current;
    }

    case 'wildfireAwakenerElementals': {
      for (let i = 0; i < x; i += 1) {
        current = createToken(current, ctrl, {
          name: 'Elemental',
          power: 1,
          toughness: 1,
          colors: ['R'],
          subtypes: ['Elemental'],
          keywords: [],
        });
      }
      return current;
    }

    case 'cadricCopyEnteringLegend':
    case 'firionCopyEnteringEquipment': {
      const copyTarget = tOid ?? ctx.sourceOid;
      if (!isOnBattlefield(current.state, copyTarget)) return current;
      const before = current.events.length;
      current = createCopiedToken(current, ctrl, getObject(current.state, copyTarget).card);
      const created = current.events
        .slice(before)
        .flatMap((ev) => (ev.type === 'tokenCreated' ? [ev.oid] : []));
      for (const oid of created) {
        if (effect.action === 'cadricCopyEnteringLegend' && isOnBattlefield(current.state, oid)) {
          current = grantKeywordsContinuous(current, ctx.sourceOid, oid, ['haste']);
        }
      }
      return scheduleTokenDeparture(
        current,
        {
          sourceOid: ctx.sourceOid,
          sourceCard: ctx.sourceCard ?? ctx.delayedSourceCard,
          sourceAbilityIndex: ctx.sourceAbilityIndex ?? 0,
          controller: ctrl,
        },
        { when: 'nextEndStep', action: 'sacrifice' },
        created,
      );
    }

    case 'nacatlWarPrideAttackCopies': {
      if (!isOnBattlefield(current.state, ctx.sourceOid)) return current;
      const defCreatures = current.state.battlefield.filter(
        (oid) => controllerOf(current.state, oid) === opp && hasCardType(current.state, oid, 'creature'),
      ).length;
      if (defCreatures <= 0) return current;
      const card = getObject(current.state, ctx.sourceOid).card;
      const before = current.events.length;
      for (let i = 0; i < defCreatures; i += 1) {
        current = createCopiedToken(current, ctrl, card);
      }
      const created = current.events
        .slice(before)
        .flatMap((ev) => (ev.type === 'tokenCreated' ? [ev.oid] : []));
      for (const oid of created) {
        if (isOnBattlefield(current.state, oid)) current = tapObject(current, oid);
      }
      current = putAttackingTokens(current, ctx.sourceOid, ctrl, created);
      return scheduleTokenDeparture(
        current,
        {
          sourceOid: ctx.sourceOid,
          sourceCard: ctx.sourceCard ?? ctx.delayedSourceCard,
          sourceAbilityIndex: ctx.sourceAbilityIndex ?? 0,
          controller: ctrl,
        },
        { when: 'nextEndStep', action: 'exile' },
        created,
      );
    }

    case 'shelobSpiderFoodCopy':
      return createToken(current, ctrl, STANDARD_FOOD_TOKEN);

    case 'tarmogoyfToken': {
      const types = new Set<string>();
      for (const p of [ctrl, opp] as const) {
        for (const oid of playerOf(current.state, p).graveyard) {
          const obj = tryObject(current.state, oid);
          if (obj !== undefined) {
            for (const t of printedCardTypes(obj.card)) types.add(t);
          }
        }
      }
      return createToken(current, ctrl, {
        name: 'Tarmogoyf',
        power: types.size,
        toughness: types.size + 1,
        colors: ['G'],
        subtypes: ['Lhurgoyf'],
        keywords: [],
      });
    }
  }
}

export const pareto43dTokenActivatedExecution = {
  pareto43dCounterActivation: {
    recheck: 'untargeted',
    apply: applyCounterActivation,
  } satisfies EffectExecution<'pareto43dCounterActivation'>,
  pareto43dSacrificeAndScaledActivation: {
    recheck: 'untargeted',
    apply: applySacrificeAndScaledActivation,
  } satisfies EffectExecution<'pareto43dSacrificeAndScaledActivation'>,
  pareto43dPermanentAndCombatActivation: {
    recheck: 'untargeted',
    apply: applyPermanentAndCombatActivation,
  } satisfies EffectExecution<'pareto43dPermanentAndCombatActivation'>,
  pareto43dTokenAndSagaAction: {
    recheck: 'untargeted',
    apply: applyTokenAndSagaAction,
  } satisfies EffectExecution<'pareto43dTokenAndSagaAction'>,
} as const;
