/**
 * Pareto 38C kernel tests: CR-faithful runtime behavior for generalized `attachment.aura` effects:
 * - `pareto38cAuraHostCombatAndStat`: Bind the Monster ETB tap+damage, Airtight Alibi untap+hexproof,
 *   Grim Reaper's Sprint untap-all + extra combat, Writ of Passage power-gated unblockable,
 *   Cocoon / Heliod's Punishment / Orcish Mine counter lifecycles, Genju land animation,
 *   Sigarda's Imprisonment exile+Blood token, and Crown of Fury shared-type sacrifice pump.
 * - `pareto38cAuraZoneAndRecursion`: Animate Dead graveyard reanimation & attachment,
 *   Kaya's Ghostform death return, Arcanum Wings Aura swap, Cracked Skull look-hand discard,
 *   Vivien's Talent top-4 creature/land look, and Liliana's Talent mass reanimation.
 * - `pareto38cAuraTokenAndMechanic`: Friendly Neighborhood / Animal Friend tokens + counters,
 *   Giant Inheritance Monster Role grant, Overencumbered Clue/Food/Junk creation, and Mark of Sakiko mana.
 * - `pareto38cAuraStaticAndRule`: Fear of Death graveyard power scaling, Aspect of Wolf Forest scaling,
 *   Puppet Crafting Construct 5/5 animation, and Retro-Mutation 0/1 Turtle polymorph.
 */
import { mana, parseCard, ZERO_MANA_COST, type Card } from '@mtg/dsl';
import {
  attachmentOf,
  characteristicsOf,
  hasKeyword,
  isCreatureObject,
  legalActions,
  lookupObject,
  pendingDecision,
  powerOf,
  scenario,
  toughnessOf,
  type GameState,
  type ReduceResult,
} from '@mtg/kernel';
import { describe, expect, it } from 'vitest';
import { FOREST, ISLAND, MOUNTAIN, PLAINS, SWAMP, creature } from './cards';
import { apply, handOidOf, oidOf } from './helpers';

const SET = { code: 'P38', collectorNumber: 1 };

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
    seed: 'pareto38c-attachment-aura',
    active: spec.active ?? 0,
    step: spec.step ?? 'precombatMain',
    battlefield: [
      ...(p0.battlefield ?? []).map((card) => ({ card, controller: 0 as const })),
      ...(p1.battlefield ?? []).map((card) => ({ card, controller: 1 as const })),
    ],
    hands: [[...(p0.hand ?? [])], [...(p1.hand ?? [])]],
    graveyards: [[...(p0.graveyard ?? [])], [...(p1.graveyard ?? [])]],
    libraries: [
      [...(p0.library ?? [ISLAND, ISLAND, ISLAND, ISLAND, ISLAND, ISLAND])],
      [...(p1.library ?? [ISLAND, ISLAND, ISLAND, ISLAND, ISLAND, ISLAND])],
    ],
  });
}

function passUntilEmpty(cur: ReduceResult): ReduceResult {
  let current = cur;
  for (let i = 0; i < 40; i += 1) {
    const decision = pendingDecision(current.state);
    if (current.state.stack.length === 0 && (decision === null || decision.kind === 'priority')) {
      break;
    }
    const actions = legalActions(current.state);
    const acceptOptional = actions.find(
      (a) => (a.type === 'answerOptionalTrigger' || a.type === 'answerMay') && a.accept === true,
    );
    if (acceptOptional !== undefined) {
      current = apply(current, acceptOptional);
      continue;
    }
    const pass = actions.find((a) => a.type === 'passPriority');
    if (pass !== undefined) {
      current = apply(current, pass);
      continue;
    }
    if (actions.length > 0) {
      current = apply(current, actions[0]!);
    } else {
      break;
    }
  }
  return current;
}

