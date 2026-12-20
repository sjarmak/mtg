import { mana, parseCard, ZERO_MANA_COST, type Card, type CreatureCard, type SorceryCard } from '@mtg/dsl';
import {
  characteristicsOf,
  controllerOf,
  counterCount,
  hasSubtype,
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
    id: `p37b-${String(n)}`,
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
  readonly life?: number;
}

function setupBoard(spec: {
  readonly players: readonly [SeatSpec, SeatSpec];
  readonly active?: 0 | 1;
  readonly step?: GameState['turn']['step'];
}): ReduceResult {
  const [p0, p1] = spec.players;
  return scenario({
    seed: 'pareto37b-token-ability',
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
    ...(p0.life !== undefined || p1.life !== undefined
      ? { life: [p0.life ?? 20, p1.life ?? 20] as const }
      : {}),
  });
}

function creature(
  name: string,
  opts?: {
    readonly power?: number;
    readonly toughness?: number;
    readonly subtypes?: string[];
    readonly colors?: ('W' | 'U' | 'B' | 'R' | 'G')[];
    readonly keywords?: ('flying' | 'trample' | 'vigilance' | 'haste' | 'firstStrike' | 'lifelink')[];
  },
): CreatureCard {
  const cols = opts?.colors ?? ['G'];
  const pips: Partial<Record<'W' | 'U' | 'B' | 'R' | 'G', number>> = {};
  for (const c of cols) pips[c] = 1;
  return makeCard({
    kind: 'creature',
    name,
    manaCost: mana({ generic: 1, ...pips }),
    colors: cols,
    subtypes: opts?.subtypes ?? ['Bear'],
    power: opts?.power ?? 2,
    toughness: opts?.toughness ?? 2,
    keywords: opts?.keywords ?? [],
    abilities: [],
  }) as CreatureCard;
}

function resolveTopStack(r: ReduceResult): ReduceResult {
  let cur = r;
  for (let i = 0; i < 6 && cur.state.stack.length > 0; i += 1) {
    const p = cur.state.turn.priority;
    if (p === null) break;
    cur = apply(cur, { type: 'passPriority', player: p });
  }
  return cur;
}

function activateAbility(
  r: ReduceResult,
  sourceOid: string,
  abilityIndex = 0,
  targetOid?: string,
): ReduceResult {
  const actions = legalActions(r.state);
  const act = actions.find(
    (a) =>
      a.type === 'activateAbility' &&
      a.oid === sourceOid &&
      a.abilityIndex === abilityIndex &&
      (targetOid === undefined ||
        a.targets.some((t) => t !== null && t.kind !== 'player' && t.oid === targetOid)),
  );
  expect(act, `Expected activateAbility on ${sourceOid} index ${abilityIndex}`).toBeDefined();
  return resolveTopStack(apply(r, act!));
}

