import { describe, expect, it } from 'vitest';
import { parseCard } from '@mtg/dsl';
import { effectiveManaCost, scenario } from '@mtg/kernel';

const BASE = { rarity: 'common', set: { code: 'TST', collectorNumber: 1 } };

const REDUCER = parseCard({
  ...BASE,
  kind: 'creature',
  id: 'colored-reducer',
  name: 'Colored Reducer',
  power: 2,
  toughness: 2,
  colors: ['B', 'R'],
  subtypes: ['Minotaur'],
  manaCost: { generic: 2, B: 1, R: 1 },
  costReduction: { cardType: null, subtype: 'Minotaur', amount: 2, reducesColored: ['B', 'R'] },
});

let serial = 0;
function spell(subtypes: string[], cost: Record<string, number>) {
  serial += 1;
  const card = parseCard({
    ...BASE,
    kind: 'creature',
    id: `colored-spell-${String(serial)}`,
    name: 'Spell',
    power: 1,
    toughness: 1,
    colors: (['W', 'U', 'B', 'R', 'G'] as const).filter((color) => (cost[color] ?? 0) > 0),
    subtypes,
    manaCost: cost,
  });
  if (card.kind !== 'creature') throw new Error('fixture');
  return card;
}

function costFor(player: 0 | 1, card: ReturnType<typeof spell>) {
  const { state } = scenario({ battlefield: [{ card: REDUCER, controller: 0 }] });
  const c = effectiveManaCost(state, player, card);
  return [c.generic, c.B, c.R];
}

describe('a colored-only cost reduction (CR 601.2f)', () => {
  it('takes one of each named color and leaves generic mana', () => {
    expect(costFor(0, spell(['Minotaur'], { generic: 2, B: 1, R: 1 }))).toEqual([2, 0, 0]);
  });

  it('does not reach into generic mana when the cost has no colored symbol of that color', () => {
    expect(costFor(0, spell(['Minotaur'], { generic: 3 }))).toEqual([3, 0, 0]);
    expect(costFor(0, spell(['Minotaur'], { generic: 2, R: 1 }))).toEqual([2, 0, 0]);
  });

  it('removes only one symbol of a color per reduction', () => {
    expect(costFor(0, spell(['Minotaur'], { R: 2 }))).toEqual([0, 0, 1]);
  });

  it('ignores non-Minotaur spells and the opponent', () => {
    expect(costFor(0, spell(['Bear'], { generic: 2, R: 1 }))).toEqual([2, 0, 1]);
    expect(costFor(1, spell(['Minotaur'], { generic: 2, R: 1 }))).toEqual([2, 0, 1]);
  });
});
