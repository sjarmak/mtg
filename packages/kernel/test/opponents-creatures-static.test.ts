import { describe, expect, it } from 'vitest';
import type { AbilityInput } from '@mtg/dsl';
import {
  beginTrace,
  botSeat,
  checkStateBasedActions,
  createSession,
  eligibleAttackers,
  eventsOfType,
  getObject,
  moveObject,
  powerOf,
  replaySession,
  scenario,
  simpleAgent,
  stateFingerprint,
  toughnessOf,
  withObjects,
  type GameState,
  type ObjectId,
  type PlayerId,
} from '@mtg/kernel';
import { creature, FOREST } from './cards';

const shrink = (power: number, toughness: number, filter?: object): AbilityInput =>
  ({
    kind: 'static',
    scope: 'creaturesOpponentsControl',
    subtype: null,
    ...(filter === undefined ? {} : { filter }),
    modification: { kind: 'statBonus', power, toughness },
  }) as AbilityInput;

const PRAETOR = creature('Probe Praetor', 4, 7, { abilities: [shrink(-2, -2)] });
const HAUNTER = creature('Probe Haunter', 3, 4, { abilities: [shrink(-1, 0)] });
const SCARECROW = creature('Probe Scarecrow', 2, 3, {
  abilities: [shrink(-1, 0, { keywords: ['flying'] })],
});
const BEAR = creature('Probe Bear', 3, 3);
const BIRD = creature('Probe Bird', 3, 3, { keywords: ['flying'] });
const MOUSE = creature('Probe Mouse', 2, 2);

const idOf = (state: GameState, name: string, controller?: PlayerId): ObjectId => {
  const found = state.battlefield.find((oid) => {
    const object = getObject(state, oid);
    return object.card.name === name && (controller === undefined || object.controller === controller);
  });
  if (found === undefined) throw new Error(`no ${name}`);
  return found;
};

const size = (state: GameState, oid: ObjectId) => [powerOf(state, oid), toughnessOf(state, oid)];

function board(
  mine: readonly Parameters<typeof creature>[0][] | readonly ReturnType<typeof creature>[],
  theirs: readonly ReturnType<typeof creature>[],
  controller: PlayerId = 0,
) {
  const other: PlayerId = controller === 0 ? 1 : 0;
  return scenario({
    active: controller,
    battlefield: [
      ...(mine as readonly ReturnType<typeof creature>[]).map((card) => ({ card, controller })),
      ...theirs.map((card) => ({ card, controller: other })),
    ],
  }).state;
}

