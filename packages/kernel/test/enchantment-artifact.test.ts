import { describe, expect, it } from 'vitest';
import { parseCard, type CardInput } from '@mtg/dsl';
import { lookupObject, playerOf, reduce, reduceAll, scenario } from '@mtg/kernel';
import { PLAINS, sorcery } from './cards';
import { oidOf } from './helpers';

const TOTEM = parseCard({
  kind: 'enchantment',
  id: 'enchantment-artifact-kernel',
  name: 'Kernel Totem',
  rarity: 'rare',
  set: { code: 'TST', collectorNumber: 2 },
  manaCost: { generic: 2, W: 1 },
  colors: ['W'],
  supertypes: ['legendary'],
  artifact: true,
} as unknown as CardInput);
const SMASH = sorcery(
  'Artifact Smash',
  [{ kind: 'destroyPermanent', target: { kind: 'targetPermanent', filter: { cardTypes: ['artifact'] } } }],
  { W: 1 },
);

describe('an enchantment artifact', () => {
  it('is a legal target for "destroy target artifact" and is destroyed by it', () => {
    const start = scenario({
      battlefield: [
        { card: PLAINS, controller: 0 },
        { card: TOTEM, controller: 1 },
      ],
      hands: [[SMASH], []],
    }).state;
    const totem = oidOf(start, TOTEM.name);
    const cast = reduce(start, {
      type: 'castSpell',
      player: 0,
      oid: playerOf(start, 0).hand[0] ?? '',
      targets: [{ kind: 'permanent', oid: totem }],
    });
    const done = reduceAll(cast.state, [
      { type: 'passPriority', player: 0 },
      { type: 'passPriority', player: 1 },
    ]).state;
    expect(lookupObject(done.objects, totem)?.zone).toBe('graveyard');
  });
});
