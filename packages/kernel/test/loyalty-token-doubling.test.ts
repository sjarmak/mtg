import { describe, expect, it } from 'vitest';
import { parseCard } from '@mtg/dsl';
import {
  eventsOfType,
  legalActions,
  lookupObject,
  pendingDecision,
  scenario,
  type ReduceResult,
} from '@mtg/kernel';
import { apply, handOidOf } from './helpers';
import { lands, SWAMP } from './cards';

const base = { rarity: 'common', set: { code: 'TST', collectorNumber: 1 }, manaCost: {} };
const RULE = { kind: 'staticPlayerRule', players: 'controller', rule: 'doubleCreatedTokens' } as const;
const DOUBLER = parseCard({
  ...base,
  kind: 'enchantment',
  id: 'token-doubler',
  name: 'Token Doubler',
  abilities: [RULE],
});
const TOKEN = { name: 'Soldier', power: 1, toughness: 1, colors: ['W'], subtypes: ['Soldier'], keywords: [] };
const SPELL = parseCard({
  ...base,
  kind: 'sorcery',
  id: 'token-doubling-spell',
  name: 'Token Creation',
  effects: [{ kind: 'createToken', count: 3, token: TOKEN }],
});
const COPIER = parseCard({
  ...base,
  kind: 'creature',
  id: 'token-doubling-copy',
  name: 'Token Copier',
  power: 0,
  toughness: 0,
  subtypes: ['Rat'],
  characteristicPowerToughness: { kind: 'controlledSubtype', subtype: 'Rat' },
  abilities: [
    RULE,
    {
      kind: 'activated',
      cost: { mana: { generic: 2, B: 1 }, discard: 1 },
      effects: [{ kind: 'createTokenCopyOfSelf' }],
    },
  ],
});

function resolve(start: ReduceResult) {
  let current = start;
  for (let guard = 0; guard < 8; guard += 1) {
    if (current.state.stack.length === 0) return current;
    const decision = pendingDecision(current.state)!;
    if (decision.kind !== 'priority') throw new Error(`token proof met ${decision.kind}`);
    current = apply(current, { type: 'passPriority', player: decision.player });
  }
  throw new Error('token creation did not resolve');
}

describe('exact controller token doubling', () => {
  it('multiplies each source once for one- and many-token events, never an opponent event', () => {
    for (const seat of [0, 1] as const)
      for (let doublers = 0; doublers <= 3; doublers += 1) {
        for (const owner of [0, 1] as const)
          for (const count of [1, 3]) {
            const spell = parseCard({ ...SPELL, effects: [{ kind: 'createToken', count, token: TOKEN }] });
            const start = scenario({
              active: seat,
              hands: seat === 0 ? [[spell], []] : [[], [spell]],
              battlefield: Array.from({ length: doublers }, () => ({ card: DOUBLER, controller: owner })),
            });
            const cast = apply(start, {
              type: 'castSpell',
              player: seat,
              oid: handOidOf(start.state, seat, SPELL.name),
              targets: [null],
            });
            const done = resolve(cast);
            const expected = owner === seat ? count * 2 ** doublers : count;
            const tokens = done.state.battlefield
              .map((oid) => lookupObject(done.state.objects, oid)!)
              .filter((object) => object.token);
            expect(tokens).toHaveLength(expected);
            expect(
              tokens.every((object) => object.controller === seat && object.card.name === 'Soldier'),
            ).toBe(true);
          }
      }
  });

  it('uses the same replacement for copies and does not let new copied doublers replace their own event', () => {
    const start = scenario({
      hands: [[SPELL], []],
      battlefield: [
        { card: COPIER, controller: 0, summoningSick: false },
        ...lands(SWAMP, 3).map((card) => ({ card, controller: 0 as const })),
      ],
    });
    const action = legalActions(start.state).find((candidate) => candidate.type === 'activateAbility')!;
    const done = resolve(apply(start, action));
    const created = eventsOfType(done.events, 'tokenCreated');
    expect(done.state.battlefield).toHaveLength(6);
    expect(done.state.battlefield.filter((oid) => lookupObject(done.state.objects, oid)!.token)).toHaveLength(
      2,
    );
    expect(created).toHaveLength(2);
  });
});
