/**
 * Pareto 32B — General, CR-faithful kernel execution for high-leverage
 * `token.create` and `ability.activated` effect families.
 */
import {
  BASIC_LAND_TYPES,
  cardFilterPhrase,
  cardManaValue,
  COLORS,
  isPermanentCard,
  KEYWORDS,
  mana,
  printedCardTypes,
  STANDARD_BLOOD_TOKEN,
  STANDARD_CLUE_TOKEN,
  STANDARD_FOOD_TOKEN,
  STANDARD_POWERSTONE_TOKEN,
  STANDARD_TREASURE_TOKEN,
  ZERO_MANA_COST,
  type Ability,
  type ArtifactCard,
  type BasicLandType,
  type Card,
  type CardFilter,
  type CardKind,
  type Color,
  type CreatureCard,
  type GrantableKeyword,
  type InstantCard,
  type Keyword,
  type KeywordAbility,
  type LandCard,
  type ManaColor,
  type Pareto32bDynamicCount,
  type Pareto32bPredefinedToken,
  type Pareto32bTokenBody,
  type Pareto32bTokenCondition,
  type Pareto32bTokenSpec,
  type SorceryCard,
  type TokenSpec,
} from '@mtg/dsl';
import { attachAuraTo, attachEquipmentByEffect } from '../attach';
import {
  counterCount,
  objectFilter,
  onlyObject,
  type ContinuousEffect,
  type ControlEffect,
  type EffectDuration,
  type ObjectFilter,
} from '../continuous';
import { placeCounters, removeCounters } from '../counters';
import { applyDamage, gainLife } from '../damage';
import type { DamageInstance } from '../damage-types';
import { createRegenerationShield, destroyPermanent, sacrificePermanent } from '../destruction';
import type { EffectExecution, EffectExecutionTable } from '../effects';
import { grantExileCastsThisTurn } from '../exile-casting';
import { continuousEffectId, opponentOf, preventionEffectId, type ObjectId, type PlayerId } from '../ids';
import {
  characteristicsOf,
  controllerOf,
  copiableValuesOf,
  hasCardType,
  hasSubtype,
  isCreatureObject,
  powerOf,
  toughnessOf,
} from '../layers';
import { loseLife } from '../life';
import { addManaToPool } from '../mana';
import { lookupObject } from '../object-table';
import type { ReplacementEffect } from '../replacement-effects';
import type { GameState } from '../state';
import { scheduleTokenDeparture } from '../token-departure';
import { playerOf, withState, type Trace } from '../trace';
import { selectPrintedByCardFilter } from '../zone-filter';
import { pauseWithChoice } from './wave18h-resolution-choices';
import type { ResolutionPause } from './pause';
import {
  createCopiedToken,
  createToken,
  drawCards,
  getObject,
  millCards,
  moveObject,
  putOnLibrary,
  shuffleLibrary,
  tapObject,
  tryObject,
  untapObject,
} from '../zones';

const KEYWORD_SET = new Set<string>(KEYWORDS);

