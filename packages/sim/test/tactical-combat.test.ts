import { describe, expect, it } from 'vitest';
import type { Card, CardInput, Keyword, KeywordAbility } from '@mtg/dsl';
import { parseCard } from '@mtg/dsl';
import type { Action, GameState, ObjectId, PlayerId } from '@mtg/kernel';
import {
  eligibleAttackers,
  lookupObject,
  pendingDecision,
  reduce,
  scenario,
  tableEntries,
  validateAction,
} from '@mtg/kernel';
import { DEFAULT_GREEDY_CONFIG, chooseBlocks, resolveExchange } from '@mtg/sim';
import { attackContext, attackValue, holdBackBlockers } from '../src/policies/attack';
import { assessRace } from '../src/policies/race';
import { creature } from './cards';

const config = DEFAULT_GREEDY_CONFIG;

let fixtureCounter = 1000;

function creatureWithAbilities(
  name: string,
  power: number,
  toughness: number,
  keywords: readonly Keyword[] = [],
  keywordAbilities: readonly KeywordAbility[] = [],
): Card {
  fixtureCounter += 1;
  const input: CardInput = {
    kind: 'creature',
    id: `tst-tc-${fixtureCounter}`,
    name,
    rarity: 'common',
    set: { code: 'TST', collectorNumber: fixtureCounter },
    manaCost: { generic: 2 },
    colors: [],
    keywords: [...keywords],
    keywordAbilities: [...keywordAbilities],
    power,
    toughness,
  };
  return parseCard(input);
}

function byName(state: GameState, name: string): ObjectId {
  for (const [oid, object] of tableEntries(state.objects)) {
    if (object.zone === 'battlefield' && object.card.name === name) return oid;
  }
  throw new Error(`no battlefield object named ${name}`);
}

function attackingPosition(
  attacker: PlayerId,
  attackers: readonly Card[],
  defenders: readonly Card[],
  life: readonly [number, number] = [20, 20],
): GameState {
  const defender: PlayerId = attacker === 0 ? 1 : 0;
  const built = scenario({
    active: attacker,
    step: 'declareAttackers',
    life,
    battlefield: [
      ...attackers.map((card) => ({ card, controller: attacker })),
      ...defenders.map((card) => ({ card, controller: defender })),
    ],
  });
  const declaration: Action = {
    type: 'declareAttackers',
    player: attacker,
    attackers: attackers.map((card) => ({
      oid: byName(built.state, card.name),
      defender,
    })),
  };
  let state = reduce(built.state, declaration).state;
  for (let guard = 0; guard < 16; guard += 1) {
    const decision = pendingDecision(state, 1);
    if (decision === null || decision.kind !== 'priority') break;
    state = reduce(state, { type: 'passPriority', player: decision.player }).state;
  }
  return state;
}

function blockNames(state: GameState, me: PlayerId): readonly { blocker: string; attacker: string }[] {
  const decision = pendingDecision(state, 1);
  if (decision === null || decision.kind !== 'declareBlockers') {
    throw new Error(`expected declareBlockers decision, got ${decision?.kind ?? 'none'}`);
  }
  const blocks = chooseBlocks(state, me, decision.attackers, decision.eligible, config);
  expect(validateAction(state, { type: 'declareBlockers', player: me, blocks })).toBeNull();
  const nameOf = (oid: ObjectId): string => lookupObject(state.objects, oid)?.card.name ?? '?';
  return blocks.map((block) => ({ blocker: nameOf(block.blocker), attacker: nameOf(block.attacker) }));
}

