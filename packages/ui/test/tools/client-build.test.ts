import { createHash } from 'node:crypto';
import { mkdir, mkdtemp, readFile, readdir, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterEach, expect, it } from 'vitest';
import { buildClient } from '../../tools/client-build';

const roots: string[] = [];

afterEach(async () => {
  await Promise.all(roots.splice(0).map((root) => rm(root, { recursive: true, force: true })));
});

it('builds a portable kernel client without copying the live lab or enabling remote services', async () => {
  const root = await mkdtemp(join(tmpdir(), 'mtg-client-'));
  roots.push(root);
  const outDir = join(root, 'client');
  await buildClient({
    outDir,
    setPath: resolve('packages/setgen/fixtures/sets/tideglass-reach.set.json'),
  });
  const files = await readdir(outDir);
  expect(files).toEqual(expect.arrayContaining(['index.html', 'set.json', 'sw.js', 'manifest.webmanifest']));
  expect(files).not.toContain('sets');
  expect(files).not.toContain('printed-formats');
  const html = await readFile(join(outDir, 'index.html'), 'utf8');
  expect(html).toContain('./client-register.js');
  expect(html).toContain('./manifest.webmanifest');
  expect(html).not.toContain('src="/');
  const manifest = JSON.parse(await readFile(join(outDir, 'manifest.webmanifest'), 'utf8')) as unknown;
  expect(manifest).toMatchObject({ name: 'MTG Lab', start_url: './', scope: './', display: 'standalone' });
  const set = JSON.parse(await readFile(join(outDir, 'set.json'), 'utf8')) as { cards: unknown[] };
  expect(set.cards.length).toBeGreaterThan(0);
}, 120_000);

it('rejects invalid sets before creating an output directory', async () => {
  const root = await mkdtemp(join(tmpdir(), 'mtg-client-invalid-'));
  roots.push(root);
  await expect(
    buildClient({ outDir: join(root, 'client'), setPath: join(root, 'missing.json') }),
  ).rejects.toThrow('could not read');
  expect(await readdir(root)).toEqual([]);
});

it('refuses an existing output directory without changing its contents', async () => {
  const root = await mkdtemp(join(tmpdir(), 'mtg-client-existing-'));
  roots.push(root);
  await expect(
    buildClient({
      outDir: root,
      setPath: resolve('packages/setgen/fixtures/sets/tideglass-reach.set.json'),
    }),
  ).rejects.toThrow('EEXIST');
  expect(await readdir(root)).toEqual([]);
});

it('refuses output inside UI source or live staging', async () => {
  await expect(
    buildClient({
      outDir: resolve('packages/ui/public/client'),
      setPath: resolve('packages/setgen/fixtures/sets/tideglass-reach.set.json'),
    }),
  ).rejects.toThrow('outside packages/ui');
});

it('bundles only hash-selected portable assets and records source, defines and output hashes', async () => {
  const root = await mkdtemp(join(tmpdir(), 'mtg-client-assets-'));
  roots.push(root);
  const publicDir = join(root, 'public');
  await mkdir(join(publicDir, 'art'), { recursive: true });
  const art = Buffer.from([0, 17, 255, 42]);
  await writeFile(join(publicDir, 'art', 'card.webp'), art);
  await writeFile(join(publicDir, '.launcher.json'), '{"private":"not selected"}');
  const assetsPath = join(root, 'assets.json');
  const sha256 = createHash('sha256').update(art).digest('hex');
  await writeFile(
    assetsPath,
    JSON.stringify({
      formatVersion: 1,
      symbolSet: 'original',
      setIcons: '',
      files: [{ path: 'art/card.webp', sha256 }],
      printedArtAliases: { 'https://example.test/illustration.jpg': 'art/card.webp' },
      limitations: ['Other artwork requires a network connection.'],
    }),
  );
  const outDir = join(root, 'client');
  await buildClient({
    outDir,
    setPath: resolve('packages/setgen/fixtures/sets/tideglass-reach.set.json'),
    assetsPath,
    publicDir,
  });
  expect(await readFile(join(outDir, 'art/card.webp'))).toEqual(art);
  expect(await readdir(outDir)).not.toContain('.launcher.json');
  expect(await readFile(join(outDir, 'sw.js'), 'utf8')).toContain('art/card.webp');
  const receipt = JSON.parse(await readFile(join(outDir, 'client-build.json'), 'utf8')) as {
    source: { commit: string; tree: string; dirty: boolean };
    assets: { limitations: string[] };
    defines: Record<string, string>;
    files: { path: string; sha256: string }[];
  };
  expect(receipt.source.commit).toMatch(/^[a-f0-9]{40}$/);
  expect(receipt.source.tree).toMatch(/^[a-f0-9]{40}$/);
  expect(receipt.defines).toEqual({
    __MTG_SYMBOL_SET__: 'original',
    __MTG_SET_ICONS__: '',
    __MTG_PRINTED_ART_ALIASES__: { 'https://example.test/illustration.jpg': './art/card.webp' },
  });
  expect(receipt.assets.limitations).toEqual(['Other artwork requires a network connection.']);
  expect(receipt.files).toContainEqual({ path: 'art/card.webp', sha256 });
  for (const file of receipt.files) {
    expect(
      createHash('sha256')
        .update(await readFile(join(outDir, file.path)))
        .digest('hex'),
    ).toBe(file.sha256);
  }
}, 120_000);

