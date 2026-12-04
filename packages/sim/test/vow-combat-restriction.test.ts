import { parseCard } from '@mtg/dsl';
import { scenario } from '@mtg/kernel';
import { DEFAULT_GREEDY_CONFIG, scoreTargets } from '@mtg/sim';
import { expect, it } from 'vitest';
import { creature } from './cards';

it.each([0, 1] as const)('values a Vow relative to the casting seat %i', (caster) => {
  const aura = (kind: 'cantAttackAuraControllerOrPlaneswalkers' | 'cantAttack') =>
    parseCard({
      kind: 'enchantment',
      id: 'test-combat-vow',
      name: 'Test Combat Aura',
      rarity: 'uncommon',
      set: { code: 'TST', collectorNumber: 16 },
      manaCost: { W: 1 },
      colors: ['W'],
      subtypes: ['Aura'],
      aura: { enchant: 'creature', modifications: [{ kind }] },
    });
  const permanent = creature('Test Fighter', 3, 3);
  const { state } = scenario({
    active: caster,
    battlefield: [
      { card: permanent, controller: 0 },
      { card: permanent, controller: 1 },
    ],
  });
  const vow = aura('cantAttackAuraControllerOrPlaneswalkers');
  const unrestrictedDenial = aura('cantAttack');
  const { cast, target, race } = DEFAULT_GREEDY_CONFIG;
  const score = (card: typeof vow, host: (typeof state.battlefield)[number]) =>
    scoreTargets(state, caster, card, [{ kind: 'permanent', oid: host }], cast, target, race);
  const own = state.battlefield[caster]!;
  const other = state.battlefield[1 - caster]!;
  expect(score(vow, own)).toBe(0);
  expect(score(unrestrictedDenial, own)).toBeLessThan(0);
  expect(score(vow, other)).toBeGreaterThan(0);
  expect(score(vow, other)).toBe(score(unrestrictedDenial, other));
});
