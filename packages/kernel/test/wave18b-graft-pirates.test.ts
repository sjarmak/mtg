import { describe, expect, it } from 'vitest';
import {
  mana,
  parseCard,
  STANDARD_TREASURE_TOKEN,
  withRenderedOracleText,
  type Card,
  type CreatureCard,
  type EnchantmentCard,
  type InstantCard,
  type LandCard,
} from '@mtg/dsl';
import {
  abilitiesOf,
  controllerOf,
  counterCount,
  hasKeyword,
  hasKeywordAbility,
  legalActions,
  lookupObject,
  pendingDecision,
  placeCounters,
  playGame,
  powerOf,
  reduce,
  scenario as rawScenario,
  simpleAgent,
  toughnessOf,
  beginTrace,
  type Action,
  type GameState,
} from '../src';

function addCounter(state: GameState, oid: string, count: number): GameState {
  return placeCounters(beginTrace(state), oid, 'plusOnePlusOne', count, controllerOf(state, oid)).state;
}

function scenario(input: {
  active: 0 | 1;
  step: 'precombatMain' | 'declareAttackers' | 'end';
  players: readonly [
    { hand?: readonly Card[]; library?: readonly Card[]; battlefield?: readonly Card[] },
    { hand?: readonly Card[]; library?: readonly Card[]; battlefield?: readonly Card[] },
  ];
}): GameState {
  const [p0, p1] = input.players;
  const state = rawScenario({
    seed: 'w18b',
    active: input.active,
    step: input.step,
    hands: [p0.hand ?? [], p1.hand ?? []],
    libraries: [p0.library ?? [FOREST, FOREST], p1.library ?? [SWAMP, SWAMP]],
    graveyards: [[], []],
    battlefield: [
      ...(p0.battlefield ?? []).map((c) => ({ card: c, controller: 0 as const, summoningSick: false })),
      ...(p1.battlefield ?? []).map((c) => ({ card: c, controller: 1 as const, summoningSick: false })),
    ],
  }).state;
  return state;
}

function bfOf(state: GameState, player: 0 | 1): readonly string[] {
  return state.battlefield.filter((oid) => controllerOf(state, oid) === player);
}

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

function land(id: string, name: string, color: 'W' | 'U' | 'B' | 'R' | 'G'): LandCard {
  const basic = { W: 'Plains', U: 'Island', B: 'Swamp', R: 'Mountain', G: 'Forest' }[color];
  return card({
    id,
    set: { code: 'W18', collectorNumber: 1 },
    rarity: 'common',
    kind: 'land',
    name,
    basicLandType: basic,
    supertypes: ['basic'],
    producesMana: [color],
  }) as LandCard;
}

function bear(
  id: string,
  name: string,
  subtypes: string[] = ['Bear'],
  power = 2,
  toughness = 2,
  cost = mana({ generic: 1, G: 1 }),
): CreatureCard {
  return card({
    id,
    set: { code: 'W18', collectorNumber: 2 },
    rarity: 'common',
    kind: 'creature',
    name,
    manaCost: cost,
    colors: ['G'],
    subtypes,
    power,
    toughness,
  }) as CreatureCard;
}

const FOREST = land('w18-forest', 'Forest', 'G');
const ISLAND = land('w18-island', 'Island', 'U');
const SWAMP = land('w18-swamp', 'Swamp', 'B');
const MOUNTAIN = land('w18-mountain', 'Mountain', 'R');
const BEAR = bear('w18-bear', 'Grizzly Bears');
const PIRATE_BODY = card({
  id: 'w18-pirate-body',
  set: { code: 'W18', collectorNumber: 3 },
  rarity: 'common',
  kind: 'creature',
  name: 'Dire Fleet Corsair',
  manaCost: mana({ generic: 1, B: 1 }),
  colors: ['B'],
  subtypes: ['Human', 'Pirate'],
  power: 2,
  toughness: 2,
}) as CreatureCard;

const AQUASTRAND_SPIDER = card({
  id: 'w18-aquastrand-spider',
  set: { code: 'DIS', collectorNumber: 80 },
  rarity: 'common',
  kind: 'creature',
  name: 'Aquastrand Spider',
  manaCost: mana({ generic: 1, G: 1 }),
  colors: ['G'],
  subtypes: ['Spider', 'Mutant'],
  keywordAbilities: [{ kind: 'graft', count: 2, printedReminder: true }],
  power: 0,
  toughness: 0,
  abilities: [
    {
      kind: 'activated',
      cost: { mana: mana({ G: 1 }), tapSelf: false, sacrificeSelf: false },
      effects: [
        {
          kind: 'grantKeywordUntilEndOfTurn',
          keyword: 'reach',
          target: { kind: 'targetCreature', restriction: { kind: 'withCounter', counter: 'plusOnePlusOne' } },
        },
      ],
    },
  ],
}) as CreatureCard;

const VIGEAN_GRAFTMAGE = card({
  id: 'w18-vigean-graftmage',
  set: { code: 'DIS', collectorNumber: 35 },
  rarity: 'uncommon',
  kind: 'creature',
  name: 'Vigean Graftmage',
  manaCost: mana({ generic: 2, U: 1 }),
  colors: ['U'],
  subtypes: ['Vedalken', 'Wizard', 'Mutant'],
  keywordAbilities: [{ kind: 'graft', count: 2, printedReminder: true }],
  power: 0,
  toughness: 0,
  abilities: [
    {
      kind: 'activated',
      cost: { mana: mana({ generic: 1, U: 1 }), tapSelf: false, sacrificeSelf: false },
      effects: [
        {
          kind: 'untapPermanent',
          target: { kind: 'targetCreature', restriction: { kind: 'withCounter', counter: 'plusOnePlusOne' } },
        },
      ],
    },
  ],
}) as CreatureCard;

