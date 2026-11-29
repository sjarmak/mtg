/**
 * Imports a printed set from its recipe and a pinned source directory, and
 * nothing else (#17). It runs the import phase's four steps in order and
 * installs their outputs under the recipe's own data directory:
 *
 * 1. builds the catalogs and the limited-format file (`build-printed-format`),
 * 2. stages them, the build evidence and the pinned `sources.json` beside the recipe,
 * 3. writes display metadata over every staged catalog,
 * 4. builds the token printings each catalog's scripts create, each from its
 *    oldest Scryfall printing (`fetch-token-printings --catalog`).
 *
 * It refuses an existing build directory and an existing output file, as the
 * tools it runs do, so a rerun goes to new paths rather than over old evidence.
 * It does not qualify or admit anything; that is `qualify-printed-set`.
 */
import { execFileSync } from 'node:child_process';
import { copyFileSync, existsSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { writePrintedFormat } from '../src/printed-card/format-build-files';

const USAGE =
  'Usage: import-printed-set --recipe packages/data/data/<id>/onboarding-format-v1.json --sources <pin-directory> --out out/<id>/build-vN';
const { values } = parseArgs({
  options: { recipe: { type: 'string' }, sources: { type: 'string' }, out: { type: 'string' } },
  strict: true,
  allowPositionals: false,
});
if (!values.recipe || !values.sources || !values.out) throw new Error(USAGE);

const FORGE_VERSION = '2.0.14';
const ARCHIVE = 'tools/forge/dist/res/cardsfolder/cardsfolder.zip';
const TOKEN_SCRIPTS = 'tools/forge/dist/res/tokenscripts';
const recipe = resolve(values.recipe);
const sources = resolve(values.sources);
const build = resolve(values.out);
const target = dirname(recipe);
const { id } = JSON.parse(readFileSync(recipe, 'utf8')) as { id: string };

const installed = (name: string): string => {
  const path = join(target, name);
  if (existsSync(path)) throw new Error(`Output already exists: ${path}`);
  return path;
};
const tool = (script: string, args: readonly string[]): string =>
  execFileSync('npx', ['tsx', `packages/data/tools/${script}.ts`, ...args], {
    encoding: 'utf8',
    maxBuffer: 256 * 1024 * 1024,
    stdio: ['ignore', 'pipe', 'inherit'],
  });

const report = await writePrintedFormat({
  config: recipe,
  sourceRoot: sources,
  archive: ARCHIVE,
  forgeVersion: FORGE_VERSION,
  output: build,
});
const catalogFiles = Object.keys(report.artifactSha256).filter((name) =>
  name.endsWith('-printed-catalog-v1.json'),
);
// The builder writes prettier-formatted JSON and its evidence hashes those bytes, so copy, never reformat.
for (const name of [...catalogFiles, `${id}-limited-format-v1.json`, 'build-evidence.json'])
  copyFileSync(join(build, name), installed(name));
copyFileSync(join(sources, 'sources.json'), installed(`${id}-printed-sources-v1.json`));

const catalogArgs = catalogFiles.flatMap((name) => ['--catalog', join(target, name)]);
writeFileSync(
  installed(`${id}-display-metadata-v1.json`),
  tool('printed-display-metadata', ['--sources', sources, ...catalogArgs]),
  { flag: 'wx' },
);
tool('fetch-token-printings', [
  ...catalogArgs,
  '--forge-scripts',
  ARCHIVE,
  '--forge-tokenscripts',
  TOKEN_SCRIPTS,
  '--forge-version',
  FORGE_VERSION,
  '--out',
  installed(`${id}-token-printings-v1.json`),
]);
process.stdout.write(
  `${JSON.stringify({ id, installed: target, catalogs: report.catalogs, formatSha256: report.formatSha256 })}\n`,
);
