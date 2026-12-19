import { describe, expect, it } from 'vitest';
import { parseCard, type Card } from '@mtg/dsl';
import {
  beginTrace,
  counterCount,
  createRng,
  eventsOfType,
  legalActions,
  lookupObject,
  moveObject,
  nextBelow,
  scenario,
  type PlayerId,
  type ReduceResult,
  choose,
  createSession,
  humanSeat,
  replaySession,
  serializeEvents,
  stateFingerprint,
} from '@mtg/kernel';
import { creature, planeswalker, FOREST } from './cards';
import { apply, oidOf } from './helpers';
import {
  controlledBy,
  onlyObject,
  replacement,
  withContinuous,
  withReplacements,
} from './continuous-helpers';

const TOKEN = {
  name: 'Insect',
  power: 1,
  toughness: 1,
  colors: ['B', 'G'],
  subtypes: ['Insect'],
  keywords: [],
};
const INSECT = creature('Matching Body', 2, 3, { subtypes: ['Insect'] });
const CHANGELING = creature('Every Subtype', 1, 1, { keywordAbilities: [{ kind: 'changeling' }] });

function walker() {
  return parseCard({
    ...planeswalker('Repeat Witness', 3, []),
    abilities: [
      {
        kind: 'activated',
        loyaltyCost: 1,
        cost: { mana: {} },
        effects: [{ kind: 'createTokenMillRepeat', token: TOKEN, subtype: 'Insect' }],
      },
    ],
  });
}

function activate(library: readonly Card[], player: PlayerId) {
  const card = walker();
  const start = scenario({
    active: player,
    battlefield: [{ card, controller: player }],
    libraries: player === 0 ? [library, [FOREST]] : [[FOREST], library],
  });
  const oid = oidOf(start.state, card.name);
  const action = legalActions(start.state).find((candidate) => candidate.type === 'activateAbility');
  if (action === undefined) throw new Error('missing loyalty activation');
  return { paid: apply(start, action), oid };
}

function resolve(start: ReduceResult) {
  let current = start;
  while (current.state.stack.length > 0) {
    const action = legalActions(current.state).find((candidate) => candidate.type === 'passPriority');
    if (action === undefined) throw new Error('missing resolution pass');
    current = apply(current, action);
  }
  return current;
}