describe.each([0, 1] as const)('creatures your opponents control (source controller seat %i)', (seat) => {
  const other: PlayerId = seat === 0 ? 1 : 0;

  it('shrinks every creature the source controller does not control and nothing else (CR 613.4c)', () => {
    const state = board([PRAETOR, BEAR], [BEAR, BIRD], seat);
    expect(size(state, idOf(state, 'Probe Bear', other))).toEqual([1, 1]);
    expect(size(state, idOf(state, 'Probe Bird', other))).toEqual([1, 1]);
    expect(size(state, idOf(state, 'Probe Bear', seat))).toEqual([3, 3]);
    expect(size(state, idOf(state, 'Probe Praetor'))).toEqual([4, 7]);
  });

  it('does not touch the source itself even though a creature, and reads power and toughness separately', () => {
    const state = board([HAUNTER], [BEAR], seat);
    expect(size(state, idOf(state, 'Probe Haunter'))).toEqual([3, 4]);
    expect(size(state, idOf(state, 'Probe Bear', other))).toEqual([2, 3]);
  });

  it('applies to an opposing creature that enters after the source, with no re-registration (CR 611.3a)', () => {
    const start = board([PRAETOR], [], seat);
    const entered = scenario({
      active: seat,
      battlefield: [
        { card: PRAETOR, controller: seat },
        { card: BEAR, controller: other },
      ],
    }).state;
    expect(size(start, idOf(entered, 'Probe Praetor'))).toEqual([4, 7]);
    expect(size(entered, idOf(entered, 'Probe Bear'))).toEqual([1, 1]);
  });

  it('stops applying the moment the source leaves the battlefield', () => {
    const state = board([PRAETOR], [BEAR], seat);
    const gone = moveObject(beginTrace(state), idOf(state, 'Probe Praetor'), 'graveyard').state;
    expect(size(gone, idOf(gone, 'Probe Bear', other))).toEqual([3, 3]);
  });

  it('kills an opposing creature whose toughness drops to zero when the source arrives (CR 704.5f)', () => {
    const start = scenario({
      active: seat,
      hands: seat === 0 ? [[PRAETOR], []] : [[], [PRAETOR]],
      battlefield: [
        { card: MOUSE, controller: other },
        { card: BEAR, controller: other },
      ],
    }).state;
    const mouse = idOf(start, 'Probe Mouse');
    const praetor = start.players[seat].hand[0]!;
    expect(getObject(start, mouse).zone).toBe('battlefield');
    const arrived = moveObject(beginTrace(start), praetor, 'battlefield').state;
    const settled = checkStateBasedActions(beginTrace(arrived)).state;
    expect(getObject(settled, mouse).zone).toBe('graveyard');
    expect(settled.battlefield.map((oid) => getObject(settled, oid).card.name).sort()).toEqual([
      'Probe Bear',
      'Probe Praetor',
    ]);
  });

  it('flips the affected set when the source changes controller (CR 611.3a, 613.1b)', () => {
    const state = board([PRAETOR, BEAR], [BEAR], seat);
    const source = idOf(state, 'Probe Praetor');
    const stolen: GameState = {
      ...state,
      objects: withObjects(state.objects, { [source]: { ...getObject(state, source), controller: other } }),
    };
    expect(size(stolen, idOf(stolen, 'Probe Bear', seat))).toEqual([1, 1]);
    expect(size(stolen, idOf(stolen, 'Probe Bear', other))).toEqual([3, 3]);
  });

  it('stacks with a second source, each shrinking the other controller creatures but not its own', () => {
    const state = board([PRAETOR, BEAR], [HAUNTER, BEAR], seat);
    expect(size(state, idOf(state, 'Probe Bear', other))).toEqual([1, 1]);
    expect(size(state, idOf(state, 'Probe Bear', seat))).toEqual([2, 3]);
    expect(size(state, idOf(state, 'Probe Praetor'))).toEqual([3, 7]);
    expect(size(state, idOf(state, 'Probe Haunter'))).toEqual([1, 2]);
  });

  it('with a flying filter, reaches only opposing creatures with flying (the filter is the printed qualifier)', () => {
    const state = board([SCARECROW, BIRD], [BEAR, BIRD], seat);
    expect(size(state, idOf(state, 'Probe Bird', other))).toEqual([2, 3]);
    expect(size(state, idOf(state, 'Probe Bear', other))).toEqual([3, 3]);
    expect(size(state, idOf(state, 'Probe Bird', seat))).toEqual([3, 3]);
  });
});

describe.each([0, 1] as const)(
  'a cantAttack static on creatures your opponents control (source seat %i)',
  (seat) => {
    const other: PlayerId = seat === 0 ? 1 : 0;
    const WARDEN = creature('Probe Warden', 3, 3, {
      abilities: [
        {
          kind: 'static',
          scope: 'creaturesOpponentsControl',
          subtype: null,
          modification: { kind: 'cantAttack' },
        } as AbilityInput,
      ],
    });
    const ready = (active: PlayerId) =>
      scenario({
        active,
        battlefield: [
          { card: WARDEN, controller: seat, summoningSick: false },
          { card: BEAR, controller: seat, summoningSick: false },
          { card: BIRD, controller: other, summoningSick: false },
        ],
      }).state;

    it('stops their creatures attacking on their turn', () => {
      const state = ready(other);
      expect(eligibleAttackers(state)).toEqual([]);
    });

    it('leaves the source and your other creatures free to attack on your turn', () => {
      const state = ready(seat);
      expect(
        eligibleAttackers(state)
          .map((oid) => getObject(state, oid).card.name)
          .sort(),
      ).toEqual(['Probe Bear', 'Probe Warden']);
    });
  },
);

describe('a seeded greedy-bot game with an opponents-creatures static', () => {
  const deck = (name: string) => ({
    name,
    cards: [
      ...Array.from({ length: 14 }, () => FOREST),
      ...Array.from({ length: 8 }, () => HAUNTER),
      ...Array.from({ length: 8 }, () => BEAR),
    ],
  });
  const setup = { seed: 'opponents-static/v0', decks: [deck('A'), deck('B')] as const, maximumTurns: 14 };
  const bots = () => [botSeat(simpleAgent('greedy')), botSeat(simpleAgent('greedy'))] as const;

  it('plays out and replays to the same fingerprint', () => {
    const session = createSession(setup, bots());
    const casts = eventsOfType(session.events, 'spellCast');
    expect(casts.length).toBeGreaterThan(0);
    const replay = replaySession(setup, bots(), session.choices);
    expect(stateFingerprint(replay.state)).toBe(stateFingerprint(session.state));
  });
});
