import { mana, parseCard, type Card, type LandCard } from '@mtg/dsl';
import {
  beginTrace,
  characteristicsOf,
  counterCount,
  createGame,
  getObject,
  legalActions,
  moveObject,
  reduce,
  resolveManaProduces,
  withObjects,
  type Action,
  type GameState,
  type ObjectId,
} from '@mtg/kernel';
import { describe, expect, it } from 'vitest';

const SET = { code: 'P25', collectorNumber: 1 } as const;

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
  colors: ('W' | 'U' | 'B' | 'R' | 'G')[],
  manaCost: ReturnType<typeof mana>,
  supertypes: 'legendary'[] = [],
): Card {
  return parseCard({
    id,
    name,
    kind: 'creature',
    rarity: 'rare',
    set: SET,
    supertypes,
    subtypes: ['Human'],
    manaCost,
    colors,
    power: 2,
    toughness: 2,
  });
}

function makeMainPhaseState(
  p0Hand: Card[],
  p0Battlefield: Card[] = [],
  p0Graveyard: Card[] = [],
  p1Battlefield: Card[] = [],
): GameState {
  const deck0 = [
    ...p0Hand,
    ...p0Battlefield,
    ...p0Graveyard,
    ...Array.from({ length: 20 }, (_, i) => basicLand(`f0-${i}`, 'Forest')),
  ];
  const deck1 = [...p1Battlefield, ...Array.from({ length: 25 }, (_, i) => basicLand(`f1-${i}`, 'Forest'))];
  let state = createGame({
    decks: [
      { name: 'P0', cards: deck0 },
      { name: 'P1', cards: deck1 },
    ],
    seed: '25a',
  }).state;

  for (let i = 0; i < 6; i += 1) {
    const keep = legalActions(state).find((a) => a.type === 'keepHand');
    if (!keep) break;
    state = reduce(state, keep).state;
  }
  for (let i = 0; i < 40; i += 1) {
    if (state.turn.step === 'precombatMain' && state.turn.active === 0 && state.turn.priority === 0) break;
    const pass = legalActions(state).find((a) => a.type === 'passPriority');
    if (!pass) break;
    state = reduce(state, pass).state;
  }

  const allOids = [
    ...state.players[0].hand,
    ...state.players[0].library,
    ...state.players[0].graveyard,
    ...state.players[1].hand,
    ...state.players[1].library,
    ...state.players[1].graveyard,
  ];
  const byId = (id: string): ObjectId => {
    const found = allOids.find((oid) => getObject(state, oid).card.id === id);
    if (!found) throw new Error(`missing card ${id}`);
    return found;
  };

  let trace = beginTrace(state);
  for (const oid of [...trace.state.players[0].hand]) {
    trace = moveObject(trace, oid, 'library');
  }
  for (const card of p0Hand) {
    trace = moveObject(trace, byId(card.id), 'hand');
  }
  for (const card of p0Battlefield) {
    trace = moveObject(trace, byId(card.id), 'battlefield', { tapped: false, controller: 0 });
  }
  for (const card of p0Graveyard) {
    trace = moveObject(trace, byId(card.id), 'graveyard');
  }
  for (const card of p1Battlefield) {
    trace = moveObject(trace, byId(card.id), 'battlefield', { tapped: false, controller: 1 });
  }
  return trace.state;
}

function resolveStack(state: GameState): GameState {
  let current = state;
  let guard = 0;
  while (current.stack.length > 0 && guard < 20) {
    guard += 1;
    const priority = current.turn.priority;
    if (priority === null) break;
    current = reduce(current, { type: 'passPriority', player: priority }).state;
  }
  return current;
}

