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
import { apply, oidOf } from './helpers';

const SET = { code: 'P38', collectorNumber: 1 };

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
    seed: 'pareto38a-trigger-event',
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
  for (let i = 0; i < 40; i += 1) {
    const actions = legalActions(current.state);
    const acceptOpt = actions.find(
      (a) => (a.type === 'answerOptionalTrigger' || a.type === 'answerMay') && a.accept,
    );
    if (acceptOpt) {
      current = apply(current, acceptOpt);
      continue;
    }
    if (current.state.stack.length === 0) break;
    const pass = actions.find((a) => a.type === 'passPriority');
    if (!pass) break;
    current = apply(current, pass);
  }
  return current;
}

function anyOidByName(state: GameState, name: string): string {
  const allOids = [
    ...state.battlefield,
    ...state.exile,
    ...state.players[0].hand,
    ...state.players[0].library,
    ...state.players[0].graveyard,
    ...state.players[1].hand,
    ...state.players[1].library,
    ...state.players[1].graveyard,
  ];
  for (const oid of allOids) {
    const obj = lookupObject(state.objects, oid);
    if (obj !== undefined && obj.card.name === name) return oid;
  }
  throw new Error(`No object named ${name}`);
}

describe('Pareto 38A kernel: trigger.event CR families', () => {
  it('executes untap attackers + first strike + extra combat phase (Karlach)', () => {
    const karlach = parseCard({
      id: 'p38a-karlach',
      name: 'Karlach, Fury of Avernus',
      kind: 'creature',
      manaCost: mana({ generic: 4, R: 1 }),
      colors: ['R'],
      supertypes: ['legendary'],
      subtypes: ['Tiefling', 'Barbarian'],
      power: 5,
      toughness: 4,
      rarity: 'mythic',
      set: SET,
      abilities: [
        {
          kind: 'triggered',
          condition: 'structured',
          event: { kind: 'attackersDeclared', controller: 'you' },
          effects: [
            {
              kind: 'pareto38aTriggerCombatAndCounters',
              mode: 'combatControlAndExtraCombat',
              combatOp: 'untapAttackingGrantAndExtraCombat',
              keywords: ['firstStrike'],
              interveningCheck: 'firstCombatPhase',
              sourceNoun: 'cardName',
            },
          ],
        },
      ],
    }) as CreatureCard;

    let cur = setupBoard({
      players: [{ battlefield: [karlach] }, {}],
      step: 'declareAttackers',
    });
    const karlachOid = oidOf(cur.state, 'Karlach, Fury of Avernus');
    cur = apply(cur, {
      type: 'declareAttackers',
      player: 0,
      attackers: [{ oid: karlachOid, defender: 1 }],
    });
    cur = passUntilEmpty(cur);

    expect(lookupObject(cur.state.objects, karlachOid)?.tapped).toBe(false);
    expect(characteristicsOf(cur.state, karlachOid).keywords).toContain('firstStrike');
    expect(cur.state.turn.additionalCombatPhases).toBe(1);
  });

  it('sets base P/T and grants keyword on multicolored spell cast (Battlegate Mimic)', () => {
    const mimic = parseCard({
      id: 'p38a-mimic',
      name: 'Battlegate Mimic',
      kind: 'creature',
      manaCost: mana({ R: 1, W: 1 }),
      colors: ['W', 'R'],
      subtypes: ['Shapeshifter'],
      power: 2,
      toughness: 1,
      rarity: 'common',
      set: SET,
      abilities: [
        {
          kind: 'triggered',
          condition: 'structured',
          event: {
            kind: 'casts',
            subject: { controller: 'you', filter: { colors: ['W', 'R'] } },
            multicolored: true,
          },
          effects: [
            {
              kind: 'pareto38aTriggerCombatAndCounters',
              mode: 'pumpOrBasePtAndKeywords',
              combatScope: 'self',
              basePower: 4,
              baseToughness: 2,
              keywords: ['firstStrike'],
              sourceNoun: 'creature',
            },
          ],
        },
      ],
    }) as CreatureCard;

    const rwSpell = parseCard({
      id: 'p38a-rw-spell',
      name: 'Boros Spark',
      kind: 'instant',
      manaCost: mana({ R: 1, W: 1 }),
      colors: ['W', 'R'],
      rarity: 'common',
      set: SET,
      effects: [{ kind: 'gainLife', amount: 1, target: { kind: 'noTarget' } }],
    }) as InstantCard;

    let cur = setupBoard({
      players: [{ battlefield: [mimic, MOUNTAIN, PLAINS], hand: [rwSpell] }, {}],
      step: 'precombatMain',
    });
    const mimicOid = oidOf(cur.state, 'Battlegate Mimic');
    const cast = legalActions(cur.state).find((a) => a.type === 'castSpell');
    expect(cast).toBeDefined();
    cur = apply(cur, cast!);
    cur = passUntilEmpty(cur);

    expect(powerOf(cur.state, mimicOid)).toBe(4);
    expect(characteristicsOf(cur.state, mimicOid).toughness).toBe(2);
    expect(characteristicsOf(cur.state, mimicOid).keywords).toContain('firstStrike');
  });

  it('places marker counters on death (Crowded Crypt)', () => {
    const crypt = parseCard({
      id: 'p38a-crypt',
      name: 'Crowded Crypt',
      kind: 'artifact',
      manaCost: mana({ generic: 2, B: 1 }),
      colors: ['B'],
      rarity: 'rare',
      set: SET,
      abilities: [
        {
          kind: 'triggered',
          condition: 'structured',
          event: { kind: 'dies', subject: { controller: 'you', filter: { cardTypes: ['creature'] } } },
          effects: [
            {
              kind: 'pareto38aTriggerCombatAndCounters',
              mode: 'putOrMoveCounters',
              combatScope: 'self',
              counter: 'charge',
              counterName: 'corpse',
              counterCount: 1,
              sourceNoun: 'artifact',
            },
          ],
        },
      ],
    }) as ArtifactCard;

    const bear = creature('Bear', 2, 2);
    const kill = parseCard({
      id: 'p38a-kill',
      name: 'Doom Shot',
      kind: 'instant',
      manaCost: mana({ B: 1 }),
      colors: ['B'],
      rarity: 'common',
      set: SET,
      effects: [{ kind: 'destroyPermanent', target: { kind: 'targetCreature' } }],
    }) as InstantCard;

    let cur = setupBoard({
      players: [{ battlefield: [crypt, bear, SWAMP], hand: [kill] }, {}],
      step: 'precombatMain',
    });
    const cryptOid = oidOf(cur.state, 'Crowded Crypt');
    const cast = legalActions(cur.state).find((a) => a.type === 'castSpell');
    expect(cast).toBeDefined();
    cur = apply(cur, cast!);
    cur = passUntilEmpty(cur);

    expect(lookupObject(cur.state.objects, cryptOid)?.counters.charge).toBe(1);
  });

  it('puts a creature from hand tapped and attacking on attack trigger (Kaalia of the Vast)', () => {
    const kaalia = parseCard({
      id: 'p38a-kaalia',
      name: 'Kaalia of the Vast',
      kind: 'creature',
      manaCost: mana({ generic: 1, W: 1, B: 1, R: 1 }),
      colors: ['W', 'B', 'R'],
      supertypes: ['legendary'],
      subtypes: ['Human', 'Cleric'],
      power: 2,
      toughness: 2,
      keywords: ['flying'],
      rarity: 'mythic',
      set: SET,
      abilities: [
        {
          kind: 'triggered',
          condition: 'structured',
          event: {
            kind: 'attacks',
            subject: { self: true, filter: {} },
            attacksTarget: 'opponentOrPlaneswalker',
          },
          optional: true,
          effects: [
            {
              kind: 'pareto38aTriggerLibraryAndCardFlow',
              mode: 'putFromHandOntoBattlefield',
              cardCategory: 'subtype',
              subtypes: ['Angel', 'Demon', 'Dragon'],
              destination: 'battlefieldTappedAndAttacking',
              may: true,
              sourceNoun: 'cardName',
            },
          ],
        },
      ],
    }) as CreatureCard;

    const angel = parseCard({
      id: 'p38a-angel',
      name: 'Serra Champion',
      kind: 'creature',
      manaCost: mana({ generic: 3, W: 2 }),
      colors: ['W'],
      subtypes: ['Angel'],
      power: 4,
      toughness: 4,
      keywords: ['flying'],
      rarity: 'rare',
      set: SET,
      abilities: [],
    }) as CreatureCard;

    let cur = setupBoard({
      players: [{ battlefield: [kaalia], hand: [angel] }, {}],
      step: 'declareAttackers',
    });
    const kaaliaOid = oidOf(cur.state, 'Kaalia of the Vast');
    const angelOid = anyOidByName(cur.state, 'Serra Champion');
    cur = apply(cur, {
      type: 'declareAttackers',
      player: 0,
      attackers: [{ oid: kaaliaOid, defender: 1 }],
    });
    cur = passUntilEmpty(cur);

    const angelObj = lookupObject(cur.state.objects, angelOid);
    expect(angelObj?.zone).toBe('battlefield');
    expect(angelObj?.tapped).toBe(true);
    expect(cur.state.combat?.attacks.some((a) => a.oid === angelOid)).toBe(true);
  });

  it('looks at top 6 to put Human attacking with indestructible (Winota)', () => {
    const winota = parseCard({
      id: 'p38a-winota',
      name: 'Winota, Joiner of Forces',
      kind: 'creature',
      manaCost: mana({ generic: 2, W: 1, R: 1 }),
      colors: ['W', 'R'],
      supertypes: ['legendary'],
      subtypes: ['Human', 'Warrior'],
      power: 4,
      toughness: 4,
      rarity: 'mythic',
      set: SET,
      abilities: [
        {
          kind: 'triggered',
          condition: 'structured',
          event: {
            kind: 'attacks',
            subject: { controller: 'you', filter: { cardTypes: ['creature'], excludeSubtypes: ['Human'] } },
          },
          effects: [
            {
              kind: 'pareto38aTriggerLibraryAndCardFlow',
              mode: 'topLibraryLookRevealOrExile',
              lookCount: 6,
              cardCategory: 'subtype',
              subtype: 'Human',
              destination: 'battlefieldTappedAndAttacking',
              grantKeywordUntilEot: 'indestructible',
              restTo: 'bottomRandom',
              sourceNoun: 'cardName',
            },
          ],
        },
      ],
    }) as CreatureCard;

    const goblin = parseCard({
      id: 'p38a-goblin',
      name: 'Goblin Scout',
      kind: 'creature',
      manaCost: mana({ R: 1 }),
      colors: ['R'],
      subtypes: ['Goblin'],
      power: 1,
      toughness: 1,
      rarity: 'common',
      set: SET,
      abilities: [],
    }) as CreatureCard;

    const human = parseCard({
      id: 'p38a-human',
      name: 'Blade Historian',
      kind: 'creature',
      manaCost: mana({ generic: 2, W: 1 }),
      colors: ['W'],
      subtypes: ['Human', 'Cleric'],
      power: 2,
      toughness: 3,
      rarity: 'rare',
      set: SET,
      abilities: [],
    }) as CreatureCard;

    let cur = setupBoard({
      players: [
        { battlefield: [winota, goblin], library: [ISLAND, human, MOUNTAIN, PLAINS, FOREST, SWAMP] },
        {},
      ],
      step: 'declareAttackers',
    });
    const goblinOid = oidOf(cur.state, 'Goblin Scout');
    const humanOid = anyOidByName(cur.state, 'Blade Historian');
    cur = apply(cur, {
      type: 'declareAttackers',
      player: 0,
      attackers: [{ oid: goblinOid, defender: 1 }],
    });
    cur = passUntilEmpty(cur);

    expect(lookupObject(cur.state.objects, humanOid)?.zone).toBe('battlefield');
    expect(lookupObject(cur.state.objects, humanOid)?.tapped).toBe(true);
    expect(
      characteristicsOf(cur.state, humanOid).keywordAbilities.some((k) => k.kind === 'indestructible'),
    ).toBe(true);
  });

  it('sacrifices half non-Demon permanents rounded up on attack (Rakdos the Defiler)', () => {
    const rakdos = parseCard({
      id: 'p38a-rakdos',
      name: 'Rakdos the Defiler',
      kind: 'creature',
      manaCost: mana({ generic: 2, B: 2, R: 2 }),
      colors: ['B', 'R'],
      supertypes: ['legendary'],
      subtypes: ['Demon'],
      power: 7,
      toughness: 6,
      keywords: ['flying', 'trample'],
      rarity: 'rare',
      set: SET,
      abilities: [
        {
          kind: 'triggered',
          condition: 'structured',
          event: { kind: 'attacks', subject: { self: true, filter: {} } },
          effects: [
            {
              kind: 'pareto38aTriggerGraveyardAndRemoval',
              mode: 'destroyBounceSacrificeOrControl',
              boardOp: 'sacrificeHalfRoundedUp',
              affectedPlayer: 'you',
              excludeSubtype: 'Demon',
              sourceNoun: 'cardName',
            },
          ],
        },
      ],
    }) as CreatureCard;

    let cur = setupBoard({
      players: [{ battlefield: [rakdos, SWAMP, MOUNTAIN, ISLAND] }, {}],
      step: 'declareAttackers',
    });
    const rakdosOid = oidOf(cur.state, 'Rakdos the Defiler');
    cur = apply(cur, {
      type: 'declareAttackers',
      player: 0,
      attackers: [{ oid: rakdosOid, defender: 1 }],
    });
    cur = passUntilEmpty(cur);

    // 3 non-Demon permanents -> ceil(3/2) = 2 sacrificed, 1 remains + Rakdos remains
    expect(lookupObject(cur.state.objects, rakdosOid)?.zone).toBe('battlefield');
    expect(cur.state.players[0].graveyard.length).toBe(2);
  });

  it('deals spell mana value damage on first cast (Vial Smasher) and adds colorless mana per shared subtype (Mana Echoes)', () => {
    const vialSmasher = parseCard({
      id: 'p38a-vial',
      name: 'Vial Smasher the Fierce',
      kind: 'creature',
      manaCost: mana({ generic: 1, B: 1, R: 1 }),
      colors: ['B', 'R'],
      supertypes: ['legendary'],
      subtypes: ['Goblin', 'Berserker'],
      power: 2,
      toughness: 3,
      rarity: 'mythic',
      set: SET,
      abilities: [
        {
          kind: 'triggered',
          condition: 'structured',
          event: { kind: 'casts', subject: { controller: 'you', filter: {} }, firstOfTurn: true },
          effects: [
            {
              kind: 'pareto38aTriggerDamageLifeManaAndCopy',
              mode: 'dealDamage',
              scaleBy: 'triggeringManaValue',
              recipient: 'randomOpponent',
              sourceNoun: 'cardName',
            },
          ],
        },
      ],
    }) as CreatureCard;

    const echoes = parseCard({
      id: 'p38a-echoes',
      name: 'Mana Echoes',
      kind: 'enchantment',
      manaCost: mana({ generic: 2, R: 2 }),
      colors: ['R'],
      rarity: 'rare',
      set: SET,
      abilities: [
        {
          kind: 'triggered',
          condition: 'structured',
          event: { kind: 'enters', subject: { filter: { cardTypes: ['creature'] } } },
          optional: true,
          effects: [
            {
              kind: 'pareto38aTriggerDamageLifeManaAndCopy',
              mode: 'manaOrCastGrant',
              manaOp: 'addColorlessPerSharedSubtype',
              may: true,
              sourceNoun: 'enchantment',
            },
          ],
        },
      ],
    }) as EnchantmentCard;

    const bigGoblin = parseCard({
      id: 'p38a-big-gob',
      name: 'Goblin Bruiser',
      kind: 'creature',
      manaCost: mana({ generic: 2, R: 1 }),
      colors: ['R'],
      subtypes: ['Goblin'],
      power: 3,
      toughness: 3,
      rarity: 'common',
      set: SET,
      abilities: [],
    }) as CreatureCard;

    let cur = setupBoard({
      players: [{ battlefield: [vialSmasher, echoes, MOUNTAIN, MOUNTAIN, MOUNTAIN], hand: [bigGoblin] }, {}],
      step: 'precombatMain',
    });
    const cast = legalActions(cur.state).find((a) => a.type === 'castSpell');
    expect(cast).toBeDefined();
    cur = apply(cur, cast!);
    cur = passUntilEmpty(cur);

    // Vial Smasher dealt 3 damage (MV of Goblin Bruiser) to opponent
    expect(cur.state.players[1].life).toBe(17);
    // Mana Echoes added 2 {C} (Vial Smasher + Goblin Bruiser share Goblin subtype)
    expect(cur.state.players[0].pool.C).toBe(2);
  });

  it('copies a noncreature spell on stack (Cosmic Crucible)', () => {
    const crucible = parseCard({
      id: 'p38a-crucible',
      name: 'Cosmic Crucible',
      kind: 'artifact',
      manaCost: mana({ generic: 3 }),
      colors: [],
      rarity: 'rare',
      set: SET,
      abilities: [
        {
          kind: 'triggered',
          condition: 'structured',
          event: {
            kind: 'casts',
            subject: { controller: 'you', filter: { excludeCardTypes: ['creature'] } },
          },
          triggerOnceEachTurn: true,
          optional: true,
          effects: [
            {
              kind: 'pareto38aTriggerDamageLifeManaAndCopy',
              mode: 'copyOrCounterSpellOrAbility',
              copyOp: 'copyTriggeringSpell',
              may: true,
              sourceNoun: 'artifact',
            },
          ],
        },
      ],
    }) as ArtifactCard;

    const heal = parseCard({
      id: 'p38a-heal',
      name: 'Healing Salve Lite',
      kind: 'instant',
      manaCost: mana({ W: 1 }),
      colors: ['W'],
      rarity: 'common',
      set: SET,
      effects: [{ kind: 'gainLife', amount: 3, target: { kind: 'noTarget' } }],
    }) as InstantCard;

    let cur = setupBoard({
      players: [{ battlefield: [crucible, PLAINS], hand: [heal] }, {}],
      step: 'precombatMain',
    });
    const cast = legalActions(cur.state).find((a) => a.type === 'castSpell');
    expect(cast).toBeDefined();
    cur = apply(cur, cast!);
    cur = passUntilEmpty(cur);

    // Original + copy both resolve for 3 life each -> 26 life
    expect(cur.state.players[0].life).toBe(26);
  });
});
