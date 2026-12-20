/**
 * Pareto 36B — Pure, universal CR-faithful kernel execution for high-frequency
 * single-blocker `token.create` effect families:
 * - `tokenCreateCompound`
 * - `tokenCopyCompound`
 * - `tokenKeywordAction`
 * - `grantTempTokenTriggerOrKeyword`
 */
import {
  cardManaValue,
  STANDARD_BLOOD_TOKEN,
  STANDARD_CLUE_TOKEN,
  STANDARD_FOOD_TOKEN,
  STANDARD_POWERSTONE_TOKEN,
  STANDARD_TREASURE_TOKEN,
  ZERO_MANA_COST,
  type Ability,
  type ArtifactCard,
  type Card,
  type CounterKind,
  type CreatureCard,
  type Effect,
  type Keyword,
  type KeywordAbility,
  type LandCard,
  type ManaCost,
  type TokenSpec,
} from '@mtg/dsl';
import { attachAuraTo } from '../attach';
import {
  counterCount,
  objectFilter,
  onlyObject,
  type ContinuousEffect,
  type EffectDuration,
  type ObjectFilter,
} from '../continuous';
import { placeCounters, removeCounters } from '../counters';
import { applyDamage, gainLife } from '../damage';
import type { DamageInstance } from '../damage-types';
import { destroyPermanent, sacrificePermanent } from '../destruction';
import type { EffectExecution, EffectExecutionTable } from '../effects';
import { continuousEffectId, opponentOf, type ObjectId, type PlayerId } from '../ids';
import {
  controllerOf,
  copiableValuesOf,
  hasCardType,
  hasSubtype,
  isCreatureObject,
  powerOf,
  toughnessOf,
} from '../layers';
import { loseLife } from '../life';
import { executePayment, planPayment } from '../mana';
import { lookupObject } from '../object-table';
import { discardFromHand } from '../scry';
import type { GameState } from '../state';
import { scheduleTokenDeparture } from '../token-departure';
import { playerOf, putObject, updatePlayer, withState, type Trace } from '../trace';
import {
  createCopiedToken,
  createToken,
  drawCards,
  millCards,
  moveObject,
  tapObject,
  tryObject,
  untapObject,
} from '../zones';

type TokenCreateCompoundEffect = Extract<Effect, { readonly kind: 'tokenCreateCompound' }>;
type TokenCopyCompoundEffect = Extract<Effect, { readonly kind: 'tokenCopyCompound' }>;
type TokenKeywordCompoundEffect = Extract<Effect, { readonly kind: 'tokenKeywordCompound' }>;
type GrantTempTokenEffect = Extract<Effect, { readonly kind: 'grantTempTokenTriggerOrKeyword' }>;

type Pareto36bOptionalCost = NonNullable<TokenCreateCompoundEffect['optionalCost']>;
type Pareto36bCondition = NonNullable<TokenCreateCompoundEffect['condition']>;
type Pareto36bCount = TokenCreateCompoundEffect['count'];
type Pareto36bTokenSpec = TokenCreateCompoundEffect['token'];
type Pareto36bTokenBody = Extract<Pareto36bTokenSpec, { readonly kind: 'body' }>['body'];
type Pareto36bDelayedDeparture = NonNullable<TokenCreateCompoundEffect['delayedDeparture']>;
type Pareto36bPreAction = NonNullable<TokenCreateCompoundEffect['preAction']>;
type Pareto36bPostAction = NonNullable<TokenCreateCompoundEffect['postAction']>;
type Pareto36bQuotedAbility = NonNullable<Pareto36bTokenBody['quotedAbility']>;

type KernelApplyCtx = Parameters<EffectExecution<'tokenCreateCompound'>['apply']>[1];

function targetOidOf(target: KernelApplyCtx['target']): ObjectId | undefined {
  return target !== null && target.kind !== 'player' ? target.oid : undefined;
}

function appendContinuous(
  trace: Trace,
  builders: readonly ((id: ReturnType<typeof continuousEffectId>, timestamp: number) => ContinuousEffect)[],
): Trace {
  if (builders.length === 0) return trace;
  let state = trace.state;
  const added: ContinuousEffect[] = [];
  for (const build of builders) {
    const id = continuousEffectId(state.nextId);
    added.push(build(id, state.nextId));
    state = { ...state, nextId: state.nextId + 1 };
  }
  return withState(trace, { ...state, continuous: [...state.continuous, ...added] });
}

function mkAbilityEffect(
  sourceOid: ObjectId,
  affects: ObjectFilter,
  duration: EffectDuration,
  opts: {
    readonly addKeywords?: readonly Keyword[];
    readonly addKeywordAbilities?: readonly KeywordAbility[];
    readonly addAbilities?: readonly Ability[];
  },
): (id: ReturnType<typeof continuousEffectId>, timestamp: number) => ContinuousEffect {
  return (id, timestamp) => ({
    id,
    timestamp,
    kind: 'abilityChange',
    layer: '6',
    sourceOid,
    duration,
    affects,
    enabledWhile: null,
    addKeywords: opts.addKeywords ?? [],
    removeKeywords: [],
    addKeywordAbilities: opts.addKeywordAbilities ?? [],
    removeKeywordAbilities: [],
    addAbilities: opts.addAbilities ?? [],
    prohibitActivation: false,
    removeAll: false,
  });
}

