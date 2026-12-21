import { createHash } from 'node:crypto';
import { canonicalJson } from '@mtg/dsl';
import { actionKey } from './action-identity';
import type { Action } from './actions';
import { resolveSetupLandStation } from './battle-box';
import { normalizeQuickEmblems } from './quick-emblems';
import type { Decision } from './legal';
import { choose, chooseAction, createSession, humanSeat, type Choice, type GameSession } from './session';
import type { GameSetup } from './setup';

export interface KernelReplayChoice {
  readonly action: string;
  readonly decisionSha256: string;
  readonly indexHint?: number | undefined;
}

export interface KernelSessionRecord {
  readonly version: 1;
  readonly rulesSha256: string;
  readonly cardPoolSha256: string;
  readonly orderedDecksSha256: string;
  readonly configSha256: string;
  readonly seed: string;
  readonly rng: 'sfc32-fnv1a-splitmix32-v1';
  readonly choiceEncoding: 'canonical-action-v1';
  readonly choices: readonly KernelReplayChoice[];
}

function digest(value: unknown): string {
  return createHash('sha256').update(canonicalJson(value), 'utf8').digest('hex');
}

function bindings(setup: GameSetup, rulesSha256: string): Omit<KernelSessionRecord, 'choices'> {
  if (!/^[0-9a-f]{64}$/.test(rulesSha256)) throw new Error('kernel replay requires a rules SHA-256');
  const { decks, seed, momirPool, jhoiraPool, stonehewerPool, landStation, quickEmblems, ...config } = setup;
  const normalizedQuickEmblems = normalizeQuickEmblems(quickEmblems);
  const deckCards = decks.flatMap(({ cards, commander }) =>
    commander === undefined ? cards : [...cards, commander],
  );
  const landStationCards =
    landStation === undefined ? [] : resolveSetupLandStation(landStation).flatMap((seatCards) => seatCards);
  const uniqueCards = new Set(
    [
      ...deckCards,
      ...(momirPool ?? []),
      ...(jhoiraPool ?? []),
      ...(stonehewerPool ?? []),
      ...landStationCards,
    ].map(canonicalJson),
  );
  return {
    version: 1,
    rulesSha256,
    cardPoolSha256: digest([...uniqueCards].sort()),
    orderedDecksSha256: digest(decks),
    configSha256: digest({
      ...config,
      momirPool,
      ...(jhoiraPool === undefined ? {} : { jhoiraPool }),
      ...(stonehewerPool === undefined ? {} : { stonehewerPool }),
      ...(landStation === undefined ? {} : { landStation }),
      ...(normalizedQuickEmblems.length === 0 ? {} : { quickEmblems: normalizedQuickEmblems }),
    }),
    seed,
    rng: 'sfc32-fnv1a-splitmix32-v1',
    choiceEncoding: 'canonical-action-v1',
  };
}

function decisionDigest(decision: Decision): string {
  return digest({ ...decision, options: decision.options.map(actionKey).sort() });
}

export function recordKernelReplayChoice(session: GameSession, choice: Choice): KernelReplayChoice {
  const pending = session.pending;
  if (pending === null) throw new Error('cannot record a kernel choice without a pending decision');
  const action = typeof choice === 'number' ? pending.options[choice] : choice;
  if (action === undefined) throw new Error(`cannot record unoffered kernel option ${String(choice)}`);
  return {
    action: actionKey(action),
    decisionSha256: decisionDigest(pending),
    ...(typeof choice === 'number' ? { indexHint: choice } : {}),
  };
}

export function recordKernelReplay(
  setup: GameSetup,
  rulesSha256: string,
  choices: readonly KernelReplayChoice[],
): KernelSessionRecord {
  return { ...bindings(setup, rulesSha256), choices: [...choices] };
}

export function applyKernelReplayChoice(session: GameSession, choice: KernelReplayChoice): GameSession {
  const step = session.choices.length + 1;
  const pending = session.pending;
  try {
    if (pending === null) throw new Error('the game has no pending decision');
    const actual = decisionDigest(pending);
    if (actual !== choice.decisionSha256)
      throw new Error(`decision digest mismatch (expected ${choice.decisionSha256}; reached ${actual})`);
    const hinted = choice.indexHint === undefined ? undefined : pending.options[choice.indexHint];
    if (hinted !== undefined && actionKey(hinted) === choice.action)
      return choose(session, choice.indexHint!);
    const index = pending.options.findIndex((option) => actionKey(option) === choice.action);
    if (index >= 0) return choose(session, index);
    const action = JSON.parse(choice.action) as Action;
    if (
      typeof action?.type !== 'string' ||
      action.player !== pending.player ||
      actionKey(action) !== choice.action
    )
      throw new Error('invalid canonical action for the deciding seat');
    return chooseAction(session, action);
  } catch (cause) {
    throw new Error(
      `kernel replay diverged at decision ${step}: ${cause instanceof Error ? cause.message : String(cause)}`,
      { cause },
    );
  }
}

export function replayKernelRecord(
  setup: GameSetup,
  rulesSha256: string,
  record: KernelSessionRecord,
): GameSession {
  for (const [key, value] of Object.entries(bindings(setup, rulesSha256))) {
    if (record[key as keyof KernelSessionRecord] !== value)
      throw new Error(`kernel replay ${key} binding mismatch`);
  }
  let session = createSession(setup, [humanSeat('seat-0'), humanSeat('seat-1')]);
  for (const choice of record.choices) session = applyKernelReplayChoice(session, choice);
  return session;
}
