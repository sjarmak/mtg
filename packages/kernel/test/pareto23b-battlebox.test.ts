import { parseCard, ZERO_MANA_COST, type Card } from '@mtg/dsl';
import {
  createGame,
  getObject,
  legalActions,
  objectId,
  powerOf,
  reduce,
  toughnessOf,
  validateAction,
  withObjects,
  type GameObject,
  type GameState,
  type ObjectId,
  type PlayerId,
} from '@mtg/kernel';
import { describe, expect, it } from 'vitest';

const SET = { code: 'P23', collectorNumber: 1 } as const;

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

function makeCreature(
  id: string,
  name: string,
  manaCost: Partial<typeof ZERO_MANA_COST>,
  colors: ('W' | 'U' | 'B' | 'R' | 'G')[],
  power: number,
  toughness: number,
): Card {
  return parseCard({
    id,
    name,
    kind: 'creature',
    manaCost: { ...ZERO_MANA_COST, ...manaCost },
    colors,
    rarity: 'uncommon',
    set: SET,
    subtypes: ['Beast'],
    power,
    toughness,
  });
}

const DISRUPTING_SHOAL = parseCard({
  id: 'p23b-disrupting-shoal',
  name: 'Disrupting Shoal',
  kind: 'instant',
  manaCost: { ...ZERO_MANA_COST, U: 2, hasX: true },
  colors: ['U'],
  subtypes: ['Arcane'],
  rarity: 'rare',
  set: SET,
  alternativeCost: { kind: 'exileFromHand', color: 'U', manaValueEqualsX: true },
  effects: [{ kind: 'counterSpellIfManaValueEqualsX' }],
});

const NOURISHING_SHOAL = parseCard({
  id: 'p23b-nourishing-shoal',
  name: 'Nourishing Shoal',
  kind: 'instant',
  manaCost: { ...ZERO_MANA_COST, G: 2, hasX: true },
  colors: ['G'],
  subtypes: ['Arcane'],
  rarity: 'rare',
  set: SET,
  alternativeCost: { kind: 'exileFromHand', color: 'G', manaValueEqualsX: true },
  effects: [{ kind: 'gainLife', amount: { kind: 'chosenX' }, target: { kind: 'noTarget' } }],
});

const SICKENING_SHOAL = parseCard({
  id: 'p23b-sickening-shoal',
  name: 'Sickening Shoal',
  kind: 'instant',
  manaCost: { ...ZERO_MANA_COST, B: 2, hasX: true },
  colors: ['B'],
  subtypes: ['Arcane'],
  rarity: 'rare',
  set: SET,
  alternativeCost: { kind: 'exileFromHand', color: 'B', manaValueEqualsX: true },
  effects: [
    {
      kind: 'pumpUntilEndOfTurn',
      power: { kind: 'chosenX', negative: true },
      toughness: { kind: 'chosenX', negative: true },
      target: { kind: 'targetCreature' },
    },
  ],
});

const BLAZING_SHOAL = parseCard({
  id: 'p23b-blazing-shoal',
  name: 'Blazing Shoal',
  kind: 'instant',
  manaCost: { ...ZERO_MANA_COST, R: 2, hasX: true },
  colors: ['R'],
  subtypes: ['Arcane'],
  rarity: 'rare',
  set: SET,
  alternativeCost: { kind: 'exileFromHand', color: 'R', manaValueEqualsX: true },
  effects: [
    {
      kind: 'pumpUntilEndOfTurn',
      power: { kind: 'chosenX' },
      toughness: 0,
      target: { kind: 'targetCreature' },
    },
  ],
});

const X_BURN = parseCard({
  id: 'p23b-x-burn',
  name: 'Blaze',
  kind: 'sorcery',
  manaCost: { ...ZERO_MANA_COST, R: 1, hasX: true },
  colors: ['R'],
  rarity: 'uncommon',
  set: SET,
  effects: [{ kind: 'dealDamage', amount: { kind: 'chosenX' }, target: { kind: 'anyTarget' } }],
});

