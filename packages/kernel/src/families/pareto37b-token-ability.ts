/**
 * Pareto 37B — Pure, universal, CR-faithful kernel execution for high-frequency
 * single-blocker `token.create` and `ability.activated` effect families:
 * - `pareto37bTokenCreate`
 * - `pareto37bTokenCopy`
 * - `pareto37bActivatedCombatAndEvolution`
 * - `pareto37bActivatedZoneAndResource`
 */
import {
  cardManaValue,
  KEYWORDS,
  printedCardTypes,
  STANDARD_BLOOD_TOKEN,
  STANDARD_CLUE_TOKEN,
  STANDARD_FOOD_TOKEN,
  STANDARD_POWERSTONE_TOKEN,
  STANDARD_TREASURE_TOKEN,
  ZERO_MANA_COST,
  type Ability,
  type ArtifactCard,
  type Card,
  type CardKind,
  type Color,
  type CounterKind,
  type CreatureCard,
  type Effect,
  type GrantableKeyword,
  type Keyword,
  type KeywordAbility,
  type LandCard,
  type ManaCost,
  type TokenSpec,
} from '@mtg/dsl';
import { attachAuraTo, attachEquipmentByEffect } from '../attach';
import {
  counterCount,
  objectFilter,
  onlyObject,
  type ColorChangeEffect,
  type ContinuousEffect,
  type ControlEffect,
  type CopyEffect,
  type EffectDuration,
  type ObjectFilter,
  type PtModEffect,
  type PtSetEffect,
  type TypeChangeEffect,
} from '../continuous';
import { placeCounters, removeAllCounters, removeCounters } from '../counters';
import { applyDamage, gainLife } from '../damage';
import type { DamageInstance } from '../damage-types';
import { destroyPermanent, sacrificePermanent } from '../destruction';
import type { EffectExecution, EffectExecutionTable } from '../effects';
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
import { addManaToPool, executePayment, planPayment } from '../mana';
import { lookupObject } from '../object-table';
import type { ReplacementEffect } from '../replacement-effects';
import { discardFromHand } from '../scry';
import type { GameState, Target } from '../state';
import { scheduleTokenDeparture } from '../token-departure';
import { playerOf, putObject, updatePlayer, withState, type Trace } from '../trace';
import { flippedPermanent } from '../transform';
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

type TokenCreate37b = Extract<Effect, { readonly kind: 'pareto37bTokenCreate' }>;
type TokenCopy37b = Extract<Effect, { readonly kind: 'pareto37bTokenCopy' }>;
type CombatEvo37b = Extract<Effect, { readonly kind: 'pareto37bActivatedCombatAndEvolution' }>;
type ZoneRes37b = Extract<Effect, { readonly kind: 'pareto37bActivatedZoneAndResource' }>;
type TokenSpec37b = NonNullable<TokenCreate37b['token']>;
type ExtraCost37b = NonNullable<ZoneRes37b['extraCost']>;
type ExtraRestriction37b = NonNullable<ZoneRes37b['extraRestriction']>;
type Ctx = Parameters<EffectExecution<'pareto37bTokenCreate'>['apply']>[1];

const TOKEN_SET_REF = { code: 'TOK', collectorNumber: 1 } as const;
const KEYWORD_SET = new Set<string>(KEYWORDS);

function targetOidOf(t: Target | null | undefined): ObjectId | undefined {
  return t !== null && t !== undefined && t.kind !== 'player' ? t.oid : undefined;
}

function getCard(state: GameState, oid: ObjectId): Card | undefined {
  return lookupObject(state.objects, oid)?.card;
}

function counterOf(state: GameState, oid: ObjectId, kind: CounterKind): number {
  const obj = tryObject(state, oid);
  return obj !== undefined ? counterCount(obj.counters, kind) : 0;
}

function appendContinuous(
  trace: Trace,
  builders: readonly ((id: ReturnType<typeof continuousEffectId>, timestamp: number) => ContinuousEffect)[],
): Trace {
  if (builders.length === 0) return trace;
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
): (id: ReturnType<typeof continuousEffectId>, timestamp: number) => PtModEffect {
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
): (id: ReturnType<typeof continuousEffectId>, timestamp: number) => PtSetEffect {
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

function mkTypeChangeEffect(
  sourceOid: ObjectId,
  affects: ObjectFilter,
  duration: EffectDuration,
  opts: {
    readonly addTypes?: readonly CardKind[];
    readonly addSubtypes?: readonly string[];
    readonly removeAllSubtypes?: boolean;
  },
): (id: ReturnType<typeof continuousEffectId>, timestamp: number) => TypeChangeEffect {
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
  });
}

