import { describe, expect, it } from 'vitest';
import { parseCard, renderOracleText } from '@mtg/dsl';
import { countComparisonClause } from '../src/oracle';

const enchantment = (abilities: unknown[]) =>
  parseCard({
    kind: 'enchantment',
    id: 'tst-bond',
    name: 'Test Bond',
    rarity: 'rare',
    set: { code: 'TST', collectorNumber: 1 },
    manaCost: { generic: 3, G: 1 },
    colors: ['G'],
    abilities,
  } as never);

describe('power and toughness bounds on a shared filter', () => {
  it('prints the trigger subject of a power-bounded enters trigger', () => {
    const card = enchantment([
      {
        kind: 'triggered',
        condition: 'structured',
        event: {
          kind: 'enters',
          subject: { controller: 'you', filter: { cardTypes: ['creature'], minPower: 3 } },
        },
        effects: [{ kind: 'drawCards', count: 1, target: { kind: 'noTarget' } }],
      },
    ]);
    expect(renderOracleText(card)).toBe(
      'Whenever a creature you control with power 3 or greater enters, draw a card.',
    );
  });

  it('prints a toughness cap and a power floor together', () => {
    const card = enchantment([
      {
        kind: 'triggered',
        condition: 'structured',
        event: {
          kind: 'enters',
          subject: { controller: 'you', filter: { cardTypes: ['creature'], minPower: 2, maxToughness: 1 } },
        },
        effects: [{ kind: 'drawCards', count: 1, target: { kind: 'noTarget' } }],
      },
    ]);
    expect(renderOracleText(card)).toBe(
      'Whenever a creature you control with power 2 or greater and toughness 1 or less enters, draw a card.',
    );
  });

  it('prints the Ferocious condition and a count of creatures with power 4 or greater', () => {
    const creaturesWithPower4 = {
      kind: 'filteredCount',
      zone: 'battlefield',
      whose: 'you',
      filter: { cardTypes: ['creature'], minPower: 4 },
    } as const;
    expect(
      countComparisonClause({
        kind: 'countComparison',
        count: creaturesWithPower4,
        comparison: 'GE',
        threshold: 1,
      } as never),
    ).toBe('you control a creature with power 4 or greater');
    expect(
      countComparisonClause({
        kind: 'countComparison',
        count: creaturesWithPower4,
        comparison: 'GE',
        threshold: 2,
      } as never),
    ).toBe('you control two or more creatures with power 4 or greater');
  });
});

describe('power bounds on a board sweep scope', () => {
  const sorcery = (scope: string, scopeFilter: unknown) =>
    parseCard({
      kind: 'sorcery',
      id: 'tst-sweep',
      name: 'Test Sweep',
      rarity: 'rare',
      set: { code: 'TST', collectorNumber: 2 },
      manaCost: { generic: 2, R: 1 },
      colors: ['R'],
      effects: [
        {
          kind: 'pumpUntilEndOfTurn',
          power: 1,
          toughness: 1,
          scope,
          scopeFilter,
          target: { kind: 'noTarget' },
        },
      ],
    } as never);

  it('prints the bound after the controller on both sides of the board', () => {
    expect(renderOracleText(sorcery('permanentsYouControl', { cardTypes: ['creature'], maxPower: 2 }))).toBe(
      'Creatures you control with power 2 or less get +1/+1 until end of turn.',
    );
    expect(
      renderOracleText(sorcery('permanentsOpponentsControl', { cardTypes: ['creature'], minPower: 4 })),
    ).toBe('Creatures your opponents control with power 4 or greater get +1/+1 until end of turn.');
  });

  it('keeps a keyword clause beside the bound', () => {
    const text = renderOracleText(
      sorcery('permanentsYouControl', { cardTypes: ['creature'], keywords: ['flying'], maxPower: 2 }),
    );
    expect(text).toContain('with flying');
    expect(text).toContain('with power 2 or less');
  });
});
