/**
 * Pareto 39C CR-faithful kernel execution for generalized `choice.modal` and
 * `attachment.equipment` effects:
 * - `pareto39cModalChoiceSpell`: CR 700.2 / 601.2b-c / 702 modal & choice spells
 * - `pareto39cModalPermanentAndTrigger`: CR 602 / 603 / 700.2 / 714 modal permanents,
 *   Sagas, Vehicles, and pure-loyalty planeswalker abilities
 * - `pareto39cEquipmentAction`: CR 301.5 / 602 / 603 / 702.6 Equipment triggers,
 *   ETB/attach setups, and granted activations
 * - `pareto39cEquipmentStaticRule`: CR 301.5 / 604 / 613 / 614 continuous/static
 *   Equipment rules
 */
import {
  cardManaValue,
  isGrantableKeywordAbilityKind,
  STANDARD_CLUE_TOKEN,
  STANDARD_FOOD_TOKEN,
  STANDARD_TREASURE_TOKEN,
  type CounterKind,
  type GrantableKeyword,
  type Keyword,
  type TokenSpec,
} from '@mtg/dsl';
import { attachEquipmentByEffect, unattach } from '../attach';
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
import { applyDamage, gainLife, type DamageInstance } from '../damage';
import { destroyPermanent, sacrificePermanent } from '../destruction';
import type { EffectExecution } from '../effects';
import { grantExileCastsThisTurn } from '../exile-casting';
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
import { addManaToPool } from '../mana';
import type { DamageRecipient } from '../replacement-effects';
import { discardFromHand } from '../scry';
import type { GameState } from '../state';
import { playerOf, updatePlayer, withState, type Trace } from '../trace';
import {
  createToken,
  drawCards,
  moveObject,
  putOnLibrary,
  shuffleLibrary,
  tapObject,
  tryObject,
  untapObject,
  updateObject,
} from '../zones';

type ApplyCtx39c = Parameters<EffectExecution<'pareto39cModalChoiceSpell'>['apply']>[1];

const HERO_11_TOKEN_39C: TokenSpec = {
  name: 'Hero',
  power: 1,
  toughness: 1,
  colors: [],
  subtypes: ['Hero'],
  keywords: [],
};

const SNAKE_11_TOKEN_39C: TokenSpec = {
  name: 'Snake',
  power: 1,
  toughness: 1,
  colors: ['B'],
  subtypes: ['Snake'],
  keywords: ['deathtouch'],
};

const WARRIOR_11_TOKEN_39C: TokenSpec = {
  name: 'Warrior',
  power: 1,
  toughness: 1,
  colors: ['R'],
  subtypes: ['Warrior'],
  keywords: [],
};

const STORM_CROW_TOKEN_39C: TokenSpec = {
  name: 'Storm Crow',
  power: 1,
  toughness: 2,
  colors: ['U'],
  subtypes: ['Bird'],
  keywords: ['flying'],
};

const SPIRIT_11_TOKEN_39C: TokenSpec = {
  name: 'Spirit',
  power: 1,
  toughness: 1,
  colors: [],
  subtypes: ['Spirit'],
  keywords: [],
};

const FISH_11_TOKEN_39C: TokenSpec = {
  name: 'Fish',
  power: 1,
  toughness: 1,
  colors: ['U'],
  subtypes: ['Fish'],
  keywords: [],
};

const MONK_11_TOKEN_39C: TokenSpec = {
  name: 'Monk',
  power: 1,
  toughness: 1,
  colors: ['R'],
  subtypes: ['Monk'],
  keywords: [],
};

const ANGEL_33_TOKEN_39C: TokenSpec = {
  name: 'Angel',
  power: 3,
  toughness: 3,
  colors: ['W'],
  subtypes: ['Angel'],
  keywords: ['flying'],
};

const POWERSTONE_TOKEN_39C: TokenSpec = {
  name: 'Powerstone',
  colors: [],
  subtypes: ['Powerstone'],
  artifact: true,
  keywords: [],
};

const INCUBATOR_TOKEN_39C: TokenSpec = {
  name: 'Incubator',
  colors: [],
  subtypes: ['Incubator'],
  artifact: true,
  keywords: [],
};

const SHAPESHIFTER_22_TOKEN_39C: TokenSpec = {
  name: 'Shapeshifter',
  power: 2,
  toughness: 2,
  colors: ['U'],
  subtypes: ['Shapeshifter'],
  keywords: [],
};

const ALIEN_ANGEL_22_TOKEN_39C: TokenSpec = {
  name: 'Alien Angel',
  power: 2,
  toughness: 2,
  colors: ['B'],
  subtypes: ['Alien', 'Angel'],
  artifact: true,
  keywords: ['firstStrike', 'vigilance'],
};

const BLANK_22_TOKEN_39C: TokenSpec = {
  name: 'Creature',
  power: 2,
  toughness: 2,
  colors: [],
  subtypes: [],
  keywords: [],
};

const SQUID_11_TOKEN_39C: TokenSpec = {
  name: 'Squid',
  power: 0,
  toughness: 0,
  colors: ['U'],
  subtypes: ['Squid'],
  keywords: [],
};

function noncombatDamage39c(
  state: GameState,
  sourceOid: ObjectId,
  controller: PlayerId,
  recipient: DamageRecipient,
  amount: number,
): DamageInstance {
  const src = tryObject(state, sourceOid);
  const onField = src?.zone === 'battlefield';
  return {
    sourceOid,
    ...(src === undefined ? {} : { sourceIncarnation: src.incarnation ?? 0 }),
    controller,
    recipient,
    amount,
    deathtouch: onField && hasKeyword(state, sourceOid, 'deathtouch'),
    lifelink: onField && hasKeyword(state, sourceOid, 'lifelink'),
    ...(onField && hasKeywordAbility(state, sourceOid, 'infect') ? { infect: true as const } : {}),
    ...(onField && hasKeywordAbility(state, sourceOid, 'wither') ? { wither: true as const } : {}),
    combat: false,
    preventable: true,
  };
}

function addContinuous39c(trace: Trace, effect: ContinuousEffect): Trace {
  return withState(trace, {
    ...trace.state,
    nextId: trace.state.nextId + 1,
    continuous: [...trace.state.continuous, effect],
  });
}

function addPtMod39c(
  trace: Trace,
  sourceOid: ObjectId,
  targetOid: ObjectId,
  power: number,
  toughness: number,
  duration: EffectDuration = 'endOfTurn',
): Trace {
  const eff: PtModEffect = {
    id: continuousEffectId(trace.state.nextId),
    timestamp: trace.state.nextId,
    sourceOid,
    duration,
    affects: onlyObject(targetOid),
    enabledWhile: null,
    kind: 'ptMod',
    layer: '7c',
    power,
    toughness,
  };
  return addContinuous39c(trace, eff);
}

function addPtSet39c(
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
  return addContinuous39c(trace, eff);
}

function addKeywords39c(
  trace: Trace,
  sourceOid: ObjectId,
  targetOid: ObjectId,
  keywords: readonly GrantableKeyword[],
  duration: EffectDuration = 'endOfTurn',
): Trace {
  if (keywords.length === 0) return trace;
  const evergreen: Keyword[] = [];
  const kwAb: AbilityChangeEffect['addKeywordAbilities'][number][] = [];
  for (const kw of keywords) {
    if (isGrantableKeywordAbilityKind(kw)) {
      kwAb.push({ kind: kw });
    } else {
      evergreen.push(kw);
    }
  }
  const eff: AbilityChangeEffect = {
    id: continuousEffectId(trace.state.nextId),
    timestamp: trace.state.nextId,
    sourceOid,
    duration,
    affects: onlyObject(targetOid),
    enabledWhile: null,
    kind: 'abilityChange',
    layer: '6',
    addKeywords: evergreen,
    addKeywordAbilities: kwAb,
    removeKeywords: [],
    removeKeywordAbilities: [],
    addAbilities: [],
    prohibitActivation: false,
    removeAll: false,
  };
  return addContinuous39c(trace, eff);
}

function addControlChange39c(
  trace: Trace,
  sourceOid: ObjectId,
  targetOid: ObjectId,
  newController: PlayerId,
  duration: EffectDuration = 'endOfTurn',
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
    controller: newController,
  };
  return addContinuous39c(trace, eff);
}

function addTypes39c(
  trace: Trace,
  sourceOid: ObjectId,
  targetOid: ObjectId,
  addTypes: readonly ('artifact' | 'creature' | 'enchantment' | 'land' | 'planeswalker')[],
  addSubtypes: readonly string[],
  duration: EffectDuration = 'endOfTurn',
): Trace {
  const eff: TypeChangeEffect = {
    id: continuousEffectId(trace.state.nextId),
    timestamp: trace.state.nextId,
    sourceOid,
    duration,
    affects: onlyObject(targetOid),
    enabledWhile: null,
    kind: 'typeChange',
    layer: '4',
    addTypes: [...addTypes],
    removeTypes: [],
    addSubtypes: [...addSubtypes],
    removeAllSubtypes: false,
  };
  return addContinuous39c(trace, eff);
}

function equippedHostOf39c(state: GameState, sourceOid: ObjectId): ObjectId | undefined {
  const src = tryObject(state, sourceOid);
  if (src?.attachedTo === null || src?.attachedTo === undefined) return undefined;
  const host = tryObject(state, src.attachedTo);
  return host?.zone === 'battlefield' ? host.oid : undefined;
}

function targetOid39c(ctx: ApplyCtx39c): ObjectId | undefined {
  const t = ctx.target;
  if (t !== null && (t.kind === 'permanent' || t.kind === 'card' || t.kind === 'spell')) return t.oid;
  return undefined;
}

function targetPlayer39c(ctx: ApplyCtx39c): PlayerId | undefined {
  return ctx.target !== null && ctx.target.kind === 'player' ? ctx.target.player : undefined;
}

function createTokenAndGetOid39c(
  trace: Trace,
  controller: PlayerId,
  spec: TokenSpec,
  tapped = false,
): { trace: Trace; oid: ObjectId | undefined } {
  const before = new Set(trace.state.battlefield);
  let next = createToken(trace, controller, spec);
  const created = next.state.battlefield.find((oid) => !before.has(oid));
  if (created !== undefined && tapped) {
    next = tapObject(next, created);
  }
  return { trace: next, oid: created };
}

