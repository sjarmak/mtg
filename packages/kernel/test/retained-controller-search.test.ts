import { describe, expect, it } from 'vitest';
import type { Card, CardInput, Effect } from '@mtg/dsl';
import { parseCard, validateCard } from '@mtg/dsl';
import type { GameState, ObjectId, PlayerId, ReduceResult } from '@mtg/kernel';
import {
  beginTrace,
  botSeat,
  createSession,
  eventsOfType,
  lookupObject,
  moveObject,
  pendingDecision,
  reduce,
  reduceAll,
  replaySession,
  scenario,
  simpleAgent,
  stateFingerprint,
  withObjects,
} from '@mtg/kernel';
import { creature, FOREST, instant, lands, sorcery } from './cards';

const BASIC_LAND = { cardTypes: ['land'], supertypes: ['basic'] } as const;
const NONBASIC_TARGET = {
  kind: 'targetPermanentOpponentControls',
  filter: { cardTypes: ['land'], excludeSupertypes: ['basic'] },
} as const;
const destroy = { kind: 'destroyPermanent', target: NONBASIC_TARGET } as const;
const find = (extra: object): Effect =>
  ({ kind: 'searchLibrary', filter: BASIC_LAND, destination: 'battlefield', ...extra }) as unknown as Effect;

const RUIN = sorcery('Ruin Probe', [destroy as unknown as Effect, find({ searcher: 'eachPlayer' })], {
  generic: 2,
});
const DEMOLITION = sorcery(
  'Demolition Probe',
  [destroy as unknown as Effect, find({ searcher: 'thatPermanentsControllerThenYou' })],
  { generic: 2 },
);

const ANY_NONBASIC = {
  kind: 'targetPermanent',
  filter: { cardTypes: ['land'], excludeSupertypes: ['basic'] },
} as const;
const DEMOLITION_ANY = sorcery(
  'Demolition Any Probe',
  [
    { kind: 'destroyPermanent', target: ANY_NONBASIC } as unknown as Effect,
    find({ searcher: 'thatPermanentsControllerThenYou' }),
  ],
  { generic: 2 },
);

const nonbasicLand = (name: string): Card =>
  parseCard({
    kind: 'land',
    id: `tst-${name.toLowerCase().replaceAll(' ', '-')}`,
    name,
    rarity: 'rare',
    set: { code: 'TST', collectorNumber: 298 },
    producesMana: ['G'],
  } as CardInput);
const CAVE = nonbasicLand('Probe Cave');

const other = (seat: PlayerId): PlayerId => (seat === 0 ? 1 : 0);

function board(
  caster: PlayerId,
  spell: Card,
  forests: readonly [number, number] = [2, 2],
  caveController: PlayerId = other(caster),
) {
  const built = scenario({
    active: caster,
    seed: `retained/${spell.name}/${String(caster)}`,
    battlefield: [
      ...lands(FOREST, 2).map((card) => ({ card, controller: caster })),
      { card: CAVE, controller: caveController },
    ],
    hands: caster === 0 ? [[spell], []] : [[], [spell]],
    libraries: [
      [creature('Bench A', 1, 1), ...lands(FOREST, forests[0])],
      [creature('Bench B', 1, 1), ...lands(FOREST, forests[1])],
    ],
  }).state;
  const cave = built.battlefield.find((oid) => lookupObject(built.objects, oid)?.card.name === CAVE.name);
  if (cave === undefined) throw new Error('rig');
  return { state: { ...built, turn: { ...built.turn, priority: caster } }, cave };
}

const cast = (state: GameState, caster: PlayerId, spell: Card, cave: ObjectId) =>
  reduce(state, {
    type: 'castSpell',
    player: caster,
    oid: state.players[caster].hand.find(
      (oid) => lookupObject(state.objects, oid)?.card.name === spell.name,
    )!,
    targets: [{ kind: 'permanent', oid: cave }, ...spell.effects.slice(1).map(() => null)],
  });

const settle = (state: GameState, caster: PlayerId) =>
  reduceAll(state, [
    { type: 'passPriority', player: caster },
    { type: 'passPriority', player: other(caster) },
  ]);

function pre(state: GameState) {
  const decision = pendingDecision(state);
  if (decision?.kind !== 'searchLibrary') throw new Error('no search is pending');
  return decision;
}

const answerOf = (state: GameState, wanted: 'accept' | 'decline') =>
  pre(state).options.find((action) => action.type === 'searchLibrary' && action.answer === wanted);

