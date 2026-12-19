// @vitest-environment node
/**
 * A full face's rules text is all inside its box, on every surface a full face
 * is drawn on, at desktop and phone sizes (mtg-lab issue 353).
 *
 * The arithmetic ladder (`rulesFitStep`) picks one size per card whatever the
 * box, and the box is `overflow-y: clip`, so a face the ladder read as fitting
 * lost its last line silently. `../../src/card/rules-fit.ts` measures the laid
 * out box and sets the type smaller until the text fits.
 *
 * Measured in chrome-headless-shell 1254 over `./live-rules-fit-entry.ts`,
 * rules box `scrollHeight - clientHeight`, worst face per surface, and the
 * smallest type the fit then set. The same at 1440x900 and 390x844, except the
 * gallery, which is one 366px column on the phone:
 *
 * | surface        | clipped before (ladder only)   | after | smallest type after |
 * | -------------- | ------------------------------ | ----- | ------------------- |
 * | draft 214px    | 4 of 8, Quarry Warden 56px     | 0     | 5.75px (Echo Mage)  |
 * | draft 244px    | 3 of 8, Quarry Warden 19px     | 0     | 9.7px               |
 * | gallery, desk  | Quarry Warden 45px             | 0     | 8.6px               |
 * | gallery, phone | Quarry Warden 23px             | 0     | 13.7px              |
 * | rail           | 2 of 8, Quarry Warden 25px     | 0     | 8.41px              |
 * | zoom, viewer   | 3 of 8, Echo Mage 16px         | 0     | 11.07px             |
 *
 * Over every face in the two generated sets and the 7,990 distinct printed
 * names in the committed catalogs, the same fit left nothing clipped on those
 * surfaces and shrank only the faces that had been clipped.
 *
 * Shock fits at its ladder size and keeps it: the fit never enlarges or
 * touches a face that already fits.
 *
 */
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect } from 'vitest';
import { livePage } from '../support/live-page';
import { browserIt, launchChrome, measurePage, shutdownChrome } from '../support/chrome';

const ENTRY = join(dirname(fileURLToPath(import.meta.url)), 'live-rules-fit-entry.ts');

const MEASURE = `(() => [...document.querySelectorAll('[data-surface]')].map((surface) => ({
  surface: surface.getAttribute('data-surface'),
  faces: [...surface.querySelectorAll('.mtg-card[data-size="full"]')].map((card) => {
    const panel = card.querySelector('[data-region="rules"]');
    const rules = panel?.querySelector('.mtg-card__rules-inset') ?? panel;
    const badge = card.querySelector('.mtg-card__pt')?.getBoundingClientRect();
    const panelRect = panel?.getBoundingClientRect();
    const frame = card.getBoundingClientRect();
    const trim = getComputedStyle(card);
    const title = card.querySelector('[data-region="title"]')?.getBoundingClientRect();
    const textBottom = rules?.getBoundingClientRect().bottom ?? Infinity;
    const overlapsBadge = badge !== undefined && rules != null && [...rules.querySelectorAll('.mtg-card__line')].some((line) => {
      const range = document.createRange();
      range.selectNodeContents(line);
      return [...range.getClientRects()].some((rect) =>
        rect.left < badge.right && rect.right > badge.left && rect.top < badge.bottom &&
          Math.min(rect.bottom, textBottom) > badge.top,
      );
    });
    return {
      name: card.querySelector('[data-region="title"] .mtg-card__name')?.textContent ?? card.getAttribute('aria-label'),
      width: Math.round(card.getBoundingClientRect().width),
      overlapsBadge,
      detachedBadge: badge !== undefined && panelRect !== undefined &&
        (badge.top >= panelRect.bottom || badge.bottom <= panelRect.bottom),
      footerGap: panelRect === undefined || card.querySelector('.mtg-card__shield') !== null ? 0 :
        frame.bottom - panelRect.bottom - parseFloat(trim.paddingBottom) - parseFloat(trim.borderBottomWidth),
      clipsTitle: title !== undefined && title.top < frame.top,
      overflow: rules == null ? 0 : Math.max(0, rules.scrollHeight - rules.clientHeight),
      font: rules == null ? 0 : parseFloat(getComputedStyle(rules).fontSize),
      shrunk: rules?.getAttribute('data-shrunk') === 'true',
    };
  }),
})))()`;

