// @vitest-environment node
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createElement as h } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect } from 'vitest';
import { BASIC_LANDS } from '@mtg/dsl';
import type { Card as DslCard } from '@mtg/dsl';
import type { GameSession, GameState, PlayerId } from '@mtg/kernel';
import { humanSeat, pendingDecision, scenario } from '@mtg/kernel';
import { Shell } from '../src/app/Shell';
import { ART_PENDING_LABEL } from '../src/card/ArtSlot';
import type { ArtResolver } from '../src/lab/art-manifest';
import { PlayView } from '../src/routes/play/PlayView';
import { uiStyleSheet } from '../src/styles/index';
import { browserIt, launchChrome, measurePage, reason, shutdownChrome } from './support/chrome';

const ARTWORK = `<svg xmlns="http://www.w3.org/2000/svg" width="578" height="380">
  <rect width="578" height="380" fill="#24586a"/>
  <path d="M0 380L360 110L578 380Z" fill="#bc9856"/>
</svg>`;

const COVERED: ArtResolver = (card) => ({
  src: `data:image/svg+xml,${encodeURIComponent(ARTWORK)}`,
  alt: `an illustration for ${card.id}`,
});

/** Two of each basic a seat, so a tile's neighbors are on the row beside it. */
const COPIES = 2;

function seatLands(seat: PlayerId): readonly DslCard[] {
  const half = Math.ceil(BASIC_LANDS.length / 2);
  const mine = seat === 0 ? BASIC_LANDS.slice(0, half) : BASIC_LANDS.slice(half);
  return mine.flatMap((card) => Array.from({ length: COPIES }, () => card));
}

/** A table that is nothing but lands, so every tile measured is the subject. */
function landSession(): GameSession {
  const battlefield = ([0, 1] as const).flatMap((controller) =>
    seatLands(controller).map((card) => ({ card, controller, summoningSick: false })),
  );
  const built = scenario({ seed: 'land-tile-name', battlefield, active: 0, turn: 6 });
  const state: GameState = built.state;
  return {
    seats: [humanSeat('You'), humanSeat('Bot')],
    state,
    events: built.events,
    result: null,
    pending: pendingDecision(state),
    choices: [],
    decisions: 0,
    beat: null,
    committed: null,
  };
}

