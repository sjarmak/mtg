import { describe, expect, it } from 'vitest';
import { copyExcesses } from '@mtg/deckbuild';
import type { Card, Color, ManaCost } from '@mtg/dsl';
import { parseCard, setBasics } from '@mtg/dsl';
import {
  averageRanks,
  compareAgainstHistoricalDecks,
  discoverAstSynergyPackages,
  discoverBlindMetagame,
  extractCardPowerRationale,
  normalizeCardNameKey,
  runLimitedCalibrationBenchmark,
  spearmanRankCorrelation,
  summarizeCardSimPerformance,
  topKRecall,
  type GroundTruthCardMetric,
  type HistoricalReferenceDeck,
  type LimitedBenchmarkSet,
} from '../src';
import { cardStats, fakeLog } from './helpers/log';

function manaCostOf(colors: readonly Color[], generic: number): ManaCost {
  return {
    generic,
    W: colors.includes('W') ? 1 : 0,
    U: colors.includes('U') ? 1 : 0,
    B: colors.includes('B') ? 1 : 0,
    R: colors.includes('R') ? 1 : 0,
    G: colors.includes('G') ? 1 : 0,
    hasX: false,
  };
}

function makeCreature(
  id: string,
  name: string,
  colors: readonly Color[],
  generic: number,
  power: number,
  toughness: number,
  extra: Record<string, unknown> = {},
): Card {
  return parseCard({
    id,
    name,
    set: { code: 'TST', collectorNumber: 1 },
    rarity: 'common',
    kind: 'creature',
    colors,
    manaCost: manaCostOf(colors, generic),
    power,
    toughness,
    supertypes: [],
    subtypes: ['Soldier'],
    keywords: [],
    effects: [],
    abilities: [],
    ...extra,
  } as never);
}

function makeInstantRemoval(id: string, name: string, color: Color, generic: number): Card {
  return parseCard({
    id,
    name,
    set: { code: 'TST', collectorNumber: 2 },
    rarity: 'common',
    kind: 'instant',
    colors: [color],
    manaCost: manaCostOf([color], generic),
    supertypes: [],
    subtypes: [],
    effects: [{ kind: 'destroyPermanent', target: { kind: 'targetCreature' } }],
    abilities: [],
  } as never);
}

function makeDrawSpell(id: string, name: string, color: Color, generic: number): Card {
  return parseCard({
    id,
    name,
    set: { code: 'TST', collectorNumber: 3 },
    rarity: 'uncommon',
    kind: 'sorcery',
    colors: [color],
    manaCost: manaCostOf([color], generic),
    supertypes: [],
    subtypes: [],
    effects: [
      { kind: 'scry', count: 2 },
      { kind: 'drawCards', count: 2, target: { kind: 'noTarget' } },
    ],
    abilities: [],
  } as never);
}

function buildSyntheticLimitedPool(prefix: string): readonly Card[] {
  const colors: readonly Color[] = ['W', 'U', 'B', 'R', 'G'];
  const cards: Card[] = [];
  let idx = 1;
  for (const color of colors) {
    cards.push(makeCreature(`${prefix}-${String(idx++)}`, `${prefix}-drop1-${color}`, [color], 0, 2, 1));
    cards.push(makeCreature(`${prefix}-${String(idx++)}`, `${prefix}-drop2-${color}`, [color], 1, 2, 2));
    cards.push(
      makeCreature(`${prefix}-${String(idx++)}`, `${prefix}-flyer-${color}`, [color], 2, 2, 2, {
        keywords: ['flying'],
      }),
    );
    cards.push(makeCreature(`${prefix}-${String(idx++)}`, `${prefix}-body4-${color}`, [color], 3, 4, 3));
    cards.push(makeCreature(`${prefix}-${String(idx++)}`, `${prefix}-fatty5-${color}`, [color], 4, 5, 5));
    cards.push(makeInstantRemoval(`${prefix}-${String(idx++)}`, `${prefix}-kill-${color}`, color, 2));
    cards.push(makeDrawSpell(`${prefix}-${String(idx++)}`, `${prefix}-draw-${color}`, color, 2));
  }
  return [...cards, ...setBasics(cards)];
}

