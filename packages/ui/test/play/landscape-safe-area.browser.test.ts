// @vitest-environment node
/**
 * The hand stays in the battlefield's column rather than borrowing the controls'
 * width. Chromium, 725x331, no safe-area inset, seven cards (CSS px):
 *
 * | edge | before | aligned |
 * | --- | ---: | ---: |
 * | battlefield left | 48 | 48 |
 * | hand left | 4 | 48 |
 * | hand and battlefield right | 725 | 725 |
 *
 * The same alignment is checked on sparse and crowded boards at five phone
 * sizes, including 852x393, with both notch rotations and a home-bar inset.
 * Fitting hands stay centered; an overflowing hand keeps both ends reachable.
 * Both life totals stay in the same safe column as Pass in either rotation.
 * The notch and curved-edge gutters hold no game information.
 * Portrait Pass/Undo: 64px before, 44px after, without reducing touch width.
 */
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createElement as h } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { exampleCard, parseCard } from '@mtg/dsl';
import {
  DEFAULT_AUTO_PASS,
  humanSeat,
  lookupObject,
  pendingDecision,
  scenario,
  withObjects,
} from '@mtg/kernel';
import type { GameSession } from '@mtg/kernel';
import { describe, expect } from 'vitest';
import { Shell } from '../../src/app/Shell';
import { PlayView } from '../../src/routes/play/PlayView';
import { uiStyleSheet } from '../../src/styles/index';
import { browserIt, launchChrome, measurePage, reason, shutdownChrome } from '../support/chrome';
import type { SafeAreaInsets } from '../support/chrome';

const SPELLS = [exampleCard('slc-skywatch-sentinel'), exampleCard('slc-windrider-drake')] as const;
const LANDS = [exampleCard('slc-plains'), exampleCard('slc-island')] as const;
const GEAR = parseCard({
  kind: 'artifact',
  id: 'fixture-boarding-gear',
  name: 'Boarding Gear',
  rarity: 'common',
  set: { code: 'FIX', collectorNumber: 1 },
  colors: [],
  subtypes: ['Equipment'],
  manaCost: { generic: 1 },
  abilities: [],
});

const NO_INSETS: SafeAreaInsets = { top: 0, right: 0, bottom: 0, left: 0 };
const INSETS = [
  NO_INSETS,
  { top: 0, right: 59, bottom: 21, left: 0 },
  { top: 0, right: 0, bottom: 21, left: 59 },
  { top: 0, right: 47, bottom: 21, left: 47 },
  { top: 0, right: 59, bottom: 21, left: 59 },
] as const satisfies readonly SafeAreaInsets[];
const SIDEWAYS = [
  [725, 331],
  [844, 390],
  [844, 340],
  [852, 393],
  [932, 430],
] as const;
const SLACK_PX = 0.5;

