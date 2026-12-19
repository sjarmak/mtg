/** Build the exact Node adapter artifact whose bytes are measured by qualification and admission. */
import { join } from 'node:path';
import { isBuiltin } from 'node:module';
import { build, normalizePath } from 'vite';

export async function bundleInstalledForgeAdapter(
  workspace: string,
  outputDirectory: string,
): Promise<string> {
  const dsl = `${normalizePath(join(workspace, 'packages/dsl'))}/`;
  await build({
    configFile: false,
    logLevel: 'error',
    plugins: [
      {
        name: 'verify-stock-adapter-bundle',
        generateBundle(_options, bundle) {
          for (const id of this.getModuleIds()) {
            if (normalizePath(id).startsWith(dsl)) this.error(`Stock Forge depends on the custom DSL: ${id}`);
          }
          const adapter = bundle['adapter.mjs'];
          if (
            Object.keys(bundle).length !== 1 ||
            adapter?.type !== 'chunk' ||
            !adapter.isEntry ||
            adapter.dynamicImports.length > 0 ||
            adapter.imports.some((id) => !isBuiltin(id))
          ) {
            this.error('Stock Forge must execute from the single measured adapter.mjs and Node built-ins.');
          }
        },
      },
    ],
    resolve: {
      alias: {
        '@mtg/engine': join(workspace, 'packages/engine/src/index.ts'),
      },
    },
    build: {
      outDir: outputDirectory,
      lib: {
        entry: join(workspace, 'packages/forge-export/src/observed/stock-adapter.ts'),
        formats: ['es'],
        fileName: () => 'adapter.mjs',
      },
      rollupOptions: { external: (id) => id.startsWith('node:') },
      minify: false,
    },
  });
  return join(outputDirectory, 'adapter.mjs');
}
