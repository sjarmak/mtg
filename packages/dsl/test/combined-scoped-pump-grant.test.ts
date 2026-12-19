import { describe, expect, it } from 'vitest';
import { parseCard, renderEffectList, safeParseCard, type CardInput, type Effect } from '../src/index';

const creatures = {
  target: { kind: 'noTarget' },
  scope: 'permanentsYouControl',
  scopeFilter: { cardTypes: ['creature'] },
};

function list(
  extra: Record<string, unknown>[],
  grant: Record<string, unknown> = {},
  pump: Record<string, unknown> = {},
) {
  return renderEffectList(
    [
      { kind: 'pumpUntilEndOfTurn', power: 3, toughness: 3, ...creatures, ...pump },
      {
        kind: 'grantKeywordUntilEndOfTurn',
        keyword: 'trample',
        printedJoinedWithPump: true,
        ...creatures,
        ...grant,
      },
      ...extra,
    ] as unknown as Effect[],
    'Overrun',
  );
}

describe('a scoped pump followed by a scoped keyword grant', () => {
  it('prints one predicate for both modifications', () => {
    expect(list([])).toEqual(['Creatures you control get +3/+3 and gain trample until end of turn.']);
  });

  it('keeps the plural gloss on the combined sentence', () => {
    expect(list([], { printedReminder: 'standard' })).toEqual([
      "Creatures you control get +3/+3 and gain trample until end of turn. (Each of those creatures can deal excess combat damage to the player or planeswalker it's attacking.)",
    ]);
  });

  it('defers the gloss to the paragraph end when asked', () => {
    const rendered = list([{ kind: 'gainLife', amount: 1, target: { kind: 'noTarget' } }], {
      printedReminder: 'standard',
      printedReminderAtParagraphEnd: true,
    });
    expect(rendered).toHaveLength(2);
    expect(rendered[0]).toBe('Creatures you control get +3/+3 and gain trample until end of turn.');
    expect(rendered[1]).toContain('(Each of those creatures');
  });

  it.each([
    ['another scope filter', { scopeFilter: { cardTypes: ['artifact'] } }],
    ['a different scope', { scope: 'permanentsOpponentsControl' }],
    ['a second keyword', { additionalKeywords: ['haste'] }],
    ['a keyword removal', { removeKeywordAbility: 'defender' }],
  ])('stays two sentences with %s', (_label, grant) => {
    expect(list([], grant)).toHaveLength(2);
  });

  it('stays two sentences when the pump excludes its referent', () => {
    expect(list([], {}, { excludeReferent: true })).toHaveLength(2);
  });

  it('stays two sentences for single-target slots and for a pump that already carries a keyword', () => {
    const single = renderEffectList(
      [
        { kind: 'pumpUntilEndOfTurn', power: 2, toughness: 2, target: { kind: 'targetCreature' } },
        { kind: 'grantKeywordUntilEndOfTurn', keyword: 'trample', target: { kind: 'targetCreature' } },
      ] as unknown as Effect[],
      'Probe',
    );
    expect(single).toHaveLength(2);
    expect(list([], {}, { keyword: 'flying' })).toHaveLength(2);
  });

  it('stays two sentences when the grant does not carry the join marker', () => {
    expect(list([], { printedJoinedWithPump: undefined })).toEqual([
      'Creatures you control get +3/+3 until end of turn.',
      'Creatures you control gain trample until end of turn.',
    ]);
  });
});

describe('the join marker', () => {
  function sorcery(effects: Record<string, unknown>[]): CardInput {
    return {
      kind: 'sorcery',
      id: 'tst-overrun',
      name: 'Test Overrun',
      rarity: 'rare',
      set: { code: 'TST', collectorNumber: 1 },
      colors: ['G'],
      manaCost: { generic: 3, G: 1 },
      effects,
    } as CardInput;
  }
  const pump = { kind: 'pumpUntilEndOfTurn', power: 3, toughness: 3, ...creatures };
  const grant = {
    kind: 'grantKeywordUntilEndOfTurn',
    keyword: 'trample',
    printedJoinedWithPump: true,
    ...creatures,
  };

  it('is legal directly after the matching scoped pump', () => {
    expect(safeParseCard(sorcery([pump, grant])).ok).toBe(true);
    expect(parseCard(sorcery([pump, grant]))).toBeDefined();
  });

  it.each([
    ['no preceding pump', [grant]],
    ['a pump of another group', [{ ...pump, scopeFilter: { cardTypes: ['artifact'] } }, grant]],
    [
      'a pump that already carries a keyword',
      [
        { ...pump, scope: undefined, target: { kind: 'targetCreature' }, keyword: 'flying' },
        { ...grant, scope: undefined, target: { kind: 'targetCreature' } },
      ],
    ],
    [
      'an unscoped pump and grant on one target',
      [
        { kind: 'pumpUntilEndOfTurn', power: 2, toughness: 2, target: { kind: 'targetCreature' } },
        {
          kind: 'grantKeywordUntilEndOfTurn',
          keyword: 'trample',
          printedJoinedWithPump: true,
          target: { kind: 'targetCreature' },
        },
      ],
    ],
    ['a keyword outside the pump riders', [pump, { ...grant, keyword: 'indestructible' }]],
  ])('is refused with %s', (_label, effects) => {
    const result = safeParseCard(sorcery(effects));
    expect(result.ok ? [] : result.violations.map((found) => found.path)).toContain(
      `effects[${String(effects.length - 1)}].printedJoinedWithPump`,
    );
  });

  it('leaves an unmarked grant with no preceding pump legal', () => {
    const { printedJoinedWithPump: _marker, ...plain } = grant;
    expect(safeParseCard(sorcery([plain])).ok).toBe(true);
  });
});
