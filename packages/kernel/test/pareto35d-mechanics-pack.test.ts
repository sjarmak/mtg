import {
  mana,
  parseCard,
  renderOracleText,
  validateCard,
  type ArtifactCard,
  type Card,
  type CreatureCard,
  type InstantCard,
  type SorceryCard,
} from '@mtg/dsl';
import {
  characteristicsOf,
  counterCount,
  hasKeyword,
  lookupObject,
  moveObject,
  pendingDecision,
  reduce,
  scenario,
  type GameState,
} from '@mtg/kernel';
import { describe, expect, it } from 'vitest';
import { FOREST, ISLAND, MOUNTAIN, PLAINS, SWAMP, creature } from './cards';
import { handOidOf, oidOf } from './helpers';

const SET = { code: 'P35', collectorNumber: 1 };

interface SeatSpec {
  readonly battlefield?: readonly Card[];
  readonly hand?: readonly Card[];
  readonly graveyard?: readonly Card[];
  readonly library?: readonly Card[];
  readonly life?: number;
}

function setupBoard(spec: {
  readonly players: readonly [SeatSpec, SeatSpec];
  readonly step?: GameState['turn']['step'];
  readonly active?: 0 | 1;
}): GameState {
  const [p0, p1] = spec.players;
  const state = scenario({
    seed: 'pareto35d-mechanics-pack',
    active: spec.active ?? 0,
    step: spec.step ?? 'precombatMain',
    battlefield: [
      ...(p0.battlefield ?? []).map((card) => ({ card, controller: 0 as const })),
      ...(p1.battlefield ?? []).map((card) => ({ card, controller: 1 as const })),
    ],
    hands: [[...(p0.hand ?? [])], [...(p1.hand ?? [])]],
    graveyards: [[...(p0.graveyard ?? [])], [...(p1.graveyard ?? [])]],
    libraries: [
      [...(p0.library ?? [PLAINS, PLAINS, PLAINS, PLAINS])],
      [...(p1.library ?? [SWAMP, SWAMP, SWAMP, SWAMP])],
    ],
  }).state;
  if (p0.life === undefined && p1.life === undefined) return state;
  return {
    ...state,
    players: [
      { ...state.players[0], life: p0.life ?? state.players[0].life },
      { ...state.players[1], life: p1.life ?? state.players[1].life },
    ],
  };
}

function resolveStack(start: GameState): GameState {
  let cur = start;
  for (let i = 0; i < 40; i += 1) {
    const dec = pendingDecision(cur);
    if (dec === null) break;
    if (dec.kind === 'triggerOrder') {
      cur = reduce(cur, dec.options[0]!).state;
      continue;
    }
    if (cur.stack.length === 0) break;
    if (dec.kind !== 'priority') break;
    cur = reduce(cur, { type: 'passPriority', player: dec.player }).state;
  }
  return cur;
}

