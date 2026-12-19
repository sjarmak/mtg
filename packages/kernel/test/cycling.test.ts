import { describe, expect, it } from 'vitest';
import { mana, parseCard, typecyclingAbility, type CardInput, type TypecyclingWord } from '@mtg/dsl';
import {
  beginTrace,
  botSeat,
  createSession,
  eventsOfType,
  getObject,
  legalActions,
  moveObject,
  pendingDecision,
  reduce,
  replaySession,
  scenario,
  simpleAgent,
  stateFingerprint,
  validateAction,
  type Action,
  type GameState,
  type ObjectId,
} from '@mtg/kernel';
import { creature, FOREST, ISLAND, MOUNTAIN, PLAINS, lands, instant } from './cards';

const CARD = parseCard({
  kind: 'instant',
  id: 'tst-cycling-study',
  name: 'Cycling Study',
  rarity: 'common',
  set: { code: 'TST', collectorNumber: 1 },
  colors: ['U'],
  manaCost: { U: 1 },
  effects: [{ kind: 'gainLife', amount: 3, target: { kind: 'noTarget' } }],
  abilities: [
    {
      kind: 'activated',
      activationZone: 'hand',
      cost: { mana: { generic: 1, U: 1 }, discardSelf: true },
      effects: [{ kind: 'drawCards', count: 1, target: { kind: 'noTarget' } }],
    },
  ],
});
const OTHER = creature('Cycling Neighbor', 2, 3);
const HOLD = instant('Cycling Response', [{ kind: 'gainLife', amount: 1, target: { kind: 'noTarget' } }], {});
type Activation = Extract<Action, { type: 'activateAbility' }>;
function action(state: GameState, oid: ObjectId): Activation {
  const found = legalActions(state).find(
    (a): a is Activation => a.type === 'activateAbility' && a.oid === oid,
  );
  if (found === undefined) throw new Error('cycling was not offered');
  return found;
}
function resolve(state: GameState): GameState {
  let next = state;
  for (let guard = 0; guard < 8 && next.stack.length > 0; guard++) {
    const decision = pendingDecision(next);
    if (decision?.kind !== 'priority') throw new Error('expected priority');
    next = reduce(next, { type: 'passPriority', player: decision.player }).state;
  }
  expect(next.stack).toHaveLength(0);
  return next;
}
function opened() {
  return scenario({
    hands: [[CARD, OTHER, HOLD], [CARD]],
    libraries: [[OTHER], [OTHER]],
    graveyards: [[CARD], []],
    battlefield: lands(ISLAND, 2).map((card) => ({ card, controller: 0 as const })),
  }).state;
}

