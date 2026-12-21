/**
 * Game construction: decks in, a settled turn-1 state out.
 *
 * Everything random here — the two shuffles — draws from the seeded RNG in
 * state, so `createGame` with the same seed and decks always produces the same
 * opening position and the same opening event log.
 */
import type { Card } from '@mtg/dsl';
import { MOMIR_RULES } from '@mtg/engine';
import { BASIC_LAND_COLOR, cardColorIdentity } from '@mtg/dsl';
import { BATTLE_BOX_OPENING_HAND_SIZE, resolveSetupLandStation, type SetupLandStation } from './battle-box';
import type { GameEvent } from './events';
import { NO_COUNTERS } from './continuous';
import type { ObjectId, PlayerId } from './ids';
import { objectId, opponentOf } from './ids';
import { askMulligan } from './mulligan';
import { objectTable } from './object-table';
import { createRng } from './rng';
import { isQuickFormatEmblem, normalizeQuickEmblems, type QuickFormatEmblem } from './quick-emblems';
import type { ReduceResult } from './reduce';
import { settle } from './reduce';
import type { GameConfig, GameObject, GameState, PlayerState } from './state';
import { EMPTY_COMBAT, EMPTY_MANA_POOL } from './state';
import type { Trace } from './trace';
import { beginTrace, emit } from './trace';
import { drawCards, shuffleLibrary } from './zones';

export interface DeckList {
  readonly name: string;
  readonly commander?: Card;
  /** Cards in deck order; the library is shuffled from this list. */
  readonly cards: readonly Card[];
}

export interface GameSetup {
  readonly seed: string;
  readonly decks: readonly [DeckList, DeckList];
  readonly momirPool?: readonly Card[];
  readonly jhoiraPool?: readonly Card[];
  readonly stonehewerPool?: readonly Card[];
  readonly landStation?: SetupLandStation | undefined;
  readonly startingLife?: number | undefined;
  readonly openingHandSize?: number | undefined;
  readonly maximumHandSize?: number | undefined;
  readonly maximumTurns?: number | undefined;
  readonly startingPlayer?: PlayerId | undefined;
  readonly startingPlayerSkipsFirstDraw?: boolean | undefined;
  readonly triggerOrderStops?: readonly [boolean, boolean] | undefined;
  readonly quickEmblems?: readonly QuickFormatEmblem[] | undefined;
}

export const DEFAULT_CONFIG = {
  startingLife: 20,
  openingHandSize: 7,
  maximumHandSize: 7,
  maximumTurns: 60,
  startingPlayer: 0,
  startingPlayerSkipsFirstDraw: true,
} as const;

function buildConfig(setup: GameSetup): GameConfig {
  const quickEmblems = normalizeQuickEmblems(setup.quickEmblems);
  return {
    seed: setup.seed,
    startingLife:
      setup.momirPool !== undefined
        ? MOMIR_RULES.startingLife
        : setup.decks[0].commander === undefined
          ? (setup.startingLife ?? DEFAULT_CONFIG.startingLife)
          : 40,
    openingHandSize:
      setup.openingHandSize ??
      (setup.landStation !== undefined ? BATTLE_BOX_OPENING_HAND_SIZE : DEFAULT_CONFIG.openingHandSize),
    maximumHandSize: setup.maximumHandSize ?? DEFAULT_CONFIG.maximumHandSize,
    maximumTurns: setup.maximumTurns ?? DEFAULT_CONFIG.maximumTurns,
    startingPlayer: setup.startingPlayer ?? DEFAULT_CONFIG.startingPlayer,
    startingPlayerSkipsFirstDraw:
      setup.startingPlayerSkipsFirstDraw ?? DEFAULT_CONFIG.startingPlayerSkipsFirstDraw,
    ...(setup.triggerOrderStops === undefined ? {} : { triggerOrderStops: setup.triggerOrderStops }),
    ...(quickEmblems.length === 0 ? {} : { quickEmblems }),
  };
}

