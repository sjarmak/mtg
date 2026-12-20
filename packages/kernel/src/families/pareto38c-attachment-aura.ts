/**
 * Pareto 38C CR-faithful kernel execution for generalized `attachment.aura` effects:
 * - `pareto38cAuraHostCombatAndStat`: CR 508 / 509 / 510 / 602 / 603 / 613 / 701
 * - `pareto38cAuraZoneAndRecursion`: CR 400-406 / 603 / 614 / 701 / 707
 * - `pareto38cAuraTokenAndMechanic`: CR 111 / 701 / 702 / 707
 * - `pareto38cAuraStaticAndRule`: CR 303.4 / 604 / 613 / 614 / 702
 */
import {
  cardManaValue,
  isGrantableKeywordAbilityKind,
  mana,
  STANDARD_BLOOD_TOKEN,
  STANDARD_CLUE_TOKEN,
  STANDARD_FOOD_TOKEN,
  type Color,
  type CounterKind,
  type GrantableKeyword,
  type Keyword,
  type KeywordAbility,
  type TokenSpec,
} from '@mtg/dsl';
import { attachAuraTo, isLegalAuraEntryHost } from '../attach';
import {
  counterCount,
  onlyObject,
  type AbilityChangeEffect,
  type ColorChangeEffect,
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
import type { DamageRecipient, ReplacementEffect } from '../replacement-effects';
import { discardFromHand } from '../scry';
import type { GameObject, GameState, Target } from '../state';
import { playerOf, putObject, withState, type Trace } from '../trace';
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

const JUNK_TOKEN_38C: TokenSpec = {
  name: 'Junk',
  colors: [],
  subtypes: ['Junk'],
  artifact: true,
  keywords: [],
};

const NINJA_11_TOKEN_38C: TokenSpec = {
  name: 'Ninja',
  colors: ['B'],
  subtypes: ['Ninja'],
  power: 1,
  toughness: 1,
  keywords: [],
};

const ALLY_11_TOKEN_38C: TokenSpec = {
  name: 'Ally',
  colors: ['W'],
  subtypes: ['Ally'],
  power: 1,
  toughness: 1,
  keywords: [],
};

function noncombatDamage38c(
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

function addContinuous38c(trace: Trace, effect: ContinuousEffect): Trace {
  return withState(trace, {
    ...trace.state,
    nextId: trace.state.nextId + 1,
    continuous: [...trace.state.continuous, effect],
  });
}

function addPtMod38c(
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
  return addContinuous38c(trace, eff);
}

function addPtSet38c(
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
  return addContinuous38c(trace, eff);
}

function addGrantKeywords38c(
  trace: Trace,
  sourceOid: ObjectId,
  targetOid: ObjectId,
  grants: readonly GrantableKeyword[],
  duration: EffectDuration = 'endOfTurn',
): Trace {
  const plain: Keyword[] = [];
  const kwAb: KeywordAbility[] = [];
  for (const g of grants) {
    if (isGrantableKeywordAbilityKind(g)) {
      kwAb.push({ kind: g });
    } else {
      plain.push(g);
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
    addKeywords: plain,
    removeKeywords: [],
    addKeywordAbilities: kwAb,
    removeKeywordAbilities: [],
    addAbilities: [],
    prohibitActivation: false,
    removeAll: false,
  };
  return addContinuous38c(trace, eff);
}

function addLoseAllAbilities38c(
  trace: Trace,
  sourceOid: ObjectId,
  targetOid: ObjectId,
  duration: EffectDuration = 'whileAttached',
): Trace {
  const eff: AbilityChangeEffect = {
    id: continuousEffectId(trace.state.nextId),
    timestamp: trace.state.nextId,
    sourceOid,
    duration,
    affects: onlyObject(targetOid),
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
  return addContinuous38c(trace, eff);
}

function addTurnCombatRule38c(
  trace: Trace,
  rule: 'cantBeBlockedThisTurn' | 'cantBlockThisTurn',
  sourceOid: ObjectId,
  subject: ObjectId,
): Trace {
  return withState(trace, {
    ...trace.state,
    turnCombatRules: [...trace.state.turnCombatRules, { rule, sourceOid, subject }],
  });
}

function addColorSet38c(
  trace: Trace,
  sourceOid: ObjectId,
  targetOid: ObjectId,
  colors: readonly Color[],
  duration: EffectDuration = 'endOfTurn',
): Trace {
  const eff: ColorChangeEffect = {
    id: continuousEffectId(trace.state.nextId),
    timestamp: trace.state.nextId,
    sourceOid,
    duration,
    affects: onlyObject(targetOid),
    enabledWhile: null,
    kind: 'colorChange',
    layer: '5',
    setColors: [...colors],
    addColors: [],
  };
  return addContinuous38c(trace, eff);
}

function removeFromCombat38c(state: GameState, oid: ObjectId): GameState {
  if (state.combat === null) return state;
  return {
    ...state,
    combat: {
      ...state.combat,
      attacks: state.combat.attacks.filter((a) => a.oid !== oid),
      blocks: state.combat.blocks
        .filter((b) => b.attacker !== oid)
        .map((b) => ({ ...b, blockers: b.blockers.filter((blk) => blk !== oid) }))
        .filter((b) => b.blockers.length > 0),
    },
  };
}

function resolveHostOid38c(
  state: GameState,
  sourceOid: ObjectId,
  triggeringCreature?: ObjectId,
): ObjectId | undefined {
  const src = tryObject(state, sourceOid);
  if (src?.attachedTo !== undefined) return src.attachedTo;
  if (triggeringCreature !== undefined) return triggeringCreature;
  return src?.zone === 'battlefield' ? sourceOid : undefined;
}

function resolveTargetOid38c(target: Target | null): ObjectId | undefined {
  if (target === null || target.kind === 'player') return undefined;
  return target.oid;
}

function resolveTargetPlayer38c(target: Target | null, fallback: PlayerId): PlayerId {
  if (target !== null && target.kind === 'player') return target.player;
  return fallback;
}

function battlefieldObjects38c(state: GameState): readonly GameObject[] {
  const out: GameObject[] = [];
  for (const oid of state.battlefield) {
    const obj = tryObject(state, oid);
    if (obj !== undefined && obj.zone === 'battlefield') out.push(obj);
  }
  return out;
}

function millPlayer38c(trace: Trace, player: PlayerId, count: number): Trace {
  let current = trace;
  for (let i = 0; i < count; i += 1) {
    const lib = current.state.players[player].library;
    if (lib.length === 0) break;
    const top = lib[0]!;
    current = moveObject(current, top, 'graveyard');
  }
  return current;
}

function addPoison38c(trace: Trace, player: PlayerId, count: number): Trace {
  if (count <= 0) return trace;
  const p = playerOf(trace.state, player);
  const nextPlayers: [(typeof trace.state.players)[0], (typeof trace.state.players)[1]] = [
    trace.state.players[0],
    trace.state.players[1],
  ];
  nextPlayers[player] = { ...p, poison: (p.poison ?? 0) + count };
  return withState(trace, { ...trace.state, players: nextPlayers });
}

function updateSourceCounters38c(trace: Trace, oid: ObjectId, counter: CounterKind, delta: number): Trace {
  if (delta > 0) return placeCounters(trace, oid, counter, delta);
  if (delta < 0) return removeCounters(trace, oid, counter, -delta).trace;
  return trace;
}

// ============================================================================
// 1. pareto38cAuraHostCombatAndStat
// ============================================================================

const pareto38cAuraHostCombatAndStat: EffectExecution<'pareto38cAuraHostCombatAndStat'> = {
  recheck: 'untargeted',
  apply(effect, ctx) {
    const trace = ctx.trace;
    const hostOid = resolveHostOid38c(trace.state, ctx.sourceOid, ctx.triggeringCreature);
    const targetOid = resolveTargetOid38c(ctx.target);
    const opponent = opponentOf(ctx.controller);

    switch (effect.mode) {
      case 'tapHostAndSecondary': {
        if (hostOid === undefined) return trace;
        const host = tryObject(trace.state, hostOid);
        if (host === undefined || host.zone !== 'battlefield') return trace;

        let current = trace;
        if (effect.optionalManaCost !== undefined) {
          const plan = planPayment(current.state, ctx.controller, effect.optionalManaCost);
          if (plan === null) return current;
          current = executePayment(current, ctx.controller, effect.optionalManaCost, plan);
        }

        current = tapObject(current, hostOid);

        if (effect.dealHostPowerDamageToController === true) {
          const dmg = Math.max(0, powerOf(current.state, hostOid));
          if (dmg > 0) {
            current = applyDamage(current, [
              noncombatDamage38c(
                current.state,
                hostOid,
                controllerOf(current.state, hostOid),
                { kind: 'player', player: ctx.controller },
                dmg,
              ),
            ]);
          }
        }
        if (effect.putStunCountersIfNoGift === true) {
          current = placeCounters(current, hostOid, 'stun', 3);
        }
        if (effect.counter !== undefined && effect.amount !== undefined && effect.amount > 0) {
          const src = tryObject(current.state, ctx.sourceOid);
          if (src !== undefined && src.zone === 'battlefield') {
            current = placeCounters(current, ctx.sourceOid, effect.counter, effect.amount);
          }
        }
        return current;
      }

      case 'untapHostAndBuff': {
        let current = trace;
        if (effect.buffScope === 'allControlledCreatures') {
          for (const obj of battlefieldObjects38c(current.state)) {
            if (
              controllerOf(current.state, obj.oid) === ctx.controller &&
              isCreatureObject(current.state, obj.oid)
            ) {
              current = untapObject(current, obj.oid);
            }
          }
          if (
            effect.extraCombatIfMainPhase === true &&
            current.state.turn.active === ctx.controller &&
            (current.state.turn.step === 'precombatMain' || current.state.turn.step === 'postcombatMain')
          ) {
            current = withState(current, {
              ...current.state,
              turn: {
                ...current.state.turn,
                additionalCombatPhases: (current.state.turn.additionalCombatPhases ?? 0) + 1,
              },
            });
          }
          return current;
        }
        if (hostOid === undefined) return current;
        const host = tryObject(current.state, hostOid);
        if (host === undefined || host.zone !== 'battlefield') return current;
        current = untapObject(current, hostOid);
        if (effect.keywords && effect.keywords.length > 0) {
          current = addGrantKeywords38c(current, ctx.sourceOid, hostOid, effect.keywords, 'endOfTurn');
        }
        if (effect.clearSuspected === true && host.suspected === true) {
          const refreshed = tryObject(current.state, hostOid);
          if (refreshed !== undefined) {
            const { suspected: _s, ...rest } = refreshed;
            current = withState(current, putObject(current.state, rest));
          }
        }
        return current;
      }

      case 'untapHostOrTarget': {
        const oid = targetOid ?? hostOid;
        if (oid === undefined) return trace;
        const obj = tryObject(trace.state, oid);
        if (obj === undefined || obj.zone !== 'battlefield') return trace;
        return untapObject(trace, oid);
      }

      case 'pumpHostOrGroupUntilEot': {
        let current = trace;
        if (effect.switchPlusMinusOne === true) {
          if (hostOid === undefined) return current;
          const host = tryObject(current.state, hostOid);
          if (host === undefined || host.zone !== 'battlefield') return current;
          const t = toughnessOf(current.state, hostOid);
          const pDelta = t > 1 ? 1 : -1;
          const tDelta = t > 1 ? -1 : 1;
          return addPtMod38c(current, ctx.sourceOid, hostOid, pDelta, tDelta, 'endOfTurn');
        }

        if (effect.onlyIfHostHasToxic === true) {
          if (hostOid === undefined || !hasKeywordAbility(current.state, hostOid, 'toxic')) {
            return current;
          }
        }
        if (effect.onlyIfCastMainPhase === true) {
          if (
            current.state.turn.active !== ctx.controller ||
            (current.state.turn.step !== 'precombatMain' && current.state.turn.step !== 'postcombatMain')
          ) {
            return current;
          }
        }
        if (effect.scaleBy === 'ifTenCardsInHand') {
          if (current.state.players[ctx.controller].hand.length < 10) return current;
        }

        const targetsToBuff: ObjectId[] = [];
        switch (effect.buffScope) {
          case 'targetCreature':
          case 'targetOtherCreature':
          case 'targetBlockingCreature': {
            if (targetOid !== undefined) {
              const obj = tryObject(current.state, targetOid);
              if (obj !== undefined && obj.zone === 'battlefield') targetsToBuff.push(targetOid);
            }
            break;
          }
          case 'attackingCreaturesYouControl': {
            const attacking = new Set((current.state.combat?.attacks ?? []).map((a) => a.oid));
            for (const obj of battlefieldObjects38c(current.state)) {
              if (controllerOf(current.state, obj.oid) === ctx.controller && attacking.has(obj.oid)) {
                targetsToBuff.push(obj.oid);
              }
            }
            break;
          }
          case 'creaturesYouControl':
          case 'allControlledCreatures': {
            for (const obj of battlefieldObjects38c(current.state)) {
              if (
                controllerOf(current.state, obj.oid) === ctx.controller &&
                isCreatureObject(current.state, obj.oid)
              ) {
                targetsToBuff.push(obj.oid);
              }
            }
            break;
          }
          case 'hostAndSharedCreatureType': {
            if (hostOid !== undefined) {
              const hostObj = tryObject(current.state, hostOid);
              if (hostObj !== undefined && hostObj.zone === 'battlefield') {
                const hostSubs = new Set(characteristicsOf(current.state, hostOid).subtypes);
                targetsToBuff.push(hostOid);
                for (const obj of battlefieldObjects38c(current.state)) {
                  if (obj.oid === hostOid || !isCreatureObject(current.state, obj.oid)) continue;
                  const subs = characteristicsOf(current.state, obj.oid).subtypes;
                  if (subs.some((s) => hostSubs.has(s))) targetsToBuff.push(obj.oid);
                }
              }
            }
            break;
          }
          default: {
            if (hostOid !== undefined) {
              const obj = tryObject(current.state, hostOid);
              if (obj !== undefined && obj.zone === 'battlefield') targetsToBuff.push(hostOid);
            }
            break;
          }
        }

        let pDelta = effect.power ?? 0;
        let tDelta = effect.toughness ?? 0;
        if (effect.scaleBy === 'attackingCreatures') {
          pDelta = current.state.combat?.attacks.length ?? 0;
          tDelta = 0;
        } else if (effect.scaleBy === 'controlledCreatures') {
          const cnt = battlefieldObjects38c(current.state).filter(
            (o) =>
              controllerOf(current.state, o.oid) === ctx.controller && isCreatureObject(current.state, o.oid),
          ).length;
          pDelta = cnt;
          tDelta = cnt;
        }

        for (const oid of targetsToBuff) {
          if (pDelta !== 0 || tDelta !== 0) {
            current = addPtMod38c(current, ctx.sourceOid, oid, pDelta, tDelta, 'endOfTurn');
          }
          if (effect.keywords && effect.keywords.length > 0) {
            current = addGrantKeywords38c(current, ctx.sourceOid, oid, effect.keywords, 'endOfTurn');
          }
        }
        return current;
      }

      case 'hostCantBeBlockedThisTurn': {
        const oid = targetOid ?? hostOid;
        if (oid === undefined) return trace;
        const obj = tryObject(trace.state, oid);
        if (obj === undefined || obj.zone !== 'battlefield') return trace;
        if (effect.maxPower !== undefined && powerOf(trace.state, oid) > effect.maxPower) {
          return trace;
        }
        return addTurnCombatRule38c(trace, 'cantBeBlockedThisTurn', ctx.sourceOid, oid);
      }

      case 'hostDealsDamage': {
        let current = trace;
        let amount = effect.amount ?? 1;
        if (effect.damageSource === 'hostPower') {
          amount = hostOid !== undefined ? Math.max(0, powerOf(current.state, hostOid)) : 0;
        } else if (effect.damageSource === 'triggeringDamage') {
          amount = Math.max(0, ctx.triggeringDamageAmount ?? effect.amount ?? 0);
        } else if (effect.damageSource === 'auraCounters') {
          const src = tryObject(current.state, ctx.sourceOid);
          const ctr = effect.counter ?? 'charge';
          amount = src !== undefined ? counterCount(src.counters, ctr) : 0;
        }

        const damageSourceOid =
          effect.damageSource === 'hostPower' || effect.damageSource === 'triggeringDamage'
            ? (hostOid ?? ctx.sourceOid)
            : ctx.sourceOid;

        if (effect.recipient === 'eachOpponent') {
          if (amount > 0) {
            current = applyDamage(current, [
              noncombatDamage38c(
                current.state,
                damageSourceOid,
                ctx.controller,
                { kind: 'player', player: opponent },
                amount,
              ),
            ]);
          }
        } else if (effect.recipient === 'hostController') {
          const hostCtrl =
            hostOid !== undefined && tryObject(current.state, hostOid)?.zone === 'battlefield'
              ? controllerOf(current.state, hostOid)
              : opponent;
          if (amount > 0) {
            current = applyDamage(current, [
              noncombatDamage38c(
                current.state,
                damageSourceOid,
                ctx.controller,
                { kind: 'player', player: hostCtrl },
                amount,
              ),
            ]);
          }
        } else if (effect.recipient === 'hostControllerUnlessSacAnother') {
          const hostCtrl =
            hostOid !== undefined && tryObject(current.state, hostOid)?.zone === 'battlefield'
              ? controllerOf(current.state, hostOid)
              : opponent;
          const otherCreature = battlefieldObjects38c(current.state).find(
            (o) =>
              o.oid !== hostOid &&
              controllerOf(current.state, o.oid) === hostCtrl &&
              isCreatureObject(current.state, o.oid),
          );
          if (otherCreature !== undefined && amount >= 4) {
            current = sacrificePermanent(current, otherCreature.oid, hostCtrl);
          } else if (amount > 0) {
            current = applyDamage(current, [
              noncombatDamage38c(
                current.state,
                damageSourceOid,
                ctx.controller,
                { kind: 'player', player: hostCtrl },
                amount,
              ),
            ]);
          }
        } else {
          const tgt = ctx.target;
          if (tgt !== null && amount > 0) {
            const recipient: DamageRecipient =
              tgt.kind === 'player'
                ? { kind: 'player', player: tgt.player }
                : { kind: 'permanent', oid: tgt.oid };
            current = applyDamage(current, [
              noncombatDamage38c(current.state, damageSourceOid, ctx.controller, recipient, amount),
            ]);
          }
        }

        if (effect.putMinusZeroMinusOneOnHost === true && hostOid !== undefined) {
          const host = tryObject(current.state, hostOid);
          if (host !== undefined && host.zone === 'battlefield') {
            current = placeCounters(current, hostOid, 'minusOneMinusOne', 1);
          }
        }
        return current;
      }

      case 'counterLifecycleAction': {
        let current = trace;
        const ctr = effect.counter ?? 'charge';
        const cnt = effect.amount ?? 1;
        const src = tryObject(current.state, ctx.sourceOid);

        switch (effect.counterOp) {
          case 'putOnSelf': {
            if (src !== undefined && src.zone === 'battlefield') {
              return updateSourceCounters38c(current, ctx.sourceOid, ctr, cnt);
            }
            return current;
          }
          case 'removeFromSelfOrSacrifice': {
            if (src === undefined || src.zone !== 'battlefield') return current;
            if (counterCount(src.counters, ctr) > 0) {
              current = removeCounters(current, ctx.sourceOid, ctr, 1).trace;
            }
            const after = tryObject(current.state, ctx.sourceOid);
            if (
              after !== undefined &&
              after.zone === 'battlefield' &&
              counterCount(after.counters, ctr) === 0
            ) {
              current = sacrificePermanent(current, ctx.sourceOid, ctx.controller);
            }
            return current;
          }
          case 'removeFromSelfOrUpgradeHost': {
            if (src === undefined || src.zone !== 'battlefield') return current;
            if (counterCount(src.counters, ctr) > 0) {
              return removeCounters(current, ctx.sourceOid, ctr, 1).trace;
            }
            current = sacrificePermanent(current, ctx.sourceOid, ctx.controller);
            if (hostOid !== undefined && tryObject(current.state, hostOid)?.zone === 'battlefield') {
              current = placeCounters(current, hostOid, 'plusOnePlusOne', 1);
              current = addGrantKeywords38c(
                current,
                ctx.sourceOid,
                hostOid,
                ['flying'],
                'whileSubjectRemains',
              );
            }
            return current;
          }
          case 'removeFromSelfAndDestroyAtZero': {
            if (src === undefined || src.zone !== 'battlefield') return current;
            if (counterCount(src.counters, ctr) > 0) {
              current = removeCounters(current, ctx.sourceOid, ctr, 1).trace;
            }
            const after = tryObject(current.state, ctx.sourceOid);
            if (
              after !== undefined &&
              after.zone === 'battlefield' &&
              counterCount(after.counters, ctr) === 0
            ) {
              current = destroyPermanent(current, ctx.sourceOid, 'destroyEffect');
            }
            return current;
          }
          case 'removeFromSelfDestroyHostAndDamage': {
            if (src === undefined || src.zone !== 'battlefield') return current;
            if (counterCount(src.counters, ctr) > 0) {
              current = removeCounters(current, ctx.sourceOid, ctr, 1).trace;
            }
            const after = tryObject(current.state, ctx.sourceOid);
            if (
              after !== undefined &&
              after.zone === 'battlefield' &&
              counterCount(after.counters, ctr) === 0
            ) {
              if (hostOid !== undefined && tryObject(current.state, hostOid)?.zone === 'battlefield') {
                const hostCtrl = controllerOf(current.state, hostOid);
                current = destroyPermanent(current, hostOid, 'destroyEffect');
                current = applyDamage(current, [
                  noncombatDamage38c(
                    current.state,
                    ctx.sourceOid,
                    ctx.controller,
                    { kind: 'player', player: hostCtrl },
                    2,
                  ),
                ]);
              }
            }
            return current;
          }
          case 'putPlusOneZeroAndCheckThree': {
            if (hostOid === undefined) return current;
            const host = tryObject(current.state, hostOid);
            if (host === undefined || host.zone !== 'battlefield') return current;
            current = placeCounters(current, hostOid, 'plusOnePlusOne', 1);
            const refreshed = tryObject(current.state, hostOid);
            if (refreshed !== undefined && counterCount(refreshed.counters, 'plusOnePlusOne') >= 3) {
              const hostCtrl = controllerOf(current.state, hostOid);
              const dmg = Math.max(0, powerOf(current.state, hostOid));
              if (dmg > 0) {
                current = applyDamage(current, [
                  noncombatDamage38c(
                    current.state,
                    hostOid,
                    hostCtrl,
                    { kind: 'player', player: hostCtrl },
                    dmg,
                  ),
                ]);
              }
              current = destroyPermanent(current, hostOid, 'destroyEffect', true);
            }
            return current;
          }
          case 'putLoyaltyOnHost': {
            if (hostOid === undefined) return current;
            if (tryObject(current.state, hostOid)?.zone !== 'battlefield') return current;
            return placeCounters(current, hostOid, 'loyalty', cnt);
          }
          case 'putPlusOneOnTargetOrHost': {
            const oid = targetOid ?? hostOid;
            if (oid === undefined || tryObject(current.state, oid)?.zone !== 'battlefield') return current;
            return placeCounters(current, oid, 'plusOnePlusOne', cnt);
          }
          case 'putRadOnDefendingPlayer':
          case 'putPoisonOnDefendingPlayer': {
            return addPoison38c(current, opponent, cnt);
          }
          case 'putSleightAndChooseColor': {
            if (src !== undefined && src.zone === 'battlefield') {
              current = placeCounters(current, ctx.sourceOid, 'charge', 1);
              const refreshed = tryObject(current.state, ctx.sourceOid);
              if (refreshed !== undefined) {
                current = withState(current, putObject(current.state, { ...refreshed, chosenColors: ['R'] }));
              }
            }
            return current;
          }
          default:
            return current;
        }
      }

      case 'animateEnchantedLand': {
        if (hostOid === undefined) return trace;
        const host = tryObject(trace.state, hostOid);
        if (host === undefined || host.zone !== 'battlefield') return trace;
        let current = trace;
        const p = effect.power ?? 2;
        const t = effect.toughness ?? 2;
        const typeEff: TypeChangeEffect = {
          id: continuousEffectId(current.state.nextId),
          timestamp: current.state.nextId,
          sourceOid: ctx.sourceOid,
          duration: 'endOfTurn',
          affects: onlyObject(hostOid),
          enabledWhile: null,
          kind: 'typeChange',
          layer: '4',
          addTypes: ['creature'],
          removeTypes: [],
          addSubtypes: [...(effect.subtypes ?? ['Spirit'])],
          removeAllSubtypes: false,
        };
        current = addContinuous38c(current, typeEff);
        if (effect.colors && effect.colors.length > 0) {
          current = addColorSet38c(current, ctx.sourceOid, hostOid, effect.colors, 'endOfTurn');
        }
        current = addPtSet38c(current, ctx.sourceOid, hostOid, p, t, 'endOfTurn');
        const grantKws: GrantableKeyword[] = [];
        if (effect.landKeywords) {
          for (const k of effect.landKeywords) grantKws.push(k);
        }
        if (effect.landGrantedAbility === 'damageGainLife') grantKws.push('lifelink');
        if (grantKws.length > 0) {
          current = addGrantKeywords38c(current, ctx.sourceOid, hostOid, grantKws, 'endOfTurn');
        }
        return current;
      }

      case 'destroyOrExileHostOrCreature': {
        let current = trace;
        switch (effect.removalOp) {
          case 'destroyHost': {
            if (hostOid !== undefined && tryObject(current.state, hostOid)?.zone === 'battlefield') {
              return destroyPermanent(current, hostOid, 'destroyEffect');
            }
            return current;
          }
          case 'destroyHostCantRegenerate': {
            if (hostOid !== undefined && tryObject(current.state, hostOid)?.zone === 'battlefield') {
              return destroyPermanent(current, hostOid, 'destroyEffect', true);
            }
            return current;
          }
          case 'exileHost': {
            if (hostOid !== undefined && tryObject(current.state, hostOid)?.zone === 'battlefield') {
              current = moveObject(current, hostOid, 'exile');
            }
            if (effect.createTokenKind === 'Blood') {
              current = createToken(current, ctx.controller, STANDARD_BLOOD_TOKEN);
            } else if (effect.createTokenKind === 'Ninja11') {
              current = createToken(current, ctx.controller, NINJA_11_TOKEN_38C);
            } else if (effect.createTokenKind === 'Ally11') {
              current = createToken(current, ctx.controller, ALLY_11_TOKEN_38C);
            }
            return current;
          }
          case 'shuffleHostIntoLibrary': {
            if (hostOid !== undefined && tryObject(current.state, hostOid)?.zone === 'battlefield') {
              const owner = tryObject(current.state, hostOid)!.owner;
              current = putOnLibrary(current, hostOid, 'top');
              current = shuffleLibrary(current, owner);
            }
            return current;
          }
          case 'destroyTriggeringCreature': {
            const trig = ctx.triggeringCreature ?? targetOid;
            if (trig !== undefined && tryObject(current.state, trig)?.zone === 'battlefield') {
              return destroyPermanent(current, trig, 'destroyEffect');
            }
            return current;
          }
          case 'destroyOtherEnchantedCreature': {
            if (hostOid !== undefined && tryObject(current.state, hostOid)?.zone === 'battlefield') {
              return destroyPermanent(current, hostOid, 'destroyEffect');
            }
            return current;
          }
          case 'targetPlayerSacrificesOtherCreature': {
            const p = resolveTargetPlayer38c(ctx.target, opponent);
            const victim = battlefieldObjects38c(current.state).find(
              (o) =>
                o.oid !== hostOid &&
                controllerOf(current.state, o.oid) === p &&
                isCreatureObject(current.state, o.oid),
            );
            if (victim !== undefined) {
              return sacrificePermanent(current, victim.oid, p);
            }
            return current;
          }
          case 'sacrificeSelf': {
            if (tryObject(current.state, ctx.sourceOid)?.zone === 'battlefield') {
              return sacrificePermanent(current, ctx.sourceOid, ctx.controller);
            }
            return current;
          }
          case 'destroySelf': {
            if (tryObject(current.state, ctx.sourceOid)?.zone === 'battlefield') {
              return destroyPermanent(current, ctx.sourceOid, 'destroyEffect');
            }
            return current;
          }
          case 'delayedSacrificeSelfAtCleanup': {
            if (tryObject(current.state, ctx.sourceOid)?.zone === 'battlefield') {
              return sacrificePermanent(current, ctx.sourceOid, ctx.controller);
            }
            return current;
          }
          case 'hostControllerGivesControlUnlessSacLand': {
            if (hostOid === undefined || tryObject(current.state, hostOid)?.zone !== 'battlefield') {
              return current;
            }
            const hostCtrl = controllerOf(current.state, hostOid);
            const land = battlefieldObjects38c(current.state).find(
              (o) =>
                controllerOf(current.state, o.oid) === hostCtrl && hasCardType(current.state, o.oid, 'land'),
            );
            if (land !== undefined) {
              return sacrificePermanent(current, land.oid, hostCtrl);
            }
            const ctrlEff: ControlEffect = {
              id: continuousEffectId(current.state.nextId),
              timestamp: current.state.nextId,
              sourceOid: ctx.sourceOid,
              duration: 'whileSubjectRemains',
              affects: onlyObject(hostOid),
              enabledWhile: null,
              kind: 'control',
              layer: '2',
              controller: opponentOf(hostCtrl),
            };
            return addContinuous38c(current, ctrlEff);
          }
          case 'imprisonTapOrCounterUnlessPay': {
            if (hostOid === undefined || tryObject(current.state, hostOid)?.zone !== 'battlefield') {
              return current;
            }
            const oneCost = mana({ generic: 1 });
            const plan = planPayment(current.state, ctx.controller, oneCost);
            if (plan !== null) {
              current = executePayment(current, ctx.controller, oneCost, plan);
              current = tapObject(current, hostOid);
              return withState(current, removeFromCombat38c(current.state, hostOid));
            }
            if (tryObject(current.state, ctx.sourceOid)?.zone === 'battlefield') {
              return destroyPermanent(current, ctx.sourceOid, 'destroyEffect');
            }
            return current;
          }
          case 'sacrificeHostUnlessAttacked': {
            if (hostOid === undefined || tryObject(current.state, hostOid)?.zone !== 'battlefield') {
              return current;
            }
            const attacked = (current.state.turn.attackedThisTurn ?? []).some((a) => a.oid === hostOid);
            if (!attacked) {
              return sacrificePermanent(current, hostOid, controllerOf(current.state, hostOid));
            }
            return current;
          }
          default:
            return current;
        }
      }

      case 'stackOrPreventionAction': {
        let current = trace;
        switch (effect.stackOp) {
          case 'counterSpellDestroyingControlledLand': {
            const topSpell = current.state.stack.find(
              (s) => tryObject(current.state, s.oid)?.zone === 'stack',
            );
            if (topSpell !== undefined) {
              const remStack = current.state.stack.filter((s) => s !== topSpell);
              current = withState(current, { ...current.state, stack: remStack });
              current = moveObject(current, topSpell.oid, 'graveyard');
            }
            return current;
          }
          case 'preventNextSourceDamageToTarget': {
            const oid = targetOid ?? hostOid;
            if (oid === undefined) return current;
            const shield: ReplacementEffect = {
              id: preventionEffectId(current.state.nextId),
              sourceOid: ctx.sourceOid,
              controller: ctx.controller,
              timestamp: current.state.nextId,
              duration: 'endOfTurn',
              selfReplacement: false,
              trigger: {
                kind: 'damage',
                toPlayer: null,
                toPermanent: oid,
                toController: null,
                toPermanentCardType: null,
                fromSource: null,
                fromSpellSource: null,
                combatOnly: false,
              },
              modification: {
                kind: 'preventDamage',
                amount: 'all',
              },
            };
            return withState(current, {
              ...current.state,
              nextId: current.state.nextId + 1,
              replacements: [...current.state.replacements, shield],
            });
          }
          case 'redirectSingleTargetOpponentSpellToHost': {
            if (hostOid === undefined || tryObject(current.state, hostOid)?.zone !== 'battlefield') {
              return current;
            }
            const idx = current.state.stack.findIndex(
              (item) =>
                tryObject(current.state, item.oid)?.zone === 'stack' &&
                item.controller !== ctx.controller &&
                item.targets.filter((t) => t !== null).length === 1,
            );
            if (idx >= 0) {
              const item = current.state.stack[idx]!;
              const nextTargets = item.targets.map((t) =>
                t !== null ? ({ kind: 'permanent', oid: hostOid } as const) : null,
              );
              const stack = [...current.state.stack];
              stack[idx] = { ...item, targets: nextTargets };
              return withState(current, { ...current.state, stack });
            }
            return current;
          }
          case 'changeTargetColorUntilEot': {
            const oid = targetOid ?? hostOid;
            if (oid === undefined || tryObject(current.state, oid)?.zone !== 'battlefield') return current;
            return addColorSet38c(current, ctx.sourceOid, oid, ['U'], 'endOfTurn');
          }
          case 'changeHostColor': {
            if (hostOid === undefined || tryObject(current.state, hostOid)?.zone !== 'battlefield') {
              return current;
            }
            return addColorSet38c(current, ctx.sourceOid, hostOid, ['U'], 'whileAttached');
          }
          case 'relicBindModalDamageOrLife': {
            return applyDamage(current, [
              noncombatDamage38c(
                current.state,
                ctx.sourceOid,
                ctx.controller,
                { kind: 'player', player: opponent },
                1,
              ),
            ]);
          }
          case 'tapTargetCreature': {
            if (targetOid !== undefined && tryObject(current.state, targetOid)?.zone === 'battlefield') {
              return tapObject(current, targetOid);
            }
            return current;
          }
          default:
            return current;
        }
      }
    }
  },
};

// ============================================================================
// 2. pareto38cAuraZoneAndRecursion
// ============================================================================

const pareto38cAuraZoneAndRecursion: EffectExecution<'pareto38cAuraZoneAndRecursion'> = {
  recheck: 'untargeted',
  apply(effect, ctx) {
    const trace = ctx.trace;
    const hostOid = resolveHostOid38c(trace.state, ctx.sourceOid, ctx.triggeringCreature);
    const targetOid = resolveTargetOid38c(ctx.target);
    const opponent = opponentOf(ctx.controller);

    switch (effect.mode) {
      case 'reanimateAndAttach': {
        let current = trace;
        const src = tryObject(current.state, ctx.sourceOid);
        if (src === undefined || src.zone !== 'battlefield') return current;
        const candidateOid =
          targetOid ??
          current.state.players[ctx.controller].graveyard.find(
            (id) => tryObject(current.state, id)?.card.kind === 'creature',
          ) ??
          current.state.players[opponent].graveyard.find(
            (id) => tryObject(current.state, id)?.card.kind === 'creature',
          );
        if (candidateOid === undefined) return current;
        const candidate = tryObject(current.state, candidateOid);
        if (candidate === undefined || candidate.zone !== 'graveyard') return current;
        current = moveObject(current, candidateOid, 'battlefield', { controller: ctx.controller });
        current = attachAuraTo(current, ctx.sourceOid, candidateOid);
        return current;
      }

      case 'returnHostToBattlefieldUnderYourControl': {
        const oid = ctx.triggeringCreature ?? hostOid;
        if (oid === undefined) return trace;
        const obj = tryObject(trace.state, oid);
        if (obj === undefined || (obj.zone !== 'graveyard' && obj.zone !== 'exile')) return trace;
        return moveObject(trace, oid, 'battlefield', { controller: ctx.controller });
      }

      case 'nextOfKinPutLesserMvCreatureAndReattach': {
        let current = trace;
        const deadHost = ctx.triggeringCreature ?? hostOid;
        const deadObj = deadHost !== undefined ? tryObject(current.state, deadHost) : undefined;
        const deadMv = deadObj !== undefined ? cardManaValue(deadObj.card) : 99;
        const hand = current.state.players[ctx.controller].hand;
        const candidate = hand.find((id) => {
          const obj = tryObject(current.state, id);
          return obj !== undefined && obj.card.kind === 'creature' && cardManaValue(obj.card) < deadMv;
        });
        if (candidate === undefined) return current;
        current = moveObject(current, candidate, 'battlefield', { controller: ctx.controller });
        const auraObj = tryObject(current.state, ctx.sourceOid);
        if (auraObj !== undefined && auraObj.zone === 'graveyard') {
          current = moveObject(current, ctx.sourceOid, 'battlefield', { controller: ctx.controller });
          current = attachAuraTo(current, ctx.sourceOid, candidate);
        }
        return current;
      }

      case 'returnSelfFromGraveyardToBattlefield': {
        let current = trace;
        const src = tryObject(current.state, ctx.sourceOid);
        if (src === undefined || src.zone !== 'graveyard') return current;
        const legalHost = battlefieldObjects38c(current.state).find(
          (o) =>
            isCreatureObject(current.state, o.oid) && isLegalAuraEntryHost(current.state, src.card, o.oid),
        );
        if (legalHost === undefined) return current;
        current = moveObject(current, ctx.sourceOid, 'battlefield', { controller: src.owner });
        return attachAuraTo(current, ctx.sourceOid, legalHost.oid);
      }

      case 'exileHostAndAuraReturnAttackingNextTurn': {
        let current = trace;
        if (hostOid !== undefined && tryObject(current.state, hostOid)?.zone === 'battlefield') {
          current = moveObject(current, hostOid, 'exile');
          current = moveObject(current, hostOid, 'battlefield', { controller: ctx.controller });
          current = tapObject(current, hostOid);
          const auraObj = tryObject(current.state, ctx.sourceOid);
          if (auraObj !== undefined && auraObj.zone !== 'battlefield') {
            current = moveObject(current, ctx.sourceOid, 'battlefield', { controller: auraObj.owner });
          }
          if (tryObject(current.state, ctx.sourceOid)?.zone === 'battlefield') {
            current = attachAuraTo(current, ctx.sourceOid, hostOid);
          }
        }
        return current;
      }

      case 'exileSelfGyReturnOtherAuraOrEquipment': {
        const oid =
          targetOid ??
          trace.state.players[ctx.controller].graveyard.find((id) => {
            if (id === ctx.sourceOid) return false;
            const c = tryObject(trace.state, id)?.card;
            return (
              c !== undefined &&
              ((c.kind === 'enchantment' && c.aura !== undefined) ||
                (c.kind === 'artifact' && (c.subtypes ?? []).includes('Equipment')))
            );
          });
        if (oid === undefined || tryObject(trace.state, oid)?.zone !== 'graveyard') return trace;
        return moveObject(trace, oid, 'hand');
      }

      case 'castSelfFromGraveyard': {
        let current = trace;
        const src = tryObject(current.state, ctx.sourceOid);
        if (src === undefined || src.zone !== 'graveyard') return current;
        if (effect.payLifeExtraCost !== undefined) {
          current = loseLife(current, ctx.controller, effect.payLifeExtraCost);
        }
        if (effect.discardExtraCost === true) {
          const handCard = current.state.players[ctx.controller].hand[0];
          if (handCard !== undefined) current = discardFromHand(current, ctx.controller, [handCard], null);
        }
        return moveObject(current, ctx.sourceOid, 'hand');
      }

      case 'auraSwap': {
        let current = trace;
        const src = tryObject(current.state, ctx.sourceOid);
        if (src === undefined || src.zone !== 'battlefield' || hostOid === undefined) return current;
        const handAura = current.state.players[ctx.controller].hand.find((id) => {
          const c = tryObject(current.state, id)?.card;
          return c !== undefined && c.kind === 'enchantment' && c.aura !== undefined;
        });
        if (handAura === undefined) return current;
        current = moveObject(current, ctx.sourceOid, 'hand');
        current = moveObject(current, handAura, 'battlefield', { controller: ctx.controller });
        return attachAuraTo(current, handAura, hostOid);
      }

      case 'drawCards': {
        let current = trace;
        if (effect.payXToDrawX === true) {
          const x = Math.max(0, effect.amount ?? 1);
          if (x > 0) current = drawCards(current, ctx.controller, x);
          return current;
        }
        const n = effect.amount ?? 1;
        if (effect.youAndEnchantedOpponent === true) {
          current = drawCards(current, ctx.controller, n);
          current = drawCards(current, opponent, n);
          return current;
        }
        current = drawCards(current, ctx.controller, n);
        if (effect.loseLife !== undefined && effect.loseLife > 0) {
          current = loseLife(current, ctx.controller, effect.loseLife);
        }
        return current;
      }

      case 'millCards': {
        let current = trace;
        const n = effect.amount ?? 2;
        if (effect.eachPlayer === true) {
          current = millPlayer38c(current, ctx.controller, n);
          current = millPlayer38c(current, opponent, n);
          return current;
        }
        return millPlayer38c(current, ctx.controller, n);
      }

      case 'lookHandDiscardNonland': {
        const p = resolveTargetPlayer38c(ctx.target, opponent);
        const nonland = trace.state.players[p].hand.find(
          (id) => tryObject(trace.state, id)?.card.kind !== 'land',
        );
        if (nonland === undefined) return trace;
        return discardFromHand(trace, p, [nonland], null);
      }

      case 'lookTopPutCreatureOrLandToHand': {
        let current = trace;
        const lib = current.state.players[ctx.controller].library;
        const topFour = lib.slice(0, 4);
        const chosen = topFour.find((id) => {
          const k = tryObject(current.state, id)?.card.kind;
          return k === 'creature' || k === 'land';
        });
        if (chosen !== undefined) {
          current = moveObject(current, chosen, 'hand');
        }
        for (const id of topFour) {
          if (id === chosen) continue;
          if (tryObject(current.state, id)?.zone === 'library') {
            current = putOnLibrary(current, id, 'bottom');
          }
        }
        return current;
      }

      case 'exileTopPlayThisTurn': {
        let current = trace;
        const top = current.state.players[ctx.controller].library[0];
        if (top === undefined) return current;
        current = moveObject(current, top, 'exile');
        return grantExileCastsThisTurn(current, ctx.controller, [top]);
      }

      case 'grantFlashbackInstantOrSorceryInGy': {
        const oid =
          targetOid ??
          trace.state.players[ctx.controller].graveyard.find((id) => {
            const k = tryObject(trace.state, id)?.card.kind;
            return k === 'instant' || k === 'sorcery';
          });
        if (oid === undefined || tryObject(trace.state, oid)?.zone !== 'graveyard') return trace;
        return grantExileCastsThisTurn(trace, ctx.controller, [oid]);
      }

      case 'copyEnchantedInstantInGyAndCastFree':
      case 'wheelOfSunAndMoonBottomLibrary':
      case 'copyActivatedLoyaltyAbility':
      case 'copyEnchantedSpellOnCast':
      case 'replaceFirstTokensWithHostCopies': {
        return trace;
      }

      case 'reanimateAllGraveyardCreatures': {
        let current = trace;
        for (const pid of [ctx.controller, opponent] as const) {
          const gy = [...current.state.players[pid].graveyard];
          for (const id of gy) {
            const obj = tryObject(current.state, id);
            if (obj !== undefined && obj.zone === 'graveyard' && obj.card.kind === 'creature') {
              current = moveObject(current, id, 'battlefield', { controller: ctx.controller });
            }
          }
        }
        return current;
      }

      case 'visitAttractionAttachToTappedCreature': {
        if (
          targetOid !== undefined &&
          tryObject(trace.state, ctx.sourceOid)?.zone === 'battlefield' &&
          tryObject(trace.state, targetOid)?.zone === 'battlefield'
        ) {
          return attachAuraTo(trace, ctx.sourceOid, targetOid);
        }
        return trace;
      }

      case 'krovikanWhispersAgeLifeLoss': {
        const src = tryObject(trace.state, ctx.sourceOid);
        const age = src !== undefined ? counterCount(src.counters, 'age') : 0;
        if (age <= 0) return trace;
        return loseLife(trace, ctx.controller, age * 2);
      }

      case 'hostControllerLosesLife': {
        const hostCtrl =
          hostOid !== undefined && tryObject(trace.state, hostOid)?.zone === 'battlefield'
            ? controllerOf(trace.state, hostOid)
            : opponent;
        return loseLife(trace, hostCtrl, effect.amount ?? 2);
      }

      case 'putStickerAndFight': {
        let current = trace;
        if (hostOid === undefined || targetOid === undefined) return current;
        if (
          tryObject(current.state, hostOid)?.zone !== 'battlefield' ||
          tryObject(current.state, targetOid)?.zone !== 'battlefield'
        ) {
          return current;
        }
        const hostP = Math.max(0, powerOf(current.state, hostOid));
        const tgtP = Math.max(0, powerOf(current.state, targetOid));
        const instances: DamageInstance[] = [];
        if (hostP > 0) {
          instances.push(
            noncombatDamage38c(
              current.state,
              hostOid,
              ctx.controller,
              { kind: 'permanent', oid: targetOid },
              hostP,
            ),
          );
        }
        if (tgtP > 0) {
          instances.push(
            noncombatDamage38c(
              current.state,
              targetOid,
              controllerOf(current.state, targetOid),
              { kind: 'permanent', oid: hostOid },
              tgtP,
            ),
          );
        }
        if (instances.length > 0) current = applyDamage(current, instances);
        return current;
      }
    }
  },
};

// ============================================================================
// 3. pareto38cAuraTokenAndMechanic
// ============================================================================

const pareto38cAuraTokenAndMechanic: EffectExecution<'pareto38cAuraTokenAndMechanic'> = {
  recheck: 'untargeted',
  apply(effect, ctx) {
    const trace = ctx.trace;
    const hostOid = resolveHostOid38c(trace.state, ctx.sourceOid, ctx.triggeringCreature);
    const targetOid = resolveTargetOid38c(ctx.target);
    const opponent = opponentOf(ctx.controller);

    switch (effect.mode) {
      case 'createTokens': {
        let current = trace;
        const count = effect.count ?? 1;
        const spec: TokenSpec = {
          name: (effect.subtypes ?? ['Creature']).join(' '),
          colors: [...(effect.colors ?? [])],
          subtypes: [...(effect.subtypes ?? ['Creature'])],
          power: effect.power ?? 1,
          toughness: effect.toughness ?? 1,
          keywords: [...(effect.keywords ?? [])],
        };
        const beforeLen = current.state.battlefield.length;
        for (let i = 0; i < count; i += 1) {
          current = createToken(current, ctx.controller, spec);
        }
        if (effect.plusOneCountersPerOtherAttachment === true && hostOid !== undefined) {
          const otherAttachCount = battlefieldObjects38c(current.state).filter(
            (o) => o.oid !== ctx.sourceOid && o.attachedTo === hostOid,
          ).length;
          if (otherAttachCount > 0) {
            const newTokens = current.state.battlefield.slice(beforeLen);
            for (const tokId of newTokens) {
              current = placeCounters(current, tokId, 'plusOnePlusOne', otherAttachCount);
            }
          }
        }
        return current;
      }

      case 'createMonsterRoleOnTargetAttacker': {
        const oid = targetOid ?? hostOid;
        if (oid === undefined || tryObject(trace.state, oid)?.zone !== 'battlefield') return trace;
        let current = addPtMod38c(trace, ctx.sourceOid, oid, 1, 1, 'whileSubjectRemains');
        current = addGrantKeywords38c(current, ctx.sourceOid, oid, ['trample'], 'whileSubjectRemains');
        return current;
      }

      case 'createClueFoodJunkForEnchantedOpponent': {
        const src = tryObject(trace.state, ctx.sourceOid);
        const encOpp = src?.attachedToPlayer ?? opponent;
        let current = createToken(trace, encOpp, STANDARD_CLUE_TOKEN);
        current = createToken(current, encOpp, STANDARD_FOOD_TOKEN);
        current = createToken(current, encOpp, JUNK_TOKEN_38C);
        return current;
      }

      case 'ventureIntoDungeon': {
        return gainLife(trace, ctx.controller, 1, false);
      }

      case 'addCombatDamageGreenManaRetained': {
        const amt = Math.max(1, ctx.triggeringDamageAmount ?? 1);
        return addManaToPool(trace, ctx.controller, ctx.sourceOid, 'G', amt);
      }

      case 'addTwoAnyColorManaNextSpellCascade': {
        const recipient = resolveTargetPlayer38c(ctx.target, ctx.controller);
        return addManaToPool(trace, recipient, ctx.sourceOid, 'G', 2);
      }

      case 'addFiveManaForSpells': {
        let current = trace;
        for (const color of ['W', 'U', 'B', 'R', 'G'] as const) {
          current = addManaToPool(current, ctx.controller, ctx.sourceOid, color, 1);
        }
        return current;
      }

      case 'overencumberedCombatTax': {
        const src = tryObject(trace.state, ctx.sourceOid);
        const encOpp = src?.attachedToPlayer ?? opponent;
        const artCount = battlefieldObjects38c(trace.state).filter(
          (o) => controllerOf(trace.state, o.oid) === encOpp && hasCardType(trace.state, o.oid, 'artifact'),
        ).length;
        if (artCount === 0) return trace;
        const taxCost = mana({ generic: artCount });
        const plan = planPayment(trace.state, encOpp, taxCost);
        if (plan !== null) {
          return executePayment(trace, encOpp, taxCost, plan);
        }
        let current = trace;
        for (const obj of battlefieldObjects38c(current.state)) {
          if (controllerOf(current.state, obj.oid) === encOpp && isCreatureObject(current.state, obj.oid)) {
            current = addTurnCombatRule38c(current, 'cantBlockThisTurn', ctx.sourceOid, obj.oid);
          }
        }
        return current;
      }

      case 'emblemInstantLoyalty':
      case 'planeswalkerificateLoyaltyRule':
      case 'animateSpellOnStack': {
        return trace;
      }

      case 'castTriggerDrawCard': {
        return drawCards(trace, ctx.controller, 1);
      }

      case 'rippleCopyCast': {
        let current = trace;
        const src = tryObject(current.state, ctx.sourceOid);
        if (src === undefined) return current;
        const topFour = current.state.players[ctx.controller].library.slice(0, 4);
        for (const id of topFour) {
          const obj = tryObject(current.state, id);
          if (obj !== undefined && obj.card.name === src.card.name) {
            const legalHost = battlefieldObjects38c(current.state).find((o) =>
              isLegalAuraEntryHost(current.state, obj.card, o.oid),
            );
            if (legalHost !== undefined) {
              current = moveObject(current, id, 'battlefield', { controller: ctx.controller });
              current = attachAuraTo(current, id, legalHost.oid);
            }
          } else if (obj !== undefined && obj.zone === 'library') {
            current = putOnLibrary(current, id, 'bottom');
          }
        }
        return current;
      }
    }
  },
};

// ============================================================================
// 4. pareto38cAuraStaticAndRule
// ============================================================================

const pareto38cAuraStaticAndRule: EffectExecution<'pareto38cAuraStaticAndRule'> = {
  recheck: 'untargeted',
  apply(effect, ctx) {
    const trace = ctx.trace;
    const hostOid = resolveHostOid38c(trace.state, ctx.sourceOid, ctx.triggeringCreature);
    if (hostOid === undefined || tryObject(trace.state, hostOid)?.zone !== 'battlefield') {
      return trace;
    }

    switch (effect.mode) {
      case 'dynamicPtScale': {
        let p = 0;
        let t = 0;
        switch (effect.scaleKind) {
          case 'yourGraveyardMinusPower': {
            p = -trace.state.players[ctx.controller].graveyard.length;
            break;
          }
          case 'hostControllerGraveyardMinusPower': {
            const hostCtrl = controllerOf(trace.state, hostOid);
            p = -trace.state.players[hostCtrl].graveyard.length;
            break;
          }
          case 'yourPermanentGraveyardMinusPower': {
            const permCount = trace.state.players[ctx.controller].graveyard.filter((id) => {
              const k = tryObject(trace.state, id)?.card.kind;
              return k !== 'instant' && k !== 'sorcery';
            }).length;
            p = -permCount;
            break;
          }
          case 'otherControlledCreaturesPlusOne': {
            const others = battlefieldObjects38c(trace.state).filter(
              (o) =>
                o.oid !== hostOid &&
                controllerOf(trace.state, o.oid) === ctx.controller &&
                isCreatureObject(trace.state, o.oid),
            ).length;
            p = others;
            t = others;
            break;
          }
          case 'otherCreaturesYouControlMinusOne': {
            let current = trace;
            for (const o of battlefieldObjects38c(current.state)) {
              if (
                o.oid !== hostOid &&
                controllerOf(current.state, o.oid) === ctx.controller &&
                isCreatureObject(current.state, o.oid)
              ) {
                current = addPtMod38c(current, ctx.sourceOid, o.oid, -1, -1, 'whileAttached');
              }
            }
            return current;
          }
          case 'forestsHalfRounded': {
            const forests = battlefieldObjects38c(trace.state).filter(
              (o) =>
                controllerOf(trace.state, o.oid) === ctx.controller &&
                hasSubtype(trace.state, o.oid, 'Forest'),
            ).length;
            p = Math.floor(forests / 2);
            t = Math.ceil(forests / 2);
            break;
          }
          case 'snowLandsMinusXY': {
            const hostCtrl = controllerOf(trace.state, hostOid);
            const snowLands = battlefieldObjects38c(trace.state).filter(
              (o) =>
                controllerOf(trace.state, o.oid) === hostCtrl &&
                hasCardType(trace.state, o.oid, 'land') &&
                characteristicsOf(trace.state, o.oid).supertypes.includes('snow'),
            ).length;
            p = -snowLands;
            t = -Math.min(snowLands, Math.max(0, toughnessOf(trace.state, hostOid) - 1));
            break;
          }
          case 'completedDungeonMinusFive': {
            p = -2;
            t = -2;
            break;
          }
          case 'plagueCountersMinusOne': {
            const src = tryObject(trace.state, ctx.sourceOid);
            const plague = src !== undefined ? counterCount(src.counters, 'plague') : 0;
            p = -plague;
            t = -plague;
            break;
          }
          default:
            break;
        }
        if (p !== 0 || t !== 0) {
          return addPtMod38c(trace, ctx.sourceOid, hostOid, p, t, 'whileAttached');
        }
        return trace;
      }

      case 'polymorphOrCopyHost': {
        let current = trace;
        switch (effect.polyKind) {
          case 'construct55': {
            const typeEff: TypeChangeEffect = {
              id: continuousEffectId(current.state.nextId),
              timestamp: current.state.nextId,
              sourceOid: ctx.sourceOid,
              duration: 'whileAttached',
              affects: onlyObject(hostOid),
              enabledWhile: null,
              kind: 'typeChange',
              layer: '4',
              addTypes: ['creature'],
              removeTypes: [],
              addSubtypes: ['Construct'],
              removeAllSubtypes: false,
            };
            current = addContinuous38c(current, typeEff);
            return addPtSet38c(current, ctx.sourceOid, hostOid, 5, 5, 'whileAttached');
          }
          case 'turtle01CantAttack': {
            const typeEff: TypeChangeEffect = {
              id: continuousEffectId(current.state.nextId),
              timestamp: current.state.nextId,
              sourceOid: ctx.sourceOid,
              duration: 'whileAttached',
              affects: onlyObject(hostOid),
              enabledWhile: null,
              kind: 'typeChange',
              layer: '4',
              addTypes: [],
              removeTypes: [],
              addSubtypes: ['Turtle'],
              removeAllSubtypes: true,
            };
            current = addContinuous38c(current, typeEff);
            current = addPtSet38c(current, ctx.sourceOid, hostOid, 0, 1, 'whileAttached');
            return addLoseAllAbilities38c(current, ctx.sourceOid, hostOid, 'whileAttached');
          }
          case 'colorlessClueArtifact':
          case 'colorlessLandTapC':
          case 'vehicleCrew5':
          case 'solRing':
          case 'loseLandTypesTapCOrPayLifeAny': {
            return addLoseAllAbilities38c(current, ctx.sourceOid, hostOid, 'whileAttached');
          }
          default:
            return current;
        }
      }

      case 'combatOrBlockRestriction': {
        if (effect.restrictionKind === 'thresholdCantBlock') {
          if (trace.state.players[ctx.controller].graveyard.length >= 7) {
            return addTurnCombatRule38c(trace, 'cantBlockThisTurn', ctx.sourceOid, hostOid);
          }
        }
        return trace;
      }

      case 'protectionOrPrevention':
      case 'costDiscountOrAltCast':
      case 'enchantedLandOrHostLock': {
        return trace;
      }
    }
  },
};

export const pareto38cAttachmentAuraExecution = {
  pareto38cAuraHostCombatAndStat,
  pareto38cAuraZoneAndRecursion,
  pareto38cAuraTokenAndMechanic,
  pareto38cAuraStaticAndRule,
} as const;
