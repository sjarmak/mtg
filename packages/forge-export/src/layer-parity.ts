/**
 * The Node side of the CR 613 parity oracle (ADR-0001 §11, mtg-lab #178).
 *
 * `bridge/ForgeLayerParity.java` builds each case of a fixed corpus against an
 * installed Forge and prints every named permanent's resolved
 * characteristics. This file writes the corpus, compiles and runs that
 * companion once for the whole batch, and parses what it prints. It decides
 * nothing about rules: the comparison against the kernel belongs to the
 * caller, which is `test/layer-parity.integration.test.ts`.
 *
 * One JVM for the batch, in its own process group, killed when the run ends
 * whichever way it ends, so no Forge or Xvfb process outlives a call. Not
 * exported from the package entrypoint: nothing but the parity test runs it,
 * and keeping it out of `index.ts` keeps it out of every adapter bundle.
 */
import { execFileSync, spawn } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { z } from 'zod';
import { ensureForgeProfile, findForgeInstall, forgeJvmCommand } from './install';
import { killProcessGroup, trackProcessGroup } from './process-group';

const PREFIX = '@@MTG_FORGE_LAYER_PARITY@@';
const MAX_OUTPUT_BYTES = 16 * 1024 * 1024;

/** One construction step, in the order Forge performs them. Each takes the next timestamp. */
export type ForgeParityOp =
  | { readonly op: 'put'; readonly ref: string; readonly seat: 0 | 1; readonly card: string }
  | {
      readonly op: 'script';
      readonly ref: string;
      readonly seat: 0 | 1;
      /** Forge card script lines, as `transpileCard` writes them or hand-written. */
      readonly lines: readonly string[];
    }
  | { readonly op: 'counter'; readonly ref: string; readonly type: 'P1P1' | 'M1M1'; readonly count: number }
  | { readonly op: 'choose'; readonly ref: string; readonly creatureType: string }
  | {
      readonly op: 'cast';
      readonly seat: 0 | 1;
      readonly card: string;
      /** A permanent's ref, or `seat0` / `seat1` for a player. */
      readonly targets: readonly string[];
    };

export interface ForgeParityCase {
  readonly id: string;
  readonly ops: readonly ForgeParityOp[];
}

const ObjectSchema = z.strictObject({
  ref: z.string(),
  name: z.string(),
  typeLine: z.string(),
  power: z.number().int().nullable(),
  toughness: z.number().int().nullable(),
  controller: z.union([z.literal(0), z.literal(1)]),
  colors: z.array(z.enum(['W', 'U', 'B', 'R', 'G'])),
  keywords: z.array(z.string()),
});
const ResultSchema = z.union([
  z.strictObject({ id: z.string(), objects: z.array(ObjectSchema) }),
  z.strictObject({ id: z.string(), error: z.string() }),
]);
const ReportSchema = z.strictObject({ cases: z.array(ResultSchema) });

export type ForgeParityObject = z.infer<typeof ObjectSchema>;
export type ForgeParityResult = z.infer<typeof ResultSchema>;

/** Same refusal the companion makes, earlier: a field must not break the line format. */
function field(value: string): string {
  if (/[\t\r\n]/u.test(value) || value.length === 0) {
    throw new Error(`Layer parity field is empty or carries a tab or newline: ${JSON.stringify(value)}`);
  }
  return value;
}

/** The tab-separated corpus `ForgeLayerParity.java` reads. */
export function serializeParityCorpus(cases: readonly ForgeParityCase[]): string {
  const lines: string[] = [];
  const ids = new Set<string>();
  for (const parityCase of cases) {
    if (ids.has(parityCase.id)) throw new Error(`Duplicate layer parity case ${parityCase.id}`);
    ids.add(parityCase.id);
    lines.push(`case\t${field(parityCase.id)}`);
    for (const op of parityCase.ops) {
      switch (op.op) {
        case 'put':
          lines.push(['put', field(op.ref), String(op.seat), field(op.card)].join('\t'));
          break;
        case 'script':
          lines.push(['script', field(op.ref), String(op.seat), String(op.lines.length)].join('\t'));
          for (const line of op.lines) lines.push(field(line));
          break;
        case 'counter':
          lines.push(['counter', field(op.ref), op.type, String(op.count)].join('\t'));
          break;
        case 'choose':
          lines.push(['choose', field(op.ref), field(op.creatureType)].join('\t'));
          break;
        case 'cast':
          lines.push(['cast', String(op.seat), field(op.card), ...op.targets.map(field)].join('\t'));
          break;
        default: {
          const unreachable: never = op;
          throw new Error(`Unknown layer parity operation ${JSON.stringify(unreachable)}`);
        }
      }
    }
    lines.push('end');
  }
  return `${lines.join('\n')}\n`;
}

