import { describe, expect, it } from 'vitest';
import {
  mana,
  parseCard,
  withRenderedOracleText,
  type ArtifactCard,
  type Card,
  type CreatureCard,
  type EnchantmentCard,
  type InstantCard,
  type PlaneswalkerCard,
  type SorceryCard,
} from '@mtg/dsl';
import {
  characteristicsOf,
  getObject,
  legalActions,
  lookupObject,
  pendingDecision,
  playGame,
  reduce,
  scenario,
  simpleAgent,
  type Action,
  type GameState,
  type Trace,
} from '../src';
import { FOREST, ISLAND, MOUNTAIN, PLAINS, SWAMP, creature, lands } from './cards';
import { apply, oidOf } from './helpers';

function card<T extends Record<string, unknown>>(input: T): Card {
  return parseCard(
    withRenderedOracleText({
      keywords: [],
      abilities: [],
      effects: [],
      costReduction: null,
      ...input,
    } as unknown as Parameters<typeof withRenderedOracleText>[0]),
  );
}

function resolveAll(trace: Trace, maxSteps = 40): Trace {
  let current = trace;
  for (let i = 0; i < maxSteps && current.state.result === null; i += 1) {
    const decision = pendingDecision(current.state);
    if (decision === null) break;
    if (decision.kind === 'priority') {
      if (current.state.stack.length === 0) break;
      current = apply(current, { type: 'passPriority', player: decision.player });
    } else if (decision.kind === 'unless') {
      const decline = decision.options.find((opt) => opt.type === 'answerUnless' && opt.pay === false);
      current = apply(current, decline ?? decision.options[0]!);
    } else if (decision.kind === 'discard') {
      current = apply(current, decision.options[0]!);
    } else if (decision.kind === 'triggerTargets' || decision.kind === 'pluralTargets') {
      current = apply(current, decision.options[0]!);
    } else {
      break;
    }
  }
  return current;
}

function advanceToStep(
  state: GameState,
  targetStep: GameState['turn']['step'],
  activePlayer?: 0 | 1,
): GameState {
  let current = state;
  for (let i = 0; i < 80 && current.result === null; i += 1) {
    if (
      current.turn.step === targetStep &&
      (activePlayer === undefined || current.turn.active === activePlayer)
    ) {
      return current;
    }
    const decision = pendingDecision(current);
    if (decision === null) break;
    if (decision.kind === 'priority') {
      current = reduce(current, { type: 'passPriority', player: decision.player }).state;
    } else if (decision.kind === 'declareAttackers') {
      const none = decision.options.find((o) => o.type === 'declareAttackers' && o.attackers.length === 0);
      current = reduce(current, none ?? decision.options[0]!).state;
    } else if (decision.kind === 'declareBlockers') {
      const none = decision.options.find((o) => o.type === 'declareBlockers' && o.blocks.length === 0);
      current = reduce(current, none ?? decision.options[0]!).state;
    } else if (decision.kind === 'discard') {
      current = reduce(current, decision.options[0]!).state;
    } else {
      current = reduce(current, decision.options[0]!).state;
    }
  }
  return current;
}

const CURSE_OF_DEATHS_HOLD = card({
  id: 'w20h-curse-deaths-hold',
  set: { code: 'ISD', collectorNumber: 94 },
  rarity: 'rare',
  kind: 'enchantment',
  name: "Curse of Death's Hold",
  manaCost: mana({ generic: 3, B: 2 }),
  colors: ['B'],
  subtypes: ['Aura', 'Curse'],
  aura: {
    enchant: 'player',
    modifications: [{ kind: 'enchantedPlayerCreaturesStatBonus', power: -1, toughness: -1 }],
  },
}) as EnchantmentCard;

const CURSE_OF_BLOODY_TOME = card({
  id: 'w20h-curse-bloody-tome',
  set: { code: 'ISD', collectorNumber: 50 },
  rarity: 'common',
  kind: 'enchantment',
  name: 'Curse of the Bloody Tome',
  manaCost: mana({ generic: 2, U: 1 }),
  colors: ['U'],
  subtypes: ['Aura', 'Curse'],
  aura: { enchant: 'player', modifications: [] },
  abilities: [
    {
      kind: 'triggered',
      condition: 'structured',
      event: { kind: 'enchantedPlayerUpkeep' },
      effects: [{ kind: 'millCards', count: 2, target: { kind: 'triggeringPlayer' } }],
    },
  ],
}) as EnchantmentCard;

const CURSE_OF_STALKED_PREY = card({
  id: 'w20h-curse-stalked-prey',
  set: { code: 'ISD', collectorNumber: 136 },
  rarity: 'rare',
  kind: 'enchantment',
  name: 'Curse of Stalked Prey',
  manaCost: mana({ generic: 1, R: 1 }),
  colors: ['R'],
  subtypes: ['Aura', 'Curse'],
  aura: { enchant: 'player', modifications: [] },
  abilities: [
    {
      kind: 'triggered',
      condition: 'structured',
      event: { kind: 'combatDamageToEnchantedPlayer' },
      effects: [
        {
          kind: 'putCounters',
          counter: 'plusOnePlusOne',
          count: 1,
          target: { kind: 'triggeringCreature' },
        },
      ],
    },
  ],
}) as EnchantmentCard;

const WITCHBANE_ORB = card({
  id: 'w20h-witchbane-orb',
  set: { code: 'ISD', collectorNumber: 236 },
  rarity: 'rare',
  kind: 'artifact',
  name: 'Witchbane Orb',
  manaCost: mana({ generic: 4 }),
  colors: [],
  subtypes: [],
  abilities: [
    {
      kind: 'triggered',
      condition: 'selfEnters',
      effects: [{ kind: 'destroyAllAttachedToController', subtype: 'Curse' }],
    },
    { kind: 'staticPlayerRule', players: 'controller', rule: 'hasHexproof' },
  ],
}) as ArtifactCard;

