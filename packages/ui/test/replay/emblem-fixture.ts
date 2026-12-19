/**
 * Explicit UI boundary data, not proof of an engine-generated emblem trigger.
 * The live engine predates emblem triggers; replace a recorded ability's source
 * identity to exercise the non-card contract without fabricating a DSL card.
 */
import { exampleCard, parseCard } from '@mtg/dsl';
import { legalActions, reduce, scenario, type GameState } from '@mtg/kernel';
import { gameRecordOf, snapshotOf, stepRecord } from '../../tools/record-replay';

export const EMBLEM = {
  id: 'em-ui',
  controller: 0 as const,
  spec: {
    name: 'Trial Emblem of the Distant Watch',
    grantsManaAbility: {
      filter: { cardTypes: ['land'] as ['land'], subtypes: ['Island'] as [string] },
      produces: ['U'] as ['U'],
      amount: 1,
    },
  },
};

export function withEmblemSource(state: GameState, top = true): GameState {
  const entry = state.stack.find((candidate) => candidate.ability !== null);
  if (entry === undefined) throw new Error('UI emblem fixture needs a card-backed ability control');
  const { sourceCard: _sourceCard, ...rest } = entry;
  const emblem = { ...rest, ability: { sourceOid: EMBLEM.id, index: 0 } };
  const cards = state.stack.filter((candidate) => candidate !== entry);
  return { ...state, emblems: [EMBLEM], stack: top ? [...cards, emblem] : [emblem, ...cards] };
}

export function emblemState(): GameState {
  const source = parseCard({
    ...exampleCard('slc-ironclad-golem'),
    abilities: [
      {
        kind: 'activated',
        cost: { mana: {}, tapSelf: true },
        effects: [{ kind: 'gainLife', amount: 1, target: { kind: 'noTarget' } }],
      },
    ],
  });
  const state = scenario({ battlefield: [{ card: source, controller: 0, summoningSick: false }] }).state;
  const action = legalActions(state).find((candidate) => candidate.type === 'activateAbility');
  if (action === undefined) throw new Error('UI emblem fixture needs an activated ability');
  return withEmblemSource(reduce(state, action).state);
}

export function emblemReplay() {
  const state = emblemState();
  const empty = { ...state, stack: [] };
  return {
    game: gameRecordOf(
      0,
      {
        seed: 'emblem-ui',
        decks: [
          { name: 'Alpha', cards: [] },
          { name: 'Beta', cards: [] },
        ],
      },
      ['test', 'test'],
      { ...empty, result: { winner: null, loser: null, reason: 'turnLimit', endedOnTurn: 5 } },
      2,
    ),
    steps: [
      stepRecord(0, 0, state, [], snapshotOf(state), null, null),
      stepRecord(
        0,
        1,
        state,
        [{ type: 'resolutionBegan', oid: state.stack[0]!.oid }],
        snapshotOf(empty),
        null,
        null,
      ),
    ],
  };
}
