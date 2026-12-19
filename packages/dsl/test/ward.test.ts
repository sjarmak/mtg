import { describe, expect, it } from 'vitest';
import { abilityLineReminder, formatWardLine, mana, parseCard, renderOracleText, validateCard } from '../src';

const SET = { code: 'TST', collectorNumber: 1 } as const;

function creature(extra: Record<string, unknown> = {}) {
  return parseCard({
    kind: 'creature',
    id: 'tst-ward-probe',
    name: 'Ward Probe',
    rarity: 'uncommon',
    set: SET,
    manaCost: { generic: 2, U: 1 },
    colors: ['U'],
    power: 2,
    toughness: 3,
    ...extra,
  });
}

describe('CR 702.21a Ward keyword ability', () => {
  it('renders mana, life, discard, and compound Ward costs with and without reminders', () => {
    expect(formatWardLine({ kind: 'ward', mana: mana({ generic: 2 }) })).toBe('Ward {2}');
    expect(formatWardLine({ kind: 'ward', mana: mana({ generic: 1, W: 1 }) })).toBe('Ward {1}{W}');
    expect(formatWardLine({ kind: 'ward', payLife: 3 })).toBe('Ward\u2014Pay 3 life.');
    expect(formatWardLine({ kind: 'ward', discardCards: 1 })).toBe('Ward\u2014Discard a card.');
    expect(formatWardLine({ kind: 'ward', mana: mana({ generic: 2 }), payLife: 2 })).toBe(
      'Ward\u2014{2}, Pay 2 life.',
    );

    expect(renderOracleText(creature({ keywordAbilities: [{ kind: 'ward', mana: { generic: 2 } }] }))).toBe(
      'Ward {2}',
    );
    expect(
      renderOracleText(
        creature({ keywordAbilities: [{ kind: 'ward', mana: { generic: 2 }, printedReminder: true }] }),
      ),
    ).toBe(
      'Ward {2} (Whenever this creature becomes the target of a spell or ability an opponent controls, counter it unless that player pays {2}.)',
    );
    expect(
      renderOracleText(creature({ keywordAbilities: [{ kind: 'ward', payLife: 3, printedReminder: true }] })),
    ).toBe(
      'Ward\u2014Pay 3 life. (Whenever this creature becomes the target of a spell or ability an opponent controls, counter it unless that player pays 3 life.)',
    );
    expect(
      renderOracleText(
        creature({ keywordAbilities: [{ kind: 'ward', discardCards: 1, printedReminder: true }] }),
      ),
    ).toBe(
      'Ward\u2014Discard a card. (Whenever this creature becomes the target of a spell or ability an opponent controls, counter it unless that player discards a card.)',
    );
  });

  it('supports inline keyword line groups and noncreature permanent subject nouns', () => {
    const inline = creature({
      keywords: ['flying'],
      keywordAbilities: [{ kind: 'ward', mana: { generic: 2 }, printedReminder: true }],
      keywordLineGroups: [['flying', { kind: 'ward', mana: { generic: 2 }, printedReminder: true }]],
    });
    expect(renderOracleText(inline)).toBe(
      'Flying, ward {2} (Whenever this creature becomes the target of a spell or ability an opponent controls, counter it unless that player pays {2}.)',
    );

    const enchantment = parseCard({
      kind: 'enchantment',
      id: 'tst-ward-enchantment',
      name: 'Warded Seal',
      rarity: 'rare',
      set: SET,
      manaCost: { generic: 1, W: 1 },
      colors: ['W'],
      keywordAbilities: [{ kind: 'ward', mana: { generic: 2 }, printedReminder: true }],
    });
    expect(renderOracleText(enchantment)).toBe(
      'Ward {2} (Whenever this enchantment becomes the target of a spell or ability an opponent controls, counter it unless that player pays {2}.)',
    );

    const permanentNoun = parseCard({
      kind: 'artifact',
      id: 'tst-ward-artifact',
      name: 'Warded Relic',
      rarity: 'rare',
      set: SET,
      manaCost: { generic: 3 },
      colors: [],
      keywordAbilities: [
        { kind: 'ward', mana: { generic: 2 }, printedReminder: true, printedReminderNoun: 'permanent' },
      ],
    });
    expect(renderOracleText(permanentNoun)).toBe(
      'Ward {2} (Whenever this permanent becomes the target of a spell or ability an opponent controls, counter it unless that player pays {2}.)',
    );
    expect(abilityLineReminder('Ward {2}', 'artifact')?.gloss).toBe(
      '(Whenever this artifact becomes the target of a spell or ability an opponent controls, counter it unless that player pays {2}.)',
    );
  });

  it('allows multiple Ward instances (CR 702.21c) and rejects invalid costs or nonpermanents', () => {
    const doubleWard = creature({
      keywordAbilities: [
        { kind: 'ward', mana: { generic: 1 } },
        { kind: 'ward', payLife: 2 },
      ],
    });
    expect(renderOracleText(doubleWard)).toBe('Ward {1}\nWard\u2014Pay 2 life.');

    expect(
      validateCard({
        kind: 'instant',
        id: 'tst-bad-ward-instant',
        name: 'Bad Ward',
        rarity: 'common',
        set: SET,
        manaCost: { U: 1 },
        colors: ['U'],
        keywordAbilities: [{ kind: 'ward', mana: { generic: 2 } }],
        effects: [{ kind: 'drawCards', count: 1, target: { kind: 'noTarget' } }],
      }).some((v) => v.code === 'KEYWORD_ILLEGAL_ON_CARD_TYPE'),
    ).toBe(true);

    expect(
      validateCard({
        kind: 'creature',
        id: 'tst-empty-ward',
        name: 'Empty Ward',
        rarity: 'common',
        set: SET,
        manaCost: { U: 1 },
        colors: ['U'],
        power: 1,
        toughness: 1,
        keywordAbilities: [{ kind: 'ward' }],
      }).some((v) => v.code === 'KEYWORD_ILLEGAL_ON_CARD_TYPE'),
    ).toBe(true);

    expect(
      validateCard({
        kind: 'creature',
        id: 'tst-zero-ward',
        name: 'Zero Ward',
        rarity: 'common',
        set: SET,
        manaCost: { U: 1 },
        colors: ['U'],
        power: 1,
        toughness: 1,
        keywordAbilities: [{ kind: 'ward', mana: { generic: 0 } }],
      }).some((v) => v.code === 'KEYWORD_ILLEGAL_ON_CARD_TYPE'),
    ).toBe(true);
  });
});
