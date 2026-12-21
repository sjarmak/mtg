import { mana, parseCard, type AbilityInput, type Card, type Color } from '@mtg/dsl';
import {
  controllerOf,
  counterCount,
  createGame,
  hasKeyword,
  legalActions,
  lookupObject,
  pendingDecision,
  powerOf,
  reduce,
  scenario,
  toughnessOf,
  type DeckList,
  type ManaColor,
  type ReduceResult,
  type ScenarioPermanent,
  type Step,
} from '@mtg/kernel';
import { describe, expect, it } from 'vitest';
import { FOREST, ISLAND, MOUNTAIN, PLAINS, SWAMP, artifact, creature, instant, sorcery } from './cards';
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
  const { id, collectorNumber } = nextCardId('ori-ench');
  return parseCard({
    kind: 'enchantment',
    id,
    name,
    rarity: 'rare',
    set: { code: 'ORI', collectorNumber },
    manaCost: mana(cost),
    colors,
    abilities: [...abilities],
  });
}

function stepTo(start: ReduceResult, targetStep: Step, targetActive?: 0 | 1): ReduceResult {
  let current = start;
  for (let i = 0; i < 120 && current.state.result === null; i += 1) {
    if (
      current.state.turn.step === targetStep &&
      (targetActive === undefined || current.state.turn.active === targetActive)
    ) {
      return current;
    }
    if (current.state.turn.awaiting !== null) {
      const dec = pendingDecision(current.state);
      if (dec && dec.options.length > 0) {
        current = apply(current, dec.options[0]!);
        continue;
      }
    }
    const acts = legalActions(current.state);
    const pass =
      acts.find((a) => a.type === 'passPriority') ??
      acts.find((a) => a.type === 'declareAttackers' && a.attackers.length === 0) ??
      acts.find((a) => a.type === 'declareBlockers' && a.blocks.length === 0) ??
      acts[0];
    if (pass === undefined) break;
    current = apply(current, pass);
  }
  return current;
}

