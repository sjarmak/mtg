import { mana, parseCard, renderOracleText, type Card } from '@mtg/dsl';
import {
  counterCount,
  hasKeyword,
  legalActions,
  lookupObject,
  pendingDecision,
  powerOf,
  scenario,
  toughnessOf,
  type Action,
  type ReduceResult,
} from '@mtg/kernel';
import { describe, expect, it } from 'vitest';
import { FOREST, ISLAND, MOUNTAIN, PLAINS, SWAMP, creature, instant } from './cards';
import { apply, handOidOf, oidOf, playCombat } from './helpers';

function thassasEmissary(): Card {
  return parseCard({
    id: 'ths-68-thassas-emissary',
    name: "Thassa's Emissary",
    rarity: 'uncommon',
    set: { code: 'THS', collectorNumber: 68 },
    colors: ['U'],
    kind: 'creature',
    enchantment: true,
    subtypes: ['Crab'],
    manaCost: mana({ generic: 3, U: 1 }),
    power: 3,
    toughness: 3,
    abilities: [
      {
        kind: 'triggered',
        condition: 'structured',
        event: { kind: 'combatDamageToPlayer', subject: { self: true, orEnchanted: true, filter: {} } },
        printedSourceReference: 'thisCreature',
        effects: [{ kind: 'drawCards', count: 1, target: { kind: 'noTarget' } }],
      },
    ],
    bestow: {
      manaCost: mana({ generic: 5, U: 1 }),
      modifications: [{ kind: 'statBonus', power: 3, toughness: 3 }],
    },
  });
}

function polukranosWorldEater(): Card {
  return parseCard({
    id: 'ths-172-polukranos',
    name: 'Polukranos, World Eater',
    rarity: 'mythic',
    set: { code: 'THS', collectorNumber: 172 },
    colors: ['G'],
    kind: 'creature',
    supertypes: ['legendary'],
    subtypes: ['Hydra'],
    manaCost: mana({ generic: 2, G: 2 }),
    power: 5,
    toughness: 5,
    abilities: [
      {
        kind: 'activated',
        cost: { mana: mana({ G: 1, hasX: true, xSymbols: 2 }), tapSelf: false, sacrificeSelf: false },
        effects: [{ kind: 'monstrosity', count: { kind: 'chosenX' } }],
      },
      {
        kind: 'triggered',
        condition: 'selfBecomesMonstrous',
        printedSourceReference: 'cardNameBeforeComma',
        effects: [
          {
            kind: 'dealDamage',
            amount: { kind: 'chosenX' },
            target: { kind: 'targetCreatureOpponentControls', anyNumber: true },
            division: { kind: 'asYouChoose' },
            eachTargetDealsPowerToSource: true,
          },
        ],
      },
    ],
  });
}

function rushOfBattle(): Card {
  return parseCard({
    id: 'ktk-19-rush-of-battle',
    name: 'Rush of Battle',
    rarity: 'common',
    set: { code: 'KTK', collectorNumber: 19 },
    colors: ['W'],
    kind: 'sorcery',
    manaCost: mana({ generic: 3, W: 1 }),
    effects: [
      {
        kind: 'pumpUntilEndOfTurn',
        power: 2,
        toughness: 1,
        target: { kind: 'noTarget' },
        scope: 'permanentsYouControl',
        scopeFilter: { cardTypes: ['creature'] },
      },
      {
        kind: 'grantKeywordUntilEndOfTurn',
        keyword: 'lifelink',
        printedSubtypeCreatures: true,
        printedReminder: 'standard',
        target: { kind: 'noTarget' },
        scope: 'permanentsYouControl',
        scopeFilter: { subtypes: ['Warrior'] },
      },
    ],
  });
}

function warNameAspirant(): Card {
  return parseCard({
    id: 'ktk-126-war-name-aspirant',
    name: 'War-Name Aspirant',
    rarity: 'uncommon',
    set: { code: 'KTK', collectorNumber: 126 },
    colors: ['R'],
    kind: 'creature',
    subtypes: ['Human', 'Warrior'],
    manaCost: mana({ generic: 1, R: 1 }),
    power: 2,
    toughness: 1,
    entryReplacement: {
      kind: 'entersWithCounters',
      counter: 'plusOnePlusOne',
      count: 1,
      onlyIfControllerAttackedThisTurn: true,
      printedAbilityWord: 'Raid',
    },
    printedEntryReference: 'thisCreature',
    abilities: [
      {
        kind: 'static',
        scope: 'self',
        subtype: null,
        printedSubjectReference: 'thisCreature',
        modification: { kind: 'cantBeBlockedByFilter', blocker: { maxPower: 1 } },
      },
    ],
  });
}

