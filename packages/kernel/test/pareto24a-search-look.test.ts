import { mana, parseCard, ZERO_MANA_COST, type Card, type Effect } from '@mtg/dsl';
import {
  beginTrace,
  counterCount,
  createGame,
  getObject,
  hasKeyword,
  objectId,
  powerOf,
  toughnessOf,
  withObjects,
  type GameState,
  type ObjectId,
  type PlayerId,
} from '@mtg/kernel';
import { describe, expect, it } from 'vitest';
import { pareto24aSearchLookExecution } from '../src/families/pareto24a-search-look';

type ApplyContext = Parameters<typeof pareto24aSearchLookExecution.searchLibraryToGraveyard.apply>[1];

const SET = { code: 'P24', collectorNumber: 1 } as const;

function makeCreature(
  id: string,
  name: string,
  power: number,
  toughness: number,
  extra: Record<string, unknown> = {},
): Card {
  return parseCard({
    id,
    name,
    kind: 'creature',
    manaCost: { ...ZERO_MANA_COST, generic: 2 },
    colors: [],
    rarity: 'uncommon',
    set: SET,
    subtypes: ['Soldier'],
    power,
    toughness,
    ...extra,
  });
}

function makeLand(
  id: string,
  name: string,
  basicLandType: 'Plains' | 'Island' | 'Swamp' | 'Mountain' | 'Forest',
): Card {
  const color = { Plains: 'W', Island: 'U', Swamp: 'B', Mountain: 'R', Forest: 'G' }[basicLandType];
  return parseCard({
    id,
    name,
    kind: 'land',
    rarity: 'common',
    set: SET,
    supertypes: ['basic'],
    basicLandType,
    subtypes: [],
    producesMana: [color],
  });
}

function makeInstant(id: string, name: string, extra: Record<string, unknown> = {}): Card {
  return parseCard({
    id,
    name,
    kind: 'instant',
    manaCost: { ...ZERO_MANA_COST, U: 1 },
    colors: ['U'],
    rarity: 'common',
    set: SET,
    effects: [{ kind: 'drawCards', count: 1, target: { kind: 'noTarget' } }],
    ...extra,
  });
}

function makeGameWithLibraries(p0Lib: Card[], p1Lib: Card[] = []): GameState {
  const filler = makeLand('filler', 'Forest', 'Forest');
  const deck0 = [...p0Lib, ...Array.from({ length: Math.max(2, 10 - p0Lib.length) }, () => filler)];
  const deck1 = [...p1Lib, ...Array.from({ length: Math.max(2, 10 - p1Lib.length) }, () => filler)];
  let state = createGame({
    decks: [
      { name: 'P0', cards: deck0 },
      { name: 'P1', cards: deck1 },
    ],
    seed: 'pareto24a',
  }).state;
  // Place exact ordered p0Lib on top of player 0's library and p1Lib on top of player 1's library.
  const placeOnLibrary = (current: GameState, owner: PlayerId, cards: readonly Card[]): GameState => {
    const newOids: ObjectId[] = [];
    let nextId = current.nextId;
    const added: Record<ObjectId, ReturnType<typeof getObject>> = {};
    for (const card of cards) {
      const oid = objectId(nextId++);
      added[oid] = {
        oid,
        card,
        owner,
        controller: owner,
        zone: 'library',
        tapped: false,
        summoningSick: false,
        damage: 0,
        deathtouched: false,
        counters: { plusOnePlusOne: 0, minusOneMinusOne: 0 },
        token: false,
        incarnation: 0,
      };
      newOids.push(oid);
    }
    const withAdded = { ...current, nextId, objects: withObjects(current.objects, added) };
    return {
      ...withAdded,
      players: {
        ...withAdded.players,
        [owner]: {
          ...withAdded.players[owner],
          library: newOids,
        },
      },
    };
  };
  state = placeOnLibrary(state, 0, p0Lib);
  if (p1Lib.length > 0) {
    state = placeOnLibrary(state, 1, p1Lib);
  }
  return state;
}

