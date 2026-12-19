import { describe, expect, it } from 'vitest';
import { readNativeLimitedQualification } from '../../src/lab/native-limited-qualification';

const hash = (value: string): string => value.repeat(64);

function journey(mode: 'draft' | 'sealed', seed: number, pool = 'a') {
  return {
    seed,
    poolSha256: hash(pool),
    deckSha256: [hash('b'), hash('c')],
    evidence: {
      path: `native-limited-evidence/${mode}/${String(seed)}/match.json`,
      sha256: hash('d'),
    },
  };
}

function receipt() {
  return {
    formatVersion: 1,
    documentSha256: hash('1'),
    collationSha256: hash('2'),
    capabilitySha256: hash('3'),
    modes: {
      draft: { journeys: [journey('draft', 31), journey('draft', 67, 'e')] },
    },
  };
}

describe('the native Limited qualification receipt', () => {
  it('reads independent modes without inventing evidence for a mode that is absent', () => {
    const value = receipt();
    const result = readNativeLimitedQualification(value, 'qualification.json');
    expect(result).toEqual({ ok: true, receipt: value });
    if (!result.ok) throw new Error(result.message);
    expect(result.receipt.modes.sealed).toBeUndefined();
    const sealed = {
      ...value,
      modes: { sealed: { journeys: [journey('sealed', 9), journey('sealed', 10, 'f')] } },
    };
    expect(readNativeLimitedQualification(sealed, 'qualification.json')).toEqual({
      ok: true,
      receipt: sealed,
    });
  });

  it.each(['documentSha256', 'collationSha256', 'capabilitySha256'] as const)(
    'rejects a malformed %s instead of treating a label as a binding',
    (field) => {
      expect(readNativeLimitedQualification({ ...receipt(), [field]: 'qualified' }, 'receipt').ok).toBe(
        false,
      );
    },
  );

  it.each([
    { label: 'one journey', journeys: [journey('draft', 31)] },
    { label: 'repeated seeds', journeys: [journey('draft', 31), journey('draft', 31, 'e')] },
    { label: 'repeated pools', journeys: [journey('draft', 31), journey('draft', 67)] },
    {
      label: 'mirror decks',
      journeys: [{ ...journey('draft', 31), deckSha256: [hash('b'), hash('b')] }, journey('draft', 67, 'e')],
    },
  ])('rejects $label', ({ journeys }) => {
    const value = { ...receipt(), modes: { draft: { journeys } } };
    expect(readNativeLimitedQualification(value, 'receipt').ok).toBe(false);
  });

  it.each([
    '../outside.json',
    '/native-limited-evidence/draft/31/match.json',
    'native-limited-evidence/sealed/31/match.json',
    'native-limited-evidence/draft/67/match.json',
    'native-limited-evidence/draft/31/../31/match.json',
  ])('rejects evidence outside the exact mode and seed path: %s', (path) => {
    const first = journey('draft', 31);
    const value = {
      ...receipt(),
      modes: {
        draft: {
          journeys: [{ ...first, evidence: { ...first.evidence, path } }, journey('draft', 67, 'e')],
        },
      },
    };
    expect(readNativeLimitedQualification(value, 'receipt').ok).toBe(false);
  });

  it('rejects a qualification flag and identifies the source of malformed receipts', () => {
    const result = readNativeLimitedQualification({ ...receipt(), qualified: true }, 'receipt.json');
    expect(result.ok).toBe(false);
    if (result.ok) throw new Error('accepted an unrecognized qualification flag');
    expect(result.message).toContain('receipt.json');
    expect(readNativeLimitedQualification({ ...receipt(), formatVersion: 2 }, 'receipt').ok).toBe(false);
  });
});
