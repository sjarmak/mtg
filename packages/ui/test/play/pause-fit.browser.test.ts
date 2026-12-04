// @vitest-environment node
/**
 * Issue 362: combat pauses show their sentence and Continue whole in the left
 * column or its flyout. Stack pauses instead keep Continue on the board and
 * their sentence in an accessible status, without a blocking panel, following
 * The playtester's November 29 request to watch the bot play rather than a popup.
 * Both contracts apply to kernel and Forge tables.
 *
 * Each case mounts `./stack-hold-entry.ts` inside the app's `Shell`, stands the
 * table at a pause, and measures it with the ask column open and then shut, at
 * the five sizes below. A finger is emulated on the two phone sizes, because
 * the column's shut strip and the flyout behave differently under one.
 *
 * Measured on 2026-11-27 with chrome-headless-shell 1254. Desktop sizes and the
 * portrait phone were already whole: the column is 157px at 1024x768 and 176px
 * at 1280x800 and 1440x900, where Continue is 81.6px. The report that opened
 * the issue came from a page without the `Shell`, whose column was an unstyled
 * 88px. What was broken, for both kinds of pause:
 *
 * | where                | before                                                                  | after                                          |
 * | -------------------- | ----------------------------------------------------------------------- | ---------------------------------------------- |
 * | 844x390, shut, both  | the strip's word Continue is 47px in a 40px button, 3.5px out each side | the word Paused alone, 39.8px in a 48px button |
 * | 844x390, shut, Forge | no flyout: the sentence is behind a press, and a stack hold ends        | the flyout opens itself, as on a kernel table  |
 * | 390x844, shut, Forge | the same: no flyout                                                     | the flyout opens itself                        |
 * | 844x390, open, both  | the sentence is display: none (hidden as a priority restatement)        | drawn, two to four lines                       |
 * | 844x390, open, both  | the title is one line, and Attackers declared ends in an ellipsis       | wraps to a second line, whole                  |
 * | 844x390, open, Forge | the panel gets 52px and Continue ends 25px below its clipped edge       | panel 142.4px, Continue 5px inside it          |
 *
 * The measurements above document the original panel fix. The stack cases now
 * verify the intentional on-board contract from 8488a482ac; they do not claim
 * a visible summary pill, which is separate follow-up work.
 *
 * No art: nothing here reads `out/art/`.
 */
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { describe, expect } from 'vitest';
import { CONTINUE_LABEL } from '../../src/routes/play/rail';
import { browserIt, cleanupTarget, launchChrome, shutdownChrome } from '../support/chrome';
import { livePage } from '../support/live-page';

const ENTRY = join(dirname(fileURLToPath(import.meta.url)), 'stack-hold-entry.ts');

let pending: Promise<string> | null = null;
function builtPage(): Promise<string> {
  pending ??= livePage(ENTRY, 'Pause fit');
  return pending;
}

const VIEWPORTS = [
  { width: 1024, height: 768, finger: false },
  { width: 1280, height: 800, finger: false },
  { width: 1440, height: 900, finger: false },
  { width: 390, height: 844, finger: true },
  { width: 844, height: 390, finger: true },
] as const;

/** left, right, top, bottom */
type Box = readonly [number, number, number, number];

interface Reading {
  readonly ask: string | null;
  readonly onBoard: {
    readonly button: Box;
    readonly holder: Box;
    readonly viewport: Box;
    readonly sentence: string;
    readonly hit: boolean;
    readonly blockingPanel: boolean;
  } | null;
  readonly panel: {
    readonly box: Box;
    readonly holder: Box;
    readonly button: Box;
    readonly sentenceShown: boolean;
    readonly sentenceInk: Box;
    readonly sentenceOverflow: number;
    readonly titleOverflow: number;
  } | null;
  readonly alert: { readonly button: Box; readonly words: readonly (readonly [string, Box])[] } | null;
}

/**
 * Stand on the pause, set the column, and read the boxes, all inside the page.
 *
 * The panel is found by its Continue rather than by an attribute, so the same
 * reading runs against a table from before the fix.
 */
