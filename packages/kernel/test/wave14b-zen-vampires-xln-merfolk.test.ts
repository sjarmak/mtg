import { mana, parseCard, renderOracleText, type Card } from '@mtg/dsl';
import {
  canBlock,
  counterCount,
  hasKeyword,
  hasKeywordAbility,
  legalActions,
  lookupObject,
  pendingDecision,
  placeCounters,
  powerOf,
  scenario,
  toughnessOf,
  type Action,
  type ReduceResult,
} from '@mtg/kernel';
import { describe, expect, it } from 'vitest';
import { FOREST, ISLAND, MOUNTAIN, SWAMP, creature, instant } from './cards';
import { apply, handOidOf, oidOf } from './helpers';

function bloodghast(): Card {
  return parseCard({
    id: 'zen-83-bloodghast',
    name: 'Bloodghast',
    rarity: 'rare',
    set: { code: 'ZEN', collectorNumber: 83 },
    colors: ['B'],
    kind: 'creature',
    subtypes: ['Vampire', 'Spirit'],
    manaCost: mana({ B: 2 }),
    power: 2,
    toughness: 1,
    abilities: [
      {
        kind: 'static',
        scope: 'self',
        subtype: null,
        printedSubjectReference: 'thisCreature',
        modification: { kind: 'cantBlock' },
      },
      {
        kind: 'static',
        scope: 'self',
        subtype: null,
        printedSubjectReference: 'thisCreature',
        enabledWhile: { kind: 'opponentLifeAtMost', atMost: 10 },
        modification: { kind: 'grantKeyword', keyword: 'haste' },
      },
      {
        kind: 'triggered',
        condition: 'controlledLandEnters',
        triggerZone: 'graveyard',
        optional: true,
        effects: [{ kind: 'returnSourceFromGraveyard', destination: 'battlefield' }],
      },
    ],
  });
}

function guulDrazVampire(): Card {
  return parseCard({
    id: 'zen-93-guul-draz-vampire',
    name: 'Guul Draz Vampire',
    rarity: 'common',
    set: { code: 'ZEN', collectorNumber: 93 },
    colors: ['B'],
    kind: 'creature',
    subtypes: ['Vampire', 'Rogue'],
    manaCost: mana({ B: 1 }),
    power: 1,
    toughness: 1,
    abilities: [
      {
        kind: 'static',
        scope: 'self',
        subtype: null,
        printedSubjectReference: 'thisCreature',
        enabledWhile: { kind: 'opponentLifeAtMost', atMost: 10 },
        printedStaticRunLength: 2,
        printedConditionalStaticRun: true,
        modification: { kind: 'statBonus', power: 2, toughness: 1 },
      },
      {
        kind: 'static',
        scope: 'self',
        subtype: null,
        printedSubjectReference: 'thisCreature',
        enabledWhile: { kind: 'opponentLifeAtMost', atMost: 10 },
        printedReminder: true,
        modification: { kind: 'grantKeyword', keyword: 'intimidate' },
      },
    ],
  });
}

function vampireLacerator(): Card {
  return parseCard({
    id: 'zen-114-vampire-lacerator',
    name: 'Vampire Lacerator',
    rarity: 'common',
    set: { code: 'ZEN', collectorNumber: 114 },
    colors: ['B'],
    kind: 'creature',
    subtypes: ['Vampire', 'Warrior'],
    manaCost: mana({ B: 1 }),
    power: 2,
    toughness: 2,
    abilities: [
      {
        kind: 'triggered',
        condition: 'beginningOfYourUpkeep',
        effects: [
          {
            kind: 'loseLife',
            amount: 1,
            target: { kind: 'noTarget' },
            unless: { condition: { kind: 'opponentLifeAtMost', atMost: 10 } },
          },
        ],
      },
    ],
  });
}