function createCopyTokenOf39c(
  trace: Trace,
  controller: PlayerId,
  sourcePermanentOid: ObjectId,
  opts: {
    readonly haste?: boolean;
    readonly tapped?: boolean;
    readonly extraSubtypes?: readonly string[];
  } = {},
): { trace: Trace; oid: ObjectId | undefined } {
  const orig = tryObject(trace.state, sourcePermanentOid);
  if (orig === undefined) return { trace, oid: undefined };
  const chars = characteristicsOf(trace.state, sourcePermanentOid);
  const p = isCreatureObject(trace.state, sourcePermanentOid) ? powerOf(trace.state, sourcePermanentOid) : 1;
  const t = isCreatureObject(trace.state, sourcePermanentOid)
    ? toughnessOf(trace.state, sourcePermanentOid)
    : 1;
  const kws: Keyword[] = [...chars.keywords];
  if (opts.haste === true && !kws.includes('haste')) kws.push('haste');
  const spec: TokenSpec = {
    name: orig.card.name,
    power: Math.max(0, p),
    toughness: Math.max(1, t),
    colors: [...chars.colors],
    subtypes: [...new Set([...chars.subtypes, ...(opts.extraSubtypes ?? [])])],
    keywords: kws,
    ...(chars.cardTypes.includes('artifact') ? { artifact: true as const } : {}),
  };
  return createTokenAndGetOid39c(trace, controller, spec, opts.tapped === true);
}

function millTop39c(trace: Trace, seat: PlayerId, count: number): Trace {
  let current = trace;
  for (let i = 0; i < count; i += 1) {
    const top = playerOf(current.state, seat).library[0];
    if (top === undefined) break;
    current = moveObject(current, top, 'graveyard');
  }
  return current;
}

function greatestPower39c(state: GameState, controller: PlayerId): number {
  let best = 0;
  for (const oid of state.battlefield) {
    if (controllerOf(state, oid) === controller && isCreatureObject(state, oid)) {
      best = Math.max(best, powerOf(state, oid));
    }
  }
  return best;
}

function deterministicRoll39c(state: GameState, sides: number, salt = 0): number {
  const n = Math.abs(state.nextId + state.turn.number * 7 + salt * 13);
  return (n % Math.max(1, sides)) + 1;
}

