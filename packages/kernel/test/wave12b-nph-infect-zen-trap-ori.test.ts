import { mana, parseCard, renderOracleText, type Card } from '@mtg/dsl';
import {
  characteristicsOf,
  hasKeyword,
  hasKeywordAbility,
  lookupObject,
  pendingDecision,
  playerOf,
  powerOf,
  scenario,
  toughnessOf,
  validateAction,
  type Action,
  type ReduceResult,
} from '@mtg/kernel';
import { describe, expect, it } from 'vitest';
import { FOREST, ISLAND, MOUNTAIN, PLAINS, SWAMP, creature, instant } from './cards';
import { apply, handOidOf, oidOf } from './helpers';

function pestilentSouleater(): Card {
  return parseCard({
    id: 'nph-149',
    name: 'Pestilent Souleater',
    set: { code: 'NPH', collectorNumber: 149 },
    rarity: 'common',
    colors: [],
    supertypes: [],
    subtypes: ['Phyrexian', 'Insect'],
    keywords: [],
    effects: [],
    kind: 'creature',
    artifact: true,
    manaCost: mana({ generic: 5 }),
    power: 3,
    toughness: 3,
    abilities: [
      {
        kind: 'activated',
        cost: { mana: mana({ phyrexian: { B: 1 } }), tapSelf: false, sacrificeSelf: false },
        printedPhyrexianReminder: true,
        printedSourceReference: 'thisCreature',
        effects: [
          {
            kind: 'grantKeywordUntilEndOfTurn',
            keyword: 'infect',
            target: { kind: 'selfCreature' },
            printedReminder: 'alternate',
          },
        ],
      },
    ],
  });
}

function lashwrithe(): Card {
  return parseCard({
    id: 'nph-143',
    name: 'Lashwrithe',
    set: { code: 'NPH', collectorNumber: 143 },
    rarity: 'rare',
    colors: [],
    supertypes: [],
    subtypes: ['Equipment'],
    keywords: [],
    keywordAbilities: [{ kind: 'livingWeapon' }],
    printedKeywordReminders: ['livingWeapon'],
    effects: [],
    kind: 'artifact',
    manaCost: mana({ generic: 4 }),
    abilities: [
      {
        kind: 'activated',
        cost: { mana: mana({ phyrexian: { B: 2 } }), tapSelf: false, sacrificeSelf: false },
        printedPhyrexianReminder: true,
        effects: [],
        attach: {
          modifications: [
            {
              kind: 'statBonusPer',
              power: 1,
              toughness: 1,
              each: { kind: 'landsWithSubtype', subtype: 'Swamp', whose: 'you' },
            },
          ],
        },
      },
    ],
  });
}

function whiplashTrap(): Card {
  return parseCard({
    id: 'zen-77',
    name: 'Whiplash Trap',
    set: { code: 'ZEN', collectorNumber: 77 },
    rarity: 'common',
    colors: ['U'],
    supertypes: [],
    subtypes: ['Trap'],
    keywords: [],
    abilities: [],
    kind: 'instant',
    manaCost: mana({ generic: 3, U: 2 }),
    alternativeCost: {
      kind: 'conditionalMana',
      condition: { kind: 'opponentCreaturesEnteredThisTurnAtLeast', count: 2 },
      mana: mana({ U: 1 }),
    },
    effects: [
      {
        kind: 'returnToHand',
        target: { kind: 'targetCreature', count: 2, minimum: 2 },
      },
    ],
  });
}

function lethargyTrap(): Card {
  return parseCard({
    id: 'zen-51',
    name: 'Lethargy Trap',
    set: { code: 'ZEN', collectorNumber: 51 },
    rarity: 'common',
    colors: ['U'],
    supertypes: [],
    subtypes: ['Trap'],
    keywords: [],
    abilities: [],
    kind: 'instant',
    manaCost: mana({ generic: 3, U: 1 }),
    alternativeCost: {
      kind: 'conditionalMana',
      condition: { kind: 'attackingCreaturesAtLeast', count: 3 },
      mana: mana({ U: 1 }),
    },
    effects: [
      {
        kind: 'pumpUntilEndOfTurn',
        power: -3,
        toughness: 0,
        target: { kind: 'noTarget' },
        scope: 'allPermanents',
        scopeFilter: { cardTypes: ['creature'], combat: 'attacking' },
      },
    ],
  });
}