function accepted(previous: ReduceResult): ReduceResult {
  const accept = answerOf(previous.state, 'accept');
  if (accept === undefined) return previous;
  const step = reduce(previous.state, accept);
  return { state: step.state, events: [...previous.events, ...step.events] };
}

function ask(state: GameState) {
  return pre(accepted({ state, events: [] }).state);
}

function answer(previous: ReduceResult, found: 'first' | null): ReduceResult {
  const open = accepted(previous);
  const decision = pre(open.state);
  const pick = found === null ? null : decision.cards[0];
  if (pick === undefined) throw new Error('nothing to find');
  const step = reduce(open.state, { type: 'searchLibrary', player: decision.player, found: pick });
  return { state: step.state, events: [...open.events, ...step.events] };
}

const seats = [0, 1] as const;

describe('a search by the controller of the destroyed land', () => {
  it.each(seats)(
    'asks the land controller, not the caster or the opponent by name (caster seat %i)',
    (caster) => {
      const { state, cave } = board(caster, DEMOLITION);
      const first = ask(settle(cast(state, caster, DEMOLITION, cave).state, caster).state);
      expect(first.player).toBe(other(caster));
      for (const oid of first.cards) {
        const object = lookupObject(state.objects, oid);
        expect(object?.zone).toBe('library');
        expect(object?.owner).toBe(other(caster));
      }
      const second = ask(answer(settle(cast(state, caster, DEMOLITION, cave).state, caster), 'first').state);
      expect(second.player).toBe(caster);
      expect(lookupObject(state.objects, second.cards[0]!)?.owner).toBe(caster);
    },
  );

  it.each(seats)(
    'asks the controller, not the owner, of a land the caster does not own (caster seat %i)',
    (caster) => {
      const { state, cave } = board(caster, DEMOLITION);
      const cavity = lookupObject(state.objects, cave)!;
      const swapped: GameState = {
        ...state,
        objects: withObjects(state.objects, { [cave]: { ...cavity, owner: caster } }),
      };
      expect(lookupObject(swapped.objects, cave)?.controller).toBe(other(caster));
      const first = ask(settle(cast(swapped, caster, DEMOLITION, cave).state, caster).state);
      expect(first.player).toBe(other(caster));
    },
  );

  it.each(seats)(
    'puts both found lands onto the battlefield and shuffles both libraries (caster seat %i)',
    (caster) => {
      const { state, cave } = board(caster, DEMOLITION);
      const asked = settle(cast(state, caster, DEMOLITION, cave).state, caster);
      const firstFound = ask(asked.state).cards[0]!;
      const middle = answer(asked, 'first');
      const secondFound = ask(middle.state).cards[0]!;
      const done = answer(middle, 'first');
      expect(lookupObject(done.state.objects, cave)?.zone).toBe('graveyard');
      expect(lookupObject(done.state.objects, firstFound)?.zone).toBe('battlefield');
      expect(lookupObject(done.state.objects, firstFound)?.controller).toBe(other(caster));
      expect(lookupObject(done.state.objects, secondFound)?.zone).toBe('battlefield');
      expect(lookupObject(done.state.objects, secondFound)?.controller).toBe(caster);
      expect(eventsOfType(done.events, 'librarySearched').slice(-2)).toEqual([
        { type: 'librarySearched', player: other(caster), found: true },
        { type: 'librarySearched', player: caster, found: true },
      ]);
      expect(eventsOfType(done.events, 'libraryShuffled')).toHaveLength(2);
      expect(pendingDecision(done.state)?.kind).toBe('priority');
    },
  );

  it.each(seats)(
    'lets the land controller decline and still gives the caster the second search (caster seat %i)',
    (caster) => {
      const { state, cave } = board(caster, DEMOLITION);
      const asked = settle(cast(state, caster, DEMOLITION, cave).state, caster);
      const declined = answer(asked, null);
      expect(ask(declined.state).player).toBe(caster);
      expect(eventsOfType(declined.events, 'librarySearched').at(-1)).toEqual({
        type: 'librarySearched',
        player: other(caster),
        found: false,
      });
    },
  );

  it('still asks the land controller whose library has no basic land, and lets them find nothing', () => {
    const { state, cave } = board(0, DEMOLITION, [2, 0]);
    const asked = settle(cast(state, 0, DEMOLITION, cave).state, 0);
    const first = ask(asked.state);
    expect(first.player).toBe(1);
    expect(first.cards).toEqual([]);
    expect(ask(answer(asked, null).state).player).toBe(0);
  });

  it.each(seats)(
    'does nothing at all when the land has left before resolution (caster seat %i)',
    (caster) => {
      const { state, cave } = board(caster, DEMOLITION);
      const casted = cast(state, caster, DEMOLITION, cave);
      const gone = moveObject(beginTrace(casted.state), cave, 'graveyard');
      const done = settle(gone.state, caster);
      expect(pendingDecision(done.state)?.kind).toBe('priority');
      expect(eventsOfType(done.events, 'librarySearched')).toEqual([]);
      expect(done.state.players[0].library).toEqual(state.players[0].library);
      expect(done.state.players[1].library).toEqual(state.players[1].library);
    },
  );
});