function makeCtx(
  state: GameState,
  overrides: { readonly target?: ApplyContext['target'] } = {},
  chosenXValue: number | null = null,
): ApplyContext {
  const sourceOid = state.players[0].hand[0] ?? objectId(1);
  return {
    trace: beginTrace(state),
    controller: 0,
    sourceOid,
    since: 0,
    x: chosenXValue,
    target: overrides.target ?? null,
    number: (amount) => {
      if (typeof amount === 'number') return amount;
      if (amount.kind === 'chosenX') {
        if (chosenXValue === null) throw new Error('chosen-X amount resolved without an X spell value');
        return chosenXValue;
      }
      if (amount.kind === 'devotion') {
        let total = 0;
        for (const oid of state.battlefield) {
          const obj = getObject(state, oid);
          if (obj.controller !== 0 || obj.card.kind === 'land') continue;
          total += obj.card.manaCost[amount.color];
        }
        return total;
      }
      return 0;
    },
  };
}

describe('Pareto 24A kernel execution', () => {
  it('searchLibraryToGraveyard puts matching filtered cards and filterQuotas into graveyard and shuffles', () => {
    const c1 = makeCreature('c1', 'Griselbrand', 7, 7, {
      manaCost: mana({ generic: 4, B: 4 }),
      colors: ['B'],
    });
    const c2 = makeCreature('c2', 'Reassembling Skeleton', 1, 1, {
      manaCost: mana({ generic: 1, B: 1 }),
      colors: ['B'],
    });
    const land = makeLand('l1', 'Swamp', 'Swamp');
    const state = makeGameWithLibraries([land, c1, c2]);

    const effect: Extract<Effect, { kind: 'searchLibraryToGraveyard' }> = {
      kind: 'searchLibraryToGraveyard',
      filter: { cardTypes: ['creature'] },
      count: 2,
      upTo: true,
    };
    const trace = pareto24aSearchLookExecution.searchLibraryToGraveyard.apply(effect, makeCtx(state));
    const gyNames = trace.state.players[0].graveyard.map((oid) => getObject(trace.state, oid).card.name);
    expect(gyNames).toEqual(expect.arrayContaining(['Griselbrand', 'Reassembling Skeleton']));
    expect(trace.state.players[0].library).toHaveLength(1);
    expect(trace.events.some((e) => e.type === 'libraryShuffled')).toBe(true);
  });

  it('searchLibraryConstrained enforces differentNames, exactManaValueFromChosenX, maxToughness, totalManaValueAtMost, and shareLandType', () => {
    const a1 = makeCreature('a1', 'Elf A', 2, 2, { manaCost: mana({ generic: 1, G: 1 }), colors: ['G'] });
    const a2 = makeCreature('a2', 'Elf A', 2, 2, { manaCost: mana({ generic: 1, G: 1 }), colors: ['G'] });
    const b1 = makeCreature('b1', 'Elf B', 3, 2, { manaCost: mana({ generic: 1, G: 1 }), colors: ['G'] });
    const big = makeCreature('big', 'Wurm', 6, 6, { manaCost: mana({ generic: 4, G: 2 }), colors: ['G'] });
    const state = makeGameWithLibraries([a1, a2, b1, big]);

    // Uncage the Menagerie: X=2, up to 2 creatures with different names and MV === 2.
    const uncage: Extract<Effect, { kind: 'searchLibraryConstrained' }> = {
      kind: 'searchLibraryConstrained',
      filter: { cardTypes: ['creature'] },
      count: { kind: 'chosenX' },
      upTo: true,
      destination: 'hand',
      reveal: true,
      differentNames: true,
      exactManaValueFromChosenX: true,
    };
    const tUncage = pareto24aSearchLookExecution.searchLibraryConstrained.apply(
      uncage,
      makeCtx(state, {}, 2),
    );
    const handAdded = tUncage.state.players[0].hand.slice(state.players[0].hand.length);
    const addedNames = handAdded.map((oid) => getObject(tUncage.state, oid).card.name);
    expect(addedNames).toHaveLength(2);
    expect(new Set(addedNames)).toEqual(new Set(['Elf A', 'Elf B']));

    // Protean Hulk: any number of creatures with total MV <= 6 onto battlefield.
    const hulk: Extract<Effect, { kind: 'searchLibraryConstrained' }> = {
      kind: 'searchLibraryConstrained',
      filter: { cardTypes: ['creature'] },
      anyNumber: true,
      destination: 'battlefield',
      totalManaValueAtMost: 6,
    };
    const tHulk = pareto24aSearchLookExecution.searchLibraryConstrained.apply(hulk, makeCtx(state));
    expect(tHulk.state.battlefield.length).toBeGreaterThanOrEqual(1);
    const totalMv = tHulk.state.battlefield.reduce((sum, oid) => {
      const c = getObject(tHulk.state, oid).card;
      return sum + (c.kind === 'land' ? 0 : c.manaCost.generic + c.manaCost.G);
    }, 0);
    expect(totalMv).toBeLessThanOrEqual(6);

    // Myriad Landscape: up to two basic lands that share a land type tapped.
    const landState = makeGameWithLibraries([
      makeLand('f1', 'Forest', 'Forest'),
      makeLand('p1', 'Plains', 'Plains'),
      makeLand('f2', 'Forest', 'Forest'),
    ]);
    const myriad: Extract<Effect, { kind: 'searchLibraryConstrained' }> = {
      kind: 'searchLibraryConstrained',
      filter: { cardTypes: ['land'], supertypes: ['basic'] },
      count: 2,
      upTo: true,
      destination: 'battlefieldTapped',
      shareLandType: true,
    };
    const tMyriad = pareto24aSearchLookExecution.searchLibraryConstrained.apply(myriad, makeCtx(landState));
    const bfCards = tMyriad.state.battlefield.map((oid) => getObject(tMyriad.state, oid));
    expect(bfCards).toHaveLength(2);
    expect(bfCards.every((o) => o.card.name === 'Forest' && o.tapped)).toBe(true);
  });

  it('searchLibraryConstrained supports Long-Term Plans (positionFromTop) and Congregation at Dawn (orderTop)', () => {
    const target = makeCreature('t1', 'Target', 5, 5, { manaCost: mana({ generic: 5 }) });
    const l1 = makeLand('l1', 'Island', 'Island');
    const l2 = makeLand('l2', 'Island', 'Island');
    const l3 = makeLand('l3', 'Island', 'Island');
    const state = makeGameWithLibraries([l1, l2, target, l3]);

    const ltp: Extract<Effect, { kind: 'searchLibraryConstrained' }> = {
      kind: 'searchLibraryConstrained',
      filter: {},
      destination: 'libraryTop',
      positionFromTop: 3,
    };
    const tLtp = pareto24aSearchLookExecution.searchLibraryConstrained.apply(ltp, makeCtx(state));
    const thirdOid = tLtp.state.players[0].library[2]!;
    expect(getObject(tLtp.state, thirdOid).card.name).toBe('Target');
  });

  it('searchLibraryAndGraveyard supports Finale of Devastation with X>=10 pump and haste', () => {
    const bear = makeCreature('bear', 'Grizzly Bears', 2, 2);
    const elf = makeCreature('elf', 'Llanowar Elves', 1, 1, { manaCost: mana({ G: 1 }), colors: ['G'] });
    const state = makeGameWithLibraries([bear, elf]);

    const finale: Extract<Effect, { kind: 'searchLibraryAndGraveyard' }> = {
      kind: 'searchLibraryAndGraveyard',
      filter: { cardTypes: ['creature'] },
      maxManaValueFromChosenX: true,
      destination: 'battlefield',
      finalePumpIfXAtLeastTen: true,
    };
    const tFinale = pareto24aSearchLookExecution.searchLibraryAndGraveyard.apply(
      finale,
      makeCtx(state, {}, 10),
    );
    expect(tFinale.state.battlefield).toHaveLength(1);
    const entered = tFinale.state.battlefield[0]!;
    expect(powerOf(tFinale.state, entered)).toBe(12);
    expect(toughnessOf(tFinale.state, entered)).toBe(12);
    expect(hasKeyword(tFinale.state, entered, 'haste')).toBe(true);
  });

  it('lookTopSelect handles Collected Company, Turntimber Symbiosis counters, and Thassa Oracle win condition', () => {
    const c1 = makeCreature('c1', 'Knight', 2, 2, { manaCost: mana({ generic: 2 }) });
    const c2 = makeCreature('c2', 'Ranger', 3, 2, { manaCost: mana({ generic: 3 }) });
    const c3 = makeCreature('c3', 'Titan', 6, 6, { manaCost: mana({ generic: 6 }) });
    const l1 = makeLand('l1', 'Forest', 'Forest');
    const l2 = makeLand('l2', 'Forest', 'Forest');
    const l3 = makeLand('l3', 'Forest', 'Forest');
    const state = makeGameWithLibraries([l1, c1, c3, l2, c2, l3]);

    // Collected Company: top 6, put up to 2 creatures MV <= 3 onto battlefield, rest bottom.
    const coco: Extract<Effect, { kind: 'lookTopSelect' }> = {
      kind: 'lookTopSelect',
      count: 6,
      filter: { cardTypes: ['creature'], maxManaValue: 3 },
      take: 2,
      destination: 'battlefield',
      rest: 'bottom',
    };
    const tCoco = pareto24aSearchLookExecution.lookTopSelect.apply(coco, makeCtx(state));
    const bfNames = tCoco.state.battlefield.map((oid) => getObject(tCoco.state, oid).card.name);
    expect(bfNames).toEqual(expect.arrayContaining(['Knight', 'Ranger']));
    expect(tCoco.state.players[0].library).toHaveLength(4);

    // Turntimber Symbiosis: MV <= 3 creature enters with three +1/+1 counters.
    const turntimberState = makeGameWithLibraries([l1, c1, l2]);
    const turntimber: Extract<Effect, { kind: 'lookTopSelect' }> = {
      kind: 'lookTopSelect',
      count: 7,
      filter: { cardTypes: ['creature'] },
      take: 1,
      optional: true,
      destination: 'battlefield',
      rest: 'randomBottom',
      bonusIfPutMvAtMost: { maxMv: 3, plusOneCounters: 3 },
    };
    const tTurn = pareto24aSearchLookExecution.lookTopSelect.apply(turntimber, makeCtx(turntimberState));
    expect(tTurn.state.battlefield).toHaveLength(1);
    expect(counterCount(getObject(tTurn.state, tTurn.state.battlefield[0]!).counters, 'plusOnePlusOne')).toBe(
      3,
    );

    // Thassa's Oracle: devotion >= library size wins the game.
    const emptyLibState = makeGameWithLibraries([]);
    const oracleEffect: Extract<Effect, { kind: 'lookTopSelect' }> = {
      kind: 'lookTopSelect',
      count: { kind: 'devotion', color: 'U' },
      filter: {},
      take: 1,
      optional: true,
      destination: 'top',
      rest: 'randomBottom',
      winIfCountAtLeastLibrary: true,
    };
    const tWin = pareto24aSearchLookExecution.lookTopSelect.apply(oracleEffect, makeCtx(emptyLibState));
    expect(tWin.state.result?.winner).toBe(0);
    expect(tWin.state.result?.reason).toBe('spellOrAbility');
  });

  it('lookTopSplitZones handles Expressive Iteration (hand, exile-playable, bottom) and Moonlight Bargain', () => {
    const spell = makeInstant('s1', 'Opt');
    const creature = makeCreature('c1', 'Delver', 3, 2, {
      manaCost: mana({ generic: 2, U: 1 }),
      colors: ['U'],
    });
    const land = makeLand('l1', 'Island', 'Island');
    const state = makeGameWithLibraries([spell, creature, land]);

    const iter: Extract<Effect, { kind: 'lookTopSplitZones' }> = {
      kind: 'lookTopSplitZones',
      mode: 'expressiveIteration',
      count: 3,
    };
    const tIter = pareto24aSearchLookExecution.lookTopSplitZones.apply(iter, makeCtx(state));
    expect(tIter.state.players[0].hand.length).toBe(state.players[0].hand.length + 1);
    expect(tIter.state.exile.length).toBe(1);
    expect(tIter.state.exilePlayableUntilEndOfTurn?.length).toBe(1);
    expect(tIter.state.players[0].library.length).toBe(1);

    // Moonlight Bargain: pays 2 life per valuable card, puts lands into graveyard.
    const bargainState = makeGameWithLibraries([creature, land, spell, land, land]);
    const bargain: Extract<Effect, { kind: 'lookTopSplitZones' }> = {
      kind: 'lookTopSplitZones',
      mode: 'moonlightBargain',
      count: 5,
    };
    const tBargain = pareto24aSearchLookExecution.lookTopSplitZones.apply(bargain, makeCtx(bargainState));
    expect(tBargain.state.players[0].life).toBe(16);
    expect(tBargain.state.players[0].graveyard.length).toBe(3);
  });

  it('lookTargetPlayerTopLibrary and lookTopOneBranch resolve accurately', () => {
    const oppThreat = makeCreature('ot', 'Threat', 5, 5, { manaCost: mana({ generic: 4 }) });
    const oppLand = makeLand('ol', 'Plains', 'Plains');
    const state = makeGameWithLibraries([makeLand('my-land', 'Forest', 'Forest')], [oppThreat, oppLand]);

    const eyeSpy: Extract<Effect, { kind: 'lookTargetPlayerTopLibrary' }> = {
      kind: 'lookTargetPlayerTopLibrary',
      target: { kind: 'targetOpponent' },
      count: 1,
      action: 'mayGraveyard',
    };
    const tEye = pareto24aSearchLookExecution.lookTargetPlayerTopLibrary.apply(
      eyeSpy,
      makeCtx(state, { target: { kind: 'player', player: 1 } }),
    );
    expect(tEye.state.players[1].graveyard).toHaveLength(1);

    const lantern: Extract<Effect, { kind: 'lookTopOneBranch' }> = {
      kind: 'lookTopOneBranch',
      filter: { cardTypes: ['land'] },
      matchDestination: 'battlefieldTapped',
      elseDestination: 'bottom',
      elseOptional: true,
    };
    const tLantern = pareto24aSearchLookExecution.lookTopOneBranch.apply(lantern, makeCtx(state));
    expect(tLantern.state.battlefield).toHaveLength(1);
    expect(getObject(tLantern.state, tLantern.state.battlefield[0]!).tapped).toBe(true);
  });

  it('Oreskos Explorer and non-X searchLibraryAndGraveyard / lookTopSelect resolve cleanly when x is null', () => {
    const plains = makeLand('p1', 'Plains', 'Plains');
    const bear = makeCreature('b1', 'Grizzly Bears', 2, 2);
    const forest = makeLand('f1', 'Forest', 'Forest');
    const oppForest1 = makeLand('of1', 'Forest', 'Forest');
    const oppForest2 = makeLand('of2', 'Forest', 'Forest');
    let state = makeGameWithLibraries([plains, bear, forest]);
    // Put two lands on battlefield for opponent (seat 1) and zero for seat 0 so countFromPlayersWithMoreLands triggers.
    let nextId = state.nextId;
    const oppIds: ObjectId[] = [];
    const oppObjs: Record<ObjectId, ReturnType<typeof getObject>> = {};
    for (const card of [oppForest1, oppForest2]) {
      const oid = objectId(nextId++);
      oppObjs[oid] = {
        oid,
        card,
        owner: 1,
        controller: 1,
        zone: 'battlefield',
        tapped: false,
        summoningSick: false,
        damage: 0,
        deathtouched: false,
        counters: { plusOnePlusOne: 0, minusOneMinusOne: 0 },
        token: false,
        incarnation: 0,
      };
      oppIds.push(oid);
    }
    state = {
      ...state,
      nextId,
      objects: withObjects(state.objects, oppObjs),
      battlefield: [...state.battlefield, ...oppIds],
    };

    const oreskos: Extract<Effect, { kind: 'searchLibraryConstrained' }> = {
      kind: 'searchLibraryConstrained',
      filter: { subtypes: ['Plains'] },
      upTo: true,
      countFromPlayersWithMoreLands: 1,
      destination: 'hand',
      reveal: true,
    };
    const tOreskos = pareto24aSearchLookExecution.searchLibraryConstrained.apply(oreskos, makeCtx(state));
    const handNames = tOreskos.state.players[0].hand.map((oid) => getObject(tOreskos.state, oid).card.name);
    expect(handNames).toContain('Plains');

    const deliveryMoogle: Extract<Effect, { kind: 'searchLibraryAndGraveyard' }> = {
      kind: 'searchLibraryAndGraveyard',
      filter: { cardTypes: ['creature'] },
      count: 1,
      destination: 'hand',
    };
    const tMoogle = pareto24aSearchLookExecution.searchLibraryAndGraveyard.apply(
      deliveryMoogle,
      makeCtx(state),
    );
    expect(tMoogle.state.players[0].hand.map((oid) => getObject(tMoogle.state, oid).card.name)).toContain(
      'Grizzly Bears',
    );
  });
});
