import {
  mana,
  parseCard,
  ZERO_MANA_COST,
  type ArtifactCard,
  type Card,
  type CreatureCard,
  type EnchantmentCard,
  type InstantCard,
  type LandCard,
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
    id: `p37d-${String(n)}`,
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
    seed: 'pareto37d-modern-classics',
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

function creature(
  name: string,
  opts?: {
    readonly power?: number;
    readonly toughness?: number;
    readonly subtypes?: string[];
    readonly colors?: ('W' | 'U' | 'B' | 'R' | 'G')[];
    readonly keywords?: ('flying' | 'haste' | 'lifelink')[];
    readonly keywordAbilities?: readonly { readonly kind: 'indestructible' }[];
    readonly manaCost?: ReturnType<typeof mana>;
    readonly artifact?: boolean;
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
    keywords: opts?.keywords ?? [],
    ...(opts?.keywordAbilities ? { keywordAbilities: opts.keywordAbilities } : {}),
    abilities: [],
    effects: [],
    artifact: opts?.artifact ?? false,
  }) as CreatureCard;
}

function artifact(
  name: string,
  generic = 1,
  keywordAbilities?: readonly { readonly kind: 'indestructible' }[],
): ArtifactCard {
  return makeCard({
    kind: 'artifact',
    name,
    manaCost: mana({ generic }),
    colors: [],
    subtypes: [],
    keywords: [],
    ...(keywordAbilities ? { keywordAbilities } : {}),
    abilities: [],
    effects: [],
  }) as ArtifactCard;
}

