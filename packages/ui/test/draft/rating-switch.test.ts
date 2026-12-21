// @vitest-environment jsdom
/**
 * The draft ratings mode switch (`Global | Recs | Off`): defaults to `'global'`,
 * persists across reloads, and migrates legacy boolean values cleanly.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  DRAFT_RATINGS_ENABLED_KEY,
  readDraftRatingMode,
  readDraftRatingsEnabled,
  writeDraftRatingMode,
  writeDraftRatingsEnabled,
} from '../../src/routes/draft/rating-switch';

interface StoreLike {
  clear(): void;
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

function store(): StoreLike {
  const found = (globalThis as { readonly localStorage?: StoreLike }).localStorage;
  if (found === undefined) throw new Error('this test needs a jsdom localStorage');
  return found;
}

afterEach(() => {
  vi.unstubAllGlobals();
  store().clear();
});

describe('draft ratings mode switch', () => {
  it('defaults to global until changed', () => {
    expect(readDraftRatingMode()).toBe('global');
    expect(readDraftRatingsEnabled()).toBe(true);
  });

  it('persists global, recs, and off modes under its own key', () => {
    expect(writeDraftRatingMode('recs')).toBe(true);
    expect(store().getItem(DRAFT_RATINGS_ENABLED_KEY)).toBe('recs');
    expect(readDraftRatingMode()).toBe('recs');
    expect(readDraftRatingsEnabled()).toBe(true);

    expect(writeDraftRatingMode('off')).toBe(true);
    expect(store().getItem(DRAFT_RATINGS_ENABLED_KEY)).toBe('off');
    expect(readDraftRatingMode()).toBe('off');
    expect(readDraftRatingsEnabled()).toBe(false);

    expect(writeDraftRatingMode('global')).toBe(true);
    expect(store().getItem(DRAFT_RATINGS_ENABLED_KEY)).toBe('global');
    expect(readDraftRatingMode()).toBe('global');
    expect(readDraftRatingsEnabled()).toBe(true);
  });

  it('migrates legacy boolean and on/off persisted values cleanly', () => {
    store().setItem(DRAFT_RATINGS_ENABLED_KEY, 'on');
    expect(readDraftRatingMode()).toBe('global');

    store().setItem(DRAFT_RATINGS_ENABLED_KEY, 'true');
    expect(readDraftRatingMode()).toBe('global');

    store().setItem(DRAFT_RATINGS_ENABLED_KEY, 'TRUE');
    expect(readDraftRatingMode()).toBe('global');

    store().setItem(DRAFT_RATINGS_ENABLED_KEY, 'off');
    expect(readDraftRatingMode()).toBe('off');

    store().setItem(DRAFT_RATINGS_ENABLED_KEY, 'false');
    expect(readDraftRatingMode()).toBe('off');

    store().setItem(DRAFT_RATINGS_ENABLED_KEY, 'FALSE');
    expect(readDraftRatingMode()).toBe('off');
  });

  it('keeps legacy boolean helpers working alongside mode persistence', () => {
    expect(writeDraftRatingsEnabled(false)).toBe(true);
    expect(store().getItem(DRAFT_RATINGS_ENABLED_KEY)).toBe('off');
    expect(readDraftRatingsEnabled()).toBe(false);
    expect(readDraftRatingMode()).toBe('off');

    expect(writeDraftRatingsEnabled(true)).toBe(true);
    expect(readDraftRatingsEnabled()).toBe(true);
    expect(readDraftRatingMode()).toBe('global');
  });

  it('falls back to global for unrecognized values', () => {
    store().setItem(DRAFT_RATINGS_ENABLED_KEY, 'nope');
    expect(readDraftRatingMode()).toBe('global');
    expect(readDraftRatingsEnabled()).toBe(true);
  });

  it('reports false when localStorage is unavailable and stays on global', () => {
    vi.stubGlobal('localStorage', undefined);
    expect(writeDraftRatingMode('off')).toBe(false);
    expect(writeDraftRatingsEnabled(false)).toBe(false);
    expect(readDraftRatingMode()).toBe('global');
    expect(readDraftRatingsEnabled()).toBe(true);
  });
});