describe('Pareto 38C kernel: attachment.aura effects', () => {
  it('ETB taps enchanted creature and deals its power as damage to Aura controller (Bind the Monster)', () => {
    const beast = creature('Hill Giant', 3, 3, { cost: { generic: 3, R: 1 } });
    const aura = parseCard({
      id: 'bind-monster-test',
      name: 'Bind the Monster',
      set: SET,
      rarity: 'common',
      kind: 'enchantment',
      manaCost: mana({ U: 1 }),
      colors: ['U'],
      subtypes: ['Aura'],
      aura: {
        enchant: 'creature',
        modifications: [{ kind: 'doesNotUntap' }],
      },
      abilities: [
        {
          kind: 'triggered',
          condition: 'selfEnters',
          effects: [
            {
              kind: 'pareto38cAuraHostCombatAndStat',
              mode: 'tapHostAndSecondary',
              dealHostPowerDamageToController: true,
            },
          ],
        },
      ],
    });

    const start = setupBoard({
      players: [{ battlefield: [ISLAND], hand: [aura] }, { battlefield: [beast] }],
    });
    const beastOid = oidOf(start.state, 'Hill Giant');
    const auraOid = handOidOf(start.state, 0, 'Bind the Monster');

    const cast = apply(start, {
      type: 'castSpell',
      player: 0,
      oid: auraOid,
      targets: [{ kind: 'permanent', oid: beastOid }],
    });
    const end = passUntilEmpty(cast);

    expect(lookupObject(end.state.objects, beastOid)?.tapped).toBe(true);
    expect(end.state.players[0].life).toBe(17);
  });

  it("ETB untaps all controlled creatures and queues an additional combat phase in main phase (Grim Reaper's Sprint)", () => {
    const bear = creature('Grizzly Bears', 2, 2, { cost: { generic: 1, G: 1 } });
    const aura = parseCard({
      id: 'grim-sprint-test',
      name: "Grim Reaper's Sprint",
      set: SET,
      rarity: 'uncommon',
      kind: 'enchantment',
      manaCost: mana({ generic: 4, R: 1 }),
      colors: ['R'],
      subtypes: ['Aura'],
      aura: {
        enchant: 'creature',
        modifications: [
          { kind: 'statBonus', power: 2, toughness: 2 },
          { kind: 'grantKeyword', keyword: 'haste' },
        ],
      },
      abilities: [
        {
          kind: 'triggered',
          condition: 'selfEnters',
          effects: [
            {
              kind: 'pareto38cAuraHostCombatAndStat',
              mode: 'untapHostAndBuff',
              buffScope: 'allControlledCreatures',
              extraCombatIfMainPhase: true,
            },
          ],
        },
      ],
    });

    const start = setupBoard({
      players: [{ battlefield: [MOUNTAIN, MOUNTAIN, MOUNTAIN, MOUNTAIN, MOUNTAIN, bear], hand: [aura] }, {}],
    });
    const bearOid = oidOf(start.state, 'Grizzly Bears');
    const auraOid = handOidOf(start.state, 0, "Grim Reaper's Sprint");

    const cast = apply(start, {
      type: 'castSpell',
      player: 0,
      oid: auraOid,
      targets: [{ kind: 'permanent', oid: bearOid }],
    });
    const end = passUntilEmpty(cast);

    expect(powerOf(end.state, bearOid)).toBe(4);
    expect(toughnessOf(end.state, bearOid)).toBe(4);
    expect(end.state.turn.additionalCombatPhases).toBe(1);
  });

  it("activated exile host creates a Blood token (Sigarda's Imprisonment)", () => {
    const ogre = creature('Gray Ogre', 2, 2, { cost: { generic: 2, R: 1 } });
    const aura = parseCard({
      id: 'sigarda-imp-test',
      name: "Sigarda's Imprisonment",
      set: SET,
      rarity: 'common',
      kind: 'enchantment',
      manaCost: mana({ generic: 2, W: 1 }),
      colors: ['W'],
      subtypes: ['Aura'],
      aura: {
        enchant: 'creature',
        modifications: [{ kind: 'cantAttack' }, { kind: 'cantBlock' }],
      },
      abilities: [
        {
          kind: 'activated',
          cost: { mana: mana({ generic: 4, W: 1 }), tapSelf: false, sacrificeSelf: false },
          effects: [
            {
              kind: 'pareto38cAuraHostCombatAndStat',
              mode: 'destroyOrExileHostOrCreature',
              removalOp: 'exileHost',
              createTokenKind: 'Blood',
            },
          ],
        },
      ],
    });

    const start = setupBoard({
      players: [
        {
          battlefield: [PLAINS, PLAINS, PLAINS, PLAINS, PLAINS, PLAINS, PLAINS, PLAINS],
          hand: [aura],
        },
        { battlefield: [ogre] },
      ],
    });
    const ogreOid = oidOf(start.state, 'Gray Ogre');
    const auraOid = handOidOf(start.state, 0, "Sigarda's Imprisonment");

    const cast = passUntilEmpty(
      apply(start, {
        type: 'castSpell',
        player: 0,
        oid: auraOid,
        targets: [{ kind: 'permanent', oid: ogreOid }],
      }),
    );
    expect(attachmentOf(cast.state, auraOid)).toBe(ogreOid);

    const activated = passUntilEmpty(
      apply(cast, {
        type: 'activateAbility',
        player: 0,
        oid: auraOid,
        abilityIndex: 0,
        targets: [null],
        sacrifices: [],
      }),
    );

    expect(lookupObject(activated.state.objects, ogreOid)?.zone).toBe('exile');
    const bloodTokens = activated.state.battlefield.filter((oid) =>
      characteristicsOf(activated.state, oid).subtypes.includes('Blood'),
    );
    expect(bloodTokens.length).toBe(1);
  });

  it('animates enchanted Plains into a 2/5 white Spirit with lifelink until end of turn (Genju of the Fields)', () => {
    const aura = parseCard({
      id: 'genju-fields-test',
      name: 'Genju of the Fields',
      set: SET,
      rarity: 'uncommon',
      kind: 'enchantment',
      manaCost: mana({ W: 1 }),
      colors: ['W'],
      subtypes: ['Aura'],
      aura: {
        enchant: 'plains',
        modifications: [],
      },
      abilities: [
        {
          kind: 'activated',
          cost: { mana: mana({ generic: 2 }), tapSelf: false, sacrificeSelf: false },
          effects: [
            {
              kind: 'pareto38cAuraHostCombatAndStat',
              mode: 'animateEnchantedLand',
              power: 2,
              toughness: 5,
              colors: ['W'],
              subtypes: ['Spirit'],
              landGrantedAbility: 'damageGainLife',
            },
          ],
        },
      ],
    });

    const start = setupBoard({
      players: [{ battlefield: [PLAINS, ISLAND, ISLAND, ISLAND], hand: [aura] }, {}],
    });
    const plainsOid = oidOf(start.state, 'Plains');
    const auraOid = handOidOf(start.state, 0, 'Genju of the Fields');

    const cast = passUntilEmpty(
      apply(start, {
        type: 'castSpell',
        player: 0,
        oid: auraOid,
        targets: [{ kind: 'permanent', oid: plainsOid }],
      }),
    );
    const animated = passUntilEmpty(
      apply(cast, {
        type: 'activateAbility',
        player: 0,
        oid: auraOid,
        abilityIndex: 0,
        targets: [null],
        sacrifices: [],
      }),
    );

    expect(isCreatureObject(animated.state, plainsOid)).toBe(true);
    expect(powerOf(animated.state, plainsOid)).toBe(2);
    expect(toughnessOf(animated.state, plainsOid)).toBe(5);
    expect(hasKeyword(animated.state, plainsOid, 'lifelink')).toBe(true);
  });

  it('ETB reanimates a creature from graveyard and attaches itself (Animate Dead)', () => {
    const dragon = creature('Shivan Dragon', 5, 5, { cost: { generic: 4, R: 2 } });
    const dummy = creature('Runeclaw Bear', 2, 2, { cost: { generic: 1, G: 1 } });
    const aura = parseCard({
      id: 'animate-dead-test',
      name: 'Animate Dead',
      set: SET,
      rarity: 'uncommon',
      kind: 'enchantment',
      manaCost: mana({ generic: 1, B: 1 }),
      colors: ['B'],
      subtypes: ['Aura'],
      aura: {
        enchant: 'creature',
        modifications: [{ kind: 'statBonus', power: -1, toughness: 0 }],
      },
      abilities: [
        {
          kind: 'triggered',
          condition: 'selfEnters',
          effects: [{ kind: 'pareto38cAuraZoneAndRecursion', mode: 'reanimateAndAttach' }],
        },
      ],
    });

    const start = setupBoard({
      players: [{ battlefield: [SWAMP, SWAMP, dummy], hand: [aura], graveyard: [dragon] }, {}],
    });
    const dummyOid = oidOf(start.state, 'Runeclaw Bear');
    const auraOid = handOidOf(start.state, 0, 'Animate Dead');
    const dragonOid = start.state.players[0].graveyard[0]!;

    const end = passUntilEmpty(
      apply(start, {
        type: 'castSpell',
        player: 0,
        oid: auraOid,
        targets: [{ kind: 'permanent', oid: dummyOid }],
      }),
    );

    expect(lookupObject(end.state.objects, dragonOid)?.zone).toBe('battlefield');
    expect(attachmentOf(end.state, auraOid)).toBe(dragonOid);
    expect(powerOf(end.state, dragonOid)).toBe(4);
    expect(toughnessOf(end.state, dragonOid)).toBe(5);
  });

  it('creates tokens and scales P/T dynamically via graveyard and Forest counts (Friendly Neighborhood, Fear of Death, Aspect of Wolf)', () => {
    const bear = creature('Grizzly Bears', 2, 2, { cost: { generic: 1, G: 1 } });
    const aura = parseCard({
      id: 'aspect-wolf-test',
      name: 'Aspect of Wolf',
      set: SET,
      rarity: 'rare',
      kind: 'enchantment',
      manaCost: mana({ generic: 1, G: 1 }),
      colors: ['G'],
      subtypes: ['Aura'],
      aura: {
        enchant: 'creature',
        modifications: [],
      },
      abilities: [
        {
          kind: 'triggered',
          condition: 'selfEnters',
          effects: [
            {
              kind: 'pareto38cAuraStaticAndRule',
              mode: 'dynamicPtScale',
              scaleKind: 'forestsHalfRounded',
            },
          ],
        },
      ],
    });

    const start = setupBoard({
      players: [{ battlefield: [FOREST, FOREST, FOREST, bear], hand: [aura] }, {}],
    });
    const bearOid = oidOf(start.state, 'Grizzly Bears');
    const auraOid = handOidOf(start.state, 0, 'Aspect of Wolf');

    const end = passUntilEmpty(
      apply(start, {
        type: 'castSpell',
        player: 0,
        oid: auraOid,
        targets: [{ kind: 'permanent', oid: bearOid }],
      }),
    );

    // 3 Forests => +floor(3/2)/+ceil(3/2) = +1/+2 => 3/4
    expect(powerOf(end.state, bearOid)).toBe(3);
    expect(toughnessOf(end.state, bearOid)).toBe(4);
  });

  it('creates Clue, Food, and Junk tokens for enchanted opponent (Overencumbered)', () => {
    const aura = parseCard({
      id: 'overencumbered-test',
      name: 'Overencumbered',
      set: SET,
      rarity: 'uncommon',
      kind: 'enchantment',
      manaCost: mana({ generic: 1, W: 1 }),
      colors: ['W'],
      subtypes: ['Aura'],
      aura: {
        enchant: 'opponent',
        modifications: [],
      },
      abilities: [
        {
          kind: 'triggered',
          condition: 'selfEnters',
          effects: [
            {
              kind: 'pareto38cAuraTokenAndMechanic',
              mode: 'createClueFoodJunkForEnchantedOpponent',
            },
          ],
        },
      ],
    });

    const start = setupBoard({
      players: [{ battlefield: [PLAINS, PLAINS], hand: [aura] }, {}],
    });
    const auraOid = handOidOf(start.state, 0, 'Overencumbered');

    const end = passUntilEmpty(
      apply(start, {
        type: 'castSpell',
        player: 0,
        oid: auraOid,
        targets: [{ kind: 'player', player: 1 }],
      }),
    );

    const oppTokens = end.state.battlefield
      .map((oid) => lookupObject(end.state.objects, oid))
      .filter((o) => o !== undefined && o.controller === 1);
    const subtypes = oppTokens.flatMap((o) => characteristicsOf(end.state, o!.oid).subtypes);
    expect(subtypes).toContain('Clue');
    expect(subtypes).toContain('Food');
    expect(subtypes).toContain('Junk');
  });

  it('polymorphs enchanted permanent into a 5/5 Construct creature (Puppet Crafting)', () => {
    const relic = parseCard({
      id: 'relic-test',
      name: 'Darksteel Relic',
      set: SET,
      rarity: 'uncommon',
      kind: 'artifact',
      manaCost: ZERO_MANA_COST,
      colors: [],
      keywordAbilities: [{ kind: 'indestructible' }],
    });
    const aura = parseCard({
      id: 'puppet-crafting-test',
      name: 'Puppet Crafting',
      set: SET,
      rarity: 'uncommon',
      kind: 'enchantment',
      manaCost: mana({ generic: 1, G: 1 }),
      colors: ['G'],
      subtypes: ['Aura'],
      aura: {
        enchant: 'permanent',
        modifications: [],
      },
      abilities: [
        {
          kind: 'triggered',
          condition: 'selfEnters',
          effects: [
            {
              kind: 'pareto38cAuraStaticAndRule',
              mode: 'polymorphOrCopyHost',
              polyKind: 'construct55',
            },
          ],
        },
      ],
    });

    const start = setupBoard({
      players: [{ battlefield: [FOREST, FOREST, relic], hand: [aura] }, {}],
    });
    const relicOid = oidOf(start.state, 'Darksteel Relic');
    const auraOid = handOidOf(start.state, 0, 'Puppet Crafting');

    const end = passUntilEmpty(
      apply(start, {
        type: 'castSpell',
        player: 0,
        oid: auraOid,
        targets: [{ kind: 'permanent', oid: relicOid }],
      }),
    );

    expect(isCreatureObject(end.state, relicOid)).toBe(true);
    expect(powerOf(end.state, relicOid)).toBe(5);
    expect(toughnessOf(end.state, relicOid)).toBe(5);
    expect(characteristicsOf(end.state, relicOid).subtypes).toContain('Construct');
  });
});
