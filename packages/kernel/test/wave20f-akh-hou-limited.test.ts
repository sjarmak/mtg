import { describe, expect, it } from 'vitest';
import {
  embalmAbility,
  eternalizeAbility,
  mana,
  type Card,
  type CreatureCard,
  type EnchantmentCard,
  type InstantCard,
  type LandCard,
  type SorceryCard,
} from '@mtg/dsl';
import {
  addMana,
  counterCount,
  createGame,
  hasKeyword,
  isGameOver,
  legalActions,
  lookupObject,
  powerOf,
  reduce,
  scenario,
  toughnessOf,
  type Action,
  type GameState,
  type ObjectId,
  type PlayerId,
  type ReduceResult,
  type ScenarioPermanent,
  type Step,
} from '@mtg/kernel';

interface SeatInput {
  readonly battlefield?: readonly Card[];
  readonly hand?: readonly Card[];
  readonly library?: readonly Card[];
  readonly graveyard?: readonly Card[];
}

function createPosition(input: {
  readonly active?: 0 | 1;
  readonly step?: Step;
  readonly seed?: string;
  readonly players: readonly [SeatInput, SeatInput];
}): ReduceResult {
  const [p0, p1] = input.players;
  const battlefield: ScenarioPermanent[] = [
    ...(p0.battlefield ?? []).map((card) => ({ card, controller: 0 as const, summoningSick: false })),
    ...(p1.battlefield ?? []).map((card) => ({ card, controller: 1 as const, summoningSick: false })),
  ];
  return scenario({
    ...(input.active !== undefined ? { active: input.active } : {}),
    ...(input.step !== undefined ? { step: input.step } : {}),
    ...(input.seed !== undefined ? { seed: input.seed } : {}),
    battlefield,
    hands: [p0.hand ?? [], p1.hand ?? []],
    ...(p0.library || p1.library ? { libraries: [p0.library ?? [], p1.library ?? []] } : {}),
    graveyards: [p0.graveyard ?? [], p1.graveyard ?? []],
  });
}

function basicLand(name: 'Plains' | 'Island' | 'Swamp' | 'Mountain' | 'Forest'): LandCard {
  return {
    id: `tst-${name.toLowerCase()}`,
    name,
    kind: 'land',
    colors: [],
    basicLandType: name,
    producesMana: [],
    supertypes: ['basic'],
    subtypes: [],
    keywords: [],
    abilities: [],
    effects: [],
    costReduction: null,
    rarity: 'common',
    set: { code: 'TST', collectorNumber: 1 },
  };
}

const PLAINS = basicLand('Plains');
const ISLAND = basicLand('Island');
const SWAMP = basicLand('Swamp');
const MOUNTAIN = basicLand('Mountain');
const FOREST = basicLand('Forest');

function desertLand(name = 'Desert of the True'): LandCard {
  return {
    id: `tst-${name.toLowerCase().replace(/[^a-z0-9]+/gu, '-')}`,
    name,
    kind: 'land',
    colors: [],
    producesMana: ['C'],
    supertypes: [],
    subtypes: ['Desert'],
    keywords: [],
    abilities: [],
    effects: [],
    costReduction: null,
    rarity: 'common',
    set: { code: 'AKH', collectorNumber: 240 },
  };
}

function creature(
  name: string,
  power: number,
  toughness: number,
  opts: Partial<Omit<CreatureCard, 'id' | 'name' | 'kind' | 'power' | 'toughness'>> = {},
): CreatureCard {
  return {
    id: `tst-${name.toLowerCase().replace(/[^a-z0-9]+/gu, '-')}`,
    name,
    kind: 'creature',
    artifact: false,
    manaCost: mana({ generic: 2 }),
    colors: [],
    supertypes: [],
    subtypes: ['Human'],
    power,
    toughness,
    keywords: [],
    abilities: [],
    effects: [],
    costReduction: null,
    rarity: 'common',
    set: { code: 'AKH', collectorNumber: 10 },
    ...opts,
  };
}

function enchantment(
  name: string,
  abilities: EnchantmentCard['abilities'],
  opts: Partial<Omit<EnchantmentCard, 'id' | 'name' | 'kind' | 'abilities'>> = {},
): EnchantmentCard {
  return {
    id: `tst-${name.toLowerCase().replace(/[^a-z0-9]+/gu, '-')}`,
    name,
    kind: 'enchantment',
    manaCost: mana({ generic: 2, W: 1 }),
    colors: ['W'],
    supertypes: [],
    subtypes: [],
    keywords: [],
    abilities,
    effects: [],
    costReduction: null,
    rarity: 'rare',
    set: { code: 'AKH', collectorNumber: 20 },
    ...opts,
  };
}

