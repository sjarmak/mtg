// @vitest-environment jsdom
/**
 * Community Limited ratings staging, ADR-0005 precedence, DraftPack integration,
 * and draft bot `ratingOverrides`.
 */
import { createElement as h } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render } from '@testing-library/react';
import type { Card } from '@mtg/dsl';
import { BASIC_LANDS, EXAMPLE_CARDS } from '@mtg/dsl';
import * as draftExport from '@mtg/draft-export';
import { DRAFTMANCER_SIMPLE_BOT_POLICY, prepareDraft, runDraft } from '@mtg/draft-export';
import {
  communityRatingsForSet,
  findCommunityCardRating,
  stagedRatingByNameForSet,
} from '../../src/lab/community-ratings';
import { SEVENTEEN_LANDS_RATING_SOURCE } from '../../src/lab/seventeen-lands-ratings';
import {
  GENERATED_DRAFT_RATING_SOURCE,
  type DraftCardRating,
  useGeneratedRatingOf,
} from '../../src/routes/draft/DraftPack';

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

function probeRatingOf(cards: readonly Card[]): ((card: Card) => DraftCardRating) | undefined {
  let captured: ((card: Card) => DraftCardRating) | undefined;
  function Probe(): null {
    captured = useGeneratedRatingOf(cards);
    return null;
  }
  render(h(Probe));
  return captured;
}

const CALIBRATED_CUBECOBRA_SOURCE = 'Draftmancer / CubeCobra Elo (Limited-calibrated)';

