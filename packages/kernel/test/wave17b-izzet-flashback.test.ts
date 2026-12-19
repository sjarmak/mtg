import { describe, expect, it } from 'vitest';
import {
  mana,
  parseCard,
  withRenderedOracleText,
  type Card,
  type CreatureCard,
  type EnchantmentCard,
  type InstantCard,
  type LandCard,
  type SorceryCard,
} from '@mtg/dsl';
import {
  lookupObject,
  pendingDecision,
  reduce,
  scenario,
  validateAction,
  type Action,
  type GameState,
} from '../src';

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

function makeLand(id: string, name: string, color: 'U' | 'R'): LandCard {
  return card({
    id,
    set: { code: 'W17', collectorNumber: 1 },
    rarity: 'common',
    kind: 'land',
    name,
    basicLandType: color === 'U' ? 'Island' : 'Mountain',
    supertypes: ['basic'],
    producesMana: [color],
  }) as LandCard;
}

function makeBear(id: string, name: string, generic: number, colors: readonly ('U' | 'R')[]): CreatureCard {
  return card({
    id,
    set: { code: 'W17', collectorNumber: 2 },
    rarity: 'common',
    kind: 'creature',
    name,
    manaCost: mana({
      generic,
      ...(colors.includes('U') ? { U: 1 } : {}),
      ...(colors.includes('R') ? { R: 1 } : {}),
    }),
    colors: [...colors],
    subtypes: ['Bear'],
    power: 2,
    toughness: 2,
  }) as CreatureCard;
}

const PYROMATICS = card({
  id: 'w17-pyromatics',
  set: { code: 'W17', collectorNumber: 3 },
  rarity: 'common',
  kind: 'instant',
  name: 'Pyromatics',
  manaCost: mana({ generic: 1, R: 1 }),
  colors: ['R'],
  replicate: mana({ generic: 1, R: 1 }),
  printedReplicateReminder: 'targets',
  effects: [{ kind: 'dealDamage', amount: 1, target: { kind: 'anyTarget' } }],
}) as InstantCard;

const TRAIN_OF_THOUGHT = card({
  id: 'w17-train',
  set: { code: 'W17', collectorNumber: 4 },
  rarity: 'common',
  kind: 'sorcery',
  name: 'Train of Thought',
  manaCost: mana({ generic: 1, U: 1 }),
  colors: ['U'],
  replicate: mana({ generic: 1, U: 1 }),
  printedReplicateReminder: 'noTargets',
  effects: [{ kind: 'drawCards', count: 1, target: { kind: 'noTarget' } }],
}) as SorceryCard;

const GIGADROWSE = card({
  id: 'w17-gigadrowse',
  set: { code: 'W17', collectorNumber: 5 },
  rarity: 'common',
  kind: 'instant',
  name: 'Gigadrowse',
  manaCost: mana({ U: 1 }),
  colors: ['U'],
  replicate: mana({ U: 1 }),
  printedReplicateReminder: 'targets',
  effects: [{ kind: 'tapPermanent', target: { kind: 'targetPermanent' } }],
}) as InstantCard;

const REPEAL = card({
  id: 'w17-repeal',
  set: { code: 'W17', collectorNumber: 6 },
  rarity: 'common',
  kind: 'instant',
  name: 'Repeal',
  manaCost: mana({ U: 1, hasX: true }),
  colors: ['U'],
  printedEffectParagraphBreaks: [1],
  effects: [
    {
      kind: 'returnToHand',
      target: {
        kind: 'targetPermanent',
        filter: { excludeCardTypes: ['land'], manaValueEqualsChosenX: true },
      },
    },
    { kind: 'drawCards', count: 1, target: { kind: 'noTarget' } },
  ],
}) as InstantCard;

const DJINN_ILLUMINATUS = card({
  id: 'w17-djinn',
  set: { code: 'W17', collectorNumber: 7 },
  rarity: 'rare',
  kind: 'creature',
  name: 'Djinn Illuminatus',
  manaCost: mana({ generic: 5, hybrid: { 'U/R': 2 } }),
  colors: ['U', 'R'],
  subtypes: ['Djinn'],
  keywords: ['flying'],
  power: 3,
  toughness: 5,
  grantReplicate: { spellTypes: 'instantOrSorcery', printedReminder: true },
}) as CreatureCard;

