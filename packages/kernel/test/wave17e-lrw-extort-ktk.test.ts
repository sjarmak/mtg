import {
  mana,
  type Card,
  type CreatureCard,
  type EnchantmentCard,
  type InstantCard,
  type LandCard,
} from '@mtg/dsl';
import {
  addMana,
  beginTrace,
  canCounterStackEntry,
  characteristicsOf,
  createGame,
  lookupObject,
  moveObject,
  payFromPool,
  type GameState,
} from '@mtg/kernel';
import { objectFilter } from '../src/continuous';
import { fireTriggeredManaAbilities } from '../src/mana';
import { castMorph, turnFaceUp } from '../src/morph';
import { describe, expect, it } from 'vitest';

function basicLand(id: string, name: 'Swamp' | 'Forest' | 'Island' | 'Mountain' | 'Plains'): LandCard {
  return {
    id,
    name,
    kind: 'land',
    colors: [],
    basicLandType: name,
    producesMana: [],
    supertypes: ['basic'],
    subtypes: [],
    keywords: [],
    abilities: [],
    effects: [],
    costReduction: null,
    rarity: 'common',
    set: { code: 'TST', collectorNumber: 1 },
  };
}

function vanilla(
  id: string,
  name: string,
  power = 2,
  toughness = 2,
  subtypes: string[] = ['Bear'],
): CreatureCard {
  return {
    id,
    name,
    kind: 'creature',
    artifact: false,
    manaCost: mana({ generic: 2 }),
    colors: [],
    supertypes: [],
    subtypes,
    power,
    toughness,
    keywords: [],
    abilities: [],
    effects: [],
    costReduction: null,
    rarity: 'common',
    set: { code: 'TST', collectorNumber: 2 },
  };
}

function morphCard(id: string): CreatureCard {
  return {
    id,
    name: 'Snowhorn Rider',
    kind: 'creature',
    artifact: false,
    manaCost: mana({ generic: 3, G: 1, U: 1, R: 1 }),
    colors: ['U', 'R', 'G'],
    supertypes: [],
    subtypes: ['Human', 'Warrior'],
    power: 5,
    toughness: 5,
    keywords: ['trample'],
    keywordAbilities: [
      { kind: 'morph', cost: mana({ generic: 2, G: 1, U: 1, R: 1 }), printedReminder: true },
    ],
    abilities: [],
    effects: [],
    costReduction: null,
    rarity: 'common',
    set: { code: 'KTK', collectorNumber: 219 },
  };
}

function surrakCard(): CreatureCard {
  return {
    id: 'ktk-226',
    name: 'Surrak Dragonclaw',
    kind: 'creature',
    artifact: false,
    manaCost: mana({ generic: 2, G: 1, U: 1, R: 1 }),
    colors: ['U', 'R', 'G'],
    supertypes: ['legendary'],
    subtypes: ['Human', 'Warrior'],
    power: 6,
    toughness: 6,
    keywords: [],
    keywordAbilities: [{ kind: 'flash' }],
    cannotBeCountered: true,
    abilities: [
      {
        kind: 'staticPlayerRule',
        players: 'controller',
        rule: 'spellsCantBeCountered',
        spellFilter: { cardTypes: ['creature'] },
      },
      {
        kind: 'static',
        scope: 'otherCreaturesYouControl',
        subtype: null,
        modification: { kind: 'grantKeyword', keyword: 'trample' },
      },
    ],
    effects: [],
    costReduction: null,
    rarity: 'mythic',
    set: { code: 'KTK', collectorNumber: 226 },
  };
}

function cryptGhastCard(): CreatureCard {
  return {
    id: 'gtc-61',
    name: 'Crypt Ghast',
    kind: 'creature',
    artifact: false,
    manaCost: mana({ generic: 3, B: 1 }),
    colors: ['B'],
    supertypes: [],
    subtypes: ['Spirit'],
    power: 2,
    toughness: 2,
    keywords: [],
    abilities: [
      {
        kind: 'triggered',
        condition: 'structured',
        event: { kind: 'tapsForMana', subject: { controller: 'you', filter: { subtypes: ['Swamp'] } } },
        effects: [{ kind: 'addMana', produces: ['B'], amount: 1 }],
      },
    ],
    effects: [],
    costReduction: null,
    rarity: 'rare',
    set: { code: 'GTC', collectorNumber: 61 },
  };
}

function blindObedienceCard(): EnchantmentCard {
  return {
    id: 'gtc-6',
    name: 'Blind Obedience',
    kind: 'enchantment',
    manaCost: mana({ generic: 1, W: 1 }),
    colors: ['W'],
    supertypes: [],
    subtypes: [],
    keywords: [],
    abilities: [
      {
        kind: 'staticPlayerRule',
        players: 'eachOpponent',
        rule: 'artifactsAndCreaturesEnterTapped',
      },
    ],
    effects: [],
    costReduction: null,
    rarity: 'rare',
    set: { code: 'GTC', collectorNumber: 6 },
  };
}

