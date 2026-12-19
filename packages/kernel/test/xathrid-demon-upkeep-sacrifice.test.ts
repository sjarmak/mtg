/**
 * Xathrid Demon (M10): "At the beginning of your upkeep, sacrifice a creature other
 * than this creature, then each opponent loses life equal to the sacrificed
 * creature's power. If you can't sacrifice a creature, tap this creature and you
 * lose 7 life."
 *
 * CR 701.17c has a player who cannot sacrifice simply not do it, which is what the
 * "if you can't" clause reads. CR 608.2h reads the power the sacrificed creature
 * last had on the battlefield, counters included. Every expectation is worked out
 * from the printed text and those rules.
 */
import { describe, expect, it } from 'vitest';
import { parseCard } from '@mtg/dsl';
import type { Card } from '@mtg/dsl';
import {
  beginTrace,
  collectTriggers,
  eventsOfType,
  pendingDecision,
  placeCounters,
  putTriggersOnStack,
  reduce,
  resolveTop,
  scenario,
  lookupObject,
} from '@mtg/kernel';
import type { GameState, PlayerId, Trace } from '@mtg/kernel';
import { artifact, creature } from './cards';
import { oidOf } from './helpers';

const DEMON: Card = parseCard({
  kind: 'creature',
  id: 'm10-xathrid-demon-kernel',
  name: 'Xathrid Demon',
  rarity: 'mythic',
  set: { code: 'M10', collectorNumber: 1 },
  manaCost: { generic: 3, B: 3 },
  colors: ['B'],
  subtypes: ['Demon'],
  keywords: ['flying', 'trample'],
  keywordAbilities: [],
  power: 7,
  toughness: 7,
  abilities: [
    {
      kind: 'triggered',
      condition: 'beginningOfYourUpkeep',
      printedSourceReference: 'thisCreature',
      effects: [
        {
          kind: 'sacrificePermanent',
          target: { kind: 'noTarget' },
          excludeSource: true,
          filter: { cardTypes: ['creature'] },
          ifNoneSacrificed: { tapSource: true, loseLife: 7 },
        },
        {
          kind: 'loseLife',
          amount: { kind: 'sacrificedPermanentPowerThisResolution' },
          players: 'eachOpponent',
          target: { kind: 'noTarget' },
        },
      ],
    },
  ],
});

const BEAR = creature('Fodder Bear', 3, 3);
const OX = creature('Fodder Ox', 5, 5);
const ENEMY = creature('Enemy Wolf', 4, 4);
const RELIC = artifact('Fodder Relic');

function upkeep(state: GameState, active: PlayerId = 0): Trace {
  const event = { type: 'stepBegan', turn: state.turn.number, step: 'upkeep', active } as const;
  const triggers = collectTriggers({ state, events: [event], eventStates: [state] }, 0);
  return putTriggersOnStack(beginTrace(state), triggers);
}

function board(permanents: readonly { readonly card: Card; readonly controller: PlayerId }[]): GameState {
  return scenario({ battlefield: [{ card: DEMON, controller: 0 }, ...permanents] }).state;
}

describe('Xathrid Demon at the beginning of its controller upkeep', () => {
  it('sacrifices the only other creature and the opponent loses its power', () => {
    const start = board([{ card: BEAR, controller: 0 }]);
    const done = resolveTop(upkeep(start));
    const demon = oidOf(start, DEMON.name);

    expect(lookupObject(done.state.objects, oidOf(start, BEAR.name))?.zone).toBe('graveyard');
    expect(done.state.players[1].life).toBe(start.players[1].life - 3);
    expect(done.state.players[0].life).toBe(start.players[0].life);
    expect(lookupObject(done.state.objects, demon)?.tapped).toBe(false);
  });

  it('asks which creature to sacrifice, never offers the Demon, and reads the chosen creature', () => {
    const start = board([
      { card: BEAR, controller: 0 },
      { card: OX, controller: 0 },
      { card: ENEMY, controller: 1 },
    ]);
    const asked = resolveTop(upkeep(start));
    const decision = pendingDecision(asked.state);
    if (decision?.kind !== 'permanentSacrifice') throw new Error('no sacrifice choice was offered');

    expect([...decision.permanents].sort()).toEqual([oidOf(start, BEAR.name), oidOf(start, OX.name)].sort());
    const chosen = decision.options.find(
      (option) => option.type === 'sacrificePermanent' && option.oid === oidOf(start, OX.name),
    );
    if (chosen === undefined) throw new Error('the ox was not offered');
    const done = reduce(asked.state, chosen);

    expect(done.state.players[1].life).toBe(start.players[1].life - 5);
    expect(lookupObject(done.state.objects, oidOf(start, BEAR.name))?.zone).toBe('battlefield');
    expect(lookupObject(done.state.objects, oidOf(start, ENEMY.name))?.zone).toBe('battlefield');
  });

  it('reads the power the creature last had, +1/+1 counters included', () => {
    const start = board([{ card: BEAR, controller: 0 }]);
    const grown = placeCounters(beginTrace(start), oidOf(start, BEAR.name), 'plusOnePlusOne', 2);
    const done = resolveTop(upkeep(grown.state));

    // 3 printed + 2 counters = 5 when it was sacrificed.
    expect(done.state.players[1].life).toBe(start.players[1].life - 5);
  });

  it('taps itself and costs its controller 7 life when it is the only creature', () => {
    const start = board([]);
    const done = resolveTop(upkeep(start));
    const demon = oidOf(start, DEMON.name);

    expect(lookupObject(done.state.objects, demon)?.tapped).toBe(true);
    expect(done.state.players[0].life).toBe(start.players[0].life - 7);
    expect(done.state.players[1].life).toBe(start.players[1].life);
    expect(eventsOfType(done.events, 'permanentTapped').map((event) => event.oid)).toContain(demon);
  });

  it('does not count an opponent creature or a noncreature permanent as a creature it could sacrifice', () => {
    const start = board([
      { card: ENEMY, controller: 1 },
      { card: RELIC, controller: 0 },
    ]);
    const done = resolveTop(upkeep(start));

    expect(lookupObject(done.state.objects, oidOf(start, DEMON.name))?.tapped).toBe(true);
    expect(done.state.players[0].life).toBe(start.players[0].life - 7);
    expect(lookupObject(done.state.objects, oidOf(start, ENEMY.name))?.zone).toBe('battlefield');
    expect(lookupObject(done.state.objects, oidOf(start, RELIC.name))?.zone).toBe('battlefield');
  });

  it('does not trigger on the opponent upkeep', () => {
    const start = board([{ card: BEAR, controller: 0 }]);
    const stacked = upkeep(start, 1);

    expect(stacked.state.stack).toEqual([]);
  });
});
