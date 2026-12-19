import { describe, expect, it } from 'vitest';
import type { CardInput, Effect } from '../src/index';
import { renderOracleText, validateCard } from '../src/index';
import { parseCard } from '../src/parse';

const LAND_YOU_CONTROL = {
  kind: 'targetPermanentYouControl',
  filter: { cardTypes: ['land'], excludeCardTypes: ['creature'] },
};

function sorceryInput(effects: readonly Effect[]): CardInput {
  return {
    kind: 'sorcery',
    id: 'tst-you-control-probe',
    name: 'You Control Probe',
    rarity: 'common',
    set: { code: 'TST', collectorNumber: 11 },
    manaCost: { G: 1 },
    colors: ['G'],
    subtypes: [],
    supertypes: [],
    keywords: [],
    abilities: [],
    effects: [...effects],
  } as CardInput;
}

const bounce = (target: unknown) => ({ kind: 'returnToHand', target }) as Effect;
const counters = (target: unknown) =>
  ({ kind: 'putCounters', counter: 'plusOnePlusOne', count: 3, target }) as Effect;

describe('targetPermanentYouControl', () => {
  it('prints one noncreature land you control on a bounce', () => {
    expect(renderOracleText(parseCard(sorceryInput([bounce(LAND_YOU_CONTROL)])))).toBe(
      "Return target noncreature land you control to its owner's hand.",
    );
  });

  it('prints a bare permanent and a plain land without the noncreature word', () => {
    expect(renderOracleText(parseCard(sorceryInput([bounce({ kind: 'targetPermanentYouControl' })])))).toBe(
      "Return target permanent you control to its owner's hand.",
    );
    expect(
      renderOracleText(
        parseCard(
          sorceryInput([bounce({ kind: 'targetPermanentYouControl', filter: { cardTypes: ['land'] } })]),
        ),
      ),
    ).toBe("Return target land you control to its owner's hand.");
  });

  it('validates on a bounce and refuses effects that do not name it', () => {
    expect(validateCard(sorceryInput([bounce(LAND_YOU_CONTROL)]))).toEqual([]);
    expect(validateCard(sorceryInput([counters(LAND_YOU_CONTROL)]))).not.toEqual([]);
    const refused = validateCard(
      sorceryInput([{ kind: 'destroyPermanent', target: LAND_YOU_CONTROL } as Effect]),
    );
    expect(refused).not.toEqual([]);
  });
});
