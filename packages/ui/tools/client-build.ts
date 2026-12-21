import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { mkdir, readFile, readdir, realpath, writeFile } from 'node:fs/promises';
import { basename, dirname, resolve, relative, sep } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';
import { build, type Plugin } from 'vite';
import { readSetDocument } from './resolve-set';
import { readClientAssets } from './client-assets';
import { readCommanderTable } from './local-commander';
import { ArtManifestSchema } from '@mtg/render-spec';
import { COMPILED_MOMIR_FILE, CompiledMomirSchema, type CompiledMomir } from '../src/lab/compiled-momir';
import {
  COMPILED_BATTLE_BOX_FILE,
  CompiledBattleBoxSchema,
  type CompiledBattleBox,
} from '../src/lab/battle-box';
import {
  COMPILED_HISTORICAL_DECKS_FILE,
  CompiledHistoricalDecksSchema,
  type CompiledHistoricalDecks,
} from '../src/lab/historical-decks';
import {
  CURATED_MOMIR_FILE,
  CuratedMomirSchema,
  MOMIR_BASICS,
  type CuratedMomir,
} from '../src/lab/curated-momir';
import { NATIVE_TABLE_ART } from '../src/lab/native-table-art';

const UI_ROOT = fileURLToPath(new URL('..', import.meta.url));

interface ClientBuildOptions {
  readonly outDir: string;
  readonly setPath: string;
  readonly assetsPath?: string;
  readonly publicDir?: string;
  readonly commanderTablePath?: string;
  readonly curatedMomir?: CuratedMomir;
  readonly compiledMomir?: CompiledMomir;
  readonly compiledBattleBox?: CompiledBattleBox;
  readonly compiledHistoricalDecks?: CompiledHistoricalDecks;
  /** Optional display title override for external builds (`<title>`, web manifest, and top-bar mark). */
  readonly appTitle?: string;
  /** Optional SVG markup override for `client-icon.svg` in external builds. */
  readonly iconSvg?: string;
  /** Omits the Commander Play sub-tab for builds that ship no Commander decks. */
  readonly hideCommander?: boolean;
  /** Omits Forge-only Play sources, Legacy Cube, and Forge gateway checks for DSL-only external builds. */
  readonly nativeOnly?: boolean;
  /** Rewrites every emitted JS chunk before the receipt and service-worker hashes are taken. Unset for internal builds. */
  readonly rewriteChunk?: (code: string, fileName: string) => string;
}

function escapeHtml(value: string): string {
  return value.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
}

function offlineClient(
  setJson: string,
  selected: Readonly<Record<string, Uint8Array>>,
  appTitle?: string,
  iconSvg?: string,
): Plugin {
  const manifestName = appTitle ?? 'MTG Lab';
  return {
    name: 'mtg-offline-client',
    transformIndexHtml: (html) => ({
      html:
        appTitle === undefined
          ? html
          : html.replace(/<title>[^<]*<\/title>/, `<title>${escapeHtml(appTitle)}</title>`),
      tags: [
        { tag: 'link', attrs: { rel: 'manifest', href: './manifest.webmanifest' }, injectTo: 'head' },
        { tag: 'script', attrs: { src: './client-register.js', defer: true }, injectTo: 'head' },
      ],
    }),
    generateBundle: {
      order: 'post',
      handler(_options, bundle) {
        const assets: Readonly<Record<string, string | Uint8Array>> = {
          ...selected,
          'set.json': setJson,
          'manifest.webmanifest': JSON.stringify({
            id: './',
            name: manifestName,
            short_name: manifestName,
            start_url: './',
            scope: './',
            display: 'standalone',
            background_color: '#201b17',
            theme_color: '#201b17',
            icons: [{ src: './client-icon.svg', sizes: 'any', type: 'image/svg+xml', purpose: 'any' }],
          }),
          'client-icon.svg':
            iconSvg ??
            '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512"><rect width="512" height="512" rx="100" fill="#131a26"/><polygon points="256,56 436,158 436,354 256,456 76,354 76,158" fill="#526f96" stroke="#b3c7e0" stroke-width="10" stroke-linejoin="round"/><polygon points="256,120 374,324 138,324" fill="#5b7aa3" stroke="#c3d4ea" stroke-width="8" stroke-linejoin="round"/><polyline points="256,56 256,120 436,158 374,324 436,354 256,456 374,324 138,324 256,456 76,354 138,324 76,158 256,120" fill="none" stroke="#c3d4ea" stroke-width="7" stroke-linejoin="round"/><text x="256" y="294" text-anchor="middle" font-family="ui-monospace,monospace" font-weight="700" font-size="108" fill="#f6f3ed">20</text></svg>',
          'client-register.js': `if ('serviceWorker' in navigator && window.isSecureContext) {
  navigator.serviceWorker.register('./sw.js', { scope: './' }).catch(error => {
    console.error(${JSON.stringify(`${manifestName} offline installation failed:`)}, error);
  });
}`,
        };
        const files = [...Object.keys(bundle), ...Object.keys(assets)].sort();
        const hash = createHash('sha256');
        for (const file of files) {
          const output = bundle[file];
          hash.update(file);
          hash.update(assets[file] ?? (output?.type === 'chunk' ? output.code : (output?.source ?? '')));
        }
        for (const [fileName, source] of Object.entries(assets))
          this.emitFile({ type: 'asset', fileName, source });
        this.emitFile({ type: 'asset', fileName: 'sw.js', source: serviceWorker(files, hash.digest('hex')) });
      },
    },
  };
}

