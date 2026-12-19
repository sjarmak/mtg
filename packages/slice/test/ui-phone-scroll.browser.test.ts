/**
 * Real-browser containment for the played table on a phone.
 *
 * jsdom cannot prove any pixel in this file. The test starts this package's
 * Vite app, serves the largest committed XMP build and its precons, and then
 * drives chrome-headless-shell over CDP through `@mtg/ui`'s browser harness.
 *
 * The harness is the point of this arrangement rather than a convenience.
 * `browserIt` is what `MTG_REQUIRE_BROWSER=1` reaches: this file used to carry
 * its own `existsSync(chromePath) ? it : it.skip`, so a CI image with a broken
 * browser cache got a loud red from every other rig and a silent skip from this
 * one, and the duplicated default path drifted the moment the harness's moved.
 * `CdpClient`, `launchChrome`, `cleanupTarget` and `shutdownChrome` come from
 * the same place, so the named deadlines and the SIGTERM-then-SIGKILL
 * escalation are the ones every rig gets rather than the weaker copies this
 * file grew before that harness existed.
 *
 * `measurePage` is the one export this rig does not take, and the reason is in
 * its contract: it navigates to a `file:` URL, waits on a settle predicate that
 * wants a drawn play face, and evaluates one synchronous expression. This rig
 * navigates to a live server twice — once at `127.0.0.1` and once at a hostname
 * mapped to it, because the claim is about a plain-HTTP origin not being a
 * secure context — and reaches the played table only by playing: pick a precon,
 * pick an opponent, start the game against the bot, and keep the opening hand.
 * None of that is expressible as a settle selector, and inventing a second
 * `measurePage` shape for one caller would put the drift back where it was
 * taken out of.
 *
 * The CDP call bounds below are explicit for the same reason. The harness
 * defaults to four seconds, which is right for a synchronous read and wrong for
 * an `awaitPromise` evaluate whose in-page loop polls for eight.
 */
