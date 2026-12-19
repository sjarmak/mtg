import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

interface VitestJson {
  readonly testResults: readonly { readonly name: string; readonly status: string }[];
}

const THREAD = /^Amp-Thread-ID: https:\/\/ampcode\.com\/threads\/(T-[\w-]+)/m;

/** The thread that last changed a file, read from the Amp-Thread-ID trailer of its newest commit. */
export function ownerOf(root: string, file: string): { owner: string; commit: string } {
  const out = execFileSync('git', ['log', '-1', '--format=%h%n%B', '--', file], {
    cwd: root,
    encoding: 'utf8',
  });
  const [commit = '', ...body] = out.split('\n');
  return { owner: THREAD.exec(body.join('\n'))?.[1] ?? 'unowned', commit };
}

/** Group failing test files by the thread that last changed each. */
export function routeFailures(root: string, report: VitestJson): Map<string, string[]> {
  const routes = new Map<string, string[]>();
  for (const result of report.testResults) {
    if (result.status === 'passed') continue;
    const file = result.name.startsWith(`${root}/`) ? result.name.slice(root.length + 1) : result.name;
    const { owner } = ownerOf(root, file);
    routes.set(owner, [...(routes.get(owner) ?? []), file]);
  }
  return routes;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [path] = process.argv.slice(2);
  if (!path) throw new Error('usage: route-failures.ts <vitest-json-report>');
  const routes = routeFailures(process.cwd(), JSON.parse(readFileSync(path, 'utf8')) as VitestJson);
  for (const [owner, files] of routes)
    process.stdout.write(`${owner}\n${files.map((file) => `  ${file}`).join('\n')}\n`);
  process.exitCode = routes.size === 0 ? 0 : 1;
}
