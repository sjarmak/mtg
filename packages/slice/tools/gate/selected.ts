import { spawnSync } from 'node:child_process';
import { changedFilesFrom, dirtyReviewPaths, git } from './git';
import { directReaderTestFiles, requiredReviewTests, reviewProjects, reviewTestCommand } from './scope';

const args = process.argv.slice(2);
const list = args.includes('--list');
const base = args.find((arg) => !arg.startsWith('--')) ?? 'origin/main';
const mergeBase = git(['merge-base', base, 'HEAD']);
const changed = [...new Set([...changedFilesFrom(mergeBase), ...dirtyReviewPaths()])].sort();
if (changed.length === 0) {
  process.stdout.write(`selected: nothing changed since ${base}\n`);
  process.exit(0);
}
const direct = [...directReaderTestFiles(process.cwd(), changed), ...requiredReviewTests(changed)];
const [command, ...rest] = reviewTestCommand(changed, direct, reviewProjects(changed));
if (command === undefined) throw new Error('no test command');
const tests = rest.filter((arg) => /\.test\.tsx?$/.test(arg));
process.stdout.write(
  `selected: ${String(changed.length)} changed files vs ${base}; ${rest[0] === 'related' ? 'related to them' : String(tests.length) + ' named test files'}\n`,
);
if (list) process.exit(0);
const result = spawnSync(command, rest, {
  stdio: 'inherit',
  env: { ...process.env, MTG_LLM_PROVIDER: process.env.MTG_LLM_PROVIDER ?? 'fixture' },
});
if (result.error !== undefined) throw result.error;
process.exit(result.status ?? 1);
