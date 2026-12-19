import { parseCard } from '@mtg/dsl';
import { describe, expect, it } from 'vitest';
import type { GameEvent, GameState, ObjectId, Trace } from '@mtg/kernel';
import {
  beginTrace,
  collectTriggers,
  lookupObject,
  moveObject,
  putTriggersOnStack,
  resolveTop,
  scenario,
} from '@mtg/kernel';
import { creature } from './cards';
import { handOidOf, oidOf } from './helpers';

const NARCOLEPSY = parseCard({
  kind: 'enchantment',
  id: 'test-narcolepsy',
  name: 'Test Narcolepsy',
  rarity: 'uncommon',
  set: { code: 'TST', collectorNumber: 1 },
  manaCost: { generic: 1, U: 1 },
  colors: ['U'],
  subtypes: ['Aura'],
  aura: { enchant: 'creature', modifications: [] },
  abilities: [
    {
      kind: 'triggered',
      condition: 'structured',
      event: { kind: 'phase', step: 'upkeep' },
      interveningIf: { kind: 'enchantedCreatureUntapped' },
      effects: [{ kind: 'tapPermanent', target: { kind: 'enchantedCreature' } }],
    },
  ],
});

const HOST = creature('Sleepy Host', 3, 3);

function board(tapped: boolean): { state: GameState; aura: ObjectId; host: ObjectId } {
  const start = scenario({
    battlefield: [{ card: HOST, controller: 1, tapped }],
    hands: [[NARCOLEPSY], []],
  }).state;
  const aura = handOidOf(start, 0, NARCOLEPSY.name);
  const host = oidOf(start, HOST.name);
  return { state: moveObject(beginTrace(start), aura, 'battlefield', { auraHost: host }).state, aura, host };
}

function upkeep(state: GameState, active: 0 | 1, step: 'upkeep' | 'draw' = 'upkeep') {
  const event: GameEvent = { type: 'stepBegan', turn: state.turn.number, active, step };
  const trace: Trace = { state, events: [event], eventStates: [state] };
  return collectTriggers(trace, 0);
}

describe('Narcolepsy in the kernel', () => {
  it('triggers at every player upkeep and taps an untapped host', () => {
    const { state, aura, host } = board(false);
    for (const active of [0, 1] as const) {
      const fired = upkeep(state, active);
      expect(fired.map(({ sourceOid, controller }) => ({ sourceOid, controller }))).toEqual([
        { sourceOid: aura, controller: 0 },
      ]);
      const resolved = resolveTop(putTriggersOnStack(beginTrace(state), fired));
      expect(lookupObject(resolved.state.objects, host)?.tapped).toBe(true);
    }
  });

  it('does not trigger when the host is already tapped (CR 603.4)', () => {
    const { state } = board(true);
    expect(upkeep(state, 0)).toEqual([]);
    expect(upkeep(state, 1)).toEqual([]);
  });

  it('triggers only at upkeep', () => {
    const { state } = board(false);
    expect(upkeep(state, 1, 'draw')).toEqual([]);
  });

  it('stops triggering once the Aura leaves the battlefield', () => {
    const { state, aura } = board(false);
    const gone = moveObject(beginTrace(state), aura, 'graveyard').state;
    expect(upkeep(gone, 0)).toEqual([]);
  });
});
