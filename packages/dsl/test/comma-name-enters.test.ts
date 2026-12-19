import { describe, expect, it } from 'vitest';
import { parseCard, renderOracleText, type CardInput } from '../src/index';

function casey(reference: 'cardNameBeforeComma' | 'cardNameBeforeCommaEnters' | undefined): CardInput {
  return {
    kind: 'creature',
    id: 'tst-casey',
    name: 'Casey Jones, Jury-Rig Justiciar',
    rarity: 'rare',
    set: { code: 'TST', collectorNumber: 1 },
    colors: ['W'],
    manaCost: { generic: 2, W: 1 },
    subtypes: ['Human'],
    power: 2,
    toughness: 2,
    abilities: [
      {
        kind: 'triggered',
        condition: 'selfEnters',
        ...(reference === undefined ? {} : { printedSourceReference: reference }),
        effects: [{ kind: 'gainLife', amount: 2, target: { kind: 'noTarget' } }],
      },
    ],
  } as CardInput;
}

describe('a comma-named source on its enters trigger', () => {
  it('prints the modern short entry wording with the name before the comma', () => {
    expect(renderOracleText(parseCard(casey('cardNameBeforeCommaEnters')))).toBe(
      'When Casey Jones enters, you gain 2 life.',
    );
  });

  it('keeps the enters-the-battlefield wording for the plain name reference', () => {
    expect(renderOracleText(parseCard(casey('cardNameBeforeComma')))).toBe(
      'When Casey Jones enters the battlefield, you gain 2 life.',
    );
  });

  it('keeps the full-name wording without any reference', () => {
    expect(renderOracleText(parseCard(casey(undefined)))).toBe(
      'When Casey Jones, Jury-Rig Justiciar enters the battlefield, you gain 2 life.',
    );
  });
});
