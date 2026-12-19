import { mana, parseCard, type AbilityInput, type Card, type Color } from '@mtg/dsl';
import {
  characteristicsOf,
  counterCount,
  hasKeyword,
  hasKeywordAbility,
  legalActions,
  lookupObject,
  pendingDecision,
  playGame,
  powerOf,
  scenario,
  simpleAgent,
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
function nextId(prefix: string): { id: string } {
  seq += 1;
  return { id: `${prefix}-${String(seq)}` };
}

function makeEnchantment(
  name: string,
  cost: Parameters<typeof mana>[0],
  colors: Color[],
  abilities: readonly AbilityInput[],
): Card {
  const { id } = nextId('lrw-ench');
  return parseCard({
    kind: 'enchantment',
    id,
    name,
    rarity: 'rare',
    set: { code: 'LRW', collectorNumber: (seq % 900) + 1 },
    manaCost: mana(cost),
    colors,
    abilities: [...abilities],
  });
}

describe('wave 20k LRW Limited kernel mechanics', () => {
  it('Champion exiles another matching creature on ETB, returns it on LTB, and sacrifices if none exists', () => {
    const faerie = creature('Cloud Sprite', 1, 1, { cost: { U: 1 }, subtypes: ['Faerie'] });
    const champion = parseCard({
      ...nextId('lrw-champ'),
      kind: 'creature',
      name: 'Mistbind Clique',
      rarity: 'rare',
      set: { code: 'LRW', collectorNumber: 75 },
      manaCost: mana({ generic: 3, U: 1 }),
      colors: ['U'],
      subtypes: ['Faerie', 'Wizard'],
      power: 4,
      toughness: 4,
      keywords: ['flying'],
      keywordAbilities: [{ kind: 'flash' }, { kind: 'champion', filter: 'Faerie' }],
      abilities: [
        {
          kind: 'triggered',
          condition: 'structured',
          event: { kind: 'selfChampions', subtype: 'Faerie' },
          effects: [{ kind: 'tapAllLandsTargetPlayerControls', target: { kind: 'targetPlayer' } }],
        },
      ],
    });
    const doom = instant(
      'Destroy Hero',
      [{ kind: 'destroyPermanent', target: { kind: 'targetCreature' } }],
      { B: 1 },
    );

    let s = pos({
      active: 0,
      step: 'precombatMain',
      players: [
        { battlefield: [ISLAND, ISLAND, ISLAND, ISLAND, SWAMP, faerie], hand: [champion, doom] },
        { battlefield: [PLAINS, PLAINS] },
      ],
    });
    const faerieOid = oidOf(s.state, 'Cloud Sprite');

    for (let i = 0; i < 4; i += 1) s = tapLand(s, 0, 'Island', 'U');
    s = apply(s, { type: 'castSpell', player: 0, oid: handOidOf(s.state, 0, 'Mistbind Clique'), targets: [] });
    s = resolveAll(s);

    // Cloud Sprite was exiled by Champion, Mistbind Clique stays on battlefield, and opponent lands tapped!
    expect(lookupObject(s.state.objects, faerieOid)?.zone).toBe('exile');
    const cliqueOid = oidOf(s.state, 'Mistbind Clique');
    expect(lookupObject(s.state.objects, cliqueOid)?.zone).toBe('battlefield');
    const oppPlains = s.state.battlefield
      .map((oid) => lookupObject(s.state.objects, oid))
      .filter((o) => o !== undefined && o.controller === 1 && o.card.name === 'Plains');
    expect(oppPlains.every((o) => o!.tapped)).toBe(true);

    // Destroy Mistbind Clique -> Cloud Sprite returns to the battlefield!
    s = tapLand(s, 0, 'Swamp', 'B');
    s = apply(s, {
      type: 'castSpell',
      player: 0,
      oid: handOidOf(s.state, 0, 'Destroy Hero'),
      targets: [{ kind: 'permanent', oid: cliqueOid }],
    });
    s = resolveAll(s);
    expect(lookupObject(s.state.objects, faerieOid)?.zone).toBe('battlefield');

    // Without another Faerie, casting Mistbind Clique sacrifices it on ETB.
    let s2 = pos({
      active: 0,
      step: 'precombatMain',
      players: [{ battlefield: [ISLAND, ISLAND, ISLAND, ISLAND], hand: [champion] }, {}],
    });
    for (let i = 0; i < 4; i += 1) s2 = tapLand(s2, 0, 'Island', 'U');
    s2 = apply(s2, {
      type: 'castSpell',
      player: 0,
      oid: handOidOf(s2.state, 0, 'Mistbind Clique'),
      targets: [],
    });
    s2 = resolveAll(s2);
    expect(
      s2.state.players[0].graveyard.some(
        (oid) => lookupObject(s2.state.objects, oid)?.card.name === 'Mistbind Clique',
      ),
    ).toBe(true);
  });

  it('Clash compares top-library mana values and fires youClash triggers', () => {
    const bigSpell = creature('Big Giant', 6, 6, { cost: { generic: 6, R: 1 }, subtypes: ['Giant'] });
    const smallSpell = creature('Small Goblin', 1, 1, { cost: { R: 1 }, subtypes: ['Goblin'] });
    const clashSpell = sorcery(
      'Clash Draw',
      [{ kind: 'clashWithOpponent', outcome: { kind: 'putCounterOnSelf', counter: 'plusOnePlusOne' } }],
      { G: 1 },
    );
    const sylvanEchoes = makeEnchantment('Sylvan Echoes', { G: 1 }, ['G'], [
      {
        kind: 'triggered',
        condition: 'structured',
        event: { kind: 'youClash', wonOnly: true },
        optional: true,
        effects: [{ kind: 'drawCards', count: 1, target: { kind: 'noTarget' } }],
      },
    ]);

    let s = pos({
      active: 0,
      step: 'precombatMain',
      players: [
        { battlefield: [FOREST, sylvanEchoes], hand: [clashSpell], library: [bigSpell, FOREST, FOREST] },
        { library: [smallSpell, MOUNTAIN, MOUNTAIN] },
      ],
    });
    const handBefore = s.state.players[0].hand.length;
    s = tapLand(s, 0, 'Forest', 'G');
    s = apply(s, { type: 'castSpell', player: 0, oid: handOidOf(s.state, 0, 'Clash Draw'), targets: [null] });
    s = resolveAll(s);

    expect(s.state.turn.lastClashWon).toBe(true);
    // Cast 1 spell (-1) and drew 1 card from Sylvan Echoes (+1) -> same hand size!
    expect(s.state.players[0].hand.length).toBe(handBefore);
  });

  it('Doran assigns combat damage equal to toughness instead of power', () => {
    const doran = parseCard({
      ...nextId('lrw-doran'),
      kind: 'creature',
      name: 'Doran, the Siege Tower',
      rarity: 'rare',
      set: { code: 'LRW', collectorNumber: 247 },
      manaCost: mana({ W: 1, B: 1, G: 1 }),
      colors: ['W', 'B', 'G'],
      supertypes: ['legendary'],
      subtypes: ['Treefolk', 'Shaman'],
      power: 0,
      toughness: 5,
      abilities: [{ kind: 'staticGameRule', rule: 'assignCombatDamageByToughness' }],
    });

    let s = pos({
      active: 0,
      step: 'declareAttackers',
      players: [{ battlefield: [doran] }, {}],
    });
    const doranOid = oidOf(s.state, 'Doran, the Siege Tower');
    s = apply(s, {
      type: 'declareAttackers',
      player: 0,
      attackers: [{ oid: doranOid, defender: 1 }],
    });
    s = resolveAll(s);
    // Advance through declareAttackers -> declareBlockers -> combatDamage
    for (let guard = 0; guard < 10 && s.state.players[1].life === 20; guard += 1) {
      const p = s.state.turn.priority;
      if (p === null) break;
      s = apply(s, { type: 'passPriority', player: p });
    }
    expect(s.state.players[1].life).toBe(15);
  });

  it('Gaddock Teeg blocks noncreature spells with MV >= 4 or X while allowing creatures and cheap spells', () => {
    const teeg = parseCard({
      ...nextId('lrw-teeg'),
      kind: 'creature',
      name: 'Gaddock Teeg',
      rarity: 'rare',
      set: { code: 'LRW', collectorNumber: 248 },
      manaCost: mana({ G: 1, W: 1 }),
      colors: ['G', 'W'],
      supertypes: ['legendary'],
      subtypes: ['Kithkin', 'Advisor'],
      power: 2,
      toughness: 2,
      abilities: [
        { kind: 'staticGameRule', rule: 'noncreatureSpellsMv4OrMoreCantBeCast' },
        { kind: 'staticGameRule', rule: 'noncreatureSpellsWithXCantBeCast' },
      ],
    });
    const bigSorcery = sorcery(
      'Big Draw',
      [{ kind: 'drawCards', count: 2, target: { kind: 'noTarget' } }],
      { generic: 3, U: 1 },
    );
    const xSorcery = sorcery(
      'X Burn',
      [{ kind: 'dealDamage', amount: { kind: 'chosenX' }, target: { kind: 'anyTarget' } }],
      { R: 1, hasX: true },
    );
    const bigCreature = creature('Big Bear', 4, 4, { cost: { generic: 3, G: 1 }, subtypes: ['Bear'] });
    const smallSorcery = sorcery(
      'Small Draw',
      [{ kind: 'drawCards', count: 1, target: { kind: 'noTarget' } }],
      { U: 1 },
    );

    const s = pos({
      active: 1,
      step: 'precombatMain',
      players: [
        { battlefield: [teeg] },
        {
          battlefield: [ISLAND, ISLAND, ISLAND, ISLAND, MOUNTAIN, FOREST],
          hand: [bigSorcery, xSorcery, bigCreature, smallSorcery],
        },
      ],
    });
    const actions = legalActions(s.state);
    const castNames = new Set(
      actions
        .filter((a) => a.type === 'castSpell')
        .map((a) => lookupObject(s.state.objects, a.oid)?.card.name),
    );
    expect(castNames.has('Big Draw')).toBe(false);
    expect(castNames.has('X Burn')).toBe(false);
    expect(castNames.has('Big Bear')).toBe(true);
    expect(castNames.has('Small Draw')).toBe(true);
  });

  it('Purity, Vigor, Hostility, and Guile enforce damage and counter replacement rules', () => {
    const purity = parseCard({
      ...nextId('lrw-purity'),
      kind: 'creature',
      name: 'Purity',
      rarity: 'rare',
      set: { code: 'LRW', collectorNumber: 37 },
      manaCost: mana({ generic: 3, W: 3 }),
      colors: ['W'],
      subtypes: ['Elemental', 'Incarnation'],
      power: 6,
      toughness: 6,
      keywords: ['flying'],
      abilities: [{ kind: 'staticGameRule', rule: 'preventNoncombatDamageToYouAndGainLife' }],
    });
    const vigor = parseCard({
      ...nextId('lrw-vigor'),
      kind: 'creature',
      name: 'Vigor',
      rarity: 'rare',
      set: { code: 'LRW', collectorNumber: 240 },
      manaCost: mana({ generic: 3, G: 3 }),
      colors: ['G'],
      subtypes: ['Elemental', 'Incarnation'],
      power: 6,
      toughness: 6,
      keywords: ['trample'],
      abilities: [{ kind: 'staticGameRule', rule: 'preventDamageToOtherControlledCreaturesPutCounters' }],
    });
    const hostility = parseCard({
      ...nextId('lrw-hostility'),
      kind: 'creature',
      name: 'Hostility',
      rarity: 'rare',
      set: { code: 'LRW', collectorNumber: 179 },
      manaCost: mana({ generic: 3, R: 3 }),
      colors: ['R'],
      subtypes: ['Elemental', 'Incarnation'],
      power: 6,
      toughness: 6,
      keywords: ['haste'],
      abilities: [{ kind: 'staticGameRule', rule: 'preventSpellDamageToOpponentCreateElementalTokens' }],
    });
    const guile = parseCard({
      ...nextId('lrw-guile'),
      kind: 'creature',
      name: 'Guile',
      rarity: 'rare',
      set: { code: 'LRW', collectorNumber: 69 },
      manaCost: mana({ generic: 3, U: 3 }),
      colors: ['U'],
      subtypes: ['Elemental', 'Incarnation'],
      power: 6,
      toughness: 6,
      abilities: [{ kind: 'staticGameRule', rule: 'counteredSpellsExiledAndPlayableFree' }],
    });
    const bear = creature('Grizzly', 2, 2, { cost: { generic: 1, G: 1 }, subtypes: ['Bear'] });
    const bolt = instant('Shock Bolt', [{ kind: 'dealDamage', amount: 3, target: { kind: 'anyTarget' } }], {
      R: 1,
    });
    const counter = instant('Hard Counter', [{ kind: 'counterSpell' }], { U: 1 });

    // 1. Purity: opponent casts Bolt at player 0 -> player 0 gains 3 life (20 -> 23) instead of taking 3!
    let s1 = pos({
      active: 1,
      step: 'precombatMain',
      players: [{ battlefield: [purity] }, { battlefield: [MOUNTAIN], hand: [bolt] }],
    });
    s1 = tapLand(s1, 1, 'Mountain', 'R');
    s1 = apply(s1, {
      type: 'castSpell',
      player: 1,
      oid: handOidOf(s1.state, 1, 'Shock Bolt'),
      targets: [{ kind: 'player', player: 0 }],
    });
    s1 = resolveAll(s1);
    expect(s1.state.players[0].life).toBe(23);

    // 2. Vigor: opponent casts Bolt at Grizzly -> prevented, Grizzly gets three +1/+1 counters (5/5)!
    let s2 = pos({
      active: 1,
      step: 'precombatMain',
      players: [{ battlefield: [vigor, bear] }, { battlefield: [MOUNTAIN], hand: [bolt] }],
    });
    const bearOid = oidOf(s2.state, 'Grizzly');
    s2 = tapLand(s2, 1, 'Mountain', 'R');
    s2 = apply(s2, {
      type: 'castSpell',
      player: 1,
      oid: handOidOf(s2.state, 1, 'Shock Bolt'),
      targets: [{ kind: 'permanent', oid: bearOid }],
    });
    s2 = resolveAll(s2);
    expect(counterCount(lookupObject(s2.state.objects, bearOid)!.counters, 'plusOnePlusOne')).toBe(3);
    expect(powerOf(s2.state, bearOid)).toBe(5);

    // 3. Hostility: player 0 casts Bolt at player 1 -> prevented, player 0 gets three 3/1 Elemental Shaman tokens!
    let s3 = pos({
      active: 0,
      step: 'precombatMain',
      players: [{ battlefield: [hostility, MOUNTAIN], hand: [bolt] }, {}],
    });
    s3 = tapLand(s3, 0, 'Mountain', 'R');
    s3 = apply(s3, {
      type: 'castSpell',
      player: 0,
      oid: handOidOf(s3.state, 0, 'Shock Bolt'),
      targets: [{ kind: 'player', player: 1 }],
    });
    s3 = resolveAll(s3);
    expect(s3.state.players[1].life).toBe(20);
    const tokens = s3.state.battlefield
      .map((oid) => lookupObject(s3.state.objects, oid))
      .filter((o) => o !== undefined && o.token && o.controller === 0);
    expect(tokens).toHaveLength(3);

    // 4. Guile: player 0 counters opponent's Bolt -> Bolt goes to exile instead of graveyard!
    let s4 = pos({
      active: 1,
      step: 'precombatMain',
      players: [
        { battlefield: [guile, ISLAND], hand: [counter] },
        { battlefield: [MOUNTAIN], hand: [bolt] },
      ],
    });
    s4 = tapLand(s4, 1, 'Mountain', 'R');
    const boltOid = handOidOf(s4.state, 1, 'Shock Bolt');
    s4 = apply(s4, {
      type: 'castSpell',
      player: 1,
      oid: boltOid,
      targets: [{ kind: 'player', player: 0 }],
    });
    s4 = apply(s4, { type: 'passPriority', player: 1 });
    s4 = tapLand(s4, 0, 'Island', 'U');
    s4 = apply(s4, {
      type: 'castSpell',
      player: 0,
      oid: handOidOf(s4.state, 0, 'Hard Counter'),
      targets: [{ kind: 'spell', oid: boltOid }],
    });
    s4 = resolveAll(s4);
    expect(lookupObject(s4.state.objects, boltOid)?.zone).toBe('exile');
  });

  it('Lignify turns enchanted creature into a 0/4 Treefolk with no abilities, and Timber Protector gives Forests indestructible', () => {
    const lignify = parseCard({
      ...nextId('lrw-lignify'),
      kind: 'enchantment',
      kindred: true,
      name: 'Lignify',
      rarity: 'common',
      set: { code: 'LRW', collectorNumber: 228 },
      manaCost: mana({ generic: 1, G: 1 }),
      colors: ['G'],
      subtypes: ['Treefolk', 'Aura'],
      aura: {
        enchant: 'creature',
        modifications: [
          {
            kind: 'setCreatureCharacteristics',
            power: 0,
            toughness: 4,
            subtypes: ['Treefolk'],
            loseAllAbilities: true,
          },
        ],
      },
      abilities: [],
    });
    const angel = creature('Test Angel', 4, 4, {
      cost: { generic: 3, W: 1 },
      subtypes: ['Angel'],
      keywords: ['flying'],
    });
    const timber = parseCard({
      ...nextId('lrw-timber'),
      kind: 'creature',
      name: 'Timber Protector',
      rarity: 'rare',
      set: { code: 'LRW', collectorNumber: 238 },
      manaCost: mana({ generic: 4, G: 1 }),
      colors: ['G'],
      subtypes: ['Treefolk', 'Warrior'],
      power: 4,
      toughness: 6,
      abilities: [
        {
          kind: 'static',
          scope: 'otherCreaturesYouControl',
          subtype: 'Treefolk',
          modification: { kind: 'statBonus', power: 1, toughness: 1 },
        },
        {
          kind: 'static',
          scope: 'otherCreaturesYouControl',
          subtype: 'Treefolk',
          modification: { kind: 'grantKeyword', keyword: 'indestructible' },
        },
        {
          kind: 'static',
          scope: 'landsYouControl',
          subtype: 'Forest',
          modification: { kind: 'grantKeyword', keyword: 'indestructible' },
        },
      ],
    });

    let s = pos({
      active: 0,
      step: 'precombatMain',
      players: [
        { battlefield: [FOREST, FOREST, timber], hand: [lignify] },
        { battlefield: [angel] },
      ],
    });
    const angelOid = oidOf(s.state, 'Test Angel');
    const forestOid = s.state.battlefield.find(
      (oid) => lookupObject(s.state.objects, oid)?.card.name === 'Forest',
    )!;
    expect(hasKeywordAbility(s.state, forestOid, 'indestructible')).toBe(true);

    s = tapLand(s, 0, 'Forest', 'G');
    s = tapLand(s, 0, 'Forest', 'G');
    s = apply(s, {
      type: 'castSpell',
      player: 0,
      oid: handOidOf(s.state, 0, 'Lignify'),
      targets: [{ kind: 'permanent', oid: angelOid }],
    });
    s = resolveAll(s);

    expect(powerOf(s.state, angelOid)).toBe(0);
    expect(toughnessOf(s.state, angelOid)).toBe(4);
    expect(hasKeyword(s.state, angelOid, 'flying')).toBe(false);
    expect(characteristicsOf(s.state, angelOid).subtypes).toContain('Treefolk');
  });

  it("Aquitect's Will puts a flood counter granting Island type, and Makeshift Mannequin sacrifices when targeted", () => {
    const aquitect = parseCard({
      ...nextId('lrw-aq'),
      kind: 'sorcery',
      kindred: true,
      name: "Aquitect's Will",
      rarity: 'common',
      set: { code: 'LRW', collectorNumber: 52 },
      manaCost: mana({ U: 1 }),
      colors: ['U'],
      subtypes: ['Merfolk'],
      effects: [
        {
          kind: 'putCounterAndGrantLandType',
          counter: 'flood',
          landType: 'Island',
          target: { kind: 'targetPermanent', filter: { cardTypes: ['land'] } },
        },
        { kind: 'drawCardIfControlSubtype', subtype: 'Merfolk' },
      ],
    });
    const merfolk = creature('Merfolk Scout', 1, 1, { cost: { U: 1 }, subtypes: ['Merfolk'] });
    const mannequin = instant(
      'Makeshift Mannequin',
      [
        {
          kind: 'returnCreatureWithFragileCounter',
          counter: 'mannequin',
          target: { kind: 'targetCardInYourGraveyard', filter: { cardTypes: ['creature'] } },
        },
      ],
      { generic: 3, B: 1 },
    );
    const ping = instant(
      'Tap Ping',
      [{ kind: 'tapPermanent', target: { kind: 'targetCreature' } }],
      { U: 1 },
    );
    const deadBear = creature('Dead Bear', 2, 2, { cost: { generic: 1, G: 1 }, subtypes: ['Bear'] });

    let s = pos({
      active: 0,
      step: 'precombatMain',
      players: [
        {
          battlefield: [ISLAND, SWAMP, SWAMP, SWAMP, SWAMP, merfolk],
          hand: [aquitect, mannequin],
          graveyard: [deadBear],
          library: [PLAINS, PLAINS],
        },
        { battlefield: [MOUNTAIN, ISLAND], hand: [ping] },
      ],
    });
    const oppMtn = oidOf(s.state, 'Mountain');
    const handCountBefore = s.state.players[0].hand.length;
    s = tapLand(s, 0, 'Island', 'U');
    s = apply(s, {
      type: 'castSpell',
      player: 0,
      oid: handOidOf(s.state, 0, "Aquitect's Will"),
      targets: [{ kind: 'permanent', oid: oppMtn }, null],
    });
    s = resolveAll(s);
    expect(counterCount(lookupObject(s.state.objects, oppMtn)!.counters, 'flood')).toBe(1);
    expect(characteristicsOf(s.state, oppMtn).subtypes).toContain('Island');
    // Drew a card because player 0 controls a Merfolk!
    expect(s.state.players[0].hand.length).toBe(handCountBefore);

    // Reanimate Dead Bear with Makeshift Mannequin, then opponent targets it -> sacrificed!
    const deadBearOid = s.state.players[0].graveyard[0]!;
    for (let i = 0; i < 4; i += 1) s = tapLand(s, 0, 'Swamp', 'B');
    s = apply(s, {
      type: 'castSpell',
      player: 0,
      oid: handOidOf(s.state, 0, 'Makeshift Mannequin'),
      targets: [{ kind: 'card', oid: deadBearOid }],
    });
    s = resolveAll(s);
    expect(lookupObject(s.state.objects, deadBearOid)?.zone).toBe('battlefield');
    expect(counterCount(lookupObject(s.state.objects, deadBearOid)!.counters, 'mannequin')).toBe(1);

    s = apply(s, { type: 'passPriority', player: 0 });
    s = tapLand(s, 1, 'Island', 'U');
    s = apply(s, {
      type: 'castSpell',
      player: 1,
      oid: handOidOf(s.state, 1, 'Tap Ping'),
      targets: [{ kind: 'permanent', oid: deadBearOid }],
    });
    s = resolveAll(s);
    expect(lookupObject(s.state.objects, deadBearOid)?.zone).toBe('graveyard');
  });

  it('Ashling third resolution clears counters and damages each creature and player, and seeded LRW kernel bot match finishes cleanly', () => {
    const ashling = parseCard({
      ...nextId('lrw-ashling'),
      kind: 'creature',
      name: 'Ashling the Pilgrim',
      rarity: 'rare',
      set: { code: 'LRW', collectorNumber: 149 },
      manaCost: mana({ generic: 1, R: 1 }),
      colors: ['R'],
      supertypes: ['legendary'],
      subtypes: ['Elemental', 'Shaman'],
      power: 1,
      toughness: 1,
      abilities: [
        {
          kind: 'activated',
          cost: { mana: mana({ generic: 1, R: 1 }), tapSelf: false, sacrificeSelf: false },
          effects: [
            { kind: 'putCounters', counter: 'plusOnePlusOne', count: 1, target: { kind: 'selfCreature' } },
            {
              kind: 'thirdResolutionBonus',
              threshold: 3,
              bonus: { kind: 'removeAllCountersAndDamageEach', counter: 'plusOnePlusOne' },
            },
          ],
        },
      ],
    });
    const bear = creature('Target Bear', 2, 2, { cost: { generic: 1, G: 1 }, subtypes: ['Bear'] });

    let s = pos({
      active: 0,
      step: 'precombatMain',
      players: [
        {
          battlefield: [ashling, MOUNTAIN, MOUNTAIN, MOUNTAIN, MOUNTAIN, MOUNTAIN, MOUNTAIN],
        },
        { battlefield: [bear] },
      ],
    });
    const ashOid = oidOf(s.state, 'Ashling the Pilgrim');
    const bearOid = oidOf(s.state, 'Target Bear');

    for (let k = 0; k < 3; k += 1) {
      s = tapLand(s, 0, 'Mountain', 'R');
      s = tapLand(s, 0, 'Mountain', 'R');
      s = apply(s, {
        type: 'activateAbility',
        player: 0,
        oid: ashOid,
        abilityIndex: 0,
        targets: [null, null],
        sacrifices: [],
      });
      s = resolveAll(s);
    }

    // On 3rd resolution: 3 counters removed, 3 damage to each creature and each player!
    expect(s.state.players[0].life).toBe(17);
    expect(s.state.players[1].life).toBe(17);
    expect(lookupObject(s.state.objects, bearOid)?.zone).toBe('graveyard');
    expect(lookupObject(s.state.objects, ashOid)?.zone).toBe('graveyard');

    // Seeded Limited kernel bot match exercising Wave 20K mechanics
    const dolmen = artifact('Dolmen Gate', { generic: 2 }, [
      { kind: 'staticGameRule', rule: 'preventCombatDamageToAttackingCreaturesYouControl' },
    ]);
    const kithkin = creature('Kithkin Soldier', 2, 1, { cost: { W: 1 }, subtypes: ['Kithkin', 'Soldier'] });
    const elf = creature('Llanowar Scout', 2, 2, { cost: { generic: 1, G: 1 }, subtypes: ['Elf'] });
    const giant = creature('Giant Warrior', 3, 4, { cost: { generic: 3, W: 1 }, subtypes: ['Giant'] });
    const treefolk = creature('Treefolk Guard', 2, 4, { cost: { generic: 2, G: 1 }, subtypes: ['Treefolk'] });
    const deckA: DeckList = {
      name: 'lrw-kithkin',
      cards: [
        ...Array.from({ length: 17 }, () => PLAINS),
        ...Array.from({ length: 12 }, () => kithkin),
        ...Array.from({ length: 8 }, () => giant),
        ...Array.from({ length: 3 }, () => dolmen),
      ],
    };
    const deckB: DeckList = {
      name: 'lrw-elves',
      cards: [
        ...Array.from({ length: 17 }, () => FOREST),
        ...Array.from({ length: 12 }, () => elf),
        ...Array.from({ length: 11 }, () => treefolk),
      ],
    };
    const game = playGame(
      { decks: [deckA, deckB], seed: 'wave20k-lrw-seed-1', startingPlayer: 0 },
      [simpleAgent('lrw-a'), simpleAgent('lrw-b')],
    );
    expect(game.result).not.toBeNull();
    expect(['lifeZero', 'emptyLibrary', 'spellOrAbility', 'concede', 'turnLimit']).toContain(
      game.result!.reason,
    );
  });
});
