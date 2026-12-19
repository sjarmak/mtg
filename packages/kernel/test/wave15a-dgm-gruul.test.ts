import { mana, parseCard, renderOracleText, type Card } from '@mtg/dsl';
import {
  canBlock,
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
import { FOREST, MOUNTAIN, creature, instant } from './cards';
import { apply, handOidOf, oidOf } from './helpers';

function battalionScout(): Card {
  return parseCard({
    id: 'w15a-battalion-scout',
    name: 'Battalion Scout',
    rarity: 'rare',
    set: { code: 'TST', collectorNumber: 1 },
    colors: ['R'],
    kind: 'creature',
    subtypes: ['Goblin', 'Soldier'],
    manaCost: mana({ R: 1 }),
    power: 1,
    toughness: 1,
    keywords: ['haste'],
    abilities: [
      {
        kind: 'triggered',
        condition: 'selfAndTwoOthersAttack',
        printedSourceReference: 'thisCreature',
        effects: [
          {
            kind: 'grantKeywordUntilEndOfTurn',
            keyword: 'firstStrike',
            additionalKeywords: ['trample'],
            scope: 'permanentsYouControl',
            scopeFilter: { cardTypes: ['creature'] },
            target: { kind: 'noTarget' },
          },
          {
            kind: 'cantBeBlockedThisTurn',
            by: 'tokens',
            scope: 'permanentsYouControl',
            scopeFilter: { cardTypes: ['creature'] },
            target: { kind: 'noTarget' },
          },
        ],
      },
    ],
  });
}

function evolvingOoze(): Card {
  return parseCard({
    id: 'w15a-evolving-ooze',
    name: 'Evolving Ooze',
    rarity: 'uncommon',
    set: { code: 'TST', collectorNumber: 2 },
    colors: ['G'],
    kind: 'creature',
    subtypes: ['Human', 'Ooze'],
    manaCost: mana({ G: 1 }),
    power: 1,
    toughness: 1,
    keywordAbilities: [{ kind: 'evolve', printedReminder: true }],
    abilities: [
      {
        kind: 'activated',
        cost: {
          mana: mana(),
          tapSelf: false,
          sacrificeSelf: false,
          removeCounter: { counter: 'plusOnePlusOne', count: 2 },
        },
        regenerateSelf: true,
        printedSourceReference: 'thisCreature',
        printedRegenerationReminder: true,
        effects: [],
      },
    ],
  });
}

function bloodrushBeast(): Card {
  return parseCard({
    id: 'w15a-bloodrush-beast',
    name: 'Bloodrush Beast',
    rarity: 'uncommon',
    set: { code: 'TST', collectorNumber: 3 },
    colors: ['R', 'G'],
    kind: 'creature',
    subtypes: ['Beast'],
    manaCost: mana({ generic: 2, R: 1, G: 1 }),
    power: 4,
    toughness: 4,
    keywords: ['trample'],
    abilities: [
      {
        kind: 'activated',
        activationZone: 'hand',
        printedAbilityWord: 'Bloodrush',
        cost: {
          mana: mana({ R: 1, G: 1 }),
          tapSelf: false,
          sacrificeSelf: false,
          discardSelf: true,
        },
        effects: [
          {
            kind: 'pumpUntilEndOfTurn',
            power: 4,
            toughness: 4,
            keyword: 'trample',
            target: { kind: 'targetCreature', filter: { combat: 'attacking' } },
          },
        ],
      },
    ],
  });
}

function bloodrushOgre(): Card {
  return parseCard({
    id: 'w15a-bloodrush-ogre',
    name: 'Bloodrush Ogre',
    rarity: 'rare',
    set: { code: 'TST', collectorNumber: 4 },
    colors: ['R'],
    kind: 'creature',
    subtypes: ['Ogre', 'Warrior'],
    manaCost: mana({ generic: 4, R: 1 }),
    power: 3,
    toughness: 3,
    keywordAbilities: [{ kind: 'doubleStrike' }],
    abilities: [
      {
        kind: 'activated',
        activationZone: 'hand',
        printedAbilityWord: 'Bloodrush',
        cost: {
          mana: mana({ generic: 3, R: 2 }),
          tapSelf: false,
          sacrificeSelf: false,
          discardSelf: true,
        },
        effects: [
          {
            kind: 'pumpUntilEndOfTurn',
            power: 3,
            toughness: 3,
            target: { kind: 'targetCreature', filter: { combat: 'attacking' } },
          },
          {
            kind: 'grantKeywordUntilEndOfTurn',
            keyword: 'doubleStrike',
            target: { kind: 'thatCreature' },
          },
        ],
      },
    ],
  });
}

function attackingChant(): Card {
  return parseCard({
    id: 'w15a-attacking-chant',
    name: 'Attacking Chant',
    rarity: 'uncommon',
    set: { code: 'TST', collectorNumber: 5 },
    colors: ['R', 'G'],
    kind: 'enchantment',
    manaCost: mana({ generic: 2, R: 1, G: 1 }),
    abilities: [
      {
        kind: 'static',
        scope: 'creaturesYouControl',
        subtype: null,
        filter: { attacking: true },
        printedStaticRunLength: 2,
        modification: { kind: 'statBonus', power: 1, toughness: 0 },
      },
      {
        kind: 'static',
        scope: 'creaturesYouControl',
        subtype: null,
        filter: { attacking: true },
        modification: { kind: 'grantKeyword', keyword: 'menace' },
      },
    ],
  });
}

const makeTokenSpell = instant(
  'Make Token',
  [
    {
      kind: 'createToken',
      count: 1,
      token: { name: 'Goblin', power: 1, toughness: 1, colors: ['R'], subtypes: ['Goblin'], keywords: [] },
    },
  ],
  { R: 1 },
);

const destroySpell = instant(
  'Destroy Probe',
  [{ kind: 'destroyPermanent', target: { kind: 'targetCreature' } }],
  { R: 1 },
);

const shrinkSpell = instant(
  'Shrink Probe',
  [{ kind: 'pumpUntilEndOfTurn', power: -3, toughness: 0, target: { kind: 'targetCreature' } }],
  { R: 1 },
);

const raiderA = creature('Raider A', 2, 2);
const raiderB = creature('Raider B', 2, 2);
const defenderBear = creature('Defender Bear', 2, 2);
const defenderElf = creature('Defender Elf', 1, 1);
const twoOne = creature('Two One', 2, 1, { cost: { G: 1 } });
const oneThree = creature('One Three', 1, 3, { cost: { G: 1 } });
const fourOne = creature('Four One', 4, 1, { cost: { G: 1 } });

const DEFAULT_LIBRARIES: readonly [readonly Card[], readonly Card[]] = [
  [FOREST, FOREST, FOREST, FOREST],
  [MOUNTAIN, MOUNTAIN, MOUNTAIN, MOUNTAIN],
];

function advanceToDecision(
  r: ReduceResult,
  predicate: (r: ReduceResult) => boolean,
): ReduceResult {
  let current = r;
  for (let i = 0; i < 60; i += 1) {
    if (predicate(current)) return current;
    const decision = pendingDecision(current.state);
    if (decision === null) throw new Error('game ended unexpectedly');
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
  throw new Error('did not reach target decision');
}

function resolveAll(r: ReduceResult): ReduceResult {
  let current = r;
  for (let i = 0; i < 20 && current.state.stack.length > 0; i += 1) {
    const decision = pendingDecision(current.state);
    if (decision?.kind !== 'priority') break;
    current = apply(current, { type: 'passPriority', player: decision.player });
  }
  return current;
}

describe('Wave 15A kernel gameplay: Battalion, Evolve+Regen, Bloodrush, Attacking Anthem', () => {
  it('Battalion triggers only with at least two other attackers, grants first strike + trample, and blocks token blockers only', () => {
    const scout = battalionScout();
    expect(renderOracleText(scout)).toBe(
      "Haste\nBattalion — Whenever this creature and at least two other creatures attack, creatures you control gain first strike and trample until end of turn and can't be blocked by creature tokens this turn.",
    );

    // Part 1: Attacking with only 1 other creature (2 attackers) does NOT trigger Battalion.
    let r1 = scenario({
      step: 'declareAttackers',
      active: 0,
      battlefield: [
        { card: scout, controller: 0 },
        { card: raiderA, controller: 0 },
        { card: defenderBear, controller: 1 },
      ],
      libraries: DEFAULT_LIBRARIES,
    });
    const scoutOid = oidOf(r1.state, 'Battalion Scout');
    const aOid = oidOf(r1.state, 'Raider A');
    r1 = apply(r1, {
      type: 'declareAttackers',
      player: 0,
      attackers: [
        { oid: scoutOid, defender: 1 },
        { oid: aOid, defender: 1 },
      ],
    });
    expect(r1.state.stack.length).toBe(0);
    expect(hasKeyword(r1.state, scoutOid, 'firstStrike')).toBe(false);

    // Part 2: Attacking with 2 other creatures (3 attackers) triggers Battalion;
    // opponent creates a Goblin token in precombat and also controls a nontoken Defender Bear.
    let r2 = scenario({
      step: 'precombatMain',
      active: 0,
      hands: [[], [makeTokenSpell]],
      battlefield: [
        { card: scout, controller: 0 },
        { card: raiderA, controller: 0 },
        { card: raiderB, controller: 0 },
        { card: MOUNTAIN, controller: 1 },
        { card: defenderBear, controller: 1 },
      ],
      libraries: DEFAULT_LIBRARIES,
    });
    r2 = apply(r2, { type: 'passPriority', player: 0 });
    const tokenSpellOid = handOidOf(r2.state, 1, 'Make Token');
    r2 = apply(r2, { type: 'castSpell', player: 1, oid: tokenSpellOid, targets: [null] });
    r2 = resolveAll(r2);
    const tokenOid = r2.state.battlefield.find((oid) => lookupObject(r2.state.objects, oid)?.token === true)!;
    expect(tokenOid).toBeDefined();
    const bearOid = oidOf(r2.state, 'Defender Bear');

    r2 = advanceToDecision(r2, (cur) => pendingDecision(cur.state)?.kind === 'declareAttackers');
    const scout2 = oidOf(r2.state, 'Battalion Scout');
    const a2 = oidOf(r2.state, 'Raider A');
    const b2 = oidOf(r2.state, 'Raider B');
    r2 = apply(r2, {
      type: 'declareAttackers',
      player: 0,
      attackers: [
        { oid: scout2, defender: 1 },
        { oid: a2, defender: 1 },
        { oid: b2, defender: 1 },
      ],
    });
    expect(r2.state.stack.length).toBe(1);
    r2 = resolveAll(r2);

    // All controlled creatures gained first strike + trample.
    expect(hasKeyword(r2.state, scout2, 'firstStrike')).toBe(true);
    expect(hasKeyword(r2.state, scout2, 'trample')).toBe(true);
    expect(hasKeyword(r2.state, a2, 'firstStrike')).toBe(true);
    expect(hasKeyword(r2.state, a2, 'trample')).toBe(true);

    // Token blocker CANNOT block any attacker, while nontoken Defender Bear CAN block.
    expect(canBlock(r2.state, tokenOid, scout2)).toBe(false);
    expect(canBlock(r2.state, tokenOid, a2)).toBe(false);
    expect(canBlock(r2.state, bearOid, scout2)).toBe(true);
    expect(canBlock(r2.state, bearOid, a2)).toBe(true);

    // Unblocked attackers deal 5 combat damage total (1 + 2 + 2).
    r2 = advanceToDecision(r2, (cur) => pendingDecision(cur.state)?.kind === 'declareBlockers');
    r2 = apply(r2, { type: 'declareBlockers', player: 1, blocks: [] });
    r2 = advanceToDecision(r2, (cur) => cur.state.turn.step === 'postcombatMain');
    expect(r2.state.players[1].life).toBe(15);
  });

  it('Evolve enforces CR 702.100 intervening-if on resolution and removing two +1/+1 counters regenerates', () => {
    const ooze = evolvingOoze();
    expect(renderOracleText(ooze)).toBe(
      'Evolve (Whenever a creature you control enters, if that creature has greater power or toughness than this creature, put a +1/+1 counter on this creature.)\nRemove two +1/+1 counters from this creature: Regenerate it. (The next time this creature would be destroyed this turn, instead tap it, remove it from combat, and heal all damage on it.)',
    );

    let r = scenario({
      step: 'precombatMain',
      active: 0,
      hands: [
        [twoOne, oneThree, fourOne],
        [shrinkSpell, destroySpell],
      ],
      battlefield: [
        { card: ooze, controller: 0 },
        { card: FOREST, controller: 0 },
        { card: FOREST, controller: 0 },
        { card: FOREST, controller: 0 },
        { card: MOUNTAIN, controller: 1 },
        { card: MOUNTAIN, controller: 1 },
      ],
      libraries: DEFAULT_LIBRARIES,
    });
    const oozeOid = oidOf(r.state, 'Evolving Ooze');

    // With 0 counters, regenerate activation is illegal.
    expect(
      legalActions(r.state).some((a) => a.type === 'activateAbility' && a.oid === oozeOid),
    ).toBe(false);

    // Cast 2/1 -> power 2 > 1 -> Evolve puts 1st +1/+1 counter (ooze becomes 2/2).
    r = apply(r, { type: 'castSpell', player: 0, oid: handOidOf(r.state, 0, 'Two One'), targets: [] });
    r = resolveAll(r);
    expect(counterCount(lookupObject(r.state.objects, oozeOid)!.counters, 'plusOnePlusOne')).toBe(1);
    expect(powerOf(r.state, oozeOid)).toBe(2);
    expect(toughnessOf(r.state, oozeOid)).toBe(2);

    // Still only 1 counter -> cannot activate remove-2 regeneration yet.
    expect(
      legalActions(r.state).some((a) => a.type === 'activateAbility' && a.oid === oozeOid),
    ).toBe(false);

    // Cast 1/3 -> toughness 3 > 2 -> Evolve puts 2nd +1/+1 counter (ooze becomes 3/3).
    r = apply(r, { type: 'castSpell', player: 0, oid: handOidOf(r.state, 0, 'One Three'), targets: [] });
    r = resolveAll(r);
    expect(counterCount(lookupObject(r.state.objects, oozeOid)!.counters, 'plusOnePlusOne')).toBe(2);
    expect(powerOf(r.state, oozeOid)).toBe(3);

    // Cast 4/1 -> power 4 > 3 -> Evolve triggers; opponent responds by shrinking 4/1 to 1/1!
    r = apply(r, { type: 'castSpell', player: 0, oid: handOidOf(r.state, 0, 'Four One'), targets: [] });
    r = apply(r, { type: 'passPriority', player: 0 });
    r = apply(r, { type: 'passPriority', player: 1 });
    expect(r.state.stack.length).toBe(1); // Evolve trigger on stack
    const fourOneOid = oidOf(r.state, 'Four One');
    r = apply(r, { type: 'passPriority', player: 0 });
    r = apply(r, {
      type: 'castSpell',
      player: 1,
      oid: handOidOf(r.state, 1, 'Shrink Probe'),
      targets: [{ kind: 'permanent', oid: fourOneOid }],
    });
    r = resolveAll(r);
    // CR 702.100a: 4/1 is now 1/1 (< 3/3), so Evolve does NOT put a 3rd counter!
    expect(counterCount(lookupObject(r.state.objects, oozeOid)!.counters, 'plusOnePlusOne')).toBe(2);

    // Opponent now tries to destroy Evolving Ooze; controller removes 2 +1/+1 counters to regenerate!
    r = apply(r, { type: 'passPriority', player: 0 });
    r = apply(r, {
      type: 'castSpell',
      player: 1,
      oid: handOidOf(r.state, 1, 'Destroy Probe'),
      targets: [{ kind: 'permanent', oid: oozeOid }],
    });
    r = apply(r, { type: 'passPriority', player: 1 });
    const regenAction = legalActions(r.state).find(
      (a): a is Extract<Action, { type: 'activateAbility' }> =>
        a.type === 'activateAbility' && a.oid === oozeOid,
    );
    expect(regenAction).toBeDefined();
    r = apply(r, regenAction!);
    // Cost paid immediately: 2 counters removed -> 0 counters left.
    expect(counterCount(lookupObject(r.state.objects, oozeOid)!.counters, 'plusOnePlusOne')).toBe(0);
    r = resolveAll(r);
    // Survived destruction via regeneration shield, now tapped on battlefield!
    const oozeObj = lookupObject(r.state.objects, oozeOid)!;
    expect(oozeObj.zone).toBe('battlefield');
    expect(oozeObj.tapped).toBe(true);
  });

  it('Bloodrush activates only from hand targeting an attacking creature, discards self as cost, and pumps + grants keywords', () => {
    const beast = bloodrushBeast();
    const ogre = bloodrushOgre();
    expect(renderOracleText(beast)).toBe(
      'Trample\nBloodrush — {R}{G}, Discard this card: Target attacking creature gets +4/+4 and gains trample until end of turn.',
    );
    expect(renderOracleText(ogre)).toBe(
      'Double strike\nBloodrush — {3}{R}{R}, Discard this card: Target attacking creature gets +3/+3 and gains double strike until end of turn.',
    );

    // Main phase: no attacking creatures -> Bloodrush is NOT offered.
    let r = scenario({
      step: 'precombatMain',
      active: 0,
      hands: [[beast], []],
      battlefield: [
        { card: raiderA, controller: 0 },
        { card: raiderB, controller: 0 },
        { card: MOUNTAIN, controller: 0 },
        { card: FOREST, controller: 0 },
        { card: defenderBear, controller: 1 },
      ],
      libraries: DEFAULT_LIBRARIES,
    });
    const beastHandOid = handOidOf(r.state, 0, 'Bloodrush Beast');
    expect(
      legalActions(r.state).some((a) => a.type === 'activateAbility' && a.oid === beastHandOid),
    ).toBe(false);

    // Attack with Raider A only (leave Raider B back), defender blocks with 2/2 Defender Bear.
    r = advanceToDecision(r, (cur) => pendingDecision(cur.state)?.kind === 'declareAttackers');
    const aOid = oidOf(r.state, 'Raider A');
    const bOid = oidOf(r.state, 'Raider B');
    const bearOid = oidOf(r.state, 'Defender Bear');
    r = apply(r, { type: 'declareAttackers', player: 0, attackers: [{ oid: aOid, defender: 1 }] });
    r = advanceToDecision(r, (cur) => pendingDecision(cur.state)?.kind === 'declareBlockers');
    r = apply(r, {
      type: 'declareBlockers',
      player: 1,
      blocks: [{ blocker: bearOid, attacker: aOid }],
    });

    // Now in declareBlockers priority: Bloodrush can target attacking Raider A, NOT non-attacking Raider B!
    const bloodrushActions = legalActions(r.state).filter(
      (a): a is Extract<Action, { type: 'activateAbility' }> =>
        a.type === 'activateAbility' && a.oid === beastHandOid,
    );
    expect(bloodrushActions).toHaveLength(1);
    expect(bloodrushActions[0]!.targets).toEqual([{ kind: 'permanent', oid: aOid }]);
    expect(bloodrushActions[0]!.targets).not.toEqual([{ kind: 'permanent', oid: bOid }]);

    // Activate Bloodrush: discards self to graveyard as cost immediately, then pumps +4/+4 + trample.
    r = apply(r, bloodrushActions[0]!);
    expect(lookupObject(r.state.objects, beastHandOid)!.zone).toBe('graveyard');
    r = resolveAll(r);
    expect(powerOf(r.state, aOid)).toBe(6);
    expect(toughnessOf(r.state, aOid)).toBe(6);
    expect(hasKeyword(r.state, aOid, 'trample')).toBe(true);

    // Combat damage: 6/6 trampler vs 2/2 blocker deals 2 to blocker (kills it) and 4 trample to defending player!
    r = advanceToDecision(r, (cur) => cur.state.turn.step === 'postcombatMain');
    expect(lookupObject(r.state.objects, bearOid)!.zone).toBe('graveyard');
    expect(r.state.players[1].life).toBe(16);
  });

  it('Attacking creatures anthem buffs +1/+0 and grants menace only while attacking', () => {
    const chant = attackingChant();
    expect(renderOracleText(chant)).toBe('Attacking creatures you control get +1/+0 and have menace.');

    let r = scenario({
      step: 'precombatMain',
      active: 0,
      battlefield: [
        { card: chant, controller: 0 },
        { card: raiderA, controller: 0 },
        { card: raiderB, controller: 0 },
        { card: defenderBear, controller: 1 },
        { card: defenderElf, controller: 1 },
      ],
      libraries: DEFAULT_LIBRARIES,
    });
    const aOid = oidOf(r.state, 'Raider A');
    const bOid = oidOf(r.state, 'Raider B');
    const bearOid = oidOf(r.state, 'Defender Bear');
    const elfOid = oidOf(r.state, 'Defender Elf');

    // Main phase: neither creature is attacking -> no +1/+0, no menace.
    expect(powerOf(r.state, aOid)).toBe(2);
    expect(hasKeyword(r.state, aOid, 'menace')).toBe(false);
    expect(powerOf(r.state, bOid)).toBe(2);
    expect(hasKeyword(r.state, bOid, 'menace')).toBe(false);

    // Declare Raider A as attacker (Raider B stays back).
    r = advanceToDecision(r, (cur) => pendingDecision(cur.state)?.kind === 'declareAttackers');
    r = apply(r, { type: 'declareAttackers', player: 0, attackers: [{ oid: aOid, defender: 1 }] });
    expect(powerOf(r.state, aOid)).toBe(3);
    expect(toughnessOf(r.state, aOid)).toBe(2);
    expect(hasKeyword(r.state, aOid, 'menace')).toBe(true);
    // Non-attacking Raider B is unaffected!
    expect(powerOf(r.state, bOid)).toBe(2);
    expect(hasKeyword(r.state, bOid, 'menace')).toBe(false);

    // Menace check during declareBlockers: single blocker is illegal, double block is legal!
    r = advanceToDecision(r, (cur) => pendingDecision(cur.state)?.kind === 'declareBlockers');
    const blockOptions = legalActions(r.state).filter(
      (a): a is Extract<Action, { type: 'declareBlockers' }> => a.type === 'declareBlockers',
    );
    expect(blockOptions.some((b) => b.blocks.filter((e) => e.attacker === aOid).length === 1)).toBe(false);
    expect(
      blockOptions.some((b) => {
        const blockers = b.blocks.filter((e) => e.attacker === aOid).map((e) => e.blocker);
        return blockers.includes(bearOid) && blockers.includes(elfOid);
      }),
    ).toBe(true);

    // No blocks -> Raider A deals 3 damage, then postcombatMain clears the attacking bonus.
    r = apply(r, { type: 'declareBlockers', player: 1, blocks: [] });
    r = advanceToDecision(r, (cur) => cur.state.turn.step === 'postcombatMain');
    expect(r.state.players[1].life).toBe(17);
    expect(powerOf(r.state, aOid)).toBe(2);
    expect(hasKeyword(r.state, aOid, 'menace')).toBe(false);
  });
});
