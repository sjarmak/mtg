/**
 * The native draft bot sees typed DSL cards and its own prior picks. These
 * tests use cards invented here so passing them cannot depend on knowledge of
 * a named set or on a profile table maintained beside one.
 */
import { describe, expect, it } from 'vitest';
import { DEFAULT_SCORE_WEIGHTS, evaluateCard } from '@mtg/deckbuild';
import type { Card, CardInput } from '@mtg/dsl';
import { parseCard } from '@mtg/dsl';
import {
  DEFAULT_NATIVE_DRAFT_BOT_POLICY,
  DRAFTMANCER_SIMPLE_BOT_POLICY,
  NATIVE_DECK_CONDITIONED_BOT_POLICY,
  nativeDraftPick,
  nativeDraftScores,
} from '../src/native-draft-bot';
import type { EvaluatorRating } from '../src/rating';
import { createRng } from '../src/rng';

let collectorNumber = 0;

function card(input: Partial<CardInput> & { readonly id: string }): Card {
  collectorNumber += 1;
  return parseCard({
    name: input.id,
    rarity: 'common',
    set: { code: 'HLD', collectorNumber },
    ...input,
  } as CardInput);
}

function creature(
  id: string,
  manaValue: number,
  color: 'W' | 'U' | 'B' | 'R' | 'G',
  subtype = 'Scout',
): Card {
  return card({
    id,
    kind: 'creature',
    manaCost: { generic: Math.max(0, manaValue - 1), [color]: 1 },
    colors: [color],
    subtypes: [subtype],
    power: Math.max(1, Math.floor(manaValue / 2)),
    toughness: Math.max(1, Math.ceil(manaValue / 2)),
  });
}

function rating(subject: Card, value = 2.5): EvaluatorRating {
  return { card: subject, score: value, rating: value, source: 'evaluator' };
}

describe('the native draft policy identity', () => {
  it('defaults to the versioned deck-conditioned policy and names the static export separately', () => {
    expect(DEFAULT_NATIVE_DRAFT_BOT_POLICY).toBe(NATIVE_DECK_CONDITIONED_BOT_POLICY);
    expect(NATIVE_DECK_CONDITIONED_BOT_POLICY).not.toBe(DRAFTMANCER_SIMPLE_BOT_POLICY);
  });
});

