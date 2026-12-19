import { BASIC_LAND_COLOR, parseCard, ZERO_MANA_COST, type Card } from '@mtg/dsl';
import {
  abilitiesOf,
  applyDamage,
  beginTrace,
  characteristicsOf,
  createGame,
  getObject,
  hasCardType,
  hasKeywordAbility,
  hasSubtype,
  legalActions,
  moveObject,
  objectId,
  placeCounters,
  powerOf,
  toughnessOf,
  withObjects,
  type GameState,
  type ObjectId,
  type PlayerId,
} from '@mtg/kernel';
import { givePlayerCounters } from '../src/player-counters';
import { cleanupDiscardCount } from '../src/player-rules';
import { answerEntryColors } from '../src/zones';
import { describe, expect, it } from 'vitest';

const SET = { code: 'NPH', collectorNumber: 1 } as const;

function makeCreature(
  id: string,
  name: string,
  power: number,
  toughness: number,
  extra: Record<string, unknown> = {},
): Card {
  return parseCard({
    id,
    name,
    kind: 'creature',
    manaCost: { ...ZERO_MANA_COST, generic: 2 },
    colors: [],
    rarity: 'common',
    set: SET,
    subtypes: ['Myr'],
    power,
    toughness,
    ...extra,
  });
}

function makeArtifact(id: string, name: string, extra: Record<string, unknown> = {}): Card {
  return parseCard({
    id,
    name,
    kind: 'artifact',
    manaCost: { ...ZERO_MANA_COST, generic: 2 },
    colors: [],
    rarity: 'common',
    set: SET,
    ...extra,
  });
}

function makeEnchantment(id: string, name: string, extra: Record<string, unknown> = {}): Card {
  return parseCard({
    id,
    name,
    kind: 'enchantment',
    manaCost: { ...ZERO_MANA_COST, generic: 2, W: 1 },
    colors: ['W'],
    rarity: 'rare',
    set: SET,
    ...extra,
  });
}

function makeLand(id: string, name: string, basicLandType: 'Plains' | 'Island' | 'Swamp' | 'Mountain' | 'Forest'): Card {
  return parseCard({
    id,
    name,
    kind: 'land',
    supertypes: ['basic'],
    basicLandType,
    producesMana: [BASIC_LAND_COLOR[basicLandType]],
    rarity: 'common',
    set: SET,
  });
}

function freshState(cardsA: Card[] = [], cardsB: Card[] = []): GameState {
  const filler = (prefix: string): Card[] =>
    Array.from({ length: 12 }, (_, i) => makeLand(`${prefix}-land-${i}`, 'Plains', 'Plains'));
  return createGame({
    decks: [
      { name: 'nph-a', cards: [...cardsA, ...filler('a')] },
      { name: 'nph-b', cards: [...cardsB, ...filler('b')] },
    ],
    seed: '19200',
    startingPlayer: 0,
  }).state;
}

function putOnBattlefield(
  state: GameState,
  card: Card,
  player: PlayerId,
  options?: { auraHost?: ObjectId; chosenColor?: 'W' | 'U' | 'B' | 'R' | 'G' },
): { state: GameState; oid: ObjectId } {
  const oid = objectId(state.nextId);
  const obj = {
    oid,
    card,
    owner: player,
    controller: player,
    zone: 'library' as const,
    token: false,
    tapped: false,
    summoningSick: false,
    damage: 0,
    deathtouched: false,
    counters: { plusOnePlusOne: 0, minusOneMinusOne: 0 },
  };
  const withObj: GameState = {
    ...state,
    nextId: state.nextId + 1,
    objects: withObjects(state.objects, { [oid]: obj }),
    players: state.players.map((p, idx) =>
      idx === player ? { ...p, library: [oid, ...p.library] } : p,
    ) as unknown as GameState['players'],
  };
  let moved = moveObject(beginTrace(withObj), oid, 'battlefield', {
    controller: player,
    ...(options?.auraHost === undefined ? {} : { auraHost: options.auraHost }),
  });
  if (moved.state.pendingEntryColorsChoice !== undefined && options?.chosenColor !== undefined) {
    moved = answerEntryColors(moved, [options.chosenColor, options.chosenColor]);
  }
  return { state: moved.state, oid };
}