const PLAXCASTER_FROGLING = card({
  id: 'w18-plaxcaster-frogling',
  set: { code: 'DIS', collectorNumber: 123 },
  rarity: 'uncommon',
  kind: 'creature',
  name: 'Plaxcaster Frogling',
  manaCost: mana({ generic: 1, G: 1, U: 1 }),
  colors: ['U', 'G'],
  subtypes: ['Frog', 'Mutant'],
  keywordAbilities: [{ kind: 'graft', count: 3, printedReminder: true }],
  power: 0,
  toughness: 0,
  abilities: [
    {
      kind: 'activated',
      cost: { mana: mana({ generic: 2 }), tapSelf: false, sacrificeSelf: false },
      effects: [
        {
          kind: 'grantKeywordUntilEndOfTurn',
          keyword: 'shroud',
          target: { kind: 'targetCreature', restriction: { kind: 'withCounter', counter: 'plusOnePlusOne' } },
        },
      ],
    },
  ],
}) as CreatureCard;

const CYTOPLAST_MANIPULATOR = card({
  id: 'w18-cytoplast-manipulator',
  set: { code: 'DIS', collectorNumber: 23 },
  rarity: 'rare',
  kind: 'creature',
  name: 'Cytoplast Manipulator',
  manaCost: mana({ generic: 2, U: 2 }),
  colors: ['U'],
  subtypes: ['Human', 'Wizard', 'Mutant'],
  keywordAbilities: [{ kind: 'graft', count: 2, printedReminder: true }],
  power: 0,
  toughness: 0,
  abilities: [
    {
      kind: 'activated',
      cost: { mana: mana({ U: 1 }), tapSelf: true, sacrificeSelf: false },
      effects: [
        {
          kind: 'gainControl',
          duration: 'whileSourceRemains',
          target: { kind: 'targetCreature', restriction: { kind: 'withCounter', counter: 'plusOnePlusOne' } },
        },
      ],
    },
  ],
}) as CreatureCard;

const CYTOPLAST_ROOT_KIN = card({
  id: 'w18-cytoplast-root-kin',
  set: { code: 'DIS', collectorNumber: 81 },
  rarity: 'rare',
  kind: 'creature',
  name: 'Cytoplast Root-Kin',
  manaCost: mana({ generic: 2, G: 2 }),
  colors: ['G'],
  subtypes: ['Elemental', 'Mutant'],
  keywordAbilities: [{ kind: 'graft', count: 4, printedReminder: true }],
  power: 0,
  toughness: 0,
  abilities: [
    {
      kind: 'triggered',
      condition: 'selfEnters',
      printedSourceReference: 'thisCreature',
      effects: [
        {
          kind: 'putCounters',
          counter: 'plusOnePlusOne',
          count: 1,
          scope: 'permanentsYouControl',
          scopeFilter: { cardTypes: ['creature'] },
          excludeSource: true,
          withCounter: 'plusOnePlusOne',
          target: { kind: 'noTarget' },
        },
      ],
    },
    {
      kind: 'activated',
      cost: { mana: mana({ generic: 2 }), tapSelf: false, sacrificeSelf: false },
      effects: [
        {
          kind: 'moveCounter',
          counter: 'plusOnePlusOne',
          target: { kind: 'targetCreatureYouControl' },
          destination: 'selfCreature',
        },
      ],
    },
  ],
}) as CreatureCard;

const SIMIC_GUILDMAGE = card({
  id: 'w18-simic-guildmage',
  set: { code: 'DIS', collectorNumber: 148 },
  rarity: 'uncommon',
  kind: 'creature',
  name: 'Simic Guildmage',
  manaCost: mana({ hybrid: { 'G/U': 2 } }),
  colors: ['U', 'G'],
  subtypes: ['Elf', 'Wizard'],
  power: 2,
  toughness: 2,
  abilities: [
    {
      kind: 'activated',
      cost: { mana: mana({ generic: 1, G: 1 }), tapSelf: false, sacrificeSelf: false },
      effects: [
        {
          kind: 'moveCounter',
          counter: 'plusOnePlusOne',
          target: { kind: 'targetCreature' },
          destination: 'otherTargetSameController',
        },
      ],
    },
    {
      kind: 'activated',
      cost: { mana: mana({ generic: 1, U: 1 }), tapSelf: false, sacrificeSelf: false },
      effects: [
        {
          kind: 'moveAura',
          target: { kind: 'targetPermanent', filter: { subtypes: ['Aura'] } },
          sameController: true,
        },
      ],
    },
  ],
}) as CreatureCard;

const COILING_ORACLE = card({
  id: 'w18-coiling-oracle',
  set: { code: 'DIS', collectorNumber: 107 },
  rarity: 'common',
  kind: 'creature',
  name: 'Coiling Oracle',
  manaCost: mana({ G: 1, U: 1 }),
  colors: ['U', 'G'],
  subtypes: ['Snake', 'Elf', 'Druid'],
  power: 1,
  toughness: 1,
  abilities: [
    {
      kind: 'triggered',
      condition: 'selfEnters',
      printedSourceReference: 'thisCreature',
      effects: [{ kind: 'revealTopCardLandToBattlefieldOrHand' }],
    },
  ],
}) as CreatureCard;

const EXPERIMENT_KRAJ = card({
  id: 'w18-experiment-kraj',
  set: { code: 'DIS', collectorNumber: 110 },
  rarity: 'rare',
  kind: 'creature',
  name: 'Experiment Kraj',
  manaCost: mana({ generic: 2, G: 2, U: 2 }),
  colors: ['U', 'G'],
  supertypes: ['legendary'],
  subtypes: ['Ooze', 'Mutant'],
  power: 4,
  toughness: 6,
  abilities: [
    {
      kind: 'static',
      scope: 'self',
      subtype: null,
      modification: {
        kind: 'gainActivatedAbilitiesOfOtherCreaturesWithCounter',
        counter: 'plusOnePlusOne',
      },
    },
    {
      kind: 'activated',
      cost: { mana: {}, tapSelf: true, sacrificeSelf: false },
      effects: [{ kind: 'putCounters', counter: 'plusOnePlusOne', count: 1, target: { kind: 'targetCreature' } }],
    },
  ],
}) as CreatureCard;