describe('a retained-controller search the controller may decline', () => {
  const library = (state: GameState, seat: PlayerId) => state.players[seat].library.join(',');
  const start = (caster: PlayerId) => {
    const { state, cave } = board(caster, DEMOLITION, [8, 8]);
    return settle(cast(state, caster, DEMOLITION, cave).state, caster);
  };

  it.each(seats)('asks accept or decline first and shows no library card (caster seat %i)', (caster) => {
    const decision = pre(start(caster).state);
    expect(decision.player).toBe(other(caster));
    expect(decision.cards).toEqual([]);
    expect(start(caster).state.pendingSearch?.cards).toEqual([]);
    expect(decision.options).toEqual([
      { type: 'searchLibrary', player: other(caster), found: null, answer: 'accept' },
      { type: 'searchLibrary', player: other(caster), found: null, answer: 'decline' },
    ]);
    expect(() =>
      reduce(start(caster).state, { type: 'searchLibrary', player: other(caster), found: null }),
    ).toThrow();
  });

  it.each(seats)(
    'neither searches nor shuffles when the land controller declines (caster seat %i)',
    (caster) => {
      const asked = start(caster);
      const victim = other(caster);
      const decline = answerOf(asked.state, 'decline');
      if (decline === undefined) throw new Error('no decline offered');
      const declined = reduce(asked.state, decline);
      expect(library(declined.state, victim)).toBe(library(asked.state, victim));
      expect(eventsOfType(declined.events, 'librarySearched')).toEqual([]);
      expect(eventsOfType(declined.events, 'libraryShuffled')).toEqual([]);
      expect(declined.state.rng).toEqual(asked.state.rng);
      expect(pre(declined.state).player).toBe(caster);
    },
  );

  it.each(seats)(
    'shuffles and reports a search when the controller accepts and finds nothing (caster seat %i)',
    (caster) => {
      const victim = other(caster);
      const asked = start(caster);
      const open = accepted(asked);
      expect(library(open.state, victim)).toBe(library(asked.state, victim));
      expect(eventsOfType(open.events, 'librarySearched')).toEqual([]);
      expect(pre(open.state).cards.length).toBeGreaterThan(0);
      const failed = reduce(open.state, { type: 'searchLibrary', player: victim, found: null });
      expect(library(failed.state, victim)).not.toBe(library(asked.state, victim));
      expect(eventsOfType(failed.events, 'librarySearched')).toEqual([
        { type: 'librarySearched', player: victim, found: false },
      ]);
      expect(eventsOfType(failed.events, 'libraryShuffled')).toHaveLength(1);
      expect(failed.state.rng).not.toEqual(asked.state.rng);
    },
  );

  it.each(seats)(
    'lets the caster decline the second search of Demolition Field too (caster seat %i)',
    (caster) => {
      const first = answer(start(caster), 'first');
      const decision = pre(first.state);
      expect(decision.player).toBe(caster);
      expect(decision.cards).toEqual([]);
      const decline = answerOf(first.state, 'decline');
      if (decline === undefined) throw new Error('no decline offered');
      const done = reduce(first.state, decline);
      expect(library(done.state, caster)).toBe(library(first.state, caster));
      expect(pendingDecision(done.state)?.kind).toBe('priority');
    },
  );

  it('keeps each-player searches mandatory and immediate', () => {
    const { state, cave } = board(0, RUIN, [8, 8]);
    const asked = settle(cast(state, 0, RUIN, cave).state, 0);
    const decision = pre(asked.state);
    expect(decision.cards.length).toBeGreaterThan(0);
    expect(
      decision.options.some((action) => action.type === 'searchLibrary' && action.answer !== undefined),
    ).toBe(false);
    expect(() =>
      reduce(asked.state, { type: 'searchLibrary', player: 0, found: null, answer: 'decline' }),
    ).toThrow();
  });

  it('refuses an answer that names a card, a second answer, and a card before accepting', () => {
    const asked = start(0);
    const accept = answerOf(asked.state, 'accept');
    if (accept === undefined) throw new Error('no accept offered');
    const open = accepted(asked);
    const card = pre(open.state).cards[0]!;
    expect(() =>
      reduce(asked.state, { type: 'searchLibrary', player: accept.player, found: card, answer: 'accept' }),
    ).toThrow();
    expect(() => reduce(asked.state, { type: 'searchLibrary', player: 1, found: card })).toThrow();
    expect(() => reduce(open.state, accept)).toThrow();
  });
});