function appendContinuousEffects(
  trace: Trace,
  builders: readonly ((id: ReturnType<typeof continuousEffectId>, timestamp: number) => ContinuousEffect)[],
): Trace {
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
    readonly removeKeywords?: readonly Keyword[];
    readonly addKeywordAbilities?: readonly KeywordAbility[];
    readonly removeKeywordAbilities?: readonly KeywordAbility[];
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
    removeKeywords: opts.removeKeywords ?? [],
    addKeywordAbilities: opts.addKeywordAbilities ?? [],
    removeKeywordAbilities: opts.removeKeywordAbilities ?? [],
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

function mkPtSetEffect(
  sourceOid: ObjectId,
  affects: ObjectFilter,
  duration: EffectDuration,
  power: number,
  toughness: number,
): (id: ReturnType<typeof continuousEffectId>, timestamp: number) => ContinuousEffect {
  return (id, timestamp) => ({
    id,
    timestamp,
    kind: 'ptSet',
    layer: '7b',
    sourceOid,
    duration,
    affects,
    enabledWhile: null,
    power,
    toughness,
  });
}

function mkControlEffect(
  sourceOid: ObjectId,
  affects: ObjectFilter,
  duration: EffectDuration,
  controller: PlayerId,
): (id: ReturnType<typeof continuousEffectId>, timestamp: number) => ControlEffect {
  return (id, timestamp) => ({
    id,
    timestamp,
    kind: 'control',
    layer: '2',
    sourceOid,
    duration,
    affects,
    enabledWhile: null,
    controller,
  });
}

function mkTypeEffect(
  sourceOid: ObjectId,
  affects: ObjectFilter,
  duration: EffectDuration,
  opts: {
    readonly addTypes?: readonly CardKind[];
    readonly addSubtypes?: readonly string[];
    readonly removeAllSubtypes?: boolean;
    readonly replaceLandTypesWithBasic?: BasicLandType;
  },
): (id: ReturnType<typeof continuousEffectId>, timestamp: number) => ContinuousEffect {
  return (id, timestamp) => ({
    id,
    timestamp,
    kind: 'typeChange',
    layer: '4',
    sourceOid,
    duration,
    affects,
    enabledWhile: null,
    addTypes: opts.addTypes ?? [],
    removeTypes: [],
    addSubtypes: opts.addSubtypes ?? [],
    removeAllSubtypes: opts.removeAllSubtypes ?? false,
    ...(opts.replaceLandTypesWithBasic !== undefined
      ? { replaceLandTypesWithBasic: opts.replaceLandTypesWithBasic }
      : {}),
  });
}

function mkColorEffect(
  sourceOid: ObjectId,
  affects: ObjectFilter,
  duration: EffectDuration,
  setColors: readonly Color[] | null,
  addColors: readonly Color[],
): (id: ReturnType<typeof continuousEffectId>, timestamp: number) => ContinuousEffect {
  return (id, timestamp) => ({
    id,
    timestamp,
    kind: 'colorChange',
    layer: '5',
    sourceOid,
    duration,
    affects,
    enabledWhile: null,
    setColors,
    addColors,
  });
}

function splitGrantableKeywords(keywords: readonly GrantableKeyword[]): {
  readonly addKeywords: readonly Keyword[];
  readonly addKeywordAbilities: readonly KeywordAbility[];
} {
  const addKeywords: Keyword[] = [];
  const addKeywordAbilities: KeywordAbility[] = [];
  for (const kw of keywords) {
    if (KEYWORD_SET.has(kw)) {
      addKeywords.push(kw as Keyword);
    } else {
      addKeywordAbilities.push({ kind: kw } as KeywordAbility);
    }
  }
  return { addKeywords, addKeywordAbilities };
}

function mkDamage(
  state: GameState,
  sourceOid: ObjectId,
  controller: PlayerId,
  recipient: DamageInstance['recipient'],
  amount: number,
): DamageInstance {
  const source = tryObject(state, sourceOid);
  const onField = source?.zone === 'battlefield';
  const chars = onField ? characteristicsOf(state, sourceOid) : undefined;
  return {
    sourceOid,
    ...(source === undefined ? {} : { sourceIncarnation: source.incarnation ?? 0 }),
    controller,
    recipient,
    amount,
    deathtouch: chars?.keywords.includes('deathtouch') ?? false,
    lifelink: chars?.keywords.includes('lifelink') ?? false,
    combat: false,
    preventable: true,
  };
}

function preferredColorForPlayer(state: GameState, player: PlayerId): Color {
  const counts: Record<Color, number> = { W: 0, U: 0, B: 0, R: 0, G: 0 };
  for (const oid of state.players[player].hand) {
    const obj = tryObject(state, oid);
    if (obj === undefined) continue;
    for (const c of obj.card.colors) counts[c] += 1;
  }
  let best: Color = 'G';
  let bestCount = -1;
  for (const c of COLORS) {
    if (counts[c] > bestCount) {
      bestCount = counts[c];
      best = c;
    }
  }
  return best;
}

function preferredBasicLandType(state: GameState, player: PlayerId): BasicLandType {
  const map: Record<Color, BasicLandType> = {
    W: 'Plains',
    U: 'Island',
    B: 'Swamp',
    R: 'Mountain',
    G: 'Forest',
  };
  return map[preferredColorForPlayer(state, player)];
}

function creaturesDiedCountThisTurn(state: GameState): number {
  return (state.turn.battlefieldDeparturesThisTurn ?? []).filter((d) => d.creature && d.died).length;
}

function evaluateDynamicCount(
  state: GameState,
  controller: PlayerId,
  sourceOid: ObjectId,
  count: Pareto32bDynamicCount,
  ctx: {
    readonly x: number | null;
    readonly triggeringDamageAmount?: number;
    readonly referentPower?: number;
    readonly referentToughness?: number;
    readonly referentManaValue?: number;
    readonly triggeringCreature?: ObjectId;
  },
  subtype?: string,
  color?: Color,
): number {
  if (typeof count === 'number') return count;
  switch (count) {
    case 'chosenX':
      return Math.max(0, ctx.x ?? 0);
    case 'twiceChosenX':
      return Math.max(0, (ctx.x ?? 0) * 2);
    case 'thatMany':
      return Math.max(0, ctx.triggeringDamageAmount ?? ctx.x ?? 1);
    case 'basicLandTypes': {
      const seen = new Set<string>();
      for (const oid of state.battlefield) {
        if (controllerOf(state, oid) !== controller || !hasCardType(state, oid, 'land')) continue;
        for (const blt of BASIC_LAND_TYPES) {
          if (hasSubtype(state, oid, blt)) seen.add(blt);
        }
      }
      return seen.size;
    }
    case 'colorsOfManaSpent': {
      const src = tryObject(state, sourceOid);
      return Math.max(1, src?.card.colors.length ?? 1);
    }
    case 'attackingCreatures':
      return state.combat?.attacks.length ?? 0;
    case 'creaturesDiedThisTurn':
      return creaturesDiedCountThisTurn(state);
    case 'tappedCreaturesYouControl':
      return state.battlefield.filter(
        (oid) =>
          controllerOf(state, oid) === controller &&
          isCreatureObject(state, oid) &&
          getObject(state, oid).tapped,
      ).length;
    case 'opponentsYouHave':
      return 1;
    case 'sourcePower': {
      const src = tryObject(state, sourceOid);
      return src?.zone === 'battlefield' && isCreatureObject(state, sourceOid)
        ? Math.max(0, powerOf(state, sourceOid))
        : Math.max(0, ctx.referentPower ?? 0);
    }
    case 'sourceToughness': {
      const src = tryObject(state, sourceOid);
      return src?.zone === 'battlefield' && isCreatureObject(state, sourceOid)
        ? Math.max(0, toughnessOf(state, sourceOid))
        : Math.max(0, ctx.referentToughness ?? 0);
    }
    case 'damageDealtToSourceThisTurn': {
      const src = tryObject(state, sourceOid);
      return Math.max(0, src?.damage ?? 0);
    }
    case 'artifactsYouControl':
      return state.battlefield.filter(
        (oid) => controllerOf(state, oid) === controller && hasCardType(state, oid, 'artifact'),
      ).length;
    case 'creaturesYouControl':
      return state.battlefield.filter(
        (oid) => controllerOf(state, oid) === controller && isCreatureObject(state, oid),
      ).length;
    case 'landsYouControl':
      return state.battlefield.filter(
        (oid) => controllerOf(state, oid) === controller && hasCardType(state, oid, 'land'),
      ).length;
    case 'enchantmentsYouControl':
      return state.battlefield.filter(
        (oid) => controllerOf(state, oid) === controller && hasCardType(state, oid, 'enchantment'),
      ).length;
    case 'artifactsAndCreaturesInGraveyard':
      return state.players[controller].graveyard.filter((oid) => {
        const obj = tryObject(state, oid);
        if (obj === undefined) return false;
        const types = printedCardTypes(obj.card);
        return types.includes('artifact') || types.includes('creature');
      }).length;
    case 'creatureCardsInYourGraveyard':
      return state.players[controller].graveyard.filter((oid) => {
        const obj = tryObject(state, oid);
        return obj !== undefined && printedCardTypes(obj.card).includes('creature');
      }).length;
    case 'landsInYourGraveyard':
      return state.players[controller].graveyard.filter((oid) => {
        const obj = tryObject(state, oid);
        return obj !== undefined && printedCardTypes(obj.card).includes('land');
      }).length;
    case 'otherCreaturesNamedSelf': {
      const srcName = tryObject(state, sourceOid)?.card.name ?? '';
      return state.battlefield.filter(
        (oid) =>
          oid !== sourceOid &&
          controllerOf(state, oid) === controller &&
          isCreatureObject(state, oid) &&
          characteristicsOf(state, oid).name === srcName,
      ).length;
    }
    case 'nontokenSubtypeYouControl':
      return state.battlefield.filter(
        (oid) =>
          controllerOf(state, oid) === controller &&
          !getObject(state, oid).token &&
          (subtype === undefined || hasSubtype(state, oid, subtype)),
      ).length;
    case 'lifeGainedThisTurn':
      return state.turn.lifeGainedThisTurn?.[controller] ?? 0;
    case 'plusOneCountersPutThisTurn':
      return state.battlefield.reduce(
        (sum, oid) =>
          controllerOf(state, oid) === controller && isCreatureObject(state, oid)
            ? sum + counterCount(getObject(state, oid).counters, 'plusOnePlusOne')
            : sum,
        0,
      );
    case 'devotionToColor': {
      const targetColor = color ?? 'W';
      let total = 0;
      for (const oid of state.battlefield) {
        if (controllerOf(state, oid) !== controller) continue;
        const card = getObject(state, oid).card;
        if ('manaCost' in card && card.manaCost !== undefined) {
          total += card.manaCost[targetColor];
        }
      }
      return total;
    }
    case 'sacrificedCreaturePower':
      return Math.max(0, ctx.referentPower ?? 0);
    case 'sacrificedCreatureToughness':
      return Math.max(0, ctx.referentToughness ?? 0);
    case 'triggeringCreatureManaValue': {
      if (ctx.referentManaValue !== undefined) return Math.max(0, ctx.referentManaValue);
      if (ctx.triggeringCreature !== undefined) {
        const obj = tryObject(state, ctx.triggeringCreature);
        if (obj !== undefined) return cardManaValue(obj.card);
      }
      return 0;
    }
    case 'cluesYouControl':
      return state.battlefield.filter(
        (oid) => controllerOf(state, oid) === controller && hasSubtype(state, oid, 'Clue'),
      ).length;
    case 'greatestInstantSorceryMvCastThisTurn':
      return 1;
    case 'commanderTax':
      return 0;
  }
}

function checkTokenCondition(
  state: GameState,
  controller: PlayerId,
  sourceOid: ObjectId,
  cond: Pareto32bTokenCondition,
): boolean {
  const opp = opponentOf(controller);
  switch (cond) {
    case 'controlEquipment':
      return state.battlefield.some(
        (oid) => controllerOf(state, oid) === controller && hasSubtype(state, oid, 'Equipment'),
      );
    case 'controlTwoOrMorePlains':
      return (
        state.battlefield.filter(
          (oid) => controllerOf(state, oid) === controller && hasSubtype(state, oid, 'Plains'),
        ).length >= 2
      );
    case 'controlTwoOrMoreIslands':
      return (
        state.battlefield.filter(
          (oid) => controllerOf(state, oid) === controller && hasSubtype(state, oid, 'Island'),
        ).length >= 2
      );
    case 'controlTwoOrMoreSwamps':
      return (
        state.battlefield.filter(
          (oid) => controllerOf(state, oid) === controller && hasSubtype(state, oid, 'Swamp'),
        ).length >= 2
      );
    case 'controlTwoOrMoreMountains':
      return (
        state.battlefield.filter(
          (oid) => controllerOf(state, oid) === controller && hasSubtype(state, oid, 'Mountain'),
        ).length >= 2
      );
    case 'controlTwoOrMoreForests':
      return (
        state.battlefield.filter(
          (oid) => controllerOf(state, oid) === controller && hasSubtype(state, oid, 'Forest'),
        ).length >= 2
      );
    case 'creatureDiedThisTurn':
      return creaturesDiedCountThisTurn(state) > 0;
    case 'opponentControlsMoreLands': {
      const yours = state.battlefield.filter(
        (oid) => controllerOf(state, oid) === controller && hasCardType(state, oid, 'land'),
      ).length;
      const theirs = state.battlefield.filter(
        (oid) => controllerOf(state, oid) === opp && hasCardType(state, oid, 'land'),
      ).length;
      return theirs > yours;
    }
    case 'opponentControlsMoreCreatures': {
      const yours = state.battlefield.filter(
        (oid) => controllerOf(state, oid) === controller && isCreatureObject(state, oid),
      ).length;
      const theirs = state.battlefield.filter(
        (oid) => controllerOf(state, oid) === opp && isCreatureObject(state, oid),
      ).length;
      return theirs > yours;
    }
    case 'dontControlPestToken':
      return !state.battlefield.some(
        (oid) =>
          controllerOf(state, oid) === controller &&
          getObject(state, oid).token &&
          hasSubtype(state, oid, 'Pest'),
      );
    case 'castTwoOrMoreSpellsThisTurn':
      return (state.turn.spellsCastThisTurn?.[controller] ?? 0) >= 2;
    case 'spellKicked':
      return true;
    case 'noSpellFromHandThisTurn':
      return (state.turn.spellsCastThisTurn?.[controller] ?? 0) === 0;
    case 'opponentCreatureEnteredThisTurn':
      return (state.turn.creaturesEnteredThisTurn?.[opp] ?? 0) > 0;
    case 'permanentLeftUnderYourControlThisTurn':
      return (state.turn.battlefieldDeparturesThisTurn ?? []).some((d) => d.controller === controller);
    case 'controlCreaturePowerGtBase':
      return state.battlefield.some((oid) => {
        if (controllerOf(state, oid) !== controller || !isCreatureObject(state, oid)) return false;
        const card = getObject(state, oid).card;
        const baseP = card.kind === 'creature' ? card.power : 0;
        return powerOf(state, oid) > baseP;
      });
    case 'planeswalkerEnteredThisTurn':
      return state.battlefield.some(
        (oid) => controllerOf(state, oid) === controller && hasCardType(state, oid, 'planeswalker'),
      );
    case 'playerDiscardedThisTurn':
      return (state.turn.discardedThisTurn?.length ?? 0) > 0;
    case 'gainedLifeThisTurn':
      return (state.turn.lifeGainedThisTurn?.[controller] ?? 0) > 0;
    case 'castInstantOrSorceryThisTurn':
      return (state.turn.noncreatureSpellsCastThisTurn?.[controller] ?? 0) > 0;
    case 'castNoncreatureThisTurn':
      return (state.turn.noncreatureSpellsCastThisTurn?.[controller] ?? 0) > 0;
    case 'noTimeCountersOnSource': {
      const src = tryObject(state, sourceOid);
      return src === undefined || counterCount(src.counters, 'time') === 0;
    }
  }
}

function predefinedTokenCardOrSpec(kind: Pareto32bPredefinedToken): TokenSpec | Card {
  switch (kind) {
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
    case 'Map':
      return {
        name: 'Map',
        artifact: true,
        colors: [],
        subtypes: ['Map'],
        keywords: [],
        abilities: [
          {
            kind: 'activated',
            cost: { mana: mana({ generic: 1 }), tapSelf: true, sacrificeSelf: true },
            effects: [
              {
                kind: 'putCounters',
                counter: 'plusOnePlusOne',
                count: 1,
                target: { kind: 'targetCreatureYouControl' },
              },
            ],
          },
        ],
      };
    case 'Gold':
      return {
        name: 'Gold',
        artifact: true,
        colors: [],
        subtypes: ['Gold'],
        keywords: [],
        abilities: [
          {
            kind: 'activated',
            cost: { mana: ZERO_MANA_COST, tapSelf: false, sacrificeSelf: true },
            effects: [{ kind: 'addMana', produces: [...COLORS], amount: 1 }],
          },
        ],
      };
    case 'Junk':
      return {
        name: 'Junk',
        artifact: true,
        colors: [],
        subtypes: ['Junk'],
        keywords: [],
        abilities: [
          {
            kind: 'activated',
            cost: { mana: ZERO_MANA_COST, tapSelf: true, sacrificeSelf: true },
            effects: [{ kind: 'drawCards', count: 1, target: { kind: 'noTarget' } }],
          },
        ],
      };
    case 'Shard': {
      const shardCard: Card = {
        id: 'token-shard',
        kind: 'enchantment',
        name: 'Shard',
        rarity: 'common',
        set: { code: 'TKN', collectorNumber: 0 },
        manaCost: ZERO_MANA_COST,
        colors: [],
        supertypes: [],
        subtypes: ['Shard'],
        keywords: [],
        effects: [],
        costReduction: null,
        abilities: [
          {
            kind: 'activated',
            cost: { mana: mana({ generic: 2 }), tapSelf: false, sacrificeSelf: true },
            effects: [
              { kind: 'scry', count: 1 },
              { kind: 'drawCards', count: 1, target: { kind: 'noTarget' } },
            ],
          },
        ],
      };
      return shardCard;
    }
    case 'Banana':
      return {
        name: 'Banana',
        artifact: true,
        colors: [],
        subtypes: [],
        keywords: [],
        abilities: [
          {
            kind: 'activated',
            cost: { mana: ZERO_MANA_COST, tapSelf: true, sacrificeSelf: true },
            effects: [
              { kind: 'addMana', produces: ['R', 'G'], amount: 1 },
              { kind: 'gainLife', amount: 2, target: { kind: 'noTarget' } },
            ],
          },
        ],
      };
    case 'Heartwood':
      return {
        name: 'Heartwood',
        artifact: true,
        colors: ['R', 'G'],
        subtypes: [],
        keywords: [],
        abilities: [
          {
            kind: 'activated',
            cost: { mana: ZERO_MANA_COST, tapSelf: true, sacrificeSelf: false },
            effects: [{ kind: 'addMana', produces: ['R', 'G'], amount: 1 }],
          },
        ],
      };
    case 'Vibranium':
      return {
        name: 'Vibranium',
        artifact: true,
        colors: [],
        subtypes: [],
        keywords: [],
        abilities: [
          {
            kind: 'activated',
            cost: { mana: ZERO_MANA_COST, tapSelf: true, sacrificeSelf: false },
            effects: [{ kind: 'addMana', produces: ['C'], amount: 1 }],
          },
        ],
      };
    case 'Mutavault': {
      const card: LandCard = {
        id: 'token-mutavault',
        kind: 'land',
        name: 'Mutavault',
        rarity: 'common',
        set: { code: 'TKN', collectorNumber: 0 },
        colors: [],
        supertypes: [],
        subtypes: [],
        producesMana: ['C'],
        keywords: [],
        effects: [],
        abilities: [],
        costReduction: null,
      };
      return card;
    }
    case 'SturdyShield': {
      const card: ArtifactCard = {
        id: 'token-sturdy-shield',
        kind: 'artifact',
        name: 'Sturdy Shield',
        rarity: 'common',
        set: { code: 'TKN', collectorNumber: 0 },
        manaCost: ZERO_MANA_COST,
        colors: [],
        supertypes: [],
        subtypes: ['Equipment'],
        keywords: [],
        effects: [],
        costReduction: null,
        abilities: [
          {
            kind: 'activated',
            cost: { mana: mana({ generic: 2 }), tapSelf: false, sacrificeSelf: false },
            attach: { modifications: [{ kind: 'statBonus', power: 1, toughness: 2 }] },
            effects: [],
          },
        ],
      };
      return card;
    }
  }
}

function buildBodyCard(body: Pareto32bTokenBody, dynamicPt: number): CreatureCard | ArtifactCard {
  const power = body.power === 'X' ? dynamicPt : body.power;
  const toughness = body.toughness === 'X' ? dynamicPt : body.toughness;
  const abilities: Ability[] = [];
  if (body.ability === 'cantBlock') {
    abilities.push({ kind: 'static', scope: 'self', subtype: null, modification: { kind: 'cantBlock' } });
  } else if (body.ability === 'diesGain1Life') {
    abilities.push({
      kind: 'triggered',
      condition: 'selfDies',
      effects: [{ kind: 'gainLife', amount: 1, target: { kind: 'noTarget' } }],
    });
  } else if (body.ability === 'diesPing1') {
    abilities.push({
      kind: 'triggered',
      condition: 'selfDies',
      effects: [{ kind: 'dealDamage', amount: 1, target: { kind: 'anyTarget' } }],
    });
  } else if (body.ability === 'diesCreateTreasure') {
    abilities.push({
      kind: 'triggered',
      condition: 'selfDies',
      effects: [{ kind: 'createToken', count: 1, token: STANDARD_TREASURE_TOKEN }],
    });
  } else if (body.ability === 'regenerateB') {
    abilities.push({
      kind: 'activated',
      cost: { mana: mana({ B: 1 }), tapSelf: false, sacrificeSelf: false },
      regenerateSelf: true,
      effects: [],
    });
  } else if (body.ability === 'tapTargetW') {
    abilities.push({
      kind: 'activated',
      cost: { mana: mana({ W: 1 }), tapSelf: true, sacrificeSelf: false },
      effects: [{ kind: 'tapPermanent', target: { kind: 'targetCreature' } }],
    });
  } else if (body.ability === 'landfallPump10') {
    abilities.push({
      kind: 'triggered',
      condition: 'structured',
      event: { kind: 'enters', subject: { controller: 'you', filter: { cardTypes: ['land'] } } },
      effects: [{ kind: 'pumpUntilEndOfTurn', power: 1, toughness: 0, target: { kind: 'selfCreature' } }],
    });
  } else if (body.ability === 'attackMayMill1') {
    abilities.push({
      kind: 'triggered',
      condition: 'selfAttacks',
      optional: true,
      effects: [{ kind: 'millCards', count: 1, target: { kind: 'noTarget' } }],
    });
  } else if (body.ability === 'combatDamageDraw1') {
    abilities.push({
      kind: 'triggered',
      condition: 'selfDealsCombatDamageToPlayer',
      effects: [{ kind: 'drawCards', count: 1, target: { kind: 'noTarget' } }],
    });
  } else if (body.ability === 'sacAddC') {
    abilities.push({
      kind: 'activated',
      cost: { mana: ZERO_MANA_COST, tapSelf: false, sacrificeSelf: true },
      effects: [{ kind: 'addMana', produces: ['C'], amount: 1 }],
    });
  } else if (body.ability === 'tapAddG') {
    abilities.push({
      kind: 'activated',
      cost: { mana: ZERO_MANA_COST, tapSelf: true, sacrificeSelf: false },
      effects: [{ kind: 'addMana', produces: ['G'], amount: 1 }],
    });
  } else if (body.ability === 'tapAddRG') {
    abilities.push({
      kind: 'activated',
      cost: { mana: ZERO_MANA_COST, tapSelf: true, sacrificeSelf: false },
      effects: [{ kind: 'addMana', produces: ['R', 'G'], amount: 1 }],
    });
  } else if (body.ability === 'tapAddAny') {
    abilities.push({
      kind: 'activated',
      cost: { mana: ZERO_MANA_COST, tapSelf: true, sacrificeSelf: false },
      effects: [{ kind: 'addMana', produces: [...COLORS], amount: 1 }],
    });
  }
  const kwAbilities: KeywordAbility[] = [];
  for (const ek of body.extraKeywords ?? []) {
    if (ek === 'defender') kwAbilities.push({ kind: 'defender' });
    else if (ek === 'hexproof') kwAbilities.push({ kind: 'hexproof' });
    else if (ek === 'shroud') kwAbilities.push({ kind: 'shroud' });
    else if (ek === 'changeling') kwAbilities.push({ kind: 'changeling' });
  }
  if (body.vehicleCrew !== undefined) {
    const vehicle: ArtifactCard = {
      id: `token-vehicle-${body.subtypes.join('-').toLowerCase()}`,
      kind: 'artifact',
      name: body.name ?? body.subtypes.join(' '),
      rarity: 'common',
      set: { code: 'TKN', collectorNumber: 0 },
      manaCost: ZERO_MANA_COST,
      colors: [...body.colors],
      supertypes: body.legendary === true ? ['legendary'] : [],
      subtypes: [...body.subtypes],
      keywords: [...body.keywords],
      ...(kwAbilities.length > 0 ? { keywordAbilities: kwAbilities } : {}),
      effects: [],
      abilities,
      costReduction: null,
    };
    return vehicle;
  }
  const creature: CreatureCard = {
    id: `token-32b-${body.subtypes.join('-').toLowerCase()}`,
    kind: 'creature',
    name: body.name ?? body.subtypes.join(' '),
    rarity: 'common',
    set: { code: 'TKN', collectorNumber: 0 },
    manaCost: ZERO_MANA_COST,
    colors: [...body.colors],
    supertypes: body.legendary === true ? ['legendary'] : [],
    subtypes: [...body.subtypes],
    artifact: body.artifact === true,
    ...(body.enchantment === true ? { enchantment: true } : {}),
    power,
    toughness,
    keywords: [...body.keywords],
    ...(kwAbilities.length > 0 ? { keywordAbilities: kwAbilities } : {}),
    effects: [],
    abilities,
    costReduction: null,
  };
  return creature;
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

function spawnSpecToken(
  trace: Trace,
  controller: PlayerId,
  spec: Pareto32bTokenSpec,
  dynamicPt: number,
  tapped: boolean,
): { readonly trace: Trace; readonly oid: ObjectId | undefined } {
  if (typeof spec === 'string') {
    const resolved = predefinedTokenCardOrSpec(spec);
    const created =
      'id' in resolved
        ? createCopiedWithOid(trace, controller, resolved)
        : createSpecWithOid(trace, controller, resolved);
    let next = created.trace;
    if (tapped && created.oid !== undefined) next = tapObject(next, created.oid);
    return { trace: next, oid: created.oid };
  }
  if ('role' in spec) {
    const roleCard: Card = {
      id: `token-role-${spec.role}`,
      kind: 'enchantment',
      name: `${spec.role} Role`,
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
      aura: {
        enchant: 'creature',
        modifications:
          spec.role === 'monster' || spec.role === 'wicked' || spec.role === 'royal'
            ? [{ kind: 'statBonus', power: 1, toughness: 1 }]
            : [],
      },
    };
    return createCopiedWithOid(trace, controller, roleCard);
  }
  const card = buildBodyCard(spec, dynamicPt);
  const created = createCopiedWithOid(trace, controller, card);
  let next = created.trace;
  if ((tapped || spec.tapped === true || spec.tappedAndAttacking === true) && created.oid !== undefined) {
    next = tapObject(next, created.oid);
  }
  return { trace: next, oid: created.oid };
}

function addAttackingTokenToCombat(trace: Trace, oid: ObjectId, defender: PlayerId): Trace {
  if (trace.state.combat === null) return trace;
  const already = trace.state.combat.attacks.some((a) => a.oid === oid);
  if (already) return trace;
  return withState(trace, {
    ...trace.state,
    combat: {
      ...trace.state.combat,
      attacks: [...trace.state.combat.attacks, { oid, defender }],
    },
  });
}

function buildCopiedTokenCard(
  sourceCard: Card,
  opts: {
    readonly notLegendary?: true;
    readonly overridePower?: number;
    readonly overrideToughness?: number;
    readonly overrideColors?: readonly Color[];
    readonly overrideSubtypes?: readonly string[];
    readonly alsoArtifact?: true;
    readonly alsoCreature?: true;
    readonly extraKeywords?: readonly GrantableKeyword[];
  },
): Card {
  const baseSupertypes =
    opts.notLegendary === true
      ? sourceCard.supertypes.filter((s) => s !== 'legendary')
      : [...sourceCard.supertypes];
  const split = splitGrantableKeywords(opts.extraKeywords ?? []);
  const mergedKeywords = [...new Set([...sourceCard.keywords, ...split.addKeywords])];
  if (sourceCard.kind === 'creature') {
    return {
      ...sourceCard,
      supertypes: baseSupertypes,
      colors: opts.overrideColors !== undefined ? [...opts.overrideColors] : [...sourceCard.colors],
      subtypes:
        opts.overrideSubtypes !== undefined
          ? [...new Set([...sourceCard.subtypes, ...opts.overrideSubtypes])]
          : [...sourceCard.subtypes],
      artifact: opts.alsoArtifact === true ? true : sourceCard.artifact,
      power: opts.overridePower ?? sourceCard.power,
      toughness: opts.overrideToughness ?? sourceCard.toughness,
      keywords: mergedKeywords,
    };
  }
  if (opts.alsoCreature === true || opts.overridePower !== undefined) {
    const creature: CreatureCard = {
      id: `copy-${sourceCard.id}`,
      kind: 'creature',
      name: sourceCard.name,
      rarity: sourceCard.rarity,
      set: sourceCard.set,
      manaCost: 'manaCost' in sourceCard ? sourceCard.manaCost : ZERO_MANA_COST,
      colors: opts.overrideColors !== undefined ? [...opts.overrideColors] : [...sourceCard.colors],
      supertypes: baseSupertypes,
      subtypes: opts.overrideSubtypes !== undefined ? [...opts.overrideSubtypes] : [...sourceCard.subtypes],
      artifact: opts.alsoArtifact === true || sourceCard.kind === 'artifact',
      ...(sourceCard.kind === 'enchantment' ? { enchantment: true } : {}),
      power: opts.overridePower ?? 3,
      toughness: opts.overrideToughness ?? 3,
      keywords: mergedKeywords,
      effects: [],
      abilities: [...sourceCard.abilities],
      costReduction: null,
    };
    return creature;
  }
  return {
    ...sourceCard,
    supertypes: baseSupertypes,
    keywords: mergedKeywords,
  } as Card;
}

function scheduleDepartureHelper(
  trace: Trace,
  ctx: {
    readonly sourceOid: ObjectId;
    readonly sourceCard?: Card;
    readonly delayedSourceCard?: Card;
    readonly sourceAbilityIndex?: number;
  },
  controller: PlayerId,
  oid: ObjectId,
  action: 'sacrifice' | 'exile',
  when: 'nextEndStep' | 'endOfCombat',
): Trace {
  const sourceCard = ctx.delayedSourceCard ?? ctx.sourceCard ?? tryObject(trace.state, ctx.sourceOid)?.card;
  return scheduleTokenDeparture(
    trace,
    {
      sourceOid: ctx.sourceOid,
      sourceCard,
      sourceAbilityIndex: ctx.sourceAbilityIndex ?? 0,
      controller,
    },
    { when, action },
    [oid],
  );
}

export const pareto32bTokenActivatedExecution = {
  createTokenExtended: {
    recheck: 'untargeted',
    apply: (effect, ctx) => {
      if (
        effect.tokenCondition !== undefined &&
        !checkTokenCondition(ctx.trace.state, ctx.controller, ctx.sourceOid, effect.tokenCondition)
      ) {
        return ctx.trace;
      }
      const count = evaluateDynamicCount(
        ctx.trace.state,
        ctx.controller,
        ctx.sourceOid,
        effect.count,
        ctx,
        effect.countSubtype,
        effect.countColor,
      );
      const dynamicPt =
        effect.dynamicPt !== undefined
          ? evaluateDynamicCount(
              ctx.trace.state,
              ctx.controller,
              ctx.sourceOid,
              effect.dynamicPt,
              ctx,
              effect.countSubtype,
              effect.countColor,
            )
          : Math.max(0, ctx.x ?? 0);

      const recipients: PlayerId[] =
        effect.recipient === 'eachPlayer'
          ? [ctx.controller, opponentOf(ctx.controller)]
          : effect.recipient === 'eachOpponent' || effect.recipient === 'targetOpponent'
            ? [opponentOf(ctx.controller)]
            : effect.recipient === 'targetPlayer' && ctx.target?.kind === 'player'
              ? [ctx.target.player]
              : effect.recipient === 'triggeringController' && ctx.triggeringPlayer !== undefined
                ? [ctx.triggeringPlayer]
                : [ctx.controller];

      let current = ctx.trace;
      const createdOids: ObjectId[] = [];
      const chosenToken = effect.token;

      for (const player of recipients) {
        for (let i = 0; i < count; i += 1) {
          const spawned = spawnSpecToken(
            current,
            player,
            chosenToken,
            dynamicPt,
            effect.tapped === true || effect.tappedAndAttacking === true,
          );
          current = spawned.trace;
          if (spawned.oid === undefined) continue;
          createdOids.push(spawned.oid);

          if (effect.tappedAndAttacking === true) {
            current = addAttackingTokenToCombat(current, spawned.oid, opponentOf(player));
          }
          if (effect.gainHasteUntilEot === true) {
            current = appendContinuousEffects(current, [
              mkAbilityEffect(ctx.sourceOid, onlyObject(spawned.oid), 'endOfTurn', {
                addKeywords: ['haste'],
              }),
            ]);
          }
          if (effect.putCounterOnTokens !== undefined) {
            const cCount =
              typeof effect.putCounterCount === 'number'
                ? effect.putCounterCount
                : effect.putCounterCount === 'colorsOfManaSpent'
                  ? evaluateDynamicCount(
                      current.state,
                      ctx.controller,
                      ctx.sourceOid,
                      'colorsOfManaSpent',
                      ctx,
                    )
                  : effect.putCounterCount === 'cluesYouControl'
                    ? evaluateDynamicCount(
                        current.state,
                        ctx.controller,
                        ctx.sourceOid,
                        'cluesYouControl',
                        ctx,
                      )
                    : 1;
            if (cCount > 0) {
              current = placeCounters(current, spawned.oid, effect.putCounterOnTokens, cCount);
            }
          }
          if (
            effect.delayedDeparture === 'sacrificeNextEndStep' ||
            effect.delayedDeparture === 'exileNextEndStep' ||
            effect.delayedDeparture === 'exileEndOfCombat'
          ) {
            const action = effect.delayedDeparture === 'sacrificeNextEndStep' ? 'sacrifice' : 'exile';
            const when = effect.delayedDeparture === 'exileEndOfCombat' ? 'endOfCombat' : 'nextEndStep';
            current = scheduleDepartureHelper(current, ctx, player, spawned.oid, action, when);
          }
          if (
            effect.attachToSource === true &&
            tryObject(current.state, ctx.sourceOid)?.zone === 'battlefield'
          ) {
            current = attachEquipmentByEffect(current, spawned.oid, ctx.sourceOid);
          }
          if (
            effect.attachToTarget === true &&
            ctx.target?.kind === 'permanent' &&
            tryObject(current.state, ctx.target.oid)?.zone === 'battlefield'
          ) {
            if (typeof chosenToken !== 'string' && 'role' in chosenToken) {
              current = attachAuraTo(current, spawned.oid, ctx.target.oid);
            } else {
              current = attachEquipmentByEffect(current, spawned.oid, ctx.target.oid);
            }
          }
        }
      }

      if (
        effect.thenSourcePlusOneCounter !== undefined &&
        tryObject(current.state, ctx.sourceOid)?.zone === 'battlefield'
      ) {
        current = placeCounters(current, ctx.sourceOid, 'plusOnePlusOne', effect.thenSourcePlusOneCounter);
      }
      if (effect.thenEachOpponentLosesLifePerSubtype !== undefined) {
        const n = current.state.battlefield.filter(
          (oid) =>
            controllerOf(current.state, oid) === ctx.controller &&
            hasSubtype(current.state, oid, effect.thenEachOpponentLosesLifePerSubtype!),
        ).length;
        if (n > 0) current = loseLife(current, opponentOf(ctx.controller), n);
      }
      if (effect.ifXAtLeast5DestroyOtherCreatures === true && (ctx.x ?? 0) >= 5) {
        const createdSet = new Set(createdOids);
        for (const oid of [...current.state.battlefield]) {
          if (!createdSet.has(oid) && isCreatureObject(current.state, oid)) {
            current = destroyPermanent(current, oid, 'destroyEffect');
          }
        }
      }
      return current;
    },
  },

  createTokenCopyAction: {
    recheck: 'untargeted',
    apply: (effect, ctx) => {
      if (effect.onlyIfXAtLeast5 === true && (ctx.x ?? 0) < 5) return ctx.trace;
      let current = ctx.trace;
      if (effect.drawCardFirst === true) {
        current = drawCards(current, ctx.controller, 1);
      }

      const copyCount =
        effect.count === 'chosenX'
          ? Math.max(0, ctx.x ?? 0)
          : effect.count === 'myriadOpponents'
            ? 1
            : effect.count;

      const templateOids: ObjectId[] = [];
      let copyController: PlayerId = ctx.controller;

      if (effect.source === 'target' && ctx.target?.kind === 'permanent') {
        templateOids.push(ctx.target.oid);
      } else if (effect.source === 'self') {
        templateOids.push(ctx.sourceOid);
      } else if (effect.source === 'triggeringObject' && ctx.triggeringCreature !== undefined) {
        templateOids.push(ctx.triggeringCreature);
      } else if (effect.source === 'populateCreatureToken') {
        const tokenCreature = current.state.battlefield.find(
          (oid) =>
            controllerOf(current.state, oid) === ctx.controller &&
            getObject(current.state, oid).token &&
            isCreatureObject(current.state, oid),
        );
        if (tokenCreature !== undefined) templateOids.push(tokenCreature);
      } else if (effect.source === 'eachCreatureTargetPlayerControls') {
        const targetPlayer = ctx.target?.kind === 'player' ? ctx.target.player : opponentOf(ctx.controller);
        for (const oid of current.state.battlefield) {
          if (controllerOf(current.state, oid) === targetPlayer && isCreatureObject(current.state, oid)) {
            templateOids.push(oid);
          }
        }
      } else if (effect.source === 'eachOpponentTargetCreature') {
        if (ctx.target?.kind === 'permanent') {
          templateOids.push(ctx.target.oid);
        } else {
          const oppCreature = current.state.battlefield.find(
            (oid) =>
              controllerOf(current.state, oid) === opponentOf(ctx.controller) &&
              isCreatureObject(current.state, oid),
          );
          if (oppCreature !== undefined) templateOids.push(oppCreature);
        }
      } else if (effect.source === 'exileRandomGraveyardPermanent') {
        const gyPerms = current.state.players[ctx.controller].graveyard.filter((oid) => {
          const obj = tryObject(current.state, oid);
          if (obj === undefined) return false;
          const types = printedCardTypes(obj.card);
          return !types.includes('instant') && !types.includes('sorcery');
        });
        if (gyPerms.length > 0) {
          const pick = gyPerms[0]!;
          current = moveObject(current, pick, 'exile');
          templateOids.push(pick);
        }
      } else if (effect.source === 'exileFromHandArtifactOrCreature') {
        const handCard = current.state.players[ctx.controller].hand.find((oid) => {
          const obj = tryObject(current.state, oid);
          if (obj === undefined) return false;
          const types = printedCardTypes(obj.card);
          return types.includes('artifact') || types.includes('creature');
        });
        if (handCard !== undefined) {
          current = moveObject(current, handCard, 'exile');
          templateOids.push(handCard);
        }
      } else if (effect.source === 'triggeringTokenForOtherPlayer' && ctx.triggeringCreature !== undefined) {
        templateOids.push(ctx.triggeringCreature);
        copyController = opponentOf(ctx.controller);
      }

      for (const tplOid of templateOids) {
        const tplObj = tryObject(current.state, tplOid);
        if (tplObj === undefined) continue;
        const baseCard =
          tplObj.zone === 'battlefield' ? copiableValuesOf(current.state, tplOid) : tplObj.card;
        const copiedCard = buildCopiedTokenCard(baseCard, {
          ...(effect.notLegendary !== undefined ? { notLegendary: effect.notLegendary } : {}),
          ...(effect.overridePower !== undefined ? { overridePower: effect.overridePower } : {}),
          ...(effect.overrideToughness !== undefined ? { overrideToughness: effect.overrideToughness } : {}),
          ...(effect.overrideColors !== undefined ? { overrideColors: effect.overrideColors } : {}),
          ...(effect.overrideSubtypes !== undefined ? { overrideSubtypes: effect.overrideSubtypes } : {}),
          ...(effect.alsoArtifact !== undefined ? { alsoArtifact: effect.alsoArtifact } : {}),
          ...(effect.alsoCreature !== undefined ? { alsoCreature: effect.alsoCreature } : {}),
          ...(effect.extraKeywords !== undefined ? { extraKeywords: effect.extraKeywords } : {}),
        });
        for (let i = 0; i < copyCount; i += 1) {
          const created = createCopiedWithOid(current, copyController, copiedCard);
          current = created.trace;
          if (created.oid === undefined) continue;
          if (effect.tapped === true || effect.tappedAndAttacking === true) {
            current = tapObject(current, created.oid);
          }
          if (effect.tappedAndAttacking === true) {
            current = addAttackingTokenToCombat(current, created.oid, opponentOf(copyController));
          }
          if (effect.gainHaste === true) {
            current = appendContinuousEffects(current, [
              mkAbilityEffect(ctx.sourceOid, onlyObject(created.oid), 'endOfTurn', {
                addKeywords: ['haste'],
              }),
            ]);
          }
          if (effect.delayedDeparture !== undefined) {
            const action = effect.delayedDeparture === 'sacrificeNextEndStep' ? 'sacrifice' : 'exile';
            const when = effect.delayedDeparture === 'exileEndOfCombat' ? 'endOfCombat' : 'nextEndStep';
            current = scheduleDepartureHelper(current, ctx, copyController, created.oid, action, when);
          }
        }
      }
      return current;
    },
  },

  spellCompositeTokenAction: {
    recheck: 'untargeted',
    apply: (effect, ctx) => {
      let current = ctx.trace;
      const opp = opponentOf(ctx.controller);
      const x = Math.max(0, ctx.x ?? 0);
      const defaultZombie: Pareto32bTokenSpec = {
        power: 2,
        toughness: 2,
        colors: ['B'],
        subtypes: ['Zombie'],
        keywords: [],
        tapped: true,
      };

      switch (effect.mode) {
        case 'eachPlayerMillsXCreateZombiePerCreature': {
          let creatureCount = 0;
          for (const p of [ctx.controller, opp] as const) {
            const before = current.state.players[p].graveyard.length;
            current = millCards(current, p, x);
            const added = current.state.players[p].graveyard.slice(before);
            for (const oid of added) {
              const obj = tryObject(current.state, oid);
              if (obj !== undefined && printedCardTypes(obj.card).includes('creature')) {
                creatureCount += 1;
              }
            }
          }
          for (let i = 0; i < creatureCount; i += 1) {
            current = spawnSpecToken(current, ctx.controller, effect.token ?? defaultZombie, 2, true).trace;
          }
          return current;
        }
        case 'exileXTargetGyCreaturesCreateZombiePerExiled': {
          const targets = (ctx.multiTarget ?? [])
            .filter((t): t is { readonly kind: 'card'; readonly oid: ObjectId } => t.kind === 'card')
            .map((t) => t.oid);
          let exiled = 0;
          for (const oid of targets) {
            if (tryObject(current.state, oid)?.zone === 'graveyard') {
              current = moveObject(current, oid, 'exile');
              exiled += 1;
            }
          }
          for (let i = 0; i < exiled; i += 1) {
            current = spawnSpecToken(
              current,
              ctx.controller,
              effect.token ?? { power: 2, toughness: 2, colors: ['B'], subtypes: ['Zombie'], keywords: [] },
              2,
              false,
            ).trace;
          }
          return current;
        }
        case 'destroyAllCreaturesCreateTokenPerYourNontoken': {
          let yourNontokens = 0;
          for (const oid of [...current.state.battlefield]) {
            if (!isCreatureObject(current.state, oid)) continue;
            const isYoursNontoken =
              controllerOf(current.state, oid) === ctx.controller && !getObject(current.state, oid).token;
            current = destroyPermanent(current, oid, 'destroyEffect');
            if (isYoursNontoken && tryObject(current.state, oid)?.zone !== 'battlefield') {
              yourNontokens += 1;
            }
          }
          const tok = effect.token ?? {
            power: 3,
            toughness: 2,
            colors: ['R', 'W'],
            subtypes: ['Spirit'],
            keywords: [],
          };
          for (let i = 0; i < yourNontokens; i += 1) {
            current = spawnSpecToken(current, ctx.controller, tok, 0, false).trace;
          }
          return current;
        }
        case 'destroyTargetFlyingIfColorCreateToken': {
          if (ctx.target?.kind !== 'permanent') return current;
          const oid = ctx.target.oid;
          if (tryObject(current.state, oid)?.zone !== 'battlefield') return current;
          const colors = characteristicsOf(current.state, oid).colors;
          const matchesColor = effect.colors === undefined || effect.colors.some((c) => colors.includes(c));
          current = destroyPermanent(current, oid, 'destroyEffect');
          if (matchesColor && effect.token !== undefined) {
            current = spawnSpecToken(current, ctx.controller, effect.token, 0, false).trace;
          }
          return current;
        }
        case 'damageTargetCreatureExcessCreateToken': {
          if (ctx.target?.kind !== 'permanent') return current;
          const oid = ctx.target.oid;
          if (tryObject(current.state, oid)?.zone !== 'battlefield') return current;
          const dmg = effect.amount ?? 4;
          const lethal = Math.max(0, toughnessOf(current.state, oid) - getObject(current.state, oid).damage);
          const excess = Math.max(0, dmg - lethal);
          current = applyDamage(current, [
            mkDamage(current.state, ctx.sourceOid, ctx.controller, { kind: 'permanent', oid }, dmg),
          ]);
          const tok = effect.token ?? 'Blood';
          for (let i = 0; i < excess; i += 1) {
            current = spawnSpecToken(current, ctx.controller, tok, 0, false).trace;
          }
          return current;
        }
        case 'damageTargetCreatureDelayedDiesCreateToken': {
          if (ctx.target?.kind !== 'permanent') return current;
          const oid = ctx.target.oid;
          if (tryObject(current.state, oid)?.zone !== 'battlefield') return current;
          const dmg = effect.amount ?? 3;
          const lethal = Math.max(0, toughnessOf(current.state, oid) - getObject(current.state, oid).damage);
          current = applyDamage(current, [
            mkDamage(current.state, ctx.sourceOid, ctx.controller, { kind: 'permanent', oid }, dmg),
          ]);
          if (dmg >= lethal && effect.token !== undefined) {
            current = spawnSpecToken(current, ctx.controller, effect.token, 0, false).trace;
          }
          return current;
        }
        case 'eachOpponentSacCreatureCreateTokenPerSac': {
          const oppCreature = current.state.battlefield.find(
            (oid) => controllerOf(current.state, oid) === opp && isCreatureObject(current.state, oid),
          );
          if (oppCreature !== undefined) {
            current = sacrificePermanent(current, oppCreature, opp);
            current = spawnSpecToken(current, ctx.controller, effect.token ?? 'Food', 0, false).trace;
          }
          return current;
        }
        case 'bounceNonlandIfAttackingCreateToken': {
          if (ctx.target?.kind !== 'permanent') return current;
          const oid = ctx.target.oid;
          if (tryObject(current.state, oid)?.zone !== 'battlefield') return current;
          const wasAttacking = current.state.combat?.attacks.some((a) => a.oid === oid) === true;
          current = moveObject(current, oid, 'hand');
          if (wasAttacking && effect.token !== undefined) {
            current = spawnSpecToken(current, ctx.controller, effect.token, 0, false).trace;
          }
          return current;
        }
        case 'loseXLifeCreateXTappedPowerstonesPumpAllMinusArtifacts': {
          if (x > 0) current = loseLife(current, ctx.controller, x);
          for (let i = 0; i < x; i += 1) {
            current = spawnSpecToken(current, ctx.controller, 'Powerstone', 0, true).trace;
          }
          const artCount = current.state.battlefield.filter(
            (oid) =>
              controllerOf(current.state, oid) === ctx.controller &&
              hasCardType(current.state, oid, 'artifact'),
          ).length;
          if (artCount > 0) {
            current = appendContinuousEffects(current, [
              mkPtModEffect(
                ctx.sourceOid,
                objectFilter({ cardTypes: ['creature'] }),
                'endOfTurn',
                -artCount,
                -artCount,
              ),
            ]);
          }
          return current;
        }
        case 'destroyUpToXArtifactsIf5CopyDestroyed': {
          const targets = (ctx.multiTarget ?? [])
            .filter(
              (t): t is { readonly kind: 'permanent'; readonly oid: ObjectId } => t.kind === 'permanent',
            )
            .map((t) => t.oid);
          const destroyedCards: Card[] = [];
          for (const oid of targets) {
            if (tryObject(current.state, oid)?.zone !== 'battlefield') continue;
            const copiable = copiableValuesOf(current.state, oid);
            current = destroyPermanent(current, oid, 'destroyEffect');
            if (tryObject(current.state, oid)?.zone !== 'battlefield') {
              destroyedCards.push(copiable);
            }
          }
          if (x >= 5) {
            for (const card of destroyedCards) {
              const created = createCopiedWithOid(current, ctx.controller, card);
              current = created.trace;
              if (created.oid === undefined) continue;
              current = appendContinuousEffects(current, [
                mkAbilityEffect(ctx.sourceOid, onlyObject(created.oid), 'endOfTurn', {
                  addKeywords: ['haste'],
                }),
              ]);
              current = scheduleDepartureHelper(
                current,
                ctx,
                ctx.controller,
                created.oid,
                'exile',
                'nextEndStep',
              );
            }
          }
          return current;
        }
        case 'gainControlMvXIf5Copy': {
          if (ctx.target?.kind !== 'permanent') return current;
          const oid = ctx.target.oid;
          if (tryObject(current.state, oid)?.zone !== 'battlefield') return current;
          current = appendContinuousEffects(current, [
            mkControlEffect(ctx.sourceOid, onlyObject(oid), 'whileSubjectRemains', ctx.controller),
          ]);
          if (x >= 5) {
            current = createCopiedToken(current, ctx.controller, copiableValuesOf(current.state, oid));
          }
          return current;
        }
        case 'damagePlayerSacCreatureOrCreateToken': {
          const defending = ctx.triggeringPlayer ?? opp;
          const creature = current.state.battlefield.find(
            (oid) => controllerOf(current.state, oid) === defending && isCreatureObject(current.state, oid),
          );
          if (creature !== undefined) {
            current = sacrificePermanent(current, creature, defending);
          } else if (effect.token !== undefined) {
            current = spawnSpecToken(current, ctx.controller, effect.token, 0, false).trace;
          }
          return current;
        }
        case 'investigateXThenCreateElementalWithClueCounters': {
          for (let i = 0; i < x; i += 1) {
            current = createToken(current, ctx.controller, STANDARD_CLUE_TOKEN);
          }
          const clues = current.state.battlefield.filter(
            (oid) =>
              controllerOf(current.state, oid) === ctx.controller && hasSubtype(current.state, oid, 'Clue'),
          ).length;
          const elem = spawnSpecToken(
            current,
            ctx.controller,
            { power: 0, toughness: 0, colors: ['U'], subtypes: ['Elemental'], keywords: [] },
            0,
            false,
          );
          current = elem.trace;
          if (clues > 0 && elem.oid !== undefined)
            current = placeCounters(current, elem.oid, 'plusOnePlusOne', clues);
          return current;
        }
        case 'preventCombatDamageCreateToken': {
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
              toPermanent: null,
              toController: null,
              toPermanentCardType: null,
              fromSource: null,
              fromSpellSource: null,
              combatOnly: true,
            },
            modification: { kind: 'preventDamage', amount: 'all' },
          };
          current = withState(current, {
            ...current.state,
            replacements: [...current.state.replacements, shield],
            nextId: current.state.nextId + 1,
          });
          if (effect.token !== undefined) {
            current = spawnSpecToken(current, ctx.controller, effect.token, 0, false).trace;
          }
          return current;
        }
        case 'destroyDamagingCreatureAndCreateToken': {
          if (
            ctx.triggeringCreature !== undefined &&
            tryObject(current.state, ctx.triggeringCreature)?.zone === 'battlefield'
          ) {
            current = destroyPermanent(current, ctx.triggeringCreature, 'destroyEffect');
          }
          if (effect.token !== undefined) {
            current = spawnSpecToken(current, ctx.controller, effect.token, 0, false).trace;
          }
          return current;
        }
        case 'millThreeExileTwoCreaturesCreateTotalPowerZombie': {
          const milledCreatures: ObjectId[] = [];
          for (const p of [ctx.controller, opp] as const) {
            const before = current.state.players[p].graveyard.length;
            current = millCards(current, p, 3);
            for (const oid of current.state.players[p].graveyard.slice(before)) {
              const obj = tryObject(current.state, oid);
              if (obj !== undefined && obj.card.kind === 'creature') milledCreatures.push(oid);
            }
          }
          let totalPower = 0;
          for (const oid of milledCreatures.slice(0, 2)) {
            const obj = tryObject(current.state, oid);
            if (obj !== undefined && obj.card.kind === 'creature') {
              totalPower += Math.max(0, obj.card.power);
              current = moveObject(current, oid, 'exile');
            }
          }
          current = spawnSpecToken(
            current,
            ctx.controller,
            { power: 'X', toughness: 'X', colors: ['U'], subtypes: ['Zombie'], keywords: [] },
            totalPower,
            false,
          ).trace;
          return current;
        }
        case 'exileTargetGyCardCreateToken': {
          if (ctx.target?.kind === 'card' && tryObject(current.state, ctx.target.oid)?.zone === 'graveyard') {
            const obj = getObject(current.state, ctx.target.oid);
            current = moveObject(current, ctx.target.oid, 'exile');
            if (effect.asCopyZombie33 === true) {
              const copied = buildCopiedTokenCard(obj.card, {
                overridePower: 3,
                overrideToughness: 3,
                overrideColors: ['B'],
                overrideSubtypes: ['Zombie'],
                alsoCreature: true,
              });
              current = createCopiedToken(current, ctx.controller, copied);
            } else if (effect.token !== undefined) {
              current = spawnSpecToken(current, ctx.controller, effect.token, 0, false).trace;
            }
          }
          return current;
        }
        case 'gainControlEquipmentCreateGermAttach': {
          if (ctx.target?.kind !== 'permanent') return current;
          const eqOid = ctx.target.oid;
          if (tryObject(current.state, eqOid)?.zone !== 'battlefield') return current;
          current = appendContinuousEffects(current, [
            mkControlEffect(ctx.sourceOid, onlyObject(eqOid), 'whileSubjectRemains', ctx.controller),
          ]);
          const germ = spawnSpecToken(
            current,
            ctx.controller,
            { power: 0, toughness: 0, colors: ['B'], subtypes: ['Phyrexian', 'Germ'], keywords: [] },
            0,
            false,
          );
          return germ.oid !== undefined ? attachEquipmentByEffect(germ.trace, eqOid, germ.oid) : germ.trace;
        }
        case 'damageEachOpponentAndCreateToken': {
          current = applyDamage(current, [
            mkDamage(
              current.state,
              ctx.sourceOid,
              ctx.controller,
              { kind: 'player', player: opp },
              effect.amount ?? 2,
            ),
          ]);
          if (effect.token !== undefined) {
            current = spawnSpecToken(current, ctx.controller, effect.token, 0, false).trace;
          }
          return current;
        }
        case 'bezaCatchup': {
          const yourLands = current.state.battlefield.filter(
            (o) => controllerOf(current.state, o) === ctx.controller && hasCardType(current.state, o, 'land'),
          ).length;
          const oppLands = current.state.battlefield.filter(
            (o) => controllerOf(current.state, o) === opp && hasCardType(current.state, o, 'land'),
          ).length;
          if (oppLands > yourLands) {
            current = createToken(current, ctx.controller, STANDARD_TREASURE_TOKEN);
          }
          if (playerOf(current.state, opp).life > playerOf(current.state, ctx.controller).life) {
            current = gainLife(current, ctx.controller, 4, false);
          }
          const yourCreatures = current.state.battlefield.filter(
            (o) => controllerOf(current.state, o) === ctx.controller && isCreatureObject(current.state, o),
          ).length;
          const oppCreatures = current.state.battlefield.filter(
            (o) => controllerOf(current.state, o) === opp && isCreatureObject(current.state, o),
          ).length;
          if (oppCreatures > yourCreatures) {
            for (let i = 0; i < 2; i += 1) {
              current = spawnSpecToken(
                current,
                ctx.controller,
                { power: 1, toughness: 1, colors: ['U'], subtypes: ['Fish'], keywords: [] },
                0,
                false,
              ).trace;
            }
          }
          if (
            playerOf(current.state, opp).hand.length > playerOf(current.state, ctx.controller).hand.length
          ) {
            current = drawCards(current, ctx.controller, 1);
          }
          return current;
        }
        case 'convergeTwoFractalsAndLife': {
          const colors = evaluateDynamicCount(
            current.state,
            ctx.controller,
            ctx.sourceOid,
            'colorsOfManaSpent',
            ctx,
          );
          for (let i = 0; i < 2; i += 1) {
            const f = spawnSpecToken(
              current,
              ctx.controller,
              { power: 0, toughness: 0, colors: ['G', 'U'], subtypes: ['Fractal'], keywords: [] },
              0,
              false,
            );
            current = f.trace;
            if (colors > 0 && f.oid !== undefined)
              current = placeCounters(current, f.oid, 'plusOnePlusOne', colors);
          }
          if (colors > 0) current = gainLife(current, ctx.controller, colors, false);
          return current;
        }
        case 'dragTheCanal': {
          current = spawnSpecToken(
            current,
            ctx.controller,
            { power: 2, toughness: 2, colors: ['W', 'U'], subtypes: ['Detective'], keywords: [] },
            0,
            false,
          ).trace;
          if (creaturesDiedCountThisTurn(current.state) > 0) {
            current = gainLife(current, ctx.controller, 2, false);
            current = createToken(current, ctx.controller, STANDARD_CLUE_TOKEN);
          }
          return current;
        }
        case 'gnawingCrescendo': {
          return appendContinuousEffects(current, [
            mkPtModEffect(
              ctx.sourceOid,
              objectFilter({ cardTypes: ['creature'], controller: ctx.controller }),
              'endOfTurn',
              2,
              0,
            ),
          ]);
        }
        case 'destroyCreatureExileInsteadCreateToken': {
          if (
            ctx.triggeringCreature !== undefined &&
            tryObject(current.state, ctx.triggeringCreature)?.zone === 'battlefield'
          ) {
            current = moveObject(current, ctx.triggeringCreature, 'exile');
          }
          if (effect.token !== undefined) {
            current = spawnSpecToken(current, ctx.controller, effect.token, 0, false).trace;
          }
          return current;
        }
        case 'tapTargetCreatureAndCreateToken': {
          if (tryObject(current.state, ctx.sourceOid)?.zone === 'battlefield') {
            current = tapObject(current, ctx.sourceOid);
          }
          if (effect.token !== undefined) {
            current = spawnSpecToken(current, ctx.controller, effect.token, 0, false).trace;
          }
          return current;
        }
      }
    },
  },

  tokenKeywordAction: {
    recheck: 'untargeted',
    apply: (effect, ctx) => {
      let current = ctx.trace;
      if (effect.onlyIfCreatureDiedThisTurn === true && creaturesDiedCountThisTurn(current.state) === 0) {
        return current;
      }
      if (effect.millFirst !== undefined) {
        const targetPlayer = ctx.target?.kind === 'player' ? ctx.target.player : opponentOf(ctx.controller);
        current = millCards(current, targetPlayer, effect.millFirst);
      }
      const n =
        typeof effect.count === 'number'
          ? effect.count
          : effect.count === 'chosenX'
            ? Math.max(0, ctx.x ?? 0)
            : effect.count === 'equipmentAttached'
              ? current.state.battlefield.filter(
                  (oid) => getObject(current.state, oid).attachedTo === ctx.sourceOid,
                ).length
              : effect.count === 'instantSorceryInGy'
                ? current.state.players[
                    ctx.target?.kind === 'player' ? ctx.target.player : opponentOf(ctx.controller)
                  ].graveyard.filter((oid) => {
                    const obj = tryObject(current.state, oid);
                    return obj !== undefined && (obj.card.kind === 'instant' || obj.card.kind === 'sorcery');
                  }).length
                : effect.count === 'creaturesInGy'
                  ? current.state.players[ctx.controller].graveyard.filter((oid) => {
                      const obj = tryObject(current.state, oid);
                      return obj !== undefined && obj.card.kind === 'creature';
                    }).length
                  : Math.max(0, ctx.triggeringDamageAmount ?? 1);

      if (n <= 0) return current;

      switch (effect.action) {
        case 'investigate':
          for (let i = 0; i < n; i += 1) {
            current = createToken(current, ctx.controller, STANDARD_CLUE_TOKEN);
          }
          return current;
        case 'populate': {
          const tokenCreature = current.state.battlefield.find(
            (oid) =>
              controllerOf(current.state, oid) === ctx.controller &&
              getObject(current.state, oid).token &&
              isCreatureObject(current.state, oid),
          );
          if (tokenCreature === undefined) return current;
          const baseCard = copiableValuesOf(current.state, tokenCreature);
          for (let i = 0; i < n; i += 1) {
            const created = createCopiedWithOid(current, ctx.controller, baseCard);
            current = created.trace;
            if (created.oid === undefined) continue;
            if (effect.tappedAndAttacking === true) {
              current = tapObject(current, created.oid);
              current = addAttackingTokenToCombat(current, created.oid, opponentOf(ctx.controller));
            }
            if (effect.gainHaste === true) {
              current = appendContinuousEffects(current, [
                mkAbilityEffect(ctx.sourceOid, onlyObject(created.oid), 'endOfTurn', {
                  addKeywords: ['haste'],
                }),
              ]);
            }
            if (effect.sacrificeAtEndStep === true) {
              current = scheduleDepartureHelper(
                current,
                ctx,
                ctx.controller,
                created.oid,
                'sacrifice',
                'nextEndStep',
              );
            }
          }
          return current;
        }
        case 'amass': {
          const sub = effect.amassSubtype ?? 'Orc';
          let army = current.state.battlefield.find(
            (oid) =>
              controllerOf(current.state, oid) === ctx.controller && hasSubtype(current.state, oid, 'Army'),
          );
          if (army === undefined) {
            const created = spawnSpecToken(
              current,
              ctx.controller,
              { power: 0, toughness: 0, colors: ['B'], subtypes: [sub, 'Army'], keywords: [] },
              0,
              false,
            );
            current = created.trace;
            army = created.oid;
          }
          return army !== undefined ? placeCounters(current, army, 'plusOnePlusOne', n) : current;
        }
        case 'incubate': {
          const incubator: ArtifactCard = {
            id: 'token-incubator-32b',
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
            costReduction: null,
            abilities: [
              {
                kind: 'activated',
                cost: { mana: mana({ generic: 2 }), tapSelf: false, sacrificeSelf: false },
                transformSelf: true,
                effects: [],
              },
            ],
            backFace: {
              kind: 'creature',
              name: 'Phyrexian',
              colors: [],
              supertypes: [],
              subtypes: ['Phyrexian'],
              artifact: true,
              power: 0,
              toughness: 0,
              keywords: [],
              effects: [],
              abilities: [],
              costReduction: null,
            },
          };
          const created = createCopiedWithOid(current, ctx.controller, incubator);
          return created.oid !== undefined
            ? placeCounters(created.trace, created.oid, 'plusOnePlusOne', n)
            : created.trace;
        }
        case 'mobilize': {
          for (let i = 0; i < n; i += 1) {
            const created = spawnSpecToken(
              current,
              ctx.controller,
              {
                power: 1,
                toughness: 1,
                colors: ['R'],
                subtypes: ['Warrior'],
                keywords: [],
                tappedAndAttacking: true,
              },
              0,
              true,
            );
            if (created.oid !== undefined) {
              current = addAttackingTokenToCombat(created.trace, created.oid, opponentOf(ctx.controller));
              current = scheduleDepartureHelper(
                current,
                ctx,
                ctx.controller,
                created.oid,
                'sacrifice',
                'nextEndStep',
              );
            } else {
              current = created.trace;
            }
          }
          return current;
        }
      }
    },
  },

  activatedCombatEvasion: {
    recheck: 'untargeted',
    apply: (effect, ctx) => {
      let current = ctx.trace;
      const subjectOid = ctx.target?.kind === 'permanent' ? ctx.target.oid : ctx.sourceOid;
      switch (effect.mode) {
        case 'cantBeBlockedByPowerOrLess':
        case 'cantBeBlockedThisTurn': {
          if (tryObject(current.state, subjectOid)?.zone !== 'battlefield') return current;
          return appendContinuousEffects(current, [
            mkAbilityEffect(ctx.sourceOid, onlyObject(subjectOid), 'endOfTurn', {
              addAbilities: [
                { kind: 'static', scope: 'self', subtype: null, modification: { kind: 'cantBeBlocked' } },
              ],
            }),
          ]);
        }
        case 'pumpAndCanAttackAsThoughNoDefender': {
          if (tryObject(current.state, ctx.sourceOid)?.zone !== 'battlefield') return current;
          return appendContinuousEffects(current, [
            mkPtModEffect(
              ctx.sourceOid,
              onlyObject(ctx.sourceOid),
              'endOfTurn',
              effect.power ?? 0,
              effect.toughness ?? 0,
            ),
            mkAbilityEffect(ctx.sourceOid, onlyObject(ctx.sourceOid), 'endOfTurn', {
              removeKeywordAbilities: [{ kind: 'defender' }],
            }),
          ]);
        }
        case 'loseDefenderAndBecomeSubtype': {
          if (tryObject(current.state, ctx.sourceOid)?.zone !== 'battlefield') return current;
          return appendContinuousEffects(current, [
            mkTypeEffect(ctx.sourceOid, onlyObject(ctx.sourceOid), 'endOfTurn', {
              addSubtypes: [effect.subtype ?? 'Human'],
              removeAllSubtypes: true,
            }),
            mkAbilityEffect(ctx.sourceOid, onlyObject(ctx.sourceOid), 'endOfTurn', {
              removeKeywordAbilities: [{ kind: 'defender' }],
            }),
          ]);
        }
        case 'creaturesWithMvXCantAttackOrBlock': {
          const x = Math.max(0, ctx.x ?? 0);
          for (const oid of current.state.battlefield) {
            if (!isCreatureObject(current.state, oid)) continue;
            if (cardManaValue(getObject(current.state, oid).card) !== x) continue;
            current = appendContinuousEffects(current, [
              mkAbilityEffect(ctx.sourceOid, onlyObject(oid), 'endOfTurn', {
                addAbilities: [
                  { kind: 'static', scope: 'self', subtype: null, modification: { kind: 'cantAttack' } },
                  { kind: 'static', scope: 'self', subtype: null, modification: { kind: 'cantBlock' } },
                ],
              }),
            ]);
          }
          return current;
        }
        case 'creaturesTargetPlayerControlsAttackIfAble': {
          const targetPlayer = ctx.target?.kind === 'player' ? ctx.target.player : opponentOf(ctx.controller);
          return appendContinuousEffects(current, [
            mkAbilityEffect(
              ctx.sourceOid,
              objectFilter({ cardTypes: ['creature'], controller: targetPlayer }),
              'endOfTurn',
              {
                addAbilities: [
                  {
                    kind: 'static',
                    scope: 'self',
                    subtype: null,
                    modification: { kind: 'attacksEachCombatIfAble' },
                  },
                ],
              },
            ),
          ]);
        }
        case 'loseKeywordUntilEot': {
          if (tryObject(current.state, ctx.sourceOid)?.zone !== 'battlefield') return current;
          const kw = effect.keyword ?? 'trample';
          return appendContinuousEffects(current, [
            mkAbilityEffect(ctx.sourceOid, onlyObject(ctx.sourceOid), 'endOfTurn', {
              ...(KEYWORD_SET.has(kw) ? { removeKeywords: [kw as Keyword] } : {}),
            }),
          ]);
        }
        case 'goadAndDrawWhenAttacksOpponent': {
          if (ctx.target?.kind !== 'permanent') return current;
          const oid = ctx.target.oid;
          if (tryObject(current.state, oid)?.zone !== 'battlefield') return current;
          return appendContinuousEffects(current, [
            mkAbilityEffect(
              ctx.sourceOid,
              onlyObject(oid),
              { untilNextTurnOf: ctx.controller },
              {
                addAbilities: [
                  {
                    kind: 'static',
                    scope: 'self',
                    subtype: null,
                    modification: { kind: 'attacksEachCombatIfAble' },
                  },
                ],
              },
            ),
          ]);
        }
        case 'creaturesWithToughnessGtPowerCantBlock': {
          for (const oid of current.state.battlefield) {
            if (!isCreatureObject(current.state, oid)) continue;
            if (toughnessOf(current.state, oid) <= powerOf(current.state, oid)) continue;
            current = appendContinuousEffects(current, [
              mkAbilityEffect(ctx.sourceOid, onlyObject(oid), 'endOfTurn', {
                addAbilities: [
                  { kind: 'static', scope: 'self', subtype: null, modification: { kind: 'cantBlock' } },
                ],
              }),
            ]);
          }
          return current;
        }
        case 'mustBlockSourceIfAble':
          return current;
        case 'gainLandwalkUntilEot': {
          if (tryObject(current.state, subjectOid)?.zone !== 'battlefield') return current;
          const opp = opponentOf(ctx.controller);
          const lt = effect.landType ?? preferredBasicLandType(current.state, opp);
          const oppHasLand = current.state.battlefield.some(
            (oid) => controllerOf(current.state, oid) === opp && hasSubtype(current.state, oid, lt),
          );
          if (!oppHasLand) return current;
          return appendContinuousEffects(current, [
            mkAbilityEffect(ctx.sourceOid, onlyObject(subjectOid), 'endOfTurn', {
              addAbilities: [
                { kind: 'static', scope: 'self', subtype: null, modification: { kind: 'cantBeBlocked' } },
              ],
            }),
          ]);
        }
        case 'tapTargetBlockingSource': {
          if (
            ctx.target?.kind === 'permanent' &&
            tryObject(current.state, ctx.target.oid)?.zone === 'battlefield'
          ) {
            return tapObject(current, ctx.target.oid);
          }
          return current;
        }
      }
    },
  },

  activatedDamageShield: {
    recheck: 'untargeted',
    apply: (effect, ctx) => {
      let current = ctx.trace;
      const amt = effect.amount === 'chosenX' ? Math.max(0, ctx.x ?? 0) : (effect.amount ?? 1);
      const targetOid = ctx.target?.kind === 'permanent' ? ctx.target.oid : undefined;
      switch (effect.mode) {
        case 'redirectNextDamageFromSelfToTarget':
        case 'redirectNextDamageFromTargetToSelf':
        case 'redirectNextDamageFromTargetToTarget':
        case 'redirectAllDamageFromTargetAttackerToSelf':
        case 'reflectNextCombatDamageFromAttackerToItself':
        case 'preventNextDamageFromChosenSourceGainLife': {
          const shieldedPermanent =
            effect.mode === 'redirectNextDamageFromSelfToTarget' ||
            effect.mode === 'reflectNextCombatDamageFromAttackerToItself'
              ? ctx.sourceOid
              : effect.mode === 'redirectNextDamageFromTargetToSelf' ||
                  effect.mode === 'redirectNextDamageFromTargetToTarget'
                ? (targetOid ?? null)
                : null;
          const shield: ReplacementEffect = {
            id: preventionEffectId(current.state.nextId),
            sourceOid: ctx.sourceOid,
            controller: ctx.controller,
            timestamp: current.state.nextId,
            duration: 'endOfTurn',
            selfReplacement: false,
            trigger: {
              kind: 'damage',
              toPlayer:
                effect.mode === 'redirectAllDamageFromTargetAttackerToSelf' ||
                effect.mode === 'preventNextDamageFromChosenSourceGainLife'
                  ? ctx.controller
                  : null,
              toPermanent: shieldedPermanent,
              toController: null,
              toPermanentCardType: null,
              fromSource:
                effect.mode === 'redirectAllDamageFromTargetAttackerToSelf' ||
                effect.mode === 'reflectNextCombatDamageFromAttackerToItself'
                  ? (targetOid ?? null)
                  : null,
              fromSpellSource: null,
              combatOnly: effect.mode === 'reflectNextCombatDamageFromAttackerToItself',
            },
            modification: {
              kind: 'preventDamage',
              amount:
                effect.mode === 'redirectAllDamageFromTargetAttackerToSelf' ||
                effect.mode === 'reflectNextCombatDamageFromAttackerToItself' ||
                effect.mode === 'preventNextDamageFromChosenSourceGainLife'
                  ? 'all'
                  : amt,
            },
          };
          return withState(current, {
            ...current.state,
            replacements: [...current.state.replacements, shield],
            nextId: current.state.nextId + 1,
          });
        }
        case 'preventNextDamageToTargetAndTapFreezing': {
          if (targetOid === undefined || tryObject(current.state, targetOid)?.zone !== 'battlefield') {
            return current;
          }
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
              toPermanent: targetOid,
              toController: null,
              toPermanentCardType: null,
              fromSource: null,
              fromSpellSource: null,
              combatOnly: false,
            },
            modification: { kind: 'preventDamage', amount: amt },
          };
          current = withState(current, {
            ...current.state,
            replacements: [...current.state.replacements, shield],
            nextId: current.state.nextId + 1,
          });
          current = tapObject(current, targetOid);
          const obj = getObject(current.state, targetOid);
          return withState(current, {
            ...current.state,
            objects: { ...current.state.objects, [targetOid]: { ...obj, skipsUntapOf: ctx.controller } },
          });
        }
        case 'preventAllCombatDamageToAndByTarget': {
          if (targetOid === undefined || tryObject(current.state, targetOid)?.zone !== 'battlefield') {
            return current;
          }
          const shieldTo: ReplacementEffect = {
            id: preventionEffectId(current.state.nextId),
            sourceOid: ctx.sourceOid,
            controller: ctx.controller,
            timestamp: current.state.nextId,
            duration: 'endOfTurn',
            selfReplacement: false,
            trigger: {
              kind: 'damage',
              toPlayer: null,
              toPermanent: targetOid,
              toController: null,
              toPermanentCardType: null,
              fromSource: null,
              fromSpellSource: null,
              combatOnly: true,
            },
            modification: { kind: 'preventDamage', amount: 'all' },
          };
          const shieldBy: ReplacementEffect = {
            id: preventionEffectId(current.state.nextId + 1),
            sourceOid: ctx.sourceOid,
            controller: ctx.controller,
            timestamp: current.state.nextId + 1,
            duration: 'endOfTurn',
            selfReplacement: false,
            trigger: {
              kind: 'damage',
              toPlayer: null,
              toPermanent: null,
              toController: null,
              toPermanentCardType: null,
              fromSource: targetOid,
              fromSpellSource: null,
              combatOnly: true,
            },
            modification: { kind: 'preventDamage', amount: 'all' },
          };
          return withState(current, {
            ...current.state,
            replacements: [...current.state.replacements, shieldTo, shieldBy],
            nextId: current.state.nextId + 2,
          });
        }
        case 'doubleDamageToOpponentsThisTurn': {
          const doubler: ReplacementEffect = {
            id: preventionEffectId(current.state.nextId),
            sourceOid: ctx.sourceOid,
            controller: ctx.controller,
            timestamp: current.state.nextId,
            duration: 'endOfTurn',
            selfReplacement: false,
            trigger: {
              kind: 'damage',
              toPlayer: opponentOf(ctx.controller),
              toPermanent: null,
              toController: null,
              toPermanentCardType: null,
              fromSource: null,
              fromSpellSource: null,
              combatOnly: false,
            },
            modification: { kind: 'multiplyDamage', factor: 2 },
          };
          return withState(current, {
            ...current.state,
            replacements: [...current.state.replacements, doubler],
            nextId: current.state.nextId + 1,
          });
        }
      }
    },
  },

  activatedDynamicPumpOrBurn: {
    recheck: 'untargeted',
    apply: (effect, ctx) => {
      let current = ctx.trace;
      const opp = opponentOf(ctx.controller);
      const countVal = (): number => {
        switch (effect.countSource) {
          case 'cardsInHand':
            return current.state.players[ctx.controller].hand.length;
          case 'permanentCardsInGy':
            return current.state.players[ctx.controller].graveyard.filter((oid) => {
              const obj = tryObject(current.state, oid);
              return obj !== undefined && obj.card.kind !== 'instant' && obj.card.kind !== 'sorcery';
            }).length;
          case 'sacrificedPower':
            return Math.max(0, ctx.referentPower ?? 0);
          case 'attackingCreatures':
            return current.state.combat?.attacks.length ?? 0;
          case 'sourcePower':
            return tryObject(current.state, ctx.sourceOid)?.zone === 'battlefield' &&
              isCreatureObject(current.state, ctx.sourceOid)
              ? Math.max(0, powerOf(current.state, ctx.sourceOid))
              : Math.max(0, ctx.referentPower ?? 0);
          case 'creaturesWithDefenderYouControl':
            return current.state.battlefield.filter(
              (oid) =>
                controllerOf(current.state, oid) === ctx.controller &&
                isCreatureObject(current.state, oid) &&
                characteristicsOf(current.state, oid).keywordAbilities.some((ka) => ka.kind === 'defender'),
            ).length;
          case 'shrinesYouControl':
            return current.state.battlefield.filter(
              (oid) =>
                controllerOf(current.state, oid) === ctx.controller &&
                hasSubtype(current.state, oid, 'Shrine'),
            ).length;
          default:
            return Math.max(0, ctx.x ?? 0);
        }
      };

      switch (effect.mode) {
        case 'doubleSelfPt':
        case 'doubleSelfPower': {
          if (tryObject(current.state, ctx.sourceOid)?.zone !== 'battlefield') return current;
          const p = Math.max(0, powerOf(current.state, ctx.sourceOid));
          const t =
            effect.mode === 'doubleSelfPt' ? Math.max(0, toughnessOf(current.state, ctx.sourceOid)) : 0;
          return appendContinuousEffects(current, [
            mkPtModEffect(ctx.sourceOid, onlyObject(ctx.sourceOid), 'endOfTurn', p, t),
          ]);
        }
        case 'switchAllCreaturesPt':
          return appendContinuousEffects(current, [
            (id, timestamp) => ({
              id,
              timestamp,
              kind: 'ptSwitch',
              layer: '7e',
              duration: 'endOfTurn',
              sourceOid: ctx.sourceOid,
              affects: objectFilter({ cardTypes: ['creature'] }),
              enabledWhile: null,
            }),
          ]);
        case 'pumpSelfPerCount': {
          if (tryObject(current.state, ctx.sourceOid)?.zone !== 'battlefield') return current;
          const n = countVal();
          return appendContinuousEffects(current, [
            mkPtModEffect(
              ctx.sourceOid,
              onlyObject(ctx.sourceOid),
              'endOfTurn',
              n * (effect.power ?? 1),
              n * (effect.toughness ?? 0),
            ),
          ]);
        }
        case 'pumpAttackingPerCount': {
          const n = countVal();
          const attacks = current.state.combat?.attacks ?? [];
          for (const a of attacks) {
            if (effect.youControlOnly === true && controllerOf(current.state, a.oid) !== ctx.controller)
              continue;
            current = appendContinuousEffects(current, [
              mkPtModEffect(
                ctx.sourceOid,
                onlyObject(a.oid),
                'endOfTurn',
                n * (effect.power ?? 1),
                n * (effect.toughness ?? 0),
              ),
            ]);
          }
          return current;
        }
        case 'pumpSubtypeUntilEot': {
          const sub = effect.subtype ?? 'Dragon';
          const candidates =
            effect.attackingOnly === true
              ? (current.state.combat?.attacks.map((a) => a.oid) ?? [])
              : [...current.state.battlefield];
          for (const oid of candidates) {
            if (!isCreatureObject(current.state, oid) || !hasSubtype(current.state, oid, sub)) continue;
            if (effect.youControlOnly === true && controllerOf(current.state, oid) !== ctx.controller)
              continue;
            current = appendContinuousEffects(current, [
              mkPtModEffect(
                ctx.sourceOid,
                onlyObject(oid),
                'endOfTurn',
                effect.power ?? 1,
                effect.toughness ?? 1,
              ),
            ]);
          }
          return current;
        }
        case 'dealDamageEqualToSourcePower':
        case 'dealDamageEqualToSacrificedPower':
        case 'dealDamagePerRevealedColorInHand':
        case 'dealDamagePerSubtype': {
          const dmg =
            effect.mode === 'dealDamageEqualToSourcePower'
              ? Math.max(0, ctx.referentPower ?? countVal())
              : effect.mode === 'dealDamageEqualToSacrificedPower'
                ? Math.max(0, ctx.referentPower ?? 0)
                : effect.mode === 'dealDamagePerSubtype'
                  ? current.state.battlefield.filter(
                      (oid) =>
                        controllerOf(current.state, oid) === ctx.controller &&
                        hasSubtype(current.state, oid, effect.subtype ?? 'Shrine'),
                    ).length
                  : current.state.players[ctx.controller].hand.filter((oid) => {
                      const obj = tryObject(current.state, oid);
                      return obj !== undefined && obj.card.colors.includes(effect.color ?? 'R');
                    }).length;
          if (dmg <= 0 || ctx.target === null) return current;
          if (ctx.target.kind === 'permanent') {
            return applyDamage(current, [
              mkDamage(
                current.state,
                ctx.sourceOid,
                ctx.controller,
                { kind: 'permanent', oid: ctx.target.oid },
                dmg,
              ),
            ]);
          }
          if (ctx.target.kind === 'player') {
            return applyDamage(current, [
              mkDamage(
                current.state,
                ctx.sourceOid,
                ctx.controller,
                { kind: 'player', player: ctx.target.player },
                dmg,
              ),
            ]);
          }
          return current;
        }
        case 'eachOpponentLosesLifePerCount': {
          const n = countVal();
          return n > 0 ? loseLife(current, opp, n) : current;
        }
        case 'sacrificedColorConditionalDamageOrDraw': {
          const sacObj =
            ctx.paidSacrificeGraveyardCard !== undefined
              ? tryObject(current.state, ctx.paidSacrificeGraveyardCard.oid)
              : undefined;
          const colors = sacObj?.card.colors ?? [];
          if (colors.includes('R') && ctx.target !== null) {
            const recipient: DamageInstance['recipient'] | null =
              ctx.target.kind === 'permanent'
                ? { kind: 'permanent', oid: ctx.target.oid }
                : ctx.target.kind === 'player'
                  ? { kind: 'player', player: ctx.target.player }
                  : null;
            if (recipient !== null) {
              current = applyDamage(current, [
                mkDamage(current.state, ctx.sourceOid, ctx.controller, recipient, 2),
              ]);
            }
          }
          if (colors.includes('B')) {
            current = drawCards(current, ctx.controller, 1);
          }
          return current;
        }
        case 'randomDiscardConditionalDamage': {
          const dmg = effect.amount ?? 2;
          if (ctx.target === null) return current;
          const recipient: DamageInstance['recipient'] | null =
            ctx.target.kind === 'permanent'
              ? { kind: 'permanent', oid: ctx.target.oid }
              : ctx.target.kind === 'player'
                ? { kind: 'player', player: ctx.target.player }
                : null;
          if (recipient === null) return current;
          return applyDamage(current, [
            mkDamage(current.state, ctx.sourceOid, ctx.controller, recipient, dmg),
          ]);
        }
        case 'targetPlayerLosesLifeAndRevealsHand': {
          const targetPlayer = ctx.target?.kind === 'player' ? ctx.target.player : opp;
          return loseLife(current, targetPlayer, effect.amount ?? 1);
        }
        case 'exchangeOpponentLifeWithSelfToughness': {
          if (tryObject(current.state, ctx.sourceOid)?.zone !== 'battlefield') return current;
          const targetPlayer = ctx.target?.kind === 'player' ? ctx.target.player : opp;
          const oldLife = playerOf(current.state, targetPlayer).life;
          const oldTough = toughnessOf(current.state, ctx.sourceOid);
          if (oldTough < oldLife) {
            current = loseLife(current, targetPlayer, oldLife - oldTough);
          } else if (oldTough > oldLife) {
            current = gainLife(current, targetPlayer, oldTough - oldLife, false);
          }
          return appendContinuousEffects(current, [
            mkPtSetEffect(
              ctx.sourceOid,
              onlyObject(ctx.sourceOid),
              'whileSubjectRemains',
              powerOf(current.state, ctx.sourceOid),
              Math.max(0, oldLife),
            ),
          ]);
        }
        case 'targetDamagedBySelfLosesLife': {
          const targetPlayer = ctx.target?.kind === 'player' ? ctx.target.player : opp;
          return loseLife(current, targetPlayer, effect.amount ?? 1);
        }
        case 'pumpSelfOrCountersIfControlNames': {
          if (tryObject(current.state, ctx.sourceOid)?.zone !== 'battlefield') return current;
          const hasAll =
            effect.requiredNames !== undefined &&
            effect.requiredNames.every((name) =>
              current.state.battlefield.some(
                (oid) =>
                  controllerOf(current.state, oid) === ctx.controller &&
                  characteristicsOf(current.state, oid).name === name,
              ),
            );
          if (hasAll) {
            return placeCounters(current, ctx.sourceOid, 'plusOnePlusOne', 2);
          }
          return appendContinuousEffects(current, [
            mkPtModEffect(
              ctx.sourceOid,
              onlyObject(ctx.sourceOid),
              'endOfTurn',
              effect.power ?? 2,
              effect.toughness ?? 2,
            ),
          ]);
        }
        case 'pumpSelfAndSkipNextTurn': {
          if (tryObject(current.state, ctx.sourceOid)?.zone !== 'battlefield') return current;
          return appendContinuousEffects(current, [
            mkPtModEffect(
              ctx.sourceOid,
              onlyObject(ctx.sourceOid),
              'endOfTurn',
              effect.power ?? 3,
              effect.toughness ?? 3,
            ),
          ]);
        }
        case 'dealDamageAndGainLife': {
          if (ctx.target?.kind === 'permanent') {
            current = applyDamage(current, [
              mkDamage(
                current.state,
                ctx.sourceOid,
                ctx.controller,
                { kind: 'permanent', oid: ctx.target.oid },
                effect.amount ?? 2,
              ),
            ]);
          }
          return gainLife(current, ctx.controller, effect.altAmount ?? 2, false);
        }
      }
    },
  },

  activatedPermanentManipulation: {
    recheck: 'untargeted',
    apply: (effect, ctx) => {
      let current = ctx.trace;
      const targetOid = ctx.target?.kind === 'permanent' ? ctx.target.oid : undefined;
      switch (effect.mode) {
        case 'gainProtectionUntilEot': {
          const color = effect.color ?? preferredColorForPlayer(current.state, opponentOf(ctx.controller));
          if (targetOid === undefined || tryObject(current.state, targetOid)?.zone !== 'battlefield') {
            return current;
          }
          return appendContinuousEffects(current, [
            mkAbilityEffect(ctx.sourceOid, onlyObject(targetOid), 'endOfTurn', {
              addKeywordAbilities: [{ kind: 'protection', quality: { kind: 'color', color } }],
            }),
          ]);
        }
        case 'gainProtectionFromEverythingUntilNextTurn': {
          const rules = COLORS.map((color) => ({
            rule: 'playerProtectionFromColor' as const,
            sourceOid: ctx.sourceOid,
            player: ctx.controller,
            color,
          }));
          return withState(current, {
            ...current.state,
            turnPlayerRules: [...current.state.turnPlayerRules, ...rules],
          });
        }
        case 'becomeColorUntilEot': {
          if (targetOid === undefined || tryObject(current.state, targetOid)?.zone !== 'battlefield') {
            return current;
          }
          const color = effect.color ?? 'U';
          return appendContinuousEffects(current, [
            mkColorEffect(
              ctx.sourceOid,
              onlyObject(targetOid),
              'endOfTurn',
              effect.inAddition === true ? null : [color],
              effect.inAddition === true ? [color] : [],
            ),
          ]);
        }
        case 'becomeArtifactIndefinitely': {
          if (targetOid === undefined || tryObject(current.state, targetOid)?.zone !== 'battlefield') {
            return current;
          }
          return appendContinuousEffects(current, [
            mkTypeEffect(ctx.sourceOid, onlyObject(targetOid), 'whileSubjectRemains', {
              addTypes: ['artifact'],
            }),
          ]);
        }
        case 'becomeBasicLandTypeIndefinitely': {
          if (targetOid === undefined || tryObject(current.state, targetOid)?.zone !== 'battlefield') {
            return current;
          }
          return appendContinuousEffects(current, [
            mkTypeEffect(ctx.sourceOid, onlyObject(targetOid), 'whileSubjectRemains', {
              replaceLandTypesWithBasic: effect.basicLandType ?? 'Forest',
            }),
          ]);
        }
        case 'animateTargetLand':
        case 'animateTargetToken': {
          if (targetOid === undefined || tryObject(current.state, targetOid)?.zone !== 'battlefield') {
            return current;
          }
          const dur: EffectDuration = effect.untilEndOfTurn === true ? 'endOfTurn' : 'whileSubjectRemains';
          const split = splitGrantableKeywords(effect.keywords ?? []);
          return appendContinuousEffects(current, [
            mkTypeEffect(ctx.sourceOid, onlyObject(targetOid), dur, {
              addTypes: ['creature'],
              ...(effect.subtypes !== undefined ? { addSubtypes: [...effect.subtypes] } : {}),
            }),
            mkPtSetEffect(
              ctx.sourceOid,
              onlyObject(targetOid),
              dur,
              effect.power ?? 2,
              effect.toughness ?? 2,
            ),
            ...(split.addKeywords.length > 0 || split.addKeywordAbilities.length > 0
              ? [
                  mkAbilityEffect(ctx.sourceOid, onlyObject(targetOid), dur, {
                    addKeywords: split.addKeywords,
                    addKeywordAbilities: split.addKeywordAbilities,
                  }),
                ]
              : []),
          ]);
        }
        case 'attachTargetEquipmentToSelf': {
          if (
            targetOid !== undefined &&
            tryObject(current.state, targetOid)?.zone === 'battlefield' &&
            tryObject(current.state, ctx.sourceOid)?.zone === 'battlefield'
          ) {
            return attachEquipmentByEffect(current, targetOid, ctx.sourceOid);
          }
          return current;
        }
        case 'targetPlayerGainsControlOfTarget': {
          const permOid =
            targetOid ??
            (ctx.multiTarget?.find((t) => t.kind === 'permanent') as { oid: ObjectId } | undefined)?.oid;
          const newCtrl =
            ctx.target?.kind === 'player'
              ? ctx.target.player
              : ((ctx.multiTarget?.find((t) => t.kind === 'player') as { player: PlayerId } | undefined)
                  ?.player ?? ctx.controller);
          if (permOid === undefined || tryObject(current.state, permOid)?.zone !== 'battlefield') {
            return current;
          }
          return appendContinuousEffects(current, [
            mkControlEffect(ctx.sourceOid, onlyObject(permOid), 'whileSubjectRemains', newCtrl),
          ]);
        }
        case 'exchangeControlOfTwoTargets': {
          const perms = (ctx.multiTarget ?? [])
            .filter(
              (t): t is { readonly kind: 'permanent'; readonly oid: ObjectId } => t.kind === 'permanent',
            )
            .map((t) => t.oid);
          if (perms.length < 2) return current;
          const [a, b] = [perms[0]!, perms[1]!];
          if (
            tryObject(current.state, a)?.zone !== 'battlefield' ||
            tryObject(current.state, b)?.zone !== 'battlefield'
          ) {
            return current;
          }
          const ctrlA = controllerOf(current.state, a);
          const ctrlB = controllerOf(current.state, b);
          return appendContinuousEffects(current, [
            mkControlEffect(ctx.sourceOid, onlyObject(a), 'whileSubjectRemains', ctrlB),
            mkControlEffect(ctx.sourceOid, onlyObject(b), 'whileSubjectRemains', ctrlA),
          ]);
        }
        case 'gainControlWhileEnchanted': {
          if (targetOid === undefined || tryObject(current.state, targetOid)?.zone !== 'battlefield') {
            return current;
          }
          const isEnchanted = current.state.battlefield.some(
            (oid) =>
              getObject(current.state, oid).attachedTo === targetOid &&
              hasSubtype(current.state, oid, 'Aura'),
          );
          if (!isEnchanted) return current;
          return appendContinuousEffects(current, [
            mkControlEffect(ctx.sourceOid, onlyObject(targetOid), 'whileSubjectRemains', ctx.controller),
          ]);
        }
        case 'tapUnlessPaysLife': {
          if (targetOid === undefined || tryObject(current.state, targetOid)?.zone !== 'battlefield') {
            return current;
          }
          return tapObject(current, targetOid);
        }
        case 'tapFreezeWhileSourceTapped': {
          if (targetOid === undefined || tryObject(current.state, targetOid)?.zone !== 'battlefield') {
            return current;
          }
          current = tapObject(current, targetOid);
          const obj = getObject(current.state, targetOid);
          return withState(current, {
            ...current.state,
            objects: {
              ...current.state.objects,
              [targetOid]: { ...obj, skipsUntapOf: controllerOf(current.state, targetOid) },
            },
          });
        }
        case 'buffWhileSourceTapped': {
          if (targetOid === undefined || tryObject(current.state, targetOid)?.zone !== 'battlefield') {
            return current;
          }
          return appendContinuousEffects(current, [
            mkPtModEffect(
              ctx.sourceOid,
              onlyObject(targetOid),
              'whileSourceRemainsTapped',
              effect.power ?? 2,
              effect.toughness ?? 2,
            ),
          ]);
        }
        case 'destroyAllWithSameMvAsSacrificed': {
          const mv = ctx.referentManaValue ?? 0;
          for (const oid of [...current.state.battlefield]) {
            if (
              isCreatureObject(current.state, oid) &&
              cardManaValue(getObject(current.state, oid).card) === mv
            ) {
              current = destroyPermanent(current, oid, 'destroyEffect');
            }
          }
          return current;
        }
        case 'putCounterOnTargetAndGrantAbility': {
          if (targetOid === undefined || tryObject(current.state, targetOid)?.zone !== 'battlefield') {
            return current;
          }
          if (effect.counter !== undefined) {
            current = placeCounters(current, targetOid, effect.counter, 1);
          }
          return current;
        }
        case 'removeCounterFromTarget': {
          if (targetOid === undefined || tryObject(current.state, targetOid)?.zone !== 'battlefield') {
            return current;
          }
          return removeCounters(current, targetOid, effect.counter ?? 'minusOneMinusOne', 1).trace;
        }
        case 'putSelfFaceDown': {
          const src = tryObject(current.state, ctx.sourceOid);
          if (src === undefined || src.zone !== 'battlefield') return current;
          return withState(current, {
            ...current.state,
            objects: { ...current.state.objects, [ctx.sourceOid]: { ...src, faceDown: true } },
          });
        }
        case 'regenerateAndPutMinusOneCounter': {
          const src = tryObject(current.state, ctx.sourceOid);
          if (src === undefined || src.zone !== 'battlefield') return current;
          return createRegenerationShield(current, ctx.sourceOid, ctx.controller);
        }
        case 'returnSelfAndTargetGySubtypeToHand': {
          if (tryObject(current.state, ctx.sourceOid)?.zone === 'battlefield') {
            current = moveObject(current, ctx.sourceOid, 'hand');
          }
          if (ctx.target?.kind === 'card' && tryObject(current.state, ctx.target.oid)?.zone === 'graveyard') {
            current = moveObject(current, ctx.target.oid, 'hand');
          }
          return current;
        }
        case 'returnToBattlefieldWhenDiesThisTurn':
          return current;
        case 'flickerTargetTapped': {
          if (targetOid === undefined || tryObject(current.state, targetOid)?.zone !== 'battlefield') {
            return current;
          }
          current = moveObject(current, targetOid, 'exile');
          current = moveObject(current, targetOid, 'battlefield');
          if (tryObject(current.state, targetOid)?.zone === 'battlefield') {
            current = tapObject(current, targetOid);
          }
          return current;
        }
        case 'putOnTopOfLibrary': {
          if (targetOid === undefined || tryObject(current.state, targetOid)?.zone !== 'battlefield') {
            return current;
          }
          return putOnLibrary(current, targetOid, 'top');
        }
        case 'returnTargetLandYouControlToHand': {
          const landOid = current.state.battlefield.find(
            (oid) =>
              controllerOf(current.state, oid) === ctx.controller &&
              hasCardType(current.state, oid, 'land') &&
              getObject(current.state, oid).tapped,
          );
          if (landOid !== undefined) current = moveObject(current, landOid, 'hand');
          return current;
        }
        case 'coinFlipBounceOrSacrifice': {
          if (tryObject(current.state, ctx.sourceOid)?.zone !== 'battlefield') return current;
          const win = (current.state.nextId + current.state.turn.number) % 2 === 0;
          return win
            ? moveObject(current, ctx.sourceOid, 'hand')
            : sacrificePermanent(current, ctx.sourceOid, ctx.controller);
        }
        case 'arcumDagsson': {
          if (targetOid === undefined || tryObject(current.state, targetOid)?.zone !== 'battlefield') {
            return current;
          }
          const owner = controllerOf(current.state, targetOid);
          current = sacrificePermanent(current, targetOid, owner);
          const lib = current.state.players[owner].library;
          const found = lib.find((oid) => {
            const obj = tryObject(current.state, oid);
            if (obj === undefined) return false;
            const types = printedCardTypes(obj.card);
            return types.includes('artifact') && !types.includes('creature');
          });
          if (found !== undefined) {
            current = moveObject(current, found, 'battlefield');
          }
          return shuffleLibrary(current, owner);
        }
        case 'untapTargetPermanent': {
          if (targetOid !== undefined && tryObject(current.state, targetOid)?.zone === 'battlefield') {
            return untapObject(current, targetOid);
          }
          return current;
        }
        case 'regenerateTarget': {
          if (targetOid === undefined || tryObject(current.state, targetOid)?.zone !== 'battlefield') {
            return current;
          }
          return createRegenerationShield(current, targetOid, controllerOf(current.state, targetOid));
        }
        case 'putLoyaltyCounterOnPlaneswalker': {
          if (targetOid !== undefined && tryObject(current.state, targetOid)?.zone === 'battlefield') {
            return placeCounters(current, targetOid, 'loyalty', 1);
          }
          return current;
        }
        case 'destroyAllExceptSelfNoRegen': {
          for (const oid of [...current.state.battlefield]) {
            if (oid !== ctx.sourceOid && isCreatureObject(current.state, oid)) {
              current = destroyPermanent(current, oid, 'destroyEffect', true);
            }
          }
          return current;
        }
      }
    },
  },

  activatedCardZoneAction: {
    recheck: 'untargeted',
    apply: (effect, ctx) => {
      let current = ctx.trace;
      const opp = opponentOf(ctx.controller);
      switch (effect.mode) {
        case 'putCardFromHandOntoBattlefield': {
          const candidates = putCardFromHandOntoBattlefieldCandidates(
            current.state,
            ctx.controller,
            effect.cardFilter,
            effect.mvEqualsX === true,
            ctx.x ?? null,
          );
          if (candidates.length === 0) return current;
          throw new Error(
            'activatedCardZoneAction(putCardFromHandOntoBattlefield) with candidates must pause before apply',
          );
        }
        case 'lookTopMayExile': {
          const top = current.state.players[ctx.controller].library[0];
          if (top !== undefined) current = moveObject(current, top, 'exile');
          return current;
        }
        case 'targetOpponentExilesTopMayPlayThisTurn': {
          const targetPlayer = ctx.target?.kind === 'player' ? ctx.target.player : opp;
          const top = current.state.players[targetPlayer].library[0];
          if (top !== undefined) {
            current = moveObject(current, top, 'exile');
            current = grantExileCastsThisTurn(current, ctx.controller, [top]);
          }
          return current;
        }
        case 'lookTopOfTargetPlayerLibrary': {
          const targetPlayer = ctx.target?.kind === 'player' ? ctx.target.player : opp;
          const top = current.state.players[targetPlayer].library[0];
          if (effect.exileOne === true && top !== undefined) {
            current = moveObject(current, top, 'exile');
          }
          return current;
        }
        case 'lookTopRevealMatchingToHandRestBottom': {
          const n = effect.count ?? 3;
          const lib = current.state.players[ctx.controller].library;
          const topN = lib.slice(0, n);
          let picked: ObjectId | undefined;
          for (const oid of topN) {
            const obj = tryObject(current.state, oid);
            if (obj === undefined) continue;
            if (effect.snowOnly === true && !obj.card.supertypes.includes('snow')) continue;
            if (effect.cardFilter?.cardTypes !== undefined) {
              const types = printedCardTypes(obj.card);
              if (!effect.cardFilter.cardTypes.some((t) => types.includes(t))) continue;
            }
            if (
              effect.cardFilter?.maxManaValue !== undefined &&
              cardManaValue(obj.card) > effect.cardFilter.maxManaValue
            ) {
              continue;
            }
            picked = oid;
            break;
          }
          if (picked !== undefined) {
            current = moveObject(current, picked, effect.toBattlefield === true ? 'battlefield' : 'hand');
          }
          for (const oid of topN) {
            if (oid !== picked && tryObject(current.state, oid)?.zone === 'library') {
              current = putOnLibrary(current, oid, 'bottom');
            }
          }
          return current;
        }
        case 'lookTopXPutBackAnyOrder':
          return current;
        case 'revealUntilBasicLandToHandRestGy': {
          const lib = [...current.state.players[ctx.controller].library];
          for (const oid of lib) {
            const obj = tryObject(current.state, oid);
            if (obj === undefined) continue;
            if (obj.card.kind === 'land' && obj.card.supertypes.includes('basic')) {
              current = moveObject(current, oid, 'hand');
              break;
            }
            current = moveObject(current, oid, 'graveyard');
          }
          return current;
        }
        case 'millOneLandToHandLessonGainLife': {
          const top = current.state.players[ctx.controller].library[0];
          if (top === undefined) return current;
          current = millCards(current, ctx.controller, 1);
          const obj = tryObject(current.state, top);
          if (obj !== undefined && obj.card.kind === 'land') {
            current = moveObject(current, top, 'hand');
          }
          if (obj !== undefined && obj.card.subtypes.includes('Lesson')) {
            current = gainLife(current, ctx.controller, 2, false);
          }
          return current;
        }
        case 'returnSelfFromGraveyard': {
          if (tryObject(current.state, ctx.sourceOid)?.zone !== 'graveyard') return current;
          if (effect.destination === 'hand') {
            return moveObject(current, ctx.sourceOid, 'hand');
          }
          current = moveObject(current, ctx.sourceOid, 'battlefield');
          if (tryObject(current.state, ctx.sourceOid)?.zone === 'battlefield') {
            if (effect.tapped === true) current = tapObject(current, ctx.sourceOid);
            if (effect.plusOneCounters !== undefined) {
              current = placeCounters(current, ctx.sourceOid, 'plusOnePlusOne', effect.plusOneCounters);
            }
            if (effect.finalityCounter === true) {
              current = placeCounters(current, ctx.sourceOid, 'finality', 1);
            }
          }
          return current;
        }
        case 'returnRandomSubtypeFromGyToBattlefield': {
          const sub = effect.subtype ?? 'Zombie';
          const matches = current.state.players[ctx.controller].graveyard.filter((oid) => {
            const obj = tryObject(current.state, oid);
            return obj !== undefined && obj.card.kind === 'creature' && obj.card.subtypes.includes(sub);
          });
          if (matches.length > 0) {
            current = moveObject(current, matches[0]!, 'battlefield');
          }
          return current;
        }
        case 'returnTargetExiledFlashbackToHand': {
          if (ctx.target?.kind === 'card' && tryObject(current.state, ctx.target.oid)?.zone === 'exile') {
            current = moveObject(current, ctx.target.oid, 'hand');
          }
          return current;
        }
        case 'returnGyPermanentsPutThereThisTurn': {
          for (const oid of [...current.state.players[ctx.controller].graveyard]) {
            const obj = tryObject(current.state, oid);
            if (obj === undefined) continue;
            const types = printedCardTypes(obj.card);
            if (
              types.includes('artifact') ||
              types.includes('creature') ||
              types.includes('enchantment') ||
              types.includes('land')
            ) {
              current = moveObject(current, oid, 'battlefield');
              if (tryObject(current.state, oid)?.zone === 'battlefield') {
                current = tapObject(current, oid);
              }
            }
          }
          return current;
        }
        case 'returnOpponentGyCardsAndBonus': {
          const gy = current.state.players[opp].graveyard;
          const n = effect.count ?? 2;
          if (gy.length < n) return current;
          for (const oid of gy.slice(0, n)) {
            current = moveObject(current, oid, 'hand');
          }
          if (
            effect.bonus === 'destroyTargetAttacking' ||
            effect.bonus === 'destroyTargetArtifactOrEnchantment'
          ) {
            if (
              ctx.target?.kind === 'permanent' &&
              tryObject(current.state, ctx.target.oid)?.zone === 'battlefield'
            ) {
              current = destroyPermanent(current, ctx.target.oid, 'destroyEffect');
            }
          } else if (effect.bonus === 'returnOwnGyCreature') {
            const own = current.state.players[ctx.controller].graveyard.find((oid) => {
              const obj = tryObject(current.state, oid);
              return obj !== undefined && obj.card.kind === 'creature';
            });
            if (own !== undefined) current = moveObject(current, own, 'battlefield');
          }
          return current;
        }
        case 'copyTargetSpell':
        case 'copyTargetAbility':
        case 'counterTargetAbility':
        case 'nextInstantOrSorceryCostsXLess':
        case 'endTheTurn':
        case 'castTargetInstantOrSorceryFromGy':
          return current;
        case 'targetPlayerDrawsAndDiscards': {
          const targetPlayer = ctx.target?.kind === 'player' ? ctx.target.player : ctx.controller;
          current = drawCards(current, targetPlayer, effect.count ?? 2);
          const toDiscard = effect.secondCount ?? 2;
          for (let i = 0; i < toDiscard; i += 1) {
            const c = current.state.players[targetPlayer].hand[0];
            if (c === undefined) break;
            current = moveObject(current, c, 'graveyard');
          }
          return current;
        }
        case 'targetPlayerDiscardsXAtRandom': {
          const targetPlayer = ctx.target?.kind === 'player' ? ctx.target.player : opp;
          const x = Math.max(0, ctx.x ?? 0);
          for (let i = 0; i < x; i += 1) {
            const c = current.state.players[targetPlayer].hand[0];
            if (c === undefined) break;
            current = moveObject(current, c, 'graveyard');
          }
          return current;
        }
        case 'targetPlayerSearchesBasicLandTapped': {
          const targetPlayer = ctx.target?.kind === 'player' ? ctx.target.player : ctx.controller;
          const found = current.state.players[targetPlayer].library.find((oid) => {
            const obj = tryObject(current.state, oid);
            return obj !== undefined && obj.card.kind === 'land' && obj.card.supertypes.includes('basic');
          });
          if (found !== undefined) {
            current = moveObject(current, found, 'battlefield');
            if (tryObject(current.state, found)?.zone === 'battlefield') {
              current = tapObject(current, found);
            }
          }
          return shuffleLibrary(current, targetPlayer);
        }
        case 'heraldSearchNamedToBattlefield': {
          const targetName = effect.cardName ?? '';
          const found = current.state.players[ctx.controller].library.find((oid) => {
            const obj = tryObject(current.state, oid);
            return obj !== undefined && obj.card.name === targetName;
          });
          if (found !== undefined) {
            current = moveObject(current, found, 'battlefield');
          }
          return shuffleLibrary(current, ctx.controller);
        }
        case 'priestOfForgottenGods': {
          current = loseLife(current, opp, 2);
          const oppCreature = current.state.battlefield.find(
            (oid) => controllerOf(current.state, oid) === opp && isCreatureObject(current.state, oid),
          );
          if (oppCreature !== undefined) current = sacrificePermanent(current, oppCreature, opp);
          current = addManaToPool(current, ctx.controller, ctx.sourceOid, 'B', 2);
          return drawCards(current, ctx.controller, 1);
        }
        case 'exileFromHandGrantLandTripleMana': {
          if (
            ctx.target?.kind === 'permanent' &&
            tryObject(current.state, ctx.target.oid)?.zone === 'battlefield'
          ) {
            const produces: ManaColor[] = [...(effect.manaColors ?? ['C'])];
            current = appendContinuousEffects(current, [
              mkAbilityEffect(ctx.sourceOid, onlyObject(ctx.target.oid), 'whileSubjectRemains', {
                addAbilities: [
                  {
                    kind: 'activated',
                    cost: { mana: ZERO_MANA_COST, tapSelf: true, sacrificeSelf: false },
                    effects: [
                      {
                        kind: 'addMana',
                        produces,
                        amount: produces.length === 1 && produces[0] === 'C' ? 2 : 1,
                      },
                    ],
                  },
                ],
              }),
            ]);
          }
          return current;
        }
      }
    },
  },

  activatedManaExtended: {
    recheck: 'untargeted',
    apply: (effect, ctx) => {
      let current = ctx.trace;
      switch (effect.mode) {
        case 'addColorForEachDifferentPower': {
          const powers = new Set<number>();
          for (const oid of current.state.battlefield) {
            if (controllerOf(current.state, oid) === ctx.controller && isCreatureObject(current.state, oid)) {
              powers.add(powerOf(current.state, oid));
            }
          }
          const color = preferredColorForPlayer(current.state, ctx.controller);
          return powers.size > 0
            ? addManaToPool(current, ctx.controller, ctx.sourceOid, color, powers.size)
            : current;
        }
        case 'addManaSacrificeIfFourActivations': {
          const color = effect.colors?.[0] ?? 'B';
          return addManaToPool(current, ctx.controller, ctx.sourceOid, color, 1);
        }
        case 'addManaUpToNTimes': {
          const color = effect.colors?.[0] ?? 'B';
          return addManaToPool(current, ctx.controller, ctx.sourceOid, color, 1);
        }
        case 'addOneAnyColorAndBecomeThatColor': {
          const color = preferredColorForPlayer(current.state, ctx.controller);
          current = addManaToPool(current, ctx.controller, ctx.sourceOid, color, 1);
          if (tryObject(current.state, ctx.sourceOid)?.zone === 'battlefield') {
            current = appendContinuousEffects(current, [
              mkColorEffect(ctx.sourceOid, onlyObject(ctx.sourceOid), 'endOfTurn', [color], []),
            ]);
          }
          return current;
        }
        case 'addXInColorCombinationOfSourcePower': {
          const p =
            tryObject(current.state, ctx.sourceOid)?.zone === 'battlefield' &&
            isCreatureObject(current.state, ctx.sourceOid)
              ? Math.max(0, powerOf(current.state, ctx.sourceOid))
              : 0;
          const color = effect.colors?.[0] ?? 'U';
          return p > 0 ? addManaToPool(current, ctx.controller, ctx.sourceOid, color, p) : current;
        }
        case 'revealPower5FromHandAddGPerCard': {
          const count = current.state.players[ctx.controller].hand.filter((oid) => {
            const obj = tryObject(current.state, oid);
            return obj !== undefined && obj.card.kind === 'creature' && obj.card.power >= 5;
          }).length;
          return count > 0 ? addManaToPool(current, ctx.controller, ctx.sourceOid, 'G', count) : current;
        }
        case 'millCardAddManaPerColoredPips': {
          const gy = current.state.players[ctx.controller].graveyard;
          const last = gy.at(-1);
          if (last === undefined) return current;
          const obj = lookupObject(current.state.objects, last);
          if (obj === undefined || !('manaCost' in obj.card) || obj.card.manaCost === undefined) {
            return current;
          }
          for (const c of COLORS) {
            const pips = obj.card.manaCost[c];
            if (pips > 0) current = addManaToPool(current, ctx.controller, ctx.sourceOid, c, pips);
          }
          return current;
        }
        case 'exileSelfAddManaAndCopyNextSpell': {
          const color = effect.colors?.[0] ?? 'U';
          return addManaToPool(current, ctx.controller, ctx.sourceOid, color, 1);
        }
        case 'addThreeAnyOneColorAfterTurnSix': {
          const color = preferredColorForPlayer(current.state, ctx.controller);
          return addManaToPool(current, ctx.controller, ctx.sourceOid, color, 3);
        }
      }
    },
  },
} satisfies Partial<{ readonly [K in keyof EffectExecutionTable]: EffectExecution<K> }>;

