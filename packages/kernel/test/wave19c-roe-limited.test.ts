import { mana, parseCard, STANDARD_ELDRAZI_SPAWN_TOKEN, type AbilityInput, type Card, type Color } from '@mtg/dsl';
import {
  controllerOf,
  hasKeyword,
  hasKeywordAbility,
  hasSubtype,
  isProtectedFrom,
  legalActions,
  lookupObject,
  pendingDecision,
  powerOf,
  scenario,
  toughnessOf,
  type ManaColor,
  type ReduceResult,
  type ScenarioPermanent,
  type Step,
} from '@mtg/kernel';
import { describe, expect, it } from 'vitest';
import { FOREST, ISLAND, MOUNTAIN, PLAINS, SWAMP, creature, instant, sorcery } from './cards';
import { apply, handOidOf, oidOf } from './helpers';

interface SeatInput {
  readonly battlefield?: readonly Card[];
  readonly hand?: readonly Card[];
  readonly library?: readonly Card[];
  readonly graveyard?: readonly Card[];
  readonly life?: number;
}

function pos(input: {
  readonly active?: 0 | 1;
  readonly step?: Step;
  readonly seed?: string;
  readonly players: readonly [SeatInput, SeatInput];
}): ReduceResult {
  const [p0, p1] = input.players;
  const battlefield: ScenarioPermanent[] = [
    ...(p0.battlefield ?? []).map((card) => ({ card, controller: 0 as const, summoningSick: false })),
    ...(p1.battlefield ?? []).map((card) => ({ card, controller: 1 as const, summoningSick: false })),
  ];
  return scenario({
    active: input.active,
    step: input.step,
    seed: input.seed,
    battlefield,
    hands: [p0.hand ?? [], p1.hand ?? []],
    ...(p0.library || p1.library ? { libraries: [p0.library ?? [], p1.library ?? []] } : {}),
    graveyards: [p0.graveyard ?? [], p1.graveyard ?? []],
    ...(p0.life !== undefined || p1.life !== undefined ? { life: [p0.life ?? 20, p1.life ?? 20] } : {}),
  });
}

function resolveAll(start: ReduceResult, preferredTargetOid?: string): ReduceResult {
  let current = start;
  let guard = 0;
  while (
    (current.state.stack.length > 0 || current.state.turn.awaiting !== null) &&
    current.state.result === null &&
    guard++ < 60
  ) {
    const awaiting = current.state.turn.awaiting;
    if (awaiting !== null) {
      const dec = pendingDecision(current.state);
      if (!dec || dec.options.length === 0) break;
      const opt =
        dec.options.find(
          (o) =>
            (preferredTargetOid !== undefined &&
              'targets' in o &&
              Array.isArray(o.targets) &&
              o.targets.some(
                (t) =>
                  t !== null &&
                  typeof t === 'object' &&
                  'oid' in t &&
                  t.oid === preferredTargetOid,
              )) ||
            (o.type === 'answerOptionalTrigger' && o.accept) ||
            (o.type === 'answerMay' && o.accept),
        ) ?? dec.options[0]!;
      current = apply(current, opt);
      continue;
    }
    const player = current.state.turn.priority;
    if (player === null) break;
    current = apply(current, { type: 'passPriority', player });
  }
  return current;
}

function tapLand(start: ReduceResult, player: 0 | 1, landName: string, color: ManaColor): ReduceResult {
  const landOid = start.state.battlefield.find((oid) => {
    const obj = lookupObject(start.state.objects, oid);
    return obj !== undefined && obj.controller === player && obj.card.name === landName && !obj.tapped;
  });
  if (landOid === undefined) throw new Error(`no untapped ${landName} for player ${String(player)}`);
  return apply(start, { type: 'activateManaAbility', player, oid: landOid, color });
}

let seq = 0;
function nextCardId(prefix: string): { id: string; collectorNumber: number } {
  seq += 1;
  return { id: `${prefix}-${String(seq)}`, collectorNumber: (seq % 900) + 1 };
}

function enchantment(
  name: string,
  cost: Parameters<typeof mana>[0],
  colors: Color[],
  abilities: readonly AbilityInput[],
): Card {
  const { id, collectorNumber } = nextCardId('roe-ench');
  return parseCard({
    kind: 'enchantment',
    id,
    name,
    rarity: 'rare',
    set: { code: 'ROE', collectorNumber },
    manaCost: mana(cost),
    colors,
    abilities: [...abilities],
  });
}