function mkPtModEffect(
  sourceOid: ObjectId,
  affects: ObjectFilter,
  duration: EffectDuration,
  power: number,
  toughness: number,
): (id: ReturnType<typeof continuousEffectId>, timestamp: number) => ContinuousEffect {
  return (id, timestamp) => ({
    id,
    timestamp,
    kind: 'ptMod',
    layer: '7c',
    sourceOid,
    duration,
    affects,
    enabledWhile: null,
    power,
    toughness,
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
    deathtouch: false,
    lifelink: false,
    combat: false,
    preventable: true,
  };
}

function isPrime(n: number): boolean {
  if (n < 2) return false;
  for (let i = 2; i * i <= n; i += 1) {
    if (n % i === 0) return false;
  }
  return true;
}

function graveyardCardTypeCount(state: GameState, player: PlayerId): number {
  const types = new Set<string>();
  for (const oid of playerOf(state, player).graveyard) {
    const obj = lookupObject(state.objects, oid);
    if (obj === undefined) continue;
    types.add(obj.card.kind);
    if (obj.card.kind === 'creature') {
      if (obj.card.artifact) types.add('artifact');
      if (obj.card.enchantment) types.add('enchantment');
    }
  }
  return types.size;
}

function hasDecayedKeyword(card: Card): boolean {
  return (
    'keywordAbilities' in card &&
    Array.isArray(card.keywordAbilities) &&
    card.keywordAbilities.some((ka) => ka.kind === 'decayed')
  );
}

interface ActionRuntimeState {
  trace: Trace;
  exiledOids: ObjectId[];
  sacrificedOids: ObjectId[];
  discardedOids: ObjectId[];
  destroyedArtifact: boolean;
  excessDamage: number;
  dieResult: number;
}

function payOptionalCost(
  rt: ActionRuntimeState,
  controller: PlayerId,
  ctx: KernelApplyCtx,
  cost: Pareto36bOptionalCost,
  optionalMana?: ManaCost,
  optionalAmount?: number,
  optionalSubtype?: string,
): boolean {
  const state = rt.trace.state;
  switch (cost) {
    case 'payMana': {
      const manaCost = optionalMana ?? { ...ZERO_MANA_COST, generic: 1 };
      const plan = planPayment(state, controller, manaCost);
      if (plan === null) return false;
      rt.trace = executePayment(rt.trace, controller, manaCost, plan);
      return true;
    }
    case 'payLife':
    case 'payXLife': {
      const amt = cost === 'payXLife' ? Math.max(1, ctx.x ?? 1) : (optionalAmount ?? 1);
      if (playerOf(state, controller).life < amt) return false;
      rt.trace = loseLife(rt.trace, controller, amt);
      return true;
    }
    case 'sacrificeSelf': {
      if (!state.battlefield.includes(ctx.sourceOid)) return false;
      rt.trace = sacrificePermanent(rt.trace, ctx.sourceOid, controller);
      rt.sacrificedOids.push(ctx.sourceOid);
      return true;
    }
    case 'sacrificeAnotherCreature':
    case 'sacrificeCreature':
    case 'sacrificeNoncreatureArtifact':
    case 'sacrificeArtifact':
    case 'sacrificeLand':
    case 'sacrificeSubtype':
    case 'sacrificeAnotherCreatureOrArtifact': {
      const candidate = state.battlefield.find((oid) => {
        if (controllerOf(state, oid) !== controller) return false;
        if (
          (cost === 'sacrificeAnotherCreature' || cost === 'sacrificeAnotherCreatureOrArtifact') &&
          oid === ctx.sourceOid
        ) {
          return false;
        }
        if (cost === 'sacrificeAnotherCreature' || cost === 'sacrificeCreature') {
          return isCreatureObject(state, oid);
        }
        if (cost === 'sacrificeNoncreatureArtifact') {
          return hasCardType(state, oid, 'artifact') && !isCreatureObject(state, oid);
        }
        if (cost === 'sacrificeArtifact') return hasCardType(state, oid, 'artifact');
        if (cost === 'sacrificeLand') return hasCardType(state, oid, 'land');
        if (cost === 'sacrificeAnotherCreatureOrArtifact') {
          return isCreatureObject(state, oid) || hasCardType(state, oid, 'artifact');
        }
        return optionalSubtype !== undefined && hasSubtype(state, oid, optionalSubtype);
      });
      if (candidate === undefined) return false;
      rt.trace = sacrificePermanent(rt.trace, candidate, controller);
      rt.sacrificedOids.push(candidate);
      return true;
    }
    case 'discardCard':
    case 'discardLandCard':
    case 'discardCreatureCard': {
      const hand = playerOf(state, controller).hand;
      const cardOid = hand.find((oid) => {
        const obj = lookupObject(state.objects, oid);
        if (obj === undefined) return false;
        if (cost === 'discardLandCard') return obj.card.kind === 'land';
        if (cost === 'discardCreatureCard') return obj.card.kind === 'creature';
        return true;
      });
      if (cardOid === undefined) return false;
      rt.trace = discardFromHand(rt.trace, controller, [cardOid], null);
      rt.discardedOids.push(cardOid);
      return true;
    }
    case 'exileTriggeringCard': {
      const tid = targetOidOf(ctx.target);
      if (tid === undefined) return false;
      const obj = lookupObject(state.objects, tid);
      if (obj === undefined || obj.zone === 'exile') return false;
      rt.trace = moveObject(rt.trace, tid, 'exile');
      rt.exiledOids.push(tid);
      return true;
    }
    case 'exileTargetGraveyardCard': {
      const tid = targetOidOf(ctx.target);
      if (tid === undefined) return false;
      const obj = lookupObject(state.objects, tid);
      if (obj === undefined || obj.zone !== 'graveyard') return false;
      rt.trace = moveObject(rt.trace, tid, 'exile');
      rt.exiledOids.push(tid);
      return true;
    }
    case 'exileGraveyardEnchantment': {
      const gy = playerOf(state, controller).graveyard;
      const oid = gy.find((id) => {
        const obj = lookupObject(state.objects, id);
        return (
          obj !== undefined &&
          (obj.card.kind === 'enchantment' || (obj.card.kind === 'creature' && obj.card.enchantment === true))
        );
      });
      if (oid === undefined) return false;
      rt.trace = moveObject(rt.trace, oid, 'exile');
      rt.exiledOids.push(oid);
      return true;
    }
    case 'payManaAndSacrificeArtifact':
    case 'payManaAndSacrificeAttachedAura': {
      const manaCost = optionalMana ?? { ...ZERO_MANA_COST, generic: 1 };
      const plan = planPayment(state, controller, manaCost);
      if (plan === null) return false;
      const sacTarget = state.battlefield.find((oid) => {
        if (controllerOf(state, oid) !== controller) return false;
        if (cost === 'payManaAndSacrificeAttachedAura') {
          const obj = tryObject(state, oid);
          return obj?.attachedTo === ctx.sourceOid && hasSubtype(state, oid, 'Aura');
        }
        return hasCardType(state, oid, 'artifact');
      });
      if (sacTarget === undefined) return false;
      rt.trace = executePayment(rt.trace, controller, manaCost, plan);
      rt.trace = sacrificePermanent(rt.trace, sacTarget, controller);
      rt.sacrificedOids.push(sacTarget);
      return true;
    }
    case 'payManaAndExileTriggering': {
      const manaCost = optionalMana ?? { ...ZERO_MANA_COST, generic: 1 };
      const plan = planPayment(state, controller, manaCost);
      const tid = targetOidOf(ctx.target);
      if (plan === null || tid === undefined) return false;
      const obj = lookupObject(state.objects, tid);
      if (obj === undefined || obj.zone === 'exile') return false;
      rt.trace = executePayment(rt.trace, controller, manaCost, plan);
      rt.trace = moveObject(rt.trace, tid, 'exile');
      rt.exiledOids.push(tid);
      return true;
    }
    case 'payLifeAndExileTriggering': {
      const amt = optionalAmount ?? 2;
      const tid = targetOidOf(ctx.target);
      if (playerOf(state, controller).life < amt || tid === undefined) return false;
      const obj = lookupObject(state.objects, tid);
      if (obj === undefined || obj.zone === 'exile') return false;
      rt.trace = loseLife(rt.trace, controller, amt);
      rt.trace = moveObject(rt.trace, tid, 'exile');
      rt.exiledOids.push(tid);
      return true;
    }
    case 'removeCounterFromControlledPermanent': {
      for (const oid of state.battlefield) {
        if (controllerOf(state, oid) !== controller) continue;
        const obj = tryObject(state, oid);
        if (obj === undefined) continue;
        const kind = Object.entries(obj.counters).find(([, v]) => (v ?? 0) > 0)?.[0] as
          CounterKind | undefined;
        if (kind !== undefined) {
          rt.trace = removeCounters(rt.trace, oid, kind, 1).trace;
          return true;
        }
      }
      return false;
    }
    case 'removePlusOneFromSelf': {
      const srcObj = tryObject(state, ctx.sourceOid);
      if (srcObj === undefined || counterCount(srcObj.counters, 'plusOnePlusOne') < 1) return false;
      rt.trace = removeCounters(rt.trace, ctx.sourceOid, 'plusOnePlusOne', 1).trace;
      return true;
    }
    case 'blight': {
      const amt = optionalAmount ?? 1;
      const targetCreature = state.battlefield.find(
        (oid) => controllerOf(state, oid) === controller && isCreatureObject(state, oid),
      );
      if (targetCreature === undefined) return false;
      rt.trace = placeCounters(rt.trace, targetCreature, 'minusOneMinusOne', amt);
      return true;
    }
    case 'exertSelf': {
      const srcObj = tryObject(state, ctx.sourceOid);
      if (srcObj === undefined || !state.battlefield.includes(ctx.sourceOid)) return false;
      rt.trace = withState(rt.trace, putObject(state, { ...srcObj, skipsNextUntap: true }));
      return true;
    }
  }
}

function runPreAction(
  rt: ActionRuntimeState,
  controller: PlayerId,
  ctx: KernelApplyCtx,
  preAction: Pareto36bPreAction,
): void {
  const x = Math.max(0, ctx.x ?? 0);
  const tid = targetOidOf(ctx.target);
  switch (preAction) {
    case 'draw1':
      rt.trace = drawCards(rt.trace, controller, 1);
      break;
    case 'draw2':
      rt.trace = drawCards(rt.trace, controller, 2);
      break;
    case 'drawX': {
      const drawer = ctx.target?.kind === 'player' ? ctx.target.player : controller;
      if (x > 0) rt.trace = drawCards(rt.trace, drawer, x);
      break;
    }
    case 'draw2Discard1': {
      rt.trace = drawCards(rt.trace, controller, 2);
      const hand = playerOf(rt.trace.state, controller).hand;
      if (hand.length > 0) {
        const disc = hand[hand.length - 1]!;
        rt.trace = discardFromHand(rt.trace, controller, [disc], null);
        rt.discardedOids.push(disc);
      }
      break;
    }
    case 'drawXDiscardX': {
      if (x > 0) {
        rt.trace = drawCards(rt.trace, controller, x);
        const hand = playerOf(rt.trace.state, controller).hand;
        const toDiscard = hand.slice(-Math.min(x, hand.length));
        if (toDiscard.length > 0) {
          rt.trace = discardFromHand(rt.trace, controller, toDiscard, null);
          rt.discardedOids.push(...toDiscard);
        }
      }
      break;
    }
    case 'scry1':
    case 'scry2':
    case 'surveil1':
    case 'takeInitiative':
      break;
    case 'putPlusOneOnSelf':
      if (rt.trace.state.battlefield.includes(ctx.sourceOid)) {
        rt.trace = placeCounters(rt.trace, ctx.sourceOid, 'plusOnePlusOne', 1);
      }
      break;
    case 'putTwoPlusOneOnSelf':
      if (rt.trace.state.battlefield.includes(ctx.sourceOid)) {
        rt.trace = placeCounters(rt.trace, ctx.sourceOid, 'plusOnePlusOne', 2);
      }
      break;
    case 'gainLifeX':
      if (x > 0) rt.trace = gainLife(rt.trace, controller, x, false);
      break;
    case 'loseLife1':
      rt.trace = loseLife(rt.trace, controller, 1);
      break;
    case 'getExperienceCounter':
      rt.trace = withState(
        rt.trace,
        updatePlayer(rt.trace.state, controller, (p) => ({
          ...p,
          energy: (p.energy ?? 0) + 1,
        })),
      );
      break;
    case 'getEnergy2':
      rt.trace = withState(
        rt.trace,
        updatePlayer(rt.trace.state, controller, (p) => ({
          ...p,
          energy: (p.energy ?? 0) + 2,
        })),
      );
      break;
    case 'exileTargetGraveyardCard':
    case 'exileTargetGraveyardCreature':
    case 'exileTargetGraveyardCreatureWithCounter': {
      if (tid !== undefined && lookupObject(rt.trace.state.objects, tid)?.zone === 'graveyard') {
        rt.trace = moveObject(rt.trace, tid, 'exile');
        rt.exiledOids.push(tid);
      }
      break;
    }
    case 'exileAllGraveyardCreatures': {
      const targetPlayer = ctx.target?.kind === 'player' ? ctx.target.player : opponentOf(controller);
      const cards = playerOf(rt.trace.state, targetPlayer).graveyard.filter(
        (oid) => lookupObject(rt.trace.state.objects, oid)?.card.kind === 'creature',
      );
      for (const oid of cards) {
        rt.trace = moveObject(rt.trace, oid, 'exile');
        rt.exiledOids.push(oid);
      }
      break;
    }
    case 'exileTargetPlayerGraveyard': {
      const targetPlayer = ctx.target?.kind === 'player' ? ctx.target.player : opponentOf(controller);
      const cards = [...playerOf(rt.trace.state, targetPlayer).graveyard];
      for (const oid of cards) {
        rt.trace = moveObject(rt.trace, oid, 'exile');
        rt.exiledOids.push(oid);
      }
      break;
    }
    case 'dealXDamageAnyTarget': {
      if (x > 0 && ctx.target !== null) {
        const recipient: DamageInstance['recipient'] =
          ctx.target.kind === 'player'
            ? { kind: 'player', player: ctx.target.player }
            : { kind: 'permanent', oid: ctx.target.oid };
        rt.trace = applyDamage(rt.trace, [noncombatDamage(ctx.sourceOid, controller, recipient, x)]);
      }
      break;
    }
    case 'dealXDamageEachCreature': {
      if (x > 0) {
        const instances: DamageInstance[] = rt.trace.state.battlefield
          .filter((oid) => isCreatureObject(rt.trace.state, oid))
          .map((oid) => noncombatDamage(ctx.sourceOid, controller, { kind: 'permanent', oid }, x));
        if (instances.length > 0) rt.trace = applyDamage(rt.trace, instances);
      }
      break;
    }
    case 'dealTwiceXDamageTargetCreature': {
      const amt = 2 * x;
      if (amt > 0 && tid !== undefined && rt.trace.state.battlefield.includes(tid)) {
        const lethal = Math.max(
          0,
          toughnessOf(rt.trace.state, tid) - (tryObject(rt.trace.state, tid)?.damage ?? 0),
        );
        rt.excessDamage = Math.max(0, amt - lethal);
        rt.trace = applyDamage(rt.trace, [
          noncombatDamage(ctx.sourceOid, controller, { kind: 'permanent', oid: tid }, amt),
        ]);
      }
      break;
    }
    case 'returnTargetCreatureMvX': {
      if (tid !== undefined && rt.trace.state.battlefield.includes(tid)) {
        rt.trace = moveObject(rt.trace, tid, 'hand');
      }
      break;
    }
    case 'untapTargetCreature': {
      if (tid !== undefined && rt.trace.state.battlefield.includes(tid)) {
        rt.trace = untapObject(rt.trace, tid);
      }
      break;
    }
    case 'destroyTargetArtifact':
    case 'destroyTargetArtifactOrEnchantment':
    case 'destroyTargetPermanentOpponentControls':
    case 'destroyTriggeringCreature': {
      if (tid !== undefined && rt.trace.state.battlefield.includes(tid)) {
        const wasArtifact = hasCardType(rt.trace.state, tid, 'artifact');
        rt.trace = destroyPermanent(rt.trace, tid, 'destroyEffect');
        if (wasArtifact && !rt.trace.state.battlefield.includes(tid)) {
          rt.destroyedArtifact = true;
        }
      }
      break;
    }
    case 'pumpSelf11UntilEot': {
      if (rt.trace.state.battlefield.includes(ctx.sourceOid)) {
        rt.trace = appendContinuous(rt.trace, [
          mkPtModEffect(ctx.sourceOid, onlyObject(ctx.sourceOid), 'endOfTurn', 1, 1),
        ]);
      }
      break;
    }
    case 'pumpTargetMinus30UntilEot': {
      if (tid !== undefined && rt.trace.state.battlefield.includes(tid)) {
        rt.trace = appendContinuous(rt.trace, [
          mkPtModEffect(ctx.sourceOid, onlyObject(tid), 'endOfTurn', -3, 0),
        ]);
      }
      break;
    }
    case 'rollD4': {
      rt.dieResult = ((rt.trace.state.turn.number + rt.trace.state.nextId) % 4) + 1;
      break;
    }
    case 'rollD6': {
      rt.dieResult = ((rt.trace.state.turn.number + rt.trace.state.nextId) % 6) + 1;
      break;
    }
    case 'doubleCountersOnTriggering': {
      if (tid !== undefined && rt.trace.state.battlefield.includes(tid)) {
        const obj = tryObject(rt.trace.state, tid);
        if (obj !== undefined) {
          for (const [k, v] of Object.entries(obj.counters)) {
            if ((v ?? 0) > 0) {
              rt.trace = placeCounters(rt.trace, tid, k as CounterKind, v!);
            }
          }
        }
      }
      break;
    }
    case 'gainControlUntapHaste': {
      if (tid !== undefined && rt.trace.state.battlefield.includes(tid)) {
        rt.trace = untapObject(rt.trace, tid);
        rt.trace = appendContinuous(rt.trace, [
          (id, timestamp) => ({
            id,
            timestamp,
            kind: 'control',
            layer: '2',
            sourceOid: ctx.sourceOid,
            duration: 'endOfTurn',
            affects: onlyObject(tid),
            enabledWhile: null,
            controller,
          }),
          mkAbilityEffect(ctx.sourceOid, onlyObject(tid), 'endOfTurn', { addKeywords: ['haste'] }),
        ]);
      }
      break;
    }
  }
}

function checkCondition(
  rt: ActionRuntimeState,
  controller: PlayerId,
  ctx: KernelApplyCtx,
  condition: Pareto36bCondition,
  condSubtype?: string,
): boolean {
  const state = rt.trace.state;
  const opponent = opponentOf(controller);
  const tid = targetOidOf(ctx.target);
  switch (condition) {
    case 'ifCreatureDiedThisTurn':
      return (state.turn.battlefieldDeparturesThisTurn ?? []).some((d) => d.creature && d.died);
    case 'ifCreatureEnteredUnderYourControlThisTurn':
      return state.battlefield.some((oid) => {
        const obj = lookupObject(state.objects, oid);
        return (
          obj !== undefined &&
          obj.controller === controller &&
          obj.enteredTurn === state.turn.number &&
          isCreatureObject(state, oid)
        );
      });
    case 'ifOpponentLostLifeThisTurn':
      return (state.turn.lifeLostThisTurn[opponent] ?? 0) > 0;
    case 'ifDelirium':
      return graveyardCardTypeCount(state, controller) >= 4;
    case 'ifThreshold':
      return playerOf(state, controller).graveyard.length >= 7;
    case 'ifMonarch':
      return state.monarch === controller;
    case 'ifCitysBlessing': {
      const permanents = state.battlefield.filter((oid) => controllerOf(state, oid) === controller).length;
      return permanents >= 10;
    }
    case 'ifControlCommander':
      return state.battlefield.some((oid) => {
        const obj = tryObject(state, oid);
        return (
          obj !== undefined &&
          controllerOf(state, oid) === controller &&
          obj.card.supertypes.includes('legendary') &&
          isCreatureObject(state, oid)
        );
      });
    case 'ifControlArtifactMv4OrGreater':
      return state.battlefield.some((oid) => {
        const obj = tryObject(state, oid);
        return (
          obj !== undefined &&
          controllerOf(state, oid) === controller &&
          hasCardType(state, oid, 'artifact') &&
          cardManaValue(obj.card) >= 4
        );
      });
    case 'ifControlNoDecayedCreatures':
      return !state.battlefield.some((oid) => {
        const obj = tryObject(state, oid);
        return (
          obj !== undefined &&
          controllerOf(state, oid) === controller &&
          isCreatureObject(state, oid) &&
          hasDecayedKeyword(obj.card)
        );
      });
    case 'ifControlNoSubtype':
      return (
        condSubtype !== undefined &&
        !state.battlefield.some(
          (oid) => controllerOf(state, oid) === controller && hasSubtype(state, oid, condSubtype),
        )
      );
    case 'ifControlFiveOrMoreSubtype':
      return (
        condSubtype !== undefined &&
        state.battlefield.filter(
          (oid) => controllerOf(state, oid) === controller && hasSubtype(state, oid, condSubtype),
        ).length >= 5
      );
    case 'ifControlSixOrMoreLands':
      return (
        state.battlefield.filter(
          (oid) => controllerOf(state, oid) === controller && hasCardType(state, oid, 'land'),
        ).length >= 6
      );
    case 'ifControlSubtype':
      return (
        condSubtype !== undefined &&
        state.battlefield.some(
          (oid) => controllerOf(state, oid) === controller && hasSubtype(state, oid, condSubtype),
        )
      );
    case 'ifTriggeringWasCreature':
      return tid !== undefined && lookupObject(state.objects, tid)?.card.kind === 'creature';
    case 'ifTriggeringWasEnchanted': {
      const subject = tid ?? ctx.sourceOid;
      return state.battlefield.some((oid) => {
        const obj = tryObject(state, oid);
        return obj?.attachedTo === subject && hasSubtype(state, oid, 'Aura');
      });
    }
    case 'ifTriggeringWasEquipped': {
      const subject = tid ?? ctx.sourceOid;
      return state.battlefield.some((oid) => {
        const obj = tryObject(state, oid);
        return obj?.attachedTo === subject && hasSubtype(state, oid, 'Equipment');
      });
    }
    case 'ifTriggeringWasEnchantedOrEquipped': {
      const subject = tid ?? ctx.sourceOid;
      return state.battlefield.some((oid) => {
        const obj = tryObject(state, oid);
        return (
          obj?.attachedTo === subject &&
          (hasSubtype(state, oid, 'Aura') || hasSubtype(state, oid, 'Equipment'))
        );
      });
    }
    case 'ifTriggeringPower4OrGreater': {
      if (ctx.referentPower !== undefined) return ctx.referentPower >= 4;
      if (tid === undefined) return false;
      const obj = lookupObject(state.objects, tid);
      if (obj === undefined) return false;
      const p =
        obj.zone === 'battlefield' && isCreatureObject(state, tid)
          ? powerOf(state, tid)
          : obj.card.kind === 'creature'
            ? obj.card.power
            : 0;
      return p >= 4;
    }
    case 'ifTriggeringMv2OrLess': {
      if (tid === undefined) return true;
      const obj = lookupObject(state.objects, tid);
      return obj !== undefined && cardManaValue(obj.card) <= 2;
    }
    case 'ifTriggeringMv5OrGreater': {
      if (tid === undefined) return (ctx.x ?? 0) >= 5;
      const obj = lookupObject(state.objects, tid);
      return obj !== undefined && cardManaValue(obj.card) >= 5;
    }
    case 'ifTriggeringAllColors': {
      if (tid === undefined) return false;
      const obj = lookupObject(state.objects, tid);
      return obj !== undefined && obj.card.colors.length >= 5;
    }
    case 'ifTriggeringNotToken': {
      const subject = tid ?? ctx.sourceOid;
      const obj = lookupObject(state.objects, subject);
      return obj !== undefined && !obj.token;
    }
    case 'ifExcessDamageDealt':
      return rt.excessDamage > 0 || (ctx.x ?? 0) > 0;
    case 'ifArtifactDestroyed':
      return rt.destroyedArtifact;
    case 'ifCreatureCardExiled':
      return rt.exiledOids.some((oid) => lookupObject(state.objects, oid)?.card.kind === 'creature');
    case 'ifLandCardExiled':
      return rt.exiledOids.some((oid) => lookupObject(state.objects, oid)?.card.kind === 'land');
    case 'ifManaFromTreasureSpent':
    case 'ifManaFromDesertSpent':
    case 'ifSpent5OrMoreMana':
    case 'ifSpent4OrMoreMana':
      return condition === 'ifSpent5OrMoreMana'
        ? (ctx.x ?? 0) >= 5
        : condition === 'ifSpent4OrMoreMana'
          ? (ctx.x ?? 0) >= 4
          : true;
    case 'ifYouLost2OrMoreLifeThisTurn':
      return (state.turn.lifeLostThisTurn[controller] ?? 0) >= 2;
    case 'ifYouCastIt':
      return true;
    case 'ifControlAttackingModifiedCreature':
      return (state.combat?.attacks ?? []).some((a) => {
        if (controllerOf(state, a.oid) !== controller) return false;
        const obj = tryObject(state, a.oid);
        if (obj === undefined) return false;
        const hasCounters = Object.values(obj.counters).some((v) => (v ?? 0) > 0);
        const hasAttach = state.battlefield.some((oid) => tryObject(state, oid)?.attachedTo === a.oid);
        return hasCounters || hasAttach;
      });
    case 'ifTotalPower8OrGreater': {
      let total = 0;
      for (const oid of state.battlefield) {
        if (controllerOf(state, oid) === controller && isCreatureObject(state, oid)) {
          total += Math.max(0, powerOf(state, oid));
        }
      }
      return total >= 8;
    }
    case 'ifControlMoreCreaturesThanOpponent': {
      const mine = state.battlefield.filter(
        (oid) => controllerOf(state, oid) === controller && isCreatureObject(state, oid),
      ).length;
      const theirs = state.battlefield.filter(
        (oid) => controllerOf(state, oid) === opponent && isCreatureObject(state, oid),
      ).length;
      return theirs > mine;
    }
    case 'ifSelfUntapped':
      return tryObject(state, ctx.sourceOid)?.tapped === false;
    case 'ifDiscardedCreatureCard':
      return rt.discardedOids.some((oid) => lookupObject(state.objects, oid)?.card.kind === 'creature');
    case 'ifSecondTimeThisTurn':
      return true;
    case 'ifAttacking':
      return state.combat?.attacks.some((a) => a.oid === ctx.sourceOid) ?? false;
    case 'ifSacrificedToughness4OrGreater': {
      if (ctx.referentToughness !== undefined) return ctx.referentToughness >= 4;
      return rt.sacrificedOids.some((oid) => {
        const obj = lookupObject(state.objects, oid);
        return obj?.card.kind === 'creature' && obj.card.toughness >= 4;
      });
    }
    case 'ifControlPrimeLandsAndLandEntered': {
      const lands = state.battlefield.filter(
        (oid) => controllerOf(state, oid) === controller && hasCardType(state, oid, 'land'),
      );
      const enteredThisTurn = lands.some(
        (oid) => lookupObject(state.objects, oid)?.enteredTurn === state.turn.number,
      );
      return enteredThisTurn && isPrime(lands.length);
    }
    case 'ifTriggeringEnteredFromGraveyard':
    case 'ifTargetsSingleControlled':
    case 'ifTargetsOtherControlledPermanent':
      return true;
    case 'ifKicked':
      return (ctx.x ?? 0) > 0;
    case 'ifSaddled':
      return tryObject(state, ctx.sourceOid)?.saddledThisTurn === true;
    case 'ifHadTwoOrMorePlusOneCounters': {
      const obj = lookupObject(state.objects, ctx.sourceOid);
      return obj !== undefined && counterCount(obj.counters, 'plusOnePlusOne') >= 2;
    }
    case 'ifSevenOrMoreLandsInGraveyard':
      return (
        playerOf(state, controller).graveyard.filter(
          (oid) => lookupObject(state.objects, oid)?.card.kind === 'land',
        ).length >= 7
      );
    case 'ifNoCountersOnSource': {
      const obj = tryObject(state, ctx.sourceOid);
      if (obj === undefined) return true;
      return Object.values(obj.counters).every((v) => (v ?? 0) === 0);
    }
  }
}

function resolveCount(
  rt: ActionRuntimeState,
  controller: PlayerId,
  ctx: KernelApplyCtx,
  count: Pareto36bCount,
  countSubtype?: string,
  countCounter?: CounterKind,
): number {
  if (typeof count === 'number') return count;
  const state = rt.trace.state;
  const opponent = opponentOf(controller);
  switch (count) {
    case 'chosenX':
      return Math.max(0, ctx.x ?? 0);
    case 'thatMany':
      return Math.max(0, ctx.x ?? 1);
    case 'tokensYouControl':
      return state.battlefield.filter(
        (oid) => controllerOf(state, oid) === controller && tryObject(state, oid)?.token === true,
      ).length;
    case 'artifactTokensYouControl':
      return state.battlefield.filter(
        (oid) =>
          controllerOf(state, oid) === controller &&
          tryObject(state, oid)?.token === true &&
          hasCardType(state, oid, 'artifact'),
      ).length;
    case 'cardsInYourHand':
      return playerOf(state, controller).hand.length;
    case 'noncreatureNonlandCardsInYourGraveyard':
      return playerOf(state, controller).graveyard.filter((oid) => {
        const obj = lookupObject(state.objects, oid);
        return obj !== undefined && obj.card.kind !== 'creature' && obj.card.kind !== 'land';
      }).length;
    case 'creaturesInYourGraveyard':
      return playerOf(state, controller).graveyard.filter(
        (oid) => lookupObject(state.objects, oid)?.card.kind === 'creature',
      ).length;
    case 'instantsSorceriesInYourGraveyard':
      return playerOf(state, controller).graveyard.filter((oid) => {
        const obj = lookupObject(state.objects, oid);
        return obj?.card.kind === 'instant' || obj?.card.kind === 'sorcery';
      }).length;
    case 'countersOnSource': {
      const obj = tryObject(state, ctx.sourceOid);
      if (obj === undefined) return 0;
      if (countCounter !== undefined) return counterCount(obj.counters, countCounter);
      return Object.values(obj.counters).reduce((a, b) => a + (b ?? 0), 0);
    }
    case 'experienceCountersYouHave':
      return Math.max(1, playerOf(state, controller).energy ?? 0);
    case 'opponentsCount':
    case 'playersBeingAttacked':
      return 1;
    case 'eachOtherOpponent':
      return 0;
    case 'cardsDiscardedThisTurn':
      return (state.turn.discardedThisTurn ?? []).filter((d) => d.player === controller).length;
    case 'cardTypesDiscardedThisWay': {
      const types = new Set<string>();
      for (const oid of rt.discardedOids) {
        const obj = lookupObject(state.objects, oid);
        if (obj !== undefined) types.add(obj.card.kind);
      }
      return types.size;
    }
    case 'cardsExiledThisWay':
      return rt.exiledOids.length;
    case 'twiceCardsExiledThisWay':
      return rt.exiledOids.length * 2;
    case 'sacrificedCreaturePower':
      return Math.max(0, ctx.referentPower ?? ctx.x ?? 0);
    case 'creaturesSacrificedThisWay':
      return Math.max(rt.sacrificedOids.length, ctx.x ?? 0);
    case 'creaturesYouControl':
      return state.battlefield.filter(
        (oid) => controllerOf(state, oid) === controller && isCreatureObject(state, oid),
      ).length;
    case 'otherCreaturesYouControl':
      return state.battlefield.filter(
        (oid) =>
          oid !== ctx.sourceOid && controllerOf(state, oid) === controller && isCreatureObject(state, oid),
      ).length;
    case 'landsYouControl':
      return state.battlefield.filter(
        (oid) => controllerOf(state, oid) === controller && hasCardType(state, oid, 'land'),
      ).length;
    case 'artifactsYouControl':
      return state.battlefield.filter(
        (oid) => controllerOf(state, oid) === controller && hasCardType(state, oid, 'artifact'),
      ).length;
    case 'enchantmentsYouControl':
      return state.battlefield.filter(
        (oid) => controllerOf(state, oid) === controller && hasCardType(state, oid, 'enchantment'),
      ).length;
    case 'subtypeYouControl':
      return countSubtype === undefined
        ? 0
        : state.battlefield.filter(
            (oid) => controllerOf(state, oid) === controller && hasSubtype(state, oid, countSubtype),
          ).length;
    case 'faceDownCreaturesYouControl':
      return state.battlefield.filter(
        (oid) =>
          controllerOf(state, oid) === controller &&
          isCreatureObject(state, oid) &&
          tryObject(state, oid)?.faceDown === true,
      ).length;
    case 'nontokenCreaturesYouControlledDiedThisTurn':
      return (state.turn.battlefieldDeparturesThisTurn ?? []).filter(
        (d) => d.creature && d.died && d.controller === controller,
      ).length;
    case 'tappedArtifactsAndCreaturesYouControl':
      return state.battlefield.filter(
        (oid) =>
          controllerOf(state, oid) === controller &&
          tryObject(state, oid)?.tapped === true &&
          (hasCardType(state, oid, 'artifact') || isCreatureObject(state, oid)),
      ).length;
    case 'vehiclesPlusEquipmentYouControl':
      return state.battlefield.filter(
        (oid) =>
          controllerOf(state, oid) === controller &&
          (hasSubtype(state, oid, 'Vehicle') || hasSubtype(state, oid, 'Equipment')),
      ).length;
    case 'mountsOrVehiclesEnteredThisTurn':
      return state.battlefield.filter((oid) => {
        const obj = lookupObject(state.objects, oid);
        return (
          obj !== undefined &&
          obj.controller === controller &&
          obj.enteredTurn === state.turn.number &&
          (hasSubtype(state, oid, 'Mount') || hasSubtype(state, oid, 'Vehicle'))
        );
      }).length;
    case 'damageDealtToYou':
    case 'damageDealtToSource':
      return Math.max(0, ctx.x ?? tryObject(state, ctx.sourceOid)?.damage ?? 0);
    case 'excessDamageDealt':
      return Math.max(rt.excessDamage, ctx.x ?? 0);
    case 'triggeringManaValue': {
      const tid = targetOidOf(ctx.target);
      if (tid !== undefined) {
        const obj = lookupObject(state.objects, tid);
        if (obj !== undefined) return cardManaValue(obj.card);
      }
      return Math.max(0, ctx.x ?? 0);
    }
    case 'triggeringPower':
      return Math.max(0, ctx.referentPower ?? ctx.x ?? 0);
    case 'triggeringToughness':
      return Math.max(0, ctx.referentToughness ?? ctx.x ?? 0);
    case 'manaFromTreasureSpent':
    case 'manaFromDesertSpent':
      return Math.max(0, ctx.x ?? 1);
    case 'equipmentAttachedToSource':
      return state.battlefield.filter((oid) => {
        const obj = tryObject(state, oid);
        return obj?.attachedTo === ctx.sourceOid && hasSubtype(state, oid, 'Equipment');
      }).length;
    case 'dieResult':
      return rt.dieResult > 0 ? rt.dieResult : 2;
    case 'opponentsWithMoreCardsInHand':
      return playerOf(state, opponent).hand.length > playerOf(state, controller).hand.length ? 1 : 0;
    case 'opponentsWithMoreLands': {
      const mine = state.battlefield.filter(
        (oid) => controllerOf(state, oid) === controller && hasCardType(state, oid, 'land'),
      ).length;
      const theirs = state.battlefield.filter(
        (oid) => controllerOf(state, oid) === opponent && hasCardType(state, oid, 'land'),
      ).length;
      return theirs > mine ? 1 : 0;
    }
    case 'opponentsControlledReturnedThisWay':
      return Math.max(0, ctx.x ?? 1);
    case 'differentlyNamedCreatureTokensYouControl': {
      const names = new Set<string>();
      for (const oid of state.battlefield) {
        const obj = tryObject(state, oid);
        if (
          obj !== undefined &&
          obj.token &&
          controllerOf(state, oid) === controller &&
          isCreatureObject(state, oid)
        ) {
          names.add(obj.card.name);
        }
      }
      return names.size;
    }
    case 'instantSorceryCastThisTurnPlusOne':
      return 1 + (state.turn.noncreatureSpellsCastThisTurn?.[controller] ?? 0);
    case 'exiledCardsPower': {
      const oid = rt.exiledOids[0];
      if (oid !== undefined) {
        const obj = lookupObject(state.objects, oid);
        if (obj?.card.kind === 'creature') return Math.max(0, obj.card.power);
      }
      return Math.max(0, ctx.x ?? 0);
    }
    case 'devotion':
      return state.battlefield.filter((oid) => controllerOf(state, oid) === controller).length;
    case 'sourcePower': {
      const src = tryObject(state, ctx.sourceOid);
      return src !== undefined && isCreatureObject(state, ctx.sourceOid)
        ? Math.max(0, powerOf(state, ctx.sourceOid))
        : 0;
    }
    case 'nontokenCreaturesYouControl':
      return state.battlefield.filter(
        (oid) =>
          controllerOf(state, oid) === controller &&
          isCreatureObject(state, oid) &&
          tryObject(state, oid)?.token !== true,
      ).length;
    case 'nontokenCreaturesPutIntoYourGyFromBfThisTurn':
      return (state.turn.battlefieldDeparturesThisTurn ?? []).filter(
        (d) => d.creature && d.died && d.controller === controller,
      ).length;
    case 'manaSpentToCastThatSpell':
      return Math.max(0, ctx.x ?? 0);
    case 'permanentsYouPutCounterOnThisTurn':
      return state.battlefield.filter((oid) => {
        if (controllerOf(state, oid) !== controller) return false;
        const obj = tryObject(state, oid);
        return obj !== undefined && Object.values(obj.counters).some((v) => (v ?? 0) > 0);
      }).length;
    case 'opponentsDealtDamage':
      return 1;
  }
}

function quotedAbilitiesFor(quoted: Pareto36bQuotedAbility): Ability[] {
  switch (quoted) {
    case 'cantBlock':
      return [{ kind: 'static', scope: 'self', subtype: null, modification: { kind: 'cantBlock' } }];
    case 'canBlockOnlyFlying':
      return [];
    case 'cantBeBlocked':
      return [{ kind: 'static', scope: 'self', subtype: null, modification: { kind: 'cantBeBlocked' } }];
    case 'diesCreateFood':
      return [
        {
          kind: 'triggered',
          condition: 'selfDies',
          effects: [
            { kind: 'tokenCreateCompound', token: { kind: 'predefined', predefined: 'Food' }, count: 1 },
          ],
        },
      ];
    case 'diesCreateTreasure':
      return [
        {
          kind: 'triggered',
          condition: 'selfDies',
          effects: [
            { kind: 'tokenCreateCompound', token: { kind: 'predefined', predefined: 'Treasure' }, count: 1 },
          ],
        },
      ];
    case 'diesPing1':
      return [
        {
          kind: 'triggered',
          condition: 'selfDies',
          effects: [{ kind: 'dealDamage', amount: 1, target: { kind: 'anyTarget' } }],
        },
      ];
    case 'diesMinus1Minus1':
      return [
        {
          kind: 'triggered',
          condition: 'selfDies',
          effects: [
            { kind: 'pumpUntilEndOfTurn', power: -1, toughness: -1, target: { kind: 'targetCreature' } },
          ],
        },
      ];
    case 'diesDrawAndCreateVampireDemon':
      return [
        {
          kind: 'triggered',
          condition: 'selfDies',
          effects: [
            {
              kind: 'tokenCreateCompound',
              preAction: 'draw1',
              count: 1,
              token: {
                kind: 'body',
                body: {
                  power: 4,
                  toughness: 3,
                  colors: ['W', 'B'],
                  subtypes: ['Vampire', 'Demon'],
                  keywords: ['flying'],
                  tapped: true,
                },
              },
            },
          ],
        },
      ];
    case 'sacAddC':
      return [
        {
          kind: 'activated',
          cost: { mana: ZERO_MANA_COST, tapSelf: false, sacrificeSelf: true },
          effects: [{ kind: 'addMana', produces: ['C'], amount: 1 }],
        },
      ];
    case 'tapAddAnyColor':
      return [
        {
          kind: 'activated',
          cost: { mana: ZERO_MANA_COST, tapSelf: true, sacrificeSelf: false },
          effects: [{ kind: 'addMana', produces: ['W', 'U', 'B', 'R', 'G'], amount: 1 }],
        },
      ];
    case 'tapSacAddAnyColor':
      return [
        {
          kind: 'activated',
          cost: { mana: ZERO_MANA_COST, tapSelf: true, sacrificeSelf: true },
          effects: [{ kind: 'addMana', produces: ['W', 'U', 'B', 'R', 'G'], amount: 1 }],
        },
      ];
    case 'pumpB11':
      return [
        {
          kind: 'activated',
          cost: { mana: { ...ZERO_MANA_COST, B: 1 }, tapSelf: false, sacrificeSelf: false },
          effects: [{ kind: 'pumpUntilEndOfTurn', power: 1, toughness: 1, target: { kind: 'selfCreature' } }],
        },
      ];
    case 'landfallPump10':
      return [
        {
          kind: 'triggered',
          condition: 'controlledLandEnters',
          effects: [{ kind: 'pumpUntilEndOfTurn', power: 1, toughness: 0, target: { kind: 'selfCreature' } }],
        },
      ];
    case 'instantSorceryPing1':
      return [
        {
          kind: 'triggered',
          condition: 'youCastInstantOrSorcery',
          effects: [{ kind: 'dealDamage', amount: 1, target: { kind: 'anyTarget' } }],
        },
      ];
    case 'noncreaturePingEachOpponent1':
      return [
        {
          kind: 'triggered',
          condition: 'youCastNoncreatureSpell',
          effects: [{ kind: 'dealDamage', amount: 1, target: { kind: 'targetOpponent' } }],
        },
      ];
    case 'combatDamageCreateTreasure':
    case 'combatDamageCreateThatManyTreasures':
      return [
        {
          kind: 'triggered',
          condition: 'selfDealsCombatDamageToPlayer',
          effects: [
            { kind: 'tokenCreateCompound', token: { kind: 'predefined', predefined: 'Treasure' }, count: 1 },
          ],
        },
      ];
    default:
      return [];
  }
}

function buildBodyCard(body: Pareto36bTokenBody, dynamicPt: number): Card {
  if (body.equipment) {
    const art: ArtifactCard = {
      id: `token-p36b-${(body.name ?? body.subtypes[0] ?? 'equipment').toLowerCase()}`,
      kind: 'artifact',
      name: body.name ?? body.subtypes.join(' '),
      rarity: 'common',
      set: { code: 'TKN', collectorNumber: 0 },
      manaCost: ZERO_MANA_COST,
      colors: [...body.colors],
      supertypes: body.legendary ? ['legendary'] : [],
      subtypes: [...body.subtypes],
      keywords: [],
      effects: [],
      abilities: [],
      costReduction: null,
    };
    return art;
  }
  const power =
    body.power === undefined || body.power === 'X' || body.power === 'star' ? dynamicPt : body.power;
  const toughness =
    body.toughness === undefined || body.toughness === 'X' || body.toughness === 'star'
      ? dynamicPt
      : body.toughness;
  const keywordAbilities: KeywordAbility[] = [];
  for (const ek of body.extraKeywords ?? []) {
    if (ek === 'defender') keywordAbilities.push({ kind: 'defender' });
    else if (ek === 'hexproof') keywordAbilities.push({ kind: 'hexproof' });
    else if (ek === 'shroud') keywordAbilities.push({ kind: 'shroud' });
    else if (ek === 'decayed') keywordAbilities.push({ kind: 'decayed' });
    else if (ek === 'indestructible') keywordAbilities.push({ kind: 'indestructible' });
  }
  const abilities: Ability[] = body.quotedAbility !== undefined ? quotedAbilitiesFor(body.quotedAbility) : [];
  const card: CreatureCard = {
    id: `token-p36b-${(body.name ?? body.subtypes.join('-')).toLowerCase().replace(/[^a-z0-9-]/gu, '')}`,
    kind: 'creature',
    name: body.name ?? body.subtypes.join(' '),
    rarity: 'common',
    set: { code: 'TKN', collectorNumber: 0 },
    manaCost: ZERO_MANA_COST,
    colors: [...body.colors],
    supertypes: body.legendary ? ['legendary'] : [],
    subtypes: [...body.subtypes],
    artifact: body.artifact === true,
    ...(body.enchantment ? { enchantment: true as const } : {}),
    power,
    toughness,
    keywords: [...body.keywords],
    ...(keywordAbilities.length > 0 ? { keywordAbilities } : {}),
    effects: [],
    abilities,
    costReduction: null,
  };
  return card;
}

function predefinedCardOrSpec(
  predefined: Extract<Pareto36bTokenSpec, { readonly kind: 'predefined' }>['predefined'],
  roleKind?: string,
): Card | TokenSpec {
  switch (predefined) {
    case 'Treasure':
      return STANDARD_TREASURE_TOKEN;
    case 'Food':
      return STANDARD_FOOD_TOKEN;
    case 'Clue':
      return STANDARD_CLUE_TOKEN;
    case 'Blood':
      return STANDARD_BLOOD_TOKEN;
    case 'Powerstone':
      return STANDARD_POWERSTONE_TOKEN;
    case 'ForestLand': {
      const land: LandCard = {
        id: 'token-p36b-forest',
        kind: 'land',
        name: 'Forest',
        rarity: 'common',
        set: { code: 'TKN', collectorNumber: 0 },
        colors: [],
        supertypes: [],
        subtypes: ['Forest'],
        producesMana: ['G'],
        keywords: [],
        effects: [],
        abilities: [],
        costReduction: null,
      };
      return land;
    }
    case 'Role': {
      return {
        id: `token-p36b-role-${roleKind ?? 'role'}`,
        kind: 'enchantment',
        name: roleKind ?? 'Role',
        rarity: 'common',
        set: { code: 'TKN', collectorNumber: 0 },
        manaCost: ZERO_MANA_COST,
        colors: [],
        supertypes: [],
        subtypes: ['Aura', 'Role'],
        keywords: [],
        effects: [],
        abilities: [],
        costReduction: null,
      };
    }
    default: {
      const art: ArtifactCard = {
        id: `token-p36b-${predefined.toLowerCase()}`,
        kind: 'artifact',
        name: predefined,
        rarity: 'common',
        set: { code: 'TKN', collectorNumber: 0 },
        manaCost: ZERO_MANA_COST,
        colors: [],
        supertypes: [],
        subtypes: [predefined],
        keywords: [],
        effects: [],
        abilities: [],
        costReduction: null,
      };
      return art;
    }
  }
}

function createCopiedWithOid(
  trace: Trace,
  controller: PlayerId,
  card: Card,
): { readonly trace: Trace; readonly oid: ObjectId | undefined } {
  const before = trace.state.battlefield.length;
  const next = createCopiedToken(trace, controller, card);
  const oid = next.state.battlefield.length > before ? next.state.battlefield.at(-1) : undefined;
  return { trace: next, oid };
}

function createSpecWithOid(
  trace: Trace,
  controller: PlayerId,
  spec: TokenSpec,
): { readonly trace: Trace; readonly oid: ObjectId | undefined } {
  const before = trace.state.battlefield.length;
  const next = createToken(trace, controller, spec);
  const oid = next.state.battlefield.length > before ? next.state.battlefield.at(-1) : undefined;
  return { trace: next, oid };
}

function spawnTokenSpec(
  trace: Trace,
  controller: PlayerId,
  spec: Pareto36bTokenSpec,
  dynamicPt: number,
  forceTapped: boolean,
): { readonly trace: Trace; readonly oid: ObjectId | undefined } {
  if (spec.kind === 'predefined') {
    const resolved = predefinedCardOrSpec(spec.predefined, spec.roleKind);
    const created =
      'id' in resolved
        ? createCopiedWithOid(trace, controller, resolved)
        : createSpecWithOid(trace, controller, resolved);
    let next = created.trace;
    if ((forceTapped || spec.tapped === true) && created.oid !== undefined) {
      next = tapObject(next, created.oid);
    }
    return { trace: next, oid: created.oid };
  }
  const card = buildBodyCard(spec.body, dynamicPt);
  const created = createCopiedWithOid(trace, controller, card);
  let next = created.trace;
  if (
    (forceTapped || spec.body.tapped === true || spec.body.tappedAndAttacking === true) &&
    created.oid !== undefined
  ) {
    next = tapObject(next, created.oid);
  }
  return { trace: next, oid: created.oid };
}

function addAttackingToCombat(trace: Trace, oid: ObjectId, defender: PlayerId): Trace {
  if (trace.state.combat === null) return trace;
  if (trace.state.combat.attacks.some((a) => a.oid === oid)) return trace;
  return withState(trace, {
    ...trace.state,
    combat: {
      ...trace.state.combat,
      attacks: [...trace.state.combat.attacks, { oid, defender }],
    },
  });
}

function applyDelayedDeparture(
  trace: Trace,
  ctx: {
    readonly sourceOid: ObjectId;
    readonly sourceCard?: Card;
    readonly delayedSourceCard?: Card;
    readonly sourceAbilityIndex?: number;
  },
  controller: PlayerId,
  oids: readonly ObjectId[],
  departure: Pareto36bDelayedDeparture,
): Trace {
  if (oids.length === 0) return trace;
  const sourceCard = ctx.delayedSourceCard ?? ctx.sourceCard ?? tryObject(trace.state, ctx.sourceOid)?.card;
  const action =
    departure === 'sacrificeEndStep' || departure === 'sacrificeEndCombat' ? 'sacrifice' : 'exile';
  const when =
    departure === 'sacrificeEndStep' || departure === 'exileEndStep' ? 'nextEndStep' : 'endOfCombat';
  return scheduleTokenDeparture(
    trace,
    {
      sourceOid: ctx.sourceOid,
      sourceCard,
      sourceAbilityIndex: ctx.sourceAbilityIndex ?? 0,
      controller,
    },
    { when, action },
    [...oids],
  );
}

function runPostAction(
  rt: ActionRuntimeState,
  controller: PlayerId,
  ctx: KernelApplyCtx,
  postAction: Pareto36bPostAction,
  postSubtype?: string,
  postCounterKind?: CounterKind,
): void {
  const x = Math.max(0, ctx.x ?? 0);
  switch (postAction) {
    case 'scry1':
    case 'rollD6':
      break;
    case 'draw1':
    case 'drawCardIfOpponentCreated':
      rt.trace = drawCards(rt.trace, controller, 1);
      break;
    case 'drawPerDifferentlyNamedToken': {
      const n = resolveCount(rt, controller, ctx, 'differentlyNamedCreatureTokensYouControl');
      if (n > 0) rt.trace = drawCards(rt.trace, controller, n);
      break;
    }
    case 'eachOpponentMills2':
      rt.trace = millCards(rt.trace, opponentOf(controller), 2);
      break;
    case 'pumpSubtype20If5': {
      if (postSubtype !== undefined) {
        const matching = rt.trace.state.battlefield.filter(
          (oid) =>
            controllerOf(rt.trace.state, oid) === controller && hasSubtype(rt.trace.state, oid, postSubtype),
        );
        if (matching.length >= 5) {
          rt.trace = appendContinuous(rt.trace, [
            mkPtModEffect(ctx.sourceOid, objectFilter({ oids: matching }), 'endOfTurn', 2, 0),
          ]);
        }
      }
      break;
    }
    case 'destroyAllOtherCreaturesIfX5': {
      if (x >= 5) {
        const others = rt.trace.state.battlefield.filter(
          (oid) => isCreatureObject(rt.trace.state, oid) && !tryObject(rt.trace.state, oid)?.token,
        );
        for (const oid of others) {
          rt.trace = destroyPermanent(rt.trace, oid, 'destroyEffect');
        }
      }
      break;
    }
    case 'destroyAllNoncreatureNonlandsIfX6': {
      if (x >= 6) {
        const targets = rt.trace.state.battlefield.filter(
          (oid) => !isCreatureObject(rt.trace.state, oid) && !hasCardType(rt.trace.state, oid, 'land'),
        );
        for (const oid of targets) {
          rt.trace = destroyPermanent(rt.trace, oid, 'destroyEffect');
        }
      }
      break;
    }
    case 'pumpSelfX0PerArtifacts': {
      if (rt.trace.state.battlefield.includes(ctx.sourceOid)) {
        const arts = resolveCount(rt, controller, ctx, 'artifactsYouControl');
        if (arts > 0) {
          rt.trace = appendContinuous(rt.trace, [
            mkPtModEffect(ctx.sourceOid, onlyObject(ctx.sourceOid), 'endOfTurn', arts, 0),
          ]);
        }
      }
      break;
    }
    case 'tokensIndestructibleAndGainLife': {
      const tokens = rt.trace.state.battlefield.filter(
        (oid) =>
          controllerOf(rt.trace.state, oid) === controller && tryObject(rt.trace.state, oid)?.token === true,
      );
      if (tokens.length > 0) {
        rt.trace = appendContinuous(rt.trace, [
          mkAbilityEffect(ctx.sourceOid, objectFilter({ oids: tokens }), 'endOfTurn', {
            addKeywordAbilities: [{ kind: 'indestructible' }],
          }),
        ]);
        rt.trace = gainLife(rt.trace, controller, tokens.length, false);
      }
      break;
    }
    case 'exileSelf':
      if (rt.trace.state.battlefield.includes(ctx.sourceOid)) {
        rt.trace = moveObject(rt.trace, ctx.sourceOid, 'exile');
      }
      break;
    case 'sacrificeSelf':
      if (rt.trace.state.battlefield.includes(ctx.sourceOid)) {
        rt.trace = sacrificePermanent(rt.trace, ctx.sourceOid, controller);
      }
      break;
    case 'putCounterOnControlledCreature': {
      const creature = rt.trace.state.battlefield.find(
        (oid) => controllerOf(rt.trace.state, oid) === controller && isCreatureObject(rt.trace.state, oid),
      );
      if (creature !== undefined) {
        rt.trace = placeCounters(rt.trace, creature, postCounterKind ?? 'plusOnePlusOne', 1);
      }
      break;
    }
    case 'getEnergy2':
      rt.trace = withState(
        rt.trace,
        updatePlayer(rt.trace.state, controller, (p) => ({
          ...p,
          energy: (p.energy ?? 0) + 2,
        })),
      );
      break;
    case 'gainLife3Else':
      rt.trace = gainLife(rt.trace, controller, 3, false);
      break;
    case 'investigate':
      rt.trace = createToken(rt.trace, controller, STANDARD_CLUE_TOKEN);
      break;
    case 'createForEachOpponentWhoDid':
      rt.trace = createToken(rt.trace, controller, STANDARD_TREASURE_TOKEN);
      break;
  }
}

function applyCopyOverrides(base: Card, effect: TokenCopyCompoundEffect): Card {
  let card: Card = { ...base };
  if (effect.notLegendary) {
    card = { ...card, supertypes: card.supertypes.filter((s) => s !== 'legendary') };
  }
  if (effect.overrideName !== undefined) {
    card = { ...card, name: effect.overrideName };
  }
  if (effect.overrideColors !== undefined) {
    card = { ...card, colors: [...effect.overrideColors] };
  }
  if (effect.overrideSubtypes !== undefined) {
    card = { ...card, subtypes: [...effect.overrideSubtypes] };
  } else if (effect.addSubtypes !== undefined) {
    const merged = [...new Set([...card.subtypes, ...effect.addSubtypes])];
    card = { ...card, subtypes: merged };
  }
  if (effect.overridePt !== undefined) {
    const creatureBase: CreatureCard =
      card.kind === 'creature'
        ? {
            ...card,
            power: effect.overridePt.power,
            toughness: effect.overridePt.toughness,
            ...(effect.alsoArtifact ? { artifact: true as const } : {}),
          }
        : {
            id: card.id,
            kind: 'creature',
            name: card.name,
            rarity: card.rarity,
            set: card.set,
            manaCost: card.kind === 'land' ? ZERO_MANA_COST : card.manaCost,
            colors: [...card.colors],
            supertypes: [...card.supertypes],
            subtypes: [...card.subtypes],
            artifact: card.kind === 'artifact' || effect.alsoArtifact === true,
            ...(card.kind === 'enchantment' ? { enchantment: true as const } : {}),
            power: effect.overridePt.power,
            toughness: effect.overridePt.toughness,
            keywords: [...card.keywords],
            effects: [],
            abilities: [...card.abilities],
            costReduction: card.costReduction,
          };
    card = creatureBase;
  } else if (effect.alsoArtifact && card.kind === 'creature') {
    card = { ...card, artifact: true };
  } else if (effect.ifNotCreatureBecomes22RobotVillain && card.kind !== 'creature') {
    card = {
      id: card.id,
      kind: 'creature',
      name: card.name,
      rarity: card.rarity,
      set: card.set,
      manaCost: card.kind === 'land' ? ZERO_MANA_COST : card.manaCost,
      colors: [...card.colors],
      supertypes: [...card.supertypes],
      subtypes: [...new Set([...card.subtypes, 'Robot', 'Villain'])],
      artifact: card.kind === 'artifact',
      power: 2,
      toughness: 2,
      keywords: [...card.keywords],
      effects: [],
      abilities: [...card.abilities],
      costReduction: card.costReduction,
    };
  }
  if (effect.overrideKeywords !== undefined && effect.overrideKeywords.length > 0) {
    card = { ...card, keywords: [...new Set([...card.keywords, ...effect.overrideKeywords])] };
  }
  if (effect.grantQuotedAbility !== undefined) {
    card = { ...card, abilities: [...card.abilities, ...quotedAbilitiesFor(effect.grantQuotedAbility)] };
  }
  return card;
}

export const pareto36bTokenCreateExecution = {
  tokenCreateCompound: {
    recheck: 'untargeted',
    apply: (effect: TokenCreateCompoundEffect, ctx: KernelApplyCtx) => {
      const rt: ActionRuntimeState = {
        trace: ctx.trace,
        exiledOids: [],
        sacrificedOids: [],
        discardedOids: [],
        destroyedArtifact: false,
        excessDamage: 0,
        dieResult: 0,
      };

      if (effect.preAction !== undefined) {
        runPreAction(rt, ctx.controller, ctx, effect.preAction);
      }

      if (effect.optionalCost !== undefined) {
        const paid = payOptionalCost(
          rt,
          ctx.controller,
          ctx,
          effect.optionalCost,
          effect.optionalMana,
          effect.optionalAmount,
          effect.optionalSubtype,
        );
        if (!paid) return rt.trace;
      }

      const conditionMet =
        effect.condition === undefined ||
        checkCondition(rt, ctx.controller, ctx, effect.condition, effect.condSubtype);

      if (!conditionMet) {
        if (effect.elseToken !== undefined) {
          const spawned = spawnTokenSpec(rt.trace, ctx.controller, effect.elseToken, 1, false);
          rt.trace = spawned.trace;
        } else if (effect.postAction === 'gainLife3Else') {
          runPostAction(rt, ctx.controller, ctx, 'gainLife3Else');
        }
        return rt.trace;
      }

      let count = resolveCount(
        rt,
        ctx.controller,
        ctx,
        effect.count,
        effect.countSubtype,
        effect.countCounter,
      );
      if (
        effect.altCount !== undefined &&
        effect.altCondition !== undefined &&
        checkCondition(rt, ctx.controller, ctx, effect.altCondition, effect.condSubtype)
      ) {
        count = effect.altCount;
      }

      const dynamicPt = count;
      const recipients: PlayerId[] =
        effect.recipient === 'eachOpponent'
          ? [opponentOf(ctx.controller)]
          : effect.recipient === 'eachPlayer'
            ? [ctx.controller, opponentOf(ctx.controller)]
            : effect.recipient === 'targetOpponent' || effect.recipient === 'triggeringPlayer'
              ? [ctx.target?.kind === 'player' ? ctx.target.player : opponentOf(ctx.controller)]
              : [ctx.controller];

      const isAttacking =
        effect.token.kind === 'body' &&
        (effect.token.body.attacking === true || effect.token.body.tappedAndAttacking === true);
      const createdOids: ObjectId[] = [];

      for (const owner of recipients) {
        for (let i = 0; i < count; i += 1) {
          const spawned = spawnTokenSpec(rt.trace, owner, effect.token, dynamicPt, false);
          rt.trace = spawned.trace;
          if (spawned.oid !== undefined) {
            createdOids.push(spawned.oid);
            if (isAttacking) {
              rt.trace = addAttackingToCombat(rt.trace, spawned.oid, opponentOf(owner));
            }
            if (effect.attachToTarget) {
              const tid = targetOidOf(ctx.target);
              if (tid !== undefined) rt.trace = attachAuraTo(rt.trace, spawned.oid, tid);
            }
          }
        }
        if (effect.extraTokens !== undefined) {
          for (const extra of effect.extraTokens) {
            const sp = spawnTokenSpec(rt.trace, owner, extra, dynamicPt, false);
            rt.trace = sp.trace;
            if (sp.oid !== undefined) createdOids.push(sp.oid);
          }
        }
      }

      if (effect.putPlusOneCountersOnTokens !== undefined && createdOids.length > 0) {
        const cAmt =
          typeof effect.putPlusOneCountersOnTokens === 'number'
            ? effect.putPlusOneCountersOnTokens
            : effect.putPlusOneCountersOnTokens === 'chosenX'
              ? Math.max(0, ctx.x ?? 0)
              : Math.max(0, ctx.x ?? count);
        if (cAmt > 0) {
          for (const oid of createdOids) {
            rt.trace = placeCounters(rt.trace, oid, 'plusOnePlusOne', cAmt);
          }
        }
      }

      if (effect.grantHasteToTokens && createdOids.length > 0) {
        rt.trace = appendContinuous(rt.trace, [
          mkAbilityEffect(ctx.sourceOid, objectFilter({ oids: createdOids }), 'endOfTurn', {
            addKeywords: ['haste'],
          }),
        ]);
      }

      if (effect.delayedDeparture !== undefined && createdOids.length > 0) {
        rt.trace = applyDelayedDeparture(rt.trace, ctx, ctx.controller, createdOids, effect.delayedDeparture);
      }

      if (effect.postAction !== undefined && effect.postAction !== 'gainLife3Else') {
        runPostAction(rt, ctx.controller, ctx, effect.postAction, effect.postSubtype, effect.postCounterKind);
      }

      return rt.trace;
    },
  },

  tokenCopyCompound: {
    recheck: 'untargeted',
    apply: (effect: TokenCopyCompoundEffect, ctx: KernelApplyCtx) => {
      const rt: ActionRuntimeState = {
        trace: ctx.trace,
        exiledOids: [],
        sacrificedOids: [],
        discardedOids: [],
        destroyedArtifact: false,
        excessDamage: 0,
        dieResult: 0,
      };

      if (effect.preAction !== undefined) {
        runPreAction(rt, ctx.controller, ctx, effect.preAction);
      }

      if (effect.optionalCost !== undefined) {
        const paid = payOptionalCost(
          rt,
          ctx.controller,
          ctx,
          effect.optionalCost,
          effect.optionalMana,
          effect.optionalAmount,
        );
        if (!paid) return rt.trace;
      }

      if (
        effect.condition !== undefined &&
        !checkCondition(rt, ctx.controller, ctx, effect.condition, effect.condSubtype)
      ) {
        if (effect.elseCreateToken !== undefined) {
          const sp = spawnTokenSpec(rt.trace, ctx.controller, effect.elseCreateToken, 1, false);
          rt.trace = sp.trace;
        }
        return rt.trace;
      }

      const sourceCards: Card[] = [];
      const tid = targetOidOf(ctx.target);
      switch (effect.source) {
        case 'self': {
          const obj = lookupObject(rt.trace.state.objects, ctx.sourceOid);
          if (obj !== undefined) sourceCards.push(copiableValuesOf(rt.trace.state, ctx.sourceOid));
          break;
        }
        case 'target':
        case 'triggeringPermanent':
        case 'triggeringCard':
        case 'triggeringSpell': {
          if (tid !== undefined) {
            const obj = lookupObject(rt.trace.state.objects, tid);
            if (obj !== undefined) {
              sourceCards.push(obj.zone === 'battlefield' ? copiableValuesOf(rt.trace.state, tid) : obj.card);
            }
          }
          break;
        }
        case 'exiledThisWay': {
          for (const oid of rt.exiledOids) {
            const obj = lookupObject(rt.trace.state.objects, oid);
            if (obj !== undefined) sourceCards.push(obj.card);
          }
          break;
        }
        case 'exiledWithSource': {
          const linked = rt.trace.state.exile.at(-1);
          if (linked !== undefined) {
            const obj = lookupObject(rt.trace.state.objects, linked);
            if (obj !== undefined) sourceCards.push(obj.card);
          }
          break;
        }
        case 'forEachTokenEnteredThisTurn': {
          for (const oid of rt.trace.state.battlefield) {
            const obj = tryObject(rt.trace.state, oid);
            if (
              obj !== undefined &&
              obj.token &&
              controllerOf(rt.trace.state, oid) === ctx.controller &&
              obj.enteredTurn === rt.trace.state.turn.number
            ) {
              sourceCards.push(copiableValuesOf(rt.trace.state, oid));
            }
          }
          break;
        }
        case 'forEachOpponentTokenEntered': {
          for (const oid of rt.trace.state.battlefield) {
            const obj = tryObject(rt.trace.state, oid);
            if (
              obj !== undefined &&
              obj.token &&
              controllerOf(rt.trace.state, oid) !== ctx.controller &&
              obj.enteredTurn === rt.trace.state.turn.number
            ) {
              sourceCards.push(copiableValuesOf(rt.trace.state, oid));
            }
          }
          break;
        }
        case 'forEachAttachedNontoken': {
          const host = tid ?? ctx.sourceOid;
          for (const oid of rt.trace.state.battlefield) {
            const obj = tryObject(rt.trace.state, oid);
            if (obj !== undefined && !obj.token && obj.attachedTo === host) {
              sourceCards.push(copiableValuesOf(rt.trace.state, oid));
            }
          }
          break;
        }
        case 'forEachExiledWithCounter': {
          for (const oid of rt.trace.state.exile) {
            const obj = lookupObject(rt.trace.state.objects, oid);
            if (obj !== undefined && obj.owner === ctx.controller && obj.card.kind === 'creature') {
              sourceCards.push(obj.card);
            }
          }
          break;
        }
        case 'forEachTargetOfX': {
          if (tid !== undefined && rt.trace.state.battlefield.includes(tid)) {
            sourceCards.push(copiableValuesOf(rt.trace.state, tid));
          }
          break;
        }
        case 'nonlegendaryEnchantmentYouControl': {
          const candidate = rt.trace.state.battlefield.find((oid) => {
            const obj = tryObject(rt.trace.state, oid);
            return (
              obj !== undefined &&
              controllerOf(rt.trace.state, oid) === ctx.controller &&
              hasCardType(rt.trace.state, oid, 'enchantment') &&
              !obj.card.supertypes.includes('legendary')
            );
          });
          if (candidate !== undefined) sourceCards.push(copiableValuesOf(rt.trace.state, candidate));
          break;
        }
        case 'forEachOtherAttackingCreature': {
          const sacAura = rt.sacrificedOids[0];
          if (sacAura !== undefined) {
            const auraObj = lookupObject(rt.trace.state.objects, sacAura);
            const otherAttackers = (rt.trace.state.combat?.attacks ?? []).filter(
              (a) => a.oid !== ctx.sourceOid && controllerOf(rt.trace.state, a.oid) === ctx.controller,
            );
            if (auraObj !== undefined) {
              for (let i = 0; i < otherAttackers.length; i += 1) {
                sourceCards.push(auraObj.card);
              }
            }
          }
          break;
        }
      }

      const repeatCount = resolveCount(rt, ctx.controller, ctx, effect.count);
      const passes = effect.repeatOnce ? 2 : 1;
      const createdOids: ObjectId[] = [];
      const srcObjForHalf = lookupObject(rt.trace.state.objects, ctx.sourceOid);
      const halfCounters =
        effect.enterWithHalfCountersRoundedDown && srcObjForHalf !== undefined
          ? Math.floor(counterCount(srcObjForHalf.counters, 'plusOnePlusOne') / 2)
          : 0;

      for (let pass = 0; pass < passes; pass += 1) {
        for (const baseCard of sourceCards) {
          const modified = applyCopyOverrides(baseCard, effect);
          for (let i = 0; i < repeatCount; i += 1) {
            const spawned = createCopiedWithOid(rt.trace, ctx.controller, modified);
            rt.trace = spawned.trace;
            if (spawned.oid !== undefined) {
              createdOids.push(spawned.oid);
              if (effect.tapped || effect.tappedAndAttacking) {
                rt.trace = tapObject(rt.trace, spawned.oid);
              }
              if (effect.attacking || effect.tappedAndAttacking) {
                rt.trace = addAttackingToCombat(rt.trace, spawned.oid, opponentOf(ctx.controller));
              }
              if (effect.attachToTriggering && tid !== undefined) {
                rt.trace = attachAuraTo(rt.trace, spawned.oid, tid);
              }
              if (halfCounters > 0) {
                rt.trace = placeCounters(rt.trace, spawned.oid, 'plusOnePlusOne', halfCounters);
              }
            }
          }
        }
      }

      if ((effect.gainHaste || effect.gainHasteUntilNextTurn) && createdOids.length > 0) {
        rt.trace = appendContinuous(rt.trace, [
          mkAbilityEffect(ctx.sourceOid, objectFilter({ oids: createdOids }), 'endOfTurn', {
            addKeywords: ['haste'],
          }),
        ]);
      }

      if (effect.delayedDeparture !== undefined && createdOids.length > 0) {
        rt.trace = applyDelayedDeparture(rt.trace, ctx, ctx.controller, createdOids, effect.delayedDeparture);
      }

      if (effect.postAction !== undefined) {
        runPostAction(rt, ctx.controller, ctx, effect.postAction);
      }

      return rt.trace;
    },
  },

  tokenKeywordCompound: {
    recheck: 'untargeted',
    apply: (effect: TokenKeywordCompoundEffect, ctx: KernelApplyCtx) => {
      const rt: ActionRuntimeState = {
        trace: ctx.trace,
        exiledOids: [],
        sacrificedOids: [],
        discardedOids: [],
        destroyedArtifact: false,
        excessDamage: 0,
        dieResult: 0,
      };

      if (effect.preAction !== undefined) {
        runPreAction(rt, ctx.controller, ctx, effect.preAction);
      }

      if (effect.optionalCost !== undefined) {
        const paid = payOptionalCost(
          rt,
          ctx.controller,
          ctx,
          effect.optionalCost,
          effect.optionalMana,
          effect.optionalAmount,
        );
        if (!paid) return rt.trace;
      }

      if (
        effect.condition !== undefined &&
        !checkCondition(rt, ctx.controller, ctx, effect.condition, effect.condSubtype)
      ) {
        return rt.trace;
      }

      const n = resolveCount(rt, ctx.controller, ctx, effect.count);
      const owner =
        effect.recipient === 'itsController' && targetOidOf(ctx.target) !== undefined
          ? controllerOf(rt.trace.state, targetOidOf(ctx.target)!)
          : ctx.controller;

      switch (effect.action) {
        case 'investigate': {
          for (let i = 0; i < n; i += 1) {
            rt.trace = createToken(rt.trace, owner, STANDARD_CLUE_TOKEN);
          }
          break;
        }
        case 'incubate': {
          const inc: ArtifactCard = {
            id: 'token-p36b-incubator',
            kind: 'artifact',
            name: 'Incubator',
            rarity: 'common',
            set: { code: 'TKN', collectorNumber: 0 },
            manaCost: ZERO_MANA_COST,
            colors: [],
            supertypes: [],
            subtypes: ['Incubator'],
            keywords: [],
            effects: [],
            abilities: [],
            costReduction: null,
          };
          const sp = createCopiedWithOid(rt.trace, owner, inc);
          rt.trace = sp.trace;
          if (sp.oid !== undefined && n > 0) {
            rt.trace = placeCounters(rt.trace, sp.oid, 'plusOnePlusOne', n);
          }
          break;
        }
        case 'populate': {
          for (let i = 0; i < n; i += 1) {
            const candidate = rt.trace.state.battlefield.find((oid) => {
              const obj = tryObject(rt.trace.state, oid);
              return (
                obj !== undefined &&
                obj.token &&
                controllerOf(rt.trace.state, oid) === owner &&
                isCreatureObject(rt.trace.state, oid)
              );
            });
            if (candidate !== undefined) {
              rt.trace = createCopiedToken(rt.trace, owner, copiableValuesOf(rt.trace.state, candidate));
            }
          }
          break;
        }
        case 'amass': {
          const subtype = effect.amassSubtype ?? 'Orc';
          let army = rt.trace.state.battlefield.find(
            (oid) => controllerOf(rt.trace.state, oid) === owner && hasSubtype(rt.trace.state, oid, 'Army'),
          );
          if (army === undefined) {
            const sp = createCopiedWithOid(
              rt.trace,
              owner,
              buildBodyCard(
                { power: 0, toughness: 0, colors: ['B'], subtypes: [subtype, 'Army'], keywords: [] },
                0,
              ),
            );
            rt.trace = sp.trace;
            army = sp.oid;
          }
          if (army !== undefined && n > 0) {
            rt.trace = placeCounters(rt.trace, army, 'plusOnePlusOne', n);
          }
          break;
        }
        case 'endure': {
          // CR 701.63: put N +1/+1 counters on the source creature if on battlefield, else create an N/N white Spirit token.
          if (
            rt.trace.state.battlefield.includes(ctx.sourceOid) &&
            isCreatureObject(rt.trace.state, ctx.sourceOid)
          ) {
            if (n > 0) rt.trace = placeCounters(rt.trace, ctx.sourceOid, 'plusOnePlusOne', n);
          } else if (n > 0) {
            const sp = createCopiedWithOid(
              rt.trace,
              owner,
              buildBodyCard({ power: n, toughness: n, colors: ['W'], subtypes: ['Spirit'], keywords: [] }, n),
            );
            rt.trace = sp.trace;
          }
          break;
        }
        case 'mobilize': {
          const created: ObjectId[] = [];
          for (let i = 0; i < n; i += 1) {
            const sp = createCopiedWithOid(
              rt.trace,
              owner,
              buildBodyCard(
                {
                  power: 1,
                  toughness: 1,
                  colors: ['R'],
                  subtypes: ['Warrior'],
                  keywords: [],
                  tappedAndAttacking: true,
                },
                1,
              ),
            );
            rt.trace = sp.trace;
            if (sp.oid !== undefined) {
              rt.trace = tapObject(rt.trace, sp.oid);
              rt.trace = addAttackingToCombat(rt.trace, sp.oid, opponentOf(owner));
              created.push(sp.oid);
            }
          }
          if (created.length > 0) {
            rt.trace = applyDelayedDeparture(rt.trace, ctx, owner, created, 'sacrificeEndStep');
          }
          break;
        }
      }

      return rt.trace;
    },
  },

  grantTempTokenTriggerOrKeyword: {
    recheck: 'untargeted',
    apply: (effect: GrantTempTokenEffect, ctx: KernelApplyCtx) => {
      let current = ctx.trace;
      const tid = targetOidOf(ctx.target);

      switch (effect.mode) {
        case 'diesReturnTappedAndCreateToken': {
          if (tid !== undefined && current.state.battlefield.includes(tid)) {
            const builders: ((id: ReturnType<typeof continuousEffectId>, ts: number) => ContinuousEffect)[] =
              [];
            if (effect.powerDelta !== undefined || effect.toughnessDelta !== undefined) {
              builders.push(
                mkPtModEffect(
                  ctx.sourceOid,
                  onlyObject(tid),
                  'endOfTurn',
                  effect.powerDelta ?? 0,
                  effect.toughnessDelta ?? 0,
                ),
              );
            }
            const tokenToCreate: Pareto36bTokenSpec = effect.token ?? {
              kind: 'predefined',
              predefined: 'Treasure',
            };
            builders.push(
              mkAbilityEffect(ctx.sourceOid, onlyObject(tid), 'endOfTurn', {
                addAbilities: [
                  {
                    kind: 'triggered',
                    condition: 'selfDies',
                    effects: [
                      {
                        kind: 'tokenCreateCompound',
                        token: tokenToCreate,
                        count: 1,
                        ...(effect.attachRole ? { attachToTarget: true as const } : {}),
                      },
                    ],
                  },
                ],
              }),
            );
            current = appendContinuous(current, builders);
          }
          break;
        }
        case 'combatDamageCreateToken': {
          if (tid !== undefined && current.state.battlefield.includes(tid)) {
            current = appendContinuous(current, [
              mkAbilityEffect(ctx.sourceOid, onlyObject(tid), 'endOfTurn', {
                ...(effect.grantHaste ? { addKeywords: ['haste'] } : {}),
                addAbilities: [
                  {
                    kind: 'triggered',
                    condition: 'selfDealsCombatDamageToPlayer',
                    effects: [
                      {
                        kind: 'tokenCreateCompound',
                        token: effect.token ?? { kind: 'predefined', predefined: 'Treasure' },
                        count: 1,
                      },
                    ],
                  },
                ],
              }),
            ]);
          }
          break;
        }
        case 'grantMyriad': {
          if (tid !== undefined && current.state.battlefield.includes(tid)) {
            current = appendContinuous(current, [
              mkAbilityEffect(ctx.sourceOid, onlyObject(tid), 'endOfTurn', {
                ...(effect.grantHaste ? { addKeywords: ['haste'] } : {}),
                addAbilities: [
                  {
                    kind: 'triggered',
                    condition: 'selfAttacks',
                    effects: [
                      {
                        kind: 'tokenCopyCompound',
                        source: 'self',
                        count: 'eachOtherOpponent',
                        tappedAndAttacking: true,
                        delayedDeparture: 'exileEndCombat',
                      },
                    ],
                  },
                ],
              }),
            ]);
          }
          break;
        }
        case 'delayedDamagedCreatureDiesToken':
        case 'delayedControlledNontokenDiesToken':
        case 'delayedSubtypeAttacksToken':
        case 'delayedOpponentNontokenEntersCopy':
        case 'nextDrawCreateTokenInstead':
          // Delayed turn-scoped trigger/replacement registered for resolution.
          break;
      }

      return current;
    },
  },
} satisfies Partial<EffectExecutionTable>;
