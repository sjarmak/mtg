import { expect, it } from 'vitest';
import { parseCard } from '@mtg/dsl';
import {
  beginTrace,
  characteristicsOf,
  getObject,
  legalActions,
  moveObject,
  pendingDecision,
  reduce,
  scenario,
  validateAction,
} from '@mtg/kernel';
import { FOREST } from './cards';

const land = { kind: 'land', colors: [], producesMana: ['U'] };
const trail = {
  id: 'tst-ledge',
  name: 'Forked Trail',
  kind: 'land',
  rarity: 'uncommon',
  set: { code: 'TST', collectorNumber: 7 },
  producesMana: ['G'],
};
const pathway = () =>
  parseCard({
    ...trail,
    modalLand: { ...land, name: 'Hidden Crossing', entryReplacement: { kind: 'entersTapped' } },
  });

it.each([0, 1] as const)('offers both land faces and uses one land play at seat %i', (player) => {
  const deck = [pathway(), FOREST];
  let { state } = scenario({ active: player, hands: player === 0 ? [deck, []] : [[], deck] });
  const [oid, anotherLand] = state.players[player].hand;
  const choices = legalActions(state).filter((action) => action.type === 'playLand' && action.oid === oid);
  expect(choices).toHaveLength(2);
  const back = choices.find((action) => 'modalLand' in action);
  const front = choices.find((action) => !('modalLand' in action));
  if (front?.type !== 'playLand' || back?.type !== 'playLand')
    throw new Error('expected both modal land plays');
  const ordinary = reduce(state, front).state;
  expect(characteristicsOf(ordinary, front.oid)?.name).toBe('Forked Trail');
  expect(getObject(ordinary, front.oid).tapped).toBe(false);
  state = reduce(state, back).state;
  expect(getObject(state, back.oid)).toMatchObject({ card: { name: 'Forked Trail' }, tapped: true });
  expect(characteristicsOf(state, back.oid)?.name).toBe('Hidden Crossing');
  expect(state.stack).toHaveLength(0);
  expect(legalActions(state).some((action) => action.type === 'playLand' && action.oid === anotherLand)).toBe(
    false,
  );
  expect(validateAction(state, back)).not.toBeNull();
  const returned = moveObject(beginTrace(state), back.oid, 'hand').state;
  expect(characteristicsOf(returned, back.oid)?.name).toBe('Forked Trail');
});

it('offers a creature front as a spell and its land back as a land play', () => {
  const card = parseCard({
    id: 'tst-ledge',
    name: 'Ledge Survey',
    kind: 'creature',
    rarity: 'common',
    set: { code: 'TST', collectorNumber: 7 },
    colors: ['G'],
    manaCost: { G: 1 },
    power: 2,
    toughness: 3,
    modalLand: { ...land, name: 'Quiet Ledge' },
  });
  const { state } = scenario({ hands: [[card], []], battlefield: [{ card: FOREST, controller: 0 }] });
  const oid = state.players[0].hand[0];
  const actions = legalActions(state).filter((action) => 'oid' in action && action.oid === oid);
  expect(actions).toEqual(
    expect.arrayContaining([
      expect.objectContaining({ type: 'playLand', modalLand: true }),
      expect.objectContaining({ type: 'castSpell' }),
    ]),
  );
});

it('retains the chosen land face across the before-entry payment decision', () => {
  const card = parseCard({
    ...trail,
    modalLand: {
      ...land,
      name: 'Hidden Crossing',
      entryReplacement: { kind: 'payLifeOrEntersTapped', life: 3 },
    },
  });
  const { state } = scenario({ hands: [[card], []] });
  const oid = state.players[0].hand[0]!;
  const play = legalActions(state).find((action) => action.type === 'playLand' && 'modalLand' in action);
  if (play === undefined) throw new Error('expected the modal land play');
  const choosing = reduce(state, play).state;
  expect(pendingDecision(choosing)).toMatchObject({ kind: 'entryPayLife', player: 0, life: 3 });
  expect(getObject(choosing, oid).zone).toBe('hand');
  expect(characteristicsOf(choosing, oid)?.name).toBe('Forked Trail');
  const paid = reduce(choosing, { type: 'chooseEntryPayLife', player: 0, oid, life: 3, pay: true }).state;
  expect(paid.players[0].life).toBe(17);
  expect(getObject(paid, oid)).toMatchObject({ zone: 'battlefield', tapped: false });
  expect(characteristicsOf(paid, oid)?.name).toBe('Hidden Crossing');
});