describe('the retained controller is read from the destroyed land, never inferred from the caster', () => {
  it.each(seats)('asks the caster when the caster destroys their own land (caster seat %i)', (caster) => {
    const { state, cave } = board(caster, DEMOLITION_ANY, [2, 2], caster);
    const first = ask(settle(cast(state, caster, DEMOLITION_ANY, cave).state, caster).state);
    expect(first.player).toBe(caster);
  });

  it.each(seats)('asks the opponent when the caster destroys their land (caster seat %i)', (caster) => {
    const { state, cave } = board(caster, DEMOLITION_ANY);
    const first = ask(settle(cast(state, caster, DEMOLITION_ANY, cave).state, caster).state);
    expect(first.player).toBe(other(caster));
  });
});

describe('a search by each player', () => {
  it.each(seats)('searches in turn order, each player their own library (active seat %i)', (caster) => {
    const { state, cave } = board(caster, RUIN);
    const asked = settle(cast(state, caster, RUIN, cave).state, caster);
    const first = ask(asked.state);
    expect(first.player).toBe(caster);
    expect(lookupObject(state.objects, first.cards[0]!)?.owner).toBe(caster);
    const middle = answer(asked, 'first');
    const second = ask(middle.state);
    expect(second.player).toBe(other(caster));
    expect(lookupObject(state.objects, second.cards[0]!)?.owner).toBe(other(caster));
    const done = answer(middle, 'first');
    expect(lookupObject(done.state.objects, cave)?.zone).toBe('graveyard');
    expect(eventsOfType(done.events, 'libraryShuffled')).toHaveLength(2);
    expect(
      done.state.battlefield.filter((oid) => lookupObject(done.state.objects, oid)?.card.name === 'Forest'),
    ).toHaveLength(2 + 2);
  });

  it('property: every library size pair and seat searches exactly the cards its own library offers', () => {
    let checked = 0;
    for (const caster of seats)
      for (let mine = 0; mine <= 3; mine += 1)
        for (let theirs = 0; theirs <= 3; theirs += 1) {
          const { state, cave } = board(caster, RUIN, caster === 0 ? [mine, theirs] : [theirs, mine]);
          const asked = settle(cast(state, caster, RUIN, cave).state, caster);
          const first = ask(asked.state);
          expect(first.player).toBe(caster);
          expect(first.cards).toHaveLength(mine);
          const middle = answer(asked, mine === 0 ? null : 'first');
          const second = ask(middle.state);
          expect(second.player).toBe(other(caster));
          expect(second.cards).toHaveLength(theirs);
          checked += 1;
        }
    expect(checked).toBe(32);
  });
});

