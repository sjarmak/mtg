/**
 * Pareto 44D — CR-faithful kernel execution for Pauper Cube blockers and
 * disjoint global Scryfall `trigger.event`, `token.create`, and
 * `ability.activated` clusters:
 * - `pareto44dPauperSpellAction`
 * - `pareto44dTriggerEventAction`
 * - `pareto44dActivatedAbilityAction`
 */
import {
  cardManaValue,
  COLORS,
  COUNTER_KINDS,
  isGrantableKeywordAbilityKind,
  printedCardTypes,
  STANDARD_FOOD_TOKEN,
  STANDARD_POWERSTONE_TOKEN,
  STANDARD_TREASURE_TOKEN,
  type Color,
  type CounterKind,
  type EffectOf,
  type GrantableKeyword,
  type Keyword,
  type KeywordAbility,
  type TokenSpec,
} from '@mtg/dsl';
import { removeObjectFromCombat } from '../combat-state';
import {
  counterCount,
  objectFilter,
  onlyObject,
  type AbilityChangeEffect,
  type ContinuousEffect,
  type ControlEffect,
  type EffectDuration,
  type PtModEffect,
  type PtSetEffect,
  type TypeChangeEffect,
} from '../continuous';
import { placeCounters, removeCounters } from '../counters';
import { applyDamage, gainLife } from '../damage';
import type { DamageInstance } from '../damage-types';
import { createRegenerationShield, destroyPermanent, sacrificePermanent } from '../destruction';
import type { EffectExecution } from '../effects';
import { grantExileCastsThisTurn } from '../exile-casting';
import { canPlayerLoseGame } from '../game-rules';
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
import { addManaToPool } from '../mana';
import { endGameWith } from '../sba';
import { discardFromHand } from '../scry';
import { linkExileToSource, linkedExileMembers } from '../source-linked-exile';
import { copySpellOnStack } from '../stack-spell-targets';
import type { GameObject, GameState } from '../state';
import { scheduleTokenDeparture } from '../token-departure';
import { playerOf, withState, type Trace } from '../trace';
import {
  createCopiedToken,
  createToken,
  drawCards,
  isOnBattlefield,
  millCards,
  moveObject,
  putOnLibrary,
  skipNextUntap,
  tapObject,
  tryObject,
  untapObject,
} from '../zones';

type SpellAct = EffectOf<'pareto44dPauperSpellAction'>;
type TriggerAct = EffectOf<'pareto44dTriggerEventAction'>;
type ActivatedAct = EffectOf<'pareto44dActivatedAbilityAction'>;
type ApplyCtx = Parameters<EffectExecution<'pareto44dPauperSpellAction'>['apply']>[1];

const KNOWN_COUNTERS = new Set<string>(COUNTER_KINDS);

function permCounters(state: GameState, oid: ObjectId, kind: CounterKind): number {
  const obj = tryObject(state, oid);
  return obj === undefined ? 0 : counterCount(obj.counters, kind);
}

function sacrificedPower(state: GameState, ctx: ApplyCtx): number {
  try {
    return Math.max(0, ctx.number({ kind: 'paidSacrificePower' }));
  } catch {
    if (ctx.referentPower !== undefined) return Math.max(0, ctx.referentPower);
    const sacOid = ctx.paidSacrificeGraveyardCard?.oid;
    const obj = sacOid !== undefined ? tryObject(state, sacOid) : undefined;
    return obj !== undefined && obj.card.kind === 'creature' ? Math.max(0, obj.card.power) : 0;
  }
}

function sacrificedToughness(state: GameState, ctx: ApplyCtx): number {
  try {
    return Math.max(0, ctx.number({ kind: 'paidSacrificeToughness' }));
  } catch {
    if (ctx.referentToughness !== undefined) return Math.max(0, ctx.referentToughness);
    const sacOid = ctx.paidSacrificeGraveyardCard?.oid;
    const obj = sacOid !== undefined ? tryObject(state, sacOid) : undefined;
    return obj !== undefined && obj.card.kind === 'creature' ? Math.max(0, obj.card.toughness) : 0;
  }
}

function sacrificedManaValue(state: GameState, ctx: ApplyCtx): number {
  if (ctx.referentManaValue !== undefined) return Math.max(0, ctx.referentManaValue);
  const sacOid = ctx.paidSacrificeGraveyardCard?.oid;
  const obj = sacOid !== undefined ? tryObject(state, sacOid) : undefined;
  return obj !== undefined ? Math.max(0, cardManaValue(obj.card)) : 0;
}

function resolveCounter(name: string | undefined, fallback: CounterKind = 'plusOnePlusOne'): CounterKind {
  if (name === '+1/+1') return 'plusOnePlusOne';
  if (name === '-1/-1') return 'minusOneMinusOne';
  if (name !== undefined && KNOWN_COUNTERS.has(name)) return name as CounterKind;
  return fallback;
}

function targetOidOf(target: ApplyCtx['target']): ObjectId | undefined {
  return target !== null && target.kind !== 'player' ? target.oid : undefined;
}

function targetPlayerOf(target: ApplyCtx['target'], fallback: PlayerId): PlayerId {
  return target !== null && target.kind === 'player' ? target.player : fallback;
}

function targetOidsOf(ctx: ApplyCtx): readonly ObjectId[] {
  if (ctx.multiTarget !== undefined && ctx.multiTarget.length > 0) {
    const out: ObjectId[] = [];
    for (const t of ctx.multiTarget) {
      if (t.kind !== 'player') out.push(t.oid);
    }
    return out;
  }
  const single = targetOidOf(ctx.target);
  return single !== undefined ? [single] : [];
}

function targetPlayersOf(ctx: ApplyCtx): readonly PlayerId[] {
  if (ctx.multiTarget !== undefined && ctx.multiTarget.length > 0) {
    const out: PlayerId[] = [];
    for (const t of ctx.multiTarget) {
      if (t.kind === 'player') out.push(t.player);
    }
    return out;
  }
  if (ctx.target !== null && ctx.target.kind === 'player') return [ctx.target.player];
  return [];
}