function mainPhaseState(): GameState {
  const filler = makeLand('filler', 'Island', 'Island');
  const deck = Array.from({ length: 15 }, () => filler);
  let state = createGame({
    decks: [
      { name: 'P0', cards: deck },
      { name: 'P1', cards: deck },
    ],
    seed: '23b',
    startingPlayer: 0,
  }).state;
  for (let i = 0; i < 6; i += 1) {
    const keep = legalActions(state).find((a) => a.type === 'keepHand');
    if (keep) {
      state = reduce(state, keep).state;
      continue;
    }
    break;
  }
  while (state.turn.step !== 'precombatMain') {
    const p = state.turn.priority;
    if (p === null) {
      const keep = legalActions(state).find((a) => a.type === 'keepHand');
      if (keep === undefined) throw new Error('expected mulligan or priority decision');
      state = reduce(state, keep).state;
      continue;
    }
    state = reduce(state, { type: 'passPriority', player: p }).state;
  }
  return state;
}

function addCardToZone(
  state: GameState,
  card: Card,
  owner: PlayerId,
  zone: 'hand' | 'battlefield',
): { state: GameState; oid: ObjectId } {
  const nextId = state.nextId + 1;
  const oid = objectId(nextId);
  const obj: GameObject = {
    oid,
    card,
    owner,
    controller: owner,
    zone,
    tapped: false,
    damage: 0,
    deathtouched: false,
    counters: { plusOnePlusOne: 0, minusOneMinusOne: 0 },
    summoningSick: false,
    enteredTurn: 0,
    token: false,
    ...(zone === 'battlefield' ? { battlefieldTimestamp: nextId } : {}),
  };
  if (zone === 'hand') {
    const p = state.players[owner];
    const players: [(typeof state.players)[0], (typeof state.players)[1]] =
      owner === 0
        ? [{ ...p, hand: [...p.hand, oid] }, state.players[1]]
        : [state.players[0], { ...p, hand: [...p.hand, oid] }];
    return {
      oid,
      state: { ...state, nextId, objects: withObjects(state.objects, { [oid]: obj }), players },
    };
  }
  return {
    oid,
    state: {
      ...state,
      nextId,
      objects: withObjects(state.objects, { [oid]: obj }),
      battlefield: [...state.battlefield, oid],
    },
  };
}