interface BuiltLibraries {
  readonly objects: Record<ObjectId, GameObject>;
  readonly libraries: readonly [readonly ObjectId[], readonly ObjectId[]];
  readonly landStations?: readonly [readonly ObjectId[], readonly ObjectId[]];
  readonly nextId: number;
  readonly commander?: GameState['commander'];
}

function validateCommanderDeck(deck: DeckList): void {
  const commander = deck.commander;
  // CR 903.3: a legendary creature, a legendary Vehicle or Spacecraft with printed
  // power and toughness (Edge of Eternities), or a card with "can be your commander" (CR 903.3d).
  const isLegendaryVehicleOrSpacecraft =
    commander !== undefined &&
    commander.kind === 'artifact' &&
    (commander.subtypes.includes('Vehicle') || commander.subtypes.includes('Spacecraft')) &&
    commander.power !== undefined &&
    commander.toughness !== undefined;
  const legal =
    commander !== undefined &&
    commander.supertypes.includes('legendary') &&
    (commander.kind === 'creature' ||
      isLegendaryVehicleOrSpacecraft ||
      commander.deckConstruction?.kind === 'canBeYourCommander');
  if (!legal) {
    throw new Error(
      `${deck.name}: expected one legendary creature commander or a card that can be your commander`,
    );
  }
  if (deck.cards.length !== 99)
    throw new Error(`${deck.name}: Commander requires 100 cards including the commander`);
  const allowed = new Set(cardColorIdentity(commander));
  const names = new Set([commander.name]);
  for (const card of deck.cards) {
    if (names.has(card.name) && !card.supertypes.includes('basic')) {
      throw new Error(`${deck.name}: ${card.name} violates Commander singleton`);
    }
    names.add(card.name);
    if (cardColorIdentity(card).some((color) => !allowed.has(color))) {
      throw new Error(`${deck.name}: ${card.name} is outside the commander's color identity`);
    }
  }
}

function buildLibraries(
  decks: readonly [DeckList, DeckList],
  landStationCards?: readonly [readonly Card[], readonly Card[]],
): BuiltLibraries {
  const objects: Record<ObjectId, GameObject> = {};
  const libraries: [ObjectId[], ObjectId[]] = [[], []];
  const landStations: [ObjectId[], ObjectId[]] | undefined =
    landStationCards === undefined ? undefined : [[], []];
  const commanders: [ObjectId?, ObjectId?] = [];
  let counter = 0;
  for (const player of [0, 1] as const) {
    const deck = decks[player];
    for (const card of [...deck.cards, ...(deck.commander === undefined ? [] : [deck.commander])]) {
      const oid = objectId(counter);
      counter += 1;
      const isCommander = libraries[player].length === deck.cards.length;
      objects[oid] = {
        oid,
        card,
        owner: player,
        controller: player,
        zone: isCommander ? 'command' : 'library',
        token: false,
        tapped: false,
        summoningSick: false,
        damage: 0,
        deathtouched: false,
        counters: NO_COUNTERS,
      };
      if (isCommander) commanders[player] = oid;
      else libraries[player].push(oid);
    }
    if (landStationCards !== undefined && landStations !== undefined) {
      for (const card of landStationCards[player]) {
        const oid = objectId(counter);
        counter += 1;
        objects[oid] = {
          oid,
          card,
          owner: player,
          controller: player,
          zone: 'landStation',
          token: false,
          tapped: false,
          summoningSick: false,
          damage: 0,
          deathtouched: false,
          counters: NO_COUNTERS,
        };
        landStations[player].push(oid);
      }
    }
  }
  const [first, second] = commanders;
  const commander =
    first === undefined || second === undefined
      ? undefined
      : {
          cards: [first, second] as const,
          casts: [0, 0] as const,
          damage: [
            [0, 0],
            [0, 0],
          ] as const,
          returns: [],
          colorIdentities: [
            cardColorIdentity(decks[0].commander!),
            cardColorIdentity(decks[1].commander!),
          ] as const,
        };
  return {
    objects,
    libraries,
    ...(landStations === undefined ? {} : { landStations }),
    nextId: counter,
    commander,
  };
}

