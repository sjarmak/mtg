import { describe, expect, it } from 'vitest';
import { parseCard, type Card, type CardInput } from '@mtg/dsl';
import { legalActions, playerOf, scenario, validateAction } from '@mtg/kernel';
import { creature, lands, PLAINS, planeswalker } from './cards';

const BLAST = parseCard({
  kind: 'sorcery',
  id: 'legendary-sorcery-kernel',
  name: 'Ruinous Probe',
  rarity: 'mythic',
  set: { code: 'TST', collectorNumber: 1 },
  manaCost: { generic: 1, W: 1 },
  colors: ['W'],
  supertypes: ['legendary'],
  castingRestriction: { kind: 'onlyIfControlsLegendaryCreatureOrPlaneswalker' },
  effects: [
    {
      kind: 'destroyPermanent',
      scope: 'allPermanents',
      scopeFilter: { cardTypes: ['creature'] },
      target: { kind: 'noTarget' },
    },
  ],
} as unknown as CardInput);

function castable(battlefield: readonly { card: Card; controller: 0 | 1 }[]): boolean {
  const state = scenario({
    battlefield: [...lands(PLAINS, 2).map((card) => ({ card, controller: 0 as const })), ...battlefield],
    hands: [[BLAST], []],
  }).state;
  const oid = playerOf(state, 0).hand[0] ?? '';
  return legalActions(state).some(
    (a) => a.type === 'castSpell' && a.oid === oid && validateAction(state, a) === null,
  );
}

describe('Cast this spell only if you control a legendary creature or planeswalker', () => {
  const legend = parseCard({
    kind: 'creature',
    id: 'legend-probe',
    name: 'Legend',
    rarity: 'rare',
    set: { code: 'TST', collectorNumber: 2 },
    manaCost: { generic: 1 },
    colors: [],
    supertypes: ['legendary'],
    power: 2,
    toughness: 2,
  } as unknown as CardInput);
  it('cannot be cast with no legendary permanent', () => {
    expect(castable([])).toBe(false);
  });
  it('cannot be cast with only a nonlegendary creature', () => {
    expect(castable([{ card: creature('Plain Bear', 2, 2), controller: 0 }])).toBe(false);
  });
  it('cannot be cast when only the opponent controls a legendary creature', () => {
    expect(castable([{ card: legend, controller: 1 }])).toBe(false);
  });
  it('can be cast when you control a legendary planeswalker', () => {
    expect(castable([{ card: planeswalker('Legend Walker', 3, []), controller: 0 }])).toBe(true);
  });
  it('can be cast when you control a legendary creature', () => {
    expect(castable([{ card: legend, controller: 0 }])).toBe(true);
  });
});