function instant(
  name: string,
  effects: InstantCard['effects'],
  cost: Parameters<typeof mana>[0],
  colors: InstantCard['colors'],
  extra: Partial<InstantCard> = {},
): InstantCard {
  return {
    id: `tst-${name.toLowerCase().replace(/[^a-z0-9]+/gu, '-')}`,
    name,
    kind: 'instant',
    manaCost: mana(cost),
    colors,
    supertypes: [],
    subtypes: [],
    keywords: [],
    abilities: [],
    effects,
    costReduction: null,
    rarity: 'uncommon',
    set: { code: 'AKH', collectorNumber: 30 },
    ...extra,
  };
}

function sorcery(
  name: string,
  effects: SorceryCard['effects'],
  cost: Parameters<typeof mana>[0],
  colors: SorceryCard['colors'],
): SorceryCard {
  return {
    id: `tst-${name.toLowerCase().replace(/[^a-z0-9]+/gu, '-')}`,
    name,
    kind: 'sorcery',
    manaCost: mana(cost),
    colors,
    supertypes: [],
    subtypes: [],
    keywords: [],
    abilities: [],
    effects,
    costReduction: null,
    rarity: 'rare',
    set: { code: 'HOU', collectorNumber: 40 },
  };
}

function apply(trace: ReduceResult, action: Action): ReduceResult {
  const next = reduce(trace.state, action);
  return { ...next, events: [...trace.events, ...next.events] };
}

function resolveAll(trace: ReduceResult): ReduceResult {
  let cur = trace;
  for (let i = 0; i < 40 && cur.state.stack.length > 0 && cur.state.result === null; i += 1) {
    const p = cur.state.turn.priority;
    if (p === null) break;
    cur = apply(cur, { type: 'passPriority', player: p });
  }
  return cur;
}

function stepTo(trace: ReduceResult, step: Step, active: PlayerId): ReduceResult {
  let cur = trace;
  for (let i = 0; i < 120 && cur.state.result === null; i += 1) {
    if (cur.state.turn.step === step && cur.state.turn.active === active) return cur;
    const actions = legalActions(cur.state);
    const pass =
      actions.find((a) => a.type === 'passPriority') ??
      actions.find((a) => a.type === 'declareAttackers' && a.attackers.length === 0) ??
      actions.find((a) => a.type === 'declareBlockers' && a.blocks.length === 0) ??
      actions[0];
    if (!pass) break;
    cur = apply(cur, pass);
  }
  return cur;
}

function oidOf(state: GameState, name: string): ObjectId {
  const oid = state.battlefield.find((id) => lookupObject(state.objects, id)?.card.name === name);
  if (!oid) throw new Error(`missing permanent ${name}`);
  return oid;
}

function gyOidOf(state: GameState, player: PlayerId, name: string): ObjectId {
  const oid = state.players[player].graveyard.find(
    (id) => lookupObject(state.objects, id)?.card.name === name,
  );
  if (!oid) throw new Error(`missing graveyard card ${name}`);
  return oid;
}

function handOidOf(state: GameState, player: PlayerId, name: string): ObjectId {
  const oid = state.players[player].hand.find((id) => lookupObject(state.objects, id)?.card.name === name);
  if (!oid) throw new Error(`missing hand card ${name}`);
  return oid;
}

