import { mana, parseCard, renderOracleText, safeParseCard, type Card } from '@mtg/dsl';
import {
  eventsOfType,
  legalActions,
  lookupObject,
  pendingDecision,
  playerOf,
  powerOf,
  scenario,
  seatEvent,
  toughnessOf,
  validateAction,
  type Action,
  type ReduceResult,
} from '@mtg/kernel';
import { describe, expect, it } from 'vitest';
import { FOREST, MOUNTAIN, PLAINS, SWAMP, creature, instant, sorcery } from './cards';
import { apply, handOidOf, oidOf } from './helpers';

function induceDespair(): Card {
  return parseCard({
    id: 'roe-induce-despair',
    name: 'Induce Despair',
    rarity: 'common',
    set: { code: 'ROE', collectorNumber: 114 },
    colors: ['B'],
    kind: 'instant',
    manaCost: mana({ generic: 2, B: 1 }),
    additionalCost: { revealMatching: { cardTypes: ['creature'] } },
    effects: [
      {
        kind: 'pumpUntilEndOfTurn',
        power: { kind: 'paidRevealManaValue', negative: true },
        toughness: { kind: 'paidRevealManaValue', negative: true },
        target: { kind: 'targetCreature' },
      },
    ],
  });
}

function livingDestiny(): Card {
  return parseCard({
    id: 'roe-living-destiny',
    name: 'Living Destiny',
    rarity: 'common',
    set: { code: 'ROE', collectorNumber: 195 },
    colors: ['G'],
    kind: 'instant',
    manaCost: mana({ generic: 3, G: 1 }),
    additionalCost: { revealMatching: { cardTypes: ['creature'] } },
    effects: [{ kind: 'gainLife', amount: { kind: 'paidRevealManaValue' }, target: { kind: 'noTarget' } }],
  });
}

function disasterRadius(): Card {
  return parseCard({
    id: 'roe-disaster-radius',
    name: 'Disaster Radius',
    rarity: 'rare',
    set: { code: 'ROE', collectorNumber: 137 },
    colors: ['R'],
    kind: 'sorcery',
    manaCost: mana({ generic: 5, R: 2 }),
    additionalCost: { revealMatching: { cardTypes: ['creature'] } },
    effects: [
      {
        kind: 'dealDamage',
        amount: { kind: 'paidRevealManaValue' },
        target: { kind: 'noTarget' },
        scope: 'permanentsOpponentsControl',
        scopeFilter: { cardTypes: ['creature'] },
      },
    ],
  });
}

function thundersongTrumpeter(): Card {
  return parseCard({
    id: 'rav-thundersong-trumpeter',
    name: 'Thundersong Trumpeter',
    rarity: 'uncommon',
    set: { code: 'RAV', collectorNumber: 235 },
    colors: ['R', 'W'],
    kind: 'creature',
    subtypes: ['Human', 'Soldier'],
    manaCost: mana({ R: 1, W: 1 }),
    power: 2,
    toughness: 1,
    abilities: [
      {
        kind: 'activated',
        cost: { mana: mana({}), tapSelf: true, sacrificeSelf: false },
        effects: [{ kind: 'cantBlockThisTurn', target: { kind: 'targetCreature' }, alsoCantAttack: true }],
      },
    ],
  });
}

function swiftReckoning(): Extract<Card, { kind: 'sorcery' }> {
  return parseCard({
    id: 'ori-swift-reckoning',
    name: 'Swift Reckoning',
    rarity: 'uncommon',
    set: { code: 'ORI', collectorNumber: 35 },
    colors: ['W'],
    kind: 'sorcery',
    manaCost: mana({ generic: 1, W: 1 }),
    conditionalFlash: {
      abilityWord: 'Spell mastery',
      condition: {
        kind: 'countComparison',
        comparison: 'GE',
        threshold: 2,
        count: {
          kind: 'filteredCount',
          zone: 'graveyard',
          whose: 'you',
          filter: { cardTypes: ['instant', 'sorcery'] },
        },
      },
      printedFlashReminder: true,
    },
    effects: [
      {
        kind: 'destroyPermanent',
        target: { kind: 'targetCreature', restriction: { kind: 'tapped' } },
      },
    ],
  }) as Extract<Card, { kind: 'sorcery' }>;
}

