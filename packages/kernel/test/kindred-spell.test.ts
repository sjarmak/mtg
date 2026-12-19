import { describe, expect, it } from 'vitest';
import { parseCard, type CardInput } from '@mtg/dsl';
import { lookupObject, playerOf, reduce, reduceAll, scenario } from '@mtg/kernel';
import { PLAINS } from './cards';

const KINDRED = parseCard({
  kind: 'instant',
  id: 'kindred-kernel',
  name: 'Kindred Bolt',
  rarity: 'rare',
  set: { code: 'TST', collectorNumber: 2 },
  manaCost: { W: 1 },
  colors: ['W'],
  kindred: true,
  subtypes: ['Goblin'],
  effects: [{ kind: 'gainLife', amount: 3, target: { kind: 'noTarget' } }],
} as unknown as CardInput);

describe('a Kindred instant (CR 205.2)', () => {
  it("is cast and resolved like any instant, then goes to its owner's graveyard", () => {
    const start = scenario({ battlefield: [{ card: PLAINS, controller: 0 }], hands: [[KINDRED], []] }).state;
    const oid = playerOf(start, 0).hand[0] ?? '';
    const cast = reduce(start, { type: 'castSpell', player: 0, oid, targets: [null] });
    const done = reduceAll(cast.state, [
      { type: 'passPriority', player: 0 },
      { type: 'passPriority', player: 1 },
    ]).state;
    expect(playerOf(done, 0).life).toBe(playerOf(start, 0).life + 3);
    expect(lookupObject(done.objects, oid)?.zone).toBe('graveyard');
  });
});
