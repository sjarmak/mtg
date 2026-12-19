import {
  mana,
  parseCard,
  type ArtifactCard,
  type Card,
  type CreatureCard,
  type InstantCard,
  type LandCard,
  type PlaneswalkerCard,
  type SorceryCard,
} from '@mtg/dsl';
import {
  beginTrace,
  characteristicsOf,
  counterCount,
  createGame,
  getObject,
  legalActions,
  moveObject,
  placeCounters,
  putOnLibrary,
  reduce,
  withObjects,
  type Action,
  type GameState,
  type ObjectId,
} from '@mtg/kernel';
import { describe, expect, it } from 'vitest';

const SET = { code: 'P28', collectorNumber: 1 } as const;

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
  p0Graveyard: readonly Card[] = [],
  p0LibraryTop: readonly Card[] = [],
): {
  state: GameState;
  p0Ids: ObjectId[];
  p1Ids: ObjectId[];
  p0HandIds: ObjectId[];
} {
  const fillers = Array.from({ length: 24 }, (_, i) => basicLand(`f-${i}`, 'Mountain'));
  let state = createGame({
    decks: [
      {
        name: 'P0',
        cards: [...p0Battlefield, ...p0Hand, ...p0Graveyard, ...p0LibraryTop, ...fillers],
      },
      { name: 'P1', cards: [...p1Battlefield, ...fillers] },
    ],
    seed: '28b',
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
    const all = [...p.hand, ...p.library, ...p.graveyard];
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
  for (const c of p0Graveyard) {
    const oid = findCard(0, c.id);
    state = moveObject(beginTrace(state), oid, 'graveyard').state;
  }
  // Put p0LibraryTop cards on top of library in the given order (index 0 = very top)
  for (let i = p0LibraryTop.length - 1; i >= 0; i -= 1) {
    const oid = findCard(0, p0LibraryTop[i]!.id);
    state = putOnLibrary(beginTrace(state), oid, 'top').state;
  }

  return { state, p0Ids, p1Ids, p0HandIds };
}

function resolveStack(initial: GameState): GameState {
  let state = initial;
  for (let i = 0; i < 30 && state.stack.length > 0; i += 1) {
    const pass = legalActions(state).find((a) => a.type === 'passPriority');
    if (pass === undefined) break;
    state = reduce(state, pass).state;
  }
  return state;
}

function advanceToNextPlayerMain(initial: GameState, targetPlayer: 0 | 1): GameState {
  let state = initial;
  const startTurn = state.turn.number;
  for (let i = 0; i < 120; i += 1) {
    if (
      state.turn.number > startTurn &&
      state.turn.active === targetPlayer &&
      state.turn.step === 'precombatMain' &&
      state.turn.priority === targetPlayer
    ) {
      break;
    }
    const actions = legalActions(state);
    const step =
      actions.find((a) => a.type === 'passPriority') ??
      actions.find((a) => a.type === 'declareAttackers' && a.attackers.length === 0) ??
      actions.find((a) => a.type === 'declareBlockers' && a.blocks.length === 0) ??
      actions[0];
    if (step === undefined) break;
    state = reduce(state, step).state;
  }
  return state;
}

describe('Pareto 28B kernel execution: Activated Abilities & Impulse Draw', () => {
  it('adaptSelf (Pteramander) applies cost reduction and only adds counters when none are present (CR 701.43a)', () => {
    const pteramander = parseCard({
      id: 'ptera',
      name: 'Pteramander',
      kind: 'creature',
      rarity: 'uncommon',
      set: SET,
      manaCost: mana({ U: 1 }),
      colors: ['U'],
      subtypes: ['Salamander', 'Drake'],
      power: 1,
      toughness: 1,
      keywords: ['flying'],
      abilities: [
        {
          kind: 'activated',
          cost: { mana: mana({ generic: 7, U: 1 }), tapSelf: false, sacrificeSelf: false },
          costReduction: {
            amount: 1,
            forEach: {
              kind: 'filteredCount',
              zone: 'graveyard',
              whose: 'you',
              filter: { cardTypes: ['instant', 'sorcery'] },
            },
          },
          effects: [{ kind: 'adaptSelf', count: 4, printedReminder: true }],
        },
      ],
    }) as CreatureCard;

    const gyInstants = Array.from(
      { length: 7 },
      (_, i) =>
        parseCard({
          id: `opt-${i}`,
          name: `Opt ${i}`,
          kind: 'instant',
          rarity: 'common',
          set: SET,
          manaCost: mana({ U: 1 }),
          colors: ['U'],
          effects: [{ kind: 'drawCards', count: 1, target: { kind: 'noTarget' } }],
        }) as InstantCard,
    );

    const { state: start, p0Ids } = setupMain(
      [pteramander, basicLand('u1', 'Island'), basicLand('u2', 'Island')],
      [],
      [],
      gyInstants,
    );
    const pteraOid = p0Ids[0]!;

    // With 7 instants in graveyard, {7}{U} costs only {U} — affordable with 2 Islands!
    const act = legalActions(start).find(
      (a): a is Extract<Action, { type: 'activateAbility' }> =>
        a.type === 'activateAbility' && a.oid === pteraOid && a.abilityIndex === 0,
    );
    expect(act).toBeDefined();
    let state = resolveStack(reduce(start, act!).state);
    expect(counterCount(getObject(state, pteraOid).counters, 'plusOnePlusOne')).toBe(4);
    expect(characteristicsOf(state, pteraOid).power).toBe(5);
    expect(characteristicsOf(state, pteraOid).toughness).toBe(5);

    // Activating Adapt again when it already has +1/+1 counters adds NO more counters (CR 701.43a)
    const act2 = legalActions(state).find(
      (a): a is Extract<Action, { type: 'activateAbility' }> =>
        a.type === 'activateAbility' && a.oid === pteraOid && a.abilityIndex === 0,
    );
    expect(act2).toBeDefined();
    state = resolveStack(reduce(state, act2!).state);
    expect(counterCount(getObject(state, pteraOid).counters, 'plusOnePlusOne')).toBe(4);
  });

  it('upgradeSelfCharacteristics (Warden of the First Tree) progressively upgrades subtypes, base P/T, keywords, and counters', () => {
    const warden = parseCard({
      id: 'warden',
      name: 'Warden of the First Tree',
      kind: 'creature',
      rarity: 'mythic',
      set: SET,
      manaCost: mana({ G: 1 }),
      colors: ['G'],
      subtypes: ['Human'],
      power: 1,
      toughness: 1,
      abilities: [
        {
          kind: 'activated',
          cost: { mana: mana({ generic: 1, W: 1 }), tapSelf: false, sacrificeSelf: false },
          effects: [
            {
              kind: 'upgradeSelfCharacteristics',
              subtypes: ['Human', 'Warrior'],
              basePower: 3,
              baseToughness: 3,
            },
          ],
        },
        {
          kind: 'activated',
          cost: { mana: mana({ generic: 2, W: 2 }), tapSelf: false, sacrificeSelf: false },
          effects: [
            {
              kind: 'upgradeSelfCharacteristics',
              ifSelfHasSubtype: 'Warrior',
              subtypes: ['Human', 'Spirit', 'Warrior'],
              keywords: ['trample', 'lifelink'],
            },
          ],
        },
        {
          kind: 'activated',
          cost: { mana: mana({ generic: 3, W: 3 }), tapSelf: false, sacrificeSelf: false },
          effects: [
            {
              kind: 'upgradeSelfCharacteristics',
              ifSelfHasSubtype: 'Spirit',
              putPlusOneCounters: 5,
            },
          ],
        },
      ],
    }) as CreatureCard;

    const plains = Array.from({ length: 16 }, (_, i) => basicLand(`pl-${i}`, 'Plains'));
    const { state: start, p0Ids } = setupMain([warden, ...plains]);
    const wardenOid = p0Ids[0]!;

    // Tier 2 before Tier 1 does nothing because it's not a Warrior yet
    const tier2Early = legalActions(start).find(
      (a) => a.type === 'activateAbility' && a.oid === wardenOid && a.abilityIndex === 1,
    )!;
    let state = resolveStack(reduce(start, tier2Early).state);
    expect(characteristicsOf(state, wardenOid).subtypes).toEqual(['Human']);
    expect(characteristicsOf(state, wardenOid).keywords).toEqual([]);

    // Tier 1 makes it a 3/3 Human Warrior
    const tier1 = legalActions(state).find(
      (a) => a.type === 'activateAbility' && a.oid === wardenOid && a.abilityIndex === 0,
    )!;
    state = resolveStack(reduce(state, tier1).state);
    expect(characteristicsOf(state, wardenOid).subtypes).toEqual(['Human', 'Warrior']);
    expect(characteristicsOf(state, wardenOid).power).toBe(3);
    expect(characteristicsOf(state, wardenOid).toughness).toBe(3);

    // Now Tier 2 makes it a Human Spirit Warrior with trample and lifelink
    const tier2 = legalActions(state).find(
      (a) => a.type === 'activateAbility' && a.oid === wardenOid && a.abilityIndex === 1,
    )!;
    state = resolveStack(reduce(state, tier2).state);
    expect(characteristicsOf(state, wardenOid).subtypes).toEqual(['Human', 'Spirit', 'Warrior']);
    expect(characteristicsOf(state, wardenOid).keywords).toContain('trample');
    expect(characteristicsOf(state, wardenOid).keywords).toContain('lifelink');

    // Now Tier 3 puts five +1/+1 counters on it -> 8/8
    const tier3 = legalActions(state).find(
      (a) => a.type === 'activateAbility' && a.oid === wardenOid && a.abilityIndex === 2,
    )!;
    state = resolveStack(reduce(state, tier3).state);
    expect(counterCount(getObject(state, wardenOid).counters, 'plusOnePlusOne')).toBe(5);
    expect(characteristicsOf(state, wardenOid).power).toBe(8);
    expect(characteristicsOf(state, wardenOid).toughness).toBe(8);
  });

  it('Companion of the Trials enforces activateOnlyIf controlsPlaneswalkerSubtype', () => {
    const companion = parseCard({
      id: 'companion',
      name: 'Companion of the Trials',
      kind: 'creature',
      rarity: 'uncommon',
      set: SET,
      manaCost: mana({ generic: 2, W: 1 }),
      colors: ['W'],
      subtypes: ['Bird', 'Soldier'],
      power: 2,
      toughness: 2,
      keywords: ['flying'],
      abilities: [
        {
          kind: 'activated',
          cost: { mana: mana({ generic: 1, W: 1 }), tapSelf: false, sacrificeSelf: false },
          activateOnlyIf: { kind: 'controlsPlaneswalkerSubtype', subtype: 'Gideon' },
          effects: [{ kind: 'untapPermanent', target: { kind: 'targetCreature' } }],
        },
      ],
    }) as CreatureCard;

    const gideon = parseCard({
      id: 'gideon',
      name: 'Gideon, Ally of Zendikar',
      kind: 'planeswalker',
      rarity: 'mythic',
      set: SET,
      supertypes: ['legendary'],
      subtypes: ['Gideon'],
      manaCost: mana({ generic: 2, W: 2 }),
      colors: ['W'],
      startingLoyalty: 4,
      abilities: [
        {
          kind: 'activated',
          cost: { mana: mana(), tapSelf: false, sacrificeSelf: false },
          loyaltyCost: 1,
          effects: [{ kind: 'gainLife', amount: 1, target: { kind: 'noTarget' } }],
        },
      ],
    }) as PlaneswalkerCard;

    // Without Gideon: cannot activate
    const withoutGideon = setupMain([companion, basicLand('p1', 'Plains'), basicLand('p2', 'Plains')]);
    expect(
      legalActions(withoutGideon.state).some(
        (a) => a.type === 'activateAbility' && a.oid === withoutGideon.p0Ids[0],
      ),
    ).toBe(false);

    // With Gideon: legal to activate
    const withGideon = setupMain([companion, gideon, basicLand('p1', 'Plains'), basicLand('p2', 'Plains')]);
    expect(
      legalActions(withGideon.state).some(
        (a) => a.type === 'activateAbility' && a.oid === withGideon.p0Ids[0],
      ),
    ).toBe(true);
  });

  it('Endless Sands exiles a controlled creature linked to the land and returns it when sacrificed', () => {
    const endlessSands = parseCard({
      id: 'sands',
      name: 'Endless Sands',
      kind: 'land',
      rarity: 'rare',
      set: SET,
      subtypes: ['Desert'],
      producesMana: ['C'],
      abilities: [
        {
          kind: 'activated',
          cost: { mana: mana({ generic: 2 }), tapSelf: true, sacrificeSelf: false },
          effects: [
            { kind: 'exileTarget', target: { kind: 'targetCreatureYouControl' }, linkToSource: true },
          ],
        },
        {
          kind: 'activated',
          cost: { mana: mana({ generic: 4 }), tapSelf: true, sacrificeSelf: true },
          effects: [
            {
              kind: 'returnLinkedExileToBattlefieldUnderOwnersControl',
              creaturesOnly: true,
              printedSourceReference: 'thisLand',
            },
          ],
        },
      ],
    }) as LandCard;

    const bear = makeCreature('bear', 'Grizzly Bears', 2, 2, ['Bear']);
    const lands = Array.from({ length: 6 }, (_, i) => basicLand(`m-${i}`, 'Mountain'));
    const { state: start, p0Ids } = setupMain([endlessSands, bear, ...lands]);
    const sandsOid = p0Ids[0]!;
    const bearOid = p0Ids[1]!;

    // Activate {2}, {T}: Exile target creature you control
    const exileAct = legalActions(start).find(
      (a) => a.type === 'activateAbility' && a.oid === sandsOid && a.abilityIndex === 0,
    )!;
    let state = resolveStack(reduce(start, exileAct).state);
    expect(getObject(state, bearOid).zone).toBe('exile');

    // Untap Endless Sands to activate {4}, {T}, Sacrifice this land
    const sandsObj = getObject(state, sandsOid);
    state = {
      ...state,
      objects: withObjects(state.objects, { [sandsOid]: { ...sandsObj, tapped: false } }),
    };

    const returnAct = legalActions(state).find(
      (a) => a.type === 'activateAbility' && a.oid === sandsOid && a.abilityIndex === 1,
    )!;
    state = resolveStack(reduce(state, returnAct).state);
    expect(getObject(state, sandsOid).zone).toBe('graveyard');
    expect(getObject(state, bearOid).zone).toBe('battlefield');
  });

  it('Brash Taunter activated fight deals damage simultaneously and triggers retaliation', () => {
    const taunter = parseCard({
      id: 'taunter',
      name: 'Brash Taunter',
      kind: 'creature',
      rarity: 'rare',
      set: SET,
      manaCost: mana({ generic: 4, R: 1 }),
      colors: ['R'],
      subtypes: ['Goblin'],
      power: 1,
      toughness: 1,
      keywordAbilities: [{ kind: 'indestructible' }],
      abilities: [
        {
          kind: 'triggered',
          condition: 'selfIsDealtDamage',
          effects: [
            {
              kind: 'dealDamageEqualToSourceDamageReceivedToTargetOpponent',
              target: { kind: 'targetOpponent' },
            },
          ],
        },
        {
          kind: 'activated',
          cost: { mana: mana({ generic: 2, R: 1 }), tapSelf: true, sacrificeSelf: false },
          effects: [
            {
              kind: 'fight',
              target: { kind: 'targetCreature', excludeSource: true },
              printedSourceReference: 'thisCreature',
            },
          ],
        },
      ],
    }) as CreatureCard;

    const beast = makeCreature('beast', 'Fangren Marauder', 5, 5, ['Beast']);
    const mountains = [basicLand('m1', 'Mountain'), basicLand('m2', 'Mountain'), basicLand('m3', 'Mountain')];
    const { state: start, p0Ids } = setupMain([taunter, ...mountains], [beast]);
    const taunterOid = p0Ids[0]!;

    const fightAct = legalActions(start).find(
      (a) => a.type === 'activateAbility' && a.oid === taunterOid && a.abilityIndex === 1,
    )!;
    expect(fightAct).toBeDefined();
    let state = resolveStack(reduce(start, fightAct).state);
    // Choose opponent target for retaliation trigger if prompted
    for (let i = 0; i < 10; i += 1) {
      const targetAct = legalActions(state).find((a) => a.type === 'chooseTriggerTargets');
      if (targetAct !== undefined) {
        state = resolveStack(reduce(state, targetAct).state);
      } else {
        break;
      }
    }
    expect(getObject(state, taunterOid).zone).toBe('battlefield');
    expect(state.players[1].life).toBe(15);
  });

  it('Jaspera Sentinel taps itself and another controlled creature to add any color mana', () => {
    const sentinel = parseCard({
      id: 'sentinel',
      name: 'Jaspera Sentinel',
      kind: 'creature',
      rarity: 'common',
      set: SET,
      manaCost: mana({ G: 1 }),
      colors: ['G'],
      subtypes: ['Elf', 'Rogue'],
      power: 1,
      toughness: 2,
      keywords: ['reach'],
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
    }) as CreatureCard;

    const elf = makeCreature('elf', 'Llanowar Elves', 1, 1, ['Elf']);
    const { state: start, p0Ids } = setupMain([sentinel, elf]);
    const sentinelOid = p0Ids[0]!;
    const elfOid = p0Ids[1]!;

    const manaAct = legalActions(start).find(
      (a) => a.type === 'activateManaAbility' && a.oid === sentinelOid && a.color === 'U',
    )!;
    expect(manaAct).toBeDefined();
    const after = reduce(start, manaAct).state;
    expect(getObject(after, sentinelOid).tapped).toBe(true);
    expect(getObject(after, elfOid).tapped).toBe(true);
    expect(after.players[0].pool.U).toBe(1);
  });

  it('Shire Scarecrow once-per-turn mana filter activates once and blocks a second activation that turn', () => {
    const scarecrow = parseCard({
      id: 'scarecrow',
      name: 'Shire Scarecrow',
      kind: 'creature',
      artifact: true,
      rarity: 'common',
      set: SET,
      manaCost: mana({ generic: 2 }),
      colors: [],
      subtypes: ['Scarecrow'],
      power: 0,
      toughness: 3,
      keywordAbilities: [{ kind: 'defender' }],
      abilities: [
        {
          kind: 'activated',
          cost: { mana: mana({ generic: 1 }), tapSelf: false, sacrificeSelf: false },
          activateOnlyOnceEachTurn: true,
          effects: [{ kind: 'addMana', produces: ['W', 'U', 'B', 'R', 'G'], amount: 1 }],
        },
      ],
    }) as CreatureCard;

    const { state: start, p0Ids } = setupMain([
      scarecrow,
      basicLand('m1', 'Mountain'),
      basicLand('m2', 'Mountain'),
    ]);
    const scarecrowOid = p0Ids[0]!;

    const first = legalActions(start).find(
      (a) => a.type === 'activateManaAbility' && a.oid === scarecrowOid && a.color === 'B',
    )!;
    expect(first).toBeDefined();
    const after = reduce(start, first).state;
    expect(after.players[0].pool.B).toBe(1);

    // Second activation in the same turn is blocked
    expect(legalActions(after).some((a) => a.type === 'activateManaAbility' && a.oid === scarecrowOid)).toBe(
      false,
    );
  });

  it('exileTopCardsMayPlay untilEndOfYourNextTurn (Silicate Surveyor) stays playable through your next turn and expires after', () => {
    const impulseSpell = parseCard({
      id: 'impulse-next',
      name: 'Impulse Next',
      kind: 'sorcery',
      rarity: 'common',
      set: SET,
      manaCost: mana({ R: 1 }),
      colors: ['R'],
      effects: [
        {
          kind: 'exileTopCardsMayPlay',
          count: 1,
          duration: 'untilEndOfYourNextTurn',
          printedImpulsePhrasing: 'untilEndOfNextTurnMayPlayThatCard',
        },
      ],
    }) as SorceryCard;

    const shock = parseCard({
      id: 'shock-top',
      name: 'Shock',
      kind: 'instant',
      rarity: 'common',
      set: SET,
      manaCost: mana({ R: 1 }),
      colors: ['R'],
      effects: [{ kind: 'dealDamage', amount: 2, target: { kind: 'anyTarget' } }],
    }) as InstantCard;

    const { state: start, p0HandIds } = setupMain(
      [basicLand('m1', 'Mountain'), basicLand('m2', 'Mountain')],
      [],
      [impulseSpell],
      [],
      [shock],
    );

    const castImpulse = legalActions(start).find((a) => a.type === 'castSpell' && a.oid === p0HandIds[0])!;
    let state = resolveStack(reduce(start, castImpulse).state);

    const exiledShock = state.exile.find((oid) => getObject(state, oid).card.id === 'shock-top');
    expect(exiledShock).toBeDefined();
    // Playable this turn
    expect(legalActions(state).some((a) => a.type === 'castSpell' && a.oid === exiledShock)).toBe(true);

    // Advance to P0's next turn -> STILL playable!
    state = advanceToNextPlayerMain(state, 0);
    expect(legalActions(state).some((a) => a.type === 'castSpell' && a.oid === exiledShock)).toBe(true);

    // Advance to P0's turn AFTER next -> expired!
    state = advanceToNextPlayerMain(state, 0);
    expect(legalActions(state).some((a) => a.type === 'castSpell' && a.oid === exiledShock)).toBe(false);
  });

  it('discardRandom cost and removeCounterFromControlledCreature (fromAmong) execute cleanly', () => {
    const pyromania = parseCard({
      id: 'pyro',
      name: 'Pyromania',
      kind: 'enchantment',
      rarity: 'uncommon',
      set: SET,
      manaCost: mana({ generic: 2, R: 1 }),
      colors: ['R'],
      abilities: [
        {
          kind: 'activated',
          cost: {
            mana: mana({ generic: 1, R: 1 }),
            tapSelf: false,
            sacrificeSelf: false,
            discard: 1,
            discardRandom: true,
          },
          effects: [{ kind: 'dealDamage', amount: 1, target: { kind: 'anyTarget' } }],
        },
      ],
    });

    const sages = parseCard({
      id: 'sages',
      name: 'Novijen Sages',
      kind: 'creature',
      rarity: 'rare',
      set: SET,
      manaCost: mana({ generic: 4, U: 2 }),
      colors: ['U'],
      subtypes: ['Human', 'Advisor', 'Mutant'],
      power: 1,
      toughness: 1,
      abilities: [
        {
          kind: 'activated',
          cost: {
            mana: mana({ generic: 1 }),
            tapSelf: false,
            sacrificeSelf: false,
            removeCounterFromControlledCreature: { counter: 'plusOnePlusOne', count: 2, fromAmong: true },
          },
          effects: [{ kind: 'drawCards', count: 1, target: { kind: 'noTarget' } }],
        },
      ],
    }) as CreatureCard;

    const a1 = makeCreature('a1', 'Ally One', 2, 2);
    const a2 = makeCreature('a2', 'Ally Two', 2, 2);
    const { state: start, p0Ids } = setupMain([
      pyromania,
      sages,
      a1,
      a2,
      basicLand('m1', 'Mountain'),
      basicLand('m2', 'Mountain'),
      basicLand('m3', 'Mountain'),
    ]);
    const pyroOid = p0Ids[0]!;
    const sagesOid = p0Ids[1]!;
    const a1Oid = p0Ids[2]!;
    const a2Oid = p0Ids[3]!;

    // Put 1 +1/+1 counter on a1 and 1 on a2 (total 2 across controlled creatures)
    let state = placeCounters(beginTrace(start), a1Oid, 'plusOnePlusOne', 1, 0).state;
    state = placeCounters(beginTrace(state), a2Oid, 'plusOnePlusOne', 1, 0).state;
    state = placeCounters(beginTrace(state), sagesOid, 'plusOnePlusOne', 1, 0).state;

    // Activate Novijen Sages removing 2 counters from among controlled creatures
    const handBefore = state.players[0].hand.length;
    const sagesAct = legalActions(state).find(
      (a) => a.type === 'activateAbility' && a.oid === sagesOid && a.abilityIndex === 0,
    )!;
    expect(sagesAct).toBeDefined();
    state = resolveStack(reduce(state, sagesAct).state);
    expect(state.players[0].hand.length).toBe(handBefore + 1);

    // Activate Pyromania with random discard targeting opponent
    const pyroAct = legalActions(state).find(
      (a) =>
        a.type === 'activateAbility' &&
        a.oid === pyroOid &&
        a.targets[0]?.kind === 'player' &&
        a.targets[0].player === 1,
    )!;
    expect(pyroAct).toBeDefined();
    const handBeforePyro = state.players[0].hand.length;
    state = resolveStack(reduce(state, pyroAct).state);
    expect(state.players[0].hand.length).toBe(handBeforePyro - 1);
    expect(state.players[1].life).toBe(19);
  });

  it('executes Mana Battery (addManaBasePlusRemovedCounters) and Priest of Yawgmoth (addManaEqualSacrificedArtifactMv)', () => {
    const battery = parseCard({
      id: 'battery',
      name: 'Blue Mana Battery',
      kind: 'artifact',
      rarity: 'rare',
      set: SET,
      manaCost: mana({ generic: 4 }),
      colors: [],
      abilities: [
        {
          kind: 'activated',
          cost: { mana: mana(), tapSelf: true, sacrificeSelf: false, removeAnyNumberCounters: 'charge' },
          effects: [{ kind: 'addManaBasePlusRemovedCounters', color: 'U', counter: 'charge' }],
        },
      ],
    }) as ArtifactCard;

    const priest = parseCard({
      id: 'priest',
      name: 'Priest of Yawgmoth',
      kind: 'creature',
      rarity: 'common',
      set: SET,
      manaCost: mana({ generic: 1, B: 1 }),
      colors: ['B'],
      subtypes: ['Phyrexian', 'Human', 'Cleric'],
      power: 1,
      toughness: 2,
      abilities: [
        {
          kind: 'activated',
          cost: {
            mana: mana(),
            tapSelf: true,
            sacrificeSelf: false,
            sacrificeMatching: { count: 1, filter: { cardTypes: ['artifact'] } },
          },
          effects: [{ kind: 'addManaEqualSacrificedArtifactMv', color: 'B' }],
        },
      ],
    }) as CreatureCard;

    const { state: start, p0Ids } = setupMain([battery, priest]);
    const batteryOid = p0Ids[0]!;
    const priestOid = p0Ids[1]!;

    let state = placeCounters(beginTrace(start), batteryOid, 'charge', 2, 0).state;
    const batteryAct = legalActions(state).find(
      (a) => a.type === 'activateManaAbility' && a.oid === batteryOid,
    )!;
    state = reduce(state, batteryAct).state;
    expect(state.players[0].pool.U).toBe(3); // 1 base + 2 removed charge counters

    // Priest sacrifices the 4-MV battery to add {B}{B}{B}{B}
    const priestAct = legalActions(state).find(
      (a) => a.type === 'activateManaAbility' && a.oid === priestOid,
    )!;
    state = reduce(state, priestAct).state;
    expect(state.players[0].pool.B).toBe(4);
    expect(getObject(state, batteryOid).zone).toBe('graveyard');
  });

  it('executes Heartless Hidetsugu, Nin, and animateNoncreatureArtifactUntilEndOfTurn', () => {
    const hidetsugu = parseCard({
      id: 'hidetsugu',
      name: 'Heartless Hidetsugu',
      kind: 'creature',
      rarity: 'rare',
      set: SET,
      supertypes: ['legendary'],
      manaCost: mana({ generic: 3, R: 2 }),
      colors: ['R'],
      subtypes: ['Ogre', 'Shaman'],
      power: 4,
      toughness: 3,
      abilities: [
        {
          kind: 'activated',
          cost: { mana: mana(), tapSelf: true, sacrificeSelf: false },
          effects: [{ kind: 'dealDamageHalfLifeRoundedDownEachPlayer' }],
        },
      ],
    }) as CreatureCard;

    const relic = parseCard({
      id: 'relic',
      name: 'Darksteel Relic',
      kind: 'artifact',
      rarity: 'uncommon',
      set: SET,
      manaCost: mana({ generic: 3 }),
      colors: [],
    }) as ArtifactCard;

    const animist = parseCard({
      id: 'animist',
      name: 'Alloy Animist',
      kind: 'creature',
      rarity: 'uncommon',
      set: SET,
      manaCost: mana({ G: 1 }),
      colors: ['G'],
      subtypes: ['Human', 'Druid'],
      power: 1,
      toughness: 1,
      abilities: [
        {
          kind: 'activated',
          cost: { mana: mana({ generic: 2, G: 1 }), tapSelf: false, sacrificeSelf: false },
          effects: [
            {
              kind: 'animateNoncreatureArtifactUntilEndOfTurn',
              target: { kind: 'targetArtifactYouControl', filter: { excludeCardTypes: ['creature'] } },
              power: 4,
              toughness: 4,
            },
          ],
        },
      ],
    }) as CreatureCard;

    const { state: start, p0Ids } = setupMain([
      hidetsugu,
      relic,
      animist,
      basicLand('g1', 'Forest'),
      basicLand('g2', 'Forest'),
      basicLand('g3', 'Forest'),
    ]);

    const hAct = legalActions(start).find((a) => a.type === 'activateAbility' && a.oid === p0Ids[0])!;
    let state = resolveStack(reduce(start, hAct).state);
    expect(state.players[0].life).toBe(10);
    expect(state.players[1].life).toBe(10);

    const aAct = legalActions(state).find((a) => a.type === 'activateAbility' && a.oid === p0Ids[2])!;
    state = resolveStack(reduce(state, aAct).state);
    const relicChars = characteristicsOf(state, p0Ids[1]!);
    expect(relicChars.cardTypes).toContain('creature');
    expect(relicChars.power).toBe(4);
    expect(relicChars.toughness).toBe(4);
  });
});
