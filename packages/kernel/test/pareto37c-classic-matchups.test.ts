import {
  mana,
  parseCard,
  ZERO_MANA_COST,
  type ArtifactCard,
  type Card,
  type CreatureCard,
  type InstantCard,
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
import { FOREST, ISLAND, MOUNTAIN, PLAINS, SWAMP } from './cards';
import { apply, oidOf } from './helpers';

const SET = { code: 'P37', collectorNumber: 1 };
let nextCardId = 1;
function makeCard(spec: Record<string, unknown>): Card {
  const n = nextCardId++;
  return parseCard({
    id: `p37c-${String(n)}`,
    rarity: 'rare',
    set: { ...SET, collectorNumber: n },
    ...spec,
  });
}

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
    seed: 'pareto37c-classic-matchups',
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

function bear(
  name: string,
  opts?: {
    readonly power?: number;
    readonly toughness?: number;
    readonly subtypes?: string[];
    readonly colors?: ('W' | 'U' | 'B' | 'R' | 'G')[];
    readonly manaCost?: ReturnType<typeof mana>;
  },
): CreatureCard {
  const colors = opts?.colors ?? ['G'];
  const defaultCost =
    opts?.manaCost ??
    mana({
      generic: 1,
      ...(colors.includes('W') ? { W: 1 } : {}),
      ...(colors.includes('U') ? { U: 1 } : {}),
      ...(colors.includes('B') ? { B: 1 } : {}),
      ...(colors.includes('R') ? { R: 1 } : {}),
      ...(colors.includes('G') ? { G: 1 } : {}),
    });
  return makeCard({
    kind: 'creature',
    name,
    manaCost: defaultCost,
    colors,
    subtypes: opts?.subtypes ?? ['Bear'],
    power: opts?.power ?? 2,
    toughness: opts?.toughness ?? 2,
    keywords: [],
    abilities: [],
    effects: [],
  }) as CreatureCard;
}

function resolveAll(res: ReduceResult): ReduceResult {
  let cur = res;
  for (let i = 0; i < 40 && (cur.state.stack.length > 0 || cur.state.turn.awaiting !== null); i += 1) {
    const actions = legalActions(cur.state);
    const pass = actions.find((a) => a.type === 'passPriority');
    if (pass !== undefined) {
      cur = apply(cur, pass);
      continue;
    }
    const first = actions[0];
    if (first === undefined) break;
    cur = apply(cur, first);
  }
  return cur;
}

function anyZoneOidOf(state: GameState, name: string) {
  const zones = [
    ...state.battlefield,
    ...state.exile,
    ...state.players.flatMap((p) => [...p.hand, ...p.graveyard, ...p.library]),
  ];
  for (const oid of zones) {
    if (lookupObject(state.objects, oid)?.card.name === name) return oid;
  }
  throw new Error(`no object in any zone named ${name}`);
}

function handOidOf(state: GameState, name: string) {
  for (const p of state.players) {
    for (const oid of p.hand) {
      if (lookupObject(state.objects, oid)?.card.name === name) return oid;
    }
  }
  throw new Error(`no hand object named ${name}`);
}

function firstBattlefieldOidOf(state: GameState, name: string) {
  const oid = state.battlefield.find((id) => lookupObject(state.objects, id)?.card.name === name);
  if (oid === undefined) throw new Error(`no battlefield object named ${name}`);
  return oid;
}

function castSpell(
  res: ReduceResult,
  cardName: string,
  opts?: { readonly targetName?: string; readonly targetPlayer?: 0 | 1; readonly x?: number },
): ReduceResult {
  const oid = handOidOf(res.state, cardName);
  const actions = legalActions(res.state);
  const cast = actions.find((a) => {
    if (a.type !== 'castSpell' || a.oid !== oid) return false;
    if (opts?.x !== undefined && a.x !== opts.x) return false;
    if (opts?.targetName !== undefined) {
      const targetOid = firstBattlefieldOidOf(res.state, opts.targetName);
      return a.targets.some((t) => t !== null && t.kind === 'permanent' && t.oid === targetOid);
    }
    if (opts?.targetPlayer !== undefined) {
      return a.targets.some((t) => t !== null && t.kind === 'player' && t.player === opts.targetPlayer);
    }
    return true;
  });
  expect(cast, `expected castSpell for ${cardName}`).toBeDefined();
  return resolveAll(apply(res, cast!));
}

function activateAbility(
  res: ReduceResult,
  sourceName: string,
  opts?: { readonly targetName?: string; readonly abilityIndex?: number },
): ReduceResult {
  const oid = firstBattlefieldOidOf(res.state, sourceName);
  const actions = legalActions(res.state);
  const act = actions.find((a) => {
    if (a.type !== 'activateAbility' || a.oid !== oid) return false;
    if (opts?.abilityIndex !== undefined && a.abilityIndex !== opts.abilityIndex) return false;
    if (opts?.targetName !== undefined) {
      const targetOid = firstBattlefieldOidOf(res.state, opts.targetName);
      return a.targets.some((t) => t !== null && t.kind === 'permanent' && t.oid === targetOid);
    }
    return true;
  });
  expect(act, `expected activateAbility for ${sourceName}`).toBeDefined();
  return resolveAll(apply(res, act!));
}

describe('Pareto 37C — Classic Standard & Modern Matchup Unlocks (Kernel)', () => {
  it('executes Stoneforge Mystic Equipment hand-cheat and Renounce the Guilds multicolored edict', () => {
    const equipment = makeCard({
      kind: 'artifact',
      name: 'Batterskull Test',
      manaCost: mana({ generic: 5 }),
      colors: [],
      subtypes: ['Equipment'],
      keywords: [],
      effects: [],
      abilities: [
        {
          kind: 'activated',
          cost: { mana: mana({ generic: 5 }), tapSelf: false, sacrificeSelf: false },
          effects: [],
          attach: { modifications: [{ kind: 'statBonus', power: 4, toughness: 4 }] },
        },
      ],
    }) as ArtifactCard;

    const stoneforge = makeCard({
      kind: 'creature',
      name: 'Stoneforge Mystic',
      manaCost: mana({ generic: 1, W: 1 }),
      colors: ['W'],
      subtypes: ['Kor', 'Artificer'],
      power: 1,
      toughness: 2,
      keywords: [],
      effects: [],
      abilities: [
        {
          kind: 'activated',
          cost: { mana: ZERO_MANA_COST, tapSelf: true, sacrificeSelf: false },
          effects: [
            {
              kind: 'activatedCardZoneAction',
              mode: 'putCardFromHandOntoBattlefield',
              cardFilter: { subtypes: ['Equipment'] },
            },
          ],
        },
      ],
    }) as CreatureCard;

    const s0 = setupBoard({
      players: [{ battlefield: [stoneforge], hand: [equipment] }, { battlefield: [] }],
    });
    const afterPut = activateAbility(s0, 'Stoneforge Mystic').state;
    const eqOid = oidOf(afterPut, 'Batterskull Test');
    expect(lookupObject(afterPut.objects, eqOid)?.zone).toBe('battlefield');

    // Renounce the Guilds sacrifices only multicolored permanents
    const multiBear = bear('Voice Token', { colors: ['G', 'W'] });
    const monoBear = bear('Mono Bear', { colors: ['G'] });
    const renounce = makeCard({
      kind: 'instant',
      name: 'Renounce the Guilds',
      manaCost: ZERO_MANA_COST,
      colors: [],
      keywords: [],
      abilities: [],
      effects: [
        {
          kind: 'sacrificePermanent',
          count: 1,
          filter: { multicolored: true },
          players: 'eachPlayer',
          target: { kind: 'noTarget' },
        },
      ],
    }) as InstantCard;

    const s1 = setupBoard({
      players: [{ battlefield: [monoBear], hand: [renounce] }, { battlefield: [multiBear] }],
    });
    const afterRenounce = castSpell(s1, 'Renounce the Guilds').state;
    expect(lookupObject(afterRenounce.objects, oidOf(afterRenounce, 'Mono Bear'))?.zone).toBe('battlefield');
    expect(lookupObject(afterRenounce.objects, anyZoneOidOf(afterRenounce, 'Voice Token'))?.zone).toBe(
      'graveyard',
    );
  });

  it('executes pareto37cClassicControlAndCombat: Mark of Mutiny, Might of Old Krosa, Temur Battle Rage, Thalia Lieutenant', () => {
    // 1. Mark of Mutiny: steal control, +1/+1 counter, untap, haste until EOT
    const target = bear('Enemy Titan', { power: 3, toughness: 3 });
    const mark = makeCard({
      kind: 'sorcery',
      name: 'Mark of Mutiny',
      manaCost: ZERO_MANA_COST,
      colors: [],
      keywords: [],
      abilities: [],
      effects: [
        {
          kind: 'pareto37cClassicControlAndCombat',
          mode: 'gainControlCompound',
          plusOneCounters: 1,
          untap: true,
          grantHaste: true,
          target: { kind: 'targetCreature' },
        },
      ],
    }) as SorceryCard;

    const s0 = setupBoard({
      players: [{ hand: [mark] }, { battlefield: [target] }],
    });
    const afterMark = castSpell(s0, 'Mark of Mutiny', { targetName: 'Enemy Titan' }).state;
    const titanOid = oidOf(afterMark, 'Enemy Titan');
    expect(controllerOf(afterMark, titanOid)).toBe(0);
    expect(counterCount(lookupObject(afterMark.objects, titanOid)!.counters, 'plusOnePlusOne')).toBe(1);
    expect(powerOf(afterMark, titanOid)).toBe(4);
    expect(characteristicsOf(afterMark, titanOid).keywords).toContain('haste');

    // 2. Might of Old Krosa: +4/+4 during controller's main phase vs +2/+2 outside main phase
    const elf = bear('Glistener Elf', { power: 1, toughness: 1 });
    const might = makeCard({
      kind: 'instant',
      name: 'Might of Old Krosa',
      manaCost: ZERO_MANA_COST,
      colors: [],
      keywords: [],
      abilities: [],
      effects: [
        {
          kind: 'pareto37cClassicControlAndCombat',
          mode: 'conditionalCombatPump',
          powerDelta: 2,
          toughnessDelta: 2,
          condition: 'mainPhaseCast',
          altPowerDelta: 4,
          altToughnessDelta: 4,
          target: { kind: 'targetCreature' },
        },
      ],
    }) as InstantCard;

    const mainState = setupBoard({
      players: [{ battlefield: [elf], hand: [might] }, {}],
      active: 0,
      step: 'precombatMain',
    });
    const afterMain = castSpell(mainState, 'Might of Old Krosa', { targetName: 'Glistener Elf' }).state;
    expect(powerOf(afterMain, oidOf(afterMain, 'Glistener Elf'))).toBe(5);
    expect(toughnessOf(afterMain, oidOf(afterMain, 'Glistener Elf'))).toBe(5);

    const combatState = setupBoard({
      players: [{ battlefield: [elf], hand: [might] }, {}],
      active: 0,
      step: 'beginCombat',
    });
    const afterCombat = castSpell(combatState, 'Might of Old Krosa', { targetName: 'Glistener Elf' }).state;
    expect(powerOf(afterCombat, oidOf(afterCombat, 'Glistener Elf'))).toBe(3);

    // 3. Temur Battle Rage: double strike + Ferocious trample when controlling power >= 4
    const shadow = bear('Shadow', { power: 5, toughness: 5, colors: ['B'] });
    const tbr = makeCard({
      kind: 'instant',
      name: 'Temur Battle Rage',
      manaCost: ZERO_MANA_COST,
      colors: [],
      keywords: [],
      abilities: [],
      effects: [
        {
          kind: 'pareto37cClassicControlAndCombat',
          mode: 'conditionalCombatPump',
          grantKeywords: ['doubleStrike'],
          condition: 'ferocious',
          abilityWord: 'Ferocious',
          bonusKeywords: ['trample'],
          target: { kind: 'targetCreature' },
        },
      ],
    }) as InstantCard;

    const tbrState = setupBoard({ players: [{ battlefield: [shadow], hand: [tbr] }, {}] });
    const afterTbr = castSpell(tbrState, 'Temur Battle Rage', { targetName: 'Shadow' }).state;
    const shadowChars = characteristicsOf(afterTbr, oidOf(afterTbr, 'Shadow'));
    expect(shadowChars.keywordAbilities.some((k) => k.kind === 'doubleStrike')).toBe(true);
    expect(shadowChars.keywords).toContain('trample');

    // 4. Thalia's Lieutenant: +1/+1 counter on each other Human you control
    const allyHuman = bear('Champion', { subtypes: ['Human', 'Soldier'], colors: ['W'] });
    const allyGoblin = bear('Guide', { subtypes: ['Goblin'], colors: ['R'] });
    const lieutenant = makeCard({
      kind: 'creature',
      name: 'Thalia Lieutenant',
      manaCost: ZERO_MANA_COST,
      colors: [],
      subtypes: ['Human', 'Soldier'],
      power: 1,
      toughness: 1,
      keywords: [],
      effects: [],
      abilities: [
        {
          kind: 'triggered',
          condition: 'selfEnters',
          effects: [
            {
              kind: 'pareto37cClassicControlAndCombat',
              mode: 'putCountersOnGroup',
              plusOneCounters: 1,
              groupScope: 'eachOtherSubtypeYouControl',
              subtype: 'Human',
            },
          ],
        },
      ],
    }) as CreatureCard;

    const sHuman = setupBoard({
      players: [{ battlefield: [allyHuman, allyGoblin], hand: [lieutenant] }, {}],
    });
    const afterLt = castSpell(sHuman, 'Thalia Lieutenant').state;
    expect(
      counterCount(lookupObject(afterLt.objects, oidOf(afterLt, 'Champion'))!.counters, 'plusOnePlusOne'),
    ).toBe(1);
    expect(
      counterCount(lookupObject(afterLt.objects, oidOf(afterLt, 'Guide'))!.counters, 'plusOnePlusOne'),
    ).toBe(0);
    expect(
      counterCount(
        lookupObject(afterLt.objects, oidOf(afterLt, 'Thalia Lieutenant'))!.counters,
        'plusOnePlusOne',
      ),
    ).toBe(0);
  });

  it('executes pareto37cClassicDamageAndDiscard: Izzet Staticaster, Redcap Melee, Rakdos Return', () => {
    // 1. Izzet Staticaster: damages target creature AND every other creature with the same name
    const tokenA = bear('Lingering Spirit', { power: 1, toughness: 1, colors: ['W'] });
    const tokenB = bear('Lingering Spirit', { power: 1, toughness: 1, colors: ['W'] });
    const other = bear('Different Guy', { power: 1, toughness: 1, colors: ['W'] });
    const staticaster = makeCard({
      kind: 'creature',
      name: 'Izzet Staticaster',
      manaCost: mana({ generic: 1, U: 1, R: 1 }),
      colors: ['U', 'R'],
      subtypes: ['Human', 'Wizard'],
      power: 0,
      toughness: 3,
      keywords: ['haste'],
      effects: [],
      abilities: [
        {
          kind: 'activated',
          cost: { mana: ZERO_MANA_COST, tapSelf: true, sacrificeSelf: false },
          effects: [
            {
              kind: 'pareto37cClassicDamageAndDiscard',
              mode: 'filteredUnpreventableDamage',
              amount: 1,
              alsoDamageSameName: true,
              target: { kind: 'targetCreature' },
            },
          ],
        },
      ],
    }) as CreatureCard;

    const sPing = setupBoard({
      players: [{ battlefield: [staticaster] }, { battlefield: [tokenA, tokenB, other] }],
    });
    const afterPing = activateAbility(sPing, 'Izzet Staticaster', { targetName: 'Lingering Spirit' }).state;
    expect(afterPing.players[1].graveyard.length).toBe(2);
    expect(lookupObject(afterPing.objects, oidOf(afterPing, 'Different Guy'))?.zone).toBe('battlefield');

    // 2. Redcap Melee: 4 damage to nonred creature forces controller to sacrifice a land
    const blueGuy = bear('Blue Guy', { power: 2, toughness: 4, colors: ['U'] });
    const melee = makeCard({
      kind: 'instant',
      name: 'Redcap Melee',
      manaCost: ZERO_MANA_COST,
      colors: [],
      keywords: [],
      abilities: [],
      effects: [
        {
          kind: 'pareto37cClassicDamageAndDiscard',
          mode: 'filteredUnpreventableDamage',
          amount: 4,
          ifNonColorSacrificeLand: 'R',
          target: { kind: 'targetPermanent', filter: { cardTypes: ['creature', 'planeswalker'] } },
        },
      ],
    }) as InstantCard;

    const sMelee = setupBoard({
      players: [{ battlefield: [MOUNTAIN], hand: [melee] }, { battlefield: [blueGuy] }],
    });
    const afterMelee = castSpell(sMelee, 'Redcap Melee', { targetName: 'Blue Guy' }).state;
    expect(afterMelee.players[1].graveyard.length).toBe(1);
    expect(
      afterMelee.players[0].graveyard.some(
        (oid) => lookupObject(afterMelee.objects, oid)?.card.kind === 'land',
      ),
    ).toBe(true);

    // 3. Rakdos's Return: X damage to opponent + opponent discards X cards
    const rakdosReturn = makeCard({
      kind: 'sorcery',
      name: 'Rakdos Return',
      manaCost: mana({ hasX: true }),
      colors: [],
      keywords: [],
      abilities: [],
      effects: [
        {
          kind: 'pareto37cClassicDamageAndDiscard',
          mode: 'filteredUnpreventableDamage',
          useX: true,
          opponentOnly: true,
          targetControllerDiscards: 'sameAsDamage',
          target: { kind: 'targetPlayerOrPlaneswalker' },
        },
      ],
    }) as SorceryCard;

    const sReturn = setupBoard({
      players: [
        { battlefield: [SWAMP, MOUNTAIN, ISLAND], hand: [rakdosReturn] },
        { hand: [PLAINS, FOREST, ISLAND] },
      ],
    });
    const afterReturn = castSpell(sReturn, 'Rakdos Return', { targetPlayer: 1, x: 2 }).state;
    expect(afterReturn.players[1].life).toBe(18);
    expect(afterReturn.players[1].hand.length).toBe(1);
    expect(afterReturn.players[1].graveyard.length).toBe(2);
  });

  it('executes pareto37cClassicLandAndManaFlow: Scapeshift, Summer Bloom, Traverse the Ulvenwald', () => {
    // 1. Scapeshift: sacrifices 2 lands, puts 2 library lands onto battlefield tapped
    const scapeshift = makeCard({
      kind: 'sorcery',
      name: 'Scapeshift',
      manaCost: ZERO_MANA_COST,
      colors: [],
      keywords: [],
      abilities: [],
      effects: [
        {
          kind: 'pareto37cClassicLandAndManaFlow',
          mode: 'sacrificeAnyNumberSearchLands',
          tapped: true,
        },
      ],
    }) as SorceryCard;

    const sScape = setupBoard({
      players: [
        {
          battlefield: [FOREST, ISLAND],
          hand: [scapeshift],
          library: [MOUNTAIN, MOUNTAIN, SWAMP],
        },
        {},
      ],
    });
    const afterScape = castSpell(sScape, 'Scapeshift').state;
    const bfLands = afterScape.battlefield.filter((oid) => controllerOf(afterScape, oid) === 0);
    expect(bfLands.length).toBe(2);
    expect(bfLands.every((oid) => lookupObject(afterScape.objects, oid)?.tapped === true)).toBe(true);
    expect(
      afterScape.players[0].graveyard.filter(
        (oid) => lookupObject(afterScape.objects, oid)?.card.kind === 'land',
      ).length,
    ).toBe(2);

    // 2. Summer Bloom: grants 3 additional land plays this turn
    const bloom = makeCard({
      kind: 'sorcery',
      name: 'Summer Bloom',
      manaCost: ZERO_MANA_COST,
      colors: [],
      keywords: [],
      abilities: [],
      effects: [
        {
          kind: 'pareto37cClassicLandAndManaFlow',
          mode: 'extraLandPlaysThisTurn',
          count: 3,
        },
      ],
    }) as SorceryCard;

    const sBloom = setupBoard({ players: [{ hand: [bloom] }, {}] });
    const afterBloom = castSpell(sBloom, 'Summer Bloom').state;
    expect(afterBloom.turn.extraLandPlaysThisTurn?.[0]).toBe(3);

    // 3. Traverse the Ulvenwald: basic land without Delirium vs creature with Delirium (4 card types in GY)
    const bigCreature = bear('Tarmogoyf Target', { manaCost: mana({ generic: 4, G: 1 }) });
    const gyArt = makeCard({
      kind: 'artifact',
      name: 'Bauble',
      manaCost: ZERO_MANA_COST,
      colors: [],
      subtypes: [],
      keywords: [],
      effects: [],
      abilities: [],
    });
    const gyInst = makeCard({
      kind: 'instant',
      name: 'Bolt Gy',
      manaCost: mana({ R: 1 }),
      colors: ['R'],
      keywords: [],
      abilities: [],
      effects: [{ kind: 'gainLife', amount: 1, target: { kind: 'noTarget' } }],
    });
    const traverse = makeCard({
      kind: 'sorcery',
      name: 'Traverse the Ulvenwald',
      manaCost: ZERO_MANA_COST,
      colors: [],
      keywords: [],
      abilities: [],
      effects: [
        {
          kind: 'pareto37cClassicLandAndManaFlow',
          mode: 'conditionalSearchLibrary',
          condition: 'delirium',
          abilityWord: 'Delirium',
          baseFilter: { supertypes: ['basic'], cardTypes: ['land'] },
          enhancedFilter: { cardTypes: ['creature', 'land'] },
          searchDestination: 'hand',
        },
      ],
    }) as SorceryCard;

    const sDelirium = setupBoard({
      players: [
        {
          hand: [traverse],
          graveyard: [FOREST, bear('Dead Bear'), gyArt, gyInst],
          library: [PLAINS, bigCreature],
        },
        {},
      ],
    });
    const afterTraverse = castSpell(sDelirium, 'Traverse the Ulvenwald').state;
    expect(
      afterTraverse.players[0].hand.some(
        (oid) => lookupObject(afterTraverse.objects, oid)?.card.name === 'Tarmogoyf Target',
      ),
    ).toBe(true);
  });

  it('executes pareto37cClassicZoneAndCardFlow: Shatter the Sky, Rally the Ancestors, Reflector Mage, Agonizing Remorse', () => {
    // 1. Shatter the Sky: player with power >= 4 draws, then destroys all creatures
    const big = bear('Polukranos', { power: 5, toughness: 5 });
    const small = bear('Llanowar', { power: 1, toughness: 1 });
    const shatter = makeCard({
      kind: 'sorcery',
      name: 'Shatter the Sky',
      manaCost: ZERO_MANA_COST,
      colors: [],
      keywords: [],
      abilities: [],
      effects: [
        {
          kind: 'pareto37cClassicZoneAndCardFlow',
          mode: 'conditionalEachPlayerDrawThenDestroyAll',
          minPower: 4,
          drawCount: 1,
        },
      ],
    }) as SorceryCard;

    const sShatter = setupBoard({
      players: [{ battlefield: [big], hand: [shatter] }, { battlefield: [small] }],
    });
    const afterShatter = castSpell(sShatter, 'Shatter the Sky').state;
    expect(afterShatter.players[0].hand.length).toBe(1);
    expect(afterShatter.players[1].hand.length).toBe(0);
    expect(afterShatter.battlefield.length).toBe(0);

    // 2. Rally the Ancestors: returns MV <= X creatures, schedules delayed exile, exiles itself
    const cheap = bear('Zulaport', { colors: ['B'], manaCost: mana({ generic: 1, B: 1 }) });
    const expensive = bear('Colossus', { colors: ['G'], manaCost: mana({ generic: 5, G: 1 }) });
    const rally = makeCard({
      kind: 'instant',
      name: 'Rally the Ancestors',
      manaCost: mana({ hasX: true }),
      colors: [],
      keywords: [],
      abilities: [],
      effects: [
        {
          kind: 'pareto37cClassicZoneAndCardFlow',
          mode: 'reanimateGraveyardMaxMvAndDelayedExile',
          useX: true,
          delayedExileStep: 'nextUpkeep',
          exileSourceSpell: true,
        },
      ],
    }) as InstantCard;

    const sRally = setupBoard({
      players: [{ battlefield: [PLAINS, PLAINS], hand: [rally], graveyard: [cheap, expensive] }, {}],
    });
    const afterRally = castSpell(sRally, 'Rally the Ancestors', { x: 2 }).state;
    expect(lookupObject(afterRally.objects, oidOf(afterRally, 'Zulaport'))?.zone).toBe('battlefield');
    expect(lookupObject(afterRally.objects, anyZoneOidOf(afterRally, 'Colossus'))?.zone).toBe('graveyard');
    expect(lookupObject(afterRally.objects, anyZoneOidOf(afterRally, 'Rally the Ancestors'))?.zone).toBe(
      'exile',
    );
    expect((afterRally.delayedTokenDepartures ?? []).length).toBeGreaterThan(0);

    // 3. Reflector Mage: bounces opponent creature and registers cantCastCardNamesUntilNextTurn
    const enemy = bear('Siege Rhino', { power: 4, toughness: 5 });
    const reflector = makeCard({
      kind: 'creature',
      name: 'Reflector Mage',
      manaCost: ZERO_MANA_COST,
      colors: [],
      subtypes: ['Human', 'Wizard'],
      power: 2,
      toughness: 3,
      keywords: [],
      effects: [],
      abilities: [
        {
          kind: 'triggered',
          condition: 'selfEnters',
          effects: [
            {
              kind: 'pareto37cClassicZoneAndCardFlow',
              mode: 'bounceAndForbidCastUntilNextTurn',
              target: { kind: 'targetCreatureOpponentControls' },
            },
          ],
        },
      ],
    }) as CreatureCard;

    const sRefl = setupBoard({
      players: [{ hand: [reflector] }, { battlefield: [enemy] }],
    });
    const afterRefl = castSpell(sRefl, 'Reflector Mage').state;
    expect(lookupObject(afterRefl.objects, anyZoneOidOf(afterRefl, 'Siege Rhino'))?.zone).toBe('hand');
    expect(afterRefl.cantCastCardNamesUntilNextTurn?.some((r) => r.cardName === 'Siege Rhino')).toBe(true);

    // 4. Agonizing Remorse: exiles nonland from opponent hand and controller loses 1 life
    const remorse = makeCard({
      kind: 'sorcery',
      name: 'Agonizing Remorse',
      manaCost: ZERO_MANA_COST,
      colors: [],
      keywords: [],
      abilities: [],
      effects: [
        {
          kind: 'pareto37cClassicZoneAndCardFlow',
          mode: 'exileFromHandOrGraveyard',
          target: { kind: 'targetOpponent' },
          loseLife: 1,
        },
      ],
    }) as SorceryCard;

    const sRem = setupBoard({
      players: [
        { hand: [remorse] },
        { hand: [PLAINS, bear('Threat', { manaCost: mana({ generic: 3, G: 1 }) })] },
      ],
    });
    const afterRem = castSpell(sRem, 'Agonizing Remorse', { targetPlayer: 1 }).state;
    expect(afterRem.players[0].life).toBe(19);
    expect(lookupObject(afterRem.objects, anyZoneOidOf(afterRem, 'Threat'))?.zone).toBe('exile');
  });
});
