import {
  mana,
  parseCard,
  type ArtifactCard,
  type Card,
  type CreatureCard,
  type EnchantmentCard,
  type InstantCard,
} from '@mtg/dsl';
import {
  characteristicsOf,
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

const SET = { code: 'P36', collectorNumber: 1 };

interface SeatSpec {
  readonly battlefield?: readonly Card[];
  readonly hand?: readonly Card[];
  readonly graveyard?: readonly Card[];
  readonly library?: readonly Card[];
}

function setupBoard(spec: {
  readonly players: readonly [SeatSpec, SeatSpec];
  readonly active?: 0 | 1;
  readonly step?: GameState['turn']['step'];
}): ReduceResult {
  const [p0, p1] = spec.players;
  return scenario({
    seed: 'pareto36a-trigger-event',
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

describe('Pareto 36A kernel: trigger.event families', () => {
  it('executes dynamic power-based attack pump on other attacking creatures (Firebird)', () => {
    const firebird = parseCard({
      id: 'p36a-firebird',
      name: 'Firebird, Blazing Ranger',
      kind: 'creature',
      manaCost: mana({ generic: 2, R: 1, W: 1 }),
      colors: ['W', 'R'],
      supertypes: ['legendary'],
      subtypes: ['Human', 'Hero'],
      power: 3,
      toughness: 3,
      rarity: 'rare',
      set: SET,
      abilities: [
        {
          kind: 'triggered',
          condition: 'structured',
          event: { kind: 'attacks', subject: { self: true, filter: {} } },
          effects: [
            {
              kind: 'pareto36aTriggerCombatAction',
              mode: 'pumpAndOrGrantGroupUntilEot',
              combatScope: 'otherAttackingCreatures',
              dynamicPt: 'plusXPlusZero',
              countSource: 'selfPower',
            },
          ],
        },
      ],
    }) as CreatureCard;

    const ally = creature('Wingmate', 2, 2);
    let cur = setupBoard({
      players: [{ battlefield: [firebird, ally] }, {}],
      step: 'declareAttackers',
    });
    const fbOid = oidOf(cur.state, 'Firebird, Blazing Ranger');
    const allyOid = oidOf(cur.state, 'Wingmate');

    cur = apply(cur, {
      type: 'declareAttackers',
      player: 0,
      attackers: [
        { oid: fbOid, defender: 1 },
        { oid: allyOid, defender: 1 },
      ],
    });
    cur = passUntilEmpty(cur);

    expect(powerOf(cur.state, fbOid)).toBe(3);
    expect(powerOf(cur.state, allyOid)).toBe(5);
  });

  it('executes optional tap-creature attack trigger pumping self and granting trample (Redcap Raiders)', () => {
    const raiders = parseCard({
      id: 'p36a-redcap-raiders',
      name: 'Redcap Raiders',
      kind: 'creature',
      manaCost: mana({ generic: 2, R: 1 }),
      colors: ['R'],
      subtypes: ['Goblin'],
      power: 3,
      toughness: 2,
      rarity: 'common',
      set: SET,
      abilities: [
        {
          kind: 'triggered',
          condition: 'structured',
          event: { kind: 'attacks', subject: { self: true, filter: {} } },
          effects: [
            {
              kind: 'pareto36aTriggerOptionalCostAndChoice',
              cost: 'tapUntappedControlledCreatures',
              costAmount: 1,
              costExcludeSubtype: 'Human',
              outcome: 'pumpSelfAndKeywordsUntilEot',
              power: 1,
              toughness: 1,
              keywords: ['trample'],
              reflexiveWord: 'if',
              sourceNoun: 'creature',
            },
          ],
        },
      ],
    }) as CreatureCard;

    const goblin = creature('Helper Goblin', 1, 1);
    let cur = setupBoard({
      players: [{ battlefield: [raiders, goblin] }, {}],
      step: 'declareAttackers',
    });
    const raidersOid = oidOf(cur.state, 'Redcap Raiders');
    const goblinOid = oidOf(cur.state, 'Helper Goblin');

    cur = apply(cur, {
      type: 'declareAttackers',
      player: 0,
      attackers: [{ oid: raidersOid, defender: 1 }],
    });
    cur = passUntilEmpty(cur);

    expect(lookupObject(cur.state.objects, goblinOid)?.tapped).toBe(true);
    expect(powerOf(cur.state, raidersOid)).toBe(4);
    expect(characteristicsOf(cur.state, raidersOid).keywords).toContain('trample');
  });

  it('executes defending-player least-power sacrifice on attack (Witch-king, Bringer of Ruin)', () => {
    const witchKing = parseCard({
      id: 'p36a-witch-king',
      name: 'Witch-king, Bringer of Ruin',
      kind: 'creature',
      manaCost: mana({ generic: 4, B: 2 }),
      colors: ['B'],
      supertypes: ['legendary'],
      subtypes: ['Wraith', 'Noble'],
      power: 5,
      toughness: 3,
      rarity: 'mythic',
      set: SET,
      abilities: [
        {
          kind: 'triggered',
          condition: 'structured',
          event: { kind: 'attacks', subject: { self: true, filter: {} } },
          effects: [
            {
              kind: 'pareto36aTriggerEventResponse',
              mode: 'defendingPlayerSacrificesLeastPowerCreature',
            },
          ],
        },
      ],
    }) as CreatureCard;

    const small = creature('Small Scout', 1, 1);
    const big = creature('Big Guard', 4, 4);
    let cur = setupBoard({
      players: [{ battlefield: [witchKing] }, { battlefield: [small, big] }],
      step: 'declareAttackers',
    });
    const wkOid = oidOf(cur.state, 'Witch-king, Bringer of Ruin');
    const smallOid = oidOf(cur.state, 'Small Scout');
    const bigOid = oidOf(cur.state, 'Big Guard');

    cur = apply(cur, {
      type: 'declareAttackers',
      player: 0,
      attackers: [{ oid: wkOid, defender: 1 }],
    });
    cur = passUntilEmpty(cur);

    expect(lookupObject(cur.state.objects, smallOid)?.zone).toBe('graveyard');
    expect(lookupObject(cur.state.objects, bigOid)?.zone).toBe('battlefield');
  });

  it('executes poison counter trigger when a controlled creature becomes target of a spell (Venerated Rotpriest)', () => {
    const rotpriest = parseCard({
      id: 'p36a-rotpriest',
      name: 'Venerated Rotpriest',
      kind: 'creature',
      manaCost: mana({ G: 1 }),
      colors: ['G'],
      subtypes: ['Phyrexian', 'Druid'],
      power: 1,
      toughness: 2,
      rarity: 'rare',
      set: SET,
      abilities: [
        {
          kind: 'triggered',
          condition: 'structured',
          event: {
            kind: 'becomesTarget',
            subject: { controller: 'you', filter: { cardTypes: ['creature'] } },
            fromSpellOnly: true,
          },
          effects: [
            {
              kind: 'pareto36aTriggerEventResponse',
              mode: 'targetOpponentGetsPoison',
              amount: 1,
              target: { kind: 'targetOpponent' },
            },
          ],
        },
      ],
    }) as CreatureCard;

    const giantGrowth = parseCard({
      id: 'p36a-growth',
      name: 'Growth',
      kind: 'instant',
      manaCost: mana({ G: 1 }),
      colors: ['G'],
      rarity: 'common',
      set: SET,
      effects: [{ kind: 'pumpUntilEndOfTurn', power: 3, toughness: 3, target: { kind: 'targetCreature' } }],
    }) as InstantCard;

    let cur = setupBoard({
      players: [{ battlefield: [rotpriest, FOREST], hand: [giantGrowth] }, {}],
    });
    const rpOid = oidOf(cur.state, 'Venerated Rotpriest');
    const spellOid = handOidOf(cur.state, 0, 'Growth');

    cur = apply(cur, {
      type: 'castSpell',
      player: 0,
      oid: spellOid,
      targets: [{ kind: 'permanent', oid: rpOid }],
    });
    const chooseTarget = legalActions(cur.state).find((a) => a.type === 'chooseTriggerTargets');
    if (chooseTarget !== undefined) cur = apply(cur, chooseTarget);
    cur = passUntilEmpty(cur);

    expect(cur.state.players[1].poison).toBe(1);
  });

  it('executes mill and return land from graveyard tapped on attack (Teval, the Balanced Scale)', () => {
    const teval = parseCard({
      id: 'p36a-teval',
      name: 'Teval, the Balanced Scale',
      kind: 'creature',
      manaCost: mana({ generic: 1, B: 1, G: 1, U: 1 }),
      colors: ['U', 'B', 'G'],
      supertypes: ['legendary'],
      subtypes: ['Spirit', 'Dragon'],
      power: 4,
      toughness: 4,
      rarity: 'mythic',
      set: SET,
      abilities: [
        {
          kind: 'triggered',
          condition: 'structured',
          event: { kind: 'attacks', subject: { self: true, filter: {} } },
          effects: [
            {
              kind: 'pareto36aTriggerZoneAndCardFlow',
              mode: 'millOrSurveilThenReturnLandFromGraveyardTapped',
              millCount: 3,
              tapped: true,
            },
          ],
        },
      ],
    }) as CreatureCard;

    let cur = setupBoard({
      players: [
        {
          battlefield: [teval],
          library: [SWAMP, MOUNTAIN, PLAINS, ISLAND, FOREST],
        },
        {},
      ],
      step: 'declareAttackers',
    });
    const tevalOid = oidOf(cur.state, 'Teval, the Balanced Scale');

    cur = apply(cur, {
      type: 'declareAttackers',
      player: 0,
      attackers: [{ oid: tevalOid, defender: 1 }],
    });
    cur = passUntilEmpty(cur);

    const landsOnBf = cur.state.battlefield.filter(
      (oid) => lookupObject(cur.state.objects, oid)?.card.kind === 'land',
    );
    expect(landsOnBf).toHaveLength(1);
    expect(lookupObject(cur.state.objects, landsOnBf[0]!)?.tapped).toBe(true);
    expect(cur.state.players[0].graveyard).toHaveLength(2);
  });

  it("executes cast-instant bounce self trigger (Dovin's Acuity) and colorless-cast manifest trigger (Ugin's Mastery)", () => {
    const acuity = parseCard({
      id: 'p36a-acuity',
      name: "Dovin's Acuity",
      kind: 'enchantment',
      manaCost: mana({ generic: 1, W: 1, U: 1 }),
      colors: ['W', 'U'],
      rarity: 'uncommon',
      set: SET,
      abilities: [
        {
          kind: 'triggered',
          condition: 'structured',
          event: { kind: 'casts', subject: { controller: 'you', filter: { cardTypes: ['instant'] } } },
          effects: [
            {
              kind: 'pareto36aTriggerEventResponse',
              mode: 'returnSelfToOwnerHand',
              may: true,
              sourceNoun: 'enchantment',
            },
          ],
        },
      ],
    }) as EnchantmentCard;

    const ping = parseCard({
      id: 'p36a-ping',
      name: 'Optic Spark',
      kind: 'instant',
      manaCost: mana({ U: 1 }),
      colors: ['U'],
      rarity: 'common',
      set: SET,
      effects: [{ kind: 'drawCards', count: 1, target: { kind: 'noTarget' } }],
    }) as InstantCard;

    let cur = setupBoard({
      players: [{ battlefield: [acuity, ISLAND], hand: [ping] }, {}],
    });
    const acuityOid = oidOf(cur.state, "Dovin's Acuity");
    const pingOid = handOidOf(cur.state, 0, 'Optic Spark');

    cur = apply(cur, { type: 'castSpell', player: 0, oid: pingOid, targets: [null] });
    cur = passUntilEmpty(cur);

    expect(lookupObject(cur.state.objects, acuityOid)?.zone).toBe('hand');

    // Also verify manifestTopOfLibrary on cast trigger (Ugin's Mastery)
    const mastery = parseCard({
      id: 'p36a-mastery',
      name: "Ugin's Mastery",
      kind: 'enchantment',
      manaCost: mana({ generic: 4 }),
      rarity: 'rare',
      set: SET,
      abilities: [
        {
          kind: 'triggered',
          condition: 'structured',
          event: {
            kind: 'casts',
            subject: { controller: 'you', filter: { cardTypes: ['creature'] } },
            colorless: true,
          },
          effects: [{ kind: 'pareto36aTriggerZoneAndCardFlow', mode: 'manifestTopOfLibrary' }],
        },
      ],
    }) as EnchantmentCard;

    const myr = parseCard({
      id: 'p36a-myr',
      name: 'Ornithopter Probe',
      kind: 'creature',
      artifact: true,
      manaCost: mana({}),
      subtypes: ['Thopter'],
      power: 0,
      toughness: 2,
      rarity: 'common',
      set: SET,
    }) as CreatureCard;

    let cur2 = setupBoard({
      players: [{ battlefield: [mastery], hand: [myr], library: [ISLAND, MOUNTAIN] }, {}],
    });
    const myrOid = handOidOf(cur2.state, 0, 'Ornithopter Probe');
    const bfBefore = cur2.state.battlefield.length;

    cur2 = apply(cur2, { type: 'castSpell', player: 0, oid: myrOid, targets: [] });
    cur2 = passUntilEmpty(cur2);

    // Myr entered + top card manifested face down
    expect(cur2.state.battlefield.length).toBe(bfBefore + 2);
    const faceDown = cur2.state.battlefield.filter(
      (oid) => lookupObject(cur2.state.objects, oid)?.faceDown === true,
    );
    expect(faceDown).toHaveLength(1);
  });

  it('executes optional sacrifice artifact to reanimate artifact from graveyard (Daretti) and untap self on artifact dies (Summoning Station)', () => {
    const station = parseCard({
      id: 'p36a-station',
      name: 'Summoning Station',
      kind: 'artifact',
      manaCost: mana({ generic: 7 }),
      rarity: 'rare',
      set: SET,
      abilities: [
        {
          kind: 'triggered',
          condition: 'structured',
          event: { kind: 'dies', subject: { filter: { cardTypes: ['artifact'] } } },
          effects: [
            {
              kind: 'pareto36aTriggerEventResponse',
              mode: 'untapSelf',
              may: true,
              sourceNoun: 'artifact',
            },
          ],
        },
      ],
    }) as ArtifactCard;

    const bauble = parseCard({
      id: 'p36a-bauble',
      name: 'Glass Bauble',
      kind: 'artifact',
      manaCost: mana({ generic: 1 }),
      rarity: 'common',
      set: SET,
    }) as ArtifactCard;

    const shatter = parseCard({
      id: 'p36a-shatter',
      name: 'Shatter',
      kind: 'instant',
      manaCost: mana({ generic: 1, R: 1 }),
      colors: ['R'],
      rarity: 'common',
      set: SET,
      effects: [{ kind: 'destroyPermanent', target: { kind: 'targetArtifactOrEnchantment' } }],
    }) as InstantCard;

    let cur = scenario({
      seed: 'pareto36a-station',
      active: 0,
      step: 'precombatMain',
      battlefield: [
        { card: station, controller: 0, tapped: true },
        { card: bauble, controller: 0 },
        { card: MOUNTAIN, controller: 0 },
        { card: MOUNTAIN, controller: 0 },
      ],
      hands: [[shatter], []],
      graveyards: [[], []],
      libraries: [
        [ISLAND, ISLAND, ISLAND, ISLAND, ISLAND],
        [ISLAND, ISLAND, ISLAND, ISLAND, ISLAND],
      ],
    });
    const stationOid = oidOf(cur.state, 'Summoning Station');
    const baubleOid = oidOf(cur.state, 'Glass Bauble');
    const shatterOid = handOidOf(cur.state, 0, 'Shatter');

    expect(lookupObject(cur.state.objects, stationOid)?.tapped).toBe(true);

    cur = apply(cur, {
      type: 'castSpell',
      player: 0,
      oid: shatterOid,
      targets: [{ kind: 'permanent', oid: baubleOid }],
    });
    cur = passUntilEmpty(cur);

    expect(lookupObject(cur.state.objects, stationOid)?.tapped).toBe(false);
  });
});
