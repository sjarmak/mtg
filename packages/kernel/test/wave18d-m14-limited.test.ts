import { describe, expect, it } from 'vitest';
import {
  mana,
  parseCard,
  withRenderedOracleText,
  type ArtifactCard,
  type Card,
  type CreatureCard,
  type EnchantmentCard,
  type InstantCard,
  type LandCard,
  type SorceryCard,
} from '@mtg/dsl';
import {
  counterCount,
  hasKeyword,
  hasKeywordAbility,
  lookupObject,
  pendingDecision,
  powerOf,
  reduce,
  scenario,
  toughnessOf,
  type Action,
  type GameState,
  type ObjectId,
} from '../src';
import { agentSeed, createBot, gameSeed, greedySpec, playSimGame } from '@mtg/sim';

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
  const basicMap = { W: 'Plains', U: 'Island', B: 'Swamp', R: 'Mountain', G: 'Forest' } as const;
  return card({
    id,
    set: { code: 'M14', collectorNumber: 1 },
    rarity: 'common',
    kind: 'land',
    name,
    basicLandType: basicMap[color],
    supertypes: ['basic'],
    producesMana: [color],
  }) as LandCard;
}

function makeCreature(
  id: string,
  name: string,
  cost: Parameters<typeof mana>[0],
  colors: readonly ('W' | 'U' | 'B' | 'R' | 'G')[],
  power: number,
  toughness: number,
  extra: Record<string, unknown> = {},
): CreatureCard {
  return card({
    id,
    set: { code: 'M14', collectorNumber: 2 },
    rarity: 'rare',
    kind: 'creature',
    name,
    manaCost: mana(cost),
    colors: [...colors],
    subtypes: ['Beast'],
    power,
    toughness,
    ...extra,
  }) as CreatureCard;
}

const PLAINS = makeLand('m14-plains', 'Plains', 'W');
const ISLAND = makeLand('m14-island', 'Island', 'U');
const SWAMP = makeLand('m14-swamp', 'Swamp', 'B');
const MOUNTAIN = makeLand('m14-mountain', 'Mountain', 'R');
const FOREST = makeLand('m14-forest', 'Forest', 'G');

function bear(id: string, name = 'Grizzly Bears'): CreatureCard {
  return makeCreature(id, name, { generic: 1, G: 1 }, ['G'], 2, 2, { subtypes: ['Bear'] });
}

function step(state: GameState, action: Action): GameState {
  return reduce(state, action).state;
}

function passUntilPriority(state: GameState, stop?: (s: GameState) => boolean): GameState {
  let cur = state;
  for (let i = 0; i < 80; i++) {
    if (cur.result !== null) return cur;
    if (stop?.(cur)) return cur;
    if (cur.stack.length === 0 && pendingDecision(cur)?.kind === 'priority') return cur;
    const dec = pendingDecision(cur);
    if (!dec) break;
    if (dec.kind === 'priority') {
      cur = step(cur, { type: 'passPriority', player: dec.player });
    } else if (dec.kind === 'optionalTrigger') {
      const yes = dec.options.find((o) => o.type === 'answerOptionalTrigger' && o.accept) ?? dec.options[0]!;
      cur = step(cur, yes);
    } else {
      return cur;
    }
  }
  return cur;
}

function findOid(
  state: GameState,
  player: 0 | 1,
  zone: 'hand' | 'battlefield' | 'graveyard' | 'library',
  name: string,
): ObjectId {
  const pile = zone === 'battlefield' ? state.battlefield : state.players[player][zone];
  const hit = pile.find((oid) => {
    const obj = lookupObject(state.objects, oid);
    return obj?.card.name === name && obj.controller === player;
  });
  if (hit === undefined) throw new Error(`missing ${name} in p${player} ${zone}`);
  return hit;
}

function startState(input: {
  seed: number;
  active: 0 | 1;
  step: 'precombatMain' | 'beginCombat';
  players: readonly [
    {
      hand?: readonly Card[];
      library?: readonly Card[];
      graveyard?: readonly Card[];
      battlefield?: readonly Card[];
    },
    {
      hand?: readonly Card[];
      library?: readonly Card[];
      graveyard?: readonly Card[];
      battlefield?: readonly Card[];
    },
  ];
}): GameState {
  const [p0, p1] = input.players;
  return scenario({
    seed: `w18d-${String(input.seed)}`,
    active: input.active,
    step: input.step,
    hands: [p0.hand ?? [], p1.hand ?? []],
    libraries: [p0.library ?? [], p1.library ?? []],
    graveyards: [p0.graveyard ?? [], p1.graveyard ?? []],
    battlefield: [
      ...(p0.battlefield ?? []).map((c) => ({ card: c, controller: 0 as const, summoningSick: false })),
      ...(p1.battlefield ?? []).map((c) => ({ card: c, controller: 1 as const, summoningSick: false })),
    ],
  }).state;
}

