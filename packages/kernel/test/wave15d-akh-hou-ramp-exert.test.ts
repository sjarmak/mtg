import { cyclingAbility, mana, parseCard, renderOracleText, type Card } from '@mtg/dsl';
import {
  canBlock,
  hasKeyword,
  legalActions,
  lookupObject,
  manaSourceColorsOf,
  pendingDecision,
  powerOf,
  reduce,
  scenario,
  toughnessOf,
  type Action,
  type GameState,
  type ReduceResult,
} from '@mtg/kernel';
import { describe, expect, it } from 'vitest';
import { FOREST, MOUNTAIN, PLAINS, creature, instant } from './cards';
import { handOidOf, oidOf } from './helpers';

const apply = (state: GameState, action: Action): ReduceResult => reduce(state, action);

function gloryBoundInitiate(): Card {
  return parseCard({
    id: 'akh-16-glory-bound-initiate',
    name: 'Glory-Bound Initiate',
    rarity: 'rare',
    set: { code: 'AKH', collectorNumber: 16 },
    colors: ['W'],
    kind: 'creature',
    subtypes: ['Human', 'Warrior'],
    manaCost: mana({ generic: 1, W: 1 }),
    power: 3,
    toughness: 1,
    abilities: [
      {
        kind: 'exertOnAttack',
        effects: [
          {
            kind: 'pumpUntilEndOfTurn',
            power: 1,
            toughness: 3,
            keyword: 'lifelink',
            target: { kind: 'selfCreature' },
          },
        ],
        printedReminder: 'standard',
      },
    ],
  });
}

function ahnCropCrasher(): Card {
  return parseCard({
    id: 'akh-117-ahn-crop-crasher',
    name: 'Ahn-Crop Crasher',
    rarity: 'uncommon',
    set: { code: 'AKH', collectorNumber: 117 },
    colors: ['R'],
    kind: 'creature',
    subtypes: ['Minotaur', 'Warrior'],
    manaCost: mana({ generic: 2, R: 1 }),
    power: 3,
    toughness: 2,
    keywords: ['haste'],
    printedKeywordReminders: ['haste'],
    abilities: [
      {
        kind: 'exertOnAttack',
        effects: [{ kind: 'cantBlockThisTurn', target: { kind: 'targetCreature' } }],
        printedReminder: 'standard',
      },
    ],
  });
}

function resoluteSurvivors(): Card {
  return parseCard({
    id: 'hou-142-resolute-survivors',
    name: 'Resolute Survivors',
    rarity: 'uncommon',
    set: { code: 'HOU', collectorNumber: 142 },
    colors: ['R', 'W'],
    kind: 'creature',
    subtypes: ['Human', 'Warrior'],
    manaCost: mana({ generic: 1, R: 1, W: 1 }),
    power: 3,
    toughness: 3,
    abilities: [
      { kind: 'exertOnAttack', effects: [], printedReminder: 'short' },
      {
        kind: 'triggered',
        condition: 'youExertACreature',
        printedSourceReference: 'thisCreature',
        effects: [
          { kind: 'dealDamage', amount: 1, target: { kind: 'noTarget' }, players: 'eachOpponent' },
          { kind: 'gainLife', amount: 1, target: { kind: 'noTarget' } },
        ],
      },
    ],
  });
}

function combatCelebrant(): Card {
  return parseCard({
    id: 'akh-125-combat-celebrant',
    name: 'Combat Celebrant',
    rarity: 'mythic',
    set: { code: 'AKH', collectorNumber: 125 },
    colors: ['R'],
    kind: 'creature',
    subtypes: ['Human', 'Warrior'],
    manaCost: mana({ generic: 2, R: 1 }),
    power: 4,
    toughness: 1,
    abilities: [
      {
        kind: 'exertOnAttack',
        onlyIfNotExertedThisTurn: true,
        effects: [
          {
            kind: 'untapPermanent',
            scope: 'permanentsYouControl',
            scopeFilter: { cardTypes: ['creature'] },
            excludeSource: true,
            target: { kind: 'noTarget' },
          },
          { kind: 'additionalCombatPhase' },
        ],
        printedReminder: 'standard',
      },
    ],
  });
}