function mkColorChangeEffect(
  sourceOid: ObjectId,
  affects: ObjectFilter,
  duration: EffectDuration,
  setColors: readonly Color[] | null,
  addColors: readonly Color[],
): (id: ReturnType<typeof continuousEffectId>, timestamp: number) => ColorChangeEffect {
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

function mkCopyEffect(
  sourceOid: ObjectId,
  affects: ObjectFilter,
  duration: EffectDuration,
  copyOf: ObjectId,
): (id: ReturnType<typeof continuousEffectId>, timestamp: number) => CopyEffect {
  return (id, timestamp) => ({
    id,
    timestamp,
    kind: 'copy',
    layer: '1',
    sourceOid,
    duration,
    affects,
    enabledWhile: null,
    copyOf,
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

function resolveDuration(
  dur: 'untilEndOfTurn' | 'indefinite' | 'whileSourceRemainsTapped' | undefined,
): EffectDuration {
  if (dur === 'indefinite') return 'whileSubjectRemains';
  if (dur === 'whileSourceRemainsTapped') return 'whileSourceRemainsTapped';
  return 'endOfTurn';
}

function splitGrantableKeywords(list: readonly GrantableKeyword[]): {
  readonly addKeywords: Keyword[];
  readonly addKeywordAbilities: KeywordAbility[];
} {
  const addKeywords: Keyword[] = [];
  const addKeywordAbilities: KeywordAbility[] = [];
  for (const kw of list) {
    if (KEYWORD_SET.has(kw)) {
      addKeywords.push(kw as Keyword);
    } else {
      addKeywordAbilities.push({ kind: kw as Exclude<GrantableKeyword, Keyword> } as KeywordAbility);
    }
  }
  return { addKeywords, addKeywordAbilities };
}

function isPrime(n: number): boolean {
  if (n < 2) return false;
  for (let i = 2; i * i <= n; i += 1) {
    if (n % i === 0) return false;
  }
  return true;
}

function controlledBattlefield(state: GameState, controller: PlayerId): readonly ObjectId[] {
  return state.battlefield.filter((oid) => controllerOf(state, oid) === controller);
}

function isObjectOnBattlefield(state: GameState, oid: ObjectId): boolean {
  return state.battlefield.includes(oid);
}

function addEnergy(trace: Trace, player: PlayerId, delta: number): Trace {
  if (delta === 0) return trace;
  const p = playerOf(trace.state, player);
  const next = Math.max(0, (p.energy ?? 0) + delta);
  return withState(
    trace,
    updatePlayer(trace.state, player, (cur) => ({ ...cur, energy: next })),
  );
}

function tryPayMana(
  trace: Trace,
  controller: PlayerId,
  cost: ManaCost,
): { readonly paid: boolean; readonly trace: Trace } {
  const plan = planPayment(trace.state, controller, cost);
  if (plan === null) return { paid: false, trace };
  return { paid: true, trace: executePayment(trace, controller, cost, plan) };
}

function createPredefinedToken(
  trace: Trace,
  controller: PlayerId,
  predefined: NonNullable<Extract<TokenSpec37b, { readonly kind: 'predefined' }>['predefined']>,
  tapped: boolean,
): { readonly trace: Trace; readonly created: ObjectId | undefined } {
  const before = new Set(trace.state.battlefield);
  let next = trace;
  if (predefined === 'Treasure') {
    next = createToken(next, controller, {
      ...STANDARD_TREASURE_TOKEN,
      ...(tapped ? { entersTapped: true } : {}),
    });
  } else if (predefined === 'Food') {
    next = createToken(next, controller, {
      ...STANDARD_FOOD_TOKEN,
      ...(tapped ? { entersTapped: true } : {}),
    });
  } else if (predefined === 'Clue') {
    next = createToken(next, controller, {
      ...STANDARD_CLUE_TOKEN,
      ...(tapped ? { entersTapped: true } : {}),
    });
  } else if (predefined === 'Blood') {
    next = createToken(next, controller, {
      ...STANDARD_BLOOD_TOKEN,
      ...(tapped ? { entersTapped: true } : {}),
    });
  } else if (predefined === 'Powerstone') {
    next = createToken(next, controller, {
      ...STANDARD_POWERSTONE_TOKEN,
      ...(tapped ? { entersTapped: true } : {}),
    });
  } else if (predefined === 'Walker') {
    next = createToken(next, controller, {
      name: 'Walker',
      power: 2,
      toughness: 2,
      colors: ['B'],
      subtypes: ['Zombie'],
      keywords: [],
      ...(tapped ? { entersTapped: true } : {}),
    });
  } else if (predefined === 'Map') {
    const card: ArtifactCard = {
      id: `token:map:${next.state.nextId}`,
      name: 'Map',
      kind: 'artifact',
      rarity: 'common',
      set: TOKEN_SET_REF,
      manaCost: ZERO_MANA_COST,
      colors: [],
      supertypes: [],
      subtypes: ['Map'],
      keywords: [],
      effects: [],
      costReduction: null,
      abilities: [
        {
          kind: 'activated',
          cost: { mana: { ...ZERO_MANA_COST, generic: 1 }, tapSelf: true, sacrificeSelf: true },
          effects: [{ kind: 'explore' }],
          activateOnlyAsSorcery: true,
        },
      ],
    };
    next = createCopiedToken(next, controller, card);
  } else if (predefined === 'Mutagen') {
    const card: ArtifactCard = {
      id: `token:mutagen:${next.state.nextId}`,
      name: 'Mutagen',
      kind: 'artifact',
      rarity: 'common',
      set: TOKEN_SET_REF,
      manaCost: ZERO_MANA_COST,
      colors: [],
      supertypes: [],
      subtypes: ['Mutagen'],
      keywords: [],
      effects: [],
      costReduction: null,
      abilities: [
        {
          kind: 'activated',
          cost: { mana: { ...ZERO_MANA_COST, generic: 1 }, tapSelf: true, sacrificeSelf: true },
          effects: [
            { kind: 'putCounters', counter: 'plusOnePlusOne', count: 1, target: { kind: 'targetCreature' } },
          ],
          activateOnlyAsSorcery: true,
        },
      ],
    };
    next = createCopiedToken(next, controller, card);
  } else if (predefined === 'Lander') {
    const card: ArtifactCard = {
      id: `token:lander:${next.state.nextId}`,
      name: 'Lander',
      kind: 'artifact',
      rarity: 'common',
      set: TOKEN_SET_REF,
      manaCost: ZERO_MANA_COST,
      colors: [],
      supertypes: [],
      subtypes: ['Lander'],
      keywords: [],
      effects: [],
      costReduction: null,
      abilities: [
        {
          kind: 'activated',
          cost: { mana: { ...ZERO_MANA_COST, generic: 2 }, tapSelf: true, sacrificeSelf: true },
          effects: [
            {
              kind: 'searchLibrary',
              filter: { cardTypes: ['land'], supertypes: ['basic'] },
              destination: 'battlefieldTapped',
            },
          ],
        },
      ],
    };
    next = createCopiedToken(next, controller, card);
  } else if (predefined === 'Junk') {
    const card: ArtifactCard = {
      id: `token:junk:${next.state.nextId}`,
      name: 'Junk',
      kind: 'artifact',
      rarity: 'common',
      set: TOKEN_SET_REF,
      manaCost: ZERO_MANA_COST,
      colors: [],
      supertypes: [],
      subtypes: ['Junk'],
      keywords: [],
      effects: [],
      costReduction: null,
      abilities: [
        {
          kind: 'activated',
          cost: { mana: ZERO_MANA_COST, tapSelf: true, sacrificeSelf: true },
          effects: [{ kind: 'drawCards', count: 1, target: { kind: 'noTarget' } }],
          activateOnlyAsSorcery: true,
        },
      ],
    };
    next = createCopiedToken(next, controller, card);
  } else if (predefined === 'Shard') {
    const card: Card = {
      id: `token:shard:${next.state.nextId}`,
      name: 'Shard',
      kind: 'enchantment',
      rarity: 'common',
      set: TOKEN_SET_REF,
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
          cost: { mana: { ...ZERO_MANA_COST, generic: 2 }, tapSelf: false, sacrificeSelf: true },
          effects: [
            { kind: 'scry', count: 1 },
            { kind: 'drawCards', count: 1, target: { kind: 'noTarget' } },
          ],
        },
      ],
    };
    next = createCopiedToken(next, controller, card);
  } else {
    const card: ArtifactCard = {
      id: `token:gold:${next.state.nextId}`,
      name: 'Gold',
      kind: 'artifact',
      rarity: 'common',
      set: TOKEN_SET_REF,
      manaCost: ZERO_MANA_COST,
      colors: [],
      supertypes: [],
      subtypes: ['Gold'],
      keywords: [],
      effects: [],
      costReduction: null,
      abilities: [
        {
          kind: 'activated',
          cost: { mana: ZERO_MANA_COST, tapSelf: false, sacrificeSelf: true },
          effects: [{ kind: 'addMana', produces: ['W', 'U', 'B', 'R', 'G'], amount: 1 }],
        },
      ],
    };
    next = createCopiedToken(next, controller, card);
  }
  const created = next.state.battlefield.find((oid) => !before.has(oid));
  if (created !== undefined && tapped) next = tapObject(next, created);
  return { trace: next, created };
}

function buildQuotedTokenAbilities(
  body: Extract<TokenSpec37b, { readonly kind: 'body' }>['body'],
): readonly Ability[] {
  const q = body.quotedAbility;
  if (q === undefined) return [];
  switch (q) {
    case 'cantBlock':
      return [{ kind: 'static', scope: 'self', subtype: null, modification: { kind: 'cantBlock' } }];
    case 'cantBeBlocked':
      return [{ kind: 'static', scope: 'self', subtype: null, modification: { kind: 'cantBeBlocked' } }];
    case 'attacksEachCombatIfAble':
      return [
        { kind: 'static', scope: 'self', subtype: null, modification: { kind: 'attacksEachCombatIfAble' } },
      ];
    case 'sacAddColorless':
      return [
        {
          kind: 'activated',
          cost: { mana: ZERO_MANA_COST, tapSelf: false, sacrificeSelf: true },
          effects: [{ kind: 'addMana', produces: ['C'], amount: 1 }],
        },
      ];
    case 'tapAddAnyColor':
      return [
        {
          kind: 'activated',
          cost: { mana: ZERO_MANA_COST, tapSelf: true, sacrificeSelf: false },
          effects: [{ kind: 'addMana', produces: ['W', 'U', 'B', 'R', 'G'], amount: 1 }],
        },
      ];
    case 'tapPay1LifeAddAnyColor':
      return [
        {
          kind: 'activated',
          cost: { mana: ZERO_MANA_COST, tapSelf: true, sacrificeSelf: false, payLife: 1 },
          effects: [{ kind: 'addMana', produces: ['W', 'U', 'B', 'R', 'G'], amount: 1 }],
        },
      ];
    case 'sacAddAnyColor':
      return [
        {
          kind: 'activated',
          cost: { mana: ZERO_MANA_COST, tapSelf: false, sacrificeSelf: true },
          effects: [{ kind: 'addMana', produces: ['W', 'U', 'B', 'R', 'G'], amount: 1 }],
        },
      ];
    case 'sacDeal1AnyTarget':
      return [
        {
          kind: 'activated',
          cost: { mana: ZERO_MANA_COST, tapSelf: false, sacrificeSelf: true },
          effects: [{ kind: 'dealDamage', amount: 1, target: { kind: 'anyTarget' } }],
        },
      ];
    case 'diesGain1Life':
      return [
        {
          kind: 'triggered',
          condition: 'selfDies',
          effects: [{ kind: 'gainLife', amount: 1, target: { kind: 'noTarget' } }],
        },
      ];
    case 'diesCreateTreasure':
      return [
        {
          kind: 'triggered',
          condition: 'selfDies',
          effects: [{ kind: 'createToken', token: STANDARD_TREASURE_TOKEN, count: 1 }],
        },
      ];
    case 'ltbDeal2AnyTarget':
      return [
        {
          kind: 'triggered',
          condition: 'selfLeavesBattlefield',
          effects: [{ kind: 'dealDamage', amount: 2, target: { kind: 'anyTarget' } }],
        },
      ];
    case 'combatDamageDraw':
      return [
        {
          kind: 'triggered',
          condition: 'selfDealsCombatDamageToPlayer',
          effects: [{ kind: 'drawCards', count: 1, target: { kind: 'noTarget' } }],
        },
      ];
    case 'attackSurveil1':
      return [{ kind: 'triggered', condition: 'selfAttacks', effects: [{ kind: 'surveil', count: 1 }] }];
    case 'attackGrantFlying':
      return [
        {
          kind: 'triggered',
          condition: 'selfAttacks',
          effects: [
            {
              kind: 'grantKeywordUntilEndOfTurn',
              keyword: 'flying',
              target: { kind: 'targetCreatureYouControl', filter: { combat: 'attacking' } },
            },
          ],
        },
      ];
    case 'attackDestroyLand':
      return [
        {
          kind: 'triggered',
          condition: 'selfAttacks',
          effects: [
            {
              kind: 'destroyPermanent',
              target: { kind: 'targetPermanent', filter: { cardTypes: ['land'] } },
            },
          ],
        },
      ];
    case 'landfallPlusOneCounter':
      return [
        {
          kind: 'triggered',
          condition: 'structured',
          event: { kind: 'enters', subject: { controller: 'you', filter: { cardTypes: ['land'] } } },
          effects: [
            { kind: 'putCounters', counter: 'plusOnePlusOne', count: 1, target: { kind: 'selfCreature' } },
          ],
        },
      ];
    case 'castEnchantmentDrain1':
      return [
        {
          kind: 'triggered',
          condition: 'structured',
          event: { kind: 'casts', subject: { controller: 'you', filter: { cardTypes: ['enchantment'] } } },
          effects: [
            { kind: 'loseLife', amount: 1, target: { kind: 'targetOpponent' } },
            { kind: 'gainLife', amount: 1, target: { kind: 'noTarget' } },
          ],
        },
      ];
    case 'castNoncreatureDeal1EachOpp':
      return [
        {
          kind: 'triggered',
          condition: 'structured',
          event: {
            kind: 'casts',
            subject: { controller: 'you', filter: { excludeCardTypes: ['creature'] } },
          },
          effects: [{ kind: 'dealDamage', amount: 1, target: { kind: 'targetOpponent' } }],
        },
      ];
    case 'plusOnePerArtifact':
      return [
        {
          kind: 'static',
          scope: 'self',
          subtype: null,
          modification: {
            kind: 'statBonusPer',
            power: 1,
            toughness: 1,
            each: {
              kind: 'filteredCount',
              zone: 'battlefield',
              whose: 'you',
              filter: { cardTypes: ['artifact'] },
            },
          },
        },
      ];
    case 'upkeepSacReturnNamedFromGyHaste':
      return [
        {
          kind: 'triggered',
          condition: 'structured',
          event: { kind: 'phase', step: 'upkeep', controller: 'you' },
          effects: [
            {
              kind: 'pareto37bActivatedZoneAndResource',
              mode: 'reanimateOrGraveyardReturn',
              reanimateOp: 'returnGyCreatureToBf',
              ...(body.quotedCardName ? { searchCardName: body.quotedCardName } : {}),
            },
          ],
        },
      ];
    case 'diesCreateWhaleThenKraken':
      return [
        {
          kind: 'triggered',
          condition: 'selfDies',
          effects: [
            {
              kind: 'createToken',
              count: 1,
              token: {
                name: 'Whale',
                power: 6,
                toughness: 6,
                colors: ['U'],
                subtypes: ['Whale'],
                keywords: [],
              },
            },
          ],
        },
      ];
    default:
      return [];
  }
}

function createBodyToken(
  trace: Trace,
  controller: PlayerId,
  body: Extract<TokenSpec37b, { readonly kind: 'body' }>['body'],
  dynVal: number,
  sourceOid: ObjectId,
): { readonly trace: Trace; readonly created: ObjectId | undefined } {
  const before = new Set(trace.state.battlefield);
  let next = trace;
  const types = body.cardTypes ?? ['creature'];
  const isLand = types.includes('land');
  const isCreature = types.includes('creature');
  const isArtifact = types.includes('artifact');
  const isEnchantment = types.includes('enchantment');
  const isEquipment = body.subtypes.includes('Equipment');
  const abilities: Ability[] = [...buildQuotedTokenAbilities(body)];
  if (isEquipment && body.equipCost !== undefined) {
    abilities.push({
      kind: 'activated',
      cost: { mana: { ...ZERO_MANA_COST, generic: body.equipCost }, tapSelf: false, sacrificeSelf: false },
      attach: {
        modifications:
          body.quotedAbility === 'equipmentPlus2Plus0AttackTap'
            ? [{ kind: 'statBonus', power: 2, toughness: 0 }]
            : [{ kind: 'statBonus', power: 1, toughness: 1 }],
      },
      effects: [],
    });
  }

  const kwAbils: KeywordAbility[] = [];
  const baseKeywords: Keyword[] = [...(body.keywords ?? [])];
  for (const ek of body.extraKeywords ?? []) {
    if (ek === 'defender') kwAbils.push({ kind: 'defender' });
    else if (ek === 'hexproof') kwAbils.push({ kind: 'hexproof' });
    else if (ek === 'indestructible') kwAbils.push({ kind: 'indestructible' });
    else if (ek === 'decayed') kwAbils.push({ kind: 'decayed' });
    else if (ek === 'toxic1') kwAbils.push({ kind: 'toxic', count: 1 });
    else if (ek === 'flanking') kwAbils.push({ kind: 'flanking' });
    else if (ek === 'protectionFromWhite')
      kwAbils.push({ kind: 'protection', quality: { kind: 'color', color: 'W' } });
    else if (ek === 'annihilator2') kwAbils.push({ kind: 'annihilator', count: 2 });
  }
  if (body.vehicleCrew !== undefined) kwAbils.push({ kind: 'crew', power: body.vehicleCrew });

  const name = body.name ?? body.subtypes[0] ?? 'Token';

  if (isLand) {
    const landCard: LandCard = {
      id: `token:land:${next.state.nextId}`,
      name,
      kind: 'land',
      rarity: 'common',
      set: TOKEN_SET_REF,
      colors: [],
      supertypes: body.legendary ? ['legendary'] : body.snow ? ['snow'] : [],
      subtypes: [...body.subtypes],
      keywords: [],
      producesMana: ['W', 'U', 'B', 'R', 'G'],
      effects: [],
      costReduction: null,
      abilities,
    };
    next = createCopiedToken(next, controller, landCard);
  } else if (isCreature) {
    const pow = body.dynamicPower !== undefined ? Math.max(0, dynVal) : (body.power ?? 1);
    const tou = body.dynamicToughness !== undefined ? Math.max(0, dynVal) : (body.toughness ?? 1);
    const creatureCard: CreatureCard = {
      id: `token:creature:${next.state.nextId}`,
      name,
      kind: 'creature',
      rarity: 'common',
      set: TOKEN_SET_REF,
      manaCost: ZERO_MANA_COST,
      colors: [...body.colors],
      supertypes: body.legendary ? ['legendary'] : [],
      artifact: isArtifact,
      ...(isEnchantment ? { enchantment: true as const } : {}),
      power: pow,
      toughness: tou,
      subtypes: [...body.subtypes],
      keywords: baseKeywords,
      ...(kwAbils.length > 0 ? { keywordAbilities: kwAbils } : {}),
      effects: [],
      costReduction: null,
      abilities,
    };
    next = createCopiedToken(next, controller, creatureCard);
  } else if (isArtifact) {
    const artCard: ArtifactCard = {
      id: `token:artifact:${next.state.nextId}`,
      name,
      kind: 'artifact',
      rarity: 'common',
      set: TOKEN_SET_REF,
      manaCost: ZERO_MANA_COST,
      colors: [...body.colors],
      supertypes: body.legendary ? ['legendary'] : [],
      subtypes: [...body.subtypes],
      keywords: baseKeywords,
      ...(kwAbils.length > 0 ? { keywordAbilities: kwAbils } : {}),
      effects: [],
      costReduction: null,
      abilities,
    };
    next = createCopiedToken(next, controller, artCard);
  } else {
    const enchCard: Card = {
      id: `token:enchantment:${next.state.nextId}`,
      name,
      kind: 'enchantment',
      rarity: 'common',
      set: TOKEN_SET_REF,
      manaCost: ZERO_MANA_COST,
      colors: [...body.colors],
      supertypes: body.legendary ? ['legendary'] : [],
      subtypes: [...body.subtypes],
      keywords: [],
      effects: [],
      costReduction: null,
      abilities,
    };
    next = createCopiedToken(next, controller, enchCard);
  }

  const created = next.state.battlefield.find((oid) => !before.has(oid));
  if (created !== undefined) {
    if (body.tapped || body.tappedAndAttacking) next = tapObject(next, created);
    if (body.tappedAndAttacking && next.state.combat !== null && isCreatureObject(next.state, created)) {
      const def = opponentOf(controller);
      next = withState(next, {
        ...next.state,
        combat: {
          ...next.state.combat,
          attacks: [...next.state.combat.attacks, { oid: created, defender: def }],
        },
      });
    }
    if (body.quotedAbility === 'cantBeBlockedByMoreThanOne') {
      next = appendContinuous(next, [
        mkAbilityEffect(sourceOid, onlyObject(created), 'whileSubjectRemains', {
          addAbilities: [
            {
              kind: 'static',
              scope: 'self',
              subtype: null,
              modification: { kind: 'cantBeBlockedByMoreThanOne' },
            },
          ],
        }),
      ]);
    }
  }
  return { trace: next, created };
}

function createSingleToken37b(
  trace: Trace,
  controller: PlayerId,
  spec: TokenSpec37b,
  dynVal: number,
  sourceOid: ObjectId,
): { readonly trace: Trace; readonly created: ObjectId | undefined } {
  if (spec.kind === 'predefined') {
    return createPredefinedToken(trace, controller, spec.predefined, spec.tapped === true);
  }
  if (spec.kind === 'role') {
    const before = new Set(trace.state.battlefield);
    const roleCard: Card = {
      id: `token:role:${trace.state.nextId}`,
      name: `${spec.role} Role`,
      kind: 'enchantment',
      rarity: 'common',
      set: TOKEN_SET_REF,
      manaCost: ZERO_MANA_COST,
      colors: [],
      supertypes: [],
      subtypes: ['Aura', 'Role'],
      keywords: [],
      effects: [],
      costReduction: null,
      abilities: [],
    };
    const next = createCopiedToken(trace, controller, roleCard);
    return { trace: next, created: next.state.battlefield.find((oid) => !before.has(oid)) };
  }
  return createBodyToken(trace, controller, spec.body, dynVal, sourceOid);
}

// ---------------------------------------------------------------------------
// CR 602.2 Extra Cost Payment & Extra Restriction Checking
// ---------------------------------------------------------------------------

function checkExtraRestriction(
  state: GameState,
  controller: PlayerId,
  sourceOid: ObjectId,
  restriction: ExtraRestriction37b | undefined,
  subtype?: string,
): boolean {
  if (restriction === undefined) return true;
  const opp = opponentOf(controller);
  switch (restriction) {
    case 'duringCombat':
      return state.combat !== null;
    case 'duringDeclareBlockers':
      return state.turn.step === 'declareBlockers';
    case 'duringCombatAfterBlockers':
      return (
        state.combat !== null && (state.turn.step === 'declareBlockers' || state.turn.step === 'combatDamage')
      );
    case 'beforeAttackersDeclared':
      return (
        state.turn.step === 'upkeep' ||
        state.turn.step === 'draw' ||
        state.turn.step === 'precombatMain' ||
        state.turn.step === 'beginCombat'
      );
    case 'duringOpponentTurnBeforeAttackers':
    case 'duringOpponentTurnBeforeCombat':
      return (
        state.turn.active !== controller &&
        (state.turn.step === 'upkeep' || state.turn.step === 'draw' || state.turn.step === 'precombatMain')
      );
    case 'beforeEndOfCombat':
      return (
        state.turn.step !== 'endCombat' && state.turn.step !== 'postcombatMain' && state.turn.step !== 'end'
      );
    case 'duringAnyUpkeep':
      return state.turn.step === 'upkeep';
    case 'duringUpkeepIfUnenchanted':
      return (
        state.turn.step === 'upkeep' &&
        state.turn.active === controller &&
        !state.battlefield.some((oid) => {
          const obj = tryObject(state, oid);
          return obj?.attachedTo === sourceOid && hasSubtype(state, oid, 'Aura');
        })
      );
    case 'ifSelfNoDefender':
      return !characteristicsOf(state, sourceOid).keywordAbilities.some((k) => k.kind === 'defender');
    case 'ifSelfIsBlue':
      return characteristicsOf(state, sourceOid).colors.includes('U');
    case 'ifLifeAtLeastStartingPlus7':
      return playerOf(state, controller).life >= 27;
    case 'ifControlTenOrMoreSubtype':
      return (
        subtype !== undefined &&
        controlledBattlefield(state, controller).filter((oid) => hasSubtype(state, oid, subtype)).length >= 10
      );
    case 'ifOpponentDealtNoncombatDamageThisTurn':
      return (state.turn.damageDealtToPlayersThisTurn?.[opp] ?? 0) > 0;
    default:
      return true;
  }
}

interface ExtraCostResult {
  readonly trace: Trace;
  readonly paid: boolean;
  readonly numericValue: number;
  readonly sacrificedOid?: ObjectId;
  readonly exiledCardOid?: ObjectId;
}

function payExtraCost(
  trace: Trace,
  controller: PlayerId,
  sourceOid: ObjectId,
  extraCost: ExtraCost37b | undefined,
  opts: {
    readonly count?: number;
    readonly color?: Color;
    readonly colors?: readonly Color[];
    readonly subtype?: string;
    readonly chosenX?: number | null;
  },
): ExtraCostResult {
  if (extraCost === undefined) return { trace, paid: true, numericValue: opts.chosenX ?? 0 };
  const state = trace.state;
  const opp = opponentOf(controller);
  const cnt = opts.count ?? 1;

  switch (extraCost) {
    case 'removeAnyCounterSelf': {
      const obj = tryObject(state, sourceOid);
      if (!obj) return { trace, paid: false, numericValue: 0 };
      let remaining = cnt;
      let next = trace;
      for (const [k, v] of Object.entries(obj.counters) as [CounterKind, number][]) {
        if (remaining <= 0) break;
        const take = Math.min(v, remaining);
        if (take > 0) {
          next = removeCounters(next, sourceOid, k, take).trace;
          remaining -= take;
        }
      }
      return { trace: next, paid: remaining === 0, numericValue: cnt - remaining };
    }
    case 'removeAnyCounterControlled':
    case 'removeAnyCounterNonlandControlled':
    case 'removeAnyCounterOtherCreature':
    case 'removeAnyCounterArtifactCreatureLandPlaneswalker':
    case 'removePlusOneOrChargeControlled':
    case 'removeCountersAmongCreatures':
    case 'removePlusOneAmongArtifacts':
    case 'removeOilAmongPermanentsAndSacSelf':
    case 'removeTimeControlledOrSuspended': {
      let remaining = cnt;
      let next = trace;
      const candidates = controlledBattlefield(state, controller).filter((oid) => {
        if (extraCost === 'removeAnyCounterNonlandControlled') return !hasCardType(state, oid, 'land');
        if (extraCost === 'removeAnyCounterOtherCreature')
          return oid !== sourceOid && isCreatureObject(state, oid);
        if (extraCost === 'removeAnyCounterArtifactCreatureLandPlaneswalker') {
          return (
            hasCardType(state, oid, 'artifact') ||
            isCreatureObject(state, oid) ||
            hasCardType(state, oid, 'land') ||
            hasCardType(state, oid, 'planeswalker')
          );
        }
        if (extraCost === 'removeCountersAmongCreatures') return isCreatureObject(state, oid);
        if (extraCost === 'removePlusOneAmongArtifacts') return hasCardType(state, oid, 'artifact');
        return true;
      });
      for (const oid of candidates) {
        if (remaining <= 0) break;
        const obj = tryObject(next.state, oid);
        if (!obj) continue;
        for (const [k, v] of Object.entries(obj.counters) as [CounterKind, number][]) {
          if (remaining <= 0) break;
          if (extraCost === 'removePlusOneOrChargeControlled' && k !== 'plusOnePlusOne' && k !== 'charge')
            continue;
          if (extraCost === 'removePlusOneAmongArtifacts' && k !== 'plusOnePlusOne') continue;
          if (extraCost === 'removeOilAmongPermanentsAndSacSelf' && k !== 'oil') continue;
          if (extraCost === 'removeTimeControlledOrSuspended' && k !== 'time') continue;
          const take = Math.min(v, remaining);
          if (take > 0) {
            next = removeCounters(next, oid, k, take).trace;
            remaining -= take;
          }
        }
      }
      if (remaining > 0) return { trace, paid: false, numericValue: 0 };
      if (
        extraCost === 'removeOilAmongPermanentsAndSacSelf' &&
        isObjectOnBattlefield(next.state, sourceOid)
      ) {
        next = sacrificePermanent(next, sourceOid, controller);
      }
      return { trace: next, paid: true, numericValue: cnt };
    }
    case 'removeXTimeSelfAndExileSelf': {
      const avail = counterOf(state, sourceOid, 'time');
      const x = opts.chosenX ?? avail;
      let next = trace;
      if (x > 0 && avail >= x) next = removeCounters(next, sourceOid, 'time', x).trace;
      if (isObjectOnBattlefield(next.state, sourceOid)) next = moveObject(next, sourceOid, 'exile');
      return { trace: next, paid: true, numericValue: x };
    }
    case 'blight1':
    case 'putMinusOneOnControlledCreature': {
      const target = controlledBattlefield(state, controller).find((oid) => isCreatureObject(state, oid));
      if (target === undefined) return { trace, paid: false, numericValue: 0 };
      return { trace: placeCounters(trace, target, 'minusOneMinusOne', 1), paid: true, numericValue: 1 };
    }
    case 'putStunOnSelf':
      return { trace: placeCounters(trace, sourceOid, 'stun', 1), paid: true, numericValue: 1 };
    case 'putSoulOnSelf':
      return { trace: placeCounters(trace, sourceOid, 'soul', 1), paid: true, numericValue: 1 };
    case 'collectEvidence': {
      const gy = [...playerOf(state, controller).graveyard];
      let sum = 0;
      const toExile: ObjectId[] = [];
      for (const oid of gy) {
        if (sum >= cnt) break;
        const card = getCard(state, oid);
        if (!card) continue;
        toExile.push(oid);
        sum += cardManaValue(card);
      }
      if (sum < cnt) return { trace, paid: false, numericValue: 0 };
      let next = trace;
      for (const oid of toExile) next = moveObject(next, oid, 'exile');
      return { trace: next, paid: true, numericValue: sum };
    }
    case 'forage': {
      const food = controlledBattlefield(state, controller).find((oid) => hasSubtype(state, oid, 'Food'));
      if (food !== undefined) {
        return { trace: sacrificePermanent(trace, food, controller), paid: true, numericValue: 1 };
      }
      const gy = playerOf(state, controller).graveyard;
      if (gy.length < 3) return { trace, paid: false, numericValue: 0 };
      let next = trace;
      for (const oid of gy.slice(0, 3)) next = moveObject(next, oid, 'exile');
      return { trace: next, paid: true, numericValue: 3 };
    }
    case 'revealXColorFromHand': {
      const col = opts.color;
      const hand = playerOf(state, controller).hand;
      const matching = hand.filter((oid) => {
        const card = getCard(state, oid);
        if (!card) return false;
        return col === undefined || card.colors.includes(col);
      });
      return { trace, paid: true, numericValue: matching.length };
    }
    case 'revealTwoSharingColor': {
      const hand = playerOf(state, controller).hand;
      const counts = new Map<Color, number>();
      for (const oid of hand) {
        for (const c of getCard(state, oid)?.colors ?? []) {
          counts.set(c, (counts.get(c) ?? 0) + 1);
          if ((counts.get(c) ?? 0) >= 2) return { trace, paid: true, numericValue: 2 };
        }
      }
      return { trace, paid: false, numericValue: 0 };
    }
    case 'sacThreeColorCreatures': {
      const colors = opts.colors ?? [];
      const chosen: ObjectId[] = [];
      const mine = controlledBattlefield(state, controller);
      for (const col of colors) {
        const matches = (oid: ObjectId) =>
          !chosen.includes(oid) &&
          isCreatureObject(state, oid) &&
          characteristicsOf(state, oid).colors.includes(col);
        const cand = mine.find((oid) => oid !== sourceOid && matches(oid)) ?? mine.find(matches);
        if (cand === undefined) return { trace, paid: false, numericValue: 0 };
        chosen.push(cand);
      }
      let next = trace;
      for (const oid of chosen) next = sacrificePermanent(next, oid, controller);
      return { trace: next, paid: true, numericValue: chosen.length };
    }
    case 'sacAttachedEquipment':
    case 'sacAttachedAura': {
      const want = extraCost === 'sacAttachedEquipment' ? 'Equipment' : 'Aura';
      const att = controlledBattlefield(state, controller).find((oid) => {
        const obj = tryObject(state, oid);
        return obj?.attachedTo === sourceOid && hasSubtype(state, oid, want);
      });
      if (att === undefined) return { trace, paid: false, numericValue: 0 };
      return {
        trace: sacrificePermanent(trace, att, controller),
        paid: true,
        numericValue: 1,
        sacrificedOid: att,
      };
    }
    case 'sacArtifactWithMvX':
    case 'sacOtherCreatureWithMvX': {
      const cand = controlledBattlefield(state, controller).find((oid) =>
        extraCost === 'sacArtifactWithMvX'
          ? hasCardType(state, oid, 'artifact')
          : oid !== sourceOid && isCreatureObject(state, oid),
      );
      if (cand === undefined) return { trace, paid: false, numericValue: 0 };
      const card = getCard(state, cand);
      const mv = card ? cardManaValue(card) : 0;
      return {
        trace: sacrificePermanent(trace, cand, controller),
        paid: true,
        numericValue: mv,
        sacrificedOid: cand,
      };
    }
    case 'sacUpToThreePermanents': {
      const cands = controlledBattlefield(state, controller).slice(0, 3);
      const types = new Set<string>();
      let next = trace;
      for (const oid of cands) {
        const c = getCard(next.state, oid);
        if (c) for (const t of printedCardTypes(c)) types.add(t);
        next = sacrificePermanent(next, oid, controller);
      }
      return { trace: next, paid: true, numericValue: types.size };
    }
    case 'sacOneOrMoreArtifacts': {
      const arts = controlledBattlefield(state, controller).filter((oid) =>
        hasCardType(state, oid, 'artifact'),
      );
      if (arts.length === 0) return { trace, paid: false, numericValue: 0 };
      const chosen = arts.slice(0, Math.max(1, opts.chosenX ?? 1));
      let next = trace;
      for (const oid of chosen) next = sacrificePermanent(next, oid, controller);
      return { trace: next, paid: true, numericValue: chosen.length };
    }
    case 'sacChosenTypeCreature': {
      const chosenSub = tryObject(state, sourceOid)?.chosenCreatureType;
      const cand = controlledBattlefield(state, controller).find(
        (oid) =>
          isCreatureObject(state, oid) && (chosenSub === undefined || hasSubtype(state, oid, chosenSub)),
      );
      if (cand === undefined) return { trace, paid: false, numericValue: 0 };
      return {
        trace: sacrificePermanent(trace, cand, controller),
        paid: true,
        numericValue: 1,
        sacrificedOid: cand,
      };
    }
    case 'sacSelfAndAnyNumberNonSubtype': {
      let next = trace;
      let total = 0;
      if (isObjectOnBattlefield(next.state, sourceOid)) {
        next = sacrificePermanent(next, sourceOid, controller);
        total += 1;
      }
      const others = controlledBattlefield(next.state, controller).filter(
        (oid) =>
          isCreatureObject(next.state, oid) &&
          (opts.subtype === undefined || !hasSubtype(next.state, oid, opts.subtype)),
      );
      for (const oid of others) {
        next = sacrificePermanent(next, oid, controller);
        total += 1;
      }
      return { trace: next, paid: true, numericValue: total };
    }
    case 'sacAllLands': {
      let next = trace;
      const lands = controlledBattlefield(state, controller).filter((oid) => hasCardType(state, oid, 'land'));
      for (const oid of lands) next = sacrificePermanent(next, oid, controller);
      return { trace: next, paid: true, numericValue: lands.length };
    }
    case 'exileControlledCreature': {
      const cand = controlledBattlefield(state, controller).find((oid) => isCreatureObject(state, oid));
      if (cand === undefined) return { trace, paid: false, numericValue: 0 };
      return { trace: moveObject(trace, cand, 'exile'), paid: true, numericValue: 1, exiledCardOid: cand };
    }
    case 'exileOtherArtifactsTotalMvX': {
      const arts = controlledBattlefield(state, controller).filter(
        (oid) => oid !== sourceOid && hasCardType(state, oid, 'artifact'),
      );
      if (arts.length === 0) return { trace, paid: false, numericValue: 0 };
      const picked = arts[0]!;
      const c = getCard(state, picked);
      return {
        trace: moveObject(trace, picked, 'exile'),
        paid: true,
        numericValue: c ? cardManaValue(c) : 0,
      };
    }
    case 'exileTopLibrary': {
      const lib = playerOf(state, controller).library;
      if (lib.length < cnt) return { trace, paid: false, numericValue: 0 };
      let next = trace;
      for (const oid of lib.slice(0, cnt)) next = moveObject(next, oid, 'exile');
      return { trace: next, paid: true, numericValue: cnt };
    }
    case 'exileTopGraveyard': {
      const gy = playerOf(state, controller).graveyard;
      if (gy.length === 0) return { trace, paid: false, numericValue: 0 };
      const top = gy[gy.length - 1]!;
      return { trace: moveObject(trace, top, 'exile'), paid: true, numericValue: 1, exiledCardOid: top };
    }
    case 'exileAnyNumberGraveyard': {
      const gy = [...playerOf(state, controller).graveyard];
      let next = trace;
      for (const oid of gy) next = moveObject(next, oid, 'exile');
      return { trace: next, paid: true, numericValue: gy.length };
    }
    case 'exileTwoGraveyardAndSelf': {
      const gy = playerOf(state, controller).graveyard;
      if (gy.length < 2) return { trace, paid: false, numericValue: 0 };
      let next = trace;
      for (const oid of gy.slice(0, 2)) next = moveObject(next, oid, 'exile');
      if (isObjectOnBattlefield(next.state, sourceOid)) next = moveObject(next, sourceOid, 'exile');
      return { trace: next, paid: true, numericValue: 2 };
    }
    case 'exileTwoGyCreaturesAndSacSelf': {
      const creatures = playerOf(state, controller).graveyard.filter(
        (oid) => getCard(state, oid)?.kind === 'creature',
      );
      if (creatures.length < 2) return { trace, paid: false, numericValue: 0 };
      let next = trace;
      for (const oid of creatures.slice(0, 2)) next = moveObject(next, oid, 'exile');
      if (isObjectOnBattlefield(next.state, sourceOid))
        next = sacrificePermanent(next, sourceOid, controller);
      return { trace: next, paid: true, numericValue: 2, exiledCardOid: creatures[0]! };
    }
    case 'exileHandCard':
    case 'exileNonlandHandCard': {
      const hand = playerOf(state, controller).hand;
      const cand = hand.find((oid) =>
        extraCost === 'exileNonlandHandCard' ? getCard(state, oid)?.kind !== 'land' : true,
      );
      if (cand === undefined) return { trace, paid: false, numericValue: 0 };
      return { trace: moveObject(trace, cand, 'exile'), paid: true, numericValue: 1, exiledCardOid: cand };
    }
    case 'exileSelfAndFourArtifactCreaturesOrVehicles': {
      const others = controlledBattlefield(state, controller).filter(
        (oid) =>
          oid !== sourceOid &&
          ((hasCardType(state, oid, 'artifact') && isCreatureObject(state, oid)) ||
            hasSubtype(state, oid, 'Vehicle')),
      );
      if (others.length < 4) return { trace, paid: false, numericValue: 0 };
      let next = trace;
      if (isObjectOnBattlefield(next.state, sourceOid)) next = moveObject(next, sourceOid, 'exile');
      for (const oid of others.slice(0, 4)) next = moveObject(next, oid, 'exile');
      return { trace: next, paid: true, numericValue: 5 };
    }
    case 'putOpponentExiledIntoGy': {
      const exiled = state.exile.find((oid) => tryObject(state, oid)?.owner === opp);
      if (exiled === undefined) return { trace, paid: false, numericValue: 0 };
      return { trace: moveObject(trace, exiled, 'graveyard'), paid: true, numericValue: 1 };
    }
    case 'putLinkedExiledCreatureIntoGy': {
      const exiled = state.exile.find((oid) => getCard(state, oid)?.kind === 'creature');
      if (exiled === undefined) return { trace, paid: false, numericValue: 0 };
      return { trace: moveObject(trace, exiled, 'graveyard'), paid: true, numericValue: 1 };
    }
    case 'untapTappedCreatures':
    case 'untapTwoTappedBlueCreatures': {
      const want = extraCost === 'untapTwoTappedBlueCreatures' ? 2 : cnt;
      const cands = controlledBattlefield(state, controller).filter(
        (oid) =>
          isCreatureObject(state, oid) &&
          tryObject(state, oid)?.tapped === true &&
          (extraCost !== 'untapTwoTappedBlueCreatures' || characteristicsOf(state, oid).colors.includes('U')),
      );
      if (cands.length < want) return { trace, paid: false, numericValue: 0 };
      let next = trace;
      for (const oid of cands.slice(0, want)) next = untapObject(next, oid);
      return { trace: next, paid: true, numericValue: want };
    }
    case 'tapFiveAttackingNamed': {
      const srcName = tryObject(state, sourceOid)?.card.name;
      const attackers = new Set((state.combat?.attacks ?? []).map((a) => a.oid));
      const cands = controlledBattlefield(state, controller).filter(
        (oid) =>
          attackers.has(oid) &&
          tryObject(state, oid)?.tapped === false &&
          (srcName === undefined || tryObject(state, oid)?.card.name === srcName),
      );
      if (cands.length < 5) return { trace, paid: false, numericValue: 0 };
      let next = trace;
      for (const oid of cands.slice(0, 5)) next = tapObject(next, oid);
      return { trace: next, paid: true, numericValue: 5 };
    }
    case 'payHalfLifeRoundedUp': {
      const life = playerOf(state, controller).life;
      const pay = Math.ceil(Math.max(0, life) / 2);
      return { trace: loseLife(trace, controller, pay), paid: true, numericValue: pay };
    }
    case 'payXLife': {
      const x = Math.max(0, opts.chosenX ?? 0);
      if (playerOf(state, controller).life < x) return { trace, paid: false, numericValue: 0 };
      return { trace: x > 0 ? loseLife(trace, controller, x) : trace, paid: true, numericValue: x };
    }
    case 'discardLastDrawn':
    case 'discardLegendarySameName': {
      const hand = playerOf(state, controller).hand;
      if (hand.length === 0) return { trace, paid: false, numericValue: 0 };
      return {
        trace: discardFromHand(trace, controller, [hand[hand.length - 1]!], null),
        paid: true,
        numericValue: 1,
      };
    }
    case 'putSelfFromGyToLibraryBottom':
    case 'putSelfFromBattlefieldToLibraryBottom':
      return { trace: putOnLibrary(trace, sourceOid, 'bottom'), paid: true, numericValue: 1 };
    case 'exileOpponentsCountFromGy': {
      const gy = playerOf(state, controller).graveyard;
      if (gy.length < 1) return { trace, paid: false, numericValue: 0 };
      return { trace: moveObject(trace, gy[0]!, 'exile'), paid: true, numericValue: 1 };
    }
    case 'exileControlledSpell': {
      const stackItem = state.stack.find((s) => s.ability === null && s.controller === controller);
      if (stackItem === undefined) return { trace, paid: false, numericValue: 0 };
      const c = getCard(state, stackItem.oid);
      const nextStack = state.stack.filter((s) => s !== stackItem);
      const next = moveObject(withState(trace, { ...state, stack: nextStack }), stackItem.oid, 'exile');
      return {
        trace: next,
        paid: true,
        numericValue: c ? cardManaValue(c) : 0,
        exiledCardOid: stackItem.oid,
      };
    }
  }
}

// ---------------------------------------------------------------------------
// 1. pareto37bTokenCreate execution
// ---------------------------------------------------------------------------

function evalCondition37b(state: GameState, effect: TokenCreate37b, ctx: Ctx): boolean {
  const cond = effect.condition;
  if (cond === undefined) return true;
  const ctrl = ctx.controller;
  const opp = opponentOf(ctrl);
  const bf = controlledBattlefield(state, ctrl);
  switch (cond) {
    case 'ifControlArtifactAndEnchantment':
      return (
        bf.some((oid) => hasCardType(state, oid, 'artifact')) &&
        bf.some((oid) => hasCardType(state, oid, 'enchantment'))
      );
    case 'ifControlTwoSameNameNonlandNontoken': {
      const names = new Map<string, number>();
      for (const oid of bf) {
        const obj = tryObject(state, oid);
        if (!obj || obj.token || hasCardType(state, oid, 'land')) continue;
        const n = obj.card.name;
        names.set(n, (names.get(n) ?? 0) + 1);
        if ((names.get(n) ?? 0) >= 2) return true;
      }
      return false;
    }
    case 'ifControlExactlyThirteenPermanents':
      return bf.length === 13;
    case 'ifDevotionColorPairAtLeast7': {
      const colors = effect.conditionColors ?? ['W', 'B'];
      let dev = 0;
      for (const oid of bf) {
        const card = getCard(state, oid);
        if (!card || !('manaCost' in card) || !card.manaCost) continue;
        for (const c of colors) dev += card.manaCost[c] ?? 0;
      }
      return dev >= (effect.conditionThreshold ?? 7);
    }
    case 'ifLandEnteredAndPrimeLands': {
      const lands = bf.filter((oid) => hasCardType(state, oid, 'land')).length;
      const entered = (state.turn.landsEnteredThisTurnByPlayer?.[ctrl] ?? 0) > 0;
      return entered && isPrime(lands);
    }
    case 'ifCastCreatureAndNoncreatureThisTurn':
      return (state.turn.spellNamesCastThisTurn?.length ?? 0) >= 2;
    case 'ifGained3OrMoreLifeThisTurn':
      return (state.turn.lifeGainedThisTurn?.[ctrl] ?? 0) >= 3;
    case 'ifDrawn3OrMoreCardsThisTurn':
      return (state.turn.cardsDrawnThisTurn?.[ctrl] ?? 0) >= 3;
    case 'ifOpponentDealtExcessDamageThisTurn':
      return (state.turn.damageDealtToPlayersThisTurn?.[opp] ?? 0) > 0;
    case 'ifAttackedWithPower6OrGreater': {
      const total = (state.combat?.attacks ?? []).reduce(
        (acc, a) =>
          controllerOf(state, a.oid) === ctrl ? acc + Math.max(0, powerOf(state, a.oid) ?? 0) : acc,
        0,
      );
      return total >= 6;
    }
    case 'ifAttackedThisTurn':
      return (state.turn.attackersDeclaredCountThisTurn?.[ctrl] ?? 0) > 0;
    case 'ifLost2OrMoreLifeThisTurn':
      return (state.turn.lifeLostThisTurn?.[ctrl] ?? 0) >= 2;
    case 'ifSelfTapped':
      return tryObject(state, ctx.sourceOid)?.tapped === true;
    case 'ifSelfUntapped':
      return tryObject(state, ctx.sourceOid)?.tapped === false;
    case 'ifDontControlNamed':
      return (
        effect.conditionName === undefined ||
        !bf.some((oid) => tryObject(state, oid)?.card.name === effect.conditionName)
      );
    case 'ifSourceCountersAtLeast':
      return (
        effect.conditionCounter !== undefined &&
        counterOf(state, ctx.sourceOid, effect.conditionCounter) >= (effect.conditionThreshold ?? 1)
      );
    case 'ifThreshold':
      return playerOf(state, ctrl).graveyard.length >= 7;
    case 'ifMonarch':
      return state.monarch === ctrl;
    case 'ifTargetPlayerIsYou':
      return ctx.target?.kind === 'player' && ctx.target.player === ctrl;
    case 'ifTriggeringGreaterPowerOrToughnessThanSelf': {
      const trigOid = ctx.triggeringCreature;
      if (trigOid === undefined) return false;
      return (
        (powerOf(state, trigOid) ?? 0) > (powerOf(state, ctx.sourceOid) ?? 0) ||
        (toughnessOf(state, trigOid) ?? 0) > (toughnessOf(state, ctx.sourceOid) ?? 0)
      );
    }
    default:
      return true;
  }
}

function resolveCount37b(state: GameState, effect: TokenCreate37b, ctx: Ctx, dynFromPre: number): number {
  const c = effect.count;
  if (c === undefined) return 1;
  if (typeof c === 'number') return c;
  const ctrl = ctx.controller;
  const bf = controlledBattlefield(state, ctrl);
  switch (c) {
    case 'chosenX':
      return Math.max(0, ctx.x ?? dynFromPre);
    case 'thatMany':
    case 'exiledCardPower':
    case 'milledCardManaValue':
    case 'sacrificedCreaturePower':
    case 'sacrificedCreatureToughness':
    case 'removedCounters':
    case 'excessDamage':
    case 'payXLifeUpToSpellMv':
    case 'payXUpToLifeLostThisTurn':
    case 'payOneOrMoreEnergy':
    case 'payManaAnyNumberTimes':
      return Math.max(0, dynFromPre);
    case 'twicePaidCount':
      return Math.max(0, dynFromPre * 2);
    case 'differentlyNamedLandsYouControl': {
      const names = new Set<string>();
      for (const oid of bf) {
        if (hasCardType(state, oid, 'land')) {
          const name = getCard(state, oid)?.name;
          if (name !== undefined) names.add(name);
        }
      }
      return names.size;
    }
    case 'legendaryCreaturesYouControl':
      return bf.filter(
        (oid) =>
          isCreatureObject(state, oid) && (getCard(state, oid)?.supertypes?.includes('legendary') ?? false),
      ).length;
    case 'countersAmongCreaturesTargetPlayerControls': {
      const targetPlayer = ctx.target?.kind === 'player' ? ctx.target.player : ctrl;
      let total = 0;
      for (const oid of controlledBattlefield(state, targetPlayer)) {
        if (!isCreatureObject(state, oid)) continue;
        const obj = tryObject(state, oid);
        if (!obj) continue;
        for (const v of Object.values(obj.counters)) total += v;
      }
      return total;
    }
    case 'distinctKeywordsAmongControlledCreatures': {
      const seen = new Set<string>();
      const tracked = new Set([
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
      ]);
      for (const oid of bf) {
        if (!isCreatureObject(state, oid)) continue;
        const ch = characteristicsOf(state, oid);
        for (const k of ch.keywords) if (tracked.has(k)) seen.add(k);
        for (const ka of ch.keywordAbilities) if (tracked.has(ka.kind)) seen.add(ka.kind);
      }
      return seen.size;
    }
    case 'commanderCastCount':
    case 'manaFromCaveSpent':
    case 'cardsDiscardedThisTurn':
    case 'opponentsCount':
      return 1;
    case 'opponentsWithLessLifeThanYou': {
      const opp = opponentOf(ctrl);
      return playerOf(state, opp).life < playerOf(state, ctrl).life ? 1 : 0;
    }
    case 'countersOnSource':
      return effect.preCounter !== undefined
        ? counterOf(state, ctx.sourceOid, effect.preCounter)
        : Object.values(tryObject(state, ctx.sourceOid)?.counters ?? {}).reduce((a, b) => a + b, 0);
    case 'countersOnTriggering': {
      const trig = ctx.triggeringCreature;
      return trig !== undefined ? counterOf(state, trig, 'plusOnePlusOne') : 0;
    }
    case 'tappedArtifactsAndCreaturesYouControl':
      return bf.filter(
        (oid) =>
          tryObject(state, oid)?.tapped === true &&
          (hasCardType(state, oid, 'artifact') || isCreatureObject(state, oid)),
      ).length;
    case 'attackingNonSubtypeCreatures': {
      const sub = effect.conditionSubtype ?? 'Faerie';
      return (state.combat?.attacks ?? []).filter((a) => !hasSubtype(state, a.oid, sub)).length;
    }
    case 'otherCreaturesYouControl':
      return bf.filter((oid) => oid !== ctx.sourceOid && isCreatureObject(state, oid)).length;
    case 'creaturesYouControl':
      return bf.filter((oid) => isCreatureObject(state, oid)).length;
    case 'artifactsYouControl':
      return bf.filter((oid) => hasCardType(state, oid, 'artifact')).length;
    case 'landsYouControl':
      return bf.filter((oid) => hasCardType(state, oid, 'land')).length;
  }
}

function applyPareto37bTokenCreate(effect: TokenCreate37b, ctx: Ctx): Trace {
  const trace = ctx.trace;
  const ctrl = ctx.controller;
  const opp = opponentOf(ctrl);
  if (
    !checkExtraRestriction(trace.state, ctrl, ctx.sourceOid, effect.extraRestriction, effect.conditionSubtype)
  ) {
    return trace;
  }
  const costRes = payExtraCost(trace, ctrl, ctx.sourceOid, effect.extraCost, {
    ...(effect.extraCostCount !== undefined ? { count: effect.extraCostCount } : {}),
    ...(effect.extraCostSubtype !== undefined ? { subtype: effect.extraCostSubtype } : {}),
    chosenX: ctx.x,
  });
  if (!costRes.paid) return trace;
  let next = costRes.trace;
  let dynVal = costRes.numericValue;

  switch (effect.mode) {
    case 'thresholdBoardWipeOrToken': {
      const hasThreshold = playerOf(next.state, ctrl).graveyard.length >= 7;
      const creatures = next.state.battlefield.filter((oid) => isCreatureObject(next.state, oid));
      for (const oid of creatures) {
        if (isObjectOnBattlefield(next.state, oid)) {
          next = destroyPermanent(next, oid, 'destroyEffect', true);
        }
      }
      if (hasThreshold) {
        const spiritSpec: TokenSpec = {
          name: 'Spirit',
          power: 1,
          toughness: 1,
          colors: ['W'],
          subtypes: ['Spirit'],
          keywords: ['flying'],
        };
        next = createToken(next, ctrl, spiritSpec);
        next = createToken(next, ctrl, spiritSpec);
      }
      return next;
    }
    case 'xDamageArtifactSweepToken': {
      const x = Math.max(0, ctx.x ?? 0);
      if (x > 0) {
        const nonFlyers = next.state.battlefield.filter(
          (oid) =>
            isCreatureObject(next.state, oid) &&
            !characteristicsOf(next.state, oid).keywords.includes('flying'),
        );
        const dmg: DamageInstance[] = nonFlyers.map((oid) =>
          noncombatDamage(ctx.sourceOid, ctrl, { kind: 'permanent', oid }, x),
        );
        if (dmg.length > 0) next = applyDamage(next, dmg);
      }
      if (x >= 4) {
        for (const oid of next.state.battlefield.filter((o) => hasCardType(next.state, o, 'artifact'))) {
          if (isObjectOnBattlefield(next.state, oid)) next = destroyPermanent(next, oid, 'destroyEffect');
        }
      }
      if (x >= 8 && effect.token !== undefined) {
        next = createSingleToken37b(next, ctrl, effect.token, x, ctx.sourceOid).trace;
      }
      return next;
    }
    case 'exileXTargetsInvestigateReturnEot': {
      const x = Math.max(0, ctx.x ?? 0);
      const tOid = targetOidOf(ctx.target);
      if (tOid !== undefined && isObjectOnBattlefield(next.state, tOid))
        next = moveObject(next, tOid, 'exile');
      for (let i = 0; i < x; i += 1) next = createToken(next, ctrl, STANDARD_CLUE_TOKEN);
      return next;
    }
    case 'dividedDamageDiesPopulate': {
      const x = Math.max(0, ctx.x ?? 0);
      const tOid = targetOidOf(ctx.target);
      if (x > 0 && tOid !== undefined && isObjectOnBattlefield(next.state, tOid)) {
        next = applyDamage(next, [noncombatDamage(ctx.sourceOid, ctrl, { kind: 'permanent', oid: tOid }, x)]);
      }
      return next;
    }
    case 'forEachOpponentTargetDamageToken': {
      const x = Math.max(0, ctx.x ?? 0);
      const tOid = targetOidOf(ctx.target);
      if (x > 0 && tOid !== undefined && isObjectOnBattlefield(next.state, tOid)) {
        next = applyDamage(next, [noncombatDamage(ctx.sourceOid, ctrl, { kind: 'permanent', oid: tOid }, x)]);
        if (effect.token !== undefined)
          next = createSingleToken37b(next, ctrl, effect.token, 1, ctx.sourceOid).trace;
      }
      return next;
    }
    case 'exileTopColorCreateTokens': {
      const x = Math.max(0, ctx.x ?? 0);
      const targetPlayer = ctx.target?.kind === 'player' ? ctx.target.player : opp;
      const lib = playerOf(next.state, targetPlayer).library.slice(0, x);
      let matched = 0;
      for (const oid of lib) {
        if (getCard(next.state, oid)?.colors.includes('U')) matched += 1;
        next = moveObject(next, oid, 'exile');
      }
      if (effect.token !== undefined) {
        for (let i = 0; i < matched; i += 1)
          next = createSingleToken37b(next, ctrl, effect.token, 1, ctx.sourceOid).trace;
      }
      return next;
    }
    case 'choosePredefined':
      return createPredefinedToken(next, ctrl, effect.chooseTokens?.[0] ?? 'Clue', false).trace;
    case 'millCardTypeBranch': {
      const beforeGy = new Set(playerOf(next.state, ctrl).graveyard);
      next = millCards(next, ctrl, 1);
      const milled = playerOf(next.state, ctrl).graveyard.find((oid) => !beforeGy.has(oid));
      if (milled === undefined) return next;
      const kind = getCard(next.state, milled)?.kind;
      if (kind === 'land' && effect.token)
        return createSingleToken37b(next, ctrl, effect.token, 1, ctx.sourceOid).trace;
      if (kind === 'creature' && effect.extraToken) {
        return createSingleToken37b(next, ctrl, effect.extraToken, 1, ctx.sourceOid).trace;
      }
      if (effect.thirdToken)
        return createSingleToken37b(next, ctrl, effect.thirdToken, 1, ctx.sourceOid).trace;
      return next;
    }
    case 'searchOrFallbackToken': {
      const sub = effect.conditionSubtype ?? 'Food';
      const found = playerOf(next.state, ctrl).library.find((oid) => {
        const c = getCard(next.state, oid);
        return c !== undefined && 'subtypes' in c && Array.isArray(c.subtypes) && c.subtypes.includes(sub);
      });
      if (found !== undefined) {
        next = moveObject(next, found, 'hand');
        return shuffleLibrary(next, ctrl);
      }
      next = shuffleLibrary(next, ctrl);
      return effect.token ? createSingleToken37b(next, ctrl, effect.token, 1, ctx.sourceOid).trace : next;
    }
    case 'lookTopLandOrToken': {
      const top = playerOf(next.state, ctrl).library[0];
      if (top !== undefined && getCard(next.state, top)?.kind === 'land') {
        next = moveObject(next, top, 'battlefield');
        return tapObject(next, top);
      }
      return effect.token ? createSingleToken37b(next, ctrl, effect.token, 1, ctx.sourceOid).trace : next;
    }
    case 'exileTopLandOrCast': {
      const top = playerOf(next.state, ctrl).library[0];
      if (top === undefined) return next;
      const isLand = getCard(next.state, top)?.kind === 'land';
      next = moveObject(next, top, 'exile');
      if (isLand && effect.token)
        next = createSingleToken37b(next, ctrl, effect.token, 1, ctx.sourceOid).trace;
      return next;
    }
    case 'exileOpponentTopCastOrFree': {
      const targetPlayer = ctx.target?.kind === 'player' ? ctx.target.player : opp;
      const top = playerOf(next.state, targetPlayer).library[0];
      if (top !== undefined) next = moveObject(next, top, 'exile');
      if (effect.token) next = createSingleToken37b(next, ctrl, effect.token, 1, ctx.sourceOid).trace;
      return next;
    }
    case 'castLesserMvOrToken':
      return effect.token ? createSingleToken37b(next, ctrl, effect.token, 1, ctx.sourceOid).trace : next;
    case 'opponentMayLetYouCreateOrCounters':
      return isObjectOnBattlefield(next.state, ctx.sourceOid)
        ? placeCounters(next, ctx.sourceOid, 'plusOnePlusOne', effect.preAmount ?? 2)
        : next;
    case 'opponentMayDamageOrYouCreate':
      return effect.token ? createSingleToken37b(next, ctrl, effect.token, 1, ctx.sourceOid).trace : next;
    case 'opponentMayTapToTapSelfAndCreate':
      return next;
    case 'temptingOffer': {
      next = drawCards(next, ctrl, 1);
      if (effect.token) next = createSingleToken37b(next, ctrl, effect.token, 1, ctx.sourceOid).trace;
      return next;
    }
    case 'councilVote': {
      if (effect.token) next = createSingleToken37b(next, ctrl, effect.token, 1, ctx.sourceOid).trace;
      if (effect.voteCounterKind && isObjectOnBattlefield(next.state, ctx.sourceOid)) {
        next = placeCounters(next, ctx.sourceOid, effect.voteCounterKind, 1);
      }
      return next;
    }
    case 'parley': {
      let lands = 0;
      let nonlands = 0;
      for (const p of [0, 1] as const) {
        const top = playerOf(next.state, p).library[0];
        if (top === undefined) continue;
        if (getCard(next.state, top)?.kind === 'land') lands += 1;
        else nonlands += 1;
      }
      if (effect.token) {
        for (let i = 0; i < lands; i += 1)
          next = createSingleToken37b(next, ctrl, effect.token, 1, ctx.sourceOid).trace;
      }
      if (nonlands > 0) {
        next = appendContinuous(next, [
          mkPtModEffect(
            ctx.sourceOid,
            objectFilter({ controller: ctrl, cardTypes: ['creature'] }),
            'endOfTurn',
            nonlands,
            nonlands,
          ),
        ]);
      }
      next = drawCards(next, ctrl, 1);
      return drawCards(next, opp, 1);
    }
    case 'recruit': {
      next = drawCards(next, ctrl, 1);
      const hand = playerOf(next.state, ctrl).hand;
      if (hand.length === 0) return next;
      const toDiscard = hand[hand.length - 1]!;
      const isNonland = getCard(next.state, toDiscard)?.kind !== 'land';
      next = discardFromHand(next, ctrl, [toDiscard], null);
      if (isNonland) {
        next = createToken(next, ctrl, {
          name: 'Human Soldier',
          power: 1,
          toughness: 1,
          colors: ['W'],
          subtypes: ['Human', 'Soldier'],
          keywords: [],
        });
      }
      return next;
    }
    case 'kinship': {
      const top = playerOf(next.state, ctrl).library[0];
      if (top === undefined) return next;
      const srcSubs = new Set(characteristicsOf(next.state, ctx.sourceOid).subtypes);
      const topCard = getCard(next.state, top);
      const topSubs =
        topCard && 'subtypes' in topCard && Array.isArray(topCard.subtypes) ? topCard.subtypes : [];
      if (topSubs.some((s) => srcSubs.has(s)) && effect.token) {
        next = createSingleToken37b(next, ctrl, effect.token, 1, ctx.sourceOid).trace;
      }
      return next;
    }
    case 'doomForetold': {
      const active = next.state.turn.active;
      const cand = controlledBattlefield(next.state, active).find((oid) => {
        const obj = tryObject(next.state, oid);
        return obj !== undefined && !obj.token && !hasCardType(next.state, oid, 'land');
      });
      if (cand !== undefined) return sacrificePermanent(next, cand, active);
      const hand = playerOf(next.state, active).hand;
      if (hand.length > 0) next = discardFromHand(next, active, [hand[0]!], null);
      next = loseLife(next, active, 2);
      next = drawCards(next, ctrl, 1);
      next = gainLife(next, ctrl, 2, false);
      next = createToken(next, ctrl, {
        name: 'Knight',
        power: 2,
        toughness: 2,
        colors: ['W'],
        subtypes: ['Knight'],
        keywords: ['vigilance'],
      });
      if (isObjectOnBattlefield(next.state, ctx.sourceOid))
        next = sacrificePermanent(next, ctx.sourceOid, ctrl);
      return next;
    }
    case 'survivalDrawOrToken': {
      if (effect.condition && !evalCondition37b(next.state, effect, ctx)) return next;
      const sub = effect.conditionSubtype ?? 'Glimmer';
      if (controlledBattlefield(next.state, ctrl).some((oid) => hasSubtype(next.state, oid, sub))) {
        return drawCards(next, ctrl, 1);
      }
      return effect.token ? createSingleToken37b(next, ctrl, effect.token, 1, ctx.sourceOid).trace : next;
    }
    case 'createOrPutCounterIfControlSubtype': {
      const sub = effect.conditionSubtype ?? 'Snail';
      const existing = controlledBattlefield(next.state, ctrl).find((oid) =>
        hasSubtype(next.state, oid, sub),
      );
      if (existing !== undefined) return placeCounters(next, existing, 'plusOnePlusOne', 1);
      return effect.token ? createSingleToken37b(next, ctrl, effect.token, 1, ctx.sourceOid).trace : next;
    }
    case 'rollDieCreateOrBonus': {
      const baseCount = typeof effect.count === 'number' ? effect.count : 2;
      if (effect.token) {
        for (let i = 0; i < baseCount; i += 1)
          next = createSingleToken37b(next, ctrl, effect.token, 1, ctx.sourceOid).trace;
      }
      const roll = ((next.state.nextId + next.state.turn.number) % 6) + 1;
      const sub = effect.conditionSubtype ?? 'Robot';
      const subCount = controlledBattlefield(next.state, ctrl).filter((oid) =>
        hasSubtype(next.state, oid, sub),
      ).length;
      if (roll <= subCount && effect.token)
        next = createSingleToken37b(next, ctrl, effect.token, 1, ctx.sourceOid).trace;
      return next;
    }
    case 'flipCoinWinCreate': {
      const win = (next.state.nextId + next.state.turn.number) % 2 === 0;
      if (win && effect.token) {
        const cnt = typeof effect.count === 'number' ? effect.count : 1;
        for (let i = 0; i < cnt; i += 1)
          next = createSingleToken37b(next, ctrl, effect.token, 1, ctx.sourceOid).trace;
      }
      return next;
    }
    case 'eachPlayerDiscardDrawTokenPump': {
      let creatureDiscarded = false;
      let noncreatureDiscarded = false;
      for (const p of [ctrl, opp] as const) {
        const hand = playerOf(next.state, p).hand;
        if (hand.length === 0) continue;
        const cardOid = hand[hand.length - 1]!;
        if (getCard(next.state, cardOid)?.kind === 'creature') creatureDiscarded = true;
        else noncreatureDiscarded = true;
        next = discardFromHand(next, p, [cardOid], null);
        next = drawCards(next, p, 1);
      }
      if (creatureDiscarded && effect.token)
        next = createSingleToken37b(next, ctrl, effect.token, 1, ctx.sourceOid).trace;
      if (noncreatureDiscarded && effect.conditionSubtype) {
        for (const oid of controlledBattlefield(next.state, ctrl)) {
          if (hasSubtype(next.state, oid, effect.conditionSubtype))
            next = placeCounters(next, oid, 'plusOnePlusOne', 1);
        }
      }
      return next;
    }
    case 'smugglersShare': {
      if ((next.state.turn.cardsDrawnThisTurn?.[opp] ?? 0) >= 2) next = drawCards(next, ctrl, 1);
      if ((next.state.turn.landsEnteredThisTurnByPlayer?.[opp] ?? 0) >= 2) {
        next = createToken(next, ctrl, STANDARD_TREASURE_TOKEN);
      }
      return next;
    }
    case 'createTokenRepeatIfExileGy':
      return effect.token ? createSingleToken37b(next, ctrl, effect.token, 1, ctx.sourceOid).trace : next;
    case 'amassCompound': {
      let amassN = effect.preAmount ?? 1;
      let recipient: PlayerId = ctrl;
      if (effect.preAction === 'attachTargetEquipmentToSelf') {
        const eq = targetOidOf(ctx.target);
        if (eq !== undefined && isObjectOnBattlefield(next.state, eq)) {
          next = attachEquipmentByEffect(next, eq, ctx.sourceOid);
        }
        amassN = next.state.battlefield.filter((oid) => {
          const obj = tryObject(next.state, oid);
          return obj?.attachedTo === ctx.sourceOid && hasSubtype(next.state, oid, 'Equipment');
        }).length;
      } else if (effect.preAction === 'millTargetThree') {
        const tp = ctx.target?.kind === 'player' ? ctx.target.player : opp;
        next = millCards(next, tp, 3);
        amassN = playerOf(next.state, tp).graveyard.filter((oid) => {
          const k = getCard(next.state, oid)?.kind;
          return k === 'instant' || k === 'sorcery';
        }).length;
      } else if (effect.preAction === 'destroyOtherTargetCreature') {
        const tOid = targetOidOf(ctx.target);
        if (tOid !== undefined && isObjectOnBattlefield(next.state, tOid)) {
          recipient = controllerOf(next.state, tOid);
          amassN = Math.max(0, powerOf(next.state, tOid) ?? 0);
          next = destroyPermanent(next, tOid, 'destroyEffect');
          if (recipient === ctrl) next = drawCards(next, ctrl, 1);
        }
      } else if (effect.preAction === 'sacOtherDealPowerDamage') {
        const fodder = controlledBattlefield(next.state, ctrl).find(
          (oid) => oid !== ctx.sourceOid && isCreatureObject(next.state, oid),
        );
        const tOid = targetOidOf(ctx.target);
        if (fodder !== undefined && tOid !== undefined && isObjectOnBattlefield(next.state, tOid)) {
          const dmgAmt = Math.max(0, powerOf(next.state, fodder) ?? 0);
          const lethal = Math.max(
            0,
            (toughnessOf(next.state, tOid) ?? 0) - (tryObject(next.state, tOid)?.damage ?? 0),
          );
          next = sacrificePermanent(next, fodder, ctrl);
          next = applyDamage(next, [
            noncombatDamage(ctx.sourceOid, ctrl, { kind: 'permanent', oid: tOid }, dmgAmt),
          ]);
          amassN = Math.max(0, dmgAmt - lethal);
        } else {
          amassN = 0;
        }
      }
      if (amassN <= 0) return next;
      const sub = effect.amassSubtype ?? 'Orc';
      let army = controlledBattlefield(next.state, recipient).find((oid) =>
        hasSubtype(next.state, oid, 'Army'),
      );
      if (army === undefined) {
        const before = new Set(next.state.battlefield);
        next = createToken(next, recipient, {
          name: `${sub} Army`,
          power: 0,
          toughness: 0,
          colors: ['B'],
          subtypes: [sub, 'Army'],
          keywords: [],
        });
        army = next.state.battlefield.find((oid) => !before.has(oid));
      }
      if (army !== undefined) next = placeCounters(next, army, 'plusOnePlusOne', amassN);
      return next;
    }
    case 'endureX': {
      const x = Math.max(0, ctx.x ?? 0);
      if (x <= 0) return next;
      if (isObjectOnBattlefield(next.state, ctx.sourceOid))
        return placeCounters(next, ctx.sourceOid, 'plusOnePlusOne', x);
      return createToken(next, ctrl, {
        name: 'Spirit',
        power: x,
        toughness: x,
        colors: ['W'],
        subtypes: ['Spirit'],
        keywords: [],
      });
    }
    case 'incubateXTimes': {
      const x = Math.max(0, ctx.x ?? 0);
      const counters = effect.preAmount ?? 3;
      for (let i = 0; i < x; i += 1) {
        const before = new Set(next.state.battlefield);
        const incCard: ArtifactCard = {
          id: `token:incubator:${next.state.nextId}`,
          name: 'Incubator',
          kind: 'artifact',
          rarity: 'common',
          set: TOKEN_SET_REF,
          manaCost: ZERO_MANA_COST,
          colors: [],
          supertypes: [],
          subtypes: ['Incubator'],
          keywords: [],
          effects: [],
          costReduction: null,
          abilities: [],
        };
        next = createCopiedToken(next, ctrl, incCard);
        const created = next.state.battlefield.find((oid) => !before.has(oid));
        if (created !== undefined) next = placeCounters(next, created, 'plusOnePlusOne', counters);
      }
      return next;
    }
    case 'investigateAndDebuffUnsuspect': {
      next = createToken(next, ctrl, STANDARD_CLUE_TOKEN);
      return appendContinuous(next, [
        mkPtModEffect(
          ctx.sourceOid,
          objectFilter({ controller: opp, cardTypes: ['creature'] }),
          'endOfTurn',
          -2,
          0,
        ),
      ]);
    }
    case 'exileWithSuspendThenInvestigate':
      return createToken(next, ctrl, STANDARD_CLUE_TOKEN);
    case 'attackPutEggDieDrawToken': {
      const tOid = targetOidOf(ctx.target);
      if (tOid !== undefined && isObjectOnBattlefield(next.state, tOid))
        next = placeCounters(next, tOid, 'egg', 1);
      return next;
    }
    case 'donateAndCreateWithCounters': {
      const tOid = targetOidOf(ctx.target);
      if (tOid !== undefined && isObjectOnBattlefield(next.state, tOid)) {
        next = appendContinuous(next, [
          mkControlEffect(ctx.sourceOid, onlyObject(tOid), 'whileSubjectRemains', opp),
        ]);
        if (effect.token) {
          const res = createSingleToken37b(next, ctrl, effect.token, 1, ctx.sourceOid);
          next = res.trace;
          if (res.created !== undefined) {
            const donatedCount = next.state.battlefield.filter(
              (oid) => tryObject(next.state, oid)?.owner === ctrl && controllerOf(next.state, oid) === opp,
            ).length;
            if (donatedCount > 0) next = placeCounters(next, res.created, 'plusOnePlusOne', donatedCount);
          }
        }
      }
      return next;
    }
    case 'createAndSacArtifactPod':
      return effect.token ? createSingleToken37b(next, ctrl, effect.token, 1, ctx.sourceOid).trace : next;
    case 'createAndTransformIfThreshold': {
      if (effect.condition && !evalCondition37b(next.state, effect, ctx)) return next;
      if (
        effect.preAction === 'putCounterOnSelf' &&
        effect.preCounter &&
        isObjectOnBattlefield(next.state, ctx.sourceOid)
      ) {
        next = placeCounters(next, ctx.sourceOid, effect.preCounter, 1);
      }
      if (effect.preAction === 'lookTopRevealArtifactOrCreature') {
        const top = playerOf(next.state, ctrl).library[0];
        if (top !== undefined) {
          const k = getCard(next.state, top)?.kind;
          if (k === 'artifact' || k === 'creature') {
            next = moveObject(next, top, 'hand');
            if (effect.token) next = createSingleToken37b(next, ctrl, effect.token, 1, ctx.sourceOid).trace;
            if (isObjectOnBattlefield(next.state, ctx.sourceOid)) {
              const cur = tryObject(next.state, ctx.sourceOid);
              const flipped = cur ? flippedPermanent(cur) : null;
              if (flipped) next = withState(next, putObject(next.state, flipped));
            }
          }
        }
        return next;
      }
      if (effect.token) next = createSingleToken37b(next, ctrl, effect.token, 1, ctx.sourceOid).trace;
      if (
        effect.postAction === 'putCounterOnSelfAfter' &&
        effect.preCounter &&
        isObjectOnBattlefield(next.state, ctx.sourceOid)
      ) {
        next = placeCounters(next, ctx.sourceOid, effect.preCounter, 1);
      }
      const threshold = effect.conditionThreshold ?? 3;
      const reached =
        effect.conditionCounter !== undefined
          ? counterOf(next.state, ctx.sourceOid, effect.conditionCounter) >= threshold
          : effect.conditionSubtype !== undefined
            ? controlledBattlefield(next.state, ctrl).filter((oid) =>
                hasSubtype(next.state, oid, effect.conditionSubtype!),
              ).length >= threshold
            : false;
      if (reached && isObjectOnBattlefield(next.state, ctx.sourceOid)) {
        if (effect.conditionCounter !== undefined && effect.preAction === 'removeAllCountersFromSelf') {
          next = removeAllCounters(next, ctx.sourceOid);
        }
        const cur = tryObject(next.state, ctx.sourceOid);
        const flipped = cur ? flippedPermanent(cur) : null;
        if (flipped) next = withState(next, putObject(next.state, flipped));
      }
      return next;
    }
    case 'resolutionCountBranch': {
      const key = `${ctx.sourceOid}:0:0`;
      const count = (next.state.turn.abilityResolutionsThisTurn?.[key] ?? 0) + 1;
      if (effect.preAmount === 3) {
        if (count === 1) return gainLife(next, ctrl, 2, false);
        if (count === 2) return loseLife(next, opp, 2);
        if (count === 3 && effect.token)
          return createSingleToken37b(next, ctrl, effect.token, 1, ctx.sourceOid).trace;
        return next;
      }
      return count <= 2 && effect.token
        ? createSingleToken37b(next, ctrl, effect.token, 1, ctx.sourceOid).trace
        : next;
    }
    case 'damageDealtToYouDestroyCreateToken':
    case 'sacBlockerAtEocControllerCreatesToken':
      return next;
    case 'grantTempTokenDeathOrCombatTrigger': {
      const tOid = targetOidOf(ctx.target);
      if (tOid === undefined || !isObjectOnBattlefield(next.state, tOid)) return next;
      if (
        effect.grantKind === 'gainControlUntapHasteMyriad' ||
        effect.grantKind === 'gainControlUntapTrampleHasteTreasureTrigger'
      ) {
        next = appendContinuous(next, [
          mkControlEffect(ctx.sourceOid, onlyObject(tOid), 'endOfTurn', ctrl),
          mkAbilityEffect(ctx.sourceOid, onlyObject(tOid), 'endOfTurn', {
            addKeywords:
              effect.grantKind === 'gainControlUntapTrampleHasteTreasureTrigger'
                ? ['trample', 'haste']
                : ['haste'],
            ...(effect.grantKind === 'gainControlUntapHasteMyriad'
              ? { addKeywordAbilities: [{ kind: 'myriad' }] }
              : {
                  addAbilities: [
                    {
                      kind: 'triggered',
                      condition: 'selfDealsCombatDamageToPlayer',
                      effects: [
                        {
                          kind: 'createToken',
                          token: { ...STANDARD_TREASURE_TOKEN, entersTapped: true },
                          count: 1,
                        },
                      ],
                    },
                  ],
                }),
          }),
        ]);
        return untapObject(next, tOid);
      }
      if (effect.grantKind === 'vampireBecomesDemonWithDeathToken') {
        return appendContinuous(next, [
          mkTypeChangeEffect(ctx.sourceOid, onlyObject(tOid), 'whileSubjectRemains', {
            addSubtypes: ['Demon'],
          }),
          mkAbilityEffect(ctx.sourceOid, onlyObject(tOid), 'whileSubjectRemains', {
            addAbilities: [
              {
                kind: 'triggered',
                condition: 'selfDies',
                effects: [
                  { kind: 'drawCards', count: 1, target: { kind: 'noTarget' } },
                  {
                    kind: 'createToken',
                    count: 1,
                    token: {
                      name: 'Vampire Demon',
                      power: 4,
                      toughness: 3,
                      colors: ['W', 'B'],
                      subtypes: ['Vampire', 'Demon'],
                      keywords: ['flying'],
                      entersTapped: true,
                    },
                  },
                ],
              },
            ],
          }),
        ]);
      }
      return next;
    }
    case 'destroyTargetAndControllerCreatesToken': {
      const tOid = targetOidOf(ctx.target);
      if (tOid === undefined || !isObjectOnBattlefield(next.state, tOid)) return next;
      const recipient = controllerOf(next.state, tOid);
      next = destroyPermanent(next, tOid, 'destroyEffect');
      return effect.token
        ? createSingleToken37b(next, recipient, effect.token, 1, ctx.sourceOid).trace
        : next;
    }
    case 'zafaiMagecraft':
      return effect.token ? createSingleToken37b(next, ctrl, effect.token, 1, ctx.sourceOid).trace : next;
    case 'dungeoneersPack': {
      next = gainLife(next, ctrl, 3, false);
      next = drawCards(next, ctrl, 1);
      return createToken(next, ctrl, STANDARD_TREASURE_TOKEN);
    }
    case 'create':
      break;
  }

  if (effect.condition && !evalCondition37b(next.state, effect, ctx)) return next;

  if (effect.optionalCost === 'payMana' && effect.optionalManaCost) {
    const res = tryPayMana(next, ctrl, effect.optionalManaCost);
    if (!res.paid) return next;
    next = res.trace;
  } else if (effect.optionalCost === 'sacrificeAnotherCreature') {
    const cand = controlledBattlefield(next.state, ctrl).find(
      (oid) => oid !== ctx.sourceOid && isCreatureObject(next.state, oid),
    );
    if (cand === undefined) return next;
    dynVal = Math.max(0, powerOf(next.state, cand) ?? 0);
    next = sacrificePermanent(next, cand, ctrl);
  } else if (effect.optionalCost === 'sacrificeSubtype') {
    const sub = effect.conditionSubtype ?? 'Insect';
    const cand = controlledBattlefield(next.state, ctrl).find((oid) => hasSubtype(next.state, oid, sub));
    if (cand === undefined) return next;
    next = sacrificePermanent(next, cand, ctrl);
  } else if (effect.optionalCost === 'returnAnotherPermanentToHand') {
    const cand = controlledBattlefield(next.state, ctrl).find((oid) => oid !== ctx.sourceOid);
    if (cand === undefined) return next;
    next = moveObject(next, cand, 'hand');
  } else if (effect.optionalCost === 'exileTargetGyCreature') {
    const tOid = targetOidOf(ctx.target);
    if (tOid === undefined) return next;
    const c = getCard(next.state, tOid);
    dynVal = c ? cardManaValue(c) : 0;
    next = moveObject(next, tOid, 'exile');
  } else if (effect.optionalCost === 'payOneOrMoreEnergy') {
    const e = playerOf(next.state, ctrl).energy ?? 0;
    if (e <= 0) return next;
    dynVal = e;
    next = addEnergy(next, ctrl, -e);
  } else if (effect.optionalCost === 'payXLifeSpellMv') {
    const pay = 1;
    if (playerOf(next.state, ctrl).life <= pay) return next;
    dynVal = pay;
    next = loseLife(next, ctrl, pay);
  } else if (effect.optionalCost === 'exileSelf') {
    if (tryObject(next.state, ctx.sourceOid) !== undefined) next = moveObject(next, ctx.sourceOid, 'exile');
  }

  if (
    effect.preAction === 'putCounterOnSelf' &&
    effect.preCounter &&
    isObjectOnBattlefield(next.state, ctx.sourceOid)
  ) {
    next = placeCounters(next, ctx.sourceOid, effect.preCounter, effect.preAmount ?? 1);
  } else if (
    effect.preAction === 'removeAllCountersFromSelf' &&
    effect.preCounter &&
    isObjectOnBattlefield(next.state, ctx.sourceOid)
  ) {
    dynVal = counterOf(next.state, ctx.sourceOid, effect.preCounter);
    next = removeAllCounters(next, ctx.sourceOid);
  } else if (
    effect.preAction === 'putCounterOnSelfAndRemoveIfAtLeast' &&
    effect.preCounter &&
    isObjectOnBattlefield(next.state, ctx.sourceOid)
  ) {
    next = placeCounters(next, ctx.sourceOid, effect.preCounter, 1);
    if (counterOf(next.state, ctx.sourceOid, effect.preCounter) < (effect.conditionThreshold ?? 8))
      return next;
    next = removeAllCounters(next, ctx.sourceOid);
  } else if (effect.preAction === 'putPlusOneOnSelf' && isObjectOnBattlefield(next.state, ctx.sourceOid)) {
    next = placeCounters(next, ctx.sourceOid, 'plusOnePlusOne', effect.preAmount ?? 1);
  } else if (effect.preAction === 'putPlusOneOnTarget') {
    const tOid = targetOidOf(ctx.target);
    if (tOid !== undefined && isObjectOnBattlefield(next.state, tOid)) {
      next = placeCounters(next, tOid, 'plusOnePlusOne', effect.preAmount ?? 1);
    }
  } else if (effect.preAction === 'lose1Life') {
    next = loseLife(next, ctrl, 1);
  } else if (effect.preAction === 'eachOpponentLoses2Life') {
    next = loseLife(next, opp, 2);
  } else if (effect.preAction === 'eachOpponentLoses2YouGain2') {
    next = loseLife(next, opp, 2);
    next = gainLife(next, ctrl, 2, false);
  } else if (effect.preAction === 'exileTargetOppGyCreatureDiedThisTurn') {
    const tOid = targetOidOf(ctx.target);
    if (tOid !== undefined) {
      const c = getCard(next.state, tOid);
      dynVal = c?.kind === 'creature' ? c.power : 0;
      next = moveObject(next, tOid, 'exile');
    }
  } else if (effect.preAction === 'exileTriggeringCard' && ctx.triggeringCreature !== undefined) {
    next = moveObject(next, ctx.triggeringCreature, 'exile');
  } else if (effect.preAction === 'millFourMayHandPermanent') {
    const beforeGy = new Set(playerOf(next.state, ctrl).graveyard);
    next = millCards(next, ctrl, 4);
    const milled = playerOf(next.state, ctrl).graveyard.find((oid) => {
      if (beforeGy.has(oid)) return false;
      const k = getCard(next.state, oid)?.kind;
      return k !== undefined && k !== 'instant' && k !== 'sorcery';
    });
    if (milled !== undefined) next = moveObject(next, milled, 'hand');
  } else if (effect.preAction === 'sacOtherDealPowerDamageAnyTarget') {
    if (ctx.target?.kind === 'player') {
      next = applyDamage(next, [
        noncombatDamage(ctx.sourceOid, ctrl, { kind: 'player', player: ctx.target.player }, dynVal),
      ]);
    } else {
      const tOid = targetOidOf(ctx.target);
      if (tOid !== undefined && isObjectOnBattlefield(next.state, tOid)) {
        next = applyDamage(next, [
          noncombatDamage(ctx.sourceOid, ctrl, { kind: 'permanent', oid: tOid }, dynVal),
        ]);
      }
    }
  } else if (effect.preAction === 'drawCard') {
    next = drawCards(next, ctrl, 1);
  }

  let totalCount = resolveCount37b(next.state, effect, ctx, dynVal);
  if (
    effect.altCountIfCondition !== undefined &&
    effect.conditionCounter !== undefined &&
    counterOf(next.state, ctx.sourceOid, effect.conditionCounter) >= (effect.conditionThreshold ?? 6)
  ) {
    totalCount = effect.altCountIfCondition;
  }

  const recipient: PlayerId =
    effect.recipient === 'targetPlayer' || effect.recipient === 'targetOpponent'
      ? ctx.target?.kind === 'player'
        ? ctx.target.player
        : opp
      : effect.recipient === 'activePlayer'
        ? next.state.turn.active
        : ctrl;

  const createdOids: ObjectId[] = [];
  const createFor = (who: PlayerId) => {
    if (effect.token !== undefined) {
      for (let i = 0; i < totalCount; i += 1) {
        const res = createSingleToken37b(next, who, effect.token, dynVal, ctx.sourceOid);
        next = res.trace;
        if (res.created !== undefined) createdOids.push(res.created);
      }
    }
    if (effect.extraToken !== undefined) {
      const res = createSingleToken37b(next, who, effect.extraToken, dynVal, ctx.sourceOid);
      next = res.trace;
      if (res.created !== undefined) createdOids.push(res.created);
    }
    if (effect.thirdToken !== undefined) {
      const res = createSingleToken37b(next, who, effect.thirdToken, dynVal, ctx.sourceOid);
      next = res.trace;
      if (res.created !== undefined) createdOids.push(res.created);
    }
  };

  if (effect.recipient === 'eachPlayer') {
    createFor(ctrl);
    createFor(opp);
  } else {
    createFor(recipient);
  }

  if (
    effect.postAction === 'attachToSelf' &&
    createdOids[0] !== undefined &&
    isObjectOnBattlefield(next.state, ctx.sourceOid)
  ) {
    next = attachEquipmentByEffect(next, createdOids[0]!, ctx.sourceOid);
  } else if (effect.postAction === 'attachToTarget' && createdOids[0] !== undefined) {
    const tOid = targetOidOf(ctx.target);
    if (tOid !== undefined && isObjectOnBattlefield(next.state, tOid))
      next = attachAuraTo(next, createdOids[0]!, tOid);
  } else if (effect.postAction === 'putCounterOnTokenPerSourceCounter' && effect.preCounter) {
    const n = counterOf(next.state, ctx.sourceOid, effect.preCounter);
    for (const oid of createdOids) if (n > 0) next = placeCounters(next, oid, 'plusOnePlusOne', n);
    if (isObjectOnBattlefield(next.state, ctx.sourceOid))
      next = placeCounters(next, ctx.sourceOid, effect.preCounter, 1);
  } else if (effect.postAction === 'putXPlusOneOnToken') {
    const x = Math.max(0, dynVal);
    for (const oid of createdOids) if (x > 0) next = placeCounters(next, oid, 'plusOnePlusOne', x);
  } else if (effect.postAction === 'putCounterOnTokenIfExiledMvAtLeast4' && dynVal >= 4) {
    for (const oid of createdOids) next = placeCounters(next, oid, 'plusOnePlusOne', 1);
  } else if (effect.postAction === 'putVigilanceCounterOnControlledCreature') {
    const c = controlledBattlefield(next.state, ctrl).find((oid) => isCreatureObject(next.state, oid));
    if (c !== undefined) {
      next = appendContinuous(next, [
        mkAbilityEffect(ctx.sourceOid, onlyObject(c), 'whileSubjectRemains', { addKeywords: ['vigilance'] }),
      ]);
    }
  } else if (effect.postAction === 'dealDamagePerCreaturesIfMonarch' && next.state.monarch === ctrl) {
    const amt = controlledBattlefield(next.state, ctrl).filter((oid) =>
      isCreatureObject(next.state, oid),
    ).length;
    if (amt > 0)
      next = applyDamage(next, [noncombatDamage(ctx.sourceOid, ctrl, { kind: 'player', player: opp }, amt)]);
  } else if (effect.postAction === 'drawGainDamagePerArtifactTokens') {
    const cnt = controlledBattlefield(next.state, ctrl).filter(
      (oid) => tryObject(next.state, oid)?.token === true && hasCardType(next.state, oid, 'artifact'),
    ).length;
    if (cnt > 0) {
      next = drawCards(next, ctrl, cnt);
      next = gainLife(next, ctrl, cnt, false);
      next = applyDamage(next, [noncombatDamage(ctx.sourceOid, ctrl, { kind: 'player', player: opp }, cnt)]);
    }
  } else if (
    effect.postAction === 'sacSelfDeal7If13Permanents' &&
    controlledBattlefield(next.state, ctrl).length === 13
  ) {
    if (isObjectOnBattlefield(next.state, ctx.sourceOid)) {
      next = sacrificePermanent(next, ctx.sourceOid, ctrl);
      next = applyDamage(next, [noncombatDamage(ctx.sourceOid, ctrl, { kind: 'player', player: opp }, 7)]);
    }
  } else if (
    effect.postAction === 'copyCounterKindsFromControlledCreatures' &&
    createdOids[0] !== undefined
  ) {
    const kinds = new Set<CounterKind>();
    for (const oid of controlledBattlefield(next.state, ctrl)) {
      if (!isCreatureObject(next.state, oid)) continue;
      for (const [k, v] of Object.entries(tryObject(next.state, oid)?.counters ?? {}) as [
        CounterKind,
        number,
      ][]) {
        if (v > 0) kinds.add(k);
      }
    }
    for (const k of kinds) next = placeCounters(next, createdOids[0]!, k, 1);
  } else if (effect.postAction === 'attachGyAuraOrEquipmentToToken' && createdOids[0] !== undefined) {
    const tOid = targetOidOf(ctx.target);
    if (tOid !== undefined && playerOf(next.state, ctrl).graveyard.includes(tOid)) {
      next = moveObject(next, tOid, 'battlefield');
      if (hasSubtype(next.state, tOid, 'Aura')) next = attachAuraTo(next, tOid, createdOids[0]!);
      else next = attachEquipmentByEffect(next, tOid, createdOids[0]!);
    }
  } else if (effect.postAction === 'attachRoleToEachSubtype' && effect.roleKind && effect.conditionSubtype) {
    for (const oid of controlledBattlefield(next.state, ctrl)) {
      if (!hasSubtype(next.state, oid, effect.conditionSubtype)) continue;
      const roleRes = createSingleToken37b(
        next,
        ctrl,
        { kind: 'role', role: effect.roleKind },
        1,
        ctx.sourceOid,
      );
      next = roleRes.trace;
      if (roleRes.created !== undefined) next = attachAuraTo(next, roleRes.created, oid);
    }
  }

  if (effect.delayedDeparture !== undefined && createdOids.length > 0) {
    const srcCard = tryObject(next.state, ctx.sourceOid)?.card;
    const when =
      effect.delayedDeparture === 'sacrificeEndOfCombat' || effect.delayedDeparture === 'exileEndOfCombat'
        ? 'endOfCombat'
        : 'nextEndStep';
    const action =
      effect.delayedDeparture === 'sacrificeNextEndStep' || effect.delayedDeparture === 'sacrificeEndOfCombat'
        ? 'sacrifice'
        : 'exile';
    next = scheduleTokenDeparture(
      next,
      { sourceOid: ctx.sourceOid, sourceCard: srcCard, sourceAbilityIndex: 0, controller: ctrl },
      { when, action },
      createdOids,
    );
  }

  return next;
}

// ---------------------------------------------------------------------------
// 2. pareto37bTokenCopy execution
// ---------------------------------------------------------------------------

function applyPareto37bTokenCopy(effect: TokenCopy37b, ctx: Ctx): Trace {
  const trace = ctx.trace;
  const ctrl = ctx.controller;
  const opp = opponentOf(ctrl);
  const costRes = payExtraCost(trace, ctrl, ctx.sourceOid, effect.extraCost, { chosenX: ctx.x });
  if (!costRes.paid) return trace;
  let next = costRes.trace;

  if (effect.copyMode === 'grantEmbalmUntilEot' || effect.copyMode === 'grantEncoreUntilEot') return next;

  if (effect.copyMode === 'equipTokensBecomeCopyUntilEot') {
    const tOid = targetOidOf(ctx.target);
    if (tOid === undefined || !isObjectOnBattlefield(next.state, tOid)) return next;
    const eqTokens = controlledBattlefield(next.state, ctrl).filter(
      (oid) => tryObject(next.state, oid)?.token === true && hasSubtype(next.state, oid, 'Equipment'),
    );
    return appendContinuous(
      next,
      eqTokens.map((oid) => mkCopyEffect(ctx.sourceOid, onlyObject(oid), 'endOfTurn', tOid)),
    );
  }

  if (effect.copyMode === 'becomeCopyUntilEot') {
    const tOid = targetOidOf(ctx.target);
    if (tOid === undefined || !isObjectOnBattlefield(next.state, tOid)) return next;
    return appendContinuous(next, [
      mkCopyEffect(ctx.sourceOid, onlyObject(ctx.sourceOid), 'endOfTurn', tOid),
      ...(effect.grantMyriad
        ? [
            mkAbilityEffect(ctx.sourceOid, onlyObject(ctx.sourceOid), 'endOfTurn', {
              addKeywordAbilities: [{ kind: 'myriad' }],
            }),
          ]
        : []),
    ]);
  }

  if (effect.copyMode === 'exileGyCreateCopyAndZombie') {
    const tOid = targetOidOf(ctx.target);
    if (tOid === undefined) return next;
    const origCard = getCard(next.state, tOid);
    next = moveObject(next, tOid, 'exile');
    if (origCard?.kind === 'creature') {
      const spiritCopy: CreatureCard = {
        ...origCard,
        power: 1,
        toughness: 1,
        subtypes: [...new Set([...origCard.subtypes, 'Spirit'])],
        keywords: [...new Set<Keyword>([...origCard.keywords, 'flying'])],
      };
      next = createCopiedToken(next, ctrl, spiritCopy);
      next = createToken(next, ctrl, {
        name: 'Zombie',
        power: origCard.power,
        toughness: origCard.toughness,
        colors: ['B'],
        subtypes: ['Zombie'],
        keywords: [],
      });
    }
    return next;
  }

  let sourceOids: ObjectId[] = [];
  if (effect.preAction === 'exileTargetGyCreature' || effect.preAction === 'exileTargetGyAssassinMemory') {
    const tOid = targetOidOf(ctx.target);
    if (tOid !== undefined) {
      next = moveObject(next, tOid, 'exile');
      if (effect.preAction === 'exileTargetGyAssassinMemory') next = placeCounters(next, tOid, 'quest', 1);
      sourceOids = [tOid];
    }
  } else if (effect.preAction === 'lootDiscardArtifact') {
    next = drawCards(next, ctrl, 1);
    const hand = playerOf(next.state, ctrl).hand;
    if (hand.length === 0) return next;
    const art = hand.find((oid) => getCard(next.state, oid)?.kind === 'artifact') ?? hand[0]!;
    next = discardFromHand(next, ctrl, [art], null);
    if (getCard(next.state, art)?.kind !== 'artifact') return next;
    next = moveObject(next, art, 'exile');
    sourceOids = [art];
  } else if (effect.source === 'self') {
    sourceOids = [ctx.sourceOid];
  } else if (effect.source === 'triggering' && ctx.triggeringCreature !== undefined) {
    sourceOids = [ctx.triggeringCreature];
  } else if (effect.source === 'eachAttackingModified') {
    sourceOids = (next.state.combat?.attacks ?? [])
      .map((a) => a.oid)
      .filter((oid) => controllerOf(next.state, oid) === ctrl);
  } else if (effect.source === 'eachMemoryExiledCreature') {
    sourceOids = next.state.exile.filter(
      (oid) =>
        tryObject(next.state, oid)?.owner === ctrl &&
        getCard(next.state, oid)?.kind === 'creature' &&
        counterOf(next.state, oid, 'quest') > 0,
    );
  } else if (effect.source === 'enchantedCreature') {
    const host = tryObject(next.state, ctx.sourceOid)?.attachedTo;
    if (host !== undefined) sourceOids = [host];
  } else {
    const tOid = targetOidOf(ctx.target);
    if (tOid !== undefined) sourceOids = [tOid];
  }

  if (effect.copyMode === 'becomeCopyIfNotMonarchElseCreate' && next.state.monarch !== ctrl) {
    const first = sourceOids[0];
    if (first === undefined) return next;
    return appendContinuous(next, [
      mkCopyEffect(ctx.sourceOid, onlyObject(ctx.sourceOid), 'whileSubjectRemains', first),
    ]);
  }

  const recipient = effect.recipient === 'targetOtherPlayer' ? opp : ctrl;
  const createdOids: ObjectId[] = [];
  for (const sOid of sourceOids) {
    const base = copiableValuesOf(next.state, sOid);
    let copies = 1;
    if (typeof effect.count === 'number') copies = effect.count;
    else if (
      effect.count === 'twoIfSubtype' &&
      effect.doubleIfSubtype &&
      hasSubtype(next.state, sOid, effect.doubleIfSubtype)
    ) {
      copies = 2;
    } else if (effect.count === 'coinFlipsUntilLose') {
      copies = (next.state.nextId % 2) + 1;
    }
    for (let i = 0; i < copies; i += 1) {
      let modified: Card = base;
      if (effect.nonlegendary && modified.supertypes?.includes('legendary')) {
        const nextSupers = modified.supertypes.filter((s) => s !== 'legendary');
        modified = { ...modified, ...(nextSupers.length > 0 ? { supertypes: nextSupers } : {}) } as Card;
      }
      if (modified.kind === 'creature') {
        modified = {
          ...modified,
          ...(effect.setPower !== undefined ? { power: effect.setPower } : {}),
          ...(effect.setToughness !== undefined ? { toughness: effect.setToughness } : {}),
          ...(effect.setSubtypes !== undefined
            ? { subtypes: [...effect.setSubtypes] }
            : effect.addSubtypes !== undefined
              ? { subtypes: [...new Set([...modified.subtypes, ...effect.addSubtypes])] }
              : {}),
          ...(effect.addKeywords !== undefined
            ? { keywords: [...new Set([...modified.keywords, ...effect.addKeywords])] }
            : {}),
          ...(effect.setColors !== undefined ? { colors: [...effect.setColors] } : {}),
        };
      }
      const before = new Set(next.state.battlefield);
      next = createCopiedToken(next, recipient, modified);
      const created = next.state.battlefield.find((oid) => !before.has(oid));
      if (created !== undefined) {
        createdOids.push(created);
        if (effect.tapped || effect.tappedAndAttacking) next = tapObject(next, created);
        if (effect.haste) {
          next = appendContinuous(next, [
            mkAbilityEffect(ctx.sourceOid, onlyObject(created), 'endOfTurn', { addKeywords: ['haste'] }),
          ]);
        }
        if (effect.copyPlusOneCountersFromSelf) {
          const c = counterOf(next.state, ctx.sourceOid, 'plusOnePlusOne');
          if (c > 0) next = placeCounters(next, created, 'plusOnePlusOne', c);
        }
        if (
          effect.tappedAndAttacking &&
          next.state.combat !== null &&
          isCreatureObject(next.state, created)
        ) {
          next = withState(next, {
            ...next.state,
            combat: {
              ...next.state.combat,
              attacks: [...next.state.combat.attacks, { oid: created, defender: opp }],
            },
          });
        }
      }
    }
  }

  if (effect.postAction === 'getTwoEnergy') next = addEnergy(next, ctrl, 2);
  else if (effect.postAction === 'drawIfOpponentCreated' && recipient === opp && createdOids.length > 0) {
    next = drawCards(next, ctrl, 1);
  }

  if (effect.delayedDeparture !== undefined && createdOids.length > 0) {
    const srcCard = tryObject(next.state, ctx.sourceOid)?.card;
    const when = effect.delayedDeparture === 'exileEndOfCombat' ? 'endOfCombat' : 'nextEndStep';
    const action =
      effect.delayedDeparture === 'sacrificeNextEndStep' ||
      effect.delayedDeparture === 'sacrificeNextEndStepUnlessPayEnergyMv'
        ? 'sacrifice'
        : 'exile';
    next = scheduleTokenDeparture(
      next,
      { sourceOid: ctx.sourceOid, sourceCard: srcCard, sourceAbilityIndex: 0, controller: ctrl },
      { when, action },
      createdOids,
    );
  }

  return next;
}

// ---------------------------------------------------------------------------
// 3. pareto37bActivatedCombatAndEvolution execution
// ---------------------------------------------------------------------------

function applyPareto37bCombatAndEvolution(effect: CombatEvo37b, ctx: Ctx): Trace {
  const trace = ctx.trace;
  const ctrl = ctx.controller;
  const opp = opponentOf(ctrl);
  if (!checkExtraRestriction(trace.state, ctrl, ctx.sourceOid, effect.extraRestriction, effect.subtype)) {
    return trace;
  }
  const costRes = payExtraCost(trace, ctrl, ctx.sourceOid, effect.extraCost, {
    ...(effect.extraCostCount !== undefined ? { count: effect.extraCostCount } : {}),
    ...(effect.extraCostColor !== undefined ? { color: effect.extraCostColor } : {}),
    ...(effect.extraCostSubtype !== undefined ? { subtype: effect.extraCostSubtype } : {}),
    chosenX: ctx.x,
  });
  if (!costRes.paid) return trace;
  let next = costRes.trace;
  const dynVal = costRes.numericValue;
  const dur = resolveDuration(effect.duration);

  switch (effect.mode) {
    case 'opponentsBlockIfAbleAndYouChoose': {
      next = appendContinuous(next, [
        mkAbilityEffect(
          ctx.sourceOid,
          objectFilter({ controller: opp, cardTypes: ['creature'] }),
          'endOfTurn',
          {
            addAbilities: [
              {
                kind: 'static',
                scope: 'self',
                subtype: null,
                modification: { kind: 'blocksEachCombatIfAble' },
              },
            ],
          },
        ),
      ]);
      if (next.state.combat !== null) {
        next = withState(next, {
          ...next.state,
          combat: { ...next.state.combat, blockDeclarationAuthority: ctrl },
        });
      }
      return next;
    }
    case 'untapAttackersGrantKeywordsExtraCombat': {
      const attackers = (next.state.combat?.attacks ?? []).map((a) => a.oid);
      for (const oid of attackers) {
        if (isObjectOnBattlefield(next.state, oid)) next = untapObject(next, oid);
      }
      if (attackers.length > 0) {
        next = appendContinuous(
          next,
          attackers.map((oid) =>
            mkAbilityEffect(ctx.sourceOid, onlyObject(oid), 'endOfTurn', {
              addKeywords: ['trample', 'lifelink', 'haste'],
            }),
          ),
        );
      }
      return withState(next, {
        ...next.state,
        turn: {
          ...next.state.turn,
          additionalCombatPhases: (next.state.turn.additionalCombatPhases ?? 0) + 1,
        },
      });
    }
    case 'evolveCreature': {
      if (!isObjectOnBattlefield(next.state, ctx.sourceOid)) return next;
      if (effect.ifSelfSubtype && !hasSubtype(next.state, ctx.sourceOid, effect.ifSelfSubtype)) return next;
      if (effect.putCounter && effect.putCounterCount) {
        next = placeCounters(next, ctx.sourceOid, effect.putCounter, effect.putCounterCount);
      }
      const builders: ((id: ReturnType<typeof continuousEffectId>, timestamp: number) => ContinuousEffect)[] =
        [];
      if (effect.setSubtypes || effect.addSubtypes) {
        builders.push(
          mkTypeChangeEffect(ctx.sourceOid, onlyObject(ctx.sourceOid), dur, {
            addSubtypes: effect.setSubtypes ?? effect.addSubtypes ?? [],
            removeAllSubtypes: effect.setSubtypes !== undefined,
          }),
        );
      }
      if (effect.setColors || effect.addColors) {
        builders.push(
          mkColorChangeEffect(
            ctx.sourceOid,
            onlyObject(ctx.sourceOid),
            dur,
            effect.setColors ?? null,
            effect.addColors ?? [],
          ),
        );
      }
      if (effect.basePower !== undefined && effect.baseToughness !== undefined) {
        builders.push(
          mkPtSetEffect(
            ctx.sourceOid,
            onlyObject(ctx.sourceOid),
            dur,
            effect.basePower,
            effect.baseToughness,
          ),
        );
      }
      if (effect.keywords && effect.keywords.length > 0) {
        builders.push(
          mkAbilityEffect(
            ctx.sourceOid,
            onlyObject(ctx.sourceOid),
            dur,
            splitGrantableKeywords(effect.keywords),
          ),
        );
      }
      if (effect.loseKeywords?.includes('defender')) {
        builders.push(
          mkAbilityEffect(ctx.sourceOid, onlyObject(ctx.sourceOid), dur, {
            removeKeywordAbilities: [{ kind: 'defender' }],
          }),
        );
      }
      if (effect.grantQuotedAbility === 'cantBeBlocked') {
        builders.push(
          mkAbilityEffect(ctx.sourceOid, onlyObject(ctx.sourceOid), dur, {
            addAbilities: [
              { kind: 'static', scope: 'self', subtype: null, modification: { kind: 'cantBeBlocked' } },
            ],
          }),
        );
      } else if (effect.grantQuotedAbility === 'otherCreaturesIndestructible') {
        builders.push(
          mkAbilityEffect(
            ctx.sourceOid,
            objectFilter({ controller: ctrl, cardTypes: ['creature'], excludeOids: [ctx.sourceOid] }),
            dur,
            { addKeywordAbilities: [{ kind: 'indestructible' }] },
          ),
        );
      } else if (effect.grantQuotedAbility === 'combatDamageDraw') {
        builders.push(
          mkAbilityEffect(ctx.sourceOid, onlyObject(ctx.sourceOid), dur, {
            addAbilities: [
              {
                kind: 'triggered',
                condition: 'selfDealsCombatDamageToPlayer',
                effects: [{ kind: 'drawCards', count: 1, target: { kind: 'noTarget' } }],
              },
            ],
          }),
        );
      }
      next = appendContinuous(next, builders);
      if (effect.drawCount) next = drawCards(next, ctrl, effect.drawCount);
      if (effect.loseLifeCount) next = loseLife(next, ctrl, effect.loseLifeCount);
      return next;
    }
    case 'forceAttackOrDestroyAtEndStep': {
      const tOid = targetOidOf(ctx.target);
      const affects =
        tOid !== undefined
          ? onlyObject(tOid)
          : objectFilter({ controller: next.state.turn.active, cardTypes: ['creature'] });
      return appendContinuous(next, [
        mkAbilityEffect(ctx.sourceOid, affects, 'endOfTurn', {
          addAbilities: [
            {
              kind: 'static',
              scope: 'self',
              subtype: null,
              modification: { kind: 'attacksEachCombatIfAble' },
            },
          ],
        }),
      ]);
    }
    case 'animateLandsOrSetSubtypePt': {
      if (effect.combatScope === 'controlledSubtype' && effect.subtype) {
        const handSize = playerOf(next.state, ctrl).hand.length;
        if (effect.basePower === undefined && effect.powerDelta !== undefined) {
          const subCount = controlledBattlefield(next.state, ctrl).filter((oid) =>
            hasSubtype(next.state, oid, effect.subtype!),
          ).length;
          if (subCount > 0) next = drawCards(next, ctrl, subCount);
          const updatedHand = playerOf(next.state, ctrl).hand.length;
          return appendContinuous(next, [
            mkPtModEffect(
              ctx.sourceOid,
              objectFilter({ controller: ctrl, subtypes: [effect.subtype] }),
              'endOfTurn',
              updatedHand,
              updatedHand,
            ),
          ]);
        }
        return appendContinuous(next, [
          mkPtSetEffect(
            ctx.sourceOid,
            objectFilter({ controller: ctrl, subtypes: [effect.subtype] }),
            'endOfTurn',
            handSize,
            handSize,
          ),
        ]);
      }
      const tOid = targetOidOf(ctx.target);
      if (tOid === undefined || !isObjectOnBattlefield(next.state, tOid)) return next;
      return appendContinuous(next, [
        mkTypeChangeEffect(ctx.sourceOid, onlyObject(tOid), dur, {
          addTypes: ['creature'],
          ...(effect.addSubtypes ? { addSubtypes: effect.addSubtypes } : {}),
        }),
        mkPtSetEffect(ctx.sourceOid, onlyObject(tOid), dur, effect.basePower ?? 3, effect.baseToughness ?? 5),
        ...(effect.keywords && effect.keywords.length > 0
          ? [mkAbilityEffect(ctx.sourceOid, onlyObject(tOid), dur, splitGrantableKeywords(effect.keywords))]
          : []),
      ]);
    }
    case 'counterSpellUnlessX': {
      const topSpell = [...next.state.stack].reverse().find((s) => {
        if (s.ability !== null) return false;
        if (effect.counterFilter === 'noncreatureSpell')
          return getCard(next.state, s.oid)?.kind !== 'creature';
        return true;
      });
      if (topSpell !== undefined) {
        const spellCtrl = topSpell.controller;
        const nextStack = next.state.stack.filter((s) => s !== topSpell);
        next = moveObject(withState(next, { ...next.state, stack: nextStack }), topSpell.oid, 'graveyard');
        if (effect.opponentMayDraw) next = drawCards(next, spellCtrl, 1);
      }
      return next;
    }
    case 'flipCoinCombatOrPhase': {
      const win = (next.state.nextId + next.state.turn.number) % 2 === 0;
      if (effect.coinFlipKind === 'phaseOrSacrifice') {
        return !win && isObjectOnBattlefield(next.state, ctx.sourceOid)
          ? sacrificePermanent(next, ctx.sourceOid, ctrl)
          : next;
      }
      if (effect.coinFlipKind === 'destroyChosenTarget') {
        const tOid = targetOidOf(ctx.target);
        return tOid !== undefined && isObjectOnBattlefield(next.state, tOid)
          ? destroyPermanent(next, tOid, 'destroyEffect')
          : next;
      }
      if (effect.coinFlipKind === 'drawOrCounterOwnArtifact') return win ? drawCards(next, ctrl, 1) : next;
      return next;
    }
    default: {
      const tOid = targetOidOf(ctx.target);
      const affects: ObjectFilter =
        effect.combatScope === 'self'
          ? onlyObject(ctx.sourceOid)
          : effect.combatScope === 'controlledCreatures'
            ? objectFilter({ controller: ctrl, cardTypes: ['creature'] })
            : effect.combatScope === 'sameNameCreatures'
              ? objectFilter({ cardTypes: ['creature'] })
              : tOid !== undefined
                ? onlyObject(tOid)
                : onlyObject(ctx.sourceOid);
      const builders: ((id: ReturnType<typeof continuousEffectId>, timestamp: number) => ContinuousEffect)[] =
        [];
      let pDelta = effect.powerDelta ?? 0;
      let tDelta = effect.toughnessDelta ?? 0;
      if (effect.scaleBy === 'exiledGraveyardCards' || effect.scaleBy === 'revealedHandColorCount') {
        pDelta = effect.powerDelta !== undefined && effect.powerDelta < 0 ? -dynVal : dynVal;
        tDelta = effect.toughnessDelta !== undefined && effect.toughnessDelta < 0 ? -dynVal : dynVal;
      }
      if (pDelta !== 0 || tDelta !== 0)
        builders.push(mkPtModEffect(ctx.sourceOid, affects, dur, pDelta, tDelta));
      if (effect.keywords && effect.keywords.length > 0) {
        builders.push(mkAbilityEffect(ctx.sourceOid, affects, dur, splitGrantableKeywords(effect.keywords)));
      }
      if (effect.cantBlock) {
        builders.push(
          mkAbilityEffect(ctx.sourceOid, affects, dur, {
            addAbilities: [
              { kind: 'static', scope: 'self', subtype: null, modification: { kind: 'cantBlock' } },
            ],
          }),
        );
      }
      if (effect.cantBeBlocked) {
        builders.push(
          mkAbilityEffect(ctx.sourceOid, affects, dur, {
            addAbilities: [
              { kind: 'static', scope: 'self', subtype: null, modification: { kind: 'cantBeBlocked' } },
            ],
          }),
        );
      }
      if (effect.putCounter && effect.putCounterCount) {
        const dest = effect.combatScope === 'self' ? ctx.sourceOid : (tOid ?? ctx.sourceOid);
        if (isObjectOnBattlefield(next.state, dest))
          next = placeCounters(next, dest, effect.putCounter, effect.putCounterCount);
      }
      if (effect.combatScope === 'allShadowVsNonShadow') {
        builders.push(
          mkPtModEffect(ctx.sourceOid, objectFilter({ cardTypes: ['creature'] }), 'endOfTurn', 1, 0),
        );
      }
      return appendContinuous(next, builders);
    }
  }
}

// ---------------------------------------------------------------------------
// 4. pareto37bActivatedZoneAndResource execution
// ---------------------------------------------------------------------------

function applyPareto37bZoneAndResource(effect: ZoneRes37b, ctx: Ctx): Trace {
  const trace = ctx.trace;
  const ctrl = ctx.controller;
  const opp = opponentOf(ctrl);
  if (!checkExtraRestriction(trace.state, ctrl, ctx.sourceOid, effect.extraRestriction, effect.subtype)) {
    return trace;
  }
  const costRes = payExtraCost(trace, ctrl, ctx.sourceOid, effect.extraCost, {
    ...(effect.extraCostCount !== undefined ? { count: effect.extraCostCount } : {}),
    ...(effect.extraCostColor !== undefined ? { color: effect.extraCostColor } : {}),
    ...(effect.extraCostColors !== undefined ? { colors: effect.extraCostColors } : {}),
    ...(effect.extraCostSubtype !== undefined ? { subtype: effect.extraCostSubtype } : {}),
    chosenX: ctx.x,
  });
  if (!costRes.paid) return trace;
  let next = costRes.trace;
  const dynVal = costRes.numericValue;

  switch (effect.mode) {
    case 'searchNamedOrFilteredToBfOrHand': {
      if (effect.sacAnyLandsSearchThatMany) {
        const lands = controlledBattlefield(next.state, ctrl).filter((oid) =>
          hasCardType(next.state, oid, 'land'),
        );
        const toSac = lands.slice(0, 1);
        for (const oid of toSac) next = sacrificePermanent(next, oid, ctrl);
        const found = playerOf(next.state, ctrl)
          .library.filter((oid) => getCard(next.state, oid)?.kind === 'land')
          .slice(0, toSac.length);
        for (const oid of found) {
          next = moveObject(next, oid, 'battlefield');
          next = tapObject(next, oid);
        }
        return shuffleLibrary(next, ctrl);
      }
      if (effect.exileTopSixRevealNamedToHand) {
        const lib = playerOf(next.state, ctrl).library;
        for (const oid of lib.slice(0, 6)) next = moveObject(next, oid, 'exile');
        const nextTop = playerOf(next.state, ctrl).library[0];
        if (nextTop !== undefined) next = moveObject(next, nextTop, 'hand');
        return next;
      }
      const lib = playerOf(next.state, ctrl).library;
      const matches = lib.filter((oid) => {
        const card = getCard(next.state, oid);
        if (!card) return false;
        if (effect.searchCardName !== undefined) return card.name === effect.searchCardName;
        if (effect.searchLegendaryOnly && !(card.supertypes?.includes('legendary') ?? false)) return false;
        if (effect.searchCardType !== undefined && card.kind !== effect.searchCardType) return false;
        if (
          effect.searchSubtype !== undefined &&
          !(
            'subtypes' in card &&
            Array.isArray(card.subtypes) &&
            card.subtypes.includes(effect.searchSubtype)
          )
        ) {
          return false;
        }
        return true;
      });
      if (effect.searchDestination === 'exileAndIncubate') {
        for (const oid of matches) next = moveObject(next, oid, 'exile');
        next = shuffleLibrary(next, ctrl);
        for (let i = 0; i < matches.length; i += 1) {
          const before = new Set(next.state.battlefield);
          next = createCopiedToken(next, ctrl, {
            id: `token:inc:${next.state.nextId}`,
            name: 'Incubator',
            kind: 'artifact',
            rarity: 'common',
            set: TOKEN_SET_REF,
            manaCost: ZERO_MANA_COST,
            colors: [],
            supertypes: [],
            subtypes: ['Incubator'],
            keywords: [],
            effects: [],
            costReduction: null,
            abilities: [],
          });
          const created = next.state.battlefield.find((o) => !before.has(o));
          if (created !== undefined) next = placeCounters(next, created, 'plusOnePlusOne', 2);
        }
        return next;
      }
      const found = matches[0];
      if (found !== undefined) {
        const oppMoreLands =
          controlledBattlefield(next.state, opp).filter((o) => hasCardType(next.state, o, 'land')).length >
          controlledBattlefield(next.state, ctrl).filter((o) => hasCardType(next.state, o, 'land')).length;
        const dest =
          effect.searchDestination === 'hand'
            ? 'hand'
            : effect.searchDestination === 'battlefieldTappedIfOppMoreLandsElseHand'
              ? oppMoreLands
                ? 'battlefieldTapped'
                : 'hand'
              : (effect.searchDestination ?? 'battlefield');
        if (dest === 'hand') {
          next = moveObject(next, found, 'hand');
        } else {
          next = moveObject(next, found, 'battlefield');
          if (dest === 'battlefieldTapped') next = tapObject(next, found);
        }
      }
      return shuffleLibrary(next, ctrl);
    }
    case 'martyrRevealXPayoff': {
      const x = Math.max(0, dynVal);
      if (effect.martyrKind === 'gainThreeXLife') return x > 0 ? gainLife(next, ctrl, x * 3, false) : next;
      if (effect.martyrKind === 'dealXDamageNonFlyers') {
        if (x <= 0) return next;
        const targets = next.state.battlefield.filter(
          (oid) =>
            isCreatureObject(next.state, oid) &&
            !characteristicsOf(next.state, oid).keywords.includes('flying'),
        );
        return applyDamage(
          next,
          targets.map((oid) => noncombatDamage(ctx.sourceOid, ctrl, { kind: 'permanent', oid }, x)),
        );
      }
      if (effect.martyrKind === 'pumpTargetXX') {
        const tOid = targetOidOf(ctx.target);
        if (tOid === undefined || !isObjectOnBattlefield(next.state, tOid)) return next;
        return appendContinuous(next, [mkPtModEffect(ctx.sourceOid, onlyObject(tOid), 'endOfTurn', x, x)]);
      }
      if (effect.martyrKind === 'exileUpToXGy') {
        for (const oid of playerOf(next.state, opp).graveyard.slice(0, x))
          next = moveObject(next, oid, 'exile');
        return next;
      }
      return next;
    }
    case 'keeperOpponentComparison': {
      const targetPlayer = ctx.target?.kind === 'player' ? ctx.target.player : opp;
      if (effect.keeperKind === 'handPlusTwoDraw') {
        return playerOf(next.state, targetPlayer).hand.length >= playerOf(next.state, ctrl).hand.length + 2
          ? drawCards(next, ctrl, 1)
          : next;
      }
      if (effect.keeperKind === 'gyMinusTwoDestroyNonblack') {
        const myGy = playerOf(next.state, ctrl).graveyard.filter(
          (o) => getCard(next.state, o)?.kind === 'creature',
        ).length;
        const oppGy = playerOf(next.state, targetPlayer).graveyard.filter(
          (o) => getCard(next.state, o)?.kind === 'creature',
        ).length;
        const tOid = targetOidOf(ctx.target);
        return oppGy <= myGy - 2 && tOid !== undefined && isObjectOnBattlefield(next.state, tOid)
          ? destroyPermanent(next, tOid, 'destroyEffect')
          : next;
      }
      if (effect.keeperKind === 'moreLifeGain3') {
        return playerOf(next.state, targetPlayer).life > playerOf(next.state, ctrl).life
          ? gainLife(next, ctrl, 3, false)
          : next;
      }
      if (effect.keeperKind === 'moreLifeDeal2') {
        return playerOf(next.state, targetPlayer).life > playerOf(next.state, ctrl).life
          ? applyDamage(next, [
              noncombatDamage(ctx.sourceOid, ctrl, { kind: 'player', player: targetPlayer }, 2),
            ])
          : next;
      }
      if (effect.keeperKind === 'moreCreaturesBeast') {
        const myC = controlledBattlefield(next.state, ctrl).filter((o) =>
          isCreatureObject(next.state, o),
        ).length;
        const oppC = controlledBattlefield(next.state, targetPlayer).filter((o) =>
          isCreatureObject(next.state, o),
        ).length;
        if (oppC > myC) {
          return createToken(next, ctrl, {
            name: 'Beast',
            power: 2,
            toughness: 2,
            colors: ['G'],
            subtypes: ['Beast'],
            keywords: [],
          });
        }
      }
      return next;
    }
    case 'drawLootOrSurveil': {
      const amt = effect.amount ?? 1;
      if (effect.drawOp === 'loot') {
        next = drawCards(next, ctrl, amt);
        const h = playerOf(next.state, ctrl).hand;
        return h.length > 0 ? discardFromHand(next, ctrl, [h[h.length - 1]!], null) : next;
      }
      if (effect.drawOp === 'discardThenDraw') {
        const h = playerOf(next.state, ctrl).hand;
        if (h.length === 0) return next;
        next = discardFromHand(next, ctrl, [h[h.length - 1]!], null);
        return drawCards(next, ctrl, amt);
      }
      if (effect.drawOp === 'oppRevealHandDiscardCreatureRandom') {
        const tp = ctx.target?.kind === 'player' ? ctx.target.player : opp;
        const c = playerOf(next.state, tp).hand.find((o) => getCard(next.state, o)?.kind === 'creature');
        return c !== undefined ? discardFromHand(next, tp, [c], null) : next;
      }
      if (effect.drawOp === 'lookTop8Exile4Random') {
        for (const oid of playerOf(next.state, ctrl).library.slice(0, 4))
          next = moveObject(next, oid, 'exile');
        return next;
      }
      if (effect.drawOp === 'eachRevealTopDrawDealMaxMv') {
        let maxMv = 0;
        for (const p of [ctrl, opp] as const) {
          const top = playerOf(next.state, p).library[0];
          const c = top !== undefined ? getCard(next.state, top) : undefined;
          if (c !== undefined) maxMv = Math.max(maxMv, cardManaValue(c));
          next = drawCards(next, p, 1);
        }
        return maxMv > 0
          ? applyDamage(next, [noncombatDamage(ctx.sourceOid, ctrl, { kind: 'player', player: opp }, maxMv)])
          : next;
      }
      if (effect.drawOp === 'draw3FuseDamageDonate') {
        next = drawCards(next, ctrl, 3);
        if (isObjectOnBattlefield(next.state, ctx.sourceOid)) {
          next = placeCounters(next, ctx.sourceOid, 'charge', 1);
          const dmg = counterOf(next.state, ctx.sourceOid, 'charge');
          next = applyDamage(next, [
            noncombatDamage(ctx.sourceOid, ctrl, { kind: 'player', player: opp }, dmg),
          ]);
          next = appendContinuous(next, [
            mkControlEffect(ctx.sourceOid, onlyObject(ctx.sourceOid), 'whileSubjectRemains', opp),
          ]);
        }
        return next;
      }
      if (effect.drawOp === 'putCommanderInHandLoseLifePerCounter') {
        const n = counterOf(next.state, ctx.sourceOid, 'soul');
        return n > 0 ? loseLife(next, ctrl, n * 3) : next;
      }
      if (effect.drawOp === 'lookAtFaceDownCreatures' || effect.drawOp === 'getTicketCounter') return next;
      return drawCards(next, ctrl, amt);
    }
    case 'reanimateOrGraveyardReturn': {
      const tOid = targetOidOf(ctx.target);
      if (effect.reanimateOp === 'returnAllNonlandMvX') {
        const x = Math.max(0, dynVal);
        const cards = playerOf(next.state, ctrl).graveyard.filter((oid) => {
          const card = getCard(next.state, oid);
          return card !== undefined && card.kind !== 'land' && cardManaValue(card) === x;
        });
        for (const oid of cards) next = moveObject(next, oid, 'battlefield');
        return next;
      }
      if (effect.reanimateOp === 'returnAllColorCreaturesEachPlayer') {
        const cols = effect.colors ?? ['B', 'R'];
        for (const p of [ctrl, opp] as const) {
          const cards = playerOf(next.state, p).graveyard.filter((oid) => {
            const c = getCard(next.state, oid);
            return c?.kind === 'creature' && cols.some((col) => c.colors.includes(col));
          });
          for (const oid of cards) next = moveObject(next, oid, 'battlefield');
        }
        return next;
      }
      if (effect.reanimateOp === 'returnAllGyCreaturesFinalitySubtype') {
        const cards = playerOf(next.state, ctrl).graveyard.filter(
          (oid) => getCard(next.state, oid)?.kind === 'creature',
        );
        for (const oid of cards) {
          next = moveObject(next, oid, 'battlefield');
          next = placeCounters(next, oid, 'finality', 1);
          if (effect.subtype) {
            next = appendContinuous(next, [
              mkTypeChangeEffect(ctx.sourceOid, onlyObject(oid), 'whileSubjectRemains', {
                addSubtypes: [effect.subtype],
              }),
            ]);
          }
        }
        return next;
      }
      if (effect.reanimateOp === 'returnTargetAndSameNameTapped' && tOid !== undefined) {
        const name = getCard(next.state, tOid)?.name;
        const all = playerOf(next.state, ctrl).graveyard.filter((o) => getCard(next.state, o)?.name === name);
        for (const oid of all) {
          next = moveObject(next, oid, 'battlefield');
          next = tapObject(next, oid);
        }
        return next;
      }
      if (effect.reanimateOp === 'returnAuraAttachedToSelf' && tOid !== undefined) {
        next = moveObject(next, tOid, 'battlefield');
        return attachAuraTo(next, tOid, ctx.sourceOid);
      }
      if (effect.reanimateOp === 'returnGySharingExiledHandType' && tOid !== undefined)
        return moveObject(next, tOid, 'hand');
      if (effect.reanimateOp === 'oppChoosesTwoExiledReturnOtherMonarch') {
        if (costRes.exiledCardOid !== undefined) {
          next = moveObject(next, costRes.exiledCardOid, 'battlefield');
          next = tapObject(next, costRes.exiledCardOid);
        }
        return withState(next, { ...next.state, monarch: ctrl });
      }
      if (effect.reanimateOp === 'returnAllExiledWithCounter' && effect.counter) {
        const cards = next.state.exile.filter((oid) => counterOf(next.state, oid, effect.counter!) > 0);
        for (const oid of cards) next = moveObject(next, oid, 'battlefield');
        return next;
      }
      if (effect.reanimateOp === 'returnSelfFromGyWithFinality') {
        next = moveObject(next, ctx.sourceOid, 'battlefield');
        return placeCounters(next, ctx.sourceOid, 'finality', 1);
      }
      if (effect.reanimateOp === 'returnSelfFromGyOrExileTapped') {
        next = moveObject(next, ctx.sourceOid, 'battlefield');
        return tapObject(next, ctx.sourceOid);
      }
      if (effect.reanimateOp === 'putTargetSubtypeGyBottom' && tOid !== undefined)
        return putOnLibrary(next, tOid, 'bottom');
      if (effect.reanimateOp === 'putSelfFromGyIntoLibraryPosition')
        return putOnLibrary(next, ctx.sourceOid, 'top');
      if (effect.reanimateOp === 'returnGyCreatureToBf') {
        const cand =
          tOid ??
          playerOf(next.state, ctrl).graveyard.find((o) => {
            const c = getCard(next.state, o);
            return effect.searchCardName !== undefined
              ? c?.name === effect.searchCardName
              : c?.kind === 'creature';
          });
        if (cand !== undefined) {
          next = moveObject(next, cand, 'battlefield');
          if (effect.searchCardName !== undefined) {
            next = appendContinuous(next, [
              mkAbilityEffect(ctx.sourceOid, onlyObject(cand), 'endOfTurn', { addKeywords: ['haste'] }),
            ]);
            if (isObjectOnBattlefield(next.state, ctx.sourceOid))
              next = sacrificePermanent(next, ctx.sourceOid, ctrl);
          }
        }
        return next;
      }
      if (tOid !== undefined) {
        next = moveObject(next, tOid, 'battlefield');
        if (effect.reanimateOp === 'returnArtifactMvLtXHaste') {
          next = appendContinuous(next, [
            mkAbilityEffect(ctx.sourceOid, onlyObject(tOid), 'endOfTurn', { addKeywords: ['haste'] }),
          ]);
        }
      }
      return next;
    }
    case 'putFromHandOrTopOntoBattlefield': {
      if (effect.handTopOp === 'putCountersMayPutArtifactFromHandMvLeqCounters') {
        if (isObjectOnBattlefield(next.state, ctx.sourceOid)) {
          const ck = effect.counter ?? 'charge';
          next = placeCounters(next, ctx.sourceOid, ck, effect.amount ?? 2);
          const maxMv = counterOf(next.state, ctx.sourceOid, ck);
          const art = playerOf(next.state, ctrl).hand.find((oid) => {
            const c = getCard(next.state, oid);
            return c?.kind === 'artifact' && cardManaValue(c) <= maxMv;
          });
          if (art !== undefined) next = moveObject(next, art, 'battlefield');
        }
        return next;
      }
      if (effect.handTopOp === 'revealHandOrTopPutCreatureOntoBf') {
        const c =
          playerOf(next.state, ctrl).hand.find((o) => getCard(next.state, o)?.kind === 'creature') ??
          (() => {
            const top = playerOf(next.state, ctrl).library[0];
            return top !== undefined && getCard(next.state, top)?.kind === 'creature' ? top : undefined;
          })();
        return c !== undefined ? moveObject(next, c, 'battlefield') : next;
      }
      if (effect.handTopOp === 'putCreatureFromHandHasteSacEotReturnSelf') {
        const c = playerOf(next.state, ctrl).hand.find((o) => getCard(next.state, o)?.kind === 'creature');
        if (c !== undefined) {
          next = moveObject(next, c, 'battlefield');
          next = appendContinuous(next, [
            mkAbilityEffect(ctx.sourceOid, onlyObject(c), 'endOfTurn', { addKeywords: ['haste'] }),
          ]);
        }
        return next;
      }
      if (effect.handTopOp === 'oppRevealTopXPutNonlandMvLeqXUnderYourControl') {
        const x = Math.max(0, ctx.x ?? dynVal);
        const tp = ctx.target?.kind === 'player' ? ctx.target.player : opp;
        const pick = playerOf(next.state, tp)
          .library.slice(0, x)
          .find((o) => {
            const c = getCard(next.state, o);
            return c !== undefined && c.kind !== 'land' && cardManaValue(c) <= x;
          });
        if (pick !== undefined) {
          next = moveObject(next, pick, 'battlefield');
          next = appendContinuous(next, [
            mkControlEffect(ctx.sourceOid, onlyObject(pick), 'whileSubjectRemains', ctrl),
          ]);
        }
        return next;
      }
      return next;
    }
    case 'exileBlinkOrSuspend': {
      const tOid = targetOidOf(ctx.target);
      if (
        effect.exileOp === 'blinkNowOrEndStepWithCounters' &&
        tOid !== undefined &&
        isObjectOnBattlefield(next.state, tOid)
      ) {
        next = moveObject(next, tOid, 'exile');
        return moveObject(next, tOid, 'battlefield');
      }
      if (
        effect.exileOp === 'mayExileWithAegisCounter' &&
        tOid !== undefined &&
        isObjectOnBattlefield(next.state, tOid)
      ) {
        next = moveObject(next, tOid, 'exile');
        return placeCounters(next, tOid, 'shield', 1);
      }
      if (
        effect.exileOp === 'exileUntilTargetSubtypeLeaves' &&
        tOid !== undefined &&
        isObjectOnBattlefield(next.state, tOid)
      ) {
        return moveObject(next, tOid, 'exile');
      }
      if (effect.exileOp === 'exileTopPowerPlayThisTurn') {
        const p = Math.max(0, powerOf(next.state, ctx.sourceOid) ?? 0);
        for (const oid of playerOf(next.state, ctrl).library.slice(0, p))
          next = moveObject(next, oid, 'exile');
        return next;
      }
      if (effect.exileOp === 'exileUpToTwoGyCards' && tOid !== undefined)
        return moveObject(next, tOid, 'exile');
      if (effect.exileOp === 'exileHandGiveSuspend4' && costRes.exiledCardOid !== undefined) {
        return placeCounters(next, costRes.exiledCardOid, 'time', 4);
      }
      if (effect.exileOp === 'addOrRemoveTimeCounter' && tOid !== undefined) {
        return counterOf(next.state, tOid, 'time') > 0 ? removeCounters(next, tOid, 'time', 1).trace : next;
      }
      if (effect.exileOp === 'lootExileFaceDownMayPayTransform') {
        next = drawCards(next, ctrl, 1);
        const h = playerOf(next.state, ctrl).hand;
        return h.length > 0 ? moveObject(next, h[h.length - 1]!, 'exile') : next;
      }
      if (effect.exileOp === 'exileSelfAndTargetUnlessPays2') {
        next = moveObject(next, ctx.sourceOid, 'exile');
        if (tOid !== undefined && isObjectOnBattlefield(next.state, tOid))
          next = moveObject(next, tOid, 'exile');
        return next;
      }
      return next;
    }
    case 'counterMoveOrModify': {
      const tOid = targetOidOf(ctx.target);
      if (effect.counterOp === 'putCountersOnSelf' && isObjectOnBattlefield(next.state, ctx.sourceOid)) {
        return placeCounters(next, ctx.sourceOid, effect.counter ?? 'plusOnePlusOne', effect.amount ?? 1);
      }
      if (
        effect.counterOp === 'putCountersOnTarget' &&
        tOid !== undefined &&
        isObjectOnBattlefield(next.state, tOid)
      ) {
        return placeCounters(next, tOid, effect.counter ?? 'plusOnePlusOne', effect.amount ?? 1);
      }
      if (
        effect.counterOp === 'putCounterAndDamageTarget' &&
        tOid !== undefined &&
        isObjectOnBattlefield(next.state, tOid)
      ) {
        next = placeCounters(next, tOid, 'plusOnePlusOne', 1);
        return applyDamage(next, [
          noncombatDamage(ctx.sourceOid, ctrl, { kind: 'permanent', oid: tOid }, effect.amount ?? 2),
        ]);
      }
      if (effect.counterOp === 'putCounterOnSelfAndDraw') {
        if (isObjectOnBattlefield(next.state, ctx.sourceOid)) {
          next = placeCounters(next, ctx.sourceOid, effect.counter ?? 'plusOnePlusOne', effect.amount ?? 2);
        }
        return drawCards(next, ctrl, 1);
      }
      if (effect.counterOp === 'putCounterOnEachOtherSubtype' && effect.subtype) {
        for (const oid of controlledBattlefield(next.state, ctrl)) {
          if (oid !== ctx.sourceOid && hasSubtype(next.state, oid, effect.subtype)) {
            next = placeCounters(next, oid, 'plusOnePlusOne', 1);
          }
        }
        return next;
      }
      if (
        effect.counterOp === 'doubleCountersOnTarget' &&
        tOid !== undefined &&
        isObjectOnBattlefield(next.state, tOid)
      ) {
        const obj = tryObject(next.state, tOid);
        if (obj) {
          for (const [k, v] of Object.entries(obj.counters) as [CounterKind, number][]) {
            if (v > 0) next = placeCounters(next, tOid, k, v);
          }
        }
        return next;
      }
      if (
        effect.counterOp === 'moveCountersFromSelfToTargetDraw' &&
        tOid !== undefined &&
        isObjectOnBattlefield(next.state, tOid)
      ) {
        const obj = tryObject(next.state, ctx.sourceOid);
        let moved = false;
        if (obj) {
          for (const [k, v] of Object.entries(obj.counters) as [CounterKind, number][]) {
            if (v > 0) {
              next = removeCounters(next, ctx.sourceOid, k, 1).trace;
              next = placeCounters(next, tOid, k, 1);
              moved = true;
              break;
            }
          }
        }
        return moved ? drawCards(next, ctrl, 1) : next;
      }
      if (
        effect.counterOp === 'moveUnownedCounterKindToSelf' &&
        tOid !== undefined &&
        isObjectOnBattlefield(next.state, tOid)
      ) {
        const tgtCounters = tryObject(next.state, tOid)?.counters ?? {};
        for (const [k, v] of Object.entries(tgtCounters) as [CounterKind, number][]) {
          if (v > 0 && counterOf(next.state, ctx.sourceOid, k) === 0) {
            next = removeCounters(next, tOid, k, 1).trace;
            next = placeCounters(next, ctx.sourceOid, k, 1);
          }
        }
        return next;
      }
      if (
        effect.counterOp === 'tapAndStunTarget' &&
        tOid !== undefined &&
        isObjectOnBattlefield(next.state, tOid)
      ) {
        next = tapObject(next, tOid);
        return placeCounters(next, tOid, 'stun', 1);
      }
      if (effect.counterOp === 'tapTarget' && tOid !== undefined && isObjectOnBattlefield(next.state, tOid)) {
        return tapObject(next, tOid);
      }
      if (
        effect.counterOp === 'untapTarget' &&
        tOid !== undefined &&
        isObjectOnBattlefield(next.state, tOid)
      ) {
        return untapObject(next, tOid);
      }
      if (
        effect.counterOp === 'transformTargetIncubator' &&
        tOid !== undefined &&
        isObjectOnBattlefield(next.state, tOid)
      ) {
        return appendContinuous(next, [
          mkTypeChangeEffect(ctx.sourceOid, onlyObject(tOid), 'whileSubjectRemains', {
            addTypes: ['creature'],
            addSubtypes: ['Phyrexian'],
          }),
          mkPtSetEffect(ctx.sourceOid, onlyObject(tOid), 'whileSubjectRemains', 0, 0),
        ]);
      }
      return next;
    }
    case 'damageDrainDestroyOrPrevent': {
      const tOid = targetOidOf(ctx.target);
      const amt = effect.amount ?? 2;
      if (effect.actionOp === 'dealDamage') {
        if (ctx.target?.kind === 'player') {
          return applyDamage(next, [
            noncombatDamage(ctx.sourceOid, ctrl, { kind: 'player', player: ctx.target.player }, amt),
          ]);
        }
        if (tOid !== undefined && isObjectOnBattlefield(next.state, tOid)) {
          return applyDamage(next, [
            noncombatDamage(ctx.sourceOid, ctrl, { kind: 'permanent', oid: tOid }, amt),
          ]);
        }
        return next;
      }
      if (effect.actionOp === 'dealDamageEachOpponent') {
        return applyDamage(next, [
          noncombatDamage(ctx.sourceOid, ctrl, { kind: 'player', player: opp }, amt),
        ]);
      }
      if (effect.actionOp === 'dealDamageSacrificedPowerAndDraw') {
        const sacPow = Math.max(0, ctx.referentPower ?? dynVal);
        if (sacPow > 0) {
          next = applyDamage(next, [
            noncombatDamage(ctx.sourceOid, ctrl, { kind: 'player', player: opp }, sacPow),
          ]);
          next = drawCards(next, ctrl, sacPow);
        }
        return next;
      }
      if (effect.actionOp === 'destroyTargetNonblackNoRegen' || effect.actionOp === 'destroyTargetNoRegen') {
        return tOid !== undefined && isObjectOnBattlefield(next.state, tOid)
          ? destroyPermanent(next, tOid, 'destroyEffect', true)
          : next;
      }
      if (effect.actionOp === 'destroyAllExceptUpToTwo') {
        const creatures = next.state.battlefield.filter((oid) => isCreatureObject(next.state, oid));
        for (const oid of creatures.slice(2)) {
          if (isObjectOnBattlefield(next.state, oid)) next = destroyPermanent(next, oid, 'destroyEffect');
        }
        return next;
      }
      if (
        effect.actionOp === 'bounceTarget' &&
        tOid !== undefined &&
        isObjectOnBattlefield(next.state, tOid)
      ) {
        return moveObject(next, tOid, 'hand');
      }
      if (
        effect.actionOp === 'fightTargetExileIfDies' &&
        tOid !== undefined &&
        isObjectOnBattlefield(next.state, tOid)
      ) {
        const myPow = Math.max(0, powerOf(next.state, ctx.sourceOid) ?? 0);
        const theirPow = Math.max(0, powerOf(next.state, tOid) ?? 0);
        const dmg: DamageInstance[] = [];
        if (myPow > 0)
          dmg.push(noncombatDamage(ctx.sourceOid, ctrl, { kind: 'permanent', oid: tOid }, myPow));
        if (theirPow > 0)
          dmg.push(
            noncombatDamage(
              tOid,
              controllerOf(next.state, tOid),
              { kind: 'permanent', oid: ctx.sourceOid },
              theirPow,
            ),
          );
        return dmg.length > 0 ? applyDamage(next, dmg) : next;
      }
      if (effect.actionOp === 'pumpTarget') {
        const dest = tOid ?? ctx.sourceOid;
        return isObjectOnBattlefield(next.state, dest)
          ? appendContinuous(next, [
              mkPtModEffect(
                ctx.sourceOid,
                onlyObject(dest),
                'endOfTurn',
                effect.amount ?? -2,
                effect.secondAmount ?? effect.amount ?? -2,
              ),
            ])
          : next;
      }
      if (effect.actionOp === 'targetPlayerLoses1AndAmassIfLegendary') {
        const tp = ctx.target?.kind === 'player' ? ctx.target.player : opp;
        return loseLife(next, tp, 1);
      }
      if (effect.actionOp === 'eachOppLoses3UnlessDiscardOrSac') return loseLife(next, opp, 3);
      if (effect.actionOp === 'threeTypesSacDrain3Draw3') {
        if (dynVal >= 3) {
          next = loseLife(next, opp, 3);
          next = gainLife(next, ctrl, 3, false);
          next = drawCards(next, ctrl, 3);
        }
        return next;
      }
      if (effect.actionOp === 'deal3AndTargetDraws3Gains3') {
        next = applyDamage(next, [noncombatDamage(ctx.sourceOid, ctrl, { kind: 'player', player: opp }, 3)]);
        next = drawCards(next, ctrl, 3);
        return gainLife(next, ctrl, 3, false);
      }
      if (effect.actionOp === 'targetBecomesMonarchAndDeal3') {
        const tp = ctx.target?.kind === 'player' ? ctx.target.player : ctrl;
        next = withState(next, { ...next.state, monarch: tp });
        return applyDamage(next, [noncombatDamage(ctx.sourceOid, ctrl, { kind: 'player', player: opp }, 3)]);
      }
      if (effect.actionOp === 'gainLife') return gainLife(next, ctrl, amt, false);
      if (
        effect.actionOp === 'preventNextDamage' ||
        effect.actionOp === 'preventNextDamageFromChosenSource'
      ) {
        const pid = preventionEffectId(next.state.nextId);
        const shield: ReplacementEffect = {
          id: pid,
          timestamp: next.state.nextId,
          sourceOid: ctx.sourceOid,
          controller: ctrl,
          duration: 'endOfTurn',
          selfReplacement: false,
          trigger: {
            kind: 'damage',
            toPlayer: tOid === undefined ? ctrl : null,
            toPermanent: tOid ?? null,
            toController: null,
            toPermanentCardType: null,
            fromSource: null,
            fromSpellSource: null,
            combatOnly: false,
          },
          modification: { kind: 'preventDamage', amount: amt },
        };
        return withState(next, {
          ...next.state,
          nextId: next.state.nextId + 1,
          replacements: [...next.state.replacements, shield],
        });
      }
      if (effect.actionOp === 'takeExtraTurn') {
        const prior = next.state.extraTurnSequence;
        return withState(next, {
          ...next.state,
          extraTurnSequence: {
            queue: [ctrl, ...(prior?.queue ?? [])],
            resume: prior?.resume ?? opponentOf(next.state.turn.active),
          },
        });
      }
      if (effect.actionOp === 'winGame') {
        return withState(
          next,
          updatePlayer(next.state, opp, (p) => ({ ...p, lost: true })),
        );
      }
      return next;
    }
    case 'manaAbilityExtended': {
      const col: Color = 'G';
      if (effect.manaOp === 'addTwoAnyCombo') return addManaToPool(next, ctrl, ctx.sourceOid, col, 2);
      if (effect.manaOp === 'addThreeChosenColorPerSacrificed') {
        const tp = ctx.target?.kind === 'player' ? ctx.target.player : ctrl;
        return addManaToPool(next, tp, ctx.sourceOid, col, Math.max(1, dynVal) * 3);
      }
      if (effect.manaOp === 'addXAnyCombo') {
        const x = Math.max(0, ctx.x ?? dynVal);
        return x > 0 ? addManaToPool(next, ctrl, ctx.sourceOid, col, x) : next;
      }
      if (
        effect.manaOp === 'addAnyColorMulticolorPlusOneCounter' ||
        effect.manaOp === 'addChosenColorUnlessPays1'
      ) {
        return addManaToPool(next, ctrl, ctx.sourceOid, col, 1);
      }
      return next;
    }
    case 'grantCastFromGraveyardOrOutside':
      return next;
  }
}

export const pareto37bTokenAbilityExecution = {
  pareto37bTokenCreate: {
    recheck: 'untargeted',
    apply: applyPareto37bTokenCreate,
  },
  pareto37bTokenCopy: {
    recheck: 'untargeted',
    apply: applyPareto37bTokenCopy,
  },
  pareto37bActivatedCombatAndEvolution: {
    recheck: 'untargeted',
    apply: applyPareto37bCombatAndEvolution,
  },
  pareto37bActivatedZoneAndResource: {
    recheck: 'untargeted',
    apply: applyPareto37bZoneAndResource,
  },
} satisfies Partial<EffectExecutionTable>;