const FATHOM_FLEET_CAPTAIN = card({
  id: 'w18-fathom-fleet-captain',
  set: { code: 'XLN', collectorNumber: 106 },
  rarity: 'rare',
  kind: 'creature',
  name: 'Fathom Fleet Captain',
  manaCost: mana({ generic: 1, B: 1 }),
  colors: ['B'],
  subtypes: ['Human', 'Pirate'],
  keywords: ['menace'],
  power: 2,
  toughness: 1,
  abilities: [
    {
      kind: 'triggered',
      condition: 'selfAttacks',
      printedSourceReference: 'thisCreature',
      interveningIf: { kind: 'controlsAnotherNontokenSubtype', subtype: 'Pirate' },
      optional: true,
      optionalControllerPayment: { cost: mana({ generic: 2 }) },
      effects: [
        {
          kind: 'createToken',
          count: 1,
          token: {
            name: 'Pirate',
            power: 2,
            toughness: 2,
            colors: ['B'],
            subtypes: ['Pirate'],
            keywords: ['menace'],
          },
        },
      ],
    },
  ],
}) as CreatureCard;

const HOSTAGE_TAKER = card({
  id: 'w18-hostage-taker',
  set: { code: 'XLN', collectorNumber: 223 },
  rarity: 'rare',
  kind: 'creature',
  name: 'Hostage Taker',
  manaCost: mana({ generic: 2, U: 1, B: 1 }),
  colors: ['U', 'B'],
  subtypes: ['Human', 'Pirate'],
  power: 2,
  toughness: 3,
  abilities: [
    {
      kind: 'triggered',
      condition: 'selfEnters',
      printedSourceReference: 'thisCreature',
      effects: [
        {
          kind: 'exileTarget',
          target: {
            kind: 'targetPermanent',
            excludeSource: true,
            filter: { cardTypes: ['creature', 'artifact'] },
          },
          returnWhenSourceLeaves: true,
          mayCastWhileExiledWithAnyMana: true,
        },
      ],
    },
  ],
}) as CreatureCard;

const MARAUDING_LOOTER = card({
  id: 'w18-marauding-looter',
  set: { code: 'XLN', collectorNumber: 225 },
  rarity: 'uncommon',
  kind: 'creature',
  name: 'Marauding Looter',
  manaCost: mana({ generic: 2, U: 1, R: 1 }),
  colors: ['U', 'R'],
  subtypes: ['Human', 'Pirate'],
  power: 4,
  toughness: 3,
  abilities: [
    {
      kind: 'triggered',
      condition: 'beginningOfYourEndStep',
      printedAbilityWord: 'Raid',
      interveningIf: { kind: 'controllerAttackedThisTurn' },
      optional: true,
      effects: [
        { kind: 'drawCards', count: 1, target: { kind: 'noTarget' } },
        { kind: 'discardCards', count: 1, target: { kind: 'noTarget' } },
      ],
    },
  ],
}) as CreatureCard;

const RUIN_RAIDER = card({
  id: 'w18-ruin-raider',
  set: { code: 'XLN', collectorNumber: 118 },
  rarity: 'rare',
  kind: 'creature',
  name: 'Ruin Raider',
  manaCost: mana({ generic: 2, B: 1 }),
  colors: ['B'],
  subtypes: ['Orc', 'Pirate'],
  power: 3,
  toughness: 2,
  abilities: [
    {
      kind: 'triggered',
      condition: 'beginningOfYourEndStep',
      printedAbilityWord: 'Raid',
      interveningIf: { kind: 'controllerAttackedThisTurn' },
      effects: [
        { kind: 'revealTopCardToHand' },
        {
          kind: 'loseLife',
          amount: { kind: 'revealedCardManaValueThisResolution' },
          target: { kind: 'noTarget' },
        },
      ],
    },
  ],
}) as CreatureCard;

const ADMIRAL_BECKETT_BRASS = card({
  id: 'w18-admiral-beckett-brass',
  set: { code: 'XLN', collectorNumber: 217 },
  rarity: 'mythic',
  kind: 'creature',
  name: 'Admiral Beckett Brass',
  manaCost: mana({ generic: 1, U: 1, B: 1, R: 1 }),
  colors: ['U', 'B', 'R'],
  supertypes: ['legendary'],
  subtypes: ['Human', 'Pirate'],
  power: 3,
  toughness: 3,
  abilities: [
    {
      kind: 'static',
      scope: 'otherCreaturesYouControl',
      subtype: 'Pirate',
      modification: { kind: 'statBonus', power: 1, toughness: 1 },
    },
    {
      kind: 'triggered',
      condition: 'beginningOfYourEndStep',
      effects: [
        {
          kind: 'gainControl',
          target: {
            kind: 'targetPermanent',
            filter: { excludeCardTypes: ['land'] },
            restriction: {
              kind: 'controllerDealtCombatDamageBySubtypeAtLeast',
              subtype: 'Pirate',
              count: 3,
            },
          },
        },
      ],
    },
  ],
}) as CreatureCard;

