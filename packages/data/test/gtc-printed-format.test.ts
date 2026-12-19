import { readFileSync } from 'node:fs';
import { resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { expectPrintedCoverageClosed } from './printed-format-coverage';
import { createHash } from 'node:crypto';
import {
  checkStandardDeck,
  parsePrintedCardCatalog,
  parsePrintedConstructedFormat,
  parsePrintedLimitedFormat,
  parsePrintedTokenPrintings,
} from '@mtg/printed-card';
import { FORGE_TOKEN_SCRIPTS_PATH, readForgeScriptArchive } from '../src/printed-card/forge-install';
import { catalogTokenScriptReferences } from '../src/printed-card/token-references';
import { parseForgeTokenScript } from '../src/printed-card/token-printings';
import { verifyPrintedLimitedPlayAdmission } from '../src/printed-card/play-admission';

const dataRoot = new URL('../data/gtc/', import.meta.url);
const readData = (file: string) => readFileSync(new URL(file, dataRoot), 'utf8');
const sha256 = (body: string) => createHash('sha256').update(body).digest('hex');

describe('Gatecrash printed format sources', () => {
  const gtcInput = JSON.parse(readData('gtc-printed-catalog-v1.json')) as unknown;
  const rtrInput = JSON.parse(readData('rtr-printed-catalog-v1.json')) as unknown;
  const gtc = parsePrintedCardCatalog(gtcInput);
  const rtr = parsePrintedCardCatalog(rtrInput);
  const format = parsePrintedLimitedFormat(JSON.parse(readData('gtc-limited-format-v1.json')));
  const evidence = JSON.parse(readData('build-evidence.json')) as {
    formatId: string;
    formatSha256: string;
    sourceSha256: string;
    archiveSha256: string;
    catalogs: readonly { code: string; cards: number; contentSha256: string }[];
    artifactSha256: Record<string, string>;
  };

  it('binds the staged catalogs, format and source pin to the build evidence', () => {
    expect(format.id).toBe('gtc');
    expect(evidence.formatId).toBe(format.id);
    expect(evidence.formatSha256).toBe(format.contentSha256);
    expect(evidence.catalogs).toEqual([
      { code: 'GTC', cards: gtc.cards.length, contentSha256: gtc.contentSha256 },
      { code: 'RTR', cards: rtr.cards.length, contentSha256: rtr.contentSha256 },
    ]);
    expect(sha256(readData('gtc-printed-sources-v1.json'))).toBe(evidence.sourceSha256);
    for (const file of [
      'gtc-printed-catalog-v1.json',
      'rtr-printed-catalog-v1.json',
      'gtc-limited-format-v1.json',
    ]) {
      expect(sha256(readData(file))).toBe(evidence.artifactSha256[file]);
    }
    expect(gtc.cards).toHaveLength(249);
    expect(rtr.cards).toHaveLength(274);
    expect(new Set([...gtc.cards, ...rtr.cards].map((card) => card.forgeScript)).size).toBe(503);
  });

  it('ships four legal Forge-admitted constructed matchups with 24 lands', () => {
    const constructed = parsePrintedConstructedFormat(JSON.parse(readData('gtc-constructed-format-v1.json')));
    const printings = new Map([...gtc.cards, ...rtr.cards].map((card) => [card.physicalId, card]));
    const admission = JSON.parse(readData('play-admission/admission.json')) as {
      readonly cards: readonly { readonly id: string; readonly review: string }[];
    };
    const admitted = new Set(
      admission.cards.filter((card) => card.review === 'reviewed').map((card) => card.id),
    );
    expect(constructed.decks.map((deck) => deck.id)).toEqual([
      'boros-battalion',
      'gruul-bloodrush',
      'orzhov-extort',
      'simic-evolve',
    ]);
    for (const deck of constructed.decks) {
      expect(checkStandardDeck(deck, printings)).toEqual({ legal: true, cards: 60, findings: [] });
      expect(deck.cards.every((slot) => admitted.has(slot.physicalId))).toBe(true);
      expect(
        deck.cards.reduce(
          (lands, slot) =>
            lands + (printings.get(slot.physicalId)!.typeLine.includes('Land') ? slot.count : 0),
          0,
        ),
      ).toBe(24);
    }
  });

  it('closes every script against the shared review table and the reusable contracts', () => {
    expectPrintedCoverageClosed([gtcInput, rtrInput], { physicalCards: 523, scripts: 503 });
  }, 180_000);

  it('binds every token a script creates to a printing', () => {
    const archive = readForgeScriptArchive();
    const created = catalogTokenScriptReferences(
      [...new Set([...gtc.cards, ...rtr.cards].map((card) => card.forgeScript))],
      archive,
    ).map((script) => {
      const file = `${script}.txt`;
      const parsed = parseForgeTokenScript(file, readFileSync(`${FORGE_TOKEN_SCRIPTS_PATH}/${file}`, 'utf8'));
      if (parsed === undefined) throw new Error(`Forge token script ${file} states no token`);
      return parsed.name;
    });
    const printings = parsePrintedTokenPrintings(JSON.parse(readData('gtc-token-printings-v1.json')));
    const bound = new Set(printings.tokens.flatMap((token) => token.observedNames));
    expect(created).toHaveLength(19);
    expect(created.filter((name) => !bound.has(name))).toEqual([]);
    expect(printings.tokens.filter((token) => token.art.status !== 'available')).toEqual([]);
  }, 180_000);

  it('leaves the play surface no same-named token pair it cannot tell apart', () => {
    // `printingFor` (packages/ui/src/routes/play/backend-position.ts) picks between same-named token
    // printings by their colors and, failing that, by age within one oracle id. Gatecrash's one repeated
    // name is the Soldier, and the white 1/1 (TUGL) and the red-white 1/1 haste (TGTC) differ in color, so
    // no pair fails closed to a pending frame. Every token the scripts create is bound, so none is named
    // as unbound in the README or the close reason.
    const printings = parsePrintedTokenPrintings(JSON.parse(readData('gtc-token-printings-v1.json')));
    const byNameAndColors = new Map<string, typeof printings.tokens>();
    for (const token of printings.tokens) {
      const key = `${token.observedNames.join('/')} ${[...token.colors].sort().join('')}`;
      byNameAndColors.set(key, [...(byNameAndColors.get(key) ?? []), token]);
    }
    expect([...byNameAndColors].filter(([, tokens]) => tokens.length > 1)).toEqual([]);
    const soldiers = printings.tokens.filter((token) => token.observedNames.includes('Soldier Token'));
    expect(soldiers.map((token) => `${token.setCode} ${[...token.colors].sort().join('')}`).sort()).toEqual([
      'TGTC RW',
      'TUGL W',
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
    expect(catalogs).toEqual({ GTC: gtc.contentSha256, RTR: rtr.contentSha256 });
    const verdict = verifyPrintedLimitedPlayAdmission(
      readEvidence('admission.json').toString('utf8'),
      JSON.parse(readData('gtc-limited-format-v1.json')),
      [gtcInput, rtrInput],
      runtime,
      readEvidence,
    );
    expect(verdict).toMatchObject({ admitted: true, reasons: [] });
    const admission = JSON.parse(readEvidence('admission.json').toString('utf8')) as {
      cards: readonly unknown[];
      matchProbeIds: readonly string[];
    };
    expect(admission.cards).toHaveLength(gtc.cards.length + rtr.cards.length);
    expect(admission.matchProbeIds).toHaveLength(4);
  }, 180_000);
});
