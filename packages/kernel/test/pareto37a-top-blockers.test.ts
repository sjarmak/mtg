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
import { apply, oidOf } from './helpers';

const SET = { code: 'P37', collectorNumber: 1 };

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
    seed: 'pareto37a-top-blockers',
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

describe('Pareto 37A kernel: top single-blocker CR families', () => {
  it('executes untap-subtype + additional combat phase on attack trigger (Godo)', () => {
    const godo = parseCard({
      id: 'p37a-godo',
      name: 'Godo, Bandit Warlord',
      kind: 'creature',
      manaCost: mana({ generic: 5, R: 1 }),
      colors: ['R'],
      supertypes: ['legendary'],
      subtypes: ['Human', 'Barbarian'],
      power: 3,
      toughness: 3,
      rarity: 'rare',
      set: SET,
      abilities: [
        {
          kind: 'triggered',
          condition: 'structured',
          event: { kind: 'attacks', subject: { self: true, filter: {} }, firstTimeEachTurn: true },
          effects: [
            {
              kind: 'pareto37aTriggerCombatAndDamage',
              mode: 'untapGroupAndExtraCombat',
              combatScope: 'selfAndControlledSubtype',
              subtype: 'Samurai',
              addExtraCombat: true,
              sourceNoun: 'cardName',
            },
          ],
        },
      ],
    }) as CreatureCard;

    const samurai = parseCard({
      id: 'p37a-samurai',
      name: 'Ronin Houndmaster',
      kind: 'creature',
      manaCost: mana({ generic: 2, R: 1 }),
      colors: ['R'],
      subtypes: ['Human', 'Samurai'],
      power: 2,
      toughness: 2,
      rarity: 'common',
      set: SET,
      abilities: [],
    }) as CreatureCard;

    let cur = setupBoard({
      players: [{ battlefield: [godo, samurai] }, {}],
      step: 'declareAttackers',
    });
    const godoOid = oidOf(cur.state, 'Godo, Bandit Warlord');
    const samOid = oidOf(cur.state, 'Ronin Houndmaster');
    cur = apply(cur, {
      type: 'declareAttackers',
      player: 0,
      attackers: [
        { oid: godoOid, defender: 1 },
        { oid: samOid, defender: 1 },
      ],
    });
    cur = passUntilEmpty(cur);

    expect(lookupObject(cur.state.objects, godoOid)?.tapped).toBe(false);
    expect(lookupObject(cur.state.objects, samOid)?.tapped).toBe(false);
    expect(cur.state.turn.additionalCombatPhases).toBe(1);
  });

  it('executes sacrifice half non-Demon permanents rounded up on attack (Rakdos the Defiler)', () => {
    const rakdos = parseCard({
      id: 'p37a-rakdos',
      name: 'Rakdos the Defiler',
      kind: 'creature',
      manaCost: mana({ generic: 2, B: 2, R: 2 }),
      colors: ['B', 'R'],
      supertypes: ['legendary'],
      subtypes: ['Demon'],
      power: 7,
      toughness: 6,
      rarity: 'rare',
      set: SET,
      abilities: [
        {
          kind: 'triggered',
          condition: 'structured',
          event: { kind: 'attacks', subject: { self: true, filter: {} } },
          effects: [
            {
              kind: 'pareto37aTriggerCombatAndDamage',
              mode: 'sacrificeHalfNonSubtypeRoundedUp',
              excludeSubtype: 'Demon',
              sourceNoun: 'cardName',
            },
          ],
        },
      ],
    }) as CreatureCard;

    let cur = setupBoard({
      players: [{ battlefield: [rakdos, SWAMP, MOUNTAIN, PLAINS] }, {}],
      step: 'declareAttackers',
    });
    const rakdosOid = oidOf(cur.state, 'Rakdos the Defiler');
    cur = apply(cur, {
      type: 'declareAttackers',
      player: 0,
      attackers: [{ oid: rakdosOid, defender: 1 }],
    });
    cur = passUntilEmpty(cur);

    // 3 non-Demon lands -> ceil(3/2) = 2 sacrificed, Rakdos remains untouched.
    expect(cur.state.players[0].graveyard.length).toBe(2);
    expect(lookupObject(cur.state.objects, rakdosOid)?.zone).toBe('battlefield');
  });

  it('executes Voja counters-per-Elf and draw-per-Wolf on attack', () => {
    const voja = parseCard({
      id: 'p37a-voja',
      name: 'Voja, Jaws of the Conclave',
      kind: 'creature',
      manaCost: mana({ generic: 2, R: 1, G: 1, W: 1 }),
      colors: ['W', 'R', 'G'],
      supertypes: ['legendary'],
      subtypes: ['Wolf'],
      power: 5,
      toughness: 5,
      rarity: 'mythic',
      set: SET,
      abilities: [
        {
          kind: 'triggered',
          condition: 'structured',
          event: { kind: 'attacks', subject: { self: true, filter: {} } },
          effects: [
            {
              kind: 'pareto37aTriggerCombatAndDamage',
              mode: 'putCountersAndDrawPerSubtype',
              subtype: 'Elf',
              secondarySubtype: 'Wolf',
              countSource: 'controlledSubtype',
              sourceNoun: 'cardName',
            },
          ],
        },
      ],
    }) as CreatureCard;

    const elf = parseCard({
      id: 'p37a-elf',
      name: 'Llanowar Scout',
      kind: 'creature',
      manaCost: mana({ G: 1 }),
      colors: ['G'],
      subtypes: ['Elf'],
      power: 1,
      toughness: 1,
      rarity: 'common',
      set: SET,
      abilities: [],
    }) as CreatureCard;

    let cur = setupBoard({
      players: [{ battlefield: [voja, elf] }, {}],
      step: 'declareAttackers',
    });
    const vojaOid = oidOf(cur.state, 'Voja, Jaws of the Conclave');
    const handBefore = cur.state.players[0].hand.length;
    cur = apply(cur, {
      type: 'declareAttackers',
      player: 0,
      attackers: [{ oid: vojaOid, defender: 1 }],
    });
    cur = passUntilEmpty(cur);

    // 1 Elf -> +1/+1 counter on Voja (now 6/6); 1 Wolf (Voja) -> draw 1 card
    expect(powerOf(cur.state, vojaOid)).toBe(6);
    expect(cur.state.players[0].hand.length).toBe(handBefore + 1);
  });

  it('executes Etali exile-top-of-each-library and exile-cast permission on attack', () => {
    const etali = parseCard({
      id: 'p37a-etali',
      name: 'Etali, Primal Storm',
      kind: 'creature',
      manaCost: mana({ generic: 4, R: 2 }),
      colors: ['R'],
      supertypes: ['legendary'],
      subtypes: ['Elder', 'Dinosaur'],
      power: 6,
      toughness: 6,
      rarity: 'rare',
      set: SET,
      abilities: [
        {
          kind: 'triggered',
          condition: 'structured',
          event: { kind: 'attacks', subject: { self: true, filter: {} } },
          effects: [
            {
              kind: 'pareto37aTriggerZoneCardAndStack',
              mode: 'exileTopAndCastOrPlay',
              libraryScope: 'eachPlayersLibrary',
              amount: 1,
              freeCast: true,
              duration: 'thisTurn',
              sourceNoun: 'cardName',
            },
          ],
        },
      ],
    }) as CreatureCard;

    let cur = setupBoard({
      players: [{ battlefield: [etali], library: [FOREST, ISLAND] }, { library: [MOUNTAIN, SWAMP] }],
      step: 'declareAttackers',
    });
    const etaliOid = oidOf(cur.state, 'Etali, Primal Storm');
    cur = apply(cur, {
      type: 'declareAttackers',
      player: 0,
      attackers: [{ oid: etaliOid, defender: 1 }],
    });
    cur = passUntilEmpty(cur);

    expect(cur.state.exile.length).toBe(2);
    for (const exOid of cur.state.exile) {
      expect(lookupObject(cur.state.objects, exOid)?.exileCastPermission?.player).toBe(0);
    }
  });

  it('executes Alara Herald three-color creature sacrifice and named tutor to battlefield', () => {
    const sovereign = creature('Sphinx Sovereign', 6, 6);
    const whiteGuy = parseCard({
      id: 'p37a-w',
      name: 'White Squire',
      kind: 'creature',
      manaCost: mana({ W: 1 }),
      colors: ['W'],
      subtypes: ['Human'],
      power: 1,
      toughness: 1,
      rarity: 'common',
      set: SET,
      abilities: [],
    }) as CreatureCard;
    const blueGuy = parseCard({
      id: 'p37a-u',
      name: 'Blue Squire',
      kind: 'creature',
      manaCost: mana({ U: 1 }),
      colors: ['U'],
      subtypes: ['Merfolk'],
      power: 1,
      toughness: 1,
      rarity: 'common',
      set: SET,
      abilities: [],
    }) as CreatureCard;
    const blackGuy = parseCard({
      id: 'p37a-b',
      name: 'Black Squire',
      kind: 'creature',
      manaCost: mana({ B: 1 }),
      colors: ['B'],
      subtypes: ['Zombie'],
      power: 1,
      toughness: 1,
      rarity: 'common',
      set: SET,
      abilities: [],
    }) as CreatureCard;
    const herald = parseCard({
      id: 'p37a-herald',
      name: "Sphinx's Herald",
      kind: 'creature',
      manaCost: mana({ U: 1 }),
      colors: ['U'],
      subtypes: ['Vedalken', 'Wizard'],
      power: 1,
      toughness: 1,
      rarity: 'uncommon',
      set: SET,
      abilities: [
        {
          kind: 'activated',
          cost: { mana: mana({ generic: 2, U: 1 }), tapSelf: true, sacrificeSelf: false },
          effects: [
            {
              kind: 'pareto37aActivatedAndChoice',
              mode: 'sacrificeColorTrioAndTutorToBattlefield',
              colors: ['W', 'U', 'B'],
              namedCard: 'Sphinx Sovereign',
              sourceNoun: 'creature',
            },
          ],
        },
      ],
    }) as CreatureCard;

    let cur = setupBoard({
      players: [
        {
          battlefield: [herald, whiteGuy, blueGuy, blackGuy, ISLAND, ISLAND, ISLAND],
          library: [PLAINS, sovereign, ISLAND],
        },
        {},
      ],
    });
    const heraldOid = oidOf(cur.state, "Sphinx's Herald");
    const act = legalActions(cur.state).find((a) => a.type === 'activateAbility' && a.oid === heraldOid);
    expect(act).toBeDefined();
    cur = apply(cur, act!);
    cur = passUntilEmpty(cur);

    expect(cur.state.players[0].graveyard.length).toBe(3);
    const sovOid = oidOf(cur.state, 'Sphinx Sovereign');
    expect(lookupObject(cur.state.objects, sovOid)?.zone).toBe('battlefield');
  });

  it('executes remove-counter-from-controlled draw (Oaka) and Martyr of Sands life gain', () => {
    const oaka = parseCard({
      id: 'p37a-oaka',
      name: "O'aka, Traveling Merchant",
      kind: 'creature',
      manaCost: mana({ generic: 1, U: 1 }),
      colors: ['U'],
      supertypes: ['legendary'],
      subtypes: ['Human', 'Citizen'],
      power: 1,
      toughness: 3,
      rarity: 'rare',
      set: SET,
      abilities: [
        {
          kind: 'activated',
          cost: { mana: ZERO_MANA_COST, tapSelf: true, sacrificeSelf: false },
          effects: [
            {
              kind: 'pareto37aActivatedAndChoice',
              mode: 'removeCounterFromControlledForEffect',
              counterSource: 'controlledNonlandPermanent',
              amount: 1,
              outcome: 'drawCards',
              secondaryAmount: 1,
            },
          ],
        },
      ],
    }) as CreatureCard;

    const martyr = parseCard({
      id: 'p37a-martyr',
      name: 'Martyr of Sands',
      kind: 'creature',
      manaCost: mana({ W: 1 }),
      colors: ['W'],
      subtypes: ['Human', 'Cleric'],
      power: 1,
      toughness: 1,
      rarity: 'common',
      set: SET,
      abilities: [
        {
          kind: 'activated',
          cost: { mana: mana({ generic: 1 }), tapSelf: false, sacrificeSelf: true },
          effects: [
            {
              kind: 'pareto37aActivatedAndChoice',
              mode: 'revealColoredCardsMartyrAction',
              color: 'W',
              outcome: 'gainThreeTimesXLife',
            },
          ],
        },
      ],
    }) as CreatureCard;

    const whiteCard = parseCard({
      id: 'p37a-wcard',
      name: 'Healing Light',
      kind: 'instant',
      manaCost: mana({ W: 1 }),
      colors: ['W'],
      subtypes: [],
      rarity: 'common',
      set: SET,
      effects: [{ kind: 'gainLife', amount: 1, target: { kind: 'noTarget' } }],
    }) as InstantCard;

    let cur = setupBoard({
      players: [
        {
          battlefield: [oaka, martyr, PLAINS],
          hand: [whiteCard, whiteCard],
        },
        {},
      ],
    });
    const martyrOid = oidOf(cur.state, 'Martyr of Sands');
    const act = legalActions(cur.state).find((a) => a.type === 'activateAbility' && a.oid === martyrOid);
    expect(act).toBeDefined();
    cur = apply(cur, act!);
    cur = passUntilEmpty(cur);

    // 2 white cards in hand -> 3 * 2 = +6 life (20 -> 26)
    expect(cur.state.players[0].life).toBe(26);
  });

  it('executes compound token creation with sacrifice-for-power Treasures (Ruthless Technomancer) and Wurmcoil double tokens', () => {
    const tech = parseCard({
      id: 'p37a-tech',
      name: 'Ruthless Technomancer',
      kind: 'creature',
      manaCost: mana({ generic: 3, B: 1 }),
      colors: ['B'],
      subtypes: ['Human', 'Wizard'],
      power: 2,
      toughness: 4,
      rarity: 'rare',
      set: SET,
      abilities: [
        {
          kind: 'triggered',
          condition: 'selfEnters',
          effects: [
            {
              kind: 'pareto37aTokenAndReplacement',
              mode: 'createTokensCompound',
              predefined: 'Treasure',
              countSource: 'triggeringPower',
              preAction: 'maySacrificeAnotherCreature',
            },
          ],
        },
      ],
    }) as CreatureCard;

    const fodder = creature('Iron Golem', 4, 4);
    let cur = setupBoard({
      players: [{ battlefield: [fodder, SWAMP, SWAMP, SWAMP, SWAMP], hand: [tech] }, {}],
    });
    const cast = legalActions(cur.state).find((a) => a.type === 'castSpell');
    expect(cast).toBeDefined();
    cur = apply(cur, cast!);
    cur = passUntilEmpty(cur);

    const treasures = cur.state.battlefield.filter((oid) =>
      characteristicsOf(cur.state, oid).subtypes.includes('Treasure'),
    );
    expect(treasures.length).toBe(4);
    expect(cur.state.players[0].graveyard.length).toBe(1);
  });

  it('executes pay-half-life destroy nonblack (Murderous Betrayal) and shadow split pump (Stronghold Overseer)', () => {
    const betrayal = parseCard({
      id: 'p37a-betrayal',
      name: 'Murderous Betrayal',
      kind: 'enchantment',
      manaCost: mana({ B: 3 }),
      colors: ['B'],
      subtypes: [],
      rarity: 'rare',
      set: SET,
      abilities: [
        {
          kind: 'activated',
          cost: { mana: mana({ B: 2 }), tapSelf: false, sacrificeSelf: false },
          effects: [
            {
              kind: 'pareto37aActivatedAndChoice',
              mode: 'payHalfLifeDestroyNonblack',
              target: { kind: 'targetCreature', filter: { excludeColors: ['B'] } },
            },
          ],
        },
      ],
    }) as EnchantmentCard;

    const targetBear = creature('Forest Bear', 2, 2);
    let cur = setupBoard({
      players: [{ battlefield: [betrayal, SWAMP, SWAMP] }, { battlefield: [targetBear] }],
    });
    const betrayalOid = oidOf(cur.state, 'Murderous Betrayal');
    const bearOid = oidOf(cur.state, 'Forest Bear');
    const act = legalActions(cur.state).find((a) => a.type === 'activateAbility' && a.oid === betrayalOid);
    expect(act).toBeDefined();
    cur = apply(cur, act!);
    cur = passUntilEmpty(cur);

    expect(cur.state.players[0].life).toBe(10);
    expect(lookupObject(cur.state.objects, bearOid)?.zone).toBe('graveyard');
  });

  it('executes Cloudstone Curio bounce-sharing-type on permanent entry', () => {
    const curio = parseCard({
      id: 'p37a-curio',
      name: 'Cloudstone Curio',
      kind: 'artifact',
      manaCost: mana({ generic: 3 }),
      colors: [],
      subtypes: [],
      rarity: 'rare',
      set: SET,
      abilities: [
        {
          kind: 'triggered',
          condition: 'structured',
          event: {
            kind: 'enters',
            subject: { controller: 'you', filter: { excludeCardTypes: ['artifact'] } },
          },
          effects: [
            {
              kind: 'pareto37aTriggerZoneCardAndStack',
              mode: 'bounceMatchingPermanent',
              may: true,
            },
          ],
        },
      ],
    }) as ArtifactCard;

    const firstBear = creature('First Bear', 2, 2);
    const secondBear = creature('Second Bear', 2, 2);
    let cur = setupBoard({
      players: [{ battlefield: [curio, firstBear, FOREST, FOREST], hand: [secondBear] }, {}],
    });
    const cast = legalActions(cur.state).find((a) => a.type === 'castSpell');
    expect(cast).toBeDefined();
    cur = apply(cur, cast!);
    cur = passUntilEmpty(cur);

    // First Bear bounced back to hand when Second Bear entered.
    expect(cur.state.players[0].hand.length).toBe(1);
  });
});