function honoredCropCaptain(): Card {
  return parseCard({
    id: 'akh-200-honored-crop-captain',
    name: 'Honored Crop-Captain',
    rarity: 'uncommon',
    set: { code: 'AKH', collectorNumber: 200 },
    colors: ['R', 'W'],
    kind: 'creature',
    subtypes: ['Human', 'Warrior'],
    manaCost: mana({ R: 1, W: 1 }),
    power: 3,
    toughness: 2,
    abilities: [
      {
        kind: 'triggered',
        condition: 'selfAttacks',
        printedSourceReference: 'thisCreature',
        effects: [
          {
            kind: 'pumpUntilEndOfTurn',
            power: 1,
            toughness: 0,
            scope: 'allPermanents',
            scopeFilter: { cardTypes: ['creature'], combat: 'attacking' },
            excludeSource: true,
            target: { kind: 'noTarget' },
          },
        ],
      },
    ],
  });
}

function magmaSpray(): Card {
  return parseCard({
    id: 'akh-141-magma-spray',
    name: 'Magma Spray',
    rarity: 'common',
    set: { code: 'AKH', collectorNumber: 141 },
    colors: ['R'],
    kind: 'instant',
    manaCost: mana({ R: 1 }),
    effects: [
      {
        kind: 'dealDamage',
        amount: 2,
        target: { kind: 'targetCreature' },
        exileTargetCreatureIfItWouldDieThisTurn: true,
      },
    ],
  });
}

function djerusResolve(): Card {
  return parseCard({
    id: 'akh-11-djerus-resolve',
    name: "Djeru's Resolve",
    rarity: 'common',
    set: { code: 'AKH', collectorNumber: 11 },
    colors: ['W'],
    kind: 'instant',
    manaCost: mana({ W: 1 }),
    effects: [
      { kind: 'untapPermanent', target: { kind: 'targetCreature' } },
      { kind: 'preventAllDamageToTarget', target: { kind: 'thatCreature' } },
    ],
    abilities: [cyclingAbility(mana({ generic: 2 }))],
  });
}

function vizierOfTumblingSands(): Card {
  return parseCard({
    id: 'akh-75-vizier-of-tumbling-sands',
    name: 'Vizier of Tumbling Sands',
    rarity: 'uncommon',
    set: { code: 'AKH', collectorNumber: 75 },
    colors: ['U'],
    kind: 'creature',
    subtypes: ['Human', 'Cleric'],
    manaCost: mana({ generic: 2, U: 1 }),
    power: 1,
    toughness: 3,
    abilities: [
      {
        kind: 'activated',
        cost: { mana: mana(), tapSelf: true, sacrificeSelf: false },
        effects: [{ kind: 'untapPermanent', target: { kind: 'targetPermanent', excludeSource: true } }],
      },
      cyclingAbility(mana({ generic: 1, U: 1 })),
      {
        kind: 'triggered',
        condition: 'selfIsCycled',
        effects: [{ kind: 'untapPermanent', target: { kind: 'targetPermanent' } }],
      },
    ],
  });
}

function hourOfPromise(): Card {
  return parseCard({
    id: 'hou-120-hour-of-promise',
    name: 'Hour of Promise',
    rarity: 'rare',
    set: { code: 'HOU', collectorNumber: 120 },
    colors: ['G'],
    kind: 'sorcery',
    manaCost: mana({ generic: 4, G: 1 }),
    effects: [
      {
        kind: 'searchLibrary',
        filter: { cardTypes: ['land'] },
        destination: 'battlefieldTapped',
        reveal: false,
        count: 2,
      },
      {
        kind: 'createToken',
        count: 2,
        token: {
          name: 'Zombie',
          power: 2,
          toughness: 2,
          colors: ['B'],
          subtypes: ['Zombie'],
          keywords: [],
        },
        onlyIf: { condition: { kind: 'controlsSubtype', subtype: 'Desert', atLeast: 3 }, printedThen: true },
      },
    ],
  });
}