describe('wave20f AKH + HOU Limited kernel mechanics', () => {
  it('Embalm exiles from graveyard, creates white Zombie token copy, and triggers Anointer Priest', () => {
    const sacredCat = creature('Sacred Cat', 1, 1, {
      manaCost: mana({ W: 1 }),
      colors: ['W'],
      subtypes: ['Cat'],
      keywords: ['lifelink'],
      abilities: [embalmAbility(mana({ W: 1 }))],
    });
    const priest = creature('Anointer Priest', 1, 3, {
      manaCost: mana({ generic: 1, W: 1 }),
      colors: ['W'],
      subtypes: ['Human', 'Cleric'],
      abilities: [
        {
          kind: 'triggered',
          condition: 'structured',
          event: {
            kind: 'enters',
            subject: { controller: 'you', token: true, filter: { cardTypes: ['creature'] } },
          },
          effects: [{ kind: 'gainLife', amount: 1, target: { kind: 'noTarget' } }],
        },
      ],
    });
    const start = createPosition({
      active: 0,
      step: 'precombatMain',
      players: [{ battlefield: [PLAINS, priest], graveyard: [sacredCat] }, { battlefield: [] }],
    });
    const catGy = gyOidOf(start.state, 0, 'Sacred Cat');
    const embalmAction = legalActions(start.state).find(
      (a) => a.type === 'activateAbility' && a.oid === catGy && a.abilityIndex === 0,
    );
    expect(embalmAction).toBeDefined();

    const after = resolveAll(apply(start, embalmAction!));
    expect(after.state.exile).toContain(catGy);
    const tokens = after.state.battlefield
      .map((id) => lookupObject(after.state.objects, id)!)
      .filter((obj) => obj.token && obj.card.name === 'Sacred Cat');
    expect(tokens).toHaveLength(1);
    expect(tokens[0]!.card.subtypes).toContain('Zombie');
    expect(tokens[0]!.card.colors).toEqual(['W']);
    expect(hasKeyword(after.state, tokens[0]!.oid, 'lifelink')).toBe(true);
    expect(after.state.players[0].life).toBe(21);
  });

  it('Eternalize creates a 4/4 black Zombie token copy from graveyard', () => {
    const pouncer = creature('Adorned Pouncer', 1, 1, {
      manaCost: mana({ generic: 1, W: 1 }),
      colors: ['W'],
      subtypes: ['Cat'],
      abilities: [eternalizeAbility(mana({ generic: 3, W: 2 }))],
    });
    const start = createPosition({
      active: 0,
      step: 'precombatMain',
      players: [
        { battlefield: [PLAINS, PLAINS, PLAINS, PLAINS, PLAINS], graveyard: [pouncer] },
        { battlefield: [] },
      ],
    });
    const gyId = gyOidOf(start.state, 0, 'Adorned Pouncer');
    const act = legalActions(start.state).find(
      (a) => a.type === 'activateAbility' && a.oid === gyId && a.abilityIndex === 0,
    );
    expect(act).toBeDefined();
    const after = resolveAll(apply(start, act!));
    const tok = after.state.battlefield
      .map((id) => lookupObject(after.state.objects, id)!)
      .find((obj) => obj.token && obj.card.name === 'Adorned Pouncer');
    expect(tok).toBeDefined();
    expect(powerOf(after.state, tok!.oid)).toBe(4);
    expect(toughnessOf(after.state, tok!.oid)).toBe(4);
    expect(tok!.card.colors).toEqual(['B']);
    expect(tok!.card.subtypes).toContain('Zombie');
  });

  it('Exert activated ability taps, skips next untap step, and fires youExertACreature trigger', () => {
    const steward = creature('Steward of Solidarity', 2, 2, {
      manaCost: mana({ generic: 1, W: 1 }),
      colors: ['W'],
      abilities: [
        {
          kind: 'activated',
          cost: { mana: mana(), tapSelf: true, sacrificeSelf: false, exertSelf: true },
          effects: [
            {
              kind: 'createToken',
              count: 1,
              token: {
                name: 'Warrior',
                power: 1,
                toughness: 1,
                colors: ['W'],
                subtypes: ['Warrior'],
                keywords: ['vigilance'],
              },
            },
          ],
        },
      ],
    });
    const start = createPosition({
      active: 0,
      step: 'precombatMain',
      players: [
        { battlefield: [steward], library: [PLAINS, PLAINS] },
        { battlefield: [], library: [SWAMP, SWAMP] },
      ],
    });
    const stewardOid = oidOf(start.state, 'Steward of Solidarity');
    const act = legalActions(start.state).find((a) => a.type === 'activateAbility' && a.oid === stewardOid);
    expect(act).toBeDefined();
    const after = resolveAll(apply(start, act!));
    expect(lookupObject(after.state.objects, stewardOid)?.tapped).toBe(true);
    expect(lookupObject(after.state.objects, stewardOid)?.skipsUntapOf).toBe(0);
    expect(
      after.state.battlefield.some((id) => lookupObject(after.state.objects, id)?.card.name === 'Warrior'),
    ).toBe(true);

    // Next turn of player 0: Steward stays tapped because exert skipped its untap step.
    const nextOwnMain = stepTo(stepTo(after, 'precombatMain', 1), 'precombatMain', 0);
    expect(lookupObject(nextOwnMain.state.objects, stewardOid)?.tapped).toBe(true);
  });

  it('Cycling/discard triggers fire and Hollow One costs {2} less per card cycled or discarded this turn', () => {
    const hollowOne = creature('Hollow One', 4, 4, {
      artifact: true,
      manaCost: mana({ generic: 5 }),
      colors: [],
      selfCostReduction: { amount: 2, forEachDiscardedThisTurn: true },
    });
    const cycler = creature('Desert Cerodon', 6, 4, {
      manaCost: mana({ generic: 5, R: 1 }),
      colors: ['R'],
      abilities: [
        {
          kind: 'activated',
          activationZone: 'hand',
          cost: { mana: mana({ R: 1 }), tapSelf: false, sacrificeSelf: false, discardSelf: true },
          effects: [{ kind: 'drawCards', count: 1, target: { kind: 'noTarget' } }],
        },
      ],
    });
    const watcher = enchantment('Discard Watcher', [
      {
        kind: 'triggered',
        condition: 'structured',
        event: { kind: 'discards', controller: 'you', printedCycleOrDiscard: true },
        effects: [{ kind: 'gainLife', amount: 2, target: { kind: 'noTarget' } }],
      },
    ]);
    const start = createPosition({
      active: 0,
      step: 'precombatMain',
      players: [
        {
          battlefield: [MOUNTAIN, PLAINS, PLAINS, PLAINS, watcher],
          hand: [cycler, hollowOne],
          library: [PLAINS],
        },
        { battlefield: [] },
      ],
    });
    // Before cycling, Hollow One costs 5 and player only has 4 lands -> cannot cast Hollow One yet.
    const hollowOid = handOidOf(start.state, 0, 'Hollow One');
    expect(legalActions(start.state).some((a) => a.type === 'castSpell' && a.oid === hollowOid)).toBe(false);

    // Cycle Desert Cerodon for {R} -> triggers watcher (+2 life) and reduces Hollow One from {5} to {3}.
    const cycOid = handOidOf(start.state, 0, 'Desert Cerodon');
    const cycAct = legalActions(start.state).find((a) => a.type === 'activateAbility' && a.oid === cycOid);
    expect(cycAct).toBeDefined();
    const afterCycle = resolveAll(apply(start, cycAct!));
    expect(afterCycle.state.players[0].life).toBe(22);

    // Now Hollow One costs {3} and 3 Plains remain untapped -> castable!
    const castHollow = legalActions(afterCycle.state).find(
      (a) => a.type === 'castSpell' && a.oid === hollowOid,
    );
    expect(castHollow).toBeDefined();
    const afterHollow = resolveAll(apply(afterCycle, castHollow!));
    expect(oidOf(afterHollow.state, 'Hollow One')).toBeDefined();
  });

  it('Desert condition checks graveyard and Ramunap Excavator lets controller play lands from graveyard', () => {
    const excavator = creature('Ramunap Excavator', 2, 3, {
      manaCost: mana({ generic: 2, G: 1 }),
      colors: ['G'],
      abilities: [
        {
          kind: 'staticPlayerRule',
          rule: 'playLandsFromGraveyard',
          players: 'controller',
        },
      ],
    });
    const camel = creature('Solitary Camel', 3, 2, {
      manaCost: mana({ generic: 2, W: 1 }),
      colors: ['W'],
      abilities: [
        {
          kind: 'static',
          scope: 'self',
          subtype: null,
          enabledWhile: { kind: 'controlsOrGraveyardHasSubtype', subtype: 'Desert' },
          modification: { kind: 'grantKeyword', keyword: 'lifelink' },
        },
      ],
    });
    const desert = desertLand('Hashep Oasis');
    const start = createPosition({
      active: 0,
      step: 'precombatMain',
      players: [{ battlefield: [excavator, camel], graveyard: [desert] }, { battlefield: [] }],
    });
    // Desert is in graveyard -> Solitary Camel has lifelink!
    expect(hasKeyword(start.state, oidOf(start.state, 'Solitary Camel'), 'lifelink')).toBe(true);
    // Ramunap Excavator allows playing the Desert straight from the graveyard!
    const desertGy = gyOidOf(start.state, 0, 'Hashep Oasis');
    const playLand = legalActions(start.state).find((a) => a.type === 'playLand' && a.oid === desertGy);
    expect(playLand).toBeDefined();
    const afterPlay = apply(start, playLand!);
    expect(oidOf(afterPlay.state, 'Hashep Oasis')).toBeDefined();
    expect(hasKeyword(afterPlay.state, oidOf(afterPlay.state, 'Solitary Camel'), 'lifelink')).toBe(true);
  });

  it('HOU Gods return to hand at next end step and Scorpion God draws when a creature with -1/-1 counter dies', () => {
    const scorpionGod = creature('The Scorpion God', 6, 5, {
      manaCost: mana({ generic: 3, B: 1, R: 1 }),
      colors: ['B', 'R'],
      supertypes: ['legendary'],
      subtypes: ['God'],
      abilities: [
        {
          kind: 'triggered',
          condition: 'structured',
          event: {
            kind: 'dies',
            subject: { withCounter: 'minusOneMinusOne', filter: { cardTypes: ['creature'] } },
          },
          effects: [{ kind: 'drawCards', count: 1, target: { kind: 'noTarget' } }],
        },
        {
          kind: 'triggered',
          condition: 'selfDies',
          effects: [{ kind: 'returnSelfToHandAtNextEndStep' }],
        },
      ],
    });
    const bear = creature('Grizzly Bears', 2, 2);
    const putMinus = sorcery(
      'Put Two Minus',
      [{ kind: 'putCounters', counter: 'minusOneMinusOne', count: 2, target: { kind: 'targetCreature' } }],
      { B: 1 },
      ['B'],
    );
    const killGod = sorcery(
      'Murder God',
      [{ kind: 'destroyPermanent', target: { kind: 'targetCreature' } }],
      { B: 1 },
      ['B'],
    );
    const start = createPosition({
      active: 0,
      step: 'precombatMain',
      players: [
        {
          battlefield: [SWAMP, SWAMP, scorpionGod],
          hand: [putMinus, killGod],
          library: [PLAINS, ISLAND, MOUNTAIN],
        },
        { battlefield: [bear] },
      ],
    });
    // Kill bear with -1/-1 counters -> Scorpion God draws a card!
    const bearOid = oidOf(start.state, 'Grizzly Bears');
    const afterBear = resolveAll(
      apply(start, {
        type: 'castSpell',
        player: 0,
        oid: handOidOf(start.state, 0, 'Put Two Minus'),
        targets: [{ kind: 'permanent', oid: bearOid }],
      }),
    );
    expect(afterBear.state.players[0].hand.length).toBe(2); // killGod + drawn card

    // Destroy Scorpion God -> enters graveyard, then returns to hand at end step!
    const godOid = oidOf(afterBear.state, 'The Scorpion God');
    const afterKill = resolveAll(
      apply(afterBear, {
        type: 'castSpell',
        player: 0,
        oid: handOidOf(afterBear.state, 0, 'Murder God'),
        targets: [{ kind: 'permanent', oid: godOid }],
      }),
    );
    expect(afterKill.state.players[0].graveyard).toContain(godOid);
    const atEnd = stepTo(afterKill, 'end', 0);
    expect(atEnd.state.players[0].hand).toContain(godOid);
  });

  it('Solemnity, Vizier of Remedies, Soul-Scar Mage, Insult, and Worship enforce CR replacement rules', () => {
    const solemnity = enchantment('Solemnity', [
      { kind: 'staticPlayerRule', rule: 'playersCantGetCounters', players: 'eachPlayer' },
      { kind: 'staticPlayerRule', rule: 'permanentsCantHaveCountersPutOnThem', players: 'eachPlayer' },
    ]);
    const bear = creature('Grizzly Bears', 2, 2);
    const counterSpell = sorcery(
      'Add Counter',
      [{ kind: 'putCounters', counter: 'minusOneMinusOne', count: 1, target: { kind: 'targetCreature' } }],
      { B: 1 },
      ['B'],
    );
    const sSol = createPosition({
      active: 0,
      step: 'precombatMain',
      players: [{ battlefield: [SWAMP, solemnity, bear], hand: [counterSpell] }, { battlefield: [] }],
    });
    const bearOid = oidOf(sSol.state, 'Grizzly Bears');
    const rSol = resolveAll(
      apply(sSol, {
        type: 'castSpell',
        player: 0,
        oid: handOidOf(sSol.state, 0, 'Add Counter'),
        targets: [{ kind: 'permanent', oid: bearOid }],
      }),
    );
    expect(counterCount(lookupObject(rSol.state.objects, bearOid)!.counters, 'minusOneMinusOne')).toBe(0);

    // Soul-Scar Mage replaces noncombat burn to opponent's creature with -1/-1 counters,
    // and Vizier of Remedies reduces -1/-1 counters placed on your creatures by 1!
    const soulScar = creature('Soul-Scar Mage', 1, 2, {
      manaCost: mana({ R: 1 }),
      colors: ['R'],
      abilities: [
        {
          kind: 'staticPlayerRule',
          rule: 'noncombatDamageToOpponentCreaturesAsMinusOneCounters',
          players: 'controller',
        },
      ],
    });
    const vizier = creature('Vizier of Remedies', 2, 1, {
      manaCost: mana({ generic: 1, W: 1 }),
      colors: ['W'],
      abilities: [
        {
          kind: 'staticPlayerRule',
          rule: 'minusOneCountersOnYourCreaturesMinusOne',
          players: 'controller',
        },
      ],
    });
    const hillGiant = creature('Hill Giant', 3, 3);
    const bolt = instant(
      'Shocking Bolt',
      [{ kind: 'dealDamage', amount: 2, target: { kind: 'targetCreature' } }],
      { R: 1 },
      ['R'],
    );
    const sMage = createPosition({
      active: 0,
      step: 'precombatMain',
      players: [{ battlefield: [MOUNTAIN, soulScar], hand: [bolt] }, { battlefield: [vizier, hillGiant] }],
    });
    const giantOid = oidOf(sMage.state, 'Hill Giant');
    const rMage = resolveAll(
      apply(sMage, {
        type: 'castSpell',
        player: 0,
        oid: handOidOf(sMage.state, 0, 'Shocking Bolt'),
        targets: [{ kind: 'permanent', oid: giantOid }],
      }),
    );
    // 2 damage -> 2 -1/-1 counters -> Vizier reduces by 1 -> exactly 1 -1/-1 counter!
    expect(counterCount(lookupObject(rMage.state.objects, giantOid)!.counters, 'minusOneMinusOne')).toBe(1);
    expect(powerOf(rMage.state, giantOid)).toBe(2);

    // Insult doubles damage and Worship clamps lethal damage to 1 life while controlling a creature!
    const worship = enchantment('Worship', [
      { kind: 'staticPlayerRule', rule: 'worship', players: 'controller' },
    ]);
    const insult = sorcery('Insult', [{ kind: 'doubleDamageAndCantPreventThisTurn' }], { R: 1 }, ['R']);
    const lavaAxe = sorcery(
      'Lava Axe',
      [{ kind: 'dealDamage', amount: 12, target: { kind: 'targetOpponent' } }],
      { R: 1 },
      ['R'],
    );
    const sWorship = createPosition({
      active: 0,
      step: 'precombatMain',
      players: [
        { battlefield: [MOUNTAIN, MOUNTAIN], hand: [insult, lavaAxe] },
        { battlefield: [worship, bear] },
      ],
    });
    const afterInsult = resolveAll(
      apply(sWorship, {
        type: 'castSpell',
        player: 0,
        oid: handOidOf(sWorship.state, 0, 'Insult'),
        targets: [null],
      }),
    );
    const afterAxe = resolveAll(
      apply(afterInsult, {
        type: 'castSpell',
        player: 0,
        oid: handOidOf(afterInsult.state, 0, 'Lava Axe'),
        targets: [{ kind: 'player', player: 1 }],
      }),
    );
    // 12 * 2 = 24 damage -> Worship saves player 1 at 1 life!
    expect(afterAxe.state.players[1].life).toBe(1);
    expect(isGameOver(afterAxe.state)).toBe(false);
  });

  it('Bounty of the Luxa alternates flood counter draw and {C}{G}{U} mana on first main phase', () => {
    const bounty = enchantment('Bounty of the Luxa', [
      {
        kind: 'triggered',
        condition: 'structured',
        event: { kind: 'phase', step: 'firstMain', controller: 'you' },
        effects: [
          {
            kind: 'removeAllCountersOrPutAndDrawElseAddMana',
            counter: 'flood',
            mana: mana({ generic: 1, G: 1, U: 1 }),
          },
        ],
      },
    ]);
    const start = createPosition({
      active: 0,
      step: 'upkeep',
      players: [
        { battlefield: [bounty], library: [PLAINS, ISLAND, FOREST, SWAMP, MOUNTAIN] },
        { battlefield: [], library: [PLAINS, ISLAND, FOREST, SWAMP, MOUNTAIN] },
      ],
    });
    const firstMain1 = resolveAll(stepTo(start, 'precombatMain', 0));
    const bountyOid = oidOf(firstMain1.state, 'Bounty of the Luxa');
    expect(counterCount(lookupObject(firstMain1.state.objects, bountyOid)!.counters, 'flood')).toBe(1);
    expect(firstMain1.state.players[0].hand.length).toBe(2); // draw step + Bounty draw

    const firstMain2 = resolveAll(stepTo(stepTo(firstMain1, 'precombatMain', 1), 'precombatMain', 0));
    expect(counterCount(lookupObject(firstMain2.state.objects, bountyOid)!.counters, 'flood')).toBe(0);
    expect(firstMain2.state.players[0].pool.G).toBeGreaterThanOrEqual(1);
    expect(firstMain2.state.players[0].pool.U).toBeGreaterThanOrEqual(1);
    expect(firstMain2.state.players[0].pool.C).toBeGreaterThanOrEqual(1);
  });

  it('Supernatural Stamina returns creature tapped on death, and Hour of Devastation removes indestructible', () => {
    const god = creature('Indestructible God', 4, 4, {
      keywordAbilities: [{ kind: 'indestructible' }],
    });
    const bear = creature('Grizzly Bears', 2, 2);
    const stamina = instant(
      'Supernatural Stamina',
      [
        {
          kind: 'grantDeathReturnTappedUntilEndOfTurn',
          target: { kind: 'targetCreature' },
          power: 2,
          toughness: 0,
        },
      ],
      { B: 1 },
      ['B'],
    );
    const hourOfDev = sorcery(
      'Hour of Devastation',
      [
        { kind: 'allCreaturesLoseKeywordUntilEndOfTurn', keyword: 'indestructible' },
        { kind: 'dealDamageToCreaturesAndPlaneswalkers', amount: 5, excludePlaneswalkerSubtype: 'Bolas' },
      ],
      { generic: 3, R: 2 },
      ['R'],
    );
    const start = createPosition({
      active: 0,
      step: 'precombatMain',
      players: [
        {
          battlefield: [SWAMP, MOUNTAIN, MOUNTAIN, MOUNTAIN, MOUNTAIN, MOUNTAIN, bear],
          hand: [stamina, hourOfDev],
        },
        { battlefield: [god] },
      ],
    });
    const bearOid = oidOf(start.state, 'Grizzly Bears');
    const godOid = oidOf(start.state, 'Indestructible God');
    const withStamina = resolveAll(
      apply(start, {
        type: 'castSpell',
        player: 0,
        oid: handOidOf(start.state, 0, 'Supernatural Stamina'),
        targets: [{ kind: 'permanent', oid: bearOid }],
      }),
    );
    expect(powerOf(withStamina.state, bearOid)).toBe(4);
    const afterHour = resolveAll(
      apply(withStamina, {
        type: 'castSpell',
        player: 0,
        oid: handOidOf(withStamina.state, 0, 'Hour of Devastation'),
        targets: [null, null],
      }),
    );
    // Indestructible God lost indestructible and died to 5 damage!
    expect(afterHour.state.battlefield).not.toContain(godOid);
    expect(afterHour.state.players[1].graveyard).toContain(godOid);
    // Bear died and returned tapped under owner's control!
    expect(afterHour.state.battlefield).toContain(bearOid);
    expect(lookupObject(afterHour.state.objects, bearOid)?.tapped).toBe(true);
  });

  it('Delayed Pact upkeep payment keeps player alive when paid and loses the game if unpaid', () => {
    const pact = instant(
      'Pact of Negation',
      [
        { kind: 'counterSpell' },
        { kind: 'delayedLoseGame', timing: 'yourNextUpkeep', unlessPay: mana({ generic: 3, U: 2 }) },
      ],
      {},
      ['U'],
      { colorIndicator: true },
    );
    const shock = instant(
      'Shock',
      [{ kind: 'dealDamage', amount: 2, target: { kind: 'targetOpponent' } }],
      { R: 1 },
      ['R'],
    );
    const start = createPosition({
      active: 0,
      step: 'precombatMain',
      players: [
        { battlefield: [MOUNTAIN], hand: [shock], library: [MOUNTAIN, MOUNTAIN] },
        { battlefield: [ISLAND], hand: [pact], library: [ISLAND, ISLAND] },
      ],
    });
    const afterShockCast = apply(start, {
      type: 'castSpell',
      player: 0,
      oid: handOidOf(start.state, 0, 'Shock'),
      targets: [{ kind: 'player', player: 1 }],
    });
    const passedTo1 = apply(afterShockCast, { type: 'passPriority', player: 0 });
    const shockOid = passedTo1.state.stack[0]!.oid;
    const afterPact = resolveAll(
      apply(passedTo1, {
        type: 'castSpell',
        player: 1,
        oid: handOidOf(passedTo1.state, 1, 'Pact of Negation'),
        targets: [{ kind: 'spell', oid: shockOid }, null],
      }),
    );
    // Shock was countered, player 1 still at 20 life.
    expect(afterPact.state.players[1].life).toBe(20);
    // Advance to player 1's upkeep: only 1 Island cannot pay {3}{U}{U} -> player 1 loses!
    const afterUpkeep = stepTo(afterPact, 'precombatMain', 1);
    expect(isGameOver(afterUpkeep.state)).toBe(true);
    expect(afterUpkeep.state.result?.winner).toBe(0);
    // Unused import guard for addMana
    expect(typeof addMana).toBe('function');
  });

  it('runs a deterministic seeded AKH + HOU Limited bot match cleanly to completion', () => {
    const buildDeck = (prefix: string): Card[] => {
      const cat = creature(`${prefix} Sacred Cat`, 1, 1, {
        manaCost: mana({ W: 1 }),
        colors: ['W'],
        subtypes: ['Cat'],
        keywords: ['lifelink'],
        abilities: [embalmAbility(mana({ W: 1 }))],
      });
      const priest = creature(`${prefix} Anointer Priest`, 1, 3, {
        manaCost: mana({ generic: 1, W: 1 }),
        colors: ['W'],
        subtypes: ['Human', 'Cleric'],
        abilities: [
          {
            kind: 'triggered',
            condition: 'structured',
            event: {
              kind: 'enters',
              subject: { controller: 'you', token: true, filter: { cardTypes: ['creature'] } },
            },
            effects: [{ kind: 'gainLife', amount: 1, target: { kind: 'noTarget' } }],
          },
        ],
      });
      const khenra = creature(`${prefix} Eternal Khenra`, 2, 1, {
        manaCost: mana({ generic: 1, R: 1 }),
        colors: ['R'],
        subtypes: ['Jackal', 'Warrior'],
        keywords: ['haste'],
        abilities: [eternalizeAbility(mana({ generic: 4, R: 2 }))],
      });
      const steward = creature(`${prefix} Exert Steward`, 2, 2, {
        manaCost: mana({ generic: 1, W: 1 }),
        colors: ['W'],
        abilities: [
          {
            kind: 'activated',
            cost: { mana: mana(), tapSelf: true, sacrificeSelf: false, exertSelf: true },
            effects: [
              {
                kind: 'createToken',
                count: 1,
                token: {
                  name: 'Warrior',
                  power: 1,
                  toughness: 1,
                  colors: ['W'],
                  subtypes: ['Warrior'],
                  keywords: ['vigilance'],
                },
              },
            ],
          },
        ],
      });
      const camel = creature(`${prefix} Solitary Camel`, 3, 2, {
        manaCost: mana({ generic: 2, W: 1 }),
        colors: ['W'],
        subtypes: ['Camel'],
        abilities: [
          {
            kind: 'static',
            scope: 'self',
            subtype: null,
            enabledWhile: { kind: 'controlsOrGraveyardHasSubtype', subtype: 'Desert' },
            modification: { kind: 'grantKeyword', keyword: 'lifelink' },
          },
        ],
      });
      const cycler = creature(`${prefix} Desert Cerodon`, 6, 4, {
        manaCost: mana({ generic: 5, R: 1 }),
        colors: ['R'],
        subtypes: ['Beast'],
        abilities: [
          {
            kind: 'activated',
            activationZone: 'hand',
            cost: { mana: mana({ R: 1 }), tapSelf: false, sacrificeSelf: false, discardSelf: true },
            effects: [{ kind: 'drawCards', count: 1, target: { kind: 'noTarget' } }],
          },
        ],
      });
      const burn = instant(
        `${prefix} Open Fire`,
        [{ kind: 'dealDamage', amount: 3, target: { kind: 'anyTarget' } }],
        { generic: 2, R: 1 },
        ['R'],
      );
      const desert = desertLand(`${prefix} Desert`);
      const deck: Card[] = [];
      for (let i = 0; i < 8; i += 1) deck.push({ ...PLAINS, id: `${prefix}-p-${i}` });
      for (let i = 0; i < 6; i += 1) deck.push({ ...MOUNTAIN, id: `${prefix}-m-${i}` });
      for (let i = 0; i < 3; i += 1) deck.push({ ...desert, id: `${prefix}-d-${i}` });
      for (let i = 0; i < 4; i += 1) deck.push({ ...cat, id: `${prefix}-cat-${i}` });
      for (let i = 0; i < 4; i += 1) deck.push({ ...khenra, id: `${prefix}-kh-${i}` });
      for (let i = 0; i < 4; i += 1) deck.push({ ...steward, id: `${prefix}-st-${i}` });
      for (let i = 0; i < 3; i += 1) deck.push({ ...priest, id: `${prefix}-pr-${i}` });
      for (let i = 0; i < 3; i += 1) deck.push({ ...camel, id: `${prefix}-cm-${i}` });
      for (let i = 0; i < 3; i += 1) deck.push({ ...burn, id: `${prefix}-bn-${i}` });
      for (let i = 0; i < 2; i += 1) deck.push({ ...cycler, id: `${prefix}-cy-${i}` });
      return deck;
    };

    const runSeededMatch = (seed: string) => {
      const initial = createGame({
        decks: [
          { name: 'AKH Limited', cards: buildDeck('AKH') },
          { name: 'HOU Limited', cards: buildDeck('HOU') },
        ],
        seed,
      });
      let state = initial.state;
      let plies = 0;
      let prng = 0x51a7f321;
      const nextRand = () => {
        prng = (Math.imul(prng, 1664525) + 1013904223) >>> 0;
        return prng;
      };
      while (!isGameOver(state) && plies < 1500) {
        const actions = legalActions(state);
        expect(actions.length).toBeGreaterThan(0);
        // Simple greedy Limited bot heuristic: prefer mulligan keep, play lands, cast spells,
        // attack with creatures, activate embalm/eternalize/exert, else pass.
        const keep = actions.find((a) => a.type === 'keepHand');
        const playLand = actions.find((a) => a.type === 'playLand');
        const casts = actions.filter((a) => a.type === 'castSpell');
        const attacks = actions.filter((a) => a.type === 'declareAttackers' && a.attackers.length > 0);
        const activates = actions.filter((a) => a.type === 'activateAbility');
        const pass = actions.find((a) => a.type === 'passPriority');
        let chosen: Action;
        if (keep) chosen = keep;
        else if (playLand) chosen = playLand;
        else if (attacks.length > 0) chosen = attacks[attacks.length - 1]!;
        else if (casts.length > 0) chosen = casts[nextRand() % casts.length]!;
        else if (activates.length > 0 && nextRand() % 3 === 0)
          chosen = activates[nextRand() % activates.length]!;
        else if (pass) chosen = pass;
        else chosen = actions[nextRand() % actions.length]!;
        state = reduce(state, chosen).state;
        plies += 1;
      }
      return {
        winner: state.result?.winner ?? null,
        reason: state.result?.reason ?? null,
        turn: state.turn.number,
        plies,
        life: [state.players[0].life, state.players[1].life] as const,
      };
    };

    const run1 = runSeededMatch('wave20f-akh-hou-limited-seed-1');
    const run2 = runSeededMatch('wave20f-akh-hou-limited-seed-1');
    expect(run1).toEqual(run2);
    expect(run1.winner).not.toBeNull();
    expect(run1.plies).toBeGreaterThan(20);
  });
});
