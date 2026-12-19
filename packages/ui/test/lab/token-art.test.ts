import { describe, expect, it } from 'vitest';
import { tokenCard, type Card as DslCard } from '@mtg/dsl';
import type { PrintedTokenPrinting } from '@mtg/printed-card';
import { artResolver } from '../../src/lab/art-manifest';
import type { PrintedFormatRow } from '../../src/lab/printed-format';
import {
  composeArtResolvers,
  officialTokenSheetUrls,
  tokenPrintingArt,
  withTokenArtFallback,
} from '../../src/lab/token-art';

function printing(
  overrides: Partial<PrintedTokenPrinting> & { readonly name: string; readonly artCrop: string },
): PrintedTokenPrinting {
  const { artCrop, name, ...rest } = overrides;
  return {
    physicalId: `test-token:${name.toLowerCase()}`,
    position: 1,
    setCode: 'TM11',
    name,
    observedNames: [`${name} Token`],
    oracleId: `oracle-${name.toLowerCase()}`,
    scryfallId: `scry-${name.toLowerCase()}`,
    typeLine: `Token Creature — ${name}`,
    power: '2',
    toughness: '2',
    loyalty: null,
    colors: ['G'],
    faces: [
      {
        name,
        manaCost: null,
        typeLine: `Token Creature — ${name}`,
        oracleText: null,
        power: '2',
        toughness: '2',
        loyalty: null,
        colors: ['G'],
      },
    ],
    art: {
      status: 'available',
      source: 'scryfall',
      scryfallId: `scry-${name.toLowerCase()}`,
      images: [{ face: null, uris: { art_crop: artCrop } }],
    },
    ...rest,
  };
}

describe('tokenPrintingArt', () => {
  it('matches official token printings by name, color, and power/toughness', () => {
    const ooze22 = tokenCard({
      name: 'Ooze',
      identity: 'mitotic-ooze-2-2',
      colors: ['G'],
      subtypes: ['Ooze'],
      power: 2,
      toughness: 2,
      keywords: [],
    });
    const ooze11 = tokenCard({
      name: 'Ooze',
      identity: 'mitotic-ooze-1-1',
      colors: ['G'],
      subtypes: ['Ooze'],
      power: 1,
      toughness: 1,
      keywords: [],
    });
    const sheet = [
      printing({ name: 'Ooze', power: '2', toughness: '2', artCrop: 'https://example.test/ooze-2-2.jpg' }),
      printing({ name: 'Ooze', power: '1', toughness: '1', artCrop: 'https://example.test/ooze-1-1.jpg' }),
    ];

    expect(tokenPrintingArt(ooze22, sheet, 'official')).toEqual({
      src: 'https://example.test/ooze-2-2.jpg',
      alt: 'Ooze illustration',
      origin: 'official',
    });
    expect(tokenPrintingArt(ooze11, sheet, 'official')).toEqual({
      src: 'https://example.test/ooze-1-1.jpg',
      alt: 'Ooze illustration',
      origin: 'official',
    });
  });

  it('matches 0/0 CDA tokens to */* printings and ignores nontoken cards', () => {
    const avatar = tokenCard({
      name: 'Avatar',
      colors: ['W'],
      subtypes: ['Avatar'],
      power: 0,
      toughness: 0,
      keywords: [],
    });
    const sheet = [
      printing({
        name: 'Avatar',
        colors: ['W'],
        power: '*',
        toughness: '*',
        artCrop: 'https://example.test/avatar.jpg',
      }),
    ];

    expect(tokenPrintingArt(avatar, sheet)?.src).toBe('https://example.test/avatar.jpg');

    const nontoken = { ...avatar, id: 'm11-99' } as DslCard;
    expect(tokenPrintingArt(nontoken, sheet)).toBeNull();
  });

  it('prefers existing manifest art over token sheet fallback', () => {
    const bird = tokenCard({
      name: 'Bird',
      colors: ['W'],
      subtypes: ['Bird'],
      power: 3,
      toughness: 3,
      keywords: ['flying'],
    });
    const customBase = artResolver(
      {
        formatVersion: 2,
        art: {
          [bird.id]: [{ href: 'sets/custom/art/token-bird.webp', alt: 'custom bird art' }],
        },
      },
      'custom',
    );
    const officialEmpty = artResolver(null, 'official');
    const sheet = [
      printing({
        name: 'Bird',
        colors: ['W'],
        power: '3',
        toughness: '3',
        artCrop: 'https://example.test/tm11-bird.jpg',
      }),
    ];

    expect(withTokenArtFallback(customBase, sheet, 'custom')(bird)?.src).toBe(
      'sets/custom/art/token-bird.webp',
    );
    expect(withTokenArtFallback(officialEmpty, sheet, 'official')(bird)).toEqual({
      src: 'https://example.test/tm11-bird.jpg',
      alt: 'Bird illustration',
      origin: 'official',
    });
  });

  it('composes art resolvers and orders active set token sheets first', () => {
    const bird = tokenCard({
      name: 'Bird',
      colors: ['W'],
      subtypes: ['Bird'],
      power: 1,
      toughness: 1,
      keywords: [],
    });
    const primary = artResolver(null, 'custom');
    const secondary = artResolver(
      {
        formatVersion: 2,
        art: {
          [bird.id]: [{ href: 'sets/dcc/art/token-bird.webp', alt: 'fallback art' }],
        },
      },
      'custom',
    );
    expect(composeArtResolvers(primary, secondary)(bird)?.src).toBe('sets/dcc/art/token-bird.webp');

    const rows = [
      { id: 'm11', tokenPrintingsUrl: 'formats/m11/tokens.json' },
      { id: 'ori', tokenPrintingsUrl: 'formats/ori/tokens.json' },
      { id: 'rtr', tokenPrintingsUrl: 'formats/rtr/tokens.json' },
      { id: 'commander-precons', tokenPrintingsUrl: 'formats/commander-precons/tokens.json' },
    ] as unknown as readonly PrintedFormatRow[];

    expect(
      officialTokenSheetUrls(rows, 'm11', 'legacy-cube-tokens.json', 'official-token-printings-v1.json'),
    ).toEqual([
      'formats/m11/tokens.json',
      'legacy-cube-tokens.json',
      'formats/commander-precons/tokens.json',
      'formats/rtr/tokens.json',
      'formats/ori/tokens.json',
      'official-token-printings-v1.json',
    ]);
  });
});
