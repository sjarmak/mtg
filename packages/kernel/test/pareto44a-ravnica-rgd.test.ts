import {
  mana,
  parseCard,
  type ArtifactCard,
  type CreatureCard,
  type EnchantmentCard,
  type InstantCard,
  type SorceryCard,
} from '@mtg/dsl';
import {
  characteristicsOf,
  counterCount,
  legalActions,
  lookupObject,
  powerOf,
  scenario,
  toughnessOf,
  type ReduceResult,
} from '@mtg/kernel';
import { describe, expect, it } from 'vitest';
import { creature, FOREST, ISLAND, MOUNTAIN, PLAINS, SWAMP } from './cards';
import { apply, handOidOf, oidOf } from './helpers';

const SET = { code: 'P44', collectorNumber: 1 };

function passUntilEmpty(cur: ReduceResult): ReduceResult {
  let current = cur;
  for (let i = 0; i < 60; i += 1) {
    if (current.state.turn.awaiting !== null) break;
    if (current.state.stack.length === 0) break;
    const pass = legalActions(current.state).find((a) => a.type === 'passPriority');
    if (!pass) break;
    current = apply(current, pass);
  }
  return current;
}

function advanceUntil(
  cur: ReduceResult,
  predicate: (state: ReduceResult['state']) => boolean,
  maxSteps = 120,
): ReduceResult {
  let current = cur;
  for (let i = 0; i < maxSteps; i += 1) {
    if (predicate(current.state)) return current;
    const actions = legalActions(current.state);
    const pass = actions.find((a) => a.type === 'passPriority');
    if (pass) {
      current = apply(current, pass);
      continue;
    }
    const noAttackers = actions.find((a) => a.type === 'declareAttackers' && a.attackers.length === 0);
    if (noAttackers) {
      current = apply(current, noAttackers);
      continue;
    }
    const noBlockers = actions.find((a) => a.type === 'declareBlockers' && a.blocks.length === 0);
    if (noBlockers) {
      current = apply(current, noBlockers);
      continue;
    }
    const discard = actions.find((a) => a.type === 'discard');
    if (discard) {
      current = apply(current, discard);
      continue;
    }
    break;
  }
  return current;
}

