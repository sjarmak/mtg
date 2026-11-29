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

describe('full-face rules text fits its box', () => {
  browserIt(
    'keeps every line of long rules text inside the box at desktop and phone sizes',
    async () => {
      const directory = await mkdtemp(join(tmpdir(), 'mtg-rules-fit-'));
      const userDataDir = await mkdtemp(join(tmpdir(), 'mtg-rules-fit-chrome-'));
      const file = join(directory, 'rules-fit.html');
      await writeFile(file, await livePage(ENTRY, 'Rules fit'), 'utf8');
      const chrome = await launchChrome(userDataDir);
      try {
        for (const [width, height] of [
          [1440, 900],
          [390, 844],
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
          expect(surfaces.length, 'every surface mounted').toBe(6);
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
            expect(shock?.shrunk, `${surface}: a face that fits keeps its ladder size`).toBe(false);
          }
          const shrunk = surfaces.flatMap(({ faces }) => faces).filter((face) => face.shrunk);
          expect(shrunk.length, 'the long faces were the ones made to fit').toBeGreaterThan(0);
          for (const face of shrunk) {
            expect(face.font, `${face.name} stays above half its sheet size`).toBeGreaterThan(4.5);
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