interface Face {
  readonly name: string;
  readonly width: number;
  readonly overlapsBadge: boolean;
  readonly detachedBadge: boolean;
  readonly footerGap: number;
  readonly clipsTitle: boolean;
  readonly overflow: number;
  readonly font: number;
  readonly shrunk: boolean;
}

interface Surface {
  readonly surface: string;
  readonly faces: readonly Face[];
}

const MINIATURES = `(() => [...document.querySelectorAll('[data-miniature]')].map((slot) => {
  const card = slot.querySelector('.mtg-card');
  const rules = card.querySelector('[data-region="rules"]');
  const style = getComputedStyle(rules);
  const art = card.querySelector('[data-region="art"]').getBoundingClientRect();
  const padding = parseFloat(style.paddingTop) + parseFloat(style.paddingBottom);
  return {
    width: Number(slot.getAttribute('data-miniature')),
    artRatio: art.width / art.height,
    font: parseFloat(style.fontSize),
    lines: Number(style.getPropertyValue('--visible-rules-lines')),
    textHeight: rules.querySelector('.mtg-card__rules-lines').getBoundingClientRect().height,
    leading: parseFloat(style.lineHeight),
    capacity: Math.floor((rules.clientHeight - padding + 0.1) / parseFloat(style.lineHeight)),
    visible: style.display !== 'none' && style.visibility !== 'hidden',
    overflow: card.scrollHeight - card.clientHeight,
  };
}))()`;

interface Miniature {
  readonly width: number;
  readonly artRatio: number;
  readonly font: number;
  readonly lines: number;
  readonly textHeight: number;
  readonly leading: number;
  readonly capacity: number;
  readonly visible: boolean;
  readonly overflow: number;
}

const NATIVE_ART = `(() => [...document.querySelectorAll('[data-native-art]')].map((probe) => {
  const card = probe.querySelector('.mtg-card');
  const art = card.querySelector('.mtg-art');
  const image = art.querySelector('img');
  const box = art.getBoundingClientRect();
  const picture = image.getBoundingClientRect();
  const style = getComputedStyle(art);
  const width = box.width - parseFloat(style.borderLeftWidth) - parseFloat(style.borderRightWidth);
  const height = box.height - parseFloat(style.borderTopWidth) - parseFloat(style.borderBottomWidth);
  const ratio = image.naturalWidth / image.naturalHeight;
  const frame = card.getBoundingClientRect();
  const panel = card.querySelector('[data-region="rules"]');
  const rules = panel?.querySelector('.mtg-card__rules-inset') ?? panel;
  return {
    size: probe.getAttribute('data-native-art'),
    ratio,
    frame: [frame.width, frame.height],
    bands: Math.max(Math.abs(width - picture.width), Math.abs(height - picture.height)),
    distortion: Math.abs(width / height - 578 / 380),
    fit: getComputedStyle(image).objectFit,
    scrollable: card.parentElement.scrollHeight > card.parentElement.clientHeight,
    rulesOverflow: rules == null ? 0 : rules.scrollHeight - rules.clientHeight,
  };
}))()`;

interface NativeArt {
  readonly size: string;
  readonly ratio: number;
  readonly frame: readonly [number, number];
  readonly bands: number;
  readonly distortion: number;
  readonly fit: string;
  readonly scrollable: boolean;
  readonly rulesOverflow: number;
}

const ORIGIN_FRAMES = `(() => [...document.querySelectorAll('[data-origin-probe]')].map((probe) => {
  const card = probe.querySelector('.mtg-card');
  const art = card.querySelector('.mtg-art');
  const image = art.querySelector('img');
  const rules = card.querySelector('[data-region="rules"]');
  const type = card.querySelector('[data-region="type"]');
  const style = getComputedStyle(art);
  const box = art.getBoundingClientRect();
  return {
    probe: probe.getAttribute('data-origin-probe'),
    origin: card.getAttribute('data-origin'),
    artOverlapsType: box.bottom > type.getBoundingClientRect().top + 0.5,
    ratio: (box.width - parseFloat(style.borderLeftWidth) - parseFloat(style.borderRightWidth)) /
      (box.height - parseFloat(style.borderTopWidth) - parseFloat(style.borderBottomWidth)),
    ready: image?.complete === true && image.naturalWidth > 0,
    firstGap: rules.querySelector('.mtg-card__line').getBoundingClientRect().top - rules.getBoundingClientRect().top,
    padding: parseFloat(getComputedStyle(rules).paddingTop),
    overflow: rules.scrollHeight - rules.clientHeight,
  };
}))()`;