function abbotOfKeralKeep(): Card {
  return parseCard({
    id: 'ori-127',
    name: 'Abbot of Keral Keep',
    set: { code: 'ORI', collectorNumber: 127 },
    rarity: 'rare',
    colors: ['R'],
    supertypes: [],
    subtypes: ['Human', 'Monk'],
    keywords: [],
    effects: [],
    kind: 'creature',
    manaCost: mana({ generic: 1, R: 1 }),
    power: 2,
    toughness: 1,
    abilities: [
      {
        kind: 'triggered',
        condition: 'youCastNoncreatureSpell',
        printedSourceReference: 'thisCreature',
        effects: [
          {
            kind: 'pumpUntilEndOfTurn',
            power: 1,
            toughness: 1,
            target: { kind: 'selfCreature' },
          },
        ],
      },
      {
        kind: 'triggered',
        condition: 'selfEnters',
        printedSourceReference: 'thisCreature',
        effects: [{ kind: 'exileTopCardsMayPlay', count: 1 }],
      },
    ],
  });
}

function infectiousBloodlust(): Card {
  return parseCard({
    id: 'ori-152',
    name: 'Infectious Bloodlust',
    set: { code: 'ORI', collectorNumber: 152 },
    rarity: 'common',
    colors: ['R'],
    supertypes: [],
    subtypes: ['Aura'],
    keywords: [],
    effects: [],
    kind: 'enchantment',
    manaCost: mana({ generic: 1, R: 1 }),
    aura: {
      enchant: 'creature',
      modifications: [
        { kind: 'statBonus', power: 2, toughness: 1 },
        { kind: 'grantKeyword', keyword: 'haste' },
        { kind: 'attacksEachCombatIfAble' },
      ],
    },
    abilities: [
      {
        kind: 'triggered',
        condition: 'enchantedCreatureDies',
        optional: true,
        effects: [
          {
            kind: 'searchLibrary',
            filter: { names: ['Infectious Bloodlust'] },
            destination: 'hand',
            reveal: true,
          },
        ],
      },
    ],
  });
}

function lands(card: Card, count: number, controller: 0 | 1) {
  return Array.from({ length: count }, () => ({ card, controller }));
}

function passOnce(start: ReduceResult): ReduceResult {
  const decision = pendingDecision(start.state);
  if (decision === null) return start;
  const pass = decision.options.find((option) => option.type === 'passPriority');
  if (pass === undefined) throw new Error(`expected passPriority, got ${decision.kind}`);
  return apply(start, pass);
}

function passBoth(start: ReduceResult): ReduceResult {
  return passOnce(passOnce(start));
}

function advanceToStep(start: ReduceResult, step: string, active?: 0 | 1): ReduceResult {
  let current = start;
  for (let guard = 0; guard < 100; guard += 1) {
    if (
      current.state.turn.step === step &&
      (active === undefined || current.state.turn.active === active)
    ) {
      return current;
    }
    const decision = pendingDecision(current.state);
    if (decision === null) break;
    if (decision.kind === 'declareAttackers') {
      current = apply(current, { type: 'declareAttackers', player: decision.player, attackers: [] });
    } else if (decision.kind === 'declareBlockers') {
      current = apply(current, { type: 'declareBlockers', player: decision.player, blocks: [] });
    } else {
      current = apply(current, { type: 'passPriority', player: decision.player });
    }
  }
  return current;
}

