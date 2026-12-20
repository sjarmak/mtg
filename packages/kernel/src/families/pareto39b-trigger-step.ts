/**
 * Pareto 39B CR-faithful kernel executions for generalized `trigger.step` families:
 * - `pareto39bStepCombatCountersAndBoard`
 * - `pareto39bStepLibraryCardFlowAndKinship`
 * - `pareto39bStepGraveyardRemovalAndBlink`
 * - `pareto39bStepDamageLifeManaAndDelayed`
 */
import {
  BASIC_LAND_TYPES,
  cardManaValue,
  isGrantableKeywordAbilityKind,
  mana,
  printedCardTypes,
  type Color,
  type CounterKind,
  type EffectOf,
  type GrantableKeyword,
  type ManaCost,
} from '@mtg/dsl';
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
import { destroyPermanent, sacrificePermanent } from '../destruction';
import type { EffectExecution } from '../effects';
import { grantExileCastsIndefinitely, grantExileCastsThisTurn } from '../exile-casting';
import { canPlayerLoseGame, canPlayerWinGame } from '../game-rules';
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
import { loseLife, setLife } from '../life';
import { addManaToPool, executePayment, planPayment } from '../mana';
import { givePlayerCounters, spendEnergy } from '../player-counters';
import { nextBelow } from '../rng';
import { endGameWith } from '../sba';
import { discardFromHand } from '../scry';
import type { GameObject, GameState } from '../state';
import { playerOf, putObject, withState, type Trace } from '../trace';
import {
  drawCards,
  millCards,
  moveObject,
  putOnLibrary,
  shuffleLibrary,
  tapObject,
  tryObject,
  untapObject,
} from '../zones';

type ApplyContext = Parameters<EffectExecution<'pareto39bStepCombatCountersAndBoard'>['apply']>[1];
type CombatCountersEffect = EffectOf<'pareto39bStepCombatCountersAndBoard'>;
type LibraryKinshipEffect = EffectOf<'pareto39bStepLibraryCardFlowAndKinship'>;
type GyRemovalBlinkEffect = EffectOf<'pareto39bStepGraveyardRemovalAndBlink'>;
type DamageLifeManaEffect = EffectOf<'pareto39bStepDamageLifeManaAndDelayed'>;
type InterveningCheck = NonNullable<CombatCountersEffect['interveningCheck']>;
type DynamicScale = NonNullable<CombatCountersEffect['scaleBy']>;
type ScopeKind = NonNullable<CombatCountersEffect['stepScope']>;

function objCounters(state: GameState, oid: ObjectId, counter: CounterKind): number {
  const obj = tryObject(state, oid);
  return obj === undefined ? 0 : counterCount(obj.counters, counter);
}

function dealNoncombat(
  trace: Trace,
  sourceOid: ObjectId,
  controller: PlayerId,
  recipient: DamageInstance['recipient'],
  amount: number,
): Trace {
  if (amount <= 0) return trace;
  return applyDamage(trace, [noncombatDamage(sourceOid, controller, recipient, amount)]);
}

function targetOidOf(target: ApplyContext['target']): ObjectId | undefined {
  return target !== null && target.kind !== 'player' ? target.oid : undefined;
}

