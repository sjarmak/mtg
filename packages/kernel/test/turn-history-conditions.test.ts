import { parseCard, type Condition } from '@mtg/dsl';
import {
  beginTrace,
  cleanupTurnEffects,
  collectTriggers,
  conditionHolds,
  derivedCharacteristics,
  moveObject,
  onlyObject,
  putTriggersOnStack,
  resolveTop,
  scenario,
  type GameState,
  type PlayerId,
  type TurnState,
  type Trace,
} from '@mtg/kernel';
import { describe, expect, it } from 'vitest';
import { artifact, creature } from './cards';
import { controlledBy, withContinuous } from './continuous-helpers';
import { oidOf } from './helpers';

const RAID: Condition = { kind: 'controllerAttackedThisTurn' };
const MORBID: Condition = { kind: 'creatureDiedThisTurn' };
const REVOLT: Condition = { kind: 'controllerPermanentLeftThisTurn' };

const WATCHER = creature('History Watcher', 1, 1);
const MINE = creature('History Mine', 2, 2);
const THEIRS = creature('History Theirs', 2, 2);
const RELIC = artifact('History Relic');
const THEIR_RELIC = artifact('History Their Relic');

function board(): GameState {
  return scenario({
    battlefield: [
      { card: WATCHER, controller: 0 },
      { card: MINE, controller: 0 },
      { card: THEIRS, controller: 1 },
      { card: RELIC, controller: 0 },
      { card: THEIR_RELIC, controller: 1 },
    ],
  }).state;
}

function withTurn(state: GameState, patch: Partial<TurnState>): GameState {
  return { ...state, turn: { ...state.turn, ...patch } };
}

function holds(state: GameState, condition: Condition, controller: PlayerId = 0): boolean {
  return conditionHolds(
    { state, battlefield: state.battlefield, map: derivedCharacteristics(state) },
    condition,
    oidOf(state, WATCHER.name),
    controller,
  );
}

function leave(state: GameState, name: string, to: 'graveyard' | 'exile' | 'hand'): GameState {
  return moveObject(beginTrace(state), oidOf(state, name), to).state;
}

describe('Raid: you attacked this turn', () => {
  it('is false before any attack and true only for the seat that attacked', () => {
    const start = board();
    expect(holds(start, RAID, 0)).toBe(false);
    expect(holds(start, RAID, 1)).toBe(false);
    const attacked = withTurn(start, { playersWhoAttackedWithCreatureThisTurn: [1] });
    expect(holds(attacked, RAID, 1)).toBe(true);
    expect(holds(attacked, RAID, 0)).toBe(false);
  });

  it('is false again after the turn is cleaned up', () => {
    const attacked = withTurn(board(), { playersWhoAttackedWithCreatureThisTurn: [0] });
    expect(holds(attacked, RAID, 0)).toBe(true);
    expect(holds(cleanupTurnEffects(beginTrace(attacked)).state, RAID, 0)).toBe(false);
  });
});

describe('Morbid: a creature died this turn', () => {
  it('is false at turn start and true after any creature dies, whoever controlled it', () => {
    const start = board();
    expect(holds(start, MORBID)).toBe(false);
    expect(holds(leave(start, THEIRS.name, 'graveyard'), MORBID, 0)).toBe(true);
    expect(holds(leave(start, MINE.name, 'graveyard'), MORBID, 1)).toBe(true);
  });

  it('is false when a noncreature permanent dies', () => {
    expect(holds(leave(board(), RELIC.name, 'graveyard'), MORBID)).toBe(false);
  });

  it('is false when a creature leaves without going to a graveyard (CR 700.4)', () => {
    expect(holds(leave(board(), MINE.name, 'exile'), MORBID)).toBe(false);
    expect(holds(leave(board(), MINE.name, 'hand'), MORBID)).toBe(false);
  });

  it('is false again after the turn is cleaned up', () => {
    const died = leave(board(), MINE.name, 'graveyard');
    expect(holds(cleanupTurnEffects(beginTrace(died)).state, MORBID)).toBe(false);
  });
});