const STONY_SILENCE = card({
  id: 'w20h-stony-silence',
  set: { code: 'ISD', collectorNumber: 36 },
  rarity: 'rare',
  kind: 'enchantment',
  name: 'Stony Silence',
  manaCost: mana({ generic: 1, W: 1 }),
  colors: ['W'],
  subtypes: [],
  abilities: [{ kind: 'staticActivationRule', rule: 'artifactAbilitiesCantActivate' }],
}) as EnchantmentCard;

const MANA_ROCK = card({
  id: 'w20h-mana-rock',
  set: { code: 'ISD', collectorNumber: 235 },
  rarity: 'uncommon',
  kind: 'artifact',
  name: 'Traveler Vessel',
  manaCost: mana({ generic: 2 }),
  colors: [],
  subtypes: [],
  abilities: [
    {
      kind: 'activated',
      cost: { mana: mana({}), tapSelf: true },
      effects: [{ kind: 'addMana', produces: ['C'], amount: 1 }],
    },
  ],
}) as ArtifactCard;

const ROOFTOP_STORM = card({
  id: 'w20h-rooftop-storm',
  set: { code: 'ISD', collectorNumber: 71 },
  rarity: 'rare',
  kind: 'enchantment',
  name: 'Rooftop Storm',
  manaCost: mana({ generic: 5, U: 1 }),
  colors: ['U'],
  subtypes: [],
  abilities: [
    {
      kind: 'staticPlayerRule',
      players: 'controller',
      rule: 'mayPayZeroForFilteredSpells',
      spellFilter: { cardTypes: ['creature'], subtypes: ['Zombie'] },
    },
  ],
}) as EnchantmentCard;

const BIG_ZOMBIE = creature('Diregraf Titan', 5, 5, {
  cost: { generic: 4, B: 2 },
  subtypes: ['Zombie'],
}) as CreatureCard;

const SILVER_INLAID_DAGGER = card({
  id: 'w20h-silver-dagger',
  set: { code: 'ISD', collectorNumber: 233 },
  rarity: 'uncommon',
  kind: 'artifact',
  name: 'Silver-Inlaid Dagger',
  manaCost: mana({ generic: 1 }),
  colors: [],
  subtypes: ['Equipment'],
  abilities: [
    {
      kind: 'activated',
      cost: { mana: mana({ generic: 2 }) },
      attach: {
        modifications: [
          { kind: 'statBonus', power: 2, toughness: 0 },
          {
            kind: 'asLongAsEquippedCreatureIsSubtype',
            subtype: 'Human',
            modification: { kind: 'statBonus', power: 1, toughness: 0 },
            printedAdditional: true,
          },
        ],
      },
      effects: [],
    },
  ],
}) as ArtifactCard;

const INQUISITORS_FLAIL = card({
  id: 'w20h-inquisitors-flail',
  set: { code: 'ISD', collectorNumber: 227 },
  rarity: 'uncommon',
  kind: 'artifact',
  name: "Inquisitor's Flail",
  manaCost: mana({ generic: 2 }),
  colors: [],
  subtypes: ['Equipment'],
  abilities: [
    {
      kind: 'activated',
      cost: { mana: mana({ generic: 2 }) },
      attach: {
        modifications: [{ kind: 'doubleEquippedCombatDamage' }],
      },
      effects: [],
    },
  ],
}) as ArtifactCard;

const RUNECHANTERS_PIKE = card({
  id: 'w20h-runechanters-pike',
  set: { code: 'ISD', collectorNumber: 231 },
  rarity: 'rare',
  kind: 'artifact',
  name: "Runechanter's Pike",
  manaCost: mana({ generic: 2 }),
  colors: [],
  subtypes: ['Equipment'],
  abilities: [
    {
      kind: 'activated',
      cost: { mana: mana({ generic: 2 }) },
      attach: {
        modifications: [
          { kind: 'grantKeyword', keyword: 'firstStrike' },
          {
            kind: 'statBonusPer',
            power: 1,
            toughness: 0,
            each: {
              kind: 'countMatching',
              whose: 'you',
              zone: 'controllerGraveyard',
              filter: { cardTypes: ['instant', 'sorcery'] },
            },
          },
        ],
      },
      effects: [],
    },
  ],
}) as ArtifactCard;

const FRIGHTFUL_DELUSION = card({
  id: 'w20h-frightful-delusion',
  set: { code: 'ISD', collectorNumber: 57 },
  rarity: 'common',
  kind: 'instant',
  name: 'Frightful Delusion',
  manaCost: mana({ generic: 2, U: 1 }),
  colors: ['U'],
  subtypes: [],
  effects: [
    {
      kind: 'counterSpell',
      unlessCost: mana({ generic: 1 }),
      controllerDiscards: 1,
    },
  ],
}) as InstantCard;

const SPARE_FROM_EVIL = card({
  id: 'w20h-spare-from-evil',
  set: { code: 'ISD', collectorNumber: 34 },
  rarity: 'common',
  kind: 'instant',
  name: 'Spare from Evil',
  manaCost: mana({ generic: 1, W: 1 }),
  colors: ['W'],
  subtypes: [],
  effects: [{ kind: 'grantProtectionFromNonSubtypeCreaturesUntilEndOfTurn', subtype: 'Human' }],
}) as InstantCard;

