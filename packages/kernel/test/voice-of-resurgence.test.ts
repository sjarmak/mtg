import { describe, expect, it } from 'vitest';
import { parseCard } from '@mtg/dsl';
import {
  legalActions,
  lookupObject,
  powerOf,
  reduce,
  reduceAll,
  scenario,
  toughnessOf,
  type GameState,
} from '@mtg/kernel';
import { creature, instant, MOUNTAIN } from './cards';
import { oidOf } from './helpers';

const token = {
  name: 'Elemental',
  colors: ['G', 'W'],
  subtypes: ['Elemental'],
  power: 0,
  toughness: 0,
  keywords: [],
  quoteAbilities: true,
  inlineQuotedAbilities: true,
  characteristicPowerToughness: { kind: 'creaturesYouControl' },
};
const make = { kind: 'createToken', count: 1, token };
const VOICE = parseCard({
  kind: 'creature',
  id: 'tst-voice-k',
  name: 'Voice Probe',
  rarity: 'rare',
  set: { code: 'TST', collectorNumber: 1 },
  manaCost: { G: 1, W: 1 },
  colors: ['G', 'W'],
  subtypes: ['Elemental'],
  power: 2,
  toughness: 2,
  abilities: [
    {
      kind: 'triggered',
      condition: 'structured',
      event: { kind: 'casts', subject: { controller: 'opponent', filter: {} } },
      interveningIf: { kind: 'duringYourTurn' },
      printedAlsoWhenSelfDies: true,
      effects: [make],
    },
    { kind: 'triggered', condition: 'selfDies', effects: [make] },
  ],
} as never);

function elementals(state: GameState) {
  return state.battlefield.filter((oid) => lookupObject(state.objects, oid)?.card.name === 'Elemental');
}

describe('Voice of Resurgence', () => {
  it('makes a token whose size counts its controller creatures when Voice dies', () => {
    const start = scenario({
      battlefield: [
        { card: MOUNTAIN, controller: 1 },
        { card: VOICE, controller: 0 },
        { card: creature('Friend A', 1, 1), controller: 0 },
        { card: creature('Friend B', 1, 1), controller: 0 },
      ],
      hands: [
        [],
        [instant('Zap', [{ kind: 'destroyPermanent', target: { kind: 'targetCreature' } }], { R: 1 })],
      ],
      active: 1,
    });
    const zap = playerHand(start.state);
    const cast = reduce(start.state, {
      type: 'castSpell',
      player: 1,
      oid: zap,
      targets: [{ kind: 'permanent', oid: oidOf(start.state, 'Voice Probe') }],
    });
    const done = reduceAll(cast.state, [
      { type: 'passPriority', player: 1 },
      { type: 'passPriority', player: 0 },
      { type: 'passPriority', player: 1 },
      { type: 'passPriority', player: 0 },
    ]).state;
    const [made] = elementals(done);
    expect(made).toBeDefined();
    expect(powerOf(done, made!)).toBe(3);
    expect(toughnessOf(done, made!)).toBe(3);
    expect(legalActions(done).length).toBeGreaterThan(0);
  });
});

function playerHand(state: GameState): string {
  return state.players[1].hand[0] ?? '';
}