const IZZET_GUILDMAGE = card({
  id: 'w17-guildmage',
  set: { code: 'W17', collectorNumber: 8 },
  rarity: 'uncommon',
  kind: 'creature',
  name: 'Izzet Guildmage',
  manaCost: mana({ hybrid: { 'U/R': 2 } }),
  colors: ['U', 'R'],
  subtypes: ['Human', 'Wizard'],
  power: 2,
  toughness: 2,
  abilities: [
    {
      kind: 'activated',
      cost: { mana: mana({ generic: 2, U: 1 }) },
      effects: [
        {
          kind: 'copySpell',
          spellFilter: { cardTypes: ['instant'], maxManaValue: 2 },
          spellSelection: 'targetSpellYouControl',
        },
      ],
    },
    {
      kind: 'activated',
      cost: { mana: mana({ generic: 2, R: 1 }) },
      effects: [
        {
          kind: 'copySpell',
          spellFilter: { cardTypes: ['sorcery'], maxManaValue: 2 },
          spellSelection: 'targetSpellYouControl',
        },
      ],
    },
  ],
}) as CreatureCard;

const SNAPCASTER_MAGE = card({
  id: 'w17-snapcaster',
  set: { code: 'W17', collectorNumber: 9 },
  rarity: 'rare',
  kind: 'creature',
  name: 'Snapcaster Mage',
  manaCost: mana({ generic: 1, U: 1 }),
  colors: ['U'],
  subtypes: ['Human', 'Wizard'],
  keywordAbilities: [{ kind: 'flash' }],
  power: 2,
  toughness: 1,
  abilities: [
    {
      kind: 'triggered',
      condition: 'selfEnters',
      printedSourceReference: 'thisCreature',
      effects: [
        {
          kind: 'grantFlashbackUntilEndOfTurn',
          target: { kind: 'targetCardInYourGraveyard', filter: { cardTypes: ['instant', 'sorcery'] } },
          printedReminder: true,
        },
      ],
    },
  ],
}) as CreatureCard;

const BURNING_VENGEANCE = card({
  id: 'w17-vengeance',
  set: { code: 'W17', collectorNumber: 10 },
  rarity: 'uncommon',
  kind: 'enchantment',
  name: 'Burning Vengeance',
  manaCost: mana({ generic: 2, R: 1 }),
  colors: ['R'],
  abilities: [
    {
      kind: 'triggered',
      condition: 'youCastSpell',
      castFromGraveyard: true,
      printedSourceReference: 'thisEnchantment',
      effects: [{ kind: 'dealDamage', amount: 2, target: { kind: 'anyTarget' } }],
    },
  ],
}) as EnchantmentCard;

const DESPERATE_RAVINGS = card({
  id: 'w17-ravings',
  set: { code: 'W17', collectorNumber: 11 },
  rarity: 'uncommon',
  kind: 'instant',
  name: 'Desperate Ravings',
  manaCost: mana({ generic: 1, R: 1 }),
  colors: ['R'],
  flashback: mana({ generic: 2, U: 1 }),
  effects: [
    { kind: 'drawCards', count: 2, target: { kind: 'noTarget' } },
    { kind: 'discardCards', count: 1, target: { kind: 'noTarget' }, random: true, printedImperative: true },
  ],
}) as InstantCard;

const PAST_IN_FLAMES = card({
  id: 'w17-past-in-flames',
  set: { code: 'W17', collectorNumber: 12 },
  rarity: 'mythic',
  kind: 'sorcery',
  name: 'Past in Flames',
  manaCost: mana({ generic: 3, R: 1 }),
  colors: ['R'],
  flashback: mana({ generic: 4, R: 1 }),
  effects: [
    {
      kind: 'grantFlashbackUntilEndOfTurn',
      target: { kind: 'noTarget' },
      scope: 'yourGraveyardInstantOrSorcery',
    },
  ],
}) as SorceryCard;

const HARVEST_PYRE = card({
  id: 'w17-harvest-pyre',
  set: { code: 'W17', collectorNumber: 14 },
  rarity: 'common',
  kind: 'instant',
  name: 'Harvest Pyre',
  manaCost: mana({ generic: 1, R: 1 }),
  colors: ['R'],
  additionalCost: { exileCardsFromGraveyard: 'X' },
  effects: [{ kind: 'dealDamage', amount: { kind: 'chosenX' }, target: { kind: 'targetCreature' } }],
}) as InstantCard;

const BOLT = card({
  id: 'w17-bolt',
  set: { code: 'W17', collectorNumber: 13 },
  rarity: 'common',
  kind: 'instant',
  name: 'Spark Bolt',
  manaCost: mana({ R: 1 }),
  colors: ['R'],
  effects: [{ kind: 'dealDamage', amount: 3, target: { kind: 'anyTarget' } }],
}) as InstantCard;

