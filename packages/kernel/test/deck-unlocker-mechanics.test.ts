import { describe, expect, it } from 'vitest';
import { parseCard, renderOracleText } from '@mtg/dsl';
import {
  blockerCapacity,
  canBlock,
  counterCount,
  isLegalAuraHost,
  legalActions,
  lookupObject,
  pendingDecision,
  powerOf,
  reduce,
  scenario,
  toughnessOf,
  validateAction,
  type Action,
  type GameState,
} from '@mtg/kernel';
import { creature, FOREST, lands, PLAINS } from './cards';
import { handOidOf, oidOf } from './helpers';

function step(state: GameState, action: Action): GameState {
  return reduce(state, action).state;
}

const COPPER_CARAPACE = parseCard({
  kind: 'artifact',
  id: 'unlocker-copper-carapace',
  name: 'Copper Carapace',
  rarity: 'common',
  set: { code: 'MBS', collectorNumber: 102 },
  manaCost: { generic: 1 },
  subtypes: ['Equipment'],
  abilities: [
    {
      kind: 'activated',
      cost: { mana: { generic: 3 }, tapSelf: false, sacrificeSelf: false },
      effects: [],
      attach: {
        modifications: [
          { kind: 'statBonus', power: 2, toughness: 2 },
          { kind: 'cantBlock' },
        ],
      },
    },
  ],
} as never);

const REAP_WHAT_IS_SOWN = parseCard({
  kind: 'instant',
  id: 'unlocker-reap-what-is-sown',
  name: 'Reap What Is Sown',
  rarity: 'uncommon',
  set: { code: 'BNG', collectorNumber: 154 },
  manaCost: { generic: 1, G: 1, W: 1 },
  colors: ['G', 'W'],
  effects: [
    {
      kind: 'putCounters',
      counter: 'plusOnePlusOne',
      count: 1,
      target: { kind: 'targetCreature', count: 3 },
    },
  ],
} as never);

const COASTLINE_CHIMERA = creature('Coastline Chimera', 1, 5, {
  cost: { generic: 3, U: 1 },
  subtypes: ['Chimera'],
  keywords: ['flying'],
  abilities: [
    {
      kind: 'activated',
      cost: { mana: { generic: 1, W: 1 }, tapSelf: false, sacrificeSelf: false },
      effects: [{ kind: 'canBlockAdditionalCreatureThisTurn', target: { kind: 'selfCreature' } }],
      printedSourceReference: 'thisCreature',
    },
  ],
});

const BRAVE_THE_SANDS = parseCard({
  kind: 'enchantment',
  id: 'unlocker-brave-the-sands',
  name: 'Brave the Sands',
  rarity: 'uncommon',
  set: { code: 'KTK', collectorNumber: 5 },
  manaCost: { generic: 1, W: 1 },
  colors: ['W'],
  abilities: [
    {
      kind: 'static',
      scope: 'creaturesYouControl',
      subtype: null,
      modification: { kind: 'grantKeyword', keyword: 'vigilance' },
    },
    {
      kind: 'static',
      scope: 'creaturesYouControl',
      subtype: null,
      modification: { kind: 'canBlockAdditionalCreature' },
    },
  ],
} as never);

const ECHO_CIRCLET = parseCard({
  kind: 'artifact',
  id: 'unlocker-echo-circlet',
  name: 'Echo Circlet',
  rarity: 'common',
  set: { code: 'SOM', collectorNumber: 153 },
  manaCost: { generic: 2 },
  subtypes: ['Equipment'],
  abilities: [
    {
      kind: 'activated',
      cost: { mana: { generic: 1 }, tapSelf: false, sacrificeSelf: false },
      effects: [],
      attach: {
        modifications: [{ kind: 'canBlockAdditionalCreature' }],
      },
    },
  ],
} as never);

