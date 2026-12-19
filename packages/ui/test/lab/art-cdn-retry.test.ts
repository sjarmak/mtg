// @vitest-environment jsdom
import { createElement as h } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { parseCard } from '@mtg/dsl';
import { ART_PENDING_LABEL, ArtSlot } from '../../src/card/ArtSlot';
import {
  ART_MANIFEST_VERSION,
  artResolver,
  withArtMapFallback,
  withNativeInventoryArtFallback,
} from '../../src/lab/art-manifest';
import type { NativeConstructedInventory } from '../../src/lab/native-constructed';

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

const LAND = parseCard({
  kind: 'land',
  id: 'rtr-250',
  name: 'Plains',
  rarity: 'common',
  set: { code: 'RTR', collectorNumber: 250 },
  supertypes: ['basic'],
  basicLandType: 'Plains',
  producesMana: ['W'],
});

describe('official art CDN rewrite and remote ArtSlot retry', () => {
  it('rewrites api.scryfall.com art_crop URLs to the direct cards.scryfall.io CDN', () => {
    const resolver = artResolver(
      {
        formatVersion: ART_MANIFEST_VERSION,
        art: {
          'rtr-250': [
            {
              href: 'https://api.scryfall.com/cards/ac754820-343e-4c01-bcfa-89fa5c8c7e1d?format=image&version=art_crop',
              alt: 'Plains illustration, RTR #250',
            },
          ],
        },
      },
      'official',
    );
    expect(resolver(LAND)?.src).toBe(
      'https://cards.scryfall.io/art_crop/front/a/c/ac754820-343e-4c01-bcfa-89fa5c8c7e1d.jpg',
    );
  });

  it('preserves face=back when rewriting double-faced Scryfall API art_crop URLs', () => {
    const resolver = artResolver(
      {
        formatVersion: ART_MANIFEST_VERSION,
        art: {
          'rtr-250': [
            {
              href: 'https://api.scryfall.com/cards/ac754820-343e-4c01-bcfa-89fa5c8c7e1d?format=image&version=art_crop&face=back',
              alt: 'Back face illustration',
            },
          ],
        },
      },
      'official',
    );
    expect(resolver(LAND)?.src).toBe(
      'https://cards.scryfall.io/art_crop/back/a/c/ac754820-343e-4c01-bcfa-89fa5c8c7e1d.jpg',
    );
  });

  it('retries failed remote URLs after backoff and stops after max retries', () => {
    vi.useFakeTimers();
    const src = 'https://cards.scryfall.io/art_crop/front/a/c/ac754820-343e-4c01-bcfa-89fa5c8c7e1d.jpg';
    render(h(ArtSlot, { art: { src, alt: 'Plains art' }, subject: 'rtr-250' }));

    // First failure drops to pending immediately, then retries after 750ms.
    fireEvent.error(screen.getByAltText('Plains art'));
    expect(screen.getByLabelText(`${ART_PENDING_LABEL} for rtr-250`)).toBeTruthy();

    act(() => {
      vi.advanceTimersByTime(750);
    });
    expect(screen.getByAltText('Plains art')).toBeTruthy();

    // Second failure retries after 2000ms.
    fireEvent.error(screen.getByAltText('Plains art'));
    expect(screen.getByLabelText(`${ART_PENDING_LABEL} for rtr-250`)).toBeTruthy();

    act(() => {
      vi.advanceTimersByTime(2000);
    });
    expect(screen.getByAltText('Plains art')).toBeTruthy();

    // Third failure stays pending without further retries.
    fireEvent.error(screen.getByAltText('Plains art'));
    act(() => {
      vi.advanceTimersByTime(10000);
    });
    expect(screen.getByLabelText(`${ART_PENDING_LABEL} for rtr-250`)).toBeTruthy();
  });

  it('falls back to native-constructed inventory art when art.json is absent or partial', () => {
    const inventory: NativeConstructedInventory = {
      schemaVersion: 1,
      formats: [
        {
          id: 'som',
          name: 'Scars of Mirrodin',
          origin: 'printed',
          startingLife: 20,
          decks: [
            {
              id: 'deck-one',
              name: 'Deck one',
              cards: [
                {
                  physicalId: 'som-printed-v1:0230:00000000-0000-0000-0000-000000000001',
                  name: 'Plains',
                  count: 2,
                  art: {
                    status: 'available',
                    source: 'scryfall',
                    scryfallId: 'faef8b8b-2c45-4fed-b6ba-a8ac49c66330',
                    images: [
                      {
                        face: 0,
                        uris: {
                          art_crop:
                            'https://cards.scryfall.io/art_crop/front/f/a/faef8b8b-2c45-4fed-b6ba-a8ac49c66330.jpg?1562825404',
                        },
                      },
                    ],
                  },
                },
              ],
              native: { kind: 'available', cardIds: ['rtr-250'] },
            },
          ],
        },
      ],
    };

    // Missing from art.json → resolves from inventory.
    const emptyBase = artResolver(null, 'official');
    const resolved = withNativeInventoryArtFallback(emptyBase, inventory, 'official');
    expect(resolved(LAND)).toEqual({
      src: 'https://cards.scryfall.io/art_crop/front/f/a/faef8b8b-2c45-4fed-b6ba-a8ac49c66330.jpg?1562825404',
      alt: 'Plains illustration',
      origin: 'official',
    });

    // Present in art.json → keeps the manifest illustration without overriding.
    const populatedBase = artResolver(
      {
        formatVersion: ART_MANIFEST_VERSION,
        art: {
          'rtr-250': [{ href: 'sets/rtr/art/plains.jpg', alt: 'Plains manifest art' }],
        },
      },
      'official',
    );
    const preserved = withNativeInventoryArtFallback(populatedBase, inventory, 'official');
    expect(preserved(LAND)).toEqual({
      src: 'sets/rtr/art/plains.jpg',
      alt: 'Plains manifest art',
      origin: 'official',
    });
  });

  it('falls back to a card-id art map (e.g. compiled Momir pool) without overriding manifest art', () => {
    const emptyBase = artResolver(null, 'custom');
    const resolved = withArtMapFallback(
      emptyBase,
      {
        'rtr-250':
          'https://api.scryfall.com/cards/ac754820-343e-4c01-bcfa-89fa5c8c7e1d?format=image&version=art_crop',
      },
      'official',
    );
    expect(resolved(LAND)).toEqual({
      src: 'https://cards.scryfall.io/art_crop/front/a/c/ac754820-343e-4c01-bcfa-89fa5c8c7e1d.jpg',
      alt: 'Plains illustration',
      origin: 'official',
    });

    const populatedBase = artResolver(
      {
        formatVersion: ART_MANIFEST_VERSION,
        art: { 'rtr-250': [{ href: 'sets/rtr/art/plains.jpg', alt: 'Plains manifest art' }] },
      },
      'custom',
    );
    expect(
      withArtMapFallback(populatedBase, { 'rtr-250': 'https://example.invalid/other.jpg' })(LAND),
    ).toEqual({
      src: 'sets/rtr/art/plains.jpg',
      alt: 'Plains manifest art',
    });

    const byName = withArtMapFallback(emptyBase, {}, 'official', {
      plains: 'https://cards.scryfall.io/art_crop/front/a/c/ac754820-343e-4c01-bcfa-89fa5c8c7e1d.jpg',
    });
    expect(byName(LAND)).toEqual({
      src: 'https://cards.scryfall.io/art_crop/front/a/c/ac754820-343e-4c01-bcfa-89fa5c8c7e1d.jpg',
      alt: 'Plains illustration',
      origin: 'official',
    });
  });
});
