import { describe, expect, it } from 'vitest';
import {
  mana,
  parseCard,
  withRenderedOracleText,
  type Card,
  type CreatureCard,
  type EnchantmentCard,
  type LandCard,
  type SorceryCard,
} from '@mtg/dsl';
import {
  createGame,
  lookupObject,
  observeState,
  pendingDecision,
  powerOf,
  reduce,
  scenario,
  simpleAgent,
  toughnessOf,
  type GameState,
} from '../src';
import { canCounterStackEntry } from '../src/counter';
import { applyDamage } from '../src/damage';
import { hasNoMaximumHandSizeEmblem } from '../src/emblems';
import { mayCastExiledCard } from '../src/exile-casting';
import { canPayLifeOrSacrificeCreatureForCost } from '../src/game-rules';
import {
  cleanupDiscardCount,
  flashCastingPermissionApplies,
  staticPlayerRuleApplies,
} from '../src/player-rules';
import { beginTrace } from '../src/trace';
import { moveObject, tapObject } from '../src/zones';

function card<T extends Record<string, unknown>>(input: T): Card {
  return parseCard(
    withRenderedOracleText({
      keywords: [],
      abilities: [],
      effects: [],
      costReduction: null,
      ...input,
    } as unknown as Parameters<typeof withRenderedOracleText>[0]),
  );
}

function makeLand(id: string, name: string, color: 'W' | 'U' | 'B' | 'R' | 'G'): LandCard {
  const basicLandType =
    color === 'W'
      ? 'Plains'
      : color === 'U'
        ? 'Island'
        : color === 'B'
          ? 'Swamp'
          : color === 'R'
            ? 'Mountain'
            : 'Forest';
  return card({
    id,
    set: { code: 'W18', collectorNumber: 1 },
    rarity: 'common',
    kind: 'land',
    name,
    basicLandType,
    supertypes: ['basic'],
    producesMana: [color],
  }) as LandCard;
}

function makeVanilla(
  id: string,
  name: string,
  power: number,
  toughness: number,
  color: 'W' | 'U' | 'B' | 'R' | 'G',
  subtypes: string[] = ['Human'],
): CreatureCard {
  return card({
    id,
    set: { code: 'W18', collectorNumber: 2 },
    rarity: 'common',
    kind: 'creature',
    name,
    manaCost: mana({ generic: 1, [color]: 1 }),
    colors: [color],
    subtypes,
    power,
    toughness,
  }) as CreatureCard;
}