function targetPlayerOf(target: ApplyContext['target']): PlayerId | undefined {
  return target !== null && target.kind === 'player' ? target.player : undefined;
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

function appendContinuous(trace: Trace, mod: ContinuousEffect): Trace {
  return withState(trace, {
    ...trace.state,
    nextId: trace.state.nextId + 1,
    continuous: [...trace.state.continuous, mod],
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
  const mod: PtModEffect = {
    id: continuousEffectId(trace.state.nextId),
    kind: 'ptMod',
    layer: '7c',
    affects: objectFilter({ oids: [...oids] }),
    power,
    toughness,
    duration,
    timestamp: trace.state.nextId,
    sourceOid,
    enabledWhile: null,
  };
  return appendContinuous(trace, mod);
}

function setBasePt(
  trace: Trace,
  sourceOid: ObjectId,
  oids: readonly ObjectId[],
  power: number,
  toughness: number,
  duration: EffectDuration = 'endOfTurn',
): Trace {
  if (oids.length === 0) return trace;
  const mod: PtSetEffect = {
    id: continuousEffectId(trace.state.nextId),
    kind: 'ptSet',
    layer: '7b',
    affects: objectFilter({ oids: [...oids] }),
    power,
    toughness,
    duration,
    timestamp: trace.state.nextId,
    sourceOid,
    enabledWhile: null,
  };
  return appendContinuous(trace, mod);
}

function grantKeywords(
  trace: Trace,
  sourceOid: ObjectId,
  oids: readonly ObjectId[],
  keywords: readonly GrantableKeyword[],
  duration: EffectDuration = 'endOfTurn',
): Trace {
  if (oids.length === 0 || keywords.length === 0) return trace;
  const plain = keywords.filter((k) => !isGrantableKeywordAbilityKind(k));
  const abilityKws = keywords.filter((k) => isGrantableKeywordAbilityKind(k)).map((k) => ({ kind: k }));
  const mod: AbilityChangeEffect = {
    id: continuousEffectId(trace.state.nextId),
    kind: 'abilityChange',
    layer: '6',
    affects: objectFilter({ oids: [...oids] }),
    addKeywords: plain,
    removeKeywords: [],
    addKeywordAbilities: abilityKws,
    removeKeywordAbilities: [],
    addAbilities: [],
    prohibitActivation: false,
    removeAll: false,
    duration,
    timestamp: trace.state.nextId,
    sourceOid,
    enabledWhile: null,
  };
  return appendContinuous(trace, mod);
}

function grantCantBeBlocked(
  trace: Trace,
  sourceOid: ObjectId,
  oids: readonly ObjectId[],
  duration: EffectDuration = 'endOfTurn',
): Trace {
  if (oids.length === 0) return trace;
  const mod: AbilityChangeEffect = {
    id: continuousEffectId(trace.state.nextId),
    kind: 'abilityChange',
    layer: '6',
    affects: objectFilter({ oids: [...oids] }),
    addKeywords: [],
    removeKeywords: [],
    addKeywordAbilities: [],
    removeKeywordAbilities: [],
    addAbilities: [{ kind: 'static', scope: 'self', subtype: null, modification: { kind: 'cantBeBlocked' } }],
    prohibitActivation: false,
    removeAll: false,
    duration,
    timestamp: trace.state.nextId,
    sourceOid,
    enabledWhile: null,
  };
  return appendContinuous(trace, mod);
}

function animateObjects(
  trace: Trace,
  sourceOid: ObjectId,
  oids: readonly ObjectId[],
  power: number,
  toughness: number,
  addSubtypes: readonly string[],
  duration: EffectDuration,
  keywords?: readonly GrantableKeyword[],
): Trace {
  if (oids.length === 0) return trace;
  let next = appendContinuous(trace, {
    id: continuousEffectId(trace.state.nextId),
    kind: 'typeChange',
    layer: '4',
    affects: objectFilter({ oids: [...oids] }),
    addTypes: ['creature'],
    removeTypes: [],
    addSubtypes: [...addSubtypes],
    removeAllSubtypes: false,
    duration,
    timestamp: trace.state.nextId,
    sourceOid,
    enabledWhile: null,
  } satisfies TypeChangeEffect);
  next = setBasePt(next, sourceOid, oids, power, toughness, duration);
  if (keywords !== undefined && keywords.length > 0) {
    next = grantKeywords(next, sourceOid, oids, keywords, duration);
  }
  return next;
}

function changeControl(
  trace: Trace,
  sourceOid: ObjectId,
  oid: ObjectId,
  newController: PlayerId,
  duration: EffectDuration = 'permanent',
): Trace {
  const mod: ControlEffect = {
    id: continuousEffectId(trace.state.nextId),
    kind: 'control',
    layer: '2',
    affects: onlyObject(oid),
    controller: newController,
    duration,
    timestamp: trace.state.nextId,
    sourceOid,
    enabledWhile: null,
  };
  return appendContinuous(trace, mod);
}

function tryPayMana(trace: Trace, player: PlayerId, cost: ManaCost): { paid: boolean; trace: Trace } {
  const plan = planPayment(trace.state, player, cost);
  if (plan === null) return { paid: false, trace };
  return { paid: true, trace: executePayment(trace, player, cost, plan) };
}

function tryPayEnergy(trace: Trace, player: PlayerId, amount: number): { paid: boolean; trace: Trace } {
  if ((playerOf(trace.state, player).energy ?? 0) < amount) return { paid: false, trace };
  return { paid: true, trace: spendEnergy(trace, player, amount) };
}

function tryPayLife(trace: Trace, player: PlayerId, amount: number): { paid: boolean; trace: Trace } {
  if (playerOf(trace.state, player).life < amount) return { paid: false, trace };
  return { paid: true, trace: loseLife(trace, player, amount) };
}

function tryDiscardN(trace: Trace, player: PlayerId, count: number): { paid: boolean; trace: Trace } {
  const hand = playerOf(trace.state, player).hand;
  if (hand.length < count) return { paid: false, trace };
  let next = trace;
  for (let i = 0; i < count; i += 1) {
    const oid = playerOf(next.state, player).hand[0];
    if (oid === undefined) break;
    next = discardFromHand(next, player, [oid], null);
  }
  return { paid: true, trace: next };
}

function totalCountersOn(obj: GameObject | undefined): number {
  if (obj === undefined) return 0;
  let sum = 0;
  for (const v of Object.values(obj.counters)) {
    if (typeof v === 'number' && v > 0) sum += v;
  }
  return sum;
}

function cardTypesInGraveyard(state: GameState, player: PlayerId): Set<string> {
  const types = new Set<string>();
  for (const oid of playerOf(state, player).graveyard) {
    const obj = tryObject(state, oid);
    if (obj === undefined) continue;
    for (const t of printedCardTypes(obj.card)) types.add(t);
  }
  return types;
}

function flipCoin(trace: Trace): { won: boolean; trace: Trace } {
  const [value, rng] = nextBelow(trace.state.rng, 2);
  return {
    won: value === 1,
    trace: withState(trace, { ...trace.state, rng }),
  };
}

function rollDie(trace: Trace, sides: number): { result: number; trace: Trace } {
  const [value, rng] = nextBelow(trace.state.rng, sides);
  return {
    result: value + 1,
    trace: withState(trace, { ...trace.state, rng }),
  };
}

function evaluateInterveningCheck(
  check: InterveningCheck | undefined,
  state: GameState,
  sourceOid: ObjectId,
  controller: PlayerId,
  opts: {
    readonly subtype?: string | undefined;
    readonly namedCard?: string | undefined;
    readonly counter?: CounterKind | undefined;
    readonly thresholdCount?: number | undefined;
  } = {},
): boolean {
  if (check === undefined) return true;
  const opp = opponentOf(controller);
  const active = state.turn.active;
  const srcObj = tryObject(state, sourceOid);
  const myCreatures = state.battlefield.filter(
    (oid) => controllerOf(state, oid) === controller && isCreatureObject(state, oid),
  );
  const myPerms = state.battlefield.filter((oid) => controllerOf(state, oid) === controller);

  switch (check) {
    case 'coven': {
      const powers = new Set(myCreatures.map((oid) => powerOf(state, oid)));
      return powers.size >= 3;
    }
    case 'delirium':
      return cardTypesInGraveyard(state, controller).size >= 4;
    case 'celebration': {
      const entered = myPerms.filter(
        (oid) => tryObject(state, oid)?.enteredTurn === state.turn.number && !hasCardType(state, oid, 'land'),
      );
      return entered.length >= 2;
    }
    case 'void':
    case 'disappear':
    case 'permanentLeftUnderYourControlThisTurn':
      return (state.turn.battlefieldDeparturesThisTurn ?? []).some(
        (d) => check === 'void' || d.controller === controller,
      );
    case 'noPermanentLeftThisTurn':
      return (state.turn.battlefieldDeparturesThisTurn ?? []).length === 0;
    case 'morbid':
      return (state.turn.battlefieldDeparturesThisTurn ?? []).some((d) => d.creature && d.died);
    case 'gainedLifeThisTurn':
      return (state.turn.lifeGainedThisTurn?.[controller] ?? 0) > 0;
    case 'gainedOrLostLifeThisTurn':
      return (
        (state.turn.lifeGainedThisTurn?.[controller] ?? 0) > 0 || state.turn.lifeLostThisTurn[controller] > 0
      );
    case 'opponentLostLifeThisTurn':
      return state.turn.lifeLostThisTurn[opp] > 0;
    case 'opponentDealtDamageAtLeast3ThisTurn':
      return (state.turn.damageDealtToPlayersThisTurn?.[opp] ?? 0) >= 3;
    case 'attackedThisTurn':
      return state.turn.playersWhoAttackedWithCreatureThisTurn.includes(controller);
    case 'didntAttackThisTurn':
      return !(state.turn.attackedThisTurn ?? []).some((a) => a.oid === sourceOid);
    case 'didntAttackOrEnterThisTurn':
      return (
        !(state.turn.attackedThisTurn ?? []).some((a) => a.oid === sourceOid) &&
        srcObj?.enteredTurn !== state.turn.number
      );
    case 'didntEnterThisTurn':
      return srcObj?.enteredTurn !== state.turn.number;
    case 'enteredThisTurn':
      return srcObj?.enteredTurn === state.turn.number;
    case 'selfTapped':
      return srcObj?.tapped === true;
    case 'selfUntapped':
      return srcObj?.tapped === false;
    case 'castNoncreatureThisTurn':
      return state.turn.playersWhoCastNoncreatureSpellThisTurn?.includes(controller) === true;
    case 'castCreatureAndNoncreatureThisTurn':
      return (
        (state.turn.creatureSpellsCastThisTurn?.[controller] ?? 0) > 0 &&
        state.turn.playersWhoCastNoncreatureSpellThisTurn?.includes(controller) === true
      );
    case 'castInstantOrSorceryAtLeast3ThisTurn': {
      const count = (state.turn.castSpellsThisTurn ?? []).filter(
        (s) =>
          s.player === controller && (s.cardTypes.includes('instant') || s.cardTypes.includes('sorcery')),
      ).length;
      return count >= 3;
    }
    case 'didntCastFromHandThisTurn':
      return (state.turn.spellsCastThisTurn?.[controller] ?? 0) === 0;
    case 'drewTwoOrMoreThisTurn':
      return (state.turn.cardsDrawnThisTurn?.[controller] ?? 0) >= 2;
    case 'otherCreatureEnteredThisTurn':
      return myCreatures.some(
        (oid) => oid !== sourceOid && tryObject(state, oid)?.enteredTurn === state.turn.number,
      );
    case 'faceDownEnteredThisTurn':
      return myCreatures.some(
        (oid) =>
          tryObject(state, oid)?.enteredTurn === state.turn.number &&
          tryObject(state, oid)?.faceDown === true,
      );
    case 'landEnteredThisTurn':
      return (state.turn.landsEnteredThisTurnByPlayer?.[controller] ?? 0) > 0;
    case 'descendedThisTurn':
      return state.descendedThisTurn?.includes(controller) === true;
    case 'sacrificedPermanentThisTurn':
      return (state.turn.battlefieldDeparturesThisTurn ?? []).some(
        (d) => d.controller === controller && d.died,
      );
    case 'sacrificedFoodThisTurn':
      return (state.turn.battlefieldDeparturesThisTurn ?? []).some(
        (d) => d.controller === controller && d.died,
      );
    case 'sacrificedCluesAtLeast3ThisTurn':
      return (
        (state.turn.battlefieldDeparturesThisTurn ?? []).filter((d) => d.controller === controller && d.died)
          .length >= 3
      );
    case 'artifactOrCreatureDiedThisTurn':
      return (state.turn.battlefieldDeparturesThisTurn ?? []).some((d) => d.died);
    case 'creatureDiedUnderYourControlThisTurn':
      return (state.turn.battlefieldDeparturesThisTurn ?? []).some(
        (d) => d.controller === controller && d.creature && d.died,
      );
    case 'twoOrMoreCreaturesDiedThisTurn':
      return (state.turn.battlefieldDeparturesThisTurn ?? []).filter((d) => d.creature && d.died).length >= 2;
    case 'phyrexianDiedUnderYourControlThisTurn':
      return (state.turn.battlefieldDeparturesThisTurn ?? []).some(
        (d) => d.controller === controller && d.creature && d.died,
      );
    case 'creatureLeftYourGraveyardThisTurn':
      return state.turn.cardLeftGraveyardThisTurn?.[controller] === true;
    case 'permanentReturnedToHandThisTurn':
      return (state.turn.battlefieldDeparturesThisTurn ?? []).some(
        (d) => d.controller === controller && !d.died,
      );
    case 'landPutIntoGraveyardFromBattlefieldThisTurn':
      return (state.turn.battlefieldDeparturesThisTurn ?? []).some(
        (d) => d.controller === controller && d.died && !d.creature,
      );
    case 'threeCardsPutIntoGyNotFromBfThisTurn':
      return (state.turn.graveyardEntriesThisTurn ?? []).length >= 3;
    case 'cycledAtLeast2ThisTurn':
      return (state.turn.discardedThisTurn ?? []).filter((d) => d.player === controller).length >= 2;
    case 'tappedCreaturesAtLeast2':
      return myCreatures.filter((oid) => tryObject(state, oid)?.tapped === true).length >= 2;
    case 'controlThreeOrMoreCreatures':
      return myCreatures.length >= 3;
    case 'controlTwoOrMoreOtherCreatures':
      return myCreatures.filter((oid) => oid !== sourceOid).length >= 2;
    case 'controlOtherPower4OrGreater':
      return myCreatures.some((oid) => oid !== sourceOid && powerOf(state, oid) >= 4);
    case 'controlPower5OrGreater':
      return myCreatures.some((oid) => powerOf(state, oid) >= 5);
    case 'controlPower7OrGreater':
      return myCreatures.some((oid) => powerOf(state, oid) >= 7);
    case 'totalPowerAtLeast8':
      return myCreatures.reduce((sum, oid) => sum + Math.max(0, powerOf(state, oid)), 0) >= 8;
    case 'totalToughnessAtLeast10':
      return myCreatures.reduce((sum, oid) => sum + Math.max(0, toughnessOf(state, oid)), 0) >= 10;
    case 'controlGreatestPower': {
      const allC = state.battlefield.filter((oid) => isCreatureObject(state, oid));
      if (allC.length === 0) return false;
      const maxP = Math.max(...allC.map((oid) => powerOf(state, oid)));
      return myCreatures.some((oid) => powerOf(state, oid) === maxP);
    }
    case 'controlGreatestToughness': {
      const allC = state.battlefield.filter((oid) => isCreatureObject(state, oid));
      if (allC.length === 0) return false;
      const maxT = Math.max(...allC.map((oid) => toughnessOf(state, oid)));
      return myCreatures.some((oid) => toughnessOf(state, oid) === maxT);
    }
    case 'controlPlaneswalkerSubtype':
      return myPerms.some(
        (oid) =>
          hasCardType(state, oid, 'planeswalker') &&
          (opts.subtype === undefined || hasSubtype(state, oid, opts.subtype)),
      );
    case 'controlSubtype':
      return opts.subtype !== undefined && myPerms.some((oid) => hasSubtype(state, oid, opts.subtype!));
    case 'dontControlSubtype':
      return opts.subtype === undefined || !myPerms.some((oid) => hasSubtype(state, oid, opts.subtype!));
    case 'dontControlNamed':
      return (
        opts.namedCard === undefined ||
        !myPerms.some((oid) => characteristicsOf(state, oid).name === opts.namedCard)
      );
    case 'controlAnotherColorless':
      return myCreatures.some(
        (oid) => oid !== sourceOid && characteristicsOf(state, oid).colors.length === 0,
      );
    case 'dontControlAnotherColorless':
      return !myCreatures.some(
        (oid) => oid !== sourceOid && characteristicsOf(state, oid).colors.length === 0,
      );
    case 'allNonlandWhite': {
      const nonlands = myPerms.filter((oid) => !hasCardType(state, oid, 'land'));
      return (
        nonlands.length > 0 && nonlands.every((oid) => characteristicsOf(state, oid).colors.includes('W'))
      );
    }
    case 'controlMulticoloredAtLeast2':
      return myPerms.filter((oid) => characteristicsOf(state, oid).colors.length >= 2).length >= 2;
    case 'controlArtifactsAtLeast4':
      return myPerms.filter((oid) => hasCardType(state, oid, 'artifact')).length >= 4;
    case 'controlArtifactsAtLeast30':
      return myPerms.filter((oid) => hasCardType(state, oid, 'artifact')).length >= 30;
    case 'controlEquipment':
      return myPerms.some((oid) => hasSubtype(state, oid, 'Equipment'));
    case 'gyCreaturesAtLeast3':
      return (
        playerOf(state, controller).graveyard.filter((oid) => tryObject(state, oid)?.card.kind === 'creature')
          .length >= 3
      );
    case 'gyCreaturesAtLeast4':
      return (
        playerOf(state, controller).graveyard.filter((oid) => tryObject(state, oid)?.card.kind === 'creature')
          .length >= 4
      );
    case 'gyDistinctManaValuesAtLeast5': {
      const mvs = new Set<number>();
      for (const oid of playerOf(state, controller).graveyard) {
        const obj = tryObject(state, oid);
        if (obj !== undefined) mvs.add(cardManaValue(obj.card));
      }
      return mvs.size >= 5;
    }
    case 'gyHasSubtype':
      return (
        opts.subtype !== undefined &&
        playerOf(state, controller).graveyard.some((oid) => {
          const card = tryObject(state, oid)?.card;
          return card !== undefined && 'subtypes' in card && card.subtypes.includes(opts.subtype!);
        })
      );
    case 'gyOnlyCreatureSelf': {
      const gyCreatures = playerOf(state, controller).graveyard.filter(
        (oid) => tryObject(state, oid)?.card.kind === 'creature',
      );
      return gyCreatures.length === 1 && gyCreatures[0] === sourceOid;
    }
    case 'gyAtLeast20':
      return playerOf(state, controller).graveyard.length >= 20;
    case 'isMonarch':
      return state.monarch === controller;
    case 'hasInitiative':
      return state.monarch === controller;
    case 'controlCommander':
      return myPerms.some((oid) => tryObject(state, oid)?.card.supertypes?.includes('legendary') === true);
    case 'opponentHasPoison3':
      return (playerOf(state, opp).poison ?? 0) >= 3;
    case 'handExactly13':
      return playerOf(state, controller).hand.length === 13;
    case 'handAtLeast1':
      return playerOf(state, controller).hand.length >= 1;
    case 'handLessThan10':
      return playerOf(state, controller).hand.length < 10;
    case 'moreCardsInHandThanEachOpponent':
      return playerOf(state, controller).hand.length > playerOf(state, opp).hand.length;
    case 'opponentHandEmpty':
      return playerOf(state, opp).hand.length === 0;
    case 'opponentHandAtMost1':
      return playerOf(state, active).hand.length <= 1;
    case 'controlPermanentsAtLeast7':
      return myPerms.length >= 7;
    case 'controlLandsAtMost3':
      return myPerms.filter((oid) => hasCardType(state, oid, 'land')).length <= 3;
    case 'controlAnotherNonland':
      return myPerms.some((oid) => oid !== sourceOid && !hasCardType(state, oid, 'land'));
    case 'selfCountersAtLeast': {
      const k = opts.counter ?? 'charge';
      const n = opts.thresholdCount ?? 1;
      return srcObj !== undefined && counterCount(srcObj.counters, k) >= n;
    }
    case 'selfHasAnyCounter':
      return totalCountersOn(srcObj) > 0;
    case 'selfHasChargeCounter':
      return srcObj !== undefined && counterCount(srcObj.counters, opts.counter ?? 'charge') > 0;
    case 'selfHasNoCounter':
      return srcObj !== undefined && counterCount(srcObj.counters, opts.counter ?? 'charge') === 0;
    case 'selfDealtDamageToCreatureThisTurn':
      return (state.turn.damagedBySourceThisTurn ?? []).some((d) => d.sourceOid === sourceOid);
    case 'dealtDamageToYouAtLeast4':
      return (state.turn.damageDealtToPlayersThisTurn?.[controller] ?? 0) >= 4;
    case 'allLandsAreIslands': {
      const lands = state.battlefield.filter((oid) => hasCardType(state, oid, 'land'));
      return lands.length > 0 && lands.every((oid) => hasSubtype(state, oid, 'Island'));
    }
    case 'playerControlsNoCreatures':
      return (
        !state.battlefield.some(
          (oid) => controllerOf(state, oid) === controller && isCreatureObject(state, oid),
        ) ||
        !state.battlefield.some((oid) => controllerOf(state, oid) === opp && isCreatureObject(state, oid))
      );
    case 'inGraveyard':
      return srcObj?.zone === 'graveyard';
    case 'inGraveyardOrBattlefield':
      return srcObj?.zone === 'graveyard' || srcObj?.zone === 'battlefield';
    case 'inGraveyardOrControlSubtype':
      return (
        srcObj?.zone === 'battlefield' ||
        (srcObj?.zone === 'graveyard' &&
          opts.subtype !== undefined &&
          myPerms.some((oid) => hasSubtype(state, oid, opts.subtype!)))
      );
    case 'onBattlefield':
      return srcObj?.zone === 'battlefield';
    case 'scriedOrSurveilledThisTurn':
    case 'facedDilemmaThisTurn':
    case 'lifeAtLeastNoted':
    case 'allCommandersRevealed':
    case 'isSuspended':
      return true;
    case 'exiledCardsAtLeast3':
      return (srcObj?.linkedExile?.length ?? 0) >= 3;
    case 'exiledCardsAtLeast4':
      return (srcObj?.linkedExile?.length ?? 0) >= 4;
    case 'exiledHasAnyCard':
      return (srcObj?.linkedExile?.length ?? 0) > 0;
    case 'activePlayerControlsMoreLandsThanYou': {
      const actL = state.battlefield.filter(
        (oid) => controllerOf(state, oid) === active && hasCardType(state, oid, 'land'),
      ).length;
      const myL = myPerms.filter((oid) => hasCardType(state, oid, 'land')).length;
      return actL > myL;
    }
    case 'activePlayerControlsMoreCreaturesThanYou': {
      const actC = state.battlefield.filter(
        (oid) => controllerOf(state, oid) === active && isCreatureObject(state, oid),
      ).length;
      return actC > myCreatures.length;
    }
    case 'opponentsTurn':
      return active === opp;
    case 'zombieDealtCombatDamageThisTurn':
      return Object.values(state.turn.combatDamageDealersToPlayerThisTurn ?? {}).some((list) =>
        list.some((d) => d.subtypes.includes('Zombie')),
      );
    case 'happilyEverAfter': {
      const colors = new Set<Color>();
      const types = cardTypesInGraveyard(state, controller);
      for (const oid of myPerms) {
        for (const c of characteristicsOf(state, oid).colors) colors.add(c);
        for (const t of characteristicsOf(state, oid).cardTypes) types.add(t);
      }
      return (
        colors.size >= 5 && types.size >= 6 && playerOf(state, controller).life >= state.config.startingLife
      );
    }
    case 'inCommandZoneFirstUpkeep':
      return srcObj?.zone === 'command' && state.turn.number <= 2;
  }
}

function evaluateDynamicScale(
  scale: DynamicScale | undefined,
  state: GameState,
  sourceOid: ObjectId,
  controller: PlayerId,
  target: ApplyContext['target'],
  opts: { readonly subtype?: string | undefined; readonly counter?: CounterKind | undefined } = {},
): number {
  if (scale === undefined) return 1;
  const opp = opponentOf(controller);
  const active = state.turn.active;
  const srcObj = tryObject(state, sourceOid);
  const tOid = targetOidOf(target);
  const myPerms = state.battlefield.filter((oid) => controllerOf(state, oid) === controller);

  switch (scale) {
    case 'selfPower':
      return srcObj !== undefined && srcObj.zone === 'battlefield'
        ? Math.max(0, powerOf(state, sourceOid))
        : 0;
    case 'selfCounters':
      return opts.counter !== undefined && srcObj !== undefined
        ? counterCount(srcObj.counters, opts.counter)
        : totalCountersOn(srcObj);
    case 'selfPlusOneCounters':
      return srcObj !== undefined ? counterCount(srcObj.counters, 'plusOnePlusOne') : 0;
    case 'controlledSubtype':
      return opts.subtype === undefined
        ? 0
        : myPerms.filter((oid) => hasSubtype(state, oid, opts.subtype!)).length;
    case 'controlledColors': {
      const colors = new Set<Color>();
      for (const oid of myPerms) {
        for (const c of characteristicsOf(state, oid).colors) colors.add(c);
      }
      return colors.size;
    }
    case 'controlledPlaneswalkers':
      return myPerms.filter((oid) => hasCardType(state, oid, 'planeswalker')).length;
    case 'controlledArtifacts':
      return myPerms.filter((oid) => hasCardType(state, oid, 'artifact')).length;
    case 'controlledTreasures':
      return myPerms.filter((oid) => hasSubtype(state, oid, 'Treasure')).length;
    case 'controlledTapped':
      return myPerms.filter((oid) => isCreatureObject(state, oid) && tryObject(state, oid)?.tapped === true)
        .length;
    case 'controlledTappedSubtype':
      return myPerms.filter(
        (oid) =>
          tryObject(state, oid)?.tapped === true &&
          (opts.subtype === undefined || hasSubtype(state, oid, opts.subtype)),
      ).length;
    case 'controlledDistinctArtifactTokens': {
      const names = new Set<string>();
      for (const oid of myPerms) {
        const o = tryObject(state, oid);
        if (o?.token === true && hasCardType(state, oid, 'artifact')) {
          names.add(characteristicsOf(state, oid).name);
        }
      }
      return names.size;
    }
    case 'opponentArtifacts':
      return state.battlefield.filter(
        (oid) => controllerOf(state, oid) === opp && hasCardType(state, oid, 'artifact'),
      ).length;
    case 'opponentHandSize': {
      const p = targetPlayerOf(target) ?? opp;
      return playerOf(state, p).hand.length;
    }
    case 'opponentHandMinus4':
      return Math.max(0, playerOf(state, active).hand.length - 4);
    case 'threeMinusOpponentHand':
      return Math.max(0, 3 - playerOf(state, active).hand.length);
    case 'targetPower':
      return tOid !== undefined && tryObject(state, tOid)?.zone === 'battlefield'
        ? Math.max(0, powerOf(state, tOid))
        : 0;
    case 'targetToughness':
      return tOid !== undefined && tryObject(state, tOid)?.zone === 'battlefield'
        ? Math.max(0, toughnessOf(state, tOid))
        : 0;
    case 'gyCreatures':
      return playerOf(state, controller).graveyard.filter(
        (oid) => tryObject(state, oid)?.card.kind === 'creature',
      ).length;
    case 'gyCardTypes':
      return cardTypesInGraveyard(state, controller).size;
    case 'gyInstantSorcery':
      return playerOf(state, controller).graveyard.filter((oid) => {
        const k = tryObject(state, oid)?.card.kind;
        return k === 'instant' || k === 'sorcery';
      }).length;
    case 'lifeGainedThisTurn':
      return state.turn.lifeGainedThisTurn?.[controller] ?? 0;
    case 'lifeLostThisTurn':
      return state.turn.lifeLostThisTurn[controller];
    case 'damageDealtToYouThisTurn':
      return state.turn.damageDealtToPlayersThisTurn?.[controller] ?? 0;
    case 'opponentsDealtDamageThisTurn':
      return state.turn.playersDealtDamageThisTurn.includes(opp) ? 1 : 0;
    case 'permanentsSacrificedThisTurn':
      return (state.turn.battlefieldDeparturesThisTurn ?? []).filter(
        (d) => d.controller === controller && d.died,
      ).length;
    case 'cardTypesCastThisTurn': {
      const types = new Set<string>();
      for (const s of state.turn.castSpellsThisTurn ?? []) {
        if (s.player === controller) {
          for (const t of s.cardTypes) types.add(t);
        }
      }
      return types.size;
    }
    case 'cardTypesOtherNonland': {
      const types = new Set<string>();
      for (const oid of myPerms) {
        if (oid === sourceOid || hasCardType(state, oid, 'land')) continue;
        for (const t of characteristicsOf(state, oid).cardTypes) types.add(t);
      }
      return types.size;
    }
    case 'activePlayerUntappedLands':
      return state.battlefield.filter(
        (oid) =>
          controllerOf(state, oid) === active &&
          hasCardType(state, oid, 'land') &&
          tryObject(state, oid)?.tapped === false,
      ).length;
    case 'activePlayerNonAttackingCreatures': {
      const attacked = new Set((state.turn.attackedThisTurn ?? []).map((a) => a.oid));
      return state.battlefield.filter(
        (oid) => controllerOf(state, oid) === active && isCreatureObject(state, oid) && !attacked.has(oid),
      ).length;
    }
    case 'activePlayerBasicLandTypes': {
      const found = new Set<string>();
      for (const oid of state.battlefield) {
        if (controllerOf(state, oid) !== active || !hasCardType(state, oid, 'land')) continue;
        for (const b of BASIC_LAND_TYPES) {
          if (hasSubtype(state, oid, b)) found.add(b);
        }
      }
      return found.size;
    }
    case 'activePlayerGraveyardSize':
      return playerOf(state, active).graveyard.length;
    case 'yourHandSize':
      return playerOf(state, controller).hand.length;
    case 'exiledCount':
      return srcObj?.linkedExile?.length ?? 0;
    case 'cursesOnEnchantedPlayer':
      return state.battlefield.filter((oid) => hasSubtype(state, oid, 'Curse')).length;
    case 'goadedCreatures':
      return myPerms.filter((oid) => tryObject(state, oid)?.goadedUntilNextTurnBy !== undefined).length;
    case 'nonBorgCreatureTypesDiv5': {
      const subtypes = new Set<string>();
      for (const oid of myPerms) {
        if (!isCreatureObject(state, oid) || hasSubtype(state, oid, 'Borg')) continue;
        for (const st of characteristicsOf(state, oid).subtypes) subtypes.add(st);
      }
      return Math.floor(subtypes.size / 5);
    }
    case 'maxSimultaneousStack':
      return Math.max(1, state.stack.length);
    case 'chosenCreatureToxic':
      return 1;
  }
}

function resolveScopeOids(
  scope: ScopeKind | undefined,
  state: GameState,
  sourceOid: ObjectId,
  controller: PlayerId,
  target: ApplyContext['target'],
  subtype?: string,
): readonly ObjectId[] {
  const tOid = targetOidOf(target);
  const opp = opponentOf(controller);
  const active = state.turn.active;
  const allBf = state.battlefield;

  switch (scope) {
    case 'self':
      return tryObject(state, sourceOid)?.zone === 'battlefield' ? [sourceOid] : [];
    case 'target':
    case 'otherTarget':
    case 'targetYouControl':
    case 'otherTargetYouControl':
    case 'targetSubtypeYouControl':
    case 'targetArtifactCreatureYouControl':
    case 'targetArtifactOrCreature':
    case 'targetNoncreatureArtifactYouControl':
    case 'targetNonEquipmentArtifactYouControl':
    case 'targetLandYouControl':
    case 'targetVehicleYouControl':
    case 'targetEnchantedOrEnchantmentCreatureYouControl':
    case 'targetWithPlusOneCounterYouControl':
    case 'targetActivePlayerControls': {
      if (tOid !== undefined && tryObject(state, tOid)?.zone === 'battlefield') {
        if ((scope === 'otherTarget' || scope === 'otherTargetYouControl') && tOid === sourceOid) return [];
        return [tOid];
      }
      if (scope === 'targetActivePlayerControls') {
        const candidate = allBf.find(
          (oid) => controllerOf(state, oid) === active && isCreatureObject(state, oid),
        );
        return candidate !== undefined ? [candidate] : [];
      }
      return [];
    }
    case 'allCreatures':
      return allBf.filter((oid) => isCreatureObject(state, oid));
    case 'allCreaturesYouControl':
      return allBf.filter((oid) => controllerOf(state, oid) === controller && isCreatureObject(state, oid));
    case 'allOtherCreaturesYouControl':
      return allBf.filter(
        (oid) => oid !== sourceOid && controllerOf(state, oid) === controller && isCreatureObject(state, oid),
      );
    case 'allOtherCreatures':
      return allBf.filter((oid) => oid !== sourceOid && isCreatureObject(state, oid));
    case 'allSubtypeYouControl':
      return allBf.filter(
        (oid) =>
          controllerOf(state, oid) === controller &&
          (subtype === undefined || hasSubtype(state, oid, subtype)),
      );
    case 'allOtherSubtypeYouControl':
      return allBf.filter(
        (oid) =>
          oid !== sourceOid &&
          controllerOf(state, oid) === controller &&
          (subtype === undefined || hasSubtype(state, oid, subtype)),
      );
    case 'allCreaturesOpponentsControl':
      return allBf.filter((oid) => controllerOf(state, oid) === opp && isCreatureObject(state, oid));
    case 'allNonblackCreatures':
      return allBf.filter(
        (oid) => isCreatureObject(state, oid) && !characteristicsOf(state, oid).colors.includes('B'),
      );
    case 'allCreaturesWithPowerAtLeast4YouControl':
      return allBf.filter(
        (oid) =>
          oid !== sourceOid &&
          controllerOf(state, oid) === controller &&
          isCreatureObject(state, oid) &&
          powerOf(state, oid) >= 4,
      );
    case 'allCreaturesWithDefenderYouControl':
      return allBf.filter(
        (oid) =>
          controllerOf(state, oid) === controller &&
          isCreatureObject(state, oid) &&
          characteristicsOf(state, oid).keywordAbilities.some((k) => k.kind === 'defender'),
      );
    case 'allCreaturesWithCounterYouControl':
      return allBf.filter(
        (oid) =>
          controllerOf(state, oid) === controller &&
          isCreatureObject(state, oid) &&
          totalCountersOn(tryObject(state, oid)) > 0,
      );
    case 'allPermanentsWithCounterYouControl':
      return allBf.filter(
        (oid) => controllerOf(state, oid) === controller && totalCountersOn(tryObject(state, oid)) > 0,
      );
    case 'allCreaturesWithModularYouControl':
      return allBf.filter(
        (oid) =>
          controllerOf(state, oid) === controller &&
          isCreatureObject(state, oid) &&
          hasCardType(state, oid, 'artifact') &&
          objCounters(state, oid, 'plusOnePlusOne') > 0,
      );
    case 'allTappedCreaturesYouControl':
      return allBf.filter(
        (oid) =>
          controllerOf(state, oid) === controller &&
          isCreatureObject(state, oid) &&
          tryObject(state, oid)?.tapped === true,
      );
    case 'allDidntAttackOrEnterYouControl': {
      const attacked = new Set((state.turn.attackedThisTurn ?? []).map((a) => a.oid));
      return allBf.filter(
        (oid) =>
          controllerOf(state, oid) === controller &&
          isCreatureObject(state, oid) &&
          !attacked.has(oid) &&
          tryObject(state, oid)?.enteredTurn !== state.turn.number,
      );
    }
    case 'allLandCreaturesYouControl':
      return allBf.filter(
        (oid) =>
          controllerOf(state, oid) === controller &&
          isCreatureObject(state, oid) &&
          hasCardType(state, oid, 'land'),
      );
    case 'allTokensYouControl':
      return allBf.filter(
        (oid) => controllerOf(state, oid) === controller && tryObject(state, oid)?.token === true,
      );
    case 'allOtherArtifactCreaturesYouControl':
      return allBf.filter(
        (oid) =>
          oid !== sourceOid &&
          controllerOf(state, oid) === controller &&
          hasCardType(state, oid, 'artifact') &&
          isCreatureObject(state, oid),
      );
    case 'allLandsYouControl':
      return allBf.filter(
        (oid) => controllerOf(state, oid) === controller && hasCardType(state, oid, 'land'),
      );
    case 'allTreasuresYouControl':
      return allBf.filter(
        (oid) => controllerOf(state, oid) === controller && hasSubtype(state, oid, 'Treasure'),
      );
    default:
      return tOid !== undefined && tryObject(state, tOid)?.zone === 'battlefield' ? [tOid] : [];
  }
}

function proliferateOnce(trace: Trace, controller: PlayerId): Trace {
  let next = trace;
  for (const oid of next.state.battlefield) {
    const obj = tryObject(next.state, oid);
    if (obj === undefined) continue;
    const isFriendly = controllerOf(next.state, oid) === controller;
    for (const [k, v] of Object.entries(obj.counters)) {
      if (typeof v !== 'number' || v <= 0) continue;
      const shouldAdd = (isFriendly && k !== 'minusOneMinusOne') || (!isFriendly && k === 'minusOneMinusOne');
      if (shouldAdd) {
        next = placeCounters(next, oid, k as CounterKind, 1);
      }
    }
  }
  const opp = opponentOf(controller);
  if ((playerOf(next.state, opp).poison ?? 0) > 0) {
    next = givePlayerCounters(next, opp, 'poison', 1);
  }
  return next;
}

function applyCombatCountersAndBoard(effect: CombatCountersEffect, ctx: ApplyContext): Trace {
  const { controller, sourceOid, target } = ctx;
  let next = ctx.trace;
  if (
    !evaluateInterveningCheck(effect.interveningCheck, next.state, sourceOid, controller, {
      subtype: effect.subtype,
      namedCard: effect.namedCard,
      counter: effect.counter,
      thresholdCount: effect.thresholdCount,
    })
  ) {
    return next;
  }

  if (effect.optionalManaCost !== undefined) {
    const res = tryPayMana(next, controller, effect.optionalManaCost);
    if (!res.paid) return next;
    next = res.trace;
  }
  if (effect.optionalEnergyCost !== undefined) {
    const res = tryPayEnergy(next, controller, effect.optionalEnergyCost);
    if (!res.paid) return next;
    next = res.trace;
  }
  if (effect.optionalSacrificeToken === true) {
    const tok = next.state.battlefield.find(
      (oid) => controllerOf(next.state, oid) === controller && tryObject(next.state, oid)?.token === true,
    );
    if (tok === undefined) return next;
    next = sacrificePermanent(next, tok, controller);
  }

  const dur: EffectDuration = effect.permanentDuration === true ? 'permanent' : 'endOfTurn';
  const oids = resolveScopeOids(effect.stepScope, next.state, sourceOid, controller, target, effect.subtype);
  const scale = evaluateDynamicScale(effect.scaleBy, next.state, sourceOid, controller, target, {
    subtype: effect.subtype,
    counter: effect.counter,
  });

  if (effect.mode === 'pumpGrantOrAnimate') {
    switch (effect.combatOp) {
      case 'grantCantBeBlocked':
      case 'grantCantBeBlockedByPowerAtMost2': {
        if (effect.powerDelta !== undefined || effect.toughnessDelta !== undefined) {
          next = addPtMod(next, sourceOid, oids, effect.powerDelta ?? 0, effect.toughnessDelta ?? 0, dur);
        }
        return grantCantBeBlocked(next, sourceOid, oids, dur);
      }
      case 'chooseOneKeyword': {
        const kw = effect.keywords?.[0];
        return kw !== undefined ? grantKeywords(next, sourceOid, oids, [kw], dur) : next;
      }
      case 'grantExalted':
        return oids.length === 0
          ? next
          : appendContinuous(next, {
              id: continuousEffectId(next.state.nextId),
              kind: 'abilityChange',
              layer: '6',
              affects: objectFilter({ oids: [...oids] }),
              addKeywords: [],
              removeKeywords: [],
              addKeywordAbilities: [],
              removeKeywordAbilities: [],
              addAbilities: [
                {
                  kind: 'triggered',
                  condition: 'controlledCreatureAttacksAlone',
                  effects: [
                    {
                      kind: 'pareto39bStepCombatCountersAndBoard',
                      mode: 'pumpGrantOrAnimate',
                      combatOp: 'pumpAndGrant',
                      stepScope: 'allCreaturesYouControl',
                      powerDelta: 1,
                      toughnessDelta: 1,
                    },
                  ],
                },
              ],
              prohibitActivation: false,
              removeAll: false,
              duration: dur,
              timestamp: next.state.nextId,
              sourceOid,
              enabledWhile: null,
            });
      case 'grantMelee':
      case 'grantFirebending':
        return addPtMod(next, sourceOid, oids, 1, 1, dur);
      case 'animateLandOrArtifact':
      case 'animateTreasures':
      case 'animateVehicle': {
        const bp = effect.scaleBy !== undefined ? scale : (effect.basePower ?? 3);
        const bt = effect.scaleBy !== undefined ? scale : (effect.baseToughness ?? 3);
        const subs = [
          ...(effect.subtype !== undefined ? [effect.subtype] : []),
          ...(effect.secondSubtype !== undefined ? [effect.secondSubtype] : []),
        ];
        next = animateObjects(next, sourceOid, oids, bp, bt, subs, dur, effect.keywords);
        if (
          effect.combatOp === 'animateLandOrArtifact' &&
          effect.stepScope === 'targetNonEquipmentArtifactYouControl'
        ) {
          for (const oid of oids) next = untapObject(next, oid);
        }
        return next;
      }
      case 'setBasePtDynamic': {
        if (effect.scaleBy === 'gyCreatures') {
          const t = 1 + scale;
          const p =
            tryObject(next.state, sourceOid)?.zone === 'battlefield' ? powerOf(next.state, sourceOid) : 0;
          return setBasePt(next, sourceOid, oids, p, t, 'permanent');
        }
        return setBasePt(next, sourceOid, oids, scale, scale, dur);
      }
      case 'doublePowerAndMustBeBlocked': {
        for (const oid of oids) {
          const p = Math.max(0, powerOf(next.state, oid));
          next = addPtMod(next, sourceOid, [oid], p, 0, 'endOfTurn');
        }
        return next;
      }
      case 'toxicConditionalPump': {
        for (const oid of oids) {
          const hasToxic = characteristicsOf(next.state, oid).keywordAbilities.some(
            (k) => k.kind === 'toxic',
          );
          const d = hasToxic ? 2 : 1;
          next = addPtMod(next, sourceOid, [oid], d, d, 'endOfTurn');
        }
        return next;
      }
      case 'scryConditionalCounter': {
        const oid = oids[0];
        if (oid === undefined) return next;
        if (evaluateInterveningCheck('scriedOrSurveilledThisTurn', next.state, sourceOid, controller)) {
          return placeCounters(next, oid, 'plusOnePlusOne', 1);
        }
        return addPtMod(next, sourceOid, [oid], 1, 1, 'endOfTurn');
      }
      case 'putCounterAndDrawIfCoven': {
        const oid = oids[0];
        if (oid !== undefined) next = placeCounters(next, oid, 'plusOnePlusOne', 1);
        if (evaluateInterveningCheck('coven', next.state, sourceOid, controller)) {
          next = drawCards(next, controller, 1);
        }
        return next;
      }
      case 'putCounterAndUnblockablePair': {
        next = placeCounters(next, sourceOid, 'plusOnePlusOne', 1);
        const pair = oids.includes(sourceOid) ? oids : [sourceOid, ...oids];
        return grantCantBeBlocked(next, sourceOid, pair, 'endOfTurn');
      }
      case 'putCounterAndTapAndMayCopy': {
        next = placeCounters(next, sourceOid, 'plusOnePlusOne', 1);
        for (const oid of oids) next = tapObject(next, oid);
        return next;
      }
      case 'putCounterAndTargetTrigger': {
        for (const oid of oids) next = placeCounters(next, oid, 'plusOnePlusOne', 1);
        return next;
      }
      case 'progressiveLineBuff': {
        for (let i = 0; i < oids.length; i += 1) {
          if (i > 0) next = addPtMod(next, sourceOid, [oids[i]!], i, i, 'endOfTurn');
        }
        return next;
      }
      case 'millAndAttackRandomPump': {
        next = millCards(next, controller, 1);
        const bonus = cardTypesInGraveyard(next.state, controller).size;
        next = grantKeywords(next, sourceOid, [sourceOid], ['indestructible'], 'endOfTurn');
        return addPtMod(next, sourceOid, [sourceOid], bonus, bonus, 'endOfTurn');
      }
      case 'preventCombatDamageAndVigilance': {
        const others = next.state.battlefield.filter(
          (oid) =>
            oid !== sourceOid &&
            controllerOf(next.state, oid) === controller &&
            isCreatureObject(next.state, oid),
        );
        return grantKeywords(next, sourceOid, others, ['vigilance'], 'endOfTurn');
      }
      case 'johanVigilance': {
        const team = next.state.battlefield.filter(
          (oid) => controllerOf(next.state, oid) === controller && isCreatureObject(next.state, oid),
        );
        return grantKeywords(next, sourceOid, team, ['vigilance'], 'endOfTurn');
      }
      case 'attachEquipment': {
        const equipOid = next.state.battlefield.find(
          (oid) => controllerOf(next.state, oid) === controller && hasSubtype(next.state, oid, 'Equipment'),
        );
        const creatureOid = oids[0];
        if (equipOid !== undefined && creatureOid !== undefined) {
          const eq = tryObject(next.state, equipOid);
          if (eq !== undefined) {
            next = withState(next, putObject(next.state, { ...eq, attachedTo: creatureOid }));
          }
        }
        return next;
      }
      case 'exploreThenMayCopy': {
        const top = playerOf(next.state, controller).library[0];
        if (top !== undefined) {
          const topObj = tryObject(next.state, top);
          if (topObj?.card.kind === 'land') {
            next = moveObject(next, top, 'hand');
          } else {
            next = placeCounters(next, sourceOid, 'plusOnePlusOne', 1);
          }
        }
        return next;
      }
      case 'copyTarget': {
        const tOid = oids[0];
        if (tOid !== undefined && tryObject(next.state, tOid)?.zone === 'battlefield') {
          const bp = effect.basePower ?? powerOf(next.state, tOid);
          const bt = effect.baseToughness ?? toughnessOf(next.state, tOid);
          next = setBasePt(next, sourceOid, [sourceOid], bp, bt, dur);
        }
        if (effect.keywords !== undefined) {
          next = grantKeywords(next, sourceOid, [sourceOid], effect.keywords, dur);
        }
        return next;
      }
      default: {
        const pd =
          effect.scaleBy !== undefined
            ? effect.toughnessDelta === 0
              ? scale
              : scale
            : (effect.powerDelta ?? 0);
        const td =
          effect.scaleBy !== undefined
            ? effect.toughnessDelta === 0
              ? 0
              : scale
            : (effect.toughnessDelta ?? 0);
        next = addPtMod(next, sourceOid, oids, pd, td, dur);
        if (effect.keywords !== undefined && effect.keywords.length > 0) {
          next = grantKeywords(next, sourceOid, oids, effect.keywords, dur);
        }
        return next;
      }
    }
  }

  if (effect.mode === 'countersAndProliferate') {
    const ck: CounterKind = effect.counter ?? 'plusOnePlusOne';
    const amt = effect.scaleBy !== undefined ? scale : (effect.counterCount ?? 1);

    switch (effect.counterOp) {
      case 'proliferate':
        return proliferateOnce(next, controller);
      case 'bolster': {
        const myCreatures = next.state.battlefield.filter(
          (oid) => controllerOf(next.state, oid) === controller && isCreatureObject(next.state, oid),
        );
        if (myCreatures.length === 0 || amt <= 0) return next;
        let minT = Number.POSITIVE_INFINITY;
        let pick = myCreatures[0]!;
        for (const oid of myCreatures) {
          const t = toughnessOf(next.state, oid);
          if (t < minT) {
            minT = t;
            pick = oid;
          }
        }
        return placeCounters(next, pick, 'plusOnePlusOne', amt);
      }
      case 'putEqualToEachToughness': {
        for (const oid of oids) {
          const t = Math.max(0, toughnessOf(next.state, oid));
          if (t > 0) next = placeCounters(next, oid, 'plusOnePlusOne', t);
        }
        return next;
      }
      case 'putAndMinusOpponentHand': {
        const addN = playerOf(next.state, controller).hand.length;
        const remN = playerOf(next.state, targetPlayerOf(target) ?? opponentOf(controller)).hand.length;
        if (addN > 0) next = placeCounters(next, sourceOid, 'plusOnePlusOne', addN);
        if (remN > 0) next = removeCounters(next, sourceOid, 'plusOnePlusOne', remN).trace;
        return next;
      }
      case 'putIfNoCounter': {
        const src = tryObject(next.state, sourceOid);
        if (src !== undefined && counterCount(src.counters, ck) === 0) {
          next = placeCounters(next, sourceOid, ck, amt);
        }
        return next;
      }
      case 'putAndCheckOddDraw': {
        next = placeCounters(next, sourceOid, ck, amt);
        const total = totalCountersOn(tryObject(next.state, sourceOid));
        if (total % 2 === 1) next = drawCards(next, controller, 2);
        return next;
      }
      case 'putAndMillByCounters': {
        next = placeCounters(next, sourceOid, ck, amt);
        const cnt = objCounters(next.state, sourceOid, ck);
        return cnt > 0 ? millCards(next, controller, cnt) : next;
      }
      case 'putAndDrawLoseByCounters': {
        next = placeCounters(next, sourceOid, ck, amt);
        const total = totalCountersOn(tryObject(next.state, sourceOid));
        if (total > 0) {
          next = drawCards(next, controller, total);
          next = loseLife(next, controller, total);
        }
        return next;
      }
      case 'putAndDrawSacAtThreshold': {
        next = placeCounters(next, sourceOid, ck, amt);
        const cnt = objCounters(next.state, sourceOid, ck);
        if (cnt > 0) next = drawCards(next, controller, cnt);
        if (cnt >= (effect.thresholdCount ?? 9)) next = sacrificePermanent(next, sourceOid, controller);
        return next;
      }
      case 'putAndDestroyAtThreshold': {
        next = placeCounters(next, sourceOid, ck, amt);
        const cnt = objCounters(next.state, sourceOid, ck);
        if (cnt >= (effect.thresholdCount ?? 5)) next = destroyPermanent(next, sourceOid, 'destroyEffect');
        return next;
      }
      case 'putAndPhaseOut': {
        next = placeCounters(next, sourceOid, ck, amt);
        return next;
      }
      case 'putAndUntap': {
        for (const oid of oids) {
          next = placeCounters(next, oid, ck, amt);
          next = untapObject(next, oid);
        }
        return next;
      }
      case 'putAndHaste': {
        for (const oid of oids) {
          if (amt > 0) next = placeCounters(next, oid, ck, amt);
          next = grantKeywords(next, sourceOid, [oid], ['haste'], 'endOfTurn');
        }
        return next;
      }
      case 'putAndDraw': {
        for (const oid of oids) next = placeCounters(next, oid, ck, amt);
        return drawCards(next, controller, 1);
      }
      case 'putAndAnimate': {
        for (const oid of oids) {
          next = placeCounters(next, oid, ck, amt);
          next = animateObjects(
            next,
            sourceOid,
            [oid],
            effect.basePower ?? 0,
            effect.baseToughness ?? 0,
            effect.subtype !== undefined ? [effect.subtype] : ['Elemental'],
            'permanent',
            effect.keywords,
          );
        }
        return next;
      }
      case 'putAndBecomeSubtypeCheckDraw': {
        for (const oid of oids) {
          next = placeCounters(next, oid, ck, amt);
          if (effect.subtype !== undefined) {
            next = appendContinuous(next, {
              id: continuousEffectId(next.state.nextId),
              kind: 'typeChange',
              layer: '4',
              affects: onlyObject(oid),
              addTypes: [],
              removeTypes: [],
              addSubtypes: [effect.subtype],
              removeAllSubtypes: false,
              duration: 'permanent',
              timestamp: next.state.nextId,
              sourceOid,
              enabledWhile: null,
            });
          }
        }
        if (
          effect.subtype !== undefined &&
          next.state.battlefield.filter(
            (oid) =>
              controllerOf(next.state, oid) === controller && hasSubtype(next.state, oid, effect.subtype!),
          ).length >= (effect.thresholdCount ?? 3)
        ) {
          next = drawCards(next, controller, 2);
        }
        return next;
      }
      case 'putFloodAndMakeIsland': {
        const active = next.state.turn.active;
        const land = next.state.battlefield.find(
          (oid) =>
            controllerOf(next.state, oid) === active &&
            hasCardType(next.state, oid, 'land') &&
            !hasSubtype(next.state, oid, 'Island'),
        );
        if (land !== undefined) {
          next = placeCounters(next, land, 'flood', 1);
          next = appendContinuous(next, {
            id: continuousEffectId(next.state.nextId),
            kind: 'typeChange',
            layer: '4',
            affects: onlyObject(land),
            addTypes: [],
            removeTypes: [],
            addSubtypes: ['Island'],
            removeAllSubtypes: true,
            duration: 'permanent',
            timestamp: next.state.nextId,
            sourceOid,
            enabledWhile: null,
          });
        }
        return next;
      }
      case 'eachPlayerMayPutAndAttackLock':
      case 'eachPlayerMayPutAndGoad': {
        for (const p of [controller, opponentOf(controller)] as const) {
          const c = next.state.battlefield.find(
            (oid) => controllerOf(next.state, oid) === p && isCreatureObject(next.state, oid),
          );
          if (c !== undefined) next = placeCounters(next, c, 'plusOnePlusOne', effect.counterCount ?? 2);
        }
        return next;
      }
      case 'moveOne':
      case 'moveBetweenControlled': {
        const dst = oids[0];
        if (dst === undefined) return next;
        const src =
          effect.counterOp === 'moveBetweenControlled'
            ? next.state.battlefield.find(
                (oid) =>
                  oid !== dst &&
                  controllerOf(next.state, oid) === controller &&
                  isCreatureObject(next.state, oid) &&
                  objCounters(next.state, oid, ck) > 0,
              )
            : sourceOid;
        if (src !== undefined && objCounters(next.state, src, ck) > 0) {
          next = removeCounters(next, src, ck, 1).trace;
          next = placeCounters(next, dst, ck, 1);
        }
        return next;
      }
      case 'moveAllFromSelf': {
        const dst = oids[0];
        const src = tryObject(next.state, sourceOid);
        if (dst === undefined || src === undefined) return next;
        for (const [k, v] of Object.entries(src.counters)) {
          if (typeof v !== 'number' || v <= 0) continue;
          next = removeCounters(next, sourceOid, k as CounterKind, v).trace;
          next = placeCounters(next, dst, k as CounterKind, v);
        }
        return next;
      }
      case 'removeOne': {
        for (const oid of oids) {
          if (objCounters(next.state, oid, ck) > 0) {
            next = removeCounters(next, oid, ck, amt).trace;
          }
        }
        return next;
      }
      case 'removeAll':
      case 'removeAllIfAllLandsIslands': {
        const targets =
          effect.counterOp === 'removeAllIfAllLandsIslands'
            ? next.state.battlefield.filter((oid) => hasCardType(next.state, oid, 'land'))
            : oids.length > 0
              ? oids
              : [sourceOid];
        for (const oid of targets) {
          const cur = objCounters(next.state, oid, ck);
          if (cur > 0) next = removeCounters(next, oid, ck, cur).trace;
        }
        return next;
      }
      case 'removeOneDrawAndSacIfZero': {
        const cur = objCounters(next.state, sourceOid, ck);
        if (cur > 0) {
          next = removeCounters(next, sourceOid, ck, 1).trace;
          next = drawCards(next, controller, 1);
        }
        if (objCounters(next.state, sourceOid, ck) === 0) {
          next = sacrificePermanent(next, sourceOid, controller);
          next = gainLife(next, controller, 4, false);
        }
        return next;
      }
      case 'removeOneWinHighestLifeIfZero': {
        const cur = objCounters(next.state, sourceOid, ck);
        if (cur > 0) next = removeCounters(next, sourceOid, ck, 1).trace;
        if (objCounters(next.state, sourceOid, ck) === 0) {
          const myLife = playerOf(next.state, controller).life;
          const oppLife = playerOf(next.state, opponentOf(controller)).life;
          if (myLife > oppLife && canPlayerWinGame(next.state, controller)) {
            return endGameWith(next, controller, opponentOf(controller), 'spellOrAbility');
          }
          if (oppLife > myLife && canPlayerWinGame(next.state, opponentOf(controller))) {
            return endGameWith(next, opponentOf(controller), controller, 'spellOrAbility');
          }
          return endGameWith(next, null, null, 'spellOrAbility');
        }
        return next;
      }
      case 'removeAllAndAddColorless': {
        next = tapObject(next, sourceOid);
        const cur = objCounters(next.state, sourceOid, ck);
        if (cur > 0) {
          next = removeCounters(next, sourceOid, ck, cur).trace;
          next = addManaToPool(next, controller, sourceOid, 'C', cur);
        }
        return next;
      }
      case 'removeOneAndGrantChoice': {
        if (objCounters(next.state, sourceOid, ck) > 0) {
          next = removeCounters(next, sourceOid, ck, 1).trace;
          const kw = effect.keywords?.[0] ?? 'flying';
          next = grantKeywords(next, sourceOid, oids, [kw], 'endOfTurn');
        }
        return next;
      }
      case 'removeThreeAndTeamPumpVigilance': {
        let remaining = 3;
        for (const oid of next.state.battlefield) {
          if (remaining <= 0) break;
          if (controllerOf(next.state, oid) !== controller) continue;
          const have = objCounters(next.state, oid, ck);
          const take = Math.min(have, remaining);
          if (take > 0) {
            next = removeCounters(next, oid, ck, take).trace;
            remaining -= take;
          }
        }
        if (remaining === 0) {
          const team = next.state.battlefield.filter(
            (oid) => controllerOf(next.state, oid) === controller && isCreatureObject(next.state, oid),
          );
          for (const oid of team) next = placeCounters(next, oid, 'plusOnePlusOne', 1);
          next = grantKeywords(next, sourceOid, team, ['vigilance'], 'endOfTurn');
        }
        return next;
      }
      case 'winAtThreshold': {
        const cur = objCounters(next.state, sourceOid, ck);
        if (cur >= (effect.thresholdCount ?? 10) && canPlayerWinGame(next.state, controller)) {
          return endGameWith(next, controller, opponentOf(controller), 'spellOrAbility');
        }
        return next;
      }
      case 'destroyEqualToCounters': {
        const n = objCounters(next.state, sourceOid, ck);
        const matches = next.state.battlefield.filter((oid) => {
          const obj = tryObject(next.state, oid);
          return obj !== undefined && isCreatureObject(next.state, oid) && cardManaValue(obj.card) === n;
        });
        for (const oid of matches) next = destroyPermanent(next, oid, 'destroyEffect');
        return next;
      }
      case 'exileMvAtMostCounters': {
        const n = objCounters(next.state, sourceOid, ck);
        next = moveObject(next, sourceOid, 'exile');
        const bfMatches = next.state.battlefield.filter((oid) => {
          const obj = tryObject(next.state, oid);
          return (
            obj !== undefined &&
            (isCreatureObject(next.state, oid) || hasCardType(next.state, oid, 'planeswalker')) &&
            cardManaValue(obj.card) <= n
          );
        });
        for (const oid of bfMatches) next = moveObject(next, oid, 'exile');
        for (const p of [0, 1] as const) {
          const gyMatches = playerOf(next.state, p).graveyard.filter((oid) => {
            const obj = tryObject(next.state, oid);
            return (
              obj !== undefined &&
              (obj.card.kind === 'creature' || obj.card.kind === 'planeswalker') &&
              cardManaValue(obj.card) <= n
            );
          });
          for (const oid of gyMatches) next = moveObject(next, oid, 'exile');
        }
        return next;
      }
      case 'corrosionRustSweep': {
        const opp = targetPlayerOf(target) ?? opponentOf(controller);
        const oppArts = next.state.battlefield.filter(
          (oid) => controllerOf(next.state, oid) === opp && hasCardType(next.state, oid, 'artifact'),
        );
        for (const oid of oppArts) next = placeCounters(next, oid, ck, 1);
        const toDestroy = next.state.battlefield.filter((oid) => {
          const obj = tryObject(next.state, oid);
          return (
            obj !== undefined &&
            hasCardType(next.state, oid, 'artifact') &&
            cardManaValue(obj.card) <= counterCount(obj.counters, ck)
          );
        });
        for (const oid of toDestroy) next = destroyPermanent(next, oid, 'destroyEffect');
        return next;
      }
      case 'tapForEachFadeCounter': {
        const n = objCounters(next.state, sourceOid, ck);
        const active = next.state.turn.active;
        const untapped = next.state.battlefield.filter(
          (oid) =>
            controllerOf(next.state, oid) === active &&
            tryObject(next.state, oid)?.tapped === false &&
            (hasCardType(next.state, oid, 'artifact') ||
              isCreatureObject(next.state, oid) ||
              hasCardType(next.state, oid, 'land')),
        );
        for (const oid of untapped.slice(0, n)) next = tapObject(next, oid);
        return next;
      }
      default: {
        for (const oid of oids) {
          if (amt > 0) next = placeCounters(next, oid, ck, amt);
        }
        return next;
      }
    }
  }

  // tapUntapGoadPhaseOrControl
  const active = next.state.turn.active;
  const opp = opponentOf(controller);
  switch (effect.boardOp) {
    case 'tap': {
      for (const oid of oids) next = tapObject(next, oid);
      return next;
    }
    case 'untap': {
      for (const oid of oids) next = untapObject(next, oid);
      return next;
    }
    case 'activePlayerUntapsOneLand': {
      const land = next.state.battlefield.find(
        (oid) =>
          controllerOf(next.state, oid) === active &&
          hasCardType(next.state, oid, 'land') &&
          tryObject(next.state, oid)?.tapped === true,
      );
      return land !== undefined ? untapObject(next, land) : next;
    }
    case 'activePlayerUntapsByGraveyard': {
      const n = playerOf(next.state, active).graveyard.length;
      const tapped = next.state.battlefield.filter(
        (oid) => controllerOf(next.state, oid) === active && tryObject(next.state, oid)?.tapped === true,
      );
      for (const oid of tapped.slice(0, n)) next = untapObject(next, oid);
      return next;
    }
    case 'sandsOfTimeSwapTap': {
      const eligible = next.state.battlefield.filter(
        (oid) =>
          controllerOf(next.state, oid) === active &&
          (hasCardType(next.state, oid, 'artifact') ||
            isCreatureObject(next.state, oid) ||
            hasCardType(next.state, oid, 'land')),
      );
      const states = eligible.map((oid) => ({ oid, tapped: tryObject(next.state, oid)?.tapped === true }));
      for (const item of states) {
        next = item.tapped ? untapObject(next, item.oid) : tapObject(next, item.oid);
      }
      return next;
    }
    case 'untapAllLandsCantCast': {
      for (const oid of next.state.battlefield) {
        if (controllerOf(next.state, oid) === controller && hasCardType(next.state, oid, 'land')) {
          next = untapObject(next, oid);
        }
      }
      return next;
    }
    case 'untapEquippedCreature': {
      const attached = tryObject(next.state, sourceOid)?.attachedTo;
      return attached !== undefined ? untapObject(next, attached) : next;
    }
    case 'activePlayerGainsControl':
      return changeControl(next, sourceOid, sourceOid, active, 'permanent');
    case 'activePlayerUntapsAndGainsControl': {
      next = untapObject(next, sourceOid);
      return changeControl(next, sourceOid, sourceOid, active, 'permanent');
    }
    case 'activePlayerGainsControlUntapCounterHaste': {
      next = changeControl(next, sourceOid, sourceOid, active, 'permanent');
      next = untapObject(next, sourceOid);
      next = placeCounters(next, sourceOid, 'plusOnePlusOne', 1);
      return grantKeywords(next, sourceOid, [sourceOid], ['haste'], 'endOfTurn');
    }
    case 'targetOpponentGainsControlAndCounter': {
      const dstP = targetPlayerOf(target) ?? opp;
      next = changeControl(next, sourceOid, sourceOid, dstP, 'permanent');
      return placeCounters(next, sourceOid, effect.counter ?? 'charge', 1);
    }
    case 'leftPlayerGainsControl':
      return changeControl(next, sourceOid, sourceOid, opp, 'permanent');
    case 'threatenTargetCreature': {
      const oid = oids[0];
      if (oid === undefined) return next;
      next = untapObject(next, oid);
      next = changeControl(next, sourceOid, oid, controller, 'endOfTurn');
      return grantKeywords(next, sourceOid, [oid], ['haste'], 'endOfTurn');
    }
    case 'highestCountPlayerGainsControl': {
      const countFor = (p: PlayerId): number => {
        if (effect.namedCard === 'hand') return playerOf(next.state, p).hand.length;
        if (effect.namedCard === 'life') return playerOf(next.state, p).life;
        return next.state.battlefield.filter(
          (oid) =>
            controllerOf(next.state, oid) === p &&
            (effect.subtype !== undefined
              ? hasSubtype(next.state, oid, effect.subtype)
              : isCreatureObject(next.state, oid)),
        ).length;
      };
      const c0 = countFor(0);
      const c1 = countFor(1);
      if (c0 > c1) return changeControl(next, sourceOid, sourceOid, 0, 'permanent');
      if (c1 > c0) return changeControl(next, sourceOid, sourceOid, 1, 'permanent');
      return next;
    }
    case 'lowestLifePlayerGainsControl': {
      const l0 = playerOf(next.state, 0).life;
      const l1 = playerOf(next.state, 1).life;
      const winner: PlayerId = l0 < l1 ? 0 : l1 < l0 ? 1 : controller;
      return changeControl(next, sourceOid, sourceOid, winner, 'permanent');
    }
    case 'chaosMoonOddEven': {
      const total = next.state.battlefield.length;
      const delta = total % 2 === 1 ? 1 : -1;
      const redCreatures = next.state.battlefield.filter(
        (oid) => isCreatureObject(next.state, oid) && characteristicsOf(next.state, oid).colors.includes('R'),
      );
      return addPtMod(next, sourceOid, redCreatures, delta, delta, 'endOfTurn');
    }
    case 'flipCoinBounceSelf': {
      const coin = flipCoin(next);
      next = coin.trace;
      return !coin.won ? moveObject(next, sourceOid, 'hand') : next;
    }
    case 'flipCoinFuseCounter': {
      const coin = flipCoin(next);
      next = coin.trace;
      const ck = effect.counter ?? 'charge';
      return coin.won ? placeCounters(next, sourceOid, ck, 1) : removeCounters(next, sourceOid, ck, 1).trace;
    }
    case 'peaceInOurTimeCombatDraw': {
      next = drawCards(next, active, 1);
      return placeCounters(next, sourceOid, effect.counter ?? 'charge', 1);
    }
    default:
      return next;
  }
}

function applyLibraryCardFlowAndKinship(effect: LibraryKinshipEffect, ctx: ApplyContext): Trace {
  const { controller, sourceOid, target } = ctx;
  let next = ctx.trace;
  if (
    !evaluateInterveningCheck(effect.interveningCheck, next.state, sourceOid, controller, {
      subtype: effect.subtype,
      counter: effect.counter,
      thresholdCount: effect.thresholdCount,
    })
  ) {
    return next;
  }

  if (effect.optionalManaCost !== undefined) {
    const res = tryPayMana(next, controller, effect.optionalManaCost);
    if (!res.paid) return next;
    next = res.trace;
  }
  if (effect.optionalLifeCost !== undefined) {
    const res = tryPayLife(next, controller, effect.optionalLifeCost);
    if (!res.paid) return next;
    next = res.trace;
  }

  const opp = opponentOf(controller);
  const active = next.state.turn.active;
  const scale = evaluateDynamicScale(effect.scaleBy, next.state, sourceOid, controller, target, {
    subtype: effect.subtype,
    counter: effect.counter,
  });

  if (effect.mode === 'kinship') {
    const top = playerOf(next.state, controller).library[0];
    if (top === undefined) return next;
    const topCard = tryObject(next.state, top)?.card;
    const srcSubtypes =
      tryObject(next.state, sourceOid)?.zone === 'battlefield'
        ? characteristicsOf(next.state, sourceOid).subtypes
        : [];
    const topSubtypes = topCard !== undefined && 'subtypes' in topCard ? topCard.subtypes : [];
    const shares = topSubtypes.some((st) => srcSubtypes.includes(st));
    if (!shares) return next;

    switch (effect.kinshipOutcome) {
      case 'damageEachCreature': {
        for (const oid of next.state.battlefield) {
          if (isCreatureObject(next.state, oid)) {
            next = dealNoncombat(next, sourceOid, controller, { kind: 'permanent', oid }, effect.amount ?? 2);
          }
        }
        return next;
      }
      case 'putCounterSelf':
        return placeCounters(next, sourceOid, 'plusOnePlusOne', effect.amount ?? 1);
      case 'wheelDiscardDraw4': {
        for (const p of [controller, opp] as const) {
          const hand = [...playerOf(next.state, p).hand];
          if (hand.length > 0) next = discardFromHand(next, p, hand, null);
          next = drawCards(next, p, 4);
        }
        return next;
      }
      case 'teamFlying': {
        const team = next.state.battlefield.filter(
          (oid) => controllerOf(next.state, oid) === controller && isCreatureObject(next.state, oid),
        );
        return grantKeywords(next, sourceOid, team, ['flying'], 'endOfTurn');
      }
      case 'freeCastOrPlay':
        return moveObject(next, top, 'battlefield', { controller });
      case 'eachOpponentMills':
        return millCards(next, opp, effect.amount ?? 3);
      case 'pumpSelf':
        return addPtMod(
          next,
          sourceOid,
          [sourceOid],
          effect.powerDelta ?? 1,
          effect.toughnessDelta ?? 1,
          'endOfTurn',
        );
      case 'pumpAndKeywordsSelf': {
        next = addPtMod(
          next,
          sourceOid,
          [sourceOid],
          effect.powerDelta ?? 2,
          effect.toughnessDelta ?? 2,
          'endOfTurn',
        );
        return grantKeywords(
          next,
          sourceOid,
          [sourceOid],
          effect.keywords ?? ['flying', 'vigilance'],
          'endOfTurn',
        );
      }
      case 'eachOpponentDiscards': {
        const h = playerOf(next.state, opp).hand[0];
        return h !== undefined ? discardFromHand(next, opp, [h], null) : next;
      }
      case 'gainLife':
        return gainLife(next, controller, effect.amount ?? 4, false);
      case 'eachOpponentLosesLife':
        return loseLife(next, opp, effect.amount ?? 2);
      default:
        return next;
    }
  }

  if (effect.mode === 'lookRevealOrImpulseExile') {
    switch (effect.libraryOp) {
      case 'heraldsHornTopChosenType': {
        const top = playerOf(next.state, controller).library[0];
        const chosen = tryObject(next.state, sourceOid)?.chosenCreatureType;
        if (top !== undefined) {
          const card = tryObject(next.state, top)?.card;
          if (card?.kind === 'creature' && (chosen === undefined || card.subtypes.includes(chosen))) {
            next = moveObject(next, top, 'hand');
          }
        }
        return next;
      }
      case 'countrysideCrusherMillLands': {
        while (true) {
          const top = playerOf(next.state, controller).library[0];
          if (top === undefined) break;
          if (tryObject(next.state, top)?.card.kind !== 'land') break;
          next = moveObject(next, top, 'graveyard');
        }
        return next;
      }
      case 'sinProdderRevealOrDamage': {
        const top = playerOf(next.state, controller).library[0];
        if (top !== undefined) next = moveObject(next, top, 'hand');
        return next;
      }
      case 'impulseExileTopX':
      case 'impulseExileTopFaceDown':
      case 'impulseExileTopUntilNextCombat': {
        const n = effect.scaleBy !== undefined ? scale : (effect.amount ?? 1);
        const exiled: ObjectId[] = [];
        for (let i = 0; i < n; i += 1) {
          const top = playerOf(next.state, controller).library[0];
          if (top === undefined) break;
          next = moveObject(next, top, 'exile');
          exiled.push(top);
        }
        return exiled.length > 0 ? grantExileCastsThisTurn(next, controller, exiled) : next;
      }
      case 'scryThenImpulseExileAndPump': {
        const top = playerOf(next.state, controller).library[0];
        if (top !== undefined) {
          const mv = cardManaValue(tryObject(next.state, top)!.card);
          next = moveObject(next, top, 'exile');
          next = grantExileCastsThisTurn(next, controller, [top]);
          const tOid = targetOidOf(target);
          if (tOid !== undefined && mv > 0) {
            next = addPtMod(next, sourceOid, [tOid], mv, 0, 'endOfTurn');
          }
        }
        return next;
      }
      case 'lookTopXPutPermanentMvAtMost3': {
        next = placeCounters(next, sourceOid, 'time', 1);
        const x = objCounters(next.state, sourceOid, 'time');
        const topCards = playerOf(next.state, controller).library.slice(0, x);
        const pick = topCards.find((oid) => {
          const c = tryObject(next.state, oid)?.card;
          return (
            c !== undefined &&
            c.kind !== 'land' &&
            c.kind !== 'instant' &&
            c.kind !== 'sorcery' &&
            cardManaValue(c) <= 3
          );
        });
        if (pick !== undefined) next = moveObject(next, pick, 'battlefield', { controller });
        return next;
      }
      case 'lookTop4RevealCreaturePowerAtMost3': {
        const top4 = playerOf(next.state, controller).library.slice(0, 4);
        const pick = top4.find((oid) => {
          const c = tryObject(next.state, oid)?.card;
          return c?.kind === 'creature' && c.power <= 3;
        });
        if (pick !== undefined) next = moveObject(next, pick, 'hand');
        return next;
      }
      case 'revealUntilLandToHand': {
        const lib = playerOf(next.state, controller).library;
        const found = lib.find((oid) => tryObject(next.state, oid)?.card.kind === 'land');
        if (found !== undefined) next = moveObject(next, found, 'hand');
        return next;
      }
      case 'revealUntilTwoLandsToBfSacEndStep': {
        const found: ObjectId[] = [];
        for (const oid of playerOf(next.state, controller).library) {
          if (tryObject(next.state, oid)?.card.kind === 'land') {
            found.push(oid);
            if (found.length === 2) break;
          }
        }
        for (const oid of found) next = moveObject(next, oid, 'battlefield', { controller });
        return next;
      }
      case 'revealTopXDistinctPowerCreaturesVehicles': {
        const x = scale;
        const topX = playerOf(next.state, controller).library.slice(0, x);
        const seenPowers = new Set<number>();
        for (const oid of topX) {
          const c = tryObject(next.state, oid)?.card;
          if (c?.kind === 'creature' && !seenPowers.has(c.power)) {
            seenPowers.add(c.power);
            next = moveObject(next, oid, 'hand');
          }
        }
        return next;
      }
      case 'revealTop4SubtypeToHand': {
        const top4 = playerOf(next.state, controller).library.slice(0, 4);
        for (const oid of top4) {
          const c = tryObject(next.state, oid)?.card;
          if (
            c !== undefined &&
            'subtypes' in c &&
            effect.subtype !== undefined &&
            c.subtypes.includes(effect.subtype)
          ) {
            next = moveObject(next, oid, 'hand');
          }
        }
        return next;
      }
      case 'discoverN':
      case 'exileUntilNonlandCastIfMvAtMostLifeGained': {
        const capMv =
          effect.libraryOp === 'discoverN'
            ? (effect.amount ?? 6)
            : (next.state.turn.lifeGainedThisTurn?.[controller] ?? 0);
        const found = playerOf(next.state, controller).library.find((oid) => {
          const c = tryObject(next.state, oid)?.card;
          return c !== undefined && c.kind !== 'land' && cardManaValue(c) <= capMv;
        });
        if (found !== undefined) next = moveObject(next, found, 'hand');
        return next;
      }
      case 'exileUntilNonlandOppCastFree': {
        const tPlayer = targetPlayerOf(target) ?? opp;
        const found = playerOf(next.state, tPlayer).library.find(
          (oid) => tryObject(next.state, oid)?.card.kind !== 'land',
        );
        if (found !== undefined) {
          next = moveObject(next, found, 'exile');
          next = grantExileCastsThisTurn(next, controller, [found]);
        }
        return next;
      }
      case 'partyThrasherDiscardExileTwoChooseOne': {
        const disc = tryDiscardN(next, controller, 1);
        if (!disc.paid) return next;
        next = disc.trace;
        const top2 = playerOf(next.state, controller).library.slice(0, 2);
        for (const oid of top2) next = moveObject(next, oid, 'exile');
        if (top2[0] !== undefined) next = grantExileCastsThisTurn(next, controller, [top2[0]]);
        return next;
      }
      case 'omnathLookTopThreePips': {
        const top = playerOf(next.state, controller).library[0];
        if (top !== undefined) next = moveObject(next, top, 'hand');
        return next;
      }
      case 'exileTopFaceDown': {
        const top = playerOf(next.state, controller).library[0];
        if (top !== undefined) next = moveObject(next, top, 'exile');
        return next;
      }
      case 'corruptedOpponentsExileTopFaceDown': {
        if ((playerOf(next.state, opp).poison ?? 0) >= 3) {
          const top = playerOf(next.state, opp).library[0];
          if (top !== undefined) {
            next = moveObject(next, top, 'exile');
            next = grantExileCastsIndefinitely(next, controller, [top]);
          }
        }
        return next;
      }
      case 'keenDuelistRevealAndLoseMvLife': {
        const tPlayer = targetPlayerOf(target) ?? opp;
        const myTop = playerOf(next.state, controller).library[0];
        const oppTop = playerOf(next.state, tPlayer).library[0];
        const myMv = myTop !== undefined ? cardManaValue(tryObject(next.state, myTop)!.card) : 0;
        const oppMv = oppTop !== undefined ? cardManaValue(tryObject(next.state, oppTop)!.card) : 0;
        if (oppMv > 0) next = loseLife(next, controller, oppMv);
        if (myMv > 0) next = loseLife(next, tPlayer, myMv);
        if (myTop !== undefined) next = moveObject(next, myTop, 'hand');
        if (oppTop !== undefined) next = moveObject(next, oppTop, 'hand');
        return next;
      }
      case 'parleyRevealDrawCounterSelf': {
        let nonlands = 0;
        for (const p of [controller, opp] as const) {
          const top = playerOf(next.state, p).library[0];
          if (top !== undefined && tryObject(next.state, top)?.card.kind !== 'land') nonlands += 1;
          next = drawCards(next, p, 1);
        }
        if (nonlands > 0) next = placeCounters(next, sourceOid, 'plusOnePlusOne', nonlands);
        return next;
      }
      case 'fightRiggingCounterAndPlayExiled': {
        const tOid = targetOidOf(target);
        if (tOid !== undefined) next = placeCounters(next, tOid, 'plusOnePlusOne', 1);
        return next;
      }
      case 'cemeteryTamperingMillAndPlayExiled':
        return millCards(next, controller, 3);
      case 'valakutExplorationDumpExiledDamage': {
        const linked = tryObject(next.state, sourceOid)?.linkedExile ?? [];
        for (const ref of linked) next = moveObject(next, ref.oid, 'graveyard');
        if (linked.length > 0) {
          next = dealNoncombat(next, sourceOid, controller, { kind: 'player', player: opp }, linked.length);
        }
        return next;
      }
      case 'manifestTopYourLibrary':
      case 'cloakTopYourLibrary':
      case 'manifestTopActivePlayerLibrary': {
        const libOwner = effect.libraryOp === 'manifestTopActivePlayerLibrary' ? active : controller;
        const top = playerOf(next.state, libOwner).library[0];
        if (top !== undefined) {
          next = moveObject(next, top, 'battlefield', { controller });
        }
        return next;
      }
      default:
        return next;
    }
  }

  if (effect.mode === 'searchOrPutFromHand') {
    switch (effect.searchOp) {
      case 'activePlayerLose3SearchToHand': {
        next = loseLife(next, active, 3);
        const found = playerOf(next.state, active).library[0];
        if (found !== undefined) next = moveObject(next, found, 'hand');
        return shuffleLibrary(next, active);
      }
      case 'payLifeSearchToTop':
        return shuffleLibrary(next, controller);
      case 'searchBasicLandToBfTapped': {
        const found = playerOf(next.state, controller).library.find((oid) => {
          const c = tryObject(next.state, oid)?.card;
          return (
            c?.kind === 'land' &&
            c.supertypes?.includes('basic') === true &&
            (effect.subtype === undefined || c.subtypes.includes(effect.subtype))
          );
        });
        if (found !== undefined) {
          next = moveObject(next, found, 'battlefield', { controller, tapped: true });
        }
        return shuffleLibrary(next, controller);
      }
      case 'searchLibraryOrGySubtypeToBf': {
        const found =
          playerOf(next.state, controller).library.find((oid) => {
            const c = tryObject(next.state, oid)?.card;
            return (
              c !== undefined &&
              'subtypes' in c &&
              effect.subtype !== undefined &&
              c.subtypes.includes(effect.subtype)
            );
          }) ??
          playerOf(next.state, controller).graveyard.find((oid) => {
            const c = tryObject(next.state, oid)?.card;
            return (
              c !== undefined &&
              'subtypes' in c &&
              effect.subtype !== undefined &&
              c.subtypes.includes(effect.subtype)
            );
          });
        if (found !== undefined) next = moveObject(next, found, 'battlefield', { controller });
        return shuffleLibrary(next, controller);
      }
      case 'putCreatureFromHandToBf':
      case 'putSubtypeFromHandToBfAndWinCheck': {
        const found = playerOf(next.state, controller).hand.find((oid) => {
          const c = tryObject(next.state, oid)?.card;
          return (
            c?.kind === 'creature' && (effect.subtype === undefined || c.subtypes.includes(effect.subtype))
          );
        });
        if (found !== undefined) next = moveObject(next, found, 'battlefield', { controller });
        if (effect.searchOp === 'putSubtypeFromHandToBfAndWinCheck' && effect.subtype !== undefined) {
          const cnt = next.state.battlefield.filter(
            (oid) =>
              controllerOf(next.state, oid) === controller && hasSubtype(next.state, oid, effect.subtype!),
          ).length;
          if (cnt >= (effect.thresholdCount ?? 13) && canPlayerWinGame(next.state, controller)) {
            return endGameWith(next, controller, opponentOf(controller), 'spellOrAbility');
          }
        }
        return next;
      }
      default:
        return next;
    }
  }

  // drawDiscardMillSurveil
  const amt = effect.scaleBy !== undefined ? scale : (effect.amount ?? 1);
  switch (effect.cardFlowOp) {
    case 'draw':
    case 'drawDynamic':
      return amt > 0 ? drawCards(next, controller, amt) : next;
    case 'activePlayerDraws':
      return drawCards(next, active, amt);
    case 'eachPlayerOtherThanActiveDrawsPerCurse':
      return amt > 0 ? drawCards(next, opponentOf(active), amt) : next;
    case 'drawAndLoseLife':
    case 'drawAndLoseLifeDynamic': {
      if (amt > 0) next = drawCards(next, controller, amt);
      const loss = effect.scaleBy !== undefined ? amt : (effect.secondAmount ?? amt);
      return loss > 0 ? loseLife(next, controller, loss) : next;
    }
    case 'drawAndBlight': {
      next = drawCards(next, controller, amt);
      const myC = next.state.battlefield.find(
        (oid) => controllerOf(next.state, oid) === controller && isCreatureObject(next.state, oid),
      );
      if (myC !== undefined) next = placeCounters(next, myC, 'minusOneMinusOne', effect.secondAmount ?? 1);
      return next;
    }
    case 'drawAndRemoveCounters': {
      next = drawCards(next, controller, amt);
      return removeCounters(next, sourceOid, effect.counter ?? 'charge', effect.secondAmount ?? 2).trace;
    }
    case 'drawThenDiscard':
    case 'drawThenDiscardUnless5DistinctLands': {
      next = drawCards(next, controller, amt);
      if (effect.cardFlowOp === 'drawThenDiscardUnless5DistinctLands') {
        const landNames = new Set(
          next.state.battlefield
            .filter(
              (oid) => controllerOf(next.state, oid) === controller && hasCardType(next.state, oid, 'land'),
            )
            .map((oid) => characteristicsOf(next.state, oid).name),
        );
        if (landNames.size >= 5) return next;
      }
      const h = playerOf(next.state, controller).hand[0];
      return h !== undefined ? discardFromHand(next, controller, [h], null) : next;
    }
    case 'drawToTen': {
      const diff = Math.max(0, 10 - playerOf(next.state, controller).hand.length);
      return diff > 0 ? drawCards(next, controller, diff) : next;
    }
    case 'discard': {
      const disc = tryDiscardN(next, controller, amt);
      return disc.trace;
    }
    case 'discardHandDrawN': {
      const hand = [...playerOf(next.state, controller).hand];
      if (hand.length > 0) next = discardFromHand(next, controller, hand, null);
      return drawCards(next, controller, effect.amount ?? 2);
    }
    case 'mill':
    case 'millDynamic': {
      const p =
        effect.target !== undefined
          ? (targetPlayerOf(target) ?? opp)
          : effect.scaleBy === 'lifeGainedThisTurn'
            ? opp
            : controller;
      return amt > 0 ? millCards(next, p, amt) : next;
    }
    case 'surveil':
    case 'surveilDynamic':
    case 'surveilLifeGainedToHand':
    case 'scry':
      return next;
    case 'connive': {
      next = drawCards(next, controller, 1);
      const h = playerOf(next.state, controller).hand[0];
      if (h !== undefined) {
        const nonland = tryObject(next.state, h)?.card.kind !== 'land';
        next = discardFromHand(next, controller, [h], null);
        const tOid = targetOidOf(target) ?? sourceOid;
        if (nonland && tryObject(next.state, tOid)?.zone === 'battlefield') {
          next = placeCounters(next, tOid, 'plusOnePlusOne', 1);
        }
      }
      if (effect.keywords !== undefined && effect.keywords.length > 0) {
        const tOid = targetOidOf(target) ?? sourceOid;
        next = grantKeywords(next, sourceOid, [tOid], effect.keywords, 'endOfTurn');
      }
      return next;
    }
    case 'tallymanMorbidDrawLose': {
      const died = (next.state.turn.battlefieldDeparturesThisTurn ?? []).filter(
        (d) => d.creature && d.died,
      ).length;
      const n = died >= 7 ? 7 : 1;
      next = drawCards(next, controller, n);
      return loseLife(next, controller, n);
    }
    case 'betorToughnessTiers': {
      const myC = next.state.battlefield.filter(
        (oid) => controllerOf(next.state, oid) === controller && isCreatureObject(next.state, oid),
      );
      const totalT = myC.reduce((s, oid) => s + Math.max(0, toughnessOf(next.state, oid)), 0);
      if (totalT >= 10) next = drawCards(next, controller, 1);
      if (totalT >= 20) {
        for (const oid of myC) next = untapObject(next, oid);
      }
      if (totalT >= 40) {
        const loss = Math.ceil(playerOf(next.state, opp).life / 2);
        if (loss > 0) next = loseLife(next, opp, loss);
      }
      return next;
    }
    case 'secondDoctorEachPlayerMayDraw': {
      next = drawCards(next, controller, 1);
      return drawCards(next, opp, 1);
    }
    case 'kynaiosDrawAndLandDrop': {
      next = drawCards(next, controller, 1);
      for (const p of [controller, opp] as const) {
        const land = playerOf(next.state, p).hand.find(
          (oid) => tryObject(next.state, oid)?.card.kind === 'land',
        );
        if (land !== undefined) {
          next = moveObject(next, land, 'battlefield', { controller: p });
        } else if (p !== controller) {
          next = drawCards(next, p, 1);
        }
      }
      return next;
    }
    case 'activePlayerLosesLifeAndDiscards': {
      next = loseLife(next, active, effect.amount ?? 1);
      const h = playerOf(next.state, active).hand[0];
      return h !== undefined ? discardFromHand(next, active, [h], null) : next;
    }
    case 'discardLoseLifeAndSacCreature': {
      const h = playerOf(next.state, controller).hand[0];
      if (h !== undefined) next = discardFromHand(next, controller, [h], null);
      next = loseLife(next, controller, 2);
      const c = next.state.battlefield.find(
        (oid) => controllerOf(next.state, oid) === controller && isCreatureObject(next.state, oid),
      );
      return c !== undefined ? sacrificePermanent(next, c, controller) : next;
    }
    case 'exileCardFromYourGraveyard': {
      const gy = playerOf(next.state, controller).graveyard[0];
      return gy !== undefined ? moveObject(next, gy, 'exile') : next;
    }
    case 'drawIfInitiativeAndDungeon':
      return drawCards(next, controller, 1);
    case 'sarekFederationDrawAndPump': {
      if (amt > 0) next = drawCards(next, controller, amt);
      if (amt >= 3) {
        const team = next.state.battlefield.filter(
          (oid) => controllerOf(next.state, oid) === controller && isCreatureObject(next.state, oid),
        );
        for (const oid of team) next = placeCounters(next, oid, 'plusOnePlusOne', 2);
      }
      return next;
    }
    case 'wondrousCrucibleMillExileCopyCast': {
      next = millCards(next, controller, 2);
      const nonland = playerOf(next.state, controller).graveyard.find(
        (oid) => tryObject(next.state, oid)?.card.kind !== 'land',
      );
      if (nonland !== undefined) next = moveObject(next, nonland, 'exile');
      return next;
    }
    case 'amplifireRevealCreatureDoublePt': {
      const found = playerOf(next.state, controller).library.find(
        (oid) => tryObject(next.state, oid)?.card.kind === 'creature',
      );
      if (found !== undefined) {
        const c = tryObject(next.state, found)?.card;
        if (c?.kind === 'creature') {
          next = setBasePt(next, sourceOid, [sourceOid], c.power * 2, c.toughness * 2, 'endOfTurn');
        }
      }
      return next;
    }
    case 'keeperOfDarkPactsDoublingDrawLose': {
      next = loseLife(next, controller, 1);
      return drawCards(next, controller, 1);
    }
    default:
      return next;
  }
}

function applyGraveyardRemovalAndBlink(effect: GyRemovalBlinkEffect, ctx: ApplyContext): Trace {
  const { controller, sourceOid, target } = ctx;
  let next = ctx.trace;
  if (
    !evaluateInterveningCheck(effect.interveningCheck, next.state, sourceOid, controller, {
      subtype: effect.subtype,
    })
  ) {
    return next;
  }

  const opp = opponentOf(controller);
  const tOid = targetOidOf(target);

  if (effect.mode === 'graveyardRecursion') {
    if (effect.optionalManaCost !== undefined) {
      const res = tryPayMana(next, controller, effect.optionalManaCost);
      if (!res.paid) return next;
      next = res.trace;
    }
    if (effect.optionalLifeCost !== undefined) {
      const res = tryPayLife(next, controller, effect.optionalLifeCost);
      if (!res.paid) return next;
      next = res.trace;
    }
    if (effect.optionalDiscardCount !== undefined) {
      const res = tryDiscardN(next, controller, effect.optionalDiscardCount);
      if (!res.paid) return next;
      next = res.trace;
    }
    if (effect.optionalSacrificeSubtype !== undefined) {
      const land = next.state.battlefield.find(
        (oid) =>
          controllerOf(next.state, oid) === controller &&
          hasSubtype(next.state, oid, effect.optionalSacrificeSubtype!),
      );
      if (land === undefined) return next;
      next = sacrificePermanent(next, land, controller);
    }
    if (effect.optionalExileColorCreatureFromGy !== undefined) {
      const gyCard = playerOf(next.state, controller).graveyard.find((oid) => {
        if (oid === sourceOid) return false;
        const c = tryObject(next.state, oid)?.card;
        return c?.kind === 'creature' && c.colors.includes(effect.optionalExileColorCreatureFromGy!);
      });
      if (gyCard === undefined) return next;
      next = moveObject(next, gyCard, 'exile');
    }

    switch (effect.gyOp) {
      case 'returnSelfFromGyToHand':
        return tryObject(next.state, sourceOid)?.zone === 'graveyard'
          ? moveObject(next, sourceOid, 'hand')
          : next;
      case 'returnSelfFromGyToBf':
        return tryObject(next.state, sourceOid)?.zone === 'graveyard'
          ? moveObject(next, sourceOid, 'battlefield', { controller })
          : next;
      case 'returnSelfFromGyToBfRollD4': {
        const rolled = rollDie(next, 4);
        next = rolled.trace;
        return rolled.result === 1 && tryObject(next.state, sourceOid)?.zone === 'graveyard'
          ? moveObject(next, sourceOid, 'battlefield', { controller })
          : next;
      }
      case 'returnTargetCreatureToHand':
      case 'returnTargetCreatureToHandAndDrainIfArtifacts8': {
        if (tOid !== undefined && tryObject(next.state, tOid)?.zone === 'graveyard') {
          const card = tryObject(next.state, tOid)?.card;
          next = moveObject(next, tOid, 'hand');
          if (
            effect.gyOp === 'returnTargetCreatureToHandAndDrainIfArtifacts8' &&
            card?.kind === 'creature' &&
            next.state.battlefield.filter(
              (oid) =>
                controllerOf(next.state, oid) === controller && hasCardType(next.state, oid, 'artifact'),
            ).length >= 8 &&
            card.power > 0
          ) {
            next = loseLife(next, opp, card.power);
          }
        }
        return next;
      }
      case 'returnTargetCreatureToBf':
      case 'returnTargetCreatureToBfWithFinality':
      case 'returnTargetCreatureMvAtMostScaleToBf':
      case 'returnTargetSubtypeToBf':
      case 'returnTargetVehicleToBfHasteBounceNextEnd': {
        if (tOid !== undefined && tryObject(next.state, tOid)?.zone === 'graveyard') {
          next = moveObject(next, tOid, 'battlefield', { controller });
          if (effect.gyOp === 'returnTargetCreatureToBfWithFinality') {
            next = placeCounters(next, tOid, 'finality', 1);
          }
          if (effect.gyOp === 'returnTargetVehicleToBfHasteBounceNextEnd') {
            next = grantKeywords(next, sourceOid, [tOid], ['haste'], 'endOfTurn');
          }
        }
        return next;
      }
      case 'returnTargetCreatureHandOrBfByLifeGained': {
        if (tOid !== undefined && tryObject(next.state, tOid)?.zone === 'graveyard') {
          const gained = next.state.turn.lifeGainedThisTurn?.[controller] ?? 0;
          next = moveObject(next, tOid, gained >= 7 ? 'battlefield' : 'hand', { controller });
        }
        return next;
      }
      case 'returnRandomCreatureToHand': {
        const creatures = playerOf(next.state, controller).graveyard.filter(
          (oid) => tryObject(next.state, oid)?.card.kind === 'creature',
        );
        if (creatures.length === 0) return next;
        const [pickVal, rng] = nextBelow(next.state.rng, creatures.length);
        next = withState(next, { ...next.state, rng });
        return moveObject(next, creatures[pickVal]!, 'hand');
      }
      case 'eachPlayerReturnsAllNamedSelfToBf': {
        const name = tryObject(next.state, sourceOid)?.card.name;
        if (name === undefined) return next;
        for (const p of [controller, opp] as const) {
          const matches = playerOf(next.state, p).graveyard.filter(
            (oid) => tryObject(next.state, oid)?.card.name === name,
          );
          for (const oid of matches) next = moveObject(next, oid, 'battlefield', { controller: p });
        }
        return next;
      }
      case 'millAndReturnUpToTwoSubtypeToHand': {
        next = millCards(next, controller, effect.amount ?? 4);
        const matches = playerOf(next.state, controller).graveyard.filter((oid) => {
          const c = tryObject(next.state, oid)?.card;
          return (
            c?.kind === 'creature' && (effect.subtype === undefined || c.subtypes.includes(effect.subtype))
          );
        });
        for (const oid of matches.slice(0, 2)) next = moveObject(next, oid, 'hand');
        return next;
      }
      case 'millAndMayReturnCreatureToHand': {
        next = millCards(next, controller, effect.amount ?? 3);
        const found = playerOf(next.state, controller).graveyard.find(
          (oid) => tryObject(next.state, oid)?.card.kind === 'creature',
        );
        return found !== undefined ? moveObject(next, found, 'hand') : next;
      }
      case 'witchOfTheMoorsOppSacAndReturnGy': {
        const oppC = next.state.battlefield.find(
          (oid) => controllerOf(next.state, oid) === opp && isCreatureObject(next.state, oid),
        );
        if (oppC !== undefined) next = sacrificePermanent(next, oppC, opp);
        if (tOid !== undefined && tryObject(next.state, tOid)?.zone === 'graveyard') {
          next = moveObject(next, tOid, 'hand');
        }
        return next;
      }
      case 'betorCountersAndReanimateByLifeLost': {
        const gained = next.state.turn.lifeGainedThisTurn?.[controller] ?? 0;
        if (tOid !== undefined && tryObject(next.state, tOid)?.zone === 'battlefield' && gained > 0) {
          next = placeCounters(next, tOid, 'plusOnePlusOne', gained);
        }
        const lost = next.state.turn.lifeLostThisTurn[controller];
        const gyPick = playerOf(next.state, controller).graveyard.find((oid) => {
          const c = tryObject(next.state, oid)?.card;
          return c?.kind === 'creature' && cardManaValue(c) <= lost;
        });
        if (gyPick !== undefined) next = moveObject(next, gyPick, 'battlefield', { controller });
        return next;
      }
      default:
        return next;
    }
  }

  if (effect.mode === 'sacrificeOrUpkeepUnless') {
    const myPerms = next.state.battlefield.filter((oid) => controllerOf(next.state, oid) === controller);
    switch (effect.unlessOp) {
      case 'sacrificeSelf':
        return sacrificePermanent(next, sourceOid, controller);
      case 'sacrificeCreature': {
        const c = myPerms.find((oid) => isCreatureObject(next.state, oid));
        return c !== undefined ? sacrificePermanent(next, c, controller) : next;
      }
      case 'sacrificeNonlandPermanent': {
        const p = myPerms.find((oid) => !hasCardType(next.state, oid, 'land'));
        return p !== undefined ? sacrificePermanent(next, p, controller) : next;
      }
      case 'sacrificePermanentUnlessGainedLife': {
        if ((next.state.turn.lifeGainedThisTurn?.[controller] ?? 0) > 0) return next;
        const p = myPerms[0];
        return p !== undefined ? sacrificePermanent(next, p, controller) : next;
      }
      case 'sacrificeCreatureGainToughnessLife': {
        const c = myPerms.find((oid) => isCreatureObject(next.state, oid));
        if (c === undefined) return next;
        const t = Math.max(0, toughnessOf(next.state, c));
        next = sacrificePermanent(next, c, controller);
        return t > 0 ? gainLife(next, controller, t, false) : next;
      }
      case 'sacrificeSubtypeDrawCard': {
        const st = myPerms.find(
          (oid) => effect.subtype !== undefined && hasSubtype(next.state, oid, effect.subtype),
        );
        if (st === undefined) return next;
        next = sacrificePermanent(next, st, controller);
        return drawCards(next, controller, 1);
      }
      case 'sacrificeSelfUnlessPayMana': {
        if (effect.optionalManaCost !== undefined) {
          const res = tryPayMana(next, controller, effect.optionalManaCost);
          if (res.paid) return res.trace;
        }
        return sacrificePermanent(next, sourceOid, controller);
      }
      case 'sacrificeSelfUnlessPayManaPerCounter': {
        next = placeCounters(next, sourceOid, 'plusOnePlusOne', 1);
        const cnt = objCounters(next.state, sourceOid, 'plusOnePlusOne');
        const res = tryPayMana(next, controller, mana({ generic: cnt }));
        return res.paid ? res.trace : sacrificePermanent(next, sourceOid, controller);
      }
      case 'sacrificeSelfUnlessPayManaPerHand': {
        const cnt = playerOf(next.state, controller).hand.length;
        const res = tryPayMana(next, controller, mana({ generic: cnt }));
        return res.paid ? res.trace : sacrificePermanent(next, sourceOid, controller);
      }
      case 'sacrificeSelfUnlessPayEnergy': {
        const res = tryPayEnergy(next, controller, effect.optionalEnergyCost ?? 1);
        return res.paid ? res.trace : sacrificePermanent(next, sourceOid, controller);
      }
      case 'sacrificeSelfUnlessDiscard':
      case 'sacrificeSelfUnlessDiscardDestroyOp': {
        const h = playerOf(next.state, controller).hand[0];
        if (h === undefined) return sacrificePermanent(next, sourceOid, controller);
        const mv = cardManaValue(tryObject(next.state, h)!.card);
        next = discardFromHand(next, controller, [h], null);
        if (effect.unlessOp === 'sacrificeSelfUnlessDiscardDestroyOp') {
          const oppTarget = next.state.battlefield.find(
            (oid) =>
              controllerOf(next.state, oid) === opp &&
              !hasCardType(next.state, oid, 'land') &&
              cardManaValue(tryObject(next.state, oid)!.card) <= mv,
          );
          if (oppTarget !== undefined) next = destroyPermanent(next, oppTarget, 'destroyEffect');
        }
        return next;
      }
      case 'sacrificeSelfUnlessSacrificeLand': {
        const cnt = effect.amount ?? 1;
        const lands = myPerms.filter((oid) => hasCardType(next.state, oid, 'land'));
        if (lands.length < cnt) return sacrificePermanent(next, sourceOid, controller);
        for (const l of lands.slice(0, cnt)) next = sacrificePermanent(next, l, controller);
        return next;
      }
      case 'sacrificeSelfUnlessSacrificeEnchantment': {
        const ench = myPerms.find((oid) => hasCardType(next.state, oid, 'enchantment'));
        return ench !== undefined
          ? sacrificePermanent(next, ench, controller)
          : sacrificePermanent(next, sourceOid, controller);
      }
      case 'sacrificeSelfUnlessReturnUntappedSubtype': {
        const st = myPerms.find(
          (oid) =>
            tryObject(next.state, oid)?.tapped === false &&
            (effect.subtype === undefined || hasSubtype(next.state, oid, effect.subtype)),
        );
        return st !== undefined
          ? moveObject(next, st, 'hand')
          : sacrificePermanent(next, sourceOid, controller);
      }
      case 'sacrificeSelfUnlessExileTopCreatureFromGy': {
        const gyC = [...playerOf(next.state, controller).graveyard]
          .reverse()
          .find((oid) => tryObject(next.state, oid)?.card.kind === 'creature');
        return gyC !== undefined
          ? moveObject(next, gyC, 'exile')
          : sacrificePermanent(next, sourceOid, controller);
      }
      case 'sacrificeSelfUnlessBottomGyCard': {
        const gy = playerOf(next.state, controller).graveyard[0];
        return gy !== undefined
          ? putOnLibrary(next, gy, 'bottom')
          : sacrificePermanent(next, sourceOid, controller);
      }
      case 'sacrificeSelfUnlessRemoveCounter': {
        const host = myPerms.find((oid) => totalCountersOn(tryObject(next.state, oid)) > 0);
        if (host !== undefined) {
          const obj = tryObject(next.state, host)!;
          const firstKey = Object.entries(obj.counters).find(([, v]) => typeof v === 'number' && v > 0)?.[0];
          if (firstKey !== undefined) return removeCounters(next, host, firstKey as CounterKind, 1).trace;
        }
        return sacrificePermanent(next, sourceOid, controller);
      }
      case 'sacrificeSelfAndDamageUnlessSacrificeSubtype': {
        const st = myPerms.find(
          (oid) => effect.subtype !== undefined && hasSubtype(next.state, oid, effect.subtype),
        );
        if (st !== undefined) return sacrificePermanent(next, st, controller);
        next = sacrificePermanent(next, sourceOid, controller);
        return dealNoncombat(
          next,
          sourceOid,
          controller,
          { kind: 'player', player: controller },
          effect.amount ?? 6,
        );
      }
      case 'sacrificeOtherOrTapAndLoseLife': {
        const otherArt = myPerms.find((oid) => oid !== sourceOid && hasCardType(next.state, oid, 'artifact'));
        if (otherArt !== undefined) return sacrificePermanent(next, otherArt, controller);
        next = tapObject(next, sourceOid);
        return loseLife(next, controller, effect.amount ?? 4);
      }
      case 'sacrificeOtherOrDealDamageToYou': {
        const otherC = myPerms.find((oid) => oid !== sourceOid && isCreatureObject(next.state, oid));
        if (otherC !== undefined) return sacrificePermanent(next, otherC, controller);
        return dealNoncombat(
          next,
          sourceOid,
          controller,
          { kind: 'player', player: controller },
          effect.amount ?? 7,
        );
      }
      case 'tapSelfUnlessPayMana': {
        if (effect.optionalManaCost !== undefined) {
          const res = tryPayMana(next, controller, effect.optionalManaCost);
          if (res.paid) return res.trace;
        }
        return tapObject(next, sourceOid);
      }
      case 'tapSelfUnlessPayLife': {
        const res = tryPayLife(next, controller, effect.optionalLifeCost ?? 2);
        return res.paid ? res.trace : tapObject(next, sourceOid);
      }
      case 'putCounterPayOrTapAndDamageSelf': {
        next = placeCounters(next, sourceOid, 'plusOnePlusOne', 1);
        const cnt = objCounters(next.state, sourceOid, 'plusOnePlusOne');
        const res = tryPayMana(next, controller, mana({ generic: cnt }));
        if (res.paid) return res.trace;
        next = tapObject(next, sourceOid);
        return dealNoncombat(next, sourceOid, controller, { kind: 'player', player: controller }, cnt);
      }
      case 'exileCreatureFromGyForCounterOrSacSelf': {
        const gyC = playerOf(next.state, controller).graveyard.find(
          (oid) => tryObject(next.state, oid)?.card.kind === 'creature',
        );
        if (gyC === undefined) return sacrificePermanent(next, sourceOid, controller);
        next = moveObject(next, gyC, 'exile');
        return placeCounters(next, sourceOid, 'plusOnePlusOne', 1);
      }
      case 'discardOrSacrificeSelfAndDraw': {
        const h = playerOf(next.state, controller).hand[0];
        if (h !== undefined) return discardFromHand(next, controller, [h], null);
        next = sacrificePermanent(next, sourceOid, controller);
        return drawCards(next, controller, 1);
      }
      case 'sacrificeTwoSubtypesToUntapSelf': {
        const lands = myPerms.filter(
          (oid) => effect.subtype !== undefined && hasSubtype(next.state, oid, effect.subtype),
        );
        if (lands.length < 2) return next;
        next = sacrificePermanent(next, lands[0]!, controller);
        next = sacrificePermanent(next, lands[1]!, controller);
        return untapObject(next, sourceOid);
      }
      case 'sacrificeSelfGrantUnblockable': {
        next = sacrificePermanent(next, sourceOid, controller);
        return tOid !== undefined ? grantCantBeBlocked(next, sourceOid, [tOid], 'endOfTurn') : next;
      }
      case 'eachPlayerSacPermanentUnlessDiscard': {
        for (const p of [controller, opp] as const) {
          const h = playerOf(next.state, p).hand[0];
          if (h !== undefined) {
            next = discardFromHand(next, p, [h], null);
          } else {
            const perm = next.state.battlefield.find((oid) => controllerOf(next.state, oid) === p);
            if (perm !== undefined) next = sacrificePermanent(next, perm, p);
          }
        }
        return next;
      }
      case 'eachPlayerLoseLifeUnlessSacNontokenCreature': {
        for (const p of [controller, opp] as const) {
          const c = next.state.battlefield.find(
            (oid) =>
              controllerOf(next.state, oid) === p &&
              isCreatureObject(next.state, oid) &&
              !tryObject(next.state, oid)?.token,
          );
          if (c !== undefined) next = sacrificePermanent(next, c, p);
          else next = loseLife(next, p, effect.amount ?? 4);
        }
        return next;
      }
      case 'eachOpponentMaySacOrDiscardElseDamage': {
        const dmg = effect.amount ?? Math.max(0, powerOf(next.state, sourceOid));
        const h = playerOf(next.state, opp).hand[0];
        if (h !== undefined) return discardFromHand(next, opp, [h], null);
        return dealNoncombat(next, sourceOid, controller, { kind: 'player', player: opp }, dmg);
      }
      case 'eachOpponentMaySacNontokenElseLoseLifePerGy': {
        const c = next.state.battlefield.find(
          (oid) =>
            controllerOf(next.state, oid) === opp &&
            isCreatureObject(next.state, oid) &&
            !tryObject(next.state, oid)?.token,
        );
        if (c !== undefined) return sacrificePermanent(next, c, opp);
        const cnt = playerOf(next.state, controller).graveyard.filter((oid) => {
          const k = tryObject(next.state, oid)?.card.kind;
          return k === 'instant' || k === 'sorcery';
        }).length;
        return cnt > 0 ? loseLife(next, opp, cnt * 2) : next;
      }
      case 'targetOpponentLoseLifeUnlessSacOrDiscard': {
        const p = targetPlayerOf(target) ?? opp;
        const h = playerOf(next.state, p).hand[0];
        if (h !== undefined) return discardFromHand(next, p, [h], null);
        return loseLife(next, p, effect.amount ?? 3);
      }
      case 'targetOpponentMaySacTwoElseDrawTwo':
        return drawCards(next, controller, 2);
      case 'anyOpponentMaySacCreatureToTapGainDraw': {
        const oppC = next.state.battlefield.find(
          (oid) => controllerOf(next.state, oid) === opp && isCreatureObject(next.state, oid),
        );
        if (oppC === undefined) return next;
        next = sacrificePermanent(next, oppC, opp);
        next = tapObject(next, sourceOid);
        next = gainLife(next, controller, 3, false);
        return drawCards(next, controller, 1);
      }
      default:
        return next;
    }
  }

  // exileBlinkBounceOrDestroy
  switch (effect.boardOp) {
    case 'blinkTargetUnderYourControl':
    case 'blinkTargetUnderOwnersControl':
    case 'blinkTargetAndExtraEndStep':
    case 'blinkArtifactAndCreature': {
      if (tOid !== undefined && tryObject(next.state, tOid)?.zone === 'battlefield') {
        const owner = tryObject(next.state, tOid)!.owner;
        next = moveObject(next, tOid, 'exile');
        next = moveObject(next, tOid, 'battlefield', {
          controller: effect.boardOp === 'blinkTargetUnderYourControl' ? controller : owner,
        });
      }
      return next;
    }
    case 'bounceTarget':
      return tOid !== undefined && tryObject(next.state, tOid)?.zone === 'battlefield'
        ? moveObject(next, tOid, 'hand')
        : next;
    case 'bounceSelf':
      return tryObject(next.state, sourceOid)?.zone === 'battlefield'
        ? moveObject(next, sourceOid, 'hand')
        : next;
    case 'payLifeReturnSelfToHand': {
      const res = tryPayLife(next, controller, effect.optionalLifeCost ?? 1);
      if (!res.paid) return next;
      next = res.trace;
      return tryObject(next.state, sourceOid)?.zone === 'battlefield'
        ? moveObject(next, sourceOid, 'hand')
        : next;
    }
    case 'bounceOtherCreatureForPowerCountersOrSelf': {
      const other = next.state.battlefield.find(
        (oid) =>
          oid !== sourceOid &&
          controllerOf(next.state, oid) === controller &&
          isCreatureObject(next.state, oid),
      );
      if (other !== undefined) {
        const p = Math.max(0, powerOf(next.state, other));
        next = moveObject(next, other, 'hand');
        if (p > 0) next = placeCounters(next, sourceOid, 'plusOnePlusOne', p);
        return next;
      }
      return moveObject(next, sourceOid, 'hand');
    }
    case 'exileSelf':
      return tryObject(next.state, sourceOid)?.zone === 'battlefield'
        ? moveObject(next, sourceOid, 'exile')
        : next;
    case 'exileTargetFromGyWithMemoryCounter': {
      if (tOid !== undefined && tryObject(next.state, tOid)?.zone === 'graveyard') {
        next = moveObject(next, tOid, 'exile');
        next = placeCounters(next, tOid, 'charge', 1);
      }
      return next;
    }
    case 'destroyCreaturesMvEqualSelfCounters': {
      const n = objCounters(next.state, sourceOid, 'plusOnePlusOne');
      const matches = next.state.battlefield.filter((oid) => {
        const o = tryObject(next.state, oid);
        return o !== undefined && isCreatureObject(next.state, oid) && cardManaValue(o.card) === n;
      });
      for (const oid of matches) next = destroyPermanent(next, oid, 'destroyEffect');
      return next;
    }
    case 'coercivePortalVote':
      return drawCards(next, controller, 1);
    case 'galadrielVote':
      return drawCards(next, controller, 1);
    case 'felotharVote':
      return placeCounters(next, sourceOid, 'plusOnePlusOne', 2);
    default:
      return next;
  }
}

function applyDamageLifeManaAndDelayed(effect: DamageLifeManaEffect, ctx: ApplyContext): Trace {
  const { controller, sourceOid, target } = ctx;
  let next = ctx.trace;
  if (
    !evaluateInterveningCheck(effect.interveningCheck, next.state, sourceOid, controller, {
      subtype: effect.subtype,
      namedCard: effect.namedCard,
      counter: effect.counter,
    })
  ) {
    return next;
  }

  const opp = opponentOf(controller);
  const active = next.state.turn.active;
  const tOid = targetOidOf(target);
  const tPlayer = targetPlayerOf(target);
  const scale = evaluateDynamicScale(effect.scaleBy, next.state, sourceOid, controller, target, {
    subtype: effect.subtype,
    counter: effect.counter,
  });
  const mult = effect.multiplier ?? 1;
  const amt = effect.scaleBy !== undefined ? scale * mult : (effect.amount ?? 1);

  if (effect.mode === 'manaOrEnergy') {
    if (effect.manaOp === 'addColorlessPerArtifact') {
      return amt > 0 ? addManaToPool(next, controller, sourceOid, 'C', amt) : next;
    }
    if (effect.manaOp === 'getEnergyEqualSelfPowerAndMayPayForCounters') {
      const p = Math.max(0, powerOf(next.state, sourceOid));
      if (p > 0) next = givePlayerCounters(next, controller, 'energy', p);
      return next;
    }
    return next;
  }

  if (effect.mode === 'delayedStepAction') {
    switch (effect.delayedOp) {
      case 'discardAtNextEndStep': {
        const disc = tryDiscardN(next, controller, effect.amount ?? 3);
        return disc.trace;
      }
      case 'twoAdditionalCombatPhasesUntapAttackers': {
        return withState(next, {
          ...next.state,
          turn: {
            ...next.state.turn,
            additionalCombatPhases: (next.state.turn.additionalCombatPhases ?? 0) + 2,
          },
        });
      }
      case 'exileAndReturnAtNextEndStep': {
        if (tOid !== undefined && tryObject(next.state, tOid)?.zone === 'battlefield') {
          const owner = tryObject(next.state, tOid)!.owner;
          next = moveObject(next, tOid, 'exile');
          next = moveObject(next, tOid, 'battlefield', { controller: owner });
        }
        return next;
      }
      default:
        return next;
    }
  }

  // damageOrLife
  switch (effect.damageLifeOp) {
    case 'winGame':
      return canPlayerWinGame(next.state, controller)
        ? endGameWith(next, controller, opponentOf(controller), 'spellOrAbility')
        : next;
    case 'setLifeTotal':
      return setLife(next, controller, effect.amount ?? 5);
    case 'doubleLifeTotalLoseAt1000': {
      const cur = playerOf(next.state, controller).life;
      if (cur > 0) next = gainLife(next, controller, cur, false);
      if (playerOf(next.state, controller).life >= 1000 && canPlayerLoseGame(next.state, controller)) {
        return endGameWith(next, opp, controller, 'spellOrAbility');
      }
      return next;
    }
    case 'gainLife':
    case 'gainLifeDynamic':
    case 'gainLifeEqualToTargetPower':
      return amt > 0 ? gainLife(next, controller, amt, false) : next;
    case 'pumpSelfAndGainLife': {
      next = addPtMod(
        next,
        sourceOid,
        [sourceOid],
        effect.powerDelta ?? 1,
        effect.toughnessDelta ?? 1,
        'endOfTurn',
      );
      return gainLife(next, controller, effect.amount ?? 1, false);
    }
    case 'loseLife':
    case 'loseLifeDynamic':
      return amt > 0 ? loseLife(next, controller, amt) : next;
    case 'loseLifeUnlessControlAnotherColorless': {
      const hasOtherColorless = next.state.battlefield.some(
        (oid) =>
          oid !== sourceOid &&
          controllerOf(next.state, oid) === controller &&
          isCreatureObject(next.state, oid) &&
          characteristicsOf(next.state, oid).colors.length === 0,
      );
      return hasOtherColorless ? next : loseLife(next, controller, effect.amount ?? 1);
    }
    case 'eachOpponentLosesLife':
    case 'eachOpponentLosesLifeDynamic':
      return amt > 0 ? loseLife(next, opp, amt) : next;
    case 'damagedOpponentsLoseLifeGained':
      return amt > 0 ? loseLife(next, opp, amt) : next;
    case 'activePlayerLosesLifeDynamic':
      return amt > 0 ? loseLife(next, active, amt) : next;
    case 'sphinxSovereignUntappedGainElseDrain': {
      if (tryObject(next.state, sourceOid)?.tapped === false) {
        return gainLife(next, controller, 3, false);
      }
      return loseLife(next, opp, 3);
    }
    case 'domainGainLifeAndTake3': {
      const blts = evaluateDynamicScale(
        'activePlayerBasicLandTypes',
        next.state,
        sourceOid,
        controller,
        target,
      );
      if (blts > 0) next = gainLife(next, active, blts, false);
      return dealNoncombat(next, sourceOid, controller, { kind: 'player', player: active }, 3);
    }
    case 'dealDamageAndGainLifeDealt': {
      next = dealNoncombat(next, sourceOid, controller, { kind: 'player', player: opp }, amt);
      return gainLife(next, controller, amt, false);
    }
    case 'dealDamageToEachOtherControlledCreature': {
      const others = next.state.battlefield.filter(
        (oid) =>
          oid !== sourceOid &&
          controllerOf(next.state, oid) === controller &&
          isCreatureObject(next.state, oid),
      );
      for (const oid of others) {
        next = dealNoncombat(next, sourceOid, controller, { kind: 'permanent', oid }, amt);
      }
      return next;
    }
    case 'dealDamageToYouUnlessEnteredThisTurn': {
      if (tryObject(next.state, sourceOid)?.enteredTurn === next.state.turn.number) return next;
      return dealNoncombat(next, sourceOid, controller, { kind: 'player', player: controller }, amt);
    }
    case 'deal15ToOppCreatureAndPowerToYou': {
      if (tOid !== undefined && tryObject(next.state, tOid)?.zone === 'battlefield') {
        const p = Math.max(0, powerOf(next.state, tOid));
        next = dealNoncombat(next, sourceOid, controller, { kind: 'permanent', oid: tOid }, 15);
        if (p > 0) next = dealNoncombat(next, tOid, opp, { kind: 'player', player: controller }, p);
      }
      return next;
    }
    case 'tapNonAttackingAndDamageCount': {
      const attacked = new Set((next.state.turn.attackedThisTurn ?? []).map((a) => a.oid));
      const untappedNonAttackers = next.state.battlefield.filter(
        (oid) =>
          controllerOf(next.state, oid) === active &&
          isCreatureObject(next.state, oid) &&
          tryObject(next.state, oid)?.tapped === false &&
          !attacked.has(oid),
      );
      for (const oid of untappedNonAttackers) next = tapObject(next, oid);
      return untappedNonAttackers.length > 0
        ? dealNoncombat(
            next,
            sourceOid,
            controller,
            { kind: 'player', player: active },
            untappedNonAttackers.length,
          )
        : next;
    }
    case 'targetPhoenixDealsPowerDamage': {
      const phoenix = next.state.battlefield.find(
        (oid) => controllerOf(next.state, oid) === controller && hasSubtype(next.state, oid, 'Phoenix'),
      );
      if (phoenix === undefined) return next;
      const p = Math.max(0, powerOf(next.state, phoenix));
      if (p <= 0) return next;
      const dest: DamageInstance['recipient'] =
        tOid !== undefined ? { kind: 'permanent', oid: tOid } : { kind: 'player', player: tPlayer ?? opp };
      return dealNoncombat(next, phoenix, controller, dest, p);
    }
    case 'activePlayerTakesDamageDynamic':
    case 'activePlayerTakesDamageUnlessPayPerCounter': {
      if (effect.damageLifeOp === 'activePlayerTakesDamageUnlessPayPerCounter') {
        const cnt = objCounters(next.state, sourceOid, effect.counter ?? 'charge');
        const res = tryPayMana(next, active, mana({ generic: cnt }));
        if (res.paid) return res.trace;
        return dealNoncombat(
          next,
          sourceOid,
          controller,
          { kind: 'player', player: active },
          effect.amount ?? 3,
        );
      }
      return amt > 0
        ? dealNoncombat(next, sourceOid, controller, { kind: 'player', player: active }, amt)
        : next;
    }
    default: {
      if (amt <= 0) return next;
      const recipient: DamageInstance['recipient'] =
        effect.recipient === 'you'
          ? { kind: 'player', player: controller }
          : effect.recipient === 'activePlayer' || effect.recipient === 'chosenPlayer'
            ? { kind: 'player', player: active }
            : effect.recipient === 'eachOpponent'
              ? { kind: 'player', player: opp }
              : tOid !== undefined
                ? { kind: 'permanent', oid: tOid }
                : { kind: 'player', player: tPlayer ?? opp };
      return dealNoncombat(next, sourceOid, controller, recipient, amt);
    }
  }
}

export const pareto39bTriggerStepExecution = {
  pareto39bStepCombatCountersAndBoard: {
    recheck: 'untargeted',
    apply: applyCombatCountersAndBoard,
  } satisfies EffectExecution<'pareto39bStepCombatCountersAndBoard'>,
  pareto39bStepLibraryCardFlowAndKinship: {
    recheck: 'untargeted',
    apply: applyLibraryCardFlowAndKinship,
  } satisfies EffectExecution<'pareto39bStepLibraryCardFlowAndKinship'>,
  pareto39bStepGraveyardRemovalAndBlink: {
    recheck: 'untargeted',
    apply: applyGraveyardRemovalAndBlink,
  } satisfies EffectExecution<'pareto39bStepGraveyardRemovalAndBlink'>,
  pareto39bStepDamageLifeManaAndDelayed: {
    recheck: 'untargeted',
    apply: applyDamageLifeManaAndDelayed,
  } satisfies EffectExecution<'pareto39bStepDamageLifeManaAndDelayed'>,
} as const;
