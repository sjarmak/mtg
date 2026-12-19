import { mana, parseCard, ZERO_MANA_COST, type Card } from '@mtg/dsl';
import { describe, expect, it } from 'vitest';
import {
  applyDamage,
  characteristicsOf,
  effectiveManaCost,
  eligibleAttackers,
  hasKeyword,
  hasKeywordAbility,
  legalActions,
  playerOf,
  powerOf,
  reduce,
  scenario,
  toughnessOf,
  validateBlocks,
} from '../src';
import { emptyManaPools, produceMana } from '../src/mana';
import { placeCounters } from '../src/counters';
import { lookupObject } from '../src/object-table';
import { beginTrace } from '../src/trace';

let seq = 1;
function card(raw: Record<string, unknown>): Card {
  return parseCard({
    id: `p28a-${String(seq++)}`,
    rarity: 'rare',
    set: { code: 'P28', collectorNumber: seq },
    ...raw,
  });
}

function land(
  name: string,
  subtype: 'Plains' | 'Island' | 'Swamp' | 'Mountain' | 'Forest',
  color: 'W' | 'U' | 'B' | 'R' | 'G',
) {
  return card({
    kind: 'land',
    name,
    supertypes: ['basic'],
    basicLandType: subtype,
    producesMana: [color],
    abilities: [],
  });
}

function vanilla(name: string, power: number, toughness: number, extra: Record<string, unknown> = {}) {
  return card({
    kind: 'creature',
    name,
    manaCost: mana({ generic: 2 }),
    power,
    toughness,
    subtypes: ['Human'],
    keywords: [],
    abilities: [],
    ...extra,
  });
}

