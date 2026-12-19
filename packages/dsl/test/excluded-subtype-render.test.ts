import { describe, expect, it } from 'vitest';
import { renderEffectList, type Effect } from '../src/index';

const destroy = (filter: Record<string, unknown>, kind = 'targetCreature') =>
  renderEffectList(
    [{ kind: 'destroyPermanent', target: { kind, filter } }] as unknown as Effect[],
    'Rend Flesh',
  );

describe('an excluded creature subtype on a target slot', () => {
  it('prints Rend Flesh exactly', () => {
    expect(destroy({ excludeSubtypes: ['Spirit'] })).toEqual(['Destroy target non-Spirit creature.']);
  });

  it('keeps the other exclusions and orders them before the subtype', () => {
    expect(destroy({ excludeColors: ['B'] })).toEqual(['Destroy target nonblack creature.']);
    expect(destroy({ excludeColors: ['B'], excludeSubtypes: ['Spirit'] })).toEqual([
      'Destroy target nonblack, non-Spirit creature.',
    ]);
  });

  it('follows the subtype field, not the card', () => {
    expect(destroy({ excludeSubtypes: ['Goblin'] })).toEqual(['Destroy target non-Goblin creature.']);
  });
});
