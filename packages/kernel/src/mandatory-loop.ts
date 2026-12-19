/**
 * CR 104.4b and 732.4: a loop of mandatory actions makes the game a draw.
 *
 * Three Oblivion Rings and nothing else to exile is the standard case: each
 * Ring's enters trigger must target another Ring, the exiled Ring comes back
 * through its leaves trigger, and nobody is ever offered anything to do about
 * it. The kernel enumerates every legal option, so "mandatory" is a fact it
 * can read off each decision instead of a guess about the players' intent.
 *
 * The rule: when the position at a forced decision repeats a position from
 * earlier in the same unbroken run of forced decisions, the game is a draw.
 * The kernel is deterministic (the RNG is part of the state), so a forced
 * decision at the same position leads to the same next position, and the run
 * would repeat forever. Any decision with a real choice ends the run, which is
 * what keeps an optional loop out: a player who can stop a loop is not forced
 * to continue it (CR 732.4, 732.5).
 *
 * Two parts of a position change on every pass through a loop without being
 * game information, and `loopPosition` reads past both:
 *
 * - Counters the kernel mints: `nextId` and what it stamps (timestamps,
 *   ability object ids), incarnations, and linked-exile ids. The kernel only
 *   compares these with each other, by equality and order, so each family is
 *   replaced by its rank. Order and equality within a family survive, so two
 *   positions that the kernel treats differently never share a key. Some
 *   kernel code sorts object ids as strings (`zones.ts`, `damage.ts`), so an
 *   ability id keeps its rank among ability ids in string order as well.
 * - `turn.battlefieldDeparturesThisTurn`, which gains an entry each time a
 *   Ring leaves. Every reader asks only whether a matching departure exists
 *   (`zones.ts`, `characteristics.ts`), so its distinct entries are the whole
 *   of what it says. A reader that counts entries has to change this.
 *
 * A counter this file does not know about makes positions differ that are the
 * same, which loses a draw rather than inventing one. Card and token object
 * ids (`o<n>`) are such a counter on purpose: they are kept as they are, so a
 * loop that creates a token every pass never repeats and never draws. A value
 * that `JSON.stringify` cannot see (a Map, a Set, a class instance) could make
 * different positions look the same, so a state holding one is not keyed at
 * all. The one remaining way to invent a draw is a collision of the 64-bit key,
 * about n² / 2^65 for n positions in one run.
 *
 * Keys are only taken once a turn has run `FORCED_RUN_BEFORE_WATCHING` forced
 * decisions in a row, so an ordinary game pays nothing for the rule. A turn
 * with nothing to do takes about twenty-five. Starting late delays the draw
 * and cannot cause one, since the draw still needs a repeated position.
 */
import type { GameEvent } from './events';
import type { Decision } from './legal';
import { objectRecord } from './object-table';
import type { GameState } from './state';

export const FORCED_RUN_BEFORE_WATCHING = 64;

/** The current turn's unbroken run of forced decisions; absent after a real choice. */
export interface ForcedRun {
  readonly turn: number;
  readonly decisions: number;
  /** `loopPosition` keys of the positions seen since watching began. */
  readonly positions: readonly string[];
}

/**
 * True when the player has nothing to decide that could change the game:
 * at most one option once mana abilities are set aside. Mana abilities are set
 * aside because mana a player cannot spend changes nothing, and anything it
 * could pay for is itself an option. A truncated enumeration is a real choice.
 */
export function isForcedDecision(decision: Decision): boolean {
  if ('complete' in decision && !decision.complete) return false;
  let real = 0;
  // Untyped on purpose: a new decision kind without `options` fails to compile here.
  for (const option of decision.options) {
    if (option.type !== 'activateManaAbility') real += 1;
  }
  return real <= 1;
}

/**
 * Called by `reduce` before it applies the answer to `decision`. Returns the
 * drawn game when `state` repeats an earlier position of this forced run, or
 * the run to carry into the next state (`null` once a real choice breaks it).
 */
export function watchForcedRun(
  state: GameState,
  decision: Decision | null,
): { readonly drawn: GameState; readonly events: readonly GameEvent[] } | { readonly run: ForcedRun | null } {
  if (decision === null || !isForcedDecision(decision)) return { run: null };
  const previous = state.forcedRun;
  const turn = state.turn.number;
  const decisions = previous !== undefined && previous.turn === turn ? previous.decisions + 1 : 1;
  const positions = previous !== undefined && previous.turn === turn ? previous.positions : [];
  if (decisions <= FORCED_RUN_BEFORE_WATCHING) return { run: { turn, decisions, positions: [] } };
  const key = loopPosition(state);
  if (key === null) return { run: { turn, decisions, positions } };
  if (!positions.includes(key)) return { run: { turn, decisions, positions: [...positions, key] } };
  const { forcedRun: _run, ...rest } = state;
  return {
    drawn: { ...rest, result: { winner: null, loser: null, reason: 'mandatoryLoop', endedOnTurn: turn } },
    events: [{ type: 'gameEnded', winner: null, reason: 'mandatoryLoop', turn }],
  };
}

type Family = 'id' | 'incarnation' | 'link';

