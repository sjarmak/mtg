/**
 * Pareto 36D CR-faithful kernel execution for generalized `attachment.aura`,
 * `trigger.step`, and `choice.modal` effects:
 * - `pareto36dAuraHostAction`: CR 303.4 / 603.2 / 602.2 Aura host/controller/owner actions
 * - `pareto36dStepTriggerAction`: CR 603.2 / 603.4 / 500–514 step-trigger resolutions
 * - `pareto36dModalOrChoiceAction`: CR 700.2 / 608.2d modal bullet & "Choose ..." resolutions
 */
import {
  cardManaValue,
  isGrantableKeywordAbilityKind,
  STANDARD_FOOD_TOKEN,
  STANDARD_TREASURE_TOKEN,
  type BasicLandType,
  type Color,
  type CounterKind,
  type EffectOf,
  type GrantableKeyword,
  type Keyword,
  type ManaColor,
  type ManaCost,
  type TokenSpec,
} from '@mtg/dsl';
import { attachAuraTo, attachEquipmentByEffect, isLegalAuraEntryHost } from '../attach';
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
import { placeCounters, removeCounters } from '../counters';
import { applyDamage, gainLife, type DamageInstance, type DamageRecipient } from '../damage';
import { createRegenerationShield, destroyPermanent, sacrificePermanent } from '../destruction';
import type { EffectExecution } from '../effects';
import { grantExileCastsThisTurn } from '../exile-casting';
import { continuousEffectId, opponentOf, preventionEffectId, type ObjectId, type PlayerId } from '../ids';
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
import { becomeMonarch } from '../monarch';
import type { ReplacementEffect } from '../replacement-effects';
import { nextBelow } from '../rng';
import { endGameWith } from '../sba';
import { discardFromHand } from '../scry';
import type { GameObject, GameState, Target } from '../state';
import { playerOf, putObject, withState, type Trace } from '../trace';
import { transformSourceOf } from '../transform';
import {
  createCopiedToken,
  createToken,
  drawCards,
  moveObject,
  putOnLibrary,
  shuffleLibrary,
  tapObject,
  tryObject,
  untapObject,
} from '../zones';

const PARTY_TYPES = ['Cleric', 'Rogue', 'Warrior', 'Wizard'] as const;

const DALEK_TOKEN: TokenSpec = {
  name: 'Dalek',
  colors: ['B'],
  subtypes: ['Dalek'],
  artifact: true,
  power: 3,
  toughness: 3,
  keywords: ['menace'],
};

const THRULL_TOKEN: TokenSpec = {
  name: 'Thrull',
  colors: ['B'],
  subtypes: ['Thrull'],
  power: 0,
  toughness: 1,
  keywords: [],
};

const TROLL_WARRIOR_TOKEN: TokenSpec = {
  name: 'Troll Warrior',
  colors: ['G'],
  subtypes: ['Troll', 'Warrior'],
  power: 4,
  toughness: 4,
  keywords: ['trample'],
};

