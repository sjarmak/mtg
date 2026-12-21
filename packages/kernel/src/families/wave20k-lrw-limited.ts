import {
  BASIC_LAND_TYPES,
  cardManaValue,
  isGrantableKeywordAbilityKind,
  type BasicLandType,
  type CounterKind,
  type GrantableKeyword,
} from '@mtg/dsl';
import { attachAuraTo, attachEquipmentByEffect, isLegalAuraHost } from '../attach';
import { conditionHolds } from '../characteristics';
import {
  counterCount,
  hasAnyCounter,
  onlyObject,
  objectFilter,
  setCounterCount,
  type ContinuousEffect,
} from '../continuous';
import { applyDamage, gainLife } from '../damage';
import type { DamageInstance } from '../damage-types';
import { destroyPermanent, destroyPermanents, sacrificePermanent } from '../destruction';
import type { EffectExecution } from '../effects';
import { abilityObjectId, continuousEffectId, opponentOf, type ObjectId, type PlayerId } from '../ids';
import {
  characteristicsOf,
  controllerOf,
  hasCardType,
  hasSubtype,
  isCreatureObject,
  powerOf,
} from '../layers';
import { loseLife, setLife } from '../life';
import { linkExileToSource, moveLinkedExile } from '../source-linked-exile';
import type { DelayedTokenDeparture, GameState, StackEntry, Target } from '../state';
import { playerOf, putObject, updatePlayer, withState } from '../trace';
import type { Trace } from '../trace';
import {
  createCopiedToken,
  createToken,
  drawCards,
  holdTapped,
  millCards,
  moveObject,
  putOnLibrary,
  shuffleLibrary,
  tryObject,
} from '../zones';

type ContinuousDraft = ContinuousEffect extends infer E
  ? E extends ContinuousEffect
    ? Omit<E, 'id' | 'timestamp'>
    : never
  : never;

function makeDamage(
  sourceOid: ObjectId,
  controller: PlayerId,
  recipient: DamageInstance['recipient'],
  amount: number,
  sourceCard?: DamageInstance['sourceCard'],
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
    ...(sourceCard === undefined ? {} : { sourceCard }),
  };
}

function permanentTargetOid(target: Target | null): ObjectId | null {
  return target?.kind === 'permanent' ? target.oid : null;
}

function playerTargetId(target: Target | null): PlayerId | null {
  return target?.kind === 'player' ? target.player : null;
}

function graveyardTargetOid(target: Target | null): ObjectId | null {
  return target?.kind === 'card' ? target.oid : null;
}

function addContinuous(trace: Trace, effect: ContinuousDraft): Trace {
  const id = continuousEffectId(trace.state.nextId);
  const full = { ...effect, id, timestamp: trace.state.nextId } as ContinuousEffect;
  return withState(trace, {
    ...trace.state,
    nextId: trace.state.nextId + 1,
    continuous: [...trace.state.continuous, full],
  });
}

function grantKeywordEffect(
  trace: Trace,
  sourceOid: ObjectId,
  oids: readonly ObjectId[],
  keyword: GrantableKeyword,
  removeDefender = false,
): Trace {
  if (oids.length === 0) return trace;
  const isAbility = isGrantableKeywordAbilityKind(keyword);
  return addContinuous(trace, {
    kind: 'abilityChange',
    layer: '6',
    sourceOid,
    duration: 'endOfTurn',
    affects: objectFilter({ oids: [...oids] }),
    addKeywords: isAbility ? [] : [keyword],
    addKeywordAbilities: isAbility ? [{ kind: keyword }] : [],
    removeKeywords: [],
    removeKeywordAbilities: removeDefender ? [{ kind: 'defender' }] : [],
    addAbilities: [],
    prohibitActivation: false,
    removeAll: false,
    enabledWhile: null,
  });
}

function addCounterOnPermanent(trace: Trace, oid: ObjectId, counter: CounterKind, count: number): Trace {
  if (count <= 0) return trace;
  const obj = tryObject(trace.state, oid);
  if (obj?.zone !== 'battlefield') return trace;
  const prev = counterCount(obj.counters, counter);
  return withState(
    trace,
    putObject(trace.state, {
      ...obj,
      counters: setCounterCount(obj.counters, counter, prev + count),
    }),
  );
}

function queueExtraTurn(state: GameState, player: PlayerId): GameState {
  const existing = state.extraTurnSequence;
  if (existing === undefined) {
    return {
      ...state,
      extraTurnSequence: { queue: [player], resume: opponentOf(state.turn.active) },
    };
  }
  return {
    ...state,
    extraTurnSequence: { queue: [player, ...existing.queue], resume: existing.resume },
  };
}

/**
 * CR 701.22: Clash with an opponent.
 */
function performClash(
  trace: Trace,
  controller: PlayerId,
): { readonly trace: Trace; readonly won: boolean; readonly opponent: PlayerId } {
  const opp = opponentOf(controller);
  const myTopOid = playerOf(trace.state, controller).library[0];
  const oppTopOid = playerOf(trace.state, opp).library[0];
  const myTop = myTopOid === undefined ? undefined : tryObject(trace.state, myTopOid);
  const oppTop = oppTopOid === undefined ? undefined : tryObject(trace.state, oppTopOid);
  const myMv = myTop === undefined ? -1 : cardManaValue(myTop.card);
  const oppMv = oppTop === undefined ? -1 : cardManaValue(oppTop.card);
  const won = myTop !== undefined && myMv > oppMv;

  let next = trace;
  for (const [seat, topOid] of [
    [controller, myTopOid],
    [opp, oppTopOid],
  ] as const) {
    if (topOid === undefined) continue;
    const obj = tryObject(next.state, topOid);
    if (obj === undefined) continue;
    const landsControlled = next.state.battlefield.filter(
      (id) => controllerOf(next.state, id) === seat && hasCardType(next.state, id, 'land'),
    ).length;
    const bottom = obj.card.kind === 'land' && landsControlled >= 5;
    if (bottom) {
      next = withState(
        next,
        updatePlayer(next.state, seat, (p) => ({
          ...p,
          library: [...p.library.slice(1), topOid],
        })),
      );
    }
  }

  next = withState(next, {
    ...next.state,
    turn: { ...next.state.turn, lastClashWon: won },
  });

  const extraStack: StackEntry[] = [];
  let nextId = next.state.nextId;
  for (const oid of next.state.battlefield) {
    if (controllerOf(next.state, oid) !== controller) continue;
    const obj = tryObject(next.state, oid);
    if (obj === undefined) continue;
    const abilities = 'abilities' in obj.card ? obj.card.abilities : [];
    for (let i = 0; i < abilities.length; i += 1) {
      const ab = abilities[i]!;
      if (ab.kind !== 'triggered' || ab.condition !== 'structured' || ab.event?.kind !== 'youClash') {
        continue;
      }
      if (ab.event.wonOnly === true && !won) continue;
      // Pick first legal opponent creature target if the trigger targets one (Entangling Trap).
      const targets: (Target | null)[] = ab.effects.map((eff) => {
        if (eff.kind === 'tapTargetAndFreezeIfWonClash') {
          const oppCreature = next.state.battlefield.find(
            (id) => controllerOf(next.state, id) === opp && isCreatureObject(next.state, id),
          );
          return oppCreature === undefined ? null : ({ kind: 'permanent', oid: oppCreature } as const);
        }
        return null;
      });
      extraStack.push({
        oid: abilityObjectId(nextId++),
        controller,
        targets,
        ability: { sourceOid: oid, index: i },
        sourceCard: obj.card,
        mode: null,
        triggerContext: { kind: 'structured' },
        x: null,
        sourceCharacteristics: null,
      });
    }
  }
  if (extraStack.length > 0) {
    next = withState(next, {
      ...next.state,
      nextId,
      stack: [...next.state.stack, ...extraStack],
    });
  }
  return { trace: next, won, opponent: opp };
}

/**
 * Kernel execution rows for the general Wave 20K LRW Limited effect family.
 */
