/** Source entry for installed Forge with optional mixed-content preparation. */
import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import type { ObservedBackend } from '@mtg/engine';
import { writeForgeSet } from '../write-set';
import { forgeObservedBackend } from './backend';
import type { ForgeCustomSetResolver } from './backend';
import {
  createInstalledForgeBackend,
  installedForgeBackend as installedStockBackend,
} from './installed-stock';
import type { InstalledForgeBackendOptions as InstalledStockOptions } from './installed-stock';

export {
  compileInstalledForgeBridge,
  installedForgeAdmittedBackend,
  installedForgeDiagnosticBackend,
  installedForgeDiagnosticScenarioBackend,
  installedForgeScenarioBackend,
} from './installed-stock';
export type { CompiledInstalledForgeBridge, CompileInstalledForgeBridgeOptions } from './installed-stock';

export interface InstalledForgeBackendOptions extends InstalledStockOptions {
  /** Resolves each custom set named by mixed content before Forge is started. */
  readonly resolveCustomSet?: ForgeCustomSetResolver;
  /** Test/deployment override for the installation's complete printed-name inventory. */
  readonly printedCardNames?: ReadonlySet<string>;
}

const PRINTED_NAMES = new Map<string, ReadonlySet<string>>();

function installedPrintedCardNames(home: string): ReadonlySet<string> | undefined {
  const archive = join(home, 'res', 'cardsfolder', 'cardsfolder.zip');
  if (!existsSync(archive)) return undefined;
  const cached = PRINTED_NAMES.get(archive);
  if (cached !== undefined) return cached;
  const scripts = execFileSync('unzip', ['-p', archive], {
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
  });
  const names = new Set<string>();
  for (const match of scripts.matchAll(/^Name:(.+)$/gmu)) {
    const name = match[1]?.trim();
    if (name !== undefined && name.length > 0) names.add(name);
  }
  if (names.size === 0) {
    throw new Error(`Forge printed-card archive contains no Name records: ${archive}`);
  }
  PRINTED_NAMES.set(archive, names);
  return names;
}

/** Returns null when the downloaded artifact is absent; absence is never a pass. */
export function installedForgeBackend(options: InstalledForgeBackendOptions = {}): ObservedBackend | null {
  const { resolveCustomSet } = options;
  if (resolveCustomSet === undefined || 'scenarioForTest' in options) return installedStockBackend(options);
  return createInstalledForgeBackend(
    options,
    undefined,
    undefined,
    undefined,
    undefined,
    (delegate, install, sourceHome) => {
      const printedCardNames = options.printedCardNames ?? installedPrintedCardNames(sourceHome);
      return forgeObservedBackend({
        ...delegate,
        resolveCustomSet,
        ...(printedCardNames === undefined ? {} : { printedCardNames }),
        beforeSpawn: async (exports) => {
          await delegate.beforeSpawn?.([]);
          for (const exported of exports) writeForgeSet(install.customDir, exported);
        },
      });
    },
  );
}
