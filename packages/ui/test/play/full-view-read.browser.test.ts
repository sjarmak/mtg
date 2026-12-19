import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect } from 'vitest';
import { livePage } from '../support/live-page';
import { browserIt, launchChrome, measurePage, shutdownChrome } from '../support/chrome';

const ENTRY = fileURLToPath(new URL('./full-view-read-live-entry.ts', import.meta.url));

interface Reading {
  readonly name: string;
  readonly width: number;
  readonly font: number;
  readonly textOverflow: number;
  readonly insetOverflow: number;
  readonly nameOverflow: number;
  readonly faceOverflow: number;
  readonly outside: boolean;
}

describe('the enlarged card is a reading surface', () => {
  browserIt(
    'scales sparse and dense printed text with the face without losing rules or viewport edges',
    async () => {
      const directory = await mkdtemp(join(tmpdir(), 'mtg-fullview-read-'));
      const chrome = await launchChrome(join(directory, 'chrome'));
      try {
        const file = join(directory, 'reading.html');
        await writeFile(file, await livePage(ENTRY, 'Enlarged card reading'));
        for (const [width, height] of [
          [393, 852],
          [852, 393],
          [844, 320],
          [1194, 834],
          [834, 1194],
          [1440, 900],
        ]) {
          const measured = await measurePage(
            chrome.client,
            file,
            width!,
            height!,
            `(() => ({
            faces: [...document.querySelectorAll('.mtg-fullview')].map(dialog => {
              const card = dialog.querySelector('.mtg-card');
              const text = card.querySelector('.mtg-card__text');
              const inset = text.querySelector('.mtg-card__rules-inset') ?? text;
              const name = card.querySelector('.mtg-card__name');
              const r = card.getBoundingClientRect();
              return {name: dialog.getAttribute('aria-label'), width: r.width,
                font: parseFloat(getComputedStyle(inset).fontSize),
                textOverflow: Math.max(0, text.scrollHeight - text.clientHeight),
                insetOverflow: Math.max(0, inset.scrollHeight - inset.clientHeight),
                nameOverflow: Math.max(0, name.scrollWidth - name.clientWidth, name.scrollHeight - name.clientHeight),
                faceOverflow: Math.max(0, card.scrollHeight - card.clientHeight),
                outside: r.left < 0 || r.top < 0 || r.right > innerWidth || r.bottom > innerHeight};
            })
          }))()`,
            'enlarged card reading',
            '.mtg-fullview .mtg-card',
          );
          const faces = measured['faces'] as readonly Reading[];
          expect(faces).toHaveLength(7);
          for (const face of faces) {
            const where = `${String(width)}x${String(height)}: ${face.name}`;
            expect(face.font, `${where}: enlarged rules still use thumbnail type`).toBeGreaterThanOrEqual(
              face.width * 0.032,
            );
            expect(face.textOverflow, `${where}: rules clipped`).toBeLessThanOrEqual(1);
            expect(face.insetOverflow, `${where}: inset rules clipped`).toBeLessThanOrEqual(1);
            expect(face.nameOverflow, `${where}: name clipped`).toBeLessThanOrEqual(1);
            expect(face.faceOverflow, `${where}: face clipped`).toBeLessThanOrEqual(1);
            expect(face.outside, `${where}: face leaves viewport`).toBe(false);
          }
          const sparse = faces.at(-1)!;
          if (sparse.width >= 350) expect(sparse.font).toBeGreaterThanOrEqual(15.6);
        }
      } finally {
        await shutdownChrome(chrome);
        await rm(directory, { recursive: true, force: true });
      }
    },
    120_000,
  );
});