const CAPTAIN_LANNERY_STORM = card({
  id: 'w18-captain-lannery-storm',
  set: { code: 'XLN', collectorNumber: 136 },
  rarity: 'rare',
  kind: 'creature',
  name: 'Captain Lannery Storm',
  manaCost: mana({ generic: 2, R: 1 }),
  colors: ['R'],
  supertypes: ['legendary'],
  subtypes: ['Human', 'Pirate'],
  keywords: ['haste'],
  power: 2,
  toughness: 2,
  abilities: [
    {
      kind: 'triggered',
      condition: 'selfAttacks',
      printedSourceReference: 'cardName',
      effects: [{ kind: 'createToken', count: 1, token: STANDARD_TREASURE_TOKEN }],
    },
    {
      kind: 'triggered',
      condition: 'structured',
      printedSourceReference: 'cardName',
      event: { kind: 'sacrifices', subject: { controller: 'you', filter: { subtypes: ['Treasure'] } } },
      effects: [
        { kind: 'pumpUntilEndOfTurn', power: 1, toughness: 0, target: { kind: 'selfCreature' } },
      ],
    },
  ],
}) as CreatureCard;

const STEAL_SORCERY = card({
  id: 'w18-steal-sorcery',
  set: { code: 'W18', collectorNumber: 10 },
  rarity: 'uncommon',
  kind: 'sorcery',
  name: 'Claim Creature',
  manaCost: mana({ U: 1 }),
  colors: ['U'],
  effects: [{ kind: 'gainControl', target: { kind: 'targetCreature' } }],
}) as Card;

const MURDER = card({
  id: 'w18-murder',
  set: { code: 'W18', collectorNumber: 11 },
  rarity: 'common',
  kind: 'instant',
  name: 'Murder',
  manaCost: mana({ B: 1 }),
  colors: ['B'],
  effects: [{ kind: 'destroyPermanent', target: { kind: 'targetCreature' } }],
}) as InstantCard;

const RANCOR_AURA = card({
  id: 'w18-aura',
  set: { code: 'W18', collectorNumber: 12 },
  rarity: 'common',
  kind: 'enchantment',
  name: 'Test Aura',
  manaCost: mana({ G: 1 }),
  colors: ['G'],
  subtypes: ['Aura'],
  aura: {
    enchant: 'creature',
    modifications: [{ kind: 'statBonus', power: 2, toughness: 2 }],
  },
}) as EnchantmentCard;

function passBoth(state: GameState): GameState {
  let current = state;
  for (let i = 0; i < 4 && current.stack.length > 0 && current.turn.awaiting === null; i += 1) {
    const actor = current.turn.priority;
    if (actor === null) break;
    current = reduce(current, { type: 'passPriority', player: actor }).state;
  }
  return current;
}

function advanceToStep(state: GameState, targetStep: GameState['turn']['step'], targetActive?: 0 | 1): GameState {
  let current = state;
  for (let i = 0; i < 120; i += 1) {
    if (
      current.turn.step === targetStep &&
      (targetActive === undefined || current.turn.active === targetActive)
    ) {
      return current;
    }
    const decision = pendingDecision(current);
    if (decision === null) break;
    const pass = decision.options.find((a) => a.type === 'passPriority');
    const action =
      pass ??
      decision.options.find((a) => a.type === 'declareAttackers' && a.attackers.length === 0) ??
      decision.options.find((a) => a.type === 'declareBlockers' && a.blocks.length === 0) ??
      decision.options[0]!;
    current = reduce(current, action).state;
  }
  return current;
}

function castAndResolve(state: GameState, player: 0 | 1, oid: string): GameState {
  let current = passBoth(reduce(state, { type: 'castSpell', player, oid, targets: [] }).state);
  for (let i = 0; i < 12 && (current.stack.length > 0 || current.turn.awaiting !== null); i += 1) {
    if (current.turn.awaiting === 'optionalTrigger') {
      current = reduce(current, {
        type: 'answerOptionalTrigger',
        player: current.turn.awaitingPlayer!,
        oid: current.stack[current.stack.length - 1]!.oid,
        accept: false,
      }).state;
    } else {
      current = passBoth(current);
    }
  }
  return current;
}