function serviceWorker(files: readonly string[], revision: string): string {
  return `const scope = self.registration.scope;
const prefix = 'mtg-client:' + scope + ':';
const cacheName = prefix + ${JSON.stringify(revision)};
const urls = ${JSON.stringify(files)}.map(file => new URL(file, scope).href);
const symbols = new Set(${JSON.stringify(files.filter((file) => file.startsWith('symbols/')))}.map(file => new URL(file, scope).href));
const allowed = new Set(urls);
self.addEventListener('install', event => {
  event.waitUntil(caches.open(cacheName).then(cache => cache.addAll(urls)));
});
self.addEventListener('activate', event => {
  event.waitUntil(caches.keys().then(keys => Promise.all(
    keys.filter(key => key.startsWith(prefix) && key !== cacheName).map(key => caches.delete(key))
  )).then(() => self.clients.claim()));
});
self.addEventListener('fetch', event => {
  if (event.request.method !== 'GET') return;
  const url = new URL(event.request.url);
  url.hash = '';
  if (symbols.has(url.origin + url.pathname)) url.search = '';
  if (url.href === scope) url.pathname += 'index.html';
  if (!allowed.has(url.href)) return;
  event.respondWith(caches.open(cacheName).then(async cache => {
    const cached = await cache.match(url.href);
    return cached || fetch(event.request);
  }));
});
`;
}

export async function buildClient(options: ClientBuildOptions): Promise<void> {
  const set = readSetDocument(options.setPath, 'the client kernel set');
  if (!set.ok) throw new Error(set.message);
  if ((options.assetsPath === undefined) !== (options.publicDir === undefined))
    throw new Error('Client assets require both --assets and --public-dir');
  const assets =
    options.assetsPath !== undefined && options.publicDir !== undefined
      ? await readClientAssets(options.assetsPath, options.publicDir)
      : undefined;
  const selectedSet = assets?.files['set.json'];
  if (selectedSet !== undefined && !Buffer.from(selectedSet).equals(Buffer.from(set.json)))
    throw new Error('Selected set.json differs from --set');
  const outDir = resolve(options.outDir);
  const insideUi = relative(UI_ROOT, outDir);
  if (insideUi === '' || (!insideUi.startsWith(`..${sep}`) && insideUi !== '..')) {
    throw new Error(
      'Client output must be outside packages/ui so it cannot replace source or staged lab assets',
    );
  }
  const canonicalOutput = resolve(await realpath(dirname(outDir)), basename(outDir));
  for (const root of [UI_ROOT, ...(options.publicDir === undefined ? [] : [options.publicDir])]) {
    const inside = relative(await realpath(root), canonicalOutput);
    if (inside === '' || (inside !== '..' && !inside.startsWith(`..${sep}`)))
      throw new Error('Client output must be outside source and resource directories');
  }
  const repoRoot = resolve(UI_ROOT, '..', '..');
  const momir = options.curatedMomir === undefined ? null : CuratedMomirSchema.parse(options.curatedMomir);
  const git = (...args: string[]): string =>
    execFileSync('git', args, { cwd: repoRoot, encoding: 'utf8' }).trim();
  const source = {
    commit: git('rev-parse', 'HEAD'),
    tree: git('rev-parse', 'HEAD^{tree}'),
    dirty: git('status', '--porcelain') !== '',
  };
  const defines = {
    __MTG_SYMBOL_SET__: assets?.manifest.symbolSet ?? 'original',
    __MTG_SET_ICONS__: assets?.manifest.setIcons ?? '',
    __MTG_PRINTED_ART_ALIASES__: Object.fromEntries(
      Object.entries(assets?.manifest.printedArtAliases ?? {}).map(([url, path]) => [url, `./${path}`]),
    ),
  };
  const commanderTable =
    options.commanderTablePath === undefined ? null : readCommanderTable(options.commanderTablePath);
  const requiredArtIds = new Set(
    [
      ...(momir !== null || options.compiledMomir !== undefined ? MOMIR_BASICS : []),
      ...(momir === null ? [] : momir.entries.map(({ card }) => card)),
      ...(commanderTable?.decks.flatMap(({ commander, alternativeCommanders, cards }) => [
        commander,
        ...alternativeCommanders,
        ...cards,
      ]) ?? []),
    ].map(({ id }) => id),
  );
  if (requiredArtIds.size > 0) validateTableArt(assets?.files ?? {}, requiredArtIds);
  const commanderJson = JSON.stringify(commanderTable);
  const selectedFiles: Readonly<Record<string, Uint8Array>> = {
    ...assets?.files,
    ...(momir === null ? {} : { [CURATED_MOMIR_FILE]: Buffer.from(JSON.stringify(momir)) }),
    ...(options.compiledMomir === undefined
      ? {}
      : {
          [COMPILED_MOMIR_FILE]: Buffer.from(
            JSON.stringify(CompiledMomirSchema.parse(options.compiledMomir)),
          ),
        }),
    ...(options.compiledBattleBox === undefined
      ? {}
      : {
          [COMPILED_BATTLE_BOX_FILE]: Buffer.from(
            JSON.stringify(CompiledBattleBoxSchema.parse(options.compiledBattleBox)),
          ),
        }),
    ...(options.compiledHistoricalDecks === undefined
      ? {}
      : {
          [COMPILED_HISTORICAL_DECKS_FILE]: Buffer.from(
            JSON.stringify(CompiledHistoricalDecksSchema.parse(options.compiledHistoricalDecks)),
          ),
        }),
  };
  const staticManifestAssets = [
    ...new Set([
      'set.json',
      ...Object.keys(selectedFiles).filter((path) => path.endsWith('.json') || path.endsWith('.jsonl')),
    ]),
  ].sort();
  await mkdir(outDir);
  await build({
    configFile: resolve(UI_ROOT, 'vite.config.ts'),
    base: './',
    publicDir: false,
    define: {
      ...Object.fromEntries(Object.entries(defines).map(([key, value]) => [key, JSON.stringify(value)])),
      __MTG_COMMANDER_TABLE__: commanderJson,
      __MTG_APP_TITLE__: JSON.stringify(options.appTitle ?? null),
      __MTG_HIDE_COMMANDER__: JSON.stringify(options.hideCommander === true),
      __MTG_NATIVE_ONLY__: JSON.stringify(options.nativeOnly === true),
      __MTG_STATIC_CLIENT__: 'true',
      __MTG_STATIC_ASSETS__: JSON.stringify(staticManifestAssets),
    },
    plugins: [
      ...(options.rewriteChunk === undefined
        ? []
        : [
            {
              name: 'mtg-rewrite-chunk',
              renderChunk: (code: string, chunk: { readonly fileName: string }) => ({
                code: options.rewriteChunk!(code, chunk.fileName),
                map: null,
              }),
            } satisfies Plugin,
          ]),
      offlineClient(set.json, selectedFiles, options.appTitle, options.iconSvg),
    ],
    build: { outDir, emptyOutDir: false, rollupOptions: { input: resolve(UI_ROOT, 'index.html') } },
  });
  const files = [];
  for (const path of (await readdir(outDir, { recursive: true, withFileTypes: true }))
    .filter((entry) => entry.isFile())
    .map((entry) => relative(outDir, resolve(entry.parentPath, entry.name)).split(sep).join('/'))
    .sort()) {
    files.push({
      path,
      sha256: createHash('sha256')
        .update(await readFile(resolve(outDir, path)))
        .digest('hex'),
    });
  }
  await writeFile(
    resolve(outDir, 'client-build.json'),
    JSON.stringify(
      {
        formatVersion: 1,
        source,
        defines,
        assets: assets?.manifest ?? null,
        ...(commanderTable === null
          ? {}
          : {
              commanderTableSha256: createHash('sha256').update(commanderJson).digest('hex'),
            }),
        files,
      },
      null,
      2,
    ),
  );
}