describe('the retained-controller search stays inside its closed shape', () => {
  const card = (effects: readonly unknown[]) =>
    ({
      kind: 'sorcery',
      id: 'retained-shape',
      name: 'Source',
      rarity: 'common',
      set: { code: 'TST', collectorNumber: 1 },
      manaCost: { generic: 2 },
      colors: [],
      effects,
    }) as unknown as Card;
  const retained = find({ searcher: 'thatPermanentsController' });
  const refused = (effects: readonly unknown[]) => {
    expect(() => validateCard(parseCard(card(effects)))).toThrow();
  };

  it('accepts the Field of Ruin and Demolition Field shapes', () => {
    expect(validateCard(parseCard(card([destroy, retained])))).toEqual([]);
    expect(validateCard(parseCard(card([destroy, find({ searcher: 'eachPlayer' })])))).toEqual([]);
  });

  it.each([
    ['a retained controller with nothing destroyed first', [retained]],
    ['a retained controller after an exile', [{ kind: 'exileTarget', target: NONBASIC_TARGET }, retained]],
    [
      'a retained controller behind another effect',
      [{ kind: 'gainLife', amount: 1, target: { kind: 'noTarget' } }, destroy, retained],
    ],
    [
      'a retained controller after an untargeted destroy',
      [{ kind: 'destroyPermanent', target: { kind: 'noTarget' }, scope: 'creaturesYouControl' }, retained],
    ],
    ['a search by each player that reveals', [destroy, find({ searcher: 'eachPlayer', reveal: true })]],
    ['a search by each player that finds two', [destroy, find({ searcher: 'eachPlayer', count: 2 })]],
    ['a search by each player to the hand', [destroy, find({ searcher: 'eachPlayer', destination: 'hand' })]],
    [
      'a retained-then-you search that finds two',
      [destroy, find({ searcher: 'thatPermanentsControllerThenYou', count: 2 })],
    ],
    [
      'a retained-then-you search behind another effect',
      [
        { kind: 'gainLife', amount: 1, target: { kind: 'noTarget' } },
        destroy,
        find({ searcher: 'thatPermanentsControllerThenYou' }),
      ],
    ],
    [
      'a retained-then-you search with nothing destroyed',
      [find({ searcher: 'thatPermanentsControllerThenYou' })],
    ],
  ])('refuses %s', (_label, effects) => {
    refused(effects);
  });
});

describe('a search by the controller of an exiled creature', () => {
  const EXILE_CREATURE = { kind: 'exileTarget', target: { kind: 'targetCreature' } } as unknown as Effect;
  const PATH = instant(
    'Path Probe',
    [EXILE_CREATURE, find({ searcher: 'thatPermanentsController', destination: 'battlefieldTapped' })],
    { generic: 1 },
  );
  const VICTIM = creature('Probe Victim', 2, 2);

  function pathBoard(
    caster: PlayerId,
    victimController: PlayerId,
    libraries: readonly [number, number] = [3, 3],
  ) {
    const built = scenario({
      active: caster,
      seed: `path/${String(caster)}/${String(victimController)}`,
      battlefield: [
        ...lands(FOREST, 1).map((card) => ({ card, controller: caster })),
        { card: VICTIM, controller: victimController },
      ],
      hands: caster === 0 ? [[PATH], []] : [[], [PATH]],
      libraries: [
        [creature('Bench A', 1, 1), ...lands(FOREST, libraries[0])],
        [creature('Bench B', 1, 1), ...lands(FOREST, libraries[1])],
      ],
    }).state;
    const victim = built.battlefield.find((oid) => lookupObject(built.objects, oid)?.card.name === VICTIM.name);
    if (victim === undefined) throw new Error('rig');
    return { state: { ...built, turn: { ...built.turn, priority: caster } }, victim };
  }

  const exile = (state: GameState, caster: PlayerId, victim: ObjectId) =>
    settle(cast(state, caster, PATH, victim).state, caster);

  it.each(seats)(
    'asks the controller of the exiled creature, who may put a basic land onto the battlefield tapped (caster seat %i)',
    (caster) => {
      const { state, victim } = pathBoard(caster, other(caster));
      const asked = exile(state, caster, victim);
      expect(lookupObject(asked.state.objects, victim)?.zone).toBe('exile');
      expect(pre(asked.state).player).toBe(other(caster));
      expect(pre(asked.state).cards).toEqual([]);
      const done = answer(asked, 'first');
      const landsOnBattlefield = done.state.battlefield.filter(
        (oid) => lookupObject(done.state.objects, oid)?.card.name === 'Forest' &&
          lookupObject(done.state.objects, oid)?.controller === other(caster),
      );
      expect(landsOnBattlefield).toHaveLength(1);
      expect(lookupObject(done.state.objects, landsOnBattlefield[0]!)?.tapped).toBe(true);
      expect(eventsOfType(done.events, 'librarySearched')).toEqual([
        { type: 'librarySearched', player: other(caster), found: true },
      ]);
      expect(eventsOfType(done.events, 'libraryShuffled')).toHaveLength(1);
      expect(done.state.players[caster].library).toEqual(state.players[caster].library);
      expect(pendingDecision(done.state)?.kind).toBe('priority');
    },
  );

  it.each(seats)('asks the caster when the caster exiles their own creature (caster seat %i)', (caster) => {
    const { state, victim } = pathBoard(caster, caster);
    expect(pre(exile(state, caster, victim).state).player).toBe(caster);
  });

  it.each(seats)(
    'asks the controller, not the owner, of an exiled creature the caster owns (caster seat %i)',
    (caster) => {
      const { state, victim } = pathBoard(caster, other(caster));
      const object = lookupObject(state.objects, victim)!;
      const swapped: GameState = {
        ...state,
        objects: withObjects(state.objects, { [victim]: { ...object, owner: caster } }),
      };
      expect(lookupObject(swapped.objects, victim)?.controller).toBe(other(caster));
      const asked = exile(swapped, caster, victim);
      expect(pre(asked.state).player).toBe(other(caster));
      const found = pre(accepted(asked).state).cards;
      expect(found.length).toBeGreaterThan(0);
      for (const oid of found) expect(lookupObject(asked.state.objects, oid)?.owner).toBe(other(caster));
    },
  );

  it.each(seats)(
    'lets the controller decline without searching or shuffling (caster seat %i)',
    (caster) => {
      const { state, victim } = pathBoard(caster, other(caster));
      const asked = exile(state, caster, victim);
      const decline = answerOf(asked.state, 'decline');
      if (decline === undefined) throw new Error('no decline offered');
      const declined = reduce(asked.state, decline);
      expect(declined.state.players[other(caster)].library).toEqual(
        asked.state.players[other(caster)].library,
      );
      expect(eventsOfType(declined.events, 'librarySearched')).toEqual([]);
      expect(eventsOfType(declined.events, 'libraryShuffled')).toEqual([]);
      expect(lookupObject(declined.state.objects, victim)?.zone).toBe('exile');
      expect(pendingDecision(declined.state)?.kind).toBe('priority');
    },
  );

  it.each(seats)(
    'lets the controller find nothing in a library with no basic land (caster seat %i)',
    (caster) => {
      const { state, victim } = pathBoard(caster, other(caster), [0, 0]);
      const asked = exile(state, caster, victim);
      const open = accepted(asked);
      expect(pre(open.state).cards).toEqual([]);
      const failed = reduce(open.state, { type: 'searchLibrary', player: other(caster), found: null });
      expect(eventsOfType(failed.events, 'librarySearched')).toEqual([
        { type: 'librarySearched', player: other(caster), found: false },
      ]);
    },
  );

  it.each(seats)(
    'does nothing at all when the creature has left before resolution (caster seat %i)',
    (caster) => {
      const { state, victim } = pathBoard(caster, other(caster));
      const casted = cast(state, caster, PATH, victim);
      const gone = moveObject(beginTrace(casted.state), victim, 'graveyard');
      const done = settle(gone.state, caster);
      expect(pendingDecision(done.state)?.kind).toBe('priority');
      expect(eventsOfType(done.events, 'librarySearched')).toEqual([]);
      expect(done.state.players[0].library).toEqual(state.players[0].library);
      expect(done.state.players[1].library).toEqual(state.players[1].library);
    },
  );
});

