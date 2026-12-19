import { describe, expect, it } from 'vitest';
import { eligibleBlockers, scenario } from '@mtg/kernel';
import { creature } from './cards';
import { oidOf } from './helpers';

const BRAWLER = creature('Felhide Brawler', 3, 3, {
  subtypes: ['Minotaur'],
  abilities: [
    {
      kind: 'static',
      scope: 'self',
      subtype: null,
      enabledWhile: { kind: 'controlsNoneOfSubtypes', subtypes: ['Minotaur'], another: true },
      modification: { kind: 'cantBlock' },
    },
  ],
});
const OTHER_MINOTAUR = creature('Other Minotaur', 2, 2, { subtypes: ['Minotaur'] });
const ATTACKER = creature('Attacker', 2, 2, { subtypes: ['Bear'] });
const BEAR = creature('Plain Bear', 2, 2, { subtypes: ['Bear'] });

function blockers(extra: { card: ReturnType<typeof creature>; controller: 0 | 1 }[]) {
  const state = scenario({
    battlefield: [{ card: ATTACKER, controller: 0 }, { card: BRAWLER, controller: 1 }, ...extra],
    active: 0,
    step: 'declareAttackers',
  }).state;
  return { state, list: eligibleBlockers(state) };
}

describe('can block only with another creature of its own type', () => {
  it('cannot block alone, since its own Minotaur type does not count', () => {
    const { state, list } = blockers([]);
    expect(list).not.toContain(oidOf(state, BRAWLER.name));
  });

  it('cannot block when only a non-Minotaur or an opponent Minotaur is present', () => {
    const { state, list } = blockers([
      { card: BEAR, controller: 1 },
      { card: OTHER_MINOTAUR, controller: 0 },
    ]);
    expect(list).not.toContain(oidOf(state, BRAWLER.name));
  });

  it('can block while its controller has another Minotaur', () => {
    const { state, list } = blockers([{ card: OTHER_MINOTAUR, controller: 1 }]);
    expect(list).toContain(oidOf(state, BRAWLER.name));
  });
});
