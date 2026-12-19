import {
  mana,
  parseCard,
  STANDARD_BLOOD_TOKEN,
  STANDARD_CLUE_TOKEN,
  STANDARD_FOOD_TOKEN,
  STANDARD_POWERSTONE_TOKEN,
  STANDARD_TREASURE_TOKEN,
  ZERO_MANA_COST,
  type Card,
} from '@mtg/dsl';
import {
  applyDamage,
  becomeMonarch,
  beginTrace,
  counterCount,
  createGame,
  createToken,
  getObject,
  hasKeyword,
  isMonarch,
  legalActions,
  monarchOf,
  objectId,
  reduce,
  withObjects,
  type GameState,
  type ObjectId,
  type PlayerId,
} from '@mtg/kernel';
import { describe, expect, it } from 'vitest';
import {
  pareto23cTokensMonarchExecution,
  pareto23cTokensMonarchStepHooks,
} from '../src/families/pareto23c-tokens-monarch';
import { structuredTriggerMatches } from '../src/structured-trigger';

const SET = { code: 'P23', collectorNumber: 1 } as const;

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

function baseState(p0Cards: Card[] = [], p1Cards: Card[] = []): GameState {
  const filler = makeLand('filler', 'Forest', 'Forest');
  const deck0 = [...p0Cards, ...Array.from({ length: Math.max(10, 15 - p0Cards.length) }, () => filler)];
  const deck1 = [...p1Cards, ...Array.from({ length: Math.max(10, 15 - p1Cards.length) }, () => filler)];
  let state = createGame({
    decks: [
      { name: 'P0', cards: deck0 },
      { name: 'P1', cards: deck1 },
    ],
    seed: '23c',
    startingPlayer: 0,
  }).state;
  for (let i = 0; i < 6; i += 1) {
    const keep = legalActions(state).find((a) => a.type === 'keepHand');
    if (!keep) break;
    state = reduce(state, keep).state;
  }
  return state;
}

function putOnBattlefield(
  state: GameState,
  card: Card,
  controller: PlayerId,
  extra: Record<string, unknown> = {},
): { state: GameState; oid: ObjectId } {
  const oid = objectId(state.nextId);
  const obj = {
    oid,
    card,
    owner: controller,
    controller,
    zone: 'battlefield' as const,
    tapped: false,
    summoningSick: false,
    deathtouched: false,
    enteredTurn: 0,
    damage: 0,
    counters: { plusOnePlusOne: 0, minusOneMinusOne: 0 },
    token: false,
    incarnation: 0,
    battlefieldTimestamp: state.nextId,
    ...extra,
  };
  return {
    oid,
    state: {
      ...state,
      nextId: state.nextId + 1,
      objects: withObjects(state.objects, { [oid]: obj }),
      battlefield: [...state.battlefield, oid],
    },
  };
}

function advanceToFirstMain(state: GameState): GameState {
  let s = state;
  for (let i = 0; i < 30 && !(s.turn.step === 'precombatMain' && s.turn.priority === 0); i += 1) {
    const pass = legalActions(s).find((a) => a.type === 'passPriority');
    if (!pass) break;
    s = reduce(s, pass).state;
  }
  return s;
}