function table(crowded: boolean, handSize: number): GameSession {
  const battlefield = ([0, 1] as const).flatMap((controller) =>
    [...SPELLS, ...(crowded ? [...SPELLS, ...SPELLS, ...SPELLS, GEAR] : []), ...LANDS].map((card, index) => ({
      card,
      controller,
      tapped: crowded && index % 3 === 0,
      summoningSick: false,
    })),
  );
  const built = scenario({
    seed: 'ui/landscape-safe-area',
    battlefield,
    hands: [
      Array.from({ length: handSize }, (_, i) => ([...SPELLS, ...LANDS] as const)[i % 4]!),
      [SPELLS[1], SPELLS[0], LANDS[1], LANDS[0], SPELLS[1], SPELLS[0], LANDS[1]],
    ],
    active: 0,
    turn: 5,
    ...(crowded ? { step: 'declareAttackers' as const } : {}),
  });
  let state = built.state;
  if (crowded) {
    for (const controller of [0, 1] as const) {
      const mine = state.battlefield.filter(
        (id) => lookupObject(state.objects, id)?.controller === controller,
      );
      const [tapped, upright] = mine;
      const gear = mine[8];
      const object = gear === undefined ? undefined : lookupObject(state.objects, gear);
      const host = controller === 0 ? tapped : upright;
      if (gear === undefined || object === undefined || host === undefined)
        throw new Error('missing attachment fixture');
      state = { ...state, objects: withObjects(state.objects, { [gear]: { ...object, attachedTo: host } }) };
    }
  }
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

function page(crowded = false, handSize = 7): string {
  const markup = renderToStaticMarkup(
    h(Shell, {
      mode: 'play',
      onSelectMode: () => undefined,
      children: h(
        'div',
        { className: 'mtg-play-route' },
        h(PlayView, {
          session: table(crowded, handSize),
          viewer: 0,
          names: ['You', 'Bot'],
          onChoose: () => undefined,
          autoPass: DEFAULT_AUTO_PASS,
          onAutoPass: () => undefined,
          onYield: () => undefined,
          onUndo: () => undefined,
          canUndo: true,
          passStop: { where: 'Go to combat', skips: null, text: 'Go to combat', name: 'Go to combat' },
        }),
      ),
    }),
  );
  const staged = markup
    .replace('data-rail="open"', 'data-rail="shut"')
    .replace('data-ask="open"', 'data-ask="shut"');
  if (staged === markup || staged.includes('="open"')) {
    throw new Error('the mat did not carry both columns open, so the shut state cannot be written onto it');
  }
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover"><title>Landscape safe area</title><style>${uiStyleSheet()}</style></head><body><div id="root">${staged}</div></body></html>`;
}

const MEASURE = `(() => {
  const round = (value) => Math.round(value * 100) / 100;
  const probe = document.createElement('div');
  probe.style.cssText = 'position: fixed; padding: env(safe-area-inset-top) env(safe-area-inset-right) env(safe-area-inset-bottom) env(safe-area-inset-left);';
  document.body.append(probe);
  const read = getComputedStyle(probe);
  const insets = {
    top: parseFloat(read.paddingTop),
    right: parseFloat(read.paddingRight),
    bottom: parseFloat(read.paddingBottom),
    left: parseFloat(read.paddingLeft),
  };
  probe.remove();
  const box = (node) => {
    const rect = node.getBoundingClientRect();
    const seen = { left: rect.left, top: rect.top, right: rect.right, bottom: rect.bottom };
    for (let parent = node.parentElement; parent !== null; parent = parent.parentElement) {
      const style = getComputedStyle(parent);
      const clip = parent.getBoundingClientRect();
      if (style.overflowX !== 'visible') {
        seen.left = Math.max(seen.left, clip.left);
        seen.right = Math.min(seen.right, clip.right);
      }
      if (style.overflowY !== 'visible') {
        seen.top = Math.max(seen.top, clip.top);
        seen.bottom = Math.min(seen.bottom, clip.bottom);
      }
    }
    return { left: round(seen.left), top: round(seen.top), right: round(seen.right), bottom: round(seen.bottom) };
  };
  const mat = document.querySelector('.mtg-board');
  const handBody = document.querySelector(".mtg-board__side[data-seat='you'] > .mtg-zone[data-tone='rail'] > .mtg-zone__body");
  const handFaces = [...handBody.querySelectorAll('.mtg-slot[data-slot=hand] > .mtg-card')];
  const tray = handBody.getBoundingClientRect();
  const handCenter = () => (handFaces[0].getBoundingClientRect().left + handFaces.at(-1).getBoundingClientRect().right) / 2;
  const bounds = (selector) => {
    const { left, right } = document.querySelector(selector).getBoundingClientRect();
    return { left: round(left), right: round(right) };
  };
  const drawn = (node) => {
    const seen = box(node);
    return seen.right > seen.left && seen.bottom > seen.top && getComputedStyle(node).visibility !== 'hidden';
  };
  const named = (node) => (node.getAttribute('aria-label') ?? node.textContent ?? '').trim().slice(0, 40);
  // Exercise loaded-art layout without depending on the ignored art cache.
  const miniatures = [...document.querySelectorAll(".mtg-board__spells > .mtg-attach > .mtg-slot > .mtg-card[data-size='board']")]
    .map((face) => {
      const art = face.querySelector('[data-region=art]');
      art.dataset.artState = 'ready';
      const title = face.querySelector('[data-region=title]');
      const frame = face.getBoundingClientRect();
      const window = art.getBoundingClientRect();
      const artStyle = getComputedStyle(art);
      const vertical = face.parentElement.dataset.tapped !== 'true';
      const type = face.querySelector('[data-region=type]')?.getBoundingClientRect();
      const renderedType = type && type.width > 0 && type.height > 0 ? type : null;
      const last = renderedType ?? window;
      return {
        titleHeight: title.getBoundingClientRect().height,
        artHeight: vertical ? window.height : window.width,
        artRatio: parseFloat(artStyle.width) / parseFloat(artStyle.height),
        trailing: round(vertical ? frame.bottom - last.bottom : last.left - frame.left),
      };
    });
  const handOffset = round(handCenter() - (tray.left + tray.right) / 2);
  const firstReachable = handFaces[0].getBoundingClientRect().left >= tray.left - 0.5;
  handBody.scrollLeft = handBody.scrollWidth;
  const lastReachable = handFaces.at(-1).getBoundingClientRect().right <= tray.right + 0.5;
  const handScroll = handBody.scrollLeft;
  handBody.scrollLeft = 0;
  return {
    viewport: [window.innerWidth, window.innerHeight],
    insets,
    handOffset, firstReachable, lastReachable, handScroll,
    miniatures,
    textSizeAdjust: getComputedStyle(document.documentElement).getPropertyValue('text-size-adjust'),
    mat: mat === null ? null : box(mat),
    lanes: bounds('.mtg-board__lanes'),
    handRow: bounds(".mtg-board__side[data-seat='you'] .mtg-zone[data-tone='rail']"),
    handTop: document.querySelector(".mtg-board__side[data-seat='you'] .mtg-zone[data-tone='rail']").getBoundingClientRect().top,
    podsBottom: document.querySelector('.mtg-board__pods').getBoundingClientRect().bottom,
    pods: bounds('.mtg-board__pods'),
    rail: bounds('.mtg-board__rail'),
    vitals: [...document.querySelectorAll('.mtg-board__pods > .mtg-pod')].map((node) => {
      const rect = node.getBoundingClientRect();
      const chip = node.querySelector('.mtg-pod__chip');
      const label = chip.querySelector('.mtg-pod__chip-label');
      return { ...rect.toJSON(), text: node.innerText, handVisible: chip.getBoundingClientRect().height > 0,
        handClipped: label.scrollWidth > label.clientWidth,
        visible: node.contains(document.elementFromPoint((rect.left + rect.right) / 2, (rect.top + rect.bottom) / 2)) };
    }),
    priorityButtons: [...document.querySelectorAll('.mtg-priority .mtg-play__pass, .mtg-priority .mtg-undo')].map(node => ({
      name: named(node), height: node.getBoundingClientRect().height, width: node.getBoundingClientRect().width,
    })),
    permanents: [...document.querySelectorAll(".mtg-board__spells .mtg-slot[data-slot='play'] > .mtg-card[data-size='board'], .mtg-board__spells > .mtg-attach[data-holds='true']")].map((node) => {
      const rect = node.getBoundingClientRect();
      const visible = box(node);
      return { topTrim: round(visible.top - rect.top), bottomTrim: round(rect.bottom - visible.bottom), height: round(rect.height) };
    }),
    controls: mat === null ? [] : [...mat.querySelectorAll('button, [role="button"], select')]
      .filter(drawn)
      .map((node) => ({ name: named(node), ...box(node) })),
    hand: [...document.querySelectorAll(".mtg-board__side[data-seat='you'] .mtg-slot[data-slot='hand'] > .mtg-card")]
      .map((node) => box(node)),
    pageOverflowX: round(document.documentElement.scrollWidth - document.documentElement.clientWidth),
    pageOverflowY: round(document.documentElement.scrollHeight - document.documentElement.clientHeight),
  };
})()`;

interface Box {
  readonly left: number;
  readonly top: number;
  readonly right: number;
  readonly bottom: number;
}

interface Reading {
  readonly viewport: readonly [number, number];
  readonly insets: SafeAreaInsets;
  readonly handOffset: number;
  readonly firstReachable: boolean;
  readonly lastReachable: boolean;
  readonly handScroll: number;
  readonly miniatures: readonly {
    titleHeight: number;
    artHeight: number;
    artRatio: number;
    trailing: number;
  }[];
  readonly textSizeAdjust: string;
  readonly mat: Box | null;
  readonly lanes: Pick<Box, 'left' | 'right'>;
  readonly handRow: Pick<Box, 'left' | 'right'>;
  readonly handTop: number;
  readonly podsBottom: number;
  readonly pods: Pick<Box, 'left' | 'right'>;
  readonly rail: Pick<Box, 'left' | 'right'>;
  readonly vitals: readonly (Box & {
    readonly text: string;
    readonly handVisible: boolean;
    readonly handClipped: boolean;
    readonly visible: boolean;
  })[];
  readonly priorityButtons: readonly {
    readonly name: string;
    readonly height: number;
    readonly width: number;
  }[];
  readonly permanents: readonly {
    readonly topTrim: number;
    readonly bottomTrim: number;
    readonly height: number;
  }[];
  readonly controls: readonly (Box & { readonly name: string })[];
  readonly hand: readonly Box[];
  readonly pageOverflowX: number;
  readonly pageOverflowY: number;
}

describe('a phone held sideways keeps the table clear of its notch and its home bar', () => {
  browserIt(
    'paints the mat edge to edge and keeps controls and cards inside the safe area',
    async () => {
      const directory = await mkdtemp(join(tmpdir(), 'mtg-landscape-safe-area-'));
      const file = join(directory, 'board.html');
      const crowdedFile = join(directory, 'board-crowded.html');
      const sparseHandFile = join(directory, 'board-one-card.html');
      const overflowingHandFile = join(directory, 'board-large-hand.html');
      const openFile = join(directory, 'board-open.html');
      const bothFile = join(directory, 'board-both.html');
      const collapsed = page();
      await writeFile(file, collapsed, 'utf8');
      await writeFile(crowdedFile, page(true), 'utf8');
      await writeFile(sparseHandFile, page(false, 1), 'utf8');
      await writeFile(overflowingHandFile, page(false, 20), 'utf8');
      const openMarkup = collapsed.replace('data-rail="shut"', 'data-rail="open"');
      const bothMarkup = openMarkup.replace('data-ask="shut"', 'data-ask="open"');
      await writeFile(openFile, openMarkup, 'utf8');
      await writeFile(bothFile, bothMarkup, 'utf8');
      let chrome: Awaited<ReturnType<typeof launchChrome>> | null = null;
      let bodyError: unknown;
      try {
        chrome = await launchChrome(join(directory, 'chrome'));
        const at = async (
          width: number,
          height: number,
          safeArea: SafeAreaInsets,
          fixture = file,
        ): Promise<Reading> =>
          (await measurePage(
            chrome!.client,
            fixture,
            width,
            height,
            MEASURE,
            'landscape safe area',
            ".mtg-slot[data-slot='play'] > .mtg-card",
            true,
            { mobile: true, pointer: 'coarse', safeArea },
          )) as unknown as Reading;

        const portrait = await at(390, 844, NO_INSETS);
        expect(portrait.priorityButtons).toHaveLength(2);
        for (const button of portrait.priorityButtons) {
          expect(button.height, `${button.name}: portrait padding`).toBeLessThanOrEqual(48);
          expect(button.height, `${button.name}: portrait touch height`).toBeGreaterThanOrEqual(44);
          expect(button.width, `${button.name}: portrait touch width`).toBeGreaterThanOrEqual(44);
        }
        for (const [width, height, insets] of SIDEWAYS.flatMap(([w, h]) =>
          INSETS.map((insets) => [w, h, insets] as const),
        )) {
          const where = `${String(width)}x${String(height)} ${JSON.stringify(insets)}`;
          const reading = await at(width, height, insets);
          const crowded = await at(width, height, insets, crowdedFile);

          expect(reading.insets, `${where}: the browser did not apply the test insets`).toEqual(insets);
          expect(reading.textSizeAdjust, `${where}: the page lets the browser resize its text`).toBe('100%');

          const cameraGutter = Math.max(insets.left, insets.right, insets.top);
          const safe = {
            left: cameraGutter - SLACK_PX,
            right: width - cameraGutter + SLACK_PX,
            bottom: height - insets.bottom + SLACK_PX,
          };
          expect(reading.mat, `${where}: the mat should paint to the viewport edges`).toEqual({
            left: 0,
            top: 0,
            right: width,
            bottom: height,
          });
          expect(reading.lanes.right, `${where}: the lanes extend into the inset`).toBeLessThanOrEqual(
            safe.right,
          );
          expect(reading.vitals).toHaveLength(2);
          for (const vital of reading.vitals) {
            expect(vital.visible, `${where}: clipped vitals`).toBe(true);
            expect(vital.text, where).toContain('20');
            expect(vital.text, where).not.toContain('Turn');
            expect(vital.left, where).toBeGreaterThanOrEqual(safe.left);
            expect(vital.left, `${where}: life outside Pass column`).toBeGreaterThanOrEqual(
              reading.pods.left - SLACK_PX,
            );
            expect(vital.right, `${where}: life outside Pass column`).toBeLessThanOrEqual(
              reading.pods.right + SLACK_PX,
            );
          }
          expect(reading.priorityButtons).toHaveLength(2);
          for (const button of reading.priorityButtons) {
            expect(button.height, `${where}: ${button.name} touch floor`).toBeGreaterThanOrEqual(44);
            expect(button.height, `${where}: ${button.name} excess padding`).toBeLessThanOrEqual(46);
          }
          for (const board of [reading, crowded]) {
            expect(board.handRow, `${where}: hand edges do not align with the battlefield`).toEqual(
              board.lanes,
            );
            expect(board.pods.right, `${where}: controls overlap the hand`).toBeLessThanOrEqual(
              board.handRow.left + SLACK_PX,
            );
          }
          if (width === 844 && height === 340 && insets.left !== insets.right) {
            const sparse = await at(width, height, insets, sparseHandFile);
            const overflowing = await at(width, height, insets, overflowingHandFile);
            for (const hand of [sparse, reading]) {
              expect
                .soft(Math.abs(hand.handOffset), `${where}: fitting hand isn't centered`)
                .toBeLessThanOrEqual(1);
            }
            expect
              .soft(reading.lanes.right, `${where}: unused width beyond the lanes`)
              .toBeCloseTo(width - cameraGutter, 0);
            expect.soft(overflowing.handScroll, `${where}: large hand does not scroll`).toBeGreaterThan(0);
            expect
              .soft(
                overflowing.firstReachable && overflowing.lastReachable,
                `${where}: overflow hides an end card`,
              )
              .toBe(true);
            for (const hand of [sparse, overflowing]) {
              expect(hand.handRow, `${where}: sparse or overflowing hand is misaligned`).toEqual(hand.lanes);
            }
            expect(crowded.podsBottom, `${where}: controls overlap the hand`).toBeLessThan(crowded.handTop);
          }
          expect(reading.permanents.length, `${where}: no battlefield faces measured`).toBeGreaterThan(0);
          expect(crowded.permanents.length, `${where}: missing crowded battlefield faces or trays`).toBe(20);
          expect(reading.miniatures.length).toBeGreaterThan(0);
          for (const miniature of [...reading.miniatures, ...crowded.miniatures]) {
            expect.soft(miniature.titleHeight, `${where}: missing title`).toBeGreaterThan(0);
            expect.soft(miniature.artHeight, `${where}: collapsed art`).toBeGreaterThan(0);
            expect.soft(miniature.artRatio, `${where}: standard art window`).toBeCloseTo(578 / 380, 1);
            expect.soft(miniature.trailing, `${where}: art stays inside the trim`).toBeGreaterThanOrEqual(0);
          }
          for (const permanent of [...reading.permanents, ...crowded.permanents]) {
            expect.soft(permanent.height, `${where}: collapsed battlefield face`).toBeGreaterThan(30);
            expect
              .soft(permanent.topTrim + permanent.bottomTrim, `${where}: vertical card clipping`)
              .toBeLessThanOrEqual(1);
          }

          const open = await at(width, height, insets, openFile);
          for (const vital of open.vitals) {
            expect(vital.left, `${where}: expanded-panel vitals enter the edge`).toBeGreaterThanOrEqual(
              safe.left,
            );
          }
          expect(open.rail.right, `${where}: open panel extends into the inset`).toBeLessThanOrEqual(
            safe.right,
          );
          expect(open.lanes.right, `${where}: open panel overlays the battlefield`).toBeLessThanOrEqual(
            open.rail.left + SLACK_PX,
          );
          expect(open.handRow.right, `${where}: open panel overlays the hand`).toBeLessThanOrEqual(
            open.rail.left + SLACK_PX,
          );
          expect(open.handRow.right, `${where}: hand doesn't make room for the open panel`).toBeLessThan(
            reading.handRow.right,
          );
          const both = await at(width, height, insets, bothFile);
          expect(both.handRow.right, `${where}: open details and panel overlay the hand`).toBeLessThanOrEqual(
            both.rail.left + SLACK_PX,
          );

          expect(reading.controls.length, `${where}: the mat drew no control to check`).toBeGreaterThan(3);
          for (const control of reading.controls) {
            expect(control.left, `${where}: ${control.name} starts under the notch`).toBeGreaterThanOrEqual(
              safe.left,
            );
            expect(control.right, `${where}: ${control.name} ends under the far corner`).toBeLessThanOrEqual(
              safe.right,
            );
            expect(control.bottom, `${where}: ${control.name} ends under the home bar`).toBeLessThanOrEqual(
              safe.bottom,
            );
          }
          expect(reading.hand.length, `${where}: the hand drew no card`).toBeGreaterThan(0);
          for (const card of reading.hand) {
            expect(card.left, `${where}: a hand card starts under the notch`).toBeGreaterThanOrEqual(
              safe.left,
            );
            expect(card.right, `${where}: a hand card ends under the notch`).toBeLessThanOrEqual(safe.right);
            expect(card.bottom, `${where}: a hand card ends under the home bar`).toBeLessThanOrEqual(
              safe.bottom,
            );
          }
          expect(reading.pageOverflowX, `${where}: the page scrolls sideways`).toBeLessThanOrEqual(SLACK_PX);
          expect(reading.pageOverflowY, `${where}: the page scrolls past the home bar`).toBeLessThanOrEqual(
            SLACK_PX,
          );
          if (width === 852 && insets.left === 59 && insets.right === 59) {
            for (const richer of [
              `const counter = document.createElement('div'); counter.className = 'mtg-pod__counters'; counter.textContent = 'Poison 1'; pod.append(counter);`,
              `const button = document.createElement('button'); for (const attr of pod.attributes) button.setAttribute(attr.name, attr.value); button.append(...pod.childNodes); pod.replaceWith(button);`,
            ]) {
              const fallback = (await measurePage(
                chrome.client,
                file,
                width,
                height,
                `(() => {
                const pod = document.querySelector('.mtg-board__pods > .mtg-pod');
                ${richer}
                return ${MEASURE};
              })()`,
                'interactive or counter-bearing vitals',
                '.mtg-slot[data-slot=play] > .mtg-card',
                true,
                { mobile: true, pointer: 'coarse', safeArea: insets },
              )) as unknown as Reading;
              for (const vital of fallback.vitals) {
                expect(vital.visible).toBe(true);
                expect(vital.left, 'rich vitals must stay inboard').toBeGreaterThanOrEqual(safe.left);
              }
            }
          }
        }
      } catch (error) {
        bodyError = error;
      }

      const cleanupErrors: Error[] = [];
      if (chrome !== null) {
        try {
          await shutdownChrome(chrome);
        } catch (error) {
          cleanupErrors.push(error instanceof Error ? error : new Error(String(error)));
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
          `landscape safe area Chrome run or cleanup failed: ${cleanupErrors.map((error) => error.message).join('; ')}`,
        );
      }
    },
    120_000,
  );
});