function resolveAll(start: ReduceResult): ReduceResult {
  let cur = start;
  for (let i = 0; i < 40 && cur.state.stack.length > 0; i += 1) {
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

function tapLandForMana(start: ReduceResult, landName: string): ReduceResult {
  const actions = legalActions(start.state);
  const tap = actions.find(
    (a) =>
      a.type === 'activateManaAbility' && lookupObject(start.state.objects, a.oid)?.card.name === landName,
  );
  expect(tap, `Expected activateManaAbility for ${landName}`).toBeDefined();
  return apply(start, tap!);
}

function castFromHand(
  start: ReduceResult,
  cardName: string,
  opts?: { readonly targetName?: string; readonly targetPlayer?: 0 | 1; readonly x?: number },
): ReduceResult {
  const cardOid = handOidOf(start.state, cardName);
  const actions = legalActions(start.state).filter((a) => a.type === 'castSpell' && a.oid === cardOid);
  const chosen = actions.find((a) => {
    if (a.type !== 'castSpell') return false;
    if (opts?.x !== undefined && a.x !== opts.x) return false;
    if (opts?.targetName !== undefined) {
      const tOid = firstBattlefieldOidOf(start.state, opts.targetName);
      return a.targets.some((t) => t !== null && t.kind === 'permanent' && t.oid === tOid);
    }
    if (opts?.targetPlayer !== undefined) {
      return a.targets.some((t) => t !== null && t.kind === 'player' && t.player === opts.targetPlayer);
    }
    return true;
  });
  expect(chosen, `Expected castSpell for ${cardName}`).toBeDefined();
  return resolveAll(apply(start, chosen!));
}

function activateFromBoard(
  start: ReduceResult,
  sourceName: string,
  opts?: { readonly targetName?: string },
): ReduceResult {
  const sourceOid = firstBattlefieldOidOf(start.state, sourceName);
  const actions = legalActions(start.state).filter(
    (a) => a.type === 'activateAbility' && a.oid === sourceOid,
  );
  const chosen = actions.find((a) => {
    if (a.type !== 'activateAbility') return false;
    if (opts?.targetName !== undefined) {
      const tOid = firstBattlefieldOidOf(start.state, opts.targetName);
      return a.targets.some((t) => t !== null && t.kind === 'permanent' && t.oid === tOid);
    }
    return true;
  });
  expect(chosen, `Expected activateAbility for ${sourceName}`).toBeDefined();
  return resolveAll(apply(start, chosen!));
}

describe('Pareto 37D — Modern Classics (2012–2016) CR-faithful kernel execution', () => {
  it('Engineered Explosives: Sunburst charge counters from colors spent + LKI sacrifice sweep', () => {
    const ee = makeCard({
      kind: 'artifact',
      name: 'Engineered Explosives',
      manaCost: { ...ZERO_MANA_COST, hasX: true },
      colors: [],
      subtypes: [],
      keywords: [],
      effects: [],
      abilities: [
        {
          kind: 'triggered',
          condition: 'selfEnters',
          effects: [{ kind: 'pareto37dManaSpentAndStorm', mode: 'sunburstEnterCounters', counter: 'charge' }],
        },
        {
          kind: 'activated',
          cost: { mana: mana({ generic: 2 }), tapSelf: false, sacrificeSelf: true },
          effects: [
            {
              kind: 'pareto37dManaSpentAndStorm',
              mode: 'destroyMatchingEqualCounters',
              counter: 'charge',
              comparison: 'equal',
              nonlandOnly: true,
            },
          ],
        },
      ],
    }) as ArtifactCard;
    const mv2Bear = creature('Tarmogoyf Target', { manaCost: mana({ generic: 1, G: 1 }) });
    const mv1Elf = creature('Noble Hierarch Target', { manaCost: mana({ G: 1 }), power: 0, toughness: 1 });

    let res = setupBoard({
      players: [
        { battlefield: [ISLAND, MOUNTAIN, PLAINS, FOREST], hand: [ee] },
        { battlefield: [mv2Bear, mv1Elf, ISLAND] },
      ],
    });
    // Tap Island (U) and Mountain (R) so X=2 spends 2 distinct colors -> Sunburst = 2
    res = tapLandForMana(res, 'Island');
    res = tapLandForMana(res, 'Mountain');
    res = castFromHand(res, 'Engineered Explosives', { x: 2 });

    const eeOid = oidOf(res.state, 'Engineered Explosives');
    expect(counterCount(lookupObject(res.state.objects, eeOid)!.counters, 'charge')).toBe(2);

    // Activate sacrifice sweep (LKI charge counters = 2)
    res = activateFromBoard(res, 'Engineered Explosives');

    // MV 2 creature destroyed; MV 1 creature and lands survive
    expect(
      res.state.battlefield.some((o) => lookupObject(res.state.objects, o)?.card.name === 'Tarmogoyf Target'),
    ).toBe(false);
    expect(
      res.state.battlefield.some(
        (o) => lookupObject(res.state.objects, o)?.card.name === 'Noble Hierarch Target',
      ),
    ).toBe(true);
    expect(
      res.state.battlefield.some((o) => lookupObject(res.state.objects, o)?.card.name === 'Island'),
    ).toBe(true);
  });

  it('Painful Truths: Converge draws X and loses X life for colors spent', () => {
    const truths = makeCard({
      kind: 'sorcery',
      name: 'Painful Truths',
      manaCost: mana({ generic: 2, B: 1 }),
      colors: ['B'],
      subtypes: [],
      keywords: [],
      abilities: [],
      effects: [{ kind: 'pareto37dManaSpentAndStorm', mode: 'convergeDrawLoseLife', loseLife: true }],
    }) as SorceryCard;

    let res = setupBoard({
      players: [
        { battlefield: [SWAMP, MOUNTAIN, FOREST], hand: [truths], library: [ISLAND, ISLAND, ISLAND, ISLAND] },
        {},
      ],
    });
    res = tapLandForMana(res, 'Swamp');
    res = tapLandForMana(res, 'Mountain');
    res = tapLandForMana(res, 'Forest');
    res = castFromHand(res, 'Painful Truths');
    expect(res.state.players[0].hand).toHaveLength(3);
    expect(res.state.players[0].life).toBe(17);
  });

  it('Firespout: deals 3 to nonflyers if {R} spent, 3 to flyers if {G} spent, and both if {R}{G} spent', () => {
    const firespout = makeCard({
      kind: 'sorcery',
      name: 'Firespout',
      manaCost: { ...ZERO_MANA_COST, generic: 2, hybrid: { 'R/G': 1 } },
      colors: ['R', 'G'],
      subtypes: [],
      keywords: [],
      abilities: [],
      effects: [
        {
          kind: 'pareto37dManaSpentAndStorm',
          mode: 'colorSpentConditionalDamage',
          amount: 3,
          colorA: 'R',
          colorB: 'G',
          filterA: 'withoutFlying',
          filterB: 'withFlying',
        },
      ],
    }) as SorceryCard;
    const flyer = creature('Delver Flyer', { power: 3, toughness: 2, keywords: ['flying'], colors: ['U'] });
    const ground = creature('Ground Bear', { power: 2, toughness: 2 });

    // Spend only R (3 Mountains) -> ground dies, flyer lives
    let resR = setupBoard({
      players: [
        { battlefield: [MOUNTAIN, MOUNTAIN, MOUNTAIN], hand: [firespout] },
        { battlefield: [flyer, ground] },
      ],
    });
    resR = castFromHand(resR, 'Firespout');
    expect(
      resR.state.battlefield.some((o) => lookupObject(resR.state.objects, o)?.card.name === 'Ground Bear'),
    ).toBe(false);
    expect(
      resR.state.battlefield.some((o) => lookupObject(resR.state.objects, o)?.card.name === 'Delver Flyer'),
    ).toBe(true);

    // Spend R + G (Mountain + Forest + Forest) -> both die
    let resRG = setupBoard({
      players: [
        { battlefield: [MOUNTAIN, FOREST, FOREST], hand: [firespout] },
        { battlefield: [flyer, ground] },
      ],
    });
    resRG = tapLandForMana(resRG, 'Mountain');
    resRG = tapLandForMana(resRG, 'Forest');
    resRG = tapLandForMana(resRG, 'Forest');
    resRG = castFromHand(resRG, 'Firespout');
    expect(
      resRG.state.battlefield.some((o) => lookupObject(resRG.state.objects, o)?.card.name === 'Ground Bear'),
    ).toBe(false);
    expect(
      resRG.state.battlefield.some((o) => lookupObject(resRG.state.objects, o)?.card.name === 'Delver Flyer'),
    ).toBe(false);
  });

  it('Grapeshot & Empty the Warrens: Storm scales damage and tokens by spells cast this turn', () => {
    const ritual = makeCard({
      kind: 'instant',
      name: 'Cantrip Setup',
      manaCost: mana({ R: 1 }),
      colors: ['R'],
      subtypes: [],
      keywords: [],
      abilities: [],
      effects: [{ kind: 'drawCards', count: 1, target: { kind: 'noTarget' } }],
    }) as InstantCard;
    const grapeshot = makeCard({
      kind: 'sorcery',
      name: 'Grapeshot',
      manaCost: mana({ generic: 1, R: 1 }),
      colors: ['R'],
      subtypes: [],
      keywords: [],
      abilities: [],
      effects: [
        {
          kind: 'pareto37dManaSpentAndStorm',
          mode: 'stormPayload',
          stormAction: 'damageAnyTarget',
          amount: 1,
          target: { kind: 'anyTarget' },
        },
      ],
    }) as SorceryCard;
    const empty = makeCard({
      kind: 'sorcery',
      name: 'Empty the Warrens',
      manaCost: mana({ generic: 3, R: 1 }),
      colors: ['R'],
      subtypes: [],
      keywords: [],
      abilities: [],
      effects: [
        {
          kind: 'pareto37dManaSpentAndStorm',
          mode: 'stormPayload',
          stormAction: 'createTokens',
          tokenCount: 2,
          tokenPower: 1,
          tokenToughness: 1,
          tokenColors: ['R'],
          tokenSubtypes: ['Goblin'],
          tokenName: 'Goblin',
        },
      ],
    }) as SorceryCard;

    let res = setupBoard({
      players: [
        {
          battlefield: [MOUNTAIN, MOUNTAIN, MOUNTAIN, MOUNTAIN, MOUNTAIN, MOUNTAIN, MOUNTAIN],
          hand: [ritual, grapeshot, empty],
        },
        {},
      ],
    });
    // Spell 1: Cantrip Setup
    res = castFromHand(res, 'Cantrip Setup');
    // Spell 2: Grapeshot -> 2 total damage (1 original + 1 storm copy)
    res = castFromHand(res, 'Grapeshot', { targetPlayer: 1 });
    expect(res.state.players[1].life).toBe(18);
    // Spell 3: Empty the Warrens -> 3 resolutions * 2 = 6 Goblin tokens
    res = castFromHand(res, 'Empty the Warrens');
    const goblins = res.state.battlefield.filter(
      (oid) => lookupObject(res.state.objects, oid)?.card.name === 'Goblin',
    );
    expect(goblins).toHaveLength(6);
  });

  it('Chromatic Sphere: adds mana of any color and draws a card upon sacrifice activation', () => {
    const sphere = makeCard({
      kind: 'artifact',
      name: 'Chromatic Sphere',
      manaCost: mana({ generic: 1 }),
      colors: [],
      subtypes: [],
      keywords: [],
      effects: [],
      abilities: [
        {
          kind: 'activated',
          cost: { mana: mana({ generic: 1 }), tapSelf: true, sacrificeSelf: true },
          effects: [
            { kind: 'pareto37dManaSpentAndStorm', mode: 'addAnyColorManaAndDraw', amount: 1, drawCount: 1 },
          ],
        },
      ],
    }) as ArtifactCard;

    let res = setupBoard({
      players: [{ battlefield: [ISLAND, sphere], hand: [], library: [MOUNTAIN, FOREST] }, {}],
    });
    res = activateFromBoard(res, 'Chromatic Sphere');
    expect(res.state.players[0].hand).toHaveLength(1);
    const pool = res.state.players[0].pool;
    expect(pool.W + pool.U + pool.B + pool.R + pool.G).toBe(1);
  });

  it('Molten Rain: destroys target land and deals 2 only if nonbasic', () => {
    const molten = makeCard({
      kind: 'sorcery',
      name: 'Molten Rain',
      manaCost: mana({ generic: 1, R: 2 }),
      colors: ['R'],
      subtypes: [],
      keywords: [],
      abilities: [],
      effects: [
        {
          kind: 'pareto37dClassicRemovalAndBounce',
          mode: 'destroyLandNonbasicBurn',
          amount: 2,
          target: { kind: 'targetPermanent', filter: { cardTypes: ['land'] } },
        },
      ],
    }) as SorceryCard;
    const nonbasic = makeCard({
      kind: 'land',
      name: 'Steam Vents Test',
      supertypes: [],
      subtypes: ['Island', 'Mountain'],
      producesMana: ['U', 'R'],
      keywords: [],
      abilities: [],
      effects: [],
    }) as LandCard;

    // Against nonbasic -> destroys + deals 2
    let resNB = setupBoard({
      players: [{ battlefield: [MOUNTAIN, MOUNTAIN, MOUNTAIN], hand: [molten] }, { battlefield: [nonbasic] }],
    });
    resNB = castFromHand(resNB, 'Molten Rain', { targetName: 'Steam Vents Test' });
    expect(
      resNB.state.battlefield.some(
        (o) => lookupObject(resNB.state.objects, o)?.card.name === 'Steam Vents Test',
      ),
    ).toBe(false);
    expect(resNB.state.players[1].life).toBe(18);

    // Against basic Island -> destroys, deals 0
    let resBasic = setupBoard({
      players: [{ battlefield: [MOUNTAIN, MOUNTAIN, MOUNTAIN], hand: [molten] }, { battlefield: [ISLAND] }],
    });
    resBasic = castFromHand(resBasic, 'Molten Rain', { targetName: 'Island' });
    expect(
      resBasic.state.battlefield.some((o) => lookupObject(resBasic.state.objects, o)?.card.name === 'Island'),
    ).toBe(false);
    expect(resBasic.state.players[1].life).toBe(20);
  });

  it("Hurkyl's Recall, Fracturing Gust, and Echoing Truth: owner bounce, indestructible-aware wrath life gain, and same-name bounce", () => {
    const recall = makeCard({
      kind: 'instant',
      name: "Hurkyl's Recall",
      manaCost: mana({ generic: 1, U: 1 }),
      colors: ['U'],
      subtypes: [],
      keywords: [],
      abilities: [],
      effects: [
        {
          kind: 'pareto37dClassicRemovalAndBounce',
          mode: 'returnOwnedTypesToHand',
          cardTypes: ['artifact'],
          ownerScope: 'targetPlayer',
          target: { kind: 'targetPlayer' },
        },
      ],
    }) as InstantCard;
    const gust = makeCard({
      kind: 'instant',
      name: 'Fracturing Gust',
      manaCost: { ...ZERO_MANA_COST, generic: 2, hybrid: { 'G/W': 3 } },
      colors: ['W', 'G'],
      subtypes: [],
      keywords: [],
      abilities: [],
      effects: [
        {
          kind: 'pareto37dClassicRemovalAndBounce',
          mode: 'destroyTypesAndGainLifePer',
          cardTypes: ['artifact', 'enchantment'],
          lifePerDestroyed: 2,
        },
      ],
    }) as InstantCard;
    const echo = makeCard({
      kind: 'instant',
      name: 'Echoing Truth',
      manaCost: mana({ generic: 1, U: 1 }),
      colors: ['U'],
      subtypes: [],
      keywords: [],
      abilities: [],
      effects: [
        {
          kind: 'pareto37dClassicRemovalAndBounce',
          mode: 'bounceTargetAndSameName',
          target: { kind: 'targetPermanent', filter: { excludeCardTypes: ['land'] } },
        },
      ],
    }) as InstantCard;

    // 1. Hurkyl's Recall bounces only target player's artifacts
    let r1 = setupBoard({
      players: [
        { battlefield: [ISLAND, ISLAND, artifact('My Mox', 0)], hand: [recall] },
        { battlefield: [artifact('Opp Mox', 0), artifact('Opp Plating', 2)] },
      ],
    });
    r1 = castFromHand(r1, "Hurkyl's Recall", { targetPlayer: 1 });
    expect(r1.state.players[1].hand).toHaveLength(2);
    expect(r1.state.battlefield.some((o) => lookupObject(r1.state.objects, o)?.card.name === 'My Mox')).toBe(
      true,
    );

    // 2. Fracturing Gust destroys mortal artifacts, skips indestructible, gains 2 per actually destroyed
    let r2 = setupBoard({
      players: [
        { battlefield: [FOREST, FOREST, FOREST, FOREST, FOREST], hand: [gust] },
        {
          battlefield: [
            artifact('Mortal Relic', 1),
            artifact('Darksteel Relic', 0, [{ kind: 'indestructible' }]),
          ],
        },
      ],
    });
    r2 = castFromHand(r2, 'Fracturing Gust');
    expect(
      r2.state.battlefield.some((o) => lookupObject(r2.state.objects, o)?.card.name === 'Mortal Relic'),
    ).toBe(false);
    expect(
      r2.state.battlefield.some((o) => lookupObject(r2.state.objects, o)?.card.name === 'Darksteel Relic'),
    ).toBe(true);
    expect(r2.state.players[0].life).toBe(22);

    // 3. Echoing Truth bounces all permanents sharing the target's name
    const twinA = creature('Deceiver Exarch', { colors: ['U'] });
    const twinB = creature('Deceiver Exarch', { colors: ['U'] });
    const other = creature('Pestermite', { colors: ['U'] });
    let r3 = setupBoard({
      players: [{ battlefield: [ISLAND, ISLAND], hand: [echo] }, { battlefield: [twinA, twinB, other] }],
    });
    r3 = castFromHand(r3, 'Echoing Truth', { targetName: 'Deceiver Exarch' });
    expect(
      r3.state.battlefield.filter((o) => lookupObject(r3.state.objects, o)?.card.name === 'Deceiver Exarch'),
    ).toHaveLength(0);
    expect(
      r3.state.battlefield.some((o) => lookupObject(r3.state.objects, o)?.card.name === 'Pestermite'),
    ).toBe(true);
  });

  it('Porphyry Nodes: destroys least-power creature on upkeep and sacrifices when board has no creatures', () => {
    const nodes = makeCard({
      kind: 'enchantment',
      name: 'Porphyry Nodes',
      manaCost: mana({ W: 1 }),
      colors: ['W'],
      subtypes: [],
      keywords: [],
      effects: [],
      abilities: [
        {
          kind: 'triggered',
          condition: 'beginningOfYourUpkeep',
          effects: [
            {
              kind: 'pareto37dClassicRemovalAndBounce',
              mode: 'destroyLeastPowerCreature',
              cannotBeRegenerated: true,
            },
          ],
        },
        {
          kind: 'triggered',
          condition: 'structured',
          event: { kind: 'dies', subject: { filter: { cardTypes: ['creature'] } } },
          effects: [{ kind: 'pareto37dClassicRemovalAndBounce', mode: 'sacrificeSelfIfNoCreatures' }],
        },
      ],
    }) as EnchantmentCard;

    // Start on opponent's precombatMain (with no attackers for opponent) -> pass into P0's upkeep
    let res = setupBoard({
      players: [
        { battlefield: [nodes] },
        { battlefield: [creature('Lone Goblin', { power: 1, toughness: 1, colors: ['R'] })] },
      ],
      active: 1,
      step: 'precombatMain',
    });
    for (let i = 0; i < 60; i += 1) {
      const actions = legalActions(res.state);
      const pass = actions.find((a) => a.type === 'passPriority');
      const declNone = actions.find((a) => a.type === 'declareAttackers' && a.attackers.length === 0);
      const next = pass ?? declNone ?? actions[0];
      if (!next) break;
      res = apply(res, next);
      if (res.state.turn.active === 0 && res.state.turn.step === 'draw' && res.state.stack.length === 0)
        break;
    }
    expect(
      res.state.battlefield.some((o) => lookupObject(res.state.objects, o)?.card.name === 'Lone Goblin'),
    ).toBe(false);
    expect(
      res.state.battlefield.some((o) => lookupObject(res.state.objects, o)?.card.name === 'Porphyry Nodes'),
    ).toBe(false);
  });

  it('Second Sunrise: returns both players permanent cards put into graveyards from battlefield this turn', () => {
    const sunrise = makeCard({
      kind: 'instant',
      name: 'Second Sunrise',
      manaCost: mana({ generic: 1, W: 2 }),
      colors: ['W'],
      subtypes: [],
      keywords: [],
      abilities: [],
      effects: [
        {
          kind: 'pareto37dClassicRemovalAndBounce',
          mode: 'returnBattlefieldToGraveyardCohort',
          ownerScope: 'eachPlayer',
          cardTypes: ['artifact', 'creature', 'enchantment', 'land'],
        },
      ],
    }) as InstantCard;
    const wrath = makeCard({
      kind: 'sorcery',
      name: 'Day of Judgment',
      manaCost: mana({ generic: 2, W: 2 }),
      colors: ['W'],
      subtypes: [],
      keywords: [],
      abilities: [],
      effects: [
        {
          kind: 'destroyPermanent',
          scope: 'allPermanents',
          scopeFilter: { cardTypes: ['creature'] },
          target: { kind: 'noTarget' },
        },
      ],
    }) as SorceryCard;

    let res = setupBoard({
      players: [
        {
          battlefield: [PLAINS, PLAINS, PLAINS, PLAINS, PLAINS, PLAINS, PLAINS, creature('My Grizzly')],
          hand: [wrath, sunrise],
        },
        { battlefield: [creature('Opp Grizzly')] },
      ],
    });
    res = castFromHand(res, 'Day of Judgment');
    expect(
      res.state.battlefield.some((o) => lookupObject(res.state.objects, o)?.card.name === 'My Grizzly'),
    ).toBe(false);
    expect(
      res.state.battlefield.some((o) => lookupObject(res.state.objects, o)?.card.name === 'Opp Grizzly'),
    ).toBe(false);

    res = castFromHand(res, 'Second Sunrise');
    expect(
      res.state.battlefield.some((o) => lookupObject(res.state.objects, o)?.card.name === 'My Grizzly'),
    ).toBe(true);
    expect(
      res.state.battlefield.some((o) => lookupObject(res.state.objects, o)?.card.name === 'Opp Grizzly'),
    ).toBe(true);
  });

  it('Vedalken Shackles: steals creature with power <= Islands while tapped, and Reshape tutors MV<=X artifact', () => {
    const shackles = makeCard({
      kind: 'artifact',
      name: 'Vedalken Shackles',
      manaCost: mana({ generic: 3 }),
      colors: [],
      subtypes: [],
      keywords: [],
      effects: [],
      abilities: [
        { kind: 'static', scope: 'self', subtype: null, modification: { kind: 'mayChooseNotToUntap' } },
        {
          kind: 'activated',
          cost: { mana: mana({ generic: 2 }), tapSelf: true, sacrificeSelf: false },
          effects: [
            {
              kind: 'pareto37dClassicControlAndTutor',
              mode: 'stealCreaturePowerAtMostLandSubtypeWhileTapped',
              landSubtype: 'Island',
              target: { kind: 'targetCreature' },
            },
          ],
        },
      ],
    }) as ArtifactCard;
    const smallTarget = creature('Small Creature', { power: 2, toughness: 2 });
    const bigTarget = creature('Big Creature', { power: 4, toughness: 4 });

    let res = setupBoard({
      players: [{ battlefield: [ISLAND, ISLAND, shackles] }, { battlefield: [smallTarget, bigTarget] }],
    });
    const smallOid = firstBattlefieldOidOf(res.state, 'Small Creature');
    res = activateFromBoard(res, 'Vedalken Shackles', { targetName: 'Small Creature' });
    expect(controllerOf(res.state, smallOid)).toBe(0);

    // Reshape: sacrifice an artifact + search for MV <= X artifact onto battlefield
    const reshape = makeCard({
      kind: 'sorcery',
      name: 'Reshape',
      manaCost: { ...ZERO_MANA_COST, U: 2, hasX: true },
      colors: ['U'],
      subtypes: [],
      keywords: [],
      abilities: [],
      additionalCost: { sacrificeMatching: { count: 1, filter: { cardTypes: ['artifact'] } } },
      effects: [
        {
          kind: 'pareto37dClassicControlAndTutor',
          mode: 'searchLibraryManaValueFilter',
          searchFilter: { cardTypes: ['artifact'] },
          useX: true,
          destination: 'battlefield',
        },
      ],
    }) as SorceryCard;
    let r2 = setupBoard({
      players: [
        {
          battlefield: [ISLAND, ISLAND, artifact('Sac Fodder', 1)],
          hand: [reshape],
          library: [artifact('Lotus Bloom Target', 0), artifact('Expensive Artifact', 5)],
        },
        {},
      ],
    });
    r2 = castFromHand(r2, 'Reshape', { x: 0 });
    expect(
      r2.state.battlefield.some((o) => lookupObject(r2.state.objects, o)?.card.name === 'Lotus Bloom Target'),
    ).toBe(true);
    expect(
      r2.state.battlefield.some((o) => lookupObject(r2.state.objects, o)?.card.name === 'Expensive Artifact'),
    ).toBe(false);
  });

  it("Conjurer's Bauble, Eldrazi Mimic, Azusa, Lord of Atlantis, Kalitas, Kataki, and Kira", () => {
    // 1. Azusa grants +2 extra land plays (total 3)
    const azusa = makeCard({
      kind: 'creature',
      name: 'Azusa, Lost but Seeking',
      manaCost: mana({ generic: 2, G: 1 }),
      colors: ['G'],
      supertypes: ['legendary'],
      subtypes: ['Human', 'Monk'],
      power: 1,
      toughness: 2,
      keywords: [],
      effects: [],
      artifact: false,
      abilities: [
        {
          kind: 'triggered',
          condition: 'selfEnters',
          effects: [
            { kind: 'pareto37dClassicPermanentRules', mode: 'grantExtraLandPlaysThisTurn', count: 2 },
          ],
        },
        {
          kind: 'triggered',
          condition: 'beginningOfYourUpkeep',
          effects: [
            { kind: 'pareto37dClassicPermanentRules', mode: 'grantExtraLandPlaysThisTurn', count: 2 },
          ],
        },
      ],
    }) as CreatureCard;
    let rAz = setupBoard({
      players: [{ battlefield: [FOREST, FOREST, FOREST], hand: [azusa, ISLAND, MOUNTAIN, PLAINS] }, {}],
    });
    rAz = castFromHand(rAz, 'Azusa, Lost but Seeking');
    // Play 3 lands in the same turn (1 base + 2 from Azusa)
    for (const landName of ['Island', 'Mountain', 'Plains']) {
      const landOid = handOidOf(rAz.state, landName);
      const play = legalActions(rAz.state).find((a) => a.type === 'playLand' && a.oid === landOid);
      expect(play, `Expected playLand for ${landName}`).toBeDefined();
      rAz = apply(rAz, play!);
    }
    expect(rAz.state.turn.landsPlayed).toBe(3);

    // 2. Lord of Atlantis buffs OTHER Merfolk on both sides and grants islandwalk, not self
    const lord = makeCard({
      kind: 'creature',
      name: 'Lord of Atlantis',
      manaCost: mana({ U: 2 }),
      colors: ['U'],
      subtypes: ['Merfolk'],
      power: 2,
      toughness: 2,
      keywords: [],
      effects: [],
      artifact: false,
      abilities: [
        {
          kind: 'triggered',
          condition: 'selfEnters',
          effects: [
            {
              kind: 'pareto37dClassicPermanentRules',
              mode: 'installSymmetricTribalLord',
              subtype: 'Merfolk',
              powerDelta: 1,
              toughnessDelta: 1,
              landwalk: 'Island',
            },
          ],
        },
      ],
    }) as CreatureCard;
    const myMerfolk = creature('Silvergill Adept', {
      subtypes: ['Merfolk', 'Wizard'],
      colors: ['U'],
      power: 2,
      toughness: 1,
    });
    const oppMerfolk = creature('Opp Cursecatcher', {
      subtypes: ['Merfolk', 'Wizard'],
      colors: ['U'],
      power: 1,
      toughness: 1,
    });
    let rLord = setupBoard({
      players: [{ battlefield: [ISLAND, ISLAND, myMerfolk], hand: [lord] }, { battlefield: [oppMerfolk] }],
    });
    rLord = castFromHand(rLord, 'Lord of Atlantis');
    const lordOid = oidOf(rLord.state, 'Lord of Atlantis');
    const myMerfolkOid = oidOf(rLord.state, 'Silvergill Adept');
    const oppMerfolkOid = oidOf(rLord.state, 'Opp Cursecatcher');
    expect(powerOf(rLord.state, lordOid)).toBe(2);
    expect(powerOf(rLord.state, myMerfolkOid)).toBe(3);
    expect(toughnessOf(rLord.state, myMerfolkOid)).toBe(2);
    expect(powerOf(rLord.state, oppMerfolkOid)).toBe(2);
    expect(
      characteristicsOf(rLord.state, myMerfolkOid).keywordAbilities.some(
        (ka) => ka.kind === 'landwalk' && ka.landType === 'Island',
      ),
    ).toBe(true);

    // 3. Eldrazi Mimic copies entering colorless creature's P/T until EOT
    const mimic = makeCard({
      kind: 'creature',
      name: 'Eldrazi Mimic',
      manaCost: mana({ generic: 2 }),
      colors: [],
      subtypes: ['Eldrazi'],
      power: 2,
      toughness: 1,
      keywords: [],
      effects: [],
      artifact: false,
      abilities: [
        {
          kind: 'triggered',
          condition: 'anotherControlledCreatureEnters',
          optional: true,
          effects: [
            {
              kind: 'pareto37dClassicControlAndTutor',
              mode: 'copyEnteringCreaturePtUntilEot',
              colorlessOnly: true,
            },
          ],
        },
      ],
    }) as CreatureCard;
    const smasher = creature('Reality Smasher Test', {
      power: 5,
      toughness: 5,
      colors: [],
      manaCost: mana({ generic: 2 }),
    });
    let rMimic = setupBoard({
      players: [{ battlefield: [ISLAND, ISLAND, mimic], hand: [smasher] }, {}],
    });
    rMimic = castFromHand(rMimic, 'Reality Smasher Test');
    const mimicOid = oidOf(rMimic.state, 'Eldrazi Mimic');
    expect(powerOf(rMimic.state, mimicOid)).toBe(5);
    expect(toughnessOf(rMimic.state, mimicOid)).toBe(5);

    // 4. Kira counters first targeting spell each turn, second resolves
    const kira = makeCard({
      kind: 'creature',
      name: 'Kira, Great Glass-Spinner',
      manaCost: mana({ generic: 1, U: 2 }),
      colors: ['U'],
      supertypes: ['legendary'],
      subtypes: ['Spirit'],
      power: 2,
      toughness: 2,
      keywords: ['flying'],
      effects: [],
      artifact: false,
      abilities: [
        {
          kind: 'static',
          scope: 'creaturesYouControl',
          subtype: null,
          modification: {
            kind: 'grantTriggeredAbility',
            ability: {
              kind: 'triggered',
              condition: 'selfBecomesTarget',
              effects: [{ kind: 'pareto37dClassicPermanentRules', mode: 'counterFirstTargetEachTurn' }],
            },
          },
        },
      ],
    }) as CreatureCard;
    const bolt1 = makeCard({
      kind: 'instant',
      name: 'Lightning Bolt One',
      manaCost: mana({ R: 1 }),
      colors: ['R'],
      subtypes: [],
      keywords: [],
      abilities: [],
      effects: [{ kind: 'dealDamage', amount: 3, target: { kind: 'anyTarget' } }],
    }) as InstantCard;
    const bolt2 = makeCard({
      kind: 'instant',
      name: 'Lightning Bolt Two',
      manaCost: mana({ R: 1 }),
      colors: ['R'],
      subtypes: [],
      keywords: [],
      abilities: [],
      effects: [{ kind: 'dealDamage', amount: 3, target: { kind: 'anyTarget' } }],
    }) as InstantCard;
    let rKira = setupBoard({
      players: [{ battlefield: [MOUNTAIN, MOUNTAIN], hand: [bolt1, bolt2] }, { battlefield: [kira] }],
    });
    rKira = castFromHand(rKira, 'Lightning Bolt One', { targetName: 'Kira, Great Glass-Spinner' });
    // First Bolt countered -> Kira survives!
    expect(
      rKira.state.battlefield.some(
        (o) => lookupObject(rKira.state.objects, o)?.card.name === 'Kira, Great Glass-Spinner',
      ),
    ).toBe(true);
    // Second Bolt resolves -> Kira dies!
    rKira = castFromHand(rKira, 'Lightning Bolt Two', { targetName: 'Kira, Great Glass-Spinner' });
    expect(
      rKira.state.battlefield.some(
        (o) => lookupObject(rKira.state.objects, o)?.card.name === 'Kira, Great Glass-Spinner',
      ),
    ).toBe(false);

    // 5. Kalitas exiles opponent's dying nontoken creature and creates a 2/2 black Zombie
    const kalitas = makeCard({
      kind: 'creature',
      name: 'Kalitas, Traitor of Ghet',
      manaCost: mana({ generic: 2, B: 2 }),
      colors: ['B'],
      supertypes: ['legendary'],
      subtypes: ['Vampire', 'Warrior'],
      power: 3,
      toughness: 4,
      keywords: ['lifelink'],
      effects: [],
      artifact: false,
      abilities: [
        {
          kind: 'triggered',
          condition: 'structured',
          event: {
            kind: 'dies',
            subject: { controller: 'opponent', nontoken: true, filter: { cardTypes: ['creature'] } },
          },
          effects: [
            {
              kind: 'pareto37dClassicPermanentRules',
              mode: 'exileOpponentDeathCreateToken',
              tokenPower: 2,
              tokenToughness: 2,
              tokenColors: ['B'],
              tokenSubtypes: ['Zombie'],
              tokenName: 'Zombie',
            },
          ],
        },
      ],
    }) as CreatureCard;
    let rKal = setupBoard({
      players: [
        { battlefield: [MOUNTAIN, kalitas], hand: [bolt1] },
        { battlefield: [creature('Victim Bear', { power: 2, toughness: 2 })] },
      ],
    });
    rKal = castFromHand(rKal, 'Lightning Bolt One', { targetName: 'Victim Bear' });
    expect(
      rKal.state.exile.some((o) => lookupObject(rKal.state.objects, o)?.card.name === 'Victim Bear'),
    ).toBe(true);
    expect(
      rKal.state.battlefield.some((o) => lookupObject(rKal.state.objects, o)?.card.name === 'Zombie'),
    ).toBe(true);

    // 6. Kataki sacrifices unpaid opponent artifacts on upkeep
    const kataki = makeCard({
      kind: 'creature',
      name: "Kataki, War's Wage",
      manaCost: mana({ generic: 1, W: 1 }),
      colors: ['W'],
      supertypes: ['legendary'],
      subtypes: ['Spirit'],
      power: 2,
      toughness: 1,
      keywords: [],
      effects: [],
      artifact: false,
      abilities: [
        {
          kind: 'triggered',
          condition: 'beginningOfEachPlayersUpkeep',
          effects: [
            {
              kind: 'pareto37dClassicPermanentRules',
              mode: 'upkeepPermanentTypeTax',
              taxCardType: 'artifact',
              taxGenericMana: 1,
            },
          ],
        },
      ],
    }) as CreatureCard;
    let rKat = setupBoard({
      players: [{ battlefield: [artifact('Unpaid Ornament', 0)] }, { battlefield: [kataki] }],
      active: 1,
      step: 'precombatMain',
    });
    for (let i = 0; i < 60; i += 1) {
      const actions = legalActions(rKat.state);
      const pass = actions.find((a) => a.type === 'passPriority');
      const declNone = actions.find((a) => a.type === 'declareAttackers' && a.attackers.length === 0);
      const next = pass ?? declNone ?? actions[0];
      if (!next) break;
      rKat = apply(rKat, next);
      if (rKat.state.turn.active === 0 && rKat.state.turn.step === 'draw' && rKat.state.stack.length === 0)
        break;
    }
    expect(
      rKat.state.battlefield.some(
        (o) => lookupObject(rKat.state.objects, o)?.card.name === 'Unpaid Ornament',
      ),
    ).toBe(false);

    // 7. Conjurer's Bauble puts GY card on bottom of library and draws
    const bauble = makeCard({
      kind: 'artifact',
      name: "Conjurer's Bauble",
      manaCost: mana({ generic: 1 }),
      colors: [],
      subtypes: [],
      keywords: [],
      effects: [],
      abilities: [
        {
          kind: 'activated',
          cost: { mana: ZERO_MANA_COST, tapSelf: true, sacrificeSelf: true },
          effects: [
            {
              kind: 'pareto37dClassicControlAndTutor',
              mode: 'putUpToOneGraveyardCardOnBottomAndDraw',
              drawCount: 1,
            },
          ],
        },
      ],
    }) as ArtifactCard;
    let rBauble = setupBoard({
      players: [{ battlefield: [bauble], graveyard: [FOREST], library: [ISLAND, MOUNTAIN] }, {}],
    });
    rBauble = activateFromBoard(rBauble, "Conjurer's Bauble");
    expect(rBauble.state.players[0].hand).toHaveLength(1);
    const lib = rBauble.state.players[0].library;
    expect(lookupObject(rBauble.state.objects, lib[lib.length - 1]!)?.card.name).toBe('Forest');
  });
});