describe('Pareto 23C: Predefined Artifact Tokens (Food, Clue, Blood, Treasure, Powerstone)', () => {
  it('activates a Food token ({2}, {T}, Sacrifice: gain 3 life)', () => {
    let state = advanceToFirstMain(baseState());
    const created = createToken(beginTrace(state), 0, STANDARD_FOOD_TOKEN);
    state = created.state;
    const foodOid = state.battlefield.find((oid) => getObject(state, oid).card.name === 'Food')!;
    expect(foodOid).toBeDefined();
    // Give player 0 {2} in pool so Food activation is legal
    state = {
      ...state,
      players: [
        { ...state.players[0], pool: { ...state.players[0].pool, C: 2 } },
        state.players[1],
      ],
    };
    const lifeBefore = state.players[0].life;
    const act = legalActions(state).find(
      (a) => a.type === 'activateAbility' && a.oid === foodOid,
    );
    expect(act).toBeDefined();
    state = reduce(state, act!).state;
    // Pass priority to resolve
    for (let i = 0; i < 4 && state.stack.length > 0; i += 1) {
      const p = state.turn.priority!;
      state = reduce(state, { type: 'passPriority', player: p }).state;
    }
    expect(state.players[0].life).toBe(lifeBefore + 3);
    expect(state.battlefield).not.toContain(foodOid);
  });

  it('activates a Clue token ({2}, Sacrifice: draw a card)', () => {
    let state = advanceToFirstMain(baseState());
    state = createToken(beginTrace(state), 0, STANDARD_CLUE_TOKEN).state;
    const clueOid = state.battlefield.find((oid) => getObject(state, oid).card.name === 'Clue')!;
    state = {
      ...state,
      players: [
        { ...state.players[0], pool: { ...state.players[0].pool, C: 2 } },
        state.players[1],
      ],
    };
    const handBefore = state.players[0].hand.length;
    const act = legalActions(state).find(
      (a) => a.type === 'activateAbility' && a.oid === clueOid,
    );
    expect(act).toBeDefined();
    state = reduce(state, act!).state;
    for (let i = 0; i < 4 && state.stack.length > 0; i += 1) {
      const p = state.turn.priority!;
      state = reduce(state, { type: 'passPriority', player: p }).state;
    }
    expect(state.players[0].hand.length).toBe(handBefore + 1);
    expect(state.battlefield).not.toContain(clueOid);
  });

  it('activates a Blood token ({1}, {T}, Discard a card, Sacrifice: draw a card)', () => {
    let state = advanceToFirstMain(baseState());
    state = createToken(beginTrace(state), 0, STANDARD_BLOOD_TOKEN).state;
    const bloodOid = state.battlefield.find((oid) => getObject(state, oid).card.name === 'Blood')!;
    state = {
      ...state,
      players: [
        { ...state.players[0], pool: { ...state.players[0].pool, C: 1 } },
        state.players[1],
      ],
    };
    const handBefore = state.players[0].hand.length;
    const gyBefore = state.players[0].graveyard.length;
    const act = legalActions(state).find(
      (a) => a.type === 'activateAbility' && a.oid === bloodOid,
    );
    expect(act).toBeDefined();
    state = reduce(state, act!).state;
    for (let i = 0; i < 4 && state.stack.length > 0; i += 1) {
      const p = state.turn.priority!;
      state = reduce(state, { type: 'passPriority', player: p }).state;
    }
    expect(state.players[0].hand.length).toBe(handBefore);
    expect(state.players[0].graveyard.length).toBe(gyBefore + 1);
    expect(state.battlefield).not.toContain(bloodOid);
  });

  it('creates a tapped Powerstone token and activates Gilded Goose sacrifice-Food mana ability', () => {
    let state = advanceToFirstMain(baseState());
    state = createToken(beginTrace(state), 0, { ...STANDARD_POWERSTONE_TOKEN, entersTapped: true }).state;
    const psOid = state.battlefield.find((oid) => getObject(state, oid).card.name === 'Powerstone')!;
    expect(getObject(state, psOid).tapped).toBe(true);

    const goose = makeCreature('goose', 'Gilded Goose', 0, 2, {
      colors: ['G'],
      manaCost: mana({ G: 1 }),
      subtypes: ['Bird'],
      keywords: ['flying'],
      abilities: [
        {
          kind: 'activated',
          cost: {
            mana: ZERO_MANA_COST,
            tapSelf: true,
            sacrificeSelf: false,
            sacrificeMatching: { count: 1, filter: { subtypes: ['Food'] } },
          },
          effects: [{ kind: 'addMana', produces: ['W', 'U', 'B', 'R', 'G'], amount: 1 }],
        },
      ],
    });
    const placed = putOnBattlefield(state, goose, 0);
    state = placed.state;
    state = createToken(beginTrace(state), 0, STANDARD_FOOD_TOKEN).state;
    const foodOid = state.battlefield.find((oid) => getObject(state, oid).card.name === 'Food')!;
    const manaAct = legalActions(state).find(
      (a) => a.type === 'activateManaAbility' && a.oid === placed.oid && a.color === 'U',
    );
    expect(manaAct).toBeDefined();
    state = reduce(state, manaAct!).state;
    expect(state.players[0].pool.U).toBe(1);
    expect(getObject(state, placed.oid).tapped).toBe(true);
    expect(state.battlefield).not.toContain(foodOid);
  });
});