describe('Pareto 23B — Shoal pitch-for-X alternative cost and Disrupting Shoal execution', () => {
  it('casts Disrupting Shoal tapped out by exiling a MV-2 blue card and counters a MV-2 spell', () => {
    let state = mainPhaseState();
    const m1 = addCardToZone(state, makeLand('m1', 'Mountain', 'Mountain'), 0, 'battlefield');
    state = m1.state;
    const m2 = addCardToZone(state, makeLand('m2', 'Mountain', 'Mountain'), 0, 'battlefield');
    state = m2.state;
    const bear = addCardToZone(
      state,
      makeCreature('bear', 'Grizzly Bears', { generic: 1, R: 1 }, ['R'], 2, 2),
      0,
      'hand',
    );
    state = bear.state;

    // Player 1 has ZERO lands, Disrupting Shoal, and a MV-2 blue card to pitch.
    const shoal = addCardToZone(state, DISRUPTING_SHOAL, 1, 'hand');
    state = shoal.state;
    const pitch = addCardToZone(
      state,
      makeCreature('pitch2', 'Blue Pitch', { generic: 1, U: 1 }, ['U'], 2, 1),
      1,
      'hand',
    );
    state = pitch.state;

    // Player 0 casts the MV-2 creature and passes priority to Player 1.
    const castBear = legalActions(state).find((a) => a.type === 'castSpell' && a.oid === bear.oid);
    expect(castBear).toBeDefined();
    state = reduce(state, castBear!).state;
    state = reduce(state, { type: 'passPriority', player: 0 }).state;
    expect(state.turn.priority).toBe(1);

    // Player 1 can legally cast Disrupting Shoal via alternative cost with X=2 while tapped out.
    const pitchCast = legalActions(state).find(
      (a) =>
        a.type === 'castSpell' &&
        a.oid === shoal.oid &&
        a.castingCost === 'alternative' &&
        a.x === 2 &&
        a.exiles?.includes(pitch.oid) === true &&
        a.targets[0]?.kind === 'spell' &&
        a.targets[0].oid === bear.oid,
    );
    expect(pitchCast).toBeDefined();

    // Casting with X=3 while exiling a MV-2 card must be refused by validateAction.
    expect(
      validateAction(state, {
        type: 'castSpell',
        player: 1,
        oid: shoal.oid,
        castingCost: 'alternative',
        x: 3,
        exiles: [pitch.oid],
        targets: [{ kind: 'spell', oid: bear.oid }],
      }),
    ).not.toBeNull();

    state = reduce(state, pitchCast!).state;
    expect(getObject(state, pitch.oid).zone).toBe('exile');

    // Both players pass so Disrupting Shoal resolves and counters Grizzly Bears.
    state = reduce(state, { type: 'passPriority', player: 1 }).state;
    state = reduce(state, { type: 'passPriority', player: 0 }).state;
    expect(getObject(state, bear.oid).zone).toBe('graveyard');
    expect(getObject(state, shoal.oid).zone).toBe('graveyard');
    expect(state.battlefield).not.toContain(bear.oid);
  });

  it('CR 608.2b: allows Disrupting Shoal to target a spell with different MV and does nothing on resolution', () => {
    let state = mainPhaseState();
    for (let i = 0; i < 3; i += 1) {
      state = addCardToZone(state, makeLand(`m${String(i)}`, 'Mountain', 'Mountain'), 0, 'battlefield').state;
    }
    const hillGiant = addCardToZone(
      state,
      makeCreature('hill', 'Red Ogre', { generic: 2, R: 1 }, ['R'], 3, 3),
      0,
      'hand',
    );
    state = hillGiant.state;
    const shoal = addCardToZone(state, DISRUPTING_SHOAL, 1, 'hand');
    state = shoal.state;
    const pitch2 = addCardToZone(
      state,
      makeCreature('pitch2', 'Blue Pitch', { generic: 1, U: 1 }, ['U'], 2, 1),
      1,
      'hand',
    );
    state = pitch2.state;

    const castOgre = legalActions(state).find((a) => a.type === 'castSpell' && a.oid === hillGiant.oid);
    state = reduce(state, castOgre!).state;
    state = reduce(state, { type: 'passPriority', player: 0 }).state;

    const mismatchCast = legalActions(state).find(
      (a) =>
        a.type === 'castSpell' &&
        a.oid === shoal.oid &&
        a.castingCost === 'alternative' &&
        a.x === 2 &&
        a.targets[0]?.kind === 'spell' &&
        a.targets[0].oid === hillGiant.oid,
    );
    expect(mismatchCast).toBeDefined();
    state = reduce(state, mismatchCast!).state;

    // Resolve Disrupting Shoal (X=2 vs MV=3 -> does NOT counter), then resolve Red Ogre.
    state = reduce(state, { type: 'passPriority', player: 1 }).state;
    state = reduce(state, { type: 'passPriority', player: 0 }).state;
    expect(state.stack.some((e) => e.oid === hillGiant.oid)).toBe(true);
    state = reduce(state, { type: 'passPriority', player: 0 }).state;
    state = reduce(state, { type: 'passPriority', player: 1 }).state;
    expect(state.battlefield).toContain(hillGiant.oid);
  });

  it('CR 202.3e: counts target spell X toward its live mana value on the stack', () => {
    let state = mainPhaseState();
    for (let i = 0; i < 3; i += 1) {
      state = addCardToZone(state, makeLand(`m${String(i)}`, 'Mountain', 'Mountain'), 0, 'battlefield').state;
    }
    for (let i = 0; i < 5; i += 1) {
      state = addCardToZone(state, makeLand(`u${String(i)}`, 'Island', 'Island'), 1, 'battlefield').state;
    }
    const blaze = addCardToZone(state, X_BURN, 0, 'hand');
    state = blaze.state;
    const shoal = addCardToZone(state, DISRUPTING_SHOAL, 1, 'hand');
    state = shoal.state;

    // Player 0 casts Blaze ({X}{R}) for X=2 -> stack mana value is 1 + 2 = 3.
    const castBlaze = legalActions(state).find(
      (a) =>
        a.type === 'castSpell' &&
        a.oid === blaze.oid &&
        a.x === 2 &&
        a.targets[0]?.kind === 'player' &&
        a.targets[0].player === 1,
    );
    expect(castBlaze).toBeDefined();
    state = reduce(state, castBlaze!).state;
    state = reduce(state, { type: 'passPriority', player: 0 }).state;

    // Player 1 pays mana {3}{U}{U} (X=3) to counter Blaze on the stack.
    const manaCounter = legalActions(state).find(
      (a) =>
        a.type === 'castSpell' &&
        a.oid === shoal.oid &&
        a.castingCost === 'mana' &&
        a.x === 3 &&
        a.targets[0]?.kind === 'spell' &&
        a.targets[0].oid === blaze.oid,
    );
    expect(manaCounter).toBeDefined();
    state = reduce(state, manaCounter!).state;
    state = reduce(state, { type: 'passPriority', player: 1 }).state;
    state = reduce(state, { type: 'passPriority', player: 0 }).state;
    expect(getObject(state, blaze.oid).zone).toBe('graveyard');
    expect(state.players[1].life).toBe(20);
  });

  it('executes Nourishing, Sickening, and Blazing Shoal via tapped-out pitch-for-X', () => {
    let state = mainPhaseState();
    const target = addCardToZone(
      state,
      makeCreature('target', 'Hill Giant', { generic: 3, R: 1 }, ['R'], 3, 3),
      1,
      'battlefield',
    );
    state = target.state;

    // Nourishing Shoal pitching a MV-4 green card gains 4 life while tapped out.
    const nourish = addCardToZone(state, NOURISHING_SHOAL, 0, 'hand');
    state = nourish.state;
    const green4 = addCardToZone(
      state,
      makeCreature('g4', 'Green Four', { generic: 3, G: 1 }, ['G'], 4, 4),
      0,
      'hand',
    );
    state = green4.state;
    const castNourish = legalActions(state).find(
      (a) => a.type === 'castSpell' && a.oid === nourish.oid && a.castingCost === 'alternative' && a.x === 4,
    );
    expect(castNourish).toBeDefined();
    state = reduce(state, castNourish!).state;
    state = reduce(state, { type: 'passPriority', player: 0 }).state;
    state = reduce(state, { type: 'passPriority', player: 1 }).state;
    expect(state.players[0].life).toBe(24);
    expect(getObject(state, green4.oid).zone).toBe('exile');

    // Blazing Shoal pitching a MV-5 red card gives +5/+0 (3/3 -> 8/3).
    const blaze = addCardToZone(state, BLAZING_SHOAL, 0, 'hand');
    state = blaze.state;
    const red5 = addCardToZone(
      state,
      makeCreature('r5', 'Red Five', { generic: 4, R: 1 }, ['R'], 5, 4),
      0,
      'hand',
    );
    state = red5.state;
    const castBlaze = legalActions(state).find(
      (a) =>
        a.type === 'castSpell' &&
        a.oid === blaze.oid &&
        a.castingCost === 'alternative' &&
        a.x === 5 &&
        a.targets[0]?.kind === 'permanent' &&
        a.targets[0].oid === target.oid,
    );
    expect(castBlaze).toBeDefined();
    state = reduce(state, castBlaze!).state;
    state = reduce(state, { type: 'passPriority', player: 0 }).state;
    state = reduce(state, { type: 'passPriority', player: 1 }).state;
    expect(powerOf(state, target.oid)).toBe(8);
    expect(toughnessOf(state, target.oid)).toBe(3);

    // Sickening Shoal pitching a MV-3 black card gives -3/-3 -> creature dies via SBA.
    const sicken = addCardToZone(state, SICKENING_SHOAL, 0, 'hand');
    state = sicken.state;
    const black3 = addCardToZone(
      state,
      makeCreature('b3', 'Black Three', { generic: 2, B: 1 }, ['B'], 3, 2),
      0,
      'hand',
    );
    state = black3.state;
    const castSicken = legalActions(state).find(
      (a) =>
        a.type === 'castSpell' &&
        a.oid === sicken.oid &&
        a.castingCost === 'alternative' &&
        a.x === 3 &&
        a.targets[0]?.kind === 'permanent' &&
        a.targets[0].oid === target.oid,
    );
    expect(castSicken).toBeDefined();
    state = reduce(state, castSicken!).state;
    state = reduce(state, { type: 'passPriority', player: 0 }).state;
    state = reduce(state, { type: 'passPriority', player: 1 }).state;
    expect(getObject(state, target.oid).zone).toBe('graveyard');
  });
});
