import { describe, expect, it } from 'vitest';
import { parseCard, renderOracleText } from '../src';

const lord = (abilities: object[], extra: object = {}) =>
  parseCard({
    kind: 'creature',
    id: 'tst-lord',
    name: 'Probe Lord',
    rarity: 'rare',
    set: { code: 'TST', collectorNumber: 1 },
    colors: ['G'],
    manaCost: { G: 1 },
    power: 2,
    toughness: 2,
    subtypes: ['Dinosaur'],
    keywords: [],
    abilities,
    ...extra,
  });
const others = (modification: object, extra: object = {}) => ({
  kind: 'static',
  scope: 'otherCreaturesYouControl',
  modification,
  ...extra,
});
const bonus = { kind: 'statBonus', power: 1, toughness: 1 };
const grant = (keyword: string) => ({ kind: 'grantKeyword', keyword });

describe('explicitly grouped adjacent statics', () => {
  it('joins the stat bonus and two keyword grants', () => {
    expect(
      renderOracleText(
        lord([
          others(bonus, { printedStaticRunLength: 3 }),
          others(grant('trample')),
          others(grant('haste')),
        ]),
      ),
    ).toBe('Other creatures you control get +1/+1 and have trample and haste.');
  });

  it('does not absorb an independent grant after the marked run', () => {
    expect(
      renderOracleText(
        lord([
          others(bonus, { printedStaticRunLength: 2 }),
          others(grant('trample')),
          others(grant('haste')),
        ]),
      ),
    ).toBe(
      'Other creatures you control get +1/+1 and have trample.\nOther creatures you control have haste.',
    );
  });

  it('keeps independently printed statics separate even when they share a subject', () => {
    const oracleText = 'Other creatures you control get +1/+1.\nOther creatures you control have haste.';
    expect(renderOracleText(lord([others(bonus), others(grant('haste'))], { oracleText }))).toBe(oracleText);
  });

  it('keeps separate lines when the subjects differ', () => {
    expect(
      renderOracleText(
        lord([
          others(bonus, { printedStaticRunLength: 2 }),
          others(grant('trample'), { subtype: 'Dinosaur' }),
        ]),
      ),
    ).toBe('Other creatures you control get +1/+1.\nOther Dinosaur creatures you control have trample.');
  });

  it('keeps separate lines without a leading stat bonus or for a conditioned run', () => {
    expect(renderOracleText(lord([others(grant('trample')), others(grant('haste'))]))).toBe(
      'Other creatures you control have trample.\nOther creatures you control have haste.',
    );
    const condition = { kind: 'controllerTopLibraryHasColor', color: 'G' };
    expect(
      renderOracleText(
        lord([
          others(bonus, { enabledWhile: condition, printedStaticRunLength: 2 }),
          others(grant('trample'), { enabledWhile: condition }),
        ]),
      ),
    ).not.toContain(' and have ');
  });
});
