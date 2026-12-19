import { execFileSync } from 'node:child_process';
import { rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { newlyAllowed, wideningViolations, type FieldTable } from '../src/fields-widening';
import { CardEffectSchema, EffectSchema } from '@mtg/dsl';
import { FORGE_EFFECT_FIELDS } from '../src/effect-fields';
import { FORGE_DERIVED_FIELDS } from '../src/effect-fields-derived';

type Shape = Record<string, Set<string>>;
interface ZodLike {
  readonly shape?: Record<string, ZodLike>;
  readonly options?: readonly ZodLike[];
  readonly def?: Record<string, unknown>;
  readonly _def?: Record<string, unknown>;
}

function walk(schema: ZodLike | undefined, path: string, out: Shape, depth = 0): void {
  if (schema === undefined || depth > 40) return;
  if (schema.options !== undefined) {
    for (const option of schema.options) walk(option, path, out, depth + 1);
    return;
  }
  if (schema.shape !== undefined) {
    const keys = (out[path] ??= new Set());
    for (const [key, child] of Object.entries(schema.shape)) {
      keys.add(key);
      walk(child, path === '' ? key : `${path}.${key}`, out, depth + 1);
    }
    return;
  }
  const def = schema.def ?? schema._def ?? {};
  if (def['element'] !== undefined) return walk(def['element'] as ZodLike, `${path}[]`, out, depth + 1);
  if (Array.isArray(def['items']))
    for (const item of def['items']) walk(item as ZodLike, `${path}[]`, out, depth + 1);
  for (const key of ['innerType', 'schema', 'in', 'valueType']) {
    if (def[key] !== undefined) return walk(def[key] as ZodLike, path, out, depth + 1);
  }
  if (typeof def['getter'] === 'function')
    return walk((def['getter'] as () => ZodLike)(), path, out, depth + 1);
}

function flat(schema: ZodLike): ZodLike[] {
  return (schema.options ?? []).flatMap((option) => (option.options === undefined ? [option] : flat(option)));
}

const kinds: Record<string, Shape> = {};
for (const schema of [EffectSchema, CardEffectSchema] as unknown as ZodLike[]) {
  for (const option of flat(schema)) {
    const kind = (option.shape?.['kind'] as unknown as { value?: string } | undefined)?.value;
    if (kind === undefined) continue;
    walk(option, '', (kinds[kind] ??= {}));
  }
}

const known = (kind: string, path: string): Set<string> => {
  const own = (FORGE_EFFECT_FIELDS[kind]?.[path] ?? '').split(' ');
  const derived = (FORGE_DERIVED_FIELDS[kind]?.[path] ?? '').split(' ');
  return new Set([...own, ...derived]);
};

const fresh: string[] = [];
for (const kind of Object.keys(kinds).sort()) {
  for (const [path, keys] of Object.entries(kinds[kind]!)) {
    for (const key of [...keys].sort()) {
      if (!known(kind, path).has(key)) fresh.push(`${kind}${path === '' ? '' : `.${path}`}.${key}`);
    }
  }
}
const baseRef = process.argv[2] === '--base' ? process.argv[3] : undefined;
const problems: string[] = [];
if (baseRef !== undefined) {
  const run = (args: string[]) => execFileSync('git', args, { encoding: 'utf8', maxBuffer: 1 << 28 });
  const baseFile = join(tmpdir(), `effect-fields-base-${process.pid}.ts`);
  writeFileSync(baseFile, run(['show', `${baseRef}:packages/forge-export/src/effect-fields.ts`]));
  const baseTable = (await import(pathToFileURL(baseFile).href)).FORGE_EFFECT_FIELDS as FieldTable;
  rmSync(baseFile);
  const added = (dir: string) =>
    run(['diff', '-U0', `${baseRef}...HEAD`, '--', dir])
      .split('\n')
      .filter((line) => line.startsWith('+') && !line.startsWith('+++'));
  const mappingFiles = run(['diff', '--name-only', `${baseRef}...HEAD`, '--', 'packages/forge-export/src'])
    .split('\n')
    .filter((file) => file !== '' && !/effect-fields|unlisted-fields|fields-widening/.test(file));
  const mappingLines = mappingFiles.flatMap((file) =>
    run(['diff', '-U0', `${baseRef}...HEAD`, '--', file])
      .split('\n')
      .filter((line) => line.startsWith('+') && !line.startsWith('+++')),
  );
  const tests = added('packages/forge-export/test');
  problems.push(
    ...wideningViolations(newlyAllowed(baseTable, FORGE_EFFECT_FIELDS as FieldTable), mappingLines, tests),
  );
}
process.stdout.write(
  `${fresh.length} schema paths are unnamed and refuse at export\n${
    problems.length === 0 ? 'no field was allowed without its mapping and test\n' : `${problems.join('\n')}\n`
  }`,
);
process.exitCode = problems.length === 0 ? 0 : 1;