function sifterWurm(): Card {
  return parseCard({
    id: 'hou-135-sifter-wurm',
    name: 'Sifter Wurm',
    rarity: 'uncommon',
    set: { code: 'HOU', collectorNumber: 135 },
    colors: ['G'],
    kind: 'creature',
    subtypes: ['Wurm'],
    manaCost: mana({ generic: 5, G: 2 }),
    power: 7,
    toughness: 7,
    keywords: ['trample'],
    abilities: [
      {
        kind: 'triggered',
        condition: 'selfEnters',
        printedSourceReference: 'thisCreature',
        effects: [
          { kind: 'scry', count: 3 },
          { kind: 'revealTopCards', count: 1 },
          {
            kind: 'gainLife',
            amount: { kind: 'revealedCardManaValueThisResolution', printed: 'thatCard' },
            target: { kind: 'noTarget' },
          },
        ],
      },
    ],
  });
}

function nagaVitalist(): Card {
  return parseCard({
    id: 'akh-176-naga-vitalist',
    name: 'Naga Vitalist',
    rarity: 'common',
    set: { code: 'AKH', collectorNumber: 176 },
    colors: ['G'],
    kind: 'creature',
    subtypes: ['Snake', 'Druid'],
    manaCost: mana({ generic: 1, G: 1 }),
    power: 1,
    toughness: 2,
    abilities: [
      {
        kind: 'activated',
        cost: { mana: mana(), tapSelf: true, sacrificeSelf: false },
        effects: [
          {
            kind: 'addMana',
            produces: { kind: 'landCouldProduce', controller: 'you', includeColorless: true },
            amount: 1,
          },
        ],
      },
    ],
  });
}

function exoticOrchard(): Card {
  return parseCard({
    id: 'con-142-exotic-orchard',
    name: 'Exotic Orchard',
    rarity: 'rare',
    set: { code: 'CON', collectorNumber: 142 },
    kind: 'land',
    producesMana: [],
    subtypes: [],
    abilities: [
      {
        kind: 'activated',
        cost: { mana: mana(), tapSelf: true, sacrificeSelf: false },
        effects: [
          {
            kind: 'addMana',
            produces: { kind: 'landCouldProduce', controller: 'opponent', includeColorless: false },
            amount: 1,
          },
        ],
      },
    ],
  });
}

function desertLand(id = 'desert-1', name = 'Sunscorched Desert'): Card {
  return parseCard({
    id,
    name,
    rarity: 'common',
    set: { code: 'AKH', collectorNumber: 249 },
    kind: 'land',
    producesMana: ['C'],
    subtypes: ['Desert'],
  });
}

const BEAR = creature('Bear', 2, 2, { cost: { generic: 1, G: 1 } });
const FIVE_DROP = creature('Five Drop', 5, 5, { cost: { generic: 4, G: 1 } });
const MURDER = instant('Murder', [{ kind: 'destroyPermanent', target: { kind: 'targetCreature' } }], {
  generic: 1,
  B: 2,
});

function passBoth(state: GameState): ReduceResult {
  const first = apply(state, { type: 'passPriority', player: state.turn.priority! });
  return apply(first.state, { type: 'passPriority', player: first.state.turn.priority! });
}

function advanceToStep(
  start: GameState,
  targetTurn: number,
  targetStep: GameState['turn']['step'],
): GameState {
  let state = start;
  for (let i = 0; i < 120; i += 1) {
    if (state.turn.number === targetTurn && state.turn.step === targetStep && state.turn.priority !== null) {
      return state;
    }
    const decision = pendingDecision(state);
    if (decision === null) break;
    if (decision.kind === 'priority') {
      state = apply(state, { type: 'passPriority', player: decision.player }).state;
    } else if (decision.kind === 'declareAttackers') {
      state = apply(state, { type: 'declareAttackers', player: decision.player, attackers: [] }).state;
    } else if (decision.kind === 'declareBlockers') {
      state = apply(state, { type: 'declareBlockers', player: decision.player, blocks: [] }).state;
    } else if (decision.kind === 'discard') {
      state = apply(state, decision.options[0] as Action).state;
    } else {
      throw new Error(`unexpected decision ${decision.kind} while advancing`);
    }
  }
  throw new Error(`failed to reach turn ${targetTurn} ${targetStep}`);
}

