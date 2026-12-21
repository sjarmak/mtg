import {
  AbilitySchema,
  mana,
  parseCard,
  type ArtifactCard,
  type Card,
  type CreatureCard,
  type EnchantmentCard,
  type InstantCard,
  type LandCard,
  type SorceryCard,
} from '@mtg/dsl';
import {
  characteristicsOf,
  counterCount,
  hasCardType,
  hasKeyword,
  hasSubtype,
  legalActions,
  lookupObject,
  powerOf,
  scenario,
  setCounterCount,
  toughnessOf,
  withObjects,
  type GameObject,
  type ObjectId,
  type ReduceResult,
} from '@mtg/kernel';
import { describe, expect, it } from 'vitest';
import { FOREST, ISLAND, MOUNTAIN, PLAINS, SWAMP, lands } from './cards';
import { apply, damageOn, handOidOf, inGraveyard, oidOf, oidsOf } from './helpers';

const SET = { code: 'W4C', collectorNumber: 1 };
const ZERO = { generic: 0, W: 0, U: 0, B: 0, R: 0, G: 0, hasX: false } as const;
const NO_TARGET = { kind: 'noTarget' } as const;

function creature(spec: {
  readonly id: string;
  readonly name: string;
  readonly manaCost: ReturnType<typeof mana>;
  readonly colors?: readonly ('W' | 'U' | 'B' | 'R' | 'G')[];
  readonly subtypes?: readonly string[];
  readonly power: number;
  readonly toughness: number;
  readonly keywords?: readonly ('flying' | 'haste' | 'deathtouch' | 'lifelink')[];
}): CreatureCard {
  return parseCard({
    id: spec.id,
    name: spec.name,
    set: SET,
    rarity: 'common',
    kind: 'creature',
    manaCost: spec.manaCost,
    colors: [...(spec.colors ?? [])],
    subtypes: [...(spec.subtypes ?? [])],
    power: spec.power,
    toughness: spec.toughness,
    keywords: [...(spec.keywords ?? [])],
    abilities: [],
  }) as CreatureCard;
}

function instant(spec: {
  readonly id: string;
  readonly name: string;
  readonly manaCost: ReturnType<typeof mana>;
  readonly colors?: readonly ('W' | 'U' | 'B' | 'R' | 'G')[];
  readonly effects: InstantCard['effects'];
}): InstantCard {
  return parseCard({
    id: spec.id,
    name: spec.name,
    set: SET,
    rarity: 'common',
    kind: 'instant',
    manaCost: spec.manaCost,
    colors: [...(spec.colors ?? [])],
    effects: spec.effects,
  }) as InstantCard;
}

function bfLands(card: Card, count: number, controller: 0 | 1 = 0) {
  return lands(card, count).map((c) => ({ card: c, controller }));
}

function patchObject(cur: ReduceResult, oid: ObjectId, patch: Partial<GameObject>): ReduceResult {
  const existing = lookupObject(cur.state.objects, oid)!;
  return {
    ...cur,
    state: {
      ...cur.state,
      objects: withObjects(cur.state.objects, { [oid]: { ...existing, ...patch } }),
    },
  };
}

function passUntil(cur: ReduceResult, stopWhen: (state: ReduceResult['state']) => boolean): ReduceResult {
  let current = cur;
  for (let i = 0; i < 80; i += 1) {
    if (stopWhen(current.state)) break;
    if (current.state.turn.awaiting === 'entryTimestampOrder') {
      const opt = legalActions(current.state)[0];
      if (!opt) break;
      current = apply(current, opt);
      continue;
    }
    if (current.state.turn.awaiting === 'triggerOrder') {
      const opt = legalActions(current.state)[0];
      if (!opt) break;
      current = apply(current, opt);
      continue;
    }
    const pass = legalActions(current.state).find((a) => a.type === 'passPriority');
    if (pass) {
      current = apply(current, pass);
      continue;
    }
    if (current.state.turn.awaiting === 'attackers') {
      const noAtk = legalActions(current.state).find((a) => a.type === 'declareAttackers');
      if (noAtk) {
        current = apply(current, noAtk);
        continue;
      }
    }
    if (current.state.turn.awaiting === 'blockers') {
      const noBlk = legalActions(current.state).find((a) => a.type === 'declareBlockers');
      if (noBlk) {
        current = apply(current, noBlk);
        continue;
      }
    }
    break;
  }
  return current;
}

function passUntilEmpty(cur: ReduceResult): ReduceResult {
  return passUntil(cur, (s) => s.stack.length === 0 && s.turn.awaiting === null);
}

// --- Test Cards ---

const UR_DRAGON: CreatureCard = parseCard({
  id: 'w4-ur-dragon',
  name: 'The Ur-Dragon',
  set: SET,
  rarity: 'mythic',
  kind: 'creature',
  supertypes: ['legendary'],
  manaCost: mana({ generic: 4, W: 1, U: 1, B: 1, R: 1, G: 1 }),
  colors: ['W', 'U', 'B', 'R', 'G'],
  subtypes: ['Dragon', 'Avatar'],
  power: 10,
  toughness: 10,
  keywords: ['flying'],
  abilities: [
    { kind: 'staticPlayerRule', players: 'controller', rule: 'eminenceOtherDragonSpellsCostOneLess' },
    AbilitySchema.parse({
      kind: 'triggered',
      condition: 'structured',
      event: {
        kind: 'attacks',
        subject: { controller: 'you', oneOrMore: true, filter: { subtypes: ['Dragon'] } },
      },
      effects: [
        {
          kind: 'pareto43bCommanderWave4Action',
          mode: 'drawForAttackingBatchThenMayPutPermanentFromHand',
          target: NO_TARGET,
        },
      ],
    }),
  ],
}) as CreatureCard;

const SMALL_DRAGON: CreatureCard = creature({
  id: 'w4-small-dragon',
  name: 'Small Dragon',
  manaCost: mana({ generic: 2, R: 1 }),
  colors: ['R'],
  subtypes: ['Dragon'],
  power: 3,
  toughness: 3,
  keywords: ['flying'],
});

const CRUCIBLE_SPIRIT_DRAGON: LandCard = parseCard({
  id: 'w4-crucible',
  name: 'Crucible of the Spirit Dragon',
  set: SET,
  rarity: 'rare',
  kind: 'land',
  subtypes: [],
  producesMana: ['C'],
  abilities: [
    {
      kind: 'activated',
      cost: { mana: mana({ generic: 1 }), tapSelf: true, sacrificeSelf: false },
      effects: [{ kind: 'putCounters', counter: 'storage', count: 1, target: { kind: 'selfPermanent' } }],
    },
    {
      kind: 'activated',
      cost: {
        mana: ZERO,
        tapSelf: true,
        sacrificeSelf: false,
        removeOneOrMoreCounters: { counter: 'storage', from: 'self', printedAsX: true },
      },
      effects: [
        {
          kind: 'pareto43bCommanderWave4Action',
          mode: 'addRemovedCountersManaForSubtype',
          target: NO_TARGET,
          subtype: 'Dragon',
        },
      ],
    },
  ],
}) as LandCard;

const DEATHBRINGER_REGENT: CreatureCard = parseCard({
  id: 'w4-regent',
  name: 'Deathbringer Regent',
  set: SET,
  rarity: 'rare',
  kind: 'creature',
  manaCost: mana({ generic: 5, B: 2 }),
  colors: ['B'],
  subtypes: ['Dragon'],
  power: 5,
  toughness: 6,
  keywords: ['flying'],
  abilities: [
    {
      kind: 'triggered',
      condition: 'selfEnters',
      printedSourceReference: 'thisCreature',
      effects: [
        {
          kind: 'pareto43bCommanderWave4Action',
          mode: 'ifCastFromHandAndOtherCreaturesDestroyAllOtherCreatures',
          target: NO_TARGET,
          count: 5,
        },
      ],
    },
  ],
}) as CreatureCard;

const HERALDS_HORN: ArtifactCard = parseCard({
  id: 'w4-heralds-horn',
  name: "Herald's Horn",
  set: SET,
  rarity: 'uncommon',
  kind: 'artifact',
  manaCost: mana({ generic: 3 }),
  colors: [],
  subtypes: [],
  keywords: [],
  entryReplacement: { kind: 'chooseCreatureType' },
  printedEntryReference: 'thisArtifact',
  abilities: [
    { kind: 'staticPlayerRule', players: 'controller', rule: 'chosenTypeCreatureSpellsCostOneLess' },
    {
      kind: 'triggered',
      condition: 'beginningOfYourUpkeep',
      effects: [
        {
          kind: 'pareto43bCommanderWave4Action',
          mode: 'lookTopPutInHandIfChosenTypeCreature',
          target: NO_TARGET,
        },
      ],
    },
  ],
}) as ArtifactCard;

