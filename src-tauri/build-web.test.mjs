import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { cp, mkdir, mkdtemp, readFile, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { buildNativeWeb } from './build-web.mjs';
test('rebuilds selected native assets and preserves the last bundle when an input is invalid', async () => {
  const root = await mkdtemp(join(tmpdir(), 'mtg-native-web-'));
  const output = join(root, 'web');
  const set = resolve('packages/setgen/fixtures/sets/tideglass-reach.set.json');
  const publicDir = join(root, 'resources');
  const assetsPath = join(root, 'assets.json');
  const art = '<svg xmlns="http://www.w3.org/2000/svg"><circle r="5"/></svg>';
  const row = {
    stem: 'reference',
    name: 'Reference fixture',
    code: 'TST',
    what: 'packaging fixture, not set eligibility',
    cardCount: 90,
    reduced: false,
    origin: 'official',
    setUrl: 'sets/reference/set.json',
    artUrl: 'sets/reference/art.json',
  };
  const selected = {
    'art/native.svg': art,
    'sets/index.json': JSON.stringify({
      formatVersion: 4,
      selected: row.stem,
      sets: [
        { ...row, nativeLimited: true },
        { ...row, stem: 'unmarked' },
      ],
    }),
    [row.setUrl]: await readFile(set, 'utf8'),
    [row.artUrl]: '{ "formatVersion": 2, "art": {} }\n',
  };
  const options = { setPath: set, outDir: output, assetsPath, publicDir };
  try {
    await mkdir(join(publicDir, 'art'), { recursive: true });
    await mkdir(join(publicDir, 'sets', 'reference'), { recursive: true });
    for (const [path, bytes] of Object.entries(selected)) await writeFile(join(publicDir, path), bytes);
    const writeSelection = () =>
      writeFile(
        assetsPath,
        JSON.stringify({
          formatVersion: 1,
          symbolSet: 'original',
          setIcons: '',
          limitations: ['Only the selected illustration is bundled.'],
          files: Object.entries(selected).map(([path, bytes]) => ({
            path,
            sha256: createHash('sha256').update(bytes).digest('hex'),
          })),
        }),
      );
    await writeSelection();
    await buildNativeWeb(options);
    const first = await readFile(join(output, 'set.json'), 'utf8');
    assert.equal(JSON.parse(first).cards.length, 90);
    await symlink(root, join(root, 'alias'), 'dir');
    for (const key of ['setPath', 'assetsPath', 'publicDir']) {
      const protectedPath = join(output, `source-${key}`);
      await cp(options[key], protectedPath, { recursive: true });
      for (const outDir of [output, join(root, 'alias', 'web')]) {
        await assert.rejects(buildNativeWeb({ ...options, [key]: protectedPath, outDir }), /output.*input/i);
        assert.equal(await readFile(join(output, 'set.json'), 'utf8'), first);
        assert.equal(
          await readFile(key === 'publicDir' ? join(protectedPath, 'art/native.svg') : protectedPath, 'utf8'),
          key === 'publicDir' ? art : await readFile(options[key], 'utf8'),
        );
      }
    }
    await buildNativeWeb(options);
    assert.equal(await readFile(join(output, 'set.json'), 'utf8'), first);
    assert.equal(await readFile(join(output, 'art', 'native.svg'), 'utf8'), art);
    const receipt = JSON.parse(await readFile(join(output, 'client-build.json'), 'utf8'));
    assert.deepEqual(receipt.assets.limitations, ['Only the selected illustration is bundled.']);
    assert.equal(receipt.commanderTableSha256, undefined);
    for (const [path, bytes] of Object.entries(selected)) {
      assert.equal(await readFile(join(output, path), 'utf8'), bytes);
      assert.equal(
        receipt.files.find((file) => file.path === path).sha256,
        createHash('sha256').update(bytes).digest('hex'),
      );
    }
    assert.match(await readFile(join(output, 'index.html'), 'utf8'), /\.\/assets\//);
    await assert.rejects(buildNativeWeb({ ...options, setPath: join(root, 'missing-set.json') }));
    const indexPath = 'sets/index.json';
    const index = JSON.parse(selected[indexPath]);
    index.sets[0].code = 'M11';
    selected[indexPath] = JSON.stringify(index);
    await writeFile(join(publicDir, indexPath), selected[indexPath]);
    await writeSelection();
    await assert.rejects(buildNativeWeb(options), /M11 Constructed inventory is missing/);
    assert.notEqual(await readFile(join(output, indexPath), 'utf8'), selected[indexPath]);
    await writeFile(join(publicDir, 'art', 'native.svg'), 'corrupt input');
    await assert.rejects(buildNativeWeb(options), /hash mismatch/);
    assert.equal(await readFile(join(output, 'set.json'), 'utf8'), first);
    assert.equal(await readFile(join(output, 'art', 'native.svg'), 'utf8'), art);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test('does not replace an unrelated existing directory', async () => {
  const root = await mkdtemp(join(tmpdir(), 'mtg-native-preserve-'));
  try {
    await writeFile(join(root, 'keep.txt'), 'not a generated bundle');
    await assert.rejects(
      buildNativeWeb({
        outDir: root,
        setPath: resolve('packages/setgen/fixtures/sets/tideglass-reach.set.json'),
      }),
      /existing client bundle/i,
    );
    assert.equal(await readFile(join(root, 'keep.txt'), 'utf8'), 'not a generated bundle');
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test('supports omitting the local commander table and overriding the app title for external builds', async () => {
  const root = await mkdtemp(join(tmpdir(), 'mtg-native-external-'));
  const output = join(root, 'web');
  const set = resolve('packages/setgen/fixtures/sets/tideglass-reach.set.json');
  const publicDir = join(root, 'resources');
  const assetsPath = join(root, 'assets.json');
  const art = '<svg xmlns="http://www.w3.org/2000/svg"><circle r="5"/></svg>';
  const tableArt = Object.fromEntries(
    MOMIR_BASICS.map(({ id }) => [id, [{ href: 'art/native.svg', alt: 'Packaging fixture illustration' }]]),
  );
  const selected = {
    'art/native.svg': art,
    'art/native-tables.json': JSON.stringify({ formatVersion: 2, art: tableArt }),
  };
  try {
    await mkdir(join(publicDir, 'art'), { recursive: true });
    for (const [path, bytes] of Object.entries(selected)) await writeFile(join(publicDir, path), bytes);
    await writeFile(
      assetsPath,
      JSON.stringify({
        formatVersion: 1,
        symbolSet: 'original',
        setIcons: '',
        limitations: ['Momir-only table art.'],
        files: Object.entries(selected).map(([path, bytes]) => ({
          path,
          sha256: createHash('sha256').update(bytes).digest('hex'),
        })),
      }),
    );
    await buildNativeWeb({
      outDir: output,
      setPath: set,
      assetsPath,
      publicDir,
      commanderTablePath: null,
      appTitle: 'Taproom Tabletop',
      hideCommander: true,
    });
    const receipt = JSON.parse(await readFile(join(output, 'client-build.json'), 'utf8'));
    assert.equal(receipt.commanderTableSha256, undefined);
    const html = await readFile(join(output, 'index.html'), 'utf8');
    assert.match(html, /<title>Taproom Tabletop<\/title>/);
    const manifest = JSON.parse(await readFile(join(output, 'manifest.webmanifest'), 'utf8'));
    assert.equal(manifest.name, 'Taproom Tabletop');
    assert.equal(manifest.short_name, 'Taproom Tabletop');
    const reg = await readFile(join(output, 'client-register.js'), 'utf8');
    assert.match(reg, /Taproom Tabletop offline installation failed:/);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
