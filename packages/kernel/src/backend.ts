/**
 * The kernel behind `@mtg/engine`'s contract: our engine as one backend among
 * the two ADR-0001 §9 allows.
 *
 * It adapts and adds nothing. Every question goes to `createSession`,
 * `advance`, `choose` and `replaySession`, so there is still exactly one
 * enforcement path and one recording path, and a game played through this
 * adapter is byte-identical to the same game played through the kernel's own
 * API. That is checked rather than claimed: `test/backend.test.ts` plays a game
 * both ways and compares fingerprints.
 *
 * **It sits on the recorded arm, and it is the reason that arm exists.** Seed
 * plus choice list is the whole record here, so `reopen` is `replaySession` and
 * `fingerprint` is `stateFingerprint`. A prefix of the moves lands mid-game,
 * which is what makes the arm's contract with undo and with the parity harness
 * real rather than nominal.
 *
 * **An enumerated move id is the option index as a string.** A bounded text
 * input is the one other spelling: `@mtg/engine` encodes the answer with the
 * descriptor the backend projected, so it remains an opaque `MoveId` and the
 * neutral contract learns no Magic decision kind. `moveIdOf` writes both and
 * `applyRecordedMove` reads both. Every other constructed `Action` still throws
 * at the moment it would create a record `reopen` cannot reproduce (`mtg-2guj`).
 *
 * # Three things this deliberately does not carry across
 *
 * **The constructed-action door.** `chooseAction` takes a move built out of
 * clicks and asks whether it is legal, which is what the MTGO-style board uses
 * for a click-built block. It needs the kernel's action algebra, so it is not in
 * the neutral contract and a surface that wants it holds a `GameSession`
 * (`@mtg/engine`'s `decision.ts` argues why). One consequence follows and it is
 * a real limit: a declaration the enumeration truncated is unreachable through
 * this backend. Generic text is not that door: its descriptor names a primitive
 * input shape, not a member of the kernel action algebra.
 *
 * **Beats.** A beat is pacing for one person at one screen: it asks nothing,
 * records nothing, and `SessionOptions` is where it lives precisely because it
 * is not a fact about the position. Putting it in a contract would be asking a
 * foreign engine to have an opinion about our pacing controls. A surface that
 * wants beats asks the kernel for them.
 *
 * **Stops.** Same reason, one step further: `autoPass` is interface policy about
 * which priorities a *person* is asked about, and a backend-neutral session has
 * no opinion on it. The adapter runs at full control, which is also what
 * `replaySession` does and for the same reason — a recording spent under one
 * stop set has to replay identically under another.
 */
import type {
  BackendCapabilities,
  ContentRef,
  DeckRef,
  MoveId,
  OpenResult,
  RecordedBackend,
  RecordedSession,
  SeatId,
  SeatSpec,
  SessionError,
  SessionRecord,
  SessionStatus,
  SubmitResult,
  SessionSpec,
} from '@mtg/engine';
import { createHash } from 'node:crypto';
import { canonicalJson, type Card } from '@mtg/dsl';
import { matchRulesRefusals, MOMIR_RULES, rulesOf, textSubmission, textValueOf } from '@mtg/engine';
import { simpleAgent } from './simple-agent';
import type { PlayerAgent } from './agent';
import type { Choice, GameSession, Seat } from './session';
import { botSeat, choose, chooseAction, humanSeat, replaySession } from './session';
import type { GameSetup } from './setup';
import { DEFAULT_CONFIG } from './setup';
import { stateFingerprint } from './fork';
import {
  localSeatsOf,
  projectDecision,
  projectEvent,
  projectState,
  seatProjection,
  CARD_NAME_TEXT_INPUT,
} from './backend-projection';

export const KERNEL_BACKEND_ID = 'kernel';

/** The ordered definitions, not just their identities, pin a recorded Momir table. */
export function momirPoolCode(pool: readonly Card[]): string {
  return `momir-${createHash('sha256').update(canonicalJson(pool)).digest('hex')}`;
}

/**
 * How a table's content becomes a kernel setup.
 *
 * Handed in rather than looked up, because the kernel runs whatever DSL cards it
 * is given and has no opinion about where a set lives — the public-boundary rule
 * that engine code never names set content is the same rule one layer up. A
 * caller that cannot resolve a name says so, and the refusal reaches the surface
 * as `content-unresolved` with the names in it.
 */