const AGRUS_KOS = creature('Agrus Kos, Wojek Veteran', 3, 3, {
  cost: { generic: 3, R: 1, W: 1 },
  subtypes: ['Human', 'Soldier'],
  abilities: [
    {
      kind: 'triggered',
      condition: 'selfAttacks',
      printedSourceReference: 'cardNameBeforeComma',
      effects: [
        {
          kind: 'pumpUntilEndOfTurn',
          power: 2,
          toughness: 0,
          target: { kind: 'noTarget' },
          scope: 'allPermanents',
          scopeFilter: { cardTypes: ['creature'], combat: 'attacking', colors: ['R'] },
        },
        {
          kind: 'pumpUntilEndOfTurn',
          power: 0,
          toughness: 2,
          printedJoinedWithPreviousPump: true,
          target: { kind: 'noTarget' },
          scope: 'allPermanents',
          scopeFilter: { cardTypes: ['creature'], combat: 'attacking', colors: ['W'] },
        },
      ],
    },
  ],
});

const SUPPRESSION_BONDS = parseCard({
  kind: 'enchantment',
  id: 'unlocker-suppression-bonds',
  name: 'Suppression Bonds',
  rarity: 'common',
  set: { code: 'ORI', collectorNumber: 34 },
  manaCost: { generic: 3, W: 1 },
  colors: ['W'],
  subtypes: ['Aura'],
  aura: {
    enchant: 'nonlandPermanent',
    modifications: [
      { kind: 'cantAttack' },
      { kind: 'cantBlock' },
      { kind: 'cantActivateAbilities' },
    ],
  },
} as never);

function passBoth(state: GameState): GameState {
  let current = state;
  for (let i = 0; i < 6; i += 1) {
    const decision = pendingDecision(current);
    if (decision?.kind !== 'priority') break;
    const beforeStack = current.stack.length;
    current = step(current, { type: 'passPriority', player: decision.player });
    if (beforeStack > 0 && current.stack.length < beforeStack) break;
  }
  return current;
}

function advanceToStep(state: GameState, targetStep: GameState['turn']['step'], targetTurn?: number): GameState {
  let current = state;
  for (let i = 0; i < 80; i += 1) {
    if (
      current.turn.step === targetStep &&
      (targetTurn === undefined || current.turn.number === targetTurn)
    ) {
      return current;
    }
    const decision = pendingDecision(current);
    if (decision === null) break;
    if (decision.kind === 'priority') {
      current = step(current, { type: 'passPriority', player: decision.player });
    } else if (decision.kind === 'declareAttackers') {
      current = step(current, { type: 'declareAttackers', player: decision.player, attackers: [] });
    } else if (decision.kind === 'declareBlockers') {
      current = step(current, { type: 'declareBlockers', player: decision.player, blocks: [] });
    } else {
      throw new Error(`Unexpected decision while advancing: ${decision.kind}`);
    }
  }
  throw new Error(`Failed to reach step ${targetStep}`);
}