const SHOCK_SORCERY = card({
  id: 'w17-sorcery',
  set: { code: 'W17', collectorNumber: 14 },
  rarity: 'common',
  kind: 'sorcery',
  name: 'Flame Note',
  manaCost: mana({ generic: 1, R: 1 }),
  colors: ['R'],
  effects: [{ kind: 'dealDamage', amount: 2, target: { kind: 'anyTarget' } }],
}) as SorceryCard;

const BIG_SPELL = card({
  id: 'w17-big-instant',
  set: { code: 'W17', collectorNumber: 15 },
  rarity: 'common',
  kind: 'instant',
  name: 'Big Spark',
  manaCost: mana({ generic: 2, R: 1 }),
  colors: ['R'],
  effects: [{ kind: 'dealDamage', amount: 3, target: { kind: 'anyTarget' } }],
}) as InstantCard;

const CIVILIZED_SCHOLAR = card({
  id: 'w17-scholar',
  set: { code: 'W17', collectorNumber: 16 },
  rarity: 'uncommon',
  kind: 'creature',
  name: 'Civilized Scholar',
  manaCost: mana({ generic: 2, U: 1 }),
  colors: ['U'],
  subtypes: ['Human', 'Advisor'],
  power: 0,
  toughness: 1,
  abilities: [
    {
      kind: 'activated',
      cost: { mana: {}, tapSelf: true },
      effects: [
        { kind: 'drawCards', count: 1, target: { kind: 'noTarget' } },
        { kind: 'discardCards', count: 1, target: { kind: 'noTarget' }, printedImperative: true },
        { kind: 'transformSelf', untapFirst: true, ifCreatureCardDiscardedThisWay: true },
      ],
    },
  ],
  backFace: {
    kind: 'creature',
    name: 'Homicidal Brute',
    keywords: [],
    colors: ['R'],
    subtypes: ['Human', 'Mutant'],
    power: 5,
    toughness: 1,
    abilities: [
      {
        kind: 'triggered',
        condition: 'beginningOfYourEndStep',
        interveningIf: { kind: 'selfDidntAttackThisTurn' },
        effects: [{ kind: 'transformSelf', tapFirst: true }],
      },
    ],
  },
}) as CreatureCard;

const ISLAND = makeLand('w17-island', 'Island', 'U');
const MOUNTAIN = makeLand('w17-mountain', 'Mountain', 'R');
const BEAR_1 = makeBear('w17-bear1', 'One Bear', 0, ['U']);
const BEAR_2 = makeBear('w17-bear2', 'Two Bear', 1, ['U']);
const BEAR_3 = makeBear('w17-bear3', 'Three Bear', 2, ['U']);

function passUntilPriority(initial: GameState, stopWhen?: (s: GameState) => boolean): GameState {
  let state = initial;
  for (let i = 0; i < 40; i += 1) {
    if (state.result !== null) return state;
    if (stopWhen?.(state)) return state;
    if (state.turn.awaiting !== null) return state;
    if (state.stack.length === 0) return state;
    const player = state.turn.priority;
    if (player === null) return state;
    state = reduce(state, { type: 'passPriority', player }).state;
  }
  return state;
}

function advanceToOwnEndStep(initial: GameState): GameState {
  let state = initial;
  for (let i = 0; i < 120; i += 1) {
    if (state.result !== null) return state;
    if (state.turn.step === 'end' && state.turn.active === 0) return state;
    const decision = pendingDecision(state);
    if (decision?.kind === 'declareAttackers') {
      state = reduce(state, { type: 'declareAttackers', player: decision.player, attackers: [] }).state;
    } else if (decision?.kind === 'declareBlockers') {
      state = reduce(state, { type: 'declareBlockers', player: decision.player, blocks: [] }).state;
    } else if (state.turn.priority !== null) {
      state = reduce(state, { type: 'passPriority', player: state.turn.priority }).state;
    } else {
      break;
    }
  }
  return state;
}

function findCardOid(
  state: GameState,
  player: 0 | 1,
  zone: 'hand' | 'battlefield' | 'graveyard' | 'exile',
  name: string,
) {
  const list =
    zone === 'battlefield' ? state.battlefield : zone === 'exile' ? state.exile : state.players[player][zone];
  return list.find((oid) => {
    const o = lookupObject(state.objects, oid);
    return o?.card.name === name && o.controller === player;
  })!;
}

function obj(state: GameState, oid: ReturnType<typeof findCardOid>) {
  return lookupObject(state.objects, oid);
}

