import { describe, expect, it } from 'vitest';
import { parseCard, type CardInput } from '@mtg/dsl';
import { collectTriggers, scenario, type Trace } from '@mtg/kernel';
import { creature } from './cards';
import { oidOf } from './helpers';

const WATCHER = parseCard({
  kind: 'creature',
  id: 'explore-watcher',
  name: 'Explore Watcher',
  rarity: 'rare',
  set: { code: 'TST', collectorNumber: 1 },
  manaCost: { generic: 1, G: 1 },
  colors: ['G'],
  power: 1,
  toughness: 1,
  abilities: [
    {
      kind: 'triggered',
      condition: 'structured',
      event: { kind: 'explores', subject: { controller: 'you', filter: { cardTypes: ['creature'] } } },
      effects: [{ kind: 'gainLife', amount: 1, target: { kind: 'noTarget' } }],
    },
  ],
} as unknown as CardInput);

function matches(explorerController: 0 | 1): number {
  const start = scenario({
    battlefield: [
      { card: WATCHER, controller: 0 },
      { card: creature('Explorer', 1, 1), controller: explorerController },
    ],
  }).state;
  const scan: Trace = {
    state: start,
    events: [{ type: 'explored', player: explorerController, oid: oidOf(start, 'Explorer'), land: false }],
    eventStates: [start],
  };
  return collectTriggers(scan, 0).length;
}

describe('whenever a creature you control explores', () => {
  it('fires once for a creature its controller owns that explores', () => {
    expect(matches(0)).toBe(1);
  });

  it('stays silent when an opponent creature explores', () => {
    expect(matches(1)).toBe(0);
  });
});
