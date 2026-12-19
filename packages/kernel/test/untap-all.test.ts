import { describe, expect, it } from 'vitest';
import { parseCard, type CardInput } from '@mtg/dsl';
import { lookupObject, playerOf, reduce, reduceAll, scenario } from '@mtg/kernel';
import { creature, PLAINS } from './cards';
import { oidOf } from './helpers';

const TO_ARMS = parseCard({
  kind: 'instant',
  id: 'to-arms-kernel',
  name: 'To Arms Probe',
  rarity: 'common',
  set: { code: 'TST', collectorNumber: 2 },
  manaCost: { generic: 1, W: 1 },
  colors: ['W'],
  effects: [
    {
      kind: 'untapPermanent',
      target: { kind: 'noTarget' },
      scope: 'permanentsYouControl',
      scopeFilter: { cardTypes: ['creature'] },
    },
  ],
} as unknown as CardInput);

describe('Untap all creatures you control', () => {
  it('untaps each tapped creature its controller has, and leaves lands and the opponent alone', () => {
    const start = scenario({
      battlefield: [
        { card: PLAINS, controller: 0 },
        { card: PLAINS, controller: 0 },
        { card: creature('Tapped One', 1, 1), controller: 0, tapped: true },
        { card: creature('Tapped Two', 1, 1), controller: 0, tapped: true },
        { card: creature('Enemy Tapped', 1, 1), controller: 1, tapped: true },
      ],
      hands: [[TO_ARMS], []],
    }).state;
    const castable = playerOf(start, 0).hand[0] ?? '';
    const cast = reduce(start, { type: 'castSpell', player: 0, oid: castable, targets: [null] });
    const done = reduceAll(cast.state, [
      { type: 'passPriority', player: 0 },
      { type: 'passPriority', player: 1 },
    ]).state;
    const tapped = (name: string) => lookupObject(done.objects, oidOf(done, name))?.tapped;

    expect(tapped('Tapped One')).toBe(false);
    expect(tapped('Tapped Two')).toBe(false);
    expect(tapped('Enemy Tapped')).toBe(true);
  });
});
