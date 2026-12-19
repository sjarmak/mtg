import { describe, expect, it } from 'vitest';
import { parseCard, type CardInput } from '@mtg/dsl';
import { pendingDecision, scenario, type PlayerId, type ReduceResult } from '@mtg/kernel';
import { creature } from './cards';
import { apply, oidOf } from './helpers';

const GLADIATOR = parseCard({
  kind: 'creature',
  id: 'tst-carnage-gladiator',
  name: 'Carnage Gladiator',
  rarity: 'rare',
  set: { code: 'TST', collectorNumber: 36 },
  manaCost: { generic: 2, B: 1, R: 1 },
  colors: ['B', 'R'],
  power: 3,
  toughness: 3,
  abilities: [
    {
      kind: 'triggered',
      condition: 'structured',
      event: { kind: 'blocks', subject: { filter: { cardTypes: ['creature'] } } },
      effects: [{ kind: 'loseLife', amount: 1, target: { kind: 'triggeringPlayer' } }],
    },
  ],
} as unknown as CardInput);

const ATTACKER = creature('Gladiator Attacker', 2, 2);
const BLOCKER = creature('Gladiator Blocker', 2, 2);

function resolveAll(from: ReduceResult): ReduceResult {
  let current = from;
  for (let guard = 0; guard < 30 && current.state.stack.length > 0; guard += 1) {
    const decision = pendingDecision(current.state);
    if (decision?.kind !== 'priority') throw new Error(`paused at ${decision?.kind ?? 'none'}`);
    current = apply(current, { type: 'passPriority', player: decision.player });
  }
  return current;
}

function lives(gladiatorOwner: PlayerId, attackerOwner: PlayerId): readonly [number, number] {
  const blockerOwner: PlayerId = attackerOwner === 0 ? 1 : 0;
  const opened = scenario({
    active: attackerOwner,
    step: 'declareAttackers',
    battlefield: [
      { card: GLADIATOR, controller: gladiatorOwner, summoningSick: false },
      { card: ATTACKER, controller: attackerOwner, summoningSick: false },
      { card: BLOCKER, controller: blockerOwner, summoningSick: false },
    ],
  });
  let current = apply(opened, {
    type: 'declareAttackers',
    player: attackerOwner,
    attackers: [{ oid: oidOf(opened.state, ATTACKER.name), defender: blockerOwner }],
  });
  for (let guard = 0; guard < 10 && pendingDecision(current.state)?.kind !== 'declareBlockers'; guard += 1) {
    current = apply(current, { type: 'passPriority', player: pendingDecision(current.state)!.player });
  }
  current = apply(current, {
    type: 'declareBlockers',
    player: blockerOwner,
    blocks: [{ blocker: oidOf(current.state, BLOCKER.name), attacker: oidOf(current.state, ATTACKER.name) }],
  });
  const players = resolveAll(current).state.players;
  return [players[0].life, players[1].life];
}

describe('Carnage Gladiator', () => {
  it("makes the opponent lose 1 life when the opponent's creature blocks", () => {
    expect(lives(0, 0)).toEqual([20, 19]);
    expect(lives(1, 1)).toEqual([19, 20]);
  });

  it("makes its own controller lose 1 life when that player's creature blocks", () => {
    expect(lives(0, 1)).toEqual([19, 20]);
    expect(lives(1, 0)).toEqual([20, 19]);
  });
});