function butcherOfTheHorde(): Card {
  return parseCard({
    id: 'ktk-168-butcher-of-the-horde',
    name: 'Butcher of the Horde',
    rarity: 'rare',
    set: { code: 'KTK', collectorNumber: 168 },
    colors: ['W', 'B', 'R'],
    kind: 'creature',
    subtypes: ['Demon'],
    manaCost: mana({ generic: 1, W: 1, B: 1, R: 1 }),
    power: 5,
    toughness: 4,
    keywords: ['flying'],
    abilities: [
      {
        kind: 'activated',
        cost: {
          mana: mana({}),
          tapSelf: false,
          sacrificeSelf: false,
          sacrificeMatching: { count: 1, filter: { cardTypes: ['creature'] }, excludeSource: true },
        },
        effects: [
          {
            kind: 'grantChosenKeywordUntilEndOfTurn',
            keywords: ['vigilance', 'lifelink', 'haste'],
            target: { kind: 'selfCreature' },
          },
        ],
      },
    ],
  });
}

function cracklingDoom(): Card {
  return parseCard({
    id: 'ktk-171-crackling-doom',
    name: 'Crackling Doom',
    rarity: 'rare',
    set: { code: 'KTK', collectorNumber: 171 },
    colors: ['W', 'B', 'R'],
    kind: 'instant',
    manaCost: mana({ W: 1, B: 1, R: 1 }),
    effects: [
      { kind: 'dealDamage', amount: 2, target: { kind: 'noTarget' }, players: 'eachOpponent' },
      {
        kind: 'sacrificePermanent',
        target: { kind: 'noTarget' },
        players: 'eachOpponent',
        greatestPower: true,
      },
    ],
  });
}

function marduCharm(): Card {
  return parseCard({
    id: 'ktk-186-mardu-charm',
    name: 'Mardu Charm',
    rarity: 'uncommon',
    set: { code: 'KTK', collectorNumber: 186 },
    colors: ['W', 'B', 'R'],
    kind: 'instant',
    manaCost: mana({ W: 1, B: 1, R: 1 }),
    modes: [
      { effects: [{ kind: 'dealDamage', amount: 4, target: { kind: 'targetCreature' } }] },
      {
        effects: [
          {
            kind: 'createToken',
            count: 2,
            token: {
              name: 'Warrior',
              subtypes: ['Warrior'],
              power: 1,
              toughness: 1,
              colors: ['W'],
              keywords: [],
            },
            grantKeywordUntilEndOfTurn: 'firstStrike',
          },
        ],
      },
      {
        effects: [
          {
            kind: 'chooseDiscard',
            count: 1,
            target: { kind: 'targetOpponent' },
            filter: { excludeCardTypes: ['creature', 'land'] },
          },
        ],
      },
    ],
  });
}

function passBoth(r: ReduceResult): ReduceResult {
  const first = pendingDecision(r.state);
  if (first?.kind !== 'priority') return r;
  const afterFirst = apply(r, { type: 'passPriority', player: first.player });
  const second = pendingDecision(afterFirst.state);
  if (second?.kind !== 'priority') return afterFirst;
  return apply(afterFirst, { type: 'passPriority', player: second.player });
}

function advanceToStep(r: ReduceResult, targetStep: string, targetActive = 0): ReduceResult {
  let current = r;
  for (let i = 0; i < 60; i += 1) {
    if (
      current.state.turn.step === targetStep &&
      current.state.turn.active === targetActive &&
      pendingDecision(current.state)?.kind === 'priority'
    ) {
      return current;
    }
    const decision = pendingDecision(current.state);
    if (decision === null) throw new Error(`game ended before ${targetStep}`);
    if (decision.kind === 'priority') {
      current = apply(current, { type: 'passPriority', player: decision.player });
    } else if (decision.kind === 'declareAttackers') {
      current = apply(current, { type: 'declareAttackers', player: decision.player, attackers: [] });
    } else if (decision.kind === 'declareBlockers') {
      current = apply(current, { type: 'declareBlockers', player: decision.player, blocks: [] });
    } else {
      throw new Error(`unexpected decision ${decision.kind}`);
    }
  }
  throw new Error(`did not reach ${targetStep}`);
}

function advanceToDeclareAttackers(r: ReduceResult, targetActive = 0): ReduceResult {
  let current = r;
  for (let i = 0; i < 60; i += 1) {
    const decision = pendingDecision(current.state);
    if (decision?.kind === 'declareAttackers' && current.state.turn.active === targetActive) {
      return current;
    }
    if (decision === null) throw new Error('game ended before declareAttackers');
    if (decision.kind === 'priority') {
      current = apply(current, { type: 'passPriority', player: decision.player });
    } else if (decision.kind === 'declareAttackers') {
      current = apply(current, { type: 'declareAttackers', player: decision.player, attackers: [] });
    } else if (decision.kind === 'declareBlockers') {
      current = apply(current, { type: 'declareBlockers', player: decision.player, blocks: [] });
    } else {
      throw new Error(`unexpected decision ${decision.kind}`);
    }
  }
  throw new Error('did not reach declareAttackers');
}

