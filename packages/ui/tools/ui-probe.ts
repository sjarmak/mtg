import { mkdtemp, mkdir, readdir, rm, stat, writeFile } from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { basename, dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';
import type { ViteDevServer } from 'vite';
import {
  browserPresent,
  cleanupTarget,
  launchChrome,
  missingBrowserMessage,
  shutdownChrome,
} from '../test/support/chrome-driver';
import type { CdpClient } from '../test/support/chrome-driver';
import { resolveSet } from './resolve-set';
import { resolveOutDir } from './out-path';
import { installedPrintedAdmissions } from './printed-format-registry';
import { stagePrintedFormats } from './stage-printed-formats';
import { storeReleaseDates } from './printed-release-dates';
import { readUiProbeArgs, VISUAL_VIEWPORTS } from './ui-probe-args';
import type { UiProbeArgs, UiProbeStep } from './ui-probe-args';
import { SYMBOL_TOKENS, symbolAssetName } from '../src/card/symbols';
import { CLOSE_OPENED_SESSIONS, SESSION_TRACKER_SOURCE, closedSessionCount } from './ui-probe-sessions';

const UI_ROOT = fileURLToPath(new URL('..', import.meta.url));
const REPO_ROOT = resolve(UI_ROOT, '..', '..');
const ACTION_TIMEOUT_MS = 25_000;

interface ProbeBox {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

interface ProbeMeasure {
  readonly selector: string;
  readonly boxes: readonly ProbeBox[];
}

interface UiProbeEvidence {
  readonly screenshots: readonly string[];
  readonly page: string;
  readonly controls: string;
  readonly measures: string;
  readonly evidence: string;
}

export interface UiProbeResult extends UiProbeEvidence {
  readonly sessionsClosed: number;
}

function routeWithSource(route: string, source: string | undefined): string {
  if (source === undefined) return route;
  const question = route.indexOf('?');
  const path = question < 0 ? route : route.slice(0, question);
  const params = new URLSearchParams(question < 0 ? '' : route.slice(question + 1));
  params.set('source', `printed:${source}`);
  return `${path}?${params.toString()}`;
}

function pageHelpers(body: string): string {
  return `(async () => {
    const pause = (ms) => new Promise((done) => setTimeout(done, ms));
    const visible = (node) => node.getClientRects().length > 0 && getComputedStyle(node).visibility !== 'hidden';
    const nameOf = (node) => {
      const aria = node.getAttribute('aria-label');
      if (aria !== null) return aria.trim();
      const labeledBy = node.getAttribute('aria-label' + String.fromCharCode(108, 101, 100, 98, 121));
      if (labeledBy !== null) return labeledBy.split(/\\s+/u).map((id) => document.getElementById(id)?.textContent ?? '').join(' ').trim();
      if (node.id !== '') {
        const label = document.querySelector('label[for="' + CSS.escape(node.id) + '"]');
        if (label !== null) return (label.textContent ?? '').trim();
      }
      const parent = node.closest('label');
      if (parent !== null) return (parent.textContent ?? '').trim();
      return (node.getAttribute('alt') ?? node.getAttribute('title') ?? node.getAttribute('placeholder') ?? node.textContent ?? '').trim();
    };
    const controls = () => Array.from(document.querySelectorAll('button, a, input, textarea, select, summary, [role="button"], [role="link"], [role="tab"]')).filter(visible);
    const named = (want) => controls().filter((node) => nameOf(node) === want);
    const near = (want) => {
      const names = [...new Set(controls().map(nameOf).filter((name) => name.length > 0))];
      const folded = want.toLocaleLowerCase();
      const close = names.filter((name) => name.toLocaleLowerCase().includes(folded) || folded.includes(name.toLocaleLowerCase()));
      return (close.length > 0 ? close : names).slice(0, 30);
    };
    ${body}
  })()`;
}

function stepExpression(step: Exclude<UiProbeStep, { kind: 'hover' }>): string {
  if (step.kind === 'wait-text') {
    return pageHelpers(`
      const want = ${JSON.stringify(step.text)};
      const started = Date.now();
      while (!(document.body?.innerText ?? '').includes(want) && Date.now() - started < 20000) await pause(80);
      if (!(document.body?.innerText ?? '').includes(want)) throw new Error('page never contained ' + JSON.stringify(want));
      return true;
    `);
  }
  if (step.kind === 'measure') {
    return pageHelpers(`
      const selector = ${JSON.stringify(step.selector)};
      return Array.from(document.querySelectorAll(selector)).filter(visible).map((node) => {
        const box = node.getBoundingClientRect();
        return { x: box.x, y: box.y, width: box.width, height: box.height };
      });
    `);
  }
  const name = JSON.stringify(step.name);
  const action =
    step.kind === 'click'
      ? 'target.click();'
      : `
        if (!(target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement || target instanceof HTMLSelectElement)) throw new Error('control named ' + JSON.stringify(want) + ' does not accept text');
        target.focus();
        const valueSetter = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(target), 'value')?.set;
        if (valueSetter === undefined) throw new Error('control named ' + JSON.stringify(want) + ' has no native value setter');
        valueSetter.call(target, ${JSON.stringify(step.text)});
        target.dispatchEvent(new Event('input', { bubbles: true }));
        target.dispatchEvent(new Event('change', { bubbles: true }));
      `;
  return pageHelpers(`
    const want = ${name};
    const started = Date.now();
    let matches = named(want);
    while (matches.length === 0 && Date.now() - started < 20000) {
      await pause(80);
      matches = named(want);
    }
    if (matches.length !== 1) throw new Error('control named ' + JSON.stringify(want) + ' matched ' + String(matches.length) + '; near matches: ' + JSON.stringify(near(want)));
    const target = matches[0];
    ${action}
    await pause(120);
    return true;
  `);
}

async function evaluate<T>(
  client: CdpClient,
  sessionId: string,
  expression: string,
  timeoutMs = ACTION_TIMEOUT_MS,
): Promise<T> {
  const evaluated = await client.call(
    'Runtime.evaluate',
    { expression, awaitPromise: true, returnByValue: true },
    sessionId,
    timeoutMs,
  );
  if (evaluated['exceptionDetails'] !== undefined) {
    const details = evaluated['exceptionDetails'] as { exception?: { description?: string }; text?: string };
    throw new Error(details.exception?.description ?? details.text ?? 'page evaluation failed');
  }
  const result = evaluated['result'] as { value?: T } | undefined;
  return result?.value as T;
}

async function capture(client: CdpClient, sessionId: string, path: string): Promise<Record<string, unknown>> {
  const assets = await evaluate<Record<string, unknown>>(
    client,
    sessionId,
    pageHelpers(`
    await document.fonts.ready;
    const inFrame = (node) => {
      const b = node.getBoundingClientRect();
      return visible(node) && b.width > 0 && b.height > 0 && b.bottom > 0 && b.right > 0 && b.top < innerHeight && b.left < innerWidth;
    };
    const images = Array.from(document.querySelectorAll('img')).filter(inFrame);
    const failedImages = [];
    await Promise.all(images.map(async (image) => {
      try { await image.decode(); } catch { failedImages.push(image.currentSrc || image.src); }
    }));
    const symbols = Array.from(document.querySelectorAll('[data-art="image"], [data-symbol]')).filter(inFrame);
    const icons = Array.from(document.querySelectorAll('.mtg-card__seal--icon')).filter(inFrame);
    const cssImages = [...symbols, ...icons].flatMap((node) => {
      const style = getComputedStyle(node);
      const value = style.backgroundImage + ' ' + style.getPropertyValue('--mtg-set-icon');
      return Array.from(value.matchAll(/url\\(["']?([^"')]+)["']?\\)/g), (match) => match[1]);
    });
    await Promise.all([...new Set(cssImages)].map(async (src) => {
      const image = new Image(); image.src = src;
      try { await image.decode(); } catch { failedImages.push(src); }
    }));
    await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));
    return {
      screenshot: ${JSON.stringify(path)}, url: location.href,
      browser: navigator.userAgent,
      mode: document.querySelector('.mtg-shell')?.getAttribute('data-mtg-mode') ?? null,
      viewport: { width: innerWidth, height: innerHeight, pointer: matchMedia('(pointer: coarse)').matches ? 'coarse' : 'fine' },
      loadedArt: images.filter((image) => image.matches('.mtg-art__image') && image.naturalWidth > 0).length,
      pendingArt: Array.from(document.querySelectorAll('[data-art-state="pending"]')).filter(inFrame).length,
      symbolImages: symbols.filter((node) => getComputedStyle(node).backgroundImage !== 'none').length,
      fallbackSymbols: Array.from(document.querySelectorAll('.mtg-card [data-pip]:not([data-art="image"]), .mtg-card [data-symbol][data-glyph]')).filter(inFrame).length,
      symbolSources: [...new Set(cssImages)],
      setIcons: icons.length, failedImages,
      cardTitles: Array.from(document.querySelectorAll('.mtg-card[title]')).map((node) => node.getAttribute('title')),
    };
  `),
  );
  const frame = await client.call('Page.captureScreenshot', { format: 'png' }, sessionId, 15_000);
  await writeFile(path, Buffer.from(String(frame['data']), 'base64'));
  return assets;
}

async function hover(client: CdpClient, sessionId: string, selector: string): Promise<void> {
  const box = await evaluate<ProbeBox>(
    client,
    sessionId,
    pageHelpers(`
    const node = document.querySelector(${JSON.stringify(selector)});
    if (node === null || !visible(node)) throw new Error('hover target is absent or hidden');
    node.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    const b = node.getBoundingClientRect();
    return { x: b.x, y: b.y, width: b.width, height: b.height };
  `),
  );
  await client.call(
    'Input.dispatchMouseEvent',
    {
      type: 'mouseMoved',
      x: box.x + box.width / 2,
      y: box.y + box.height / 2,
    },
    sessionId,
  );
}

async function stagedAssetDefines(publicDir: string): Promise<Record<string, string>> {
  const files = async (dir: string): Promise<string[]> => {
    try {
      return await readdir(join(publicDir, dir));
    } catch (cause) {
      if ((cause as NodeJS.ErrnoException).code === 'ENOENT') return [];
      throw cause;
    }
  };
  const symbols = await files('symbols');
  const local = SYMBOL_TOKENS.every((token) => symbols.includes(`${symbolAssetName(token)}.svg`));
  const icons = (await files('set-icons'))
    .filter((name) => name.endsWith('.svg'))
    .map((name) => name.slice(0, -4));
  return {
    __MTG_SYMBOL_SET__: JSON.stringify(local ? 'local' : 'original'),
    __MTG_SET_ICONS__: JSON.stringify(icons.join(',')),
  };
}

async function stage(args: UiProbeArgs, publicDir: string): Promise<void> {
  if (args.set !== undefined) {
    const resolved = resolveSet([], args.set);
    if (!resolved.ok) throw new Error(resolved.message);
    await writeFile(join(publicDir, 'set.json'), resolved.json);
  }
  if (args.source !== undefined) {
    const installed = installedPrintedAdmissions(REPO_ROOT).formats;
    const source = installed.find((candidate) => basename(candidate.directory) === args.source);
    if (source === undefined) {
      throw new Error(`no installed printed format named ${args.source}`);
    }
    const { presentationCatalog, ...staged } = source;
    void presentationCatalog;
    await stagePrintedFormats([staged], publicDir, {
      releaseDateOf: storeReleaseDates(
        REPO_ROOT,
        staged.catalogs.map((catalog) => catalog.code),
      ).releaseDateOf,
    });
  }
}

async function startServer(
  args: UiProbeArgs,
  publicDir: string,
  isolated: boolean,
): Promise<{ server: ViteDevServer; origin: string }> {
  if (args.publicDir === undefined) await stage(args, publicDir);
  else if (!(await stat(publicDir)).isDirectory())
    throw new Error(`${publicDir} is not a staged public directory`);
  const server = await createServer({
    root: UI_ROOT,
    publicDir,
    configFile: join(UI_ROOT, 'vite.config.ts'),
    define: await stagedAssetDefines(publicDir),
    plugins: isolated
      ? [
          {
            name: 'ui-probe-no-backend',
            configResolved: (config) => {
              delete config.server.proxy;
            },
          },
        ]
      : [],
    server: { port: 0, strictPort: false, host: '127.0.0.1' },
    logLevel: 'error',
  });
  await server.listen();
  const address = server.httpServer?.address() as AddressInfo | null;
  if (address === null || address === undefined) {
    await server.close();
    throw new Error('Vite published no address');
  }
  return { server, origin: `http://127.0.0.1:${String(address.port)}` };
}

async function openPage(
  client: CdpClient,
  sessionId: string,
  args: UiProbeArgs,
  origin: string,
): Promise<void> {
  await client.call('Page.enable', {}, sessionId);
  await client.call(
    'Emulation.setDeviceMetricsOverride',
    {
      width: args.viewport.width,
      height: args.viewport.height,
      deviceScaleFactor: 2,
      mobile: args.viewport.pointer === 'coarse',
    },
    sessionId,
  );
  await client.call(
    'Emulation.setEmulatedMedia',
    {
      features: [
        { name: 'prefers-reduced-motion', value: 'reduce' },
        { name: 'pointer', value: args.viewport.pointer },
        { name: 'any-pointer', value: args.viewport.pointer },
      ],
    },
    sessionId,
  );
  if (args.viewport.pointer === 'coarse') {
    await client.call('Emulation.setTouchEmulationEnabled', { enabled: true }, sessionId);
  }
  await client.call('Page.addScriptToEvaluateOnNewDocument', { source: SESSION_TRACKER_SOURCE }, sessionId);
  const route = routeWithSource(args.route, args.source);
  const navigation = await client.call('Page.navigate', { url: `${origin}/${route}` }, sessionId);
  if (navigation['errorText'] !== undefined) {
    throw new Error(`could not load ${origin}/${route}: ${String(navigation['errorText'])}`);
  }
  await evaluate(
    client,
    sessionId,
    pageHelpers(`
      const started = Date.now();
      while ((document.readyState !== 'complete' || document.body === null) && Date.now() - started < 20000) await pause(80);
      if (document.body === null) throw new Error('page never drew a body');
      await pause(400);
      return true;
    `),
  );
}

async function captureEvidence(
  client: CdpClient,
  sessionId: string,
  args: UiProbeArgs,
  out: string,
  finalOnly: boolean,
): Promise<UiProbeEvidence> {
  const screenshots: string[] = [];
  const frames: Record<string, unknown>[] = [];
  const measures: ProbeMeasure[] = [];
  if (!finalOnly) {
    const initial = join(out, 'step-00.png');
    frames.push(await capture(client, sessionId, initial));
    screenshots.push(initial);
  }
  for (const [index, step] of args.steps.entries()) {
    if (step.kind === 'hover') await hover(client, sessionId, step.selector);
    else {
      const value = await evaluate<readonly ProbeBox[]>(client, sessionId, stepExpression(step));
      if (step.kind === 'measure') measures.push({ selector: step.selector, boxes: value });
    }
    if (!finalOnly) {
      const path = join(out, `step-${String(index + 1).padStart(2, '0')}.png`);
      frames.push(await capture(client, sessionId, path));
      screenshots.push(path);
    }
  }
  if (finalOnly) {
    const path = join(out, 'final.png');
    frames.push(await capture(client, sessionId, path));
    screenshots.push(path);
  }
  const page = join(out, 'page.txt');
  const controls = join(out, 'controls.json');
  const measuresPath = join(out, 'measures.json');
  const evidence = join(out, 'evidence.json');
  const pageText = await evaluate<string>(client, sessionId, 'document.body.innerText');
  const controlRows = await evaluate<readonly unknown[]>(
    client,
    sessionId,
    pageHelpers(`
      return controls().map((node) => ({
        role: node.getAttribute('role') ?? node.tagName.toLocaleLowerCase(),
        name: nameOf(node),
        enabled: !node.hasAttribute('disabled') && node.getAttribute('aria-disabled') !== 'true'
      }));
    `),
  );
  await Promise.all([
    writeFile(page, `${pageText.trim()}\n`),
    writeFile(controls, `${JSON.stringify(controlRows, null, 2)}\n`),
    writeFile(measuresPath, `${JSON.stringify(measures, null, 2)}\n`),
    writeFile(
      evidence,
      `${JSON.stringify(
        {
          capturedAt: new Date().toISOString(),
          candidateCommit: execFileSync('git', ['rev-parse', 'HEAD'], {
            cwd: REPO_ROOT,
            encoding: 'utf8',
          }).trim(),
          candidateTree: execFileSync('git', ['rev-parse', 'HEAD^{tree}'], {
            cwd: REPO_ROOT,
            encoding: 'utf8',
          }).trim(),
          candidateDirty:
            execFileSync('git', ['status', '--porcelain'], { cwd: REPO_ROOT, encoding: 'utf8' }).trim() !==
            '',
          args,
          frames,
        },
        null,
        2,
      )}\n`,
    ),
  ]);
  const final = frames.at(-1)!;
  if (
    args.requireArt === true &&
    (final['mode'] === null ||
      Number(final['loadedArt']) === 0 ||
      Number(final['pendingArt']) > 0 ||
      Number(final['fallbackSymbols']) > 0 ||
      (final['failedImages'] as unknown[]).length > 0)
  ) {
    throw new Error(
      `Representative capture needs Shell, loaded card art, current symbols, no visible pending art and no failed images; see ${evidence}`,
    );
  }
  return { screenshots, page, controls, measures: measuresPath, evidence };
}

async function closeOpenedSessions(client: CdpClient, sessionId: string): Promise<number> {
  return closedSessionCount(await evaluate<readonly number[]>(client, sessionId, CLOSE_OPENED_SESSIONS));
}

function messageOf(cause: unknown): string {
  return cause instanceof Error ? cause.message : String(cause);
}

async function probePage(
  client: CdpClient,
  sessionId: string,
  args: UiProbeArgs,
  origin: string,
  out: string,
  finalOnly: boolean,
): Promise<UiProbeResult> {
  let evidence: UiProbeEvidence;
  try {
    await openPage(client, sessionId, args, origin);
    evidence = await captureEvidence(client, sessionId, args, out, finalOnly);
  } catch (cause) {
    const unclosed = await closeOpenedSessions(client, sessionId).then(
      () => null,
      (reason: unknown) => reason,
    );
    if (unclosed === null) throw cause;
    throw new Error(`${messageOf(cause)}; and then ${messageOf(unclosed)}`, { cause });
  }
  return { ...evidence, sessionsClosed: await closeOpenedSessions(client, sessionId) };
}

async function probeViewport(
  client: CdpClient,
  args: UiProbeArgs,
  origin: string,
  out: string,
  matrix: boolean,
): Promise<UiProbeResult> {
  const context = matrix ? await client.call('Target.createBrowserContext') : undefined;
  const browserContextId = context === undefined ? undefined : String(context['browserContextId']);
  let targetId: string | null = null;
  let sessionId: string | null = null;
  try {
    const target = await client.call('Target.createTarget', { url: 'about:blank', browserContextId });
    targetId = String(target['targetId']);
    const attached = await client.call('Target.attachToTarget', { targetId, flatten: true });
    sessionId = String(attached['sessionId']);
    return await probePage(client, sessionId, args, origin, out, matrix);
  } finally {
    if (browserContextId !== undefined) {
      await client.call('Target.disposeBrowserContext', { browserContextId });
    } else if (targetId !== null) {
      await cleanupTarget(client, targetId, sessionId).catch(() => undefined);
    }
  }
}

async function runUiProbes(args: UiProbeArgs, matrix: boolean): Promise<readonly UiProbeResult[]> {
  if (!browserPresent) throw new Error(missingBrowserMessage());
  const out = resolveOutDir(args.out, REPO_ROOT);
  if (matrix) {
    await mkdir(dirname(out), { recursive: true });
    await mkdir(out);
  } else await mkdir(out, { recursive: true });
  const stagingDir = await mkdtemp(join(tmpdir(), 'mtg-ui-probe-public-'));
  const userDataDir = await mkdtemp(join(tmpdir(), 'mtg-ui-probe-chrome-'));
  let server: ViteDevServer | null = null;
  let chrome: Awaited<ReturnType<typeof launchChrome>> | null = null;
  try {
    const running =
      args.url === undefined
        ? await startServer(args, args.publicDir === undefined ? stagingDir : resolve(args.publicDir), matrix)
        : null;
    server = running?.server ?? null;
    const origin = (running?.origin ?? args.url!).replace(/\/$/u, '');
    chrome = await launchChrome(userDataDir);
    const results: UiProbeResult[] = [];
    for (const viewport of matrix ? VISUAL_VIEWPORTS : [args.viewport]) {
      const directory = matrix ? join(out, viewport.name) : out;
      if (matrix) await mkdir(directory);
      results.push(await probeViewport(chrome.client, { ...args, viewport }, origin, directory, matrix));
    }
    return results;
  } finally {
    if (chrome !== null) await shutdownChrome(chrome).catch(() => undefined);
    if (server !== null) await server.close().catch(() => undefined);
    await Promise.all([
      rm(userDataDir, { recursive: true, force: true }),
      rm(stagingDir, { recursive: true, force: true }),
    ]);
  }
}

export async function runUiProbe(args: UiProbeArgs): Promise<UiProbeResult> {
  return (await runUiProbes(args, false))[0]!;
}

async function main(): Promise<void> {
  const parsed = readUiProbeArgs(process.argv.slice(2));
  if (typeof parsed === 'string') throw new Error(parsed);
  const { viewportMatrix, ...args } = parsed;
  if (viewportMatrix)
    process.stderr.write('Visual preview only: no backend, landing tests or native acceptance.\n');
  for (const result of await runUiProbes(args, viewportMatrix)) {
    for (const path of [
      ...result.screenshots,
      result.page,
      result.controls,
      result.measures,
      result.evidence,
    ]) {
      process.stdout.write(`${path}\n`);
    }
    if (result.sessionsClosed > 0) {
      process.stderr.write(`closed ${String(result.sessionsClosed)} game session(s) this probe opened\n`);
    }
  }
}

const isEntrypoint =
  process.argv[1] !== undefined && resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isEntrypoint) {
  main().catch((cause: unknown) => {
    process.stderr.write(`${messageOf(cause)}\n`);
    process.exitCode = 1;
  });
}