function startState(input: {
  seed: number;
  active: 0 | 1;
  step: 'precombatMain';
  players: readonly [
    {
      hand?: readonly Card[];
      library?: readonly Card[];
      graveyard?: readonly Card[];
      battlefield?: readonly Card[];
    },
    {
      hand?: readonly Card[];
      library?: readonly Card[];
      graveyard?: readonly Card[];
      battlefield?: readonly Card[];
    },
  ];
}): GameState {
  const [p0, p1] = input.players;
  return scenario({
    seed: `w17-${String(input.seed)}`,
    active: input.active,
    step: input.step,
    hands: [p0.hand ?? [], p1.hand ?? []],
    libraries: [p0.library ?? [], p1.library ?? []],
    graveyards: [p0.graveyard ?? [], p1.graveyard ?? []],
    battlefield: [
      ...(p0.battlefield ?? []).map((c) => ({ card: c, controller: 0 as const, summoningSick: false })),
      ...(p1.battlefield ?? []).map((c) => ({ card: c, controller: 1 as const, summoningSick: false })),
    ],
  }).state;
}

function step(state: GameState, action: Action): GameState {
  return reduce(state, action).state;
}

describe('wave17b kernel mechanics', () => {
  it('replicates Train of Thought without pausing and draws 1 + N cards', () => {
    const start = startState({
      seed: 1,
      active: 0,
      step: 'precombatMain',
      players: [
        {
          hand: [TRAIN_OF_THOUGHT],
          library: [ISLAND, ISLAND, ISLAND, ISLAND],
          battlefield: [ISLAND, ISLAND, ISLAND, ISLAND, ISLAND, ISLAND],
        },
        { hand: [], library: [MOUNTAIN, MOUNTAIN] },
      ],
    });
    const trainOid = findCardOid(start, 0, 'hand', 'Train of Thought');
    let state = step(start, {
      type: 'castSpell',
      player: 0,
      oid: trainOid,
      targets: [null],
      replicate: 2,
    });
    expect(state.stack).toHaveLength(2); // original spell + replicate trigger
    const handBefore = state.players[0].hand.length;
    state = passUntilPriority(state);
    expect(state.players[0].hand).toHaveLength(handBefore + 3);
  });

  it('replicates Pyromatics with chosen new targets and deals 3 total damage', () => {
    const start = startState({
      seed: 2,
      active: 0,
      step: 'precombatMain',
      players: [
        {
          hand: [PYROMATICS],
          library: [MOUNTAIN],
          battlefield: [MOUNTAIN, MOUNTAIN, MOUNTAIN, MOUNTAIN, MOUNTAIN, MOUNTAIN],
        },
        { hand: [], library: [ISLAND], battlefield: [BEAR_2] },
      ],
    });
    const pyroOid = findCardOid(start, 0, 'hand', 'Pyromatics');
    const oppBear = findCardOid(start, 1, 'battlefield', 'Two Bear');
    let state = step(start, {
      type: 'castSpell',
      player: 0,
      oid: pyroOid,
      targets: [{ kind: 'player', player: 1 }],
      replicate: 2,
    });
    // Resolve replicate trigger: pass both players
    state = passUntilPriority(state, (s) => s.turn.awaiting === 'spellTargets');
    expect(state.turn.awaiting).toBe('spellTargets');
    state = step(state, {
      type: 'chooseSpellTargets',
      player: 0,
      oid: pyroOid,
      targets: [{ kind: 'permanent', oid: oppBear }],
    });
    expect(state.turn.awaiting).toBe('spellTargets');
    state = step(state, {
      type: 'chooseSpellTargets',
      player: 0,
      oid: pyroOid,
      targets: [{ kind: 'player', player: 1 }],
    });
    state = passUntilPriority(state);
    expect(state.players[1].life).toBe(18);
    expect(obj(state, oppBear)?.damage).toBe(1);
  });

  it('replicates Gigadrowse to tap multiple permanents and rejects replicate on non-replicate spells', () => {
    const start = startState({
      seed: 3,
      active: 0,
      step: 'precombatMain',
      players: [
        { hand: [GIGADROWSE, BOLT], library: [ISLAND], battlefield: [ISLAND, ISLAND, MOUNTAIN] },
        { hand: [], library: [MOUNTAIN], battlefield: [BEAR_1, BEAR_2] },
      ],
    });
    const boltOid = findCardOid(start, 0, 'hand', 'Spark Bolt');
    expect(() =>
      step(start, {
        type: 'castSpell',
        player: 0,
        oid: boltOid,
        targets: [{ kind: 'player', player: 1 }],
        replicate: 1,
      }),
    ).toThrow();
    const gigaOid = findCardOid(start, 0, 'hand', 'Gigadrowse');
    const b1 = findCardOid(start, 1, 'battlefield', 'One Bear');
    const b2 = findCardOid(start, 1, 'battlefield', 'Two Bear');
    let state = step(start, {
      type: 'castSpell',
      player: 0,
      oid: gigaOid,
      targets: [{ kind: 'permanent', oid: b1 }],
      replicate: 1,
    });
    state = passUntilPriority(state, (s) => s.turn.awaiting === 'spellTargets');
    state = step(state, {
      type: 'chooseSpellTargets',
      player: 0,
      oid: gigaOid,
      targets: [{ kind: 'permanent', oid: b2 }],
    });
    state = passUntilPriority(state);
    expect(obj(state, b1)?.tapped).toBe(true);
    expect(obj(state, b2)?.tapped).toBe(true);
  });

  it('Djinn Illuminatus grants replicate equal to mana cost including X on Repeal', () => {
    const start = startState({
      seed: 4,
      active: 0,
      step: 'precombatMain',
      players: [
        {
          hand: [REPEAL],
          library: [ISLAND, ISLAND, ISLAND],
          battlefield: [DJINN_ILLUMINATUS, ISLAND, ISLAND, ISLAND, ISLAND, ISLAND, ISLAND],
        },
        { hand: [], library: [ISLAND], battlefield: [BEAR_1, BEAR_2, BEAR_3] },
      ],
    });
    const repealOid = findCardOid(start, 0, 'hand', 'Repeal');
    const b1 = findCardOid(start, 1, 'battlefield', 'One Bear');
    const b2 = findCardOid(start, 1, 'battlefield', 'Two Bear');
    const b3 = findCardOid(start, 1, 'battlefield', 'Three Bear');
    // MV check: X=2 only allows MV 2
    expect(() =>
      step(start, {
        type: 'castSpell',
        player: 0,
        oid: repealOid,
        x: 2,
        targets: [{ kind: 'permanent', oid: b1 }, null],
      }),
    ).toThrow();
    expect(() =>
      step(start, {
        type: 'castSpell',
        player: 0,
        oid: repealOid,
        x: 2,
        targets: [{ kind: 'permanent', oid: b3 }, null],
      }),
    ).toThrow();
    let state = step(start, {
      type: 'castSpell',
      player: 0,
      oid: repealOid,
      x: 2,
      targets: [{ kind: 'permanent', oid: b2 }, null],
      replicate: 1,
    });
    // Pass trigger resolution; copy resolves then original resolves
    state = passUntilPriority(state, (s) => s.turn.awaiting === 'spellTargets');
    state = step(state, {
      type: 'chooseSpellTargets',
      player: 0,
      oid: repealOid,
      targets: [{ kind: 'permanent', oid: b2 }, null],
    });
    state = passUntilPriority(state);
    expect(obj(state, b2)?.zone).toBe('hand');
    // Only the copy that resolved while target was still legal drew a card (original fizzled per CR 608.2b)
    expect(state.players[0].hand).toHaveLength(1);
  });

  it('Izzet Guildmage copies controlled instant/sorcery spells with MV <= 2 and refuses MV 3', () => {
    const start = startState({
      seed: 5,
      active: 0,
      step: 'precombatMain',
      players: [
        {
          hand: [BOLT, SHOCK_SORCERY, BIG_SPELL],
          library: [ISLAND],
          battlefield: [IZZET_GUILDMAGE, MOUNTAIN, MOUNTAIN, MOUNTAIN, MOUNTAIN, ISLAND, ISLAND],
        },
        { hand: [], library: [ISLAND] },
      ],
    });
    const boltOid = findCardOid(start, 0, 'hand', 'Spark Bolt');
    const gmOid = findCardOid(start, 0, 'battlefield', 'Izzet Guildmage');
    let state = step(start, {
      type: 'castSpell',
      player: 0,
      oid: boltOid,
      targets: [{ kind: 'player', player: 1 }],
    });
    state = step(state, {
      type: 'activateAbility',
      player: 0,
      oid: gmOid,
      abilityIndex: 0,
      targets: [{ kind: 'spell', oid: boltOid }],
      sacrifices: [],
    });
    state = passUntilPriority(state, (s) => s.turn.awaiting === 'spellTargets');
    state = step(state, {
      type: 'chooseSpellTargets',
      player: 0,
      oid: boltOid,
      targets: [{ kind: 'player', player: 1 }],
    });
    state = passUntilPriority(state);
    expect(state.players[1].life).toBe(14);

    // Big Spell (MV 3) cannot be copied by Izzet Guildmage
    const bigOid = findCardOid(start, 0, 'hand', 'Big Spark');
    const withBig = step(start, {
      type: 'castSpell',
      player: 0,
      oid: bigOid,
      targets: [{ kind: 'player', player: 1 }],
    });
    expect(() =>
      step(withBig, {
        type: 'activateAbility',
        player: 0,
        oid: gmOid,
        abilityIndex: 0,
        targets: [{ kind: 'spell', oid: bigOid }],
        sacrifices: [],
      }),
    ).toThrow();
  });

  it('Snapcaster Mage grants flashback equal to mana cost until end of turn and exiles on resolution', () => {
    const start = startState({
      seed: 6,
      active: 0,
      step: 'precombatMain',
      players: [
        {
          hand: [SNAPCASTER_MAGE],
          graveyard: [BOLT],
          library: [ISLAND],
          battlefield: [ISLAND, ISLAND, MOUNTAIN],
        },
        { hand: [], library: [ISLAND] },
      ],
    });
    const snapOid = findCardOid(start, 0, 'hand', 'Snapcaster Mage');
    const boltOid = findCardOid(start, 0, 'graveyard', 'Spark Bolt');
    let state = step(start, { type: 'castSpell', player: 0, oid: snapOid, targets: [] });
    state = passUntilPriority(state, (s) => s.turn.awaiting === 'triggerTargets');
    const snapDec = pendingDecision(state);
    expect(snapDec?.kind).toBe('triggerTargets');
    const snapOpt =
      snapDec?.kind === 'triggerTargets'
        ? snapDec.options.find(
            (o) =>
              o.type === 'chooseTriggerTargets' &&
              o.targets[0]?.kind === 'card' &&
              o.targets[0].oid === boltOid,
          )
        : undefined;
    expect(snapOpt).toBeDefined();
    state = step(state, snapOpt!);
    state = passUntilPriority(state);
    expect(obj(state, boltOid)?.flashbackGrant).toEqual({
      turn: state.turn.number,
      cost: BOLT.manaCost,
    });
    state = step(state, {
      type: 'castSpell',
      player: 0,
      oid: boltOid,
      castingCost: 'grantedFlashback',
      targets: [{ kind: 'player', player: 1 }],
    });
    state = passUntilPriority(state);
    expect(state.players[1].life).toBe(17);
    expect(obj(state, boltOid)?.zone).toBe('exile');
  });

  it('Past in Flames snapshots graveyard cards at resolution and offers both flashback costs on Desperate Ravings', () => {
    const start = startState({
      seed: 7,
      active: 0,
      step: 'precombatMain',
      players: [
        {
          hand: [PAST_IN_FLAMES, BOLT],
          graveyard: [DESPERATE_RAVINGS],
          library: [ISLAND, ISLAND, ISLAND],
          battlefield: [MOUNTAIN, MOUNTAIN, MOUNTAIN, MOUNTAIN, MOUNTAIN, ISLAND, ISLAND],
        },
        { hand: [], library: [ISLAND] },
      ],
    });
    const pastOid = findCardOid(start, 0, 'hand', 'Past in Flames');
    const ravingsOid = findCardOid(start, 0, 'graveyard', 'Desperate Ravings');
    const boltOid = findCardOid(start, 0, 'hand', 'Spark Bolt');
    let state = step(start, { type: 'castSpell', player: 0, oid: pastOid, targets: [null] });
    state = passUntilPriority(state);
    // Desperate Ravings has BOTH printed flashback {2}{U} AND granted flashback {1}{R}
    const decision = pendingDecision(state);
    expect(decision?.kind).toBe('priority');
    if (decision?.kind === 'priority') {
      const ravingCasts = decision.options.filter(
        (a): a is Extract<Action, { type: 'castSpell' }> => a.type === 'castSpell' && a.oid === ravingsOid,
      );
      expect(ravingCasts.map((a) => a.castingCost).sort()).toEqual(['flashback', 'grantedFlashback']);
    }
    // CR 611.2c: Spark Bolt put into graveyard AFTER Past in Flames resolves does NOT gain flashback
    state = step(state, {
      type: 'castSpell',
      player: 0,
      oid: boltOid,
      targets: [{ kind: 'player', player: 1 }],
    });
    state = passUntilPriority(state);
    expect(obj(state, boltOid)?.zone).toBe('graveyard');
    expect(obj(state, boltOid)?.flashbackGrant).toBeUndefined();
  });

  it('offers an announced X for a granted-flashback spell whose additional cost exiles X cards from the graveyard', () => {
    const start = startState({
      seed: 21,
      active: 0,
      step: 'precombatMain',
      players: [
        {
          hand: [PAST_IN_FLAMES],
          graveyard: [HARVEST_PYRE, BOLT],
          library: [ISLAND, ISLAND],
          battlefield: [MOUNTAIN, MOUNTAIN, MOUNTAIN, MOUNTAIN, MOUNTAIN, ISLAND, ISLAND],
        },
        { hand: [], library: [ISLAND], battlefield: [BEAR_1] },
      ],
    });
    const pastOid = findCardOid(start, 0, 'hand', 'Past in Flames');
    const pyreOid = findCardOid(start, 0, 'graveyard', 'Harvest Pyre');
    let state = step(start, { type: 'castSpell', player: 0, oid: pastOid, targets: [null] });
    state = passUntilPriority(state);
    const decision = pendingDecision(state);
    expect(decision?.kind).toBe('priority');
    if (decision?.kind !== 'priority') return;
    const casts = decision.options.filter(
      (a): a is Extract<Action, { type: 'castSpell' }> =>
        a.type === 'castSpell' && a.oid === pyreOid && a.castingCost === 'grantedFlashback',
    );
    // Graveyard holds Harvest Pyre, Bolt and Past in Flames: X = 0..2, announced, each legal.
    expect([...new Set(casts.map((a) => a.x))].sort((a, b) => (a ?? 0) - (b ?? 0))).toEqual([0, 1, 2]);
    for (const cast of casts) expect(validateAction(state, cast)).toBeNull();
  });
  it('Burning Vengeance triggers on your own graveyard cast and not on casts from hand', () => {
    const start = startState({
      seed: 8,
      active: 0,
      step: 'precombatMain',
      players: [
        {
          hand: [BOLT],
          graveyard: [DESPERATE_RAVINGS],
          library: [ISLAND, ISLAND, ISLAND],
          battlefield: [BURNING_VENGEANCE, ISLAND, MOUNTAIN, MOUNTAIN, MOUNTAIN],
        },
        { hand: [], library: [ISLAND] },
      ],
    });
    // Cast from hand: no Burning Vengeance trigger
    const boltOid = findCardOid(start, 0, 'hand', 'Spark Bolt');
    let state = step(start, {
      type: 'castSpell',
      player: 0,
      oid: boltOid,
      targets: [{ kind: 'player', player: 1 }],
    });
    expect(state.turn.awaiting).toBeNull();
    state = passUntilPriority(state);
    expect(state.players[1].life).toBe(17);

    const handBeforeRavings = state.players[0].hand.length;
    // Cast Desperate Ravings via flashback from your graveyard: Burning Vengeance triggers!
    const ravingsOid = findCardOid(start, 0, 'graveyard', 'Desperate Ravings');
    state = step(state, {
      type: 'castSpell',
      player: 0,
      oid: ravingsOid,
      castingCost: 'flashback',
      targets: [null, null],
    });
    expect(state.turn.awaiting).toBe('triggerTargets');
    const bvDec = pendingDecision(state);
    const bvOpt =
      bvDec?.kind === 'triggerTargets'
        ? bvDec.options.find(
            (o) =>
              o.type === 'chooseTriggerTargets' &&
              o.targets[0]?.kind === 'player' &&
              o.targets[0].player === 1,
          )
        : undefined;
    expect(bvOpt).toBeDefined();
    state = step(state, bvOpt!);
    state = passUntilPriority(state);
    expect(state.players[1].life).toBe(15);
    expect(obj(state, ravingsOid)?.zone).toBe('exile');
    // Drew 2 cards then randomly discarded 1 => +1 net card in hand
    expect(state.players[0].hand).toHaveLength(handBeforeRavings + 1);
  });

  it('Civilized Scholar untaps and transforms on creature discard, and Homicidal Brute transforms back if it did not attack', () => {
    const start = startState({
      seed: 9,
      active: 0,
      step: 'precombatMain',
      players: [
        {
          hand: [ISLAND],
          library: [BEAR_1, ISLAND],
          battlefield: [CIVILIZED_SCHOLAR],
        },
        { hand: [], library: [ISLAND] },
      ],
    });
    const scholarOid = findCardOid(start, 0, 'battlefield', 'Civilized Scholar');
    let state = step(start, {
      type: 'activateAbility',
      player: 0,
      oid: scholarOid,
      abilityIndex: 0,
      targets: [null, null, null],
      sacrifices: [],
    });
    state = passUntilPriority(state, (s) => s.turn.awaiting === 'handDiscard');
    const bearInHand = findCardOid(state, 0, 'hand', 'One Bear');
    const discardDec = pendingDecision(state);
    const discardOpt =
      discardDec?.kind === 'handDiscard'
        ? discardDec.options.find((o) => o.type === 'chooseDiscards' && o.oids.includes(bearInHand))
        : undefined;
    expect(discardOpt).toBeDefined();
    state = step(state, discardOpt!);
    state = passUntilPriority(state);
    expect(obj(state, scholarOid)?.tapped).toBe(false);
    expect(obj(state, scholarOid)?.faceCard?.name).toBe('Homicidal Brute');

    // End step without attacking -> taps and transforms back to Civilized Scholar
    state = advanceToOwnEndStep(state);
    state = passUntilPriority(state, (s) => s.turn.awaiting === 'handDiscard');
    if (state.turn.awaiting === 'handDiscard') {
      const d = pendingDecision(state);
      expect(d?.kind).toBe('handDiscard');
      if (d?.kind === 'handDiscard') state = step(state, d.options[0]!);
    }
    state = passUntilPriority(state);
    expect(obj(state, scholarOid)?.tapped).toBe(true);
    expect(obj(state, scholarOid)?.faceCard).toBeUndefined();
  });

  it('Homicidal Brute does not transform back on end step if it attacked this turn', () => {
    const start = startState({
      seed: 10,
      active: 0,
      step: 'precombatMain',
      players: [
        {
          hand: [],
          library: [BEAR_1, ISLAND],
          battlefield: [CIVILIZED_SCHOLAR],
        },
        { hand: [], library: [ISLAND] },
      ],
    });
    const scholarOid = findCardOid(start, 0, 'battlefield', 'Civilized Scholar');
    let state = step(start, {
      type: 'activateAbility',
      player: 0,
      oid: scholarOid,
      abilityIndex: 0,
      targets: [null, null, null],
      sacrifices: [],
    });
    // Discard the creature card (One Bear) -> untaps and transforms!
    state = passUntilPriority(state, (s) => s.turn.awaiting === 'handDiscard');
    if (state.turn.awaiting === 'handDiscard') {
      const bearInHand = findCardOid(state, 0, 'hand', 'One Bear');
      const d = pendingDecision(state);
      const opt =
        d?.kind === 'handDiscard'
          ? d.options.find((o) => o.type === 'chooseDiscards' && o.oids.includes(bearInHand))
          : undefined;
      expect(opt).toBeDefined();
      state = step(state, opt!);
    }
    state = passUntilPriority(state);
    expect(obj(state, scholarOid)?.faceCard?.name).toBe('Homicidal Brute');
    expect(obj(state, scholarOid)?.tapped).toBe(false);

    // Advance to declareAttackers and attack with Homicidal Brute
    while (state.result === null) {
      const dec = pendingDecision(state);
      if (dec?.kind === 'declareAttackers') break;
      state = step(state, { type: 'passPriority', player: state.turn.priority! });
    }
    const atkDec = pendingDecision(state);
    expect(atkDec?.kind).toBe('declareAttackers');
    const atkOpt =
      atkDec?.kind === 'declareAttackers'
        ? atkDec.options.find(
            (o) => o.type === 'declareAttackers' && o.attackers.some((a) => a.oid === scholarOid),
          )
        : undefined;
    expect(atkOpt).toBeDefined();
    state = step(state, atkOpt!);
    state = advanceToOwnEndStep(state);
    state = passUntilPriority(state);
    expect(obj(state, scholarOid)?.faceCard?.name).toBe('Homicidal Brute');
    expect(state.players[1].life).toBe(15);
  });

  it('Civilized Scholar stays tapped and untransformed when discarding a noncreature card', () => {
    const start = startState({
      seed: 11,
      active: 0,
      step: 'precombatMain',
      players: [
        {
          hand: [],
          library: [ISLAND, ISLAND],
          battlefield: [CIVILIZED_SCHOLAR],
        },
        { hand: [], library: [ISLAND] },
      ],
    });
    const scholarOid = findCardOid(start, 0, 'battlefield', 'Civilized Scholar');
    let state = step(start, {
      type: 'activateAbility',
      player: 0,
      oid: scholarOid,
      abilityIndex: 0,
      targets: [null, null, null],
      sacrifices: [],
    });
    state = passUntilPriority(state, (s) => s.turn.awaiting === 'handDiscard');
    if (state.turn.awaiting === 'handDiscard') {
      const d = pendingDecision(state);
      expect(d?.kind).toBe('handDiscard');
      if (d?.kind === 'handDiscard') state = step(state, d.options[0]!);
    }
    state = passUntilPriority(state);
    expect(obj(state, scholarOid)?.tapped).toBe(true);
    expect(obj(state, scholarOid)?.faceCard).toBeUndefined();
  });
});
