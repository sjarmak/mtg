// @vitest-environment node
/**
 * The deck and sideboard split while drafting, in a real browser (issue 343).
 *
 * A live kernel draft (`./live-pick-split-entry.ts`) at 1280x800 and at a
 * 390x844 phone. Three picks are made, two of them into the sideboard through
 * the destination control beside the Pick button; one of the two is moved back
 * to the deck from the pool; the draft is then finished with every later pick
 * left at the default; and the builder the route opens must start from that
 * split rather than from the suggestion.
 *
 * What is measured, because jsdom can say none of it:
 *
 * - the destination control and the commit are on screen and uncovered, and on
 *   the phone the pinned commit bar is still one row tall, which is the height
 *   `../../src/styles/draft-mobile.ts` reserves above the tab row for it;
 * - the destination goes back to Deck after each pick;
 * - the pool head and the sideboard column agree on the split, and a move
 *   changes both;
 * - the builder's pool pane counts exactly the one sideboarded pick as not in
 *   the deck. The suggestion leaves about twenty out, so a builder that ignored
 *   the split reads twenty-odd here.
 *
 * Before the change there is no `Pick into` group, so every case fails on its
 * first reading.
 *
 * | size    | foot height | sideboard after moves | builder: not in deck |
 * | ------- | ----------- | --------------------- | -------------------- |
 * | before  | no control  | not drawn             | suggestion's ~22     |
 * | after   | one row     | 1                     | 1                    |
 */
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { describe, expect } from 'vitest';
import { livePage } from '../support/live-page';
import { browserIt, cleanupTarget, launchChrome, shutdownChrome } from '../support/chrome';
import { TOUCH_TARGET_PX } from '../../src/styles/touch';
import { contrastRatio, type Oklch } from '../support/oklch';

const ENTRY = join(dirname(fileURLToPath(import.meta.url)), 'live-pick-split-entry.ts');
const SLACK_PX = 1;
/** `../../src/styles/draft-mobile.ts`'s COMMIT_BAR at the rig's 16px root. */
const COMMIT_BAR_PX = TOUCH_TARGET_PX + 2 * 8 + 1;

const SETTLED = `new Promise((resolve, reject) => {
  const deadline = Date.now() + 20000;
  const check = () => {
    if (document.querySelector('[aria-label^="Draft pack"] button') !== null) {
      requestAnimationFrame(() => requestAnimationFrame(() => resolve(true)));
      return;
    }
    if (Date.now() > deadline) { reject(new Error('the draft never drew a pack')); return; }
    setTimeout(check, 25);
  };
  check();
})`;

/**
 * The three presses of one pick, each its own evaluation so React renders
 * between them: a press reads the state the last render left, and a Pick
 * pressed in the same task as the card it names finds itself still disabled.
 */
const CHOOSE = `(() => {
  const pack = document.querySelector('[aria-label^="Draft pack"]');
  if (pack === null) return false;
  pack.querySelector('button').click();
  return true;
})()`;
const DESTINATION = (into: 'Deck' | 'Sideboard'): string => `(() => {
  const dest = [...document.querySelectorAll('[aria-label="Pick into"] button')]
    .find((b) => b.textContent === '${into}');
  if (dest === undefined) throw new Error('no ${into} destination');
  dest.click();
  return true;
})()`;
const COMMIT = `(() => {
  const commit = [...document.querySelectorAll('.mtg-rail__foot > button')]
    .find((b) => /^Pick .+/.test(b.textContent ?? '') && !b.disabled);
  if (commit === undefined) throw new Error('no live Pick button');
  commit.click();
  return true;
})()`;