/** Reads the companion's one protocol line; any other stdout is Forge's own noise. */
export function parseParityReport(stdout: string): readonly ForgeParityResult[] {
  const line = stdout.split('\n').find((candidate) => candidate.startsWith(PREFIX));
  if (line === undefined) throw new Error('Forge layer parity printed no report line');
  return ReportSchema.parse(JSON.parse(line.slice(PREFIX.length))).cases;
}

function companionSource(): string {
  return fileURLToPath(new URL('../bridge/ForgeLayerParity.java', import.meta.url));
}

/**
 * Runs the whole corpus through the installed Forge, or returns null when no
 * Forge is installed (absence is never a pass; the caller decides). Rejects on
 * a compile failure, a timeout, a nonzero exit or a report that does not
 * account for every case.
 */
export async function runForgeLayerParity(
  cases: readonly ForgeParityCase[],
  options: { readonly forgeHome?: string; readonly timeoutMs?: number } = {},
): Promise<ReadonlyMap<string, ForgeParityResult> | null> {
  const located = findForgeInstall(options.forgeHome === undefined ? {} : { forgeHome: options.forgeHome });
  if (located === null) return null;
  const root = mkdtempSync(join(tmpdir(), 'mtg-forge-layer-parity-'));
  try {
    const classes = join(root, 'classes');
    mkdirSync(classes);
    execFileSync(
      'javac',
      ['-encoding', 'UTF-8', '-classpath', located.jar, '-d', classes, companionSource()],
      {
        encoding: 'utf8',
        stdio: ['ignore', 'pipe', 'pipe'],
        timeout: 120_000,
      },
    );
    // A private profile: the shared install keeps its own preferences and cache.
    const home = join(root, 'home');
    mkdirSync(home);
    const jar = join(home, basename(located.jar));
    symlinkSync(located.jar, jar, 'file');
    symlinkSync(join(located.home, 'res'), join(home, 'res'), 'dir');
    const userDir = join(home, 'userdata');
    ensureForgeProfile({
      ...located,
      home,
      jar,
      userDir,
      customDir: join(userDir, 'custom'),
      decksDir: join(userDir, 'decks', 'constructed'),
    });
    const corpus = join(root, 'corpus.tsv');
    writeFileSync(corpus, serializeParityCorpus(cases), 'utf8');
    const stdout = await runCompanion(
      home,
      forgeJvmCommand([
        'java',
        '-Xmx2g',
        '-Dfile.encoding=UTF-8',
        '--class-path',
        `${jar}:${classes}`,
        'ForgeLayerParity',
        corpus,
      ]),
      options.timeoutMs ?? 300_000,
    );
    const results = new Map(parseParityReport(stdout).map((result) => [result.id, result]));
    const missing = cases.filter((parityCase) => !results.has(parityCase.id)).map((c) => c.id);
    if (missing.length > 0 || results.size !== cases.length) {
      throw new Error(`Forge layer parity report does not match the corpus (missing: ${missing.join(', ')})`);
    }
    return results;
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}

function runCompanion(
  cwd: string,
  jvm: { readonly command: string; readonly args: readonly string[] },
  timeoutMs: number,
): Promise<string> {
  return new Promise((resolveRun, rejectRun) => {
    const child = spawn(jvm.command, [...jvm.args], {
      cwd,
      detached: true,
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    trackProcessGroup(child.pid);
    let stdout = '';
    let stderr = '';
    let failure: string | null = null;
    const stop = (message: string): void => {
      failure ??= message;
      killProcessGroup(child.pid);
    };
    const timer = setTimeout(() => stop(`Forge layer parity exceeded ${String(timeoutMs)}ms`), timeoutMs);
    child.stdout.setEncoding('utf8');
    child.stderr.setEncoding('utf8');
    child.stdout.on('data', (chunk: string) => {
      if (stdout.length + stderr.length + chunk.length > MAX_OUTPUT_BYTES)
        stop('Forge output exceeded limit');
      else stdout += chunk;
    });
    child.stderr.on('data', (chunk: string) => {
      if (stdout.length + stderr.length + chunk.length > MAX_OUTPUT_BYTES)
        stop('Forge output exceeded limit');
      else stderr += chunk;
    });
    child.on('error', (error) => {
      failure ??= `Could not launch Forge: ${error.message}`;
    });
    child.on('close', (code) => {
      clearTimeout(timer);
      // Always, even on a clean exit: xvfb-run leaves its Xvfb in the group.
      killProcessGroup(child.pid);
      if (code !== 0) failure ??= `Forge layer parity exited with ${String(code)}`;
      if (failure !== null) rejectRun(new Error(`${failure}\n${stderr.slice(-4000)}`));
      else resolveRun(stdout);
    });
  });
}
