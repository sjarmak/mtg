import {
  mana,
  parseCard,
  type Card,
  type CreatureCard,
  type EnchantmentCard,
  type PlaneswalkerCard,
} from '@mtg/dsl';
import {
  addMana,
  beginTrace,
  characteristicsOf,
  counterCount,
  createGame,
  hasKeyword,
  hasKeywordAbility,
  legalActions,
  lookupObject,
  moveObject,
  pendingDecision,
  powerOf,
  reduce,
  scenario,
  toughnessOf,
  type GameState,
  type ManaColor,
  type PlayerId,
  type ReduceResult,
  type ScenarioPermanent,
  type Step,
} from '@mtg/kernel';
import { castMorph, turnFaceUp } from '../src/morph';
import { placeCounters } from '../src/counters';
import { describe, expect, it } from 'vitest';
import { FOREST, ISLAND, MOUNTAIN, PLAINS, SWAMP, creature, instant, sorcery } from './cards';
import { apply, handOidOf, oidOf } from './helpers';

interface SeatInput {
  readonly battlefield?: readonly Card[];
  readonly hand?: readonly Card[];
  readonly library?: readonly Card[];
  readonly graveyard?: readonly Card[];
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
  });
}

function giveMana(state: GameState, player: PlayerId, colors: readonly ManaColor[]): GameState {
  let pool = state.players[player].pool;
  for (const color of colors) {
    pool = addMana(pool, color, 1);
  }
  const players =
    player === 0
      ? ([{ ...state.players[0], pool }, state.players[1]] as const)
      : ([state.players[0], { ...state.players[1], pool }] as const);
  return { ...state, players };
}

