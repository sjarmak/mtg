/**
 * Pareto 43C — CR-faithful kernel execution for high-yield `trigger.event`
 * clusters (`pareto43cTriggerAttackAction`, `pareto43cTriggerCastAction`,
 * `pareto43cTriggerEntersAndDies`, `pareto43cTriggerInteractionAndState`).
 */
import {
  cardManaValue,
  COUNTER_KINDS,
  isGrantableKeywordAbilityKind,
  printedCardTypes,
  type CardKind,
  type CounterKind,
  type EffectOf,
  type GrantableKeyword,
} from '@mtg/dsl';
import { refreshTransformStatics } from '../abilities';
import {
  counterCount,
  objectFilter,
  type AbilityChangeEffect,
  type ContinuousEffect,
  type EffectDuration,
  type PtModEffect,
  type PtSetEffect,
  type TypeChangeEffect,
} from '../continuous';
import { placeCounters, removeCounters } from '../counters';
import { applyDamage, gainLife } from '../damage';
import type { DamageInstance } from '../damage-types';
import { destroyPermanent, sacrificePermanent } from '../destruction';
import type { EffectExecution } from '../effects';
import { grantExileCastsIndefinitely, grantExileCastsThisTurn } from '../exile-casting';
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
import { givePlayerCounters } from '../player-counters';
import { endGameWith } from '../sba';
import { discardFromHand } from '../scry';
import { copySpellOnStack } from '../stack-spell-targets';
import type { GameObject, GameState } from '../state';
import { playerOf, putObject, updatePlayer, withState, type Trace } from '../trace';
import { canTransformPermanent, flippedPermanent } from '../transform';
import { drawCards, millCards, moveObject, tapObject, tryObject, untapObject } from '../zones';

type AttackEffect = EffectOf<'pareto43cTriggerAttackAction'>;
type CastEffect = EffectOf<'pareto43cTriggerCastAction'>;
type EntersDiesEffect = EffectOf<'pareto43cTriggerEntersAndDies'>;
type InteractionEffect = EffectOf<'pareto43cTriggerInteractionAndState'>;
type ApplyContext43c = Parameters<EffectExecution<'pareto43cTriggerAttackAction'>['apply']>[1];

const KNOWN_COUNTER_KINDS = new Set<string>(COUNTER_KINDS);

function resolveCounterKind(name: string | undefined, fallback: CounterKind = 'charge'): CounterKind {
  if (name !== undefined && KNOWN_COUNTER_KINDS.has(name)) {
    return name as CounterKind;
  }
  return fallback;
}

function targetOidOf(target: ApplyContext43c['target']): ObjectId | undefined {
  return target !== null && target.kind !== 'player' ? target.oid : undefined;
}