import { readdirSync, readFileSync } from 'node:fs';
import { mkdtemp, rm } from 'node:fs/promises';
import { createServer as createHttpServer, get as httpGet, type Server as HttpServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { AddressInfo } from 'node:net';
import { createServer, type Plugin, type ViteDevServer } from 'vite';
import { describe, expect, it } from 'vitest';
import { TOUCH_TARGET_PX } from '../../ui/src/styles/touch';
import {
  browserIt,
  cleanupTarget,
  launchChrome,
  shutdownChrome,
  type CdpClient,
} from '../../ui/test/support/chrome';

const packageDir = fileURLToPath(new URL('../../ui/', import.meta.url));

/**
 * How long a CDP `Runtime.evaluate` that awaits an in-page promise is given.
 *
 * Both in-page loops poll eighty times at a hundred milliseconds, so eight
 * seconds is the longest either can legitimately run before throwing its own
 * named error — which is the error worth reading, because it names the step and
 * lists the visible buttons. These bounds sit above that so the in-page failure
 * wins the race, and below the test budget so a wedged socket still fails as a
 * socket rather than as a suite timeout.
 */
const JOURNEY_CALL_TIMEOUT_MS = 20_000;
const PREVIEW_CALL_TIMEOUT_MS = 12_000;

/**
 * The final read scrolls, then polls frame over frame until the snapshot it
 * takes stops changing.
 *
 * A fixed two-frame wait was seen to read `div.mtg-zone__body` (the command
 * zone; `../../ui/src/styles/board/command.ts` gives it `overflow: auto` by
 * design) as an extra vertical scroller once in five, under host load, with
 * the assertion otherwise unchanged: a zone whose content is still reflowing
 * when the clock fires can transiently report `scrollHeight > clientHeight`
 * before the layout it will actually render settles. Polling for two
 * consecutive identical snapshots proves the layout has settled instead of
 * guessing at a duration; on an idle machine that is still one or two frames.
 * `requestAnimationFrame` in a headless browser competing for CPU with the
 * rest of the suite has been seen to stall for whole seconds, which is what
 * the outer bound below is for rather than the settle loop itself.
 */
const MEASURE_CALL_TIMEOUT_MS = 10_000;

function record(value: unknown): value is Readonly<Record<string, unknown>> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * The committed fixture this gate serves, chosen by what it is rather than how
 * big it is.
 *
 * `accepts` used to carry `cards.length === 253` for the set, which stopped
 * being true the first time somebody authored a card and took the whole file
 * out of collection with it: a selector keyed to a number that legitimately
 * moves does not fail the assertion it guards, it deletes the test. So the
 * predicate states identity and `rank` breaks the tie, highest first, ties
 * going to the first name in sorted order.
 */
function fixture(
  directory: string,
  suffix: string,
  accepts: (document: Readonly<Record<string, unknown>>) => boolean,
  rank: (document: Readonly<Record<string, unknown>>) => number = () => 0,
): Buffer {
  let best: Buffer | undefined;
  let bestRank = Number.NEGATIVE_INFINITY;
  for (const name of readdirSync(directory)
    .filter((entry) => entry.endsWith(suffix))
    .sort()) {
    const body = readFileSync(join(directory, name));
    const document = JSON.parse(body.toString('utf8')) as unknown;
    if (!record(document) || !accepts(document)) continue;
    const scored = rank(document);
    if (scored <= bestRank) continue;
    best = body;
    bestRank = scored;
  }
  if (best === undefined)
    throw new Error(`no committed ${suffix} fixture satisfied the phone browser contract`);
  return best;
}

const setBody = fixture(
  fileURLToPath(new URL('../../setgen/fixtures/sets/', import.meta.url)),
  '.set.json',
  (document) => {
    const metadata = document['set'];
    return (
      record(metadata) &&
      metadata['code'] === 'XMP' &&
      Array.isArray(document['cards']) &&
      document['cards'].length > 0
    );
  },
  (document) => (Array.isArray(document['cards']) ? document['cards'].length : 0),
);
const preconBody = fixture(
  fileURLToPath(new URL('../../setgen/fixtures/decks/', import.meta.url)),
  '.precons.json',
  (document) =>
    document['setCode'] === 'XMP' && Array.isArray(document['decks']) && document['decks'].length === 5,
);

function stagedFixtures(): Plugin {
  return {
    name: 'phone-scroll-staged-fixtures',
    configureServer(server): void {
      server.middlewares.use((request, response, next) => {
        const pathname = new URL(request.url ?? '/', 'http://localhost').pathname;
        // This journey exercises the flat XMP set and precon fixtures below.
        // A developer may legitimately have `npm run play`'s ignored set index
        // staged in `public/`; if it leaks into this server, LabApp follows that
        // selected bundle and stops reading the flat precon URL. Keep the clean
        // checkout's absent-index state explicit so launcher state cannot
        // silently change which set this test plays.
        if (pathname === '/sets/index.json' || pathname === '/art.json') {
          response.statusCode = 404;
          response.end();
          return;
        }
        const body = pathname === '/set.json' ? setBody : pathname === '/precons.json' ? preconBody : null;
        if (body === null) {
          next();
          return;
        }
        response.statusCode = 200;
        response.setHeader('content-type', 'application/json');
        response.end(body);
      });
    },
  };
}

/**
 * The hostname the plain-HTTP half of this rig navigates to, and the switch
 * that makes it resolve to the Vite server the test just started.
 *
 * A phone reaching this app over a tailnet gets `http://`, not `https://`, and
 * a plain-HTTP origin is not a secure context: `crypto.subtle` is undefined
 * there. The page has to load and list its five precons anyway, and the only
 * way to assert that is to be on such an origin, which `127.0.0.1` is not —
 * loopback is trusted and secure whatever the scheme.
 */
const PLAIN_HTTP_HOST = 'mtg-tailnet-test.ts.net';
const HOST_RESOLVER_SWITCH = `--host-resolver-rules=MAP ${PLAIN_HTTP_HOST} 127.0.0.1`;

async function readPlainHttpPreview(client: CdpClient, origin: string): Promise<Record<string, unknown>> {
  const target = await client.call('Target.createTarget', { url: 'about:blank' });
  const targetId = String(target['targetId']);
  const loaded = client.record('Page.loadEventFired');
  let sessionId: string | null = null;
  try {
    const attached = await client.call('Target.attachToTarget', { targetId, flatten: true });
    sessionId = String(attached['sessionId']);
    await client.call('Page.enable', {}, sessionId);
    await client.call('Page.navigate', { url: `${origin}/#/play` }, sessionId);
    // Navigation acknowledges the document before Vite's module graph loads.
    // Start the app-readiness check after those scripts have actually executed.
    if (loaded.events.length === 0) await loaded.next(JOURNEY_CALL_TIMEOUT_MS);
    const read = await client.call(
      'Runtime.evaluate',
      {
        expression: `(async () => {
        for (let attempt = 0; attempt < 80; attempt += 1) {
          // The staged documents can still be loading after the module graph.
          const text = document.body?.textContent ?? '';
          const precons = [...document.querySelectorAll('.mtg-deckcard[data-kind="precon"]')];
          const error = text.includes('Could not read the staged set');
          if (precons.length === 5 || error) {
            return {
              isSecureContext,
              hasSubtleCrypto: typeof crypto.subtle === 'object',
              preconCount: precons.length,
              stagedSetError: error ? text : null,
            };
          }
          await new Promise((resolve) => setTimeout(resolve, 100));
        }
        throw new Error('plain HTTP preview did not load five precons or report a staged-set error');
      })()`,
        awaitPromise: true,
        returnByValue: true,
      },
      sessionId,
      PREVIEW_CALL_TIMEOUT_MS,
    );
    if (read['exceptionDetails'] !== undefined) {
      throw new Error(`plain HTTP preview failed: ${JSON.stringify(read['exceptionDetails'])}`);
    }
    return (read['result'] as { readonly value?: Record<string, unknown> } | undefined)?.value ?? {};
  } finally {
    loaded.stop();
    await cleanupTarget(client, targetId, sessionId);
  }
}

async function measure(
  client: CdpClient,
  origin: string,
  width: number,
  height: number,
  /**
   * Whether Chrome is told this is a touch device, which it otherwise derives
   * from the width.
   *
   * A landscape phone is 844px wide and desktop by that rule, and the difference
   * is not cosmetic: under `pointer: coarse` a control in the strip above the
   * mat is 44px, the touch floor `../../ui/src/styles/touch.ts` sets, and on a
   * fine pointer it is 28.84. A rig that does not say so measures furniture 15px
   * shorter than a phone draws. Defaulted from the width so the three viewports
   * that were here before this argument existed read exactly what they read.
   */
  phone = width < 500,
): Promise<Record<string, unknown>> {
  const target = await client.call('Target.createTarget', { url: 'about:blank' });
  const targetId = String(target['targetId']);
  let sessionId: string | null = null;
  try {
    const attached = await client.call('Target.attachToTarget', { targetId, flatten: true });
    sessionId = String(attached['sessionId']);
    await client.call(
      'Emulation.setDeviceMetricsOverride',
      { width, height, deviceScaleFactor: 1, mobile: phone },
      sessionId,
    );
    await client.call('Emulation.setTouchEmulationEnabled', { enabled: phone, maxTouchPoints: 5 }, sessionId);
    if (phone) {
      await client.call(
        'Emulation.setEmulatedMedia',
        {
          features: [
            { name: 'prefers-reduced-motion', value: 'reduce' },
            { name: 'pointer', value: 'coarse' },
            { name: 'any-pointer', value: 'coarse' },
          ],
        },
        sessionId,
      );
    }
    await client.call('Page.navigate', { url: `${origin}/#/play` }, sessionId);
    const journey = await client.call(
      'Runtime.evaluate',
      {
        expression: `(async () => {
        const waitFor = async (label, find) => {
          for (let attempt = 0; attempt < 80; attempt += 1) {
            const found = find();
            if (found) return found;
            await new Promise((resolve) => setTimeout(resolve, 100));
          }
          const buttons = [...document.querySelectorAll('button')]
            .filter((button) => button.getBoundingClientRect().height > 0)
            .map((button) => button.getAttribute('aria-label') ?? button.textContent.trim())
            .filter(Boolean);
          throw new Error(
            'phone scroll browser journey did not reach ' + label
            + '; route=' + location.hash
            + '; visible buttons=' + JSON.stringify(buttons),
          );
        };
        const click = async (label, find) => {
          const control = await waitFor(label, find);
          control.click();
          await new Promise((resolve) => setTimeout(resolve, 50));
          return control;
        };
        const buttonNamed = (name) => [...document.querySelectorAll('button')]
          .find((button) => button.textContent.trim() === name);
        const selectDeck = async (label, name) => {
          const select = await waitFor(label, () => [...document.querySelectorAll('label')]
            .find((field) => field.firstChild?.textContent === label)?.querySelector('select'));
          const option = [...select.options].find((entry) => entry.textContent === name);
          if (!option) throw new Error(label + ' did not offer ' + name);
          select.value = option.value;
          select.dispatchEvent(new Event('change', { bubbles: true }));
        };
        await selectDeck('Your deck', 'Wield the Obliterator');
        await selectDeck('Opponent deck', 'The Sky Islands');
        if (matchMedia('(pointer: coarse) and (orientation: portrait)').matches) {
          const play = await waitFor('bot game start', () => buttonNamed('Play against bot'));
          play.scrollIntoView({ block: 'center' });
          const rect = play.getBoundingClientRect();
          if (!play.contains(document.elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2))) {
            throw new Error('the Play button is covered after scrolling');
          }
        }
        await click('bot game start', () => buttonNamed('Play against bot'));
        await click('the opening roll', () => buttonNamed('Roll for first'));
        document.querySelector('.mtg-opening-roll').click();
        await click('the rolled table', () => buttonNamed('Begin'));
        // A short table shuts the ask column and puts the panel behind the
        // strip's own alert (../../ui/src/routes/play/ask-collapse.ts, and
        // ask-flyout.ts for the box it opens). So every press on a panel control
        // opens the flyout first where there is one to open, which is a no-op on
        // the three viewports tall enough to draw the column outright.
        const openAsk = async () => {
          if (buttonNamed('Keep this hand')) return;
          const alert = document.querySelector('.mtg-ask-alert__button');
          if (alert) {
            alert.click();
            await new Promise((resolve) => setTimeout(resolve, 50));
          }
        };
        await waitFor('opening board', () => document.querySelector('.mtg-board'));
        await openAsk();
        const fitted = matchMedia('(max-width: 430px) and (min-height: 844px) and (pointer: coarse)').matches;
        const assertTableFits = (state) => {
          const main = document.querySelector('.mtg-shell__main');
          main.scrollTop = 0;
          const { top, bottom } = main.getBoundingClientRect();
          const bar = document.querySelector('.mtg-phasebar');
          const cards = [...document.querySelectorAll('.mtg-board__side[data-seat="you"] [data-slot="hand"] > .mtg-card')]
            .filter(card => card.getBoundingClientRect().width > 0);
          const outside = [bar, ...cards].filter(Boolean).filter(element => {
            const bounds = element.getBoundingClientRect();
            return bounds.top < top - 1 || bounds.bottom > bottom + 1;
          });
          if (!bar || cards.length === 0 || outside.length > 0) {
            throw new Error(state + ': visible table [' + top + ', ' + bottom + '], ' + cards.length
              + ' cards, outside: ' + outside.map(element => element.className + ' at ' + element.getBoundingClientRect().bottom));
          }
          const handBottom = Math.max(...cards.map(card => card.getBoundingClientRect().bottom));
          const rail = document.querySelector('.mtg-board__rail').getBoundingClientRect();
          const pods = document.querySelector('.mtg-board__pods');
          const thumbTable = getComputedStyle(pods).display === 'contents';
          const priority = (thumbTable ? pods.querySelector('.mtg-priority') : pods).getBoundingClientRect();
          if (priority.top - handBottom > 100) {
            throw new Error(state + ': unused space between the hand and controls: ' + (priority.top - handBottom));
          }
          const hand = document.querySelector('.mtg-board__side[data-seat="you"] > .mtg-zone[data-tone="rail"]').getBoundingClientRect();
          const handPriorityOverlap = thumbTable
            ? hand.right > priority.left + 1 || priority.top < hand.top - 1 || handBottom > rail.top + 1
            : handBottom > priority.top + 1;
          if (handPriorityOverlap || priority.bottom > rail.top + 1 || rail.bottom > bottom + 1) {
            throw new Error(state + ': hand, priority and rail must fit in order without overlap');
          }
          for (const button of document.querySelectorAll('.mtg-play-menu, .mtg-ask-alert__button')) {
            const box = button.getBoundingClientRect();
            if (box.width === 0 || box.height === 0) continue;
            const hit = document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2);
            if (!button.contains(hit)) throw new Error(state + ': disclosure covered: ' + button.textContent);
          }
        };
        if (fitted) {
          const details = await waitFor('Game details', () => document.querySelector('.mtg-ask__toggle'));
          const { width, height } = details.getBoundingClientRect();
          if (Math.min(width, height) < ${String(TOUCH_TARGET_PX)}) {
            throw new Error('collapsed Game details is too small to tap');
          }
          await click('expand Game details', () => details);
          if (details.getAttribute('aria-expanded') !== 'true') throw new Error('Game details did not expand');
          assertTableFits('expanded opening');
          await click('collapse Game details', () => details);
          // Later viewports share this origin and must read their own defaults.
          localStorage.removeItem('mtg.play.ask-column');
          await openAsk();
        }
        if (window.innerWidth === 390 && window.innerHeight === 560) {
          const rail = document.querySelector('.mtg-board__rail');
          const hand = document.querySelector('.mtg-board__side[data-seat="you"] .mtg-zone[data-tone="rail"] .mtg-zone__body');
          if (!rail || rail.getBoundingClientRect().height > 60) {
            throw new Error('the closed Info rail reserves space for hidden content');
          }
          if (!hand || hand.scrollWidth > hand.clientWidth + 1) {
            throw new Error('the opening hand needs sideways scrolling at 390px');
          }
        }
        const keep = await click('Keep', () => buttonNamed('Keep this hand'));
        await waitFor('Keep to settle', () => !keep.isConnected);
        // The bot keeps its own hand without a press, so once the Keep control
        // is gone the next board drawn is turn one.
        await waitFor('turn one board', () => document.querySelector('.mtg-board'));
        if (fitted) assertTableFits('turn one');
        const hand = [...document.querySelectorAll('.mtg-board__side[data-seat="you"] [data-slot="hand"] > .mtg-card')];
        if (hand.length < 7 || !hand.every(card => card.querySelector(
          '[data-art-state="pending"][aria-label^="Art pending for "]',
        ))) {
          throw new Error('the unillustrated opening hand did not expose ART PENDING for each card');
        }
        return { kept: true };
      })()`,
        awaitPromise: true,
        returnByValue: true,
      },
      sessionId,
      JOURNEY_CALL_TIMEOUT_MS,
    );
    if (journey['exceptionDetails'] !== undefined) {
      throw new Error(`phone scroll browser journey failed: ${JSON.stringify(journey['exceptionDetails'])}`);
    }
    const journeyResult = journey['result'] as { readonly value?: unknown } | undefined;
    if (!record(journeyResult?.value) || journeyResult.value['kept'] !== true) {
      throw new Error('phone scroll browser journey did not complete');
    }
    await new Promise((resolve) => setTimeout(resolve, 500));
    const measured = await client.call(
      'Runtime.evaluate',
      {
        expression: `(async () => {
        const scrolling = document.scrollingElement;
        const main = document.querySelector('.mtg-shell__main');
        const board = document.querySelector('.mtg-board');
        const beforeY = window.scrollY;
        window.scrollTo(0, 500);
        const nextFrame = () => new Promise((resolve) => requestAnimationFrame(resolve));
        const snapshot = () => ({
          viewport: [window.innerWidth, window.innerHeight],
          documentClientHeight: scrolling.clientHeight,
          documentScrollHeight: scrolling.scrollHeight,
          documentClientWidth: scrolling.clientWidth,
          documentScrollWidth: scrolling.scrollWidth,
          afterY: window.scrollY,
          mainClientHeight: main.clientHeight,
          mainScrollHeight: main.scrollHeight,
          mainOverflowY: getComputedStyle(main).overflowY,
          boardColumns: getComputedStyle(board).gridTemplateColumns,
          askToggleWidth: board.querySelector('.mtg-ask__toggle')?.getBoundingClientRect().width,
          railToggleWidth: board.querySelector('.mtg-rail__toggle')?.getBoundingClientRect().width,
          matHeight: Math.round(board.getBoundingClientRect().height * 100) / 100,
          furniture: (() => {
            // Everything drawn above the mat, found by walking from the mat up
            // to the shell and listing what precedes it at each level. A rect
            // sweep would also collect the mat's own contents; the previous
            // siblings of its ancestors are exactly the furniture.
            const above = [];
            for (let node = board; node !== null && node !== document.body; node = node.parentElement) {
              for (let prior = node.previousElementSibling; prior !== null; prior = prior.previousElementSibling) {
                const bounds = prior.getBoundingClientRect();
                if (bounds.height === 0) continue;
                above.push([
                  prior.tagName.toLowerCase() + '.' + [...prior.classList].join('.'),
                  Math.round(bounds.height * 100) / 100,
                  Math.round(bounds.top * 100) / 100,
                ]);
              }
            }
            return above.sort((left, right) => left[2] - right[2]);
          })(),
          verticalScrollers: [...document.querySelectorAll('body *')]
            .filter((element) => {
              const style = getComputedStyle(element);
              const bounds = element.getBoundingClientRect();
              return bounds.width > 0 && bounds.height > 0
                && (style.overflowY === 'auto' || style.overflowY === 'scroll')
                && element.scrollHeight > element.clientHeight;
            })
            .map((element) => [element.tagName.toLowerCase(), [...element.classList].sort()]),
        });
        // Two consecutive frames reading the same snapshot is the proof that
        // layout has settled; a zone still reflowing under host load changes
        // shape frame over frame and never reads the same twice by accident.
        // Bounded at eighty frames for the same reason every other in-page
        // loop in this file is: a run that never settles fails as a named
        // error here rather than as the outer socket timeout.
        await nextFrame();
        let previous = JSON.stringify(snapshot());
        for (let attempt = 0; attempt < 80; attempt += 1) {
          await nextFrame();
          const current = JSON.stringify(snapshot());
          if (current === previous) {
            return { beforeY, ...JSON.parse(current) };
          }
          previous = current;
        }
        throw new Error('phone scroll measurement did not settle after eighty frames');
      })()`,
        awaitPromise: true,
        returnByValue: true,
      },
      sessionId,
      MEASURE_CALL_TIMEOUT_MS,
    );
    if (measured['exceptionDetails'] !== undefined) {
      throw new Error(`phone scroll measurement failed: ${JSON.stringify(measured['exceptionDetails'])}`);
    }
    return (measured['result'] as { readonly value?: Record<string, unknown> } | undefined)?.value ?? {};
  } finally {
    await cleanupTarget(client, targetId, sessionId);
  }
}

/**
 * What this rig is given, and why it is not the thirty seconds it used to be.
 *
 * It plays four games, one per viewport, through a live Vite dev server. Thirty
 * was a round number rather than a measured one, and it timed out in one run of
 * five under a load average between 25 and 54, which made this file the browser
 * project's only flake source.
 *
 * Measured on this machine (16 cores) on 2026-08-21, three runs each:
 *
 * • load 7.7–9.7, the suite's own background: 5.82s, 5.86s, 5.93s
 * • load 49–60, forty busy workers pinned against it: 21.75s, 23.27s, 25.51s
 *
 * So the worst case a deliberately overloaded machine produced is 25.5s, and
 * the old budget sat six percent above it. Ninety is three and a half times
 * that worst case, which is the headroom a number like this is for. The CDP
 * bounds above are what actually diagnose a wedged run — they name the socket,
 * the step and the buttons that were on screen — so this outer budget only has
 * to be large enough that a slow machine reads their errors instead of this one.
 */
const PHONE_SCROLL_BUDGET_MS = 90_000;

/**
 * Bind the parent HTTP server to a genuinely ephemeral loopback port.
 *
 * Vite 7 treats `server.port: 0` as falsy and substitutes its default 5173, so
 * putting zero in Vite's own options makes this test depend on an unrelated
 * process not owning that port. Middleware mode leaves the bind to Node, whose
 * port-zero contract asks the OS for a free listener without a probe-and-release
 * race.
 */
function listenEphemeral(server: HttpServer): Promise<AddressInfo> {
  return new Promise((resolve, reject) => {
    const onError = (error: Error): void => {
      reject(error);
    };
    server.once('error', onError);
    server.listen(0, '127.0.0.1', () => {
      server.off('error', onError);
      const address = server.address();
      if (address === null || typeof address === 'string') {
        reject(new Error('the phone-scroll HTTP server published no TCP address'));
        return;
      }
      resolve(address);
    });
  });
}

function closeHttpServer(server: HttpServer): Promise<void> {
  return new Promise((resolve, reject) => {
    server.close((error) => {
      if (error === undefined) resolve();
      else reject(error);
    });
  });
}

interface FixedPortBlocker {
  readonly port: number;
  readonly server: HttpServer;
}

function holdFixedPort(port: number): Promise<FixedPortBlocker | null> {
  const server = createHttpServer();
  return new Promise((resolve, reject) => {
    const onError = (error: NodeJS.ErrnoException): void => {
      if (error.code === 'EADDRINUSE') resolve(null);
      else reject(error);
    };
    server.once('error', onError);
    server.listen(port, '127.0.0.1', () => {
      server.off('error', onError);
      resolve({ port, server });
    });
  });
}

function readHttpText(url: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const request = httpGet(url, { agent: false }, (response) => {
      response.setEncoding('utf8');
      let chunks: readonly string[] = [];
      response.on('data', (chunk: string) => {
        chunks = [...chunks, chunk];
      });
      response.once('end', () => {
        if (response.statusCode !== 200) {
          reject(new Error(`${url} answered HTTP ${String(response.statusCode)}`));
          return;
        }
        resolve(chunks.join(''));
      });
      response.once('error', reject);
    });
    request.once('error', reject);
  });
}