function pageHtml(artFor: ArtResolver | null): string {
  const markup = renderToStaticMarkup(
    h(Shell, {
      mode: 'play',
      onSelectMode: () => undefined,
      children: h(PlayView, {
        session: landSession(),
        viewer: 0,
        names: ['You', 'Bot'],
        onChoose: () => undefined,
        artFor,
      }),
    }),
  );
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Land tile name</title><style>${uiStyleSheet()}html,body{margin:0;padding:0}</style></head><body>${markup}</body></html>`;
}

/** One read of every land tile on the page. It mutates nothing. */
const MEASURE = `(async () => {
  const round = (value) => Math.round(value * 100) / 100;
  const rect = (element) => {
    if (element === null) return { width: 0, height: 0, left: 0, right: 0, top: 0, bottom: 0 };
    const box = element.getBoundingClientRect();
    return {
      width: round(box.width), height: round(box.height),
      left: round(box.left), right: round(box.right),
      top: round(box.top), bottom: round(box.bottom),
    };
  };
  const readyArt = async (art) => {
    const image = art?.querySelector('img.mtg-art__image');
    if (!image) return null;
    await image.decode();
    const box = art.getBoundingClientRect();
    const picture = image.getBoundingClientRect();
    const style = getComputedStyle(art);
    const width = box.width - parseFloat(style.borderLeftWidth) - parseFloat(style.borderRightWidth);
    const height = box.height - parseFloat(style.borderTopWidth) - parseFloat(style.borderBottomWidth);
    const ratio = image.naturalWidth / image.naturalHeight;
    return {
      naturalWidth: image.naturalWidth,
      naturalHeight: image.naturalHeight,
      bands: Math.max(Math.abs(width - Math.min(picture.width, picture.height * ratio)),
        Math.abs(height - Math.min(picture.height, picture.width / ratio))),
      distortion: Math.abs(picture.width / picture.height - ratio),
      fit: getComputedStyle(image).objectFit,
    };
  };
  const tiles = [];
  for (const slot of document.querySelectorAll('.mtg-lands > .mtg-slot')) {
    const face = slot.querySelector(':scope > .mtg-card');
    if (face === null) continue;
    const window_ = face.querySelector('.mtg-art');
    const mana = window_?.querySelector('.mtg-card__mana');
    tiles.push({
      cardId: face.getAttribute('data-card-id'),
      label: face.getAttribute('aria-label'),
      artLabel: window_?.getAttribute('aria-label') ?? null,
      artState: window_ === null ? null : window_.getAttribute('data-art-state'),
      readyArt: await readyArt(window_),
      text: face.querySelector('.mtg-card__name')?.textContent ?? null,
      name: rect(face.querySelector('.mtg-card__name')),
      mana: rect(mana ?? null),
      manaHidden: mana?.getAttribute('aria-hidden') ?? null,
      symbols: Array.from(mana?.querySelectorAll('[data-symbol]') ?? [], (symbol) => symbol.getAttribute('data-symbol')),
      pill: rect(face.querySelector('.mtg-art__pending-label')),
      note: rect(face.querySelector('.mtg-art__pending-note')),
      window: rect(window_),
      face: rect(face),
      slot: rect(slot),
    });
  }
  return { viewport: [window.innerWidth, window.innerHeight], tiles };
})()`;

interface Box {
  readonly width: number;
  readonly height: number;
  readonly left: number;
  readonly right: number;
  readonly top: number;
  readonly bottom: number;
}

interface TileReading {
  readonly cardId: string | null;
  readonly label: string | null;
  readonly artLabel: string | null;
  readonly artState: string | null;
  readonly readyArt: {
    readonly naturalWidth: number;
    readonly naturalHeight: number;
    readonly bands: number;
    readonly distortion: number;
    readonly fit: string;
  } | null;
  readonly text: string | null;
  readonly name: Box;
  readonly mana: Box;
  readonly manaHidden: string | null;
  readonly symbols: readonly string[];
  readonly pill: Box;
  readonly note: Box;
  readonly window: Box;
  readonly face: Box;
  readonly slot: Box;
}

interface Reading {
  readonly viewport: readonly number[];
  readonly tiles: readonly TileReading[];
}

/**
 * Half a pixel, and it is rounding rather than tolerance: every box here is
 * measured off a fractional layout and compared against another box from the
 * same layout. What this file exists to catch is a whole line box on one side
 * and a clipped word on the other, neither of which fits inside it.
 */
const EPS = 0.5;

const VIEWPORTS = [
  [1024, 768],
  [1280, 800],
  [1440, 900],
  [844, 390],
  [390, 844],
] as const;

const LAND_MANA = new Map<string, readonly [string, string]>([
  ['Plains', ['W', 'white']],
  ['Island', ['U', 'blue']],
  ['Swamp', ['B', 'black']],
  ['Mountain', ['R', 'red']],
  ['Forest', ['G', 'green']],
] as const);
const NAMES: ReadonlyMap<string, string> = new Map(BASIC_LANDS.map((card) => [card.id, card.name]));
const TILES = BASIC_LANDS.length * COPIES;

function expectContained(inner: Box, outer: Box, at: string): void {
  expect(inner.width, `${at}: width`).toBeGreaterThan(0);
  expect(inner.height, `${at}: height`).toBeGreaterThan(0);
  expect(inner.left, `${at}: left`).toBeGreaterThanOrEqual(outer.left - EPS);
  expect(inner.top, `${at}: top`).toBeGreaterThanOrEqual(outer.top - EPS);
  expect(inner.right, `${at}: right`).toBeLessThanOrEqual(outer.right + EPS);
  expect(inner.bottom, `${at}: bottom`).toBeLessThanOrEqual(outer.bottom + EPS);
}

function faceGeometry({ cardId, name, mana, face, slot }: TileReading) {
  return { cardId, name, mana, face, slot };
}

describe('a battlefield land face in the mana band', () => {
  browserIt(
    'keeps art-only tiles, accessible names, and mana cues when art is pending',
    async () => {
      const directory = await mkdtemp(join(tmpdir(), 'mtg-land-tile-name-'));
      const pages = {
        covered: join(directory, 'covered.html'),
        bare: join(directory, 'bare.html'),
      } as const;
      await writeFile(pages.covered, pageHtml(COVERED), 'utf8');
      await writeFile(pages.bare, pageHtml(null), 'utf8');

      let chrome: Awaited<ReturnType<typeof launchChrome>> | null = null;
      let bodyError: unknown;
      try {
        chrome = await launchChrome(join(directory, 'chrome'));
        for (const [width, height] of VIEWPORTS) {
          const where = `${String(width)}x${String(height)}`;
          const readings: Reading[] = [];
          for (const [state, file] of Object.entries(pages)) {
            const reading = (await measurePage(
              chrome.client,
              file,
              width,
              height,
              MEASURE,
              `the ${state} mana band at ${where}`,
            )) as unknown as Reading;
            const at = `${where} ${state}`;
            expect(reading.viewport, at).toEqual([width, height]);
            expect(reading.tiles.length, `${at}: land tiles measured`).toBe(TILES);

            for (const tile of reading.tiles) {
              const expected = NAMES.get(tile.cardId ?? '');
              if (expected === undefined) {
                throw new Error(`${at}: the band drew an unknown tile ${String(tile.cardId)}`);
              }
              const mana = LAND_MANA.get(expected);
              if (mana === undefined) throw new Error(`${at}: missing mana expectation for ${expected}`);
              const [pip, color] = mana;
              const wanted = state === 'covered' ? 'ready' : 'pending';
              expect(tile.artState, `${at} ${expected}: art state`).toBe(wanted);
              if (state === 'covered') {
                const art = tile.readyArt;
                if (art === null) throw new Error(`${at} ${expected}: ready art has no image`);
                expect(art.naturalWidth, `${at} ${expected}: decoded image width`).toBeGreaterThan(0);
                expect(art.naturalHeight, `${at} ${expected}: decoded image height`).toBeGreaterThan(0);
                expect(art.bands, `${at} ${expected}: no unpainted window bands`).toBeLessThanOrEqual(EPS);
                expect(art.distortion, `${at} ${expected}: native picture proportions`).toBeLessThan(0.01);
                expect(art.fit, `${at} ${expected}: fills the standard window`).toBe('cover');
              } else {
                expect(tile.readyArt, `${at} ${expected}: pending art has no image`).toBeNull();
              }

              expect(tile.text, `${at}: land title`).toBe(expected);
              expect(tile.label, `${at}: accessible identity`).toBe(
                `${expected}. Basic Land — ${expected}. Produces ${color} mana.`,
              );
              expect(tile.symbols, `${at} ${expected}: mana cue`).toEqual([`{${pip}}`]);
              expect(tile.manaHidden, `${at} ${expected}: decorative pip`).toBe('true');
              expectContained(tile.face, tile.slot, `${at} ${expected}: face in slot`);
              expect(tile.name.height, `${at} ${expected}: no visible land title`).toBe(0);
              expectContained(tile.window, tile.face, `${at} ${expected}: art in face`);
              expectContained(tile.mana, tile.window, `${at} ${expected}: pip in art`);
              expect(tile.window.width, `${at} ${expected}: art fills tile width`).toBeCloseTo(
                tile.face.width,
                0,
              );
              expect(tile.window.height, `${at} ${expected}: no empty lower panel`).toBeCloseTo(
                tile.face.height,
                0,
              );
              expect(tile.artLabel, `${at} ${expected}: art announcement`).toBe(
                state === 'bare' ? `${ART_PENDING_LABEL} for ${tile.cardId}` : null,
              );
              expect(tile.pill.height, `${at} ${expected}: no text over land art`).toBe(0);
              expect(tile.note.height, `${at} ${expected}: no visible art ID`).toBe(0);
            }
            readings.push(reading);
          }
          const [ready, pending] = readings;
          expect(pending?.tiles.map(faceGeometry), `${where}: pending and ready face geometry`).toEqual(
            ready?.tiles.map(faceGeometry),
          );
          expect(
            pending?.tiles.map((tile) => [tile.window.left, tile.window.top, tile.window.width]),
            `${where}: pending and ready art-window placement and width`,
          ).toEqual(ready?.tiles.map((tile) => [tile.window.left, tile.window.top, tile.window.width]));
        }
      } catch (error) {
        bodyError = error;
      }

      // Cleanup after the catch rather than in a `finally`, which is
      // `./card-loyalty.browser.test.ts`'s arrangement and for its reason: a
      // throw inside a `finally` discards whatever the body was failing on, so
      // the browser is torn down first and every error the run produced is
      // reported together.
      const cleanupErrors: Error[] = [];
      if (chrome !== null) {
        try {
          await shutdownChrome(chrome);
        } catch (error) {
          cleanupErrors.push(new Error(`Chrome shutdown failed: ${reason(error)}`));
        }
      }
      try {
        await rm(directory, { recursive: true, force: true });
      } catch (error) {
        cleanupErrors.push(new Error(`could not remove Chrome fixture ${directory}: ${reason(error)}`));
      }
      if (bodyError !== undefined) {
        cleanupErrors.unshift(bodyError instanceof Error ? bodyError : new Error(String(bodyError)));
      }
      if (cleanupErrors.length > 0) {
        throw new AggregateError(
          cleanupErrors,
          `the land tile name gate failed on ${String(cleanupErrors.length)} count(s):\n${cleanupErrors.map((error) => error.message).join('\n')}`,
        );
      }
    },
    30_000,
  );
});
