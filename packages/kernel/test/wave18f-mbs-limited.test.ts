import { parseCard, type Card } from '@mtg/dsl';
import {
  abilitiesOf,
  blockerCapacity,
  counterCount,
  hasCardType,
  legalActions,
  lookupObject,
  pendingDecision,
  placeCounters,
  powerOf,
  scenario,
  toughnessOf,
  type GameState,
  type ObjectId,
  type ReduceResult,
} from '@mtg/kernel';
import { describe, expect, it } from 'vitest';
import { cleanupDiscardCount } from '../src/player-rules';
import { artifact, creature, FOREST, ISLAND, lands, MOUNTAIN, PLAINS, sorcery, SWAMP } from './cards';
import { apply, oidOf } from './helpers';

function bfLands(card: Card, count: number, controller: 0 | 1) {
  return lands(card, count).map((c) => ({ card: c, controller }));
}

function counterOn(state: GameState, oid: ObjectId, kind: 'plusOnePlusOne' | 'minusOneMinusOne'): number {
  return counterCount(lookupObject(state.objects, oid)!.counters, kind);
}

function passStack(start: ReduceResult): ReduceResult {
  let current = start;
  let guard = 0;
  while (current.state.stack.length > 0 && current.state.result === null && guard++ < 40) {
    const dec = pendingDecision(current.state);
    if (dec === null || dec.kind !== 'priority') break;
    current = apply(current, { type: 'passPriority', player: dec.player });
  }
  return current;
}

function melirasKeepers(): Card {
  return parseCard({
    id: 'mbs-83-meliras-keepers',
    name: "Melira's Keepers",
    rarity: 'uncommon',
    set: { code: 'MBS', collectorNumber: 83 },
    kind: 'creature',
    manaCost: { generic: 4, G: 1 },
    colors: ['G'],
    subtypes: ['Human', 'Warrior'],
    power: 4,
    toughness: 4,
    abilities: [
      {
        kind: 'static',
        scope: 'self',
        subtype: null,
        printedSubjectReference: 'thisCreature',
        modification: { kind: 'cantHaveCounters' },
      },
    ],
  });
}

function phyrexianHydra(): Card {
  return parseCard({
    id: 'mbs-85-phyrexian-hydra',
    name: 'Phyrexian Hydra',
    rarity: 'rare',
    set: { code: 'MBS', collectorNumber: 85 },
    kind: 'creature',
    manaCost: { generic: 3, G: 2 },
    colors: ['G'],
    subtypes: ['Phyrexian', 'Hydra'],
    power: 7,
    toughness: 7,
    keywordAbilities: [{ kind: 'infect' }],
    abilities: [
      {
        kind: 'static',
        scope: 'self',
        subtype: null,
        printedSubjectReference: 'thisCreature',
        modification: { kind: 'preventDamagePutMinusOneCounters' },
      },
    ],
  });
}

function blightsteelColossus(): Card {
  return parseCard({
    id: 'mbs-99-blightsteel-colossus',
    name: 'Blightsteel Colossus',
    rarity: 'mythic',
    set: { code: 'MBS', collectorNumber: 99 },
    kind: 'creature',
    manaCost: { generic: 12 },
    colors: [],
    artifact: true,
    subtypes: ['Phyrexian', 'Golem'],
    power: 11,
    toughness: 11,
    keywords: ['trample'],
    keywordAbilities: [{ kind: 'infect' }, { kind: 'indestructible' }],
    replaceGraveyardFromAnywhereWithRevealAndShuffle: true,
  });
}

function kembasLegion(): Card {
  return parseCard({
    id: 'mbs-9-kembas-legion',
    name: "Kemba's Legion",
    rarity: 'uncommon',
    set: { code: 'MBS', collectorNumber: 9 },
    kind: 'creature',
    manaCost: { generic: 5, W: 2 },
    colors: ['W'],
    subtypes: ['Cat', 'Soldier'],
    power: 4,
    toughness: 6,
    keywords: ['vigilance'],
    abilities: [
      {
        kind: 'static',
        scope: 'self',
        subtype: null,
        printedSubjectReference: 'thisCreature',
        modification: { kind: 'canBlockAdditionalCreature', perEquipment: true },
      },
    ],
  });
}

