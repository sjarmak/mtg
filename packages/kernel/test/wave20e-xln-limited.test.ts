import { mana, parseCard, type AbilityInput, type Card, type Color } from '@mtg/dsl';
import {
  characteristicsOf,
  controllerOf,
  counterCount,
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
import { FOREST, ISLAND, MOUNTAIN, PLAINS, SWAMP, creature, instant } from './cards';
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
  readonly life?: readonly [number, number];
  readonly players: readonly [SeatInput, SeatInput];
}): ReduceResult {
  const [p0, p1] = input.players;
  const battlefield: ScenarioPermanent[] = [
    ...(p0.battlefield ?? []).map((card) => ({ card, controller: 0 as const, summoningSick: false })),
    ...(p1.battlefield ?? []).map((card) => ({ card, controller: 1 as const, summoningSick: false })),
  ];
  return scenario({
    ...(input.active !== undefined ? { active: input.active } : {}),
    ...(input.step !== undefined ? { step: input.step } : {}),
    ...(input.seed !== undefined ? { seed: input.seed } : {}),
    ...(input.life !== undefined ? { life: input.life } : {}),
    battlefield,
    hands: [p0.hand ?? [], p1.hand ?? []],
    libraries: [
      p0.library ?? [PLAINS, PLAINS, PLAINS, PLAINS, PLAINS],
      p1.library ?? [ISLAND, ISLAND, ISLAND, ISLAND, ISLAND],
    ],
    graveyards: [p0.graveyard ?? [], p1.graveyard ?? []],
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
                (t) => t !== null && typeof t === 'object' && 'oid' in t && t.oid === preferredTargetOid,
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
  const { id, collectorNumber } = nextCardId('xln-ench');
  return parseCard({
    kind: 'enchantment',
    id,
    name,
    rarity: 'rare',
    set: { code: 'XLN', collectorNumber },
    manaCost: mana(cost),
    colors,
    abilities: [...abilities],
  });
}

describe('wave 20e XLN Limited CR mechanics', () => {
  it('enforces creaturesEnterTapped for opponents (Kinjalli Sunwing)', () => {
    const sunwing = creature('Sunwing', 2, 3, {
      cost: { generic: 2, W: 1 },
      keywords: ['flying'],
      abilities: [{ kind: 'staticPlayerRule', players: 'eachOpponent', rule: 'creaturesEnterTapped' }],
    });
    const bear = creature('Grizzly Bear', 2, 2, { cost: { generic: 1, G: 1 } });
    let r = pos({
      active: 1,
      players: [{ battlefield: [sunwing] }, { battlefield: [FOREST, FOREST], hand: [bear] }],
    });
    r = tapLand(r, 1, 'Forest', 'G');
    r = tapLand(r, 1, 'Forest', 'G');
    r = apply(r, { type: 'castSpell', player: 1, oid: handOidOf(r.state, 1, 'Grizzly Bear'), targets: [] });
    r = resolveAll(r);
    const bearOid = oidOf(r.state, 'Grizzly Bear');
    expect(lookupObject(r.state.objects, bearOid)?.tapped).toBe(true);
  });

  it('suppresses creature ETB triggers with creaturesEnteringDontCauseTriggers (Tocatli Honor Guard)', () => {
    const guard = creature('Honor Guard', 1, 3, {
      cost: { generic: 1, W: 1 },
      abilities: [
        { kind: 'staticPlayerRule', players: 'eachPlayer', rule: 'creaturesEnteringDontCauseTriggers' },
      ],
    });
    const healer = creature('ETB Healer', 1, 1, {
      cost: { W: 1 },
      abilities: [
        {
          kind: 'triggered',
          condition: 'selfEnters',
          effects: [{ kind: 'gainLife', amount: 3, target: { kind: 'noTarget' } }],
        },
      ],
    });
    let r = pos({
      active: 0,
      players: [{ battlefield: [guard, PLAINS], hand: [healer] }, {}],
    });
    r = tapLand(r, 0, 'Plains', 'W');
    r = apply(r, { type: 'castSpell', player: 0, oid: handOidOf(r.state, 0, 'ETB Healer'), targets: [] });
    r = resolveAll(r);
    expect(r.state.players[0].life).toBe(20);
  });

  it('assigns combat damage equal to toughness with assignCombatDamageEqualToToughness (Belligerent Brontodon)', () => {
    const brontodon = creature('Brontodon', 4, 6, {
      cost: { generic: 5, G: 1, W: 1 },
      subtypes: ['Dinosaur'],
      abilities: [
        { kind: 'staticPlayerRule', players: 'controller', rule: 'assignCombatDamageEqualToToughness' },
      ],
    });
    const wall = creature('Tough Turtle', 1, 5, { cost: { generic: 2, G: 1 } });
    let r = pos({
      active: 0,
      step: 'declareAttackers',
      players: [{ battlefield: [brontodon, wall] }, {}],
    });
    const turtleOid = oidOf(r.state, 'Tough Turtle');
    r = apply(r, {
      type: 'declareAttackers',
      player: 0,
      attackers: [{ oid: turtleOid, defender: 1 }],
    });
    while (r.state.turn.step !== 'postcombatMain' && r.state.result === null) {
      const dec = pendingDecision(r.state);
      if (dec) {
        const passOpt =
          dec.options.find((o) => o.type === 'declareBlockers' && o.blocks.length === 0) ?? dec.options[0]!;
        r = apply(r, passOpt);
      } else if (r.state.turn.priority !== null) {
        r = apply(r, { type: 'passPriority', player: r.state.turn.priority });
      } else {
        break;
      }
    }
    expect(r.state.players[1].life).toBe(15);
  });

  it('taxes opponent spells targeting a protected subtype (Kopala, Warden of Waves)', () => {
    const kopala = creature('Kopala', 2, 2, {
      cost: { generic: 1, U: 2 },
      subtypes: ['Merfolk', 'Wizard'],
      abilities: [
        {
          kind: 'staticPlayerRule',
          players: 'eachOpponent',
          rule: 'opponentsSpellsTargetingSubtypeCostMore',
          subtype: 'Merfolk',
          costIncrease: 2,
        },
      ],
    });
    const bolt = instant('Shock', [{ kind: 'dealDamage', amount: 2, target: { kind: 'anyTarget' } }], {
      R: 1,
    });
    const r1 = pos({
      active: 1,
      players: [{ battlefield: [kopala] }, { battlefield: [MOUNTAIN], hand: [bolt] }],
    });
    const kopalaOid = oidOf(r1.state, 'Kopala');
    const castActions = legalActions(r1.state).filter((a) => a.type === 'castSpell');
    const targetingKopala = castActions.filter((a) =>
      a.targets.some((t) => t !== null && t.kind === 'permanent' && t.oid === kopalaOid),
    );
    expect(targetingKopala).toHaveLength(0);
  });

  it('doubles damage from sources you control (Angrath Marauders)', () => {
    const marauders = creature('Marauders', 4, 4, {
      cost: { generic: 5, R: 2 },
      abilities: [
        {
          kind: 'static',
          scope: 'self',
          subtype: null,
          modification: { kind: 'doubleDamage', sourceController: 'you' },
        },
      ],
    });
    const bolt = instant(
      'Lightning Strike',
      [{ kind: 'dealDamage', amount: 3, target: { kind: 'anyTarget' } }],
      { generic: 1, R: 1 },
    );
    let r = pos({
      active: 0,
      players: [{ battlefield: [marauders, MOUNTAIN, MOUNTAIN], hand: [bolt] }, {}],
    });
    r = tapLand(r, 0, 'Mountain', 'R');
    r = tapLand(r, 0, 'Mountain', 'R');
    r = apply(r, {
      type: 'castSpell',
      player: 0,
      oid: handOidOf(r.state, 0, 'Lightning Strike'),
      targets: [{ kind: 'player', player: 1 }],
    });
    r = resolveAll(r);
    expect(r.state.players[1].life).toBe(14);
  });

  it('creates X Treasure tokens on Spell Swindle equal to countered spell mana value', () => {
    const swindle = instant(
      'Spell Swindle',
      [{ kind: 'counterSpell', createTreasuresEqualToManaValue: true }],
      { generic: 3, U: 2 },
    );
    const bigCreature = creature('Colossal Dreadmaw', 6, 6, {
      cost: { generic: 4, G: 2 },
      subtypes: ['Dinosaur'],
    });
    let r = pos({
      active: 1,
      players: [
        { battlefield: [ISLAND, ISLAND, ISLAND, ISLAND, ISLAND], hand: [swindle] },
        { battlefield: [FOREST, FOREST, FOREST, FOREST, FOREST, FOREST], hand: [bigCreature] },
      ],
    });
    for (let i = 0; i < 6; i += 1) r = tapLand(r, 1, 'Forest', 'G');
    const dreadmawOid = handOidOf(r.state, 1, 'Colossal Dreadmaw');
    r = apply(r, { type: 'castSpell', player: 1, oid: dreadmawOid, targets: [] });
    r = apply(r, { type: 'passPriority', player: 1 });
    for (let i = 0; i < 5; i += 1) r = tapLand(r, 0, 'Island', 'U');
    r = apply(r, {
      type: 'castSpell',
      player: 0,
      oid: handOidOf(r.state, 0, 'Spell Swindle'),
      targets: [{ kind: 'spell', oid: dreadmawOid }],
    });
    r = resolveAll(r);
    const treasures = r.state.battlefield.filter((oid) => {
      const obj = lookupObject(r.state.objects, oid);
      return obj?.token === true && obj.controller === 0 && obj.card.subtypes.includes('Treasure');
    });
    expect(treasures).toHaveLength(6);
  });

  it('exchanges life totals on upkeep trigger (Axis of Mortality)', () => {
    const axis = enchantment(
      'Axis of Mortality',
      { generic: 4, W: 2 },
      ['W'],
      [
        {
          kind: 'triggered',
          condition: 'beginningOfYourUpkeep',
          optional: true,
          effects: [
            {
              kind: 'exchangeLifeTotals',
              target: { kind: 'targetPlayer', count: 2, minimum: 2 },
            },
          ],
        },
      ],
    );
    // Start in player 1's end step and pass into player 0's upkeep so Axis triggers.
    let r = pos({
      active: 1,
      step: 'end',
      life: [7, 19],
      players: [{ battlefield: [axis] }, {}],
    });
    while (!(r.state.turn.active === 0 && r.state.turn.step === 'precombatMain') && r.state.result === null) {
      if (r.state.stack.length > 0 || r.state.turn.awaiting !== null) {
        r = resolveAll(r);
      } else if (r.state.turn.priority !== null) {
        r = apply(r, { type: 'passPriority', player: r.state.turn.priority });
      } else {
        break;
      }
    }
    expect(r.state.players[0].life).toBe(19);
    expect(r.state.players[1].life).toBe(7);
  });

  it('exiles attacking creatures and searches tapped basic lands (Settle the Wreckage)', () => {
    const settle = instant(
      'Settle the Wreckage',
      [{ kind: 'exileAttackingCreaturesSearchBasicLands', target: { kind: 'targetPlayer' } }],
      { generic: 2, W: 2 },
    );
    const att1 = creature('Attacker One', 2, 2, { cost: { generic: 1, R: 1 } });
    const att2 = creature('Attacker Two', 3, 2, { cost: { generic: 2, R: 1 } });
    let r = pos({
      active: 1,
      step: 'declareAttackers',
      players: [
        { battlefield: [PLAINS, PLAINS, PLAINS, PLAINS], hand: [settle] },
        { battlefield: [att1, att2], library: [MOUNTAIN, MOUNTAIN, ISLAND, MOUNTAIN] },
      ],
    });
    const o1 = oidOf(r.state, 'Attacker One');
    const o2 = oidOf(r.state, 'Attacker Two');
    r = apply(r, {
      type: 'declareAttackers',
      player: 1,
      attackers: [
        { oid: o1, defender: 0 },
        { oid: o2, defender: 0 },
      ],
    });
    r = apply(r, { type: 'passPriority', player: 1 });
    for (let i = 0; i < 4; i += 1) r = tapLand(r, 0, 'Plains', 'W');
    r = apply(r, {
      type: 'castSpell',
      player: 0,
      oid: handOidOf(r.state, 0, 'Settle the Wreckage'),
      targets: [{ kind: 'player', player: 1 }],
    });
    r = resolveAll(r);
    expect(lookupObject(r.state.objects, o1)?.zone).toBe('exile');
    expect(lookupObject(r.state.objects, o2)?.zone).toBe('exile');
    const p1Lands = r.state.battlefield.filter((oid) => {
      const obj = lookupObject(r.state.objects, oid);
      return obj?.controller === 1 && obj.card.kind === 'land' && obj.tapped;
    });
    expect(p1Lands).toHaveLength(2);
  });

  it('blinks a Pirate and draws a card (Siren Ruse)', () => {
    const ruse = instant(
      "Siren's Ruse",
      [
        {
          kind: 'blinkCreatureDrawIfSubtype',
          subtype: 'Pirate',
          target: { kind: 'targetCreatureYouControl' },
        },
      ],
      { generic: 1, U: 1 },
    );
    const pirate = creature('Corsair', 2, 2, {
      cost: { generic: 1, U: 1 },
      subtypes: ['Human', 'Pirate'],
    });
    let r = pos({
      active: 0,
      players: [{ battlefield: [ISLAND, ISLAND, pirate], hand: [ruse], library: [PLAINS, ISLAND] }, {}],
    });
    r = tapLand(r, 0, 'Island', 'U');
    r = tapLand(r, 0, 'Island', 'U');
    const pirateOid = oidOf(r.state, 'Corsair');
    r = apply(r, {
      type: 'castSpell',
      player: 0,
      oid: handOidOf(r.state, 0, "Siren's Ruse"),
      targets: [{ kind: 'permanent', oid: pirateOid }],
    });
    r = resolveAll(r);
    expect(lookupObject(r.state.objects, pirateOid)?.zone).toBe('battlefield');
    expect(r.state.players[0].hand).toHaveLength(1);
  });

  it('gains twice X life and puts spell on bottom of library (Sanguine Sacrament)', () => {
    const sacrament = instant(
      'Sanguine Sacrament',
      [
        { kind: 'gainLife', amount: { kind: 'twiceChosenX' }, target: { kind: 'noTarget' } },
        { kind: 'putThisSpellOnBottomOfLibrary' },
      ],
      { W: 2, hasX: true },
    );
    let r = pos({
      active: 0,
      players: [
        { battlefield: [PLAINS, PLAINS, PLAINS, PLAINS, PLAINS], hand: [sacrament], library: [FOREST] },
        {},
      ],
    });
    for (let i = 0; i < 5; i += 1) r = tapLand(r, 0, 'Plains', 'W');
    const sacOid = handOidOf(r.state, 0, 'Sanguine Sacrament');
    r = apply(r, { type: 'castSpell', player: 0, oid: sacOid, targets: [null, null], x: 3 });
    r = resolveAll(r);
    expect(r.state.players[0].life).toBe(26);
    expect(lookupObject(r.state.objects, sacOid)?.zone).toBe('library');
    expect(r.state.players[0].library.at(-1)).toBe(sacOid);
  });

  it('exiles target with Hostage Taker and allows casting from exile using any mana type', () => {
    const hostageTaker = creature('Hostage Taker', 2, 3, {
      cost: { generic: 2, U: 1, B: 1 },
      subtypes: ['Human', 'Pirate'],
      abilities: [
        {
          kind: 'triggered',
          condition: 'selfEnters',
          effects: [
            {
              kind: 'exileUntilSourceLeavesMayCastAnyMana',
              target: {
                kind: 'targetPermanent',
                excludeSource: true,
                filter: { cardTypes: ['artifact', 'creature'] },
              },
            },
          ],
        },
      ],
    });
    const oppBear = creature('Opp Green Bear', 2, 2, { cost: { G: 2 } });
    let r = pos({
      active: 0,
      players: [
        { battlefield: [ISLAND, ISLAND, SWAMP, SWAMP, ISLAND, SWAMP], hand: [hostageTaker] },
        { battlefield: [oppBear] },
      ],
    });
    const bearOid = oidOf(r.state, 'Opp Green Bear');
    r = tapLand(r, 0, 'Island', 'U');
    r = tapLand(r, 0, 'Island', 'U');
    r = tapLand(r, 0, 'Swamp', 'B');
    r = tapLand(r, 0, 'Swamp', 'B');
    r = apply(r, { type: 'castSpell', player: 0, oid: handOidOf(r.state, 0, 'Hostage Taker'), targets: [] });
    r = resolveAll(r, bearOid);
    expect(lookupObject(r.state.objects, bearOid)?.zone).toBe('exile');
    expect(lookupObject(r.state.objects, bearOid)?.exilePlayPermission?.anyManaType).toBe(true);

    // Cast the {G}{G} Opp Green Bear from exile using {U}{B} (mana of any type).
    r = tapLand(r, 0, 'Island', 'U');
    r = tapLand(r, 0, 'Swamp', 'B');
    r = apply(r, { type: 'castSpell', player: 0, oid: bearOid, targets: [] });
    r = resolveAll(r);
    expect(lookupObject(r.state.objects, bearOid)?.zone).toBe('battlefield');
    expect(controllerOf(r.state, bearOid)).toBe(0);
  });

  it('animates a land with X +1/+1 counters indefinitely (Waker of the Wilds)', () => {
    const waker = creature('Waker of the Wilds', 3, 3, {
      cost: { generic: 2, G: 2 },
      subtypes: ['Merfolk', 'Shaman'],
      abilities: [
        {
          kind: 'activated',
          cost: {
            mana: { generic: 0, W: 0, U: 0, B: 0, R: 0, G: 2, hasX: true },
            tapSelf: false,
            sacrificeSelf: false,
          },
          effects: [
            {
              kind: 'putXCountersAndAnimateLand',
              subtype: 'Elemental',
              basePower: 0,
              baseToughness: 0,
              keyword: 'haste',
              target: { kind: 'targetPermanentYouControl', filter: { cardTypes: ['land'] } },
            },
          ],
        },
      ],
    });
    let r = pos({
      active: 0,
      players: [{ battlefield: [waker, FOREST, FOREST, FOREST, FOREST, ISLAND] }, {}],
    });
    const islandOid = oidOf(r.state, 'Island');
    for (let i = 0; i < 4; i += 1) r = tapLand(r, 0, 'Forest', 'G');
    r = apply(r, {
      type: 'activateAbility',
      player: 0,
      oid: oidOf(r.state, 'Waker of the Wilds'),
      abilityIndex: 0,
      targets: [{ kind: 'permanent', oid: islandOid }],
      sacrifices: [],
      x: 2,
    });
    r = resolveAll(r);
    expect(counterCount(lookupObject(r.state.objects, islandOid)!.counters, 'plusOnePlusOne')).toBe(2);
    expect(characteristicsOf(r.state, islandOid).cardTypes).toContain('creature');
    expect(characteristicsOf(r.state, islandOid).cardTypes).toContain('land');
    expect(powerOf(r.state, islandOid)).toBe(2);
    expect(toughnessOf(r.state, islandOid)).toBe(2);
  });

  it('transforms an Enchantment DFC into a Land in place (Legion Landing // Adanto)', () => {
    const landing = parseCard({
      kind: 'enchantment',
      id: 'xln-landing-1',
      name: "Legion's Landing",
      rarity: 'rare',
      set: { code: 'XLN', collectorNumber: 22 },
      supertypes: ['legendary'],
      manaCost: mana({ W: 1 }),
      colors: ['W'],
      abilities: [
        {
          kind: 'triggered',
          condition: 'structured',
          event: { kind: 'attackersDeclared', controller: 'you', minAttackers: 3 },
          effects: [{ kind: 'transformSelf', printedSourceReference: 'cardName' }],
        },
      ],
      backFace: {
        kind: 'land',
        name: 'Adanto, the First Fort',
        supertypes: ['legendary'],
        producesMana: ['W'],
        printedTransformsFrom: true,
        abilities: [],
      },
    });
    const c1 = creature('Vamp 1', 1, 1, { cost: { W: 1 } });
    const c2 = creature('Vamp 2', 1, 1, { cost: { W: 1 } });
    const c3 = creature('Vamp 3', 1, 1, { cost: { W: 1 } });
    let r = pos({
      active: 0,
      step: 'declareAttackers',
      players: [{ battlefield: [landing, c1, c2, c3] }, {}],
    });
    const landingOid = oidOf(r.state, "Legion's Landing");
    r = apply(r, {
      type: 'declareAttackers',
      player: 0,
      attackers: [
        { oid: oidOf(r.state, 'Vamp 1'), defender: 1 },
        { oid: oidOf(r.state, 'Vamp 2'), defender: 1 },
        { oid: oidOf(r.state, 'Vamp 3'), defender: 1 },
      ],
    });
    r = resolveAll(r);
    const transformed = lookupObject(r.state.objects, landingOid)!;
    expect(transformed.faceCard?.name).toBe('Adanto, the First Fort');
    expect(transformed.faceCard?.kind).toBe('land');
  });

  it('transforms Treasure Map at 3 landmark counters and creates 3 Treasures', () => {
    const map = parseCard({
      kind: 'artifact',
      id: 'xln-tmap-1',
      name: 'Treasure Map',
      rarity: 'rare',
      set: { code: 'XLN', collectorNumber: 250 },
      manaCost: mana({ generic: 2 }),
      colors: [],
      abilities: [
        {
          kind: 'activated',
          cost: { mana: mana({ generic: 1 }), tapSelf: true, sacrificeSelf: false },
          effects: [
            {
              kind: 'putCounterThenTransformIfAtLeast',
              counter: 'landmark',
              threshold: 3,
              scryCount: 1,
              treasureCount: 3,
            },
          ],
        },
      ],
      backFace: {
        kind: 'land',
        name: 'Treasure Cove',
        producesMana: ['C'],
        printedTransformsFrom: true,
        abilities: [],
      },
    });
    const seeded = scenario({
      active: 0,
      battlefield: [
        { card: map, controller: 0 },
        { card: ISLAND, controller: 0 },
        { card: ISLAND, controller: 0 },
        { card: ISLAND, controller: 0 },
      ],
      hands: [[], []],
      libraries: [
        [PLAINS, ISLAND, FOREST, PLAINS, ISLAND, PLAINS, ISLAND],
        [ISLAND, ISLAND, ISLAND, ISLAND, ISLAND, ISLAND, ISLAND],
      ],
      graveyards: [[], []],
    });
    const mapOid = oidOf(seeded.state, 'Treasure Map');
    let r = seeded;
    // Activate Treasure Map 3 times across 3 turns until it hits 3 landmark counters and transforms.
    for (let activation = 0; activation < 3; activation += 1) {
      while (
        !(r.state.turn.active === 0 && r.state.turn.step === 'precombatMain') &&
        r.state.result === null
      ) {
        const dec = pendingDecision(r.state);
        if (dec && r.state.turn.awaiting !== null) {
          r = apply(r, dec.options[0]!);
        } else if (r.state.turn.priority !== null) {
          r = apply(r, { type: 'passPriority', player: r.state.turn.priority });
        } else {
          break;
        }
      }
      r = tapLand(r, 0, 'Island', 'U');
      r = apply(r, {
        type: 'activateAbility',
        player: 0,
        oid: mapOid,
        abilityIndex: 0,
        targets: [null],
        sacrifices: [],
      });
      r = resolveAll(r);
      if (activation < 2) {
        // Advance past player 0's precombatMain so the next loop waits for player 0's next turn.
        while (r.state.turn.active === 0 && r.state.result === null) {
          const dec = pendingDecision(r.state);
          if (dec && r.state.turn.awaiting !== null) {
            r = apply(r, dec.options[0]!);
          } else if (r.state.turn.priority !== null) {
            r = apply(r, { type: 'passPriority', player: r.state.turn.priority });
          } else {
            break;
          }
        }
      }
    }
    const transformed = lookupObject(r.state.objects, mapOid)!;
    expect(transformed.faceCard?.name).toBe('Treasure Cove');
    expect(counterCount(transformed.counters, 'landmark')).toBe(0);
    const treasures = r.state.battlefield.filter((oid) => {
      const obj = lookupObject(r.state.objects, oid);
      return obj?.token === true && obj.card.subtypes.includes('Treasure');
    });
    expect(treasures).toHaveLength(3);
  });

  it('returns dying creature to owners hand with Verdant Rebirth', () => {
    const rebirth = instant(
      'Verdant Rebirth',
      [
        {
          kind: 'watchCreatureDiesThisTurn',
          target: { kind: 'targetCreature' },
          delayedEffect: { kind: 'returnToOwnersHand' },
        },
        { kind: 'drawCards', count: 1, target: { kind: 'noTarget' } },
      ],
      { generic: 1, G: 1 },
    );
    const doom = instant('Murder', [{ kind: 'destroyPermanent', target: { kind: 'targetCreature' } }], {
      generic: 1,
      B: 2,
    });
    const bear = creature('Forest Bear', 2, 2, { cost: { generic: 1, G: 1 } });
    let r = pos({
      active: 0,
      players: [
        {
          battlefield: [bear, FOREST, FOREST, SWAMP, SWAMP, SWAMP],
          hand: [rebirth, doom],
          library: [PLAINS],
        },
        {},
      ],
    });
    const bearOid = oidOf(r.state, 'Forest Bear');
    r = tapLand(r, 0, 'Forest', 'G');
    r = tapLand(r, 0, 'Forest', 'G');
    r = apply(r, {
      type: 'castSpell',
      player: 0,
      oid: handOidOf(r.state, 0, 'Verdant Rebirth'),
      targets: [{ kind: 'permanent', oid: bearOid }, null],
    });
    r = resolveAll(r);
    r = tapLand(r, 0, 'Swamp', 'B');
    r = tapLand(r, 0, 'Swamp', 'B');
    r = tapLand(r, 0, 'Swamp', 'B');
    r = apply(r, {
      type: 'castSpell',
      player: 0,
      oid: handOidOf(r.state, 0, 'Murder'),
      targets: [{ kind: 'permanent', oid: bearOid }],
    });
    r = resolveAll(r);
    expect(lookupObject(r.state.objects, bearOid)?.zone).toBe('hand');
  });
});