function emptySeat(
  id: PlayerId,
  library: readonly ObjectId[],
  life: number,
  landStation?: readonly ObjectId[],
): PlayerState {
  return {
    id,
    turnsBegun: 0,
    life,
    library,
    hand: [],
    graveyard: [],
    ...(landStation === undefined ? {} : { landStation }),
    pool: EMPTY_MANA_POOL,
    lost: false,
    attemptedDrawFromEmptyLibrary: false,
    mulligans: 0,
    keptHand: false,
  };
}

function shuffleLibraries(trace: Trace): Trace {
  let current = trace;
  for (const player of [0, 1] as const) {
    current = shuffleLibrary(current, player);
  }
  return current;
}

function validateTwoSeatSetup(setup: GameSetup): void {
  const decks: readonly unknown[] = setup.decks;
  if (!Array.isArray(decks) || decks.length !== 2) {
    const got = Array.isArray(decks)
      ? `${String(decks.length)} ${decks.length === 1 ? 'deck' : 'decks'}`
      : 'a non-array deck list';
    throw new Error(`createGame: ${got}: the kernel supports exactly two players`);
  }
  if (
    typeof decks[0] !== 'object' ||
    decks[0] === null ||
    typeof decks[1] !== 'object' ||
    decks[1] === null
  ) {
    throw new Error('createGame: both seats must provide a deck');
  }
  if (setup.startingPlayer !== undefined) {
    const startingPlayer: unknown = setup.startingPlayer;
    if (startingPlayer !== 0 && startingPlayer !== 1) {
      throw new Error(
        `createGame: startingPlayer ${String(startingPlayer)}: the kernel supports exactly two players`,
      );
    }
  }
  if (setup.triggerOrderStops !== undefined) {
    const stops: readonly unknown[] = setup.triggerOrderStops;
    if (!Array.isArray(stops) || stops.length !== 2) {
      const got = Array.isArray(stops)
        ? `${String(stops.length)} ${stops.length === 1 ? 'entry' : 'entries'}`
        : 'a non-array value';
      throw new Error(`createGame: triggerOrderStops has ${got}: the kernel supports exactly two players`);
    }
  }
  if (setup.quickEmblems !== undefined) {
    const emblems: readonly unknown[] = setup.quickEmblems;
    if (!Array.isArray(emblems)) {
      throw new Error('createGame: quickEmblems must be an array');
    }
    for (const emblem of emblems) {
      if (!isQuickFormatEmblem(emblem)) {
        throw new Error(`createGame: unknown quick format emblem: ${String(emblem)}`);
      }
    }
  }
}

/**
 * Builds a game and runs it up to the first decision, which is a mulligan.
 *
 * Both players are dealt a full opening hand and then asked whether to keep it
 * (CR 103.4, `mulligan.ts`), so the first thing `pendingDecision` returns is a
 * `mulligan` and turn 1 does not begin until both seats have kept. That is the
 * reason `createGame` returns a position with `turn.number === 0`: a game that
 * has been dealt but not yet accepted is a real state, and it is one an agent
 * has to answer for.
 */
