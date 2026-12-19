/**
 * Every kernel source file loads when it is the first thing a process imports.
 *
 * `families/index.ts` imports family files, which import `turn.ts` and
 * `trace.ts`, which import `families/index.ts` back. A module-level read of a
 * binding inside that cycle throws `Cannot access '…' before initialization`
 * in a process that enters the cycle at the wrong file, while the barrel and
 * every test that imports it stay green. Each file therefore gets a fresh
 * process, since one process caches the first module graph it builds.
 */
import { execFile } from 'node:child_process';
import { readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { expect, it } from 'vitest';

const SRC = fileURLToPath(new URL('../src/', import.meta.url));
const FILES = readdirSync(SRC, { recursive: true, encoding: 'utf8' })
  .filter((file) => file.endsWith('.ts'))
  .sort();

async function importFirst(file: string): Promise<string | undefined> {
  const url = new URL(file, new URL('../src/', import.meta.url)).href;
  try {
    await promisify(execFile)(process.execPath, [
      '--import',
      'tsx',
      '--input-type=module',
      '-e',
      `await import(${JSON.stringify(url)})`,
    ]);
    return undefined;
  } catch (error) {
    const stderr = (error as { stderr?: string }).stderr ?? String(error);
    return `${file}: ${stderr.split('\n').find((line) => /Error/.test(line)) ?? stderr.slice(0, 200)}`;
  }
}

it('loads every kernel source file as the first import of a fresh process', async () => {
  expect(FILES.length).toBeGreaterThan(100);
  const failures: string[] = [];
  const queue = [...FILES];
  await Promise.all(
    Array.from({ length: 4 }, async () => {
      for (let file = queue.shift(); file !== undefined; file = queue.shift()) {
        const failure = await importFirst(file);
        if (failure !== undefined) failures.push(failure);
      }
    }),
  );
  expect(failures.sort()).toEqual([]);
}, 300_000);
