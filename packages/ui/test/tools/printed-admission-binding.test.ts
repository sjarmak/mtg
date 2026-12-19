/**
 * The landing gate for printed admissions: a change to ForgeBridge.java or the
 * adapter bundle must move every committed admission's binding in the same
 * branch. Fixture trees prove both directions; the last test reads the real tree.
 */
import { createHash } from 'node:crypto';
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { measureForgeRuntime } from '@mtg/forge-export';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { bundleInstalledForgeAdapter } from '../../tools/installed-adapter-bundle';
import {
  BRIDGE_SOURCE,
  describeStaleBindings,
  staleAdmissionBindings,
} from '../../tools/printed-admission-binding';

const REPO_ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..', '..');
const sha = (text: string): string => createHash('sha256').update(text).digest('hex');

let root: string;
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'mtg-admission-binding-test-'));
});
afterEach(() => rmSync(root, { recursive: true, force: true }));

function write(path: string, body: string): void {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, body);
}

/** A tree with the given format ids, each admitted against `bridge` and `adapterSha256`. */
function tree(ids: readonly string[], bridge: string, adapterSha256: string): void {
  write(join(root, BRIDGE_SOURCE), bridge);
  write(
    join(root, 'packages/data/data/printed-formats-v1.json'),
    JSON.stringify({
      schemaVersion: 1,
      formats: ids.map((id) => ({
        id,
        formatFile: `${id}-format.json`,
        admissionDirectory: 'play-admission',
        availability: {
          browse: 'available',
          draft: 'available',
          sealed: 'available',
          play: { status: 'supported', reason: 'fixture' },
        },
        catalogs: [{ code: 'AAA', file: `${id}-catalog.json` }],
      })),
    }),
  );
  for (const id of ids) {
    const directory = join(root, 'packages/data/data', id, 'play-admission');
    write(join(directory, BRIDGE_SOURCE), bridge);
    write(
      join(directory, 'admission.json'),
      JSON.stringify({ subject: { bridgeSha256: sha(`classes:${bridge}`), adapterSha256 } }),
    );
  }
}

it('passes a tree where the bridge, the adapter and every admission agree', () => {
  tree(['aaa', 'bbb'], 'class ForgeBridge {}', sha('adapter v1'));
  expect(staleAdmissionBindings({ repoRoot: root, adapterSha256: sha('adapter v1') })).toEqual([]);
});

it('fails when only the bridge moved, naming every format and the binding that moved', () => {
  tree(['aaa', 'bbb'], 'class ForgeBridge {}', sha('adapter v1'));
  write(join(root, BRIDGE_SOURCE), 'class ForgeBridge { int changed; }');
  const stale = staleAdmissionBindings({ repoRoot: root, adapterSha256: sha('adapter v1') });
  expect(stale.map((s) => [s.formatId, s.moved])).toEqual([
    ['aaa', 'bridge'],
    ['bbb', 'bridge'],
  ]);
  expect(stale[0]).toMatchObject({
    bound: sha('class ForgeBridge {}'),
    current: sha('class ForgeBridge { int changed; }'),
    pinnedSubjectSha256: sha('classes:class ForgeBridge {}'),
  });
  expect(describeStaleBindings(stale)).toContain('aaa: bridge moved');
});

it('fails when only the adapter bundle moved', () => {
  tree(['aaa'], 'class ForgeBridge {}', sha('adapter v1'));
  const stale = staleAdmissionBindings({ repoRoot: root, adapterSha256: sha('adapter v2') });
  expect(stale.map((s) => [s.formatId, s.moved, s.bound, s.current])).toEqual([
    ['aaa', 'adapter', sha('adapter v1'), sha('adapter v2')],
  ]);
});

it('flags only the format left behind when a lane re-binds some admissions and not others', () => {
  tree(['aaa', 'bbb'], 'class ForgeBridge {}', sha('adapter v1'));
  write(join(root, BRIDGE_SOURCE), 'class ForgeBridge { int v2; }');
  write(join(root, 'packages/data/data/aaa/play-admission', BRIDGE_SOURCE), 'class ForgeBridge { int v2; }');
  expect(
    staleAdmissionBindings({ repoRoot: root, adapterSha256: sha('adapter v1') }).map((s) => s.formatId),
  ).toEqual(['bbb']);
});

it('keeps custom edits out of the measured adapter and invalidates admissions on protocol or controller edits', async () => {
  for (const name of ['dsl', 'engine', 'forge-export']) {
    const source = `packages/${name}/src`;
    mkdirSync(dirname(join(root, source)), { recursive: true });
    cpSync(join(REPO_ROOT, source), join(root, source), { recursive: true });
  }
  symlinkSync(join(REPO_ROOT, 'node_modules'), join(root, 'node_modules'), 'dir');
  const forgeHome = join(root, 'forge');
  write(join(forgeHome, 'forge-gui-desktop-test-jar-with-dependencies.jar'), 'jar');
  write(join(forgeHome, 'res/cardsfolder/cardsfolder.zip'), 'scripts');
  const bridge = { kind: 'source' as const, path: join(root, BRIDGE_SOURCE) };
  const build = async (label: string) => {
    const adapterBundlePath = await bundleInstalledForgeAdapter(root, join(root, label));
    return {
      bytes: readFileSync(adapterBundlePath),
      digest: measureForgeRuntime({ forgeHome, bridge, adapterBundlePath }).adapterSha256,
    };
  };
  const edit = (file: string, before: string | RegExp, after: string) => {
    const path = join(root, file);
    const original = readFileSync(path, 'utf8');
    const changed = original.replace(before, after);
    expect(changed).not.toBe(original);
    write(path, changed);
    return () => write(path, original);
  };

  write(bridge.path, 'class ForgeBridge {}');
  const baseline = await build('baseline');
  tree(['aaa'], 'class ForgeBridge {}', baseline.digest);
  edit('packages/dsl/src/validate/set.ts', 'return inputs.flatMap(', 'return inputs.slice(1).flatMap(');
  edit(
    'packages/forge-export/src/transpile.ts',
    'card.name === card.basicLandType',
    'card.name !== card.basicLandType',
  );
  const custom = await build('custom');
  expect(custom.bytes.equals(baseline.bytes)).toBe(true);
  expect(staleAdmissionBindings({ repoRoot: root, adapterSha256: custom.digest })).toEqual([]);

  const mutations = [
    ['protocol.ts', /FORGE_BRIDGE_PROTOCOL_VERSION = \d+/u, 'FORGE_BRIDGE_PROTOCOL_VERSION = 999'],
    ['stock-backend.ts', "seat.controller === 'engine'", "seat.controller === 'local'"],
  ] as const;
  for (const [file, before, after] of mutations) {
    const restore = edit(`packages/forge-export/src/observed/${file}`, before, after);
    const { digest } = await build(file);
    restore();
    expect(staleAdmissionBindings({ repoRoot: root, adapterSha256: digest })).toMatchObject([
      { formatId: 'aaa', moved: 'adapter', bound: baseline.digest, current: digest },
    ]);
  }
}, 60_000);

it('binds every committed printed admission to the bridge source and adapter bundle in this checkout', async () => {
  const bundle = await bundleInstalledForgeAdapter(REPO_ROOT, join(root, 'adapter'));
  const adapterSha256 = createHash('sha256').update(readFileSync(bundle)).digest('hex');
  const stale = staleAdmissionBindings({ repoRoot: REPO_ROOT, adapterSha256 });
  expect(
    stale,
    `${describeStaleBindings(stale)}\nRe-admit the formats in this branch (the launcher refuses them on runtime mismatch).`,
  ).toEqual([]);
}, 60_000);