function feastOfBlood(): Card {
  return parseCard({
    id: 'zen-88-feast-of-blood',
    name: 'Feast of Blood',
    rarity: 'uncommon',
    set: { code: 'ZEN', collectorNumber: 88 },
    colors: ['B'],
    kind: 'sorcery',
    manaCost: mana({ generic: 1, B: 1 }),
    castingRestriction: {
      kind: 'onlyIf',
      condition: { kind: 'controlsSubtype', subtype: 'Vampire', atLeast: 2 },
    },
    effects: [
      { kind: 'destroyPermanent', target: { kind: 'targetCreature' } },
      { kind: 'gainLife', amount: 4, target: { kind: 'noTarget' } },
    ],
  });
}

function vampireHexmage(): Card {
  return parseCard({
    id: 'zen-113-vampire-hexmage',
    name: 'Vampire Hexmage',
    rarity: 'uncommon',
    set: { code: 'ZEN', collectorNumber: 113 },
    colors: ['B'],
    kind: 'creature',
    subtypes: ['Vampire', 'Shaman'],
    manaCost: mana({ B: 2 }),
    power: 2,
    toughness: 1,
    keywords: ['firstStrike'],
    abilities: [
      {
        kind: 'activated',
        cost: { mana: mana(), tapSelf: false, sacrificeSelf: true },
        printedSourceReference: 'thisCreature',
        effects: [{ kind: 'removeAllCounters', target: { kind: 'targetPermanent' } }],
      },
    ],
  });
}

function jacePlaneswalker(): Card {
  return parseCard({
    id: 'm11-58-jace-beleren',
    name: 'Jace Beleren',
    rarity: 'mythic',
    set: { code: 'M11', collectorNumber: 58 },
    colors: ['U'],
    kind: 'planeswalker',
    supertypes: ['legendary'],
    subtypes: ['Jace'],
    manaCost: mana({ generic: 1, U: 2 }),
    startingLoyalty: 3,
    abilities: [
      {
        kind: 'activated',
        loyaltyCost: -1,
        cost: { mana: mana(), tapSelf: false, sacrificeSelf: false },
        effects: [{ kind: 'drawCards', count: 1, target: { kind: 'noTarget' } }],
      },
    ],
  });
}

function heraldOfSecretStreams(): Card {
  return parseCard({
    id: 'xln-59-herald-of-secret-streams',
    name: 'Herald of Secret Streams',
    rarity: 'rare',
    set: { code: 'XLN', collectorNumber: 59 },
    colors: ['U'],
    kind: 'creature',
    subtypes: ['Merfolk', 'Warrior'],
    manaCost: mana({ generic: 3, U: 1 }),
    power: 2,
    toughness: 3,
    abilities: [
      {
        kind: 'static',
        scope: 'creaturesYouControl',
        subtype: null,
        filter: { plusOneCounter: true },
        modification: { kind: 'cantBeBlocked' },
      },
    ],
  });
}

function perilousVoyage(): Card {
  return parseCard({
    id: 'xln-67-perilous-voyage',
    name: 'Perilous Voyage',
    rarity: 'uncommon',
    set: { code: 'XLN', collectorNumber: 67 },
    colors: ['U'],
    kind: 'instant',
    manaCost: mana({ generic: 1, U: 1 }),
    effects: [
      { kind: 'returnToHand', target: { kind: 'targetNonlandPermanentYouDontControl' } },
      { kind: 'scry', count: 2, ifPriorTargetManaValueAtMost: 2 },
    ],
  });
}

function jadeGuardian(): Card {
  return parseCard({
    id: 'xln-194-jade-guardian',
    name: 'Jade Guardian',
    rarity: 'common',
    set: { code: 'XLN', collectorNumber: 194 },
    colors: ['G'],
    kind: 'creature',
    subtypes: ['Merfolk', 'Shaman'],
    manaCost: mana({ generic: 3, G: 1 }),
    power: 2,
    toughness: 2,
    keywordAbilities: [{ kind: 'hexproof' }],
    printedKeywordReminders: ['hexproof'],
    abilities: [
      {
        kind: 'triggered',
        condition: 'selfEnters',
        printedSourceReference: 'thisCreature',
        effects: [
          {
            kind: 'putCounters',
            counter: 'plusOnePlusOne',
            count: 1,
            target: { kind: 'targetPermanentYouControl', filter: { subtypes: ['Merfolk'] } },
          },
        ],
      },
    ],
  });
}

