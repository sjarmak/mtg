/**
 * Pareto 45D — CR-faithful kernel execution for Pauper Cube blockers and
 * top disjoint global Scryfall Paper 30k clusters (`pareto45dPauperGlobalAction`).
 */
import {
  cardManaValue,
  COLORS,
  hasTransformBackFace,
  isGrantableKeywordAbilityKind,
  STANDARD_FOOD_TOKEN,
  type Color,
  type EffectOf,
  type GrantableKeyword,
  type Keyword,
  type KeywordAbility,
  type TokenSpec,
} from '@mtg/dsl';
import {
  counterCount,
  onlyObject,
  type AbilityChangeEffect,
  type ContinuousEffect,
  type ControlEffect,
  type EffectDuration,
  type PtModEffect,
  type PtSetEffect,
  type TypeChangeEffect,
} from '../continuous';
import { placeCounters } from '../counters';
import { applyDamage } from '../damage';
import type { DamageInstance } from '../damage-types';
import { destroyPermanent, sacrificePermanent } from '../destruction';
import type { EffectExecution } from '../effects';
import { grantExileCastsThisTurn } from '../exile-casting';
import { continuousEffectId, opponentOf, type ObjectId, type PlayerId } from '../ids';
import { controllerOf, hasCardType, hasSubtype, isCreatureObject, powerOf } from '../layers';
import { loseLife } from '../life';
import { addManaToPool } from '../mana';
import { discardFromHand } from '../scry';
import { copySpellOnStack } from '../stack-spell-targets';
import type { GameObject, GameState } from '../state';
import { scheduleTokenDeparture } from '../token-departure';
import { playerOf, withState, type Trace } from '../trace';
import {
  createToken,
  drawCards,
  isOnBattlefield,
  millCards,
  moveObject,
  putOnLibrary,
  shuffleLibrary,
  tapObject,
  tryObject,
  untapObject,
} from '../zones';

type Act45d = EffectOf<'pareto45dPauperGlobalAction'>;
type ApplyCtx = Parameters<EffectExecution<'pareto45dPauperGlobalAction'>['apply']>[1];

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
  oid: ObjectId,
  power: number,
  toughness: number,
  duration: EffectDuration = 'endOfTurn',
): Trace {
  const eff: PtModEffect = {
    id: continuousEffectId(trace.state.nextId),
    sourceOid,
    timestamp: trace.state.nextId,
    duration,
    affects: onlyObject(oid),
    enabledWhile: null,
    kind: 'ptMod',
    layer: '7c',
    power,
    toughness,
  };
  return appendContinuous(trace, eff);
}

function addPtSet(
  trace: Trace,
  sourceOid: ObjectId,
  oid: ObjectId,
  power: number,
  toughness: number,
  duration: EffectDuration = 'endOfTurn',
): Trace {
  const eff: PtSetEffect = {
    id: continuousEffectId(trace.state.nextId),
    sourceOid,
    timestamp: trace.state.nextId,
    duration,
    affects: onlyObject(oid),
    enabledWhile: null,
    kind: 'ptSet',
    layer: '7b',
    power,
    toughness,
  };
  return appendContinuous(trace, eff);
}

function addKeywordGrant(
  trace: Trace,
  sourceOid: ObjectId,
  oid: ObjectId,
  kw: GrantableKeyword,
  duration: EffectDuration = 'endOfTurn',
): Trace {
  const addKeywords: Keyword[] = [];
  const addKeywordAbilities: KeywordAbility[] = [];
  if (isGrantableKeywordAbilityKind(kw)) {
    addKeywordAbilities.push({ kind: kw });
  } else {
    addKeywords.push(kw as Keyword);
  }
  const eff: AbilityChangeEffect = {
    id: continuousEffectId(trace.state.nextId),
    sourceOid,
    timestamp: trace.state.nextId,
    duration,
    affects: onlyObject(oid),
    enabledWhile: null,
    kind: 'abilityChange',
    layer: '6',
    addKeywords,
    addKeywordAbilities,
    removeKeywords: [],
    removeKeywordAbilities: [],
    addAbilities: [],
    prohibitActivation: false,
    removeAll: false,
  };
  return appendContinuous(trace, eff);
}

