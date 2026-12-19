/**
 * "Its controller creates a 3/3 green Beast creature token" (Beast Within) and
 * "When this creature enters, target opponent creates four 1/1 blue Faerie
 * creature tokens with flying" (Hunted Troll): CR 111.2 makes the player who
 * creates a token its owner, and it enters under that player's control.
 */
import { describe, expect, it } from 'vitest';
import {
  controllerOf,
  lookupObject,
  pendingDecision,
  reduce,
  scenario,
  type GameState,
  type ReduceResult,
} from '@mtg/kernel';
import { FOREST, creature, instant, lands } from './cards';
import { apply, handOidOf, oidOf } from './helpers';

const BEAST = {
  name: 'Beast',
  power: 3,
  toughness: 3,
  colors: ['G' as const],
  subtypes: ['Beast'],
  keywords: [],
};
const FAERIE = {
  name: 'Faerie',
  power: 1,
  toughness: 1,
  colors: ['U' as const],
  subtypes: ['Faerie'],
  keywords: ['flying' as const],
};

const BEAST_WITHIN = instant(
  'Beast Within',
  [
    { kind: 'destroyPermanent', target: { kind: 'targetPermanent' } },
    { kind: 'createToken', count: 1, token: BEAST, target: { kind: 'thatCreaturesController' } },
  ],
  { generic: 2, G: 1 },
);

const HUNTED_TROLL = creature('Hunted Troll', 8, 8, {
  cost: { generic: 1 },
  abilities: [
    {
      kind: 'triggered',
      condition: 'selfEnters',
      effects: [{ kind: 'createToken', count: 4, token: FAERIE, target: { kind: 'targetOpponent' } }],
    },
  ],
});

const OPPOSING_BEAR = creature('Opposing Bear', 2, 2);
const OWN_BEAR = creature('Own Bear', 2, 2);

function resolveAll(from: ReduceResult): ReduceResult {
  let current = from;
  for (let guard = 0; guard < 30 && current.state.stack.length > 0; guard += 1) {
    const decision = pendingDecision(current.state);
    if (decision?.kind === 'triggerTargets') {
      current = apply(current, {
        type: 'chooseTriggerTargets',
        player: 0,
        oid: decision.oid,
        targets: [{ kind: 'player', player: 1 }],
      });
      continue;
    }
    if (decision?.kind !== 'priority') throw new Error(`paused at ${decision?.kind ?? 'none'}`);
    current = apply(current, { type: 'passPriority', player: decision.player });
  }
  return current;
}

function tokensNamed(state: GameState, name: string) {
  return state.battlefield.flatMap((oid) => {
    const object = lookupObject(state.objects, oid);
    return object?.token === true && object.card.name === name
      ? [{ owner: object.owner, controller: controllerOf(state, oid) }]
      : [];
  });
}

function castBeastWithin(target: string): GameState {
  const opened = scenario({
    active: 0,
    battlefield: [
      ...lands(FOREST, 3).map((card) => ({ card, controller: 0 as const })),
      { card: OPPOSING_BEAR, controller: 1 },
      { card: OWN_BEAR, controller: 0 },
    ],
    hands: [[BEAST_WITHIN], []],
  });
  const cast = reduce(opened.state, {
    type: 'castSpell',
    player: 0,
    oid: handOidOf(opened.state, 0, 'Beast Within'),
    targets: [{ kind: 'permanent', oid: oidOf(opened.state, target) }, null],
  });
  return resolveAll(cast).state;
}

describe('a token created for another player', () => {
  it("gives the token to the destroyed permanent's controller, who owns it", () => {
    const after = castBeastWithin('Opposing Bear');
    expect(tokensNamed(after, 'Beast')).toEqual([{ owner: 1, controller: 1 }]);
    expect(after.battlefield.some((oid) => lookupObject(after.objects, oid)?.card.name === 'Opposing Bear')).toBe(
      false,
    );
  });

  it('gives the token to the caster when the caster destroyed their own permanent', () => {
    const after = castBeastWithin('Own Bear');
    expect(tokensNamed(after, 'Beast')).toEqual([{ owner: 0, controller: 0 }]);
  });

  it('gives all four Faerie tokens to the targeted opponent and none to the controller', () => {
    const opened = scenario({
      active: 0,
      battlefield: lands(FOREST, 1).map((card) => ({ card, controller: 0 as const })),
      hands: [[HUNTED_TROLL], []],
    });
    const cast = reduce(opened.state, {
      type: 'castSpell',
      player: 0,
      oid: handOidOf(opened.state, 0, 'Hunted Troll'),
      targets: [],
    });
    const after = resolveAll(cast).state;
    expect(tokensNamed(after, 'Faerie')).toEqual(Array(4).fill({ owner: 1, controller: 1 }));
  });
});
