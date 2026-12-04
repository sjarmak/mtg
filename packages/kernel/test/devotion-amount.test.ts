import { expect, it } from 'vitest';
import { onlyObject, scenario } from '@mtg/kernel';
import { devotionAmount } from '../src/amount-evaluation';
import { creature, SWAMP } from './cards';
import { controlledBy, copies, recolor, withContinuous } from './continuous-helpers';
import { oidOf } from './helpers';

it('counts mana symbols on your current permanents, including hybrid and copied costs', () => {
  const sigil = creature('Sigil Bearer', 1, 1, { cost: { generic: 4, W: 2, hybrid: { 'W/U': 1 } } });
  const shade = creature('Unmarked Shade', 1, 1, { cost: { B: 1 } });
  const state = scenario({
    battlefield: [
      { card: shade, controller: 0 },
      { card: SWAMP, controller: 0 },
      { card: sigil, controller: 1 },
    ],
    hands: [[sigil], []],
  }).state;
  const original = oidOf(state, sigil.name);
  const copy = oidOf(state, shade.name);
  expect([devotionAmount(state, 0, 'W'), devotionAmount(state, 1, 'W')]).toEqual([0, 3]);

  const changed = withContinuous(state, [
    copies(onlyObject(copy), original),
    recolor(onlyObject(copy), ['B']),
    controlledBy(onlyObject(original), 0),
  ]);
  expect([devotionAmount(changed, 0, 'W'), devotionAmount(changed, 1, 'W')]).toEqual([6, 0]);
  expect(devotionAmount(changed, 0, 'U')).toBe(2);
  expect(devotionAmount(changed, 0, 'B')).toBe(0);
});