describe('wave 20i ORI Limited kernel mechanics', () => {
  it('Spell mastery makes Exquisite Firecraft uncounterable when 2+ instants/sorceries are in graveyard', () => {
    const firecraft = parseCard({
      kind: 'sorcery',
      id: 'ori-firecraft',
      name: 'Exquisite Firecraft',
      rarity: 'rare',
      set: { code: 'ORI', collectorNumber: 143 },
      manaCost: mana({ generic: 1, R: 2 }),
      colors: ['R'],
      cannotBeCounteredIf: { condition: { kind: 'spellMastery' }, abilityWord: 'Spell mastery' },
      effects: [{ kind: 'dealDamage', amount: 4, target: { kind: 'anyTarget' } }],
    });
    const counter = instant('Counterspell', [{ kind: 'counterSpell' }], { U: 2 });
    const shock1 = instant('Shock A', [{ kind: 'dealDamage', amount: 2, target: { kind: 'anyTarget' } }], {
      R: 1,
    });
    const shock2 = sorcery(
      'Lava Spike A',
      [{ kind: 'dealDamage', amount: 3, target: { kind: 'targetPlayer' } }],
      {
        R: 1,
      },
    );

    let r = pos({
      active: 0,
      step: 'precombatMain',
      players: [
        {
          battlefield: [MOUNTAIN, MOUNTAIN, MOUNTAIN],
          hand: [firecraft],
          graveyard: [shock1, shock2],
        },
        {
          battlefield: [ISLAND, ISLAND],
          hand: [counter],
        },
      ],
    });
    r = tapLand(tapLand(tapLand(r, 0, 'Mountain', 'R'), 0, 'Mountain', 'R'), 0, 'Mountain', 'R');
    const fcOid = handOidOf(r.state, 0, 'Exquisite Firecraft');
    r = apply(r, { type: 'castSpell', player: 0, oid: fcOid, targets: [{ kind: 'player', player: 1 }] });
    r = apply(r, { type: 'passPriority', player: 0 });
    r = tapLand(tapLand(r, 1, 'Island', 'U'), 1, 'Island', 'U');
    const csOid = handOidOf(r.state, 1, 'Counterspell');
    r = apply(r, { type: 'castSpell', player: 1, oid: csOid, targets: [{ kind: 'spell', oid: fcOid }] });
    r = resolveAll(r);
    expect(r.state.players[1].life).toBe(16);
  });

  it('Tainted Remedy turns opponent life gain into life loss', () => {
    const remedy = enchantment(
      'Tainted Remedy',
      { generic: 2, B: 1 },
      ['B'],
      [{ kind: 'staticGameRule', rule: 'opponentLifeGainBecomesLifeLoss' }],
    );
    const heal = instant('Healing Salve', [{ kind: 'gainLife', amount: 3, target: { kind: 'noTarget' } }], {
      W: 1,
    });
    let r = pos({
      active: 1,
      step: 'precombatMain',
      players: [{ battlefield: [remedy] }, { battlefield: [PLAINS], hand: [heal] }],
    });
    r = tapLand(r, 1, 'Plains', 'W');
    r = apply(r, {
      type: 'castSpell',
      player: 1,
      oid: handOidOf(r.state, 1, 'Healing Salve'),
      targets: [null],
    });
    r = resolveAll(r);
    expect(r.state.players[1].life).toBe(17);
  });

  it('Hallowed Moonlight exiles uncast creatures entering this turn instead of letting them enter', () => {
    const moonlight = instant(
      'Hallowed Moonlight',
      [
        { kind: 'exileUncastEnteringCreaturesUntilEndOfTurn' },
        { kind: 'drawCards', count: 1, target: { kind: 'noTarget' } },
      ],
      { generic: 1, W: 1 },
    );
    const reanimate = sorcery(
      'Zombify',
      [
        {
          kind: 'returnFromGraveyard',
          target: { kind: 'targetCardInYourGraveyard', filter: { cardTypes: ['creature'] } },
        },
      ],
      { generic: 3, B: 1 },
    );
    const bear = creature('Grizzly Bears', 2, 2, { cost: { generic: 1, G: 1 } });
    let r = pos({
      active: 1,
      step: 'precombatMain',
      players: [
        { battlefield: [PLAINS, PLAINS], hand: [moonlight], library: [PLAINS, PLAINS] },
        { battlefield: [SWAMP, SWAMP, SWAMP, SWAMP], hand: [reanimate], graveyard: [bear] },
      ],
    });
    r = tapLand(
      tapLand(tapLand(tapLand(r, 1, 'Swamp', 'B'), 1, 'Swamp', 'B'), 1, 'Swamp', 'B'),
      1,
      'Swamp',
      'B',
    );
    const bearOid = r.state.players[1].graveyard[0]!;
    r = apply(r, {
      type: 'castSpell',
      player: 1,
      oid: handOidOf(r.state, 1, 'Zombify'),
      targets: [{ kind: 'card', oid: bearOid }],
    });
    r = apply(r, { type: 'passPriority', player: 1 });
    r = tapLand(tapLand(r, 0, 'Plains', 'W'), 0, 'Plains', 'W');
    r = apply(r, {
      type: 'castSpell',
      player: 0,
      oid: handOidOf(r.state, 0, 'Hallowed Moonlight'),
      targets: [null, null],
    });
    r = resolveAll(r);
    expect(lookupObject(r.state.objects, bearOid)?.zone).toBe('exile');
    expect(r.state.players[0].hand).toHaveLength(1);
  });

  it('Starfield of Nyx animates other non-Aura enchantments when controlling 5+ enchantments', () => {
    const starfield = enchantment(
      'Starfield of Nyx',
      { generic: 4, W: 1 },
      ['W'],
      [
        {
          kind: 'static',
          scope: 'self',
          subtype: null,
          modification: { kind: 'animateOtherNonAuraEnchantments' },
        },
      ],
    );
    const ench1 = enchantment('E1', { generic: 2, W: 1 }, ['W'], []);
    const ench2 = enchantment('E2', { generic: 1, W: 1 }, ['W'], []);
    const ench3 = enchantment('E3', { W: 1 }, ['W'], []);
    const ench4 = enchantment('E4', { generic: 3, W: 1 }, ['W'], []);

    const r = pos({
      active: 0,
      step: 'precombatMain',
      players: [{ battlefield: [starfield, ench1, ench2, ench3, ench4] }, {}],
    });
    const e1Oid = oidOf(r.state, 'E1');
    const e4Oid = oidOf(r.state, 'E4');
    expect(powerOf(r.state, e1Oid)).toBe(3);
    expect(toughnessOf(r.state, e1Oid)).toBe(3);
    expect(powerOf(r.state, e4Oid)).toBe(4);
    expect(toughnessOf(r.state, e4Oid)).toBe(4);
  });

  it('Embermaw Hellion adds +1 damage to other red sources you control & Orbs of Warding prevents creature damage', () => {
    const hellion = creature('Embermaw Hellion', 4, 5, {
      cost: { generic: 3, R: 2 },
      abilities: [
        {
          kind: 'static',
          scope: 'self',
          subtype: null,
          modification: { kind: 'addDamageFromControlledSources', amount: 1, color: 'R', excludeSelf: true },
        },
      ],
    });
    const orbs = artifact('Orbs of Warding', { generic: 5 }, [
      {
        kind: 'static',
        scope: 'self',
        subtype: null,
        modification: { kind: 'preventDamageToYouFromCreatures', amount: 1 },
      },
    ]);
    const shock = instant('Shock', [{ kind: 'dealDamage', amount: 2, target: { kind: 'anyTarget' } }], {
      R: 1,
    });
    const pinger = creature('Red Pinger', 1, 1, {
      cost: { R: 1 },
      abilities: [
        {
          kind: 'activated',
          cost: { mana: mana({}), tapSelf: true, sacrificeSelf: false },
          effects: [{ kind: 'dealDamage', amount: 2, target: { kind: 'anyTarget' } }],
        },
      ],
    });
    let r = pos({
      active: 0,
      step: 'precombatMain',
      players: [{ battlefield: [MOUNTAIN, hellion, pinger], hand: [shock] }, { battlefield: [orbs] }],
    });
    // Shock (noncreature red spell): 2 + 1 (Embermaw) = 3 damage to P1 (Orbs only prevents creature damage)
    r = tapLand(r, 0, 'Mountain', 'R');
    r = apply(r, {
      type: 'castSpell',
      player: 0,
      oid: handOidOf(r.state, 0, 'Shock'),
      targets: [{ kind: 'player', player: 1 }],
    });
    r = resolveAll(r);
    expect(r.state.players[1].life).toBe(17);

    // Red Pinger (red creature): 2 + 1 (Embermaw) - 1 (Orbs) = 2 damage to P1
    const pingAct = legalActions(r.state).find(
      (a) =>
        a.type === 'activateAbility' &&
        a.oid === oidOf(r.state, 'Red Pinger') &&
        a.targets.some((t) => t?.kind === 'player' && t.player === 1),
    );
    expect(pingAct).toBeDefined();
    r = apply(r, pingAct!);
    r = resolveAll(r);
    expect(r.state.players[1].life).toBe(15);
  });

  it('Outland Colossus cannot be blocked by more than one creature & Possessed Skaab exiles itself on death', () => {
    const colossus = creature('Outland Colossus', 6, 6, {
      cost: { generic: 3, G: 2 },
      abilities: [
        {
          kind: 'static',
          scope: 'self',
          subtype: null,
          modification: { kind: 'cantBeBlockedByMoreThanOne' },
        },
      ],
    });
    const skaab = creature('Possessed Skaab', 3, 2, {
      cost: { generic: 3, U: 1, B: 1 },
      abilities: [
        { kind: 'static', scope: 'self', subtype: null, modification: { kind: 'exileInsteadOfDying' } },
      ],
    });
    const bear = creature('Bear', 2, 2, { cost: { generic: 1, G: 1 } });

    let r = pos({
      active: 0,
      step: 'declareAttackers',
      players: [{ battlefield: [colossus] }, { battlefield: [skaab, bear] }],
    });
    const colOid = oidOf(r.state, 'Outland Colossus');
    const skaabOid = oidOf(r.state, 'Possessed Skaab');
    const bearOid = oidOf(r.state, 'Bear');
    const attackAct = legalActions(r.state).find(
      (a) => a.type === 'declareAttackers' && a.attackers.some((att) => att.oid === colOid),
    );
    expect(attackAct).toBeDefined();
    r = apply(r, attackAct!);
    r = stepTo(r, 'declareBlockers');
    const blockActions = legalActions(r.state).filter((a) => a.type === 'declareBlockers');
    // No legal block assignment can assign 2+ blockers to Outland Colossus
    expect(blockActions.some((a) => a.blocks.filter((b) => b.attacker === colOid).length > 1)).toBe(false);
    const skaabBlock = blockActions.find(
      (a) => a.blocks.length === 1 && a.blocks[0]!.blocker === skaabOid && a.blocks[0]!.attacker === colOid,
    );
    expect(skaabBlock).toBeDefined();
    r = apply(r, skaabBlock!);
    r = stepTo(r, 'postcombatMain');
    expect(lookupObject(r.state.objects, skaabOid)?.zone).toBe('exile');
    expect(lookupObject(r.state.objects, bearOid)?.zone).toBe('battlefield');
  });

  it("Alhammarret's Archive doubles extra draws beyond the first card drawn in your draw step", () => {
    const archive = artifact("Alhammarret's Archive", { generic: 5 }, [
      { kind: 'static', scope: 'self', subtype: null, modification: { kind: 'doubleLifeGain' } },
      { kind: 'staticPlayerRule', players: 'controller', rule: 'doubleExtraDraws' },
    ]);
    const divination = sorcery(
      'Divination',
      [{ kind: 'drawCards', count: 2, target: { kind: 'noTarget' } }],
      {
        generic: 2,
        U: 1,
      },
    );
    let r = pos({
      active: 0,
      step: 'precombatMain',
      players: [
        {
          battlefield: [ISLAND, ISLAND, ISLAND, archive],
          hand: [divination],
          library: [PLAINS, ISLAND, SWAMP, MOUNTAIN, FOREST, PLAINS],
        },
        {},
      ],
    });
    r = tapLand(tapLand(tapLand(r, 0, 'Island', 'U'), 0, 'Island', 'U'), 0, 'Island', 'U');
    r = apply(r, { type: 'castSpell', player: 0, oid: handOidOf(r.state, 0, 'Divination'), targets: [null] });
    r = resolveAll(r);
    expect(r.state.players[0].hand).toHaveLength(4);
  });

  it('Mage-Ring Network accumulates storage counters and adds colorless mana per removed counter', () => {
    const network = parseCard({
      kind: 'land',
      id: 'ori-mage-ring-network',
      name: 'Mage-Ring Network',
      rarity: 'uncommon',
      set: { code: 'ORI', collectorNumber: 249 },
      producesMana: ['C'],
      subtypes: [],
      abilities: [
        {
          kind: 'activated',
          cost: { mana: mana({ generic: 1 }), tapSelf: true, sacrificeSelf: false },
          effects: [{ kind: 'putCounters', counter: 'storage', count: 1, target: { kind: 'selfPermanent' } }],
        },
        {
          kind: 'activated',
          cost: { mana: mana({}), tapSelf: true, sacrificeSelf: false, removeAnyNumberCounters: 'storage' },
          effects: [{ kind: 'addManaPerRemovedCounter', produces: ['C'], counter: 'storage' }],
        },
      ],
    });
    let r = pos({
      active: 0,
      step: 'precombatMain',
      players: [
        { battlefield: [PLAINS, network], library: [PLAINS, PLAINS, PLAINS] },
        { library: [PLAINS, PLAINS] },
      ],
    });
    r = tapLand(r, 0, 'Plains', 'W');
    const netOid = oidOf(r.state, 'Mage-Ring Network');
    const addCounterAct = legalActions(r.state).find(
      (a) => a.type === 'activateAbility' && a.oid === netOid && a.abilityIndex === 0,
    );
    expect(addCounterAct).toBeDefined();
    r = apply(r, addCounterAct!);
    r = resolveAll(r);
    expect(counterCount(lookupObject(r.state.objects, netOid)!.counters, 'storage')).toBe(1);
    r = stepTo(r, 'precombatMain', 1);
    r = stepTo(r, 'precombatMain', 0);
    const removeAct = legalActions(r.state).find(
      (a) => a.type === 'activateAbility' && a.oid === netOid && a.abilityIndex === 1,
    );
    expect(removeAct).toBeDefined();
    r = apply(r, removeAct!);
    r = resolveAll(r);
    expect(counterCount(lookupObject(r.state.objects, netOid)!.counters, 'storage')).toBe(0);
    expect(r.state.players[0].pool.C).toBe(1);
  });

  it('Willbreaker steals opponent creature when targeted by your spell', () => {
    const willbreaker = creature('Willbreaker', 2, 3, {
      cost: { generic: 3, U: 2 },
      abilities: [
        {
          kind: 'triggered',
          condition: 'structured',
          event: {
            kind: 'becomesTarget',
            subject: { controller: 'opponent', filter: { cardTypes: ['creature'] } },
            byController: 'you',
          },
          effects: [
            {
              kind: 'gainControl',
              target: { kind: 'triggeringCreature' },
              duration: 'whileYouControlSource',
            },
          ],
        },
      ],
    });
    const bear = creature('Opponent Bear', 2, 2, { cost: { generic: 1, G: 1 } });
    const twiddle = instant('Tap Trick', [{ kind: 'tapPermanent', target: { kind: 'targetCreature' } }], {
      U: 1,
    });
    let r = pos({
      active: 0,
      step: 'precombatMain',
      players: [{ battlefield: [ISLAND, willbreaker], hand: [twiddle] }, { battlefield: [bear] }],
    });
    const bearOid = oidOf(r.state, 'Opponent Bear');
    r = tapLand(r, 0, 'Island', 'U');
    r = apply(r, {
      type: 'castSpell',
      player: 0,
      oid: handOidOf(r.state, 0, 'Tap Trick'),
      targets: [{ kind: 'permanent', oid: bearOid }],
    });
    r = resolveAll(r);
    expect(controllerOf(r.state, bearOid)).toBe(0);
  });

  it("Chandra's Ignition deals target creature's power to each other creature and each opponent", () => {
    const ignition = sorcery(
      "Chandra's Ignition",
      [
        {
          kind: 'targetCreatureDealsPowerDamageToEachOtherCreatureAndEachOpponent',
          target: { kind: 'targetCreatureYouControl' },
        },
      ],
      { generic: 3, R: 2 },
    );
    const giant = creature('Big Giant', 4, 4, { cost: { generic: 4, R: 1 } });
    const oppBear = creature('Opp Bear', 2, 2, { cost: { generic: 1, G: 1 } });
    let r = pos({
      active: 0,
      step: 'precombatMain',
      players: [
        { battlefield: [MOUNTAIN, MOUNTAIN, MOUNTAIN, MOUNTAIN, MOUNTAIN, giant], hand: [ignition] },
        { battlefield: [oppBear] },
      ],
    });
    const giantOid = oidOf(r.state, 'Big Giant');
    const oppBearOid = oidOf(r.state, 'Opp Bear');
    for (let i = 0; i < 5; i += 1) r = tapLand(r, 0, 'Mountain', 'R');
    r = apply(r, {
      type: 'castSpell',
      player: 0,
      oid: handOidOf(r.state, 0, "Chandra's Ignition"),
      targets: [{ kind: 'permanent', oid: giantOid }],
    });
    r = resolveAll(r);
    expect(r.state.players[1].life).toBe(16);
    expect(lookupObject(r.state.objects, oppBearOid)?.zone).toBe('graveyard');
    expect(lookupObject(r.state.objects, giantOid)?.zone).toBe('battlefield');
  });

  it('Liliana, Heretical Healer transforms into Liliana, Defiant Necromancer and creates a 2/2 Zombie token when another nontoken creature dies', () => {
    const liliana = parseCard({
      kind: 'creature',
      id: 'ori-liliana',
      name: 'Liliana, Heretical Healer',
      rarity: 'mythic',
      set: { code: 'ORI', collectorNumber: 106 },
      manaCost: mana({ generic: 1, B: 2 }),
      colors: ['B'],
      supertypes: ['legendary'],
      subtypes: ['Human', 'Cleric'],
      power: 2,
      toughness: 3,
      keywords: ['lifelink'],
      abilities: [
        {
          kind: 'triggered',
          condition: 'structured',
          event: {
            kind: 'dies',
            subject: { controller: 'you', other: true, nontoken: true, filter: { cardTypes: ['creature'] } },
          },
          effects: [
            {
              kind: 'exileAndReturnSelfTransformed',
              printedPronoun: 'her',
              ifYouDoCreateToken: {
                name: 'Zombie',
                power: 2,
                toughness: 2,
                colors: ['B'],
                subtypes: ['Zombie'],
                keywords: [],
              },
            },
          ],
        },
      ],
      backFace: {
        kind: 'planeswalker',
        name: 'Liliana, Defiant Necromancer',
        colors: ['B'],
        supertypes: ['legendary'],
        subtypes: ['Liliana'],
        startingLoyalty: 3,
        abilities: [
          {
            kind: 'activated',
            cost: { mana: mana({}), tapSelf: false, sacrificeSelf: false },
            loyaltyCost: 2,
            effects: [
              { kind: 'discardCards', count: 1, players: 'eachPlayer', target: { kind: 'noTarget' } },
            ],
          },
        ],
      },
    });
    const fodder = creature('Fodder', 1, 1, { cost: { B: 1 } });
    const bolt = instant('Shock', [{ kind: 'dealDamage', amount: 2, target: { kind: 'anyTarget' } }], {
      R: 1,
    });
    let r = pos({
      active: 0,
      step: 'precombatMain',
      players: [{ battlefield: [MOUNTAIN, liliana, fodder], hand: [bolt] }, {}],
    });
    const liliOid = oidOf(r.state, 'Liliana, Heretical Healer');
    const fodderOid = oidOf(r.state, 'Fodder');
    r = tapLand(r, 0, 'Mountain', 'R');
    r = apply(r, {
      type: 'castSpell',
      player: 0,
      oid: handOidOf(r.state, 0, 'Shock'),
      targets: [{ kind: 'permanent', oid: fodderOid }],
    });
    r = resolveAll(r);
    const liliObj = lookupObject(r.state.objects, liliOid);
    expect(liliObj?.zone).toBe('battlefield');
    expect(liliObj?.faceCard?.name).toBe('Liliana, Defiant Necromancer');
    expect(liliObj?.faceCard?.kind).toBe('planeswalker');
    expect(counterCount(liliObj!.counters, 'loyalty')).toBe(3);
    const zombies = r.state.battlefield.filter(
      (oid) => lookupObject(r.state.objects, oid)?.card.name === 'Zombie',
    );
    expect(zombies).toHaveLength(1);
  });

  it("Pyromancer's Goggles copies a red instant cast with its mana", () => {
    const goggles = parseCard({
      kind: 'artifact',
      id: 'ori-goggles',
      name: "Pyromancer's Goggles",
      rarity: 'mythic',
      set: { code: 'ORI', collectorNumber: 236 },
      manaCost: mana({ generic: 5 }),
      colors: [],
      supertypes: ['legendary'],
      subtypes: [],
      abilities: [
        {
          kind: 'activated',
          cost: { mana: mana({}), tapSelf: true, sacrificeSelf: false },
          effects: [
            {
              kind: 'addMana',
              produces: ['R'],
              amount: 1,
              spentRider: { kind: 'copySpellMatching', color: 'R', cardTypes: ['instant', 'sorcery'] },
            },
          ],
        },
      ],
    });
    const shock = instant('Shock', [{ kind: 'dealDamage', amount: 2, target: { kind: 'anyTarget' } }], {
      R: 1,
    });
    let r = pos({
      active: 0,
      step: 'precombatMain',
      players: [{ battlefield: [goggles], hand: [shock] }, {}],
    });
    const gogglesOid = oidOf(r.state, "Pyromancer's Goggles");
    r = apply(r, { type: 'activateManaAbility', player: 0, oid: gogglesOid, color: 'R' });
    r = apply(r, {
      type: 'castSpell',
      player: 0,
      oid: handOidOf(r.state, 0, 'Shock'),
      targets: [{ kind: 'player', player: 1 }],
    });
    r = resolveAll(r);
    expect(r.state.players[1].life).toBe(16);
  });

  it('runs a seeded Limited bot match exercising Wave 20I mechanics to clean termination', () => {
    const firecraft = parseCard({
      kind: 'sorcery',
      id: 'ori-bot-firecraft',
      name: 'Exquisite Firecraft',
      rarity: 'rare',
      set: { code: 'ORI', collectorNumber: 143 },
      manaCost: mana({ generic: 1, R: 2 }),
      colors: ['R'],
      cannotBeCounteredIf: { condition: { kind: 'spellMastery' }, abilityWord: 'Spell mastery' },
      effects: [{ kind: 'dealDamage', amount: 4, target: { kind: 'anyTarget' } }],
    });
    const colossus = creature('Outland Colossus', 6, 6, {
      cost: { generic: 3, G: 2 },
      abilities: [
        {
          kind: 'static',
          scope: 'self',
          subtype: null,
          modification: { kind: 'cantBeBlockedByMoreThanOne' },
        },
      ],
    });
    const hellion = creature('Embermaw Hellion', 4, 5, {
      cost: { generic: 3, R: 2 },
      abilities: [
        {
          kind: 'static',
          scope: 'self',
          subtype: null,
          modification: { kind: 'addDamageFromControlledSources', amount: 1, color: 'R', excludeSelf: true },
        },
      ],
    });
    const skaab = creature('Possessed Skaab', 3, 2, {
      cost: { generic: 3, U: 1, B: 1 },
      abilities: [
        { kind: 'static', scope: 'self', subtype: null, modification: { kind: 'exileInsteadOfDying' } },
      ],
    });
    const bear = creature('Timberpack Wolf', 2, 2, { cost: { generic: 1, G: 1 } });
    const flyer = creature('Vryn Wingmare', 2, 1, { cost: { generic: 2, W: 1 }, keywords: ['flying'] });
    const shock = instant(
      'Fiery Impulse',
      [{ kind: 'dealDamage', amount: 2, target: { kind: 'targetCreature' } }],
      {
        R: 1,
      },
    );

    const mkDeck = (name: string, specs: readonly (readonly [Card, number])[]): DeckList => {
      const cards: Card[] = [];
      let n = 1;
      for (const [card, count] of specs) {
        for (let i = 0; i < count; i += 1) {
          cards.push(
            parseCard({ ...card, id: `${name}-${String(n)}`, set: { code: 'ORI', collectorNumber: n++ } }),
          );
        }
      }
      return { name, cards };
    };

    const deckA = mkDeck('ori-gruul', [
      [MOUNTAIN, 9],
      [FOREST, 8],
      [bear, 8],
      [shock, 5],
      [firecraft, 4],
      [hellion, 3],
      [colossus, 3],
    ]);
    const deckB = mkDeck('ori-esper', [
      [PLAINS, 6],
      [ISLAND, 6],
      [SWAMP, 5],
      [flyer, 12],
      [skaab, 6],
      [bear, 5],
    ]);

    let r = createGame({ decks: [deckA, deckB], seed: 'wave20i-kernel-bot-match-1' });
    let rng = 20261219;
    const nextInt = (bound: number): number => {
      rng = (Math.imul(rng, 1664525) + 1013904223) >>> 0;
      return rng % bound;
    };
    let steps = 0;
    while (r.state.result === null && steps++ < 1500 && r.state.turn.number <= 25) {
      const dec = pendingDecision(r.state);
      const options = dec ? dec.options : legalActions(r.state);
      if (options.length === 0) break;
      const landPlay = options.find((a) => a.type === 'playLand');
      const manaTap = options.find((a) => a.type === 'activateManaAbility');
      const cast = options.find((a) => a.type === 'castSpell');
      const attack = options
        .filter((a) => a.type === 'declareAttackers')
        .sort((a, b) => b.attackers.length - a.attackers.length)[0];
      const pass = options.find((a) => a.type === 'passPriority');
      const chosen =
        landPlay ??
        cast ??
        attack ??
        (nextInt(3) === 0 ? manaTap : undefined) ??
        pass ??
        options[nextInt(options.length)]!;
      r = reduce(r.state, chosen);
    }
    expect(steps).toBeGreaterThan(20);
    expect(r.state.turn.number).toBeGreaterThan(1);
    const sampleOid = r.state.battlefield[0];
    if (sampleOid !== undefined) {
      expect(typeof hasKeyword(r.state, sampleOid, 'flying')).toBe('boolean');
    }
  });
});
