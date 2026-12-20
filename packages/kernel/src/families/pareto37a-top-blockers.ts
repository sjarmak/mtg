/**
 * Pareto 37A CR-faithful kernel executions for top post-Pareto-36 single-blocker
 * clusters across `trigger.event`, `token.create`, `ability.activated`, and
 * `choice.modal`:
 * - `pareto37aTriggerCombatAndDamage`
 * - `pareto37aTriggerZoneCardAndStack`
 * - `pareto37aTokenAndReplacement`
 * - `pareto37aActivatedAndChoice`
 */
import {
  cardManaValue,
  isGrantableKeywordAbilityKind,
  printedCardTypes,
  STANDARD_BLOOD_TOKEN,
  STANDARD_CLUE_TOKEN,
  STANDARD_FOOD_TOKEN,
  STANDARD_POWERSTONE_TOKEN,
  STANDARD_TREASURE_TOKEN,
  ZERO_MANA_COST,
  type ArtifactCard,
  type Card,
  type CounterKind,
  type CreatureCard,
  type EffectOf,
  type GrantableKeyword,
  type Keyword,
  type KeywordAbility,
  type TokenSpec,
} from '@mtg/dsl';
import { attachEquipmentByEffect, attachedSources } from '../attach';
import {
  counterCount,
  objectFilter,
  onlyObject,
  type AbilityChangeEffect,
  type ContinuousEffect,
  type ControlEffect,
  type EffectDuration,
  type PtSetEffect,
  type TypeChangeEffect,
} from '../continuous';
import { placeCounters, removeCounters } from '../counters';
import { applyDamage, gainLife } from '../damage';
import type { DamageInstance } from '../damage-types';
import { destroyPermanent, sacrificePermanent } from '../destruction';
import { fightCreatures, type EffectExecution } from '../effects';
import { grantExileCastsIndefinitely, grantExileCastsThisTurn } from '../exile-casting';
import { continuousEffectId, objectId, opponentOf, type ObjectId, type PlayerId } from '../ids';
import { flippedPermanent } from '../transform';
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
import { executePayment, planPayment } from '../mana';
import { becomeMonarch } from '../monarch';
import { givePlayerCounters, spendEnergy } from '../player-counters';
import { discardFromHand } from '../scry';
import type { GameObject, GameState } from '../state';
import { scheduleTokenDeparture } from '../token-departure';
import { playerOf, putObject, withState, type Trace } from '../trace';
import {
  createCopiedToken,
  createToken,
  drawCards,
  millCards,
  moveObject,
  putOnLibrary,
  shuffleLibrary,
  tapObject,
  tryObject,
  untapObject,
} from '../zones';

type ApplyContext = Parameters<EffectExecution<'pareto37aTriggerCombatAndDamage'>['apply']>[1];
type CombatEffect = EffectOf<'pareto37aTriggerCombatAndDamage'>;
type ZoneEffect = EffectOf<'pareto37aTriggerZoneCardAndStack'>;
type TokenEffect = EffectOf<'pareto37aTokenAndReplacement'>;
type ActivatedEffect = EffectOf<'pareto37aActivatedAndChoice'>;

function targetOidOf(target: ApplyContext['target']): ObjectId | undefined {
  return target !== null && target.kind !== 'player' ? target.oid : undefined;
}

function targetPlayerOf(target: ApplyContext['target']): PlayerId | undefined {
  return target !== null && target.kind === 'player' ? target.player : undefined;
}