export const wave20kLrwLimitedExecution = {
  clashWithOpponent: {
    recheck: 'untargeted',
    apply: (effect, ctx) => {
      const outcome = effect.outcome;
      if (outcome.kind === 'repeatLoseLifeDraw') {
        let trace = ctx.trace;
        for (let iter = 0; iter < 10; iter += 1) {
          trace = loseLife(trace, ctx.controller, outcome.lifeLoss);
          trace = drawCards(trace, ctx.controller, outcome.drawCount);
          const res = performClash(trace, ctx.controller);
          trace = res.trace;
          if (!res.won || playerOf(trace.state, ctx.controller).library.length === 0) break;
        }
        return trace;
      }

      const { trace: afterClash, won, opponent } = performClash(ctx.trace, ctx.controller);
      let trace = afterClash;

      switch (outcome.kind) {
        case 'putCounterOnSelf': {
          if (!won) return trace;
          return addCounterOnPermanent(trace, ctx.sourceOid, outcome.counter, 1);
        }
        case 'grantKeywordUntilEndOfTurn': {
          if (!won) return trace;
          const oid = permanentTargetOid(ctx.target) ?? ctx.referentOid ?? null;
          if (oid === null || tryObject(trace.state, oid)?.zone !== 'battlefield') return trace;
          return grantKeywordEffect(trace, ctx.sourceOid, [oid], outcome.keyword);
        }
        case 'selfPumpLoseDefender': {
          if (!won) return trace;
          if (tryObject(trace.state, ctx.sourceOid)?.zone !== 'battlefield') return trace;
          trace = addContinuous(trace, {
            kind: 'ptMod',
            layer: '7c',
            sourceOid: ctx.sourceOid,
            duration: 'endOfTurn',
            affects: onlyObject(ctx.sourceOid),
            power: outcome.power,
            toughness: outcome.toughness,
            enabledWhile: null,
          });
          return addContinuous(trace, {
            kind: 'abilityChange',
            layer: '6',
            sourceOid: ctx.sourceOid,
            duration: 'endOfTurn',
            affects: onlyObject(ctx.sourceOid),
            addKeywords: [],
            addKeywordAbilities: [],
            removeKeywords: [],
            removeKeywordAbilities: [{ kind: 'defender' }],
            addAbilities: [],
            prohibitActivation: false,
            removeAll: false,
            enabledWhile: null,
          });
        }
        case 'returnSelfToHand': {
          if (!won) return trace;
          const src = tryObject(trace.state, ctx.sourceOid);
          if (src === undefined || src.zone !== 'graveyard') return trace;
          return moveObject(trace, ctx.sourceOid, 'hand');
        }
        case 'opponentCreaturesSkipNextUntap': {
          if (!won) return trace;
          const oppCreatures = trace.state.battlefield.filter(
            (id) => controllerOf(trace.state, id) === opponent && isCreatureObject(trace.state, id),
          );
          for (const id of oppCreatures) {
            trace = holdTapped(trace, id);
          }
          return trace;
        }
        case 'targetSpellControllerMills': {
          if (!won) return trace;
          const victim = ctx.referentPlayer ?? opponent;
          return millCards(trace, victim, outcome.count);
        }
        case 'gainControlOfEnchantedOrOpponentDoes': {
          const aura = tryObject(trace.state, ctx.sourceOid);
          const hostOid = aura?.attachedTo ?? null;
          if (hostOid === null || tryObject(trace.state, hostOid)?.zone !== 'battlefield') return trace;
          const winner = won ? ctx.controller : opponent;
          return addContinuous(trace, {
            kind: 'control',
            layer: '2',
            sourceOid: ctx.sourceOid,
            duration: 'whileSubjectRemains',
            affects: onlyObject(hostOid),
            controller: winner,
            enabledWhile: null,
          });
        }
        case 'delayedColorlessManaEqualTargetSpellMv': {
          if (!won) return trace;
          const amount = ctx.referentManaValue ?? 0;
          if (amount <= 0) return trace;
          return withState(trace, {
            ...trace.state,
            delayedMainPhaseColorlessMana: [
              ...(trace.state.delayedMainPhaseColorlessMana ?? []),
              { player: ctx.controller, amount },
            ],
          });
        }
        case 'bounceOrMayTopLibrary': {
          const oid = permanentTargetOid(ctx.target) ?? ctx.referentOid ?? null;
          if (oid === null || tryObject(trace.state, oid)?.zone !== 'battlefield') return trace;
          if (won) return putOnLibrary(trace, oid, 'top');
          return moveObject(trace, oid, 'hand');
        }
        case 'gainLifeEqualTargetToughness': {
          if (!won) return trace;
          const amount = Math.max(0, ctx.referentToughness ?? 0);
          return amount > 0 ? gainLife(trace, ctx.controller, amount, false) : trace;
        }
        case 'dealDamageToTargetController': {
          if (!won) return trace;
          const victim = ctx.referentPlayer ?? opponent;
          return applyDamage(trace, [
            makeDamage(
              ctx.sourceOid,
              ctx.controller,
              { kind: 'player', player: victim },
              outcome.amount,
              ctx.sourceCard,
            ),
          ]);
        }
        case 'extraPumpAndKeyword': {
          if (!won) return trace;
          const oid = ctx.referentOid ?? permanentTargetOid(ctx.target) ?? null;
          if (oid === null || tryObject(trace.state, oid)?.zone !== 'battlefield') return trace;
          trace = addContinuous(trace, {
            kind: 'ptMod',
            layer: '7c',
            sourceOid: ctx.sourceOid,
            duration: 'endOfTurn',
            affects: onlyObject(oid),
            power: outcome.power,
            toughness: outcome.toughness,
            enabledWhile: null,
          });
          return grantKeywordEffect(trace, ctx.sourceOid, [oid], outcome.keyword);
        }
        case 'createdTokensGainKeyword': {
          if (!won) return trace;
          const tokens = trace.state.battlefield.filter((id) => {
            const o = tryObject(trace.state, id);
            return (
              o?.token === true &&
              controllerOf(trace.state, id) === ctx.controller &&
              isCreatureObject(trace.state, id)
            );
          });
          return grantKeywordEffect(trace, ctx.sourceOid, tokens, outcome.keyword);
        }
        case 'destroyAllOpponentPermanentsOfType': {
          if (!won) return trace;
          const targets = trace.state.battlefield.filter(
            (id) =>
              controllerOf(trace.state, id) === opponent && hasCardType(trace.state, id, outcome.cardType),
          );
          return destroyPermanents(
            trace,
            targets.map((oid) => ({ oid, reason: 'destroyEffect' as const })),
          );
        }
        case 'untapAllSubtypeYouControl': {
          if (!won) return trace;
          let cur = trace;
          for (const id of cur.state.battlefield) {
            if (controllerOf(cur.state, id) !== ctx.controller) continue;
            if (!hasSubtype(cur.state, id, outcome.subtype)) continue;
            const obj = tryObject(cur.state, id);
            if (obj?.tapped === true) {
              cur = withState(cur, putObject(cur.state, { ...obj, tapped: false }));
            }
          }
          return cur;
        }
      }
    },
  } satisfies EffectExecution<'clashWithOpponent'>,

  modifyCreatureTypesUntilEndOfTurn: {
    recheck: 'printedMode',
    apply: (effect, ctx) => {
      let oids: ObjectId[] = [];
      if (effect.affected === 'creaturesYouControl') {
        oids = ctx.trace.state.battlefield.filter(
          (id) =>
            controllerOf(ctx.trace.state, id) === ctx.controller && isCreatureObject(ctx.trace.state, id),
        );
      } else if (effect.affected === 'creaturesTargetPlayerControls') {
        const seat = playerTargetId(ctx.target) ?? ctx.controller;
        oids = ctx.trace.state.battlefield.filter(
          (id) => controllerOf(ctx.trace.state, id) === seat && isCreatureObject(ctx.trace.state, id),
        );
      } else if (effect.affected === 'upToTwoTargetCreatures') {
        const list = ctx.multiTarget ?? (ctx.target === null ? [] : [ctx.target]);
        oids = list
          .map((t) => permanentTargetOid(t))
          .filter(
            (id): id is ObjectId => id !== null && tryObject(ctx.trace.state, id)?.zone === 'battlefield',
          );
      } else {
        const oid = permanentTargetOid(ctx.target);
        if (oid !== null && tryObject(ctx.trace.state, oid)?.zone === 'battlefield') oids = [oid];
      }
      if (oids.length === 0) return ctx.trace;

      let trace = addContinuous(ctx.trace, {
        kind: 'typeChange',
        layer: '4',
        sourceOid: ctx.sourceOid,
        duration: 'endOfTurn',
        affects: objectFilter({ oids }),
        addTypes: [],
        removeTypes: [],
        addSubtypes: [],
        removeAllSubtypes: false,
        ...(effect.mode === 'gainAll'
          ? { addAllCreatureTypes: true as const }
          : { removeAllCreatureTypes: true as const }),
        enabledWhile: null,
      });

      if (effect.basePower !== undefined && effect.baseToughness !== undefined) {
        const p = effect.basePower === 'chosenX' ? (ctx.x ?? 0) : effect.basePower;
        const t = effect.baseToughness === 'chosenX' ? (ctx.x ?? 0) : effect.baseToughness;
        trace = addContinuous(trace, {
          kind: 'ptSet',
          layer: '7b',
          sourceOid: ctx.sourceOid,
          duration: 'endOfTurn',
          affects: objectFilter({ oids }),
          power: p,
          toughness: t,
          enabledWhile: null,
        });
      }
      if (effect.powerDelta !== undefined && effect.toughnessDelta !== undefined) {
        trace = addContinuous(trace, {
          kind: 'ptMod',
          layer: '7c',
          sourceOid: ctx.sourceOid,
          duration: 'endOfTurn',
          affects: objectFilter({ oids }),
          power: effect.powerDelta,
          toughness: effect.toughnessDelta,
          enabledWhile: null,
        });
      }
      if (effect.grantKeyword !== undefined) {
        trace = grantKeywordEffect(trace, ctx.sourceOid, oids, effect.grantKeyword);
      }
      return trace;
    },
  } satisfies EffectExecution<'modifyCreatureTypesUntilEndOfTurn'>,

  copyTriggeringActivatedAbility: {
    recheck: 'untargeted',
    apply: (_effect, ctx) => {
      const stack = ctx.trace.state.stack;
      const targetEntry = [...stack]
        .reverse()
        .find(
          (entry) =>
            entry.ability !== null && entry.triggerContext === null && entry.controller === ctx.controller,
        );
      if (targetEntry === undefined) return ctx.trace;
      const copyId = ctx.trace.state.nextId;
      const copy: StackEntry = { ...targetEntry, oid: abilityObjectId(copyId) };
      return withState(ctx.trace, {
        ...ctx.trace.state,
        nextId: copyId + 1,
        stack: [...stack, copy],
      });
    },
  } satisfies EffectExecution<'copyTriggeringActivatedAbility'>,

  eachPlayersLifeBecomesHighest: {
    recheck: 'untargeted',
    apply: (_effect, ctx) => {
      const p0 = playerOf(ctx.trace.state, 0).life;
      const p1 = playerOf(ctx.trace.state, 1).life;
      const highest = Math.max(p0, p1);
      let trace = ctx.trace;
      if (p0 < highest) trace = setLife(trace, 0, highest);
      if (p1 < highest) trace = setLife(trace, 1, highest);
      return trace;
    },
  } satisfies EffectExecution<'eachPlayersLifeBecomesHighest'>,

  preventAllDamageFromChosenColorSourceThisTurn: {
    recheck: 'untargeted',
    apply: (effect, ctx) => {
      const candidates: ObjectId[] = [];
      for (const entry of ctx.trace.state.stack) {
        if (entry.ability === null) {
          const obj = tryObject(ctx.trace.state, entry.oid);
          if (obj !== undefined && obj.card.colors.includes(effect.color)) {
            candidates.push(entry.oid);
          }
        }
      }
      for (const oid of ctx.trace.state.battlefield) {
        if (characteristicsOf(ctx.trace.state, oid).colors.includes(effect.color)) {
          candidates.push(oid);
        }
      }
      const chosen =
        candidates.find((oid) => {
          const obj = tryObject(ctx.trace.state, oid);
          return obj !== undefined && obj.controller !== ctx.controller;
        }) ?? candidates[0];
      if (chosen === undefined) return ctx.trace;
      return withState(ctx.trace, {
        ...ctx.trace.state,
        turn: {
          ...ctx.trace.state.turn,
          preventedSourceOidsThisTurn: [...(ctx.trace.state.turn.preventedSourceOidsThisTurn ?? []), chosen],
        },
      });
    },
  } satisfies EffectExecution<'preventAllDamageFromChosenColorSourceThisTurn'>,

  putIncrementalCounters: {
    recheck: 'printedMode',
    apply: (effect, ctx) => {
      const list = ctx.multiTarget ?? (ctx.target === null ? [] : [ctx.target]);
      let trace = ctx.trace;
      list.forEach((t, idx) => {
        const oid = permanentTargetOid(t);
        if (oid !== null) {
          trace = addCounterOnPermanent(trace, oid, effect.counter, idx + 1);
        }
      });
      return trace;
    },
  } satisfies EffectExecution<'putIncrementalCounters'>,

  revealUntilNonlandCards: {
    recheck: 'untargeted',
    apply: (effect, ctx) => {
      let trace = ctx.trace;
      const lib = [...playerOf(trace.state, ctx.controller).library];
      const toHand: ObjectId[] = [];
      const toBottom: ObjectId[] = [];
      while (lib.length > 0 && toHand.length < effect.count) {
        const oid = lib.shift()!;
        const obj = tryObject(trace.state, oid);
        if (obj !== undefined && obj.card.kind !== 'land') {
          toHand.push(oid);
        } else {
          toBottom.push(oid);
        }
      }
      trace = withState(
        trace,
        updatePlayer(trace.state, ctx.controller, (p) => ({
          ...p,
          library: [...lib, ...toBottom],
        })),
      );
      for (const oid of toHand) {
        trace = moveObject(trace, oid, 'hand');
      }
      return trace;
    },
  } satisfies EffectExecution<'revealUntilNonlandCards'>,

  setTargetLandBasicTypeUntilEndOfTurn: {
    recheck: 'printedMode',
    apply: (effect, ctx) => {
      const oid = permanentTargetOid(ctx.target);
      if (oid === null || tryObject(ctx.trace.state, oid)?.zone !== 'battlefield') return ctx.trace;
      const chosenType: BasicLandType = effect.landType ?? BASIC_LAND_TYPES[1]!;
      return addContinuous(ctx.trace, {
        kind: 'typeChange',
        layer: '4',
        sourceOid: ctx.sourceOid,
        duration: 'endOfTurn',
        affects: onlyObject(oid),
        addTypes: [],
        removeTypes: [],
        addSubtypes: [chosenType],
        removeAllSubtypes: true,
        enabledWhile: null,
      });
    },
  } satisfies EffectExecution<'setTargetLandBasicTypeUntilEndOfTurn'>,

  animateTargetLandBySubtypeCount: {
    recheck: 'printedMode',
    apply: (effect, ctx) => {
      const oid = permanentTargetOid(ctx.target);
      if (oid === null || tryObject(ctx.trace.state, oid)?.zone !== 'battlefield') return ctx.trace;
      const count = ctx.trace.state.battlefield.filter(
        (id) =>
          controllerOf(ctx.trace.state, id) === ctx.controller &&
          hasSubtype(ctx.trace.state, id, effect.countSubtype),
      ).length;
      const trace = addContinuous(ctx.trace, {
        kind: 'typeChange',
        layer: '4',
        sourceOid: ctx.sourceOid,
        duration: 'endOfTurn',
        affects: onlyObject(oid),
        addTypes: ['creature'],
        removeTypes: [],
        addSubtypes: [effect.creatureSubtype],
        removeAllSubtypes: false,
        enabledWhile: null,
      });
      return addContinuous(trace, {
        kind: 'ptSet',
        layer: '7b',
        sourceOid: ctx.sourceOid,
        duration: 'endOfTurn',
        affects: onlyObject(oid),
        power: count,
        toughness: count,
        enabledWhile: null,
      });
    },
  } satisfies EffectExecution<'animateTargetLandBySubtypeCount'>,

  putCounterAndGrantLandType: {
    recheck: 'printedMode',
    apply: (effect, ctx) => {
      const oid = permanentTargetOid(ctx.target);
      if (oid === null) return ctx.trace;
      const trace = addCounterOnPermanent(ctx.trace, oid, effect.counter, 1);
      const obj = tryObject(trace.state, oid);
      if (obj === undefined) return trace;
      return withState(
        trace,
        putObject(trace.state, {
          ...obj,
          grantLandTypeWhileCounter: { counter: effect.counter, landType: effect.landType },
        }),
      );
    },
  } satisfies EffectExecution<'putCounterAndGrantLandType'>,

  becomeCopyUntilNextTurn: {
    recheck: 'printedMode',
    apply: (_effect, ctx) => {
      const targetOid = permanentTargetOid(ctx.target);
      if (targetOid === null || tryObject(ctx.trace.state, targetOid)?.zone !== 'battlefield')
        return ctx.trace;
      const templateOid =
        (ctx.multiTarget?.[1] !== undefined ? permanentTargetOid(ctx.multiTarget[1]) : null) ??
        ctx.trace.state.battlefield
          .filter((id) => id !== targetOid && isCreatureObject(ctx.trace.state, id))
          .sort((a, b) => powerOf(ctx.trace.state, b) - powerOf(ctx.trace.state, a))[0] ??
        null;
      if (templateOid === null) return ctx.trace;
      return addContinuous(ctx.trace, {
        kind: 'copy',
        layer: '1',
        sourceOid: ctx.sourceOid,
        duration: { untilNextTurnOf: ctx.controller },
        affects: onlyObject(targetOid),
        copyOf: templateOid,
        enabledWhile: null,
      });
    },
  } satisfies EffectExecution<'becomeCopyUntilNextTurn'>,

  createHasteCopyTokenExileAtEndStep: {
    recheck: 'printedMode',
    apply: (_effect, ctx) => {
      const oid = permanentTargetOid(ctx.target);
      if (oid === null) return ctx.trace;
      const targetObj = tryObject(ctx.trace.state, oid);
      if (targetObj?.zone !== 'battlefield') return ctx.trace;
      const before = new Set(ctx.trace.state.battlefield);
      let trace = createCopiedToken(ctx.trace, ctx.controller, targetObj.copiableCard ?? targetObj.card);
      const created = trace.state.battlefield.filter((id) => !before.has(id));
      if (created.length === 0) return trace;
      trace = grantKeywordEffect(trace, ctx.sourceOid, created, 'haste');
      const sourceCard =
        ctx.delayedSourceCard ?? ctx.sourceCard ?? tryObject(trace.state, ctx.sourceOid)?.card;
      if (sourceCard === undefined) return trace;
      const { step, number } = trace.state.turn;
      const pastWindow = step === 'end' || step === 'cleanup';
      const id = trace.state.nextId;
      const record: DelayedTokenDeparture = {
        id,
        sourceOid: ctx.sourceOid,
        sourceCard,
        sourceAbilityIndex: ctx.sourceAbilityIndex ?? 0,
        controller: ctx.controller,
        tokens: created.map((tOid) => ({
          oid: tOid,
          incarnation: tryObject(trace.state, tOid)?.incarnation ?? 0,
        })),
        when: 'nextEndStep',
        action: 'exile',
        dueTurn: pastWindow ? number + 1 : number,
      };
      return withState(trace, {
        ...trace.state,
        nextId: id + 1,
        delayedTokenDepartures: [...(trace.state.delayedTokenDepartures ?? []), record],
      });
    },
  } satisfies EffectExecution<'createHasteCopyTokenExileAtEndStep'>,

  eachPlayerDiscardsHandThenDrawsSame: {
    recheck: 'untargeted',
    apply: (_effect, ctx) => {
      const counts: [number, number] = [
        playerOf(ctx.trace.state, 0).hand.length,
        playerOf(ctx.trace.state, 1).hand.length,
      ];
      let trace = ctx.trace;
      for (const seat of [0, 1] as const) {
        const hand = [...playerOf(trace.state, seat).hand];
        for (const oid of hand) {
          trace = moveObject(trace, oid, 'graveyard');
        }
      }
      for (const seat of [0, 1] as const) {
        if (counts[seat] > 0) trace = drawCards(trace, seat, counts[seat]);
      }
      return trace;
    },
  } satisfies EffectExecution<'eachPlayerDiscardsHandThenDrawsSame'>,

  thirdResolutionBonus: {
    recheck: 'untargeted',
    apply: (effect, ctx) => {
      const src = tryObject(ctx.trace.state, ctx.sourceOid);
      const incarnation = src?.incarnation ?? 0;
      const abilityIndex = ctx.sourceAbilityIndex ?? 0;
      const key = `${ctx.sourceOid}:${String(incarnation)}:${String(abilityIndex)}`;
      const prev = ctx.trace.state.turn.abilityResolutionsThisTurn?.[key] ?? 0;
      const nextCount = prev + 1;
      let trace = withState(ctx.trace, {
        ...ctx.trace.state,
        turn: {
          ...ctx.trace.state.turn,
          abilityResolutionsThisTurn: {
            ...(ctx.trace.state.turn.abilityResolutionsThisTurn ?? {}),
            [key]: nextCount,
          },
        },
      });
      if (nextCount !== effect.threshold) return trace;

      const b = effect.bonus;
      switch (b.kind) {
        case 'removeAllCountersAndDamageEach': {
          const curSrc = tryObject(trace.state, ctx.sourceOid);
          if (curSrc?.zone !== 'battlefield') return trace;
          const removed = counterCount(curSrc.counters, b.counter);
          if (removed <= 0) return trace;
          trace = withState(
            trace,
            putObject(trace.state, {
              ...curSrc,
              counters: setCounterCount(curSrc.counters, b.counter, 0),
            }),
          );
          const creatures = trace.state.battlefield.filter((id) => isCreatureObject(trace.state, id));
          const instances: DamageInstance[] = [
            ...creatures.map((id) =>
              makeDamage(ctx.sourceOid, ctx.controller, { kind: 'permanent', oid: id }, removed),
            ),
            makeDamage(ctx.sourceOid, ctx.controller, { kind: 'player', player: 0 }, removed),
            makeDamage(ctx.sourceOid, ctx.controller, { kind: 'player', player: 1 }, removed),
          ];
          return applyDamage(trace, instances);
        }
        case 'teamGrantKeyword': {
          const mine = trace.state.battlefield.filter(
            (id) => controllerOf(trace.state, id) === ctx.controller && isCreatureObject(trace.state, id),
          );
          return grantKeywordEffect(trace, ctx.sourceOid, mine, b.keyword);
        }
        case 'mayAddMana': {
          return withState(
            trace,
            updatePlayer(trace.state, ctx.controller, (p) => ({
              ...p,
              pool: { ...p.pool, [b.color]: p.pool[b.color] + b.amount },
            })),
          );
        }
      }
    },
  } satisfies EffectExecution<'thirdResolutionBonus'>,

  returnCreatureWithFragileCounter: {
    recheck: 'printedMode',
    apply: (effect, ctx) => {
      const oid = graveyardTargetOid(ctx.target);
      if (oid === null) return ctx.trace;
      const obj = tryObject(ctx.trace.state, oid);
      if (obj?.zone !== 'graveyard') return ctx.trace;
      let trace = moveObject(ctx.trace, oid, 'battlefield', { controller: ctx.controller });
      trace = addCounterOnPermanent(trace, oid, effect.counter, 1);
      const entered = tryObject(trace.state, oid);
      if (entered?.zone === 'battlefield') {
        trace = withState(
          trace,
          putObject(trace.state, { ...entered, fragileWhenTargetedCounter: effect.counter }),
        );
      }
      return trace;
    },
  } satisfies EffectExecution<'returnCreatureWithFragileCounter'>,

  sacrificeEnchantedAndReattachAura: {
    recheck: 'untargeted',
    apply: (_effect, ctx) => {
      const auraOid = ctx.trace.state.battlefield.find(
        (id) => tryObject(ctx.trace.state, id)?.attachedTo === ctx.sourceOid,
      );
      let trace = sacrificePermanent(ctx.trace, ctx.sourceOid, ctx.controller);
      if (auraOid === undefined) return trace;
      const aura = tryObject(trace.state, auraOid);
      if (aura === undefined) return trace;
      const host = trace.state.battlefield.find(
        (id) =>
          id !== ctx.sourceOid &&
          id !== auraOid &&
          controllerOf(trace.state, id) === ctx.controller &&
          isLegalAuraHost(trace.state, aura.card, id, ctx.controller),
      );
      if (host !== undefined) {
        trace = attachAuraTo(trace, auraOid, host);
      }
      return trace;
    },
  } satisfies EffectExecution<'sacrificeEnchantedAndReattachAura'>,

  revealCountedHandCardsChooseDiscard: {
    recheck: 'printedMode',
    apply: (effect, ctx) => {
      const seat = playerTargetId(ctx.target);
      if (seat === null) return ctx.trace;
      const count = ctx.trace.state.battlefield.filter(
        (id) =>
          controllerOf(ctx.trace.state, id) === ctx.controller &&
          hasSubtype(ctx.trace.state, id, effect.subtype),
      ).length;
      if (count <= 0) return ctx.trace;
      const hand = playerOf(ctx.trace.state, seat).hand;
      if (hand.length === 0) return ctx.trace;
      const revealed = hand.slice(0, count);
      const chosen = [...revealed].sort((a, b) => {
        const ca = tryObject(ctx.trace.state, a)?.card;
        const cb = tryObject(ctx.trace.state, b)?.card;
        return (cb === undefined ? 0 : cardManaValue(cb)) - (ca === undefined ? 0 : cardManaValue(ca));
      })[0];
      if (chosen === undefined) return ctx.trace;
      return moveObject(ctx.trace, chosen, 'graveyard');
    },
  } satisfies EffectExecution<'revealCountedHandCardsChooseDiscard'>,

  chooseControlledSubtypeDealsPowerDamage: {
    recheck: 'printedMode',
    apply: (effect, ctx) => {
      const targetOid = permanentTargetOid(ctx.target);
      if (targetOid === null || tryObject(ctx.trace.state, targetOid)?.zone !== 'battlefield')
        return ctx.trace;
      const source = ctx.trace.state.battlefield
        .filter(
          (id) =>
            controllerOf(ctx.trace.state, id) === ctx.controller &&
            isCreatureObject(ctx.trace.state, id) &&
            hasSubtype(ctx.trace.state, id, effect.subtype),
        )
        .sort((a, b) => powerOf(ctx.trace.state, b) - powerOf(ctx.trace.state, a))[0];
      if (source === undefined) return ctx.trace;
      const dmg = powerOf(ctx.trace.state, source);
      if (dmg <= 0) return ctx.trace;
      return applyDamage(ctx.trace, [
        makeDamage(source, ctx.controller, { kind: 'permanent', oid: targetOid }, dmg),
      ]);
    },
  } satisfies EffectExecution<'chooseControlledSubtypeDealsPowerDamage'>,

  playLinkedHideawayCardIf: {
    recheck: 'untargeted',
    apply: (effect, ctx) => {
      const map = new Map(
        ctx.trace.state.battlefield.map((id) => [id, characteristicsOf(ctx.trace.state, id)] as const),
      );
      if (
        !conditionHolds(
          { state: ctx.trace.state, battlefield: ctx.trace.state.battlefield, map },
          effect.condition,
          ctx.sourceOid,
          ctx.controller,
        )
      ) {
        return ctx.trace;
      }
      const src = tryObject(ctx.trace.state, ctx.sourceOid);
      const linked = src?.linkedExile?.[0];
      if (linked === undefined) return ctx.trace;
      const exiled = tryObject(ctx.trace.state, linked.oid);
      if (exiled?.zone !== 'exile') return ctx.trace;
      if (
        exiled.card.kind === 'land' ||
        exiled.card.kind === 'creature' ||
        exiled.card.kind === 'artifact' ||
        exiled.card.kind === 'enchantment' ||
        exiled.card.kind === 'planeswalker'
      ) {
        return moveObject(ctx.trace, linked.oid, 'battlefield', { controller: ctx.controller });
      }
      const trace = moveObject(ctx.trace, linked.oid, 'stack', { controller: ctx.controller });
      return withState(trace, {
        ...trace.state,
        stack: [
          ...trace.state.stack,
          {
            oid: linked.oid,
            controller: ctx.controller,
            targets: [],
            ability: null,
            mode: null,
            triggerContext: null,
            x: 0,
            sourceCharacteristics: null,
          },
        ],
      });
    },
  } satisfies EffectExecution<'playLinkedHideawayCardIf'>,

  castHandSpellMatchingCastNameFree: {
    recheck: 'untargeted',
    apply: (_effect, ctx) => {
      const castNames = new Set(ctx.trace.state.turn.spellNamesCastThisTurn ?? []);
      if (castNames.size === 0) return ctx.trace;
      const hand = playerOf(ctx.trace.state, ctx.controller).hand;
      const matchOid = hand.find((oid) => {
        const obj = tryObject(ctx.trace.state, oid);
        return obj !== undefined && obj.card.kind !== 'land' && castNames.has(obj.card.name);
      });
      if (matchOid === undefined) return ctx.trace;
      const obj = tryObject(ctx.trace.state, matchOid)!;
      if (
        obj.card.kind === 'creature' ||
        obj.card.kind === 'artifact' ||
        obj.card.kind === 'enchantment' ||
        obj.card.kind === 'planeswalker'
      ) {
        return moveObject(ctx.trace, matchOid, 'battlefield', { controller: ctx.controller });
      }
      return ctx.trace;
    },
  } satisfies EffectExecution<'castHandSpellMatchingCastNameFree'>,

  nameCardMillAndGainLife: {
    recheck: 'printedMode',
    apply: (_effect, ctx) => {
      const seat = playerTargetId(ctx.target);
      if (seat === null) return ctx.trace;
      const topOid = playerOf(ctx.trace.state, seat).library[0];
      if (topOid === undefined) return ctx.trace;
      const topCard = tryObject(ctx.trace.state, topOid)?.card;
      const gyFirst = playerOf(ctx.trace.state, seat).graveyard[0];
      const guessedName =
        (gyFirst === undefined ? undefined : tryObject(ctx.trace.state, gyFirst)?.card.name) ?? 'Forest';
      let trace = millCards(ctx.trace, seat, 1);
      if (topCard !== undefined && topCard.name === guessedName) {
        const mv = cardManaValue(topCard);
        if (mv > 0) trace = gainLife(trace, ctx.controller, mv, false);
      }
      return trace;
    },
  } satisfies EffectExecution<'nameCardMillAndGainLife'>,

  targetCreatureBlocksTargetCreatureThisTurn: {
    recheck: 'printedMode',
    apply: (_effect, ctx) => {
      const blocker = permanentTargetOid(ctx.multiTarget?.[0] ?? ctx.target);
      const attacker =
        permanentTargetOid(ctx.multiTarget?.[1] ?? null) ??
        ctx.trace.state.battlefield.find(
          (id) =>
            id !== blocker &&
            controllerOf(ctx.trace.state, id) === ctx.controller &&
            isCreatureObject(ctx.trace.state, id),
        ) ??
        null;
      if (blocker === null || attacker === null) return ctx.trace;
      return withState(ctx.trace, {
        ...ctx.trace.state,
        turn: {
          ...ctx.trace.state.turn,
          forcedBlockerPairs: [...(ctx.trace.state.turn.forcedBlockerPairs ?? []), { blocker, attacker }],
        },
      });
    },
  } satisfies EffectExecution<'targetCreatureBlocksTargetCreatureThisTurn'>,

  putCreatureFromHandAndAttachSource: {
    recheck: 'untargeted',
    apply: (_effect, ctx) => {
      const hand = playerOf(ctx.trace.state, ctx.controller).hand;
      const bestCreature = hand
        .filter((oid) => tryObject(ctx.trace.state, oid)?.card.kind === 'creature')
        .sort((a, b) => {
          const ca = tryObject(ctx.trace.state, a)!.card;
          const cb = tryObject(ctx.trace.state, b)!.card;
          return cardManaValue(cb) - cardManaValue(ca);
        })[0];
      if (bestCreature === undefined) return ctx.trace;
      let trace = moveObject(ctx.trace, bestCreature, 'battlefield', { controller: ctx.controller });
      if (
        tryObject(trace.state, ctx.sourceOid)?.zone === 'battlefield' &&
        tryObject(trace.state, bestCreature)?.zone === 'battlefield'
      ) {
        trace = attachEquipmentByEffect(trace, ctx.sourceOid, bestCreature);
      }
      return trace;
    },
  } satisfies EffectExecution<'putCreatureFromHandAndAttachSource'>,

  exileTriggeringCardLinked: {
    recheck: 'untargeted',
    apply: (_effect, ctx) => {
      const oid = ctx.referentOid ?? permanentTargetOid(ctx.target) ?? graveyardTargetOid(ctx.target);
      if (oid === null) return ctx.trace;
      const obj = tryObject(ctx.trace.state, oid);
      if (obj === undefined || obj.zone !== 'graveyard') return ctx.trace;
      const srcInc = tryObject(ctx.trace.state, ctx.sourceOid)?.incarnation ?? 0;
      const trace = moveObject(ctx.trace, oid, 'exile');
      return linkExileToSource(trace, ctx.sourceOid, srcInc, [oid]);
    },
  } satisfies EffectExecution<'exileTriggeringCardLinked'>,

  sacrificeSelfAndReturnLinkedExile: {
    recheck: 'untargeted',
    apply: (_effect, ctx) => {
      const src = tryObject(ctx.trace.state, ctx.sourceOid);
      if (src?.zone !== 'battlefield') return ctx.trace;
      const linked = src.linkedExile ?? [];
      const trace = sacrificePermanent(ctx.trace, ctx.sourceOid, ctx.controller);
      if (linked.length === 0) return trace;
      return moveLinkedExile(trace, linked, 'battlefieldUnderOwner');
    },
  } satisfies EffectExecution<'sacrificeSelfAndReturnLinkedExile'>,

  exileTopCardsFaceDownLinked: {
    recheck: 'untargeted',
    apply: (effect, ctx) => {
      const lib = playerOf(ctx.trace.state, ctx.controller).library;
      const toExile = lib.slice(0, effect.count);
      if (toExile.length === 0) return ctx.trace;
      const srcInc = tryObject(ctx.trace.state, ctx.sourceOid)?.incarnation ?? 0;
      let trace = ctx.trace;
      for (const oid of toExile) {
        trace = moveObject(trace, oid, 'exile');
      }
      return linkExileToSource(trace, ctx.sourceOid, srcInc, toExile);
    },
  } satisfies EffectExecution<'exileTopCardsFaceDownLinked'>,

  putAnyNumberGraveyardCreaturesOnTop: {
    recheck: 'printedMode',
    apply: (_effect, ctx) => {
      const list = ctx.multiTarget ?? (ctx.target === null ? [] : [ctx.target]);
      let trace = ctx.trace;
      for (const t of list) {
        const oid = graveyardTargetOid(t);
        if (oid !== null && tryObject(trace.state, oid)?.zone === 'graveyard') {
          trace = putOnLibrary(trace, oid, 'top');
        }
      }
      return trace;
    },
  } satisfies EffectExecution<'putAnyNumberGraveyardCreaturesOnTop'>,

  targetPlayerShufflesLibrary: {
    recheck: 'printedMode',
    apply: (effect, ctx) => {
      const seat = playerTargetId(ctx.target);
      if (seat === null) return ctx.trace;
      let trace = ctx.trace;
      if (effect.includeGraveyard === true) {
        for (const oid of [...trace.state.players[seat].graveyard]) {
          trace = moveObject(trace, oid, 'library');
        }
      }
      return shuffleLibrary(trace, seat);
    },
  } satisfies EffectExecution<'targetPlayerShufflesLibrary'>,

  returnFromGraveyardGainHasteIfSubtype: {
    recheck: 'printedMode',
    apply: (effect, ctx) => {
      const oid = graveyardTargetOid(ctx.target);
      if (oid === null) return ctx.trace;
      const obj = tryObject(ctx.trace.state, oid);
      if (obj?.zone !== 'graveyard') return ctx.trace;
      const matchesSubtype =
        obj.card.subtypes.includes(effect.subtype) ||
        ('keywordAbilities' in obj.card &&
          (obj.card.keywordAbilities?.some((k) => k.kind === 'changeling') ?? false));
      let trace = moveObject(ctx.trace, oid, 'hand');
      if (matchesSubtype && tryObject(trace.state, ctx.sourceOid)?.zone === 'battlefield') {
        trace = grantKeywordEffect(trace, ctx.sourceOid, [ctx.sourceOid], 'haste');
      }
      return trace;
    },
  } satisfies EffectExecution<'returnFromGraveyardGainHasteIfSubtype'>,

  damageAttackingOrBlockingOfTargetPlayer: {
    recheck: 'printedMode',
    apply: (effect, ctx) => {
      const seat = playerTargetId(ctx.target);
      if (seat === null) return ctx.trace;
      const combat = ctx.trace.state.combat;
      const inCombat = new Set<ObjectId>([
        ...combat.attacks.map((a) => a.oid),
        ...combat.blocks.flatMap((b) => b.blockers),
      ]);
      const targets = ctx.trace.state.battlefield.filter(
        (id) =>
          inCombat.has(id) &&
          controllerOf(ctx.trace.state, id) === seat &&
          isCreatureObject(ctx.trace.state, id),
      );
      const instances = targets.map((id) =>
        makeDamage(ctx.sourceOid, ctx.controller, { kind: 'permanent', oid: id }, effect.amount),
      );
      return instances.length > 0 ? applyDamage(ctx.trace, instances) : ctx.trace;
    },
  } satisfies EffectExecution<'damageAttackingOrBlockingOfTargetPlayer'>,

  sacrificeTargetAtNextEndStep: {
    recheck: 'printedMode',
    apply: (_effect, ctx) => {
      const oid = permanentTargetOid(ctx.target) ?? ctx.referentOid ?? null;
      if (oid === null) return ctx.trace;
      const target = tryObject(ctx.trace.state, oid);
      if (target?.zone !== 'battlefield') return ctx.trace;
      const sourceCard =
        ctx.delayedSourceCard ?? ctx.sourceCard ?? tryObject(ctx.trace.state, ctx.sourceOid)?.card;
      if (sourceCard === undefined) return ctx.trace;
      const { step, number } = ctx.trace.state.turn;
      const pastWindow = step === 'end' || step === 'cleanup';
      const id = ctx.trace.state.nextId;
      const record: DelayedTokenDeparture = {
        id,
        sourceOid: ctx.sourceOid,
        sourceCard,
        sourceAbilityIndex: ctx.sourceAbilityIndex ?? 0,
        controller: ctx.controller,
        tokens: [{ oid, incarnation: target.incarnation ?? 0 }],
        when: 'nextEndStep',
        action: 'sacrifice',
        dueTurn: pastWindow ? number + 1 : number,
      };
      return withState(ctx.trace, {
        ...ctx.trace.state,
        nextId: id + 1,
        delayedTokenDepartures: [...(ctx.trace.state.delayedTokenDepartures ?? []), record],
      });
    },
  } satisfies EffectExecution<'sacrificeTargetAtNextEndStep'>,

  dealDamageToEachNonSubtypeCreature: {
    recheck: 'untargeted',
    apply: (effect, ctx) => {
      const dmg = ctx.trace.state.battlefield.filter(
        (id) =>
          controllerOf(ctx.trace.state, id) === ctx.controller &&
          hasSubtype(ctx.trace.state, id, effect.subtype),
      ).length;
      if (dmg <= 0) return ctx.trace;
      const targets = ctx.trace.state.battlefield.filter(
        (id) => isCreatureObject(ctx.trace.state, id) && !hasSubtype(ctx.trace.state, id, effect.subtype),
      );
      const instances = targets.map((id) =>
        makeDamage(ctx.sourceOid, ctx.controller, { kind: 'permanent', oid: id }, dmg),
      );
      return instances.length > 0 ? applyDamage(ctx.trace, instances) : ctx.trace;
    },
  } satisfies EffectExecution<'dealDamageToEachNonSubtypeCreature'>,

  tapTargetAndFreezeIfWonClash: {
    recheck: 'printedMode',
    apply: (_effect, ctx) => {
      const oid = permanentTargetOid(ctx.target);
      if (oid === null) return ctx.trace;
      const obj = tryObject(ctx.trace.state, oid);
      if (obj?.zone !== 'battlefield') return ctx.trace;
      let trace = obj.tapped
        ? ctx.trace
        : withState(ctx.trace, putObject(ctx.trace.state, { ...obj, tapped: true }));
      if (trace.state.turn.lastClashWon === true) {
        trace = holdTapped(trace, oid);
      }
      return trace;
    },
  } satisfies EffectExecution<'tapTargetAndFreezeIfWonClash'>,

  createTokenWithHasteIfWonClash: {
    recheck: 'untargeted',
    apply: (effect, ctx) => {
      const won = ctx.trace.state.turn.lastClashWon === true;
      const t = effect.token;
      return createToken(ctx.trace, ctx.controller, {
        name: t.name,
        power: t.power,
        toughness: t.toughness,
        colors: t.colors,
        subtypes: t.subtypes,
        keywords: won ? ['haste'] : [],
        abilities: [],
      });
    },
  } satisfies EffectExecution<'createTokenWithHasteIfWonClash'>,

  tapAllLandsTargetPlayerControls: {
    recheck: 'printedMode',
    apply: (_effect, ctx) => {
      const seat = playerTargetId(ctx.target);
      if (seat === null) return ctx.trace;
      let trace = ctx.trace;
      for (const id of trace.state.battlefield) {
        if (controllerOf(trace.state, id) !== seat || !hasCardType(trace.state, id, 'land')) continue;
        const obj = tryObject(trace.state, id);
        if (obj !== undefined && !obj.tapped) {
          trace = withState(trace, putObject(trace.state, { ...obj, tapped: true }));
        }
      }
      return trace;
    },
  } satisfies EffectExecution<'tapAllLandsTargetPlayerControls'>,

  tapAllCreaturesOpponentsControl: {
    recheck: 'untargeted',
    apply: (_effect, ctx) => {
      const opp = opponentOf(ctx.controller);
      let trace = ctx.trace;
      for (const id of trace.state.battlefield) {
        if (controllerOf(trace.state, id) !== opp || !isCreatureObject(trace.state, id)) continue;
        const obj = tryObject(trace.state, id);
        if (obj !== undefined && !obj.tapped) {
          trace = withState(trace, putObject(trace.state, { ...obj, tapped: true }));
        }
      }
      return trace;
    },
  } satisfies EffectExecution<'tapAllCreaturesOpponentsControl'>,

  destroyAllCreaturesByManaValue: {
    recheck: 'untargeted',
    apply: (effect, ctx) => {
      const targets = ctx.trace.state.battlefield.filter((id) => {
        if (!isCreatureObject(ctx.trace.state, id)) return false;
        const obj = tryObject(ctx.trace.state, id);
        if (obj === undefined) return false;
        const mv = cardManaValue(obj.card);
        return effect.comparison === 'LE' ? mv <= effect.threshold : mv >= effect.threshold;
      });
      return destroyPermanents(
        ctx.trace,
        targets.map((oid) => ({ oid, reason: 'destroyEffect' as const })),
      );
    },
  } satisfies EffectExecution<'destroyAllCreaturesByManaValue'>,

  drawCardIfControlSubtype: {
    recheck: 'untargeted',
    apply: (effect, ctx) => {
      const controls = ctx.trace.state.battlefield.some(
        (id) =>
          controllerOf(ctx.trace.state, id) === ctx.controller &&
          hasSubtype(ctx.trace.state, id, effect.subtype),
      );
      return controls ? drawCards(ctx.trace, ctx.controller, 1) : ctx.trace;
    },
  } satisfies EffectExecution<'drawCardIfControlSubtype'>,

  returnCreatureFromGraveyardMvAtMostX: {
    recheck: 'printedMode',
    apply: (_effect, ctx) => {
      const oid = graveyardTargetOid(ctx.target);
      if (oid === null) return ctx.trace;
      const obj = tryObject(ctx.trace.state, oid);
      if (obj?.zone !== 'graveyard' || obj.card.kind !== 'creature') return ctx.trace;
      if (cardManaValue(obj.card) > (ctx.x ?? 0)) return ctx.trace;
      return moveObject(ctx.trace, oid, 'battlefield', { controller: ctx.controller });
    },
  } satisfies EffectExecution<'returnCreatureFromGraveyardMvAtMostX'>,

  upToXTargetCreaturesGainKeyword: {
    recheck: 'printedMode',
    apply: (effect, ctx) => {
      const list = ctx.multiTarget ?? (ctx.target === null ? [] : [ctx.target]);
      const maxTargets = ctx.x ?? list.length;
      const oids = list
        .slice(0, maxTargets)
        .map((t) => permanentTargetOid(t))
        .filter(
          (id): id is ObjectId => id !== null && tryObject(ctx.trace.state, id)?.zone === 'battlefield',
        );
      return grantKeywordEffect(ctx.trace, ctx.sourceOid, oids, effect.keyword);
    },
  } satisfies EffectExecution<'upToXTargetCreaturesGainKeyword'>,

  damageTargetCreatureController: {
    recheck: 'untargeted',
    apply: (effect, ctx) => {
      const victim =
        ctx.referentPlayer ??
        (ctx.referentOid !== undefined
          ? controllerOf(ctx.trace.state, ctx.referentOid)
          : opponentOf(ctx.controller));
      return applyDamage(ctx.trace, [
        makeDamage(
          ctx.sourceOid,
          ctx.controller,
          { kind: 'player', player: victim },
          effect.amount,
          ctx.sourceCard,
        ),
      ]);
    },
  } satisfies EffectExecution<'damageTargetCreatureController'>,

  maySacrificeSubtypeForExtraTurn: {
    recheck: 'untargeted',
    apply: (effect, ctx) => {
      const sac = ctx.trace.state.battlefield
        .filter(
          (id) =>
            controllerOf(ctx.trace.state, id) === ctx.controller &&
            hasSubtype(ctx.trace.state, id, effect.subtype),
        )
        .sort((a, b) => {
          const ca = tryObject(ctx.trace.state, a)!.card;
          const cb = tryObject(ctx.trace.state, b)!.card;
          return cardManaValue(ca) - cardManaValue(cb);
        })[0];
      if (sac === undefined) return ctx.trace;
      const afterSac = sacrificePermanent(ctx.trace, sac, ctx.controller);
      return withState(afterSac, queueExtraTurn(afterSac.state, ctx.controller));
    },
  } satisfies EffectExecution<'maySacrificeSubtypeForExtraTurn'>,

  dealDamageToAnyTargetDealtDamageThisTurn: {
    recheck: 'printedMode',
    apply: (effect, ctx) => {
      if (ctx.target === null) return ctx.trace;
      if (ctx.target.kind === 'player') {
        if (!ctx.trace.state.turn.playersDealtDamageThisTurn.includes(ctx.target.player)) return ctx.trace;
        return applyDamage(ctx.trace, [
          makeDamage(
            ctx.sourceOid,
            ctx.controller,
            { kind: 'player', player: ctx.target.player },
            effect.amount,
            ctx.sourceCard,
          ),
        ]);
      }
      if (ctx.target.kind === 'permanent') {
        const obj = tryObject(ctx.trace.state, ctx.target.oid);
        if (obj?.zone !== 'battlefield') return ctx.trace;
        const wasDamaged =
          obj.damage > 0 ||
          (ctx.trace.state.turn.damagedThisTurn ?? []).some(
            (d) => d.oid === obj.oid && d.incarnation === (obj.incarnation ?? 0),
          );
        if (!wasDamaged) return ctx.trace;
        return applyDamage(ctx.trace, [
          makeDamage(
            ctx.sourceOid,
            ctx.controller,
            { kind: 'permanent', oid: obj.oid },
            effect.amount,
            ctx.sourceCard,
          ),
        ]);
      }
      return ctx.trace;
    },
  } satisfies EffectExecution<'dealDamageToAnyTargetDealtDamageThisTurn'>,

  exileTargetCreateChangelingToken: {
    recheck: 'printedMode',
    apply: (effect, ctx) => {
      const oid = permanentTargetOid(ctx.target);
      if (oid === null || tryObject(ctx.trace.state, oid)?.zone !== 'battlefield') return ctx.trace;
      const targetCtrl = controllerOf(ctx.trace.state, oid);
      let trace = moveObject(ctx.trace, oid, 'exile');
      const t = effect.token;
      const before = new Set(trace.state.battlefield);
      trace = createToken(trace, targetCtrl, {
        name: t.name,
        power: t.power,
        toughness: t.toughness,
        colors: t.colors,
        subtypes: t.subtypes,
        keywords: [],
        abilities: [],
      });
      const created = trace.state.battlefield.filter((id) => !before.has(id));
      if (created.length > 0) {
        trace = addContinuous(trace, {
          kind: 'typeChange',
          layer: '4',
          sourceOid: ctx.sourceOid,
          duration: 'whileSubjectRemains',
          affects: objectFilter({ oids: created }),
          addTypes: [],
          removeTypes: [],
          addSubtypes: [],
          addAllCreatureTypes: true,
          removeAllSubtypes: false,
          enabledWhile: null,
        });
      }
      return trace;
    },
  } satisfies EffectExecution<'exileTargetCreateChangelingToken'>,

  exileAnotherReturnAtNextEndStep: {
    recheck: 'printedMode',
    apply: (_effect, ctx) => {
      const oid = permanentTargetOid(ctx.target);
      if (oid === null || oid === ctx.sourceOid || tryObject(ctx.trace.state, oid)?.zone !== 'battlefield') {
        return ctx.trace;
      }
      const sourceCard =
        ctx.delayedSourceCard ?? ctx.sourceCard ?? tryObject(ctx.trace.state, ctx.sourceOid)?.card;
      const trace = moveObject(ctx.trace, oid, 'exile');
      const exiled = tryObject(trace.state, oid);
      if (exiled?.zone !== 'exile' || sourceCard === undefined) return trace;
      const { step, number } = trace.state.turn;
      const pastWindow = step === 'end' || step === 'cleanup';
      const id = trace.state.nextId;
      return withState(trace, {
        ...trace.state,
        nextId: id + 1,
        delayedZoneChanges: [
          ...(trace.state.delayedZoneChanges ?? []),
          {
            id,
            sourceOid: ctx.sourceOid,
            sourceCard,
            sourceAbilityIndex: ctx.sourceAbilityIndex ?? 0,
            controller: ctx.controller,
            targetOid: oid,
            targetIncarnation: exiled.incarnation ?? 0,
            dueTurn: pastWindow ? number + 1 : number,
            from: 'exile',
            destination: 'battlefield',
            tapped: false,
            under: 'owner',
          },
        ],
      });
    },
  } satisfies EffectExecution<'exileAnotherReturnAtNextEndStep'>,

  createTappedAttackingToken: {
    recheck: 'untargeted',
    apply: (effect, ctx) => {
      const t = effect.token;
      const before = new Set(ctx.trace.state.battlefield);
      let trace = createToken(ctx.trace, ctx.controller, {
        name: t.name,
        power: t.power,
        toughness: t.toughness,
        colors: t.colors,
        subtypes: t.subtypes,
        keywords: [],
        abilities: [],
      });
      const created = trace.state.battlefield.filter((id) => !before.has(id));
      const opp = opponentOf(ctx.controller);
      for (const tokOid of created) {
        const obj = tryObject(trace.state, tokOid);
        if (obj?.zone !== 'battlefield') continue;
        trace = withState(trace, {
          ...putObject(trace.state, { ...obj, tapped: true }),
          combat: {
            ...trace.state.combat,
            attacks: [...trace.state.combat.attacks, { oid: tokOid, defender: opp }],
          },
        });
      }
      return trace;
    },
  } satisfies EffectExecution<'createTappedAttackingToken'>,

  triggeringPlayerDrawsCards: {
    recheck: 'untargeted',
    apply: (effect, ctx) => {
      const seat = ctx.referentPlayer ?? opponentOf(ctx.controller);
      return drawCards(ctx.trace, seat, effect.count);
    },
  } satisfies EffectExecution<'triggeringPlayerDrawsCards'>,

  untapAllSubtypeYouControl: {
    recheck: 'untargeted',
    apply: (effect, ctx) => {
      let trace = ctx.trace;
      for (const id of trace.state.battlefield) {
        if (
          controllerOf(trace.state, id) !== ctx.controller ||
          !hasSubtype(trace.state, id, effect.subtype)
        ) {
          continue;
        }
        const obj = tryObject(trace.state, id);
        if (obj?.tapped === true) {
          trace = withState(trace, putObject(trace.state, { ...obj, tapped: false }));
        }
      }
      return trace;
    },
  } satisfies EffectExecution<'untapAllSubtypeYouControl'>,

  debuffBySubtypeCountUntilEndOfTurn: {
    recheck: 'printedMode',
    apply: (effect, ctx) => {
      const oid = permanentTargetOid(ctx.target);
      if (oid === null || tryObject(ctx.trace.state, oid)?.zone !== 'battlefield') return ctx.trace;
      const count = ctx.trace.state.battlefield.filter(
        (id) =>
          controllerOf(ctx.trace.state, id) === ctx.controller &&
          effect.subtypes.some((s) => hasSubtype(ctx.trace.state, id, s)),
      ).length;
      if (count <= 0) return ctx.trace;
      return addContinuous(ctx.trace, {
        kind: 'ptMod',
        layer: '7c',
        sourceOid: ctx.sourceOid,
        duration: 'endOfTurn',
        affects: onlyObject(oid),
        power: -count,
        toughness: effect.includeToughness ? -count : 0,
        enabledWhile: null,
      });
    },
  } satisfies EffectExecution<'debuffBySubtypeCountUntilEndOfTurn'>,

  destroyTargetCreatureWithAnyCounter: {
    recheck: 'printedMode',
    apply: (_effect, ctx) => {
      const oid = permanentTargetOid(ctx.target);
      if (oid === null) return ctx.trace;
      const obj = tryObject(ctx.trace.state, oid);
      if (obj?.zone !== 'battlefield' || !hasAnyCounter(obj.counters)) return ctx.trace;
      return destroyPermanent(ctx.trace, oid, 'destroyEffect');
    },
  } satisfies EffectExecution<'destroyTargetCreatureWithAnyCounter'>,

  threatenTargetSubtype: {
    recheck: 'printedMode',
    apply: (_effect, ctx) => {
      const oid = permanentTargetOid(ctx.target);
      if (oid === null) return ctx.trace;
      const obj = tryObject(ctx.trace.state, oid);
      if (obj?.zone !== 'battlefield') return ctx.trace;
      let trace = obj.tapped
        ? withState(ctx.trace, putObject(ctx.trace.state, { ...obj, tapped: false }))
        : ctx.trace;
      trace = addContinuous(trace, {
        kind: 'control',
        layer: '2',
        sourceOid: ctx.sourceOid,
        duration: 'endOfTurn',
        affects: onlyObject(oid),
        controller: ctx.controller,
        enabledWhile: null,
      });
      return grantKeywordEffect(trace, ctx.sourceOid, [oid], 'haste');
    },
  } satisfies EffectExecution<'threatenTargetSubtype'>,

  pumpGrantAndSacrificeAtNextEndStep: {
    recheck: 'printedMode',
    apply: (effect, ctx) => {
      const oid = permanentTargetOid(ctx.target);
      if (oid === null) return ctx.trace;
      const target = tryObject(ctx.trace.state, oid);
      if (target?.zone !== 'battlefield') return ctx.trace;
      let trace = addContinuous(ctx.trace, {
        kind: 'ptMod',
        layer: '7c',
        sourceOid: ctx.sourceOid,
        duration: 'endOfTurn',
        affects: onlyObject(oid),
        power: effect.power,
        toughness: effect.toughness,
        enabledWhile: null,
      });
      trace = grantKeywordEffect(trace, ctx.sourceOid, [oid], effect.keyword);
      const sourceCard =
        ctx.delayedSourceCard ?? ctx.sourceCard ?? tryObject(trace.state, ctx.sourceOid)?.card;
      if (sourceCard === undefined) return trace;
      const { step, number } = trace.state.turn;
      const pastWindow = step === 'end' || step === 'cleanup';
      const id = trace.state.nextId;
      const record: DelayedTokenDeparture = {
        id,
        sourceOid: ctx.sourceOid,
        sourceCard,
        sourceAbilityIndex: ctx.sourceAbilityIndex ?? 0,
        controller: ctx.controller,
        tokens: [{ oid, incarnation: target.incarnation ?? 0 }],
        when: 'nextEndStep',
        action: 'sacrifice',
        dueTurn: pastWindow ? number + 1 : number,
      };
      return withState(trace, {
        ...trace.state,
        nextId: id + 1,
        delayedTokenDepartures: [...(trace.state.delayedTokenDepartures ?? []), record],
      });
    },
  } satisfies EffectExecution<'pumpGrantAndSacrificeAtNextEndStep'>,

  addOneManaOfAnyColor: {
    recheck: 'untargeted',
    apply: (_effect, ctx) => {
      // Pick the color most needed by cards in controller's hand (default 'G').
      const hand = playerOf(ctx.trace.state, ctx.controller).hand;
      const counts = { W: 0, U: 0, B: 0, R: 0, G: 0 };
      for (const oid of hand) {
        const c = tryObject(ctx.trace.state, oid)?.card;
        if (c !== undefined && 'manaCost' in c) {
          counts.W += c.manaCost.W;
          counts.U += c.manaCost.U;
          counts.B += c.manaCost.B;
          counts.R += c.manaCost.R;
          counts.G += c.manaCost.G;
        }
      }
      const colors: ('W' | 'U' | 'B' | 'R' | 'G')[] = ['W', 'U', 'B', 'R', 'G'];
      const best = colors.sort((a, b) => counts[b] - counts[a])[0]!;
      return withState(
        ctx.trace,
        updatePlayer(ctx.trace.state, ctx.controller, (p) => ({
          ...p,
          pool: { ...p.pool, [best]: p.pool[best] + 1 },
        })),
      );
    },
  } satisfies EffectExecution<'addOneManaOfAnyColor'>,

  putCounterOnSelfPermanent: {
    recheck: 'untargeted',
    apply: (effect, ctx) => addCounterOnPermanent(ctx.trace, ctx.sourceOid, effect.counter, 1),
  } satisfies EffectExecution<'putCounterOnSelfPermanent'>,
} as const;
