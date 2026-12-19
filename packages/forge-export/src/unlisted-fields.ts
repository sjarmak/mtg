import { FORGE_EFFECT_FIELDS } from './effect-fields';
import { FORGE_DERIVED_FIELDS } from './effect-fields-derived';

const KNOWN = new Map<string, Map<string, ReadonlySet<string>>>();

function knownPaths(kind: string): Map<string, ReadonlySet<string>> | undefined {
  const shape = FORGE_EFFECT_FIELDS[kind];
  if (shape === undefined) return undefined;
  let paths = KNOWN.get(kind);
  if (paths === undefined) {
    const merged = new Map<string, Set<string>>(
      Object.entries(shape).map(([path, keys]) => [path, new Set(keys.split(' '))]),
    );
    for (const [path, keys] of Object.entries(FORGE_DERIVED_FIELDS[kind] ?? {})) {
      const known = merged.get(path) ?? new Set<string>();
      for (const key of keys.split(' ')) known.add(key);
      merged.set(path, known);
    }
    paths = merged;
    KNOWN.set(kind, paths);
  }
  return paths;
}

export function unlistedFields(effect: { readonly kind: string }): string[] {
  const paths = knownPaths(effect.kind);
  if (paths === undefined) return [effect.kind];
  const found: string[] = [];
  const visit = (value: unknown, path: string): void => {
    if (Array.isArray(value)) {
      for (const item of value) visit(item, `${path}[]`);
      return;
    }
    if (typeof value !== 'object' || value === null) return;
    const allowed = paths.get(path);
    for (const [key, child] of Object.entries(value)) {
      if (allowed !== undefined && !allowed.has(key)) found.push(path === '' ? key : `${path}.${key}`);
      visit(child, path === '' ? key : `${path}.${key}`);
    }
  };
  visit(effect, '');
  return found;
}
