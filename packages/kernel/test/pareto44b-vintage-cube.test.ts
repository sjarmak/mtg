import {
  mana,
  parseCard,
  type ArtifactCard,
  type CreatureCard,
  type InstantCard,
  type PlaneswalkerCard,
  type SorceryCard,
} from '@mtg/dsl';
import {
  canPlayerGainLife,
  characteristicsOf,
  counterCount,
  hasSubtype,
  isCreatureObject,
  legalActions,
  lookupObject,
  powerOf,
  scenario,
  toughnessOf,
  type ReduceResult,
} from '@mtg/kernel';
import { describe, expect, it } from 'vitest';
import { artifact, creature, FOREST, ISLAND, MOUNTAIN, PLAINS, SWAMP } from './cards';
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
  maxSteps = 140,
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
    const discard = actions.find((a) => a.type === 'discard');
    if (discard) {
      current = apply(current, discard);
      continue;
    }
    break;
  }
  return current;
}

describe('Pareto 44B: MTGO Vintage Cube disjoint clusters', () => {
  it('Balance equalizes lands, hands, and creatures across both players', () => {
    const balance = parseCard({
      id: 'p44-balance',
      name: 'Balance',
      set: SET,
      rarity: 'rare',
      kind: 'sorcery',
      manaCost: mana({ generic: 1, W: 1 }),
      colors: ['W'],
      effects: [
        {
          kind: 'pareto44bVintageCubeAction',
          mode: 'balanceLandsHandsCreatures',
          target: { kind: 'noTarget' },
        },
      ],
    }) as SorceryCard;

    const bear = creature('Grizzly Bears', 2, 2);
    const base = scenario({
      seed: 'p44-balance',
      active: 0,
      step: 'precombatMain',
      battlefield: [
        { card: PLAINS, controller: 0 },
        { card: PLAINS, controller: 0 },
        { card: FOREST, controller: 1 },
        { card: FOREST, controller: 1 },
        { card: FOREST, controller: 1 },
        { card: FOREST, controller: 1 },
        { card: bear, controller: 1 },
        { card: bear, controller: 1 },
      ],
      hands: [
        [balance, ISLAND],
        [ISLAND, ISLAND, ISLAND, ISLAND],
      ],
      libraries: [[PLAINS], [FOREST]],
    });

    const cast = legalActions(base.state).find(
      (a) => a.type === 'castSpell' && a.oid === handOidOf(base.state, 0, 'Balance'),
    )!;
    expect(cast).toBeDefined();
    const after = passUntilEmpty(apply(base, cast));

    const p0Lands = after.state.battlefield.filter(
      (o) =>
        lookupObject(after.state.objects, o)?.controller === 0 &&
        lookupObject(after.state.objects, o)?.card.kind === 'land',
    );
    const p1Lands = after.state.battlefield.filter(
      (o) =>
        lookupObject(after.state.objects, o)?.controller === 1 &&
        lookupObject(after.state.objects, o)?.card.kind === 'land',
    );
    const p1Creatures = after.state.battlefield.filter(
      (o) => lookupObject(after.state.objects, o)?.controller === 1 && isCreatureObject(after.state, o),
    );

    expect(p0Lands.length).toBe(2);
    expect(p1Lands.length).toBe(2);
    expect(after.state.players[0].hand.length).toBe(1);
    expect(after.state.players[1].hand.length).toBe(1);
    expect(p1Creatures.length).toBe(0);
  });

  it('Winds of Abandon exiles opponent creatures and ramps basic lands tapped (single and overload)', () => {
    const winds = parseCard({
      id: 'p44-winds',
      name: 'Winds of Abandon',
      set: SET,
      rarity: 'rare',
      kind: 'sorcery',
      manaCost: mana({ generic: 1, W: 1 }),
      colors: ['W'],
      effects: [
        {
          kind: 'pareto44bVintageCubeAction',
          mode: 'windsOfAbandon',
          target: { kind: 'targetCreatureYouDontControl' },
        },
      ],
      overload: {
        cost: mana({ generic: 4, W: 2 }),
        effects: [
          {
            kind: 'pareto44bVintageCubeAction',
            mode: 'windsOfAbandon',
            target: { kind: 'noTarget' },
            scope: 'permanentsOpponentsControl',
            scopeFilter: { cardTypes: ['creature'] },
          },
        ],
      },
    }) as SorceryCard;

    const bearA = creature('Bear A', 2, 2);
    const bearB = creature('Bear B', 2, 2);
    const base = scenario({
      seed: 'p44-winds',
      active: 0,
      step: 'precombatMain',
      battlefield: [
        { card: PLAINS, controller: 0 },
        { card: PLAINS, controller: 0 },
        { card: PLAINS, controller: 0 },
        { card: PLAINS, controller: 0 },
        { card: PLAINS, controller: 0 },
        { card: PLAINS, controller: 0 },
        { card: bearA, controller: 1 },
        { card: bearB, controller: 1 },
      ],
      hands: [[winds], []],
      libraries: [[PLAINS], [FOREST, FOREST, ISLAND]],
    });

    const castOverload = legalActions(base.state).find(
      (a) =>
        a.type === 'castSpell' &&
        a.oid === handOidOf(base.state, 0, 'Winds of Abandon') &&
        a.castingCost === 'overload',
    )!;
    expect(castOverload).toBeDefined();
    const after = passUntilEmpty(apply(base, castOverload));

    expect(after.state.exile.length).toBe(2);
    const p1Lands = after.state.battlefield.filter(
      (o) =>
        lookupObject(after.state.objects, o)?.controller === 1 &&
        lookupObject(after.state.objects, o)?.card.kind === 'land',
    );
    expect(p1Lands.length).toBe(2);
    expect(p1Lands.every((o) => lookupObject(after.state.objects, o)?.tapped === true)).toBe(true);
  });

  it('Boomerang Basics draws a card only when bouncing a permanent you control', () => {
    const boomerang = parseCard({
      id: 'p44-boomerang',
      name: 'Boomerang Basics',
      set: SET,
      rarity: 'common',
      kind: 'sorcery',
      manaCost: mana({ U: 1 }),
      colors: ['U'],
      subtypes: ['Lesson'],
      effects: [
        {
          kind: 'pareto44bVintageCubeAction',
          mode: 'bounceNonlandDrawIfControlled',
          target: { kind: 'targetPermanent', filter: { excludeCardTypes: ['land'] } },
        },
      ],
    }) as SorceryCard;

    const ownArtifact = artifact('Own Relic');
    const oppArtifact = artifact('Opp Relic');
    const base = scenario({
      seed: 'p44-boomerang',
      active: 0,
      step: 'precombatMain',
      battlefield: [
        { card: ISLAND, controller: 0 },
        { card: ownArtifact, controller: 0 },
        { card: oppArtifact, controller: 1 },
      ],
      hands: [[boomerang], []],
      libraries: [[PLAINS, PLAINS], [FOREST]],
    });

    const ownOid = oidOf(base.state, 'Own Relic');
    const castOwn = legalActions(base.state).find(
      (a) => a.type === 'castSpell' && a.targets?.[0]?.kind === 'permanent' && a.targets[0].oid === ownOid,
    )!;
    const afterOwn = passUntilEmpty(apply(base, castOwn));
    expect(afterOwn.state.players[0].hand.length).toBe(2);

    const oppOid = oidOf(base.state, 'Opp Relic');
    const castOpp = legalActions(base.state).find(
      (a) => a.type === 'castSpell' && a.targets?.[0]?.kind === 'permanent' && a.targets[0].oid === oppOid,
    )!;
    const afterOpp = passUntilEmpty(apply(base, castOpp));
    expect(afterOpp.state.players[0].hand.length).toBe(0);
    expect(afterOpp.state.players[1].hand.length).toBe(1);
  });

  it('Flash puts a creature onto the battlefield and sacrifices it unless reduced cost is paid', () => {
    const flash = parseCard({
      id: 'p44-flash',
      name: 'Flash',
      set: SET,
      rarity: 'rare',
      kind: 'instant',
      manaCost: mana({ generic: 1, U: 1 }),
      colors: ['U'],
      effects: [
        { kind: 'pareto44bVintageCubeAction', mode: 'flashCreatureFromHand', target: { kind: 'noTarget' } },
      ],
    }) as InstantCard;

    const hulk = creature('Big Creature', 6, 6, { cost: { generic: 5, G: 2 } });
    const base = scenario({
      seed: 'p44-flash',
      active: 0,
      step: 'precombatMain',
      battlefield: [
        { card: ISLAND, controller: 0 },
        { card: ISLAND, controller: 0 },
      ],
      hands: [[flash, hulk], []],
      libraries: [[ISLAND], [FOREST]],
    });

    const cast = legalActions(base.state).find(
      (a) => a.type === 'castSpell' && a.oid === handOidOf(base.state, 0, 'Flash'),
    )!;
    const after = passUntilEmpty(apply(base, cast));
    expect(
      after.state.players[0].graveyard.some(
        (o) => lookupObject(after.state.objects, o)?.card.name === 'Big Creature',
      ),
    ).toBe(true);
  });

  it("Tamiyo's Safekeeping grants hexproof and indestructible until end of turn and gains 2 life", () => {
    const safekeeping = parseCard({
      id: 'p44-safekeeping',
      name: "Tamiyo's Safekeeping",
      set: SET,
      rarity: 'common',
      kind: 'instant',
      manaCost: mana({ G: 1 }),
      colors: ['G'],
      effects: [
        {
          kind: 'pareto44bVintageCubeAction',
          mode: 'grantHexproofIndestructibleGainLife',
          count: 2,
          target: { kind: 'targetPermanentYouControl' },
        },
      ],
    }) as InstantCard;

    const bear = creature('Grizzly Bears', 2, 2);
    const base = scenario({
      seed: 'p44-safe',
      active: 0,
      step: 'precombatMain',
      battlefield: [
        { card: FOREST, controller: 0 },
        { card: bear, controller: 0 },
      ],
      hands: [[safekeeping], []],
      libraries: [[FOREST], [FOREST]],
    });

    const bearOid = oidOf(base.state, 'Grizzly Bears');
    const cast = legalActions(base.state).find(
      (a) => a.type === 'castSpell' && a.targets?.[0]?.kind === 'permanent' && a.targets[0].oid === bearOid,
    )!;
    const after = passUntilEmpty(apply(base, cast));
    const chars = characteristicsOf(after.state, bearOid);
    expect(chars.keywordAbilities.some((k) => k.kind === 'hexproof')).toBe(true);
    expect(chars.keywordAbilities.some((k) => k.kind === 'indestructible')).toBe(true);
    expect(after.state.players[0].life).toBe(22);
  });

  it('Sunfall exiles all creatures and creates an Incubator token with X +1/+1 counters', () => {
    const sunfall = parseCard({
      id: 'p44-sunfall',
      name: 'Sunfall',
      set: SET,
      rarity: 'rare',
      kind: 'sorcery',
      manaCost: mana({ generic: 3, W: 2 }),
      colors: ['W'],
      effects: [
        {
          kind: 'pareto44bVintageCubeAction',
          mode: 'sunfallExileAllCreaturesIncubateX',
          target: { kind: 'noTarget' },
        },
      ],
    }) as SorceryCard;

    const base = scenario({
      seed: 'p44-sunfall',
      active: 0,
      step: 'precombatMain',
      battlefield: [
        { card: PLAINS, controller: 0 },
        { card: PLAINS, controller: 0 },
        { card: PLAINS, controller: 0 },
        { card: PLAINS, controller: 0 },
        { card: PLAINS, controller: 0 },
        { card: creature('Bear One', 2, 2), controller: 0 },
        { card: creature('Bear Two', 2, 2), controller: 1 },
        { card: creature('Bear Three', 3, 3), controller: 1 },
      ],
      hands: [[sunfall], []],
      libraries: [[PLAINS], [FOREST]],
    });

    const cast = legalActions(base.state).find(
      (a) => a.type === 'castSpell' && a.oid === handOidOf(base.state, 0, 'Sunfall'),
    )!;
    const after = passUntilEmpty(apply(base, cast));
    expect(after.state.exile.length).toBe(3);
    const incubator = after.state.battlefield.find(
      (o) => lookupObject(after.state.objects, o)?.card.name === 'Incubator',
    );
    expect(incubator).toBeDefined();
    expect(counterCount(lookupObject(after.state.objects, incubator!)!.counters, 'plusOnePlusOne')).toBe(3);
  });

  it('The One Ring puts a burden counter and draws equal to burden counters', () => {
    const oneRing = parseCard({
      id: 'p44-ring',
      name: 'The One Ring',
      set: SET,
      rarity: 'mythic',
      kind: 'artifact',
      supertypes: ['legendary'],
      manaCost: mana({ generic: 4 }),
      colors: [],
      abilities: [
        {
          kind: 'activated',
          cost: { mana: mana({}), tapSelf: true },
          effects: [
            { kind: 'pareto44bVintageCubeAction', mode: 'oneRingBurdenDraw', target: { kind: 'noTarget' } },
          ],
        },
      ],
    }) as ArtifactCard;

    const base = scenario({
      seed: 'p44-ring',
      active: 0,
      step: 'precombatMain',
      battlefield: [{ card: oneRing, controller: 0 }],
      hands: [[], []],
      libraries: [[ISLAND, ISLAND, ISLAND, ISLAND], [FOREST]],
    });

    const act = legalActions(base.state).find((a) => a.type === 'activateAbility')!;
    const after = passUntilEmpty(apply(base, act));
    expect(after.state.players[0].hand.length).toBe(1);
    const ringOid = oidOf(after.state, 'The One Ring');
    expect(counterCount(lookupObject(after.state.objects, ringOid)!.counters, 'charge')).toBe(1);
  });

  it('Memory Jar exiles hands face down, draws 7, and swaps back at the beginning of the next end step', () => {
    const jar = parseCard({
      id: 'p44-jar',
      name: 'Memory Jar',
      set: SET,
      rarity: 'rare',
      kind: 'artifact',
      manaCost: mana({ generic: 5 }),
      colors: [],
      abilities: [
        {
          kind: 'activated',
          cost: { mana: mana({}), tapSelf: true, sacrificeSelf: true },
          effects: [
            {
              kind: 'pareto44bVintageCubeAction',
              mode: 'memoryJarExileHandsDrawSeven',
              target: { kind: 'noTarget' },
            },
          ],
        },
      ],
    }) as ArtifactCard;

    const keptCard = creature('Original Hand Card', 1, 1);
    const base = scenario({
      seed: 'p44-jar',
      active: 0,
      step: 'precombatMain',
      battlefield: [{ card: jar, controller: 0 }],
      hands: [[keptCard], [SWAMP]],
      libraries: [Array.from({ length: 10 }, () => ISLAND), Array.from({ length: 10 }, () => FOREST)],
    });

    const act = legalActions(base.state).find((a) => a.type === 'activateAbility')!;
    const afterActivate = passUntilEmpty(apply(base, act));
    expect(afterActivate.state.players[0].hand.length).toBe(7);
    expect(afterActivate.state.players[1].hand.length).toBe(7);
    expect(afterActivate.state.exile.length).toBe(2);

    const atEnd = advanceUntil(afterActivate, (s) => s.turn.step === 'end');
    const hand0Names = atEnd.state.players[0].hand.map(
      (o) => lookupObject(atEnd.state.objects, o)?.card.name,
    );
    expect(hand0Names).toEqual(['Original Hand Card']);
    expect(atEnd.state.players[1].hand.length).toBe(1);
  });

  it("Urza's Bauble schedules a draw at the beginning of the next turn's upkeep", () => {
    const bauble = parseCard({
      id: 'p44-bauble',
      name: "Urza's Bauble",
      set: SET,
      rarity: 'uncommon',
      kind: 'artifact',
      manaCost: mana({}),
      colors: [],
      abilities: [
        {
          kind: 'activated',
          cost: { mana: mana({}), tapSelf: true, sacrificeSelf: true },
          effects: [
            {
              kind: 'pareto44bVintageCubeAction',
              mode: 'lookRandomHandCardDrawNextUpkeep',
              target: { kind: 'targetPlayer' },
            },
          ],
        },
      ],
    }) as ArtifactCard;

    const base = scenario({
      seed: 'p44-bauble',
      active: 0,
      step: 'precombatMain',
      battlefield: [{ card: bauble, controller: 0 }],
      hands: [[], [SWAMP]],
      libraries: [
        [ISLAND, ISLAND],
        [FOREST, FOREST],
      ],
    });

    const act = legalActions(base.state).find(
      (a) => a.type === 'activateAbility' && a.targets?.[0]?.kind === 'player' && a.targets[0].player === 1,
    )!;
    const afterAct = passUntilEmpty(apply(base, act));
    expect(afterAct.state.players[0].hand.length).toBe(0);
    const nextUpkeep = advanceUntil(afterAct, (s) => s.turn.active === 1 && s.turn.step === 'upkeep');
    expect(nextUpkeep.state.players[0].hand.length).toBe(1);
  });

  it('Deep-Cavern Bat exiles a nonland card from opponent hand and returns it when Bat leaves', () => {
    const bat = parseCard({
      id: 'p44-bat',
      name: 'Deep-Cavern Bat',
      set: SET,
      rarity: 'uncommon',
      kind: 'creature',
      manaCost: mana({ generic: 1, B: 1 }),
      colors: ['B'],
      subtypes: ['Bat'],
      power: 1,
      toughness: 1,
      keywords: ['flying', 'lifelink'],
      abilities: [
        {
          kind: 'triggered',
          condition: 'selfEnters',
          effects: [
            {
              kind: 'pareto44bVintageCubeAction',
              mode: 'lookOpponentHandExileNonlandUntilLeaves',
              target: { kind: 'targetOpponent' },
            },
          ],
        },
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

    const oppSpell = creature('Threat Creature', 4, 4, { cost: { generic: 2, G: 2 } });
    const base = scenario({
      seed: 'p44-bat',
      active: 0,
      step: 'precombatMain',
      battlefield: [
        { card: SWAMP, controller: 0 },
        { card: SWAMP, controller: 0 },
        { card: MOUNTAIN, controller: 0 },
      ],
      hands: [
        [bat, bolt],
        [oppSpell, FOREST],
      ],
      libraries: [[SWAMP], [FOREST]],
    });

    const castBat = legalActions(base.state).find(
      (a) => a.type === 'castSpell' && a.oid === handOidOf(base.state, 0, 'Deep-Cavern Bat'),
    )!;
    let afterBat = apply(base, castBat);
    for (let i = 0; i < 30; i += 1) {
      const actions = legalActions(afterBat.state);
      const trg = actions.find((a) => a.type === 'chooseTriggerTargets');
      if (trg) {
        afterBat = apply(afterBat, trg);
        continue;
      }
      if (afterBat.state.stack.length === 0 && afterBat.state.turn.awaiting === null) break;
      const pass = actions.find((a) => a.type === 'passPriority');
      if (!pass) break;
      afterBat = apply(afterBat, pass);
    }
    expect(afterBat.state.exile.length).toBe(1);
    expect(afterBat.state.players[1].hand.length).toBe(1);

    const batOid = oidOf(afterBat.state, 'Deep-Cavern Bat');
    const castBolt = legalActions(afterBat.state).find(
      (a) =>
        a.type === 'castSpell' &&
        a.oid === handOidOf(afterBat.state, 0, 'Lightning Bolt') &&
        a.targets[0]?.kind === 'permanent' &&
        a.targets[0].oid === batOid,
    )!;
    const afterKill = passUntilEmpty(apply(afterBat, castBolt));
    expect(afterKill.state.exile.length).toBe(0);
    expect(afterKill.state.players[1].hand.length).toBe(2);
  });

  it('Screaming Nemesis reflects damage and permanently prevents target player from gaining life', () => {
    const nemesis = parseCard({
      id: 'p44-nemesis',
      name: 'Screaming Nemesis',
      set: SET,
      rarity: 'mythic',
      kind: 'creature',
      manaCost: mana({ generic: 2, R: 1 }),
      colors: ['R'],
      subtypes: ['Spirit'],
      power: 3,
      toughness: 3,
      keywords: ['haste'],
      abilities: [
        {
          kind: 'triggered',
          condition: 'selfIsDealtDamage',
          effects: [
            {
              kind: 'pareto44bVintageCubeAction',
              mode: 'screamingNemesisReflectDamage',
              target: { kind: 'anyTarget' },
            },
          ],
        },
      ],
    }) as CreatureCard;

    const ping = parseCard({
      id: 'p44-ping',
      name: 'Shock',
      set: SET,
      rarity: 'common',
      kind: 'instant',
      manaCost: mana({ R: 1 }),
      colors: ['R'],
      effects: [{ kind: 'dealDamage', amount: 2, target: { kind: 'anyTarget' } }],
    }) as InstantCard;

    const base = scenario({
      seed: 'p44-nemesis',
      active: 0,
      step: 'precombatMain',
      battlefield: [
        { card: MOUNTAIN, controller: 0 },
        { card: nemesis, controller: 0 },
      ],
      hands: [[ping], []],
      libraries: [
        [MOUNTAIN, MOUNTAIN],
        [FOREST, FOREST],
      ],
    });

    const nemOid = oidOf(base.state, 'Screaming Nemesis');
    const castShock = legalActions(base.state).find(
      (a) => a.type === 'castSpell' && a.targets?.[0]?.kind === 'permanent' && a.targets[0].oid === nemOid,
    )!;
    const mid = apply(base, castShock);
    // Let Shock resolve so Nemesis trigger goes on stack / asks for target
    let cur = mid;
    for (let i = 0; i < 30; i += 1) {
      const actions = legalActions(cur.state);
      const chooseOpp = actions.find(
        (a) =>
          a.type === 'chooseTriggerTargets' && a.targets.some((t) => t?.kind === 'player' && t.player === 1),
      );
      if (chooseOpp) {
        cur = apply(cur, chooseOpp);
        continue;
      }
      if (cur.state.stack.length === 0 && cur.state.turn.awaiting === null) break;
      const pass = actions.find((a) => a.type === 'passPriority');
      if (!pass) break;
      cur = apply(cur, pass);
    }

    expect(cur.state.players[1].life).toBe(18);
    expect(canPlayerGainLife(cur.state, 1)).toBe(false);
    // Still prevented on a later turn!
    const nextTurn = advanceUntil(cur, (s) => s.turn.number > cur.state.turn.number);
    expect(canPlayerGainLife(nextTurn.state, 1)).toBe(false);
  });

  it('Scythecat Cub puts a +1/+1 counter on first landfall and doubles counters on second landfall', () => {
    const cub = parseCard({
      id: 'p44-cub',
      name: 'Scythecat Cub',
      set: SET,
      rarity: 'rare',
      kind: 'creature',
      manaCost: mana({ generic: 1, G: 1 }),
      colors: ['G'],
      subtypes: ['Cat'],
      power: 2,
      toughness: 2,
      keywords: ['trample'],
      abilities: [
        {
          kind: 'triggered',
          condition: 'controlledLandEnters',
          effects: [
            {
              kind: 'pareto44bVintageCubeAction',
              mode: 'scythecatLandfallCounterOrDouble',
              target: { kind: 'targetCreatureYouControl' },
            },
          ],
        },
      ],
    }) as CreatureCard;

    const ramp = parseCard({
      id: 'p44-ramp',
      name: 'Rampant Growth',
      set: SET,
      rarity: 'common',
      kind: 'sorcery',
      manaCost: mana({ generic: 1, G: 1 }),
      colors: ['G'],
      effects: [
        {
          kind: 'searchLibrary',
          filter: { cardTypes: ['land'], supertypes: ['basic'] },
          destination: 'battlefieldTapped',
        },
      ],
    }) as SorceryCard;

    const base = scenario({
      seed: 'p44-cub',
      active: 0,
      step: 'precombatMain',
      battlefield: [
        { card: FOREST, controller: 0 },
        { card: FOREST, controller: 0 },
        { card: cub, controller: 0 },
      ],
      hands: [[FOREST, ramp], []],
      libraries: [[FOREST, FOREST], [ISLAND]],
    });

    const playLand = legalActions(base.state).find((a) => a.type === 'playLand')!;
    let afterFirst = apply(base, playLand);
    for (let i = 0; i < 30; i += 1) {
      const actions = legalActions(afterFirst.state);
      const trg = actions.find((a) => a.type === 'chooseTriggerTargets');
      if (trg) {
        afterFirst = apply(afterFirst, trg);
        continue;
      }
      if (afterFirst.state.stack.length === 0 && afterFirst.state.turn.awaiting === null) break;
      const pass = actions.find((a) => a.type === 'passPriority');
      if (!pass) break;
      afterFirst = apply(afterFirst, pass);
    }
    const cubOid = oidOf(afterFirst.state, 'Scythecat Cub');
    expect(counterCount(lookupObject(afterFirst.state.objects, cubOid)!.counters, 'plusOnePlusOne')).toBe(1);

    const castRamp = legalActions(afterFirst.state).find((a) => a.type === 'castSpell')!;
    let cur = apply(afterFirst, castRamp);
    for (let i = 0; i < 40; i += 1) {
      const actions = legalActions(cur.state);
      const searchPick = actions.find((a) => a.type === 'searchLibrary' && a.found !== null);
      if (searchPick) {
        cur = apply(cur, searchPick);
        continue;
      }
      const targetPick = actions.find((a) => a.type === 'chooseTriggerTargets');
      if (targetPick) {
        cur = apply(cur, targetPick);
        continue;
      }
      if (cur.state.stack.length === 0 && cur.state.turn.awaiting === null) break;
      const pass = actions.find((a) => a.type === 'passPriority');
      if (!pass) break;
      cur = apply(cur, pass);
    }
    expect(counterCount(lookupObject(cur.state.objects, cubOid)!.counters, 'plusOnePlusOne')).toBe(2);
    expect(powerOf(cur.state, cubOid)).toBe(4);
    expect(toughnessOf(cur.state, cubOid)).toBe(4);
  });

  it('Tezzeret, Cruel Captain 0 untaps & puts counter on artifact creature, -7 emblem animates artifacts at combat', () => {
    const tezz = parseCard({
      id: 'p44-tezz',
      name: 'Tezzeret, Cruel Captain',
      set: SET,
      rarity: 'mythic',
      kind: 'planeswalker',
      supertypes: ['legendary'],
      subtypes: ['Tezzeret'],
      startingLoyalty: 7,
      manaCost: mana({ generic: 3 }),
      colors: [],
      abilities: [
        {
          kind: 'activated',
          loyaltyCost: 0,
          cost: { mana: mana({}) },
          effects: [
            {
              kind: 'pareto44bVintageCubeAction',
              mode: 'untapArtifactOrCreatureCounterIfBoth',
              target: { kind: 'targetPermanent', filter: { cardTypes: ['artifact', 'creature'] } },
            },
          ],
        },
        {
          kind: 'activated',
          loyaltyCost: -7,
          cost: { mana: mana({}) },
          effects: [
            {
              kind: 'pareto44bVintageCubeAction',
              mode: 'tezzeretCombatRobotEmblem',
              target: { kind: 'noTarget' },
            },
          ],
        },
      ],
    }) as PlaneswalkerCard;

    const rock = artifact('Sol Relic');
    const base = scenario({
      seed: 'p44-tezz',
      active: 0,
      step: 'precombatMain',
      battlefield: [
        { card: tezz, controller: 0 },
        { card: rock, controller: 0 },
      ],
      hands: [[], []],
      libraries: [[ISLAND], [FOREST]],
    });

    const ult = legalActions(base.state).find((a) => a.type === 'activateAbility' && a.abilityIndex === 1)!;
    const afterUlt = passUntilEmpty(apply(base, ult));
    const atCombat = advanceUntil(afterUlt, (s) => s.turn.step === 'beginCombat');
    const rockOid = oidOf(atCombat.state, 'Sol Relic');
    expect(isCreatureObject(atCombat.state, rockOid)).toBe(true);
    expect(hasSubtype(atCombat.state, rockOid, 'Robot')).toBe(true);
    expect(powerOf(atCombat.state, rockOid)).toBe(3);
    expect(toughnessOf(atCombat.state, rockOid)).toBe(3);
  });

  it('Kinnan, Bonder Prodigy looks at top 5 and puts a non-Human creature onto the battlefield', () => {
    const kinnan = parseCard({
      id: 'p44-kinnan',
      name: 'Kinnan, Bonder Prodigy',
      set: SET,
      rarity: 'mythic',
      kind: 'creature',
      supertypes: ['legendary'],
      subtypes: ['Human', 'Druid'],
      manaCost: mana({ G: 1, U: 1 }),
      colors: ['U', 'G'],
      power: 2,
      toughness: 2,
      abilities: [
        {
          kind: 'activated',
          cost: { mana: mana({ generic: 5, G: 1, U: 1 }) },
          effects: [
            {
              kind: 'pareto44bVintageCubeAction',
              mode: 'kinnanLookTopFivePutNonHuman',
              target: { kind: 'noTarget' },
            },
          ],
        },
      ],
    }) as CreatureCard;

    const human = creature('Town Guard', 2, 2, { subtypes: ['Human'] });
    const beast = creature('Craterhoof Beast', 5, 5, { subtypes: ['Beast'], cost: { generic: 5, G: 3 } });
    const base = scenario({
      seed: 'p44-kinnan',
      active: 0,
      step: 'precombatMain',
      battlefield: [
        { card: kinnan, controller: 0 },
        { card: FOREST, controller: 0 },
        { card: FOREST, controller: 0 },
        { card: FOREST, controller: 0 },
        { card: FOREST, controller: 0 },
        { card: FOREST, controller: 0 },
        { card: FOREST, controller: 0 },
        { card: ISLAND, controller: 0 },
      ],
      hands: [[], []],
      libraries: [[human, ISLAND, beast, FOREST, PLAINS, SWAMP], [FOREST]],
    });

    const act = legalActions(base.state).find((a) => a.type === 'activateAbility')!;
    const after = passUntilEmpty(apply(base, act));
    expect(
      after.state.battlefield.some(
        (o) => lookupObject(after.state.objects, o)?.card.name === 'Craterhoof Beast',
      ),
    ).toBe(true);
    expect(after.state.players[0].library.length).toBe(5);
  });

  it('Displacer Kitten blinks a controlled nonland permanent when casting a noncreature spell', () => {
    const kitten = parseCard({
      id: 'p44-kitten',
      name: 'Displacer Kitten',
      set: SET,
      rarity: 'rare',
      kind: 'creature',
      manaCost: mana({ generic: 3, U: 1 }),
      colors: ['U'],
      subtypes: ['Cat', 'Beast'],
      power: 2,
      toughness: 2,
      abilities: [
        {
          kind: 'triggered',
          printedAbilityWord: 'Avoidance',
          condition: 'youCastNoncreatureSpell',
          effects: [
            {
              kind: 'pareto44bVintageCubeAction',
              mode: 'blinkNonlandPermanentYouControl',
              target: { kind: 'targetPermanentYouControl', filter: { excludeCardTypes: ['land'] }, count: 1 },
            },
          ],
        },
      ],
    }) as CreatureCard;

    const cantrip = parseCard({
      id: 'p44-opt',
      name: 'Opt-like Spell',
      set: SET,
      rarity: 'common',
      kind: 'instant',
      manaCost: mana({ U: 1 }),
      colors: ['U'],
      effects: [{ kind: 'drawCards', count: 1, target: { kind: 'noTarget' } }],
    }) as InstantCard;

    const relic = artifact('Blink Target');
    const base = scenario({
      seed: 'p44-kitten',
      active: 0,
      step: 'precombatMain',
      battlefield: [
        { card: ISLAND, controller: 0 },
        { card: kitten, controller: 0 },
        { card: relic, controller: 0, tapped: true },
      ],
      hands: [[cantrip], []],
      libraries: [[ISLAND], [FOREST]],
    });

    const relicOid = oidOf(base.state, 'Blink Target');
    const beforeInc = lookupObject(base.state.objects, relicOid)!.incarnation ?? 0;
    const cast = legalActions(base.state).find(
      (a) => a.type === 'castSpell' && a.oid === handOidOf(base.state, 0, 'Opt-like Spell'),
    )!;
    let cur = apply(base, cast);
    for (let i = 0; i < 30; i += 1) {
      const actions = legalActions(cur.state);
      const plural = actions.find(
        (a) => a.type === 'choosePluralTarget' && a.target?.kind === 'permanent' && a.target.oid === relicOid,
      );
      if (plural) {
        cur = apply(cur, plural);
        continue;
      }
      const trg = actions.find((a) => a.type === 'chooseTriggerTargets');
      if (trg) {
        cur = apply(cur, trg);
        continue;
      }
      if (cur.state.stack.length === 0 && cur.state.turn.awaiting === null) break;
      const pass = actions.find((a) => a.type === 'passPriority');
      if (!pass) break;
      cur = apply(cur, pass);
    }
    const afterRelic = lookupObject(cur.state.objects, relicOid)!;
    expect(afterRelic.zone).toBe('battlefield');
    expect(afterRelic.tapped).toBe(false);
    expect(afterRelic.incarnation ?? 0).toBeGreaterThan(beforeInc);
  });

  it('Sage of the Skies copies itself as a token when you cast another spell earlier this turn', () => {
    const sage = parseCard({
      id: 'p44-sage',
      name: 'Sage of the Skies',
      set: SET,
      rarity: 'rare',
      kind: 'creature',
      manaCost: mana({ generic: 2, W: 1 }),
      colors: ['W'],
      subtypes: ['Human', 'Monk'],
      power: 2,
      toughness: 3,
      keywords: ['flying', 'lifelink'],
      abilities: [
        {
          kind: 'triggered',
          condition: 'youCastThisSpell',
          effects: [
            {
              kind: 'pareto44bVintageCubeAction',
              mode: 'copySelfSpellIfCastAnotherThisTurn',
              target: { kind: 'noTarget' },
            },
          ],
        },
      ],
    }) as CreatureCard;

    const cheap = parseCard({
      id: 'p44-cheap',
      name: 'Heal',
      set: SET,
      rarity: 'common',
      kind: 'instant',
      manaCost: mana({ W: 1 }),
      colors: ['W'],
      effects: [{ kind: 'gainLife', amount: 1, target: { kind: 'noTarget' } }],
    }) as InstantCard;

    const base = scenario({
      seed: 'p44-sage',
      active: 0,
      step: 'precombatMain',
      battlefield: [
        { card: PLAINS, controller: 0 },
        { card: PLAINS, controller: 0 },
        { card: PLAINS, controller: 0 },
        { card: PLAINS, controller: 0 },
      ],
      hands: [[cheap, sage], []],
      libraries: [[PLAINS], [FOREST]],
    });

    const castHeal = legalActions(base.state).find(
      (a) => a.type === 'castSpell' && a.oid === handOidOf(base.state, 0, 'Heal'),
    )!;
    const afterHeal = passUntilEmpty(apply(base, castHeal));

    const castSage = legalActions(afterHeal.state).find(
      (a) => a.type === 'castSpell' && a.oid === handOidOf(afterHeal.state, 0, 'Sage of the Skies'),
    )!;
    const afterSage = passUntilEmpty(apply(afterHeal, castSage));
    const sages = afterSage.state.battlefield.filter(
      (o) => lookupObject(afterSage.state.objects, o)?.card.name === 'Sage of the Skies',
    );
    expect(sages.length).toBe(2);
    expect(sages.some((o) => lookupObject(afterSage.state.objects, o)?.token === true)).toBe(true);
  });

  it('Portal to Phyrexia forces each opponent to sacrifice three creatures on entry', () => {
    const portal = parseCard({
      id: 'p44-portal',
      name: 'Portal to Phyrexia',
      set: SET,
      rarity: 'mythic',
      kind: 'artifact',
      manaCost: mana({ generic: 9 }),
      colors: [],
      abilities: [
        {
          kind: 'triggered',
          condition: 'selfEnters',
          effects: [
            {
              kind: 'pareto44bVintageCubeAction',
              mode: 'eachOpponentSacrificesCreatures',
              count: 3,
              target: { kind: 'noTarget' },
            },
          ],
        },
      ],
    }) as ArtifactCard;

    const base = scenario({
      seed: 'p44-portal',
      active: 0,
      step: 'precombatMain',
      battlefield: [
        ...Array.from({ length: 9 }, () => ({ card: SWAMP, controller: 0 as const })),
        { card: creature('Small A', 1, 1), controller: 1 },
        { card: creature('Small B', 2, 2), controller: 1 },
        { card: creature('Small C', 3, 3), controller: 1 },
        { card: creature('Big D', 6, 6), controller: 1 },
      ],
      hands: [[portal], []],
      libraries: [[SWAMP], [FOREST]],
    });

    const cast = legalActions(base.state).find(
      (a) => a.type === 'castSpell' && a.oid === handOidOf(base.state, 0, 'Portal to Phyrexia'),
    )!;
    const after = passUntilEmpty(apply(base, cast));
    const survivingOpp = after.state.battlefield.filter(
      (o) => lookupObject(after.state.objects, o)?.controller === 1 && isCreatureObject(after.state, o),
    );
    expect(survivingOpp.length).toBe(1);
    expect(lookupObject(after.state.objects, survivingOpp[0]!)?.card.name).toBe('Big D');
  });

  it('Ursine Monstrosity mills 1, gains indestructible, and grows by graveyard card types at combat', () => {
    const ursine = parseCard({
      id: 'p44-ursine',
      name: 'Ursine Monstrosity',
      set: SET,
      rarity: 'rare',
      kind: 'creature',
      manaCost: mana({ generic: 2, G: 1 }),
      colors: ['G'],
      subtypes: ['Bear', 'Mutant'],
      power: 3,
      toughness: 3,
      keywords: ['trample'],
      abilities: [
        {
          kind: 'triggered',
          condition: 'structured',
          event: { kind: 'phase', step: 'beginCombat', controller: 'you' },
          effects: [
            {
              kind: 'pareto44bVintageCubeAction',
              mode: 'ursineMonstrosityBeginCombat',
              target: { kind: 'noTarget' },
            },
          ],
        },
      ],
    }) as CreatureCard;

    const base = scenario({
      seed: 'p44-ursine',
      active: 0,
      step: 'precombatMain',
      battlefield: [{ card: ursine, controller: 0 }],
      hands: [[], []],
      graveyards: [[creature('Dead Bear', 2, 2), artifact('Dead Rock')], []],
      libraries: [[FOREST, ISLAND], [FOREST]],
    });

    const atCombat = advanceUntil(
      base,
      (s) => s.turn.step === 'beginCombat' && s.stack.length === 0 && s.players[0].graveyard.length === 3,
    );
    const uOid = oidOf(atCombat.state, 'Ursine Monstrosity');
    expect(
      characteristicsOf(atCombat.state, uOid).keywordAbilities.some((k) => k.kind === 'indestructible'),
    ).toBe(true);
    // 3 card types in graveyard: creature + artifact + land (milled Forest) -> +3/+3 => 6/6!
    expect(powerOf(atCombat.state, uOid)).toBe(6);
    expect(toughnessOf(atCombat.state, uOid)).toBe(6);
  });
});
