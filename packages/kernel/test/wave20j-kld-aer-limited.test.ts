import { mana, type Card, type Effect } from '@mtg/dsl';
import {
  counterCount,
  hasCardType,
  hasKeyword,
  isCreatureObject,
  legalActions,
  lookupObject,
  playGame,
  powerOf,
  scenario,
  simpleAgent,
  toughnessOf,
  type DeckList,
  type ReduceResult,
} from '@mtg/kernel';
import { describe, expect, it } from 'vitest';
import { FOREST, ISLAND, MOUNTAIN, PLAINS, SWAMP, creature } from './cards';
import { apply, handOidOf, oidOf } from './helpers';

const set = { code: 'W20', collectorNumber: 1 };

const servoArtifact: Card = {
  id: 'w20-servo-relic',
  name: 'Relic Servo',
  kind: 'artifact',
  manaCost: mana({ generic: 1 }),
  colors: [],
  supertypes: [],
  subtypes: [],
  keywords: [],
  abilities: [],
  effects: [],
  costReduction: null,
  set,
  rarity: 'common',
};

const reverseEngineer: Card = {
  id: 'w20-reverse-engineer',
  name: 'Reverse Engineer',
  kind: 'sorcery',
  manaCost: mana({ generic: 3, U: 2 }),
  colors: ['U'],
  supertypes: [],
  subtypes: [],
  keywords: [],
  improvise: true,
  abilities: [],
  effects: [{ kind: 'drawCards', count: 3, target: { kind: 'noTarget' } }],
  costReduction: null,
  set,
  rarity: 'uncommon',
};

const inspiringStatuary: Card = {
  id: 'w20-statuary',
  name: 'Inspiring Statuary',
  kind: 'artifact',
  manaCost: mana({ generic: 3 }),
  colors: [],
  supertypes: [],
  subtypes: [],
  keywords: [],
  abilities: [{ kind: 'staticPlayerRule', rule: 'nonartifactSpellsHaveImprovise', players: 'controller' }],
  effects: [],
  costReduction: null,
  set,
  rarity: 'rare',
};

const divination: Card = {
  id: 'w20-divination',
  name: 'Divination',
  kind: 'sorcery',
  manaCost: mana({ generic: 2, U: 1 }),
  colors: ['U'],
  supertypes: [],
  subtypes: [],
  keywords: [],
  abilities: [],
  effects: [{ kind: 'drawCards', count: 2, target: { kind: 'noTarget' } }],
  costReduction: null,
  set,
  rarity: 'common',
};

const heartOfKiran: Card = {
  id: 'w20-heart-of-kiran',
  name: 'Heart of Kiran',
  kind: 'artifact',
  manaCost: mana({ generic: 2 }),
  colors: [],
  supertypes: ['legendary'],
  subtypes: ['Vehicle'],
  power: 4,
  toughness: 4,
  keywords: ['flying', 'vigilance'],
  keywordAbilities: [{ kind: 'crew', power: 3, alternativeLoyaltyRemoval: true, printedReminder: true }],
  abilities: [],
  effects: [],
  costReduction: null,
  set,
  rarity: 'mythic',
};

const testPlaneswalker: Card = {
  id: 'w20-pw',
  name: 'Aether Architect',
  kind: 'planeswalker',
  manaCost: mana({ generic: 2, U: 1 }),
  colors: ['U'],
  supertypes: ['legendary'],
  subtypes: ['Tezzeret'],
  startingLoyalty: 3,
  keywords: [],
  abilities: [
    {
      kind: 'activated',
      loyaltyCost: 1,
      cost: { mana: mana(), tapSelf: false, sacrificeSelf: false },
      effects: [{ kind: 'gainLife', amount: 1, target: { kind: 'noTarget' } }],
    },
  ],
  effects: [],
  costReduction: null,
  set,
  rarity: 'mythic',
};

const revokePrivileges: Card = {
  id: 'w20-revoke',
  name: 'Revoke Privileges',
  kind: 'enchantment',
  manaCost: mana({ generic: 2, W: 1 }),
  colors: ['W'],
  supertypes: [],
  subtypes: ['Aura'],
  keywords: [],
  aura: {
    enchant: 'creature',
    modifications: [{ kind: 'cantAttack' }, { kind: 'cantBlock' }],
    cantCrewVehicles: true,
  },
  abilities: [],
  effects: [],
  costReduction: null,
  set,
  rarity: 'common',
};

