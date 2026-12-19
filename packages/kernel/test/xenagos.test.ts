import { describe, expect, it } from 'vitest';
import {
  legalActions,
  lookupObject,
  pendingDecision,
  reduce,
  scenario,
  type Action,
  type ReduceResult,
} from '@mtg/kernel';
import { creature, FOREST, instant, MOUNTAIN, planeswalker } from './cards';
import { apply, oidOf } from './helpers';

const XENAGOS = planeswalker(
  'Xenagos Probe',
  3,
  [
    {
      kind: 'activated',
      cost: { mana: {} },
      loyaltyCost: 1,
      effects: [
        {
          kind: 'addMana',
          produces: ['R', 'G'],
          distribution: 'anyCombinationOfColors',
          amount: { kind: 'countMatching', filter: { cardTypes: ['creature'] } },
        },
      ],
    },
    {
      kind: 'activated',
      cost: { mana: {} },
      loyaltyCost: -6,
      effects: [
        { kind: 'exileTopCardsPutOntoBattlefield', count: 7, filter: { cardTypes: ['creature', 'land'] } },
      ],
    },
  ],
  { generic: 4 },
);

function activate(current: ReduceResult, index: number): ReduceResult {
  const source = oidOf(current.state, XENAGOS.name);
  const action = legalActions(current.state).find(
    (option) => option.type === 'activateAbility' && option.oid === source && option.abilityIndex === index,
  );
  if (action === undefined) throw new Error(`ability ${String(index)} was not offered`);
  return reduce(current.state, action);
}

function resolve(current: ReduceResult): ReduceResult {
  return apply(apply(current, { type: 'passPriority', player: 0 }), { type: 'passPriority', player: 1 });
}

function answerColor(current: ReduceResult, color: 'R' | 'G'): ReduceResult {
  const decision = pendingDecision(current.state);
  if (decision?.kind !== 'manaColor') throw new Error('no mana color is owed');
  expect(decision.colors).toEqual(['R', 'G']);
  return apply(current, { type: 'chooseManaColor', player: 0, color });
}

describe('Xenagos, the Reveler +1', () => {
  it('asks one color per creature you control, and not for the opponent’s creatures or itself', () => {
    const start = scenario({
      battlefield: [
        { card: XENAGOS, controller: 0 },
        { card: creature('Mine A', 1, 1), controller: 0 },
        { card: creature('Mine B', 1, 1), controller: 0 },
        { card: creature('Mine C', 1, 1), controller: 0 },
        { card: creature('Foe A', 1, 1), controller: 1 },
        { card: creature('Foe B', 1, 1), controller: 1 },
      ],
    });
    let current = resolve(activate(start, 0));
    current = answerColor(current, 'R');
    current = answerColor(current, 'G');
    expect(current.state.players[0].pool).toMatchObject({ R: 1, G: 1 });
    current = answerColor(current, 'R');
    expect(pendingDecision(current.state)?.kind).toBe('priority');
    expect(current.state.players[0].pool).toMatchObject({ R: 2, G: 1, W: 0, U: 0, B: 0, C: 0 });
  });

  it('adds nothing and asks nothing with no creatures', () => {
    const start = scenario({ battlefield: [{ card: XENAGOS, controller: 0 }] });
    const done = resolve(activate(start, 0));
    expect(pendingDecision(done.state)?.kind).toBe('priority');
    expect(done.state.players[0].pool).toMatchObject({ R: 0, G: 0 });
  });

  it('counts the creatures as the ability resolves, not as it was activated', () => {
    const start = scenario({
      battlefield: [
        { card: XENAGOS, controller: 0 },
        { card: creature('Lone Mine', 1, 1), controller: 0 },
      ],
    });
    let current = resolve(activate(start, 0));
    current = answerColor(current, 'G');
    expect(pendingDecision(current.state)?.kind).toBe('priority');
    expect(current.state.players[0].pool).toMatchObject({ R: 0, G: 1 });
  });
});

const names = (current: ReduceResult, zone: string) =>
  [...current.state.battlefield]
    .concat(current.state.players[0].library, current.state.players[0].graveyard)
    .filter((oid) => lookupObject(current.state.objects, oid)?.zone === zone)
    .map((oid) => lookupObject(current.state.objects, oid)?.card.name);

function exiledNames(current: ReduceResult): string[] {
  return current.state.exile.map((oid) => lookupObject(current.state.objects, oid)?.card.name ?? '').sort();
}