function dragonGrip(): Extract<Card, { kind: 'enchantment' }> {
  return parseCard({
    id: 'ktk-dragon-grip',
    name: 'Dragon Grip',
    rarity: 'uncommon',
    set: { code: 'KTK', collectorNumber: 107 },
    colors: ['R'],
    kind: 'enchantment',
    subtypes: ['Aura'],
    manaCost: mana({ generic: 2, R: 1 }),
    conditionalFlash: {
      abilityWord: 'Ferocious',
      condition: {
        kind: 'countComparison',
        comparison: 'GE',
        threshold: 1,
        count: {
          kind: 'filteredCount',
          zone: 'battlefield',
          whose: 'you',
          filter: { cardTypes: ['creature'], minPower: 4 },
        },
      },
      printedFlashReminder: true,
    },
    aura: {
      enchant: 'creature',
      modifications: [
        { kind: 'statBonus', power: 2, toughness: 0 },
        { kind: 'grantKeyword', keyword: 'firstStrike' },
      ],
    },
  }) as Extract<Card, { kind: 'enchantment' }>;
}

function graspOfTheHieromancer(): Card {
  return parseCard({
    id: 'ori-grasp-of-the-hieromancer',
    name: 'Grasp of the Hieromancer',
    rarity: 'common',
    set: { code: 'ORI', collectorNumber: 15 },
    colors: ['W'],
    kind: 'enchantment',
    subtypes: ['Aura'],
    manaCost: mana({ generic: 1, W: 1 }),
    aura: {
      enchant: 'creature',
      modifications: [
        { kind: 'statBonus', power: 1, toughness: 1 },
        {
          kind: 'grantTriggeredAbility',
          ability: {
            kind: 'triggered',
            condition: 'selfAttacks',
            effects: [{ kind: 'tapPermanent', target: { kind: 'targetCreatureDefendingPlayerControls' } }],
          },
        },
      ],
    },
  });
}

function sinCollector(): Card {
  return parseCard({
    id: 'dgm-sin-collector',
    name: 'Sin Collector',
    rarity: 'uncommon',
    set: { code: 'DGM', collectorNumber: 103 },
    colors: ['W', 'B'],
    kind: 'creature',
    subtypes: ['Human', 'Cleric'],
    manaCost: mana({ generic: 1, W: 1, B: 1 }),
    power: 2,
    toughness: 1,
    abilities: [
      {
        kind: 'triggered',
        condition: 'selfEnters',
        printedSourceReference: 'thisCreature',
        effects: [
          {
            kind: 'chooseFromRevealedHand',
            target: { kind: 'targetOpponent' },
            filter: { cardTypes: ['instant', 'sorcery'] },
            outcome: { kind: 'exileChosen' },
          },
        ],
      },
    ],
  });
}

function crawWurm(): Card {
  return creature('Craw Wurm', 6, 4, { cost: { generic: 4, G: 2 } });
}

function hillGiant(): Card {
  return creature('Hill Giant', 3, 3, { cost: { generic: 3, R: 1 } });
}

function grizzlyBears(): Card {
  return creature('Grizzly Bears', 2, 2, { cost: { generic: 1, G: 1 } });
}

function juggernaut(): Card {
  return creature('Rumbling Baloth', 4, 4, { cost: { generic: 2, G: 2 } });
}

function shock(): Card {
  return instant('Shock', [{ kind: 'dealDamage', amount: 2, target: { kind: 'anyTarget' } }], { R: 1 });
}

function divination(): Card {
  return sorcery('Divination', [{ kind: 'drawCards', count: 2, target: { kind: 'noTarget' } }], {
    generic: 2,
    U: 1,
  });
}

function lands(card: Card, count: number, controller: 0 | 1) {
  return Array.from({ length: count }, () => ({ card, controller }));
}

function resolveAllPriority(start: ReduceResult): ReduceResult {
  let current = start;
  while (current.state.stack.length > 0) {
    const decision = pendingDecision(current.state);
    if (decision === null || decision.kind !== 'priority') break;
    current = apply(current, { type: 'passPriority', player: decision.player });
  }
  return current;
}