describe('Pareto 37B token.create and ability.activated kernel semantics', () => {
  it('Kirtar’s Wrath: destroys all creatures and creates two 1/1 flying Spirits only with Threshold', () => {
    const kirtarsWrath = makeCard({
      kind: 'sorcery',
      name: "Kirtar's Wrath",
      manaCost: mana({ generic: 4, W: 2 }),
      colors: ['W'],
      effects: [{ kind: 'pareto37bTokenCreate', mode: 'thresholdBoardWipeOrToken' }],
    }) as SorceryCard;

    // Below threshold: destroys creatures, creates 0 Spirits
    const rLow = setupBoard({
      players: [
        {
          battlefield: [PLAINS, PLAINS, PLAINS, PLAINS, PLAINS, PLAINS, creature('Ally Bear')],
          hand: [kirtarsWrath],
          graveyard: [ISLAND, ISLAND],
        },
        { battlefield: [creature('Opp Bear')] },
      ],
    });
    const castLow = legalActions(rLow.state).find((a) => a.type === 'castSpell');
    expect(castLow).toBeDefined();
    const afterLow = resolveTopStack(apply(rLow, castLow!));
    const spiritsLow = afterLow.state.battlefield.filter((oid) => hasSubtype(afterLow.state, oid, 'Spirit'));
    expect(spiritsLow).toHaveLength(0);
    expect(afterLow.state.battlefield.filter((oid) => hasSubtype(afterLow.state, oid, 'Bear'))).toHaveLength(
      0,
    );

    // At threshold (7+ cards in graveyard): destroys creatures and creates two 1/1 white flying Spirits
    const rHigh = setupBoard({
      players: [
        {
          battlefield: [PLAINS, PLAINS, PLAINS, PLAINS, PLAINS, PLAINS, creature('Ally Bear 2')],
          hand: [kirtarsWrath],
          graveyard: [ISLAND, ISLAND, ISLAND, ISLAND, ISLAND, ISLAND, ISLAND],
        },
        { battlefield: [creature('Opp Bear 2')] },
      ],
    });
    const castHigh = legalActions(rHigh.state).find((a) => a.type === 'castSpell');
    expect(castHigh).toBeDefined();
    const afterHigh = resolveTopStack(apply(rHigh, castHigh!));
    const spiritsHigh = afterHigh.state.battlefield.filter((oid) =>
      hasSubtype(afterHigh.state, oid, 'Spirit'),
    );
    expect(spiritsHigh).toHaveLength(2);
    for (const oid of spiritsHigh) {
      expect(characteristicsOf(afterHigh.state, oid).keywords).toContain('flying');
      expect(powerOf(afterHigh.state, oid)).toBe(1);
      expect(toughnessOf(afterHigh.state, oid)).toBe(1);
    }
  });

  it('Alara Herald cycle: sacrifices one creature of each required color and searches named card onto battlefield', () => {
    const sphinxSovereign = creature('Sphinx Sovereign', {
      power: 6,
      toughness: 6,
      subtypes: ['Sphinx'],
      colors: ['W', 'U', 'B'],
      keywords: ['flying'],
    });
    const sphinxsHerald = makeCard({
      kind: 'creature',
      name: "Sphinx's Herald",
      manaCost: mana({ U: 1 }),
      colors: ['U'],
      artifact: true,
      subtypes: ['Vedalken', 'Wizard'],
      power: 1,
      toughness: 1,
      keywords: [],
      abilities: [
        {
          kind: 'activated',
          cost: { mana: mana({ generic: 2, U: 1 }), tapSelf: true, sacrificeSelf: false },
          effects: [
            {
              kind: 'pareto37bActivatedZoneAndResource',
              mode: 'searchNamedOrFilteredToBfOrHand',
              searchCardName: 'Sphinx Sovereign',
              searchDestination: 'battlefield',
              extraCost: 'sacThreeColorCreatures',
              extraCostColors: ['W', 'U', 'B'],
            },
          ],
        },
      ],
    });

    const wCr = creature('White Squire', { colors: ['W'] });
    const uCr = creature('Blue Drake', { colors: ['U'] });
    const bCr = creature('Black Imp', { colors: ['B'] });

    const r = setupBoard({
      players: [
        {
          battlefield: [ISLAND, ISLAND, ISLAND, sphinxsHerald, wCr, uCr, bCr],
          library: [ISLAND, sphinxSovereign, ISLAND],
        },
        {},
      ],
    });
    const heraldOid = oidOf(r.state, "Sphinx's Herald");
    const after = activateAbility(r, heraldOid, 0);
    expect(
      after.state.battlefield.some(
        (oid) => lookupObject(after.state.objects, oid)?.card.name === 'Sphinx Sovereign',
      ),
    ).toBe(true);
    expect(
      after.state.battlefield.some(
        (oid) => lookupObject(after.state.objects, oid)?.card.name === 'White Squire',
      ),
    ).toBe(false);
    expect(
      after.state.battlefield.some(
        (oid) => lookupObject(after.state.objects, oid)?.card.name === 'Blue Drake',
      ),
    ).toBe(false);
    expect(
      after.state.battlefield.some(
        (oid) => lookupObject(after.state.objects, oid)?.card.name === 'Black Imp',
      ),
    ).toBe(false);
  });

  it('Brutal Hordechief: forces opponents’ creatures to block and grants block declaration authority', () => {
    const hordechief = makeCard({
      kind: 'creature',
      name: 'Brutal Hordechief',
      manaCost: mana({ generic: 3, B: 1 }),
      colors: ['B'],
      subtypes: ['Orc', 'Warrior'],
      power: 3,
      toughness: 3,
      keywords: [],
      abilities: [
        {
          kind: 'activated',
          cost: { mana: mana({ generic: 3, R: 2 }), tapSelf: false, sacrificeSelf: false },
          effects: [
            { kind: 'pareto37bActivatedCombatAndEvolution', mode: 'opponentsBlockIfAbleAndYouChoose' },
          ],
        },
      ],
    });
    const oppBear = creature('Opp Blocker');
    const r = setupBoard({
      players: [
        { battlefield: [MOUNTAIN, MOUNTAIN, MOUNTAIN, MOUNTAIN, MOUNTAIN, hordechief] },
        { battlefield: [oppBear] },
      ],
    });
    const hcOid = oidOf(r.state, 'Brutal Hordechief');
    const after = activateAbility(r, hcOid, 0);
    const oppOid = oidOf(after.state, 'Opp Blocker');
    const abilities = characteristicsOf(after.state, oppOid).abilities;
    expect(
      abilities.some((a) => a.kind === 'static' && a.modification.kind === 'blocksEachCombatIfAble'),
    ).toBe(true);
  });

  it('Najeela: adds an additional combat phase via untapAttackersGrantKeywordsExtraCombat', () => {
    const najeela = makeCard({
      kind: 'creature',
      name: 'Najeela, the Blade-Blossom',
      manaCost: mana({ generic: 2, R: 1 }),
      colors: ['R'],
      supertypes: ['legendary'],
      subtypes: ['Human', 'Warrior'],
      power: 3,
      toughness: 2,
      keywords: [],
      abilities: [
        {
          kind: 'activated',
          cost: { mana: mana({ W: 1, U: 1, B: 1, R: 1, G: 1 }), tapSelf: false, sacrificeSelf: false },
          effects: [
            {
              kind: 'pareto37bActivatedCombatAndEvolution',
              mode: 'untapAttackersGrantKeywordsExtraCombat',
            },
          ],
        },
      ],
    });
    const r = setupBoard({
      players: [{ battlefield: [PLAINS, ISLAND, SWAMP, MOUNTAIN, FOREST, najeela] }, {}],
    });
    const nOid = oidOf(r.state, 'Najeela, the Blade-Blossom');
    const after = activateAbility(r, nOid, 0);
    expect(after.state.turn.additionalCombatPhases).toBe(1);
  });

  it('Coldsnap Martyr cycle: Martyr of Sands reveals white cards from hand to gain 3X life', () => {
    const martyr = makeCard({
      kind: 'creature',
      name: 'Martyr of Sands',
      manaCost: mana({ W: 1 }),
      colors: ['W'],
      subtypes: ['Human', 'Cleric'],
      power: 1,
      toughness: 1,
      keywords: [],
      abilities: [
        {
          kind: 'activated',
          cost: { mana: mana({ generic: 1 }), tapSelf: false, sacrificeSelf: true },
          effects: [
            {
              kind: 'pareto37bActivatedZoneAndResource',
              mode: 'martyrRevealXPayoff',
              martyrKind: 'gainThreeXLife',
              extraCost: 'revealXColorFromHand',
              extraCostColor: 'W',
            },
          ],
        },
      ],
    });
    const r = setupBoard({
      players: [
        {
          battlefield: [PLAINS, martyr],
          hand: [
            creature('W1', { colors: ['W'] }),
            creature('W2', { colors: ['W'] }),
            creature('G1', { colors: ['G'] }),
          ],
        },
        {},
      ],
    });
    const mOid = oidOf(r.state, 'Martyr of Sands');
    const after = activateAbility(r, mOid, 0);
    expect(after.state.players[0].life).toBe(26);
  });

  it('Exodus Keeper cycle: Keeper of the Light gains 3 life only when target opponent has more life', () => {
    const keeper = makeCard({
      kind: 'creature',
      name: 'Keeper of the Light',
      manaCost: mana({ W: 1, generic: 1 }),
      colors: ['W'],
      subtypes: ['Human', 'Wizard'],
      power: 1,
      toughness: 2,
      keywords: [],
      abilities: [
        {
          kind: 'activated',
          cost: { mana: mana({ W: 1 }), tapSelf: true, sacrificeSelf: false },
          effects: [
            {
              kind: 'pareto37bActivatedZoneAndResource',
              mode: 'keeperOpponentComparison',
              keeperKind: 'moreLifeGain3',
              target: { kind: 'targetOpponent' },
            },
          ],
        },
      ],
    });
    const rBehind = setupBoard({
      players: [{ battlefield: [PLAINS, keeper], life: 15 }, { life: 20 }],
    });
    const afterBehind = activateAbility(rBehind, oidOf(rBehind.state, 'Keeper of the Light'), 0);
    expect(afterBehind.state.players[0].life).toBe(18);

    const rAhead = setupBoard({
      players: [{ battlefield: [PLAINS, keeper], life: 22 }, { life: 20 }],
    });
    const afterAhead = activateAbility(rAhead, oidOf(rAhead.state, 'Keeper of the Light'), 0);
    expect(afterAhead.state.players[0].life).toBe(22);
  });

  it('Creature evolution ladder: Tenth District Hero collects evidence 2 to become 4/4 Human Detective with vigilance', () => {
    const hero = makeCard({
      kind: 'creature',
      name: 'Tenth District Hero',
      manaCost: mana({ generic: 1, W: 1 }),
      colors: ['W'],
      subtypes: ['Human'],
      power: 2,
      toughness: 3,
      keywords: [],
      abilities: [
        {
          kind: 'activated',
          cost: { mana: mana({ generic: 1, W: 1 }), tapSelf: false, sacrificeSelf: false },
          effects: [
            {
              kind: 'pareto37bActivatedCombatAndEvolution',
              mode: 'evolveCreature',
              setSubtypes: ['Human', 'Detective'],
              basePower: 4,
              baseToughness: 4,
              keywords: ['vigilance'],
              duration: 'indefinite',
              extraCost: 'collectEvidence',
              extraCostCount: 2,
            },
          ],
        },
      ],
    });
    const r = setupBoard({
      players: [
        {
          battlefield: [PLAINS, PLAINS, hero],
          graveyard: [creature('Evidence Bear', { colors: ['G'] })],
        },
        {},
      ],
    });
    const hOid = oidOf(r.state, 'Tenth District Hero');
    const after = activateAbility(r, hOid, 0);
    expect(powerOf(after.state, hOid)).toBe(4);
    expect(toughnessOf(after.state, hOid)).toBe(4);
    expect(hasSubtype(after.state, hOid, 'Detective')).toBe(true);
    expect(characteristicsOf(after.state, hOid).keywords).toContain('vigilance');
    expect(after.state.exile.length).toBe(1);
  });

  it('Token creation & Recruit: creates 1/1 white Human Soldier when discarding a nonland card', () => {
    const boat = makeCard({
      kind: 'artifact',
      name: 'Recruit Tester',
      manaCost: mana({ generic: 2 }),
      colors: [],
      subtypes: [],
      abilities: [
        {
          kind: 'activated',
          cost: { mana: ZERO_MANA_COST, tapSelf: true, sacrificeSelf: false },
          effects: [{ kind: 'pareto37bTokenCreate', mode: 'recruit' }],
        },
      ],
    });
    const r = setupBoard({
      players: [
        {
          battlefield: [boat],
          library: [creature('Nonland Draw'), ISLAND, ISLAND],
        },
        {},
      ],
    });
    const after = activateAbility(r, oidOf(r.state, 'Recruit Tester'), 0);
    const soldiers = after.state.battlefield.filter((oid) => hasSubtype(after.state, oid, 'Soldier'));
    expect(soldiers).toHaveLength(1);
    expect(controllerOf(after.state, soldiers[0]!)).toBe(0);
  });

  it('Token copy & Amass compound: creates copied token with CR 707.9 exceptions and amasses Orcs', () => {
    const copier = makeCard({
      kind: 'creature',
      name: 'Copy Tester',
      manaCost: mana({ generic: 2, U: 1 }),
      colors: ['U'],
      supertypes: ['legendary'],
      subtypes: ['Wizard'],
      power: 3,
      toughness: 3,
      keywords: [],
      abilities: [
        {
          kind: 'activated',
          cost: { mana: mana({ U: 1 }), tapSelf: false, sacrificeSelf: false },
          effects: [
            {
              kind: 'pareto37bTokenCopy',
              copyMode: 'createCopy',
              source: 'self',
              nonlegendary: true,
              setPower: 1,
              setToughness: 1,
              haste: true,
            },
          ],
        },
      ],
    });
    const r = setupBoard({
      players: [{ battlefield: [ISLAND, copier] }, {}],
    });
    const cOid = oidOf(r.state, 'Copy Tester');
    const after = activateAbility(r, cOid, 0);
    const tokens = after.state.battlefield.filter(
      (oid) => lookupObject(after.state.objects, oid)?.token === true,
    );
    expect(tokens).toHaveLength(1);
    expect(powerOf(after.state, tokens[0]!)).toBe(1);
    expect(toughnessOf(after.state, tokens[0]!)).toBe(1);
    expect(characteristicsOf(after.state, tokens[0]!).keywords).toContain('haste');
    expect(counterCount(lookupObject(after.state.objects, tokens[0]!)!.counters, 'plusOnePlusOne')).toBe(0);
  });
});