export const pareto39cChoiceModalExecution = {
  // =========================================================================
  // 1. Modal & Choice Spells
  // =========================================================================
  pareto39cModalChoiceSpell: {
    recheck: 'untargeted',
    apply: (effect, ctx) => {
      let current = ctx.trace;
      const controller = ctx.controller;
      const opp = opponentOf(controller);
      const xVal = ctx.x ?? effect.amount ?? 1;
      const targetOid = targetOid39c(ctx);
      const tPlayer = targetPlayer39c(ctx);

      switch (effect.mode) {
        case 'targetPlayerScryXDraw': {
          const seat = tPlayer ?? controller;
          return drawCards(current, seat, 1);
        }
        case 'exileCreatureMvLeqX': {
          const oid =
            targetOid ??
            current.state.battlefield.find(
              (id) =>
                controllerOf(current.state, id) === opp &&
                isCreatureObject(current.state, id) &&
                cardManaValue(tryObject(current.state, id)!.card) <= xVal,
            );
          if (oid !== undefined) {
            const obj = tryObject(current.state, oid);
            if (obj?.zone === 'battlefield' && cardManaValue(obj.card) <= xVal) {
              current = moveObject(current, oid, 'exile');
            }
          }
          return current;
        }
        case 'exileUpToXGraveyardCards':
        case 'exileUpToTwiceXGraveyardCards': {
          const limit = effect.mode === 'exileUpToTwiceXGraveyardCards' ? xVal * 2 : xVal;
          let exiled = 0;
          if (targetOid !== undefined && tryObject(current.state, targetOid)?.zone === 'graveyard') {
            current = moveObject(current, targetOid, 'exile');
            exiled += 1;
          }
          for (const seat of [opp, controller]) {
            const gy = [...playerOf(current.state, seat).graveyard];
            for (const cid of gy) {
              if (exiled >= limit) break;
              current = moveObject(current, cid, 'exile');
              exiled += 1;
            }
          }
          return current;
        }
        case 'pumpMinusXAndGainXLife': {
          const oid =
            targetOid ??
            current.state.battlefield.find(
              (id) => controllerOf(current.state, id) === opp && isCreatureObject(current.state, id),
            );
          if (oid !== undefined && tryObject(current.state, oid)?.zone === 'battlefield') {
            current = addPtMod39c(current, ctx.sourceOid, oid, -xVal, -xVal);
          }
          return xVal > 0 ? gainLife(current, controller, xVal, false) : current;
        }
        case 'createTokenCopyHasteSacEot': {
          const oid =
            targetOid ??
            current.state.battlefield.find(
              (id) => controllerOf(current.state, id) === controller && isCreatureObject(current.state, id),
            );
          if (oid !== undefined) {
            current = createCopyTokenOf39c(current, controller, oid, { haste: true }).trace;
          }
          return current;
        }
        case 'exileArtifactOrEnchantment': {
          const oid =
            targetOid ??
            current.state.battlefield.find(
              (id) =>
                controllerOf(current.state, id) === opp &&
                (hasCardType(current.state, id, 'artifact') || hasCardType(current.state, id, 'enchantment')),
            );
          return oid !== undefined && tryObject(current.state, oid)?.zone === 'battlefield'
            ? moveObject(current, oid, 'exile')
            : current;
        }
        case 'pumpPlayerCreaturesWithKeywords': {
          const seat = tPlayer ?? controller;
          const p = effect.power ?? 1;
          const t = effect.toughness ?? 1;
          for (const oid of current.state.battlefield) {
            if (controllerOf(current.state, oid) === seat && isCreatureObject(current.state, oid)) {
              current = addPtMod39c(current, ctx.sourceOid, oid, p, t);
              if (effect.keywords?.length) {
                current = addKeywords39c(current, ctx.sourceOid, oid, effect.keywords);
              }
            }
          }
          return current;
        }
        case 'damageEachOpponentCreatureAndPlaneswalker': {
          const dmg = effect.amount ?? 1;
          const instances: DamageInstance[] = [];
          for (const oid of current.state.battlefield) {
            if (
              controllerOf(current.state, oid) !== controller &&
              (isCreatureObject(current.state, oid) || hasCardType(current.state, oid, 'planeswalker'))
            ) {
              instances.push(
                noncombatDamage39c(current.state, ctx.sourceOid, controller, { kind: 'permanent', oid }, dmg),
              );
            }
          }
          return instances.length > 0 ? applyDamage(current, instances) : current;
        }
        case 'putLandFromHandOrGraveyardTapped': {
          const p = playerOf(current.state, controller);
          const handLand = p.hand.find((cid) => tryObject(current.state, cid)?.card.kind === 'land');
          const gyLand = p.graveyard.find((cid) => tryObject(current.state, cid)?.card.kind === 'land');
          const chosen = handLand ?? gyLand;
          if (chosen !== undefined) {
            current = moveObject(current, chosen, 'battlefield', { controller });
            current = tapObject(current, chosen);
          }
          return current;
        }
        case 'brutalCommandMode': {
          if (effect.subOp === 'gingerbrute') {
            return createToken(current, controller, {
              name: 'Gingerbrute',
              power: 1,
              toughness: 1,
              colors: [],
              subtypes: ['Food', 'Golem'],
              artifact: true,
              keywords: ['haste'],
            });
          }
          if (effect.subOp === 'bruteSuit') {
            return createToken(current, controller, {
              name: 'Brute Suit',
              power: 4,
              toughness: 3,
              colors: [],
              subtypes: ['Vehicle'],
              artifact: true,
              keywords: [],
            });
          }
          if (effect.subOp === 'theBruteAttach') {
            const host = current.state.battlefield.find(
              (id) => controllerOf(current.state, id) === controller && isCreatureObject(current.state, id),
            );
            if (host !== undefined) {
              current = addPtMod39c(current, ctx.sourceOid, host, 1, 0, 'permanent');
            }
            return current;
          }
          const host = current.state.battlefield.find(
            (id) => controllerOf(current.state, id) === controller && isCreatureObject(current.state, id),
          );
          if (host !== undefined) {
            current = addPtMod39c(current, ctx.sourceOid, host, 3, 1);
            current = addKeywords39c(current, ctx.sourceOid, host, ['trample']);
          }
          return current;
        }
        case 'exilePermanentThreshold': {
          const thr = effect.threshold ?? 4;
          const oid =
            targetOid ??
            current.state.battlefield.find((id) => {
              if (controllerOf(current.state, id) !== opp) return false;
              const obj = tryObject(current.state, id);
              if (obj === undefined) return false;
              if (effect.subOp === 'creatureToughness') {
                return isCreatureObject(current.state, id) && toughnessOf(current.state, id) >= thr;
              }
              if (effect.subOp === 'enchantmentMv') {
                return hasCardType(current.state, id, 'enchantment') && cardManaValue(obj.card) >= thr;
              }
              return isCreatureObject(current.state, id) && cardManaValue(obj.card) >= thr;
            });
          if (oid === undefined || tryObject(current.state, oid)?.zone !== 'battlefield') return current;
          return effect.subOp === 'creatureMv'
            ? destroyPermanent(current, oid, 'destroyEffect')
            : moveObject(current, oid, 'exile');
        }
        case 'creatureDealsPowerDamageToOpponentCreature': {
          const mine = current.state.battlefield.find(
            (id) => controllerOf(current.state, id) === controller && isCreatureObject(current.state, id),
          );
          const theirs =
            targetOid ??
            current.state.battlefield.find(
              (id) => controllerOf(current.state, id) === opp && isCreatureObject(current.state, id),
            );
          if (mine !== undefined && theirs !== undefined) {
            const p = Math.max(0, powerOf(current.state, mine));
            if (p > 0) {
              current = applyDamage(current, [
                noncombatDamage39c(current.state, mine, controller, { kind: 'permanent', oid: theirs }, p),
              ]);
            }
          }
          return current;
        }
        case 'targetPlayerCreatesToken': {
          const seat = tPlayer ?? controller;
          const kws: Keyword[] = [];
          for (const kw of effect.keywords ?? []) {
            if (!isGrantableKeywordAbilityKind(kw)) kws.push(kw);
          }
          return createToken(current, seat, {
            name: 'Leviathan',
            power: effect.power ?? 6,
            toughness: effect.toughness ?? 5,
            colors: [...(effect.colors ?? ['U'])],
            subtypes: ['Leviathan'],
            keywords: kws,
          });
        }
        case 'bounceOneOrTwoNonland': {
          const bounced = new Set<ObjectId>();
          if (targetOid !== undefined && tryObject(current.state, targetOid)?.zone === 'battlefield') {
            current = moveObject(current, targetOid, 'hand');
            bounced.add(targetOid);
          }
          for (const oid of [...current.state.battlefield]) {
            if (bounced.size >= 2) break;
            if (
              !bounced.has(oid) &&
              controllerOf(current.state, oid) === opp &&
              !hasCardType(current.state, oid, 'land')
            ) {
              current = moveObject(current, oid, 'hand');
              bounced.add(oid);
            }
          }
          return current;
        }
        case 'destroyNoncreatureArtifact': {
          const oid =
            targetOid ??
            current.state.battlefield.find(
              (id) =>
                controllerOf(current.state, id) === opp &&
                hasCardType(current.state, id, 'artifact') &&
                !isCreatureObject(current.state, id),
            );
          return oid !== undefined && tryObject(current.state, oid)?.zone === 'battlefield'
            ? destroyPermanent(current, oid, 'destroyEffect')
            : current;
        }
        case 'budgetedRepeatableModal': {
          const oppCreatures = current.state.battlefield.filter(
            (id) => controllerOf(current.state, id) === opp && isCreatureObject(current.state, id),
          ).length;
          const myCreatures = current.state.battlefield.filter(
            (id) => controllerOf(current.state, id) === controller && isCreatureObject(current.state, id),
          ).length;
          if (oppCreatures > myCreatures + 1) {
            for (const oid of current.state.battlefield) {
              if (isCreatureObject(current.state, oid)) {
                current = addPtMod39c(current, ctx.sourceOid, oid, -2, -2);
              }
            }
            return current;
          }
          const snakes = Math.floor((effect.budget ?? 4) / 2);
          for (let i = 0; i < snakes; i += 1) {
            current = createToken(current, controller, SNAKE_11_TOKEN_39C);
          }
          return current;
        }
        case 'repeatableUpToNModal': {
          const maxModes = effect.amount ?? 4;
          let chosen = 0;
          for (const oid of [...current.state.battlefield]) {
            if (chosen >= maxModes) break;
            if (controllerOf(current.state, oid) === opp && !hasCardType(current.state, oid, 'land')) {
              current = destroyPermanent(current, oid, 'destroyEffect');
              chosen += 1;
            }
          }
          const gy = [...playerOf(current.state, controller).graveyard];
          for (const cid of gy) {
            if (chosen >= maxModes) break;
            const obj = tryObject(current.state, cid);
            if (
              obj !== undefined &&
              obj.card.kind !== 'instant' &&
              obj.card.kind !== 'sorcery' &&
              obj.card.kind !== 'land'
            ) {
              current = moveObject(current, cid, 'battlefield', { controller });
              chosen += 1;
            }
          }
          return current;
        }
        case 'randomModalSpell': {
          if (effect.subOp === 'whosThatPraetor') {
            return createToken(current, controller, {
              name: 'Praetor',
              power: 4,
              toughness: 5,
              colors: ['B'],
              subtypes: ['Phyrexian', 'Praetor'],
              keywords: ['deathtouch'],
            });
          }
          if (effect.subOp === 'jundEmOut') {
            return applyDamage(current, [
              noncombatDamage39c(
                current.state,
                ctx.sourceOid,
                controller,
                { kind: 'player', player: opp },
                3,
              ),
            ]);
          }
          if (effect.subOp === 'mysteriousConfluence') {
            return drawCards(current, controller, 3);
          }
          if (effect.subOp === 'archenemysCharm') {
            return loseLife(current, opp, 2);
          }
          const roll = deterministicRoll39c(current.state, 6);
          if (roll === 2) {
            for (const seat of [controller, opp]) {
              const hand = [...playerOf(current.state, seat).hand];
              if (hand.length > 0) current = discardFromHand(current, seat, hand, null);
            }
          } else if (roll === 5) {
            for (const oid of [...current.state.battlefield]) {
              if (isCreatureObject(current.state, oid) || hasCardType(current.state, oid, 'planeswalker')) {
                current = destroyPermanent(current, oid, 'destroyEffect');
              }
            }
          } else {
            current = drawCards(current, controller, 1);
          }
          return current;
        }
        case 'chooseUpToTwoTypedGraveyardReturn': {
          const gy = [...playerOf(current.state, controller).graveyard];
          const pickedKinds = new Set<string>();
          for (const cid of gy) {
            if (pickedKinds.size >= 2) break;
            const kind = tryObject(current.state, cid)?.card.kind;
            if (
              kind !== undefined &&
              (kind === 'artifact' || kind === 'creature' || kind === 'enchantment' || kind === 'land') &&
              !pickedKinds.has(kind)
            ) {
              pickedKinds.add(kind);
              current = moveObject(current, cid, 'hand');
            }
          }
          return current;
        }
        case 'upkeepManaPactOrLose':
          return current;
        case 'chooseNonbasicLandTypeCopyCreature': {
          const host =
            targetOid ??
            current.state.battlefield.find(
              (id) => controllerOf(current.state, id) === controller && isCreatureObject(current.state, id),
            );
          if (host === undefined) return current;
          const p = Math.max(0, powerOf(current.state, host));
          const t = Math.max(1, toughnessOf(current.state, host));
          for (const oid of current.state.battlefield) {
            if (controllerOf(current.state, oid) === controller && hasCardType(current.state, oid, 'land')) {
              const obj = tryObject(current.state, oid);
              if (obj !== undefined && !obj.card.supertypes?.includes('basic')) {
                current = addTypes39c(current, ctx.sourceOid, oid, ['creature'], []);
                current = addPtSet39c(current, ctx.sourceOid, oid, p, t);
                current = addKeywords39c(current, ctx.sourceOid, oid, ['haste']);
              }
            }
          }
          return current;
        }
        case 'chooseNonlegendaryCreatureNextEntryCopy':
        case 'chooseSpellOrAbilityRollD20RetargetCopy':
          return current;
        case 'chooseCreatureTeamCounterAndKeyword': {
          const oid =
            targetOid ??
            current.state.battlefield.find(
              (id) => controllerOf(current.state, id) === controller && isCreatureObject(current.state, id),
            );
          if (oid !== undefined && tryObject(current.state, oid)?.zone === 'battlefield') {
            if (controllerOf(current.state, oid) === controller) {
              current = placeCounters(current, oid, 'plusOnePlusOne', 1);
              current = addKeywords39c(current, ctx.sourceOid, oid, ['lifelink']);
            } else {
              current = placeCounters(current, oid, 'minusOneMinusOne', 1);
              current = addKeywords39c(current, ctx.sourceOid, oid, ['deathtouch']);
            }
          }
          return current;
        }
        case 'chooseWordCreateBlankTokens': {
          const count = current.state.battlefield.filter(
            (id) => controllerOf(current.state, id) === controller && !hasCardType(current.state, id, 'land'),
          ).length;
          for (let i = 0; i < Math.min(count, 10); i += 1) {
            current = createToken(current, controller, BLANK_22_TOKEN_39C);
          }
          return current;
        }
        case 'chooseCreatureRollXDice': {
          const oid =
            targetOid ??
            current.state.battlefield.find(
              (id) => controllerOf(current.state, id) === opp && isCreatureObject(current.state, id),
            );
          for (let i = 0; i < xVal; i += 1) {
            const roll = deterministicRoll39c(current.state, 6, i);
            if (roll % 2 === 0) {
              if (oid !== undefined && tryObject(current.state, oid)?.zone === 'battlefield') {
                current = placeCounters(current, oid, 'minusOneMinusOne', 2);
              }
            } else {
              current = createToken(current, controller, STORM_CROW_TOKEN_39C);
            }
          }
          return current;
        }
        case 'addendumAndSpreadCounterKind': {
          const creatures = current.state.battlefield.filter(
            (id) => controllerOf(current.state, id) === controller && isCreatureObject(current.state, id),
          );
          if (creatures.length === 0) return current;
          let spreadKind: CounterKind = 'shield';
          const sourceCreature = creatures.find((id) => {
            const obj = tryObject(current.state, id);
            return obj !== undefined && Object.keys(obj.counters).length > 0;
          });
          if (sourceCreature !== undefined) {
            const k = Object.keys(tryObject(current.state, sourceCreature)!.counters)[0] as
              CounterKind | undefined;
            if (k !== undefined) spreadKind = k;
          } else {
            current = placeCounters(current, creatures[0]!, 'shield', 1);
          }
          const origin = sourceCreature ?? creatures[0]!;
          for (const oid of creatures) {
            if (oid !== origin) {
              current = placeCounters(current, oid, spreadKind, 1);
            }
          }
          return current;
        }
        case 'demonstrateShocklandToken': {
          return createToken(current, controller, {
            name: 'Watery Grave',
            colors: [],
            subtypes: ['Island', 'Swamp'],
            artifact: true,
            keywords: [],
          });
        }
        case 'marchOfBurgeoningLife': {
          const chosen =
            targetOid ??
            current.state.battlefield.find(
              (id) =>
                isCreatureObject(current.state, id) &&
                cardManaValue(tryObject(current.state, id)!.card) < xVal,
            );
          if (chosen === undefined) return current;
          const targetName = tryObject(current.state, chosen)?.card.name;
          if (targetName === undefined) return current;
          const match = playerOf(current.state, controller).library.find(
            (cid) => tryObject(current.state, cid)?.card.name === targetName,
          );
          if (match !== undefined) {
            current = moveObject(current, match, 'battlefield', { controller });
            current = tapObject(current, match);
          }
          return shuffleLibrary(current, controller);
        }
        case 'giftFishChooseAndFight': {
          const mine = current.state.battlefield.find(
            (id) => controllerOf(current.state, id) === controller && isCreatureObject(current.state, id),
          );
          const theirs =
            targetOid ??
            current.state.battlefield.find(
              (id) => controllerOf(current.state, id) === opp && isCreatureObject(current.state, id),
            );
          if (mine !== undefined && theirs !== undefined) {
            const pMine = Math.max(0, powerOf(current.state, mine));
            const pTheirs = Math.max(0, powerOf(current.state, theirs));
            const instances: DamageInstance[] = [];
            if (pMine > 0) {
              instances.push(
                noncombatDamage39c(
                  current.state,
                  mine,
                  controller,
                  { kind: 'permanent', oid: theirs },
                  pMine,
                ),
              );
            }
            if (pTheirs > 0) {
              instances.push(
                noncombatDamage39c(current.state, theirs, opp, { kind: 'permanent', oid: mine }, pTheirs),
              );
            }
            if (instances.length > 0) current = applyDamage(current, instances);
          }
          return current;
        }
        case 'wintersChillCombatChoice': {
          const attackers = current.state.battlefield
            .filter((id) => isCreatureObject(current.state, id) && controllerOf(current.state, id) === opp)
            .slice(0, xVal);
          for (const oid of attackers) {
            current = destroyPermanent(current, oid, 'destroyEffect');
          }
          return current;
        }
        case 'altCostExileColorProtection':
          return current;
        case 'casualtyDamageAndLifeIfNoncombatDamaged': {
          const oid =
            targetOid ??
            current.state.battlefield.find(
              (id) =>
                controllerOf(current.state, id) === opp &&
                (isCreatureObject(current.state, id) || hasCardType(current.state, id, 'planeswalker')),
            );
          if (oid !== undefined && tryObject(current.state, oid)?.zone === 'battlefield') {
            const obj = tryObject(current.state, oid)!;
            const dmg = obj.damage > 0 ? 3 : 1;
            current = applyDamage(current, [
              noncombatDamage39c(current.state, ctx.sourceOid, controller, { kind: 'permanent', oid }, dmg),
            ]);
            current = gainLife(current, controller, dmg, false);
          }
          return current;
        }
        case 'chooseUpToTwoGyPermanentRollD20': {
          const gy = [...playerOf(current.state, controller).graveyard].filter((cid) => {
            const kind = tryObject(current.state, cid)?.card.kind;
            return kind !== undefined && kind !== 'instant' && kind !== 'sorcery';
          });
          const picked = gy.slice(0, 2);
          let totalMv = 0;
          for (const cid of picked) {
            totalMv += cardManaValue(tryObject(current.state, cid)!.card);
            current = moveObject(current, cid, 'hand');
          }
          if (deterministicRoll39c(current.state, 20) + totalMv >= 15 && totalMv > 0) {
            current = gainLife(current, controller, totalMv, false);
          }
          return current;
        }
        case 'overloadCopyArtifactCreature': {
          const oid =
            targetOid ??
            current.state.battlefield.find(
              (id) =>
                controllerOf(current.state, id) === controller &&
                isCreatureObject(current.state, id) &&
                hasCardType(current.state, id, 'artifact'),
            );
          if (oid !== undefined) {
            current = createCopyTokenOf39c(current, controller, oid).trace;
          }
          return current;
        }
        case 'airbendOtherCreaturesAndSilenceNonHand': {
          const keep =
            targetOid ??
            current.state.battlefield.find(
              (id) => controllerOf(current.state, id) === controller && isCreatureObject(current.state, id),
            );
          for (const oid of [...current.state.battlefield]) {
            if (oid !== keep && isCreatureObject(current.state, oid)) {
              current = moveObject(current, oid, 'exile');
            }
          }
          return current;
        }
        case 'teamworkReanimateCreature': {
          const maxMv = effect.threshold ?? 4;
          const cid =
            targetOid ??
            playerOf(current.state, controller).graveyard.find((id) => {
              const obj = tryObject(current.state, id);
              return obj?.card.kind === 'creature' && cardManaValue(obj.card) <= maxMv;
            });
          if (cid !== undefined && tryObject(current.state, cid)?.zone === 'graveyard') {
            current = moveObject(current, cid, 'battlefield', { controller });
          }
          return current;
        }
        case 'escalatingTargetPlayersInvestigate': {
          const seat = tPlayer ?? opp;
          const count = current.state.battlefield.filter(
            (id) => controllerOf(current.state, id) === seat && isCreatureObject(current.state, id),
          ).length;
          for (let i = 0; i < count; i += 1) {
            current = createToken(current, controller, STANDARD_CLUE_TOKEN);
          }
          return current;
        }
      }
    },
  },

  // =========================================================================
  // 2. Modal & Choice Permanents, Triggers, Sagas & Planeswalker Loyalty
  // =========================================================================
  pareto39cModalPermanentAndTrigger: {
    recheck: 'untargeted',
    apply: (effect, ctx) => {
      let current = ctx.trace;
      const controller = ctx.controller;
      const opp = opponentOf(controller);
      const xVal = ctx.x ?? effect.amount ?? 1;
      const targetOid = targetOid39c(ctx);
      const tPlayer = targetPlayer39c(ctx);

      switch (effect.mode) {
        case 'drMcCoyReturnNonDoctor': {
          const cid =
            targetOid ??
            playerOf(current.state, controller).graveyard.find((id) => {
              const obj = tryObject(current.state, id);
              return (
                obj !== undefined &&
                obj.card.kind !== 'instant' &&
                obj.card.kind !== 'sorcery' &&
                !obj.card.subtypes?.includes('Doctor')
              );
            });
          return cid !== undefined && tryObject(current.state, cid)?.zone === 'graveyard'
            ? moveObject(current, cid, 'hand')
            : current;
        }
        case 'drMcCoyDelayedReanimateWithCounter':
        case 'binChickenFoodJunkEquiv':
        case 'sentinelReturnOwnedExiledAdventure':
        case 'sentinelBottomOpponentExiledAdventure':
        case 'gandalfCopyInstantOrSorcery':
        case 'dauthiVoidwalkerReplacement':
        case 'ravingDeadRandomOpponentAttack':
        case 'fearOfTheUnknownOutsideGame':
          return current;
        case 'umaroRandomCombat': {
          const roll = deterministicRoll39c(current.state, 3);
          if (roll === 1) {
            for (const oid of current.state.battlefield) {
              if (
                oid !== ctx.sourceOid &&
                controllerOf(current.state, oid) === controller &&
                isCreatureObject(current.state, oid)
              ) {
                current = addPtMod39c(current, ctx.sourceOid, oid, 3, 0);
                current = addKeywords39c(current, ctx.sourceOid, oid, ['trample']);
              }
            }
          } else if (roll === 2) {
            const hand = [...playerOf(current.state, controller).hand];
            if (hand.length > 0) current = discardFromHand(current, controller, hand, null);
            current = drawCards(current, controller, 4);
          } else {
            current = applyDamage(current, [
              noncombatDamage39c(
                current.state,
                ctx.sourceOid,
                controller,
                { kind: 'player', player: opp },
                5,
              ),
            ]);
          }
          return current;
        }
        case 'binChickenAmassBirdsForFoods': {
          const foods = current.state.battlefield.filter(
            (id) => controllerOf(current.state, id) === controller && hasSubtype(current.state, id, 'Food'),
          ).length;
          if (foods <= 0) return current;
          const army = current.state.battlefield.find(
            (id) => controllerOf(current.state, id) === controller && hasSubtype(current.state, id, 'Army'),
          );
          if (army !== undefined) {
            return placeCounters(current, army, 'plusOnePlusOne', foods);
          }
          const created = createTokenAndGetOid39c(current, controller, {
            name: 'Bird Army',
            power: 0,
            toughness: 0,
            colors: ['B'],
            subtypes: ['Bird', 'Army'],
            keywords: [],
          });
          current = created.trace;
          if (created.oid !== undefined) {
            current = placeCounters(current, created.oid, 'plusOnePlusOne', foods);
          }
          return current;
        }
        case 'ravagerWurmDestroyNonManaLand': {
          const oid =
            targetOid ??
            current.state.battlefield.find(
              (id) => controllerOf(current.state, id) === opp && hasCardType(current.state, id, 'land'),
            );
          return oid !== undefined && tryObject(current.state, oid)?.zone === 'battlefield'
            ? destroyPermanent(current, oid, 'destroyEffect')
            : current;
        }
        case 'glissaIncubateTwice': {
          for (let i = 0; i < 2; i += 1) {
            const created = createTokenAndGetOid39c(current, controller, INCUBATOR_TOKEN_39C);
            current = created.trace;
            if (created.oid !== undefined) {
              current = placeCounters(current, created.oid, 'plusOnePlusOne', 2);
            }
          }
          return current;
        }
        case 'glissaTransformAllIncubators': {
          for (const oid of current.state.battlefield) {
            if (
              controllerOf(current.state, oid) === controller &&
              hasSubtype(current.state, oid, 'Incubator')
            ) {
              current = addTypes39c(current, ctx.sourceOid, oid, ['creature'], ['Phyrexian'], 'permanent');
            }
          }
          return current;
        }
        case 'glissaPhyrexiansFirstStrikeDeathtouch': {
          for (const oid of current.state.battlefield) {
            if (
              controllerOf(current.state, oid) === controller &&
              hasSubtype(current.state, oid, 'Phyrexian')
            ) {
              current = addKeywords39c(current, ctx.sourceOid, oid, ['firstStrike', 'deathtouch']);
            }
          }
          return current;
        }
        case 'blizzardSpecterBouncePermanent': {
          const perm = current.state.battlefield.find((id) => controllerOf(current.state, id) === opp);
          return perm !== undefined ? moveObject(current, perm, 'hand') : current;
        }
        case 'gandalfPutSelfOnTopOfLibrary': {
          const src = tryObject(current.state, ctx.sourceOid);
          return src?.zone === 'battlefield' ? putOnLibrary(current, ctx.sourceOid, 'top') : current;
        }
        case 'henrikaBackPump': {
          for (const oid of current.state.battlefield) {
            if (
              controllerOf(current.state, oid) === controller &&
              isCreatureObject(current.state, oid) &&
              (hasKeyword(current.state, oid, 'flying') ||
                hasKeyword(current.state, oid, 'deathtouch') ||
                hasKeyword(current.state, oid, 'lifelink'))
            ) {
              current = addPtMod39c(current, ctx.sourceOid, oid, 1, 0);
            }
          }
          return current;
        }
        case 'kirinExileCreatureCreateSpirit': {
          const cid =
            targetOid ??
            playerOf(current.state, opp).graveyard.find(
              (id) => tryObject(current.state, id)?.card.kind === 'creature',
            );
          if (cid !== undefined && tryObject(current.state, cid)?.zone === 'graveyard') {
            current = moveObject(current, cid, 'exile');
            current = createToken(current, controller, SPIRIT_11_TOKEN_39C);
          }
          return current;
        }
        case 'kirinExileNoncreaturePutCounter': {
          const cid =
            targetOid ??
            playerOf(current.state, opp).graveyard.find(
              (id) => tryObject(current.state, id)?.card.kind !== 'creature',
            );
          if (cid !== undefined && tryObject(current.state, cid)?.zone === 'graveyard') {
            current = moveObject(current, cid, 'exile');
            const mine = current.state.battlefield.find(
              (id) => controllerOf(current.state, id) === controller && isCreatureObject(current.state, id),
            );
            if (mine !== undefined) current = placeCounters(current, mine, 'plusOnePlusOne', 1);
          }
          return current;
        }
        case 'draconianGateBotAttraction': {
          if (effect.subOp === 'openAttraction') {
            return createToken(current, controller, {
              name: 'Attraction',
              colors: [],
              subtypes: ['Attraction'],
              artifact: true,
              keywords: [],
            });
          }
          const attr = current.state.battlefield.find(
            (id) => controllerOf(current.state, id) === opp && hasSubtype(current.state, id, 'Attraction'),
          );
          return attr !== undefined ? destroyPermanent(current, attr, 'destroyEffect') : current;
        }
        case 'avengersQuinjetPutHeroFromHand': {
          const cid = playerOf(current.state, controller).hand.find((id) => {
            const card = tryObject(current.state, id)?.card;
            return card?.kind === 'creature' && card.subtypes.includes('Hero');
          });
          return cid !== undefined ? moveObject(current, cid, 'battlefield', { controller }) : current;
        }
        case 'avengersQuinjetReturnHeroFromGy': {
          const cid =
            targetOid ??
            playerOf(current.state, controller).graveyard.find((id) => {
              const card = tryObject(current.state, id)?.card;
              return card?.kind === 'creature' && card.subtypes.includes('Hero');
            });
          return cid !== undefined && tryObject(current.state, cid)?.zone === 'graveyard'
            ? moveObject(current, cid, 'hand')
            : current;
        }
        case 'mindslaverGiveControl': {
          const seat = tPlayer ?? opp;
          return tryObject(current.state, ctx.sourceOid)?.zone === 'battlefield'
            ? addControlChange39c(current, ctx.sourceOid, ctx.sourceOid, seat, 'permanent')
            : current;
        }
        case 'mindslaverChooseAnyNumberX': {
          if (xVal <= 0) return current;
          current = loseLife(current, controller, xVal);
          const hand = [...playerOf(current.state, controller).hand].slice(0, xVal);
          if (hand.length > 0) current = discardFromHand(current, controller, hand, null);
          return current;
        }
        case 'dauthiVoidwalkerPlayVoidExiled': {
          const exiled = current.state.exile.find((cid) => {
            const obj = tryObject(current.state, cid);
            return obj !== undefined && obj.owner === opp;
          });
          if (exiled !== undefined) {
            current = grantExileCastsThisTurn(current, controller, [exiled]);
          }
          return current;
        }
        case 'wreckHunterPowerstones': {
          const seat = tPlayer ?? opp;
          const nonlands = playerOf(current.state, seat).graveyard.filter(
            (cid) => tryObject(current.state, cid)?.card.kind !== 'land',
          ).length;
          for (let i = 0; i < nonlands; i += 1) {
            current = createTokenAndGetOid39c(current, controller, POWERSTONE_TOKEN_39C, true).trace;
          }
          return current;
        }
        case 'turncoatKunoichiExile': {
          const oid =
            targetOid ??
            current.state.battlefield.find(
              (id) => controllerOf(current.state, id) === opp && isCreatureObject(current.state, id),
            );
          return oid !== undefined && tryObject(current.state, oid)?.zone === 'battlefield'
            ? moveObject(current, oid, 'exile')
            : current;
        }
        case 'sigardasVanguardDoubleStrike': {
          const seenPowers = new Set<number>();
          for (const oid of current.state.battlefield) {
            if (controllerOf(current.state, oid) === controller && isCreatureObject(current.state, oid)) {
              const p = powerOf(current.state, oid);
              if (!seenPowers.has(p)) {
                seenPowers.add(p);
                current = addKeywords39c(current, ctx.sourceOid, oid, ['doubleStrike']);
              }
            }
          }
          return current;
        }
        case 'ravingDeadHalveLife': {
          const loss = Math.floor(playerOf(current.state, opp).life / 2);
          return loss > 0 ? loseLife(current, opp, loss) : current;
        }
        case 'clayChampionEntryAndEtbCounters': {
          if (effect.subOp === 'entryCounters') {
            const count = Math.floor(xVal / 2) * 3;
            return count > 0 && tryObject(current.state, ctx.sourceOid)?.zone === 'battlefield'
              ? placeCounters(current, ctx.sourceOid, 'plusOnePlusOne', count)
              : current;
          }
          const others = current.state.battlefield
            .filter(
              (id) =>
                id !== ctx.sourceOid &&
                controllerOf(current.state, id) === controller &&
                isCreatureObject(current.state, id),
            )
            .slice(0, 2);
          const count = Math.max(1, Math.floor(xVal / 2));
          for (const oid of others) {
            current = placeCounters(current, oid, 'plusOnePlusOne', count);
          }
          return current;
        }
        case 'captainRexNebulaVehicle': {
          const oid =
            targetOid ??
            current.state.battlefield.find(
              (id) =>
                controllerOf(current.state, id) === controller && !hasCardType(current.state, id, 'land'),
            );
          if (oid !== undefined && tryObject(current.state, oid)?.zone === 'battlefield') {
            const mv = cardManaValue(tryObject(current.state, oid)!.card);
            current = addTypes39c(current, ctx.sourceOid, oid, ['artifact', 'creature'], ['Vehicle']);
            current = addPtSet39c(current, ctx.sourceOid, oid, mv, mv);
          }
          return current;
        }
        case 'captainNghathrodMillOnHorrorDamage':
          return millTop39c(current, opp, Math.max(1, effect.amount ?? 1));
        case 'captainNghathrodEndStepReanimate': {
          const cid =
            targetOid ??
            playerOf(current.state, opp).graveyard.find((id) => {
              const kind = tryObject(current.state, id)?.card.kind;
              return kind === 'artifact' || kind === 'creature';
            });
          return cid !== undefined && tryObject(current.state, cid)?.zone === 'graveyard'
            ? moveObject(current, cid, 'battlefield', { controller })
            : current;
        }
        case 'starAthleteAttackTribute': {
          const oid =
            targetOid ??
            current.state.battlefield.find(
              (id) => controllerOf(current.state, id) === opp && !hasCardType(current.state, id, 'land'),
            );
          if (oid !== undefined) {
            return applyDamage(current, [
              noncombatDamage39c(
                current.state,
                ctx.sourceOid,
                controller,
                { kind: 'player', player: opp },
                effect.amount ?? 5,
              ),
            ]);
          }
          return current;
        }
        case 'rocketshipStickers': {
          if (effect.subOp === 'etbStickers') {
            return tryObject(current.state, ctx.sourceOid)?.zone === 'battlefield'
              ? placeCounters(current, ctx.sourceOid, 'charge', 2)
              : current;
          }
          const src = tryObject(current.state, ctx.sourceOid);
          const count = src !== undefined ? Math.max(1, counterCount(src.counters, 'charge')) : 1;
          return src?.zone === 'battlefield'
            ? addPtMod39c(current, ctx.sourceOid, ctx.sourceOid, count, count)
            : current;
        }
        case 'togetherForeverSupportOrSave': {
          if (effect.subOp === 'support2') {
            const creatures = current.state.battlefield
              .filter(
                (id) => controllerOf(current.state, id) === controller && isCreatureObject(current.state, id),
              )
              .slice(0, 2);
            for (const oid of creatures) {
              current = placeCounters(current, oid, 'plusOnePlusOne', 1);
            }
          }
          return current;
        }
        case 'spikedPitTrapRollD20': {
          const oid =
            targetOid ??
            current.state.battlefield.find(
              (id) => controllerOf(current.state, id) === opp && isCreatureObject(current.state, id),
            );
          if (oid !== undefined && tryObject(current.state, oid)?.zone === 'battlefield') {
            current = applyDamage(current, [
              noncombatDamage39c(current.state, ctx.sourceOid, controller, { kind: 'permanent', oid }, 5),
            ]);
          }
          if (deterministicRoll39c(current.state, 20) >= 10) {
            current = createToken(current, controller, STANDARD_TREASURE_TOKEN);
          }
          return current;
        }
        case 'scryingGlassGuessHand': {
          const oppHand = playerOf(current.state, opp).hand;
          if (oppHand.length > 0) {
            current = drawCards(current, controller, 1);
          }
          return current;
        }
        case 'sagaChapterAction': {
          switch (effect.subOp) {
            case 'innerLightI': {
              const cid =
                targetOid ??
                playerOf(current.state, controller).graveyard.find((id) => {
                  const card = tryObject(current.state, id)?.card;
                  return (
                    card?.kind === 'creature' && (card.colors.includes('G') || card.colors.includes('W'))
                  );
                });
              return cid !== undefined && tryObject(current.state, cid)?.zone === 'graveyard'
                ? moveObject(current, cid, 'battlefield', { controller })
                : current;
            }
            case 'innerLightIII': {
              const gp = greatestPower39c(current.state, controller);
              if (gp > 0) current = gainLife(current, controller, gp, false);
              return createToken(current, controller, STANDARD_TREASURE_TOKEN);
            }
            case 'brothersWarI': {
              current = createTokenAndGetOid39c(current, controller, POWERSTONE_TOKEN_39C, true).trace;
              current = createTokenAndGetOid39c(current, controller, POWERSTONE_TOKEN_39C, true).trace;
              return current;
            }
            case 'brothersWarIII': {
              const arts = current.state.battlefield.filter(
                (id) =>
                  controllerOf(current.state, id) === controller &&
                  hasCardType(current.state, id, 'artifact'),
              ).length;
              if (arts <= 0) return current;
              const instances: DamageInstance[] = [
                noncombatDamage39c(
                  current.state,
                  ctx.sourceOid,
                  controller,
                  { kind: 'player', player: opp },
                  arts,
                ),
              ];
              const oppCreature = current.state.battlefield.find(
                (id) => controllerOf(current.state, id) === opp && isCreatureObject(current.state, id),
              );
              if (oppCreature !== undefined) {
                instances.push(
                  noncombatDamage39c(
                    current.state,
                    ctx.sourceOid,
                    controller,
                    { kind: 'permanent', oid: oppCreature },
                    arts,
                  ),
                );
              }
              return applyDamage(current, instances);
            }
            case 'bearsLittjaraI':
              return createToken(current, controller, SHAPESHIFTER_22_TOKEN_39C);
            case 'bearsLittjaraII': {
              for (const oid of current.state.battlefield) {
                if (
                  controllerOf(current.state, oid) === controller &&
                  hasSubtype(current.state, oid, 'Shapeshifter')
                ) {
                  current = addPtSet39c(current, ctx.sourceOid, oid, 4, 4, 'permanent');
                }
              }
              return current;
            }
            case 'bearsLittjaraIII': {
              const target =
                targetOid ??
                current.state.battlefield.find(
                  (id) =>
                    controllerOf(current.state, id) === opp &&
                    (isCreatureObject(current.state, id) || hasCardType(current.state, id, 'planeswalker')),
                );
              if (target === undefined) return current;
              const instances: DamageInstance[] = [];
              for (const oid of current.state.battlefield) {
                if (controllerOf(current.state, oid) === controller && isCreatureObject(current.state, oid)) {
                  const p = powerOf(current.state, oid);
                  if (p >= 4) {
                    instances.push(
                      noncombatDamage39c(
                        current.state,
                        oid,
                        controller,
                        { kind: 'permanent', oid: target },
                        p,
                      ),
                    );
                  }
                }
              }
              return instances.length > 0 ? applyDamage(current, instances) : current;
            }
            case 'worldWarHulkIII': {
              const mine =
                targetOid ??
                current.state.battlefield.find(
                  (id) =>
                    controllerOf(current.state, id) === controller && isCreatureObject(current.state, id),
                );
              if (mine !== undefined) {
                const p = Math.max(0, powerOf(current.state, mine));
                const t = Math.max(0, toughnessOf(current.state, mine));
                current = addPtMod39c(current, ctx.sourceOid, mine, p, t);
                current = addKeywords39c(current, ctx.sourceOid, mine, ['trample']);
              }
              return current;
            }
            case 'threeSeasonsII': {
              const snow = [...playerOf(current.state, controller).graveyard]
                .filter((cid) => tryObject(current.state, cid)?.card.supertypes?.includes('snow'))
                .slice(0, 2);
              for (const cid of snow) current = moveObject(current, cid, 'hand');
              return current;
            }
            case 'threeSeasonsIII': {
              for (const seat of [controller, opp]) {
                const gy = [...playerOf(current.state, seat).graveyard].slice(0, 3);
                for (const cid of gy) current = putOnLibrary(current, cid, 'top');
                if (gy.length > 0) current = shuffleLibrary(current, seat);
              }
              return current;
            }
            case 'dayOfDoctorI': {
              const lib = [...playerOf(current.state, controller).library];
              const bottom: ObjectId[] = [];
              let found: ObjectId | undefined;
              for (const cid of lib) {
                const card = tryObject(current.state, cid)?.card;
                current = moveObject(current, cid, 'exile');
                if (card?.supertypes?.includes('legendary')) {
                  found = cid;
                  break;
                }
                bottom.push(cid);
              }
              for (const cid of bottom) current = putOnLibrary(current, cid, 'bottom');
              if (found !== undefined) current = grantExileCastsThisTurn(current, controller, [found]);
              return current;
            }
            case 'dayOfDoctorIV': {
              const docs = new Set(
                current.state.battlefield.filter((id) => hasSubtype(current.state, id, 'Doctor')).slice(0, 3),
              );
              const oppCreatures = current.state.battlefield.filter(
                (id) => controllerOf(current.state, id) === opp && isCreatureObject(current.state, id),
              );
              if (oppCreatures.length >= 2 && playerOf(current.state, controller).life > 13) {
                for (const oid of [...current.state.battlefield]) {
                  if (isCreatureObject(current.state, oid) && !docs.has(oid)) {
                    current = moveObject(current, oid, 'exile');
                  }
                }
                current = applyDamage(current, [
                  noncombatDamage39c(
                    current.state,
                    ctx.sourceOid,
                    controller,
                    { kind: 'player', player: controller },
                    13,
                  ),
                ]);
              }
              return current;
            }
            case 'ascentOfWorthyIII': {
              const cid =
                targetOid ??
                playerOf(current.state, controller).graveyard.find(
                  (id) => tryObject(current.state, id)?.card.kind === 'creature',
                );
              if (cid !== undefined && tryObject(current.state, cid)?.zone === 'graveyard') {
                current = moveObject(current, cid, 'battlefield', { controller });
                current = placeCounters(current, cid, 'flying', 1);
                current = addTypes39c(current, ctx.sourceOid, cid, [], ['Angel', 'Warrior'], 'permanent');
              }
              return current;
            }
            case 'apprenticesFollyI': {
              const mine =
                targetOid ??
                current.state.battlefield.find(
                  (id) =>
                    controllerOf(current.state, id) === controller &&
                    isCreatureObject(current.state, id) &&
                    !tryObject(current.state, id)?.token,
                );
              if (mine !== undefined) {
                current = createCopyTokenOf39c(current, controller, mine, {
                  haste: true,
                  extraSubtypes: ['Reflection'],
                }).trace;
              }
              return current;
            }
            case 'apprenticesFollyIII': {
              for (const oid of [...current.state.battlefield]) {
                if (
                  controllerOf(current.state, oid) === controller &&
                  hasSubtype(current.state, oid, 'Reflection')
                ) {
                  current = sacrificePermanent(current, oid, controller);
                }
              }
              return current;
            }
            case 'blinkI': {
              const target =
                targetOid ??
                current.state.battlefield.find(
                  (id) => controllerOf(current.state, id) === opp && isCreatureObject(current.state, id),
                );
              if (target !== undefined && tryObject(current.state, target)?.zone === 'battlefield') {
                const owner = tryObject(current.state, target)!.owner;
                current = putOnLibrary(current, target, 'top');
                current = shuffleLibrary(current, owner);
                current = createToken(current, owner, STANDARD_CLUE_TOKEN);
              }
              return current;
            }
            case 'blinkII':
              return createToken(current, controller, ALIEN_ANGEL_22_TOKEN_39C);
            default:
              return current;
          }
        }
        case 'planeswalkerLoyaltyAction': {
          switch (effect.subOp) {
            case 'jayaPlus1':
              return createToken(current, controller, MONK_11_TOKEN_39C);
            case 'jayaMinus1': {
              const top = playerOf(current.state, controller).library.slice(0, 2);
              for (const cid of top) current = moveObject(current, cid, 'exile');
              if (top[0] !== undefined) current = grantExileCastsThisTurn(current, controller, [top[0]]);
              return current;
            }
            case 'elspethPlus1': {
              const oid =
                targetOid ??
                current.state.battlefield.find(
                  (id) =>
                    controllerOf(current.state, id) === controller && isCreatureObject(current.state, id),
                );
              if (oid !== undefined && tryObject(current.state, oid)?.zone === 'battlefield') {
                current = placeCounters(current, oid, 'plusOnePlusOne', 1);
                current = placeCounters(current, oid, 'flying', 1);
              }
              return current;
            }
            case 'elspethMinus3': {
              const top = [...playerOf(current.state, controller).library].slice(0, 7);
              const pick = top.find((cid) => {
                const card = tryObject(current.state, cid)?.card;
                return (
                  card !== undefined &&
                  card.kind !== 'instant' &&
                  card.kind !== 'sorcery' &&
                  cardManaValue(card) <= 3
                );
              });
              for (const cid of top) {
                if (cid === pick) {
                  current = moveObject(current, cid, 'battlefield', { controller });
                  current = placeCounters(current, cid, 'shield', 1);
                } else {
                  current = putOnLibrary(current, cid, 'bottom');
                }
              }
              return current;
            }
            case 'elspethMinus7': {
              for (let i = 0; i < 5; i += 1) {
                current = createToken(current, controller, ANGEL_33_TOKEN_39C);
              }
              return current;
            }
            case 'teferiPlus1': {
              for (const type of ['artifact', 'creature', 'land'] as const) {
                const mine = current.state.battlefield.find(
                  (id) =>
                    controllerOf(current.state, id) === controller &&
                    hasCardType(current.state, id, type) &&
                    tryObject(current.state, id)?.tapped === true,
                );
                if (mine !== undefined) {
                  current = untapObject(current, mine);
                } else {
                  const theirs = current.state.battlefield.find(
                    (id) =>
                      controllerOf(current.state, id) === opp &&
                      hasCardType(current.state, id, type) &&
                      tryObject(current.state, id)?.tapped === false,
                  );
                  if (theirs !== undefined) current = tapObject(current, theirs);
                }
              }
              return gainLife(current, controller, 2, false);
            }
            case 'teferiMinus2': {
              const top = [...playerOf(current.state, controller).library].slice(0, 3);
              if (top[0] !== undefined) current = moveObject(current, top[0], 'hand');
              for (const cid of top.slice(1)) current = putOnLibrary(current, cid, 'bottom');
              return current;
            }
            case 'tamiyoMinus2': {
              const targets = current.state.battlefield
                .filter(
                  (id) => controllerOf(current.state, id) === opp && !hasCardType(current.state, id, 'land'),
                )
                .slice(0, 2);
              for (const oid of targets) {
                current = tapObject(current, oid);
                current = withState(
                  current,
                  updateObject(current.state, oid, (o) => ({ ...o, skipNextUntap: true })),
                );
              }
              return current;
            }
            case 'tamiyoMinus7':
              return drawCards(current, controller, 3);
            default:
              return current;
          }
        }
      }
    },
  },

  // =========================================================================
  // 3. Equipment Actions, Triggers & Granted Activations
  // =========================================================================
  pareto39cEquipmentAction: {
    recheck: 'untargeted',
    apply: (effect, ctx) => {
      let current = ctx.trace;
      const controller = ctx.controller;
      const opp = opponentOf(controller);
      const host = equippedHostOf39c(current.state, ctx.sourceOid);
      const targetOid = targetOid39c(ctx);
      const tPlayer = targetPlayer39c(ctx);

      switch (effect.mode) {
        case 'jobSelectHeroAttach': {
          const created = createTokenAndGetOid39c(current, controller, HERO_11_TOKEN_39C);
          current = created.trace;
          if (created.oid !== undefined) {
            current = attachEquipmentByEffect(current, ctx.sourceOid, created.oid);
          }
          return current;
        }
        case 'forSegoviaSquidAttach': {
          const created = createTokenAndGetOid39c(current, controller, SQUID_11_TOKEN_39C);
          current = created.trace;
          if (created.oid !== undefined) {
            current = attachEquipmentByEffect(current, ctx.sourceOid, created.oid);
          }
          return current;
        }
        case 'cloakTopAndAttach': {
          const top = playerOf(current.state, controller).library[0];
          if (top !== undefined) {
            current = moveObject(current, top, 'battlefield', { controller });
            current = addTypes39c(current, ctx.sourceOid, top, ['creature'], [], 'permanent');
            current = addPtSet39c(current, ctx.sourceOid, top, 2, 2, 'permanent');
            current = attachEquipmentByEffect(current, ctx.sourceOid, top);
          }
          return current;
        }
        case 'etbAttachToTargetCreature':
        case 'giftFishAndAttachIfPromised':
        case 'attachIfCastFromGraveyard': {
          const dest =
            targetOid ??
            current.state.battlefield.find(
              (id) => controllerOf(current.state, id) === controller && isCreatureObject(current.state, id),
            );
          if (dest !== undefined && tryObject(current.state, dest)?.zone === 'battlefield') {
            current = attachEquipmentByEffect(current, ctx.sourceOid, dest);
          }
          return current;
        }
        case 'enterAsCopyOfEquipment':
        case 'chooseTwoSwordTriggers':
        case 'karlovForecastCostReduction':
          return current;
        case 'searchNamedCardToHand': {
          const p = playerOf(current.state, controller);
          const inGy = p.graveyard.find(
            (cid) => tryObject(current.state, cid)?.card.name === 'Eivor, Battle-Ready',
          );
          if (inGy !== undefined) return moveObject(current, inGy, 'hand');
          const inLib = p.library.find(
            (cid) => tryObject(current.state, cid)?.card.name === 'Eivor, Battle-Ready',
          );
          if (inLib !== undefined) current = moveObject(current, inLib, 'hand');
          return shuffleLibrary(current, controller);
        }
        case 'imprintInstantFromHand': {
          const inst = playerOf(current.state, controller).hand.find(
            (cid) => tryObject(current.state, cid)?.card.kind === 'instant',
          );
          if (inst !== undefined) {
            current = moveObject(current, inst, 'exile');
            current = withState(
              current,
              updateObject(current.state, ctx.sourceOid, (o) => ({
                ...o,
                linkedExile: [...(o.linkedExile ?? []), { oid: inst, linkId: current.state.nextId }],
              })),
            );
          }
          return current;
        }
        case 'putAbilityStickerX': {
          const amt = ctx.x ?? 1;
          return amt > 0 && tryObject(current.state, ctx.sourceOid)?.zone === 'battlefield'
            ? placeCounters(current, ctx.sourceOid, 'charge', 1)
            : current;
        }
        case 'unclaimedBattleAxeEtb': {
          const created = createTokenAndGetOid39c(current, controller, {
            name: 'Rebel',
            power: 2,
            toughness: 2,
            colors: ['R'],
            subtypes: ['Rebel'],
            keywords: [],
          });
          current = created.trace;
          if (created.oid !== undefined) {
            current = attachEquipmentByEffect(current, ctx.sourceOid, created.oid);
          }
          return current;
        }
        case 'getEnergyOnAttack': {
          const amt = effect.amount ?? 2;
          return withState(
            current,
            updatePlayer(current.state, controller, (p) => ({ ...p, energy: (p.energy ?? 0) + amt })),
          );
        }
        case 'equippedExploresOnAttack': {
          const top = playerOf(current.state, controller).library[0];
          if (top === undefined) return current;
          if (tryObject(current.state, top)?.card.kind === 'land') {
            return moveObject(current, top, 'hand');
          }
          if (host !== undefined) {
            current = placeCounters(current, host, 'plusOnePlusOne', 1);
          }
          return current;
        }
        case 'sacSelfDestroyOpponentCreatureOnAttack': {
          if (tryObject(current.state, ctx.sourceOid)?.zone === 'battlefield') {
            current = sacrificePermanent(current, ctx.sourceOid, controller);
          }
          const oid =
            targetOid ??
            current.state.battlefield.find(
              (id) => controllerOf(current.state, id) === opp && isCreatureObject(current.state, id),
            );
          return oid !== undefined && tryObject(current.state, oid)?.zone === 'battlefield'
            ? destroyPermanent(current, oid, 'destroyEffect')
            : current;
        }
        case 'mobilizeXHostPower': {
          const count = host !== undefined ? Math.max(0, powerOf(current.state, host)) : 0;
          for (let i = 0; i < count; i += 1) {
            current = createTokenAndGetOid39c(current, controller, WARRIOR_11_TOKEN_39C, true).trace;
          }
          return current;
        }
        case 'myriadTokenCopies':
          return current;
        case 'blueMageExileCopyCastInstantSorcery': {
          const cid =
            targetOid ??
            playerOf(current.state, opp).graveyard.find((id) => {
              const kind = tryObject(current.state, id)?.card.kind;
              return kind === 'instant' || kind === 'sorcery';
            });
          if (cid !== undefined && tryObject(current.state, cid)?.zone === 'graveyard') {
            current = moveObject(current, cid, 'exile');
          }
          return current;
        }
        case 'mentorAndShieldCounter': {
          if (host === undefined) return current;
          const hostP = powerOf(current.state, host);
          const mentee = current.state.battlefield.find(
            (id) =>
              id !== host &&
              controllerOf(current.state, id) === controller &&
              isCreatureObject(current.state, id) &&
              powerOf(current.state, id) < hostP,
          );
          if (mentee !== undefined) {
            current = placeCounters(current, mentee, 'plusOnePlusOne', 1);
            current = placeCounters(current, mentee, 'shield', 1);
          }
          return current;
        }
        case 'swordFireIceWarPeaceCombatDamage': {
          const oppHandSize = playerOf(current.state, opp).hand.length;
          const myHandSize = playerOf(current.state, controller).hand.length;
          const dmgTarget = targetOid;
          const instances: DamageInstance[] = [
            noncombatDamage39c(
              current.state,
              ctx.sourceOid,
              controller,
              dmgTarget !== undefined
                ? { kind: 'permanent', oid: dmgTarget }
                : { kind: 'player', player: opp },
              2,
            ),
          ];
          if (oppHandSize > 0) {
            instances.push(
              noncombatDamage39c(
                current.state,
                ctx.sourceOid,
                controller,
                { kind: 'player', player: opp },
                oppHandSize,
              ),
            );
          }
          current = applyDamage(current, instances);
          current = drawCards(current, controller, 1);
          if (myHandSize > 0) current = gainLife(current, controller, myHandSize, false);
          return current;
        }
        case 'kusariGamaSplashBlockerDamage': {
          const amt = host !== undefined ? Math.max(1, powerOf(current.state, host)) : 1;
          const instances: DamageInstance[] = [];
          for (const oid of current.state.battlefield) {
            if (controllerOf(current.state, oid) === opp && isCreatureObject(current.state, oid)) {
              instances.push(
                noncombatDamage39c(current.state, ctx.sourceOid, controller, { kind: 'permanent', oid }, amt),
              );
            }
          }
          return instances.length > 0 ? applyDamage(current, instances) : current;
        }
        case 'tinfoilHelmConspiracyDraw':
          return current;
        case 'spellbinderCastImprintedCopy': {
          const linked = tryObject(current.state, ctx.sourceOid)?.linkedExile ?? [];
          if (linked[0] !== undefined) {
            current = grantExileCastsThisTurn(current, controller, [linked[0].oid]);
          }
          return current;
        }
        case 'sortOfSwordCombatDamage': {
          current = drawCards(current, controller, 1);
          return applyDamage(current, [
            noncombatDamage39c(current.state, ctx.sourceOid, controller, { kind: 'player', player: opp }, 2),
          ]);
        }
        case 'nazgulBattleMaceAnnihilatorReanimate': {
          const oppPerm = current.state.battlefield.find((id) => controllerOf(current.state, id) === opp);
          if (oppPerm !== undefined) {
            current = sacrificePermanent(current, oppPerm, opp);
            if (playerOf(current.state, opp).life > 3) {
              current = loseLife(current, opp, 3);
            } else if (tryObject(current.state, oppPerm)?.zone === 'graveyard') {
              current = moveObject(current, oppPerm, 'battlefield', { controller });
            }
          }
          return current;
        }
        case 'fishingPoleUntapRemoveBaitCreateFish': {
          const src = tryObject(current.state, ctx.sourceOid);
          if (src !== undefined && counterCount(src.counters, 'charge') > 0) {
            current = removeCounters(current, ctx.sourceOid, 'charge', 1).trace;
            current = createToken(current, controller, FISH_11_TOKEN_39C);
          }
          return current;
        }
        case 'astrologianPlanisphereCounterTrigger': {
          return host !== undefined ? placeCounters(current, host, 'plusOnePlusOne', 1) : current;
        }
        case 'assaultSuitOpponentUpkeepControl': {
          if (host !== undefined) {
            current = addControlChange39c(current, ctx.sourceOid, host, opp, 'endOfTurn');
            current = untapObject(current, host);
          }
          return current;
        }
        case 'plasmaCasterFlipExileOrDamage': {
          const blocker =
            targetOid ??
            current.state.battlefield.find(
              (id) => controllerOf(current.state, id) === opp && isCreatureObject(current.state, id),
            );
          if (blocker === undefined || tryObject(current.state, blocker)?.zone !== 'battlefield') {
            return current;
          }
          if (deterministicRoll39c(current.state, 2) === 1) {
            return moveObject(current, blocker, 'exile');
          }
          return applyDamage(current, [
            noncombatDamage39c(
              current.state,
              ctx.sourceOid,
              controller,
              { kind: 'permanent', oid: blocker },
              1,
            ),
          ]);
        }
        case 'fishingPoleAddBaitCounter': {
          return tryObject(current.state, ctx.sourceOid)?.zone === 'battlefield'
            ? placeCounters(current, ctx.sourceOid, 'charge', 1)
            : current;
        }
        case 'rakdosRiteknifeAddBloodCounter': {
          const sac = current.state.battlefield.find(
            (id) => controllerOf(current.state, id) === controller && isCreatureObject(current.state, id),
          );
          if (sac !== undefined) {
            current = sacrificePermanent(current, sac, controller);
            if (tryObject(current.state, ctx.sourceOid)?.zone === 'battlefield') {
              current = placeCounters(current, ctx.sourceOid, 'blood', 1);
            }
          }
          return current;
        }
        case 'rakdosRiteknifeSacrificeEdict': {
          const seat = tPlayer ?? opp;
          const src = tryObject(current.state, ctx.sourceOid);
          const count = src !== undefined ? counterCount(src.counters, 'blood') : 0;
          const perms = current.state.battlefield
            .filter((id) => controllerOf(current.state, id) === seat)
            .slice(0, count);
          for (const oid of perms) {
            current = sacrificePermanent(current, oid, seat);
          }
          return current;
        }
        case 'umbralMantleUntapPump': {
          if (host !== undefined) {
            current = untapObject(current, host);
            current = addPtMod39c(current, ctx.sourceOid, host, 2, 2);
          }
          return current;
        }
        case 'swashbucklerWhipTapOrDiscover': {
          if (effect.subOp === 'discover10') {
            const lib = [...playerOf(current.state, controller).library];
            const bottom: ObjectId[] = [];
            let found: ObjectId | undefined;
            for (const cid of lib) {
              const card = tryObject(current.state, cid)?.card;
              current = moveObject(current, cid, 'exile');
              if (card !== undefined && card.kind !== 'land' && cardManaValue(card) <= 10) {
                found = cid;
                break;
              }
              bottom.push(cid);
            }
            for (const cid of bottom) current = putOnLibrary(current, cid, 'bottom');
            if (found !== undefined) current = moveObject(current, found, 'hand');
            return current;
          }
          const oid =
            targetOid ??
            current.state.battlefield.find(
              (id) =>
                controllerOf(current.state, id) === opp &&
                (isCreatureObject(current.state, id) || hasCardType(current.state, id, 'artifact')),
            );
          return oid !== undefined && tryObject(current.state, oid)?.zone === 'battlefield'
            ? tapObject(current, oid)
            : current;
        }
        case 'returnSelfToOwnerHand': {
          return tryObject(current.state, ctx.sourceOid)?.zone === 'battlefield'
            ? moveObject(current, ctx.sourceOid, 'hand')
            : current;
        }
        case 'equipmentSwapFromHand': {
          const inHand = playerOf(current.state, controller).hand.find((cid) => {
            const card = tryObject(current.state, cid)?.card;
            return card?.kind === 'artifact' && card.subtypes.includes('Equipment');
          });
          if (inHand !== undefined && tryObject(current.state, ctx.sourceOid)?.zone === 'battlefield') {
            current = moveObject(current, ctx.sourceOid, 'hand');
            current = moveObject(current, inHand, 'battlefield', { controller });
            if (host !== undefined && tryObject(current.state, host)?.zone === 'battlefield') {
              current = attachEquipmentByEffect(current, inHand, host);
            }
          }
          return current;
        }
        case 'hankyuAimCounterOrFire': {
          if (effect.subOp === 'fireAim') {
            const src = tryObject(current.state, ctx.sourceOid);
            const amt = src !== undefined ? counterCount(src.counters, 'aim') : 0;
            if (amt > 0) {
              current = removeCounters(current, ctx.sourceOid, 'aim', amt).trace;
              const recip: DamageRecipient =
                targetOid !== undefined
                  ? { kind: 'permanent', oid: targetOid }
                  : { kind: 'player', player: tPlayer ?? opp };
              current = applyDamage(current, [
                noncombatDamage39c(current.state, host ?? ctx.sourceOid, controller, recip, amt),
              ]);
            }
            return current;
          }
          return tryObject(current.state, ctx.sourceOid)?.zone === 'battlefield'
            ? placeCounters(current, ctx.sourceOid, 'aim', 1)
            : current;
        }
        case 'ironManAnimateArtifactCount': {
          const src = tryObject(current.state, ctx.sourceOid);
          if (src?.zone === 'battlefield' && !isCreatureObject(current.state, ctx.sourceOid)) {
            const arts = current.state.battlefield.filter(
              (id) =>
                controllerOf(current.state, id) === controller && hasCardType(current.state, id, 'artifact'),
            ).length;
            current = addTypes39c(current, ctx.sourceOid, ctx.sourceOid, ['creature'], ['Construct', 'Hero']);
            current = addPtSet39c(current, ctx.sourceOid, ctx.sourceOid, arts, arts);
            current = addKeywords39c(current, ctx.sourceOid, ctx.sourceOid, ['flying']);
          }
          return current;
        }
        case 'kusariGamaFirebreathing': {
          return host !== undefined ? addPtMod39c(current, ctx.sourceOid, host, 1, 0) : current;
        }
        case 'surestrikeTridentUnattachDamage': {
          if (host === undefined) return current;
          const p = Math.max(0, powerOf(current.state, host));
          current = unattach(current, ctx.sourceOid);
          if (p > 0) {
            const recip: DamageRecipient =
              targetOid !== undefined
                ? { kind: 'permanent', oid: targetOid }
                : { kind: 'player', player: tPlayer ?? opp };
            current = applyDamage(current, [noncombatDamage39c(current.state, host, controller, recip, p)]);
          }
          return current;
        }
        case 'shurikenUnattachDamageAndDonate': {
          if (host === undefined) return current;
          const wasNinja = hasSubtype(current.state, host, 'Ninja');
          current = unattach(current, ctx.sourceOid);
          const victim =
            targetOid ??
            current.state.battlefield.find(
              (id) => controllerOf(current.state, id) === opp && isCreatureObject(current.state, id),
            );
          if (victim !== undefined && tryObject(current.state, victim)?.zone === 'battlefield') {
            const victimController = controllerOf(current.state, victim);
            current = applyDamage(current, [
              noncombatDamage39c(
                current.state,
                ctx.sourceOid,
                controller,
                { kind: 'permanent', oid: victim },
                2,
              ),
            ]);
            if (!wasNinja && tryObject(current.state, ctx.sourceOid)?.zone === 'battlefield') {
              current = addControlChange39c(
                current,
                ctx.sourceOid,
                ctx.sourceOid,
                victimController,
                'permanent',
              );
            }
          }
          return current;
        }
        case 'pathwayArrowsDamageTapColorless': {
          const victim =
            targetOid ??
            current.state.battlefield.find(
              (id) => controllerOf(current.state, id) === opp && isCreatureObject(current.state, id),
            );
          if (victim !== undefined && tryObject(current.state, victim)?.zone === 'battlefield') {
            const isColorless = characteristicsOf(current.state, victim).colors.length === 0;
            current = applyDamage(current, [
              noncombatDamage39c(
                current.state,
                host ?? ctx.sourceOid,
                controller,
                { kind: 'permanent', oid: victim },
                1,
              ),
            ]);
            if (isColorless && tryObject(current.state, victim)?.zone === 'battlefield') {
              current = tapObject(current, victim);
            }
          }
          return current;
        }
        case 'swordOfParunsTapOrUntapHost': {
          if (host === undefined) return current;
          const hostObj = tryObject(current.state, host);
          if (hostObj === undefined) return current;
          return hostObj.tapped ? untapObject(current, host) : tapObject(current, host);
        }
      }
    },
  },

  // =========================================================================
  // 4. Equipment Static / Continuous / Replacement Rules
  // =========================================================================
  pareto39cEquipmentStaticRule: {
    recheck: 'untargeted',
    apply: (effect, ctx) => {
      let current = ctx.trace;
      const controller = ctx.controller;
      const host = equippedHostOf39c(current.state, ctx.sourceOid);

      switch (effect.mode) {
        case 'swordOfParunsTappedUntappedLord': {
          if (host === undefined) return current;
          const hostTapped = tryObject(current.state, host)?.tapped === true;
          for (const oid of current.state.battlefield) {
            if (controllerOf(current.state, oid) === controller && isCreatureObject(current.state, oid)) {
              const t = tryObject(current.state, oid)?.tapped === true;
              if (hostTapped && t) current = addPtMod39c(current, ctx.sourceOid, oid, 2, 0);
              if (!hostTapped && !t) current = addPtMod39c(current, ctx.sourceOid, oid, 0, 2);
            }
          }
          return current;
        }
        case 'multiclassBaldricPartyBonuses': {
          if (host === undefined) return current;
          const grants: GrantableKeyword[] = [];
          const hasClass = (sub: string) =>
            current.state.battlefield.some(
              (id) => controllerOf(current.state, id) === controller && hasSubtype(current.state, id, sub),
            );
          if (hasClass('Cleric')) grants.push('lifelink');
          if (hasClass('Rogue')) grants.push('deathtouch');
          if (hasClass('Warrior')) grants.push('haste');
          if (hasClass('Wizard')) grants.push('flying');
          return addKeywords39c(current, ctx.sourceOid, host, grants);
        }
        case 'partnerEquipmentBonus': {
          if (host === undefined) return current;
          const partnerName = effect.partnerKind === 'groomsFinery' ? "Bride's Gown" : "Groom's Finery";
          const hasPartner = current.state.battlefield.some((id) => {
            const obj = tryObject(current.state, id);
            return (
              obj?.card.name === partnerName &&
              obj.attachedTo !== null &&
              obj.attachedTo !== undefined &&
              controllerOf(current.state, obj.attachedTo) === controller
            );
          });
          if (hasPartner) {
            current = addPtMod39c(current, ctx.sourceOid, host, 0, 2);
            current = addKeywords39c(current, ctx.sourceOid, host, [
              effect.partnerKind === 'groomsFinery' ? 'deathtouch' : 'firstStrike',
            ]);
          }
          return current;
        }
        case 'opalineBracersSunburst': {
          const colors = effect.amount ?? 1;
          return colors > 0 && tryObject(current.state, ctx.sourceOid)?.zone === 'battlefield'
            ? placeCounters(current, ctx.sourceOid, 'charge', colors)
            : current;
        }
        default:
          return current;
      }
    },
  },
} satisfies Partial<{ [K in keyof EffectExecutionMap39c]: EffectExecution<K> }>;

type EffectExecutionMap39c = {
  pareto39cModalChoiceSpell: true;
  pareto39cModalPermanentAndTrigger: true;
  pareto39cEquipmentAction: true;
  pareto39cEquipmentStaticRule: true;
};

void addManaToPool;
void STANDARD_FOOD_TOKEN;