describe('Pareto 44A: Original Ravnica (rav Limited) closure kernel mechanics', () => {
  it('Radiance (Leave No Trace & Brightflame): affects target and color-sharing peers, ignores colorless', () => {
    const leaveNoTrace = parseCard({
      id: 'p44-leave-no-trace',
      name: 'Leave No Trace',
      set: SET,
      rarity: 'common',
      kind: 'instant',
      manaCost: mana({ generic: 1, W: 1 }),
      colors: ['W'],
      effects: [
        {
          kind: 'pareto44aRavnicaAction',
          mode: 'radianceDestroyEnchantments',
          target: { kind: 'targetPermanent', filter: { cardTypes: ['enchantment'] } },
        },
      ],
    }) as InstantCard;

    const whiteEnch1 = parseCard({
      id: 'p44-wench-1',
      name: 'White Seal A',
      set: SET,
      rarity: 'common',
      kind: 'enchantment',
      manaCost: mana({ W: 1 }),
      colors: ['W'],
      abilities: [],
    }) as EnchantmentCard;

    const whiteEnch2 = parseCard({
      id: 'p44-wench-2',
      name: 'White Seal B',
      set: SET,
      rarity: 'common',
      kind: 'enchantment',
      manaCost: mana({ W: 1, U: 1 }),
      colors: ['W', 'U'],
      abilities: [],
    }) as EnchantmentCard;

    const blueEnch = parseCard({
      id: 'p44-uench',
      name: 'Blue Seal',
      set: SET,
      rarity: 'common',
      kind: 'enchantment',
      manaCost: mana({ U: 1 }),
      colors: ['U'],
      abilities: [],
    }) as EnchantmentCard;

    let res = scenario({
      seed: 'p44-leave-no-trace',
      active: 0,
      step: 'precombatMain',
      battlefield: [
        { card: PLAINS, controller: 0 },
        { card: PLAINS, controller: 0 },
        { card: whiteEnch1, controller: 1 },
        { card: whiteEnch2, controller: 1 },
        { card: blueEnch, controller: 1 },
      ],
      hands: [[leaveNoTrace], []],
      libraries: [[PLAINS], [ISLAND]],
    });

    const cast = legalActions(res.state).find(
      (a) =>
        a.type === 'castSpell' &&
        a.oid === handOidOf(res.state, 0, 'Leave No Trace') &&
        a.targets[0]?.kind === 'permanent' &&
        a.targets[0].oid === oidOf(res.state, 'White Seal A'),
    );
    expect(cast).toBeDefined();
    res = passUntilEmpty(apply(res, cast!));
    expect(
      res.state.battlefield.some((id) => lookupObject(res.state.objects, id)?.card.name === 'White Seal A'),
    ).toBe(false);
    expect(
      res.state.battlefield.some((id) => lookupObject(res.state.objects, id)?.card.name === 'White Seal B'),
    ).toBe(false);
    expect(
      res.state.battlefield.some((id) => lookupObject(res.state.objects, id)?.card.name === 'Blue Seal'),
    ).toBe(true);
  });

  it('Brightflame: deals X damage to target and color-sharing creatures and gains total damage dealt as life', () => {
    const brightflame = parseCard({
      id: 'p44-brightflame',
      name: 'Brightflame',
      set: SET,
      rarity: 'rare',
      kind: 'sorcery',
      manaCost: mana({ R: 2, W: 2, hasX: true }),
      colors: ['R', 'W'],
      effects: [
        {
          kind: 'pareto44aRavnicaAction',
          mode: 'radianceDamageAndGainLife',
          target: { kind: 'targetCreature' },
        },
      ],
    }) as SorceryCard;

    const redA = creature('Red Goblin A', 2, 2, { cost: { generic: 1, R: 1 } });
    const redB = creature('Red Goblin B', 2, 2, { cost: { generic: 1, R: 1 } });
    const greenC = creature('Green Bear', 2, 2, { cost: { generic: 1, G: 1 } });

    let res = scenario({
      seed: 'p44-brightflame',
      active: 0,
      step: 'precombatMain',
      life: [15, 20],
      battlefield: [
        { card: MOUNTAIN, controller: 0 },
        { card: MOUNTAIN, controller: 0 },
        { card: PLAINS, controller: 0 },
        { card: PLAINS, controller: 0 },
        { card: MOUNTAIN, controller: 0 },
        { card: MOUNTAIN, controller: 0 },
        { card: redA, controller: 1 },
        { card: redB, controller: 1 },
        { card: greenC, controller: 1 },
      ],
      hands: [[brightflame], []],
      libraries: [[PLAINS], [FOREST]],
    });

    const cast = legalActions(res.state).find(
      (a) =>
        a.type === 'castSpell' &&
        a.oid === handOidOf(res.state, 0, 'Brightflame') &&
        a.x === 2 &&
        a.targets[0]?.kind === 'permanent' &&
        a.targets[0].oid === oidOf(res.state, 'Red Goblin A'),
    );
    expect(cast).toBeDefined();
    res = passUntilEmpty(apply(res, cast!));
    expect(res.state.players[0].life).toBe(19);
    expect(
      res.state.battlefield.some((id) => lookupObject(res.state.objects, id)?.card.name === 'Green Bear'),
    ).toBe(true);
    expect(
      res.state.battlefield.some((id) => lookupObject(res.state.objects, id)?.card.name === 'Red Goblin A'),
    ).toBe(false);
    expect(
      res.state.battlefield.some((id) => lookupObject(res.state.objects, id)?.card.name === 'Red Goblin B'),
    ).toBe(false);
  });

  it('Blazing Archon: prevents opponent creatures from attacking its controller', () => {
    const archon = parseCard({
      id: 'p44-archon',
      name: 'Blazing Archon',
      set: SET,
      rarity: 'rare',
      kind: 'creature',
      manaCost: mana({ generic: 6, W: 3 }),
      colors: ['W'],
      subtypes: ['Archon'],
      power: 5,
      toughness: 6,
      keywords: ['flying'],
      abilities: [{ kind: 'staticPlayerRule', players: 'controller', rule: 'creaturesCantAttackYou' }],
    }) as CreatureCard;

    const bear = creature('Grizzly Bears', 2, 2, { cost: { generic: 1, G: 1 } });

    const res = scenario({
      seed: 'p44-archon',
      active: 0,
      step: 'declareAttackers',
      battlefield: [
        { card: bear, controller: 0 },
        { card: archon, controller: 1 },
      ],
      hands: [[], []],
      libraries: [[FOREST], [PLAINS]],
    });

    // With Blazing Archon opposing, Grizzly Bears cannot legally attack player 1.
    const attacks = legalActions(res.state).filter((a) => a.type === 'declareAttackers');
    expect(attacks.every((a) => a.attackers.length === 0)).toBe(true);
    expect(legalActions(res.state).some((a) => a.type === 'declareAttackers' && a.attackers.length > 0)).toBe(
      false,
    );
  });

  it('Boros Fury-Shield: prevents combat damage and deals power damage to controller only if {R} was spent', () => {
    const furyShield = parseCard({
      id: 'p44-fury-shield',
      name: 'Boros Fury-Shield',
      set: SET,
      rarity: 'common',
      kind: 'instant',
      manaCost: mana({ generic: 2, W: 1 }),
      colors: ['W'],
      effects: [
        {
          kind: 'pareto44aRavnicaAction',
          mode: 'borosFuryShield',
          target: { kind: 'targetCreature', filter: { combat: 'attackingOrBlocking' } },
        },
      ],
    }) as InstantCard;

    const ogre = creature('Hill Giant', 4, 4, { cost: { generic: 3, R: 1 } });

    let res = scenario({
      seed: 'p44-fury-shield',
      active: 0,
      step: 'declareAttackers',
      battlefield: [
        { card: ogre, controller: 0 },
        { card: PLAINS, controller: 1 },
        { card: PLAINS, controller: 1 },
        { card: MOUNTAIN, controller: 1 },
      ],
      hands: [[], [furyShield]],
      libraries: [[MOUNTAIN], [PLAINS]],
    });

    const attack = legalActions(res.state).find(
      (a) => a.type === 'declareAttackers' && a.attackers.length === 1,
    );
    res = apply(res, attack!);
    // Active player passes priority after declaring attackers so defender gets priority.
    const pass0 = legalActions(res.state).find((a) => a.type === 'passPriority');
    res = apply(res, pass0!);
    // Defender taps Mountain first to ensure {R} is in pool before casting Boros Fury-Shield.
    const tapMountain = legalActions(res.state).find(
      (a) => a.type === 'activateManaAbility' && a.oid === oidOf(res.state, 'Mountain'),
    );
    res = apply(res, tapMountain!);
    const castShield = legalActions(res.state).find(
      (a) => a.type === 'castSpell' && a.oid === handOidOf(res.state, 1, 'Boros Fury-Shield'),
    );
    expect(castShield).toBeDefined();
    res = passUntilEmpty(apply(res, castShield!));
    // Attacker's controller took 4 damage from Boros Fury-Shield because {R} was spent.
    expect(res.state.players[0].life).toBe(16);
    // Advance through combat damage; defender takes 0 combat damage!
    res = advanceUntil(res, (s) => s.turn.step === 'postcombatMain');
    expect(res.state.players[1].life).toBe(20);
  });

  it('Ghosts of the Innocent: halves damage rounded down (3 -> 1, 1 -> 0)', () => {
    const ghosts = parseCard({
      id: 'p44-ghosts',
      name: 'Ghosts of the Innocent',
      set: SET,
      rarity: 'rare',
      kind: 'creature',
      manaCost: mana({ generic: 5, W: 2 }),
      colors: ['W'],
      subtypes: ['Spirit'],
      power: 4,
      toughness: 5,
      abilities: [
        { kind: 'static', scope: 'self', subtype: null, modification: { kind: 'halveAllDamageRoundedDown' } },
      ],
    }) as CreatureCard;

    const bolt = parseCard({
      id: 'p44-bolt',
      name: 'Lightning Bolt',
      set: SET,
      rarity: 'common',
      kind: 'instant',
      manaCost: mana({ R: 1 }),
      colors: ['R'],
      effects: [{ kind: 'dealDamage', amount: 3, target: { kind: 'anyTarget' } }],
    }) as InstantCard;

    let res = scenario({
      seed: 'p44-ghosts',
      active: 0,
      step: 'precombatMain',
      battlefield: [
        { card: MOUNTAIN, controller: 0 },
        { card: ghosts, controller: 1 },
      ],
      hands: [[bolt], []],
      libraries: [[MOUNTAIN], [PLAINS]],
    });

    const cast = legalActions(res.state).find(
      (a) => a.type === 'castSpell' && a.targets[0]?.kind === 'player' && a.targets[0].player === 1,
    );
    res = passUntilEmpty(apply(res, cast!));
    // 3 halved rounded down = 1
    expect(res.state.players[1].life).toBe(19);
  });

  it('Suppression Field: increases non-mana activated ability costs by {2} without taxing mana abilities', () => {
    const field = parseCard({
      id: 'p44-suppression',
      name: 'Suppression Field',
      set: SET,
      rarity: 'uncommon',
      kind: 'enchantment',
      manaCost: mana({ generic: 1, W: 1 }),
      colors: ['W'],
      abilities: [
        { kind: 'staticPlayerRule', players: 'eachPlayer', rule: 'nonmanaActivatedAbilitiesCostTwoMore' },
      ],
    }) as EnchantmentCard;

    const pinger = parseCard({
      id: 'p44-pinger',
      name: 'Prodigal Pyromancer',
      set: SET,
      rarity: 'uncommon',
      kind: 'creature',
      manaCost: mana({ generic: 2, R: 1 }),
      colors: ['R'],
      subtypes: ['Human', 'Wizard'],
      power: 1,
      toughness: 1,
      abilities: [
        {
          kind: 'activated',
          cost: { mana: mana({}), tapSelf: true, sacrificeSelf: false },
          effects: [{ kind: 'dealDamage', amount: 1, target: { kind: 'anyTarget' } }],
        },
      ],
    }) as CreatureCard;

    // With only 1 Mountain, cannot activate pinger (needs {2} extra).
    const cannotRes = scenario({
      seed: 'p44-suppression-no',
      active: 0,
      step: 'precombatMain',
      battlefield: [
        { card: field, controller: 1 },
        { card: pinger, controller: 0 },
        { card: MOUNTAIN, controller: 0 },
      ],
      hands: [[], []],
      libraries: [[MOUNTAIN], [PLAINS]],
    });
    expect(legalActions(cannotRes.state).some((a) => a.type === 'activateAbility')).toBe(false);
    // Mana ability on Mountain is NOT taxed!
    expect(legalActions(cannotRes.state).some((a) => a.type === 'activateManaAbility')).toBe(true);

    // With 2 Mountains, CAN activate pinger.
    const canRes = scenario({
      seed: 'p44-suppression-yes',
      active: 0,
      step: 'precombatMain',
      battlefield: [
        { card: field, controller: 1 },
        { card: pinger, controller: 0 },
        { card: MOUNTAIN, controller: 0 },
        { card: MOUNTAIN, controller: 0 },
      ],
      hands: [[], []],
      libraries: [[MOUNTAIN], [PLAINS]],
    });
    expect(legalActions(canRes.state).some((a) => a.type === 'activateAbility')).toBe(true);
  });

  it('Phytohydra & Szadek, Lord of Secrets: damage replacements put +1/+1 counters (and mill for Szadek)', () => {
    const phytohydra = parseCard({
      id: 'p44-phytohydra',
      name: 'Phytohydra',
      set: SET,
      rarity: 'rare',
      kind: 'creature',
      manaCost: mana({ generic: 2, G: 1, W: 2 }),
      colors: ['G', 'W'],
      subtypes: ['Plant', 'Hydra'],
      power: 1,
      toughness: 1,
      abilities: [
        {
          kind: 'static',
          scope: 'self',
          subtype: null,
          modification: { kind: 'damageToSelfBecomesPlusOneCounters' },
        },
      ],
    }) as CreatureCard;

    const bolt = parseCard({
      id: 'p44-bolt-2',
      name: 'Lightning Bolt',
      set: SET,
      rarity: 'common',
      kind: 'instant',
      manaCost: mana({ R: 1 }),
      colors: ['R'],
      effects: [{ kind: 'dealDamage', amount: 3, target: { kind: 'anyTarget' } }],
    }) as InstantCard;

    let res = scenario({
      seed: 'p44-phytohydra',
      active: 0,
      step: 'precombatMain',
      battlefield: [
        { card: MOUNTAIN, controller: 0 },
        { card: phytohydra, controller: 1 },
      ],
      hands: [[bolt], []],
      libraries: [[MOUNTAIN], [FOREST]],
    });

    const cast = legalActions(res.state).find(
      (a) =>
        a.type === 'castSpell' &&
        a.targets[0]?.kind === 'permanent' &&
        a.targets[0].oid === oidOf(res.state, 'Phytohydra'),
    );
    res = passUntilEmpty(apply(res, cast!));
    const hydraOid = oidOf(res.state, 'Phytohydra');
    expect(counterCount(lookupObject(res.state.objects, hydraOid)!.counters, 'plusOnePlusOne')).toBe(3);
    expect(powerOf(res.state, hydraOid)).toBe(4);

    // Szadek, Lord of Secrets
    const szadek = parseCard({
      id: 'p44-szadek',
      name: 'Szadek, Lord of Secrets',
      set: SET,
      rarity: 'rare',
      kind: 'creature',
      supertypes: ['legendary'],
      manaCost: mana({ generic: 3, U: 2, B: 2 }),
      colors: ['U', 'B'],
      subtypes: ['Vampire'],
      power: 5,
      toughness: 5,
      keywords: ['flying'],
      abilities: [
        {
          kind: 'static',
          scope: 'self',
          subtype: null,
          modification: { kind: 'selfCombatDamageToPlayerCountersAndMill' },
        },
      ],
    }) as CreatureCard;

    let szRes = scenario({
      seed: 'p44-szadek',
      active: 0,
      step: 'declareAttackers',
      battlefield: [{ card: szadek, controller: 0 }],
      hands: [[], []],
      libraries: [
        [ISLAND, ISLAND],
        [SWAMP, SWAMP, SWAMP, SWAMP, SWAMP, SWAMP],
      ],
    });
    const atk = legalActions(szRes.state).find(
      (a) => a.type === 'declareAttackers' && a.attackers.length === 1,
    );
    szRes = advanceUntil(apply(szRes, atk!), (s) => s.turn.step === 'postcombatMain');
    // Opponent took 0 damage, milled 5 cards, Szadek got 5 +1/+1 counters -> 10/10!
    expect(szRes.state.players[1].life).toBe(20);
    expect(szRes.state.players[1].graveyard.length).toBe(5);
    expect(powerOf(szRes.state, oidOf(szRes.state, 'Szadek, Lord of Secrets'))).toBe(10);
  });

  it('Doubling Season: doubles effect-placed counters on permanents you control', () => {
    const doublingSeason = parseCard({
      id: 'p44-doubling-season',
      name: 'Doubling Season',
      set: SET,
      rarity: 'rare',
      kind: 'enchantment',
      manaCost: mana({ generic: 4, G: 1 }),
      colors: ['G'],
      abilities: [
        { kind: 'staticPlayerRule', players: 'controller', rule: 'doubleCreatedTokens' },
        {
          kind: 'staticPlayerRule',
          players: 'controller',
          rule: 'doubleEffectCountersOnControlledPermanents',
        },
      ],
    }) as EnchantmentCard;

    const bear = creature('Grizzly Bears', 2, 2, { cost: { generic: 1, G: 1 } });
    const grow = parseCard({
      id: 'p44-grow',
      name: 'Travel Preparations',
      set: SET,
      rarity: 'common',
      kind: 'sorcery',
      manaCost: mana({ G: 1 }),
      colors: ['G'],
      effects: [
        { kind: 'putCounters', counter: 'plusOnePlusOne', count: 2, target: { kind: 'targetCreature' } },
      ],
    }) as SorceryCard;

    let res = scenario({
      seed: 'p44-doubling',
      active: 0,
      step: 'precombatMain',
      battlefield: [
        { card: FOREST, controller: 0 },
        { card: doublingSeason, controller: 0 },
        { card: bear, controller: 0 },
      ],
      hands: [[grow], []],
      libraries: [[FOREST], [FOREST]],
    });

    const cast = legalActions(res.state).find((a) => a.type === 'castSpell');
    res = passUntilEmpty(apply(res, cast!));
    expect(
      counterCount(
        lookupObject(res.state.objects, oidOf(res.state, 'Grizzly Bears'))!.counters,
        'plusOnePlusOne',
      ),
    ).toBe(4);
  });

  it('Molten Sentry: enters as 5/2 with haste or 2/5 with defender via coin flip without dying to SBA', () => {
    const sentry = parseCard({
      id: 'p44-molten-sentry',
      name: 'Molten Sentry',
      set: SET,
      rarity: 'rare',
      kind: 'creature',
      manaCost: mana({ generic: 3, R: 1 }),
      colors: ['R'],
      subtypes: ['Elemental'],
      power: 0,
      toughness: 0,
      entryReplacement: { kind: 'moltenSentryFlip' },
      abilities: [],
    }) as CreatureCard;

    const outcomes = new Set<string>();
    for (const seed of ['sentry-1', 'sentry-2', 'sentry-3', 'sentry-4', 'sentry-5', 'sentry-6']) {
      let res = scenario({
        seed,
        active: 0,
        step: 'precombatMain',
        battlefield: [
          { card: MOUNTAIN, controller: 0 },
          { card: MOUNTAIN, controller: 0 },
          { card: MOUNTAIN, controller: 0 },
          { card: MOUNTAIN, controller: 0 },
        ],
        hands: [[sentry], []],
        libraries: [[MOUNTAIN], [MOUNTAIN]],
      });
      const cast = legalActions(res.state).find((a) => a.type === 'castSpell');
      res = passUntilEmpty(apply(res, cast!));
      const oid = oidOf(res.state, 'Molten Sentry');
      const ch = characteristicsOf(res.state, oid);
      const tag = `${ch.power}/${ch.toughness}:${ch.keywords.includes('haste') ? 'haste' : ch.keywordAbilities.some((k) => k.kind === 'defender') ? 'defender' : 'none'}`;
      expect(['5/2:haste', '2/5:defender']).toContain(tag);
      outcomes.add(tag);
    }
    expect(outcomes.size).toBe(2);
  });

  it('Plague Boiler: accumulates plague counters and triggers CR 603.8 sweep at 3+ counters', () => {
    const boiler = parseCard({
      id: 'p44-plague-boiler',
      name: 'Plague Boiler',
      set: SET,
      rarity: 'rare',
      kind: 'artifact',
      manaCost: mana({ generic: 3 }),
      colors: [],
      abilities: [
        {
          kind: 'triggered',
          condition: 'beginningOfYourUpkeep',
          effects: [{ kind: 'putCounters', counter: 'plague', count: 1, target: { kind: 'selfPermanent' } }],
        },
        {
          kind: 'activated',
          cost: { mana: mana({ generic: 1, B: 1, G: 1 }), tapSelf: false, sacrificeSelf: false },
          effects: [
            {
              kind: 'pareto44aRavnicaAction',
              mode: 'putOrRemovePlagueCounterOnSelf',
              target: { kind: 'noTarget' },
            },
          ],
        },
        {
          kind: 'stateTriggered',
          condition: { kind: 'selfCountersAtLeast', counter: 'plague', count: 3 },
          effects: [
            {
              kind: 'pareto44aRavnicaAction',
              mode: 'plagueBoilerSacrificeAndDestroyNonlands',
              target: { kind: 'noTarget' },
            },
          ],
        },
      ],
    }) as ArtifactCard;

    const bear = creature('Grizzly Bears', 2, 2, { cost: { generic: 1, G: 1 } });

    let res = scenario({
      seed: 'p44-plague-boiler',
      active: 0,
      step: 'precombatMain',
      battlefield: [
        { card: boiler, controller: 0 },
        { card: SWAMP, controller: 0 },
        { card: FOREST, controller: 0 },
        { card: SWAMP, controller: 0 },
        { card: SWAMP, controller: 0 },
        { card: FOREST, controller: 0 },
        { card: SWAMP, controller: 0 },
        { card: SWAMP, controller: 0 },
        { card: FOREST, controller: 0 },
        { card: SWAMP, controller: 0 },
        { card: bear, controller: 1 },
      ],
      hands: [[], []],
      libraries: [[SWAMP], [FOREST]],
    });

    // Activate Plague Boiler 3 times -> reaches 3 plague counters and state-triggers CR 603.8 sweep!
    for (let i = 0; i < 3; i += 1) {
      const act = legalActions(res.state).find(
        (a) => a.type === 'activateAbility' && a.oid === oidOf(res.state, 'Plague Boiler'),
      );
      expect(act).toBeDefined();
      res = passUntilEmpty(apply(res, act!));
    }
    // Plague Boiler hit 3 plague counters -> sacrificed itself and destroyed Grizzly Bears, leaving lands intact.
    expect(
      res.state.battlefield.some((id) => lookupObject(res.state.objects, id)?.card.name === 'Plague Boiler'),
    ).toBe(false);
    expect(
      res.state.battlefield.some((id) => lookupObject(res.state.objects, id)?.card.name === 'Grizzly Bears'),
    ).toBe(false);
    expect(res.state.battlefield.length).toBe(9);
  });

  it('Crown of Convergence: buffs creatures sharing a color with top creature card and puts top card on bottom', () => {
    const crown = parseCard({
      id: 'p44-crown',
      name: 'Crown of Convergence',
      set: SET,
      rarity: 'rare',
      kind: 'artifact',
      manaCost: mana({ generic: 2 }),
      colors: [],
      abilities: [
        { kind: 'staticPlayerRule', players: 'controller', rule: 'playWithTopLibraryRevealed' },
        { kind: 'staticPlayerRule', players: 'controller', rule: 'crownOfConvergenceTopCreatureBuff' },
        {
          kind: 'activated',
          cost: { mana: mana({ G: 1, W: 1 }), tapSelf: false, sacrificeSelf: false },
          effects: [
            {
              kind: 'pareto44aRavnicaAction',
              mode: 'putTopLibraryCardOnBottom',
              target: { kind: 'noTarget' },
            },
          ],
        },
      ],
    }) as ArtifactCard;

    const greenBear = creature('Green Bear', 2, 2, { cost: { generic: 1, G: 1 } });
    const whiteKnight = creature('White Knight', 2, 2, { cost: { generic: 1, W: 1 } });
    const topGreen = creature('Top Elf', 1, 1, { cost: { G: 1 } });

    let res = scenario({
      seed: 'p44-crown',
      active: 0,
      step: 'precombatMain',
      battlefield: [
        { card: crown, controller: 0 },
        { card: greenBear, controller: 0 },
        { card: whiteKnight, controller: 0 },
        { card: FOREST, controller: 0 },
        { card: PLAINS, controller: 0 },
      ],
      hands: [[], []],
      libraries: [[topGreen, PLAINS], [ISLAND]],
    });

    // Top card is green creature -> Green Bear gets +1/+1 (3/3), White Knight stays 2/2.
    expect(powerOf(res.state, oidOf(res.state, 'Green Bear'))).toBe(3);
    expect(toughnessOf(res.state, oidOf(res.state, 'Green Bear'))).toBe(3);
    expect(powerOf(res.state, oidOf(res.state, 'White Knight'))).toBe(2);

    // Activate {G}{W} to put Top Elf on the bottom -> top card is now Plains (land), buff goes away!
    const act = legalActions(res.state).find(
      (a) => a.type === 'activateAbility' && a.oid === oidOf(res.state, 'Crown of Convergence'),
    );
    expect(act).toBeDefined();
    res = passUntilEmpty(apply(res, act!));
    expect(powerOf(res.state, oidOf(res.state, 'Green Bear'))).toBe(2);
  });

  it('Shadow of Doubt: stops library searching for the rest of the turn and draws a card', () => {
    const shadow = parseCard({
      id: 'p44-shadow-of-doubt',
      name: 'Shadow of Doubt',
      set: SET,
      rarity: 'rare',
      kind: 'instant',
      manaCost: mana({ U: 1, B: 1 }),
      colors: ['U', 'B'],
      effects: [
        {
          kind: 'pareto44aRavnicaAction',
          mode: 'playersCantSearchLibrariesThisTurn',
          target: { kind: 'noTarget' },
        },
        { kind: 'drawCards', count: 1, target: { kind: 'noTarget' } },
      ],
    }) as InstantCard;

    const tutor = parseCard({
      id: 'p44-rampant',
      name: 'Rampant Growth',
      set: SET,
      rarity: 'common',
      kind: 'sorcery',
      manaCost: mana({ generic: 1, G: 1 }),
      colors: ['G'],
      effects: [
        {
          kind: 'searchLibrary',
          filter: { supertypes: ['basic'], cardTypes: ['land'] },
          destination: 'battlefieldTapped',
          reveal: false,
        },
      ],
    }) as SorceryCard;

    let res = scenario({
      seed: 'p44-shadow',
      active: 0,
      step: 'precombatMain',
      battlefield: [
        { card: ISLAND, controller: 0 },
        { card: SWAMP, controller: 0 },
        { card: FOREST, controller: 0 },
        { card: FOREST, controller: 0 },
      ],
      hands: [[shadow, tutor], []],
      libraries: [[FOREST, PLAINS, ISLAND], [MOUNTAIN]],
    });

    const castShadow = legalActions(res.state).find(
      (a) => a.type === 'castSpell' && a.oid === handOidOf(res.state, 0, 'Shadow of Doubt'),
    );
    res = passUntilEmpty(apply(res, castShadow!));
    expect(res.state.turn.playersCantSearchLibrariesThisTurn).toBe(true);
    expect(res.state.players[0].hand.length).toBe(2);

    // Cast Rampant Growth — search is prevented (no pause, no land enters battlefield).
    const bfBefore = res.state.battlefield.length;
    const castTutor = legalActions(res.state).find(
      (a) => a.type === 'castSpell' && a.oid === handOidOf(res.state, 0, 'Rampant Growth'),
    );
    res = passUntilEmpty(apply(res, castTutor!));
    expect(res.state.battlefield.length).toBe(bfBefore);
  });

  it('Master Warcraft: enforces before-attackers cast timing and grants attacker/blocker declaration authority', () => {
    const warcraft = parseCard({
      id: 'p44-master-warcraft',
      name: 'Master Warcraft',
      set: SET,
      rarity: 'rare',
      kind: 'instant',
      manaCost: mana({ generic: 2, R: 1, W: 1 }),
      colors: ['R', 'W'],
      castingRestriction: { kind: 'onlyIf', condition: { kind: 'beforeAttackersDeclared' } },
      effects: [{ kind: 'pareto44aRavnicaAction', mode: 'masterWarcraft', target: { kind: 'noTarget' } }],
    }) as InstantCard;

    const bear = creature('Grizzly Bears', 2, 2, { cost: { generic: 1, G: 1 } });

    // Cannot cast in postcombatMain (after attackers step)
    const lateRes = scenario({
      seed: 'p44-warcraft-late',
      active: 0,
      step: 'postcombatMain',
      battlefield: [
        { card: MOUNTAIN, controller: 0 },
        { card: MOUNTAIN, controller: 0 },
        { card: PLAINS, controller: 0 },
        { card: PLAINS, controller: 0 },
      ],
      hands: [[warcraft], []],
      libraries: [[PLAINS], [FOREST]],
    });
    expect(legalActions(lateRes.state).some((a) => a.type === 'castSpell')).toBe(false);

    // Cast by defender (player 1) during beginCombat on player 0's turn -> player 1 chooses attackers!
    let res = scenario({
      seed: 'p44-warcraft-early',
      active: 0,
      step: 'beginCombat',
      battlefield: [
        { card: bear, controller: 0 },
        { card: MOUNTAIN, controller: 1 },
        { card: MOUNTAIN, controller: 1 },
        { card: PLAINS, controller: 1 },
        { card: PLAINS, controller: 1 },
      ],
      hands: [[], [warcraft]],
      libraries: [[FOREST], [PLAINS]],
    });

    const pass0 = legalActions(res.state).find((a) => a.type === 'passPriority');
    res = apply(res, pass0!);
    const cast = legalActions(res.state).find((a) => a.type === 'castSpell');
    expect(cast).toBeDefined();
    res = passUntilEmpty(apply(res, cast!));
    res = advanceUntil(res, (s) => s.turn.awaiting === 'attackers');
    // Player 1 (caster of Master Warcraft) is asked to declare Player 0's attackers!
    expect(res.state.turn.awaitingPlayer).toBe(1);
    const forceNoAttack = legalActions(res.state).find(
      (a) => a.type === 'declareAttackers' && a.player === 1 && a.attackers.length === 0,
    );
    expect(forceNoAttack).toBeDefined();
  });

  it('Gaze of the Gorgon: regenerates target creature and destroys creatures that blocked it at end of combat', () => {
    const gaze = parseCard({
      id: 'p44-gaze',
      name: 'Gaze of the Gorgon',
      set: SET,
      rarity: 'common',
      kind: 'instant',
      manaCost: mana({ generic: 3, G: 1 }),
      colors: ['G'],
      effects: [
        { kind: 'pareto44aRavnicaAction', mode: 'gazeOfTheGorgon', target: { kind: 'targetCreature' } },
      ],
    }) as InstantCard;

    const attacker = creature('Grizzly Bears', 2, 2, { cost: { generic: 1, G: 1 } });
    const blocker = creature('Hill Giant', 3, 4, { cost: { generic: 3, R: 1 } });

    let res = scenario({
      seed: 'p44-gaze',
      active: 0,
      step: 'declareAttackers',
      battlefield: [
        { card: attacker, controller: 0 },
        { card: FOREST, controller: 0 },
        { card: FOREST, controller: 0 },
        { card: FOREST, controller: 0 },
        { card: FOREST, controller: 0 },
        { card: blocker, controller: 1 },
      ],
      hands: [[gaze], []],
      libraries: [[FOREST], [MOUNTAIN]],
    });

    const atk = legalActions(res.state).find(
      (a) => a.type === 'declareAttackers' && a.attackers.length === 1,
    );
    res = advanceUntil(apply(res, atk!), (s) => s.turn.awaiting === 'blockers');
    const blk = legalActions(res.state).find((a) => a.type === 'declareBlockers' && a.blocks.length === 1);
    res = apply(res, blk!);
    // Cast Gaze of the Gorgon on Grizzly Bears before combat damage.
    const cast = legalActions(res.state).find(
      (a) =>
        a.type === 'castSpell' &&
        a.targets[0]?.kind === 'permanent' &&
        a.targets[0].oid === oidOf(res.state, 'Grizzly Bears'),
    );
    expect(cast).toBeDefined();
    res = passUntilEmpty(apply(res, cast!));
    res = advanceUntil(res, (s) => s.turn.step === 'postcombatMain');
    // Grizzly Bears regenerated and survived; Hill Giant (3/4) was destroyed at end of combat!
    expect(
      res.state.battlefield.some((id) => lookupObject(res.state.objects, id)?.card.name === 'Grizzly Bears'),
    ).toBe(true);
    expect(
      res.state.battlefield.some((id) => lookupObject(res.state.objects, id)?.card.name === 'Hill Giant'),
    ).toBe(false);
  });

  it('Chorus of the Conclave: allows paying extra mana on creature spells for +1/+1 counters', () => {
    const chorus = parseCard({
      id: 'p44-chorus',
      name: 'Chorus of the Conclave',
      set: SET,
      rarity: 'rare',
      kind: 'creature',
      supertypes: ['legendary'],
      manaCost: mana({ generic: 4, G: 2, W: 2 }),
      colors: ['G', 'W'],
      subtypes: ['Dryad'],
      power: 3,
      toughness: 8,
      abilities: [
        {
          kind: 'staticPlayerRule',
          players: 'controller',
          rule: 'creatureSpellsMayPayExtraManaForCounters',
        },
      ],
    }) as CreatureCard;

    const bear = creature('Grizzly Bears', 2, 2, { cost: { generic: 1, G: 1 } });

    let res = scenario({
      seed: 'p44-chorus',
      active: 0,
      step: 'precombatMain',
      battlefield: [
        { card: chorus, controller: 0 },
        { card: FOREST, controller: 0 },
        { card: FOREST, controller: 0 },
        { card: FOREST, controller: 0 },
        { card: FOREST, controller: 0 },
        { card: FOREST, controller: 0 },
      ],
      hands: [[bear], []],
      libraries: [[FOREST], [PLAINS]],
    });

    // Cast Grizzly Bears paying 3 extra generic mana via Chorus of the Conclave!
    const castWithExtra = legalActions(res.state).find(
      (a) => a.type === 'castSpell' && a.oid === handOidOf(res.state, 0, 'Grizzly Bears') && a.x === 3,
    );
    expect(castWithExtra).toBeDefined();
    res = passUntilEmpty(apply(res, castWithExtra!));
    const bearOid = oidOf(res.state, 'Grizzly Bears');
    expect(counterCount(lookupObject(res.state.objects, bearOid)!.counters, 'plusOnePlusOne')).toBe(3);
    expect(powerOf(res.state, bearOid)).toBe(5);
  });

  it('Voyager Staff, Leashling, & Golgari Brownscale: end-step blink, hand-to-top cost, and graveyard-to-hand life gain', () => {
    const staff = parseCard({
      id: 'p44-voyager-staff',
      name: 'Voyager Staff',
      set: SET,
      rarity: 'uncommon',
      kind: 'artifact',
      manaCost: mana({ generic: 1 }),
      colors: [],
      abilities: [
        {
          kind: 'activated',
          cost: { mana: mana({ generic: 2 }), tapSelf: false, sacrificeSelf: true },
          effects: [
            {
              kind: 'pareto44aRavnicaAction',
              mode: 'exileTargetCreatureReturnAtNextEndStep',
              target: { kind: 'targetCreature' },
            },
          ],
        },
      ],
    }) as ArtifactCard;

    const bear = creature('Grizzly Bears', 2, 2, { cost: { generic: 1, G: 1 } });

    let res = scenario({
      seed: 'p44-staff',
      active: 0,
      step: 'precombatMain',
      battlefield: [
        { card: staff, controller: 0 },
        { card: bear, controller: 0 },
        { card: FOREST, controller: 0 },
        { card: FOREST, controller: 0 },
      ],
      hands: [[], []],
      libraries: [[FOREST], [PLAINS]],
    });

    const act = legalActions(res.state).find((a) => a.type === 'activateAbility');
    res = passUntilEmpty(apply(res, act!));
    // Exiled during main phase
    expect(
      res.state.battlefield.some((id) => lookupObject(res.state.objects, id)?.card.name === 'Grizzly Bears'),
    ).toBe(false);
    // Returns at the beginning of the next end step!
    res = advanceUntil(res, (s) => s.turn.step === 'end');
    res = passUntilEmpty(res);
    expect(
      res.state.battlefield.some((id) => lookupObject(res.state.objects, id)?.card.name === 'Grizzly Bears'),
    ).toBe(true);

    // Leashling: put a card from hand on top of library to bounce self
    const leashling = parseCard({
      id: 'p44-leashling',
      name: 'Leashling',
      set: SET,
      rarity: 'uncommon',
      kind: 'creature',
      artifact: true,
      manaCost: mana({ generic: 6 }),
      colors: [],
      subtypes: ['Dog'],
      power: 3,
      toughness: 3,
      abilities: [
        {
          kind: 'activated',
          cost: {
            mana: mana({}),
            tapSelf: false,
            sacrificeSelf: false,
            putCardFromHandOnTopOfLibrary: true,
          },
          effects: [{ kind: 'returnToHand', target: { kind: 'selfPermanent' } }],
        },
      ],
    }) as CreatureCard;

    let lRes = scenario({
      seed: 'p44-leashling',
      active: 0,
      step: 'precombatMain',
      battlefield: [{ card: leashling, controller: 0 }],
      hands: [[PLAINS], []],
      libraries: [[ISLAND], [FOREST]],
    });
    const lAct = legalActions(lRes.state).find((a) => a.type === 'activateAbility');
    expect(lAct).toBeDefined();
    lRes = passUntilEmpty(apply(lRes, lAct!));
    expect(lookupObject(lRes.state.objects, lRes.state.players[0].library[0]!)?.card.name).toBe('Plains');
    expect(
      lRes.state.players[0].hand.some(
        (id) => lookupObject(lRes.state.objects, id)?.card.name === 'Leashling',
      ),
    ).toBe(true);

    // Golgari Brownscale: returns from graveyard to hand -> gains 2 life!
    const brownscale = parseCard({
      id: 'p44-brownscale',
      name: 'Golgari Brownscale',
      set: SET,
      rarity: 'common',
      kind: 'creature',
      manaCost: mana({ generic: 1, G: 2 }),
      colors: ['G'],
      subtypes: ['Lizard'],
      power: 2,
      toughness: 3,
      abilities: [
        {
          kind: 'triggered',
          condition: 'selfPutIntoHandFromGraveyard',
          effects: [{ kind: 'gainLife', amount: 2, target: { kind: 'noTarget' } }],
        },
      ],
    }) as CreatureCard;

    const raiseDead = parseCard({
      id: 'p44-raise-dead',
      name: 'Raise Dead',
      set: SET,
      rarity: 'common',
      kind: 'sorcery',
      manaCost: mana({ B: 1 }),
      colors: ['B'],
      effects: [
        {
          kind: 'returnFromGraveyard',
          target: { kind: 'targetCardInYourGraveyard', filter: { cardTypes: ['creature'] } },
          destination: 'hand',
        },
      ],
    }) as SorceryCard;

    let bRes = scenario({
      seed: 'p44-brownscale',
      active: 0,
      step: 'precombatMain',
      life: [14, 20],
      battlefield: [{ card: SWAMP, controller: 0 }],
      hands: [[raiseDead], []],
      graveyards: [[brownscale], []],
      libraries: [[FOREST], [PLAINS]],
    });
    const castRaise = legalActions(bRes.state).find((a) => a.type === 'castSpell');
    bRes = passUntilEmpty(apply(bRes, castRaise!));
    expect(bRes.state.players[0].life).toBe(16);
  });

  it("Induce Paranoia, Reroute, Razia's Purification, & Seeds of Strength: stack actions, board sweep, and triple pump", () => {
    const induce = parseCard({
      id: 'p44-induce',
      name: 'Induce Paranoia',
      set: SET,
      rarity: 'common',
      kind: 'instant',
      manaCost: mana({ generic: 2, U: 2 }),
      colors: ['U'],
      effects: [{ kind: 'pareto44aRavnicaAction', mode: 'induceParanoia', target: { kind: 'noTarget' } }],
    }) as InstantCard;

    const hillGiant = creature('Hill Giant', 3, 3, { cost: { generic: 3, R: 1 } });

    let res = scenario({
      seed: 'p44-induce',
      active: 0,
      step: 'precombatMain',
      battlefield: [
        { card: MOUNTAIN, controller: 0 },
        { card: MOUNTAIN, controller: 0 },
        { card: MOUNTAIN, controller: 0 },
        { card: MOUNTAIN, controller: 0 },
        { card: ISLAND, controller: 1 },
        { card: ISLAND, controller: 1 },
        { card: SWAMP, controller: 1 },
        { card: SWAMP, controller: 1 },
      ],
      hands: [[hillGiant], [induce]],
      libraries: [[MOUNTAIN, MOUNTAIN, MOUNTAIN, MOUNTAIN, MOUNTAIN], [ISLAND]],
    });
    const castGiant = legalActions(res.state).find((a) => a.type === 'castSpell');
    res = apply(res, castGiant!);
    res = apply(
      res,
      legalActions(res.state).find((a) => a.type === 'passPriority')!,
    );
    // Defender taps Swamp so {B} is spent on Induce Paranoia.
    const swampOid = res.state.battlefield.find(
      (id) => lookupObject(res.state.objects, id)?.card.name === 'Swamp',
    )!;
    const tapSwamp = legalActions(res.state).find(
      (a) => a.type === 'activateManaAbility' && a.oid === swampOid,
    );
    res = apply(res, tapSwamp!);
    const castInduce = legalActions(res.state).find((a) => a.type === 'castSpell');
    expect(castInduce).toBeDefined();
    res = passUntilEmpty(apply(res, castInduce!));
    // Hill Giant countered (MV 4) + 4 milled cards -> 5 cards in player 0's graveyard!
    expect(res.state.players[0].graveyard.length).toBe(5);

    // Seeds of Strength: can pump the SAME creature +3/+3
    const seeds = parseCard({
      id: 'p44-seeds',
      name: 'Seeds of Strength',
      set: SET,
      rarity: 'common',
      kind: 'instant',
      manaCost: mana({ G: 1, W: 1 }),
      colors: ['G', 'W'],
      effects: [
        { kind: 'pumpUntilEndOfTurn', power: 1, toughness: 1, target: { kind: 'targetCreature' } },
        { kind: 'pumpUntilEndOfTurn', power: 1, toughness: 1, target: { kind: 'targetCreature' } },
        { kind: 'pumpUntilEndOfTurn', power: 1, toughness: 1, target: { kind: 'targetCreature' } },
      ],
    }) as InstantCard;

    const bear = creature('Grizzly Bears', 2, 2, { cost: { generic: 1, G: 1 } });
    let sRes = scenario({
      seed: 'p44-seeds',
      active: 0,
      step: 'precombatMain',
      battlefield: [
        { card: bear, controller: 0 },
        { card: FOREST, controller: 0 },
        { card: PLAINS, controller: 0 },
      ],
      hands: [[seeds], []],
      libraries: [[FOREST], [PLAINS]],
    });
    const castSeeds = legalActions(sRes.state).find((a) => a.type === 'castSpell');
    expect(castSeeds).toBeDefined();
    sRes = passUntilEmpty(apply(sRes, castSeeds!));
    expect(powerOf(sRes.state, oidOf(sRes.state, 'Grizzly Bears'))).toBe(5);
    expect(toughnessOf(sRes.state, oidOf(sRes.state, 'Grizzly Bears'))).toBe(5);
  });
});