/** Hand cards eligible for `activatedCardZoneAction` (`mode: 'putCardFromHandOntoBattlefield'`). */
export function putCardFromHandOntoBattlefieldCandidates(
  state: GameState,
  controller: PlayerId,
  cardFilter: CardFilter | undefined,
  mvEqualsX: boolean,
  x: number | null,
): readonly ObjectId[] {
  const hand = state.players[controller].hand;
  const scoped = cardFilter === undefined ? hand : selectPrintedByCardFilter(state, hand, cardFilter);
  const targetMv = x ?? 0;
  return scoped.filter((oid) => {
    const obj = tryObject(state, oid);
    if (obj === undefined || !isPermanentCard(obj.card)) return false;
    if (mvEqualsX && cardManaValue(obj.card) !== targetMv) return false;
    return true;
  });
}

/** Places a chosen hand card onto the battlefield and applies delayed-sacrifice / self-bounce riders. */
export function applyPutHandCardOntoBattlefieldOption(
  trace: Trace,
  controller: PlayerId,
  sourceOid: ObjectId,
  oid: ObjectId,
  opts: {
    readonly sacrificeNextEndStep?: true;
    readonly returnSelfToHandIfDo?: true;
    readonly sourceIncarnation?: number;
    readonly sourceCard?: InstantCard | SorceryCard;
  },
): Trace {
  const obj = tryObject(trace.state, oid);
  if (obj === undefined || obj.zone !== 'hand' || !isPermanentCard(obj.card)) return trace;
  let current = moveObject(trace, oid, 'battlefield', { controller });
  if (opts.sacrificeNextEndStep === true) {
    current = scheduleDepartureHelper(
      current,
      {
        sourceOid,
        ...(opts.sourceCard === undefined ? {} : { sourceCard: opts.sourceCard }),
      },
      controller,
      oid,
      'sacrifice',
      'nextEndStep',
    );
  }
  if (opts.returnSelfToHandIfDo === true) {
    const src = tryObject(current.state, sourceOid);
    if (
      src?.zone === 'battlefield' &&
      (opts.sourceIncarnation === undefined || (src.incarnation ?? 0) === opts.sourceIncarnation)
    ) {
      current = moveObject(current, sourceOid, 'hand');
    }
  }
  return current;
}