export function createGame(setup: GameSetup): ReduceResult {
  validateTwoSeatSetup(setup);
  if (setup.momirPool !== undefined) {
    if (setup.momirPool.length === 0 || setup.momirPool.some((card) => card.kind !== 'creature')) {
      throw new Error('createGame: Momir needs a nonempty creature pool');
    }
    for (const deck of setup.decks) {
      if (
        deck.commander !== undefined ||
        deck.cards.length !== 60 ||
        Object.keys(BASIC_LAND_COLOR).some(
          (type) =>
            deck.cards.filter(
              (card) =>
                card.kind === 'land' && card.basicLandType === type && card.supertypes.includes('basic'),
            ).length !== 12,
        )
      )
        throw new Error('createGame: Momir requires twelve of each basic land and no commander');
    }
  } else if (setup.jhoiraPool !== undefined || setup.stonehewerPool !== undefined) {
    throw new Error('createGame: Jhoira and Stonehewer pools require a Momir creature pool');
  }
  if (setup.jhoiraPool !== undefined) {
    if (
      setup.jhoiraPool.length === 0 ||
      setup.jhoiraPool.some((card) => card.kind !== 'instant' && card.kind !== 'sorcery')
    ) {
      throw new Error('createGame: Jhoira needs a nonempty instant/sorcery pool');
    }
  }
  if (setup.stonehewerPool !== undefined) {
    if (
      setup.stonehewerPool.length === 0 ||
      setup.stonehewerPool.some((card) => card.kind !== 'artifact' || !card.subtypes.includes('Equipment'))
    ) {
      throw new Error('createGame: Stonehewer needs a nonempty Equipment pool');
    }
  }
  if (setup.decks.some((deck) => deck.commander !== undefined)) {
    for (const deck of setup.decks) validateCommanderDeck(deck);
    if (setup.startingLife !== undefined && setup.startingLife !== 40) {
      throw new Error('createGame: Commander starts at 40 life');
    }
  }
  let resolvedLandStation: readonly [readonly Card[], readonly Card[]] | undefined;
  if (setup.landStation !== undefined) {
    if (setup.momirPool !== undefined) {
      throw new Error('createGame: Battle Box landStation cannot be combined with Momir');
    }
    resolvedLandStation = resolveSetupLandStation(setup.landStation);
    for (const seatCards of resolvedLandStation) {
      if (seatCards.length === 0) {
        throw new Error('createGame: Battle Box landStation must contain at least one land per seat');
      }
      if (seatCards.some((card) => card.kind !== 'land')) {
        throw new Error('createGame: Battle Box landStation may contain only land cards');
      }
    }
  }
  const config = buildConfig(setup);
  if (setup.decks[0].cards.length === 0 || setup.decks[1].cards.length === 0) {
    throw new Error('createGame: both decks must contain at least one card');
  }
  const built = buildLibraries(setup.decks, resolvedLandStation);
  const initial: GameState = {
    objects: objectTable(built.objects),
    ...(built.commander === undefined ? {} : { commander: built.commander }),
    ...(setup.momirPool === undefined
      ? {}
      : {
          momir: {
            pool: setup.momirPool,
            ...(setup.jhoiraPool === undefined ? {} : { jhoiraPool: setup.jhoiraPool }),
            ...(setup.stonehewerPool === undefined ? {} : { stonehewerPool: setup.stonehewerPool }),
          },
        }),
    players: [
      emptySeat(0, built.libraries[0], config.startingLife, built.landStations?.[0]),
      emptySeat(1, built.libraries[1], config.startingLife, built.landStations?.[1]),
    ],
    battlefield: [],
    exile: [],
    stack: [],
    emblems: [],
    continuous: [],
    costModifiers: [],
    turnCombatRules: [],
    turnPlayerRules: [],
    detentions: [],
    damageRetaliations: [],
    attackDebuffs: [],
    replacements: [],
    turn: {
      number: 0,
      active: config.startingPlayer,
      step: 'untap',
      priority: null,
      passes: 0,
      landsPlayed: 0,
      lifeLostThisTurn: [0, 0],
      playersDealtDamageThisTurn: [],
      damageSourcesThisTurn: [],
      playersWhoCastSpellThisTurn: [],
      playersWhoAttackedWithCreatureThisTurn: [],
      battlefieldToGraveyardThisTurn: [],
      awaiting: null,
      awaitingPlayer: null,
    },
    combat: EMPTY_COMBAT,
    rng: createRng(config.seed),
    nextId: built.nextId,
    result: null,
    config,
  };

  const started: GameEvent = {
    type: 'gameStarted',
    seed: config.seed,
    startingPlayer: config.startingPlayer,
  };
  let trace = emit(beginTrace(initial), started);
  trace = shuffleLibraries(trace);
  const first = config.startingPlayer;
  trace = drawCards(trace, first, config.openingHandSize);
  trace = drawCards(trace, opponentOf(first), config.openingHandSize);
  trace = askMulligan(trace);
  const settled = settle(trace);
  return { state: settled.state, events: settled.events };
}