function advanceTo(
  start: ReduceResult,
  predicate: (result: ReduceResult) => boolean,
  maxSteps = 80,
): ReduceResult {
  let current = start;
  for (let i = 0; i < maxSteps; i += 1) {
    if (predicate(current)) return current;
    const decision = pendingDecision(current.state);
    if (decision === null) throw new Error('game ended before predicate was satisfied');
    if (decision.kind === 'priority') {
      current = apply(current, { type: 'passPriority', player: decision.player });
    } else if (decision.kind === 'declareAttackers') {
      current = apply(current, { type: 'declareAttackers', player: decision.player, attackers: [] });
    } else if (decision.kind === 'declareBlockers') {
      current = apply(current, { type: 'declareBlockers', player: decision.player, blocks: [] });
    } else if (decision.kind === 'discard') {
      current = apply(current, decision.options[0]!);
    } else {
      throw new Error(`unexpected decision ${decision.kind}`);
    }
  }
  throw new Error('exceeded maxSteps waiting for predicate');
}

describe('wave 7c: Induce Despair, Living Destiny, Disaster Radius (reveal additional cost)', () => {
  it('renders exact Oracle text for all three ROE reveal spells and rejects invalid paidRevealManaValue', () => {
    expect(renderOracleText(induceDespair())).toBe(
      "As an additional cost to cast this spell, reveal a creature card from your hand.\nTarget creature gets -X/-X until end of turn, where X is the revealed card's mana value.",
    );
    expect(renderOracleText(livingDestiny())).toBe(
      "As an additional cost to cast this spell, reveal a creature card from your hand.\nYou gain life equal to the revealed card's mana value.",
    );
    expect(renderOracleText(disasterRadius())).toBe(
      "As an additional cost to cast this spell, reveal a creature card from your hand.\nDisaster Radius deals X damage to each creature your opponents control, where X is the revealed card's mana value.",
    );

    const invalid = safeParseCard({
      id: 'bad-reveal-mv',
      name: 'Shock',
      rarity: 'common',
      set: { code: 'ROE', collectorNumber: 1 },
      colors: ['R'],
      kind: 'instant',
      manaCost: mana({ R: 1 }),
      effects: [{ kind: 'gainLife', amount: { kind: 'paidRevealManaValue' }, target: { kind: 'noTarget' } }],
    });
    expect(invalid.ok).toBe(false);
  });

  it('refuses Induce Despair without a creature card in hand, and rejects non-creature reveals', () => {
    const start = scenario({
      active: 0,
      step: 'precombatMain',
      hands: [[induceDespair(), shock(), SWAMP], []],
      battlefield: [...lands(SWAMP, 3, 0), { card: hillGiant(), controller: 1 }],
    });
    const spellOid = handOidOf(start.state, 0, 'Induce Despair');
    const shockOid = handOidOf(start.state, 0, 'Shock');
    const targetOid = oidOf(start.state, 'Hill Giant');

    const casts = legalActions(start.state).filter((action) => action.type === 'castSpell');
    expect(casts.some((action) => action.oid === spellOid)).toBe(false);

    expect(
      validateAction(start.state, {
        type: 'castSpell',
        player: 0,
        oid: spellOid,
        targets: [{ kind: 'permanent', oid: targetOid }],
      }),
    ).not.toBeNull();
    expect(
      validateAction(start.state, {
        type: 'castSpell',
        player: 0,
        oid: spellOid,
        targets: [{ kind: 'permanent', oid: targetOid }],
        reveals: [shockOid],
      }),
    ).not.toBeNull();
  });

  it('reveals a creature from hand (keeping it in hand), notifies opponent, and gives -X/-X until end of turn', () => {
    const start = scenario({
      active: 0,
      step: 'precombatMain',
      libraries: [
        [SWAMP, SWAMP, SWAMP],
        [SWAMP, SWAMP, SWAMP],
      ],
      hands: [[induceDespair(), crawWurm(), grizzlyBears()], []],
      battlefield: [
        ...lands(SWAMP, 3, 0),
        { card: creature('Craw Wurm', 7, 7, { cost: { generic: 4, G: 2 } }), controller: 1 },
      ],
    });
    const spellOid = handOidOf(start.state, 0, 'Induce Despair');
    const wurmInHand = handOidOf(start.state, 0, 'Craw Wurm');
    const targetOid = oidOf(start.state, 'Craw Wurm');

    const cast = apply(start, {
      type: 'castSpell',
      player: 0,
      oid: spellOid,
      targets: [{ kind: 'permanent', oid: targetOid }],
      reveals: [wurmInHand],
    });

    // Craw Wurm stays in seat 0's hand and is revealed via handRevealed event (visible to seat 1).
    expect(playerOf(cast.state, 0).hand).toContain(wurmInHand);
    const revealEvents = eventsOfType(cast.events, 'handRevealed');
    expect(revealEvents).toHaveLength(1);
    expect(revealEvents[0]).toEqual({ type: 'handRevealed', player: 0, oids: [wurmInHand] });
    expect(seatEvent(revealEvents[0]!, 1, 'reveal', 0)).toEqual(revealEvents[0]);

    const resolved = resolveAllPriority(cast);
    expect(powerOf(resolved.state, targetOid)).toBe(1);
    expect(toughnessOf(resolved.state, targetOid)).toBe(1);

    // Effect wears off at cleanup.
    const nextTurn = advanceTo(
      resolved,
      (r) => r.state.turn.active === 1 && r.state.turn.step === 'precombatMain',
    );
    expect(powerOf(nextTurn.state, targetOid)).toBe(7);
    expect(toughnessOf(nextTurn.state, targetOid)).toBe(7);
  });

  it('works symmetrically for seat 1 at instant speed, killing a creature when -X/-X reduces toughness to 0', () => {
    const start = scenario({
      active: 0,
      step: 'precombatMain',
      hands: [[], [induceDespair(), crawWurm()]],
      battlefield: [...lands(SWAMP, 3, 1), { card: juggernaut(), controller: 0 }],
    });
    const passed = apply(start, { type: 'passPriority', player: 0 });
    const spellOid = handOidOf(passed.state, 1, 'Induce Despair');
    const wurmInHand = handOidOf(passed.state, 1, 'Craw Wurm');
    const targetOid = oidOf(passed.state, 'Rumbling Baloth');

    const cast = apply(passed, {
      type: 'castSpell',
      player: 1,
      oid: spellOid,
      targets: [{ kind: 'permanent', oid: targetOid }],
      reveals: [wurmInHand],
    });
    const resolved = resolveAllPriority(cast);

    expect(playerOf(resolved.state, 1).hand).toContain(wurmInHand);
    expect(lookupObject(resolved.state.objects, targetOid)?.zone).toBe('graveyard');
  });

  it('resolves Living Destiny and Disaster Radius using the revealed card mana value', () => {
    const lifeStart = scenario({
      active: 0,
      step: 'precombatMain',
      hands: [[livingDestiny(), crawWurm()], []],
      battlefield: [...lands(FOREST, 4, 0)],
    });
    const ldOid = handOidOf(lifeStart.state, 0, 'Living Destiny');
    const ldWurm = handOidOf(lifeStart.state, 0, 'Craw Wurm');
    const afterLd = resolveAllPriority(
      apply(lifeStart, {
        type: 'castSpell',
        player: 0,
        oid: ldOid,
        targets: [null],
        reveals: [ldWurm],
      }),
    );
    expect(playerOf(afterLd.state, 0).life).toBe(26);
    expect(playerOf(afterLd.state, 0).hand).toContain(ldWurm);

    const sweepStart = scenario({
      active: 0,
      step: 'precombatMain',
      hands: [[disasterRadius(), hillGiant()], []],
      battlefield: [
        ...lands(MOUNTAIN, 7, 0),
        { card: grizzlyBears(), controller: 0 },
        { card: hillGiant(), controller: 1 },
        { card: juggernaut(), controller: 1 },
      ],
    });
    const drOid = handOidOf(sweepStart.state, 0, 'Disaster Radius');
    const drGiant = handOidOf(sweepStart.state, 0, 'Hill Giant');
    const ownBear = oidOf(sweepStart.state, 'Grizzly Bears');
    const oppGiant = oidOf(sweepStart.state, 'Hill Giant');
    const oppBaloth = oidOf(sweepStart.state, 'Rumbling Baloth');
    const afterDr = resolveAllPriority(
      apply(sweepStart, {
        type: 'castSpell',
        player: 0,
        oid: drOid,
        targets: [null],
        reveals: [drGiant],
      }),
    );
    // Hill Giant has MV 4: destroys opponent's 3/3 and 4/4, leaves seat 0's 2/2 untouched.
    expect(lookupObject(afterDr.state.objects, ownBear)?.zone).toBe('battlefield');
    expect(lookupObject(afterDr.state.objects, oppGiant)?.zone).toBe('graveyard');
    expect(lookupObject(afterDr.state.objects, oppBaloth)?.zone).toBe('graveyard');
  });
});