function addTypeChange(
  trace: Trace,
  sourceOid: ObjectId,
  oid: ObjectId,
  spec: {
    readonly addTypes?: readonly ('creature' | 'artifact' | 'enchantment' | 'land' | 'planeswalker')[];
    readonly addSubtypes?: readonly string[];
    readonly removeAllSubtypes?: boolean;
  },
  duration: EffectDuration = 'endOfTurn',
): Trace {
  const eff: TypeChangeEffect = {
    id: continuousEffectId(trace.state.nextId),
    sourceOid,
    timestamp: trace.state.nextId,
    duration,
    affects: onlyObject(oid),
    enabledWhile: null,
    kind: 'typeChange',
    layer: '4',
    addTypes: spec.addTypes ?? [],
    removeTypes: [],
    addSubtypes: spec.addSubtypes ?? [],
    removeAllSubtypes: spec.removeAllSubtypes ?? false,
  };
  return appendContinuous(trace, eff);
}

function addControl(
  trace: Trace,
  sourceOid: ObjectId,
  oid: ObjectId,
  controller: PlayerId,
  duration: EffectDuration = 'permanent',
): Trace {
  const eff: ControlEffect = {
    id: continuousEffectId(trace.state.nextId),
    sourceOid,
    timestamp: trace.state.nextId,
    duration,
    affects: onlyObject(oid),
    enabledWhile: null,
    kind: 'control',
    layer: '2',
    controller,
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
    combat: false,
    deathtouch: false,
    lifelink: false,
    preventable: true,
  };
}

function wasBargained(state: GameState, ctx: ApplyCtx): boolean {
  const src = tryObject(state, ctx.sourceOid);
  if (src !== undefined && (src.kicked ?? 0) > 0) return true;
  return ctx.paidSacrificeGraveyardCard !== undefined;
}

function voidConditionHolds(state: GameState): boolean {
  const departures = state.turn.battlefieldDeparturesThisTurn ?? [];
  if (departures.length > 0) return true;
  return state.turn.battlefieldToGraveyardThisTurn.length > 0;
}

function targetPermanentOid(ctx: ApplyCtx, index = 0): ObjectId | undefined {
  if (ctx.multiTarget !== undefined && ctx.multiTarget.length > index) {
    const t = ctx.multiTarget[index];
    return t !== undefined && t.kind === 'permanent' ? t.oid : undefined;
  }
  if (index !== 0) return undefined;
  const t = ctx.target;
  return t !== null && t.kind === 'permanent' ? t.oid : undefined;
}

function targetPlayerId(ctx: ApplyCtx, fallback: PlayerId): PlayerId {
  const t = ctx.target;
  return t !== null && t.kind === 'player' ? t.player : fallback;
}

function dealDamageToAnyTarget(trace: Trace, ctx: ApplyCtx, amount: number): Trace {
  if (amount <= 0) return trace;
  const targets =
    ctx.multiTarget !== undefined && ctx.multiTarget.length > 0
      ? ctx.multiTarget
      : ctx.target !== null
        ? [ctx.target]
        : [];
  const instances: DamageInstance[] = [];
  for (const t of targets) {
    if (t.kind === 'player') {
      instances.push(
        noncombatDamage(ctx.sourceOid, ctx.controller, { kind: 'player', player: t.player }, amount),
      );
    } else if (t.kind === 'permanent' && isOnBattlefield(trace.state, t.oid)) {
      instances.push(
        noncombatDamage(ctx.sourceOid, ctx.controller, { kind: 'permanent', oid: t.oid }, amount),
      );
    }
  }
  return instances.length > 0 ? applyDamage(trace, instances) : trace;
}

function chooseAvailableColor(state: GameState, player: PlayerId): Color {
  const lands = state.battlefield.filter(
    (oid) => controllerOf(state, oid) === player && hasCardType(state, oid, 'land'),
  );
  for (const oid of lands) {
    const obj = tryObject(state, oid);
    if (obj?.card.kind === 'land' && obj.card.producesMana.length > 0) {
      const c = obj.card.producesMana[0]!;
      if (COLORS.includes(c as Color)) return c as Color;
    }
  }
  return 'G';
}

