import { describe, expect, it } from 'vitest';
import type { Card, Effect } from '@mtg/dsl';
import type { Decision, GameSession, GameSetup } from '@mtg/kernel';
import {
  advance,
  choose,
  createSession,
  humanSeat,
  lookupObject,
  replaySession,
  serializeEvents,
  stateFingerprint,
} from '@mtg/kernel';
import { creature, sorcery } from './cards';

const EDICT: Effect = { kind: 'separateIntoPilesSacrifice', target: { kind: 'targetPlayer' } };

function decks(): GameSetup['decks'] {
  const edict: Card = sorcery('Pile Edict', [EDICT], {});
  const bear: Card = creature('Free Bear', 1, 1, { cost: {} });
  return [
    { name: 'edicts', cards: Array.from({ length: 40 }, () => edict) },
    { name: 'bears', cards: Array.from({ length: 40 }, () => bear) },
  ];
}

const SETUP: GameSetup = { seed: 'piles/replay/v0', decks: decks(), maximumTurns: 12 };
const SEATS = [humanSeat('Caster'), humanSeat('Target')] as const;

function nameOf(session: GameSession, oid: string): string | undefined {
  return lookupObject(session.state.objects, oid)?.card.name;
}

function pick(session: GameSession, decision: Decision, pileTurn: number): number {
  const fallback = decision.options.findIndex((option) => option.type !== 'concede');
  switch (decision.kind) {
    case 'mulligan':
      return decision.options.findIndex((option) => option.type === 'keepHand');
    case 'priority': {
      const opponentCount = session.state.battlefield.filter(
        (oid) => lookupObject(session.state.objects, oid)?.controller === 1,
      ).length;
      const index = decision.options.findIndex((option) => {
        if (option.type !== 'castSpell') return false;
        const name = nameOf(session, option.oid);
        if (name === 'Pile Edict')
          return opponentCount >= 3 && option.targets[0]?.kind === 'player' && option.targets[0].player === 1;
        return name === 'Free Bear' && decision.player === 1;
      });
      return index >= 0 ? index : decision.options.findIndex((option) => option.type === 'passPriority');
    }
    case 'permanentPiles':
      return decision.phase === 'separate' ? (pileTurn % 2 === 0 ? 0 : 1) : 1;
    case 'declareAttackers':
      return decision.options.findIndex(
        (option) => option.type === 'declareAttackers' && option.attackers.length === 0,
      );
    case 'declareBlockers':
      return decision.options.findIndex(
        (option) => option.type === 'declareBlockers' && option.blocks.length === 0,
      );
    default:
      return fallback;
  }
}

function playUntilSacrificed(): GameSession {
  let session = advance(createSession(SETUP, SEATS));
  let pileTurn = 0;
  let sawChoice = false;
  for (let guard = 0; guard < 4000 && session.pending !== null && session.result === null; guard += 1) {
    const decision = session.pending;
    if (decision.kind === 'permanentPiles') {
      sawChoice = true;
      if (decision.phase === 'separate') pileTurn += 1;
    }
    const index = pick(session, decision, pileTurn);
    if (index < 0) throw new Error(`no scripted answer for ${decision.kind}`);
    session = choose(session, index);
    if (sawChoice && session.pending?.kind !== 'permanentPiles') return session;
  }
  throw new Error('the game never reached a pile decision');
}

describe('a pile separation replays from its recorded choices', () => {
  it('records every pile answer as an integer index, never an action', () => {
    const played = playUntilSacrificed();
    expect(played.choices.every((choice) => typeof choice === 'number')).toBe(true);
  });

  it('replays to the same state, events and choices (CR 700.3 inside replaySession)', () => {
    const played = playUntilSacrificed();
    const replayed = replaySession(SETUP, SEATS, played.choices);
    expect(replayed.choices).toEqual(played.choices);
    expect(stateFingerprint(replayed.state)).toBe(stateFingerprint(played.state));
    expect(serializeEvents(replayed.events)).toBe(serializeEvents(played.events));
  });

  it('replays to the same state when the replay is stopped inside the separation', () => {
    const played = playUntilSacrificed();
    const events = played.events.filter((event) => event.type === 'permanentSacrificed');
    expect(events.length).toBeGreaterThan(0);
    const cut = played.choices.slice(0, -2);
    const halfway = replaySession(SETUP, SEATS, cut);
    expect(halfway.pending?.kind).toBe('permanentPiles');
    const finished = choose(
      choose(halfway, played.choices.at(-2) as number),
      played.choices.at(-1) as number,
    );
    expect(stateFingerprint(finished.state)).toBe(stateFingerprint(played.state));
  });
});