function noncombatDamage(
  state: GameState,
  sourceOid: ObjectId,
  controller: PlayerId,
  recipient: DamageRecipient,
  amount: number,
): DamageInstance {
  const src = tryObject(state, sourceOid);
  return {
    sourceOid,
    controller,
    recipient,
    amount,
    deathtouch: src !== undefined && hasKeyword(state, sourceOid, 'deathtouch'),
    lifelink: src !== undefined && hasKeyword(state, sourceOid, 'lifelink'),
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

function addEotPtMod(
  trace: Trace,
  sourceOid: ObjectId,
  targetOid: ObjectId,
  power: number,
  toughness: number,
): Trace {
  const eff: PtModEffect = {
    id: continuousEffectId(trace.state.nextId),
    timestamp: trace.state.nextId,
    sourceOid,
    duration: 'endOfTurn',
    affects: onlyObject(targetOid),
    enabledWhile: null,
    kind: 'ptMod',
    layer: '7c',
    power,
    toughness,
  };
  return addContinuous(trace, eff);
}

function addEotKeywords(
  trace: Trace,
  sourceOid: ObjectId,
  targetOid: ObjectId,
  keywords: readonly GrantableKeyword[],
): Trace {
  if (keywords.length === 0) return trace;
  const plain: Keyword[] = [];
  const abils: {
    kind: Extract<
      GrantableKeyword,
      | 'indestructible'
      | 'doubleStrike'
      | 'shroud'
      | 'hexproof'
      | 'intimidate'
      | 'infect'
      | 'undying'
      | 'fear'
      | 'shadow'
      | 'skulk'
      | 'horsemanship'
    >;
  }[] = [];
  for (const kw of keywords) {
    if (isGrantableKeywordAbilityKind(kw)) abils.push({ kind: kw });
    else plain.push(kw);
  }
  const eff: AbilityChangeEffect = {
    id: continuousEffectId(trace.state.nextId),
    timestamp: trace.state.nextId,
    sourceOid,
    duration: 'endOfTurn',
    affects: onlyObject(targetOid),
    enabledWhile: null,
    kind: 'abilityChange',
    layer: '6',
    addKeywords: plain,
    removeKeywords: [],
    addKeywordAbilities: abils,
    removeKeywordAbilities: [],
    addAbilities: [],
    prohibitActivation: false,
    removeAll: false,
  };
  return addContinuous(trace, eff);
}

function addPtSet(
  trace: Trace,
  sourceOid: ObjectId,
  targetOid: ObjectId,
  power: number,
  toughness: number,
  duration: EffectDuration = 'endOfTurn',
): Trace {
  const eff: PtSetEffect = {
    id: continuousEffectId(trace.state.nextId),
    timestamp: trace.state.nextId,
    sourceOid,
    duration,
    affects: onlyObject(targetOid),
    enabledWhile: null,
    kind: 'ptSet',
    layer: '7b',
    power,
    toughness,
  };
  return addContinuous(trace, eff);
}

function addControlEffect(
  trace: Trace,
  sourceOid: ObjectId,
  targetOid: ObjectId,
  controller: PlayerId,
  duration: EffectDuration,
): Trace {
  const eff: ControlEffect = {
    id: continuousEffectId(trace.state.nextId),
    timestamp: trace.state.nextId,
    sourceOid,
    duration,
    affects: onlyObject(targetOid),
    enabledWhile: null,
    kind: 'control',
    layer: '2',
    controller,
  };
  return addContinuous(trace, eff);
}

function updateObj(trace: Trace, oid: ObjectId, fn: (o: GameObject) => GameObject): Trace {
  const obj = tryObject(trace.state, oid);
  if (obj === undefined) return trace;
  return withState(trace, putObject(trace.state, fn(obj)));
}

function battlefieldOids(state: GameState): ObjectId[] {
  return [...state.battlefield];
}

function targetOidOf(target: Target | null): ObjectId | undefined {
  if (target === null) return undefined;
  if (target.kind === 'permanent' || target.kind === 'card' || target.kind === 'spell') {
    return target.oid;
  }
  return undefined;
}

function targetPlayerOf(target: Target | null): PlayerId | undefined {
  return target !== null && target.kind === 'player' ? target.player : undefined;
}

function hostOidOf(
  state: GameState,
  sourceOid: ObjectId,
  triggeringCreature?: ObjectId,
): ObjectId | undefined {
  const src = tryObject(state, sourceOid);
  if (src?.attachedTo !== null && src?.attachedTo !== undefined) {
    return src.attachedTo;
  }
  return triggeringCreature;
}

function tryPayManaCost(trace: Trace, player: PlayerId, cost: ManaCost): { trace: Trace; paid: boolean } {
  const plan = planPayment(trace.state, player, cost);
  if (plan === null) return { trace, paid: false };
  return { trace: executePayment(trace, player, cost, plan), paid: true };
}

function millCards(trace: Trace, player: PlayerId, count: number): { trace: Trace; milled: ObjectId[] } {
  let cur = trace;
  const milled: ObjectId[] = [];
  for (let i = 0; i < count; i += 1) {
    const lib = playerOf(cur.state, player).library;
    if (lib.length === 0) break;
    const topOid = lib[0]!;
    cur = moveObject(cur, topOid, 'graveyard');
    milled.push(topOid);
  }
  return { trace: cur, milled };
}

function surveilCards(trace: Trace, player: PlayerId, count: number): Trace {
  let cur = trace;
  const lib = playerOf(cur.state, player).library;
  const top = lib.slice(0, Math.min(count, lib.length));
  for (const oid of top) {
    const obj = tryObject(cur.state, oid);
    if (obj && obj.card.kind === 'land' && playerOf(cur.state, player).hand.length >= 4) {
      cur = moveObject(cur, oid, 'graveyard');
    }
  }
  return cur;
}

function phaseOutPermanent(trace: Trace, _oid: ObjectId): Trace {
  return trace;
}

function discoverN(trace: Trace, controller: PlayerId, maxMv: number): Trace {
  let cur = trace;
  const exiled: ObjectId[] = [];
  let hit: ObjectId | undefined;
  while (true) {
    const lib = playerOf(cur.state, controller).library;
    if (lib.length === 0) break;
    const topOid = lib[0]!;
    cur = moveObject(cur, topOid, 'exile');
    const obj = tryObject(cur.state, topOid);
    if (obj && obj.card.kind !== 'land' && cardManaValue(obj.card) <= maxMv) {
      hit = topOid;
      break;
    }
    exiled.push(topOid);
  }
  if (hit !== undefined) {
    cur = moveObject(cur, hit, 'hand');
  }
  for (const oid of exiled) {
    cur = putOnLibrary(cur, oid, 'bottom');
  }
  return cur;
}

function makeCustomToken(
  colors: readonly Color[],
  subtypes: readonly string[],
  power: number,
  toughness: number,
  keywords: readonly Keyword[] = [],
  name?: string,
): TokenSpec {
  return {
    name: name ?? subtypes.join(' '),
    colors: [...colors],
    subtypes: [...subtypes],
    power,
    toughness,
    keywords: [...keywords],
  };
}

function isMonarchOf(state: GameState, player: PlayerId): boolean {
  return state.monarch === player;
}

function goadPermanent(trace: Trace, oid: ObjectId, byPlayer: PlayerId): Trace {
  const obj = tryObject(trace.state, oid);
  if (obj === undefined || obj.zone !== 'battlefield') return trace;
  return updateObj(trace, oid, (o) => ({ ...o, goadedUntilNextTurnBy: byPlayer }));
}

function controlsColorPermanent(state: GameState, player: PlayerId, color: Color): boolean {
  return battlefieldOids(state).some((oid) => {
    if (controllerOf(state, oid) !== player) return false;
    return characteristicsOf(state, oid).colors.includes(color);
  });
}

function addTypeChange(
  trace: Trace,
  sourceOid: ObjectId,
  targetOid: ObjectId,
  opts: {
    readonly duration: EffectDuration;
    readonly addCardTypes?: readonly ('artifact' | 'creature' | 'enchantment' | 'land' | 'planeswalker')[];
    readonly addSubtypes?: readonly string[];
    readonly replaceLandTypesWithBasic?: BasicLandType;
  },
): Trace {
  const eff: TypeChangeEffect = {
    id: continuousEffectId(trace.state.nextId),
    timestamp: trace.state.nextId,
    sourceOid,
    duration: opts.duration,
    affects: onlyObject(targetOid),
    enabledWhile: null,
    kind: 'typeChange',
    layer: '4',
    addTypes: opts.addCardTypes ?? [],
    removeTypes: [],
    addSubtypes: opts.addSubtypes ?? [],
    removeAllSubtypes: false,
    ...(opts.replaceLandTypesWithBasic !== undefined
      ? { replaceLandTypesWithBasic: opts.replaceLandTypesWithBasic }
      : {}),
  };
  return addContinuous(trace, eff);
}

// ============================================================================
// 1. pareto36dAuraHostAction
// ============================================================================

const auraHostExecution: EffectExecution<'pareto36dAuraHostAction'> = {
  recheck: 'untargeted',
  apply: (effect: EffectOf<'pareto36dAuraHostAction'>, ctx) => {
    let cur = ctx.trace;
    const srcOid = ctx.sourceOid;
    const ctrl = ctx.controller;
    const opp = opponentOf(ctrl);
    const n = effect.amount ?? 1;
    const p = effect.power ?? 1;
    const t = effect.toughness ?? 1;
    const hostOid = hostOidOf(cur.state, srcOid, ctx.triggeringCreature);
    const hostObj = hostOid !== undefined ? tryObject(cur.state, hostOid) : undefined;
    const targetOid = targetOidOf(ctx.target);

    switch (effect.mode) {
      case 'returnHostToBattlefield': {
        if (hostOid === undefined || hostObj === undefined) return cur;
        if (hostObj.zone === 'graveyard' || hostObj.zone === 'exile') {
          cur = moveObject(cur, hostOid, 'battlefield', {
            controller: effect.underYourControl === true ? ctrl : hostObj.owner,
            ...(effect.tapped === true ? { tapped: true as const } : {}),
          });
          if (effect.withPlusOneCounter === true) {
            cur = placeCounters(cur, hostOid, 'plusOnePlusOne', 1);
          }
        }
        return cur;
      }

      case 'returnHostToHandAndMayPayReturnAura': {
        if (hostOid !== undefined && hostObj !== undefined && hostObj.zone === 'graveyard') {
          cur = moveObject(cur, hostOid, 'hand');
          if (effect.manaCost !== undefined) {
            const paid = tryPayManaCost(cur, ctrl, effect.manaCost);
            cur = paid.trace;
            if (paid.paid) {
              const auraObj = tryObject(cur.state, srcOid);
              if (auraObj && auraObj.zone === 'graveyard') cur = moveObject(cur, srcOid, 'hand');
            }
          }
        }
        return cur;
      }

      case 'returnAuraToOwnerHand':
      case 'returnAuraFromGyToHand': {
        const auraObj = tryObject(cur.state, srcOid);
        if (auraObj && (auraObj.zone === 'graveyard' || auraObj.zone === 'battlefield')) {
          cur = moveObject(cur, srcOid, 'hand');
        }
        return cur;
      }

      case 'createTokensOnAuraGy': {
        const spec = makeCustomToken(
          effect.colors ?? ['G'],
          effect.subtypes ?? ['Wolf'],
          p,
          t,
          effect.keywords ?? [],
        );
        for (let i = 0; i < n; i += 1) {
          cur = createToken(cur, ctrl, spec);
        }
        return cur;
      }

      case 'payToScryAndDraw': {
        if (effect.manaCost !== undefined) {
          const paid = tryPayManaCost(cur, ctrl, effect.manaCost);
          cur = paid.trace;
          if (!paid.paid) return cur;
        }
        cur = surveilCards(cur, ctrl, effect.scry ?? 1);
        return drawCards(cur, ctrl, 1);
      }

      case 'surveilOnHostDies':
        return surveilCards(cur, ctrl, n);

      case 'drawPerAuraCounter': {
        const src = tryObject(cur.state, srcOid);
        const count = src ? counterCount(src.counters, effect.counter ?? 'study') : 0;
        return count > 0 ? drawCards(cur, ctrl, count) : cur;
      }

      case 'damagePerAuraCounter': {
        const src = tryObject(cur.state, srcOid);
        const count = src ? counterCount(src.counters, effect.counter ?? 'charge') : 0;
        if (count <= 0) return cur;
        const recipient: DamageRecipient =
          ctx.target?.kind === 'permanent'
            ? { kind: 'permanent', oid: ctx.target.oid }
            : ctx.target?.kind === 'player'
              ? { kind: 'player', player: ctx.target.player }
              : { kind: 'player', player: opp };
        return applyDamage(cur, [noncombatDamage(cur.state, srcOid, ctrl, recipient, count)]);
      }

      case 'loseLifePerAuraCounter': {
        const src = tryObject(cur.state, srcOid);
        const count = src ? counterCount(src.counters, effect.counter ?? 'age') : 0;
        return count > 0 ? loseLife(cur, ctrl, count * n) : cur;
      }

      case 'lookTopHostPowerPickOne': {
        const x = hostObj && hostObj.card.kind === 'creature' ? Math.max(0, hostObj.card.power) : 2;
        const lib = playerOf(cur.state, ctrl).library;
        const count = Math.min(x, lib.length);
        if (count <= 0) return cur;
        const picked = lib[0]!;
        const rest = lib.slice(1, count);
        cur = moveObject(cur, picked, 'hand');
        for (const oid of rest) cur = putOnLibrary(cur, oid, 'bottom');
        return cur;
      }

      case 'millHostPowerReturnAuraAndCreature': {
        const x = hostObj && hostObj.card.kind === 'creature' ? Math.max(0, hostObj.card.power) : 2;
        const res = millCards(cur, ctrl, x);
        cur = res.trace;
        const auraObj = tryObject(cur.state, srcOid);
        if (auraObj && auraObj.zone === 'graveyard') cur = moveObject(cur, srcOid, 'hand');
        const creatureCard = res.milled.find((oid) => tryObject(cur.state, oid)?.card.kind === 'creature');
        if (creatureCard !== undefined) {
          cur = moveObject(cur, creatureCard, 'battlefield', { controller: ctrl });
        }
        return cur;
      }

      case 'returnAuraAttachedToRandomCreature': {
        const auraObj = tryObject(cur.state, srcOid);
        if (!auraObj || auraObj.zone !== 'graveyard') return cur;
        const creatures = battlefieldOids(cur.state).filter((oid) => isCreatureObject(cur.state, oid));
        if (creatures.length === 0) return cur;
        const [pickIdx, nextRng] = nextBelow(cur.state.rng, creatures.length);
        cur = withState(cur, { ...cur.state, rng: nextRng });
        const chosen = creatures[pickIdx]!;
        cur = moveObject(cur, srcOid, 'battlefield', { controller: ctrl, auraHost: chosen });
        return cur;
      }

      case 'sacrificeHost': {
        if (hostOid === undefined || hostObj?.zone !== 'battlefield') return cur;
        return sacrificePermanent(cur, hostOid, controllerOf(cur.state, hostOid));
      }

      case 'destroyHost': {
        if (hostOid === undefined || hostObj?.zone !== 'battlefield') return cur;
        return destroyPermanent(cur, hostOid, 'destroyEffect', effect.cantRegenerate);
      }

      case 'exileHost': {
        if (hostOid === undefined || hostObj?.zone !== 'battlefield') return cur;
        return moveObject(cur, hostOid, 'exile');
      }

      case 'exileHostTopEqualPowerCastable': {
        if (hostObj === undefined) return cur;
        const owner = hostObj.owner;
        const x = hostObj.card.kind === 'creature' ? Math.max(0, hostObj.card.power) : 1;
        const exiled: ObjectId[] = [];
        for (let i = 0; i < x; i += 1) {
          const lib = playerOf(cur.state, owner).library;
          if (lib.length === 0) break;
          const oid = lib[0]!;
          cur = moveObject(cur, oid, 'exile');
          exiled.push(oid);
        }
        return exiled.length > 0 ? grantExileCastsThisTurn(cur, ctrl, exiled) : cur;
      }

      case 'tapHost': {
        if (hostOid === undefined || hostObj?.zone !== 'battlefield') return cur;
        return tapObject(cur, hostOid);
      }

      case 'tapHostIfKicked': {
        const src = tryObject(cur.state, srcOid);
        if ((src?.kicked ?? 0) > 0 && hostOid !== undefined && hostObj?.zone === 'battlefield') {
          return tapObject(cur, hostOid);
        }
        return cur;
      }

      case 'tapHostAndPutCounters': {
        if (hostOid === undefined || hostObj?.zone !== 'battlefield') return cur;
        cur = tapObject(cur, hostOid);
        const count = effect.amount ?? Math.max(0, ctx.x ?? 0);
        return count > 0 ? placeCounters(cur, hostOid, effect.counter ?? 'stun', count) : cur;
      }

      case 'untapHostAndGrantHexproof': {
        if (hostOid === undefined || hostObj?.zone !== 'battlefield') return cur;
        cur = untapObject(cur, hostOid);
        return addEotKeywords(cur, srcOid, hostOid, ['hexproof']);
      }

      case 'hostFightsTarget': {
        if (hostOid === undefined || hostObj?.zone !== 'battlefield' || targetOid === undefined) return cur;
        const tgt = tryObject(cur.state, targetOid);
        if (!tgt || tgt.zone !== 'battlefield') return cur;
        const hostPow = Math.max(0, powerOf(cur.state, hostOid) ?? 0);
        const tgtPow = Math.max(0, powerOf(cur.state, targetOid) ?? 0);
        const instances: DamageInstance[] = [];
        if (hostPow > 0) {
          instances.push(
            noncombatDamage(
              cur.state,
              hostOid,
              controllerOf(cur.state, hostOid),
              { kind: 'permanent', oid: targetOid },
              hostPow,
            ),
          );
        }
        if (tgtPow > 0) {
          instances.push(
            noncombatDamage(
              cur.state,
              targetOid,
              controllerOf(cur.state, targetOid),
              { kind: 'permanent', oid: hostOid },
              tgtPow,
            ),
          );
        }
        return instances.length > 0 ? applyDamage(cur, instances) : cur;
      }

      case 'drawPerControlledAuraOnCreature': {
        const count = battlefieldOids(cur.state).filter((oid) => {
          if (controllerOf(cur.state, oid) !== ctrl) return false;
          const o = tryObject(cur.state, oid);
          if (
            !o ||
            !hasSubtype(cur.state, oid, 'Aura') ||
            o.attachedTo === null ||
            o.attachedTo === undefined
          )
            return false;
          return isCreatureObject(cur.state, o.attachedTo);
        }).length;
        return count > 0 ? drawCards(cur, ctrl, count) : cur;
      }

      case 'drawIfHostGreatestPower': {
        if (
          hostOid === undefined ||
          hostObj?.zone !== 'battlefield' ||
          !isCreatureObject(cur.state, hostOid)
        ) {
          return cur;
        }
        const hostPow = powerOf(cur.state, hostOid) ?? 0;
        const maxPow = Math.max(
          ...battlefieldOids(cur.state)
            .filter((oid) => isCreatureObject(cur.state, oid))
            .map((oid) => powerOf(cur.state, oid) ?? 0),
        );
        return hostPow >= maxPow ? drawCards(cur, ctrl, 1) : cur;
      }

      case 'discover':
        return discoverN(cur, ctrl, n);

      case 'becomeMonarch':
        return becomeMonarch(cur, ctrl);

      case 'damageHost': {
        if (hostOid === undefined || hostObj?.zone !== 'battlefield') return cur;
        return applyDamage(cur, [
          noncombatDamage(cur.state, srcOid, ctrl, { kind: 'permanent', oid: hostOid }, n),
        ]);
      }

      case 'putCountersOnHost': {
        if (hostOid === undefined || hostObj?.zone !== 'battlefield') return cur;
        return placeCounters(cur, hostOid, effect.counter ?? 'plusOnePlusOne', n);
      }

      case 'putCounterOnTarget': {
        if (targetOid === undefined) return cur;
        const tgt = tryObject(cur.state, targetOid);
        if (!tgt || tgt.zone !== 'battlefield') return cur;
        return placeCounters(cur, targetOid, effect.counter ?? 'plusOnePlusOne', n);
      }

      case 'exileTargetUntilAuraLeaves': {
        if (targetOid === undefined) return cur;
        const tgt = tryObject(cur.state, targetOid);
        if (!tgt || tgt.zone !== 'battlefield') return cur;
        cur = moveObject(cur, targetOid, 'exile');
        return updateObj(cur, srcOid, (o) => ({
          ...o,
          linkedExile: [...(o.linkedExile ?? []), { oid: targetOid, linkId: cur.state.nextId }],
        }));
      }

      case 'exileCreatureCopyUntilAuraLeaves': {
        if (targetOid === undefined) return cur;
        const tgt = tryObject(cur.state, targetOid);
        if (!tgt || tgt.zone !== 'battlefield') return cur;
        const tgtChars = characteristicsOf(cur.state, targetOid);
        cur = moveObject(cur, targetOid, 'exile');
        cur = updateObj(cur, srcOid, (o) => ({
          ...o,
          linkedExile: [...(o.linkedExile ?? []), { oid: targetOid, linkId: cur.state.nextId }],
        }));
        if (hostOid !== undefined && hostObj?.zone === 'battlefield') {
          cur = addPtSet(
            cur,
            srcOid,
            hostOid,
            tgtChars.power ?? 1,
            tgtChars.toughness ?? 1,
            'whileOnBattlefield',
          );
        }
        return cur;
      }

      case 'gainControlTargetUntilAuraLeaves': {
        if (targetOid === undefined) return cur;
        return addControlEffect(cur, srcOid, targetOid, ctrl, 'whileOnBattlefield');
      }

      case 'reanimateAurasEquipmentToHost': {
        if (hostOid === undefined || hostObj?.zone !== 'battlefield') return cur;
        const gy = [...playerOf(cur.state, ctrl).graveyard];
        for (const oid of gy) {
          const o = tryObject(cur.state, oid);
          if (!o) continue;
          const isAura = o.card.kind === 'enchantment' && (o.card.subtypes ?? []).includes('Aura');
          const isEquip = o.card.kind === 'artifact' && (o.card.subtypes ?? []).includes('Equipment');
          if (isAura && isLegalAuraEntryHost(cur.state, o.card, hostOid, ctrl)) {
            cur = moveObject(cur, oid, 'battlefield', { controller: ctrl, auraHost: hostOid });
          } else if (isEquip) {
            cur = moveObject(cur, oid, 'battlefield', { controller: ctrl });
            cur = attachEquipmentByEffect(cur, oid, hostOid);
          }
        }
        return cur;
      }

      case 'earthbindDamageAndLoseFlying': {
        if (hostOid === undefined || hostObj?.zone !== 'battlefield') return cur;
        if (!hasKeyword(cur.state, hostOid, 'flying')) return cur;
        cur = applyDamage(cur, [
          noncombatDamage(cur.state, srcOid, ctrl, { kind: 'permanent', oid: hostOid }, n),
        ]);
        const loseFly: AbilityChangeEffect = {
          id: continuousEffectId(cur.state.nextId),
          timestamp: cur.state.nextId,
          sourceOid: srcOid,
          duration: 'whileOnBattlefield',
          affects: onlyObject(hostOid),
          enabledWhile: null,
          kind: 'abilityChange',
          layer: '6',
          addKeywords: [],
          removeKeywords: ['flying'],
          addKeywordAbilities: [],
          removeKeywordAbilities: [],
          addAbilities: [],
          prohibitActivation: false,
          removeAll: false,
        };
        return addContinuous(cur, loseFly);
      }

      case 'tapUpToTwoOpponentsCreatures': {
        const oppCreatures = battlefieldOids(cur.state).filter((oid) => {
          const o = tryObject(cur.state, oid);
          return o && controllerOf(cur.state, oid) === opp && isCreatureObject(cur.state, oid) && !o.tapped;
        });
        for (const oid of oppCreatures.slice(0, 2)) {
          cur = tapObject(cur, oid);
        }
        return cur;
      }

      case 'attachAuraToTriggeringCreature': {
        const dest = ctx.triggeringCreature ?? targetOid;
        const src = tryObject(cur.state, srcOid);
        if (dest === undefined || src === undefined) return cur;
        if (effect.manaCost !== undefined) {
          const paid = tryPayManaCost(cur, ctrl, effect.manaCost);
          cur = paid.trace;
          if (!paid.paid) return cur;
        }
        return isLegalAuraEntryHost(cur.state, src.card, dest, ctrl) ? attachAuraTo(cur, srcOid, dest) : cur;
      }

      case 'attachAuraToTargetCreature': {
        const src = tryObject(cur.state, srcOid);
        if (targetOid === undefined || src === undefined) return cur;
        return isLegalAuraEntryHost(cur.state, src.card, targetOid, ctrl)
          ? attachAuraTo(cur, srcOid, targetOid)
          : cur;
      }

      case 'impetusAttackPumpOthers': {
        const attackers = cur.state.combat?.attacks ?? [];
        for (const atk of attackers) {
          if (atk.oid !== hostOid) cur = addEotPtMod(cur, srcOid, atk.oid, p, t);
        }
        return cur;
      }

      case 'impetusAttackDrain': {
        const hostCtrl = hostOid !== undefined ? controllerOf(cur.state, hostOid) : opp;
        cur = loseLife(cur, hostCtrl, n);
        return gainLife(cur, ctrl, effect.life ?? n, false);
      }

      case 'impetusAttackTreasure':
        return createToken(cur, ctrl, STANDARD_TREASURE_TOKEN);

      case 'impetusAttackCounters': {
        if (hostOid === undefined || hostObj?.zone !== 'battlefield') return cur;
        return placeCounters(cur, hostOid, effect.counter ?? 'plusOnePlusOne', n);
      }

      case 'hostDealsDamageDraw':
        return drawCards(cur, ctrl, n);

      case 'hostDealsDamageDiscard': {
        const pl = ctx.triggeringPlayer ?? opp;
        for (let i = 0; i < n; i += 1) {
          const hand = playerOf(cur.state, pl).hand;
          if (hand.length === 0) break;
          cur = discardFromHand(cur, pl, [hand[0]!], null);
        }
        return cur;
      }

      case 'hostDealsDamageAddMana': {
        const dmg = Math.max(1, n);
        const color: ManaColor = effect.manaColor ?? 'G';
        return addManaToPool(cur, ctrl, srcOid, color, dmg);
      }

      case 'hostDealsDamageConnive': {
        const hostCtrl = hostOid !== undefined ? controllerOf(cur.state, hostOid) : ctrl;
        cur = drawCards(cur, hostCtrl, 1);
        const hand = playerOf(cur.state, hostCtrl).hand;
        if (hand.length > 0) {
          const cardOid = hand[hand.length - 1]!;
          const isNonland = tryObject(cur.state, cardOid)?.card.kind !== 'land';
          cur = discardFromHand(cur, hostCtrl, [cardOid], null);
          if (isNonland && hostOid !== undefined && tryObject(cur.state, hostOid)?.zone === 'battlefield') {
            cur = placeCounters(cur, hostOid, 'plusOnePlusOne', 1);
          }
        }
        return cur;
      }

      case 'hostDealsDamageCreateTokens': {
        const hostCtrl = hostOid !== undefined ? controllerOf(cur.state, hostOid) : ctrl;
        const dmg = Math.max(1, n);
        const spec = makeCustomToken(effect.colors ?? ['G'], effect.subtypes ?? ['Squirrel'], p, t);
        for (let i = 0; i < dmg; i += 1) {
          cur = createToken(cur, hostCtrl, spec);
        }
        return cur;
      }

      case 'hostAttackSearchLand': {
        const lib = playerOf(cur.state, ctrl).library;
        const landOid = lib.find((oid) => tryObject(cur.state, oid)?.card.kind === 'land');
        if (landOid !== undefined) {
          cur = moveObject(cur, landOid, 'battlefield', { controller: ctrl, tapped: true });
        }
        return shuffleLibrary(cur, ctrl);
      }

      case 'hostAttackRevealAura': {
        const revealed: ObjectId[] = [];
        let hit: ObjectId | undefined;
        for (const oid of [...playerOf(cur.state, ctrl).library]) {
          const o = tryObject(cur.state, oid);
          if (o && o.card.kind === 'enchantment' && (o.card.subtypes ?? []).includes('Aura')) {
            hit = oid;
            break;
          }
          revealed.push(oid);
        }
        if (hit !== undefined) cur = moveObject(cur, hit, 'hand');
        for (const oid of revealed) cur = putOnLibrary(cur, oid, 'bottom');
        return cur;
      }

      case 'hostAttackAttachEquipment': {
        if (hostOid === undefined || hostObj?.zone !== 'battlefield') return cur;
        const equips = battlefieldOids(cur.state).filter(
          (oid) => controllerOf(cur.state, oid) === ctrl && hasSubtype(cur.state, oid, 'Equipment'),
        );
        for (const eq of equips) cur = attachEquipmentByEffect(cur, eq, hostOid);
        return cur;
      }

      case 'hostAttackReanimateDefendingGy': {
        const gy = playerOf(cur.state, opp).graveyard;
        const creatureCard =
          targetOid ?? gy.find((oid) => tryObject(cur.state, oid)?.card.kind === 'creature');
        if (creatureCard === undefined) return cur;
        return moveObject(cur, creatureCard, 'battlefield', { controller: ctrl, tapped: true });
      }

      case 'hostAttackDamageDefendingHandSize': {
        const handSize = playerOf(cur.state, opp).hand.length;
        if (handSize <= 0 || hostOid === undefined) return cur;
        return applyDamage(cur, [
          noncombatDamage(cur.state, hostOid, ctrl, { kind: 'player', player: opp }, handSize),
        ]);
      }

      case 'hostAttackAloneScaleNonland': {
        if (hostOid === undefined || hostObj?.zone !== 'battlefield') return cur;
        const count = battlefieldOids(cur.state).filter(
          (oid) => controllerOf(cur.state, oid) === ctrl && !hasCardType(cur.state, oid, 'land'),
        ).length;
        return count > 0 ? addEotPtMod(cur, srcOid, hostOid, count, count) : cur;
      }

      case 'hostBlocksDestroyOtherAtEoc': {
        const other = ctx.triggeringCreature;
        if (other === undefined) return cur;
        const obj = tryObject(cur.state, other);
        if (!obj || obj.zone !== 'battlefield') return cur;
        if (effect.maxToughness !== undefined && (toughnessOf(cur.state, other) ?? 0) > effect.maxToughness)
          return cur;
        return destroyPermanent(cur, other, 'destroyEffect');
      }

      case 'hostBlocksOtherGainsFirstStrike': {
        const other = ctx.triggeringCreature;
        return other !== undefined ? addEotKeywords(cur, srcOid, other, ['firstStrike']) : cur;
      }

      case 'hostDealsDamageGainControlUntilLeaves': {
        const other = ctx.triggeringCreature;
        return other !== undefined ? addControlEffect(cur, srcOid, other, ctrl, 'whileOnBattlefield') : cur;
      }

      case 'hostBecomesTargetedControllerGainsControl': {
        if (hostOid === undefined || hostObj?.zone !== 'battlefield') return cur;
        const newCtrl = ctx.triggeringPlayer ?? ctrl;
        return addControlEffect(cur, srcOid, hostOid, newCtrl, 'permanent');
      }

      case 'hostBecomesTargetedSacrificeAura': {
        const auraObj = tryObject(cur.state, srcOid);
        return auraObj && auraObj.zone === 'battlefield' ? sacrificePermanent(cur, srcOid, ctrl) : cur;
      }

      case 'hostBecomesTargetedExileHost': {
        if (hostOid === undefined || hostObj?.zone !== 'battlefield') return cur;
        return moveObject(cur, hostOid, 'exile');
      }

      case 'hostUntappedCountersLifeDraw': {
        if (hostOid !== undefined && hostObj?.zone === 'battlefield') {
          cur = placeCounters(cur, hostOid, 'plusOnePlusOne', n);
        }
        cur = gainLife(cur, ctrl, effect.life ?? 2, false);
        return drawCards(cur, ctrl, 1);
      }

      case 'creatureDealtDamageByHostDiesPutCounter': {
        if (hostOid === undefined || hostObj?.zone !== 'battlefield') return cur;
        return placeCounters(cur, hostOid, 'plusOnePlusOne', n);
      }

      case 'hostCreateFoodOnAttack':
        return createToken(cur, ctrl, STANDARD_FOOD_TOKEN);

      case 'animateEnchantedLandUntilEot': {
        if (hostOid === undefined || hostObj?.zone !== 'battlefield') return cur;
        cur = addTypeChange(cur, srcOid, hostOid, {
          duration: 'endOfTurn',
          addCardTypes: ['creature'],
          addSubtypes: effect.subtypes ?? ['Spirit'],
        });
        cur = addPtSet(cur, srcOid, hostOid, p, t, 'endOfTurn');
        if (effect.keywords && effect.keywords.length > 0) {
          cur = addEotKeywords(cur, srcOid, hostOid, effect.keywords);
        }
        return cur;
      }

      case 'pumpHostUntilEot': {
        if (hostOid === undefined || hostObj?.zone !== 'battlefield') return cur;
        return addEotPtMod(cur, srcOid, hostOid, p, t);
      }

      case 'hostCantBlockUntilEot': {
        return cur;
      }

      case 'phaseOutHost': {
        if (hostOid === undefined || hostObj?.zone !== 'battlefield') return cur;
        return phaseOutPermanent(cur, hostOid);
      }

      case 'putHostThirdFromTop': {
        if (hostOid === undefined || hostObj?.zone !== 'battlefield') return cur;
        return putOnLibrary(cur, hostOid, 'top');
      }

      case 'setHostCreatureTypeUntilEot': {
        if (hostOid === undefined || hostObj?.zone !== 'battlefield') return cur;
        return addTypeChange(cur, srcOid, hostOid, {
          duration: 'endOfTurn',
          addSubtypes: [effect.subtypes?.[0] ?? 'Human'],
        });
      }

      case 'destroyTargetEnchantment': {
        if (targetOid === undefined) return cur;
        const tgt = tryObject(cur.state, targetOid);
        return tgt && tgt.zone === 'battlefield' ? destroyPermanent(cur, targetOid, 'destroyEffect') : cur;
      }

      case 'putAuraCounter': {
        const src = tryObject(cur.state, srcOid);
        if (!src || src.zone !== 'battlefield') return cur;
        return placeCounters(cur, srcOid, effect.counter ?? 'growth', n);
      }

      case 'removeAuraCounterPreventDamage': {
        if (hostOid === undefined || hostObj?.zone !== 'battlefield') return cur;
        const shield: ReplacementEffect = {
          id: preventionEffectId(cur.state.nextId),
          sourceOid: srcOid,
          controller: ctrl,
          timestamp: cur.state.nextId,
          duration: 'endOfTurn',
          selfReplacement: false,
          trigger: {
            kind: 'damage',
            toPlayer: null,
            toPermanent: hostOid,
            toController: null,
            toPermanentCardType: null,
            fromSource: null,
            fromSpellSource: null,
            combatOnly: false,
          },
          modification: { kind: 'preventDamage', amount: n },
        };
        return withState(cur, {
          ...cur.state,
          nextId: cur.state.nextId + 1,
          replacements: [...cur.state.replacements, shield],
        });
      }

      case 'removeHostCounter': {
        if (hostOid === undefined || hostObj?.zone !== 'battlefield') return cur;
        return removeCounters(cur, hostOid, effect.counter ?? 'stun', n).trace;
      }

      case 'sacrificeHostPumpTeam': {
        for (const oid of battlefieldOids(cur.state)) {
          if (controllerOf(cur.state, oid) === ctrl && isCreatureObject(cur.state, oid)) {
            cur = addEotPtMod(cur, srcOid, oid, p, t);
          }
        }
        return cur;
      }

      case 'upkeepHostControllerPayOrDamage': {
        const hostCtrl = hostOid !== undefined ? controllerOf(cur.state, hostOid) : opp;
        return applyDamage(cur, [
          noncombatDamage(cur.state, srcOid, ctrl, { kind: 'player', player: hostCtrl }, n),
        ]);
      }

      case 'upkeepHostControllerPayOrDamageAndTap': {
        const hostCtrl = hostOid !== undefined ? controllerOf(cur.state, hostOid) : opp;
        if (effect.manaCost !== undefined) {
          const paid = tryPayManaCost(cur, hostCtrl, effect.manaCost);
          cur = paid.trace;
          if (paid.paid) return cur;
        }
        cur = applyDamage(cur, [
          noncombatDamage(cur.state, srcOid, ctrl, { kind: 'player', player: hostCtrl }, n),
        ]);
        if (hostOid !== undefined && tryObject(cur.state, hostOid)?.zone === 'battlefield') {
          cur = tapObject(cur, hostOid);
        }
        return cur;
      }

      case 'upkeepHostControllerDiscardToUntap': {
        const hostCtrl = hostOid !== undefined ? controllerOf(cur.state, hostOid) : opp;
        const hand = playerOf(cur.state, hostCtrl).hand;
        if (hand.length > 0 && hostOid !== undefined && hostObj?.tapped === true) {
          const [idx, nextRng] = nextBelow(cur.state.rng, hand.length);
          cur = withState(cur, { ...cur.state, rng: nextRng });
          cur = discardFromHand(cur, hostCtrl, [hand[idx]!], null);
          cur = untapObject(cur, hostOid);
        }
        return cur;
      }

      case 'upkeepRevealTopLandDestroyElsePump': {
        if (hostOid === undefined || hostObj?.zone !== 'battlefield') return cur;
        const hostCtrl = controllerOf(cur.state, hostOid);
        const lib = playerOf(cur.state, hostCtrl).library;
        if (lib.length === 0) return addEotPtMod(cur, srcOid, hostOid, p, t);
        const topCard = tryObject(cur.state, lib[0]!)?.card;
        if (topCard?.kind === 'land') return destroyPermanent(cur, hostOid, 'destroyEffect');
        return addEotPtMod(cur, srcOid, hostOid, p, t);
      }

      case 'upkeepSacrificeHostUnlessPay': {
        if (hostOid === undefined || hostObj?.zone !== 'battlefield') return cur;
        const hostCtrl = controllerOf(cur.state, hostOid);
        const cost = hostObj.card.kind !== 'land' ? hostObj.card.manaCost : undefined;
        if (cost !== undefined) {
          const paid = tryPayManaCost(cur, hostCtrl, cost);
          cur = paid.trace;
          if (paid.paid) return cur;
        }
        return sacrificePermanent(cur, hostOid, hostCtrl);
      }

      case 'upkeepExileHostUnlessPayLife': {
        if (hostOid === undefined || hostObj?.zone !== 'battlefield') return cur;
        const hostCtrl = controllerOf(cur.state, hostOid);
        const lifeCost = effect.life ?? 2;
        if (playerOf(cur.state, hostCtrl).life > lifeCost) {
          return loseLife(cur, hostCtrl, lifeCost);
        }
        return moveObject(cur, hostOid, 'exile');
      }

      case 'upkeepSacrificeCreature': {
        const own = battlefieldOids(cur.state).find(
          (oid) => controllerOf(cur.state, oid) === ctrl && isCreatureObject(cur.state, oid),
        );
        return own !== undefined ? sacrificePermanent(cur, own, ctrl) : cur;
      }

      case 'upkeepCounterIfAttackedElseRemove': {
        if (hostOid === undefined || hostObj?.zone !== 'battlefield') return cur;
        return placeCounters(cur, hostOid, 'plusOnePlusOne', 1);
      }

      case 'endStepDestroyHostIfDidntAttack': {
        if (hostOid === undefined || hostObj?.zone !== 'battlefield') return cur;
        if (!(cur.state.turn.attackedThisTurn ?? []).some((e) => e.oid === hostOid)) {
          return destroyPermanent(cur, hostOid, 'destroyEffect');
        }
        return cur;
      }

      case 'endStepSacrificeAuraIfDidntAttack': {
        if ((cur.state.turn.attackedThisTurn ?? []).length === 0) {
          const auraObj = tryObject(cur.state, srcOid);
          if (auraObj && auraObj.zone === 'battlefield') return sacrificePermanent(cur, srcOid, ctrl);
        }
        return cur;
      }

      case 'endStepSacrificeAuraUnlessVoid': {
        if ((cur.state.turn.attackedThisTurn ?? []).length === 0) {
          const auraObj = tryObject(cur.state, srcOid);
          if (auraObj && auraObj.zone === 'battlefield') return sacrificePermanent(cur, srcOid, ctrl);
        }
        return cur;
      }

      case 'addAdditionalLandMana': {
        const hostCtrl = hostOid !== undefined ? controllerOf(cur.state, hostOid) : ctrl;
        const src = tryObject(cur.state, srcOid);
        const color: ManaColor =
          effect.chosenColor === true ? (src?.chosenColors?.[0] ?? 'G') : (effect.manaColor ?? 'G');
        return addManaToPool(cur, hostCtrl, srcOid, color, n);
      }

      case 'untapHost': {
        if (hostOid === undefined || hostObj?.zone !== 'battlefield') return cur;
        return untapObject(cur, hostOid);
      }

      case 'untapTargetPermanent': {
        if (targetOid === undefined) return cur;
        const tgt = tryObject(cur.state, targetOid);
        return tgt && tgt.zone === 'battlefield' ? untapObject(cur, targetOid) : cur;
      }

      case 'hostRegenerate': {
        if (hostOid === undefined || hostObj?.zone !== 'battlefield') return cur;
        return createRegenerationShield(cur, hostOid, ctrl);
      }

      case 'holdForRansomRelease': {
        const auraObj = tryObject(cur.state, srcOid);
        if (auraObj && auraObj.zone === 'battlefield') {
          const auraCtrl = controllerOf(cur.state, srcOid);
          cur = sacrificePermanent(cur, srcOid, auraCtrl);
          cur = drawCards(cur, auraCtrl, 1);
        }
        return cur;
      }

      case 'quietDisrepairModal':
        return gainLife(cur, ctrl, 2, false);

      case 'hostDealsDamageToTarget': {
        const dmgSource = hostOid ?? srcOid;
        if (targetOid === undefined) return cur;
        return applyDamage(cur, [
          noncombatDamage(cur.state, dmgSource, ctrl, { kind: 'permanent', oid: targetOid }, n),
        ]);
      }

      case 'bolster': {
        const ownCreatures = battlefieldOids(cur.state).filter(
          (oid) => controllerOf(cur.state, oid) === ctrl && isCreatureObject(cur.state, oid),
        );
        if (ownCreatures.length === 0) return cur;
        let least = ownCreatures[0]!;
        let minT = toughnessOf(cur.state, least) ?? 0;
        for (const oid of ownCreatures.slice(1)) {
          const tVal = toughnessOf(cur.state, oid) ?? 0;
          if (tVal < minT) {
            minT = tVal;
            least = oid;
          }
        }
        return placeCounters(cur, least, 'plusOnePlusOne', n);
      }
    }
  },
};

// ============================================================================
// 2. pareto36dStepTriggerAction
// ============================================================================

const stepTriggerExecution: EffectExecution<'pareto36dStepTriggerAction'> = {
  recheck: 'untargeted',
  apply: (effect: EffectOf<'pareto36dStepTriggerAction'>, ctx) => {
    let cur = ctx.trace;
    const srcOid = ctx.sourceOid;
    const ctrl = ctx.controller;
    const opp = opponentOf(ctrl);
    const active = cur.state.turn.active;
    const n = effect.amount ?? 1;
    const p = effect.power ?? 1;
    const t = effect.toughness ?? 1;
    const targetOid = targetOidOf(ctx.target);
    const targetPlayer = targetPlayerOf(ctx.target);

    switch (effect.mode) {
      case 'sanctuaryColorPair': {
        const hasA = effect.colorA !== undefined && controlsColorPermanent(cur.state, ctrl, effect.colorA);
        const hasB = effect.colorB !== undefined && controlsColorPermanent(cur.state, ctrl, effect.colorB);
        if (!hasA && !hasB) return cur;
        const both = hasA && hasB;
        if (effect.sanctuaryKind === 'damage') {
          const dmg = both ? (effect.secondaryAmount ?? 3) : n;
          const recipient: DamageRecipient =
            targetOid !== undefined
              ? { kind: 'permanent', oid: targetOid }
              : { kind: 'player', player: targetPlayer ?? opp };
          return applyDamage(cur, [noncombatDamage(cur.state, srcOid, ctrl, recipient, dmg)]);
        }
        if (effect.sanctuaryKind === 'loot') {
          cur = drawCards(cur, ctrl, both ? 2 : 1);
          const hand = playerOf(cur.state, ctrl).hand;
          if (hand.length > 0) cur = discardFromHand(cur, ctrl, [hand[hand.length - 1]!], null);
          return cur;
        }
        if (targetOid !== undefined) {
          const delta = both ? (effect.secondaryAmount ?? 5) : n;
          return addEotPtMod(cur, srcOid, targetOid, delta, delta);
        }
        return cur;
      }

      case 'oathCompareOpponents': {
        const other = opponentOf(active);
        switch (effect.oathKind) {
          case 'druids': {
            const activeCreatures = battlefieldOids(cur.state).filter(
              (oid) => controllerOf(cur.state, oid) === active && isCreatureObject(cur.state, oid),
            ).length;
            const otherCreatures = battlefieldOids(cur.state).filter(
              (oid) => controllerOf(cur.state, oid) === other && isCreatureObject(cur.state, oid),
            ).length;
            if (otherCreatures <= activeCreatures) return cur;
            for (const oid of [...playerOf(cur.state, active).library]) {
              const obj = tryObject(cur.state, oid);
              if (obj?.card.kind === 'creature') {
                return moveObject(cur, oid, 'battlefield', { controller: active });
              }
              cur = moveObject(cur, oid, 'graveyard');
            }
            return cur;
          }
          case 'ghouls': {
            const aGy = playerOf(cur.state, active).graveyard.filter(
              (oid) => tryObject(cur.state, oid)?.card.kind === 'creature',
            );
            const oGy = playerOf(cur.state, other).graveyard.filter(
              (oid) => tryObject(cur.state, oid)?.card.kind === 'creature',
            );
            return aGy.length > oGy.length && aGy.length > 0 ? moveObject(cur, aGy[0]!, 'hand') : cur;
          }
          case 'lieges': {
            const aLands = battlefieldOids(cur.state).filter(
              (oid) => controllerOf(cur.state, oid) === active && hasCardType(cur.state, oid, 'land'),
            ).length;
            const oLands = battlefieldOids(cur.state).filter(
              (oid) => controllerOf(cur.state, oid) === other && hasCardType(cur.state, oid, 'land'),
            ).length;
            if (oLands <= aLands) return cur;
            const basic = playerOf(cur.state, active).library.find((oid) => {
              const c = tryObject(cur.state, oid)?.card;
              return c?.kind === 'land' && (c.supertypes ?? []).includes('basic');
            });
            if (basic !== undefined) cur = moveObject(cur, basic, 'battlefield', { controller: active });
            return shuffleLibrary(cur, active);
          }
          case 'mages': {
            if (playerOf(cur.state, other).life > playerOf(cur.state, active).life) {
              return applyDamage(cur, [
                noncombatDamage(cur.state, srcOid, active, { kind: 'player', player: other }, 1),
              ]);
            }
            return cur;
          }
          case 'scholars': {
            if (playerOf(cur.state, other).hand.length > playerOf(cur.state, active).hand.length) {
              for (const oid of [...playerOf(cur.state, active).hand]) {
                cur = discardFromHand(cur, active, [oid], null);
              }
              return drawCards(cur, active, 3);
            }
            return cur;
          }
          default:
            return cur;
        }
      }

      case 'courtMonarchUpkeep': {
        const monarch = isMonarchOf(cur.state, ctrl);
        if (effect.courtKind === 'cunning') {
          return millCards(cur, targetPlayer ?? opp, monarch ? 10 : 2).trace;
        }
        if (effect.courtKind === 'ardenvale') {
          const gyCard =
            targetOid ??
            playerOf(cur.state, ctrl).graveyard.find((oid) => {
              const c = tryObject(cur.state, oid)?.card;
              return c !== undefined && c.kind !== 'instant' && c.kind !== 'sorcery' && cardManaValue(c) <= 3;
            });
          if (gyCard === undefined) return cur;
          return moveObject(cur, gyCard, monarch ? 'battlefield' : 'hand', { controller: ctrl });
        }
        const lib = playerOf(cur.state, targetPlayer ?? opp).library;
        if (lib.length === 0) return cur;
        const topOid = lib[0]!;
        cur = moveObject(cur, topOid, 'exile');
        return grantExileCastsThisTurn(cur, ctrl, [topOid]);
      }

      case 'combatShareKeywords': {
        const list = effect.keywords ?? ['flying'];
        const ownCreatures = battlefieldOids(cur.state).filter(
          (oid) => controllerOf(cur.state, oid) === ctrl && isCreatureObject(cur.state, oid),
        );
        if (ownCreatures.length === 0) return cur;
        const present: GrantableKeyword[] = [];
        for (const kw of list) {
          const found =
            effect.fromGraveyard === true
              ? playerOf(cur.state, ctrl).graveyard.some((oid) => {
                  const c = tryObject(cur.state, oid)?.card;
                  if (c?.kind !== 'creature') return false;
                  if (isGrantableKeywordAbilityKind(kw)) {
                    return (c.keywordAbilities ?? []).some((ka) => ka.kind === kw);
                  }
                  return c.keywords.includes(kw);
                })
              : ownCreatures.some((oid) =>
                  isGrantableKeywordAbilityKind(kw)
                    ? hasKeywordAbility(cur.state, oid, kw)
                    : hasKeyword(cur.state, oid, kw),
                );
          if (found) present.push(kw);
        }
        if (present.length === 0) return cur;
        for (const oid of ownCreatures) cur = addEotKeywords(cur, srcOid, oid, present);
        return cur;
      }

      case 'akromaKeywordBuff': {
        const list = effect.keywords ?? [
          'flying',
          'firstStrike',
          'doubleStrike',
          'deathtouch',
          'haste',
          'hexproof',
          'indestructible',
          'lifelink',
          'menace',
          'reach',
          'trample',
          'vigilance',
        ];
        for (const oid of battlefieldOids(cur.state)) {
          if (oid === srcOid || controllerOf(cur.state, oid) !== ctrl || !isCreatureObject(cur.state, oid))
            continue;
          let bonus = 0;
          for (const kw of list) {
            const has = isGrantableKeywordAbilityKind(kw)
              ? hasKeywordAbility(cur.state, oid, kw)
              : hasKeyword(cur.state, oid, kw);
            if (has) bonus += 1;
          }
          if (bonus > 0) cur = addEotPtMod(cur, srcOid, oid, bonus, bonus);
        }
        return cur;
      }

      case 'stepDiscover':
        return discoverN(cur, ctrl, n);

      case 'stepImpulseExileOpponentsTop':
      case 'stepUpkeepRandomOpponentImpulse': {
        const lib = playerOf(cur.state, opp).library;
        if (lib.length === 0) return cur;
        const topOid = lib[0]!;
        cur = moveObject(cur, topOid, 'exile');
        return grantExileCastsThisTurn(cur, ctrl, [topOid]);
      }

      case 'stepPostcombatLookTopLossExile': {
        const lost = cur.state.turn.lifeLostThisTurn[opp] ?? 0;
        if (lost <= 0) return cur;
        const lib = playerOf(cur.state, ctrl).library;
        const count = Math.min(lost, lib.length);
        if (count <= 0) return cur;
        const chosen = lib[0]!;
        const rest = lib.slice(1, count);
        cur = moveObject(cur, chosen, 'exile');
        cur = grantExileCastsThisTurn(cur, ctrl, [chosen]);
        for (const oid of rest) cur = putOnLibrary(cur, oid, 'bottom');
        return cur;
      }

      case 'stepUpkeepRevealTopAllCreaturesToBf': {
        const top0 = playerOf(cur.state, 0).library[0];
        const top1 = playerOf(cur.state, 1).library[0];
        if (top0 === undefined || top1 === undefined) return cur;
        if (
          tryObject(cur.state, top0)?.card.kind === 'creature' &&
          tryObject(cur.state, top1)?.card.kind === 'creature'
        ) {
          cur = moveObject(cur, top0, 'battlefield', { controller: 0 });
          cur = moveObject(cur, top1, 'battlefield', { controller: 1 });
        }
        return cur;
      }

      case 'stepUpkeepRevealTopPermanentToBf': {
        const top = playerOf(cur.state, active).library[0];
        if (top === undefined) return cur;
        const kind = tryObject(cur.state, top)?.card.kind;
        if (kind === 'artifact' || kind === 'creature' || kind === 'enchantment' || kind === 'land') {
          return moveObject(cur, top, 'battlefield', { controller: active });
        }
        return cur;
      }

      case 'stepUpkeepExileTopGreaterMvExtraTurn': {
        const top0 = playerOf(cur.state, 0).library[0];
        const top1 = playerOf(cur.state, 1).library[0];
        if (top0 === undefined || top1 === undefined) return cur;
        const c0 = tryObject(cur.state, top0)?.card;
        const c1 = tryObject(cur.state, top1)?.card;
        if (!c0 || !c1) return cur;
        const mv0 = cardManaValue(c0);
        const mv1 = cardManaValue(c1);
        cur = moveObject(cur, top0, 'exile');
        cur = moveObject(cur, top1, 'exile');
        if (mv0 !== mv1) {
          const winner: PlayerId = mv0 > mv1 ? 0 : 1;
          cur = withState(cur, {
            ...cur.state,
            extraTurnSequence: {
              queue: [...(cur.state.extraTurnSequence?.queue ?? []), winner],
              resume: cur.state.extraTurnSequence?.resume ?? opponentOf(cur.state.turn.active),
            },
          });
        }
        return cur;
      }

      case 'stepUpkeepTripleTriad': {
        const ownTop = playerOf(cur.state, ctrl).library[0];
        const oppTop = playerOf(cur.state, opp).library[0];
        const grant: ObjectId[] = [];
        let ownMv = -1;
        if (ownTop !== undefined) {
          const c = tryObject(cur.state, ownTop)?.card;
          if (c) ownMv = cardManaValue(c);
          cur = moveObject(cur, ownTop, 'exile');
          grant.push(ownTop);
        }
        if (oppTop !== undefined) {
          const c = tryObject(cur.state, oppTop)?.card;
          const oppMv = c ? cardManaValue(c) : 99;
          cur = moveObject(cur, oppTop, 'exile');
          if (oppMv < ownMv) grant.push(oppTop);
        }
        return grant.length > 0 ? grantExileCastsThisTurn(cur, ctrl, grant) : cur;
      }

      case 'stepUpkeepProtectionRacket': {
        const top = playerOf(cur.state, ctrl).library[0];
        return top !== undefined ? moveObject(cur, top, 'hand') : cur;
      }

      case 'stepUpkeepPreferredSelection': {
        const lib = playerOf(cur.state, ctrl).library;
        return lib.length > 0 ? putOnLibrary(cur, lib[0]!, 'bottom') : cur;
      }

      case 'stepUpkeepShapeshifterMarrow': {
        const top = playerOf(cur.state, opp).library[0];
        if (top === undefined) return cur;
        const topCard = tryObject(cur.state, top)?.card;
        if (topCard?.kind === 'creature') {
          cur = moveObject(cur, top, 'graveyard');
          cur = addPtSet(cur, srcOid, srcOid, topCard.power, topCard.toughness, 'permanent');
        }
        return cur;
      }

      case 'stepUpkeepFreeCastFromHandOrScry':
        return surveilCards(cur, ctrl, 1);

      case 'stepUpkeepAetherRift': {
        const hand = playerOf(cur.state, ctrl).hand;
        if (hand.length === 0) return cur;
        const [idx, nextRng] = nextBelow(cur.state.rng, hand.length);
        cur = withState(cur, { ...cur.state, rng: nextRng });
        const chosen = hand[idx]!;
        const isCreature = tryObject(cur.state, chosen)?.card.kind === 'creature';
        cur = discardFromHand(cur, ctrl, [chosen], null);
        if (isCreature) cur = moveObject(cur, chosen, 'battlefield', { controller: ctrl });
        return cur;
      }

      case 'stepCombatFreeCastInstantSorcery': {
        const wizCount = battlefieldOids(cur.state).filter((oid) => {
          const o = tryObject(cur.state, oid);
          return (
            o !== undefined &&
            controllerOf(cur.state, oid) === ctrl &&
            hasSubtype(cur.state, oid, 'Wizard') &&
            (o.card.supertypes ?? []).includes('legendary')
          );
        }).length;
        const maxMv = wizCount * 2;
        const spell = playerOf(cur.state, ctrl).hand.find((oid) => {
          const c = tryObject(cur.state, oid)?.card;
          return (
            c !== undefined && (c.kind === 'instant' || c.kind === 'sorcery') && cardManaValue(c) <= maxMv
          );
        });
        if (spell !== undefined) {
          cur = moveObject(cur, spell, 'exile');
          cur = grantExileCastsThisTurn(cur, ctrl, [spell]);
        }
        return cur;
      }

      case 'stepEndLookTopArtifactEntered': {
        if (cur.state.turn.artifactEnteredThisTurn?.[ctrl] !== true) return cur;
        const lib = playerOf(cur.state, ctrl).library;
        if (lib.length === 0) return cur;
        cur = moveObject(cur, lib[0]!, 'hand');
        const nextTop = playerOf(cur.state, ctrl).library[0];
        if (nextTop !== undefined) cur = moveObject(cur, nextTop, 'graveyard');
        return cur;
      }

      case 'stepEndReturnCreatureLessPowerFinality': {
        const srcPow = isCreatureObject(cur.state, srcOid) ? (powerOf(cur.state, srcOid) ?? 3) : 3;
        const cardOid =
          targetOid ??
          playerOf(cur.state, ctrl).graveyard.find((oid) => {
            const c = tryObject(cur.state, oid)?.card;
            return c?.kind === 'creature' && c.power < srcPow;
          });
        if (cardOid === undefined) return cur;
        cur = moveObject(cur, cardOid, 'battlefield', { controller: ctrl });
        return placeCounters(cur, cardOid, 'finality', 1);
      }

      case 'stepEndPayReturnMvLifeGained': {
        const gained = cur.state.turn.lifeGainedThisTurn?.[ctrl] ?? 0;
        if (effect.manaCost !== undefined) {
          const paid = tryPayManaCost(cur, ctrl, effect.manaCost);
          cur = paid.trace;
          if (!paid.paid) return cur;
        }
        const cardOid =
          targetOid ??
          playerOf(cur.state, ctrl).graveyard.find((oid) => {
            const c = tryObject(cur.state, oid)?.card;
            return c?.kind === 'creature' && cardManaValue(c) <= gained;
          });
        return cardOid !== undefined ? moveObject(cur, cardOid, 'battlefield', { controller: ctrl }) : cur;
      }

      case 'stepCombatReturnSubtypeFinality': {
        const sub = effect.subtype ?? 'Pirate';
        const cardOid =
          targetOid ??
          playerOf(cur.state, ctrl).graveyard.find((oid) => {
            const c = tryObject(cur.state, oid)?.card;
            return c?.kind === 'creature' && (c.subtypes ?? []).includes(sub);
          });
        if (cardOid === undefined) return cur;
        cur = moveObject(cur, cardOid, 'battlefield', { controller: ctrl });
        cur = placeCounters(cur, cardOid, 'finality', 1);
        cur = addPtSet(cur, srcOid, cardOid, p, t, 'permanent');
        return addEotKeywords(cur, srcOid, cardOid, ['haste']);
      }

      case 'stepUpkeepReturnCreatureHasteExileEot': {
        const cardOid =
          targetOid ??
          playerOf(cur.state, ctrl).graveyard.find(
            (oid) => tryObject(cur.state, oid)?.card.kind === 'creature',
          );
        if (cardOid === undefined) return cur;
        cur = moveObject(cur, cardOid, 'battlefield', { controller: ctrl });
        return addEotKeywords(cur, srcOid, cardOid, ['haste']);
      }

      case 'stepEndExileNontokensReturnNextUpkeep':
      case 'stepEndSacrificeToPolymorph':
      case 'stepEndSacrificeToLookTopPutCreature':
      case 'stepEndSacrificeEnchantmentTutorCreature':
      case 'stepEndReturnPermanentSacSameType':
      case 'stepCombatDiscardDrawOnDamage':
      case 'stepCombatChampionsTax':
      case 'stepUpkeepExchangeControl':
      case 'stepEndDesolationLandSac':
      case 'stepDelayedReturnCard':
      case 'stepDelayedSacrificeTokens':
        return cur;

      case 'stepEndBraidsSacrifice': {
        const sac = battlefieldOids(cur.state).find(
          (oid) => controllerOf(cur.state, oid) === ctrl && oid !== srcOid,
        );
        if (sac === undefined) return cur;
        cur = sacrificePermanent(cur, sac, ctrl);
        cur = loseLife(cur, opp, 2);
        return drawCards(cur, ctrl, 1);
      }

      case 'stepUpkeepSacrificeUnlessLands': {
        const sub = effect.subtype ?? 'Island';
        const lands = battlefieldOids(cur.state).filter(
          (oid) => controllerOf(cur.state, oid) === ctrl && hasSubtype(cur.state, oid, sub),
        );
        if (lands.length >= n) {
          for (const oid of lands.slice(0, n)) cur = sacrificePermanent(cur, oid, ctrl);
          return cur;
        }
        const src = tryObject(cur.state, srcOid);
        return src && src.zone === 'battlefield' ? destroyPermanent(cur, srcOid, 'destroyEffect') : cur;
      }

      case 'stepEndDestroyAllSubtype': {
        const sub = effect.subtype ?? 'Goblin';
        for (const oid of battlefieldOids(cur.state)) {
          if (hasSubtype(cur.state, oid, sub)) cur = destroyPermanent(cur, oid, 'destroyEffect');
        }
        return cur;
      }

      case 'stepEndDamageUnlessSacrifice': {
        if (targetOid === undefined) return cur;
        const tgt = tryObject(cur.state, targetOid);
        if (!tgt || tgt.zone !== 'battlefield') return cur;
        const tgtCtrl = controllerOf(cur.state, targetOid);
        const mv = cardManaValue(tgt.card);
        return mv > 0
          ? applyDamage(cur, [
              noncombatDamage(cur.state, targetOid, tgtCtrl, { kind: 'player', player: tgtCtrl }, mv),
            ])
          : cur;
      }

      case 'stepUpkeepDefenseOfTheHeart': {
        const oppCreatures = battlefieldOids(cur.state).filter(
          (oid) => controllerOf(cur.state, oid) === opp && isCreatureObject(cur.state, oid),
        ).length;
        if (oppCreatures < 3) return cur;
        const src = tryObject(cur.state, srcOid);
        if (src && src.zone === 'battlefield') cur = sacrificePermanent(cur, srcOid, ctrl);
        let put = 0;
        for (const oid of [...playerOf(cur.state, ctrl).library]) {
          if (put >= 2) break;
          if (tryObject(cur.state, oid)?.card.kind === 'creature') {
            cur = moveObject(cur, oid, 'battlefield', { controller: ctrl });
            put += 1;
          }
        }
        return shuffleLibrary(cur, ctrl);
      }

      case 'stepEndPutSubtypeFromHandIfCounters': {
        const src = tryObject(cur.state, srcOid);
        if (!src || counterCount(src.counters, effect.counter ?? 'quest') < n) return cur;
        const allowed = new Set(effect.subtypes ?? ['Kraken', 'Leviathan', 'Octopus', 'Serpent']);
        const pick = playerOf(cur.state, ctrl).hand.find((oid) => {
          const c = tryObject(cur.state, oid)?.card;
          return c?.kind === 'creature' && (c.subtypes ?? []).some((s) => allowed.has(s));
        });
        return pick !== undefined ? moveObject(cur, pick, 'battlefield', { controller: ctrl }) : cur;
      }

      case 'stepUpkeepPutExiledCreatureFinality': {
        const src = tryObject(cur.state, srcOid);
        const exiledRef = (src?.linkedExile ?? []).find(
          (ref) =>
            tryObject(cur.state, ref.oid)?.zone === 'exile' &&
            tryObject(cur.state, ref.oid)?.card.kind === 'creature',
        );
        if (exiledRef === undefined) return cur;
        cur = moveObject(cur, exiledRef.oid, 'battlefield', { controller: ctrl });
        return placeCounters(cur, exiledRef.oid, 'finality', 1);
      }

      case 'stepCombatSacrificeOtherPumpTrample': {
        const other = battlefieldOids(cur.state).find(
          (oid) =>
            oid !== srcOid && controllerOf(cur.state, oid) === ctrl && isCreatureObject(cur.state, oid),
        );
        if (other === undefined) return cur;
        cur = sacrificePermanent(cur, other, ctrl);
        cur = addEotPtMod(cur, srcOid, srcOid, p, t);
        return addEotKeywords(cur, srcOid, srcOid, ['trample']);
      }

      case 'stepCombatMillThresholdPump': {
        cur = millCards(cur, ctrl, 1).trace;
        const gyCreatures = playerOf(cur.state, ctrl).graveyard.filter(
          (oid) => tryObject(cur.state, oid)?.card.kind === 'creature',
        ).length;
        if (gyCreatures >= 4 && targetOid !== undefined) {
          cur = placeCounters(cur, targetOid, 'plusOnePlusOne', 1);
          cur = addEotKeywords(cur, srcOid, targetOid, ['deathtouch']);
        }
        return cur;
      }

      case 'stepFirstMainSacrificeNameDiscard': {
        const own = battlefieldOids(cur.state).find(
          (oid) => controllerOf(cur.state, oid) === ctrl && isCreatureObject(cur.state, oid),
        );
        if (own === undefined) return cur;
        cur = sacrificePermanent(cur, own, ctrl);
        const pTarget = targetPlayer ?? opp;
        const nonland = playerOf(cur.state, pTarget).hand.find(
          (oid) => tryObject(cur.state, oid)?.card.kind !== 'land',
        );
        if (nonland !== undefined) {
          const name = tryObject(cur.state, nonland)?.card.name;
          for (const oid of [...playerOf(cur.state, pTarget).hand]) {
            if (tryObject(cur.state, oid)?.card.name === name)
              cur = discardFromHand(cur, pTarget, [oid], null);
          }
        }
        return cur;
      }

      case 'stepEndSurveilThresholdDrain': {
        cur = surveilCards(cur, ctrl, n);
        if (playerOf(cur.state, ctrl).graveyard.length >= 7) {
          const src = tryObject(cur.state, srcOid);
          if (src && src.zone === 'battlefield') cur = sacrificePermanent(cur, srcOid, ctrl);
          cur = applyDamage(cur, [
            noncombatDamage(cur.state, srcOid, ctrl, { kind: 'player', player: opp }, 2),
          ]);
          cur = gainLife(cur, ctrl, 2, false);
        }
        return cur;
      }

      case 'stepEndAssimilateGraveyardCreature': {
        const cardOid =
          targetOid ??
          playerOf(cur.state, opp).graveyard.find(
            (oid) => tryObject(cur.state, oid)?.card.kind === 'creature',
          ) ??
          playerOf(cur.state, ctrl).graveyard.find(
            (oid) => tryObject(cur.state, oid)?.card.kind === 'creature',
          );
        if (cardOid === undefined) return cur;
        cur = moveObject(cur, cardOid, 'battlefield', { controller: ctrl });
        return placeCounters(cur, cardOid, 'plusOnePlusOne', 1);
      }

      case 'stepUpkeepDescentCountersTreasureDamage': {
        cur = placeCounters(cur, srcOid, 'descent', n);
        const src = tryObject(cur.state, srcOid);
        const x = src ? counterCount(src.counters, 'descent') : n;
        for (const pl of [0, 1] as const) {
          for (let i = 0; i < x; i += 1) {
            cur = createToken(cur, pl, STANDARD_TREASURE_TOKEN);
          }
        }
        return x > 0
          ? applyDamage(cur, [
              noncombatDamage(cur.state, srcOid, ctrl, { kind: 'player', player: 0 }, x),
              noncombatDamage(cur.state, srcOid, ctrl, { kind: 'player', player: 1 }, x),
            ])
          : cur;
      }

      case 'stepUpkeepPutCounterSetPtAndFlying': {
        if (targetOid === undefined) return cur;
        cur = placeCounters(cur, targetOid, effect.counter ?? 'wing', 1);
        cur = addPtSet(cur, srcOid, targetOid, p, t, 'permanent');
        return addEotKeywords(cur, srcOid, targetOid, ['flying']);
      }

      case 'stepUpkeepFloodCounterIsland': {
        const nonIsland = battlefieldOids(cur.state).find(
          (oid) =>
            controllerOf(cur.state, oid) === active &&
            hasCardType(cur.state, oid, 'land') &&
            !hasSubtype(cur.state, oid, 'Island'),
        );
        if (nonIsland === undefined) return cur;
        cur = placeCounters(cur, nonIsland, 'flood', 1);
        return addTypeChange(cur, srcOid, nonIsland, {
          duration: 'permanent',
          replaceLandTypesWithBasic: 'Island',
        });
      }

      case 'stepUpkeepMoveCounterOntoSelf': {
        if (targetOid === undefined) return cur;
        const tgt = tryObject(cur.state, targetOid);
        if (!tgt || counterCount(tgt.counters, 'plusOnePlusOne') <= 0) return cur;
        cur = removeCounters(cur, targetOid, 'plusOnePlusOne', 1).trace;
        return placeCounters(cur, srcOid, 'plusOnePlusOne', 1);
      }

      case 'stepUpkeepCoinFlipCounter': {
        const [val, nextRng] = nextBelow(cur.state.rng, 2);
        cur = withState(cur, { ...cur.state, rng: nextRng });
        return val === 0
          ? placeCounters(cur, srcOid, 'plusOnePlusOne', 1)
          : removeCounters(cur, srcOid, 'plusOnePlusOne', 1).trace;
      }

      case 'stepEndDealtDamageCounter': {
        const src = tryObject(cur.state, srcOid);
        if (!src || src.damage <= 0) return cur;
        return placeCounters(cur, srcOid, 'plusOnePlusOne', 1);
      }

      case 'stepFirstMainCounterAddMana': {
        cur = placeCounters(cur, srcOid, 'plusOnePlusOne', 1);
        const src = tryObject(cur.state, srcOid);
        const total = src
          ? Object.values(src.counters).reduce<number>((sum, v) => sum + (typeof v === 'number' ? v : 0), 0)
          : 1;
        const color: ManaColor = effect.manaColor ?? 'G';
        return total > 0 ? addManaToPool(cur, ctrl, srcOid, color, total) : cur;
      }

      case 'stepFirstMainOpponentCounterMana': {
        cur = placeCounters(cur, srcOid, 'plusOnePlusOne', 1);
        const src = tryObject(cur.state, srcOid);
        const total = src
          ? Object.values(src.counters).reduce<number>((sum, v) => sum + (typeof v === 'number' ? v : 0), 0)
          : 1;
        return total > 0 ? addManaToPool(cur, active, srcOid, 'C', total) : cur;
      }

      case 'stepUpkeepMillLibraryEmptyRefill': {
        cur = millCards(cur, ctrl, n).trace;
        if (playerOf(cur.state, ctrl).library.length === 0) {
          const src = tryObject(cur.state, srcOid);
          if (src && src.zone === 'battlefield') cur = moveObject(cur, srcOid, 'exile');
          const gy = [...playerOf(cur.state, ctrl).graveyard].slice(0, 5);
          for (const oid of gy) cur = putOnLibrary(cur, oid, 'top');
        }
        return cur;
      }

      case 'stepUpkeepMayaelAria': {
        const own = battlefieldOids(cur.state).filter(
          (oid) => controllerOf(cur.state, oid) === ctrl && isCreatureObject(cur.state, oid),
        );
        if (own.some((oid) => (powerOf(cur.state, oid) ?? 0) >= 5)) {
          for (const oid of own) cur = placeCounters(cur, oid, 'plusOnePlusOne', 1);
        }
        if (own.some((oid) => (powerOf(cur.state, oid) ?? 0) >= 10)) {
          cur = gainLife(cur, ctrl, 10, false);
        }
        if (own.some((oid) => (powerOf(cur.state, oid) ?? 0) >= 20)) {
          cur = endGameWith(cur, ctrl, opponentOf(ctrl), 'spellOrAbility');
        }
        return cur;
      }

      case 'stepUpkeepDragonColorsWin': {
        const sub = effect.subtype ?? 'Dragon';
        let coloredCount = 0;
        for (const color of ['W', 'U', 'B', 'R', 'G'] as const) {
          const pick = battlefieldOids(cur.state).find(
            (oid) =>
              controllerOf(cur.state, oid) === ctrl &&
              hasSubtype(cur.state, oid, sub) &&
              characteristicsOf(cur.state, oid).colors.includes(color),
          );
          if (pick !== undefined) {
            cur = placeCounters(cur, pick, 'plusOnePlusOne', 1);
            coloredCount += 1;
          }
        }
        return coloredCount >= 5 ? endGameWith(cur, ctrl, opponentOf(ctrl), 'spellOrAbility') : cur;
      }

      case 'stepUpkeepTargetPowerPumpSacEot': {
        if (targetOid === undefined) return cur;
        const count = battlefieldOids(cur.state).filter(
          (oid) => controllerOf(cur.state, oid) === ctrl && isCreatureObject(cur.state, oid),
        ).length;
        return count > 0 ? addEotPtMod(cur, srcOid, targetOid, count, count) : cur;
      }

      case 'stepCombatProftDrawnCounters': {
        const drawn = cur.state.turn.cardsDrawnThisTurn?.[ctrl] ?? 0;
        if (drawn <= 1 || targetOid === undefined) return cur;
        return placeCounters(cur, targetOid, 'plusOnePlusOne', drawn - 1);
      }

      case 'stepCombatBecomeCopy': {
        if (targetOid === undefined) return cur;
        const tgtChars = characteristicsOf(cur.state, targetOid);
        if (effect.copyVariant === 'facetaker') {
          return addPtSet(cur, srcOid, srcOid, 1, 4, 'endOfTurn');
        }
        cur = addPtSet(cur, srcOid, srcOid, tgtChars.power ?? 2, tgtChars.toughness ?? 2, 'endOfTurn');
        if (effect.copyVariant === 'gogo') {
          cur = addEotPtMod(cur, srcOid, srcOid, 2, 0);
          cur = addEotPtMod(cur, srcOid, targetOid, 2, 0);
          cur = addEotKeywords(cur, srcOid, srcOid, ['haste']);
          cur = addEotKeywords(cur, srcOid, targetOid, ['haste']);
        }
        return cur;
      }

      case 'stepCombatVesuvanDrifter': {
        const top = playerOf(cur.state, ctrl).library[0];
        if (top === undefined) return cur;
        const c = tryObject(cur.state, top)?.card;
        if (c?.kind === 'creature') {
          cur = addPtSet(cur, srcOid, srcOid, c.power, c.toughness, 'endOfTurn');
          cur = addEotKeywords(cur, srcOid, srcOid, ['flying']);
        }
        return cur;
      }

      case 'stepCombatTapTwoPumpGoad': {
        const untapped = battlefieldOids(cur.state).filter((oid) => {
          const o = tryObject(cur.state, oid);
          return (
            o !== undefined &&
            controllerOf(cur.state, oid) === ctrl &&
            isCreatureObject(cur.state, oid) &&
            !o.tapped
          );
        });
        if (untapped.length < 2 || targetOid === undefined) return cur;
        cur = tapObject(cur, untapped[0]!);
        cur = tapObject(cur, untapped[1]!);
        cur = addEotPtMod(cur, srcOid, targetOid, p, t);
        cur = addEotKeywords(cur, srcOid, targetOid, ['trample']);
        return goadPermanent(cur, targetOid, ctrl);
      }

      case 'stepCombatAlacrianMountVehicle': {
        if (targetOid === undefined) return cur;
        const obj = tryObject(cur.state, targetOid);
        if (!obj || obj.zone !== 'battlefield') return cur;
        if (hasSubtype(cur.state, targetOid, 'Mount')) {
          cur = updateObj(cur, targetOid, (o) => ({ ...o, saddledThisTurn: true }));
        }
        if (hasSubtype(cur.state, targetOid, 'Vehicle')) {
          cur = addTypeChange(cur, srcOid, targetOid, {
            duration: 'endOfTurn',
            addCardTypes: ['creature'],
          });
        }
        return cur;
      }

      case 'stepCombatLifeAboveStartingTeamPump': {
        const starting = 20;
        if (playerOf(cur.state, ctrl).life < starting + n) return cur;
        for (const oid of battlefieldOids(cur.state)) {
          if (controllerOf(cur.state, oid) === ctrl && isCreatureObject(cur.state, oid)) {
            cur = addEotPtMod(cur, srcOid, oid, p, t);
            cur = addEotKeywords(cur, srcOid, oid, ['vigilance']);
          }
        }
        return cur;
      }

      case 'stepCombatWebOfInertia': {
        const gy = playerOf(cur.state, active).graveyard;
        return gy.length > 0 ? moveObject(cur, gy[0]!, 'exile') : cur;
      }

      case 'stepCombatPeaceInOurTime': {
        cur = drawCards(cur, active, 1);
        return placeCounters(cur, srcOid, 'charge', 1);
      }

      case 'stepPostcombatExtraBeginningPhase': {
        for (const oid of battlefieldOids(cur.state)) {
          const o = tryObject(cur.state, oid);
          if (o && controllerOf(cur.state, oid) === ctrl && o.tapped) {
            cur = untapObject(cur, oid);
          }
        }
        return drawCards(cur, ctrl, 1);
      }

      case 'stepPostcombatDrawLosePerDamagedOpponent': {
        const damaged = (cur.state.turn.combatDamageDealtPlayersByObject ?? []).some((e) => e.player === opp)
          ? 1
          : 0;
        if (damaged <= 0) return cur;
        cur = drawCards(cur, ctrl, damaged);
        return loseLife(cur, ctrl, damaged);
      }

      case 'stepEndPayMillPerSubtype': {
        if (effect.manaCost !== undefined) {
          const paid = tryPayManaCost(cur, ctrl, effect.manaCost);
          cur = paid.trace;
          if (!paid.paid) return cur;
        }
        const sub = effect.subtype ?? 'Shrine';
        const count = battlefieldOids(cur.state).filter(
          (oid) => controllerOf(cur.state, oid) === ctrl && hasSubtype(cur.state, oid, sub),
        ).length;
        return count > 0 ? millCards(cur, targetPlayer ?? opp, count).trace : cur;
      }

      case 'stepEndBookwormDrawDiscard': {
        cur = drawCards(cur, ctrl, 1);
        const hand = playerOf(cur.state, ctrl).hand;
        if (hand.length > 0) cur = discardFromHand(cur, ctrl, [hand[hand.length - 1]!], null);
        return cur;
      }

      case 'stepEndEmergentAnimate': {
        if ((cur.state.turn.spellsCastThisTurn?.[ctrl] ?? 0) > 0) return cur;
        if (isCreatureObject(cur.state, srcOid)) return cur;
        cur = addTypeChange(cur, srcOid, srcOid, {
          duration: 'permanent',
          addCardTypes: ['creature'],
          addSubtypes: ['Spirit'],
        });
        cur = addPtSet(cur, srcOid, srcOid, p, t, 'permanent');
        return addEotKeywords(cur, srcOid, srcOid, ['flying']);
      }

      case 'stepEndPalantirInfluence': {
        cur = placeCounters(cur, srcOid, 'influence', 1);
        cur = surveilCards(cur, ctrl, 2);
        const src = tryObject(cur.state, srcOid);
        const x = src ? counterCount(src.counters, 'influence') : 1;
        const milled = millCards(cur, ctrl, x);
        cur = milled.trace;
        const totalMv = milled.milled.reduce((sum, oid) => {
          const c = tryObject(cur.state, oid)?.card;
          return sum + (c ? cardManaValue(c) : 0);
        }, 0);
        return totalMv > 0 ? loseLife(cur, targetPlayer ?? opp, totalMv) : cur;
      }

      case 'stepEndParkerLuckReveal': {
        const top0 = playerOf(cur.state, 0).library[0];
        const top1 = playerOf(cur.state, 1).library[0];
        const c0 = top0 !== undefined ? tryObject(cur.state, top0)?.card : undefined;
        const c1 = top1 !== undefined ? tryObject(cur.state, top1)?.card : undefined;
        const mv0 = c0 ? cardManaValue(c0) : 0;
        const mv1 = c1 ? cardManaValue(c1) : 0;
        if (mv1 > 0) cur = loseLife(cur, 0, mv1);
        if (mv0 > 0) cur = loseLife(cur, 1, mv0);
        if (top0 !== undefined) cur = moveObject(cur, top0, 'hand');
        if (top1 !== undefined) cur = moveObject(cur, top1, 'hand');
        return cur;
      }

      case 'stepUpkeepCreepingDread': {
        let ctrlType: string | undefined;
        const ctrlHand = playerOf(cur.state, ctrl).hand;
        if (ctrlHand.length > 0) {
          ctrlType = tryObject(cur.state, ctrlHand[0]!)?.card.kind;
          cur = discardFromHand(cur, ctrl, [ctrlHand[0]!], null);
        }
        const oppHand = playerOf(cur.state, opp).hand;
        if (oppHand.length > 0) {
          const oppType = tryObject(cur.state, oppHand[0]!)?.card.kind;
          cur = discardFromHand(cur, opp, [oppHand[0]!], null);
          if (ctrlType !== undefined && oppType === ctrlType) cur = loseLife(cur, opp, 3);
        }
        return cur;
      }

      case 'stepUpkeepLavabrinkDoom': {
        cur = placeCounters(cur, srcOid, 'doom', 1);
        const src = tryObject(cur.state, srcOid);
        if (src && counterCount(src.counters, 'doom') >= 3) {
          cur = sacrificePermanent(cur, srcOid, ctrl);
          const dmg = battlefieldOids(cur.state)
            .filter((oid) => isCreatureObject(cur.state, oid))
            .map((oid) => noncombatDamage(cur.state, srcOid, ctrl, { kind: 'permanent', oid }, 6));
          if (dmg.length > 0) cur = applyDamage(cur, dmg);
        }
        return cur;
      }

      case 'stepUpkeepMalignantDrawDamage': {
        const src = tryObject(cur.state, srcOid);
        const x = src ? counterCount(src.counters, 'growth') : 0;
        if (x <= 0) return cur;
        cur = drawCards(cur, active, x);
        return applyDamage(cur, [
          noncombatDamage(cur.state, srcOid, ctrl, { kind: 'player', player: active }, x),
        ]);
      }

      case 'stepEndMagmaticCoreDamage': {
        const src = tryObject(cur.state, srcOid);
        const x = src ? counterCount(src.counters, 'age') : 0;
        if (x <= 0 || targetOid === undefined) return cur;
        return applyDamage(cur, [
          noncombatDamage(cur.state, srcOid, ctrl, { kind: 'permanent', oid: targetOid }, x),
        ]);
      }

      case 'stepFirstMainTapToTransform': {
        const untapped = battlefieldOids(cur.state).filter((oid) => {
          const o = tryObject(cur.state, oid);
          return (
            o !== undefined &&
            controllerOf(cur.state, oid) === ctrl &&
            (hasCardType(cur.state, oid, 'artifact') || isCreatureObject(cur.state, oid)) &&
            !o.tapped
          );
        });
        if (untapped.length < n) return cur;
        for (const oid of untapped.slice(0, n)) cur = tapObject(cur, oid);
        const srcObj = tryObject(cur.state, srcOid);
        return srcObj !== undefined ? transformSourceOf(cur, { sourceCard: srcObj.card }, srcOid) : cur;
      }

      case 'stepFirstMainPayToTransform': {
        if (effect.manaCost !== undefined) {
          const paid = tryPayManaCost(cur, ctrl, effect.manaCost);
          cur = paid.trace;
          if (!paid.paid) return cur;
        }
        const srcObj = tryObject(cur.state, srcOid);
        return srcObj !== undefined ? transformSourceOf(cur, { sourceCard: srcObj.card }, srcOid) : cur;
      }

      case 'stepOpponentUpkeepEmptyHandDamage': {
        if (playerOf(cur.state, active).hand.length > n) return cur;
        return applyDamage(cur, [
          noncombatDamage(
            cur.state,
            srcOid,
            ctrl,
            { kind: 'player', player: active },
            effect.secondaryAmount ?? 2,
          ),
        ]);
      }

      case 'stepOpponentUpkeepExileNextDraw': {
        const top = playerOf(cur.state, active).library[0];
        if (top === undefined) return cur;
        cur = moveObject(cur, top, 'exile');
        return grantExileCastsThisTurn(cur, active, [top]);
      }

      case 'stepDrawStepSylvanLibrary': {
        cur = drawCards(cur, ctrl, 2);
        for (let i = 0; i < 2; i += 1) {
          const hand = playerOf(cur.state, ctrl).hand;
          if (hand.length === 0) break;
          if (playerOf(cur.state, ctrl).life > 8) {
            cur = loseLife(cur, ctrl, 4);
          } else {
            cur = putOnLibrary(cur, hand[hand.length - 1]!, 'top');
          }
        }
        return cur;
      }

      case 'stepUpkeepHedronAlignment': {
        const name = tryObject(cur.state, srcOid)?.card.name;
        if (name === undefined) return cur;
        const inBf = battlefieldOids(cur.state).some((oid) => {
          const o = tryObject(cur.state, oid);
          return o !== undefined && o.owner === ctrl && o.card.name === name;
        });
        const inHand = playerOf(cur.state, ctrl).hand.some(
          (oid) => tryObject(cur.state, oid)?.card.name === name,
        );
        const inGy = playerOf(cur.state, ctrl).graveyard.some(
          (oid) => tryObject(cur.state, oid)?.card.name === name,
        );
        const inExile = cur.state.exile.some((oid) => {
          const o = tryObject(cur.state, oid);
          return o !== undefined && o.owner === ctrl && o.card.name === name;
        });
        return inBf && inHand && inGy && inExile
          ? endGameWith(cur, ctrl, opponentOf(ctrl), 'spellOrAbility')
          : cur;
      }

      case 'stepDelayedExileGy': {
        const gy = [...playerOf(cur.state, ctrl).graveyard].slice(0, n);
        for (const oid of gy) cur = moveObject(cur, oid, 'exile');
        return cur;
      }
    }
  },
};

// ============================================================================
// 3. pareto36dModalOrChoiceAction
// ============================================================================

const modalOrChoiceExecution: EffectExecution<'pareto36dModalOrChoiceAction'> = {
  recheck: 'untargeted',
  apply: (effect: EffectOf<'pareto36dModalOrChoiceAction'>, ctx) => {
    let cur = ctx.trace;
    const srcOid = ctx.sourceOid;
    const ctrl = ctx.controller;
    const opp = opponentOf(ctrl);
    const n = effect.amount ?? 1;
    const p = effect.power ?? 1;
    const t = effect.toughness ?? 1;
    const targetOid = targetOidOf(ctx.target);
    const targetPlayer = targetPlayerOf(ctx.target);

    switch (effect.mode) {
      case 'eachPlayerSacrificesNonartifactCreature': {
        for (const pl of [0, 1] as const) {
          const pick = battlefieldOids(cur.state).find(
            (oid) =>
              controllerOf(cur.state, oid) === pl &&
              isCreatureObject(cur.state, oid) &&
              !hasCardType(cur.state, oid, 'artifact'),
          );
          if (pick !== undefined) cur = sacrificePermanent(cur, pick, pl);
        }
        return cur;
      }

      case 'targetPermanentPhasesOut':
        return targetOid !== undefined ? phaseOutPermanent(cur, targetOid) : cur;

      case 'exileUpToTwiceXGraveyardCards': {
        const count = Math.max(0, (ctx.x ?? n) * 2);
        const gy = [...playerOf(cur.state, opp).graveyard].slice(0, count);
        for (const oid of gy) cur = moveObject(cur, oid, 'exile');
        return cur;
      }

      case 'targetOpponentSacrificesNontokenArtifact': {
        const pl = targetPlayer ?? opp;
        const pick = battlefieldOids(cur.state).find((oid) => {
          const o = tryObject(cur.state, oid);
          return (
            o !== undefined &&
            controllerOf(cur.state, oid) === pl &&
            hasCardType(cur.state, oid, 'artifact') &&
            !o.token
          );
        });
        return pick !== undefined ? sacrificePermanent(cur, pick, pl) : cur;
      }

      case 'cloakCardFromHand': {
        const hand = playerOf(cur.state, ctrl).hand;
        if (hand.length === 0) return cur;
        const oid = hand[0]!;
        cur = moveObject(cur, oid, 'battlefield', { controller: ctrl });
        return addPtSet(cur, srcOid, oid, 2, 2, 'permanent');
      }

      case 'putCounterOnEachColorlessCreature': {
        for (const oid of battlefieldOids(cur.state)) {
          if (
            controllerOf(cur.state, oid) === ctrl &&
            isCreatureObject(cur.state, oid) &&
            characteristicsOf(cur.state, oid).colors.length === 0
          ) {
            cur = placeCounters(cur, oid, 'plusOnePlusOne', 1);
          }
        }
        return cur;
      }

      case 'exileAnotherCreatureReturnAtEot': {
        if (targetOid === undefined) return cur;
        const tgt = tryObject(cur.state, targetOid);
        if (!tgt || tgt.zone !== 'battlefield') return cur;
        const owner = tgt.owner;
        cur = moveObject(cur, targetOid, 'exile');
        return moveObject(cur, targetOid, 'battlefield', { controller: owner });
      }

      case 'eachOpponentSacrificesGreatestPower': {
        const oppCreatures = battlefieldOids(cur.state).filter(
          (oid) => controllerOf(cur.state, oid) === opp && isCreatureObject(cur.state, oid),
        );
        if (oppCreatures.length === 0) return cur;
        let best = oppCreatures[0]!;
        let bestPow = powerOf(cur.state, best) ?? 0;
        for (const oid of oppCreatures.slice(1)) {
          const pow = powerOf(cur.state, oid) ?? 0;
          if (pow > bestPow) {
            bestPow = pow;
            best = oid;
          }
        }
        return sacrificePermanent(cur, best, opp);
      }

      case 'exileOpponentsGraveyardsCreateTokens': {
        const gy = [...playerOf(cur.state, opp).graveyard];
        let creatures = 0;
        for (const oid of gy) {
          if (tryObject(cur.state, oid)?.card.kind === 'creature') creatures += 1;
          cur = moveObject(cur, oid, 'exile');
        }
        for (let i = 0; i < creatures; i += 1) {
          cur = createToken(cur, ctrl, THRULL_TOKEN);
        }
        return cur;
      }

      case 'createTokenCopyOfTarget': {
        if (targetOid === undefined) return cur;
        const tgt = tryObject(cur.state, targetOid);
        return tgt && tgt.zone === 'battlefield' ? createCopiedToken(cur, ctrl, tgt.card) : cur;
      }

      case 'returnNonSubtypePermanentFromGy': {
        const excluded = effect.subtype ?? 'Doctor';
        const cardOid =
          targetOid ??
          playerOf(cur.state, ctrl).graveyard.find((oid) => {
            const c = tryObject(cur.state, oid)?.card;
            return (
              c !== undefined &&
              c.kind !== 'instant' &&
              c.kind !== 'sorcery' &&
              !(c.subtypes ?? []).includes(excluded)
            );
          });
        return cardOid !== undefined ? moveObject(cur, cardOid, 'hand') : cur;
      }

      case 'returnArtifactFromGyOrAnimate': {
        const cardOid =
          targetOid ??
          playerOf(cur.state, ctrl).graveyard.find(
            (oid) => tryObject(cur.state, oid)?.card.kind === 'artifact',
          );
        if (cardOid === undefined) return cur;
        const wasCreature = tryObject(cur.state, cardOid)?.card.kind === 'creature';
        cur = moveObject(cur, cardOid, 'battlefield', { controller: ctrl });
        if (!wasCreature) {
          cur = addTypeChange(cur, srcOid, cardOid, {
            duration: 'permanent',
            addCardTypes: ['creature'],
            addSubtypes: ['Robot'],
          });
          cur = addPtSet(cur, srcOid, cardOid, 3, 3, 'permanent');
          cur = addEotKeywords(cur, srcOid, cardOid, ['flying']);
        }
        return cur;
      }

      case 'createDalekToken':
        return createToken(cur, ctrl, DALEK_TOKEN);

      case 'chooseCreaturePumpByColor': {
        if (targetOid === undefined) return cur;
        cur = addEotPtMod(cur, srcOid, targetOid, p, t);
        const colors = characteristicsOf(cur.state, targetOid).colors;
        const kws: GrantableKeyword[] = [];
        if (colors.includes('R')) kws.push('trample');
        if (colors.includes('W')) kws.push('vigilance');
        return addEotKeywords(cur, srcOid, targetOid, kws);
      }

      case 'chooseDifferentPowerCreaturesPump': {
        const x = isCreatureObject(cur.state, srcOid) ? (powerOf(cur.state, srcOid) ?? 1) : 1;
        const seenPowers = new Set<number>();
        for (const oid of battlefieldOids(cur.state)) {
          if (controllerOf(cur.state, oid) !== ctrl || !isCreatureObject(cur.state, oid)) continue;
          const pow = powerOf(cur.state, oid) ?? 0;
          if (seenPowers.has(pow)) continue;
          seenPowers.add(pow);
          cur = addEotPtMod(cur, srcOid, oid, x, x);
          cur = addEotKeywords(cur, srcOid, oid, ['vigilance']);
        }
        return cur;
      }

      case 'chooseOpponentLockAndPlayTop': {
        const pl = targetPlayer ?? opp;
        const top = playerOf(cur.state, pl).library[0];
        return top !== undefined ? grantExileCastsThisTurn(cur, ctrl, [top]) : cur;
      }

      case 'chooseCounterAddOrRemove':
      case 'chooseCounterAddAnother': {
        if (targetOid === undefined) return cur;
        const tgt = tryObject(cur.state, targetOid);
        if (!tgt) return cur;
        const firstKind = Object.entries(tgt.counters).find(
          ([, v]) => typeof v === 'number' && v > 0,
        )?.[0] as CounterKind | undefined;
        if (firstKind === undefined) return cur;
        if (effect.mode === 'chooseCounterAddAnother' || controllerOf(cur.state, targetOid) === ctrl) {
          return placeCounters(cur, targetOid, firstKind, 1);
        }
        return removeCounters(cur, targetOid, firstKind, 1).trace;
      }

      case 'chooseOneDestroyAllOthers': {
        const keep = battlefieldOids(cur.state).find(
          (oid) =>
            controllerOf(cur.state, oid) === ctrl &&
            (isCreatureObject(cur.state, oid) || hasCardType(cur.state, oid, 'planeswalker')),
        );
        for (const oid of battlefieldOids(cur.state)) {
          if (oid === keep) continue;
          if (isCreatureObject(cur.state, oid) || hasCardType(cur.state, oid, 'planeswalker')) {
            cur = destroyPermanent(cur, oid, 'destroyEffect');
          }
        }
        return cur;
      }

      case 'chooseCreatureExileNotChosen': {
        const ownKeep = battlefieldOids(cur.state).find(
          (oid) => controllerOf(cur.state, oid) === ctrl && isCreatureObject(cur.state, oid),
        );
        if (ownKeep === undefined) return cur;
        const ownPow = powerOf(cur.state, ownKeep) ?? 0;
        const oppKeep = battlefieldOids(cur.state).find(
          (oid) =>
            controllerOf(cur.state, oid) === opp &&
            isCreatureObject(cur.state, oid) &&
            (powerOf(cur.state, oid) ?? 0) <= ownPow,
        );
        for (const oid of battlefieldOids(cur.state)) {
          if (oid === ownKeep || oid === oppKeep) continue;
          if (isCreatureObject(cur.state, oid)) cur = moveObject(cur, oid, 'exile');
        }
        return cur;
      }

      case 'chooseOpponentLandDifferenceTokens': {
        const pl = targetPlayer ?? opp;
        const ownLands = battlefieldOids(cur.state).filter(
          (oid) => controllerOf(cur.state, oid) === ctrl && hasCardType(cur.state, oid, 'land'),
        ).length;
        const oppLands = battlefieldOids(cur.state).filter(
          (oid) => controllerOf(cur.state, oid) === pl && hasCardType(cur.state, oid, 'land'),
        ).length;
        const diff = ownLands - oppLands;
        for (let i = 0; i < diff; i += 1) {
          cur = createToken(cur, ctrl, TROLL_WARRIOR_TOKEN);
        }
        return cur;
      }

      case 'chooseOpponentSeparatePilesRing': {
        const lib = playerOf(cur.state, ctrl).library;
        const top = lib.slice(0, Math.min(4, lib.length));
        for (let i = 0; i < top.length; i += 1) {
          cur = moveObject(cur, top[i]!, i < 2 ? 'hand' : 'graveyard');
        }
        return cur;
      }

      case 'chooseOpponentDelayedDrawOrTokens':
        return drawCards(cur, ctrl, 1);

      case 'choosePlayerCountersDrawTreasures': {
        const ownCreature = battlefieldOids(cur.state).find(
          (oid) => controllerOf(cur.state, oid) === ctrl && isCreatureObject(cur.state, oid),
        );
        if (ownCreature !== undefined) cur = placeCounters(cur, ownCreature, 'plusOnePlusOne', 2);
        cur = drawCards(cur, opp, 1);
        cur = createToken(cur, ctrl, STANDARD_TREASURE_TOKEN);
        return createToken(cur, ctrl, STANDARD_TREASURE_TOKEN);
      }

      case 'chooseTargetMultiKeywordCounters': {
        if (targetOid === undefined) return cur;
        cur = placeCounters(cur, targetOid, 'plusOnePlusOne', n);
        if (effect.keywords && effect.keywords.length > 0) {
          cur = addEotKeywords(cur, srcOid, targetOid, effect.keywords);
        }
        return cur;
      }

      case 'choosePartyCounters': {
        if (targetOid === undefined) return cur;
        let party = 0;
        for (const role of PARTY_TYPES) {
          if (
            battlefieldOids(cur.state).some(
              (oid) =>
                controllerOf(cur.state, oid) === ctrl &&
                isCreatureObject(cur.state, oid) &&
                hasSubtype(cur.state, oid, role),
            )
          ) {
            party += 1;
          }
        }
        return party > 0 ? placeCounters(cur, targetOid, 'plusOnePlusOne', party) : cur;
      }

      case 'chooseMv123Reanimate': {
        for (const mv of [1, 2, 3] as const) {
          const pick = playerOf(cur.state, ctrl).graveyard.find((oid) => {
            const c = tryObject(cur.state, oid)?.card;
            return c?.kind === 'creature' && cardManaValue(c) === mv;
          });
          if (pick !== undefined) cur = moveObject(cur, pick, 'battlefield', { controller: ctrl });
        }
        return cur;
      }

      case 'chooseTokensWithDifferentNamesCopy': {
        const seenNames = new Set<string>();
        for (const oid of battlefieldOids(cur.state)) {
          const o = tryObject(cur.state, oid);
          if (
            !o ||
            controllerOf(cur.state, oid) !== ctrl ||
            !o.token ||
            (!hasCardType(cur.state, oid, 'artifact') && !isCreatureObject(cur.state, oid))
          ) {
            continue;
          }
          if (seenNames.has(o.card.name)) continue;
          seenNames.add(o.card.name);
          cur = createCopiedToken(cur, ctrl, o.card);
        }
        return cur;
      }

      case 'chooseRandomKeywordCounter': {
        const pool: readonly CounterKind[] = ['plusOnePlusOne', 'flying', 'trample', 'indestructible'];
        const src = tryObject(cur.state, srcOid);
        if (!src) return cur;
        const avail = pool.filter((k) => counterCount(src.counters, k) === 0);
        if (avail.length === 0) return cur;
        const [idx, nextRng] = nextBelow(cur.state.rng, avail.length);
        cur = withState(cur, { ...cur.state, rng: nextRng });
        return placeCounters(cur, srcOid, avail[idx]!, 1);
      }

      case 'chooseGyCardColorAddMana': {
        for (const oid of playerOf(cur.state, ctrl).graveyard) {
          const cols = tryObject(cur.state, oid)?.card.colors ?? [];
          if (cols.length > 0) return addManaToPool(cur, ctrl, srcOid, cols[0]!, 1);
        }
        return cur;
      }

      case 'chooseTargetOpponentTeferiProtection': {
        const pl = targetPlayer ?? opp;
        for (const oid of battlefieldOids(cur.state)) {
          if (controllerOf(cur.state, oid) === pl && !hasCardType(cur.state, oid, 'land')) {
            cur = phaseOutPermanent(cur, oid);
          }
        }
        return cur;
      }

      case 'chooseAnyTargetsRevealMvDamage': {
        const pl = targetPlayer ?? opp;
        const revealed: ObjectId[] = [];
        let mv = 0;
        for (const oid of [...playerOf(cur.state, ctrl).library]) {
          revealed.push(oid);
          const c = tryObject(cur.state, oid)?.card;
          if (c && c.kind !== 'land') {
            mv = cardManaValue(c);
            break;
          }
        }
        if (mv > 0) {
          cur = applyDamage(cur, [
            noncombatDamage(cur.state, srcOid, ctrl, { kind: 'player', player: pl }, mv),
          ]);
        }
        for (const oid of revealed) cur = putOnLibrary(cur, oid, 'bottom');
        return cur;
      }

      case 'chooseTargetBattleDefenseCounter': {
        if (targetOid === undefined) return cur;
        const tgt = tryObject(cur.state, targetOid);
        return tgt && tgt.zone === 'battlefield' ? removeCounters(cur, targetOid, 'defense', 1).trace : cur;
      }

      case 'chooseTargetNonlandGyCastOneSpell': {
        if ((cur.state.turn.spellsCastThisTurn?.[ctrl] ?? 0) > 0 || targetOid === undefined) return cur;
        return grantExileCastsThisTurn(cur, ctrl, [targetOid]);
      }

      case 'chooseTargetSubtypeGyAttackingSac': {
        const sub = effect.subtype ?? 'Elemental';
        const srcT = isCreatureObject(cur.state, srcOid) ? (toughnessOf(cur.state, srcOid) ?? 2) : 2;
        const pick =
          targetOid ??
          playerOf(cur.state, ctrl).graveyard.find((oid) => {
            const c = tryObject(cur.state, oid)?.card;
            return c?.kind === 'creature' && (c.subtypes ?? []).includes(sub) && c.toughness < srcT;
          });
        if (pick === undefined) return cur;
        return moveObject(cur, pick, 'battlefield', { controller: ctrl, tapped: true });
      }

      case 'chooseUpToFourGyDeliverUntoEvil': {
        const gy = [...playerOf(cur.state, ctrl).graveyard].slice(0, 4);
        const hasBolas = battlefieldOids(cur.state).some(
          (oid) => controllerOf(cur.state, oid) === ctrl && hasSubtype(cur.state, oid, 'Bolas'),
        );
        const keep = hasBolas ? gy : gy.slice(0, Math.max(0, gy.length - 2));
        for (const oid of keep) cur = moveObject(cur, oid, 'hand');
        return cur;
      }

      case 'chooseNoncreatureSpellExileOrFreeCast': {
        const spell = playerOf(cur.state, ctrl).hand.find((oid) => {
          const c = tryObject(cur.state, oid)?.card;
          return c !== undefined && c.kind !== 'creature' && c.kind !== 'land';
        });
        if (spell !== undefined) {
          cur = moveObject(cur, spell, 'exile');
          cur = grantExileCastsThisTurn(cur, ctrl, [spell]);
        }
        return cur;
      }

      case 'chooseKickedPhaseOutAndDamage': {
        const dmg = battlefieldOids(cur.state)
          .filter((oid) => isCreatureObject(cur.state, oid) || hasCardType(cur.state, oid, 'planeswalker'))
          .map((oid) => noncombatDamage(cur.state, srcOid, ctrl, { kind: 'permanent', oid }, n));
        return dmg.length > 0 ? applyDamage(cur, dmg) : cur;
      }

      case 'chooseSpellOrPermanentSuspendCopies': {
        if (targetOid === undefined) return cur;
        const tgt = tryObject(cur.state, targetOid);
        if (!tgt) return cur;
        cur = moveObject(cur, targetOid, 'exile');
        return placeCounters(cur, targetOid, 'time', 2);
      }

      case 'chooseNumberCoinFlipDraw': {
        const [val, nextRng] = nextBelow(cur.state.rng, 2);
        cur = withState(cur, { ...cur.state, rng: nextRng });
        return val === 0 ? drawCards(cur, ctrl, 2) : cur;
      }

      case 'chooseOpponentGyEachReturnCreature': {
        const oppPick = playerOf(cur.state, opp).graveyard.find(
          (oid) => tryObject(cur.state, oid)?.card.kind === 'creature',
        );
        const ownPick = playerOf(cur.state, ctrl).graveyard.find(
          (oid) => tryObject(cur.state, oid)?.card.kind === 'creature',
        );
        if (oppPick !== undefined) cur = moveObject(cur, oppPick, 'battlefield', { controller: opp });
        if (ownPick !== undefined) cur = moveObject(cur, ownPick, 'battlefield', { controller: ctrl });
        return cur;
      }

      case 'chooseTargetEnchantmentCopyUntapScry': {
        if (targetOid === undefined) return cur;
        const tgt = tryObject(cur.state, targetOid);
        if (!tgt || tgt.zone !== 'battlefield') return cur;
        cur = createCopiedToken(cur, ctrl, tgt.card);
        if (hasSubtype(cur.state, targetOid, 'Aura')) {
          cur = untapObject(cur, srcOid);
          cur = surveilCards(cur, ctrl, 2);
        }
        return cur;
      }

      case 'chooseExiledNonlandCastAnyColor': {
        const gy = [...playerOf(cur.state, opp).graveyard];
        let chosen: ObjectId | undefined;
        for (const oid of gy) {
          cur = moveObject(cur, oid, 'exile');
          if (chosen === undefined && tryObject(cur.state, oid)?.card.kind !== 'land') chosen = oid;
        }
        return chosen !== undefined ? grantExileCastsThisTurn(cur, ctrl, [chosen]) : cur;
      }

      case 'chooseThreeGyTotalMvReanimate': {
        let total = 0;
        let count = 0;
        for (const oid of [...playerOf(cur.state, ctrl).graveyard]) {
          if (count >= 3) break;
          const c = tryObject(cur.state, oid)?.card;
          if (c?.kind !== 'creature') continue;
          const mv = cardManaValue(c);
          if (total + mv > 8) continue;
          total += mv;
          count += 1;
          cur = moveObject(cur, oid, 'battlefield', { controller: ctrl });
        }
        return cur;
      }

      case 'chooseNameGoadAll': {
        const oppCreature = battlefieldOids(cur.state).find(
          (oid) => controllerOf(cur.state, oid) === opp && isCreatureObject(cur.state, oid),
        );
        if (oppCreature === undefined) return cur;
        const chosenName = tryObject(cur.state, oppCreature)?.card.name;
        if (chosenName === undefined) return cur;
        for (const oid of battlefieldOids(cur.state)) {
          if (isCreatureObject(cur.state, oid) && tryObject(cur.state, oid)?.card.name === chosenName) {
            cur = goadPermanent(cur, oid, ctrl);
          }
        }
        return cur;
      }

      case 'chooseRandomExiledToHand': {
        const src = tryObject(cur.state, srcOid);
        const exiled = (src?.linkedExile ?? []).filter(
          (ref) => tryObject(cur.state, ref.oid)?.zone === 'exile',
        );
        if (exiled.length === 0) return cur;
        const [idx, nextRng] = nextBelow(cur.state.rng, exiled.length);
        cur = withState(cur, { ...cur.state, rng: nextRng });
        return moveObject(cur, exiled[idx]!.oid, 'hand');
      }

      case 'chooseRandomMillAndCascade': {
        const [val, nextRng] = nextBelow(cur.state.rng, 3);
        cur = withState(cur, { ...cur.state, rng: nextRng });
        return millCards(cur, opp, val + 1).trace;
      }

      case 'copyTargetSpell':
      case 'changeLandTypeUntilEot':
      case 'chooseOpponentLockAndPlayHand':
      case 'chooseTwoPlayersExchangeCreatures':
      case 'chooseLandTypeLandwalk':
      case 'chooseSourceCoinFlipDoubleOrPrevent':
      case 'chooseNonWallAttackOrDestroy':
      case 'chooseBackgroundNote':
        return cur;
    }
  },
};

export const pareto36dAuraStepEntryExecution = {
  pareto36dAuraHostAction: auraHostExecution,
  pareto36dStepTriggerAction: stepTriggerExecution,
  pareto36dModalOrChoiceAction: modalOrChoiceExecution,
} satisfies {
  readonly pareto36dAuraHostAction: EffectExecution<'pareto36dAuraHostAction'>;
  readonly pareto36dStepTriggerAction: EffectExecution<'pareto36dStepTriggerAction'>;
  readonly pareto36dModalOrChoiceAction: EffectExecution<'pareto36dModalOrChoiceAction'>;
};