describe('wave 7c: Thundersong Trumpeter (cantBlockThisTurn + alsoCantAttack)', () => {
  it('renders exact Oracle text', () => {
    expect(renderOracleText(thundersongTrumpeter())).toBe(
      "{T}: Target creature can't attack or block this turn.",
    );
  });

  it('prevents targeted creature from attacking this turn and expires on the next turn', () => {
    const start = scenario({
      active: 0,
      step: 'precombatMain',
      libraries: [
        [MOUNTAIN, MOUNTAIN, MOUNTAIN, MOUNTAIN],
        [PLAINS, PLAINS, PLAINS, PLAINS],
      ],
      battlefield: [
        { card: hillGiant(), controller: 0 },
        { card: grizzlyBears(), controller: 0 },
        { card: thundersongTrumpeter(), controller: 1 },
      ],
    });
    const trumpeter = oidOf(start.state, 'Thundersong Trumpeter');
    const giant = oidOf(start.state, 'Hill Giant');
    const bear = oidOf(start.state, 'Grizzly Bears');

    const passed = apply(start, { type: 'passPriority', player: 0 });
    const activated = resolveAllPriority(
      apply(passed, {
        type: 'activateAbility',
        player: 1,
        oid: trumpeter,
        abilityIndex: 0,
        targets: [{ kind: 'permanent', oid: giant }],
        sacrifices: [],
      }),
    );
    const declare = advanceTo(activated, (r) => pendingDecision(r.state)?.kind === 'declareAttackers');

    // Hill Giant cannot attack, Grizzly Bears still can.
    expect(
      validateAction(declare.state, {
        type: 'declareAttackers',
        player: 0,
        attackers: [{ oid: giant, defender: 1 }],
      }),
    ).not.toBeNull();
    expect(
      validateAction(declare.state, {
        type: 'declareAttackers',
        player: 0,
        attackers: [{ oid: bear, defender: 1 }],
      }),
    ).toBeNull();

    // Advance to seat 0's next combat — restriction has expired and Hill Giant can attack again.
    const nextCombat = advanceTo(
      declare,
      (r) =>
        r.state.turn.active === 0 &&
        r.state.turn.number >= 3 &&
        pendingDecision(r.state)?.kind === 'declareAttackers',
    );
    expect(
      validateAction(nextCombat.state, {
        type: 'declareAttackers',
        player: 0,
        attackers: [{ oid: giant, defender: 1 }],
      }),
    ).toBeNull();
  });

  it('prevents targeted creature from blocking this turn (seat 0 activating)', () => {
    const start = scenario({
      active: 0,
      step: 'precombatMain',
      battlefield: [
        { card: thundersongTrumpeter(), controller: 0 },
        { card: hillGiant(), controller: 0 },
        { card: grizzlyBears(), controller: 1 },
        { card: juggernaut(), controller: 1 },
      ],
    });
    const trumpeter = oidOf(start.state, 'Thundersong Trumpeter');
    const giant = oidOf(start.state, 'Hill Giant');
    const bear = oidOf(start.state, 'Grizzly Bears');
    const baloth = oidOf(start.state, 'Rumbling Baloth');

    const activated = resolveAllPriority(
      apply(start, {
        type: 'activateAbility',
        player: 0,
        oid: trumpeter,
        abilityIndex: 0,
        targets: [{ kind: 'permanent', oid: bear }],
        sacrifices: [],
      }),
    );
    const attackers = advanceTo(activated, (r) => pendingDecision(r.state)?.kind === 'declareAttackers');
    const attacked = apply(attackers, {
      type: 'declareAttackers',
      player: 0,
      attackers: [{ oid: giant, defender: 1 }],
    });
    const blockers = advanceTo(attacked, (r) => pendingDecision(r.state)?.kind === 'declareBlockers');

    // Grizzly Bears cannot block this turn, while untargeted Rumbling Baloth still can.
    expect(
      validateAction(blockers.state, {
        type: 'declareBlockers',
        player: 1,
        blocks: [{ blocker: bear, attacker: giant }],
      }),
    ).not.toBeNull();
    expect(
      validateAction(blockers.state, {
        type: 'declareBlockers',
        player: 1,
        blocks: [{ blocker: baloth, attacker: giant }],
      }),
    ).toBeNull();
  });
});