describe('tactical combat fixes', () => {
  describe('block policy: zero-risk free bounce blocks while winning', () => {
    it('takes a zero-risk free bounce block even when winning the race', () => {
      const state = attackingPosition(
        1,
        [creature('Scout', 1, 3)],
        [creature('Wall', 1, 3), creature('Closer', 5, 5)],
        [20, 10],
      );
      expect(assessRace(state, 0, config.race).winning).toBe(true);
      const blocks = blockNames(state, 0);
      expect(blocks).toHaveLength(1);
      expect(blocks[0]?.attacker).toBe('Scout');
    });

    it('still declines an even trade when winning the race', () => {
      const state = attackingPosition(
        1,
        [creature('Raider', 3, 3)],
        [creature('Bear', 3, 3), creature('Closer', 5, 5)],
        [20, 8],
      );
      expect(assessRace(state, 0, config.race).winning).toBe(true);
      // Bear vs Raider is an even trade (blockerDies = true, value = 1.5 < 1.75).
      // Closer kills Raider and survives, so let's test with only Bear as an untapped blocker.
      const tappedCloser = scenario({
        active: 1,
        step: 'declareAttackers',
        life: [20, 8],
        battlefield: [
          { card: creature('Raider', 3, 3), controller: 1 },
          { card: creature('Bear', 3, 3), controller: 0 },
          { card: creature('Closer', 5, 5), controller: 0, tapped: true },
        ],
      });
      let s = reduce(tappedCloser.state, {
        type: 'declareAttackers',
        player: 1,
        attackers: [{ oid: byName(tappedCloser.state, 'Raider'), defender: 0 }],
      }).state;
      for (let guard = 0; guard < 16; guard += 1) {
        const decision = pendingDecision(s, 1);
        if (decision === null || decision.kind !== 'priority') break;
        s = reduce(s, { type: 'passPriority', player: decision.player }).state;
      }
      expect(assessRace(s, 0, config.race).winning).toBe(true);
      expect(blockNames(s, 0)).toEqual([]);
    });

    it('prefers a surviving free bounce blocker over a declining trade when winning', () => {
      const state = attackingPosition(
        1,
        [creature('Raider', 3, 3)],
        [creature('Bear', 3, 3), creature('Sentinel', 1, 5), creature('Closer', 4, 4)],
        [20, 8],
      );
      // Tap Closer so only Bear (trade, dies) and Sentinel (free bounce, survives) can block.
      const closerOid = byName(state, 'Closer');
      const closerObj = lookupObject(state.objects, closerOid);
      if (closerObj === undefined) throw new Error('missing Closer');
      const decision = pendingDecision(state, 1);
      if (decision?.kind !== 'declareBlockers') throw new Error('expected declareBlockers');
      const eligible = decision.eligible.filter((oid) => oid !== closerOid);
      const blocks = chooseBlocks(state, 0, decision.attackers, eligible, config);
      expect(blocks.map((b) => lookupObject(state.objects, b.blocker)?.card.name)).toEqual(['Sentinel']);
    });
  });

  describe('resolveExchange: doubleStrike and indestructible', () => {
    it('resolves double strike dealing first-strike and regular damage across two steps', () => {
      const { state } = scenario({
        active: 0,
        step: 'declareAttackers',
        battlefield: [
          { card: creatureWithAbilities('Duelist', 2, 2, [], [{ kind: 'doubleStrike' }]), controller: 0 },
          { card: creature('Brute', 3, 3), controller: 1 },
          { card: creature('Glass', 4, 2), controller: 1 },
        ],
      });
      // 2/2 double strike vs 3/3: step 1 deals 2 (survives), step 2 deals 2 more (4 >= 3) & takes 3 back -> both die.
      expect(resolveExchange(state, byName(state, 'Duelist'), byName(state, 'Brute'))).toEqual({
        attackerDies: true,
        blockerDies: true,
      });
      // 2/2 double strike vs 4/2: step 1 deals 2 (>= 2, kills Glass), so Duelist survives.
      expect(resolveExchange(state, byName(state, 'Duelist'), byName(state, 'Glass'))).toEqual({
        attackerDies: false,
        blockerDies: true,
      });
    });

    it('honors deathtouch in the first-strike step of double strike', () => {
      const { state } = scenario({
        active: 0,
        step: 'declareAttackers',
        battlefield: [
          {
            card: creatureWithAbilities('Assassin', 1, 1, ['deathtouch'], [{ kind: 'doubleStrike' }]),
            controller: 0,
          },
          { card: creature('Colossus', 5, 5), controller: 1 },
        ],
      });
      expect(resolveExchange(state, byName(state, 'Assassin'), byName(state, 'Colossus'))).toEqual({
        attackerDies: false,
        blockerDies: true,
      });
    });

    it('resolves double strike vs first strike across both steps', () => {
      const { state } = scenario({
        active: 0,
        step: 'declareAttackers',
        battlefield: [
          { card: creatureWithAbilities('Duelist', 2, 3, [], [{ kind: 'doubleStrike' }]), controller: 0 },
          { card: creature('Knight', 2, 3, ['firstStrike']), controller: 1 },
        ],
      });
      // Both deal 2 in step 1 (survive); Duelist deals 2 more in step 2 (4 >= 3, kills Knight).
      expect(resolveExchange(state, byName(state, 'Duelist'), byName(state, 'Knight'))).toEqual({
        attackerDies: false,
        blockerDies: true,
      });
    });

    it('never kills an indestructible creature with lethal or deathtouch damage', () => {
      const { state } = scenario({
        active: 0,
        step: 'declareAttackers',
        battlefield: [
          { card: creatureWithAbilities('Titan', 2, 2, [], [{ kind: 'indestructible' }]), controller: 0 },
          { card: creature('Viper', 5, 5, ['deathtouch']), controller: 1 },
          { card: creature('Bear', 2, 2), controller: 1 },
          { card: creatureWithAbilities('Duelist', 2, 2, [], [{ kind: 'doubleStrike' }]), controller: 1 },
        ],
      });
      expect(resolveExchange(state, byName(state, 'Titan'), byName(state, 'Viper'))).toEqual({
        attackerDies: false,
        blockerDies: false,
      });
      expect(resolveExchange(state, byName(state, 'Titan'), byName(state, 'Bear'))).toEqual({
        attackerDies: false,
        blockerDies: true,
      });
      expect(resolveExchange(state, byName(state, 'Duelist'), byName(state, 'Titan'))).toEqual({
        attackerDies: true,
        blockerDies: false,
      });
    });
  });

  describe('attackValue: trample spill damage', () => {
    it('adds trample spill damage when a blocker clears the block bar', () => {
      const { state } = scenario({
        active: 0,
        step: 'declareAttackers',
        battlefield: [
          { card: creature('Trampler', 6, 6, ['trample']), controller: 0 },
          { card: creatureWithAbilities('Wall', 1, 3, [], [{ kind: 'indestructible' }]), controller: 1 },
        ],
      });
      const ctx = attackContext(state, 0, eligibleAttackers(state));
      // Wall absorbs 3 damage (blockValue = 1.5 >= 0.25, clears bar) and survives;
      // 3 damage tramples over to the defender.
      expect(attackValue(ctx, byName(state, 'Trampler'), config)).toBeCloseTo(
        3 * config.attack.unblockedDamageValue,
      );
    });
  });

  describe('holdBackBlockers: vigilance attackers count as home blockers', () => {
    it('includes vigilance attackers in home so other attackers are not needlessly held back', () => {
      const { state } = scenario({
        active: 0,
        step: 'declareAttackers',
        life: [4, 20],
        battlefield: [
          { card: creature('Paladin', 3, 3, ['vigilance']), controller: 0 },
          { card: creature('Scout', 2, 2), controller: 0 },
          { card: creature('Brute', 4, 4), controller: 1 },
        ],
      });
      const eligible = eligibleAttackers(state);
      const ctx = attackContext(state, 0, eligible);
      const kept = holdBackBlockers(ctx, eligible, config);
      // Paladin has vigilance so it stays untapped to block Brute (0 incoming damage < 4 life);
      // Scout does not need to stay home.
      expect(kept).toHaveLength(2);
    });
  });
});