describe('Pareto 23C: The Monarch (CR 724)', () => {
  it('tracks monarch state on players, enforces CR 724.3 idempotency, and draws on monarch end step', () => {
    const state = baseState();
    expect(monarchOf(state)).toBeNull();
    expect(isMonarch(state, 0)).toBe(false);
    expect(state.players[0].isMonarch).toBeUndefined();

    const first = becomeMonarch(beginTrace(state), 0);
    expect(monarchOf(first.state)).toBe(0);
    expect(isMonarch(first.state, 0)).toBe(true);
    expect(first.state.players[0].isMonarch).toBe(true);
    expect(first.state.players[1].isMonarch).toBeUndefined();
    expect(first.events).toContainEqual({ type: 'monarchChanged', player: 0, previous: null });

    // CR 724.3: already monarch -> no-op, no extra event
    const repeat = becomeMonarch(beginTrace(first.state), 0);
    expect(repeat.events).toHaveLength(0);

    // CR 724.2: end-step hook draws 1 card only when active player is the monarch
    const handBefore = first.state.players[0].hand.length;
    const active0 = { ...first.state, turn: { ...first.state.turn, active: 0 as PlayerId } };
    const afterEnd0 = pareto23cTokensMonarchStepHooks.end[0]!(beginTrace(active0));
    expect(afterEnd0.state.players[0].hand.length).toBe(handBefore + 1);

    const p1HandBefore = first.state.players[1].hand.length;
    const active1 = { ...first.state, turn: { ...first.state.turn, active: 1 as PlayerId } };
    const afterEnd1 = pareto23cTokensMonarchStepHooks.end[0]!(beginTrace(active1));
    expect(afterEnd1.state.players[1].hand.length).toBe(p1HandBefore);
  });

  it('steals the monarch on combat damage and returns Palace Jailer exiled creature', () => {
    let state = baseState();
    const attacker = putOnBattlefield(state, makeCreature('atk', 'Knight', 2, 2), 1);
    state = attacker.state;
    const jailer = putOnBattlefield(state, makeCreature('jailer', 'Palace Jailer', 2, 2), 0);
    state = jailer.state;
    const victim = putOnBattlefield(state, makeCreature('vic', 'Bear', 2, 2), 1);
    state = victim.state;

    // Player 0 becomes the monarch and exiles player 1's Bear until an opponent becomes the monarch
    state = becomeMonarch(beginTrace(state), 0).state;
    const exiled = pareto23cTokensMonarchExecution.exileUntilOpponentBecomesMonarch.apply(
      { kind: 'exileUntilOpponentBecomesMonarch', target: { kind: 'targetCreatureOpponentControls' } },
      {
        trace: beginTrace(state),
        sourceOid: jailer.oid,
        controller: 0,
        target: { kind: 'permanent', oid: victim.oid },
        number: () => 0,
      } as never,
    );
    state = exiled.state;
    expect(getObject(state, victim.oid).zone).toBe('exile');

    // Player 1's Knight deals combat damage to player 0 (the monarch)
    const damaged = applyDamage(beginTrace(state), [
      {
        sourceOid: attacker.oid,
        controller: 1,
        recipient: { kind: 'player', player: 0 },
        amount: 2,
        combat: true,
        deathtouch: false,
        lifelink: false,
        preventable: true,
      },
    ]);
    state = damaged.state;
    expect(monarchOf(state)).toBe(1);
    expect(state.players[1].isMonarch).toBe(true);
    expect(state.players[0].isMonarch).toBeUndefined();
    expect(damaged.events).toContainEqual({ type: 'monarchChanged', player: 1, previous: 0 });
    // Palace Jailer's exiled creature automatically returns to the battlefield under its owner's control!
    expect(getObject(state, victim.oid).zone).toBe('battlefield');
    expect(getObject(state, victim.oid).controller).toBe(1);
  });

  it('fires Custodi Lich becomesMonarch structured trigger on monarchChanged', () => {
    const lich = makeCreature('lich', 'Custodi Lich', 4, 2, {
      abilities: [
        {
          kind: 'triggered',
          condition: 'structured',
          event: { kind: 'becomesMonarch', controller: 'you' },
          effects: [
            {
              kind: 'sacrificePermanent',
              count: 1,
              filter: { cardTypes: ['creature'] },
              target: { kind: 'targetPlayer' },
            },
          ],
        },
      ],
    });
    const placed = putOnBattlefield(baseState(), lich, 0);
    const crowned = becomeMonarch(beginTrace(placed.state), 0);
    const ev = crowned.events.find((e) => e.type === 'monarchChanged')!;
    const matches = structuredTriggerMatches(crowned.state, ev);
    expect(matches).toHaveLength(1);
    expect(matches[0]?.oid).toBe(placed.oid);
  });
});

