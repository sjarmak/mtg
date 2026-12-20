/**
 * The rating scale: `evaluateCard`'s score -> Draftmancer's 0-5 `rating`.
 *
 * The scale is the whole of a custom-set bot's judgment — `SimpleBot` adds
 * nothing to `rating` but color affinity — so these tests pin both halves of
 * ADR-0003 as amended: a card's rating is a fixed, monotone calibration of its
 * own evaluation that no other card can move, and the band it sits in is a
 * stated multiple of the one constant Draftmancer contributes.
 */
import { describe, expect, it } from 'vitest';
import { DEFAULT_SCORE_WEIGHTS, evaluateCard } from '@mtg/deckbuild';
import { BASIC_LANDS, EXAMPLE_CARDS, EXAMPLE_SET, isLand, parseCard } from '@mtg/dsl';
import {
  RATING_CALIBRATION,
  communityPickOrderRating,
  evaluatorRating,
  playDataRating,
  RATING_MAX,
  RATING_MIN,
  RATING_RANGE_IN_COLOR_CARDS,
  rateCard,
  rateCards,
  ratingFeatures,
  ratingValueOf,
  resolveCardRating,
  seventeenLandsRating,
  SIMPLE_BOT_COLOR_BONUS,
} from '@mtg/draft-export';
import type { CardRating, EvaluatorRating, PlayDataRating } from '@mtg/draft-export';
import { pickPercentileOf } from '../src/absolute-rating';

describe('a rating carries its source', () => {
  it('rateCards produces evaluator-sourced ratings, never bare numbers', () => {
    for (const rated of rateCards(EXAMPLE_SET)) {
      expect(rated.source).toBe('evaluator');
      expect(typeof rated.score).toBe('number');
    }
  });

  it('evaluatorRating and playDataRating stamp their own source', () => {
    const [card] = EXAMPLE_SET;
    if (card === undefined) throw new Error('EXAMPLE_SET is empty');
    expect(evaluatorRating(card, 1.2, 3).source).toBe('evaluator');
    expect(playDataRating(card, 0.54, 3).source).toBe('play-data');
  });

  it('communityPickOrderRating stamps its source and carries Forge quality', () => {
    const rated = communityPickOrderRating('ktk-1-abzan-falconer', 4.2);
    expect(rated.source).toBe('community-pick-order');
    expect(rated.quality).toBe(4.2);
  });

  it('seventeenLandsRating stamps its own source, distinct from play-data', () => {
    const rated = seventeenLandsRating('ktk-1-abzan-falconer', 0.58, 4.1);
    expect(rated.source).toBe('seventeen-lands');
    expect(rated.source).not.toBe('play-data');
    expect(rated.mappedRating).toBe(4.1);
    expect(rated.winRate).toBe(0.58);
  });

  it('a function typed over CardRating cannot read a variant-specific field without narrowing', () => {
    // @ts-expect-error `score`, `winRate` and `quality` each live on exactly one
    // member of the union; the ADR-0005 claim that averaging two different
    // sources fails to typecheck rests on there being no field a caller can
    // read across `CardRating` without first narrowing on `source`.
    const readEvidence = (rating: CardRating): number => rating.score;
    expect(typeof readEvidence).toBe('function');
  });

  it('mtg-1j00i.6: averaging two CardRating sources fails to typecheck', () => {
    // @ts-expect-error `rating` is not a shared field either: only
    // `EvaluatorRating` carries it, while `PlayDataRating`,
    // `CommunityPickOrderRating` and `SeventeenLandsRating` hold their 0-5
    // value under `simRating`, `quality` and `mappedRating` instead —
    // precisely so this blend, which ADR-0005 forbids, cannot compile.
    const mean = (a: CardRating, b: CardRating): number => (a.rating + b.rating) / 2;
    expect(typeof mean).toBe('function');
  });

  it('mtg-tye7s: averaging an EvaluatorRating and a PlayDataRating still fails to typecheck', () => {
    // @ts-expect-error Both are rung 3 (ADR-0005), and narrowing to these two
    // concrete members — rather than the wider `CardRating` union the test
    // above covers — is exactly the gap `mtg-1j00i.6` left open: each still
    // declared its 0-5 number as a bare `rating: number`, so a function typed
    // over these two specific interfaces could average them without ever
    // checking `source`. `PlayDataRating` no longer shares that field name.
    const mean = (a: EvaluatorRating, b: PlayDataRating): number => (a.rating + b.rating) / 2;
    expect(typeof mean).toBe('function');
  });

  it('ratingValueOf reads the right field for every source, no blending possible', () => {
    const [card] = EXAMPLE_SET;
    if (card === undefined) throw new Error('EXAMPLE_SET is empty');
    expect(ratingValueOf(evaluatorRating(card, 1.2, 3))).toBe(3);
    expect(ratingValueOf(playDataRating(card, 0.54, 3.5))).toBe(3.5);
    expect(ratingValueOf(communityPickOrderRating('ktk-1-abzan-falconer', 4))).toBe(4);
    expect(ratingValueOf(seventeenLandsRating('ktk-1-abzan-falconer', 0.58, 4.1))).toBe(4.1);
  });
});

