/**
 * CR 104.4b and 732.4: a game stuck in a loop of mandatory actions is a draw,
 * and a loop that some player could stop is not.
 *
 * Every expectation here comes from the rules, not from a run of the kernel.
 * Three Oblivion Rings with nothing else to exile is the textbook case: once
 * the third Ring is cast, each enters trigger has exactly one legal target
 * (another Ring), and each exiled Ring returns the Ring it was holding. Give
 * the opponent one other nonland permanent and every trigger gains a second
 * target, so the controller could end the loop at any time: that game must go
 * on. A long game whose decisions are all forced still changes its position
 * every turn (libraries shrink), so it must end the ordinary way.
 */
import { describe, expect, it } from 'vitest';
import type { Card } from '@mtg/dsl';
import { parseCard } from '@mtg/dsl';
import type { Action, DeckList, GameState, PlayerAgent, ReduceResult } from '@mtg/kernel';
import {
  lookupObject,
  pendingDecision,
  playGame,
  playOut,
  scenario,
  serializeEvents,
  simpleAgent,
  stateFingerprint,
} from '@mtg/kernel';
import { artifact, creature, lands, PLAINS } from './cards';
import { apply, handOidOf } from './helpers';

const RING = parseCard({
  kind: 'enchantment',
  id: 'mandatory-loop-oblivion-ring',
  name: 'Oblivion Ring',
  rarity: 'uncommon',
  set: { code: 'TST', collectorNumber: 9001 },
  manaCost: { generic: 2, W: 1 },
  colors: ['W'],
  abilities: [
    {
      kind: 'triggered',
      condition: 'selfEnters',
      effects: [
        {
          kind: 'exileTarget',
          target: { kind: 'targetPermanent', filter: { excludeCardTypes: ['land'] }, excludeSource: true },
          linkToSource: true,
        },
      ],
    },
    {
      kind: 'triggered',
      condition: 'selfLeavesBattlefield',
      effects: [{ kind: 'moveSourceLinkedExile', destination: 'battlefieldUnderOwner' }],
    },
  ],
});

const RELIC = artifact('Spare Relic');

/** Answers every decision, preferring a Ring as a trigger target; casts nothing. */
function answer(state: GameState): Action {
  const decision = pendingDecision(state);
  if (decision === null) throw new Error('no decision pending');
  const ringTarget = decision.options.find(
    (option) =>
      option.type === 'chooseTriggerTargets' &&
      option.targets[0]?.kind === 'permanent' &&
      lookupObject(state.objects, option.targets[0].oid)?.card.name === RING.name,
  );
  const first = decision.options[0];
  if (first === undefined) throw new Error(`${decision.kind} offered nothing`);
  return ringTarget ?? first;
}

/** Plays answers until the game ends, the stack empties, or `limit` decisions pass. */
function drive(
  start: ReduceResult,
  limit: number,
  untilStackEmpty: boolean,
): { result: ReduceResult; decisions: number } {
  let current = start;
  for (let decisions = 0; decisions < limit; decisions += 1) {
    if (current.state.result !== null) return { result: current, decisions };
    if (
      untilStackEmpty &&
      current.state.stack.length === 0 &&
      pendingDecision(current.state)?.kind === 'priority'
    ) {
      return { result: current, decisions };
    }
    current = apply(current, answer(current.state));
  }
  return { result: current, decisions: limit };
}

/** Player 0 casts three Rings in a row from nine Plains, the opponent holding `opposing`. */
function castThreeRings(opposing: readonly Card[]): ReduceResult {
  let current = scenario({
    battlefield: [
      ...lands(PLAINS, 9).map((card) => ({ card, controller: 0 as const })),
      ...opposing.map((card) => ({ card, controller: 1 as const })),
    ],
    hands: [[RING, RING, RING], []],
    active: 0,
  });
  for (let cast = 0; cast < 3; cast += 1) {
    current = apply(current, {
      type: 'castSpell',
      player: 0,
      oid: handOidOf(current.state, 0, RING.name),
      targets: [],
    });
    if (cast < 2) current = drive(current, 200, true).result;
  }
  return current;
}

describe('mandatory loops (CR 104.4b, 732.4)', () => {
  it('draws the game when three Oblivion Rings can only exile each other', () => {
    const { result, decisions } = drive(castThreeRings([]), 5_000, false);
    expect(result.state.result).toEqual({
      winner: null,
      loser: null,
      reason: 'mandatoryLoop',
      endedOnTurn: 2,
    });
    expect(decisions).toBeLessThan(5_000);
    expect(result.events.at(-1)).toEqual({
      type: 'gameEnded',
      winner: null,
      reason: 'mandatoryLoop',
      turn: 2,
    });
  });

  it('keeps playing a loop its controller could stop by exiling something else', () => {
    const { result, decisions } = drive(castThreeRings([RELIC]), 3_000, false);
    expect(decisions).toBe(3_000);
    expect(result.state.result).toBeNull();
    // The loop really is running: the Relic is still offered and still declined.
    const relicOffered = pendingDecisionTargets(result.state).includes(RELIC.name);
    expect(relicOffered || result.state.stack.length > 0).toBe(true);
  });

  it('ends a long game of nothing but forced passes by an empty library, not a loop', () => {
    const idle = creature('Idle Giant', 9, 9, { cost: { generic: 9 } });
    const deck: DeckList = { name: 'Idle', cards: Array.from({ length: 40 }, () => idle) };
    const run = playGame({ seed: 'forced-but-moving', decks: [deck, deck], maximumTurns: 200 }, [
      simpleAgent('a'),
      simpleAgent('b'),
    ]);
    expect(run.result?.reason).toBe('emptyLibrary');
    expect(run.result?.winner).not.toBeNull();
  });

  it('replays a seeded bot game into the same mandatory-loop draw', () => {
    const start = castThreeRings([]);
    const agents: readonly [PlayerAgent, PlayerAgent] = [simpleAgent('a'), simpleAgent('b')];
    const first = playOut(start.state, agents, { maxDecisions: 5_000 });
    const second = playOut(start.state, [simpleAgent('a'), simpleAgent('b')], { maxDecisions: 5_000 });
    expect(first.result?.reason).toBe('mandatoryLoop');
    expect(serializeEvents(second.events)).toBe(serializeEvents(first.events));
    expect(stateFingerprint(second.state)).toBe(stateFingerprint(first.state));
    expect(second.decisions).toBe(first.decisions);
  });
});

function pendingDecisionTargets(state: GameState): readonly string[] {
  const decision = pendingDecision(state);
  return (decision?.options ?? []).flatMap((option) =>
    option.type === 'chooseTriggerTargets' && option.targets[0]?.kind === 'permanent'
      ? [lookupObject(state.objects, option.targets[0].oid)?.card.name ?? '']
      : [],
  );
}