describe('wave 7c: Swift Reckoning & Dragon Grip (conditionalFlash)', () => {
  it('renders exact Oracle text and rejects redundant conditionalFlash on instants or flash cards', () => {
    expect(renderOracleText(swiftReckoning())).toBe(
      'Spell mastery — If there are two or more instant and/or sorcery cards in your graveyard, you may cast this spell as though it had flash. (You may cast it any time you could cast an instant.)\nDestroy target tapped creature.',
    );
    expect(renderOracleText(dragonGrip())).toBe(
      'Ferocious — If you control a creature with power 4 or greater, you may cast this spell as though it had flash. (You may cast it any time you could cast an instant.)\nEnchant creature\nEnchanted creature gets +2/+0 and has first strike.',
    );

    const onInstant = safeParseCard({
      ...shock(),
      conditionalFlash: swiftReckoning().conditionalFlash,
    });
    expect(onInstant.ok).toBe(false);

    const onFlashCreature = safeParseCard({
      ...grizzlyBears(),
      keywordAbilities: [{ kind: 'flash' }],
      conditionalFlash: dragonGrip().conditionalFlash,
    });
    expect(onFlashCreature.ok).toBe(false);
  });

  it('enforces Spell mastery threshold on Swift Reckoning for instant-speed casting (both seats)', () => {
    // Only 1 instant + 2 creatures in graveyard -> Spell mastery NOT met.
    const unmet = scenario({
      active: 0,
      step: 'precombatMain',
      hands: [[], [swiftReckoning()]],
      graveyards: [[], [shock(), grizzlyBears(), hillGiant()]],
      battlefield: [...lands(PLAINS, 2, 1), { card: hillGiant(), controller: 0, tapped: true }],
    });
    const unmetPassed = apply(unmet, { type: 'passPriority', player: 0 });
    const unmetSpell = handOidOf(unmetPassed.state, 1, 'Swift Reckoning');
    const unmetTarget = oidOf(unmetPassed.state, 'Hill Giant');
    expect(
      validateAction(unmetPassed.state, {
        type: 'castSpell',
        player: 1,
        oid: unmetSpell,
        targets: [{ kind: 'permanent', oid: unmetTarget }],
      }),
    ).toBe('wrong timing for this card type');

    // 2 instant/sorcery cards in graveyard -> Spell mastery MET; seat 1 casts on seat 0's turn.
    const met = scenario({
      active: 0,
      step: 'precombatMain',
      hands: [[], [swiftReckoning()]],
      graveyards: [[], [shock(), divination()]],
      battlefield: [...lands(PLAINS, 2, 1), { card: hillGiant(), controller: 0, tapped: true }],
    });
    const metPassed = apply(met, { type: 'passPriority', player: 0 });
    const metSpell = handOidOf(metPassed.state, 1, 'Swift Reckoning');
    const metTarget = oidOf(metPassed.state, 'Hill Giant');
    expect(
      legalActions(metPassed.state).some(
        (action): action is Extract<Action, { type: 'castSpell' }> =>
          action.type === 'castSpell' && action.oid === metSpell,
      ),
    ).toBe(true);
    const resolved = resolveAllPriority(
      apply(metPassed, {
        type: 'castSpell',
        player: 1,
        oid: metSpell,
        targets: [{ kind: 'permanent', oid: metTarget }],
      }),
    );
    expect(lookupObject(resolved.state.objects, metTarget)?.zone).toBe('graveyard');

    // Seat 0 casting during seat 1's turn with Spell mastery met.
    const seat0Met = scenario({
      active: 1,
      step: 'precombatMain',
      hands: [[swiftReckoning()], []],
      graveyards: [[shock(), divination()], []],
      battlefield: [...lands(PLAINS, 2, 0), { card: hillGiant(), controller: 1, tapped: true }],
    });
    const seat0Passed = apply(seat0Met, { type: 'passPriority', player: 1 });
    const seat0Spell = handOidOf(seat0Passed.state, 0, 'Swift Reckoning');
    const seat0Target = oidOf(seat0Passed.state, 'Hill Giant');
    const seat0Resolved = resolveAllPriority(
      apply(seat0Passed, {
        type: 'castSpell',
        player: 0,
        oid: seat0Spell,
        targets: [{ kind: 'permanent', oid: seat0Target }],
      }),
    );
    expect(lookupObject(seat0Resolved.state.objects, seat0Target)?.zone).toBe('graveyard');
  });

  it('gates Dragon Grip instant-speed Aura casting on Ferocious (power 4 or greater)', () => {
    const noFerocious = scenario({
      active: 0,
      step: 'precombatMain',
      hands: [[], [dragonGrip()]],
      battlefield: [...lands(MOUNTAIN, 3, 1), { card: hillGiant(), controller: 1 }],
    });
    const noPassed = apply(noFerocious, { type: 'passPriority', player: 0 });
    expect(
      validateAction(noPassed.state, {
        type: 'castSpell',
        player: 1,
        oid: handOidOf(noPassed.state, 1, 'Dragon Grip'),
        targets: [{ kind: 'permanent', oid: oidOf(noPassed.state, 'Hill Giant') }],
      }),
    ).toBe('wrong timing for this card type');

    const withFerocious = scenario({
      active: 0,
      step: 'precombatMain',
      hands: [[], [dragonGrip()]],
      battlefield: [...lands(MOUNTAIN, 3, 1), { card: juggernaut(), controller: 1 }],
    });
    const yesPassed = apply(withFerocious, { type: 'passPriority', player: 0 });
    const host = oidOf(yesPassed.state, 'Rumbling Baloth');
    const resolved = resolveAllPriority(
      apply(yesPassed, {
        type: 'castSpell',
        player: 1,
        oid: handOidOf(yesPassed.state, 1, 'Dragon Grip'),
        targets: [{ kind: 'permanent', oid: host }],
      }),
    );
    expect(powerOf(resolved.state, host)).toBe(6);
    expect(toughnessOf(resolved.state, host)).toBe(4);
  });
});

