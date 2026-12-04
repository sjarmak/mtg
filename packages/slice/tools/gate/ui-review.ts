/** Mandatory test closure for UI fast-lane batches; types, lint and visual review remain separate. */
import { execFileSync, spawnSync } from 'node:child_process';
import { directReaderTestFiles, relatedTestCommand } from './scope';

const [base, ...extra] = process.argv.slice(2);
if (base === undefined || extra.length !== 0) {
  throw new Error('Usage: tsx packages/slice/tools/gate/ui-review.ts <last-known-good-base>');
}
execFileSync('git', ['merge-base', '--is-ancestor', base, 'HEAD']);
const files = execFileSync('git', ['diff', '--name-only', '--diff-filter=ACDMRT', base, 'HEAD'], {
  encoding: 'utf8',
})
  .trim()
  .split('\n')
  .filter((path) => path !== '');
if (files.length === 0) throw new Error('UI review requires a nonempty committed batch');
const [command, ...args] = relatedTestCommand(files, directReaderTestFiles(process.cwd(), files), [
  'unit',
  'browser',
]);
if (command === undefined) throw new Error('UI review has no test command');
process.stdout.write(
  `UI review ${base}..HEAD: related unit and browser tests for ${String(files.length)} changed files\n`,
);
const result = spawnSync(command, args, {
  stdio: 'inherit',
  env: { ...process.env, MTG_REQUIRE_BROWSER: '1' },
});
if (result.error !== undefined) throw result.error;
process.exit(result.status ?? 1);
