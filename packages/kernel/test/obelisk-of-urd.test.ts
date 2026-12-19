import { describe, expect, it } from 'vitest';
import { parseCard } from '@mtg/dsl';
import {
  legalActions,
  pendingDecision,
  powerOf,
  reduce,
  reduceAll,
  scenario,
  toughnessOf,
  type GameState,
} from '@mtg/kernel';
import { creature, MOUNTAIN } from './cards';
import { oidOf } from './helpers';

const OBELISK = parseCard({
  kind: 'artifact',
  id: 'tst-obelisk',
  name: 'Obelisk Probe',
  rarity: 'rare',
  set: { code: 'TST', collectorNumber: 1 },
  colors: [],
  manaCost: { generic: 1 },
  entryReplacement: { kind: 'chooseCreatureType' },
  abilities: [
    {
      kind: 'static',
      scope: 'creaturesYouControl',
      subtype: null,
      subtypeChosen: true,
      modification: { kind: 'statBonus', power: 2, toughness: 2 },
    },
  ],
} as never);

function enter(type: string): GameState {
  const start = scenario({
    battlefield: [
      { card: MOUNTAIN, controller: 0 },
      { card: creature('Elf A', 1, 1, { subtypes: ['Elf'] }), controller: 0 },
      { card: creature('Elf B', 1, 1, { subtypes: ['Elf'] }), controller: 1 },
      { card: creature('Goblin A', 1, 1, { subtypes: ['Goblin'] }), controller: 0 },
    ],
    hands: [[OBELISK], []],
  });
  const cast = reduceAll(
    reduce(start.state, {
      type: 'castSpell',
      player: 0,
      oid: start.state.players[0].hand[0] ?? '',
      targets: [],
    }).state,
    [
      { type: 'passPriority', player: 0 },
      { type: 'passPriority', player: 1 },
    ],
  ).state;
  const decision = pendingDecision(cast);
  expect(decision?.kind).toBe('entryCreatureType');
  const pick = legalActions(cast).find(
    (a) => a.type === 'chooseEntryCreatureType' && a.creatureType === type,
  );
  if (pick === undefined) throw new Error('type not offered');
  return reduce(cast, pick).state;
}

describe('Obelisk of Urd', () => {
  it('pumps only the chosen type on its controller side', () => {
    const state = enter('Elf');
    expect(powerOf(state, oidOf(state, 'Elf A'))).toBe(3);
    expect(toughnessOf(state, oidOf(state, 'Elf A'))).toBe(3);
    expect(powerOf(state, oidOf(state, 'Goblin A'))).toBe(1);
    expect(powerOf(state, oidOf(state, 'Elf B'))).toBe(1);
  });
});
