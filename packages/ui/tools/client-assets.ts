import { createHash } from 'node:crypto';
import { readFile, realpath } from 'node:fs/promises';
import { relative, resolve, sep } from 'node:path';
import { z } from 'zod';
import { SYMBOL_TOKENS, symbolAssetName } from '../src/card/symbols';

const AssetManifestSchema = z
  .object({
    formatVersion: z.literal(1),
    symbolSet: z.enum(['original', 'local']),
    setIcons: z.string().regex(/^(?:[A-Z0-9]+(?:,[A-Z0-9]+)*)?$/),
    files: z.array(z.object({ path: z.string(), sha256: z.string().regex(/^[a-f0-9]{64}$/) }).strict()),
    printedArtAliases: z.record(z.string().url(), z.string()).optional(),
    limitations: z.array(z.string()).default([]),
  })
  .strict();

export interface ClientAssets {
  readonly manifest: z.infer<typeof AssetManifestSchema>;
  readonly files: Readonly<Record<string, Uint8Array>>;
}

export async function readClientAssets(assetsPath: string, publicDir: string): Promise<ClientAssets> {
  const manifest = AssetManifestSchema.parse(JSON.parse(await readFile(assetsPath, 'utf8')));
  const paths = manifest.files.map((file) => file.path);
  const selected = new Set(paths);
  if (selected.size !== paths.length) throw new Error('Duplicate client asset paths');
  for (const path of Object.values(manifest.printedArtAliases ?? {})) {
    if (!selected.has(path)) throw new Error(`Unselected printed illustration: ${path}`);
  }
  for (const path of paths) {
    if (
      !/^(?:(?:art|symbols|set-icons|sets|formats|printed-formats)\/[A-Za-z0-9_./-]+|(?:set|art|precons|official-token-printings-v1)\.json|legacy-cube-[A-Za-z0-9_-]+\.json)$/.test(
        path,
      ) ||
      path.split('/').some((part) => part === '' || part.startsWith('.'))
    )
      throw new Error(`Unsafe client asset path: ${path}`);
  }
  if (manifest.symbolSet === 'local') {
    for (const token of SYMBOL_TOKENS) {
      const path = `symbols/${symbolAssetName(token)}.svg`;
      if (!selected.has(path)) throw new Error(`Missing local symbol: ${path}`);
    }
  }
  for (const code of manifest.setIcons.split(',').filter(Boolean)) {
    if (!selected.has(`set-icons/${code}.svg`)) throw new Error(`Missing set icon: ${code}`);
  }
  const root = await realpath(publicDir);
  const files: Record<string, Uint8Array> = {};
  for (const { path, sha256 } of manifest.files) {
    const source = await realpath(resolve(root, path));
    const inside = relative(root, source);
    if (inside === '..' || inside.startsWith(`..${sep}`))
      throw new Error(`Client asset escapes resource root: ${path}`);
    const bytes = await readFile(source);
    if (createHash('sha256').update(bytes).digest('hex') !== sha256)
      throw new Error(`Client asset hash mismatch: ${path}`);
    files[path] = bytes;
  }
  return { manifest, files };
}