export interface ContentResolver {
  resolve(
    content: ContentRef,
    decks: readonly [DeckRef, DeckRef],
    seed: string,
  ):
    | { readonly ok: true; readonly setup: GameSetup }
    | { readonly ok: false; readonly unresolved: readonly string[] };
}

export interface KernelBackendOptions {
  readonly content: ContentResolver;
  /** The agent an `engine`-controlled seat gets. Greedy by default. */
  readonly agentFor?: (seat: SeatId, name: string) => PlayerAgent;
  /** Seed used when the table names none. Stated so the record can hold it. */
  readonly defaultSeed?: string;
}

const CAPABILITIES: BackendCapabilities = {
  // `undoTo` rewinds by replaying a prefix and refuses at a commit boundary.
  undo: true,
  // Immutable state, O(1) fork. This is the property a search bot tier needs.
  fork: true,
  // `visibility.ts` removes what a seat may not identify, and
  // `backend-projection.ts` hands the result out as the neutral projection, so
  // every session below carries a `seats`. `checkBackend` searches the bytes of
  // both seats at every position of a whole game rather than taking this line's
  // word for it.
  perSeatProjection: true,
  engineSeats: true,
};

export function kernelBackend(options: KernelBackendOptions): RecordedBackend {
  const agentFor = options.agentFor ?? ((_seat: SeatId, name: string): PlayerAgent => simpleAgent(name));
  const defaultSeed = options.defaultSeed ?? 'kernel-backend';

  const start = (table: SessionSpec, moves: readonly MoveId[]): OpenResult<RecordedSession> => {
    // `open` refuses a table `refusalsFor` rejects before calling this, but
    // `reopen` hands a stored record straight here, so the two-seat shape is
    // checked again rather than assumed of an outside record.
    const twoSeats = twoSeatsOf(table);
    const refusals = refusalsFor(table);
    if (twoSeats === null || refusals.length > 0) {
      return {
        ok: false,
        error: {
          kind: 'backend-failure',
          message: `the kernel refuses this table: ${refusals.join('; ')}`,
        },
      };
    }
    const [seatOne, seatTwo] = twoSeats;
    const seed = table.seed ?? defaultSeed;
    const resolved = options.content.resolve(table.content, [seatOne.deck, seatTwo.deck], seed);
    if (!resolved.ok) {
      return {
        ok: false,
        error: {
          kind: 'content-unresolved',
          message: `the kernel could not resolve ${String(resolved.unresolved.length)} name(s) for this table`,
          unresolved: resolved.unresolved,
        },
      };
    }
    const seats = seatsOf(seatOne, seatTwo, agentFor);
    const rules = rulesOf(table);
    const setup = { ...resolved.setup, startingLife: rules.startingLife };
    try {
      if (rules.variant === 'momir') {
        if (
          setup.momirPool === undefined ||
          table.content.kind !== 'dsl-set' ||
          table.content.setCode !== momirPoolCode(setup.momirPool)
        ) {
          throw new Error('the Momir creature pool does not match the requested content digest');
        }
      } else if (setup.momirPool !== undefined) {
        throw new Error('the resolved setup includes a Momir pool for a non-Momir table');
      }
      if (setup.decks.some((deck) => (deck.commander !== undefined) !== (rules.variant === 'commander'))) {
        throw new Error('resolved decks do not match the requested commander configuration');
      }
      let session = replaySession(setup, seats, []);
      for (const move of moves) session = applyRecordedMove(session, move);
      return { ok: true, session: wrap(setup, seats, table, seed, session) };
    } catch (cause) {
      return { ok: false, error: replayFailure(cause) };
    }
  };

  /**
   * Why the kernel will not seat a table, by name.
   *
   * Check both openings and replays, rather than trusting `supports` to have
   * been called or a stored record to remain valid.
   */
  const refusalsFor = (table: SessionSpec): readonly string[] => {
    const reasons: string[] = [];
    if (table.seats.length !== 2) {
      reasons.push(`${String(table.seats.length)} seats: the kernel supports exactly two players`);
    }
    if (table.content.kind !== 'dsl-set') {
      reasons.push(
        `content kind "${table.content.kind}": the kernel runs DSL cards, and a printed card is not one`,
      );
    }
    const rules = rulesOf(table);
    const commander = rules.variant === 'commander' && rules.startingLife === 40;
    const standard = rules.variant === 'standard' && rules.startingLife === DEFAULT_CONFIG.startingLife;
    const momir = rules.variant === 'momir' && rules.startingLife === MOMIR_RULES.startingLife;
    if (!standard && !commander && !momir) {
      reasons.push(
        `rules "${rules.variant}" at ${String(rules.startingLife)} life: supported rules are standard at 20, Commander at 40, and Momir at 24`,
      );
    }
    if (commander && table.seats.some((seat) => (seat.deck.commanders?.length ?? 0) > 1)) {
      reasons.push('Commander requires one commander per seat');
    }
    if (commander || standard || momir) reasons.push(...matchRulesRefusals(table));
    return reasons;
  };

  return {
    id: KERNEL_BACKEND_ID,
    determinism: 'recorded',
    capabilities: CAPABILITIES,
    supports: (table: SessionSpec): Promise<readonly string[]> => Promise.resolve(refusalsFor(table)),
    open: (table: SessionSpec): Promise<OpenResult<RecordedSession>> => Promise.resolve(start(table, [])),
    reopen: (record: SessionRecord): Promise<OpenResult<RecordedSession>> => {
      if (record.backend !== KERNEL_BACKEND_ID) {
        return Promise.resolve({
          ok: false,
          error: {
            kind: 'backend-failure',
            message: `this record was written by "${record.backend}" and its move ids mean nothing here`,
          },
        });
      }
      return Promise.resolve(start({ ...record.table, seed: record.seed }, record.moves));
    },
  };
}

