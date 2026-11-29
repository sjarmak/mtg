/**
 * Game construction: decks in, a settled turn-1 state out.
 *
 * Everything random here — the two shuffles — draws from the seeded RNG in
 * state, so `createGame` with the same seed and decks always produces the same
 * opening position and the same opening event log.
 */
import type { Card } from '@mtg/dsl';
import {
  adventureFaceOf,
  BASIC_LAND_COLOR,
  colorsFromCost,
  isCastable,
  modalLandFaceOf,
  renderOracleText,
  splitSpellFaceOf,
  transformedBackFaceOf,
} from '@mtg/dsl';
import type { GameEvent } from './events';
import { NO_COUNTERS } from './continuous';
import type { ObjectId, PlayerId } from './ids';
import { objectId, opponentOf } from './ids';
import { askMulligan } from './mulligan';
import { objectTable } from './object-table';
import { createRng } from './rng';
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
  readonly startingLife?: number | undefined;
  readonly openingHandSize?: number | undefined;
  readonly maximumHandSize?: number | undefined;
  readonly maximumTurns?: number | undefined;
  readonly startingPlayer?: PlayerId | undefined;
  readonly startingPlayerSkipsFirstDraw?: boolean | undefined;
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
  return {
    seed: setup.seed,
    startingLife:
      setup.decks[0].commander === undefined ? (setup.startingLife ?? DEFAULT_CONFIG.startingLife) : 40,
    openingHandSize: setup.openingHandSize ?? DEFAULT_CONFIG.openingHandSize,
    maximumHandSize: setup.maximumHandSize ?? DEFAULT_CONFIG.maximumHandSize,
    maximumTurns: setup.maximumTurns ?? DEFAULT_CONFIG.maximumTurns,
    startingPlayer: setup.startingPlayer ?? DEFAULT_CONFIG.startingPlayer,
    startingPlayerSkipsFirstDraw:
      setup.startingPlayerSkipsFirstDraw ?? DEFAULT_CONFIG.startingPlayerSkipsFirstDraw,
  };
}

interface BuiltLibraries {
  readonly objects: Record<ObjectId, GameObject>;
  readonly libraries: readonly [readonly ObjectId[], readonly ObjectId[]];
  readonly nextId: number;
  readonly commander?: GameState['commander'];
}

function identity(card: Card): ReadonlySet<string> {
  const colors = new Set<string>();
  const faces = [
    card,
    adventureFaceOf(card),
    modalLandFaceOf(card),
    splitSpellFaceOf(card, 0),
    splitSpellFaceOf(card, 1),
    card.kind === 'battle' ? transformedBackFaceOf(card) : null,
  ];
  for (const face of faces) {
    if (face === null) continue;
    for (const color of face.colors) colors.add(color);
    if (isCastable(face)) for (const color of colorsFromCost(face.manaCost)) colors.add(color);
    if (face.kind === 'land' && face.basicLandType !== undefined)
      colors.add(BASIC_LAND_COLOR[face.basicLandType]);
    const rules = renderOracleText(face).replace(/\([^)]*\)/g, '');
    for (const [token] of rules.matchAll(/\{[^{}]+\}/g)) {
      for (const part of token.slice(1, -1).split('/')) if (/^[WUBRG]$/.test(part)) colors.add(part);
    }
  }
  return colors;
}

function validateCommanderDeck(deck: DeckList): void {
  const commander = deck.commander;
  // CR 903.3: a legendary creature, or a card whose "can be your commander"
  // line (CR 903.3d) names it, such as a planeswalker printed with one.
  const legal =
    commander !== undefined &&
    commander.supertypes.includes('legendary') &&
    (commander.kind === 'creature' || commander.deckConstruction?.kind === 'canBeYourCommander');
  if (!legal) {
    throw new Error(
      `${deck.name}: expected one legendary creature commander or a card that can be your commander`,
    );
  }
  if (deck.cards.length !== 99)
    throw new Error(`${deck.name}: Commander requires 100 cards including the commander`);
  const allowed = identity(commander);
  const names = new Set([commander.name]);
  for (const card of deck.cards) {
    if (names.has(card.name) && !card.supertypes.includes('basic')) {
      throw new Error(`${deck.name}: ${card.name} violates Commander singleton`);
    }
    names.add(card.name);
    if ([...identity(card)].some((color) => !allowed.has(color))) {
      throw new Error(`${deck.name}: ${card.name} is outside the commander's color identity`);
    }
  }
}

function buildLibraries(decks: readonly [DeckList, DeckList]): BuiltLibraries {
  const objects: Record<ObjectId, GameObject> = {};
  const libraries: [ObjectId[], ObjectId[]] = [[], []];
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
        };
  return { objects, libraries, nextId: counter, commander };
}

function emptySeat(id: PlayerId, library: readonly ObjectId[], life: number): PlayerState {
  return {
    id,
    turnsBegun: 0,
    life,
    library,
    hand: [],
    graveyard: [],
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
  if (setup.decks.some((deck) => deck.commander !== undefined)) {
    for (const deck of setup.decks) validateCommanderDeck(deck);
    if (setup.startingLife !== undefined && setup.startingLife !== 40) {
      throw new Error('createGame: Commander starts at 40 life');
    }
  }
  const config = buildConfig(setup);
  if (setup.decks[0].cards.length === 0 || setup.decks[1].cards.length === 0) {
    throw new Error('createGame: both decks must contain at least one card');
  }
  const built = buildLibraries(setup.decks);
  const initial: GameState = {
    objects: objectTable(built.objects),
    ...(built.commander === undefined ? {} : { commander: built.commander }),
    players: [
      emptySeat(0, built.libraries[0], config.startingLife),
      emptySeat(1, built.libraries[1], config.startingLife),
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
