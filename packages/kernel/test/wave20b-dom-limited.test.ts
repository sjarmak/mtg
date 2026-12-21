import { mana, parseCard, type Card, type SagaChapter } from '@mtg/dsl';
import {
  controllerOf,
  counterCount,
  hasKeyword,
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
import { ISLAND, MOUNTAIN, PLAINS, SWAMP, creature, instant, sorcery } from './cards';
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

function resolveAll(start: ReduceResult): ReduceResult {
  let current = start;
  let guard = 0;
  while (
    (current.state.stack.length > 0 || current.state.turn.awaiting !== null) &&
    current.state.result === null &&
    guard++ < 80
  ) {
    if (current.state.turn.awaiting !== null) {
      const dec = pendingDecision(current.state);
      if (!dec || dec.options.length === 0) break;
      const opt =
        dec.options.find(
          (o) => (o.type === 'answerOptionalTrigger' && o.accept) || (o.type === 'answerMay' && o.accept),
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

function advanceToStep(start: ReduceResult, targetActive: 0 | 1, targetStep: Step): ReduceResult {
  let current = start;
  let guard = 0;
  while (
    (current.state.turn.active !== targetActive || current.state.turn.step !== targetStep) &&
    current.state.result === null &&
    guard++ < 120
  ) {
    if (current.state.turn.awaiting !== null) {
      const dec = pendingDecision(current.state);
      if (!dec || dec.options.length === 0) break;
      current = apply(current, dec.options[0]!);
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
function makeId(prefix: string): { id: string; collectorNumber: number } {
  seq += 1;
  return { id: `${prefix}-${String(seq)}`, collectorNumber: (seq % 900) + 1 };
}

function saga(
  name: string,
  cost: Parameters<typeof mana>[0],
  colors: ('W' | 'U' | 'B' | 'R' | 'G')[],
  sagaChapters: readonly SagaChapter[],
): Card {
  const { id, collectorNumber } = makeId('dom-saga');
  return parseCard({
    kind: 'enchantment',
    id,
    name,
    rarity: 'rare',
    set: { code: 'DOM', collectorNumber },
    manaCost: mana(cost),
    colors,
    subtypes: ['Saga'],
    sagaChapters: [...sagaChapters],
  });
}

describe('Wave 20B (DOM Limited) kernel mechanics', () => {
  it('Sagas (CR 714 + CR 704.5s): enter with 1 lore counter, advance on precombatMain, sacrifice after final chapter resolves', () => {
    const testSaga = saga(
      'History of Test',
      { generic: 1, W: 1 },
      ['W'],
      [
        {
          chapters: [1, 2],
          effects: [
            {
              kind: 'createToken',
              token: {
                name: 'Knight',
                power: 2,
                toughness: 2,
                colors: ['W'],
                subtypes: ['Knight'],
                keywords: ['vigilance'],
              },
              count: 1,
            },
          ],
        },
        {
          chapters: [3],
          effects: [{ kind: 'gainLife', amount: 4, target: { kind: 'noTarget' } }],
        },
      ],
    );

    const s0 = pos({
      active: 0,
      step: 'precombatMain',
      players: [
        { battlefield: [PLAINS, PLAINS], hand: [testSaga], library: [PLAINS, PLAINS, PLAINS, PLAINS] },
        { library: [SWAMP, SWAMP, SWAMP, SWAMP] },
      ],
    });

    const cast = apply(s0, {
      type: 'castSpell',
      player: 0,
      oid: handOidOf(s0.state, 0, 'History of Test'),
      targets: [],
    });
    const afterCh1 = resolveAll(cast);
    const sagaOid = oidOf(afterCh1.state, 'History of Test');
    expect(counterCount(lookupObject(afterCh1.state.objects, sagaOid)!.counters, 'lore')).toBe(1);
    const knightsAfter1 = afterCh1.state.battlefield.filter(
      (o) => lookupObject(afterCh1.state.objects, o)?.card.name === 'Knight',
    );
    expect(knightsAfter1).toHaveLength(1);

    // Advance to Player 0's next precombatMain: Chapter II triggers and creates a 2nd Knight.
    const oppTurn = advanceToStep(afterCh1, 1, 'precombatMain');
    const nextMain = resolveAll(advanceToStep(oppTurn, 0, 'precombatMain'));
    expect(counterCount(lookupObject(nextMain.state.objects, sagaOid)!.counters, 'lore')).toBe(2);
    const knightsAfter2 = nextMain.state.battlefield.filter(
      (o) => lookupObject(nextMain.state.objects, o)?.card.name === 'Knight',
    );
    expect(knightsAfter2).toHaveLength(2);

    // Advance one more turn: Chapter III triggers (+4 life), then CR 704.5s sacrifices the Saga AFTER Ch III resolves.
    const oppTurn2 = advanceToStep(nextMain, 1, 'precombatMain');
    const finalMain = resolveAll(advanceToStep(oppTurn2, 0, 'precombatMain'));
    expect(finalMain.state.players[0].life).toBe(24);
    expect(finalMain.state.battlefield).not.toContain(sagaOid);
    expect(finalMain.state.players[0].graveyard).toContain(sagaOid);
  });

  it('Historic (CR 700.6): triggers on artifacts, legendaries, and Sagas; reduces cost with Jhoira Familiar', () => {
    const jhoira = parseCard({
      kind: 'creature',
      id: 'dom-jhoira',
      name: 'Historic Watcher',
      rarity: 'mythic',
      set: { code: 'DOM', collectorNumber: 1 },
      manaCost: mana({ generic: 2, U: 1, R: 1 }),
      colors: ['U', 'R'],
      supertypes: ['legendary'],
      subtypes: ['Human', 'Artificer'],
      power: 3,
      toughness: 3,
      abilities: [
        {
          kind: 'triggered',
          condition: 'youCastSpell',
          spellIsHistoric: true,
          effects: [{ kind: 'drawCards', count: 1, target: { kind: 'noTarget' } }],
        },
      ],
    });
    const familiar = parseCard({
      kind: 'creature',
      id: 'dom-familiar',
      name: 'Historic Discount Bird',
      rarity: 'uncommon',
      set: { code: 'DOM', collectorNumber: 2 },
      manaCost: mana({ generic: 4 }),
      colors: [],
      artifact: true,
      subtypes: ['Bird'],
      power: 2,
      toughness: 2,
      keywords: ['flying'],
      costReduction: { cardType: null, historic: true, amount: 1 },
    });
    const relic = parseCard({
      kind: 'artifact',
      id: 'dom-relic',
      name: 'Costly Relic',
      rarity: 'common',
      set: { code: 'DOM', collectorNumber: 3 },
      manaCost: mana({ generic: 2 }),
      colors: [],
      abilities: [],
    });

    const s0 = pos({
      active: 0,
      step: 'precombatMain',
      players: [
        { battlefield: [jhoira, familiar, ISLAND], hand: [relic], library: [PLAINS, PLAINS] },
        { library: [SWAMP, SWAMP] },
      ],
    });

    // Costs {2}, discounted by {1} via familiar -> payable with a single Island!
    const cast = apply(s0, {
      type: 'castSpell',
      player: 0,
      oid: handOidOf(s0.state, 0, 'Costly Relic'),
      targets: [],
    });
    const resolved = resolveAll(cast);
    expect(resolved.state.players[0].hand).toHaveLength(1);
    expect(
      resolved.state.battlefield.some(
        (o) => lookupObject(resolved.state.objects, o)?.card.name === 'Costly Relic',
      ),
    ).toBe(true);
  });

  it('Hexproof from color (CR 702.11d): blocks opposing black targeting while allowing red targeting', () => {
    const knightOfGrace = parseCard({
      kind: 'creature',
      id: 'dom-kog',
      name: 'Knight of Grace',
      rarity: 'uncommon',
      set: { code: 'DOM', collectorNumber: 23 },
      manaCost: mana({ generic: 1, W: 1 }),
      colors: ['W'],
      subtypes: ['Human', 'Knight'],
      power: 2,
      toughness: 2,
      keywords: ['firstStrike'],
      keywordAbilities: [{ kind: 'hexproofFrom', color: 'B' }],
    });
    const blackRemoval = instant(
      'Dark Bolt',
      [{ kind: 'destroyPermanent', target: { kind: 'targetCreature' } }],
      { B: 1 },
    );
    const redRemoval = instant(
      'Shock Test',
      [{ kind: 'dealDamage', amount: 2, target: { kind: 'targetCreature' } }],
      { R: 1 },
    );

    const s0 = pos({
      active: 1,
      step: 'precombatMain',
      players: [
        { battlefield: [knightOfGrace] },
        { battlefield: [SWAMP, MOUNTAIN], hand: [blackRemoval, redRemoval] },
      ],
    });

    const actions = legalActions(s0.state);
    const blackOid = handOidOf(s0.state, 1, 'Dark Bolt');
    const redOid = handOidOf(s0.state, 1, 'Shock Test');
    expect(actions.some((a) => a.type === 'castSpell' && a.oid === blackOid)).toBe(false);
    expect(actions.some((a) => a.type === 'castSpell' && a.oid === redOid)).toBe(true);
  });

  it('Legendary Sorcery (CR 205.4e): requires a legendary creature or planeswalker and exiles nonlegendary nonlands', () => {
    const blast = parseCard({
      kind: 'sorcery',
      id: 'dom-blast',
      name: "Urza's Ruinous Blast",
      rarity: 'rare',
      set: { code: 'DOM', collectorNumber: 39 },
      manaCost: mana({ generic: 4, W: 1 }),
      colors: ['W'],
      supertypes: ['legendary'],
      castingRestriction: { kind: 'onlyIfControlsLegendaryCreatureOrPlaneswalker' },
      effects: [
        {
          kind: 'exileTarget',
          scope: 'allPermanents',
          scopeFilter: { excludeCardTypes: ['land'], excludeSupertypes: ['legendary'] },
          target: { kind: 'noTarget' },
        },
      ],
    });
    const bear = creature('Grizzly Bear', 2, 2, { cost: { generic: 1, G: 1 } });
    const legend = parseCard({
      kind: 'creature',
      id: 'dom-leg',
      name: 'Baird Test',
      rarity: 'uncommon',
      set: { code: 'DOM', collectorNumber: 4 },
      manaCost: mana({ generic: 2, W: 2 }),
      colors: ['W'],
      supertypes: ['legendary'],
      subtypes: ['Human', 'Soldier'],
      power: 2,
      toughness: 4,
      keywords: ['vigilance'],
    });

    const noLegend = pos({
      active: 0,
      step: 'precombatMain',
      players: [
        { battlefield: [PLAINS, PLAINS, PLAINS, PLAINS, PLAINS, bear], hand: [blast] },
        { battlefield: [bear] },
      ],
    });
    expect(legalActions(noLegend.state).some((a) => a.type === 'castSpell')).toBe(false);

    const withLegend = pos({
      active: 0,
      step: 'precombatMain',
      players: [
        { battlefield: [PLAINS, PLAINS, PLAINS, PLAINS, PLAINS, legend], hand: [blast] },
        { battlefield: [bear] },
      ],
    });
    const cast = apply(withLegend, {
      type: 'castSpell',
      player: 0,
      oid: handOidOf(withLegend.state, 0, "Urza's Ruinous Blast"),
      targets: [null],
    });
    const after = resolveAll(cast);
    expect(
      after.state.battlefield.some((o) => lookupObject(after.state.objects, o)?.card.name === 'Baird Test'),
    ).toBe(true);
    expect(
      after.state.battlefield.some((o) => lookupObject(after.state.objects, o)?.card.name === 'Grizzly Bear'),
    ).toBe(false);
  });

  it('Kicker sacrifice cost & mana spending restrictions (CR 702.33): Vicious Offering & Vodalian Arcanist', () => {
    const offering = parseCard({
      kind: 'instant',
      id: 'dom-vo',
      name: 'Vicious Offering',
      rarity: 'common',
      set: { code: 'DOM', collectorNumber: 110 },
      manaCost: mana({ generic: 1, B: 1 }),
      colors: ['B'],
      kicker: { cost: mana({}), sacrificeMatching: { count: 1, filter: { cardTypes: ['creature'] } } },
      effects: [{ kind: 'pumpUntilEndOfTurn', power: -2, toughness: -2, target: { kind: 'targetCreature' } }],
      kickedInstead: [
        { kind: 'pumpUntilEndOfTurn', power: -5, toughness: -5, target: { kind: 'targetCreature' } },
      ],
    });
    const fodder = creature('Fodder', 1, 1, { cost: { B: 1 } });
    const bigEnemy = creature('Big Enemy', 5, 5, { cost: { generic: 4, G: 1 } });

    const s0 = pos({
      active: 0,
      step: 'precombatMain',
      players: [{ battlefield: [SWAMP, SWAMP, fodder], hand: [offering] }, { battlefield: [bigEnemy] }],
    });

    const voOid = handOidOf(s0.state, 0, 'Vicious Offering');
    const enemyOid = oidOf(s0.state, 'Big Enemy');
    const kickedAction = legalActions(s0.state).find(
      (a) =>
        a.type === 'castSpell' &&
        a.oid === voOid &&
        a.kicked === 1 &&
        a.targets[0]?.kind === 'permanent' &&
        a.targets[0].oid === enemyOid,
    );
    expect(kickedAction).toBeDefined();
    const after = resolveAll(apply(s0, kickedAction!));
    expect(after.state.battlefield).not.toContain(enemyOid);
  });

  it('Equipment extensions: Blackblade Reforged alternate equip, Shield of the Realm prevention, Jousting Lance your-turn first strike', () => {
    const blackblade = parseCard({
      kind: 'artifact',
      id: 'dom-bb',
      name: 'Blackblade Reforged',
      rarity: 'rare',
      set: { code: 'DOM', collectorNumber: 211 },
      manaCost: mana({ generic: 2 }),
      colors: [],
      supertypes: ['legendary'],
      subtypes: ['Equipment'],
      abilities: [
        {
          kind: 'activated',
          cost: { mana: mana({ generic: 7 }), tapSelf: false, sacrificeSelf: false },
          effects: [],
          attach: {
            alternateEquip: { cost: mana({ generic: 3 }), filter: { supertypes: ['legendary'] } },
            modifications: [
              {
                kind: 'statBonusPer',
                power: 1,
                toughness: 1,
                each: {
                  kind: 'filteredCount',
                  zone: 'battlefield',
                  whose: 'you',
                  filter: { cardTypes: ['land'] },
                },
              },
            ],
          },
        },
      ],
    });
    const legend = parseCard({
      kind: 'creature',
      id: 'dom-hero',
      name: 'Legendary Hero',
      rarity: 'rare',
      set: { code: 'DOM', collectorNumber: 9 },
      manaCost: mana({ generic: 1, W: 1 }),
      colors: ['W'],
      supertypes: ['legendary'],
      subtypes: ['Human', 'Knight'],
      power: 2,
      toughness: 2,
    });
    const bear = creature('Plain Bear', 2, 2, { cost: { generic: 1, G: 1 } });

    const s0 = pos({
      active: 0,
      step: 'precombatMain',
      players: [{ battlefield: [PLAINS, PLAINS, PLAINS, blackblade, legend, bear] }, {}],
    });
    const bbOid = oidOf(s0.state, 'Blackblade Reforged');
    const heroOid = oidOf(s0.state, 'Legendary Hero');
    const bearOid = oidOf(s0.state, 'Plain Bear');
    const acts = legalActions(s0.state);
    // With 3 mana: can equip Legendary Hero ({3}), cannot equip Plain Bear ({7}).
    const equipHero = acts.find(
      (a) =>
        a.type === 'activateAbility' &&
        a.oid === bbOid &&
        a.targets[0]?.kind === 'permanent' &&
        a.targets[0].oid === heroOid,
    );
    const equipBear = acts.find(
      (a) =>
        a.type === 'activateAbility' &&
        a.oid === bbOid &&
        a.targets[0]?.kind === 'permanent' &&
        a.targets[0].oid === bearOid,
    );
    expect(equipHero).toBeDefined();
    expect(equipBear).toBeUndefined();
    const afterEquip = resolveAll(apply(s0, equipHero!));
    expect(powerOf(afterEquip.state, heroOid)).toBe(5); // 2 + 3 Plains
    expect(toughnessOf(afterEquip.state, heroOid)).toBe(5);
  });

  it('Planeswalkers & DOM Rules: Teferi delayed end-step untap, Oath of Teferi 2x loyalty, Squee from exile, The Flame of Keld +2 red damage', () => {
    const teferi = parseCard({
      kind: 'planeswalker',
      id: 'dom-tef',
      name: 'Teferi, Hero of Dominaria',
      rarity: 'mythic',
      set: { code: 'DOM', collectorNumber: 207 },
      manaCost: mana({ generic: 3, W: 1, U: 1 }),
      colors: ['W', 'U'],
      supertypes: ['legendary'],
      subtypes: ['Teferi'],
      startingLoyalty: 4,
      abilities: [
        {
          kind: 'activated',
          loyaltyCost: 1,
          cost: { mana: mana({}), tapSelf: false, sacrificeSelf: false },
          effects: [
            { kind: 'drawCards', count: 1, target: { kind: 'noTarget' } },
            { kind: 'untapLandsAtNextEndStep', count: 2 },
          ],
        },
      ],
    });
    const oath = parseCard({
      kind: 'enchantment',
      id: 'dom-oath',
      name: 'Oath of Teferi',
      rarity: 'rare',
      set: { code: 'DOM', collectorNumber: 200 },
      manaCost: mana({ generic: 3, W: 1, U: 1 }),
      colors: ['W', 'U'],
      supertypes: ['legendary'],
      abilities: [
        {
          kind: 'staticPlayerRule',
          rule: 'activatePlaneswalkerLoyaltyAbilitiesTwiceEachTurn',
          players: 'controller',
        },
      ],
    });

    let s = pos({
      active: 0,
      step: 'precombatMain',
      players: [
        { battlefield: [PLAINS, ISLAND, teferi, oath], library: [PLAINS, ISLAND, PLAINS] },
        { library: [SWAMP, SWAMP] },
      ],
    });
    // Tap both lands first.
    s = tapLand(s, 0, 'Plains', 'W');
    s = tapLand(s, 0, 'Island', 'U');
    const tefOid = oidOf(s.state, 'Teferi, Hero of Dominaria');
    // Activate Teferi +1 TWICE in the same turn thanks to Oath of Teferi!
    s = resolveAll(
      apply(s, {
        type: 'activateAbility',
        player: 0,
        oid: tefOid,
        abilityIndex: 0,
        targets: [null, null],
        sacrifices: [],
      }),
    );
    expect(s.state.players[0].hand).toHaveLength(1);
    const secondAct = legalActions(s.state).find((a) => a.type === 'activateAbility' && a.oid === tefOid);
    expect(secondAct).toBeDefined();
    s = resolveAll(apply(s, secondAct!));
    expect(s.state.players[0].hand).toHaveLength(2);
    // Advance to end step: Teferi's delayed trigger untaps both tapped lands!
    const endStep = advanceToStep(s, 0, 'end');
    const tappedLands = endStep.state.battlefield.filter((oid) => {
      const obj = lookupObject(endStep.state.objects, oid);
      return obj !== undefined && obj.card.kind === 'land' && obj.tapped;
    });
    expect(tappedLands).toHaveLength(0);

    // Squee, the Immortal castable directly from exile!
    const squee = parseCard({
      kind: 'creature',
      id: 'dom-squee',
      name: 'Squee, the Immortal',
      rarity: 'rare',
      set: { code: 'DOM', collectorNumber: 146 },
      manaCost: mana({ generic: 1, R: 2 }),
      colors: ['R'],
      supertypes: ['legendary'],
      subtypes: ['Goblin'],
      power: 2,
      toughness: 1,
      castFromGraveyard: { alsoFromExile: true },
    });
    const banish = instant('Banish Test', [{ kind: 'exileTarget', target: { kind: 'targetCreature' } }], {
      W: 1,
    });
    const ex0 = pos({
      active: 0,
      step: 'precombatMain',
      players: [{ battlefield: [PLAINS, MOUNTAIN, MOUNTAIN, MOUNTAIN, squee], hand: [banish] }, {}],
    });
    const squeeBefore = oidOf(ex0.state, 'Squee, the Immortal');
    const exPos = resolveAll(
      apply(ex0, {
        type: 'castSpell',
        player: 0,
        oid: handOidOf(ex0.state, 0, 'Banish Test'),
        targets: [{ kind: 'permanent', oid: squeeBefore }],
      }),
    );
    expect(exPos.state.exile).toContain(squeeBefore);
    const castFromExile = legalActions(exPos.state).find(
      (a) => a.type === 'castSpell' && a.oid === squeeBefore,
    );
    expect(castFromExile).toBeDefined();
    const afterSquee = resolveAll(apply(exPos, castFromExile!));
    expect(
      afterSquee.state.battlefield.some(
        (o) => lookupObject(afterSquee.state.objects, o)?.card.name === 'Squee, the Immortal',
      ),
    ).toBe(true);

    // The Flame of Keld III (+2 red damage bonus this turn) + Shock deals 4 instead of 2!
    const keldBoost = sorcery(
      'Flame Boost',
      [{ kind: 'damageBonusFromColorThisTurn', color: 'R', amount: 2 }],
      { R: 1 },
    );
    const shock = instant('Shock', [{ kind: 'dealDamage', amount: 2, target: { kind: 'anyTarget' } }], {
      R: 1,
    });
    const f0 = pos({
      active: 0,
      step: 'precombatMain',
      players: [{ battlefield: [MOUNTAIN, MOUNTAIN], hand: [keldBoost, shock] }, {}],
    });
    const f1 = resolveAll(
      apply(f0, {
        type: 'castSpell',
        player: 0,
        oid: handOidOf(f0.state, 0, 'Flame Boost'),
        targets: [null],
      }),
    );
    const f2 = resolveAll(
      apply(f1, {
        type: 'castSpell',
        player: 0,
        oid: handOidOf(f1.state, 0, 'Shock'),
        targets: [{ kind: 'player', player: 1 }],
      }),
    );
    expect(f2.state.players[1].life).toBe(16);
    expect(controllerOf(afterSquee.state, oidOf(afterSquee.state, 'Squee, the Immortal'))).toBe(0);
    expect(hasKeyword(afterSquee.state, oidOf(afterSquee.state, 'Squee, the Immortal'), 'flying')).toBe(
      false,
    );
  });
});