describe('wave18d M14 limited kernel mechanics', () => {
  it('Voracious Wurm enters with +1/+1 counters equal to life gained this turn', () => {
    const wurm = makeCreature('m14-wurm', 'Voracious Wurm', { generic: 1, G: 1 }, ['G'], 2, 2, {
      subtypes: ['Wurm'],
      entryReplacement: {
        kind: 'entersWithCounters',
        counter: 'plusOnePlusOne',
        count: { kind: 'lifeGainedThisTurn' },
      },
    });
    const salve = card({
      id: 'm14-salve',
      set: { code: 'M14', collectorNumber: 3 },
      rarity: 'common',
      kind: 'instant',
      name: 'Life Burst',
      manaCost: mana({ W: 1 }),
      colors: ['W'],
      effects: [{ kind: 'gainLife', amount: 4, target: { kind: 'noTarget' } }],
    }) as InstantCard;

    let state = startState({
      seed: 101,
      active: 0,
      step: 'precombatMain',
      players: [
        { hand: [salve, wurm], battlefield: [PLAINS, FOREST, ISLAND], library: [FOREST] },
        { hand: [], library: [PLAINS] },
      ],
    });
    const salveOid = findOid(state, 0, 'hand', 'Life Burst');
    state = step(state, {
      type: 'castSpell',
      player: 0,
      oid: salveOid,
      targets: [null],
    });
    state = passUntilPriority(state);
    expect(state.players[0].life).toBe(24);
    expect(state.turn.lifeGainedThisTurn?.[0]).toBe(4);

    const wurmOid = findOid(state, 0, 'hand', 'Voracious Wurm');
    state = step(state, {
      type: 'castSpell',
      player: 0,
      oid: wurmOid,
      targets: [],
    });
    state = passUntilPriority(state);
    const onBoard = lookupObject(state.objects, findOid(state, 0, 'battlefield', 'Voracious Wurm'))!;
    expect(counterCount(onBoard.counters, 'plusOnePlusOne')).toBe(4);
    expect(powerOf(state, onBoard.oid)).toBe(6);
    expect(toughnessOf(state, onBoard.oid)).toBe(6);
  });

  it('Angelic Accord triggers at end step only if controller gained 4 or more life this turn', () => {
    const accord = card({
      id: 'm14-accord',
      set: { code: 'M14', collectorNumber: 4 },
      rarity: 'uncommon',
      kind: 'enchantment',
      name: 'Angelic Accord',
      manaCost: mana({ generic: 3, W: 1 }),
      colors: ['W'],
      abilities: [
        {
          kind: 'triggered',
          condition: 'beginningOfEndStep',
          interveningIf: { kind: 'controllerLifeGainedThisTurnAtLeast', atLeast: 4 },
          effects: [
            {
              kind: 'createToken',
              count: 1,
              token: {
                name: 'Angel',
                power: 4,
                toughness: 4,
                colors: ['W'],
                subtypes: ['Angel'],
                keywords: ['flying'],
              },
            },
          ],
        },
      ],
    }) as EnchantmentCard;
    const gain4 = card({
      id: 'm14-g4',
      set: { code: 'M14', collectorNumber: 5 },
      rarity: 'common',
      kind: 'instant',
      name: 'Healing Drop',
      manaCost: mana({ W: 1 }),
      colors: ['W'],
      effects: [{ kind: 'gainLife', amount: 4, target: { kind: 'noTarget' } }],
    }) as InstantCard;

    let state = startState({
      seed: 102,
      active: 0,
      step: 'precombatMain',
      players: [
        { hand: [gain4], battlefield: [accord, PLAINS], library: [PLAINS] },
        { hand: [], library: [PLAINS] },
      ],
    });
    state = step(state, {
      type: 'castSpell',
      player: 0,
      oid: findOid(state, 0, 'hand', 'Healing Drop'),
      targets: [null],
    });
    state = passUntilPriority(state);
    // Advance to the next turn (after end step resolves)
    const startTurn = state.turn.number;
    for (let i = 0; i < 60 && state.turn.number === startTurn; i++) {
      const dec = pendingDecision(state);
      if (dec?.kind === 'priority') state = step(state, { type: 'passPriority', player: dec.player });
      else break;
    }
    const angels = state.battlefield
      .map((oid) => lookupObject(state.objects, oid)!)
      .filter((o) => o.controller === 0 && o.card.subtypes.includes('Angel'));
    expect(angels).toHaveLength(1);
    expect(angels[0]!.card.name).toBe('Angel');
  });

  it('Imposing Sovereign forces opponents creatures to enter tapped', () => {
    const sovereign = makeCreature('m14-sov', 'Imposing Sovereign', { generic: 1, W: 1 }, ['W'], 2, 1, {
      subtypes: ['Human'],
      abilities: [
        {
          kind: 'static',
          scope: 'self',
          modification: { kind: 'opponentsCreaturesEnterTapped' },
        },
      ],
    });
    let state = startState({
      seed: 103,
      active: 1,
      step: 'precombatMain',
      players: [
        { hand: [], battlefield: [sovereign], library: [PLAINS] },
        { hand: [bear('m14-b1')], battlefield: [FOREST, ISLAND], library: [FOREST] },
      ],
    });
    state = step(state, {
      type: 'castSpell',
      player: 1,
      oid: findOid(state, 1, 'hand', 'Grizzly Bears'),
      targets: [],
    });
    state = passUntilPriority(state);
    const enemyBear = lookupObject(state.objects, findOid(state, 1, 'battlefield', 'Grizzly Bears'))!;
    expect(enemyBear.tapped).toBe(true);
  });

  it('Fiendslayer Paladin cannot be targeted by opponent black/red spells but can by white spells', () => {
    const paladin = makeCreature('m14-fp', 'Fiendslayer Paladin', { generic: 1, W: 2 }, ['W'], 2, 2, {
      subtypes: ['Human', 'Knight'],
      keywords: ['firstStrike', 'lifelink'],
      targetingRestrictions: [
        { kind: 'sourceMatchesColorsAndOpponentController', colors: ['B', 'R'] },
      ],
    });
    const redBolt = card({
      id: 'm14-rb',
      set: { code: 'M14', collectorNumber: 6 },
      rarity: 'common',
      kind: 'instant',
      name: 'Shock',
      manaCost: mana({ R: 1 }),
      colors: ['R'],
      effects: [{ kind: 'dealDamage', amount: 2, target: { kind: 'anyTarget' } }],
    }) as InstantCard;
    const whiteBolt = card({
      id: 'm14-wb',
      set: { code: 'M14', collectorNumber: 7 },
      rarity: 'common',
      kind: 'instant',
      name: 'Smite Test',
      manaCost: mana({ W: 1 }),
      colors: ['W'],
      effects: [{ kind: 'dealDamage', amount: 2, target: { kind: 'anyTarget' } }],
    }) as InstantCard;

    const state = startState({
      seed: 104,
      active: 1,
      step: 'precombatMain',
      players: [
        { hand: [], battlefield: [paladin], library: [PLAINS] },
        { hand: [redBolt, whiteBolt], battlefield: [MOUNTAIN, PLAINS], library: [MOUNTAIN] },
      ],
    });
    const paladinOid = findOid(state, 0, 'battlefield', 'Fiendslayer Paladin');
    expect(() =>
      step(state, {
        type: 'castSpell',
        player: 1,
        oid: findOid(state, 1, 'hand', 'Shock'),
        targets: [{ kind: 'permanent', oid: paladinOid }],
      }),
    ).toThrow();
    const afterWhite = step(state, {
      type: 'castSpell',
      player: 1,
      oid: findOid(state, 1, 'hand', 'Smite Test'),
      targets: [{ kind: 'permanent', oid: paladinOid }],
    });
    expect(afterWhite.stack).toHaveLength(1);
  });

  it('Cyclops Tyrant cannot block creatures with power 2 or less', () => {
    const cyclops = makeCreature('m14-cyc', 'Cyclops Tyrant', { generic: 5, R: 1 }, ['R'], 3, 4, {
      subtypes: ['Cyclops'],
      keywordAbilities: [{ kind: 'intimidate' }],
      abilities: [
        {
          kind: 'static',
          scope: 'self',
          modification: { kind: 'cantBlockWithPowerAtMost', maxPower: 2 },
        },
      ],
    });
    let state = startState({
      seed: 105,
      active: 0,
      step: 'beginCombat',
      players: [
        { hand: [], battlefield: [bear('m14-atk')], library: [FOREST] },
        { hand: [], battlefield: [cyclops], library: [MOUNTAIN] },
      ],
    });
    while (pendingDecision(state)?.kind !== 'declareAttackers') {
      state = step(state, { type: 'passPriority', player: pendingDecision(state)!.player! });
    }
    const atkOid = findOid(state, 0, 'battlefield', 'Grizzly Bears');
    const atkDec = pendingDecision(state)!;
    if (atkDec.kind === 'declareAttackers') {
      const opt = atkDec.options.find(
        (o) => o.type === 'declareAttackers' && o.attackers.some((a) => a.oid === atkOid),
      )!;
      state = step(state, opt);
    }
    while (pendingDecision(state)?.kind !== 'declareBlockers') {
      state = step(state, { type: 'passPriority', player: pendingDecision(state)!.player! });
    }
    const blkDec = pendingDecision(state)!;
    expect(blkDec.kind).toBe('declareBlockers');
    if (blkDec.kind === 'declareBlockers') {
      const cyclopsOid = findOid(state, 1, 'battlefield', 'Cyclops Tyrant');
      const illegal = blkDec.options.some(
        (o) => o.type === 'declareBlockers' && o.blocks.some((b) => b.blocker === cyclopsOid),
      );
      expect(illegal).toBe(false);
    }
  });

  it('Kalonian Hydra doubles +1/+1 counters on controlled creatures when attacking', () => {
    const hydra = makeCreature('m14-kh', 'Kalonian Hydra', { generic: 3, G: 2 }, ['G'], 0, 0, {
      subtypes: ['Hydra'],
      keywords: ['trample'],
      entryReplacement: { kind: 'entersWithCounters', counter: 'plusOnePlusOne', count: 4 },
      abilities: [
        {
          kind: 'triggered',
          condition: 'selfAttacks',
          effects: [{ kind: 'doublePlusOnePlusOneCountersOnEachControlledCreature' }],
        },
      ],
    });
    let state = startState({
      seed: 106,
      active: 0,
      step: 'precombatMain',
      players: [
        { hand: [hydra], battlefield: [FOREST, FOREST, FOREST, FOREST, FOREST], library: [FOREST, FOREST] },
        { hand: [], library: [PLAINS, PLAINS] },
      ],
    });
    state = step(state, {
      type: 'castSpell',
      player: 0,
      oid: findOid(state, 0, 'hand', 'Kalonian Hydra'),
      targets: [],
    });
    state = passUntilPriority(state);
    const hydraOid = findOid(state, 0, 'battlefield', 'Kalonian Hydra');
    expect(counterCount(lookupObject(state.objects, hydraOid)!.counters, 'plusOnePlusOne')).toBe(4);
    // Advance until player 0's next declareAttackers step (no summoning sickness)
    for (let i = 0; i < 120; i++) {
      const dec = pendingDecision(state);
      if (state.turn.active === 0 && state.turn.number >= 3 && dec?.kind === 'declareAttackers') break;
      if (dec?.kind === 'priority') state = step(state, { type: 'passPriority', player: dec.player });
      else if (dec?.kind === 'declareAttackers')
        state = step(state, { type: 'declareAttackers', player: dec.player, attackers: [] });
      else break;
    }
    const atkDec = pendingDecision(state)!;
    if (atkDec.kind === 'declareAttackers') {
      const opt = atkDec.options.find(
        (o) => o.type === 'declareAttackers' && o.attackers.some((a) => a.oid === hydraOid),
      )!;
      state = step(state, opt);
    }
    state = passUntilPriority(state);
    expect(counterCount(lookupObject(state.objects, hydraOid)!.counters, 'plusOnePlusOne')).toBe(8);
    expect(powerOf(state, hydraOid)).toBe(8);
  });

  it('Guardian of the Ages loses defender and gains trample when an opponent controls a creature with power >= 5', () => {
    const guardian = makeCreature('m14-goa', 'Guardian of the Ages', { generic: 7 }, [], 7, 7, {
      artifact: true,
      subtypes: ['Golem'],
      keywords: [],
      keywordAbilities: [{ kind: 'defender' }],
      abilities: [
        {
          kind: 'triggered',
          condition: 'creatureAttacksYouOrPlaneswalkerYouControl',
          interveningIf: { kind: 'selfHasKeywordAbility', keywordAbility: 'defender' },
          effects: [{ kind: 'loseDefenderAndGainTrample' }],
        },
      ],
    });
    const fatty = makeCreature('m14-fat', 'Big Beast', { generic: 4, G: 1 }, ['G'], 5, 5);
    let state = startState({
      seed: 107,
      active: 1,
      step: 'beginCombat',
      players: [
        { hand: [], battlefield: [guardian], library: [PLAINS] },
        { hand: [], battlefield: [fatty], library: [FOREST] },
      ],
    });
    const gOid = findOid(state, 0, 'battlefield', 'Guardian of the Ages');
    expect(hasKeywordAbility(state, gOid, 'defender')).toBe(true);
    while (pendingDecision(state)?.kind !== 'declareAttackers') {
      state = step(state, { type: 'passPriority', player: pendingDecision(state)!.player! });
    }
    const atkDec = pendingDecision(state)!;
    if (atkDec.kind === 'declareAttackers') {
      const opt = atkDec.options.find(
        (o) =>
          o.type === 'declareAttackers' &&
          o.attackers.some((a) => a.oid === findOid(state, 1, 'battlefield', 'Big Beast')),
      )!;
      state = step(state, opt);
    }
    state = passUntilPriority(state);
    expect(hasKeywordAbility(state, gOid, 'defender')).toBe(false);
    expect(hasKeyword(state, gOid, 'trample')).toBe(true);
  });

  it("Pyromancer's Gauntlet adds 2 damage from controlled red sources", () => {
    const gauntlet = card({
      id: 'm14-pg',
      set: { code: 'M14', collectorNumber: 8 },
      rarity: 'rare',
      kind: 'artifact',
      name: "Pyromancer's Gauntlet",
      manaCost: mana({ generic: 5 }),
      colors: [],
      abilities: [
        {
          kind: 'static',
          scope: 'self',
          modification: {
            kind: 'addDamageFromControlledSources',
            colors: ['R'],
            bonus: 2,
            instantOrSorcerySpells: true,
            planeswalkers: true,
          },
        },
      ],
    }) as ArtifactCard;
    const shock = card({
      id: 'm14-sh',
      set: { code: 'M14', collectorNumber: 9 },
      rarity: 'common',
      kind: 'instant',
      name: 'Shock',
      manaCost: mana({ R: 1 }),
      colors: ['R'],
      effects: [{ kind: 'dealDamage', amount: 2, target: { kind: 'anyTarget' } }],
    }) as InstantCard;
    let state = startState({
      seed: 108,
      active: 0,
      step: 'precombatMain',
      players: [
        { hand: [shock], battlefield: [gauntlet, MOUNTAIN], library: [MOUNTAIN] },
        { hand: [], library: [PLAINS] },
      ],
    });
    state = step(state, {
      type: 'castSpell',
      player: 0,
      oid: findOid(state, 0, 'hand', 'Shock'),
      targets: [{ kind: 'player', player: 1 }],
    });
    state = passUntilPriority(state);
    expect(state.players[1].life).toBe(16);
  });

  it('Vastwood Hydra distributes its last-known +1/+1 counters on death', () => {
    const vastwood = makeCreature('m14-vh', 'Vastwood Hydra', { generic: 0, G: 2 }, ['G'], 0, 0, {
      subtypes: ['Hydra'],
      entryReplacement: { kind: 'entersWithCounters', counter: 'plusOnePlusOne', count: 3 },
      abilities: [
        {
          kind: 'triggered',
          condition: 'selfDies',
          optional: true,
          effects: [{ kind: 'distributeLastKnownCounters' }],
        },
      ],
    });
    const ally = bear('m14-ally', 'Ally Bear');
    const kill = card({
      id: 'm14-kill',
      set: { code: 'M14', collectorNumber: 10 },
      rarity: 'common',
      kind: 'instant',
      name: 'Doom Blade',
      manaCost: mana({ generic: 1, B: 1 }),
      colors: ['B'],
      effects: [
        {
          kind: 'destroyPermanent',
          target: { kind: 'targetCreature' },
        },
      ],
    }) as InstantCard;
    let state = startState({
      seed: 109,
      active: 0,
      step: 'precombatMain',
      players: [
        { hand: [vastwood], battlefield: [ally, FOREST, FOREST], library: [FOREST] },
        { hand: [kill], battlefield: [SWAMP, ISLAND], library: [SWAMP] },
      ],
    });
    state = step(state, {
      type: 'castSpell',
      player: 0,
      oid: findOid(state, 0, 'hand', 'Vastwood Hydra'),
      targets: [],
    });
    state = passUntilPriority(state);
    const vhOid = findOid(state, 0, 'battlefield', 'Vastwood Hydra');
    const allyOid = findOid(state, 0, 'battlefield', 'Ally Bear');
    // Pass priority to opponent so opponent can cast Doom Blade at instant speed
    state = step(state, { type: 'passPriority', player: 0 });
    state = step(state, {
      type: 'castSpell',
      player: 1,
      oid: findOid(state, 1, 'hand', 'Doom Blade'),
      targets: [{ kind: 'permanent', oid: vhOid }],
    });
    state = passUntilPriority(state);
    expect(counterCount(lookupObject(state.objects, allyOid)!.counters, 'plusOnePlusOne')).toBe(3);
  });

  it('plays a seeded 40-card M14 bot match cleanly to completion', () => {
    const wurm = makeCreature('m14-wurm', 'Voracious Wurm', { generic: 1, G: 1 }, ['G'], 2, 2, {
      subtypes: ['Wurm'],
      entryReplacement: {
        kind: 'entersWithCounters',
        counter: 'plusOnePlusOne',
        count: { kind: 'lifeGainedThisTurn' },
      },
    });
    const sovereign = makeCreature('m14-sov', 'Imposing Sovereign', { generic: 1, W: 1 }, ['W'], 2, 1, {
      subtypes: ['Human'],
      abilities: [
        {
          kind: 'static',
          scope: 'self',
          modification: { kind: 'opponentsCreaturesEnterTapped' },
        },
      ],
    });
    const cyclops = makeCreature('m14-cyc', 'Cyclops Tyrant', { generic: 5, R: 1 }, ['R'], 3, 4, {
      subtypes: ['Cyclops'],
      keywordAbilities: [{ kind: 'intimidate' }],
      abilities: [
        {
          kind: 'static',
          scope: 'self',
          modification: { kind: 'cantBlockWithPowerAtMost', maxPower: 2 },
        },
      ],
    });
    const kalonian = makeCreature('m14-kh', 'Kalonian Hydra', { generic: 3, G: 2 }, ['G'], 0, 0, {
      subtypes: ['Hydra'],
      keywords: ['trample'],
      entryReplacement: { kind: 'entersWithCounters', counter: 'plusOnePlusOne', count: 4 },
      abilities: [
        {
          kind: 'triggered',
          condition: 'selfAttacks',
          effects: [{ kind: 'doublePlusOnePlusOneCountersOnEachControlledCreature' }],
        },
      ],
    });
    const heal = card({
      id: 'm14-heal',
      set: { code: 'M14', collectorNumber: 11 },
      rarity: 'common',
      kind: 'sorcery',
      name: 'Healing Prayer',
      manaCost: mana({ W: 1 }),
      colors: ['W'],
      effects: [{ kind: 'gainLife', amount: 4, target: { kind: 'noTarget' } }],
    }) as SorceryCard;

    const gwDeck = {
      name: 'm14-gw',
      cards: [
        ...Array<Card>(9).fill(PLAINS),
        ...Array<Card>(8).fill(FOREST),
        ...Array<Card>(4).fill(sovereign),
        ...Array<Card>(4).fill(wurm),
        ...Array<Card>(3).fill(kalonian),
        ...Array<Card>(4).fill(heal),
        ...Array<Card>(8).fill(bear('m14-gwbear')),
      ],
    };
    const rgDeck = {
      name: 'm14-rg',
      cards: [
        ...Array<Card>(9).fill(MOUNTAIN),
        ...Array<Card>(8).fill(FOREST),
        ...Array<Card>(4).fill(cyclops),
        ...Array<Card>(19).fill(bear('m14-rgbear')),
      ],
    };
    expect(gwDeck.cards).toHaveLength(40);
    expect(rgDeck.cards).toHaveLength(40);

    const outcome = playSimGame({
      index: 0,
      seed: gameSeed('wave18d/m14-limited', 0),
      decks: [gwDeck, rgDeck],
      agents: [
        createBot(greedySpec('m14-gw'), agentSeed('wave18d/m14-limited', 0, 0), 0),
        createBot(greedySpec('m14-rg'), agentSeed('wave18d/m14-limited', 0, 1), 1),
      ],
      startingPlayer: 0,
    });
    expect(outcome.turns).toBeGreaterThan(0);
    expect(outcome.decisions).toBeGreaterThan(0);
  });
});