describe('Pareto 28A kernel rules and execution (BNG, M15, JOU)', () => {
  it('supports triple-{X} Astral Cornucopia entering with X charge counters and tapping for X mana', () => {
    const cornucopia = card({
      kind: 'artifact',
      name: 'Astral Cornucopia',
      manaCost: mana({ hasX: true, xSymbols: 3 }),
      entryReplacement: { kind: 'entersWithCounters', counter: 'charge', count: { kind: 'chosenX' } },
      printedEntryReference: 'thisArtifact',
      abilities: [
        {
          kind: 'activated',
          cost: { mana: ZERO_MANA_COST, tapSelf: true, sacrificeSelf: false },
          effects: [{ kind: 'addManaOfChosenColorPerCounter', counter: 'charge', sourceKind: 'artifact' }],
        },
      ],
    });
    const forests = Array.from({ length: 6 }, (_, i) => land(`Forest ${String(i)}`, 'Forest', 'G'));
    let state = scenario({
      seed: 'pareto28a-cornucopia',
      battlefield: forests.map((c) => ({ card: c, controller: 0 })),
      hands: [[cornucopia], []],
    }).state;

    const oid = playerOf(state, 0).hand[0]!;
    state = reduce(state, { type: 'castSpell', player: 0, oid, targets: [], x: 2 }).state;
    state = reduce(state, { type: 'passPriority', player: 0 }).state;
    state = reduce(state, { type: 'passPriority', player: 1 }).state;

    const onBoard = lookupObject(state.objects, oid)!;
    expect(onBoard.zone).toBe('battlefield');
    expect(onBoard.counters['charge']).toBe(2);

    const manaActs = legalActions(state).filter(
      (a) => a.type === 'activateManaAbility' && a.oid === oid && a.color === 'U',
    );
    expect(manaActs.length).toBe(1);
    state = reduce(state, manaActs[0]!).state;
    expect(playerOf(state, 0).pool.U).toBe(2);
  });

  it('enforces Floodtide Serpent attack-bounce requirement and Kraken/Tromokratis blocking rules', () => {
    const serpent = vanilla('Floodtide Serpent', 4, 4, {
      abilities: [
        {
          kind: 'static',
          scope: 'self',
          subtype: null,
          modification: {
            kind: 'cantAttackUnlessReturnPermanent',
            cardType: 'enchantment',
            printedReminder: true,
          },
        },
      ],
    });
    const enchantment = card({
      kind: 'enchantment',
      name: 'Test Enchantment',
      manaCost: mana({ W: 1 }),
      colors: ['W'],
      abilities: [],
    });

    const noEnchState = scenario({
      seed: 'pareto28a-serpent-no',
      battlefield: [{ card: serpent, controller: 0 }],
    }).state;
    expect(eligibleAttackers(noEnchState)).toHaveLength(0);

    const withEnchState = scenario({
      seed: 'pareto28a-serpent-yes',
      battlefield: [
        { card: serpent, controller: 0 },
        { card: enchantment, controller: 0 },
      ],
    }).state;
    expect(eligibleAttackers(withEnchState)).toHaveLength(1);

    const kraken = vanilla('Kraken of the Straits', 6, 6, {
      abilities: [
        {
          kind: 'static',
          scope: 'self',
          subtype: null,
          modification: { kind: 'cantBeBlockedByPowerLessThanLandCount', landType: 'Island' },
        },
      ],
    });
    const tromokratis = vanilla('Tromokratis', 8, 8, {
      supertypes: ['legendary'],
      abilities: [
        {
          kind: 'static',
          scope: 'self',
          subtype: null,
          enabledWhile: { kind: 'selfNotAttackingOrBlocking' },
          modification: { kind: 'grantKeyword', keyword: 'hexproof' },
        },
        {
          kind: 'static',
          scope: 'self',
          subtype: null,
          modification: { kind: 'cantBeBlockedUnlessAllBlock', printedReminder: true },
        },
      ],
    });
    const smallBlocker = vanilla('Small', 2, 2);
    const bigBlocker = vanilla('Big', 4, 4);
    const combatState = scenario({
      seed: 'pareto28a-kraken-tromo',
      battlefield: [
        { card: kraken, controller: 0 },
        { card: tromokratis, controller: 0 },
        { card: land('Island 1', 'Island', 'U'), controller: 0 },
        { card: land('Island 2', 'Island', 'U'), controller: 0 },
        { card: land('Island 3', 'Island', 'U'), controller: 0 },
        { card: smallBlocker, controller: 1 },
        { card: bigBlocker, controller: 1 },
      ],
    }).state;

    const krakenOid = combatState.battlefield[0]!;
    const tromoOid = combatState.battlefield[1]!;
    const smallOid = combatState.battlefield[5]!;
    const bigOid = combatState.battlefield[6]!;

    // Tromokratis has hexproof while not attacking or blocking.
    expect(hasKeywordAbility(combatState, tromoOid, 'hexproof')).toBe(true);

    const attacking = {
      ...combatState,
      combat: {
        ...combatState.combat,
        attacks: [
          { oid: krakenOid, defender: 1 as const },
          { oid: tromoOid, defender: 1 as const },
        ],
      },
    };
    // Loses hexproof once attacking.
    expect(hasKeywordAbility(attacking, tromoOid, 'hexproof')).toBe(false);
    // Small (power 2 < 3 Islands) cannot block Kraken; Big (power 4 >= 3 Islands) can.
    expect(validateBlocks(attacking, 1, [{ blocker: smallOid, attacker: krakenOid }])).not.toBeNull();
    expect(validateBlocks(attacking, 1, [{ blocker: bigOid, attacker: krakenOid }])).toBeNull();
    // Tromokratis cannot be blocked by only 1 of defending player's 2 creatures, but CAN be blocked by both.
    expect(validateBlocks(attacking, 1, [{ blocker: bigOid, attacker: tromoOid }])).not.toBeNull();
    expect(
      validateBlocks(attacking, 1, [
        { blocker: smallOid, attacker: tromoOid },
        { blocker: bigOid, attacker: tromoOid },
      ]),
    ).toBeNull();
  });

  it("computes Heroes' Podium legendary scaling and Eidolon of Countless Battles creature+Aura scaling", () => {
    const podium = card({
      kind: 'artifact',
      name: "Heroes' Podium",
      supertypes: ['legendary'],
      manaCost: mana({ generic: 5 }),
      abilities: [
        {
          kind: 'static',
          scope: 'creaturesYouControl',
          subtype: null,
          modification: { kind: 'eachLegendaryCreatureGetsBonusPerOther', power: 1, toughness: 1 },
        },
      ],
    });
    const leg1 = vanilla('Legend One', 2, 2, { supertypes: ['legendary'] });
    const leg2 = vanilla('Legend Two', 3, 3, { supertypes: ['legendary'] });
    const eidolon = vanilla('Eidolon of Countless Battles', 0, 0, {
      enchantment: true,
      bestow: {
        manaCost: mana({ generic: 2, W: 2 }),
        alsoModifiesSelf: true,
        modifications: [{ kind: 'statBonusPerCreaturesAndAurasYouControl', power: 1, toughness: 1 }],
      },
    });
    const state = scenario({
      seed: 'pareto28a-scaling',
      battlefield: [
        { card: podium, controller: 0 },
        { card: leg1, controller: 0 },
        { card: leg2, controller: 0 },
        { card: eidolon, controller: 0 },
      ],
    }).state;

    // 2 legendary creatures -> each gets +1/+1 for the 1 other legendary creature.
    expect(powerOf(state, state.battlefield[1]!)).toBe(3);
    expect(toughnessOf(state, state.battlefield[1]!)).toBe(3);
    expect(powerOf(state, state.battlefield[2]!)).toBe(4);
    // 3 creatures total -> Eidolon gets +3/+3.
    expect(powerOf(state, state.battlefield[3]!)).toBe(3);
    expect(toughnessOf(state, state.battlefield[3]!)).toBe(3);
  });

  it('enforces Ajani Steadfast -7 emblem, Iroas prevention, and The Chain Veil extra loyalty activation', () => {
    const walker = card({
      kind: 'planeswalker',
      name: 'Test Walker',
      supertypes: ['legendary'],
      subtypes: ['Ajani'],
      manaCost: mana({ generic: 3, W: 1 }),
      colors: ['W'],
      startingLoyalty: 4,
      abilities: [
        {
          kind: 'activated',
          loyaltyCost: 1,
          cost: { mana: ZERO_MANA_COST, tapSelf: false, sacrificeSelf: false },
          effects: [{ kind: 'gainLife', amount: 1, target: { kind: 'noTarget' } }],
        },
      ],
    });
    const veil = card({
      kind: 'artifact',
      name: 'The Chain Veil',
      supertypes: ['legendary'],
      manaCost: mana({ generic: 4 }),
      abilities: [
        {
          kind: 'activated',
          cost: { mana: mana({ generic: 4 }), tapSelf: true, sacrificeSelf: false },
          effects: [{ kind: 'grantExtraLoyaltyActivationThisTurn' }],
        },
      ],
    });
    const iroas = vanilla('Iroas, God of Victory', 7, 4, {
      supertypes: ['legendary'],
      abilities: [
        {
          kind: 'staticPlayerRule',
          players: 'controller',
          rule: 'preventAllDamageToAttackingCreaturesYouControl',
        },
      ],
    });
    const attacker = vanilla('Attacker', 2, 2);

    let state = scenario({
      seed: 'pareto28a-emblems-veil',
      battlefield: [
        { card: walker, controller: 0 },
        { card: veil, controller: 0 },
        { card: iroas, controller: 0 },
        { card: attacker, controller: 0 },
        ...Array.from({ length: 4 }, (_, i) => ({
          card: land(`Plains ${String(i)}`, 'Plains', 'W'),
          controller: 0 as const,
        })),
      ],
    }).state;

    const walkerOid = state.battlefield[0]!;
    const veilOid = state.battlefield[1]!;
    const attackerOid = state.battlefield[3]!;

    // Activate walker loyalty once.
    state = reduce(state, {
      type: 'activateAbility',
      player: 0,
      oid: walkerOid,
      abilityIndex: 0,
      targets: [null],
      sacrifices: [],
    }).state;
    state = reduce(state, { type: 'passPriority', player: 0 }).state;
    state = reduce(state, { type: 'passPriority', player: 1 }).state;
    expect(legalActions(state).some((a) => a.type === 'activateAbility' && a.oid === walkerOid)).toBe(false);

    // Activate Chain Veil -> walker can activate a second loyalty ability this turn!
    state = reduce(state, {
      type: 'activateAbility',
      player: 0,
      oid: veilOid,
      abilityIndex: 0,
      targets: [null],
      sacrifices: [],
    }).state;
    state = reduce(state, { type: 'passPriority', player: 0 }).state;
    state = reduce(state, { type: 'passPriority', player: 1 }).state;
    expect(legalActions(state).some((a) => a.type === 'activateAbility' && a.oid === walkerOid)).toBe(true);

    // Ajani Steadfast -7 emblem prevents all but 1 damage to player 0.
    const withEmblem = { ...state, preventAllButOneEmblems: [0 as const] };
    const afterDmg = applyDamage(beginTrace(withEmblem), [
      {
        sourceOid: attackerOid,
        controller: 1,
        recipient: { kind: 'player', player: 0 },
        amount: 5,
        combat: false,
        preventable: true,
        deathtouch: false,
        lifelink: false,
      },
    ]).state;
    expect(playerOf(afterDmg, 0).life).toBe(playerOf(withEmblem, 0).life - 1);

    // Iroas prevents noncombat damage to attacking creature controlled by player 0.
    const attackingState = {
      ...state,
      combat: { ...state.combat, attacks: [{ oid: attackerOid, defender: 1 as const }] },
    };
    const afterIroas = applyDamage(beginTrace(attackingState), [
      {
        sourceOid: veilOid,
        controller: 1,
        recipient: { kind: 'permanent', oid: attackerOid },
        amount: 4,
        combat: false,
        preventable: true,
        deathtouch: false,
        lifelink: false,
      },
    ]).state;
    expect(lookupObject(afterIroas.objects, attackerOid)!.damage).toBe(0);
  });

  it('converts unspent colored mana to colorless for Kruphix, doubles land mana for Dictate of Karametra, and reduces spell cost for Battlefield Thaumaturge', () => {
    const kruphix = vanilla('Kruphix, God of Horizons', 4, 7, {
      supertypes: ['legendary'],
      abilities: [{ kind: 'staticPlayerRule', players: 'controller', rule: 'unspentManaBecomesColorless' }],
    });
    const dictate = card({
      kind: 'enchantment',
      name: 'Dictate of Karametra',
      manaCost: mana({ generic: 3, G: 2 }),
      colors: ['G'],
      keywordAbilities: [{ kind: 'flash' }],
      abilities: [
        {
          kind: 'triggered',
          condition: 'structured',
          event: { kind: 'tapsForMana', subject: { filter: { cardTypes: ['land'] } } },
          effects: [{ kind: 'addOneManaOfAnyTypeLandProduced' }],
        },
      ],
    });
    const thaumaturge = vanilla('Battlefield Thaumaturge', 2, 1, {
      abilities: [
        { kind: 'staticPlayerRule', players: 'controller', rule: 'instantSorceryCostsLessPerCreatureTarget' },
      ],
    });
    const bolt = card({
      kind: 'instant',
      name: 'Expensive Burn',
      manaCost: mana({ generic: 2, R: 1 }),
      colors: ['R'],
      effects: [{ kind: 'dealDamage', amount: 3, target: { kind: 'targetCreature' } }],
    });
    const state = scenario({
      seed: 'pareto28a-mana-cost',
      battlefield: [
        { card: kruphix, controller: 0 },
        { card: dictate, controller: 0 },
        { card: thaumaturge, controller: 0 },
        { card: land('Island', 'Island', 'U'), controller: 0 },
        { card: land('Mountain', 'Mountain', 'R'), controller: 1 },
      ],
    }).state;

    // Dictate of Karametra doubles BOTH player 0's Island ({U}{U}) and player 1's Mountain ({R}{R}).
    const islandOid = state.battlefield[3]!;
    const mountainOid = state.battlefield[4]!;
    const afterTap0 = produceMana(beginTrace(state), 0, islandOid, 'U').state;
    expect(playerOf(afterTap0, 0).pool.U).toBe(2);

    const afterTap1 = produceMana(beginTrace(afterTap0), 1, mountainOid, 'R').state;
    expect(playerOf(afterTap1, 1).pool.R).toBe(2);

    // Kruphix converts player 0's unspent {U}{U} into {C}{C}, while player 1's pool empties.
    const afterEmpty = emptyManaPools(beginTrace(afterTap1)).state;
    expect(playerOf(afterEmpty, 0).pool.U).toBe(0);
    expect(playerOf(afterEmpty, 0).pool.C).toBe(2);
    expect(playerOf(afterEmpty, 1).pool.R).toBe(0);

    // Battlefield Thaumaturge reduces instant targeting 1 creature by {1}.
    const reduced = effectiveManaCost(
      state,
      0,
      bolt as Parameters<typeof effectiveManaCost>[2],
      undefined,
      1,
    );
    expect(reduced.generic).toBe(1);
    expect(reduced.R).toBe(1);

    // Check characteristics sanity
    expect(characteristicsOf(state, state.battlefield[0]!).name).toBe('Kruphix, God of Horizons');
  });

  it('resolves Sage of Hours extra turns, Cone of Flame 1/2/3 damage, and Hour of Need Strive', () => {
    const sage = vanilla('Sage of Hours', 1, 1, {
      abilities: [
        {
          kind: 'activated',
          cost: {
            mana: ZERO_MANA_COST,
            tapSelf: false,
            sacrificeSelf: false,
            removeAllCounters: 'plusOnePlusOne',
          },
          effects: [{ kind: 'takeExtraTurnsPerCountersRemoved', divisor: 5 }],
        },
      ],
    });
    let state = scenario({
      seed: 'pareto28a-sage',
      battlefield: [{ card: sage, controller: 0 }],
    }).state;
    const sageOid = state.battlefield[0]!;
    state = placeCounters(beginTrace(state), sageOid, 'plusOnePlusOne', 5, 0).state;
    state = reduce(state, {
      type: 'activateAbility',
      player: 0,
      oid: sageOid,
      abilityIndex: 0,
      targets: [null],
      sacrifices: [],
    }).state;
    state = reduce(state, { type: 'passPriority', player: 0 }).state;
    state = reduce(state, { type: 'passPriority', player: 1 }).state;
    expect(lookupObject(state.objects, sageOid)!.counters['plusOnePlusOne'] ?? 0).toBe(0);
    expect(state.extraTurnSequence?.queue).toEqual([0]);

    // Cone of Flame deals 1, 2, 3 to three distinct targets.
    const cone = card({
      kind: 'sorcery',
      name: 'Cone of Flame',
      manaCost: mana({ generic: 3, R: 2 }),
      colors: ['R'],
      effects: [
        {
          kind: 'dealGraduatedDamageThreeDistinctTargets',
          amounts: [1, 2, 3],
          target: { kind: 'anyTarget', count: 3 },
        },
      ],
    });
    const c1 = vanilla('Target 1', 1, 4);
    const c2 = vanilla('Target 2', 2, 4);
    let coneState = scenario({
      seed: 'pareto28a-cone',
      battlefield: [
        ...Array.from({ length: 5 }, (_, i) => ({
          card: land(`M${String(i)}`, 'Mountain', 'R'),
          controller: 0 as const,
        })),
        { card: c1, controller: 1 as const },
        { card: c2, controller: 1 as const },
      ],
      hands: [[cone], []],
    }).state;
    const coneOid = playerOf(coneState, 0).hand[0]!;
    const t1 = coneState.battlefield[5]!;
    const t2 = coneState.battlefield[6]!;
    coneState = reduce(coneState, {
      type: 'castSpell',
      player: 0,
      oid: coneOid,
      targets: [null],
      multiTargets: {
        0: [
          { kind: 'permanent', oid: t1 },
          { kind: 'permanent', oid: t2 },
          { kind: 'player', player: 1 },
        ],
      },
    }).state;
    coneState = reduce(coneState, { type: 'passPriority', player: 0 }).state;
    coneState = reduce(coneState, { type: 'passPriority', player: 1 }).state;
    expect(lookupObject(coneState.objects, t1)!.damage).toBe(1);
    expect(lookupObject(coneState.objects, t2)!.damage).toBe(2);
    expect(playerOf(coneState, 1).life).toBe(17);

    // Hour of Need Strive exiles 2 creatures and creates two 4/4 blue Sphinxes with flying.
    const hourOfNeed = card({
      kind: 'instant',
      name: 'Hour of Need',
      manaCost: mana({ generic: 2, U: 1 }),
      colors: ['U'],
      targetCostIncrease: {
        manaPerTargetBeyondFirst: mana({ generic: 1, U: 1 }),
        printedAbilityWord: 'Strive',
      },
      effects: [
        {
          kind: 'striveExileCreaturesControllersCreateTokens',
          target: { kind: 'targetCreature', anyNumber: true },
          token: {
            name: 'Sphinx',
            power: 4,
            toughness: 4,
            colors: ['U'],
            subtypes: ['Sphinx'],
            keywords: ['flying'],
          },
        },
      ],
    });
    let hourState = scenario({
      seed: 'pareto28a-hour',
      battlefield: [
        ...Array.from({ length: 5 }, (_, i) => ({
          card: land(`I${String(i)}`, 'Island', 'U'),
          controller: 0 as const,
        })),
        { card: vanilla('Ally 1', 1, 1), controller: 0 as const },
        { card: vanilla('Ally 2', 1, 1), controller: 0 as const },
      ],
      hands: [[hourOfNeed], []],
    }).state;
    const hourOid = playerOf(hourState, 0).hand[0]!;
    const a1 = hourState.battlefield[5]!;
    const a2 = hourState.battlefield[6]!;
    hourState = reduce(hourState, {
      type: 'castSpell',
      player: 0,
      oid: hourOid,
      targets: [null],
      multiTargets: {
        0: [
          { kind: 'permanent', oid: a1 },
          { kind: 'permanent', oid: a2 },
        ],
      },
    }).state;
    hourState = reduce(hourState, { type: 'passPriority', player: 0 }).state;
    hourState = reduce(hourState, { type: 'passPriority', player: 1 }).state;
    expect(lookupObject(hourState.objects, a1)!.zone).toBe('exile');
    expect(lookupObject(hourState.objects, a2)!.zone).toBe('exile');
    const sphinxes = hourState.battlefield.filter(
      (id) => lookupObject(hourState.objects, id)?.card.name === 'Sphinx',
    );
    expect(sphinxes).toHaveLength(2);
    expect(powerOf(hourState, sphinxes[0]!)).toBe(4);
    expect(hasKeyword(hourState, sphinxes[0]!, 'flying')).toBe(true);
  });
});
