/**
 * Regression tests for RTR simulation bot legality bugs:
 * 1. `chooseCardName` must respect nonland legality (e.g. Slaughter Games).
 * 2. `declareAttackers` must trim taxed attacker sets to a payable legal subset
 *    (e.g. Sphere of Safety).
 */
import { describe, expect, it } from 'vitest';
import { basicLand, parseCard } from '@mtg/dsl';
import {
  agentView,
  combatDefenders,
  eligibleAttackers,
  pendingDecision,
  reduce,
  scenario,
  validateAction,
} from '@mtg/kernel';
import { chooseAttackers, DEFAULT_GREEDY_CONFIG, greedyBot, randomBot } from '@mtg/sim';
import { creature } from './cards';

const sphereOfSafety = parseCard({
  kind: 'enchantment',
  id: 'rtr-reg-sphere',
  name: 'Sphere of Safety',
  rarity: 'uncommon',
  set: { code: 'RTR', collectorNumber: 24 },
  manaCost: { generic: 4, W: 1 },
  colors: ['W'],
  abilities: [
    {
      kind: 'staticPlayerRule',
      players: 'eachOpponent',
      rule: 'attackControllerOrPlaneswalkersTaxedByControlledEnchantments',
    },
  ],
});

const extraEnchantment = parseCard({
  kind: 'enchantment',
  id: 'rtr-reg-ench',
  name: 'Pacifism Aura Shell',
  rarity: 'common',
  set: { code: 'RTR', collectorNumber: 25 },
  manaCost: { generic: 1, W: 1 },
  colors: ['W'],
});

const slaughterGames = parseCard({
  kind: 'sorcery',
  id: 'rtr-reg-slaughter-games',
  name: 'Slaughter Games',
  rarity: 'rare',
  set: { code: 'RTR', collectorNumber: 197 },
  manaCost: { generic: 2, B: 1, R: 1 },
  colors: ['B', 'R'],
  cannotBeCountered: true,
  effects: [
    {
      kind: 'nameNonlandCardAndExileMatchingOpponentZones',
      target: { kind: 'targetOpponent' },
    },
  ],
});

function castSlaughterGamesToCardName(
  battlefield: { card: ReturnType<typeof parseCard>; controller: 0 | 1 }[],
) {
  const initial = scenario({
    active: 0,
    step: 'precombatMain',
    hands: [[slaughterGames], []],
    battlefield: [
      { card: basicLand('Swamp', 'RTR', 10), controller: 0 },
      { card: basicLand('Mountain', 'RTR', 11), controller: 0 },
      { card: basicLand('Forest', 'RTR', 12), controller: 0 },
      { card: basicLand('Island', 'RTR', 13), controller: 0 },
      ...battlefield,
    ],
  }).state;
  const spellOid = initial.players[0].hand[0]!;
  let state = reduce(initial, {
    type: 'castSpell',
    player: 0,
    oid: spellOid,
    targets: [{ kind: 'player', player: 1 }],
  }).state;
  state = reduce(state, { type: 'passPriority', player: 0 }).state;
  state = reduce(state, { type: 'passPriority', player: 1 }).state;
  return state;
}

describe('RTR sim bot regressions', () => {
  describe('chooseCardName nonland legality', () => {
    it('greedyBot and randomBot never emit a land name when a nonland card name is required', () => {
      const state = castSlaughterGamesToCardName([{ card: creature('Grizzly Bears', 2, 2), controller: 0 }]);
      const decision = pendingDecision(state);
      expect(decision?.kind).toBe('cardName');
      const view = agentView(state, 0, decision!, 'test-delivery');

      const greedyAction = greedyBot('greedy').decide(view);
      expect(greedyAction.type).toBe('chooseCardName');
      expect(validateAction(state, greedyAction)).toBeNull();
      expect(() => reduce(state, greedyAction)).not.toThrow();
      if (greedyAction.type === 'chooseCardName') {
        expect(greedyAction.name).toBe('Grizzly Bears');
      }

      for (let seed = 0; seed < 16; seed += 1) {
        const randomAction = randomBot('random', `seed-${String(seed)}`).decide(view);
        expect(randomAction.type).toBe('chooseCardName');
        expect(validateAction(state, randomAction)).toBeNull();
        expect(() => reduce(state, randomAction)).not.toThrow();
      }
    });

    it('falls back to a legal nonland name when the chooser only owns lands', () => {
      const state = castSlaughterGamesToCardName([]);
      const decision = pendingDecision(state);
      expect(decision?.kind).toBe('cardName');
      const view = agentView(state, 0, decision!, 'test-delivery');

      const greedyAction = greedyBot('greedy').decide(view);
      expect(validateAction(state, greedyAction)).toBeNull();
      expect(() => reduce(state, greedyAction)).not.toThrow();

      const randomAction = randomBot('random', 'lands-only-7').decide(view);
      expect(validateAction(state, randomAction)).toBeNull();
      expect(() => reduce(state, randomAction)).not.toThrow();
    });
  });

  describe('declareAttackers attack-tax legality', () => {
    it('trims taxed attackers to the highest-value payable subset under Sphere of Safety', () => {
      const state = scenario({
        active: 0,
        step: 'declareAttackers',
        battlefield: [
          { card: creature('Small', 2, 2), controller: 0 },
          { card: creature('Medium', 3, 3), controller: 0 },
          { card: creature('Large', 4, 4), controller: 0 },
          { card: basicLand('Forest', 'RTR', 1), controller: 0 },
          { card: basicLand('Forest', 'RTR', 1), controller: 0 },
          { card: sphereOfSafety, controller: 1 },
          { card: extraEnchantment, controller: 1 },
        ],
      }).state;

      const eligible = eligibleAttackers(state);
      const defenders = combatDefenders(state, 0);
      const chosen = chooseAttackers(state, 0, eligible, DEFAULT_GREEDY_CONFIG, defenders);
      expect(chosen).toHaveLength(1);
      expect(validateAction(state, { type: 'declareAttackers', player: 0, attackers: chosen })).toBeNull();

      const view = agentView(state, 0, pendingDecision(state)!, 'test-delivery');
      const greedyAction = greedyBot('greedy').decide(view);
      expect(greedyAction.type).toBe('declareAttackers');
      expect(validateAction(state, greedyAction)).toBeNull();
      expect(() => reduce(state, greedyAction)).not.toThrow();

      for (let seed = 0; seed < 16; seed += 1) {
        const randomAction = randomBot('random', `seed-${String(seed)}`).decide(view);
        expect(randomAction.type).toBe('declareAttackers');
        expect(validateAction(state, randomAction)).toBeNull();
      }
    });

    it('declares no attackers when attack tax cannot be paid for any creature', () => {
      const state = scenario({
        active: 0,
        step: 'declareAttackers',
        battlefield: [
          { card: creature('Small', 2, 2), controller: 0 },
          { card: creature('Large', 4, 4), controller: 0 },
          { card: sphereOfSafety, controller: 1 },
          { card: extraEnchantment, controller: 1 },
        ],
      }).state;

      const view = agentView(state, 0, pendingDecision(state)!, 'test-delivery');
      const greedyAction = greedyBot('greedy').decide(view);
      expect(greedyAction).toEqual({ type: 'declareAttackers', player: 0, attackers: [] });
      expect(validateAction(state, greedyAction)).toBeNull();
      expect(() => reduce(state, greedyAction)).not.toThrow();

      for (let seed = 0; seed < 16; seed += 1) {
        const randomAction = randomBot('random', `seed-${String(seed)}`).decide(view);
        expect(validateAction(state, randomAction)).toBeNull();
      }
    });
  });
});
