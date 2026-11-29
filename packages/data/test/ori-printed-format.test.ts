import { readFileSync } from 'node:fs';
import { resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { expectPrintedCoverageClosed } from './printed-format-coverage';
import { createHash } from 'node:crypto';
import {
  parsePrintedCardCatalog,
  parsePrintedLimitedFormat,
  parsePrintedTokenPrintings,
} from '@mtg/printed-card';
import { FORGE_TOKEN_SCRIPTS_PATH, readForgeScriptArchive } from '../src/printed-card/forge-install';
import { catalogTokenScriptReferences } from '../src/printed-card/token-references';
import { parseForgeTokenScript } from '../src/printed-card/token-printings';
import { verifyPrintedLimitedPlayAdmission } from '../src/printed-card/play-admission';

const dataRoot = new URL('../data/ori/', import.meta.url);
const readData = (file: string) => readFileSync(new URL(file, dataRoot), 'utf8');
const sha256 = (body: string) => createHash('sha256').update(body).digest('hex');

describe('Magic Origins printed format sources', () => {
  const oriInput = JSON.parse(readData('ori-printed-catalog-v1.json')) as unknown;
  const ori = parsePrintedCardCatalog(oriInput);
  const format = parsePrintedLimitedFormat(JSON.parse(readData('ori-limited-format-v1.json')));
  const evidence = JSON.parse(readData('build-evidence.json')) as {
    formatId: string;
    formatSha256: string;
    sourceSha256: string;
    archiveSha256: string;
    catalogs: readonly { code: string; cards: number; contentSha256: string }[];
    artifactSha256: Record<string, string>;
  };

  it('binds the staged catalogs, format and source pin to the build evidence', () => {
    expect(format.id).toBe('ori');
    expect(evidence.formatId).toBe(format.id);
    expect(evidence.formatSha256).toBe(format.contentSha256);
    expect(evidence.catalogs).toEqual([
      { code: 'ORI', cards: ori.cards.length, contentSha256: ori.contentSha256 },
    ]);
    expect(sha256(readData('ori-printed-sources-v1.json'))).toBe(evidence.sourceSha256);
    for (const file of ['ori-printed-catalog-v1.json', 'ori-limited-format-v1.json']) {
      expect(sha256(readData(file))).toBe(evidence.artifactSha256[file]);
    }
    expect(ori.cards).toHaveLength(288);
    expect(new Set(ori.cards.map((card) => card.forgeScript)).size).toBe(273);
  });

  it('closes every script against the shared review table and the reusable contracts', () => {
    expectPrintedCoverageClosed([oriInput], { physicalCards: 288, scripts: 273 });
  }, 180_000);

  it('binds every token a script creates to a printing', () => {
    const archive = readForgeScriptArchive();
    const created = catalogTokenScriptReferences(
      [...new Set(ori.cards.map((card) => card.forgeScript))],
      archive,
    ).map((script) => {
      const file = `${script}.txt`;
      const parsed = parseForgeTokenScript(file, readFileSync(`${FORGE_TOKEN_SCRIPTS_PATH}/${file}`, 'utf8'));
      if (parsed === undefined) throw new Error(`Forge token script ${file} states no token`);
      return parsed.name;
    });
    const printings = parsePrintedTokenPrintings(JSON.parse(readData('ori-token-printings-v1.json')));
    const bound = new Set(printings.tokens.flatMap((token) => token.observedNames));
    expect(created).toHaveLength(10);
    expect(created.filter((name) => !bound.has(name))).toEqual([]);
    expect(printings.tokens.filter((token) => token.art.status !== 'available')).toEqual([]);
  }, 180_000);

  it('binds each token to one printing the play surface can tell apart', () => {
    // `printingFor` (packages/ui/src/routes/play/backend-position.ts) resolves a token by name, then by
    // color. Magic Origins' ten token scripts carry ten distinct names, so none of them depends on the color
    // fallback. Ashaya, the Awoken World is a token that bears a card's name (Nissa's flip), so it is
    // matched by that name.
    const printings = parsePrintedTokenPrintings(JSON.parse(readData('ori-token-printings-v1.json')));
    const keys = printings.tokens.map(
      (token) => `${token.observedNames.join('/')} ${[...token.colors].sort().join('')}`,
    );
    expect(new Set(keys).size).toBe(keys.length);
    expect(keys.sort()).toEqual([
      'Angel Token W',
      'Ashaya, the Awoken World G',
      'Demon Token B',
      'Elemental Token G',
      'Elf Warrior Token G',
      'Goblin Token R',
      'Knight Token W',
      'Soldier Token W',
      'Thopter Token ',
      'Zombie Token B',
    ]);
  });

  it('re-verifies the installed play admission against the staged format and catalogs', () => {
    const root = fileURLToPath(new URL('play-admission/', dataRoot)).replace(/[\\/]$/u, '');
    const readEvidence = (relativePath: string) => {
      const path = resolve(root, relativePath);
      if (!path.startsWith(`${root}${sep}`))
        throw new Error(`Evidence path escapes admission: ${relativePath}`);
      return readFileSync(path);
    };
    const provenance = JSON.parse(readEvidence('provenance.json').toString('utf8')) as {
      subject: Record<string, unknown>;
    };
    const { formatId, formatSha256, catalogs, ...runtime } = provenance.subject;
    expect(formatId).toBe(format.id);
    expect(formatSha256).toBe(format.contentSha256);
    expect(catalogs).toEqual({ ORI: ori.contentSha256 });
    const verdict = verifyPrintedLimitedPlayAdmission(
      readEvidence('admission.json').toString('utf8'),
      JSON.parse(readData('ori-limited-format-v1.json')),
      [oriInput],
      runtime,
      readEvidence,
    );
    expect(verdict).toMatchObject({ admitted: true, reasons: [] });
    const admission = JSON.parse(readEvidence('admission.json').toString('utf8')) as {
      cards: readonly unknown[];
      matchProbeIds: readonly string[];
    };
    expect(admission.cards).toHaveLength(ori.cards.length);
    expect(admission.matchProbeIds).toHaveLength(4);
  }, 180_000);
});
