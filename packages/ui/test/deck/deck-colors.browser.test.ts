// @vitest-environment node
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createElement as h } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { expect } from 'vitest';
import { Shell } from '../../src/app/Shell';
import { DeckCard } from '../../src/routes/deck/DeckCard';
import { uiStyleSheet } from '../../src/styles/index';
import { browserIt, launchChrome, measurePage, shutdownChrome } from '../support/chrome';

const COLORS = [
  ['W'],
  ['U'],
  ['B'],
  ['R'],
  ['G'],
  ['U', 'R'],
  ['U', 'R'],
  [],
  ['unknown'],
  ['R', 'U'],
  ['G', 'W', 'U'],
  ['U', 'W', 'G', 'W'],
  ['R', 'R'],
] as const;

const READING = `(() => {
  return [...document.querySelectorAll('.mtg-deckcard')].map(tile => {
    const style = getComputedStyle(tile);
    return {
      image: style.backgroundImage,
      columns: getComputedStyle(tile.parentElement).gridTemplateColumns.split(' ').length,
      interior: getComputedStyle(tile, '::before').backgroundColor,
      inset: getComputedStyle(tile, '::before').top,
      borders: [style.borderTopWidth, style.borderRightWidth, style.borderBottomWidth, style.borderLeftWidth],
      provenance: tile.querySelector('.mtg-deckcard__kind').textContent,
      selected: tile.getAttribute('aria-pressed'),
      mark: getComputedStyle(tile.querySelector('.mtg-deckcard__name'), '::before').content,
      ring: style.outlineStyle,
      ringWidth: style.outlineWidth,
      identity: tile.querySelector('.mtg-deckcard__colors').getAttribute('aria-label'),
    };
  });
})()`;

interface Tile {
  readonly image: string;
  readonly columns: number;
  readonly interior: string;
  readonly inset: string;
  readonly borders: readonly string[];
  readonly provenance: string;
  readonly selected: string;
  readonly mark: string;
  readonly ring: string;
  readonly ringWidth: string;
  readonly identity: string;
}

browserIt(
  'frames deck identities around neutral interiors while preserving provenance and separate selection',
  async () => {
    const dir = await mkdtemp(join(tmpdir(), 'mtg-deck-colors-'));
    const chrome = await launchChrome(join(dir, 'chrome'));
    try {
      const page = join(dir, 'tiles.html');
      const markup = renderToStaticMarkup(
        h(Shell, {
          mode: 'play',
          onSelectMode: () => undefined,
          children: h(
            'div',
            { className: 'mtg-deckcards' },
            ...COLORS.map((colors, index) =>
              h(DeckCard, {
                key: index,
                name: `Deck ${String(index)}`,
                kind: 'precon',
                colors,
                selected: index === 6,
                opponentSelected: index === 9,
                actionLabel: `Choose deck ${String(index)}`,
                onSelect: () => undefined,
              }),
            ),
          ),
        }),
      );
      await writeFile(
        page,
        `<!doctype html><meta name="viewport" content="width=device-width, initial-scale=1"><style>${uiStyleSheet()}</style>${markup}`,
      );
      const tiles = (await measurePage(
        chrome.client,
        page,
        1440,
        900,
        READING,
        'deck colors',
        '.mtg-deckcards',
        true,
      )) as unknown as readonly Tile[];
      expect(tiles).toHaveLength(13);
      expect(tiles[0]?.columns).toBe(3);
      const [white, blue, black, red, green, pair, chosen, colorless, unknown, reversed] = tiles;
      if (
        !white ||
        !blue ||
        !black ||
        !red ||
        !green ||
        !pair ||
        !chosen ||
        !colorless ||
        !unknown ||
        !reversed
      )
        throw new Error('missing deck choices');
      for (const tile of tiles) {
        expect(tile.image).not.toBe('none');
        expect(tile.interior).toBe(white.interior);
        expect(tile.interior).not.toBe('rgba(0, 0, 0, 0)');
        expect(tile.inset).toBe('4px');
        expect(tile.borders).toEqual(['2px', '2px', '2px', '2px']);
        expect(tile.provenance).toBe('Preconstructed');
      }
      expect(new Set([white, blue, black, red, green].map((tile) => tile.image)).size).toBe(5);
      expect(pair.image).toBe(reversed.image);
      expect(chosen.image).toBe(pair.image);
      expect(tiles[10]?.image).toBe(tiles[11]?.image);
      expect(tiles[10]?.image).not.toBe(pair.image);
      expect(tiles[12]?.image).toBe(red.image);
      expect([white.identity, blue.identity, black.identity, red.identity, green.identity]).toEqual([
        'white',
        'blue',
        'black',
        'red',
        'green',
      ]);
      expect(pair.identity).toBe('blue, red');
      expect(reversed.identity).toBe('red, blue');
      expect(chosen.selected).toBe('true');
      expect(chosen.mark).toContain('✓');
      expect(chosen.ring).not.toBe('none');
      expect(chosen.ringWidth).toBe('2px');
      expect(reversed.ring).toBe('solid');
      expect(reversed.ringWidth).toBe('1px');
      expect(colorless.image).toBe(unknown.image);
      expect(colorless.identity).toBe('colorless');
      expect(unknown.identity).toBe('colorless');
      for (const [width, height, columns] of [
        [390, 844, 1],
        [844, 390, 2],
        [1024, 768, 2],
        [1800, 900, 4],
      ] as const) {
        const resized = (await measurePage(
          chrome.client,
          page,
          width,
          height,
          READING,
          `deck grid at ${String(width)}`,
          '.mtg-deckcards',
          true,
        )) as unknown as readonly Tile[];
        expect(resized[0]?.columns).toBe(columns);
      }
    } finally {
      await shutdownChrome(chrome);
      await rm(dir, { recursive: true, force: true });
    }
  },
  120_000,
);