describe("Wave 13a: Thassa's Emissary (Bestow + orEnchanted combat damage trigger)", () => {
  it('draws a card both when bestowed on another creature and when unattached as a creature', () => {
    const emissary = thassasEmissary();
    expect(renderOracleText(emissary)).toBe(
      "Bestow {5}{U} (If you cast this card for its bestow cost, it's an Aura spell with enchant creature. It becomes a creature again if it's not attached.)\nWhenever this creature or enchanted creature deals combat damage to a player, draw a card.\nEnchanted creature gets +3/+3.",
    );

    const bear = creature('Grizzly Bears', 2, 2, { subtypes: ['Bear'] });
    const destroy = instant('Murder', [{ kind: 'destroyPermanent', target: { kind: 'targetCreature' } }], {
      B: 1,
    });

    let r = scenario({
      active: 0,
      step: 'precombatMain',
      hands: [[emissary], [destroy]],
      battlefield: [
        { card: bear, controller: 0 },
        { card: ISLAND, controller: 0 },
        { card: ISLAND, controller: 0 },
        { card: ISLAND, controller: 0 },
        { card: ISLAND, controller: 0 },
        { card: ISLAND, controller: 0 },
        { card: ISLAND, controller: 0 },
        { card: SWAMP, controller: 1 },
      ],
      libraries: [
        [ISLAND, ISLAND, ISLAND, ISLAND],
        [SWAMP, SWAMP, SWAMP, SWAMP],
      ],
    });
    const bearOid = oidOf(r.state, 'Grizzly Bears');
    const emissaryHandOid = handOidOf(r.state, 0, "Thassa's Emissary");
    r = apply(r, {
      type: 'castSpell',
      player: 0,
      oid: emissaryHandOid,
      castingCost: 'bestow',
      targets: [{ kind: 'permanent', oid: bearOid }],
    });
    r = passBoth(r);

    expect(powerOf(r.state, bearOid)).toBe(5);
    expect(toughnessOf(r.state, bearOid)).toBe(5);
    const handBefore = r.state.players[0].hand.length;

    r = advanceToDeclareAttackers(r, 0);
    r = playCombat(r, { attackers: [bearOid] });
    expect(r.state.players[1].life).toBe(15);
    expect(r.state.players[0].hand.length).toBe(handBefore + 1);

    // Opponent destroys Grizzly Bears -> Thassa's Emissary unattaches and becomes a 3/3 creature.
    r = advanceToStep(r, 'postcombatMain', 0);
    const murderOid = handOidOf(r.state, 1, 'Murder');
    r = apply(r, { type: 'passPriority', player: 0 });
    r = apply(r, {
      type: 'castSpell',
      player: 1,
      oid: murderOid,
      targets: [{ kind: 'permanent', oid: bearOid }],
    });
    r = passBoth(r);

    const emissaryOid = oidOf(r.state, "Thassa's Emissary");
    expect(lookupObject(r.state.objects, emissaryOid)?.bestowed).toBeUndefined();
    expect(powerOf(r.state, emissaryOid)).toBe(3);

    // Next own turn: Thassa's Emissary attacks as a creature and triggers its own draw.
    r = advanceToStep(r, 'precombatMain', 1);
    r = advanceToStep(r, 'precombatMain', 0);
    const handBeforeSelf = r.state.players[0].hand.length;
    r = advanceToDeclareAttackers(r, 0);
    r = playCombat(r, { attackers: [emissaryOid] });
    expect(r.state.players[1].life).toBe(12);
    expect(r.state.players[0].hand.length).toBe(handBeforeSelf + 1);
  });
});

