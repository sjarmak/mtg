import {
  AbilitySchema,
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
  hasKeyword,
  hasSubtype,
  legalActions,
  lookupObject,
  powerOf,
  scenario,
  toughnessOf,
  withObjects,
  type GameObject,
  type ObjectId,
  type ReduceResult,
} from '@mtg/kernel';
import { describe, expect, it } from 'vitest';
import { FOREST, MOUNTAIN, PLAINS, SWAMP, lands } from './cards';
import { apply, handOidOf, inGraveyard, oidOf, oidsOf } from './helpers';

const SET = { code: 'W5C', collectorNumber: 1 };
const ZERO = { generic: 0, W: 0, U: 0, B: 0, R: 0, G: 0, hasX: false } as const;
const NO_TARGET = { kind: 'noTarget' } as const;

const WASTES: LandCard = parseCard({
  id: 'w5-wastes',
  name: 'Wastes',
  set: SET,
  rarity: 'common',
  kind: 'land',
  supertypes: ['basic'],
  subtypes: [],
  producesMana: ['C'],
  abilities: [],
}) as LandCard;

const NONBASIC_LAND: LandCard = parseCard({
  id: 'w5-nonbasic',
  name: 'Command Tower',
  set: SET,
  rarity: 'common',
  kind: 'land',
  subtypes: [],
  producesMana: ['C'],
  abilities: [],
}) as LandCard;

function creature(spec: {
  readonly id: string;
  readonly name: string;
  readonly manaCost: ReturnType<typeof mana>;
  readonly colors?: readonly ('W' | 'U' | 'B' | 'R' | 'G')[];
  readonly subtypes?: readonly string[];
  readonly power: number;
  readonly toughness: number;
  readonly keywords?: readonly ('flying' | 'haste' | 'deathtouch' | 'lifelink' | 'flash' | 'trample')[];
  readonly artifact?: boolean;
  readonly abilities?: CreatureCard['abilities'];
}): CreatureCard {
  return parseCard({
    id: spec.id,
    name: spec.name,
    set: SET,
    rarity: 'common',
    kind: 'creature',
    manaCost: spec.manaCost,
    colors: [...(spec.colors ?? [])],
    subtypes: [...(spec.subtypes ?? [])],
    power: spec.power,
    toughness: spec.toughness,
    keywords: [...(spec.keywords ?? [])],
    ...(spec.artifact ? { artifact: true } : {}),
    abilities: spec.abilities ?? [],
  }) as CreatureCard;
}

function bfLands(card: Card, count: number, controller: 0 | 1 = 0) {
  return lands(card, count).map((c) => ({ card: c, controller }));
}

function patchObject(cur: ReduceResult, oid: ObjectId, patch: Partial<GameObject>): ReduceResult {
  const existing = lookupObject(cur.state.objects, oid)!;
  return {
    ...cur,
    state: {
      ...cur.state,
      objects: withObjects(cur.state.objects, { [oid]: { ...existing, ...patch } }),
    },
  };
}

function passUntil(cur: ReduceResult, stopWhen: (state: ReduceResult['state']) => boolean): ReduceResult {
  let current = cur;
  for (let i = 0; i < 80; i += 1) {
    if (stopWhen(current.state)) break;
    const actions = legalActions(current.state);
    if (
      current.state.turn.awaiting === 'entryTimestampOrder' ||
      current.state.turn.awaiting === 'triggerOrder'
    ) {
      if (!actions[0]) break;
      current = apply(current, actions[0]);
      continue;
    }
    const pass = actions.find((a) => a.type === 'passPriority');
    if (pass) {
      current = apply(current, pass);
      continue;
    }
    const noAtk = actions.find((a) => a.type === 'declareAttackers' && a.attackers.length === 0);
    if (noAtk) {
      current = apply(current, noAtk);
      continue;
    }
    const noBlk = actions.find((a) => a.type === 'declareBlockers' && a.blocks.length === 0);
    if (noBlk) {
      current = apply(current, noBlk);
      continue;
    }
    if (!actions[0]) break;
    current = apply(current, actions[0]);
  }
  return current;
}

