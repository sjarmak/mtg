// @vitest-environment node
/**
 * An open printed deck is readable from the Play landing at desk and phone sizes.
 *
 * Measured on the lab at 390x844 before the fix: with White-Blue Spirits open
 * from Innistrad's Constructed landing, the landing's set name, source chips
 * and opponent cells stayed drawn above the deck, the page does not scroll
 * because the deck is a fixed frame, and the deck's scrollport got 22px under
 * the tab row; a Commander deck's full commander face took the rest and left
 * 1px. A sixty-card deck also drew a "Commander" head with a toggle over
 * nothing.
 *
 * Sideways, the open deck's head bar carries the page's whole play band (both
 * deck selects, Play, network play and the sentences about them). Before it was
 * kept to one row on a short screen it wrapped to three, 113px of the screen:
 *
 * | viewport | Chaos Incarnate list, before | after | share of screen, after |
 * | -------- | ---------------------------- | ----- | ---------------------- |
 * | 844x390  | 192px                        | 276px | 0.71                   |
 * | 932x430  | 232px                        | 316px | 0.73                   |
 *
 * The lab's own shell measured 148px for the first before the fix.
 */
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { expect } from 'vitest';
import { livePage } from '../support/live-page';
import { browserIt, cleanupTarget, launchChrome, shutdownChrome } from '../support/chrome';

const VIEWPORTS = [
  { name: 'desktop', width: 1440, height: 900, mobile: false },
  { name: 'phone portrait', width: 390, height: 844, mobile: true },
  { name: 'phone landscape', width: 844, height: 390, mobile: true },
  { name: 'large phone landscape', width: 932, height: 430, mobile: true },
] as const;

const DECKS = [
  { route: '#/play/constructed?source=printed%3Aisd', deck: 'White-Blue Spirits', commander: false },
  { route: '#/play/commander?source=printed%3Ascd', deck: 'Chaos Incarnate', commander: true },
] as const;

/**
 * What the open deck leaves a reader, measured in the page.
 *
 * The tab row's top is the foot of what can be read when the row is drawn;
 * on a short screen the shell hides it with its bar, and the foot is the
 * viewport's. The last card is scrolled into its column and its column into
 * the pane, so `lastVisible` asks whether the end of the list can be reached
 * and seen, not whether it happens to be on screen at first.
 */
const MEASURE = `(() => {
  const pane = document.querySelector('[data-pane=deck] .mtg-deck__pane-scroll');
  const work = document.querySelector('.mtg-deck-screen .mtg-work__scroll');
  const nav = document.querySelector('.mtg-modes');
  const navTop = nav !== null && getComputedStyle(nav).position === 'fixed' && nav.getClientRects().length > 0
    ? nav.getBoundingClientRect().top
    : innerHeight;
  const cards = [...pane.querySelectorAll('.mtg-card')];
  const last = cards.at(-1);
  pane.scrollTop = pane.scrollHeight;
  const stack = last.closest('.mtg-strips__stack');
  if (stack !== null) stack.scrollTop = stack.scrollHeight;
  void document.documentElement.offsetHeight;
  const port = pane.getBoundingClientRect();
  const box = last.getBoundingClientRect();
  return {
    paneShare: port.height / work.getBoundingClientRect().height,
    paneAboveFoot: port.top >= 0 && port.bottom <= navTop + 0.5,
    screenShare: port.height / innerHeight,
    backReachable: (() => {
      const back = [...document.querySelectorAll('.mtg-deck-screen .mtg-page-head button')]
        .find((button) => button.textContent.startsWith('Back to'));
      const at = back.getBoundingClientRect();
      const hit = document.elementFromPoint(at.left + at.width / 2, at.top + at.height / 2);
      return at.left >= 0 && at.right <= innerWidth && at.top >= 0 && back.contains(hit);
    })(),
    lastVisible: box.top < port.bottom && box.bottom <= port.bottom + 1 && box.bottom <= navTop + 0.5,
    commanderHead: document.querySelector('.mtg-printed-precon-commanders-head') !== null,
    landingFurniture: document.querySelector('.mtg-opponents, .mtg-source-choice') !== null,
  };
})()`;

