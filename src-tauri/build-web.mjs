import { access, lstat, mkdir, mkdtemp, readFile, realpath, rename, rm } from 'node:fs/promises';
import { basename, dirname, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath, pathToFileURL, URL } from 'node:url';
import { parseArgs } from 'node:util';
import process from 'node:process';
import { parseCard } from '@mtg/dsl';
import { buildClient } from '../packages/ui/tools/client-build.ts';
import { readSetDocument } from '../packages/ui/tools/resolve-set.ts';
import { assertBundleArtComplete } from '../packages/ui/tools/verify-bundle-art.ts';
import {
  nativeConstructedQualified,
  readNativeConstructedInventory,
} from '../packages/ui/src/lab/native-constructed.ts';
import { readSetIndex } from '../packages/ui/src/lab/set-index.ts';

const commanderTable = fileURLToPath(
  new URL('../packages/setgen/fixtures/decks/dcc-commander.table.json', import.meta.url),
);

function containsPath(parent, child) {
  const path = relative(parent, child);
  return path === '' || (path !== '..' && !path.startsWith(`..${sep}`));
}

async function checkRowConstructed(client, paths, row) {
  const setPath = row.nativeConstructedSetUrl ?? row.setUrl;
  for (const path of [row.nativeConstructedInventoryUrl, setPath]) {
    if (!paths.has(path)) throw new Error(`${row.code} Constructed file is missing: ${path}`);
  }
  const set = readSetDocument(join(client, setPath), `the packaged ${row.code} Constructed set`);
  if (!set.ok) throw new Error(set.message);
  const inventory = readNativeConstructedInventory(
    JSON.parse(await readFile(join(client, row.nativeConstructedInventoryUrl), 'utf8')),
  );
  const cards = JSON.parse(set.json).cards.map((card) => parseCard(card));
  if (!(await nativeConstructedQualified(inventory, cards))) {
    throw new Error(
      `Packaged ${row.code} Constructed inventory and executable set do not match the qualified pair`,
    );
  }
}

async function checkM11Constructed(client) {
  const receipt = JSON.parse(await readFile(join(client, 'client-build.json'), 'utf8'));
  const paths = new Set(receipt.files.map(({ path }) => path));
  const indexPath = 'sets/index.json';
  if (!paths.has(indexPath)) return;
  const index = readSetIndex(JSON.parse(await readFile(join(client, indexPath), 'utf8')), indexPath);
  if (!index.ok) throw new Error(index.message);
  const m11 = index.index.sets.find((row) => row.code === 'M11' && row.origin === 'official' && !row.reduced);
  if (!m11) return;
  for (const row of index.index.sets) {
    if (row === m11 || row.origin !== 'official' || row.nativeConstructedInventoryUrl === undefined) continue;
    await checkRowConstructed(client, paths, row);
  }
  const inventoryPath = m11.nativeConstructedInventoryUrl;
  if (!inventoryPath || !paths.has(inventoryPath)) {
    throw new Error(
      'M11 Constructed inventory is missing: select the staged index and its inventory together',
    );
  }
  const m11SetPath = m11.nativeConstructedSetUrl ?? m11.setUrl;
  if (!paths.has(m11SetPath)) throw new Error('M11 Constructed executable set is missing');
  const set = readSetDocument(join(client, m11SetPath), 'the packaged M11 set');
  if (!set.ok) throw new Error(set.message);
  const inventory = readNativeConstructedInventory(
    JSON.parse(await readFile(join(client, inventoryPath), 'utf8')),
  );
  const cards = JSON.parse(set.json).cards.map((card) => parseCard(card));
  if (!(await nativeConstructedQualified(inventory, cards))) {
    throw new Error('Packaged M11 Constructed inventory and executable set do not match the qualified pair');
  }
}

export async function buildNativeWeb({ outDir, ...input }) {
  await mkdir(dirname(outDir), { recursive: true });
  const existing = await lstat(outDir).catch((error) => {
    if (error.code === 'ENOENT') return undefined;
    throw error;
  });
  if (existing?.isSymbolicLink()) throw new Error('Native output must not be a symbolic link');
  const output = existing
    ? await realpath(outDir)
    : resolve(await realpath(dirname(outDir)), basename(outDir));
  for (const path of [input.setPath, input.assetsPath, input.publicDir]) {
    if (path === undefined) continue;
    const sources = [resolve(await realpath(dirname(path)), basename(path)), await realpath(path)];
    for (const source of sources) {
      if (containsPath(output, source) || (path === input.publicDir && containsPath(source, output)))
        throw new Error('Native output must not overlap selected inputs');
    }
  }
  if (existing) {
    const receipt = await readFile(join(output, 'client-build.json'), 'utf8')
      .then(JSON.parse)
      .catch((cause) => {
        throw new Error('Native output may replace only an existing client bundle', { cause });
      });
    if (receipt?.formatVersion !== 1 || !Array.isArray(receipt.files))
      throw new Error('Native output may replace only an existing client bundle');
  }
  const staging = await mkdtemp(join(dirname(outDir), '.apple-client-'));
  try {
    const client = join(staging, 'client');
    // The public export omits the private deck registration and card fixtures.
    const commanderTablePath =
      'commanderTablePath' in input
        ? (input.commanderTablePath ?? undefined)
        : await access(commanderTable).then(
            () => commanderTable,
            (error) => {
              if (error.code === 'ENOENT') return undefined;
              throw error;
            },
          );
    await buildClient({ ...input, outDir: client, commanderTablePath });
    await checkM11Constructed(client);
    if (input.assetsPath !== undefined) {
      const assetsDoc = JSON.parse(await readFile(input.assetsPath, 'utf8'));
      if (assetsDoc?.printedArtAliases && typeof assetsDoc.printedArtAliases === 'object') {
        assertBundleArtComplete({
          clientDir: client,
          printedArtAliases: assetsDoc.printedArtAliases,
          requireLocal: true,
        });
      }
    }
    await rm(outDir, { recursive: true, force: true });
    await rename(client, outDir);
  } finally {
    await rm(staging, { recursive: true, force: true });
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const { values } = parseArgs({
    options: {
      set: { type: 'string' },
      assets: { type: 'string' },
      'public-dir': { type: 'string' },
      'app-title': { type: 'string' },
      'native-only': { type: 'boolean', default: true },
      'allow-forge': { type: 'boolean', default: false },
    },
  });
  const setPath = values.set ?? process.env['MTG_NATIVE_SET'];
  const assetsPath = values.assets ?? process.env['MTG_NATIVE_ASSETS'];
  const publicDir = values['public-dir'] ?? process.env['MTG_NATIVE_PUBLIC_DIR'];
  const appTitle = values['app-title'] ?? process.env['MTG_NATIVE_APP_TITLE'];
  const nativeOnly = values['allow-forge'] ? false : values['native-only'];
  if (!setPath)
    throw new Error('Native builds require --set or MTG_NATIVE_SET; there is no default demo set.');
  await buildNativeWeb({
    setPath: resolve(setPath),
    outDir: resolve('out/apple-client-web'),
    nativeOnly,
    ...(assetsPath === undefined ? {} : { assetsPath: resolve(assetsPath) }),
    ...(publicDir === undefined ? {} : { publicDir: resolve(publicDir) }),
    ...(appTitle === undefined ? {} : { appTitle }),
  });
}