describe('Pareto 25A kernel land execution', () => {
  it('executes Hall of Storm Giants ward {3} animation and Lair of the Hydra variable X/X animation', () => {
    const hall = parseCard({
      id: 'hall-storm',
      name: 'Hall of Storm Giants',
      kind: 'land',
      rarity: 'rare',
      set: SET,
      producesMana: ['U'],
      abilities: [
        {
          kind: 'activated',
          cost: { mana: mana({ generic: 5, U: 1 }), tapSelf: false, sacrificeSelf: false },
          effects: [
            {
              kind: 'animateLandSpecial',
              power: 7,
              toughness: 7,
              colors: ['U'],
              subtypes: ['Giant'],
              keywords: [],
              printedDurationFirst: true,
              grantedSpecial: { kind: 'ward', generic: 3 },
            },
          ],
        },
      ],
    }) as LandCard;

    let state = makeMainPhaseState([], [hall]);
    state = {
      ...state,
      players: [{ ...state.players[0], pool: { ...state.players[0].pool, U: 6 } }, state.players[1]],
    };
    const hallOid = state.battlefield[0]!;
    const activateHall = legalActions(state).find(
      (a) => a.type === 'activateAbility' && a.oid === hallOid && a.abilityIndex === 0,
    );
    expect(activateHall).toBeDefined();
    state = reduce(state, activateHall!).state;
    state = resolveStack(state);
    const traits = characteristicsOf(state, hallOid);
    expect(traits.cardTypes).toContain('creature');
    expect(traits.cardTypes).toContain('land');
    expect(traits.power).toBe(7);
    expect(traits.toughness).toBe(7);
    expect(traits.subtypes).toContain('Giant');
    expect(traits.keywordAbilities.some((k) => k.kind === 'ward')).toBe(true);

    const hydra = parseCard({
      id: 'lair-hydra',
      name: 'Lair of the Hydra',
      kind: 'land',
      rarity: 'rare',
      set: SET,
      producesMana: ['G'],
      abilities: [
        {
          kind: 'activated',
          cost: { mana: mana({ G: 1, hasX: true }), tapSelf: false, sacrificeSelf: false },
          effects: [
            {
              kind: 'animateLandSpecial',
              power: 'chosenX',
              toughness: 'chosenX',
              colors: ['G'],
              subtypes: ['Hydra'],
              keywords: [],
              printedDurationFirst: true,
              xCantBeZero: true,
            },
          ],
        },
      ],
    }) as LandCard;

    let hydraState = makeMainPhaseState([], [hydra]);
    hydraState = {
      ...hydraState,
      players: [
        { ...hydraState.players[0], pool: { ...hydraState.players[0].pool, G: 5 } },
        hydraState.players[1],
      ],
    };
    const hydraOid = hydraState.battlefield[0]!;
    const activateHydra = legalActions(hydraState).find(
      (a) => a.type === 'activateAbility' && a.oid === hydraOid && a.abilityIndex === 0 && a.x === 4,
    );
    expect(activateHydra).toBeDefined();
    hydraState = reduce(hydraState, activateHydra!).state;
    hydraState = resolveStack(hydraState);
    const hTraits = characteristicsOf(hydraState, hydraOid);
    expect(hTraits.power).toBe(4);
    expect(hTraits.toughness).toBe(4);
    expect(hTraits.subtypes).toContain('Hydra');
  });

  it('executes Pit of Offerings linked graveyard exile and exiled-card-color mana resolution', () => {
    const redBear = makeCreature('red-bear', 'Red Bear', ['R'], mana({ generic: 1, R: 1 }));
    const pit = parseCard({
      id: 'pit-offerings',
      name: 'Pit of Offerings',
      kind: 'land',
      rarity: 'uncommon',
      set: SET,
      subtypes: ['Cave'],
      producesMana: ['C'],
      entryReplacement: { kind: 'entersTapped' },
      abilities: [
        {
          kind: 'triggered',
          condition: 'selfEnters',
          effects: [
            {
              kind: 'exileUpToCardsFromGraveyardsLinked',
              maxCount: 3,
              target: { kind: 'targetCardInAGraveyard', count: 3 },
            },
          ],
        },
        {
          kind: 'activated',
          cost: { mana: mana(), tapSelf: true, sacrificeSelf: false },
          effects: [{ kind: 'addMana', produces: { kind: 'exiledCardsColors' }, amount: 1 }],
        },
      ],
    }) as LandCard;

    let state = makeMainPhaseState([pit], [], [redBear]);
    const pitOid = state.players[0].hand[0]!;
    const redOid = state.players[0].graveyard[0]!;
    state = reduce(state, { type: 'playLand', player: 0, oid: pitOid }).state;
    expect(getObject(state, pitOid).tapped).toBe(true);

    // Drive pending trigger-target and staged plural-target decisions for Pit of Offerings ETB
    for (let i = 0; i < 6; i += 1) {
      const actions = legalActions(state);
      const pickCard = actions.find(
        (a) =>
          (a.type === 'chooseTriggerTargets' &&
            (a.targets.some((t) => t?.kind === 'card' && t.oid === redOid) ||
              (a.multiTargets?.[0]?.some((t) => t.kind === 'card' && t.oid === redOid) ?? false))) ||
          (a.type === 'choosePluralTarget' &&
            a.target !== null &&
            a.target.kind === 'card' &&
            a.target.oid === redOid),
      );
      if (pickCard) {
        state = reduce(state, pickCard).state;
        continue;
      }
      const startOrFinish = actions.find(
        (a) => a.type === 'chooseTriggerTargets' || (a.type === 'choosePluralTarget' && a.target === null),
      );
      if (startOrFinish) {
        state = reduce(state, startOrFinish).state;
        continue;
      }
      break;
    }
    state = resolveStack(state);
    expect(getObject(state, redOid).zone).toBe('exile');
    expect(resolveManaProduces(state, 0, { kind: 'exiledCardsColors' }, new Set(), pitOid)).toEqual(['R']);
  });

  it('executes Thriving Isle entersTappedChooseColor (excluding blue) and taps for fixed or chosen color', () => {
    const thriving = parseCard({
      id: 'thriving-isle',
      name: 'Thriving Isle',
      kind: 'land',
      rarity: 'common',
      set: SET,
      producesMana: [],
      entryReplacement: { kind: 'entersTappedChooseColor', exceptColor: 'U', printedAsItEnters: true },
      abilities: [
        {
          kind: 'activated',
          cost: { mana: mana(), tapSelf: true, sacrificeSelf: false },
          effects: [{ kind: 'addMana', produces: { kind: 'chosenColor', fixed: 'U' }, amount: 1 }],
        },
      ],
    }) as LandCard;

    let state = makeMainPhaseState([thriving]);
    const oid = state.players[0].hand[0]!;
    state = reduce(state, { type: 'playLand', player: 0, oid }).state;
    const colorChoices = legalActions(state).filter(
      (a): a is Extract<Action, { type: 'chooseEntryColors' }> => a.type === 'chooseEntryColors',
    );
    expect(colorChoices).toHaveLength(4);
    expect(colorChoices.some((a) => a.colors[0] === 'U')).toBe(false);

    const pickGreen = colorChoices.find((a) => a.colors[0] === 'G')!;
    state = reduce(state, pickGreen).state;
    expect(getObject(state, oid).tapped).toBe(true);
    expect(
      [...resolveManaProduces(state, 0, { kind: 'chosenColor', fixed: 'U' }, new Set(), oid)].sort(),
    ).toEqual(['G', 'U']);
  });

  it('executes Rivendell legendary creature entry check and Hickory Woodlot depletion counter sacrifice', () => {
    const legend = makeCreature('leg-1', 'Aragorn', ['U'], mana({ generic: 2, U: 1 }), ['legendary']);
    const rivendell = parseCard({
      id: 'rivendell',
      name: 'Rivendell',
      kind: 'land',
      rarity: 'rare',
      set: SET,
      supertypes: ['legendary'],
      producesMana: ['U'],
      entryReplacement: {
        kind: 'entersTappedUnlessCondition',
        condition: { kind: 'controlsLegendaryCreature' },
      },
    }) as LandCard;

    let withoutLegend = makeMainPhaseState([rivendell]);
    const rOid1 = withoutLegend.players[0].hand[0]!;
    withoutLegend = reduce(withoutLegend, { type: 'playLand', player: 0, oid: rOid1 }).state;
    expect(getObject(withoutLegend, rOid1).tapped).toBe(true);

    let withLegend = makeMainPhaseState([rivendell], [legend]);
    const rOid2 = withLegend.players[0].hand[0]!;
    withLegend = reduce(withLegend, { type: 'playLand', player: 0, oid: rOid2 }).state;
    expect(getObject(withLegend, rOid2).tapped).toBe(false);

    // Hickory Woodlot: enters tapped with 2 depletion counters, sacrifices when 0 remain
    const woodlot = parseCard({
      id: 'woodlot',
      name: 'Hickory Woodlot',
      kind: 'land',
      rarity: 'uncommon',
      set: SET,
      producesMana: [],
      entryReplacement: {
        kind: 'entersWithCounters',
        counter: 'depletion',
        count: 2,
        alsoEntersTapped: true,
      },
      abilities: [
        {
          kind: 'activated',
          cost: {
            mana: mana(),
            tapSelf: true,
            sacrificeSelf: false,
            removeCounter: { counter: 'depletion', count: 1 },
          },
          effects: [
            { kind: 'addMana', produces: ['G'], amount: 2 },
            { kind: 'sacrificeSelfIfNoCounters', counter: 'depletion' },
          ],
        },
      ],
    }) as LandCard;

    let wState = makeMainPhaseState([woodlot]);
    const wOid = wState.players[0].hand[0]!;
    wState = reduce(wState, { type: 'playLand', player: 0, oid: wOid }).state;
    expect(getObject(wState, wOid).tapped).toBe(true);
    expect(counterCount(getObject(wState, wOid).counters, 'depletion')).toBe(2);

    // Untap and tap twice for mana -> sacrificed on second tap
    wState = {
      ...wState,
      objects: withObjects(wState.objects, { [wOid]: { ...getObject(wState, wOid), tapped: false } }),
    };
    wState = reduce(wState, { type: 'activateManaAbility', player: 0, oid: wOid, color: 'G' }).state;
    expect(counterCount(getObject(wState, wOid).counters, 'depletion')).toBe(1);
    expect(getObject(wState, wOid).zone).toBe('battlefield');

    wState = {
      ...wState,
      objects: withObjects(wState.objects, { [wOid]: { ...getObject(wState, wOid), tapped: false } }),
    };
    wState = reduce(wState, { type: 'activateManaAbility', player: 0, oid: wOid, color: 'G' }).state;
    expect(getObject(wState, wOid).zone).toBe('graveyard');
    expect(wState.players[0].pool.G).toBe(4);
  });

  it("executes Urza's Tron conditional colorless mana and Blast Zone LKI charge-counter destruction", () => {
    const mine = parseCard({
      id: 'urza-mine',
      name: "Urza's Mine",
      kind: 'land',
      rarity: 'common',
      set: SET,
      subtypes: ["Urza's", 'Mine'],
      producesMana: [],
      abilities: [
        {
          kind: 'activated',
          cost: { mana: mana(), tapSelf: true, sacrificeSelf: false },
          effects: [{ kind: 'addManaUrzaTron', requiredSubtypes: ['Power-Plant', 'Tower'], bonusAmount: 2 }],
        },
      ],
    }) as LandCard;
    const plant = parseCard({
      id: 'urza-plant',
      name: "Urza's Power Plant",
      kind: 'land',
      rarity: 'common',
      set: SET,
      subtypes: ["Urza's", 'Power-Plant'],
      producesMana: ['C'],
    }) as LandCard;
    const tower = parseCard({
      id: 'urza-tower',
      name: "Urza's Tower",
      kind: 'land',
      rarity: 'common',
      set: SET,
      subtypes: ["Urza's", 'Tower'],
      producesMana: ['C'],
    }) as LandCard;

    let alone = makeMainPhaseState([], [mine]);
    const mineOid1 = alone.battlefield[0]!;
    alone = reduce(alone, { type: 'activateManaAbility', player: 0, oid: mineOid1, color: 'C' }).state;
    expect(alone.players[0].pool.C).toBe(1);

    let tron = makeMainPhaseState([], [mine, plant, tower]);
    const mineOid2 = tron.battlefield.find((oid) => getObject(tron, oid).card.id === 'urza-mine')!;
    tron = reduce(tron, { type: 'activateManaAbility', player: 0, oid: mineOid2, color: 'C' }).state;
    expect(tron.players[0].pool.C).toBe(2);

    // Blast Zone: enters with 1 charge counter; sacrifices to destroy MV 1 nonlands, sparing MV 2 & lands
    const oneDrop = makeCreature('one-drop', 'One Drop', ['W'], mana({ W: 1 }));
    const twoDrop = makeCreature('two-drop', 'Two Drop', ['W'], mana({ generic: 1, W: 1 }));
    const blastZone = parseCard({
      id: 'blast-zone',
      name: 'Blast Zone',
      kind: 'land',
      rarity: 'rare',
      set: SET,
      producesMana: ['C'],
      entryReplacement: { kind: 'entersWithCounters', counter: 'charge', count: 1 },
      abilities: [
        {
          kind: 'activated',
          cost: { mana: mana({ generic: 3 }), tapSelf: true, sacrificeSelf: true },
          effects: [{ kind: 'destroyNonlandEqualSourceCounters', counter: 'charge' }],
        },
      ],
    }) as LandCard;

    let bzState = makeMainPhaseState([blastZone], [], [], [oneDrop, twoDrop]);
    const bzOid = bzState.players[0].hand[0]!;
    bzState = reduce(bzState, { type: 'playLand', player: 0, oid: bzOid }).state;
    expect(counterCount(getObject(bzState, bzOid).counters, 'charge')).toBe(1);
    bzState = {
      ...bzState,
      players: [{ ...bzState.players[0], pool: { ...bzState.players[0].pool, C: 3 } }, bzState.players[1]],
    };
    const activateBz = legalActions(bzState).find(
      (a) => a.type === 'activateAbility' && a.oid === bzOid && a.abilityIndex === 0,
    );
    expect(activateBz).toBeDefined();
    bzState = reduce(bzState, activateBz!).state;
    bzState = resolveStack(bzState);
    const oneOid = [...bzState.battlefield, ...bzState.players[1].graveyard].find(
      (oid) => getObject(bzState, oid).card.id === 'one-drop',
    )!;
    const twoOid = [...bzState.battlefield, ...bzState.players[1].graveyard].find(
      (oid) => getObject(bzState, oid).card.id === 'two-drop',
    )!;
    expect(getObject(bzState, oneOid).zone).toBe('graveyard');
    expect(getObject(bzState, twoOid).zone).toBe('battlefield');
  });
});