describe('a seeded greedy-bot game with a retained-controller exile', () => {
  const PATH_CARD = instant(
    'Path Bot Probe',
    [
      { kind: 'exileTarget', target: { kind: 'targetCreature' } } as unknown as Effect,
      find({ searcher: 'thatPermanentsController', destination: 'battlefieldTapped' }),
    ],
    { generic: 1 },
  );
  const DECK = (name: string) => ({
    name,
    cards: [
      ...Array.from({ length: 14 }, () => FOREST),
      ...Array.from({ length: 8 }, () => creature('Bot Bear', 2, 2)),
      ...Array.from({ length: 8 }, () => PATH_CARD),
    ],
  });
  const SETUP = { seed: 'path-exile/v0', decks: [DECK('A'), DECK('B')] as const, maximumTurns: 14 };
  const bots = () => [botSeat(simpleAgent('greedy')), botSeat(simpleAgent('greedy'))] as const;

  it('exiles creatures, lets their controllers search, and replays to the same fingerprint', () => {
    const session = createSession(SETUP, bots());
    const exiled = eventsOfType(session.events, 'zoneChanged').filter(
      (event) => event.from === 'battlefield' && event.to === 'exile',
    );
    const searches = eventsOfType(session.events, 'librarySearched');
    expect(searches.length).toBeGreaterThan(0);
    expect(exiled.length).toBeGreaterThanOrEqual(searches.length);
    const replay = replaySession(SETUP, bots(), session.choices);
    expect(stateFingerprint(replay.state)).toBe(stateFingerprint(session.state));
  });
});