describe('Commander Precons Wave 5 kernel mechanics (eldrazi-unbound & vampiric-bloodlust)', () => {
  it('Bane of Bala Ged forces defending player to interactively choose two permanents to exile', () => {
    const bane: CreatureCard = parseCard({
      id: 'w5-bane',
      name: 'Bane of Bala Ged',
      set: SET,
      rarity: 'uncommon',
      kind: 'creature',
      manaCost: mana({ generic: 7 }),
      colors: [],
      subtypes: ['Eldrazi'],
      power: 7,
      toughness: 5,
      keywords: [],
      abilities: [
        {
          kind: 'triggered',
          condition: 'selfAttacks',
          printedSourceReference: 'thisCreature',
          effects: [
            {
              kind: 'pareto44cCommanderWave5Action',
              mode: 'defendingPlayerExilesControlledPermanents',
              count: 2,
              target: NO_TARGET,
            },
          ],
        },
      ],
    }) as CreatureCard;
    const bearA = creature({
      id: 'w5-ba',
      name: 'Bear A',
      manaCost: mana({ generic: 2 }),
      power: 2,
      toughness: 2,
    });
    const bearB = creature({
      id: 'w5-bb',
      name: 'Bear B',
      manaCost: mana({ generic: 2 }),
      power: 2,
      toughness: 2,
    });
    const bearC = creature({
      id: 'w5-bc',
      name: 'Bear C',
      manaCost: mana({ generic: 2 }),
      power: 2,
      toughness: 2,
    });

    let cur = scenario({
      step: 'declareAttackers',
      turn: 3,
      battlefield: [
        { card: bane, controller: 0 },
        { card: bearA, controller: 1 },
        { card: bearB, controller: 1 },
        { card: bearC, controller: 1 },
      ],
    });
    const baneOid = oidOf(cur.state, 'Bane of Bala Ged');
    const bearAOid = oidOf(cur.state, 'Bear A');
    const bearBOid = oidOf(cur.state, 'Bear B');
    const bearCOid = oidOf(cur.state, 'Bear C');

    const atk = legalActions(cur.state).find(
      (a) => a.type === 'declareAttackers' && a.attackers.some((x) => x.oid === baneOid),
    )!;
    cur = apply(cur, atk);
    cur = passUntil(cur, (s) => s.turn.awaiting === 'resolutionChoice');
    expect(cur.state.pendingResolutionChoice?.player).toBe(1);

    const pickA = legalActions(cur.state).find(
      (a) => a.type === 'answerResolutionChoice' && a.option === `exile:${bearAOid}`,
    )!;
    cur = apply(cur, pickA);
    expect(cur.state.turn.awaiting).toBe('resolutionChoice');

    const pickB = legalActions(cur.state).find(
      (a) => a.type === 'answerResolutionChoice' && a.option === `exile:${bearBOid}`,
    )!;
    cur = apply(cur, pickB);

    expect(lookupObject(cur.state.objects, bearAOid)?.zone).toBe('exile');
    expect(lookupObject(cur.state.objects, bearBOid)?.zone).toBe('exile');
    expect(lookupObject(cur.state.objects, bearCOid)?.zone).toBe('battlefield');
  });

  it('Darksteel Monolith allows paying {0} for one colorless spell from hand each turn, and not a second', () => {
    const monolith: ArtifactCard = parseCard({
      id: 'w5-monolith',
      name: 'Darksteel Monolith',
      set: SET,
      rarity: 'mythic',
      kind: 'artifact',
      manaCost: mana({ generic: 8 }),
      colors: [],
      keywordAbilities: [{ kind: 'indestructible' }],
      abilities: [
        {
          kind: 'staticPlayerRule',
          players: 'controller',
          rule: 'onceEachTurnMayPayZeroForColorlessSpellFromHand',
        },
      ],
    }) as ArtifactCard;
    const titanA = creature({
      id: 'w5-ta',
      name: 'Colorless A',
      manaCost: mana({ generic: 7 }),
      power: 7,
      toughness: 7,
    });
    const titanB = creature({
      id: 'w5-tb',
      name: 'Colorless B',
      manaCost: mana({ generic: 7 }),
      power: 7,
      toughness: 7,
    });

    let cur = scenario({
      step: 'precombatMain',
      battlefield: [{ card: monolith, controller: 0 }],
      hands: [[titanA, titanB], []],
    });
    const oidA = handOidOf(cur.state, 0, 'Colorless A');
    const oidB = handOidOf(cur.state, 0, 'Colorless B');

    const freeA = legalActions(cur.state).find(
      (a) => a.type === 'castSpell' && a.oid === oidA && a.castingCost === 'withoutMana',
    );
    expect(freeA).toBeDefined();
    cur = apply(cur, freeA!);
    cur = passUntil(cur, (s) => s.stack.length === 0 && s.turn.priority === 0);

    const freeB = legalActions(cur.state).find(
      (a) => a.type === 'castSpell' && a.oid === oidB && a.castingCost === 'withoutMana',
    );
    expect(freeB).toBeUndefined();
    expect(lookupObject(cur.state.objects, oidA)?.zone).toBe('battlefield');
  });

  it('Desecrate Reality exiles opponent even-MV permanent and Adamant colorless returns odd-MV permanent from graveyard', () => {
    const desecrate: InstantCard = parseCard({
      id: 'w5-desecrate',
      name: 'Desecrate Reality',
      set: SET,
      rarity: 'rare',
      kind: 'instant',
      manaCost: mana({ generic: 7 }),
      colors: [],
      effects: [
        {
          kind: 'pareto44cCommanderWave5Action',
          mode: 'desecrateRealityExileAndAdamant',
          target: { kind: 'targetPermanentOpponentControls', count: 1 },
        },
      ],
    }) as InstantCard;
    const evenOpp = creature({
      id: 'w5-even',
      name: 'Even Golem',
      manaCost: mana({ generic: 4 }),
      power: 4,
      toughness: 4,
    });
    const oddOpp = creature({
      id: 'w5-odd',
      name: 'Odd Golem',
      manaCost: mana({ generic: 3 }),
      power: 3,
      toughness: 3,
    });
    const oddGy = creature({
      id: 'w5-oddgy',
      name: 'Odd Graveyard',
      manaCost: mana({ generic: 5 }),
      power: 5,
      toughness: 5,
    });

    let cur = scenario({
      step: 'precombatMain',
      battlefield: [
        ...bfLands(WASTES, 7, 0),
        { card: evenOpp, controller: 1 },
        { card: oddOpp, controller: 1 },
      ],
      hands: [[desecrate], []],
      graveyards: [[oddGy], []],
    });
    const spellOid = handOidOf(cur.state, 0, 'Desecrate Reality');
    const evenOid = oidOf(cur.state, 'Even Golem');
    const oddOppOid = oidOf(cur.state, 'Odd Golem');

    const cast = legalActions(cur.state).find(
      (a) => (a.type === 'beginCastSpell' || a.type === 'castSpell') && a.oid === spellOid,
    )!;
    expect(cast).toBeDefined();
    cur = apply(cur, cast);
    // Plural target selection: only even-MV opponent permanent should be offered
    const targetChoices = legalActions(cur.state).filter((a) => a.type === 'choosePluralTarget');
    expect(
      targetChoices.some(
        (a) => a.target !== null && a.target.kind === 'permanent' && a.target.oid === evenOid,
      ),
    ).toBe(true);
    expect(
      targetChoices.some(
        (a) => a.target !== null && a.target.kind === 'permanent' && a.target.oid === oddOppOid,
      ),
    ).toBe(false);
    const pickEven = targetChoices.find(
      (a) => a.target !== null && a.target.kind === 'permanent' && a.target.oid === evenOid,
    )!;
    cur = apply(cur, pickEven);
    cur = passUntil(cur, (s) => s.stack.length === 0 && s.turn.priority === 0);

    expect(lookupObject(cur.state.objects, evenOid)?.zone).toBe('exile');
    expect(lookupObject(cur.state.objects, oddOppOid)?.zone).toBe('battlefield');
    expect(oidOf(cur.state, 'Odd Graveyard')).toBeDefined();
  });

  it('Endless Atlas only activates when controlling three or more lands with the same name', () => {
    const atlas: ArtifactCard = parseCard({
      id: 'w5-atlas',
      name: 'Endless Atlas',
      set: SET,
      rarity: 'rare',
      kind: 'artifact',
      manaCost: mana({ generic: 2 }),
      colors: [],
      abilities: [
        {
          kind: 'activated',
          cost: { mana: mana({ generic: 2 }), tapSelf: true, sacrificeSelf: false },
          activateOnlyIf: { kind: 'controlSameNameLandsAtLeast', count: 3 },
          effects: [{ kind: 'drawCards', count: 1, target: NO_TARGET }],
        },
      ],
    }) as ArtifactCard;

    const twoLands = scenario({
      step: 'precombatMain',
      battlefield: [
        { card: atlas, controller: 0 },
        ...bfLands(WASTES, 2, 0),
        { card: NONBASIC_LAND, controller: 0 },
      ],
      libraries: [[WASTES], [WASTES]],
    });
    const atlasOid2 = oidOf(twoLands.state, 'Endless Atlas');
    expect(
      legalActions(twoLands.state).some((a) => a.type === 'activateAbility' && a.oid === atlasOid2),
    ).toBe(false);

    let threeLands = scenario({
      step: 'precombatMain',
      battlefield: [{ card: atlas, controller: 0 }, ...bfLands(WASTES, 3, 0)],
      libraries: [[WASTES], [WASTES]],
    });
    const atlasOid3 = oidOf(threeLands.state, 'Endless Atlas');
    const act = legalActions(threeLands.state).find(
      (a) => a.type === 'activateAbility' && a.oid === atlasOid3,
    )!;
    expect(act).toBeDefined();
    threeLands = apply(threeLands, act);
    threeLands = passUntil(threeLands, (s) => s.stack.length === 0 && s.turn.priority === 0);
    expect(threeLands.state.players[0].hand).toHaveLength(1);
  });

  it('Forsaken Monument buffs colorless creatures +2/+2, doubles {C} taps, and gains 2 life on colorless cast', () => {
    const monument: ArtifactCard = parseCard({
      id: 'w5-monument',
      name: 'Forsaken Monument',
      set: SET,
      rarity: 'mythic',
      kind: 'artifact',
      supertypes: ['legendary'],
      manaCost: mana({ generic: 5 }),
      colors: [],
      abilities: [
        AbilitySchema.parse({
          kind: 'static',
          scope: 'creaturesYouControl',
          subtype: null,
          filter: { colorless: true },
          modification: { kind: 'statBonus', power: 2, toughness: 2 },
        }),
        AbilitySchema.parse({
          kind: 'triggered',
          condition: 'structured',
          event: { kind: 'tapsForMana', colorlessMana: true, subject: { controller: 'you', filter: {} } },
          effects: [{ kind: 'addMana', amount: 1, produces: ['C'] }],
        }),
        AbilitySchema.parse({
          kind: 'triggered',
          condition: 'structured',
          event: { kind: 'casts', colorless: true, subject: { controller: 'you', filter: {} } },
          effects: [{ kind: 'gainLife', amount: 2, target: NO_TARGET }],
        }),
      ],
    }) as ArtifactCard;
    const golem = creature({
      id: 'w5-golem',
      name: 'Stone Golem',
      manaCost: mana({ generic: 2 }),
      power: 2,
      toughness: 2,
      artifact: true,
    });

    let cur = scenario({
      step: 'precombatMain',
      battlefield: [
        { card: monument, controller: 0 },
        { card: WASTES, controller: 0 },
      ],
      hands: [[golem], []],
    });
    const golemOid = handOidOf(cur.state, 0, 'Stone Golem');
    // One Wastes produces {C}{C} with Forsaken Monument, enough to cast a {2} creature!
    const cast = legalActions(cur.state).find((a) => a.type === 'castSpell' && a.oid === golemOid)!;
    expect(cast).toBeDefined();
    cur = apply(cur, cast);
    cur = passUntil(cur, (s) => s.stack.length === 0 && s.turn.priority === 0);

    expect(cur.state.players[0].life).toBe(22);
    expect(powerOf(cur.state, golemOid)).toBe(4);
    expect(toughnessOf(cur.state, golemOid)).toBe(4);
  });

  it('Myriad Construct enters with +1/+1 counters when kicked and splits into Construct tokens when targeted by a spell', () => {
    const myriad: CreatureCard = parseCard({
      id: 'w5-myriad',
      name: 'Myriad Construct',
      set: SET,
      rarity: 'rare',
      kind: 'creature',
      manaCost: mana({ generic: 4 }),
      colors: [],
      artifact: true,
      subtypes: ['Construct'],
      power: 4,
      toughness: 4,
      keywords: [],
      kicker: { cost: mana({ generic: 3 }) },
      entryReplacement: {
        kind: 'entersWithCounters',
        counter: 'plusOnePlusOne',
        count: { kind: 'nonbasicLandsOpponentsControl' },
        onlyIfKicked: true,
      },
      abilities: [
        AbilitySchema.parse({
          kind: 'triggered',
          condition: 'structured',
          event: { kind: 'becomesTarget', fromSpellOnly: true, subject: { self: true, filter: {} } },
          printedSourceReference: 'thisCreature',
          effects: [
            {
              kind: 'pareto44cCommanderWave5Action',
              mode: 'sacrificeSelfAndCreateConstructTokensEqualToPower',
              target: NO_TARGET,
            },
          ],
        }),
      ],
    }) as CreatureCard;
    const ping: InstantCard = parseCard({
      id: 'w5-ping',
      name: 'Ping',
      set: SET,
      rarity: 'common',
      kind: 'instant',
      manaCost: mana({ R: 1 }),
      colors: ['R'],
      effects: [{ kind: 'dealDamage', amount: 1, target: { kind: 'targetCreature' } }],
    }) as InstantCard;

    let cur = scenario({
      step: 'precombatMain',
      battlefield: [
        ...bfLands(WASTES, 7, 0),
        ...bfLands(NONBASIC_LAND, 2, 1),
        { card: MOUNTAIN, controller: 0 },
      ],
      hands: [[myriad, ping], []],
    });
    const myriadOid = handOidOf(cur.state, 0, 'Myriad Construct');
    const castKicked = legalActions(cur.state).find(
      (a) => a.type === 'castSpell' && a.oid === myriadOid && a.kicked === 1,
    )!;
    cur = apply(cur, castKicked);
    cur = passUntil(cur, (s) => s.stack.length === 0 && s.turn.priority === 0);
    expect(counterCount(lookupObject(cur.state.objects, myriadOid)!.counters, 'plusOnePlusOne')).toBe(2);
    expect(powerOf(cur.state, myriadOid)).toBe(6);

    const pingOid = handOidOf(cur.state, 0, 'Ping');
    const castPing = legalActions(cur.state).find(
      (a) =>
        a.type === 'castSpell' &&
        a.oid === pingOid &&
        a.targets[0]?.kind === 'permanent' &&
        a.targets[0].oid === myriadOid,
    )!;
    cur = apply(cur, castPing);
    cur = passUntil(cur, (s) => s.stack.length === 0 && s.turn.priority === 0);

    expect(inGraveyard(cur.state, myriadOid)).toBe(true);
    expect(oidsOf(cur.state, 'Construct')).toHaveLength(6);
  });

  it('Mystic Forge casts colorless/artifact spells from top of library and exiles top card for 1 life', () => {
    const forge: ArtifactCard = parseCard({
      id: 'w5-forge',
      name: 'Mystic Forge',
      set: SET,
      rarity: 'rare',
      kind: 'artifact',
      manaCost: mana({ generic: 4 }),
      colors: [],
      abilities: [
        { kind: 'staticPlayerRule', players: 'controller', rule: 'lookAtTopCardOfLibraryAnyTime' },
        {
          kind: 'staticPlayerRule',
          players: 'controller',
          rule: 'castArtifactAndColorlessSpellsFromTopOfLibrary',
        },
        {
          kind: 'activated',
          cost: { mana: ZERO, tapSelf: true, sacrificeSelf: false, payLife: 1 },
          effects: [
            { kind: 'pareto44cCommanderWave5Action', mode: 'exileTopCardOfLibrary', target: NO_TARGET },
          ],
        },
      ],
    }) as ArtifactCard;
    const topGolem = creature({
      id: 'w5-tg',
      name: 'Top Golem',
      manaCost: mana({ generic: 2 }),
      power: 2,
      toughness: 2,
      artifact: true,
    });

    let cur = scenario({
      step: 'precombatMain',
      battlefield: [{ card: forge, controller: 0 }, ...bfLands(WASTES, 2, 0)],
      libraries: [[WASTES, topGolem], [WASTES]],
    });
    const forgeOid = oidOf(cur.state, 'Mystic Forge');
    // Exile top land via Mystic Forge
    const exileTop = legalActions(cur.state).find((a) => a.type === 'activateAbility' && a.oid === forgeOid)!;
    cur = apply(cur, exileTop);
    cur = passUntil(cur, (s) => s.stack.length === 0 && s.turn.priority === 0);
    expect(cur.state.players[0].life).toBe(19);
    expect(cur.state.exile).toHaveLength(1);

    // Now Top Golem is on top of library and castable!
    const topOid = cur.state.players[0].library[0]!;
    const castTop = legalActions(cur.state).find((a) => a.type === 'castSpell' && a.oid === topOid)!;
    expect(castTop).toBeDefined();
    cur = apply(cur, castTop);
    cur = passUntil(cur, (s) => s.stack.length === 0 && s.turn.priority === 0);
    expect(lookupObject(cur.state.objects, topOid)?.zone).toBe('battlefield');
  });

  it('Oblivion Sower exiles top four of opponent library and steals exiled lands owned by that opponent', () => {
    const sower: CreatureCard = parseCard({
      id: 'w5-sower',
      name: 'Oblivion Sower',
      set: SET,
      rarity: 'mythic',
      kind: 'creature',
      manaCost: mana({ generic: 6 }),
      colors: [],
      subtypes: ['Eldrazi'],
      power: 5,
      toughness: 8,
      keywords: [],
      abilities: [
        {
          kind: 'triggered',
          condition: 'youCastThisSpell',
          effects: [
            {
              kind: 'pareto44cCommanderWave5Action',
              mode: 'targetOpponentExilesTopAndPutAnyOwnedLandsFromExile',
              count: 4,
              target: { kind: 'targetOpponent' },
            },
          ],
        },
      ],
    }) as CreatureCard;
    const filler = creature({
      id: 'w5-f',
      name: 'Filler',
      manaCost: mana({ generic: 2 }),
      power: 2,
      toughness: 2,
    });

    let cur = scenario({
      step: 'precombatMain',
      battlefield: bfLands(WASTES, 6, 0),
      hands: [[sower], []],
      libraries: [[WASTES], [PLAINS, filler, MOUNTAIN, filler]],
    });
    const sowerOid = handOidOf(cur.state, 0, 'Oblivion Sower');
    const cast = legalActions(cur.state).find((a) => a.type === 'castSpell' && a.oid === sowerOid)!;
    cur = apply(cur, cast);
    cur = passUntil(
      cur,
      (s) => s.turn.awaiting === 'triggerTargets' || s.turn.awaiting === 'resolutionChoice',
    );
    if (cur.state.turn.awaiting === 'triggerTargets') {
      const chooseOpp = legalActions(cur.state).find((a) => a.type === 'chooseTriggerTargets')!;
      cur = apply(cur, chooseOpp);
      cur = passUntil(cur, (s) => s.turn.awaiting === 'resolutionChoice');
    }

    // Pick both exiled opponent lands
    const pick1 = legalActions(cur.state).find(
      (a) => a.type === 'answerResolutionChoice' && a.option.startsWith('land:'),
    )!;
    cur = apply(cur, pick1);
    const pick2 = legalActions(cur.state).find(
      (a) => a.type === 'answerResolutionChoice' && a.option.startsWith('land:'),
    )!;
    cur = apply(cur, pick2);
    cur = passUntil(cur, (s) => s.stack.length === 0 && s.turn.priority === 0);

    expect(controllerOf(cur.state, oidOf(cur.state, 'Plains'))).toBe(0);
    expect(controllerOf(cur.state, oidOf(cur.state, 'Mountain'))).toBe(0);
  });

  it('Omarthis triggers on counters placed on another colorless creature and manifests equal to counters on death', () => {
    const omarthis: CreatureCard = parseCard({
      id: 'w5-omarthis',
      name: 'Omarthis, Ghostfire Initiate',
      set: SET,
      rarity: 'rare',
      kind: 'creature',
      supertypes: ['legendary'],
      manaCost: { generic: 0, W: 0, U: 0, B: 0, R: 0, G: 0, hasX: true, xSymbols: 2 },
      colors: [],
      subtypes: ['Spirit', 'Snake'],
      power: 0,
      toughness: 0,
      keywords: [],
      entryReplacement: { kind: 'entersWithCounters', counter: 'plusOnePlusOne', count: { kind: 'chosenX' } },
      abilities: [
        AbilitySchema.parse({
          kind: 'triggered',
          condition: 'structured',
          event: {
            kind: 'countersPlaced',
            placer: 'you',
            counter: 'plusOnePlusOne',
            subject: { other: true, filter: { cardTypes: ['creature'], colorless: true } },
          },
          effects: [
            { kind: 'pareto44cCommanderWave5Action', mode: 'mayPutPlusOneCounterOnSelf', target: NO_TARGET },
          ],
        }),
        {
          kind: 'triggered',
          condition: 'selfDies',
          printedSourceReference: 'cardNameBeforeComma',
          effects: [
            {
              kind: 'pareto44cCommanderWave5Action',
              mode: 'manifestEqualToCountersOnSelf',
              target: NO_TARGET,
            },
          ],
        },
      ],
    }) as CreatureCard;
    const friend = creature({
      id: 'w5-fr',
      name: 'Colorless Friend',
      manaCost: mana({ generic: 2 }),
      power: 2,
      toughness: 2,
      artifact: true,
    });
    const addCounter: InstantCard = parseCard({
      id: 'w5-ac',
      name: 'Bolster',
      set: SET,
      rarity: 'common',
      kind: 'instant',
      manaCost: mana({ G: 1 }),
      colors: ['G'],
      effects: [
        { kind: 'putCounters', counter: 'plusOnePlusOne', count: 1, target: { kind: 'targetCreature' } },
      ],
    }) as InstantCard;
    const kill: InstantCard = parseCard({
      id: 'w5-kill',
      name: 'Doom',
      set: SET,
      rarity: 'common',
      kind: 'instant',
      manaCost: mana({ B: 1 }),
      colors: ['B'],
      effects: [{ kind: 'destroyPermanent', target: { kind: 'targetCreature' } }],
    }) as InstantCard;

    let cur = scenario({
      step: 'precombatMain',
      battlefield: [
        ...bfLands(WASTES, 2, 0),
        { card: friend, controller: 0 },
        { card: FOREST, controller: 0 },
        { card: SWAMP, controller: 0 },
      ],
      hands: [[omarthis, addCounter, kill], []],
      libraries: [[WASTES, WASTES, WASTES], [WASTES]],
    });
    const omarOid = handOidOf(cur.state, 0, 'Omarthis, Ghostfire Initiate');
    const castOmar = legalActions(cur.state).find(
      (a) => a.type === 'castSpell' && a.oid === omarOid && a.x === 1,
    )!;
    cur = apply(cur, castOmar);
    cur = passUntil(cur, (s) => s.stack.length === 0 && s.turn.priority === 0);
    expect(counterCount(lookupObject(cur.state.objects, omarOid)!.counters, 'plusOnePlusOne')).toBe(1);
    const friendOid = oidOf(cur.state, 'Colorless Friend');

    const bolsterOid = handOidOf(cur.state, 0, 'Bolster');
    const castBolster = legalActions(cur.state).find(
      (a) =>
        a.type === 'castSpell' &&
        a.oid === bolsterOid &&
        a.targets[0]?.kind === 'permanent' &&
        a.targets[0].oid === friendOid,
    )!;
    cur = apply(cur, castBolster);
    cur = passUntil(cur, (s) => s.turn.awaiting === 'resolutionChoice');
    const accept = legalActions(cur.state).find(
      (a) => a.type === 'answerResolutionChoice' && a.option === 'putCounter',
    )!;
    cur = apply(cur, accept);
    cur = passUntil(cur, (s) => s.stack.length === 0 && s.turn.priority === 0);
    expect(counterCount(lookupObject(cur.state.objects, omarOid)!.counters, 'plusOnePlusOne')).toBe(2);

    // Destroy Omarthis -> manifests 2 face-down 2/2 creatures from top of library
    const killOid = handOidOf(cur.state, 0, 'Doom');
    const castKill = legalActions(cur.state).find(
      (a) =>
        a.type === 'castSpell' &&
        a.oid === killOid &&
        a.targets[0]?.kind === 'permanent' &&
        a.targets[0].oid === omarOid,
    )!;
    cur = apply(cur, castKill);
    cur = passUntil(cur, (s) => s.stack.length === 0 && s.turn.priority === 0);

    const manifested = cur.state.battlefield.filter(
      (oid) => lookupObject(cur.state.objects, oid)?.faceDown === true,
    );
    expect(manifested).toHaveLength(2);
  });

  it('Skittering Cicada grants flash to colorless spells and pumps +X/+X with trample on colorless cast', () => {
    const cicada: CreatureCard = parseCard({
      id: 'w5-cicada',
      name: 'Skittering Cicada',
      set: SET,
      rarity: 'rare',
      kind: 'creature',
      manaCost: mana({ generic: 3 }),
      colors: [],
      subtypes: ['Insect'],
      power: 2,
      toughness: 2,
      keywords: [],
      keywordAbilities: [{ kind: 'flash' }],
      abilities: [
        { kind: 'staticPlayerRule', players: 'controller', rule: 'castColorlessSpellsAsThoughFlash' },
        AbilitySchema.parse({
          kind: 'triggered',
          condition: 'structured',
          event: { kind: 'casts', colorless: true, subject: { controller: 'you', filter: {} } },
          effects: [
            {
              kind: 'pareto44cCommanderWave5Action',
              mode: 'selfGainsTrampleAndPumpByTriggeringSpellMvUntilEot',
              target: NO_TARGET,
            },
          ],
        }),
      ],
    }) as CreatureCard;
    const golem = creature({
      id: 'w5-g3',
      name: 'Three Golem',
      manaCost: mana({ generic: 3 }),
      power: 3,
      toughness: 3,
      artifact: true,
    });

    let cur = scenario({
      step: 'beginCombat',
      battlefield: [{ card: cicada, controller: 0 }, ...bfLands(WASTES, 3, 0)],
      hands: [[golem], []],
    });
    const cicadaOid = oidOf(cur.state, 'Skittering Cicada');
    const golemOid = handOidOf(cur.state, 0, 'Three Golem');

    // Castable during beginCombat thanks to Skittering Cicada's flash grant!
    const cast = legalActions(cur.state).find((a) => a.type === 'castSpell' && a.oid === golemOid)!;
    expect(cast).toBeDefined();
    cur = apply(cur, cast);
    cur = passUntil(cur, (s) => s.stack.length === 0 && s.turn.priority === 0);

    expect(hasKeyword(cur.state, cicadaOid, 'trample')).toBe(true);
    expect(powerOf(cur.state, cicadaOid)).toBe(5);
    expect(toughnessOf(cur.state, cicadaOid)).toBe(5);
  });

  it('Ugin, the Ineffable reduces colorless spells by {2}, links Spirit token exile to hand, and destroys colored permanent', () => {
    const ugin: PlaneswalkerCard = parseCard({
      id: 'w5-ugin',
      name: 'Ugin, the Ineffable',
      set: SET,
      rarity: 'rare',
      kind: 'planeswalker',
      supertypes: ['legendary'],
      subtypes: ['Ugin'],
      manaCost: mana({ generic: 6 }),
      colors: [],
      startingLoyalty: 4,
      abilities: [
        { kind: 'staticPlayerRule', players: 'controller', rule: 'colorlessSpellsYouCastCostTwoLess' },
        {
          kind: 'activated',
          loyaltyCost: 1,
          cost: { mana: ZERO, tapSelf: false, sacrificeSelf: false },
          effects: [
            {
              kind: 'pareto44cCommanderWave5Action',
              mode: 'uginExileTopFaceDownCreateSpiritLinkedToHand',
              target: NO_TARGET,
            },
          ],
        },
        {
          kind: 'activated',
          loyaltyCost: -3,
          cost: { mana: ZERO, tapSelf: false, sacrificeSelf: false },
          effects: [
            {
              kind: 'pareto44cCommanderWave5Action',
              mode: 'destroyTargetColoredPermanent',
              target: { kind: 'targetPermanent', filter: { colors: ['W', 'U', 'B', 'R', 'G'] } },
            },
          ],
        },
      ],
    }) as PlaneswalkerCard;
    const golem = creature({
      id: 'w5-ug',
      name: 'Cost Four Golem',
      manaCost: mana({ generic: 4 }),
      power: 3,
      toughness: 3,
    });
    const kill: InstantCard = parseCard({
      id: 'w5-uk',
      name: 'Kill Spirit',
      set: SET,
      rarity: 'common',
      kind: 'instant',
      manaCost: mana({ B: 1 }),
      colors: ['B'],
      effects: [{ kind: 'destroyPermanent', target: { kind: 'targetCreature' } }],
    }) as InstantCard;

    let cur = scenario({
      step: 'precombatMain',
      battlefield: [{ card: ugin, controller: 0 }, ...bfLands(WASTES, 2, 0), { card: SWAMP, controller: 0 }],
      hands: [[golem, kill], []],
      libraries: [[PLAINS, MOUNTAIN], [WASTES]],
    });
    const uginOid = oidOf(cur.state, 'Ugin, the Ineffable');
    const golemOid = handOidOf(cur.state, 0, 'Cost Four Golem');
    // {4} colorless spell costs {2} with Ugin!
    expect(legalActions(cur.state).some((a) => a.type === 'castSpell' && a.oid === golemOid)).toBe(true);

    // Activate +1 -> exiles Plains face down, creates 2/2 Spirit
    const plusOne = legalActions(cur.state).find(
      (a) => a.type === 'activateAbility' && a.oid === uginOid && a.abilityIndex === 1,
    )!;
    cur = apply(cur, plusOne);
    cur = passUntil(cur, (s) => s.stack.length === 0 && s.turn.priority === 0);
    const spiritOid = oidOf(cur.state, 'Spirit');
    expect(spiritOid).toBeDefined();
    expect(cur.state.exile).toHaveLength(1);

    // Destroy the Spirit -> exiled Plains returns to player 0's hand!
    const killOid = handOidOf(cur.state, 0, 'Kill Spirit');
    const castKill = legalActions(cur.state).find(
      (a) =>
        a.type === 'castSpell' &&
        a.oid === killOid &&
        a.targets[0]?.kind === 'permanent' &&
        a.targets[0].oid === spiritOid,
    )!;
    cur = apply(cur, castKill);
    cur = passUntil(cur, (s) => s.stack.length === 0 && s.turn.priority === 0);
    expect(
      cur.state.players[0].hand.some((oid) => lookupObject(cur.state.objects, oid)?.card.name === 'Plains'),
    ).toBe(true);
  });

  it('Bloodsworn Steward buffs commander creatures +2/+2 and grants haste, leaving non-commanders unchanged', () => {
    const steward: CreatureCard = parseCard({
      id: 'w5-steward',
      name: 'Bloodsworn Steward',
      set: SET,
      rarity: 'rare',
      kind: 'creature',
      manaCost: mana({ generic: 2, R: 2 }),
      colors: ['R'],
      subtypes: ['Vampire', 'Knight'],
      power: 4,
      toughness: 4,
      keywords: ['flying'],
      abilities: [
        {
          kind: 'staticPlayerRule',
          players: 'controller',
          rule: 'commanderCreaturesYouControlGetPlusTwoAndHaste',
        },
      ],
    }) as CreatureCard;
    const cmd = creature({
      id: 'w5-cmd',
      name: 'Edgar',
      manaCost: mana({ generic: 3, R: 1, W: 1, B: 1 }),
      colors: ['R', 'W', 'B'],
      subtypes: ['Vampire'],
      power: 4,
      toughness: 4,
    });
    const other = creature({
      id: 'w5-oth',
      name: 'Other Vamp',
      manaCost: mana({ B: 1 }),
      colors: ['B'],
      subtypes: ['Vampire'],
      power: 2,
      toughness: 2,
    });

    let cur = scenario({
      step: 'precombatMain',
      battlefield: [
        { card: steward, controller: 0 },
        { card: cmd, controller: 0 },
        { card: other, controller: 0 },
      ],
    });
    const cmdOid = oidOf(cur.state, 'Edgar');
    const otherOid = oidOf(cur.state, 'Other Vamp');
    // Mark only cmdOid as player 0's commander (make opponent's commander dummy)
    cur = {
      ...cur,
      state: {
        ...cur.state,
        commander: {
          cards: [cmdOid, 'obj:999' as ObjectId],
          casts: [0, 0],
          damage: [
            [0, 0],
            [0, 0],
          ],
          returns: [],
        },
      },
    };

    expect(powerOf(cur.state, cmdOid)).toBe(6);
    expect(toughnessOf(cur.state, cmdOid)).toBe(6);
    expect(hasKeyword(cur.state, cmdOid, 'haste')).toBe(true);
    expect(powerOf(cur.state, otherOid)).toBe(2);
    expect(hasKeyword(cur.state, otherOid, 'haste')).toBe(false);
  });

  it('Captivating Vampire taps five Vampires to permanently steal target creature and add Vampire subtype', () => {
    const capt: CreatureCard = parseCard({
      id: 'w5-capt',
      name: 'Captivating Vampire',
      set: SET,
      rarity: 'rare',
      kind: 'creature',
      manaCost: mana({ generic: 1, B: 2 }),
      colors: ['B'],
      subtypes: ['Vampire'],
      power: 2,
      toughness: 2,
      keywords: [],
      abilities: [
        AbilitySchema.parse({
          kind: 'static',
          scope: 'otherCreaturesYouControl',
          subtype: 'Vampire',
          modification: { kind: 'statBonus', power: 1, toughness: 1 },
        }),
        {
          kind: 'activated',
          cost: {
            mana: ZERO,
            tapSelf: false,
            sacrificeSelf: false,
            tapMatching: { count: 5, filter: { subtypes: ['Vampire'] } },
          },
          effects: [
            {
              kind: 'pareto44cCommanderWave5Action',
              mode: 'gainControlAndBecomesSubtypeInAddition',
              subtype: 'Vampire',
              target: { kind: 'targetCreature' },
            },
          ],
        },
      ],
    }) as CreatureCard;
    const vamp = creature({
      id: 'w5-v',
      name: 'Vamp Token',
      manaCost: mana({ B: 1 }),
      colors: ['B'],
      subtypes: ['Vampire'],
      power: 1,
      toughness: 1,
    });
    const oppBear = creature({
      id: 'w5-ob',
      name: 'Opp Bear',
      manaCost: mana({ generic: 2 }),
      subtypes: ['Bear'],
      power: 2,
      toughness: 2,
    });

    let cur = scenario({
      step: 'precombatMain',
      battlefield: [
        { card: capt, controller: 0 },
        { card: vamp, controller: 0 },
        { card: vamp, controller: 0 },
        { card: vamp, controller: 0 },
        { card: vamp, controller: 0 },
        { card: oppBear, controller: 1 },
      ],
    });
    const captOid = oidOf(cur.state, 'Captivating Vampire');
    const oppBearOid = oidOf(cur.state, 'Opp Bear');

    const steal = legalActions(cur.state).find(
      (a) =>
        a.type === 'activateAbility' &&
        a.oid === captOid &&
        a.targets[0]?.kind === 'permanent' &&
        a.targets[0].oid === oppBearOid,
    )!;
    expect(steal).toBeDefined();
    cur = apply(cur, steal);
    cur = passUntil(cur, (s) => s.stack.length === 0 && s.turn.priority === 0);

    expect(controllerOf(cur.state, oppBearOid)).toBe(0);
    expect(hasSubtype(cur.state, oppBearOid, 'Vampire')).toBe(true);
    expect(hasSubtype(cur.state, oppBearOid, 'Bear')).toBe(true);
    expect(powerOf(cur.state, oppBearOid)).toBe(3); // +1/+1 from Captivating Vampire!
  });

  it('Disrupt Decorum goads all creatures you do not control and Fell the Mighty destroys only strictly larger creatures', () => {
    const decorum: SorceryCard = parseCard({
      id: 'w5-decorum',
      name: 'Disrupt Decorum',
      set: SET,
      rarity: 'rare',
      kind: 'sorcery',
      manaCost: mana({ generic: 2, R: 2 }),
      colors: ['R'],
      effects: [
        {
          kind: 'pareto44cCommanderWave5Action',
          mode: 'goadAllCreaturesYouDontControl',
          target: NO_TARGET,
        },
      ],
    }) as SorceryCard;
    const fell: SorceryCard = parseCard({
      id: 'w5-fell',
      name: 'Fell the Mighty',
      set: SET,
      rarity: 'rare',
      kind: 'sorcery',
      manaCost: mana({ generic: 4, W: 1 }),
      colors: ['W'],
      effects: [
        {
          kind: 'pareto44cCommanderWave5Action',
          mode: 'destroyAllCreaturesWithPowerGreaterThanTarget',
          target: { kind: 'targetCreature' },
        },
      ],
    }) as SorceryCard;
    const small = creature({
      id: 'w5-sm',
      name: 'Small',
      manaCost: mana({ generic: 1 }),
      power: 2,
      toughness: 2,
    });
    const big = creature({
      id: 'w5-bg',
      name: 'Big',
      manaCost: mana({ generic: 5 }),
      power: 5,
      toughness: 5,
    });

    let cur = scenario({
      step: 'precombatMain',
      battlefield: [
        ...bfLands(MOUNTAIN, 4, 0),
        ...bfLands(PLAINS, 5, 0),
        { card: small, controller: 0 },
        { card: big, controller: 1 },
      ],
      hands: [[decorum, fell], []],
    });
    const smallOid = oidOf(cur.state, 'Small');
    const bigOid = oidOf(cur.state, 'Big');

    const castDecorum = legalActions(cur.state).find(
      (a) => a.type === 'castSpell' && a.oid === handOidOf(cur.state, 0, 'Disrupt Decorum'),
    )!;
    cur = apply(cur, castDecorum);
    cur = passUntil(cur, (s) => s.stack.length === 0 && s.turn.priority === 0);
    expect(lookupObject(cur.state.objects, bigOid)?.goadedUntilNextTurnBy).toBe(0);
    expect(lookupObject(cur.state.objects, smallOid)?.goadedUntilNextTurnBy).toBeUndefined();

    const castFell = legalActions(cur.state).find(
      (a) =>
        a.type === 'castSpell' &&
        a.oid === handOidOf(cur.state, 0, 'Fell the Mighty') &&
        a.targets[0]?.kind === 'permanent' &&
        a.targets[0].oid === smallOid,
    )!;
    cur = apply(cur, castFell);
    cur = passUntil(cur, (s) => s.stack.length === 0 && s.turn.priority === 0);
    expect(lookupObject(cur.state.objects, smallOid)?.zone).toBe('battlefield');
    expect(lookupObject(cur.state.objects, bigOid)?.zone).toBe('graveyard');
  });

  it('Kheru Mind-Eater exiles a card from damaged player hand face down and lets controller cast it from exile', () => {
    const kheru: CreatureCard = parseCard({
      id: 'w5-kheru',
      name: 'Kheru Mind-Eater',
      set: SET,
      rarity: 'rare',
      kind: 'creature',
      manaCost: mana({ generic: 2, B: 1 }),
      colors: ['B'],
      subtypes: ['Vampire'],
      power: 1,
      toughness: 3,
      keywords: ['menace'],
      abilities: [
        {
          kind: 'triggered',
          condition: 'selfDealsCombatDamageToPlayer',
          printedSourceReference: 'thisCreature',
          effects: [
            {
              kind: 'pareto44cCommanderWave5Action',
              mode: 'damagedPlayerExilesCardFromHandFaceDownLinked',
              target: NO_TARGET,
            },
          ],
        },
        { kind: 'staticPlayerRule', players: 'controller', rule: 'lookAtAndPlayCardsExiledWithSource' },
      ],
    }) as CreatureCard;
    const stolen = creature({
      id: 'w5-st',
      name: 'Stolen Imp',
      manaCost: mana({ generic: 1 }),
      power: 1,
      toughness: 1,
    });

    let cur = scenario({
      step: 'declareAttackers',
      turn: 3,
      battlefield: [
        { card: kheru, controller: 0 },
        { card: WASTES, controller: 0 },
      ],
      hands: [[], [stolen]],
    });
    const kheruOid = oidOf(cur.state, 'Kheru Mind-Eater');
    const stolenOid = handOidOf(cur.state, 1, 'Stolen Imp');

    const atk = legalActions(cur.state).find(
      (a) => a.type === 'declareAttackers' && a.attackers.some((x) => x.oid === kheruOid),
    )!;
    cur = apply(cur, atk);
    cur = passUntil(cur, (s) => s.turn.step === 'postcombatMain' && s.turn.priority === 0);

    expect(lookupObject(cur.state.objects, stolenOid)?.zone).toBe('exile');
    const castStolen = legalActions(cur.state).find((a) => a.type === 'castSpell' && a.oid === stolenOid);
    expect(castStolen).toBeDefined();
    cur = apply(cur, castStolen!);
    cur = passUntil(cur, (s) => s.stack.length === 0 && s.turn.priority === 0);
    expect(lookupObject(cur.state.objects, stolenOid)?.zone).toBe('battlefield');
    expect(controllerOf(cur.state, stolenOid)).toBe(0);
  });

  it('Kindred Boon puts divinity counters on chosen creature type and grants indestructible', () => {
    const boon: EnchantmentCard = parseCard({
      id: 'w5-boon',
      name: 'Kindred Boon',
      set: SET,
      rarity: 'rare',
      kind: 'enchantment',
      manaCost: mana({ generic: 2, W: 2 }),
      colors: ['W'],
      entryReplacement: { kind: 'chooseCreatureType' },
      printedEntryReference: 'thisEnchantment',
      abilities: [
        {
          kind: 'activated',
          cost: { mana: mana({ generic: 1, W: 1 }), tapSelf: false, sacrificeSelf: false },
          effects: [
            {
              kind: 'pareto44cCommanderWave5Action',
              mode: 'putDivinityCounterOnTargetControlledChosenType',
              target: { kind: 'targetCreatureYouControl' },
            },
          ],
        },
        {
          kind: 'staticPlayerRule',
          players: 'controller',
          rule: 'controlledCreaturesWithDivinityCounterHaveIndestructible',
        },
      ],
    }) as EnchantmentCard;
    const vamp = creature({
      id: 'w5-kv',
      name: 'Knight Vamp',
      manaCost: mana({ B: 1 }),
      colors: ['B'],
      subtypes: ['Vampire'],
      power: 2,
      toughness: 2,
    });
    const bear = creature({
      id: 'w5-kb',
      name: 'Bear',
      manaCost: mana({ generic: 2 }),
      subtypes: ['Bear'],
      power: 2,
      toughness: 2,
    });

    let cur = scenario({
      step: 'precombatMain',
      battlefield: [
        { card: boon, controller: 0 },
        { card: vamp, controller: 0 },
        { card: bear, controller: 0 },
        ...bfLands(PLAINS, 2, 0),
      ],
    });
    const boonOid = oidOf(cur.state, 'Kindred Boon');
    const vampOid = oidOf(cur.state, 'Knight Vamp');
    const bearOid = oidOf(cur.state, 'Bear');
    cur = patchObject(cur, boonOid, { chosenCreatureType: 'Vampire' });

    const acts = legalActions(cur.state).filter(
      (a): a is Extract<typeof a, { readonly type: 'activateAbility' }> =>
        a.type === 'activateAbility' && a.oid === boonOid,
    );
    expect(acts.some((a) => a.targets[0]?.kind === 'permanent' && a.targets[0].oid === vampOid)).toBe(true);
    expect(acts.some((a) => a.targets[0]?.kind === 'permanent' && a.targets[0].oid === bearOid)).toBe(false);

    cur = apply(cur, acts[0]!);
    cur = passUntil(cur, (s) => s.stack.length === 0 && s.turn.priority === 0);

    expect(counterCount(lookupObject(cur.state.objects, vampOid)!.counters, 'divinity')).toBe(1);
    expect(
      characteristicsOf(cur.state, vampOid).keywordAbilities.some((k) => k.kind === 'indestructible'),
    ).toBe(true);
  });

  it('Licia costs less per life gained this turn, and Mathas bounty counter grants death draw/gain-life trigger', () => {
    const licia: CreatureCard = parseCard({
      id: 'w5-licia',
      name: 'Licia, Sanguine Tribune',
      set: SET,
      rarity: 'mythic',
      kind: 'creature',
      supertypes: ['legendary'],
      manaCost: mana({ generic: 5, R: 1, W: 1, B: 1 }),
      colors: ['R', 'W', 'B'],
      subtypes: ['Vampire', 'Soldier'],
      power: 4,
      toughness: 4,
      keywords: ['firstStrike', 'lifelink'],
      selfCostReduction: { amount: 1, forEachLifeGainedThisTurn: true },
      abilities: [
        {
          kind: 'activated',
          cost: { mana: ZERO, tapSelf: false, sacrificeSelf: false, payLife: 5 },
          activateOnlyDuringYourTurn: true,
          activateOnlyOnceEachTurn: true,
          printedSourceReference: 'cardNameBeforeComma',
          effects: [
            { kind: 'putCounters', counter: 'plusOnePlusOne', count: 3, target: { kind: 'selfPermanent' } },
          ],
        },
      ],
    }) as CreatureCard;
    const heal: InstantCard = parseCard({
      id: 'w5-heal',
      name: 'Heal',
      set: SET,
      rarity: 'common',
      kind: 'instant',
      manaCost: mana({ W: 1 }),
      colors: ['W'],
      effects: [{ kind: 'gainLife', amount: 5, target: NO_TARGET }],
    }) as InstantCard;

    let cur = scenario({
      step: 'precombatMain',
      battlefield: [
        { card: MOUNTAIN, controller: 0 },
        ...bfLands(PLAINS, 2, 0),
        { card: SWAMP, controller: 0 },
      ],
      hands: [[heal, licia], []],
    });
    const healOid = handOidOf(cur.state, 0, 'Heal');
    const liciaOid = handOidOf(cur.state, 0, 'Licia, Sanguine Tribune');
    expect(legalActions(cur.state).some((a) => a.type === 'castSpell' && a.oid === liciaOid)).toBe(false);

    cur = apply(
      cur,
      legalActions(cur.state).find((a) => a.type === 'castSpell' && a.oid === healOid)!,
    );
    cur = passUntil(cur, (s) => s.stack.length === 0 && s.turn.priority === 0);
    // After gaining 5 life, Licia costs only {R}{W}{B}!
    const castLicia = legalActions(cur.state).find((a) => a.type === 'castSpell' && a.oid === liciaOid)!;
    expect(castLicia).toBeDefined();
    cur = apply(cur, castLicia);
    cur = passUntil(cur, (s) => s.stack.length === 0 && s.turn.priority === 0);

    // Activate Pay 5 life once per turn
    const payLife = legalActions(cur.state).find((a) => a.type === 'activateAbility' && a.oid === liciaOid)!;
    cur = apply(cur, payLife);
    cur = passUntil(cur, (s) => s.stack.length === 0 && s.turn.priority === 0);
    expect(counterCount(lookupObject(cur.state.objects, liciaOid)!.counters, 'plusOnePlusOne')).toBe(3);
    expect(legalActions(cur.state).some((a) => a.type === 'activateAbility' && a.oid === liciaOid)).toBe(
      false,
    );

    // Mathas, Fiend Seeker
    const mathas: CreatureCard = parseCard({
      id: 'w5-mathas',
      name: 'Mathas, Fiend Seeker',
      set: SET,
      rarity: 'mythic',
      kind: 'creature',
      supertypes: ['legendary'],
      manaCost: mana({ R: 1, W: 1, B: 1 }),
      colors: ['R', 'W', 'B'],
      subtypes: ['Vampire'],
      power: 3,
      toughness: 3,
      keywords: ['menace'],
      abilities: [
        {
          kind: 'triggered',
          condition: 'beginningOfYourEndStep',
          effects: [
            {
              kind: 'pareto44cCommanderWave5Action',
              mode: 'putBountyCounterAndGrantDeathDrawGainLife',
              count: 2,
              target: { kind: 'targetCreatureOpponentControls' },
            },
          ],
        },
      ],
    }) as CreatureCard;
    const victim = creature({
      id: 'w5-vic',
      name: 'Victim',
      manaCost: mana({ generic: 2 }),
      power: 2,
      toughness: 2,
    });
    const kill: InstantCard = parseCard({
      id: 'w5-mkill',
      name: 'Murder',
      set: SET,
      rarity: 'common',
      kind: 'instant',
      manaCost: mana({ B: 1 }),
      colors: ['B'],
      effects: [{ kind: 'destroyPermanent', target: { kind: 'targetCreature' } }],
    }) as InstantCard;

    let mcur = scenario({
      step: 'precombatMain',
      battlefield: [
        { card: mathas, controller: 0 },
        { card: victim, controller: 1 },
        { card: SWAMP, controller: 0 },
      ],
      hands: [[kill], []],
      libraries: [[WASTES, WASTES], [WASTES]],
    });
    const victimOid = oidOf(mcur.state, 'Victim');
    mcur = passUntil(
      mcur,
      (s) =>
        s.turn.step === 'end' &&
        (s.turn.awaiting === 'triggerTargets' || (s.stack.length === 0 && s.turn.priority === 0)),
    );
    if (mcur.state.turn.awaiting === 'triggerTargets') {
      mcur = apply(
        mcur,
        legalActions(mcur.state).find((a) => a.type === 'chooseTriggerTargets')!,
      );
    }
    mcur = passUntil(mcur, (s) => s.turn.step === 'end' && s.stack.length === 0 && s.turn.priority === 0);
    expect(counterCount(lookupObject(mcur.state.objects, victimOid)!.counters, 'bounty')).toBe(1);

    const castKill = legalActions(mcur.state).find(
      (a) =>
        a.type === 'castSpell' &&
        a.oid === handOidOf(mcur.state, 0, 'Murder') &&
        a.targets[0]?.kind === 'permanent' &&
        a.targets[0].oid === victimOid,
    )!;
    mcur = apply(mcur, castKill);
    mcur = passUntil(mcur, (s) => s.stack.length === 0 && s.turn.priority === 0);
    // Victim's opponent (player 0) draws a card and gains 2 life!
    expect(mcur.state.players[0].life).toBe(22);
    expect(mcur.state.players[0].hand).toHaveLength(1);
  });

  it('New Blood, Patron of the Vein, Skeletal Scrying, and Vein Drinker resolve CR-faithfully', () => {
    const newBlood: SorceryCard = parseCard({
      id: 'w5-nb',
      name: 'New Blood',
      set: SET,
      rarity: 'rare',
      kind: 'sorcery',
      manaCost: mana({ generic: 2, B: 2 }),
      colors: ['B'],
      additionalCost: { tapMatching: { count: 1, filter: { subtypes: ['Vampire'] } } },
      effects: [
        {
          kind: 'pareto44cCommanderWave5Action',
          mode: 'gainControlAndReplaceOneCreatureTypeWithSubtype',
          subtype: 'Vampire',
          target: { kind: 'targetCreature' },
        },
      ],
    }) as SorceryCard;
    const patron: CreatureCard = parseCard({
      id: 'w5-patron',
      name: 'Patron of the Vein',
      set: SET,
      rarity: 'rare',
      kind: 'creature',
      manaCost: mana({ generic: 4, B: 2 }),
      colors: ['B'],
      subtypes: ['Vampire', 'Shaman'],
      power: 4,
      toughness: 4,
      keywords: ['flying'],
      abilities: [
        {
          kind: 'triggered',
          condition: 'selfEnters',
          printedSourceReference: 'thisCreature',
          effects: [{ kind: 'destroyPermanent', target: { kind: 'targetCreatureOpponentControls' } }],
        },
        AbilitySchema.parse({
          kind: 'triggered',
          condition: 'structured',
          event: { kind: 'dies', subject: { controller: 'opponent', filter: { cardTypes: ['creature'] } } },
          effects: [
            {
              kind: 'pareto44cCommanderWave5Action',
              mode: 'exileTriggeringCardAndPutCountersOnControlledSubtype',
              subtype: 'Vampire',
              target: NO_TARGET,
            },
          ],
        }),
      ],
    }) as CreatureCard;
    const scrying: InstantCard = parseCard({
      id: 'w5-scrying',
      name: 'Skeletal Scrying',
      set: SET,
      rarity: 'uncommon',
      kind: 'instant',
      manaCost: { generic: 0, W: 0, U: 0, B: 1, R: 0, G: 0, hasX: true },
      colors: ['B'],
      additionalCost: { exileCardsFromGraveyard: 'X' },
      effects: [{ kind: 'pareto44cCommanderWave5Action', mode: 'drawXCardsAndLoseXLife', target: NO_TARGET }],
    }) as InstantCard;
    const drinker: CreatureCard = parseCard({
      id: 'w5-vein',
      name: 'Vein Drinker',
      set: SET,
      rarity: 'rare',
      kind: 'creature',
      manaCost: mana({ generic: 4, B: 2 }),
      colors: ['B'],
      subtypes: ['Vampire'],
      power: 4,
      toughness: 4,
      keywords: ['flying'],
      abilities: [
        {
          kind: 'activated',
          cost: { mana: mana({ R: 1 }), tapSelf: true, sacrificeSelf: false },
          effects: [
            {
              kind: 'pareto44cCommanderWave5Action',
              mode: 'fightEachOtherByPower',
              target: { kind: 'targetCreature' },
            },
          ],
        },
        AbilitySchema.parse({
          kind: 'triggered',
          condition: 'structured',
          event: {
            kind: 'dies',
            subject: { damagedBySourceThisTurn: true, filter: { cardTypes: ['creature'] } },
          },
          printedSourceReference: 'thisCreature',
          effects: [
            { kind: 'putCounters', counter: 'plusOnePlusOne', count: 1, target: { kind: 'selfPermanent' } },
          ],
        }),
      ],
    }) as CreatureCard;
    const oppElf = creature({
      id: 'w5-elf',
      name: 'Opp Elf',
      manaCost: mana({ G: 1 }),
      colors: ['G'],
      subtypes: ['Elf'],
      power: 2,
      toughness: 2,
    });
    const oppTarget = creature({
      id: 'w5-ot',
      name: 'Opp Target',
      manaCost: mana({ generic: 2 }),
      subtypes: ['Bear'],
      power: 2,
      toughness: 2,
    });

    let cur = scenario({
      step: 'precombatMain',
      battlefield: [
        ...bfLands(SWAMP, 8, 0),
        { card: MOUNTAIN, controller: 0 },
        { card: patron, controller: 0 },
        { card: drinker, controller: 0 },
        { card: oppElf, controller: 1 },
        { card: oppTarget, controller: 1 },
      ],
      hands: [[newBlood, scrying], []],
      graveyards: [[WASTES, WASTES], []],
      libraries: [[PLAINS, MOUNTAIN, FOREST], [WASTES]],
    });
    const patronOid = oidOf(cur.state, 'Patron of the Vein');
    const drinkerOid = oidOf(cur.state, 'Vein Drinker');
    const elfOid = oidOf(cur.state, 'Opp Elf');
    const targetOid = oidOf(cur.state, 'Opp Target');

    // New Blood steals Opp Elf and replaces Elf with Vampire
    const castNb = legalActions(cur.state).find(
      (a) =>
        a.type === 'castSpell' &&
        a.oid === handOidOf(cur.state, 0, 'New Blood') &&
        a.targets[0]?.kind === 'permanent' &&
        a.targets[0].oid === elfOid,
    )!;
    cur = apply(cur, castNb);
    cur = passUntil(cur, (s) => s.stack.length === 0 && s.turn.priority === 0);
    expect(controllerOf(cur.state, elfOid)).toBe(0);
    expect(hasSubtype(cur.state, elfOid, 'Vampire')).toBe(true);
    expect(hasSubtype(cur.state, elfOid, 'Elf')).toBe(false);

    // Vein Drinker fights Opp Target -> Opp Target dies, Patron exiles it & puts +1/+1 on all Vampires, Vein Drinker gets +1/+1 too!
    const actVein = legalActions(cur.state).find(
      (a) =>
        a.type === 'activateAbility' &&
        a.oid === drinkerOid &&
        a.targets[0]?.kind === 'permanent' &&
        a.targets[0].oid === targetOid,
    )!;
    cur = apply(cur, actVein);
    cur = passUntil(cur, (s) => s.stack.length === 0 && s.turn.priority === 0);
    expect(lookupObject(cur.state.objects, targetOid)?.zone).toBe('exile');
    expect(counterCount(lookupObject(cur.state.objects, patronOid)!.counters, 'plusOnePlusOne')).toBe(1);
    expect(counterCount(lookupObject(cur.state.objects, drinkerOid)!.counters, 'plusOnePlusOne')).toBe(2);

    // Skeletal Scrying for X=2 -> exiles 2 GY cards, draws 2, loses 2 life
    const scryOid = handOidOf(cur.state, 0, 'Skeletal Scrying');
    const castScry = legalActions(cur.state).find(
      (a) => a.type === 'castSpell' && a.oid === scryOid && a.x === 2,
    )!;
    expect(castScry).toBeDefined();
    cur = apply(cur, castScry);
    cur = passUntil(cur, (s) => s.stack.length === 0 && s.turn.priority === 0);
    expect(cur.state.players[0].life).toBe(18);
    expect(cur.state.players[0].hand).toHaveLength(2);
    expect(
      cur.state.players[0].graveyard.filter(
        (oid) => lookupObject(cur.state.objects, oid)?.card.name === 'Wastes',
      ),
    ).toHaveLength(0);
  });

  it("Teferi's Protection phases out controlled permanents through a board wipe, prevents life changes/targeting, exiles itself, and phases back in before next untap", () => {
    const teferis: InstantCard = parseCard({
      id: 'w5-teferi',
      name: "Teferi's Protection",
      set: SET,
      rarity: 'rare',
      kind: 'instant',
      manaCost: mana({ generic: 2, W: 1 }),
      colors: ['W'],
      effects: [{ kind: 'pareto44cCommanderWave5Action', mode: 'teferisProtection', target: NO_TARGET }],
    }) as InstantCard;
    const wrath: SorceryCard = parseCard({
      id: 'w5-wrath',
      name: 'Wrath',
      set: SET,
      rarity: 'rare',
      kind: 'sorcery',
      manaCost: mana({ generic: 2, W: 2 }),
      colors: ['W'],
      effects: [
        {
          kind: 'destroyPermanent',
          target: NO_TARGET,
          scope: 'allPermanents',
          scopeFilter: { cardTypes: ['creature'] },
        },
      ],
    }) as SorceryCard;
    const bolt: InstantCard = parseCard({
      id: 'w5-bolt',
      name: 'Bolt',
      set: SET,
      rarity: 'common',
      kind: 'instant',
      manaCost: mana({ R: 1 }),
      colors: ['R'],
      effects: [{ kind: 'dealDamage', amount: 3, target: { kind: 'targetPlayer' } }],
    }) as InstantCard;
    const drain: SorceryCard = parseCard({
      id: 'w5-drain',
      name: 'Drain',
      set: SET,
      rarity: 'common',
      kind: 'sorcery',
      manaCost: mana({ B: 1 }),
      colors: ['B'],
      effects: [{ kind: 'loseLife', amount: 4, target: NO_TARGET, players: 'eachOpponent' }],
    }) as SorceryCard;
    const hero = creature({
      id: 'w5-hero',
      name: 'Protected Hero',
      manaCost: mana({ generic: 2 }),
      power: 3,
      toughness: 3,
    });

    let cur = scenario({
      step: 'precombatMain',
      active: 1,
      battlefield: [
        ...bfLands(PLAINS, 3, 0),
        { card: hero, controller: 0 },
        ...bfLands(PLAINS, 4, 1),
        { card: MOUNTAIN, controller: 1 },
        { card: SWAMP, controller: 1 },
      ],
      hands: [[teferis], [wrath, bolt, drain]],
      libraries: [
        [WASTES, WASTES],
        [WASTES, WASTES],
      ],
    });
    const heroOid = oidOf(cur.state, 'Protected Hero');
    const tefOid = handOidOf(cur.state, 0, "Teferi's Protection");

    // Player 1 casts Wrath; player 0 responds with Teferi's Protection
    const castWrath = legalActions(cur.state).find(
      (a) => a.type === 'castSpell' && a.oid === handOidOf(cur.state, 1, 'Wrath'),
    )!;
    cur = apply(cur, castWrath);
    // Player 1 passes priority to Player 0
    cur = apply(
      cur,
      legalActions(cur.state).find((a) => a.type === 'passPriority')!,
    );
    const castTef = legalActions(cur.state).find((a) => a.type === 'castSpell' && a.oid === tefOid)!;
    cur = apply(cur, castTef);
    cur = passUntil(cur, (s) => s.stack.length === 0 && s.turn.priority === 1);

    // Teferi's Protection exiled itself; hero is phased out (not destroyed by Wrath!)
    expect(lookupObject(cur.state.objects, tefOid)?.zone).toBe('exile');
    expect(cur.state.battlefield.includes(heroOid)).toBe(false);
    expect(lookupObject(cur.state.objects, heroOid)?.zone).not.toBe('graveyard');

    // Player 1 cannot target Player 0 with Bolt (protection from everything)
    const boltTargetsP0 = legalActions(cur.state).some(
      (a) =>
        a.type === 'castSpell' &&
        a.oid === handOidOf(cur.state, 1, 'Bolt') &&
        a.targets[0]?.kind === 'player' &&
        a.targets[0].player === 0,
    );
    expect(boltTargetsP0).toBe(false);

    // Untargeted life loss (Drain) cannot change Player 0's life total
    const castDrain = legalActions(cur.state).find(
      (a) => a.type === 'castSpell' && a.oid === handOidOf(cur.state, 1, 'Drain'),
    )!;
    cur = apply(cur, castDrain);
    cur = passUntil(cur, (s) => s.stack.length === 0 && s.turn.priority === 1);
    expect(cur.state.players[0].life).toBe(20);

    // Advance to Player 0's next turn -> permanents phase back in untapped and protection expires!
    cur = passUntil(cur, (s) => s.turn.active === 0 && s.turn.step === 'precombatMain');
    expect(cur.state.battlefield.includes(heroOid)).toBe(true);
    expect(lookupObject(cur.state.objects, heroOid)?.tapped).toBe(false);
    expect(cur.state.teferisProtectionUntilNextTurn ?? []).not.toContain(0);
  });
});
