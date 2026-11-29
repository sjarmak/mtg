/**
 * A counter the face has no mark of its own for still reaches the board.
 *
 * A creature whose trigger puts a charge counter on itself was drawn bare on the
 * live table: `permanentProps` sent only the net +1/+1 count, so every other
 * kind the kernel held was rules state a player could not see.
 */
import { describe, expect, it } from 'vitest';
import { parseCard } from '@mtg/dsl';
import { scenario, setCounterCount, updateObject } from '@mtg/kernel';
import { boardPosition } from '../../src/routes/play/position';

const BOX = parseCard({
  kind: 'artifact',
  id: 'tst-charged-box',
  name: 'Charged Box',
  rarity: 'common',
  set: { code: 'TST', collectorNumber: 1 },
  manaCost: { generic: 2 },
  abilities: [],
});

describe('named counters on the live table', () => {
  it('shows poison on the correct seat from either side of the table', () => {
    const start = scenario({}).state;
    const poisoned = { ...start, players: [start.players[0], { ...start.players[1], poison: 3 }] as const };
    const near = boardPosition(poisoned, 1, ['You', 'Bot']);
    const far = boardPosition(poisoned, 0, ['You', 'Bot']);
    expect(near.you.status.counters).toEqual([{ name: 'poison', amount: 3 }]);
    expect(far.opponent.status.counters).toEqual([{ name: 'poison', amount: 3 }]);
    expect(near.opponent.status.counters).toBeUndefined();
    expect(far.you.status.counters).toBeUndefined();
  });

  it('draws a charge counter by name and keeps +1/+1 counters in the net mark', () => {
    const start = scenario({ battlefield: [{ card: BOX, controller: 0 }] }).state;
    const oid = start.battlefield[0];
    if (oid === undefined) throw new Error('missing box');
    const charged = updateObject(start, oid, (object) => ({
      ...object,
      counters: setCounterCount(setCounterCount(object.counters, 'charge', 1), 'plusOnePlusOne', 2),
    }));

    const box = boardPosition(charged, 0, ['You', 'Bot']).you.battlefield.permanents.find(
      (permanent) => permanent.key === oid,
    );
    expect(box?.namedCounters).toEqual({ charge: 1 });
    expect(box?.counters).toBe(2);
  });
});
