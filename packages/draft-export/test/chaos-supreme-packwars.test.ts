import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import type { PackCollation } from '@mtg/deckbuild';
import type { Card } from '@mtg/dsl';
import { BASIC_LAND_TYPES, parseCard } from '@mtg/dsl';
import {
  buildPackWarsDeck,
  combineChaosCards,
  DraftError,
  pickRandomChaosPacks,
  runHumanChaosDraft,
  runHumanSupremeDraft,
  runSupremeDraftBot,
  SUPREME_DRAFT_PACKS,
  SUPREME_DRAFT_PICKS_PER_PACK,
  SUPREME_DRAFT_TOTAL_PICKS,
} from '../src/index';

const SET_FIXTURE = join(
  dirname(fileURLToPath(import.meta.url)),
  '..',
  '..',
  'setgen',
  'fixtures',
  'sets',
  'tideglass-reach.set.json',
);

const BASE_SET: readonly Card[] = (
  JSON.parse(readFileSync(SET_FIXTURE, 'utf8')) as { readonly cards: readonly unknown[] }
).cards.map((card) => parseCard(card));

function cloneSetWithCode(code: string, prefix: string): readonly Card[] {
  return BASE_SET.map((card) => ({
    ...card,
    id: `${prefix}-${card.id}`,
    name: `${code} ${card.name}`,
    set: { ...card.set, code },
  }));
}

function makeSimpleCollation(cards: readonly Card[], packSize: number): PackCollation {
  const weights: Record<string, number> = {};
  for (const card of cards.slice(0, Math.max(packSize + 6, 20))) {
    weights[card.id] = 1;
  }
  return {
    sheets: [{ name: 'main', balanceColors: false, weights }],
    boosters: [{ weight: 1, contents: { main: packSize } }],
  };
}

describe('Chaos Draft engine', () => {
  const setAlpha = cloneSetWithCode('ALP', 'alpha');
  const setBeta = cloneSetWithCode('BET', 'beta');
  const setGamma = cloneSetWithCode('GAM', 'gamma');

  it('opens each round from its selected set and authentic PackCollation', () => {
    const packSets = [
      { id: 'alpha', name: 'Alpha', cards: setAlpha, collation: makeSimpleCollation(setAlpha, 4) },
      { id: 'beta', name: 'Beta', cards: setBeta, collation: makeSimpleCollation(setBeta, 5) },
      { id: 'gamma', name: 'Gamma', cards: setGamma, collation: makeSimpleCollation(setGamma, 4) },
    ] as const;

    const picks: string[] = [];
    let round1Seen = 0;
    let round2Seen = 0;
    let round3Seen = 0;

    for (let step = 0; step < 30; step += 1) {
      const progress = runHumanChaosDraft(packSets, { seed: 'chaos-unit/v1', picks });
      if (progress.result !== null) {
        expect(progress.nextPick).toBeNull();
        expect(progress.rounds).toBe(3);
        expect(progress.seats[0]?.picks).toHaveLength(13);
        break;
      }
      const next = progress.nextPick;
      expect(next).not.toBeNull();
      if (next === null) break;
      if (next.round === 1) {
        round1Seen += 1;
        expect(next.cards.every((card) => card.id.startsWith('alpha-'))).toBe(true);
      } else if (next.round === 2) {
        round2Seen += 1;
        expect(next.cards.every((card) => card.id.startsWith('beta-'))).toBe(true);
      } else if (next.round === 3) {
        round3Seen += 1;
        expect(next.cards.every((card) => card.id.startsWith('gamma-'))).toBe(true);
      }
      const chosen = next.cards[0];
      expect(chosen).toBeDefined();
      if (chosen !== undefined) picks.push(chosen.id);
    }

    expect(round1Seen).toBe(4);
    expect(round2Seen).toBe(5);
    expect(round3Seen).toBe(4);
    expect(combineChaosCards(packSets)).toHaveLength(setAlpha.length + setBeta.length + setGamma.length);
  });

  it('picks deterministic random Chaos pack lineups across 3+, 2, and 1 sets', () => {
    const many = ['xmp', 'm11', 'm13', 'rtr'];
    const first = pickRandomChaosPacks(many, 'chaos-rng/1', 3);
    const repeat = pickRandomChaosPacks(many, 'chaos-rng/1', 3);
    expect(first).toEqual(repeat);
    expect(new Set(first).size).toBe(3);

    const pair = pickRandomChaosPacks(['xmp', 'm11'], 'chaos-rng/2', 3);
    expect(pair).toHaveLength(3);
    expect(new Set(pair)).toEqual(new Set(['xmp', 'm11']));

    const single = pickRandomChaosPacks(['xmp'], 'chaos-rng/3', 3);
    expect(single).toEqual(['xmp', 'xmp', 'xmp']);

    expect(() => pickRandomChaosPacks([], 'chaos-rng/empty', 3)).toThrow(DraftError);
  });
});

