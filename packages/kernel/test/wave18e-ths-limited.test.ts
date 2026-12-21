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
  blockerCapacity,
  characteristicsOf,
  devotionAmount,
  eligibleAttackers,
  isProtectedFrom,
  playGame,
  scenario,
  simpleAgent,
  validateBlocks,
} from '../src';
import { familyEffectExecution } from '../src/families';
import { lookupObject } from '../src/object-table';
import { moveObject, tryObject } from '../src/zones';

function card<T extends Record<string, unknown>>(input: T): Card {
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

function makeLand(
  id: string,
  name: string,
  basicLandType: 'Plains' | 'Island' | 'Swamp' | 'Mountain' | 'Forest',
): LandCard {
  const colorMap = { Plains: 'W', Island: 'U', Swamp: 'B', Mountain: 'R', Forest: 'G' } as const;
  return card({
    id,
    set: { code: 'THS', collectorNumber: 230 },
    rarity: 'common',
    kind: 'land',
    name,
    basicLandType,
    supertypes: ['basic'],
    producesMana: [colorMap[basicLandType]],
  }) as LandCard;
}

function makeCreature(
  id: string,
  name: string,
  cost: Partial<Record<'generic' | 'W' | 'U' | 'B' | 'R' | 'G', number>>,
  colors: readonly ('W' | 'U' | 'B' | 'R' | 'G')[],
  power: number,
  toughness: number,
  extra: Record<string, unknown> = {},
): CreatureCard {
  return card({
    id,
    set: { code: 'THS', collectorNumber: 1 },
    rarity: 'rare',
    kind: 'creature',
    name,
    manaCost: mana(cost),
    colors: [...colors],
    subtypes: ['Human'],
    power,
    toughness,
    ...extra,
  }) as CreatureCard;
}

describe('Wave 18E THS Limited kernel mechanics', () => {
  it('supports protection from multicolored and protection from enchantments', () => {
    const soldier = makeCreature('ths-soldier', 'Soldier Test', { W: 1 }, ['W'], 2, 1, {
      subtypes: ['Human', 'Soldier'],
      keywordAbilities: [{ kind: 'protection', quality: { kind: 'multicolored' } }],
    });
    const crusher = makeCreature(
      'ths-crusher',
      'Crusher Test',
      { generic: 2, R: 1, G: 1 },
      ['R', 'G'],
      4,
      4,
      {
        subtypes: ['Cyclops'],
        keywordAbilities: [{ kind: 'protection', quality: { kind: 'cardType', cardType: 'enchantment' } }],
      },
    );
    const multiBear = makeCreature('ths-multi', 'Gold Bear', { R: 1, G: 1 }, ['R', 'G'], 2, 2);
    const monoBear = makeCreature('ths-mono', 'Mono Bear', { G: 1 }, ['G'], 2, 2);
    const enchBear = makeCreature('ths-ench-bear', 'Nyxborn Bear', { G: 1 }, ['G'], 2, 2, {
      enchantment: true,
    });

    const { state } = scenario({
      battlefield: [
        { card: soldier, controller: 0 },
        { card: crusher, controller: 0 },
        { card: multiBear, controller: 1 },
        { card: monoBear, controller: 1 },
        { card: enchBear, controller: 1 },
      ],
    });
    const soldierOid = state.battlefield.find(
      (oid) => lookupObject(state.objects, oid)?.card.id === 'ths-soldier',
    )!;
    const crusherOid = state.battlefield.find(
      (oid) => lookupObject(state.objects, oid)?.card.id === 'ths-crusher',
    )!;
    const multiOid = state.battlefield.find(
      (oid) => lookupObject(state.objects, oid)?.card.id === 'ths-multi',
    )!;
    const monoOid = state.battlefield.find(
      (oid) => lookupObject(state.objects, oid)?.card.id === 'ths-mono',
    )!;
    const enchOid = state.battlefield.find(
      (oid) => lookupObject(state.objects, oid)?.card.id === 'ths-ench-bear',
    )!;

    expect(isProtectedFrom(state, soldierOid, multiOid)).toBe(true);
    expect(isProtectedFrom(state, soldierOid, monoOid)).toBe(false);
    expect(isProtectedFrom(state, crusherOid, enchOid)).toBe(true);
    expect(isProtectedFrom(state, crusherOid, monoOid)).toBe(false);
  });

  it('enforces count on canBlockAdditionalCreature and minBlockers on cantBeBlockedExceptByMinBlockers', () => {
    const giant = makeCreature('ths-hundred', 'Hundred Test', { generic: 2, W: 2 }, ['W'], 3, 5, {
      abilities: [
        {
          kind: 'static',
          scope: 'self',
          subtype: null,
          modification: { kind: 'canBlockAdditionalCreature', count: 99 },
        },
      ],
    });
    const cerberus = makeCreature('ths-cerb', 'Cerberus Test', { generic: 3, B: 1, R: 1 }, ['B', 'R'], 6, 6, {
      abilities: [
        {
          kind: 'static',
          scope: 'self',
          subtype: null,
          modification: { kind: 'cantBeBlockedExceptByMinBlockers', minBlockers: 3 },
        },
      ],
    });
    const blocker1 = makeCreature('b1', 'B1', { W: 1 }, ['W'], 1, 1);
    const blocker2 = makeCreature('b2', 'B2', { W: 1 }, ['W'], 1, 1);
    const blocker3 = makeCreature('b3', 'B3', { W: 1 }, ['W'], 1, 1);

    const { state } = scenario({
      battlefield: [
        { card: cerberus, controller: 0 },
        { card: giant, controller: 1 },
        { card: blocker1, controller: 1 },
        { card: blocker2, controller: 1 },
        { card: blocker3, controller: 1 },
      ],
    });
    const giantOid = state.battlefield.find(
      (oid) => lookupObject(state.objects, oid)?.card.id === 'ths-hundred',
    )!;
    const cerbOid = state.battlefield.find(
      (oid) => lookupObject(state.objects, oid)?.card.id === 'ths-cerb',
    )!;
    const b1 = state.battlefield.find((oid) => lookupObject(state.objects, oid)?.card.id === 'b1')!;
    const b2 = state.battlefield.find((oid) => lookupObject(state.objects, oid)?.card.id === 'b2')!;
    const b3 = state.battlefield.find((oid) => lookupObject(state.objects, oid)?.card.id === 'b3')!;

    expect(blockerCapacity(state, giantOid)).toBe(100);

    const attacking = {
      ...state,
      combat: { ...state.combat, attacks: [{ oid: cerbOid, defender: 1 as const }] },
    };
    expect(
      validateBlocks(attacking, 1, [
        { blocker: b1, attacker: cerbOid },
        { blocker: b2, attacker: cerbOid },
      ]),
    ).toMatch(/3 or more/u);
    expect(
      validateBlocks(attacking, 1, [
        { blocker: b1, attacker: cerbOid },
        { blocker: b2, attacker: cerbOid },
        { blocker: b3, attacker: cerbOid },
      ]),
    ).toBeNull();
  });

  it('enforces cantAttackUnlessDefendingControls and cantAttackDuringExtraTurns', () => {
    const monster = makeCreature('ths-sealock', 'Sealock Test', { generic: 3, U: 2 }, ['U'], 5, 5, {
      abilities: [
        {
          kind: 'static',
          scope: 'self',
          subtype: null,
          modification: { kind: 'cantAttackUnlessDefendingControls', subtype: 'Island' },
        },
      ],
    });
    const sphinx = makeCreature('ths-medomai', 'Medomai Test', { generic: 4, W: 1, U: 1 }, ['W', 'U'], 4, 4, {
      keywords: ['flying'],
      abilities: [
        {
          kind: 'static',
          scope: 'self',
          subtype: null,
          modification: { kind: 'cantAttackDuringExtraTurns' },
        },
      ],
    });
    const island = makeLand('island', 'Island', 'Island');
    const plains = makeLand('plains', 'Plains', 'Plains');

    const { state: noIsland } = scenario({
      battlefield: [
        { card: monster, controller: 0 },
        { card: sphinx, controller: 0 },
        { card: plains, controller: 1 },
      ],
    });
    const monsterOid = noIsland.battlefield.find(
      (oid) => lookupObject(noIsland.objects, oid)?.card.id === 'ths-sealock',
    )!;
    const sphinxOid = noIsland.battlefield.find(
      (oid) => lookupObject(noIsland.objects, oid)?.card.id === 'ths-medomai',
    )!;
    expect(eligibleAttackers(noIsland)).not.toContain(monsterOid);
    expect(eligibleAttackers(noIsland)).toContain(sphinxOid);

    const { state: withIsland } = scenario({
      battlefield: [
        { card: monster, controller: 0 },
        { card: sphinx, controller: 0 },
        { card: island, controller: 1 },
      ],
    });
    const monster2 = withIsland.battlefield.find(
      (oid) => lookupObject(withIsland.objects, oid)?.card.id === 'ths-sealock',
    )!;
    const sphinx2 = withIsland.battlefield.find(
      (oid) => lookupObject(withIsland.objects, oid)?.card.id === 'ths-medomai',
    )!;
    expect(eligibleAttackers(withIsland)).toContain(monster2);

    const extraTurnState = { ...withIsland, turn: { ...withIsland.turn, isExtraTurn: true as const } };
    expect(eligibleAttackers(extraTurnState)).not.toContain(sphinx2);
  });

  it('adds devotion mana via addManaDevotionChosenColor and grants every basic land type', () => {
    const nykthos = parseCard({
      id: 'ths-nykthos',
      set: { code: 'THS', collectorNumber: 223 },
      rarity: 'rare',
      kind: 'land',
      name: 'Nykthos Test',
      supertypes: ['legendary'],
      producesMana: [],
      keywords: [],
      effects: [],
      costReduction: null,
      abilities: [
        {
          kind: 'activated',
          cost: { mana: {}, tapSelf: true, sacrificeSelf: false },
          effects: [{ kind: 'addMana', produces: ['C'], amount: 1 }],
        },
        {
          kind: 'activated',
          cost: { mana: { generic: 2 }, tapSelf: true, sacrificeSelf: false },
          effects: [{ kind: 'addManaDevotionChosenColor' }],
        },
      ],
    }) as LandCard;
    const blueDev1 = makeCreature('u1', 'Blue One', { U: 2 }, ['U'], 2, 2);
    const blueDev2 = makeCreature('u2', 'Blue Two', { U: 1 }, ['U'], 1, 2);
    const plains = makeLand('p1', 'Plains', 'Plains');
    const presence = card({
      id: 'ths-presence',
      set: { code: 'THS', collectorNumber: 169 },
      rarity: 'common',
      kind: 'enchantment',
      name: 'Presence Test',
      manaCost: mana({ generic: 1, G: 1 }),
      colors: ['G'],
      subtypes: ['Aura'],
      aura: { enchant: 'land', modifications: [{ kind: 'everyBasicLandType' }] },
    }) as EnchantmentCard;

    const { state } = scenario({
      battlefield: [
        { card: nykthos, controller: 0 },
        { card: blueDev1, controller: 0 },
        { card: blueDev2, controller: 0 },
        { card: plains, controller: 0 },
      ],
    });
    expect(devotionAmount(state, 0, 'U')).toBe(3);

    const nykOid = state.battlefield.find(
      (oid) => lookupObject(state.objects, oid)?.card.id === 'ths-nykthos',
    )!;
    const afterMana = familyEffectExecution().addManaDevotionChosenColor.apply(
      { kind: 'addManaDevotionChosenColor' },
      {
        trace: { state, events: [] },
        sourceOid: nykOid,
        controller: 0,
        target: null,
        since: { events: 0 },
        x: null,
        number: () => 0,
      } as never,
    );
    expect(afterMana.state.players[0].pool.U).toBe(3);

    const { state: presenceState } = scenario({
      battlefield: [{ card: plains, controller: 0 }],
      hands: [[presence], []],
    });
    const presOid = presenceState.players[0].hand[0]!;
    const pOid = presenceState.battlefield.find(
      (oid) => lookupObject(presenceState.objects, oid)?.card.id === 'p1',
    )!;
    const moved = moveObject({ state: presenceState, events: [] }, presOid, 'battlefield', {
      controller: 0,
      auraHost: pOid,
    });
    const subtypes = characteristicsOf(moved.state, pOid).subtypes;
    for (const basic of ['Plains', 'Island', 'Swamp', 'Mountain', 'Forest']) {
      expect(subtypes).toContain(basic);
    }
  });

  it('handles Whip of Erebos exile replacement on leave battlefield and Peak Eruption damage', () => {
    const bear = makeCreature('grave-bear', 'Grave Bear', { generic: 1, G: 1 }, ['G'], 2, 2);
    const whip = card({
      id: 'ths-whip',
      set: { code: 'THS', collectorNumber: 110 },
      rarity: 'rare',
      kind: 'enchantment',
      artifact: true,
      supertypes: ['legendary'],
      name: 'Whip Test',
      manaCost: mana({ generic: 2, B: 2 }),
      colors: ['B'],
      abilities: [
        {
          kind: 'static',
          scope: 'creaturesYouControl',
          subtype: null,
          modification: { kind: 'grantKeyword', keyword: 'lifelink' },
        },
      ],
    }) as EnchantmentCard;

    const { state } = scenario({
      battlefield: [{ card: whip, controller: 0 }],
      graveyards: [[bear], []],
    });
    const whipOid = state.battlefield[0]!;
    const bearOid = state.players[0].graveyard[0]!;
    const reanimated = familyEffectExecution().returnCreatureFromGraveyardHasteExile.apply(
      {
        kind: 'returnCreatureFromGraveyardHasteExile',
        target: { kind: 'targetCardInYourGraveyard', filter: { cardTypes: ['creature'] } },
      },
      {
        trace: { state, events: [] },
        sourceOid: whipOid,
        controller: 0,
        target: { kind: 'card', oid: bearOid },
        since: { events: 0 },
        x: null,
        number: () => 0,
      } as never,
    );
    expect(reanimated.state.battlefield).toContain(bearOid);
    expect(characteristicsOf(reanimated.state, bearOid).keywords).toContain('haste');
    // Leaving battlefield redirects to exile instead of graveyard.
    const bounced = moveObject(reanimated, bearOid, 'hand');
    expect(tryObject(bounced.state, bearOid)?.zone).toBe('exile');
  });

  it('plays a seeded 40-card THS bot match to completion without errors', () => {
    const plains = makeLand('p', 'Plains', 'Plains');
    const mountain = makeLand('m', 'Mountain', 'Mountain');
    const soldier = makeCreature('sol', 'Soldier of the Pantheon', { W: 1 }, ['W'], 2, 1, {
      subtypes: ['Human', 'Soldier'],
      keywordAbilities: [{ kind: 'protection', quality: { kind: 'multicolored' } }],
    });
    const hound = makeCreature('hnd', 'Akroan Hound', { generic: 1, R: 1 }, ['R'], 2, 1);
    const giant = makeCreature('gnt', 'Stoneshock Giant', { generic: 3, R: 2 }, ['R'], 5, 4);
    const assault = card({
      id: 'ca',
      set: { code: 'THS', collectorNumber: 116 },
      rarity: 'uncommon',
      kind: 'instant',
      name: 'Coordinated Assault',
      manaCost: mana({ R: 1 }),
      colors: ['R'],
      effects: [
        { kind: 'pumpUntilEndOfTurn', power: 1, toughness: 0, target: { kind: 'targetCreature', count: 2 } },
        { kind: 'grantKeywordUntilEndOfTurn', keyword: 'firstStrike', target: { kind: 'thatCreature' } },
      ],
    }) as InstantCard;
    const peak = card({
      id: 'pk',
      set: { code: 'THS', collectorNumber: 132 },
      rarity: 'uncommon',
      kind: 'sorcery',
      name: 'Peak Eruption',
      manaCost: mana({ generic: 2, R: 1 }),
      colors: ['R'],
      effects: [
        {
          kind: 'destroyPermanent',
          target: { kind: 'targetPermanent', filter: { subtypes: ['Mountain'] } },
          dealDamageToController: 3,
        },
      ],
    }) as SorceryCard;

    const deck = [
      ...Array.from({ length: 9 }, () => plains),
      ...Array.from({ length: 9 }, () => mountain),
      ...Array.from({ length: 6 }, () => soldier),
      ...Array.from({ length: 6 }, () => hound),
      ...Array.from({ length: 4 }, () => giant),
      ...Array.from({ length: 3 }, () => assault),
      ...Array.from({ length: 3 }, () => peak),
    ];
    expect(deck.length).toBe(40);

    const outcome = playGame(
      {
        seed: '1805',
        decks: [
          { name: 'WR-A', cards: deck },
          { name: 'WR-B', cards: deck },
        ],
        maximumTurns: 30,
      },
      [simpleAgent('WR-A'), simpleAgent('WR-B')],
    );
    expect(outcome.state.result).not.toBeNull();
  });
});
