import { mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { COMMANDER_RULES, textSubmission } from '@mtg/engine';
import type { DeckSlot, EngineEvent, ObservedSession, SessionSpec } from '@mtg/engine';
import { installedForgeAdmittedBackend } from '@mtg/forge-export';
import { compileInstalledForgeBridge } from '../src/observed/installed';

/**
 * Twelve mirror games per Commander precon deck (two pilots, both seat
 * orders, three seeds), run before a deck's admission is rebuilt (#65). It
 * reads the installed commander-precons format by default; a candidate format
 * built under out/ is swept by naming it and its catalogs:
 *
 *   MTG_PRECON_SWEEP_FORMAT=<format.json>
 *   MTG_PRECON_SWEEP_CATALOGS=<catalog.json>,<catalog.json>,...
 *   MTG_PRECON_SWEEP_DECKS=<deck id>,<deck id>   (default every deck)
 *   MTG_UNREVIEWED_CHOICES=computer              (default stop)
 *
 * Findings go to out/commander-precons/whole-match-findings-<stop|computer>.md.
 */
const required = process.env['MTG_REQUIRE_FORGE_BRIDGE'] === '1';

function unreviewedChoicesFromEnv(): 'stop' | 'computer' {
  const raw = process.env['MTG_UNREVIEWED_CHOICES'];
  if (raw === undefined || raw === 'stop') return 'stop';
  if (raw === 'computer') return 'computer';
  throw new Error(`MTG_UNREVIEWED_CHOICES must be unset, "stop" or "computer", got: ${raw}`);
}

const unreviewedChoices = unreviewedChoicesFromEnv();
let compiled: ReturnType<typeof compileInstalledForgeBridge>;

const INSTALLED = fileURLToPath(new URL('../../data/data/commander-precons/', import.meta.url));
const listed = (name: string): readonly string[] | undefined =>
  process.env[name]
    ?.split(',')
    .map((entry) => entry.trim())
    .filter((entry) => entry.length > 0);
const FORMAT_PATH = resolve(
  process.env['MTG_PRECON_SWEEP_FORMAT'] ?? join(INSTALLED, 'commander-precons-constructed-format-v1.json'),
);
const CATALOG_PATHS = (
  listed('MTG_PRECON_SWEEP_CATALOGS') ??
  readdirSync(INSTALLED)
    .filter((file) => file.endsWith('-printed-catalog-v1.json'))
    .map((file) => join(INSTALLED, file))
).map((path) => resolve(path));

const admittedNames = new Set(
  CATALOG_PATHS.flatMap((path) => {
    const catalog = JSON.parse(readFileSync(path, 'utf8')) as {
      readonly cards: readonly { readonly correctedName: string }[];
    };
    return catalog.cards.map((card) => card.correctedName);
  }),
);

interface PreconDeck {
  readonly id: string;
  readonly name: string;
  readonly commanders: readonly DeckSlot[];
  readonly cards: readonly DeckSlot[];
}

const WANTED = listed('MTG_PRECON_SWEEP_DECKS');
const FORMAT_DECKS = (
  JSON.parse(readFileSync(FORMAT_PATH, 'utf8')) as { readonly decks: readonly PreconDeck[] }
).decks;
const unknownDecks = (WANTED ?? []).filter((id) => !FORMAT_DECKS.some((deck) => deck.id === id));
if (unknownDecks.length > 0) throw new Error(`No such deck in ${FORMAT_PATH}: ${unknownDecks.join(', ')}`);
const DECKS = FORMAT_DECKS.filter((deck) => WANTED === undefined || WANTED.includes(deck.id));

const SEEDS = ['v1', 'v2', 'v3'];
const SEAT_ORDERS = ['pilot-first', 'pilot-second'] as const;
type SeatOrder = (typeof SEAT_ORDERS)[number];
const PILOTS = ['lands-only', 'active'] as const;
type Pilot = (typeof PILOTS)[number];
const MAXIMUM_TURNS = 20;
const STEP_BUDGET = 1500;
const ACTIVE_ABILITIES_PER_TURN = 8;
const RECENT_MOVES_KEPT = 6;

beforeAll(() => {
  if (required && process.env['MTG_FORGE_TEST_SNAPSHOT'] === undefined)
    compiled = compileInstalledForgeBridge();
});
afterAll(() => compiled?.dispose());

function admittedBackend() {
  const backend = installedForgeAdmittedBackend(admittedNames, {
    timeoutMs: 180_000,
    unreviewedChoices,
    ...(compiled ? { compiledBridgeClasses: compiled.classDirectory } : {}),
  });
  if (backend === null) throw new Error('Installed Forge required');
  return backend;
}

function tableSeed(deck: PreconDeck, seed: string, order: SeatOrder, pilotKind: Pilot): string {
  return pilotKind === 'lands-only'
    ? `commander-precons-whole-match-${deck.id}-${order}-${seed}`
    : `commander-precons-whole-match-${deck.id}-${order}-${seed}-${pilotKind}`;
}

function tableOf(deck: PreconDeck, seed: string, order: SeatOrder, pilotKind: Pilot): SessionSpec {
  const list = {
    name: deck.id,
    commanders: deck.commanders.map((card) => ({ name: card.name, count: card.count })),
    cards: deck.cards.map((card) => ({ name: card.name, count: card.count })),
  };
  const pilot = { name: `${deck.name} pilot`, controller: 'local' as const, deck: list };
  const mirror = { name: `${deck.name} mirror`, controller: 'engine' as const, deck: list };
  return {
    content: { kind: 'printed', format: 'commander-precons' },
    rules: COMMANDER_RULES,
    seats: order === 'pilot-first' ? [pilot, mirror] : [mirror, pilot],
    seed: tableSeed(deck, seed, order, pilotKind),
    maximumTurns: MAXIMUM_TURNS,
  };
}

type Decision = NonNullable<ObservedSession['decision']>;

function routineMove(decision: Decision): string | undefined {
  if (decision.kind === 'mana-payment')
    return decision.options.find((option) => option.id.startsWith('mana-source-'))?.id;
  if (decision.kind === 'confirm-payment')
    return decision.options.find((option) => option.id === 'confirm-payment-no')?.id;
  if (decision.kind === 'discard-selection')
    return (
      decision.options.find((option) => option.id.startsWith('discard-selection-card-'))?.id ??
      decision.options.find((option) => option.id === 'discard-selection-done')?.id
    );
  if (decision.kind === 'number')
    return decision.options.find((option) => option.id === 'number-0')?.id ?? decision.options[0]?.id;
  const play = decision.options.find((option) => option.text.startsWith('Play '));
  if (play !== undefined) return play.id;
  return (
    decision.options.find(
      (option) =>
        option.text === 'Pass priority' ||
        option.text === 'Keep this hand' ||
        option.id === 'pregame-start-seat-0' ||
        option.id === 'combat-attackers-commit' ||
        option.id === 'combat-blockers-commit',
    )?.id ?? decision.options[0]?.id
  );
}

function seededRandom(seed: string): () => number {
  let state = 2166136261;
  for (let index = 0; index < seed.length; index += 1) {
    state ^= seed.charCodeAt(index);
    state = Math.imul(state, 16777619);
  }
  return () => {
    state = Math.imul(state ^ (state >>> 15), 2246822507);
    state = Math.imul(state ^ (state >>> 13), 3266489909);
    state ^= state >>> 16;
    return (state >>> 0) / 4294967296;
  };
}

interface ActivePilot {
  readonly random: () => number;
  turn: number;
  abilitiesThisTurn: number;
}

function activeMove(decision: Decision, turn: number, pilot: ActivePilot): string | undefined {
  const pick = <T>(from: readonly T[]): T | undefined => from[Math.floor(pilot.random() * from.length)];
  if (turn !== pilot.turn) {
    pilot.turn = turn;
    pilot.abilitiesThisTurn = 0;
  }
  if (decision.input !== undefined && decision.options.length === 0) {
    const answer = decision.input.suggestions?.[0] ?? 'Forest'.slice(0, decision.input.maxLength);
    return textSubmission(decision.input, answer);
  }
  if (decision.kind === 'priority') {
    const land = decision.options.find((option) => option.text.startsWith('Play '));
    if (land !== undefined) return land.id;
    const abilities = decision.options.filter((option) => option.id.startsWith('ability-'));
    if (abilities.length > 0 && pilot.abilitiesThisTurn < ACTIVE_ABILITIES_PER_TURN) {
      pilot.abilitiesThisTurn += 1;
      return pick(abilities)?.id;
    }
    return decision.options.find((option) => option.id === 'pass')?.id ?? decision.options[0]?.id;
  }
  if (decision.kind === 'mana-payment') {
    const source = decision.options.find((option) => option.id.startsWith('mana-source-'));
    if (source !== undefined) return source.id;
  }
  const opening = decision.options.find(
    (option) => option.id === 'pregame-keep' || option.id === 'pregame-start-seat-0',
  );
  if (opening !== undefined) return opening.id;
  const forward = decision.options.filter(
    (option) => option.id !== 'concede' && !option.id.endsWith('-cancel'),
  );
  return pick(forward.length > 0 ? forward : decision.options)?.id;
}

async function submit(session: ObservedSession, move: string): Promise<ObservedSession> {
  const advanced = await session.submit(move);
  if (!advanced.ok) throw new Error(advanced.error.message);
  return advanced.session;
}

const BRIDGE_BOUNDARY = /Forge reached /;
const ENGINE_CHOICE = /^The computer chose for [^:]+: (.+?) \u2192 (.+) \(no reviewed screen yet\)$/u;

function engineChoiceTally(events: readonly EngineEvent[]): readonly string[] {
  const counts = new Map<string, number>();
  for (const event of events) {
    const match = ENGINE_CHOICE.exec(event.text);
    if (match === null) continue;
    const key = `${match[1]}: ${match[2]}`;
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  return [...counts.entries()]
    .sort((left, right) => right[1] - left[1])
    .map(([key, count]) => `${key} x${String(count)}`);
}

function sourceCardOf(message: string): string | null {
  const match = /source=([^,)]+)/.exec(message);
  if (match === null) return null;
  const name = match[1]?.trim() ?? '';
  return name.length === 0 || name === 'null' ? null : name;
}

function stopHeadline(message: string): string {
  const [first = '', ...rest] = message.split('\n').map((line) => line.trim());
  const frames = rest.filter((line) => line.startsWith('at ForgeBridge$')).slice(0, 3);
  return [first, ...frames].join(' ');
}

interface BoundaryFinding {
  readonly kind: 'boundary' | 'failure';
  readonly deck: string;
  readonly seed: string;
  readonly order: SeatOrder;
  readonly pilot: Pilot;
  readonly turn: number;
  readonly card: string | null;
  readonly message: string;
  readonly recentMoves: readonly string[];
}

interface OutcomeFinding {
  readonly deck: string;
  readonly seed: string;
  readonly order: SeatOrder;
  readonly pilot: Pilot;
  readonly outcome: 'finished' | 'closed' | 'stalled';
  readonly endedOnTurn: number | null;
  readonly engineChoices: readonly string[];
}

const boundaryFindings: BoundaryFinding[] = [];
const outcomeFindings: OutcomeFinding[] = [];

function reportSweepFindings(): void {
  const byKey = new Map<string, BoundaryFinding[]>();
  for (const finding of boundaryFindings) {
    const key = `${finding.card ?? '(no source)'} :: ${stopHeadline(finding.message)}`;
    const group = byKey.get(key) ?? [];
    group.push(finding);
    byKey.set(key, group);
  }
  const lines = [...byKey.entries()].map(([key, group]) => {
    const instances = group
      .map(
        (finding) =>
          `${finding.deck} ${finding.pilot} ${finding.order} ${finding.seed} turn ${String(finding.turn)} after [${finding.recentMoves.join(' | ')}]`,
      )
      .join('; ');
    return `${key} -- ${String(group.length)} game(s): ${instances}`;
  });
  const stalled = outcomeFindings.filter((finding) => finding.outcome === 'stalled');
  const totalGames = outcomeFindings.length + boundaryFindings.length;
  const boundaries = boundaryFindings.filter((finding) => finding.kind === 'boundary');
  const failures = boundaryFindings.filter((finding) => finding.kind === 'failure');
  const report = [
    `commander-precons whole-match sweep (${FORMAT_PATH}, unreviewed choices ${unreviewedChoices}): ${String(totalGames)} games, ${String(boundaries.length)} hit a bridge boundary, ${String(failures.length)} stopped on another bridge failure, ${String(stalled.length)} stalled without a result or a boundary error`,
    ...lines,
    ...outcomeFindings.map((finding) =>
      finding.outcome === 'stalled'
        ? `${finding.deck} ${finding.pilot} ${finding.order} ${finding.seed}: stalled, no result within ${String(STEP_BUDGET)} steps`
        : `${finding.outcome} ${finding.deck} ${finding.pilot} ${finding.order} ${finding.seed} turn ${String(finding.endedOnTurn ?? '?')} :: engine chose [${finding.engineChoices.join(', ')}]`,
    ),
  ].join('\n');
  const path = fileURLToPath(
    new URL(`../../../out/commander-precons/whole-match-findings-${unreviewedChoices}.md`, import.meta.url),
  );
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, `${report}\n`);
  console.log(report);
}

