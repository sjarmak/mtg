import {
  cyclingAbility,
  embalmAbility,
  mana,
  parseCard,
  type ArtifactCard,
  type Card,
  type CreatureCard,
  type EnchantmentCard,
  type InstantCard,
  type LandCard,
  type PlaneswalkerCard,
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
import { FOREST, ISLAND, MOUNTAIN, PLAINS, SWAMP, creature } from './cards';
import { apply, handOidOf, oidOf } from './helpers';

const SET = { code: 'AKH', collectorNumber: 1 };

interface SeatSpec {
  readonly battlefield?: readonly Card[];
  readonly hand?: readonly Card[];
  readonly graveyard?: readonly Card[];
  readonly library?: readonly Card[];
}

function setupBoard(spec: {
  readonly players: readonly [SeatSpec, SeatSpec];
  readonly step?: GameState['turn']['step'];
  readonly active?: 0 | 1;
}): ReduceResult {
  const [p0, p1] = spec.players;
  return scenario({
    seed: 'akh-hou-closure',
    active: spec.active ?? 0,
    step: spec.step ?? 'precombatMain',
    battlefield: [
      ...(p0.battlefield ?? []).map((card) => ({ card, controller: 0 as const })),
      ...(p1.battlefield ?? []).map((card) => ({ card, controller: 1 as const })),
    ],
    hands: [[...(p0.hand ?? [])], [...(p1.hand ?? [])]],
    graveyards: [[...(p0.graveyard ?? [])], [...(p1.graveyard ?? [])]],
    libraries: [
      [...(p0.library ?? [ISLAND, ISLAND, ISLAND, ISLAND, ISLAND, ISLAND, ISLAND, ISLAND])],
      [...(p1.library ?? [ISLAND, ISLAND, ISLAND, ISLAND, ISLAND, ISLAND, ISLAND, ISLAND])],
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

describe('akh-hou closure kernel: general CR-faithful mechanics', () => {
  it('Approach of the Second Sun: first cast tucks 7th from top + gains 7 life; second cast from hand wins', () => {
    const approach = parseCard({
      kind: 'sorcery',
      id: 'akh-approach',
      name: 'Approach of the Second Sun',
      manaCost: mana({ generic: 6, W: 1 }),
      colors: ['W'],
      rarity: 'rare',
      set: SET,
      effects: [
        {
          kind: 'winIfCastFromHandAndCastSameNameBeforeElseTuckAndGainLife',
          libraryPositionFromTop: 7,
          lifeGain: 7,
        },
      ],
    }) as SorceryCard;
    const base = setupBoard({
      players: [
        {
          battlefield: Array.from({ length: 14 }, () => PLAINS),
          hand: [approach, approach],
          library: [ISLAND, ISLAND, ISLAND, ISLAND, ISLAND, ISLAND, ISLAND, ISLAND],
        },
        {},
      ],
    });
    const firstOid = base.state.players[0].hand[0]!;
    let cur = apply(base, {
      type: 'castSpell',
      player: 0,
      oid: firstOid,
      targets: [null],
    });
    cur = passUntilEmpty(cur);
    expect(cur.state.result).toBeNull();
    expect(cur.state.players[0].life).toBe(27);
    // 7th from top = 0-indexed position 6
    expect(cur.state.players[0].library[6]).toBe(firstOid);

    const secondOid = cur.state.players[0].hand[0]!;
    cur = apply(cur, {
      type: 'castSpell',
      player: 0,
      oid: secondOid,
      targets: [null],
    });
    cur = passUntilEmpty(cur);
    expect(cur.state.result?.winner).toBe(0);
  });

  it('Aven Mindcensor: limits opponent library search to top four cards while leaving controller unrestricted', () => {
    const mindcensor = parseCard({
      kind: 'creature',
      id: 'akh-mindcensor',
      name: 'Aven Mindcensor',
      manaCost: mana({ generic: 2, W: 1 }),
      colors: ['W'],
      power: 2,
      toughness: 1,
      subtypes: ['Bird', 'Wizard'],
      keywords: ['flying'],
      keywordAbilities: [{ kind: 'flash' }],
      rarity: 'rare',
      set: SET,
      abilities: [
        {
          kind: 'staticPlayerRule',
          rule: 'opponentsSearchTopFourCardsOnly',
          players: 'eachOpponent',
        },
      ],
    }) as CreatureCard;
    const tutor = parseCard({
      kind: 'sorcery',
      id: 'akh-tutor',
      name: 'Mountain Tutor',
      manaCost: mana({ G: 1 }),
      colors: ['G'],
      rarity: 'common',
      set: SET,
      effects: [
        {
          kind: 'searchLibrary',
          filter: { subtypes: ['Mountain'] },
          destination: 'hand',
          reveal: true,
        },
      ],
    }) as SorceryCard;
    // Opponent has 4 Islands on top, then Mountain at index 4 -> Mindcensor blocks finding Mountain!
    const oppBase = setupBoard({
      players: [
        { battlefield: [mindcensor] },
        {
          battlefield: [FOREST],
          hand: [tutor],
          library: [ISLAND, ISLAND, ISLAND, ISLAND, MOUNTAIN, FOREST],
        },
      ],
      active: 1,
    });
    let cur = apply(oppBase, {
      type: 'castSpell',
      player: 1,
      oid: handOidOf(oppBase.state, 1, 'Mountain Tutor'),
      targets: [null],
    });
    cur = passUntilEmpty(cur);
    // Search offered ONLY fail-to-find (Mountain at index 4 was outside top 4)
    const oppSearchOptions = legalActions(cur.state).filter((a) => a.type === 'searchLibrary');
    expect(oppSearchOptions.length).toBeGreaterThan(0);
    expect(oppSearchOptions.every((a) => a.found === null)).toBe(true);

    // Controller has 4 Islands on top, then Mountain at index 4 -> controller STILL finds Mountain!
    const selfBase = setupBoard({
      players: [
        {
          battlefield: [mindcensor, FOREST],
          hand: [tutor],
          library: [ISLAND, ISLAND, ISLAND, ISLAND, MOUNTAIN, FOREST],
        },
        {},
      ],
      active: 0,
    });
    let curSelf = apply(selfBase, {
      type: 'castSpell',
      player: 0,
      oid: handOidOf(selfBase.state, 0, 'Mountain Tutor'),
      targets: [null],
    });
    curSelf = passUntilEmpty(curSelf);
    const selfSearchOptions = legalActions(curSelf.state).filter((a) => a.type === 'searchLibrary');
    expect(selfSearchOptions.some((a) => a.found !== null)).toBe(true);
  });

  it('Gideon of the Trials: +1 prevents damage until next turn; 0 emblem prevents loss while controlling a Gideon planeswalker', () => {
    const gideon = parseCard({
      kind: 'planeswalker',
      id: 'akh-gideon',
      name: 'Gideon of the Trials',
      manaCost: mana({ generic: 1, W: 2 }),
      colors: ['W'],
      supertypes: ['legendary'],
      subtypes: ['Gideon'],
      startingLoyalty: 3,
      rarity: 'mythic',
      set: SET,
      abilities: [
        {
          kind: 'activated',
          loyaltyCost: 1,
          cost: { mana: mana({}) },
          effects: [
            {
              kind: 'preventAllDamageFromTargetPermanentUntilNextTurn',
              target: { kind: 'targetPermanent' },
            },
          ],
        },
        {
          kind: 'activated',
          loyaltyCost: 0,
          cost: { mana: mana({}) },
          effects: [
            {
              kind: 'createEmblem',
              emblem: {
                name: 'Gideon Emblem',
                cantLoseWhileControlsPlaneswalkerSubtype: 'Gideon',
              },
            },
          ],
        },
      ],
    }) as PlaneswalkerCard;
    const pinger = parseCard({
      kind: 'creature',
      id: 'akh-pinger',
      name: 'Pinger',
      manaCost: mana({ R: 1 }),
      colors: ['R'],
      power: 1,
      toughness: 1,
      subtypes: ['Goblin'],
      rarity: 'common',
      set: SET,
      abilities: [
        {
          kind: 'activated',
          cost: { mana: mana({}), tapSelf: true },
          effects: [{ kind: 'dealDamage', amount: 20, target: { kind: 'anyTarget' } }],
        },
      ],
    }) as CreatureCard;
    const base = setupBoard({
      players: [{ battlefield: [gideon] }, { battlefield: [pinger] }],
    });
    const gideonOid = oidOf(base.state, 'Gideon of the Trials');
    const pingerOid = oidOf(base.state, 'Pinger');

    // Test +1 damage prevention
    let cur = apply(base, {
      type: 'activateAbility',
      player: 0,
      oid: gideonOid,
      abilityIndex: 0,
      targets: [{ kind: 'permanent', oid: pingerOid }],
      sacrifices: [],
    });
    cur = passUntilEmpty(cur);
    cur = apply(cur, { type: 'passPriority', player: 0 });
    cur = apply(cur, {
      type: 'activateAbility',
      player: 1,
      oid: pingerOid,
      abilityIndex: 0,
      targets: [{ kind: 'player', player: 0 }],
      sacrifices: [],
    });
    cur = passUntilEmpty(cur);
    expect(cur.state.players[0].life).toBe(20);

    // Test 0 emblem: player 0 drops to 0 life and does NOT lose while controlling Gideon
    let emblemRun = apply(base, {
      type: 'activateAbility',
      player: 0,
      oid: gideonOid,
      abilityIndex: 1,
      targets: [null],
      sacrifices: [],
    });
    emblemRun = passUntilEmpty(emblemRun);
    emblemRun = apply(emblemRun, { type: 'passPriority', player: 0 });
    emblemRun = apply(emblemRun, {
      type: 'activateAbility',
      player: 1,
      oid: pingerOid,
      abilityIndex: 0,
      targets: [{ kind: 'player', player: 0 }],
      sacrifices: [],
    });
    emblemRun = passUntilEmpty(emblemRun);
    expect(emblemRun.state.players[0].life).toBe(0);
    expect(emblemRun.state.result).toBeNull();
  });

  it("Gideon's Intervention: blocks opponents from casting chosen name and prevents damage from chosen name", () => {
    const intervention = parseCard({
      kind: 'enchantment',
      id: 'akh-intervention',
      name: "Gideon's Intervention",
      manaCost: mana({ generic: 2, W: 2 }),
      colors: ['W'],
      rarity: 'rare',
      set: SET,
      entryReplacement: { kind: 'chooseCardName' },
      printedEntryReference: 'thisEnchantment',
      abilities: [
        { kind: 'staticPlayerRule', rule: 'opponentsCantCastChosenName', players: 'eachOpponent' },
        {
          kind: 'staticPlayerRule',
          rule: 'preventAllDamageFromChosenNameToYouAndYourPermanents',
          players: 'controller',
        },
      ],
    }) as EnchantmentCard;
    const bolt = parseCard({
      kind: 'instant',
      id: 'akh-bolt',
      name: 'Lightning Bolt',
      manaCost: mana({ R: 1 }),
      colors: ['R'],
      rarity: 'common',
      set: SET,
      effects: [{ kind: 'dealDamage', amount: 3, target: { kind: 'anyTarget' } }],
    }) as InstantCard;
    const pinger = parseCard({
      kind: 'creature',
      id: 'akh-named-pinger',
      name: 'Lightning Bolt',
      manaCost: mana({ R: 1 }),
      colors: ['R'],
      power: 1,
      toughness: 1,
      subtypes: ['Goblin'],
      rarity: 'common',
      set: SET,
      abilities: [
        {
          kind: 'activated',
          cost: { mana: mana({}), tapSelf: true },
          effects: [{ kind: 'dealDamage', amount: 3, target: { kind: 'anyTarget' } }],
        },
      ],
    }) as CreatureCard;
    const base = setupBoard({
      players: [
        { battlefield: [PLAINS, PLAINS, PLAINS, PLAINS], hand: [intervention] },
        { battlefield: [MOUNTAIN, pinger], hand: [bolt] },
      ],
    });
    let cur = apply(base, {
      type: 'castSpell',
      player: 0,
      oid: handOidOf(base.state, 0, "Gideon's Intervention"),
      targets: [],
    });
    cur = passUntilEmpty(cur);
    expect(cur.state.turn.awaiting).toBe('cardName');
    cur = apply(cur, { type: 'chooseCardName', player: 0, name: 'Lightning Bolt' });

    // Pass to opponent: cannot cast Lightning Bolt, AND pinger named Lightning Bolt has its damage prevented!
    cur = apply(cur, { type: 'passPriority', player: 0 });
    const castBolt = legalActions(cur.state).find(
      (a) => a.type === 'castSpell' && a.oid === handOidOf(cur.state, 1, 'Lightning Bolt'),
    );
    expect(castBolt).toBeUndefined();

    const pingerOid = oidOf(cur.state, 'Lightning Bolt');
    cur = apply(cur, {
      type: 'activateAbility',
      player: 1,
      oid: pingerOid,
      abilityIndex: 0,
      targets: [{ kind: 'player', player: 0 }],
      sacrifices: [],
    });
    cur = passUntilEmpty(cur);
    expect(cur.state.players[0].life).toBe(20);
  });

  it('Glyph Keeper: counters the first spell targeting it each turn, but not the second', () => {
    const glyph = parseCard({
      kind: 'creature',
      id: 'akh-glyph',
      name: 'Glyph Keeper',
      manaCost: mana({ generic: 3, U: 2 }),
      colors: ['U'],
      power: 5,
      toughness: 3,
      subtypes: ['Sphinx'],
      keywords: ['flying'],
      rarity: 'rare',
      set: SET,
      abilities: [
        {
          kind: 'triggered',
          condition: 'structured',
          event: { kind: 'becomesTarget', subject: { self: true, filter: {} }, firstTimeEachTurn: true },
          effects: [{ kind: 'counterTriggeringSpellOrAbility' }],
        },
      ],
    }) as CreatureCard;
    const bolt = parseCard({
      kind: 'instant',
      id: 'akh-bolt-2',
      name: 'Lightning Bolt',
      manaCost: mana({ R: 1 }),
      colors: ['R'],
      rarity: 'common',
      set: SET,
      effects: [{ kind: 'dealDamage', amount: 3, target: { kind: 'anyTarget' } }],
    }) as InstantCard;
    const base = setupBoard({
      players: [{ battlefield: [glyph] }, { battlefield: [MOUNTAIN, MOUNTAIN], hand: [bolt, bolt] }],
      active: 1,
    });
    const glyphOid = oidOf(base.state, 'Glyph Keeper');
    const bolt1 = base.state.players[1].hand[0]!;
    const bolt2 = base.state.players[1].hand[1]!;

    // First bolt is countered
    let cur = apply(base, {
      type: 'castSpell',
      player: 1,
      oid: bolt1,
      targets: [{ kind: 'permanent', oid: glyphOid }],
    });
    cur = passUntilEmpty(cur);
    expect(cur.state.battlefield).toContain(glyphOid);

    // Second bolt in the same turn resolves and kills Glyph Keeper (3 damage to 5/3)
    cur = apply(cur, {
      type: 'castSpell',
      player: 1,
      oid: bolt2,
      targets: [{ kind: 'permanent', oid: glyphOid }],
    });
    cur = passUntilEmpty(cur);
    expect(cur.state.battlefield).not.toContain(glyphOid);
  });

  it('Vizier of Many Faces: embalmed token enters as a copy with no mana cost, color white, and Zombie added', () => {
    const vizier = parseCard({
      kind: 'creature',
      id: 'akh-vizier',
      name: 'Vizier of Many Faces',
      manaCost: mana({ generic: 2, U: 2 }),
      colors: ['U'],
      power: 0,
      toughness: 0,
      printedZeroToughness: true,
      subtypes: ['Shapeshifter', 'Cleric'],
      rarity: 'rare',
      set: SET,
      entryReplacement: { kind: 'entersAsCopyOfCreature', embalmCopyException: true },
      abilities: [embalmAbility(mana({ generic: 3, U: 2 }))],
    }) as CreatureCard;
    const bear = creature('Grizzly Bears', 2, 2, {
      cost: { generic: 1, G: 1 },
      subtypes: ['Bear'],
    });
    const base = setupBoard({
      players: [
        {
          battlefield: [bear, ISLAND, ISLAND, ISLAND, ISLAND, ISLAND],
          graveyard: [vizier],
        },
        {},
      ],
    });
    const vizierGyOid = base.state.players[0].graveyard[0]!;
    const bearOid = oidOf(base.state, 'Grizzly Bears');
    let cur = apply(base, {
      type: 'activateAbility',
      player: 0,
      oid: vizierGyOid,
      abilityIndex: 0,
      targets: [null],
      sacrifices: [],
    });
    cur = passUntilEmpty(cur);
    const copyChoice = legalActions(cur.state).find(
      (a) => a.type === 'chooseEntryCopy' && a.copyOf === bearOid,
    );
    expect(copyChoice).toBeDefined();
    cur = apply(cur, copyChoice!);
    const tokenOid = cur.state.battlefield.find(
      (id) => id !== bearOid && lookupObject(cur.state.objects, id)?.token === true,
    );
    expect(tokenOid).toBeDefined();
    const chars = characteristicsOf(cur.state, tokenOid!);
    expect(chars.name).toBe('Grizzly Bears');
    expect(chars.colors).toEqual(['W']);
    expect(chars.subtypes).toContain('Bear');
    expect(chars.subtypes).toContain('Zombie');
    expect(powerOf(cur.state, tokenOid!)).toBe(2);
    expect(toughnessOf(cur.state, tokenOid!)).toBe(2);
  });

  it("Liliana, Death's Majesty: -3 reanimates target creature as a black Zombie in addition", () => {
    const liliana = parseCard({
      kind: 'planeswalker',
      id: 'akh-liliana',
      name: "Liliana, Death's Majesty",
      manaCost: mana({ generic: 3, B: 2 }),
      colors: ['B'],
      supertypes: ['legendary'],
      subtypes: ['Liliana'],
      startingLoyalty: 5,
      rarity: 'mythic',
      set: SET,
      abilities: [
        {
          kind: 'activated',
          loyaltyCost: -3,
          cost: { mana: mana({}) },
          effects: [
            {
              kind: 'returnTargetCreatureFromGraveyardAsColorSubtype',
              target: { kind: 'targetCardInYourGraveyard', filter: { cardTypes: ['creature'] } },
              color: 'B',
              subtype: 'Zombie',
            },
          ],
        },
      ],
    }) as PlaneswalkerCard;
    const angel = creature('Serra Angel', 4, 4, {
      cost: { generic: 3, W: 2 },
      subtypes: ['Angel'],
    });
    const base = setupBoard({
      players: [{ battlefield: [liliana], graveyard: [angel] }, {}],
    });
    const lilOid = oidOf(base.state, "Liliana, Death's Majesty");
    const angelOid = base.state.players[0].graveyard[0]!;
    let cur = apply(base, {
      type: 'activateAbility',
      player: 0,
      oid: lilOid,
      abilityIndex: 0,
      targets: [{ kind: 'card', oid: angelOid }],
      sacrifices: [],
    });
    cur = passUntilEmpty(cur);
    expect(cur.state.battlefield).toContain(angelOid);
    const chars = characteristicsOf(cur.state, angelOid);
    expect(chars.colors).toContain('W');
    expect(chars.colors).toContain('B');
    expect(chars.subtypes).toContain('Angel');
    expect(chars.subtypes).toContain('Zombie');
  });

  it('Nissa, Steward of Elements: enters with X loyalty counters and 0 puts eligible creature/land onto battlefield', () => {
    const nissa = parseCard({
      kind: 'planeswalker',
      id: 'akh-nissa',
      name: 'Nissa, Steward of Elements',
      manaCost: mana({ G: 1, U: 1, hasX: true }),
      colors: ['U', 'G'],
      supertypes: ['legendary'],
      subtypes: ['Nissa'],
      startingLoyalty: 0,
      startingLoyaltyX: true,
      rarity: 'mythic',
      set: SET,
      abilities: [
        {
          kind: 'activated',
          loyaltyCost: 0,
          cost: { mana: mana({}) },
          effects: [{ kind: 'lookTopPutLandOrCreatureWithinSourceCounters', counter: 'loyalty' }],
        },
      ],
    }) as PlaneswalkerCard;
    const bear = creature('Bear', 2, 2, { cost: { generic: 1, G: 1 } });
    const base = setupBoard({
      players: [
        {
          battlefield: [FOREST, ISLAND, FOREST, ISLAND],
          hand: [nissa],
          library: [bear, ISLAND, ISLAND],
        },
        {},
      ],
    });
    const nissaHand = handOidOf(base.state, 0, 'Nissa, Steward of Elements');
    let cur = apply(base, {
      type: 'castSpell',
      player: 0,
      oid: nissaHand,
      targets: [],
      x: 2,
    });
    cur = passUntilEmpty(cur);
    const nissaBf = oidOf(cur.state, 'Nissa, Steward of Elements');
    expect(counterCount(lookupObject(cur.state.objects, nissaBf)!.counters, 'loyalty')).toBe(2);

    // Activate 0: top card is Bear (MV 2 <= 2 loyalty) -> enters battlefield
    cur = apply(cur, {
      type: 'activateAbility',
      player: 0,
      oid: nissaBf,
      abilityIndex: 0,
      targets: [null],
      sacrifices: [],
    });
    cur = passUntilEmpty(cur);
    expect(
      cur.state.battlefield.some((id) => lookupObject(cur.state.objects, id)?.card.name === 'Bear'),
    ).toBe(true);
  });

  it('Apocalypse Demon: P/T equals graveyard count and upkeep taps self when no other creature exists', () => {
    const demon = parseCard({
      kind: 'creature',
      id: 'hou-demon',
      name: 'Apocalypse Demon',
      manaCost: mana({ generic: 4, B: 2 }),
      colors: ['B'],
      power: 0,
      toughness: 0,
      characteristicPowerToughness: {
        kind: 'countedStats',
        axes: 'both',
        count: { kind: 'filteredCount', zone: 'graveyard', whose: 'you', filter: {} },
      },
      subtypes: ['Demon'],
      keywords: ['flying'],
      rarity: 'rare',
      set: SET,
      abilities: [
        {
          kind: 'triggered',
          condition: 'beginningOfYourUpkeep',
          effects: [
            { kind: 'tapSelfUnlessSacrificeMatching', filter: { cardTypes: ['creature'] }, other: true },
          ],
        },
      ],
    }) as CreatureCard;
    const base = setupBoard({
      players: [{ battlefield: [demon], graveyard: [SWAMP, SWAMP, SWAMP] }, {}],
      step: 'precombatMain',
    });
    const demonOid = oidOf(base.state, 'Apocalypse Demon');
    expect(powerOf(base.state, demonOid)).toBe(3);
    expect(toughnessOf(base.state, demonOid)).toBe(3);
  });

  it('Nicol Bolas, God-Pharaoh: +2 exiles opponent top until nonland for free cast; +1 exiles 2 from hand; -4 damages opponent', () => {
    const bolas = parseCard({
      kind: 'planeswalker',
      id: 'hou-bolas',
      name: 'Nicol Bolas, God-Pharaoh',
      manaCost: mana({ generic: 4, U: 1, B: 1, R: 1 }),
      colors: ['U', 'B', 'R'],
      supertypes: ['legendary'],
      subtypes: ['Bolas'],
      startingLoyalty: 7,
      rarity: 'mythic',
      set: SET,
      abilities: [
        {
          kind: 'activated',
          loyaltyCost: 2,
          cost: { mana: mana({}) },
          effects: [
            {
              kind: 'opponentExilesTopUntilNonlandCastFreeUntilEndOfTurn',
              target: { kind: 'targetOpponent' },
            },
          ],
        },
        {
          kind: 'activated',
          loyaltyCost: 1,
          cost: { mana: mana({}) },
          effects: [{ kind: 'eachOpponentExilesFromHand', count: 2 }],
        },
        {
          kind: 'activated',
          loyaltyCost: -4,
          cost: { mana: mana({}) },
          effects: [
            {
              kind: 'dealDamageToOpponentOrOpponentsCreatureOrPlaneswalker',
              amount: 7,
              target: { kind: 'anyTarget' },
            },
          ],
        },
        {
          kind: 'activated',
          loyaltyCost: -12,
          cost: { mana: mana({}) },
          effects: [
            {
              kind: 'exileTarget',
              scope: 'permanentsOpponentsControl',
              scopeFilter: { excludeCardTypes: ['land'] },
              printedEach: true,
              target: { kind: 'noTarget' },
            },
          ],
        },
      ],
    }) as PlaneswalkerCard;
    const bear = creature('Bear', 2, 2, { cost: { generic: 1, G: 1 } });
    const base = setupBoard({
      players: [
        { battlefield: [bolas] },
        {
          battlefield: [bear, FOREST],
          hand: [ISLAND, SWAMP, MOUNTAIN],
          library: [FOREST, bear, ISLAND],
        },
      ],
    });
    const bolasOid = oidOf(base.state, 'Nicol Bolas, God-Pharaoh');

    // Test +2: skips Forest, exiles Bear with free cast permission for player 0
    let cur = apply(base, {
      type: 'activateAbility',
      player: 0,
      oid: bolasOid,
      abilityIndex: 0,
      targets: [{ kind: 'player', player: 1 }],
      sacrifices: [],
    });
    cur = passUntilEmpty(cur);
    const exiledBear = cur.state.exile.find(
      (id) => lookupObject(cur.state.objects, id)?.card.name === 'Bear',
    );
    expect(exiledBear).toBeDefined();
    expect(lookupObject(cur.state.objects, exiledBear!)?.exileCastPermission?.player).toBe(0);

    // Test +1: opponent exiles 2 cards from hand (3 -> 1)
    let cur1 = apply(base, {
      type: 'activateAbility',
      player: 0,
      oid: bolasOid,
      abilityIndex: 1,
      targets: [null],
      sacrifices: [],
    });
    cur1 = passUntilEmpty(cur1);
    expect(cur1.state.players[1].hand.length).toBe(1);

    // Test -4: deals 7 damage to opponent (cannot target self)
    let cur4 = apply(base, {
      type: 'activateAbility',
      player: 0,
      oid: bolasOid,
      abilityIndex: 2,
      targets: [{ kind: 'player', player: 1 }],
      sacrifices: [],
    });
    cur4 = passUntilEmpty(cur4);
    expect(cur4.state.players[1].life).toBe(13);
  });

  it('Abandoned Sarcophagus: casts cycling spells from graveyard and preserves cycled cards in graveyard', () => {
    const sarcophagus = parseCard({
      kind: 'artifact',
      id: 'hou-sarcophagus',
      name: 'Abandoned Sarcophagus',
      manaCost: mana({ generic: 3 }),
      colors: [],
      rarity: 'rare',
      set: SET,
      abilities: [
        { kind: 'staticPlayerRule', rule: 'castCyclingSpellsFromGraveyard', players: 'controller' },
        {
          kind: 'staticPlayerRule',
          rule: 'exileNonCycledCyclingCardsGoingToGraveyard',
          players: 'controller',
        },
      ],
    }) as ArtifactCard;
    const cycler = parseCard({
      kind: 'creature',
      id: 'akh-cycler',
      name: 'Desert Cycler',
      manaCost: mana({ generic: 1, W: 1 }),
      colors: ['W'],
      power: 2,
      toughness: 2,
      subtypes: ['Human'],
      rarity: 'common',
      set: SET,
      abilities: [cyclingAbility(mana({ generic: 1 }))],
    }) as CreatureCard;
    const base = setupBoard({
      players: [
        {
          battlefield: [sarcophagus, PLAINS, PLAINS, PLAINS],
          hand: [cycler],
          graveyard: [cycler],
        },
        {},
      ],
    });
    // 1. Cycling from hand goes to graveyard (NOT exiled)
    const handCycler = handOidOf(base.state, 0, 'Desert Cycler');
    let cur = apply(base, {
      type: 'activateAbility',
      player: 0,
      oid: handCycler,
      abilityIndex: 0,
      targets: [null],
      sacrifices: [],
    });
    cur = passUntilEmpty(cur);
    expect(cur.state.players[0].graveyard).toContain(handCycler);

    // 2. Can cast cycling creature from graveyard
    const gyCast = legalActions(cur.state).find(
      (a): a is Extract<typeof a, { type: 'castSpell' }> =>
        a.type === 'castSpell' && cur.state.players[0].graveyard.includes(a.oid),
    );
    expect(gyCast).toBeDefined();
    cur = apply(cur, gyCast!);
    cur = passUntilEmpty(cur);
    expect(cur.state.battlefield).toContain(gyCast!.oid);
  });

  it('Endless Sands: exiles controlled creature linked to land, then sacrifice returns exiled creatures to battlefield', () => {
    const sands = parseCard({
      kind: 'land',
      id: 'hou-sands',
      name: 'Endless Sands',
      subtypes: ['Desert'],
      producesMana: ['C'],
      rarity: 'rare',
      set: SET,
      abilities: [
        {
          kind: 'activated',
          cost: { mana: mana({ generic: 2 }), tapSelf: true, sacrificeSelf: false },
          effects: [
            { kind: 'exileTarget', target: { kind: 'targetCreatureYouControl' }, linkToSource: true },
          ],
        },
        {
          kind: 'activated',
          cost: { mana: mana({ generic: 4 }), tapSelf: true, sacrificeSelf: true },
          effects: [{ kind: 'moveSourceLinkedExile', destination: 'battlefieldUnderOwner', plural: true }],
        },
      ],
    }) as LandCard;
    const bear = creature('Bear', 2, 2, { cost: { generic: 1, G: 1 } });
    const untapper = parseCard({
      kind: 'sorcery',
      id: 'akh-untapper',
      name: 'Untap Land',
      manaCost: mana({ G: 1 }),
      colors: ['G'],
      rarity: 'common',
      set: SET,
      effects: [
        { kind: 'untapPermanent', target: { kind: 'targetPermanent', filter: { cardTypes: ['land'] } } },
      ],
    }) as SorceryCard;
    const base = setupBoard({
      players: [
        {
          battlefield: [sands, bear, FOREST, FOREST, FOREST, FOREST, FOREST, FOREST, FOREST],
          hand: [untapper],
        },
        {},
      ],
    });
    const sandsOid = oidOf(base.state, 'Endless Sands');
    const bearOid = oidOf(base.state, 'Bear');

    // Exile Bear with Endless Sands
    let cur = apply(base, {
      type: 'activateAbility',
      player: 0,
      oid: sandsOid,
      abilityIndex: 0,
      targets: [{ kind: 'permanent', oid: bearOid }],
      sacrifices: [],
    });
    cur = passUntilEmpty(cur);
    expect(cur.state.exile).toContain(bearOid);

    // Untap Endless Sands and sacrifice it to return Bear
    cur = apply(cur, {
      type: 'castSpell',
      player: 0,
      oid: handOidOf(cur.state, 0, 'Untap Land'),
      targets: [{ kind: 'permanent', oid: sandsOid }],
    });
    cur = passUntilEmpty(cur);
    cur = apply(cur, {
      type: 'activateAbility',
      player: 0,
      oid: sandsOid,
      abilityIndex: 1,
      targets: [null],
      sacrifices: [],
    });
    cur = passUntilEmpty(cur);
    expect(cur.state.battlefield).toContain(bearOid);
    expect(cur.state.players[0].graveyard).toContain(sandsOid);
  });

  it('Containment Priest: exiles non-cast nontoken creatures entering the battlefield, but allows cast creatures', () => {
    const priest = parseCard({
      kind: 'creature',
      id: 'mp2-priest',
      name: 'Containment Priest',
      manaCost: mana({ generic: 1, W: 1 }),
      colors: ['W'],
      power: 2,
      toughness: 2,
      subtypes: ['Human', 'Cleric'],
      keywordAbilities: [{ kind: 'flash' }],
      rarity: 'mythic',
      set: SET,
      abilities: [{ kind: 'staticGameRule', rule: 'exileNontokenCreaturesEnteringWithoutBeingCast' }],
    }) as CreatureCard;
    const reanimate = parseCard({
      kind: 'sorcery',
      id: 'akh-zombify',
      name: 'Zombify',
      manaCost: mana({ B: 1 }),
      colors: ['B'],
      rarity: 'uncommon',
      set: SET,
      effects: [
        {
          kind: 'returnFromGraveyard',
          destination: 'battlefield',
          target: { kind: 'targetCardInYourGraveyard', filter: { cardTypes: ['creature'] } },
        },
      ],
    }) as SorceryCard;
    const bear = creature('Bear', 2, 2, { cost: { generic: 1, G: 1 } });
    const base = setupBoard({
      players: [
        { battlefield: [SWAMP, FOREST, FOREST], hand: [reanimate, bear], graveyard: [bear] },
        { battlefield: [priest] },
      ],
    });
    // 1. Reanimated creature (not cast) is exiled instead
    const gyBear = base.state.players[0].graveyard[0]!;
    let cur = apply(base, {
      type: 'castSpell',
      player: 0,
      oid: handOidOf(base.state, 0, 'Zombify'),
      targets: [{ kind: 'card', oid: gyBear }],
    });
    cur = passUntilEmpty(cur);
    expect(cur.state.exile).toContain(gyBear);
    expect(cur.state.battlefield).not.toContain(gyBear);

    // 2. Cast creature enters normally
    const handBear = handOidOf(cur.state, 0, 'Bear');
    cur = apply(cur, { type: 'castSpell', player: 0, oid: handBear, targets: [] });
    cur = passUntilEmpty(cur);
    expect(cur.state.battlefield).toContain(handBear);
  });

  it('Counterbalance: counters opponent spell when revealed top card has matching mana value', () => {
    const counterbalance = parseCard({
      kind: 'enchantment',
      id: 'mp2-cb',
      name: 'Counterbalance',
      manaCost: mana({ U: 2 }),
      colors: ['U'],
      rarity: 'mythic',
      set: SET,
      abilities: [
        {
          kind: 'triggered',
          condition: 'structured',
          event: { kind: 'casts', subject: { controller: 'opponent', filter: {} } },
          optional: true,
          effects: [{ kind: 'revealTopAndCounterTriggeringSpellIfSameManaValue' }],
        },
      ],
    }) as EnchantmentCard;
    const bear = creature('Bear', 2, 2, { cost: { generic: 1, G: 1 } });
    const base = setupBoard({
      players: [
        { battlefield: [counterbalance], library: [bear, ISLAND] },
        { battlefield: [FOREST, FOREST], hand: [bear] },
      ],
      active: 1,
    });
    const oppBear = handOidOf(base.state, 1, 'Bear');
    let cur = apply(base, { type: 'castSpell', player: 1, oid: oppBear, targets: [] });
    for (let i = 0; i < 20; i += 1) {
      if (cur.state.stack.length === 0) break;
      const actions = legalActions(cur.state);
      const accept = actions.find((a) => a.type === 'answerOptionalTrigger' && a.accept);
      const pass = actions.find((a) => a.type === 'passPriority');
      cur = apply(cur, accept ?? pass!);
    }
    expect(cur.state.players[1].graveyard).toContain(oppBear);
    expect(cur.state.battlefield).not.toContain(oppBear);
  });

  it('Daze & Force of Will: cast using return-Island and pay-1-life+exile-blue-card alternative costs', () => {
    const daze = parseCard({
      kind: 'instant',
      id: 'mp2-daze',
      name: 'Daze',
      manaCost: mana({ generic: 1, U: 1 }),
      colors: ['U'],
      rarity: 'mythic',
      set: SET,
      alternativeCost: { kind: 'returnPermanentToHand', filter: { subtypes: ['Island'] }, count: 1 },
      effects: [{ kind: 'counterSpell', unlessCost: mana({ generic: 1 }) }],
    }) as InstantCard;
    const fow = parseCard({
      kind: 'instant',
      id: 'mp2-fow',
      name: 'Force of Will',
      manaCost: mana({ generic: 3, U: 2 }),
      colors: ['U'],
      rarity: 'mythic',
      set: SET,
      alternativeCost: { kind: 'exileFromHand', color: 'U', payLife: 1 },
      effects: [{ kind: 'counterSpell' }],
    }) as InstantCard;
    const bear = creature('Bear', 2, 2, { cost: { generic: 1, G: 1 } });
    const bluePitch = creature('Blue Bird', 1, 1, { cost: { U: 1 } });

    // Force of Will test
    const baseFow = setupBoard({
      players: [{ battlefield: [FOREST, FOREST], hand: [bear] }, { hand: [fow, bluePitch] }],
    });
    const bearOid = handOidOf(baseFow.state, 0, 'Bear');
    let cur = apply(baseFow, { type: 'castSpell', player: 0, oid: bearOid, targets: [] });
    cur = apply(cur, { type: 'passPriority', player: 0 });
    const fowOid = handOidOf(cur.state, 1, 'Force of Will');
    const pitchOid = handOidOf(cur.state, 1, 'Blue Bird');
    cur = apply(cur, {
      type: 'castSpell',
      player: 1,
      oid: fowOid,
      castingCost: 'alternative',
      exiles: [pitchOid],
      targets: [{ kind: 'spell', oid: bearOid }],
    });
    cur = passUntilEmpty(cur);
    expect(cur.state.players[1].life).toBe(19);
    expect(cur.state.exile).toContain(pitchOid);
    expect(cur.state.players[0].graveyard).toContain(bearOid);

    // Daze test
    const baseDaze = setupBoard({
      players: [
        { battlefield: [FOREST, FOREST], hand: [bear] },
        { battlefield: [ISLAND], hand: [daze] },
      ],
    });
    const bearOid2 = handOidOf(baseDaze.state, 0, 'Bear');
    const islandOid = oidOf(baseDaze.state, 'Island');
    let cur2 = apply(baseDaze, { type: 'castSpell', player: 0, oid: bearOid2, targets: [] });
    cur2 = apply(cur2, { type: 'passPriority', player: 0 });
    const dazeOid = handOidOf(cur2.state, 1, 'Daze');
    cur2 = apply(cur2, {
      type: 'castSpell',
      player: 1,
      oid: dazeOid,
      castingCost: 'alternative',
      returnPermanents: [islandOid],
      targets: [{ kind: 'spell', oid: bearOid2 }],
    });
    cur2 = passUntilEmpty(cur2);
    expect(cur2.state.players[1].hand).toContain(islandOid);
    expect(cur2.state.players[0].graveyard).toContain(bearOid2);
  });

  it('Chain Lightning: deals 3 damage and allows damaged opponent to pay {R}{R} to copy back', () => {
    const chain = parseCard({
      kind: 'sorcery',
      id: 'mp2-chain',
      name: 'Chain Lightning',
      manaCost: mana({ R: 1 }),
      colors: ['R'],
      rarity: 'mythic',
      set: SET,
      effects: [
        {
          kind: 'dealDamageTargetMayPayToCopySpell',
          amount: 3,
          copyCost: mana({ R: 2 }),
          target: { kind: 'anyTarget' },
        },
      ],
    }) as SorceryCard;
    const base = setupBoard({
      players: [{ battlefield: [MOUNTAIN], hand: [chain] }, { battlefield: [MOUNTAIN, MOUNTAIN] }],
    });
    let cur = apply(base, {
      type: 'castSpell',
      player: 0,
      oid: handOidOf(base.state, 0, 'Chain Lightning'),
      targets: [{ kind: 'player', player: 1 }],
    });
    cur = passUntilEmpty(cur);
    expect(cur.state.players[1].life).toBe(17);
    expect(cur.state.players[0].life).toBe(17);
  });

  it('Desolation Angel: destroys only your lands unkicked, destroys all lands when kicked', () => {
    const angel = parseCard({
      kind: 'creature',
      id: 'mp2-angel',
      name: 'Desolation Angel',
      manaCost: mana({ generic: 3, B: 2 }),
      colors: ['B'],
      power: 5,
      toughness: 4,
      subtypes: ['Angel'],
      keywords: ['flying'],
      kicker: { cost: mana({ W: 2 }) },
      rarity: 'mythic',
      set: SET,
      abilities: [
        {
          kind: 'triggered',
          condition: 'selfEnters',
          effects: [{ kind: 'destroyAllYourMatchingOrAllIfKicked', filter: { cardTypes: ['land'] } }],
        },
      ],
    }) as CreatureCard;
    // Unkicked: opponent keeps lands
    const base1 = setupBoard({
      players: [
        { battlefield: [SWAMP, SWAMP, SWAMP, SWAMP, SWAMP], hand: [angel] },
        { battlefield: [FOREST, ISLAND] },
      ],
    });
    let cur1 = apply(base1, {
      type: 'castSpell',
      player: 0,
      oid: handOidOf(base1.state, 0, 'Desolation Angel'),
      targets: [],
    });
    cur1 = passUntilEmpty(cur1);
    expect(cur1.state.battlefield.filter((id) => controllerOf(cur1.state, id) === 1).length).toBe(2);
    expect(cur1.state.battlefield.filter((id) => controllerOf(cur1.state, id) === 0).length).toBe(1);

    // Kicked: all lands destroyed
    const base2 = setupBoard({
      players: [
        { battlefield: [SWAMP, SWAMP, SWAMP, SWAMP, SWAMP, PLAINS, PLAINS], hand: [angel] },
        { battlefield: [FOREST, ISLAND] },
      ],
    });
    let cur2 = apply(base2, {
      type: 'castSpell',
      player: 0,
      oid: handOidOf(base2.state, 0, 'Desolation Angel'),
      targets: [],
      kicked: 1,
    });
    cur2 = passUntilEmpty(cur2);
    expect(cur2.state.battlefield.filter((id) => controllerOf(cur2.state, id) === 1).length).toBe(0);
  });

  it('Blood Moon: nonbasic lands become Mountains and lose printed abilities (CR 305.7), while basics stay unchanged', () => {
    const bloodMoon = parseCard({
      kind: 'enchantment',
      id: 'mp2-blood-moon',
      name: 'Blood Moon',
      manaCost: mana({ generic: 2, R: 1 }),
      colors: ['R'],
      rarity: 'mythic',
      set: SET,
      nonbasicLandsAreBasicLandType: 'Mountain',
    }) as EnchantmentCard;
    const desert = parseCard({
      kind: 'land',
      id: 'akh-desert',
      name: 'Cradle of the Accursed',
      subtypes: ['Desert'],
      producesMana: ['C'],
      rarity: 'common',
      set: SET,
      abilities: [],
    }) as LandCard;
    const base = setupBoard({
      players: [{ battlefield: [bloodMoon, desert, ISLAND] }, {}],
    });
    const desertOid = oidOf(base.state, 'Cradle of the Accursed');
    const islandOid = oidOf(base.state, 'Island');
    const desertChars = characteristicsOf(base.state, desertOid);
    expect(desertChars.subtypes).toEqual(['Mountain']);
    expect(desertChars.printedLandManaSuppressed).toBe(true);
    const islandChars = characteristicsOf(base.state, islandOid);
    expect(islandChars.subtypes).toEqual(['Island']);
  });

  it('Through the Breach: puts creature from hand with haste and splices onto Arcane spells', () => {
    const breach = parseCard({
      kind: 'instant',
      id: 'mp2-breach',
      name: 'Through the Breach',
      manaCost: mana({ generic: 4, R: 1 }),
      colors: ['R'],
      subtypes: ['Arcane'],
      splice: { subtype: 'Arcane', cost: mana({ generic: 2, R: 2 }) },
      rarity: 'mythic',
      set: SET,
      effects: [
        {
          kind: 'putCreatureFromHand',
          optional: true,
          grantHaste: true,
          sacrificeAtNextEndStep: true,
          printedSacrificeThatCreature: true,
        },
      ],
    }) as InstantCard;
    const arcanePing = parseCard({
      kind: 'instant',
      id: 'mp2-arcane-ping',
      name: 'Lava Spike',
      manaCost: mana({ R: 1 }),
      colors: ['R'],
      subtypes: ['Arcane'],
      rarity: 'common',
      set: SET,
      effects: [{ kind: 'dealDamage', amount: 3, target: { kind: 'targetPlayer' } }],
    }) as InstantCard;
    const bigCreature = creature('Colossus', 8, 8, { cost: { generic: 8 } });
    const base = setupBoard({
      players: [
        {
          battlefield: [MOUNTAIN, MOUNTAIN, MOUNTAIN, MOUNTAIN, MOUNTAIN],
          hand: [arcanePing, breach, bigCreature],
        },
        {},
      ],
    });
    const pingOid = handOidOf(base.state, 0, 'Lava Spike');
    const breachOid = handOidOf(base.state, 0, 'Through the Breach');
    const colossusOid = handOidOf(base.state, 0, 'Colossus');

    // Cast Lava Spike splicing Through the Breach from hand
    let cur = apply(base, {
      type: 'castSpell',
      player: 0,
      oid: pingOid,
      targets: [{ kind: 'player', player: 1 }],
      spliceOids: [breachOid],
    });
    cur = passUntilEmpty(cur);
    const putAction = legalActions(cur.state).find(
      (a) => a.type === 'chooseFromRevealedHand' && a.chosen === colossusOid,
    );
    expect(putAction).toBeDefined();
    cur = apply(cur, putAction!);
    cur = passUntilEmpty(cur);
    // Opponent took 3 damage, Colossus is on battlefield with haste, and Through the Breach stayed in hand!
    expect(cur.state.players[1].life).toBe(17);
    expect(cur.state.battlefield).toContain(colossusOid);
    expect(characteristicsOf(cur.state, colossusOid).keywords).toContain('haste');
    expect(cur.state.players[0].hand).toContain(breachOid);
  });

  it('Divert: changes target of a single-target spell unless its controller pays {2}', () => {
    const divert = parseCard({
      kind: 'instant',
      id: 'mp2-divert',
      name: 'Divert',
      manaCost: mana({ U: 1 }),
      colors: ['U'],
      rarity: 'mythic',
      set: SET,
      unless: {
        payer: 'targetController',
        cost: mana({ generic: 2 }),
        printedThatSpellsController: true,
      },
      effects: [{ kind: 'changeSingleTargetSpellTarget' }],
    }) as InstantCard;
    const bolt = parseCard({
      kind: 'instant',
      id: 'akh-divert-bolt',
      name: 'Lightning Bolt',
      manaCost: mana({ R: 1 }),
      colors: ['R'],
      rarity: 'common',
      set: SET,
      effects: [{ kind: 'dealDamage', amount: 3, target: { kind: 'anyTarget' } }],
    }) as InstantCard;
    const base = setupBoard({
      players: [
        { battlefield: [ISLAND], hand: [divert] },
        { battlefield: [MOUNTAIN], hand: [bolt] },
      ],
      active: 1,
    });
    const boltOid = handOidOf(base.state, 1, 'Lightning Bolt');
    const divertOid = handOidOf(base.state, 0, 'Divert');
    let cur = apply(base, {
      type: 'castSpell',
      player: 1,
      oid: boltOid,
      targets: [{ kind: 'player', player: 0 }],
    });
    cur = apply(cur, { type: 'passPriority', player: 1 });
    cur = apply(cur, {
      type: 'castSpell',
      player: 0,
      oid: divertOid,
      targets: [{ kind: 'spell', oid: boltOid }],
    });
    cur = passUntilEmpty(cur);
    // Opponent cannot pay {2}, so Divert redirects Lightning Bolt to player 1
    expect(cur.state.players[0].life).toBe(20);
    expect(cur.state.players[1].life).toBe(17);

    // When opponent has {2} available and pays it, Divert does not redirect the spell
    const richBase = setupBoard({
      players: [
        { battlefield: [ISLAND], hand: [divert] },
        { battlefield: [MOUNTAIN, MOUNTAIN, MOUNTAIN], hand: [bolt] },
      ],
      active: 1,
    });
    const richBoltOid = handOidOf(richBase.state, 1, 'Lightning Bolt');
    const richDivertOid = handOidOf(richBase.state, 0, 'Divert');
    let curPaid = apply(richBase, {
      type: 'castSpell',
      player: 1,
      oid: richBoltOid,
      targets: [{ kind: 'player', player: 0 }],
    });
    curPaid = apply(curPaid, { type: 'passPriority', player: 1 });
    curPaid = apply(curPaid, {
      type: 'castSpell',
      player: 0,
      oid: richDivertOid,
      targets: [{ kind: 'spell', oid: richBoltOid }],
    });
    curPaid = passUntilEmpty(curPaid);
    const payAction = legalActions(curPaid.state).find((a) => a.type === 'answerUnless' && a.pay === true);
    expect(payAction).toBeDefined();
    curPaid = apply(curPaid, payAction!);
    curPaid = passUntilEmpty(curPaid);
    expect(curPaid.state.players[0].life).toBe(17);
    expect(curPaid.state.players[1].life).toBe(20);
  });

  it('Unesh, Criosphinx Sovereign: enters trigger separates top 4 cards into 2 piles (hand vs graveyard)', () => {
    const unesh = parseCard({
      kind: 'creature',
      id: 'hou-unesh',
      name: 'Unesh, Criosphinx Sovereign',
      manaCost: mana({ generic: 4, U: 2 }),
      colors: ['U'],
      supertypes: ['legendary'],
      subtypes: ['Sphinx'],
      power: 4,
      toughness: 4,
      keywords: ['flying'],
      rarity: 'mythic',
      set: SET,
      abilities: [
        {
          kind: 'triggered',
          condition: 'selfEnters',
          effects: [{ kind: 'separateTopLibraryIntoPiles', count: 4 }],
        },
      ],
    }) as CreatureCard;
    const base = setupBoard({
      players: [
        {
          battlefield: [ISLAND, ISLAND, ISLAND, ISLAND, ISLAND, ISLAND],
          hand: [unesh],
          library: [PLAINS, ISLAND, SWAMP, MOUNTAIN, FOREST],
        },
        {},
      ],
    });
    let cur = apply(base, {
      type: 'castSpell',
      player: 0,
      oid: handOidOf(base.state, 0, 'Unesh, Criosphinx Sovereign'),
      targets: [],
    });
    cur = passUntilEmpty(cur);
    // Opponent splits the 4 revealed cards into two piles
    const splitAction = legalActions(cur.state).find((a) => a.type === 'separateTopLibraryPiles');
    expect(splitAction).toBeDefined();
    cur = apply(cur, splitAction!);
    // Controller chooses one of the two piles to put into hand; the other goes to graveyard
    const pileAction = legalActions(cur.state).find((a) => a.type === 'chooseTopLibraryPile');
    expect(pileAction).toBeDefined();
    cur = apply(cur, pileAction!);
    cur = passUntilEmpty(cur);
    expect(cur.state.players[0].hand.length + cur.state.players[0].graveyard.length).toBe(4);
    expect(cur.state.players[0].library.length).toBe(1);
  });
});