function targetPlayerOf(target: ApplyContext43c['target']): PlayerId | undefined {
  return target !== null && target.kind === 'player' ? target.player : undefined;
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

function setBasePt(
  trace: Trace,
  sourceOid: ObjectId,
  oids: readonly ObjectId[],
  power: number,
  toughness: number,
  duration: EffectDuration,
): Trace {
  if (oids.length === 0) return trace;
  const eff: PtSetEffect = {
    id: continuousEffectId(trace.state.nextId),
    sourceOid,
    timestamp: trace.state.nextId,
    duration,
    affects: objectFilter({ oids: [...oids] }),
    enabledWhile: null,
    kind: 'ptSet',
    layer: '7b',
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

function addTypeChange(
  trace: Trace,
  sourceOid: ObjectId,
  oid: ObjectId,
  addTypes: readonly CardKind[],
  addSubtypes: readonly string[],
  duration: EffectDuration,
): Trace {
  const eff: TypeChangeEffect = {
    id: continuousEffectId(trace.state.nextId),
    sourceOid,
    timestamp: trace.state.nextId,
    duration,
    affects: objectFilter({ oids: [oid] }),
    enabledWhile: null,
    kind: 'typeChange',
    layer: '4',
    addTypes: [...addTypes],
    removeTypes: [],
    addSubtypes: [...addSubtypes],
    removeAllSubtypes: false,
  };
  return appendContinuous(trace, eff);
}

function addControlChange(
  trace: Trace,
  sourceOid: ObjectId,
  oid: ObjectId,
  newController: PlayerId,
  duration: EffectDuration,
): Trace {
  return appendContinuous(trace, {
    id: continuousEffectId(trace.state.nextId),
    sourceOid,
    timestamp: trace.state.nextId,
    duration,
    affects: objectFilter({ oids: [oid] }),
    enabledWhile: null,
    kind: 'control',
    layer: '2',
    controller: newController,
  });
}

function markUnblockableThisTurn(trace: Trace, sourceOid: ObjectId, oid: ObjectId): Trace {
  return withState(trace, {
    ...trace.state,
    turnCombatRules: [
      ...trace.state.turnCombatRules,
      { rule: 'cantBeBlockedThisTurn' as const, sourceOid, subject: oid },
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
    deathtouch: false,
    lifelink: false,
    combat: false,
    preventable: true,
  };
}

function applyFight(trace: Trace, firstOid: ObjectId, secondOid: ObjectId, controller: PlayerId): Trace {
  const first = tryObject(trace.state, firstOid);
  const second = tryObject(trace.state, secondOid);
  if (first?.zone !== 'battlefield' || second?.zone !== 'battlefield') return trace;
  const p1 = Math.max(0, powerOf(trace.state, firstOid));
  const p2 = Math.max(0, powerOf(trace.state, secondOid));
  const damages: DamageInstance[] = [];
  if (p1 > 0) {
    damages.push(noncombatDamage(firstOid, controller, { kind: 'permanent', oid: secondOid }, p1));
  }
  if (p2 > 0) {
    damages.push(
      noncombatDamage(
        secondOid,
        controllerOf(trace.state, secondOid),
        { kind: 'permanent', oid: firstOid },
        p2,
      ),
    );
  }
  return damages.length > 0 ? applyDamage(trace, damages) : trace;
}

function revealUntilCardToZone(
  trace: Trace,
  player: PlayerId,
  predicate: (obj: GameObject) => boolean,
  destination: 'hand' | 'battlefield',
  tapped = false,
): { trace: Trace; movedOid: ObjectId | undefined } {
  const library = playerOf(trace.state, player).library;
  const hitIndex = library.findIndex((oid) => {
    const obj = tryObject(trace.state, oid);
    return obj !== undefined && predicate(obj);
  });
  if (hitIndex < 0) return { trace, movedOid: undefined };
  const hitOid = library[hitIndex]!;
  const before = library.slice(0, hitIndex);
  const after = library.slice(hitIndex + 1);
  let current = withState(
    trace,
    updatePlayer(trace.state, player, (seat) => ({
      ...seat,
      library: [...after, ...before],
    })),
  );
  current = moveObject(current, hitOid, destination);
  if (destination === 'battlefield' && tapped) {
    current = tapObject(current, hitOid);
  }
  return { trace: current, movedOid: hitOid };
}

function applyAttackAction(effect: AttackEffect, ctx: ApplyContext43c): Trace {
  let current = ctx.trace;
  const { sourceOid, controller } = ctx;
  const opp = opponentOf(controller);
  const tOid = targetOidOf(ctx.target);
  const tPlayer = targetPlayerOf(ctx.target);
  const trigOid = ctx.triggeringCreature ?? tOid ?? sourceOid;

  switch (effect.mode) {
    case 'triggeringAttackerBuff': {
      if (tryObject(current.state, trigOid)?.zone !== 'battlefield') return current;
      return addPtMod(
        current,
        sourceOid,
        [trigOid],
        effect.powerDelta ?? 1,
        effect.toughnessDelta ?? 1,
        'endOfTurn',
      );
    }

    case 'triggeringAttackerKeyword': {
      if (tryObject(current.state, trigOid)?.zone !== 'battlefield') return current;
      return grantKeywords(current, sourceOid, [trigOid], [effect.keyword ?? 'trample'], 'endOfTurn');
    }

    case 'triggeringAttackerDoubleCounters': {
      const obj = tryObject(current.state, trigOid);
      if (obj?.zone !== 'battlefield') return current;
      const n = counterCount(obj.counters, 'plusOnePlusOne');
      return n > 0 ? placeCounters(current, trigOid, 'plusOnePlusOne', n, controller) : current;
    }

    case 'triggeringAttackerSharedTypeBuff': {
      const obj = tryObject(current.state, trigOid);
      if (obj?.zone !== 'battlefield') return current;
      const myTypes = new Set(characteristicsOf(current.state, trigOid).subtypes);
      const attacks = current.state.combat?.attacks ?? [];
      let shared = 0;
      for (const atk of attacks) {
        if (atk.oid === trigOid) continue;
        const otherTypes = characteristicsOf(current.state, atk.oid).subtypes;
        if (otherTypes.some((s) => myTypes.has(s))) shared += 1;
      }
      return shared > 0
        ? addPtMod(
            current,
            sourceOid,
            [trigOid],
            (effect.powerDelta ?? 1) * shared,
            (effect.toughnessDelta ?? 0) * shared,
            'endOfTurn',
          )
        : current;
    }

    case 'triggeringAttackerDealsEachOpponentDamage': {
      const dmg = effect.amount ?? 1;
      return applyDamage(current, [
        noncombatDamage(trigOid, controller, { kind: 'player', player: opp }, dmg),
      ]);
    }

    case 'sourceDealsDamageToAttackedPlayerOrPw': {
      const dmg = effect.amount ?? 1;
      return applyDamage(current, [
        noncombatDamage(sourceOid, controller, { kind: 'player', player: opp }, dmg),
      ]);
    }

    case 'sourceDealsDamageToTriggeringAttacker': {
      if (tryObject(current.state, trigOid)?.zone !== 'battlefield') return current;
      return applyDamage(current, [
        noncombatDamage(sourceOid, controller, { kind: 'permanent', oid: trigOid }, effect.amount ?? 1),
      ]);
    }

    case 'selfStunUnlessControlsOtherSubtype': {
      const sub = effect.subtype ?? 'Dinosaur';
      const hasOther = battlefieldObjects(current.state).some(
        (obj) =>
          obj.oid !== sourceOid &&
          controllerOf(current.state, obj.oid) === controller &&
          hasSubtype(current.state, obj.oid, sub),
      );
      if (hasOther || tryObject(current.state, sourceOid)?.zone !== 'battlefield') return current;
      return placeCounters(current, sourceOid, 'stun', 1, controller);
    }

    case 'selfUnblockableIfDefendingMostLife': {
      const myLife = playerOf(current.state, controller).life;
      const oppLife = playerOf(current.state, opp).life;
      return oppLife >= myLife ? markUnblockableThisTurn(current, sourceOid, sourceOid) : current;
    }

    case 'selfUnblockableThisCombat':
      return markUnblockableThisTurn(current, sourceOid, sourceOid);

    case 'doubleEquippedPowerUntilEot': {
      const host = tryObject(current.state, sourceOid)?.attachedTo ?? trigOid;
      if (tryObject(current.state, host)?.zone !== 'battlefield') return current;
      const p = Math.max(0, powerOf(current.state, host));
      return p > 0 ? addPtMod(current, sourceOid, [host], p, 0, 'endOfTurn') : current;
    }

    case 'attackingTeamSubtypeOrChosenBuff': {
      if (effect.subtype !== undefined) {
        const sub = effect.subtype;
        const allSub = battlefieldObjects(current.state)
          .filter(
            (obj) =>
              controllerOf(current.state, obj.oid) === controller && hasSubtype(current.state, obj.oid, sub),
          )
          .map((obj) => obj.oid);
        const others = allSub.filter((oid) => oid !== sourceOid);
        return addPtMod(current, sourceOid, others, allSub.length, allSub.length, 'endOfTurn');
      }
      const controlled = battlefieldObjects(current.state)
        .filter(
          (obj) =>
            controllerOf(current.state, obj.oid) === controller && isCreatureObject(current.state, obj.oid),
        )
        .map((obj) => obj.oid);
      return addPtMod(
        current,
        sourceOid,
        controlled,
        effect.powerDelta ?? 3,
        effect.toughnessDelta ?? 3,
        'endOfTurn',
      );
    }

    case 'attackingTeamToriBonus': {
      const attackers = (current.state.combat?.attacks ?? [])
        .map((a) => a.oid)
        .filter((oid) => oid !== sourceOid && controllerOf(current.state, oid) === controller);
      current = addPtMod(current, sourceOid, attackers, 1, 1, 'endOfTurn');
      const reds = attackers.filter((oid) => characteristicsOf(current.state, oid).colors.includes('R'));
      current = grantKeywords(current, sourceOid, reds, ['trample'], 'endOfTurn');
      for (const oid of attackers) {
        if (characteristicsOf(current.state, oid).colors.includes('W')) {
          current = untapObject(current, oid);
        }
      }
      return current;
    }

    case 'payManaBuffAttackingOpponents': {
      const attackers = (current.state.combat?.attacks ?? [])
        .map((a) => a.oid)
        .filter((oid) => controllerOf(current.state, oid) === controller);
      return addPtMod(
        current,
        sourceOid,
        attackers,
        effect.powerDelta ?? 2,
        effect.toughnessDelta ?? 0,
        'endOfTurn',
      );
    }

    case 'saddledTeamCountersAndLife': {
      const others = battlefieldObjects(current.state)
        .filter(
          (obj) =>
            obj.oid !== sourceOid &&
            controllerOf(current.state, obj.oid) === controller &&
            isCreatureObject(current.state, obj.oid),
        )
        .map((obj) => obj.oid);
      for (const oid of others) {
        current = placeCounters(current, oid, 'plusOnePlusOne', 1, controller);
      }
      return others.length > 0 ? gainLife(current, controller, others.length, false) : current;
    }

    case 'saddledCountersOnMountsOrVehicles': {
      const targets =
        tOid !== undefined
          ? [tOid]
          : battlefieldObjects(current.state)
              .filter(
                (obj) =>
                  controllerOf(current.state, obj.oid) === controller &&
                  (hasSubtype(current.state, obj.oid, 'Mount') ||
                    hasSubtype(current.state, obj.oid, 'Vehicle')),
              )
              .slice(0, effect.amount ?? 2)
              .map((obj) => obj.oid);
      for (const oid of targets) {
        if (tryObject(current.state, oid)?.zone === 'battlefield') {
          current = placeCounters(current, oid, 'plusOnePlusOne', 1, controller);
        }
      }
      return current;
    }

    case 'doubleControlledToughnessIfInitiative': {
      for (const obj of battlefieldObjects(current.state)) {
        if (
          controllerOf(current.state, obj.oid) !== controller ||
          !isCreatureObject(current.state, obj.oid)
        ) {
          continue;
        }
        const t = Math.max(0, toughnessOf(current.state, obj.oid));
        if (t > 0) current = addPtMod(current, sourceOid, [obj.oid], 0, t, 'endOfTurn');
      }
      return current;
    }

    case 'addLoyaltyToEachControlledPlaneswalker': {
      for (const obj of battlefieldObjects(current.state)) {
        if (
          controllerOf(current.state, obj.oid) === controller &&
          hasCardType(current.state, obj.oid, 'planeswalker')
        ) {
          current = placeCounters(current, obj.oid, 'loyalty', 1, controller);
        }
      }
      return current;
    }

    case 'searchBasicLandsPerAttacker': {
      const count = Math.max(
        1,
        (current.state.combat?.attacks ?? []).filter(
          (a) => controllerOf(current.state, a.oid) === controller && powerOf(current.state, a.oid) >= 4,
        ).length,
      );
      for (let i = 0; i < count; i += 1) {
        const res = revealUntilCardToZone(
          current,
          controller,
          (obj) => obj.card.kind === 'land' && obj.card.supertypes.includes('basic'),
          'battlefield',
          true,
        );
        current = res.trace;
        if (res.movedOid === undefined) break;
      }
      return current;
    }

    case 'damageAndScryPerTappedArtifacts': {
      const x = battlefieldObjects(current.state).filter(
        (obj) =>
          obj.tapped &&
          controllerOf(current.state, obj.oid) === controller &&
          hasCardType(current.state, obj.oid, 'artifact'),
      ).length;
      if (x <= 0) return current;
      const recipient: DamageInstance['recipient'] =
        tOid !== undefined ? { kind: 'permanent', oid: tOid } : { kind: 'player', player: tPlayer ?? opp };
      return applyDamage(current, [noncombatDamage(sourceOid, controller, recipient, x)]);
    }

    case 'lootThenCounterIfNonland': {
      current = drawCards(current, controller, 1);
      const hand = playerOf(current.state, controller).hand;
      const discardOid = hand[hand.length - 1];
      if (discardOid === undefined) return current;
      const discardObj = tryObject(current.state, discardOid);
      const isNonland = discardObj !== undefined && !printedCardTypes(discardObj.card).includes('land');
      current = discardFromHand(current, controller, [discardOid], null);
      if (isNonland && tOid !== undefined && tryObject(current.state, tOid)?.zone === 'battlefield') {
        current = placeCounters(current, tOid, 'plusOnePlusOne', 1, controller);
      }
      return current;
    }

    case 'lookTopRevealCreatureToHand': {
      const n = effect.amount ?? 5;
      const lib = playerOf(current.state, controller).library;
      const top = lib.slice(0, n);
      const hit = top.find((oid) => {
        const obj = tryObject(current.state, oid);
        return obj !== undefined && printedCardTypes(obj.card).includes('creature');
      });
      const rest = top.filter((oid) => oid !== hit);
      current = withState(
        current,
        updatePlayer(current.state, controller, (seat) => ({
          ...seat,
          library: [...lib.slice(top.length), ...rest],
        })),
      );
      if (hit !== undefined) current = moveObject(current, hit, 'hand');
      return current;
    }

    case 'attackingPlayerCreatesTreasure':
      return current;

    case 'attackingPlayerDrawsIfCondition': {
      const atkPlayer = ctx.triggeringPlayer ?? controller;
      return drawCards(current, atkPlayer, 1);
    }

    case 'attackingPlayerDrawsAndPutTwoCounters': {
      const atkPlayer = ctx.triggeringPlayer ?? controller;
      current = drawCards(current, atkPlayer, 1);
      const targetCreature = battlefieldObjects(current.state).find(
        (obj) =>
          controllerOf(current.state, obj.oid) === controller && isCreatureObject(current.state, obj.oid),
      );
      if (targetCreature !== undefined) {
        current = placeCounters(current, targetCreature.oid, 'plusOnePlusOne', 2, controller);
      }
      return current;
    }

    case 'attackingPlayerChoosesAttackerBuff': {
      const attackerOid = (current.state.combat?.attacks ?? [])[0]?.oid;
      if (attackerOid === undefined) return current;
      return addPtMod(
        current,
        sourceOid,
        [attackerOid],
        effect.powerDelta ?? 2,
        effect.toughnessDelta ?? 0,
        'endOfTurn',
      );
    }

    case 'drainAttackedOwnerLife': {
      current = gainLife(current, controller, effect.amount ?? 2, false);
      return loseLife(current, opp, effect.secondAmount ?? effect.amount ?? 2);
    }

    case 'sacTokenOrLandGainLife': {
      const cand = battlefieldObjects(current.state).find(
        (obj) =>
          controllerOf(current.state, obj.oid) === controller &&
          (obj.token === true || hasCardType(current.state, obj.oid, 'land')),
      );
      if (cand === undefined) return current;
      current = sacrificePermanent(current, cand.oid, controller);
      return gainLife(current, controller, effect.amount ?? 3, false);
    }

    case 'exileTopTakeDamagePlayThisTurn': {
      const top = playerOf(current.state, controller).library[0];
      if (top === undefined) return current;
      const topObj = tryObject(current.state, top);
      const mv = topObj === undefined ? 0 : cardManaValue(topObj.card);
      current = moveObject(current, top, 'exile');
      if (mv > 0) {
        current = applyDamage(current, [
          noncombatDamage(sourceOid, controller, { kind: 'player', player: controller }, mv),
        ]);
      }
      return grantExileCastsThisTurn(current, controller, [top]);
    }

    case 'removeCountersDrawAndLoseLife': {
      const n = effect.amount ?? 3;
      const kind = resolveCounterKind(effect.counterName, 'charge');
      const obj = tryObject(current.state, sourceOid);
      if (obj === undefined || counterCount(obj.counters, kind) < n) return current;
      current = removeCounters(current, sourceOid, kind, n).trace;
      current = drawCards(current, controller, n);
      return loseLife(current, controller, effect.secondAmount ?? n);
    }

    case 'discardHandDrawPerAttackedPlayer': {
      const hand = [...playerOf(current.state, controller).hand];
      if (hand.length > 0) {
        current = discardFromHand(current, controller, hand, null);
      }
      return drawCards(current, controller, 1);
    }

    case 'sacCreatureDamageEqualPower': {
      const cand = battlefieldObjects(current.state).find(
        (obj) =>
          obj.oid !== sourceOid &&
          controllerOf(current.state, obj.oid) === controller &&
          isCreatureObject(current.state, obj.oid),
      );
      if (cand === undefined) return current;
      const p = Math.max(0, powerOf(current.state, cand.oid));
      const doubled = effect.subtype !== undefined && hasSubtype(current.state, cand.oid, effect.subtype);
      const dmg = doubled ? p * 2 : p;
      current = sacrificePermanent(current, cand.oid, controller);
      if (dmg <= 0) return current;
      const recipient: DamageInstance['recipient'] =
        tOid !== undefined ? { kind: 'permanent', oid: tOid } : { kind: 'player', player: tPlayer ?? opp };
      return applyDamage(current, [noncombatDamage(sourceOid, controller, recipient, dmg)]);
    }

    case 'sacCreatureSetTeamBasePtToMv': {
      const cand = battlefieldObjects(current.state).find(
        (obj) =>
          obj.oid !== sourceOid &&
          controllerOf(current.state, obj.oid) === controller &&
          isCreatureObject(current.state, obj.oid),
      );
      if (cand === undefined) return current;
      const mv = cardManaValue(cand.card);
      current = sacrificePermanent(current, cand.oid, controller);
      const team = battlefieldObjects(current.state)
        .filter(
          (obj) =>
            controllerOf(current.state, obj.oid) === controller && isCreatureObject(current.state, obj.oid),
        )
        .map((obj) => obj.oid);
      return setBasePt(current, sourceOid, team, mv, mv, 'endOfTurn');
    }

    case 'payDiscardDamageEqualMv': {
      const disc = playerOf(current.state, controller).hand[0];
      if (disc === undefined) return current;
      const discObj = tryObject(current.state, disc);
      const mv = discObj !== undefined ? cardManaValue(discObj.card) : 0;
      current = discardFromHand(current, controller, [disc], null);
      if (mv <= 0 || tOid === undefined || tryObject(current.state, tOid)?.zone !== 'battlefield') {
        return current;
      }
      return applyDamage(current, [
        noncombatDamage(sourceOid, controller, { kind: 'permanent', oid: tOid }, mv),
      ]);
    }

    case 'discardDebuffEqualArtifacts': {
      const disc = playerOf(current.state, controller).hand[0];
      if (disc === undefined) return current;
      current = discardFromHand(current, controller, [disc], null);
      if (tOid === undefined || tryObject(current.state, tOid)?.zone !== 'battlefield') return current;
      const bfArts = battlefieldObjects(current.state).filter(
        (obj) =>
          controllerOf(current.state, obj.oid) === controller &&
          hasCardType(current.state, obj.oid, 'artifact'),
      ).length;
      const gyArts = playerOf(current.state, controller).graveyard.filter((oid) => {
        const obj = tryObject(current.state, oid);
        return obj !== undefined && printedCardTypes(obj.card).includes('artifact');
      }).length;
      const x = bfArts + gyArts;
      return x > 0 ? addPtMod(current, sourceOid, [tOid], -x, -x, 'endOfTurn') : current;
    }

    case 'payManaPutHandCreatureAttacking':
    case 'sacBloodPutSubtypeAttackingIndestructible': {
      const handCard = playerOf(current.state, controller).hand.find((oid) => {
        const obj = tryObject(current.state, oid);
        if (obj === undefined || !printedCardTypes(obj.card).includes('creature')) return false;
        if (effect.subtype !== undefined) {
          return 'subtypes' in obj.card && obj.card.subtypes.includes(effect.subtype);
        }
        return true;
      });
      if (handCard === undefined) return current;
      current = moveObject(current, handCard, 'battlefield');
      current = tapObject(current, handCard);
      if (effect.mode === 'sacBloodPutSubtypeAttackingIndestructible') {
        current = grantKeywords(current, sourceOid, [handCard], ['indestructible'], 'endOfTurn');
      }
      return current;
    }

    case 'payManaReanimateAttackingFinality':
    case 'tapSubtypeReanimateCreatureMvMax':
    case 'reanimateArtifactLeqAttackerPower':
    case 'reanimateCreatureMvMaxIfDungeon':
    case 'reanimateCreatureAttackingConditionalExile':
    case 'defendingChoosesGyCreatureReturnVampire':
    case 'returnTargetArtifactFromGraveyard': {
      const gyOid =
        tOid !== undefined && tryObject(current.state, tOid)?.zone === 'graveyard'
          ? tOid
          : playerOf(current.state, controller).graveyard.find((oid) => {
              const obj = tryObject(current.state, oid);
              if (obj === undefined) return false;
              if (
                effect.mode === 'reanimateArtifactLeqAttackerPower' ||
                effect.mode === 'returnTargetArtifactFromGraveyard'
              ) {
                return printedCardTypes(obj.card).includes('artifact');
              }
              if (!printedCardTypes(obj.card).includes('creature')) return false;
              if (effect.maxManaValue !== undefined && cardManaValue(obj.card) > effect.maxManaValue) {
                return false;
              }
              return true;
            });
      if (gyOid === undefined) return current;
      current = moveObject(current, gyOid, 'battlefield');
      if (
        effect.mode === 'payManaReanimateAttackingFinality' ||
        effect.mode === 'reanimateCreatureAttackingConditionalExile'
      ) {
        current = tapObject(current, gyOid);
      }
      if (effect.mode === 'payManaReanimateAttackingFinality') {
        current = placeCounters(current, gyOid, 'finality', 1, controller);
      }
      if (effect.mode === 'defendingChoosesGyCreatureReturnVampire') {
        current = placeCounters(current, gyOid, 'plusOnePlusOne', 1, controller);
        current = addTypeChange(current, sourceOid, gyOid, [], [effect.subtype ?? 'Vampire'], 'permanent');
      }
      return current;
    }

    case 'extraCombatUntapAttackersIfFirst': {
      if (tOid !== undefined && tryObject(current.state, tOid)?.zone === 'battlefield') {
        current = untapObject(current, tOid);
      }
      return current;
    }

    case 'revealUntilCreatureAttacking': {
      return revealUntilCardToZone(
        current,
        controller,
        (obj) => printedCardTypes(obj.card).includes('creature'),
        'battlefield',
        true,
      ).trace;
    }

    case 'unblockableAttackerBounceEndStep': {
      if (tOid === undefined || tryObject(current.state, tOid)?.zone !== 'battlefield') return current;
      return markUnblockableThisTurn(current, sourceOid, tOid);
    }

    case 'untapUnblockableAttackerIfLoyalty': {
      if (tOid === undefined || tryObject(current.state, tOid)?.zone !== 'battlefield') return current;
      current = untapObject(current, tOid);
      return markUnblockableThisTurn(current, sourceOid, tOid);
    }

    case 'grantFirstOrDoubleStrikeByCounters': {
      if (tOid === undefined) return current;
      const obj = tryObject(current.state, tOid);
      if (obj?.zone !== 'battlefield') return current;
      const c = counterCount(obj.counters, 'plusOnePlusOne');
      if (c <= 0) return current;
      return grantKeywords(
        current,
        sourceOid,
        [tOid],
        [c >= 2 ? 'doubleStrike' : 'firstStrike'],
        'endOfTurn',
      );
    }

    case 'nextSpellCostsLessThisTurn':
    case 'castTargetArtifactFromGraveyardThisTurn':
      return current;

    case 'tapStunThenRemoveStunToDraw': {
      if (tOid !== undefined && tryObject(current.state, tOid)?.zone === 'battlefield') {
        current = tapObject(current, tOid);
        current = placeCounters(current, tOid, 'stun', 1, controller);
      }
      let removed = 0;
      const cap = effect.amount ?? 3;
      for (const obj of battlefieldObjects(current.state)) {
        if (removed >= cap) break;
        const avail = counterCount(obj.counters, 'stun');
        if (avail > 0) {
          const take = Math.min(avail, cap - removed);
          current = removeCounters(current, obj.oid, 'stun', take).trace;
          removed += take;
        }
      }
      return removed > 0 ? drawCards(current, controller, removed) : current;
    }

    case 'exileTopXPlayAndEndStepDamage': {
      const x = battlefieldObjects(current.state).filter(
        (obj) =>
          controllerOf(current.state, obj.oid) === controller &&
          isCreatureObject(current.state, obj.oid) &&
          powerOf(current.state, obj.oid) >= 4,
      ).length;
      const exiled: ObjectId[] = [];
      for (let i = 0; i < x; i += 1) {
        const top = playerOf(current.state, controller).library[0];
        if (top === undefined) break;
        current = moveObject(current, top, 'exile');
        exiled.push(top);
      }
      return exiled.length > 0 ? grantExileCastsThisTurn(current, controller, exiled) : current;
    }

    case 'putBlightCounterTransformLandToWastes': {
      if (tOid === undefined || tryObject(current.state, tOid)?.zone !== 'battlefield') return current;
      return placeCounters(current, tOid, resolveCounterKind('blight', 'charge'), 1, controller);
    }

    case 'mutualLootCounterIfGreatestMv': {
      current = drawCards(current, controller, 1);
      current = drawCards(current, opp, 1);
      const myDisc = playerOf(current.state, controller).hand[0];
      const oppDisc = playerOf(current.state, opp).hand[0];
      const myMv = myDisc !== undefined ? cardManaValue(tryObject(current.state, myDisc)!.card) : -1;
      const oppMv = oppDisc !== undefined ? cardManaValue(tryObject(current.state, oppDisc)!.card) : -1;
      if (myDisc !== undefined) current = discardFromHand(current, controller, [myDisc], null);
      if (oppDisc !== undefined) current = discardFromHand(current, opp, [oppDisc], null);
      if (myMv >= oppMv && myMv >= 0 && tryObject(current.state, sourceOid)?.zone === 'battlefield') {
        current = placeCounters(current, sourceOid, 'plusOnePlusOne', 2, controller);
      }
      return current;
    }

    case 'exileTopPlayableThisTurn':
    case 'damageExileTopPlayUntilNextEndStep': {
      const top = playerOf(current.state, controller).library[0];
      if (top === undefined) return current;
      current = moveObject(current, top, 'exile');
      return grantExileCastsThisTurn(current, controller, [top]);
    }

    case 'drawDiffHandOrPutCreatureFromHand': {
      const diff = playerOf(current.state, opp).hand.length - playerOf(current.state, controller).hand.length;
      if (diff > 0) return drawCards(current, controller, diff);
      const creatureInHand = playerOf(current.state, controller).hand.find((oid) => {
        const obj = tryObject(current.state, oid);
        return obj !== undefined && printedCardTypes(obj.card).includes('creature');
      });
      return creatureInHand !== undefined ? moveObject(current, creatureInHand, 'battlefield') : current;
    }

    case 'payManaDoubleAllCountersOnTargets': {
      const targets = tOid !== undefined ? [tOid] : [sourceOid];
      for (const oid of targets) {
        const obj = tryObject(current.state, oid);
        if (obj?.zone !== 'battlefield') continue;
        for (const [k, count] of Object.entries(obj.counters)) {
          if (count !== undefined && count > 0 && KNOWN_COUNTER_KINDS.has(k)) {
            current = placeCounters(current, oid, k as CounterKind, count, controller);
          }
        }
      }
      return current;
    }

    case 'exileGyLegendaryWithDiscoveryPlayable': {
      if (tOid === undefined || tryObject(current.state, tOid)?.zone !== 'graveyard') return current;
      current = moveObject(current, tOid, 'exile');
      return grantExileCastsThisTurn(current, controller, [tOid]);
    }

    case 'unblockedNoDamageDefendingLosesLife':
      return loseLife(current, opp, effect.amount ?? 4);

    case 'unblockedLookDefendingTopMayBottom':
    case 'unblockedDefendingRevealsHandNoDamage':
      return current;

    case 'unblockedExileGyCreaturesGainLifeNoDamage': {
      const gyCreatures = playerOf(current.state, opp)
        .graveyard.filter((oid) => {
          const obj = tryObject(current.state, oid);
          return obj !== undefined && printedCardTypes(obj.card).includes('creature');
        })
        .slice(0, effect.amount ?? 2);
      for (const oid of gyCreatures) {
        current = moveObject(current, oid, 'exile');
      }
      return gyCreatures.length > 0 ? gainLife(current, controller, gyCreatures.length, false) : current;
    }

    case 'combatDamagePoisonCounters': {
      const amt = ctx.triggeringDamageAmount ?? effect.amount ?? 1;
      const victim = ctx.triggeringPlayer ?? opp;
      return amt > 0 ? givePlayerCounters(current, victim, 'poison', amt) : current;
    }

    case 'combatDamageMillAndDrawIfCreature': {
      const amt = ctx.triggeringDamageAmount ?? effect.amount ?? 1;
      const victim = ctx.triggeringPlayer ?? opp;
      const before = new Set(playerOf(current.state, victim).graveyard);
      current = millCards(current, victim, amt);
      const milledCreature = playerOf(current.state, victim).graveyard.some((oid) => {
        if (before.has(oid)) return false;
        const obj = tryObject(current.state, oid);
        return obj !== undefined && printedCardTypes(obj.card).includes('creature');
      });
      return milledCreature ? drawCards(current, controller, 1) : current;
    }

    case 'combatDamageExileDamagedTopPlayable': {
      const victim = ctx.triggeringPlayer ?? opp;
      const top = playerOf(current.state, victim).library[0];
      if (top === undefined) return current;
      current = moveObject(current, top, 'exile');
      return effect.duration === 'asLongAsExiled'
        ? grantExileCastsIndefinitely(current, controller, [top])
        : grantExileCastsThisTurn(current, controller, [top]);
    }

    case 'combatDamagePutHandPermanentLeqDamage': {
      const dmg = ctx.triggeringDamageAmount ?? effect.amount ?? 1;
      const cand = playerOf(current.state, controller).hand.find((oid) => {
        const obj = tryObject(current.state, oid);
        if (obj === undefined) return false;
        const types = printedCardTypes(obj.card);
        const isPerm = types.some((t) => t !== 'instant' && t !== 'sorcery');
        return isPerm && cardManaValue(obj.card) <= dmg;
      });
      return cand !== undefined ? moveObject(current, cand, 'battlefield') : current;
    }

    case 'combatDamageReanimateNonlandMvMax': {
      if (tOid === undefined || tryObject(current.state, tOid)?.zone !== 'graveyard') return current;
      return moveObject(current, tOid, 'battlefield');
    }

    case 'combatDamageTapAndStunAttackers': {
      for (const atk of current.state.combat?.attacks ?? []) {
        current = tapObject(current, atk.oid);
        current = placeCounters(current, atk.oid, 'stun', 1, controller);
      }
      return current;
    }

    case 'combatDamageTapHoldWhileControlled': {
      if (tOid === undefined || tryObject(current.state, tOid)?.zone !== 'battlefield') return current;
      return tapObject(current, tOid);
    }

    case 'combatDamageGainControlNoncreatureNonland': {
      if (tOid === undefined || tryObject(current.state, tOid)?.zone !== 'battlefield') return current;
      return addControlChange(current, sourceOid, tOid, controller, { untilNextTurnOf: controller });
    }

    case 'combatDamageCastHandSorceryLeqDamageFree':
      return current;

    case 'damageDestroyTargetLand': {
      if (tOid === undefined || tryObject(current.state, tOid)?.zone !== 'battlefield') return current;
      return destroyPermanent(current, tOid, 'destroyEffect');
    }

    case 'damageRevealHandSixMvsLoseGame': {
      const mvs = new Set(
        playerOf(current.state, controller).hand.map((oid) =>
          cardManaValue(tryObject(current.state, oid)!.card),
        ),
      );
      if (mvs.size >= (effect.amount ?? 6) && canPlayerLoseGame(current.state, opp)) {
        return endGameWith(current, controller, opp, 'spellOrAbility');
      }
      return current;
    }

    case 'damageReceivedPutCountersOnSelf': {
      const amt = ctx.triggeringDamageAmount ?? effect.amount ?? 1;
      if (amt <= 0 || tryObject(current.state, sourceOid)?.zone !== 'battlefield') return current;
      return placeCounters(current, sourceOid, 'plusOnePlusOne', amt, controller);
    }

    case 'damageToYouDealDamageToSourceController': {
      const victim = ctx.triggeringPlayer ?? opp;
      return applyDamage(current, [
        noncombatDamage(sourceOid, controller, { kind: 'player', player: victim }, effect.amount ?? 1),
      ]);
    }

    case 'spellDamageToSelfDealToController': {
      const amt = ctx.triggeringDamageAmount ?? effect.amount ?? 1;
      const victim = ctx.triggeringPlayer ?? opp;
      return amt > 0
        ? applyDamage(current, [
            noncombatDamage(sourceOid, controller, { kind: 'player', player: victim }, amt),
          ])
        : current;
    }

    case 'spellSingleTargetDamageToEachOpponent': {
      const amt = ctx.triggeringDamageAmount ?? effect.amount ?? 1;
      return amt > 0
        ? applyDamage(current, [noncombatDamage(sourceOid, controller, { kind: 'player', player: opp }, amt)])
        : current;
    }

    case 'damageToYouControllerSacrificesPermanent': {
      const victim = ctx.triggeringPlayer ?? opp;
      const cand = battlefieldObjects(current.state).find(
        (obj) => controllerOf(current.state, obj.oid) === victim,
      );
      return cand !== undefined ? sacrificePermanent(current, cand.oid, victim) : current;
    }

    case 'spellDamageReturnSelfFromGyWithHaste': {
      if (tryObject(current.state, sourceOid)?.zone !== 'graveyard') return current;
      current = moveObject(current, sourceOid, 'battlefield');
      return grantKeywords(current, sourceOid, [sourceOid], ['haste'], 'endOfTurn');
    }

    case 'damageExileThatManyTopPlayNextTurn': {
      const amt = ctx.triggeringDamageAmount ?? effect.amount ?? 1;
      const owner = ctx.triggeringPlayer ?? controller;
      const exiled: ObjectId[] = [];
      for (let i = 0; i < amt; i += 1) {
        const top = playerOf(current.state, owner).library[0];
        if (top === undefined) break;
        current = moveObject(current, top, 'exile');
        exiled.push(top);
      }
      return exiled.length > 0 ? grantExileCastsThisTurn(current, owner, exiled) : current;
    }

    case 'combatDamageDrawCard':
      return drawCards(current, controller, effect.amount ?? 1);

    case 'combatDamagePutCounterAndDraw': {
      if (tryObject(current.state, sourceOid)?.zone === 'battlefield') {
        current = placeCounters(current, sourceOid, 'plusOnePlusOne', 1, controller);
      }
      return drawCards(current, controller, 1);
    }
  }
}

function applyCastAction(effect: CastEffect, ctx: ApplyContext43c): Trace {
  let current = ctx.trace;
  const { sourceOid, controller } = ctx;
  const opp = opponentOf(controller);
  const tOid = targetOidOf(ctx.target);
  const tPlayer = targetPlayerOf(ctx.target);
  const stackOid = ctx.triggeringStackOid;
  const stackObj = stackOid !== undefined ? tryObject(current.state, stackOid) : undefined;
  const spellMv = ctx.referentManaValue ?? (stackObj !== undefined ? cardManaValue(stackObj.card) : 1);

  switch (effect.mode) {
    case 'copyTriggeringSpell':
    case 'copyTriggeringSpellIfTapped':
    case 'copyTriggeringSpellNonlegendary':
    case 'copyTriggeringSpellAndPutCountersOnSelf':
    case 'copyTriggeringSpellTwiceIfDungeon':
    case 'copyTriggeringSpellUnlessPays':
    case 'copyTriggeringSpellOnOtherCreature':
    case 'copyTriggeringSpellWithWither':
    case 'copyTriggeringSpellIfOpponentDraws':
    case 'copyTriggeringSpellSacArtifactFlip': {
      if (effect.mode === 'copyTriggeringSpellIfTapped') {
        const selfObj = tryObject(current.state, sourceOid);
        if (selfObj?.tapped !== true) return current;
      }
      if (effect.mode === 'copyTriggeringSpellIfOpponentDraws') {
        current = drawCards(current, tPlayer ?? opp, 1);
      }
      if (stackOid !== undefined) {
        const item = current.state.stack.find((s) => s.oid === stackOid && s.ability === null);
        if (
          item !== undefined &&
          stackObj !== undefined &&
          (stackObj.card.kind === 'instant' || stackObj.card.kind === 'sorcery')
        ) {
          current = copySpellOnStack(current, stackOid, { controller });
        }
      }
      if (effect.mode === 'copyTriggeringSpellAndPutCountersOnSelf') {
        if (tryObject(current.state, sourceOid)?.zone === 'battlefield') {
          current = placeCounters(current, sourceOid, 'plusOnePlusOne', effect.amount ?? 2, controller);
        }
      } else if (effect.mode === 'copyTriggeringSpellNonlegendary' && effect.may !== true) {
        if (tryObject(current.state, sourceOid)?.zone === 'battlefield') {
          current = placeCounters(current, sourceOid, 'plusOnePlusOne', 1, controller);
        }
      }
      return current;
    }

    case 'castCreatureThresholdCounterDrawDamage': {
      if (tryObject(current.state, sourceOid)?.zone === 'battlefield') {
        current = placeCounters(current, sourceOid, 'plusOnePlusOne', 1, controller);
      }
      const p = ctx.referentPower ?? 0;
      if (p >= (effect.threshold ?? 4)) {
        current = drawCards(current, controller, 1);
      }
      if (p >= (effect.secondThreshold ?? 6) && tryObject(current.state, sourceOid)?.zone === 'battlefield') {
        const selfPower = Math.max(0, powerOf(current.state, sourceOid));
        if (selfPower > 0) {
          current = applyDamage(current, [
            noncombatDamage(sourceOid, controller, { kind: 'player', player: opp }, selfPower),
          ]);
        }
      }
      return current;
    }

    case 'castCreatureMvThresholdCountersDamage': {
      if (tryObject(current.state, sourceOid)?.zone === 'battlefield') {
        current = placeCounters(current, sourceOid, 'plusOnePlusOne', effect.amount ?? 2, controller);
      }
      if (spellMv >= (effect.threshold ?? 5)) {
        const selfObj = tryObject(current.state, sourceOid);
        const total =
          selfObj === undefined ? 0 : Object.values(selfObj.counters).reduce((acc, v) => acc + (v ?? 0), 0);
        if (total > 0) {
          current = applyDamage(current, [
            noncombatDamage(sourceOid, controller, { kind: 'player', player: opp }, total),
          ]);
        }
      }
      return current;
    }

    case 'castDealSpellMvDamage': {
      if (spellMv <= 0) return current;
      const recipient: DamageInstance['recipient'] =
        tOid !== undefined ? { kind: 'permanent', oid: tOid } : { kind: 'player', player: tPlayer ?? opp };
      return applyDamage(current, [noncombatDamage(sourceOid, controller, recipient, spellMv)]);
    }

    case 'castDealDamageIfSpentLessThanMv': {
      const victim = ctx.triggeringPlayer ?? opp;
      return applyDamage(current, [
        noncombatDamage(sourceOid, controller, { kind: 'player', player: victim }, effect.amount ?? 3),
      ]);
    }

    case 'castOppLosesLifeIfSameNameInGy': {
      const victim = ctx.triggeringPlayer ?? opp;
      return loseLife(current, victim, effect.amount ?? 10);
    }

    case 'castMillEqualSpellMv': {
      const victim = tPlayer ?? opp;
      return spellMv > 0 ? millCards(current, victim, spellMv) : current;
    }

    case 'castGainLifePerSpellColor': {
      const colors = stackObj !== undefined ? stackObj.card.colors.length : 1;
      return colors > 0 ? gainLife(current, controller, colors, false) : current;
    }

    case 'castBounceNonlandLeqSpellMv': {
      if (tOid === undefined || tryObject(current.state, tOid)?.zone !== 'battlefield') return current;
      return moveObject(current, tOid, 'hand');
    }

    case 'castSetBasePtAndKeywordUntilEot': {
      if (tryObject(current.state, sourceOid)?.zone !== 'battlefield') return current;
      current = setBasePt(
        current,
        sourceOid,
        [sourceOid],
        effect.power ?? 4,
        effect.toughness ?? 5,
        'endOfTurn',
      );
      if (effect.keyword !== undefined) {
        return grantKeywords(current, sourceOid, [sourceOid], [effect.keyword], 'endOfTurn');
      }
      return appendContinuous(current, {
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
        addKeywordAbilities: [{ kind: 'wither' }],
        removeKeywordAbilities: [],
        addAbilities: [],
        prohibitActivation: false,
        removeAll: false,
      });
    }

    case 'castChooseBasePtUntilEot': {
      if (tryObject(current.state, sourceOid)?.zone !== 'battlefield') return current;
      return setBasePt(
        current,
        sourceOid,
        [sourceOid],
        effect.power ?? 4,
        effect.toughness ?? 1,
        'endOfTurn',
      );
    }

    case 'castAnimateLandWithCounters': {
      if (tOid === undefined || tryObject(current.state, tOid)?.zone !== 'battlefield') return current;
      current = placeCounters(current, tOid, 'plusOnePlusOne', effect.amount ?? 3, controller);
      current = addTypeChange(current, sourceOid, tOid, ['creature'], ['Elemental'], 'permanent');
      current = setBasePt(current, sourceOid, [tOid], 0, 0, 'permanent');
      return grantKeywords(current, sourceOid, [tOid], ['haste'], 'permanent');
    }

    case 'castLookTopXPutOneHand': {
      const x = Math.max(1, spellMv);
      const lib = playerOf(current.state, controller).library;
      const top = lib.slice(0, x);
      const pick = top[0];
      if (pick === undefined) return current;
      current = withState(
        current,
        updatePlayer(current.state, controller, (seat) => ({
          ...seat,
          library: [...lib.slice(top.length), ...top.slice(1)],
        })),
      );
      return moveObject(current, pick, 'hand');
    }

    case 'castDealDamagePerGySameName': {
      const name = stackObj?.card.name;
      if (name === undefined) return current;
      let count = 0;
      for (const p of [controller, opp] as const) {
        for (const oid of playerOf(current.state, p).graveyard) {
          if (tryObject(current.state, oid)?.card.name === name) count += 1;
        }
      }
      const victim = ctx.triggeringPlayer ?? controller;
      return count > 0
        ? applyDamage(current, [
            noncombatDamage(sourceOid, controller, { kind: 'player', player: victim }, count * 2),
          ])
        : current;
    }

    case 'castCreateSquirrelsPerGySameName':
    case 'castDestroyReflectionsCreateToken':
    case 'castNonOwnedCreatesTreasure':
    case 'castGrantTapDealPowerUntilEot':
    case 'castCreatureEntersAdditionalCounter':
    case 'castExileResolvingReturnEndStep':
    case 'castExileResolvingWithCounters':
    case 'castCounterUnlessPaysMv':
    case 'castPayManaDrawEndStep':
    case 'castOtherInstantSorceryFromGy':
      return current;

    case 'castFightOrDealPowerDamageTarget': {
      if (tOid === undefined || tryObject(current.state, tOid)?.zone !== 'battlefield') return current;
      const p = Math.max(0, powerOf(current.state, sourceOid));
      return p > 0
        ? applyDamage(current, [noncombatDamage(sourceOid, controller, { kind: 'permanent', oid: tOid }, p)])
        : current;
    }

    case 'castPumpSelfAndRetargetSpell': {
      const amt = effect.amount ?? 2;
      return tryObject(current.state, sourceOid)?.zone === 'battlefield'
        ? addPtMod(current, sourceOid, [sourceOid], amt, amt, 'endOfTurn')
        : current;
    }

    case 'castGainControlSingleTargetUntilEot': {
      const targetOid = tOid ?? ctx.triggeringCreature;
      if (targetOid === undefined || tryObject(current.state, targetOid)?.zone !== 'battlefield')
        return current;
      current = addControlChange(current, sourceOid, targetOid, controller, 'endOfTurn');
      if (current.state.turn.active === controller) {
        current = untapObject(current, targetOid);
        current = grantKeywords(current, sourceOid, [targetOid], ['haste'], 'endOfTurn');
      }
      return current;
    }

    case 'castDrawAndCounterOnSelf': {
      current = drawCards(current, controller, 1);
      if (tryObject(current.state, sourceOid)?.zone === 'battlefield') {
        current = placeCounters(current, sourceOid, 'plusOnePlusOne', 1, controller);
      }
      return current;
    }

    case 'castExileTopPlayThisTurn': {
      const top = playerOf(current.state, controller).library[0];
      if (top === undefined) return current;
      current = moveObject(current, top, 'exile');
      return grantExileCastsThisTurn(current, controller, [top]);
    }

    case 'castExileOppTopFaceDownPlayAnyMana': {
      const victim = ctx.triggeringPlayer ?? opp;
      const top = playerOf(current.state, victim).library[0];
      if (top === undefined) return current;
      current = moveObject(current, top, 'exile');
      return grantExileCastsIndefinitely(current, controller, [top]);
    }

    case 'castOppExilesTopMayCastFree': {
      const victim = ctx.triggeringPlayer ?? opp;
      const top = playerOf(current.state, victim).library[0];
      if (top === undefined) return current;
      current = moveObject(current, top, 'exile');
      const obj = tryObject(current.state, top);
      if (obj !== undefined && !printedCardTypes(obj.card).includes('land')) {
        current = grantExileCastsThisTurn(current, controller, [top]);
      }
      return current;
    }

    case 'castDrawManaSpentDiscard': {
      const x = Math.max(1, spellMv);
      current = drawCards(current, controller, x);
      const discCount = effect.amount ?? 2;
      const toDiscard = playerOf(current.state, controller).hand.slice(0, discCount);
      if (toDiscard.length > 0) {
        current = discardFromHand(current, controller, toDiscard, null);
      }
      return current;
    }

    case 'castQuestCounterDrawDiscardUnless': {
      if (tryObject(current.state, sourceOid)?.zone === 'battlefield') {
        current = placeCounters(current, sourceOid, 'quest', 1, controller);
      }
      current = drawCards(current, controller, 1);
      const selfForQuest = tryObject(current.state, sourceOid);
      const q = selfForQuest !== undefined ? counterCount(selfForQuest.counters, 'quest') : 0;
      if (q < (effect.threshold ?? 3)) {
        const oid = playerOf(current.state, controller).hand[0];
        if (oid !== undefined) current = discardFromHand(current, controller, [oid], null);
      }
      return current;
    }

    case 'castOtherThanHandFreePermanentOrLand': {
      const cand = playerOf(current.state, controller).hand.find((oid) => {
        const obj = tryObject(current.state, oid);
        return obj !== undefined && printedCardTypes(obj.card).includes('land');
      });
      return cand !== undefined ? moveObject(current, cand, 'battlefield') : current;
    }

    case 'castBottomRevealFreeNonland': {
      const res = revealUntilCardToZone(
        current,
        controller,
        (obj) => !printedCardTypes(obj.card).includes('land'),
        'hand',
      );
      return res.trace;
    }

    case 'castMayTapOrUntapNonland': {
      if (tOid === undefined) return current;
      const obj = tryObject(current.state, tOid);
      if (obj?.zone !== 'battlefield') return current;
      return obj.tapped ? untapObject(current, tOid) : tapObject(current, tOid);
    }

    case 'castDealFixedDamageToOppOrPw': {
      const recipient: DamageInstance['recipient'] =
        tOid !== undefined ? { kind: 'permanent', oid: tOid } : { kind: 'player', player: tPlayer ?? opp };
      return applyDamage(current, [noncombatDamage(sourceOid, controller, recipient, effect.amount ?? 1)]);
    }
  }
}

function applyEntersAndDies(effect: EntersDiesEffect, ctx: ApplyContext43c): Trace {
  let current = ctx.trace;
  const { sourceOid, controller } = ctx;
  const opp = opponentOf(controller);
  const tOid = targetOidOf(ctx.target);
  const tPlayer = targetPlayerOf(ctx.target);
  const trigOid = ctx.triggeringCreature ?? ctx.referentOid ?? tOid;

  switch (effect.mode) {
    case 'entersCounterPerEnteredSubtypeThisTurn': {
      if (trigOid === undefined || tryObject(current.state, trigOid)?.zone !== 'battlefield') return current;
      const sub = effect.subtype ?? 'Zombie';
      const count = battlefieldObjects(current.state).filter(
        (obj) =>
          obj.oid !== trigOid &&
          controllerOf(current.state, obj.oid) === controller &&
          hasSubtype(current.state, obj.oid, sub),
      ).length;
      return count > 0 ? placeCounters(current, trigOid, 'plusOnePlusOne', count, controller) : current;
    }

    case 'entersPayManaCounterExtraForSubtype': {
      if (trigOid === undefined || tryObject(current.state, trigOid)?.zone !== 'battlefield') return current;
      const n = effect.subtype !== undefined && hasSubtype(current.state, trigOid, effect.subtype) ? 2 : 1;
      return placeCounters(current, trigOid, 'plusOnePlusOne', n, controller);
    }

    case 'entersCounterComparingPower': {
      if (trigOid === undefined || tryObject(current.state, trigOid)?.zone !== 'battlefield') return current;
      const enteringPower = powerOf(current.state, trigOid);
      const selfPower = powerOf(current.state, sourceOid);
      const recipient = enteringPower < selfPower ? trigOid : sourceOid;
      return tryObject(current.state, recipient)?.zone === 'battlefield'
        ? placeCounters(current, recipient, 'plusOnePlusOne', 1, controller)
        : current;
    }

    case 'entersCounterOnSelfIfGreaterPower': {
      if (trigOid === undefined || tryObject(current.state, sourceOid)?.zone !== 'battlefield')
        return current;
      if (powerOf(current.state, trigOid) > powerOf(current.state, sourceOid)) {
        return placeCounters(current, sourceOid, 'plusOnePlusOne', 1, controller);
      }
      return current;
    }

    case 'entersQuestCounterAndCreatureCounters': {
      if (tryObject(current.state, sourceOid)?.zone === 'battlefield') {
        current = placeCounters(current, sourceOid, 'quest', 1, controller);
      }
      const selfForQuest = tryObject(current.state, sourceOid);
      const q = selfForQuest !== undefined ? counterCount(selfForQuest.counters, 'quest') : 0;
      if (trigOid !== undefined && tryObject(current.state, trigOid)?.zone === 'battlefield') {
        current = placeCounters(
          current,
          trigOid,
          'plusOnePlusOne',
          q >= (effect.threshold ?? 5) ? 2 : 1,
          controller,
        );
      }
      return current;
    }

    case 'entersCounterOnSelfIfFromGraveyard':
      return tryObject(current.state, sourceOid)?.zone === 'battlefield'
        ? placeCounters(current, sourceOid, 'plusOnePlusOne', 1, controller)
        : current;

    case 'entersTapAndHoldWhileControlled': {
      if (tOid === undefined || tryObject(current.state, tOid)?.zone !== 'battlefield') return current;
      return tapObject(current, tOid);
    }

    case 'entersThreatenUntapHasteSubtype': {
      if (tOid === undefined || tryObject(current.state, tOid)?.zone !== 'battlefield') return current;
      current = addControlChange(current, sourceOid, tOid, controller, 'endOfTurn');
      current = untapObject(current, tOid);
      current = grantKeywords(current, sourceOid, [tOid], ['haste'], 'endOfTurn');
      return addTypeChange(current, sourceOid, tOid, [], [effect.subtype ?? 'Pirate'], 'endOfTurn');
    }

    case 'entersTeamGainsKeywordUntilEot': {
      const team = battlefieldObjects(current.state)
        .filter(
          (obj) =>
            controllerOf(current.state, obj.oid) === controller && isCreatureObject(current.state, obj.oid),
        )
        .map((obj) => obj.oid);
      return grantKeywords(current, sourceOid, team, [effect.keyword ?? 'lifelink'], 'endOfTurn');
    }

    case 'entersGainLifeAndAnimateAngel': {
      current = gainLife(current, controller, 1, false);
      if (
        tryObject(current.state, sourceOid)?.zone === 'battlefield' &&
        !isCreatureObject(current.state, sourceOid)
      ) {
        current = addTypeChange(current, sourceOid, sourceOid, ['creature'], ['Angel'], 'endOfTurn');
        current = setBasePt(current, sourceOid, [sourceOid], 3, 3, 'endOfTurn');
        current = grantKeywords(current, sourceOid, [sourceOid], ['flying'], 'endOfTurn');
      }
      return current;
    }

    case 'entersEachOpponentBlights': {
      const victimCreature = battlefieldObjects(current.state).find(
        (obj) => controllerOf(current.state, obj.oid) === opp && isCreatureObject(current.state, obj.oid),
      );
      return victimCreature !== undefined
        ? placeCounters(current, victimCreature.oid, 'minusOneMinusOne', effect.amount ?? 1, opp)
        : current;
    }

    case 'entersPumpAndTransformAtCount': {
      if (tOid !== undefined && tryObject(current.state, tOid)?.zone === 'battlefield') {
        current = addPtMod(
          current,
          sourceOid,
          [tOid],
          effect.powerDelta ?? 1,
          effect.toughnessDelta ?? 0,
          'endOfTurn',
        );
        current = grantKeywords(current, sourceOid, [tOid], ['haste'], 'endOfTurn');
      }
      const arts = battlefieldObjects(current.state).filter(
        (obj) =>
          controllerOf(current.state, obj.oid) === controller &&
          hasCardType(current.state, obj.oid, 'artifact'),
      ).length;
      if (arts >= (effect.threshold ?? 4) && canTransformPermanent(current.state, sourceOid)) {
        const obj = tryObject(current.state, sourceOid);
        const flipped = obj !== undefined ? flippedPermanent(obj) : null;
        if (flipped !== null) {
          current = withState(current, putObject(current.state, flipped));
          current = withState(current, refreshTransformStatics(current.state, sourceOid));
        }
      }
      return current;
    }

    case 'entersPumpAndDrawOnSecondResolution': {
      if (tOid !== undefined && tryObject(current.state, tOid)?.zone === 'battlefield') {
        current = addPtMod(
          current,
          sourceOid,
          [tOid],
          effect.powerDelta ?? 1,
          effect.toughnessDelta ?? 0,
          'endOfTurn',
        );
      }
      return current;
    }

    case 'entersGainLifeAndDrawOnSecondResolution':
      return gainLife(current, controller, effect.amount ?? 1, false);

    case 'entersExileSelfReturnEndStep': {
      if (tryObject(current.state, sourceOid)?.zone !== 'battlefield') return current;
      return moveObject(current, sourceOid, 'exile');
    }

    case 'entersLookTopShareTypeToHand': {
      const top = playerOf(current.state, controller).library[0];
      if (top === undefined || trigOid === undefined) return current;
      const topObj = tryObject(current.state, top);
      const trigObj = tryObject(current.state, trigOid);
      if (topObj === undefined || trigObj === undefined) return current;
      const trigTypes = new Set(printedCardTypes(trigObj.card));
      if (printedCardTypes(topObj.card).some((t) => trigTypes.has(t))) {
        current = moveObject(current, top, 'hand');
      }
      return current;
    }

    case 'entersMillAndTakeSubtypeOrLife': {
      const before = new Set(playerOf(current.state, controller).graveyard);
      current = millCards(current, controller, effect.amount ?? 3);
      if (effect.subtype !== undefined) {
        const hasSub = playerOf(current.state, controller).graveyard.some((oid) => {
          const obj = tryObject(current.state, oid);
          return obj !== undefined && 'subtypes' in obj.card && obj.card.subtypes.includes(effect.subtype!);
        });
        return hasSub ? gainLife(current, controller, effect.secondAmount ?? 2, false) : current;
      }
      const milledArt = playerOf(current.state, controller).graveyard.find((oid) => {
        if (before.has(oid)) return false;
        const obj = tryObject(current.state, oid);
        return obj !== undefined && printedCardTypes(obj.card).includes('artifact');
      });
      return milledArt !== undefined ? moveObject(current, milledArt, 'hand') : current;
    }

    case 'entersPutLandIfOpponentHasMoreLands': {
      const myLands = battlefieldObjects(current.state).filter(
        (obj) =>
          controllerOf(current.state, obj.oid) === controller && hasCardType(current.state, obj.oid, 'land'),
      ).length;
      const oppLands = battlefieldObjects(current.state).filter(
        (obj) => controllerOf(current.state, obj.oid) === opp && hasCardType(current.state, obj.oid, 'land'),
      ).length;
      if (oppLands <= myLands) return current;
      const handLand = playerOf(current.state, controller).hand.find((oid) => {
        const obj = tryObject(current.state, oid);
        return obj !== undefined && printedCardTypes(obj.card).includes('land');
      });
      return handLand !== undefined ? moveObject(current, handLand, 'battlefield') : current;
    }

    case 'entersOpponentBouncesLandIfSecond': {
      const oppLand = battlefieldObjects(current.state).find(
        (obj) => controllerOf(current.state, obj.oid) === opp && hasCardType(current.state, obj.oid, 'land'),
      );
      return oppLand !== undefined ? moveObject(current, oppLand.oid, 'hand') : current;
    }

    case 'entersPutPermanentLeqMvFromHand': {
      const mv = trigOid !== undefined ? cardManaValue(tryObject(current.state, trigOid)!.card) : 0;
      const handPerm = playerOf(current.state, controller).hand.find((oid) => {
        const obj = tryObject(current.state, oid);
        if (obj === undefined) return false;
        const types = printedCardTypes(obj.card);
        return types.some((t) => t !== 'instant' && t !== 'sorcery') && cardManaValue(obj.card) <= mv;
      });
      return handPerm !== undefined ? moveObject(current, handPerm, 'battlefield') : current;
    }

    case 'entersControllerDrawsIfGreatestPower': {
      if (trigOid === undefined || tryObject(current.state, trigOid)?.zone !== 'battlefield') return current;
      const p = powerOf(current.state, trigOid);
      const strictlyGreatest = battlefieldObjects(current.state).every(
        (obj) =>
          obj.oid === trigOid ||
          !isCreatureObject(current.state, obj.oid) ||
          powerOf(current.state, obj.oid) < p,
      );
      return strictlyGreatest ? drawCards(current, controllerOf(current.state, trigOid), 1) : current;
    }

    case 'entersCreateMyrIfUntapped':
    case 'entersPayManaCreateTokenCopy':
    case 'entersSelfCopiesEnteringSubtype':
    case 'entersEachPlayerFlipCoinSacrifice':
    case 'diesPayManaCopyDyingCreature':
    case 'diesCastTargetInstantFromGyExile':
    case 'diesCastSelfFromGy':
      return current;

    case 'entersPayManaEnteringDealsPowerDamage': {
      if (
        trigOid === undefined ||
        tOid === undefined ||
        tryObject(current.state, trigOid)?.zone !== 'battlefield' ||
        tryObject(current.state, tOid)?.zone !== 'battlefield'
      ) {
        return current;
      }
      const p = Math.max(0, powerOf(current.state, trigOid));
      return p > 0
        ? applyDamage(current, [noncombatDamage(trigOid, controller, { kind: 'permanent', oid: tOid }, p)])
        : current;
    }

    case 'entersControllerDebuffsTargetCreature': {
      if (tOid === undefined || tryObject(current.state, tOid)?.zone !== 'battlefield') return current;
      return addPtMod(
        current,
        sourceOid,
        [tOid],
        effect.powerDelta ?? -3,
        effect.toughnessDelta ?? -3,
        'endOfTurn',
      );
    }

    case 'entersExileUntilLeavesIfTwoOthers': {
      if (trigOid === undefined || tryObject(current.state, trigOid)?.zone !== 'battlefield') return current;
      const otherCreatures = battlefieldObjects(current.state).filter(
        (obj) => obj.oid !== trigOid && isCreatureObject(current.state, obj.oid),
      ).length;
      return otherCreatures >= 2 ? moveObject(current, trigOid, 'exile') : current;
    }

    case 'entersLookTopMvRevealUnsharedType': {
      const x = trigOid !== undefined ? cardManaValue(tryObject(current.state, trigOid)!.card) : 1;
      const lib = playerOf(current.state, controller).library;
      const top = lib.slice(0, Math.max(1, x));
      const controlledTypes = new Set(
        battlefieldObjects(current.state)
          .filter(
            (obj) =>
              controllerOf(current.state, obj.oid) === controller && isCreatureObject(current.state, obj.oid),
          )
          .flatMap((obj) => characteristicsOf(current.state, obj.oid).subtypes),
      );
      const hit = top.find((oid) => {
        const obj = tryObject(current.state, oid);
        if (obj === undefined || !printedCardTypes(obj.card).includes('creature')) return false;
        const subs = 'subtypes' in obj.card ? obj.card.subtypes : [];
        return !subs.some((s) => controlledTypes.has(s));
      });
      const rest = top.filter((oid) => oid !== hit);
      current = withState(
        current,
        updatePlayer(current.state, controller, (seat) => ({
          ...seat,
          library: [...lib.slice(top.length), ...rest],
        })),
      );
      if (hit !== undefined) current = moveObject(current, hit, 'hand');
      return current;
    }

    case 'entersReturnSubtypeFromGyToHand': {
      if (tOid === undefined || tryObject(current.state, tOid)?.zone !== 'graveyard') return current;
      return moveObject(current, tOid, 'hand');
    }

    case 'entersPayManaDrainTargetPlayer': {
      current = loseLife(current, tPlayer ?? opp, effect.amount ?? 1);
      return gainLife(current, controller, effect.secondAmount ?? effect.amount ?? 1, false);
    }

    case 'diesReturnCardToBattlefieldUnderYourControl':
    case 'diesReturnCardToBattlefieldEndStep':
    case 'diesReturnCardWithCounterFlyingSubtype':
    case 'diesPayManaReturnAsTreasureArtifact':
    case 'diesReturnFaceDownAndTurnFaceUp':
    case 'diesReturnToOwnerAndDraw':
    case 'diesReturnLandToBattlefield':
    case 'diesReturnCurseAttachedToYouEndStep': {
      const dyingOid = ctx.triggeringCreature ?? ctx.referentOid ?? tOid;
      if (dyingOid !== undefined && tryObject(current.state, dyingOid)?.zone === 'graveyard') {
        current = moveObject(current, dyingOid, 'battlefield');
        if (
          effect.mode === 'diesReturnCardToBattlefieldUnderYourControl' ||
          effect.mode === 'diesPayManaReturnAsTreasureArtifact'
        ) {
          current = addControlChange(current, sourceOid, dyingOid, controller, 'permanent');
        }
        if (effect.mode === 'diesPayManaReturnAsTreasureArtifact') {
          current = tapObject(current, dyingOid);
        }
        if (effect.mode === 'diesReturnCardWithCounterFlyingSubtype') {
          current = placeCounters(current, dyingOid, 'plusOnePlusOne', 1, controller);
          current = grantKeywords(current, sourceOid, [dyingOid], ['flying'], 'permanent');
          current = addTypeChange(current, sourceOid, dyingOid, [], [effect.subtype ?? 'Angel'], 'permanent');
        }
      }
      if (effect.mode === 'diesReturnToOwnerAndDraw') {
        current = drawCards(current, controller, 1);
      }
      return current;
    }

    case 'diesReturnGyLesserToughnessOrMv':
    case 'diesReturnGyCardLeqCounters': {
      if (tOid === undefined || tryObject(current.state, tOid)?.zone !== 'graveyard') return current;
      return moveObject(current, tOid, effect.destination === 'battlefield' ? 'battlefield' : 'hand');
    }

    case 'diesExileInstantOrSorceryPlayNextTurn': {
      const dyingOid = ctx.triggeringCreature ?? ctx.referentOid;
      if (dyingOid === undefined) return current;
      const obj = tryObject(current.state, dyingOid);
      if (obj === undefined || obj.zone !== 'graveyard') return current;
      const types = printedCardTypes(obj.card);
      if (types.includes('instant') || types.includes('sorcery')) {
        current = moveObject(current, dyingOid, 'exile');
        current = grantExileCastsThisTurn(current, controller, [dyingOid]);
      }
      return current;
    }

    case 'diesReturnSelfFromGyToHand': {
      if (tryObject(current.state, sourceOid)?.zone !== 'graveyard') return current;
      return moveObject(current, sourceOid, 'hand');
    }

    case 'diesReturnSelfFromGyTappedEndStep': {
      if (tryObject(current.state, sourceOid)?.zone !== 'graveyard') return current;
      current = moveObject(current, sourceOid, 'battlefield');
      return tapObject(current, sourceOid);
    }

    case 'diesRevealUntilCreature': {
      const dest = effect.destination === 'battlefield' ? 'battlefield' : 'hand';
      return revealUntilCardToZone(
        current,
        controller,
        (obj) => printedCardTypes(obj.card).includes('creature'),
        dest,
      ).trace;
    }

    case 'diesPayManaRevealTopSubtypeToBattlefield': {
      const top = playerOf(current.state, controller).library[0];
      if (top === undefined) return current;
      const obj = tryObject(current.state, top);
      if (
        obj !== undefined &&
        'subtypes' in obj.card &&
        obj.card.subtypes.includes(effect.subtype ?? 'Goblin') &&
        printedCardTypes(obj.card).some((t) => t !== 'instant' && t !== 'sorcery')
      ) {
        return moveObject(current, top, 'battlefield');
      }
      return moveObject(current, top, 'graveyard');
    }

    case 'diesDrainOrDamage': {
      const amt = effect.amount ?? 1;
      const gain = effect.secondAmount ?? amt;
      if (effect.target?.kind === 'targetOpponent') {
        current = applyDamage(current, [
          noncombatDamage(sourceOid, controller, { kind: 'player', player: tPlayer ?? opp }, amt),
        ]);
      } else {
        current = loseLife(current, opp, amt);
      }
      return gainLife(current, controller, gain, false);
    }

    case 'diesDrawAndCounterOnSelf': {
      current = drawCards(current, controller, 1);
      if (tryObject(current.state, sourceOid)?.zone === 'battlefield') {
        current = placeCounters(current, sourceOid, 'plusOnePlusOne', 1, controller);
      }
      return current;
    }

    case 'diesSearchBasicLandTapped': {
      return revealUntilCardToZone(
        current,
        controller,
        (obj) => obj.card.kind === 'land' && obj.card.supertypes.includes('basic'),
        'battlefield',
        true,
      ).trace;
    }

    case 'diesQuestCounterAndLoseLife': {
      if (tryObject(current.state, sourceOid)?.zone === 'battlefield') {
        current = placeCounters(current, sourceOid, 'quest', 1, controller);
      }
      const selfForQuest = tryObject(current.state, sourceOid);
      const q = selfForQuest !== undefined ? counterCount(selfForQuest.counters, 'quest') : 0;
      const loss = q >= (effect.threshold ?? 7) ? (effect.secondAmount ?? 2) : (effect.amount ?? 1);
      return loseLife(current, tPlayer ?? opp, loss);
    }

    case 'diesOwnerLosesLifeAndYouGainLife': {
      current = loseLife(current, opp, effect.amount ?? 2);
      return gainLife(current, controller, effect.secondAmount ?? 2, false);
    }

    case 'diesTapOrUntapSharedCreatureType': {
      const dyingObj = trigOid !== undefined ? tryObject(current.state, trigOid) : undefined;
      const subs = new Set(
        dyingObj !== undefined && 'subtypes' in dyingObj.card ? dyingObj.card.subtypes : [],
      );
      for (const obj of battlefieldObjects(current.state)) {
        if (
          isCreatureObject(current.state, obj.oid) &&
          !obj.tapped &&
          characteristicsOf(current.state, obj.oid).subtypes.some((s) => subs.has(s))
        ) {
          current = tapObject(current, obj.oid);
        }
      }
      return current;
    }

    case 'diesOpponentsSacrificeSharedCardType': {
      const dyingObj = trigOid !== undefined ? tryObject(current.state, trigOid) : undefined;
      const types = new Set(dyingObj !== undefined ? printedCardTypes(dyingObj.card) : ['creature']);
      const victim = battlefieldObjects(current.state).find(
        (obj) =>
          controllerOf(current.state, obj.oid) === opp &&
          printedCardTypes(obj.card).some((t) => types.has(t)),
      );
      return victim !== undefined ? sacrificePermanent(current, victim.oid, opp) : current;
    }

    case 'diesLoseLifePerCardType':
      return loseLife(current, opp, 1);

    case 'leavesWithoutDyingPayoff': {
      if (effect.target?.kind === 'targetCreatureYouControl') {
        if (tOid !== undefined && tryObject(current.state, tOid)?.zone === 'battlefield') {
          return placeCounters(current, tOid, 'plusOnePlusOne', 1, controller);
        }
        return current;
      }
      if (effect.amount !== undefined && effect.amount > 1) {
        return tryObject(current.state, sourceOid)?.zone === 'battlefield'
          ? placeCounters(current, sourceOid, 'plusOnePlusOne', effect.amount, controller)
          : current;
      }
      return drawCards(current, controller, 1);
    }

    case 'leavesGraveyardPayoff': {
      if (effect.amount !== undefined) {
        return tryObject(current.state, sourceOid)?.zone === 'battlefield'
          ? placeCounters(current, sourceOid, 'plusOnePlusOne', effect.amount, controller)
          : current;
      }
      return drawCards(current, controller, 1);
    }

    case 'leavesMoveCountersToSelf':
      return current;
  }
}

function applyInteractionAndState(effect: InteractionEffect, ctx: ApplyContext43c): Trace {
  let current = ctx.trace;
  const { sourceOid, controller } = ctx;
  const opp = opponentOf(controller);
  const tOid = targetOidOf(ctx.target);
  const tPlayer = targetPlayerOf(ctx.target);
  const trigOid = ctx.triggeringCreature ?? ctx.referentOid;

  switch (effect.mode) {
    case 'becomesTargetPutCounterOnOtherControlled': {
      if (tOid === undefined || tryObject(current.state, tOid)?.zone !== 'battlefield') return current;
      return placeCounters(current, tOid, 'plusOnePlusOne', 1, controller);
    }

    case 'becomesTargetReturnToHand': {
      const targetPerm = trigOid ?? tOid;
      if (targetPerm === undefined || tryObject(current.state, targetPerm)?.zone !== 'battlefield')
        return current;
      return moveObject(current, targetPerm, 'hand');
    }

    case 'becomesTargetCounterUnlessPayLife': {
      const victim = ctx.triggeringPlayer ?? opp;
      return loseLife(current, victim, effect.amount ?? 4);
    }

    case 'becomesTargetFightTargetCreature': {
      if (tOid === undefined) return current;
      return applyFight(current, sourceOid, tOid, controller);
    }

    case 'becomesTargetControllerSacrificesLand': {
      const victim = ctx.triggeringPlayer ?? opp;
      const land = battlefieldObjects(current.state).find(
        (obj) =>
          controllerOf(current.state, obj.oid) === victim && hasCardType(current.state, obj.oid, 'land'),
      );
      return land !== undefined ? sacrificePermanent(current, land.oid, victim) : current;
    }

    case 'becomesTargetPhaseOut':
      return current;

    case 'becomesTargetExilePlayableForTwo': {
      const perm = trigOid ?? tOid;
      if (perm === undefined || tryObject(current.state, perm)?.zone !== 'battlefield') return current;
      const owner = tryObject(current.state, perm)!.owner;
      current = moveObject(current, perm, 'exile');
      return grantExileCastsIndefinitely(current, owner, [perm]);
    }

    case 'countersPlacedDealThatMuchDamage': {
      const amt = effect.amount ?? 1;
      const recipient: DamageInstance['recipient'] =
        tOid !== undefined ? { kind: 'permanent', oid: tOid } : { kind: 'player', player: tPlayer ?? opp };
      return applyDamage(current, [noncombatDamage(sourceOid, controller, recipient, amt)]);
    }

    case 'countersPlacedDealFixedDamage':
      return applyDamage(current, [
        noncombatDamage(
          sourceOid,
          controller,
          { kind: 'player', player: tPlayer ?? opp },
          effect.amount ?? 2,
        ),
      ]);

    case 'countersPlacedPutCounterOnTargetOrSelf':
    case 'countersPlacedMirrorCountersOnSelf':
      return tryObject(current.state, sourceOid)?.zone === 'battlefield'
        ? placeCounters(current, sourceOid, 'plusOnePlusOne', 1, controller)
        : current;

    case 'countersPlacedGainThatMuchLife':
      return gainLife(current, controller, effect.amount ?? 1, false);

    case 'lifeGainPayManaTeamCountersTrample': {
      const team = battlefieldObjects(current.state)
        .filter(
          (obj) =>
            controllerOf(current.state, obj.oid) === controller && isCreatureObject(current.state, obj.oid),
        )
        .map((obj) => obj.oid);
      for (const oid of team) {
        current = placeCounters(current, oid, 'plusOnePlusOne', 1, controller);
      }
      return grantKeywords(current, sourceOid, team, ['trample'], 'endOfTurn');
    }

    case 'lifeGainPayManaPumpEqualLifeGained': {
      if (tOid === undefined || tryObject(current.state, tOid)?.zone !== 'battlefield') return current;
      const amt = effect.amount ?? 1;
      return addPtMod(current, sourceOid, [tOid], amt, amt, 'endOfTurn');
    }

    case 'lifeLossCounterAndDraw':
    case 'millDrawAndCounterOnSelf': {
      if (tryObject(current.state, sourceOid)?.zone === 'battlefield') {
        current = placeCounters(current, sourceOid, 'plusOnePlusOne', 1, controller);
      }
      return drawCards(current, controller, 1);
    }

    case 'playerLosesGameGainTurnStartLife':
      return gainLife(current, controller, effect.amount ?? 20, false);

    case 'millCountersOnUpToXTargets': {
      if (tOid !== undefined && tryObject(current.state, tOid)?.zone === 'battlefield') {
        return placeCounters(current, tOid, 'plusOnePlusOne', 1, controller);
      }
      return current;
    }

    case 'millReturnSelfFromGyToHand':
    case 'dilemmaPayManaReturnFromGyToHand': {
      if (tryObject(current.state, sourceOid)?.zone !== 'graveyard') return current;
      return moveObject(current, sourceOid, 'hand');
    }

    case 'millOrDiscardCountersOnSubtype': {
      const sub = effect.subtype ?? 'Advisor';
      for (const obj of battlefieldObjects(current.state)) {
        if (controllerOf(current.state, obj.oid) === controller && hasSubtype(current.state, obj.oid, sub)) {
          current = placeCounters(current, obj.oid, 'plusOnePlusOne', 1, controller);
        }
      }
      return current;
    }

    case 'discardExileCardPlayableThisTurn': {
      const gy = playerOf(current.state, controller).graveyard;
      const topGy = gy[gy.length - 1];
      if (topGy === undefined) return current;
      current = moveObject(current, topGy, 'exile');
      return grantExileCastsThisTurn(current, controller, [topGy]);
    }

    case 'discardExileLandReturnTappedEndStep': {
      const gyLand = playerOf(current.state, controller).graveyard.find((oid) => {
        const obj = tryObject(current.state, oid);
        return obj !== undefined && printedCardTypes(obj.card).includes('land');
      });
      if (gyLand === undefined) return current;
      current = moveObject(current, gyLand, 'battlefield');
      return tapObject(current, gyLand);
    }

    case 'discardGainLifeAndMayDraw': {
      current = gainLife(current, controller, effect.amount ?? 2, false);
      return drawCards(current, controller, 1);
    }

    case 'discardDebuffByDistinctGyMvs': {
      if (tOid === undefined || tryObject(current.state, tOid)?.zone !== 'battlefield') return current;
      const mvs = new Set(
        playerOf(current.state, controller).graveyard.map((oid) =>
          cardManaValue(tryObject(current.state, oid)!.card),
        ),
      );
      return mvs.size > 0
        ? addPtMod(current, sourceOid, [tOid], -mvs.size, 0, { untilNextTurnOf: controller })
        : current;
    }

    case 'discardBuffAndCombatDraw': {
      if (tOid === undefined || tryObject(current.state, tOid)?.zone !== 'battlefield') return current;
      return addPtMod(current, sourceOid, [tOid], effect.amount ?? 2, 0, 'endOfTurn');
    }

    case 'cycleBlinkTargetCreature': {
      if (tOid === undefined || tryObject(current.state, tOid)?.zone !== 'battlefield') return current;
      current = moveObject(current, tOid, 'exile');
      return moveObject(current, tOid, 'battlefield');
    }

    case 'cycleBecomeCopyTargetPermanent':
    case 'tapAddBonusCountersReplacement':
    case 'counterTriggeredAbilityUnlessPays':
    case 'investigateAdditionalTime':
    case 'crewCopyCrewingCreatureVehicle':
    case 'crewGrantCombatDamageDrawTwo':
    case 'scryCastTopCardFree':
      return current;

    case 'tapUntapPutCountersEqualPower': {
      const targetPerm = trigOid ?? sourceOid;
      if (tryObject(current.state, targetPerm)?.zone !== 'battlefield') return current;
      const p = Math.max(0, powerOf(current.state, targetPerm));
      return p > 0 ? placeCounters(current, targetPerm, 'plusOnePlusOne', p, controller) : current;
    }

    case 'tapMillPerSubtypeInGy': {
      const sub = effect.subtype ?? 'Lesson';
      const x = playerOf(current.state, controller).graveyard.filter((oid) => {
        const obj = tryObject(current.state, oid);
        return obj !== undefined && 'subtypes' in obj.card && obj.card.subtypes.includes(sub);
      }).length;
      return x > 0 ? millCards(current, tPlayer ?? opp, x) : current;
    }

    case 'tapPutLandBounceEndStep': {
      const handLand = playerOf(current.state, controller).hand.find((oid) => {
        const obj = tryObject(current.state, oid);
        return obj !== undefined && printedCardTypes(obj.card).includes('land');
      });
      return handLand !== undefined ? moveObject(current, handLand, 'battlefield') : current;
    }

    case 'tapDrawIfSubtypeEntered':
      return drawCards(current, controller, 1);

    case 'tapDealDamageToController': {
      const victim = ctx.triggeringPlayer ?? opp;
      return applyDamage(current, [
        noncombatDamage(sourceOid, controller, { kind: 'player', player: victim }, effect.amount ?? 1),
      ]);
    }

    case 'tapAllOpponentLands': {
      for (const obj of battlefieldObjects(current.state)) {
        if (
          controllerOf(current.state, obj.oid) === opp &&
          hasCardType(current.state, obj.oid, 'land') &&
          !obj.tapped
        ) {
          current = tapObject(current, obj.oid);
        }
      }
      return current;
    }

    case 'extraLandPlayDealDamageToYou': {
      if (current.state.turn.landsPlayed <= 1) return current;
      return applyDamage(current, [
        noncombatDamage(sourceOid, controller, { kind: 'player', player: controller }, effect.amount ?? 1),
      ]);
    }

    case 'landPlayDamageUnlessMinusCounter': {
      const victim = ctx.triggeringPlayer ?? opp;
      return applyDamage(current, [
        noncombatDamage(sourceOid, controller, { kind: 'player', player: victim }, effect.amount ?? 3),
      ]);
    }

    case 'sacAnimateSelfArtifactCreature': {
      if (tryObject(current.state, sourceOid)?.zone !== 'battlefield') return current;
      current = addTypeChange(
        current,
        sourceOid,
        sourceOid,
        ['artifact', 'creature'],
        [effect.subtype ?? 'Vampire'],
        'endOfTurn',
      );
      current = setBasePt(
        current,
        sourceOid,
        [sourceOid],
        effect.power ?? 3,
        effect.toughness ?? 3,
        'endOfTurn',
      );
      return grantKeywords(current, sourceOid, [sourceOid], ['haste'], 'endOfTurn');
    }

    case 'sacReturnLesserMvCreatureTapped': {
      if (tOid === undefined || tryObject(current.state, tOid)?.zone !== 'graveyard') return current;
      current = moveObject(current, tOid, 'battlefield');
      return tapObject(current, tOid);
    }

    case 'sacSearchBasicLandBottomSelf': {
      const res = revealUntilCardToZone(
        current,
        controller,
        (obj) => obj.card.kind === 'land' && obj.card.supertypes.includes('basic'),
        'battlefield',
        true,
      );
      current = res.trace;
      if (res.movedOid !== undefined && tryObject(current.state, sourceOid)?.zone === 'battlefield') {
        current = moveObject(current, sourceOid, 'library');
      }
      return current;
    }

    case 'sacExileTopMvPlayNextEndStep': {
      const count = Math.max(1, ctx.referentManaValue ?? 1);
      const victim = tPlayer ?? controller;
      const exiled: ObjectId[] = [];
      for (let i = 0; i < count; i += 1) {
        const top = playerOf(current.state, victim).library[0];
        if (top === undefined) break;
        current = moveObject(current, top, 'exile');
        exiled.push(top);
      }
      return exiled.length > 0 ? grantExileCastsThisTurn(current, controller, exiled) : current;
    }

    case 'scryPayLifeReturnSelfFromGy': {
      if (tryObject(current.state, sourceOid)?.zone !== 'graveyard') return current;
      current = loseLife(current, controller, effect.amount ?? 3);
      return moveObject(current, sourceOid, 'hand');
    }

    case 'scryExileSelfFromGy': {
      if (tryObject(current.state, sourceOid)?.zone !== 'graveyard') return current;
      const hasIsland = battlefieldObjects(current.state).some(
        (obj) =>
          controllerOf(current.state, obj.oid) === controller && hasSubtype(current.state, obj.oid, 'Island'),
      );
      return hasIsland ? moveObject(current, sourceOid, 'exile') : current;
    }

    case 'turnedFaceUpFightTarget': {
      if (trigOid === undefined || tOid === undefined) return current;
      return applyFight(current, trigOid, tOid, controller);
    }

    case 'dayNightPayManaReturnFromGyTapped': {
      if (tryObject(current.state, sourceOid)?.zone !== 'graveyard') return current;
      current = moveObject(current, sourceOid, 'battlefield');
      return tapObject(current, sourceOid);
    }

    case 'clashDrawAndFreeCastMvMax':
      return drawCards(current, controller, 1);

    case 'crimeCounterAndExileCopyGy': {
      if (tryObject(current.state, sourceOid)?.zone === 'battlefield') {
        current = placeCounters(current, sourceOid, 'plusOnePlusOne', 1, controller);
      }
      const gyCard =
        playerOf(current.state, opp).graveyard[0] ?? playerOf(current.state, controller).graveyard[0];
      return gyCard !== undefined ? moveObject(current, gyCard, 'exile') : current;
    }

    case 'crimeExileCopyGyLoseLife': {
      if (tOid === undefined || tryObject(current.state, tOid)?.zone !== 'graveyard') return current;
      current = moveObject(current, tOid, 'exile');
      current = grantExileCastsThisTurn(current, controller, [tOid]);
      return loseLife(current, controller, effect.amount ?? 2);
    }

    case 'ringTemptsPutKeywordCounter': {
      if (tryObject(current.state, sourceOid)?.zone !== 'battlefield') return current;
      return placeCounters(
        current,
        sourceOid,
        resolveCounterKind('lifelink', 'plusOnePlusOne'),
        1,
        controller,
      );
    }

    case 'blockGrantWitherUntilEot': {
      if (trigOid === undefined || tryObject(current.state, trigOid)?.zone !== 'battlefield') return current;
      return appendContinuous(current, {
        id: continuousEffectId(current.state.nextId),
        sourceOid,
        timestamp: current.state.nextId,
        duration: 'endOfTurn',
        affects: objectFilter({ oids: [trigOid] }),
        enabledWhile: null,
        kind: 'abilityChange',
        layer: '6',
        addKeywords: [],
        removeKeywords: [],
        addKeywordAbilities: [{ kind: 'wither' }],
        removeKeywordAbilities: [],
        addAbilities: [],
        prohibitActivation: false,
        removeAll: false,
      });
    }

    case 'blockPayManaFirstStrikeOrBlockers': {
      if (tryObject(current.state, sourceOid)?.zone !== 'battlefield') return current;
      return grantKeywords(current, sourceOid, [sourceOid], ['firstStrike'], 'endOfTurn');
    }

    case 'blockedDebuffHalfPower': {
      if (trigOid === undefined || tryObject(current.state, trigOid)?.zone !== 'battlefield') return current;
      const drop = Math.floor(Math.max(0, powerOf(current.state, trigOid)) / 2);
      return drop > 0 ? addPtMod(current, sourceOid, [trigOid], -drop, 0, 'endOfTurn') : current;
    }

    case 'crewAnimateOtherVehicle': {
      if (tOid === undefined || tryObject(current.state, tOid)?.zone !== 'battlefield') return current;
      return addTypeChange(current, sourceOid, tOid, ['artifact', 'creature'], [], 'endOfTurn');
    }

    case 'crewOrSaddleBuffAndTrample': {
      const targetVehicle = trigOid ?? tOid ?? sourceOid;
      if (tryObject(current.state, targetVehicle)?.zone !== 'battlefield') return current;
      current = addPtMod(current, sourceOid, [targetVehicle], effect.amount ?? 2, 0, 'endOfTurn');
      return grantKeywords(current, sourceOid, [targetVehicle], ['trample'], 'endOfTurn');
    }

    case 'saddleMillAndPumpByGyCreatures': {
      current = millCards(current, controller, effect.amount ?? 2);
      const count = playerOf(current.state, controller).graveyard.filter((oid) => {
        const obj = tryObject(current.state, oid);
        return obj !== undefined && printedCardTypes(obj.card).includes('creature');
      }).length;
      return count > 0 && tryObject(current.state, sourceOid)?.zone === 'battlefield'
        ? addPtMod(current, sourceOid, [sourceOid], count, count, 'endOfTurn')
        : current;
    }

    case 'voteScryOrLoseLife':
      return effect.may === true ? current : loseLife(current, opp, effect.amount ?? 2);
  }
}

export const pareto43cTriggerEventExecution: {
  readonly pareto43cTriggerAttackAction: EffectExecution<'pareto43cTriggerAttackAction'>;
  readonly pareto43cTriggerCastAction: EffectExecution<'pareto43cTriggerCastAction'>;
  readonly pareto43cTriggerEntersAndDies: EffectExecution<'pareto43cTriggerEntersAndDies'>;
  readonly pareto43cTriggerInteractionAndState: EffectExecution<'pareto43cTriggerInteractionAndState'>;
} = {
  pareto43cTriggerAttackAction: {
    recheck: 'untargeted',
    apply: applyAttackAction,
  },
  pareto43cTriggerCastAction: {
    recheck: 'untargeted',
    apply: applyCastAction,
  },
  pareto43cTriggerEntersAndDies: {
    recheck: 'untargeted',
    apply: applyEntersAndDies,
  },
  pareto43cTriggerInteractionAndState: {
    recheck: 'untargeted',
    apply: applyInteractionAndState,
  },
};