describe('staged community Limited ratings', () => {
  it('stages Innistrad (ISD) community Elo ratings with sensible card ordering', () => {
    const isd = communityRatingsForSet('isd');
    expect(isd).toBeDefined();
    expect(isd?.source).toBe(CALIBRATED_CUBECOBRA_SOURCE);
    expect(isd?.sourceUrl).toContain('cubecobra-ratings.json');
    const gargoyle = findCommunityCardRating('ISD', 'Manor Gargoyle');
    const haunt = findCommunityCardRating('ISD', 'Moorland Haunt');
    const snapcaster = findCommunityCardRating('ISD', 'Snapcaster Mage');
    const olivia = findCommunityCardRating('ISD', 'Olivia Voldaren');
    const volley = findCommunityCardRating('ISD', 'Brimstone Volley');
    const stake = findCommunityCardRating('ISD', 'Wooden Stake');
    expect(gargoyle).toBeGreaterThanOrEqual(2.0);
    expect(haunt).toBeGreaterThan(1.0);
    expect(snapcaster).toBeGreaterThanOrEqual(4.0);
    expect(olivia).toBeGreaterThanOrEqual(4.0);
    expect(volley).toBeGreaterThan(stake!);
    expect(findCommunityCardRating('ISD', 'Stony Silence')).toBeLessThanOrEqual(1.0);
    expect(findCommunityCardRating('ISD', 'Nevermore')).toBeLessThanOrEqual(1.0);
  });

  it('calibrates M12 Limited ratings: Lucky Charms <= 1.0, Titans/bombs >= 4.0, Cube staples bounded', () => {
    const m12 = communityRatingsForSet('M12');
    expect(m12).toBeDefined();
    expect(m12?.source).toBe(CALIBRATED_CUBECOBRA_SOURCE);

    for (const unplayable of [
      "Kraken's Eye",
      "Angel's Feather",
      "Demon's Horn",
      "Dragon's Claw",
      "Wurm's Tooth",
      "Angel's Mercy",
      'Personal Sanctuary',
      'Sundial of the Infinite',
    ]) {
      const rating = findCommunityCardRating('M12', unplayable);
      expect(rating, unplayable).toBeDefined();
      expect(rating, unplayable).toBeGreaterThanOrEqual(0.5);
      expect(rating, unplayable).toBeLessThanOrEqual(1.0);
    }

    const manaLeak = findCommunityCardRating('M12', 'Mana Leak')!;
    const ponder = findCommunityCardRating('M12', 'Ponder')!;
    const birds = findCommunityCardRating('M12', 'Birds of Paradise')!;
    expect(manaLeak).toBeLessThanOrEqual(3.8);
    expect(ponder).toBeLessThanOrEqual(3.5);
    expect(birds).toBeLessThanOrEqual(3.8);

    for (const titan of ['Inferno Titan', 'Frost Titan', 'Grave Titan', 'Sun Titan', 'Primeval Titan']) {
      const rating = findCommunityCardRating('M12', titan);
      expect(rating, titan).toBeGreaterThanOrEqual(4.2);
      expect(rating, `${titan} > Mana Leak`).toBeGreaterThan(manaLeak);
    }

    for (const bomb of [
      'Jace, Memory Adept',
      'Gideon Jura',
      'Garruk, Primal Hunter',
      'Doom Blade',
      'Mind Control',
      'Overrun',
      'Fireball',
      'Oblivion Ring',
      'Day of Judgment',
    ]) {
      expect(findCommunityCardRating('M12', bomb), bomb).toBeGreaterThanOrEqual(4.0);
    }

    for (const basic of ['Plains', 'Island', 'Swamp', 'Mountain', 'Forest']) {
      expect(findCommunityCardRating('M12', basic), basic).toBe(0);
    }
  });

  it('stages Draftsim ratings for Arena-era sets like AKH including aftermath cards', () => {
    const akh = communityRatingsForSet('AKH');
    expect(akh?.source).toBe('Draftsim Limited set ratings');
    expect(findCommunityCardRating('AKH', 'Angel of Sanctions')).toBeGreaterThanOrEqual(4.5);
    expect(findCommunityCardRating('AKH', 'Dusk // Dawn')).toBeGreaterThanOrEqual(3.0);
  });

  it('follows ADR-0005 precedence (17Lands > community pick order > custom fallback)', () => {
    const ktk = stagedRatingByNameForSet('KTK');
    expect(ktk?.source).toBe(SEVENTEEN_LANDS_RATING_SOURCE);
    expect(ktk?.ratingOfName('Abomination of Gudul')).toBeTypeOf('number');

    const isd = stagedRatingByNameForSet('ISD');
    expect(isd?.source).toBe(CALIBRATED_CUBECOBRA_SOURCE);

    expect(stagedRatingByNameForSet('SLC')).toBeUndefined();
    expect(stagedRatingByNameForSet('CUSTOM-UNKNOWN')).toBeUndefined();
  });

  it('resolves community ratings in useGeneratedRatingOf without calling rateBuildAround', () => {
    const spy = vi.spyOn(draftExport, 'rateBuildAround');
    const base = EXAMPLE_CARDS[0]!;
    const isdCards: readonly Card[] = [
      { ...base, id: 'isd-182', name: 'Manor Gargoyle', set: { code: 'ISD', collectorNumber: 182 } },
      { ...base, id: 'isd-244', name: 'Moorland Haunt', set: { code: 'ISD', collectorNumber: 244 } },
    ];
    const ratingOf = probeRatingOf(isdCards);
    if (ratingOf === undefined) throw new Error('expected ratingOf function');
    const gargoyleRating = ratingOf(isdCards[0]!);
    const hauntRating = ratingOf(isdCards[1]!);
    expect(gargoyleRating.source).toBe(CALIBRATED_CUBECOBRA_SOURCE);
    expect(gargoyleRating.value).toBeGreaterThanOrEqual(2.0);
    expect(hauntRating.value).toBeGreaterThan(1.0);
    expect(spy).not.toHaveBeenCalled();

    const customCards: readonly Card[] = [{ ...base, id: 'slc-1', set: { code: 'SLC', collectorNumber: 1 } }];
    const customRatingOf = probeRatingOf(customCards);
    if (customRatingOf === undefined) throw new Error('expected custom ratingOf');
    expect(customRatingOf(customCards[0]!).source).toBe(GENERATED_DRAFT_RATING_SOURCE);
    expect(spy).toHaveBeenCalledTimes(1);
  });

  it('applies ratingOverrides in prepareDraft and guides bot draft picks', () => {
    const spells = EXAMPLE_CARDS.filter((c) => c.kind !== 'land');
    const pool: readonly Card[] = [
      ...Array.from({ length: 120 }, (_, i) => {
        const b = spells[i % spells.length]!;
        return {
          ...b,
          id: `ov-${String(i)}`,
          name: `${b.name} ${String(i)}`,
          rarity:
            i % 15 === 0 ? ('rare' as const) : i % 5 === 0 ? ('uncommon' as const) : ('common' as const),
          set: { code: 'OVT', collectorNumber: i + 1 },
        };
      }),
      ...BASIC_LANDS,
    ];
    const targetCard = pool[1]!;
    const baseline = runDraft(pool, {
      seed: 'community-override-test',
      seats: 2,
      packs: 1,
      botPolicy: DRAFTMANCER_SIMPLE_BOT_POLICY,
    });
    const boostCard = baseline.seats[0]?.picks[2]?.card ?? targetCard;
    const boostId = boostCard.id;
    const overrides = new Map<string, number>([[boostId, 5.0]]);
    for (const card of pool) {
      if (card.id !== boostId) overrides.set(card.id, 0.2);
    }
    const prepared = prepareDraft(pool, {
      seed: 'community-override-test',
      seats: 2,
      packs: 1,
      botPolicy: DRAFTMANCER_SIMPLE_BOT_POLICY,
      ratingOverrides: overrides,
    });
    expect(prepared.context.ratings.get(boostId)?.rating).toBe(5.0);
    const boostedRun = runDraft(pool, {
      seed: 'community-override-test',
      seats: 2,
      packs: 1,
      botPolicy: DRAFTMANCER_SIMPLE_BOT_POLICY,
      ratingOverrides: overrides,
    });
    const firstPicks = boostedRun.seats.map((seat) => seat.picks[0]?.card.id);
    expect(firstPicks).toContain(boostId);
  });
});
