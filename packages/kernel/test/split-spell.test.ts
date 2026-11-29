import { expect, it } from 'vitest';
import { cardManaValue, parseCard } from '@mtg/dsl';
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
import { projectDecision } from '../src/backend-projection';
import { FOREST, ISLAND, instant } from './cards';

function pass(state: GameState): GameState {
  const decision = pendingDecision(state);
  if (decision?.kind !== 'priority') throw new Error('expected priority');
  return reduce(state, { type: 'passPriority', player: decision.player }).state;
}

it.each([false, true])('casts the named half with its own cost and handles Aftermath = %s', (aftermath) => {
  const card = parseCard({
    id: 'tst-split',
    name: 'Take the Shortcut // Returning Scout',
    kind: 'instant',
    rarity: 'common',
    set: { code: 'TST', collectorNumber: 1 },
    colors: ['U', 'G'],
    manaCost: { U: 1, G: 1 },
    splitSpell: {
      ...(aftermath ? { aftermath: true } : {}),
      faces: [
        {
          name: 'Take the Shortcut',
          kind: 'instant',
          colors: ['U'],
          manaCost: { U: 1 },
          effects: [{ kind: 'drawCards', count: 1, target: { kind: 'noTarget' } }],
        },
        {
          name: 'Returning Scout',
          kind: 'sorcery',
          colors: ['G'],
          manaCost: { G: 1 },
          effects: [{ kind: 'gainLife', amount: 3, target: { kind: 'noTarget' } }],
        },
      ],
    },
  });
  const counter = instant('Journey Interruption', [{ kind: 'counterSpell' }], { U: 1 });
  let { state } = scenario({
    hands: [[card], [counter]],
    libraries: [[FOREST], [ISLAND]],
    battlefield: [
      { card: ISLAND, controller: 0 },
      { card: FOREST, controller: 0 },
      { card: ISLAND, controller: 1 },
    ],
  });
  const [oid] = state.players[0].hand;
  const [answer] = state.players[1].hand;
  const casts = () =>
    legalActions(state).filter((action) => action.type === 'castSpell' && action.oid === oid);
  expect(
    casts()
      .map((action) => Reflect.get(action, 'splitFace'))
      .sort(),
  ).toEqual(aftermath ? [0] : [0, 1]);
  const labels = projectDecision(state, pendingDecision(state)!).options.map((option) => option.text);
  expect(labels.filter((label) => label.startsWith('Cast '))).toEqual(
    aftermath ? ['Cast Take the Shortcut'] : ['Cast Take the Shortcut', 'Cast Returning Scout'],
  );
  if (aftermath) {
    const hostileCast = { type: 'castSpell', player: 0, oid: oid!, splitFace: 1, targets: [null] } as const;
    expect(validateAction(state, hostileCast)).toMatch(/cannot be cast from this zone/);
  }
  state = reduce(
    state,
    casts().find((action) => Reflect.get(action, 'splitFace') === 0)!,
  ).state;
  expect(spellCardByOid(state, oid!)).toMatchObject({ name: 'Take the Shortcut', kind: 'instant' });
  expect(cardManaValue(spellCardByOid(state, oid!)!)).toBe(1);
  state = pass(pass(state));
  expect(state.players[0].hand).toHaveLength(1);
  expect(getObject(state, oid!)).toMatchObject({ zone: 'graveyard', card: { name: card.name } });
  expect(casts().map((action) => Reflect.get(action, 'splitFace'))).toEqual(aftermath ? [1] : []);
  if (!aftermath) return;
  state = pass(reduce(state, casts()[0]!).state);
  expect(spellCardByOid(state, oid!)).toMatchObject({ name: 'Returning Scout', kind: 'sorcery' });
  const response = legalActions(state).find((action) => action.type === 'castSpell' && action.oid === answer);
  expect(response).toBeDefined();
  state = pass(pass(reduce(state, response!).state));
  expect(getObject(state, oid!)).toMatchObject({ zone: 'exile', card: { name: card.name } });
  expect(state.players[0].life).toBe(20);
});