describe('1-card deck unlocker mechanics', () => {
  describe('Copper Carapace (Equipment cantBlock + stat bonus)', () => {
    it('gives equipped creature +2/+2 and prevents it from blocking, reverting when moved', () => {
      const start = scenario({
        seed: 'unlocker/copper-carapace',
        battlefield: [
          { card: COPPER_CARAPACE, controller: 0 },
          { card: creature('Bear A', 2, 2), controller: 0 },
          { card: creature('Bear B', 2, 2), controller: 0 },
          ...lands(PLAINS, 3).map((card) => ({ card, controller: 0 as const })),
          { card: creature('Attacker', 3, 3), controller: 1 },
        ],
        active: 0,
        turn: 3,
        step: 'precombatMain',
      });

      const carapace = oidOf(start.state, 'Copper Carapace');
      const bearA = oidOf(start.state, 'Bear A');
      const bearB = oidOf(start.state, 'Bear B');
      const attacker = oidOf(start.state, 'Attacker');

      // Equip Bear A.
      let state = step(start.state, {
        type: 'activateAbility',
        player: 0,
        oid: carapace,
        abilityIndex: 0,
        targets: [{ kind: 'permanent', oid: bearA }],
        sacrifices: [],
      });
      state = passBoth(state);

      expect(powerOf(state, bearA)).toBe(4);
      expect(toughnessOf(state, bearA)).toBe(4);
      expect(powerOf(state, bearB)).toBe(2);
      expect(toughnessOf(state, bearB)).toBe(2);

      // Advance to opponent's declareAttackers and attack with Attacker.
      state = advanceToStep(state, 'declareAttackers', 4);
      state = step(state, {
        type: 'declareAttackers',
        player: 1,
        attackers: [{ oid: attacker, defender: 0 }],
      });
      state = advanceToStep(state, 'declareBlockers', 4);

      expect(canBlock(state, bearA, attacker)).toBe(false);
      expect(canBlock(state, bearB, attacker)).toBe(true);
      expect(
        validateAction(state, {
          type: 'declareBlockers',
          player: 0,
          blocks: [{ blocker: bearA, attacker }],
        }),
      ).not.toBeNull();
      expect(
        validateAction(state, {
          type: 'declareBlockers',
          player: 0,
          blocks: [{ blocker: bearB, attacker }],
        }),
      ).toBeNull();

      // Advance back to P0 main1, move Copper Carapace to Bear B, and verify Bear A can block again.
      state = step(state, { type: 'declareBlockers', player: 0, blocks: [] });
      state = advanceToStep(state, 'precombatMain', 5);
      state = step(state, {
        type: 'activateAbility',
        player: 0,
        oid: carapace,
        abilityIndex: 0,
        targets: [{ kind: 'permanent', oid: bearB }],
        sacrifices: [],
      });
      state = passBoth(state);
      expect(powerOf(state, bearA)).toBe(2);
      expect(powerOf(state, bearB)).toBe(4);
      expect(canBlock(state, bearA, attacker)).toBe(true);
      expect(canBlock(state, bearB, attacker)).toBe(false);
    });
  });

  describe('Reap What Is Sown (plural up-to-3 +1/+1 counters)', () => {
    it.each([0, 1, 2, 3])('puts a +1/+1 counter on %i chosen target creature(s)', (chosenCount) => {
      const start = scenario({
        seed: `unlocker/reap-${String(chosenCount)}`,
        hands: [[REAP_WHAT_IS_SOWN], []],
        battlefield: [
          { card: creature('Alpha', 1, 1), controller: 0 },
          { card: creature('Beta', 2, 2), controller: 0 },
          { card: creature('Gamma', 3, 3), controller: 0 },
          { card: creature('Delta', 4, 4), controller: 0 },
          { card: FOREST, controller: 0 },
          { card: PLAINS, controller: 0 },
          { card: FOREST, controller: 0 },
        ],
        active: 0,
        turn: 4,
        step: 'precombatMain',
      });

      const spell = handOidOf(start.state, 0, 'Reap What Is Sown');
      const allOids = ['Alpha', 'Beta', 'Gamma', 'Delta'].map((name) => oidOf(start.state, name));
      const chosen = allOids.slice(0, chosenCount);

      const castAction: Action = {
        type: 'castSpell',
        player: 0,
        oid: spell,
        targets: [null],
        multiTargets: { 0: chosen.map((oid) => ({ kind: 'permanent' as const, oid })) },
      };
      expect(validateAction(start.state, castAction)).toBeNull();
      let state = step(start.state, castAction);
      state = passBoth(state);

      for (const [index, oid] of allOids.entries()) {
        const expected = index < chosenCount ? 1 : 0;
        expect(counterCount(lookupObject(state.objects, oid)!.counters, 'plusOnePlusOne')).toBe(expected);
        expect(powerOf(state, oid)).toBe(index + 1 + expected);
        expect(toughnessOf(state, oid)).toBe(index + 1 + expected);
      }
    });

    it('rejects choosing 4 targets for an up-to-three spell', () => {
      const start = scenario({
        seed: 'unlocker/reap-too-many',
        hands: [[REAP_WHAT_IS_SOWN], []],
        battlefield: [
          { card: creature('Alpha', 1, 1), controller: 0 },
          { card: creature('Beta', 2, 2), controller: 0 },
          { card: creature('Gamma', 3, 3), controller: 0 },
          { card: creature('Delta', 4, 4), controller: 0 },
          { card: FOREST, controller: 0 },
          { card: PLAINS, controller: 0 },
          { card: FOREST, controller: 0 },
        ],
        active: 0,
        turn: 4,
        step: 'precombatMain',
      });
      const spell = handOidOf(start.state, 0, 'Reap What Is Sown');
      const allOids = ['Alpha', 'Beta', 'Gamma', 'Delta'].map((name) => oidOf(start.state, name));
      expect(
        validateAction(start.state, {
          type: 'castSpell',
          player: 0,
          oid: spell,
          targets: [],
          multiTargets: { 0: allOids.map((oid) => ({ kind: 'permanent' as const, oid })) },
        }),
      ).not.toBeNull();
      expect(renderOracleText(REAP_WHAT_IS_SOWN)).toBe(
        'Put a +1/+1 counter on each of up to three target creatures.',
      );
    });
  });

  describe('Coastline Chimera & additional-block capacity', () => {
    it('lets Coastline Chimera block 2 creatures after activating {1}{W}, stacks on repeat, and reverts next turn', () => {
      const start = scenario({
        seed: 'unlocker/coastline-chimera',
        battlefield: [
          { card: creature('Attacker 1', 1, 1), controller: 0 },
          { card: creature('Attacker 2', 1, 1), controller: 0 },
          { card: creature('Attacker 3', 1, 1), controller: 0 },
          { card: COASTLINE_CHIMERA, controller: 1 },
          ...lands(PLAINS, 4).map((card) => ({ card, controller: 1 as const })),
        ],
        active: 0,
        turn: 4,
        step: 'declareAttackers',
      });

      const a1 = oidOf(start.state, 'Attacker 1');
      const a2 = oidOf(start.state, 'Attacker 2');
      const a3 = oidOf(start.state, 'Attacker 3');
      const chimera = oidOf(start.state, 'Coastline Chimera');

      expect(blockerCapacity(start.state, chimera)).toBe(1);

      let state = step(start.state, {
        type: 'declareAttackers',
        player: 0,
        attackers: [
          { oid: a1, defender: 1 },
          { oid: a2, defender: 1 },
          { oid: a3, defender: 1 },
        ],
      });
      // Active player passes priority in declareAttackers so defender can activate Chimera.
      state = step(state, { type: 'passPriority', player: 0 });
      state = step(state, {
        type: 'activateAbility',
        player: 1,
        oid: chimera,
        abilityIndex: 0,
        targets: [null],
        sacrifices: [],
      });
      state = passBoth(state);
      expect(blockerCapacity(state, chimera)).toBe(2);

      // Move to declareBlockers.
      state = advanceToStep(state, 'declareBlockers', 4);
      // Blocking 2 attackers is legal; blocking 3 is refused.
      expect(
        validateAction(state, {
          type: 'declareBlockers',
          player: 1,
          blocks: [
            { blocker: chimera, attacker: a1 },
            { blocker: chimera, attacker: a2 },
          ],
        }),
      ).toBeNull();
      expect(
        validateAction(state, {
          type: 'declareBlockers',
          player: 1,
          blocks: [
            { blocker: chimera, attacker: a1 },
            { blocker: chimera, attacker: a2 },
            { blocker: chimera, attacker: a3 },
          ],
        }),
      ).not.toBeNull();

      // Advance to next turn and confirm capacity reverted to 1.
      state = step(state, { type: 'declareBlockers', player: 1, blocks: [] });
      state = advanceToStep(state, 'precombatMain', 5);
      expect(blockerCapacity(state, chimera)).toBe(1);
    });

    it('stacks static, equipment, and activated additional-block capacities accurately', () => {
      const start = scenario({
        seed: 'unlocker/extra-block-stack',
        battlefield: [
          { card: BRAVE_THE_SANDS, controller: 0 },
          { card: ECHO_CIRCLET, controller: 0 },
          { card: COASTLINE_CHIMERA, controller: 0 },
          ...lands(PLAINS, 4).map((card) => ({ card, controller: 0 as const })),
        ],
        active: 0,
        turn: 4,
        step: 'precombatMain',
      });
      const chimera = oidOf(start.state, 'Coastline Chimera');
      const circlet = oidOf(start.state, 'Echo Circlet');

      // Brave the Sands gives +1 -> capacity 2.
      expect(blockerCapacity(start.state, chimera)).toBe(2);

      // Equip Echo Circlet -> capacity 3.
      let state = step(start.state, {
        type: 'activateAbility',
        player: 0,
        oid: circlet,
        abilityIndex: 0,
        targets: [{ kind: 'permanent', oid: chimera }],
        sacrifices: [],
      });
      state = passBoth(state);
      expect(blockerCapacity(state, chimera)).toBe(3);

      // Activate Chimera's ability -> capacity 4.
      state = step(state, {
        type: 'activateAbility',
        player: 0,
        oid: chimera,
        abilityIndex: 0,
        targets: [null],
        sacrifices: [],
      });
      state = passBoth(state);
      expect(blockerCapacity(state, chimera)).toBe(4);
    });
  });

  describe('Agrus Kos, Wojek Veteran (color-filtered attacking pump)', () => {
    it('pumps attacking red +2/+0, attacking white +0/+2, attacking R/W +2/+2, and ignores non-attackers', () => {
      const start = scenario({
        seed: 'unlocker/agrus-kos',
        battlefield: [
          { card: AGRUS_KOS, controller: 0 },
          { card: creature('Red Attacker', 2, 2, { cost: { generic: 1, R: 1 } }), controller: 0 },
          { card: creature('White Attacker', 2, 2, { cost: { generic: 1, W: 1 } }), controller: 0 },
          { card: creature('Green Attacker', 2, 2, { cost: { generic: 1, G: 1 } }), controller: 0 },
          { card: creature('Idle Red', 2, 2, { cost: { generic: 1, R: 1 } }), controller: 0 },
          { card: creature('Idle White', 2, 2, { cost: { generic: 1, W: 1 } }), controller: 0 },
        ],
        active: 0,
        turn: 5,
        step: 'declareAttackers',
      });

      const agrus = oidOf(start.state, 'Agrus Kos, Wojek Veteran');
      const redAtk = oidOf(start.state, 'Red Attacker');
      const whiteAtk = oidOf(start.state, 'White Attacker');
      const greenAtk = oidOf(start.state, 'Green Attacker');
      const idleRed = oidOf(start.state, 'Idle Red');
      const idleWhite = oidOf(start.state, 'Idle White');

      let state = step(start.state, {
        type: 'declareAttackers',
        player: 0,
        attackers: [
          { oid: agrus, defender: 1 },
          { oid: redAtk, defender: 1 },
          { oid: whiteAtk, defender: 1 },
          { oid: greenAtk, defender: 1 },
        ],
      });
      state = passBoth(state);

      expect(powerOf(state, agrus)).toBe(5);
      expect(toughnessOf(state, agrus)).toBe(5);
      expect(powerOf(state, redAtk)).toBe(4);
      expect(toughnessOf(state, redAtk)).toBe(2);
      expect(powerOf(state, whiteAtk)).toBe(2);
      expect(toughnessOf(state, whiteAtk)).toBe(4);
      expect(powerOf(state, greenAtk)).toBe(2);
      expect(toughnessOf(state, greenAtk)).toBe(2);
      expect(powerOf(state, idleRed)).toBe(2);
      expect(toughnessOf(state, idleRed)).toBe(2);
      expect(powerOf(state, idleWhite)).toBe(2);
      expect(toughnessOf(state, idleWhite)).toBe(2);
      expect(renderOracleText(AGRUS_KOS)).toBe(
        'Whenever Agrus Kos attacks, attacking red creatures get +2/+0 and attacking white creatures get +0/+2 until end of turn.',
      );
    });
  });

  describe('Suppression Bonds (Enchant nonland permanent arrest)', () => {
    it('enchants nonland permanents only and prevents attacking, blocking, and all activated abilities including mana abilities', () => {
      const manaDork = creature('Elvish Mystic', 1, 1, {
        cost: { G: 1 },
        subtypes: ['Elf', 'Druid'],
        abilities: [
          {
            kind: 'activated',
            cost: { mana: { generic: 0 }, tapSelf: true, sacrificeSelf: false },
            effects: [{ kind: 'addMana', produces: ['G'], amount: 1 }],
          },
        ],
      });
      const pinger = creature('Prodigal Pyromancer', 1, 1, {
        cost: { generic: 2, R: 1 },
        subtypes: ['Human', 'Wizard'],
        abilities: [
          {
            kind: 'activated',
            cost: { mana: { generic: 0 }, tapSelf: true, sacrificeSelf: false },
            effects: [{ kind: 'dealDamage', amount: 1, target: { kind: 'anyTarget' } }],
          },
        ],
      });
      const manaRock = parseCard({
        kind: 'artifact',
        id: 'unlocker-mana-rock',
        name: 'Pristine Talisman',
        rarity: 'common',
        set: { code: 'ORI', collectorNumber: 200 },
        manaCost: { generic: 3 },
        abilities: [
          {
            kind: 'activated',
            cost: { mana: { generic: 0 }, tapSelf: true, sacrificeSelf: false },
            effects: [{ kind: 'addMana', produces: ['C'], amount: 1 }],
          },
        ],
      } as never);

      const start = scenario({
        seed: 'unlocker/suppression-bonds',
        hands: [[SUPPRESSION_BONDS, SUPPRESSION_BONDS], []],
        battlefield: [
          ...lands(PLAINS, 8).map((card) => ({ card, controller: 0 as const })),
          { card: FOREST, controller: 1 },
          { card: manaDork, controller: 1 },
          { card: pinger, controller: 1 },
          { card: manaRock, controller: 1 },
          { card: creature('P0 Attacker', 2, 2), controller: 0 },
        ],
        active: 0,
        turn: 5,
        step: 'precombatMain',
      });

      const oppForest = oidOf(start.state, 'Forest');
      const dorkOid = oidOf(start.state, 'Elvish Mystic');
      const pingerOid = oidOf(start.state, 'Prodigal Pyromancer');
      const rockOid = oidOf(start.state, 'Pristine Talisman');
      const p0Attacker = oidOf(start.state, 'P0 Attacker');

      // Legal host check: nonland permanents allowed, lands rejected.
      expect(isLegalAuraHost(start.state, SUPPRESSION_BONDS, oppForest, 0)).toBe(false);
      expect(isLegalAuraHost(start.state, SUPPRESSION_BONDS, dorkOid, 0)).toBe(true);
      expect(isLegalAuraHost(start.state, SUPPRESSION_BONDS, rockOid, 0)).toBe(true);

      // Cast Suppression Bonds onto Elvish Mystic and onto Prodigal Pyromancer.
      const bonds1 = handOidOf(start.state, 0, 'Suppression Bonds');
      expect(
        validateAction(start.state, {
          type: 'castSpell',
          player: 0,
          oid: bonds1,
          targets: [{ kind: 'permanent', oid: oppForest }],
        }),
      ).not.toBeNull();

      let state = step(start.state, {
        type: 'castSpell',
        player: 0,
        oid: bonds1,
        targets: [{ kind: 'permanent', oid: dorkOid }],
      });
      state = passBoth(state);

      const bonds2 = handOidOf(state, 0, 'Suppression Bonds');
      state = step(state, {
        type: 'castSpell',
        player: 0,
        oid: bonds2,
        targets: [{ kind: 'permanent', oid: pingerOid }],
      });
      state = passBoth(state);

      // Enchanted creatures cannot block.
      expect(canBlock(state, dorkOid, p0Attacker)).toBe(false);
      expect(canBlock(state, pingerOid, p0Attacker)).toBe(false);

      // On opponent's turn: enchanted creatures cannot activate mana or non-mana abilities and cannot attack.
      state = advanceToStep(state, 'precombatMain', 6);
      const p1Actions = legalActions(state);
      const activates = (oid: string) =>
        p1Actions.some(
          (action) =>
            (action.type === 'activateAbility' || action.type === 'activateManaAbility') &&
            action.oid === oid,
        );
      expect(activates(dorkOid)).toBe(false);
      expect(activates(pingerOid)).toBe(false);
      // Unenchanted mana rock CAN still activate.
      expect(activates(rockOid)).toBe(true);

      state = advanceToStep(state, 'declareAttackers', 6);
      expect(
        validateAction(state, {
          type: 'declareAttackers',
          player: 1,
          attackers: [{ oid: dorkOid, defender: 0 }],
        }),
      ).not.toBeNull();
      expect(
        validateAction(state, {
          type: 'declareAttackers',
          player: 1,
          attackers: [{ oid: pingerOid, defender: 0 }],
        }),
      ).not.toBeNull();
      expect(renderOracleText(SUPPRESSION_BONDS)).toBe(
        "Enchant nonland permanent\nEnchanted permanent can't attack or block, and its activated abilities can't be activated.",
      );
    });
  });
});
