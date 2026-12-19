import { mana, parseCard, ZERO_MANA_COST, type Card, type LandCard } from '@mtg/dsl';
import {
  beginTrace,
  counterCount,
  createGame,
  getObject,
  legalActions,
  moveObject,
  reduce,
  type Action,
  type GameState,
  type ObjectId,
} from '@mtg/kernel';
import { describe, expect, it } from 'vitest';

const SET = { code: 'P24', collectorNumber: 1 } as const;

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
  opts: {
    power?: number;
    toughness?: number;
    colors?: ('W' | 'U' | 'B' | 'R' | 'G')[];
    manaCost?: ReturnType<typeof mana>;
    keywords?: ('flying' | 'vigilance')[];
    subtypes?: string[];
    supertypes?: 'legendary'[];
  } = {},
): Card {
  return parseCard({
    id,
    name,
    kind: 'creature',
    rarity: 'common',
    set: SET,
    supertypes: opts.supertypes ?? [],
    subtypes: opts.subtypes ?? ['Human'],
    manaCost: opts.manaCost ?? mana({ generic: 2 }),
    colors: opts.colors ?? [],
    power: opts.power ?? 2,
    toughness: opts.toughness ?? 2,
    keywords: opts.keywords ?? [],
  });
}

function makeArtifact(id: string, name: string, abilities: Card['abilities'] = []): Card {
  return parseCard({
    id,
    name,
    kind: 'artifact',
    rarity: 'common',
    set: SET,
    manaCost: mana({ generic: 2 }),
    colors: [],
    abilities,
  });
}

function makeState(opts: {
  p0Hand?: Card[];
  p0Bf?: Card[];
  p0Gy?: Card[];
  p1Hand?: Card[];
  p1Bf?: Card[];
  p1Gy?: Card[];
  p1Lib?: Card[];
}): GameState {
  const deck0 = [
    ...(opts.p0Hand ?? []),
    ...(opts.p0Bf ?? []),
    ...(opts.p0Gy ?? []),
    ...Array.from({ length: 20 }, (_, i) => basicLand(`l0-${i}`, 'Island')),
  ];
  const deck1 = [
    ...(opts.p1Hand ?? []),
    ...(opts.p1Bf ?? []),
    ...(opts.p1Gy ?? []),
    ...(opts.p1Lib ?? []),
    ...Array.from({ length: 20 }, (_, i) => basicLand(`l1-${i}`, 'Forest')),
  ];
  let state = createGame({
    decks: [
      { name: 'P0', cards: deck0 },
      { name: 'P1', cards: deck1 },
    ],
    seed: '2402',
  }).state;

  // Complete mulligans for both seats.
  for (let i = 0; i < 6; i += 1) {
    const keep = legalActions(state).find((a) => a.type === 'keepHand');
    if (keep === undefined) break;
    state = reduce(state, keep).state;
  }

  // Advance to Player 0's precombat main phase.
  for (let guard = 0; guard < 40; guard += 1) {
    if (state.turn.step === 'precombatMain' && state.turn.active === 0 && state.turn.priority === 0) break;
    const pass = legalActions(state).find((a) => a.type === 'passPriority');
    if (pass === undefined) break;
    state = reduce(state, pass).state;
  }

  // Move everything back to library first, then place requested zones deterministically.
  const resetZone = (seat: 0 | 1) => {
    const p = state.players[seat];
    for (const oid of [...p.hand]) {
      state = moveObject(beginTrace(state), oid, 'library').state;
    }
  };
  resetZone(0);
  resetZone(1);

  const findInLib = (seat: 0 | 1, cardId: string): ObjectId => {
    const found = state.players[seat].library.find((oid) => getObject(state, oid).card.id === cardId);
    if (found === undefined) throw new Error(`missing card ${cardId} in seat ${seat}`);
    return found;
  };

  for (const c of opts.p0Hand ?? []) {
    state = moveObject(beginTrace(state), findInLib(0, c.id), 'hand').state;
  }
  for (const c of opts.p0Bf ?? []) {
    state = moveObject(beginTrace(state), findInLib(0, c.id), 'battlefield', { controller: 0 }).state;
  }
  for (const c of opts.p0Gy ?? []) {
    state = moveObject(beginTrace(state), findInLib(0, c.id), 'graveyard').state;
  }
  for (const c of opts.p1Hand ?? []) {
    state = moveObject(beginTrace(state), findInLib(1, c.id), 'hand').state;
  }
  for (const c of opts.p1Bf ?? []) {
    state = moveObject(beginTrace(state), findInLib(1, c.id), 'battlefield', { controller: 1 }).state;
  }
  for (const c of opts.p1Gy ?? []) {
    state = moveObject(beginTrace(state), findInLib(1, c.id), 'graveyard').state;
  }
  return state;
}