/** Selects the first sideboard strip and presses the rail's move button. */
const MOVE_BACK = `(() => {
  const cols = [...document.querySelectorAll('.mtg-draft__poolbox .mtg-strips__col')];
  const side = cols.find((c) => (c.getAttribute('aria-label') ?? '').startsWith('Sideboard'));
  if (side === undefined) throw new Error('no sideboard column');
  side.querySelector('.mtg-strips__card').click();
  return true;
})()`;
const PRESS_MOVE = `new Promise((resolve, reject) => {
  const findMove = () => [...document.querySelectorAll('button')].find((b) => b.textContent === 'Move to deck');
  if (findMove() === undefined) {
    document.querySelector('button[aria-label^="Inspect "]')?.click();
  }
  requestAnimationFrame(() => requestAnimationFrame(() => {
    const move = findMove();
    if (move === undefined) return reject(new Error('no Move to deck button'));
    move.click();
    resolve(true);
  }));
})`;

const READ_DRAFT = `(() => {
  const visible = (el) => {
    if (el === null || el === undefined) return null;
    const r = el.getBoundingClientRect();
    const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
    return {
      width: Math.round(r.width),
      inView: r.width > 0 && r.left >= -0.5 && r.right <= window.innerWidth + 0.5
        && r.top >= -0.5 && r.bottom <= window.innerHeight + 0.5,
      onTop: hit === el || el.contains(hit),
    };
  };
  const foot = [...document.querySelectorAll('.mtg-rail__foot')]
    .find((f) => f.getBoundingClientRect().width > 0) ?? null;
  const dest = foot?.querySelector('[aria-label="Pick into"]') ?? null;
  const buttons = dest === null ? [] : [...dest.querySelectorAll('button')];
  const cols = [...document.querySelectorAll('.mtg-draft__poolbox .mtg-strips__col')];
  const side = cols.find((c) => (c.getAttribute('aria-label') ?? '').startsWith('Sideboard'));
  const pack = document.querySelector('.mtg-work__scroll');
  const packBox = pack?.getBoundingClientRect();
  const readable = [...(pack?.querySelectorAll('.mtg-card') ?? [])].filter((card) => {
    const box = card.getBoundingClientRect();
    return box.top >= packBox.top && box.bottom <= packBox.bottom;
  }).length;
  return {
    packHeight: packBox?.height ?? 0,
    readable,
    commitOverflow: foot?.querySelector(':scope > button')?.scrollWidth - foot?.querySelector(':scope > button')?.clientWidth,
    hasControl: dest !== null,
    pressed: buttons.filter((b) => b.getAttribute('aria-pressed') === 'true').map((b) => b.textContent),
    deckButton: visible(buttons[0]),
    sideButton: visible(buttons[1]),
    commit: visible(foot?.querySelector(':scope > button')),
    footHeight: foot === null ? null : Math.round(foot.getBoundingClientRect().height),
    head: document.querySelector('.mtg-draft__pool .mtg-deck__pane-note')?.textContent ?? null,
    sideStrips: side === undefined ? 0 : side.querySelectorAll('.mtg-strips__card').length,
    pageOverflowX: document.documentElement.scrollWidth - document.documentElement.clientWidth,
  };
})()`;

const READ_BUILDER = `(() => ({
  pack: document.querySelector('[aria-label^="Draft pack"]') !== null,
  poolNote: document.querySelector('[data-pane="pool"] .mtg-deck__pane-note')?.textContent ?? null,
  stored: Object.keys(localStorage).filter((k) => k.startsWith('mtg.draft.split:')),
  picks: (globalThis.__draftParams?.picks ?? '').length > 0,
}))()`;

const PICK_COLORS_AT_ENABLE = `(() => {
  const pick = document.querySelector('.mtg-rail__foot > button[data-variant="primary"]:enabled');
  const animations = pick.getAnimations();
  animations.forEach((animation) => { animation.currentTime = 0; });
  const style = getComputedStyle(pick);
  const probe = document.createElement('span');
  pick.append(probe);
  const oklch = (value) => {
    probe.style.color = 'oklch(from ' + value + ' l c h)';
    return getComputedStyle(probe).color.slice(6, -1).split(' ').map(Number);
  };
  const pair = [oklch(style.color), oklch(style.backgroundColor)];
  probe.remove();
  animations.forEach((animation) => animation.finish());
  return pair;
})()`;

