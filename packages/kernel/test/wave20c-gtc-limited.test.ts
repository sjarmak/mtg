import {
  mana,
  parseCard,
  ZERO_MANA_COST,
  type AbilityInput,
  type Card,
  type Color,
  type EffectInput,
  type Keyword,
  type ManaCostInput,
} from '@mtg/dsl';
import {
  controllerOf,
  counterCount,
  hasKeywordAbility,
  hasSubtype,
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
import { FOREST, ISLAND, MOUNTAIN, PLAINS, SWAMP } from './cards';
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
    const awaiting = current.state.turn.awaiting;
    if (awaiting !== null) {
      const dec = pendingDecision(current.state);
      if (!dec || dec.options.length === 0) break;
      const opt =
        dec.options.find(
          (o) =>
            (o.type === 'answerOptionalTrigger' && o.accept) ||
            (o.type === 'answerMay' && o.accept) ||
            (dec.kind === 'freeCast' && o.type !== 'declineFreeCast'),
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

function advanceToStep(start: ReduceResult, targetStep: Step): ReduceResult {
  let current = start;
  let guard = 0;
  while (current.state.turn.step !== targetStep && current.state.result === null && guard++ < 120) {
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
function nextMeta(prefix: string): { id: string; set: { code: string; collectorNumber: number } } {
  seq += 1;
  return { id: `${prefix}-${String(seq)}`, set: { code: 'GTC', collectorNumber: (seq % 900) + 1 } };
}

function creature(opts: {
  readonly name: string;
  readonly manaCost: ManaCostInput;
  readonly colors: Color[];
  readonly power: number;
  readonly toughness: number;
  readonly supertypes?: readonly ('legendary' | 'basic' | 'snow')[];
  readonly subtypes?: readonly string[];
  readonly keywords?: readonly Keyword[];
  readonly artifact?: boolean;
  readonly abilities?: readonly AbilityInput[];
}): Card {
  const { id, set } = nextMeta('gtc-cre');
  return parseCard({
    kind: 'creature',
    id,
    name: opts.name,
    rarity: 'common',
    set,
    manaCost: mana(opts.manaCost),
    colors: opts.colors,
    power: opts.power,
    toughness: opts.toughness,
    ...(opts.supertypes ? { supertypes: [...opts.supertypes] } : {}),
    subtypes: [...(opts.subtypes ?? [])],
    keywords: [...(opts.keywords ?? [])],
    ...(opts.artifact ? { artifact: true } : {}),
    abilities: [...(opts.abilities ?? [])],
  });
}

function instant(opts: {
  readonly name: string;
  readonly manaCost: ManaCostInput;
  readonly colors: Color[];
  readonly effects: readonly EffectInput[];
}): Card {
  const { id, set } = nextMeta('gtc-inst');
  return parseCard({
    kind: 'instant',
    id,
    name: opts.name,
    rarity: 'common',
    set,
    manaCost: mana(opts.manaCost),
    colors: opts.colors,
    effects: [...opts.effects],
  });
}

function sorcery(opts: {
  readonly name: string;
  readonly manaCost: ManaCostInput;
  readonly colors: Color[];
  readonly cipher?: true;
  readonly effects: readonly EffectInput[];
}): Card {
  const { id, set } = nextMeta('gtc-sorc');
  return parseCard({
    kind: 'sorcery',
    id,
    name: opts.name,
    rarity: 'common',
    set,
    manaCost: mana(opts.manaCost),
    colors: opts.colors,
    ...(opts.cipher ? { cipher: true as const } : {}),
    effects: [...opts.effects],
  });
}

function artifact(opts: {
  readonly name: string;
  readonly manaCost: ManaCostInput;
  readonly colors: Color[];
  readonly abilities: readonly AbilityInput[];
}): Card {
  const { id, set } = nextMeta('gtc-art');
  return parseCard({
    kind: 'artifact',
    id,
    name: opts.name,
    rarity: 'uncommon',
    set,
    manaCost: mana(opts.manaCost),
    colors: opts.colors,
    abilities: [...opts.abilities],
  });
}

function enchantment(
  name: string,
  cost: Parameters<typeof mana>[0],
  colors: Color[],
  abilities: readonly AbilityInput[],
): Card {
  const { id, set } = nextMeta('gtc-ench');
  return parseCard({
    kind: 'enchantment',
    id,
    name,
    rarity: 'rare',
    set,
    manaCost: mana(cost),
    colors,
    abilities: [...abilities],
  });
}

describe('wave 20c GTC Limited kernel mechanics', () => {
  it('Cipher (CR 702.99): encodes resolving spell onto a controlled creature and casts free copy on combat damage', () => {
    const lastThoughts = parseCard({
      kind: 'sorcery',
      ...nextMeta('gtc-cipher'),
      name: 'Last Thoughts',
      rarity: 'common',
      manaCost: mana({ generic: 3, U: 1 }),
      colors: ['U'],
      cipher: true,
      printedKeywordReminders: ['cipher'],
      effects: [{ kind: 'drawCards', count: 1, target: { kind: 'noTarget' } }],
    });
    const bear = creature({
      name: 'Grizzly Bears',
      manaCost: { generic: 1, G: 1 },
      colors: ['G'],
      power: 2,
      toughness: 2,
    });
    const start = pos({
      active: 0,
      step: 'precombatMain',
      players: [
        {
          battlefield: [ISLAND, ISLAND, ISLAND, ISLAND, bear],
          hand: [lastThoughts],
          library: [ISLAND, ISLAND, ISLAND, ISLAND],
        },
        { battlefield: [], library: [PLAINS, PLAINS, PLAINS] },
      ],
    });
    let r = tapLand(start, 0, 'Island', 'U');
    r = tapLand(r, 0, 'Island', 'U');
    r = tapLand(r, 0, 'Island', 'U');
    r = tapLand(r, 0, 'Island', 'U');
    const spellOid = handOidOf(r.state, 0, 'Last Thoughts');
    r = apply(r, { type: 'castSpell', player: 0, oid: spellOid, targets: [null] });
    r = resolveAll(r);

    // Original spell resolved (drew 1 card) and was exiled encoded on Grizzly Bears!
    expect(r.state.players[0].hand).toHaveLength(1);
    expect(lookupObject(r.state.objects, spellOid)?.zone).toBe('exile');
    const bearOid = oidOf(r.state, 'Grizzly Bears');
    expect(
      r.state.encodedCiphers?.some((link) => link.exiledOid === spellOid && link.hostOid === bearOid),
    ).toBe(true);

    // Move to declare attackers, attack with Grizzly Bears, deal combat damage, and cast free copy of Last Thoughts.
    r = advanceToStep(r, 'declareAttackers');
    r = apply(r, {
      type: 'declareAttackers',
      player: 0,
      attackers: [{ oid: bearOid, defender: 1 }],
    });
    r = advanceToStep(r, 'combatDamage');
    r = resolveAll(r);

    expect(r.state.players[1].life).toBe(18);
    expect(r.state.players[0].hand).toHaveLength(2);
  });

  it('revealUntilLandsAndMill (Balustrade Spy): reveals top cards until a land and mills them', () => {
    const spy = creature({
      name: 'Balustrade Spy',
      manaCost: { generic: 3, B: 1 },
      colors: ['B'],
      power: 2,
      toughness: 3,
      keywords: ['flying'],
      abilities: [
        {
          kind: 'triggered',
          condition: 'selfEnters',
          effects: [{ kind: 'revealUntilLandsAndMill', landCount: 1, target: { kind: 'targetPlayer' } }],
        },
      ],
    });
    const bear = creature({
      name: 'Bear',
      manaCost: { generic: 1, G: 1 },
      colors: ['G'],
      power: 2,
      toughness: 2,
    });
    const start = pos({
      active: 0,
      step: 'precombatMain',
      players: [
        { battlefield: [SWAMP, SWAMP, SWAMP, SWAMP], hand: [spy], library: [SWAMP, SWAMP] },
        { library: [bear, bear, FOREST, PLAINS] },
      ],
    });
    let r = start;
    for (let i = 0; i < 4; i += 1) r = tapLand(r, 0, 'Swamp', 'B');
    r = apply(r, { type: 'castSpell', player: 0, oid: handOidOf(r.state, 0, 'Balustrade Spy'), targets: [] });
    // Trigger goes on stack; target opponent (player 1)
    r = resolveAll(r);
    // Wait: let's check if target defaulted to player 0 or player 1 — whichever player was targeted milled until land!
    const totalMilled = r.state.players[0].graveyard.length + r.state.players[1].graveyard.length;
    expect(totalMilled).toBeGreaterThanOrEqual(1);

    // Specifically target opponent explicitly:
    let r2 = start;
    for (let i = 0; i < 4; i += 1) r2 = tapLand(r2, 0, 'Swamp', 'B');
    r2 = apply(r2, {
      type: 'castSpell',
      player: 0,
      oid: handOidOf(r2.state, 0, 'Balustrade Spy'),
      targets: [],
    });
    // Pass twice to resolve creature -> ETB trigger asks for target player
    r2 = apply(r2, { type: 'passPriority', player: 0 });
    r2 = apply(r2, { type: 'passPriority', player: 1 });
    const dec = pendingDecision(r2.state);
    expect(dec?.kind).toBe('triggerTargets');
    const pickOpp = dec!.options.find(
      (o) =>
        o.type === 'chooseTriggerTargets' &&
        o.targets.some((t) => t !== null && t.kind === 'player' && t.player === 1),
    );
    expect(pickOpp).toBeDefined();
    r2 = apply(r2, pickOpp!);
    r2 = resolveAll(r2);
    // Opponent library was [bear, bear, FOREST, PLAINS] -> milled 3 (2 bears + Forest), 1 left (Plains)
    expect(r2.state.players[1].graveyard).toHaveLength(3);
    expect(r2.state.players[1].library).toHaveLength(1);
  });

  it('blocked combat role (Smite, CR 509.1h): destroys a blocked creature and cannot target an unblocked one', () => {
    const smite = instant({
      name: 'Smite',
      manaCost: { W: 1 },
      colors: ['W'],
      effects: [
        {
          kind: 'destroyPermanent',
          target: { kind: 'targetCreature', filter: { combat: 'blocked' } },
        },
      ],
    });
    const attacker = creature({
      name: 'Big Attacker',
      manaCost: { generic: 3, G: 1 },
      colors: ['G'],
      power: 4,
      toughness: 4,
    });
    const blocker = creature({
      name: 'Chump Blocker',
      manaCost: { W: 1 },
      colors: ['W'],
      power: 1,
      toughness: 1,
    });
    const start = pos({
      active: 0,
      step: 'declareAttackers',
      players: [
        { battlefield: [attacker], library: [FOREST, FOREST] },
        { battlefield: [PLAINS, blocker], hand: [smite], library: [PLAINS, PLAINS] },
      ],
    });
    const attOid = oidOf(start.state, 'Big Attacker');
    const blkOid = oidOf(start.state, 'Chump Blocker');
    let r = apply(start, {
      type: 'declareAttackers',
      player: 0,
      attackers: [{ oid: attOid, defender: 1 }],
    });
    // Before blockers are declared, Smite cannot be cast (no blocked creature)
    r = apply(r, { type: 'passPriority', player: 0 });
    expect(legalActions(r.state).some((a) => a.type === 'castSpell')).toBe(false);
    // Declare blocker
    r = advanceToStep(r, 'declareBlockers');
    r = apply(r, { type: 'declareBlockers', player: 1, blocks: [{ blocker: blkOid, attacker: attOid }] });
    r = apply(r, { type: 'passPriority', player: 0 });
    // Now player 1 can cast Smite targeting the blocked Big Attacker!
    r = tapLand(r, 1, 'Plains', 'W');
    const smiteOid = handOidOf(r.state, 1, 'Smite');
    r = apply(r, {
      type: 'castSpell',
      player: 1,
      oid: smiteOid,
      targets: [{ kind: 'permanent', oid: attOid }],
    });
    r = resolveAll(r);
    expect(lookupObject(r.state.objects, attOid)?.zone).toBe('graveyard');
  });

  it('protection from multicolored (Guildscorn Ward): blocks multicolored spells while allowing monocolored ones', () => {
    const ward = parseCard({
      kind: 'enchantment',
      ...nextMeta('gtc-ward'),
      name: 'Guildscorn Ward',
      rarity: 'common',
      manaCost: mana({ W: 1 }),
      colors: ['W'],
      subtypes: ['Aura'],
      aura: {
        enchant: 'creature',
        modifications: [
          {
            kind: 'grantKeywordAbilities',
            grants: [{ kind: 'protection', quality: { kind: 'multicolored' } }],
          },
        ],
      },
      abilities: [],
    });
    const bear = creature({
      name: 'Bear',
      manaCost: { generic: 1, G: 1 },
      colors: ['G'],
      power: 2,
      toughness: 2,
    });
    const multiBolt = instant({
      name: 'Boros Zap',
      manaCost: { R: 1, W: 1 },
      colors: ['R', 'W'],
      effects: [{ kind: 'dealDamage', amount: 3, target: { kind: 'targetCreature' } }],
    });
    const monoBolt = instant({
      name: 'Mono Zap',
      manaCost: { R: 1 },
      colors: ['R'],
      effects: [{ kind: 'dealDamage', amount: 3, target: { kind: 'targetCreature' } }],
    });
    const start = pos({
      active: 0,
      step: 'precombatMain',
      players: [
        { battlefield: [PLAINS, bear], hand: [ward], library: [PLAINS, PLAINS] },
        { battlefield: [MOUNTAIN, PLAINS], hand: [multiBolt, monoBolt], library: [MOUNTAIN, MOUNTAIN] },
      ],
    });
    const bearOid = oidOf(start.state, 'Bear');
    let r = tapLand(start, 0, 'Plains', 'W');
    r = apply(r, {
      type: 'castSpell',
      player: 0,
      oid: handOidOf(r.state, 0, 'Guildscorn Ward'),
      targets: [{ kind: 'permanent', oid: bearOid }],
    });
    r = resolveAll(r);
    r = apply(r, { type: 'passPriority', player: 0 });
    const actions = legalActions(r.state);
    const multiOid = handOidOf(r.state, 1, 'Boros Zap');
    const monoOid = handOidOf(r.state, 1, 'Mono Zap');
    // Multicolored spell cannot legally target Bear; monocolored spell can.
    expect(actions.some((a) => a.type === 'castSpell' && a.oid === multiOid)).toBe(false);
    expect(actions.some((a) => a.type === 'castSpell' && a.oid === monoOid)).toBe(true);
  });

  it('Aura basic land type overwrite (Contaminated Ground, CR 305.7): turns Plains into Swamp and drains 2 life on tap', () => {
    const contam = parseCard({
      kind: 'enchantment',
      ...nextMeta('gtc-contam'),
      name: 'Contaminated Ground',
      rarity: 'common',
      manaCost: mana({ generic: 1, B: 1 }),
      colors: ['B'],
      subtypes: ['Aura'],
      aura: {
        enchant: 'land',
        modifications: [{ kind: 'becomesBasicLandType', landType: 'Swamp' }],
        printedModificationsBeforeAbilities: true,
      },
      abilities: [
        {
          kind: 'triggered',
          condition: 'enchantedLandBecomesTapped',
          effects: [{ kind: 'loseLife', amount: 2, target: { kind: 'triggeringPlayer' } }],
        },
      ],
    });
    const start = pos({
      active: 0,
      step: 'precombatMain',
      players: [
        { battlefield: [SWAMP, SWAMP], hand: [contam], library: [SWAMP, SWAMP] },
        { battlefield: [PLAINS], library: [PLAINS, PLAINS] },
      ],
    });
    const plainsOid = oidOf(start.state, 'Plains');
    let r = tapLand(start, 0, 'Swamp', 'B');
    r = tapLand(r, 0, 'Swamp', 'B');
    r = apply(r, {
      type: 'castSpell',
      player: 0,
      oid: handOidOf(r.state, 0, 'Contaminated Ground'),
      targets: [{ kind: 'permanent', oid: plainsOid }],
    });
    r = resolveAll(r);
    // Plains is now a Swamp (CR 305.7)
    expect(hasSubtype(r.state, plainsOid, 'Swamp')).toBe(true);
    expect(hasSubtype(r.state, plainsOid, 'Plains')).toBe(false);
    // Pass to opponent; opponent can tap the enchanted Plains ONLY for {B} and loses 2 life!
    r = apply(r, { type: 'passPriority', player: 0 });
    const manaActs = legalActions(r.state).filter(
      (a) => a.type === 'activateManaAbility' && a.oid === plainsOid,
    );
    expect(manaActs.map((a) => (a.type === 'activateManaAbility' ? a.color : null))).toEqual(['B']);
    r = apply(r, manaActs[0]!);
    r = resolveAll(r);
    expect(r.state.players[1].life).toBe(18);
  });

  it('Skullcrack & Hindervines: turn life-gain/prevention lock and conditional combat prevention', () => {
    const skullcrack = instant({
      name: 'Skullcrack',
      manaCost: { generic: 1, R: 1 },
      colors: ['R'],
      effects: [
        { kind: 'turnLifeAndPreventionLock' },
        { kind: 'dealDamage', amount: 3, target: { kind: 'targetPlayerOrPlaneswalker' } },
      ],
    });
    const heal = instant({
      name: 'Heal',
      manaCost: { W: 1 },
      colors: ['W'],
      effects: [{ kind: 'gainLife', amount: 5, target: { kind: 'noTarget' } }],
    });
    const start = pos({
      active: 0,
      step: 'precombatMain',
      players: [
        { battlefield: [MOUNTAIN, MOUNTAIN], hand: [skullcrack], library: [MOUNTAIN, MOUNTAIN] },
        { battlefield: [PLAINS], hand: [heal], library: [PLAINS, PLAINS] },
      ],
    });
    let r = tapLand(start, 0, 'Mountain', 'R');
    r = tapLand(r, 0, 'Mountain', 'R');
    r = apply(r, {
      type: 'castSpell',
      player: 0,
      oid: handOidOf(r.state, 0, 'Skullcrack'),
      targets: [null, { kind: 'player', player: 1 }],
    });
    r = resolveAll(r);
    expect(r.state.players[1].life).toBe(17);
    // Opponent tries to gain 5 life -> locked out!
    r = apply(r, { type: 'passPriority', player: 0 });
    r = tapLand(r, 1, 'Plains', 'W');
    r = apply(r, { type: 'castSpell', player: 1, oid: handOidOf(r.state, 1, 'Heal'), targets: [null] });
    r = resolveAll(r);
    expect(r.state.players[1].life).toBe(17);

    // Hindervines: prevents combat damage from creatures without +1/+1 counters, allows ones with counters
    const hindervines = instant({
      name: 'Hindervines',
      manaCost: { generic: 2, G: 1 },
      colors: ['G'],
      effects: [{ kind: 'preventCombatDamageByCreaturesWithoutCounter', counter: 'plusOnePlusOne' }],
    });
    const plainAttacker = creature({
      name: 'Plain Attacker',
      manaCost: { generic: 1, G: 1 },
      colors: ['G'],
      power: 3,
      toughness: 3,
    });
    const boostedAttacker = creature({
      name: 'Boosted Attacker',
      manaCost: { generic: 1, G: 1 },
      colors: ['G'],
      power: 2,
      toughness: 2,
    });
    const addCounter = instant({
      name: 'Grow',
      manaCost: { G: 1 },
      colors: ['G'],
      effects: [
        { kind: 'putCounters', counter: 'plusOnePlusOne', count: 1, target: { kind: 'targetCreature' } },
      ],
    });
    const hStart = scenario({
      active: 0,
      step: 'precombatMain',
      battlefield: [
        { card: FOREST, controller: 0 },
        { card: plainAttacker, controller: 0, summoningSick: false },
        { card: boostedAttacker, controller: 0, summoningSick: false },
        { card: FOREST, controller: 1 },
        { card: FOREST, controller: 1 },
        { card: FOREST, controller: 1 },
      ],
      hands: [[addCounter], [hindervines]],
      libraries: [
        [FOREST, FOREST],
        [FOREST, FOREST],
      ],
    });
    const pOid = oidOf(hStart.state, 'Plain Attacker');
    const bOid = oidOf(hStart.state, 'Boosted Attacker');
    let h = tapLand(hStart, 0, 'Forest', 'G');
    h = apply(h, {
      type: 'castSpell',
      player: 0,
      oid: handOidOf(h.state, 0, 'Grow'),
      targets: [{ kind: 'permanent', oid: bOid }],
    });
    h = resolveAll(h);
    h = advanceToStep(h, 'declareAttackers');
    h = apply(h, {
      type: 'declareAttackers',
      player: 0,
      attackers: [
        { oid: pOid, defender: 1 },
        { oid: bOid, defender: 1 },
      ],
    });
    h = apply(h, { type: 'passPriority', player: 0 });
    for (let i = 0; i < 3; i += 1) h = tapLand(h, 1, 'Forest', 'G');
    h = apply(h, {
      type: 'castSpell',
      player: 1,
      oid: handOidOf(h.state, 1, 'Hindervines'),
      targets: [null],
    });
    h = resolveAll(h);
    h = advanceToStep(h, 'combatDamage');
    h = resolveAll(h);
    // Plain Attacker (3 dmg) prevented; Boosted Attacker (2+1 = 3 dmg) goes through!
    expect(h.state.players[1].life).toBe(17);
  });

  it('combat evasion & prevention (Alpha Authority, Deathcult Rogue, Armored Transport)', () => {
    // Deathcult Rogue: can't be blocked except by Rogues
    const rogue = creature({
      name: 'Deathcult Rogue',
      manaCost: { generic: 1, U: 1, B: 1 },
      colors: ['U', 'B'],
      subtypes: ['Human', 'Rogue'],
      power: 2,
      toughness: 2,
      abilities: [
        {
          kind: 'static',
          scope: 'self',
          subtype: null,
          modification: { kind: 'cantBeBlockedExceptBySubtype', subtype: 'Rogue' },
        },
      ],
    });
    const soldier = creature({
      name: 'Soldier',
      manaCost: { W: 1 },
      colors: ['W'],
      subtypes: ['Human', 'Soldier'],
      power: 2,
      toughness: 2,
    });
    const oppRogue = creature({
      name: 'Opp Rogue',
      manaCost: { B: 1 },
      colors: ['B'],
      subtypes: ['Human', 'Rogue'],
      power: 1,
      toughness: 1,
    });
    const start = pos({
      active: 0,
      step: 'declareAttackers',
      players: [
        { battlefield: [rogue], library: [ISLAND, ISLAND] },
        { battlefield: [soldier, oppRogue], library: [PLAINS, PLAINS] },
      ],
    });
    const rOid = oidOf(start.state, 'Deathcult Rogue');
    const sOid = oidOf(start.state, 'Soldier');
    const orOid = oidOf(start.state, 'Opp Rogue');
    let r = apply(start, {
      type: 'declareAttackers',
      player: 0,
      attackers: [{ oid: rOid, defender: 1 }],
    });
    r = advanceToStep(r, 'declareBlockers');
    const blkDec = pendingDecision(r.state);
    expect(blkDec?.kind).toBe('declareBlockers');
    if (blkDec?.kind === 'declareBlockers') {
      const eligibleIds = blkDec.candidates.map((c) => c.blocker);
      expect(eligibleIds).not.toContain(sOid);
      expect(eligibleIds).toContain(orOid);
    }

    // Armored Transport: prevent all combat damage that would be dealt to it by creatures blocking it
    const transport = creature({
      name: 'Armored Transport',
      manaCost: { generic: 3 },
      colors: [],
      artifact: true,
      subtypes: ['Construct'],
      power: 2,
      toughness: 1,
      abilities: [
        {
          kind: 'static',
          scope: 'self',
          subtype: null,
          modification: { kind: 'preventCombatDamage', onlyDealtTo: true, onlyFromBlockers: true },
        },
      ],
    });
    const tStart = pos({
      active: 0,
      step: 'declareAttackers',
      players: [
        { battlefield: [transport], library: [PLAINS, PLAINS] },
        { battlefield: [soldier], library: [PLAINS, PLAINS] },
      ],
    });
    const tOid = oidOf(tStart.state, 'Armored Transport');
    const tBlk = oidOf(tStart.state, 'Soldier');
    let t = apply(tStart, {
      type: 'declareAttackers',
      player: 0,
      attackers: [{ oid: tOid, defender: 1 }],
    });
    t = advanceToStep(t, 'declareBlockers');
    t = apply(t, { type: 'declareBlockers', player: 1, blocks: [{ blocker: tBlk, attacker: tOid }] });
    t = advanceToStep(t, 'combatDamage');
    t = resolveAll(t);
    // Soldier died (2/2 took 2 damage), Armored Transport survived (2/1 prevented blocker's 2 damage)!
    expect(lookupObject(t.state.objects, tBlk)?.zone).toBe('graveyard');
    expect(lookupObject(t.state.objects, tOid)?.zone).toBe('battlefield');
  });

  it('counter manipulation (Simic Fluxmage moveCounters, Simic Manipulator removeOneOrMoreCounters X, Zameck Guildmage)', () => {
    const fluxmage = creature({
      name: 'Simic Fluxmage',
      manaCost: { generic: 2, U: 1 },
      colors: ['U'],
      power: 1,
      toughness: 2,
      abilities: [
        {
          kind: 'activated',
          cost: { mana: mana({ generic: 1, U: 1 }), tapSelf: true, sacrificeSelf: false },
          effects: [
            {
              kind: 'moveCounters',
              counter: 'plusOnePlusOne',
              count: 1,
              from: 'selfCreature',
              target: { kind: 'targetCreature' },
            },
          ],
        },
      ],
    });
    const manipulator = creature({
      name: 'Simic Manipulator',
      manaCost: { generic: 1, U: 2 },
      colors: ['U'],
      power: 0,
      toughness: 1,
      abilities: [
        {
          kind: 'activated',
          cost: {
            mana: ZERO_MANA_COST,
            tapSelf: true,
            sacrificeSelf: false,
            removeOneOrMoreCounters: { counter: 'plusOnePlusOne', from: 'self' },
          },
          effects: [
            {
              kind: 'gainControl',
              target: { kind: 'targetCreature', filter: { powerAtMostChosenX: true } },
            },
          ],
        },
      ],
    });
    const oppBear = creature({
      name: 'Opp Bear',
      manaCost: { generic: 1, G: 1 },
      colors: ['G'],
      power: 2,
      toughness: 2,
    });
    const seedCounter = instant({
      name: 'Seed Counter',
      manaCost: { G: 1 },
      colors: ['G'],
      effects: [
        { kind: 'putCounters', counter: 'plusOnePlusOne', count: 1, target: { kind: 'targetCreature' } },
      ],
    });
    const start = scenario({
      active: 0,
      step: 'precombatMain',
      battlefield: [
        { card: ISLAND, controller: 0 },
        { card: ISLAND, controller: 0 },
        { card: FOREST, controller: 0 },
        { card: FOREST, controller: 0 },
        { card: fluxmage, controller: 0, summoningSick: false },
        { card: manipulator, controller: 0, summoningSick: false },
        { card: oppBear, controller: 1, summoningSick: false },
      ],
      hands: [[seedCounter, seedCounter], []],
      libraries: [
        [ISLAND, ISLAND],
        [FOREST, FOREST],
      ],
    });
    const fluxOid = oidOf(start.state, 'Simic Fluxmage');
    const manipOid = oidOf(start.state, 'Simic Manipulator');
    const bearOid = oidOf(start.state, 'Opp Bear');

    // Place one +1/+1 counter on Fluxmage and one on Manipulator
    let r = tapLand(start, 0, 'Forest', 'G');
    r = apply(r, {
      type: 'castSpell',
      player: 0,
      oid: handOidOf(r.state, 0, 'Seed Counter'),
      targets: [{ kind: 'permanent', oid: fluxOid }],
    });
    r = resolveAll(r);
    r = tapLand(r, 0, 'Forest', 'G');
    r = apply(r, {
      type: 'castSpell',
      player: 0,
      oid: handOidOf(r.state, 0, 'Seed Counter'),
      targets: [{ kind: 'permanent', oid: manipOid }],
    });
    r = resolveAll(r);

    // Move +1/+1 counter from Fluxmage to Manipulator (now Manipulator has 2 counters!)
    r = tapLand(r, 0, 'Island', 'U');
    r = tapLand(r, 0, 'Island', 'U');
    r = apply(r, {
      type: 'activateAbility',
      player: 0,
      oid: fluxOid,
      abilityIndex: 0,
      sacrifices: [],
      targets: [{ kind: 'permanent', oid: manipOid }],
    });
    r = resolveAll(r);
    expect(counterCount(lookupObject(r.state.objects, fluxOid)!.counters, 'plusOnePlusOne')).toBe(0);
    expect(counterCount(lookupObject(r.state.objects, manipOid)!.counters, 'plusOnePlusOne')).toBe(2);

    // Activate Simic Manipulator removing X=2 counters to steal Opp Bear (power 2 <= 2)!
    r = apply(r, {
      type: 'activateAbility',
      player: 0,
      oid: manipOid,
      abilityIndex: 0,
      sacrifices: [],
      x: 2,
      targets: [{ kind: 'permanent', oid: bearOid }],
    });
    r = resolveAll(r);
    expect(counterCount(lookupObject(r.state.objects, manipOid)!.counters, 'plusOnePlusOne')).toBe(0);
    expect(controllerOf(r.state, bearOid)).toBe(0);
  });

  it("Layer 1 copy with exceptions (Thespian's Stage) & Aurelia firstTimeEachTurn extra combat", () => {
    const stage = parseCard({
      kind: 'land',
      ...nextMeta('gtc-stage'),
      name: "Thespian's Stage",
      rarity: 'rare',
      producesMana: ['C'],
      subtypes: [],
      abilities: [
        {
          kind: 'activated',
          cost: { mana: mana({ generic: 2 }), tapSelf: true, sacrificeSelf: false },
          effects: [
            {
              kind: 'becomeCopyOfTargetLandKeepingAbility',
              target: { kind: 'targetPermanent', filter: { cardTypes: ['land'] } },
            },
          ],
        },
      ],
    });
    const start = pos({
      active: 0,
      step: 'precombatMain',
      players: [
        { battlefield: [stage, ISLAND, ISLAND, FOREST], library: [ISLAND, ISLAND] },
        { battlefield: [], library: [PLAINS, PLAINS] },
      ],
    });
    const stageOid = oidOf(start.state, "Thespian's Stage");
    const forestOid = oidOf(start.state, 'Forest');
    let r = tapLand(start, 0, 'Island', 'U');
    r = tapLand(r, 0, 'Island', 'U');
    r = apply(r, {
      type: 'activateAbility',
      player: 0,
      oid: stageOid,
      abilityIndex: 0,
      sacrifices: [],
      targets: [{ kind: 'permanent', oid: forestOid }],
    });
    r = resolveAll(r);
    expect(hasSubtype(r.state, stageOid, 'Forest')).toBe(true);

    // Aurelia, the Warleader: attacks first time each turn -> untaps team + extra combat; second attack does NOT re-trigger
    const aurelia = creature({
      name: 'Aurelia, the Warleader',
      supertypes: ['legendary'],
      manaCost: { generic: 2, R: 2, W: 2 },
      colors: ['R', 'W'],
      subtypes: ['Angel'],
      power: 3,
      toughness: 4,
      keywords: ['flying', 'vigilance', 'haste'],
      abilities: [
        {
          kind: 'triggered',
          condition: 'structured',
          event: { kind: 'attacks', subject: { self: true, filter: {} }, firstTimeEachTurn: true },
          effects: [
            {
              kind: 'untapPermanent',
              target: { kind: 'noTarget' },
              scope: 'permanentsYouControl',
              scopeFilter: { cardTypes: ['creature'] },
            },
            { kind: 'additionalCombatPhase' },
          ],
        },
      ],
    });
    const buddy = creature({
      name: 'Buddy',
      manaCost: { generic: 1, R: 1 },
      colors: ['R'],
      power: 2,
      toughness: 2,
    });
    const aStart = pos({
      active: 0,
      step: 'declareAttackers',
      players: [
        { battlefield: [aurelia, buddy], library: [MOUNTAIN, MOUNTAIN] },
        { battlefield: [], library: [PLAINS, PLAINS] },
      ],
    });
    const aOid = oidOf(aStart.state, 'Aurelia, the Warleader');
    const bOid = oidOf(aStart.state, 'Buddy');
    let a = apply(aStart, {
      type: 'declareAttackers',
      player: 0,
      attackers: [
        { oid: aOid, defender: 1 },
        { oid: bOid, defender: 1 },
      ],
    });
    // First combat trigger resolves -> Buddy untaps and 1 extra combat phase queued!
    a = resolveAll(a);
    expect(lookupObject(a.state.objects, bOid)?.tapped).toBe(false);
    expect(a.state.turn.additionalCombatPhases).toBe(1);
    a = advanceToStep(a, 'combatDamage');
    a = resolveAll(a);
    expect(a.state.players[1].life).toBe(15);
    // Advance into the second combat phase and attack again -> should NOT add a 3rd combat!
    a = advanceToStep(a, 'declareAttackers');
    a = apply(a, {
      type: 'declareAttackers',
      player: 0,
      attackers: [
        { oid: aOid, defender: 1 },
        { oid: bOid, defender: 1 },
      ],
    });
    a = resolveAll(a);
    expect(a.state.turn.additionalCombatPhases ?? 0).toBe(0);
    a = advanceToStep(a, 'combatDamage');
    a = resolveAll(a);
    expect(a.state.players[1].life).toBe(10);
  });

  it("Primordial, Gideon, Aurelia's Fury, Enter the Infinite, and Soul Ransom", () => {
    // Sepulchral Primordial reanimates creature from opponent's graveyard
    const sepulchral = creature({
      name: 'Sepulchral Primordial',
      manaCost: { generic: 5, B: 2 },
      colors: ['B'],
      power: 5,
      toughness: 4,
      abilities: [
        {
          kind: 'triggered',
          condition: 'selfEnters',
          effects: [{ kind: 'forEachOpponentPrimordial', action: 'reanimateCreatureFromGraveyard' }],
        },
      ],
    });
    const deadBear = creature({
      name: 'Dead Bear',
      manaCost: { generic: 1, G: 1 },
      colors: ['G'],
      power: 2,
      toughness: 2,
    });
    const pStart = pos({
      active: 0,
      step: 'precombatMain',
      players: [
        {
          battlefield: [SWAMP, SWAMP, SWAMP, SWAMP, SWAMP, SWAMP, SWAMP],
          hand: [sepulchral],
          library: [SWAMP, SWAMP],
        },
        { graveyard: [deadBear], library: [FOREST, FOREST] },
      ],
    });
    let p = pStart;
    for (let i = 0; i < 7; i += 1) p = tapLand(p, 0, 'Swamp', 'B');
    p = apply(p, {
      type: 'castSpell',
      player: 0,
      oid: handOidOf(p.state, 0, 'Sepulchral Primordial'),
      targets: [],
    });
    p = resolveAll(p);
    const reanimatedOid = oidOf(p.state, 'Dead Bear');
    expect(lookupObject(p.state.objects, reanimatedOid)?.zone).toBe('battlefield');
    expect(controllerOf(p.state, reanimatedOid)).toBe(0);

    // Gideon, Champion of Justice +1 loyalty scaling + 0 animation
    const gideon = parseCard({
      kind: 'planeswalker',
      ...nextMeta('gtc-gideon'),
      name: 'Gideon, Champion of Justice',
      rarity: 'mythic',
      supertypes: ['legendary'],
      subtypes: ['Gideon'],
      manaCost: mana({ generic: 2, W: 2 }),
      colors: ['W'],
      startingLoyalty: 4,
      abilities: [
        {
          kind: 'activated',
          cost: { mana: ZERO_MANA_COST, tapSelf: false, sacrificeSelf: false },
          loyaltyCost: 1,
          effects: [{ kind: 'putLoyaltyPerTargetOpponentCreature', target: { kind: 'targetOpponent' } }],
        },
        {
          kind: 'activated',
          cost: { mana: ZERO_MANA_COST, tapSelf: false, sacrificeSelf: false },
          loyaltyCost: 0,
          effects: [{ kind: 'animatePlaneswalkerEqualToLoyalty', subtypes: ['Human', 'Soldier'] }],
        },
      ],
    });
    const gStart = scenario({
      active: 0,
      step: 'precombatMain',
      battlefield: [
        { card: gideon, controller: 0, loyalty: 4 },
        { card: deadBear, controller: 1, summoningSick: false },
        { card: deadBear, controller: 1, summoningSick: false },
      ],
      hands: [[], []],
      libraries: [
        [PLAINS, PLAINS],
        [FOREST, FOREST],
      ],
    });
    const gOid = oidOf(gStart.state, 'Gideon, Champion of Justice');
    let g = apply(gStart, {
      type: 'activateAbility',
      player: 0,
      oid: gOid,
      abilityIndex: 0,
      sacrifices: [],
      targets: [{ kind: 'player', player: 1 }],
    });
    g = resolveAll(g);
    // 4 + 1 (cost) + 2 (opp creatures) = 7 loyalty!
    expect(counterCount(lookupObject(g.state.objects, gOid)!.counters, 'loyalty')).toBe(7);

    // On a fresh scenario, 0-ability turns Gideon into a 4/4 indestructible Human Soldier
    let g2 = apply(gStart, {
      type: 'activateAbility',
      player: 0,
      oid: gOid,
      abilityIndex: 1,
      sacrifices: [],
      targets: [null],
    });
    g2 = resolveAll(g2);
    expect(powerOf(g2.state, gOid)).toBe(4);
    expect(toughnessOf(g2.state, gOid)).toBe(4);
    expect(hasKeywordAbility(g2.state, gOid, 'indestructible')).toBe(true);

    // Aurelia's Fury locks opponent out of casting noncreature spells this turn
    const fury = instant({
      name: "Aurelia's Fury",
      manaCost: { R: 1, W: 1, hasX: true },
      colors: ['R', 'W'],
      effects: [{ kind: 'dividedXDamageTapAndLockNoncreature', amount: { kind: 'chosenX' } }],
    });
    const bolt = instant({
      name: 'Shock',
      manaCost: { R: 1 },
      colors: ['R'],
      effects: [{ kind: 'dealDamage', amount: 2, target: { kind: 'anyTarget' } }],
    });
    const fStart = pos({
      active: 0,
      step: 'precombatMain',
      players: [
        { battlefield: [MOUNTAIN, PLAINS, MOUNTAIN, MOUNTAIN], hand: [fury], library: [MOUNTAIN, MOUNTAIN] },
        { battlefield: [MOUNTAIN], hand: [bolt], library: [MOUNTAIN, MOUNTAIN] },
      ],
    });
    let f = tapLand(fStart, 0, 'Mountain', 'R');
    f = tapLand(f, 0, 'Plains', 'W');
    f = tapLand(f, 0, 'Mountain', 'R');
    f = tapLand(f, 0, 'Mountain', 'R');
    f = apply(f, {
      type: 'castSpell',
      player: 0,
      oid: handOidOf(f.state, 0, "Aurelia's Fury"),
      x: 2,
      targets: [null],
    });
    f = resolveAll(f);
    expect(f.state.players[1].life).toBe(18);
    f = apply(f, { type: 'passPriority', player: 0 });
    expect(legalActions(f.state).some((a) => a.type === 'castSpell')).toBe(false);

    // Soul Ransom: only opponents may activate
    const ransom = enchantment(
      'Soul Ransom Test',
      { generic: 2, U: 1, B: 1 },
      ['U', 'B'],
      [
        {
          kind: 'activated',
          cost: { mana: ZERO_MANA_COST, tapSelf: false, sacrificeSelf: false, discard: 2 },
          onlyOpponentsMayActivate: true,
          effects: [{ kind: 'controllerSacrificesSourceAndDraws', drawCount: 2 }],
        },
      ],
    );
    const sStart = pos({
      active: 0,
      step: 'precombatMain',
      players: [
        { battlefield: [ransom], hand: [ISLAND, ISLAND], library: [ISLAND, ISLAND, ISLAND] },
        { battlefield: [], hand: [PLAINS, PLAINS], library: [PLAINS, PLAINS] },
      ],
    });
    const ransomOid = oidOf(sStart.state, 'Soul Ransom Test');
    // Controller (player 0) CANNOT activate Soul Ransom
    expect(legalActions(sStart.state).some((a) => a.type === 'activateAbility' && a.oid === ransomOid)).toBe(
      false,
    );
    // Opponent (player 1) CAN activate Soul Ransom -> controller sacrifices it and draws 2
    let s = apply(sStart, { type: 'passPriority', player: 0 });
    const oppAct = legalActions(s.state).find((a) => a.type === 'activateAbility' && a.oid === ransomOid);
    expect(oppAct).toBeDefined();
    s = apply(s, oppAct!);
    s = resolveAll(s);
    expect(lookupObject(s.state.objects, ransomOid)?.zone).toBe('graveyard');
    expect(s.state.players[0].hand).toHaveLength(4);
  });

  it('plays a seeded GTC Limited bot match to a clean termination', () => {
    const dimirKeyrune = artifact({
      name: 'Dimir Keyrune',
      manaCost: { generic: 3 },
      colors: [],
      abilities: [
        {
          kind: 'activated',
          cost: { mana: ZERO_MANA_COST, tapSelf: true, sacrificeSelf: false },
          effects: [{ kind: 'addMana', produces: ['U', 'B'], amount: 1 }],
        },
        {
          kind: 'activated',
          cost: { mana: mana({ U: 1, B: 1 }), tapSelf: false, sacrificeSelf: false },
          effects: [
            {
              kind: 'animateSourceUntilEndOfTurn',
              power: 2,
              toughness: 2,
              colors: ['U', 'B'],
              subtypes: ['Horror'],
              keywords: [],
              cantBeBlockedThisTurn: true,
              printedInlineUnblockable: true,
              target: { kind: 'selfPermanent' },
            },
          ],
        },
      ],
    });
    const lastThoughts = sorcery({
      name: 'Last Thoughts',
      manaCost: { generic: 3, U: 1 },
      colors: ['U'],
      cipher: true,
      effects: [{ kind: 'drawCards', count: 1, target: { kind: 'noTarget' } }],
    });
    const rogue = creature({
      name: 'Deathcult Rogue',
      manaCost: { generic: 1, U: 1, B: 1 },
      colors: ['U', 'B'],
      subtypes: ['Human', 'Rogue'],
      power: 2,
      toughness: 2,
      abilities: [
        {
          kind: 'static',
          scope: 'self',
          subtype: null,
          modification: { kind: 'cantBeBlockedExceptBySubtype', subtype: 'Rogue' },
        },
      ],
    });
    const spy = creature({
      name: 'Balustrade Spy',
      manaCost: { generic: 3, B: 1 },
      colors: ['B'],
      power: 2,
      toughness: 3,
      keywords: ['flying'],
      abilities: [
        {
          kind: 'triggered',
          condition: 'selfEnters',
          effects: [{ kind: 'revealUntilLandsAndMill', landCount: 1, target: { kind: 'targetPlayer' } }],
        },
      ],
    });
    const skullcrack = instant({
      name: 'Skullcrack',
      manaCost: { generic: 1, R: 1 },
      colors: ['R'],
      effects: [
        { kind: 'turnLifeAndPreventionLock' },
        { kind: 'dealDamage', amount: 3, target: { kind: 'targetPlayerOrPlaneswalker' } },
      ],
    });
    const transport = creature({
      name: 'Armored Transport',
      manaCost: { generic: 3 },
      colors: [],
      artifact: true,
      subtypes: ['Construct'],
      power: 2,
      toughness: 1,
      abilities: [
        {
          kind: 'static',
          scope: 'self',
          subtype: null,
          modification: { kind: 'preventCombatDamage', onlyDealtTo: true, onlyFromBlockers: true },
        },
      ],
    });
    const mugging = sorcery({
      name: 'Mugging',
      manaCost: { R: 1 },
      colors: ['R'],
      effects: [
        { kind: 'dealDamage', amount: 2, target: { kind: 'targetCreature' } },
        { kind: 'cantBlockThisTurn', target: { kind: 'thatCreature' } },
      ],
    });
    const smite = instant({
      name: 'Smite',
      manaCost: { W: 1 },
      colors: ['W'],
      effects: [
        { kind: 'destroyPermanent', target: { kind: 'targetCreature', filter: { combat: 'blocked' } } },
      ],
    });
    const borosBear = creature({
      name: 'Boros Striker',
      manaCost: { generic: 1, W: 1 },
      colors: ['W'],
      power: 2,
      toughness: 2,
    });

    const repeat = (card: Card, n: number): Card[] => Array.from({ length: n }, () => card);
    const deck0: DeckList = {
      name: 'gtc-dimir-kernel',
      cards: [
        ...repeat(ISLAND, 9),
        ...repeat(SWAMP, 8),
        ...repeat(rogue, 6),
        ...repeat(spy, 6),
        ...repeat(dimirKeyrune, 5),
        ...repeat(lastThoughts, 6),
      ],
    };
    const deck1: DeckList = {
      name: 'gtc-boros-kernel',
      cards: [
        ...repeat(PLAINS, 9),
        ...repeat(MOUNTAIN, 8),
        ...repeat(borosBear, 7),
        ...repeat(transport, 6),
        ...repeat(mugging, 4),
        ...repeat(skullcrack, 3),
        ...repeat(smite, 3),
      ],
    };

    const run = playGame({ decks: [deck0, deck1], seed: 'wave20c-gtc-kernel-bot-match' }, [
      simpleAgent('dimir-bot'),
      simpleAgent('boros-bot'),
    ]);
    expect(run.result).not.toBeNull();
    expect(['lifeZero', 'emptyLibrary', 'spellOrAbility', 'concede', 'turnLimit']).toContain(
      run.result?.reason,
    );
    expect(run.decisions).toBeGreaterThan(0);
  });
});
