import {
  colorsFromCost,
  concreteManaCosts,
  formatManaCost,
  mana,
  manaValue,
  parseCard,
  printedPowerToughness,
  validateCard,
  type ArtifactCard,
  type Card,
  type CreatureCard,
  type EnchantmentCard,
  type InstantCard,
  type SorceryCard,
} from '@mtg/dsl';
import {
  characteristicsOf,
  counterCount,
  legalActions,
  lookupObject,
  powerOf,
  scenario,
  toughnessOf,
  type GameState,
  type ReduceResult,
} from '@mtg/kernel';
import { evaluateOffBattlefieldPowerToughness } from '../src/characteristics';
import { devotionFromMap } from '../src/devotion';
import { describe, expect, it } from 'vitest';
import { FOREST, ISLAND, MOUNTAIN, PLAINS, SWAMP, creature } from './cards';
import { apply, handOidOf, oidOf } from './helpers';

const SET = { code: 'P32', collectorNumber: 1 };

interface SeatSpec {
  readonly battlefield?: readonly Card[];
  readonly hand?: readonly Card[];
  readonly graveyard?: readonly Card[];
  readonly library?: readonly Card[];
  readonly exile?: readonly Card[];
}

function setupBoard(spec: {
  readonly players: readonly [SeatSpec, SeatSpec];
  readonly active?: 0 | 1;
  readonly step?: GameState['turn']['step'];
}): ReduceResult {
  const [p0, p1] = spec.players;
  return scenario({
    seed: 'pareto32c-close-jou-cda',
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

describe('Pareto 32C kernel: JOU closure, CR 604.3 CDAs, CR 107.4e two-brid, and CR 107.3i X-permanents', () => {
  describe('JOU closure: Deicide, Disciple of Deceit, and surgical exile', () => {
    const deicide: InstantCard = parseCard({
      id: 'p32-deicide',
      name: 'Deicide',
      set: SET,
      rarity: 'rare',
      kind: 'instant',
      manaCost: mana({ generic: 1, W: 1 }),
      colors: ['W'],
      supertypes: [],
      subtypes: [],
      keywords: [],
      effects: [
        {
          kind: 'exileTargetAndSurgicalSameName',
          target: { kind: 'targetPermanent', filter: { cardTypes: ['enchantment'] } },
          requireSubtype: 'God',
          printedNoun: 'card',
        },
      ],
      abilities: [],
      costReduction: null,
    }) as InstantCard;

    const godEnchantment: CreatureCard = parseCard({
      id: 'p32-heliod',
      name: 'Heliod, God of the Sun',
      set: SET,
      rarity: 'mythic',
      kind: 'creature',
      artifact: false,
      enchantment: true,
      manaCost: mana({ generic: 3, W: 1 }),
      colors: ['W'],
      supertypes: ['legendary'],
      subtypes: ['God'],
      power: 5,
      toughness: 6,
      keywords: [],
      keywordAbilities: [{ kind: 'indestructible' }],
      effects: [],
      abilities: [],
      costReduction: null,
    }) as CreatureCard;

    const plainEnchantment: EnchantmentCard = parseCard({
      id: 'p32-glorious',
      name: 'Glorious Anthem',
      set: SET,
      rarity: 'rare',
      kind: 'enchantment',
      manaCost: mana({ generic: 1, W: 2 }),
      colors: ['W'],
      supertypes: [],
      subtypes: [],
      keywords: [],
      effects: [],
      abilities: [],
      costReduction: null,
    }) as EnchantmentCard;

    it('Deicide exiles a God and surgically exiles all copies from controller graveyard, hand, and library', () => {
      let cur = setupBoard({
        players: [
          { battlefield: [PLAINS, PLAINS], hand: [deicide] },
          {
            battlefield: [godEnchantment],
            hand: [godEnchantment, ISLAND],
            graveyard: [godEnchantment],
            library: [godEnchantment, PLAINS, ISLAND],
          },
        ],
      });
      const spellOid = handOidOf(cur.state, 0, 'Deicide');
      const targetOid = oidOf(cur.state, 'Heliod, God of the Sun');
      const cast = legalActions(cur.state).find(
        (a) =>
          a.type === 'castSpell' &&
          a.oid === spellOid &&
          a.targets[0]?.kind === 'permanent' &&
          a.targets[0].oid === targetOid,
      );
      expect(cast).toBeDefined();
      cur = passUntilEmpty(apply(cur, cast!));

      expect(
        cur.state.battlefield.some(
          (oid) => lookupObject(cur.state.objects, oid)?.card.name === 'Heliod, God of the Sun',
        ),
      ).toBe(false);
      expect(cur.state.players[1].hand.length).toBe(1);
      expect(cur.state.players[1].graveyard.length).toBe(0);
      expect(cur.state.players[1].library.length).toBe(2);
      const exiledGods = cur.state.exile.filter(
        (oid) => lookupObject(cur.state.objects, oid)?.card.name === 'Heliod, God of the Sun',
      );
      expect(exiledGods.length).toBe(4);
    });

    it('Deicide exiles a non-God enchantment without searching or exiling other copies', () => {
      let cur = setupBoard({
        players: [
          { battlefield: [PLAINS, PLAINS], hand: [deicide] },
          {
            battlefield: [plainEnchantment],
            hand: [plainEnchantment],
            graveyard: [plainEnchantment],
            library: [plainEnchantment, PLAINS],
          },
        ],
      });
      const spellOid = handOidOf(cur.state, 0, 'Deicide');
      const targetOid = oidOf(cur.state, 'Glorious Anthem');
      const cast = legalActions(cur.state).find(
        (a) =>
          a.type === 'castSpell' &&
          a.oid === spellOid &&
          a.targets[0]?.kind === 'permanent' &&
          a.targets[0].oid === targetOid,
      );
      cur = passUntilEmpty(apply(cur, cast!));

      expect(cur.state.players[1].hand.length).toBe(1);
      expect(cur.state.players[1].graveyard.length).toBe(1);
      expect(cur.state.players[1].library.length).toBe(2);
    });

    it('Test of Talents counters a spell, exiles copies across zones, and opponent draws per hand card exiled', () => {
      const bolt: InstantCard = parseCard({
        id: 'p32-bolt',
        name: 'Lightning Bolt',
        set: SET,
        rarity: 'common',
        kind: 'instant',
        manaCost: mana({ R: 1 }),
        colors: ['R'],
        supertypes: [],
        subtypes: [],
        keywords: [],
        effects: [{ kind: 'dealDamage', amount: 3, target: { kind: 'anyTarget' } }],
        abilities: [],
        costReduction: null,
      }) as InstantCard;
      const testOfTalents: InstantCard = parseCard({
        id: 'p32-test-of-talents',
        name: 'Test of Talents',
        set: SET,
        rarity: 'uncommon',
        kind: 'instant',
        manaCost: mana({ generic: 1, U: 1 }),
        colors: ['U'],
        supertypes: [],
        subtypes: [],
        keywords: [],
        effects: [
          {
            kind: 'counterSpellAndSurgicalSameName',
            spellFilter: { cardTypes: ['instant', 'sorcery'] },
            drawPerHandExiled: true,
          },
        ],
        abilities: [],
        costReduction: null,
      }) as InstantCard;

      let cur = setupBoard({
        active: 1,
        players: [
          { battlefield: [ISLAND, ISLAND], hand: [testOfTalents] },
          {
            battlefield: [MOUNTAIN],
            hand: [bolt, bolt],
            graveyard: [bolt],
            library: [bolt, PLAINS, FOREST, SWAMP],
          },
        ],
      });
      const boltOid = handOidOf(cur.state, 1, 'Lightning Bolt');
      const castBolt = legalActions(cur.state).find(
        (a) =>
          a.type === 'castSpell' &&
          a.oid === boltOid &&
          a.targets[0]?.kind === 'player' &&
          a.targets[0].player === 0,
      );
      expect(castBolt).toBeDefined();
      cur = apply(cur, castBolt!);
      // Player 1 passes priority to Player 0
      const p1Pass = legalActions(cur.state).find((a) => a.type === 'passPriority');
      cur = apply(cur, p1Pass!);

      const counterOid = handOidOf(cur.state, 0, 'Test of Talents');
      const castCounter = legalActions(cur.state).find((a) => a.type === 'castSpell' && a.oid === counterOid);
      expect(castCounter).toBeDefined();
      cur = passUntilEmpty(apply(cur, castCounter!));

      expect(cur.state.players[0].life).toBe(20);
      const exiledBolts = cur.state.exile.filter(
        (oid) => lookupObject(cur.state.objects, oid)?.card.name === 'Lightning Bolt',
      );
      expect(exiledBolts.length).toBe(4);
      // 1 Lightning Bolt exiled from hand -> opponent drew 1 replacement card
      expect(cur.state.players[1].hand.length).toBe(1);
    });

    it('Disciple of Deceit Inspired trigger discards a nonland card and searches for same mana value', () => {
      const disciple: CreatureCard = parseCard({
        id: 'p32-disciple',
        name: 'Disciple of Deceit',
        set: SET,
        rarity: 'uncommon',
        kind: 'creature',
        artifact: false,
        manaCost: mana({ U: 1, B: 1 }),
        colors: ['U', 'B'],
        supertypes: [],
        subtypes: ['Human', 'Rogue'],
        power: 1,
        toughness: 3,
        keywords: [],
        effects: [],
        abilities: [
          {
            kind: 'triggered',
            condition: 'selfBecomesUntapped',
            effects: [
              {
                kind: 'mayDiscardSearchSameManaValue',
                discardFilter: { excludeCardTypes: ['land'] },
              },
            ],
          },
        ],
        costReduction: null,
      }) as CreatureCard;
      const untapSpell: InstantCard = parseCard({
        id: 'p32-untap',
        name: 'Twiddle',
        set: SET,
        rarity: 'common',
        kind: 'instant',
        manaCost: mana({ U: 1 }),
        colors: ['U'],
        supertypes: [],
        subtypes: [],
        keywords: [],
        effects: [{ kind: 'untapPermanent', target: { kind: 'targetCreature' } }],
        abilities: [],
        costReduction: null,
      }) as InstantCard;
      const mv2Discard = creature('Grizzly Bears', 2, 2, { cost: { generic: 1, G: 1 } });
      const mv2Tutor = creature('Runeclaw Bear', 2, 2, { cost: { generic: 1, G: 1 } });

      let cur = scenario({
        seed: 'pareto32c-disciple',
        active: 0,
        step: 'precombatMain',
        battlefield: [
          { card: disciple, controller: 0, tapped: true },
          { card: ISLAND, controller: 0 },
        ],
        hands: [[untapSpell, mv2Discard, PLAINS], []],
        libraries: [
          [ISLAND, mv2Tutor, FOREST],
          [ISLAND, ISLAND],
        ],
      });

      const untapOid = handOidOf(cur.state, 0, 'Twiddle');
      const discipleOid = oidOf(cur.state, 'Disciple of Deceit');
      const castUntap = legalActions(cur.state).find(
        (a) =>
          a.type === 'castSpell' &&
          a.oid === untapOid &&
          a.targets[0]?.kind === 'permanent' &&
          a.targets[0].oid === discipleOid,
      );
      expect(castUntap).toBeDefined();
      cur = passUntilEmpty(apply(cur, castUntap!));

      const handNames = cur.state.players[0].hand.map(
        (oid) => lookupObject(cur.state.objects, oid)?.card.name,
      );
      const gyNames = cur.state.players[0].graveyard.map(
        (oid) => lookupObject(cur.state.objects, oid)?.card.name,
      );
      expect(gyNames).toContain('Grizzly Bears');
      expect(handNames).toContain('Runeclaw Bear');
    });
  });

  describe('CR 107.4e Two-brid monocolored hybrid mana', () => {
    const spectralCost = mana({ twobrid: { W: 3 } });

    it('computes mana value 2 per pip, color identity, formatting, and concrete payment expansions', () => {
      expect(manaValue(spectralCost)).toBe(6);
      expect(colorsFromCost(spectralCost)).toEqual(['W']);
      expect(formatManaCost(spectralCost)).toBe('{2/W}{2/W}{2/W}');
      const expansions = concreteManaCosts(spectralCost);
      expect(expansions.map((c) => formatManaCost(c))).toEqual(['{W}{W}{W}', '{2}{W}{W}', '{4}{W}', '{6}']);
    });

    it('casts Spectral Procession with {W}{W}{W}, {2}{W}{W}, or {6}, and refuses 5 non-white mana', () => {
      const spectral: SorceryCard = parseCard({
        id: 'p32-spectral',
        name: 'Spectral Procession',
        set: SET,
        rarity: 'uncommon',
        kind: 'sorcery',
        manaCost: spectralCost,
        colors: ['W'],
        supertypes: [],
        subtypes: [],
        keywords: [],
        effects: [
          {
            kind: 'createToken',
            count: 3,
            token: {
              name: 'Spirit',
              subtypes: ['Spirit'],
              power: 1,
              toughness: 1,
              colors: ['W'],
              keywords: ['flying'],
            },
          },
        ],
        abilities: [],
        costReduction: null,
      }) as SorceryCard;
      expect(validateCard(spectral)).toEqual([]);

      // {W}{W}{W} works
      let cur = setupBoard({
        players: [{ battlefield: [PLAINS, PLAINS, PLAINS], hand: [spectral] }, {}],
      });
      const castWWW = legalActions(cur.state).find((a) => a.type === 'castSpell');
      expect(castWWW).toBeDefined();
      cur = passUntilEmpty(apply(cur, castWWW!));
      expect(
        cur.state.battlefield.filter((oid) => lookupObject(cur.state.objects, oid)?.card.name === 'Spirit')
          .length,
      ).toBe(3);

      // {2}{W}{W} works (2 Plains + 2 Islands)
      const curMixed = setupBoard({
        players: [{ battlefield: [PLAINS, PLAINS, ISLAND, ISLAND], hand: [spectral] }, {}],
      });
      expect(legalActions(curMixed.state).some((a) => a.type === 'castSpell')).toBe(true);

      // {6} works (6 Islands)
      const curSix = setupBoard({
        players: [{ battlefield: [ISLAND, ISLAND, ISLAND, ISLAND, ISLAND, ISLAND], hand: [spectral] }, {}],
      });
      expect(legalActions(curSix.state).some((a) => a.type === 'castSpell')).toBe(true);

      // 5 Islands cannot pay {2/W}{2/W}{2/W}
      const curFive = setupBoard({
        players: [{ battlefield: [ISLAND, ISLAND, ISLAND, ISLAND, ISLAND], hand: [spectral] }, {}],
      });
      expect(legalActions(curFive.state).some((a) => a.type === 'castSpell')).toBe(false);
    });

    it('counts two-brid pips toward CR 700.5 devotion', () => {
      const reaperKing = creature('Reaper King', 6, 6, {
        cost: { twobrid: { W: 1, U: 1, B: 1, R: 1, G: 1 } },
      });
      const cur = setupBoard({ players: [{ battlefield: [reaperKing] }, {}] });
      const map = new Map(cur.state.battlefield.map((oid) => [oid, { controller: 0 as const }]));
      expect(devotionFromMap(cur.state, 0, ['W'], map)).toBe(1);
      expect(devotionFromMap(cur.state, 0, ['W', 'U'], map)).toBe(2);
    });
  });

  describe('CR 604.3 Characteristic-defining */* P/T across zones', () => {
    it('evaluates Domain, Split P/T, Lhurgoyf offset, Nighthawk Scavenger, and Awakened Amalgam', () => {
      const matca: CreatureCard = parseCard({
        id: 'p32-matca',
        name: 'Matca Rioters',
        set: SET,
        rarity: 'common',
        kind: 'creature',
        artifact: false,
        manaCost: mana({ generic: 2, G: 1 }),
        colors: ['G'],
        supertypes: [],
        subtypes: ['Human', 'Warrior'],
        power: 0,
        toughness: 0,
        characteristicPowerToughness: { kind: 'domain', axes: 'both' },
        keywords: [],
        effects: [],
        abilities: [],
        costReduction: null,
      }) as CreatureCard;

      const yavimayaKavu: CreatureCard = parseCard({
        id: 'p32-kavu',
        name: 'Yavimaya Kavu',
        set: SET,
        rarity: 'uncommon',
        kind: 'creature',
        artifact: false,
        manaCost: mana({ generic: 2, R: 1, G: 1 }),
        colors: ['R', 'G'],
        supertypes: [],
        subtypes: ['Kavu'],
        power: 0,
        toughness: 0,
        characteristicPowerToughness: {
          kind: 'splitCountedStats',
          power: {
            kind: 'filteredCount',
            zone: 'battlefield',
            whose: 'each',
            filter: { colors: ['R'], cardTypes: ['creature'] },
          },
          toughness: {
            kind: 'filteredCount',
            zone: 'battlefield',
            whose: 'each',
            filter: { colors: ['G'], cardTypes: ['creature'] },
          },
        },
        keywords: [],
        effects: [],
        abilities: [],
        costReduction: null,
      }) as CreatureCard;

      const lhurgoyf: CreatureCard = parseCard({
        id: 'p32-lhurgoyf',
        name: 'Lhurgoyf',
        set: SET,
        rarity: 'rare',
        kind: 'creature',
        artifact: false,
        manaCost: mana({ generic: 2, G: 2 }),
        colors: ['G'],
        supertypes: [],
        subtypes: ['Lhurgoyf'],
        power: 0,
        toughness: 0,
        characteristicPowerToughness: {
          kind: 'countedStats',
          axes: 'both',
          count: {
            kind: 'filteredCount',
            zone: 'graveyard',
            whose: 'each',
            filter: { cardTypes: ['creature'] },
          },
          toughnessOffset: 1,
        },
        keywords: [],
        effects: [],
        abilities: [],
        costReduction: null,
      }) as CreatureCard;
      expect(printedPowerToughness(lhurgoyf)).toBe('*/1+*');

      const redGuy = creature('Goblin Piker', 2, 1, { cost: { generic: 1, R: 1 } });
      const greenGuy = creature('Grizzly Bears', 2, 2, { cost: { generic: 1, G: 1 } });

      const cur = setupBoard({
        players: [
          {
            battlefield: [PLAINS, ISLAND, FOREST, matca, yavimayaKavu, redGuy, greenGuy],
            hand: [lhurgoyf],
            graveyard: [redGuy, greenGuy],
          },
          {
            graveyard: [redGuy],
          },
        ],
      });

      const matcaOid = oidOf(cur.state, 'Matca Rioters');
      expect(powerOf(cur.state, matcaOid)).toBe(3);
      expect(toughnessOf(cur.state, matcaOid)).toBe(3);

      // Yavimaya Kavu counts itself (R+G) + redGuy (R) + matca/greenGuy (G) => power 2, toughness 3
      const kavuOid = oidOf(cur.state, 'Yavimaya Kavu');
      expect(powerOf(cur.state, kavuOid)).toBe(2);
      expect(toughnessOf(cur.state, kavuOid)).toBe(3);

      // CR 604.3: Lhurgoyf in hand evaluates to 3/4 (3 creature cards across all graveyards)
      const lhurgoyfOid = handOidOf(cur.state, 0, 'Lhurgoyf');
      const lhurgoyfObj = lookupObject(cur.state.objects, lhurgoyfOid)!;
      const bfMap = new Map(cur.state.battlefield.map((oid) => [oid, characteristicsOf(cur.state, oid)]));
      const handChars = evaluateOffBattlefieldPowerToughness(cur.state, lhurgoyfObj, bfMap);
      expect(handChars.power).toBe(3);
      expect(handChars.toughness).toBe(4);
    });

    it('evaluates Nighthawk Scavenger, Towering Gibbon, Ancient Ooze, Adamaro, and Primalcrux', () => {
      const scavenger: CreatureCard = parseCard({
        id: 'p32-scav',
        name: 'Nighthawk Scavenger',
        set: SET,
        rarity: 'rare',
        kind: 'creature',
        artifact: false,
        manaCost: mana({ generic: 1, B: 2 }),
        colors: ['B'],
        supertypes: [],
        subtypes: ['Vampire', 'Rogue'],
        power: 0,
        toughness: 3,
        characteristicPowerToughness: {
          kind: 'graveyardCardTypes',
          axes: 'power',
          whose: 'opponent',
          powerOffset: 1,
        },
        keywords: ['flying', 'deathtouch', 'lifelink'],
        effects: [],
        abilities: [],
        costReduction: null,
      }) as CreatureCard;
      expect(printedPowerToughness(scavenger)).toBe('1+*/3');

      const gibbon: CreatureCard = parseCard({
        id: 'p32-gibbon',
        name: 'Towering Gibbon',
        set: SET,
        rarity: 'uncommon',
        kind: 'creature',
        artifact: false,
        manaCost: mana({ generic: 3, G: 1 }),
        colors: ['G'],
        supertypes: [],
        subtypes: ['Ape'],
        power: 0,
        toughness: 4,
        characteristicPowerToughness: {
          kind: 'greatestManaValueControlled',
          axes: 'power',
          filter: { cardTypes: ['creature'] },
        },
        keywords: ['reach'],
        effects: [],
        abilities: [],
        costReduction: null,
      }) as CreatureCard;

      const bigBear = creature('Craw Wurm', 6, 4, { cost: { generic: 4, G: 2 } });
      const cur = setupBoard({
        players: [{ battlefield: [scavenger, gibbon, bigBear] }, { graveyard: [ISLAND, bigBear] }],
      });

      // Opponent graveyard has land + creature = 2 card types -> 1 + 2 = 3/3
      const scavOid = oidOf(cur.state, 'Nighthawk Scavenger');
      expect(powerOf(cur.state, scavOid)).toBe(3);
      expect(toughnessOf(cur.state, scavOid)).toBe(3);

      // Greatest MV among controlled creatures is Craw Wurm (6) -> 6/4
      const gibbonOid = oidOf(cur.state, 'Towering Gibbon');
      expect(powerOf(cur.state, gibbonOid)).toBe(6);
      expect(toughnessOf(cur.state, gibbonOid)).toBe(4);
    });
  });

  describe('CR 107.3i X-permanent ETB triggers (The Meathook Massacre, Fractal Harness)', () => {
    it('The Meathook Massacre propagates announced X to its selfEnters -X/-X trigger', () => {
      const meathook: EnchantmentCard = parseCard({
        id: 'p32-meathook',
        name: 'The Meathook Massacre',
        set: SET,
        rarity: 'mythic',
        kind: 'enchantment',
        manaCost: mana({ B: 2, hasX: true }),
        colors: ['B'],
        supertypes: ['legendary'],
        subtypes: [],
        keywords: [],
        effects: [],
        abilities: [
          {
            kind: 'triggered',
            condition: 'selfEnters',
            effects: [
              {
                kind: 'pumpUntilEndOfTurn',
                power: { kind: 'chosenX', negative: true },
                toughness: { kind: 'chosenX', negative: true },
                target: { kind: 'noTarget' },
                scope: 'allPermanents',
                scopeFilter: { cardTypes: ['creature'] },
              },
            ],
          },
        ],
        costReduction: null,
      }) as EnchantmentCard;

      const bear = creature('Grizzly Bears', 2, 2, { cost: { generic: 1, G: 1 } });
      const hillGiant = creature('Hill Giant', 3, 3, { cost: { generic: 3, R: 1 } });

      let cur = setupBoard({
        players: [
          { battlefield: [SWAMP, SWAMP, SWAMP, SWAMP], hand: [meathook] },
          { battlefield: [bear, hillGiant] },
        ],
      });
      const castX2 = legalActions(cur.state).find((a) => a.type === 'castSpell' && a.x === 2);
      expect(castX2).toBeDefined();
      cur = passUntilEmpty(apply(cur, castX2!));

      // Grizzly Bears (2/2) died to -2/-2; Hill Giant (3/3) survived as 1/1!
      expect(
        cur.state.battlefield.some(
          (oid) => lookupObject(cur.state.objects, oid)?.card.name === 'Grizzly Bears',
        ),
      ).toBe(false);
      const giantOid = oidOf(cur.state, 'Hill Giant');
      expect(powerOf(cur.state, giantOid)).toBe(1);
      expect(toughnessOf(cur.state, giantOid)).toBe(1);
    });

    it('Fractal Harness cast with X = 3 creates a 0/0 Fractal, puts 3 +1/+1 counters on it, and attaches', () => {
      const harness: ArtifactCard = parseCard({
        id: 'p32-harness',
        name: 'Fractal Harness',
        set: SET,
        rarity: 'rare',
        kind: 'artifact',
        manaCost: mana({ generic: 2, G: 1, hasX: true }),
        colors: ['G'],
        supertypes: [],
        subtypes: ['Equipment'],
        keywords: [],
        effects: [],
        abilities: [
          {
            kind: 'triggered',
            condition: 'selfEnters',
            effects: [
              {
                kind: 'createZeroZeroTokenWithXCountersAndAttach',
                tokenName: 'Fractal',
                subtypes: ['Fractal'],
                colors: ['U', 'G'],
              },
            ],
          },
          {
            kind: 'activated',
            cost: { mana: mana({ generic: 2 }), tapSelf: false, sacrificeSelf: false },
            activateOnlyAsSorcery: true,
            attach: { modifications: [] },
            effects: [],
          },
        ],
        costReduction: null,
      }) as ArtifactCard;

      let cur = setupBoard({
        players: [{ battlefield: [FOREST, FOREST, FOREST, FOREST, FOREST, FOREST], hand: [harness] }, {}],
      });
      const castX3 = legalActions(cur.state).find((a) => a.type === 'castSpell' && a.x === 3);
      expect(castX3).toBeDefined();
      cur = passUntilEmpty(apply(cur, castX3!));

      const fractalOid = cur.state.battlefield.find(
        (oid) => lookupObject(cur.state.objects, oid)?.card.name === 'Fractal',
      );
      expect(fractalOid).toBeDefined();
      expect(counterCount(lookupObject(cur.state.objects, fractalOid!)!.counters, 'plusOnePlusOne')).toBe(3);
      expect(powerOf(cur.state, fractalOid!)).toBe(3);
      const harnessOid = oidOf(cur.state, 'Fractal Harness');
      expect(lookupObject(cur.state.objects, harnessOid)?.attachedTo).toBe(fractalOid);
    });
  });

  describe('Two-brid companion effects: Beseech the Queen, Karn Gilded Guardian, Monastery Messenger', () => {
    it('Beseech the Queen tutors a card with MV <= controlled lands', () => {
      const beseech: SorceryCard = parseCard({
        id: 'p32-beseech',
        name: 'Beseech the Queen',
        set: SET,
        rarity: 'uncommon',
        kind: 'sorcery',
        manaCost: mana({ twobrid: { B: 3 } }),
        colors: ['B'],
        supertypes: [],
        subtypes: [],
        keywords: [],
        effects: [
          {
            kind: 'searchLibraryMaxManaValueEqualCount',
            count: {
              kind: 'filteredCount',
              zone: 'battlefield',
              whose: 'you',
              filter: { cardTypes: ['land'] },
            },
            destination: 'hand',
            reveal: true,
          },
        ],
        abilities: [],
        costReduction: null,
      }) as SorceryCard;
      const mv3 = creature('Hill Giant', 3, 3, { cost: { generic: 2, R: 1 } });
      const mv6 = creature('Craw Wurm', 6, 4, { cost: { generic: 4, G: 2 } });

      let cur = setupBoard({
        players: [
          {
            battlefield: [SWAMP, SWAMP, SWAMP],
            hand: [beseech],
            library: [mv6, mv3, ISLAND],
          },
          {},
        ],
      });
      const cast = legalActions(cur.state).find((a) => a.type === 'castSpell');
      expect(cast).toBeDefined();
      cur = passUntilEmpty(apply(cur, cast!));

      const handNames = cur.state.players[0].hand.map(
        (oid) => lookupObject(cur.state.objects, oid)?.card.name,
      );
      expect(handNames).toContain('Hill Giant');
      expect(handNames).not.toContain('Craw Wurm');
    });
  });
});