function riverHeraldsBoon(): Card {
  return parseCard({
    id: 'xln-204-river-heralds-boon',
    name: "River Heralds' Boon",
    rarity: 'common',
    set: { code: 'XLN', collectorNumber: 204 },
    colors: ['G'],
    kind: 'instant',
    manaCost: mana({ generic: 1, G: 1 }),
    effects: [
      { kind: 'putCounters', counter: 'plusOnePlusOne', count: 1, target: { kind: 'targetCreature' } },
      {
        kind: 'putCounters',
        counter: 'plusOnePlusOne',
        count: 1,
        target: { kind: 'targetPermanent', filter: { subtypes: ['Merfolk'] }, count: 1 },
        printedJoinedWithPrevious: true,
      },
    ],
  });
}

function vineshaperMystic(): Card {
  return parseCard({
    id: 'xln-214-vineshaper-mystic',
    name: 'Vineshaper Mystic',
    rarity: 'uncommon',
    set: { code: 'XLN', collectorNumber: 214 },
    colors: ['G'],
    kind: 'creature',
    subtypes: ['Merfolk', 'Shaman'],
    manaCost: mana({ generic: 2, G: 1 }),
    power: 1,
    toughness: 3,
    abilities: [
      {
        kind: 'triggered',
        condition: 'selfEnters',
        printedSourceReference: 'thisCreature',
        effects: [
          {
            kind: 'putCounters',
            counter: 'plusOnePlusOne',
            count: 1,
            target: { kind: 'targetPermanentYouControl', filter: { subtypes: ['Merfolk'] }, count: 2 },
          },
        ],
      },
    ],
  });
}

const DEFAULT_LIBS: readonly [readonly Card[], readonly Card[]] = [
  [SWAMP, SWAMP, SWAMP, SWAMP],
  [SWAMP, SWAMP, SWAMP, SWAMP],
];

function resolveAll(result: ReduceResult): ReduceResult {
  let current = result;
  for (let step = 0; step < 20; step += 1) {
    if (current.state.stack.length === 0) break;
    const decision = pendingDecision(current.state);
    if (decision === null || decision.kind !== 'priority') break;
    current = apply(current, { type: 'passPriority', player: decision.player });
  }
  return current;
}