describe('resolveCardRating walks ADR-0005 section 2s ladder', () => {
  const [CARD] = EXAMPLE_SET;
  if (CARD === undefined) throw new Error('EXAMPLE_SET is empty');
  const evaluator = evaluatorRating(CARD, 1.2, 3);
  const communityPickOrder = communityPickOrderRating('ktk-1-abzan-falconer', 4);
  const simPlayData = playDataRating(CARD, 0.54, 3.5);
  const seventeenLands = seventeenLandsRating('ktk-1-abzan-falconer', 0.58, 4.1);

  it('falls through to the evaluator rung when nothing higher was supplied', () => {
    expect(resolveCardRating({ evaluator })).toBe(evaluator);
  });

  it('prefers a staged community pick order over the evaluator', () => {
    expect(resolveCardRating({ communityPickOrder, evaluator })).toBe(communityPickOrder);
  });

  it('prefers our own sim play data over the evaluator', () => {
    expect(resolveCardRating({ simPlayData, evaluator })).toBe(simPlayData);
  });

  it('prefers 17lands over our own sim play data, a community pick order, and the evaluator', () => {
    expect(resolveCardRating({ seventeenLands, simPlayData, communityPickOrder, evaluator })).toBe(
      seventeenLands,
    );
  });

  it('a sim-derived rating never outranks a Forge community pick order', () => {
    expect(resolveCardRating({ simPlayData, communityPickOrder })).toBe(communityPickOrder);
    expect(resolveCardRating({ simPlayData, communityPickOrder })).not.toBe(simPlayData);
  });

  it('falls through cleanly to undefined rather than throwing or inventing a zero', () => {
    expect(resolveCardRating({})).toBeUndefined();
    expect(
      resolveCardRating({
        seventeenLands: undefined,
        communityPickOrder: undefined,
        simPlayData: undefined,
        evaluator: undefined,
      }),
    ).toBeUndefined();
  });
});

describe('rateCards', () => {
  it('keeps every rating inside the documented 0-5 band', () => {
    for (const rated of rateCards(EXAMPLE_SET)) {
      expect(rated.rating).toBeGreaterThanOrEqual(RATING_MIN);
      expect(rated.rating).toBeLessThanOrEqual(RATING_MAX);
    }
  });

  // The defect the absolute scale exists to remove: under a min-max map the
  // best card of every set read 5.0, so a card's number was a fact about its
  // neighbors. Rating a card alone and inside its set must give one answer.
  it('rates a card the same alone as in its set, so the rest of the set cannot move it', () => {
    for (const rated of rateCards(EXAMPLE_SET)) {
      expect(rateCards([rated.card])[0]?.rating).toBe(rated.rating);
      expect(rateCard(rated.card).rating).toBe(rated.rating);
    }
  });

  it('no longer stretches the best card of a set to the top of the band', () => {
    const ratings = rateCards(EXAMPLE_SET)
      .filter((entry) => !isLand(entry.card))
      .map((rated) => rated.rating);
    expect(Math.max(...ratings)).toBeLessThan(RATING_MAX);
    expect(Math.min(...ratings)).toBeGreaterThan(RATING_MIN);
  });

  it('carries the evaluator score alongside the rating', () => {
    for (const rated of rateCards(EXAMPLE_CARDS)) {
      expect(rated.score).toBe(evaluateCard(rated.card, DEFAULT_SCORE_WEIGHTS).score);
    }
  });

  it('rates an empty set as nothing at all', () => {
    expect(rateCards([])).toEqual([]);
  });

  it('rates lands 0, because the evaluator scores them 0 and packs are drafted for spells', () => {
    const rated = rateCards(EXAMPLE_SET);
    for (const land of BASIC_LANDS) {
      expect(rated.find((entry) => entry.card.id === land.id)?.rating).toBe(RATING_MIN);
    }
    expect(rateCards(BASIC_LANDS).map((entry) => entry.rating)).toEqual(BASIC_LANDS.map(() => RATING_MIN));
  });

  it('scores nonbasic dual and utility lands above zero while keeping basic lands at the floor', () => {
    const dualLand = parseCard({
      id: 'slc-test-dual',
      name: 'Coastal Gate',
      rarity: 'common',
      set: { code: 'SLC', collectorNumber: 250 },
      kind: 'land',
      supertypes: [],
      subtypes: [],
      producesMana: ['W', 'U'],
      entryReplacement: { kind: 'entersTapped' },
      abilities: [],
    });
    const utilityLand = parseCard({
      id: 'slc-test-utility',
      name: 'Spirit Haunt',
      rarity: 'rare',
      set: { code: 'SLC', collectorNumber: 251 },
      kind: 'land',
      supertypes: [],
      subtypes: [],
      producesMana: ['C'],
      abilities: [
        {
          kind: 'activated',
          cost: { mana: { generic: 1, W: 1, U: 1 }, tapSelf: true, sacrificeSelf: false },
          effects: [
            {
              kind: 'createToken',
              count: 1,
              token: {
                name: 'Spirit',
                power: 1,
                toughness: 1,
                colors: ['W'],
                subtypes: ['Spirit'],
                keywords: ['flying'],
              },
            },
          ],
        },
      ],
    });
    expect(rateCard(dualLand).rating).toBeGreaterThan(1.5);
    expect(rateCard(utilityLand).rating).toBeGreaterThan(1.0);
  });
});