function hasHostPortToken(source: string, port: number): boolean {
  return new RegExp(`:${String(port)}(?![0-9])`, 'u').test(source);
}

it('distinguishes a fixed port from a longer ephemeral port with the same prefix', () => {
  expect(hasHostPortToken('const target = "127.0.0.1:5173/";', 5173)).toBe(true);
  expect(hasHostPortToken('const target = "127.0.0.1:51730/";', 5173)).toBe(false);
  expect(hasHostPortToken('const target = "127.0.0.1:52739/";', 5273)).toBe(false);
});

interface CleanupTask {
  readonly name: string;
  readonly run: () => Promise<void>;
}

async function runCleanupTasks(tasks: readonly CleanupTask[]): Promise<void> {
  let failures: readonly { readonly name: string; readonly error: unknown }[] = [];
  for (const task of tasks) {
    try {
      await task.run();
    } catch (error) {
      failures = [...failures, { name: task.name, error }];
    }
  }
  const [failure] = failures;
  if (failure !== undefined && failures.length === 1) throw failure.error;
  if (failures.length > 1) {
    throw new AggregateError(
      failures.map((failure) => failure.error),
      `phone-scroll cleanup failed for ${failures.map((failure) => failure.name).join(', ')}`,
    );
  }
}

it('attempts every phone-scroll cleanup when an earlier resource fails to close', async () => {
  let attempted: readonly string[] = [];
  const failure = new Error('Chrome did not stop');
  const cleanup = runCleanupTasks([
    {
      name: 'browser process',
      run: () => {
        attempted = [...attempted, 'browser process'];
        return Promise.reject(failure);
      },
    },
    {
      name: 'development server',
      run: () => {
        attempted = [...attempted, 'development server'];
        return Promise.resolve();
      },
    },
    {
      name: 'HTTP',
      run: () => {
        attempted = [...attempted, 'HTTP'];
        return Promise.resolve();
      },
    },
    {
      name: 'profile',
      run: () => {
        attempted = [...attempted, 'profile'];
        return Promise.resolve();
      },
    },
  ]);

  await expect(cleanup).rejects.toThrow('Chrome did not stop');
  expect(attempted).toEqual(['browser process', 'development server', 'HTTP', 'profile']);
});

