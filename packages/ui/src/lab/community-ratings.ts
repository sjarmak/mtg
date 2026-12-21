/**
 * Staged community Limited ratings across native Draft/Sealed sets (ADR-0005
 * rung 3: community pick order), consulted after 17Lands human play data and
 * before falling back to our heuristic evaluator on custom/synthetic sets.
 */
import { ratingValueOf } from '@mtg/draft-export';
import communityRatingsDoc from '../../../metrics/data/community-limited-ratings-v1.json';
import { SEVENTEEN_LANDS_RATING_SOURCE, seventeenLandsRatingsByNameFor } from './seventeen-lands-ratings';

interface RawCommunitySet {
  readonly source: string;
  readonly sourceUrl?: string;
  readonly ratings: Readonly<Record<string, number>>;
}

interface RawCommunityRatingsDoc {
  readonly schemaVersion: 1;
  readonly sets: Readonly<Record<string, RawCommunitySet>>;
}

export interface CommunitySetRatings {
  readonly source: string;
  readonly sourceUrl?: string;
  readonly byName: ReadonlyMap<string, number>;
}

const DOC = communityRatingsDoc as RawCommunityRatingsDoc;
const COMMUNITY_CACHE = new Map<string, CommunitySetRatings | null>();

function lookupByName(map: ReadonlyMap<string, number>, name: string): number | undefined {
  const lower = name.trim().toLowerCase();
  const direct = map.get(lower);
  if (direct !== undefined) return direct;
  const slash = lower.indexOf(' // ');
  if (slash > 0) return map.get(lower.slice(0, slash));
  return undefined;
}

/** Staged community ratings map for `setCode`, or `undefined` when uncovered. */
export function communityRatingsForSet(setCode: string): CommunitySetRatings | undefined {
  const code = setCode.toUpperCase();
  const cached = COMMUNITY_CACHE.get(code);
  if (cached !== undefined) return cached ?? undefined;
  const raw = DOC.sets[code];
  if (raw === undefined) {
    COMMUNITY_CACHE.set(code, null);
    return undefined;
  }
  const entry: CommunitySetRatings = {
    source: raw.source,
    ...(raw.sourceUrl === undefined ? {} : { sourceUrl: raw.sourceUrl }),
    byName: new Map(Object.entries(raw.ratings)),
  };
  COMMUNITY_CACHE.set(code, entry);
  return entry;
}

/** Looks up a single card's staged community rating by set code and card name. */
export function findCommunityCardRating(setCode: string, cardName: string): number | undefined {
  const entry = communityRatingsForSet(setCode);
  if (entry === undefined) return undefined;
  return lookupByName(entry.byName, cardName);
}

export interface StagedNameRatings {
  readonly source: string;
  readonly ratingOfName: (name: string) => number | undefined;
}

/**
 * Resolves the highest-precedence staged human/community rating lookup for
 * `setCode` following ADR-0005 (`17lands` before community pick order).
 */
export function stagedRatingByNameForSet(setCode: string): StagedNameRatings | undefined {
  const code = setCode.toUpperCase();
  const slMap = seventeenLandsRatingsByNameFor(code);
  if (slMap !== undefined) {
    return {
      source: SEVENTEEN_LANDS_RATING_SOURCE,
      ratingOfName: (name: string): number | undefined => {
        const lower = name.trim().toLowerCase();
        const direct = slMap.get(lower);
        if (direct !== undefined) return ratingValueOf(direct);
        const slash = lower.indexOf(' // ');
        if (slash > 0) {
          const front = slMap.get(lower.slice(0, slash));
          if (front !== undefined) return ratingValueOf(front);
        }
        return undefined;
      },
    };
  }
  const community = communityRatingsForSet(code);
  if (community === undefined) return undefined;
  return {
    source: community.source,
    ratingOfName: (name: string): number | undefined => lookupByName(community.byName, name),
  };
}