/**
 * Narrows a table's seats to the pair the kernel plays, or `null` for a pod.
 *
 * `SessionSpec.seats` seats two or more for Commander's sake
 * (`mtg-bc2.154.6.5.1`); the kernel stays two-player (ADR-0001 §9), so this is
 * where a table that is not exactly a pair is told apart from one that is.
 */
function twoSeatsOf(table: SessionSpec): readonly [SeatSpec, SeatSpec] | null {
  const [one, two, ...pod] = table.seats;
  return pod.length === 0 ? [one, two] : null;
}

function seatsOf(
  one: SeatSpec,
  two: SeatSpec,
  agentFor: (seat: SeatId, name: string) => PlayerAgent,
): readonly [Seat, Seat] {
  return [
    one.controller === 'local' ? humanSeat(one.name) : botSeat(agentFor(0, one.name)),
    two.controller === 'local' ? humanSeat(two.name) : botSeat(agentFor(1, two.name)),
  ];
}

/** Reads the enumerated form of a move id; text answers use `textValueOf`. */
function indexOf(move: MoveId): number | null {
  if (!/^\d+$/.test(move)) return null;
  return Number.parseInt(move, 10);
}

/** Replays either an enumerated index or the generic text answer it encoded. */
function applyRecordedMove(session: GameSession, move: MoveId): GameSession {
  const index = indexOf(move);
  if (index !== null) return choose(session, index);
  const name = textValueOf(CARD_NAME_TEXT_INPUT, move);
  const pending = session.pending;
  if (name === null || pending?.kind !== 'cardName') {
    throw new Error(`move ${JSON.stringify(move)} is not an answer to the pending decision`);
  }
  return chooseAction(session, { type: 'chooseCardName', player: pending.player, name });
}

/**
 * `indexOf`'s inverse: an option index rendered as the move id the neutral
 * contract carries.
 *
 * `session.choices` is `readonly Choice[]` (`session.ts`), and `Choice` was
 * widened to `number | Action` under `mtg-y1t.2` so `chooseAction` can record
 * a declaration no index names. `chooseAction` already prefers an
 * index and writes only the index when one resolves — it is `choose(session,
 * index, …)` that appends to `choices` on that path (`session.ts`, around its
 * `indexOfAction` call) — so an `Action` reaches this function only where none
 * did: a legal declaration the enumeration does not list. Since `mtg-tb7v` that
 * is a whole declaration handed to a decision the kernel is asking one creature
 * or one position at a time, rather than one the cap ran out before; the two are
 * the same fact from this side, which is a move the option list cannot name.
 *
 * `MoveId` is opaque and comes from the backend (`@mtg/engine`'s
 * `decision.ts`): a surface may hold one, compare two and send one back, and
 * may not build one. Inventing a spelling for a kernel `Action` here would put
 * a kernel term in the neutral contract, which that file argues at length is
 * the one thing the fork over `mtg-bc2.151.1` must not do. So there is no
 * honest string for this case, and writing one anyway is exactly what
 * `session.choices.map(String)` used to do — coerce the object to
 * `"[object Object]"`, write it into `record.moves`, and let `indexOf` (`196`)
 * hand back `null` for it the next time anybody tried to `reopen`. This throws
 * instead, at the moment the record would have been written rather than the
 * moment it fails to be read back; both call sites already turn a thrown
 * kernel failure into a `SessionError` (`replayFailure`, used by `start`'s and
 * `submit`'s `catch`), so a surface sees a real refusal rather than a session
 * it can never reopen.
 */