describe('token, mill and matching-subtype repeat resolution', () => {
  it.each([0, 1] as const)(
    'stops at the first nonmatch or empty library with exact counts for seat %s',
    (player) => {
      for (const matches of [0, 1, 3, 21]) {
        for (const hasStopper of [false, true]) {
          const library = [
            ...Array.from({ length: matches }, () => INSECT),
            ...(hasStopper ? [FOREST, INSECT] : []),
          ];
          const { paid, oid } = activate(library, player);
          expect(counterCount(lookupObject(paid.state.objects, oid)!.counters, 'loyalty')).toBe(4);
          const result = resolve(paid);
          expect(counterCount(lookupObject(result.state.objects, oid)!.counters, 'loyalty')).toBe(
            4 + matches,
          );
          const tokens = result.state.battlefield
            .map((id) => lookupObject(result.state.objects, id)!)
            .filter((object) => object.token);
          expect(tokens).toHaveLength(matches + 1);
          expect(tokens.every((token) => token.owner === player && token.controller === player)).toBe(true);
          expect(
            tokens.every(
              (token) =>
                token.card.kind === 'creature' && token.card.power === 1 && token.card.toughness === 1,
            ),
          ).toBe(true);
          expect(result.state.players[player].graveyard).toHaveLength(matches + (hasStopper ? 1 : 0));
          expect(result.state.players[player].library).toHaveLength(hasStopper ? 1 : 0);
          expect(result.state.players[player === 0 ? 1 : 0].library).toHaveLength(1);
          expect(result.state.players[player === 0 ? 1 : 0].graveyard).toHaveLength(0);
          expect(result.state.players[player].attemptedDrawFromEmptyLibrary).toBe(false);
        }
      }
    },
  );

  it.each([0, 1] as const)(
    'still repeats for matching cards after its source leaves or returns as a new object (seat %s)',
    (player) => {
      for (const returns of [false, true]) {
        const { paid, oid } = activate([INSECT, INSECT, FOREST], player);
        const removed = moveObject(beginTrace(paid.state), oid, 'graveyard');
        const changed = returns ? moveObject(removed, oid, 'battlefield') : removed;
        const result = resolve({ ...paid, state: changed.state });
        const tokens = result.state.battlefield.filter((id) => lookupObject(result.state.objects, id)!.token);
        expect(tokens).toHaveLength(3);
        expect(result.state.players[player].library).toHaveLength(0);
        expect(counterCount(lookupObject(result.state.objects, oid)!.counters, 'loyalty')).toBe(
          returns ? 3 : 0,
        );
      }
    },
  );

  it('reads Changeling and off-battlefield creature subtypes rather than the printed card discriminant', () => {
    const cda = parseCard({
      ...planeswalker('Away Witness', 3, []),
      subtypes: ['Tamiyo'],
      offBattlefieldCreature: { power: 1, toughness: 1, subtypes: ['Insect'] },
    });
    const { paid, oid } = activate([CHANGELING, cda, FOREST], 1);
    const result = resolve(paid);
    expect(counterCount(lookupObject(result.state.objects, oid)!.counters, 'loyalty')).toBe(6);
    expect(result.state.players[1].graveyard).toHaveLength(3);
    expect(
      result.state.battlefield.filter((id) => lookupObject(result.state.objects, id)!.token),
    ).toHaveLength(3);
  });

  it.each([0, 1] as const)(
    'keeps the ability controller when its source changes controller (seat %s)',
    (player) => {
      const { paid, oid } = activate([INSECT, FOREST], player);
      const state = withContinuous(paid.state, [controlledBy(onlyObject(oid), player === 0 ? 1 : 0)]);
      const result = resolve({ ...paid, state });
      const tokens = result.state.battlefield
        .map((id) => lookupObject(result.state.objects, id)!)
        .filter((object) => object.token);
      expect(tokens).toHaveLength(2);
      expect(tokens.every((token) => token.owner === player && token.controller === player)).toBe(true);
      expect(result.state.players[player].graveyard).toHaveLength(2);
      expect(counterCount(lookupObject(result.state.objects, oid)!.counters, 'loyalty')).toBe(5);
    },
  );

  it('finds a milled card in a public replacement destination, not in a hidden zone or an unmoved library', () => {
    for (const destination of ['graveyard', 'exile', 'hand', 'library'] as const) {
      const { paid, oid } = activate([INSECT, FOREST], 0);
      const state = withReplacements(paid.state, [
        replacement(
          {
            kind: 'zoneChange',
            owner: 0,
            from: 'library',
            destination: 'graveyard',
            cardOnly: true,
          },
          { kind: 'moveToZone', destination },
        ),
      ]);
      const result = resolve({ ...paid, state });
      const publicDestination = destination === 'graveyard' || destination === 'exile';
      expect(
        result.state.battlefield.filter((id) => lookupObject(result.state.objects, id)!.token),
      ).toHaveLength(publicDestination ? 2 : 1);
      expect(counterCount(lookupObject(result.state.objects, oid)!.counters, 'loyalty')).toBe(
        publicDestination ? 5 : 4,
      );
    }
  });

  it.each([0, 1] as const)(
    'records and publicly replays the same whole-library loop for starting seat %s',
    (player) => {
      const card = parseCard({
        ...walker(),
        manaCost: {},
        offBattlefieldCreature: { power: 1, toughness: 1, subtypes: ['Insect'] },
      });
      const deck = { name: 'Repeat Deck', cards: Array.from({ length: 40 }, () => card) };
      const setup = {
        seed: `token-mill-repeat/replay/${player}`,
        decks: [deck, deck] as const,
        startingPlayer: player,
      };
      const seats = [humanSeat('Left'), humanSeat('Right')] as const;
      let session = createSession(setup, seats);
      for (let step = 0; step < 100; step++) {
        if (eventsOfType(session.events, 'tokenCreated').length > 0 && session.state.stack.length === 0)
          break;
        const options = session.pending?.options;
        if (options === undefined) throw new Error('session ended before the loop resolved');
        const kinds = ['keepHand', 'activateAbility', 'castSpell', 'passPriority'];
        let selected = -1;
        for (const type of kinds) {
          selected = options.findIndex((action) => action.type === type);
          if (selected >= 0) break;
        }
        session = choose(session, selected < 0 ? 0 : selected);
      }
      expect(eventsOfType(session.events, 'tokenCreated').length).toBeGreaterThan(20);
      expect(session.state.players[player].library).toHaveLength(0);
      expect(eventsOfType(session.events, 'tokenCreated').every((event) => event.controller === player)).toBe(
        true,
      );
      const replay = replaySession(setup, seats, session.choices);
      expect(stateFingerprint(replay.state)).toBe(stateFingerprint(session.state));
      expect(serializeEvents(replay.events)).toBe(serializeEvents(session.events));
    },
  );

  it('satisfies the prefix invariant for seeded asymmetric libraries and preserves replayed public events', () => {
    let rng = createRng('token-mill-repeat/prefix');
    for (let index = 0; index < 30; index++) {
      const [bits, next] = nextBelow(rng, 65536);
      rng = next;
      const library = Array.from({ length: 16 }, (_, bit) => ((bits & (1 << bit)) !== 0 ? INSECT : FOREST));
      const firstStop = library.findIndex((card) => card === FOREST);
      const matches = firstStop < 0 ? library.length : firstStop;
      const player = (index % 2) as PlayerId;
      const first = activate(library, player);
      const second = activate(library, player);
      const result = resolve(first.paid);
      const replay = resolve(second.paid);
      expect(result.state.players[player].graveyard.length).toBe(matches + (firstStop < 0 ? 0 : 1));
      expect(eventsOfType(result.events, 'tokenCreated')).toHaveLength(matches + 1);
      expect(counterCount(lookupObject(result.state.objects, first.oid)!.counters, 'loyalty')).toBe(
        4 + matches,
      );
      expect(result.events).toEqual(replay.events);
    }
  });
});