describe('Wave 13a: Polukranos, World Eater ({X}{X}{G} Monstrosity X + divided damage & retaliation)', () => {
  it('pays 2X+G, divides X damage among opponent creatures, and takes power back before SBAs kill them', () => {
    const polukranos = polukranosWorldEater();
    expect(renderOracleText(polukranos)).toBe(
      "{X}{X}{G}: Monstrosity X. (If this creature isn't monstrous, put X +1/+1 counters on it and it becomes monstrous.)\nWhen Polukranos becomes monstrous, it deals X damage divided as you choose among any number of target creatures your opponents control. Each of those creatures deals damage equal to its power to Polukranos.",
    );

    const oppA = creature('Savannah Lions', 3, 1);
    const oppB = creature('Goblin Piker', 2, 1);
    const oppC = creature('Hill Giant', 3, 3);

    let r = scenario({
      active: 0,
      step: 'precombatMain',
      battlefield: [
        { card: polukranos, controller: 0 },
        { card: FOREST, controller: 0 },
        { card: FOREST, controller: 0 },
        { card: FOREST, controller: 0 },
        { card: FOREST, controller: 0 },
        { card: FOREST, controller: 0 },
        { card: oppA, controller: 1 },
        { card: oppB, controller: 1 },
        { card: oppC, controller: 1 },
      ],
    });

    const polukranosOid = oidOf(r.state, 'Polukranos, World Eater');
    // With 5 Forests, {X}{X}{G} allows X = 0 ({G}), 1 ({2}{G}), 2 ({4}{G}), NOT X = 3 ({6}{G}).
    const activations = legalActions(r.state).filter(
      (a): a is Extract<Action, { type: 'activateAbility' }> =>
        a.type === 'activateAbility' && a.oid === polukranosOid,
    );
    expect(activations.map((a) => a.x).sort((a, b) => (a ?? 0) - (b ?? 0))).toEqual([0, 1, 2]);

    // Activate Monstrosity with X = 2 (pays {4}{G}).
    r = apply(r, {
      type: 'activateAbility',
      player: 0,
      oid: polukranosOid,
      abilityIndex: 0,
      targets: [null],
      sacrifices: [],
      x: 2,
    });
    r = passBoth(r);

    // Polukranos became monstrous (7/7 with two +1/+1 counters), and trigger awaits targets.
    expect(counterCount(lookupObject(r.state.objects, polukranosOid)!.counters, 'plusOnePlusOne')).toBe(2);
    expect(powerOf(r.state, polukranosOid)).toBe(7);

    const triggerDecision = pendingDecision(r.state);
    expect(triggerDecision?.kind).toBe('triggerTargets');
    if (triggerDecision?.kind !== 'triggerTargets') throw new Error('expected triggerTargets');

    const oppAOid = oidOf(r.state, 'Savannah Lions');
    const oppBOid = oidOf(r.state, 'Goblin Piker');
    const oppCOid = oidOf(r.state, 'Hill Giant');

    // Choose 2 targets (oppA and oppB) with allocation [1, 1] summing to X = 2.
    r = apply(r, {
      type: 'chooseTriggerTargets',
      player: 0,
      oid: triggerDecision.oid,
      targets: [null],
      multiTargets: {
        0: [
          { kind: 'permanent', oid: oppAOid },
          { kind: 'permanent', oid: oppBOid },
        ],
      },
      damageAllocations: { 0: [1, 1] },
    });
    r = passBoth(r);

    // Both 1-toughness opponent creatures died, oppC untouched, and Polukranos took 3 + 2 = 5 damage (still alive as 7/7).
    expect(lookupObject(r.state.objects, oppAOid)?.zone).toBe('graveyard');
    expect(lookupObject(r.state.objects, oppBOid)?.zone).toBe('graveyard');
    expect(lookupObject(r.state.objects, oppCOid)?.zone).toBe('battlefield');
    expect(lookupObject(r.state.objects, polukranosOid)?.zone).toBe('battlefield');
    expect(lookupObject(r.state.objects, polukranosOid)?.damage).toBe(5);
  });

  it('supports X=0 monstrosity with zero targets and does not re-trigger when already monstrous', () => {
    const polukranos = polukranosWorldEater();
    const oppA = creature('Grizzly Bears', 2, 2);

    let r = scenario({
      active: 0,
      step: 'precombatMain',
      battlefield: [
        { card: polukranos, controller: 0 },
        { card: FOREST, controller: 0 },
        { card: FOREST, controller: 0 },
        { card: FOREST, controller: 0 },
        { card: oppA, controller: 1 },
      ],
    });
    const polukranosOid = oidOf(r.state, 'Polukranos, World Eater');
    r = apply(r, {
      type: 'activateAbility',
      player: 0,
      oid: polukranosOid,
      abilityIndex: 0,
      targets: [null],
      sacrifices: [],
      x: 0,
    });
    r = passBoth(r);

    // Trigger is on the stack with X = 0 -> choose 0 targets.
    const triggerDecision = pendingDecision(r.state);
    expect(triggerDecision?.kind).toBe('triggerTargets');
    if (triggerDecision?.kind !== 'triggerTargets') throw new Error('expected triggerTargets');
    r = apply(r, {
      type: 'chooseTriggerTargets',
      player: 0,
      oid: triggerDecision.oid,
      targets: [null],
      multiTargets: { 0: [] },
      damageAllocations: { 0: [] },
    });
    r = passBoth(r);

    expect(lookupObject(r.state.objects, polukranosOid)?.monstrous).toBe(true);
    expect(counterCount(lookupObject(r.state.objects, polukranosOid)!.counters, 'plusOnePlusOne')).toBe(0);

    // Activating Monstrosity a second time does nothing (CR 701.31b) and does not trigger again.
    r = apply(r, {
      type: 'activateAbility',
      player: 0,
      oid: polukranosOid,
      abilityIndex: 0,
      targets: [null],
      sacrifices: [],
      x: 0,
    });
    r = passBoth(r);
    expect(r.state.stack).toHaveLength(0);
    expect(pendingDecision(r.state)?.kind).toBe('priority');
  });

  it('deals LKI damage and skips retaliation if Polukranos leaves the battlefield before resolution', () => {
    const polukranos = polukranosWorldEater();
    const oppA = creature('Savannah Lions', 4, 2);
    const destroy = instant('Murder', [{ kind: 'destroyPermanent', target: { kind: 'targetCreature' } }], {
      B: 1,
    });

    let r = scenario({
      active: 0,
      step: 'precombatMain',
      hands: [[], [destroy]],
      battlefield: [
        { card: polukranos, controller: 0 },
        { card: FOREST, controller: 0 },
        { card: FOREST, controller: 0 },
        { card: FOREST, controller: 0 },
        { card: FOREST, controller: 0 },
        { card: FOREST, controller: 0 },
        { card: oppA, controller: 1 },
        { card: SWAMP, controller: 1 },
      ],
    });
    const polukranosOid = oidOf(r.state, 'Polukranos, World Eater');
    const oppAOid = oidOf(r.state, 'Savannah Lions');

    r = apply(r, {
      type: 'activateAbility',
      player: 0,
      oid: polukranosOid,
      abilityIndex: 0,
      targets: [null],
      sacrifices: [],
      x: 2,
    });
    r = passBoth(r);

    const triggerDecision = pendingDecision(r.state);
    if (triggerDecision?.kind !== 'triggerTargets') throw new Error('expected triggerTargets');
    r = apply(r, {
      type: 'chooseTriggerTargets',
      player: 0,
      oid: triggerDecision.oid,
      targets: [null],
      multiTargets: { 0: [{ kind: 'permanent', oid: oppAOid }] },
      damageAllocations: { 0: [2] },
    });

    // Opponent destroys Polukranos in response to the monstrous trigger.
    r = apply(r, { type: 'passPriority', player: 0 });
    r = apply(r, {
      type: 'castSpell',
      player: 1,
      oid: handOidOf(r.state, 1, 'Murder'),
      targets: [{ kind: 'permanent', oid: polukranosOid }],
    });
    r = passBoth(r);
    r = passBoth(r);

    // Polukranos is in graveyard, and its trigger still dealt 2 lethal damage to oppA via LKI.
    expect(lookupObject(r.state.objects, polukranosOid)?.zone).toBe('graveyard');
    expect(lookupObject(r.state.objects, oppAOid)?.zone).toBe('graveyard');
  });

  it('enforces staged plural targeting and damage allocation bounded by monstrosity X', () => {
    const polukranos = polukranosWorldEater();
    const oppA = creature('Savannah Lions', 2, 2);
    const oppB = creature('Goblin Piker', 2, 1);

    let r = scenario({
      active: 0,
      step: 'precombatMain',
      battlefield: [
        { card: polukranos, controller: 0 },
        { card: FOREST, controller: 0 },
        { card: FOREST, controller: 0 },
        { card: FOREST, controller: 0 },
        { card: oppA, controller: 1 },
        { card: oppB, controller: 1 },
      ],
    });
    const polukranosOid = oidOf(r.state, 'Polukranos, World Eater');
    const oppAOid = oidOf(r.state, 'Savannah Lions');
    const oppBOid = oidOf(r.state, 'Goblin Piker');

    // Activate with X = 1 ({2}{G}): at most 1 opponent creature may be targeted.
    r = apply(r, {
      type: 'activateAbility',
      player: 0,
      oid: polukranosOid,
      abilityIndex: 0,
      targets: [null],
      sacrifices: [],
      x: 1,
    });
    r = passBoth(r);

    const triggerDecision = pendingDecision(r.state);
    expect(triggerDecision?.kind).toBe('triggerTargets');
    if (triggerDecision?.kind !== 'triggerTargets') throw new Error('expected triggerTargets');

    // Begin staged plural targeting (no multiTargets provided).
    r = apply(r, {
      type: 'chooseTriggerTargets',
      player: 0,
      oid: triggerDecision.oid,
      targets: [null],
    });
    const pick1 = pendingDecision(r.state);
    expect(pick1?.kind).toBe('pluralTargets');
    if (pick1?.kind !== 'pluralTargets') throw new Error('expected pluralTargets');

    // Pick oppB as the 1 target.
    r = apply(r, {
      type: 'choosePluralTarget',
      player: 0,
      oid: pick1.oid,
      target: { kind: 'permanent', oid: oppBOid },
    });

    // With X = 1 and 1 target already selected, no second target may be added; only finish (null) is offered.
    const pick2 = pendingDecision(r.state);
    expect(pick2?.kind).toBe('pluralTargets');
    if (pick2?.kind !== 'pluralTargets') throw new Error('expected pluralTargets');
    expect(pick2.options).toEqual([{ type: 'choosePluralTarget', player: 0, oid: pick2.oid, target: null }]);
    r = apply(r, { type: 'choosePluralTarget', player: 0, oid: pick2.oid, target: null });

    // Damage allocation must assign exactly 1 damage.
    const alloc = pendingDecision(r.state);
    expect(alloc?.kind).toBe('damageAllocation');
    if (alloc?.kind !== 'damageAllocation') throw new Error('expected damageAllocation');
    expect(alloc.total).toBe(1);
    r = apply(r, { type: 'allocateDividedDamage', player: 0, oid: alloc.oid, amount: 1 });
    r = passBoth(r);

    expect(lookupObject(r.state.objects, oppBOid)?.zone).toBe('graveyard');
    expect(lookupObject(r.state.objects, oppAOid)?.zone).toBe('battlefield');
    expect(lookupObject(r.state.objects, polukranosOid)?.damage).toBe(2);
  });
});

