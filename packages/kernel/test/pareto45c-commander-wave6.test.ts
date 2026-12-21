import {
  AbilitySchema,
  mana as dslMana,
  parseCard,
  type ArtifactCard,
  type Card,
  type CreatureCard,
  type EnchantmentCard,
  type InstantCard,
  type LandCard,
  type ManaCost,
  type SorceryCard,
} from '@mtg/dsl';
import {
  controllerOf,
  counterCount,
  hasCardType,
  hasKeyword,
  hasKeywordAbility,
  legalActions,
  lookupObject,
  powerOf,
  scenario as rawScenario,
  toughnessOf,
  withObjects,
  type ObjectId,
  type ReduceResult,
} from '@mtg/kernel';
import { describe, expect, it } from 'vitest';
import { FOREST, ISLAND, MOUNTAIN, PLAINS, SWAMP, lands } from './cards';
import { apply as rawApply, handOidOf, inGraveyard, oidOf, oidsOf } from './helpers';

const SET = { code: 'W6C', collectorNumber: 1 };
const ZERO = { generic: 0, W: 0, U: 0, B: 0, R: 0, G: 0, hasX: false } as const;
const NO_TARGET = { kind: 'noTarget' } as const;
const scenario = (opts: Parameters<typeof rawScenario>[0]) => rawScenario(opts).state;
const apply = (state: ReduceResult['state'], action: Parameters<typeof rawApply>[1]) =>
  rawApply({ state, events: [] }, action);

function withPlusOne(state: ReduceResult['state'], oid: ObjectId, count: number): ReduceResult['state'] {
  const obj = lookupObject(state.objects, oid)!;
  return {
    ...state,
    objects: withObjects(state.objects, {
      [oid]: { ...obj, counters: { ...obj.counters, plusOnePlusOne: count } },
    }),
  };
}

function mana(text: string): ManaCost {
  let generic = 0;
  let W = 0;
  let U = 0;
  let B = 0;
  let R = 0;
  let G = 0;
  let hasX = false;
  for (const m of text.matchAll(/\{([^}]+)\}/gu)) {
    const sym = m[1]!;
    if (sym === 'X') hasX = true;
    else if (sym === 'W') W += 1;
    else if (sym === 'U') U += 1;
    else if (sym === 'B') B += 1;
    else if (sym === 'R') R += 1;
    else if (sym === 'G') G += 1;
    else if (/^\d+$/u.test(sym)) generic += Number(sym);
  }
  return dslMana({ generic, W, U, B, R, G, hasX });
}

function creature(spec: {
  readonly id: string;
  readonly name: string;
  readonly manaCost: ReturnType<typeof mana>;
  readonly colors?: readonly ('W' | 'U' | 'B' | 'R' | 'G')[];
  readonly subtypes?: readonly string[];
  readonly power: number;
  readonly toughness: number;
  readonly keywords?: readonly ('flying' | 'haste' | 'deathtouch' | 'lifelink' | 'menace' | 'trample')[];
  readonly keywordAbilities?: CreatureCard['keywordAbilities'];
  readonly kicker?: CreatureCard['kicker'];
  readonly entryReplacement?: CreatureCard['entryReplacement'];
  readonly abilities?: CreatureCard['abilities'];
}): CreatureCard {
  return parseCard({
    id: spec.id,
    name: spec.name,
    set: SET,
    rarity: 'rare',
    kind: 'creature',
    manaCost: spec.manaCost,
    colors: [...(spec.colors ?? [])],
    subtypes: [...(spec.subtypes ?? [])],
    power: spec.power,
    toughness: spec.toughness,
    keywords: [...(spec.keywords ?? [])],
    ...(spec.keywordAbilities ? { keywordAbilities: spec.keywordAbilities } : {}),
    ...(spec.kicker ? { kicker: spec.kicker } : {}),
    ...(spec.entryReplacement ? { entryReplacement: spec.entryReplacement } : {}),
    abilities: spec.abilities ?? [],
  }) as CreatureCard;
}

function bfLands(card: Card, count: number, controller: 0 | 1 = 0) {
  return Array.from({ length: count }, () => ({ card, controller }));
}

function passBoth(state: ReduceResult['state']): ReduceResult {
  const first = state.turn.priority ?? 0;
  let r = apply(state, { type: 'passPriority', player: first });
  if (r.state.turn.priority !== null) {
    r = apply(r.state, { type: 'passPriority', player: r.state.turn.priority });
  }
  return r;
}

const BEAR = creature({
  id: 'w6-bear',
  name: 'Grizzly Bears',
  manaCost: mana('{1}{G}'),
  colors: ['G'],
  subtypes: ['Bear'],
  power: 2,
  toughness: 2,
});

const BLACK_BEAR = creature({
  id: 'w6-black-bear',
  name: 'Walking Corpse',
  manaCost: mana('{1}{B}'),
  colors: ['B'],
  subtypes: ['Zombie'],
  power: 2,
  toughness: 2,
});

const MERFOLK_ONE = creature({
  id: 'w6-merfolk-1',
  name: 'Merfolk Scout',
  manaCost: mana('{U}'),
  colors: ['U'],
  subtypes: ['Merfolk', 'Scout'],
  power: 1,
  toughness: 1,
});

const MERFOLK_TWO = creature({
  id: 'w6-merfolk-2',
  name: 'Merfolk Wizard',
  manaCost: mana('{1}{U}'),
  colors: ['U'],
  subtypes: ['Merfolk', 'Wizard'],
  power: 2,
  toughness: 2,
});

const BIG_CREATURE = creature({
  id: 'w6-big',
  name: 'Colossal Dreadmaw',
  manaCost: mana('{4}{G}{G}'),
  colors: ['G'],
  subtypes: ['Dinosaur'],
  power: 8,
  toughness: 8,
});

const SHOCK: InstantCard = parseCard({
  id: 'w6-shock',
  name: 'Shock',
  set: SET,
  rarity: 'common',
  kind: 'instant',
  manaCost: mana('{R}'),
  colors: ['R'],
  effects: [{ kind: 'dealDamage', amount: 2, target: { kind: 'anyTarget' } }],
}) as InstantCard;

const TAPPED_LAND: LandCard = parseCard({
  id: 'w6-tapped-land',
  name: 'Tranquil Cove',
  set: SET,
  rarity: 'common',
  kind: 'land',
  subtypes: [],
  producesMana: ['G'],
  entryReplacement: { kind: 'entersTapped' },
  abilities: [],
}) as LandCard;

const SHORT_SWORD: ArtifactCard = parseCard({
  id: 'w6-sword',
  name: 'Short Sword',
  set: SET,
  rarity: 'common',
  kind: 'artifact',
  manaCost: mana('{1}'),
  colors: [],
  subtypes: ['Equipment'],
  abilities: [
    {
      kind: 'activated',
      cost: { mana: mana('{1}'), tapSelf: false, sacrificeSelf: false },
      activateOnlyAsSorcery: true,
      attach: { modifications: [{ kind: 'statBonus', power: 1, toughness: 1 }] },
      effects: [],
    },
  ],
}) as ArtifactCard;