describe('Pareto 23C: Team, Food, and Monarch Payoff Effects', () => {
  it('Felidar Retreat mode 2 puts +1/+1 counters and grants vigilance to controlled creatures', () => {
    let state = baseState();
    const c1 = putOnBattlefield(state, makeCreature('c1', 'Cat', 2, 2), 0);
    state = c1.state;
    const c2 = putOnBattlefield(state, makeCreature('c2', 'Beast', 3, 3), 0);
    state = c2.state;
    const opp = putOnBattlefield(state, makeCreature('opp', 'Goblin', 1, 1), 1);
    state = opp.state;

    const after = pareto23cTokensMonarchExecution.putCountersAndGrantKeywordTeam.apply(
      { kind: 'putCountersAndGrantKeywordTeam', counter: 'plusOnePlusOne', count: 1, keyword: 'vigilance' },
      {
        trace: beginTrace(state),
        sourceOid: c1.oid,
        controller: 0,
        target: null,
        number: () => 0,
      } as never,
    ).state;

    expect(counterCount(getObject(after, c1.oid).counters, 'plusOnePlusOne')).toBe(1);
    expect(counterCount(getObject(after, c2.oid).counters, 'plusOnePlusOne')).toBe(1);
    expect(counterCount(getObject(after, opp.oid).counters, 'plusOnePlusOne')).toBe(0);
    expect(hasKeyword(after, c1.oid, 'vigilance')).toBe(true);
    expect(hasKeyword(after, c2.oid, 'vigilance')).toBe(true);
    expect(hasKeyword(after, opp.oid, 'vigilance')).toBe(false);
  });

  it('Trail of Crumbs pays {1}, reveals a permanent from top 2 to hand, and bottoms the rest', () => {
    let state = baseState();
    state = {
      ...state,
      players: [
        { ...state.players[0], pool: { ...state.players[0].pool, C: 1 } },
        state.players[1],
      ],
    };
    const handBefore = state.players[0].hand.length;
    const after = pareto23cTokensMonarchExecution.optionalPayManaLookTopRevealCardToHandRestBottom.apply(
      {
        kind: 'optionalPayManaLookTopRevealCardToHandRestBottom',
        manaCost: mana({ generic: 1 }),
        lookCount: 2,
        cardFilter: { cardTypes: ['artifact', 'creature', 'enchantment', 'land', 'planeswalker'] },
        printedCardNoun: 'permanent',
      },
      {
        trace: beginTrace(state),
        sourceOid: objectId(999),
        controller: 0,
        target: null,
        number: () => 0,
      } as never,
    ).state;
    expect(after.players[0].pool.C).toBe(0);
    expect(after.players[0].hand.length).toBe(handBefore + 1);
  });

  it('handles Court of Grace token upgrade, Court of Ire damage upgrade, and Tireless Provisioner choice', () => {
    let state = baseState();
    const placedCourt = putOnBattlefield(
      state,
      parseCard({
        id: 'court-src',
        name: 'Court Source',
        kind: 'enchantment',
        manaCost: mana({ R: 2 }),
        colors: ['R'],
        rarity: 'rare',
        set: SET,
        abilities: [],
      }),
      0,
    );
    state = placedCourt.state;
    const src = placedCourt.oid;

    // Non-monarch Court of Grace -> 1/1 Spirit
    const baseTokenState = pareto23cTokensMonarchExecution.monarchConditionalUpkeepToken.apply(
      {
        kind: 'monarchConditionalUpkeepToken',
        baseToken: { power: 1, toughness: 1, colors: ['W'], subtypes: ['Spirit'], keywords: ['flying'] },
        monarchToken: { power: 4, toughness: 4, colors: ['W'], subtypes: ['Angel'], keywords: ['flying'] },
      },
      { trace: beginTrace(state), sourceOid: src, controller: 0, target: null, number: () => 0 } as never,
    ).state;
    expect(baseTokenState.battlefield.some((oid) => getObject(baseTokenState, oid).card.name === 'Spirit')).toBe(
      true,
    );

    // Monarch Court of Grace -> 4/4 Angel
    state = becomeMonarch(beginTrace(state), 0).state;
    const monarchTokenState = pareto23cTokensMonarchExecution.monarchConditionalUpkeepToken.apply(
      {
        kind: 'monarchConditionalUpkeepToken',
        baseToken: { power: 1, toughness: 1, colors: ['W'], subtypes: ['Spirit'], keywords: ['flying'] },
        monarchToken: { power: 4, toughness: 4, colors: ['W'], subtypes: ['Angel'], keywords: ['flying'] },
      },
      { trace: beginTrace(state), sourceOid: src, controller: 0, target: null, number: () => 0 } as never,
    ).state;
    expect(monarchTokenState.battlefield.some((oid) => getObject(monarchTokenState, oid).card.name === 'Angel')).toBe(
      true,
    );

    // Monarch Court of Ire -> 7 damage to opponent
    const lifeBefore = state.players[1].life;
    const dmgState = pareto23cTokensMonarchExecution.monarchConditionalDamage.apply(
      { kind: 'monarchConditionalDamage', baseAmount: 2, monarchAmount: 7, target: { kind: 'anyTarget' } },
      {
        trace: beginTrace(state),
        sourceOid: src,
        controller: 0,
        target: { kind: 'player', player: 1 },
        number: () => 0,
      } as never,
    ).state;
    expect(dmgState.players[1].life).toBe(lifeBefore - 7);

    // Tireless Provisioner -> Treasure at high life, Food at low life
    const highLife = pareto23cTokensMonarchExecution.createFoodOrTreasureToken.apply(
      { kind: 'createFoodOrTreasureToken' },
      { trace: beginTrace(state), sourceOid: src, controller: 0, target: null, number: () => 0 } as never,
    ).state;
    expect(
      highLife.battlefield.some((oid) => getObject(highLife, oid).card.name === STANDARD_TREASURE_TOKEN.name),
    ).toBe(true);

    const lowState = {
      ...state,
      players: [{ ...state.players[0], life: 5 }, state.players[1]] as const,
    };
    const lowLife = pareto23cTokensMonarchExecution.createFoodOrTreasureToken.apply(
      { kind: 'createFoodOrTreasureToken' },
      { trace: beginTrace(lowState), sourceOid: src, controller: 0, target: null, number: () => 0 } as never,
    ).state;
    expect(
      lowLife.battlefield.some((oid) => getObject(lowLife, oid).card.name === STANDARD_FOOD_TOKEN.name),
    ).toBe(true);
  });
});