describe('Wave 13a: KTK Mardu Raid mechanics', () => {
  it('Rush of Battle buffs all your creatures +2/+1 and grants lifelink only to Warriors', () => {
    const rush = rushOfBattle();
    expect(renderOracleText(rush)).toBe(
      'Creatures you control get +2/+1 until end of turn. Warrior creatures you control gain lifelink until end of turn. (Damage dealt by those Warriors also causes their controller to gain that much life.)',
    );

    const warrior = creature('Mardu Hateblade', 1, 1, { subtypes: ['Human', 'Warrior'] });
    const bear = creature('Grizzly Bears', 2, 2, { subtypes: ['Bear'] });

    let r = scenario({
      active: 0,
      step: 'precombatMain',
      hands: [[rush], []],
      battlefield: [
        { card: warrior, controller: 0 },
        { card: bear, controller: 0 },
        { card: PLAINS, controller: 0 },
        { card: PLAINS, controller: 0 },
        { card: PLAINS, controller: 0 },
        { card: PLAINS, controller: 0 },
      ],
    });
    const warriorOid = oidOf(r.state, 'Mardu Hateblade');
    const bearOid = oidOf(r.state, 'Grizzly Bears');

    r = apply(r, {
      type: 'castSpell',
      player: 0,
      oid: handOidOf(r.state, 0, 'Rush of Battle'),
      targets: [null, null],
    });
    r = passBoth(r);

    expect(powerOf(r.state, warriorOid)).toBe(3);
    expect(toughnessOf(r.state, warriorOid)).toBe(2);
    expect(hasKeyword(r.state, warriorOid, 'lifelink')).toBe(true);

    expect(powerOf(r.state, bearOid)).toBe(4);
    expect(toughnessOf(r.state, bearOid)).toBe(3);
    expect(hasKeyword(r.state, bearOid, 'lifelink')).toBe(false);

    r = advanceToDeclareAttackers(r, 0);
    r = playCombat(r, { attackers: [warriorOid, bearOid] });
    // 3 + 4 = 7 combat damage to opponent, only the 3 from the Warrior heals player 0.
    expect(r.state.players[1].life).toBe(13);
    expect(r.state.players[0].life).toBe(23);
  });

  it("War-Name Aspirant enters with a +1/+1 counter only with Raid and can't be blocked by power 1 or less", () => {
    const aspirant = warNameAspirant();
    expect(renderOracleText(aspirant)).toBe(
      "Raid — This creature enters with a +1/+1 counter on it if you attacked this turn.\nThis creature can't be blocked by creatures with power 1 or less.",
    );

    const attacker = creature('Goblin Piker', 2, 1);
    const smallBlocker = creature('Squire', 1, 2);
    const bigBlocker = creature('Grizzly Bears', 2, 2);

    // Without attacking first: enters as 2/1 with 0 counters.
    let r = scenario({
      active: 0,
      step: 'precombatMain',
      hands: [[aspirant, aspirant], []],
      battlefield: [
        { card: attacker, controller: 0 },
        { card: MOUNTAIN, controller: 0 },
        { card: MOUNTAIN, controller: 0 },
        { card: MOUNTAIN, controller: 0 },
        { card: MOUNTAIN, controller: 0 },
        { card: smallBlocker, controller: 1 },
        { card: bigBlocker, controller: 1 },
      ],
      libraries: [
        [MOUNTAIN, MOUNTAIN, MOUNTAIN],
        [MOUNTAIN, MOUNTAIN, MOUNTAIN],
      ],
    });
    const firstHand = r.state.players[0].hand[0]!;
    r = apply(r, { type: 'castSpell', player: 0, oid: firstHand, targets: [] });
    r = passBoth(r);
    const firstBattlefield = r.state.battlefield.find(
      (oid) => lookupObject(r.state.objects, oid)?.card.name === 'War-Name Aspirant',
    )!;
    expect(counterCount(lookupObject(r.state.objects, firstBattlefield)!.counters, 'plusOnePlusOne')).toBe(0);
    expect(powerOf(r.state, firstBattlefield)).toBe(2);

    // Attack with Goblin Piker, then cast the second War-Name Aspirant in postcombatMain -> enters with +1/+1 counter (3/2).
    const pikerOid = oidOf(r.state, 'Goblin Piker');
    r = advanceToDeclareAttackers(r, 0);
    r = playCombat(r, { attackers: [pikerOid] });
    r = advanceToStep(r, 'postcombatMain', 0);
    const secondHand = r.state.players[0].hand[0]!;
    r = apply(r, { type: 'castSpell', player: 0, oid: secondHand, targets: [] });
    r = passBoth(r);
    const secondBattlefield = r.state.battlefield.find(
      (oid) =>
        oid !== firstBattlefield && lookupObject(r.state.objects, oid)?.card.name === 'War-Name Aspirant',
    )!;
    expect(counterCount(lookupObject(r.state.objects, secondBattlefield)!.counters, 'plusOnePlusOne')).toBe(
      1,
    );
    expect(powerOf(r.state, secondBattlefield)).toBe(3);

    // Verify blocking restriction: 1/2 Squire cannot block War-Name Aspirant, 2/2 Grizzly Bears can.
    r = advanceToStep(r, 'precombatMain', 1);
    r = advanceToStep(r, 'precombatMain', 0);
    r = advanceToStep(r, 'beginCombat', 0);
    r = apply(r, { type: 'passPriority', player: 0 });
    r = apply(r, { type: 'passPriority', player: 1 });
    r = apply(r, {
      type: 'declareAttackers',
      player: 0,
      attackers: [{ oid: firstBattlefield, defender: 1 }],
    });
    r = apply(r, { type: 'passPriority', player: 0 });
    r = apply(r, { type: 'passPriority', player: 1 });

    const blockDecision = pendingDecision(r.state);
    expect(blockDecision?.kind).toBe('declareBlockers');
    if (blockDecision?.kind !== 'declareBlockers') throw new Error('expected declareBlockers');
    const squireOid = oidOf(r.state, 'Squire');
    const bearOid = oidOf(r.state, 'Grizzly Bears');
    const legalBlocks = blockDecision.options.filter(
      (opt): opt is Extract<Action, { type: 'declareBlockers' }> => opt.type === 'declareBlockers',
    );
    expect(legalBlocks.some((opt) => opt.blocks.some((b) => b.blocker === squireOid))).toBe(false);
    expect(legalBlocks.some((opt) => opt.blocks.some((b) => b.blocker === bearOid))).toBe(true);
  });

  it('Butcher of the Horde lets its controller choose vigilance, lifelink, or haste as the ability resolves', () => {
    const butcher = butcherOfTheHorde();
    expect(renderOracleText(butcher)).toBe(
      'Flying\nSacrifice another creature: This creature gains your choice of vigilance, lifelink, or haste until end of turn.',
    );

    const fodder = creature('Goblin Piker', 2, 1);
    let r = scenario({
      active: 0,
      step: 'precombatMain',
      battlefield: [
        { card: butcher, controller: 0 },
        { card: fodder, controller: 0 },
      ],
    });
    const butcherOid = oidOf(r.state, 'Butcher of the Horde');
    const fodderOid = oidOf(r.state, 'Goblin Piker');

    r = apply(r, {
      type: 'activateAbility',
      player: 0,
      oid: butcherOid,
      abilityIndex: 0,
      targets: [null],
      sacrifices: [fodderOid],
    });
    r = passBoth(r);

    const kwDecision = pendingDecision(r.state);
    expect(kwDecision?.kind).toBe('grantKeyword');
    if (kwDecision?.kind !== 'grantKeyword') throw new Error('expected grantKeyword');
    expect(kwDecision.keywords).toEqual(['vigilance', 'lifelink', 'haste']);

    r = apply(r, { type: 'chooseGrantKeyword', player: 0, keyword: 'lifelink' });
    expect(hasKeyword(r.state, butcherOid, 'lifelink')).toBe(true);
    expect(hasKeyword(r.state, butcherOid, 'vigilance')).toBe(false);
    expect(hasKeyword(r.state, butcherOid, 'haste')).toBe(false);
    expect(lookupObject(r.state.objects, fodderOid)?.zone).toBe('graveyard');
  });

  it('Crackling Doom deals 2 to each opponent and forces sacrifice of greatest-power creature (choosing among ties)', () => {
    const doom = cracklingDoom();
    expect(renderOracleText(doom)).toBe(
      'Crackling Doom deals 2 damage to each opponent. Each opponent sacrifices a creature with the greatest power among creatures that player controls.',
    );

    const small = creature('Squire', 1, 2);
    const big1 = creature('Hill Giant', 4, 4);
    const big2 = creature('Craw Wurm', 4, 3);

    // Case 1: Unique greatest power -> auto-sacrificed without choice.
    let r = scenario({
      active: 0,
      step: 'precombatMain',
      hands: [[doom], []],
      battlefield: [
        { card: MOUNTAIN, controller: 0 },
        { card: PLAINS, controller: 0 },
        { card: SWAMP, controller: 0 },
        { card: small, controller: 1 },
        { card: big1, controller: 1 },
      ],
    });
    const smallOid = oidOf(r.state, 'Squire');
    const big1Oid = oidOf(r.state, 'Hill Giant');
    r = apply(r, {
      type: 'castSpell',
      player: 0,
      oid: handOidOf(r.state, 0, 'Crackling Doom'),
      targets: [null, null],
    });
    r = passBoth(r);
    expect(r.state.players[1].life).toBe(18);
    expect(lookupObject(r.state.objects, big1Oid)?.zone).toBe('graveyard');
    expect(lookupObject(r.state.objects, smallOid)?.zone).toBe('battlefield');

    // Case 2: Tie for greatest power -> opponent chooses ONLY among tied 4-power creatures (never the 1-power Squire).
    let rTie = scenario({
      active: 0,
      step: 'precombatMain',
      hands: [[doom], []],
      battlefield: [
        { card: MOUNTAIN, controller: 0 },
        { card: PLAINS, controller: 0 },
        { card: SWAMP, controller: 0 },
        { card: small, controller: 1 },
        { card: big1, controller: 1 },
        { card: big2, controller: 1 },
      ],
    });
    const tieSmall = oidOf(rTie.state, 'Squire');
    const tieBig1 = oidOf(rTie.state, 'Hill Giant');
    const tieBig2 = oidOf(rTie.state, 'Craw Wurm');
    rTie = apply(rTie, {
      type: 'castSpell',
      player: 0,
      oid: handOidOf(rTie.state, 0, 'Crackling Doom'),
      targets: [null, null],
    });
    rTie = passBoth(rTie);
    const sacDecision = pendingDecision(rTie.state);
    expect(sacDecision?.kind).toBe('permanentSacrifice');
    if (sacDecision?.kind !== 'permanentSacrifice') throw new Error('expected permanentSacrifice');
    expect(sacDecision.player).toBe(1);
    expect(sacDecision.permanents).toHaveLength(2);
    expect(sacDecision.permanents).toContain(tieBig1);
    expect(sacDecision.permanents).toContain(tieBig2);
    expect(sacDecision.permanents).not.toContain(tieSmall);
    const sacOption = sacDecision.options.find(
      (opt) => opt.type === 'sacrificePermanent' && opt.oid === tieBig2,
    )!;
    expect(sacOption).toBeDefined();
    rTie = apply(rTie, sacOption);
    expect(lookupObject(rTie.state.objects, tieBig2)?.zone).toBe('graveyard');
    expect(lookupObject(rTie.state.objects, tieBig1)?.zone).toBe('battlefield');
    expect(lookupObject(rTie.state.objects, tieSmall)?.zone).toBe('battlefield');
  });

  it('Mardu Charm mode 2 creates two 1/1 Warriors with first strike until end of turn, and mode 3 discards noncreature nonland', () => {
    const charm = marduCharm();
    expect(renderOracleText(charm)).toBe(
      'Choose one —\n• Mardu Charm deals 4 damage to target creature.\n• Create two 1/1 white Warrior creature tokens. They gain first strike until end of turn.\n• Target opponent reveals their hand. You choose a noncreature, nonland card from it. That player discards that card.',
    );

    // Mode 2: Two 1/1 Warriors with temporary first strike.
    let r = scenario({
      active: 0,
      step: 'precombatMain',
      hands: [[charm], []],
      battlefield: [
        { card: MOUNTAIN, controller: 0 },
        { card: PLAINS, controller: 0 },
        { card: SWAMP, controller: 0 },
      ],
      libraries: [
        [MOUNTAIN, MOUNTAIN],
        [MOUNTAIN, MOUNTAIN],
      ],
    });
    r = apply(r, {
      type: 'castSpell',
      player: 0,
      oid: handOidOf(r.state, 0, 'Mardu Charm'),
      mode: 1,
      targets: [null],
    });
    r = passBoth(r);
    const tokens = r.state.battlefield.filter((oid) => lookupObject(r.state.objects, oid)?.token === true);
    expect(tokens).toHaveLength(2);
    for (const tokenOid of tokens) {
      expect(hasKeyword(r.state, tokenOid, 'firstStrike')).toBe(true);
    }
    // At cleanup / next turn, first strike expires.
    r = advanceToStep(r, 'precombatMain', 1);
    for (const tokenOid of tokens) {
      expect(hasKeyword(r.state, tokenOid, 'firstStrike')).toBe(false);
    }

    // Mode 3: Opponent reveals hand with land, creature, and two noncreature nonland spells -> only the two spells are offered.
    const rush = rushOfBattle();
    const doom = cracklingDoom();
    const bear = creature('Grizzly Bears', 2, 2);
    let r3 = scenario({
      active: 0,
      step: 'precombatMain',
      hands: [[charm], [FOREST, bear, rush, doom]],
      battlefield: [
        { card: MOUNTAIN, controller: 0 },
        { card: PLAINS, controller: 0 },
        { card: SWAMP, controller: 0 },
      ],
    });
    const rushHandOid = handOidOf(r3.state, 1, 'Rush of Battle');
    const doomHandOid = handOidOf(r3.state, 1, 'Crackling Doom');
    r3 = apply(r3, {
      type: 'castSpell',
      player: 0,
      oid: handOidOf(r3.state, 0, 'Mardu Charm'),
      mode: 2,
      targets: [{ kind: 'player', player: 1 }],
    });
    r3 = passBoth(r3);
    const discardDecision = pendingDecision(r3.state);
    expect(discardDecision?.kind).toBe('handDiscard');
    if (discardDecision?.kind !== 'handDiscard') throw new Error('expected handDiscard');
    expect(discardDecision.player).toBe(0);
    expect(discardDecision.hand).toHaveLength(2);
    expect(discardDecision.hand).toContain(rushHandOid);
    expect(discardDecision.hand).toContain(doomHandOid);
    const discardOption = discardDecision.options.find(
      (opt) => opt.type === 'chooseDiscards' && opt.oids.includes(rushHandOid),
    )!;
    expect(discardOption).toBeDefined();
    r3 = apply(r3, discardOption);
    expect(lookupObject(r3.state.objects, rushHandOid)?.zone).toBe('graveyard');
    expect(lookupObject(r3.state.objects, doomHandOid)?.zone).toBe('hand');
  });
});
