import { describe, expect, it } from 'vitest';
import { parseCard, type CardInput } from '@mtg/dsl';
import {
  beginTrace,
  counterCount,
  lookupObject,
  moveObject,
  pendingDecision,
  reduce,
  scenario,
  type ObjectId,
  type PlayerId,
} from '@mtg/kernel';
import { creature, PLAINS } from './cards';
import { oidOf } from './helpers';

const LIBERATOR = parseCard({
  kind: 'creature',
  id: 'tst-revolt-liberator',
  name: 'Revolt Liberator',
  rarity: 'uncommon',
  set: { code: 'TST', collectorNumber: 5 },
  manaCost: { W: 1 },
  colors: ['W'],
  power: 1,
  toughness: 1,
  entryReplacement: {
    kind: 'entersWithCounters',
    counter: 'plusOnePlusOne',
    count: 1,
    onlyIfPermanentLeftThisTurn: true,
    printedAbilityWord: 'Revolt',
  },
} as unknown as CardInput);
const LOSS = creature('Departing Body', 1, 1);

function counters(departureOf: PlayerId | null): number {
  const start = scenario({
    battlefield: [
      { card: PLAINS, controller: 0 },
      { card: LOSS, controller: departureOf ?? 0 },
    ],
    hands: [[LIBERATOR], []],
  });
  let state = start.state;
  if (departureOf !== null) {
    state = moveObject(beginTrace(state), oidOf(state, LOSS.name), 'graveyard').state;
  }
  const oid = state.players[0].hand[0]!;
  let current = reduce(state, { type: 'castSpell', player: 0, oid, targets: [] });
  for (let i = 0; i < 6 && current.state.stack.length > 0; i += 1) {
    const d = pendingDecision(current.state)!;
    current = reduce(current.state, { type: 'passPriority', player: d.player });
  }
  const entered = lookupObject(current.state.objects, oid as ObjectId)!;
  expect(entered.zone).toBe('battlefield');
  return counterCount(entered.counters, 'plusOnePlusOne');
}

describe('Revolt entry counter (CR 614.1c, 700.4)', () => {
  it('enters with no counter when nothing left the battlefield this turn', () => {
    expect(counters(null)).toBe(0);
  });
  it('enters with a counter when its controller lost a permanent this turn', () => {
    expect(counters(0)).toBe(1);
  });
  it('ignores a permanent that left under the opponent control', () => {
    const start = scenario({
      battlefield: [
        { card: PLAINS, controller: 0 },
        { card: LOSS, controller: 1 },
      ],
      hands: [[LIBERATOR], []],
    });
    const state = moveObject(beginTrace(start.state), oidOf(start.state, LOSS.name), 'graveyard').state;
    const oid = state.players[0].hand[0]!;
    let current = reduce(state, { type: 'castSpell', player: 0, oid, targets: [] });
    for (let i = 0; i < 6 && current.state.stack.length > 0; i += 1) {
      const d = pendingDecision(current.state)!;
      current = reduce(current.state, { type: 'passPriority', player: d.player });
    }
    expect(counterCount(lookupObject(current.state.objects, oid)!.counters, 'plusOnePlusOne')).toBe(0);
  });
});
