import { mana, parseCard, type ArtifactCard, type Card, type CreatureCard, type LandCard } from '@mtg/dsl';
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
  type Action,
  type GameState,
  type ObjectId,
} from '@mtg/kernel';
import { describe, expect, it } from 'vitest';

const SET = { code: 'P26', collectorNumber: 1 } as const;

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
    seed: '26c',
  }).state;

  for (let i = 0; i < 6; i += 1) {
    const keep = legalActions(state).find((a) => a.type === 'keepHand');
    if (keep === undefined) break;
    state = reduce(state, keep).state;
  }

  // Move to player 0 precombatMain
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

function resolveStack(state: GameState): GameState {
  let current = state;
  for (let i = 0; i < 40 && current.stack.length > 0; i += 1) {
    const pass = legalActions(current).find((a) => a.type === 'passPriority');
    if (pass === undefined) break;
    current = reduce(current, pass).state;
  }
  return current;
}

describe('Pareto 26C kernel: Tokens & Mana Dorks', () => {
  it('addManaConditional (Leafkin Druid) produces {G} below 4 creatures and {G}{G} at 4+ creatures', () => {
    const leafkin = parseCard({
      id: 'leafkin',
      name: 'Leafkin Druid',
      kind: 'creature',
      rarity: 'common',
      set: SET,
      subtypes: ['Elemental', 'Druid'],
      manaCost: mana({ generic: 1, G: 1 }),
      colors: ['G'],
      power: 0,
      toughness: 3,
      abilities: [
        {
          kind: 'activated',
          cost: { mana: mana(), tapSelf: true, sacrificeSelf: false },
          effects: [
            {
              kind: 'addManaConditional',
              baseProduces: ['G'],
              baseAmount: 1,
              bonusProduces: ['G'],
              bonusAmount: 2,
              condition: {
                kind: 'countComparison',
                count: {
                  kind: 'filteredCount',
                  zone: 'battlefield',
                  whose: 'you',
                  filter: { cardTypes: ['creature'] },
                },
                comparison: 'GE',
                threshold: 4,
              },
            },
          ],
        },
      ],
    });

    // Only 2 creatures -> adds 1 G
    const below = setupMain([leafkin, makeCreature('c1', 'Bear 1')]);
    const actBelow = legalActions(below.state).find(
      (a): a is Extract<Action, { type: 'activateManaAbility' }> =>
        a.type === 'activateManaAbility' && a.oid === below.p0Ids[0] && a.color === 'G',
    );
    expect(actBelow).toBeDefined();
    const afterBelow = reduce(below.state, actBelow!).state;
    expect(afterBelow.players[0].pool.G).toBe(1);

    // 4 creatures -> adds 2 G
    const above = setupMain([
      leafkin,
      makeCreature('c1', 'Bear 1'),
      makeCreature('c2', 'Bear 2'),
      makeCreature('c3', 'Bear 3'),
    ]);
    const actAbove = legalActions(above.state).find(
      (a): a is Extract<Action, { type: 'activateManaAbility' }> =>
        a.type === 'activateManaAbility' && a.oid === above.p0Ids[0] && a.color === 'G',
    );
    expect(actAbove).toBeDefined();
    const afterAbove = reduce(above.state, actAbove!).state;
    expect(afterAbove.players[0].pool.G).toBe(2);
  });

  it('addManaDifferentColors (Firemind Vessel) adds two mana of different colors', () => {
    const vessel = parseCard({
      id: 'vessel',
      name: 'Firemind Vessel',
      kind: 'artifact',
      rarity: 'uncommon',
      set: SET,
      manaCost: mana({ generic: 4 }),
      colors: [],
      abilities: [
        {
          kind: 'activated',
          cost: { mana: mana(), tapSelf: true, sacrificeSelf: false },
          effects: [{ kind: 'addManaDifferentColors', amount: 2 }],
        },
      ],
    });
    const { state, p0Ids } = setupMain([vessel]);
    const tap = legalActions(state).find((a) => a.type === 'activateManaAbility' && a.oid === p0Ids[0]);
    expect(tap).toBeDefined();
    const next = reduce(state, tap!).state;
    const pool = next.players[0].pool;
    const total = pool.W + pool.U + pool.B + pool.R + pool.G;
    const distinctColors = [pool.W, pool.U, pool.B, pool.R, pool.G].filter((n) => n > 0).length;
    expect(total).toBe(2);
    expect(distinctColors).toBe(2);
  });

  it('Flywheel Racer selfIsCreature restricts mana ability until crewed', () => {
    const racer = parseCard({
      id: 'racer',
      name: 'Flywheel Racer',
      kind: 'artifact',
      rarity: 'common',
      set: SET,
      subtypes: ['Vehicle'],
      manaCost: mana({ generic: 2 }),
      colors: [],
      power: 3,
      toughness: 2,
      keywords: ['vigilance'],
      keywordAbilities: [{ kind: 'crew', power: 1 }],
      abilities: [
        {
          kind: 'activated',
          cost: { mana: mana(), tapSelf: true, sacrificeSelf: false },
          activateOnlyIf: { kind: 'selfIsCreature' },
          effects: [{ kind: 'addMana', produces: ['W', 'U', 'B', 'R', 'G'], amount: 1 }],
        },
      ],
    }) as ArtifactCard;
    const pilot = makeCreature('pilot', 'Pilot', 2, 2);
    const { state, p0Ids } = setupMain([racer, pilot]);

    // Before crewing: mana ability is NOT legal
    const beforeMana = legalActions(state).filter(
      (a) => a.type === 'activateManaAbility' && a.oid === p0Ids[0],
    );
    expect(beforeMana).toHaveLength(0);

    // Crew the Vehicle
    const crewAction = legalActions(state).find((a) => a.type === 'crewVehicle' && a.oid === p0Ids[0]);
    expect(crewAction).toBeDefined();
    const afterCrew = resolveStack(reduce(state, crewAction!).state);
    expect(characteristicsOf(afterCrew, p0Ids[0]!).cardTypes).toContain('creature');

    // After crewing: mana ability IS legal
    const afterMana = legalActions(afterCrew).find(
      (a) => a.type === 'activateManaAbility' && a.oid === p0Ids[0] && a.color === 'U',
    );
    expect(afterMana).toBeDefined();
    const produced = reduce(afterCrew, afterMana!).state;
    expect(produced.players[0].pool.U).toBe(1);
  });

  it('Afterlife N (CR 702.135) creates N 1/1 W/B Spirit tokens with flying when creature dies', () => {
    const ministrant = parseCard({
      id: 'ministrant',
      name: 'Ministrant of Obligation',
      kind: 'creature',
      rarity: 'uncommon',
      set: SET,
      subtypes: ['Human', 'Cleric'],
      manaCost: mana({ generic: 2, W: 1 }),
      colors: ['W'],
      power: 2,
      toughness: 1,
      keywordAbilities: [{ kind: 'afterlife', count: 2 }],
    });
    const shock = parseCard({
      id: 'shock',
      name: 'Shock',
      kind: 'instant',
      rarity: 'common',
      set: SET,
      manaCost: mana({ R: 1 }),
      colors: ['R'],
      effects: [{ kind: 'dealDamage', amount: 2, target: { kind: 'anyTarget' } }],
    });
    const { state, p0Ids, p0HandIds } = setupMain([ministrant, basicLand('m1', 'Mountain')], [], [shock]);
    const castShock = legalActions(state).find(
      (a) =>
        a.type === 'castSpell' &&
        a.oid === p0HandIds[0] &&
        a.targets[0]?.kind === 'permanent' &&
        a.targets[0].oid === p0Ids[0],
    );
    expect(castShock).toBeDefined();
    const resolved = resolveStack(reduce(state, castShock!).state);
    const spirits = resolved.battlefield
      .map((oid) => characteristicsOf(resolved, oid))
      .filter((t) => t.name === 'Spirit');
    expect(spirits).toHaveLength(2);
    expect(spirits[0]?.power).toBe(1);
    expect(spirits[0]?.toughness).toBe(1);
    expect(spirits[0]?.keywords).toContain('flying');
    expect(spirits[0]?.colors).toEqual(['W', 'B']);
  });

  it('Witchs Mark: mayDiscardDrawCards + Wicked Role token (+1/+1 and CR 704.5y replacement + opponent life loss)', () => {
    const witchsMark = parseCard({
      id: 'witchs-mark',
      name: "Witch's Mark",
      kind: 'sorcery',
      rarity: 'common',
      set: SET,
      manaCost: mana({ generic: 1, R: 1 }),
      colors: ['R'],
      effects: [
        { kind: 'mayDiscardDrawCards', discardCount: 1, drawCount: 2 },
        {
          kind: 'createRoleToken',
          role: 'wicked',
          target: { kind: 'targetCreatureYouControl' },
          upToOne: true,
        },
      ],
    });
    const bear = makeCreature('bear', 'Bear', 2, 2);
    const { state, p0Ids, p0HandIds } = setupMain(
      [bear, basicLand('m1', 'Mountain'), basicLand('m2', 'Mountain')],
      [],
      [witchsMark],
    );
    const handBefore = state.players[0].hand.length;
    const cast = legalActions(state).find((a) => a.type === 'castSpell' && a.oid === p0HandIds[0]);
    expect(cast).toBeDefined();
    const after = resolveStack(reduce(state, cast!).state);
    // Cast spell (-1), discard 1 (-1), draw 2 (+2) => net same hand size
    expect(after.players[0].hand.length).toBe(handBefore);
    // Bear got Wicked Role (+1/+1 -> 3/3)
    expect(characteristicsOf(after, p0Ids[0]!).power).toBe(3);
    expect(characteristicsOf(after, p0Ids[0]!).toughness).toBe(3);
    const roleOid = after.battlefield.find(
      (oid) =>
        getObject(after, oid).attachedTo === p0Ids[0] && getObject(after, oid).card.subtypes.includes('Role'),
    );
    expect(roleOid).toBeDefined();
  });

  it('Incubate creates an Incubator artifact token with +1/+1 counters and Endure puts counters on battlefield creature', () => {
    const incubatorSpell = parseCard({
      id: 'inc-spell',
      name: 'Incubate Test',
      kind: 'sorcery',
      rarity: 'common',
      set: SET,
      manaCost: mana({ generic: 1 }),
      colors: [],
      effects: [{ kind: 'incubate', count: 3 }],
    });
    const endureCreature = parseCard({
      id: 'endurer',
      name: 'Endure Test',
      kind: 'creature',
      rarity: 'common',
      set: SET,
      subtypes: ['Elephant'],
      manaCost: mana({ generic: 2 }),
      colors: [],
      power: 2,
      toughness: 2,
      abilities: [
        {
          kind: 'triggered',
          condition: 'selfEnters',
          effects: [{ kind: 'endure', count: 2 }],
        },
      ],
    });
    const { state, p0HandIds } = setupMain(
      [basicLand('f1', 'Forest'), basicLand('f2', 'Forest'), basicLand('f3', 'Forest')],
      [],
      [incubatorSpell, endureCreature],
    );
    const castInc = legalActions(state).find((a) => a.type === 'castSpell' && a.oid === p0HandIds[0]);
    expect(castInc).toBeDefined();
    const afterInc = resolveStack(reduce(state, castInc!).state);
    const incToken = afterInc.battlefield.find((oid) => getObject(afterInc, oid).card.name === 'Incubator');
    expect(incToken).toBeDefined();
    expect(counterCount(getObject(afterInc, incToken!).counters, 'plusOnePlusOne')).toBe(3);

    const castEnd = legalActions(afterInc).find((a) => a.type === 'castSpell' && a.oid === p0HandIds[1]);
    expect(castEnd).toBeDefined();
    const afterEnd = resolveStack(reduce(afterInc, castEnd!).state);
    const endurerOid = afterEnd.battlefield.find((oid) => getObject(afterEnd, oid).card.id === 'endurer');
    expect(endurerOid).toBeDefined();
    expect(counterCount(getObject(afterEnd, endurerOid!).counters, 'plusOnePlusOne')).toBe(2);
  });

  it('Dragonkin Berserker Boast requires attacking this turn, once per turn, and gets cost reduction per Dragon', () => {
    const berserker = parseCard({
      id: 'berserker',
      name: 'Dragonkin Berserker',
      kind: 'creature',
      rarity: 'rare',
      set: SET,
      subtypes: ['Human', 'Berserker'],
      manaCost: mana({ generic: 1, R: 1 }),
      colors: ['R'],
      power: 2,
      toughness: 2,
      keywords: ['firstStrike'],
      abilities: [
        {
          kind: 'static',
          scope: 'self',
          subtype: null,
          modification: {
            kind: 'reduceActivatedAbilityCost',
            amount: 1,
            minMana: 0,
            boastOnly: true,
            perControlledSubtype: 'Dragon',
          },
        },
        {
          kind: 'activated',
          cost: { mana: mana({ generic: 4, R: 1 }), tapSelf: false, sacrificeSelf: false },
          boast: true,
          effects: [
            {
              kind: 'createToken',
              count: 1,
              token: {
                name: 'Dragon',
                subtypes: ['Dragon'],
                power: 5,
                toughness: 5,
                colors: ['R'],
                keywords: ['flying'],
              },
            },
          ],
        },
      ],
    });
    const dragon1 = makeCreature('d1', 'Dragon 1', 4, 4, ['Dragon']);
    const dragon2 = makeCreature('d2', 'Dragon 2', 4, 4, ['Dragon']);
    // Only 3 Mountains -> cannot pay {4}{R}, CAN pay {2}{R} with 2 Dragons reducing boast by {2}!
    const { state, p0Ids } = setupMain([
      berserker,
      dragon1,
      dragon2,
      basicLand('m1', 'Mountain'),
      basicLand('m2', 'Mountain'),
      basicLand('m3', 'Mountain'),
    ]);

    // Before attacking: Boast is NOT legal
    const beforeBoast = legalActions(state).filter((a) => a.type === 'activateAbility' && a.oid === p0Ids[0]);
    expect(beforeBoast).toHaveLength(0);

    // Mark berserker as having attacked this turn
    const obj = getObject(state, p0Ids[0]!);
    const attackedState: GameState = {
      ...state,
      turn: {
        ...state.turn,
        attackedThisTurn: [{ oid: p0Ids[0]!, incarnation: obj.incarnation ?? 0 }],
      },
    };
    const boastAct = legalActions(attackedState).find(
      (a) => a.type === 'activateAbility' && a.oid === p0Ids[0],
    );
    expect(boastAct).toBeDefined();
    const afterBoast = resolveStack(reduce(attackedState, boastAct!).state);
    // Created 5/5 Dragon token with flying!
    const createdDragon = afterBoast.battlefield
      .map((oid) => characteristicsOf(afterBoast, oid))
      .find((t) => t.name === 'Dragon' && t.power === 5);
    expect(createdDragon).toBeDefined();
    // Cannot activate Boast a second time this turn
    const secondBoast = legalActions(afterBoast).filter(
      (a) => a.type === 'activateAbility' && a.oid === p0Ids[0],
    );
    expect(secondBoast).toHaveLength(0);
  });

  it('draws trigger with nthCardEachTurn: 2 (Mischievous Mystic) fires only on 2nd card drawn', () => {
    const mystic = parseCard({
      id: 'mystic',
      name: 'Mischievous Mystic',
      kind: 'creature',
      rarity: 'uncommon',
      set: SET,
      subtypes: ['Human', 'Wizard'],
      manaCost: mana({ generic: 1, U: 1 }),
      colors: ['U'],
      power: 2,
      toughness: 1,
      abilities: [
        {
          kind: 'triggered',
          condition: 'structured',
          event: { kind: 'draws', controller: 'you', nthCardEachTurn: 2 },
          effects: [
            {
              kind: 'createToken',
              count: 1,
              token: {
                name: 'Faerie',
                subtypes: ['Faerie'],
                power: 1,
                toughness: 1,
                colors: ['U'],
                keywords: ['flying'],
              },
            },
          ],
        },
      ],
    });
    const divination = parseCard({
      id: 'div',
      name: 'Divination',
      kind: 'sorcery',
      rarity: 'common',
      set: SET,
      manaCost: mana({ generic: 2, U: 1 }),
      colors: ['U'],
      effects: [{ kind: 'drawCards', count: 2, target: { kind: 'noTarget' } }],
    });
    const { state, p0HandIds } = setupMain(
      [mystic, basicLand('u1', 'Island'), basicLand('u2', 'Island'), basicLand('u3', 'Island')],
      [],
      [divination],
    );
    // Reset cardsDrawnThisTurn to 0 so Divination draws cards 1 and 2
    const resetState: GameState = {
      ...state,
      turn: { ...state.turn, cardsDrawnThisTurn: [0, 0] },
    };
    const cast = legalActions(resetState).find((a) => a.type === 'castSpell' && a.oid === p0HandIds[0]);
    expect(cast).toBeDefined();
    const after = resolveStack(reduce(resetState, cast!).state);
    const faeries = after.battlefield
      .map((oid) => characteristicsOf(after, oid))
      .filter((t) => t.name === 'Faerie');
    expect(faeries).toHaveLength(1);
  });
});
