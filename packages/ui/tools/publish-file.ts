import { copyFileSync, existsSync, mkdirSync } from 'node:fs';
import { dirname } from 'node:path';

/**
 * Copies a cached asset into `to`, creating parent directories as needed.
 * Pass `{ ifMissing: true }` when `to` is content-addressed and an existing file
 * at that path is guaranteed identical.
 */
export function publishFile(from: string, to: string, options?: { readonly ifMissing?: boolean }): void {
  if (options?.ifMissing === true && existsSync(to)) return;
  mkdirSync(dirname(to), { recursive: true });
  copyFileSync(from, to);
}
