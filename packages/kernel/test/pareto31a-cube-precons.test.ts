import {
  mana,
  parseCard,
  type ArtifactCard,
  type Card,
  type CreatureCard,
  type EnchantmentCard,
  type InstantCard,
  type PlaneswalkerCard,
  type SorceryCard,
} from '@mtg/dsl';
import {
  characteristicsOf,
  controllerOf,
  counterCount,
  hasCardType,
  hasSubtype,
  legalActions,
  lookupObject,
  powerOf,
  scenario,
  toughnessOf,
  type GameState,
  type ReduceResult,
} from '@mtg/kernel';
import { describe, expect, it } from 'vitest';
import { FOREST, ISLAND, MOUNTAIN, PLAINS, SWAMP, creature } from './cards';
import { apply, handOidOf, oidOf } from './helpers';

const SET = { code: 'P31', collectorNumber: 1 };

interface SeatSpec {
  readonly battlefield?: readonly Card[];
  readonly hand?: readonly Card[];
  readonly graveyard?: readonly Card[];
  readonly library?: readonly Card[];
}

function setupBoard(spec: {
  readonly players: readonly [SeatSpec, SeatSpec];
  readonly step?: GameState['turn']['step'];
  readonly active?: 0 | 1;
}): ReduceResult {
  const [p0, p1] = spec.players;
  return scenario({
    seed: 'pareto31a-cube-precons',
    active: spec.active ?? 0,
    step: spec.step ?? 'precombatMain',
    battlefield: [
      ...(p0.battlefield ?? []).map((card) => ({ card, controller: 0 as const })),
      ...(p1.battlefield ?? []).map((card) => ({ card, controller: 1 as const })),
    ],
    hands: [[...(p0.hand ?? [])], [...(p1.hand ?? [])]],
    graveyards: [[...(p0.graveyard ?? [])], [...(p1.graveyard ?? [])]],
    libraries: [
      [...(p0.library ?? [ISLAND, ISLAND, ISLAND, ISLAND, ISLAND])],
      [...(p1.library ?? [ISLAND, ISLAND, ISLAND, ISLAND, ISLAND])],
    ],
  });
}

function passUntilEmpty(cur: ReduceResult): ReduceResult {
  let current = cur;
  for (let i = 0; i < 30; i += 1) {
    if (current.state.stack.length === 0) break;
    const pass = legalActions(current.state).find((a) => a.type === 'passPriority');
    if (!pass) break;
    current = apply(current, pass);
  }
  return current;
}