const MIRROR_FOREBEARS: ArtifactCard = parseCard({
  id: 'w4-mirror',
  name: 'Mirror of the Forebears',
  set: SET,
  rarity: 'uncommon',
  kind: 'artifact',
  manaCost: mana({ generic: 2 }),
  colors: [],
  subtypes: [],
  keywords: [],
  entryReplacement: { kind: 'chooseCreatureType' },
  printedEntryReference: 'thisArtifact',
  abilities: [
    {
      kind: 'activated',
      cost: { mana: mana({ generic: 1 }), tapSelf: false, sacrificeSelf: false },
      effects: [
        {
          kind: 'pareto43bCommanderWave4Action',
          mode: 'selfBecomesCopyOfTargetControlledChosenTypeUntilEotExceptArtifact',
          target: { kind: 'targetCreatureYouControl' },
        },
      ],
    },
  ],
}) as ArtifactCard;

const MONASTERY_SIEGE: EnchantmentCard = parseCard({
  id: 'w4-monastery-siege',
  name: 'Monastery Siege',
  set: SET,
  rarity: 'rare',
  kind: 'enchantment',
  manaCost: mana({ generic: 2, U: 1 }),
  colors: ['U'],
  subtypes: [],
  keywords: [],
  chooseKhansOrDragons: true,
  abilities: [
    AbilitySchema.parse({
      kind: 'triggered',
      condition: 'structured',
      event: { kind: 'phase', step: 'draw', controller: 'you' },
      interveningIf: { kind: 'chosenSiegeMode', mode: 'Khans' },
      effects: [
        {
          kind: 'pareto43bCommanderWave4Action',
          mode: 'drawAdditionalThenDiscard',
          target: NO_TARGET,
        },
      ],
    }),
    {
      kind: 'staticPlayerRule',
      players: 'eachOpponent',
      rule: 'opponentsSpellsTargetingYouOrControlledPermanentCostTwoMore',
      enabledWhile: { kind: 'chosenSiegeMode', mode: 'Dragons' },
    },
  ],
}) as EnchantmentCard;

const ORATOR_OF_OJUTAI: CreatureCard = parseCard({
  id: 'w4-orator',
  name: 'Orator of Ojutai',
  set: SET,
  rarity: 'uncommon',
  kind: 'creature',
  manaCost: mana({ generic: 1, W: 1 }),
  colors: ['W'],
  subtypes: ['Bird', 'Monk'],
  power: 0,
  toughness: 4,
  keywords: ['flying'],
  keywordAbilities: [{ kind: 'defender' }],
  additionalCost: { optionalRevealFromHand: { subtypes: ['Dragon'] } },
  abilities: [
    {
      kind: 'triggered',
      condition: 'selfEnters',
      printedSourceReference: 'thisCreature',
      effects: [
        {
          kind: 'pareto43bCommanderWave4Action',
          mode: 'ifRevealedOrControlledSubtypeAsCastDraw',
          target: NO_TARGET,
          subtype: 'Dragon',
          count: 1,
        },
      ],
    },
  ],
}) as CreatureCard;

const RAMOS: CreatureCard = parseCard({
  id: 'w4-ramos',
  name: 'Ramos, Dragon Engine',
  set: SET,
  rarity: 'mythic',
  kind: 'creature',
  supertypes: ['legendary'],
  artifact: true,
  manaCost: mana({ generic: 6 }),
  colors: [],
  subtypes: ['Dragon'],
  power: 4,
  toughness: 4,
  keywords: ['flying'],
  abilities: [
    AbilitySchema.parse({
      kind: 'triggered',
      condition: 'structured',
      event: { kind: 'casts', subject: { controller: 'you', filter: {} } },
      effects: [
        {
          kind: 'pareto43bCommanderWave4Action',
          mode: 'putPlusOneCountersForTriggeringSpellColors',
          target: NO_TARGET,
        },
      ],
    }),
    {
      kind: 'activated',
      cost: {
        mana: ZERO,
        tapSelf: false,
        sacrificeSelf: false,
        removeCounter: { counter: 'plusOnePlusOne', count: 5 },
      },
      activateOnlyOnceEachTurn: true,
      effects: [
        {
          kind: 'pareto43bCommanderWave4Action',
          mode: 'addTwoOfEachColor',
          target: NO_TARGET,
        },
      ],
    },
  ],
}) as CreatureCard;

const SPELLBOUND_DRAGON: CreatureCard = parseCard({
  id: 'w4-spellbound',
  name: 'Spellbound Dragon',
  set: SET,
  rarity: 'rare',
  kind: 'creature',
  manaCost: mana({ generic: 3, U: 1, R: 1 }),
  colors: ['U', 'R'],
  subtypes: ['Dragon'],
  power: 3,
  toughness: 5,
  keywords: ['flying'],
  abilities: [
    {
      kind: 'triggered',
      condition: 'selfAttacks',
      printedSourceReference: 'thisCreature',
      effects: [
        {
          kind: 'pareto43bCommanderWave4Action',
          mode: 'drawDiscardPumpSelfByDiscardedMv',
          target: NO_TARGET,
        },
      ],
    },
  ],
}) as CreatureCard;

const TAIGAM: CreatureCard = parseCard({
  id: 'w4-taigam',
  name: 'Taigam, Ojutai Master',
  set: SET,
  rarity: 'mythic',
  kind: 'creature',
  supertypes: ['legendary'],
  manaCost: mana({ generic: 2, W: 1, U: 1 }),
  colors: ['W', 'U'],
  subtypes: ['Human', 'Monk'],
  power: 3,
  toughness: 4,
  keywords: [],
  abilities: [
    { kind: 'staticPlayerRule', players: 'controller', rule: 'instantSorceryAndDragonSpellsCantBeCountered' },
    AbilitySchema.parse({
      kind: 'triggered',
      condition: 'structured',
      event: {
        kind: 'casts',
        fromHand: true,
        subject: { controller: 'you', filter: { cardTypes: ['instant', 'sorcery'] } },
      },
      effects: [
        {
          kind: 'pareto43bCommanderWave4Action',
          mode: 'ifSourceAttackedThisTurnTriggeringSpellGainsRebound',
          target: NO_TARGET,
        },
      ],
    }),
  ],
}) as CreatureCard;

const ASHLING: CreatureCard = parseCard({
  id: 'w4-ashling',
  name: 'Ashling, the Limitless',
  set: SET,
  rarity: 'mythic',
  kind: 'creature',
  supertypes: ['legendary'],
  manaCost: mana({ generic: 2, R: 1 }),
  colors: ['R'],
  subtypes: ['Elemental', 'Sorcerer'],
  power: 2,
  toughness: 3,
  keywords: [],
  abilities: [
    {
      kind: 'staticPlayerRule',
      players: 'controller',
      rule: 'elementalPermanentSpellsFromHandGainEvokeFour',
    },
    AbilitySchema.parse({
      kind: 'triggered',
      condition: 'structured',
      event: {
        kind: 'sacrifices',
        subject: { controller: 'you', nontoken: true, filter: { subtypes: ['Elemental'] } },
      },
      effects: [
        {
          kind: 'pareto43bCommanderWave4Action',
          mode: 'createTokenCopyOfSacrificedWithHasteSacrificeAtEndStepUnlessWubrg',
          target: NO_TARGET,
        },
      ],
    }),
  ],
}) as CreatureCard;

const BANE_OF_PROGRESS: CreatureCard = parseCard({
  id: 'w4-bane',
  name: 'Bane of Progress',
  set: SET,
  rarity: 'rare',
  kind: 'creature',
  manaCost: mana({ generic: 4, G: 2 }),
  colors: ['G'],
  subtypes: ['Elemental'],
  power: 2,
  toughness: 2,
  keywords: [],
  abilities: [
    {
      kind: 'triggered',
      condition: 'selfEnters',
      printedSourceReference: 'thisCreature',
      effects: [
        {
          kind: 'pareto43bCommanderWave4Action',
          mode: 'destroyAllArtifactsAndEnchantmentsPutCountersOnSelf',
          target: NO_TARGET,
        },
      ],
    },
  ],
}) as CreatureCard;

