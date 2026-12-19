import { describe, expect, it } from 'vitest';
import { basicLand, parseCard } from '@mtg/dsl';
import { lookupObject, observeState, pendingDecision, reduce, scenario } from '@mtg/kernel';
import { DEFAULT_GREEDY_CONFIG, scoreTargets } from '../src';
import { answerUnless } from '../src/policies/trigger';

const FOREST = basicLand('Forest', 'TST', 1);

const BOLT = parseCard({
  kind: 'instant',
  id: 'tst-bolt',
  name: 'Bolt',
  rarity: 'common',
  set: { code: 'TST', collectorNumber: 2 },
  manaCost: {},
  colors: [],
  effects: [{ kind: 'dealDamage', amount: 3, target: { kind: 'anyTarget' } }],
});

const PLAIN_CREATURE = parseCard({
  kind: 'creature',
  id: 'tst-plain-bear',
  name: 'Plain Bear',
  rarity: 'common',
  set: { code: 'TST', collectorNumber: 3 },
  manaCost: { generic: 2, G: 1 },
  colors: ['G'],
  power: 3,
  toughness: 3,
});

const WARD_CREATURE = parseCard({
  kind: 'creature',
  id: 'tst-ward-bear',
  name: 'Ward Bear',
  rarity: 'uncommon',
  set: { code: 'TST', collectorNumber: 4 },
  manaCost: { generic: 2, G: 1 },
  colors: ['G'],
  power: 3,
  toughness: 3,
  keywordAbilities: [{ kind: 'ward', mana: { generic: 2 } }],
});

describe('sim Ward awareness', () => {
  it('prefers targeting a non-Ward creature over an identical Ward creature', () => {
    const start = scenario({
      battlefield: [
        { card: PLAIN_CREATURE, controller: 1 },
        { card: WARD_CREATURE, controller: 1 },
      ],
      hands: [[BOLT], []],
    });
    const plainOid = start.state.battlefield.find(
      (oid) => lookupObject(start.state.objects, oid)?.card.name === 'Plain Bear',
    )!;
    const wardOid = start.state.battlefield.find(
      (oid) => lookupObject(start.state.objects, oid)?.card.name === 'Ward Bear',
    )!;

    const plainScore = scoreTargets(
      start.state,
      0,
      BOLT,
      [{ kind: 'permanent', oid: plainOid }],
      DEFAULT_GREEDY_CONFIG.cast,
      DEFAULT_GREEDY_CONFIG.target,
      DEFAULT_GREEDY_CONFIG.race,
    );
    const wardScore = scoreTargets(
      start.state,
      0,
      BOLT,
      [{ kind: 'permanent', oid: wardOid }],
      DEFAULT_GREEDY_CONFIG.cast,
      DEFAULT_GREEDY_CONFIG.target,
      DEFAULT_GREEDY_CONFIG.race,
    );
    expect(plainScore).toBeGreaterThan(wardScore);
  });

  it('pays an affordable Ward {2} cost for a lethal removal spell', () => {
    const start = scenario({
      battlefield: [
        { card: FOREST, controller: 0 },
        { card: FOREST, controller: 0 },
        { card: WARD_CREATURE, controller: 1 },
      ],
      hands: [[BOLT], []],
    });
    const wardOid = start.state.battlefield.find(
      (oid) => lookupObject(start.state.objects, oid)?.card.name === 'Ward Bear',
    )!;
    const boltOid = start.state.players[0].hand[0]!;
    let current = reduce(start.state, {
      type: 'castSpell',
      player: 0,
      oid: boltOid,
      targets: [{ kind: 'permanent', oid: wardOid }],
    });
    while (pendingDecision(current.state)?.kind === 'priority' && current.state.stack.length > 0) {
      const p = pendingDecision(current.state)!;
      current = reduce(current.state, { type: 'passPriority', player: p.player });
    }
    const decision = pendingDecision(current.state);
    if (decision?.kind !== 'unless') throw new Error('expected Ward unless decision');
    const choice = answerUnless(
      {
        state: observeState(current.state, decision.player, 'test/ward-bot.test.ts'),
        player: decision.player,
        decision,
      },
      DEFAULT_GREEDY_CONFIG,
      decision,
    );
    expect(choice.pay).toBe(true);
  });
});