it('aggregates multiple phone-scroll cleanup failures without masking either cause', async () => {
  const chromeFailure = new Error('Chrome did not stop');
  const listenerFailure = new Error('HTTP listener did not stop');
  try {
    await runCleanupTasks([
      { name: 'browser process', run: () => Promise.reject(chromeFailure) },
      { name: 'HTTP listener', run: () => Promise.reject(listenerFailure) },
    ]);
    expect.unreachable('cleanup with two failures must reject');
  } catch (error) {
    expect(error).toBeInstanceOf(AggregateError);
    if (!(error instanceof AggregateError)) throw error;
    expect(error.errors).toEqual([chromeFailure, listenerFailure]);
    expect(error.message).toBe('phone-scroll cleanup failed for browser process, HTTP listener');
  }
});

describe('the real played table owns phone scrolling', () => {
  browserIt(
    'keeps the document fixed and fits the hand and phase bar in portrait',
    async () => {
      const httpServer = createHttpServer();
      let server: ViteDevServer | null = null;
      let fixedPortBlockers: readonly FixedPortBlocker[] = [];
      let userDataDir: string | null = null;
      let chrome: Awaited<ReturnType<typeof launchChrome>> | null = null;
      try {
        for (const port of [5173, 24678]) {
          const blocker = await holdFixedPort(port);
          if (blocker !== null) fixedPortBlockers = [...fixedPortBlockers, blocker];
        }
        const address = await listenEphemeral(httpServer);
        server = await createServer({
          configFile: fileURLToPath(new URL('../../ui/vite.config.ts', import.meta.url)),
          root: packageDir,
          logLevel: 'silent',
          clearScreen: false,
          plugins: [stagedFixtures()],
          server: {
            host: '127.0.0.1',
            port: address.port,
            middlewareMode: { server: httpServer },
            hmr: { server: httpServer, port: address.port, clientPort: address.port },
          },
        });
        expect(server.config.server.hmr).toMatchObject({
          server: httpServer,
          port: address.port,
          clientPort: address.port,
        });
        httpServer.on('request', server.middlewares);
        const viteClient = await readHttpText(`http://127.0.0.1:${String(address.port)}/@vite/client`);
        expect(hasHostPortToken(viteClient, address.port)).toBe(true);
        expect(hasHostPortToken(viteClient, 5173)).toBe(false);
        expect(hasHostPortToken(viteClient, 24678)).toBe(false);
        expect(hasHostPortToken(viteClient, 5273)).toBe(false);
        userDataDir = await mkdtemp(join(tmpdir(), 'mtg-phone-scroll-'));
        chrome = await launchChrome(userDataDir, [HOST_RESOLVER_SWITCH]);
        const plainHttp = await readPlainHttpPreview(
          chrome.client,
          `http://${PLAIN_HTTP_HOST}:${String(address.port)}`,
        );
        expect(plainHttp['isSecureContext']).toBe(false);
        expect(plainHttp['hasSubtleCrypto']).toBe(false);
        expect(plainHttp['preconCount']).toBe(5);
        expect(plainHttp['stagedSetError']).toBeNull();
        // The third column is the log, and its two widths are the two answers
        // `../../ui/src/routes/play/rail-collapse.ts` gives a player who has
        // never pressed the control: 44px, the shut strip, on a table the query
        // in `../../ui/src/styles/board/geometry.ts` calls cramped, and 272px
        // open on one that is not. 810 is under that query's 901px, so this rig
        // reads the shut strip there and the mat reads 228px wider than it did
        // before `mtg-l4w0`; 1440 is over it and is unchanged.
        for (const [width, height, expectedColumns] of [
          [390, 560, null],
          [390, 844, null],
          [430, 932, null],
          // The ask column here is the percentage arm of `ASK_PERCENT`'s clamp
          // rather than its 11rem cap, so this literal moves whenever that
          // number does: it read 99.8281px at 13 and reads 122.875px at 16
          // (`mtg-e0i`), and the 23px came out of the lanes beside it.
          [810, 1080, '122.875px 585.125px 44px'],
          [844, 390, 'landscape'],
          [1440, 900, '168px 1170px 44px'],
        ] as const) {
          const result = await measure(
            chrome.client,
            `http://127.0.0.1:${String(address.port)}`,
            width,
            height,
            expectedColumns === 'landscape' || width === 390 ? true : undefined,
          );
          expect(result['viewport']).toEqual([width, height]);
          if (expectedColumns === 'landscape') {
            console.log(
              `${String(width)}x${String(height)}: mat ${String(result['matHeight'])}, columns ${String(result['boardColumns'])}, furniture ${JSON.stringify(result['furniture'])}`,
            );
            // Nothing at all is drawn above the mat, which is the whole of what
            // The playtester asked for on 2026-08-21: "I want the table to basically
            // take up the full landscape screen, you should need to return to
            // portrait mode if you want to click any of the tabs at the top".
            // This list is the assertion that carries it, and it used to hold
            // exactly the two bands she named — a 57px shell bar and a 44px
            // dealer strip, 101 of 390 — plus the 35.84px reduced-build notice
            // on a set that has one. `../../ui/src/styles/mobile.ts` takes all
            // three out of the drawing while a board is on the screen.
            expect(result['furniture']).toEqual([]);
            // So the mat gets essentially the whole screen: 382 of 390 when this
            // was written, against 273 before it and 194 before `mtg-l4w0`. 95%
            // is the floor, and what is under it is the mat's own padding.
            expect(Number(result['matHeight'])).toBeGreaterThanOrEqual(height * 0.95);
            // The left strip stays narrow; the collapsed panel is a touch
            // target over the far corner rather than a track beside the hand.
            const tracks = String(result['boardColumns']).split(' ');
            expect(tracks).toHaveLength(2);
            const askToggleWidth = Number(result['askToggleWidth']);
            expect(askToggleWidth).toBeGreaterThanOrEqual(TOUCH_TARGET_PX);
            expect(parseFloat(tracks[0] ?? '')).toBeCloseTo(askToggleWidth);
            expect(Number(result['railToggleWidth'])).toBeGreaterThanOrEqual(TOUCH_TARGET_PX);
            expect(result['mainScrollHeight']).toBe(result['mainClientHeight']);
            continue;
          }
          expect(result['documentScrollHeight']).toBe(result['documentClientHeight']);
          expect(result['documentScrollWidth']).toBe(result['documentClientWidth']);
          expect(result['beforeY']).toBe(0);
          expect(result['afterY']).toBe(0);
          expect(result['mainOverflowY']).toBe('auto');
          if (expectedColumns === null && height >= 844) {
            expect(result['mainScrollHeight']).toBe(result['mainClientHeight']);
          } else if (expectedColumns === null) {
            // A compact table may fit. If not, its main region owns the scroll.
            expect(result['verticalScrollers']).toEqual(
              Number(result['mainScrollHeight']) > Number(result['mainClientHeight'])
                ? [['main', ['mtg-shell__main']]]
                : [],
            );
          } else {
            expect(result['boardColumns']).toBe(expectedColumns);
            expect(result['mainScrollHeight']).toBe(result['mainClientHeight']);
          }
        }
      } finally {
        await runCleanupTasks([
          {
            name: 'browser process',
            run: () => (chrome === null ? Promise.resolve() : shutdownChrome(chrome)),
          },
          {
            name: 'development server',
            run: () => (server === null ? Promise.resolve() : server.close()),
          },
          {
            name: 'HTTP listener',
            run: () => (httpServer.listening ? closeHttpServer(httpServer) : Promise.resolve()),
          },
          {
            name: 'Chrome profile',
            run: () =>
              userDataDir === null ? Promise.resolve() : rm(userDataDir, { recursive: true, force: true }),
          },
          ...fixedPortBlockers.map((blocker) => ({
            name: `fixed-port blocker ${String(blocker.port)}`,
            run: () => closeHttpServer(blocker.server),
          })),
        ]);
      }
    },
    PHONE_SCROLL_BUDGET_MS,
  );
});