const ELEMENTAL_SPECTACLE: SorceryCard = parseCard({
  id: 'w4-spectacle',
  name: 'Elemental Spectacle',
  set: SET,
  rarity: 'rare',
  kind: 'sorcery',
  manaCost: mana({ generic: 5, G: 1 }),
  colors: ['G'],
  effects: [
    {
      kind: 'pareto43bCommanderWave4Action',
      mode: 'vividCreateTokensThenGainLifePerCreature',
      target: NO_TARGET,
      tokenPower: 5,
      tokenToughness: 5,
      tokenColors: ['R', 'G'],
      tokenSubtypes: ['Elemental'],
    },
  ],
}) as SorceryCard;

const FURY: CreatureCard = parseCard({
  id: 'w4-fury',
  name: 'Fury',
  set: SET,
  rarity: 'mythic',
  kind: 'creature',
  manaCost: mana({ generic: 3, R: 2 }),
  colors: ['R'],
  subtypes: ['Elemental', 'Incarnation'],
  power: 3,
  toughness: 3,
  keywords: [],
  keywordAbilities: [
    { kind: 'doubleStrike' },
    { kind: 'evoke', cost: ZERO, exileColor: 'R', printedLast: true },
  ],
  abilities: [
    {
      kind: 'triggered',
      condition: 'selfEnters',
      printedSourceReference: 'thisCreature',
      effects: [
        {
          kind: 'pareto43bCommanderWave4Action',
          mode: 'dealDividedDamageAmongCreaturesAndPlaneswalkers',
          count: 4,
          target: {
            kind: 'targetPermanent',
            filter: { cardTypes: ['creature', 'planeswalker'] },
            count: 4,
          },
        },
      ],
    },
  ],
}) as CreatureCard;

const JEGANTHA: CreatureCard = parseCard({
  id: 'w4-jegantha',
  name: 'Jegantha, the Wellspring',
  set: SET,
  rarity: 'rare',
  kind: 'creature',
  supertypes: ['legendary'],
  manaCost: mana({ generic: 4, R: 1 }),
  colors: ['R'],
  subtypes: ['Elemental', 'Elk'],
  power: 5,
  toughness: 5,
  keywords: [],
  companion: { rule: 'noDuplicateManaSymbols', printedReminder: true },
  abilities: [
    {
      kind: 'activated',
      cost: { mana: ZERO, tapSelf: true, sacrificeSelf: false },
      effects: [
        {
          kind: 'pareto43bCommanderWave4Action',
          mode: 'addWubrgNoGeneric',
          target: NO_TARGET,
        },
      ],
    },
  ],
}) as CreatureCard;

const OMNATH: CreatureCard = parseCard({
  id: 'w4-omnath',
  name: 'Omnath, Locus of the Roil',
  set: SET,
  rarity: 'mythic',
  kind: 'creature',
  supertypes: ['legendary'],
  manaCost: mana({ generic: 1, G: 1, U: 1, R: 1 }),
  colors: ['U', 'R', 'G'],
  subtypes: ['Elemental'],
  power: 3,
  toughness: 3,
  keywords: [],
  abilities: [
    AbilitySchema.parse({
      kind: 'triggered',
      condition: 'structured',
      printedAbilityWord: 'Landfall',
      event: { kind: 'enters', subject: { controller: 'you', filter: { cardTypes: ['land'] } } },
      effects: [
        {
          kind: 'putCounters',
          counter: 'plusOnePlusOne',
          count: 1,
          target: { kind: 'targetPermanentYouControl', filter: { subtypes: ['Elemental'] } },
        },
        {
          kind: 'pareto43bCommanderWave4Action',
          mode: 'drawIfControlAtLeastLands',
          count: 8,
          target: NO_TARGET,
        },
      ],
    }),
  ],
}) as CreatureCard;

const REALITY_SHIFT: InstantCard = parseCard({
  id: 'w4-reality-shift',
  name: 'Reality Shift',
  set: SET,
  rarity: 'uncommon',
  kind: 'instant',
  manaCost: mana({ generic: 1, U: 1 }),
  colors: ['U'],
  effects: [
    {
      kind: 'pareto43bCommanderWave4Action',
      mode: 'exileTargetCreatureItsControllerManifestsTop',
      target: { kind: 'targetCreature' },
    },
  ],
}) as InstantCard;

const REALMWALKER: CreatureCard = parseCard({
  id: 'w4-realmwalker',
  name: 'Realmwalker',
  set: SET,
  rarity: 'rare',
  kind: 'creature',
  manaCost: mana({ generic: 2, G: 1 }),
  colors: ['G'],
  subtypes: ['Shapeshifter'],
  power: 2,
  toughness: 3,
  keywords: [],
  keywordAbilities: [{ kind: 'changeling' }],
  entryReplacement: { kind: 'chooseCreatureType' },
  printedEntryReference: 'thisCreature',
  abilities: [
    { kind: 'staticPlayerRule', players: 'controller', rule: 'lookAtTopCardOfLibraryAnyTime' },
    { kind: 'staticPlayerRule', players: 'controller', rule: 'castChosenTypeCreatureSpellsFromTopOfLibrary' },
  ],
}) as CreatureCard;

const SELVALA: CreatureCard = parseCard({
  id: 'w4-selvala',
  name: 'Selvala, Heart of the Wilds',
  set: SET,
  rarity: 'mythic',
  kind: 'creature',
  supertypes: ['legendary'],
  manaCost: mana({ generic: 1, G: 2 }),
  colors: ['G'],
  subtypes: ['Elf', 'Scout'],
  power: 2,
  toughness: 3,
  keywords: [],
  abilities: [
    AbilitySchema.parse({
      kind: 'triggered',
      condition: 'structured',
      event: { kind: 'enters', subject: { other: true, filter: { cardTypes: ['creature'] } } },
      effects: [
        {
          kind: 'pareto43bCommanderWave4Action',
          mode: 'enteringCreatureControllerMayDrawIfGreatestPower',
          target: NO_TARGET,
        },
      ],
    }),
    {
      kind: 'activated',
      cost: { mana: mana({ G: 1 }), tapSelf: true, sacrificeSelf: false },
      effects: [
        {
          kind: 'pareto43bCommanderWave4Action',
          mode: 'addManaEqualGreatestControlledPower',
          target: NO_TARGET,
        },
      ],
    },
  ],
}) as CreatureCard;

const SPRINGLEAF_PARADE: EnchantmentCard = parseCard({
  id: 'w4-springleaf',
  name: 'Springleaf Parade',
  set: SET,
  rarity: 'rare',
  kind: 'enchantment',
  manaCost: mana({ G: 2, hasX: true }),
  colors: ['G'],
  subtypes: [],
  keywords: [],
  abilities: [
    {
      kind: 'triggered',
      condition: 'selfEnters',
      printedSourceReference: 'thisEnchantment',
      effects: [
        {
          kind: 'createToken',
          count: { kind: 'chosenX' },
          token: {
            name: 'Shapeshifter',
            power: 1,
            toughness: 1,
            colors: [],
            subtypes: ['Shapeshifter'],
            keywords: [],
            keywordAbilities: [{ kind: 'changeling' }],
          },
        },
      ],
    },
    { kind: 'staticPlayerRule', players: 'controller', rule: 'creatureTokensYouControlHaveTapAddAnyColor' },
  ],
}) as EnchantmentCard;

const SUBTERFUGE: CreatureCard = parseCard({
  id: 'w4-subterfuge',
  name: 'Subterfuge',
  set: SET,
  rarity: 'rare',
  kind: 'creature',
  manaCost: mana({ generic: 4, U: 1 }),
  colors: ['U'],
  subtypes: ['Elemental', 'Incarnation'],
  power: 3,
  toughness: 5,
  keywords: [],
  abilities: [
    {
      kind: 'triggered',
      condition: 'selfEnters',
      printedSourceReference: 'thisCreature',
      effects: [
        {
          kind: 'pareto43bCommanderWave4Action',
          mode: 'grantFlyingAndCombatDamageDrawThatManyUntilEot',
          target: { kind: 'targetCreature' },
        },
      ],
    },
  ],
}) as CreatureCard;

const YAROK: CreatureCard = parseCard({
  id: 'w4-yarok',
  name: 'Yarok, the Desecrated',
  set: SET,
  rarity: 'mythic',
  kind: 'creature',
  supertypes: ['legendary'],
  manaCost: mana({ generic: 2, B: 1, G: 1, U: 1 }),
  colors: ['U', 'B', 'G'],
  subtypes: ['Elemental', 'Horror'],
  power: 3,
  toughness: 5,
  keywords: ['deathtouch', 'lifelink'],
  abilities: [
    { kind: 'staticPlayerRule', players: 'controller', rule: 'permanentEtbTriggersAdditionalTime' },
  ],
}) as CreatureCard;

