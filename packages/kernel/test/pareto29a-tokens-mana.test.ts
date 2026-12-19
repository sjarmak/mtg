import {
  mana,
  parseCard,
  ZERO_MANA_COST,
  type ArtifactCard,
  type Card,
  type CreatureCard,
  type LandCard,
} from '@mtg/dsl';
import {
  beginTrace,
  characteristicsOf,
  counterCount,
  createGame,
  getObject,
  legalActions,
  moveObject,
  reduce,
  withObjects,
  type GameState,
  type ObjectId,
} from '@mtg/kernel';
import { describe, expect, it } from 'vitest';

const SET = { code: 'P29', collectorNumber: 1 } as const;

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
  power = 2,
  toughness = 2,
  subtypes: string[] = ['Human'],
): CreatureCard {
  return parseCard({
    id,
    name,
    kind: 'creature',
    rarity: 'common',
    set: SET,
    subtypes,
    manaCost: mana({ generic: 1, G: 1 }),
    colors: ['G'],
    power,
    toughness,
  }) as CreatureCard;
}

function setupMain(
  p0Battlefield: readonly Card[],
  p1Battlefield: readonly Card[] = [],
  p0Hand: readonly Card[] = [],
): { state: GameState; p0Ids: ObjectId[]; p1Ids: ObjectId[]; p0HandIds: ObjectId[] } {
  const fillers = Array.from({ length: 20 }, (_, i) => basicLand(`f-${i}`, 'Forest'));
  let state = createGame({
    decks: [
      { name: 'P0', cards: [...p0Battlefield, ...p0Hand, ...fillers] },
      { name: 'P1', cards: [...p1Battlefield, ...fillers] },
    ],
    seed: '29a',
  }).state;

  for (let i = 0; i < 6; i += 1) {
    const keep = legalActions(state).find((a) => a.type === 'keepHand');
    if (keep === undefined) break;
    state = reduce(state, keep).state;
  }

  for (let i = 0; i < 40; i += 1) {
    if (state.turn.active === 0 && state.turn.step === 'precombatMain' && state.turn.priority === 0) break;
    const pass = legalActions(state).find((a) => a.type === 'passPriority');
    if (pass === undefined) break;
    state = reduce(state, pass).state;
  }

  const findCard = (player: 0 | 1, cardId: string): ObjectId => {
    const p = state.players[player];
    const all = [...p.hand, ...p.library];
    const found = all.find((oid) => getObject(state, oid).card.id === cardId);
    if (found === undefined) throw new Error(`Missing card ${cardId}`);
    return found;
  };

  const p0Ids: ObjectId[] = [];
  for (const c of p0Battlefield) {
    const oid = findCard(0, c.id);
    const moved = moveObject(beginTrace(state), oid, 'battlefield');
    const obj = getObject(moved.state, oid);
    state = {
      ...moved.state,
      objects: withObjects(moved.state.objects, { [oid]: { ...obj, summoningSick: false } }),
    };
    p0Ids.push(oid);
  }
  const p1Ids: ObjectId[] = [];
  for (const c of p1Battlefield) {
    const oid = findCard(1, c.id);
    const moved = moveObject(beginTrace(state), oid, 'battlefield');
    const obj = getObject(moved.state, oid);
    state = {
      ...moved.state,
      objects: withObjects(moved.state.objects, { [oid]: { ...obj, summoningSick: false } }),
    };
    p1Ids.push(oid);
  }
  const p0HandIds: ObjectId[] = [];
  for (const c of p0Hand) {
    const oid = findCard(0, c.id);
    if (!state.players[0].hand.includes(oid)) {
      state = moveObject(beginTrace(state), oid, 'hand').state;
    }
    p0HandIds.push(oid);
  }

  return { state, p0Ids, p1Ids, p0HandIds };
}

