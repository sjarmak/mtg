import { describe, expect, it } from 'vitest';
import { parseCard, renderOracleText } from '@mtg/dsl';
import { derivedCharacteristics, scenario } from '@mtg/kernel';
import { creature } from './cards';
import { withCounters } from './continuous-helpers';
import { oidOf } from './helpers';

const rallyingBanner = () =>
  parseCard({
    kind: 'enchantment',
    id: 'tst-rallying-banner',
    name: 'Rallying Banner',
    rarity: 'rare',
    set: { code: 'TST', collectorNumber: 1 },
    manaCost: { generic: 1, W: 1 },
    colors: ['W'],
    abilities: [
      {
        kind: 'triggered',
        condition: 'beginningOfYourEndStep',
        interveningIf: { kind: 'controllerPermanentLeftThisTurn' },
        printedAbilityWord: 'Revolt',
        printedSourceReference: 'thisEnchantment',
        effects: [{ kind: 'putCounters', counter: 'unity', count: 1, target: { kind: 'selfPermanent' } }],
      },
      {
        kind: 'static',
        scope: 'creaturesYouControl',
        subtype: null,
        modification: {
          kind: 'statBonusPer',
          power: 1,
          toughness: 1,
          each: { kind: 'sourceCounters', counter: 'unity', sourceNoun: 'enchantment' },
        },
      },
    ],
  } as never);

function stats(unity: number): { mine: number; theirs: number } {
  const base = scenario({
    battlefield: [
      { card: rallyingBanner(), controller: 0 },
      { card: creature('Banner Ally', 2, 2), controller: 0 },
      { card: creature('Banner Rival', 2, 2), controller: 1 },
    ],
  }).state;
  const state = unity === 0 ? base : withCounters(base, oidOf(base, 'Rallying Banner'), 'unity', unity);
  const derived = derivedCharacteristics(state);
  return {
    mine: derived.get(oidOf(state, 'Banner Ally'))!.power!,
    theirs: derived.get(oidOf(state, 'Banner Rival'))!.power!,
  };
}

describe('"Creatures you control get +1/+1 for each unity counter on this enchantment." (CR 613.4c)', () => {
  it('renders the Oracle lines', () => {
    expect(renderOracleText(rallyingBanner())).toBe(
      'Revolt — At the beginning of your end step, if a permanent left the battlefield under your control this turn, put a unity counter on this enchantment.\nCreatures you control get +1/+1 for each unity counter on this enchantment.',
    );
  });

  it.each([
    [0, 2],
    [1, 3],
    [3, 5],
  ])('with %i unity counters your creature has power %i and theirs stays 2', (unity, power) => {
    expect(stats(unity)).toEqual({ mine: power, theirs: 2 });
  });
});