interface OriginFrame {
  readonly probe: string;
  readonly origin: string | null;
  readonly artOverlapsType: boolean;
  readonly ratio: number;
  readonly ready: boolean;
  readonly firstGap: number;
  readonly padding: number;
  readonly overflow: number;
}

describe('full-face rules text fits its box', () => {
  browserIt(
    'keeps titles on one line and illustration windows uniform across loaded image shapes',
    async () => {
      const directory = await mkdtemp(join(tmpdir(), 'mtg-uniform-face-'));
      const file = join(directory, 'uniform-face.html');
      await writeFile(file, await livePage(ENTRY, 'Uniform card faces'), 'utf8');
      const chrome = await launchChrome(join(directory, 'chrome'));
      try {
        for (const [width, height] of [
          [390, 844],
          [844, 390],
          [1024, 1366],
          [1440, 900],
        ] as const) {
          const result = await measurePage(
            chrome.client,
            file,
            width,
            height,
            `(async () => {
              const faces = [...document.querySelectorAll('[data-native-art] .mtg-card, [data-origin-probe] .mtg-card, [data-hand-rules-probe] .mtg-card')];
              await Promise.all(faces.flatMap(face => [...face.querySelectorAll('img')].map(image => image.decode())));
              for (let frame = 0; frame < 4; frame++) await new Promise(requestAnimationFrame);
              return { failures: faces.flatMap(face => {
                const title = face.querySelector('.mtg-card__name');
                const art = face.querySelector('.mtg-art');
                const box = art.getBoundingClientRect();
                const style = getComputedStyle(art);
                const ratio = (box.width - parseFloat(style.borderLeftWidth) - parseFloat(style.borderRightWidth)) /
                  (box.height - parseFloat(style.borderTopWidth) - parseFloat(style.borderBottomWidth));
                const titleStyle = getComputedStyle(title);
                return Math.abs(ratio - 578 / 380) < 0.02 && titleStyle.whiteSpace === 'nowrap' &&
                  titleStyle.textOverflow === 'ellipsis' && title.getBoundingClientRect().height <= parseFloat(titleStyle.lineHeight) + 1
                  ? [] : [{ name: title.textContent, ratio, wrap: titleStyle.whiteSpace }];
              }) };
            })()`,
            'uniform card face regions',
            '[data-native-art]',
          );
          expect(result['failures'], `${String(width)}x${String(height)}`).toEqual([]);
        }
      } finally {
        await shutdownChrome(chrome);
        await rm(directory, { recursive: true, force: true });
      }
    },
    120_000,
  );

  browserIt(
    'keeps the painted battlefield frame even when no whole rules line fits',
    async () => {
      const directory = await mkdtemp(join(tmpdir(), 'mtg-battlefield-frame-'));
      const file = join(directory, 'board-frames.html');
      await writeFile(file, await livePage(ENTRY, 'Battlefield frames'), 'utf8');
      const chrome = await launchChrome(join(directory, 'chrome'));
      try {
        const reading = await measurePage(
          chrome.client,
          file,
          1440,
          900,
          `(async () => {
        const faces = [...document.querySelectorAll('[data-battlefield-frames] .mtg-slot > .mtg-card')];
        await Promise.all(faces.map(face => face.querySelector('img').decode()));
        for (let i = 0; i < 4; i++) await new Promise(requestAnimationFrame);
        return {
          count: faces.length,
          angles: [...new Set(faces.map(face => parseFloat(getComputedStyle(face).rotate) || 0))].sort((a, b) => a - b),
          foldedText: faces.filter(face => getComputedStyle(face.querySelector('.mtg-card__rules-lines')).visibility === 'hidden').length,
          uneven: faces.flatMap(face => {
            const style = getComputedStyle(face);
            const angle = parseFloat(style.rotate) || 0;
            const panel = face.querySelector('[data-region="rules"]');
            const plate = getComputedStyle(panel).visibility === 'visible' ? panel : face.querySelector('[data-region="type"]');
            const frame = face.getBoundingClientRect();
            const paper = plate.getBoundingClientRect();
            const bottom = angle > 0 ? paper.left - frame.left : angle < 0 ? frame.right - paper.right : frame.bottom - paper.bottom;
            const top = parseFloat(style.borderTopWidth) + parseFloat(style.paddingTop);
            return Math.abs(bottom - top) < 0.5 ? [] : [{ angle, top, bottom, name: face.getAttribute('aria-label') }];
          }),
        };
      })()`,
          'painted battlefield frames',
          '[data-battlefield-frames] .mtg-card',
        );
        expect(reading['count']).toBe(12);
        expect(reading['angles']).toEqual([-90, 0, 90]);
        expect(reading['foldedText']).toBe(6);
        expect(reading['uneven']).toEqual([]);
      } finally {
        await shutdownChrome(chrome);
        await rm(directory, { recursive: true, force: true });
      }
    },
    60_000,
  );

  browserIt(
    'keeps every line of long rules text inside the box at desktop and phone sizes',
    async () => {
      const directory = await mkdtemp(join(tmpdir(), 'mtg-rules-fit-'));
      const userDataDir = await mkdtemp(join(tmpdir(), 'mtg-rules-fit-chrome-'));
      const file = join(directory, 'rules-fit.html');
      await writeFile(file, await livePage(ENTRY, 'Rules fit'), 'utf8');
      const chrome = await launchChrome(userDataDir);
      try {
        const handRules = await measurePage(
          chrome.client,
          file,
          1440,
          900,
          `(async () => {
            const slots = [...document.querySelectorAll('[data-hand-rules-probe] .mtg-slot')];
            await Promise.all(slots.map(slot => slot.querySelector('img').decode()));
            const measurements = [];
            for (const zoom of [1, 1.1]) {
              document.querySelector('[data-hand-rules-probe]').style.zoom = zoom;
              for (const width of [124, 122, 121, 118, 117, 88, 117, 118, 121, 122, 124]) {
                for (const slot of slots) slot.style.width = width + 'px';
                for (let frame = 0; frame < 4; frame++) await new Promise(requestAnimationFrame);
                for (const slot of slots) {
                  const rules = slot.querySelector('[data-region="rules"]');
                  if (getComputedStyle(rules).visibility !== 'visible' || rules.clientHeight < 9) {
                    measurements.push({ width, zoom, name: slot.querySelector('.mtg-card__name').textContent });
                  }
                }
              }
            }
            return { measurements };
          })()`,
          'responsive desktop hand rules',
          '[data-hand-rules-probe] .mtg-card',
        );
        expect(handRules['measurements']).toEqual([]);
        for (const [width, height] of [
          [1440, 900],
          [390, 844],
          [912, 420],
        ] as const) {
          const surfaces = (await measurePage(
            chrome.client,
            file,
            width,
            height,
            MEASURE,
            `rules fit at ${String(width)}x${String(height)}`,
            '.mtg-card[data-size="full"]',
          )) as unknown as readonly Surface[];
          expect(surfaces.length, 'every surface mounted').toBe(7);
          const covered = surfaces.flatMap(({ surface, faces }) =>
            faces
              .filter((face) => face.overlapsBadge)
              .map(
                (face) =>
                  `${surface}: ${face.name} (${String(face.overflow)}px overflow at ${String(face.font)}px)`,
              ),
          );
          expect(covered, `${String(width)}px viewport: the P/T badge covers rules text`).toEqual([]);
          for (const { surface, faces } of surfaces) {
            expect(faces.length, `${surface} drew every face`).toBe(8);
            if (surface === 'narrow') expect(faces.map((face) => face.width)).toEqual(Array(8).fill(119));
            const shock = faces.find((face) => face.name === 'Shock');
            expect(
              faces.filter((face) => face.detachedBadge).map((face) => face.name),
              surface,
            ).toEqual([]);
            expect(
              faces.filter((face) => face.clipsTitle).map((face) => face.name),
              surface,
            ).toEqual([]);
            const withFooterGap = faces
              .filter((face) => Math.abs(face.footerGap) > 0.5)
              .map((face) => face.name);
            expect(withFooterGap, `${surface}: rules panels end at the frame trim`).toEqual([]);
            const clipped = faces
              .filter((face) => face.overflow > 0.5)
              .map((face) => `${face.name} ${String(face.overflow)}px at ${String(face.font)}px`);
            expect(clipped, `${surface} at ${String(width)}px wide clips rules text`).toEqual([]);
            for (const face of faces) expect(face.font, `${surface}: ${face.name}`).toBeGreaterThan(0);
            if (surface !== 'narrow') {
              expect(shock?.shrunk, `${surface}: a face that fits keeps its ladder size`).toBe(false);
            }
          }
          const shrunk = surfaces
            .flatMap(({ faces }) => faces)
            .filter((face) => face.shrunk && face.width >= 200);
          expect(shrunk.length, 'the long faces were the ones made to fit').toBeGreaterThan(0);
          for (const face of shrunk) {
            expect(face.font, `${face.name} stays above half its sheet size`).toBeGreaterThan(4.5);
          }
          const miniatures = (await measurePage(
            chrome.client,
            file,
            width,
            height,
            MINIATURES,
            'native art miniatures',
            '[data-miniature]',
          )) as unknown as readonly Miniature[];
          expect(miniatures).toHaveLength(3);
          for (const miniature of miniatures) {
            expect(miniature.artRatio, `${String(miniature.width)}px art`).toBeCloseTo(578 / 380, 1);
            expect(miniature.font).toBeGreaterThanOrEqual(9);
            expect(miniature.overflow).toBeLessThanOrEqual(1);
            if (miniature.visible) {
              expect(miniature.lines).toBeGreaterThanOrEqual(1);
              expect(miniature.lines).toBeLessThanOrEqual(miniature.capacity);
              expect(miniature.textHeight).toBeLessThanOrEqual(miniature.lines * miniature.leading + 0.1);
            }
          }
          expect(miniatures.find((face) => face.width === 48)?.lines).toBe(1);
          expect(miniatures.find((face) => face.width === 88)?.visible).toBe(true);
          expect(miniatures.find((face) => face.width === 124)?.lines).toBeGreaterThan(1);
          const origins = (await measurePage(
            chrome.client,
            file,
            width,
            height,
            ORIGIN_FRAMES,
            'official reduced and custom walker frames',
            '[data-origin-probe]',
          )) as unknown as readonly OriginFrame[];
          expect(origins).toHaveLength(3);
          for (const frame of origins) {
            const official = frame.probe.startsWith('official');
            expect(frame.origin).toBe(official ? 'official' : null);
            expect(frame.artOverlapsType, frame.probe).toBe(false);
            expect(frame.overflow, frame.probe).toBeLessThanOrEqual(1);
            if (official) expect(frame.firstGap).toBeLessThanOrEqual(frame.padding + 1);
            if (frame.probe === 'official-false') {
              expect(frame.ready).toBe(true);
              expect(frame.ratio).toBeCloseTo(578 / 380, 2);
            }
          }
        }
        for (const [width, height] of [
          [1440, 900],
          [390, 844],
          [844, 390],
          [1024, 1366],
        ] as const) {
          const illustrations = (await measurePage(
            chrome.client,
            file,
            width,
            height,
            NATIVE_ART,
            'different native illustration shapes including the short-screen rail',
            '[data-native-art]',
          )) as unknown as readonly NativeArt[];
          expect(illustrations).toHaveLength(12);
          for (const illustration of illustrations) {
            const at = `${String(width)}x${String(height)} ${illustration.size} ${String(illustration.ratio)} art`;
            expect(illustration.bands, `${at}: no unpainted window bands`).toBeLessThanOrEqual(0.5);
            expect(illustration.distortion, `${at}: standard window proportions`).toBeLessThan(0.01);
            expect(illustration.fit, `${at}: fills the window without distortion`).toBe('cover');
            if (illustration.size === 'rail') {
              expect(illustration.rulesOverflow, `${at}: complete rules text`).toBeLessThanOrEqual(1);
              if (height === 390) expect(illustration.scrollable, `${at}: rail can scroll`).toBe(true);
            }
            if (illustration.size !== 'art') {
              const expectedWidth =
                illustration.size === 'rail' ? 269 : illustration.size === 'full' ? 244 : 124;
              expect(illustration.frame[0], `${at}: uniform frame width`).toBeCloseTo(expectedWidth, 0);
              expect(illustration.frame[1], `${at}: uniform frame height`).toBeCloseTo(
                (expectedWidth * 88) / 63,
                0,
              );
            }
          }
        }
      } finally {
        await shutdownChrome(chrome);
        await rm(directory, { recursive: true, force: true });
        await rm(userDataDir, { recursive: true, force: true });
      }
    },
    120_000,
  );
});