const panharmonicon: Card = {
  id: 'w20-panharmonicon',
  name: 'Panharmonicon',
  kind: 'artifact',
  manaCost: mana({ generic: 4 }),
  colors: [],
  supertypes: [],
  subtypes: [],
  keywords: [],
  abilities: [
    { kind: 'staticPlayerRule', rule: 'artifactOrCreatureEtbTriggersAdditionalTime', players: 'controller' },
  ],
  effects: [],
  costReduction: null,
  set,
  rarity: 'rare',
};

const energyWatcher: Card = {
  ...creature('Aether Scout', 2, 2, { cost: { generic: 1, U: 1 } }),
  id: 'w20-aether-scout',
  abilities: [
    {
      kind: 'triggered',
      condition: 'selfEnters',
      effects: [{ kind: 'getEnergy', amount: 2 } as Effect],
    },
  ],
};

const authorityOfTheConsuls: Card = {
  id: 'w20-authority',
  name: 'Authority of the Consuls',
  kind: 'enchantment',
  manaCost: mana({ W: 1 }),
  colors: ['W'],
  supertypes: [],
  subtypes: [],
  keywords: [],
  abilities: [
    { kind: 'staticPlayerRule', rule: 'creaturesEnterTapped', players: 'eachOpponent' },
    {
      kind: 'triggered',
      condition: 'structured',
      event: { kind: 'enters', subject: { controller: 'opponent', filter: { cardTypes: ['creature'] } } },
      effects: [{ kind: 'gainLife', amount: 1, target: { kind: 'noTarget' } }],
    },
  ],
  effects: [],
  costReduction: null,
  set,
  rarity: 'rare',
};

const crucibleOfWorlds: Card = {
  id: 'w20-crucible',
  name: 'Crucible of Worlds',
  kind: 'artifact',
  manaCost: mana({ generic: 3 }),
  colors: [],
  supertypes: [],
  subtypes: [],
  keywords: [],
  abilities: [{ kind: 'staticPlayerRule', rule: 'playLandsFromGraveyard', players: 'controller' }],
  effects: [],
  costReduction: null,
  set,
  rarity: 'mythic',
};

const exquisiteArchangel: Card = {
  ...creature('Exquisite Archangel', 5, 5, { cost: { generic: 5, W: 2 }, keywords: ['flying'] }),
  id: 'w20-archangel',
  subtypes: ['Angel'],
  abilities: [{ kind: 'staticPlayerRule', rule: 'exileToAvoidLosingSetStartingLife', players: 'controller' }],
};

const daringDemolition: Card = {
  id: 'w20-daring-demolition',
  name: 'Daring Demolition',
  kind: 'sorcery',
  manaCost: mana({ generic: 2, B: 2 }),
  colors: ['B'],
  supertypes: [],
  subtypes: [],
  keywords: [],
  abilities: [],
  effects: [{ kind: 'destroyTargetCreatureOrVehicle', target: { kind: 'targetPermanent' } } as Effect],
  costReduction: null,
  set,
  rarity: 'common',
};

const startYourEngines: Card = {
  id: 'w20-start-engines',
  name: 'Start Your Engines',
  kind: 'sorcery',
  manaCost: mana({ generic: 3, R: 1 }),
  colors: ['R'],
  supertypes: [],
  subtypes: [],
  keywords: [],
  abilities: [],
  effects: [
    { kind: 'becomeArtifactCreatureUntilEndOfTurn', allVehiclesYouControl: true } as Effect,
    {
      kind: 'pumpUntilEndOfTurn',
      power: 2,
      toughness: 0,
      scope: 'permanentsYouControl',
      scopeFilter: { cardTypes: ['creature'] },
      target: { kind: 'noTarget' },
    },
  ],
  costReduction: null,
  set,
  rarity: 'uncommon',
};

const sramsExpertise: Card = {
  id: 'w20-srams-expertise',
  name: "Sram's Expertise",
  kind: 'sorcery',
  manaCost: mana({ generic: 2, W: 2 }),
  colors: ['W'],
  supertypes: [],
  subtypes: [],
  keywords: [],
  abilities: [],
  effects: [
    {
      kind: 'createToken',
      count: 3,
      token: {
        name: 'Servo',
        power: 1,
        toughness: 1,
        colors: [],
        subtypes: ['Servo'],
        keywords: [],
        artifact: true,
      },
    },
    { kind: 'mayCastFromHandWithoutPayingManaCost', maxManaValue: 3 } as Effect,
  ],
  costReduction: null,
  set,
  rarity: 'rare',
};

function passBoth(current: ReduceResult): ReduceResult {
  const active = current.state.turn.priority;
  if (active === null) return current;
  let next = apply(current, { type: 'passPriority', player: active });
  if (next.state.turn.priority !== null && next.state.turn.priority !== active) {
    next = apply(next, { type: 'passPriority', player: next.state.turn.priority });
  }
  return next;
}