interface Control {
  readonly width: number;
  readonly inView: boolean;
  readonly onTop: boolean;
}

interface DraftReading {
  readonly packHeight: number;
  readonly readable: number;
  readonly commitOverflow: number;
  readonly hasControl: boolean;
  readonly pressed: readonly string[];
  readonly deckButton: Control | null;
  readonly sideButton: Control | null;
  readonly commit: Control | null;
  readonly footHeight: number | null;
  readonly head: string | null;
  readonly sideStrips: number;
  readonly pageOverflowX: number;
}

interface BuilderReading {
  readonly pack: boolean;
  readonly poolNote: string | null;
  readonly stored: readonly string[];
  readonly picks: boolean;
}

async function drive(
  width: number,
  height: number,
  landscape = false,
  coarse = landscape,
  withArt = false,
): Promise<{
  readonly readings: readonly DraftReading[];
  readonly builder: BuilderReading;
}> {
  const page = await livePage(ENTRY, 'Pick split');
  const directory = await mkdtemp(join(tmpdir(), 'mtg-pick-split-'));
  const userDataDir = await mkdtemp(join(tmpdir(), 'mtg-pick-split-chrome-'));
  const chrome = await launchChrome(userDataDir);
  const file = join(directory, 'split.html');
  await writeFile(file, page, 'utf8');
  let targetId = '';
  let sessionId = '';
  const evaluate = async (expression: string): Promise<unknown> => {
    const answer = await chrome.client.call(
      'Runtime.evaluate',
      { expression, returnByValue: true, awaitPromise: true },
      sessionId,
      30_000,
    );
    if (answer['exceptionDetails'] !== undefined) {
      throw new Error(`the draft page threw: ${JSON.stringify(answer['exceptionDetails'])}`);
    }
    return (answer['result'] as { readonly value?: unknown } | undefined)?.value;
  };
  const frame = (): Promise<unknown> =>
    evaluate(
      'new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve(true))))',
    );
  const read = async (): Promise<DraftReading> => {
    await frame();
    return (await evaluate(READ_DRAFT)) as DraftReading;
  };
  const touch = async (selector: string, minWidth = TOUCH_TARGET_PX): Promise<void> => {
    const target = (await evaluate(`(() => {
      const button = [...document.querySelectorAll(${JSON.stringify(selector)})]
        .find(b => b.getBoundingClientRect().width > 0);
      if (!button) throw new Error('no visible touch target');
      const box = button.getBoundingClientRect();
      const hit = [0.25, 0.5, 0.75].every(x => [0.25, 0.5, 0.75].every(y => {
        const top = document.elementFromPoint(box.left + box.width * x, box.top + box.height * y);
        return top === button || button.contains(top);
      }));
      return {
        x: box.left + box.width / 2, y: box.top + box.height / 2,
        left: box.left, right: box.right, top: box.top, bottom: box.bottom,
        width: box.width, height: box.height, hit, enabled: !button.disabled,
        inView: box.left >= 47 && box.right <= innerWidth - 47 && box.top >= 0 && box.bottom <= innerHeight - 34,
      };
    })()`)) as {
      readonly x: number;
      readonly y: number;
      readonly left: number;
      readonly right: number;
      readonly top: number;
      readonly bottom: number;
      readonly width: number;
      readonly height: number;
      readonly hit: boolean;
      readonly enabled: boolean;
      readonly inView: boolean;
    };
    expect(target.enabled, `${selector}: enabled`).toBe(true);
    expect(
      target.inView,
      `${selector}: inside native safe areas (box ${target.left.toFixed(1)},${target.top.toFixed(1)}..${target.right.toFixed(1)},${target.bottom.toFixed(1)} in ${String(width)}x${String(height)})`,
    ).toBe(true);
    expect(target.width, `${selector}: touch-sized width`).toBeGreaterThanOrEqual(minWidth);
    expect(target.height, `${selector}: touch-sized height`).toBeGreaterThanOrEqual(TOUCH_TARGET_PX);
    expect(target.hit, `${selector}: owns its touch surface`).toBe(true);
    await chrome.client.call(
      'Input.dispatchTouchEvent',
      { type: 'touchStart', touchPoints: [{ x: target.x, y: target.y }] },
      sessionId,
    );
    await chrome.client.call('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] }, sessionId);
    await frame();
  };
  try {
    const target = await chrome.client.call('Target.createTarget', { url: 'about:blank' });
    targetId = String(target['targetId']);
    const attached = await chrome.client.call('Target.attachToTarget', { targetId, flatten: true });
    sessionId = String(attached['sessionId']);
    await chrome.client.call('Page.enable', {}, sessionId);
    await chrome.client.call('Runtime.enable', {}, sessionId);
    await chrome.client.call(
      'Emulation.setDeviceMetricsOverride',
      { width, height, deviceScaleFactor: 1, mobile: width < 500 },
      sessionId,
    );
    if (coarse) {
      await chrome.client.call('Emulation.setTouchEmulationEnabled', { enabled: true }, sessionId);
      await chrome.client.call(
        'Emulation.setEmulatedMedia',
        { features: [{ name: 'pointer', value: 'coarse' }] },
        sessionId,
      );
    }
    await chrome.client.call(
      'Page.navigate',
      { url: pathToFileURL(file).href + (withArt ? '?art' : '') },
      sessionId,
    );
    await evaluate(SETTLED);
    if (landscape) {
      await evaluate(`(() => {
        const style = document.createElement('style');
        style.textContent = '.mtg-shell { padding: 0 47px 34px !important; }';
        document.head.append(style);
      })()`);
    }
    const pick = async (into: 'Deck' | 'Sideboard' | null): Promise<boolean> => {
      if (!((await evaluate(CHOOSE)) as boolean)) return false;
      await frame();
      if (into !== null) {
        await evaluate(DESTINATION(into));
        await frame();
      }
      if (landscape) {
        const before = await evaluate("globalThis.__draftParams?.picks ?? ''");
        await touch('.mtg-rail__foot > button[data-variant="primary"]', 100);
        expect(
          await evaluate("globalThis.__draftParams?.picks ?? ''"),
          'touch submits the selected pick',
        ).not.toBe(before);
      } else {
        await evaluate(COMMIT);
      }
      return true;
    };
    // Read with a card chosen: at a desk the foot is hidden until there is
    // something to commit (`../../src/styles/printed-reading.ts`).
    await evaluate(CHOOSE);
    const readings: DraftReading[] = [await read()];
    await pick('Sideboard');
    await frame();
    if (!coarse && width > 640) {
      await evaluate(`document.querySelector('button[aria-label="Collapse card viewer"]').click()`);
      const idle = await read();
      expect(idle.commit?.width, 'the collapsed viewer leaves room for Pick a card').toBeGreaterThanOrEqual(
        100,
      );
      expect(idle.commitOverflow, 'Pick a card is not clipped').toBeLessThanOrEqual(SLACK_PX);
      await evaluate(CHOOSE);
      const [ink, fill] = (await evaluate(PICK_COLORS_AT_ENABLE)) as [Oklch, Oklch];
      expect(
        contrastRatio(ink, fill),
        `Pick text is readable as soon as it enables (${contrastRatio(ink, fill).toFixed(2)}:1)`,
      ).toBeGreaterThanOrEqual(4.5);
      const selected = await read();
      expect(
        selected.commit?.width,
        'the collapsed viewer leaves room for the selected pick',
      ).toBeGreaterThanOrEqual(100);
      expect(selected.commit?.onTop, 'the selected pick is reachable under the pack').toBe(true);
      expect(selected.head, 'selecting a card does not commit it').toBe('0 in deck · 1 in sideboard');
      await evaluate(`document.querySelector('button[aria-label="Expand card viewer"]').click()`);
      await frame();
    }
    await evaluate(CHOOSE);
    if (coarse || width <= 640) {
      const [ink, fill] = (await evaluate(PICK_COLORS_AT_ENABLE)) as [Oklch, Oklch];
      expect(
        contrastRatio(ink, fill),
        `Pick text is readable as soon as it enables at ${String(width)}x${String(height)} (${contrastRatio(ink, fill).toFixed(2)}:1)`,
      ).toBeGreaterThanOrEqual(4.5);
    }
    readings.push(await read());
    await pick(null);
    await frame();
    await evaluate(CHOOSE);
    readings.push(await read());
    if (landscape) {
      const afterTwo = readings[2];
      expect(
        afterTwo?.readable,
        'three complete pack choices after two picks with native safe-area budget',
      ).toBeGreaterThanOrEqual(3);
      for (const [label, expanded] of [
        ['Hide pick bar', false],
        ['Show pick bar', true],
      ] as const) {
        await touch(`button[aria-label="${label}"]`);
        expect(
          await evaluate('document.querySelector(".mtg-draft__bar-toggle").getAttribute("aria-expanded")'),
          `${label}: touch changes the pick bar`,
        ).toBe(String(expanded));
      }
      await evaluate(`(() => {
        const expand = [...document.querySelectorAll('button')].find((b) => b.textContent === 'Expand picks');
        if (expand === undefined) throw new Error('no picks disclosure');
        expand.click();
      })()`);
      const expanded = await read();
      expect(expanded.packHeight, 'expanded picks must not reduce the pack to titles').toBeGreaterThanOrEqual(
        120,
      );
      expect(expanded.readable, 'expanded picks keep complete pack choices').toBeGreaterThanOrEqual(3);
      expect(expanded.commitOverflow, 'the visible Pick label is not cut').toBeLessThanOrEqual(1);
      expect(
        await evaluate(`(async () => {
            const rail = document.querySelector('.mtg-rail__body');
            if (rail !== null) {
              const card = rail.querySelector('.mtg-card');
              const rules = card.querySelector('.mtg-card__text');
              rail.scrollTop = rail.scrollHeight;
              await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
              const box = rules.getBoundingClientRect();
              const bounds = rail.getBoundingClientRect();
              const hit = document.elementFromPoint(box.left + box.width / 2, box.bottom - 2);
              const reachable = box.bottom <= card.getBoundingClientRect().bottom &&
                box.bottom <= bounds.bottom && box.bottom > bounds.top && rules.contains(hit);
              rail.scrollTop = 0;
              return reachable;
            }
            const inspect = document.querySelector('button[aria-label^="Inspect "]');
            if (inspect === null) return false;
            inspect.click();
            await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
            const overlay = document.querySelector('.mtg-fullview');
            const card = overlay?.querySelector('.mtg-card');
            const rules = card?.querySelector('.mtg-card__text');
            if (card == null || rules == null) return false;
            const box = rules.getBoundingClientRect();
            const cardBox = card.getBoundingClientRect();
            const hit = document.elementFromPoint(box.left + box.width / 2, Math.min(box.bottom - 2, innerHeight - 2));
            const reachable = box.height > 0 && box.bottom <= cardBox.bottom + 1 && (rules.contains(hit) || card.contains(hit));
            overlay.querySelector('.mtg-fullview__close')?.click();
            await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
            return reachable;
        })()`),
        'selected rules stay inside the complete face and can be reached by scrolling or inspecting',
      ).toBe(true);
    }
    await pick('Sideboard');
    await frame();
    await evaluate(CHOOSE);
    readings.push(await read());
    await evaluate(MOVE_BACK);
    await frame();
    await evaluate(PRESS_MOVE);
    await frame();
    await evaluate(CHOOSE);
    readings.push(await read());
    for (let guard = 0; guard < 60; guard += 1) {
      await frame();
      if (!(await pick(null))) break;
    }
    await frame();
    const builder = (await evaluate(READ_BUILDER)) as BuilderReading;
    return { readings, builder };
  } finally {
    if (targetId !== '' && sessionId !== '') {
      await cleanupTarget(chrome.client, targetId, sessionId).catch(() => undefined);
    }
    await shutdownChrome(chrome);
    await rm(directory, { recursive: true, force: true });
    await rm(userDataDir, { recursive: true, force: true });
  }
}

function expectSplit(at: string, phone: boolean, result: Awaited<ReturnType<typeof drive>>): void {
  const [fresh, sideboarded, decked, second, moved] = result.readings;
  expect(fresh?.hasControl, `${at}: no destination control beside Pick`).toBe(true);
  expect(fresh?.pressed, `${at}: the default destination is not Deck`).toEqual(['Deck']);
  expect(sideboarded?.pressed, `${at}: the destination did not fall back to Deck`).toEqual(['Deck']);
  expect(sideboarded?.head).toBe('0 in deck · 1 in sideboard');
  expect(decked?.head).toBe('1 in deck · 1 in sideboard');
  expect(second?.head).toBe('1 in deck · 2 in sideboard');
  expect(second?.sideStrips, `${at}: the sideboard column disagrees with its head`).toBe(2);
  expect(moved?.head, `${at}: Move to deck did not move the pick`).toBe('2 in deck · 1 in sideboard');
  expect(moved?.sideStrips).toBe(1);
  for (const reading of result.readings) {
    expect(reading.pageOverflowX, `${at}: the page scrolls sideways`).toBeLessThanOrEqual(SLACK_PX);
    for (const [name, control] of [
      ['Deck', reading.deckButton],
      ['Sideboard', reading.sideButton],
      ['the commit', reading.commit],
    ] as const) {
      expect(control?.inView, `${at}: ${name} is off screen`).toBe(true);
      expect(control?.onTop, `${at}: something is drawn over ${name}`).toBe(true);
    }
    expect(reading.commit?.width ?? 0, `${at}: the commit is crushed by the control`).toBeGreaterThanOrEqual(
      100,
    );
    if (phone) {
      expect(reading.footHeight ?? Infinity, `${at}: the pinned bar grew a second row`).toBeLessThanOrEqual(
        COMMIT_BAR_PX + SLACK_PX,
      );
    }
  }
  expect(result.builder.pack, `${at}: the draft did not finish`).toBe(false);
  expect(result.builder.stored, `${at}: no split was recorded`).toHaveLength(1);
  expect(result.builder.poolNote ?? '', `${at}: the builder did not start from the drafted split`).toContain(
    'Sideboard 1',
  );
}

describe('the deck and sideboard split while drafting', () => {
  browserIt(
    'picks into the sideboard, moves a pick back, and opens the builder on the split at 1280x800',
    async () => {
      expectSplit('1280x800', false, await drive(1280, 800));
    },
    180_000,
  );

  browserIt(
    'does the same on a 390x844 phone with the pinned bar one row tall',
    async () => {
      expectSplit('390x844', true, await drive(390, 844));
    },
    180_000,
  );

  browserIt(
    'keeps three complete pack choices after two picks within a landscape native safe-area budget',
    async () => {
      expectSplit('844x390', true, await drive(844, 390, true));
    },
    180_000,
  );

  browserIt(
    'keeps complete choices and the selected preview when picks expand with loaded illustrations',
    async () => {
      expectSplit('844x390 with illustrations', true, await drive(844, 390, true, true, true));
    },
    180_000,
  );

  for (const [width, height] of [
    [1024, 768],
    [1180, 800],
  ] as const) {
    browserIt(
      `keeps complete pack choices above the expanded picks on an ${width}x${height} tablet`,
      async () => {
        const result = await drive(width, height, false, true);
        expectSplit(`${width}x${height}`, false, result);
        expect(result.readings[2]?.readable, 'complete pack choices after two picks').toBeGreaterThanOrEqual(
          3,
        );
      },
      180_000,
    );
  }
});