function silverskinArmor(): Card {
  return parseCard({
    id: 'mbs-132-silverskin-armor',
    name: 'Silverskin Armor',
    rarity: 'uncommon',
    set: { code: 'MBS', collectorNumber: 132 },
    kind: 'artifact',
    manaCost: { generic: 2 },
    colors: [],
    subtypes: ['Equipment'],
    abilities: [
      {
        kind: 'activated',
        cost: { mana: { generic: 2 }, tapSelf: false, sacrificeSelf: false },
        effects: [],
        attach: {
          modifications: [
            { kind: 'statBonus', power: 1, toughness: 1 },
            { kind: 'addCardType', cardType: 'artifact' },
          ],
        },
      },
    ],
  });
}

function trainingDrone(): Card {
  return parseCard({
    id: 'mbs-142-training-drone',
    name: 'Training Drone',
    rarity: 'common',
    set: { code: 'MBS', collectorNumber: 142 },
    kind: 'creature',
    manaCost: { generic: 3 },
    colors: [],
    artifact: true,
    subtypes: ['Drone'],
    power: 4,
    toughness: 4,
    abilities: [
      {
        kind: 'static',
        scope: 'self',
        subtype: null,
        printedSubjectReference: 'thisCreature',
        enabledWhile: { kind: 'selfNotEquipped' },
        modification: { kind: 'cantAttackOrBlock' },
      },
    ],
  });
}

function phyrexianRevoker(): Card {
  return parseCard({
    id: 'mbs-122-phyrexian-revoker',
    name: 'Phyrexian Revoker',
    rarity: 'rare',
    set: { code: 'MBS', collectorNumber: 122 },
    kind: 'creature',
    manaCost: { generic: 2 },
    colors: [],
    artifact: true,
    subtypes: ['Phyrexian', 'Horror'],
    power: 2,
    toughness: 1,
    entryReplacement: { kind: 'chooseCardName', nonlandOnly: true },
    abilities: [{ kind: 'staticActivationRule', rule: 'chosenNameAbilitiesCantActivate' }],
  });
}

function manaRock(name: string): Card {
  return parseCard({
    id: `test-rock-${name.toLowerCase().replace(/[^a-z0-9]+/gu, '-')}`,
    name,
    rarity: 'common',
    set: { code: 'MBS', collectorNumber: 200 },
    kind: 'artifact',
    manaCost: { generic: 2 },
    colors: [],
    abilities: [
      {
        kind: 'activated',
        cost: { mana: {}, tapSelf: true, sacrificeSelf: false },
        effects: [{ kind: 'addMana', amount: 1, produces: ['C'] }],
      },
    ],
  });
}

