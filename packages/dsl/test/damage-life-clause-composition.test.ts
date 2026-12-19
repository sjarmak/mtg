import { describe, expect, it } from 'vitest';
import { parseCard, renderOracleText, safeParseCard } from '../src';

const TARGETS = [
  ['anyTarget', 'any target'],
  ['targetCreature', 'target creature'],
  ['targetPlayerOrPlaneswalker', 'target player or planeswalker'],
] as const;

function input(damage = 3, life = 3, target = 'anyTarget', kind = 'instant') {
  return {
    kind,
    id: 'clause-probe',
    name: 'Clause Probe',
    rarity: 'common',
    set: { code: 'TST', collectorNumber: 1 },
    manaCost: { W: 1, R: 1 },
    colors: ['W', 'R'],
    effects: [
      { kind: 'dealDamage', amount: damage, target: { kind: target } },
      { kind: 'gainLife', amount: life, target: { kind: 'noTarget' } },
    ],
  };
}

describe('explicit damage and life clause composition', () => {
  it('retains separate sentences unless the spell explicitly joins them', () => {
    expect(renderOracleText(parseCard(input()))).toBe(
      'Clause Probe deals 3 damage to any target. You gain 3 life.',
    );
    expect(renderOracleText(parseCard({ ...input(), printedEffectAndJoins: [1] }))).toBe(
      'Clause Probe deals 3 damage to any target and you gain 3 life.',
    );
  });

  it('preserves quantities, target domain and spell kind over the complete bounded product', () => {
    for (const kind of ['instant', 'sorcery'])
      for (const [target, noun] of TARGETS)
        for (let damage = 1; damage <= 10; damage++)
          for (let life = 1; life <= 10; life++) {
            const base = input(damage, life, target, kind);
            const separate = parseCard(base);
            const joined = parseCard({ ...base, printedEffectAndJoins: [1] });
            expect(joined.effects).toEqual(separate.effects);
            expect(renderOracleText(joined)).toBe(
              `Clause Probe deals ${damage} damage to ${noun} and you gain ${life} life.`,
            );
            expect(renderOracleText(separate)).toBe(
              `Clause Probe deals ${damage} damage to ${noun}. You gain ${life} life.`,
            );
            expect(parseCard(JSON.parse(JSON.stringify(joined)))).toEqual(joined);
          }
  });

  it('does not join a following instruction or a neighboring printed paragraph', () => {
    const card = parseCard({
      ...input(),
      effects: [...input().effects, { kind: 'drawCards', count: 1, target: { kind: 'noTarget' } }],
      printedEffectAndJoins: [1],
      printedEffectParagraphBreaks: [2],
    });
    expect(renderOracleText(card)).toBe(
      'Clause Probe deals 3 damage to any target and you gain 3 life.\nDraw a card.',
    );
  });

  it('refuses mismatched cached Oracle text without erasing the conjunction', () => {
    const oracleText = 'Clause Probe deals 3 damage to any target and you gain 3 life.';
    expect(safeParseCard({ ...input(), oracleText }).ok).toBe(false);
    expect(safeParseCard({ ...input(), oracleText, printedEffectAndJoins: [1] }).ok).toBe(true);
    for (const oracle of [
      oracleText.replace(' and you', '. You'),
      `${oracleText} Draw a card.`,
      oracleText.replace('3 damage', '4 damage'),
      oracleText.replace('3 life', '4 life'),
      oracleText.replace('any target', 'target creature'),
    ])
      expect(safeParseCard({ ...input(), oracleText: oracle, printedEffectAndJoins: [1] }).ok).toBe(false);
  });

  it.each([[0], [2], [-1], [1, 1], [1.5]])('refuses invalid joins %j', (...joins) => {
    expect(safeParseCard({ ...input(), printedEffectAndJoins: joins }).ok).toBe(false);
  });

  it('refuses a join that also starts a paragraph', () => {
    expect(
      safeParseCard({
        ...input(),
        printedEffectAndJoins: [1],
        printedEffectParagraphBreaks: [1],
      }).ok,
    ).toBe(false);
  });
});