function namelessInversionCard(): InstantCard {
  return {
    id: 'lrw-128',
    name: 'Nameless Inversion',
    kind: 'instant',
    kindred: true,
    manaCost: mana({ generic: 1, B: 1 }),
    colors: ['B'],
    supertypes: [],
    subtypes: ['Shapeshifter'],
    keywords: [],
    keywordAbilities: [{ kind: 'changeling' }],
    abilities: [],
    costReduction: null,
    effects: [
      {
        kind: 'pumpUntilEndOfTurn',
        power: 3,
        toughness: -3,
        losesAllCreatureTypes: true,
        target: { kind: 'targetCreature' },
      },
    ],
    rarity: 'common',
    set: { code: 'LRW', collectorNumber: 128 },
  };
}

function deckOf(cards: readonly Card[], fill: Card): Card[] {
  const out = [...cards];
  while (out.length < 40) out.push(fill);
  return out;
}

function startState(d0: Card[], d1: Card[], seed: number): GameState {
  return createGame({
    decks: [
      { name: 'd0', cards: d0 },
      { name: 'd1', cards: d1 },
    ],
    seed: String(seed),
  }).state;
}

describe('wave 17e kernel mechanics', () => {
  it('supports Morph (CR 702.37 / 708): cast face down for {3} as 2/2 colorless nameless typeless creature, then turn face up immediately', () => {
    const morph = morphCard('ktk-219');
    const swamp = basicLand('l-1', 'Swamp');
    const state = startState(deckOf([morph], swamp), deckOf([], swamp), 42);
    let trace = beginTrace(state);
    const handOid = [...trace.state.players[0].hand, ...trace.state.players[0].library].find(
      (id) => lookupObject(trace.state.objects, id)?.card.name === 'Snowhorn Rider',
    );
    expect(handOid).toBeDefined();
    if (!trace.state.players[0].hand.includes(handOid!)) {
      trace = moveObject(trace, handOid!, 'hand', { controller: 0 });
    }

    // Put 3 lands onto battlefield and advance to player 0 main1.
    const lands = trace.state.players[0].library.slice(0, 3);
    for (const l of lands) trace = moveObject(trace, l, 'battlefield', { controller: 0 });
    const s: GameState = {
      ...trace.state,
      turn: { ...trace.state.turn, step: 'precombatMain', active: 0, priority: 0, awaiting: null },
      players: [
        { ...trace.state.players[0], pool: { W: 0, U: 0, B: 0, R: 0, G: 0, C: 3 } },
        trace.state.players[1],
      ],
    };

    const cast = castMorph(beginTrace(s), { type: 'castMorph', player: 0, oid: handOid! });
    expect(cast.state.stack).toHaveLength(1);
    expect(cast.state.stack[0]?.faceDown).toBe(true);

    // Move onto battlefield directly to verify face-down 2/2 characteristics and turn face up.
    const placed = moveObject(beginTrace(cast.state), handOid!, 'battlefield', { controller: 0 });
    const faceDownChars = characteristicsOf(placed.state, handOid!);
    expect(faceDownChars.power).toBe(2);
    expect(faceDownChars.toughness).toBe(2);
    expect(faceDownChars.colors).toEqual([]);
    expect(faceDownChars.subtypes).toEqual([]);
    expect(faceDownChars.keywords).toEqual([]);

    const withMorphMana: GameState = {
      ...placed.state,
      players: [
        { ...placed.state.players[0], pool: { W: 0, U: 1, B: 0, R: 1, G: 1, C: 2 } },
        placed.state.players[1],
      ],
    };
    const turned = turnFaceUp(beginTrace(withMorphMana), { type: 'turnFaceUp', player: 0, oid: handOid! });
    const faceUpChars = characteristicsOf(turned.state, handOid!);
    expect(faceUpChars.power).toBe(5);
    expect(faceUpChars.toughness).toBe(5);
    expect(faceUpChars.subtypes).toEqual(['Human', 'Warrior']);
    expect(faceUpChars.keywords).toContain('trample');
    expect(lookupObject(turned.state.objects, handOid!)?.faceDown).toBeUndefined();
  });

  it('prevents countering creature spells you control with Surrak Dragonclaw (CR 101.2 / 701.5a)', () => {
    const surrak = surrakCard();
    const bear = vanilla('v-1', 'Grizzly Bears');
    const swamp = basicLand('l-1', 'Swamp');
    const state = startState(deckOf([surrak, bear], swamp), deckOf([], swamp), 7);
    let trace = beginTrace(state);
    const surrakOid = [...trace.state.players[0].hand, ...trace.state.players[0].library].find(
      (id) => lookupObject(trace.state.objects, id)?.card.name === 'Surrak Dragonclaw',
    )!;
    const bearOid = [...trace.state.players[0].hand, ...trace.state.players[0].library].find(
      (id) => lookupObject(trace.state.objects, id)?.card.name === 'Grizzly Bears',
    )!;

    trace = moveObject(trace, surrakOid, 'battlefield', { controller: 0 });
    trace = moveObject(trace, bearOid, 'stack', { controller: 0 });
    const s: GameState = {
      ...trace.state,
      stack: [
        {
          oid: bearOid,
          ability: null,
          controller: 0,
          targets: [],
          x: null,
          mode: null,
          triggerContext: null,
          sourceCharacteristics: { colors: [], subtypes: [] },
        },
      ],
    };
    expect(canCounterStackEntry(s, bearOid, 'obj-dummy')).toBe(false);
  });

  it('adds an additional {B} immediately when tapping a Swamp with Crypt Ghast (CR 605.1b)', () => {
    const ghast = cryptGhastCard();
    const swamp = basicLand('l-1', 'Swamp');
    const state = startState(deckOf([ghast], swamp), deckOf([], swamp), 11);
    let trace = beginTrace(state);
    const ghastOid = [...trace.state.players[0].hand, ...trace.state.players[0].library].find(
      (id) => lookupObject(trace.state.objects, id)?.card.name === 'Crypt Ghast',
    )!;
    const swampOid = [...trace.state.players[0].hand, ...trace.state.players[0].library].find(
      (id) => lookupObject(trace.state.objects, id)?.card.name === 'Swamp',
    )!;
    trace = moveObject(trace, ghastOid, 'battlefield', { controller: 0 });
    trace = moveObject(trace, swampOid, 'battlefield', { controller: 0 });
    const triggered = fireTriggeredManaAbilities(trace, 0, swampOid);
    expect(triggered.state.players[0].pool.B).toBe(1);
    expect(triggered.state.stack).toHaveLength(0);
  });

  it('forces opponents artifacts and creatures to enter tapped under Blind Obedience (CR 614.1c)', () => {
    const bo = blindObedienceCard();
    const bear = vanilla('v-2', 'Runeclaw Bear');
    const swamp = basicLand('l-1', 'Swamp');
    const state = startState(deckOf([bo], swamp), deckOf([bear], swamp), 13);
    let trace = beginTrace(state);
    const boOid = [...trace.state.players[0].hand, ...trace.state.players[0].library].find(
      (id) => lookupObject(trace.state.objects, id)?.card.name === 'Blind Obedience',
    )!;
    const bearOid = [...trace.state.players[1].hand, ...trace.state.players[1].library].find(
      (id) => lookupObject(trace.state.objects, id)?.card.name === 'Runeclaw Bear',
    )!;
    trace = moveObject(trace, boOid, 'battlefield', { controller: 0 });
    trace = moveObject(trace, bearOid, 'battlefield', { controller: 1 });
    expect(lookupObject(trace.state.objects, bearOid)?.tapped).toBe(true);
  });

  it('enforces subtype-restricted mana spending (Smokebraider)', () => {
    const pool = addMana(
      { W: 0, U: 0, B: 0, R: 0, G: 0, C: 0 },
      'R',
      2,
      false,
      false,
      undefined,
      'Elemental',
    );
    expect(payFromPool(pool, mana({ R: 1, generic: 1 }), true, true, [], ['Bear'])).toBeNull();
    const paid = payFromPool(pool, mana({ R: 1, generic: 1 }), true, true, [], ['Elemental']);
    expect(paid).not.toBeNull();
    expect(paid!.R).toBe(0);
    expect(paid!.restrictedSubtype).toBeUndefined();
  });

  it('strips all creature types in layer 4 with Nameless Inversion (CR 613.1d / 205.3m)', () => {
    const ni = namelessInversionCard();
    const bear = vanilla('v-3', 'Changeling Bear', 2, 2, ['Bear', 'Warrior']);
    const swamp = basicLand('l-1', 'Swamp');
    const state = startState(deckOf([ni, bear], swamp), deckOf([], swamp), 19);
    let trace = beginTrace(state);
    const bearOid = [...trace.state.players[0].hand, ...trace.state.players[0].library].find(
      (id) => lookupObject(trace.state.objects, id)?.card.name === 'Changeling Bear',
    )!;
    trace = moveObject(trace, bearOid, 'battlefield', { controller: 0 });
    expect(characteristicsOf(trace.state, bearOid).subtypes).toEqual(['Bear', 'Warrior']);
    const s: GameState = {
      ...trace.state,
      continuous: [
        {
          id: 'ce-ni',
          kind: 'typeChange',
          layer: '4',
          affects: objectFilter({ oids: [bearOid] }),
          addTypes: [],
          removeTypes: [],
          addSubtypes: [],
          removeAllSubtypes: false,
          removeAllCreatureTypes: true,
          duration: 'endOfTurn',
          timestamp: 99,
          sourceOid: 'src-ni',
          enabledWhile: null,
        },
      ],
    };
    expect(characteristicsOf(s, bearOid).subtypes).toEqual([]);
  });
});