describe('wave 7c: Grasp of the Hieromancer (Aura granting selfAttacks + tap defending player creature)', () => {
  it('renders exact Oracle text, grants +1/+1, and taps a defending creature on attack (both seats)', () => {
    expect(renderOracleText(graspOfTheHieromancer())).toBe(
      'Enchant creature\nEnchanted creature gets +1/+1 and has "Whenever this creature attacks, tap target creature defending player controls."',
    );

    const start = scenario({
      active: 0,
      step: 'precombatMain',
      hands: [[graspOfTheHieromancer()], []],
      battlefield: [
        ...lands(PLAINS, 2, 0),
        { card: grizzlyBears(), controller: 0 },
        { card: hillGiant(), controller: 1 },
      ],
    });
    const bear = oidOf(start.state, 'Grizzly Bears');
    const giant = oidOf(start.state, 'Hill Giant');
    const aura = handOidOf(start.state, 0, 'Grasp of the Hieromancer');

    const enchanted = resolveAllPriority(
      apply(start, {
        type: 'castSpell',
        player: 0,
        oid: aura,
        targets: [{ kind: 'permanent', oid: bear }],
      }),
    );
    expect(powerOf(enchanted.state, bear)).toBe(3);
    expect(toughnessOf(enchanted.state, bear)).toBe(3);

    const attackers = advanceTo(enchanted, (r) => pendingDecision(r.state)?.kind === 'declareAttackers');
    const attacked = apply(attackers, {
      type: 'declareAttackers',
      player: 0,
      attackers: [{ oid: bear, defender: 1 }],
    });
    const triggerTarget = pendingDecision(attacked.state);
    expect(triggerTarget?.kind).toBe('triggerTargets');
    expect(triggerTarget?.player).toBe(0);

    const aimGiant = triggerTarget!.options.find(
      (opt): opt is Extract<Action, { type: 'chooseTriggerTargets' }> =>
        opt.type === 'chooseTriggerTargets' &&
        opt.targets[0]?.kind === 'permanent' &&
        opt.targets[0].oid === giant,
    );
    expect(aimGiant).toBeDefined();
    const aimed = apply(attacked, aimGiant!);
    const resolved = resolveAllPriority(aimed);
    expect(lookupObject(resolved.state.objects, giant)?.tapped).toBe(true);

    // Seat 1's defending Hill Giant is now tapped and cannot block.
    const afterBlockers = advanceTo(resolved, (r) => r.state.turn.step === 'postcombatMain');
    expect(playerOf(afterBlockers.state, 1).life).toBe(17);

    // Symmetrically, seat 1 attacking seat 0 with an enchanted creature taps seat 0's defender.
    const seat1Start = scenario({
      active: 1,
      step: 'precombatMain',
      hands: [[], [graspOfTheHieromancer()]],
      battlefield: [
        ...lands(PLAINS, 2, 1),
        { card: grizzlyBears(), controller: 1 },
        { card: hillGiant(), controller: 0 },
      ],
    });
    const s1Bear = oidOf(seat1Start.state, 'Grizzly Bears');
    const s0Giant = oidOf(seat1Start.state, 'Hill Giant');
    const s1Aura = handOidOf(seat1Start.state, 1, 'Grasp of the Hieromancer');
    const s1Enchanted = resolveAllPriority(
      apply(seat1Start, {
        type: 'castSpell',
        player: 1,
        oid: s1Aura,
        targets: [{ kind: 'permanent', oid: s1Bear }],
      }),
    );
    const s1Attackers = advanceTo(s1Enchanted, (r) => pendingDecision(r.state)?.kind === 'declareAttackers');
    const s1Attacked = apply(s1Attackers, {
      type: 'declareAttackers',
      player: 1,
      attackers: [{ oid: s1Bear, defender: 0 }],
    });
    const s1Trigger = pendingDecision(s1Attacked.state);
    expect(s1Trigger?.kind).toBe('triggerTargets');
    const s1Aim = s1Trigger!.options.find(
      (opt): opt is Extract<Action, { type: 'chooseTriggerTargets' }> =>
        opt.type === 'chooseTriggerTargets' &&
        opt.targets[0]?.kind === 'permanent' &&
        opt.targets[0].oid === s0Giant,
    );
    expect(s1Aim).toBeDefined();
    const s1Aimed = apply(s1Attacked, s1Aim!);
    const s1Resolved = resolveAllPriority(s1Aimed);
    expect(lookupObject(s1Resolved.state.objects, s0Giant)?.tapped).toBe(true);
  });
});