function passBoth(state: GameState): GameState {
  let cur = state;
  for (let i = 0; i < 4 && cur.stack.length > 0; i += 1) {
    const pass = legalActions(cur).find((a) => a.type === 'passPriority');
    if (pass === undefined) break;
    cur = reduce(cur, pass).state;
  }
  return cur;
}

describe('Pareto 24B kernel execution: removal and counterspells', () => {
  it('removeDisjunctivePermanent targets artifact, enchantment, or flying creature and excludes ground creatures', () => {
    const brokenWings = parseCard({
      id: 'broken-wings',
      name: 'Broken Wings',
      kind: 'instant',
      rarity: 'common',
      set: SET,
      manaCost: mana({ generic: 2, G: 1 }),
      colors: ['G'],
      effects: [
        {
          kind: 'removeDisjunctivePermanent',
          action: 'destroy',
          target: { kind: 'targetPermanent' },
          alternatives: [
            { cardType: 'artifact' },
            { cardType: 'enchantment' },
            { cardType: 'creature', withKeyword: 'flying' },
          ],
        },
      ],
    });
    const flier = makeCreature('flier', 'Wind Drake', { keywords: ['flying'] });
    const bear = makeCreature('bear', 'Grizzly Bears');
    const rock = makeArtifact('rock', 'Mind Stone');
    const state = makeState({
      p0Hand: [brokenWings],
      p0Bf: [basicLand('g1', 'Forest'), basicLand('g2', 'Forest'), basicLand('g3', 'Forest')],
      p1Bf: [flier, bear, rock],
    });

    const castActions = legalActions(state).filter(
      (a): a is Extract<Action, { type: 'castSpell' }> => a.type === 'castSpell',
    );
    const targetedNames = castActions.map((a) => {
      const t = a.targets[0];
      return t?.kind === 'permanent' ? getObject(state, t.oid).card.name : '';
    });
    expect(targetedNames).toContain('Wind Drake');
    expect(targetedNames).toContain('Mind Stone');
    expect(targetedNames).not.toContain('Grizzly Bears');

    const hitFlier = castActions.find(
      (a) =>
        a.targets[0]?.kind === 'permanent' && getObject(state, a.targets[0].oid).card.name === 'Wind Drake',
    )!;
    const after = passBoth(reduce(state, hitFlier).state);
    expect(after.battlefield.some((oid) => getObject(after, oid).card.name === 'Wind Drake')).toBe(false);
    expect(after.battlefield.some((oid) => getObject(after, oid).card.name === 'Grizzly Bears')).toBe(true);
  });

  it('Feed the Swarm destroys opponent creature and makes controller lose life equal to mana value', () => {
    const feed = parseCard({
      id: 'feed',
      name: 'Feed the Swarm',
      kind: 'sorcery',
      rarity: 'common',
      set: SET,
      manaCost: mana({ generic: 1, B: 1 }),
      colors: ['B'],
      effects: [
        {
          kind: 'removeTargetWithFollowup',
          action: 'destroy',
          target: {
            kind: 'targetPermanentOpponentControls',
            filter: { cardTypes: ['creature', 'enchantment'] },
          },
          followup: { kind: 'controllerLosesLifeEqualToManaValue' },
        },
      ],
    });
    const fatty = makeCreature('fatty', 'Colossal Dreadmaw', {
      manaCost: mana({ generic: 4, G: 2 }),
      colors: ['G'],
      power: 6,
      toughness: 6,
    });
    const state = makeState({
      p0Hand: [feed],
      p0Bf: [basicLand('b1', 'Swamp'), basicLand('b2', 'Swamp')],
      p1Bf: [fatty],
    });
    const cast = legalActions(state).find((a) => a.type === 'castSpell')!;
    const after = passBoth(reduce(state, cast).state);
    expect(after.battlefield.some((oid) => getObject(after, oid).card.name === 'Colossal Dreadmaw')).toBe(
      false,
    );
    expect(after.players[0].life).toBe(14);
  });

  it('Cut Down (maxPowerPlusToughness) targets P+T <= 5 and rejects larger creatures', () => {
    const cutDown = parseCard({
      id: 'cut-down',
      name: 'Cut Down',
      kind: 'instant',
      rarity: 'uncommon',
      set: SET,
      manaCost: mana({ B: 1 }),
      colors: ['B'],
      effects: [
        {
          kind: 'destroyPermanent',
          target: { kind: 'targetCreature', restriction: { kind: 'maxPowerPlusToughness', total: 5 } },
        },
      ],
    });
    const small = makeCreature('small', 'Small Guy', { power: 2, toughness: 3 });
    const big = makeCreature('big', 'Big Guy', { power: 3, toughness: 3 });
    const state = makeState({
      p0Hand: [cutDown],
      p0Bf: [basicLand('b1', 'Swamp')],
      p1Bf: [small, big],
    });
    const casts = legalActions(state).filter(
      (a): a is Extract<Action, { type: 'castSpell' }> => a.type === 'castSpell',
    );
    expect(casts).toHaveLength(1);
    const targetOid = casts[0]!.targets[0];
    expect(targetOid?.kind === 'permanent' ? getObject(state, targetOid.oid).card.name : '').toBe(
      'Small Guy',
    );
  });

  it('Wake of Destruction destroys target land and all other lands with the same name', () => {
    const wake = parseCard({
      id: 'wake',
      name: 'Wake of Destruction',
      kind: 'sorcery',
      rarity: 'rare',
      set: SET,
      manaCost: mana({ generic: 4, R: 2 }),
      colors: ['R'],
      effects: [
        {
          kind: 'removeTargetAndSameName',
          action: 'destroy',
          target: { kind: 'targetPermanent', filter: { cardTypes: ['land'] } },
          sameNameScope: 'allPermanents',
          matchFilter: { cardTypes: ['land'] },
        },
      ],
    });
    const state = makeState({
      p0Hand: [wake],
      p0Bf: Array.from({ length: 6 }, (_, i) => basicLand(`m${i}`, 'Mountain')),
      p1Bf: [basicLand('f1', 'Forest'), basicLand('f2', 'Forest'), basicLand('p1', 'Plains')],
    });
    const castOnForest = legalActions(state).find(
      (a): a is Extract<Action, { type: 'castSpell' }> =>
        a.type === 'castSpell' &&
        a.targets[0]?.kind === 'permanent' &&
        getObject(state, a.targets[0].oid).card.name === 'Forest',
    )!;
    const after = passBoth(reduce(state, castOnForest).state);
    expect(after.battlefield.filter((oid) => getObject(after, oid).card.name === 'Forest')).toHaveLength(0);
    expect(after.battlefield.filter((oid) => getObject(after, oid).card.name === 'Plains')).toHaveLength(1);
  });

  it('Planar Incision blinks target creature and returns it with a +1/+1 counter', () => {
    const incision = parseCard({
      id: 'incision',
      name: 'Planar Incision',
      kind: 'instant',
      rarity: 'common',
      set: SET,
      manaCost: mana({ generic: 1, U: 1 }),
      colors: ['U'],
      effects: [
        {
          kind: 'blinkPermanent',
          returnController: 'owner',
          withPlusOneCounter: true,
          target: { kind: 'targetPermanent', filter: { cardTypes: ['artifact', 'creature'] } },
        },
      ],
    });
    const bear = makeCreature('bear', 'Runeclaw Bear');
    const state = makeState({
      p0Hand: [incision],
      p0Bf: [basicLand('u1', 'Island'), basicLand('u2', 'Island'), bear],
    });
    const cast = legalActions(state).find((a) => a.type === 'castSpell')!;
    const after = passBoth(reduce(state, cast).state);
    const returnedOid = after.battlefield.find((oid) => getObject(after, oid).card.name === 'Runeclaw Bear')!;
    expect(counterCount(getObject(after, returnedOid).counters, 'plusOnePlusOne')).toBe(1);
  });

  it('Hindering Light counters a spell targeting your permanent and draws a card', () => {
    const bolt = parseCard({
      id: 'bolt',
      name: 'Lightning Bolt',
      kind: 'instant',
      rarity: 'common',
      set: SET,
      manaCost: mana({ R: 1 }),
      colors: ['R'],
      effects: [{ kind: 'dealDamage', amount: 3, target: { kind: 'anyTarget' } }],
    });
    const hindering = parseCard({
      id: 'hindering',
      name: 'Hindering Light',
      kind: 'instant',
      rarity: 'common',
      set: SET,
      manaCost: mana({ W: 1, U: 1 }),
      colors: ['W', 'U'],
      effects: [
        { kind: 'counterSpell', spellFilter: { targetSubject: 'youOrPermanentYouControl' } },
        { kind: 'drawCards', count: 1, target: { kind: 'noTarget' } },
      ],
    });
    const bear = makeCreature('bear', 'Own Bear');
    const state = makeState({
      p0Hand: [bolt],
      p0Bf: [basicLand('r1', 'Mountain')],
      p1Hand: [hindering],
      p1Bf: [basicLand('w1', 'Plains'), basicLand('u1', 'Island'), bear],
    });
    // P0 casts Bolt targeting P1's bear, then passes priority to P1.
    const castBolt = legalActions(state).find(
      (a): a is Extract<Action, { type: 'castSpell' }> =>
        a.type === 'castSpell' &&
        a.targets[0]?.kind === 'permanent' &&
        getObject(state, a.targets[0].oid).card.name === 'Own Bear',
    )!;
    let cur = reduce(state, castBolt).state;
    cur = reduce(cur, { type: 'passPriority', player: 0 }).state;
    const p1HandBefore = cur.players[1].hand.length;
    const castHindering = legalActions(cur).find(
      (a): a is Extract<Action, { type: 'castSpell' }> => a.type === 'castSpell',
    );
    expect(castHindering).toBeDefined();
    const after = passBoth(reduce(cur, castHindering!).state);
    expect(after.battlefield.some((oid) => getObject(after, oid).card.name === 'Own Bear')).toBe(true);
    expect(after.players[1].hand.length).toBe(p1HandBefore); // -1 cast +1 draw
  });

  it('Ouphe Vandals counters an activated ability from an artifact source and destroys the artifact', () => {
    const rock = makeArtifact('rock', 'Tap Rock', [
      {
        kind: 'activated',
        cost: { mana: ZERO_MANA_COST, tapSelf: true, sacrificeSelf: false },
        effects: [{ kind: 'drawCards', count: 1, target: { kind: 'noTarget' } }],
      },
    ]);
    const vandals = parseCard({
      id: 'vandals',
      name: 'Ouphe Vandals',
      kind: 'creature',
      rarity: 'uncommon',
      set: SET,
      manaCost: mana({ generic: 2, G: 1 }),
      colors: ['G'],
      subtypes: ['Ouphe', 'Rogue'],
      power: 2,
      toughness: 2,
      abilities: [
        {
          kind: 'activated',
          cost: { mana: mana({ G: 1 }), tapSelf: false, sacrificeSelf: true },
          effects: [
            {
              kind: 'counterAbilityFiltered',
              abilityKinds: ['activated'],
              sourceFilter: { cardTypes: ['artifact'] },
              destroySourcePermanent: true,
            },
          ],
        },
      ],
    });
    const state = makeState({
      p0Bf: [rock],
      p1Bf: [vandals, basicLand('g1', 'Forest')],
    });
    const activateRock = legalActions(state).find((a) => a.type === 'activateAbility')!;
    let cur = reduce(state, activateRock).state;
    cur = reduce(cur, { type: 'passPriority', player: 0 }).state;
    const activateVandals = legalActions(cur).find((a) => a.type === 'activateAbility');
    expect(activateVandals).toBeDefined();
    const after = passBoth(reduce(cur, activateVandals!).state);
    expect(after.battlefield.some((oid) => getObject(after, oid).card.name === 'Tap Rock')).toBe(false);
    expect(after.players[0].hand).toHaveLength(0);
  });

  it('counterSpellUnlessDynamicToll (Thassa Rebuff) counters when opponent cannot pay devotion toll', () => {
    const bearSpell = makeCreature('bear-spell', 'Grizzly Bears');
    const rebuff = parseCard({
      id: 'rebuff',
      name: "Thassa's Rebuff",
      kind: 'instant',
      rarity: 'uncommon',
      set: SET,
      manaCost: mana({ generic: 1, U: 1 }),
      colors: ['U'],
      effects: [
        {
          kind: 'counterSpellUnlessDynamicToll',
          baseGeneric: 0,
          perUnitGeneric: 1,
          tollSource: { kind: 'devotion', color: 'U' },
        },
      ],
    });
    const bluePerm = makeCreature('blue-perm', 'Merfolk', {
      manaCost: mana({ U: 2 }),
      colors: ['U'],
    });
    const state = makeState({
      p0Hand: [bearSpell],
      p0Bf: [basicLand('f1', 'Forest'), basicLand('f2', 'Forest')],
      p1Hand: [rebuff],
      p1Bf: [basicLand('u1', 'Island'), basicLand('u2', 'Island'), bluePerm],
    });
    const castBear = legalActions(state).find((a) => a.type === 'castSpell')!;
    let cur = reduce(state, castBear).state;
    cur = reduce(cur, { type: 'passPriority', player: 0 }).state;
    const castRebuff = legalActions(cur).find((a) => a.type === 'castSpell')!;
    const after = passBoth(reduce(cur, castRebuff).state);
    // P0 tapped out so cannot pay {2} devotion toll -> Grizzly Bears is countered!
    expect(after.battlefield.some((oid) => getObject(after, oid).card.name === 'Grizzly Bears')).toBe(false);
    expect(
      after.players[0].graveyard.some((oid) => getObject(after, oid).card.name === 'Grizzly Bears'),
    ).toBe(true);
  });

  it('Release to Memory exiles opponent graveyard and creates 1/1 Spirits per creature card', () => {
    const release = parseCard({
      id: 'release',
      name: 'Release to Memory',
      kind: 'instant',
      rarity: 'rare',
      set: SET,
      manaCost: mana({ generic: 2, W: 1 }),
      colors: ['W'],
      effects: [
        {
          kind: 'exileGraveyardWithFollowup',
          target: { kind: 'targetOpponent' },
          wholeGraveyard: true,
          followup: {
            kind: 'createTokensPerExiledCreature',
            token: { power: 1, toughness: 1, colors: [], subtypes: ['Spirit'] },
          },
        },
      ],
    });
    const state = makeState({
      p0Hand: [release],
      p0Bf: [basicLand('w1', 'Plains'), basicLand('w2', 'Plains'), basicLand('w3', 'Plains')],
      p1Gy: [
        makeCreature('c1', 'Dead Bear 1'),
        makeCreature('c2', 'Dead Bear 2'),
        makeArtifact('a1', 'Dead Rock'),
      ],
    });
    const cast = legalActions(state).find((a) => a.type === 'castSpell')!;
    const after = passBoth(reduce(state, cast).state);
    expect(after.players[1].graveyard).toHaveLength(0);
    const spirits = after.battlefield.filter((oid) => getObject(after, oid).card.name === 'Spirit');
    expect(spirits).toHaveLength(2);
  });
});
