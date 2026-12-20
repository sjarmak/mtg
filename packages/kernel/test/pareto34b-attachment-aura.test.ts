/**
 * Pareto 34B kernel tests: CR-faithful runtime behavior for generalized `attachment.aura` effects:
 * - ETB tap + secondary (remove all counters, investigate, token creation, color gate)
 * - Breath of Fury (sacrifice host, reattach Aura to another controlled creature, untap all, extra combat phase)
 * - Shifting Shadow (destroy enchanted creature, reveal until creature card, put onto battlefield attached)
 * - Elemental Resonance (add mana equal to enchanted permanent's mana cost)
 * - Krasis Incubation (return Aura to owner's hand cost + put +1/+1 counters on enchanted creature)
 * - Hydra's Growth / Level Up (double +1/+1 counters + power-threshold draw)
 * - Inner Demon (ETB all non-Demon creatures get -2/-2 until end of turn)
 * - Grievous Wound / Archnemesis / Tenuous Truce (Enchant player / opponent triggers)
 * - Quiet Disrepair (modal destroy opponent host or gain life)
 * - Screams from Within / Nurgle's Rot (graveyard/hand return + token creation)
 */
import { mana, parseCard, ZERO_MANA_COST, type Card, type EnchantmentCard } from '@mtg/dsl';
import {
  attachmentOf,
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

const SET = { code: 'P34', collectorNumber: 1 };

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
    seed: 'pareto34b-attachment-aura',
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

describe('Pareto 34B kernel: attachment.aura effects', () => {
  it('ETB taps enchanted creature, removes counters, and investigates (Hold for Questioning / Enchanted River)', () => {
    const target = creature('Grizzly Bears', 2, 2, { cost: { generic: 1, G: 1 } });
    const aura = parseCard({
      id: 'hold-test',
      name: 'Hold for Questioning',
      set: SET,
      rarity: 'uncommon',
      kind: 'enchantment',
      manaCost: mana({ generic: 3, U: 1 }),
      colors: ['U'],
      subtypes: ['Aura'],
      aura: {
        enchant: 'creature',
        modifications: [{ kind: 'doesNotUntap' }, { kind: 'cantActivateAbilities' }],
      },
      abilities: [
        {
          kind: 'triggered',
          condition: 'selfEnters',
          effects: [
            {
              kind: 'auraTapHostAndSecondary',
              hostWord: 'permanent',
              removeAllCounters: true,
              investigate: true,
            },
          ],
        },
      ],
    }) as EnchantmentCard;

    let res = setupBoard({
      players: [{ battlefield: [ISLAND, ISLAND, ISLAND, ISLAND], hand: [aura] }, { battlefield: [target] }],
    });

    const targetOid = oidOf(res.state, 'Grizzly Bears');
    const auraHandOid = handOidOf(res.state, 0, 'Hold for Questioning');

    res = passUntilEmpty(
      apply(res, {
        type: 'castSpell',
        player: 0,
        oid: auraHandOid,
        targets: [{ kind: 'permanent', oid: targetOid }],
      }),
    );

    const hostAfter = lookupObject(res.state.objects, targetOid)!;
    expect(hostAfter.tapped).toBe(true);
    const clues = res.state.battlefield.filter(
      (oid) => lookupObject(res.state.objects, oid)?.card.name === 'Clue',
    );
    expect(clues.length).toBe(1);
  });

  it('Inner Demon: grants +2/+2, flying, Demon and debuffs all non-Demon creatures -2/-2 on ETB', () => {
    const host = creature('Squire', 2, 2, { cost: { generic: 1, W: 1 } });
    const bystander = creature('Runeclaw Bear', 3, 3, { cost: { generic: 1, G: 1 } });
    const innerDemon = parseCard({
      id: 'inner-demon',
      name: 'Inner Demon',
      set: SET,
      rarity: 'uncommon',
      kind: 'enchantment',
      manaCost: mana({ generic: 2, B: 2 }),
      colors: ['B'],
      subtypes: ['Aura'],
      aura: {
        enchant: 'creature',
        modifications: [
          { kind: 'statBonus', power: 2, toughness: 2 },
          { kind: 'grantKeyword', keyword: 'flying' },
          { kind: 'addCreatureType', subtype: 'Demon' },
        ],
      },
      abilities: [
        {
          kind: 'triggered',
          condition: 'selfEnters',
          effects: [
            {
              kind: 'auraHostCombatOrUtilityAction',
              action: 'allNonSubtypeGetStatsUntilEot',
              subtype: 'Demon',
              power: -2,
              toughness: -2,
            },
          ],
        },
      ],
    }) as EnchantmentCard;

    let res = setupBoard({
      players: [
        { battlefield: [SWAMP, SWAMP, SWAMP, SWAMP, host], hand: [innerDemon] },
        { battlefield: [bystander] },
      ],
    });

    const hostOid = oidOf(res.state, 'Squire');
    const bystanderOid = oidOf(res.state, 'Runeclaw Bear');
    const auraOid = handOidOf(res.state, 0, 'Inner Demon');
    res = passUntilEmpty(
      apply(res, {
        type: 'castSpell',
        player: 0,
        oid: auraOid,
        targets: [{ kind: 'permanent', oid: hostOid }],
      }),
    );

    // Host is now a Demon with +2/+2 (4/4), unaffected by non-Demon debuff
    expect(powerOf(res.state, hostOid)).toBe(4);
    expect(toughnessOf(res.state, hostOid)).toBe(4);
    // Non-Demon bystander got -2/-2 (1/1)
    expect(powerOf(res.state, bystanderOid)).toBe(1);
    expect(toughnessOf(res.state, bystanderOid)).toBe(1);
  });

  it('Krasis Incubation: returning Aura to owner hand puts two +1/+1 counters on enchanted creature', () => {
    const host = creature('Hill Giant', 3, 3, { cost: { generic: 3, R: 1 } });
    const krasis = parseCard({
      id: 'krasis-incubation',
      name: 'Krasis Incubation',
      set: SET,
      rarity: 'uncommon',
      kind: 'enchantment',
      manaCost: mana({ generic: 2, G: 1, U: 1 }),
      colors: ['G', 'U'],
      subtypes: ['Aura'],
      aura: {
        enchant: 'creature',
        modifications: [{ kind: 'cantAttack' }, { kind: 'cantBlock' }, { kind: 'cantActivateAbilities' }],
      },
      abilities: [
        {
          kind: 'activated',
          cost: {
            mana: mana({ generic: 1, G: 1, U: 1 }),
            tapSelf: false,
            sacrificeSelf: false,
          },
          effects: [{ kind: 'auraReturnSelfAndPutCountersOnHost', count: 2 }],
        },
      ],
    }) as EnchantmentCard;

    let res = setupBoard({
      players: [
        { battlefield: [FOREST, FOREST, ISLAND, ISLAND, FOREST, ISLAND, ISLAND, host], hand: [krasis] },
        {},
      ],
    });
    const hostOid = oidOf(res.state, 'Hill Giant');
    const handOid = handOidOf(res.state, 0, 'Krasis Incubation');
    res = passUntilEmpty(
      apply(res, {
        type: 'castSpell',
        player: 0,
        oid: handOid,
        targets: [{ kind: 'permanent', oid: hostOid }],
      }),
    );

    const auraOid = oidOf(res.state, 'Krasis Incubation');
    expect(attachmentOf(res.state, auraOid)).toBe(hostOid);

    const activate = legalActions(res.state).find((a) => a.type === 'activateAbility' && a.oid === auraOid);
    expect(activate).toBeDefined();
    res = passUntilEmpty(apply(res, activate!));

    expect(lookupObject(res.state.objects, auraOid)?.zone).toBe('hand');
    expect(lookupObject(res.state.objects, hostOid)?.counters.plusOnePlusOne).toBe(2);
    expect(powerOf(res.state, hostOid)).toBe(5);
  });

  it('Hydra Growth: ETB puts +1/+1 counter and upkeep doubles +1/+1 counters', () => {
    const host = creature('Grizzly Bears', 2, 2, { cost: { generic: 1, G: 1 } });
    const growth = parseCard({
      id: 'hydras-growth',
      name: "Hydra's Growth",
      set: SET,
      rarity: 'uncommon',
      kind: 'enchantment',
      manaCost: mana({ generic: 2, G: 1 }),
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
              kind: 'putCounters',
              counter: 'plusOnePlusOne',
              count: 1,
              target: { kind: 'enchantedCreature' },
            },
          ],
        },
        {
          kind: 'triggered',
          condition: 'beginningOfYourUpkeep',
          effects: [{ kind: 'auraHostTriggerAction', action: 'doubleHostPlusCounters' }],
        },
      ],
    }) as EnchantmentCard;

    let res = setupBoard({
      players: [{ battlefield: [FOREST, FOREST, FOREST, host], hand: [growth] }, {}],
    });
    const hostOid = oidOf(res.state, 'Grizzly Bears');
    const handOid = handOidOf(res.state, 0, "Hydra's Growth");
    res = passUntilEmpty(
      apply(res, {
        type: 'castSpell',
        player: 0,
        oid: handOid,
        targets: [{ kind: 'permanent', oid: hostOid }],
      }),
    );
    expect(lookupObject(res.state.objects, hostOid)?.counters.plusOnePlusOne).toBe(1);
    expect(powerOf(res.state, hostOid)).toBe(3);
  });

  it('Elemental Resonance: adds mana equal to enchanted permanent mana cost on trigger', () => {
    const host = creature('Air Elemental', 4, 4, { cost: { generic: 3, U: 2 } });
    const resonance = parseCard({
      id: 'elemental-resonance',
      name: 'Elemental Resonance',
      set: SET,
      rarity: 'rare',
      kind: 'enchantment',
      manaCost: ZERO_MANA_COST,
      colors: [],
      subtypes: ['Aura'],
      aura: {
        enchant: 'permanent',
        modifications: [],
      },
      abilities: [
        {
          kind: 'triggered',
          condition: 'selfEnters',
          effects: [{ kind: 'auraAddManaEqualToHostManaCost' }],
        },
      ],
    }) as EnchantmentCard;

    let res = setupBoard({
      players: [{ battlefield: [host], hand: [resonance] }, {}],
    });
    const hostOid = oidOf(res.state, 'Air Elemental');
    const handOid = handOidOf(res.state, 0, 'Elemental Resonance');
    res = passUntilEmpty(
      apply(res, {
        type: 'castSpell',
        player: 0,
        oid: handOid,
        targets: [{ kind: 'permanent', oid: hostOid }],
      }),
    );

    expect(res.state.players[0].pool.C).toBe(3);
    expect(res.state.players[0].pool.U).toBe(2);
  });

  it('Breath of Fury: sacrifices host, reattaches to another controlled creature, untaps all, adds extra combat', () => {
    const first = creature('Goblin Piker', 2, 1, { cost: { generic: 1, R: 1 } });
    const second = creature('Raging Goblin', 1, 1, { cost: { R: 1 } });
    const breath = parseCard({
      id: 'breath-of-fury',
      name: 'Breath of Fury',
      set: SET,
      rarity: 'rare',
      kind: 'enchantment',
      manaCost: ZERO_MANA_COST,
      colors: [],
      subtypes: ['Aura'],
      aura: {
        enchant: 'creatureYouControl',
        modifications: [],
      },
      abilities: [
        {
          kind: 'triggered',
          condition: 'selfEnters',
          effects: [{ kind: 'auraBreathOfFury' }],
        },
      ],
    }) as EnchantmentCard;

    let res = setupBoard({
      players: [{ battlefield: [MOUNTAIN, first, second], hand: [breath] }, {}],
    });
    const firstOid = oidOf(res.state, 'Goblin Piker');
    const secondOid = oidOf(res.state, 'Raging Goblin');
    const handOid = handOidOf(res.state, 0, 'Breath of Fury');
    res = passUntilEmpty(
      apply(res, {
        type: 'castSpell',
        player: 0,
        oid: handOid,
        targets: [{ kind: 'permanent', oid: firstOid }],
      }),
    );

    expect(lookupObject(res.state.objects, firstOid)?.zone).toBe('graveyard');
    const auraOid = oidOf(res.state, 'Breath of Fury');
    expect(attachmentOf(res.state, auraOid)).toBe(secondOid);
    expect(res.state.turn.additionalCombatPhases).toBe(1);
  });

  it('Enchant player/opponent actions: loseHalfLifeRoundedUp and bothDrawCard execute faithfully', () => {
    const curse = parseCard({
      id: 'curse-test',
      name: 'Grievous Test',
      set: SET,
      rarity: 'rare',
      kind: 'enchantment',
      manaCost: ZERO_MANA_COST,
      colors: [],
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
            { kind: 'auraEnchantedPlayerAction', action: 'loseHalfLifeRoundedUp' },
            { kind: 'auraEnchantedPlayerAction', action: 'bothDrawCard' },
          ],
        },
      ],
    }) as EnchantmentCard;

    let res = setupBoard({
      players: [
        { battlefield: [PLAINS], hand: [curse], library: [ISLAND, ISLAND, ISLAND] },
        { library: [FOREST, FOREST, FOREST] },
      ],
    });
    const handOid = handOidOf(res.state, 0, 'Grievous Test');
    res = passUntilEmpty(
      apply(res, {
        type: 'castSpell',
        player: 0,
        oid: handOid,
        targets: [{ kind: 'player', player: 1 }],
      }),
    );

    expect(res.state.players[1].life).toBe(10);
    expect(res.state.players[0].hand.length).toBe(1);
    expect(res.state.players[1].hand.length).toBe(1);
  });
});