const ID_KEYS: ReadonlySet<string> = new Set(['nextId', 'timestamp', 'battlefieldTimestamp']);
const KAELEN_KEYS: ReadonlySet<string> = new Set(['nextLinkedExileId', 'linkId', 'linkedExileId']);
const ABILITY_ID = /^ab(\d+)$/;

function familyOf(key: string, inherited: Family | null): Family | null {
  if (ID_KEYS.has(key)) return 'id';
  if (KAELEN_KEYS.has(key)) return 'link';
  if (/incarnation/i.test(key)) return 'incarnation';
  return inherited;
}

/**
 * The position with minted counters ranked and departures deduplicated, hashed;
 * `null` when the state holds a value the key cannot read.
 */
export function loopPosition(state: GameState): string | null {
  const { forcedRun: _run, ...rest } = state;
  const departures = state.turn.battlefieldDeparturesThisTurn;
  const objects = objectRecord(state.objects);
  const entered = state.turn.permanentsEnteredThisTurn;
  const activeEntered =
    entered === undefined
      ? undefined
      : entered
          .filter((entry) => {
            const obj = objects[entry.oid];
            return obj?.zone === 'battlefield' && (obj.incarnation ?? 0) === entry.incarnation;
          })
          .sort((a, b) => (a.oid < b.oid ? -1 : a.oid > b.oid ? 1 : 0));
  const root = {
    ...rest,
    objects,
    turn: {
      ...state.turn,
      ...(departures !== undefined ? { battlefieldDeparturesThisTurn: distinct(departures) } : {}),
      ...(activeEntered !== undefined ? { permanentsEnteredThisTurn: activeEntered } : {}),
    },
  };
  const seen: Seen = { id: new Set(), incarnation: new Set(), link: new Set(), abilities: new Set() };
  if (!collect(root, null, seen)) return null;
  const ranks: Ranks = {
    id: rankOf(seen.id),
    incarnation: rankOf(seen.incarnation),
    link: rankOf(seen.link),
    abilities: new Map([...seen.abilities].sort().map((value, rank) => [value, rank])),
  };
  return hash64(JSON.stringify(canonical(root, null, ranks)));
}

function distinct<T>(values: readonly T[]): readonly T[] {
  const kept = new Map<string, T>();
  for (const value of values) {
    const key = JSON.stringify(value);
    if (!kept.has(key)) kept.set(key, value);
  }
  return [...kept.values()];
}

type Seen = Record<Family, Set<number>> & { readonly abilities: Set<string> };
type Ranks = Record<Family, ReadonlyMap<number, number>> & {
  readonly abilities: ReadonlyMap<string, number>;
};

/** Gathers every minted counter; false on a value that is not plain data. */
function collect(value: unknown, family: Family | null, seen: Seen): boolean {
  if (typeof value === 'number') {
    if (family !== null) seen[family].add(value);
    return true;
  }
  if (typeof value === 'string') {
    const ability = ABILITY_ID.exec(value);
    if (ability !== null) {
      seen.id.add(Number(ability[1]));
      seen.abilities.add(value);
    }
    return true;
  }
  if (value === null || typeof value !== 'object') return true;
  if (Array.isArray(value)) return value.every((entry) => collect(entry, family, seen));
  const prototype = Object.getPrototypeOf(value) as unknown;
  if (prototype !== Object.prototype && prototype !== null) return false;
  return Object.entries(value).every(([key, entry]) => collect(entry, familyOf(key, family), seen));
}

function rankOf(values: ReadonlySet<number>): ReadonlyMap<number, number> {
  return new Map([...values].sort((a, b) => a - b).map((value, rank) => [value, rank]));
}

function canonical(value: unknown, family: Family | null, ranks: Ranks): unknown {
  if (typeof value === 'number') return family === null ? value : `#${String(ranks[family].get(value))}`;
  if (typeof value === 'string') {
    const ability = ABILITY_ID.exec(value);
    return ability === null
      ? value
      : `ab#${String(ranks.id.get(Number(ability[1])))}/${String(ranks.abilities.get(value))}`;
  }
  if (value === null || typeof value !== 'object') return value;
  if (Array.isArray(value)) return value.map((entry) => canonical(entry, family, ranks));
  const entries = Object.entries(value)
    .filter(([, entry]) => entry !== undefined)
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  return Object.fromEntries(
    entries.map(([key, entry]) => [key, canonical(entry, familyOf(key, family), ranks)]),
  );
}

/**
 * Two 32-bit FNV-1a passes with different offsets. Plain JS because `reduce`
 * also runs in the browser, where `node:crypto` is not available.
 */
function hash64(text: string): string {
  let a = 0x811c9dc5;
  let b = 0x01000193 ^ 0x9e3779b9;
  for (let index = 0; index < text.length; index += 1) {
    const code = text.charCodeAt(index);
    a = Math.imul(a ^ code, 0x01000193) >>> 0;
    b = Math.imul(b ^ code, 0x5bd1e995) >>> 0;
    b ^= b >>> 13;
  }
  return `${a.toString(16).padStart(8, '0')}${b.toString(16).padStart(8, '0')}`;
}