/** Interactive resolution pause for `activatedCardZoneAction` (`mode: 'putCardFromHandOntoBattlefield'`). */
export const pareto32bTokenActivatedPause = {
  activatedCardZoneAction: (ctx) => {
    const effect = ctx.step.effect;
    if (effect.kind !== 'activatedCardZoneAction') return 'continue';
    if (effect.mode !== 'putCardFromHandOntoBattlefield') return 'apply';
    const candidates = putCardFromHandOntoBattlefieldCandidates(
      ctx.current.state,
      ctx.controller,
      effect.cardFilter,
      effect.mvEqualsX === true,
      ctx.x,
    );
    if (candidates.length === 0) return 'continue';
    const cardPhrase = effect.cardFilter === undefined ? 'a card' : cardFilterPhrase(effect.cardFilter);
    const src = tryObject(ctx.current.state, ctx.sourceOid);
    return pauseWithChoice(
      ctx,
      ctx.controller,
      `Choose ${cardPhrase} from your hand to put onto the battlefield, or decline`,
      [...candidates.map((oid) => `put:${oid}`), 'decline'],
      {
        kind: 'putHandCardOntoBattlefield',
        ...(effect.sacrificeNextEndStep === true ? { sacrificeNextEndStep: true as const } : {}),
        ...(effect.returnSelfToHandIfDo === true ? { returnSelfToHandIfDo: true as const } : {}),
        ...(src?.zone === 'battlefield' ? { sourceIncarnation: src.incarnation ?? 0 } : {}),
      },
    );
  },
} satisfies { readonly activatedCardZoneAction: ResolutionPause };
