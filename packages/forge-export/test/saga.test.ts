import { describe, expect, it } from 'vitest';
import { parseCard } from '@mtg/dsl';
import { transpileCardScript } from '@mtg/forge-export';

describe('Saga card scripts (CR 714)', () => {
  it('writes K:Chapter:<final>:<SVars> for grouped and individual chapters with token specs', () => {
    const card = parseCard({
      kind: 'enchantment',
      id: 'tst-history-forge',
      name: 'Chronicle of Knights',
      rarity: 'rare',
      set: { code: 'TST', collectorNumber: 1 },
      manaCost: { generic: 1, W: 2 },
      colors: ['W'],
      subtypes: ['Saga'],
      abilities: [
        {
          kind: 'triggered',
          condition: 'structured',
          event: { kind: 'chapter', chapters: [1, 2] },
          effects: [
            {
              kind: 'createToken',
              count: 1,
              token: {
                name: 'Knight',
                colors: ['W'],
                subtypes: ['Knight'],
                power: 2,
                toughness: 2,
                keywords: ['vigilance'],
              },
            },
          ],
        },
        {
          kind: 'triggered',
          condition: 'structured',
          event: { kind: 'chapter', chapters: [3] },
          effects: [
            {
              kind: 'pumpUntilEndOfTurn',
              power: 2,
              toughness: 1,
              target: { kind: 'noTarget' },
              scope: 'permanentsYouControl',
              scopeFilter: { subtypes: ['Knight'] },
            },
          ],
        },
      ],
    });
    const result = transpileCardScript(card);
    if (!result.ok) throw new Error(JSON.stringify(result.rejections));
    expect(result.value.lines).toContain('Types:Enchantment Saga');
    expect(result.value.lines).toContain('K:Chapter:3:DBChapter1Effect1,DBChapter1Effect1,DBChapter2Effect1');
    expect(result.value.lines.some((line) => line.startsWith('SVar:DBChapter1Effect1:DB$ Token'))).toBe(true);
    expect(result.value.lines.some((line) => line.startsWith('SVar:DBChapter2Effect1:DB$ PumpAll'))).toBe(
      true,
    );
    expect(result.value.lines).toContain('DeckHas:Ability$Token');
    expect(result.value.tokens).toHaveLength(1);
  });

  it('chains multi-effect chapter abilities via SubAbility$', () => {
    const card = parseCard({
      kind: 'enchantment',
      id: 'tst-drain-saga',
      name: 'Song of Drain',
      rarity: 'uncommon',
      set: { code: 'TST', collectorNumber: 2 },
      manaCost: { generic: 2, B: 1 },
      colors: ['B'],
      subtypes: ['Saga'],
      abilities: [
        {
          kind: 'triggered',
          condition: 'structured',
          event: { kind: 'chapter', chapters: [1] },
          effects: [
            { kind: 'loseLife', amount: 2, players: 'eachOpponent', target: { kind: 'noTarget' } },
            { kind: 'gainLife', amount: 2, target: { kind: 'noTarget' } },
          ],
        },
        {
          kind: 'triggered',
          condition: 'structured',
          event: { kind: 'chapter', chapters: [2] },
          effects: [{ kind: 'drawCards', count: 1, target: { kind: 'noTarget' } }],
        },
      ],
    });
    const result = transpileCardScript(card);
    if (!result.ok) throw new Error(JSON.stringify(result.rejections));
    expect(result.value.lines).toContain('K:Chapter:2:DBChapter1Effect1,DBChapter2Effect1');
    expect(
      result.value.lines.some(
        (line) =>
          line.startsWith('SVar:DBChapter1Effect1:DB$ LoseLife') &&
          line.includes('SubAbility$ DBChapter1Effect2'),
      ),
    ).toBe(true);
    expect(result.value.lines.some((line) => line.startsWith('SVar:DBChapter1Effect2:DB$ GainLife'))).toBe(
      true,
    );
    expect(result.value.lines.some((line) => line.startsWith('SVar:DBChapter2Effect1:DB$ Draw'))).toBe(true);
  });
});