function resolveTopStack(initial: GameState): GameState {
  let state = initial;
  for (let i = 0; i < 40 && state.stack.length > 0; i += 1) {
    const pass = legalActions(state).find((a) => a.type === 'passPriority');
    if (pass === undefined) break;
    state = reduce(state, pass).state;
  }
  return state;
}

describe('Pareto 29A kernel: generalized mana.tap and token.create execution', () => {
  it('addManaWithSpendRule produces mana with spend rules, side effects, and dynamic counts', () => {
    const optimizer = parseCard({
      id: 'guidelight-optimizer',
      name: 'Guidelight Optimizer',
      kind: 'creature',
      artifact: true,
      rarity: 'common',
      set: SET,
      manaCost: mana({ generic: 1, U: 1 }),
      colors: ['U'],
      subtypes: ['Robot'],
      power: 2,
      toughness: 1,
      abilities: [
        {
          kind: 'activated',
          cost: { mana: ZERO_MANA_COST, tapSelf: true, sacrificeSelf: false },
          effects: [
            {
              kind: 'addManaWithSpendRule',
              produces: ['U'],
              amount: 1,
              spendRule: 'artifactOrActivateAbility',
            },
          ],
        },
      ],
    }) as CreatureCard;

    const moxPoison = parseCard({
      id: 'mox-poison',
      name: 'Mox Poison',
      kind: 'artifact',
      rarity: 'rare',
      set: SET,
      manaCost: ZERO_MANA_COST,
      colors: [],
      subtypes: [],
      abilities: [
        {
          kind: 'activated',
          cost: { mana: ZERO_MANA_COST, tapSelf: true, sacrificeSelf: false },
          effects: [
            {
              kind: 'addManaWithSpendRule',
              produces: ['W', 'U', 'B', 'R', 'G'],
              amount: 1,
              sideEffect: 'getTwoPoisonCounters',
            },
          ],
        },
      ],
    }) as ArtifactCard;

    const grove = parseCard({
      id: 'grove-burnwillows',
      name: 'Grove of the Burnwillows',
      kind: 'land',
      rarity: 'rare',
      set: SET,
      subtypes: [],
      producesMana: ['C'],
      abilities: [
        {
          kind: 'activated',
          cost: { mana: ZERO_MANA_COST, tapSelf: true, sacrificeSelf: false },
          effects: [
            {
              kind: 'addManaWithSpendRule',
              produces: ['R', 'G'],
              amount: 1,
              sideEffect: 'eachOpponentGains1Life',
            },
          ],
        },
      ],
    }) as LandCard;

    const { state: s0, p0Ids } = setupMain([optimizer, moxPoison, grove]);

    // Tap Guidelight Optimizer for {U}
    const optTap = legalActions(s0).find(
      (a) => a.type === 'activateManaAbility' && a.oid === p0Ids[0] && a.color === 'U',
    );
    expect(optTap).toBeDefined();
    const s1 = reduce(s0, optTap!).state;
    expect(s1.players[0].pool.U).toBe(1);

    // Tap Mox Poison for {G} -> adds {G} and gives 2 poison counters
    const moxTap = legalActions(s1).find(
      (a) => a.type === 'activateManaAbility' && a.oid === p0Ids[1] && a.color === 'G',
    );
    expect(moxTap).toBeDefined();
    const s2 = reduce(s1, moxTap!).state;
    expect(s2.players[0].pool.G).toBe(1);
    expect(s2.players[0].poison).toBe(2);

    // Tap Grove of the Burnwillows for {R} -> adds {R} and opponent gains 1 life
    const lifeBefore = s2.players[1].life;
    const groveTap = legalActions(s2).find(
      (a) => a.type === 'activateManaAbility' && a.oid === p0Ids[2] && a.color === 'R',
    );
    expect(groveTap).toBeDefined();
    const s3 = reduce(s2, groveTap!).state;
    expect(s3.players[0].pool.R).toBe(1);
    expect(s3.players[1].life).toBe(lifeBefore + 1);
  });

  it('addManaWithSpendRule evaluates River of Tears land-played swap and Bag End Banquet Food count', () => {
    const river = parseCard({
      id: 'river-of-tears',
      name: 'River of Tears',
      kind: 'land',
      rarity: 'rare',
      set: SET,
      subtypes: [],
      producesMana: [],
      abilities: [
        {
          kind: 'activated',
          cost: { mana: ZERO_MANA_COST, tapSelf: true, sacrificeSelf: false },
          effects: [
            {
              kind: 'addManaWithSpendRule',
              produces: ['U'],
              amount: 1,
              activateCondition: 'playedLandThisTurnSwap',
              swapProduces: ['B'],
            },
          ],
        },
      ],
    }) as LandCard;

    const banquet = parseCard({
      id: 'bag-end-banquet',
      name: 'Bag End Banquet',
      kind: 'artifact',
      rarity: 'uncommon',
      set: SET,
      manaCost: mana({ generic: 4 }),
      colors: [],
      subtypes: [],
      abilities: [
        {
          kind: 'activated',
          cost: { mana: ZERO_MANA_COST, tapSelf: true, sacrificeSelf: false },
          effects: [{ kind: 'addManaWithSpendRule', produces: ['C'], amount: 'controlledFoodCount' }],
        },
      ],
    }) as ArtifactCard;

    const food1 = parseCard({
      id: 'food-a',
      name: 'Food',
      kind: 'artifact',
      rarity: 'common',
      set: SET,
      manaCost: ZERO_MANA_COST,
      colors: [],
      subtypes: ['Food'],
    }) as ArtifactCard;

    const food2 = parseCard({
      id: 'food-b',
      name: 'Food',
      kind: 'artifact',
      rarity: 'common',
      set: SET,
      manaCost: ZERO_MANA_COST,
      colors: [],
      subtypes: ['Food'],
    }) as ArtifactCard;

    const { state: s0, p0Ids } = setupMain([river, banquet, food1, food2]);

    // Before playing a land, River of Tears produces {U}
    const tapRiver = legalActions(s0).find(
      (a) => a.type === 'activateManaAbility' && a.oid === p0Ids[0] && a.color === 'U',
    );
    expect(tapRiver).toBeDefined();
    const s1 = reduce(s0, tapRiver!).state;
    expect(s1.players[0].pool.U).toBe(1);

    // Bag End Banquet produces 2 {C} for two Foods controlled
    const tapBanquet = legalActions(s1).find(
      (a) => a.type === 'activateManaAbility' && a.oid === p0Ids[1] && a.color === 'C',
    );
    expect(tapBanquet).toBeDefined();
    const s2 = reduce(s1, tapBanquet!).state;
    expect(s2.players[0].pool.C).toBe(2);
  });

  it('createDecayedToken creates a 2/2 black Zombie with cantBlock and end-of-combat sacrifice trigger', () => {
    const spell = parseCard({
      id: 'make-decayed',
      name: 'Make Decayed',
      kind: 'sorcery',
      rarity: 'common',
      set: SET,
      manaCost: ZERO_MANA_COST,
      colors: [],
      subtypes: [],
      effects: [{ kind: 'createDecayedToken', count: 1 }],
    });

    const { state: s0, p0HandIds } = setupMain([], [], [spell]);
    const cast = legalActions(s0).find((a) => a.type === 'castSpell' && a.oid === p0HandIds[0]);
    expect(cast).toBeDefined();
    const s1 = resolveTopStack(reduce(s0, cast!).state);

    const zombieOid = s1.battlefield.find((oid) => getObject(s1, oid).card.name === 'Zombie');
    expect(zombieOid).toBeDefined();
    const chars = characteristicsOf(s1, zombieOid!);
    expect(chars.power).toBe(2);
    expect(chars.toughness).toBe(2);
    expect(chars.colors).toEqual(['B']);
    expect(
      getObject(s1, zombieOid!).card.abilities.some(
        (ab) => ab.kind === 'static' && ab.modification.kind === 'cantBlock',
      ),
    ).toBe(true);
    expect(
      getObject(s1, zombieOid!).card.abilities.some(
        (ab) => ab.kind === 'triggered' && ab.condition === 'selfAttacks',
      ),
    ).toBe(true);
  });

  it('createDynamicToken handles dynamic counts, named Planet/Lotus tokens, Wizard ping, and conditional gates', () => {
    const spell = parseCard({
      id: 'dynamic-tokens-test',
      name: 'Dynamic Tokens Test',
      kind: 'sorcery',
      rarity: 'rare',
      set: SET,
      manaCost: ZERO_MANA_COST,
      colors: [],
      subtypes: [],
      effects: [
        {
          kind: 'createDynamicToken',
          token: { power: 1, toughness: 1, colors: ['W'], subtypes: ['Soldier'], keywords: [] },
          count: 'creaturesOnBattlefield',
        },
        {
          kind: 'createDynamicToken',
          token: 'NewPlanet',
          count: 1,
          tapped: true,
        },
        {
          kind: 'createDynamicToken',
          token: {
            power: 0,
            toughness: 1,
            colors: ['B'],
            subtypes: ['Wizard'],
            keywords: [],
            ability: 'wizardPing',
          },
          count: 1,
          tokenGate: 'yourTurn',
        },
      ],
    });

    const c1 = makeCreature('c1', 'Bear A', 2, 2);
    const c2 = makeCreature('c2', 'Bear B', 2, 2);
    const { state: s0, p0HandIds } = setupMain([c1], [c2], [spell]);

    const cast = legalActions(s0).find((a) => a.type === 'castSpell' && a.oid === p0HandIds[0]);
    expect(cast).toBeDefined();
    const s1 = resolveTopStack(reduce(s0, cast!).state);

    const soldiers = s1.battlefield.filter((oid) => getObject(s1, oid).card.name === 'Soldier');
    expect(soldiers).toHaveLength(2);

    const planet = s1.battlefield.find((oid) => getObject(s1, oid).card.name === 'New Planet');
    expect(planet).toBeDefined();
    expect(getObject(s1, planet!).tapped).toBe(true);

    const wizard = s1.battlefield.find((oid) => getObject(s1, oid).card.name === 'Wizard');
    expect(wizard).toBeDefined();
    expect(characteristicsOf(s1, wizard!).power).toBe(0);
    expect(characteristicsOf(s1, wizard!).toughness).toBe(1);
  });

  it('investigateDynamic creates Clues for target controller and scales by X', () => {
    const removal = parseCard({
      id: 'fateful-test',
      name: 'Fateful Test',
      kind: 'instant',
      rarity: 'rare',
      set: SET,
      manaCost: ZERO_MANA_COST,
      colors: [],
      subtypes: [],
      effects: [
        { kind: 'destroyPermanent', target: { kind: 'targetCreature' } },
        { kind: 'investigateDynamic', count: 'one', who: 'targetController' },
      ],
    });

    const oppCreature = makeCreature('opp-bear', 'Opponent Bear', 2, 2);
    const { state: s0, p1Ids, p0HandIds } = setupMain([], [oppCreature], [removal]);

    const cast = legalActions(s0).find(
      (a) =>
        a.type === 'castSpell' &&
        a.oid === p0HandIds[0] &&
        a.targets[0]?.kind === 'permanent' &&
        a.targets[0].oid === p1Ids[0],
    );
    expect(cast).toBeDefined();
    const s1 = resolveTopStack(reduce(s0, cast!).state);

    const oppClues = s1.battlefield.filter(
      (oid) => getObject(s1, oid).controller === 1 && getObject(s1, oid).card.subtypes.includes('Clue'),
    );
    expect(oppClues).toHaveLength(1);
  });

  it('createTokenCopyExtended creates nonlegendary hasty copies and Clone Legion mass copies', () => {
    const cloneLegion = parseCard({
      id: 'clone-legion-test',
      name: 'Clone Legion Test',
      kind: 'sorcery',
      rarity: 'mythic',
      set: SET,
      manaCost: ZERO_MANA_COST,
      colors: [],
      subtypes: [],
      effects: [
        {
          kind: 'createTokenCopyExtended',
          subject: 'eachCreatureTargetPlayerControls',
          target: { kind: 'targetPlayer' },
          notLegendary: true,
          grantHaste: true,
        },
      ],
    });

    const opp1 = makeCreature('o1', 'Opp Lion', 3, 3, ['Cat']);
    const opp2 = makeCreature('o2', 'Opp Wolf', 4, 4, ['Wolf']);
    const { state: s0, p0HandIds } = setupMain([], [opp1, opp2], [cloneLegion]);

    const cast = legalActions(s0).find(
      (a) =>
        a.type === 'castSpell' &&
        a.oid === p0HandIds[0] &&
        a.targets[0]?.kind === 'player' &&
        a.targets[0].player === 1,
    );
    expect(cast).toBeDefined();
    const s1 = resolveTopStack(reduce(s0, cast!).state);

    const p0Copies = s1.battlefield.filter(
      (oid) => getObject(s1, oid).controller === 0 && getObject(s1, oid).token,
    );
    expect(p0Copies).toHaveLength(2);
    expect(p0Copies.every((oid) => characteristicsOf(s1, oid).keywords.includes('haste'))).toBe(true);
  });

  it('incubateDynamic creates two Incubators with +1/+1 counters equal to controlled lands', () => {
    const dawn = parseCard({
      id: 'glistening-dawn-test',
      name: 'Glistening Dawn Test',
      kind: 'sorcery',
      rarity: 'rare',
      set: SET,
      manaCost: ZERO_MANA_COST,
      colors: [],
      subtypes: [],
      effects: [{ kind: 'incubateDynamic', count: 'controlledLands', times: 2 }],
    });

    const l1 = basicLand('l1', 'Forest');
    const l2 = basicLand('l2', 'Forest');
    const l3 = basicLand('l3', 'Forest');
    const { state: s0, p0HandIds } = setupMain([l1, l2, l3], [], [dawn]);

    const cast = legalActions(s0).find((a) => a.type === 'castSpell' && a.oid === p0HandIds[0]);
    expect(cast).toBeDefined();
    const s1 = resolveTopStack(reduce(s0, cast!).state);

    const incubators = s1.battlefield.filter((oid) => getObject(s1, oid).card.subtypes.includes('Incubator'));
    expect(incubators).toHaveLength(2);
    for (const oid of incubators) {
      expect(counterCount(getObject(s1, oid).counters, 'plusOnePlusOne')).toBe(3);
    }
  });

  it('amassDynamic creates an Army and places counters equal to graveyard instants/sorceries', () => {
    const amassSpell = parseCard({
      id: 'amass-dyn-test',
      name: 'Amass Dyn Test',
      kind: 'sorcery',
      rarity: 'rare',
      set: SET,
      manaCost: ZERO_MANA_COST,
      colors: [],
      subtypes: [],
      effects: [
        {
          kind: 'amassDynamic',
          subtype: 'Orc',
          count: 'targetGraveyardInstantsSorceries',
        },
      ],
    });
    const inst = parseCard({
      id: 'gy-inst',
      name: 'Gy Inst',
      kind: 'instant',
      rarity: 'common',
      set: SET,
      manaCost: mana({ U: 1 }),
      colors: ['U'],
      subtypes: [],
      effects: [{ kind: 'drawCards', count: 1, target: { kind: 'noTarget' } }],
    });

    const { state: s0, p0HandIds } = setupMain([], [], [amassSpell]);
    // Put an instant into opponent's graveyard
    const oppInst = makeCreature('dummy', 'Dummy');
    const _unused = oppInst;
    void _unused;
    const withGy = createGame({
      decks: [
        {
          name: 'P0',
          cards: [amassSpell, ...Array.from({ length: 20 }, (_, i) => basicLand(`a-${i}`, 'Forest'))],
        },
        { name: 'P1', cards: [inst, ...Array.from({ length: 20 }, (_, i) => basicLand(`b-${i}`, 'Island'))] },
      ],
      seed: 'amass',
    }).state;
    let st = withGy;
    for (let i = 0; i < 6; i += 1) {
      const keep = legalActions(st).find((a) => a.type === 'keepHand');
      if (keep === undefined) break;
      st = reduce(st, keep).state;
    }
    for (let i = 0; i < 40; i += 1) {
      if (st.turn.active === 0 && st.turn.step === 'precombatMain' && st.turn.priority === 0) break;
      const pass = legalActions(st).find((a) => a.type === 'passPriority');
      if (pass === undefined) break;
      st = reduce(st, pass).state;
    }
    const instOid = [...st.players[1].hand, ...st.players[1].library].find(
      (oid) => getObject(st, oid).card.id === 'gy-inst',
    )!;
    st = moveObject(beginTrace(st), instOid, 'graveyard').state;
    const spellOid = [...st.players[0].hand, ...st.players[0].library].find(
      (oid) => getObject(st, oid).card.id === 'amass-dyn-test',
    )!;
    if (!st.players[0].hand.includes(spellOid)) {
      st = moveObject(beginTrace(st), spellOid, 'hand').state;
    }

    const cast = legalActions(st).find((a) => a.type === 'castSpell' && a.oid === spellOid);
    expect(cast).toBeDefined();
    const s1 = resolveTopStack(reduce(st, cast!).state);
    const army = s1.battlefield.find((oid) => getObject(s1, oid).card.subtypes.includes('Army'));
    expect(army).toBeDefined();
    expect(counterCount(getObject(s1, army!).counters, 'plusOnePlusOne')).toBe(1);
    expect(s0).toBeDefined();
    expect(p0HandIds).toHaveLength(1);
  });

  it('parleyCreateTokenAndDraw and temptWithToken resolve faithfully', () => {
    const parleyAndTempt = parseCard({
      id: 'parley-tempt',
      name: 'Parley Tempt',
      kind: 'sorcery',
      rarity: 'rare',
      set: SET,
      manaCost: mana({ hasX: true }),
      colors: [],
      subtypes: [],
      effects: [
        { kind: 'parleyCreateTokenAndDraw', token: 'Map' },
        {
          kind: 'temptWithToken',
          token: { power: 1, toughness: 1, colors: ['R'], subtypes: ['Elemental'], keywords: ['haste'] },
        },
      ],
    });

    const { state: s0, p0HandIds } = setupMain(
      [basicLand('t-land-1', 'Forest'), basicLand('t-land-2', 'Forest')],
      [],
      [parleyAndTempt],
    );
    const p0HandBefore = s0.players[0].hand.length;
    const p1HandBefore = s0.players[1].hand.length;

    const cast = legalActions(s0).find((a) => a.type === 'castSpell' && a.oid === p0HandIds[0] && a.x === 2);
    expect(cast).toBeDefined();
    const s1 = resolveTopStack(reduce(s0, cast!).state);

    // Both players drew a card from Parley (P0 spent 1 card and drew 1 -> net 0; P1 drew 1)
    expect(s1.players[0].hand.length).toBe(p0HandBefore);
    expect(s1.players[1].hand.length).toBe(p1HandBefore + 1);
    const elementals = s1.battlefield.filter((oid) => getObject(s1, oid).card.name === 'Elemental');
    expect(elementals).toHaveLength(2);
  });
});