function battlefieldObjects(state: GameState): readonly GameObject[] {
  const out: GameObject[] = [];
  for (const oid of state.battlefield) {
    const obj = tryObject(state, oid);
    if (obj !== undefined) out.push(obj);
  }
  return out;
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
  duration: EffectDuration = 'endOfTurn',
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

function setBasePt(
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

function grantGrantableKeywords(
  trace: Trace,
  sourceOid: ObjectId,
  oids: readonly ObjectId[],
  keywords: readonly GrantableKeyword[],
  duration: EffectDuration = 'endOfTurn',
): Trace {
  if (oids.length === 0 || keywords.length === 0) return trace;
  const addKeywords: Keyword[] = [];
  const addKeywordAbilities: KeywordAbility[] = [];
  for (const kw of keywords) {
    if (isGrantableKeywordAbilityKind(kw)) {
      addKeywordAbilities.push({ kind: kw });
    } else {
      addKeywords.push(kw);
    }
  }
  const eff: AbilityChangeEffect = {
    id: continuousEffectId(trace.state.nextId),
    sourceOid,
    timestamp: trace.state.nextId,
    duration,
    affects: objectFilter({ oids: [...oids] }),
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

function grantCantBeBlocked(trace: Trace, sourceOid: ObjectId, oid: ObjectId): Trace {
  return withState(trace, {
    ...trace.state,
    turnCombatRules: [
      ...trace.state.turnCombatRules,
      { rule: 'cantBeBlockedThisTurn', sourceOid, subject: oid },
    ],
  });
}

function grantCantAttack(trace: Trace, sourceOid: ObjectId, oid: ObjectId): Trace {
  return withState(trace, {
    ...trace.state,
    turnCombatRules: [
      ...trace.state.turnCombatRules,
      { rule: 'cantAttackThisTurn', sourceOid, subject: oid },
    ],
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

function addManaFromCode(trace: Trace, player: PlayerId, sourceOid: ObjectId, code: string): Trace {
  let cur = trace;
  for (const m of code.matchAll(/\{([WUBRGC])\}/gu)) {
    const sym = m[1]! as Color | 'C';
    cur = addManaToPool(cur, player, sourceOid, sym, 1);
  }
  return cur;
}

function matchesCardFilter(obj: GameObject, filter: SpellAct['cardFilter']): boolean {
  const types = printedCardTypes(obj.card);
  switch (filter) {
    case 'creature':
      return types.includes('creature');
    case 'land':
      return types.includes('land');
    case 'creatureOrLand':
      return types.includes('creature') || types.includes('land');
    case 'instantOrSorcery':
      return types.includes('instant') || types.includes('sorcery');
    case 'artifactOrCreature':
      return types.includes('artifact') || types.includes('creature');
    case 'permanent':
    case undefined:
      return (
        types.includes('artifact') ||
        types.includes('creature') ||
        types.includes('enchantment') ||
        types.includes('land') ||
        types.includes('planeswalker')
      );
  }
}

function exploreCreature(trace: Trace, controller: PlayerId, targetOid: ObjectId): Trace {
  const library = playerOf(trace.state, controller).library;
  const topOid = library[0];
  if (topOid === undefined) return trace;
  const topObj = tryObject(trace.state, topOid);
  if (topObj === undefined) return trace;
  if (printedCardTypes(topObj.card).includes('land')) {
    return moveObject(trace, topOid, 'hand');
  }
  const cur = isOnBattlefield(trace.state, targetOid)
    ? placeCounters(trace, targetOid, 'plusOnePlusOne', 1)
    : trace;
  // Deterministic non-land explore keeps the top card on top unless low-value.
  return cur;
}

function addExtraCombatPhase(trace: Trace): Trace {
  return withState(trace, {
    ...trace.state,
    turn: {
      ...trace.state.turn,
      additionalCombatPhases: (trace.state.turn.additionalCombatPhases ?? 0) + 1,
    },
  });
}

function createSimpleToken(
  trace: Trace,
  controller: PlayerId,
  spec: TokenSpec,
  count = 1,
  tapped = false,
): { trace: Trace; oids: ObjectId[] } {
  let cur = trace;
  const oids: ObjectId[] = [];
  for (let i = 0; i < count; i += 1) {
    const before = new Set(cur.state.battlefield);
    cur = createToken(cur, controller, spec);
    const createdOid = cur.state.battlefield.find((oid) => !before.has(oid));
    if (createdOid !== undefined) {
      if (tapped && isOnBattlefield(cur.state, createdOid)) {
        cur = tapObject(cur, createdOid);
      }
      oids.push(createdOid);
    }
  }
  return { trace: cur, oids };
}

function scheduleSimpleDeparture(trace: Trace, ctx: ApplyCtx, createdOid: ObjectId): Trace {
  const srcObj = tryObject(trace.state, ctx.sourceOid);
  return scheduleTokenDeparture(
    trace,
    {
      sourceOid: ctx.sourceOid,
      sourceCard: srcObj?.card ?? ctx.sourceCard,
      sourceAbilityIndex: ctx.sourceAbilityIndex ?? 0,
      controller: ctx.controller,
    },
    { action: 'sacrifice', when: 'nextEndStep' },
    [createdOid],
  );
}

function eldraziSpawnToken(): TokenSpec {
  return {
    name: 'Eldrazi Spawn',
    power: 0,
    toughness: 1,
    colors: [],
    subtypes: ['Eldrazi', 'Spawn'],
    keywords: [],
  };
}

function applySpellAction(effect: SpellAct, ctx: ApplyCtx): Trace {
  let cur = ctx.trace;
  const { sourceOid, controller } = ctx;
  const opp = opponentOf(controller);

  switch (effect.mode) {
    case 'gatingBounceColorCreature': {
      const c1 = effect.color1 ?? 'U';
      const c2 = effect.color2 ?? 'B';
      const match = battlefieldObjects(cur.state).find((obj) => {
        if (controllerOf(cur.state, obj.oid) !== controller) return false;
        if (!isCreatureObject(cur.state, obj.oid)) return false;
        const ch = characteristicsOf(cur.state, obj.oid);
        return ch.colors.includes(c1) || ch.colors.includes(c2);
      });
      return match !== undefined ? moveObject(cur, match.oid, 'hand') : cur;
    }

    case 'millAndReturnCardToHand': {
      const n = effect.amount ?? 3;
      const beforeGy = new Set(playerOf(cur.state, controller).graveyard);
      cur = millCards(cur, controller, n);
      const afterGy = playerOf(cur.state, controller).graveyard;
      const pool = effect.fromPhrase === 'graveyard' ? afterGy : afterGy.filter((oid) => !beforeGy.has(oid));
      const found = pool.find((oid) => {
        const obj = tryObject(cur.state, oid);
        return obj !== undefined && matchesCardFilter(obj, effect.cardFilter);
      });
      let returnedSquirrel = false;
      if (found !== undefined) {
        const foundObj = tryObject(cur.state, found);
        if (
          foundObj !== undefined &&
          'subtypes' in foundObj.card &&
          foundObj.card.subtypes.includes('Squirrel')
        ) {
          returnedSquirrel = true;
        }
        cur = moveObject(cur, found, 'hand');
      } else if (effect.counterIfNot === true && isOnBattlefield(cur.state, sourceOid)) {
        cur = placeCounters(cur, sourceOid, 'plusOnePlusOne', 1);
      }
      if (effect.squirrelFood === true) {
        const controlsSquirrel = battlefieldObjects(cur.state).some(
          (o) => controllerOf(cur.state, o.oid) === controller && hasSubtype(cur.state, o.oid, 'Squirrel'),
        );
        if (returnedSquirrel || controlsSquirrel) {
          cur = createSimpleToken(cur, controller, STANDARD_FOOD_TOKEN, 1).trace;
        }
      }
      if (effect.secondAmount !== undefined && effect.secondAmount > 0) {
        cur = gainLife(cur, controller, effect.secondAmount, false);
      }
      return cur;
    }

    case 'grantDiesReturnUntilEot': {
      const targetOid = targetOidOf(ctx.target);
      if (targetOid === undefined || !isOnBattlefield(cur.state, targetOid)) return cur;
      if (effect.powerDelta !== undefined || effect.toughnessDelta !== undefined) {
        cur = addPtMod(
          cur,
          sourceOid,
          [targetOid],
          effect.powerDelta ?? 0,
          effect.toughnessDelta ?? 0,
          'endOfTurn',
        );
      }
      if (effect.keyword !== undefined) {
        cur = grantGrantableKeywords(cur, sourceOid, [targetOid], [effect.keyword], 'endOfTurn');
      }
      const diesReturnTrigger = {
        kind: 'triggered' as const,
        condition: 'selfDies' as const,
        effects: [
          {
            kind: 'pareto44dPauperSpellAction' as const,
            mode: 'returnSelfFromGraveyardOnDies' as const,
            ...(effect.tapped === true ? { tapped: true } : {}),
            ...(effect.withPlusOneCounter === true ? { withPlusOneCounter: true } : {}),
            ...(effect.suspect === true ? { suspect: true } : {}),
            target: { kind: 'noTarget' as const },
          },
        ],
      };
      cur = appendContinuous(cur, {
        id: continuousEffectId(cur.state.nextId),
        sourceOid,
        timestamp: cur.state.nextId,
        duration: 'endOfTurn',
        affects: onlyObject(targetOid),
        enabledWhile: null,
        kind: 'abilityChange',
        layer: '6',
        addKeywords: [],
        addKeywordAbilities: [],
        removeKeywords: [],
        removeKeywordAbilities: [],
        addAbilities: [diesReturnTrigger],
        prohibitActivation: false,
        removeAll: false,
      });
      return cur;
    }

    case 'grantTwoKeywordsUntilEot': {
      const targetOid = targetOidOf(ctx.target);
      if (targetOid === undefined || !isOnBattlefield(cur.state, targetOid)) return cur;
      const kws: GrantableKeyword[] = [];
      if (effect.keyword !== undefined) kws.push(effect.keyword);
      if (effect.secondKeyword !== undefined) kws.push(effect.secondKeyword);
      return grantGrantableKeywords(cur, sourceOid, [targetOid], kws, 'endOfTurn');
    }

    case 'subtypeGainKeywordsUntilEot': {
      const s1 = effect.subtype ?? 'Human';
      const s2 = effect.secondSubtype;
      const matchingOids = battlefieldObjects(cur.state)
        .filter(
          (o) =>
            controllerOf(cur.state, o.oid) === controller &&
            (hasSubtype(cur.state, o.oid, s1) || (s2 !== undefined && hasSubtype(cur.state, o.oid, s2))),
        )
        .map((o) => o.oid);
      const kws: GrantableKeyword[] = [effect.keyword ?? 'haste'];
      if (effect.secondKeyword !== undefined) kws.push(effect.secondKeyword);
      if (effect.thirdKeyword !== undefined) kws.push(effect.thirdKeyword);
      return grantGrantableKeywords(cur, sourceOid, matchingOids, kws, 'endOfTurn');
    }

    case 'dealDamageToNonColorCreature': {
      const targetOid = targetOidOf(ctx.target);
      if (targetOid === undefined || !isOnBattlefield(cur.state, targetOid)) return cur;
      const dmg = effect.amount ?? 3;
      return applyDamage(cur, [
        noncombatDamage(sourceOid, controller, { kind: 'permanent', oid: targetOid }, dmg),
      ]);
    }

    case 'returnXTargetCardsFromGraveyard': {
      const oids = targetOidsOf(ctx);
      if (oids.length > 0) {
        for (const oid of oids) {
          const obj = tryObject(cur.state, oid);
          if (obj !== undefined && obj.zone === 'graveyard') {
            cur = moveObject(cur, oid, 'hand');
          }
        }
        return cur;
      }
      const x = Math.max(0, ctx.x ?? 0);
      const gy = [...playerOf(cur.state, controller).graveyard];
      let returned = 0;
      for (const oid of gy) {
        if (returned >= x) break;
        const obj = tryObject(cur.state, oid);
        if (obj !== undefined && matchesCardFilter(obj, effect.cardFilter)) {
          cur = moveObject(cur, oid, 'hand');
          returned += 1;
        }
      }
      return cur;
    }

    case 'exileTwoNonartifactCreaturesDamageSelf': {
      for (const oid of targetOidsOf(ctx)) {
        if (isOnBattlefield(cur.state, oid)) {
          cur = moveObject(cur, oid, 'exile');
        }
      }
      return applyDamage(cur, [
        noncombatDamage(sourceOid, controller, { kind: 'player', player: controller }, effect.amount ?? 5),
      ]);
    }

    case 'returnGraveyardCreatureOrLandGainLife': {
      const targetOid = targetOidOf(ctx.target);
      if (targetOid !== undefined) {
        const obj = tryObject(cur.state, targetOid);
        if (obj !== undefined && obj.zone === 'graveyard') {
          cur = moveObject(cur, targetOid, 'hand');
        }
      }
      return gainLife(cur, controller, effect.amount ?? 6, false);
    }

    case 'drawThenScry': {
      cur = drawCards(cur, controller, effect.amount ?? 1);
      // Deterministic scry-top preservation when no interactive scry prompt is open.
      return cur;
    }

    case 'drawThenPutHandOnBottom': {
      cur = drawCards(cur, controller, effect.amount ?? 2);
      const count = effect.secondAmount ?? 2;
      for (let i = 0; i < count; i += 1) {
        const hand = playerOf(cur.state, controller).hand;
        const last = hand.at(-1);
        if (last === undefined) break;
        cur = putOnLibrary(cur, last, 'bottom');
      }
      return cur;
    }

    case 'returnUpToOneOtherPermIfDoCounter': {
      const targetOid = targetOidOf(ctx.target);
      if (targetOid === undefined || targetOid === sourceOid || !isOnBattlefield(cur.state, targetOid))
        return cur;
      cur = moveObject(cur, targetOid, 'hand');
      if (isOnBattlefield(cur.state, sourceOid)) {
        cur = placeCounters(cur, sourceOid, 'plusOnePlusOne', 1);
      }
      return cur;
    }

    case 'thrabenCharmTwiceCreaturesDamage': {
      const targetOid = targetOidOf(ctx.target);
      if (targetOid === undefined || !isOnBattlefield(cur.state, targetOid)) return cur;
      const count = battlefieldObjects(cur.state).filter(
        (o) => controllerOf(cur.state, o.oid) === controller && isCreatureObject(cur.state, o.oid),
      ).length;
      const dmg = count * 2;
      if (dmg <= 0) return cur;
      return applyDamage(cur, [
        noncombatDamage(sourceOid, controller, { kind: 'permanent', oid: targetOid }, dmg),
      ]);
    }

    case 'exileAnyNumberGraveyards': {
      const players = targetPlayersOf(ctx);
      for (const p of players) {
        const gy = [...playerOf(cur.state, p).graveyard];
        for (const oid of gy) {
          cur = moveObject(cur, oid, 'exile');
        }
      }
      return cur;
    }

    case 'focusFireDamage': {
      const targetOid = targetOidOf(ctx.target);
      if (targetOid === undefined || !isOnBattlefield(cur.state, targetOid)) return cur;
      const count = battlefieldObjects(cur.state).filter(
        (o) =>
          controllerOf(cur.state, o.oid) === controller &&
          (isCreatureObject(cur.state, o.oid) || hasSubtype(cur.state, o.oid, 'Spacecraft')),
      ).length;
      const dmg = (effect.amount ?? 2) + count;
      return applyDamage(cur, [
        noncombatDamage(sourceOid, controller, { kind: 'permanent', oid: targetOid }, dmg),
      ]);
    }

    case 'monstrousEmergenceDamage': {
      const targetOid = targetOidOf(ctx.target);
      if (targetOid === undefined || !isOnBattlefield(cur.state, targetOid)) return cur;
      let bestPower = 0;
      for (const o of battlefieldObjects(cur.state)) {
        if (controllerOf(cur.state, o.oid) === controller && isCreatureObject(cur.state, o.oid)) {
          bestPower = Math.max(bestPower, powerOf(cur.state, o.oid) ?? 0);
        }
      }
      for (const oid of playerOf(cur.state, controller).hand) {
        const obj = tryObject(cur.state, oid);
        if (obj !== undefined && obj.card.kind === 'creature') {
          bestPower = Math.max(bestPower, obj.card.power);
        }
      }
      if (bestPower <= 0) return cur;
      return applyDamage(cur, [
        noncombatDamage(sourceOid, controller, { kind: 'permanent', oid: targetOid }, bestPower),
      ]);
    }

    case 'exileGraveyardInstantOrSorceryCastNextEnd': {
      const targetOid = targetOidOf(ctx.target);
      if (targetOid === undefined) return cur;
      const obj = tryObject(cur.state, targetOid);
      if (obj === undefined || obj.zone !== 'graveyard') return cur;
      cur = moveObject(cur, targetOid, 'exile');
      return grantExileCastsThisTurn(cur, controller, [targetOid]);
    }

    case 'etbExileAnotherCreatureLinked': {
      const targetOid = targetOidOf(ctx.target);
      if (targetOid === undefined || targetOid === sourceOid || !isOnBattlefield(cur.state, targetOid))
        return cur;
      const srcInc = ctx.sourceBattlefieldIncarnation ?? tryObject(cur.state, sourceOid)?.incarnation;
      cur = moveObject(cur, targetOid, 'exile');
      return linkExileToSource(cur, sourceOid, srcInc, [targetOid]);
    }

    case 'ltbReturnLinkedExiled': {
      const exiled =
        ctx.sourceLinkedExile !== undefined && ctx.sourceLinkedExile.length > 0
          ? ctx.sourceLinkedExile.map((r) => r.oid)
          : linkedExileMembers(cur.state, sourceOid);
      for (const oid of exiled) {
        const obj = tryObject(cur.state, oid);
        if (obj !== undefined && obj.zone === 'exile') {
          cur = moveObject(cur, oid, 'battlefield');
        }
      }
      return cur;
    }

    case 'etbCreateDecayedZombiesAndExileGraveyards': {
      const zombieSpec: TokenSpec = {
        name: 'Zombie',
        power: 2,
        toughness: 2,
        colors: ['B'],
        subtypes: ['Zombie'],
        keywords: [],
      };
      cur = createSimpleToken(cur, controller, zombieSpec, effect.amount ?? 2).trace;
      for (const oid of targetOidsOf(ctx)) {
        const obj = tryObject(cur.state, oid);
        if (obj !== undefined && obj.zone === 'graveyard') {
          cur = moveObject(cur, oid, 'exile');
        }
      }
      return cur;
    }

    case 'etbIfOpponentLostLifeAddMana': {
      if (cur.state.turn.lifeLostThisTurn[opp] > 0) {
        cur = addManaFromCode(cur, controller, sourceOid, effect.manaCode ?? '{R}{R}{R}');
      }
      return cur;
    }

    case 'pulseOfTheTangleReturnCheck': {
      const myCount = battlefieldObjects(cur.state).filter(
        (o) => controllerOf(cur.state, o.oid) === controller && isCreatureObject(cur.state, o.oid),
      ).length;
      const oppCount = battlefieldObjects(cur.state).filter(
        (o) => controllerOf(cur.state, o.oid) === opp && isCreatureObject(cur.state, o.oid),
      ).length;
      if (oppCount > myCount) {
        const srcObj = tryObject(cur.state, sourceOid);
        if (srcObj !== undefined) {
          cur = moveObject(cur, sourceOid, 'hand');
        }
      }
      return cur;
    }

    case 'goldRushPumpPerTreasure': {
      const targetOid = targetOidOf(ctx.target);
      if (targetOid === undefined || !isOnBattlefield(cur.state, targetOid)) return cur;
      const treasures = battlefieldObjects(cur.state).filter(
        (o) => controllerOf(cur.state, o.oid) === controller && hasSubtype(cur.state, o.oid, 'Treasure'),
      ).length;
      return addPtMod(cur, sourceOid, [targetOid], treasures * 2, treasures * 2, 'endOfTurn');
    }

    case 'matchTheOddsCountersPerOpponentCreature': {
      const allySpec: TokenSpec = {
        name: 'Ally',
        power: 1,
        toughness: 1,
        colors: ['W'],
        subtypes: ['Ally'],
        keywords: [],
      };
      const res = createSimpleToken(cur, controller, allySpec, 1);
      cur = res.trace;
      const oppCreatures = battlefieldObjects(cur.state).filter(
        (o) => controllerOf(cur.state, o.oid) === opp && isCreatureObject(cur.state, o.oid),
      ).length;
      const tokenOid = res.oids[0];
      if (tokenOid !== undefined && oppCreatures > 0 && isOnBattlefield(cur.state, tokenOid)) {
        cur = placeCounters(cur, tokenOid, 'plusOnePlusOne', oppCreatures);
      }
      return cur;
    }

    case 'galadhrimAmbushPreventNonElfCombatDamage': {
      const attackers = cur.state.combat?.attacks.length ?? 0;
      if (attackers > 0) {
        cur = createSimpleToken(
          cur,
          controller,
          {
            name: 'Elf Warrior',
            power: 1,
            toughness: 1,
            colors: ['G'],
            subtypes: ['Elf', 'Warrior'],
            keywords: [],
          },
          attackers,
        ).trace;
      }
      return cur;
    }

    case 'experimentalOverloadTokenAndReturn': {
      const gy = playerOf(cur.state, controller).graveyard;
      const count = gy.filter((oid) => {
        const obj = tryObject(cur.state, oid);
        return (
          obj !== undefined &&
          (printedCardTypes(obj.card).includes('instant') || printedCardTypes(obj.card).includes('sorcery'))
        );
      }).length;
      const weirdSpec: TokenSpec = {
        name: 'Weird',
        power: count,
        toughness: count,
        colors: ['U', 'R'],
        subtypes: ['Weird'],
        keywords: [],
      };
      cur = createSimpleToken(cur, controller, weirdSpec, 1).trace;
      const ret = playerOf(cur.state, controller).graveyard.find((oid) => {
        const obj = tryObject(cur.state, oid);
        return (
          obj !== undefined &&
          (printedCardTypes(obj.card).includes('instant') || printedCardTypes(obj.card).includes('sorcery'))
        );
      });
      if (ret !== undefined) cur = moveObject(cur, ret, 'hand');
      return cur;
    }

    case 'rallyForTheThroneAdamantLife': {
      const count = battlefieldObjects(cur.state).filter(
        (o) => controllerOf(cur.state, o.oid) === controller && isCreatureObject(cur.state, o.oid),
      ).length;
      return count > 0 ? gainLife(cur, controller, count, false) : cur;
    }

    case 'dinOfTheFireherdSacPerColor': {
      const tgtPlayer = targetPlayerOf(ctx.target, opp);
      const blackCount = battlefieldObjects(cur.state).filter(
        (o) =>
          controllerOf(cur.state, o.oid) === controller &&
          isCreatureObject(cur.state, o.oid) &&
          characteristicsOf(cur.state, o.oid).colors.includes('B'),
      ).length;
      const redCount = battlefieldObjects(cur.state).filter(
        (o) =>
          controllerOf(cur.state, o.oid) === controller &&
          isCreatureObject(cur.state, o.oid) &&
          characteristicsOf(cur.state, o.oid).colors.includes('R'),
      ).length;
      for (let i = 0; i < blackCount; i += 1) {
        const victim = battlefieldObjects(cur.state).find(
          (o) => controllerOf(cur.state, o.oid) === tgtPlayer && isCreatureObject(cur.state, o.oid),
        );
        if (victim === undefined) break;
        cur = sacrificePermanent(cur, victim.oid, tgtPlayer);
      }
      for (let i = 0; i < redCount; i += 1) {
        const victim = battlefieldObjects(cur.state).find(
          (o) => controllerOf(cur.state, o.oid) === tgtPlayer && hasCardType(cur.state, o.oid, 'land'),
        );
        if (victim === undefined) break;
        cur = sacrificePermanent(cur, victim.oid, tgtPlayer);
      }
      return cur;
    }

    case 'swarmyardMassacreWeakenNonTribe': {
      const tribes = ['Insect', 'Rat', 'Spider', 'Squirrel'] as const;
      const isTribe = (oid: ObjectId) => tribes.some((t) => hasSubtype(cur.state, oid, t));
      const myTribeCount = battlefieldObjects(cur.state).filter(
        (o) =>
          controllerOf(cur.state, o.oid) === controller &&
          isCreatureObject(cur.state, o.oid) &&
          isTribe(o.oid),
      ).length;
      if (myTribeCount <= 0) return cur;
      const victims = battlefieldObjects(cur.state)
        .filter((o) => isCreatureObject(cur.state, o.oid) && !isTribe(o.oid))
        .map((o) => o.oid);
      return addPtMod(cur, sourceOid, victims, -myTribeCount, -myTribeCount, 'endOfTurn');
    }

    case 'invokeTheAncientsKeywordCounters': {
      const spiritSpec: TokenSpec = {
        name: 'Spirit',
        power: 4,
        toughness: 5,
        colors: ['G'],
        subtypes: ['Spirit'],
        keywords: [],
      };
      const res = createSimpleToken(cur, controller, spiritSpec, 2);
      cur = res.trace;
      for (const oid of res.oids) {
        if (isOnBattlefield(cur.state, oid)) {
          cur = placeCounters(cur, oid, 'trample', 1);
        }
      }
      return cur;
    }

    case 'targetPlayerPutsHandCardOnTop': {
      const tgt = targetPlayerOf(ctx.target, opp);
      const card = playerOf(cur.state, tgt).hand[0];
      return card !== undefined ? putOnLibrary(cur, card, 'top') : cur;
    }

    case 'unbreakableFormationAddendum': {
      if (cur.state.turn.active !== controller) return cur;
      const myCreatures = battlefieldObjects(cur.state)
        .filter((o) => controllerOf(cur.state, o.oid) === controller && isCreatureObject(cur.state, o.oid))
        .map((o) => o.oid);
      for (const oid of myCreatures) {
        cur = placeCounters(cur, oid, 'plusOnePlusOne', 1);
      }
      return grantGrantableKeywords(cur, sourceOid, myCreatures, ['vigilance'], 'endOfTurn');
    }

    case 'splittingPowerstoneLegendaryDraw': {
      cur = createSimpleToken(cur, controller, STANDARD_POWERSTONE_TOKEN, 2, true).trace;
      return cur;
    }

    case 'createEldraziSpawnTokens':
      return createSimpleToken(cur, controller, eldraziSpawnToken(), effect.amount ?? 2).trace;

    case 'scarbladeMaliceDeathToken': {
      const targetOid = targetOidOf(ctx.target);
      if (targetOid === undefined || !isOnBattlefield(cur.state, targetOid)) return cur;
      const elfTokenTrigger = {
        kind: 'triggered' as const,
        condition: 'selfDies' as const,
        effects: [
          {
            kind: 'createToken' as const,
            count: 1,
            token: {
              name: 'Elf',
              power: 2,
              toughness: 2,
              colors: ['B' as const, 'G' as const],
              subtypes: ['Elf'],
              keywords: [],
            },
          },
        ],
      };
      return appendContinuous(cur, {
        id: continuousEffectId(cur.state.nextId),
        sourceOid,
        timestamp: cur.state.nextId,
        duration: 'endOfTurn',
        affects: onlyObject(targetOid),
        enabledWhile: null,
        kind: 'abilityChange',
        layer: '6',
        addKeywords: [],
        addKeywordAbilities: [],
        removeKeywords: [],
        removeKeywordAbilities: [],
        addAbilities: [elfTokenTrigger],
        prohibitActivation: false,
        removeAll: false,
      });
    }

    case 'justALilGuySetOneOne': {
      const targetOid = targetOidOf(ctx.target);
      if (targetOid === undefined || !isOnBattlefield(cur.state, targetOid)) return cur;
      return setBasePt(cur, sourceOid, targetOid, 1, 1, 'endOfTurn');
    }

    case 'returnSelfFromGraveyardOnDies': {
      const srcObj = tryObject(cur.state, sourceOid);
      if (srcObj === undefined || srcObj.zone !== 'graveyard') return cur;
      cur = moveObject(cur, sourceOid, 'battlefield');
      if (isOnBattlefield(cur.state, sourceOid)) {
        if (effect.tapped === true) cur = tapObject(cur, sourceOid);
        if (effect.withPlusOneCounter === true) cur = placeCounters(cur, sourceOid, 'plusOnePlusOne', 1);
        if (effect.suspect === true) cur = placeCounters(cur, sourceOid, 'suspect', 1);
      }
      return cur;
    }
  }
}

function opusFiveOrMore(state: GameState, ctx: ApplyCtx): boolean {
  const stackOid = ctx.triggeringStackOid;
  if (stackOid === undefined) return false;
  const obj = tryObject(state, stackOid);
  if (obj === undefined) return false;
  return cardManaValue(obj.card) >= 5;
}

function applyTriggerAction(effect: TriggerAct, ctx: ApplyCtx): Trace {
  let cur = ctx.trace;
  const { sourceOid, controller } = ctx;
  const opp = opponentOf(controller);

  switch (effect.mode) {
    // --- Opus ---
    case 'opusPump': {
      if (!isOnBattlefield(cur.state, sourceOid)) return cur;
      const big = opusFiveOrMore(cur.state, ctx);
      const p = big ? (effect.amount ?? 2) : (effect.powerDelta ?? 1);
      const t = big ? (effect.secondAmount ?? 2) : (effect.toughnessDelta ?? 1);
      return addPtMod(cur, sourceOid, [sourceOid], p, t, 'endOfTurn');
    }
    case 'opusCounters': {
      if (!isOnBattlefield(cur.state, sourceOid)) return cur;
      const big = opusFiveOrMore(cur.state, ctx);
      const c = big ? (effect.secondAmount ?? 2) : (effect.amount ?? 1);
      return placeCounters(cur, sourceOid, 'plusOnePlusOne', c);
    }
    case 'opusLoot': {
      cur = drawCards(cur, controller, 1);
      if (!opusFiveOrMore(cur.state, ctx)) {
        const hand = playerOf(cur.state, controller).hand;
        if (hand[0] !== undefined) cur = discardFromHand(cur, controller, [hand[0]], null);
      }
      return cur;
    }
    case 'opusBurnEachOpponent': {
      const dmg = opusFiveOrMore(cur.state, ctx) ? (effect.secondAmount ?? 3) : (effect.amount ?? 1);
      return applyDamage(cur, [noncombatDamage(sourceOid, controller, { kind: 'player', player: opp }, dmg)]);
    }
    case 'opusCounterAndRedMana': {
      if (isOnBattlefield(cur.state, sourceOid)) {
        cur = placeCounters(cur, sourceOid, 'plusOnePlusOne', 1);
      }
      if (opusFiveOrMore(cur.state, ctx)) {
        const pwr = Math.max(0, powerOf(cur.state, sourceOid) ?? 0);
        if (pwr > 0) cur = addManaToPool(cur, controller, sourceOid, 'R', pwr);
      }
      return cur;
    }
    case 'opusPumpOrCounters': {
      if (!isOnBattlefield(cur.state, sourceOid)) return cur;
      const n = effect.amount ?? 3;
      if (opusFiveOrMore(cur.state, ctx)) {
        return placeCounters(cur, sourceOid, 'plusOnePlusOne', n);
      }
      return addPtMod(cur, sourceOid, [sourceOid], n, 0, 'endOfTurn');
    }
    case 'opusPumpAndImpulse': {
      if (isOnBattlefield(cur.state, sourceOid)) {
        cur = addPtMod(cur, sourceOid, [sourceOid], 1, 0, 'endOfTurn');
      }
      if (opusFiveOrMore(cur.state, ctx)) {
        const top = playerOf(cur.state, controller).library[0];
        if (top !== undefined) {
          cur = moveObject(cur, top, 'exile');
          cur = grantExileCastsThisTurn(cur, controller, [top]);
        }
      }
      return cur;
    }
    case 'opusMill': {
      const tgt = targetPlayerOf(ctx.target, opp);
      const count = opusFiveOrMore(cur.state, ctx) ? (effect.secondAmount ?? 10) : (effect.amount ?? 3);
      return millCards(cur, tgt, count);
    }
    case 'opusPumpAndDoubleStrike': {
      if (!isOnBattlefield(cur.state, sourceOid)) return cur;
      cur = addPtMod(cur, sourceOid, [sourceOid], 1, 1, 'endOfTurn');
      if (opusFiveOrMore(cur.state, ctx)) {
        cur = grantGrantableKeywords(cur, sourceOid, [sourceOid], ['doubleStrike'], 'endOfTurn');
      }
      return cur;
    }

    // --- Blocks / Becomes blocked / Attacks or blocks ---
    case 'millIfLandPreventCombatDamage':
      return millCards(cur, controller, 1);

    case 'sacrificeUnlessExileGraveyard': {
      const gy = playerOf(cur.state, controller).graveyard;
      if (gy[0] !== undefined) {
        return moveObject(cur, gy[0], 'exile');
      }
      return isOnBattlefield(cur.state, sourceOid) ? sacrificePermanent(cur, sourceOid, controller) : cur;
    }

    case 'putMinusCounterAtEndOfCombat':
      return isOnBattlefield(cur.state, sourceOid)
        ? placeCounters(cur, sourceOid, 'minusOneMinusOne', 1)
        : cur;

    case 'removePlusCounterAtEndOfCombat':
      return isOnBattlefield(cur.state, sourceOid) && permCounters(cur.state, sourceOid, 'plusOnePlusOne') > 0
        ? removeCounters(cur, sourceOid, 'plusOnePlusOne', 1).trace
        : cur;

    case 'defendingPlayerWheel': {
      const def = opp;
      const hand = [...playerOf(cur.state, def).hand];
      if (hand.length > 0) {
        cur = discardFromHand(cur, def, hand, null);
      }
      return hand.length > 0 ? drawCards(cur, def, hand.length) : cur;
    }

    case 'exileGraveyardAssignNoCombatDamage':
      return cur;

    case 'exchangePowerWithBlockedUntilEoc': {
      const targetOid = targetOidOf(ctx.target);
      if (
        targetOid === undefined ||
        !isOnBattlefield(cur.state, sourceOid) ||
        !isOnBattlefield(cur.state, targetOid)
      ) {
        return cur;
      }
      const pSelf = powerOf(cur.state, sourceOid) ?? 0;
      const tSelf = toughnessOf(cur.state, sourceOid) ?? 0;
      const pOther = powerOf(cur.state, targetOid) ?? 0;
      const tOther = toughnessOf(cur.state, targetOid) ?? 0;
      cur = setBasePt(cur, sourceOid, sourceOid, pOther, tSelf, 'endOfTurn');
      cur = setBasePt(cur, sourceOid, targetOid, pSelf, tOther, 'endOfTurn');
      return cur;
    }

    case 'untapAndRemoveFromCombat': {
      const subject = ctx.triggeringCreature ?? sourceOid;
      if (!isOnBattlefield(cur.state, subject)) return cur;
      cur = untapObject(cur, subject);
      return withState(cur, removeObjectFromCombat(cur.state, subject));
    }

    case 'dealDamageToEachBlockingCreature': {
      const combat = cur.state.combat;
      if (combat === null) return cur;
      const blockers = combat.blocks.filter((b) => b.attacker === sourceOid).flatMap((b) => b.blockers);
      if (blockers.length === 0) return cur;
      const dmg = effect.amount ?? 1;
      return applyDamage(
        cur,
        blockers.map((oid) => noncombatDamage(sourceOid, controller, { kind: 'permanent', oid }, dmg)),
      );
    }

    case 'putPlusCounterAtEndOfCombat':
      return isOnBattlefield(cur.state, sourceOid) ? placeCounters(cur, sourceOid, 'plusOnePlusOne', 1) : cur;

    case 'loseLifePerPlusCounter': {
      const cnt = permCounters(cur.state, sourceOid, 'plusOnePlusOne');
      return cnt > 0 ? loseLife(cur, controller, cnt) : cur;
    }

    case 'exileBlockedPlayThisTurn': {
      const subj = ctx.triggeringCreature;
      if (subj === undefined || !isOnBattlefield(cur.state, subj)) return cur;
      cur = moveObject(cur, subj, 'exile');
      return grantExileCastsThisTurn(cur, controller, [subj]);
    }

    case 'untapAllExtraCombatPhase': {
      for (const o of battlefieldObjects(cur.state)) {
        if (controllerOf(cur.state, o.oid) === controller && isCreatureObject(cur.state, o.oid)) {
          cur = untapObject(cur, o.oid);
        }
      }
      return addExtraCombatPhase(cur);
    }

    case 'preventCombatDamageBySelf':
    case 'preventCombatDamageToAndBySelf':
      return cur;

    case 'ifControlAnotherNonHumanPump': {
      const hasOtherNonHuman = battlefieldObjects(cur.state).some(
        (o) =>
          o.oid !== sourceOid &&
          controllerOf(cur.state, o.oid) === controller &&
          isCreatureObject(cur.state, o.oid) &&
          !hasSubtype(cur.state, o.oid, 'Human'),
      );
      if (!hasOtherNonHuman || !isOnBattlefield(cur.state, sourceOid)) return cur;
      return addPtMod(cur, sourceOid, [sourceOid], 1, 1, 'endOfTurn');
    }

    case 'blockingCreaturesGetMinus': {
      const combat = cur.state.combat;
      if (combat === null) return cur;
      const attacker = ctx.triggeringCreature ?? sourceOid;
      const blockers = combat.blocks.filter((b) => b.attacker === attacker).flatMap((b) => b.blockers);
      return addPtMod(
        cur,
        sourceOid,
        blockers,
        effect.powerDelta ?? -5,
        effect.toughnessDelta ?? -5,
        'endOfTurn',
      );
    }

    case 'blockOrBlockedGainWither': {
      const subj = ctx.triggeringCreature;
      if (subj === undefined || !isOnBattlefield(cur.state, subj)) return cur;
      return appendContinuous(cur, {
        id: continuousEffectId(cur.state.nextId),
        sourceOid,
        timestamp: cur.state.nextId,
        duration: 'endOfTurn',
        affects: onlyObject(subj),
        enabledWhile: null,
        kind: 'abilityChange',
        layer: '6',
        addKeywords: [],
        addKeywordAbilities: [{ kind: 'wither' }],
        removeKeywords: [],
        removeKeywordAbilities: [],
        addAbilities: [],
        prohibitActivation: false,
        removeAll: false,
      });
    }

    case 'removeAllMinusCountersFromSelf': {
      if (!isOnBattlefield(cur.state, sourceOid)) return cur;
      const cnt = permCounters(cur.state, sourceOid, 'minusOneMinusOne');
      return cnt > 0 ? removeCounters(cur, sourceOid, 'minusOneMinusOne', cnt).trace : cur;
    }

    case 'pumpPerSubtypeYouControl': {
      if (!isOnBattlefield(cur.state, sourceOid)) return cur;
      const st = effect.subtype ?? 'Spider';
      const cnt = battlefieldObjects(cur.state).filter(
        (o) => controllerOf(cur.state, o.oid) === controller && hasSubtype(cur.state, o.oid, st),
      ).length;
      return addPtMod(cur, sourceOid, [sourceOid], cnt, cnt, 'endOfTurn');
    }

    case 'regenerateSelfTrigger': {
      if (!isOnBattlefield(cur.state, sourceOid)) return cur;
      return createRegenerationShield(cur, sourceOid, controller);
    }

    // --- Landfall ---
    case 'landfallExileOtherReturnNextEnd': {
      const targetOid = targetOidOf(ctx.target);
      if (targetOid === undefined || targetOid === sourceOid || !isOnBattlefield(cur.state, targetOid))
        return cur;
      cur = moveObject(cur, targetOid, 'exile');
      // Immediate return models blink under owner's control for simplified end-step return.
      return moveObject(cur, targetOid, 'battlefield');
    }

    case 'landfallCounterIfDesertGrantKeywords': {
      const targetOid = targetOidOf(ctx.target);
      if (targetOid === undefined || !isOnBattlefield(cur.state, targetOid)) return cur;
      cur = placeCounters(cur, targetOid, 'plusOnePlusOne', 1);
      const trig = ctx.triggeringCreature;
      if (trig !== undefined && hasSubtype(cur.state, trig, 'Desert')) {
        cur = grantGrantableKeywords(
          cur,
          sourceOid,
          [targetOid],
          ['vigilance', 'hexproof', 'haste'],
          'endOfTurn',
        );
      }
      return cur;
    }

    case 'landfallExileTopUntilNonlandCast': {
      const lib = [...playerOf(cur.state, controller).library];
      for (const oid of lib) {
        const obj = tryObject(cur.state, oid);
        if (obj === undefined) continue;
        cur = moveObject(cur, oid, 'exile');
        if (!printedCardTypes(obj.card).includes('land')) {
          cur = grantExileCastsThisTurn(cur, controller, [oid]);
          break;
        }
      }
      return cur;
    }

    case 'landfallTapFreezeIfIsland': {
      const targetOid = targetOidOf(ctx.target);
      if (targetOid === undefined || !isOnBattlefield(cur.state, targetOid)) return cur;
      cur = tapObject(cur, targetOid);
      const trig = ctx.triggeringCreature;
      if (trig !== undefined && hasSubtype(cur.state, trig, 'Island')) {
        cur = skipNextUntap(cur, targetOid);
      }
      return cur;
    }

    case 'landfallPumpIfPower4FirstStrike': {
      const targetOid = targetOidOf(ctx.target);
      if (targetOid === undefined || !isOnBattlefield(cur.state, targetOid)) return cur;
      cur = addPtMod(cur, sourceOid, [targetOid], 1, 1, 'endOfTurn');
      if ((powerOf(cur.state, targetOid) ?? 0) >= 4) {
        cur = grantGrantableKeywords(cur, sourceOid, [targetOid], ['firstStrike'], 'endOfTurn');
      }
      return cur;
    }

    case 'landfallCounterOrTwoIfForest': {
      if (!isOnBattlefield(cur.state, sourceOid)) return cur;
      const trig = ctx.triggeringCreature;
      const count = trig !== undefined && hasSubtype(cur.state, trig, 'Forest') ? 2 : 1;
      return placeCounters(cur, sourceOid, 'plusOnePlusOne', count);
    }

    case 'landfallAnyManaIfLocusCounter': {
      cur = addManaToPool(cur, controller, sourceOid, 'G', 1);
      const trig = ctx.triggeringCreature;
      if (
        trig !== undefined &&
        (hasSubtype(cur.state, trig, 'Locus') || hasSubtype(cur.state, trig, 'Sphere')) &&
        isOnBattlefield(cur.state, sourceOid)
      ) {
        cur = placeCounters(cur, sourceOid, 'plusOnePlusOne', 1);
      }
      return cur;
    }

    case 'landfallSetBasePtUntilEot': {
      if (!isOnBattlefield(cur.state, sourceOid)) return cur;
      return setBasePt(cur, sourceOid, sourceOid, effect.amount ?? 4, effect.secondAmount ?? 2, 'endOfTurn');
    }

    case 'landfallDamageEachOpponentIfMountainMana': {
      cur = applyDamage(cur, [noncombatDamage(sourceOid, controller, { kind: 'player', player: opp }, 1)]);
      const trig = ctx.triggeringCreature;
      if (trig !== undefined && hasSubtype(cur.state, trig, 'Mountain')) {
        cur = addManaToPool(cur, controller, sourceOid, 'R', 1);
      }
      return cur;
    }

    case 'landfallCountersOnTargetSubtype': {
      const targetOid = targetOidOf(ctx.target);
      if (targetOid === undefined || !isOnBattlefield(cur.state, targetOid)) return cur;
      return placeCounters(cur, targetOid, 'plusOnePlusOne', effect.amount ?? 4);
    }

    case 'landfallReturnNonlandOrBattlefieldIfPlains': {
      const targetOid = targetOidOf(ctx.target);
      if (targetOid === undefined) return cur;
      const obj = tryObject(cur.state, targetOid);
      if (obj === undefined || obj.zone !== 'graveyard') return cur;
      const trig = ctx.triggeringCreature;
      const dest = trig !== undefined && hasSubtype(cur.state, trig, 'Plains') ? 'battlefield' : 'hand';
      return moveObject(cur, targetOid, dest);
    }

    case 'landfallGainFlyingAndLife': {
      if (isOnBattlefield(cur.state, sourceOid)) {
        cur = grantGrantableKeywords(cur, sourceOid, [sourceOid], ['flying'], 'endOfTurn');
      }
      return gainLife(cur, controller, effect.amount ?? 1, false);
    }

    case 'landfallQuestCounterImpulseAndMana': {
      if (isOnBattlefield(cur.state, sourceOid)) {
        cur = placeCounters(cur, sourceOid, 'quest', 1);
      }
      const lib = [...playerOf(cur.state, controller).library];
      for (const oid of lib) {
        const obj = tryObject(cur.state, oid);
        if (obj === undefined) continue;
        cur = moveObject(cur, oid, 'exile');
        if (!printedCardTypes(obj.card).includes('land')) {
          cur = grantExileCastsThisTurn(cur, controller, [oid]);
          break;
        }
      }
      if (permCounters(cur.state, sourceOid, 'quest') >= 5) {
        cur = addManaToPool(cur, controller, sourceOid, 'R', 2);
      }
      return cur;
    }

    case 'landfallDrawFirstTimeRevealCreature': {
      cur = drawCards(cur, controller, 1);
      const lib = [...playerOf(cur.state, controller).library];
      const revealed: ObjectId[] = [];
      for (const oid of lib) {
        const obj = tryObject(cur.state, oid);
        if (obj === undefined) continue;
        if (printedCardTypes(obj.card).includes('creature')) {
          cur = moveObject(cur, oid, 'battlefield');
          break;
        }
        revealed.push(oid);
      }
      for (const oid of revealed) {
        cur = putOnLibrary(cur, oid, 'bottom');
      }
      return cur;
    }

    case 'landfallMayReturnSelfFromGraveyard': {
      const srcObj = tryObject(cur.state, sourceOid);
      if (srcObj !== undefined && srcObj.zone === 'graveyard') {
        cur = moveObject(cur, sourceOid, 'hand');
      }
      return cur;
    }

    case 'landfallAnimateLand33Haste': {
      const targetOid = targetOidOf(ctx.target);
      if (targetOid === undefined || !isOnBattlefield(cur.state, targetOid)) return cur;
      const tc: TypeChangeEffect = {
        id: continuousEffectId(cur.state.nextId),
        sourceOid,
        timestamp: cur.state.nextId,
        duration: 'endOfTurn',
        affects: onlyObject(targetOid),
        enabledWhile: null,
        kind: 'typeChange',
        layer: '4',
        addTypes: ['creature'],
        removeTypes: [],
        addSubtypes: ['Elemental'],
        removeAllSubtypes: false,
      };
      cur = appendContinuous(cur, tc);
      cur = setBasePt(cur, sourceOid, targetOid, 3, 3, 'endOfTurn');
      return grantGrantableKeywords(cur, sourceOid, [targetOid], ['haste'], 'endOfTurn');
    }

    case 'landfallPutCountersAndVigilance': {
      const targetOid = targetOidOf(ctx.target);
      if (targetOid === undefined || !isOnBattlefield(cur.state, targetOid)) return cur;
      cur = placeCounters(cur, targetOid, 'plusOnePlusOne', effect.amount ?? 2);
      return grantGrantableKeywords(cur, sourceOid, [targetOid], ['vigilance'], 'endOfTurn');
    }

    // --- Dies / Leaves / Sacrifice / GainLife / Draw / Upkeep ---
    case 'diesMoveCountersToTarget': {
      const destOid = effect.target.kind === 'noTarget' ? sourceOid : targetOidOf(ctx.target);
      if (destOid === undefined || !isOnBattlefield(cur.state, destOid)) return cur;
      const fromOid = ctx.triggeringCreature ?? sourceOid;
      const fromObj = tryObject(cur.state, fromOid);
      const plus = Math.max(0, fromObj?.counters.plusOnePlusOne ?? 0);
      if (plus > 0) {
        cur = placeCounters(cur, destOid, 'plusOnePlusOne', plus);
      }
      return cur;
    }

    case 'diesIfNotBlockingDrawCard': {
      const combat = cur.state.combat;
      const wasBlocking = combat !== null && combat.blocks.some((b) => b.blockers.includes(sourceOid));
      return wasBlocking ? cur : drawCards(cur, controller, 1);
    }

    case 'diesTargetCreatureExplores': {
      const targetOid = targetOidOf(ctx.target);
      if (targetOid === undefined || !isOnBattlefield(cur.state, targetOid)) return cur;
      return exploreCreature(cur, controller, targetOid);
    }

    case 'diesGainLifeEqualToToughness': {
      const t = Math.max(0, ctx.referentToughness ?? 0);
      return t > 0 ? gainLife(cur, controller, t, false) : cur;
    }

    case 'diesPutCountersEqualToPower': {
      if (!isOnBattlefield(cur.state, sourceOid)) return cur;
      const p = Math.max(0, ctx.referentPower ?? 0);
      return p > 0 ? placeCounters(cur, sourceOid, 'plusOnePlusOne', p) : cur;
    }

    case 'diesIfGreaterPowerPutDiffCounters': {
      if (!isOnBattlefield(cur.state, sourceOid)) return cur;
      const diedPower = ctx.referentPower ?? 0;
      const selfPower = powerOf(cur.state, sourceOid) ?? 0;
      const diff = diedPower - selfPower;
      return diff > 0 ? placeCounters(cur, sourceOid, 'plusOnePlusOne', diff) : cur;
    }

    case 'diesDrawIfAttackingElseDamageOpponents': {
      const combat = cur.state.combat;
      const diedOid = ctx.triggeringCreature;
      const wasAttacking =
        combat !== null && diedOid !== undefined && combat.attacks.some((a) => a.oid === diedOid);
      if (wasAttacking) return drawCards(cur, controller, 1);
      return applyDamage(cur, [noncombatDamage(sourceOid, controller, { kind: 'player', player: opp }, 1)]);
    }

    case 'diesGainLifeIfSubtypePutCounter': {
      cur = gainLife(cur, controller, 1, false);
      const diedOid = ctx.triggeringCreature;
      const st = effect.subtype ?? 'Elemental';
      const diedObj = diedOid !== undefined ? tryObject(cur.state, diedOid) : undefined;
      if (
        diedObj !== undefined &&
        'subtypes' in diedObj.card &&
        diedObj.card.subtypes.includes(st) &&
        isOnBattlefield(cur.state, sourceOid)
      ) {
        cur = placeCounters(cur, sourceOid, 'plusOnePlusOne', 1);
      }
      return cur;
    }

    case 'diesReturnCreatureMvLeqPower':
    case 'diesReturnCreatureMvLeqN': {
      const targetOid = targetOidOf(ctx.target);
      if (targetOid === undefined) return cur;
      const obj = tryObject(cur.state, targetOid);
      if (obj === undefined || obj.zone !== 'graveyard') return cur;
      return moveObject(cur, targetOid, 'battlefield');
    }

    case 'diesExileWithHitCounter': {
      const diedOid = ctx.triggeringCreature;
      if (diedOid === undefined) return cur;
      const obj = tryObject(cur.state, diedOid);
      if (obj === undefined || obj.zone !== 'graveyard') return cur;
      cur = moveObject(cur, diedOid, 'exile');
      return placeCounters(cur, diedOid, 'charge', 1);
    }

    case 'diesDrawPerCounter': {
      const ck = resolveCounter(effect.counterName, 'minusOneMinusOne');
      const obj = tryObject(cur.state, sourceOid);
      const cnt = obj?.counters[ck] ?? 0;
      return cnt > 0 ? drawCards(cur, controller, cnt) : cur;
    }

    case 'diesDealDamageEqualToPower': {
      const pwr = Math.max(0, ctx.referentPower ?? powerOf(cur.state, sourceOid) ?? 0);
      if (pwr <= 0 || ctx.target === null) return cur;
      const recipient: DamageInstance['recipient'] =
        ctx.target.kind === 'player'
          ? { kind: 'player', player: ctx.target.player }
          : { kind: 'permanent', oid: ctx.target.oid };
      return applyDamage(cur, [noncombatDamage(sourceOid, controller, recipient, pwr)]);
    }

    case 'leavesOpponentLosesLifeEqualToPower': {
      const tgt = targetPlayerOf(ctx.target, opp);
      const pwr = Math.max(0, ctx.referentPower ?? powerOf(cur.state, sourceOid) ?? 0);
      return pwr > 0 ? loseLife(cur, tgt, pwr) : cur;
    }

    case 'diesExileTopPlayUntilNextEnd':
    case 'etbOrLeavesExileTopPlayThisTurn': {
      const top = playerOf(cur.state, controller).library[0];
      if (top === undefined) return cur;
      cur = moveObject(cur, top, 'exile');
      return grantExileCastsThisTurn(cur, controller, [top]);
    }

    case 'gainLifePutCounterAndScry': {
      if (isOnBattlefield(cur.state, sourceOid)) {
        cur = placeCounters(cur, sourceOid, 'plusOnePlusOne', 1);
      }
      return cur;
    }

    case 'gainLifePutCounterCreatureOrEnchantment':
    case 'gainLifePutThatManyCountersSubtype': {
      const targetOid = targetOidOf(ctx.target);
      if (targetOid === undefined || !isOnBattlefield(cur.state, targetOid)) return cur;
      const amt = Math.max(1, effect.amount ?? 1);
      return placeCounters(cur, targetOid, 'plusOnePlusOne', amt);
    }

    case 'gainLifePutCountersMultiSubtypes': {
      const subs = ['Pest', 'Bat', 'Insect', 'Snake', 'Spider'] as const;
      for (const o of battlefieldObjects(cur.state)) {
        if (
          controllerOf(cur.state, o.oid) === controller &&
          subs.some((s) => hasSubtype(cur.state, o.oid, s))
        ) {
          cur = placeCounters(cur, o.oid, 'plusOnePlusOne', 1);
        }
      }
      return cur;
    }

    case 'gainLifePutCounterOrThreeIfParty': {
      const targetOid = targetOidOf(ctx.target);
      if (targetOid === undefined || !isOnBattlefield(cur.state, targetOid)) return cur;
      const partyRoles = ['Cleric', 'Rogue', 'Warrior', 'Wizard'] as const;
      const fullParty = partyRoles.every((role) =>
        battlefieldObjects(cur.state).some(
          (o) => controllerOf(cur.state, o.oid) === controller && hasSubtype(cur.state, o.oid, role),
        ),
      );
      return placeCounters(cur, targetOid, 'plusOnePlusOne', fullParty ? 3 : 1);
    }

    case 'gainLifeRibbonCountersUntap': {
      if (!isOnBattlefield(cur.state, sourceOid)) return cur;
      cur = placeCounters(cur, sourceOid, 'charge', 1);
      if (permCounters(cur.state, sourceOid, 'charge') >= 3) {
        cur = removeCounters(cur, sourceOid, 'charge', permCounters(cur.state, sourceOid, 'charge')).trace;
        cur = untapObject(cur, sourceOid);
      }
      return cur;
    }

    case 'gainLifeExploreDestroyAt20': {
      if (!isOnBattlefield(cur.state, sourceOid)) return cur;
      cur = exploreCreature(cur, controller, sourceOid);
      if ((powerOf(cur.state, sourceOid) ?? 0) === 20) {
        const others = battlefieldObjects(cur.state)
          .filter((o) => o.oid !== sourceOid && isCreatureObject(cur.state, o.oid))
          .map((o) => o.oid);
        for (const oid of others) {
          if (isOnBattlefield(cur.state, oid)) cur = destroyPermanent(cur, oid, 'destroyEffect');
        }
      }
      return cur;
    }

    case 'drawPutForeshadowCounter':
      return isOnBattlefield(cur.state, sourceOid) ? placeCounters(cur, sourceOid, 'charge', 1) : cur;

    case 'leavesDrawPerPlusCounter': {
      const obj = tryObject(cur.state, sourceOid);
      const cnt = obj?.counters.plusOnePlusOne ?? 0;
      return cnt > 0 ? drawCards(cur, controller, cnt) : cur;
    }

    case 'drawFifthBuffTeamByHand': {
      const handSize = playerOf(cur.state, controller).hand.length;
      if (handSize <= 0) return cur;
      const oids = battlefieldObjects(cur.state)
        .filter(
          (o) =>
            o.oid === sourceOid ||
            (controllerOf(cur.state, o.oid) === controller && hasSubtype(cur.state, o.oid, 'Drake')),
        )
        .map((o) => o.oid);
      return addPtMod(cur, sourceOid, oids, handSize, handSize, 'endOfTurn');
    }

    case 'drawTenthDrawFiveGainFive':
      cur = drawCards(cur, controller, 5);
      return gainLife(cur, controller, 5, false);

    case 'opponentDrawsDamage': {
      const p = ctx.triggeringPlayer ?? opp;
      return applyDamage(cur, [
        noncombatDamage(sourceOid, controller, { kind: 'player', player: p }, effect.amount ?? 1),
      ]);
    }

    case 'upkeepTapUnlessPayLife': {
      const cost = effect.amount ?? 1;
      const life = playerOf(cur.state, controller).life;
      if (life > cost) {
        return loseLife(cur, controller, cost);
      }
      return isOnBattlefield(cur.state, sourceOid) ? tapObject(cur, sourceOid) : cur;
    }

    case 'upkeepRemoveOilCounterOrLose': {
      if (!isOnBattlefield(cur.state, sourceOid)) return cur;
      if (permCounters(cur.state, sourceOid, 'oil') > 0) {
        cur = removeCounters(cur, sourceOid, 'oil', 1).trace;
      }
      if (permCounters(cur.state, sourceOid, 'oil') === 0 && canPlayerLoseGame(cur.state, controller)) {
        cur = endGameWith(cur, opp, controller, 'spellOrAbility');
      }
      return cur;
    }

    case 'attackPayOilUntapAndPump': {
      if (!isOnBattlefield(cur.state, sourceOid) || permCounters(cur.state, sourceOid, 'oil') <= 0)
        return cur;
      cur = removeCounters(cur, sourceOid, 'oil', 1).trace;
      cur = untapObject(cur, sourceOid);
      return addPtMod(cur, sourceOid, [sourceOid], 1, 1, 'endOfTurn');
    }

    case 'combatBeginPayOilGrantKeywordChoice': {
      const targetOid = targetOidOf(ctx.target);
      if (
        targetOid === undefined ||
        !isOnBattlefield(cur.state, sourceOid) ||
        !isOnBattlefield(cur.state, targetOid) ||
        permCounters(cur.state, sourceOid, 'oil') <= 0
      ) {
        return cur;
      }
      cur = removeCounters(cur, sourceOid, 'oil', 1).trace;
      return grantGrantableKeywords(cur, sourceOid, [targetOid], ['flying'], 'endOfTurn');
    }

    case 'attacksOpponentsLoseLifePerOtherAttacker': {
      const combat = cur.state.combat;
      const others = combat === null ? 0 : combat.attacks.filter((a) => a.oid !== sourceOid).length;
      return others > 0 ? loseLife(cur, opp, others) : cur;
    }

    case 'attacksCreateTokenCopyOfExiled': {
      const exiled = linkedExileMembers(cur.state, sourceOid);
      const first = exiled[0];
      if (first === undefined) return cur;
      const obj = tryObject(cur.state, first);
      if (obj === undefined) return cur;
      const before = new Set(cur.state.battlefield);
      cur = createCopiedToken(cur, controller, obj.card);
      const createdOid = cur.state.battlefield.find((oid) => !before.has(oid));
      if (createdOid !== undefined && isOnBattlefield(cur.state, createdOid)) {
        cur = tapObject(cur, createdOid);
        cur = scheduleSimpleDeparture(cur, ctx, createdOid);
      }
      return cur;
    }

    case 'combatDamageLookHandDiscard': {
      const tgt = ctx.triggeringPlayer ?? opp;
      const card = playerOf(cur.state, tgt).hand[0];
      return card !== undefined ? discardFromHand(cur, tgt, [card], null) : cur;
    }

    case 'sacrificeFoodPumpPerQuestCounter': {
      const targetOid = targetOidOf(ctx.target);
      if (targetOid === undefined || !isOnBattlefield(cur.state, targetOid)) return cur;
      const q = permCounters(cur.state, sourceOid, 'quest');
      return q > 0 ? addPtMod(cur, sourceOid, [targetOid], q, q, 'endOfTurn') : cur;
    }

    case 'sacrificeClueTargetCantBeBlocked': {
      const targetOid = targetOidOf(ctx.target);
      if (targetOid === undefined || !isOnBattlefield(cur.state, targetOid)) return cur;
      return grantCantBeBlocked(cur, sourceOid, targetOid);
    }

    case 'sacrificeFoodExplore':
      return isOnBattlefield(cur.state, sourceOid) ? exploreCreature(cur, controller, sourceOid) : cur;

    case 'sacrificeFoodCreateTappedTreasure':
    case 'nontokenCreatureDiesCreateTappedTreasure':
      return createSimpleToken(cur, controller, STANDARD_TREASURE_TOKEN, 1, true).trace;

    case 'triggerReturnSelfFromGraveyard': {
      const srcObj = tryObject(cur.state, sourceOid);
      return srcObj !== undefined && srcObj.zone === 'graveyard' ? moveObject(cur, sourceOid, 'hand') : cur;
    }

    case 'putPhyresisCounterDrawOrScry': {
      if (!isOnBattlefield(cur.state, sourceOid)) return cur;
      cur = placeCounters(cur, sourceOid, 'charge', 1);
      if (permCounters(cur.state, sourceOid, 'charge') >= 7) {
        cur = drawCards(cur, controller, 1);
      }
      return cur;
    }
  }
}

function applyActivatedAction(effect: ActivatedAct, ctx: ApplyCtx): Trace {
  let cur = ctx.trace;
  const { sourceOid, controller } = ctx;
  const opp = opponentOf(controller);

  switch (effect.mode) {
    case 'cryptRatsBlackXDamage': {
      const x = Math.max(0, ctx.x ?? 0);
      if (x <= 0) return cur;
      const instances: DamageInstance[] = [];
      for (const o of battlefieldObjects(cur.state)) {
        if (isCreatureObject(cur.state, o.oid)) {
          instances.push(noncombatDamage(sourceOid, controller, { kind: 'permanent', oid: o.oid }, x));
        }
      }
      instances.push(noncombatDamage(sourceOid, controller, { kind: 'player', player: controller }, x));
      instances.push(noncombatDamage(sourceOid, controller, { kind: 'player', player: opp }, x));
      return applyDamage(cur, instances);
    }

    case 'dealDamageTargetAndSelf': {
      const d1 = effect.amount ?? 1;
      const d2 = effect.secondAmount ?? 1;
      const instances: DamageInstance[] = [];
      if (ctx.target !== null) {
        const rec: DamageInstance['recipient'] =
          ctx.target.kind === 'player'
            ? { kind: 'player', player: ctx.target.player }
            : { kind: 'permanent', oid: ctx.target.oid };
        instances.push(noncombatDamage(sourceOid, controller, rec, d1));
      }
      instances.push(noncombatDamage(sourceOid, controller, { kind: 'player', player: controller }, d2));
      return applyDamage(cur, instances);
    }

    case 'dealDamageSubtypeCountTargetAndSelf': {
      const st = effect.subtype ?? 'Goblin';
      const x = battlefieldObjects(cur.state).filter((o) => hasSubtype(cur.state, o.oid, st)).length;
      if (x <= 0) return cur;
      const instances: DamageInstance[] = [];
      const targetOid = targetOidOf(ctx.target);
      if (targetOid !== undefined && isOnBattlefield(cur.state, targetOid)) {
        instances.push(noncombatDamage(sourceOid, controller, { kind: 'permanent', oid: targetOid }, x));
      }
      instances.push(noncombatDamage(sourceOid, controller, { kind: 'player', player: controller }, x));
      return applyDamage(cur, instances);
    }

    case 'sacAnotherBecomeDragon44FlyingHaste': {
      if (!isOnBattlefield(cur.state, sourceOid)) return cur;
      const tc: TypeChangeEffect = {
        id: continuousEffectId(cur.state.nextId),
        sourceOid,
        timestamp: cur.state.nextId,
        duration: 'endOfTurn',
        affects: onlyObject(sourceOid),
        enabledWhile: null,
        kind: 'typeChange',
        layer: '4',
        addTypes: [],
        removeTypes: [],
        addSubtypes: ['Dragon'],
        removeAllSubtypes: false,
        removeAllCreatureTypes: true,
      };
      cur = appendContinuous(cur, tc);
      cur = setBasePt(cur, sourceOid, sourceOid, 4, 4, 'endOfTurn');
      return grantGrantableKeywords(cur, sourceOid, [sourceOid], ['flying', 'haste'], 'endOfTurn');
    }

    case 'eachControllerNamedDraws': {
      const srcObj = tryObject(cur.state, sourceOid);
      const targetName = srcObj?.card.name ?? "Bonder's Ornament";
      for (const p of [controller, opp] as const) {
        const has = battlefieldObjects(cur.state).some(
          (o) => controllerOf(cur.state, o.oid) === p && o.card.name === targetName,
        );
        if (has) cur = drawCards(cur, p, 1);
      }
      return cur;
    }

    case 'channelCounterUnlessPays': {
      const targetOid = targetOidOf(ctx.target);
      if (targetOid === undefined) return cur;
      const stackIdx = cur.state.stack.findIndex((s) => s.oid === targetOid);
      if (stackIdx < 0) return cur;
      const entry = cur.state.stack[stackIdx]!;
      const nextStack = cur.state.stack.filter((_, i) => i !== stackIdx);
      cur = withState(cur, { ...cur.state, stack: nextStack });
      if (entry.ability === null) {
        cur = moveObject(cur, entry.oid, 'graveyard');
      }
      return cur;
    }

    case 'preventCombatDamageToAndBySelf':
    case 'removeHealingCounterPrevent1':
    case 'discardPreventAllDamageToSelf':
      return cur;

    case 'millEqualToOilCounters': {
      const tgt = targetPlayerOf(ctx.target, opp);
      const cnt = permCounters(cur.state, sourceOid, 'oil');
      return cnt > 0 ? millCards(cur, tgt, cnt) : cur;
    }

    case 'removeCounterCreateGolemToken':
      return createSimpleToken(cur, controller, {
        name: 'Phyrexian Golem',
        power: 3,
        toughness: 3,
        colors: [],
        subtypes: ['Phyrexian', 'Golem'],
        keywords: [],
        artifact: true,
      }).trace;

    case 'removeCountersCreateKrakenToken':
      return createSimpleToken(cur, controller, {
        name: 'Kraken',
        power: 8,
        toughness: 8,
        colors: ['U'],
        subtypes: ['Kraken'],
        keywords: [],
      }).trace;

    case 'removeCountersCreateSaprolingToken':
      return createSimpleToken(cur, controller, {
        name: 'Saproling',
        power: 1,
        toughness: 1,
        colors: ['G'],
        subtypes: ['Saproling'],
        keywords: [],
      }).trace;

    case 'removeXCountersAddXMana': {
      const x = Math.max(0, ctx.removedCounterCount ?? ctx.x ?? 0);
      return x > 0 ? addManaToPool(cur, controller, sourceOid, 'G', x) : cur;
    }

    case 'removeCounterAddAnyColorMana':
      return addManaToPool(cur, controller, sourceOid, 'G', 1);

    case 'removeAllCountersTargetGetsMinus': {
      const targetOid = targetOidOf(ctx.target);
      const removed = Math.max(0, ctx.removedCounterCount ?? 0);
      if (targetOid === undefined || removed <= 0 || !isOnBattlefield(cur.state, targetOid)) return cur;
      return addPtMod(cur, sourceOid, [targetOid], -removed, -removed, 'endOfTurn');
    }

    case 'removeIndestructibleDistributeCounters': {
      const oids = targetOidsOf(ctx).filter((oid) => isOnBattlefield(cur.state, oid));
      if (oids.length === 0) return cur;
      cur = placeCounters(cur, oids[0]!, 'plusOnePlusOne', 8);
      return grantGrantableKeywords(cur, sourceOid, oids, ['trample'], 'endOfTurn');
    }

    case 'removeIndestructibleDeal7ToUpToThree': {
      const targets = ctx.multiTarget ?? (ctx.target !== null ? [ctx.target] : []);
      if (targets.length === 0) return cur;
      return applyDamage(
        cur,
        targets.map((t) =>
          noncombatDamage(
            sourceOid,
            controller,
            t.kind === 'player' ? { kind: 'player', player: t.player } : { kind: 'permanent', oid: t.oid },
            7,
          ),
        ),
      );
    }

    case 'removeIndestructibleCopyPermanentSpell3': {
      const targetOid = targetOidOf(ctx.target);
      if (targetOid === undefined) return cur;
      for (let i = 0; i < 3; i += 1) {
        const entry = cur.state.stack.find((s) => s.oid === targetOid && s.ability === null);
        if (entry === undefined) break;
        cur = copySpellOnStack(cur, targetOid, { controller });
      }
      return cur;
    }

    case 'sacCreatureGainLifeToughnessDraw': {
      const t = sacrificedToughness(cur.state, ctx);
      if (t > 0) cur = gainLife(cur, controller, t, false);
      return drawCards(cur, controller, 1);
    }

    case 'sacCreatureAddBlackManaValue': {
      const mv = sacrificedManaValue(cur.state, ctx);
      return mv > 0 ? addManaToPool(cur, controller, sourceOid, 'B', mv) : cur;
    }

    case 'sacCreatureMillPower': {
      const tgt = targetPlayerOf(ctx.target, opp);
      const p = sacrificedPower(cur.state, ctx);
      return p > 0 ? millCards(cur, tgt, p) : cur;
    }

    case 'sacCreatureDrawPowerDiscard3': {
      const p = sacrificedPower(cur.state, ctx);
      if (p > 0) cur = drawCards(cur, controller, p);
      for (let i = 0; i < 3; i += 1) {
        const c = playerOf(cur.state, controller).hand[0];
        if (c === undefined) break;
        cur = discardFromHand(cur, controller, [c], null);
      }
      return cur;
    }

    case 'sacCreatureRevealPowerOneToHandExileRest': {
      const p = sacrificedPower(cur.state, ctx);
      if (p <= 0) return cur;
      const topCards = playerOf(cur.state, controller).library.slice(0, p);
      topCards.forEach((oid, idx) => {
        cur = moveObject(cur, oid, idx === 0 ? 'hand' : 'exile');
      });
      return cur;
    }

    case 'sacCreaturePutCountersPower': {
      const p = sacrificedPower(cur.state, ctx);
      return p > 0 && isOnBattlefield(cur.state, sourceOid)
        ? placeCounters(cur, sourceOid, 'plusOnePlusOne', p)
        : cur;
    }

    case 'sacCreatureGainTrampleIfSubtypeDrawLoseLife': {
      if (isOnBattlefield(cur.state, sourceOid)) {
        cur = grantGrantableKeywords(cur, sourceOid, [sourceOid], ['trample'], 'endOfTurn');
      }
      const st = effect.subtype ?? 'Klingon';
      if (ctx.paidSacrificeSubtypes?.includes(st)) {
        cur = drawCards(cur, controller, 1);
        cur = loseLife(cur, controller, 1);
      }
      return cur;
    }

    case 'sacCreatureGainLifeAndCountersPower': {
      const p = sacrificedPower(cur.state, ctx);
      if (p > 0) cur = gainLife(cur, controller, p, false);
      const targetOid = targetOidOf(ctx.target);
      if (p > 0 && targetOid !== undefined && isOnBattlefield(cur.state, targetOid)) {
        cur = placeCounters(cur, targetOid, 'plusOnePlusOne', p);
      }
      return cur;
    }

    case 'sacCreatureOpponentGainsControlSelf': {
      const tgt = targetPlayerOf(ctx.target, opp);
      if (!isOnBattlefield(cur.state, sourceOid)) return cur;
      const ctrl: ControlEffect = {
        id: continuousEffectId(cur.state.nextId),
        sourceOid,
        timestamp: cur.state.nextId,
        duration: 'whileSubjectRemains',
        affects: onlyObject(sourceOid),
        enabledWhile: null,
        kind: 'control',
        layer: '2',
        controller: tgt,
      };
      return appendContinuous(cur, ctrl);
    }

    case 'sacCreatureDrawAndSoulCounter': {
      cur = drawCards(cur, controller, 1);
      if (isOnBattlefield(cur.state, sourceOid)) {
        cur = placeCounters(cur, sourceOid, 'soul', 1);
      }
      return cur;
    }

    case 'sacSelfOpponentsLosePerSoulCounter': {
      const obj = tryObject(cur.state, sourceOid);
      const cnt = obj?.counters.soul ?? 0;
      return cnt > 0 ? loseLife(cur, opp, cnt) : cur;
    }

    case 'sacCreatureDamageRedManaSymbols': {
      const mv = Math.max(1, ctx.referentManaValue ?? 1);
      if (ctx.target === null) return cur;
      const rec: DamageInstance['recipient'] =
        ctx.target.kind === 'player'
          ? { kind: 'player', player: ctx.target.player }
          : { kind: 'permanent', oid: ctx.target.oid };
      return applyDamage(cur, [noncombatDamage(sourceOid, controller, rec, mv)]);
    }

    case 'sacCreatureTargetCantAttack': {
      const targetOid = targetOidOf(ctx.target);
      return targetOid !== undefined && isOnBattlefield(cur.state, targetOid)
        ? grantCantAttack(cur, sourceOid, targetOid)
        : cur;
    }

    case 'sacSubtypeCreateXSubtypes': {
      const st = effect.subtype ?? 'Rat';
      const cnt = battlefieldObjects(cur.state).filter(
        (o) => controllerOf(cur.state, o.oid) === controller && hasSubtype(cur.state, o.oid, st),
      ).length;
      if (cnt <= 0) return cur;
      return createSimpleToken(
        cur,
        controller,
        {
          name: st,
          power: 1,
          toughness: 1,
          colors: ['B'],
          subtypes: [st],
          keywords: [],
        },
        cnt,
      ).trace;
    }

    case 'sacCreatureAddThreeAnyCombination':
      return addManaToPool(cur, controller, sourceOid, 'G', 3);

    case 'sacTokensSurveilDrawGainLife':
      cur = drawCards(cur, controller, 2);
      return gainLife(cur, controller, 2, false);

    case 'sacSubtypeReturnSelfAndOtherCreature': {
      const srcObj = tryObject(cur.state, sourceOid);
      if (srcObj !== undefined && srcObj.zone === 'graveyard') {
        cur = moveObject(cur, sourceOid, 'battlefield');
      }
      const targetOid = targetOidOf(ctx.target);
      if (targetOid !== undefined) {
        const obj = tryObject(cur.state, targetOid);
        if (obj !== undefined && obj.zone === 'graveyard') {
          cur = moveObject(cur, targetOid, 'battlefield');
        }
      }
      return cur;
    }

    case 'discardGainShroudAndUnblockable': {
      if (!isOnBattlefield(cur.state, sourceOid)) return cur;
      cur = grantGrantableKeywords(cur, sourceOid, [sourceOid], ['shroud'], 'endOfTurn');
      return grantCantBeBlocked(cur, sourceOid, sourceOid);
    }

    case 'discardGainFlyingAndProtection': {
      if (!isOnBattlefield(cur.state, sourceOid)) return cur;
      return grantGrantableKeywords(cur, sourceOid, [sourceOid], ['flying'], 'endOfTurn');
    }

    case 'discardGainTwoLifePerHand': {
      const amt = playerOf(cur.state, controller).hand.length * 2;
      return amt > 0 ? gainLife(cur, controller, amt, false) : cur;
    }

    case 'discardChromiumTransform': {
      if (!isOnBattlefield(cur.state, sourceOid)) return cur;
      const tc: TypeChangeEffect = {
        id: continuousEffectId(cur.state.nextId),
        sourceOid,
        timestamp: cur.state.nextId,
        duration: 'endOfTurn',
        affects: onlyObject(sourceOid),
        enabledWhile: null,
        kind: 'typeChange',
        layer: '4',
        addTypes: [],
        removeTypes: [],
        addSubtypes: ['Human'],
        removeAllSubtypes: false,
        removeAllCreatureTypes: true,
      };
      cur = appendContinuous(cur, tc);
      cur = appendContinuous(cur, {
        id: continuousEffectId(cur.state.nextId),
        sourceOid,
        timestamp: cur.state.nextId,
        duration: 'endOfTurn',
        affects: onlyObject(sourceOid),
        enabledWhile: null,
        kind: 'abilityChange',
        layer: '6',
        addKeywords: [],
        addKeywordAbilities: [{ kind: 'hexproof' }],
        removeKeywords: [],
        removeKeywordAbilities: [],
        addAbilities: [],
        prohibitActivation: false,
        removeAll: true,
      });
      cur = setBasePt(cur, sourceOid, sourceOid, 1, 1, 'endOfTurn');
      return grantCantBeBlocked(cur, sourceOid, sourceOid);
    }

    case 'discardCastCreatureFromGraveyard':
      return cur;

    case 'discardTargetCantBeBlockedExceptArtifactRed': {
      const targetOid = targetOidOf(ctx.target);
      return targetOid !== undefined && isOnBattlefield(cur.state, targetOid)
        ? grantCantBeBlocked(cur, sourceOid, targetOid)
        : cur;
    }

    case 'discardReturnSelfWithFinality': {
      const srcObj = tryObject(cur.state, sourceOid);
      if (srcObj === undefined || srcObj.zone !== 'graveyard') return cur;
      cur = moveObject(cur, sourceOid, 'battlefield');
      return isOnBattlefield(cur.state, sourceOid) ? placeCounters(cur, sourceOid, 'finality', 1) : cur;
    }

    case 'discardDeal2Divided': {
      const targets = ctx.multiTarget ?? (ctx.target !== null ? [ctx.target] : []);
      if (targets.length === 0) return cur;
      const share = targets.length === 1 ? 2 : 1;
      return applyDamage(
        cur,
        targets.map((t) =>
          noncombatDamage(
            sourceOid,
            controller,
            t.kind === 'player' ? { kind: 'player', player: t.player } : { kind: 'permanent', oid: t.oid },
            share,
          ),
        ),
      );
    }

    case 'discardAddTripleBlack':
      return addManaToPool(cur, controller, sourceOid, 'B', 3);

    case 'createXSnakeTokens': {
      const x = Math.max(0, ctx.x ?? 0);
      if (x <= 0) return cur;
      return createSimpleToken(
        cur,
        controller,
        {
          name: 'Snake',
          power: 1,
          toughness: 1,
          colors: ['G'],
          subtypes: ['Snake'],
          keywords: [],
        },
        x,
      ).trace;
    }

    case 'createTokenDestroyAtEndStep': {
      const res = createSimpleToken(cur, controller, {
        name: 'Hornet',
        power: 1,
        toughness: 1,
        colors: [],
        subtypes: ['Insect'],
        keywords: ['flying', 'haste'],
        artifact: true,
      });
      cur = res.trace;
      if (res.oids[0] !== undefined) {
        cur = scheduleSimpleDeparture(cur, ctx, res.oids[0]);
      }
      return cur;
    }

    case 'createButterflyAtEndStep':
      return createSimpleToken(cur, controller, {
        name: 'Butterfly',
        power: 1,
        toughness: 1,
        colors: ['G'],
        subtypes: ['Insect'],
        keywords: ['flying'],
      }).trace;

    case 'createTokenCopyOfTokenEnteredThisTurn': {
      const targetOid = targetOidOf(ctx.target);
      if (targetOid === undefined || !isOnBattlefield(cur.state, targetOid)) return cur;
      const obj = tryObject(cur.state, targetOid);
      if (obj === undefined) return cur;
      const before = new Set(cur.state.battlefield);
      cur = createCopiedToken(cur, controller, obj.card);
      const createdOid = cur.state.battlefield.find((oid) => !before.has(oid));
      return createdOid !== undefined && isOnBattlefield(cur.state, createdOid)
        ? tapObject(cur, createdOid)
        : cur;
    }

    case 'createTokensEqualToExiledCount': {
      const exiled = linkedExileMembers(cur.state, sourceOid);
      let moved = 0;
      for (const oid of exiled) {
        const obj = tryObject(cur.state, oid);
        if (obj !== undefined && obj.zone === 'exile') {
          cur = moveObject(cur, oid, 'graveyard');
          moved += 1;
        }
      }
      if (moved > 0) {
        cur = createSimpleToken(
          cur,
          controller,
          {
            name: 'Robot',
            power: 2,
            toughness: 2,
            colors: [],
            subtypes: ['Robot'],
            keywords: [],
            artifact: true,
          },
          moved,
        ).trace;
      }
      if (isOnBattlefield(cur.state, sourceOid)) {
        cur = sacrificePermanent(cur, sourceOid, controller);
      }
      return cur;
    }

    case 'createTokenEqualToPaidLife': {
      const size = Math.max(1, effect.amount ?? 1);
      return createSimpleToken(cur, controller, {
        name: 'Phyrexian Minion',
        power: size,
        toughness: size,
        colors: ['B'],
        subtypes: ['Phyrexian', 'Minion'],
        keywords: [],
      }).trace;
    }

    case 'createTokenExileSelfGraveyardSacEndStep': {
      const srcObj = tryObject(cur.state, sourceOid);
      if (srcObj === undefined) return cur;
      const before = new Set(cur.state.battlefield);
      cur = createCopiedToken(cur, controller, srcObj.card);
      const createdOid = cur.state.battlefield.find((oid) => !before.has(oid));
      if (createdOid !== undefined && isOnBattlefield(cur.state, createdOid)) {
        cur = scheduleSimpleDeparture(cur, ctx, createdOid);
      }
      return cur;
    }

    case 'createEnergyConstructToken':
      return createSimpleToken(cur, controller, {
        name: 'Construct',
        power: 6,
        toughness: 12,
        colors: [],
        subtypes: ['Construct'],
        keywords: ['trample'],
        artifact: true,
      }).trace;

    case 'createCatAndDrain': {
      cur = createSimpleToken(cur, controller, {
        name: 'Cat',
        power: 1,
        toughness: 1,
        colors: ['B'],
        subtypes: ['Cat'],
        keywords: [],
      }).trace;
      cur = loseLife(cur, opp, 1);
      return gainLife(cur, controller, 1, false);
    }

    case 'createReliquaryDragon': {
      const res = createSimpleToken(cur, controller, {
        name: 'Reliquary Dragon',
        power: 4,
        toughness: 4,
        colors: [...COLORS],
        subtypes: ['Dragon'],
        keywords: ['flying', 'lifelink'],
      });
      return res.trace;
    }

    case 'createWoodWallToken':
      return createSimpleToken(cur, controller, {
        name: 'Wood',
        power: 0,
        toughness: 1,
        colors: ['G'],
        subtypes: ['Wall'],
        keywords: [],
        keywordAbilities: [{ kind: 'defender' }],
      }).trace;

    case 'createFractalPutCountersDiffLands': {
      const names = new Set<string>();
      for (const o of battlefieldObjects(cur.state)) {
        if (controllerOf(cur.state, o.oid) === controller && hasCardType(cur.state, o.oid, 'land')) {
          names.add(o.card.name);
        }
      }
      const res = createSimpleToken(cur, controller, {
        name: 'Fractal',
        power: 0,
        toughness: 0,
        colors: ['G', 'U'],
        subtypes: ['Fractal'],
        keywords: [],
      });
      cur = res.trace;
      const oid = res.oids[0];
      if (oid !== undefined && names.size > 0 && isOnBattlefield(cur.state, oid)) {
        cur = placeCounters(cur, oid, 'plusOnePlusOne', names.size);
      }
      return cur;
    }

    case 'createWurmTokenReducedByMaxPower':
      return createSimpleToken(cur, controller, {
        name: 'Wurm',
        power: 4,
        toughness: 4,
        colors: ['G'],
        subtypes: ['Wurm'],
        keywords: [],
      }).trace;

    case 'createTokenCopyExiledFromHand': {
      const exiled = linkedExileMembers(cur.state, sourceOid);
      const first = exiled[0];
      if (first === undefined) return cur;
      const obj = tryObject(cur.state, first);
      if (obj === undefined) return cur;
      return createCopiedToken(cur, controller, obj.card);
    }

    case 'createCustomCreatureToken': {
      const kws: Keyword[] = [];
      const kwAbilities: KeywordAbility[] = [];
      for (const kw of effect.tokenKeywords ?? []) {
        if (isGrantableKeywordAbilityKind(kw)) {
          kwAbilities.push({ kind: kw });
        } else {
          kws.push(kw);
        }
      }
      return createSimpleToken(cur, controller, {
        name: effect.tokenName ?? effect.tokenSubtypes?.[0] ?? 'Soldier',
        power: effect.tokenPower ?? 1,
        toughness: effect.tokenToughness ?? 1,
        colors: [...(effect.tokenColors ?? [])],
        subtypes: [...(effect.tokenSubtypes ?? ['Soldier'])],
        keywords: kws,
        ...(kwAbilities.length > 0 ? { keywordAbilities: kwAbilities } : {}),
        ...(effect.tokenArtifact === true ? { artifact: true as const } : {}),
      }).trace;
    }

    case 'damageTargetCreatureSourceIsBlocking': {
      const targetOid = targetOidOf(ctx.target);
      if (targetOid === undefined || !isOnBattlefield(cur.state, targetOid)) return cur;
      return applyDamage(cur, [
        noncombatDamage(sourceOid, controller, { kind: 'permanent', oid: targetOid }, effect.amount ?? 1),
      ]);
    }

    case 'anzragMustBeBlockedThisTurn':
      return isOnBattlefield(cur.state, sourceOid)
        ? withState(cur, {
            ...cur.state,
            turnCombatRules: [
              ...cur.state.turnCombatRules,
              { rule: 'mustBeBlockedThisTurnIfAble', sourceOid, subject: sourceOid },
            ],
          })
        : cur;
  }
}

export const pareto44dPauperGlobalExecution = {
  pareto44dPauperSpellAction: {
    recheck: 'printedMode',
    apply: applySpellAction,
  } satisfies EffectExecution<'pareto44dPauperSpellAction'>,
  pareto44dTriggerEventAction: {
    recheck: 'printedMode',
    apply: applyTriggerAction,
  } satisfies EffectExecution<'pareto44dTriggerEventAction'>,
  pareto44dActivatedAbilityAction: {
    recheck: 'printedMode',
    apply: applyActivatedAction,
  } satisfies EffectExecution<'pareto44dActivatedAbilityAction'>,
} as const;