function aura(
  name: string,
  cost: Parameters<typeof mana>[0],
  colors: Color[],
  enchant: 'creature' | 'land' | 'permanent',
  modifications: unknown[],
  abilities: readonly AbilityInput[] = [],
): Card {
  const { id, collectorNumber } = nextCardId('roe-aura');
  return parseCard({
    kind: 'enchantment',
    id,
    name,
    rarity: 'uncommon',
    set: { code: 'ROE', collectorNumber },
    manaCost: mana(cost),
    colors,
    subtypes: ['Aura'],
    aura: { enchant, modifications },
    abilities: [...abilities],
  });
}

describe('wave 19c ROE Limited kernel mechanics', () => {
  it('switches power and toughness in layer 7e until end of turn', () => {
    const wall = creature('Switch Tester', 1, 7, { cost: { generic: 4, R: 1 }, subtypes: ['Elemental'] });
    const swapper = instant(
      'PT Switcher',
      [{ kind: 'switchPowerAndToughnessUntilEndOfTurn', target: { kind: 'targetCreature' } }],
      { R: 1 },
    );
    let state = pos({
      active: 0,
      step: 'precombatMain',
      players: [{ battlefield: [wall, MOUNTAIN], hand: [swapper] }, {}],
    });
    const wallOid = oidOf(state.state, 'Switch Tester');
    expect(powerOf(state.state, wallOid)).toBe(1);
    expect(toughnessOf(state.state, wallOid)).toBe(7);
    state = tapLand(state, 0, 'Mountain', 'R');
    state = apply(state, {
      type: 'castSpell',
      player: 0,
      oid: handOidOf(state.state, 0, 'PT Switcher'),
      targets: [{ kind: 'permanent', oid: wallOid }],
    });
    state = resolveAll(state);
    expect(powerOf(state.state, wallOid)).toBe(7);
    expect(toughnessOf(state.state, wallOid)).toBe(1);
  });

  it('copies another creature in layer 1 until end of turn', () => {
    const target = creature('Giant Body', 5, 6, {
      cost: { generic: 5 },
      subtypes: ['Golem'],
      keywords: ['trample'],
    });
    const shifter = creature('Mirror Elemental', 1, 1, {
      cost: { generic: 2, U: 1 },
      subtypes: ['Shapeshifter'],
      abilities: [
        {
          kind: 'activated',
          cost: { mana: mana({ U: 1 }), tapSelf: false, sacrificeSelf: false },
          effects: [{ kind: 'becomeCopyUntilEndOfTurn', target: { kind: 'targetCreature' } }],
        },
      ],
    });
    let state = pos({
      active: 0,
      step: 'precombatMain',
      players: [{ battlefield: [shifter, target, ISLAND] }, {}],
    });
    const shifterOid = oidOf(state.state, 'Mirror Elemental');
    const targetOid = oidOf(state.state, 'Giant Body');
    state = tapLand(state, 0, 'Island', 'U');
    state = apply(state, {
      type: 'activateAbility',
      player: 0,
      oid: shifterOid,
      abilityIndex: 0,
      targets: [{ kind: 'permanent', oid: targetOid }],
      sacrifices: [],
    });
    state = resolveAll(state);
    expect(powerOf(state.state, shifterOid)).toBe(5);
    expect(toughnessOf(state.state, shifterOid)).toBe(6);
    expect(hasKeyword(state.state, shifterOid, 'trample')).toBe(true);
  });

  it('enforces cantBeBlockedExceptByCount with minimum blocker count of 3', () => {
    const crusher = creature('Three Blocker Menace', 9, 9, {
      cost: { generic: 8 },
      subtypes: ['Eldrazi'],
      abilities: [
        {
          kind: 'static',
          scope: 'self',
          subtype: null,
          modification: { kind: 'cantBeBlockedExceptByCount', count: 3 },
        },
      ],
    });
    const b1 = creature('Blocker One', 1, 1, { cost: { generic: 1 }, subtypes: ['Soldier'] });
    const b2 = creature('Blocker Two', 1, 1, { cost: { generic: 1 }, subtypes: ['Soldier'] });
    const b3 = creature('Blocker Three', 1, 1, { cost: { generic: 1 }, subtypes: ['Soldier'] });
    let state = pos({
      active: 0,
      step: 'declareAttackers',
      players: [{ battlefield: [crusher] }, { battlefield: [b1, b2, b3] }],
    });
    const crusherOid = oidOf(state.state, 'Three Blocker Menace');
    state = apply(state, {
      type: 'declareAttackers',
      player: 0,
      attackers: [{ oid: crusherOid, defender: 1 }],
    });
    state = resolveAll(state);
    if (state.state.turn.step === 'declareAttackers') {
      state = apply(state, { type: 'passPriority', player: 0 });
    }
    if (state.state.turn.step === 'declareAttackers') {
      state = apply(state, { type: 'passPriority', player: 1 });
    }
    const o1 = oidOf(state.state, 'Blocker One');
    const o2 = oidOf(state.state, 'Blocker Two');
    const o3 = oidOf(state.state, 'Blocker Three');
    const legal = legalActions(state.state);
    const twoBlockLegal = legal.some((a) => a.type === 'declareBlockers' && a.blocks.length === 2);
    const threeBlockLegal = legal.some(
      (a) =>
        a.type === 'declareBlockers' &&
        a.blocks.length === 3 &&
        [o1, o2, o3].every((b) => a.blocks.some((bl) => bl.blocker === b && bl.attacker === crusherOid)),
    );
    expect(twoBlockLegal).toBe(false);
    expect(threeBlockLegal).toBe(true);
  });

  it('tracks creatureSpellsCastThisTurn for secondCreatureSpellThisTurn', () => {
    const c1 = creature('First Bear', 2, 2, { cost: { generic: 1 }, subtypes: ['Bear'] });
    const c2 = creature('Second Bear', 2, 2, { cost: { generic: 1 }, subtypes: ['Bear'] });
    let state = pos({
      active: 0,
      step: 'precombatMain',
      players: [{ battlefield: [PLAINS, PLAINS], hand: [c1, c2] }, {}],
    });
    state = tapLand(state, 0, 'Plains', 'W');
    state = apply(state, { type: 'castSpell', player: 0, oid: handOidOf(state.state, 0, 'First Bear'), targets: [] });
    state = resolveAll(state);
    expect(state.state.turn.creatureSpellsCastThisTurn?.[0] ?? 0).toBe(1);
    state = tapLand(state, 0, 'Plains', 'W');
    state = apply(state, { type: 'castSpell', player: 0, oid: handOidOf(state.state, 0, 'Second Bear'), targets: [] });
    state = resolveAll(state);
    expect(state.state.turn.creatureSpellsCastThisTurn?.[0] ?? 0).toBe(2);
  });

  it('grants statBonusPer hostManaValue dynamically on Equipment', () => {
    const host = creature('Five Drop', 3, 3, { cost: { generic: 4, G: 1 }, subtypes: ['Beast'] });
    const equip = parseCard({
      kind: 'artifact',
      id: nextCardId('roe-eq').id,
      name: 'Matrix Blade',
      rarity: 'rare',
      set: { code: 'ROE', collectorNumber: seq },
      manaCost: mana({ generic: 4 }),
      colors: [],
      subtypes: ['Equipment'],
      abilities: [
        {
          kind: 'activated',
          attach: {
            modifications: [{ kind: 'statBonusPer', power: 1, toughness: 1, each: { kind: 'hostManaValue' } }],
          },
          cost: { mana: mana({ generic: 1 }), tapSelf: false, sacrificeSelf: false },
          activateOnlyAsSorcery: true,
          effects: [],
        },
      ],
    });
    let state = pos({
      active: 0,
      step: 'precombatMain',
      players: [{ battlefield: [host, equip, PLAINS] }, {}],
    });
    const hostOid = oidOf(state.state, 'Five Drop');
    const equipOid = oidOf(state.state, 'Matrix Blade');
    expect(powerOf(state.state, hostOid)).toBe(3);
    state = tapLand(state, 0, 'Plains', 'W');
    state = apply(state, {
      type: 'activateAbility',
      player: 0,
      oid: equipOid,
      abilityIndex: 0,
      targets: [{ kind: 'permanent', oid: hostOid }],
      sacrifices: [],
    });
    state = resolveAll(state);
    expect(powerOf(state.state, hostOid)).toBe(8);
    expect(toughnessOf(state.state, hostOid)).toBe(8);
  });

  it('prevents N damage to controller and creatures they control', () => {
    const shield = enchantment('Ward Field', { generic: 1, W: 1 }, ['W'], [
      {
        kind: 'static',
        scope: 'self',
        subtype: null,
        modification: { kind: 'preventDamageToYouAndCreaturesYouControl', amount: 1 },
      },
    ]);
    const ally = creature('Small Ally', 1, 2, { cost: { W: 1 }, subtypes: ['Soldier'] });
    const bolt = instant(
      'Test Bolt',
      [{ kind: 'dealDamage', amount: 2, target: { kind: 'anyTarget' } }],
      { R: 1 },
    );
    let state = pos({
      active: 1,
      step: 'precombatMain',
      players: [
        { battlefield: [shield, ally], life: 20 },
        { battlefield: [MOUNTAIN], hand: [bolt] },
      ],
    });
    state = tapLand(state, 1, 'Mountain', 'R');
    state = apply(state, {
      type: 'castSpell',
      player: 1,
      oid: handOidOf(state.state, 1, 'Test Bolt'),
      targets: [{ kind: 'player', player: 0 }],
    });
    state = resolveAll(state);
    expect(state.state.players[0].life).toBe(19);
  });

  it('exiles instant and sorcery spells with rebound via static player rule', () => {
    const castThrough = enchantment('Rebound Field', { generic: 3, U: 1 }, ['U'], [
      { kind: 'staticPlayerRule', players: 'controller', rule: 'instantAndSorcerySpellsHaveRebound' },
    ]);
    const ping = instant(
      'Mini Ping',
      [{ kind: 'dealDamage', amount: 1, target: { kind: 'anyTarget' } }],
      { R: 1 },
    );
    let state = pos({
      active: 0,
      step: 'precombatMain',
      players: [{ battlefield: [castThrough, MOUNTAIN], hand: [ping] }, { life: 20 }],
    });
    const pingOid = handOidOf(state.state, 0, 'Mini Ping');
    state = tapLand(state, 0, 'Mountain', 'R');
    state = apply(state, {
      type: 'castSpell',
      player: 0,
      oid: pingOid,
      targets: [{ kind: 'player', player: 1 }],
    });
    state = resolveAll(state);
    expect(state.state.players[1].life).toBe(19);
    expect(state.state.exile).toContain(pingOid);
    expect(state.state.players[0].graveyard).not.toContain(pingOid);
  });

  it('keeps self doesNotUntap permanents tapped through the untap step', () => {
    const sleeper = creature('Sleepy Wall', 0, 5, {
      cost: { generic: 1, U: 1 },
      subtypes: ['Wall'],
      keywordAbilities: [{ kind: 'defender' }],
      abilities: [
        {
          kind: 'static',
          scope: 'self',
          subtype: null,
          modification: { kind: 'doesNotUntap' },
        },
      ],
    });
    const base = scenario({
      active: 1,
      step: 'end',
      battlefield: [{ card: sleeper, controller: 0, tapped: true, summoningSick: false }],
      hands: [[], []],
      graveyards: [[], []],
    });
    const sleeperOid = oidOf(base.state, 'Sleepy Wall');
    let state = apply(base, { type: 'passPriority', player: 1 });
    state = apply(state, { type: 'passPriority', player: 0 });
    expect(state.state.turn.active).toBe(0);
    expect(lookupObject(state.state.objects, sleeperOid)?.tapped).toBe(true);
  });

  it('applies becomesBasicLandType, grantAnnihilator, and grantDefender Auras', () => {
    const land = FOREST;
    const host = creature('Big Host', 3, 3, { cost: { generic: 3 }, subtypes: ['Beast'] });
    const swampAura = aura('Evil Land', { B: 1 }, ['B'], 'land', [
      { kind: 'becomesBasicLandType', landType: 'Swamp' },
    ]);
    const annAura = aura('Eldrazi Mantle', { generic: 2 }, [], 'creature', [
      { kind: 'grantAnnihilator', count: 2 },
    ]);
    const defAura = aura('Guard Aura', { W: 1 }, ['W'], 'creature', [{ kind: 'grantDefender' }]);
    let state = pos({
      active: 0,
      step: 'precombatMain',
      players: [
        { battlefield: [land, host, SWAMP, PLAINS, PLAINS], hand: [swampAura, annAura, defAura] },
        {},
      ],
    });
    const landOid = oidOf(state.state, 'Forest');
    const hostOid = oidOf(state.state, 'Big Host');
    state = tapLand(state, 0, 'Swamp', 'B');
    state = apply(state, {
      type: 'castSpell',
      player: 0,
      oid: handOidOf(state.state, 0, 'Evil Land'),
      targets: [{ kind: 'permanent', oid: landOid }],
    });
    state = resolveAll(state);
    expect(hasSubtype(state.state, landOid, 'Swamp')).toBe(true);
    expect(hasSubtype(state.state, landOid, 'Forest')).toBe(false);

    state = tapLand(state, 0, 'Plains', 'W');
    state = apply(state, {
      type: 'castSpell',
      player: 0,
      oid: handOidOf(state.state, 0, 'Guard Aura'),
      targets: [{ kind: 'permanent', oid: hostOid }],
    });
    state = resolveAll(state);
    expect(hasKeywordAbility(state.state, hostOid, 'defender')).toBe(true);

    const annOid = handOidOf(state.state, 0, 'Eldrazi Mantle');
    state = tapLand(state, 0, 'Plains', 'W');
    state = tapLand(state, 0, 'Forest', 'B');
    state = apply(state, {
      type: 'castSpell',
      player: 0,
      oid: annOid,
      targets: [{ kind: 'permanent', oid: hostOid }],
    });
    state = resolveAll(state);
    expect(hasKeywordAbility(state.state, hostOid, 'annihilator')).toBe(true);
  });

  it('resolves sacrificeAllMatching with tokenPerSacrificed and equalizeLifeToLowest', () => {
    const c1 = creature('Fodder One', 1, 1, { cost: { generic: 1 }, subtypes: ['Goblin'] });
    const c2 = creature('Fodder Two', 1, 1, { cost: { generic: 1 }, subtypes: ['Goblin'] });
    const sacSpell = sorcery(
      'Spawn Purge',
      [
        {
          kind: 'sacrificeAllMatching',
          players: 'controller',
          filter: { cardTypes: ['creature'] },
          tokenPerSacrificed: STANDARD_ELDRAZI_SPAWN_TOKEN,
        },
        { kind: 'equalizeLifeToLowest' },
      ],
      { generic: 1, R: 1 },
    );
    let state = pos({
      active: 0,
      step: 'precombatMain',
      players: [
        { battlefield: [c1, c2, MOUNTAIN, MOUNTAIN], hand: [sacSpell], life: 20 },
        { life: 7 },
      ],
    });
    state = tapLand(state, 0, 'Mountain', 'R');
    state = tapLand(state, 0, 'Mountain', 'R');
    state = apply(state, {
      type: 'castSpell',
      player: 0,
      oid: handOidOf(state.state, 0, 'Spawn Purge'),
      targets: [null, null],
    });
    state = resolveAll(state);
    const tokens = state.state.battlefield.filter((oid) => {
      const obj = lookupObject(state.state.objects, oid);
      return obj?.token === true && obj.card.name === 'Eldrazi Spawn';
    });
    expect(tokens).toHaveLength(2);
    expect(controllerOf(state.state, tokens[0]!)).toBe(0);
    expect(state.state.players[0].life).toBe(7);
    expect(state.state.players[1].life).toBe(7);
  });

  it('recognizes protection from colored spells vs colorless spells', () => {
    const protectedGuy = creature('Colorproof', 2, 2, {
      cost: { generic: 3 },
      subtypes: ['Wall'],
      keywordAbilities: [{ kind: 'protection', quality: { kind: 'coloredSpells' } }],
    });
    const redSpell = instant(
      'Red Ping',
      [{ kind: 'dealDamage', amount: 1, target: { kind: 'anyTarget' } }],
      { R: 1 },
    );
    const colorlessSpell = instant(
      'Colorless Ping',
      [{ kind: 'dealDamage', amount: 1, target: { kind: 'anyTarget' } }],
      { generic: 1 },
    );
    const state = pos({
      active: 1,
      step: 'precombatMain',
      players: [
        { battlefield: [protectedGuy] },
        { hand: [redSpell, colorlessSpell] },
      ],
    });
    const guyOid = oidOf(state.state, 'Colorproof');
    const redOid = handOidOf(state.state, 1, 'Red Ping');
    const colorlessOid = handOidOf(state.state, 1, 'Colorless Ping');
    expect(isProtectedFrom(state.state, guyOid, redOid)).toBe(true);
    expect(isProtectedFrom(state.state, guyOid, colorlessOid)).toBe(false);
  });
});