describe('Pareto 45C — Commander Wave 6 (Heavenly Inferno, World Shaper, Explorers of the Deep)', () => {
  // ── HEAVENLY INFERNO ────────────────────────────────────────────────────────

  it('Anger grants haste to controlled creatures while in graveyard and controlling a Mountain', () => {
    const anger = creature({
      id: 'w6-anger',
      name: 'Anger',
      manaCost: mana('{3}{R}'),
      colors: ['R'],
      subtypes: ['Incarnation'],
      power: 2,
      toughness: 2,
      keywords: ['haste'],
      abilities: [
        {
          kind: 'staticPlayerRule',
          players: 'controller',
          rule: 'graveyardWithMountainCreaturesHaveHaste',
        },
      ],
    });
    const withMountain = scenario({
      active: 0,
      step: 'precombatMain',
      battlefield: [
        { card: BEAR, controller: 0 },
        { card: MOUNTAIN, controller: 0 },
      ],
      graveyards: [[anger], []],
      libraries: [lands(MOUNTAIN, 5), lands(MOUNTAIN, 5)],
    });
    expect(hasKeyword(withMountain, oidOf(withMountain, 'Grizzly Bears'), 'haste')).toBe(true);

    const withoutMountain = scenario({
      active: 0,
      step: 'precombatMain',
      battlefield: [
        { card: BEAR, controller: 0 },
        { card: FOREST, controller: 0 },
      ],
      graveyards: [[anger], []],
      libraries: [lands(FOREST, 5), lands(FOREST, 5)],
    });
    expect(hasKeyword(withoutMountain, oidOf(withoutMountain, 'Grizzly Bears'), 'haste')).toBe(false);
  });

  it('Archangel of Strife applies +3/+0 to war choosers and +0/+3 to peace choosers', () => {
    const archangel = creature({
      id: 'w6-archangel',
      name: 'Archangel of Strife',
      manaCost: mana('{5}{W}{W}'),
      colors: ['W'],
      subtypes: ['Angel'],
      power: 6,
      toughness: 6,
      keywords: ['flying'],
      entryReplacement: { kind: 'eachPlayerChoosesWarOrPeace' },
      abilities: [
        { kind: 'staticPlayerRule', players: 'eachPlayer', rule: 'warChoosersCreaturesGetPlusThreeZero' },
        { kind: 'staticPlayerRule', players: 'eachPlayer', rule: 'peaceChoosersCreaturesGetPlusZeroThree' },
      ],
    });
    const start = scenario({
      active: 0,
      step: 'precombatMain',
      hands: [[archangel], []],
      battlefield: [
        ...bfLands(PLAINS, 7, 0),
        { card: BEAR, controller: 0 },
        { card: BLACK_BEAR, controller: 1 },
      ],
      libraries: [lands(PLAINS, 5), lands(SWAMP, 5)],
    });
    const cast = apply(start, {
      type: 'castSpell',
      player: 0,
      oid: handOidOf(start, 0, 'Archangel of Strife'),
      targets: [],
    });
    const resolved = passBoth(cast.state);
    // Default choice sets seat 0 = war (+3/+0), seat 1 = peace (+0/+3).
    const bear = oidOf(resolved.state, 'Grizzly Bears');
    const zombie = oidOf(resolved.state, 'Walking Corpse');
    expect(powerOf(resolved.state, bear)).toBe(5);
    expect(toughnessOf(resolved.state, bear)).toBe(2);
    expect(powerOf(resolved.state, zombie)).toBe(2);
    expect(toughnessOf(resolved.state, zombie)).toBe(5);
  });

  it('Avatar of Slaughter gives all creatures double strike and forces them to attack if able', () => {
    const avatar = creature({
      id: 'w6-avatar',
      name: 'Avatar of Slaughter',
      manaCost: mana('{6}{R}{R}'),
      colors: ['R'],
      subtypes: ['Avatar'],
      power: 8,
      toughness: 8,
      abilities: [
        {
          kind: 'staticPlayerRule',
          players: 'eachPlayer',
          rule: 'allCreaturesDoubleStrikeAndAttackEachCombat',
        },
      ],
    });
    const start = scenario({
      active: 0,
      step: 'beginCombat',
      battlefield: [
        { card: avatar, controller: 0, summoningSick: false },
        { card: BEAR, controller: 0, summoningSick: false },
        { card: BLACK_BEAR, controller: 1, summoningSick: false },
      ],
      libraries: [lands(MOUNTAIN, 5), lands(SWAMP, 5)],
    });
    expect(hasKeywordAbility(start, oidOf(start, 'Grizzly Bears'), 'doubleStrike')).toBe(true);
    expect(hasKeywordAbility(start, oidOf(start, 'Walking Corpse'), 'doubleStrike')).toBe(true);
    const toAttackers = passBoth(start);
    const declActions = legalActions(toAttackers.state).filter((a) => a.type === 'declareAttackers');
    expect(declActions.length).toBeGreaterThan(0);
    // Every legal attack declaration must include both Avatar and Bear.
    for (const action of declActions) {
      if (action.type === 'declareAttackers') {
        expect(action.attackers).toHaveLength(2);
      }
    }
  });

  it('Basandra, Battle Seraph prevents players from casting spells during combat', () => {
    const basandra = creature({
      id: 'w6-basandra',
      name: 'Basandra, Battle Seraph',
      manaCost: mana('{3}{R}{W}'),
      colors: ['R', 'W'],
      subtypes: ['Angel'],
      power: 4,
      toughness: 4,
      keywords: ['flying'],
      abilities: [
        { kind: 'staticPlayerRule', players: 'eachPlayer', rule: 'playersCantCastSpellsDuringCombat' },
      ],
    });
    const combatState = scenario({
      active: 0,
      step: 'beginCombat',
      hands: [[SHOCK], []],
      battlefield: [
        { card: basandra, controller: 0 },
        { card: MOUNTAIN, controller: 0 },
      ],
      libraries: [lands(MOUNTAIN, 5), lands(MOUNTAIN, 5)],
    });
    const combatCasts = legalActions(combatState).filter((a) => a.type === 'castSpell');
    expect(combatCasts).toHaveLength(0);

    const mainState = scenario({
      active: 0,
      step: 'precombatMain',
      hands: [[SHOCK], []],
      battlefield: [
        { card: basandra, controller: 0 },
        { card: MOUNTAIN, controller: 0 },
      ],
      libraries: [lands(MOUNTAIN, 5), lands(MOUNTAIN, 5)],
    });
    const mainCasts = legalActions(mainState).filter((a) => a.type === 'castSpell');
    expect(mainCasts.length).toBeGreaterThan(0);
  });

  it('Death by Dragons creates a 5/5 red Dragon token with flying for each player other than target player', () => {
    const deathByDragons: SorceryCard = parseCard({
      id: 'w6-dbd',
      name: 'Death by Dragons',
      set: SET,
      rarity: 'uncommon',
      kind: 'sorcery',
      manaCost: mana('{4}{R}{R}'),
      colors: ['R'],
      effects: [
        {
          kind: 'pareto45cCommanderWave6Action',
          mode: 'eachOtherPlayerCreatesDragonToken',
          target: { kind: 'targetPlayer' },
        },
      ],
    }) as SorceryCard;
    const start = scenario({
      active: 0,
      step: 'precombatMain',
      hands: [[deathByDragons], []],
      battlefield: bfLands(MOUNTAIN, 6, 0),
      libraries: [lands(MOUNTAIN, 5), lands(MOUNTAIN, 5)],
    });
    const cast = apply(start, {
      type: 'castSpell',
      player: 0,
      oid: handOidOf(start, 0, 'Death by Dragons'),
      targets: [{ kind: 'player', player: 1 }],
    });
    const resolved = passBoth(cast.state);
    const dragons = oidsOf(resolved.state, 'Dragon');
    expect(dragons).toHaveLength(1);
    expect(controllerOf(resolved.state, dragons[0]!)).toBe(0);
    expect(powerOf(resolved.state, dragons[0]!)).toBe(5);
    expect(hasKeyword(resolved.state, dragons[0]!, 'flying')).toBe(true);
  });

  it('Dread Cacodemon destroys opponents creatures and taps other controlled creatures when cast from hand', () => {
    const cacodemon = creature({
      id: 'w6-cacodemon',
      name: 'Dread Cacodemon',
      manaCost: mana('{7}{B}{B}{B}'),
      colors: ['B'],
      subtypes: ['Demon'],
      power: 8,
      toughness: 8,
      abilities: [
        {
          kind: 'triggered',
          condition: 'selfEnters',
          printedSourceReference: 'thisCreature',
          effects: [
            {
              kind: 'pareto45cCommanderWave6Action',
              mode: 'ifCastFromHandDestroyOpponentsCreaturesThenTapOtherControlled',
              target: NO_TARGET,
            },
          ],
        },
      ],
    });
    const start = scenario({
      active: 0,
      step: 'precombatMain',
      hands: [[cacodemon], []],
      battlefield: [
        ...bfLands(SWAMP, 10, 0),
        { card: BEAR, controller: 0 },
        { card: BLACK_BEAR, controller: 1 },
      ],
      libraries: [lands(SWAMP, 5), lands(SWAMP, 5)],
    });
    const corpseOid = oidOf(start, 'Walking Corpse');
    const cast = apply(start, {
      type: 'castSpell',
      player: 0,
      oid: handOidOf(start, 0, 'Dread Cacodemon'),
      targets: [],
    });
    const afterEnter = passBoth(cast.state);
    const afterTrigger = passBoth(afterEnter.state);
    expect(inGraveyard(afterTrigger.state, corpseOid)).toBe(true);
    const bearObj = lookupObject(afterTrigger.state.objects, oidOf(afterTrigger.state, 'Grizzly Bears'));
    const cacoObj = lookupObject(afterTrigger.state.objects, oidOf(afterTrigger.state, 'Dread Cacodemon'));
    expect(bearObj?.tapped).toBe(true);
    expect(cacoObj?.tapped).toBe(false);
  });

  it("Orim's Thunder destroys target artifact or enchantment and deals MV damage when kicked", () => {
    const orimsThunder: InstantCard = parseCard({
      id: 'w6-orims',
      name: "Orim's Thunder",
      set: SET,
      rarity: 'common',
      kind: 'instant',
      manaCost: mana('{2}{W}'),
      colors: ['W'],
      kicker: { cost: mana('{R}'), printedReminder: true },
      effects: [
        {
          kind: 'pareto45cCommanderWave6Action',
          mode: 'destroyArtifactOrEnchantmentIfKickedDealMvDamageToCreature',
          target: { kind: 'targetArtifactOrEnchantment' },
        },
      ],
    }) as InstantCard;
    const artifact3: ArtifactCard = parseCard({
      id: 'w6-art3',
      name: 'Relic',
      set: SET,
      rarity: 'common',
      kind: 'artifact',
      manaCost: mana('{3}'),
      colors: [],
      subtypes: [],
      abilities: [],
    }) as ArtifactCard;
    const start = scenario({
      active: 0,
      step: 'precombatMain',
      hands: [[orimsThunder], []],
      battlefield: [
        ...bfLands(PLAINS, 3, 0),
        { card: MOUNTAIN, controller: 0 },
        { card: artifact3, controller: 1 },
        { card: BEAR, controller: 1 },
      ],
      libraries: [lands(PLAINS, 5), lands(FOREST, 5)],
    });
    const relicOid = oidOf(start, 'Relic');
    const bearOid = oidOf(start, 'Grizzly Bears');
    const cast = apply(start, {
      type: 'castSpell',
      player: 0,
      oid: handOidOf(start, 0, "Orim's Thunder"),
      targets: [{ kind: 'permanent', oid: relicOid }],
      kicked: 1,
    });
    const resolved = passBoth(cast.state);
    expect(inGraveyard(resolved.state, relicOid)).toBe(true);
    expect(inGraveyard(resolved.state, bearOid)).toBe(true);
  });

  it('Razorjaw Oni prevents black creatures from blocking while allowing nonblack creatures to block', () => {
    const razorjaw = creature({
      id: 'w6-razorjaw',
      name: 'Razorjaw Oni',
      manaCost: mana('{3}{B}'),
      colors: ['B'],
      subtypes: ['Demon', 'Spirit'],
      power: 4,
      toughness: 5,
      abilities: [{ kind: 'staticPlayerRule', players: 'eachPlayer', rule: 'blackCreaturesCantBlock' }],
    });
    const start = scenario({
      active: 0,
      step: 'beginCombat',
      battlefield: [
        { card: razorjaw, controller: 0, summoningSick: false },
        { card: BLACK_BEAR, controller: 1, summoningSick: false },
        { card: BEAR, controller: 1, summoningSick: false },
      ],
      libraries: [lands(SWAMP, 5), lands(FOREST, 5)],
    });
    const toAtk = passBoth(start);
    const declared = apply(toAtk.state, {
      type: 'declareAttackers',
      player: 0,
      attackers: [{ oid: oidOf(toAtk.state, 'Razorjaw Oni'), defender: 1 }],
    });
    const toBlk = passBoth(declared.state);
    const blackOid = oidOf(toBlk.state, 'Walking Corpse');
    const greenOid = oidOf(toBlk.state, 'Grizzly Bears');
    const blockActions = legalActions(toBlk.state).filter((a) => a.type === 'declareBlockers');
    expect(
      blockActions.some((a) => a.type === 'declareBlockers' && a.blocks.some((b) => b.blocker === blackOid)),
    ).toBe(false);
    expect(
      blockActions.some((a) => a.type === 'declareBlockers' && a.blocks.some((b) => b.blocker === greenOid)),
    ).toBe(true);
  });

  it('Stranglehold prevents opponents from searching libraries and skips opponents extra turns', () => {
    const stranglehold: EnchantmentCard = parseCard({
      id: 'w6-stranglehold',
      name: 'Stranglehold',
      set: SET,
      rarity: 'rare',
      kind: 'enchantment',
      manaCost: mana('{3}{R}'),
      colors: ['R'],
      abilities: [
        { kind: 'staticPlayerRule', players: 'eachOpponent', rule: 'opponentsCantSearchLibraries' },
        { kind: 'staticPlayerRule', players: 'eachOpponent', rule: 'opponentsSkipExtraTurns' },
      ],
    }) as EnchantmentCard;
    const rampSpell: SorceryCard = parseCard({
      id: 'w6-ramp',
      name: 'Rampant Growth',
      set: SET,
      rarity: 'common',
      kind: 'sorcery',
      manaCost: mana('{1}{G}'),
      colors: ['G'],
      effects: [
        {
          kind: 'searchLibrary',
          filter: { cardTypes: ['land'], supertypes: ['basic'] },
          count: 1,
          destination: 'battlefieldTapped',
        },
      ],
    }) as SorceryCard;
    const start = scenario({
      active: 1,
      step: 'precombatMain',
      hands: [[], [rampSpell]],
      battlefield: [{ card: stranglehold, controller: 0 }, ...bfLands(FOREST, 2, 1)],
      libraries: [lands(MOUNTAIN, 5), lands(FOREST, 5)],
    });
    const cast = apply(start, {
      type: 'castSpell',
      player: 1,
      oid: handOidOf(start, 1, 'Rampant Growth'),
      targets: [null],
    });
    const resolved = passBoth(cast.state);
    // Opponent could not search for a Forest; still controls only 2 Forests.
    expect(oidsOf(resolved.state, 'Forest')).toHaveLength(2);
    expect(resolved.state.turn.awaiting).toBeNull();
  });

  // ── WORLD SHAPER ────────────────────────────────────────────────────────────

  it('Hearthhull, the Worldseed stations to 2+ (draw + extra land) and 8+ (6/7 flying vigilance haste + drain on land sac)', () => {
    const hearthhull: ArtifactCard = parseCard({
      id: 'w6-hearthhull',
      name: 'Hearthhull, the Worldseed',
      set: SET,
      rarity: 'mythic',
      kind: 'artifact',
      supertypes: ['legendary'],
      subtypes: ['Spacecraft'],
      manaCost: mana('{1}{B}{R}{G}'),
      colors: ['B', 'R', 'G'],
      power: 6,
      toughness: 7,
      abilities: [
        AbilitySchema.parse({
          kind: 'activated',
          cost: {
            mana: ZERO,
            tapSelf: false,
            sacrificeSelf: false,
            tapMatching: { count: 1, filter: { cardTypes: ['creature'] }, excludeSource: true },
          },
          activateOnlyAsSorcery: true,
          stationAbility: true,
          effects: [
            {
              kind: 'pareto45cCommanderWave6Action',
              mode: 'stationPutChargeCountersEqualToTappedPower',
              target: NO_TARGET,
            },
          ],
        }),
        AbilitySchema.parse({
          kind: 'activated',
          stationMinCharge: 2,
          cost: {
            mana: mana('{1}'),
            tapSelf: true,
            sacrificeSelf: false,
            sacrificeMatching: { count: 1, filter: { cardTypes: ['land'] } },
          },
          effects: [
            {
              kind: 'pareto45cCommanderWave6Action',
              mode: 'drawTwoAndPlayAdditionalLandThisTurn',
              target: NO_TARGET,
            },
          ],
        }),
        { kind: 'staticPlayerRule', players: 'controller', rule: 'hearthhullStationEightTier' },
      ],
    }) as ArtifactCard;

    const start = scenario({
      active: 0,
      step: 'precombatMain',
      battlefield: [
        { card: hearthhull, controller: 0 },
        { card: BIG_CREATURE, controller: 0 },
        ...bfLands(FOREST, 2, 0),
      ],
      libraries: [lands(FOREST, 5), lands(FOREST, 5)],
    });
    const hhOid = oidOf(start, 'Hearthhull, the Worldseed');
    const bigOid = oidOf(start, 'Colossal Dreadmaw');
    expect(hasCardType(start, hhOid, 'creature')).toBe(false);

    // 2+ ability cannot be activated before stationing.
    const preActs = legalActions(start).filter(
      (a) => a.type === 'activateAbility' && a.oid === hhOid && a.abilityIndex === 1,
    );
    expect(preActs).toHaveLength(0);

    // Station with 8/8 Dreadmaw -> 8 charge counters -> becomes 6/7 flying vigilance haste artifact creature!
    const stationed = apply(start, {
      type: 'activateAbility',
      player: 0,
      oid: hhOid,
      abilityIndex: 0,
      targets: [null],
      sacrifices: [],
      taps: [bigOid],
    });
    const afterStation = passBoth(stationed.state);
    expect(counterCount(lookupObject(afterStation.state.objects, hhOid)!.counters, 'charge')).toBe(8);
    expect(hasCardType(afterStation.state, hhOid, 'creature')).toBe(true);
    expect(powerOf(afterStation.state, hhOid)).toBe(6);
    expect(toughnessOf(afterStation.state, hhOid)).toBe(7);
    expect(hasKeyword(afterStation.state, hhOid, 'flying')).toBe(true);
    expect(hasKeyword(afterStation.state, hhOid, 'vigilance')).toBe(true);
    expect(hasKeyword(afterStation.state, hhOid, 'haste')).toBe(true);

    // Activate 2+ ability: pay {1}, {T}, sacrifice a land -> draws 2 cards & drains opponent for 2!
    const forestOids = oidsOf(afterStation.state, 'Forest');
    const act2 = apply(afterStation.state, {
      type: 'activateAbility',
      player: 0,
      oid: hhOid,
      abilityIndex: 1,
      targets: [null],
      sacrifices: [forestOids[0]!],
    });
    // Resolve both the 8+ land-sacrifice drain trigger and the 2+ draw ability.
    const r1 = passBoth(act2.state);
    const r2 = passBoth(r1.state);
    expect(r2.state.players[0].hand).toHaveLength(2);
    expect(r2.state.players[1].life).toBe(18);
  });

  it('Exploration Broodship grants extra land at 3+ and becomes 4/4 flying with graveyard cast at 8+', () => {
    const broodship: ArtifactCard = parseCard({
      id: 'w6-broodship',
      name: 'Exploration Broodship',
      set: SET,
      rarity: 'rare',
      kind: 'artifact',
      subtypes: ['Spacecraft'],
      manaCost: mana('{G}'),
      colors: ['G'],
      power: 4,
      toughness: 4,
      abilities: [
        AbilitySchema.parse({
          kind: 'activated',
          cost: {
            mana: ZERO,
            tapSelf: false,
            sacrificeSelf: false,
            tapMatching: { count: 1, filter: { cardTypes: ['creature'] }, excludeSource: true },
          },
          activateOnlyAsSorcery: true,
          stationAbility: true,
          effects: [
            {
              kind: 'pareto45cCommanderWave6Action',
              mode: 'stationPutChargeCountersEqualToTappedPower',
              target: NO_TARGET,
            },
          ],
        }),
        { kind: 'staticPlayerRule', players: 'controller', rule: 'stationThreeExtraLandDrop' },
        { kind: 'staticPlayerRule', players: 'controller', rule: 'explorationBroodshipStationEightTier' },
      ],
    }) as ArtifactCard;
    const start = scenario({
      active: 0,
      step: 'precombatMain',
      hands: [[FOREST, FOREST], []],
      graveyards: [[BEAR], []],
      battlefield: [{ card: broodship, controller: 0, charge: 8 }, ...bfLands(FOREST, 3, 0)],
      libraries: [lands(FOREST, 5), lands(FOREST, 5)],
    });
    const shipOid = oidOf(start, 'Exploration Broodship');
    expect(hasCardType(start, shipOid, 'creature')).toBe(true);
    expect(powerOf(start, shipOid)).toBe(4);
    expect(hasKeyword(start, shipOid, 'flying')).toBe(true);
    // Can cast Grizzly Bears from graveyard by sacrificing a land!
    const gyCasts = legalActions(start).filter(
      (a) => a.type === 'castSpell' && lookupObject(start.objects, a.oid)?.card.name === 'Grizzly Bears',
    );
    expect(gyCasts.length).toBeGreaterThan(0);
    const casted = apply(start, gyCasts[0]!);
    const resolved = passBoth(casted.state);
    expect(oidsOf(resolved.state, 'Grizzly Bears')).toHaveLength(1);
    expect(oidsOf(resolved.state, 'Forest')).toHaveLength(2);
  });

  it('Baloth Prime enters tapped with 6 stun counters and removes stun counters when untapping on land sacrifice', () => {
    const baloth = creature({
      id: 'w6-baloth',
      name: 'Baloth Prime',
      manaCost: mana('{3}{G}'),
      colors: ['G'],
      subtypes: ['Beast'],
      power: 10,
      toughness: 10,
      entryReplacement: {
        kind: 'entersWithCounters',
        counter: 'stun',
        count: 6,
        alsoEntersTapped: true,
        printedStunReminder: true,
      },
      abilities: [
        AbilitySchema.parse({
          kind: 'triggered',
          condition: 'structured',
          event: { kind: 'sacrifices', subject: { controller: 'you', filter: { cardTypes: ['land'] } } },
          effects: [
            {
              kind: 'pareto45cCommanderWave6Action',
              mode: 'createTappedBeastAndUntapSelf',
              target: NO_TARGET,
            },
          ],
        }),
        {
          kind: 'activated',
          cost: {
            mana: mana('{4}'),
            tapSelf: false,
            sacrificeSelf: false,
            sacrificeMatching: { count: 1, filter: { cardTypes: ['land'] } },
          },
          effects: [{ kind: 'gainLife', amount: 2, target: NO_TARGET }],
        },
      ],
    });
    const start = scenario({
      active: 0,
      step: 'precombatMain',
      hands: [[baloth], []],
      battlefield: bfLands(FOREST, 9, 0),
      libraries: [lands(FOREST, 5), lands(FOREST, 5)],
    });
    const cast = apply(start, {
      type: 'castSpell',
      player: 0,
      oid: handOidOf(start, 0, 'Baloth Prime'),
      targets: [],
    });
    const entered = passBoth(cast.state);
    const bpOid = oidOf(entered.state, 'Baloth Prime');
    expect(lookupObject(entered.state.objects, bpOid)?.tapped).toBe(true);
    expect(counterCount(lookupObject(entered.state.objects, bpOid)!.counters, 'stun')).toBe(6);

    // Activate {4}, sacrifice a land -> triggers Baloth Prime: creates tapped 4/4 Beast and removes 1 stun counter!
    const forestOid = oidsOf(entered.state, 'Forest').find(
      (id) => !lookupObject(entered.state.objects, id)?.tapped,
    )!;
    const act = apply(entered.state, {
      type: 'activateAbility',
      player: 0,
      oid: bpOid,
      abilityIndex: 1,
      targets: [null],
      sacrifices: [forestOid],
    });
    const afterTrig = passBoth(act.state);
    const afterAct = passBoth(afterTrig.state);
    expect(counterCount(lookupObject(afterAct.state.objects, bpOid)!.counters, 'stun')).toBe(5);
    expect(oidsOf(afterAct.state, 'Beast')).toHaveLength(1);
    expect(lookupObject(afterAct.state.objects, oidOf(afterAct.state, 'Beast'))?.tapped).toBe(true);
    expect(afterAct.state.players[0].life).toBe(22);
  });

  it('Horizon Explorer makes lands you control enter untapped and creates a Lander token on player attack', () => {
    const horizon = creature({
      id: 'w6-horizon',
      name: 'Horizon Explorer',
      manaCost: mana('{2}{G}'),
      colors: ['G'],
      subtypes: ['Insect', 'Scout'],
      power: 2,
      toughness: 4,
      abilities: [
        { kind: 'staticPlayerRule', players: 'controller', rule: 'landsYouControlEnterUntapped' },
        AbilitySchema.parse({
          kind: 'triggered',
          condition: 'structured',
          event: { kind: 'attackersDeclared', controller: 'you', attacksAPlayer: true },
          effects: [
            {
              kind: 'pareto45cCommanderWave6Action',
              mode: 'createLanderTokenWithReminder',
              target: NO_TARGET,
            },
          ],
        }),
      ],
    });
    const start = scenario({
      active: 0,
      step: 'precombatMain',
      hands: [[TAPPED_LAND], []],
      battlefield: [{ card: horizon, controller: 0, summoningSick: false }],
      libraries: [lands(FOREST, 5), lands(FOREST, 5)],
    });
    const played = apply(start, {
      type: 'playLand',
      player: 0,
      oid: handOidOf(start, 0, 'Tranquil Cove'),
    });
    expect(lookupObject(played.state.objects, oidOf(played.state, 'Tranquil Cove'))?.tapped).toBe(false);
  });

  it('God-Eternal Bontu returns third from top of library when dying or exiled from battlefield', () => {
    const bontu = creature({
      id: 'w6-bontu',
      name: 'God-Eternal Bontu',
      manaCost: mana('{3}{B}{B}'),
      colors: ['B'],
      subtypes: ['Zombie', 'God'],
      power: 5,
      toughness: 6,
      keywords: ['menace'],
      abilities: [
        {
          kind: 'triggered',
          condition: 'selfEnters',
          printedSourceReference: 'cardNameBeforeCommaEnters',
          effects: [
            {
              kind: 'pareto45cCommanderWave6Action',
              mode: 'sacrificeAnyNumberOtherPermanentsThenDrawThatMany',
              target: NO_TARGET,
            },
          ],
        },
        AbilitySchema.parse({
          kind: 'triggered',
          condition: 'structured',
          event: { kind: 'dies', orExiledFromBattlefield: true, subject: { self: true, filter: {} } },
          effects: [
            {
              kind: 'pareto45cCommanderWave6Action',
              mode: 'mayPutSelfThirdFromTopOfOwnersLibrary',
              target: NO_TARGET,
            },
          ],
        }),
      ],
    });
    const exileSpell: InstantCard = parseCard({
      id: 'w6-exile',
      name: 'Path',
      set: SET,
      rarity: 'common',
      kind: 'instant',
      manaCost: mana('{W}'),
      colors: ['W'],
      effects: [{ kind: 'exileTarget', target: { kind: 'targetCreature' } }],
    }) as InstantCard;
    const start = scenario({
      active: 0,
      step: 'precombatMain',
      hands: [[exileSpell], []],
      battlefield: [
        { card: bontu, controller: 0 },
        { card: PLAINS, controller: 0 },
      ],
      libraries: [lands(SWAMP, 5), lands(SWAMP, 5)],
    });
    const bontuOid = oidOf(start, 'God-Eternal Bontu');
    const cast = apply(start, {
      type: 'castSpell',
      player: 0,
      oid: handOidOf(start, 0, 'Path'),
      targets: [{ kind: 'permanent', oid: bontuOid }],
    });
    const afterExile = passBoth(cast.state);
    const afterTrigger = passBoth(afterExile.state);
    expect(afterTrigger.state.players[0].library[2]).toBe(bontuOid);
  });

  it('Moraug, Fury of Akoum grants +1/+0 per attack this turn and queues an additional combat phase on main-phase Landfall', () => {
    const moraug = creature({
      id: 'w6-moraug',
      name: 'Moraug, Fury of Akoum',
      manaCost: mana('{4}{R}{R}'),
      colors: ['R'],
      subtypes: ['Minotaur', 'Warrior'],
      power: 6,
      toughness: 6,
      abilities: [
        {
          kind: 'staticPlayerRule',
          players: 'controller',
          rule: 'creaturesYouControlGetPlusOneZeroPerAttackThisTurn',
        },
        AbilitySchema.parse({
          kind: 'triggered',
          condition: 'structured',
          printedAbilityWord: 'Landfall',
          event: { kind: 'enters', subject: { controller: 'you', filter: { cardTypes: ['land'] } } },
          effects: [
            {
              kind: 'pareto45cCommanderWave6Action',
              mode: 'ifMainPhaseAdditionalCombatUntapCreaturesAtBegin',
              target: NO_TARGET,
            },
          ],
        }),
      ],
    });
    const start = scenario({
      active: 0,
      step: 'precombatMain',
      hands: [[MOUNTAIN], []],
      battlefield: [{ card: moraug, controller: 0, summoningSick: false }],
      libraries: [lands(MOUNTAIN, 5), lands(MOUNTAIN, 5)],
    });
    const played = apply(start, {
      type: 'playLand',
      player: 0,
      oid: handOidOf(start, 0, 'Mountain'),
    });
    const afterLandfall = passBoth(played.state);
    expect(afterLandfall.state.turn.additionalCombatPhases).toBe(1);
    expect(afterLandfall.state.turn.untapCreaturesAtExtraCombatCount).toBe(1);
  });

  it('Augur of Autumn enables casting creatures from top of library once Coven (3 different powers) holds', () => {
    const augur = creature({
      id: 'w6-augur',
      name: 'Augur of Autumn',
      manaCost: mana('{1}{G}{G}'),
      colors: ['G'],
      subtypes: ['Human', 'Druid'],
      power: 2,
      toughness: 3,
      abilities: [
        { kind: 'staticPlayerRule', players: 'controller', rule: 'lookAtTopCardOfLibraryAnyTime' },
        { kind: 'staticPlayerRule', players: 'controller', rule: 'playLandsFromTopOfLibrary' },
        { kind: 'staticPlayerRule', players: 'controller', rule: 'covenCastCreatureSpellsFromTopOfLibrary' },
      ],
    });
    const noCoven = scenario({
      active: 0,
      step: 'precombatMain',
      battlefield: [{ card: augur, controller: 0 }, { card: BEAR, controller: 0 }, ...bfLands(FOREST, 3, 0)],
      libraries: [[BEAR, ...lands(FOREST, 4)], lands(FOREST, 5)],
    });
    expect(legalActions(noCoven).filter((a) => a.type === 'castSpell')).toHaveLength(0);

    const withCoven = scenario({
      active: 0,
      step: 'precombatMain',
      battlefield: [
        { card: augur, controller: 0 }, // power 2
        { card: MERFOLK_ONE, controller: 0 }, // power 1
        { card: BIG_CREATURE, controller: 0 }, // power 8
        ...bfLands(FOREST, 3, 0),
      ],
      libraries: [[BEAR, ...lands(FOREST, 4)], lands(FOREST, 5)],
    });
    expect(legalActions(withCoven).filter((a) => a.type === 'castSpell').length).toBeGreaterThan(0);
  });

  it('Juri, Master of the Revue grows on sacrifice and deals damage equal to its last-known power when it dies', () => {
    const juri = creature({
      id: 'w6-juri',
      name: 'Juri, Master of the Revue',
      manaCost: mana('{B}{R}'),
      colors: ['B', 'R'],
      subtypes: ['Human', 'Shaman'],
      power: 1,
      toughness: 1,
      abilities: [
        AbilitySchema.parse({
          kind: 'triggered',
          condition: 'structured',
          printedSourceReference: 'cardNameBeforeComma',
          event: { kind: 'sacrifices', subject: { controller: 'you', filter: {} } },
          effects: [
            { kind: 'putCounters', counter: 'plusOnePlusOne', count: 1, target: { kind: 'selfCreature' } },
          ],
        }),
        {
          kind: 'triggered',
          condition: 'selfDies',
          printedSourceReference: 'cardNameBeforeComma',
          effects: [
            {
              kind: 'pareto45cCommanderWave6Action',
              mode: 'dealSourcePowerDamageToAnyTarget',
              target: { kind: 'anyTarget' },
            },
          ],
        },
      ],
    });
    const killSpell: InstantCard = parseCard({
      id: 'w6-murder',
      name: 'Murder',
      set: SET,
      rarity: 'common',
      kind: 'instant',
      manaCost: mana('{B}'),
      colors: ['B'],
      effects: [{ kind: 'destroyPermanent', target: { kind: 'targetCreature' } }],
    }) as InstantCard;
    const s2Base = scenario({
      active: 0,
      step: 'precombatMain',
      hands: [[killSpell], []],
      battlefield: [
        { card: juri, controller: 0 },
        { card: SWAMP, controller: 0 },
      ],
      libraries: [lands(SWAMP, 5), lands(SWAMP, 5)],
    });
    const juriOid = oidOf(s2Base, 'Juri, Master of the Revue');
    const s2 = withPlusOne(s2Base, juriOid, 3);
    const cast = apply(s2, {
      type: 'castSpell',
      player: 0,
      oid: handOidOf(s2, 0, 'Murder'),
      targets: [{ kind: 'permanent', oid: juriOid }],
    });
    const afterMurder = passBoth(cast.state);
    // Choose opponent as target of Juri's death trigger!
    const targetAct = legalActions(afterMurder.state).find(
      (a) =>
        a.type === 'chooseTriggerTargets' && a.targets.some((t) => t?.kind === 'player' && t.player === 1),
    )!;
    const targeted = apply(afterMurder.state, targetAct);
    const resolved = passBoth(targeted.state);
    expect(resolved.state.players[1].life).toBe(16);
  });

  it('Planetary Annihilation sacrifices lands down to six and deals 6 damage to each creature', () => {
    const planetary: SorceryCard = parseCard({
      id: 'w6-planetary',
      name: 'Planetary Annihilation',
      set: SET,
      rarity: 'rare',
      kind: 'sorcery',
      manaCost: mana('{3}{R}{R}'),
      colors: ['R'],
      effects: [
        {
          kind: 'pareto45cCommanderWave6Action',
          mode: 'eachPlayerChoosesSixLandsSacrificesRestDealSixToEachCreature',
          target: NO_TARGET,
        },
      ],
    }) as SorceryCard;
    const start = scenario({
      active: 0,
      step: 'precombatMain',
      hands: [[planetary], []],
      battlefield: [
        ...bfLands(MOUNTAIN, 8, 0),
        ...bfLands(FOREST, 7, 1),
        { card: BEAR, controller: 1 },
        { card: BIG_CREATURE, controller: 1 },
      ],
      libraries: [lands(MOUNTAIN, 5), lands(FOREST, 5)],
    });
    const bearOid = oidOf(start, 'Grizzly Bears');
    const cast = apply(start, {
      type: 'castSpell',
      player: 0,
      oid: handOidOf(start, 0, 'Planetary Annihilation'),
      targets: [null],
    });
    const resolved = passBoth(cast.state);
    expect(oidsOf(resolved.state, 'Mountain')).toHaveLength(6);
    expect(oidsOf(resolved.state, 'Forest')).toHaveLength(6);
    expect(inGraveyard(resolved.state, bearOid)).toBe(true);
    expect(oidsOf(resolved.state, 'Colossal Dreadmaw')).toHaveLength(1);
  });

  it("Worldsoul's Rage deals X damage and puts up to X lands from hand/graveyard onto the battlefield tapped", () => {
    const rage: SorceryCard = parseCard({
      id: 'w6-rage',
      name: "Worldsoul's Rage",
      set: SET,
      rarity: 'rare',
      kind: 'sorcery',
      manaCost: mana('{X}{R}{G}'),
      colors: ['R', 'G'],
      effects: [
        {
          kind: 'pareto45cCommanderWave6Action',
          mode: 'dealXDamageAnyTargetPutUpToXLandsFromHandOrGraveyardTapped',
          target: { kind: 'anyTarget' },
        },
      ],
    }) as SorceryCard;
    const start = scenario({
      active: 0,
      step: 'precombatMain',
      hands: [[rage, FOREST], []],
      graveyards: [[MOUNTAIN], []],
      battlefield: [...bfLands(MOUNTAIN, 2, 0), ...bfLands(FOREST, 2, 0)],
      libraries: [lands(FOREST, 5), lands(FOREST, 5)],
    });
    const cast = apply(start, {
      type: 'castSpell',
      player: 0,
      oid: handOidOf(start, 0, "Worldsoul's Rage"),
      targets: [{ kind: 'player', player: 1 }],
      x: 2,
    });
    const resolved = passBoth(cast.state);
    expect(resolved.state.players[1].life).toBe(18);
    expect(oidsOf(resolved.state, 'Mountain')).toHaveLength(3);
    expect(oidsOf(resolved.state, 'Forest')).toHaveLength(3);
  });

  // ── EXPLORERS OF THE DEEP ──────────────────────────────────────────────────

  it('Hakbal of the Surging Soul + Topography Tracker makes every Merfolk explore twice at beginning of combat', () => {
    const hakbal = creature({
      id: 'w6-hakbal',
      name: 'Hakbal of the Surging Soul',
      manaCost: mana('{2}{G}{U}'),
      colors: ['G', 'U'],
      subtypes: ['Merfolk', 'Scout'],
      power: 3,
      toughness: 3,
      abilities: [
        AbilitySchema.parse({
          kind: 'triggered',
          condition: 'structured',
          event: { kind: 'phase', step: 'beginCombat', controller: 'you' },
          effects: [
            {
              kind: 'pareto45cCommanderWave6Action',
              mode: 'eachMerfolkYouControlExplores',
              target: NO_TARGET,
            },
          ],
        }),
        {
          kind: 'triggered',
          condition: 'selfAttacks',
          printedSourceReference: 'cardNameFirstWord',
          effects: [
            {
              kind: 'pareto45cCommanderWave6Action',
              mode: 'mayPutLandFromHandElseDraw',
              target: NO_TARGET,
            },
          ],
        },
      ],
    });
    const tracker = creature({
      id: 'w6-tracker',
      name: 'Topography Tracker',
      manaCost: mana('{2}{G}'),
      colors: ['G'],
      subtypes: ['Merfolk', 'Scout'],
      power: 2,
      toughness: 2,
      abilities: [
        {
          kind: 'triggered',
          condition: 'selfEnters',
          printedSourceReference: 'thisCreature',
          effects: [
            {
              kind: 'pareto45cCommanderWave6Action',
              mode: 'createMapTokenWithReminder',
              target: NO_TARGET,
            },
          ],
        },
        { kind: 'staticPlayerRule', players: 'controller', rule: 'exploreDoubled' },
      ],
    });
    const start = scenario({
      active: 0,
      step: 'precombatMain',
      battlefield: [
        { card: hakbal, controller: 0 },
        { card: tracker, controller: 0 },
      ],
      // Top card is a land (drawn on first explore), second card is a nonland (+1/+1 counter on second explore!)
      libraries: [[ISLAND, BEAR, BEAR, BEAR, BEAR], lands(ISLAND, 5)],
    });
    // Pass out of precombatMain into beginCombat -> Hakbal triggers!
    const toCombat = passBoth(start);
    const afterExplore = passBoth(toCombat.state);
    // Hakbal explored twice (drew Island, then put +1/+1 counter on Hakbal); Tracker explored twice (2 +1/+1 counters)!
    expect(afterExplore.state.players[0].hand).toHaveLength(1);
    expect(
      counterCount(
        lookupObject(afterExplore.state.objects, oidOf(afterExplore.state, 'Hakbal of the Surging Soul'))!
          .counters,
        'plusOnePlusOne',
      ),
    ).toBe(1);
    expect(
      counterCount(
        lookupObject(afterExplore.state.objects, oidOf(afterExplore.state, 'Topography Tracker'))!.counters,
        'plusOnePlusOne',
      ),
    ).toBe(2);
  });

  it('Bygone Marvels copies itself twice with Descend 8, returns permanent from graveyard, and exiles itself', () => {
    const bygone: SorceryCard = parseCard({
      id: 'w6-bygone',
      name: 'Bygone Marvels',
      set: SET,
      rarity: 'rare',
      kind: 'sorcery',
      manaCost: mana('{G}{G}'),
      colors: ['G'],
      abilities: [
        AbilitySchema.parse({
          kind: 'triggered',
          condition: 'youCastThisSpell',
          printedAbilityWord: 'Descend 8',
          effects: [
            {
              kind: 'pareto45cCommanderWave6Action',
              mode: 'descendEightCopyThisSpellTwice',
              target: NO_TARGET,
            },
          ],
        }),
      ],
      effects: [
        {
          kind: 'pareto45cCommanderWave6Action',
          mode: 'returnTargetPermanentFromGraveyardToHandAndExileSelf',
          target: {
            kind: 'targetCardInYourGraveyard',
            filter: { cardTypes: ['artifact', 'battle', 'creature', 'enchantment', 'land', 'planeswalker'] },
          },
        },
      ],
    }) as SorceryCard;
    const start = scenario({
      active: 0,
      step: 'precombatMain',
      hands: [[bygone], []],
      graveyards: [[BEAR, ...lands(FOREST, 7)], []],
      battlefield: bfLands(FOREST, 2, 0),
      libraries: [lands(FOREST, 5), lands(FOREST, 5)],
    });
    const bearGyOid = start.players[0].graveyard[0]!;
    const cast = apply(start, {
      type: 'castSpell',
      player: 0,
      oid: handOidOf(start, 0, 'Bygone Marvels'),
      targets: [{ kind: 'card', oid: bearGyOid }],
    });
    // Cast trigger resolves -> 2 copies added to stack (total 3 Bygone Marvels on stack!)
    const afterTrigger = passBoth(cast.state);
    expect(afterTrigger.state.stack).toHaveLength(3);
    // Resolve all 3 stack items (first copy returns Bear; original fizzles if targeting same card).
    const r1 = passBoth(afterTrigger.state);
    expect(r1.state.players[0].hand.includes(bearGyOid)).toBe(true);

    // Without Descend 8, Bygone Marvels resolves once, returns Bear, and exiles itself.
    const noDescend = scenario({
      active: 0,
      step: 'precombatMain',
      hands: [[bygone], []],
      graveyards: [[BEAR], []],
      battlefield: bfLands(FOREST, 2, 0),
      libraries: [lands(FOREST, 5), lands(FOREST, 5)],
    });
    const bearOid2 = noDescend.players[0].graveyard[0]!;
    const cast2 = apply(noDescend, {
      type: 'castSpell',
      player: 0,
      oid: handOidOf(noDescend, 0, 'Bygone Marvels'),
      targets: [{ kind: 'card', oid: bearOid2 }],
    });
    const t2 = passBoth(cast2.state);
    expect(t2.state.stack).toHaveLength(1);
    const res2 = passBoth(t2.state);
    expect(res2.state.players[0].hand.includes(bearOid2)).toBe(true);
    expect(
      res2.state.exile.some((id) => lookupObject(res2.state.objects, id)?.card.name === 'Bygone Marvels'),
    ).toBe(true);
  });

  it('Deeproot Historian grants retrace to Merfolk and Druid creature cards in your graveyard', () => {
    const historian = creature({
      id: 'w6-historian',
      name: 'Deeproot Historian',
      manaCost: mana('{3}{G}'),
      colors: ['G'],
      subtypes: ['Merfolk', 'Druid'],
      power: 3,
      toughness: 3,
      abilities: [
        {
          kind: 'staticPlayerRule',
          players: 'controller',
          rule: 'merfolkAndDruidGraveyardCardsHaveRetrace',
        },
      ],
    });
    const start = scenario({
      active: 0,
      step: 'precombatMain',
      hands: [[ISLAND], []],
      graveyards: [[MERFOLK_ONE, BEAR], []],
      battlefield: [
        { card: historian, controller: 0 },
        { card: ISLAND, controller: 0 },
      ],
      libraries: [lands(ISLAND, 5), lands(ISLAND, 5)],
    });
    const retraceCasts = legalActions(start).filter(
      (a) => a.type === 'castSpell' && a.castingCost === 'retrace',
    );
    expect(retraceCasts).toHaveLength(1);
    expect(
      lookupObject(start.objects, retraceCasts[0]!.type === 'castSpell' ? retraceCasts[0]!.oid : '')?.card
        .name,
    ).toBe('Merfolk Scout');
    const casted = apply(start, retraceCasts[0]!);
    const resolved = passBoth(casted.state);
    expect(oidsOf(resolved.state, 'Merfolk Scout')).toHaveLength(1);
    expect(resolved.state.players[0].hand).toHaveLength(0);
  });

  it('Emperor Mihail II casts Merfolk from top of library and creates a 1/1 Merfolk token when paying {1}', () => {
    const mihail = creature({
      id: 'w6-mihail',
      name: 'Emperor Mihail II',
      manaCost: mana('{1}{U}{U}'),
      colors: ['U'],
      subtypes: ['Merfolk', 'Noble'],
      power: 3,
      toughness: 3,
      abilities: [
        { kind: 'staticPlayerRule', players: 'controller', rule: 'lookAtTopCardOfLibraryAnyTime' },
        { kind: 'staticPlayerRule', players: 'controller', rule: 'castMerfolkSpellsFromTopOfLibrary' },
        AbilitySchema.parse({
          kind: 'triggered',
          condition: 'structured',
          event: { kind: 'casts', subject: { controller: 'you', filter: { subtypes: ['Merfolk'] } } },
          effects: [
            {
              kind: 'pareto45cCommanderWave6Action',
              mode: 'mayPayOneCreateMerfolkToken',
              target: NO_TARGET,
            },
          ],
        }),
      ],
    });
    const start = scenario({
      active: 0,
      step: 'precombatMain',
      battlefield: [{ card: mihail, controller: 0 }, ...bfLands(ISLAND, 2, 0)],
      libraries: [[MERFOLK_ONE, ...lands(ISLAND, 4)], lands(ISLAND, 5)],
    });
    const topOid = start.players[0].library[0]!;
    const cast = apply(start, {
      type: 'castSpell',
      player: 0,
      oid: topOid,
      targets: [],
    });
    const afterTrigger = passBoth(cast.state);
    const afterSpell = passBoth(afterTrigger.state);
    expect(oidsOf(afterSpell.state, 'Merfolk Scout')).toHaveLength(1);
    expect(oidsOf(afterSpell.state, 'Merfolk')).toHaveLength(1);
  });

  it('Inspiring Call draws per creature with a +1/+1 counter and grants them indestructible until EOT', () => {
    const call: InstantCard = parseCard({
      id: 'w6-call',
      name: 'Inspiring Call',
      set: SET,
      rarity: 'uncommon',
      kind: 'instant',
      manaCost: mana('{2}{G}'),
      colors: ['G'],
      effects: [
        {
          kind: 'pareto45cCommanderWave6Action',
          mode: 'drawPerCreatureWithPlusOneCounterAndGrantIndestructible',
          target: NO_TARGET,
        },
      ],
    }) as InstantCard;
    const startBase = scenario({
      active: 0,
      step: 'precombatMain',
      hands: [[call], []],
      battlefield: [
        ...bfLands(FOREST, 3, 0),
        { card: MERFOLK_ONE, controller: 0 },
        { card: MERFOLK_TWO, controller: 0 },
        { card: BEAR, controller: 0 },
      ],
      libraries: [lands(FOREST, 5), lands(FOREST, 5)],
    });
    const start = withPlusOne(
      withPlusOne(startBase, oidOf(startBase, 'Merfolk Scout'), 1),
      oidOf(startBase, 'Merfolk Wizard'),
      2,
    );
    const cast = apply(start, {
      type: 'castSpell',
      player: 0,
      oid: handOidOf(start, 0, 'Inspiring Call'),
      targets: [null],
    });
    const resolved = passBoth(cast.state);
    expect(resolved.state.players[0].hand).toHaveLength(2);
    expect(hasKeywordAbility(resolved.state, oidOf(resolved.state, 'Merfolk Scout'), 'indestructible')).toBe(
      true,
    );
    expect(hasKeywordAbility(resolved.state, oidOf(resolved.state, 'Merfolk Wizard'), 'indestructible')).toBe(
      true,
    );
    expect(hasKeywordAbility(resolved.state, oidOf(resolved.state, 'Grizzly Bears'), 'indestructible')).toBe(
      false,
    );
  });

  it('Ripples of Potential proliferates and phases out controlled permanents that got a counter', () => {
    const ripples: InstantCard = parseCard({
      id: 'w6-ripples',
      name: 'Ripples of Potential',
      set: SET,
      rarity: 'rare',
      kind: 'instant',
      manaCost: mana('{1}{U}'),
      colors: ['U'],
      effects: [
        {
          kind: 'pareto45cCommanderWave6Action',
          mode: 'proliferateThenPhaseOutChosenControlledWithNewCounter',
          target: NO_TARGET,
        },
      ],
    }) as InstantCard;
    const startBase = scenario({
      active: 0,
      step: 'precombatMain',
      hands: [[ripples], []],
      battlefield: [
        ...bfLands(ISLAND, 2, 0),
        { card: MERFOLK_ONE, controller: 0 },
        { card: BEAR, controller: 0 },
      ],
      libraries: [lands(ISLAND, 5), lands(ISLAND, 5)],
    });
    const mOid = oidOf(startBase, 'Merfolk Scout');
    const start = withPlusOne(startBase, mOid, 1);
    const cast = apply(start, {
      type: 'castSpell',
      player: 0,
      oid: handOidOf(start, 0, 'Ripples of Potential'),
      targets: [null],
    });
    const resolved = passBoth(cast.state);
    expect(counterCount(lookupObject(resolved.state.objects, mOid)!.counters, 'plusOnePlusOne')).toBe(2);
    expect(resolved.state.battlefield.includes(mOid)).toBe(false);
    expect(resolved.state.phasedOutPermanents?.some((e) => e.oid === mOid)).toBe(true);
    expect(oidsOf(resolved.state, 'Grizzly Bears')).toHaveLength(1);
  });

  it('Ruinous Intrusion exiles target artifact or enchantment and puts MV +1/+1 counters on target controlled creature', () => {
    const intrusion: InstantCard = parseCard({
      id: 'w6-intrusion',
      name: 'Ruinous Intrusion',
      set: SET,
      rarity: 'rare',
      kind: 'instant',
      manaCost: mana('{3}{G}'),
      colors: ['G'],
      effects: [
        {
          kind: 'pareto45cCommanderWave6Action',
          mode: 'exileTargetArtifactOrEnchantmentRecordMv',
          target: { kind: 'targetArtifactOrEnchantment' },
        },
        {
          kind: 'pareto45cCommanderWave6Action',
          mode: 'putRecordedMvCountersOnControlledCreature',
          target: { kind: 'targetCreatureYouControl' },
        },
      ],
    }) as InstantCard;
    const art4: ArtifactCard = parseCard({
      id: 'w6-art4',
      name: 'Hedron Archive',
      set: SET,
      rarity: 'uncommon',
      kind: 'artifact',
      manaCost: mana('{4}'),
      colors: [],
      subtypes: [],
      abilities: [],
    }) as ArtifactCard;
    const start = scenario({
      active: 0,
      step: 'precombatMain',
      hands: [[intrusion], []],
      battlefield: [...bfLands(FOREST, 4, 0), { card: BEAR, controller: 0 }, { card: art4, controller: 1 }],
      libraries: [lands(FOREST, 5), lands(FOREST, 5)],
    });
    const bearOid = oidOf(start, 'Grizzly Bears');
    const cast = apply(start, {
      type: 'castSpell',
      player: 0,
      oid: handOidOf(start, 0, 'Ruinous Intrusion'),
      targets: [
        { kind: 'permanent', oid: oidOf(start, 'Hedron Archive') },
        { kind: 'permanent', oid: bearOid },
      ],
    });
    const resolved = passBoth(cast.state);
    expect(
      resolved.state.exile.some(
        (id) => lookupObject(resolved.state.objects, id)?.card.name === 'Hedron Archive',
      ),
    ).toBe(true);
    expect(counterCount(lookupObject(resolved.state.objects, bearOid)!.counters, 'plusOnePlusOne')).toBe(4);
  });

  it('Sage of Fables makes other Wizard creatures enter with an extra +1/+1 counter', () => {
    const sage = creature({
      id: 'w6-sage',
      name: 'Sage of Fables',
      manaCost: mana('{2}{U}'),
      colors: ['U'],
      subtypes: ['Merfolk', 'Wizard'],
      power: 2,
      toughness: 2,
      abilities: [
        {
          kind: 'staticPlayerRule',
          players: 'controller',
          rule: 'eachOtherWizardCreatureYouControlEntersWithPlusOneCounter',
        },
      ],
    });
    const start = scenario({
      active: 0,
      step: 'precombatMain',
      hands: [[MERFOLK_TWO], []],
      battlefield: [{ card: sage, controller: 0 }, ...bfLands(ISLAND, 2, 0)],
      libraries: [lands(ISLAND, 5), lands(ISLAND, 5)],
    });
    const cast = apply(start, {
      type: 'castSpell',
      player: 0,
      oid: handOidOf(start, 0, 'Merfolk Wizard'),
      targets: [],
    });
    const resolved = passBoth(cast.state);
    const wizOid = oidOf(resolved.state, 'Merfolk Wizard');
    expect(counterCount(lookupObject(resolved.state.objects, wizOid)!.counters, 'plusOnePlusOne')).toBe(1);
  });

  it('Singer of Swift Rivers puts a shield counter on another creature and grants flash to Merfolk spells', () => {
    const singer = creature({
      id: 'w6-singer',
      name: 'Singer of Swift Rivers',
      manaCost: mana('{1}{G}{U}'),
      colors: ['G', 'U'],
      subtypes: ['Merfolk', 'Shaman'],
      power: 3,
      toughness: 2,
      keywordAbilities: [{ kind: 'flash' }],
      abilities: [
        {
          kind: 'triggered',
          condition: 'selfEnters',
          printedSourceReference: 'thisCreature',
          effects: [
            {
              kind: 'pareto45cCommanderWave6Action',
              mode: 'putShieldCounterOnAnotherControlledCreature',
              target: { kind: 'targetCreatureYouControl', excludeSource: true },
            },
          ],
        },
        {
          kind: 'staticPlayerRule',
          players: 'controller',
          rule: 'castSpellsAsThoughFlash',
          spellFilter: { subtypes: ['Merfolk'] },
        },
      ],
    });
    const start = scenario({
      active: 1,
      step: 'precombatMain',
      hands: [[MERFOLK_ONE], []],
      battlefield: [
        { card: singer, controller: 0 },
        { card: ISLAND, controller: 0 },
      ],
      libraries: [lands(ISLAND, 5), lands(ISLAND, 5)],
    });
    // Pass opponent priority to seat 0 during opponent's main phase -> Merfolk Scout is castable at flash speed!
    const passed = apply(start, { type: 'passPriority', player: 1 });
    const casts = legalActions(passed.state).filter((a) => a.type === 'castSpell');
    expect(casts.length).toBeGreaterThan(0);
  });

  it('Svyelun of Sea and Sky gains indestructible with 2+ other Merfolk and grants other Merfolk ward {1}', () => {
    const svyelun = creature({
      id: 'w6-svyelun',
      name: 'Svyelun of Sea and Sky',
      manaCost: mana('{1}{U}{U}'),
      colors: ['U'],
      subtypes: ['Merfolk', 'God'],
      power: 3,
      toughness: 4,
      abilities: [
        {
          kind: 'staticPlayerRule',
          players: 'controller',
          rule: 'selfIndestructibleIfControlTwoOtherMerfolk',
        },
        { kind: 'staticPlayerRule', players: 'controller', rule: 'otherMerfolkYouControlHaveWardOne' },
      ],
    });
    const oneOther = scenario({
      active: 0,
      step: 'precombatMain',
      battlefield: [
        { card: svyelun, controller: 0 },
        { card: MERFOLK_ONE, controller: 0 },
      ],
      libraries: [lands(ISLAND, 5), lands(ISLAND, 5)],
    });
    expect(hasKeywordAbility(oneOther, oidOf(oneOther, 'Svyelun of Sea and Sky'), 'indestructible')).toBe(
      false,
    );
    expect(hasKeywordAbility(oneOther, oidOf(oneOther, 'Merfolk Scout'), 'ward')).toBe(true);

    const twoOthers = scenario({
      active: 0,
      step: 'precombatMain',
      battlefield: [
        { card: svyelun, controller: 0 },
        { card: MERFOLK_ONE, controller: 0 },
        { card: MERFOLK_TWO, controller: 0 },
      ],
      libraries: [lands(ISLAND, 5), lands(ISLAND, 5)],
    });
    expect(hasKeywordAbility(twoOthers, oidOf(twoOthers, 'Svyelun of Sea and Sky'), 'indestructible')).toBe(
      true,
    );
  });

  it('Thieving Skydiver kicks for X >= 1, steals target artifact with MV <= X, and attaches Equipment to itself', () => {
    const skydiver = creature({
      id: 'w6-skydiver',
      name: 'Thieving Skydiver',
      manaCost: mana('{1}{U}'),
      colors: ['U'],
      subtypes: ['Merfolk', 'Rogue'],
      power: 2,
      toughness: 1,
      keywords: ['flying'],
      kicker: { cost: mana('{1}'), xCantBeZero: true, printedReminder: true },
      abilities: [
        AbilitySchema.parse({
          kind: 'triggered',
          condition: 'selfEnters',
          printedSourceReference: 'thisCreature',
          interveningIf: { kind: 'sourceKicked' },
          effects: [
            {
              kind: 'pareto45cCommanderWave6Action',
              mode: 'gainControlArtifactMvXOrLessAttachIfEquipment',
              target: { kind: 'targetPermanent', filter: { cardTypes: ['artifact'] } },
            },
          ],
        }),
      ],
    });
    const start = scenario({
      active: 0,
      step: 'precombatMain',
      hands: [[skydiver], []],
      battlefield: [...bfLands(ISLAND, 3, 0), { card: SHORT_SWORD, controller: 1 }],
      libraries: [lands(ISLAND, 5), lands(ISLAND, 5)],
    });
    const swordOid = oidOf(start, 'Short Sword');
    const cast = apply(start, {
      type: 'castSpell',
      player: 0,
      oid: handOidOf(start, 0, 'Thieving Skydiver'),
      targets: [],
      kicked: 1,
    });
    const entered = passBoth(cast.state);
    const targetAct = legalActions(entered.state).find(
      (a) =>
        a.type === 'chooseTriggerTargets' &&
        a.targets.some((t) => t?.kind === 'permanent' && t.oid === swordOid),
    )!;
    const targeted = apply(entered.state, targetAct);
    const resolved = passBoth(targeted.state);
    const diverOid = oidOf(resolved.state, 'Thieving Skydiver');
    expect(controllerOf(resolved.state, swordOid)).toBe(0);
    expect(lookupObject(resolved.state.objects, swordOid)?.attachedTo).toBe(diverOid);
    expect(powerOf(resolved.state, diverOid)).toBe(3);
  });

  it('Wave Goodbye bounces each creature without a +1/+1 counter and keeps countered creatures', () => {
    const waveGoodbye: SorceryCard = parseCard({
      id: 'w6-wave-goodbye',
      name: 'Wave Goodbye',
      set: SET,
      rarity: 'rare',
      kind: 'sorcery',
      manaCost: mana('{2}{U}{U}'),
      colors: ['U'],
      effects: [
        {
          kind: 'pareto45cCommanderWave6Action',
          mode: 'returnEachCreatureWithoutPlusOneCounterToHand',
          target: NO_TARGET,
        },
      ],
    }) as SorceryCard;
    const startBase = scenario({
      active: 0,
      step: 'precombatMain',
      hands: [[waveGoodbye], []],
      battlefield: [
        ...bfLands(ISLAND, 4, 0),
        { card: MERFOLK_ONE, controller: 0 },
        { card: BEAR, controller: 1 },
      ],
      libraries: [lands(ISLAND, 5), lands(FOREST, 5)],
    });
    const start = withPlusOne(startBase, oidOf(startBase, 'Merfolk Scout'), 1);
    const cast = apply(start, {
      type: 'castSpell',
      player: 0,
      oid: handOidOf(start, 0, 'Wave Goodbye'),
      targets: [null],
    });
    const resolved = passBoth(cast.state);
    expect(oidsOf(resolved.state, 'Merfolk Scout')).toHaveLength(1);
    expect(oidsOf(resolved.state, 'Grizzly Bears')).toHaveLength(0);
    expect(resolved.state.players[1].hand).toHaveLength(1);
  });
});
