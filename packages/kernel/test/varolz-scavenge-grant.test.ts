import { describe, expect, it } from 'vitest';
import { parseCard } from '@mtg/dsl';
import {
  legalActions,
  moveObject,
  beginTrace,
  pendingDecision,
  powerOf,
  reduce,
  scenario,
  type Action,
  type GameState,
  type ObjectId,
  lookupObject,
} from '@mtg/kernel';
import { creature, FOREST, instant, lands } from './cards';
const SMITE = instant('Smite', [{ kind: 'destroyPermanent', target: { kind: 'targetCreature' } }], {
  generic: 1,
});

const VAROLZ = parseCard({
  kind: 'creature',
  id: 'dgm-varolz-kernel',
  name: 'Varolz, the Scar-Striped',
  rarity: 'rare',
  set: { code: 'DGM', collectorNumber: 105 },
  manaCost: { generic: 1, B: 1, G: 1 },
  colors: ['B', 'G'],
  supertypes: ['legendary'],
  subtypes: ['Troll', 'Warrior'],
  power: 2,
  toughness: 2,
  abilities: [
    { kind: 'staticGameRule', rule: 'graveyardCreatureCardsHaveScavenge' },
    {
      kind: 'activated',
      cost: {
        mana: {},
        tapSelf: false,
        sacrificeMatching: { count: 1, filter: { cardTypes: ['creature'] }, excludeSource: true },
      },
      effects: [],
      regenerateSelf: true,
      printedSourceReference: 'cardNameBeforeComma',
    },
  ],
});

const FALLEN = creature('Fallen Brute', 3, 3, { cost: { generic: 1, G: 1 } });
const ENEMY_FALLEN = creature('Enemy Fallen', 4, 4, { cost: { generic: 1, G: 1 } });
const SPELL = instant('Spent Spell', [{ kind: 'gainLife', amount: 1, target: { kind: 'noTarget' } }], {
  generic: 1,
});
const HOST = creature('Counter Host', 1, 1, { cost: { generic: 1 } });

type Activation = Extract<Action, { type: 'activateAbility' }>;

function opened(forests: number): GameState {
  return scenario({
    battlefield: [
      { card: VAROLZ, controller: 0 },
      { card: HOST, controller: 0 },
      ...lands(FOREST, forests).map((card) => ({ card, controller: 0 as const })),
    ],
    graveyards: [[FALLEN, SPELL], [ENEMY_FALLEN]],
  }).state;
}

function graveyardOid(state: GameState, player: 0 | 1, name: string): ObjectId {
  const oid = state.players[player].graveyard.find(
    (candidate) => lookupObject(state.objects, candidate)?.card.name === name,
  );
  if (oid === undefined) throw new Error(`${name} is not in player ${String(player)}'s graveyard`);
  return oid;
}

function activations(state: GameState, oid: ObjectId): readonly Activation[] {
  return legalActions(state).filter(
    (action): action is Activation => action.type === 'activateAbility' && action.oid === oid,
  );
}

describe('Varolz, the Scar-Striped: each creature card in your graveyard has scavenge', () => {
  it('offers scavenge from your graveyard creature cards, for exactly their mana cost', () => {
    const afford = opened(2);
    expect(activations(afford, graveyardOid(afford, 0, 'Fallen Brute'))).toHaveLength(2);
    const short = opened(1);
    expect(activations(short, graveyardOid(short, 0, 'Fallen Brute'))).toHaveLength(0);
  });

  it('grants nothing to noncreature cards or to the other player’s graveyard', () => {
    const state = opened(6);
    expect(activations(state, graveyardOid(state, 0, 'Spent Spell'))).toHaveLength(0);
    expect(activations(state, graveyardOid(state, 1, 'Enemy Fallen'))).toHaveLength(0);
  });

  it('exiles the card and puts counters equal to its power on the target', () => {
    const state = opened(2);
    const source = graveyardOid(state, 0, 'Fallen Brute');
    const action = activations(state, source)[0]!;
    const host = state.battlefield.find(
      (oid) => lookupObject(state.objects, oid)?.card.name === 'Counter Host',
    )!;
    const target = action.targets[0];
    expect(target).toEqual({ kind: 'permanent', oid: expect.any(String) });
    const chosen = { ...action, targets: [{ kind: 'permanent' as const, oid: host }] };
    let current = reduce(state, chosen).state;
    expect(lookupObject(current.objects, source)?.zone).toBe('exile');
    for (let guard = 0; guard < 4 && current.stack.length > 0; guard += 1) {
      const decision = pendingDecision(current);
      if (decision?.kind !== 'priority') break;
      current = reduce(current, { type: 'passPriority', player: decision.player }).state;
    }
    expect(powerOf(current, host)).toBe(4);
  });

  it('stops granting scavenge once Varolz leaves the battlefield', () => {
    const state = opened(6);
    const varolz = state.battlefield.find(
      (oid) => lookupObject(state.objects, oid)?.card.name === VAROLZ.name,
    )!;
    const gone = moveObject(beginTrace(state), varolz, 'graveyard').state;
    expect(activations(gone, graveyardOid(gone, 0, 'Fallen Brute'))).toHaveLength(0);
  });

  it('regenerates after sacrificing another creature, and survives destruction', () => {
    const state = scenario({
      battlefield: [
        { card: VAROLZ, controller: 0 },
        { card: HOST, controller: 0 },
        ...lands(FOREST, 2).map((card) => ({ card, controller: 0 as const })),
      ],
      hands: [[SMITE], []],
    }).state;
    const varolz = state.battlefield.find(
      (oid) => lookupObject(state.objects, oid)?.card.name === VAROLZ.name,
    )!;
    const host = state.battlefield.find(
      (oid) => lookupObject(state.objects, oid)?.card.name === 'Counter Host',
    )!;
    const activation = legalActions(state).find(
      (action): action is Activation =>
        action.type === 'activateAbility' && action.oid === varolz && action.sacrifices.includes(host),
    );
    expect(activation).toBeDefined();
    let current = reduce(state, activation!).state;
    for (let guard = 0; guard < 4 && current.stack.length > 0; guard += 1) {
      const decision = pendingDecision(current);
      if (decision?.kind !== 'priority') break;
      current = reduce(current, { type: 'passPriority', player: decision.player }).state;
    }
    expect(lookupObject(current.objects, host)?.zone).toBe('graveyard');
    const smite = current.players[0].hand[0]!;
    current = reduce(current, {
      type: 'castSpell',
      player: 0,
      oid: smite,
      targets: [{ kind: 'permanent', oid: varolz }],
    }).state;
    for (let guard = 0; guard < 4 && current.stack.length > 0; guard += 1) {
      const decision = pendingDecision(current);
      if (decision?.kind !== 'priority') break;
      current = reduce(current, { type: 'passPriority', player: decision.player }).state;
    }
    expect(lookupObject(current.objects, varolz)?.zone).toBe('battlefield');
  });
});