describe('wave18h AVR limited kernel mechanics', () => {
  it('applies untapped-only static stat bonus only while creature is untapped', () => {
    const blessing = card({
      id: 'w18-blessing',
      set: { code: 'W18', collectorNumber: 10 },
      rarity: 'uncommon',
      kind: 'enchantment',
      name: "Builder's Blessing",
      manaCost: mana({ generic: 3, W: 1 }),
      colors: ['W'],
      abilities: [
        {
          kind: 'static',
          scope: 'creaturesYouControl',
          subtype: null,
          filter: { untapped: true },
          modification: { kind: 'statBonus', power: 0, toughness: 2 },
        },
      ],
    }) as EnchantmentCard;

    const bear = makeVanilla('w18-bear', 'Squire', 2, 2, 'W');
    const state = scenario({
      seed: 'w18-blessing',
      battlefield: [
        { card: blessing, controller: 0 },
        { card: bear, controller: 0, summoningSick: false },
      ],
    }).state;
    const bearOid = state.battlefield.find(
      (oid) => lookupObject(state.objects, oid)?.card.id === 'w18-bear',
    )!;
    expect(toughnessOf(state, bearOid)).toBe(4);

    const tappedState = tapObject(beginTrace(state), bearOid).state;
    expect(toughnessOf(tappedState, bearOid)).toBe(2);
  });

  it('enforces Angel of Jubilation life/sacrifice cost lock and Sigarda sacrifice protection', () => {
    const angel = card({
      id: 'w18-jubilation',
      set: { code: 'W18', collectorNumber: 11 },
      rarity: 'rare',
      kind: 'creature',
      name: 'Angel of Jubilation',
      manaCost: mana({ generic: 1, W: 3 }),
      colors: ['W'],
      subtypes: ['Angel'],
      power: 3,
      toughness: 3,
      keywords: ['flying'],
      abilities: [
        {
          kind: 'static',
          scope: 'otherCreaturesYouControl',
          subtype: null,
          filter: { excludeColors: ['B'] },
          modification: { kind: 'statBonus', power: 1, toughness: 1 },
        },
        {
          kind: 'staticGameRule',
          rule: 'playersCantPayLifeOrSacrificeCreaturesForCosts',
        },
      ],
    }) as CreatureCard;

    const sigarda = card({
      id: 'w18-sigarda',
      set: { code: 'W18', collectorNumber: 12 },
      rarity: 'mythic',
      kind: 'creature',
      name: 'Sigarda, Host of Herons',
      manaCost: mana({ generic: 2, G: 1, W: 2 }),
      colors: ['G', 'W'],
      supertypes: ['legendary'],
      subtypes: ['Angel'],
      power: 5,
      toughness: 5,
      keywords: ['flying'],
      abilities: [
        {
          kind: 'staticPlayerRule',
          players: 'controller',
          rule: 'opponentsSpellsAndAbilitiesCantCauseSacrifice',
        },
      ],
    }) as CreatureCard;

    const state = scenario({
      seed: 'w18-locks',
      battlefield: [
        { card: angel, controller: 0 },
        { card: sigarda, controller: 0 },
      ],
    }).state;
    expect(canPayLifeOrSacrificeCreatureForCost(state)).toBe(false);
    expect(staticPlayerRuleApplies(state, 0, 'opponentsSpellsAndAbilitiesCantCauseSacrifice')).toBe(true);
    expect(staticPlayerRuleApplies(state, 1, 'opponentsSpellsAndAbilitiesCantCauseSacrifice')).toBe(false);
  });

  it('tracks Malignus half-highest-opponent-life CDA and Misthollow Griffin exile casting', () => {
    const malignus = card({
      id: 'w18-malignus',
      set: { code: 'W18', collectorNumber: 13 },
      rarity: 'mythic',
      kind: 'creature',
      name: 'Malignus',
      manaCost: mana({ generic: 3, R: 2 }),
      colors: ['R'],
      subtypes: ['Elemental', 'Spirit'],
      power: 0,
      toughness: 0,
      characteristicPowerToughness: { kind: 'halfHighestOpponentLifeRoundedUp' },
      abilities: [
        {
          kind: 'static',
          scope: 'self',
          subtype: null,
          modification: { kind: 'selfDamageCantBePrevented' },
        },
      ],
    }) as CreatureCard;

    const griffin = card({
      id: 'w18-griffin',
      set: { code: 'W18', collectorNumber: 14 },
      rarity: 'mythic',
      kind: 'creature',
      name: 'Misthollow Griffin',
      manaCost: mana({ generic: 2, U: 2 }),
      colors: ['U'],
      subtypes: ['Griffin'],
      power: 3,
      toughness: 3,
      keywords: ['flying'],
      mayCastFromExile: true,
    }) as CreatureCard;

    const initial = scenario({
      seed: 'w18-malignus',
      life: [20, 13],
      battlefield: [{ card: malignus, controller: 0 }],
      hands: [[griffin], []],
    }).state;
    const gHandOid = initial.players[0].hand[0]!;
    const base = moveObject(beginTrace(initial), gHandOid, 'exile').state;
    const mOid = base.battlefield.find((oid) => lookupObject(base.objects, oid)?.card.id === 'w18-malignus')!;
    const gOid = base.exile.find((oid) => lookupObject(base.objects, oid)?.card.id === 'w18-griffin')!;
    expect(powerOf(base, mOid)).toBe(7);
    expect(toughnessOf(base, mOid)).toBe(7);
    expect(mayCastExiledCard(base, 0, gOid)).toBe(true);
    expect(mayCastExiledCard(base, 1, gOid)).toBe(false);
  });

  it('doubles damage to opponents and prevents half rounded up to controller with Gisela', () => {
    const gisela = card({
      id: 'w18-gisela',
      set: { code: 'W18', collectorNumber: 15 },
      rarity: 'mythic',
      kind: 'creature',
      name: 'Gisela, Blade of Goldnight',
      manaCost: mana({ generic: 4, R: 1, W: 2 }),
      colors: ['R', 'W'],
      supertypes: ['legendary'],
      subtypes: ['Angel'],
      power: 5,
      toughness: 5,
      keywords: ['flying', 'firstStrike'],
      abilities: [
        {
          kind: 'static',
          scope: 'self',
          subtype: null,
          modification: { kind: 'doubleDamageToOpponentsAndPreventHalfToYou' },
        },
      ],
    }) as CreatureCard;

    const state = scenario({
      seed: 'w18-gisela',
      life: [20, 20],
      battlefield: [{ card: gisela, controller: 0 }],
    }).state;
    const gOid = state.battlefield.find((oid) => lookupObject(state.objects, oid)?.card.id === 'w18-gisela')!;
    const dealt = applyDamage(beginTrace(state), [
      {
        sourceOid: gOid,
        controller: 0,
        recipient: { kind: 'player', player: 1 },
        amount: 3,
        deathtouch: false,
        lifelink: false,
        combat: false,
        preventable: true,
      },
      {
        sourceOid: gOid,
        controller: 0,
        recipient: { kind: 'player', player: 0 },
        amount: 3,
        deathtouch: false,
        lifelink: false,
        combat: false,
        preventable: true,
      },
    ]);
    expect(dealt.state.players[1].life).toBe(14);
    expect(dealt.state.players[0].life).toBe(19);
  });

  it('honors Alchemist Refuge flash permission, Tamiyo no-max-hand emblem, and cannotBeCountered stack flag', () => {
    const sorcery = card({
      id: 'w18-sorc',
      set: { code: 'W18', collectorNumber: 16 },
      rarity: 'common',
      kind: 'sorcery',
      name: 'Test Sorcery',
      manaCost: mana({ generic: 1 }),
      colors: [],
      effects: [{ kind: 'drawCards', count: 1, target: { kind: 'noTarget' } }],
    }) as SorceryCard;

    const plains = makeLand('w18-p', 'Plains', 'W');
    const base = scenario({
      seed: 'w18-emblem',
      hands: [[plains, plains, plains, plains, plains, plains, plains, plains, plains], []],
    }).state;

    expect(flashCastingPermissionApplies(base, 0, 'cand-1', sorcery)).toBe(false);
    const withFlash: GameState = {
      ...base,
      turn: { ...base.turn, castSpellsAsThoughFlashThisTurn: [0] },
    };
    expect(flashCastingPermissionApplies(withFlash, 0, 'cand-1', sorcery)).toBe(true);

    expect(cleanupDiscardCount(base, 0)).toBe(2);
    const withEmblem: GameState = {
      ...base,
      emblems: [
        {
          id: 'emb-1',
          controller: 0,
          spec: {
            name: 'Tamiyo Emblem',
            noMaximumHandSize: true,
            returnFromGraveyardFromAnywhere: true,
          },
        },
      ],
    };
    expect(hasNoMaximumHandSizeEmblem(withEmblem, 0)).toBe(true);
    expect(cleanupDiscardCount(withEmblem, 0)).toBe(0);

    const withStack: GameState = {
      ...base,
      stack: [
        {
          oid: 'spell-1',
          controller: 0,
          targets: [],
          ability: null,
          mode: null,
          triggerContext: null,
          x: null,
          sourceCharacteristics: null,
          cannotBeCountered: true,
        },
      ],
    };
    expect(canCounterStackEntry(withStack, 'spell-1', sorcery)).toBe(false);
  });

  it('plays a seeded 40-card AVR-inspired bot match to completion', () => {
    const plains = makeLand('m-w', 'Plains', 'W');
    const forest = makeLand('m-g', 'Forest', 'G');
    const mountain = makeLand('m-r', 'Mountain', 'R');
    const swamp = makeLand('m-b', 'Swamp', 'B');

    const blessing = card({
      id: 'm-bless',
      set: { code: 'AVR', collectorNumber: 1 },
      rarity: 'uncommon',
      kind: 'enchantment',
      name: "Builder's Blessing",
      manaCost: mana({ generic: 3, W: 1 }),
      colors: ['W'],
      abilities: [
        {
          kind: 'static',
          scope: 'creaturesYouControl',
          subtype: null,
          filter: { untapped: true },
          modification: { kind: 'statBonus', power: 0, toughness: 2 },
        },
      ],
    }) as EnchantmentCard;

    const angel = makeVanilla('m-ang', 'Seraph', 2, 3, 'W', ['Angel']);
    const human = makeVanilla('m-hum', 'Pilgrim', 2, 2, 'G', ['Human']);
    const devil = makeVanilla('m-dev', 'Imp', 3, 1, 'R', ['Devil']);
    const zombie = makeVanilla('m-zom', 'Ghoul', 2, 2, 'B', ['Zombie']);

    const deck0: Card[] = [
      ...Array.from({ length: 10 }, () => plains),
      ...Array.from({ length: 7 }, () => forest),
      ...Array.from({ length: 8 }, () => angel),
      ...Array.from({ length: 8 }, () => human),
      ...Array.from({ length: 7 }, () => blessing),
    ];
    const deck1: Card[] = [
      ...Array.from({ length: 10 }, () => mountain),
      ...Array.from({ length: 7 }, () => swamp),
      ...Array.from({ length: 12 }, () => devil),
      ...Array.from({ length: 11 }, () => zombie),
    ];

    const created = createGame({
      seed: 'w18-avr-match',
      decks: [
        { name: 'AVR GW', cards: deck0 },
        { name: 'AVR BR', cards: deck1 },
      ],
      startingPlayer: 0,
    });
    const agents = [simpleAgent('seat-0'), simpleAgent('seat-1')] as const;
    let state = created.state;
    let steps = 0;
    while (state.result === null && steps < 4000) {
      const decision = pendingDecision(state);
      if (decision === null) break;
      const action = agents[decision.player].decide({
        state: observeState(state, decision.player, 'wave18h-avr-limited.test.ts'),
        player: decision.player,
        decision,
      });
      state = reduce(state, action).state;
      steps += 1;
    }
    expect(state.result).not.toBeNull();
    expect(steps).toBeGreaterThan(0);
  });
});