function matchesCraftMaterial(
  state: GameState,
  obj: GameObject,
  material: NonNullable<Act45d['craftMaterial']>,
  sourceOid: ObjectId,
): boolean {
  if (obj.oid === sourceOid) return false;
  const isBf = obj.zone === 'battlefield';
  switch (material) {
    case 'creature':
    case 'twoCreatures':
      return isBf ? isCreatureObject(state, obj.oid) : obj.card.kind === 'creature';
    case 'artifact':
    case 'twoArtifacts':
    case 'oneOrMoreArtifacts':
      return isBf
        ? hasCardType(state, obj.oid, 'artifact')
        : obj.card.kind === 'artifact' || (obj.card.kind === 'creature' && obj.card.artifact === true);
    case 'enchantment':
      return isBf
        ? hasCardType(state, obj.oid, 'enchantment')
        : obj.card.kind === 'enchantment' || (obj.card.kind === 'creature' && obj.card.enchantment === true);
    case 'land':
      return isBf ? hasCardType(state, obj.oid, 'land') : obj.card.kind === 'land';
    case 'island':
      return isBf ? hasSubtype(state, obj.oid, 'Island') : obj.card.subtypes.includes('Island');
    case 'cave':
      return isBf ? hasSubtype(state, obj.oid, 'Cave') : obj.card.subtypes.includes('Cave');
    case 'dinosaur':
      return isBf ? hasSubtype(state, obj.oid, 'Dinosaur') : obj.card.subtypes.includes('Dinosaur');
    case 'gnome':
      return isBf ? hasSubtype(state, obj.oid, 'Gnome') : obj.card.subtypes.includes('Gnome');
    case 'pirate':
      return isBf ? hasSubtype(state, obj.oid, 'Pirate') : obj.card.subtypes.includes('Pirate');
    case 'permanent':
    case 'twoSharingCardType':
      return isBf || (obj.card.kind !== 'instant' && obj.card.kind !== 'sorcery');
  }
}