// --- Tests ---

describe('Wave 4 Commander Precons kernel behavior (draconic-domination)', () => {
  it('The Ur-Dragon: Eminence reduces other Dragon spells from command zone, and attack trigger draws N and puts permanent from hand', () => {
    const nonDragon = creature({
      id: 'w4-bear',
      name: 'Grizzly Bear',
      manaCost: mana({ generic: 2, G: 1 }),
      colors: ['G'],
      subtypes: ['Bear'],
      power: 2,
      toughness: 2,
    });
    const bigPermanent = creature({
      id: 'w4-free-perm',
      name: 'Free Permanent',
      manaCost: mana({ generic: 7 }),
      colors: [],
      subtypes: ['Golem'],
      power: 7,
      toughness: 7,
    });

    const s1 = scenario({
      commanders: [UR_DRAGON, nonDragon],
      battlefield: [...bfLands(MOUNTAIN, 1), ...bfLands(FOREST, 1)],
      hands: [[SMALL_DRAGON, nonDragon], []],
      libraries: [[PLAINS], [PLAINS]],
    });
    const castDragon = legalActions(s1.state).find(
      (a) => a.type === 'castSpell' && a.oid === handOidOf(s1.state, 0, 'Small Dragon'),
    );
    const castBear = legalActions(s1.state).find(
      (a) => a.type === 'castSpell' && a.oid === handOidOf(s1.state, 0, 'Grizzly Bear'),
    );
    expect(castDragon).toBeDefined();
    expect(castBear).toBeUndefined();

    let cur = scenario({
      battlefield: [
        { card: UR_DRAGON, controller: 0 },
        { card: SMALL_DRAGON, controller: 0 },
      ],
      hands: [[bigPermanent], []],
      libraries: [[PLAINS, MOUNTAIN, FOREST], [PLAINS]],
      step: 'declareAttackers',
    });
    const urOid = oidOf(cur.state, 'The Ur-Dragon');
    const smOid = oidOf(cur.state, 'Small Dragon');
    cur = apply(cur, {
      type: 'declareAttackers',
      player: 0,
      attackers: [
        { oid: urOid, defender: 1 },
        { oid: smOid, defender: 1 },
      ],
    });
    cur = passUntil(cur, (s) => s.turn.awaiting === 'resolutionChoice');
    expect(cur.state.players[0].hand).toHaveLength(3);
    const freeOid = handOidOf(cur.state, 0, 'Free Permanent');
    const pickFree = legalActions(cur.state).find(
      (a) => a.type === 'answerResolutionChoice' && a.option === `hand:${freeOid}`,
    );
    expect(pickFree).toBeDefined();
    cur = apply(cur, pickFree!);
    cur = passUntilEmpty(cur);
    expect(lookupObject(cur.state.objects, freeOid)?.zone).toBe('battlefield');
  });

  it('Crucible of the Spirit Dragon: adds storage counters and removes X for Dragon-restricted mana', () => {
    const nonDragon = creature({
      id: 'w4-non-dragon',
      name: 'Non Dragon',
      manaCost: mana({ generic: 1, R: 1 }),
      colors: ['R'],
      subtypes: ['Goblin'],
      power: 2,
      toughness: 2,
    });
    let cur = scenario({
      battlefield: [{ card: CRUCIBLE_SPIRIT_DRAGON, controller: 0 }],
      hands: [[SMALL_DRAGON, nonDragon], []],
      libraries: [[PLAINS], [PLAINS]],
    });
    const crucibleOid = oidOf(cur.state, 'Crucible of the Spirit Dragon');
    const existing = lookupObject(cur.state.objects, crucibleOid)!;
    cur = patchObject(cur, crucibleOid, {
      counters: setCounterCount(existing.counters, 'storage', 3),
    });

    const removeAct = legalActions(cur.state).find(
      (a) => a.type === 'activateAbility' && a.oid === crucibleOid && a.abilityIndex === 1 && a.x === 3,
    );
    expect(removeAct).toBeDefined();
    cur = apply(cur, removeAct!);
    cur = passUntil(cur, (s) => s.pendingManaCombination !== undefined);
    for (let i = 0; i < 3; i += 1) {
      const pick = legalActions(cur.state).find((a) => a.type === 'activateManaAbility' && a.color === 'R');
      expect(pick).toBeDefined();
      cur = apply(cur, pick!);
    }
    expect(cur.state.players[0].pool.R).toBe(3);
    expect(cur.state.players[0].pool.restrictedSubtype?.some((e) => e.subtype === 'Dragon')).toBe(true);
    expect(
      legalActions(cur.state).some(
        (a) => a.type === 'castSpell' && a.oid === handOidOf(cur.state, 0, 'Small Dragon'),
      ),
    ).toBe(true);
    expect(
      legalActions(cur.state).some(
        (a) => a.type === 'castSpell' && a.oid === handOidOf(cur.state, 0, 'Non Dragon'),
      ),
    ).toBe(false);
  });

  it('Deathbringer Regent: destroys all other creatures only when cast from hand with 5+ other creatures', () => {
    const filler = (n: number) =>
      creature({
        id: `w4-f-${n}`,
        name: `Filler ${n}`,
        manaCost: mana({ generic: 1 }),
        power: 1,
        toughness: 1,
      });
    let cur5 = scenario({
      battlefield: [
        ...bfLands(SWAMP, 7),
        { card: filler(1), controller: 1 },
        { card: filler(2), controller: 1 },
        { card: filler(3), controller: 1 },
        { card: filler(4), controller: 1 },
        { card: filler(5), controller: 0 },
      ],
      hands: [[DEATHBRINGER_REGENT], []],
      libraries: [[PLAINS], [PLAINS]],
    });
    cur5 = apply(cur5, {
      type: 'castSpell',
      player: 0,
      oid: handOidOf(cur5.state, 0, 'Deathbringer Regent'),
      targets: [],
    });
    cur5 = passUntilEmpty(cur5);
    expect(oidsOf(cur5.state, 'Deathbringer Regent')).toHaveLength(1);
    expect(cur5.state.battlefield.filter((oid) => hasCardType(cur5.state, oid, 'creature'))).toHaveLength(1);

    let cur4 = scenario({
      battlefield: [
        ...bfLands(SWAMP, 7),
        { card: filler(1), controller: 1 },
        { card: filler(2), controller: 1 },
        { card: filler(3), controller: 1 },
        { card: filler(4), controller: 1 },
      ],
      hands: [[DEATHBRINGER_REGENT], []],
      libraries: [[PLAINS], [PLAINS]],
    });
    cur4 = apply(cur4, {
      type: 'castSpell',
      player: 0,
      oid: handOidOf(cur4.state, 0, 'Deathbringer Regent'),
      targets: [],
    });
    cur4 = passUntilEmpty(cur4);
    expect(cur4.state.battlefield.filter((oid) => hasCardType(cur4.state, oid, 'creature'))).toHaveLength(5);
  });

  it("Herald's Horn: discounts chosen creature type spells and lets controller put matching top card into hand on upkeep", () => {
    let cur = scenario({
      battlefield: [...bfLands(MOUNTAIN, 2), { card: HERALDS_HORN, controller: 0 }],
      hands: [[SMALL_DRAGON], []],
      libraries: [
        [PLAINS, SMALL_DRAGON, PLAINS],
        [PLAINS, PLAINS, PLAINS],
      ],
    });
    const hornOid = oidOf(cur.state, "Herald's Horn");
    cur = patchObject(cur, hornOid, { chosenCreatureType: 'Dragon' });

    expect(
      legalActions(cur.state).some(
        (a) => a.type === 'castSpell' && a.oid === handOidOf(cur.state, 0, 'Small Dragon'),
      ),
    ).toBe(true);

    cur = passUntil(
      cur,
      (s) => s.turn.active === 0 && s.turn.step === 'upkeep' && s.turn.awaiting === 'resolutionChoice',
    );
    expect(cur.state.turn.awaiting).toBe('resolutionChoice');
    const beforeHand = cur.state.players[0].hand.length;
    const putAct = legalActions(cur.state).find(
      (a) => a.type === 'answerResolutionChoice' && a.option === 'putInHand',
    );
    expect(putAct).toBeDefined();
    cur = apply(cur, putAct!);
    expect(cur.state.players[0].hand.length).toBe(beforeHand + 1);
  });

  it('Mirror of the Forebears: targets only controlled creatures of chosen type and copies them as an artifact', () => {
    const bear = creature({
      id: 'w4-m-bear',
      name: 'Forest Bear',
      manaCost: mana({ generic: 1, G: 1 }),
      colors: ['G'],
      subtypes: ['Bear'],
      power: 2,
      toughness: 2,
    });
    let cur = scenario({
      battlefield: [
        ...bfLands(MOUNTAIN, 1),
        { card: MIRROR_FOREBEARS, controller: 0 },
        { card: SMALL_DRAGON, controller: 0 },
        { card: bear, controller: 0 },
      ],
      libraries: [[PLAINS], [PLAINS]],
    });
    const mirrorOid = oidOf(cur.state, 'Mirror of the Forebears');
    cur = patchObject(cur, mirrorOid, { chosenCreatureType: 'Dragon' });

    const dragonOid = oidOf(cur.state, 'Small Dragon');
    const bearOid = oidOf(cur.state, 'Forest Bear');
    const acts = legalActions(cur.state).filter((a) => a.type === 'activateAbility' && a.oid === mirrorOid);
    expect(acts).toHaveLength(1);
    expect(acts[0]?.type === 'activateAbility' && acts[0].targets[0]).toEqual({
      kind: 'permanent',
      oid: dragonOid,
    });
    expect(
      acts.some(
        (a) =>
          a.type === 'activateAbility' && a.targets[0]?.kind === 'permanent' && a.targets[0].oid === bearOid,
      ),
    ).toBe(false);

    cur = apply(cur, acts[0]!);
    cur = passUntilEmpty(cur);
    expect(powerOf(cur.state, mirrorOid)).toBe(3);
    expect(toughnessOf(cur.state, mirrorOid)).toBe(3);
    expect(hasCardType(cur.state, mirrorOid, 'artifact')).toBe(true);
    expect(hasCardType(cur.state, mirrorOid, 'creature')).toBe(true);
    expect(hasKeyword(cur.state, mirrorOid, 'flying')).toBe(true);
  });

  it('Monastery Siege: Khans draws & discards on draw step; Dragons taxes opponent spells targeting you or your permanents by {2}', () => {
    let khans = scenario({
      battlefield: [{ card: MONASTERY_SIEGE, controller: 0 }],
      hands: [[PLAINS], []],
      libraries: [
        [MOUNTAIN, ISLAND, FOREST, PLAINS],
        [PLAINS, PLAINS, PLAINS],
      ],
    });
    khans = patchObject(khans, oidOf(khans.state, 'Monastery Siege'), { chosenSiegeMode: 'Khans' });
    khans = passUntil(
      khans,
      (s) => s.turn.active === 0 && s.turn.step === 'draw' && s.turn.awaiting === 'resolutionChoice',
    );
    expect(khans.state.turn.awaiting).toBe('resolutionChoice');
    const discardOpt = legalActions(khans.state).find((a) => a.type === 'answerResolutionChoice');
    expect(discardOpt).toBeDefined();
    const handBefore = khans.state.players[0].hand.length;
    khans = apply(khans, discardOpt!);
    expect(khans.state.players[0].hand.length).toBe(handBefore - 1);

    const bolt = instant({
      id: 'w4-bolt',
      name: 'Lightning Bolt',
      manaCost: mana({ R: 1 }),
      colors: ['R'],
      effects: [{ kind: 'dealDamage', amount: 3, target: { kind: 'anyTarget' } }],
    });
    let dragons2 = scenario({
      battlefield: [{ card: MONASTERY_SIEGE, controller: 0 }, ...bfLands(MOUNTAIN, 2, 1)],
      hands: [[], [bolt]],
      libraries: [[PLAINS], [PLAINS]],
      active: 1,
    });
    dragons2 = patchObject(dragons2, oidOf(dragons2.state, 'Monastery Siege'), {
      chosenSiegeMode: 'Dragons',
    });
    const boltActions2 = legalActions(dragons2.state).filter((a) => a.type === 'castSpell');
    expect(
      boltActions2.some(
        (a) => a.type === 'castSpell' && a.targets[0]?.kind === 'player' && a.targets[0].player === 0,
      ),
    ).toBe(false);
    expect(
      boltActions2.some(
        (a) => a.type === 'castSpell' && a.targets[0]?.kind === 'player' && a.targets[0].player === 1,
      ),
    ).toBe(true);

    let dragons3 = scenario({
      battlefield: [{ card: MONASTERY_SIEGE, controller: 0 }, ...bfLands(MOUNTAIN, 3, 1)],
      hands: [[], [bolt]],
      libraries: [[PLAINS], [PLAINS]],
      active: 1,
    });
    dragons3 = patchObject(dragons3, oidOf(dragons3.state, 'Monastery Siege'), {
      chosenSiegeMode: 'Dragons',
    });
    expect(
      legalActions(dragons3.state).some(
        (a) => a.type === 'castSpell' && a.targets[0]?.kind === 'player' && a.targets[0].player === 0,
      ),
    ).toBe(true);
  });

  it('Orator of Ojutai: draws a card on ETB if you revealed a Dragon or controlled a Dragon as you cast it', () => {
    let curReveal = scenario({
      battlefield: [...bfLands(PLAINS, 2)],
      hands: [[ORATOR_OF_OJUTAI, SMALL_DRAGON], []],
      libraries: [[MOUNTAIN], [PLAINS]],
    });
    const oratorOid = handOidOf(curReveal.state, 0, 'Orator of Ojutai');
    const dragonOid = handOidOf(curReveal.state, 0, 'Small Dragon');
    const castWithReveal = legalActions(curReveal.state).find(
      (a) => a.type === 'castSpell' && a.oid === oratorOid && (a.reveals?.includes(dragonOid) ?? false),
    );
    expect(castWithReveal).toBeDefined();
    curReveal = apply(curReveal, castWithReveal!);
    curReveal = passUntilEmpty(curReveal);
    expect(curReveal.state.players[0].hand).toHaveLength(2);

    let curControl = scenario({
      battlefield: [...bfLands(PLAINS, 2), { card: SMALL_DRAGON, controller: 0 }],
      hands: [[ORATOR_OF_OJUTAI], []],
      libraries: [[MOUNTAIN], [PLAINS]],
    });
    curControl = apply(curControl, {
      type: 'castSpell',
      player: 0,
      oid: handOidOf(curControl.state, 0, 'Orator of Ojutai'),
      targets: [],
    });
    curControl = passUntilEmpty(curControl);
    expect(curControl.state.players[0].hand).toHaveLength(1);

    let curNone = scenario({
      battlefield: [...bfLands(PLAINS, 2)],
      hands: [[ORATOR_OF_OJUTAI], []],
      libraries: [[MOUNTAIN], [PLAINS]],
    });
    curNone = apply(curNone, {
      type: 'castSpell',
      player: 0,
      oid: handOidOf(curNone.state, 0, 'Orator of Ojutai'),
      targets: [],
    });
    curNone = passUntilEmpty(curNone);
    expect(curNone.state.players[0].hand).toHaveLength(0);
  });

  it('Ramos, Dragon Engine: gains counters per spell color and removes 5 counters for WUBRGx2 once per turn', () => {
    const threeColorSpell = creature({
      id: 'w4-3c',
      name: 'Three Color',
      manaCost: mana({ W: 1, U: 1, B: 1 }),
      colors: ['W', 'U', 'B'],
      subtypes: ['Human'],
      power: 2,
      toughness: 2,
    });
    let cur = scenario({
      battlefield: [
        { card: RAMOS, controller: 0 },
        ...bfLands(PLAINS, 1),
        ...bfLands(ISLAND, 1),
        ...bfLands(SWAMP, 1),
      ],
      hands: [[threeColorSpell], []],
      libraries: [[PLAINS], [PLAINS]],
    });
    const ramosOid = oidOf(cur.state, 'Ramos, Dragon Engine');
    cur = patchObject(cur, ramosOid, {
      counters: setCounterCount(lookupObject(cur.state.objects, ramosOid)!.counters, 'plusOnePlusOne', 7),
    });

    cur = apply(cur, {
      type: 'castSpell',
      player: 0,
      oid: handOidOf(cur.state, 0, 'Three Color'),
      targets: [],
    });
    cur = passUntilEmpty(cur);
    expect(counterCount(lookupObject(cur.state.objects, ramosOid)!.counters, 'plusOnePlusOne')).toBe(10);

    const manaAct = legalActions(cur.state).find((a) => a.type === 'activateAbility' && a.oid === ramosOid);
    expect(manaAct).toBeDefined();
    cur = apply(cur, manaAct!);
    cur = passUntilEmpty(cur);
    expect(cur.state.players[0].pool).toMatchObject({ W: 2, U: 2, B: 2, R: 2, G: 2 });
    expect(counterCount(lookupObject(cur.state.objects, ramosOid)!.counters, 'plusOnePlusOne')).toBe(5);
    expect(legalActions(cur.state).some((a) => a.type === 'activateAbility' && a.oid === ramosOid)).toBe(
      false,
    );
  });

  it('Spellbound Dragon: draws, discards, and pumps +X/+0 equal to discarded mana value on attack', () => {
    const mv6Card = creature({
      id: 'w4-mv6',
      name: 'Six Drop',
      manaCost: mana({ generic: 6 }),
      colors: [],
      subtypes: ['Golem'],
      power: 5,
      toughness: 5,
    });
    let cur = scenario({
      battlefield: [{ card: SPELLBOUND_DRAGON, controller: 0 }],
      hands: [[mv6Card], []],
      libraries: [[PLAINS], [PLAINS]],
      step: 'declareAttackers',
    });
    const dragonOid = oidOf(cur.state, 'Spellbound Dragon');
    const mv6Oid = handOidOf(cur.state, 0, 'Six Drop');
    cur = apply(cur, {
      type: 'declareAttackers',
      player: 0,
      attackers: [{ oid: dragonOid, defender: 1 }],
    });
    cur = passUntil(cur, (s) => s.turn.awaiting === 'resolutionChoice');
    const discAct = legalActions(cur.state).find(
      (a) => a.type === 'answerResolutionChoice' && a.option === `discard:${mv6Oid}`,
    );
    expect(discAct).toBeDefined();
    cur = apply(cur, discAct!);
    cur = passUntilEmpty(cur);
    expect(inGraveyard(cur.state, mv6Oid)).toBe(true);
    expect(powerOf(cur.state, dragonOid)).toBe(9);
    expect(toughnessOf(cur.state, dragonOid)).toBe(5);
  });

  it('Taigam, Ojutai Master: prevents countering instant/sorcery/Dragon spells and grants rebound after attacking', () => {
    const cancel = instant({
      id: 'w4-cancel',
      name: 'Cancel',
      manaCost: mana({ generic: 1, U: 2 }),
      colors: ['U'],
      effects: [{ kind: 'counterSpell' }],
    });
    const optSpell = instant({
      id: 'w4-draw1',
      name: 'Quick Draw',
      manaCost: mana({ U: 1 }),
      colors: ['U'],
      effects: [{ kind: 'drawCards', count: 1, target: NO_TARGET }],
    });
    let cur = scenario({
      battlefield: [{ card: TAIGAM, controller: 0 }, ...bfLands(ISLAND, 2, 0), ...bfLands(ISLAND, 3, 1)],
      hands: [[optSpell], [cancel]],
      libraries: [[PLAINS, MOUNTAIN], [PLAINS]],
      step: 'declareAttackers',
    });
    const taigamOid = oidOf(cur.state, 'Taigam, Ojutai Master');
    cur = apply(cur, {
      type: 'declareAttackers',
      player: 0,
      attackers: [{ oid: taigamOid, defender: 1 }],
    });
    cur = passUntil(cur, (s) => s.turn.step === 'postcombatMain' && s.turn.priority === 0);
    const optOid = handOidOf(cur.state, 0, 'Quick Draw');
    const castOpt = legalActions(cur.state).find((a) => a.type === 'castSpell' && a.oid === optOid);
    expect(castOpt).toBeDefined();
    cur = apply(cur, castOpt!);
    cur = apply(cur, { type: 'passPriority', player: 0 });
    const cancelAct = legalActions(cur.state).find((a) => a.type === 'castSpell');
    if (cancelAct) cur = apply(cur, cancelAct);
    cur = passUntilEmpty(cur);
    expect(lookupObject(cur.state.objects, optOid)?.zone).toBe('exile');
    expect(cur.state.delayedRebounds?.some((r) => r.oid === optOid)).toBe(true);
  });
});

