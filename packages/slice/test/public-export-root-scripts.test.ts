/**
 * The root manifest's private scripts are stripped one line at a time.
 *
 * They used to be one anchored edit over a 25-line run of `scripts`, so adding
 * any script inside that run (most new scripts land there, beside their
 * neighbors) made the anchor match zero times and the export fail with a
 * message about a file moving (mtg-lab issue 238). Each private script is now
 * its own edit, so only a change to a private script's own line can move an
 * anchor.
 */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { applyEdits } from '../tools/public-export/plan';

const ROOT_MANIFEST = readFileSync(fileURLToPath(new URL('../../../package.json', import.meta.url)), 'utf8');

const PRIVATE_SCRIPTS = ['reference:seed', 'reference:art', 'calibrate:legacy-cube', 'art', 'verify:art'];
const PUBLIC_SCRIPTS = ['analyze', 'reference:diff', 'archetypes:refresh', 'calibrate:sealed'];

function exportedScripts(manifest: string): Record<string, string> {
  const parsed = JSON.parse(applyEdits('package.json', manifest).text) as { scripts: Record<string, string> };
  return parsed.scripts;
}

describe("the root manifest's scripts at export", () => {
  it('strips every private script and keeps the public ones', () => {
    const scripts = exportedScripts(ROOT_MANIFEST);
    for (const name of PRIVATE_SCRIPTS) expect(scripts).not.toHaveProperty([name]);
    for (const name of PUBLIC_SCRIPTS) expect(scripts).toHaveProperty([name]);
  });

  it('still exports when a script is added in the middle of the private run', () => {
    const anchor = '    "reference:diff": "tsx packages/setgen/tools/reference-profile-diff.ts",\n';
    expect(ROOT_MANIFEST).toContain(anchor);
    const grown = ROOT_MANIFEST.replace(anchor, `${anchor}    "brand-new": "tsx tools/brand-new.ts",\n`);
    const scripts = exportedScripts(grown);
    expect(scripts['brand-new']).toBe('tsx tools/brand-new.ts');
    for (const name of PRIVATE_SCRIPTS) expect(scripts).not.toHaveProperty([name]);
  });
});