describe('the committed calibration', () => {
  const knots = RATING_CALIBRATION.knots;

  it('ascends in both columns, so the map is monotone and never reorders what the index separated', () => {
    for (const [at, knot] of knots.entries()) {
      const prior = knots[at - 1];
      if (prior === undefined) continue;
      expect(knot[0]).toBeGreaterThan(prior[0]);
      expect(knot[1]).toBeGreaterThan(prior[1]);
    }
  });

  it('is a percentile: every knot sits inside [0, 1], and the top sits below 1', () => {
    // The top knot is the mean pick percentile of the real cards the index
    // ranks highest. A bomb by real-Magic standards reads near it; nothing
    // reads 5.0, because the evaluator cannot be sure of any card.
    for (const [, percentile] of knots) {
      expect(percentile).toBeGreaterThanOrEqual(0);
      expect(percentile).toBeLessThan(1);
    }
  });

  it('holds its ends rather than extrapolating past the cards it was fitted on', () => {
    const first = knots[0];
    const last = knots[knots.length - 1];
    if (first === undefined || last === undefined) throw new Error('no knots');
    expect(pickPercentileOf(first[0] - 100)).toBe(first[1]);
    expect(pickPercentileOf(last[0] + 100)).toBe(last[1]);
    let prior = -Infinity;
    for (let index = first[0] - 1; index <= last[0] + 1; index += 0.01) {
      const percentile = pickPercentileOf(index);
      expect(percentile).toBeGreaterThanOrEqual(prior);
      prior = percentile;
    }
  });

  it('assigns every score component of a card to exactly one feature, so the features partition the score', () => {
    for (const card of EXAMPLE_SET) {
      const evaluation = evaluateCard(card, DEFAULT_SCORE_WEIGHTS);
      const features = ratingFeatures(evaluation, DEFAULT_SCORE_WEIGHTS);
      const unlogged = (value: number): number => Math.sign(value) * Math.expm1(Math.abs(value));
      const total = (['keywords', 'body', 'loyalty', 'cost', 'answer', 'text'] as const).reduce(
        (sum, feature) => sum + unlogged(features[feature]),
        0,
      );
      expect(total).toBeCloseTo(evaluation.score, 9);
    }
  });
});

describe('the scale against SimpleBot', () => {
  it('states the range in units of the one bonus SimpleBot adds', () => {
    expect(SIMPLE_BOT_COLOR_BONUS).toBe(0.35);
    expect(RATING_RANGE_IN_COLOR_CARDS).toBeCloseTo((RATING_MAX - RATING_MIN) / SIMPLE_BOT_COLOR_BONUS, 10);
    expect(RATING_RANGE_IN_COLOR_CARDS).toBeCloseTo(14.2857, 4);
  });

  it('needs 15 on-color cards in the pile before affinity can outrank the whole band', () => {
    // SimpleBot scores `rating + 0.35 x (already-picked cards in this color)`,
    // so the worst on-color card overtakes the best off-color one only once
    // the pile holds this many on-color cards.
    expect(Math.floor(RATING_RANGE_IN_COLOR_CARDS) + 1).toBe(15);
  });
});