function offeredNames(current: ReduceResult): string[] {
  const decision = pendingDecision(current.state);
  if (decision?.kind !== 'graveyardChoice') throw new Error('no exile choice is owed');
  return decision.options
    .flatMap((option: Action) =>
      option.type === 'chooseFromGraveyard' && option.chosen !== null
        ? [lookupObject(current.state.objects, option.chosen)?.card.name ?? '']
        : [],
    )
    .sort();
}

function take(current: ReduceResult, name: string): ReduceResult {
  const decision = pendingDecision(current.state);
  const action = decision?.options.find(
    (option: Action) =>
      option.type === 'chooseFromGraveyard' &&
      option.chosen !== null &&
      lookupObject(current.state.objects, option.chosen)?.card.name === name,
  );
  if (action === undefined) throw new Error(`${name} was not offered`);
  return apply(current, action);
}

const decline = (current: ReduceResult) =>
  apply(current, { type: 'chooseFromGraveyard', player: 0, chosen: null });

describe('Xenagos, the Reveler −6', () => {
  const library = [
    creature('Top One', 2, 2),
    instant('Top Spell', [{ kind: 'gainLife', amount: 1, target: { kind: 'noTarget' } }], {}),
    FOREST,
    creature('Top Four', 2, 2),
    instant('Top Five', [{ kind: 'gainLife', amount: 1, target: { kind: 'noTarget' } }], {}),
    creature('Top Six', 2, 2),
    MOUNTAIN,
    creature('Eighth Untouched', 9, 9),
    creature('Ninth Untouched', 9, 9),
  ];

  function start() {
    return scenario({
      battlefield: [{ card: XENAGOS, controller: 0, loyalty: 7 }],
      libraries: [library, []],
    });
  }

  it('exiles exactly the top seven, and offers only the creature and land cards among them', () => {
    const paused = resolve(activate(start(), 1));
    expect(exiledNames(paused)).toEqual(
      ['Forest', 'Mountain', 'Top Five', 'Top Four', 'Top One', 'Top Six', 'Top Spell'].sort(),
    );
    expect(offeredNames(paused)).toEqual(['Forest', 'Mountain', 'Top Four', 'Top One', 'Top Six']);
    expect(paused.state.players[0].library).toHaveLength(2);
  });

  it('puts any number of the offered cards onto the battlefield, one answer at a time, and leaves the rest exiled', () => {
    let current = resolve(activate(start(), 1));
    current = take(current, 'Top One');
    expect(offeredNames(current)).toEqual(['Forest', 'Mountain', 'Top Four', 'Top Six']);
    current = take(current, 'Forest');
    current = take(current, 'Top Six');
    expect(offeredNames(current)).toEqual(['Mountain', 'Top Four']);
    current = decline(current);
    expect(pendingDecision(current.state)?.kind).toBe('priority');
    expect(names(current, 'battlefield')).toEqual(
      expect.arrayContaining(['Top One', 'Forest', 'Top Six', 'Xenagos Probe']),
    );
    expect(names(current, 'battlefield')).not.toContain('Top Four');
    expect(exiledNames(current)).toEqual(['Mountain', 'Top Five', 'Top Four', 'Top Spell']);
  });

  it('may take all of them, which ends the choice by itself', () => {
    let current = resolve(activate(start(), 1));
    for (const name of ['Top One', 'Forest', 'Top Four', 'Top Six', 'Mountain'])
      current = take(current, name);
    expect(pendingDecision(current.state)?.kind).toBe('priority');
    expect(exiledNames(current)).toEqual(['Top Five', 'Top Spell']);
  });

  it('may take none', () => {
    const current = decline(resolve(activate(start(), 1)));
    expect(pendingDecision(current.state)?.kind).toBe('priority');
    expect(names(current, 'battlefield')).toEqual(['Xenagos Probe']);
    expect(exiledNames(current)).toHaveLength(7);
  });

  it('asks nothing when no exiled card is a creature or land, and exiles only what the library has', () => {
    const spell = instant('Dud', [{ kind: 'gainLife', amount: 1, target: { kind: 'noTarget' } }], {});
    const dry = scenario({
      battlefield: [{ card: XENAGOS, controller: 0, loyalty: 7 }],
      libraries: [[spell, spell, spell], []],
    });
    const done = resolve(activate(dry, 1));
    expect(pendingDecision(done.state)?.kind).toBe('priority');
    expect(done.state.players[0].library).toHaveLength(0);
    expect(exiledNames(done)).toEqual(['Dud', 'Dud', 'Dud']);
  });
});
