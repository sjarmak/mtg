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
import { ISLAND, MOUNTAIN, PLAINS, SWAMP, creature } from './cards';
import { apply, handOidOf, oidOf } from './helpers';

const SET = { code: 'P35', collectorNumber: 1 };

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
    seed: 'pareto35a-trigger-events',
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

describe('Pareto 35A kernel: trigger.event families', () => {
  it('executes optional sacrifice-another-creature attack trigger (Brawl-Bash Ogre)', () => {
    const ogre = parseCard({
      id: 'p35a-brawl-bash-ogre',
      name: 'Brawl-Bash Ogre',
      kind: 'creature',
      manaCost: mana({ generic: 2, B: 1, R: 1 }),
      colors: ['B', 'R'],
      subtypes: ['Ogre', 'Warrior'],
      power: 3,
      toughness: 3,
      rarity: 'uncommon',
      set: SET,
      abilities: [
        {
          kind: 'triggered',
          condition: 'structured',
          event: { kind: 'attacks', subject: { self: true, filter: {} } },
          effects: [
            {
              kind: 'triggerOptionalSacrificeOrCostAction',
              cost: 'sacrificeAnotherCreature',
              outcome: 'pumpSelfUntilEot',
              power: 2,
              toughness: 2,
              reflexiveWord: 'if',
              sourceNoun: 'creature',
            },
          ],
        },
      ],
    }) as CreatureCard;

    const fodder = creature('Goblin Fodder', 1, 1);
    let cur = setupBoard({
      players: [{ battlefield: [ogre, fodder] }, {}],
      step: 'declareAttackers',
    });
    const ogreOid = oidOf(cur.state, 'Brawl-Bash Ogre');
    const fodderOid = oidOf(cur.state, 'Goblin Fodder');

    cur = apply(cur, {
      type: 'declareAttackers',
      player: 0,
      attackers: [{ oid: ogreOid, defender: 1 }],
    });
    cur = passUntilEmpty(cur);

    expect(lookupObject(cur.state.objects, fodderOid)?.zone).toBe('graveyard');
    expect(powerOf(cur.state, ogreOid)).toBe(5);
  });

  it('executes compound draw-trigger counter + life gain (Shabraz, the Skyshark)', () => {
    const shabraz = parseCard({
      id: 'p35a-shabraz',
      name: 'Shabraz, the Skyshark',
      kind: 'creature',
      manaCost: mana({ generic: 3, W: 1, U: 1 }),
      colors: ['W', 'U'],
      supertypes: ['legendary'],
      subtypes: ['Shark', 'Bird'],
      power: 3,
      toughness: 3,
      rarity: 'mythic',
      set: SET,
      abilities: [
        {
          kind: 'triggered',
          condition: 'structured',
          event: { kind: 'draws', controller: 'you' },
          effects: [
            {
              kind: 'triggerCompoundSelfAction',
              mode: 'putCounterOnSelfAndGainLife',
              counter: 'plusOnePlusOne',
              amount: 1,
              life: 1,
              sourceNoun: 'cardName',
            },
          ],
        },
      ],
    }) as CreatureCard;

    const opt = parseCard({
      id: 'p35a-draw-spell',
      name: 'Quick Draw',
      kind: 'instant',
      manaCost: mana({ U: 1 }),
      colors: ['U'],
      rarity: 'common',
      set: SET,
      effects: [{ kind: 'drawCards', count: 1, target: { kind: 'noTarget' } }],
    }) as InstantCard;

    let cur = setupBoard({
      players: [{ battlefield: [shabraz, ISLAND], hand: [opt] }, {}],
    });
    const shabrazOid = oidOf(cur.state, 'Shabraz, the Skyshark');
    const spellOid = handOidOf(cur.state, 0, 'Quick Draw');

    cur = apply(cur, { type: 'castSpell', player: 0, oid: spellOid, targets: [null] });
    cur = passUntilEmpty(cur);

    expect(lookupObject(cur.state.objects, shabrazOid)?.counters.plusOnePlusOne).toBe(1);
    expect(cur.state.players[0].life).toBe(21);
  });

  it('executes cast trigger returning triggering player land to hand (Mana Breach)', () => {
    const breach = parseCard({
      id: 'p35a-mana-breach',
      name: 'Mana Breach',
      kind: 'enchantment',
      manaCost: mana({ generic: 2, U: 1 }),
      colors: ['U'],
      rarity: 'uncommon',
      set: SET,
      abilities: [
        {
          kind: 'triggered',
          condition: 'structured',
          event: { kind: 'casts', subject: { filter: {} } },
          effects: [{ kind: 'triggerEventRefAction', mode: 'triggeringPlayerReturnsLandToHand' }],
        },
      ],
    }) as EnchantmentCard;

    const shock = parseCard({
      id: 'p35a-shock',
      name: 'Spark',
      kind: 'instant',
      manaCost: mana({ R: 1 }),
      colors: ['R'],
      rarity: 'common',
      set: SET,
      effects: [{ kind: 'dealDamage', amount: 1, target: { kind: 'targetOpponent' } }],
    }) as InstantCard;

    let cur = setupBoard({
      players: [{ battlefield: [breach, MOUNTAIN, PLAINS], hand: [shock] }, {}],
    });
    const spellOid = handOidOf(cur.state, 0, 'Spark');
    const landsBefore = cur.state.battlefield.filter(
      (oid) => lookupObject(cur.state.objects, oid)?.card.kind === 'land',
    ).length;

    cur = apply(cur, {
      type: 'castSpell',
      player: 0,
      oid: spellOid,
      targets: [{ kind: 'player', player: 1 }],
    });
    cur = passUntilEmpty(cur);

    const landsAfter = cur.state.battlefield.filter(
      (oid) => lookupObject(cur.state.objects, oid)?.card.kind === 'land',
    ).length;
    expect(landsBefore - landsAfter).toBe(1);
  });

  it('executes dies trigger returning attacking creature to owner hand (Ares, God of War)', () => {
    const ares = parseCard({
      id: 'p35a-ares',
      name: 'Ares, God of War',
      kind: 'creature',
      manaCost: mana({ generic: 2, R: 1, W: 1 }),
      colors: ['W', 'R'],
      supertypes: ['legendary'],
      subtypes: ['God'],
      power: 4,
      toughness: 4,
      rarity: 'mythic',
      set: SET,
      abilities: [
        {
          kind: 'triggered',
          condition: 'structured',
          event: { kind: 'dies', subject: { controller: 'you', filter: { cardTypes: ['creature'] } } },
          effects: [{ kind: 'triggerEventRefAction', mode: 'returnTriggeringCardToOwnerHand' }],
        },
      ],
    }) as CreatureCard;

    const doom = parseCard({
      id: 'p35a-doom',
      name: 'Doom',
      kind: 'instant',
      manaCost: mana({ B: 1 }),
      colors: ['B'],
      rarity: 'common',
      set: SET,
      effects: [{ kind: 'destroyPermanent', target: { kind: 'targetCreature' } }],
    }) as InstantCard;

    const bear = creature('Grizzly Bear', 2, 2);
    let cur = setupBoard({
      players: [{ battlefield: [ares, bear, SWAMP], hand: [doom] }, {}],
    });
    const bearOid = oidOf(cur.state, 'Grizzly Bear');
    const doomOid = handOidOf(cur.state, 0, 'Doom');

    cur = apply(cur, {
      type: 'castSpell',
      player: 0,
      oid: doomOid,
      targets: [{ kind: 'permanent', oid: bearOid }],
    });
    cur = passUntilEmpty(cur);

    expect(lookupObject(cur.state.objects, bearOid)?.zone).toBe('hand');
  });

  it('executes cast trigger granting team hexproof until end of turn (Veilstone Amulet)', () => {
    const amulet = parseCard({
      id: 'p35a-veilstone',
      name: 'Veilstone Amulet',
      kind: 'artifact',
      manaCost: mana({ generic: 3 }),
      rarity: 'rare',
      set: SET,
      abilities: [
        {
          kind: 'triggered',
          condition: 'structured',
          event: { kind: 'casts', subject: { controller: 'you', filter: {} } },
          effects: [{ kind: 'triggerEventRefAction', mode: 'grantControlledHexproofUntilEot' }],
        },
      ],
    }) as ArtifactCard;

    const opt = parseCard({
      id: 'p35a-ping',
      name: 'Optic',
      kind: 'instant',
      manaCost: mana({ U: 1 }),
      colors: ['U'],
      rarity: 'common',
      set: SET,
      effects: [{ kind: 'drawCards', count: 1, target: { kind: 'noTarget' } }],
    }) as InstantCard;

    const bear = creature('Watchman', 2, 2);
    let cur = setupBoard({
      players: [{ battlefield: [amulet, bear, ISLAND], hand: [opt] }, {}],
    });
    const bearOid = oidOf(cur.state, 'Watchman');
    const optOid = handOidOf(cur.state, 0, 'Optic');

    cur = apply(cur, { type: 'castSpell', player: 0, oid: optOid, targets: [null] });
    cur = passUntilEmpty(cur);

    expect(characteristicsOf(cur.state, bearOid).keywordAbilities.some((k) => k.kind === 'hexproof')).toBe(
      true,
    );
  });
});