describe('a native pick over held-out generated cards', () => {
  it('uses the observed pool to prefer a missing curve role in its established colors', () => {
    const cheap = creature('held-out-cheap', 2, 'W');
    const expensive = creature('held-out-expensive', 6, 'W');
    const pool = Array.from({ length: 8 }, (_, index) => creature(`held-out-top-${String(index)}`, 6, 'W'));
    const scores = nativeDraftScores([rating(cheap), rating(expensive)], pool);

    expect(scores[0]).toBeGreaterThan(scores[1] ?? Number.POSITIVE_INFINITY);
    expect(nativeDraftPick([rating(cheap), rating(expensive)], pool, createRng('held-out/curve'))[0]).toBe(0);
  });

  it('lets typed enablers increase a payoff without a set-specific tag table', () => {
    const payoff = card({
      id: 'held-out-soldier-payoff',
      kind: 'creature',
      manaCost: { generic: 2, W: 1 },
      colors: ['W'],
      subtypes: ['Noble'],
      power: 2,
      toughness: 2,
      abilities: [
        {
          kind: 'static',
          scope: 'otherCreaturesYouControl',
          subtype: 'Soldier',
          modification: { kind: 'statBonus', power: 2, toughness: 2 },
        },
      ],
    });
    const plain = creature('held-out-plain', 3, 'W', 'Noble');
    const soldiers = Array.from({ length: 8 }, (_, index) =>
      creature(`held-out-soldier-${String(index)}`, 2, 'W', 'Soldier'),
    );
    const barren = nativeDraftScores([rating(payoff), rating(plain)], []);
    const enabled = nativeDraftScores([rating(payoff), rating(plain)], soldiers);

    expect(enabled[0]! - enabled[1]!).toBeGreaterThan(barren[0]! - barren[1]!);
    expect(nativeDraftPick([rating(payoff), rating(plain)], soldiers, createRng('held-out/synergy'))[0]).toBe(
      0,
    );
  });

  it('is deterministic for one policy, pool, pack, and seed', () => {
    const pack = [rating(creature('held-out-a', 2, 'U')), rating(creature('held-out-b', 2, 'U'))];
    const first = nativeDraftPick(pack, [], createRng('held-out/tie'));
    const second = nativeDraftPick(pack, [], createRng('held-out/tie'));
    expect(first).toEqual(second);
  });

  it('projects fixing lands, noncreature interaction, and prepared evaluations through the same model', () => {
    const fixing = card({
      id: 'held-out-fixing',
      kind: 'land',
      colors: [],
      producesMana: ['W', 'U', 'C'],
    });
    const removal = card({
      id: 'held-out-removal',
      kind: 'artifact',
      manaCost: { generic: 2 },
      colors: [],
      abilities: [
        {
          kind: 'activated',
          cost: { mana: { generic: 2 }, tapSelf: true, sacrificeSelf: false },
          effects: [{ kind: 'destroyPermanent', target: { kind: 'targetCreature' } }],
        },
      ],
    });
    const candidate = creature('held-out-candidate', 3, 'W');
    const ratings = new Map([
      [fixing.id, rating(fixing, 8)],
      [removal.id, rating(removal, -2)],
    ]);
    const contextFree = new Map([
      [fixing.id, evaluateCard(fixing, DEFAULT_SCORE_WEIGHTS)],
      [removal.id, evaluateCard(removal, DEFAULT_SCORE_WEIGHTS)],
    ]);

    const scores = nativeDraftScores([rating(candidate)], [fixing, removal], {
      ratings,
      contextFree,
      weights: DEFAULT_SCORE_WEIGHTS,
    });

    expect(scores).toHaveLength(1);
    expect(scores[0]).toBeTypeOf('number');
    expect(Number.isFinite(scores[0])).toBe(true);
  });

  it('refuses an empty visible pack', () => {
    expect(() => nativeDraftScores([], [])).toThrow('cannot score an empty pack');
  });

  it('takes an off-color high-MV bomb over mediocre on-color filler in P1P2-P1P5', () => {
    const blackPick1 = creature('p1p1-black', 3, 'B');
    const greenPick2 = creature('p1p2-green', 2, 'G');
    const blackPick3 = creature('p1p3-black', 4, 'B');
    const hellkite = card({
      id: 'off-color-hellkite',
      kind: 'creature',
      manaCost: { generic: 6, R: 2 },
      colors: ['R'],
      keywords: ['flying'],
      power: 6,
      toughness: 6,
    });
    const onColorFiller = creature('on-color-filler', 2, 'B');

    const p1p2Pack = [rating(onColorFiller, 2.3), rating(hellkite, 4.65)];
    expect(nativeDraftPick(p1p2Pack, [blackPick1], createRng('held-out/p1p2-bomb'))[0]).toBe(1);

    const p1p4Pack = [rating(onColorFiller, 2.7), rating(hellkite, 4.65)];
    expect(
      nativeDraftPick(p1p4Pack, [blackPick1, greenPick2, blackPick3], createRng('held-out/p1p4-bomb'))[0],
    ).toBe(1);

    const comparableOffColor = creature('comparable-off-color', 2, 'R');
    const stayOnColorPack = [rating(onColorFiller, 2.7), rating(comparableOffColor, 2.8)];
    expect(
      nativeDraftPick(
        stayOnColorPack,
        [blackPick1, greenPick2, blackPick3],
        createRng('held-out/p1p4-stay-on-color'),
      )[0],
    ).toBe(0);

    const pack3Pool = Array.from({ length: 20 }, (_, index) =>
      creature(`pack3-${String(index)}`, 3, index % 2 === 0 ? 'B' : 'G'),
    );
    const pack3Ratings = new Map(pack3Pool.map((pickedCard) => [pickedCard.id, rating(pickedCard, 2.5)]));
    expect(
      nativeDraftPick(p1p4Pack, pack3Pool, createRng('held-out/pack3-commit'), {
        ratings: pack3Ratings,
      })[0],
    ).toBe(0);
  });

  it('applies calibrated contextual deltas rather than raw evaluateCard score differences', () => {
    const soldierLord = card({
      id: 'calibrated-soldier-lord',
      kind: 'creature',
      manaCost: { generic: 2, W: 1 },
      colors: ['W'],
      subtypes: ['Noble'],
      power: 2,
      toughness: 2,
      abilities: [
        {
          kind: 'static',
          scope: 'otherCreaturesYouControl',
          subtype: 'Soldier',
          modification: { kind: 'statBonus', power: 2, toughness: 2 },
        },
      ],
    });
    const soldiers = Array.from({ length: 10 }, (_, index) =>
      creature(`cal-soldier-${String(index)}`, 2, 'W', 'Soldier'),
    );
    const mismatchedRawScore: EvaluatorRating = {
      card: soldierLord,
      score: -50,
      rating: 3.0,
      source: 'evaluator',
    };
    const accurateRawScore: EvaluatorRating = {
      card: soldierLord,
      score: evaluateCard(soldierLord, DEFAULT_SCORE_WEIGHTS).score,
      rating: 3.0,
      source: 'evaluator',
    };

    const [withMismatchedRaw] = nativeDraftScores([mismatchedRawScore], soldiers);
    const [withAccurateRaw] = nativeDraftScores([accurateRawScore], soldiers);
    expect(withMismatchedRaw).toBeCloseTo(withAccurateRaw!, 10);
  });

  it('stabilizes Pack 2-3 color commitment against late pivots while keeping Pack 1 open', () => {
    // 16-card pool slightly favoring WU (8 W, 5 U, 3 B) so a Pack 2-3 black card would otherwise
    // threaten a UB/WB pivot without switching friction.
    const pool = [
      ...Array.from({ length: 8 }, (_, index) => creature(`stab-w-${String(index)}`, 3, 'W')),
      ...Array.from({ length: 5 }, (_, index) => creature(`stab-u-${String(index)}`, 3, 'U')),
      ...Array.from({ length: 3 }, (_, index) => creature(`stab-b-${String(index)}`, 3, 'B')),
    ];
    const poolRatings = new Map(pool.map((pickedCard) => [pickedCard.id, rating(pickedCard, 2.6)]));
    const onColorU = creature('stab-on-color-u', 3, 'U');
    const offColorB = creature('stab-off-color-b', 3, 'B');
    const pack = [rating(onColorU, 2.6), rating(offColorB, 3.0)];

    expect(
      nativeDraftPick(pack, pool, createRng('held-out/p2-stabilizer'), { ratings: poolRatings })[0],
    ).toBe(0);
  });
});