describe('wave12b: NPH infect & Phyrexian equip, ZEN Traps, ORI impulse draw & Aura search', () => {
  it('Pestilent Souleater pays Phyrexian life to grant infect until end of turn and deals poison counters', () => {
    const souleater = pestilentSouleater();
    expect(renderOracleText(souleater)).toBe(
      '{B/P}: This creature gains infect until end of turn. ({B/P} can be paid with either {B} or 2 life. A creature with infect deals damage to creatures in the form of -1/-1 counters and to players in the form of poison counters.)',
    );

    const start = scenario({
      active: 0,
      battlefield: [
        { card: souleater, controller: 0 },
        { card: creature('Grizzly Bears', 2, 2, { cost: { generic: 1, G: 1 } }), controller: 1 },
      ],
      hands: [[], []],
      libraries: [
        [SWAMP, SWAMP],
        [SWAMP, SWAMP],
      ],
    });
    const eaterOid = oidOf(start.state, 'Pestilent Souleater');
    const bearOid = oidOf(start.state, 'Grizzly Bears');

    // Pay 2 life (no Swamp on board) to gain infect until end of turn.
    const activated = passBoth(
      apply(start, {
        type: 'activateAbility',
        player: 0,
        oid: eaterOid,
        abilityIndex: 0,
        targets: [null],
        sacrifices: [],
        lifePaid: ['B'],
      }),
    );
    expect(playerOf(activated.state, 0).life).toBe(18);
    expect(hasKeywordAbility(activated.state, eaterOid, 'infect')).toBe(true);

    // Attack unblocked: deals 3 poison counters to opponent instead of life loss.
    const atAttackers = advanceToStep(activated, 'declareAttackers', 0);
    const attacked = apply(atAttackers, {
      type: 'declareAttackers',
      player: 0,
      attackers: [{ oid: eaterOid, defender: 1 }],
    });
    const atBlockers = advanceToStep(attacked, 'declareBlockers', 0);
    const unblocked = apply(atBlockers, { type: 'declareBlockers', player: 1, blocks: [] });
    const afterCombat = advanceToStep(unblocked, 'postcombatMain', 0);
    expect(playerOf(afterCombat.state, 1).life).toBe(20);
    expect(playerOf(afterCombat.state, 1).poison).toBe(3);

    // Next turn, infect has expired at cleanup.
    const nextTurn = advanceToStep(afterCombat, 'precombatMain', 1);
    expect(hasKeywordAbility(nextTurn.state, eaterOid, 'infect')).toBe(false);
    expect(lookupObject(nextTurn.state.objects, bearOid)?.zone).toBe('battlefield');
  });

  it('Pestilent Souleater deals -1/-1 counters to blockers and refuses Phyrexian life payment below 2 life', () => {
    const souleater = pestilentSouleater();
    const tortoise = creature('Giant Tortoise', 1, 4, { cost: { generic: 1, U: 1 } });
    const start = scenario({
      active: 0,
      life: [1, 20],
      battlefield: [
        { card: souleater, controller: 0 },
        { card: SWAMP, controller: 0 },
        { card: tortoise, controller: 1 },
      ],
      hands: [[], []],
      libraries: [
        [SWAMP, SWAMP],
        [SWAMP, SWAMP],
      ],
    });
    const eaterOid = oidOf(start.state, 'Pestilent Souleater');
    const tortoiseOid = oidOf(start.state, 'Giant Tortoise');

    // Cannot pay 2 life at 1 life.
    expect(
      validateAction(start.state, {
        type: 'activateAbility',
        player: 0,
        oid: eaterOid,
        abilityIndex: 0,
        targets: [null],
        sacrifices: [],
        lifePaid: ['B'],
      }),
    ).not.toBeNull();

    // Can pay {B} instead of 2 life.
    const activated = passBoth(
      apply(start, {
        type: 'activateAbility',
        player: 0,
        oid: eaterOid,
        abilityIndex: 0,
        targets: [null],
        sacrifices: [],
        lifePaid: [],
      }),
    );
    expect(playerOf(activated.state, 0).life).toBe(1);
    expect(hasKeywordAbility(activated.state, eaterOid, 'infect')).toBe(true);

    const atAttackers = advanceToStep(activated, 'declareAttackers', 0);
    const attacked = apply(atAttackers, {
      type: 'declareAttackers',
      player: 0,
      attackers: [{ oid: eaterOid, defender: 1 }],
    });
    const atBlockers = advanceToStep(attacked, 'declareBlockers', 0);
    const blocked = apply(atBlockers, {
      type: 'declareBlockers',
      player: 1,
      blocks: [{ blocker: tortoiseOid, attacker: eaterOid }],
    });
    const afterCombat = advanceToStep(blocked, 'postcombatMain', 0);
    expect(lookupObject(afterCombat.state.objects, tortoiseOid)?.counters.minusOneMinusOne).toBe(3);
    expect(toughnessOf(afterCombat.state, tortoiseOid)).toBe(1);
  });

  it('Lashwrithe living weapon scales with Swamps and supports Phyrexian equip costs', () => {
    const writhe = lashwrithe();
    expect(renderOracleText(writhe)).toBe(
      'Living weapon (When this Equipment enters, create a 0/0 black Phyrexian Germ creature token, then attach this to it.)\nEquipped creature gets +1/+1 for each Swamp you control.\nEquip {B/P}{B/P} ({B/P} can be paid with either {B} or 2 life.)',
    );

    const bear = creature('Grizzly Bears', 2, 2, { cost: { generic: 1, G: 1 } });
    const start = scenario({
      active: 0,
      battlefield: [
        ...lands(SWAMP, 2, 0),
        ...lands(PLAINS, 2, 0),
        { card: bear, controller: 0 },
      ],
      hands: [[writhe, SWAMP], []],
      libraries: [[SWAMP], [SWAMP]],
    });

    // Cast Lashwrithe for {4} -> Living weapon trigger resolves -> 0/0 Germ attached -> 2/2 (2 Swamps).
    const cast = passBoth(
      apply(start, {
        type: 'castSpell',
        player: 0,
        oid: handOidOf(start.state, 0, 'Lashwrithe'),
        targets: [],
      }),
    );
    const resolved = passBoth(cast);
    const writheOid = oidOf(resolved.state, 'Lashwrithe');
    const germOid = resolved.state.battlefield.find(
      (oid) => lookupObject(resolved.state.objects, oid)?.token === true,
    )!;
    expect(germOid).toBeDefined();
    expect(lookupObject(resolved.state.objects, writheOid)?.attachedTo).toBe(germOid);
    expect(powerOf(resolved.state, germOid)).toBe(2);
    expect(toughnessOf(resolved.state, germOid)).toBe(2);

    // Play a 3rd Swamp: Germ dynamically updates to 3/3.
    const withThirdSwamp = apply(resolved, {
      type: 'playLand',
      player: 0,
      oid: handOidOf(resolved.state, 0, 'Swamp'),
    });
    expect(powerOf(withThirdSwamp.state, germOid)).toBe(3);
    expect(toughnessOf(withThirdSwamp.state, germOid)).toBe(3);

    // Equip Grizzly Bears by paying 4 life (both Phyrexian pips with life).
    const bearOid = oidOf(withThirdSwamp.state, 'Grizzly Bears');
    const equipped = passBoth(
      apply(withThirdSwamp, {
        type: 'activateAbility',
        player: 0,
        oid: writheOid,
        abilityIndex: 0,
        targets: [{ kind: 'permanent', oid: bearOid }],
        sacrifices: [],
        lifePaid: ['B', 'B'],
      }),
    );
    expect(playerOf(equipped.state, 0).life).toBe(16);
    expect(lookupObject(equipped.state.objects, writheOid)?.attachedTo).toBe(bearOid);
    expect(powerOf(equipped.state, bearOid)).toBe(5);
    expect(toughnessOf(equipped.state, bearOid)).toBe(5);
    // Unattached 0/0 Germ dies to state-based actions and ceases to exist as a token.
    expect(equipped.state.battlefield).not.toContain(germOid);
  });

  it('Lashwrithe supports mixed {B}+life Phyrexian equip payment and refuses 4 life at 3 life', () => {
    const writhe = lashwrithe();
    const bear = creature('Grizzly Bears', 2, 2, { cost: { generic: 1, G: 1 } });
    const start = scenario({
      active: 0,
      life: [3, 20],
      battlefield: [
        { card: writhe, controller: 0 },
        { card: SWAMP, controller: 0 },
        { card: bear, controller: 0 },
      ],
      hands: [[], []],
      libraries: [[SWAMP], [SWAMP]],
    });
    const writheOid = oidOf(start.state, 'Lashwrithe');
    const bearOid = oidOf(start.state, 'Grizzly Bears');

    // Cannot pay 4 life when at 3 life.
    expect(
      validateAction(start.state, {
        type: 'activateAbility',
        player: 0,
        oid: writheOid,
        abilityIndex: 0,
        targets: [{ kind: 'permanent', oid: bearOid }],
        sacrifices: [],
        lifePaid: ['B', 'B'],
      }),
    ).not.toBeNull();

    // Can pay {B} + 2 life (mixed Phyrexian payment) to equip Grizzly Bears.
    const equipped = passBoth(
      apply(start, {
        type: 'activateAbility',
        player: 0,
        oid: writheOid,
        abilityIndex: 0,
        targets: [{ kind: 'permanent', oid: bearOid }],
        sacrifices: [],
        lifePaid: ['B'],
      }),
    );
    expect(playerOf(equipped.state, 0).life).toBe(1);
    expect(lookupObject(equipped.state.objects, writheOid)?.attachedTo).toBe(bearOid);
    expect(powerOf(equipped.state, bearOid)).toBe(3);
    expect(toughnessOf(equipped.state, bearOid)).toBe(3);
  });

  it('Whiplash Trap counts opponent creature tokens entering the battlefield this turn', () => {
    const trap = whiplashTrap();
    const raiseTheAlarm = instant(
      'Raise the Alarm',
      [
        {
          kind: 'createToken',
          count: 2,
          token: { name: 'Soldier', colors: ['W'], subtypes: ['Soldier'], power: 1, toughness: 1, keywords: [] },
        },
      ],
      { generic: 1, W: 1 },
    );
    const start = scenario({
      active: 1,
      battlefield: [
        { card: ISLAND, controller: 0 },
        ...lands(PLAINS, 2, 1),
      ],
      hands: [[trap], [raiseTheAlarm]],
      libraries: [[ISLAND], [PLAINS]],
    });
    const trapOid = handOidOf(start.state, 0, 'Whiplash Trap');
    const afterTokens = passBoth(
      apply(start, {
        type: 'castSpell',
        player: 1,
        oid: handOidOf(start.state, 1, 'Raise the Alarm'),
        targets: [null],
      }),
    );
    expect(afterTokens.state.turn.creaturesEnteredThisTurn).toEqual([0, 2]);
    const tokens = afterTokens.state.battlefield.filter(
      (oid) => lookupObject(afterTokens.state.objects, oid)?.token === true,
    );
    expect(tokens).toHaveLength(2);
    const p0Window = apply(afterTokens, { type: 'passPriority', player: 1 });
    expect(
      validateAction(p0Window.state, {
        type: 'castSpell',
        player: 0,
        oid: trapOid,
        targets: [null],
        multiTargets: {
          0: [
            { kind: 'permanent', oid: tokens[0]! },
            { kind: 'permanent', oid: tokens[1]! },
          ],
        },
        castingCost: 'alternative',
      }),
    ).toBeNull();
  });

  it('Whiplash Trap unlocks {U} alternative cost only after opponent has two creatures enter this turn and resets next turn', () => {
    const trap = whiplashTrap();
    expect(renderOracleText(trap)).toBe(
      "If an opponent had two or more creatures enter the battlefield under their control this turn, you may pay {U} rather than pay this spell's mana cost.\nReturn two target creatures to their owners' hands.",
    );

    const elfA = creature('Llanowar Elves', 1, 1, { cost: { G: 1 } });
    const elfB = creature('Elvish Mystic', 1, 1, { cost: { G: 1 } });
    const start = scenario({
      active: 1,
      battlefield: [
        { card: ISLAND, controller: 0 },
        { card: creature('Grizzly Bears', 2, 2, { cost: { generic: 1, G: 1 } }), controller: 1 },
        { card: creature('Runeclaw Bear', 2, 2, { cost: { generic: 1, G: 1 } }), controller: 1 },
        ...lands(FOREST, 2, 1),
      ],
      hands: [[trap], [elfA, elfB]],
      libraries: [
        [ISLAND, ISLAND],
        [FOREST, FOREST],
      ],
    });

    const trapOid = handOidOf(start.state, 0, 'Whiplash Trap');
    const bearA = oidOf(start.state, 'Grizzly Bears');
    const bearB = oidOf(start.state, 'Runeclaw Bear');

    // Opponent casts 1st creature -> only 1 creature entered this turn.
    const afterFirst = passBoth(
      apply(start, {
        type: 'castSpell',
        player: 1,
        oid: handOidOf(start.state, 1, 'Llanowar Elves'),
        targets: [],
      }),
    );
    expect(afterFirst.state.turn.creaturesEnteredThisTurn).toEqual([0, 1]);

    // Pass priority to player 0: alternative cost is NOT legal yet (only 1 creature entered).
    const p0Window1 = apply(afterFirst, { type: 'passPriority', player: 1 });
    expect(
      validateAction(p0Window1.state, {
        type: 'castSpell',
        player: 0,
        oid: trapOid,
        targets: [null],
        multiTargets: {
          0: [
            { kind: 'permanent', oid: bearA },
            { kind: 'permanent', oid: bearB },
          ],
        },
        castingCost: 'alternative',
      }),
    ).toBe('the alternative casting cost condition is not met');

    // Back in player 1's main phase (from afterFirst): cast 2nd creature -> 2 creatures entered under opponent's control!
    const afterSecond = passBoth(
      apply(afterFirst, {
        type: 'castSpell',
        player: 1,
        oid: handOidOf(afterFirst.state, 1, 'Elvish Mystic'),
        targets: [],
      }),
    );
    expect(afterSecond.state.turn.creaturesEnteredThisTurn).toEqual([0, 2]);

    // Player 1 passes priority to player 0 -> now {U} alternative cost IS legal and bounces both targets!
    const p0Window2 = apply(afterSecond, { type: 'passPriority', player: 1 });
    const decision = pendingDecision(p0Window2.state)!;
    const altBegin = decision.options.find(
      (action): action is Extract<Action, { type: 'beginCastSpell' }> =>
        action.type === 'beginCastSpell' && action.oid === trapOid && action.castingCost === 'alternative',
    );
    expect(altBegin).toBeDefined();

    const bounced = passBoth(
      apply(p0Window2, {
        type: 'castSpell',
        player: 0,
        oid: trapOid,
        targets: [null],
        multiTargets: {
          0: [
            { kind: 'permanent', oid: bearA },
            { kind: 'permanent', oid: bearB },
          ],
        },
        castingCost: 'alternative',
      }),
    );
    expect(lookupObject(bounced.state.objects, bearA)?.zone).toBe('hand');
    expect(lookupObject(bounced.state.objects, bearB)?.zone).toBe('hand');
    expect(lookupObject(bounced.state.objects, trapOid)?.zone).toBe('graveyard');

    // On the next turn, creaturesEnteredThisTurn is reset.
    const nextTurn = advanceToStep(afterSecond, 'precombatMain', 0);
    expect(nextTurn.state.turn.creaturesEnteredThisTurn).toBeUndefined();
    expect(
      validateAction(nextTurn.state, {
        type: 'castSpell',
        player: 0,
        oid: trapOid,
        targets: [null],
        multiTargets: {
          0: [
            { kind: 'permanent', oid: bearA },
            { kind: 'permanent', oid: bearB },
          ],
        },
        castingCost: 'alternative',
      }),
    ).toBe('the alternative casting cost condition is not met');
  });

  it('Lethargy Trap unlocks {U} alternative cost only when three or more creatures are attacking', () => {
    const trap = lethargyTrap();
    expect(renderOracleText(trap)).toBe(
      "If three or more creatures are attacking, you may pay {U} rather than pay this spell's mana cost.\nAttacking creatures get -3/-0 until end of turn.",
    );

    const start = scenario({
      active: 1,
      step: 'declareAttackers',
      battlefield: [
        { card: ISLAND, controller: 0 },
        { card: creature('Grizzly Bears', 2, 2, { cost: { generic: 1, G: 1 } }), controller: 1 },
        { card: creature('Runeclaw Bear', 2, 2, { cost: { generic: 1, G: 1 } }), controller: 1 },
        { card: creature('Goblin Piker', 2, 1, { cost: { generic: 1, R: 1 } }), controller: 1 },
      ],
      hands: [[trap], []],
      libraries: [[ISLAND], [PLAINS]],
    });
    const trapOid = handOidOf(start.state, 0, 'Lethargy Trap');
    const a1 = oidOf(start.state, 'Grizzly Bears');
    const a2 = oidOf(start.state, 'Runeclaw Bear');
    const a3 = oidOf(start.state, 'Goblin Piker');

    // With 2 attackers: alternative cost is NOT legal.
    const twoAtk = apply(
      apply(start, {
        type: 'declareAttackers',
        player: 1,
        attackers: [
          { oid: a1, defender: 0 },
          { oid: a2, defender: 0 },
        ],
      }),
      { type: 'passPriority', player: 1 },
    );
    expect(
      validateAction(twoAtk.state, {
        type: 'castSpell',
        player: 0,
        oid: trapOid,
        targets: [null],
        castingCost: 'alternative',
      }),
    ).toBe('the alternative casting cost condition is not met');

    // With 3 attackers: alternative cost IS legal and gives all attacking creatures -3/-0.
    const threeAtk = apply(
      apply(start, {
        type: 'declareAttackers',
        player: 1,
        attackers: [
          { oid: a1, defender: 0 },
          { oid: a2, defender: 0 },
          { oid: a3, defender: 0 },
        ],
      }),
      { type: 'passPriority', player: 1 },
    );
    const cast = passBoth(
      apply(threeAtk, {
        type: 'castSpell',
        player: 0,
        oid: trapOid,
        targets: [null],
        castingCost: 'alternative',
      }),
    );
    expect(powerOf(cast.state, a1)).toBe(-1);
    expect(powerOf(cast.state, a2)).toBe(-1);
    expect(powerOf(cast.state, a3)).toBe(-1);
  });

  it('Abbot of Keral Keep exiles top card playable until end of turn (land respecting land drop, spell triggering prowess, expiring next turn)', () => {
    const abbot = abbotOfKeralKeep();
    const shock = instant(
      'Shock',
      [{ kind: 'dealDamage', amount: 2, target: { kind: 'anyTarget' } }],
      { R: 1 },
    );

    // Case 1: Exiles a Mountain, player plays it from exile (and cannot if land drop already used).
    const landScenario = scenario({
      active: 0,
      battlefield: lands(MOUNTAIN, 2, 0),
      hands: [[abbot, PLAINS], []],
      libraries: [
        [MOUNTAIN, SWAMP],
        [SWAMP, SWAMP],
      ],
    });
    const landPlayed = passBoth(
      passBoth(
        apply(landScenario, {
          type: 'castSpell',
          player: 0,
          oid: handOidOf(landScenario.state, 0, 'Abbot of Keral Keep'),
          targets: [],
        }),
      ),
    );
    const exiledLandOid = landPlayed.state.exile[0]!;
    expect(lookupObject(landPlayed.state.objects, exiledLandOid)?.card.name).toBe('Mountain');

    // Playing the exiled land succeeds when land drop is available.
    const playedExiledLand = apply(landPlayed, {
      type: 'playLand',
      player: 0,
      oid: exiledLandOid,
    });
    expect(lookupObject(playedExiledLand.state.objects, exiledLandOid)?.zone).toBe('battlefield');

    // If land drop was already spent on Plains, playing the exiled land is refused.
    const usedLandDrop = apply(landPlayed, {
      type: 'playLand',
      player: 0,
      oid: handOidOf(landPlayed.state, 0, 'Plains'),
    });
    expect(validateAction(usedLandDrop.state, { type: 'playLand', player: 0, oid: exiledLandOid })).not.toBeNull();

    // Case 2: Exiles Shock -> casting Shock from exile pays {R}, triggers Prowess (+1/+1), deals 2 damage.
    const spellScenario = scenario({
      active: 0,
      battlefield: lands(MOUNTAIN, 3, 0),
      hands: [[abbot], []],
      libraries: [
        [shock, MOUNTAIN],
        [SWAMP, SWAMP],
      ],
    });
    const afterAbbot = passBoth(
      passBoth(
        apply(spellScenario, {
          type: 'castSpell',
          player: 0,
          oid: handOidOf(spellScenario.state, 0, 'Abbot of Keral Keep'),
          targets: [],
        }),
      ),
    );
    const abbotOid = oidOf(afterAbbot.state, 'Abbot of Keral Keep');
    const exiledShockOid = afterAbbot.state.exile[0]!;
    expect(lookupObject(afterAbbot.state.objects, exiledShockOid)?.card.name).toBe('Shock');

    const castShock = passBoth(
      passBoth(
        apply(afterAbbot, {
          type: 'castSpell',
          player: 0,
          oid: exiledShockOid,
          targets: [{ kind: 'player', player: 1 }],
        }),
      ),
    );
    expect(playerOf(castShock.state, 1).life).toBe(18);
    expect(powerOf(castShock.state, abbotOid)).toBe(3);
    expect(toughnessOf(castShock.state, abbotOid)).toBe(2);

    // Case 3: Uncast exiled Shock cannot be cast on a later turn.
    const nextTurn = advanceToStep(afterAbbot, 'precombatMain', 1);
    const backToP0 = advanceToStep(nextTurn, 'precombatMain', 0);
    expect(
      validateAction(backToP0.state, {
        type: 'castSpell',
        player: 0,
        oid: exiledShockOid,
        targets: [{ kind: 'player', player: 1 }],
      }),
    ).not.toBeNull();
  });

  it('Infectious Bloodlust grants +2/+1, haste, attacks each combat if able, and searches for another copy when enchanted creature dies', () => {
    const bloodlust = infectiousBloodlust();
    expect(renderOracleText(bloodlust)).toBe(
      'Enchant creature\nEnchanted creature gets +2/+1, has haste, and attacks each combat if able.\nWhen enchanted creature dies, you may search your library for a card named Infectious Bloodlust, reveal it, put it into your hand, then shuffle.',
    );

    const bear = creature('Grizzly Bears', 2, 2, { cost: { generic: 1, G: 1 } });
    const bolt = instant(
      'Lightning Bolt',
      [{ kind: 'dealDamage', amount: 3, target: { kind: 'anyTarget' } }],
      { R: 1 },
    );
    const start = scenario({
      active: 0,
      battlefield: [
        ...lands(FOREST, 2, 0),
        ...lands(MOUNTAIN, 2, 0),
        { card: MOUNTAIN, controller: 1 },
      ],
      hands: [[bear, bloodlust], [bolt]],
      libraries: [
        [SWAMP, bloodlust, PLAINS],
        [SWAMP, SWAMP],
      ],
    });
    const castBear = passBoth(
      apply(start, {
        type: 'castSpell',
        player: 0,
        oid: handOidOf(start.state, 0, 'Grizzly Bears'),
        targets: [],
      }),
    );
    const bearOid = oidOf(castBear.state, 'Grizzly Bears');
    expect(lookupObject(castBear.state.objects, bearOid)?.summoningSick).toBe(true);

    const enchanted = passBoth(
      apply(castBear, {
        type: 'castSpell',
        player: 0,
        oid: handOidOf(castBear.state, 0, 'Infectious Bloodlust'),
        targets: [{ kind: 'permanent', oid: bearOid }],
      }),
    );
    expect(powerOf(enchanted.state, bearOid)).toBe(4);
    expect(toughnessOf(enchanted.state, bearOid)).toBe(3);
    expect(hasKeyword(enchanted.state, bearOid, 'haste')).toBe(true);
    expect(characteristicsOf(enchanted.state, bearOid)?.keywords).toContain('haste');

    // Declare attackers: because it has haste AND attacks each combat if able, declaring no attacks is illegal!
    const atAttackers = advanceToStep(enchanted, 'declareAttackers', 0);
    expect(
      validateAction(atAttackers.state, { type: 'declareAttackers', player: 0, attackers: [] }),
    ).not.toBeNull();
    const attacked = apply(atAttackers, {
      type: 'declareAttackers',
      player: 0,
      attackers: [{ oid: bearOid, defender: 1 }],
    });

    // Opponent kills the enchanted 4/3 creature with 3 damage -> enchantedCreatureDies trigger fires!
    const p1Priority = apply(attacked, { type: 'passPriority', player: 0 });
    const killed = passBoth(
      apply(p1Priority, {
        type: 'castSpell',
        player: 1,
        oid: handOidOf(p1Priority.state, 1, 'Lightning Bolt'),
        targets: [{ kind: 'permanent', oid: bearOid }],
      }),
    );
    // Resolve the optional enchantedCreatureDies trigger -> accept -> choose Infectious Bloodlust from library.
    const atOpt = passBoth(killed);
    const optDecision = pendingDecision(atOpt.state)!;
    expect(optDecision.kind).toBe('optionalTrigger');
    const accepted = apply(atOpt, {
      type: 'answerOptionalTrigger',
      player: 0,
      oid: optDecision.kind === 'optionalTrigger' ? optDecision.oid : '',
      accept: true,
    });
    const searchDecision = pendingDecision(accepted.state)!;
    expect(searchDecision.kind).toBe('searchLibrary');
    const copyInLibrary = playerOf(accepted.state, 0).library.find(
      (oid) => lookupObject(accepted.state.objects, oid)?.card.name === 'Infectious Bloodlust',
    )!;
    expect(copyInLibrary).toBeDefined();
    const searched = apply(accepted, { type: 'searchLibrary', player: 0, found: copyInLibrary });
    expect(lookupObject(searched.state.objects, copyInLibrary)?.zone).toBe('hand');
  });
});
