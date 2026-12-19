import { describe, expect, it } from 'vitest';
import { BASIC_LAND_TYPES, basicLand } from '@mtg/dsl';
import type { Card, CreatureCard, ManaCost } from '@mtg/dsl';
import {
  agentView,
  createGame,
  lookupObject,
  pendingDecision,
  reduce,
  validateAction,
  withObjects,
} from '@mtg/kernel';
import type { Action, GameSetup, GameState, PlayerAgent } from '@mtg/kernel';
import {
  bestMomirX,
  chooseActivation,
  chooseLandDrop,
  chooseMomirActivation,
  decideGreedy,
  decideStrong,
  DEFAULT_GREEDY_CONFIG,
  greedyBot,
  momirTargetLands,
  plannedMomirManaReserve,
  shouldClimbPastTarget,
  STRONG_BOT_CONFIG,
  strongBot,
} from '../src';

function mc(parts: Partial<ManaCost>): ManaCost {
  return { generic: 0, W: 0, U: 0, B: 0, R: 0, G: 0, hasX: false, ...parts };
}

function vanillaCreature(
  id: string,
  name: string,
  mv: number,
  power: number,
  toughness: number,
): CreatureCard {
  return {
    id,
    name,
    kind: 'creature',
    manaCost: mc({ generic: mv }),
    costReduction: null,
    supertypes: [],
    colors: [],
    artifact: false,
    rarity: 'common',
    set: { code: 'MOM', collectorNumber: 1 },
    effects: [],
    power,
    toughness,
    subtypes: ['Beast'],
    keywords: [],
    abilities: [],
  };
}

function makeStandardPool(maxMv = 8): CreatureCard[] {
  const pool: CreatureCard[] = [];
  for (let mv = 1; mv <= maxMv; mv += 1) {
    pool.push(vanillaCreature(`momir-${mv}`, `Momir ${mv}-Drop`, mv, mv, mv));
  }
  return pool;
}

function fiveColorMomirDeck(): Card[] {
  return BASIC_LAND_TYPES.map((type, index) => basicLand(type, 'MOM', index + 1)).flatMap((card) =>
    Array.from({ length: 12 }, () => card),
  );
}

function runMomirGame(
  agents: readonly [PlayerAgent, PlayerAgent],
  setup: GameSetup,
): { readonly state: GameState; readonly illegal: readonly string[]; readonly actions: readonly Action[] } {
  let { state } = createGame(setup);
  const illegal: string[] = [];
  const actions: Action[] = [];
  for (let steps = 0; steps < 5000 && state.result === null; steps += 1) {
    const decision = pendingDecision(state);
    if (decision === null) break;
    const action = agents[decision.player].decide(
      agentView(state, decision.player, decision, `step-${steps}`),
    );
    const check = validateAction(state, action);
    if (check !== null) {
      illegal.push(check);
      break;
    }
    actions.push(action);
    state = reduce(state, action).state;
  }
  return { state, illegal, actions };
}

