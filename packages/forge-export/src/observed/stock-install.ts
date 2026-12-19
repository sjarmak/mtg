/** The measured adapter needs no custom-script writer or deck transpiler. */
import { existsSync, readdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const JAR_PATTERN = /^forge-gui-desktop-(.+)-jar-with-dependencies\.jar$/;

/** Select only the read-only artifact. The observed adapter always owns its own profile. */
export function findStockForgeInstall(forgeHome?: string) {
  const fromEnv = process.env['FORGE_HOME'];
  const home = resolve(
    forgeHome ??
      (fromEnv || resolve(fileURLToPath(new URL('.', import.meta.url)), '../../../../tools/forge/dist')),
  );
  if (!existsSync(home)) return null;
  for (const entry of readdirSync(home).sort()) {
    const version = JAR_PATTERN.exec(entry)?.[1];
    if (version !== undefined) return { home, jar: join(home, entry), version };
  }
  return null;
}