describe('wave 15d AKH/HOU Ramp & Exert kernel rules', () => {
  it('exerts Glory-Bound Initiate for +1/+3 lifelink and skips only its controller next untap step', () => {
    const initiate = gloryBoundInitiate();
    let state = scenario({
      active: 0,
      step: 'declareAttackers',
      battlefield: [{ card: initiate, controller: 0 }],
      libraries: [
        [PLAINS, PLAINS, PLAINS],
        [PLAINS, PLAINS, PLAINS],
      ],
    }).state;
    const initiateOid = oidOf(state, 'Glory-Bound Initiate');

    // Declare attacker -> kernel asks exertChoice.
    state = apply(state, {
      type: 'declareAttackers',
      player: 0,
      attackers: [{ oid: initiateOid, defender: 1 }],
    }).state;
    const exertDecision = pendingDecision(state);
    expect(exertDecision?.kind).toBe('exertChoice');

    // Choose to exert -> reflexive trigger goes on stack.
    state = apply(state, { type: 'chooseExert', player: 0, exert: true }).state;
    expect(state.stack).toHaveLength(1);
    state = passBoth(state).state;

    // Gets +1/+3 (4/4) and lifelink.
    expect(powerOf(state, initiateOid)).toBe(4);
    expect(toughnessOf(state, initiateOid)).toBe(4);
    expect(hasKeyword(state, initiateOid, 'lifelink')).toBe(true);

    // Finish combat damage (no blockers) -> opponent takes 4, controller gains 4.
    state = passBoth(state).state; // declareAttackers -> declareBlockers
    state = passBoth(state).state; // declareBlockers -> combatDamage
    expect(state.players[1].life).toBe(16);
    expect(state.players[0].life).toBe(24);

    const startTurn = state.turn.number;
    // Advance to player 0's next turn precombatMain (startTurn + 2): Initiate must STILL be tapped!
    state = advanceToStep(state, startTurn + 2, 'precombatMain');
    expect(lookupObject(state.objects, initiateOid)?.tapped).toBe(true);

    // Advance to player 0's following turn (startTurn + 4): Initiate must now untap normally!
    state = advanceToStep(state, startTurn + 4, 'precombatMain');
    expect(lookupObject(state.objects, initiateOid)?.tapped).toBe(false);
  });

  it('Ahn-Crop Crasher exert reflexive trigger targets a creature so it cannot block this turn', () => {
    const crasher = ahnCropCrasher();
    let state = scenario({
      active: 0,
      step: 'declareAttackers',
      battlefield: [
        { card: crasher, controller: 0 },
        { card: BEAR, controller: 1 },
      ],
    }).state;
    const crasherOid = oidOf(state, 'Ahn-Crop Crasher');
    const bearOid = oidOf(state, 'Bear');

    state = apply(state, {
      type: 'declareAttackers',
      player: 0,
      attackers: [{ oid: crasherOid, defender: 1 }],
    }).state;
    state = apply(state, { type: 'chooseExert', player: 0, exert: true }).state;

    // Trigger awaits target selection for cantBlockThisTurn.
    const targetDecision = pendingDecision(state);
    expect(targetDecision?.kind).toBe('triggerTargets');
    state = apply(state, {
      type: 'chooseTriggerTargets',
      player: 0,
      oid: state.stack[0]!.oid,
      targets: [{ kind: 'permanent', oid: bearOid }],
    }).state;
    state = passBoth(state).state;

    expect(canBlock(state, bearOid, crasherOid)).toBe(false);
  });

  it('Resolute Survivors triggers for every creature you exert during attack declaration', () => {
    const survivors = resoluteSurvivors();
    const initiate = gloryBoundInitiate();
    let state = scenario({
      active: 0,
      step: 'declareAttackers',
      battlefield: [
        { card: survivors, controller: 0 },
        { card: initiate, controller: 0 },
      ],
    }).state;
    const survivorsOid = oidOf(state, 'Resolute Survivors');
    const initiateOid = oidOf(state, 'Glory-Bound Initiate');

    state = apply(state, {
      type: 'declareAttackers',
      player: 0,
      attackers: [
        { oid: survivorsOid, defender: 1 },
        { oid: initiateOid, defender: 1 },
      ],
    }).state;
    // Exert both attackers sequentially.
    expect(pendingDecision(state)?.kind).toBe('exertChoice');
    state = apply(state, { type: 'chooseExert', player: 0, exert: true }).state;
    expect(pendingDecision(state)?.kind).toBe('exertChoice');
    state = apply(state, { type: 'chooseExert', player: 0, exert: true }).state;

    // Order the 3 triggers (2x Resolute Survivors + 1x Glory-Bound Initiate) and resolve all.
    while (pendingDecision(state)?.kind === 'triggerOrder') {
      state = apply(state, { type: 'chooseTriggerNext', player: 0, position: 0 }).state;
    }
    while (state.stack.length > 0) {
      state = passBoth(state).state;
    }

    // 2 exert triggers: opponent lost 2 life, controller gained 2 life.
    expect(state.players[1].life).toBe(18);
    expect(state.players[0].life).toBe(22);
    expect(powerOf(state, initiateOid)).toBe(4);
  });

  it('Combat Celebrant untaps other creatures, adds one extra combat phase, and prevents second exert this turn', () => {
    const celebrant = combatCelebrant();
    const vizier = vizierOfTumblingSands();
    let state = scenario({
      active: 0,
      step: 'declareAttackers',
      battlefield: [
        { card: celebrant, controller: 0 },
        { card: BEAR, controller: 0 },
        { card: vizier, controller: 0 },
      ],
    }).state;
    const celebrantOid = oidOf(state, 'Combat Celebrant');
    const bearOid = oidOf(state, 'Bear');
    const vizierOid = oidOf(state, 'Vizier of Tumbling Sands');

    const startTurn = state.turn.number;
    // Combat 1: attack with Celebrant and Bear, exert Celebrant.
    state = apply(state, {
      type: 'declareAttackers',
      player: 0,
      attackers: [
        { oid: celebrantOid, defender: 1 },
        { oid: bearOid, defender: 1 },
      ],
    }).state;
    state = apply(state, { type: 'chooseExert', player: 0, exert: true }).state;
    state = passBoth(state).state; // resolve Celebrant's reflexive trigger

    // Bear untapped, Celebrant remained tapped, additional combat queued.
    expect(lookupObject(state.objects, bearOid)?.tapped).toBe(false);
    expect(lookupObject(state.objects, celebrantOid)?.tapped).toBe(true);
    expect(state.turn.additionalCombatPhases).toBe(1);

    // Finish Combat 1 -> must enter a SECOND beginCombat on the SAME turn!
    state = passBoth(state).state; // declareAttackers -> declareBlockers
    state = passBoth(state).state; // declareBlockers -> combatDamage (6 damage: 4+2)
    expect(state.players[1].life).toBe(14);
    state = passBoth(state).state; // combatDamage -> endCombat
    state = passBoth(state).state; // endCombat -> second beginCombat!
    expect(state.turn.number).toBe(startTurn);
    expect(state.turn.step).toBe('beginCombat');
    expect(state.turn.additionalCombatPhases).toBeUndefined();

    // Untap Combat Celebrant with Vizier of Tumbling Sands before Combat 2 attackers!
    state = apply(state, {
      type: 'activateAbility',
      player: 0,
      oid: vizierOid,
      abilityIndex: 0,
      targets: [{ kind: 'permanent', oid: celebrantOid }],
      sacrifices: [],
    }).state;
    state = passBoth(state).state;
    expect(lookupObject(state.objects, celebrantOid)?.tapped).toBe(false);

    // Enter Combat 2 declareAttackers and attack with both Celebrant and Bear again.
    state = passBoth(state).state;
    expect(state.turn.step).toBe('declareAttackers');
    state = apply(state, {
      type: 'declareAttackers',
      player: 0,
      attackers: [
        { oid: celebrantOid, defender: 1 },
        { oid: bearOid, defender: 1 },
      ],
    }).state;

    // Must NOT ask exertChoice again (once-per-turn guard prevents infinite combat loops!).
    expect(pendingDecision(state)?.kind).toBe('priority');
    expect(state.turn.additionalCombatPhases).toBeUndefined();

    // Finish Combat 2 -> enters postcombatMain cleanly.
    state = passBoth(state).state; // declareAttackers -> declareBlockers
    state = passBoth(state).state; // declareBlockers -> combatDamage (6 more damage -> 8 life)
    expect(state.players[1].life).toBe(8);
    state = passBoth(state).state; // endCombat
    state = passBoth(state).state; // postcombatMain
    expect(state.turn.step).toBe('postcombatMain');
  });

  it('Magma Spray exiles target creature on death even if its 2 damage was prevented by Djeru Resolve', () => {
    const spray = magmaSpray();
    const resolveCard = djerusResolve();
    let state = scenario({
      active: 0,
      step: 'precombatMain',
      hands: [[spray, MURDER], [resolveCard]],
      battlefield: [
        { card: MOUNTAIN, controller: 0 },
        { card: MOUNTAIN, controller: 0 },
        {
          card: parseCard({
            id: 's1',
            name: 'Swamp',
            rarity: 'common',
            set: { code: 'TST', collectorNumber: 1 },
            kind: 'land',
            producesMana: ['B'],
            subtypes: ['Swamp'],
          }),
          controller: 0,
        },
        {
          card: parseCard({
            id: 's2',
            name: 'Swamp',
            rarity: 'common',
            set: { code: 'TST', collectorNumber: 2 },
            kind: 'land',
            producesMana: ['B'],
            subtypes: ['Swamp'],
          }),
          controller: 0,
        },
        { card: PLAINS, controller: 1 },
        { card: BEAR, controller: 1, tapped: true },
      ],
    }).state;
    const bearOid = oidOf(state, 'Bear');

    // Cast Magma Spray targeting Bear.
    state = apply(state, {
      type: 'castSpell',
      player: 0,
      oid: handOidOf(state, 0, 'Magma Spray'),
      targets: [{ kind: 'permanent', oid: bearOid }],
    }).state;
    state = apply(state, { type: 'passPriority', player: 0 }).state;

    // Opponent responds with Djeru's Resolve: untaps Bear and prevents all damage to it this turn!
    state = apply(state, {
      type: 'castSpell',
      player: 1,
      oid: handOidOf(state, 1, "Djeru's Resolve"),
      targets: [{ kind: 'permanent', oid: bearOid }, null],
    }).state;
    state = passBoth(state).state; // resolve Djeru's Resolve
    expect(lookupObject(state.objects, bearOid)?.tapped).toBe(false);

    state = passBoth(state).state; // resolve Magma Spray (damage prevented, but replacement still set!)
    expect(lookupObject(state.objects, bearOid)?.zone).toBe('battlefield');
    expect(lookupObject(state.objects, bearOid)?.damage).toBe(0);

    // Now destroy Bear later the same turn with Murder -> must be EXILED instead of dying!
    state = apply(state, {
      type: 'castSpell',
      player: 0,
      oid: handOidOf(state, 0, 'Murder'),
      targets: [{ kind: 'permanent', oid: bearOid }],
    }).state;
    state = passBoth(state).state;

    expect(lookupObject(state.objects, bearOid)?.zone).toBe('exile');
    expect(state.players[1].graveyard).not.toContain(bearOid);
  });

  it('Vizier of Tumbling Sands cycling trigger resolves before drawing a card', () => {
    const vizier = vizierOfTumblingSands();
    const island1 = parseCard({
      id: 'isl-1',
      name: 'Island',
      rarity: 'common',
      set: { code: 'AKH', collectorNumber: 251 },
      kind: 'land',
      producesMana: ['U'],
      subtypes: ['Island'],
    });
    const island2 = parseCard({
      id: 'isl-2',
      name: 'Island',
      rarity: 'common',
      set: { code: 'AKH', collectorNumber: 252 },
      kind: 'land',
      producesMana: ['U'],
      subtypes: ['Island'],
    });
    let state = scenario({
      active: 0,
      step: 'precombatMain',
      hands: [[vizier], []],
      libraries: [[BEAR], []],
      battlefield: [
        { card: island1, controller: 0 },
        { card: island2, controller: 0 },
        { card: FOREST, controller: 0, tapped: true },
      ],
    }).state;
    const vizierOid = handOidOf(state, 0, 'Vizier of Tumbling Sands');
    const forestOid = oidOf(state, 'Forest');

    // Activate Cycling {1}{U}.
    state = apply(state, {
      type: 'activateAbility',
      player: 0,
      oid: vizierOid,
      abilityIndex: 1,
      targets: [null],
      sacrifices: [],
    }).state;

    // Stack has 2 abilities: cycling draw (bottom) and selfIsCycled untap trigger (top)!
    expect(state.stack).toHaveLength(2);
    const targetDecision = pendingDecision(state);
    expect(targetDecision?.kind).toBe('triggerTargets');

    // Aim the cycling trigger at the tapped Forest.
    state = apply(state, {
      type: 'chooseTriggerTargets',
      player: 0,
      oid: state.stack[1]!.oid,
      targets: [{ kind: 'permanent', oid: forestOid }],
    }).state;

    // Resolve top (cycling trigger) -> Forest untaps BEFORE drawing a card!
    state = passBoth(state).state;
    expect(lookupObject(state.objects, forestOid)?.tapped).toBe(false);
    expect(state.players[0].hand).toHaveLength(0);

    // Resolve bottom (cycling draw) -> draws Bear!
    state = passBoth(state).state;
    expect(state.players[0].hand).toHaveLength(1);
    expect(lookupObject(state.objects, vizierOid)?.zone).toBe('graveyard');
  });

  it('Hour of Promise creates two 2/2 Zombies only when controller controls three or more Deserts', () => {
    const hour = hourOfPromise();
    const d1 = desertLand('d1', 'Desert One');
    const d2 = desertLand('d2', 'Desert Two');
    const d3 = desertLand('d3', 'Desert Three');

    let state = scenario({
      active: 0,
      step: 'precombatMain',
      hands: [[hour], []],
      libraries: [[d2, d3], []],
      battlefield: [
        { card: FOREST, controller: 0 },
        { card: FOREST, controller: 0 },
        { card: FOREST, controller: 0 },
        { card: FOREST, controller: 0 },
        { card: d1, controller: 0 },
      ],
    }).state;

    state = apply(state, {
      type: 'castSpell',
      player: 0,
      oid: handOidOf(state, 0, 'Hour of Promise'),
      targets: [null, null],
    }).state;
    state = passBoth(state).state;

    // Pick both Deserts from library.
    for (let pick = 0; pick < 2; pick += 1) {
      const dec = pendingDecision(state);
      expect(dec?.kind).toBe('searchLibrary');
      const pickOpt = dec!.options.find((opt) => opt.type === 'searchLibrary' && opt.found !== null);
      expect(pickOpt).toBeDefined();
      state = apply(state, pickOpt!).state;
    }

    // 3 Deserts on battlefield -> 2 Zombie tokens created!
    const zombies = state.battlefield.filter(
      (oid) => lookupObject(state.objects, oid)?.card.name === 'Zombie',
    );
    expect(zombies).toHaveLength(2);

    // Now test with fewer than 3 Deserts -> 0 Zombies created!
    let noDesertState = scenario({
      active: 0,
      step: 'precombatMain',
      hands: [[hour], []],
      libraries: [[FOREST, PLAINS], []],
      battlefield: [
        { card: FOREST, controller: 0 },
        { card: FOREST, controller: 0 },
        { card: FOREST, controller: 0 },
        { card: FOREST, controller: 0 },
        { card: FOREST, controller: 0 },
      ],
    }).state;
    noDesertState = apply(noDesertState, {
      type: 'castSpell',
      player: 0,
      oid: handOidOf(noDesertState, 0, 'Hour of Promise'),
      targets: [null, null],
    }).state;
    noDesertState = passBoth(noDesertState).state;
    for (let pick = 0; pick < 2; pick += 1) {
      const dec = pendingDecision(noDesertState);
      const pickOpt = dec!.options.find((opt) => opt.type === 'searchLibrary' && opt.found !== null);
      noDesertState = apply(noDesertState, pickOpt!).state;
    }
    const noZombies = noDesertState.battlefield.filter(
      (oid) => lookupObject(noDesertState.objects, oid)?.card.name === 'Zombie',
    );
    expect(noZombies).toHaveLength(0);
  });

  it('Sifter Wurm scries 3, reveals top card, and gains life equal to that card mana value', () => {
    const wurm = sifterWurm();
    let state = scenario({
      active: 0,
      step: 'precombatMain',
      hands: [[wurm], []],
      libraries: [[PLAINS, FIVE_DROP, FOREST], []],
      battlefield: Array.from({ length: 7 }, () => ({ card: FOREST, controller: 0 as const })),
    }).state;

    state = apply(state, {
      type: 'castSpell',
      player: 0,
      oid: handOidOf(state, 0, 'Sifter Wurm'),
      targets: [],
    }).state;
    state = passBoth(state).state; // Wurm enters -> ETB trigger on stack
    state = passBoth(state).state; // ETB resolves -> scry 3 decision

    const scryDec = pendingDecision(state);
    expect(scryDec?.kind).toBe('scry');
    const fiveDropOid =
      scryDec!.kind === 'scry'
        ? scryDec.cards.find((oid) => lookupObject(state.objects, oid)?.card.name === 'Five Drop')!
        : '';
    const others = scryDec!.kind === 'scry' ? scryDec.cards.filter((oid) => oid !== fiveDropOid) : [];

    // Put Five Drop on top, others on bottom -> reveals Five Drop (MV 5) -> gain 5 life!
    state = apply(state, {
      type: 'scry',
      player: 0,
      top: [fiveDropOid],
      bottom: others,
    }).state;
    expect(state.players[0].life).toBe(25);
  });

  it('Naga Vitalist produces any mana type a controlled land could produce, and opposing Exotic Orchards do not loop', () => {
    const vitalist = nagaVitalist();
    const orchard = exoticOrchard();
    const desert = desertLand();
    const state = scenario({
      active: 0,
      step: 'precombatMain',
      battlefield: [
        { card: vitalist, controller: 0 },
        { card: FOREST, controller: 0 },
        { card: desert, controller: 0 },
        { card: orchard, controller: 0 },
        { card: orchard, controller: 1 },
        { card: PLAINS, controller: 1 },
      ],
    }).state;
    const vitalistOid = oidOf(state, 'Naga Vitalist');
    const orchardOids = state.battlefield.filter(
      (oid) => lookupObject(state.objects, oid)?.card.name === 'Exotic Orchard',
    );
    const p0Orchard = orchardOids.find((oid) => lookupObject(state.objects, oid)?.controller === 0)!;
    const p1Orchard = orchardOids.find((oid) => lookupObject(state.objects, oid)?.controller === 1)!;

    // Naga Vitalist sees Forest ({G}), Desert ({C}), and p0's Exotic Orchard (which sees p1's Plains -> {W})!
    expect(manaSourceColorsOf(state, vitalistOid)).toEqual(['W', 'G', 'C']);
    // Exotic Orchard excludes colorless {C}, sees opponent's Plains -> {W} and does not infinite-loop!
    expect(manaSourceColorsOf(state, p0Orchard)).toEqual(['W', 'G']);
    expect(manaSourceColorsOf(state, p1Orchard)).toEqual(['W', 'G']);

    // Verify Naga Vitalist can actually tap for {C} via legalActions.
    const tapColorless = legalActions(state).find(
      (action) => action.type === 'activateManaAbility' && action.oid === vitalistOid && action.color === 'C',
    );
    expect(tapColorless).toBeDefined();
    const afterTap = apply(state, tapColorless!).state;
    expect(afterTap.players[0].pool.C).toBe(1);
  });

  it('Honored Crop-Captain buffs only other attacking creatures', () => {
    const captain = honoredCropCaptain();
    let state = scenario({
      active: 0,
      step: 'declareAttackers',
      battlefield: [
        { card: captain, controller: 0 },
        { card: BEAR, controller: 0 },
        { card: creature('Stayback', 2, 2, { cost: { generic: 2 } }), controller: 0 },
      ],
    }).state;
    const captainOid = oidOf(state, 'Honored Crop-Captain');
    const bearOid = oidOf(state, 'Bear');
    const staybackOid = oidOf(state, 'Stayback');

    state = apply(state, {
      type: 'declareAttackers',
      player: 0,
      attackers: [
        { oid: captainOid, defender: 1 },
        { oid: bearOid, defender: 1 },
      ],
    }).state;
    state = passBoth(state).state;

    expect(powerOf(state, bearOid)).toBe(3);
    expect(toughnessOf(state, bearOid)).toBe(2);
    expect(powerOf(state, captainOid)).toBe(3);
    expect(powerOf(state, staybackOid)).toBe(2);
    expect(renderOracleText(captain)).toBe(
      'Whenever this creature attacks, other attacking creatures get +1/+0 until end of turn.',
    );
  });
});