describe.skipIf(!required)('commander-precons whole-match sweep', () => {
  afterAll(() => {
    if (outcomeFindings.length + boundaryFindings.length > 0) reportSweepFindings();
  });

  const cases = PILOTS.flatMap((pilotKind) =>
    DECKS.flatMap((deck) =>
      SEAT_ORDERS.flatMap((order) => SEEDS.map((seed) => [deck.name, pilotKind, order, seed, deck] as const)),
    ),
  );

  it.each(cases)(
    '%s plays a whole game to a result or the turn cap (%s pilot, %s, seed %s)',
    async (_name, pilotKind, order, seed, deck) => {
      const backend = admittedBackend();
      const table = tableOf(deck, seed, order, pilotKind);
      const opened = await backend.open(table);
      if (!opened.ok) {
        await backend.shutdown?.();
        throw new Error(opened.error.message);
      }
      let session = opened.session;
      try {
        const pilotSeat = order === 'pilot-first' ? 0 : 1;
        expect(session.view.seats[pilotSeat].commandZone?.map((card) => card.name)).toEqual(
          deck.commanders.map((card) => card.name),
        );
        let stopped = false;
        const activePilot: ActivePilot = {
          random: seededRandom(tableSeed(deck, seed, order, pilotKind)),
          turn: 0,
          abilitiesThisTurn: 0,
        };
        const recentMoves: string[] = [];
        for (let index = 0; index < STEP_BUDGET && session.status === 'awaiting'; index += 1) {
          const decision = session.decision;
          if (decision === null) throw new Error(`${deck.name}: missing decision`);
          const move =
            pilotKind === 'active'
              ? activeMove(decision, session.view.turn.number, activePilot)
              : routineMove(decision);
          if (move === undefined)
            throw new Error(`${deck.name}: unhandled ${decision.kind} decision: ${decision.prompt}`);
          recentMoves.push(
            `${decision.kind}: ${decision.options.find((option) => option.id === move)?.text ?? 'typed answer'}`,
          );
          if (recentMoves.length > RECENT_MOVES_KEPT) recentMoves.shift();
          try {
            session = await submit(session, move);
          } catch (error) {
            const message = error instanceof Error ? error.message : String(error);
            const boundary = BRIDGE_BOUNDARY.test(message);
            if (!boundary && pilotKind === 'lands-only') throw error;
            boundaryFindings.push({
              kind: boundary ? 'boundary' : 'failure',
              deck: deck.id,
              seed,
              order,
              pilot: pilotKind,
              turn: session.view.turn.number,
              card: sourceCardOf(message),
              message,
              recentMoves: [...recentMoves],
            });
            stopped = true;
            break;
          }
        }
        if (!stopped) {
          outcomeFindings.push({
            deck: deck.id,
            seed,
            order,
            pilot: pilotKind,
            outcome: session.status === 'awaiting' ? 'stalled' : session.status,
            endedOnTurn: session.result?.endedOnTurn ?? null,
            engineChoices: engineChoiceTally(session.events),
          });
        }
      } finally {
        await session.close();
        await backend.shutdown?.();
      }
    },
    240_000,
  );
});
