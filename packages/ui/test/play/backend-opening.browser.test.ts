import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect } from 'vitest';
import { browserIt, launchChrome, measurePage, shutdownChrome } from '../support/chrome';
import { livePage } from '../support/live-page';

interface Reading {
  readonly opening: boolean;
  readonly details: string;
  readonly choices: readonly string[];
  readonly overlap: boolean;
  readonly besideHand: boolean;
  readonly handVisible: boolean;
  readonly commanderPresent: boolean;
  readonly commanderClear: boolean;
}

const MEASURE = `(async () => {
  const pause = () => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
  const buttons = () => [...document.querySelectorAll('button')];
  const click = text => buttons().find(button => (button.getAttribute('aria-label') ?? button.textContent).trim() === text).click();
  const readings = [];
  for (const opening of [true, false]) {
    for (const details of ['open', 'shut']) {
      if (document.querySelector('.mtg-board').dataset.ask !== details) {
        click('Game details'); await pause();
      }
      const box = selector => document.querySelector(selector).getBoundingClientRect();
      const hand = box('.mtg-board__side[data-seat="you"] > .mtg-zone[data-tone="rail"]');
      const pass = box('.mtg-priority');
      const graveyard = box('.mtg-browser[data-seat="you"][data-zone="graveyard"]');
      const commander = document.querySelector('.mtg-board__side[data-seat="you"] .mtg-command .mtg-card');
      const commanderBox = commander?.getBoundingClientRect();
      const overlap = rect => rect.width > 0 && rect.height > 0 && Math.min(rect.right,graveyard.right) > Math.max(rect.left,graveyard.left) + 1 && Math.min(rect.bottom,graveyard.bottom) > Math.max(rect.top,graveyard.top) + 1;
      const choices = buttons().filter(button => /^(Keep this hand|Take a mulligan)$/.test(button.textContent)).filter(button => {
        const rect = button.getBoundingClientRect();
        return rect.width > 0 && rect.top >= hand.top - 160 && rect.bottom <= hand.top && rect.top >= 0 &&
          button.contains(document.elementFromPoint(rect.left+rect.width/2,rect.top+rect.height/2));
      }).map(button => button.textContent);
      readings.push({ opening, details, choices,
        overlap: [...document.querySelectorAll('.mtg-pod[data-seat="you"] .mtg-pod__chip,.mtg-pod[data-seat="you"] .mtg-pod__life')].some(node => overlap(node.getBoundingClientRect())),
        besideHand: pass.left >= hand.right - 1 && pass.top >= hand.top && pass.bottom <= hand.bottom + 1,
        handVisible: hand.top >= 0 && hand.bottom <= innerHeight && hand.height >= 150,
        commanderPresent: commander !== null,
        commanderClear: !commander || (commanderBox.height > 0 && commander.contains(document.elementFromPoint(commanderBox.left+commanderBox.width/2,commanderBox.top+commanderBox.height/2))),
      });
    }
    if (opening) { click('Keep this hand'); await pause(); }
  }
  return readings;
})()`;

browserIt(
  'groups Forge opening choices and turn-one status with the portrait hand, with details open or shut',
  async () => {
    const directory = await mkdtemp(join(tmpdir(), 'mtg-backend-opening-'));
    let chrome: Awaited<ReturnType<typeof launchChrome>> | undefined;
    try {
      const html = await livePage(
        fileURLToPath(new URL('./backend-opening-live-entry.ts', import.meta.url)),
        'Forge opening hand',
      );
      chrome = await launchChrome(join(directory, 'chrome'));
      for (const commander of [false, true]) {
        const file = join(directory, `opening-${String(commander)}.html`);
        await writeFile(
          file,
          html.replace(
            '<div id="root"></div>',
            `<div id="root"></div><script>window.commander=${String(commander)};localStorage.setItem('mtg.play.ask-column','open')</script>`,
          ),
        );
        for (const [width, height] of [
          [390, 844],
          [390, 763],
          [360, 780],
        ] as const) {
          const label = `${String(width)}x${String(height)} commander ${String(commander)}`;
          const readings = (await measurePage(
            chrome.client,
            file,
            width,
            height,
            MEASURE,
            label,
            '.mtg-choices button',
            true,
            { mobile: true, pointer: 'coarse' },
          )) as unknown as readonly Reading[];
          expect(readings, label).toHaveLength(4);
          for (const reading of readings) {
            const state = `${label}, opening ${String(reading.opening)}, details ${reading.details}`;
            expect(reading.overlap, `${state}: status clears Graveyard`).toBe(false);
            expect(reading.besideHand, `${state}: Pass stays beside hand`).toBe(true);
            expect(reading.handVisible, `${state}: hand remains visible`).toBe(true);
            expect(reading.commanderPresent, `${state}: expected command zone`).toBe(commander);
            expect(reading.commanderClear, `${state}: commander remains uncovered`).toBe(true);
            expect(reading.choices, `${state}: both choices sit above the hand`).toEqual(
              reading.opening ? ['Keep this hand', 'Take a mulligan'] : [],
            );
          }
        }
      }
    } finally {
      try {
        if (chrome !== undefined) await shutdownChrome(chrome);
      } finally {
        await rm(directory, { recursive: true, force: true });
      }
    }
  },
  120_000,
);