describe('cycling payment and resolution', () => {
  it.each(['instant', 'sorcery'] as const)(
    'runs a nonbattlefield activation from a %s without a cycling exception',
    (kind) => {
      const card = parseCard({
        ...CARD,
        kind,
        abilities: [
          {
            kind: 'activated',
            activationZone: 'graveyard',
            cost: { mana: { U: 1 }, exileSelf: true },
            effects: [{ kind: 'drawCards', count: 2, target: { kind: 'noTarget' } }],
          },
        ],
      });
      const state = scenario({
        hands: [[card], []],
        graveyards: [[card], [card]],
        libraries: [[OTHER, OTHER, OTHER], [OTHER]],
        battlefield: [{ card: ISLAND, controller: 0 }],
      }).state;
      const oid = state.players[0].graveyard[0]!;
      const activation = action(state, oid);
      for (const wrong of [state.players[0].hand[0]!, state.players[1].graveyard[0]!])
        expect(validateAction(state, { ...activation, oid: wrong })).toBe('source is not in your graveyard');
      const paid = reduce(state, activation).state;
      expect(getObject(paid, oid).zone).toBe('exile');
      expect(paid.players[0].hand).toHaveLength(1);
      const resolved = resolve(paid);
      expect(resolved.players[0].hand).toHaveLength(3);
      expect(resolved.players[0].library).toHaveLength(1);
      expect(resolved.players[0].life).toBe(state.players[0].life);
    },
  );

  it('discards the source, not a hand choice, pays mana now and draws only on resolution', () => {
    const state = opened(),
      oid = state.players[0].hand[0]!;
    const activation = action(state, oid);
    expect(activation.discards).toBeUndefined();
    const paid = reduce(state, activation);
    expect(getObject(paid.state, oid).zone).toBe('graveyard');
    expect(paid.state.players[0].hand).toEqual(state.players[0].hand.slice(1));
    expect(paid.state.players[0].library).toHaveLength(1);
    expect(paid.state.stack).toHaveLength(1);
    expect(paid.state.battlefield.every((id) => getObject(paid.state, id).tapped)).toBe(true);
    expect(paid.events).toContainEqual(
      expect.objectContaining({ type: 'cardsDiscarded', player: 0, oids: [oid] }),
    );
    const resolved = resolve(paid.state);
    expect(resolved.players[0].library).toHaveLength(0);
    expect(resolved.players[0].hand).toHaveLength(3);
    expect(resolved.players[0].life).toBe(state.players[0].life);
  });

  it('allows normal casting instead, opponent-turn cycling and cycling over a spell', () => {
    const state = opened(),
      oid = state.players[0].hand[0]!;
    const cast = legalActions(state).find((a) => a.type === 'castSpell' && a.oid === oid);
    if (!cast) throw new Error('normal cast lost');
    const resolved = resolve(reduce(state, cast).state);
    expect(resolved.players[0].life).toBe(state.players[0].life + 3);
    const responding = reduce(state, {
      type: 'castSpell',
      player: 0,
      oid: state.players[0].hand[2]!,
      targets: [null],
    }).state;
    expect(validateAction(responding, action(responding, oid))).toBeNull();
    const theirTurn = { ...state, turn: { ...state.turn, active: 1 as const, priority: 0 as const } };
    expect(validateAction(theirTurn, action(theirTurn, oid))).toBeNull();
  });

  it('refuses wrong-owner and wrong-zone sources, insufficient mana and substituted discard choices', () => {
    const state = opened(),
      oid = state.players[0].hand[0]!,
      activation = action(state, oid);
    for (const wrong of [state.players[1].hand[0]!, state.players[0].graveyard[0]!])
      expect(validateAction(state, { ...activation, oid: wrong })).toBe('source is not in your hand');
    const poor = scenario({ hands: [[CARD], []], battlefield: [{ card: ISLAND, controller: 0 }] }).state;
    expect(legalActions(poor).some((a) => a.type === 'activateAbility')).toBe(false);
    const wrongColors = scenario({
      hands: [[CARD], []],
      battlefield: lands(MOUNTAIN, 2).map((card) => ({ card, controller: 0 as const })),
    }).state;
    expect(legalActions(wrongColors).some((a) => a.type === 'activateAbility')).toBe(false);
    expect(validateAction(state, { ...activation, discards: [state.players[0].hand[1]!] })).not.toBeNull();
    const battlefield = scenario({ battlefield: [{ card: CARD, controller: 0 }] }).state;
    expect(validateAction(battlefield, { ...activation, oid: battlefield.battlefield[0]! })).toBe(
      'source is not in your hand',
    );
  });

  it('keeps the draw after a graveyard replacement and fires ordinary discard triggers', () => {
    const replacement = parseCard({
      kind: 'enchantment',
      id: 'tst-cycling-replacement',
      name: 'Cycling Replacement',
      rarity: 'rare',
      set: { code: 'TST', collectorNumber: 2 },
      colors: [],
      manaCost: {},
      abilities: [
        { kind: 'staticPlayerRule', players: 'eachPlayer', rule: 'cardsOrTokensToGraveyardAreExiled' },
      ],
    });
    const watcher = parseCard({
      kind: 'enchantment',
      id: 'tst-discard-watcher',
      name: 'Discard Watcher',
      rarity: 'rare',
      set: { code: 'TST', collectorNumber: 3 },
      colors: [],
      manaCost: {},
      abilities: [
        {
          kind: 'triggered',
          condition: 'opponentDiscardsCard',
          effects: [{ kind: 'loseLife', amount: 2, target: { kind: 'triggeringPlayer' } }],
        },
      ],
    });
    const state = scenario({
      hands: [[CARD, OTHER], []],
      libraries: [[OTHER], [OTHER]],
      battlefield: [
        { card: replacement, controller: 0 },
        { card: watcher, controller: 1 },
        ...lands(ISLAND, 2).map((card) => ({ card, controller: 0 as const })),
      ],
    }).state;
    const oid = state.players[0].hand[0]!;
    const paid = reduce(state, action(state, oid)).state;
    expect(getObject(paid, oid).zone).toBe('exile');
    expect(paid.stack).toHaveLength(2);
    const resolved = resolve(paid);
    expect(resolved.players[0].life).toBe(state.players[0].life - 2);
    expect(resolved.players[1].life).toBe(state.players[1].life);
    expect(resolved.players[0].hand).toHaveLength(2);
    expect(resolved.players[0].library).toHaveLength(0);
  });

  it('pays the source even for zero mana and does not offer cycling from the battlefield', () => {
    const zero = creature('Free Cycling Body', 2, 3, {
      abilities: [
        {
          kind: 'activated',
          activationZone: 'hand',
          cost: { mana: {}, discardSelf: true },
          effects: [{ kind: 'drawCards', count: 1, target: { kind: 'noTarget' } }],
        },
      ],
    });
    const state = scenario({ hands: [[zero], []], libraries: [[OTHER], [OTHER]] }).state;
    const oid = state.players[0].hand[0]!;
    const resolved = resolve(reduce(state, action(state, oid)).state);
    expect(getObject(resolved, oid).zone).toBe('graveyard');
    expect(resolved.players[0].hand).toHaveLength(1);
    expect(resolved.players[0].library).toHaveLength(0);
    const onBoard = scenario({ battlefield: [{ card: zero, controller: 0 }] }).state;
    expect(legalActions(onBoard).some((a) => a.type === 'activateAbility')).toBe(false);
  });

  it.each(['hand', 'graveyard'] as const)('obeys a retained-name activation prohibition in %s', (zone) => {
    const lock = parseCard({
      kind: 'artifact',
      id: 'tst-cycling-lock',
      name: 'Named Activation Lock',
      rarity: 'rare',
      set: { code: 'TST', collectorNumber: 4 },
      colors: [],
      manaCost: {},
      entryReplacement: { kind: 'chooseCardName' },
      abilities: [{ kind: 'staticActivationRule', rule: 'chosenNameNonManaAbilitiesCantActivate' }],
    });
    const card =
      zone === 'hand'
        ? CARD
        : creature(CARD.name, 2, 3, {
            abilities: [
              {
                kind: 'activated',
                activationZone: 'graveyard',
                cost: { mana: { U: 1 }, exileSelf: true },
                effects: [{ kind: 'drawCards', count: 2, target: { kind: 'noTarget' } }],
              },
            ],
          });
    const inHand = scenario({
      hands: [[card, lock], []],
      battlefield: lands(ISLAND, 2).map((card) => ({ card, controller: 0 as const })),
    }).state;
    const oid = inHand.players[0].hand[0]!,
      lockId = inHand.players[0].hand[1]!;
    const state = zone === 'graveyard' ? moveObject(beginTrace(inHand), oid, 'graveyard').state : inHand;
    const activation = action(state, oid);
    const pending = moveObject(beginTrace(state), lockId, 'battlefield').state;
    const locked = reduce(pending, { type: 'chooseCardName', player: 0, name: CARD.name }).state;
    expect(legalActions(locked).some((a) => a.type === 'activateAbility' && a.oid === oid)).toBe(false);
    expect(validateAction(locked, activation)).not.toBeNull();
    const unlocked = moveObject(beginTrace(locked), lockId, 'graveyard').state;
    expect(validateAction(unlocked, activation)).toBeNull();
  });
});