describe('Revolt: a permanent you controlled left the battlefield this turn', () => {
  it('counts a permanent of any type leaving to any zone', () => {
    const start = board();
    expect(holds(start, REVOLT, 0)).toBe(false);
    expect(holds(leave(start, RELIC.name, 'hand'), REVOLT, 0)).toBe(true);
    expect(holds(leave(start, MINE.name, 'exile'), REVOLT, 0)).toBe(true);
    expect(holds(leave(start, MINE.name, 'graveyard'), REVOLT, 0)).toBe(true);
  });

  it('ignores permanents the opponent controlled', () => {
    const after = leave(board(), THEIR_RELIC.name, 'graveyard');
    expect(holds(after, REVOLT, 0)).toBe(false);
    expect(holds(after, REVOLT, 1)).toBe(true);
  });

  it('uses the controller at the moment of leaving, not the owner', () => {
    const start = board();
    const stolen = withContinuous(start, [controlledBy(onlyObject(oidOf(start, MINE.name)), 1)]);
    const after = leave(stolen, MINE.name, 'graveyard');
    expect(holds(after, REVOLT, 1)).toBe(true);
    expect(holds(after, REVOLT, 0)).toBe(false);
  });

  it('is false when a card leaves a zone other than the battlefield', () => {
    const state = scenario({
      battlefield: [{ card: WATCHER, controller: 0 }],
      graveyards: [[MINE], []],
    }).state;
    const inGraveyard = state.players[0].graveyard[0];
    if (inGraveyard === undefined) throw new Error('graveyard card missing');
    const exiled = moveObject(beginTrace(state), inGraveyard, 'exile').state;
    expect(holds(exiled, REVOLT, 0)).toBe(false);
  });

  it('is false again after the turn is cleaned up', () => {
    const left = leave(board(), RELIC.name, 'graveyard');
    expect(holds(cleanupTurnEffects(beginTrace(left)).state, REVOLT, 0)).toBe(false);
  });
});

describe('turn-history conditions as intervening-if triggers (CR 603.4)', () => {
  const EVENING = parseCard({
    kind: 'enchantment',
    id: 'history-evening-kernel',
    name: 'History Evening',
    rarity: 'rare',
    set: { code: 'TST', collectorNumber: 901 },
    manaCost: { generic: 1 },
    colors: [],
    abilities: [
      {
        kind: 'triggered',
        condition: 'beginningOfYourEndStep',
        interveningIf: RAID,
        effects: [{ kind: 'gainLife', amount: 3, target: { kind: 'noTarget' } }],
      },
    ],
  });

  function endStepTriggers(state: GameState): ReturnType<typeof collectTriggers> {
    const event = { type: 'stepBegan', turn: state.turn.number, step: 'end', active: 0 } as const;
    const trace: Trace = { state, events: [event], eventStates: [state] };
    return collectTriggers(trace, 0);
  }

  function position(): GameState {
    return scenario({ battlefield: [{ card: EVENING, controller: 0 }] }).state;
  }

  it('does not trigger without an attack and gains 3 life after one', () => {
    expect(endStepTriggers(position())).toEqual([]);
    const attacked = withTurn(position(), { playersWhoAttackedWithCreatureThisTurn: [0] });
    const triggers = endStepTriggers(attacked);
    expect(triggers).toHaveLength(1);
    const done = resolveTop(putTriggersOnStack(beginTrace(attacked), triggers));
    expect(done.state.players[0].life).toBe(attacked.players[0].life + 3);
  });

  it('does not trigger when only the opponent attacked', () => {
    const state = withTurn(position(), { playersWhoAttackedWithCreatureThisTurn: [1] });
    expect(endStepTriggers(state)).toEqual([]);
  });
});