describe('wave 18f MBS limited kernel mechanics', () => {
  it("Melira's Keepers refuses counters via cantHaveCounters", () => {
    const start = scenario({
      battlefield: [
        { card: melirasKeepers(), controller: 0 },
        ...bfLands(FOREST, 2, 0),
        ...bfLands(SWAMP, 2, 1),
      ],
    });
    const keepers = oidOf(start.state, "Melira's Keepers");
    const afterPlus = placeCounters({ state: start.state, events: [] }, keepers, 'plusOnePlusOne', 2);
    const afterMinus = placeCounters(afterPlus, keepers, 'minusOneMinusOne', 1);
    expect(counterOn(afterMinus.state, keepers, 'plusOnePlusOne')).toBe(0);
    expect(counterOn(afterMinus.state, keepers, 'minusOneMinusOne')).toBe(0);
  });

  it('Phyrexian Hydra prevents damage and places -1/-1 counters instead', () => {
    const bolt = parseCard({
      id: 'test-bolt',
      name: 'Shock Three',
      rarity: 'common',
      set: { code: 'MBS', collectorNumber: 201 },
      kind: 'instant',
      manaCost: { R: 1 },
      colors: ['R'],
      effects: [{ kind: 'dealDamage', amount: 3, target: { kind: 'targetCreature' } }],
    });
    const start = scenario({
      hands: [[bolt], []],
      battlefield: [{ card: phyrexianHydra(), controller: 1 }, ...bfLands(MOUNTAIN, 1, 0)],
    });
    const hydra = oidOf(start.state, 'Phyrexian Hydra');
    const mountain = oidOf(start.state, 'Mountain');
    const boltOid = start.state.players[0].hand[0]!;
    let current = apply(start, { type: 'activateManaAbility', player: 0, oid: mountain, color: 'R' });
    current = apply(current, {
      type: 'castSpell',
      player: 0,
      oid: boltOid,
      targets: [{ kind: 'permanent', oid: hydra }],
    });
    current = passStack(current);
    expect(counterOn(current.state, hydra, 'minusOneMinusOne')).toBe(3);
    expect(toughnessOf(current.state, hydra)).toBe(4);
    expect(lookupObject(current.state.objects, hydra)!.damage).toBe(0);
  });

  it('Blightsteel Colossus shuffles into owner library instead of going to graveyard', () => {
    const edict = sorcery(
      'Edict',
      [{ kind: 'sacrificePermanent', count: 1, target: { kind: 'targetPlayer' } }],
      { B: 1 },
    );
    const start = scenario({
      hands: [[edict], []],
      battlefield: [{ card: blightsteelColossus(), controller: 1 }, ...bfLands(SWAMP, 1, 0)],
    });
    const colossus = oidOf(start.state, 'Blightsteel Colossus');
    const swamp = oidOf(start.state, 'Swamp');
    const spell = start.state.players[0].hand[0]!;
    let current = apply(start, { type: 'activateManaAbility', player: 0, oid: swamp, color: 'B' });
    current = apply(current, {
      type: 'castSpell',
      player: 0,
      oid: spell,
      targets: [{ kind: 'player', player: 1 }],
    });
    current = passStack(current);
    expect(current.state.players[1].graveyard).not.toContain(colossus);
    expect(current.state.players[1].library).toContain(colossus);
  });

  it("Praetor's Counsel returns all graveyard cards and grants no maximum hand size for the rest of the game", () => {
    const counsel = parseCard({
      id: 'mbs-88-praetors-counsel',
      name: "Praetor's Counsel",
      rarity: 'mythic',
      set: { code: 'MBS', collectorNumber: 88 },
      kind: 'sorcery',
      manaCost: { generic: 5, G: 3 },
      colors: ['G'],
      effects: [
        { kind: 'returnAllFromYourGraveyardToHand' },
        { kind: 'exileThisSpell' },
        { kind: 'grantNoMaximumHandSizeForRestOfGame' },
      ],
    });
    const start = scenario({
      hands: [
        [
          counsel,
          ...Array.from({ length: 6 }, (_, i) => creature(`Bear ${String(i)}`, 2, 2, { cost: { G: 1 } })),
        ],
        [],
      ],
      graveyards: [[creature('Wolf', 2, 2, { cost: { G: 1 } }), artifact('Relic', { generic: 1 })], []],
      battlefield: [...bfLands(FOREST, 8, 0)],
    });
    let current = start;
    for (const land of current.state.battlefield) {
      current = apply(current, { type: 'activateManaAbility', player: 0, oid: land, color: 'G' });
    }
    const counselOid = current.state.players[0].hand[0]!;
    current = apply(current, { type: 'castSpell', player: 0, oid: counselOid, targets: [null, null, null] });
    current = passStack(current);
    expect(current.state.players[0].graveyard).toHaveLength(0);
    expect(current.state.players[0].hand).toHaveLength(8);
    expect(cleanupDiscardCount(current.state, 0)).toBe(0);
  });

  it("Kemba's Legion scales blockerCapacity by attached Equipment and Silverskin Armor adds artifact type", () => {
    const start = scenario({
      battlefield: [
        { card: kembasLegion(), controller: 0 },
        { card: silverskinArmor(), controller: 0 },
        { card: silverskinArmor(), controller: 0 },
        ...bfLands(PLAINS, 4, 0),
      ],
    });
    const legion = oidOf(start.state, "Kemba's Legion");
    expect(blockerCapacity(start.state, legion)).toBe(1);
    expect(hasCardType(start.state, legion, 'artifact')).toBe(false);

    const equipOids = start.state.battlefield.filter(
      (oid) => lookupObject(start.state.objects, oid)!.card.name === 'Silverskin Armor',
    );
    const plainOids = start.state.battlefield.filter(
      (oid) => lookupObject(start.state.objects, oid)!.card.name === 'Plains',
    );
    let current = start;
    for (const land of plainOids) {
      current = apply(current, { type: 'activateManaAbility', player: 0, oid: land, color: 'W' });
    }
    current = apply(current, {
      type: 'activateAbility',
      player: 0,
      oid: equipOids[0]!,
      abilityIndex: 0,
      targets: [{ kind: 'permanent', oid: legion }],
      sacrifices: [],
    });
    current = passStack(current);
    expect(blockerCapacity(current.state, legion)).toBe(2);
    expect(hasCardType(current.state, legion, 'artifact')).toBe(true);
    expect(powerOf(current.state, legion)).toBe(5);

    current = apply(current, {
      type: 'activateAbility',
      player: 0,
      oid: equipOids[1]!,
      abilityIndex: 0,
      targets: [{ kind: 'permanent', oid: legion }],
      sacrifices: [],
    });
    current = passStack(current);
    expect(blockerCapacity(current.state, legion)).toBe(3);
  });

  it('Training Drone cannot attack until equipped, then can be equipped cleanly', () => {
    const start = scenario({
      battlefield: [
        { card: trainingDrone(), controller: 0 },
        { card: silverskinArmor(), controller: 0 },
        ...bfLands(PLAINS, 2, 0),
      ],
      step: 'declareAttackers',
    });
    const drone = oidOf(start.state, 'Training Drone');
    const preActions = legalActions(start.state);
    expect(
      preActions.some(
        (action) => action.type === 'declareAttackers' && action.attackers.some((a) => a.oid === drone),
      ),
    ).toBe(false);

    const equipStart = scenario({
      battlefield: [
        { card: trainingDrone(), controller: 0 },
        { card: silverskinArmor(), controller: 0 },
        ...bfLands(PLAINS, 2, 0),
      ],
    });
    const drone2 = oidOf(equipStart.state, 'Training Drone');
    const armor = oidOf(equipStart.state, 'Silverskin Armor');
    const plains = equipStart.state.battlefield.filter(
      (oid) => lookupObject(equipStart.state.objects, oid)!.card.name === 'Plains',
    );
    let current = equipStart;
    for (const land of plains) {
      current = apply(current, { type: 'activateManaAbility', player: 0, oid: land, color: 'W' });
    }
    current = apply(current, {
      type: 'activateAbility',
      player: 0,
      oid: armor,
      abilityIndex: 0,
      targets: [{ kind: 'permanent', oid: drone2 }],
      sacrifices: [],
    });
    current = passStack(current);
    expect(lookupObject(current.state.objects, armor)?.attachedTo).toBe(drone2);
  });

  it('Phyrexian Revoker prohibits mana abilities of the chosen nonland card name', () => {
    const start = scenario({
      hands: [[phyrexianRevoker()], []],
      battlefield: [...bfLands(PLAINS, 2, 0), { card: manaRock('Prismatic Rock'), controller: 1 }],
    });
    const revokerHand = start.state.players[0].hand[0]!;
    const plains = start.state.battlefield.filter(
      (oid) => lookupObject(start.state.objects, oid)!.card.name === 'Plains',
    );
    let current = start;
    for (const land of plains) {
      current = apply(current, { type: 'activateManaAbility', player: 0, oid: land, color: 'W' });
    }
    current = apply(current, { type: 'castSpell', player: 0, oid: revokerHand, targets: [] });
    let guard = 0;
    while (guard++ < 10) {
      const dec = pendingDecision(current.state);
      if (dec?.kind === 'cardName') break;
      if (dec?.kind === 'priority') {
        current = apply(current, { type: 'passPriority', player: dec.player });
      }
    }
    expect(pendingDecision(current.state)?.kind).toBe('cardName');
    current = apply(current, { type: 'chooseCardName', player: 0, name: 'Prismatic Rock' });
    current = apply(current, { type: 'passPriority', player: 0 });
    const rock = oidOf(current.state, 'Prismatic Rock');
    const p1Actions = legalActions(current.state);
    expect(p1Actions.some((action) => action.type === 'activateManaAbility' && action.oid === rock)).toBe(
      false,
    );
  });

  it('Myr Welder gains activated abilities of imprinted artifact cards', () => {
    const myrWelder = parseCard({
      id: 'mbs-118-myr-welder',
      name: 'Myr Welder',
      rarity: 'rare',
      set: { code: 'MBS', collectorNumber: 118 },
      kind: 'creature',
      manaCost: { generic: 3 },
      colors: [],
      artifact: true,
      subtypes: ['Myr'],
      power: 1,
      toughness: 4,
      abilities: [
        {
          kind: 'activated',
          printedAbilityWord: 'Imprint',
          cost: { mana: {}, tapSelf: true, sacrificeSelf: false },
          effects: [
            {
              kind: 'exileTarget',
              linkToSource: true,
              target: { kind: 'targetCardInAGraveyard', filter: { cardTypes: ['artifact'] } },
            },
          ],
        },
        {
          kind: 'static',
          scope: 'self',
          subtype: null,
          printedSubjectReference: 'thisCreature',
          modification: { kind: 'hasActivatedAbilitiesOfLinkedExile' },
        },
      ],
    });
    const start = scenario({
      battlefield: [{ card: myrWelder, controller: 0 }],
      graveyards: [[manaRock('Solar Coin')], []],
    });
    const welder = oidOf(start.state, 'Myr Welder');
    const coin = start.state.players[0].graveyard[0]!;
    expect(abilitiesOf(start.state, welder)).toHaveLength(2);

    let current = apply(start, {
      type: 'activateAbility',
      player: 0,
      oid: welder,
      abilityIndex: 0,
      targets: [{ kind: 'card', oid: coin }],
      sacrifices: [],
    });
    current = passStack(current);
    expect(lookupObject(current.state.objects, coin)?.zone).toBe('exile');
    expect(abilitiesOf(current.state, welder)).toHaveLength(3);
  });

  it('Phyrexian Rebirth destroys creatures and creates an X/X Phyrexian Horror artifact creature token', () => {
    const rebirth = parseCard({
      id: 'mbs-15-phyrexian-rebirth',
      name: 'Phyrexian Rebirth',
      rarity: 'rare',
      set: { code: 'MBS', collectorNumber: 15 },
      kind: 'sorcery',
      manaCost: { generic: 4, W: 2 },
      colors: ['W'],
      effects: [
        {
          kind: 'destroyPermanent',
          scope: 'allPermanents',
          scopeFilter: { cardTypes: ['creature'] },
          target: { kind: 'noTarget' },
        },
        {
          kind: 'createToken',
          count: 1,
          token: {
            name: 'Phyrexian Horror',
            power: 0,
            toughness: 0,
            creationPowerToughness: { kind: 'lastDestroyedCount' },
            colors: [],
            subtypes: ['Phyrexian', 'Horror'],
            artifact: true,
            keywords: [],
          },
        },
      ],
    });
    const start = scenario({
      hands: [[rebirth], []],
      battlefield: [
        { card: creature('Token A', 1, 1, {}), controller: 0 },
        { card: creature('Token B', 2, 2, {}), controller: 1 },
        { card: creature('Token C', 3, 3, {}), controller: 1 },
        ...bfLands(PLAINS, 6, 0),
      ],
    });
    let current = start;
    for (const oid of current.state.battlefield) {
      if (lookupObject(current.state.objects, oid)!.card.name === 'Plains') {
        current = apply(current, { type: 'activateManaAbility', player: 0, oid, color: 'W' });
      }
    }
    current = apply(current, {
      type: 'castSpell',
      player: 0,
      oid: current.state.players[0].hand[0]!,
      targets: [null, null],
    });
    current = passStack(current);
    const horror = oidOf(current.state, 'Phyrexian Horror');
    expect(powerOf(current.state, horror)).toBe(3);
    expect(toughnessOf(current.state, horror)).toBe(3);
    expect(hasCardType(current.state, horror, 'artifact')).toBe(true);
  });

  it('Tezzeret animateTargetArtifact and drain scale with controlled artifacts', () => {
    const animate = parseCard({
      id: 'test-tezz-anim',
      name: 'Tezz Animate',
      rarity: 'mythic',
      set: { code: 'MBS', collectorNumber: 202 },
      kind: 'sorcery',
      manaCost: { U: 1 },
      colors: ['U'],
      effects: [
        {
          kind: 'animateTargetArtifact',
          target: { kind: 'targetPermanent', filter: { cardTypes: ['artifact'] } },
          power: 5,
          toughness: 5,
        },
      ],
    });
    const drain = parseCard({
      id: 'test-tezz-drain',
      name: 'Tezz Drain',
      rarity: 'mythic',
      set: { code: 'MBS', collectorNumber: 203 },
      kind: 'sorcery',
      manaCost: { B: 1 },
      colors: ['B'],
      effects: [
        {
          kind: 'loseLife',
          amount: 0,
          amountFrom: 'twiceControlledArtifacts',
          target: { kind: 'targetPlayer' },
        },
        { kind: 'gainLife', amount: 0, amountFrom: 'twiceControlledArtifacts', target: { kind: 'noTarget' } },
      ],
    });
    const start = scenario({
      hands: [[animate, drain], []],
      battlefield: [
        { card: artifact('Bauble A', {}), controller: 0 },
        { card: artifact('Bauble B', {}), controller: 0 },
        ...bfLands(ISLAND, 1, 0),
        ...bfLands(SWAMP, 1, 0),
      ],
    });
    const bauble = oidOf(start.state, 'Bauble A');
    const island = oidOf(start.state, 'Island');
    const swamp = oidOf(start.state, 'Swamp');
    let current = apply(start, { type: 'activateManaAbility', player: 0, oid: island, color: 'U' });
    current = apply(current, {
      type: 'castSpell',
      player: 0,
      oid: current.state.players[0].hand[0]!,
      targets: [{ kind: 'permanent', oid: bauble }],
    });
    current = passStack(current);
    expect(hasCardType(current.state, bauble, 'creature')).toBe(true);
    expect(powerOf(current.state, bauble)).toBe(5);
    expect(toughnessOf(current.state, bauble)).toBe(5);

    current = apply(current, { type: 'activateManaAbility', player: 0, oid: swamp, color: 'B' });
    current = apply(current, {
      type: 'castSpell',
      player: 0,
      oid: current.state.players[0].hand[0]!,
      targets: [{ kind: 'player', player: 1 }, null],
    });
    current = passStack(current);
    expect(current.state.players[1].life).toBe(16);
    expect(current.state.players[0].life).toBe(24);
  });
});
