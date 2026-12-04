import { copyFile, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect } from 'vitest';
import { runUiProbe } from '../../tools/ui-probe';
import { browserIt } from '../support/chrome';
import { SYMBOL_TOKENS, symbolAssetName } from '../../src/card/symbols';

const SET_FIXTURE = fileURLToPath(
  new URL('../../../setgen/fixtures/sets/tideglass-reach.set.json', import.meta.url),
);

browserIt(
  'uses staged art and symbol assets without changing them, and refuses pending art',
  async () => {
    const root = await mkdtemp(join(tmpdir(), 'mtg-ui-probe-assets-test-'));
    const publicDir = join(root, 'public');
    try {
      await mkdir(join(publicDir, 'symbols'), { recursive: true });
      await mkdir(join(publicDir, 'set-icons'));
      await copyFile(SET_FIXTURE, join(publicDir, 'set.json'));
      const svg =
        '<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"><circle cx="5" cy="5" r="4"/></svg>';
      for (const token of SYMBOL_TOKENS) {
        await writeFile(join(publicDir, 'symbols', `${symbolAssetName(token)}.svg`), svg);
      }
      await writeFile(join(publicDir, 'set-icons', 'TGR.svg'), svg);
      const set = JSON.parse(await readFile(SET_FIXTURE, 'utf8')) as { cards: { id: string }[] };
      const art = JSON.stringify({
        formatVersion: 2,
        art: Object.fromEntries(
          set.cards.map(({ id }) => [
            id,
            [
              {
                href: `data:image/svg+xml,${encodeURIComponent(svg)}`,
                alt: 'Test illustration',
              },
            ],
          ]),
        ),
      });
      await writeFile(join(publicDir, 'art.json'), art);
      const args = {
        out: join(root, 'artifacts'),
        publicDir,
        requireArt: true,
        route: '#/cards',
        viewport: { name: 'desktop', width: 1440, height: 900, pointer: 'fine' as const },
        steps: [{ kind: 'wait-text' as const, text: '90 of 90 shown' }],
      };
      const result = await runUiProbe(args);
      const evidence = JSON.parse(await readFile(result.evidence, 'utf8'));
      expect(evidence.frames.at(-1)).toMatchObject({
        mode: 'cards',
        pendingArt: 0,
        failedImages: [],
      });
      expect(evidence.frames.at(-1).loadedArt).toBeGreaterThan(0);
      expect(evidence.frames.at(-1).symbolImages).toBeGreaterThan(0);
      expect(evidence.frames.at(-1).fallbackSymbols).toBe(0);
      expect(evidence.frames.at(-1).setIcons).toBeGreaterThan(0);
      expect(await readFile(join(publicDir, 'art.json'), 'utf8')).toBe(art);
      const hovered = await runUiProbe({
        ...args,
        // Sealed adds basic lands outside this fixture's illustration manifest.
        // This run checks mouse hover, while the gallery above checks assets.
        requireArt: false,
        route: '#/play/sealed',
        out: join(root, 'hover'),
        steps: [
          { kind: 'click', name: 'Generate sealed pool' },
          { kind: 'click', name: 'Play this deck' },
          { kind: 'click', name: 'Roll for first' },
          { kind: 'click', name: 'Begin' },
          { kind: 'click', name: 'Keep this hand' },
          { kind: 'hover', selector: '[data-slot="hand"] .mtg-card' },
          { kind: 'measure', selector: '.mtg-zoom' },
        ],
      });
      const measures = JSON.parse(await readFile(hovered.measures, 'utf8'));
      expect(measures[0].boxes).toEqual([
        expect.objectContaining({ width: expect.any(Number), height: expect.any(Number) }),
      ]);
      expect(measures[0].boxes[0].width).toBeGreaterThan(100);
      await writeFile(join(publicDir, 'art.json'), '{"formatVersion":2,"art":{}}');
      await expect(runUiProbe({ ...args, out: join(root, 'pending') })).rejects.toThrow(
        'Representative capture',
      );
      await writeFile(join(publicDir, 'art.json'), art);
      await rm(join(publicDir, 'symbols', 'W.svg'));
      await expect(runUiProbe({ ...args, out: join(root, 'fallback') })).rejects.toThrow(
        'Representative capture',
      );
      const fallback = JSON.parse(await readFile(join(root, 'fallback', 'evidence.json'), 'utf8'));
      expect(fallback.frames.at(-1).loadedArt).toBeGreaterThan(0);
      expect(fallback.frames.at(-1).fallbackSymbols).toBeGreaterThan(0);
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  },
  60_000,
);

browserIt(
  'probes the staged app and writes readable browser evidence',
  async () => {
    const root = await mkdtemp(join(tmpdir(), 'mtg-ui-probe-test-'));
    const out = join(root, 'artifacts');
    try {
      const result = await runUiProbe({
        out,
        route: '#/play',
        viewport: { name: 'phone-landscape', width: 844, height: 390, pointer: 'coarse' },
        steps: [
          { kind: 'click', name: 'Draft' },
          { kind: 'wait-text', text: 'No set staged' },
          { kind: 'measure', selector: '[aria-label="Playing with"]' },
        ],
      });
      expect(result.screenshots).toHaveLength(4);
      const png = await readFile(result.screenshots[3]!);
      expect(png.subarray(0, 8)).toEqual(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]));
      expect(png.readUInt32BE(16)).toBeGreaterThan(0);
      expect(png.readUInt32BE(20)).toBeGreaterThan(0);
      expect(await readFile(result.page, 'utf8')).toContain('No set staged');
      expect(JSON.parse(await readFile(result.measures, 'utf8'))).toEqual([
        { selector: '[aria-label="Playing with"]', boxes: expect.any(Array) },
      ]);
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  },
  30_000,
);

browserIt(
  'types through a controlled input and updates the page state',
  async () => {
    const root = await mkdtemp(join(tmpdir(), 'mtg-ui-probe-type-test-'));
    try {
      const result = await runUiProbe({
        out: join(root, 'artifacts'),
        route: '#/cards',
        set: SET_FIXTURE,
        viewport: { name: 'desktop', width: 1440, height: 900, pointer: 'fine' },
        steps: [{ kind: 'type', name: 'Search cards', text: 'zzzznomatchzzzz' }],
      });
      expect(await readFile(result.page, 'utf8')).toContain('0 of 90 shown');
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  },
  30_000,
);

browserIt(
  'selects the staged printed source',
  async () => {
    const root = await mkdtemp(join(tmpdir(), 'mtg-ui-probe-source-test-'));
    try {
      const result = await runUiProbe({
        out: join(root, 'artifacts'),
        route: '#/cards',
        source: 'isd',
        viewport: { name: 'desktop', width: 1440, height: 900, pointer: 'fine' },
        steps: [{ kind: 'wait-text', text: 'Innistrad' }],
      });
      expect(await readFile(result.page, 'utf8')).not.toContain('no set staged');
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  },
  30_000,
);