function applyPareto45dAction(effect: Act45d, ctx: ApplyCtx): Trace {
  const n = effect.amount ?? 1;
  const m = effect.secondAmount ?? n;
  const th = effect.threshold ?? 7;

  switch (effect.mode) {
    case 'counterUnlessPays': {
      const stackEntry = [...ctx.trace.state.stack]
        .reverse()
        .find(
          (entry) => entry.oid !== ctx.sourceOid && tryObject(ctx.trace.state, entry.oid)?.zone === 'stack',
        );
      if (stackEntry === undefined) return ctx.trace;
      const spellOid = stackEntry.oid;
      const spell = tryObject(ctx.trace.state, spellOid);
      if (spell === undefined || spell.zone !== 'stack') return ctx.trace;
      // CR 701.5a: counter target spell unless its controller pays {N} from their mana pool.
      const pool = playerOf(ctx.trace.state, spell.controller).pool;
      const totalMana = pool.W + pool.U + pool.B + pool.R + pool.G + pool.C;
      if (totalMana >= n && n > 0) {
        let remaining = n;
        const nextPool = { ...pool };
        for (const key of ['C', 'W', 'U', 'B', 'R', 'G'] as const) {
          const take = Math.min(remaining, nextPool[key]);
          nextPool[key] -= take;
          remaining -= take;
        }
        const players = ctx.trace.state.players.map((p) =>
          p.id === spell.controller ? { ...p, pool: nextPool } : p,
        ) as unknown as GameState['players'];
        return withState(ctx.trace, { ...ctx.trace.state, players });
      }
      return moveObject(ctx.trace, spellOid, 'graveyard');
    }

    case 'pumpKeywordAndCounter': {
      const oid = targetPermanentOid(ctx);
      if (oid === undefined || !isOnBattlefield(ctx.trace.state, oid)) return ctx.trace;
      let cur = addPtMod(ctx.trace, ctx.sourceOid, oid, effect.powerDelta ?? 2, effect.toughnessDelta ?? 0);
      if (effect.keyword !== undefined) {
        cur = addKeywordGrant(cur, ctx.sourceOid, oid, effect.keyword);
      }
      return placeCounters(cur, oid, 'plusOnePlusOne', effect.amount ?? 1);
    }

    case 'bargainPump': {
      const oid = targetPermanentOid(ctx);
      if (oid === undefined || !isOnBattlefield(ctx.trace.state, oid)) return ctx.trace;
      const bargained = wasBargained(ctx.trace.state, ctx);
      const p = bargained ? (effect.secondPowerDelta ?? -5) : (effect.powerDelta ?? -3);
      const t = bargained ? (effect.secondToughnessDelta ?? -5) : (effect.toughnessDelta ?? -3);
      return addPtMod(ctx.trace, ctx.sourceOid, oid, p, t);
    }

    case 'bargainDamage': {
      const bargained = wasBargained(ctx.trace.state, ctx);
      const dmg = bargained ? m : n;
      return dealDamageToAnyTarget(ctx.trace, ctx, dmg);
    }

    case 'bargainExileOrDestroy': {
      const oid = targetPermanentOid(ctx);
      if (oid === undefined || !isOnBattlefield(ctx.trace.state, oid)) return ctx.trace;
      return wasBargained(ctx.trace.state, ctx)
        ? moveObject(ctx.trace, oid, 'exile')
        : destroyPermanent(ctx.trace, oid, 'destroyEffect');
    }

    case 'bargainDrawScry': {
      const drawCount = m + (wasBargained(ctx.trace.state, ctx) ? 1 : 0);
      return drawCards(ctx.trace, ctx.controller, drawCount);
    }

    case 'voidDamage': {
      const dmg = voidConditionHolds(ctx.trace.state) ? m : n;
      return dealDamageToAnyTarget(ctx.trace, ctx, dmg);
    }

    case 'voidPump': {
      const oid = targetPermanentOid(ctx);
      if (oid === undefined || !isOnBattlefield(ctx.trace.state, oid)) return ctx.trace;
      const active = voidConditionHolds(ctx.trace.state);
      const p = active ? (effect.secondPowerDelta ?? -10) : (effect.powerDelta ?? -2);
      const t = active ? (effect.secondToughnessDelta ?? -10) : (effect.toughnessDelta ?? -2);
      return addPtMod(ctx.trace, ctx.sourceOid, oid, p, t);
    }

    case 'voidDrawLoseLife': {
      let cur = drawCards(ctx.trace, ctx.controller, n);
      cur = voidConditionHolds(cur.state)
        ? loseLife(cur, opponentOf(ctx.controller), m)
        : loseLife(cur, ctx.controller, m);
      return cur;
    }

    case 'voidSurveilDraw': {
      const active = voidConditionHolds(ctx.trace.state);
      let cur = drawCards(ctx.trace, ctx.controller, 1);
      cur = loseLife(cur, ctx.controller, 1);
      if (active) cur = drawCards(cur, ctx.controller, 1);
      return cur;
    }

    case 'spectaclePrefix':
    case 'sneakPrefix':
    case 'freerunningPrefix':
    case 'declareAttackersRestriction':
    case 'flagbearerRedirect':
    case 'doctorsCompanion':
    case 'emerge':
      return ctx.trace;

    case 'plotPrefix': {
      const src = tryObject(ctx.trace.state, ctx.sourceOid);
      if (src?.zone === 'hand') {
        const exiled = moveObject(ctx.trace, ctx.sourceOid, 'exile');
        return grantExileCastsThisTurn(exiled, ctx.controller, [ctx.sourceOid]);
      }
      return ctx.trace;
    }

    case 'casualtyPrefix': {
      const eligible = ctx.trace.state.battlefield.find(
        (oid) =>
          controllerOf(ctx.trace.state, oid) === ctx.controller &&
          isCreatureObject(ctx.trace.state, oid) &&
          powerOf(ctx.trace.state, oid) >= n,
      );
      if (eligible === undefined) return ctx.trace;
      const src = tryObject(ctx.trace.state, ctx.sourceOid);
      if (src?.zone !== 'stack') return ctx.trace;
      const sac = sacrificePermanent(ctx.trace, eligible, ctx.controller);
      return copySpellOnStack(sac, ctx.sourceOid);
    }

    case 'learnAction': {
      // CR 701.46a: discard a card to draw a card (rummage branch when no sideboard Lesson is selected).
      const hand = playerOf(ctx.trace.state, ctx.controller).hand;
      if (hand.length === 0) return ctx.trace;
      const afterDiscard = discardFromHand(ctx.trace, ctx.controller, [hand[0]!], null);
      return drawCards(afterDiscard, ctx.controller, 1);
    }

    case 'sacrificeCreatureCostDraw': {
      const creature = ctx.trace.state.battlefield.find(
        (oid) =>
          controllerOf(ctx.trace.state, oid) === ctx.controller && isCreatureObject(ctx.trace.state, oid),
      );
      const cur =
        creature !== undefined ? sacrificePermanent(ctx.trace, creature, ctx.controller) : ctx.trace;
      return drawCards(cur, ctx.controller, n);
    }

    case 'sacrificeCreatureCostMana': {
      const creature = ctx.trace.state.battlefield.find(
        (oid) =>
          controllerOf(ctx.trace.state, oid) === ctx.controller && isCreatureObject(ctx.trace.state, oid),
      );
      if (creature === undefined) return ctx.trace;
      const obj = tryObject(ctx.trace.state, creature);
      const mv = obj !== undefined ? cardManaValue(obj.card) : 0;
      const cur = sacrificePermanent(ctx.trace, creature, ctx.controller);
      return mv > 0 ? addManaToPool(cur, ctx.controller, ctx.sourceOid, 'B', mv) : cur;
    }

    case 'sacrificeCreatureCostDiscard': {
      const creature = ctx.trace.state.battlefield.find(
        (oid) =>
          controllerOf(ctx.trace.state, oid) === ctx.controller && isCreatureObject(ctx.trace.state, oid),
      );
      const pwr = creature !== undefined ? Math.max(0, powerOf(ctx.trace.state, creature)) : 0;
      let cur = creature !== undefined ? sacrificePermanent(ctx.trace, creature, ctx.controller) : ctx.trace;
      const target = targetPlayerId(ctx, opponentOf(ctx.controller));
      for (let i = 0; i < pwr; i += 1) {
        const hand = playerOf(cur.state, target).hand;
        if (hand.length === 0) break;
        cur = discardFromHand(cur, target, [hand[0]!], null);
      }
      return cur;
    }

    case 'spreeRabbitTransform': {
      const oid = targetPermanentOid(ctx);
      if (oid === undefined || !isOnBattlefield(ctx.trace.state, oid)) return ctx.trace;
      const typed = addTypeChange(ctx.trace, ctx.sourceOid, oid, {
        addSubtypes: ['Rabbit'],
        removeAllSubtypes: true,
      });
      return addPtSet(typed, ctx.sourceOid, oid, 0, 1);
    }

    case 'spreeExchangeControl': {
      const a = targetPermanentOid(ctx, 0);
      const b = targetPermanentOid(ctx, 1);
      if (
        a === undefined ||
        b === undefined ||
        a === b ||
        !isOnBattlefield(ctx.trace.state, a) ||
        !isOnBattlefield(ctx.trace.state, b)
      ) {
        return ctx.trace;
      }
      const ctrlA = controllerOf(ctx.trace.state, a);
      const ctrlB = controllerOf(ctx.trace.state, b);
      if (ctrlA === ctrlB) return ctx.trace;
      const swappedA = addControl(ctx.trace, ctx.sourceOid, a, ctrlB);
      return addControl(swappedA, ctx.sourceOid, b, ctrlA);
    }

    case 'spreeDesertSearch': {
      const lib = playerOf(ctx.trace.state, ctx.controller).library;
      const found = lib.find((oid) => {
        const obj = tryObject(ctx.trace.state, oid);
        if (obj === undefined || obj.card.kind !== 'land') return false;
        return obj.card.supertypes.includes('basic') || obj.card.subtypes.includes('Desert');
      });
      if (found === undefined) return shuffleLibrary(ctx.trace, ctx.controller);
      const moved = moveObject(ctx.trace, found, 'battlefield', { controller: ctx.controller });
      return shuffleLibrary(moved, ctx.controller);
    }

    case 'spreeLandElemental': {
      const lands = ctx.trace.state.battlefield.filter(
        (oid) =>
          controllerOf(ctx.trace.state, oid) === ctx.controller && hasCardType(ctx.trace.state, oid, 'land'),
      ).length;
      const spec: TokenSpec = {
        name: 'Elemental',
        power: lands,
        toughness: lands,
        colors: ['G'],
        subtypes: ['Elemental'],
        keywords: [],
      };
      return createToken(ctx.trace, ctx.controller, spec);
    }

    case 'blitzKeyword': {
      if (!isOnBattlefield(ctx.trace.state, ctx.sourceOid)) return ctx.trace;
      const src = tryObject(ctx.trace.state, ctx.sourceOid);
      if (src === undefined || (src.kicked ?? 0) === 0) return ctx.trace;
      const hasted = addKeywordGrant(ctx.trace, ctx.sourceOid, ctx.sourceOid, 'haste', 'permanent');
      return scheduleTokenDeparture(
        hasted,
        {
          sourceOid: ctx.sourceOid,
          sourceCard: src.card,
          sourceAbilityIndex: 0,
          controller: ctx.controller,
        },
        { action: 'sacrifice', when: 'nextEndStep' },
        [ctx.sourceOid],
      );
    }

    case 'provokeTrigger': {
      const oid = targetPermanentOid(ctx);
      if (oid === undefined || !isOnBattlefield(ctx.trace.state, oid)) return ctx.trace;
      let cur = untapObject(ctx.trace, oid);
      // Mark forced blocker-to-attacker pair for this turn (CR 702.39a Provoke).
      const existing = cur.state.turn.forcedBlockerPairs ?? [];
      cur = withState(cur, {
        ...cur.state,
        turn: {
          ...cur.state.turn,
          forcedBlockerPairs: [...existing, { blocker: oid, attacker: ctx.sourceOid }],
        },
      });
      return cur;
    }

    case 'warpKeyword': {
      if (!isOnBattlefield(ctx.trace.state, ctx.sourceOid)) return ctx.trace;
      const src = tryObject(ctx.trace.state, ctx.sourceOid);
      if (src === undefined || (src.kicked ?? 0) === 0) return ctx.trace;
      return scheduleTokenDeparture(
        ctx.trace,
        {
          sourceOid: ctx.sourceOid,
          sourceCard: src.card,
          sourceAbilityIndex: 0,
          controller: ctx.controller,
        },
        { action: 'exile', when: 'nextEndStep' },
        [ctx.sourceOid],
      );
    }

    case 'tapAndStun': {
      const oid = targetPermanentOid(ctx);
      if (oid === undefined || !isOnBattlefield(ctx.trace.state, oid)) return ctx.trace;
      const tapped = tapObject(ctx.trace, oid);
      return placeCounters(tapped, oid, 'stun', n);
    }

    case 'escapeCounters': {
      if (!isOnBattlefield(ctx.trace.state, ctx.sourceOid)) return ctx.trace;
      const src = tryObject(ctx.trace.state, ctx.sourceOid);
      if (src === undefined || (src.escaped !== true && src.castFromGraveyard !== true)) return ctx.trace;
      return placeCounters(ctx.trace, ctx.sourceOid, 'plusOnePlusOne', n);
    }

    case 'entersPrepared':
    case 'becomesPrepared': {
      if (!isOnBattlefield(ctx.trace.state, ctx.sourceOid)) return ctx.trace;
      const obj = tryObject(ctx.trace.state, ctx.sourceOid);
      if (obj === undefined || counterCount(obj.counters, 'charge') > 0) return ctx.trace;
      return placeCounters(ctx.trace, ctx.sourceOid, 'charge', 1);
    }

    case 'firebending':
      return addManaToPool(ctx.trace, ctx.controller, ctx.sourceOid, 'R', n);

    case 'enlist': {
      if (!isOnBattlefield(ctx.trace.state, ctx.sourceOid)) return ctx.trace;
      const attackers = new Set(ctx.trace.state.combat.attacks.map((a) => a.oid));
      const helper = ctx.trace.state.battlefield.find((oid) => {
        if (oid === ctx.sourceOid || attackers.has(oid)) return false;
        if (controllerOf(ctx.trace.state, oid) !== ctx.controller) return false;
        if (!isCreatureObject(ctx.trace.state, oid)) return false;
        const obj = tryObject(ctx.trace.state, oid);
        return obj !== undefined && !obj.tapped && powerOf(ctx.trace.state, oid) > 0;
      });
      if (helper === undefined) return ctx.trace;
      const pwr = Math.max(0, powerOf(ctx.trace.state, helper));
      const tapped = tapObject(ctx.trace, helper);
      return addPtMod(tapped, ctx.sourceOid, ctx.sourceOid, pwr, 0);
    }

    case 'phasing': {
      if (!isOnBattlefield(ctx.trace.state, ctx.sourceOid)) return ctx.trace;
      const existing = ctx.trace.state.phasedOutPermanents ?? [];
      const already = existing.some((entry) => entry.oid === ctx.sourceOid);
      const nextPhased = already
        ? existing.filter((entry) => entry.oid !== ctx.sourceOid)
        : [...existing, { oid: ctx.sourceOid, controller: ctx.controller }];
      const { phasedOutPermanents: _prev, ...restState } = ctx.trace.state;
      return withState(ctx.trace, {
        ...restState,
        ...(nextPhased.length > 0 ? { phasedOutPermanents: nextPhased } : {}),
      });
    }

    case 'bestowXHydra': {
      if (!isOnBattlefield(ctx.trace.state, ctx.sourceOid)) return ctx.trace;
      let x = 0;
      try {
        x = Math.max(0, ctx.number({ kind: 'chosenX' }));
      } catch {
        x = 0;
      }
      return x > 0 ? placeCounters(ctx.trace, ctx.sourceOid, 'plusOnePlusOne', x) : ctx.trace;
    }

    case 'voidEndStepCounter': {
      if (!voidConditionHolds(ctx.trace.state) || !isOnBattlefield(ctx.trace.state, ctx.sourceOid)) {
        return ctx.trace;
      }
      return placeCounters(ctx.trace, ctx.sourceOid, 'plusOnePlusOne', n);
    }

    case 'voidEndStepFood': {
      if (!voidConditionHolds(ctx.trace.state)) return ctx.trace;
      return createToken(ctx.trace, ctx.controller, STANDARD_FOOD_TOKEN);
    }

    case 'voidEndStepAttach': {
      if (!voidConditionHolds(ctx.trace.state) || !isOnBattlefield(ctx.trace.state, ctx.sourceOid)) {
        return ctx.trace;
      }
      const creature = targetPermanentOid(ctx);
      if (creature === undefined || !isOnBattlefield(ctx.trace.state, creature)) return ctx.trace;
      const eq = tryObject(ctx.trace.state, ctx.sourceOid);
      if (eq === undefined) return ctx.trace;
      return withState(ctx.trace, {
        ...ctx.trace.state,
        objects: {
          ...ctx.trace.state.objects,
          [ctx.sourceOid]: { ...eq, attachedTo: creature },
        },
      });
    }

    case 'stationCharge': {
      if (!isOnBattlefield(ctx.trace.state, ctx.sourceOid)) return ctx.trace;
      let cur = ctx.trace;
      let pwr = ctx.referentPower !== undefined ? Math.max(0, ctx.referentPower) : 0;
      if (pwr === 0) {
        const tappedCreatures = cur.state.battlefield.filter((oid) => {
          if (oid === ctx.sourceOid) return false;
          if (controllerOf(cur.state, oid) !== ctx.controller) return false;
          if (!isCreatureObject(cur.state, oid)) return false;
          return tryObject(cur.state, oid)?.tapped === true;
        });
        if (tappedCreatures.length > 0) {
          pwr = Math.max(...tappedCreatures.map((oid) => Math.max(0, powerOf(cur.state, oid))));
        } else {
          const untapped = cur.state.battlefield.find((oid) => {
            if (oid === ctx.sourceOid) return false;
            if (controllerOf(cur.state, oid) !== ctx.controller) return false;
            if (!isCreatureObject(cur.state, oid)) return false;
            const obj = tryObject(cur.state, oid);
            return obj !== undefined && !obj.tapped && powerOf(cur.state, oid) > 0;
          });
          if (untapped === undefined) return cur;
          pwr = Math.max(0, powerOf(cur.state, untapped));
          cur = tapObject(cur, untapped);
        }
      }
      if (pwr <= 0) return cur;
      cur = placeCounters(cur, ctx.sourceOid, 'charge', pwr);
      const spacecraft = tryObject(cur.state, ctx.sourceOid);
      if (
        spacecraft !== undefined &&
        effect.threshold !== undefined &&
        counterCount(spacecraft.counters, 'charge') >= effect.threshold &&
        spacecraft.card.kind === 'artifact' &&
        spacecraft.card.power !== undefined &&
        spacecraft.card.toughness !== undefined
      ) {
        cur = addTypeChange(cur, ctx.sourceOid, ctx.sourceOid, { addTypes: ['creature'] }, 'permanent');
        cur = addPtSet(
          cur,
          ctx.sourceOid,
          ctx.sourceOid,
          spacecraft.card.power,
          spacecraft.card.toughness,
          'permanent',
        );
      }
      return cur;
    }

    case 'spacecraftThresholdKeywords': {
      const spacecraft = tryObject(ctx.trace.state, ctx.sourceOid);
      if (spacecraft === undefined || counterCount(spacecraft.counters, 'charge') < th) return ctx.trace;
      let cur = ctx.trace;
      for (const kw of [effect.keyword1, effect.keyword2, effect.keyword3]) {
        if (kw !== undefined) cur = addKeywordGrant(cur, ctx.sourceOid, ctx.sourceOid, kw, 'permanent');
      }
      return cur;
    }

    case 'spacecraftThresholdTeamPump': {
      const spacecraft = tryObject(ctx.trace.state, ctx.sourceOid);
      if (spacecraft === undefined || counterCount(spacecraft.counters, 'charge') < th) return ctx.trace;
      const p = effect.powerDelta ?? 1;
      const t = effect.toughnessDelta ?? 1;
      let cur = ctx.trace;
      for (const oid of cur.state.battlefield) {
        if (effect.otherCreaturesOnly === true && oid === ctx.sourceOid) continue;
        if (controllerOf(cur.state, oid) === ctx.controller && isCreatureObject(cur.state, oid)) {
          cur = addPtMod(cur, ctx.sourceOid, oid, p, t, 'endOfTurn');
        }
      }
      return cur;
    }

    case 'spacecraftThresholdChargeMana': {
      const spacecraft = tryObject(ctx.trace.state, ctx.sourceOid);
      if (spacecraft === undefined) return ctx.trace;
      const charges = counterCount(spacecraft.counters, 'charge');
      if (charges < th) return ctx.trace;
      const color = chooseAvailableColor(ctx.trace.state, ctx.controller);
      return addManaToPool(ctx.trace, ctx.controller, ctx.sourceOid, color, charges);
    }

    case 'spacecraftEtbDamageUpToOne':
      return dealDamageToAnyTarget(ctx.trace, ctx, n);

    case 'spacecraftEtbMillReturn': {
      const milled = millCards(ctx.trace, ctx.controller, n);
      const gy = playerOf(milled.state, ctx.controller).graveyard;
      const pick = gy.find((oid) => {
        const obj = tryObject(milled.state, oid);
        return (
          obj !== undefined &&
          (obj.card.kind === 'creature' ||
            (obj.card.kind === 'artifact' && obj.card.subtypes.includes('Spacecraft')))
        );
      });
      return pick !== undefined ? moveObject(milled, pick, 'hand') : milled;
    }

    case 'spacecraftEtbRevealLands': {
      let cur = ctx.trace;
      const lib = [...playerOf(cur.state, ctx.controller).library];
      const lands: ObjectId[] = [];
      const rest: ObjectId[] = [];
      for (const oid of lib) {
        const obj = tryObject(cur.state, oid);
        if (obj?.card.kind === 'land') {
          lands.push(oid);
          if (lands.length >= n) break;
        } else {
          rest.push(oid);
        }
      }
      for (const oid of lands) {
        cur = moveObject(cur, oid, 'battlefield', { controller: ctx.controller, tapped: true });
      }
      for (const oid of rest) {
        cur = putOnLibrary(cur, oid, 'bottom');
      }
      return cur;
    }

    case 'spacecraftEtbExileTopPermanents': {
      let cur = ctx.trace;
      const top = playerOf(cur.state, ctx.controller).library.slice(0, n);
      for (const oid of top) {
        cur = moveObject(cur, oid, 'exile');
        const obj = tryObject(cur.state, oid);
        if (obj !== undefined && obj.card.kind !== 'instant' && obj.card.kind !== 'sorcery') {
          cur = moveObject(cur, oid, 'battlefield', { controller: ctx.controller });
        }
      }
      return cur;
    }

    case 'craftTransform': {
      const source = tryObject(ctx.trace.state, ctx.sourceOid);
      if (source?.zone !== 'battlefield' || !hasTransformBackFace(source.card)) return ctx.trace;
      const material = effect.craftMaterial ?? 'creature';
      const needed =
        material === 'twoCreatures' || material === 'twoArtifacts' || material === 'twoSharingCardType'
          ? 2
          : 1;
      const candidates: ObjectId[] = [];
      for (const oid of playerOf(ctx.trace.state, ctx.controller).graveyard) {
        const obj = tryObject(ctx.trace.state, oid);
        if (obj !== undefined && matchesCraftMaterial(ctx.trace.state, obj, material, ctx.sourceOid)) {
          candidates.push(oid);
        }
      }
      for (const oid of ctx.trace.state.battlefield) {
        if (controllerOf(ctx.trace.state, oid) !== ctx.controller) continue;
        const obj = tryObject(ctx.trace.state, oid);
        if (obj !== undefined && matchesCraftMaterial(ctx.trace.state, obj, material, ctx.sourceOid)) {
          candidates.push(oid);
        }
      }
      if (candidates.length < needed) return ctx.trace;
      let cur = ctx.trace;
      for (const oid of candidates.slice(0, needed)) {
        cur = moveObject(cur, oid, 'exile');
      }
      cur = moveObject(cur, ctx.sourceOid, 'exile');
      if (tryObject(cur.state, ctx.sourceOid)?.zone !== 'exile') return cur;
      return moveObject(cur, ctx.sourceOid, 'battlefield', {
        controller: source.owner,
        transformed: true,
      });
    }
  }
}

export const pareto45dPauperGlobalExecution = {
  pareto45dPauperGlobalAction: {
    recheck: 'printedMode',
    apply: applyPareto45dAction,
  },
} satisfies {
  readonly pareto45dPauperGlobalAction: EffectExecution<'pareto45dPauperGlobalAction'>;
};
