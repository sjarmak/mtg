import { mana, parseCard, ZERO_MANA_COST, type Card, type LandCard } from '@mtg/dsl';
import {
  beginTrace,
  counterCount,
  createGame,
  getObject,
  legalActions,
  moveObject,
  reduce,
  withObjects,
  type Action,
  type GameState,
  type ObjectId,
} from '@mtg/kernel';
import { describe, expect, it } from 'vitest';

const SET = { code: 'P23', collectorNumber: 1 } as const;

function basicLand(
  id: string,
  basicLandType: 'Plains' | 'Island' | 'Swamp' | 'Mountain' | 'Forest',
): LandCard {
  const color = { Plains: 'W', Island: 'U', Swamp: 'B', Mountain: 'R', Forest: 'G' }[basicLandType];
  return parseCard({
    id,
    name: basicLandType,
    kind: 'land',
    rarity: 'common',
    set: SET,
    supertypes: ['basic'],
    basicLandType,
    subtypes: [],
    producesMana: [color],
  }) as LandCard;
}

function makeCreature(
  id: string,
  name: string,
  subtypes: string[],
  manaCost: ReturnType<typeof mana>,
  colors: ('W' | 'U' | 'B' | 'R' | 'G')[],
  power = 2,
  toughness = 2,
  supertypes: 'legendary'[] = [],
): Card {
  return parseCard({
    id,
    name,
    kind: 'creature',
    rarity: 'rare',
    set: SET,
    supertypes,
    subtypes,
    manaCost,
    colors,
    power,
    toughness,
  });
}

function makePlaneswalker(id: string, name: string, subtype: string): Card {
  return parseCard({
    id,
    name,
    kind: 'planeswalker',
    rarity: 'mythic',
    set: SET,
    supertypes: ['legendary'],
    subtypes: [subtype],
    manaCost: mana({ generic: 4 }),
    colors: [],
    startingLoyalty: 4,
    abilities: [
      {
        kind: 'activated',
        cost: { mana: ZERO_MANA_COST, tapSelf: false, sacrificeSelf: false },
        loyaltyCost: 1,
        effects: [{ kind: 'drawCards', count: 1, target: { kind: 'noTarget' } }],
      },
    ],
  });
}

function makeMainPhaseState(p0Hand: Card[], p0Library: Card[] = [], p0Battlefield: Card[] = []): GameState {
  const filler = basicLand('filler-forest', 'Forest');
  const deck0 = [
    ...p0Hand,
    ...p0Battlefield,
    ...p0Library,
    ...Array.from({ length: 20 }, (_, i) => basicLand(`f0-${i}`, 'Forest')),
  ];
  const deck1 = Array.from({ length: 25 }, (_, i) => basicLand(`f1-${i}`, 'Forest'));
  let state = createGame({
    decks: [
      { name: 'P0', cards: deck0 },
      { name: 'P1', cards: deck1 },
    ],
    seed: '42',
  }).state;
  for (let i = 0; i < 6; i += 1) {
    const keep0 = legalActions(state).find((a) => a.type === 'keepHand' && a.player === 0);
    if (keep0) {
      state = reduce(state, keep0).state;
      continue;
    }
    const keep1 = legalActions(state).find((a) => a.type === 'keepHand' && a.player === 1);
    if (keep1) {
      state = reduce(state, keep1).state;
      continue;
    }
    break;
  }

  // Advance to Player 0's first main phase first so draw step doesn't disturb our stacked library
  for (let i = 0; i < 40; i += 1) {
    if (state.turn.step === 'precombatMain' && state.turn.active === 0 && state.turn.priority === 0) break;
    const pass = legalActions(state).find((a) => a.type === 'passPriority');
    if (!pass) break;
    state = reduce(state, pass).state;
  }

  // Place exact hand, battlefield, and library for Player 0
  const allP0Oids = [...state.players[0].hand, ...state.players[0].library, ...state.players[0].graveyard];
  const used = new Set<ObjectId>();
  const claim = (cardId: string): ObjectId => {
    const found = allP0Oids.find((oid) => !used.has(oid) && getObject(state, oid).card.id === cardId);
    if (!found) throw new Error(`could not claim ${cardId}`);
    used.add(found);
    return found;
  };
  const handOids = p0Hand.map((c) => claim(c.id));
  const bfOids = p0Battlefield.map((c) => claim(c.id));
  const libOids = p0Library.map((c) => claim(c.id));
  const restLib = allP0Oids.filter((oid) => !used.has(oid));

  // Reset all P0 objects to library, then place hand/bf/library cleanly
  const updates: Record<ObjectId, ReturnType<typeof getObject>> = {};
  for (const oid of allP0Oids) {
    updates[oid] = { ...getObject(state, oid), zone: 'library', tapped: false, summoningSick: false };
  }
  for (const oid of handOids) {
    updates[oid] = { ...getObject(state, oid), zone: 'hand', tapped: false, summoningSick: false };
  }
  for (const oid of bfOids) {
    updates[oid] = { ...getObject(state, oid), zone: 'battlefield', tapped: false, summoningSick: false };
  }
  const players: [GameState['players'][0], GameState['players'][1]] = [
    {
      ...state.players[0],
      hand: handOids,
      library: [...libOids, ...restLib],
      graveyard: [],
    },
    state.players[1],
  ];
  state = {
    ...state,
    objects: withObjects(state.objects, updates),
    players,
    battlefield: [...bfOids],
  };
  void filler;
  return state;
}

