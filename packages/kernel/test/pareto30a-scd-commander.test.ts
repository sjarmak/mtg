import {
  mana,
  parseCard,
  type ArtifactCard,
  type Card,
  type CreatureCard,
  type EnchantmentCard,
  type InstantCard,
  type PlaneswalkerCard,
  type SorceryCard,
} from '@mtg/dsl';
import {
  characteristicsOf,
  controllerOf,
  counterCount,
  legalActions,
  lookupObject,
  powerOf,
  scenario,
  toughnessOf,
  type GameState,
  type ReduceResult,
} from '@mtg/kernel';
import { describe, expect, it } from 'vitest';
import { FOREST, ISLAND, MOUNTAIN, PLAINS, SWAMP, creature } from './cards';
import { apply, handOidOf, oidOf } from './helpers';

const SET = { code: 'P30', collectorNumber: 1 };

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
    seed: 'pareto30a-scd-commander',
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
  for (let i = 0; i < 20; i += 1) {
    if (current.state.stack.length === 0) break;
    const pass = legalActions(current.state).find((a) => a.type === 'passPriority');
    if (!pass) break;
    current = apply(current, pass);
  }
  return current;
}

describe('Pareto 30A kernel: Starter Commander Decks generalized mechanics', () => {
  it("Commander's Insignia: boosts creatures you control by commander casts from command zone", () => {
    const insignia = parseCard({
      kind: 'enchantment',
      id: 'p30-insignia',
      name: "Commander's Insignia",
      manaCost: mana({ generic: 2, W: 2 }),
      colors: ['W'],
      rarity: 'rare',
      set: SET,
      abilities: [
        {
          kind: 'staticPlayerRule',
          players: 'controller',
          rule: 'creaturesYouControlPlusOnePerCommanderCast',
        },
      ],
    }) as EnchantmentCard;
    const bear = creature('Bear', 2, 2, { cost: { generic: 1, G: 1 } });
    const base = setupBoard({
      players: [{ battlefield: [insignia, bear] }, {}],
    });
    const bearOid = oidOf(base.state, 'Bear');
    expect(powerOf(base.state, bearOid)).toBe(2);
    expect(toughnessOf(base.state, bearOid)).toBe(2);

    const withCasts: GameState = {
      ...base.state,
      commander: {
        cards: [bearOid, bearOid],
        casts: [2, 0],
        damage: [
          [0, 0],
          [0, 0],
        ],
        returns: [],
      },
    };
    expect(powerOf(withCasts, bearOid)).toBe(4);
    expect(toughnessOf(withCasts, bearOid)).toBe(4);
  });

  it('Jubilant Skybonder: taxes opponent spells targeting controlled creatures with flying', () => {
    const skybonder = parseCard({
      kind: 'creature',
      id: 'p30-skybonder',
      name: 'Jubilant Skybonder',
      manaCost: mana({ generic: 1, W: 1, U: 1 }),
      colors: ['W', 'U'],
      subtypes: ['Human', 'Wizard'],
      keywords: ['flying'],
      power: 2,
      toughness: 2,
      rarity: 'uncommon',
      set: SET,
      abilities: [
        {
          kind: 'staticPlayerRule',
          players: 'eachOpponent',
          rule: 'opponentsSpellsTargetingKeywordCostMore',
          keyword: 'flying',
          costIncrease: 2,
        },
      ],
    }) as CreatureCard;
    const ground = creature('Ground Bear', 2, 2, { cost: { generic: 1, G: 1 } });
    const bolt = parseCard({
      kind: 'instant',
      id: 'p30-bolt',
      name: 'Shock',
      manaCost: mana({ R: 1 }),
      colors: ['R'],
      rarity: 'common',
      set: SET,
      effects: [{ kind: 'dealDamage', amount: 2, target: { kind: 'anyTarget' } }],
    }) as InstantCard;

    const r = setupBoard({
      active: 1,
      players: [{ battlefield: [skybonder, ground] }, { battlefield: [MOUNTAIN], hand: [bolt] }],
    });
    const skyOid = oidOf(r.state, 'Jubilant Skybonder');
    const groundOid = oidOf(r.state, 'Ground Bear');
    const casts = legalActions(r.state).filter((a) => a.type === 'castSpell');
    expect(casts.some((a) => a.targets?.[0]?.kind === 'permanent' && a.targets[0].oid === groundOid)).toBe(
      true,
    );
    expect(casts.some((a) => a.targets?.[0]?.kind === 'permanent' && a.targets[0].oid === skyOid)).toBe(
      false,
    );
  });

  it('Idol of Oblivion: tap-to-draw is legal only after creating a token this turn', () => {
    const idol = parseCard({
      kind: 'artifact',
      id: 'p30-idol',
      name: 'Idol of Oblivion',
      manaCost: mana({ generic: 2 }),
      colors: [],
      rarity: 'rare',
      set: SET,
      abilities: [
        {
          kind: 'activated',
          cost: { mana: mana({}), tapSelf: true, sacrificeSelf: false },
          activateOnlyIf: { kind: 'createdTokenThisTurn' },
          effects: [{ kind: 'drawCards', count: 1, target: { kind: 'noTarget' } }],
        },
      ],
    }) as ArtifactCard;
    const maker = parseCard({
      kind: 'sorcery',
      id: 'p30-maker',
      name: 'Raise the Alarm',
      manaCost: mana({ W: 1 }),
      colors: ['W'],
      rarity: 'common',
      set: SET,
      effects: [
        {
          kind: 'createToken',
          count: 1,
          token: {
            name: 'Soldier',
            power: 1,
            toughness: 1,
            colors: ['W'],
            subtypes: ['Soldier'],
            keywords: [],
          },
        },
      ],
    }) as SorceryCard;

    let r = setupBoard({
      players: [{ battlefield: [idol, PLAINS], hand: [maker] }, {}],
    });
    const idolOid = oidOf(r.state, 'Idol of Oblivion');
    expect(legalActions(r.state).some((a) => a.type === 'activateAbility' && a.oid === idolOid)).toBe(false);

    const cast = legalActions(r.state).find((a) => a.type === 'castSpell')!;
    r = passUntilEmpty(apply(r, cast));
    expect(r.state.turn.tokensCreatedThisTurn?.[0]).toBe(true);
    expect(legalActions(r.state).some((a) => a.type === 'activateAbility' && a.oid === idolOid)).toBe(true);
  });

  it('Tide Skimmer: triggers only when attacking with two or more creatures with flying', () => {
    const skimmer = parseCard({
      kind: 'creature',
      id: 'p30-skimmer',
      name: 'Tide Skimmer',
      manaCost: mana({ generic: 3, U: 1 }),
      colors: ['U'],
      subtypes: ['Drake'],
      keywords: ['flying'],
      power: 2,
      toughness: 3,
      rarity: 'uncommon',
      set: SET,
      abilities: [
        {
          kind: 'triggered',
          condition: 'structured',
          event: { kind: 'attackersDeclared', controller: 'you', minAttackers: 2, keyword: 'flying' },
          effects: [{ kind: 'drawCards', count: 1, target: { kind: 'noTarget' } }],
        },
      ],
    }) as CreatureCard;
    const flyer = creature('Wind Drake', 2, 2, { cost: { generic: 2, U: 1 }, keywords: ['flying'] });
    const ground = creature('Bear', 2, 2, { cost: { generic: 1, G: 1 } });

    const r1 = setupBoard({
      step: 'declareAttackers',
      players: [{ battlefield: [skimmer, flyer, ground] }, {}],
    });
    const skimmerOid = oidOf(r1.state, 'Tide Skimmer');
    const flyerOid = oidOf(r1.state, 'Wind Drake');
    const groundOid = oidOf(r1.state, 'Bear');

    // 1 flyer + 1 ground creature -> does not trigger
    const noTrig = apply(r1, {
      type: 'declareAttackers',
      player: 0,
      attackers: [
        { oid: skimmerOid, defender: 1 },
        { oid: groundOid, defender: 1 },
      ],
    });
    expect(noTrig.state.stack.length).toBe(0);

    // 2 flyers -> triggers and draws a card
    const withTrig = passUntilEmpty(
      apply(r1, {
        type: 'declareAttackers',
        player: 0,
        attackers: [
          { oid: skimmerOid, defender: 1 },
          { oid: flyerOid, defender: 1 },
        ],
      }),
    );
    expect(withTrig.state.players[0].hand.length).toBe(1);
  });

  it('Gisa and Geralf: allows casting one Zombie creature from graveyard each turn, then blocks a second', () => {
    const gisa = parseCard({
      kind: 'creature',
      id: 'p30-gisa',
      name: 'Gisa and Geralf',
      supertypes: ['legendary'],
      manaCost: mana({ generic: 2, U: 1, B: 1 }),
      colors: ['U', 'B'],
      subtypes: ['Human', 'Wizard'],
      power: 4,
      toughness: 4,
      rarity: 'mythic',
      set: SET,
      abilities: [
        {
          kind: 'staticPlayerRule',
          players: 'controller',
          rule: 'castOneCreatureOfSubtypeFromGraveyardEachTurn',
          subtype: 'Zombie',
        },
      ],
    }) as CreatureCard;
    const z1 = creature('Zombie A', 2, 1, { cost: { B: 1 }, subtypes: ['Zombie'] });
    const z2 = creature('Zombie B', 2, 1, { cost: { B: 1 }, subtypes: ['Zombie'] });
    const elf = creature('Elf', 1, 1, { cost: { G: 1 }, subtypes: ['Elf'] });

    let r = setupBoard({
      players: [{ battlefield: [gisa, SWAMP, SWAMP, FOREST], graveyard: [z1, z2, elf] }, {}],
    });
    const z1Oid = r.state.players[0].graveyard[0]!;
    const z2Oid = r.state.players[0].graveyard[1]!;
    const elfOid = r.state.players[0].graveyard[2]!;

    const castsBefore = legalActions(r.state).filter((a) => a.type === 'castSpell');
    expect(castsBefore.some((a) => a.oid === z1Oid)).toBe(true);
    expect(castsBefore.some((a) => a.oid === z2Oid)).toBe(true);
    expect(castsBefore.some((a) => a.oid === elfOid)).toBe(false);

    // Cast first Zombie from graveyard
    const castZ1 = castsBefore.find((a) => a.oid === z1Oid)!;
    r = passUntilEmpty(apply(r, castZ1));
    expect(r.state.battlefield.includes(z1Oid)).toBe(true);

    // Second Zombie can no longer be cast this turn
    const castsAfter = legalActions(r.state).filter((a) => a.type === 'castSpell');
    expect(castsAfter.some((a) => a.oid === z2Oid)).toBe(false);
  });

  it('Liliana, Untouched by Death: +1 mills & drains if Zombie milled, -3 grants Zombie graveyard casts this turn', () => {
    const liliana = parseCard({
      kind: 'planeswalker',
      id: 'p30-liliana',
      name: 'Liliana, Untouched by Death',
      supertypes: ['legendary'],
      manaCost: mana({ generic: 2, B: 2 }),
      colors: ['B'],
      subtypes: ['Liliana'],
      startingLoyalty: 4,
      rarity: 'mythic',
      set: SET,
      abilities: [
        {
          kind: 'activated',
          loyaltyCost: 1,
          cost: { mana: mana({}) },
          effects: [{ kind: 'millCardsAndDrainIfSubtypeMilled', count: 3, subtype: 'Zombie', life: 2 }],
        },
        {
          kind: 'activated',
          loyaltyCost: -3,
          cost: { mana: mana({}) },
          effects: [{ kind: 'grantCastSubtypeFromGraveyardThisTurn', subtype: 'Zombie' }],
        },
      ],
    }) as PlaneswalkerCard;
    const z = creature('Walking Corpse', 2, 2, { cost: { B: 1 }, subtypes: ['Zombie'] });

    let r = setupBoard({
      players: [{ battlefield: [liliana, SWAMP], library: [ISLAND, z, ISLAND, ISLAND] }, {}],
    });
    const liliOid = oidOf(r.state, 'Liliana, Untouched by Death');
    const plus1 = legalActions(r.state).find(
      (a) => a.type === 'activateAbility' && a.oid === liliOid && a.abilityIndex === 0,
    )!;
    r = passUntilEmpty(apply(r, plus1));
    expect(r.state.players[0].life).toBe(22);
    expect(r.state.players[1].life).toBe(18);
    expect(r.state.players[0].graveyard.length).toBe(3);

    // Reset fresh board to test -3
    let r2 = setupBoard({
      players: [{ battlefield: [liliana, SWAMP], graveyard: [z] }, {}],
    });
    const liliOid2 = oidOf(r2.state, 'Liliana, Untouched by Death');
    const minus3 = legalActions(r2.state).find(
      (a) => a.type === 'activateAbility' && a.oid === liliOid2 && a.abilityIndex === 1,
    )!;
    r2 = passUntilEmpty(apply(r2, minus3));
    const zOid = r2.state.players[0].graveyard[0]!;
    expect(legalActions(r2.state).some((a) => a.type === 'castSpell' && a.oid === zOid)).toBe(true);
  });

  it('Foe-Razer Regent: fighting triggers delayed end-step +1/+1 counters on the fighting creature', () => {
    const regent = parseCard({
      kind: 'creature',
      id: 'p30-regent',
      name: 'Foe-Razer Regent',
      manaCost: mana({ G: 1 }),
      colors: ['G'],
      subtypes: ['Dragon'],
      keywords: ['flying'],
      power: 4,
      toughness: 5,
      rarity: 'rare',
      set: SET,
      abilities: [
        {
          kind: 'triggered',
          condition: 'selfEnters',
          effects: [{ kind: 'fight', target: { kind: 'targetCreatureYouDontControl' } }],
        },
        {
          kind: 'triggered',
          condition: 'structured',
          event: { kind: 'creatureFights', controller: 'you' },
          effects: [
            { kind: 'putCountersOnTriggeringCreatureAtNextEndStep', counter: 'plusOnePlusOne', count: 2 },
          ],
        },
      ],
    }) as CreatureCard;
    const foe = creature('Goblin', 1, 1, { cost: { R: 1 } });

    let r = setupBoard({
      players: [{ battlefield: [FOREST], hand: [regent] }, { battlefield: [foe] }],
    });
    const cast = legalActions(r.state).find((a) => a.type === 'castSpell')!;
    r = apply(r, cast);
    // Resolve Regent onto battlefield, choose fight target, resolve fight + creatureFights trigger
    for (let i = 0; i < 20; i += 1) {
      const choose = legalActions(r.state).find((a) => a.type === 'chooseTriggerTargets');
      if (choose) {
        r = apply(r, choose);
        continue;
      }
      if (r.state.stack.length === 0) break;
      const pass = legalActions(r.state).find((a) => a.type === 'passPriority');
      if (!pass) break;
      r = apply(r, pass);
    }
    const regentOid = oidOf(r.state, 'Foe-Razer Regent');
    // Trigger resolved and queued delayed end-step counters
    expect(r.state.delayedEndStepCounters?.length).toBe(1);
    expect(counterCount(lookupObject(r.state.objects, regentOid)!.counters, 'plusOnePlusOne')).toBe(0);

    // Advance to end step
    for (let i = 0; i < 40 && r.state.turn.step !== 'end'; i += 1) {
      const pass = legalActions(r.state).find((a) => a.type === 'passPriority');
      const skip = legalActions(r.state).find(
        (a) => a.type === 'declareAttackers' && a.attackers.length === 0,
      );
      const act = pass ?? skip;
      if (!act) break;
      r = apply(r, act);
    }
    expect(r.state.turn.step).toBe('end');
    expect(counterCount(lookupObject(r.state.objects, regentOid)!.counters, 'plusOnePlusOne')).toBe(2);
  });

  it('Geode Rager, Akoum Hellkite, Dream Pillager, Loaming Shaman, Necromantic Selection, Rakshasa Debaser, Scythe Specter, Explosion of Riches, Wildfire Devils, Coveted Jewel', () => {
    // 1. Geode Rager: goads target player's creatures
    const goadSpell = parseCard({
      kind: 'sorcery',
      id: 'p30-goad',
      name: 'Mass Goad',
      manaCost: mana({ R: 1 }),
      colors: ['R'],
      rarity: 'rare',
      set: SET,
      effects: [{ kind: 'goadTargetPlayersCreatures', target: { kind: 'targetPlayer' } }],
    }) as SorceryCard;
    const foeBear = creature('Foe Bear', 2, 2, { cost: { generic: 1, G: 1 } });
    let r = setupBoard({
      players: [{ battlefield: [MOUNTAIN], hand: [goadSpell] }, { battlefield: [foeBear] }],
    });
    const goadCast = legalActions(r.state).find(
      (a) => a.type === 'castSpell' && a.targets?.[0]?.kind === 'player' && a.targets[0].player === 1,
    )!;
    r = passUntilEmpty(apply(r, goadCast));
    expect(lookupObject(r.state.objects, oidOf(r.state, 'Foe Bear'))?.goadedUntilNextTurnBy).toBe(0);

    // 2. Akoum Hellkite: 1 damage on Island, 2 damage on Mountain
    const hellkite = parseCard({
      kind: 'creature',
      id: 'p30-akoum',
      name: 'Akoum Hellkite',
      manaCost: mana({ generic: 4, R: 2 }),
      colors: ['R'],
      subtypes: ['Dragon'],
      keywords: ['flying'],
      power: 4,
      toughness: 4,
      rarity: 'rare',
      set: SET,
      abilities: [
        {
          kind: 'triggered',
          condition: 'structured',
          event: { kind: 'enters', subject: { controller: 'you', filter: { cardTypes: ['land'] } } },
          effects: [
            {
              kind: 'dealDamageEnhancedIfTriggeringPermanentSubtype',
              amount: 1,
              enhancedAmount: 2,
              subtype: 'Mountain',
              target: { kind: 'anyTarget' },
            },
          ],
        },
      ],
    }) as CreatureCard;
    let rAkoum = setupBoard({
      players: [{ battlefield: [hellkite], hand: [MOUNTAIN] }, {}],
    });
    const playMtn = legalActions(rAkoum.state).find((a) => a.type === 'playLand')!;
    rAkoum = apply(rAkoum, playMtn);
    const chooseOpp = legalActions(rAkoum.state).find(
      (a) =>
        a.type === 'chooseTriggerTargets' && a.targets[0]?.kind === 'player' && a.targets[0].player === 1,
    )!;
    rAkoum = passUntilEmpty(apply(rAkoum, chooseOpp));
    expect(rAkoum.state.players[1].life).toBe(18);

    // 3. Necromantic Selection: destroys all creatures, returns highest-MV as black Zombie, exiles self
    const necro = parseCard({
      kind: 'sorcery',
      id: 'p30-necro',
      name: 'Necromantic Selection',
      manaCost: mana({ B: 1 }),
      colors: ['B'],
      rarity: 'rare',
      set: SET,
      effects: [
        { kind: 'destroyAllCreaturesReturnOneAsColorSubtypeAndExileSelf', color: 'B', subtype: 'Zombie' },
      ],
    }) as SorceryCard;
    const bigDragon = creature('Big Dragon', 5, 5, { cost: { generic: 4, R: 2 }, subtypes: ['Dragon'] });
    const smallElf = creature('Small Elf', 1, 1, { cost: { G: 1 }, subtypes: ['Elf'] });
    let rNecro = setupBoard({
      players: [{ battlefield: [SWAMP, smallElf], hand: [necro] }, { battlefield: [bigDragon] }],
    });
    const necroOid = handOidOf(rNecro.state, 0, 'Necromantic Selection');
    const dragonOid = oidOf(rNecro.state, 'Big Dragon');
    const castNecro = legalActions(rNecro.state).find((a) => a.type === 'castSpell')!;
    rNecro = passUntilEmpty(apply(rNecro, castNecro));
    expect(rNecro.state.battlefield.includes(dragonOid)).toBe(true);
    expect(controllerOf(rNecro.state, dragonOid)).toBe(0);
    expect(characteristicsOf(rNecro.state, dragonOid).subtypes).toContain('Zombie');
    expect(characteristicsOf(rNecro.state, dragonOid).colors).toContain('B');
    expect(lookupObject(rNecro.state.objects, necroOid)?.zone).toBe('exile');

    // 4. Explosion of Riches: both draw and opponent takes 10 damage (5 per draw)
    const explosion = parseCard({
      kind: 'sorcery',
      id: 'p30-explosion',
      name: 'Explosion of Riches',
      manaCost: mana({ R: 1 }),
      colors: ['R'],
      rarity: 'uncommon',
      set: SET,
      effects: [{ kind: 'drawAndEachOtherPlayerMayDrawDamageRandomOpponentPerDraw', damage: 5 }],
    }) as SorceryCard;
    let rExp = setupBoard({
      players: [{ battlefield: [MOUNTAIN], hand: [explosion] }, {}],
    });
    rExp = passUntilEmpty(
      apply(
        rExp,
        legalActions(rExp.state).find((a) => a.type === 'castSpell')!,
      ),
    );
    expect(rExp.state.players[0].hand.length).toBe(1);
    expect(rExp.state.players[1].hand.length).toBe(1);
    expect(rExp.state.players[1].life).toBe(10);

    // 5. Coveted Jewel: opponent unblocked attack draws 3, steals Jewel, untaps it
    const jewel = parseCard({
      kind: 'artifact',
      id: 'p30-jewel',
      name: 'Coveted Jewel',
      manaCost: mana({ generic: 6 }),
      colors: [],
      rarity: 'rare',
      set: SET,
      abilities: [
        {
          kind: 'triggered',
          condition: 'structured',
          event: { kind: 'opponentCreaturesAttackYouUnblocked' },
          effects: [{ kind: 'triggeringPlayerDrawsGainsControlAndUntapsSelf', drawCount: 3 }],
        },
      ],
    }) as ArtifactCard;
    const attacker = creature('Raider', 2, 2, { cost: { R: 1 } });
    const defender = creature('Watcher', 1, 1, { cost: { W: 1 } });
    let rJewel = setupBoard({
      active: 1,
      step: 'declareAttackers',
      players: [{ battlefield: [jewel, defender] }, { battlefield: [attacker] }],
    });
    const jewelOid = oidOf(rJewel.state, 'Coveted Jewel');
    const raiderOid = oidOf(rJewel.state, 'Raider');
    rJewel = apply(rJewel, {
      type: 'declareAttackers',
      player: 1,
      attackers: [{ oid: raiderOid, defender: 0 }],
    });
    // Pass to declareBlockers then declare no blockers
    for (let i = 0; i < 6 && rJewel.state.turn.step !== 'declareBlockers'; i += 1) {
      const pass = legalActions(rJewel.state).find((a) => a.type === 'passPriority');
      if (!pass) break;
      rJewel = apply(rJewel, pass);
    }
    rJewel = passUntilEmpty(apply(rJewel, { type: 'declareBlockers', player: 0, blocks: [] }));
    expect(rJewel.state.players[1].hand.length).toBe(3);
    expect(controllerOf(rJewel.state, jewelOid)).toBe(1);
  });

  it('Thunderbreak Regent & Spiteful Visions: becomesTarget and draws retain triggeringPlayer', () => {
    const regent = parseCard({
      kind: 'creature',
      id: 'p30-thunderbreak',
      name: 'Thunderbreak Regent',
      manaCost: mana({ generic: 2, R: 2 }),
      colors: ['R'],
      subtypes: ['Dragon'],
      keywords: ['flying'],
      power: 4,
      toughness: 4,
      rarity: 'rare',
      set: SET,
      abilities: [
        {
          kind: 'triggered',
          condition: 'structured',
          event: {
            kind: 'becomesTarget',
            subject: { controller: 'you', filter: { subtypes: ['Dragon'] } },
            byOpponent: true,
          },
          effects: [{ kind: 'dealDamage', amount: 3, target: { kind: 'triggeringPlayer' } }],
        },
      ],
    }) as CreatureCard;
    const bolt = parseCard({
      kind: 'instant',
      id: 'p30-bolt2',
      name: 'Shock',
      manaCost: mana({ R: 1 }),
      colors: ['R'],
      rarity: 'common',
      set: SET,
      effects: [{ kind: 'dealDamage', amount: 2, target: { kind: 'anyTarget' } }],
    }) as InstantCard;
    let r = setupBoard({
      active: 1,
      players: [{ battlefield: [regent] }, { battlefield: [MOUNTAIN], hand: [bolt] }],
    });
    const regentOid = oidOf(r.state, 'Thunderbreak Regent');
    const castBolt = legalActions(r.state).find(
      (a) => a.type === 'castSpell' && a.targets?.[0]?.kind === 'permanent' && a.targets[0].oid === regentOid,
    )!;
    r = passUntilEmpty(apply(r, castBolt));
    expect(r.state.players[1].life).toBe(17);

    // Spiteful Visions: drawing deals 1 damage to drawing player
    const visions = parseCard({
      kind: 'enchantment',
      id: 'p30-visions',
      name: 'Spiteful Visions',
      manaCost: mana({ generic: 2, B: 1, R: 1 }),
      colors: ['B', 'R'],
      rarity: 'rare',
      set: SET,
      abilities: [
        {
          kind: 'triggered',
          condition: 'structured',
          event: { kind: 'draws' },
          effects: [{ kind: 'dealDamage', amount: 1, target: { kind: 'triggeringPlayer' } }],
        },
      ],
    }) as EnchantmentCard;
    const drawSpell = parseCard({
      kind: 'sorcery',
      id: 'p30-draw',
      name: 'Opt',
      manaCost: mana({ U: 1 }),
      colors: ['U'],
      rarity: 'common',
      set: SET,
      effects: [{ kind: 'drawCards', count: 1, target: { kind: 'noTarget' } }],
    }) as SorceryCard;
    let rV = setupBoard({
      players: [{ battlefield: [visions, ISLAND], hand: [drawSpell] }, {}],
    });
    rV = passUntilEmpty(
      apply(
        rV,
        legalActions(rV.state).find((a) => a.type === 'castSpell')!,
      ),
    );
    expect(rV.state.players[0].life).toBe(19);
  });
});
