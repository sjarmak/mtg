import { expect, it } from 'vitest';
import { parseCard } from '@mtg/dsl';
import {
  getObject,
  legalActions,
  pendingDecision,
  reduce,
  scenario,
  spellCardByOid,
  validateAction,
  type GameState,
} from '@mtg/kernel';
import { FOREST, ISLAND, MOUNTAIN, creature, instant, lands } from './cards';

const scout = {
  id: 'tst-journey',
  name: 'Returning Scout',
  kind: 'creature',
  rarity: 'common',
  set: { code: 'TST', collectorNumber: 1 },
  colors: ['G'],
  manaCost: { generic: 2, G: 1 },
  power: 2,
  toughness: 3,
};
const shortcut = { name: 'Take the Shortcut', kind: 'instant', colors: ['U'], manaCost: { U: 1 } };
const card = parseCard({
  ...scout,
  adventure: { ...shortcut, effects: [{ kind: 'drawCards', count: 1, target: { kind: 'noTarget' } }] },
});

function pass(state: GameState): GameState {
  const decision = pendingDecision(state);
  if (decision?.kind !== 'priority') throw new Error('expected priority');
  return reduce(state, { type: 'passPriority', player: decision.player }).state;
}

it.each([0, 1] as const)('tracks the Adventure spell and exile permission for seat %i', (player) => {
  let { state } = scenario({
    active: player,
    hands: player === 0 ? [[card], []] : [[], [card]],
    libraries: [
      [MOUNTAIN, FOREST],
      [MOUNTAIN, FOREST],
    ],
    battlefield: [ISLAND, ...lands(FOREST, 3)].map((land) => ({ card: land, controller: player })),
  });
  const oid = state.players[player].hand[0]!;
  const casts = () =>
    legalActions(state).filter((action) => action.type === 'castSpell' && action.oid === oid);
  expect(casts()).toHaveLength(2);
  const adventure = casts().find((action) => 'adventure' in action);
  if (adventure === undefined) throw new Error('missing Adventure cast');
  state = reduce(state, adventure).state;
  expect(spellCardByOid(state, oid)).toMatchObject({ name: 'Take the Shortcut', kind: 'instant' });
  state = pass(pass(state));
  expect(state.stack).toHaveLength(0);
  expect(state.players[player].hand.map((id) => getObject(state, id).card.name)).toEqual(['Mountain']);
  expect(getObject(state, oid)).toMatchObject({ zone: 'exile', card: { name: 'Returning Scout' } });
  expect(casts()).toHaveLength(1);
  const fromExile = casts()[0]!;
  expect(fromExile).not.toHaveProperty('adventure');
  expect(
    validateAction(pass(state), { type: 'castSpell', player: player === 0 ? 1 : 0, oid, targets: [] }),
  ).toBe('card is not in your hand');
  state = reduce(state, fromExile).state;
  state = pass(pass(state));
  expect(getObject(state, oid)).toMatchObject({ zone: 'battlefield', card: { name: 'Returning Scout' } });
});

it.each(['graveyard', 'exile'] as const)(
  'a noncreature counter sends the spell to %s without permission',
  (destination) => {
    const counter = instant(
      'Journey Interruption',
      [
        {
          kind: 'counterSpell',
          ...(destination === 'exile' ? { destination } : {}),
          spellFilter: { excludeCardTypes: ['creature'] },
        },
      ],
      { U: 1 },
    );
    let { state } = scenario({
      hands: [[card], [counter]],
      battlefield: [
        { card: ISLAND, controller: 0 },
        { card: ISLAND, controller: 1 },
        ...lands(FOREST, 3).map((land) => ({ card: land, controller: 0 as const })),
      ],
    });
    const oid = state.players[0].hand[0]!;
    const counterOid = state.players[1].hand[0]!;
    state = pass(
      reduce(state, { type: 'castSpell', player: 0, oid, adventure: true, targets: [null] }).state,
    );
    const answer = legalActions(state).find(
      (action) => action.type === 'castSpell' && action.oid === counterOid,
    );
    if (answer === undefined) throw new Error('the Adventure must be a noncreature spell');
    state = pass(pass(reduce(state, answer).state));
    expect(getObject(state, oid).zone).toBe(destination);
    expect(state.stack).toHaveLength(0);
    expect(legalActions(state).some((action) => action.type === 'castSpell' && action.oid === oid)).toBe(
      false,
    );
  },
);

it('a spell whose only target is gone goes to the graveyard, not on an Adventure', () => {
  const tapper = parseCard({
    ...scout,
    adventure: { ...shortcut, effects: [{ kind: 'tapPermanent', target: { kind: 'targetCreature' } }] },
  });
  const removal = instant(
    'Clear the Trail',
    [{ kind: 'destroyPermanent', target: { kind: 'targetCreature' } }],
    { U: 1 },
  );
  let { state } = scenario({
    hands: [[tapper], [removal]],
    battlefield: [
      { card: ISLAND, controller: 0 },
      { card: ISLAND, controller: 1 },
      { card: creature('Trail Guard', 2, 3), controller: 1 },
    ],
  });
  const oid = state.players[0].hand[0]!;
  const target = state.battlefield.find((id) => getObject(state, id).card.kind === 'creature')!;
  const targets = [{ kind: 'permanent', oid: target }] as const;
  state = pass(reduce(state, { type: 'castSpell', player: 0, oid, adventure: true, targets }).state);
  state = reduce(state, { type: 'castSpell', player: 1, oid: state.players[1].hand[0]!, targets }).state;
  state = pass(pass(state));
  expect(getObject(state, target).zone).toBe('graveyard');
  state = pass(pass(state));
  expect(getObject(state, oid).zone).toBe('graveyard');
  expect(state.exile).not.toContain(oid);
});

it('retains the Adventure face while choosing and resolving plural targets', () => {
  const tapper = parseCard({
    ...scout,
    adventure: {
      ...shortcut,
      effects: [{ kind: 'tapPermanent', target: { kind: 'targetCreature', count: 2 } }],
    },
  });
  let { state } = scenario({
    hands: [[tapper], []],
    battlefield: [
      { card: ISLAND, controller: 0 },
      { card: creature('First Target', 2, 3), controller: 0 },
      { card: creature('Second Target', 3, 2), controller: 1 },
    ],
  });
  const oid = state.players[0].hand[0]!;
  const begin = legalActions(state).find((action) => action.type === 'beginCastSpell' && action.oid === oid);
  expect(begin).toMatchObject({ adventure: true });
  if (begin === undefined) throw new Error('missing staged Adventure');
  state = reduce(state, begin).state;
  for (let i = 0; i < 2; i++) {
    const decision = pendingDecision(state);
    if (decision?.kind !== 'pluralTargets') throw new Error('expected plural targets');
    const choice = decision.options.find(
      (action) => action.type === 'choosePluralTarget' && action.target !== null,
    );
    if (choice === undefined) throw new Error('missing target');
    state = reduce(state, choice).state;
  }
  expect(spellCardByOid(state, oid)?.kind).toBe('instant');
  state = pass(pass(state));
  expect(getObject(state, oid).zone).toBe('exile');
  expect(
    state.battlefield
      .filter((id) => getObject(state, id).card.kind === 'creature')
      .map((id) => getObject(state, id).tapped),
  ).toEqual([true, true]);
});