describe('wave 14b ZEN Vampires & XLN Merfolk mechanics', () => {
  it('Bloodghast: grants haste only at opponent life <= 10, cannot block, and returns from graveyard on Landfall', () => {
    const ghast = bloodghast();
    expect(renderOracleText(ghast)).toBe(
      "This creature can't block.\nThis creature has haste as long as an opponent has 10 or less life.\nLandfall — Whenever a land you control enters, you may return this card from your graveyard to the battlefield.",
    );

    const highLife = scenario({
      active: 0,
      step: 'precombatMain',
      life: [20, 11],
      battlefield: [
        { card: ghast, controller: 0 },
        { card: creature('Grizzly Bears', 2, 2), controller: 1 },
      ],
      libraries: DEFAULT_LIBS,
    });
    const ghastOid = oidOf(highLife.state, 'Bloodghast');
    const bearOid = oidOf(highLife.state, 'Grizzly Bears');
    expect(hasKeyword(highLife.state, ghastOid, 'haste')).toBe(false);
    expect(canBlock(highLife.state, ghastOid, bearOid)).toBe(false);

    const lowLife = scenario({
      active: 0,
      step: 'precombatMain',
      life: [20, 10],
      battlefield: [{ card: ghast, controller: 0 }],
      libraries: DEFAULT_LIBS,
    });
    expect(hasKeyword(lowLife.state, oidOf(lowLife.state, 'Bloodghast'), 'haste')).toBe(true);

    // Landfall from graveyard: playing a land triggers optional return to battlefield.
    const gyGame = scenario({
      active: 0,
      step: 'precombatMain',
      life: [20, 10],
      hands: [[SWAMP], []],
      graveyards: [[ghast], []],
      libraries: DEFAULT_LIBS,
    });
    const swampOid = handOidOf(gyGame.state, 0, 'Swamp');
    let res = apply(gyGame, { type: 'playLand', player: 0, oid: swampOid });
    expect(res.state.stack).toHaveLength(1);
    res = apply(res, { type: 'passPriority', player: 0 });
    res = apply(res, { type: 'passPriority', player: 1 });
    const may = pendingDecision(res.state);
    expect(may?.kind).toBe('optionalTrigger');
    res = apply(res, {
      type: 'answerOptionalTrigger',
      player: 0,
      oid: res.state.stack[0]!.oid,
      accept: true,
    });
    const returnedOid = oidOf(res.state, 'Bloodghast');
    expect(lookupObject(res.state.objects, returnedOid)?.zone).toBe('battlefield');
    expect(hasKeyword(res.state, returnedOid, 'haste')).toBe(true);
  });

  it('Guul Draz Vampire: becomes 3/2 with intimidate when opponent has 10 or less life', () => {
    const vamp = guulDrazVampire();
    expect(renderOracleText(vamp)).toBe(
      "As long as an opponent has 10 or less life, this creature gets +2/+1 and has intimidate. (It can't be blocked except by artifact creatures and/or creatures that share a color with it.)",
    );

    const greenBlocker = creature('Runeclaw Bear', 2, 2, {
      cost: { generic: 1, G: 1 },
    });
    const blackBlocker = creature('Walking Corpse', 2, 2, {
      cost: { generic: 1, B: 1 },
    });
    const artifactBlocker = parseCard({
      id: 'tst-myr',
      name: 'Alpha Myr',
      rarity: 'common',
      set: { code: 'TST', collectorNumber: 1 },
      colors: [],
      kind: 'creature',
      artifact: true,
      subtypes: ['Myr'],
      manaCost: mana({ generic: 2 }),
      power: 2,
      toughness: 1,
    });

    const at11 = scenario({
      active: 0,
      step: 'precombatMain',
      life: [20, 11],
      battlefield: [
        { card: vamp, controller: 0 },
        { card: greenBlocker, controller: 1 },
        { card: blackBlocker, controller: 1 },
        { card: artifactBlocker, controller: 1 },
      ],
      libraries: DEFAULT_LIBS,
    });
    const vampAt11 = oidOf(at11.state, 'Guul Draz Vampire');
    expect(powerOf(at11.state, vampAt11)).toBe(1);
    expect(toughnessOf(at11.state, vampAt11)).toBe(1);
    expect(hasKeywordAbility(at11.state, vampAt11, 'intimidate')).toBe(false);
    expect(canBlock(at11.state, oidOf(at11.state, 'Runeclaw Bear'), vampAt11)).toBe(true);

    const at10 = scenario({
      active: 0,
      step: 'precombatMain',
      life: [20, 10],
      battlefield: [
        { card: vamp, controller: 0 },
        { card: greenBlocker, controller: 1 },
        { card: blackBlocker, controller: 1 },
        { card: artifactBlocker, controller: 1 },
      ],
      libraries: DEFAULT_LIBS,
    });
    const vampAt10 = oidOf(at10.state, 'Guul Draz Vampire');
    expect(powerOf(at10.state, vampAt10)).toBe(3);
    expect(toughnessOf(at10.state, vampAt10)).toBe(2);
    expect(hasKeywordAbility(at10.state, vampAt10, 'intimidate')).toBe(true);
    expect(canBlock(at10.state, oidOf(at10.state, 'Runeclaw Bear'), vampAt10)).toBe(false);
    expect(canBlock(at10.state, oidOf(at10.state, 'Walking Corpse'), vampAt10)).toBe(true);
    expect(canBlock(at10.state, oidOf(at10.state, 'Alpha Myr'), vampAt10)).toBe(true);
  });

  it('Vampire Lacerator: loses 1 life at upkeep when opponent has > 10 life, and 0 life when opponent drops to <= 10 in response', () => {
    const lac = vampireLacerator();
    expect(renderOracleText(lac)).toBe(
      'At the beginning of your upkeep, you lose 1 life unless an opponent has 10 or less life.',
    );

    const above10 = scenario({
      active: 1,
      step: 'end',
      life: [20, 11],
      battlefield: [{ card: lac, controller: 0 }],
      libraries: DEFAULT_LIBS,
    });
    // Pass out of player 1's end step into player 0's upkeep.
    let aRes = apply(above10, { type: 'passPriority', player: 1 });
    aRes = apply(aRes, { type: 'passPriority', player: 0 });
    expect(aRes.state.turn.step).toBe('upkeep');
    expect(aRes.state.stack).toHaveLength(1);
    const afterAbove = resolveAll(aRes);
    expect(afterAbove.state.players[0].life).toBe(19);

    const shock = instant('Shock', [{ kind: 'dealDamage', amount: 2, target: { kind: 'anyTarget' } }], {
      R: 1,
    });
    const responds = scenario({
      active: 1,
      step: 'end',
      life: [20, 12],
      battlefield: [
        { card: lac, controller: 0 },
        { card: MOUNTAIN, controller: 0 },
      ],
      hands: [[shock], []],
      libraries: DEFAULT_LIBS,
    });
    let rRes = apply(responds, { type: 'passPriority', player: 1 });
    rRes = apply(rRes, { type: 'passPriority', player: 0 });
    expect(rRes.state.turn.step).toBe('upkeep');
    expect(rRes.state.stack).toHaveLength(1);
    const shockOid = handOidOf(rRes.state, 0, 'Shock');
    let res = apply(rRes, {
      type: 'castSpell',
      player: 0,
      oid: shockOid,
      targets: [{ kind: 'player', player: 1 }],
    });
    res = resolveAll(res);
    // Opponent dropped from 12 to 10 before Lacerator's trigger resolved, so player 0 loses 0 life.
    expect(res.state.players[1].life).toBe(10);
    expect(res.state.players[0].life).toBe(20);
  });

  it('Feast of Blood: requires controlling two or more Vampires to cast, destroys creature and gains 4 life', () => {
    const feast = feastOfBlood();
    expect(renderOracleText(feast)).toBe(
      'Cast this spell only if you control two or more Vampires.\nDestroy target creature. You gain 4 life.',
    );

    const targetBear = creature('Grizzly Bears', 2, 2);
    const oneVamp = scenario({
      active: 0,
      step: 'precombatMain',
      life: [15, 20],
      battlefield: [
        { card: SWAMP, controller: 0 },
        { card: SWAMP, controller: 0 },
        { card: vampireLacerator(), controller: 0 },
        { card: targetBear, controller: 1 },
      ],
      hands: [[feast], []],
      libraries: DEFAULT_LIBS,
    });
    const castOne = legalActions(oneVamp.state).filter((action) => action.type === 'castSpell');
    expect(castOne).toHaveLength(0);

    const twoVamps = scenario({
      active: 0,
      step: 'precombatMain',
      life: [15, 20],
      battlefield: [
        { card: SWAMP, controller: 0 },
        { card: SWAMP, controller: 0 },
        { card: vampireLacerator(), controller: 0 },
        { card: guulDrazVampire(), controller: 0 },
        { card: targetBear, controller: 1 },
      ],
      hands: [[feast], []],
      libraries: DEFAULT_LIBS,
    });
    const feastOid = handOidOf(twoVamps.state, 0, 'Feast of Blood');
    const bearOid = oidOf(twoVamps.state, 'Grizzly Bears');
    const res = resolveAll(
      apply(twoVamps, {
        type: 'castSpell',
        player: 0,
        oid: feastOid,
        targets: [{ kind: 'permanent', oid: bearOid }, null],
      }),
    );
    expect(lookupObject(res.state.objects, bearOid)?.zone).toBe('graveyard');
    expect(res.state.players[0].life).toBe(19);
  });

  it('Vampire Hexmage: sacrifices itself to remove all counters from a planeswalker (killing it to SBA) or a multi-counter permanent', () => {
    const hexmage = vampireHexmage();
    expect(renderOracleText(hexmage)).toBe(
      'First strike\nSacrifice this creature: Remove all counters from target permanent.',
    );

    const pwGame = scenario({
      active: 0,
      step: 'precombatMain',
      battlefield: [
        { card: hexmage, controller: 0 },
        { card: jacePlaneswalker(), controller: 1 },
      ],
      libraries: DEFAULT_LIBS,
    });
    const hexOid = oidOf(pwGame.state, 'Vampire Hexmage');
    const jaceOid = oidOf(pwGame.state, 'Jace Beleren');
    expect(counterCount(lookupObject(pwGame.state.objects, jaceOid)!.counters, 'loyalty')).toBe(3);

    const afterPw = resolveAll(
      apply(pwGame, {
        type: 'activateAbility',
        player: 0,
        oid: hexOid,
        abilityIndex: 0,
        targets: [{ kind: 'permanent', oid: jaceOid }],
        sacrifices: [],
      }),
    );
    expect(lookupObject(afterPw.state.objects, hexOid)?.zone).toBe('graveyard');
    expect(lookupObject(afterPw.state.objects, jaceOid)?.zone).toBe('graveyard');

    // Also removes multiple counter kinds simultaneously (e.g. +1/+1 and charge).
    const multiGame = scenario({
      active: 0,
      step: 'precombatMain',
      battlefield: [
        { card: hexmage, controller: 0 },
        { card: creature('Grizzly Bears', 2, 2), controller: 1 },
      ],
      libraries: DEFAULT_LIBS,
    });
    const bearOid = oidOf(multiGame.state, 'Grizzly Bears');
    let seeded = placeCounters(multiGame, bearOid, 'plusOnePlusOne', 2);
    seeded = placeCounters(seeded, bearOid, 'charge', 3);
    expect(powerOf(seeded.state, bearOid)).toBe(4);
    const afterMulti = resolveAll(
      apply(seeded, {
        type: 'activateAbility',
        player: 0,
        oid: oidOf(seeded.state, 'Vampire Hexmage'),
        abilityIndex: 0,
        targets: [{ kind: 'permanent', oid: bearOid }],
        sacrifices: [],
      }),
    );
    const bearAfter = lookupObject(afterMulti.state.objects, bearOid)!;
    expect(counterCount(bearAfter.counters, 'plusOnePlusOne')).toBe(0);
    expect(counterCount(bearAfter.counters, 'charge')).toBe(0);
    expect(powerOf(afterMulti.state, bearOid)).toBe(2);
  });

  it('Herald of Secret Streams: makes only your creatures with +1/+1 counters unblockable', () => {
    const herald = heraldOfSecretStreams();
    expect(renderOracleText(herald)).toBe(
      "Creatures you control with +1/+1 counters on them can't be blocked.",
    );

    const bare = creature('Silvercoat Lion', 2, 2);
    const countered = creature('Merfolk Branchwalker', 2, 1, { subtypes: ['Merfolk', 'Scout'] });
    const blocker = creature('Grizzly Bears', 2, 2);
    const game = scenario({
      active: 0,
      step: 'precombatMain',
      battlefield: [
        { card: herald, controller: 0 },
        { card: bare, controller: 0 },
        { card: countered, controller: 0 },
        { card: blocker, controller: 1 },
      ],
      libraries: DEFAULT_LIBS,
    });
    const bareOid = oidOf(game.state, 'Silvercoat Lion');
    const counteredOid = oidOf(game.state, 'Merfolk Branchwalker');
    const blockerOid = oidOf(game.state, 'Grizzly Bears');
    const withCounter = placeCounters(game, counteredOid, 'plusOnePlusOne', 1);

    expect(canBlock(withCounter.state, blockerOid, bareOid)).toBe(true);
    expect(canBlock(withCounter.state, blockerOid, counteredOid)).toBe(false);
  });

  it('Perilous Voyage: bounces opponent nonland permanent and scries 2 only if its mana value was 2 or less', () => {
    const voyage = perilousVoyage();
    expect(renderOracleText(voyage)).toBe(
      "Return target nonland permanent you don't control to its owner's hand. If its mana value was 2 or less, scry 2.",
    );

    const cheap = creature('Grizzly Bears', 2, 2, { cost: { generic: 1, G: 1 } });
    const expensive = creature('Hill Giant', 3, 3, { cost: { generic: 3, R: 1 } });

    // MV 2 -> bounces and pauses for scry 2
    const cheapGame = scenario({
      active: 0,
      step: 'precombatMain',
      battlefield: [
        { card: ISLAND, controller: 0 },
        { card: ISLAND, controller: 0 },
        { card: cheap, controller: 1 },
      ],
      hands: [[voyage], []],
      libraries: [
        [FOREST, ISLAND, SWAMP],
        [SWAMP, SWAMP],
      ],
    });
    const cheapBearOid = oidOf(cheapGame.state, 'Grizzly Bears');
    const cheapRes = resolveAll(
      apply(cheapGame, {
        type: 'castSpell',
        player: 0,
        oid: handOidOf(cheapGame.state, 0, 'Perilous Voyage'),
        targets: [{ kind: 'permanent', oid: cheapBearOid }, null],
      }),
    );
    expect(lookupObject(cheapRes.state.objects, cheapBearOid)?.zone).toBe('hand');
    const scryDec = pendingDecision(cheapRes.state);
    expect(scryDec?.kind).toBe('scry');
    if (scryDec?.kind === 'scry') {
      expect(scryDec.cards).toHaveLength(2);
    }

    // MV 4 -> bounces and does NOT scry
    const expGame = scenario({
      active: 0,
      step: 'precombatMain',
      battlefield: [
        { card: ISLAND, controller: 0 },
        { card: ISLAND, controller: 0 },
        { card: expensive, controller: 1 },
      ],
      hands: [[voyage], []],
      libraries: [
        [FOREST, ISLAND, SWAMP],
        [SWAMP, SWAMP],
      ],
    });
    const giantOid = oidOf(expGame.state, 'Hill Giant');
    const expRes = resolveAll(
      apply(expGame, {
        type: 'castSpell',
        player: 0,
        oid: handOidOf(expGame.state, 0, 'Perilous Voyage'),
        targets: [{ kind: 'permanent', oid: giantOid }, null],
      }),
    );
    expect(lookupObject(expRes.state.objects, giantOid)?.zone).toBe('hand');
    expect(pendingDecision(expRes.state)?.kind).toBe('priority');
  });

  it("Jade Guardian, River Heralds' Boon, and Vineshaper Mystic: subtype targeting, two-slot counters, and plural Merfolk ETB", () => {
    const guardian = jadeGuardian();
    const boon = riverHeraldsBoon();
    const mystic = vineshaperMystic();
    expect(renderOracleText(guardian)).toBe(
      "Hexproof (This creature can't be the target of spells or abilities your opponents control.)\nWhen this creature enters, put a +1/+1 counter on target Merfolk you control.",
    );
    expect(renderOracleText(boon)).toBe(
      'Put a +1/+1 counter on target creature and a +1/+1 counter on up to one target Merfolk.',
    );
    expect(renderOracleText(mystic)).toBe(
      'When this creature enters, put a +1/+1 counter on each of up to two target Merfolk you control.',
    );

    const merfolkA = creature('Kumena Speaker', 1, 1, { subtypes: ['Merfolk', 'Shaman'] });
    const bear = creature('Grizzly Bears', 2, 2, { subtypes: ['Bear'] });

    // River Heralds' Boon can stack both +1/+1 counters on the same Merfolk creature!
    const boonGame = scenario({
      active: 0,
      step: 'precombatMain',
      battlefield: [
        { card: FOREST, controller: 0 },
        { card: FOREST, controller: 0 },
        { card: merfolkA, controller: 0 },
        { card: bear, controller: 0 },
      ],
      hands: [[boon], []],
      libraries: DEFAULT_LIBS,
    });
    const merfolkOid = oidOf(boonGame.state, 'Kumena Speaker');
    const boonOid = handOidOf(boonGame.state, 0, "River Heralds' Boon");
    let res = apply(boonGame, {
      type: 'beginCastSpell',
      player: 0,
      oid: boonOid,
      targets: [{ kind: 'permanent', oid: merfolkOid }, null],
    });
    const pluralDec = pendingDecision(res.state);
    expect(pluralDec?.kind).toBe('pluralTargets');
    res = apply(res, {
      type: 'choosePluralTarget',
      player: 0,
      oid: boonOid,
      target: { kind: 'permanent', oid: merfolkOid },
    });
    res = resolveAll(res);
    expect(counterCount(lookupObject(res.state.objects, merfolkOid)!.counters, 'plusOnePlusOne')).toBe(2);

    // Vineshaper Mystic ETB puts a +1/+1 counter on up to two Merfolk you control (and cannot target Bear).
    const mysticGame = scenario({
      active: 0,
      step: 'precombatMain',
      battlefield: [
        { card: FOREST, controller: 0 },
        { card: FOREST, controller: 0 },
        { card: FOREST, controller: 0 },
        { card: merfolkA, controller: 0 },
        { card: bear, controller: 0 },
      ],
      hands: [[mystic], []],
      libraries: DEFAULT_LIBS,
    });
    const mysticHandOid = handOidOf(mysticGame.state, 0, 'Vineshaper Mystic');
    let mRes = apply(mysticGame, { type: 'castSpell', player: 0, oid: mysticHandOid, targets: [] });
    mRes = apply(mRes, { type: 'passPriority', player: 0 });
    mRes = apply(mRes, { type: 'passPriority', player: 1 });
    const mysticBoardOid = oidOf(mRes.state, 'Vineshaper Mystic');
    const merfolkAOid = oidOf(mRes.state, 'Kumena Speaker');
    const bearOid = oidOf(mRes.state, 'Grizzly Bears');
    const initialTrigDec = pendingDecision(mRes.state);
    if (initialTrigDec?.kind === 'triggerTargets') {
      const beginAction = initialTrigDec.options[0]!;
      mRes = apply(mRes, beginAction);
    }
    const trigDec = pendingDecision(mRes.state);
    expect(trigDec?.kind).toBe('pluralTargets');
    const trigOid = trigDec?.kind === 'pluralTargets' ? trigDec.oid : mysticBoardOid;
    if (trigDec?.kind === 'pluralTargets') {
      const targetOids = trigDec.options
        .filter(
          (opt): opt is Extract<Action, { type: 'choosePluralTarget' }> => opt.type === 'choosePluralTarget',
        )
        .map((opt) => (opt.target?.kind === 'permanent' ? opt.target.oid : null));
      expect(targetOids).toContain(merfolkAOid);
      expect(targetOids).toContain(mysticBoardOid);
      expect(targetOids).not.toContain(bearOid);
    }
    mRes = apply(mRes, {
      type: 'choosePluralTarget',
      player: 0,
      oid: trigOid,
      target: { kind: 'permanent', oid: merfolkAOid },
    });
    mRes = apply(mRes, {
      type: 'choosePluralTarget',
      player: 0,
      oid: trigOid,
      target: { kind: 'permanent', oid: mysticBoardOid },
    });
    mRes = resolveAll(mRes);
    expect(counterCount(lookupObject(mRes.state.objects, merfolkAOid)!.counters, 'plusOnePlusOne')).toBe(1);
    expect(counterCount(lookupObject(mRes.state.objects, mysticBoardOid)!.counters, 'plusOnePlusOne')).toBe(
      1,
    );
    expect(counterCount(lookupObject(mRes.state.objects, bearOid)!.counters, 'plusOnePlusOne')).toBe(0);
  });
});