function buildSyntheticTruth(
  cards: readonly Card[],
  mode: 'aligned' | 'inverted',
): ReadonlyMap<string, GroundTruthCardMetric> {
  const map = new Map<string, GroundTruthCardMetric>();
  for (const card of cards) {
    if (card.kind === 'land') continue;
    const isRemoval = card.kind === 'instant';
    const isFlier = card.kind === 'creature' && card.keywords.includes('flying');
    const isDraw = card.kind === 'sorcery';
    let base = isRemoval
      ? 4.1
      : isFlier
        ? 3.8
        : isDraw
          ? 3.5
          : card.kind === 'creature'
            ? 2.4 + card.power * 0.2
            : 2.0;
    if (mode === 'inverted') base = 5.5 - base;
    map.set(normalizeCardNameKey(card.name), {
      cardName: card.name,
      source: 'community',
      targetValue: base,
    });
  }
  return map;
}

function buildSyntheticConstructedPool(): readonly Card[] {
  const cards: Card[] = [
    // Equipment tutor + Equipment payoffs
    makeCreature('syn-1', 'forge-tutor-1', ['W'], 1, 1, 2, {
      subtypes: ['Kor', 'Artificer'],
      abilities: [
        {
          kind: 'triggered',
          condition: 'selfEnters',
          optional: true,
          printedSourceReference: 'thisCreature',
          effects: [
            {
              kind: 'searchLibrary',
              filter: { subtypes: ['Equipment'] },
              destination: 'hand',
              reveal: true,
            },
          ],
        },
        {
          kind: 'activated',
          cost: { mana: manaCostOf(['W'], 1), tapSelf: true, sacrificeSelf: false },
          printedSourceReference: 'thisCreature',
          effects: [
            {
              kind: 'activatedCardZoneAction',
              mode: 'putCardFromHandOntoBattlefield',
              cardFilter: { subtypes: ['Equipment'] },
            },
          ],
        },
      ],
    }),
    parseCard({
      id: 'syn-2',
      name: 'test-sword-1',
      set: { code: 'TST', collectorNumber: 10 },
      rarity: 'mythic',
      kind: 'artifact',
      colors: [],
      manaCost: manaCostOf([], 3),
      supertypes: [],
      subtypes: ['Equipment'],
      effects: [],
      abilities: [
        {
          kind: 'activated',
          cost: { mana: manaCostOf([], 2), tapSelf: false, sacrificeSelf: false },
          effects: [],
          attach: {
            modifications: [{ kind: 'statBonus', power: 2, toughness: 2 }],
          },
        },
      ],
    } as never),
    parseCard({
      id: 'syn-3',
      name: 'test-blade-2',
      set: { code: 'TST', collectorNumber: 11 },
      rarity: 'mythic',
      kind: 'artifact',
      colors: [],
      manaCost: manaCostOf([], 2),
      supertypes: [],
      subtypes: ['Equipment'],
      effects: [],
      abilities: [
        {
          kind: 'activated',
          cost: { mana: manaCostOf([], 2), tapSelf: false, sacrificeSelf: false },
          effects: [],
          attach: {
            modifications: [{ kind: 'statBonus', power: 1, toughness: 1 }],
          },
        },
      ],
    } as never),
    // Untap + Copy-self combo
    parseCard({
      id: 'syn-4',
      name: 'copy-aura-1',
      set: { code: 'TST', collectorNumber: 12 },
      rarity: 'rare',
      kind: 'enchantment',
      colors: ['R'],
      manaCost: { generic: 2, W: 0, U: 0, B: 0, R: 2, G: 0, hasX: false },
      supertypes: [],
      subtypes: ['Aura'],
      effects: [],
      abilities: [],
      aura: {
        enchant: 'creature',
        modifications: [
          {
            kind: 'grantActivatedAbility',
            ability: {
              kind: 'activated',
              cost: { mana: manaCostOf([], 0), tapSelf: true, sacrificeSelf: false },
              effects: [{ kind: 'createTokenCopyOfSelf', grantHaste: true, exileAtNextEndStep: true }],
            },
          },
        ],
      },
    } as never),
    makeCreature('syn-5', 'untap-cleric-1', ['U'], 2, 1, 4, {
      subtypes: ['Cleric'],
      keywordAbilities: [{ kind: 'flash' }],
      abilities: [
        {
          kind: 'triggered',
          condition: 'selfEnters',
          printedSourceReference: 'thisCreature',
          effects: [{ kind: 'untapPermanent', target: { kind: 'targetPermanentYouControl' } }],
        },
      ],
    }),
    // Self-tutor flyer
    makeCreature('syn-6', 'squad-bird-1', ['W'], 1, 1, 1, {
      subtypes: ['Bird'],
      keywords: ['flying'],
      abilities: [
        {
          kind: 'triggered',
          condition: 'selfEnters',
          optional: true,
          printedSourceReference: 'thisCreature',
          effects: [
            {
              kind: 'searchLibrary',
              filter: { names: ['squad-bird-1'] },
              destination: 'hand',
              count: 3,
              reveal: true,
              upTo: true,
            },
          ],
        },
      ],
    }),
    // Cantrip + Counter + Planeswalker control
    parseCard({
      id: 'syn-7',
      name: 'scry-draw-1',
      set: { code: 'TST', collectorNumber: 15 },
      rarity: 'common',
      kind: 'sorcery',
      colors: ['U'],
      manaCost: manaCostOf(['U'], 0),
      supertypes: [],
      subtypes: [],
      effects: [
        { kind: 'scry', count: 2 },
        { kind: 'drawCards', count: 1, target: { kind: 'noTarget' } },
      ],
      abilities: [],
    } as never),
    parseCard({
      id: 'syn-7b',
      name: 'scry-draw-2',
      set: { code: 'TST', collectorNumber: 18 },
      rarity: 'common',
      kind: 'instant',
      colors: ['U'],
      manaCost: manaCostOf(['U'], 1),
      supertypes: [],
      subtypes: [],
      effects: [{ kind: 'drawCards', count: 1, target: { kind: 'noTarget' } }],
      abilities: [],
    } as never),
    parseCard({
      id: 'syn-8',
      name: 'counter-spell-1',
      set: { code: 'TST', collectorNumber: 16 },
      rarity: 'common',
      kind: 'instant',
      colors: ['U'],
      manaCost: manaCostOf(['U'], 1),
      supertypes: [],
      subtypes: [],
      effects: [{ kind: 'counterSpell' }],
      abilities: [],
    } as never),
    parseCard({
      id: 'syn-9',
      name: 'mind-walker-1',
      set: { code: 'TST', collectorNumber: 17 },
      rarity: 'mythic',
      kind: 'planeswalker',
      colors: ['U'],
      manaCost: { generic: 2, W: 0, U: 2, B: 0, R: 0, G: 0, hasX: false },
      startingLoyalty: 3,
      supertypes: ['legendary'],
      subtypes: ['TestWalker'],
      effects: [],
      abilities: [
        {
          kind: 'activated',
          cost: { mana: manaCostOf([], 0), tapSelf: false, sacrificeSelf: false },
          loyaltyCost: 0,
          effects: [{ kind: 'drawCards', count: 1, target: { kind: 'noTarget' } }],
        },
      ],
    } as never),
    // Aggro + Burn
    makeCreature('syn-10', 'haste-goblin-1', ['R'], 0, 1, 1, { keywords: ['haste'] }),
    makeCreature('syn-11', 'aggro-bear-1', ['R'], 1, 2, 2),
    makeCreature('syn-12', 'aggro-pike-1', ['R'], 1, 3, 1),
    makeCreature('syn-13', 'aggro-hound-1', ['R'], 0, 2, 1),
    parseCard({
      id: 'syn-14',
      name: 'bolt-burn-1',
      set: { code: 'TST', collectorNumber: 22 },
      rarity: 'common',
      kind: 'instant',
      colors: ['R'],
      manaCost: manaCostOf(['R'], 0),
      supertypes: [],
      subtypes: [],
      effects: [{ kind: 'dealDamage', amount: 3, target: { kind: 'anyTarget' } }],
      abilities: [],
    } as never),
    parseCard({
      id: 'syn-15',
      name: 'arc-burn-2',
      set: { code: 'TST', collectorNumber: 23 },
      rarity: 'common',
      kind: 'sorcery',
      colors: ['R'],
      manaCost: manaCostOf(['R'], 1),
      supertypes: [],
      subtypes: [],
      effects: [{ kind: 'dealDamage', amount: 3, target: { kind: 'targetCreature' } }],
      abilities: [],
    } as never),
  ];

  // Add filler playables across W/U/R/B/G so every color identity has legal 36-spell decks.
  for (const color of ['W', 'U', 'B', 'R', 'G'] as const) {
    const low = color.toLowerCase();
    for (let i = 1; i <= 8; i += 1) {
      cards.push(
        makeCreature(
          `fill-${low}-${String(i)}`,
          `fill-unit-${low}-${String(i)}`,
          [color],
          i % 4,
          2 + (i % 3),
          2 + (i % 2),
        ),
      );
    }
    cards.push(makeInstantRemoval(`fill-kill-${low}`, `fill-kill-${low}`, color, 2));
  }
  return cards;
}

