import {
  mana,
  parseCard,
  type Card,
  type CreatureCard,
  type EnchantmentCard,
  type InstantCard,
  type PlaneswalkerCard,
  type SorceryCard,
} from '@mtg/dsl';
import {
  counterCount,
  legalActions,
  lookupObject,
  powerOf,
  scenario,
  toughnessOf,
  type ReduceResult,
} from '@mtg/kernel';
import { describe, expect, it } from 'vitest';
import { FOREST, ISLAND, MOUNTAIN, PLAINS, SWAMP, creature, instant } from './cards';
import { apply, handOidOf, oidOf } from './helpers';

const SET = { code: 'W21', collectorNumber: 1 };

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

describe('Wave 21 Commander precon mechanics', () => {
  it('Sunburst: enters with +1/+1 counters equal to colors of mana spent to cast it', () => {
    const etchedOracle = parseCard({
      kind: 'creature',
      id: 'w21-etched-oracle',
      name: 'Etched Oracle',
      manaCost: mana({ generic: 4 }),
      colors: [],
      artifact: true,
      subtypes: ['Wizard'],
      power: 0,
      toughness: 0,
      entryReplacement: {
        kind: 'entersWithCounters',
        counter: 'plusOnePlusOne',
        count: { kind: 'colorsOfManaSpentToCast', printedSunburst: 'creature' },
      },
      abilities: [
        {
          kind: 'activated',
          cost: {
            mana: mana({ generic: 1 }),
            removeCounter: { counter: 'plusOnePlusOne', count: 4 },
          },
          printedSourceReference: 'thisCreature',
          effects: [{ kind: 'drawCards', count: 3, target: { kind: 'targetPlayer' } }],
        },
      ],
      rarity: 'uncommon',
      set: SET,
    }) as CreatureCard;

    const base = scenario({
      seed: 'w21-sunburst',
      active: 0,
      step: 'precombatMain',
      battlefield: [
        { card: PLAINS, controller: 0 },
        { card: ISLAND, controller: 0 },
        { card: SWAMP, controller: 0 },
        { card: MOUNTAIN, controller: 0 },
      ],
      hands: [[etchedOracle], []],
      libraries: [
        [FOREST, FOREST],
        [FOREST, FOREST],
      ],
    });

    const cast = apply(base, {
      type: 'castSpell',
      player: 0,
      oid: handOidOf(base.state, 0, 'Etched Oracle'),
      targets: [],
    });
    const resolved = passUntilEmpty(cast);
    const oracleOid = oidOf(resolved.state, 'Etched Oracle');
    expect(counterCount(lookupObject(resolved.state.objects, oracleOid)!.counters, 'plusOnePlusOne')).toBe(4);
    expect(powerOf(resolved.state, oracleOid)).toBe(4);
    expect(toughnessOf(resolved.state, oracleOid)).toBe(4);
  });

  it('Read the Runes: draws X then prompts to discard a card or sacrifice a permanent for each drawn card', () => {
    const readTheRunes = parseCard({
      kind: 'instant',
      id: 'w21-read-the-runes',
      name: 'Read the Runes',
      manaCost: mana({ U: 1, hasX: true }),
      colors: ['U'],
      effects: [
        {
          kind: 'wave21CommanderAction',
          mode: 'drawXThenDiscardUnlessSacrifice',
          target: { kind: 'noTarget' },
        },
      ],
      rarity: 'rare',
      set: SET,
    }) as InstantCard;

    const bear = creature('Grizzly Bears', 2, 2, { subtypes: ['Bear'] });
    const base = scenario({
      seed: 'w21-read-the-runes',
      active: 0,
      step: 'precombatMain',
      battlefield: [
        { card: ISLAND, controller: 0 },
        { card: ISLAND, controller: 0 },
        { card: ISLAND, controller: 0 },
        { card: bear, controller: 0 },
      ],
      hands: [[readTheRunes], []],
      libraries: [
        [PLAINS, SWAMP, FOREST],
        [FOREST, FOREST],
      ],
    });

    const cast = apply(base, {
      type: 'castSpell',
      player: 0,
      oid: handOidOf(base.state, 0, 'Read the Runes'),
      targets: [null],
      x: 2,
    });
    const paused1 = passUntilEmpty(cast);
    expect(paused1.state.turn.awaiting).toBe('resolutionChoice');
    expect(paused1.state.players[0].hand).toHaveLength(2);

    const sacOption = paused1.state.pendingResolutionChoice!.options.find((opt) =>
      opt.startsWith(`sac:${oidOf(paused1.state, 'Grizzly Bears')}`),
    );
    expect(sacOption).toBeDefined();
    const paused2 = apply(paused1, { type: 'answerResolutionChoice', player: 0, option: sacOption! });
    expect(paused2.state.turn.awaiting).toBe('resolutionChoice');
    expect(paused2.state.players[0].graveyard).toHaveLength(1); // sacrificed Bear (spell finishes moving to graveyard after resolution)

    const discardOption = paused2.state.pendingResolutionChoice!.options.find((opt) =>
      opt.startsWith('hand:'),
    );
    const done = apply(paused2, { type: 'answerResolutionChoice', player: 0, option: discardOption! });
    expect(done.state.turn.awaiting).toBeNull();
    expect(done.state.players[0].hand).toHaveLength(1);
    expect(done.state.players[0].graveyard).toHaveLength(3);
  });

  it('Ancient Excavation: draws cards equal to hand size then discards that many', () => {
    const ancientExcavation = parseCard({
      kind: 'instant',
      id: 'w21-ancient-excavation',
      name: 'Ancient Excavation',
      manaCost: mana({ generic: 2, U: 1, B: 1 }),
      colors: ['U', 'B'],
      effects: [
        {
          kind: 'wave21CommanderAction',
          mode: 'drawEqualToHandSizeThenDiscardSame',
          target: { kind: 'noTarget' },
        },
      ],
      rarity: 'uncommon',
      set: SET,
    }) as InstantCard;

    const base = scenario({
      seed: 'w21-ancient-excavation',
      active: 0,
      step: 'precombatMain',
      battlefield: [
        { card: ISLAND, controller: 0 },
        { card: ISLAND, controller: 0 },
        { card: SWAMP, controller: 0 },
        { card: SWAMP, controller: 0 },
      ],
      hands: [[ancientExcavation, PLAINS, FOREST], []],
      libraries: [
        [MOUNTAIN, ISLAND, SWAMP],
        [FOREST, FOREST],
      ],
    });

    const cast = apply(base, {
      type: 'castSpell',
      player: 0,
      oid: handOidOf(base.state, 0, 'Ancient Excavation'),
      targets: [null],
    });
    // Hand had 2 other cards when Ancient Excavation resolved -> draws 2 (now 4 in hand), must discard 2.
    let cur = passUntilEmpty(cast);
    expect(cur.state.turn.awaiting).toBe('resolutionChoice');
    expect(cur.state.players[0].hand).toHaveLength(4);
    const opt1 = cur.state.pendingResolutionChoice!.options[0]!;
    cur = apply(cur, { type: 'answerResolutionChoice', player: 0, option: opt1 });
    expect(cur.state.turn.awaiting).toBe('resolutionChoice');
    const opt2 = cur.state.pendingResolutionChoice!.options[0]!;
    cur = apply(cur, { type: 'answerResolutionChoice', player: 0, option: opt2 });
    expect(cur.state.turn.awaiting).toBeNull();
    expect(cur.state.players[0].hand).toHaveLength(2);
  });

  it('Parting Thoughts: destroys target creature and draws/loses life equal to counters on it', () => {
    const partingThoughts = parseCard({
      kind: 'sorcery',
      id: 'w21-parting-thoughts',
      name: 'Parting Thoughts',
      manaCost: mana({ generic: 2, B: 1 }),
      colors: ['B'],
      effects: [
        {
          kind: 'wave21CommanderAction',
          mode: 'destroyTargetCreatureAndDrawLoseLifeEqualToCounters',
          target: { kind: 'targetCreature' },
        },
      ],
      rarity: 'uncommon',
      set: SET,
    }) as SorceryCard;

    const hydra = parseCard({
      kind: 'creature',
      id: 'w21-counter-bear',
      name: 'Counter Bear',
      manaCost: mana({ generic: 1, G: 1 }),
      colors: ['G'],
      subtypes: ['Bear'],
      power: 1,
      toughness: 1,
      entryReplacement: { kind: 'entersWithCounters', counter: 'plusOnePlusOne', count: 3 },
      abilities: [],
      rarity: 'common',
      set: SET,
    }) as CreatureCard;

    const base = scenario({
      seed: 'w21-parting-thoughts',
      active: 1,
      step: 'precombatMain',
      battlefield: [
        { card: SWAMP, controller: 0 },
        { card: SWAMP, controller: 0 },
        { card: SWAMP, controller: 0 },
        { card: FOREST, controller: 1 },
        { card: FOREST, controller: 1 },
      ],
      hands: [[partingThoughts], [hydra]],
      libraries: [
        [PLAINS, ISLAND, MOUNTAIN, FOREST],
        [FOREST, FOREST],
      ],
    });

    let setup = apply(base, {
      type: 'castSpell',
      player: 1,
      oid: handOidOf(base.state, 1, 'Counter Bear'),
      targets: [],
    });
    setup = passUntilEmpty(setup);
    while (setup.state.turn.active !== 0 || setup.state.turn.step !== 'precombatMain') {
      const pass = legalActions(setup.state).find((a) => a.type === 'passPriority');
      if (!pass) break;
      setup = apply(setup, pass);
    }

    const hydraOid = oidOf(setup.state, 'Counter Bear');
    const cast = apply(setup, {
      type: 'castSpell',
      player: 0,
      oid: handOidOf(setup.state, 0, 'Parting Thoughts'),
      targets: [{ kind: 'permanent', oid: hydraOid }],
    });
    const done = passUntilEmpty(cast);
    expect(lookupObject(done.state.objects, hydraOid)?.zone).toBe('graveyard');
    expect(done.state.players[0].hand).toHaveLength(4); // drew 1 at start of turn + 3 from Parting Thoughts
    expect(done.state.players[0].life).toBe(17);
  });

  it('Bone Devourer: enters with +1/+1 counters per creature died this turn and draws/loses life on death', () => {
    const boneDevourer = parseCard({
      kind: 'creature',
      id: 'w21-bone-devourer',
      name: 'Bone Devourer',
      manaCost: mana({ generic: 3, B: 1 }),
      colors: ['B'],
      subtypes: ['Dragon'],
      keywords: ['flying'],
      keywordAbilities: [{ kind: 'flash' }],
      power: 2,
      toughness: 2,
      entryReplacement: {
        kind: 'entersWithCounters',
        counter: 'plusOnePlusOne',
        count: { kind: 'creaturesDiedThisTurn', printedEqualTo: true },
      },
      printedEntryReference: 'thisCreature',
      abilities: [
        {
          kind: 'triggered',
          condition: 'selfDies',
          printedSourceReference: 'thisCreature',
          effects: [
            {
              kind: 'wave21CommanderAction',
              mode: 'drawAndLoseLifeEqualToSelfCounters',
              target: { kind: 'noTarget' },
              counter: 'plusOnePlusOne',
            },
          ],
        },
      ],
      rarity: 'rare',
      set: SET,
    }) as CreatureCard;

    const fodder1 = creature('Fodder One', 1, 1);
    const fodder2 = creature('Fodder Two', 1, 1);
    const kill = instant(
      'Dark Banishing One',
      [{ kind: 'destroyPermanent', target: { kind: 'targetCreature' } }],
      {
        B: 1,
      },
    );
    const kill2 = instant(
      'Dark Banishing Two',
      [{ kind: 'destroyPermanent', target: { kind: 'targetCreature' } }],
      {
        B: 1,
      },
    );
    const kill3 = instant(
      'Dark Banishing Three',
      [{ kind: 'destroyPermanent', target: { kind: 'targetCreature' } }],
      { B: 1 },
    );

    const base = scenario({
      seed: 'w21-bone-devourer',
      active: 0,
      step: 'precombatMain',
      battlefield: [
        ...Array<Card>(10)
          .fill(SWAMP)
          .map((card) => ({ card, controller: 0 as const })),
        { card: fodder1, controller: 1 },
        { card: fodder2, controller: 1 },
      ],
      hands: [[kill, kill2, boneDevourer, kill3], []],
      libraries: [[PLAINS, ISLAND, FOREST], [FOREST]],
    });

    let cur = apply(base, {
      type: 'castSpell',
      player: 0,
      oid: base.state.players[0].hand[0]!,
      targets: [{ kind: 'permanent', oid: oidOf(base.state, 'Fodder One') }],
    });
    cur = passUntilEmpty(cur);
    cur = apply(cur, {
      type: 'castSpell',
      player: 0,
      oid: cur.state.players[0].hand[0]!,
      targets: [{ kind: 'permanent', oid: oidOf(cur.state, 'Fodder Two') }],
    });
    cur = passUntilEmpty(cur);

    cur = apply(cur, {
      type: 'castSpell',
      player: 0,
      oid: handOidOf(cur.state, 0, 'Bone Devourer'),
      targets: [],
    });
    cur = passUntilEmpty(cur);

    const devourerOid = oidOf(cur.state, 'Bone Devourer');
    expect(counterCount(lookupObject(cur.state.objects, devourerOid)!.counters, 'plusOnePlusOne')).toBe(2);
    expect(powerOf(cur.state, devourerOid)).toBe(4);

    cur = apply(cur, {
      type: 'castSpell',
      player: 0,
      oid: cur.state.players[0].hand[0]!,
      targets: [{ kind: 'permanent', oid: devourerOid }],
    });
    cur = passUntilEmpty(cur);
    expect(cur.state.players[0].hand).toHaveLength(2);
    expect(cur.state.players[0].life).toBe(18);
  });

  it('Gix, Yawgmoth Praetor: triggers optional pay-1-life draw on combat damage and activates Discard X exile-play', () => {
    const gix = parseCard({
      kind: 'creature',
      id: 'w21-gix',
      name: 'Gix, Yawgmoth Praetor',
      manaCost: mana({ generic: 1, B: 2 }),
      colors: ['B'],
      supertypes: ['legendary'],
      subtypes: ['Phyrexian', 'Praetor'],
      power: 3,
      toughness: 3,
      abilities: [
        {
          kind: 'triggered',
          condition: 'structured',
          event: {
            kind: 'combatDamageToPlayer',
            subject: { filter: { cardTypes: ['creature'] } },
            recipient: 'opponent',
            printedOneOfYourOpponents: true,
          },
          effects: [
            {
              kind: 'wave21CommanderAction',
              mode: 'triggeringCreatureControllerMayPayLifeDraw',
              target: { kind: 'noTarget' },
              life: 1,
              draw: 1,
            },
          ],
        },
        {
          kind: 'activated',
          cost: {
            mana: mana({ generic: 4, B: 3 }),
            discardX: true,
          },
          effects: [
            {
              kind: 'wave21CommanderAction',
              mode: 'exileTopXOpponentLibraryPlayFree',
              target: { kind: 'targetOpponent' },
            },
          ],
        },
      ],
      rarity: 'mythic',
      set: SET,
    }) as CreatureCard;

    const attacker = creature('Eager Knight', 2, 2);
    const oppBear = creature('Exiled Bear', 2, 2, { cost: { generic: 1, G: 1 } });

    const combatBase = scenario({
      seed: 'w21-gix-combat',
      active: 0,
      step: 'declareAttackers',
      battlefield: [
        { card: gix, controller: 0 },
        { card: attacker, controller: 0 },
        ...Array<Card>(7)
          .fill(SWAMP)
          .map((card) => ({ card, controller: 0 as const })),
      ],
      hands: [[PLAINS], []],
      libraries: [
        [ISLAND, FOREST],
        [oppBear, MOUNTAIN],
      ],
    });

    let afterCombat = apply(combatBase, {
      type: 'declareAttackers',
      player: 0,
      attackers: [{ oid: oidOf(combatBase.state, 'Eager Knight'), defender: 1 }],
    });
    for (let guard = 0; guard < 30; guard += 1) {
      if (afterCombat.state.turn.awaiting === 'resolutionChoice') break;
      const blockers = legalActions(afterCombat.state).find(
        (a) => a.type === 'declareBlockers' && a.blocks.length === 0,
      );
      if (blockers) {
        afterCombat = apply(afterCombat, blockers);
        continue;
      }
      const pass = legalActions(afterCombat.state).find((a) => a.type === 'passPriority');
      if (!pass) break;
      afterCombat = apply(afterCombat, pass);
    }
    expect(afterCombat.state.turn.awaiting).toBe('resolutionChoice');
    const afterGixTrigger = apply(afterCombat, {
      type: 'answerResolutionChoice',
      player: 0,
      option: 'payLife',
    });
    expect(afterGixTrigger.state.players[0].life).toBe(19);
    expect(afterGixTrigger.state.players[0].hand).toHaveLength(2);
    expect(afterGixTrigger.state.players[1].life).toBe(18);

    // Move to postcombatMain and activate Gix discarding 2 cards to exile top 2 of opponent's library.
    let main = afterGixTrigger;
    while (main.state.turn.step !== 'postcombatMain' || main.state.stack.length > 0) {
      const pass = legalActions(main.state).find((a) => a.type === 'passPriority');
      if (!pass) break;
      main = apply(main, pass);
    }
    const gixOid = oidOf(main.state, 'Gix, Yawgmoth Praetor');
    const activateX2 = legalActions(main.state).find(
      (a) => a.type === 'activateAbility' && a.oid === gixOid && a.x === 2,
    );
    expect(activateX2).toBeDefined();
    let afterAct = passUntilEmpty(apply(main, activateX2!));
    expect(afterAct.state.players[0].hand).toHaveLength(0);
    expect(afterAct.state.exile).toHaveLength(2);

    // Opponent's Exiled Bear is castable without paying mana cost!
    const exiledBearOid = afterAct.state.exile.find(
      (id) => lookupObject(afterAct.state.objects, id)?.card.name === 'Exiled Bear',
    )!;
    const freeCast = legalActions(afterAct.state).find(
      (a) => a.type === 'castSpell' && a.oid === exiledBearOid,
    );
    expect(freeCast).toBeDefined();
    afterAct = passUntilEmpty(apply(afterAct, freeCast!));
    expect(lookupObject(afterAct.state.objects, exiledBearOid)?.zone).toBe('battlefield');
    expect(lookupObject(afterAct.state.objects, exiledBearOid)?.controller).toBe(0);
  });

  it('Bitter Triumph: supports discarding a card or paying 3 life as an additional cost', () => {
    const bitterTriumph = parseCard({
      kind: 'instant',
      id: 'w21-bitter-triumph',
      name: 'Bitter Triumph',
      manaCost: mana({ generic: 1, B: 1 }),
      colors: ['B'],
      additionalCost: { discardOrPayLife: { discard: 1, life: 3 } },
      effects: [
        {
          kind: 'destroyPermanent',
          target: { kind: 'targetPermanent', filter: { cardTypes: ['creature', 'planeswalker'] } },
        },
      ],
      rarity: 'uncommon',
      set: SET,
    }) as InstantCard;

    const targetCreature = creature('Target Beast', 3, 3);
    const base = scenario({
      seed: 'w21-bitter-triumph',
      active: 0,
      step: 'precombatMain',
      battlefield: [
        { card: SWAMP, controller: 0 },
        { card: SWAMP, controller: 0 },
        { card: targetCreature, controller: 1 },
      ],
      hands: [[bitterTriumph, PLAINS], []],
      libraries: [[ISLAND], [FOREST]],
    });

    const spellOid = handOidOf(base.state, 0, 'Bitter Triumph');
    const targetOid = oidOf(base.state, 'Target Beast');
    const options = legalActions(base.state).filter((a) => a.type === 'castSpell' && a.oid === spellOid);
    const payLifeOpt = options.find((a) => a.type === 'castSpell' && (a.discards?.length ?? 0) === 0);
    const discardOpt = options.find((a) => a.type === 'castSpell' && (a.discards?.length ?? 0) === 1);
    expect(payLifeOpt).toBeDefined();
    expect(discardOpt).toBeDefined();

    // Casting by paying 3 life preserves the other card in hand and costs 3 life.
    const paidLife = passUntilEmpty(apply(base, payLifeOpt!));
    expect(paidLife.state.players[0].life).toBe(17);
    expect(paidLife.state.players[0].hand).toHaveLength(1);
    expect(lookupObject(paidLife.state.objects, targetOid)?.zone).toBe('graveyard');

    // Casting by discarding keeps life at 20 and discards the other card.
    const discarded = passUntilEmpty(apply(base, discardOpt!));
    expect(discarded.state.players[0].life).toBe(20);
    expect(discarded.state.players[0].hand).toHaveLength(0);
    expect(lookupObject(discarded.state.objects, targetOid)?.zone).toBe('graveyard');
  });

  it('Divine Visitation & Kaya, Geist Hunter: Angel replacement, token doubling, +1 counter on token, and -6 graveyard Spirit tokens', () => {
    const divineVisitation = parseCard({
      kind: 'enchantment',
      id: 'w21-divine-visitation',
      name: 'Divine Visitation',
      manaCost: mana({ generic: 3, W: 2 }),
      colors: ['W'],
      abilities: [
        { kind: 'staticPlayerRule', players: 'controller', rule: 'replaceCreatureTokensWithAngels' },
      ],
      rarity: 'mythic',
      set: SET,
    }) as EnchantmentCard;

    const kaya = parseCard({
      kind: 'planeswalker',
      id: 'w21-kaya',
      name: 'Kaya, Geist Hunter',
      manaCost: mana({ generic: 1, W: 1, B: 1 }),
      colors: ['W', 'B'],
      supertypes: ['legendary'],
      subtypes: ['Kaya'],
      startingLoyalty: 6,
      printedLoyaltyUnbracketed: true,
      abilities: [
        {
          kind: 'activated',
          loyaltyCost: 1,
          cost: { mana: {} },
          effects: [
            {
              kind: 'grantKeywordUntilEndOfTurn',
              keyword: 'deathtouch',
              target: { kind: 'noTarget' },
              scope: 'permanentsYouControl',
              scopeFilter: { cardTypes: ['creature'] },
            },
            {
              kind: 'wave21CommanderAction',
              mode: 'putCounterOnUpToOneToken',
              target: { kind: 'targetCreatureYouControl', count: 1, filter: { token: true } },
              counter: 'plusOnePlusOne',
              count: 1,
            },
          ],
        },
        {
          kind: 'activated',
          loyaltyCost: -2,
          cost: { mana: {} },
          effects: [
            {
              kind: 'pareto38bTokenReplacementOrTrigger',
              mode: 'doubleTokensUntilEot',
              appliesTo: 'you',
              tokenFilter: 'any',
            },
          ],
        },
        {
          kind: 'activated',
          loyaltyCost: -6,
          cost: { mana: {} },
          effects: [
            {
              kind: 'wave21CommanderAction',
              mode: 'exileAllGraveyardsCreateSpiritPerCard',
              target: { kind: 'noTarget' },
              tokenPower: 1,
              tokenToughness: 1,
              tokenColor: 'W',
              tokenSubtypes: ['Spirit'],
              tokenKeywords: ['flying'],
            },
          ],
        },
      ],
      rarity: 'mythic',
      set: SET,
    }) as PlaneswalkerCard;

    const makeSoldier = parseCard({
      kind: 'sorcery',
      id: 'w21-make-soldier',
      name: 'Raise One',
      manaCost: mana({ W: 1 }),
      colors: ['W'],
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
      rarity: 'common',
      set: SET,
    }) as SorceryCard;

    // 1. Activate Kaya -2 (double tokens), then cast Raise One with Divine Visitation out -> two 4/4 Angels!
    const base = scenario({
      seed: 'w21-kaya-divine',
      active: 0,
      step: 'precombatMain',
      battlefield: [
        { card: divineVisitation, controller: 0 },
        { card: kaya, controller: 0 },
        { card: PLAINS, controller: 0 },
      ],
      hands: [[makeSoldier], []],
      graveyards: [[ISLAND, SWAMP], [FOREST]],
      libraries: [[PLAINS], [FOREST]],
    });

    const kayaOid = oidOf(base.state, 'Kaya, Geist Hunter');
    const actMinus2 = legalActions(base.state).find(
      (a) => a.type === 'activateAbility' && a.oid === kayaOid && a.abilityIndex === 1,
    );
    expect(actMinus2).toBeDefined();
    let cur = passUntilEmpty(apply(base, actMinus2!));

    cur = apply(cur, {
      type: 'castSpell',
      player: 0,
      oid: handOidOf(cur.state, 0, 'Raise One'),
      targets: [null],
    });
    cur = passUntilEmpty(cur);

    const angels = cur.state.battlefield.filter(
      (id) => lookupObject(cur.state.objects, id)?.card.name === 'Angel',
    );
    expect(angels).toHaveLength(2);
    expect(powerOf(cur.state, angels[0]!)).toBe(4);
    expect(toughnessOf(cur.state, angels[0]!)).toBe(4);

    // 2. Test Kaya -6 without Divine Visitation (3 graveyard cards -> 3 Spirit tokens) & Kaya +1 on a token!
    const ultBase = scenario({
      seed: 'w21-kaya-ult',
      active: 0,
      step: 'precombatMain',
      battlefield: [{ card: kaya, controller: 0 }],
      graveyards: [[ISLAND, SWAMP], [FOREST]],
      libraries: [[PLAINS], [FOREST]],
    });
    const ultKaya = oidOf(ultBase.state, 'Kaya, Geist Hunter');
    const actMinus6 = legalActions(ultBase.state).find(
      (a) => a.type === 'activateAbility' && a.oid === ultKaya && a.abilityIndex === 2,
    );
    const afterUlt = passUntilEmpty(apply(ultBase, actMinus6!));
    expect(afterUlt.state.players[0].graveyard).toHaveLength(0); // Kaya died to 0 loyalty via SBAs before resolution and was exiled too
    expect(afterUlt.state.players[1].graveyard).toHaveLength(0);
    const spirits = afterUlt.state.battlefield.filter(
      (id) => lookupObject(afterUlt.state.objects, id)?.card.name === 'Spirit',
    );
    expect(spirits).toHaveLength(4);

    // 3. Test Kaya +1 targeting one of those tokens
    const plusBase = scenario({
      seed: 'w21-kaya-plus',
      active: 0,
      step: 'precombatMain',
      battlefield: [
        { card: kaya, controller: 0 },
        { card: creature('Bear', 2, 2), controller: 0 },
        { card: PLAINS, controller: 0 },
      ],
      hands: [[makeSoldier], []],
      libraries: [[PLAINS], [FOREST]],
    });
    // Create a Soldier token first
    let plusCur = passUntilEmpty(
      apply(plusBase, {
        type: 'castSpell',
        player: 0,
        oid: handOidOf(plusBase.state, 0, 'Raise One'),
        targets: [null],
      }),
    );
    const tokenOid = oidOf(plusCur.state, 'Soldier');
    const plusKaya = oidOf(plusCur.state, 'Kaya, Geist Hunter');
    const actPlus1 = legalActions(plusCur.state).find(
      (a) => a.type === 'activateAbility' && a.oid === plusKaya && a.abilityIndex === 0,
    );
    expect(actPlus1).toBeDefined();
    plusCur = apply(plusCur, actPlus1!);
    while (plusCur.state.turn.awaiting === 'pluralTargets') {
      const pickToken = legalActions(plusCur.state).find(
        (o) => o.type === 'choosePluralTarget' && o.target?.kind === 'permanent' && o.target.oid === tokenOid,
      );
      if (pickToken) {
        plusCur = apply(plusCur, pickToken);
        continue;
      }
      const finish = legalActions(plusCur.state).find(
        (o) => o.type === 'choosePluralTarget' && o.target === null,
      );
      expect(finish).toBeDefined();
      plusCur = apply(plusCur, finish!);
    }
    plusCur = passUntilEmpty(plusCur);
    expect(counterCount(lookupObject(plusCur.state.objects, tokenOid)!.counters, 'plusOnePlusOne')).toBe(1);
    expect(powerOf(plusCur.state, tokenOid)).toBe(2);
  });
});
