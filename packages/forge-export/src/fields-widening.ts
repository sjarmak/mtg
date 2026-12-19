import type { ForgeEffectShape } from './effect-fields';

export type FieldTable = Readonly<Record<string, ForgeEffectShape>>;

function keysOf(table: FieldTable, kind: string, path: string): Set<string> {
  return new Set((table[kind]?.[path] ?? '').split(' ').filter(Boolean));
}

export function newlyAllowed(base: FieldTable, head: FieldTable): string[] {
  const added: string[] = [];
  for (const [kind, shape] of Object.entries(head)) {
    for (const path of Object.keys(shape)) {
      const before = keysOf(base, kind, path);
      for (const key of keysOf(head, kind, path)) {
        if (!before.has(key)) added.push(`${kind}|${path}|${key}`);
      }
    }
  }
  return added.sort();
}

/**
 * Every newly allowed field must arrive with a mapping edit that names its
 * effect kind and a test that names the field. Allowing a field is what lets an
 * old mapping write an old script, so the allowance and the code that reads it
 * travel together.
 */
export function wideningViolations(
  added: readonly string[],
  mappingAddedLines: readonly string[],
  testAddedLines: readonly string[],
): string[] {
  const mapping = mappingAddedLines.join('\n');
  const tests = testAddedLines.join('\n');
  const word = (text: string, name: string) => new RegExp(`\\b${name}\\b`).test(text);
  return added.flatMap((entry) => {
    const [kind = '', path = '', key = ''] = entry.split('|');
    const label = `${kind}${path === '' ? '' : `.${path}`}.${key}`;
    const reasons: string[] = [];
    if (!word(mapping, kind)) reasons.push('no mapping edit names the effect kind');
    if (!word(tests, key)) reasons.push('no test added names the field');
    return reasons.length === 0 ? [] : [`${label}: ${reasons.join('; ')}`];
  });
}
