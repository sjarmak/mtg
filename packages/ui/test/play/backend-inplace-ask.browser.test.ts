// @vitest-environment node
/**
 * A Forge question after a press on a held card is answered where the player is
 * looking, with the ask column shut, inside the real Play shell, on a desktop
 * and on a phone held either way.
 *
 * Both positions are the shapes installed Forge sent (mtg-lab issues 350 and
 * 351; see the entry). The entry scrolls the held card into view before
 * pressing it, as a thumb does. An option counts as drawn only when it lies
 * wholly inside the viewport and the flyout box, and is what a press at its
 * center hits.
 *
 * Before issues 350 and 351, no option was drawn anywhere, and the payment's
 * cast was canceled unasked. Before issue 352:
 *
 * | position             | viewport | options drawn | why                                  |
 * | -------------------- | -------- | ------------- | ------------------------------------ |
 * | Breeding Pool played | 390x844  | 0 of 2        | box at -258..-125, above the scroll  |
 * | Thragtusk payment    | 390x844  | 0 of 5        | box at -266..72, above the scroll    |
 * | Thragtusk payment    | 844x390  | 3 of 5        | one column clipped by a 223px box    |
 * | either               | 1440x900 | all           |                                      |
 *
 * After, every option is drawn at every size.
 */
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect } from 'vitest';
import { browserIt, launchChrome, measurePage, reason, shutdownChrome } from '../support/chrome';
import type { EmulatedDevice } from '../support/chrome';
import { livePage } from '../support/live-page';

const ENTRY = join(dirname(fileURLToPath(import.meta.url)), 'backend-inplace-ask-live-entry.ts');

interface Outcome {
  readonly moves: readonly string[];
  readonly ask: string | null;
  readonly drawn: readonly string[];
}

const SCENARIOS = [
  {
    scenario: 'shockland',
    first: 'ability-121-0',
    options: ['Pay 2 life for Breeding Pool to enter untapped', 'Have Breeding Pool enter tapped'],
  },
  {
    scenario: 'payment',
    first: 'ability-122-0',
    options: [
      'Activate Rofellos, Llanowar Emissary for {G}',
      'Activate Forest for {G} (1 of 2)',
      'Activate Forest for {G} (2 of 2)',
      'Activate Island for {U}',
      'Cancel mana payment',
    ],
  },
] as const;

const VIEWPORTS: readonly (readonly [string, number, number, EmulatedDevice])[] = [
  ['desktop', 1440, 900, {}],
  ['landscape phone', 844, 390, { mobile: true, pointer: 'coarse' }],
  ['portrait phone', 390, 844, { mobile: true, pointer: 'coarse' }],
];

const MEASURE = `(() => {
  const box = document.querySelector('.mtg-ask-flyout')?.getBoundingClientRect() ?? null;
  return {
    moves: globalThis.mtgInplace?.moves ?? [],
    ask: document.querySelector('.mtg-board')?.getAttribute('data-ask') ?? null,
    drawn: Array.from(document.querySelectorAll('.mtg-ask-flyout button'))
      .filter((button) => {
        const r = button.getBoundingClientRect();
        const inside = (outer) =>
          r.top >= outer.top - 0.5 && r.bottom <= outer.bottom + 0.5 &&
          r.left >= outer.left - 0.5 && r.right <= outer.right + 0.5;
        const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
        return box !== null && inside(box) &&
          inside({ top: 0, left: 0, bottom: innerHeight, right: innerWidth }) && button.contains(hit);
      })
      .map((button) => (button.getAttribute('aria-label') ?? button.textContent ?? '').trim()),
  };
})()`;

function page(html: string, scenario: string): string {
  // The column is shut the way a player leaves it, so the flyout is what is measured.
  return html.replace(
    '<div id="root"></div>',
    `<div id="root"></div><script>window.mtgScenario=${JSON.stringify(scenario)};try{localStorage.setItem('mtg.play.ask-column','shut')}catch{}</script>`,
  );
}

describe('a Forge question after a hand click, with the ask column shut', () => {
  browserIt(
    'draws the shockland choice and the payment in place, and never cancels the cast unasked',
    async () => {
      const directory = await mkdtemp(join(tmpdir(), 'mtg-backend-inplace-ask-'));
      const html = await livePage(ENTRY, 'Backend in-place ask');
      let chrome: Awaited<ReturnType<typeof launchChrome>> | null = null;
      let bodyError: unknown;
      try {
        chrome = await launchChrome(join(directory, 'chrome'));
        for (const { scenario, first, options } of SCENARIOS) {
          const file = join(directory, `${scenario}.html`);
          await writeFile(file, page(html, scenario), 'utf8');
          for (const [name, width, height, device] of VIEWPORTS) {
            const label = `${scenario} on ${name}`;
            const outcome = (await measurePage(
              chrome.client,
              file,
              width,
              height,
              MEASURE,
              label,
              "body[data-probe='done']",
              true,
              device,
            )) as unknown as Outcome;
            expect(outcome.ask, `${label}: the column is shut`).toBe('shut');
            expect(outcome.moves, `${label}: only the click was submitted`).toEqual([first]);
            for (const option of options) {
              expect(outcome.drawn, `${label}: ${option} is drawn`).toContain(option);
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
          cleanupErrors.push(error instanceof Error ? error : new Error(reason(error)));
        }
      }
      try {
        await rm(directory, { recursive: true, force: true });
      } catch (error) {
        cleanupErrors.push(error instanceof Error ? error : new Error(reason(error)));
      }
      if (bodyError !== undefined) {
        cleanupErrors.unshift(bodyError instanceof Error ? bodyError : new Error(reason(bodyError)));
      }
      if (cleanupErrors.length > 0) {
        throw new AggregateError(
          cleanupErrors,
          `in-place ask proof or cleanup failed: ${cleanupErrors.map((error) => error.message).join('; ')}`,
        );
      }
    },
    180_000,
  );
});