describe('predictive-card-power math and rationales', () => {
  it('computes tie-aware average ranks, Spearman rho, and top-K recall accurately', () => {
    expect(averageRanks([10, 20, 20, 40])).toEqual([1, 2.5, 2.5, 4]);
    expect(spearmanRankCorrelation([1, 2, 3, 4, 5], [10, 20, 30, 40, 50])).toBeCloseTo(1, 6);
    expect(spearmanRankCorrelation([1, 2, 3, 4, 5], [50, 40, 30, 20, 10])).toBeCloseTo(-1, 6);
    expect(spearmanRankCorrelation([1, 1, 1], [1, 2, 3])).toBeNull();
    expect(topKRecall(['a', 'b', 'c', 'd'], ['b', 'd', 'a', 'c'], 2)).toBeCloseTo(0.5, 6);
    expect(topKRecall(['a', 'b', 'c', 'd'], ['b', 'a', 'c', 'd'], 2)).toBeCloseTo(1, 6);
  });

  it('extracts structured per-card rationales with all required axes', () => {
    const flier = makeCreature('r-1', 'sky-knight-1', ['W'], 2, 2, 3, {
      keywords: ['flying', 'vigilance'],
      abilities: [
        {
          kind: 'triggered',
          condition: 'selfEnters',
          effects: [{ kind: 'drawCards', count: 1, target: { kind: 'noTarget' } }],
        },
      ],
    });
    const rationale = extractCardPowerRationale(
      flier,
      {
        cardName: flier.name,
        gamesInDeck: 20,
        gamesInHand: 12,
        gihWins: 8,
        gihWinRate: 8 / 12,
        shrunkGihWinRate: 0.6,
        gamesNotDrawn: 8,
        gndWins: 4,
        gndWinRate: 0.5,
        iwd: 8 / 12 - 0.5,
      },
      0.5,
    );

    expect(rationale.curveRole).toBe('curve-core');
    expect(rationale.statEfficiency.power).toBe(2);
    expect(rationale.statEfficiency.toughness).toBe(3);
    expect(rationale.evasion.keywords).toEqual(['flying', 'vigilance']);
    expect(rationale.cardAdvantage.signals).toContain('draw:1');
    expect(rationale.simMetrics.gamesInHand).toBe(12);
    expect(rationale.simMetrics.iwd).toBeCloseTo(8 / 12 - 0.5, 4);
    expect(rationale.explanation).toContain('sky-knight-1');
    expect(rationale.explanation).toContain('flying');
  });

  it('computes GIH WR and IWD from SimGameLogs', () => {
    const logs = [
      fakeLog({
        index: 0,
        playerTurns: 10,
        winner: 0,
        cards: {
          'test-card-a': cardStats({ deck: 1, opening_hand: 1, drawn: 0 }),
          'test-card-b': cardStats({ deck: 1, opening_hand: 0, drawn: 0 }),
        },
      }),
      fakeLog({
        index: 1,
        playerTurns: 10,
        winner: 1,
        cards: {
          'test-card-a': cardStats({ deck: 1, opening_hand: 0, drawn: 0 }),
          'test-card-b': cardStats({ deck: 1, opening_hand: 0, drawn: 1 }),
        },
      }),
    ];
    const summary = summarizeCardSimPerformance(logs, 4);
    const a = summary.cards.get('test-card-a');
    const b = summary.cards.get('test-card-b');
    expect(a?.gihWinRate).toBe(1);
    expect(a?.gndWinRate).toBe(0);
    expect(a?.iwd).toBe(1);
    expect(b?.gihWinRate).toBe(0);
    expect(b?.gndWinRate).toBe(1);
    expect(b?.iwd).toBe(-1);
  });
});