describe('wave 19b NPH Limited kernel mechanics', () => {
  it('Melira prevents poison counters, prevents -1/-1 counters on your creatures, and strips infect from opponents', () => {
    const melira = makeCreature('nph-melira', 'Melira, Sylvok Outcast', 2, 2, {
      manaCost: { ...ZERO_MANA_COST, generic: 1, G: 1 },
      colors: ['G'],
      supertypes: ['legendary'],
      subtypes: ['Human', 'Scout'],
      abilities: [
        { kind: 'staticPlayerRule', players: 'controller', rule: 'cantGetPoisonCounters' },
        {
          kind: 'staticPlayerRule',
          players: 'controller',
          rule: 'creaturesYouControlCantHaveMinusOneMinusOneCounters',
        },
        {
          kind: 'static',
          scope: 'creaturesOpponentsControl',
          modification: { kind: 'removeKeywordAbility', keywordAbility: 'infect' },
        },
      ],
    });
    const myBear = makeCreature('nph-bear', 'Bear', 2, 2);
    const oppInfect = makeCreature('nph-inf', 'Infecter', 2, 2, {
      keywordAbilities: [{ kind: 'infect' }],
    });

    let { state } = putOnBattlefield(freshState(), melira, 0);
    const bear = putOnBattlefield(state, myBear, 0);
    state = bear.state;
    const inf = putOnBattlefield(state, oppInfect, 1);
    state = inf.state;

    // Poison prevented for Melira's controller, still applies to opponent
    const afterPoison0 = givePlayerCounters(beginTrace(state), 0, 'poison', 3);
    expect(afterPoison0.state.players[0].poison ?? 0).toBe(0);
    const afterPoison1 = givePlayerCounters(afterPoison0, 1, 'poison', 2);
    expect(afterPoison1.state.players[1].poison).toBe(2);

    // -1/-1 counters prevented on Melira's creatures
    const afterMinus = placeCounters(afterPoison1, bear.oid, 'minusOneMinusOne', 2);
    expect(getObject(afterMinus.state, bear.oid).counters.minusOneMinusOne).toBe(0);

    // Opponent creature loses infect
    expect(hasKeywordAbility(afterMinus.state, inf.oid, 'infect')).toBe(false);
  });

  it('Phyrexian Unlife converts damage to poison counters at 0 or less life', () => {
    const unlife = makeEnchantment('nph-unlife', 'Phyrexian Unlife', {
      abilities: [
        { kind: 'staticPlayerRule', players: 'controller', rule: 'cantLoseForZeroOrLessLife' },
        {
          kind: 'staticPlayerRule',
          players: 'controller',
          rule: 'damageToYouAsThoughInfectWhenLifeZeroOrLess',
        },
      ],
    });
    const pinger = makeCreature('nph-ping', 'Pinger', 2, 2);

    let { state } = putOnBattlefield(freshState(), unlife, 0);
    const p = putOnBattlefield(state, pinger, 1);
    state = {
      ...p.state,
      players: [
        { ...p.state.players[0], life: 0 },
        p.state.players[1],
      ] as unknown as GameState['players'],
    };

    const damaged = applyDamage(beginTrace(state), [
      {
        sourceOid: p.oid,
        controller: 1,
        recipient: { kind: 'player', player: 0 },
        amount: 3,
        combat: false,
        deathtouch: false,
        lifelink: false,
        preventable: true,
      },
    ]);
    expect(damaged.state.players[0].life).toBe(0);
    expect(damaged.state.players[0].poison).toBe(3);
  });

  it('Jin-Gitaxias reduces each opponent maximum hand size by seven', () => {
    const jin = makeCreature('nph-jin', 'Jin-Gitaxias, Core Augur', 5, 4, {
      manaCost: { ...ZERO_MANA_COST, generic: 8, U: 2 },
      colors: ['U'],
      supertypes: ['legendary'],
      subtypes: ['Phyrexian', 'Praetor'],
      abilities: [{ kind: 'staticGameRule', rule: 'opponentsMaxHandSizeReducedBySeven' }],
    });
    const { state } = putOnBattlefield(freshState(), jin, 0);
    expect(cleanupDiscardCount(state, 1)).toBe(state.players[1].hand.length);
  });

  it('Urabrask makes opponents creatures enter tapped', () => {
    const urabrask = makeCreature('nph-ura', 'Urabrask the Hidden', 4, 4, {
      manaCost: { ...ZERO_MANA_COST, generic: 3, R: 2 },
      colors: ['R'],
      supertypes: ['legendary'],
      subtypes: ['Phyrexian', 'Praetor'],
      abilities: [
        {
          kind: 'static',
          scope: 'creaturesYouControl',
          modification: { kind: 'grantKeyword', keyword: 'haste' },
        },
        {
          kind: 'staticPlayerRule',
          players: 'eachOpponent',
          rule: 'creaturesOpponentsControlEnterTapped',
        },
      ],
    });
    const { state } = putOnBattlefield(freshState(), urabrask, 0);
    const opp = putOnBattlefield(state, makeCreature('opp-c', 'Opp', 2, 2), 1);
    const mine = putOnBattlefield(opp.state, makeCreature('my-c', 'Mine', 2, 2), 0);
    expect(getObject(mine.state, opp.oid).tapped).toBe(true);
    expect(getObject(mine.state, mine.oid).tapped).toBe(false);
  });

  it('Evil Presence turns an enchanted land into a Swamp', () => {
    const evilPresence = makeEnchantment('nph-evil', 'Evil Presence', {
      manaCost: { ...ZERO_MANA_COST, B: 1 },
      colors: ['B'],
      subtypes: ['Aura'],
      aura: {
        enchant: 'land',
        modifications: [{ kind: 'becomesBasicLandType', landType: 'Swamp' }],
      },
      abilities: [],
    });
    const { state: initialState, oid: landOid } = putOnBattlefield(
      freshState(),
      makeLand('l-1', 'Plains', 'Plains'),
      1,
    );
    const aura = putOnBattlefield(initialState, evilPresence, 0, { auraHost: landOid });
    const state = aura.state;
    expect(hasSubtype(state, landOid, 'Swamp')).toBe(true);
    expect(hasSubtype(state, landOid, 'Plains')).toBe(false);
    expect(abilitiesOf(state, landOid).length).toBe(1);
  });

  it('Bludgeon Brawl turns noncreature non-Equipment artifacts into Equipment with equip {X}', () => {
    const brawl = makeEnchantment('nph-brawl', 'Bludgeon Brawl', {
      manaCost: { ...ZERO_MANA_COST, generic: 2, R: 1 },
      colors: ['R'],
      abilities: [{ kind: 'staticGameRule', rule: 'noncreatureNonEquipmentArtifactsAreEquipment' }],
    });
    const relic = makeArtifact('nph-relic', 'Relic', {
      manaCost: { ...ZERO_MANA_COST, generic: 3 },
    });
    let { state } = putOnBattlefield(freshState(), brawl, 0);
    const r = putOnBattlefield(state, relic, 0);
    state = r.state;

    expect(hasCardType(state, r.oid, 'artifact')).toBe(true);
    expect(hasSubtype(state, r.oid, 'Equipment')).toBe(true);
    const equip = abilitiesOf(state, r.oid).find((a) => a.kind === 'activated' && a.attach !== undefined);
    expect(equip).toBeDefined();
    if (equip?.kind === 'activated') {
      expect(equip.cost.mana.generic).toBe(3);
    }
  });

  it('Caged Sun boosts creatures of the chosen color by +1/+1', () => {
    const sun = makeArtifact('nph-sun', 'Caged Sun', {
      manaCost: { ...ZERO_MANA_COST, generic: 6 },
      entryReplacement: { kind: 'chooseColor' },
      abilities: [
        {
          kind: 'static',
          scope: 'creaturesYouControl',
          modification: { kind: 'statBonusOfChosenColor', power: 1, toughness: 1 },
        },
        {
          kind: 'triggered',
          condition: 'landAbilityAddsChosenColorMana',
          effects: [{ kind: 'addManaOfChosenColor' }],
        },
      ],
    });
    const whiteGuy = makeCreature('nph-w', 'Soldier', 2, 2, {
      manaCost: { ...ZERO_MANA_COST, W: 1 },
      colors: ['W'],
    });
    const { state } = putOnBattlefield(freshState(), sun, 0, { chosenColor: 'W' });
    const w = putOnBattlefield(state, whiteGuy, 0);
    expect(powerOf(w.state, w.oid)).toBe(3);
    expect(toughnessOf(w.state, w.oid)).toBe(3);
  });

  it('Phyrexian Metamorph validates as a 0/0 artifact creature copy replacement', () => {
    const metamorph = parseCard({
      id: 'nph-metamorph',
      name: 'Phyrexian Metamorph',
      kind: 'creature',
      artifact: true,
      manaCost: { ...ZERO_MANA_COST, generic: 3, phyrexian: { U: 1 } },
      colors: ['U'],
      rarity: 'rare',
      set: SET,
      subtypes: ['Phyrexian', 'Shapeshifter'],
      power: 0,
      toughness: 0,
      entryReplacement: {
        kind: 'entersAsCopyOfCreature',
        artifactOrCreature: true,
        except: { addArtifactType: true },
      },
      abilities: [],
    });
    expect(metamorph.kind).toBe('creature');
    if (metamorph.kind === 'creature') {
      expect(metamorph.power).toBe(0);
      expect(metamorph.toughness).toBe(0);
      expect(metamorph.artifact).toBe(true);
    }
  });

  it('Norn\'s Annex validates as a Phyrexian-white noncreature artifact and Myr Superion validates spendOnlyCreatureMana', () => {
    const annex = makeArtifact('nph-annex', "Norn's Annex", {
      manaCost: { ...ZERO_MANA_COST, generic: 3, phyrexian: { W: 2 } },
      colors: ['W'],
      abilities: [
        {
          kind: 'staticPlayerRule',
          players: 'eachOpponent',
          rule: 'attackControllerOrPlaneswalkersTaxedPhyrexianWhite',
        },
      ],
    });
    const superion = makeCreature('nph-superion', 'Myr Superion', 5, 6, {
      artifact: true,
      spendOnlyCreatureMana: true,
    });
    expect(annex.kind).toBe('artifact');
    expect(superion.kind === 'creature' && superion.spendOnlyCreatureMana).toBe(true);
  });

  it('Puresteel Paladin grants equip {0} with metalcraft', () => {
    const paladin = makeCreature('nph-paladin', 'Puresteel Paladin', 2, 2, {
      manaCost: { ...ZERO_MANA_COST, W: 2 },
      colors: ['W'],
      abilities: [
        {
          kind: 'staticPlayerRule',
          players: 'controller',
          rule: 'equipmentYouControlHaveEquipZero',
        },
      ],
    });
    const eq = makeArtifact('nph-eq', 'Blade', {
      subtypes: ['Equipment'],
      abilities: [
        {
          kind: 'activated',
          cost: { mana: { ...ZERO_MANA_COST, generic: 3 }, tapSelf: false, sacrificeSelf: false },
          effects: [],
          attach: { modifications: [{ kind: 'statBonus', power: 2, toughness: 0 }] },
        },
      ],
    });
    let { state } = putOnBattlefield(freshState(), paladin, 0);
    const e1 = putOnBattlefield(state, eq, 0);
    const e2 = putOnBattlefield(e1.state, makeArtifact('nph-a2', 'Rock'), 0);
    const e3 = putOnBattlefield(e2.state, makeArtifact('nph-a3', 'Pebble'), 0);
    state = e3.state;

    const equipAbility = abilitiesOf(state, e1.oid).find((a) => a.kind === 'activated' && a.attach !== undefined);
    expect(equipAbility?.kind === 'activated' ? equipAbility.cost.mana.generic : -1).toBe(0);
    expect(characteristicsOf(state, e1.oid).subtypes).toContain('Equipment');
    // Ensure legalActions works cleanly with new state fields
    expect(Array.isArray(legalActions(state))).toBe(true);
  });
});
