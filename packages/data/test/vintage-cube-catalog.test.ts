import { describe, expect, it } from 'vitest';
import {
  correctedVintageCubeName,
  loadVintageCubePrintedCatalog,
  loadVintageCubeProvenance,
  verifyVintageCubeProvenance,
  verifyVintageCubePrintedCatalog,
} from '@mtg/data';

const provenance = loadVintageCubeProvenance();

describe('Vintage Cube 2026-12 pin', () => {
  it('pins the Holiday version snapshot with its page checksum', () => {
    expect(provenance.source).toMatchObject({
      edition: 'Holiday version',
      effectiveOn: '2026-12-09',
      updatedOn: '2026-12-10',
      rawSha256: '180bf73fd140e9ec2ca9abdfbe87a08aea1c74e0846458a00fc6af162ac08904',
    });
    expect(provenance.sourceRows).toHaveLength(540);
    expect(provenance.identities.length + provenance.unresolved.length).toBe(540);
  });

  it('records each page spelling it corrects, and the card swapped both in and out', () => {
    const garbled = provenance.sourceRows.filter((row) => row.name.includes('Ã'));
    expect(garbled).toHaveLength(2);
    expect(provenance.reviewedCorrections).toHaveLength(3);
    for (const correction of provenance.reviewedCorrections) {
      expect(correctedVintageCubeName(provenance, correction.sourceName)).toBe(correction.correctedName);
      expect(correction.correctedName).not.toContain('Ã');
    }
    const [conflict] = provenance.changeConflicts;
    expect(provenance.changeConflicts).toHaveLength(1);
    expect(provenance.changeRows.some((row) => row.cardIn === conflict?.card)).toBe(true);
    expect(provenance.changeRows.some((row) => row.cardOut === conflict?.card)).toBe(true);
  });

  it('refuses a changelist that swaps out a listed card without a recorded conflict', () => {
    expect(() => {
      verifyVintageCubeProvenance({ ...provenance, changeConflicts: [] });
    }).toThrow(/without a recorded conflict/);
  });

  it('builds a catalog of exactly the resolved cards, each with a distinct Oracle id', () => {
    const catalog = loadVintageCubePrintedCatalog();
    expect(catalog.format).toBe('vintage-cube-2026-12');
    expect(catalog.cards).toHaveLength(provenance.identities.length);
    expect(new Set(catalog.cards.map((card) => card.oracleId)).size).toBe(catalog.cards.length);
    expect(() => {
      verifyVintageCubePrintedCatalog({ ...catalog, cards: catalog.cards.slice(1) }, provenance);
    }).toThrow();
  });
});