describe('Wave 4 Commander Precons kernel behavior (dance-of-the-elements)', () => {
  it('Ashling, the Limitless: grants Elemental spells evoke {4} and copies sacrificed nontoken Elementals with end-step WUBRG sacrifice', () => {
    const bigElem = creature({
      id: 'w4-big-elem',
      name: 'Massive Elemental',
      manaCost: mana({ generic: 6, R: 2 }),
      colors: ['R'],
      subtypes: ['Elemental'],
      power: 6,
      toughness: 6,
    });
    let cur = scenario({
      battlefield: [{ card: ASHLING, controller: 0 }, ...bfLands(MOUNTAIN, 4)],
      hands: [[bigElem], []],
      libraries: [[PLAINS], [PLAINS]],
    });
    const elemHand = handOidOf(cur.state, 0, 'Massive Elemental');
    const evokeCast = legalActions(cur.state).find(
      (a) => a.type === 'castSpell' && a.oid === elemHand && a.castingCost === 'evoke',
    );
    expect(evokeCast).toBeDefined();
    cur = apply(cur, evokeCast!);
    cur = passUntilEmpty(cur);
    expect(inGraveyard(cur.state, elemHand)).toBe(true);
    const copies = oidsOf(cur.state, 'Massive Elemental');
    expect(copies).toHaveLength(1);
    expect(lookupObject(cur.state.objects, copies[0]!)?.token).toBe(true);
    expect(hasKeyword(cur.state, copies[0]!, 'haste')).toBe(true);
    expect(cur.state.delayedSacrificeUnlessWubrgAtEndStep).toHaveLength(1);

    cur = passUntil(cur, (s) => s.turn.step === 'end' && s.turn.active === 0);
    expect(oidsOf(cur.state, 'Massive Elemental')).toHaveLength(0);
  });

  it('Bane of Progress: destroys all artifacts & enchantments and gains +1/+1 counters per destroyed permanent', () => {
    const art: ArtifactCard = parseCard({
      id: 'w4-art',
      name: 'Relic',
      set: SET,
      rarity: 'common',
      kind: 'artifact',
      manaCost: mana({ generic: 1 }),
      colors: [],
      subtypes: [],
      keywords: [],
      abilities: [],
    }) as ArtifactCard;
    const indestArt: ArtifactCard = parseCard({
      id: 'w4-ind-art',
      name: 'Darksteel Relic',
      set: SET,
      rarity: 'uncommon',
      kind: 'artifact',
      manaCost: mana({ generic: 0 }),
      colors: [],
      subtypes: [],
      keywords: [],
      keywordAbilities: [{ kind: 'indestructible' }],
      abilities: [],
    }) as ArtifactCard;
    const ench: EnchantmentCard = parseCard({
      id: 'w4-ench',
      name: 'Aura-less',
      set: SET,
      rarity: 'common',
      kind: 'enchantment',
      manaCost: mana({ generic: 1, W: 1 }),
      colors: ['W'],
      subtypes: [],
      keywords: [],
      abilities: [],
    }) as EnchantmentCard;

    let cur = scenario({
      battlefield: [
        ...bfLands(FOREST, 6),
        { card: art, controller: 1 },
        { card: ench, controller: 1 },
        { card: indestArt, controller: 1 },
      ],
      hands: [[BANE_OF_PROGRESS], []],
      libraries: [[PLAINS], [PLAINS]],
    });
    cur = apply(cur, {
      type: 'castSpell',
      player: 0,
      oid: handOidOf(cur.state, 0, 'Bane of Progress'),
      targets: [],
    });
    cur = passUntilEmpty(cur);
    const baneOid = oidOf(cur.state, 'Bane of Progress');
    expect(oidsOf(cur.state, 'Darksteel Relic')).toHaveLength(1);
    expect(counterCount(lookupObject(cur.state.objects, baneOid)!.counters, 'plusOnePlusOne')).toBe(2);
    expect(powerOf(cur.state, baneOid)).toBe(4);
  });

  it('Elemental Spectacle: creates 5/5 R/G Elemental tokens per distinct permanent color and gains life per creature controlled', () => {
    const wPerm = creature({
      id: 'w4-w',
      name: 'White Guy',
      manaCost: mana({ W: 1 }),
      colors: ['W'],
      power: 1,
      toughness: 1,
    });
    const uPerm = creature({
      id: 'w4-u',
      name: 'Blue Guy',
      manaCost: mana({ U: 1 }),
      colors: ['U'],
      power: 1,
      toughness: 1,
    });
    const rgPerm = creature({
      id: 'w4-rg',
      name: 'Gruul Guy',
      manaCost: mana({ R: 1, G: 1 }),
      colors: ['R', 'G'],
      power: 2,
      toughness: 2,
    });
    let cur = scenario({
      battlefield: [
        ...bfLands(FOREST, 6),
        { card: wPerm, controller: 0 },
        { card: uPerm, controller: 0 },
        { card: rgPerm, controller: 0 },
      ],
      hands: [[ELEMENTAL_SPECTACLE], []],
      libraries: [[PLAINS], [PLAINS]],
    });
    const lifeBefore = cur.state.players[0].life;
    const castSpec = legalActions(cur.state).find(
      (a) => a.type === 'castSpell' && a.oid === handOidOf(cur.state, 0, 'Elemental Spectacle'),
    );
    expect(castSpec).toBeDefined();
    cur = apply(cur, castSpec!);
    cur = passUntilEmpty(cur);
    const tokens = cur.state.battlefield.filter(
      (oid) => lookupObject(cur.state.objects, oid)?.token === true,
    );
    expect(tokens).toHaveLength(4);
    expect(powerOf(cur.state, tokens[0]!)).toBe(5);
    expect(cur.state.players[0].life).toBe(lifeBefore + 7);
  });

  it('Fury: evokes by exiling a red card and divides 4 damage among targeted creatures', () => {
    const redPitch = creature({
      id: 'w4-red-pitch',
      name: 'Red Pitch',
      manaCost: mana({ R: 1 }),
      colors: ['R'],
      power: 1,
      toughness: 1,
    });
    const t1 = creature({
      id: 'w4-t1',
      name: 'Target One',
      manaCost: mana({ generic: 2 }),
      power: 2,
      toughness: 3,
    });
    const t2 = creature({
      id: 'w4-t2',
      name: 'Target Two',
      manaCost: mana({ generic: 2 }),
      power: 2,
      toughness: 3,
    });
    let cur = scenario({
      battlefield: [
        { card: t1, controller: 1 },
        { card: t2, controller: 1 },
      ],
      hands: [[FURY, redPitch], []],
      libraries: [[PLAINS], [PLAINS]],
    });
    const furyOid = handOidOf(cur.state, 0, 'Fury');
    const pitchOid = handOidOf(cur.state, 0, 'Red Pitch');
    const t1Oid = oidOf(cur.state, 'Target One');
    const t2Oid = oidOf(cur.state, 'Target Two');
    const evokeAct = legalActions(cur.state).find(
      (a) => a.type === 'castSpell' && a.oid === furyOid && a.castingCost === 'evoke',
    );
    expect(evokeAct).toBeDefined();
    cur = apply(cur, evokeAct!);
    expect(lookupObject(cur.state.objects, pitchOid)?.zone).toBe('exile');

    cur = passUntil(cur, (s) => s.turn.awaiting === 'triggerTargets' || s.turn.awaiting === 'pluralTargets');
    if (cur.state.turn.awaiting === 'triggerTargets') {
      const startPlural = legalActions(cur.state).find((a) => a.type === 'chooseTriggerTargets');
      if (startPlural) cur = apply(cur, startPlural);
    }
    if (cur.state.turn.awaiting === 'pluralTargets') {
      const pick1 = legalActions(cur.state).find(
        (a) => a.type === 'choosePluralTarget' && a.target?.kind === 'permanent' && a.target.oid === t1Oid,
      );
      expect(pick1).toBeDefined();
      cur = apply(cur, pick1!);
      const pick2 = legalActions(cur.state).find(
        (a) => a.type === 'choosePluralTarget' && a.target?.kind === 'permanent' && a.target.oid === t2Oid,
      );
      expect(pick2).toBeDefined();
      cur = apply(cur, pick2!);
      const done = legalActions(cur.state).find((a) => a.type === 'choosePluralTarget' && a.target === null);
      expect(done).toBeDefined();
      cur = apply(cur, done!);
    }
    while (cur.state.turn.awaiting === 'damageAllocation') {
      const alloc = legalActions(cur.state).find((a) => a.type === 'allocateDividedDamage' && a.amount === 2);
      expect(alloc).toBeDefined();
      cur = apply(cur, alloc!);
    }
    cur = passUntilEmpty(cur);
    expect(damageOn(cur.state, t1Oid)).toBe(2);
    expect(damageOn(cur.state, t2Oid)).toBe(2);
    expect(inGraveyard(cur.state, furyOid)).toBe(true);
  });

  it("Jegantha, the Wellspring: adds WUBRG that pays colored pips but can't pay generic costs", () => {
    const coloredOnly = creature({
      id: 'w4-rg-only',
      name: 'Colored Only',
      manaCost: mana({ R: 1, G: 1 }),
      colors: ['R', 'G'],
      power: 2,
      toughness: 2,
    });
    const genericSpell = creature({
      id: 'w4-gen2',
      name: 'Generic Two',
      manaCost: mana({ generic: 2 }),
      colors: [],
      power: 2,
      toughness: 2,
    });
    let cur = scenario({
      battlefield: [{ card: JEGANTHA, controller: 0 }],
      hands: [[coloredOnly, genericSpell], []],
      libraries: [[PLAINS], [PLAINS]],
    });
    const jegOid = oidOf(cur.state, 'Jegantha, the Wellspring');
    const tapAct = legalActions(cur.state).find((a) => a.type === 'activateAbility' && a.oid === jegOid);
    expect(tapAct).toBeDefined();
    cur = apply(cur, tapAct!);
    cur = passUntilEmpty(cur);
    expect(cur.state.players[0].pool).toMatchObject({ W: 1, U: 1, B: 1, R: 1, G: 1 });
    expect(
      legalActions(cur.state).some(
        (a) => a.type === 'castSpell' && a.oid === handOidOf(cur.state, 0, 'Colored Only'),
      ),
    ).toBe(true);
    expect(
      legalActions(cur.state).some(
        (a) => a.type === 'castSpell' && a.oid === handOidOf(cur.state, 0, 'Generic Two'),
      ),
    ).toBe(false);
  });

  it('Omnath, Locus of the Roil: landfall puts +1/+1 counter on Elemental and draws at 8+ lands only', () => {
    let cur7 = scenario({
      battlefield: [{ card: OMNATH, controller: 0 }, ...bfLands(FOREST, 6)],
      hands: [[FOREST], []],
      libraries: [[PLAINS], [PLAINS]],
    });
    const omnath7 = oidOf(cur7.state, 'Omnath, Locus of the Roil');
    cur7 = apply(cur7, { type: 'playLand', player: 0, oid: handOidOf(cur7.state, 0, 'Forest') });
    if (cur7.state.turn.awaiting === 'triggerTargets') {
      const aim = legalActions(cur7.state).find((a) => a.type === 'chooseTriggerTargets');
      expect(aim).toBeDefined();
      cur7 = apply(cur7, aim!);
    }
    cur7 = passUntilEmpty(cur7);
    expect(counterCount(lookupObject(cur7.state.objects, omnath7)!.counters, 'plusOnePlusOne')).toBe(1);
    expect(cur7.state.players[0].hand).toHaveLength(0);

    let cur8 = scenario({
      battlefield: [{ card: OMNATH, controller: 0 }, ...bfLands(FOREST, 7)],
      hands: [[FOREST], []],
      libraries: [[PLAINS], [PLAINS]],
    });
    const omnath8 = oidOf(cur8.state, 'Omnath, Locus of the Roil');
    cur8 = apply(cur8, { type: 'playLand', player: 0, oid: handOidOf(cur8.state, 0, 'Forest') });
    if (cur8.state.turn.awaiting === 'triggerTargets') {
      const aim = legalActions(cur8.state).find((a) => a.type === 'chooseTriggerTargets');
      expect(aim).toBeDefined();
      cur8 = apply(cur8, aim!);
    }
    cur8 = passUntilEmpty(cur8);
    expect(counterCount(lookupObject(cur8.state.objects, omnath8)!.counters, 'plusOnePlusOne')).toBe(1);
    expect(cur8.state.players[0].hand).toHaveLength(1);
  });

  it('Reality Shift: exiles target creature and its controller manifests top card of their library', () => {
    const victim = creature({
      id: 'w4-vic',
      name: 'Victim',
      manaCost: mana({ generic: 2 }),
      power: 3,
      toughness: 3,
    });
    let cur = scenario({
      battlefield: [...bfLands(ISLAND, 2), { card: victim, controller: 1 }],
      hands: [[REALITY_SHIFT], []],
      libraries: [[PLAINS], [SMALL_DRAGON]],
    });
    const vicOid = oidOf(cur.state, 'Victim');
    cur = apply(cur, {
      type: 'castSpell',
      player: 0,
      oid: handOidOf(cur.state, 0, 'Reality Shift'),
      targets: [{ kind: 'permanent', oid: vicOid }],
    });
    cur = passUntilEmpty(cur);
    expect(lookupObject(cur.state.objects, vicOid)?.zone).toBe('exile');
    const manifested = cur.state.battlefield.find(
      (oid) => lookupObject(cur.state.objects, oid)?.faceDown === true,
    );
    expect(manifested).toBeDefined();
    expect(lookupObject(cur.state.objects, manifested!)?.controller).toBe(1);
    expect(powerOf(cur.state, manifested!)).toBe(2);
    expect(toughnessOf(cur.state, manifested!)).toBe(2);
  });

  it('Realmwalker: allows casting chosen-type creature spells from top of library and blocks other types', () => {
    const goblin = creature({
      id: 'w4-gob',
      name: 'Goblin',
      manaCost: mana({ R: 1 }),
      colors: ['R'],
      subtypes: ['Goblin'],
      power: 1,
      toughness: 1,
    });
    const elemental = creature({
      id: 'w4-el',
      name: 'Spark',
      manaCost: mana({ R: 1 }),
      colors: ['R'],
      subtypes: ['Elemental'],
      power: 1,
      toughness: 1,
    });

    let ok = scenario({
      battlefield: [...bfLands(MOUNTAIN, 1), { card: REALMWALKER, controller: 0 }],
      libraries: [[elemental], [PLAINS]],
    });
    ok = patchObject(ok, oidOf(ok.state, 'Realmwalker'), { chosenCreatureType: 'Elemental' });
    const topEl = ok.state.players[0].library[0]!;
    expect(legalActions(ok.state).some((a) => a.type === 'castSpell' && a.oid === topEl)).toBe(true);

    let blocked = scenario({
      battlefield: [...bfLands(MOUNTAIN, 1), { card: REALMWALKER, controller: 0 }],
      libraries: [[goblin], [PLAINS]],
    });
    blocked = patchObject(blocked, oidOf(blocked.state, 'Realmwalker'), { chosenCreatureType: 'Elemental' });
    const topGob = blocked.state.players[0].library[0]!;
    expect(legalActions(blocked.state).some((a) => a.type === 'castSpell' && a.oid === topGob)).toBe(false);
  });

  it('Selvala, Heart of the Wilds: draws on greatest-power entry and adds mana equal to greatest controlled power', () => {
    const bigGuy = creature({
      id: 'w4-big-guy',
      name: 'Big Guy',
      manaCost: mana({ generic: 1 }),
      power: 5,
      toughness: 5,
    });
    let cur = scenario({
      battlefield: [{ card: SELVALA, controller: 0 }, ...bfLands(FOREST, 2)],
      hands: [[bigGuy], []],
      libraries: [[PLAINS, MOUNTAIN], [PLAINS]],
    });
    cur = apply(cur, {
      type: 'castSpell',
      player: 0,
      oid: handOidOf(cur.state, 0, 'Big Guy'),
      targets: [],
    });
    cur = passUntil(cur, (s) => s.turn.awaiting === 'resolutionChoice');
    expect(cur.state.turn.awaiting).toBe('resolutionChoice');
    const drawAct = legalActions(cur.state).find(
      (a) => a.type === 'answerResolutionChoice' && a.option === 'draw',
    );
    expect(drawAct).toBeDefined();
    cur = apply(cur, drawAct!);
    cur = passUntilEmpty(cur);
    expect(cur.state.players[0].hand).toHaveLength(1);

    const selvalaOid = oidOf(cur.state, 'Selvala, Heart of the Wilds');
    const manaAct = legalActions(cur.state).find((a) => a.type === 'activateAbility' && a.oid === selvalaOid);
    expect(manaAct).toBeDefined();
    cur = apply(cur, manaAct!);
    cur = passUntil(cur, (s) => s.pendingManaCombination !== undefined);
    expect(cur.state.pendingManaCombination?.remaining).toBe(5);
  });

  it('Springleaf Parade: creates X changeling Shapeshifter tokens and grants creature tokens "{T}: Add one mana of any color."', () => {
    let cur = scenario({
      battlefield: [...bfLands(FOREST, 4)],
      hands: [[SPRINGLEAF_PARADE], []],
      libraries: [[PLAINS], [PLAINS]],
    });
    cur = apply(cur, {
      type: 'castSpell',
      player: 0,
      oid: handOidOf(cur.state, 0, 'Springleaf Parade'),
      targets: [],
      x: 2,
    });
    cur = passUntilEmpty(cur);
    const tokens = cur.state.battlefield.filter(
      (oid) => lookupObject(cur.state.objects, oid)?.token === true,
    );
    expect(tokens).toHaveLength(2);
    expect(hasSubtype(cur.state, tokens[0]!, 'Dragon')).toBe(true);
    expect(hasSubtype(cur.state, tokens[0]!, 'Elemental')).toBe(true);
    const abilities = characteristicsOf(cur.state, tokens[0]!).abilities;
    expect(
      abilities.some((ab) => ab.kind === 'activated' && ab.effects.some((ef) => ef.kind === 'addMana')),
    ).toBe(true);
  });

  it('Subterfuge: grants target creature flying and combat-damage card draw until end of turn', () => {
    const beater = creature({
      id: 'w4-beater',
      name: 'Beater',
      manaCost: mana({ generic: 2 }),
      power: 3,
      toughness: 3,
    });
    let cur = scenario({
      battlefield: [...bfLands(ISLAND, 5), { card: beater, controller: 0 }],
      hands: [[SUBTERFUGE], []],
      libraries: [[PLAINS, MOUNTAIN, FOREST, SWAMP], [PLAINS]],
    });
    const beaterOid = oidOf(cur.state, 'Beater');
    cur = apply(cur, {
      type: 'castSpell',
      player: 0,
      oid: handOidOf(cur.state, 0, 'Subterfuge'),
      targets: [],
    });
    cur = passUntil(cur, (s) => s.turn.awaiting === 'triggerTargets');
    const aimBeater = legalActions(cur.state).find(
      (a) =>
        a.type === 'chooseTriggerTargets' &&
        a.targets[0]?.kind === 'permanent' &&
        a.targets[0].oid === beaterOid,
    );
    expect(aimBeater).toBeDefined();
    cur = apply(cur, aimBeater!);
    cur = passUntilEmpty(cur);
    expect(hasKeyword(cur.state, beaterOid, 'flying')).toBe(true);

    cur = passUntil(cur, (s) => s.turn.awaiting === 'attackers');
    cur = apply(cur, {
      type: 'declareAttackers',
      player: 0,
      attackers: [{ oid: beaterOid, defender: 1 }],
    });
    cur = passUntil(cur, (s) => s.turn.step === 'postcombatMain' && s.turn.priority === 0);
    expect(cur.state.players[0].hand).toHaveLength(3);
  });

  it('Yarok, the Desecrated: causes ETB triggered abilities of controlled permanents to trigger an additional time', () => {
    let cur = scenario({
      battlefield: [
        { card: YAROK, controller: 0 },
        { card: OMNATH, controller: 0 },
      ],
      hands: [[FOREST], []],
      libraries: [[PLAINS], [PLAINS]],
    });
    const omnathOid = oidOf(cur.state, 'Omnath, Locus of the Roil');
    cur = apply(cur, { type: 'playLand', player: 0, oid: handOidOf(cur.state, 0, 'Forest') });
    for (let i = 0; i < 10; i += 1) {
      if (cur.state.turn.awaiting === 'triggerOrder') {
        cur = apply(cur, legalActions(cur.state)[0]!);
      } else if (cur.state.turn.awaiting === 'triggerTargets') {
        const pick = legalActions(cur.state).find(
          (a) =>
            a.type === 'chooseTriggerTargets' &&
            a.targets[0]?.kind === 'permanent' &&
            a.targets[0].oid === omnathOid,
        );
        if (!pick) break;
        cur = apply(cur, pick);
      } else {
        break;
      }
    }
    cur = passUntilEmpty(cur);
    expect(counterCount(lookupObject(cur.state.objects, omnathOid)!.counters, 'plusOnePlusOne')).toBe(2);
  });
});
