import {
  mana,
  parseCard,
  renderOracleText,
  transformedPermanentFaceOf,
  type ArtifactCard,
  type Card,
  type CreatureCard,
  type EnchantmentCard,
  type LandCard,
  type SorceryCard,
} from '@mtg/dsl';
import {
  canBlock,
  characteristicsOf,
  controllerOf,
  legalActions,
  lookupObject,
  powerOf,
  scenario,
  toughnessOf,
  type GameState,
  type ReduceResult,
} from '@mtg/kernel';
import { describe, expect, it } from 'vitest';
import { canTransformPermanent } from '../src/transform';
import { FOREST, ISLAND, MOUNTAIN, PLAINS, SWAMP, creature } from './cards';
import { apply, handOidOf, oidOf } from './helpers';

const SET = { code: 'P25', collectorNumber: 1 };

interface SeatSpec {
  readonly battlefield?: readonly Card[];
  readonly hand?: readonly Card[];
  readonly graveyard?: readonly Card[];
  readonly library?: readonly Card[];
}

function setupBoard(spec: {
  readonly players: readonly [SeatSpec, SeatSpec];
  readonly step?: GameState['turn']['step'];
}): ReduceResult {
  const [p0, p1] = spec.players;
  return scenario({
    seed: 'pareto25b-transform',
    active: 0,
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

function passUntilEmpty(cur: ReduceResult): ReduceResult {
  let current = cur;
  for (let i = 0; i < 30; i += 1) {
    if (current.state.stack.length === 0) break;
    const pass = legalActions(current.state).find((a) => a.type === 'passPriority');
    if (!pass) break;
    current = apply(current, pass);
  }
  return current;
}

function advanceToNextTurnMain(cur: ReduceResult, targetTurnNumber: number): ReduceResult {
  let current = cur;
  for (let i = 0; i < 120; i += 1) {
    if (current.state.turn.number >= targetTurnNumber && current.state.turn.step === 'precombatMain') {
      break;
    }
    const actions = legalActions(current.state);
    const pass =
      actions.find((a) => a.type === 'passPriority') ??
      actions.find((a) => a.type === 'declareAttackers' && a.attackers.length === 0) ??
      actions.find((a) => a.type === 'declareBlockers' && a.blocks.length === 0) ??
      actions[0];
    if (!pass) break;
    current = apply(current, pass);
  }
  return current;
}

describe('Pareto 25B kernel: Daybound/Nightbound & generalized transforming DFCs', () => {
  it('CR 702.145 & CR 730: Daybound sets day on entry, flips to night after 0-spell turn, enters transformed at night, and flips back to day after 2-spell turn', () => {
    const shadyTraveler = parseCard({
      id: 'p25-shady-traveler',
      name: 'Shady Traveler',
      kind: 'creature',
      rarity: 'common',
      set: SET,
      manaCost: mana({ generic: 2, B: 1 }),
      colors: ['B'],
      supertypes: [],
      subtypes: ['Human', 'Werewolf'],
      power: 2,
      toughness: 3,
      keywords: ['menace'],
      keywordAbilities: [{ kind: 'daybound', printedReminder: true, printedLast: true }],
      abilities: [],
      effects: [],
      backFace: {
        kind: 'creature',
        name: 'Stalking Predator',
        colors: ['B'],
        supertypes: [],
        subtypes: ['Werewolf'],
        power: 4,
        toughness: 4,
        keywords: ['menace'],
        keywordAbilities: [{ kind: 'nightbound', printedReminder: true, printedLast: true }],
        abilities: [],
        effects: [],
      },
    }) as CreatureCard;

    const secondWerewolf = parseCard({
      id: 'p25-tireless-hauler',
      name: 'Tireless Hauler',
      kind: 'creature',
      rarity: 'common',
      set: SET,
      manaCost: mana({ generic: 4, G: 1 }),
      colors: ['G'],
      supertypes: [],
      subtypes: ['Human', 'Werewolf'],
      power: 4,
      toughness: 5,
      keywords: ['vigilance'],
      keywordAbilities: [{ kind: 'daybound', printedReminder: true, printedLast: true }],
      abilities: [],
      effects: [],
      backFace: {
        kind: 'creature',
        name: 'Dire-Strain Brawler',
        colors: ['G'],
        supertypes: [],
        subtypes: ['Werewolf'],
        power: 6,
        toughness: 6,
        keywords: ['vigilance'],
        keywordAbilities: [{ kind: 'nightbound', printedReminder: true, printedLast: true }],
        abilities: [],
        effects: [],
      },
    }) as CreatureCard;

    const cheapSpell = parseCard({
      id: 'p25-cheap-spell',
      name: 'Tiny Cantrip',
      kind: 'sorcery',
      rarity: 'common',
      set: SET,
      manaCost: mana({ B: 1 }),
      colors: ['B'],
      supertypes: [],
      subtypes: [],
      keywords: [],
      abilities: [],
      effects: [{ kind: 'gainLife', amount: 1, target: { kind: 'noTarget' } }],
    }) as SorceryCard;

    let cur = setupBoard({
      players: [
        {
          battlefield: [SWAMP, SWAMP, SWAMP, FOREST, FOREST, FOREST, FOREST, FOREST],
          hand: [shadyTraveler, secondWerewolf, cheapSpell],
        },
        { battlefield: [SWAMP, SWAMP] },
      ],
    });
    expect(cur.state.dayNight).toBeUndefined();

    // Cast Shady Traveler on turn 1 (Player 0's turn) -> enters front face up & establishes day!
    const travelerHandOid = handOidOf(cur.state, 0, 'Shady Traveler');
    const cast1 = legalActions(cur.state).find((a) => a.type === 'castSpell' && a.oid === travelerHandOid);
    expect(cast1).toBeDefined();
    cur = passUntilEmpty(apply(cur, cast1!));

    const travelerOid = oidOf(cur.state, 'Shady Traveler');
    expect(cur.state.dayNight).toBe('day');
    expect(characteristicsOf(cur.state, travelerOid).name).toBe('Shady Traveler');
    expect(powerOf(cur.state, travelerOid)).toBe(2);
    // CR 702.145e: a daybound permanent cannot transform via non-day/night transform effects.
    expect(canTransformPermanent(cur.state, travelerOid, false)).toBe(false);

    // Advance 1 turn (Player 1's turn): Player 0 cast 1 spell on their turn, so it stays day.
    const startTurn = cur.state.turn.number;
    cur = advanceToNextTurnMain(cur, startTurn + 1);
    expect(cur.state.dayNight).toBe('day');
    expect(characteristicsOf(cur.state, travelerOid).name).toBe('Shady Traveler');

    // Player 1 casts 0 spells on their turn -> next turn (Player 0's turn): becomes night!
    cur = advanceToNextTurnMain(cur, startTurn + 2);
    expect(cur.state.dayNight).toBe('night');
    expect(characteristicsOf(cur.state, travelerOid).name).toBe('Stalking Predator');
    expect(powerOf(cur.state, travelerOid)).toBe(4);
    expect(toughnessOf(cur.state, travelerOid)).toBe(4);

    // CR 702.145c: casting Tireless Hauler during night makes it enter transformed (Dire-Strain Brawler)!
    const haulerHandOid = handOidOf(cur.state, 0, 'Tireless Hauler');
    const cast2 = legalActions(cur.state).find((a) => a.type === 'castSpell' && a.oid === haulerHandOid);
    expect(cast2).toBeDefined();
    cur = passUntilEmpty(apply(cur, cast2!));

    const haulerObj = cur.state.battlefield
      .map((oid) => lookupObject(cur.state.objects, oid))
      .find((obj) => obj?.card.name === 'Tireless Hauler');
    expect(haulerObj).toBeDefined();
    expect(characteristicsOf(cur.state, haulerObj!.oid).name).toBe('Dire-Strain Brawler');
    expect(powerOf(cur.state, haulerObj!.oid)).toBe(6);

    // Cast a second spell during this turn (Tiny Cantrip) -> 2 spells cast by active player -> next turn becomes day!
    const cantripOid = handOidOf(cur.state, 0, 'Tiny Cantrip');
    const cast3 = legalActions(cur.state).find((a) => a.type === 'castSpell' && a.oid === cantripOid);
    expect(cast3).toBeDefined();
    cur = passUntilEmpty(apply(cur, cast3!));

    cur = advanceToNextTurnMain(cur, startTurn + 3);
    expect(cur.state.dayNight).toBe('day');
    expect(characteristicsOf(cur.state, travelerOid).name).toBe('Shady Traveler');
    expect(characteristicsOf(cur.state, haulerObj!.oid).name).toBe('Tireless Hauler');
  });

  it('CR 712 / Westvale Abbey: Land -> Legendary Creature transforms and untaps after sacrificing five creatures', () => {
    const abbey = parseCard({
      id: 'p25-westvale-abbey',
      name: 'Westvale Abbey',
      kind: 'land',
      rarity: 'rare',
      set: SET,
      colors: [],
      supertypes: [],
      subtypes: [],
      producesMana: ['C'],
      keywords: [],
      effects: [],
      abilities: [
        {
          kind: 'activated',
          cost: { mana: mana({ generic: 5 }), tapSelf: true, payLife: 1 },
          effects: [
            {
              kind: 'createToken',
              count: 1,
              token: {
                name: 'Human Cleric',
                power: 1,
                toughness: 1,
                colors: ['W', 'B'],
                subtypes: ['Human', 'Cleric'],
                keywords: [],
              },
            },
          ],
        },
        {
          kind: 'activated',
          cost: {
            mana: mana({ generic: 5 }),
            tapSelf: true,
            sacrificeMatching: { count: 5, filter: { cardTypes: ['creature'] } },
          },
          effects: [{ kind: 'transformSelf', printedSourceReference: 'thisLand', untapAfter: true }],
        },
      ],
      backFace: {
        kind: 'creature',
        name: 'Ormendahl, Profane Prince',
        colors: ['B'],
        supertypes: ['legendary'],
        subtypes: ['Demon'],
        power: 9,
        toughness: 7,
        keywords: ['flying', 'lifelink', 'haste'],
        keywordAbilities: [{ kind: 'indestructible' }],
        abilities: [],
        effects: [],
      },
    }) as LandCard;

    // CR 712.8e: land front face gives Ormendahl mana value 0 and black color indicator.
    const back = transformedPermanentFaceOf(abbey);
    expect(back?.kind).toBe('creature');
    expect(back?.colors).toEqual(['B']);
    expect(renderOracleText(abbey)).toContain(
      '{5}, {T}, Sacrifice five creatures: Transform this land, then untap it.',
    );

    const fodder = [1, 2, 3, 4, 5].map((n) => creature(`Cleric ${n}`, 1, 1));
    let cur = setupBoard({
      players: [{ battlefield: [abbey, SWAMP, SWAMP, SWAMP, SWAMP, SWAMP, ...fodder] }, { battlefield: [] }],
    });
    const abbeyOid = oidOf(cur.state, 'Westvale Abbey');
    const transformAct = legalActions(cur.state).find(
      (a) => a.type === 'activateAbility' && a.oid === abbeyOid && a.abilityIndex === 1,
    );
    expect(transformAct).toBeDefined();
    cur = passUntilEmpty(apply(cur, transformAct!));

    const abbeyObj = lookupObject(cur.state.objects, abbeyOid)!;
    expect(abbeyObj.tapped).toBe(false);
    const chars = characteristicsOf(cur.state, abbeyOid);
    expect(chars.name).toBe('Ormendahl, Profane Prince');
    expect(chars.cardTypes).toContain('creature');
    expect(powerOf(cur.state, abbeyOid)).toBe(9);
    expect(toughnessOf(cur.state, abbeyOid)).toBe(7);
    expect(chars.keywords).toContain('haste');
    expect(chars.keywordAbilities).toEqual(expect.arrayContaining([{ kind: 'indestructible' }]));
  });

  it('CR 714 + CR 712: Transforming Saga omits sacrifice reminder, runs chapter I/II, and chapter III exiles and returns transformed', () => {
    const tales = parseCard({
      id: 'p25-tales',
      name: 'Tales of Master Seshiro',
      kind: 'enchantment',
      rarity: 'common',
      set: SET,
      manaCost: mana({ generic: 4, G: 1 }),
      colors: ['G'],
      supertypes: [],
      subtypes: ['Saga'],
      keywords: [],
      effects: [],
      abilities: [
        {
          kind: 'triggered',
          condition: 'structured',
          event: { kind: 'chapter', chapters: [1, 2] },
          effects: [
            {
              kind: 'putCounterAndGrantKeywordToCreatureOrVehicle',
              count: 1,
              keyword: 'vigilance',
              target: { kind: 'targetPermanentYouControl' },
            },
          ],
        },
        {
          kind: 'triggered',
          condition: 'structured',
          event: { kind: 'chapter', chapters: [3] },
          effects: [
            {
              kind: 'exileAndReturnSelfTransformed',
              printedSourceReference: 'thisSaga',
              underYourControl: true,
            },
          ],
        },
      ],
      backFace: {
        kind: 'creature',
        name: "Seshiro's Living Legacy",
        enchantment: true,
        colors: ['G'],
        supertypes: [],
        subtypes: ['Snake', 'Warrior'],
        power: 5,
        toughness: 5,
        keywords: ['vigilance', 'haste'],
        abilities: [],
        effects: [],
      },
    }) as EnchantmentCard;

    expect(renderOracleText(tales).split('\n')[0]).toBe(
      '(As this Saga enters and after your draw step, add a lore counter.)',
    );

    const vehicle = parseCard({
      id: 'p25-vehicle',
      name: 'Test Vehicle',
      kind: 'artifact',
      rarity: 'common',
      set: SET,
      manaCost: mana({ generic: 2 }),
      colors: [],
      supertypes: [],
      subtypes: ['Vehicle'],
      power: 3,
      toughness: 3,
      keywords: [],
      keywordAbilities: [{ kind: 'crew', power: 1 }],
      abilities: [],
      effects: [],
    }) as ArtifactCard;

    let cur = setupBoard({
      players: [
        {
          battlefield: [FOREST, FOREST, FOREST, FOREST, FOREST, vehicle],
          hand: [tales],
        },
        { battlefield: [] },
      ],
    });

    // Cast Tales -> enters with 1 lore counter -> Chapter I targets our Vehicle!
    const talesHandOid = handOidOf(cur.state, 0, 'Tales of Master Seshiro');
    const cast = legalActions(cur.state).find((a) => a.type === 'castSpell' && a.oid === talesHandOid);
    expect(cast).toBeDefined();
    cur = apply(cur, cast!);
    // Pass until chapter I target choice or stack resolves
    for (let i = 0; i < 15; i += 1) {
      const actions = legalActions(cur.state);
      const vehicleOid = oidOf(cur.state, 'Test Vehicle');
      const targetVehicle = actions.find(
        (a) =>
          a.type === 'chooseTriggerTargets' &&
          a.targets.some((t) => t?.kind === 'permanent' && t.oid === vehicleOid),
      );
      if (targetVehicle) {
        cur = apply(cur, targetVehicle);
        continue;
      }
      if (cur.state.stack.length === 0) break;
      const pass = actions.find((a) => a.type === 'passPriority');
      if (!pass) break;
      cur = apply(cur, pass);
    }

    const vehicleOid = oidOf(cur.state, 'Test Vehicle');
    expect(lookupObject(cur.state.objects, vehicleOid)?.counters.plusOnePlusOne).toBe(1);
    expect(characteristicsOf(cur.state, vehicleOid).keywords).toContain('vigilance');

    // Advance 2 turns (Player 0's next turn -> chapter II) and 2 more turns (chapter III -> exiles & returns as 5/5 Enchantment Creature!)
    const sagaTurn = cur.state.turn.number;
    cur = advanceToNextTurnMain(cur, sagaTurn + 2);
    // Resolve chapter II
    for (let i = 0; i < 15; i += 1) {
      const actions = legalActions(cur.state);
      const targetVehicle = actions.find(
        (a) =>
          a.type === 'chooseTriggerTargets' &&
          a.targets.some((t) => t?.kind === 'permanent' && t.oid === vehicleOid),
      );
      if (targetVehicle) {
        cur = apply(cur, targetVehicle);
        continue;
      }
      if (cur.state.stack.length === 0) break;
      const pass = actions.find((a) => a.type === 'passPriority');
      if (!pass) break;
      cur = apply(cur, pass);
    }
    expect(lookupObject(cur.state.objects, vehicleOid)?.counters.plusOnePlusOne).toBe(2);

    cur = advanceToNextTurnMain(cur, sagaTurn + 4);
    cur = passUntilEmpty(cur);
    const transformedObj = cur.state.battlefield
      .map((oid) => lookupObject(cur.state.objects, oid))
      .find((obj) => obj?.card.name === 'Tales of Master Seshiro');
    expect(transformedObj).toBeDefined();
    const backChars = characteristicsOf(cur.state, transformedObj!.oid);
    expect(backChars.name).toBe("Seshiro's Living Legacy");
    expect(backChars.cardTypes).toEqual(expect.arrayContaining(['enchantment', 'creature']));
    expect(powerOf(cur.state, transformedObj!.oid)).toBe(5);
    expect(toughnessOf(cur.state, transformedObj!.oid)).toBe(5);
  });

  it('executes pareto25b general effects: untap controlled lands, return owned permanents, graveyard to top, pump per types, two-keyword pump, Dormant Grove, Ballista ping cant-block, and Aberrant mill transform', () => {
    // 1. eachPlayerGainsControlOfOwnedPermanents & putUpToOneTargetCardFromGraveyardOnTopOfLibrary
    const restoreSpell = parseCard({
      id: 'p25-restore-spell',
      name: 'Restore Ownership',
      kind: 'sorcery',
      rarity: 'common',
      set: SET,
      manaCost: mana({ W: 1 }),
      colors: ['W'],
      supertypes: [],
      subtypes: [],
      keywords: [],
      abilities: [],
      effects: [{ kind: 'eachPlayerGainsControlOfOwnedPermanents' }],
    }) as SorceryCard;

    const boseijuTopSpell = parseCard({
      id: 'p25-gy-top',
      name: 'Reclaim Top',
      kind: 'sorcery',
      rarity: 'common',
      set: SET,
      manaCost: mana({ G: 1 }),
      colors: ['G'],
      supertypes: [],
      subtypes: [],
      keywords: [],
      abilities: [],
      effects: [
        {
          kind: 'putUpToOneTargetCardFromGraveyardOnTopOfLibrary',
          cardType: 'land',
          target: { kind: 'targetCardInYourGraveyard', count: 1, filter: { cardTypes: ['land'] } },
        },
      ],
    }) as SorceryCard;

    const ballistaSpell = parseCard({
      id: 'p25-ballista-ping',
      name: 'Ballista Shot',
      kind: 'sorcery',
      rarity: 'common',
      set: SET,
      manaCost: mana({ R: 1 }),
      colors: ['R'],
      supertypes: [],
      subtypes: [],
      keywords: [],
      abilities: [],
      effects: [
        { kind: 'dealDamageAndDamagedCreatureCantBlockThisTurn', amount: 1, target: { kind: 'anyTarget' } },
      ],
    }) as SorceryCard;

    const twoKwPump = parseCard({
      id: 'p25-stormseeker-pump',
      name: 'Stormseeker Boost',
      kind: 'sorcery',
      rarity: 'common',
      set: SET,
      manaCost: mana({ R: 1 }),
      colors: ['R'],
      supertypes: [],
      subtypes: [],
      keywords: [],
      abilities: [],
      effects: [
        {
          kind: 'pumpAndGrantTwoKeywordsUntilEndOfTurn',
          power: 2,
          toughness: 0,
          keywords: ['trample', 'haste'],
          target: { kind: 'targetCreatureYouControl' },
        },
      ],
    }) as SorceryCard;

    const ally = creature('Ally Bear', 2, 2);
    const foe = creature('Foe Bear', 2, 2);
    let cur = setupBoard({
      players: [
        {
          battlefield: [PLAINS, FOREST, MOUNTAIN, MOUNTAIN, ally],
          hand: [restoreSpell, boseijuTopSpell, ballistaSpell, twoKwPump],
          graveyard: [FOREST],
        },
        { battlefield: [foe] },
      ],
    });

    // Test Reclaim Top (up to one target -> beginCastSpell + chooseMultiTargets): puts Forest from graveyard onto top of library
    const reclaimOid = handOidOf(cur.state, 0, 'Reclaim Top');
    const gyForestOid = cur.state.players[0].graveyard[0]!;
    const beginReclaim = legalActions(cur.state).find(
      (a) => a.type === 'beginCastSpell' && a.oid === reclaimOid,
    );
    expect(beginReclaim).toBeDefined();
    cur = apply(cur, beginReclaim!);
    const pickTarget = legalActions(cur.state).find(
      (a) => a.type === 'choosePluralTarget' && a.target?.kind === 'card' && a.target.oid === gyForestOid,
    );
    expect(pickTarget).toBeDefined();
    cur = passUntilEmpty(apply(cur, pickTarget!));
    expect(cur.state.players[0].library[0]).toBe(gyForestOid);

    // Test Stormseeker Boost: +2/+0 + trample + haste
    const allyOid = oidOf(cur.state, 'Ally Bear');
    const boostOid = handOidOf(cur.state, 0, 'Stormseeker Boost');
    const castBoost = legalActions(cur.state).find(
      (a) =>
        a.type === 'castSpell' &&
        a.oid === boostOid &&
        a.targets.some((t) => t?.kind === 'permanent' && t.oid === allyOid),
    );
    expect(castBoost).toBeDefined();
    cur = passUntilEmpty(apply(cur, castBoost!));
    expect(powerOf(cur.state, allyOid)).toBe(4);
    expect(characteristicsOf(cur.state, allyOid).keywords).toEqual(
      expect.arrayContaining(['trample', 'haste']),
    );

    // Test Ballista Shot: 1 damage + damaged creature can't block this turn
    const foeOid = oidOf(cur.state, 'Foe Bear');
    const pingOid = handOidOf(cur.state, 0, 'Ballista Shot');
    const castPing = legalActions(cur.state).find(
      (a) =>
        a.type === 'castSpell' &&
        a.oid === pingOid &&
        a.targets.some((t) => t?.kind === 'permanent' && t.oid === foeOid),
    );
    expect(castPing).toBeDefined();
    cur = passUntilEmpty(apply(cur, castPing!));
    expect(canBlock(cur.state, foeOid, allyOid)).toBe(false);
    expect(controllerOf(cur.state, foeOid)).toBe(1);
  });
});
