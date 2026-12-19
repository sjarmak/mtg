import { describe, expect, it } from 'vitest';
import { ModelAbilitySchema, parseCard, renderOracleText, safeParseCard, type CardInput } from '../src/index';

function harald(name: string, reference: boolean): CardInput {
  return {
    kind: 'creature',
    id: 'tst-harald',
    name,
    rarity: 'rare',
    set: { code: 'TST', collectorNumber: 1 },
    colors: ['G'],
    manaCost: { generic: 2, G: 1 },
    subtypes: ['Elf', 'Warrior'],
    power: 3,
    toughness: 2,
    abilities: [
      {
        kind: 'triggered',
        condition: 'selfEnters',
        ...(reference ? { printedSourceReference: 'cardNameWithoutAlchemyPrefix' } : {}),
        effects: [{ kind: 'gainLife', amount: 2, target: { kind: 'noTarget' } }],
      },
    ],
  } as CardInput;
}

describe('an Alchemy-rebalanced name on its enters trigger', () => {
  it('prints the whole base name in the short modern form', () => {
    expect(renderOracleText(parseCard(harald('A-Harald, King of Skemfar', true)))).toBe(
      'When Harald, King of Skemfar enters, you gain 2 life.',
    );
  });

  it('keeps the prefixed full-name wording without the reference', () => {
    expect(renderOracleText(parseCard(harald('A-Harald, King of Skemfar', false)))).toBe(
      'When A-Harald, King of Skemfar enters the battlefield, you gain 2 life.',
    );
  });

  it.each(['Harald, King of Skemfar', 'A-', 'Harald A-King'])(
    'refuses the reference on the name %s',
    (name) => {
      const result = safeParseCard(harald(name, true));
      expect(result.ok ? [] : result.violations.map((found) => found.path)).toContain(
        'abilities[0].printedSourceReference',
      );
    },
  );

  it('stays out of the generator-facing ability schema', () => {
    expect(
      ModelAbilitySchema.safeParse({
        kind: 'triggered',
        condition: 'selfEnters',
        printedSourceReference: 'cardNameWithoutAlchemyPrefix',
        effects: [{ kind: 'gainLife', amount: 2, target: { kind: 'noTarget' } }],
      }).success,
    ).toBe(false);
  });
});