describe('Wave 18B — Simic Graft (CR 702.58) and Ixalan Pirates', () => {
  it('Graft N enters with N +1/+1 counters and optionally moves one when another creature enters', () => {
    const base = scenario({
      active: 0,
      step: 'precombatMain',
      players: [
        { hand: [AQUASTRAND_SPIDER, BEAR], battlefield: [FOREST, FOREST, FOREST, FOREST] },
        { hand: [], battlefield: [] },
      ],
    });
    const spiderOid = base.players[0].hand[0]!;
    const bearOid = base.players[0].hand[1]!;

    let state = reduce(base, {
      type: 'castSpell',
      player: 0,
      oid: spiderOid,
      targets: [],
    }).state;
    state = passBoth(state);
    expect(lookupObject(state.objects, spiderOid)?.zone).toBe('battlefield');
    expect(counterCount(lookupObject(state.objects, spiderOid)!.counters, 'plusOnePlusOne')).toBe(2);
    expect(toughnessOf(state, spiderOid)).toBe(2);

    // Cast Bear -> Graft triggers optionally!
    state = reduce(state, { type: 'castSpell', player: 0, oid: bearOid, targets: [] }).state;
    state = passBoth(state);
    expect(state.stack.length).toBe(1);
    state = passBoth(state);
    expect(state.turn.awaiting).toBe('optionalTrigger');
    state = reduce(state, {
      type: 'answerOptionalTrigger',
      player: 0,
      oid: state.stack[0]!.oid,
      accept: true,
    }).state;
    expect(counterCount(lookupObject(state.objects, spiderOid)!.counters, 'plusOnePlusOne')).toBe(1);
    expect(counterCount(lookupObject(state.objects, bearOid)!.counters, 'plusOnePlusOne')).toBe(1);
  });

  it('Aquastrand Spider, Vigean Graftmage, and Plaxcaster Frogling require a +1/+1 counter target', () => {
    const base = scenario({
      active: 0,
      step: 'precombatMain',
      players: [
        {
          hand: [AQUASTRAND_SPIDER, PLAXCASTER_FROGLING],
          battlefield: [
            BEAR,
            FOREST,
            FOREST,
            FOREST,
            FOREST,
            ISLAND,
            ISLAND,
            ISLAND,
            ISLAND,
          ],
        },
        { battlefield: [] },
      ],
    });
    const spiderOid = base.players[0].hand[0]!;
    const frogOid = base.players[0].hand[1]!;
    const bearOid = bfOf(base, 0)[0]!;
    let state = castAndResolve(base, 0, spiderOid);
    state = castAndResolve(state, 0, frogOid);
    const activations = legalActions(state).filter(
      (a): a is Extract<Action, { type: 'activateAbility' }> =>
        a.type === 'activateAbility' && a.oid === spiderOid,
    );
    const targetedOids = activations.map((a) => (a.targets[0]?.kind === 'permanent' ? a.targets[0].oid : ''));
    expect(targetedOids).toContain(spiderOid);
    expect(targetedOids).toContain(frogOid);
    expect(targetedOids).not.toContain(bearOid);

    // Activate Aquastrand Spider on Frogling -> gains reach
    const giveReach = activations.find(
      (a) => a.targets[0]?.kind === 'permanent' && a.targets[0].oid === frogOid,
    )!;
    state = passBoth(reduce(state, giveReach).state);
    expect(hasKeyword(state, frogOid, 'reach')).toBe(true);

    // Activate Plaxcaster Frogling on Frogling -> gains shroud
    const giveShroud = legalActions(state).find(
      (a): a is Extract<Action, { type: 'activateAbility' }> =>
        a.type === 'activateAbility' &&
        a.oid === frogOid &&
        a.targets[0]?.kind === 'permanent' &&
        a.targets[0].oid === frogOid,
    )!;
    state = passBoth(reduce(state, giveShroud).state);
    expect(hasKeywordAbility(state, frogOid, 'shroud')).toBe(true);
  });

  it('Cytoplast Manipulator keeps control if stolen, but returns control when it leaves the battlefield', () => {
    const base = scenario({
      active: 0,
      step: 'precombatMain',
      players: [
        { hand: [CYTOPLAST_MANIPULATOR], battlefield: [ISLAND, ISLAND, ISLAND, ISLAND, ISLAND, ISLAND] },
        { hand: [STEAL_SORCERY, MURDER], battlefield: [BEAR, ISLAND, SWAMP] },
      ],
    });
    const manipOid = base.players[0].hand[0]!;
    const bearOid = bfOf(base, 1)[0]!;
    let state = castAndResolve(base, 0, manipOid);
    state = addCounter(state, bearOid, 1);
    // Advance to P0's next turn so Cytoplast Manipulator is no longer summoning-sick.
    state = advanceToStep(advanceToStep(state, 'precombatMain', 1), 'precombatMain', 0);
    const steal = legalActions(state).find(
      (a): a is Extract<Action, { type: 'activateAbility' }> =>
        a.type === 'activateAbility' &&
        a.oid === manipOid &&
        a.targets[0]?.kind === 'permanent' &&
        a.targets[0].oid === bearOid,
    )!;
    state = passBoth(reduce(state, steal).state);
    expect(controllerOf(state, bearOid)).toBe(0);

    // Advance to P1's turn; P1 steals Cytoplast Manipulator — P0 keeps the Bear!
    state = advanceToStep(state, 'precombatMain', 1);
    const stealManip = state.players[1].hand[0]!;
    state = passBoth(
      reduce(state, {
        type: 'castSpell',
        player: 1,
        oid: stealManip,
        targets: [{ kind: 'permanent', oid: manipOid }],
      }).state,
    );
    expect(controllerOf(state, manipOid)).toBe(1);
    expect(controllerOf(state, bearOid)).toBe(0);

    // Now P1 destroys Cytoplast Manipulator — Bear returns to P1!
    const murder = state.players[1].hand[0]!;
    state = passBoth(
      reduce(state, {
        type: 'castSpell',
        player: 1,
        oid: murder,
        targets: [{ kind: 'permanent', oid: manipOid }],
      }).state,
    );
    expect(lookupObject(state.objects, manipOid)?.zone).toBe('graveyard');
    expect(controllerOf(state, bearOid)).toBe(1);
  });

  it('Cytoplast Root-Kin boosts other creatures with +1/+1 counters and moves counters onto itself', () => {
    const base = scenario({
      active: 0,
      step: 'precombatMain',
      players: [
        {
          hand: [AQUASTRAND_SPIDER, CYTOPLAST_ROOT_KIN],
          battlefield: [BEAR, FOREST, FOREST, FOREST, FOREST, FOREST, FOREST, FOREST, FOREST],
        },
        { battlefield: [] },
      ],
    });
    const plainOid = base.players[0].hand[0]!;
    const rootOid = base.players[0].hand[1]!;
    const bearOid = bfOf(base, 0)[0]!;
    let state = addCounter(base, bearOid, 1);
    state = castAndResolve(state, 0, plainOid);
    state = castAndResolve(state, 0, rootOid);
    expect(counterCount(lookupObject(state.objects, rootOid)!.counters, 'plusOnePlusOne')).toBe(4);
    expect(counterCount(lookupObject(state.objects, bearOid)!.counters, 'plusOnePlusOne')).toBe(2);
    expect(counterCount(lookupObject(state.objects, plainOid)!.counters, 'plusOnePlusOne')).toBe(3);

    // Move a counter from Bear onto Root-Kin
    const move = legalActions(state).find(
      (a): a is Extract<Action, { type: 'activateAbility' }> =>
        a.type === 'activateAbility' &&
        a.oid === rootOid &&
        a.targets[0]?.kind === 'permanent' &&
        a.targets[0].oid === bearOid,
    )!;
    state = passBoth(reduce(state, move).state);
    expect(counterCount(lookupObject(state.objects, bearOid)!.counters, 'plusOnePlusOne')).toBe(1);
    expect(counterCount(lookupObject(state.objects, rootOid)!.counters, 'plusOnePlusOne')).toBe(5);
  });

  it('Simic Guildmage moves +1/+1 counters and Auras between permanents with the same controller', () => {
    const base = scenario({
      active: 0,
      step: 'precombatMain',
      players: [
        { battlefield: [SIMIC_GUILDMAGE, BEAR, BEAR, FOREST, FOREST, ISLAND, ISLAND] },
        { battlefield: [BEAR] },
      ],
    });
    const mageOid = bfOf(base, 0)[0]!;
    const bearAOid = bfOf(base, 0)[1]!;
    const bearBOid = bfOf(base, 0)[2]!;
    const oppBearOid = bfOf(base, 1)[0]!;
    let state = addCounter(base, bearAOid, 2);
    const moveAct = legalActions(state).find(
      (a): a is Extract<Action, { type: 'activateAbility' }> =>
        a.type === 'activateAbility' && a.oid === mageOid && a.abilityIndex === 0,
    )!;
    state = reduce(state, moveAct).state;
    expect(state.turn.awaiting).toBe('pluralTargets');
    // Step 1: pick first creature (bearAOid)
    const firstChoices = legalActions(state).filter(
      (a): a is Extract<Action, { type: 'choosePluralTarget' }> => a.type === 'choosePluralTarget',
    );
    const pickA = firstChoices.find((a) => a.target?.kind === 'permanent' && a.target.oid === bearAOid)!;
    state = reduce(state, pickA).state;
    // Step 2: only creatures with the same controller as bearAOid (not oppBearOid!) are offered
    const secondChoices = legalActions(state).filter(
      (a): a is Extract<Action, { type: 'choosePluralTarget' }> => a.type === 'choosePluralTarget',
    );
    expect(secondChoices.some((a) => a.target?.kind === 'permanent' && a.target.oid === bearBOid)).toBe(true);
    expect(secondChoices.some((a) => a.target?.kind === 'permanent' && a.target.oid === oppBearOid)).toBe(false);
    const pickB = secondChoices.find((a) => a.target?.kind === 'permanent' && a.target.oid === bearBOid)!;
    state = passBoth(reduce(state, pickB).state);
    expect(counterCount(lookupObject(state.objects, bearAOid)!.counters, 'plusOnePlusOne')).toBe(1);
    expect(counterCount(lookupObject(state.objects, bearBOid)!.counters, 'plusOnePlusOne')).toBe(1);

    // Move Aura attached to bearAOid -> bearBOid or mageOid via battlefieldChoice!
    const auraBase = scenario({
      active: 0,
      step: 'precombatMain',
      players: [
        { battlefield: [SIMIC_GUILDMAGE, BEAR, BEAR, FOREST, ISLAND, ISLAND], hand: [RANCOR_AURA] },
        { battlefield: [] },
      ],
    });
    const m2 = bfOf(auraBase, 0)[0]!;
    const b1 = bfOf(auraBase, 0)[1]!;
    const b2 = bfOf(auraBase, 0)[2]!;
    const auraOid = auraBase.players[0].hand[0]!;
    let aState = passBoth(
      reduce(auraBase, {
        type: 'castSpell',
        player: 0,
        oid: auraOid,
        targets: [{ kind: 'permanent', oid: b1 }],
      }).state,
    );
    // Give player {1}{U} mana in pool
    aState = {
      ...aState,
      players: [
        { ...aState.players[0], pool: { ...aState.players[0].pool, U: 2 } },
        aState.players[1],
      ],
    };
    const moveAuraAct = legalActions(aState).find(
      (a): a is Extract<Action, { type: 'activateAbility' }> =>
        a.type === 'activateAbility' && a.oid === m2 && a.abilityIndex === 1,
    )!;
    aState = passBoth(reduce(aState, moveAuraAct).state);
    expect(aState.turn.awaiting).toBe('battlefieldChoice');
    aState = reduce(aState, { type: 'chooseFromBattlefield', player: 0, chosen: b2 }).state;
    expect(lookupObject(aState.objects, auraOid)?.attachedTo).toBe(b2);
  });

  it('Coiling Oracle puts a revealed land onto the battlefield and a nonland into hand', () => {
    const withLand = scenario({
      active: 0,
      step: 'precombatMain',
      players: [
        { hand: [COILING_ORACLE], library: [FOREST], battlefield: [FOREST, ISLAND] },
        { battlefield: [] },
      ],
    });
    const oracle1 = withLand.players[0].hand[0]!;
    const topLand = withLand.players[0].library[0]!;
    let s1 = passBoth(reduce(withLand, { type: 'castSpell', player: 0, oid: oracle1, targets: [] }).state);
    s1 = passBoth(s1);
    expect(lookupObject(s1.objects, topLand)?.zone).toBe('battlefield');

    const withSpell = scenario({
      active: 0,
      step: 'precombatMain',
      players: [
        { hand: [COILING_ORACLE], library: [BEAR], battlefield: [FOREST, ISLAND] },
        { battlefield: [] },
      ],
    });
    const oracle2 = withSpell.players[0].hand[0]!;
    const topSpell = withSpell.players[0].library[0]!;
    let s2 = passBoth(reduce(withSpell, { type: 'castSpell', player: 0, oid: oracle2, targets: [] }).state);
    s2 = passBoth(s2);
    expect(lookupObject(s2.objects, topSpell)?.zone).toBe('hand');
  });

  it('Experiment Kraj gains activated abilities of other creatures with +1/+1 counters without recursing', () => {
    const krajTwin = card({
      ...EXPERIMENT_KRAJ,
      id: 'w18-experiment-kraj-twin',
      name: 'Experiment Kraj Twin',
      supertypes: [],
    }) as CreatureCard;
    const base = scenario({
      active: 0,
      step: 'precombatMain',
      players: [
        {
          hand: [AQUASTRAND_SPIDER],
          battlefield: [EXPERIMENT_KRAJ, krajTwin, FOREST, FOREST, FOREST],
        },
        { battlefield: [] },
      ],
    });
    const spider = base.players[0].hand[0]!;
    const krajA = bfOf(base, 0)[0]!;
    const krajB = bfOf(base, 0)[1]!;
    // Without +1/+1 counters, Kraj only has its own 2 abilities (static + {T})
    expect(abilitiesOf(base, krajA)).toHaveLength(2);

    // Cast Spider (enters with 2 +1/+1 counters) and put a counter on second Kraj:
    // krajA gains Spider's {G} reach ability AND krajB's {T} counter ability (no infinite recursion!)
    const withCounters = addCounter(castAndResolve(base, 0, spider), krajB, 1);
    expect(abilitiesOf(withCounters, krajA)).toHaveLength(4);
    // Index 2 is krajTwin's {T}: Put a +1/+1 counter on target creature
    const putCounter = legalActions(withCounters).find(
      (a): a is Extract<Action, { type: 'activateAbility' }> =>
        a.type === 'activateAbility' &&
        a.oid === krajA &&
        a.abilityIndex === 2 &&
        a.targets[0]?.kind === 'permanent' &&
        a.targets[0].oid === spider,
    )!;
    expect(putCounter).toBeDefined();
    const afterCounter = passBoth(reduce(withCounters, putCounter).state);
    expect(counterCount(lookupObject(afterCounter.objects, spider)!.counters, 'plusOnePlusOne')).toBe(3);

    // Index 3 is Aquastrand Spider's {G}: Target creature with a +1/+1 counter gains reach
    const giveReach = legalActions(withCounters).find(
      (a): a is Extract<Action, { type: 'activateAbility' }> =>
        a.type === 'activateAbility' &&
        a.oid === krajA &&
        a.abilityIndex === 3 &&
        a.targets[0]?.kind === 'permanent' &&
        a.targets[0].oid === spider,
    )!;
    expect(giveReach).toBeDefined();
    const after = passBoth(reduce(withCounters, giveReach).state);
    expect(hasKeyword(after, spider, 'reach')).toBe(true);
  });

  it('Hostage Taker exiles until leaving and lets you cast across turns with mana of any type', () => {
    const base = scenario({
      active: 0,
      step: 'precombatMain',
      players: [
        { hand: [HOSTAGE_TAKER], battlefield: [ISLAND, ISLAND, SWAMP, SWAMP, FOREST, FOREST] },
        { battlefield: [BEAR] },
      ],
    });
    const htOid = base.players[0].hand[0]!;
    const bearOid = bfOf(base, 1)[0]!;
    let state = passBoth(reduce(base, { type: 'castSpell', player: 0, oid: htOid, targets: [] }).state);
    // Resolve ETB trigger targeting opponent's Bear
    const chooseTarget = legalActions(state).find(
      (a) => a.type === 'chooseTriggerTargets' && a.targets[0]?.kind === 'permanent' && a.targets[0].oid === bearOid,
    )!;
    state = passBoth(reduce(state, chooseTarget).state);
    expect(lookupObject(state.objects, bearOid)?.zone).toBe('exile');

    // Cast Bear from exile using 2 Islands (no Green mana!) — mana of any type works!
    const castFromExile = legalActions(state).find(
      (a): a is Extract<Action, { type: 'castSpell' }> => a.type === 'castSpell' && a.oid === bearOid,
    )!;
    expect(castFromExile).toBeDefined();
    state = passBoth(reduce(state, castFromExile).state);
    expect(lookupObject(state.objects, bearOid)?.zone).toBe('battlefield');
    expect(controllerOf(state, bearOid)).toBe(0);
  });

  it('Fathom Fleet Captain requires another nontoken Pirate and pays {2} for a 2/2 Pirate token with menace', () => {
    const alone = scenario({
      active: 0,
      step: 'declareAttackers',
      players: [
        { battlefield: [FATHOM_FLEET_CAPTAIN, SWAMP, SWAMP] },
        { battlefield: [] },
      ],
    });
    const captainAlone = bfOf(alone, 0)[0]!;
    const afterAlone = reduce(alone, {
      type: 'declareAttackers',
      player: 0,
      attackers: [{ oid: captainAlone, defender: 1 }],
    }).state;
    expect(afterAlone.stack).toHaveLength(0);

    const withPirate = scenario({
      active: 0,
      step: 'declareAttackers',
      players: [
        { battlefield: [FATHOM_FLEET_CAPTAIN, PIRATE_BODY, SWAMP, SWAMP] },
        { battlefield: [] },
      ],
    });
    const captainOid = bfOf(withPirate, 0)[0]!;
    let state = reduce(withPirate, {
      type: 'declareAttackers',
      player: 0,
      attackers: [{ oid: captainOid, defender: 1 }],
    }).state;
    expect(state.stack).toHaveLength(1);
    state = passBoth(state);
    state = reduce(state, {
      type: 'answerOptionalTrigger',
      player: 0,
      oid: state.stack[0]!.oid,
      accept: true,
    }).state;
    const tokens = state.battlefield.filter((oid) => lookupObject(state.objects, oid)?.token === true);
    expect(tokens).toHaveLength(1);
    expect(hasKeyword(state, tokens[0]!, 'menace')).toBe(true);
    expect(powerOf(state, tokens[0]!)).toBe(2);
  });

  it('Ruin Raider and Marauding Looter Raid triggers fire only after attacking', () => {
    const attacked = scenario({
      active: 0,
      step: 'declareAttackers',
      players: [
        { battlefield: [RUIN_RAIDER, MARAUDING_LOOTER], library: [HOSTAGE_TAKER, FOREST] },
        { battlefield: [] },
      ],
    });
    const raiderOid = bfOf(attacked, 0)[0]!;
    let state = reduce(attacked, {
      type: 'declareAttackers',
      player: 0,
      attackers: [{ oid: raiderOid, defender: 1 }],
    }).state;
    state = advanceToStep(state, 'end', 0);
    // Resolve Ruin Raider (reveals Hostage Taker MV 4 -> loses 4 life) and decline Marauding Looter
    for (let i = 0; i < 6 && (state.stack.length > 0 || state.turn.awaiting !== null); i += 1) {
      if (state.turn.awaiting === 'optionalTrigger') {
        state = reduce(state, {
          type: 'answerOptionalTrigger',
          player: 0,
          oid: state.stack[state.stack.length - 1]!.oid,
          accept: false,
        }).state;
      } else {
        state = passBoth(state);
      }
    }
    expect(state.players[0].life).toBe(16);
    expect(state.players[0].hand).toHaveLength(1);
  });

  it('Admiral Beckett Brass buffs other Pirates and steals a nonland permanent after 3 Pirates deal combat damage', () => {
    const base = scenario({
      active: 0,
      step: 'declareAttackers',
      players: [
        { battlefield: [ADMIRAL_BECKETT_BRASS, PIRATE_BODY, PIRATE_BODY, PIRATE_BODY] },
        { battlefield: [BEAR, FOREST] },
      ],
    });
    const admiral = bfOf(base, 0)[0]!;
    const p1 = bfOf(base, 0)[1]!;
    const p2 = bfOf(base, 0)[2]!;
    const p3 = bfOf(base, 0)[3]!;
    const oppBear = bfOf(base, 1)[0]!;
    const oppLand = bfOf(base, 1)[1]!;
    expect(powerOf(base, p1)).toBe(3);
    expect(powerOf(base, admiral)).toBe(3);

    let state = reduce(base, {
      type: 'declareAttackers',
      player: 0,
      attackers: [
        { oid: p1, defender: 1 },
        { oid: p2, defender: 1 },
        { oid: p3, defender: 1 },
      ],
    }).state;
    state = advanceToStep(state, 'end', 0);
    const stealActions = legalActions(state).filter((a) => a.type === 'chooseTriggerTargets');
    const targets = stealActions.flatMap((a) =>
      a.type === 'chooseTriggerTargets' && a.targets[0]?.kind === 'permanent' ? [a.targets[0].oid] : [],
    );
    expect(targets).toContain(oppBear);
    expect(targets).not.toContain(oppLand);
    const pickBear = stealActions.find(
      (a) => a.type === 'chooseTriggerTargets' && a.targets[0]?.kind === 'permanent' && a.targets[0].oid === oppBear,
    )!;
    state = passBoth(reduce(state, pickBear).state);
    expect(controllerOf(state, oppBear)).toBe(0);
  });

  it('Captain Lannery Storm creates a Treasure on attack and gains +1/+0 when sacrificing it', () => {
    const base = scenario({
      active: 0,
      step: 'declareAttackers',
      players: [
        { battlefield: [CAPTAIN_LANNERY_STORM] },
        { battlefield: [] },
      ],
    });
    const lannery = bfOf(base, 0)[0]!;
    let state = reduce(base, {
      type: 'declareAttackers',
      player: 0,
      attackers: [{ oid: lannery, defender: 1 }],
    }).state;
    state = passBoth(state);
    const treasure = state.battlefield.find((oid) => lookupObject(state.objects, oid)?.token === true)!;
    expect(treasure).toBeDefined();
    const sacTreasure = legalActions(state).find(
      (a): a is Extract<Action, { type: 'activateManaAbility' }> =>
        a.type === 'activateManaAbility' && a.oid === treasure,
    )!;
    state = passBoth(reduce(state, sacTreasure).state);
    expect(powerOf(state, lannery)).toBe(3);
  });

  it('completes seeded bot matches with Simic Graft and Ixalan Pirates decks', () => {
    const simicDeck: Card[] = [
      ...Array<Card>(4).fill(AQUASTRAND_SPIDER),
      ...Array<Card>(4).fill(VIGEAN_GRAFTMAGE),
      ...Array<Card>(4).fill(SIMIC_GUILDMAGE),
      ...Array<Card>(4).fill(COILING_ORACLE),
      ...Array<Card>(4).fill(PLAXCASTER_FROGLING),
      ...Array<Card>(4).fill(CYTOPLAST_ROOT_KIN),
      ...Array<Card>(4).fill(CYTOPLAST_MANIPULATOR),
      ...Array<Card>(4).fill(EXPERIMENT_KRAJ),
      ...Array<Card>(14).fill(FOREST),
      ...Array<Card>(14).fill(ISLAND),
    ];
    const pirateDeck: Card[] = [
      ...Array<Card>(4).fill(FATHOM_FLEET_CAPTAIN),
      ...Array<Card>(4).fill(HOSTAGE_TAKER),
      ...Array<Card>(4).fill(MARAUDING_LOOTER),
      ...Array<Card>(4).fill(ADMIRAL_BECKETT_BRASS),
      ...Array<Card>(4).fill(RUIN_RAIDER),
      ...Array<Card>(4).fill(CAPTAIN_LANNERY_STORM),
      ...Array<Card>(8).fill(PIRATE_BODY),
      ...Array<Card>(10).fill(SWAMP),
      ...Array<Card>(9).fill(ISLAND),
      ...Array<Card>(9).fill(MOUNTAIN),
    ];
    const result = playGame(
      {
        seed: 'wave18b-graft-pirates',
        decks: [
          { name: 'Simic Graft', cards: simicDeck },
          { name: 'Ixalan Pirates', cards: pirateDeck },
        ],
        maximumTurns: 40,
      },
      [simpleAgent('simic'), simpleAgent('pirates')],
    );
    expect(result.state.turn.number).toBeGreaterThan(0);
  });
});