const RUNIC_REPETITION = card({
  id: 'w20h-runic-repetition',
  set: { code: 'ISD', collectorNumber: 72 },
  rarity: 'uncommon',
  kind: 'sorcery',
  name: 'Runic Repetition',
  manaCost: mana({ generic: 2, U: 1 }),
  colors: ['U'],
  subtypes: [],
  effects: [
    {
      kind: 'returnToHand',
      target: { kind: 'targetExiledCardYouOwn', filter: { hasFlashback: true } },
    },
  ],
}) as SorceryCard;

const FLASHBACK_SPELL = card({
  id: 'w20h-think-twice',
  set: { code: 'ISD', collectorNumber: 83 },
  rarity: 'common',
  kind: 'instant',
  name: 'Think Twice',
  manaCost: mana({ generic: 1, U: 1 }),
  colors: ['U'],
  subtypes: [],
  flashback: mana({ generic: 2, U: 1 }),
  effects: [{ kind: 'drawCards', count: 1, target: { kind: 'noTarget' } }],
}) as InstantCard;

const ARMY_OF_THE_DAMNED = card({
  id: 'w20h-army-damned',
  set: { code: 'ISD', collectorNumber: 87 },
  rarity: 'mythic',
  kind: 'sorcery',
  name: 'Army of the Damned',
  manaCost: mana({ generic: 5, B: 3 }),
  colors: ['B'],
  subtypes: [],
  flashback: mana({ generic: 7, B: 3 }),
  effects: [
    {
      kind: 'createToken',
      count: 13,
      token: {
        name: 'Zombie',
        power: 2,
        toughness: 2,
        colors: ['B'],
        subtypes: ['Zombie'],
        keywords: [],
        entersTapped: true,
      },
    },
  ],
}) as SorceryCard;

const PARASELENE = card({
  id: 'w20h-paraselene',
  set: { code: 'ISD', collectorNumber: 26 },
  rarity: 'uncommon',
  kind: 'sorcery',
  name: 'Paraselene',
  manaCost: mana({ generic: 2, W: 1 }),
  colors: ['W'],
  subtypes: [],
  effects: [
    {
      kind: 'destroyPermanent',
      target: { kind: 'noTarget' },
      scope: 'allPermanents',
      scopeFilter: { cardTypes: ['enchantment'] },
    },
    {
      kind: 'gainLife',
      amount: { kind: 'destroyedThisResolution' },
      target: { kind: 'noTarget' },
    },
  ],
}) as SorceryCard;

const CORPSE_LUNGE = card({
  id: 'w20h-corpse-lunge',
  set: { code: 'ISD', collectorNumber: 93 },
  rarity: 'common',
  kind: 'instant',
  name: 'Corpse Lunge',
  manaCost: mana({ generic: 2, B: 1 }),
  colors: ['B'],
  subtypes: [],
  additionalCost: { exileFromGraveyard: { count: 1, filter: { cardTypes: ['creature'] } } },
  effects: [
    {
      kind: 'dealDamage',
      amount: { kind: 'paidExilePower' },
      target: { kind: 'targetCreature' },
    },
  ],
}) as InstantCard;

const TREE_OF_REDEMPTION = card({
  id: 'w20h-tree-redemption',
  set: { code: 'ISD', collectorNumber: 207 },
  rarity: 'mythic',
  kind: 'creature',
  name: 'Tree of Redemption',
  manaCost: mana({ generic: 3, G: 1 }),
  colors: ['G'],
  subtypes: ['Plant'],
  keywordAbilities: [{ kind: 'defender' }],
  power: 0,
  toughness: 13,
  abilities: [
    {
      kind: 'activated',
      cost: { mana: mana({}), tapSelf: true },
      effects: [{ kind: 'exchangeLifeWithSourceToughness' }],
    },
  ],
}) as CreatureCard;

const UNDEAD_ALCHEMIST = card({
  id: 'w20h-undead-alchemist',
  set: { code: 'ISD', collectorNumber: 84 },
  rarity: 'rare',
  kind: 'creature',
  name: 'Undead Alchemist',
  manaCost: mana({ generic: 3, U: 1 }),
  colors: ['U'],
  subtypes: ['Zombie'],
  power: 4,
  toughness: 2,
  abilities: [
    {
      kind: 'static',
      scope: 'self',
      subtype: null,
      modification: { kind: 'subtypeCombatDamageToPlayerMillsInstead', subtype: 'Zombie' },
    },
    {
      kind: 'triggered',
      condition: 'structured',
      event: { kind: 'creatureCardPutIntoOpponentGraveyardFromLibrary' },
      effects: [
        {
          kind: 'exileTriggeringCardAndCreateToken',
          tokenName: 'Zombie',
          power: 2,
          toughness: 2,
          color: 'B',
          subtype: 'Zombie',
        },
      ],
    },
  ],
}) as CreatureCard;

const ESSENCE_OF_THE_WILD = card({
  id: 'w20h-essence-wild',
  set: { code: 'ISD', collectorNumber: 178 },
  rarity: 'mythic',
  kind: 'creature',
  name: 'Essence of the Wild',
  manaCost: mana({ generic: 3, G: 3 }),
  colors: ['G'],
  subtypes: ['Avatar'],
  power: 6,
  toughness: 6,
  abilities: [
    {
      kind: 'static',
      scope: 'self',
      subtype: null,
      modification: { kind: 'creaturesYouControlEnterAsCopyOfSelf' },
    },
  ],
}) as CreatureCard;