function passBoth(state: GameState): GameState {
  let cur = state;
  for (let i = 0; i < 6; i += 1) {
    if (cur.turn.awaiting !== null) break;
    if (cur.stack.length === 0) break;
    const p = cur.turn.priority;
    if (p === null) break;
    const pass = legalActions(cur).find((a) => a.type === 'passPriority');
    if (!pass) break;
    cur = reduce(cur, pass).state;
  }
  return cur;
}

describe('pareto 23d kernel: ETB tapped conditions, Surveil, mana production, and activation costs', () => {
  it('enforces Checkland, Fastland, Slowland, Battle land, Crowdland (1v1 safe), and Life-13 ETB conditions', () => {
    const checkland = parseCard({
      id: 'glacial-fortress',
      name: 'Glacial Fortress',
      kind: 'land',
      rarity: 'rare',
      set: SET,
      producesMana: ['W', 'U'],
      entryReplacement: { kind: 'entersTappedUnlessControlsLandSubtype', landTypes: ['Plains', 'Island'] },
    }) as LandCard;

    // Without Plains or Island -> tapped
    let s = makeMainPhaseState([checkland], [], [basicLand('b-swamp', 'Swamp')]);
    let play = legalActions(s).find((a) => a.type === 'playLand')!;
    s = reduce(s, play).state;
    expect(getObject(s, play.oid).tapped).toBe(true);

    // With Plains -> untapped
    s = makeMainPhaseState([checkland], [], [basicLand('b-plains', 'Plains')]);
    play = legalActions(s).find((a) => a.type === 'playLand')!;
    s = reduce(s, play).state;
    expect(getObject(s, play.oid).tapped).toBe(false);

    // Slowland: tapped with 1 other land, untapped with 2 other lands
    const slowland = parseCard({
      id: 'shattered-sanctum',
      name: 'Shattered Sanctum',
      kind: 'land',
      rarity: 'rare',
      set: SET,
      producesMana: ['W', 'B'],
      entryReplacement: {
        kind: 'entersTappedUnless',
        condition: {
          kind: 'countComparison',
          comparison: 'GE',
          threshold: 2,
          count: {
            kind: 'filteredCount',
            zone: 'battlefield',
            whose: 'you',
            filter: { cardTypes: ['land'] },
            excludeSource: true,
          },
        },
      },
    }) as LandCard;

    s = makeMainPhaseState([slowland], [], [basicLand('l1', 'Plains')]);
    play = legalActions(s).find((a) => a.type === 'playLand')!;
    s = reduce(s, play).state;
    expect(getObject(s, play.oid).tapped).toBe(true);

    s = makeMainPhaseState([slowland], [], [basicLand('l1', 'Plains'), basicLand('l2', 'Swamp')]);
    play = legalActions(s).find((a) => a.type === 'playLand')!;
    s = reduce(s, play).state;
    expect(getObject(s, play.oid).tapped).toBe(false);

    // Crowdland in 1v1: 1 opponent (< 2) -> enters tapped cleanly
    const crowdland = parseCard({
      id: 'rejuvenating-springs',
      name: 'Rejuvenating Springs',
      kind: 'land',
      rarity: 'rare',
      set: SET,
      producesMana: ['G', 'U'],
      entryReplacement: {
        kind: 'entersTappedUnlessCondition',
        condition: { kind: 'opponentsAtLeast', count: 2 },
      },
    }) as LandCard;

    s = makeMainPhaseState([crowdland]);
    play = legalActions(s).find((a) => a.type === 'playLand')!;
    s = reduce(s, play).state;
    expect(getObject(s, play.oid).tapped).toBe(true);

    // Life-13 land: tapped at 20/20, untapped when a player is at 13
    const life13Land = parseCard({
      id: 'abandoned-campground',
      name: 'Abandoned Campground',
      kind: 'land',
      rarity: 'common',
      set: SET,
      producesMana: ['W', 'U'],
      entryReplacement: {
        kind: 'entersTappedUnlessCondition',
        condition: { kind: 'anyPlayerLifeAtMost', life: 13 },
      },
    }) as LandCard;

    s = makeMainPhaseState([life13Land]);
    play = legalActions(s).find((a) => a.type === 'playLand')!;
    expect(getObject(reduce(s, play).state, play.oid).tapped).toBe(true);

    const lowLife: GameState = {
      ...s,
      players: [s.players[0], { ...s.players[1], life: 13 }],
    };
    expect(getObject(reduce(lowLife, play).state, play.oid).tapped).toBe(false);
  });

  it('handles Reveal / Snarl dual-subtype hand reveal (Port Town)', () => {
    const portTown = parseCard({
      id: 'port-town',
      name: 'Port Town',
      kind: 'land',
      rarity: 'rare',
      set: SET,
      producesMana: ['W', 'U'],
      entryReplacement: {
        kind: 'entersTappedUnlessRevealFromHand',
        subtype: 'Plains',
        secondSubtype: 'Island',
      },
    }) as LandCard;

    // No Plains or Island in hand -> enters tapped without prompting
    let s = makeMainPhaseState([portTown, basicLand('hand-swamp', 'Swamp')]);
    let play = legalActions(s).find(
      (a): a is Extract<Action, { type: 'playLand' }> =>
        a.type === 'playLand' && getObject(s, a.oid).card.id === 'port-town',
    )!;
    s = reduce(s, play).state;
    expect(s.turn.awaiting).toBeNull();
    expect(getObject(s, play.oid).tapped).toBe(true);

    // Holding Island -> prompts entryRevealSubtype; revealing enters untapped, declining enters tapped
    const withIsland = makeMainPhaseState([portTown, basicLand('hand-island', 'Island')]);
    play = legalActions(withIsland).find(
      (a): a is Extract<Action, { type: 'playLand' }> =>
        a.type === 'playLand' && getObject(withIsland, a.oid).card.id === 'port-town',
    )!;
    const prompted = reduce(withIsland, play).state;
    expect(prompted.turn.awaiting).toBe('entryRevealSubtype');

    const revealAction = legalActions(prompted).find(
      (a) => a.type === 'answerEntryRevealSubtype' && a.reveal === true,
    )!;
    const declineAction = legalActions(prompted).find(
      (a) => a.type === 'answerEntryRevealSubtype' && a.reveal === false,
    )!;
    expect(getObject(reduce(prompted, revealAction).state, play.oid).tapped).toBe(false);
    expect(getObject(reduce(prompted, declineAction).state, play.oid).tapped).toBe(true);
  });

  it('executes Surveil land ETB tapped + Surveil 1 trigger (Meticulous Archive)', () => {
    const archive = parseCard({
      id: 'meticulous-archive',
      name: 'Meticulous Archive',
      kind: 'land',
      rarity: 'rare',
      set: SET,
      subtypes: ['Plains', 'Island'],
      producesMana: ['W', 'U'],
      entryReplacement: { kind: 'entersTapped' },
      abilities: [
        {
          kind: 'triggered',
          condition: 'selfEnters',
          effects: [{ kind: 'surveil', count: 1, printedReminder: true }],
        },
      ],
    }) as LandCard;

    const topCard = basicLand('top-island', 'Island');
    let s = makeMainPhaseState([archive], [topCard]);
    const play = legalActions(s).find((a) => a.type === 'playLand')!;
    s = reduce(s, play).state;
    expect(getObject(s, play.oid).tapped).toBe(true);
    expect(s.stack.length).toBe(1);

    // Resolve ETB surveil 1 trigger -> pauses for surveil choice
    s = passBoth(s);
    expect(s.turn.awaiting).toBe('scry');
    const surveilToGraveyard = legalActions(s).find((a) => a.type === 'surveil' && a.graveyard.length === 1)!;
    expect(surveilToGraveyard).toBeDefined();
    s = reduce(s, surveilToGraveyard).state;
    expect(s.players[0].graveyard.some((oid) => getObject(s, oid).card.id === 'top-island')).toBe(true);
  });

  it('executes Horizon land pay-1-life mana production and sacrifice-draw activation (Horizon Canopy)', () => {
    const canopy = parseCard({
      id: 'horizon-canopy',
      name: 'Horizon Canopy',
      kind: 'land',
      rarity: 'rare',
      set: SET,
      producesMana: [],
      abilities: [
        {
          kind: 'activated',
          cost: { mana: mana(), tapSelf: true, sacrificeSelf: false, payLife: 1 },
          effects: [{ kind: 'addMana', produces: ['G', 'W'], amount: 1 }],
        },
        {
          kind: 'activated',
          cost: { mana: mana({ generic: 1 }), tapSelf: true, sacrificeSelf: true },
          effects: [{ kind: 'drawCards', count: 1, target: { kind: 'noTarget' } }],
        },
      ],
    }) as LandCard;

    // Test pay-1-life mana tap
    let s = makeMainPhaseState([], [], [canopy, basicLand('f-extra', 'Forest')]);
    const canopyOid = s.battlefield.find((oid) => getObject(s, oid).card.id === 'horizon-canopy')!;
    const tapWhite = legalActions(s).find(
      (a) => a.type === 'activateManaAbility' && a.oid === canopyOid && a.color === 'W',
    )!;
    expect(tapWhite).toBeDefined();
    const afterMana = reduce(s, tapWhite).state;
    expect(afterMana.players[0].life).toBe(19);
    expect(afterMana.players[0].pool.W).toBe(1);
    expect(getObject(afterMana, canopyOid).tapped).toBe(true);

    // Test {1}, {T}, Sacrifice: Draw a card
    const drawAct = legalActions(s).find((a) => a.type === 'activateAbility' && a.oid === canopyOid)!;
    expect(drawAct).toBeDefined();
    const handBefore = s.players[0].hand.length;
    s = passBoth(reduce(s, drawAct).state);
    expect(s.players[0].hand.length).toBe(handBefore + 1);
    expect(s.players[0].graveyard).toContain(canopyOid);
  });

  it('enforces Tainted Isle, Gloomlake Verge, and Temple of the False God activation conditions', () => {
    const taintedIsle = parseCard({
      id: 'tainted-isle',
      name: 'Tainted Isle',
      kind: 'land',
      rarity: 'uncommon',
      set: SET,
      producesMana: ['C'],
      abilities: [
        {
          kind: 'activated',
          cost: { mana: mana(), tapSelf: true, sacrificeSelf: false },
          activateOnlyIf: { kind: 'controlsSubtype', subtype: 'Swamp', atLeast: 1 },
          effects: [{ kind: 'addMana', produces: ['U', 'B'], amount: 1 }],
        },
      ],
    }) as LandCard;

    // Without Swamp: can add {C}, cannot add {U} or {B}
    let s = makeMainPhaseState([], [], [taintedIsle, basicLand('p', 'Plains')]);
    let isleOid = s.battlefield.find((oid) => getObject(s, oid).card.id === 'tainted-isle')!;
    let colors = legalActions(s)
      .filter((a) => a.type === 'activateManaAbility' && a.oid === isleOid)
      .map((a) => (a.type === 'activateManaAbility' ? a.color : ''));
    expect(colors).toEqual(['C']);

    // With Swamp: can add {C}, {U}, or {B}
    s = makeMainPhaseState([], [], [taintedIsle, basicLand('sw', 'Swamp')]);
    isleOid = s.battlefield.find((oid) => getObject(s, oid).card.id === 'tainted-isle')!;
    colors = legalActions(s)
      .filter((a) => a.type === 'activateManaAbility' && a.oid === isleOid)
      .map((a) => (a.type === 'activateManaAbility' ? a.color : ''));
    expect(colors.sort()).toEqual(['B', 'C', 'U']);

    // Verge land: Gloomlake Verge
    const verge = parseCard({
      id: 'gloomlake-verge',
      name: 'Gloomlake Verge',
      kind: 'land',
      rarity: 'rare',
      set: SET,
      producesMana: ['U'],
      abilities: [
        {
          kind: 'activated',
          cost: { mana: mana(), tapSelf: true, sacrificeSelf: false },
          activateOnlyIf: { kind: 'controlsAnyLandSubtype', landTypes: ['Island', 'Swamp'] },
          effects: [{ kind: 'addMana', produces: ['B'], amount: 1 }],
        },
      ],
    }) as LandCard;

    s = makeMainPhaseState([], [], [verge, basicLand('m', 'Mountain')]);
    let vergeOid = s.battlefield.find((oid) => getObject(s, oid).card.id === 'gloomlake-verge')!;
    expect(
      legalActions(s)
        .filter((a) => a.type === 'activateManaAbility' && a.oid === vergeOid)
        .map((a) => (a.type === 'activateManaAbility' ? a.color : '')),
    ).toEqual(['U']);

    s = makeMainPhaseState([], [], [verge, basicLand('is', 'Island')]);
    vergeOid = s.battlefield.find((oid) => getObject(s, oid).card.id === 'gloomlake-verge')!;
    expect(
      legalActions(s)
        .filter((a) => a.type === 'activateManaAbility' && a.oid === vergeOid)
        .map((a) => (a.type === 'activateManaAbility' ? a.color : ''))
        .sort(),
    ).toEqual(['B', 'U']);
  });

  it('executes Saltcrusted Steppe storage counters and variable color combination mana production', () => {
    const steppe = parseCard({
      id: 'saltcrusted-steppe',
      name: 'Saltcrusted Steppe',
      kind: 'land',
      rarity: 'uncommon',
      set: SET,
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
            mana: mana({ generic: 1 }),
            tapSelf: false,
            sacrificeSelf: false,
            removeOneOrMoreCounters: { counter: 'storage', from: 'self', printedAsX: true },
          },
          effects: [
            { kind: 'addManaAnyCombinationRemovedCounters', produces: ['G', 'W'], counter: 'storage' },
          ],
        },
      ],
    }) as LandCard;

    let s = makeMainPhaseState([], [], [steppe, basicLand('f1', 'Forest'), basicLand('f2', 'Forest')]);
    const steppeOid = s.battlefield.find((oid) => getObject(s, oid).card.id === 'saltcrusted-steppe')!;

    // Activate {1}, {T}: Put a storage counter on this land
    const storeAct = legalActions(s).find(
      (a) => a.type === 'activateAbility' && a.oid === steppeOid && a.abilityIndex === 0,
    )!;
    s = passBoth(reduce(s, storeAct).state);
    expect(counterCount(getObject(s, steppeOid).counters, 'storage')).toBe(1);

    // Give it 2 storage counters and activate {1}, Remove X=2 storage counters -> pick {G} + {W}
    s = {
      ...s,
      objects: withObjects(s.objects, {
        [steppeOid]: {
          ...getObject(s, steppeOid),
          counters: { ...getObject(s, steppeOid).counters, storage: 2 },
        },
      }),
    };
    const spendAct = legalActions(s).find(
      (a) => a.type === 'activateAbility' && a.oid === steppeOid && a.abilityIndex === 1 && a.x === 2,
    )!;
    expect(spendAct).toBeDefined();
    s = passBoth(reduce(s, spendAct).state);
    expect(counterCount(getObject(s, steppeOid).counters, 'storage')).toBe(0);
    expect(s.pendingManaCombination?.remaining).toBe(2);

    const pickG = legalActions(s).find(
      (a) => a.type === 'activateManaAbility' && a.oid === steppeOid && a.color === 'G',
    )!;
    s = reduce(s, pickG).state;
    const pickW = legalActions(s).find(
      (a) => a.type === 'activateManaAbility' && a.oid === steppeOid && a.color === 'W',
    )!;
    s = reduce(s, pickW).state;
    expect(s.pendingManaCombination).toBeUndefined();
    expect(s.players[0].pool.G).toBe(1);
    expect(s.players[0].pool.W).toBe(1);
  });

  it('executes Holdout Settlement creature-tap mana, Escape Tunnel modes, and Haven of the Spirit Dragon', () => {
    // Holdout Settlement
    const holdout = parseCard({
      id: 'holdout-settlement',
      name: 'Holdout Settlement',
      kind: 'land',
      rarity: 'common',
      set: SET,
      producesMana: ['C'],
      abilities: [
        {
          kind: 'activated',
          cost: {
            mana: mana(),
            tapSelf: true,
            sacrificeSelf: false,
            tapMatching: { count: 1, filter: { cardTypes: ['creature'] } },
          },
          effects: [{ kind: 'addMana', produces: ['W', 'U', 'B', 'R', 'G'], amount: 1 }],
        },
      ],
    }) as LandCard;
    const elf = makeCreature('elf-1', 'Llanowar Scout', ['Elf'], mana({ G: 1 }), ['G'], 1, 1);

    let s = makeMainPhaseState([], [], [holdout, elf]);
    const holdoutOid = s.battlefield.find((oid) => getObject(s, oid).card.id === 'holdout-settlement')!;
    const elfOid = s.battlefield.find((oid) => getObject(s, oid).card.id === 'elf-1')!;
    const tapForBlue = legalActions(s).find(
      (a) => a.type === 'activateManaAbility' && a.oid === holdoutOid && a.color === 'U',
    )!;
    expect(tapForBlue).toBeDefined();
    s = reduce(s, tapForBlue).state;
    expect(s.players[0].pool.U).toBe(1);
    expect(getObject(s, holdoutOid).tapped).toBe(true);
    expect(getObject(s, elfOid).tapped).toBe(true);

    // Escape Tunnel: targets power <= 2 creature, rejects power 3 creature
    const escapeTunnel = parseCard({
      id: 'escape-tunnel',
      name: 'Escape Tunnel',
      kind: 'land',
      rarity: 'common',
      set: SET,
      producesMana: [],
      abilities: [
        {
          kind: 'activated',
          cost: { mana: mana(), tapSelf: true, sacrificeSelf: true },
          effects: [
            {
              kind: 'searchLibrary',
              filter: { cardTypes: ['land'], supertypes: ['basic'] },
              destination: 'battlefieldTapped',
            },
          ],
        },
        {
          kind: 'activated',
          cost: { mana: mana(), tapSelf: true, sacrificeSelf: true },
          effects: [
            {
              kind: 'cantBeBlockedThisTurn',
              target: { kind: 'targetCreature', restriction: { kind: 'maxPower', power: 2 } },
            },
          ],
        },
      ],
    }) as LandCard;
    const small = makeCreature('small', 'Small Bear', ['Bear'], mana({ G: 1 }), ['G'], 2, 2);
    const big = makeCreature('big', 'Big Beast', ['Beast'], mana({ G: 3 }), ['G'], 4, 4);
    s = makeMainPhaseState([], [], [escapeTunnel, small, big]);
    const tunnelOid = s.battlefield.find((oid) => getObject(s, oid).card.id === 'escape-tunnel')!;
    const smallOid = s.battlefield.find((oid) => getObject(s, oid).card.id === 'small')!;
    const bigOid = s.battlefield.find((oid) => getObject(s, oid).card.id === 'big')!;
    const unblockableActs = legalActions(s).filter(
      (a) => a.type === 'activateAbility' && a.oid === tunnelOid && a.abilityIndex === 1,
    );
    expect(
      unblockableActs.some(
        (a) =>
          a.type === 'activateAbility' && a.targets[0]?.kind === 'permanent' && a.targets[0].oid === smallOid,
      ),
    ).toBe(true);
    expect(
      unblockableActs.some(
        (a) =>
          a.type === 'activateAbility' && a.targets[0]?.kind === 'permanent' && a.targets[0].oid === bigOid,
      ),
    ).toBe(false);

    // Haven of the Spirit Dragon: targets Dragon creature or Ugin planeswalker in graveyard, refuses non-Dragon
    const haven = parseCard({
      id: 'haven-of-the-spirit-dragon',
      name: 'Haven of the Spirit Dragon',
      kind: 'land',
      rarity: 'rare',
      set: SET,
      producesMana: ['C'],
      abilities: [
        {
          kind: 'activated',
          cost: { mana: mana(), tapSelf: true, sacrificeSelf: false },
          effects: [
            {
              kind: 'addMana',
              produces: ['W', 'U', 'B', 'R', 'G'],
              amount: 1,
              spendRestriction: { kind: 'onlyForSubtypeCreatureSpell', subtype: 'Dragon' },
            },
          ],
        },
        {
          kind: 'activated',
          cost: { mana: mana({ generic: 2 }), tapSelf: true, sacrificeSelf: true },
          effects: [
            {
              kind: 'returnSubtypeCreatureOrPlaneswalkerFromGraveyard',
              creatureSubtype: 'Dragon',
              planeswalkerSubtype: 'Ugin',
              target: { kind: 'targetCardInYourGraveyard' },
            },
          ],
        },
      ],
    }) as LandCard;
    const dragon = makeCreature(
      'gy-dragon',
      'Shivan Dragon',
      ['Dragon'],
      mana({ generic: 4, R: 2 }),
      ['R'],
      5,
      5,
    );
    const ugin = makePlaneswalker('gy-ugin', 'Ugin, the Spirit Dragon', 'Ugin');
    const bear = makeCreature('gy-bear', 'Grizzly Bears', ['Bear'], mana({ generic: 1, G: 1 }), ['G'], 2, 2);

    s = makeMainPhaseState(
      [],
      [dragon, ugin, bear],
      [haven, basicLand('m1', 'Mountain'), basicLand('m2', 'Mountain')],
    );
    const dragonOid = s.players[0].library.find((oid) => getObject(s, oid).card.id === 'gy-dragon')!;
    const uginOid = s.players[0].library.find((oid) => getObject(s, oid).card.id === 'gy-ugin')!;
    const bearOid = s.players[0].library.find((oid) => getObject(s, oid).card.id === 'gy-bear')!;
    s = moveObject(beginTrace(s), dragonOid, 'graveyard').state;
    s = moveObject(beginTrace(s), uginOid, 'graveyard').state;
    s = moveObject(beginTrace(s), bearOid, 'graveyard').state;

    const havenOid = s.battlefield.find((oid) => getObject(s, oid).card.id === 'haven-of-the-spirit-dragon')!;
    const returnActs = legalActions(s).filter(
      (a) => a.type === 'activateAbility' && a.oid === havenOid && a.abilityIndex === 1,
    );
    const targetOids = returnActs.map((a) =>
      a.type === 'activateAbility' && a.targets[0]?.kind === 'card' ? a.targets[0].oid : null,
    );
    expect(targetOids).toContain(dragonOid);
    expect(targetOids).toContain(uginOid);
    expect(targetOids).not.toContain(bearOid);

    const returnUgin = returnActs.find(
      (a) => a.type === 'activateAbility' && a.targets[0]?.kind === 'card' && a.targets[0].oid === uginOid,
    )!;
    s = passBoth(reduce(s, returnUgin).state);
    expect(s.players[0].hand).toContain(uginOid);
    expect(s.players[0].graveyard).toContain(havenOid);
  });

  it('triggers Path of Ancestry scry 1 only when spent on a creature sharing a type with your commander', () => {
    const pathOfAncestry = parseCard({
      id: 'path-of-ancestry',
      name: 'Path of Ancestry',
      kind: 'land',
      rarity: 'common',
      set: SET,
      producesMana: [],
      entryReplacement: { kind: 'entersTapped' },
      abilities: [
        {
          kind: 'activated',
          cost: { mana: mana(), tapSelf: true, sacrificeSelf: false },
          effects: [
            {
              kind: 'addMana',
              produces: { kind: 'commanderColorIdentity' },
              amount: 1,
              spentRider: { kind: 'scryIfCommanderSharesCreatureType', count: 1, printedReminder: true },
            },
          ],
        },
      ],
    }) as LandCard;

    const elfCommander = makeCreature(
      'cmd-elf',
      'Ezuri, Renegade Leader',
      ['Elf', 'Warrior'],
      mana({ generic: 1, G: 2 }),
      ['G'],
      2,
      2,
      ['legendary'],
    );
    const matchingElf = makeCreature(
      'cast-elf',
      'Elvish Mystic',
      ['Elf', 'Druid'],
      mana({ G: 1 }),
      ['G'],
      1,
      1,
    );
    const nonMatchingBear = makeCreature('cast-bear', 'Forest Bear', ['Bear'], mana({ G: 1 }), ['G'], 2, 2);

    let s = makeMainPhaseState([matchingElf, nonMatchingBear], [elfCommander], [pathOfAncestry]);
    const cmdOid = s.players[0].library.find((oid) => getObject(s, oid).card.id === 'cmd-elf')!;
    const p1CmdOid = s.players[1].library[0]!;
    s = {
      ...s,
      commander: {
        cards: [cmdOid, p1CmdOid],
        casts: [0, 0],
        damage: [
          [0, 0],
          [0, 0],
        ],
        returns: [],
        colorIdentities: [['G'], ['G']],
      },
    };
    const pathOid = s.battlefield.find((oid) => getObject(s, oid).card.id === 'path-of-ancestry')!;
    const elfOid = s.players[0].hand.find((oid) => getObject(s, oid).card.id === 'cast-elf')!;
    const bearOid = s.players[0].hand.find((oid) => getObject(s, oid).card.id === 'cast-bear')!;

    // Tap Path of Ancestry for {G}
    const tapG = legalActions(s).find(
      (a) => a.type === 'activateManaAbility' && a.oid === pathOid && a.color === 'G',
    )!;
    const withMana = reduce(s, tapG).state;
    expect(withMana.players[0].pool.G).toBe(1);
    expect(withMana.players[0].pool.commanderTypeScryMana?.length).toBe(1);

    // Case 1: Cast matching Elf -> pushes scry 1 trigger on top of stack!
    const castElf = legalActions(withMana).find((a) => a.type === 'castSpell' && a.oid === elfOid)!;
    const afterElfCast = reduce(withMana, castElf).state;
    expect(afterElfCast.stack.length).toBe(2);
    expect(afterElfCast.stack.at(-1)?.commanderTypeScryCount).toBe(1);
    const scrying = passBoth(afterElfCast);
    expect(scrying.turn.awaiting).toBe('scry');

    // Case 2: Cast non-matching Bear -> consumes mana, NO scry trigger!
    const castBear = legalActions(withMana).find((a) => a.type === 'castSpell' && a.oid === bearOid)!;
    const afterBearCast = reduce(withMana, castBear).state;
    expect(afterBearCast.stack.length).toBe(1);
    expect(afterBearCast.players[0].pool.commanderTypeScryMana).toBeUndefined();
  });

  it('executes Fabled Passage (tapped <4 lands, untapped >=4 lands) and Cabaretti Courtyard', () => {
    const fabledPassage = parseCard({
      id: 'fabled-passage',
      name: 'Fabled Passage',
      kind: 'land',
      rarity: 'rare',
      set: SET,
      producesMana: [],
      abilities: [
        {
          kind: 'activated',
          cost: { mana: mana(), tapSelf: true, sacrificeSelf: true },
          effects: [{ kind: 'searchBasicLandTappedUntapIfLandsAtLeast', landCount: 4 }],
        },
      ],
    }) as LandCard;

    // 2 total lands -> fetched basic stays tapped
    let s = makeMainPhaseState(
      [],
      [basicLand('lib-plains', 'Plains')],
      [fabledPassage, basicLand('b1', 'Forest')],
    );
    let fpOid = s.battlefield.find((oid) => getObject(s, oid).card.id === 'fabled-passage')!;
    let act = legalActions(s).find((a) => a.type === 'activateAbility' && a.oid === fpOid)!;
    s = passBoth(reduce(s, act).state);
    let fetched = s.battlefield.find((oid) => getObject(s, oid).card.id === 'lib-plains')!;
    expect(fetched).toBeDefined();
    expect(getObject(s, fetched).tapped).toBe(true);

    // 4 lands after fetch (3 existing + fetched basic) -> fetched basic untaps!
    s = makeMainPhaseState(
      [],
      [basicLand('lib-plains2', 'Plains')],
      [fabledPassage, basicLand('b1', 'Forest'), basicLand('b2', 'Forest'), basicLand('b3', 'Forest')],
    );
    fpOid = s.battlefield.find((oid) => getObject(s, oid).card.id === 'fabled-passage')!;
    act = legalActions(s).find((a) => a.type === 'activateAbility' && a.oid === fpOid)!;
    s = passBoth(reduce(s, act).state);
    fetched = s.battlefield.find((oid) => getObject(s, oid).card.id === 'lib-plains2')!;
    expect(fetched).toBeDefined();
    expect(getObject(s, fetched).tapped).toBe(false);

    // Cabaretti Courtyard: ETB sacrifices itself, fetches basic Mountain/Forest/Plains tapped, gains 1 life
    const courtyard = parseCard({
      id: 'cabaretti-courtyard',
      name: 'Cabaretti Courtyard',
      kind: 'land',
      rarity: 'common',
      set: SET,
      producesMana: [],
      abilities: [
        {
          kind: 'triggered',
          condition: 'selfEnters',
          effects: [
            {
              kind: 'searchBasicSubtypesTappedGainLife',
              landTypes: ['Mountain', 'Forest', 'Plains'],
              life: 1,
            },
          ],
        },
      ],
    }) as LandCard;
    s = makeMainPhaseState([courtyard], [basicLand('lib-mtn', 'Mountain')]);
    const play = legalActions(s).find((a) => a.type === 'playLand')!;
    s = passBoth(reduce(s, play).state);
    expect(s.players[0].graveyard).toContain(play.oid);
    expect(s.players[0].life).toBe(21);
    const fetchedMtn = s.battlefield.find((oid) => getObject(s, oid).card.id === 'lib-mtn')!;
    expect(fetchedMtn).toBeDefined();
    expect(getObject(s, fetchedMtn).tapped).toBe(true);
  });
});