describe('Pareto 35D Mechanics Pack: DSL + Kernel CR execution', () => {
  it('executes addActivatedMana for non-tap-cost mana abilities (Heritage Druid & Ramos)', () => {
    const heritageDruid = parseCard({
      id: 'p35-heritage-druid',
      name: 'Heritage Druid',
      kind: 'creature',
      set: SET,
      rarity: 'rare',
      colors: ['G'],
      manaCost: mana({ G: 1 }),
      supertypes: [],
      subtypes: ['Elf', 'Druid'],
      power: 1,
      toughness: 1,
      keywords: [],
      abilities: [
        {
          kind: 'activated',
          cost: {
            mana: mana({}),
            tapSelf: false,
            sacrificeSelf: false,
            tapMatching: { count: 3, filter: { subtypes: ['Elf'] } },
          },
          effects: [{ kind: 'addActivatedMana', fixed: { G: 3 } }],
        },
      ],
    }) as CreatureCard;
    expect(validateCard(heritageDruid)).toEqual([]);
    expect(renderOracleText(heritageDruid)).toContain('Add {G}{G}{G}.');

    const elfA = creature('Elf A', 1, 1, { subtypes: ['Elf'] });
    const elfB = creature('Elf B', 1, 1, { subtypes: ['Elf'] });
    const start = setupBoard({
      players: [{ battlefield: [heritageDruid, elfA, elfB] }, {}],
    });
    const druidOid = oidOf(start, 'Heritage Druid');
    const aOid = oidOf(start, 'Elf A');
    const bOid = oidOf(start, 'Elf B');

    const activated = reduce(start, {
      type: 'activateAbility',
      player: 0,
      oid: druidOid,
      abilityIndex: 0,
      targets: [null],
      sacrifices: [],
      taps: [druidOid, aOid, bOid],
    }).state;
    const resolved = resolveStack(activated);
    expect(resolved.players[0].pool.G).toBe(3);

    const hornOfRamos = parseCard({
      id: 'p35-horn-of-ramos',
      name: 'Horn of Ramos',
      kind: 'artifact',
      set: SET,
      rarity: 'rare',
      colors: [],
      manaCost: mana({ generic: 3 }),
      supertypes: [],
      subtypes: [],
      keywords: [],
      abilities: [
        {
          kind: 'activated',
          cost: { mana: mana({}), tapSelf: true, sacrificeSelf: false },
          effects: [{ kind: 'addMana', produces: ['G'], amount: 1 }],
        },
        {
          kind: 'activated',
          cost: { mana: mana({}), tapSelf: false, sacrificeSelf: true },
          effects: [{ kind: 'addActivatedMana', fixed: { G: 1 } }],
        },
      ],
    }) as ArtifactCard;
    expect(validateCard(hornOfRamos)).toEqual([]);
  });

  it('executes CR 702.35 Madness: discarding exiles the card and allows casting for its madness cost', () => {
    const obsessiveSearch = parseCard({
      id: 'p35-obsessive-search',
      name: 'Obsessive Search',
      kind: 'instant',
      set: SET,
      rarity: 'common',
      colors: ['U'],
      manaCost: mana({ U: 1 }),
      supertypes: [],
      subtypes: [],
      keywords: [],
      keywordAbilities: [{ kind: 'madness', cost: mana({ U: 1 }), printedReminder: true, printedLast: true }],
      abilities: [],
      effects: [{ kind: 'drawCards', count: 1, target: { kind: 'noTarget' } }],
    }) as InstantCard;
    expect(validateCard(obsessiveSearch)).toEqual([]);
    expect(renderOracleText(obsessiveSearch)).toContain('Madness {U}');

    const looter = parseCard({
      id: 'p35-discarder',
      name: 'Forced Discard',
      kind: 'sorcery',
      set: SET,
      rarity: 'common',
      colors: ['U'],
      manaCost: mana({ U: 1 }),
      supertypes: [],
      subtypes: [],
      keywords: [],
      abilities: [],
      effects: [{ kind: 'discardCards', count: 1, target: { kind: 'noTarget' } }],
    }) as SorceryCard;

    const start = setupBoard({
      players: [
        {
          battlefield: [ISLAND, ISLAND],
          hand: [looter, obsessiveSearch],
        },
        {},
      ],
    });
    const looterOid = handOidOf(start, 0, 'Forced Discard');
    const searchOid = handOidOf(start, 0, 'Obsessive Search');

    // Cast Forced Discard
    let cur = reduce(start, {
      type: 'castSpell',
      player: 0,
      oid: looterOid,
      targets: [null],
    }).state;
    cur = resolveStack(cur);
    // CR 702.35a: Obsessive Search is exiled instead of put into graveyard
    const exiledSearch = lookupObject(cur.objects, searchOid);
    expect(exiledSearch?.zone).toBe('exile');
    expect(exiledSearch?.madnessExiledBy).toBe(0);

    // Legal actions should offer casting Obsessive Search for its madness cost!
    const dec = pendingDecision(cur);
    expect(dec?.kind).toBe('priority');
    if (dec?.kind === 'priority') {
      const madnessCast = dec.options.find(
        (a) => a.type === 'castSpell' && a.oid === searchOid && a.castingCost === 'madness',
      );
      expect(madnessCast).toBeDefined();
      cur = reduce(cur, madnessCast!).state;
      cur = resolveStack(cur);
      expect(cur.players[0].hand.length).toBe(1);
    }
  });

  it('executes CR 702.146 Disturb: cast transformed from graveyard and exile from anywhere', () => {
    const lunarchVeteran = parseCard({
      id: 'p35-lunarch-veteran',
      name: 'Lunarch Veteran',
      kind: 'creature',
      set: SET,
      rarity: 'common',
      colors: ['W'],
      manaCost: mana({ W: 1 }),
      supertypes: [],
      subtypes: ['Human', 'Cleric'],
      power: 1,
      toughness: 1,
      keywords: [],
      keywordAbilities: [
        { kind: 'disturb', cost: mana({ generic: 1, W: 1 }), printedReminder: true, printedLast: true },
      ],
      abilities: [],
      backFace: {
        name: 'Luminous Phantom',
        kind: 'creature',
        colors: ['W'],
        supertypes: [],
        subtypes: ['Spirit', 'Cleric'],
        power: 1,
        toughness: 1,
        keywords: ['flying'],
        abilities: [
          {
            kind: 'static',
            scope: 'self',
            subtype: null,
            modification: { kind: 'exileInsteadOfDying', fromAnywhere: true },
          },
        ],
      },
    }) as CreatureCard;
    expect(validateCard(lunarchVeteran)).toEqual([]);
    expect(renderOracleText(lunarchVeteran)).toContain('Disturb {1}{W}');

    const start = setupBoard({
      players: [
        {
          battlefield: [PLAINS, PLAINS],
          graveyard: [lunarchVeteran],
        },
        {},
      ],
    });
    const vetOid = start.players[0].graveyard[0]!;
    const dec = pendingDecision(start);
    expect(dec?.kind).toBe('priority');
    if (dec?.kind === 'priority') {
      const disturbCast = dec.options.find(
        (a) => a.type === 'castSpell' && a.oid === vetOid && a.castingCost === 'disturb',
      );
      expect(disturbCast).toBeDefined();
      const afterCast = resolveStack(reduce(start, disturbCast!).state);
      const perm = lookupObject(afterCast.objects, vetOid);
      expect(perm?.zone).toBe('battlefield');
      expect(hasKeyword(afterCast, vetOid, 'flying')).toBe(true);
      expect(characteristicsOf(afterCast, vetOid).name).toBe('Luminous Phantom');

      // Moving Luminous Phantom to graveyard exiles it instead!
      const moved = moveObject({ state: afterCast, events: [] }, vetOid, 'graveyard');
      expect(lookupObject(moved.state.objects, vetOid)?.zone).toBe('exile');
    }
  });

  it('executes CR 702.165 Backup N: puts +1/+1 counters and grants keywords to another creature until EOT', () => {
    const saiba = parseCard({
      id: 'p35-saiba-cryptomancer',
      name: 'Saiba Cryptomancer',
      kind: 'creature',
      set: SET,
      rarity: 'common',
      colors: ['U'],
      manaCost: mana({ generic: 1, U: 1 }),
      supertypes: [],
      subtypes: ['Moonfolk', 'Ninja'],
      power: 0,
      toughness: 1,
      keywords: [],
      keywordAbilities: [{ kind: 'flash' }, { kind: 'hexproof' }],
      abilities: [
        {
          kind: 'triggered',
          condition: 'selfEnters',
          effects: [
            {
              kind: 'backupTargetCreature',
              amount: 1,
              target: { kind: 'targetCreature' },
              grantedKeywords: ['hexproof'],
              printedReminder: true,
            },
          ],
        },
      ],
    }) as CreatureCard;
    expect(validateCard(saiba)).toEqual([]);

    const bear = creature('Grizzly Bears', 2, 2);
    const start = setupBoard({
      players: [{ battlefield: [ISLAND, ISLAND, bear], hand: [saiba] }, {}],
    });
    const bearOid = oidOf(start, 'Grizzly Bears');
    const saibaHandOid = handOidOf(start, 0, 'Saiba Cryptomancer');

    let cur = reduce(start, {
      type: 'castSpell',
      player: 0,
      oid: saibaHandOid,
      targets: [],
    }).state;
    cur = resolveStack(cur);
    const trigDec = pendingDecision(cur);
    expect(trigDec?.kind).toBe('triggerTargets');
    if (trigDec?.kind === 'triggerTargets') {
      cur = reduce(cur, {
        type: 'chooseTriggerTargets',
        player: 0,
        oid: trigDec.oid,
        targets: [{ kind: 'permanent', oid: bearOid }],
      }).state;
      cur = resolveStack(cur);
    }
    expect(counterCount(lookupObject(cur.objects, bearOid)!.counters, 'plusOnePlusOne')).toBe(1);
    expect(characteristicsOf(cur, bearOid).keywordAbilities.some((a) => a.kind === 'hexproof')).toBe(true);
  });

  it('executes CR 702.171 Saddle N: taps creatures to saddle Mount and enables attacks-while-saddled trigger', () => {
    const mount = parseCard({
      id: 'p35-brightfield-mustang',
      name: 'Brightfield Mustang',
      kind: 'creature',
      set: SET,
      rarity: 'common',
      colors: ['W'],
      manaCost: mana({ generic: 3, W: 1 }),
      supertypes: [],
      subtypes: ['Horse', 'Mount'],
      power: 3,
      toughness: 3,
      keywords: [],
      keywordAbilities: [{ kind: 'saddle', power: 2, printedReminder: true, printedLast: true }],
      abilities: [
        {
          kind: 'triggered',
          condition: 'selfAttacks',
          interveningIf: { kind: 'sourceIsSaddled' },
          effects: [{ kind: 'gainLife', amount: 2, target: { kind: 'noTarget' } }],
        },
      ],
    }) as CreatureCard;
    expect(validateCard(mount)).toEqual([]);
    expect(renderOracleText(mount)).toContain('Saddle 2');

    const rider = creature('Knight Rider', 2, 2);
    const start = setupBoard({
      players: [{ battlefield: [mount, rider] }, {}],
    });
    const mountOid = oidOf(start, 'Brightfield Mustang');
    const riderOid = oidOf(start, 'Knight Rider');

    const dec = pendingDecision(start);
    expect(dec?.kind).toBe('priority');
    if (dec?.kind === 'priority') {
      const saddleAct = dec.options.find((a) => a.type === 'saddleMount' && a.oid === mountOid);
      expect(saddleAct).toBeDefined();
      const saddled = reduce(start, saddleAct!).state;
      expect(lookupObject(saddled.objects, riderOid)?.tapped).toBe(true);
      expect(lookupObject(saddled.objects, mountOid)?.saddledThisTurn).toBe(true);
    }
  });

  it('executes CR 702.33 Dual Kicker (Kicker {A} and/or {B}) and Volver kickedDualEntryBonus', () => {
    const cetavolver = parseCard({
      id: 'p35-cetavolver',
      name: 'Cetavolver',
      kind: 'creature',
      set: SET,
      rarity: 'rare',
      colors: ['U'],
      manaCost: mana({ generic: 1, U: 1 }),
      kicker: { cost: mana({ generic: 1, R: 1 }), secondCost: mana({ G: 1 }), printedReminder: true },
      supertypes: [],
      subtypes: ['Volver'],
      power: 1,
      toughness: 1,
      keywords: [],
      abilities: [
        {
          kind: 'triggered',
          condition: 'selfEnters',
          effects: [
            {
              kind: 'kickedDualEntryBonus',
              branch: 'first',
              counters: 2,
              keyword: 'firstStrike',
              costText: '{1}{R}',
            },
          ],
        },
        {
          kind: 'triggered',
          condition: 'selfEnters',
          effects: [
            {
              kind: 'kickedDualEntryBonus',
              branch: 'second',
              counters: 1,
              keyword: 'trample',
              costText: '{G}',
            },
          ],
        },
      ],
    }) as CreatureCard;
    expect(validateCard(cetavolver)).toEqual([]);
    expect(renderOracleText(cetavolver)).toContain('Kicker {1}{R} and/or {G}');

    const start = setupBoard({
      players: [
        {
          battlefield: [ISLAND, ISLAND, MOUNTAIN, MOUNTAIN, FOREST],
          hand: [cetavolver],
        },
        {},
      ],
    });
    const cetaOid = handOidOf(start, 0, 'Cetavolver');
    const cast = reduce(start, {
      type: 'castSpell',
      player: 0,
      oid: cetaOid,
      targets: [],
      kicked: 2,
      kickerBranch: 'both',
    }).state;
    const resolved = resolveStack(cast);
    expect(counterCount(lookupObject(resolved.objects, cetaOid)!.counters, 'plusOnePlusOne')).toBe(3);
    expect(hasKeyword(resolved, cetaOid, 'firstStrike')).toBe(true);
    expect(hasKeyword(resolved, cetaOid, 'trample')).toBe(true);
  });
});