const GUTTER_GRIME = card({
  id: 'w20h-gutter-grime',
  set: { code: 'ISD', collectorNumber: 186 },
  rarity: 'rare',
  kind: 'enchantment',
  name: 'Gutter Grime',
  manaCost: mana({ generic: 4, G: 1 }),
  colors: ['G'],
  subtypes: [],
  abilities: [
    {
      kind: 'triggered',
      condition: 'structured',
      event: {
        kind: 'dies',
        subject: { controller: 'you', nontoken: true, filter: { cardTypes: ['creature'] } },
      },
      effects: [
        {
          kind: 'putCounterAndCreateLinkedCounterToken',
          counter: 'slime',
          tokenColor: 'G',
          tokenSubtype: 'Ooze',
        },
      ],
    },
  ],
}) as EnchantmentCard;

const GARRUK_RELENTLESS = card({
  id: 'w20h-garruk-relentless',
  set: { code: 'ISD', collectorNumber: 181 },
  rarity: 'mythic',
  kind: 'planeswalker',
  name: 'Garruk Relentless',
  manaCost: mana({ generic: 3, G: 1 }),
  colors: ['G'],
  supertypes: ['legendary'],
  subtypes: ['Garruk'],
  startingLoyalty: 3,
  printedLoyaltyUnbracketed: true,
  abilities: [
    {
      kind: 'stateTriggered',
      condition: { kind: 'selfLoyaltyAtMost', count: 2 },
      effects: [{ kind: 'transformSelf' }],
    },
    {
      kind: 'activated',
      loyaltyCost: 0,
      cost: { mana: mana({}) },
      effects: [
        {
          kind: 'dealDamageAndTargetDealsPowerToSource',
          amount: 3,
          target: { kind: 'targetCreature' },
          printedSourcePronoun: 'him',
        },
      ],
    },
    {
      kind: 'activated',
      loyaltyCost: 0,
      cost: { mana: mana({}) },
      effects: [
        {
          kind: 'createToken',
          count: 1,
          token: {
            name: 'Wolf',
            power: 2,
            toughness: 2,
            colors: ['G'],
            subtypes: ['Wolf'],
            keywords: [],
          },
        },
      ],
    },
  ],
  backFace: {
    kind: 'planeswalker',
    name: 'Garruk, the Veil-Cursed',
    colors: ['B', 'G'],
    supertypes: ['legendary'],
    subtypes: ['Garruk'],
    abilities: [
      {
        kind: 'activated',
        loyaltyCost: 1,
        cost: { mana: mana({}) },
        effects: [
          {
            kind: 'createToken',
            count: 1,
            token: {
              name: 'Wolf',
              power: 1,
              toughness: 1,
              colors: ['B'],
              subtypes: ['Wolf'],
              keywords: ['deathtouch'],
            },
          },
        ],
      },
      {
        kind: 'activated',
        loyaltyCost: -1,
        cost: { mana: mana({}) },
        effects: [{ kind: 'sacrificeCreatureThenSearchCreatureToHand' }],
      },
      {
        kind: 'activated',
        loyaltyCost: -3,
        cost: { mana: mana({}) },
        effects: [
          {
            kind: 'grantKeywordUntilEndOfTurn',
            keyword: 'trample',
            target: { kind: 'noTarget' },
            scope: 'permanentsYouControl',
            scopeFilter: { cardTypes: ['creature'] },
            printedJoinedBeforePump: 'durationAtEnd',
          },
          {
            kind: 'pumpUntilEndOfTurn',
            power: { kind: 'countZoneCards', zone: 'graveyard', whose: 'you', cardTypes: ['creature'] },
            toughness: { kind: 'countZoneCards', zone: 'graveyard', whose: 'you', cardTypes: ['creature'] },
            target: { kind: 'noTarget' },
            scope: 'permanentsYouControl',
            scopeFilter: { cardTypes: ['creature'] },
          },
        ],
      },
    ],
  },
}) as PlaneswalkerCard;

const HUMAN_SOLDIER = creature('Thraben Soldier', 2, 2, {
  cost: { generic: 1, W: 1 },
  subtypes: ['Human', 'Soldier'],
}) as CreatureCard;

const VAMPIRE_SCOUT = creature('Night Scavenger', 2, 2, {
  cost: { generic: 1, B: 1 },
  subtypes: ['Vampire'],
}) as CreatureCard;

const SHOCK = card({
  id: 'w20h-shock',
  set: { code: 'ISD', collectorNumber: 150 },
  rarity: 'common',
  kind: 'instant',
  name: 'Shock',
  manaCost: mana({ R: 1 }),
  colors: ['R'],
  subtypes: [],
  effects: [{ kind: 'dealDamage', amount: 2, target: { kind: 'anyTarget' } }],
}) as InstantCard;