export function moveIdOf(choice: Choice): MoveId {
  if (typeof choice === 'number') return String(choice);
  if (choice.type === 'chooseCardName') return textSubmission(CARD_NAME_TEXT_INPUT, choice.name);
  throw new Error(
    `this session cannot be recorded: a "${choice.type}" declaration the option list does not name has no index, and the neutral contract has no move id for a constructed action`,
  );
}

function replayFailure(cause: unknown): SessionError {
  return {
    kind: 'backend-failure',
    message: `the kernel refused a recorded move: ${cause instanceof Error ? cause.message : String(cause)}`,
  };
}

function wrap(
  setup: GameSetup,
  seats: readonly [Seat, Seat],
  table: SessionSpec,
  seed: string,
  session: GameSession,
  closed = false,
): RecordedSession {
  const status: SessionStatus = closed ? 'closed' : session.result === null ? 'awaiting' : 'finished';
  const decision =
    closed || session.pending === null ? null : projectDecision(session.state, session.pending);
  const moves = session.choices.map(moveIdOf);
  return {
    backend: KERNEL_BACKEND_ID,
    determinism: 'recorded',
    table,
    status,
    view: projectState(session.state, table, localSeatsOf(table)),
    events: session.events.map(projectEvent),
    decision,
    // Built even for a closed session, because closing releases nothing here and
    // a surface reading the final position per seat is reading a real position.
    seats: seatProjection({
      state: session.state,
      events: session.events,
      pending: closed ? null : session.pending,
      table,
      at: session.choices.length,
    }),
    result:
      session.result === null
        ? null
        : {
            winner: session.result.winner,
            reason: session.result.reason,
            endedOnTurn: session.result.endedOnTurn,
          },
    submitted: session.choices.length,
    localSeats: localSeatsOf(table),
    record: { backend: KERNEL_BACKEND_ID, table, seed, moves },
    fingerprint: stateFingerprint(session.state),
    submit: (move: MoveId): Promise<SubmitResult<RecordedSession>> => {
      if (decision === null) {
        return Promise.resolve({
          ok: false,
          error: {
            kind: 'no-decision-pending',
            message: closed ? 'this session is closed' : 'the game is not asking anything',
          },
        });
      }
      const index = indexOf(move);
      const text = textValueOf(CARD_NAME_TEXT_INPUT, move);
      if (
        (index === null || index < 0 || index >= decision.options.length) &&
        (decision.kind !== 'cardName' || text === null)
      ) {
        return Promise.resolve({
          ok: false,
          error: {
            kind: 'unknown-move',
            message: `"${move}" is not one of the ${String(decision.options.length)} moves offered`,
            offered: decision.options.length,
          },
        });
      }
      try {
        let next: GameSession;
        if (index !== null && index >= 0 && index < decision.options.length) {
          next = choose(session, index);
        } else {
          const pending = session.pending;
          if (text === null || pending?.kind !== 'cardName') {
            return Promise.resolve({
              ok: false,
              error: {
                kind: 'unknown-move',
                message: `"${move}" is not an answer to the pending decision`,
                offered: decision.options.length,
              },
            });
          }
          next = chooseAction(session, {
            type: 'chooseCardName',
            player: pending.player,
            name: text,
          });
        }
        return Promise.resolve({
          ok: true,
          session: wrap(setup, seats, table, seed, next),
        });
      } catch (cause) {
        return Promise.resolve({ ok: false, error: replayFailure(cause) });
      }
    },
    // Nothing is held: the kernel session is a value and the garbage collector
    // owns it. It is on the contract because a subprocess backend has something
    // to release and a surface must not have to know which kind it is holding.
    close: (): Promise<void> => Promise.resolve(),
  };
}
