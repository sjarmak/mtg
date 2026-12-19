import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { bindNativeConstructedFormat } from './native-constructed';
import { isPrintedReferenceDocument } from './reference-card-images';
import type { ResolvedSet } from './resolve-set';
import type { NativeConstructedInventory } from '../src/lab/native-constructed';

/** Stages inventory only. A staged file does not admit a product or replace printed routing. */
export async function stageNativeConstructed(
  set: ResolvedSet,
  code: string | null,
  repoRoot: string,
  dir: string,
): Promise<{ readonly filename?: string; readonly refusal?: string }> {
  const id = code?.toLowerCase();
  if (id !== 'm11' || !isPrintedReferenceDocument(set.json)) return {};
  const companion = join(dirname(set.path), 'reduced.json');
  let reference: string;
  try {
    reference = readFileSync(companion, 'utf8');
  } catch (error) {
    if (error instanceof Error && 'code' in error && error.code === 'ENOENT') return {};
    return { refusal: `${companion}: ${String(error)}` };
  }
  try {
    const pinned = join(repoRoot, 'packages', 'data', 'data', id);
    const { format } = await bindNativeConstructedFormat(
      JSON.parse(readFileSync(join(pinned, `${id}-constructed-format-v1.json`), 'utf8')),
      JSON.parse(readFileSync(join(pinned, `${id}-printed-catalog-v1.json`), 'utf8')),
      { reference: JSON.parse(reference), setJson: set.json },
    );
    const inventory: NativeConstructedInventory = { schemaVersion: 1, formats: [format] };
    const filename = 'native-constructed-inventory.json';
    writeFileSync(join(dir, filename), `${JSON.stringify(inventory, null, 2)}\n`, 'utf8');
    return { filename };
  } catch (error) {
    return { refusal: `${companion} refused native Constructed inventory: ${String(error)}` };
  }
}