browserIt(
  'shows an open printed deck whole and scrolling on the Play landing at desk and phone sizes',
  async () => {
    const page = await livePage(
      fileURLToPath(new URL('./live-printed-precon-landing-entry.ts', import.meta.url)),
      'Printed decks on the Play landing',
    );
    const directory = await mkdtemp(join(tmpdir(), 'mtg-printed-landing-'));
    const userData = await mkdtemp(join(tmpdir(), 'mtg-printed-landing-chrome-'));
    const chrome = await launchChrome(userData);
    const loaded = chrome.client.record('Page.domContentEventFired');
    let targetId = '';
    let sessionId = '';
    const evaluate = async (expression: string): Promise<unknown> => {
      const response = await chrome.client.call(
        'Runtime.evaluate',
        { expression, awaitPromise: true, returnByValue: true },
        sessionId,
        30_000,
      );
      if (response['exceptionDetails'] !== undefined)
        throw new Error(JSON.stringify(response['exceptionDetails']));
      return (response['result'] as { readonly value?: unknown }).value;
    };
    const waitFor = (expression: string) =>
      evaluate(`new Promise((resolve, reject) => {
        const deadline = Date.now() + 15000;
        const check = () => {
          if (${expression}) return resolve(true);
          if (Date.now() > deadline) return reject(new Error(document.body.innerText));
          setTimeout(check, 25);
        }; check();
      })`);
    const button = (label: string) =>
      `[...document.querySelectorAll('button')].find(button => button.textContent === ${JSON.stringify(label)})`;
    try {
      const file = join(directory, 'landing.html');
      await writeFile(file, page);
      targetId = String(
        (await chrome.client.call('Target.createTarget', { url: 'about:blank' }))['targetId'],
      );
      sessionId = String(
        (await chrome.client.call('Target.attachToTarget', { targetId, flatten: true }))['sessionId'],
      );
      await chrome.client.call('Page.enable', {}, sessionId);
      let loads = 0;
      const readings: Record<string, unknown> = {};
      const expected: Record<string, unknown> = {};
      for (const viewport of VIEWPORTS) {
        await chrome.client.call(
          'Emulation.setDeviceMetricsOverride',
          { width: viewport.width, height: viewport.height, deviceScaleFactor: 1, mobile: viewport.mobile },
          sessionId,
        );
        for (const deck of DECKS) {
          await Promise.all([
            loaded.next(),
            chrome.client.call(
              'Page.navigate',
              // A query that changes per load, so each case is a fresh document
              // rather than a hash change on the last one.
              { url: `${pathToFileURL(file).href}?${String(++loads)}${deck.route}` },
              sessionId,
            ),
          ]);
          await waitFor(`${button(`View ${deck.deck}`)} !== undefined`);
          if (deck.commander && !viewport.mobile) {
            expect(
              await evaluate(`(() => {
              const band = document.querySelector('.mtg-printed-pool-status');
              const play = band.querySelector('button');
              const buttonStyle = getComputedStyle(play);
              const buttonBox = play.getBoundingClientRect();
              return [...band.querySelectorAll('select')].map(select => {
                const style = getComputedStyle(select);
                const box = select.getBoundingClientRect();
                return style.appearance === 'none' && style.backgroundImage !== 'none' &&
                  style.fontFamily === buttonStyle.fontFamily && style.borderRadius === buttonStyle.borderRadius &&
                  Math.abs(box.top - buttonBox.top) < 1 && Math.abs(box.height - buttonBox.height) < 1;
              });
            })()`),
              'the two native deck selects match and align with the Play button',
            ).toEqual([true, true]);
          }
          await evaluate(`${button(`View ${deck.deck}`)}.click()`);
          await waitFor(
            "document.querySelector('[data-pane=deck] .mtg-deck__pane-scroll .mtg-card') !== null",
          );
          const key = `${viewport.name}: ${deck.deck}`;
          readings[key] = await evaluate(MEASURE);
          expected[key] = {
            paneShare: expect.toSatisfy((share: number) => share >= 0.5),
            paneAboveFoot: true,
            // On a short screen the list, not the controls, takes most of it.
            screenShare:
              viewport.height < viewport.width && viewport.mobile
                ? expect.toSatisfy((share: number) => share >= 0.6)
                : expect.any(Number),
            backReachable: true,
            lastVisible: true,
            commanderHead: deck.commander,
            landingFurniture: false,
          };
          // The way out gives the landing back.
          await evaluate(
            `${button(deck.commander ? 'Back to Commander decks' : 'Back to Constructed decks')}.click()`,
          );
          await waitFor(`${button(`View ${deck.deck}`)} !== undefined`);
          if (!deck.commander)
            expect(await evaluate("document.querySelector('.mtg-opponents') !== null")).toBe(true);
        }
      }
      expect(readings).toEqual(expected);
    } finally {
      loaded.stop();
      if (targetId !== '' && sessionId !== '') await cleanupTarget(chrome.client, targetId, sessionId);
      await shutdownChrome(chrome);
      await rm(directory, { recursive: true, force: true });
      await rm(userData, { recursive: true, force: true });
    }
  },
  240_000,
);
