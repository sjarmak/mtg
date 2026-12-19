import { describe, expect, it } from 'vitest';
import type { Card } from '@mtg/dsl';
import type { Action, GameState, ObjectId } from '@mtg/kernel';
import { legalActions, lookupObject, objectFilter, reduce, scenario } from '@mtg/kernel';
import { artifact, creature, FOREST, sorcery } from './cards';
import { multipleTargetCandidates } from '../src/target-choices';
import { handOidOf } from './helpers';
import { retype, withContinuous } from './continuous-helpers';

const FILTERS = {
  noncreatureLand: { cardTypes: ['land'], excludeCardTypes: ['creature'] },
  land: { cardTypes: ['land'] },
  none: undefined,
} as const;

function spellWith(filter: (typeof FILTERS)[keyof typeof FILTERS]): Card {
  return sorcery(
    'Tend Your Land',
    [
      {
        kind: 'returnToHand',
        target: { kind: 'targetPermanentYouControl', ...(filter === undefined ? {} : { filter }) },
      } as never,
    ],
    { G: 1 },
  );
}

function board(spell: Card, active: 0 | 1): GameState {
  const state = scenario({
    active,
    battlefield: [
      { card: FOREST, controller: active },
      { card: { ...FOREST, id: 'tst-my-second-forest' }, controller: active },
      { card: { ...FOREST, id: 'tst-their-forest' }, controller: (1 - active) as 0 | 1 },
      { card: artifact('My Rock'), controller: active },
      { card: artifact('Their Rock'), controller: (1 - active) as 0 | 1 },
      { card: creature('My Bear', 2, 2), controller: active },
    ],
    hands: active === 0 ? [[spell], []] : [[], [spell]],
  }).state;
  return state;
}

function targetNames(state: GameState, player: 0 | 1, spell: Card): readonly string[] {
  const oid = handOidOf(state, player, spell.name);
  return legalActions(state)
    .filter((action): action is Extract<Action, { type: 'castSpell' }> => {
      return action.type === 'castSpell' && action.oid === oid;
    })
    .flatMap((action) => action.targets)
    .map((target) => {
      if (target?.kind !== 'permanent') return '?';
      const object = lookupObject(state.objects, target.oid);
      return `${object?.card.name}:${String(object?.controller)}`;
    })
    .sort();
}

describe('targetPermanentYouControl enumeration', () => {
  it.each([0, 1] as const)('seat %i may aim only at its own permanents the filter admits', (seat) => {
    const me = String(seat);
    const them = String(1 - seat);
    const names = (filter: (typeof FILTERS)[keyof typeof FILTERS]) => {
      const spell = spellWith(filter);
      return targetNames(board(spell, seat), seat, spell);
    };
    expect(names(FILTERS.land)).toEqual([`Forest:${me}`, `Forest:${me}`]);
    expect(names(FILTERS.none)).toEqual(
      [`Forest:${me}`, `Forest:${me}`, `My Bear:${me}`, `My Rock:${me}`].sort(),
    );
    expect(names(FILTERS.noncreatureLand)).toEqual([`Forest:${me}`, `Forest:${me}`]);
    expect(names(FILTERS.none).some((name) => name.endsWith(`:${them}`))).toBe(false);
  });

  it('excludes a land that is currently a creature and re-reads control on resolution', () => {
    const spell = spellWith(FILTERS.noncreatureLand);
    const start = board(spell, 0);
    const forests = start.battlefield.filter(
      (oid) => lookupObject(start.objects, oid)?.card.name === 'Forest',
    );
    const mineOids = forests.filter((oid) => lookupObject(start.objects, oid)?.controller === 0);
    const animated = withContinuous(start, [
      retype(objectFilter({ oids: [mineOids[0] as ObjectId] }), { addTypes: ['creature'] }),
    ]);
    expect(targetNames(animated, 0, spell)).toEqual(['Forest:0']);
    const oid = handOidOf(animated, 0, spell.name);
    const cast = legalActions(animated).find((action) => action.type === 'castSpell' && action.oid === oid);
    expect(cast).toBeDefined();
    const chosen = (cast as Extract<Action, { type: 'castSpell' }>).targets[0];
    expect(chosen?.kind === 'permanent' && chosen.oid === mineOids[1]).toBe(true);
    expect(reduce(animated, cast as Action).state.stack).toHaveLength(1);
  });

  it.each([0, 1] as const)('seat %i up-to-one slot draws the same own, filtered candidates', (seat) => {
    const spell = spellWith(FILTERS.noncreatureLand);
    const state = board(spell, seat);
    const effect = {
      kind: 'returnToHand',
      target: { kind: 'targetPermanentYouControl', filter: FILTERS.noncreatureLand, count: 1 },
    } as never;
    const candidates = multipleTargetCandidates(state, effect, seat);
    const names = candidates.map((target) => {
      const object = target.kind === 'permanent' ? lookupObject(state.objects, target.oid) : undefined;
      return `${object?.card.name}:${String(object?.controller)}`;
    });
    expect(names).toEqual([`Forest:${String(seat)}`, `Forest:${String(seat)}`]);
  });
});