function reading(column: 'open' | 'shut'): string {
  return `(async () => {
    const deadline = Date.now() + 8000;
    const pausePanel = () => Array.from(document.querySelectorAll('.mtg-prompt')).find((each) =>
      Array.from(each.querySelectorAll('button')).some((button) => button.textContent === ${JSON.stringify(CONTINUE_LABEL)})) ?? null;
    const stackBeat = () => document.querySelector('.mtg-beat[data-beat="stack"]');
    const paused = () => stackBeat() ?? pausePanel() ?? document.querySelector('.mtg-ask-alert[data-slot="halt"]');
    while (Date.now() < deadline && paused() === null) await new Promise((resolve) => requestAnimationFrame(resolve));
    if (paused() === null) return null;
    const board = document.querySelector('.mtg-board');
    if (board?.getAttribute('data-ask') !== ${JSON.stringify(column)}) document.querySelector('.mtg-ask__toggle')?.click();
    await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    const box = (element) => {
      const rect = element.getBoundingClientRect();
      return [rect.left, rect.right, rect.top, rect.bottom];
    };
    const ink = (element) => {
      const range = document.createRange();
      range.selectNodeContents(element);
      return box(range);
    };
    const panel = pausePanel();
    const sentence = panel?.querySelector('.mtg-prompt__explain') ?? null;
    const alert = document.querySelector('.mtg-ask-alert__button');
    const beat = stackBeat();
    const button = beat?.querySelector('button');
    // The board scrolls on a portrait phone with its ask column open. Bring
    // its control into view, as the stack-hold rig does for the spell row.
    button?.scrollIntoView({ block: 'center', inline: 'nearest' });
    const rect = button?.getBoundingClientRect();
    return {
      ask: board?.getAttribute('data-ask') ?? null,
      onBoard: button == null ? null : {
        button: box(button),
        holder: box(beat.closest('.mtg-board__divider')),
        viewport: [0, innerWidth, 0, innerHeight],
        sentence: beat.querySelector('[role="status"][aria-live="polite"]')?.textContent ?? '',
        hit: button.contains(document.elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2)),
        blockingPanel: document.querySelector('.mtg-ask-flyout, [role="dialog"], .mtg-prompt') !== null,
      },
      panel: panel === null || sentence === null ? null : {
        box: box(panel),
        holder: box(panel.closest('.mtg-ask-flyout, .mtg-board__pods')),
        button: box(Array.from(panel.querySelectorAll('button')).find((button) => button.textContent === ${JSON.stringify(CONTINUE_LABEL)})),
        sentenceShown: getComputedStyle(sentence).display !== 'none',
        sentenceInk: ink(sentence),
        sentenceOverflow: sentence.scrollHeight - sentence.clientHeight,
        titleOverflow: (() => {
          const title = panel.querySelector('.mtg-panel__title');
          return title === null ? 0 : title.scrollWidth - title.clientWidth;
        })(),
      },
      alert: alert === null ? null : {
        button: box(alert),
        words: Array.from(alert.children)
          .filter((word) => getComputedStyle(word).display !== 'none')
          .map((word) => [word.textContent ?? '', ink(word)]),
      },
    };
  })()`;
}

const SLACK = 0.5;
function inside(inner: Box, outer: Box): boolean {
  return (
    inner[0] >= outer[0] - SLACK &&
    inner[1] <= outer[1] + SLACK &&
    inner[2] >= outer[2] - SLACK &&
    inner[3] <= outer[3] + SLACK
  );
}
function across(inner: Box, outer: Box): boolean {
  return inner[0] >= outer[0] - SLACK && inner[1] <= outer[1] + SLACK;
}
const px = (box: Box): string => box.map((each) => each.toFixed(1)).join(',');