describe('wave 7c: Sin Collector (ETB revealed-hand instant/sorcery exile)', () => {
  it('exiles only an instant or sorcery from target opponent hand and handles empty matches (both seats)', () => {
    const start = scenario({
      active: 0,
      step: 'precombatMain',
      hands: [[sinCollector()], [grizzlyBears(), SWAMP, shock(), divination()]],
      battlefield: [...lands(PLAINS, 2, 0), ...lands(SWAMP, 1, 0)],
    });
    const scOid = handOidOf(start.state, 0, 'Sin Collector');
    const shockOid = handOidOf(start.state, 1, 'Shock');
    const divOid = handOidOf(start.state, 1, 'Divination');
    const bearOid = handOidOf(start.state, 1, 'Grizzly Bears');

    const cast = apply(start, { type: 'castSpell', player: 0, oid: scOid, targets: [] });
    const triggered = resolveAllPriority(cast);
    const targetDec = pendingDecision(triggered.state);
    expect(targetDec?.kind).toBe('triggerTargets');
    const aimed = apply(triggered, targetDec!.options[0]!);
    const choiceDec = resolveAllPriority(aimed);
    const decision = pendingDecision(choiceDec.state);
    expect(decision?.kind).toBe('revealedHandChoice');
    expect(decision?.player).toBe(0);

    // Only Shock and Divination are legal choices (never Grizzly Bears or Swamp).
    const choosable = (decision?.options ?? [])
      .filter(
        (opt): opt is Extract<Action, { type: 'chooseFromRevealedHand' }> =>
          opt.type === 'chooseFromRevealedHand' && opt.chosen !== null,
      )
      .map((opt) => opt.chosen);
    expect(choosable.sort()).toEqual([shockOid, divOid].sort());

    const chosen = apply(choiceDec, { type: 'chooseFromRevealedHand', player: 0, chosen: shockOid });
    expect(lookupObject(chosen.state.objects, shockOid)?.zone).toBe('exile');
    expect(playerOf(chosen.state, 1).hand).toContain(divOid);
    expect(playerOf(chosen.state, 1).hand).toContain(bearOid);

    // Symmetrically for seat 1 when seat 0 has no instant or sorcery cards in hand.
    const emptyStart = scenario({
      active: 1,
      step: 'precombatMain',
      hands: [[grizzlyBears(), SWAMP], [sinCollector()]],
      battlefield: [...lands(PLAINS, 2, 1), ...lands(SWAMP, 1, 1)],
    });
    const s1Sc = handOidOf(emptyStart.state, 1, 'Sin Collector');
    const s1Trig = resolveAllPriority(
      apply(emptyStart, { type: 'castSpell', player: 1, oid: s1Sc, targets: [] }),
    );
    const s1TargetDec = pendingDecision(s1Trig.state);
    expect(s1TargetDec?.kind).toBe('triggerTargets');
    const s1Aimed = apply(s1Trig, s1TargetDec!.options[0]!);
    const s1Res = resolveAllPriority(s1Aimed);
    expect(s1Res.state.exile).toHaveLength(0);
    expect(playerOf(s1Res.state, 0).hand).toHaveLength(2);
  });
});