describe('typecycling', () => {
  const DUAL = parseCard({
    kind: 'land',
    id: 'tst-island-swamp-dual',
    name: 'Probe Dual',
    rarity: 'rare',
    set: { code: 'TST', collectorNumber: 9 },
    producesMana: ['U', 'B'],
    subtypes: ['Island', 'Swamp'],
  } as CardInput);
  const NONBASIC_PLAINS = parseCard({
    kind: 'land',
    id: 'tst-nonbasic-plains',
    name: 'Probe Plains',
    rarity: 'rare',
    set: { code: 'TST', collectorNumber: 11 },
    producesMana: ['W'],
    subtypes: ['Plains'],
  } as CardInput);
  const cycler = (word: TypecyclingWord) =>
    parseCard({
      kind: 'creature',
      id: `tst-${word.toLowerCase().replaceAll(' ', '-')}`,
      name: 'Probe Cycler',
      rarity: 'common',
      set: { code: 'TST', collectorNumber: 10 },
      colors: [],
      manaCost: { generic: 3 },
      power: 2,
      toughness: 2,
      subtypes: ['Beast'],
      abilities: [typecyclingAbility(mana({ generic: 1 }), word)],
    } as CardInput);
  const library = [FOREST, ISLAND, DUAL, MOUNTAIN, NONBASIC_PLAINS, PLAINS, creature('Probe Filler', 1, 1)];
  const opened = (word: TypecyclingWord, cards = library) =>
    scenario({
      hands: [[cycler(word), OTHER], []],
      libraries: [cards, [OTHER]],
      battlefield: [{ card: FOREST, controller: 0 }],
    }).state;
  const namesIn = (state: GameState, oids: readonly ObjectId[]) =>
    oids.map((oid) => getObject(state, oid).card.name).sort();
  function searching(state: GameState): GameState {
    let next = state;
    for (let guard = 0; guard < 6 && pendingDecision(next)?.kind !== 'searchLibrary'; guard++) {
      const decision = pendingDecision(next);
      if (decision?.kind !== 'priority') throw new Error('expected priority');
      next = reduce(next, { type: 'passPriority', player: decision.player }).state;
    }
    return next;
  }
  function offered(state: GameState): readonly ObjectId[] {
    const decision = pendingDecision(state);
    if (decision?.kind !== 'searchLibrary') throw new Error('no search pending');
    return decision.cards;
  }

  it.each([
    ['Islandcycling', ['Island', 'Probe Dual']],
    ['Plainscycling', ['Plains', 'Probe Plains']],
    ['Mountaincycling', ['Mountain']],
    ['Forestcycling', ['Forest']],
    ['Swampcycling', ['Probe Dual']],
    ['Basic landcycling', ['Forest', 'Island', 'Mountain', 'Plains']],
  ] as const)('%s offers exactly the library cards with that land type', (word, names) => {
    const state = opened(word);
    const oid = state.players[0].hand[0]!;
    const paid = reduce(state, action(state, oid)).state;
    expect(namesIn(paid, offered(searching(paid)))).toEqual(names);
  });

  it('pays the discard and mana as costs and searches only on resolution', () => {
    const state = opened('Islandcycling');
    const oid = state.players[0].hand[0]!;
    const paid = reduce(state, action(state, oid));
    expect(getObject(paid.state, oid).zone).toBe('graveyard');
    expect(paid.state.players[0].library).toEqual(state.players[0].library);
    expect(paid.state.stack).toHaveLength(1);
    expect(paid.state.battlefield.every((id) => getObject(paid.state, id).tapped)).toBe(true);
    expect(eventsOfType(paid.events, 'librarySearched')).toEqual([]);
  });

  it('puts the chosen card into hand, shuffles, and leaves the rest of the library', () => {
    const state = opened('Islandcycling');
    const oid = state.players[0].hand[0]!;
    const open = searching(reduce(state, action(state, oid)).state);
    const dual = offered(open).find((id) => getObject(open, id).card.name === 'Probe Dual')!;
    const done = reduce(open, { type: 'searchLibrary', player: 0, found: dual });
    expect(getObject(done.state, dual).zone).toBe('hand');
    expect(done.state.players[0].hand).toContain(dual);
    expect(done.state.players[0].library).toHaveLength(library.length - 1);
    expect(done.state.players[0].library).not.toContain(dual);
    expect(eventsOfType(done.events, 'librarySearched')).toEqual([
      { type: 'librarySearched', player: 0, found: true },
    ]);
    expect(eventsOfType(done.events, 'libraryShuffled')).toHaveLength(1);
    expect(getObject(done.state, oid).zone).toBe('graveyard');
  });

  it('lets the player find nothing, and finds nothing in a library without the type', () => {
    const state = opened('Swampcycling', [FOREST, MOUNTAIN, PLAINS]);
    const oid = state.players[0].hand[0]!;
    const open = searching(reduce(state, action(state, oid)).state);
    expect(offered(open)).toEqual([]);
    const done = reduce(open, { type: 'searchLibrary', player: 0, found: null });
    expect(done.state.players[0].hand).toEqual([state.players[0].hand[1]]);
    expect(done.state.players[0].library).toHaveLength(3);
    expect(eventsOfType(done.events, 'librarySearched')).toEqual([
      { type: 'librarySearched', player: 0, found: false },
    ]);
    expect(eventsOfType(done.events, 'libraryShuffled')).toHaveLength(1);
  });

  it('is activated only from the hand, not from the graveyard or battlefield', () => {
    const state = opened('Islandcycling');
    const oid = state.players[0].hand[0]!;
    const activation = action(state, oid);
    const inGraveyard = scenario({
      graveyards: [[cycler('Islandcycling')], []],
      libraries: [library, []],
      battlefield: [{ card: FOREST, controller: 0 }],
    }).state;
    expect(legalActions(inGraveyard).some((a) => a.type === 'activateAbility')).toBe(false);
    expect(validateAction(inGraveyard, { ...activation, oid: inGraveyard.players[0].graveyard[0]! })).toBe(
      'source is not in your hand',
    );
    const onBattlefield = scenario({
      libraries: [library, []],
      battlefield: [
        { card: FOREST, controller: 0 },
        { card: cycler('Islandcycling'), controller: 0 },
      ],
    }).state;
    expect(legalActions(onBattlefield).some((a) => a.type === 'activateAbility' && a.oid !== undefined)).toBe(
      false,
    );
  });

  it('is activated by a seeded greedy-bot game and replays to the same fingerprint', () => {
    const deck = (name: string) => ({
      name,
      cards: [
        ...Array.from({ length: 12 }, () => ISLAND),
        ...Array.from({ length: 6 }, () => FOREST),
        ...Array.from({ length: 12 }, () => cycler('Islandcycling')),
      ],
    });
    const setup = { seed: 'typecycling/v0', decks: [deck('A'), deck('B')] as const, maximumTurns: 12 };
    const bots = () => [botSeat(simpleAgent('greedy')), botSeat(simpleAgent('greedy'))] as const;
    const session = createSession(setup, bots());
    const discards = eventsOfType(session.events, 'cardsDiscarded');
    const searches = eventsOfType(session.events, 'librarySearched');
    expect(discards.length).toBeGreaterThan(0);
    expect(searches.length).toBeGreaterThan(0);
    expect(searches.length).toBeLessThanOrEqual(discards.length);
    const replay = replaySession(setup, bots(), session.choices);
    expect(stateFingerprint(replay.state)).toBe(stateFingerprint(session.state));
  });

  it('is not offered without the mana to pay for it', () => {
    const poor = scenario({ hands: [[cycler('Islandcycling')], []], libraries: [library, []] }).state;
    expect(legalActions(poor).some((a) => a.type === 'activateAbility')).toBe(false);
  });
});
