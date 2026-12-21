import { describe, expect, it } from 'vitest';
import {
  mana,
  parseCard,
  withRenderedOracleText,
  type Card,
  type CreatureCard,
  type EnchantmentCard,
  type InstantCard,
  type LandCard,
  type SorceryCard,
} from '@mtg/dsl';
import {
  lookupObject,
  pendingDecision,
  playGame,
  reduce,
  scenario,
  simpleAgent,
  type GameState,
} from '../src';
import { landPlaysAllowed } from '../src/player-rules';
import { landProducesOnBattlefield } from '../src/mana';
import { hasKeyword, hasSubtype, powerOf, toughnessOf } from '../src/layers';
import { satisfiesTargetFilter } from '../src/target-filter';
import { canBlock } from '../src/combat';

function makeCard<T extends Record<string, unknown>>(input: T): Card {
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

const PLAINS = makeCard({
  id: 'w18g-plains',
  set: { code: 'W18', collectorNumber: 1 },
  rarity: 'common',
  kind: 'land',
  name: 'Plains',
  basicLandType: 'Plains',
  supertypes: ['basic'],
  producesMana: ['W'],
}) as LandCard;

const ISLAND = makeCard({
  id: 'w18g-island',
  set: { code: 'W18', collectorNumber: 2 },
  rarity: 'common',
  kind: 'land',
  name: 'Island',
  basicLandType: 'Island',
  supertypes: ['basic'],
  producesMana: ['U'],
}) as LandCard;

const BEAR = makeCard({
  id: 'w18g-bear',
  set: { code: 'W18', collectorNumber: 3 },
  rarity: 'common',
  kind: 'creature',
  name: 'Runebear',
  manaCost: mana({ generic: 1, G: 1 }),
  colors: ['G'],
  subtypes: ['Bear'],
  power: 2,
  toughness: 2,
}) as CreatureCard;

const FLYER = makeCard({
  id: 'w18g-flyer',
  set: { code: 'W18', collectorNumber: 4 },
  rarity: 'common',
  kind: 'creature',
  name: 'Sky Drake',
  manaCost: mana({ generic: 3, U: 1 }),
  colors: ['U'],
  subtypes: ['Drake'],
  power: 3,
  toughness: 3,
  keywords: ['flying'],
}) as CreatureCard;

const DEFENDER_WALL = makeCard({
  id: 'w18g-wall',
  set: { code: 'W18', collectorNumber: 5 },
  rarity: 'common',
  kind: 'creature',
  name: 'Stone Wall',
  manaCost: mana({ generic: 1, W: 1 }),
  colors: ['W'],
  subtypes: ['Wall'],
  power: 0,
  toughness: 4,
  keywordAbilities: [{ kind: 'defender' }],
}) as CreatureCard;

const DARKSTEEL_LAND = makeCard({
  id: 'w18g-citadel',
  set: { code: 'W18', collectorNumber: 6 },
  rarity: 'uncommon',
  kind: 'land',
  name: 'Indestructible Artifact Land',
  artifact: true,
  keywordAbilities: [{ kind: 'indestructible' }],
  producesMana: ['C'],
}) as LandCard;

const URBORG_LIKE = makeCard({
  id: 'w18g-urborg',
  set: { code: 'W18', collectorNumber: 7 },
  rarity: 'rare',
  kind: 'land',
  name: 'Swamp-Maker',
  supertypes: ['legendary'],
  producesMana: [],
  eachLandIsAlsoBasicLandType: 'Swamp',
}) as LandCard;

const CANT_PLAY_LANDS = makeCard({
  id: 'w18g-mine',
  set: { code: 'W18', collectorNumber: 8 },
  rarity: 'rare',
  kind: 'enchantment',
  name: 'No-Land Mine',
  manaCost: mana({ generic: 3, R: 1 }),
  colors: ['R'],
  abilities: [{ kind: 'staticPlayerRule', players: 'controller', rule: 'cantPlayLands' }],
}) as EnchantmentCard;

const HUSHWING_LIKE = makeCard({
  id: 'w18g-hushwing',
  set: { code: 'W18', collectorNumber: 9 },
  rarity: 'rare',
  kind: 'creature',
  name: 'Quiet Bird',
  manaCost: mana({ generic: 2, W: 1 }),
  colors: ['W'],
  subtypes: ['Hippogriff'],
  power: 2,
  toughness: 1,
  keywords: ['flying'],
  keywordAbilities: [{ kind: 'flash' }],
  abilities: [{ kind: 'staticGameRule', rule: 'creaturesEnteringDontTrigger' }],
}) as CreatureCard;

const ETB_LIFEGUARD = makeCard({
  id: 'w18g-lifeguard',
  set: { code: 'W18', collectorNumber: 10 },
  rarity: 'common',
  kind: 'creature',
  name: 'ETB Healer',
  manaCost: mana({ generic: 1, W: 1 }),
  colors: ['W'],
  subtypes: ['Cleric'],
  power: 1,
  toughness: 1,
  abilities: [
    {
      kind: 'triggered',
      condition: 'selfEnters',
      effects: [{ kind: 'gainLife', amount: 3, target: { kind: 'noTarget' } }],
    },
  ],
}) as CreatureCard;

const RHINO_LIKE = makeCard({
  id: 'w18g-rhino',
  set: { code: 'W18', collectorNumber: 11 },
  rarity: 'common',
  kind: 'creature',
  name: 'Lone Blocker Rhino',
  manaCost: mana({ generic: 3, G: 2 }),
  colors: ['G'],
  subtypes: ['Rhino'],
  power: 4,
  toughness: 4,
  abilities: [{ kind: 'static', scope: 'self', modification: { kind: 'cantBeBlockedByMoreThanOne' } }],
}) as CreatureCard;

const FROGIFY = makeCard({
  id: 'w18g-frogify',
  set: { code: 'W18', collectorNumber: 12 },
  rarity: 'uncommon',
  kind: 'instant',
  name: 'Frogify',
  manaCost: mana({ generic: 1, U: 1 }),
  colors: ['U'],
  effects: [
    {
      kind: 'transformCreatureUntilEndOfTurn',
      colors: ['U'],
      subtypes: ['Frog'],
      power: 1,
      toughness: 1,
      target: { kind: 'targetCreature' },
    },
  ],
}) as InstantCard;

const RESET_ANGEL = makeCard({
  id: 'w18g-reset-angel',
  set: { code: 'W18', collectorNumber: 13 },
  rarity: 'rare',
  kind: 'creature',
  name: 'Reset Angel',
  manaCost: mana({ generic: 5, W: 2 }),
  colors: ['W'],
  subtypes: ['Angel'],
  power: 4,
  toughness: 4,
  keywords: ['flying'],
  abilities: [
    {
      kind: 'triggered',
      condition: 'selfEnters',
      interveningIf: { kind: 'controllerLifeBelowStarting' },
      effects: [{ kind: 'setLife', amount: 1, startingLife: true }],
    },
  ],
}) as CreatureCard;

const CAST_SECOND_SPELL = makeCard({
  id: 'w18g-second',
  set: { code: 'W18', collectorNumber: 14 },
  rarity: 'uncommon',
  kind: 'creature',
  name: 'Second Spell Angel',
  manaCost: mana({ generic: 2, U: 1 }),
  colors: ['U'],
  subtypes: ['Angel'],
  power: 4,
  toughness: 4,
  keywords: ['flying'],
  castingRestriction: { kind: 'onlyIf', condition: { kind: 'controllerCastSpellThisTurn' } },
}) as CreatureCard;

const GRANT_CONVOKE = makeCard({
  id: 'w18g-engineer',
  set: { code: 'W18', collectorNumber: 15 },
  rarity: 'rare',
  kind: 'creature',
  name: 'Artifact Convoker',
  manaCost: mana({ generic: 1, U: 1 }),
  colors: ['U'],
  subtypes: ['Artificer'],
  power: 1,
  toughness: 3,
  grantConvoke: { spellTypes: 'artifact' },
}) as CreatureCard;

const ARTIFACT_BODY = makeCard({
  id: 'w18g-golem',
  set: { code: 'W18', collectorNumber: 16 },
  rarity: 'common',
  kind: 'creature',
  artifact: true,
  name: 'Iron Construct',
  manaCost: mana({ generic: 2 }),
  colors: [],
  subtypes: ['Construct'],
  power: 2,
  toughness: 2,
}) as CreatureCard;

const CLEAR_DEFENDER = makeCard({
  id: 'w18g-clear',
  set: { code: 'W18', collectorNumber: 17 },
  rarity: 'common',
  kind: 'sorcery',
  name: 'Break Wall',
  manaCost: mana({ R: 1 }),
  colors: ['R'],
  effects: [
    {
      kind: 'destroyPermanent',
      target: { kind: 'targetCreature', filter: { keywordAbilities: ['defender'] } },
    },
  ],
}) as SorceryCard;

function passBoth(state: GameState): GameState {
  let current = state;
  for (let i = 0; i < 6 && current.stack.length > 0; i += 1) {
    const priority = current.turn.priority;
    if (priority === null) break;
    current = reduce(current, { type: 'passPriority', player: priority }).state;
  }
  return current;
}

describe('Wave 18G M15 Limited kernel mechanics', () => {
  it('forbids playing lands under cantPlayLands', () => {
    const state = scenario({
      battlefield: [{ card: CANT_PLAY_LANDS, controller: 0 }],
      hands: [[PLAINS], []],
      step: 'precombatMain',
      active: 0,
    }).state;
    expect(landPlaysAllowed(state, 0)).toBe(0);
    expect(landPlaysAllowed(state, 1)).toBe(1);
    const decision = pendingDecision(state);
    expect(decision?.kind).toBe('priority');
    if (decision?.kind === 'priority') {
      expect(decision.options.filter((a) => a.type === 'playLand')).toHaveLength(0);
    }
  });

  it('adds Swamp subtype and black mana production to every land under eachLandIsAlsoBasicLandType', () => {
    const state = scenario({
      battlefield: [
        { card: URBORG_LIKE, controller: 0 },
        { card: PLAINS, controller: 0 },
        { card: ISLAND, controller: 1 },
      ],
    }).state;
    const plains = state.battlefield.find((oid) => lookupObject(state.objects, oid)?.card.name === 'Plains')!;
    const island = state.battlefield.find((oid) => lookupObject(state.objects, oid)?.card.name === 'Island')!;
    expect(hasSubtype(state, plains, 'Swamp')).toBe(true);
    expect(hasSubtype(state, island, 'Swamp')).toBe(true);
    expect(landProducesOnBattlefield(state, plains)).toContain('B');
    expect(landProducesOnBattlefield(state, island)).toContain('B');
  });

  it('transforms a creature into a 1/1 blue Frog with no abilities until end of turn', () => {
    const setup = scenario({
      battlefield: [
        { card: ISLAND, controller: 0 },
        { card: ISLAND, controller: 0 },
        { card: FLYER, controller: 1 },
      ],
      hands: [[FROGIFY], []],
      step: 'precombatMain',
      active: 0,
    }).state;
    const frogifyOid = setup.players[0].hand[0]!;
    const flyerOid = setup.battlefield.find(
      (oid) => lookupObject(setup.objects, oid)?.card.name === 'Sky Drake',
    )!;
    const cast = reduce(setup, {
      type: 'castSpell',
      player: 0,
      oid: frogifyOid,
      targets: [{ kind: 'permanent', oid: flyerOid }],
    }).state;
    const resolved = passBoth(cast);
    expect(powerOf(resolved, flyerOid)).toBe(1);
    expect(toughnessOf(resolved, flyerOid)).toBe(1);
    expect(hasSubtype(resolved, flyerOid, 'Frog')).toBe(true);
    expect(hasKeyword(resolved, flyerOid, 'flying')).toBe(false);
  });

  it('suppresses creature ETB triggers under creaturesEnteringDontTrigger', () => {
    const setup = scenario({
      battlefield: [
        { card: HUSHWING_LIKE, controller: 0 },
        { card: PLAINS, controller: 0 },
        { card: PLAINS, controller: 0 },
      ],
      hands: [[ETB_LIFEGUARD], []],
      life: [10, 20],
      step: 'precombatMain',
      active: 0,
    }).state;
    const healerOid = setup.players[0].hand[0]!;
    const cast = reduce(setup, { type: 'castSpell', player: 0, oid: healerOid, targets: [] }).state;
    const resolved = passBoth(cast);
    expect(resolved.players[0].life).toBe(10);
  });

  it('filters defender creatures cleanly on battlefield target filter', () => {
    const state = scenario({
      battlefield: [
        { card: DEFENDER_WALL, controller: 1 },
        { card: BEAR, controller: 1 },
      ],
      hands: [[CLEAR_DEFENDER], []],
      step: 'precombatMain',
      active: 0,
    }).state;
    const wallOid = state.battlefield.find(
      (oid) => lookupObject(state.objects, oid)?.card.name === 'Stone Wall',
    )!;
    const bearOid = state.battlefield.find(
      (oid) => lookupObject(state.objects, oid)?.card.name === 'Runebear',
    )!;
    expect(satisfiesTargetFilter(state, wallOid, { keywordAbilities: ['defender'] })).toBe(true);
    expect(satisfiesTargetFilter(state, bearOid, { keywordAbilities: ['defender'] })).toBe(false);
  });

  it('prevents blocking a cantBeBlockedByMoreThanOne attacker with two creatures', () => {
    const state = scenario({
      battlefield: [
        { card: RHINO_LIKE, controller: 0 },
        { card: BEAR, controller: 1 },
        { card: BEAR, controller: 1 },
      ],
      step: 'declareAttackers',
      active: 0,
    }).state;
    const rhinoOid = state.battlefield.find(
      (oid) => lookupObject(state.objects, oid)?.card.name === 'Lone Blocker Rhino',
    )!;
    const bears = state.battlefield.filter(
      (oid) => lookupObject(state.objects, oid)?.card.name === 'Runebear',
    );
    const attacked = reduce(state, {
      type: 'declareAttackers',
      player: 0,
      attackers: [{ oid: rhinoOid, defender: 1 }],
    }).state;
    const blocking = reduce(reduce(attacked, { type: 'passPriority', player: 0 }).state, {
      type: 'passPriority',
      player: 1,
    }).state;
    expect(blocking.turn.step).toBe('declareBlockers');
    expect(canBlock(blocking, bears[0]!, rhinoOid)).toBe(true);
    expect(() =>
      reduce(blocking, {
        type: 'declareBlockers',
        player: 1,
        blocks: [
          { blocker: bears[0]!, attacker: rhinoOid },
          { blocker: bears[1]!, attacker: rhinoOid },
        ],
      }),
    ).toThrow(/more than one creature/i);
  });

  it('resets life to starting life when below starting life', () => {
    const setup = scenario({
      battlefield: Array.from({ length: 7 }, () => ({ card: PLAINS, controller: 0 as const })),
      hands: [[RESET_ANGEL], []],
      life: [7, 20],
      step: 'precombatMain',
      active: 0,
    }).state;
    const angelOid = setup.players[0].hand[0]!;
    const cast = reduce(setup, { type: 'castSpell', player: 0, oid: angelOid, targets: [] }).state;
    const resolved = passBoth(cast);
    expect(resolved.players[0].life).toBe(20);
  });

  it('gates casting on controllerCastSpellThisTurn and supports grantConvoke for artifacts', () => {
    const gateState = scenario({
      battlefield: [
        { card: ISLAND, controller: 0 },
        { card: ISLAND, controller: 0 },
        { card: ISLAND, controller: 0 },
      ],
      hands: [[CAST_SECOND_SPELL], []],
      step: 'precombatMain',
      active: 0,
    }).state;
    const gateDecision = pendingDecision(gateState);
    expect(gateDecision?.kind).toBe('priority');
    if (gateDecision?.kind === 'priority') {
      expect(gateDecision.options.filter((a) => a.type === 'castSpell')).toHaveLength(0);
    }

    const convokeState = scenario({
      battlefield: [
        { card: GRANT_CONVOKE, controller: 0 },
        { card: BEAR, controller: 0 },
      ],
      hands: [[ARTIFACT_BODY], []],
      step: 'precombatMain',
      active: 0,
    }).state;
    const convokeDecision = pendingDecision(convokeState);
    expect(convokeDecision?.kind).toBe('priority');
    if (convokeDecision?.kind === 'priority') {
      const convokeCasts = convokeDecision.options.filter(
        (a) => a.type === 'castSpell' && a.convoke !== undefined && a.convoke.length === 2,
      );
      expect(convokeCasts.length).toBeGreaterThan(0);
    }
  });

  it('plays a seeded 40-card M15-style bot match to completion', () => {
    const deck0: Card[] = [
      ...Array.from({ length: 10 }, (_, i) => ({ ...PLAINS, id: `p0-pl-${i}` })),
      ...Array.from({ length: 7 }, (_, i) => ({ ...ISLAND, id: `p0-is-${i}` })),
      ...Array.from({ length: 6 }, (_, i) => ({ ...BEAR, id: `p0-br-${i}` })),
      ...Array.from({ length: 4 }, (_, i) => ({ ...DEFENDER_WALL, id: `p0-wl-${i}` })),
      ...Array.from({ length: 3 }, (_, i) => ({ ...RHINO_LIKE, id: `p0-rh-${i}` })),
      ...Array.from({ length: 3 }, (_, i) => ({ ...ETB_LIFEGUARD, id: `p0-hl-${i}` })),
      ...Array.from({ length: 2 }, (_, i) => ({ ...DARKSTEEL_LAND, id: `p0-ds-${i}` })),
      ...Array.from({ length: 2 }, (_, i) => ({ ...FROGIFY, id: `p0-fg-${i}` })),
      ...Array.from({ length: 2 }, (_, i) => ({ ...ARTIFACT_BODY, id: `p0-ar-${i}` })),
      { ...GRANT_CONVOKE, id: 'p0-en-0' },
    ];
    const deck1: Card[] = [
      ...Array.from({ length: 10 }, (_, i) => ({ ...ISLAND, id: `p1-is-${i}` })),
      ...Array.from({ length: 7 }, (_, i) => ({ ...PLAINS, id: `p1-pl-${i}` })),
      ...Array.from({ length: 6 }, (_, i) => ({ ...FLYER, id: `p1-fl-${i}` })),
      ...Array.from({ length: 4 }, (_, i) => ({ ...BEAR, id: `p1-br-${i}` })),
      ...Array.from({ length: 4 }, (_, i) => ({ ...HUSHWING_LIKE, id: `p1-hw-${i}` })),
      ...Array.from({ length: 3 }, (_, i) => ({ ...RESET_ANGEL, id: `p1-ra-${i}` })),
      ...Array.from({ length: 3 }, (_, i) => ({ ...CAST_SECOND_SPELL, id: `p1-cs-${i}` })),
      ...Array.from({ length: 2 }, (_, i) => ({ ...FROGIFY, id: `p1-fg-${i}` })),
      { ...URBORG_LIKE, id: 'p1-ur-0' },
    ];
    const result = playGame(
      {
        decks: [
          { name: 'A', cards: deck0 },
          { name: 'B', cards: deck1 },
        ],
        seed: 'wave18g-m15-limited-2015',
      },
      [simpleAgent('A'), simpleAgent('B')],
    );
    expect(result.state.turn.number).toBeGreaterThan(0);
    expect(result.result).not.toBeNull();
  });
});
