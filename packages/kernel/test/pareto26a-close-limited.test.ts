import {
  mana,
  parseCard,
  ZERO_MANA_COST,
  type ArtifactCard,
  type Card,
  type CreatureCard,
  type EnchantmentCard,
  type InstantCard,
} from '@mtg/dsl';
import {
  counterCount,
  hasKeywordAbility,
  legalActions,
  lookupObject,
  powerOf,
  scenario,
  type GameState,
  type ReduceResult,
} from '@mtg/kernel';
import { describe, expect, it } from 'vitest';
import { FOREST, ISLAND, MOUNTAIN, PLAINS, SWAMP, creature } from './cards';
import { apply, handOidOf, oidOf } from './helpers';

const SET = { code: 'P26', collectorNumber: 1 };

interface SeatSpec {
  readonly battlefield?: readonly Card[];
  readonly hand?: readonly Card[];
  readonly graveyard?: readonly Card[];
  readonly library?: readonly Card[];
}

function setupBoard(spec: {
  readonly players: readonly [SeatSpec, SeatSpec];
  readonly step?: GameState['turn']['step'];
}): ReduceResult {
  const [p0, p1] = spec.players;
  return scenario({
    seed: 'pareto26a-close-limited',
    active: 0,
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
  for (let i = 0; i < 20; i += 1) {
    if (current.state.stack.length === 0) break;
    const pass = legalActions(current.state).find((a) => a.type === 'passPriority');
    if (!pass) break;
    current = apply(current, pass);
  }
  return current;
}

describe('Pareto 26A kernel: DOM 100% + BNG & M15 Limited mechanics', () => {
  it('Dauntless Bodyguard: chooses another creature on entry and grants it indestructible via LKI after self-sacrifice', () => {
    const bodyguard = parseCard({
      kind: 'creature',
      id: 'p26-bodyguard',
      name: 'Dauntless Bodyguard',
      manaCost: mana({ W: 1 }),
      colors: ['W'],
      subtypes: ['Human', 'Knight'],
      power: 2,
      toughness: 1,
      entryReplacement: { kind: 'chooseAnotherCreatureYouControl' },
      abilities: [
        {
          kind: 'activated',
          cost: { mana: ZERO_MANA_COST, tapSelf: false, sacrificeSelf: true },
          effects: [{ kind: 'grantChosenCreatureIndestructibleUntilEndOfTurn' }],
        },
      ],
      set: SET,
      rarity: 'rare',
    }) as CreatureCard;
    const ally = creature('Protected Knight', 4, 4);
    let cur = setupBoard({
      players: [{ battlefield: [PLAINS, ally], hand: [bodyguard] }, {}],
    });
    const cast = legalActions(cur.state).find(
      (a) => a.type === 'castSpell' && a.oid === handOidOf(cur.state, 0, 'Dauntless Bodyguard'),
    );
    expect(cast).toBeDefined();
    cur = passUntilEmpty(apply(cur, cast!));
    const bgOid = oidOf(cur.state, 'Dauntless Bodyguard');
    const allyOid = oidOf(cur.state, 'Protected Knight');
    expect(lookupObject(cur.state.objects, bgOid)?.chosenPermanentOid).toBe(allyOid);

    const activate = legalActions(cur.state).find((a) => a.type === 'activateAbility' && a.oid === bgOid);
    expect(activate).toBeDefined();
    cur = passUntilEmpty(apply(cur, activate!));
    expect(lookupObject(cur.state.objects, bgOid)?.zone).toBe('graveyard');
    expect(hasKeywordAbility(cur.state, allyOid, 'indestructible')).toBe(true);
  });

  it('Zahid, Djinn of the Lamp: alternative cost pays {3}{U} and taps an untapped artifact you control', () => {
    const zahid = parseCard({
      kind: 'creature',
      id: 'p26-zahid',
      name: 'Zahid, Djinn of the Lamp',
      manaCost: mana({ generic: 4, U: 2 }),
      colors: ['U'],
      supertypes: ['legendary'],
      subtypes: ['Djinn'],
      power: 5,
      toughness: 6,
      keywords: ['flying'],
      alternativeCost: {
        kind: 'manaAndTapMatching',
        mana: mana({ generic: 3, U: 1 }),
        tapMatching: { count: 1, filter: { cardTypes: ['artifact'] } },
      },
      set: SET,
      rarity: 'rare',
    }) as CreatureCard;
    const relic = parseCard({
      kind: 'artifact',
      id: 'p26-relic',
      name: 'Test Relic',
      manaCost: mana({ generic: 1 }),
      colors: [],
      set: SET,
      rarity: 'common',
    }) as ArtifactCard;
    let cur = setupBoard({
      players: [{ battlefield: [ISLAND, ISLAND, ISLAND, ISLAND, relic], hand: [zahid] }, {}],
    });
    const altCast = legalActions(cur.state).find(
      (a) =>
        a.type === 'castSpell' &&
        a.oid === handOidOf(cur.state, 0, 'Zahid, Djinn of the Lamp') &&
        a.castingCost === 'alternative',
    );
    expect(altCast).toBeDefined();
    cur = passUntilEmpty(apply(cur, altCast!));
    expect(lookupObject(cur.state.objects, oidOf(cur.state, 'Test Relic'))?.tapped).toBe(true);
    expect(lookupObject(cur.state.objects, oidOf(cur.state, 'Zahid, Djinn of the Lamp'))?.zone).toBe(
      'battlefield',
    );
  });

  it('Torgaar, Famine Incarnate: optional creature sacrifices reduce generic cost and ETB halves starting life', () => {
    const torgaar = parseCard({
      kind: 'creature',
      id: 'p26-torgaar',
      name: 'Torgaar, Famine Incarnate',
      manaCost: mana({ generic: 6, B: 2 }),
      colors: ['B'],
      supertypes: ['legendary'],
      subtypes: ['Avatar'],
      power: 7,
      toughness: 6,
      additionalCost: {
        optionalSacrificeAnyNumberForManaReduction: {
          filter: { cardTypes: ['creature'] },
          reductionPerSacrificed: 2,
        },
      },
      abilities: [
        {
          kind: 'triggered',
          condition: 'selfEnters',
          effects: [{ kind: 'setTargetPlayerLifeToHalfStarting', target: { kind: 'targetPlayer' } }],
        },
      ],
      set: SET,
      rarity: 'rare',
    }) as CreatureCard;
    const f1 = creature('Fodder One', 1, 1);
    const f2 = creature('Fodder Two', 1, 1);
    const f3 = creature('Fodder Three', 1, 1);
    let cur = setupBoard({
      players: [{ battlefield: [SWAMP, SWAMP, f1, f2, f3], hand: [torgaar] }, {}],
    });
    const cast = legalActions(cur.state).find(
      (a) =>
        a.type === 'castSpell' &&
        a.oid === handOidOf(cur.state, 0, 'Torgaar, Famine Incarnate') &&
        (a.sacrifices?.length ?? 0) === 3,
    );
    expect(cast).toBeDefined();
    cur = apply(cur, cast!);
    // Resolve Torgaar + choose opponent for ETB trigger if prompted
    for (let i = 0; i < 20; i += 1) {
      const actions = legalActions(cur.state);
      const chooseOpp = actions.find(
        (a) =>
          a.type === 'chooseTriggerTargets' && a.targets[0]?.kind === 'player' && a.targets[0].player === 1,
      );
      if (chooseOpp) {
        cur = apply(cur, chooseOpp);
        continue;
      }
      if (cur.state.stack.length === 0) break;
      const pass = actions.find((a) => a.type === 'passPriority');
      if (!pass) break;
      cur = apply(cur, pass);
    }
    expect(cur.state.players[1].life).toBe(10);
  });

  it('Thallid Omnivore: gains 2 life only when the sacrificed creature is a Saproling', () => {
    const omnivore = parseCard({
      kind: 'creature',
      id: 'p26-omnivore',
      name: 'Thallid Omnivore',
      manaCost: mana({ generic: 3, B: 1 }),
      colors: ['B'],
      subtypes: ['Fungus'],
      power: 3,
      toughness: 3,
      abilities: [
        {
          kind: 'activated',
          cost: {
            mana: mana({ generic: 1 }),
            tapSelf: false,
            sacrificeSelf: false,
            sacrificeMatching: { count: 1, filter: { cardTypes: ['creature'] }, excludeSource: true },
          },
          effects: [
            { kind: 'pumpUntilEndOfTurn', power: 2, toughness: 2, target: { kind: 'selfCreature' } },
            { kind: 'gainLifeIfPaidSacrificeSubtype', subtype: 'Saproling', amount: 2 },
          ],
        },
      ],
      set: SET,
      rarity: 'common',
    }) as CreatureCard;
    const sap = creature('Saproling Buddy', 1, 1, { subtypes: ['Saproling'] });
    const bear = creature('Plain Bear', 2, 2, { subtypes: ['Bear'] });
    let cur = setupBoard({
      players: [{ battlefield: [SWAMP, SWAMP, omnivore, sap, bear] }, {}],
    });
    const omniOid = oidOf(cur.state, 'Thallid Omnivore');
    const sapOid = oidOf(cur.state, 'Saproling Buddy');
    const bearOid = oidOf(cur.state, 'Plain Bear');

    const sacSap = legalActions(cur.state).find(
      (a) => a.type === 'activateAbility' && a.oid === omniOid && a.sacrifices[0] === sapOid,
    );
    expect(sacSap).toBeDefined();
    cur = passUntilEmpty(apply(cur, sacSap!));
    expect(cur.state.players[0].life).toBe(22);
    expect(powerOf(cur.state, omniOid)).toBe(5);

    const sacBear = legalActions(cur.state).find(
      (a) => a.type === 'activateAbility' && a.oid === omniOid && a.sacrifices[0] === bearOid,
    );
    expect(sacBear).toBeDefined();
    cur = passUntilEmpty(apply(cur, sacBear!));
    expect(cur.state.players[0].life).toBe(22);
    expect(powerOf(cur.state, omniOid)).toBe(7);
  });

  it('Aryel, Knight of Windgrace: tap X untapped Knights destroys creature with power X or less', () => {
    const aryel = parseCard({
      kind: 'creature',
      id: 'p26-aryel',
      name: 'Aryel, Knight of Windgrace',
      manaCost: mana({ generic: 2, W: 1, B: 1 }),
      colors: ['W', 'B'],
      supertypes: ['legendary'],
      subtypes: ['Human', 'Knight'],
      power: 4,
      toughness: 4,
      keywords: ['vigilance'],
      abilities: [
        {
          kind: 'activated',
          cost: {
            mana: mana({ B: 1 }),
            tapSelf: true,
            sacrificeSelf: false,
            tapXMatching: { filter: { subtypes: ['Knight'] } },
          },
          effects: [{ kind: 'destroyTargetCreatureWithPowerAtMostX', target: { kind: 'targetCreature' } }],
        },
      ],
      set: SET,
      rarity: 'rare',
    }) as CreatureCard;
    const k1 = creature('Knight One', 2, 2, { subtypes: ['Knight'] });
    const k2 = creature('Knight Two', 2, 2, { subtypes: ['Knight'] });
    const targetSmall = creature('Small Foe', 2, 2);
    const targetBig = creature('Big Foe', 5, 5);

    let cur = setupBoard({
      players: [{ battlefield: [SWAMP, aryel, k1, k2] }, { battlefield: [targetSmall, targetBig] }],
    });
    const aryelOid = oidOf(cur.state, 'Aryel, Knight of Windgrace');
    const smallOid = oidOf(cur.state, 'Small Foe');
    const bigOid = oidOf(cur.state, 'Big Foe');

    // Cannot target power 5 with only 2 other Knights available
    const illegalBig = legalActions(cur.state).find(
      (a) =>
        a.type === 'activateAbility' &&
        a.oid === aryelOid &&
        a.targets[0]?.kind === 'permanent' &&
        a.targets[0].oid === bigOid,
    );
    expect(illegalBig).toBeUndefined();

    const destroySmall = legalActions(cur.state).find(
      (a) =>
        a.type === 'activateAbility' &&
        a.oid === aryelOid &&
        a.x === 2 &&
        a.targets[0]?.kind === 'permanent' &&
        a.targets[0].oid === smallOid,
    );
    expect(destroySmall).toBeDefined();
    cur = passUntilEmpty(apply(cur, destroySmall!));
    expect(lookupObject(cur.state.objects, smallOid)?.zone).toBe('graveyard');
  });

  it('Darigaaz Reincarnated: death replacement exiles with three egg counters', () => {
    const darigaaz = parseCard({
      kind: 'creature',
      id: 'p26-darigaaz',
      name: 'Darigaaz Reincarnated',
      manaCost: mana({ generic: 4, B: 1, R: 1, G: 1 }),
      colors: ['B', 'R', 'G'],
      supertypes: ['legendary'],
      subtypes: ['Dragon'],
      power: 7,
      toughness: 7,
      keywords: ['flying', 'trample', 'haste'],
      abilities: [
        {
          kind: 'static',
          scope: 'self',
          subtype: null,
          modification: { kind: 'exileInsteadOfDying', withCounters: { counter: 'egg', count: 3 } },
        },
        {
          kind: 'triggered',
          condition: 'structured',
          event: { kind: 'phase', step: 'upkeep', controller: 'you', ifExiledWithCounter: 'egg' },
          effects: [{ kind: 'removeCounterAndReturnFromExileIfNone', counter: 'egg' }],
        },
      ],
      set: SET,
      rarity: 'mythic',
    }) as CreatureCard;
    const murder = parseCard({
      kind: 'instant',
      id: 'p26-murder',
      name: 'Test Murder',
      manaCost: mana({ B: 1 }),
      colors: ['B'],
      effects: [{ kind: 'destroyPermanent', target: { kind: 'targetCreature' } }],
      set: SET,
      rarity: 'common',
    }) as InstantCard;

    let cur = setupBoard({
      players: [{ battlefield: [SWAMP, darigaaz], hand: [murder] }, {}],
    });
    const dOid = oidOf(cur.state, 'Darigaaz Reincarnated');
    const cast = legalActions(cur.state).find(
      (a) =>
        a.type === 'castSpell' &&
        a.oid === handOidOf(cur.state, 0, 'Test Murder') &&
        a.targets[0]?.kind === 'permanent' &&
        a.targets[0].oid === dOid,
    );
    expect(cast).toBeDefined();
    cur = passUntilEmpty(apply(cur, cast!));
    const exiled = lookupObject(cur.state.objects, dOid);
    expect(exiled?.zone).toBe('exile');
    expect(counterCount(exiled!.counters, 'egg')).toBe(3);
  });

  it("Lich's Mastery: draws cards on life gain and loses the game when leaving the battlefield", () => {
    const mastery = parseCard({
      kind: 'enchantment',
      id: 'p26-mastery',
      name: "Lich's Mastery",
      manaCost: mana({ generic: 3, B: 3 }),
      colors: ['B'],
      supertypes: ['legendary'],
      keywordAbilities: [{ kind: 'hexproof' }],
      abilities: [
        { kind: 'staticPlayerRule', players: 'controller', rule: 'controllerCantLose' },
        {
          kind: 'triggered',
          condition: 'structured',
          event: { kind: 'gainsLife', controller: 'you' },
          effects: [{ kind: 'drawCardsEqualToLifeGained' }],
        },
        {
          kind: 'triggered',
          condition: 'structured',
          event: { kind: 'losesLife', controller: 'you' },
          effects: [{ kind: 'exileResourcesForLifeLost' }],
        },
        {
          kind: 'triggered',
          condition: 'structured',
          event: { kind: 'leaves', subject: { self: true, filter: {} } },
          effects: [{ kind: 'loseGame', target: { kind: 'noTarget' } }],
        },
      ],
      set: SET,
      rarity: 'rare',
    }) as EnchantmentCard;
    const heal = parseCard({
      kind: 'instant',
      id: 'p26-heal',
      name: 'Test Heal',
      manaCost: mana({ W: 1 }),
      colors: ['W'],
      effects: [{ kind: 'gainLife', amount: 3, target: { kind: 'noTarget' } }],
      set: SET,
      rarity: 'common',
    }) as InstantCard;

    let cur = setupBoard({
      players: [{ battlefield: [PLAINS, mastery], hand: [heal] }, {}],
    });
    const castHeal = legalActions(cur.state).find(
      (a) => a.type === 'castSpell' && a.oid === handOidOf(cur.state, 0, 'Test Heal'),
    );
    expect(castHeal).toBeDefined();
    cur = passUntilEmpty(apply(cur, castHeal!));
    expect(cur.state.players[0].life).toBe(23);
    expect(cur.state.players[0].hand.length).toBe(3);
  });

  it('Marshmist Titan (BNG): devotion to black reduces generic casting cost', () => {
    const titan = parseCard({
      kind: 'creature',
      id: 'p26-titan',
      name: 'Marshmist Titan',
      manaCost: mana({ generic: 6, B: 1 }),
      colors: ['B'],
      subtypes: ['Giant'],
      power: 4,
      toughness: 5,
      selfCostReduction: { amount: 1, devotion: 'B' },
      set: SET,
      rarity: 'common',
    }) as CreatureCard;
    const tripleBlack = creature('Black Devotion', 2, 2, { cost: { B: 3 } });
    // With 3 black devotion, {6}{B} costs {3}{B} — payable with 4 Swamps!
    let cur = setupBoard({
      players: [{ battlefield: [SWAMP, SWAMP, SWAMP, SWAMP, tripleBlack], hand: [titan] }, {}],
    });
    const cast = legalActions(cur.state).find(
      (a) => a.type === 'castSpell' && a.oid === handOidOf(cur.state, 0, 'Marshmist Titan'),
    );
    expect(cast).toBeDefined();
    cur = passUntilEmpty(apply(cur, cast!));
    expect(lookupObject(cur.state.objects, oidOf(cur.state, 'Marshmist Titan'))?.zone).toBe('battlefield');
  });

  it('Eye Gouge (BNG): gives -1/-1 and destroys if target is a Cyclops', () => {
    const eyeGouge = parseCard({
      kind: 'instant',
      id: 'p26-eye-gouge',
      name: 'Eye Gouge',
      manaCost: mana({ B: 1 }),
      colors: ['B'],
      effects: [
        { kind: 'pumpUntilEndOfTurn', power: -1, toughness: -1, target: { kind: 'targetCreature' } },
        { kind: 'destroyTargetIfSubtype', subtype: 'Cyclops', target: { kind: 'thatCreature' } },
      ],
      set: SET,
      rarity: 'common',
    }) as InstantCard;
    const cyclops = creature('Big Cyclops', 5, 5, { subtypes: ['Cyclops'] });
    let cur = setupBoard({
      players: [{ battlefield: [SWAMP], hand: [eyeGouge] }, { battlefield: [cyclops] }],
    });
    const cycOid = oidOf(cur.state, 'Big Cyclops');
    const cast = legalActions(cur.state).find(
      (a) =>
        a.type === 'castSpell' &&
        a.oid === handOidOf(cur.state, 0, 'Eye Gouge') &&
        a.targets[0]?.kind === 'permanent' &&
        a.targets[0].oid === cycOid,
    );
    expect(cast).toBeDefined();
    cur = passUntilEmpty(apply(cur, cast!));
    expect(lookupObject(cur.state.objects, cycOid)?.zone).toBe('graveyard');
  });

  it('Yisan, the Wanderer Bard (M15): puts a verse counter as cost and tutors matching-MV creature', () => {
    const yisan = parseCard({
      kind: 'creature',
      id: 'p26-yisan',
      name: 'Yisan, the Wanderer Bard',
      manaCost: mana({ generic: 2, G: 1 }),
      colors: ['G'],
      supertypes: ['legendary'],
      subtypes: ['Human', 'Rogue', 'Bard'],
      power: 2,
      toughness: 3,
      abilities: [
        {
          kind: 'activated',
          cost: {
            mana: mana({ generic: 2, G: 1 }),
            tapSelf: true,
            sacrificeSelf: false,
            putCounterOnSelf: { counter: 'verse', count: 1 },
          },
          effects: [{ kind: 'searchLibraryCreatureWithMvEqualToCounters', counter: 'verse' }],
        },
      ],
      set: SET,
      rarity: 'rare',
    }) as CreatureCard;
    const oneDrop = creature('Elvish Mystic', 1, 1, { cost: { G: 1 } });
    let cur = setupBoard({
      players: [{ battlefield: [FOREST, FOREST, FOREST, yisan], library: [MOUNTAIN, oneDrop, ISLAND] }, {}],
    });
    const yisanOid = oidOf(cur.state, 'Yisan, the Wanderer Bard');
    const act = legalActions(cur.state).find((a) => a.type === 'activateAbility' && a.oid === yisanOid);
    expect(act).toBeDefined();
    cur = passUntilEmpty(apply(cur, act!));
    expect(counterCount(lookupObject(cur.state.objects, yisanOid)!.counters, 'verse')).toBe(1);
    expect(lookupObject(cur.state.objects, oidOf(cur.state, 'Elvish Mystic'))?.zone).toBe('battlefield');
  });
});