describe('Loop A benchmark determinism and zero-leakage split', () => {
  it('is deterministic across repeated runs and never leaks holdout labels into fitted weights', () => {
    const trainPool = buildSyntheticLimitedPool('trn');
    const holdoutPool = buildSyntheticLimitedPool('hld');

    const setsAligned: LimitedBenchmarkSet[] = [
      {
        setCode: 'TRN',
        split: 'train',
        groundTruthSource: 'community',
        cards: trainPool,
        groundTruth: buildSyntheticTruth(trainPool, 'aligned'),
      },
      {
        setCode: 'HLD',
        split: 'holdout',
        groundTruthSource: '17lands',
        cards: holdoutPool,
        groundTruth: buildSyntheticTruth(holdoutPool, 'aligned'),
      },
    ];

    const setsInvertedHoldout: LimitedBenchmarkSet[] = [
      setsAligned[0]!,
      {
        ...setsAligned[1]!,
        groundTruth: buildSyntheticTruth(holdoutPool, 'inverted'),
      },
    ];

    const run1 = runLimitedCalibrationBenchmark(setsAligned, {
      selfPlay: { seed: 'det-seed', poolRounds: 2, gamesPerOrderedMatchup: 1, maximumTurns: 16 },
      topK: 5,
    });
    const run2 = runLimitedCalibrationBenchmark(setsAligned, {
      selfPlay: { seed: 'det-seed', poolRounds: 2, gamesPerOrderedMatchup: 1, maximumTurns: 16 },
      topK: 5,
    });
    const runInverted = runLimitedCalibrationBenchmark(setsInvertedHoldout, {
      selfPlay: { seed: 'det-seed', poolRounds: 2, gamesPerOrderedMatchup: 1, maximumTurns: 16 },
      topK: 5,
    });

    expect(run1).toEqual(run2);
    // Strict zero-leakage: inverting holdout labels cannot alter fitted model weights.
    expect(run1.model).toEqual(runInverted.model);
    const holdoutReport = run1.setReports.find((r) => r.setCode === 'HLD');
    expect(holdoutReport?.topDisagreements.length).toBeGreaterThan(0);
    expect(holdoutReport?.metrics.length).toBe(4);
  });
});