function battlefieldObjects(state: GameState): readonly GameObject[] {
  const out: GameObject[] = [];
  for (const oid of state.battlefield) {
    const obj = tryObject(state, oid);
    if (obj !== undefined && obj.zone === 'battlefield') out.push(obj);
  }
  return out;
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

function pumpOids(
  trace: Trace,
  sourceOid: ObjectId,
  oids: readonly ObjectId[],
  power: number,
  toughness: number,
  duration: EffectDuration = 'endOfTurn',
): Trace {
  if (oids.length === 0) return trace;
  const id = continuousEffectId(trace.state.nextId);
  return appendContinuous(trace, {
    id,
    kind: 'ptMod',
    layer: '7c',
    affects: oids.length === 1 ? onlyObject(oids[0]!) : objectFilter({ oids: [...oids] }),
    power,
    toughness,
    duration,
    timestamp: trace.state.nextId,
    sourceOid,
    enabledWhile: null,
  });
}

function grantKeywords(
  trace: Trace,
  sourceOid: ObjectId,
  oids: readonly ObjectId[],
  keywords: readonly GrantableKeyword[],
  duration: EffectDuration = 'endOfTurn',
): Trace {
  if (oids.length === 0 || keywords.length === 0) return trace;
  const id = continuousEffectId(trace.state.nextId);
  const plain: Keyword[] = [];
  const abilityKws: KeywordAbility[] = [];
  for (const kw of keywords) {
    if (isGrantableKeywordAbilityKind(kw)) {
      abilityKws.push({ kind: kw } as KeywordAbility);
    } else {
      plain.push(kw as Keyword);
    }
  }
  const mod: AbilityChangeEffect = {
    id,
    kind: 'abilityChange',
    layer: '6',
    affects: oids.length === 1 ? onlyObject(oids[0]!) : objectFilter({ oids: [...oids] }),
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

function addTurnCombatRule(
  trace: Trace,
  rule: 'cantBeBlockedThisTurn' | 'cantBlockThisTurn',
  sourceOid: ObjectId,
  subject: ObjectId,
): Trace {
  return withState(trace, {
    ...trace.state,
    turnCombatRules: [...(trace.state.turnCombatRules ?? []), { rule, sourceOid, subject }],
  });
}

function grantPermanentControl(
  trace: Trace,
  sourceOid: ObjectId,
  targetOid: ObjectId,
  newController: PlayerId,
): Trace {
  const id = continuousEffectId(trace.state.nextId);
  const mod: ControlEffect = {
    id,
    kind: 'control',
    layer: '2',
    affects: onlyObject(targetOid),
    controller: newController,
    duration: 'permanent',
    timestamp: trace.state.nextId,
    sourceOid,
    enabledWhile: null,
  };
  return appendContinuous(trace, mod);
}

function setBasePtEffect(
  trace: Trace,
  sourceOid: ObjectId,
  oid: ObjectId,
  basePower: number,
  baseToughness: number,
  duration: EffectDuration = 'endOfTurn',
): Trace {
  const id = continuousEffectId(trace.state.nextId);
  const mod: PtSetEffect = {
    id,
    kind: 'ptSet',
    layer: '7b',
    affects: onlyObject(oid),
    power: basePower,
    toughness: baseToughness,
    duration,
    timestamp: trace.state.nextId,
    sourceOid,
    enabledWhile: null,
  };
  return appendContinuous(trace, mod);
}

function addTypeEffect(
  trace: Trace,
  sourceOid: ObjectId,
  oid: ObjectId,
  addTypes: readonly ('creature' | 'artifact' | 'enchantment' | 'land')[],
  addSubtypes: readonly string[],
  duration: EffectDuration = 'endOfTurn',
  makeLegendary = false,
): Trace {
  const id = continuousEffectId(trace.state.nextId);
  const mod: TypeChangeEffect = {
    id,
    kind: 'typeChange',
    layer: '4',
    affects: onlyObject(oid),
    addTypes: [...addTypes],
    removeTypes: [],
    ...(makeLegendary ? { addSupertypes: ['legendary'] as const } : {}),
    addSubtypes: [...addSubtypes],
    removeAllSubtypes: false,
    duration,
    timestamp: trace.state.nextId,
    sourceOid,
    enabledWhile: null,
  };
  return appendContinuous(trace, mod);
}

function resolveSimpleScryOrSurveil(trace: Trace, player: PlayerId, count: number, surveil: boolean): Trace {
  let current = trace;
  if (count <= 0) return current;
  const lib = playerOf(current.state, player).library;
  const look = lib.slice(0, Math.min(count, lib.length));
  if (look.length === 0) return current;
  if (surveil) {
    const landCount = battlefieldObjects(current.state).filter(
      (o) => controllerOf(current.state, o.oid) === player && hasCardType(current.state, o.oid, 'land'),
    ).length;
    for (const oid of look) {
      const obj = tryObject(current.state, oid);
      if (obj !== undefined && landCount >= 5 && printedCardTypes(obj.card).includes('land')) {
        current = moveObject(current, oid, 'graveyard');
      }
    }
  }
  return current;
}

function resolveProliferate(trace: Trace, controller: PlayerId): Trace {
  let current = trace;
  for (const obj of battlefieldObjects(current.state)) {
    const kinds = (Object.entries(obj.counters) as [CounterKind, number | undefined][])
      .filter(([, v]) => typeof v === 'number' && v > 0)
      .map(([k]) => k);
    if (kinds.length === 0) continue;
    const isOurs = controllerOf(current.state, obj.oid) === controller;
    const beneficial = kinds.some((k) => k === 'plusOnePlusOne' || k === 'loyalty' || k === 'charge');
    if ((isOurs && beneficial) || (!isOurs && kinds.includes('minusOneMinusOne'))) {
      for (const k of kinds) {
        current = placeCounters(current, obj.oid, k, 1);
      }
    }
  }
  const opp = opponentOf(controller);
  if ((playerOf(current.state, opp).poison ?? 0) > 0) {
    current = givePlayerCounters(current, opp, 'poison', 1);
  }
  return current;
}

function resolveConnive(trace: Trace, player: PlayerId, creatureOid: ObjectId, amount: number): Trace {
  let current = trace;
  if (amount <= 0) return current;
  current = drawCards(current, player, amount);
  let nonlandDiscards = 0;
  for (let i = 0; i < amount; i += 1) {
    const hand = playerOf(current.state, player).hand;
    if (hand.length === 0) break;
    const pick =
      hand.find((oid) => {
        const obj = tryObject(current.state, oid);
        return obj !== undefined && !printedCardTypes(obj.card).includes('land');
      }) ?? hand[0]!;
    const pickedObj = tryObject(current.state, pick);
    if (pickedObj !== undefined && !printedCardTypes(pickedObj.card).includes('land')) {
      nonlandDiscards += 1;
    }
    current = discardFromHand(current, player, [pick], null);
  }
  if (nonlandDiscards > 0 && tryObject(current.state, creatureOid)?.zone === 'battlefield') {
    current = placeCounters(current, creatureOid, 'plusOnePlusOne', nonlandDiscards);
  }
  return current;
}

function evalDynamicCount(
  state: GameState,
  ctx: ApplyContext,
  source: CombatEffect['countSource'],
  subtype?: string,
  maxPower = 2,
): number {
  switch (source) {
    case 'selfPower':
      return Math.max(0, powerOf(state, ctx.sourceOid));
    case 'selfToughness':
      return Math.max(0, toughnessOf(state, ctx.sourceOid));
    case 'triggeringDamage':
      return Math.max(0, ctx.triggeringDamageAmount ?? 0);
    case 'triggeringPower':
      if (ctx.triggeringCreature !== undefined && tryObject(state, ctx.triggeringCreature) !== undefined) {
        return Math.max(0, powerOf(state, ctx.triggeringCreature));
      }
      return Math.max(0, ctx.referentPower ?? 0);
    case 'triggeringToughness':
      if (ctx.triggeringCreature !== undefined && tryObject(state, ctx.triggeringCreature) !== undefined) {
        return Math.max(0, toughnessOf(state, ctx.triggeringCreature));
      }
      return Math.max(0, ctx.referentToughness ?? 0);
    case 'attackingCreatures':
      return (state.combat?.attacks ?? []).filter((a) => tryObject(state, a.oid)?.zone === 'battlefield')
        .length;
    case 'attackingArtifactCreatures':
      return (state.combat?.attacks ?? []).filter((a) => {
        const obj = tryObject(state, a.oid);
        return (
          obj !== undefined &&
          obj.zone === 'battlefield' &&
          hasCardType(state, a.oid, 'artifact') &&
          isCreatureObject(state, a.oid)
        );
      }).length;
    case 'attackingNonSubtype':
      return (state.combat?.attacks ?? []).filter((a) => {
        const obj = tryObject(state, a.oid);
        return (
          obj !== undefined &&
          obj.zone === 'battlefield' &&
          (subtype === undefined || !hasSubtype(state, a.oid, subtype))
        );
      }).length;
    case 'attackingSubtype':
      return (state.combat?.attacks ?? []).filter((a) => {
        const obj = tryObject(state, a.oid);
        return (
          obj !== undefined &&
          obj.zone === 'battlefield' &&
          (subtype === undefined || hasSubtype(state, a.oid, subtype))
        );
      }).length;
    case 'equippedCreatures':
      return battlefieldObjects(state).filter(
        (o) =>
          controllerOf(state, o.oid) === ctx.controller &&
          isCreatureObject(state, o.oid) &&
          attachedSources(state, o.oid).some((att) => hasSubtype(state, att, 'Equipment')),
      ).length;
    case 'controlledCreatures':
      return battlefieldObjects(state).filter(
        (o) => controllerOf(state, o.oid) === ctx.controller && isCreatureObject(state, o.oid),
      ).length;
    case 'controlledSubtype': {
      const sub = subtype ?? 'Creature';
      return battlefieldObjects(state).filter(
        (o) => controllerOf(state, o.oid) === ctx.controller && hasSubtype(state, o.oid, sub),
      ).length;
    }
    case 'controlledLowPowerCreatures':
      return battlefieldObjects(state).filter(
        (o) =>
          controllerOf(state, o.oid) === ctx.controller &&
          isCreatureObject(state, o.oid) &&
          powerOf(state, o.oid) <= maxPower,
      ).length;
    case 'controlledArtifacts':
      return battlefieldObjects(state).filter(
        (o) => controllerOf(state, o.oid) === ctx.controller && hasCardType(state, o.oid, 'artifact'),
      ).length;
    case 'controlledLegendaryCreatures':
      return battlefieldObjects(state).filter(
        (o) =>
          controllerOf(state, o.oid) === ctx.controller &&
          isCreatureObject(state, o.oid) &&
          characteristicsOf(state, o.oid).supertypes.includes('legendary'),
      ).length;
    case 'differentCounterKinds': {
      const kinds = new Set<string>();
      for (const obj of battlefieldObjects(state)) {
        if (controllerOf(state, obj.oid) !== ctx.controller) continue;
        for (const [k, v] of Object.entries(obj.counters)) {
          if (typeof v === 'number' && v > 0) kinds.add(k);
        }
      }
      return kinds.size;
    }
    case 'opponents':
    case 'opponentsDealtDamage':
      return 1;
    case 'experienceCounters':
      return state.experienceCounters?.[ctx.controller] ?? 0;
    case 'commandZoneCasts':
      return Math.max(1, state.turn.spellsCastThisTurn?.[ctx.controller] ?? 1);
    case 'cardsDiscardedThisTurn':
      return (state.turn.discardedThisTurn ?? []).filter((d) => d.player === ctx.controller).length;
    case 'differentlyNamedTokens': {
      const names = new Set<string>();
      for (const obj of battlefieldObjects(state)) {
        if (controllerOf(state, obj.oid) === ctx.controller && obj.token) {
          names.add(obj.card.name);
        }
      }
      return names.size;
    }
    case 'greatestControlledPower': {
      let best = 0;
      for (const obj of battlefieldObjects(state)) {
        if (controllerOf(state, obj.oid) === ctx.controller && isCreatureObject(state, obj.oid)) {
          best = Math.max(best, powerOf(state, obj.oid));
        }
      }
      return best;
    }
    case 'spellTargets':
      return 1;
    case 'attachedAuras': {
      const subject = ctx.triggeringCreature ?? ctx.sourceOid;
      return attachedSources(state, subject).filter((oid) => hasSubtype(state, oid, 'Aura')).length;
    }
    case 'creaturesWithNegativePower':
      return battlefieldObjects(state).filter(
        (o) => isCreatureObject(state, o.oid) && powerOf(state, o.oid) < 0,
      ).length;
    case 'differentKeywordsControlled': {
      const kws = new Set<string>();
      for (const obj of battlefieldObjects(state)) {
        if (controllerOf(state, obj.oid) !== ctx.controller || !isCreatureObject(state, obj.oid)) continue;
        for (const kw of characteristicsOf(state, obj.oid).keywords) kws.add(kw);
      }
      return kws.size;
    }
    case 'chosenX':
      return Math.max(0, ctx.x ?? 0);
    default:
      return 0;
  }
}

function predefinedTokenSpec(kind: NonNullable<TokenEffect['predefined']>): TokenSpec {
  switch (kind) {
    case 'Treasure':
      return STANDARD_TREASURE_TOKEN;
    case 'Food':
      return STANDARD_FOOD_TOKEN;
    case 'Clue':
      return STANDARD_CLUE_TOKEN;
    case 'Blood':
      return STANDARD_BLOOD_TOKEN;
    case 'Map':
      return {
        name: 'Map',
        colors: [],
        subtypes: ['Map'],
        keywords: [],
        abilities: [],
      };
    case 'Powerstone':
      return STANDARD_POWERSTONE_TOKEN;
    case 'Walker':
      return {
        name: 'Walker',
        colors: ['B'],
        subtypes: ['Zombie'],
        power: 2,
        toughness: 2,
        keywords: [],
        abilities: [],
      };
    case 'Lander':
      return {
        name: 'Lander',
        colors: [],
        subtypes: ['Lander'],
        keywords: [],
        abilities: [],
      };
    case 'EldraziSpawn':
      return {
        name: 'Eldrazi Spawn',
        colors: [],
        subtypes: ['Eldrazi', 'Spawn'],
        power: 0,
        toughness: 1,
        keywords: [],
        abilities: [
          {
            kind: 'activated',
            cost: { mana: ZERO_MANA_COST, tapSelf: false, sacrificeSelf: true },
            effects: [{ kind: 'addMana', produces: ['C'], amount: 1 }],
          },
        ],
      };
    case 'PhyrexianMite':
      return {
        name: 'Phyrexian Mite',
        colors: [],
        artifact: true,
        subtypes: ['Phyrexian', 'Mite'],
        power: 1,
        toughness: 1,
        keywords: [],
        keywordAbilities: [{ kind: 'toxic', count: 1 }],
        abilities: [
          {
            kind: 'static',
            scope: 'self',
            subtype: null,
            modification: { kind: 'cantBlock' },
          },
        ],
      };
    case 'Incubator':
      return {
        name: 'Incubator',
        colors: [],
        subtypes: ['Incubator'],
        keywords: [],
        abilities: [],
      };
  }
}

function buildCustomTokenSpec(effect: TokenEffect): TokenSpec {
  if (effect.predefined !== undefined) {
    return predefinedTokenSpec(effect.predefined);
  }
  if (effect.equipmentToken) {
    return {
      name: effect.tokenName ?? 'Cragflame',
      ...(effect.legendaryToken ? { supertypes: ['legendary'] as const } : {}),
      colors: effect.colors ?? [],
      subtypes: ['Equipment'],
      keywords: [],
      abilities: [],
    };
  }
  const plainKeywords: Keyword[] = [];
  const kwAbilities: KeywordAbility[] = [];
  for (const kw of effect.keywords ?? []) {
    if (isGrantableKeywordAbilityKind(kw)) kwAbilities.push({ kind: kw } as KeywordAbility);
    else plainKeywords.push(kw as Keyword);
  }
  const abilities: NonNullable<TokenSpec['abilities']> = [];
  if (effect.quotedAbility === 'sacForColorless') {
    abilities.push({
      kind: 'activated',
      cost: { mana: ZERO_MANA_COST, tapSelf: false, sacrificeSelf: true },
      effects: [{ kind: 'addMana', produces: ['C'], amount: 1 }],
    });
  } else if (effect.quotedAbility === 'cantBlock') {
    abilities.push({
      kind: 'static',
      scope: 'self',
      subtype: null,
      modification: { kind: 'cantBlock' },
    });
  } else if (effect.quotedAbility === 'foodSacGain3') {
    abilities.push({
      kind: 'activated',
      cost: { mana: { ...ZERO_MANA_COST, generic: 2 }, tapSelf: true, sacrificeSelf: true },
      effects: [{ kind: 'gainLife', amount: 3, target: { kind: 'noTarget' } }],
    });
  }
  const subtypes = effect.subtypes ?? ['Creature'];
  return {
    name: effect.tokenName ?? subtypes.join(' '),
    ...(effect.legendaryToken ? { supertypes: ['legendary'] as const } : {}),
    colors: effect.colors ?? [],
    ...(effect.artifactCreature ? { artifact: true as const } : {}),
    subtypes: [...subtypes],
    power: effect.power ?? 1,
    toughness: effect.toughness ?? 1,
    keywords: plainKeywords,
    ...(kwAbilities.length > 0 ? { keywordAbilities: kwAbilities } : {}),
    abilities,
  };
}

function enterBattlefieldAttacking(trace: Trace, oid: ObjectId, defendingPlayer: PlayerId): Trace {
  const combat = trace.state.combat;
  if (combat === null) return trace;
  if (combat.attacks.some((a) => a.oid === oid)) return trace;
  return withState(trace, {
    ...trace.state,
    combat: {
      ...combat,
      attacks: [...combat.attacks, { oid, defender: defendingPlayer }],
    },
  });
}

function scheduleDeparture(
  trace: Trace,
  ctx: ApplyContext,
  when: 'nextEndStep' | 'endOfCombat',
  action: 'sacrifice' | 'exile',
  oids: readonly ObjectId[],
): Trace {
  if (oids.length === 0) return trace;
  return scheduleTokenDeparture(
    trace,
    {
      sourceOid: ctx.sourceOid,
      sourceCard: tryObject(trace.state, ctx.sourceOid)?.card,
      sourceAbilityIndex: 0,
      controller: ctx.controller,
    },
    { when, action },
    oids,
  );
}

// ============================================================================
// Execution table
// ============================================================================

export const pareto37aTopBlockersExecution: {
  readonly pareto37aTriggerCombatAndDamage: EffectExecution<'pareto37aTriggerCombatAndDamage'>;
  readonly pareto37aTriggerZoneCardAndStack: EffectExecution<'pareto37aTriggerZoneCardAndStack'>;
  readonly pareto37aTokenAndReplacement: EffectExecution<'pareto37aTokenAndReplacement'>;
  readonly pareto37aActivatedAndChoice: EffectExecution<'pareto37aActivatedAndChoice'>;
} = {
  // --------------------------------------------------------------------------
  // 1. pareto37aTriggerCombatAndDamage
  // --------------------------------------------------------------------------
  pareto37aTriggerCombatAndDamage: {
    recheck: 'untargeted',
    apply: (effect: CombatEffect, ctx) => {
      let current = ctx.trace;
      const targetOid = targetOidOf(ctx.target);
      const targetPlayer = targetPlayerOf(ctx.target);
      const trigOid = ctx.triggeringCreature;
      const opp = opponentOf(ctx.controller);
      const n = effect.amount ?? 1;

      switch (effect.mode) {
        case 'destroyDamagedOrBlocking': {
          const subject = targetOid ?? trigOid;
          if (subject === undefined || tryObject(current.state, subject)?.zone !== 'battlefield') {
            return current;
          }
          if (effect.subtype !== undefined && !hasSubtype(current.state, subject, effect.subtype)) {
            return current;
          }
          if (effect.exileInstead) return moveObject(current, subject, 'exile');
          return destroyPermanent(current, subject, 'destroyEffect');
        }
        case 'reflectTriggeringDamage': {
          const dmg = effect.scaleByDamage
            ? Math.max(0, ctx.triggeringDamageAmount ?? 0)
            : effect.amount !== undefined
              ? effect.amount
              : Math.max(0, powerOf(current.state, ctx.sourceOid));
          if (dmg <= 0) return current;
          const dmgSource = ctx.triggeringCreature ?? ctx.sourceOid;
          switch (effect.recipient) {
            case 'eachOtherOpponent':
              return current;
            case 'damagedController': {
              const damaged = trigOid ?? targetOid;
              const victim =
                damaged !== undefined && tryObject(current.state, damaged) !== undefined
                  ? controllerOf(current.state, damaged)
                  : opp;
              return applyDamage(current, [
                noncombatDamage(ctx.sourceOid, ctx.controller, { kind: 'player', player: victim }, dmg),
              ]);
            }
            case 'bothControllers': {
              const damaged = trigOid ?? targetOid;
              const victim =
                damaged !== undefined && tryObject(current.state, damaged) !== undefined
                  ? controllerOf(current.state, damaged)
                  : opp;
              return applyDamage(current, [
                noncombatDamage(ctx.sourceOid, ctx.controller, { kind: 'player', player: victim }, dmg),
                noncombatDamage(
                  ctx.sourceOid,
                  ctx.controller,
                  { kind: 'player', player: ctx.controller },
                  dmg,
                ),
              ]);
            }
            case 'selfController':
              return applyDamage(current, [
                noncombatDamage(
                  ctx.sourceOid,
                  ctx.controller,
                  { kind: 'player', player: ctx.controller },
                  dmg,
                ),
              ]);
            case 'eachBlockingCreature': {
              const entry = (current.state.combat?.blocks ?? []).find((b) => b.attacker === ctx.sourceOid);
              const blockers = (entry?.blockers ?? []).filter(
                (oid) => tryObject(current.state, oid)?.zone === 'battlefield',
              );
              if (blockers.length === 0) return current;
              return applyDamage(
                current,
                blockers.map((oid) =>
                  noncombatDamage(ctx.sourceOid, ctx.controller, { kind: 'permanent', oid }, dmg),
                ),
              );
            }
            case 'triggeringSource': {
              if (trigOid === undefined || tryObject(current.state, trigOid)?.zone !== 'battlefield') {
                return current;
              }
              return applyDamage(current, [
                noncombatDamage(ctx.sourceOid, ctx.controller, { kind: 'permanent', oid: trigOid }, dmg),
              ]);
            }
            case 'defendingPlayerPlaneswalker':
            case 'target':
            default: {
              const rec: DamageInstance['recipient'] =
                targetOid !== undefined
                  ? { kind: 'permanent', oid: targetOid }
                  : { kind: 'player', player: targetPlayer ?? opp };
              return applyDamage(current, [noncombatDamage(dmgSource, ctx.controller, rec, dmg)]);
            }
          }
        }
        case 'gainTriggeringDamageLife': {
          const dmg = Math.max(0, ctx.triggeringDamageAmount ?? effect.amount ?? 0);
          if (dmg <= 0) return current;
          const who =
            effect.recipient === 'triggeringPlayer'
              ? (ctx.triggeringPlayer ?? ctx.controller)
              : ctx.controller;
          return gainLife(current, who, dmg, false);
        }
        case 'putCountersEqualToDamage': {
          const cnt = effect.scaleByDamage
            ? Math.max(0, ctx.triggeringDamageAmount ?? 0)
            : (effect.amount ?? 1);
          if (cnt <= 0) return current;
          const dest =
            effect.recipient === 'triggeringCreature'
              ? (trigOid ?? ctx.sourceOid)
              : effect.recipient === 'target'
                ? (targetOid ?? ctx.sourceOid)
                : ctx.sourceOid;
          if (tryObject(current.state, dest)?.zone !== 'battlefield') return current;
          return placeCounters(current, dest, effect.counter ?? 'plusOnePlusOne', cnt);
        }
        case 'preventLifeGainRestOfGame': {
          const victim = ctx.triggeringPlayer ?? targetPlayer ?? opp;
          const existing = current.state.turn.cantGainLifePlayersThisTurn ?? [];
          if (existing.includes(victim)) return current;
          return withState(current, {
            ...current.state,
            turn: {
              ...current.state.turn,
              cantGainLifePlayersThisTurn: [...existing, victim],
            },
          });
        }
        case 'delayedEndOfCombatDamage': {
          const subject = trigOid ?? targetOid;
          if (subject === undefined || tryObject(current.state, subject)?.zone !== 'battlefield') {
            return current;
          }
          return applyDamage(current, [
            noncombatDamage(ctx.sourceOid, ctx.controller, { kind: 'permanent', oid: subject }, n),
          ]);
        }
        case 'combatDamageDrainAndLibrary': {
          const victim = targetPlayer ?? ctx.triggeringPlayer ?? opp;
          const loss = effect.life ?? 1;
          if (loss > 0) current = loseLife(current, victim, loss);
          if (effect.millCount !== undefined && effect.millCount > 0) {
            current = millCards(current, victim, effect.millCount);
          }
          const gain = effect.secondaryAmount ?? 0;
          if (gain > 0) current = gainLife(current, ctx.controller, gain, false);
          if (effect.scryCount !== undefined && effect.scryCount > 0) {
            current = resolveSimpleScryOrSurveil(current, ctx.controller, effect.scryCount, false);
          }
          if (effect.surveilCount !== undefined && effect.surveilCount > 0) {
            current = resolveSimpleScryOrSurveil(current, ctx.controller, effect.surveilCount, true);
          }
          return current;
        }
        case 'givePoisonOrRadCounters': {
          if (effect.radCounter) {
            // CR 725: rad counters are tracked on players; in absence of a separate rad slot, mill N at precombat.
            if (effect.recipient === 'eachPlayer') {
              current = millCards(current, 0, n);
              return millCards(current, 1, n);
            }
            return millCards(current, targetPlayer ?? ctx.triggeringPlayer ?? opp, n);
          }
          if (effect.recipient === 'eachPlayer') {
            current = givePlayerCounters(current, 0, 'poison', n);
            return givePlayerCounters(current, 1, 'poison', n);
          }
          if (effect.recipient === 'eachOpponent') {
            return givePlayerCounters(current, opp, 'poison', n);
          }
          const victim = targetPlayer ?? ctx.triggeringPlayer ?? opp;
          return givePlayerCounters(current, victim, 'poison', n);
        }
        case 'untapGroupAndExtraCombat': {
          if (effect.combatScope === 'selfAndControlledSubtype') {
            if (tryObject(current.state, ctx.sourceOid)?.zone === 'battlefield') {
              current = untapObject(current, ctx.sourceOid);
            }
            const sub = effect.subtype ?? 'Samurai';
            for (const obj of battlefieldObjects(current.state)) {
              if (
                controllerOf(current.state, obj.oid) === ctx.controller &&
                hasSubtype(current.state, obj.oid, sub)
              ) {
                current = untapObject(current, obj.oid);
              }
            }
          } else if (effect.combatScope === 'allControlledCreatures') {
            for (const obj of battlefieldObjects(current.state)) {
              if (
                controllerOf(current.state, obj.oid) === ctx.controller &&
                isCreatureObject(current.state, obj.oid)
              ) {
                current = untapObject(current, obj.oid);
              }
            }
          } else if (effect.combatScope === 'allControlledSnowPermanents') {
            for (const obj of battlefieldObjects(current.state)) {
              if (
                controllerOf(current.state, obj.oid) === ctx.controller &&
                characteristicsOf(current.state, obj.oid).supertypes.includes('snow')
              ) {
                current = untapObject(current, obj.oid);
              }
            }
          } else if (effect.combatScope === 'landsUpToGreatestPower') {
            const x = evalDynamicCount(current.state, ctx, 'greatestControlledPower');
            const tappedLands = battlefieldObjects(current.state).filter(
              (o) =>
                controllerOf(current.state, o.oid) === ctx.controller &&
                hasCardType(current.state, o.oid, 'land') &&
                o.tapped,
            );
            for (const land of tappedLands.slice(0, x)) {
              current = untapObject(current, land.oid);
            }
          } else {
            for (const atk of current.state.combat?.attacks ?? []) {
              if (tryObject(current.state, atk.oid)?.zone === 'battlefield') {
                current = untapObject(current, atk.oid);
              }
            }
          }
          if (effect.addExtraCombat) {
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
        case 'tapAndOptionalFreeze': {
          const subject = targetOid ?? trigOid;
          if (subject === undefined || tryObject(current.state, subject)?.zone !== 'battlefield') {
            return current;
          }
          current = tapObject(current, subject);
          if (effect.doesntUntapNextUntap) {
            current = placeCounters(current, subject, 'stun', 1);
          }
          return current;
        }
        case 'combatRestrictionOrNoDamage': {
          const subject = targetOid ?? trigOid ?? ctx.sourceOid;
          if (
            effect.restriction === 'cantBeBlockedThisCombat' ||
            effect.restriction === 'cantBeBlockedThisTurn'
          ) {
            if (tryObject(current.state, subject)?.zone === 'battlefield') {
              current = addTurnCombatRule(current, 'cantBeBlockedThisTurn', ctx.sourceOid, subject);
            }
            return current;
          }
          if (effect.restriction === 'cantAttackNextTurn') {
            if (tryObject(current.state, subject)?.zone === 'battlefield') {
              current = addTurnCombatRule(current, 'cantBlockThisTurn', ctx.sourceOid, subject);
            }
            return current;
          }
          if (effect.life !== undefined && effect.life > 0) {
            current = loseLife(current, opp, effect.life);
          }
          if (
            effect.gainControlTarget &&
            targetOid !== undefined &&
            tryObject(current.state, targetOid)?.zone === 'battlefield'
          ) {
            current = grantPermanentControl(current, ctx.sourceOid, targetOid, ctx.controller);
          }
          if (
            effect.destroyTargetArtifact &&
            targetOid !== undefined &&
            tryObject(current.state, targetOid)?.zone === 'battlefield'
          ) {
            current = destroyPermanent(current, targetOid, 'destroyEffect');
          }
          if (effect.amount !== undefined && effect.amount > 0 && targetOid !== undefined) {
            current = applyDamage(current, [
              noncombatDamage(
                ctx.sourceOid,
                ctx.controller,
                { kind: 'permanent', oid: targetOid },
                effect.amount,
              ),
            ]);
          }
          return current;
        }
        case 'pumpOrGrantCombatantsUntilEot': {
          const duration: EffectDuration = 'endOfTurn';
          let oids: ObjectId[] = [];
          if (effect.combatScope === 'self') {
            if (tryObject(current.state, ctx.sourceOid)?.zone === 'battlefield') oids = [ctx.sourceOid];
          } else if (effect.combatScope === 'triggeringCreature') {
            if (trigOid !== undefined && tryObject(current.state, trigOid)?.zone === 'battlefield')
              oids = [trigOid];
          } else if (effect.combatScope === 'allBlockingCreatures') {
            const set = new Set<ObjectId>();
            for (const b of current.state.combat?.blocks ?? []) {
              for (const blk of b.blockers) {
                if (tryObject(current.state, blk)?.zone === 'battlefield') set.add(blk);
              }
            }
            oids = [...set];
          } else if (effect.combatScope === 'attackingWithKeyword') {
            oids = (current.state.combat?.attacks ?? [])
              .map((a) => a.oid)
              .filter((oid) => tryObject(current.state, oid)?.zone === 'battlefield');
          } else if (effect.combatScope === 'controlledSubtype') {
            const sub = effect.subtype ?? 'Pirate';
            oids = battlefieldObjects(current.state)
              .filter(
                (o) =>
                  controllerOf(current.state, o.oid) === ctx.controller &&
                  hasSubtype(current.state, o.oid, sub),
              )
              .map((o) => o.oid);
          } else if (effect.combatScope === 'allControlledCreatures') {
            oids = battlefieldObjects(current.state)
              .filter(
                (o) =>
                  controllerOf(current.state, o.oid) === ctx.controller &&
                  isCreatureObject(current.state, o.oid),
              )
              .map((o) => o.oid);
          } else if (targetOid !== undefined && tryObject(current.state, targetOid)?.zone === 'battlefield') {
            oids = [targetOid];
          }

          if (effect.doublePower) {
            for (const oid of oids) {
              const p = Math.max(0, powerOf(current.state, oid));
              if (p > 0) current = pumpOids(current, ctx.sourceOid, [oid], p, 0, duration);
            }
          } else if (effect.dynamicPt !== undefined) {
            const x = evalDynamicCount(current.state, ctx, effect.countSource, effect.subtype);
            if (x > 0) {
              const p = effect.dynamicPt === 'minusXMinusZero' ? -x : x;
              const t = effect.dynamicPt === 'plusXPlusX' ? x : 0;
              current = pumpOids(current, ctx.sourceOid, oids, p, t, duration);
            }
          } else if (effect.power !== undefined || effect.toughness !== undefined) {
            current = pumpOids(
              current,
              ctx.sourceOid,
              oids,
              effect.power ?? 0,
              effect.toughness ?? 0,
              duration,
            );
          }

          if (effect.keywords !== undefined && effect.keywords.length > 0) {
            current = grantKeywords(current, ctx.sourceOid, oids, effect.keywords, duration);
          }
          if (effect.deathtouchIfToken) {
            const tokOids = oids.filter((oid) => tryObject(current.state, oid)?.token === true);
            if (tokOids.length > 0) {
              current = grantKeywords(current, ctx.sourceOid, tokOids, ['deathtouch'], duration);
            }
          }
          if (effect.sacrificeAtNextEndStep && oids.length > 0) {
            current = scheduleDeparture(current, ctx, 'nextEndStep', 'sacrifice', oids);
          }
          if (effect.drawIfPowerAtLeast !== undefined) {
            if (powerOf(current.state, ctx.sourceOid) >= effect.drawIfPowerAtLeast) {
              current = drawCards(current, ctx.controller, 1);
            }
          }
          if (effect.drawCards !== undefined && effect.countSource === 'creaturesWithNegativePower') {
            const x = evalDynamicCount(current.state, ctx, 'creaturesWithNegativePower');
            if (x > 0) current = drawCards(current, ctx.controller, x);
          }
          return current;
        }
        case 'setBasePtOrAnimateUntilEot': {
          const subject = effect.combatScope === 'self' ? ctx.sourceOid : (targetOid ?? ctx.sourceOid);
          if (tryObject(current.state, subject)?.zone !== 'battlefield') return current;
          if (effect.untapTarget) current = untapObject(current, subject);
          const bp = effect.copySelfPt
            ? Math.max(0, powerOf(current.state, ctx.sourceOid))
            : (effect.basePower ?? 4);
          const bt = effect.copySelfPt
            ? Math.max(0, toughnessOf(current.state, ctx.sourceOid))
            : (effect.baseToughness ?? 4);
          if (effect.subtypes !== undefined || effect.stillEnchantment || effect.makeLegendary) {
            current = addTypeEffect(
              current,
              ctx.sourceOid,
              subject,
              ['creature'],
              effect.subtypes ?? [],
              'endOfTurn',
              effect.makeLegendary === true,
            );
          }
          current = setBasePtEffect(current, ctx.sourceOid, subject, bp, bt, 'endOfTurn');
          if (effect.keywords !== undefined && effect.keywords.length > 0) {
            current = grantKeywords(current, ctx.sourceOid, [subject], effect.keywords, 'endOfTurn');
          }
          return current;
        }
        case 'destroyAllAurasOnTriggering': {
          const subject = trigOid ?? targetOid;
          if (subject === undefined) return current;
          const auras = attachedSources(current.state, subject).filter((oid) =>
            hasSubtype(current.state, oid, 'Aura'),
          );
          for (const aura of auras) {
            if (tryObject(current.state, aura)?.zone === 'battlefield') {
              current = destroyPermanent(current, aura, 'destroyEffect');
            }
          }
          return current;
        }
        case 'sacrificeHalfNonSubtypeRoundedUp': {
          const exclude = effect.excludeSubtype ?? effect.subtype ?? 'Demon';
          const eligible = battlefieldObjects(current.state).filter(
            (o) =>
              controllerOf(current.state, o.oid) === ctx.controller &&
              !hasSubtype(current.state, o.oid, exclude),
          );
          const toSac = Math.ceil(eligible.length / 2);
          for (const obj of eligible.slice(0, toSac)) {
            if (tryObject(current.state, obj.oid)?.zone === 'battlefield') {
              current = sacrificePermanent(current, obj.oid, ctx.controller);
            }
          }
          return current;
        }
        case 'putFromHandTappedAttackingOrBlocking': {
          if (effect.bounceSelfAndBlock) {
            if (tryObject(current.state, ctx.sourceOid)?.zone !== 'battlefield') return current;
            current = moveObject(current, ctx.sourceOid, 'hand');
            const handCreature = playerOf(current.state, ctx.controller).hand.find((oid) => {
              const obj = tryObject(current.state, oid);
              return obj !== undefined && printedCardTypes(obj.card).includes('creature');
            });
            if (handCreature !== undefined) {
              current = moveObject(current, handCreature, 'battlefield', { controller: ctx.controller });
            }
            return current;
          }
          const selfP = powerOf(current.state, ctx.sourceOid);
          const handCard = playerOf(current.state, ctx.controller).hand.find((oid) => {
            const obj = tryObject(current.state, oid);
            if (obj === undefined || obj.card.kind !== 'creature') return false;
            if (
              effect.subtypes !== undefined &&
              !effect.subtypes.some((s) => obj.card.subtypes.includes(s))
            ) {
              return false;
            }
            if (
              effect.lesserPowerThanSelf &&
              (typeof obj.card.power !== 'number' || obj.card.power >= selfP)
            ) {
              return false;
            }
            return true;
          });
          if (handCard !== undefined) {
            current = moveObject(current, handCard, 'battlefield', {
              controller: ctx.controller,
              tapped: true,
            });
            current = enterBattlefieldAttacking(current, handCard, opp);
          }
          return current;
        }
        case 'becomeCopyOfTargetOrTriggering': {
          const dest =
            effect.combatScope === 'triggeringCreature' ? (trigOid ?? ctx.sourceOid) : ctx.sourceOid;
          const templateOid =
            effect.combatScope === 'triggeringCreature' ? ctx.sourceOid : (targetOid ?? trigOid);
          if (templateOid === undefined) return current;
          const destObj = tryObject(current.state, dest);
          const tmplObj = tryObject(current.state, templateOid);
          if (destObj === undefined || tmplObj === undefined || destObj.zone !== 'battlefield')
            return current;
          const id = continuousEffectId(current.state.nextId);
          return appendContinuous(current, {
            id,
            kind: 'copy',
            layer: '1',
            affects: onlyObject(dest),
            copyOf: templateOid,
            ...(effect.keepSelfName ? { exceptName: destObj.card.name } : {}),
            duration: 'permanent',
            timestamp: current.state.nextId,
            sourceOid: ctx.sourceOid,
            enabledWhile: null,
          });
        }
        case 'giveControlOfSelfToTriggeringOrOpponent': {
          if (tryObject(current.state, ctx.sourceOid)?.zone !== 'battlefield') return current;
          const newCtrl = targetPlayer ?? ctx.triggeringPlayer ?? opp;
          return grantPermanentControl(current, ctx.sourceOid, ctx.sourceOid, newCtrl);
        }
        case 'removeCounterFromSelf': {
          const obj = tryObject(current.state, ctx.sourceOid);
          if (obj === undefined || obj.zone !== 'battlefield') return current;
          const c = effect.counter ?? 'plusOnePlusOne';
          if (counterCount(obj.counters, c) < n) return current;
          return removeCounters(current, ctx.sourceOid, c, n).trace;
        }
        case 'conniveSelfOrTarget': {
          const subject = effect.combatScope === 'target' ? (targetOid ?? ctx.sourceOid) : ctx.sourceOid;
          const cnt =
            effect.countSource !== undefined
              ? evalDynamicCount(current.state, ctx, effect.countSource, effect.subtype)
              : n;
          return resolveConnive(current, ctx.controller, subject, cnt);
        }
        case 'suspectOrExileIfSuspected': {
          if (targetOid === undefined) return current;
          const obj = tryObject(current.state, targetOid);
          if (obj === undefined || obj.zone !== 'battlefield') return current;
          if (effect.exileIfAlreadySuspected && obj.suspected === true) {
            return moveObject(current, targetOid, 'exile');
          }
          current = withState(current, putObject(current.state, { ...obj, suspected: true }));
          if (effect.goadAllSuspected) {
            for (const perm of battlefieldObjects(current.state)) {
              if (perm.suspected === true && controllerOf(current.state, perm.oid) !== ctx.controller) {
                current = withState(
                  current,
                  putObject(current.state, { ...perm, goadedUntilNextTurnBy: ctx.controller }),
                );
              }
            }
          }
          return current;
        }
        case 'blightAndPayoff': {
          const creature = battlefieldObjects(current.state).find(
            (o) =>
              controllerOf(current.state, o.oid) === ctx.controller && isCreatureObject(current.state, o.oid),
          );
          if (creature === undefined) return current;
          current = placeCounters(current, creature.oid, 'minusOneMinusOne', n);
          if (effect.drawCards !== undefined) current = drawCards(current, ctx.controller, effect.drawCards);
          if (effect.life !== undefined && effect.life > 0)
            current = loseLife(current, ctx.controller, effect.life);
          return current;
        }
        case 'fightTargetCreatures': {
          const a = targetOid ?? current.state.combat?.attacks[0]?.oid;
          const b = battlefieldObjects(current.state).find(
            (o) => controllerOf(current.state, o.oid) === opp && isCreatureObject(current.state, o.oid),
          )?.oid;
          if (a === undefined || b === undefined) return current;
          return fightCreatures(current, a, b);
        }
        case 'turnFaceDownCreatureFaceUp': {
          const fd = battlefieldObjects(current.state).find(
            (o) => controllerOf(current.state, o.oid) === ctx.controller && o.faceDown === true,
          );
          if (fd === undefined) return current;
          const { faceDown: _fd, faceDownWard: _fdw, ...rest } = fd;
          return withState(current, putObject(current.state, rest));
        }
        case 'payCostForCombatBuff': {
          if (effect.costKind === 'energy') {
            const cost = effect.energyCost ?? 3;
            if ((playerOf(current.state, ctx.controller).energy ?? 0) < cost) return current;
            current = spendEnergy(current, ctx.controller, cost);
          } else if (effect.costKind === 'mana' && effect.manaCost !== undefined) {
            const plan = planPayment(current.state, ctx.controller, effect.manaCost);
            if (plan === null) return current;
            current = executePayment(current, ctx.controller, effect.manaCost, plan);
          } else if (effect.costKind === 'life') {
            const cost = effect.life ?? 2;
            if (playerOf(current.state, ctx.controller).life < cost) return current;
            current = loseLife(current, ctx.controller, cost);
          } else if (effect.costKind === 'sacrificeSelf') {
            if (tryObject(current.state, ctx.sourceOid)?.zone !== 'battlefield') return current;
            current = sacrificePermanent(current, ctx.sourceOid, ctx.controller);
          } else if (effect.costKind === 'sacrificeTreasure') {
            const treas = battlefieldObjects(current.state).find(
              (o) =>
                controllerOf(current.state, o.oid) === ctx.controller &&
                hasSubtype(current.state, o.oid, 'Treasure'),
            );
            if (treas === undefined) return current;
            current = sacrificePermanent(current, treas.oid, ctx.controller);
          } else if (effect.costKind === 'sacrificeAnotherCreature') {
            const sac = battlefieldObjects(current.state).find(
              (o) =>
                controllerOf(current.state, o.oid) === ctx.controller &&
                o.oid !== ctx.sourceOid &&
                isCreatureObject(current.state, o.oid),
            );
            if (sac === undefined) return current;
            const sacPower = Math.max(0, powerOf(current.state, sac.oid));
            current = sacrificePermanent(current, sac.oid, ctx.controller);
            if (
              effect.keepCountersOnSelf &&
              sacPower > 0 &&
              tryObject(current.state, ctx.sourceOid)?.zone === 'battlefield'
            ) {
              current = placeCounters(current, ctx.sourceOid, 'plusOnePlusOne', sacPower);
              return current;
            }
          }
          const dest = targetOid ?? ctx.sourceOid;
          if (effect.destroyCreatureAndLand) {
            if (targetOid !== undefined && tryObject(current.state, targetOid)?.zone === 'battlefield') {
              current = destroyPermanent(current, targetOid, 'destroyEffect');
            }
            return current;
          }
          if (effect.counter !== undefined && tryObject(current.state, dest)?.zone === 'battlefield') {
            current = placeCounters(current, dest, effect.counter, effect.amount ?? 1);
          }
          if (effect.extraCounter !== undefined && tryObject(current.state, dest)?.zone === 'battlefield') {
            current = placeCounters(current, dest, effect.extraCounter, 1);
          }
          if (effect.subtype !== undefined && tryObject(current.state, dest)?.zone === 'battlefield') {
            current = addTypeEffect(current, ctx.sourceOid, dest, [], [effect.subtype], 'permanent');
          }
          if (effect.drawCards !== undefined) {
            current = drawCards(current, ctx.controller, effect.drawCards);
          }
          if (effect.combatScope === 'allControlledCreatures') {
            const oids = battlefieldObjects(current.state)
              .filter(
                (o) =>
                  controllerOf(current.state, o.oid) === ctx.controller &&
                  isCreatureObject(current.state, o.oid),
              )
              .map((o) => o.oid);
            const p =
              effect.dynamicPt === 'plusXPlusZero'
                ? evalDynamicCount(current.state, ctx, effect.countSource, effect.subtype)
                : (effect.power ?? 0);
            const t = effect.toughness ?? 0;
            if (p !== 0 || t !== 0) current = pumpOids(current, ctx.sourceOid, oids, p, t, 'endOfTurn');
          } else if (tryObject(current.state, dest)?.zone === 'battlefield') {
            const p =
              effect.dynamicPt === 'plusXPlusZero'
                ? evalDynamicCount(current.state, ctx, effect.countSource, effect.subtype)
                : (effect.power ?? 0);
            const t = effect.toughness ?? 0;
            if (p !== 0 || t !== 0) current = pumpOids(current, ctx.sourceOid, [dest], p, t, 'endOfTurn');
            if (effect.keywords !== undefined) {
              current = grantKeywords(current, ctx.sourceOid, [dest], effect.keywords, 'endOfTurn');
            }
            if (effect.restriction === 'cantBeBlockedThisTurn') {
              current = addTurnCombatRule(current, 'cantBeBlockedThisTurn', ctx.sourceOid, dest);
            }
          }
          return current;
        }
        case 'putCountersAndDrawPerSubtype': {
          const x = evalDynamicCount(
            current.state,
            ctx,
            effect.countSource ?? 'controlledSubtype',
            effect.subtype,
            effect.secondaryAmount ?? 2,
          );
          if (effect.drainMode) {
            if (x > 0) {
              current = applyDamage(current, [
                noncombatDamage(ctx.sourceOid, ctx.controller, { kind: 'player', player: opp }, x),
              ]);
              current = gainLife(current, ctx.controller, x, false);
            }
            return current;
          }
          if (x > 0) {
            for (const obj of battlefieldObjects(current.state)) {
              if (
                controllerOf(current.state, obj.oid) === ctx.controller &&
                isCreatureObject(current.state, obj.oid)
              ) {
                current = placeCounters(current, obj.oid, effect.counter ?? 'plusOnePlusOne', x);
              }
            }
          }
          if (effect.secondarySubtype !== undefined) {
            const drawN = evalDynamicCount(current.state, ctx, 'controlledSubtype', effect.secondarySubtype);
            if (drawN > 0) current = drawCards(current, ctx.controller, drawN);
          }
          return current;
        }
        case 'damageTriggeringAndPumpIfSubtype': {
          if (trigOid === undefined || tryObject(current.state, trigOid)?.zone !== 'battlefield') {
            return current;
          }
          const matchesSub =
            effect.subtype !== undefined && hasSubtype(current.state, trigOid, effect.subtype);
          current = applyDamage(current, [
            noncombatDamage(ctx.sourceOid, ctx.controller, { kind: 'permanent', oid: trigOid }, n),
          ]);
          if (matchesSub && tryObject(current.state, ctx.sourceOid)?.zone === 'battlefield') {
            current = pumpOids(
              current,
              ctx.sourceOid,
              [ctx.sourceOid],
              effect.power ?? 2,
              effect.toughness ?? 0,
            );
          }
          return current;
        }
        case 'destroyArtifactAndDealSubtypeCountDamage': {
          if (targetOid === undefined || tryObject(current.state, targetOid)?.zone !== 'battlefield') {
            return current;
          }
          const artCtrl = controllerOf(current.state, targetOid);
          current = destroyPermanent(current, targetOid, 'destroyEffect');
          if (tryObject(current.state, targetOid)?.zone === 'graveyard') {
            const cnt = evalDynamicCount(current.state, ctx, 'controlledSubtype', effect.subtype ?? 'Ally');
            if (cnt > 0) {
              current = applyDamage(current, [
                noncombatDamage(ctx.sourceOid, ctx.controller, { kind: 'player', player: artCtrl }, cnt),
              ]);
            }
          }
          return current;
        }
        case 'putCounterOnControlledScope': {
          const counter = effect.counter ?? 'plusOnePlusOne';
          if (effect.combatScope === 'controlledEquipment') {
            for (const obj of battlefieldObjects(current.state)) {
              if (
                controllerOf(current.state, obj.oid) === ctx.controller &&
                hasSubtype(current.state, obj.oid, 'Equipment')
              ) {
                current = placeCounters(current, obj.oid, counter, n);
              }
            }
          } else if (effect.combatScope === 'eachPlayerOneNonland') {
            for (const p of [0, 1] as const) {
              const perm = battlefieldObjects(current.state).find(
                (o) => controllerOf(current.state, o.oid) === p && !hasCardType(current.state, o.oid, 'land'),
              );
              if (perm !== undefined) current = placeCounters(current, perm.oid, counter, n);
            }
          } else if (effect.subtype !== undefined) {
            for (const obj of battlefieldObjects(current.state)) {
              if (
                controllerOf(current.state, obj.oid) === ctx.controller &&
                hasSubtype(current.state, obj.oid, effect.subtype)
              ) {
                current = placeCounters(current, obj.oid, counter, n);
              }
            }
          } else if (targetOid !== undefined && tryObject(current.state, targetOid)?.zone === 'battlefield') {
            current = placeCounters(current, targetOid, counter, n);
          }
          if (effect.proliferateAfter) current = resolveProliferate(current, ctx.controller);
          return current;
        }
        case 'proliferateAndOptionalDrain': {
          current = resolveProliferate(current, ctx.controller);
          if (effect.life !== undefined && effect.life > 0) {
            current = loseLife(current, opp, effect.life);
            current = gainLife(current, ctx.controller, effect.life, false);
          }
          return current;
        }
      }
    },
  },

  // --------------------------------------------------------------------------
  // 2. pareto37aTriggerZoneCardAndStack
  // --------------------------------------------------------------------------
  pareto37aTriggerZoneCardAndStack: {
    recheck: 'untargeted',
    apply: (effect: ZoneEffect, ctx) => {
      let current = ctx.trace;
      const targetOid = targetOidOf(ctx.target);
      const trigOid = ctx.triggeringCreature;
      const opp = opponentOf(ctx.controller);
      const n =
        effect.countSource !== undefined
          ? evalDynamicCount(current.state, ctx, effect.countSource, effect.subtype)
          : (effect.amount ?? 1);

      switch (effect.mode) {
        case 'exileTopAndCastOrPlay': {
          if (effect.shuffleFirst) current = shuffleLibrary(current, ctx.controller);
          const players: readonly PlayerId[] =
            effect.libraryScope === 'eachPlayersLibrary'
              ? [ctx.controller, opp]
              : effect.libraryScope === 'triggeringPlayersLibrary'
                ? [ctx.triggeringPlayer ?? opp]
                : [ctx.controller];
          const exiled: ObjectId[] = [];
          for (const p of players) {
            for (let i = 0; i < Math.max(1, n); i += 1) {
              const top = playerOf(current.state, p).library[0];
              if (top === undefined) break;
              current = moveObject(current, top, 'exile');
              exiled.push(top);
            }
          }
          if (exiled.length > 0) {
            if (effect.duration === 'whileExiled') {
              current = grantExileCastsIndefinitely(current, ctx.controller, exiled);
            } else {
              current = grantExileCastsThisTurn(current, ctx.controller, exiled);
            }
            if (
              effect.noncreatureCounterOnSelf &&
              tryObject(current.state, ctx.sourceOid)?.zone === 'battlefield'
            ) {
              const noncreatures = exiled.filter((oid) => {
                const obj = tryObject(current.state, oid);
                return obj !== undefined && !printedCardTypes(obj.card).includes('creature');
              }).length;
              if (noncreatures > 0) {
                current = placeCounters(current, ctx.sourceOid, 'plusOnePlusOne', noncreatures);
              }
            }
          }
          return current;
        }
        case 'revealTopCastFreeOrDrawOrPut': {
          if (effect.scryBefore !== undefined && effect.scryBefore > 0) {
            current = resolveSimpleScryOrSurveil(current, ctx.controller, effect.scryBefore, false);
          }
          const top = playerOf(current.state, ctx.controller).library[0];
          if (top === undefined) return current;
          const topObj = tryObject(current.state, top);
          if (topObj === undefined) return current;
          const mv = cardManaValue(topObj.card);
          const isCreature = printedCardTypes(topObj.card).includes('creature');
          if (effect.filterKind === 'oddManaValue') {
            if (mv % 2 === 1 && !printedCardTypes(topObj.card).includes('land')) {
              current = moveObject(current, top, 'exile');
              return grantExileCastsThisTurn(current, ctx.controller, [top]);
            }
            return effect.drawIfNotCast ? drawCards(current, ctx.controller, 1) : current;
          }
          if (effect.filterKind === 'creature') {
            const fitsMv = effect.maxMvFixed === undefined || mv <= effect.maxMvFixed;
            if (isCreature && fitsMv) {
              if (effect.destination === 'battlefieldTappedAndAttacking') {
                current = moveObject(current, top, 'battlefield', {
                  controller: ctx.controller,
                  tapped: true,
                });
                return enterBattlefieldAttacking(current, top, opp);
              }
              return moveObject(current, top, 'hand');
            }
            if (effect.putGyIfNotHand) return moveObject(current, top, 'graveyard');
            if (effect.putBottomIfNotCreature) return putOnLibrary(current, top, 'bottom');
          }
          return current;
        }
        case 'lookTopCastOrReorder': {
          const lib = playerOf(current.state, ctx.controller).library;
          const count = Math.max(0, Math.min(n, lib.length));
          if (count === 0) return current;
          const topSlice = lib.slice(0, count);
          const mvCap = effect.maxMvBySelfPower
            ? Math.max(0, powerOf(current.state, ctx.sourceOid))
            : effect.maxMvByGreatestPower
              ? evalDynamicCount(current.state, ctx, 'greatestControlledPower')
              : 99;
          const pick = topSlice.find((oid) => {
            const obj = tryObject(current.state, oid);
            if (obj === undefined) return false;
            if (effect.filterKind === 'instantOrSorcery') {
              const t = printedCardTypes(obj.card);
              if (!t.includes('instant') && !t.includes('sorcery')) return false;
            }
            return cardManaValue(obj.card) <= mvCap && !printedCardTypes(obj.card).includes('land');
          });
          if (effect.freeCast && pick !== undefined) {
            current = moveObject(current, pick, 'exile');
            current = grantExileCastsThisTurn(current, ctx.controller, [pick]);
            for (const rest of topSlice) {
              if (rest !== pick && tryObject(current.state, rest)?.zone === 'library') {
                current = putOnLibrary(current, rest, 'bottom');
              }
            }
            return current;
          }
          const keep = pick ?? topSlice[0]!;
          for (const rest of topSlice) {
            if (rest !== keep && tryObject(current.state, rest)?.zone === 'library') {
              current = putOnLibrary(current, rest, 'bottom');
            }
          }
          return current;
        }
        case 'revealUntilMatchingToHandOrCast': {
          if (effect.manaCost !== undefined) {
            const plan = planPayment(current.state, ctx.controller, effect.manaCost);
            if (plan === null) return current;
            current = executePayment(current, ctx.controller, effect.manaCost, plan);
          }
          const lib = [...playerOf(current.state, ctx.controller).library];
          const revealed: ObjectId[] = [];
          let found: ObjectId | undefined;
          for (const oid of lib) {
            const obj = tryObject(current.state, oid);
            if (obj === undefined) continue;
            if (
              (effect.filterKind === 'creature' && printedCardTypes(obj.card).includes('creature')) ||
              (effect.filterKind === 'land' && printedCardTypes(obj.card).includes('land')) ||
              effect.filterKind === 'any' ||
              effect.filterKind === undefined
            ) {
              found = oid;
              break;
            }
            revealed.push(oid);
          }
          if (found !== undefined) {
            current = moveObject(current, found, 'hand');
          }
          for (const oid of revealed) {
            if (tryObject(current.state, oid)?.zone === 'library') {
              current = effect.putRestIntoGraveyard
                ? moveObject(current, oid, 'graveyard')
                : putOnLibrary(current, oid, 'bottom');
            }
          }
          return current;
        }
        case 'discoverByStat': {
          const cap = Math.max(0, n);
          const lib = [...playerOf(current.state, ctx.controller).library];
          const skipped: ObjectId[] = [];
          let hit: ObjectId | undefined;
          for (const oid of lib) {
            const obj = tryObject(current.state, oid);
            if (obj === undefined) continue;
            if (!printedCardTypes(obj.card).includes('land') && cardManaValue(obj.card) <= cap) {
              hit = oid;
              break;
            }
            skipped.push(oid);
          }
          if (hit !== undefined) {
            current = moveObject(current, hit, 'hand');
          }
          for (const oid of skipped) {
            if (tryObject(current.state, oid)?.zone === 'library') {
              current = putOnLibrary(current, oid, 'bottom');
            }
          }
          return current;
        }
        case 'searchLibraryPutOnTop': {
          const match = playerOf(current.state, ctx.controller).library.find((oid) => {
            const obj = tryObject(current.state, oid);
            if (obj === undefined) return false;
            if (effect.cardKind !== undefined && !printedCardTypes(obj.card).includes(effect.cardKind))
              return false;
            return true;
          });
          current = shuffleLibrary(current, ctx.controller);
          if (match !== undefined && tryObject(current.state, match)?.zone === 'library') {
            current = putOnLibrary(current, match, 'top');
          }
          return current;
        }
        case 'conditionalDrawLootOrScry': {
          if (effect.condKind === 'controlAnotherArtifactCreature') {
            const has = battlefieldObjects(current.state).some(
              (o) =>
                controllerOf(current.state, o.oid) === ctx.controller &&
                o.oid !== ctx.sourceOid &&
                hasCardType(current.state, o.oid, 'artifact') &&
                isCreatureObject(current.state, o.oid),
            );
            if (!has) return current;
          } else if (effect.condKind === 'controlThreeArtifactsElseSixPump') {
            const arts = evalDynamicCount(current.state, ctx, 'controlledArtifacts');
            if (arts >= 3) current = drawCards(current, ctx.controller, 1);
            if (arts >= 6) {
              const oids = battlefieldObjects(current.state)
                .filter(
                  (o) =>
                    controllerOf(current.state, o.oid) === ctx.controller &&
                    isCreatureObject(current.state, o.oid),
                )
                .map((o) => o.oid);
              current = pumpOids(current, ctx.sourceOid, oids, 2, 2);
            }
            return current;
          } else if (effect.condKind === 'sevenOrMoreCardsInGy') {
            if (playerOf(current.state, ctx.controller).graveyard.length < 7) return current;
          }

          if (effect.eachOpponentDiscardsElseDraw) {
            const oppHand = playerOf(current.state, opp).hand;
            if (oppHand.length > 0) {
              current = discardFromHand(current, opp, [oppHand[0]!], null);
            } else {
              current = drawCards(current, ctx.controller, 1);
            }
            return current;
          }
          if (effect.eachPlayerDiscardsDrawPerType) {
            const types = new Set<string>();
            for (const p of [ctx.controller, opp] as const) {
              const h = playerOf(current.state, p).hand;
              if (h.length > 0) {
                const obj = tryObject(current.state, h[0]!);
                if (obj !== undefined) {
                  for (const t of printedCardTypes(obj.card)) types.add(t);
                }
                current = discardFromHand(current, p, [h[0]!], null);
              }
            }
            return types.size > 0 ? drawCards(current, ctx.controller, types.size) : current;
          }
          if (effect.chorusCastThreshold !== undefined) {
            const cntKind: CounterKind = effect.counter ?? 'verse';
            if (tryObject(current.state, ctx.sourceOid)?.zone === 'battlefield') {
              current = placeCounters(current, ctx.sourceOid, cntKind, 1);
            }
            current = drawCards(current, ctx.controller, 1);
            const h = playerOf(current.state, ctx.controller).hand;
            if (h.length > 0) {
              const disc = h[h.length - 1]!;
              current = discardFromHand(current, ctx.controller, [disc], null);
              const selfObj = tryObject(current.state, ctx.sourceOid);
              if (
                selfObj !== undefined &&
                counterCount(selfObj.counters, cntKind) >= effect.chorusCastThreshold
              ) {
                current = moveObject(current, disc, 'exile');
                current = grantExileCastsThisTurn(current, ctx.controller, [disc]);
              }
            }
            return current;
          }
          if (effect.scryBefore !== undefined && effect.scryBefore > 0) {
            current = resolveSimpleScryOrSurveil(current, ctx.controller, effect.scryBefore, false);
          }
          const drawCount = effect.countSource !== undefined ? n : (effect.amount ?? 1);
          if (drawCount > 0) current = drawCards(current, ctx.controller, drawCount);
          const discardCount = effect.secondaryAmount ?? (effect.lootOptional ? drawCount : 0);
          if (discardCount > 0) {
            const skipDiscard =
              effect.condKind === 'lessThanThreeLessonsInGy' &&
              playerOf(current.state, ctx.controller).graveyard.filter((oid) => {
                const obj = tryObject(current.state, oid);
                return obj !== undefined && obj.card.subtypes.includes('Lesson');
              }).length >= 3;
            if (!skipDiscard) {
              for (let i = 0; i < discardCount; i += 1) {
                const h = playerOf(current.state, ctx.controller).hand;
                if (h.length === 0) break;
                current = discardFromHand(current, ctx.controller, [h[h.length - 1]!], null);
                if (
                  effect.putCounterOnSubtypeOnDiscard &&
                  targetOid !== undefined &&
                  tryObject(current.state, targetOid)?.zone === 'battlefield'
                ) {
                  current = placeCounters(current, targetOid, 'plusOnePlusOne', 1);
                }
              }
            }
          }
          if (effect.alsoLoseLife !== undefined && effect.alsoLoseLife > 0) {
            current = loseLife(current, ctx.controller, effect.alsoLoseLife);
          }
          if (effect.alsoGainLifePerCount && drawCount > 0) {
            current = gainLife(current, ctx.controller, drawCount, false);
          }
          return current;
        }
        case 'reanimateOrReturnFromGraveyard': {
          if (effect.manaCost !== undefined) {
            const plan = planPayment(current.state, ctx.controller, effect.manaCost);
            if (plan === null) return current;
            current = executePayment(current, ctx.controller, effect.manaCost, plan);
          }
          if (effect.exileRandomFromGy) {
            const gy = playerOf(current.state, ctx.controller).graveyard;
            if (gy.length === 0) return current;
            const pick = gy[0]!;
            current = moveObject(current, pick, 'exile');
            return grantExileCastsThisTurn(current, ctx.controller, [pick]);
          }
          if (effect.allSameNameEachPlayer) {
            const spellName =
              trigOid !== undefined ? tryObject(current.state, trigOid)?.card.name : undefined;
            if (spellName === undefined) return current;
            for (const p of [0, 1] as const) {
              const matching = playerOf(current.state, p).graveyard.filter(
                (oid) => tryObject(current.state, oid)?.card.name === spellName,
              );
              for (const oid of matching) {
                current = moveObject(current, oid, 'battlefield', { controller: p });
              }
            }
            return current;
          }
          const cardOid = targetOid ?? trigOid;
          if (cardOid === undefined || tryObject(current.state, cardOid)?.zone !== 'graveyard') {
            return current;
          }
          const cardObj = tryObject(current.state, cardOid)!;
          if (effect.unlessOpponentPaysLife !== undefined) {
            if (playerOf(current.state, opp).life > effect.unlessOpponentPaysLife) {
              return loseLife(current, opp, effect.unlessOpponentPaysLife);
            }
          }
          if (effect.destination === 'hand') {
            return moveObject(current, cardOid, 'hand');
          }
          const destController = effect.underOwnersControlAndDraw ? cardObj.owner : ctx.controller;
          const tapped =
            effect.destination === 'battlefieldTapped' ||
            effect.destination === 'battlefieldTappedAndAttacking';
          current = moveObject(current, cardOid, 'battlefield', { controller: destController, tapped });
          if (effect.destination === 'battlefieldTappedAndAttacking') {
            current = enterBattlefieldAttacking(current, cardOid, opp);
          }
          if (effect.destination === 'battlefieldFaceDownForest') {
            const moved = tryObject(current.state, cardOid);
            if (moved !== undefined) {
              current = withState(current, putObject(current.state, { ...moved, faceDown: true }));
              current = addTypeEffect(current, ctx.sourceOid, cardOid, ['land'], ['Forest'], 'permanent');
            }
          }
          if (effect.subtype !== undefined && tryObject(current.state, cardOid)?.zone === 'battlefield') {
            current = addTypeEffect(current, ctx.sourceOid, cardOid, [], [effect.subtype], 'permanent');
          }
          if (
            effect.withCorpseOrFinalityCounter &&
            tryObject(current.state, cardOid)?.zone === 'battlefield'
          ) {
            current = placeCounters(current, cardOid, 'finality', 1);
          }
          if (effect.underOwnersControlAndDraw) {
            current = drawCards(current, ctx.controller, 1);
          }
          return current;
        }
        case 'returnSelfFromGraveyard': {
          const selfObj = tryObject(current.state, ctx.sourceOid);
          if (selfObj === undefined || selfObj.zone !== 'graveyard') return current;
          if (effect.destination === 'battlefieldTappedAndAttacking') {
            current = moveObject(current, ctx.sourceOid, 'battlefield', {
              controller: ctx.controller,
              tapped: true,
            });
            return enterBattlefieldAttacking(current, ctx.sourceOid, opp);
          }
          return moveObject(current, ctx.sourceOid, 'hand');
        }
        case 'castFromOpponentGraveyardOrHand': {
          if (effect.fromOpponentHand) {
            const victim = ctx.triggeringPlayer ?? opp;
            const spell = playerOf(current.state, victim).hand.find((oid) => {
              const obj = tryObject(current.state, oid);
              return obj !== undefined && !printedCardTypes(obj.card).includes('land');
            });
            if (spell !== undefined) {
              current = moveObject(current, spell, 'exile');
              current = grantExileCastsThisTurn(current, ctx.controller, [spell]);
            }
            return current;
          }
          if (targetOid !== undefined && tryObject(current.state, targetOid)?.zone === 'graveyard') {
            current = moveObject(current, targetOid, 'exile');
            current = grantExileCastsThisTurn(current, ctx.controller, [targetOid]);
          }
          return current;
        }
        case 'blinkOrExileUntilLeaves': {
          if (effect.foretoldFaceDown) {
            if (tryObject(current.state, ctx.sourceOid)?.zone !== 'battlefield') return current;
            current = moveObject(current, ctx.sourceOid, 'exile');
            const ex = tryObject(current.state, ctx.sourceOid);
            if (ex !== undefined) {
              current = withState(current, putObject(current.state, { ...ex, faceDownInExile: true }));
            }
            return current;
          }
          if (targetOid === undefined) return current;
          const obj = tryObject(current.state, targetOid);
          if (obj === undefined) return current;
          const owner = obj.owner;
          if (effect.suspendCounters !== undefined) {
            current = moveObject(current, targetOid, 'exile');
            return placeCounters(current, targetOid, 'time', effect.suspendCounters);
          }
          current = moveObject(current, targetOid, 'exile');
          if (effect.ownerMayCastWhileExiled) {
            return grantExileCastsIndefinitely(current, owner, [targetOid]);
          }
          if (effect.untilSelfLeaves) {
            return current;
          }
          current = moveObject(current, targetOid, 'battlefield', {
            controller: owner,
            tapped: effect.destination === 'battlefieldTapped',
          });
          if (
            effect.counterIfReturnedUnderYourControl &&
            owner === ctx.controller &&
            tryObject(current.state, ctx.sourceOid)?.zone === 'battlefield'
          ) {
            current = placeCounters(current, ctx.sourceOid, 'plusOnePlusOne', 1);
          }
          return current;
        }
        case 'bounceMatchingPermanent': {
          if (effect.returnSelfToHand) {
            if (tryObject(current.state, ctx.sourceOid)?.zone !== 'battlefield') return current;
            return moveObject(current, ctx.sourceOid, 'hand');
          }
          const trig = trigOid !== undefined ? tryObject(current.state, trigOid) : undefined;
          if (trig === undefined) return current;
          const trigTypes = new Set(printedCardTypes(trig.card));
          const candidate = battlefieldObjects(current.state).find(
            (o) =>
              controllerOf(current.state, o.oid) === ctx.controller &&
              o.oid !== trig.oid &&
              o.oid !== ctx.sourceOid &&
              printedCardTypes(o.card).some((t) => trigTypes.has(t)),
          );
          return candidate !== undefined ? moveObject(current, candidate.oid, 'hand') : current;
        }
        case 'attachEquipmentToTargetOrSelf': {
          if (effect.attachAllFromTriggering && trigOid !== undefined) {
            const equips = attachedSources(current.state, trigOid).filter((oid) =>
              hasSubtype(current.state, oid, 'Equipment'),
            );
            for (const eq of equips) {
              if (tryObject(current.state, ctx.sourceOid)?.zone === 'battlefield') {
                current = attachEquipmentByEffect(current, eq, ctx.sourceOid);
              }
            }
            return current;
          }
          if (targetOid !== undefined && tryObject(current.state, targetOid)?.zone === 'battlefield') {
            const isTargetEq = hasSubtype(current.state, targetOid, 'Equipment');
            const host = isTargetEq ? ctx.sourceOid : targetOid;
            const eq = isTargetEq
              ? targetOid
              : battlefieldObjects(current.state).find(
                  (o) =>
                    controllerOf(current.state, o.oid) === ctx.controller &&
                    hasSubtype(current.state, o.oid, 'Equipment'),
                )?.oid;
            if (eq !== undefined && tryObject(current.state, host)?.zone === 'battlefield') {
              current = attachEquipmentByEffect(current, eq, host);
            }
          }
          if (effect.pumpOtherAttackerAfterAttach) {
            const selfP = Math.max(0, powerOf(current.state, ctx.sourceOid));
            const other = (current.state.combat?.attacks ?? []).find((a) => a.oid !== ctx.sourceOid)?.oid;
            if (other !== undefined && selfP > 0) {
              current = pumpOids(current, ctx.sourceOid, [other], selfP, 0);
            }
          }
          return current;
        }
        case 'payXOrDynamicCounters': {
          if (effect.removeLoreCountersFromSagas) {
            let removed = 0;
            for (const obj of battlefieldObjects(current.state)) {
              if (
                controllerOf(current.state, obj.oid) === ctx.controller &&
                hasSubtype(current.state, obj.oid, 'Saga') &&
                counterCount(obj.counters, 'lore') > 0
              ) {
                current = removeCounters(current, obj.oid, 'lore', 1).trace;
                removed += 1;
              }
            }
            if (removed > 0 && tryObject(current.state, ctx.sourceOid)?.zone === 'battlefield') {
              current = placeCounters(current, ctx.sourceOid, 'plusOnePlusOne', removed);
            }
            return current;
          }
          if (effect.moveCountersFromTriggering && targetOid !== undefined && trigOid !== undefined) {
            const dead = tryObject(current.state, trigOid);
            if (dead !== undefined && tryObject(current.state, targetOid)?.zone === 'battlefield') {
              for (const [k, v] of Object.entries(dead.counters)) {
                if (typeof v === 'number' && v > 0) {
                  current = placeCounters(current, targetOid, k as CounterKind, v);
                }
              }
            }
            return current;
          }
          const dest = targetOid ?? trigOid ?? ctx.sourceOid;
          const cnt = effect.paySelfPowerCounters
            ? Math.max(0, powerOf(current.state, ctx.sourceOid))
            : Math.max(0, ctx.x ?? n);
          if (cnt > 0 && tryObject(current.state, dest)?.zone === 'battlefield') {
            current = placeCounters(current, dest, effect.counter ?? 'plusOnePlusOne', cnt);
          }
          return current;
        }
        case 'copySpellForEachOtherCreature': {
          const topSpell = [...current.state.stack].reverse().find((s) => s.ability === null);
          if (topSpell === undefined) return current;
          const orig = tryObject(current.state, topSpell.oid);
          if (orig === undefined) return current;
          const others = battlefieldObjects(current.state).filter(
            (o) =>
              o.oid !== ctx.sourceOid &&
              isCreatureObject(current.state, o.oid) &&
              (!effect.allControlledOnly || controllerOf(current.state, o.oid) === ctx.controller),
          );
          for (const other of others) {
            const copyOid = objectId(current.state.nextId);
            const copyObj: GameObject = {
              ...orig,
              oid: copyOid,
              controller: ctx.controller,
              owner: ctx.controller,
              token: true,
            };
            const copyEntry = {
              ...topSpell,
              oid: copyOid,
              controller: ctx.controller,
              targets: [{ kind: 'permanent' as const, oid: other.oid }],
            };
            current = withState(current, {
              ...putObject(current.state, copyObj),
              nextId: current.state.nextId + 1,
              stack: [...current.state.stack, copyEntry],
            });
          }
          return current;
        }
        case 'counterTriggeringSpellWithPayoff': {
          const topSpellIdx = [...current.state.stack]
            .map((s, i) => ({ s, i }))
            .reverse()
            .find((e) => e.s.ability === null)?.i;
          if (topSpellIdx === undefined) return current;
          const spell = current.state.stack[topSpellIdx]!;
          const spellObj = tryObject(current.state, spell.oid);
          if (spellObj?.cantBeCountered) return current;
          current = moveObject(current, spell.oid, 'graveyard');
          if (effect.createBirdsEqualToMv) {
            const mv = spellObj !== undefined ? cardManaValue(spellObj.card) : 0;
            const bird: TokenSpec = {
              name: 'Bird',
              colors: ['W', 'U'],
              subtypes: ['Bird'],
              power: 1,
              toughness: 1,
              keywords: ['flying'],
              abilities: [],
            };
            for (let i = 0; i < mv; i += 1) {
              current = createToken(current, spell.controller, bird);
            }
          }
          return current;
        }
        case 'randomOpponentSpellMvDamage': {
          const topSpell = [...current.state.stack].reverse().find((s) => s.ability === null);
          const spellObj = topSpell !== undefined ? tryObject(current.state, topSpell.oid) : undefined;
          const mv = spellObj !== undefined ? cardManaValue(spellObj.card) : n;
          if (mv <= 0) return current;
          return applyDamage(current, [
            noncombatDamage(ctx.sourceOid, ctx.controller, { kind: 'player', player: opp }, mv),
          ]);
        }
        case 'doubleSpellXValue': {
          const idx = [...current.state.stack]
            .map((s, i) => ({ s, i }))
            .reverse()
            .find((e) => e.s.ability === null)?.i;
          if (idx === undefined) return current;
          const entry = current.state.stack[idx]!;
          if (entry.x === null || entry.x === undefined) return current;
          const updated = { ...entry, x: entry.x * 2 };
          return withState(current, {
            ...current.state,
            stack: current.state.stack.map((s, i) => (i === idx ? updated : s)),
          });
        }
        case 'exileTriggeringSpellAndCastCopies': {
          const topSpell = [...current.state.stack].reverse().find((s) => s.ability === null);
          if (topSpell === undefined) return current;
          current = moveObject(current, topSpell.oid, 'exile');
          return grantExileCastsThisTurn(current, topSpell.controller, [topSpell.oid]);
        }
        case 'animateTargetLandUntilEot': {
          if (targetOid === undefined || tryObject(current.state, targetOid)?.zone !== 'battlefield') {
            return current;
          }
          current = addTypeEffect(current, ctx.sourceOid, targetOid, ['creature'], [], 'endOfTurn');
          return setBasePtEffect(current, ctx.sourceOid, targetOid, n, n, 'endOfTurn');
        }
        case 'destroyAndDrawOrPunish': {
          if (targetOid === undefined || tryObject(current.state, targetOid)?.zone !== 'battlefield') {
            return current;
          }
          const permCtrl = controllerOf(current.state, targetOid);
          if (effect.unlessControllerTakesSelfPowerDamage) {
            const p = Math.max(0, powerOf(current.state, ctx.sourceOid));
            if (p > 0 && playerOf(current.state, permCtrl).life > p + 3) {
              return applyDamage(current, [
                noncombatDamage(ctx.sourceOid, ctx.controller, { kind: 'player', player: permCtrl }, p),
              ]);
            }
          }
          current = destroyPermanent(current, targetOid, 'destroyEffect');
          if (effect.drawIfControlledDestroyed && permCtrl === ctx.controller) {
            current = drawCards(current, ctx.controller, 1);
          }
          return current;
        }
        case 'grantTurnTriggeredAbility': {
          if (effect.turnTriggerKind === 'combatDamageBecomeMonarch') {
            return becomeMonarch(current, ctx.controller);
          }
          return current;
        }
        case 'playExiledWithSelfThisTurn': {
          if (effect.returnManifestedFromGy) {
            const gy = playerOf(current.state, ctx.controller).graveyard;
            const top = gy[gy.length - 1];
            return top !== undefined ? moveObject(current, top, 'hand') : current;
          }
          const exiled = current.state.exile.find(
            (oid) => tryObject(current.state, oid)?.owner === ctx.controller,
          );
          if (exiled !== undefined) {
            current = grantExileCastsThisTurn(current, ctx.controller, [exiled]);
          }
          return current;
        }
      }
    },
  },

  // --------------------------------------------------------------------------
  // 3. pareto37aTokenAndReplacement
  // --------------------------------------------------------------------------
  pareto37aTokenAndReplacement: {
    recheck: 'untargeted',
    apply: (effect: TokenEffect, ctx) => {
      let current = ctx.trace;
      const targetOid = targetOidOf(ctx.target);
      const opp = opponentOf(ctx.controller);

      switch (effect.mode) {
        case 'createTokensCompound': {
          let count =
            effect.countSource !== undefined
              ? evalDynamicCount(current.state, ctx, effect.countSource, effect.subtypes?.[0])
              : (effect.count ?? 1);
          const recipient = effect.forTriggeringPlayer
            ? (ctx.triggeringPlayer ?? ctx.controller)
            : ctx.controller;

          if (effect.loseLife !== undefined && effect.loseLife > 0) {
            current = loseLife(current, ctx.controller, effect.loseLife);
          }

          if (effect.preAction === 'maySacrificeAnotherCreature') {
            const sac = battlefieldObjects(current.state).find(
              (o) =>
                controllerOf(current.state, o.oid) === ctx.controller &&
                o.oid !== ctx.sourceOid &&
                isCreatureObject(current.state, o.oid),
            );
            if (sac === undefined) return current;
            const p = Math.max(0, powerOf(current.state, sac.oid));
            current = sacrificePermanent(current, sac.oid, ctx.controller);
            if (effect.countSource === 'selfPower' || effect.countSource === 'triggeringPower') {
              count = p;
            }
          } else if (effect.preAction === 'mayReturnAnotherPermanent') {
            const ret = battlefieldObjects(current.state).find(
              (o) => controllerOf(current.state, o.oid) === ctx.controller && o.oid !== ctx.sourceOid,
            );
            if (ret === undefined) return current;
            current = moveObject(current, ret.oid, 'hand');
          } else if (effect.preAction === 'ifControlArtifactAndEnchantment') {
            const hasArt = battlefieldObjects(current.state).some(
              (o) =>
                controllerOf(current.state, o.oid) === ctx.controller &&
                hasCardType(current.state, o.oid, 'artifact'),
            );
            const hasEnch = battlefieldObjects(current.state).some(
              (o) =>
                controllerOf(current.state, o.oid) === ctx.controller &&
                hasCardType(current.state, o.oid, 'enchantment'),
            );
            if (!hasArt || !hasEnch) return current;
          } else if (effect.preAction === 'millAndAmassInstantsSorceries') {
            const victim = targetPlayerOf(ctx.target) ?? opp;
            current = millCards(current, victim, effect.millCount ?? 3);
            const cnt = playerOf(current.state, victim).graveyard.filter((oid) => {
              const obj = tryObject(current.state, oid);
              if (obj === undefined) return false;
              const t = printedCardTypes(obj.card);
              return t.includes('instant') || t.includes('sorcery');
            }).length;
            if (cnt > 0) {
              const army = battlefieldObjects(current.state).find(
                (o) =>
                  controllerOf(current.state, o.oid) === ctx.controller &&
                  hasSubtype(current.state, o.oid, 'Army'),
              );
              if (army !== undefined) {
                return placeCounters(current, army.oid, 'plusOnePlusOne', cnt);
              }
              const before = new Set(current.state.battlefield);
              current = createToken(current, ctx.controller, {
                name: 'Orc Army',
                colors: ['B'],
                subtypes: ['Orc', 'Army'],
                power: 0,
                toughness: 0,
                keywords: [],
                abilities: [],
              });
              const created = current.state.battlefield.find((oid) => !before.has(oid));
              if (created !== undefined) {
                current = placeCounters(current, created, 'plusOnePlusOne', cnt);
              }
            }
            return current;
          } else if (effect.preAction === 'exileTopLandElseCast') {
            const top = playerOf(current.state, ctx.controller).library[0];
            if (top === undefined) return current;
            const obj = tryObject(current.state, top);
            current = moveObject(current, top, 'exile');
            if (obj !== undefined && !printedCardTypes(obj.card).includes('land')) {
              return grantExileCastsThisTurn(current, ctx.controller, [top]);
            }
          } else if (effect.preAction === 'lookTopLandElseToken') {
            const top = playerOf(current.state, ctx.controller).library[0];
            const obj = top !== undefined ? tryObject(current.state, top) : undefined;
            if (top !== undefined && obj !== undefined && printedCardTypes(obj.card).includes('land')) {
              return moveObject(current, top, 'battlefield', { controller: ctx.controller, tapped: true });
            }
          } else if (effect.preAction === 'millThenBranchCardType') {
            const top = playerOf(current.state, ctx.controller).library[0];
            const obj = top !== undefined ? tryObject(current.state, top) : undefined;
            current = millCards(current, ctx.controller, 1);
            if (obj === undefined) return current;
            const types = printedCardTypes(obj.card);
            if (types.includes('land')) {
              return createToken(current, ctx.controller, STANDARD_TREASURE_TOKEN);
            }
            if (types.includes('creature')) {
              return createToken(current, ctx.controller, {
                name: 'Insect',
                colors: ['G'],
                subtypes: ['Insect'],
                power: 1,
                toughness: 1,
                keywords: [],
                abilities: [],
              });
            }
            return createToken(current, ctx.controller, STANDARD_BLOOD_TOKEN);
          } else if (effect.preAction === 'drawDiscardNonlandToken') {
            current = drawCards(current, ctx.controller, 1);
            const h = playerOf(current.state, ctx.controller).hand;
            if (h.length === 0) return current;
            const pick = h[h.length - 1]!;
            const obj = tryObject(current.state, pick);
            current = discardFromHand(current, ctx.controller, [pick], null);
            if (obj === undefined || printedCardTypes(obj.card).includes('land')) return current;
          } else if (effect.preAction === 'eachOpponentMayDrawAndCreate') {
            current = drawCards(current, opp, 1);
            current = createToken(current, opp, buildCustomTokenSpec(effect));
          }

          const spec = buildCustomTokenSpec(effect);
          const createdOids: ObjectId[] = [];
          for (let i = 0; i < Math.max(0, count); i += 1) {
            const before = new Set(current.state.battlefield);
            current = createToken(current, recipient, spec);
            const created = current.state.battlefield.find((oid) => !before.has(oid));
            if (created !== undefined) {
              createdOids.push(created);
              if (effect.tapped === true || effect.tappedAndAttacking === true) {
                current = tapObject(current, created);
              }
              if (effect.tappedAndAttacking) {
                current = enterBattlefieldAttacking(current, created, opp);
              }
            }
          }
          if (effect.secondaryPredefined !== undefined) {
            current = createToken(current, recipient, predefinedTokenSpec(effect.secondaryPredefined));
          }
          if (effect.alsoSecondaryWurmcoil) {
            current = createToken(current, recipient, {
              name: 'Wurmcoil Larva',
              colors: [],
              artifact: true,
              subtypes: ['Phyrexian', 'Wurm'],
              power: 3,
              toughness: 3,
              keywords: ['deathtouch', 'lifelink'],
              abilities: [],
            });
          }
          if (createdOids.length > 0 && effect.sacrificeAtEndStep) {
            current = scheduleDeparture(current, ctx, 'nextEndStep', 'sacrifice', createdOids);
          } else if (createdOids.length > 0 && effect.exileAtEndOfCombat) {
            current = scheduleDeparture(current, ctx, 'endOfCombat', 'exile', createdOids);
          }
          return current;
        }
        case 'createTokenCopyWithExceptions': {
          const count =
            effect.countSource !== undefined
              ? evalDynamicCount(current.state, ctx, effect.countSource)
              : (effect.count ?? 1);
          const sourceOid = effect.copySource === 'self' ? ctx.sourceOid : (targetOid ?? ctx.sourceOid);
          const srcObj = tryObject(current.state, sourceOid);
          if (srcObj === undefined) return current;
          let baseCard: Card = srcObj.card;
          if (effect.nonlegendaryCopy) {
            baseCard = {
              ...baseCard,
              supertypes: baseCard.supertypes.filter((s) => s !== 'legendary'),
            } as Card;
          }
          if (effect.power !== undefined && effect.toughness !== undefined && baseCard.kind === 'creature') {
            baseCard = {
              ...(baseCard as CreatureCard),
              power: effect.power,
              toughness: effect.toughness,
              ...(effect.colors !== undefined ? { colors: [...effect.colors] } : {}),
              ...(effect.subtypes !== undefined ? { subtypes: [...effect.subtypes] } : {}),
            };
          }
          if (effect.copySource === 'targetGraveyardCreature' && srcObj.zone === 'graveyard') {
            current = moveObject(current, sourceOid, 'exile');
          }
          const createdOids: ObjectId[] = [];
          for (let i = 0; i < Math.max(0, count); i += 1) {
            const before = new Set(current.state.battlefield);
            current = createCopiedToken(current, ctx.controller, baseCard as CreatureCard | ArtifactCard);
            const created = current.state.battlefield.find((oid) => !before.has(oid));
            if (created !== undefined) {
              createdOids.push(created);
              if (effect.tapped === true || effect.tappedAndAttacking === true) {
                current = tapObject(current, created);
              }
              if (effect.tappedAndAttacking) {
                current = enterBattlefieldAttacking(current, created, opp);
              }
            }
          }
          if (effect.getEnergy !== undefined && effect.getEnergy > 0) {
            current = givePlayerCounters(current, ctx.controller, 'energy', effect.getEnergy);
          }
          if (createdOids.length > 0 && effect.sacrificeAtEndStep) {
            current = scheduleDeparture(current, ctx, 'nextEndStep', 'sacrifice', createdOids);
          }
          return current;
        }
        case 'tokenTriggerPayoff': {
          if (effect.payoffKind === 'plusCounterOnOtherCreature') {
            if (targetOid !== undefined && tryObject(current.state, targetOid)?.zone === 'battlefield') {
              return placeCounters(current, targetOid, 'plusOnePlusOne', 1);
            }
            return current;
          }
          const sub = effect.predefined ?? 'Blood';
          const cnt = battlefieldObjects(current.state).filter(
            (o) =>
              controllerOf(current.state, o.oid) === ctx.controller && hasSubtype(current.state, o.oid, sub),
          ).length;
          if (cnt >= (effect.threshold ?? 5)) {
            const selfObj = tryObject(current.state, ctx.sourceOid);
            if (selfObj !== undefined && selfObj.zone === 'battlefield') {
              const flipped = flippedPermanent(selfObj);
              if (flipped !== null) {
                return withState(current, putObject(current.state, flipped));
              }
            }
          }
          return current;
        }
        case 'grantStaticTokenOrReplacement': {
          if (effect.staticKind === 'emblemEndStepCreateTokens') {
            for (let i = 0; i < 3; i += 1) {
              current = createToken(current, ctx.controller, {
                name: 'Cat',
                colors: ['W'],
                subtypes: ['Cat'],
                power: 1,
                toughness: 1,
                keywords: ['lifelink'],
                abilities: [],
              });
            }
          }
          return current;
        }
      }
    },
  },

  // --------------------------------------------------------------------------
  // 4. pareto37aActivatedAndChoice
  // --------------------------------------------------------------------------
  pareto37aActivatedAndChoice: {
    recheck: 'untargeted',
    apply: (effect: ActivatedEffect, ctx) => {
      let current = ctx.trace;
      const targetOid = targetOidOf(ctx.target);
      const targetPlayer = targetPlayerOf(ctx.target);
      const opp = opponentOf(ctx.controller);
      const n = effect.amount ?? 1;

      switch (effect.mode) {
        case 'sacrificeColorTrioAndTutorToBattlefield': {
          const requiredColors = effect.colors ?? ['W', 'U', 'B'];
          const used = new Set<ObjectId>();
          const toSac: ObjectId[] = [];
          for (const c of requiredColors) {
            const found = battlefieldObjects(current.state).find(
              (o) =>
                controllerOf(current.state, o.oid) === ctx.controller &&
                !used.has(o.oid) &&
                isCreatureObject(current.state, o.oid) &&
                characteristicsOf(current.state, o.oid).colors.includes(c),
            );
            if (found === undefined) return current;
            used.add(found.oid);
            toSac.push(found.oid);
          }
          for (const oid of toSac) {
            if (tryObject(current.state, oid)?.zone === 'battlefield') {
              current = sacrificePermanent(current, oid, ctx.controller);
            }
          }
          const tutor = playerOf(current.state, ctx.controller).library.find((oid) => {
            const obj = tryObject(current.state, oid);
            return (
              obj !== undefined && (effect.namedCard === undefined || obj.card.name === effect.namedCard)
            );
          });
          if (tutor !== undefined) {
            current = moveObject(current, tutor, 'battlefield', { controller: ctx.controller });
          }
          return shuffleLibrary(current, ctx.controller);
        }
        case 'removeCounterFromControlledForEffect': {
          const candidates = battlefieldObjects(current.state).filter((o) => {
            if (controllerOf(current.state, o.oid) !== ctx.controller) return false;
            if (effect.counterSource === 'self') return o.oid === ctx.sourceOid;
            if (effect.counterSource === 'otherControlledCreature') {
              return o.oid !== ctx.sourceOid && isCreatureObject(current.state, o.oid);
            }
            if (effect.counterSource === 'controlledNonlandPermanent') {
              return !hasCardType(current.state, o.oid, 'land');
            }
            if (effect.counterSource === 'amongControlledCreatures') {
              return isCreatureObject(current.state, o.oid);
            }
            if (effect.counterSource === 'amongControlledArtifacts') {
              return hasCardType(current.state, o.oid, 'artifact');
            }
            return true;
          });
          let remaining = n;
          for (const obj of candidates) {
            if (remaining <= 0) break;
            for (const [k, v] of Object.entries(obj.counters)) {
              if (remaining <= 0) break;
              if (effect.counter !== undefined && k !== effect.counter) continue;
              if (typeof v === 'number' && v > 0) {
                const take = Math.min(v, remaining);
                current = removeCounters(current, obj.oid, k as CounterKind, take).trace;
                remaining -= take;
              }
            }
          }
          if (remaining > 0) return ctx.trace;
          if (effect.outcome === 'putPlusCounterOnSelf') {
            if (tryObject(current.state, ctx.sourceOid)?.zone === 'battlefield') {
              return placeCounters(current, ctx.sourceOid, 'plusOnePlusOne', 1);
            }
            return current;
          }
          if (effect.outcome === 'targetCantBlockThisTurn') {
            if (targetOid !== undefined && tryObject(current.state, targetOid)?.zone === 'battlefield') {
              return addTurnCombatRule(current, 'cantBlockThisTurn', ctx.sourceOid, targetOid);
            }
            return current;
          }
          if (effect.outcome === 'counterNoncreatureAndOwnerDraws') {
            const topSpell = [...current.state.stack].reverse().find((s) => s.ability === null);
            if (topSpell !== undefined) {
              const obj = tryObject(current.state, topSpell.oid);
              if (!obj?.cantBeCountered) {
                current = moveObject(current, topSpell.oid, 'graveyard');
                current = drawCards(current, topSpell.controller, 1);
              }
            }
            return current;
          }
          return drawCards(current, ctx.controller, effect.secondaryAmount ?? 1);
        }
        case 'exileLibraryOrProcessorCostAction': {
          if (effect.costKind === 'exileTopLibrary') {
            const lib = playerOf(current.state, ctx.controller).library;
            const costCount = effect.secondaryAmount ?? 1;
            if (lib.length < costCount) return current;
            for (let i = 0; i < costCount; i += 1) {
              const top = playerOf(current.state, ctx.controller).library[0];
              if (top !== undefined) current = moveObject(current, top, 'exile');
            }
          } else if (effect.costKind === 'exileTopGraveyard') {
            const gy = playerOf(current.state, ctx.controller).graveyard;
            const top = gy[gy.length - 1];
            if (top === undefined) return current;
            current = moveObject(current, top, 'exile');
          } else if (
            effect.costKind === 'processorOpponentExileToGy' ||
            effect.costKind === 'putExiledWithSelfToGy'
          ) {
            const ex = current.state.exile.find((oid) => tryObject(current.state, oid)?.owner === opp);
            if (ex === undefined) return current;
            current = moveObject(current, ex, 'graveyard');
          } else if (effect.costKind === 'exileTwoGyAndSelf') {
            const gy = playerOf(current.state, ctx.controller).graveyard;
            if (gy.length < 2) return current;
            for (const oid of gy.slice(0, 2)) current = moveObject(current, oid, 'exile');
            if (tryObject(current.state, ctx.sourceOid)?.zone === 'battlefield') {
              current = moveObject(current, ctx.sourceOid, 'exile');
            }
          } else if (effect.costKind === 'sacrificeChosenTypeCreature') {
            const sac = battlefieldObjects(current.state).find(
              (o) =>
                controllerOf(current.state, o.oid) === ctx.controller &&
                isCreatureObject(current.state, o.oid),
            );
            if (sac === undefined) return current;
            current = sacrificePermanent(current, sac.oid, ctx.controller);
          } else if (effect.costKind === 'sacrificeAttachedEquipment') {
            const eq = attachedSources(current.state, ctx.sourceOid).find((oid) =>
              hasSubtype(current.state, oid, 'Equipment'),
            );
            if (eq === undefined) return current;
            current = sacrificePermanent(current, eq, ctx.controller);
          }
          switch (effect.outcome) {
            case 'gainLife':
              return gainLife(current, ctx.controller, n, false);
            case 'dealDamage': {
              const rec: DamageInstance['recipient'] =
                targetOid !== undefined
                  ? { kind: 'permanent', oid: targetOid }
                  : { kind: 'player', player: targetPlayer ?? opp };
              return applyDamage(current, [noncombatDamage(ctx.sourceOid, ctx.controller, rec, n)]);
            }
            case 'tapTargetCreature':
              return targetOid !== undefined && tryObject(current.state, targetOid)?.zone === 'battlefield'
                ? tapObject(current, targetOid)
                : current;
            case 'loot': {
              current = drawCards(current, ctx.controller, 1);
              const h = playerOf(current.state, ctx.controller).hand;
              return h.length > 0
                ? discardFromHand(current, ctx.controller, [h[h.length - 1]!], null)
                : current;
            }
            case 'putTwoPlusCountersAndDraw':
              if (tryObject(current.state, ctx.sourceOid)?.zone === 'battlefield') {
                current = placeCounters(current, ctx.sourceOid, 'plusOnePlusOne', 2);
              }
              return drawCards(current, ctx.controller, 1);
            case 'destroyNonblackCantRegenerate':
              return targetOid !== undefined && tryObject(current.state, targetOid)?.zone === 'battlefield'
                ? destroyPermanent(current, targetOid, 'destroyEffect', true)
                : current;
            case 'debuffMinusFour':
              return targetOid !== undefined && tryObject(current.state, targetOid)?.zone === 'battlefield'
                ? pumpOids(current, ctx.sourceOid, [targetOid], -4, -4)
                : current;
            case 'tuckToBottom':
              return targetOid !== undefined && tryObject(current.state, targetOid)?.zone === 'graveyard'
                ? putOnLibrary(current, targetOid, 'bottom')
                : current;
            default:
              return current;
          }
        }
        case 'revealColoredCardsMartyrAction': {
          const color = effect.color ?? 'W';
          const matching = playerOf(current.state, ctx.controller).hand.filter((oid) => {
            const obj = tryObject(current.state, oid);
            return obj !== undefined && obj.card.colors.includes(color);
          });
          const x = matching.length;
          if (x <= 0) return current;
          if (effect.outcome === 'gainThreeTimesXLife') {
            return gainLife(current, ctx.controller, 3 * x, false);
          }
          if (effect.outcome === 'pumpTargetPlusXPlusX') {
            if (targetOid !== undefined && tryObject(current.state, targetOid)?.zone === 'battlefield') {
              return pumpOids(current, ctx.sourceOid, [targetOid], x, x);
            }
            return current;
          }
          if (effect.outcome === 'exileUpToXFromGraveyard') {
            const gy = playerOf(current.state, opp).graveyard.slice(0, x);
            for (const oid of gy) current = moveObject(current, oid, 'exile');
            return current;
          }
          if (effect.outcome === 'counterUnlessPayX') {
            const topSpell = [...current.state.stack].reverse().find((s) => s.ability === null);
            if (topSpell !== undefined && !tryObject(current.state, topSpell.oid)?.cantBeCountered) {
              current = moveObject(current, topSpell.oid, 'graveyard');
            }
          }
          return current;
        }
        case 'payHalfLifeDestroyNonblack': {
          const half = Math.ceil(playerOf(current.state, ctx.controller).life / 2);
          if (half > 0) current = loseLife(current, ctx.controller, half);
          if (targetOid !== undefined && tryObject(current.state, targetOid)?.zone === 'battlefield') {
            current = destroyPermanent(current, targetOid, 'destroyEffect', true);
          }
          return current;
        }
        case 'blightOrMinusCounterAction': {
          const creature = battlefieldObjects(current.state).find(
            (o) =>
              controllerOf(current.state, o.oid) === ctx.controller && isCreatureObject(current.state, o.oid),
          );
          if (creature === undefined) return current;
          current = placeCounters(current, creature.oid, 'minusOneMinusOne', effect.secondaryAmount ?? 1);
          if (effect.outcome === 'discardToDraw') {
            const h = playerOf(current.state, ctx.controller).hand;
            if (h.length === 0) return current;
            current = discardFromHand(current, ctx.controller, [h[h.length - 1]!], null);
            return drawCards(current, ctx.controller, 1);
          }
          const rec: DamageInstance['recipient'] =
            targetOid !== undefined
              ? { kind: 'permanent', oid: targetOid }
              : { kind: 'player', player: targetPlayer ?? opp };
          return applyDamage(current, [noncombatDamage(ctx.sourceOid, ctx.controller, rec, n)]);
        }
        case 'combatOrBoardActivatedAction': {
          switch (effect.boardAction) {
            case 'opponentsBlockAndYouChoose':
              return current;
            case 'shadowSplitPump': {
              const withShadow: ObjectId[] = [];
              const withoutShadow: ObjectId[] = [];
              for (const obj of battlefieldObjects(current.state)) {
                if (!isCreatureObject(current.state, obj.oid)) continue;
                if (
                  characteristicsOf(current.state, obj.oid).keywordAbilities.some((k) => k.kind === 'shadow')
                ) {
                  withShadow.push(obj.oid);
                } else {
                  withoutShadow.push(obj.oid);
                }
              }
              current = pumpOids(current, ctx.sourceOid, withShadow, 1, 0);
              return pumpOids(current, ctx.sourceOid, withoutShadow, -1, 0);
            }
            case 'evolveCreatureStep': {
              if (tryObject(current.state, ctx.sourceOid)?.zone !== 'battlefield') return current;
              if (effect.subtypes !== undefined && effect.subtypes.length > 0) {
                current = addTypeEffect(
                  current,
                  ctx.sourceOid,
                  ctx.sourceOid,
                  [],
                  effect.subtypes,
                  'permanent',
                );
              }
              if (effect.basePower !== undefined && effect.baseToughness !== undefined) {
                current = setBasePtEffect(
                  current,
                  ctx.sourceOid,
                  ctx.sourceOid,
                  effect.basePower,
                  effect.baseToughness,
                  'permanent',
                );
              }
              if (effect.counter !== undefined) {
                current = placeCounters(current, ctx.sourceOid, effect.counter, n);
              }
              if (effect.keywords !== undefined && effect.keywords.length > 0) {
                current = grantKeywords(
                  current,
                  ctx.sourceOid,
                  [ctx.sourceOid],
                  effect.keywords,
                  'permanent',
                );
              }
              if (effect.secondaryAmount !== undefined && effect.secondaryAmount > 0) {
                current = drawCards(current, ctx.controller, effect.secondaryAmount);
              }
              return current;
            }
            case 'moveCountersAndDraw': {
              const selfObj = tryObject(current.state, ctx.sourceOid);
              if (
                selfObj === undefined ||
                targetOid === undefined ||
                tryObject(current.state, targetOid)?.zone !== 'battlefield'
              ) {
                return current;
              }
              let moved = false;
              for (const [k, v] of Object.entries(selfObj.counters)) {
                if (typeof v === 'number' && v > 0) {
                  current = removeCounters(current, ctx.sourceOid, k as CounterKind, 1).trace;
                  current = placeCounters(current, targetOid, k as CounterKind, 1);
                  moved = true;
                  break;
                }
              }
              return moved ? drawCards(current, ctx.controller, 1) : current;
            }
            case 'putPlusCounterAndDealDamage': {
              if (targetOid === undefined || tryObject(current.state, targetOid)?.zone !== 'battlefield') {
                return current;
              }
              current = placeCounters(current, targetOid, 'plusOnePlusOne', 1);
              return applyDamage(current, [
                noncombatDamage(ctx.sourceOid, ctx.controller, { kind: 'permanent', oid: targetOid }, n),
              ]);
            }
            case 'becomeMonarchAndDealDamage': {
              const monarchTarget = targetPlayer ?? ctx.controller;
              current = becomeMonarch(current, monarchTarget);
              const rec: DamageInstance['recipient'] =
                targetOid !== undefined
                  ? { kind: 'permanent', oid: targetOid }
                  : { kind: 'player', player: targetPlayer ?? opp };
              return applyDamage(current, [noncombatDamage(ctx.sourceOid, ctx.controller, rec, n)]);
            }
            case 'pumpSelfAndSkipNextUntap': {
              if (tryObject(current.state, ctx.sourceOid)?.zone === 'battlefield') {
                current = pumpOids(current, ctx.sourceOid, [ctx.sourceOid], 2, 2);
              }
              return withState(current, {
                ...current.state,
                skipNextUntapStep: [...(current.state.skipNextUntapStep ?? []), ctx.controller],
              });
            }
            case 'copyTargetInstantOrSorcery': {
              const topSpell = [...current.state.stack].reverse().find((s) => s.ability === null);
              if (topSpell === undefined) return current;
              const orig = tryObject(current.state, topSpell.oid);
              if (orig === undefined) return current;
              const copyOid = objectId(current.state.nextId);
              const copyObj: GameObject = {
                ...orig,
                oid: copyOid,
                controller: ctx.controller,
                owner: ctx.controller,
                token: true,
              };
              const copyEntry = { ...topSpell, oid: copyOid, controller: ctx.controller };
              return withState(current, {
                ...putObject(current.state, copyObj),
                nextId: current.state.nextId + 1,
                stack: [...current.state.stack, copyEntry],
              });
            }
            case 'loseLifeAndAmassIfLegendary': {
              const victim = targetPlayer ?? opp;
              return loseLife(current, victim, n);
            }
            case 'exileWithAegisCounter': {
              if (targetOid === undefined || tryObject(current.state, targetOid)?.zone !== 'battlefield') {
                return current;
              }
              current = moveObject(current, targetOid, 'exile');
              return placeCounters(current, targetOid, 'shield', 1);
            }
            case 'tapWithPowerDiscount':
              return targetOid !== undefined && tryObject(current.state, targetOid)?.zone === 'battlefield'
                ? tapObject(current, targetOid)
                : current;
            case 'revealTwoSameColorDraw':
              return drawCards(current, ctx.controller, 1);
            case 'discardSameNameLegendaryDrawTwo':
              return drawCards(current, ctx.controller, 2);
            case 'surveilOrDrawIfCommandersRevealed':
              return resolveSimpleScryOrSurveil(current, ctx.controller, 1, true);
            case 'gainLifeIfOpponentHasMoreLife':
              return playerOf(current.state, opp).life > playerOf(current.state, ctx.controller).life
                ? gainLife(current, ctx.controller, n, false)
                : current;
            case 'putTwoTwoCounterIfEnteredThisTurn':
              return tryObject(current.state, ctx.sourceOid)?.zone === 'battlefield'
                ? placeCounters(current, ctx.sourceOid, 'plusOnePlusOne', 2)
                : current;
            default:
              return current;
          }
        }
        case 'modalOrChooseAction': {
          switch (effect.choiceAction) {
            case 'exileUpToTwiceXGraveyardCards': {
              const cap = Math.max(0, 2 * (ctx.x ?? n));
              const gy = playerOf(current.state, opp).graveyard.slice(0, cap);
              for (const oid of gy) current = moveObject(current, oid, 'exile');
              return current;
            }
            case 'opportunisticDragonSteal': {
              if (targetOid !== undefined && tryObject(current.state, targetOid)?.zone === 'battlefield') {
                current = grantPermanentControl(current, ctx.sourceOid, targetOid, ctx.controller);
              }
              return current;
            }
            case 'chooseCounterProliferate':
              return resolveProliferate(current, ctx.controller);
            case 'choosePlayerSorceryDamage':
              return applyDamage(current, [
                noncombatDamage(
                  ctx.sourceOid,
                  ctx.controller,
                  { kind: 'player', player: targetPlayer ?? opp },
                  n,
                ),
              ]);
            default:
              return current;
          }
        }
      }
    },
  },
};