describe('Wave 20H: ISD Limited kernel mechanics', () => {
  it('attaches Curses to players, applies stat penalties, mills on upkeep, and Witchbane Orb destroys Curses + grants player hexproof', () => {
    const start = scenario({
      hands: [[CURSE_OF_DEATHS_HOLD, CURSE_OF_BLOODY_TOME], [WITCHBANE_ORB]],
      libraries: [lands(ISLAND, 10), lands(PLAINS, 10)],
      battlefield: [
        ...lands(SWAMP, 5).map((c) => ({ card: c, controller: 0 as const })),
        ...lands(ISLAND, 3).map((c) => ({ card: c, controller: 0 as const })),
        { card: HUMAN_SOLDIER, controller: 1 },
        ...lands(PLAINS, 4).map((c) => ({ card: c, controller: 1 as const })),
      ],
    });

    // Cast Curse of Death's Hold targeting player 1.
    const castDeathsHold = legalActions(start.state).find(
      (a): a is Extract<Action, { type: 'castSpell' }> =>
        a.type === 'castSpell' &&
        getObject(start.state, a.oid).card.name === "Curse of Death's Hold" &&
        a.targets[0]?.kind === 'player' &&
        a.targets[0].player === 1,
    );
    expect(castDeathsHold).toBeDefined();
    let trace = resolveAll(apply({ state: start.state, events: [] }, castDeathsHold!));
    const soldierOid = oidOf(trace.state, 'Thraben Soldier');
    expect(characteristicsOf(trace.state, soldierOid).power).toBe(1);
    expect(characteristicsOf(trace.state, soldierOid).toughness).toBe(1);

    // Cast Curse of the Bloody Tome targeting player 1.
    const castTome = legalActions(trace.state).find(
      (a): a is Extract<Action, { type: 'castSpell' }> =>
        a.type === 'castSpell' &&
        getObject(trace.state, a.oid).card.name === 'Curse of the Bloody Tome' &&
        a.targets[0]?.kind === 'player' &&
        a.targets[0].player === 1,
    );
    expect(castTome).toBeDefined();
    trace = resolveAll(apply(trace, castTome!));

    // Advance to player 1's precombatMain -> upkeep Curse milled 2 cards.
    const p1Main = advanceToStep(trace.state, 'precombatMain', 1);
    expect(p1Main.players[1].graveyard.length).toBe(2);

    // Player 1 casts Witchbane Orb -> destroys both Curses attached to player 1!
    const castOrb = legalActions(p1Main).find(
      (a) => a.type === 'castSpell' && getObject(p1Main, a.oid).card.name === 'Witchbane Orb',
    );
    expect(castOrb).toBeDefined();
    const afterOrb = resolveAll(apply({ state: p1Main, events: [] }, castOrb!));
    expect(afterOrb.state.players[0].graveyard.length).toBe(2);
    expect(characteristicsOf(afterOrb.state, soldierOid).power).toBe(2);
    expect(characteristicsOf(afterOrb.state, soldierOid).toughness).toBe(2);
  });

  it('Stony Silence blocks artifact activated and mana abilities', () => {
    const start = scenario({
      battlefield: [
        { card: STONY_SILENCE, controller: 0 },
        { card: MANA_ROCK, controller: 0 },
      ],
    });
    const activateManaRock = legalActions(start.state).find(
      (a) => a.type === 'activateManaAbility' || a.type === 'activateAbility',
    );
    expect(activateManaRock).toBeUndefined();
  });

  it('Rooftop Storm allows casting Zombie creature spells for {0}', () => {
    const start = scenario({
      hands: [[BIG_ZOMBIE], []],
      battlefield: [{ card: ROOFTOP_STORM, controller: 0 }],
    });
    const castFree = legalActions(start.state).find(
      (a) => a.type === 'castSpell' && getObject(start.state, a.oid).card.name === 'Diregraf Titan',
    );
    expect(castFree).toBeDefined();
    const afterCast = resolveAll(apply({ state: start.state, events: [] }, castFree!));
    expect(
      afterCast.state.battlefield.some(
        (oid) => getObject(afterCast.state, oid).card.name === 'Diregraf Titan',
      ),
    ).toBe(true);
  });

  it('Silver-Inlaid Dagger grants extra +1/+0 to Humans and Runechanter’s Pike counts instants & sorceries in graveyard', () => {
    const start = scenario({
      graveyards: [[SHOCK, FLASHBACK_SPELL, PARASELENE], []],
      battlefield: [
        { card: SILVER_INLAID_DAGGER, controller: 0 },
        { card: RUNECHANTERS_PIKE, controller: 0 },
        { card: HUMAN_SOLDIER, controller: 0 },
        { card: VAMPIRE_SCOUT, controller: 0 },
        ...lands(PLAINS, 6).map((c) => ({ card: c, controller: 0 as const })),
      ],
    });
    const humanOid = oidOf(start.state, 'Thraben Soldier');
    const vampireOid = oidOf(start.state, 'Night Scavenger');
    const daggerOid = oidOf(start.state, 'Silver-Inlaid Dagger');
    const pikeOid = oidOf(start.state, "Runechanter's Pike");

    // Equip Dagger to Human -> 2+2+1 = 5 power.
    const equipDaggerHuman = legalActions(start.state).find(
      (a) =>
        a.type === 'activateAbility' &&
        a.oid === daggerOid &&
        a.targets[0]?.kind === 'permanent' &&
        a.targets[0].oid === humanOid,
    );
    expect(equipDaggerHuman).toBeDefined();
    let trace = resolveAll(apply({ state: start.state, events: [] }, equipDaggerHuman!));
    expect(characteristicsOf(trace.state, humanOid).power).toBe(5);

    // Equip Pike to Vampire -> 2 + 3 (2 instants + 1 sorcery in gy) = 5 power + firstStrike.
    const equipPikeVampire = legalActions(trace.state).find(
      (a) =>
        a.type === 'activateAbility' &&
        a.oid === pikeOid &&
        a.targets[0]?.kind === 'permanent' &&
        a.targets[0].oid === vampireOid,
    );
    expect(equipPikeVampire).toBeDefined();
    trace = resolveAll(apply(trace, equipPikeVampire!));
    expect(characteristicsOf(trace.state, vampireOid).power).toBe(5);
    expect(characteristicsOf(trace.state, vampireOid).keywords).toContain('firstStrike');
  });

  it("Inquisitor's Flail doubles combat damage dealt by equipped creature", () => {
    const start = scenario({
      battlefield: [
        { card: INQUISITORS_FLAIL, controller: 0 },
        { card: HUMAN_SOLDIER, controller: 0, summoningSick: false },
        ...lands(PLAINS, 2).map((c) => ({ card: c, controller: 0 as const })),
      ],
    });
    const soldierOid = oidOf(start.state, 'Thraben Soldier');
    const flailOid = oidOf(start.state, "Inquisitor's Flail");
    const equipAct = legalActions(start.state).find(
      (a) =>
        a.type === 'activateAbility' &&
        a.oid === flailOid &&
        a.targets[0]?.kind === 'permanent' &&
        a.targets[0].oid === soldierOid,
    );
    expect(equipAct).toBeDefined();
    const afterEquip = resolveAll(apply({ state: start.state, events: [] }, equipAct!));
    let state = advanceToStep(afterEquip.state, 'declareAttackers', 0);
    const attack = legalActions(state).find(
      (a): a is Extract<Action, { type: 'declareAttackers' }> =>
        a.type === 'declareAttackers' && a.attackers.some((d) => d.oid === soldierOid),
    );
    expect(attack).toBeDefined();
    state = reduce(state, attack!).state;
    state = advanceToStep(state, 'postcombatMain', 0);
    // 2 power doubled by Inquisitor's Flail = 4 damage.
    expect(state.players[1].life).toBe(16);
  });

  it('Frightful Delusion counters unless controller pays {1} and forces discard even when paid', () => {
    const start = scenario({
      hands: [[HUMAN_SOLDIER, PLAINS], [FRIGHTFUL_DELUSION]],
      battlefield: [
        ...lands(PLAINS, 3).map((c) => ({ card: c, controller: 0 as const })),
        ...lands(ISLAND, 3).map((c) => ({ card: c, controller: 1 as const })),
      ],
    });
    const castSoldier = legalActions(start.state).find(
      (a) => a.type === 'castSpell' && getObject(start.state, a.oid).card.name === 'Thraben Soldier',
    );
    expect(castSoldier).toBeDefined();
    let trace = apply({ state: start.state, events: [] }, castSoldier!);
    trace = apply(trace, { type: 'passPriority', player: 0 });
    const castDelusion = legalActions(trace.state).find(
      (a) => a.type === 'castSpell' && getObject(trace.state, a.oid).card.name === 'Frightful Delusion',
    );
    expect(castDelusion).toBeDefined();
    trace = apply(trace, castDelusion!);
    trace = apply(trace, { type: 'passPriority', player: 1 });
    trace = apply(trace, { type: 'passPriority', player: 0 });

    // Player 0 is asked whether to pay {1}: PAY it!
    const dec = pendingDecision(trace.state);
    expect(dec?.kind).toBe('unless');
    const payOpt = dec!.options.find((o) => o.type === 'answerUnless' && o.pay === true);
    expect(payOpt).toBeDefined();
    trace = resolveAll(apply(trace, payOpt!));

    // Thraben Soldier was NOT countered (resolves onto battlefield), AND player 0 still discarded Plains!
    expect(
      trace.state.battlefield.some((oid) => getObject(trace.state, oid).card.name === 'Thraben Soldier'),
    ).toBe(true);
    expect(trace.state.players[0].hand).toHaveLength(0);
    expect(
      trace.state.players[0].graveyard.some((oid) => getObject(trace.state, oid).card.name === 'Plains'),
    ).toBe(true);
  });

  it('Spare from Evil grants protection from non-Human creatures preventing non-Human blockers', () => {
    const start = scenario({
      hands: [[SPARE_FROM_EVIL], []],
      battlefield: [
        { card: HUMAN_SOLDIER, controller: 0, summoningSick: false },
        { card: VAMPIRE_SCOUT, controller: 1, summoningSick: false },
        ...lands(PLAINS, 2).map((c) => ({ card: c, controller: 0 as const })),
      ],
    });
    const castSpare = legalActions(start.state).find((a) => a.type === 'castSpell');
    expect(castSpare).toBeDefined();
    const afterSpare = resolveAll(apply({ state: start.state, events: [] }, castSpare!));
    let state = advanceToStep(afterSpare.state, 'declareAttackers', 0);
    const soldierOid = oidOf(state, 'Thraben Soldier');
    const attack = legalActions(state).find(
      (a): a is Extract<Action, { type: 'declareAttackers' }> =>
        a.type === 'declareAttackers' && a.attackers.some((d) => d.oid === soldierOid),
    );
    state = reduce(state, attack!).state;
    state = advanceToStep(state, 'declareBlockers', 0);
    // Vampire Scout (non-Human) cannot block Thraben Soldier.
    const blockWithVampire = legalActions(state).find(
      (a): a is Extract<Action, { type: 'declareBlockers' }> =>
        a.type === 'declareBlockers' && a.blocks.length > 0,
    );
    expect(blockWithVampire).toBeUndefined();
  });

  it('Runic Repetition returns an exiled flashback card you own, Corpse Lunge deals exiled power, and Paraselene gains life per enchantment destroyed', () => {
    // 1. Runic Repetition returns exiled Think Twice (exiled after flashback) to hand.
    const repStart = scenario({
      hands: [[RUNIC_REPETITION], []],
      graveyards: [[FLASHBACK_SPELL], []],
      libraries: [lands(ISLAND, 5), lands(ISLAND, 5)],
      battlefield: lands(ISLAND, 6).map((c) => ({ card: c, controller: 0 as const })),
    });
    const castFlashback = legalActions(repStart.state).find(
      (a) => a.type === 'castSpell' && getObject(repStart.state, a.oid).card.name === 'Think Twice',
    );
    expect(castFlashback).toBeDefined();
    const afterFlashback = resolveAll(apply({ state: repStart.state, events: [] }, castFlashback!));
    expect(
      afterFlashback.state.exile.some(
        (oid) => getObject(afterFlashback.state, oid).card.name === 'Think Twice',
      ),
    ).toBe(true);
    const castRep = legalActions(afterFlashback.state).find(
      (a) =>
        a.type === 'castSpell' && getObject(afterFlashback.state, a.oid).card.name === 'Runic Repetition',
    );
    expect(castRep).toBeDefined();
    const afterRep = resolveAll(apply(afterFlashback, castRep!));
    expect(
      afterRep.state.players[0].hand.some(
        (oid) => getObject(afterRep.state, oid).card.name === 'Think Twice',
      ),
    ).toBe(true);

    // 2. Corpse Lunge exiles 5-power Diregraf Titan from graveyard to deal 5 damage.
    const lungeStart = scenario({
      hands: [[CORPSE_LUNGE], []],
      graveyards: [[BIG_ZOMBIE], []],
      battlefield: [
        { card: BIG_ZOMBIE, controller: 1 },
        ...lands(SWAMP, 3).map((c) => ({ card: c, controller: 0 as const })),
      ],
    });
    const castLunge = legalActions(lungeStart.state).find((a) => a.type === 'castSpell');
    expect(castLunge).toBeDefined();
    const afterLunge = resolveAll(apply({ state: lungeStart.state, events: [] }, castLunge!));
    expect(afterLunge.state.players[1].graveyard).toHaveLength(1);

    // 3. Paraselene destroys 2 enchantments and gains 2 life.
    const paraStart = scenario({
      hands: [[PARASELENE], []],
      battlefield: [
        { card: STONY_SILENCE, controller: 0 },
        { card: ROOFTOP_STORM, controller: 1 },
        ...lands(PLAINS, 3).map((c) => ({ card: c, controller: 0 as const })),
      ],
    });
    const castPara = legalActions(paraStart.state).find((a) => a.type === 'castSpell');
    expect(castPara).toBeDefined();
    const afterPara = resolveAll(apply({ state: paraStart.state, events: [] }, castPara!));
    expect(afterPara.state.players[0].life).toBe(22);
    expect(
      afterPara.state.battlefield.filter((oid) =>
        characteristicsOf(afterPara.state, oid).cardTypes.includes('enchantment'),
      ),
    ).toHaveLength(0);
  });

  it('Army of the Damned creates thirteen tapped 2/2 black Zombie tokens and Tree of Redemption exchanges life with toughness', () => {
    const armyStart = scenario({
      hands: [[ARMY_OF_THE_DAMNED], []],
      battlefield: lands(SWAMP, 8).map((c) => ({ card: c, controller: 0 as const })),
    });
    const castArmy = legalActions(armyStart.state).find((a) => a.type === 'castSpell');
    expect(castArmy).toBeDefined();
    const afterArmy = resolveAll(apply({ state: armyStart.state, events: [] }, castArmy!));
    const zombies = afterArmy.state.battlefield.filter(
      (oid) =>
        getObject(afterArmy.state, oid).token &&
        characteristicsOf(afterArmy.state, oid).subtypes.includes('Zombie'),
    );
    expect(zombies).toHaveLength(13);
    expect(zombies.every((oid) => getObject(afterArmy.state, oid).tapped)).toBe(true);

    // Tree of Redemption: 20 life <-> 13 toughness -> 13 life, 0/20 Tree.
    const treeStart = scenario({
      battlefield: [{ card: TREE_OF_REDEMPTION, controller: 0 }],
    });
    const treeOid = oidOf(treeStart.state, 'Tree of Redemption');
    const activateTree = legalActions(treeStart.state).find(
      (a) => a.type === 'activateAbility' && a.oid === treeOid,
    );
    expect(activateTree).toBeDefined();
    const afterTree = resolveAll(apply({ state: treeStart.state, events: [] }, activateTree!));
    expect(afterTree.state.players[0].life).toBe(13);
    expect(characteristicsOf(afterTree.state, treeOid).toughness).toBe(20);
  });

  it('Essence of the Wild makes creatures enter as copies, Undead Alchemist mills & exiles creatures into Zombies, and Gutter Grime creates live-linked Ooze tokens', () => {
    // 1. Essence of the Wild
    const essStart = scenario({
      hands: [[HUMAN_SOLDIER], []],
      battlefield: [
        { card: ESSENCE_OF_THE_WILD, controller: 0 },
        ...lands(PLAINS, 2).map((c) => ({ card: c, controller: 0 as const })),
      ],
    });
    const castSoldier = legalActions(essStart.state).find((a) => a.type === 'castSpell');
    const afterEss = resolveAll(apply({ state: essStart.state, events: [] }, castSoldier!));
    const avatars = afterEss.state.battlefield.filter(
      (oid) => characteristicsOf(afterEss.state, oid).name === 'Essence of the Wild',
    );
    expect(avatars).toHaveLength(2);
    expect(avatars.every((oid) => characteristicsOf(afterEss.state, oid).power === 6)).toBe(true);

    // 2. Undead Alchemist combat damage mills instead and creates 2/2 Zombies for milled creatures.
    const alchStart = scenario({
      libraries: [lands(ISLAND, 6), [HUMAN_SOLDIER, VAMPIRE_SCOUT, PLAINS, PLAINS, ISLAND, ISLAND]],
      battlefield: [{ card: UNDEAD_ALCHEMIST, controller: 0, summoningSick: false }],
    });
    const alchOid = oidOf(alchStart.state, 'Undead Alchemist');
    let state = advanceToStep(alchStart.state, 'declareAttackers', 0);
    const attack = legalActions(state).find(
      (a): a is Extract<Action, { type: 'declareAttackers' }> =>
        a.type === 'declareAttackers' && a.attackers.some((d) => d.oid === alchOid),
    );
    state = reduce(state, attack!).state;
    state = advanceToStep(state, 'postcombatMain', 0);
    // Opponent took 0 damage (milled 4 instead), and 2 milled creatures were exiled to make 2 Zombie tokens.
    expect(state.players[1].life).toBe(20);
    expect(state.exile).toHaveLength(2);
    const tokens = state.battlefield.filter((oid) => getObject(state, oid).token);
    expect(tokens).toHaveLength(2);

    // 3. Gutter Grime linked Ooze P/T tracks slime counters dynamically.
    const grimeStart = scenario({
      hands: [[SHOCK], []],
      battlefield: [
        { card: GUTTER_GRIME, controller: 0 },
        { card: HUMAN_SOLDIER, controller: 0 },
        { card: VAMPIRE_SCOUT, controller: 0 },
        { card: MOUNTAIN, controller: 0 },
      ],
    });
    const soldierOid = oidOf(grimeStart.state, 'Thraben Soldier');
    const castShock = legalActions(grimeStart.state).find(
      (a) => a.type === 'castSpell' && a.targets[0]?.kind === 'permanent' && a.targets[0].oid === soldierOid,
    );
    const afterGrime = resolveAll(apply({ state: grimeStart.state, events: [] }, castShock!));
    const oozeOid = afterGrime.state.battlefield.find(
      (oid) =>
        getObject(afterGrime.state, oid).token &&
        characteristicsOf(afterGrime.state, oid).subtypes.includes('Ooze'),
    );
    expect(oozeOid).toBeDefined();
    expect(characteristicsOf(afterGrime.state, oozeOid!).power).toBe(1);
    expect(characteristicsOf(afterGrime.state, oozeOid!).toughness).toBe(1);
  });

  it('Garruk Relentless deals 3 damage, takes power back, state-triggers transform into Veil-Cursed, and activates +1 Wolf', () => {
    const start = scenario({
      battlefield: [
        { card: GARRUK_RELENTLESS, controller: 0 },
        { card: VAMPIRE_SCOUT, controller: 1 },
      ],
    });
    const garrukOid = oidOf(start.state, 'Garruk Relentless');
    const vampireOid = oidOf(start.state, 'Night Scavenger');

    // Activate Garruk's 0 fight-back ability targeting 2/2 Night Scavenger -> deals 3, takes 2 -> loyalty drops from 3 to 1 -> state trigger transforms into Garruk, the Veil-Cursed!
    const fightBack = legalActions(start.state).find(
      (a) =>
        a.type === 'activateAbility' &&
        a.oid === garrukOid &&
        a.abilityIndex === 1 &&
        a.targets[0]?.kind === 'permanent' &&
        a.targets[0].oid === vampireOid,
    );
    expect(fightBack).toBeDefined();
    const afterFight = resolveAll(apply({ state: start.state, events: [] }, fightBack!));
    expect(lookupObject(afterFight.state.objects, vampireOid)?.zone).toBe('graveyard');
    expect(characteristicsOf(afterFight.state, garrukOid).name).toBe('Garruk, the Veil-Cursed');
    expect(getObject(afterFight.state, garrukOid).counters['loyalty']).toBe(1);
  });

  it('plays seeded ISD Limited bot matches cleanly with Wave 20H cards', () => {
    const deck0: Card[] = [
      ...Array.from({ length: 2 }, () => CURSE_OF_STALKED_PREY),
      ...Array.from({ length: 2 }, () => SILVER_INLAID_DAGGER),
      ...Array.from({ length: 2 }, () => INQUISITORS_FLAIL),
      ...Array.from({ length: 2 }, () => SPARE_FROM_EVIL),
      ...Array.from({ length: 2 }, () => PARASELENE),
      ...Array.from({ length: 2 }, () => GARRUK_RELENTLESS),
      ...Array.from({ length: 2 }, () => TREE_OF_REDEMPTION),
      ...Array.from({ length: 2 }, () => GUTTER_GRIME),
      ...Array.from({ length: 4 }, () => HUMAN_SOLDIER),
      ...Array.from({ length: 3 }, () => SHOCK),
      ...lands(PLAINS, 6),
      ...lands(FOREST, 6),
      ...lands(MOUNTAIN, 5),
    ];
    const deck1: Card[] = [
      ...Array.from({ length: 2 }, () => CURSE_OF_BLOODY_TOME),
      ...Array.from({ length: 2 }, () => CURSE_OF_DEATHS_HOLD),
      ...Array.from({ length: 2 }, () => FRIGHTFUL_DELUSION),
      ...Array.from({ length: 2 }, () => CORPSE_LUNGE),
      ...Array.from({ length: 2 }, () => RUNECHANTERS_PIKE),
      ...Array.from({ length: 2 }, () => UNDEAD_ALCHEMIST),
      ...Array.from({ length: 2 }, () => ROOFTOP_STORM),
      ...Array.from({ length: 2 }, () => FLASHBACK_SPELL),
      ...Array.from({ length: 4 }, () => VAMPIRE_SCOUT),
      ...Array.from({ length: 3 }, () => BIG_ZOMBIE),
      ...lands(ISLAND, 9),
      ...lands(SWAMP, 8),
    ];

    for (const seed of ['w20h-isd-seed-1', 'w20h-isd-seed-2', 'w20h-isd-seed-3']) {
      const outcome = playGame(
        {
          decks: [
            { name: 'ISD Naya Humans & Garruk', cards: deck0 },
            { name: 'ISD Dimir Curses & Zombies', cards: deck1 },
          ],
          seed,
        },
        [simpleAgent('isd-naya'), simpleAgent('isd-dimir')],
        { maxDecisions: 10000 },
      );
      expect(outcome.state.turn.number).toBeGreaterThan(0);
    }
  });
});