describe('wave 20j KLD/AER Limited kernel mechanics', () => {
  it('supports CR 702.126 Improvise tapping artifacts to pay generic mana', () => {
    let run = scenario({
      active: 0,
      step: 'precombatMain',
      hands: [[reverseEngineer], []],
      libraries: [[ISLAND, ISLAND, ISLAND, ISLAND], [PLAINS]],
      battlefield: [
        { card: ISLAND, controller: 0 },
        { card: ISLAND, controller: 0 },
        { card: servoArtifact, controller: 0 },
        { card: servoArtifact, controller: 0 },
        { card: servoArtifact, controller: 0 },
      ],
    });
    const revOid = handOidOf(run.state, 0, 'Reverse Engineer');
    const castAction = legalActions(run.state).find(
      (action) =>
        action.type === 'castSpell' && action.oid === revOid && (action.improvise?.length ?? 0) === 3,
    );
    expect(castAction, 'Reverse Engineer should be castable by improvising 3 artifacts').toBeDefined();
    run = apply(run, castAction!);
    run = passBoth(run);
    expect(run.state.players[0].hand).toHaveLength(3);
  });

  it('supports Inspiring Statuary granting Improvise to nonartifact spells', () => {
    let run = scenario({
      active: 0,
      step: 'precombatMain',
      hands: [[divination], []],
      libraries: [[ISLAND, ISLAND, ISLAND], [PLAINS]],
      battlefield: [
        { card: ISLAND, controller: 0 },
        { card: inspiringStatuary, controller: 0 },
        { card: servoArtifact, controller: 0 },
      ],
    });
    const divOid = handOidOf(run.state, 0, 'Divination');
    const castAction = legalActions(run.state).find(
      (action) =>
        action.type === 'castSpell' && action.oid === divOid && (action.improvise?.length ?? 0) === 2,
    );
    expect(castAction, 'Divination should improvise with Inspiring Statuary + Relic Servo').toBeDefined();
    run = apply(run, castAction!);
    run = passBoth(run);
    expect(run.state.players[0].hand).toHaveLength(2);
  });

  it('supports Heart of Kiran loyalty-counter crew cost and Revoke Privileges crew lock', () => {
    let run = scenario({
      active: 0,
      step: 'precombatMain',
      battlefield: [
        { card: heartOfKiran, controller: 0 },
        { card: testPlaneswalker, controller: 0, loyalty: 3 },
      ],
    });
    const heartOid = oidOf(run.state, 'Heart of Kiran');
    const pwOid = oidOf(run.state, 'Aether Architect');
    const loyaltyCrew = legalActions(run.state).find(
      (action) =>
        action.type === 'crewVehicle' && action.oid === heartOid && action.loyaltySourceOid === pwOid,
    );
    expect(loyaltyCrew, 'Heart of Kiran should offer planeswalker loyalty crew').toBeDefined();
    run = apply(run, loyaltyCrew!);
    run = passBoth(run);
    expect(isCreatureObject(run.state, heartOid)).toBe(true);
    expect(counterCount(lookupObject(run.state.objects, pwOid)!.counters, 'loyalty')).toBe(2);

    // Revoke Privileges prevents enchanted creature from crewing Vehicles.
    const crewBear = creature('Locked Pilot', 4, 4);
    let locked = scenario({
      active: 0,
      step: 'precombatMain',
      hands: [[revokePrivileges], []],
      battlefield: [
        { card: heartOfKiran, controller: 0 },
        { card: crewBear, controller: 0 },
        { card: PLAINS, controller: 0 },
        { card: PLAINS, controller: 0 },
        { card: PLAINS, controller: 0 },
      ],
    });
    const revokeOid = handOidOf(locked.state, 0, 'Revoke Privileges');
    const pilotOid = oidOf(locked.state, 'Locked Pilot');
    locked = apply(locked, {
      type: 'castSpell',
      player: 0,
      oid: revokeOid,
      targets: [{ kind: 'permanent', oid: pilotOid }],
    });
    locked = passBoth(locked);
    const lockedHeart = oidOf(locked.state, 'Heart of Kiran');
    const crewOptions = legalActions(locked.state).filter(
      (action) => action.type === 'crewVehicle' && action.oid === lockedHeart,
    );
    expect(crewOptions).toHaveLength(0);
  });

  it('supports Panharmonicon doubling artifact/creature ETB triggers and Authority of the Consuls', () => {
    let run = scenario({
      active: 0,
      step: 'precombatMain',
      hands: [[energyWatcher], []],
      battlefield: [
        { card: panharmonicon, controller: 0 },
        { card: authorityOfTheConsuls, controller: 1 },
        { card: ISLAND, controller: 0 },
        { card: ISLAND, controller: 0 },
      ],
    });
    const scoutOid = handOidOf(run.state, 0, 'Aether Scout');
    run = apply(run, { type: 'castSpell', player: 0, oid: scoutOid, targets: [] });
    // Resolve spell + both Panharmonicon triggers + Authority life gain trigger.
    for (let i = 0; i < 6 && run.state.stack.length > 0; i += 1) {
      run = passBoth(run);
    }
    expect(run.state.players[0].energy).toBe(4);
    expect(run.state.players[1].life).toBe(21);
    const enteredScout = oidOf(run.state, 'Aether Scout');
    expect(lookupObject(run.state.objects, enteredScout)?.tapped).toBe(true);
  });

  it('supports Crucible of Worlds playing lands from graveyard and Start Your Engines', () => {
    let run = scenario({
      active: 0,
      step: 'precombatMain',
      hands: [[startYourEngines], []],
      graveyards: [[MOUNTAIN], []],
      battlefield: [
        { card: crucibleOfWorlds, controller: 0 },
        { card: heartOfKiran, controller: 0 },
        { card: MOUNTAIN, controller: 0 },
        { card: MOUNTAIN, controller: 0 },
        { card: MOUNTAIN, controller: 0 },
      ],
    });
    const gyMountain = run.state.players[0].graveyard[0]!;
    const playLand = legalActions(run.state).find(
      (action) => action.type === 'playLand' && action.oid === gyMountain,
    );
    expect(playLand, 'Crucible of Worlds should allow playing land from graveyard').toBeDefined();
    run = apply(run, playLand!);

    const syeOid = handOidOf(run.state, 0, 'Start Your Engines');
    run = apply(run, { type: 'castSpell', player: 0, oid: syeOid, targets: [null, null] });
    run = passBoth(run);
    const heartOid = oidOf(run.state, 'Heart of Kiran');
    expect(isCreatureObject(run.state, heartOid)).toBe(true);
    expect(powerOf(run.state, heartOid)).toBe(6);
    expect(toughnessOf(run.state, heartOid)).toBe(4);
    expect(hasKeyword(run.state, heartOid, 'flying')).toBe(true);
  });

  it('enforces CR-faithful creature-or-Vehicle destruction on Daring Demolition', () => {
    let run = scenario({
      active: 0,
      step: 'precombatMain',
      hands: [[daringDemolition, daringDemolition], []],
      battlefield: [
        { card: heartOfKiran, controller: 1 },
        { card: servoArtifact, controller: 1 },
        ...Array.from({ length: 8 }, () => ({ card: SWAMP, controller: 0 as const })),
      ],
    });
    const vehicleOid = oidOf(run.state, 'Heart of Kiran');
    const nonVehicleArtifactOid = oidOf(run.state, 'Relic Servo');
    const [spell1, spell2] = run.state.players[0].hand;

    // Destroys an uncrewed Vehicle.
    run = apply(run, {
      type: 'castSpell',
      player: 0,
      oid: spell1!,
      targets: [{ kind: 'permanent', oid: vehicleOid }],
    });
    run = passBoth(run);
    expect(lookupObject(run.state.objects, vehicleOid)?.zone).toBe('graveyard');

    // Does NOT destroy a non-Vehicle, non-creature artifact.
    run = apply(run, {
      type: 'castSpell',
      player: 0,
      oid: spell2!,
      targets: [{ kind: 'permanent', oid: nonVehicleArtifactOid }],
    });
    run = passBoth(run);
    expect(lookupObject(run.state.objects, nonVehicleArtifactOid)?.zone).toBe('battlefield');
    expect(hasCardType(run.state, nonVehicleArtifactOid, 'artifact')).toBe(true);
  });

  it('supports Exquisite Archangel replacing lethal loss and Sram Expertise free cast', () => {
    const fatalSpell: Card = {
      id: 'w20-bolt',
      name: 'Fatal Bolt',
      kind: 'sorcery',
      manaCost: mana({ R: 1 }),
      colors: ['R'],
      supertypes: [],
      subtypes: [],
      keywords: [],
      abilities: [],
      effects: [{ kind: 'dealDamage', amount: 5, target: { kind: 'anyTarget' } }],
      costReduction: null,
      set,
      rarity: 'common',
    };
    let run = scenario({
      active: 0,
      step: 'precombatMain',
      life: [20, 3],
      hands: [[fatalSpell], []],
      battlefield: [
        { card: MOUNTAIN, controller: 0 },
        { card: exquisiteArchangel, controller: 1 },
      ],
    });
    const boltOid = handOidOf(run.state, 0, 'Fatal Bolt');
    const angelOid = oidOf(run.state, 'Exquisite Archangel');
    run = apply(run, {
      type: 'castSpell',
      player: 0,
      oid: boltOid,
      targets: [{ kind: 'player', player: 1 }],
    });
    run = passBoth(run);
    expect(run.state.result).toBeNull();
    expect(run.state.players[1].life).toBe(20);
    expect(lookupObject(run.state.objects, angelOid)?.zone).toBe('exile');

    // Sram's Expertise creates 3 Servos and allows a free cast with MV <= 3 from hand.
    let expRun = scenario({
      active: 0,
      step: 'precombatMain',
      hands: [[sramsExpertise, divination], []],
      libraries: [[PLAINS, PLAINS, PLAINS], [FOREST]],
      battlefield: Array.from({ length: 4 }, () => ({ card: PLAINS, controller: 0 as const })),
    });
    const expOid = handOidOf(expRun.state, 0, "Sram's Expertise");
    const freeDivOid = handOidOf(expRun.state, 0, 'Divination');
    expRun = apply(expRun, { type: 'castSpell', player: 0, oid: expOid, targets: [null, null] });
    expRun = passBoth(expRun);
    const freeCast = legalActions(expRun.state).find(
      (action) => action.type === 'castSpell' && action.oid === freeDivOid,
    );
    expect(freeCast, "Sram's Expertise should offer free cast of MV 3 Divination").toBeDefined();
    expRun = apply(expRun, freeCast!);
    expRun = passBoth(expRun);
    expect(expRun.state.players[0].hand).toHaveLength(2);
  });

  it('plays a seeded 40-card KLD/AER Limited bot match to completion cleanly', () => {
    const deckA: DeckList = {
      name: 'UW Improvise Vehicles Limited',
      cards: [
        ...Array.from({ length: 8 }, () => ISLAND),
        ...Array.from({ length: 9 }, () => PLAINS),
        ...Array.from({ length: 4 }, () => servoArtifact),
        ...Array.from({ length: 3 }, () => reverseEngineer),
        ...Array.from({ length: 2 }, () => inspiringStatuary),
        ...Array.from({ length: 2 }, () => heartOfKiran),
        ...Array.from({ length: 3 }, () => energyWatcher),
        ...Array.from({ length: 2 }, () => sramsExpertise),
        ...Array.from({ length: 3 }, () => creature('Gearsmith', 2, 2, { cost: { generic: 1, W: 1 } })),
        ...Array.from({ length: 2 }, () =>
          creature('Sky Skiff Pilot', 3, 2, { cost: { generic: 2, U: 1 }, keywords: ['flying'] }),
        ),
        ...Array.from({ length: 2 }, () => authorityOfTheConsuls),
      ],
    };
    const deckB: DeckList = {
      name: 'BR Vehicles Removal Limited',
      cards: [
        ...Array.from({ length: 9 }, () => MOUNTAIN),
        ...Array.from({ length: 8 }, () => SWAMP),
        ...Array.from({ length: 3 }, () => heartOfKiran),
        ...Array.from({ length: 3 }, () => startYourEngines),
        ...Array.from({ length: 3 }, () => daringDemolition),
        ...Array.from({ length: 4 }, () => servoArtifact),
        ...Array.from({ length: 4 }, () => creature('Foundry Brawler', 3, 2, { cost: { generic: 1, R: 1 } })),
        ...Array.from({ length: 3 }, () =>
          creature('Night Market Raider', 2, 3, { cost: { generic: 1, B: 1 } }),
        ),
        ...Array.from({ length: 3 }, () =>
          creature('Renegade Freighter Crew', 4, 3, { cost: { generic: 3, R: 1 } }),
        ),
      ],
    };
    expect(deckA.cards).toHaveLength(40);
    expect(deckB.cards).toHaveLength(40);

    const outcome = playGame(
      { seed: 'wave20j-kld-aer-limited-match-1', decks: [deckA, deckB], maximumTurns: 30 },
      [simpleAgent('uw-improvise'), simpleAgent('br-vehicles')],
    );
    expect(outcome.state.result).not.toBeNull();
    expect(['lifeZero', 'emptyLibrary', 'spellOrAbility', 'concede', 'turnLimit']).toContain(
      outcome.state.result?.reason,
    );
  });
});