/** What is wrong with one reading, in words a failure can print. */
function problems(
  read: Reading | null,
  column: 'open' | 'shut',
  finger: boolean,
  beat: 'stack' | 'combat',
): string[] {
  if (read === null) return ['the table never paused'];
  const found: string[] = [];
  if (beat === 'stack') {
    const pause = read.onBoard;
    if (pause === null) return ['no on-board stack pause is drawn'];
    if (pause.blockingPanel) found.push('a stack announcement opens a blocking panel');
    if (pause.sentence.trim().length === 0) found.push('the accessible stack sentence is missing');
    if (!inside(pause.button, pause.viewport)) found.push('Continue is outside the viewport');
    if (!across(pause.button, pause.holder)) found.push('Continue escapes the battlefield seam');
    if (!pause.hit) found.push('Continue is covered or has no reachable area');
    return found;
  }
  const { panel, alert } = read;
  // Open, the column draws the panel; shut under a finger, the flyout does.
  const panelOwed = column === 'open' || finger;
  if (panelOwed && panel === null) found.push(`no pause panel is drawn (column ${read.ask ?? 'missing'})`);
  if (panel !== null) {
    if (!inside(panel.button, panel.box)) {
      found.push(`Continue [${px(panel.button)}] is outside its panel [${px(panel.box)}]`);
    }
    if (!inside(panel.button, panel.holder)) {
      found.push(`Continue [${px(panel.button)}] is outside the box holding the panel [${px(panel.holder)}]`);
    }
    if (!across(panel.box, panel.holder)) {
      found.push(`the panel [${px(panel.box)}] is wider than the box holding it [${px(panel.holder)}]`);
    }
    if (!panel.sentenceShown) found.push('the pause sentence is not drawn');
    else if (!inside(panel.sentenceInk, panel.box) || panel.sentenceOverflow > 1) {
      found.push(
        `the pause sentence [${px(panel.sentenceInk)}] is cut, overflow ${String(panel.sentenceOverflow)}px`,
      );
    }
    if (panel.titleOverflow > 1) found.push(`the pause title is cut by ${String(panel.titleOverflow)}px`);
  }
  if (column === 'shut' && alert === null) found.push('the shut strip draws no pause alert');
  for (const [word, box] of alert?.words ?? []) {
    if (!across(box, alert!.button))
      found.push(`the strip's "${word}" [${px(box)}] runs past its button [${px(alert!.button)}]`);
  }
  return found;
}

describe('a pause fits its presentation surface', () => {
  for (const table of ['kernel', 'forge'] as const) {
    for (const beat of ['stack', 'combat'] as const) {
      browserIt(
        `keeps its report and Continue reachable (${table}, ${beat})`,
        async () => {
          const directory = await mkdtemp(join(tmpdir(), 'mtg-pause-fit-'));
          const chromeDirectory = await mkdtemp(join(tmpdir(), 'mtg-pause-fit-chrome-'));
          const file = join(directory, 'pause-fit.html');
          await writeFile(file, await builtPage(), 'utf8');
          const chrome = await launchChrome(chromeDirectory);
          const found: string[] = [];
          try {
            for (const viewport of VIEWPORTS) {
              for (const column of ['open', 'shut'] as const) {
                const target = await chrome.client.call('Target.createTarget', { url: 'about:blank' });
                const targetId = String(target['targetId']);
                const attached = await chrome.client.call('Target.attachToTarget', {
                  targetId,
                  flatten: true,
                });
                const sessionId = String(attached['sessionId']);
                try {
                  await chrome.client.call(
                    'Emulation.setDeviceMetricsOverride',
                    {
                      width: viewport.width,
                      height: viewport.height,
                      deviceScaleFactor: viewport.finger ? 3 : 1,
                      mobile: viewport.finger,
                    },
                    sessionId,
                  );
                  if (viewport.finger) {
                    await chrome.client.call(
                      'Emulation.setTouchEmulationEnabled',
                      { enabled: true },
                      sessionId,
                    );
                  }
                  const url = `${pathToFileURL(file).href}?table=${table}&beat=${beat}`;
                  await chrome.client.call('Page.navigate', { url }, sessionId);
                  const evaluated = await chrome.client.call(
                    'Runtime.evaluate',
                    { expression: reading(column), awaitPromise: true, returnByValue: true },
                    sessionId,
                    20_000,
                  );
                  expect(evaluated['exceptionDetails']).toBeUndefined();
                  const read = (evaluated['result'] as { readonly value: Reading | null }).value;
                  const at = `${String(viewport.width)}x${String(viewport.height)}, column ${column}`;
                  found.push(
                    ...problems(read, column, viewport.finger, beat).map((problem) => `${at}: ${problem}`),
                  );
                } finally {
                  await cleanupTarget(chrome.client, targetId, sessionId);
                }
              }
            }
          } finally {
            await shutdownChrome(chrome);
            await rm(directory, { recursive: true, force: true });
            await rm(chromeDirectory, { recursive: true, force: true });
          }
          expect(found).toEqual([]);
        },
        120_000,
      );
    }
  }
});