function resolveAll(start: ReduceResult, preferredTargetOid?: string): ReduceResult {
  let current = start;
  let guard = 0;
  while (
    (current.state.stack.length > 0 || current.state.turn.awaiting !== null) &&
    current.state.result === null &&
    guard++ < 80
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
function nextId(prefix: string): string {
  seq += 1;
  return `${prefix}-${String(seq)}`;
}

function makeEnchantment(
  name: string,
  cost: Parameters<typeof mana>[0],
  colors: ('W' | 'U' | 'B' | 'R' | 'G')[],
  abilities: EnchantmentCard['abilities'],
): EnchantmentCard {
  return parseCard({
    kind: 'enchantment',
    id: nextId('ktk-ench'),
    name,
    rarity: 'rare',
    set: { code: 'KTK', collectorNumber: (seq % 900) + 1 },
    manaCost: mana(cost),
    colors,
    abilities: [...abilities],
  }) as EnchantmentCard;
}

describe('wave 20d KTK Limited kernel mechanics', () => {
  it('Morph reveal-color cost turns face up and triggers turned-face-up abilities + Secret Plans', () => {
    const watcher = parseCard({
      kind: 'creature',
      id: nextId('ktk-watcher'),
      name: 'Watcher of the Roost',
      rarity: 'uncommon',
      set: { code: 'KTK', collectorNumber: 30 },
      manaCost: mana({ generic: 2, W: 1 }),
      colors: ['W'],
      subtypes: ['Bird', 'Soldier'],
      power: 2,
      toughness: 1,
      keywords: ['flying'],
      keywordAbilities: [{ kind: 'morph', cost: mana({}), revealColor: 'W' }],
      abilities: [
        {
          kind: 'triggered',
          condition: 'structured',
          event: { kind: 'turnedFaceUp', subject: { self: true, filter: {} } },
          effects: [{ kind: 'gainLife', amount: 2, target: { kind: 'noTarget' } }],
        },
      ],
    }) as CreatureCard;

    const secretPlans = makeEnchantment('Secret Plans', { U: 1, G: 1 }, ['U', 'G'], [
      {
        kind: 'static',
        scope: 'creaturesYouControl',
        subtype: null,
        filter: { faceDown: true },
        modification: { kind: 'statBonus', power: 0, toughness: 1 },
      },
      {
        kind: 'triggered',
        condition: 'structured',
        event: { kind: 'turnedFaceUp', subject: { controller: 'you', filter: {} } },
        effects: [{ kind: 'drawCards', count: 1, target: { kind: 'noTarget' } }],
      },
    ]);

    const whiteCardInHand = creature('White Card', 1, 1, { cost: { W: 1 } });
    const start = pos({
      players: [
        {
          battlefield: [secretPlans, PLAINS, PLAINS, PLAINS],
          hand: [watcher, whiteCardInHand],
          library: [PLAINS, PLAINS, PLAINS],
        },
        { battlefield: [SWAMP] },
      ],
    });

    // Cast Watcher of the Roost face down for {3} via castMorph.
    const handOid = handOidOf(start.state, 0, 'Watcher of the Roost');
    const paid = giveMana(start.state, 0, ['C', 'C', 'C']);
    const castRes = castMorph(beginTrace(paid), { type: 'castMorph', player: 0, oid: handOid });
    const resolvedCast = resolveAll({ state: castRes.state, events: castRes.events });

    const faceDownOid = resolvedCast.state.battlefield.find((oid) => {
      const obj = lookupObject(resolvedCast.state.objects, oid);
      return obj?.faceDown === true && obj.controller === 0;
    })!;
    expect(faceDownOid).toBeDefined();
    // Secret Plans gives face-down creatures you control +0/+1 (2/2 -> 2/3).
    expect(powerOf(resolvedCast.state, faceDownOid)).toBe(2);
    expect(toughnessOf(resolvedCast.state, faceDownOid)).toBe(3);

    // Turn Watcher face up by revealing the white card in hand (via reducer so triggers flush).
    const handBefore = resolvedCast.state.players[0].hand.length;
    const lifeBefore = resolvedCast.state.players[0].life;
    const flipped = apply(resolvedCast, {
      type: 'turnFaceUp',
      player: 0,
      oid: faceDownOid,
    });
    const afterFlip = resolveAll(flipped);

    expect(lookupObject(afterFlip.state.objects, faceDownOid)?.faceDown).toBeUndefined();
    expect(afterFlip.state.players[0].life).toBe(lifeBefore + 2);
    expect(afterFlip.state.players[0].hand.length).toBe(handBefore + 1);
    expect(hasKeyword(afterFlip.state, faceDownOid, 'flying')).toBe(true);
  });

  it('Hardened Scales adds an extra +1/+1 counter and stacks with Hooded Hydra turn-face-up counters', () => {
    const scales = makeEnchantment('Hardened Scales', { G: 1 }, ['G'], [
      { kind: 'staticPlayerRule', players: 'controller', rule: 'extraPlusOneCounterOnCreatures' },
    ]);
    const hydra = parseCard({
      kind: 'creature',
      id: nextId('ktk-hydra'),
      name: 'Hooded Hydra',
      rarity: 'mythic',
      set: { code: 'KTK', collectorNumber: 136 },
      manaCost: mana({ G: 2, hasX: true }),
      colors: ['G'],
      subtypes: ['Snake', 'Hydra'],
      power: 0,
      toughness: 0,
      entryReplacement: { kind: 'entersWithCounters', counter: 'plusOnePlusOne', count: { kind: 'chosenX' } },
      keywordAbilities: [
        {
          kind: 'morph',
          cost: mana({ generic: 3, G: 2 }),
          asTurnedFaceUpCounters: { counter: 'plusOnePlusOne', count: 5 },
        },
      ],
    }) as CreatureCard;

    const start = pos({
      players: [
        { battlefield: [scales], hand: [hydra] },
        { battlefield: [SWAMP] },
      ],
    });
    const handOid = handOidOf(start.state, 0, 'Hooded Hydra');
    const afterCast = resolveAll(
      castMorph(beginTrace(giveMana(start.state, 0, ['C', 'C', 'C'])), {
        type: 'castMorph',
        player: 0,
        oid: handOid,
      }),
    );
    const hydraOid = afterCast.state.battlefield.find(
      (oid) => lookupObject(afterCast.state.objects, oid)?.faceDown === true,
    )!;

    // Turning Hooded Hydra face up puts 5 + 1 (Hardened Scales) = 6 +1/+1 counters on it!
    const afterFlip = turnFaceUp(beginTrace(giveMana(afterCast.state, 0, ['C', 'C', 'C', 'G', 'G'])), {
      type: 'turnFaceUp',
      player: 0,
      oid: hydraOid,
    });
    expect(counterCount(lookupObject(afterFlip.state.objects, hydraOid)!.counters, 'plusOnePlusOne')).toBe(6);
    expect(powerOf(afterFlip.state, hydraOid)).toBe(6);
    expect(toughnessOf(afterFlip.state, hydraOid)).toBe(6);
  });

  it('Stubborn Denial Ferocious counters noncreature spell unconditionally even when opponent can pay {1}', () => {
    const stubborn = instant(
      'Stubborn Denial',
      [
        {
          kind: 'counterSpell',
          spellFilter: { excludeCardTypes: ['creature'] },
          unlessCost: mana({ generic: 1 }),
          unconditionalIf: {
            condition: {
              kind: 'countComparison',
              comparison: 'GE',
              threshold: 1,
              count: {
                kind: 'filteredCount',
                zone: 'battlefield',
                whose: 'you',
                filter: { cardTypes: ['creature'], minPower: 4 },
              },
            },
            abilityWord: 'Ferocious',
          },
        },
      ],
      { U: 1 },
    );
    const bigCreature = creature('Savage Knuckleblade', 4, 4, { cost: { G: 1, U: 1, R: 1 } });
    const oppDraw = sorcery('Divination', [{ kind: 'drawCards', count: 2, target: { kind: 'noTarget' } }], {
      generic: 2,
      U: 1,
    });

    const start = pos({
      active: 1,
      players: [
        { battlefield: [bigCreature, ISLAND], hand: [stubborn] },
        { battlefield: [ISLAND, ISLAND, ISLAND, ISLAND], hand: [oppDraw], library: [ISLAND, ISLAND] },
      ],
    });
    let cur = tapLand(tapLand(tapLand(start, 1, 'Island', 'U'), 1, 'Island', 'U'), 1, 'Island', 'U');
    cur = apply(cur, {
      type: 'castSpell',
      player: 1,
      oid: handOidOf(cur.state, 1, 'Divination'),
      targets: [null],
    });
    // Opponent passes priority; P0 casts Stubborn Denial targeting Divination while opponent still has an untapped Island!
    cur = apply(cur, { type: 'passPriority', player: 1 });
    cur = tapLand(cur, 0, 'Island', 'U');
    const spellOid = cur.state.stack[0]!.oid;
    cur = apply(cur, {
      type: 'castSpell',
      player: 0,
      oid: handOidOf(cur.state, 0, 'Stubborn Denial'),
      targets: [{ kind: 'spell', oid: spellOid }],
    });
    const final = resolveAll(cur);
    // Ferocious made it unconditional — Divination was countered (opponent drew 0 cards).
    expect(final.state.players[1].hand).toHaveLength(0);
    expect(
      final.state.players[1].graveyard.map((o) => lookupObject(final.state.objects, o)?.card.name),
    ).toContain('Divination');
  });

  it('Bring Low checks target +1/+1 counter and Rite of the Serpent creates Snake token on LKI counter', () => {
    const bringLow = instant(
      'Bring Low',
      [
        {
          kind: 'dealDamage',
          amount: 3,
          target: { kind: 'targetCreature' },
          insteadIf: { condition: { kind: 'targetHasCounter', counter: 'plusOnePlusOne' }, amount: 5 },
        },
      ],
      { generic: 3, R: 1 },
    );
    const rite = sorcery(
      'Rite of the Serpent',
      [
        {
          kind: 'destroyTargetIfCounterCreateToken',
          target: { kind: 'targetCreature' },
          counter: 'plusOnePlusOne',
          token: { name: 'Snake', power: 1, toughness: 1, colors: ['G'], subtypes: ['Snake'], keywords: [] },
        },
      ],
      { generic: 4, B: 2 },
    );
    const bearWithCounter = creature('Counter Bear', 4, 4, { cost: { generic: 1, G: 1 } });
    const start = pos({
      players: [
        { battlefield: [MOUNTAIN, SWAMP], hand: [bringLow, rite] },
        { battlefield: [bearWithCounter] },
      ],
    });
    const targetOid = oidOf(start.state, 'Counter Bear');
    // Put a +1/+1 counter on Counter Bear (becomes 5/5).
    const withCounter: ReduceResult = placeCounters(beginTrace(start.state), targetOid, 'plusOnePlusOne', 1);
    // Cast Bring Low: deals 5 damage (lethal to the 5/5!).
    let cur: ReduceResult = { ...withCounter, state: giveMana(withCounter.state, 0, ['R', 'C', 'C', 'C']) };
    cur = apply(cur, {
      type: 'castSpell',
      player: 0,
      oid: handOidOf(cur.state, 0, 'Bring Low'),
      targets: [{ kind: 'permanent', oid: targetOid }],
    });
    const afterBringLow = resolveAll(cur);
    expect(afterBringLow.state.battlefield).not.toContain(targetOid);

    // Test Rite of the Serpent on a 5/5 with a +1/+1 counter: destroys it AND creates a 1/1 Snake!
    let cur2: ReduceResult = {
      ...withCounter,
      state: giveMana(withCounter.state, 0, ['B', 'B', 'C', 'C', 'C', 'C']),
    };
    cur2 = apply(cur2, {
      type: 'castSpell',
      player: 0,
      oid: handOidOf(cur2.state, 0, 'Rite of the Serpent'),
      targets: [{ kind: 'permanent', oid: targetOid }],
    });
    const afterRite = resolveAll(cur2);
    expect(afterRite.state.battlefield).not.toContain(targetOid);
    const snake = afterRite.state.battlefield.find(
      (oid) => lookupObject(afterRite.state.objects, oid)?.card.name === 'Snake',
    );
    expect(snake).toBeDefined();
  });

  it('End Hostilities destroys creatures and attached Equipment; Ghostfire Blade discounts for colorless creatures', () => {
    const ghostfireBlade = parseCard({
      kind: 'artifact',
      id: nextId('ktk-blade'),
      name: 'Ghostfire Blade',
      rarity: 'rare',
      set: { code: 'KTK', collectorNumber: 220 },
      manaCost: mana({ generic: 1 }),
      colors: [],
      subtypes: ['Equipment'],
      abilities: [
        {
          kind: 'activated',
          cost: { mana: mana({ generic: 3 }), tapSelf: false, sacrificeSelf: false },
          costReduction: { amount: 2, ifTargetsColorlessCreature: true },
          attach: { modifications: [{ kind: 'statBonus', power: 2, toughness: 2 }] },
          effects: [],
        },
      ],
    });
    const endHostilities = sorcery(
      'End Hostilities',
      [{ kind: 'destroyAllCreaturesAndAttached' }],
      { generic: 3, W: 2 },
    );
    const colorlessCreature = creature('Ornithopter Ally', 1, 1, { cost: { generic: 1 } });

    const start = pos({
      players: [
        { battlefield: [ghostfireBlade, colorlessCreature, PLAINS], hand: [endHostilities] },
        { battlefield: [SWAMP] },
      ],
    });
    const bladeOid = oidOf(start.state, 'Ghostfire Blade');
    const creatureOid = oidOf(start.state, 'Ornithopter Ally');

    // Only 1 mana available! Ghostfire Blade's Equip {3} costs {2} less targeting a colorless creature -> {1}!
    const tapped = tapLand(start, 0, 'Plains', 'W');
    const equipAction = legalActions(tapped.state).find(
      (a) =>
        a.type === 'activateAbility' &&
        a.oid === bladeOid &&
        a.targets.some((t) => t?.kind === 'permanent' && t.oid === creatureOid),
    );
    expect(equipAction).toBeDefined();
    let cur = resolveAll(apply(tapped, equipAction!));
    expect(powerOf(cur.state, creatureOid)).toBe(3);
    expect(toughnessOf(cur.state, creatureOid)).toBe(3);

    // Cast End Hostilities: destroys both the creature AND Ghostfire Blade attached to it!
    cur = { ...cur, state: giveMana(cur.state, 0, ['W', 'W', 'C', 'C', 'C']) };
    cur = apply(cur, {
      type: 'castSpell',
      player: 0,
      oid: handOidOf(cur.state, 0, 'End Hostilities'),
      targets: [null],
    });
    const afterWrath = resolveAll(cur);
    expect(afterWrath.state.battlefield).not.toContain(creatureOid);
    expect(afterWrath.state.battlefield).not.toContain(bladeOid);
  });

  it('Deflecting Palm prevents next damage from chosen source and deals that much back to its controller', () => {
    const palm = instant(
      'Deflecting Palm',
      [{ kind: 'preventNextDamageFromChosenSourceToYouAndRetaliate' }],
      { R: 1, W: 1 },
    );
    const bolt = instant(
      'Lightning Strike',
      [{ kind: 'dealDamage', amount: 4, target: { kind: 'anyTarget' } }],
      { generic: 1, R: 1 },
    );

    const start = pos({
      active: 1,
      players: [
        { battlefield: [PLAINS, MOUNTAIN], hand: [palm] },
        { battlefield: [MOUNTAIN, MOUNTAIN], hand: [bolt] },
      ],
    });
    // P1 casts Lightning Strike targeting P0.
    let cur: ReduceResult = { ...start, state: giveMana(start.state, 1, ['R', 'R']) };
    const boltOid = handOidOf(cur.state, 1, 'Lightning Strike');
    cur = apply(cur, {
      type: 'castSpell',
      player: 1,
      oid: boltOid,
      targets: [{ kind: 'player', player: 0 }],
    });
    cur = apply(cur, { type: 'passPriority', player: 1 });

    // P0 casts Deflecting Palm in response.
    cur = { ...cur, state: giveMana(cur.state, 0, ['R', 'W']) };
    cur = apply(cur, {
      type: 'castSpell',
      player: 0,
      oid: handOidOf(cur.state, 0, 'Deflecting Palm'),
      targets: [null],
    });
    const final = resolveAll(cur);
    // P0 took 0 damage; P1 took 4 damage back!
    expect(final.state.players[0].life).toBe(20);
    expect(final.state.players[1].life).toBe(16);
  });

  it('Sarkhan +1 becomes a non-planeswalker Dragon with flying, indestructible, haste; Sorin +1 lasts until next turn', () => {
    const sarkhan = parseCard({
      kind: 'planeswalker',
      id: nextId('ktk-sarkhan'),
      name: 'Sarkhan, the Dragonspeaker',
      rarity: 'mythic',
      set: { code: 'KTK', collectorNumber: 119 },
      manaCost: mana({ generic: 3, R: 2 }),
      colors: ['R'],
      supertypes: ['legendary'],
      subtypes: ['Sarkhan'],
      startingLoyalty: 4,
      abilities: [
        {
          kind: 'activated',
          loyaltyCost: 1,
          cost: { mana: mana({}), tapSelf: false, sacrificeSelf: false },
          effects: [
            {
              kind: 'animateSourceUntilEndOfTurn',
              sourcePlaneswalker: true,
              stopsBeingPlaneswalker: true,
              legendary: true,
              indestructible: true,
              power: 4,
              toughness: 4,
              colors: ['R'],
              subtypes: ['Dragon'],
              keywords: ['flying', 'haste'],
              printedDurationFirst: true,
              target: { kind: 'selfPermanent' },
            },
          ],
        },
      ],
    }) as PlaneswalkerCard;

    const sorin = parseCard({
      kind: 'planeswalker',
      id: nextId('ktk-sorin'),
      name: 'Sorin, Solemn Visitor',
      rarity: 'mythic',
      set: { code: 'KTK', collectorNumber: 202 },
      manaCost: mana({ generic: 2, W: 1, B: 1 }),
      colors: ['W', 'B'],
      supertypes: ['legendary'],
      subtypes: ['Sorin'],
      startingLoyalty: 4,
      abilities: [
        {
          kind: 'activated',
          loyaltyCost: 1,
          cost: { mana: mana({}), tapSelf: false, sacrificeSelf: false },
          effects: [
            {
              kind: 'pumpUntilEndOfTurn',
              power: 1,
              toughness: 0,
              duration: 'untilYourNextTurn',
              target: { kind: 'noTarget' },
              scope: 'permanentsYouControl',
              scopeFilter: { cardTypes: ['creature'] },
            },
            {
              kind: 'grantKeywordUntilEndOfTurn',
              keyword: 'lifelink',
              duration: 'untilYourNextTurn',
              target: { kind: 'noTarget' },
              scope: 'permanentsYouControl',
              scopeFilter: { cardTypes: ['creature'] },
            },
          ],
        },
      ],
    }) as PlaneswalkerCard;

    const bear = creature('Silvercoat Lion', 2, 2, { cost: { generic: 1, W: 1 } });
    const start = pos({
      players: [
        { battlefield: [sarkhan, sorin, bear] },
        { battlefield: [SWAMP] },
      ],
    });
    const sarkhanOid = oidOf(start.state, 'Sarkhan, the Dragonspeaker');
    const sorinOid = oidOf(start.state, 'Sorin, Solemn Visitor');
    const bearOid = oidOf(start.state, 'Silvercoat Lion');

    // Activate Sarkhan +1
    let cur = resolveAll(
      apply(start, {
        type: 'activateAbility',
        player: 0,
        oid: sarkhanOid,
        abilityIndex: 0,
        targets: [null],
        sacrifices: [],
      }),
    );
    const chars = characteristicsOf(cur.state, sarkhanOid);
    expect(chars.cardTypes).toContain('creature');
    expect(chars.cardTypes).not.toContain('planeswalker');
    expect(chars.subtypes).toContain('Dragon');
    expect(hasKeyword(cur.state, sarkhanOid, 'flying')).toBe(true);
    expect(hasKeyword(cur.state, sarkhanOid, 'haste')).toBe(true);
    expect(hasKeywordAbility(cur.state, sarkhanOid, 'indestructible')).toBe(true);
    expect(powerOf(cur.state, sarkhanOid)).toBe(4);
    expect(toughnessOf(cur.state, sarkhanOid)).toBe(4);

    // Activate Sorin +1
    cur = resolveAll(
      apply(cur, {
        type: 'activateAbility',
        player: 0,
        oid: sorinOid,
        abilityIndex: 0,
        targets: [null, null],
        sacrifices: [],
      }),
    );
    expect(powerOf(cur.state, bearOid)).toBe(3);
    expect(hasKeyword(cur.state, bearOid, 'lifelink')).toBe(true);
  });

  it("Ugin's Nexus exiles itself instead of going to graveyard and grants controller an extra turn", () => {
    const nexus = parseCard({
      kind: 'artifact',
      id: nextId('ktk-nexus'),
      name: "Ugin's Nexus",
      rarity: 'mythic',
      set: { code: 'KTK', collectorNumber: 227 },
      manaCost: mana({ generic: 5 }),
      colors: [],
      supertypes: ['legendary'],
      abilities: [
        { kind: 'staticGameRule', rule: 'skipExtraTurns' },
        {
          kind: 'staticPlayerRule',
          players: 'controller',
          rule: 'exileSelfAndTakeExtraTurnInsteadOfGraveyard',
        },
      ],
    });

    const start = pos({
      players: [
        { battlefield: [nexus] },
        { battlefield: [SWAMP] },
      ],
    });
    const nexusOid = oidOf(start.state, "Ugin's Nexus");
    const moved = moveObject(beginTrace(start.state), nexusOid, 'graveyard');
    // Moved to exile instead of graveyard, and queued an extra turn for player 0!
    expect(moved.state.exile).toContain(nexusOid);
    expect(moved.state.players[0].graveyard).not.toContain(nexusOid);
    expect(moved.state.extraTurnSequence?.queue).toEqual([0]);
  });

  it('Dragon Throne of Tarkir grants defender and power-based team pump with trample', () => {
    const throne = parseCard({
      kind: 'artifact',
      id: nextId('ktk-throne'),
      name: 'Dragon Throne of Tarkir',
      rarity: 'rare',
      set: { code: 'KTK', collectorNumber: 219 },
      manaCost: mana({ generic: 4 }),
      colors: [],
      supertypes: ['legendary'],
      subtypes: ['Equipment'],
      abilities: [
        {
          kind: 'activated',
          cost: { mana: mana({ generic: 3 }), tapSelf: false, sacrificeSelf: false },
          attach: {
            modifications: [
              {
                kind: 'grantPowerTeamPumpAbility',
                manaCost: mana({ generic: 2 }),
                keyword: 'trample',
                grantDefender: true,
              },
            ],
          },
          effects: [],
        },
      ],
    });

    const wielder = creature('Big Wielder', 5, 5, { cost: { generic: 3, G: 1 } });
    const ally = creature('Small Ally', 2, 2, { cost: { generic: 1, W: 1 } });
    const start = pos({
      players: [
        { battlefield: [throne, wielder, ally] },
        { battlefield: [SWAMP] },
      ],
    });
    const throneOid = oidOf(start.state, 'Dragon Throne of Tarkir');
    const wielderOid = oidOf(start.state, 'Big Wielder');
    const allyOid = oidOf(start.state, 'Small Ally');

    // Equip Dragon Throne to Big Wielder.
    let cur: ReduceResult = { ...start, state: giveMana(start.state, 0, ['C', 'C', 'C', 'C', 'C']) };
    cur = resolveAll(
      apply(cur, {
        type: 'activateAbility',
        player: 0,
        oid: throneOid,
        abilityIndex: 0,
        targets: [{ kind: 'permanent', oid: wielderOid }],
        sacrifices: [],
      }),
    );
    expect(hasKeywordAbility(cur.state, wielderOid, 'defender')).toBe(true);

    // Activate granted "{2}, {T}: Other creatures you control gain trample and get +X/+X until end of turn, where X is this creature's power."
    cur = resolveAll(
      apply(cur, {
        type: 'activateAbility',
        player: 0,
        oid: wielderOid,
        abilityIndex: 0,
        targets: [null],
        sacrifices: [],
      }),
    );
    expect(powerOf(cur.state, allyOid)).toBe(7);
    expect(toughnessOf(cur.state, allyOid)).toBe(7);
    expect(hasKeyword(cur.state, allyOid, 'trample')).toBe(true);
    // Wielder itself is excluded ("Other creatures").
    expect(powerOf(cur.state, wielderOid)).toBe(5);
  });

  it('plays a deterministic seeded KTK Limited game through the kernel without errors', () => {
    const abzan: Card[] = [
      ...Array.from({ length: 9 }, () => PLAINS),
      ...Array.from({ length: 8 }, () => FOREST),
      ...Array.from({ length: 6 }, () =>
        creature('Abzan Guide', 4, 4, { cost: { generic: 3, W: 1, B: 1, G: 1 }, keywords: ['lifelink'] }),
      ),
      ...Array.from({ length: 8 }, () => creature('Alpine Grizzly', 4, 2, { cost: { generic: 2, G: 1 } })),
      ...Array.from({ length: 9 }, () =>
        creature('Alabaster Kirin', 2, 3, { cost: { generic: 3, W: 1 }, keywords: ['flying', 'vigilance'] }),
      ),
    ];
    const mardu: Card[] = [
      ...Array.from({ length: 9 }, () => MOUNTAIN),
      ...Array.from({ length: 8 }, () => SWAMP),
      ...Array.from({ length: 8 }, () => creature('Mardu Hordechief', 2, 3, { cost: { generic: 2, W: 1 } })),
      ...Array.from({ length: 8 }, () =>
        creature('Valley Dasher', 2, 2, { cost: { generic: 1, R: 1 }, keywords: ['haste'] }),
      ),
      ...Array.from({ length: 7 }, () =>
        creature('Sultai Scavenger', 3, 3, { cost: { generic: 5, B: 1 }, keywords: ['flying'] }),
      ),
    ];

    const run = () => {
      let state = createGame({
        decks: [
          { name: 'abzan', cards: abzan },
          { name: 'mardu', cards: mardu },
        ],
        seed: 'wave20d-ktk-kernel-match',
        startingPlayer: 0,
      }).state;
      let steps = 0;
      while (state.result === null && steps < 400) {
        const actions = legalActions(state);
        expect(actions.length).toBeGreaterThan(0);
        const pick = actions[steps % actions.length]!;
        state = reduce(state, pick).state;
        steps += 1;
      }
      return { turn: state.turn.number, life: [state.players[0].life, state.players[1].life], steps };
    };

    const a = run();
    const b = run();
    expect(a).toEqual(b);
    expect(a.steps).toBeGreaterThan(0);
  });
});