describe('Loop B blind AST discovery and post-hoc comparison', () => {
  it('discovers AST synergy packages purely from AST nodes regardless of card names', () => {
    const pool = buildSyntheticConstructedPool();
    const renamed = pool.map((card, idx) =>
      card.name === 'squad-bird-1' ? card : ({ ...card, name: `anon-card-${String(idx)}` } as Card),
    );

    const pkgsOriginal = discoverAstSynergyPackages(pool);
    const pkgsRenamed = discoverAstSynergyPackages(renamed);

    expect(pkgsOriginal.map((p) => p.kind)).toEqual(pkgsRenamed.map((p) => p.kind));
    expect(pkgsOriginal.map((p) => p.kind)).toContain('equipment-engine');
    expect(pkgsOriginal.map((p) => p.kind)).toContain('untap-copy-combo');
    expect(pkgsOriginal.map((p) => p.kind)).toContain('spell-control-engine');
    expect(pkgsOriginal.map((p) => p.kind)).toContain('aggro-burn-reach');
    expect(pkgsOriginal.map((p) => p.kind)).toContain('self-tutor-swarm');
  });

  it(
    'evolves deterministic legal 60-card decks and produces post-hoc comparison metrics',
    { timeout: 20_000 },
    () => {
      const pool = buildSyntheticConstructedPool();
      const res1 = discoverBlindMetagame({
        cards: pool,
        seed: 'blind-smoke-v1',
        config: { populationSize: 4, generations: 2, gamesPerMatchup: 1, maximumTurns: 16, frozenTopK: 3 },
      });
      const res2 = discoverBlindMetagame({
        cards: pool,
        seed: 'blind-smoke-v1',
        config: { populationSize: 4, generations: 2, gamesPerMatchup: 1, maximumTurns: 16, frozenTopK: 3 },
      });

      expect(res1.frozenDecks.map((d) => ({ id: d.id, wr: d.selfPlayWinRate }))).toEqual(
        res2.frozenDecks.map((d) => ({ id: d.id, wr: d.selfPlayWinRate })),
      );
      for (const frozen of res1.frozenDecks) {
        expect(frozen.deck.cards.length).toBe(60);
        expect(copyExcesses(frozen.deck.cards, 4)).toEqual([]);
      }
      expect(res1.gameRows.length).toBeGreaterThan(0);
      expect(res1.outcomeCounts.gamesAttempted).toBe(res1.gameRows.length);

      const hist: HistoricalReferenceDeck[] = [
        {
          id: 'hist-1',
          name: 'synthetic-reference-1',
          archetype: 'synthetic-equip-control',
          colors: ['W', 'U'],
          cards: res1.frozenDecks[0]!.deck.cards,
        },
      ];
      const postHoc = compareAgainstHistoricalDecks(res1, hist, {
        seed: 'post-hoc-smoke',
        gamesPerMatchup: 2,
        maxHistoricalOpponents: 1,
      });
      expect(postHoc.packageRecall).toBeGreaterThanOrEqual(0.5);
      expect(postHoc.packageRecall).toBeLessThanOrEqual(1);
      expect(postHoc.headToHeadMatchups.length).toBeGreaterThan(0);
      expect(postHoc.gameRows.length).toBeGreaterThan(0);
      expect(postHoc.outcomeCounts.gamesAttempted).toBe(postHoc.gameRows.length);
      expect(postHoc.weaknesses.length).toBeGreaterThan(0);
    },
  );
});