function validateTableArt(files: Readonly<Record<string, Uint8Array>>, ids: ReadonlySet<string>): void {
  const bytes = files[NATIVE_TABLE_ART];
  if (bytes === undefined) throw new Error(`Native tables require ${NATIVE_TABLE_ART} in --assets`);
  const { art } = ArtManifestSchema.parse(JSON.parse(Buffer.from(bytes).toString('utf8')));
  const missing = [...ids].filter((id) => !Object.hasOwn(art, id));
  if (missing.length > 0) throw new Error(`Missing native table art for: ${missing.sort().join(', ')}`);
  const checked = new Set([...ids, ...Object.keys(art).filter((id) => id.startsWith('token-'))]);
  for (const id of checked) {
    for (const { href } of art[id]!) {
      if (
        !/^(?:art|sets\/[a-z0-9_-]+\/art)\/[a-z0-9_./-]+\.(?:jpg|jpeg|png|webp|avif|gif|svg)$/i.test(href) ||
        !files[href]?.length
      ) {
        throw new Error(`Unbundled native table illustration for ${id}: ${href}`);
      }
    }
  }
}

if (process.argv[1] !== undefined && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const { values } = parseArgs({
    options: {
      out: { type: 'string' },
      set: { type: 'string' },
      assets: { type: 'string' },
      'public-dir': { type: 'string' },
    },
  });
  if (values.out === undefined || values.set === undefined) {
    throw new Error(
      'Usage: npx tsx packages/ui/tools/client-build.ts --out <new directory> --set <kernel set.json>',
    );
  }
  await buildClient({
    outDir: values.out,
    setPath: resolve(values.set),
    ...(values.assets === undefined ? {} : { assetsPath: resolve(values.assets) }),
    ...(values['public-dir'] === undefined ? {} : { publicDir: resolve(values['public-dir']) }),
  });
}