it('refuses illustration aliases to files outside the hash-selected assets', async () => {
  const root = await mkdtemp(join(tmpdir(), 'mtg-client-art-alias-'));
  roots.push(root);
  const assetsPath = join(root, 'assets.json');
  await writeFile(
    assetsPath,
    JSON.stringify({
      formatVersion: 1,
      symbolSet: 'original',
      setIcons: '',
      files: [],
      printedArtAliases: { 'https://example.test/illustration.jpg': 'art/unselected.jpg' },
    }),
  );
  await expect(
    buildClient({
      outDir: join(root, 'client'),
      publicDir: root,
      assetsPath,
      setPath: resolve('packages/setgen/fixtures/sets/tideglass-reach.set.json'),
    }),
  ).rejects.toThrow('Unselected printed illustration');
  expect(await readdir(root)).not.toContain('client');
});

it.each([
  ['../outside.json', 'original', '', 'Unsafe client asset'],
  ['art/../outside.json', 'original', '', 'Unsafe client asset'],
  ['art/%2e%2e/outside.json', 'original', '', 'Unsafe client asset'],
  ['.launcher.json', 'original', '', 'Unsafe client asset'],
  ['engine-api/health.json', 'original', '', 'Unsafe client asset'],
  ['index.html', 'original', '', 'Unsafe client asset'],
  ['art/card.webp', 'original', '', 'hash mismatch'],
  ['art/card.webp', 'local', '', 'Missing local symbol'],
  ['art/card.webp', 'original', 'M11', 'Missing set icon'],
])(
  'rejects invalid asset selections before creating output: %s / %s / %s',
  async (path, symbolSet, setIcons, error) => {
    const root = await mkdtemp(join(tmpdir(), 'mtg-client-asset-invalid-'));
    roots.push(root);
    await mkdir(join(root, 'art'));
    await writeFile(join(root, 'art/card.webp'), 'different');
    const assetsPath = join(root, 'assets.json');
    await writeFile(
      assetsPath,
      JSON.stringify({
        formatVersion: 1,
        symbolSet,
        setIcons,
        files: [{ path, sha256: '0'.repeat(64) }],
        limitations: [],
      }),
    );
    await expect(
      buildClient({
        outDir: join(root, 'client'),
        setPath: resolve('packages/setgen/fixtures/sets/tideglass-reach.set.json'),
        assetsPath,
        publicDir: root,
      }),
    ).rejects.toThrow(error);
    expect(await readdir(root)).not.toContain('client');
  },
);

it('refuses selected symlinks that escape the portable asset root', async () => {
  const root = await mkdtemp(join(tmpdir(), 'mtg-client-asset-link-'));
  roots.push(root);
  await mkdir(join(root, 'public/art'), { recursive: true });
  await writeFile(join(root, 'outside.webp'), 'outside');
  await symlink(join(root, 'outside.webp'), join(root, 'public/art/card.webp'));
  const assetsPath = join(root, 'assets.json');
  await writeFile(
    assetsPath,
    JSON.stringify({
      formatVersion: 1,
      symbolSet: 'original',
      setIcons: '',
      files: [{ path: 'art/card.webp', sha256: createHash('sha256').update('outside').digest('hex') }],
      limitations: [],
    }),
  );
  await expect(
    buildClient({
      outDir: join(root, 'client'),
      setPath: resolve('packages/setgen/fixtures/sets/tideglass-reach.set.json'),
      assetsPath,
      publicDir: join(root, 'public'),
    }),
  ).rejects.toThrow('escapes');
  expect(await readdir(root)).not.toContain('client');
});

it('refuses output through a symlink into the selected resource root', async () => {
  const root = await mkdtemp(join(tmpdir(), 'mtg-client-output-link-'));
  roots.push(root);
  const publicDir = join(root, 'public');
  await mkdir(publicDir);
  await symlink(publicDir, join(root, 'alias'));
  const assetsPath = join(root, 'assets.json');
  await writeFile(
    assetsPath,
    JSON.stringify({ formatVersion: 1, symbolSet: 'original', setIcons: '', files: [] }),
  );
  await expect(
    buildClient({
      outDir: join(root, 'alias/client'),
      setPath: resolve('packages/setgen/fixtures/sets/tideglass-reach.set.json'),
      assetsPath,
      publicDir,
    }),
  ).rejects.toThrow('outside source and resource directories');
  expect(await readdir(publicDir)).toEqual([]);
});