describe('Momir Basic bot policies', () => {
  it('plays lands past saturationLands (6) up to targetLands (8) and holds single-card hands at target', () => {
    const pool = makeStandardPool(8);
    expect(momirTargetLands(pool)).toBe(8);

    const deck = fiveColorMomirDeck();
    const { state } = createGame({
      seed: 'momir-land-target',
      decks: [
        { name: 'A', cards: deck },
        { name: 'B', cards: deck },
      ],
      momirPool: pool,
      startingPlayer: 0,
    });

    // Put 6 lands on battlefield for player 0 and 2 lands in hand.
    const handOids = state.players[0].hand;
    const toBattlefield = handOids.slice(0, 6);
    const remainingHand = handOids.slice(6);
    let nextObjects = state.objects;
    for (const oid of toBattlefield) {
      nextObjects = withObjects(nextObjects, {
        [oid]: { ...lookupObject(nextObjects, oid)!, zone: 'battlefield', tapped: false },
      });
    }
    const atSixLands = {
      ...state,
      objects: nextObjects,
      battlefield: [...state.battlefield, ...toBattlefield],
      players: [{ ...state.players[0], hand: remainingHand }, state.players[1]] as typeof state.players,
    };

    const options6: Extract<Action, { type: 'playLand' }>[] = remainingHand.map((oid) => ({
      type: 'playLand',
      player: 0,
      oid,
    }));
    // Below target (6 < 8): must play a land even though 6 === saturationLands.
    expect(chooseLandDrop(atSixLands, 0, options6, DEFAULT_GREEDY_CONFIG.land)).not.toBeNull();

    // Put 8 lands on battlefield and 1 card in hand: must HOLD the land for Momir.
    const extraLands = state.players[0].library.slice(0, 2);
    let objects8 = nextObjects;
    for (const oid of extraLands) {
      objects8 = withObjects(objects8, {
        [oid]: { ...lookupObject(objects8, oid)!, zone: 'battlefield', tapped: false },
      });
    }
    const atEightLands = {
      ...atSixLands,
      objects: objects8,
      battlefield: [...atSixLands.battlefield, ...extraLands],
      players: [
        {
          ...state.players[0],
          hand: remainingHand.slice(0, 1),
          library: state.players[0].library.slice(2),
        },
        state.players[1],
      ] as typeof state.players,
    };
    const options8: Extract<Action, { type: 'playLand' }>[] = atEightLands.players[0].hand.map((oid) => ({
      type: 'playLand',
      player: 0,
      oid,
    }));
    expect(chooseLandDrop(atEightLands, 0, options8, DEFAULT_GREEDY_CONFIG.land)).toBeNull();

    // With a 9-drop that has strictly higher EV and 2 cards in hand, climb past 8.
    const poolWith9 = [...pool, vanillaCreature('momir-9', 'Momir 9-Drop', 9, 9, 9)];
    expect(shouldClimbPastTarget(poolWith9, 8)).toBe(true);
    const atEightWithTwoCards = {
      ...atEightLands,
      momir: { ...atEightLands.momir!, pool: poolWith9 },
      players: [
        {
          ...atEightLands.players[0],
          hand: [...atEightLands.players[0].hand, state.players[0].library[2]!],
        },
        state.players[1],
      ] as typeof state.players,
    };
    const optionsClimb: Extract<Action, { type: 'playLand' }>[] = atEightWithTwoCards.players[0].hand.map(
      (oid) => ({ type: 'playLand', player: 0, oid }),
    );
    expect(chooseLandDrop(atEightWithTwoCards, 0, optionsClimb, DEFAULT_GREEDY_CONFIG.land)).not.toBeNull();
  });

  it('prioritizes 5-color WUBRG basic land diversity on land drops', () => {
    const pool = makeStandardPool(8);
    const deck = fiveColorMomirDeck();
    const { state } = createGame({
      seed: 'momir-wubrg',
      decks: [
        { name: 'A', cards: deck },
        { name: 'B', cards: deck },
      ],
      momirPool: pool,
      startingPlayer: 0,
    });

    // Find one Plains and one Island in player 0's objects.
    const allOids = [...state.players[0].hand, ...state.players[0].library];
    const plainsOid1 = allOids.find((oid) => lookupObject(state.objects, oid)?.card.name === 'Plains')!;
    const plainsOid2 = allOids.find(
      (oid) => oid !== plainsOid1 && lookupObject(state.objects, oid)?.card.name === 'Plains',
    )!;
    const islandOid = allOids.find((oid) => lookupObject(state.objects, oid)?.card.name === 'Island')!;

    const nextObjects = withObjects(state.objects, {
      [plainsOid1]: { ...lookupObject(state.objects, plainsOid1)!, zone: 'battlefield', tapped: false },
      [plainsOid2]: { ...lookupObject(state.objects, plainsOid2)!, zone: 'hand' },
      [islandOid]: { ...lookupObject(state.objects, islandOid)!, zone: 'hand' },
    });
    const testState = {
      ...state,
      objects: nextObjects,
      battlefield: [plainsOid1],
      players: [
        { ...state.players[0], hand: [plainsOid2, islandOid] },
        state.players[1],
      ] as typeof state.players,
    };

    const chosen = chooseLandDrop(
      testState,
      0,
      [
        { type: 'playLand', player: 0, oid: plainsOid2 },
        { type: 'playLand', player: 0, oid: islandOid },
      ],
      DEFAULT_GREEDY_CONFIG.land,
    );
    expect(chosen?.oid).toBe(islandOid);
  });

  it('enforces Momir card economy: on the play skips T1-T2 and activates T3+; on the draw skips T1 and activates T2+', () => {
    const pool = makeStandardPool(8);
    const deck = fiveColorMomirDeck();
    const setup: GameSetup = {
      seed: 'momir-economy-play-draw',
      decks: [
        { name: 'Play', cards: deck },
        { name: 'Draw', cards: deck },
      ],
      momirPool: pool,
      startingPlayer: 0,
      maximumTurns: 8,
    };

    const result = runMomirGame([greedyBot('play'), greedyBot('draw')], setup);
    expect(result.illegal).toEqual([]);

    const p0Activations = result.actions.filter(
      (a): a is Extract<Action, { type: 'activateMomir' }> => a.type === 'activateMomir' && a.player === 0,
    );
    const p1Activations = result.actions.filter(
      (a): a is Extract<Action, { type: 'activateMomir' }> => a.type === 'activateMomir' && a.player === 1,
    );
    // On the play (player 0): first activation is X=3 (skips T1 and T2).
    expect(p0Activations[0]?.x).toBe(3);
    // On the draw (player 1): first activation is X=2 (skips T1).
    expect(p1Activations[0]?.x).toBe(2);
  });

  it('avoids trap MVs (e.g. Phage the Untouchable at MV 7) and weak high MVs via pool EV', () => {
    const phage: CreatureCard = {
      id: 'phage',
      name: 'Phage the Untouchable',
      kind: 'creature',
      manaCost: mc({ generic: 3, B: 4 }),
      costReduction: null,
      supertypes: ['legendary'],
      colors: ['B'],
      artifact: false,
      rarity: 'rare',
      set: { code: 'MOM', collectorNumber: 1 },
      effects: [],
      power: 4,
      toughness: 4,
      subtypes: ['Avatar', 'Minion'],
      keywords: [],
      abilities: [],
    };
    const pool: CreatureCard[] = [
      vanillaCreature('m6', 'Six-Drop', 6, 6, 6),
      phage,
      vanillaCreature('m8', 'Weak Eight-Drop', 8, 1, 1),
    ];

    const options: Extract<Action, { type: 'activateMomir' }>[] = [
      { type: 'activateMomir', player: 0, x: 6, discard: 'o1' },
      { type: 'activateMomir', player: 0, x: 7, discard: 'o1' },
      { type: 'activateMomir', player: 0, x: 8, discard: 'o1' },
    ];
    expect(bestMomirX(pool, options, 2)).toBe(6);
    expect(momirTargetLands(pool)).toBe(6);
  });

  it('activates early under board pressure (emergency valve) when opponent has >= 3 power and we have 0 creatures', () => {
    const pool = makeStandardPool(8);
    const deck = fiveColorMomirDeck();
    const { state } = createGame({
      seed: 'momir-emergency',
      decks: [
        { name: 'A', cards: deck },
        { name: 'B', cards: deck },
      ],
      momirPool: pool,
      startingPlayer: 0,
    });

    // Player 0 has 2 lands, 6 cards in hand (economy 6+2=8 < 9, normally skips),
    // but opponent has a 4/4 creature on the battlefield.
    const landOids = state.players[0].hand.slice(0, 2);
    const handOids = state.players[0].hand.slice(2);
    const oppThreatId = 'opp-threat-1';
    const oppThreatCard = vanillaCreature('threat', 'Big Threat', 4, 4, 4);
    const nextObjects = withObjects(state.objects, {
      [landOids[0]!]: { ...lookupObject(state.objects, landOids[0]!)!, zone: 'battlefield', tapped: false },
      [landOids[1]!]: { ...lookupObject(state.objects, landOids[1]!)!, zone: 'battlefield', tapped: false },
      [oppThreatId]: {
        oid: oppThreatId,
        card: oppThreatCard,
        owner: 1,
        controller: 1,
        zone: 'battlefield',
        tapped: false,
        damage: 0,
        deathtouched: false,
        summoningSick: false,
        counters: { plusOnePlusOne: 0, minusOneMinusOne: 0 },
        token: true,
      },
    });
    const pressuredState = {
      ...state,
      objects: nextObjects,
      battlefield: [landOids[0]!, landOids[1]!, oppThreatId],
      players: [{ ...state.players[0], hand: handOids }, state.players[1]] as typeof state.players,
    };

    const view = agentView(
      pressuredState,
      0,
      {
        kind: 'priority',
        player: 0,
        complete: true,
        options: [
          { type: 'activateMomir', player: 0, x: 2, discard: handOids[0]! },
          { type: 'passPriority', player: 0 },
        ],
      },
      'emergency-test',
    );
    const chosen = chooseMomirActivation(view);
    expect(chosen?.type).toBe('activateMomir');
    expect(chosen?.x).toBe(2);
  });

  it('reserves mana on own turn before Momir: holds {U} token-maker in upkeep/main to activate Momir for X=3', () => {
    const pool = makeStandardPool(8);
    const deck = fiveColorMomirDeck();
    const { state } = createGame({
      seed: 'momir-homunculus-reserve',
      decks: [
        { name: 'A', cards: deck },
        { name: 'B', cards: deck },
      ],
      momirPool: pool,
      startingPlayer: 0,
    });

    // Give player 0: 3 untapped Islands, 6 cards in hand (economy 6+3=9 >= 9),
    // and a creature with "{U}: Create a 1/1 Homunculus token."
    const islandCard = basicLand('Island', 'MOM', 2);
    const homunculusMaker: CreatureCard = {
      id: 'homunculus-maker',
      name: 'Homunculus Maker',
      kind: 'creature',
      manaCost: mc({ generic: 1, U: 1 }),
      costReduction: null,
      supertypes: [],
      colors: ['U'],
      artifact: false,
      rarity: 'common',
      set: { code: 'MOM', collectorNumber: 1 },
      effects: [],
      power: 1,
      toughness: 1,
      subtypes: ['Wizard'],
      keywords: [],
      abilities: [
        {
          kind: 'activated',
          cost: { mana: mc({ U: 1 }), tapSelf: false, sacrificeSelf: false },
          effects: [
            {
              kind: 'createToken',
              count: 1,
              token: {
                name: 'Homunculus',
                power: 1,
                toughness: 1,
                colors: ['U'],
                subtypes: ['Homunculus'],
                keywords: [],
              },
            },
          ],
        },
      ],
    };

    const landIds = ['u1', 'u2', 'u3'] as const;
    const makerId = 'maker-1';
    const addedEntries: Record<string, ReturnType<typeof lookupObject> & {}> = {};
    for (let i = 0; i < landIds.length; i += 1) {
      const id = landIds[i]!;
      addedEntries[id] = {
        oid: id,
        card: islandCard,
        owner: 0,
        controller: 0,
        zone: 'battlefield',
        tapped: false,
        damage: 0,
        deathtouched: false,
        summoningSick: false,
        counters: { plusOnePlusOne: 0, minusOneMinusOne: 0 },
        token: false,
      };
    }
    addedEntries[makerId] = {
      oid: makerId,
      card: homunculusMaker,
      owner: 0,
      controller: 0,
      zone: 'battlefield',
      tapped: false,
      damage: 0,
      deathtouched: false,
      summoningSick: false,
      counters: { plusOnePlusOne: 0, minusOneMinusOne: 0 },
      token: true,
    };
    const nextObjects = withObjects(state.objects, addedEntries);

    // Upkeep priority window (e.g. responding to an upkeep trigger) before Main Phase 1.
    const upkeepState = {
      ...state,
      turn: { ...state.turn, number: 3, active: 0 as const, step: 'upkeep' as const, landsPlayed: 1 },
      objects: nextObjects,
      battlefield: [...landIds, makerId],
      players: [
        { ...state.players[0], hand: state.players[0].hand.slice(0, 6) },
        state.players[1],
      ] as typeof state.players,
    };

    expect(plannedMomirManaReserve(upkeepState, 0)).toBe(3);

    const activateHomunculus: Action = {
      type: 'activateAbility',
      player: 0,
      oid: makerId,
      abilityIndex: 0,
      targets: [],
      sacrifices: [],
    };
    const pass: Action = { type: 'passPriority', player: 0 };
    const upkeepView = agentView(
      upkeepState,
      0,
      {
        kind: 'priority',
        player: 0,
        complete: true,
        options: [activateHomunculus, pass],
      },
      'upkeep-test',
    );

    // Greedy must NOT spend {U} on the Homunculus token during upkeep.
    expect(chooseActivation(upkeepView, DEFAULT_GREEDY_CONFIG)).toBeNull();
    expect(decideGreedy(upkeepView, DEFAULT_GREEDY_CONFIG)).toEqual(pass);

    // Strong must ALSO hold mana and pass priority instead of activating {U}.
    const knowledge = { ownDeck: deck, opponentPool: deck };
    expect(decideStrong(upkeepView, knowledge, STRONG_BOT_CONFIG)).toEqual(pass);

    // Now in Main Phase 1 with all 3 mana still open: activate Momir for X=3!
    const mainState = {
      ...upkeepState,
      turn: { ...upkeepState.turn, step: 'precombatMain' as const },
    };
    const discardOid = mainState.players[0].hand[0]!;
    const mainView = agentView(
      mainState,
      0,
      {
        kind: 'priority',
        player: 0,
        complete: true,
        options: [
          activateHomunculus,
          { type: 'activateMomir', player: 0, x: 1, discard: discardOid },
          { type: 'activateMomir', player: 0, x: 2, discard: discardOid },
          { type: 'activateMomir', player: 0, x: 3, discard: discardOid },
          pass,
        ],
      },
      'main-test',
    );
    const greedyMain = decideGreedy(mainView, DEFAULT_GREEDY_CONFIG);
    expect(greedyMain.type).toBe('activateMomir');
    if (greedyMain.type === 'activateMomir') expect(greedyMain.x).toBe(3);

    const strongMain = decideStrong(mainView, knowledge, STRONG_BOT_CONFIG);
    expect(strongMain.type).toBe('activateMomir');
    if (strongMain.type === 'activateMomir') expect(strongMain.x).toBe(3);
  });

  it('strong bot never downgrades activateMomir(X=2) to activateMomir(X=1) or passPriority', () => {
    const pool = makeStandardPool(8);
    const deck = fiveColorMomirDeck();
    const { state } = createGame({
      seed: 'momir-strong-no-downgrade',
      decks: [
        { name: 'A', cards: deck },
        { name: 'B', cards: deck },
      ],
      momirPool: pool,
      startingPlayer: 1,
    });
    const knowledge = { ownDeck: deck, opponentPool: deck };
    // Play a short game and verify Strong never activates X=1 when X>=2 is legal.
    const result = runMomirGame([strongBot('strong', knowledge), greedyBot('greedy')], {
      seed: 'momir-strong-no-downgrade-game',
      decks: [
        { name: 'A', cards: deck },
        { name: 'B', cards: deck },
      ],
      momirPool: pool,
      startingPlayer: 1,
      maximumTurns: 8,
    });
    expect(result.illegal).toEqual([]);
    const strongMomir = result.actions.filter(
      (a): a is Extract<Action, { type: 'activateMomir' }> => a.type === 'activateMomir' && a.player === 0,
    );
    expect(strongMomir.length).toBeGreaterThan(0);
    expect(strongMomir.every((a) => a.x >= 2)).toBe(true);
    // Ensure pendingDecision & agentView still work cleanly on initial state.
    const dec = pendingDecision(state);
    expect(dec).not.toBeNull();
    if (dec !== null) {
      expect(agentView(state, dec.player, dec, 'init').player).toBe(dec.player);
    }
  });
});