describe('Pareto 31A kernel: Legacy Cube & Commander Precons generalized mechanics', () => {
  it('Force of Will: casts via pay 1 life + exile blue card alternative cost', () => {
    const fow = parseCard({
      kind: 'instant',
      id: 'p31-fow',
      name: 'Force of Will',
      manaCost: mana({ generic: 3, U: 2 }),
      colors: ['U'],
      rarity: 'rare',
      set: SET,
      alternativeCost: { kind: 'exileFromHand', color: 'U', payLife: 1 },
      effects: [{ kind: 'counterSpell' }],
    }) as InstantCard;
    const bluePitch = parseCard({
      kind: 'instant',
      id: 'p31-pitch',
      name: 'Blue Pitch',
      manaCost: mana({ U: 1 }),
      colors: ['U'],
      rarity: 'common',
      set: SET,
      effects: [{ kind: 'drawCards', count: 1, target: { kind: 'noTarget' } }],
    }) as InstantCard;
    const bolt = parseCard({
      kind: 'instant',
      id: 'p31-bolt',
      name: 'Bolt',
      manaCost: mana({ R: 1 }),
      colors: ['R'],
      rarity: 'common',
      set: SET,
      effects: [{ kind: 'dealDamage', amount: 3, target: { kind: 'anyTarget' } }],
    }) as InstantCard;

    let res = setupBoard({
      players: [
        { battlefield: [MOUNTAIN], hand: [bolt] },
        { battlefield: [], hand: [fow, bluePitch] },
      ],
    });
    const boltOid = handOidOf(res.state, 0, 'Bolt');
    res = apply(res, {
      type: 'castSpell',
      player: 0,
      oid: boltOid,
      targets: [{ kind: 'player', player: 1 }],
    });
    res = apply(res, { type: 'passPriority', player: 0 });
    const fowOid = handOidOf(res.state, 1, 'Force of Will');
    const pitchOid = handOidOf(res.state, 1, 'Blue Pitch');
    const altCast = legalActions(res.state).find(
      (a) => a.type === 'castSpell' && a.oid === fowOid && a.castingCost === 'alternative',
    );
    expect(altCast).toBeDefined();
    res = apply(res, altCast!);
    expect(res.state.players[1].life).toBe(19);
    expect(lookupObject(res.state.objects, pitchOid)?.zone).toBe('exile');
    res = passUntilEmpty(res);
    expect(res.state.players[1].life).toBe(19);
  });

  it('Force of Negation: allows exile alternative cost only on opponent turn', () => {
    const fon = parseCard({
      kind: 'instant',
      id: 'p31-fon',
      name: 'Force of Negation',
      manaCost: mana({ generic: 1, U: 2 }),
      colors: ['U'],
      rarity: 'rare',
      set: SET,
      alternativeCost: { kind: 'exileFromHand', color: 'U', notYourTurn: true },
      effects: [{ kind: 'counterSpell', spellFilter: { excludeCardTypes: ['creature'] } }],
    }) as InstantCard;
    const bluePitch = parseCard({
      kind: 'instant',
      id: 'p31-pitch2',
      name: 'Blue Pitch',
      manaCost: mana({ U: 1 }),
      colors: ['U'],
      rarity: 'common',
      set: SET,
      effects: [{ kind: 'drawCards', count: 1, target: { kind: 'noTarget' } }],
    }) as InstantCard;
    const bolt = parseCard({
      kind: 'instant',
      id: 'p31-bolt2',
      name: 'Bolt',
      manaCost: mana({ R: 1 }),
      colors: ['R'],
      rarity: 'common',
      set: SET,
      effects: [{ kind: 'dealDamage', amount: 3, target: { kind: 'anyTarget' } }],
    }) as InstantCard;

    // On active player 0's own turn, player 0 cannot pitch Force of Negation.
    let ownTurn = setupBoard({
      players: [
        { battlefield: [MOUNTAIN], hand: [bolt, fon, bluePitch] },
        { battlefield: [], hand: [] },
      ],
    });
    ownTurn = apply(ownTurn, {
      type: 'castSpell',
      player: 0,
      oid: handOidOf(ownTurn.state, 0, 'Bolt'),
      targets: [{ kind: 'player', player: 1 }],
    });
    const ownAlt = legalActions(ownTurn.state).find(
      (a) =>
        a.type === 'castSpell' &&
        a.oid === handOidOf(ownTurn.state, 0, 'Force of Negation') &&
        a.castingCost === 'alternative',
    );
    expect(ownAlt).toBeUndefined();

    // On opponent's turn, player 1 CAN pitch Force of Negation.
    let oppTurn = setupBoard({
      players: [
        { battlefield: [MOUNTAIN], hand: [bolt] },
        { battlefield: [], hand: [fon, bluePitch] },
      ],
    });
    oppTurn = apply(oppTurn, {
      type: 'castSpell',
      player: 0,
      oid: handOidOf(oppTurn.state, 0, 'Bolt'),
      targets: [{ kind: 'player', player: 1 }],
    });
    oppTurn = apply(oppTurn, { type: 'passPriority', player: 0 });
    const oppAlt = legalActions(oppTurn.state).find(
      (a) =>
        a.type === 'castSpell' &&
        a.oid === handOidOf(oppTurn.state, 1, 'Force of Negation') &&
        a.castingCost === 'alternative',
    );
    expect(oppAlt).toBeDefined();
  });

  it('Daze: casts via returning a controlled Island to hand', () => {
    const daze = parseCard({
      kind: 'instant',
      id: 'p31-daze',
      name: 'Daze',
      manaCost: mana({ generic: 1, U: 1 }),
      colors: ['U'],
      rarity: 'common',
      set: SET,
      alternativeCost: { kind: 'returnPermanentToHand', filter: { subtypes: ['Island'] }, count: 1 },
      effects: [{ kind: 'counterSpell' }],
    }) as InstantCard;
    const bolt = parseCard({
      kind: 'instant',
      id: 'p31-bolt3',
      name: 'Bolt',
      manaCost: mana({ R: 1 }),
      colors: ['R'],
      rarity: 'common',
      set: SET,
      effects: [{ kind: 'dealDamage', amount: 3, target: { kind: 'anyTarget' } }],
    }) as InstantCard;

    let res = setupBoard({
      players: [
        { battlefield: [MOUNTAIN], hand: [bolt] },
        { battlefield: [ISLAND], hand: [daze] },
      ],
    });
    const islandOid = oidOf(res.state, 'Island');
    res = apply(res, {
      type: 'castSpell',
      player: 0,
      oid: handOidOf(res.state, 0, 'Bolt'),
      targets: [{ kind: 'player', player: 1 }],
    });
    res = apply(res, { type: 'passPriority', player: 0 });
    const dazeCast = legalActions(res.state).find(
      (a) =>
        a.type === 'castSpell' &&
        a.oid === handOidOf(res.state, 1, 'Daze') &&
        a.castingCost === 'alternative',
    );
    expect(dazeCast).toBeDefined();
    res = apply(res, dazeCast!);
    expect(lookupObject(res.state.objects, islandOid)?.zone).toBe('hand');
    res = passUntilEmpty(res);
    expect(res.state.players[1].life).toBe(20);
  });

  it('Toxic Deluge: pays X life as additional cost and shrinks all creatures by -X/-X', () => {
    const deluge = parseCard({
      kind: 'sorcery',
      id: 'p31-deluge',
      name: 'Toxic Deluge',
      manaCost: mana({ generic: 2, B: 1 }),
      colors: ['B'],
      rarity: 'rare',
      set: SET,
      additionalCost: { payXLife: true },
      effects: [
        {
          kind: 'pumpUntilEndOfTurn',
          power: { kind: 'chosenX', negative: true },
          toughness: { kind: 'chosenX', negative: true },
          target: { kind: 'noTarget' },
          scope: 'allPermanents',
          scopeFilter: { cardTypes: ['creature'] },
        },
      ],
    }) as SorceryCard;
    const bear = creature('Bear', 2, 2);
    const giant = creature('Giant', 4, 4);

    let res = setupBoard({
      players: [
        { battlefield: [SWAMP, SWAMP, SWAMP], hand: [deluge] },
        { battlefield: [bear, giant], hand: [] },
      ],
    });
    const delugeOid = handOidOf(res.state, 0, 'Toxic Deluge');
    res = apply(res, {
      type: 'castSpell',
      player: 0,
      oid: delugeOid,
      targets: [null],
      x: 3,
    });
    expect(res.state.players[0].life).toBe(17);
    res = passUntilEmpty(res);
    expect(
      res.state.battlefield.some((oid) => lookupObject(res.state.objects, oid)?.card.name === 'Bear'),
    ).toBe(false);
    const giantOid = oidOf(res.state, 'Giant');
    expect(powerOf(res.state, giantOid)).toBe(1);
    expect(toughnessOf(res.state, giantOid)).toBe(1);
  });

  it('The Great Henge: selfCostReduction reduces generic cost by greatest controlled creature power', () => {
    const henge = parseCard({
      kind: 'artifact',
      id: 'p31-henge',
      name: 'The Great Henge',
      supertypes: ['legendary'],
      manaCost: mana({ generic: 7, G: 2 }),
      colors: ['G'],
      rarity: 'mythic',
      set: SET,
      selfCostReduction: { amount: 1, greatestControlledCreaturePower: true },
      abilities: [],
    }) as ArtifactCard;
    const fatty = creature('Fatty', 7, 7);

    let res = setupBoard({
      players: [
        { battlefield: [FOREST, FOREST, fatty], hand: [henge] },
        { battlefield: [], hand: [] },
      ],
    });
    const hengeCast = legalActions(res.state).find(
      (a) => a.type === 'castSpell' && a.oid === handOidOf(res.state, 0, 'The Great Henge'),
    );
    expect(hengeCast).toBeDefined();
    res = apply(res, hengeCast!);
    res = passUntilEmpty(res);
    expect(oidOf(res.state, 'The Great Henge')).toBeDefined();
  });

  it('Brainstorm: draws 3 cards then puts 2 cards from hand on top of library', () => {
    const brainstorm = parseCard({
      kind: 'instant',
      id: 'p31-bs',
      name: 'Brainstorm',
      manaCost: mana({ U: 1 }),
      colors: ['U'],
      rarity: 'common',
      set: SET,
      effects: [{ kind: 'drawAndPutFromHandOnTopOfLibrary', drawCount: 3, putCount: 2 }],
    }) as InstantCard;

    let res = setupBoard({
      players: [
        { battlefield: [ISLAND], hand: [brainstorm], library: [PLAINS, SWAMP, MOUNTAIN, FOREST] },
        { battlefield: [], hand: [] },
      ],
    });
    res = apply(res, {
      type: 'castSpell',
      player: 0,
      oid: handOidOf(res.state, 0, 'Brainstorm'),
      targets: [null],
    });
    res = passUntilEmpty(res);
    expect(res.state.turn.awaiting).toBe('resolutionChoice');
    const putFirst = legalActions(res.state).find(
      (a) => a.type === 'answerResolutionChoice' && a.option.startsWith('hand:'),
    );
    expect(putFirst).toBeDefined();
    res = apply(res, putFirst!);
    expect(res.state.turn.awaiting).toBe('resolutionChoice');
    const putSecond = legalActions(res.state).find(
      (a) => a.type === 'answerResolutionChoice' && a.option.startsWith('hand:'),
    );
    expect(putSecond).toBeDefined();
    res = passUntilEmpty(apply(res, putSecond!));
    // Started with 0 other cards in hand, drew 3, put 2 back -> 1 card in hand, 3 in library.
    expect(res.state.players[0].hand.length).toBe(1);
    expect(res.state.players[0].library.length).toBe(3);
  });

  it('Reanimate, Exhume, and Living Death: graveyard reanimation and swap semantics', () => {
    const reanimate = parseCard({
      kind: 'sorcery',
      id: 'p31-reanimate',
      name: 'Reanimate',
      manaCost: mana({ B: 1 }),
      colors: ['B'],
      rarity: 'uncommon',
      set: SET,
      effects: [
        {
          kind: 'reanimateFromAnyGraveyardAndLoseLifeEqualToMv',
          target: { kind: 'targetCardInAGraveyard', filter: { cardTypes: ['creature'] } },
        },
      ],
    }) as SorceryCard;
    const titan = creature('Titan', 6, 6, { cost: { generic: 4, B: 2 } });

    let res = setupBoard({
      players: [
        { battlefield: [SWAMP], hand: [reanimate] },
        { battlefield: [], graveyard: [titan] },
      ],
    });
    const titanOid = res.state.players[1].graveyard[0]!;
    res = apply(res, {
      type: 'castSpell',
      player: 0,
      oid: handOidOf(res.state, 0, 'Reanimate'),
      targets: [{ kind: 'card', oid: titanOid }],
    });
    res = passUntilEmpty(res);
    expect(lookupObject(res.state.objects, titanOid)?.zone).toBe('battlefield');
    expect(controllerOf(res.state, titanOid)).toBe(0);
    expect(res.state.players[0].life).toBe(14);

    // Living Death swaps graveyards and battlefield creatures
    const livingDeath = parseCard({
      kind: 'sorcery',
      id: 'p31-ld',
      name: 'Living Death',
      manaCost: mana({ generic: 3, B: 2 }),
      colors: ['B'],
      rarity: 'rare',
      set: SET,
      effects: [{ kind: 'livingDeathSwapGraveyardsAndBattlefield' }],
    }) as SorceryCard;
    const liveBear = creature('Live Bear', 2, 2);
    const deadDragon = creature('Dead Dragon', 5, 5);

    let ld = setupBoard({
      players: [
        {
          battlefield: [SWAMP, SWAMP, SWAMP, SWAMP, SWAMP, liveBear],
          hand: [livingDeath],
          graveyard: [deadDragon],
        },
        { battlefield: [], hand: [] },
      ],
    });
    const liveBearOid = oidOf(ld.state, 'Live Bear');
    const deadDragonOid = ld.state.players[0].graveyard[0]!;
    ld = apply(ld, {
      type: 'castSpell',
      player: 0,
      oid: handOidOf(ld.state, 0, 'Living Death'),
      targets: [null],
    });
    ld = passUntilEmpty(ld);
    expect(lookupObject(ld.state.objects, liveBearOid)?.zone).toBe('graveyard');
    expect(lookupObject(ld.state.objects, deadDragonOid)?.zone).toBe('battlefield');
  });

  it('Teferi, Time Raveler (+1) & Dakkon, Shadow Slayer (dynamic loyalty): planeswalker rules', () => {
    const teferi = parseCard({
      kind: 'planeswalker',
      id: 'p31-teferi',
      name: 'Teferi, Time Raveler',
      supertypes: ['legendary'],
      subtypes: ['Teferi'],
      manaCost: mana({ generic: 1, W: 1, U: 1 }),
      colors: ['W', 'U'],
      startingLoyalty: 4,
      rarity: 'rare',
      set: SET,
      abilities: [
        { kind: 'staticPlayerRule', players: 'eachOpponent', rule: 'castSpellsOnlyAsSorcery' },
        {
          kind: 'activated',
          loyaltyCost: 1,
          cost: { mana: mana({}) },
          effects: [{ kind: 'grantCastSorceriesAsThoughFlashUntilNextTurn' }],
        },
      ],
    }) as PlaneswalkerCard;
    const sorc = parseCard({
      kind: 'sorcery',
      id: 'p31-sorc',
      name: 'Divination',
      manaCost: mana({ U: 1 }),
      colors: ['U'],
      rarity: 'common',
      set: SET,
      effects: [{ kind: 'drawCards', count: 1, target: { kind: 'noTarget' } }],
    }) as SorceryCard;

    let res = setupBoard({
      players: [
        { battlefield: [teferi, ISLAND], hand: [sorc] },
        { battlefield: [], hand: [] },
      ],
    });
    const tefOid = oidOf(res.state, 'Teferi, Time Raveler');
    res = apply(res, {
      type: 'activateAbility',
      player: 0,
      oid: tefOid,
      abilityIndex: 1,
      targets: [null],
      sacrifices: [],
    });
    res = passUntilEmpty(res);
    expect(res.state.castSorceriesAsThoughFlashUntilNextTurn?.some((e) => e.player === 0)).toBe(true);

    // Dakkon enters with loyalty counters equal to controlled lands
    const dakkon = parseCard({
      kind: 'planeswalker',
      id: 'p31-dakkon',
      name: 'Dakkon, Shadow Slayer',
      supertypes: ['legendary'],
      subtypes: ['Dakkon'],
      manaCost: mana({ W: 1, U: 1, B: 1 }),
      colors: ['W', 'U', 'B'],
      startingLoyalty: 0,
      entersWithLoyaltyEqualToLands: true,
      rarity: 'mythic',
      set: SET,
      abilities: [
        {
          kind: 'activated',
          loyaltyCost: 1,
          cost: { mana: mana({}) },
          effects: [{ kind: 'surveil', count: 2 }],
        },
      ],
    }) as PlaneswalkerCard;
    let dk = setupBoard({
      players: [
        { battlefield: [PLAINS, ISLAND, SWAMP, FOREST], hand: [dakkon] },
        { battlefield: [], hand: [] },
      ],
    });
    dk = apply(dk, {
      type: 'castSpell',
      player: 0,
      oid: handOidOf(dk.state, 0, 'Dakkon, Shadow Slayer'),
      targets: [],
    });
    dk = passUntilEmpty(dk);
    const dakkonObj = lookupObject(dk.state.objects, oidOf(dk.state, 'Dakkon, Shadow Slayer'));
    expect(counterCount(dakkonObj!.counters, 'loyalty')).toBe(4);
  });

  it('Oko (+1 Elk), Chandra Awakened Inferno (-X exile on death), and Nissa (+1 animate land)', () => {
    const oko = parseCard({
      kind: 'planeswalker',
      id: 'p31-oko',
      name: 'Oko, Thief of Crowns',
      supertypes: ['legendary'],
      subtypes: ['Oko'],
      manaCost: mana({ generic: 1, G: 1, U: 1 }),
      colors: ['G', 'U'],
      startingLoyalty: 4,
      rarity: 'mythic',
      set: SET,
      abilities: [
        {
          kind: 'activated',
          loyaltyCost: 1,
          cost: { mana: mana({}) },
          effects: [
            {
              kind: 'turnTargetIntoBaseCreatureLosingAbilities',
              target: { kind: 'targetPermanent', filter: { cardTypes: ['artifact', 'creature'] } },
              power: 3,
              toughness: 3,
              color: 'G',
              subtype: 'Elk',
            },
          ],
        },
      ],
    }) as PlaneswalkerCard;
    const flyer = creature('Flyer', 5, 5, { keywords: ['flying'] });

    let res = setupBoard({
      players: [{ battlefield: [oko] }, { battlefield: [flyer] }],
    });
    const flyerOid = oidOf(res.state, 'Flyer');
    res = apply(res, {
      type: 'activateAbility',
      player: 0,
      oid: oidOf(res.state, 'Oko, Thief of Crowns'),
      abilityIndex: 0,
      targets: [{ kind: 'permanent', oid: flyerOid }],
      sacrifices: [],
    });
    res = passUntilEmpty(res);
    expect(powerOf(res.state, flyerOid)).toBe(3);
    expect(toughnessOf(res.state, flyerOid)).toBe(3);
    expect(hasSubtype(res.state, flyerOid, 'Elk')).toBe(true);
    expect(characteristicsOf(res.state, flyerOid).keywords).not.toContain('flying');

    // Chandra -X deals X damage and exiles the creature if it dies this turn
    const chandra = parseCard({
      kind: 'planeswalker',
      id: 'p31-chandra',
      name: 'Chandra, Awakened Inferno',
      supertypes: ['legendary'],
      subtypes: ['Chandra'],
      manaCost: mana({ generic: 4, R: 2 }),
      colors: ['R'],
      startingLoyalty: 6,
      cannotBeCountered: true,
      rarity: 'mythic',
      set: SET,
      abilities: [
        {
          kind: 'activated',
          loyaltyCost: { kind: 'removeChosenX' },
          cost: { mana: mana({}) },
          effects: [
            {
              kind: 'dealDamageExileIfDiesThisTurn',
              amount: 'chosenX',
              sourceName: 'Chandra',
              target: { kind: 'targetPermanent', filter: { cardTypes: ['creature', 'planeswalker'] } },
            },
          ],
        },
      ],
    }) as PlaneswalkerCard;
    const bear = creature('Bear', 2, 2);
    let ch = setupBoard({
      players: [{ battlefield: [chandra] }, { battlefield: [bear] }],
    });
    const bearOid = oidOf(ch.state, 'Bear');
    ch = apply(ch, {
      type: 'activateAbility',
      player: 0,
      oid: oidOf(ch.state, 'Chandra, Awakened Inferno'),
      abilityIndex: 0,
      targets: [{ kind: 'permanent', oid: bearOid }],
      sacrifices: [],
      x: 2,
    });
    ch = passUntilEmpty(ch);
    expect(lookupObject(ch.state.objects, bearOid)?.zone).toBe('exile');

    // Nissa +1 animates land with 3 +1/+1 counters, vigilance, haste
    const nissa = parseCard({
      kind: 'planeswalker',
      id: 'p31-nissa',
      name: 'Nissa, Who Shakes the World',
      supertypes: ['legendary'],
      subtypes: ['Nissa'],
      manaCost: mana({ generic: 3, G: 2 }),
      colors: ['G'],
      startingLoyalty: 5,
      rarity: 'rare',
      set: SET,
      abilities: [
        {
          kind: 'activated',
          loyaltyCost: 1,
          cost: { mana: mana({}) },
          effects: [
            {
              kind: 'animateLandWithCountersAndKeywordsPermanently',
              counters: 3,
              subtype: 'Elemental',
              keywords: ['vigilance', 'haste'],
              target: {
                kind: 'targetPermanentYouControl',
                count: 1,
                filter: { cardTypes: ['land'], excludeCardTypes: ['creature'] },
              },
            },
          ],
        },
      ],
    }) as PlaneswalkerCard;
    let ni = setupBoard({
      players: [{ battlefield: [nissa, FOREST] }, { battlefield: [] }],
    });
    const forestOid = oidOf(ni.state, 'Forest');
    ni = apply(ni, {
      type: 'activateAbility',
      player: 0,
      oid: oidOf(ni.state, 'Nissa, Who Shakes the World'),
      abilityIndex: 0,
      targets: [null],
      multiTargets: { 0: [{ kind: 'permanent', oid: forestOid }] },
      sacrifices: [],
    });
    ni = passUntilEmpty(ni);
    expect(hasCardType(ni.state, forestOid, 'creature')).toBe(true);
    expect(hasCardType(ni.state, forestOid, 'land')).toBe(true);
    expect(powerOf(ni.state, forestOid)).toBe(3);
    expect(toughnessOf(ni.state, forestOid)).toBe(3);
    expect(characteristicsOf(ni.state, forestOid).keywords).toContain('vigilance');
    expect(characteristicsOf(ni.state, forestOid).keywords).toContain('haste');
  });

  it('Unholy Heat (Delirium), Fractured Identity, and Escape to the Wilds', () => {
    const unholyHeat = parseCard({
      kind: 'instant',
      id: 'p31-heat',
      name: 'Unholy Heat',
      manaCost: mana({ R: 1 }),
      colors: ['R'],
      rarity: 'common',
      set: SET,
      effects: [
        {
          kind: 'dealDamageEnhancedIfDelirium',
          amount: 2,
          enhancedAmount: 6,
          sourceName: 'Unholy Heat',
          target: { kind: 'targetPermanent', filter: { cardTypes: ['creature', 'planeswalker'] } },
        },
      ],
    }) as InstantCard;
    const fillerArt = parseCard({
      kind: 'artifact',
      id: 'p31-fa',
      name: 'Filler Art',
      manaCost: mana({ generic: 1 }),
      colors: [],
      rarity: 'common',
      set: SET,
      abilities: [],
    }) as ArtifactCard;
    const fillerEnch = parseCard({
      kind: 'enchantment',
      id: 'p31-fe',
      name: 'Filler Ench',
      manaCost: mana({ W: 1 }),
      colors: ['W'],
      rarity: 'common',
      set: SET,
      abilities: [],
    }) as EnchantmentCard;
    const fillerSorc = parseCard({
      kind: 'sorcery',
      id: 'p31-fs',
      name: 'Filler Sorc',
      manaCost: mana({ U: 1 }),
      colors: ['U'],
      rarity: 'common',
      set: SET,
      effects: [{ kind: 'drawCards', count: 1, target: { kind: 'noTarget' } }],
    }) as SorceryCard;
    const targetBeast = creature('Target Beast', 5, 5);

    // With 4 card types in graveyard (land, artifact, enchantment, sorcery), deals 6 and kills 5/5!
    let res = setupBoard({
      players: [
        {
          battlefield: [MOUNTAIN],
          hand: [unholyHeat],
          graveyard: [FOREST, fillerArt, fillerEnch, fillerSorc],
        },
        { battlefield: [targetBeast] },
      ],
    });
    const beastOid = oidOf(res.state, 'Target Beast');
    res = apply(res, {
      type: 'castSpell',
      player: 0,
      oid: handOidOf(res.state, 0, 'Unholy Heat'),
      targets: [{ kind: 'permanent', oid: beastOid }],
    });
    res = passUntilEmpty(res);
    expect(lookupObject(res.state.objects, beastOid)?.zone).toBe('graveyard');

    // Fractured Identity exiles target and gives opponent a token copy
    const frac = parseCard({
      kind: 'sorcery',
      id: 'p31-frac',
      name: 'Fractured Identity',
      manaCost: mana({ generic: 3, W: 1, U: 1 }),
      colors: ['W', 'U'],
      rarity: 'rare',
      set: SET,
      effects: [
        {
          kind: 'exileNonlandAndOtherPlayersCreateTokenCopy',
          target: { kind: 'targetPermanent', filter: { excludeCardTypes: ['land'] } },
        },
      ],
    }) as SorceryCard;
    let fi = setupBoard({
      players: [
        { battlefield: [PLAINS, PLAINS, ISLAND, ISLAND, ISLAND], hand: [frac] },
        { battlefield: [targetBeast] },
      ],
    });
    const targetOid = oidOf(fi.state, 'Target Beast');
    fi = apply(fi, {
      type: 'castSpell',
      player: 0,
      oid: handOidOf(fi.state, 0, 'Fractured Identity'),
      targets: [{ kind: 'permanent', oid: targetOid }],
    });
    fi = passUntilEmpty(fi);
    expect(lookupObject(fi.state.objects, targetOid)?.zone).toBe('exile');
    const copyOid = fi.state.battlefield.find(
      (oid) =>
        controllerOf(fi.state, oid) === 0 &&
        lookupObject(fi.state.objects, oid)?.card.name === 'Target Beast',
    );
    expect(copyOid).toBeDefined();

    // Escape to the Wilds exiles top 5 playable through next turn and adds extra land play
    const escape = parseCard({
      kind: 'sorcery',
      id: 'p31-esc',
      name: 'Escape to the Wilds',
      manaCost: mana({ generic: 3, R: 1, G: 1 }),
      colors: ['R', 'G'],
      rarity: 'rare',
      set: SET,
      effects: [
        { kind: 'exileTopAndPlayUntilEndOfNextTurn', count: 5 },
        { kind: 'extraLandPlayThisTurn', count: 1 },
      ],
    }) as SorceryCard;
    let esc = setupBoard({
      players: [
        {
          battlefield: [MOUNTAIN, MOUNTAIN, FOREST, FOREST, FOREST],
          hand: [escape],
          library: [PLAINS, ISLAND, SWAMP, MOUNTAIN, FOREST],
        },
        { battlefield: [] },
      ],
    });
    esc = apply(esc, {
      type: 'castSpell',
      player: 0,
      oid: handOidOf(esc.state, 0, 'Escape to the Wilds'),
      targets: [null, null],
    });
    esc = passUntilEmpty(esc);
    const exiledWithPerm = esc.state.exile.filter(
      (oid) => lookupObject(esc.state.objects, oid)?.exilePlayPermission?.throughTurn !== undefined,
    );
    expect(exiledWithPerm.length).toBe(5);
  });

  it('Solitude ETB, Return of the Wildspeaker, and Murderous Rider bottom-of-library death', () => {
    const solitude = parseCard({
      kind: 'creature',
      id: 'p31-solitude',
      name: 'Solitude',
      manaCost: mana({ generic: 3, W: 2 }),
      colors: ['W'],
      subtypes: ['Elemental', 'Incarnation'],
      power: 3,
      toughness: 2,
      rarity: 'mythic',
      set: SET,
      abilities: [
        {
          kind: 'triggered',
          condition: 'selfEnters',
          effects: [
            {
              kind: 'exileTargetAndControllerGainsLifeEqualToPower',
              target: { kind: 'targetCreature', count: 1, excludeSource: true },
            },
          ],
        },
      ],
    }) as CreatureCard;
    const bigEnemy = creature('Big Enemy', 4, 4);
    let res = setupBoard({
      players: [
        { battlefield: [PLAINS, PLAINS, PLAINS, PLAINS, PLAINS], hand: [solitude] },
        { battlefield: [bigEnemy] },
      ],
    });
    const enemyOid = oidOf(res.state, 'Big Enemy');
    res = apply(res, {
      type: 'castSpell',
      player: 0,
      oid: handOidOf(res.state, 0, 'Solitude'),
      targets: [],
    });
    res = passUntilEmpty(res);
    // Answer trigger target choice for Solitude's ETB (plural up-to-one slot advances through chooseTriggerTargets -> multi-target selection)
    const step1 = legalActions(res.state).find((a) => a.type === 'chooseTriggerTargets');
    expect(step1).toBeDefined();
    res = apply(res, step1!);
    const pickEnemy = legalActions(res.state).find(
      (a) =>
        a.type === 'chooseTriggerTargets' &&
        a.multiTargets?.[0]?.some((t) => t.kind === 'permanent' && t.oid === enemyOid) === true,
    );
    const pickMember = legalActions(res.state).find(
      (a) =>
        a.type === 'choosePluralTarget' &&
        a.target !== null &&
        a.target.kind === 'permanent' &&
        a.target.oid === enemyOid,
    );
    if (pickEnemy !== undefined) {
      res = apply(res, pickEnemy);
    } else if (pickMember !== undefined) {
      res = apply(res, pickMember);
      const finish = legalActions(res.state).find(
        (a) => a.type === 'choosePluralTarget' && a.target === null,
      );
      if (finish !== undefined) res = apply(res, finish);
    }
    res = passUntilEmpty(res);
    expect(lookupObject(res.state.objects, enemyOid)?.zone).toBe('exile');
    expect(res.state.players[1].life).toBe(24);

    // Return of the Wildspeaker draws equal to greatest non-Human power
    const rotw = parseCard({
      kind: 'instant',
      id: 'p31-rotw',
      name: 'Return of the Wildspeaker',
      manaCost: mana({ generic: 4, G: 1 }),
      colors: ['G'],
      rarity: 'rare',
      set: SET,
      effects: [{ kind: 'drawEqualToGreatestPowerNonSubtype', excludedSubtype: 'Human' }],
    }) as InstantCard;
    const human = creature('Big Human', 8, 8, { subtypes: ['Human'] });
    const beast = creature('Beast', 3, 3, { subtypes: ['Beast'] });
    let rw = setupBoard({
      players: [
        {
          battlefield: [FOREST, FOREST, FOREST, FOREST, FOREST, human, beast],
          hand: [rotw],
          library: [ISLAND, ISLAND, ISLAND, ISLAND, ISLAND],
        },
        { battlefield: [] },
      ],
    });
    rw = apply(rw, {
      type: 'castSpell',
      player: 0,
      oid: handOidOf(rw.state, 0, 'Return of the Wildspeaker'),
      targets: [null],
    });
    rw = passUntilEmpty(rw);
    // Ignores 8-power Human, draws 3 from Beast!
    expect(rw.state.players[0].hand.length).toBe(3);

    // Murderous Rider death trigger puts it on bottom of owner's library
    const rider = parseCard({
      kind: 'creature',
      id: 'p31-rider',
      name: 'Murderous Rider',
      manaCost: mana({ generic: 1, B: 2 }),
      colors: ['B'],
      subtypes: ['Zombie', 'Knight'],
      power: 2,
      toughness: 3,
      rarity: 'rare',
      set: SET,
      abilities: [
        {
          kind: 'triggered',
          condition: 'selfDies',
          effects: [{ kind: 'putDepartedSourceOnTopOfOwnerLibrary', bottom: true }],
        },
      ],
    }) as CreatureCard;
    const kill = parseCard({
      kind: 'instant',
      id: 'p31-kill',
      name: 'Murder',
      manaCost: mana({ B: 1 }),
      colors: ['B'],
      rarity: 'common',
      set: SET,
      effects: [{ kind: 'destroyPermanent', target: { kind: 'targetCreature' } }],
    }) as InstantCard;
    let mr = setupBoard({
      players: [
        { battlefield: [SWAMP, rider], hand: [kill], library: [PLAINS, ISLAND] },
        { battlefield: [] },
      ],
    });
    const riderOid = oidOf(mr.state, 'Murderous Rider');
    mr = apply(mr, {
      type: 'castSpell',
      player: 0,
      oid: handOidOf(mr.state, 0, 'Murder'),
      targets: [{ kind: 'permanent', oid: riderOid }],
    });
    mr = passUntilEmpty(mr);
    expect(lookupObject(mr.state.objects, riderOid)?.zone).toBe('library');
    expect(mr.state.players[0].library.at(-1)).toBe(riderOid);
  });
});