describe('Supreme Draft engine (18 packs × 2 picks)', () => {
  it('runs a full solo 18×2 pick flow, discarding the rest of each pack with zero bot seats', () => {
    expect(SUPREME_DRAFT_PACKS).toBe(18);
    expect(SUPREME_DRAFT_PICKS_PER_PACK).toBe(2);
    expect(SUPREME_DRAFT_TOTAL_PICKS).toBe(36);

    const picks: string[] = [];
    let firstPackSize = 0;

    for (let step = 0; step < SUPREME_DRAFT_TOTAL_PICKS; step += 1) {
      const progress = runHumanSupremeDraft(BASE_SET, { seed: 'supreme-unit/v1', picks });
      expect(progress.complete).toBe(false);
      const next = progress.nextPick;
      expect(next).not.toBeNull();
      if (next === null) break;

      const expectedRound = Math.floor(step / 2) + 1;
      const expectedPick = (step % 2) + 1;
      expect(next.round).toBe(expectedRound);
      expect(next.pickNumber).toBe(expectedPick);
      expect(next.totalPacks).toBe(18);
      expect(next.picksPerPack).toBe(2);

      if (expectedPick === 1) {
        firstPackSize = next.cards.length;
      } else {
        // Second pick comes from the same fresh pack with 1 fewer card.
        expect(next.cards.length).toBe(firstPackSize - 1);
      }

      const chosen = next.cards[0];
      expect(chosen).toBeDefined();
      if (chosen !== undefined) picks.push(chosen.id);
    }

    const done = runHumanSupremeDraft(BASE_SET, { seed: 'supreme-unit/v1', picks });
    expect(done.complete).toBe(true);
    expect(done.nextPick).toBeNull();
    expect(done.pool).toHaveLength(36);
    expect(done.picked).toHaveLength(36);
    expect(done.picked[0]?.round).toBe(1);
    expect(done.picked[1]?.round).toBe(1);
    expect(done.picked[2]?.round).toBe(2);
    expect(done.picked[35]?.round).toBe(18);
    expect(done.picked[35]?.pickNumber).toBe(2);

    // Rejects extra picks or impossible card ids.
    expect(() => runHumanSupremeDraft(BASE_SET, { seed: 'supreme-unit/v1', picks: ['not-in-pack'] })).toThrow(
      DraftError,
    );
    expect(() =>
      runHumanSupremeDraft(BASE_SET, { seed: 'supreme-unit/v1', picks: [...picks, picks[0] ?? 'x'] }),
    ).toThrow(DraftError);
  });

  it('drafts a deterministic 36-card Supreme bot pool', () => {
    const first = runSupremeDraftBot(BASE_SET, { seed: 'supreme-bot/v1' });
    const repeat = runSupremeDraftBot(BASE_SET, { seed: 'supreme-bot/v1' });
    expect(first).toHaveLength(36);
    expect(first.map((card) => card.id)).toEqual(repeat.map((card) => card.id));
  });
});

describe('Pack Wars (Mini-Master) 30-card deck generation', () => {
  it('builds a deterministic 30-card deck (15 booster cards + 3 of each basic land)', () => {
    const built = buildPackWarsDeck(BASE_SET, { seed: 'packwars-unit/v1' });
    const repeat = buildPackWarsDeck(BASE_SET, { seed: 'packwars-unit/v1' });

    expect(built.booster).toHaveLength(15);
    expect(built.basics).toHaveLength(15);
    expect(built.deck).toHaveLength(30);
    expect(built.deck.map((card) => card.id)).toEqual(repeat.deck.map((card) => card.id));

    for (const landType of BASIC_LAND_TYPES) {
      const count = built.basics.filter(
        (card) => card.kind === 'land' && card.basicLandType === landType,
      ).length;
      expect(count).toBe(3);
    }
  });

  it('reuses PackCollation cleanly and keeps exact 30-card deck size', () => {
    const collation = makeSimpleCollation(BASE_SET, 15);
    const built = buildPackWarsDeck(BASE_SET, { seed: 'packwars-collated/v1', collation });
    expect(built.booster).toHaveLength(15);
    expect(built.basics).toHaveLength(15);
    expect(built.deck).toHaveLength(30);

    const strippedCollation = makeSimpleCollation(BASE_SET, 14);
    const toppedUp = buildPackWarsDeck(BASE_SET, {
      seed: 'packwars-collated-14/v1',
      collation: strippedCollation,
    });
    expect(toppedUp.booster).toHaveLength(15);
    expect(toppedUp.deck).toHaveLength(30);
  });
});
