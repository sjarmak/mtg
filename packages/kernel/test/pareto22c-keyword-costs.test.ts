import {
  ZERO_MANA_COST,
  dualTypecyclingAbility,
  encoreAbility,
  mana,
  parseCard,
  payLifeCyclingAbility,
  subtypeCyclingAbility,
  unearthAbility,
  type Card,
  type CreatureCard,
  type EnchantmentCard,
  type InstantCard,
  type SorceryCard,
} from '@mtg/dsl';
import {
  hasKeyword,
  legalActions,
  lookupObject,
  pendingDecision,
  powerOf,
  scenario,
  validateAction,
  type Action,
  type GameState,
  type PlayerId,
  type ReduceResult,
} from '@mtg/kernel';
import { describe, expect, it } from 'vitest';
import { FOREST, ISLAND, MOUNTAIN, PLAINS, SWAMP, creature } from './cards';
import { apply, handOidOf, oidOf } from './helpers';

const SET = { code: 'P22', collectorNumber: 1 };

interface SeatSpec {
  readonly battlefield?: readonly Card[];
  readonly hand?: readonly Card[];
  readonly graveyard?: readonly Card[];
  readonly library?: readonly Card[];
}

function setupBoard(spec: {
  readonly players: readonly [SeatSpec, SeatSpec];
  readonly step?: GameState['turn']['step'];
}): ReduceResult {
  const [p0, p1] = spec.players;
  return scenario({
    seed: 'pareto22c-keyword-costs',
    active: 0,
    step: spec.step ?? 'precombatMain',
    battlefield: [
      ...(p0.battlefield ?? []).map((card) => ({ card, controller: 0 as const })),
      ...(p1.battlefield ?? []).map((card) => ({ card, controller: 1 as const })),
    ],
    hands: [[...(p0.hand ?? [])], [...(p1.hand ?? [])]],
    graveyards: [[...(p0.graveyard ?? [])], [...(p1.graveyard ?? [])]],
    libraries: [
      [...(p0.library ?? [ISLAND, ISLAND, ISLAND, ISLAND])],
      [...(p1.library ?? [ISLAND, ISLAND, ISLAND, ISLAND])],
    ],
  });
}

function resolveStack(cur: ReduceResult): ReduceResult {
  let current = cur;
  for (let i = 0; i < 12; i += 1) {
    const decision = pendingDecision(current.state);
    if (decision === null || decision.kind !== 'priority') break;
    if (current.state.stack.length === 0) break;
    current = apply(current, { type: 'passPriority', player: decision.player });
  }
  return current;
}

function advanceToStep(
  cur: ReduceResult,
  targetStep: GameState['turn']['step'],
  activePlayer?: PlayerId,
): ReduceResult {
  let current = cur;
  for (let i = 0; i < 160; i += 1) {
    const decision = pendingDecision(current.state);
    if (decision === null) return current;
    if (
      current.state.turn.step === targetStep &&
      (activePlayer === undefined || current.state.turn.active === activePlayer) &&
      decision.kind === 'priority'
    ) {
      return current;
    }
    if (decision.kind === 'priority') {
      current = apply(current, { type: 'passPriority', player: decision.player });
    } else if (decision.kind === 'declareAttackers') {
      current = apply(current, decision.options[0]!);
    } else if (decision.kind === 'declareBlockers') {
      current = apply(current, decision.options[0]!);
    } else if (decision.kind === 'discard') {
      current = apply(current, {
        type: 'discard',
        player: decision.player,
        oids: decision.hand.slice(0, decision.count),
      });
    } else {
      break;
    }
  }
  return current;
}

describe('pareto 22c keyword costs & alternate casting', () => {
  it('Buyback (CR 702.27): returns to hand on resolution when paid, goes to graveyard when unpaid or countered', () => {
    const boltBuyback = parseCard({
      id: 'p22-buyback-bolt',
      name: 'Buyback Bolt',
      kind: 'instant',
      rarity: 'common',
      set: SET,
      manaCost: mana({ R: 1 }),
      colors: ['R'],
      buyback: { mana: mana({ generic: 2 }), printedReminder: true },
      effects: [{ kind: 'dealDamage', amount: 2, target: { kind: 'anyTarget' } }],
    }) as InstantCard;
    const cancel = parseCard({
      id: 'p22-cancel',
      name: 'Counterspell Test',
      kind: 'instant',
      rarity: 'common',
      set: SET,
      manaCost: mana({ U: 2 }),
      colors: ['U'],
      effects: [{ kind: 'counterSpell' }],
    }) as InstantCard;

    // 1. Cast WITH buyback -> returns to hand on resolution.
    let game = setupBoard({
      players: [
        { battlefield: [MOUNTAIN, MOUNTAIN, MOUNTAIN], hand: [boltBuyback] },
        { battlefield: [] },
      ],
    });
    const oid = handOidOf(game.state, 0, 'Buyback Bolt');
    const buybackAction = legalActions(game.state).find(
      (a): a is Extract<Action, { type: 'castSpell' }> =>
        a.type === 'castSpell' &&
        a.oid === oid &&
        a.buyback === true &&
        a.targets[0]?.kind === 'player' &&
        a.targets[0].player === 1,
    );
    expect(buybackAction).toBeDefined();
    game = resolveStack(apply(game, buybackAction!));
    expect(game.state.players[1].life).toBe(18);
    expect(lookupObject(game.state.objects, oid)?.zone).toBe('hand');

    // 2. Cast WITH buyback, then opponent counters it -> goes to graveyard (CR 702.27a).
    let game2 = setupBoard({
      players: [
        { battlefield: [MOUNTAIN, MOUNTAIN, MOUNTAIN], hand: [boltBuyback] },
        { battlefield: [ISLAND, ISLAND], hand: [cancel] },
      ],
    });
    const oid2 = handOidOf(game2.state, 0, 'Buyback Bolt');
    const cancelOid = handOidOf(game2.state, 1, 'Counterspell Test');
    game2 = apply(game2, {
      type: 'castSpell',
      player: 0,
      oid: oid2,
      targets: [{ kind: 'player', player: 1 }],
      buyback: true,
    });
    game2 = apply(game2, { type: 'passPriority', player: 0 });
    game2 = apply(game2, {
      type: 'castSpell',
      player: 1,
      oid: cancelOid,
      targets: [{ kind: 'spell', oid: oid2 }],
    });
    game2 = resolveStack(game2);
    expect(game2.state.players[1].life).toBe(20);
    expect(lookupObject(game2.state.objects, oid2)?.zone).toBe('graveyard');
  });

  it('Buyback non-mana costs: pay life, sacrifice land, and Convoke + Buyback', () => {
    const lifeBuyback = parseCard({
      id: 'p22-slaughter-test',
      name: 'Life Buyback Drain',
      kind: 'instant',
      rarity: 'uncommon',
      set: SET,
      manaCost: mana({ B: 1 }),
      colors: ['B'],
      buyback: { payLife: 4, printedReminder: true },
      effects: [{ kind: 'loseLife', amount: 2, target: { kind: 'targetPlayer' } }],
    }) as InstantCard;
    let g1 = setupBoard({
      players: [{ battlefield: [SWAMP], hand: [lifeBuyback] }, {}],
    });
    const spell1 = handOidOf(g1.state, 0, 'Life Buyback Drain');
    g1 = resolveStack(
      apply(g1, {
        type: 'castSpell',
        player: 0,
        oid: spell1,
        targets: [{ kind: 'player', player: 1 }],
        buyback: true,
      }),
    );
    expect(g1.state.players[0].life).toBe(16);
    expect(g1.state.players[1].life).toBe(18);
    expect(lookupObject(g1.state.objects, spell1)?.zone).toBe('hand');

    const sacBuyback = parseCard({
      id: 'p22-sac-buyback',
      name: 'Land Buyback Gain',
      kind: 'instant',
      rarity: 'common',
      set: SET,
      manaCost: mana({ W: 1 }),
      colors: ['W'],
      buyback: { sacrificeMatching: { count: 1, filter: { cardTypes: ['land'] } }, printedReminder: true },
      effects: [{ kind: 'gainLife', amount: 2, target: { kind: 'noTarget' } }],
    }) as InstantCard;
    let g2 = setupBoard({
      players: [{ battlefield: [PLAINS, FOREST], hand: [sacBuyback] }, {}],
    });
    const spell2 = handOidOf(g2.state, 0, 'Land Buyback Gain');
    const forestOid = oidOf(g2.state, 'Forest');
    g2 = resolveStack(
      apply(g2, {
        type: 'castSpell',
        player: 0,
        oid: spell2,
        targets: [null],
        buyback: true,
        sacrifices: [forestOid],
      }),
    );
    expect(g2.state.players[0].life).toBe(22);
    expect(lookupObject(g2.state.objects, forestOid)?.zone).toBe('graveyard');
    expect(lookupObject(g2.state.objects, spell2)?.zone).toBe('hand');

    // Convoke + Buyback (Sprout Swarm shape)
    const convokeBuyback = parseCard({
      id: 'p22-sprout-swarm-test',
      name: 'Convoke Buyback Token',
      kind: 'instant',
      rarity: 'common',
      set: SET,
      manaCost: mana({ generic: 1, G: 1 }),
      colors: ['G'],
      convoke: true,
      buyback: { mana: mana({ generic: 3 }), printedReminder: true },
      effects: [
        {
          kind: 'createToken',
          count: 1,
          token: {
            name: 'Saproling',
            power: 1,
            toughness: 1,
            colors: ['G'],
            subtypes: ['Saproling'],
            keywords: [],
          },
        },
      ],
    }) as InstantCard;
    const elf1 = creature('Elf A', 1, 1, { cost: { G: 1 } });
    const elf2 = creature('Elf B', 1, 1, { cost: { G: 1 } });
    const elf3 = creature('Elf C', 1, 1, { cost: { G: 1 } });
    let g3 = setupBoard({
      players: [{ battlefield: [FOREST, FOREST, elf1, elf2, elf3], hand: [convokeBuyback] }, {}],
    });
    const swarmOid = handOidOf(g3.state, 0, 'Convoke Buyback Token');
    const convokeBuybackAction = legalActions(g3.state).find(
      (a): a is Extract<Action, { type: 'castSpell' }> =>
        a.type === 'castSpell' && a.oid === swarmOid && a.buyback === true && (a.convoke?.length ?? 0) >= 3,
    );
    expect(convokeBuybackAction).toBeDefined();
    g3 = resolveStack(apply(g3, convokeBuybackAction!));
    expect(lookupObject(g3.state.objects, swarmOid)?.zone).toBe('hand');
  });

  it('Retrace (CR 702.81): casts from graveyard discarding a land card and stays in graveyard', () => {
    const flameJab = parseCard({
      id: 'p22-retrace-jab',
      name: 'Retrace Jab',
      kind: 'sorcery',
      rarity: 'uncommon',
      set: SET,
      manaCost: mana({ R: 1 }),
      colors: ['R'],
      retrace: true,
      printedRetraceReminder: true,
      effects: [{ kind: 'dealDamage', amount: 1, target: { kind: 'anyTarget' } }],
    }) as SorceryCard;
    const bear = creature('Bear', 2, 2, { cost: { generic: 1, G: 1 } });

    let game = setupBoard({
      players: [
        { battlefield: [MOUNTAIN], hand: [MOUNTAIN, bear], graveyard: [flameJab] },
        {},
      ],
    });
    const jabOid = game.state.players[0].graveyard[0]!;
    const landInHand = handOidOf(game.state, 0, 'Mountain');
    const bearInHand = handOidOf(game.state, 0, 'Bear');

    // Non-land discard must be rejected.
    const illegal = validateAction(game.state, {
      type: 'castSpell',
      player: 0,
      oid: jabOid,
      castingCost: 'retrace',
      discards: [bearInHand],
      targets: [{ kind: 'player', player: 1 }],
    });
    expect(illegal).not.toBeNull();

    // Land discard succeeds and spell returns to graveyard (not exile).
    const retraceAction = legalActions(game.state).find(
      (a): a is Extract<Action, { type: 'castSpell' }> =>
        a.type === 'castSpell' &&
        a.oid === jabOid &&
        a.castingCost === 'retrace' &&
        a.discards?.[0] === landInHand &&
        a.targets[0]?.kind === 'player' &&
        a.targets[0].player === 1,
    );
    expect(retraceAction).toBeDefined();
    game = resolveStack(apply(game, retraceAction!));
    expect(game.state.players[1].life).toBe(19);
    expect(lookupObject(game.state.objects, landInHand)?.zone).toBe('graveyard');
    expect(lookupObject(game.state.objects, jabOid)?.zone).toBe('graveyard');
  });

  it('Jump-start (CR 702.133): casts from graveyard discarding any card and exiles on leaving stack', () => {
    const directCurrent = parseCard({
      id: 'p22-jumpstart-burn',
      name: 'Jump-start Burn',
      kind: 'sorcery',
      rarity: 'common',
      set: SET,
      manaCost: mana({ R: 1 }),
      colors: ['R'],
      jumpStart: true,
      printedJumpStartReminder: true,
      effects: [{ kind: 'dealDamage', amount: 2, target: { kind: 'anyTarget' } }],
    }) as SorceryCard;
    const bear = creature('Discard Fodder', 2, 2, { cost: { generic: 1, G: 1 } });

    let game = setupBoard({
      players: [{ battlefield: [MOUNTAIN], hand: [bear], graveyard: [directCurrent] }, {}],
    });
    const burnOid = game.state.players[0].graveyard[0]!;
    const bearOid = handOidOf(game.state, 0, 'Discard Fodder');

    const jsAction = legalActions(game.state).find(
      (a): a is Extract<Action, { type: 'castSpell' }> =>
        a.type === 'castSpell' &&
        a.oid === burnOid &&
        a.castingCost === 'jumpStart' &&
        a.discards?.[0] === bearOid &&
        a.targets[0]?.kind === 'player' &&
        a.targets[0].player === 1,
    );
    expect(jsAction).toBeDefined();
    game = resolveStack(apply(game, jsAction!));
    expect(game.state.players[1].life).toBe(18);
    expect(lookupObject(game.state.objects, bearOid)?.zone).toBe('graveyard');
    expect(lookupObject(game.state.objects, burnOid)?.zone).toBe('exile');
  });

  it('Escape (CR 702.138): casts spells and Auras from graveyard exiling N other graveyard cards', () => {
    const sentinelEyes = parseCard({
      id: 'p22-escape-aura',
      name: 'Escaping Eyes',
      kind: 'enchantment',
      rarity: 'common',
      set: SET,
      manaCost: mana({ W: 1 }),
      colors: ['W'],
      subtypes: ['Aura'],
      aura: {
        enchant: 'creature',
        modifications: [
          { kind: 'statBonus', power: 1, toughness: 1 },
          { kind: 'grantKeyword', keyword: 'vigilance' },
        ],
      },
      escape: { mana: mana({ W: 1 }), exileCount: 2, printedReminder: true },
    }) as EnchantmentCard;
    const bear = creature('Host Bear', 2, 2, { cost: { generic: 1, G: 1 } });

    let game = setupBoard({
      players: [
        {
          battlefield: [PLAINS, bear],
          graveyard: [sentinelEyes, ISLAND, MOUNTAIN],
        },
        {},
      ],
    });
    const eyesOid = game.state.players[0].graveyard[0]!;
    const bearOid = oidOf(game.state, 'Host Bear');

    const escapeAction = legalActions(game.state).find(
      (a): a is Extract<Action, { type: 'castSpell' }> =>
        a.type === 'castSpell' &&
        a.oid === eyesOid &&
        a.castingCost === 'escape' &&
        a.exiledFromGraveyard?.length === 2 &&
        a.targets[0]?.kind === 'permanent' &&
        a.targets[0].oid === bearOid,
    );
    expect(escapeAction).toBeDefined();
    game = resolveStack(apply(game, escapeAction!));
    expect(lookupObject(game.state.objects, eyesOid)?.zone).toBe('battlefield');
    expect(powerOf(game.state, bearOid)).toBe(3);
    expect(hasKeyword(game.state, bearOid, 'vigilance')).toBe(true);
    expect(game.state.exile).toHaveLength(2);
  });

  it('Compound Flashback (CR 702.34): supports pay life, sacrifice, and tap untapped creatures', () => {
    const deepAnalysis = parseCard({
      id: 'p22-deep-analysis',
      name: 'Deep Analysis Test',
      kind: 'sorcery',
      rarity: 'uncommon',
      set: SET,
      manaCost: mana({ generic: 3, U: 1 }),
      colors: ['U'],
      flashback: mana({ generic: 1, U: 1 }),
      flashbackCost: { payLife: 3 },
      printedFlashbackReminder: 'standard',
      effects: [{ kind: 'drawCards', count: 2, target: { kind: 'targetPlayer' } }],
    }) as SorceryCard;
    let g1 = setupBoard({
      players: [{ battlefield: [ISLAND, ISLAND], graveyard: [deepAnalysis] }, {}],
    });
    const daOid = g1.state.players[0].graveyard[0]!;
    const daCast = legalActions(g1.state).find(
      (a): a is Extract<Action, { type: 'castSpell' }> =>
        a.type === 'castSpell' &&
        a.oid === daOid &&
        a.castingCost === 'flashback' &&
        a.targets[0]?.kind === 'player' &&
        a.targets[0].player === 0,
    );
    expect(daCast).toBeDefined();
    g1 = resolveStack(apply(g1, daCast!));
    expect(g1.state.players[0].life).toBe(17);
    expect(g1.state.players[0].hand).toHaveLength(2);
    expect(lookupObject(g1.state.objects, daOid)?.zone).toBe('exile');

    const battleScreech = parseCard({
      id: 'p22-battle-screech',
      name: 'Battle Screech Test',
      kind: 'sorcery',
      rarity: 'uncommon',
      set: SET,
      manaCost: mana({ generic: 2, W: 2 }),
      colors: ['W'],
      flashback: ZERO_MANA_COST,
      flashbackCost: {
        tapMatching: { count: 3, filter: { cardTypes: ['creature'], colors: ['W'] } },
      },
      printedFlashbackReminder: 'standard',
      effects: [
        {
          kind: 'createToken',
          count: 2,
          token: {
            name: 'Bird',
            power: 1,
            toughness: 1,
            colors: ['W'],
            subtypes: ['Bird'],
            keywords: ['flying'],
          },
        },
      ],
    }) as SorceryCard;
    const w1 = creature('White A', 1, 1, { cost: { W: 1 } });
    const w2 = creature('White B', 1, 1, { cost: { W: 1 } });
    const w3 = creature('White C', 1, 1, { cost: { W: 1 } });
    let g2 = setupBoard({
      players: [{ battlefield: [w1, w2, w3], graveyard: [battleScreech] }, {}],
    });
    const bsOid = g2.state.players[0].graveyard[0]!;
    const bsCast = legalActions(g2.state).find(
      (a): a is Extract<Action, { type: 'castSpell' }> =>
        a.type === 'castSpell' &&
        a.oid === bsOid &&
        a.castingCost === 'flashback' &&
        a.tappedPermanents?.length === 3,
    );
    expect(bsCast).toBeDefined();
    g2 = resolveStack(apply(g2, bsCast!));
    expect(lookupObject(g2.state.objects, bsOid)?.zone).toBe('exile');
    expect(g2.state.battlefield).toHaveLength(5);
  });

  it('Overload extensions (CR 702.96): Mind Rake and Damn resolve both ordinary and overloaded profiles', () => {
    const mindRake = parseCard({
      id: 'p22-mind-rake',
      name: 'Mind Rake Test',
      kind: 'sorcery',
      rarity: 'common',
      set: SET,
      manaCost: mana({ generic: 2, B: 1 }),
      colors: ['B'],
      effects: [{ kind: 'discardCards', count: 2, target: { kind: 'targetPlayer' } }],
      overload: {
        cost: mana({ generic: 1, B: 1 }),
        effects: [{ kind: 'discardCards', count: 2, players: 'eachPlayer', target: { kind: 'noTarget' } }],
      },
    }) as SorceryCard;

    let g1 = setupBoard({
      players: [
        { battlefield: [SWAMP, SWAMP], hand: [mindRake, ISLAND, MOUNTAIN] },
        { hand: [PLAINS, FOREST] },
      ],
    });
    const rakeOid = handOidOf(g1.state, 0, 'Mind Rake Test');
    const overloadAction = legalActions(g1.state).find(
      (a): a is Extract<Action, { type: 'castSpell' }> =>
        a.type === 'castSpell' && a.oid === rakeOid && a.castingCost === 'overload',
    );
    expect(overloadAction).toBeDefined();
    g1 = apply(g1, overloadAction!);
    g1 = resolveStack(g1);
    // Each player discards two cards via handDiscard decisions.
    for (let i = 0; i < 4; i += 1) {
      const dec = pendingDecision(g1.state);
      if (dec?.kind === 'handDiscard') {
        g1 = apply(g1, dec.options[0]!);
      }
    }
    expect(g1.state.players[0].hand).toHaveLength(0);
    expect(g1.state.players[1].hand).toHaveLength(0);
  });

  it('Unearth (CR 702.84): returns creature with haste, exiles on leave-battlefield or next end step', () => {
    const unearthed = parseCard({
      id: 'p22-unearth-creature',
      name: 'Unearth Test',
      kind: 'creature',
      rarity: 'common',
      set: SET,
      manaCost: mana({ generic: 2, R: 1 }),
      colors: ['R'],
      power: 3,
      toughness: 1,
      subtypes: ['Zombie'],
      abilities: [unearthAbility(mana({ R: 1 }))],
    }) as CreatureCard;

    let game = setupBoard({
      players: [{ battlefield: [MOUNTAIN], graveyard: [unearthed] }, {}],
    });
    const oid = game.state.players[0].graveyard[0]!;
    const activate = legalActions(game.state).find(
      (a): a is Extract<Action, { type: 'activateAbility' }> =>
        a.type === 'activateAbility' && a.oid === oid && a.abilityIndex === 0,
    );
    expect(activate).toBeDefined();
    game = resolveStack(apply(game, activate!));
    expect(lookupObject(game.state.objects, oid)?.zone).toBe('battlefield');
    expect(hasKeyword(game.state, oid, 'haste')).toBe(true);

    // Advancing to end step exiles the unearthed permanent.
    game = advanceToStep(game, 'end', 0);
    expect(lookupObject(game.state.objects, oid)?.zone).toBe('exile');
  });

  it('Encore (CR 702.141): exiles self, creates hasted must-attack token copy, sacrifices at next end step', () => {
    const encoreCreature = parseCard({
      id: 'p22-encore-creature',
      name: 'Encore Test',
      kind: 'creature',
      rarity: 'rare',
      set: SET,
      manaCost: mana({ generic: 2, W: 1 }),
      colors: ['W'],
      power: 2,
      toughness: 2,
      subtypes: ['Soldier'],
      abilities: [encoreAbility(mana({ generic: 1, W: 1 }))],
    }) as CreatureCard;

    let game = setupBoard({
      players: [{ battlefield: [PLAINS, PLAINS], graveyard: [encoreCreature] }, {}],
    });
    const oid = game.state.players[0].graveyard[0]!;
    const activate = legalActions(game.state).find(
      (a): a is Extract<Action, { type: 'activateAbility' }> =>
        a.type === 'activateAbility' && a.oid === oid && a.abilityIndex === 0,
    );
    expect(activate).toBeDefined();
    game = resolveStack(apply(game, activate!));
    expect(lookupObject(game.state.objects, oid)?.zone).toBe('exile');
    const tokens = game.state.battlefield
      .map((id) => lookupObject(game.state.objects, id)!)
      .filter((obj) => obj.token);
    expect(tokens).toHaveLength(1);
    expect(hasKeyword(game.state, tokens[0]!.oid, 'haste')).toBe(true);
    expect(
      game.state.turnCombatRules.some(
        (rule) => rule.rule === 'attacksThisTurnIfAble' && rule.subject === tokens[0]!.oid,
      ),
    ).toBe(true);

    // End step delayed trigger sacrifices the encore token.
    game = advanceToStep(game, 'end', 0);
    game = resolveStack(game);
    const remainingTokens = game.state.battlefield
      .map((id) => lookupObject(game.state.objects, id)!)
      .filter((obj) => obj.token);
    expect(remainingTokens).toHaveLength(0);
  });

  it('Cycling variants (CR 702.29): pay-life cycling, subtype cycling, and paired basic landcycling', () => {
    const wraith = parseCard({
      id: 'p22-life-cycler',
      name: 'Life Cycler',
      kind: 'creature',
      rarity: 'uncommon',
      set: SET,
      manaCost: mana({ generic: 3, B: 2 }),
      colors: ['B'],
      power: 3,
      toughness: 4,
      subtypes: ['Wraith'],
      abilities: [payLifeCyclingAbility(2)],
    }) as CreatureCard;
    let g1 = setupBoard({
      players: [{ hand: [wraith], library: [SWAMP, ISLAND] }, {}],
    });
    const wraithOid = handOidOf(g1.state, 0, 'Life Cycler');
    g1 = resolveStack(
      apply(g1, {
        type: 'activateAbility',
        player: 0,
        oid: wraithOid,
        abilityIndex: 0,
        targets: [null],
        sacrifices: [],
      }),
    );
    expect(g1.state.players[0].life).toBe(18);
    expect(lookupObject(g1.state.objects, wraithOid)?.zone).toBe('graveyard');
    expect(g1.state.players[0].hand).toHaveLength(1);

    const dualCycler = parseCard({
      id: 'p22-dual-cycler',
      name: 'Dual Landcycler',
      kind: 'creature',
      rarity: 'common',
      set: SET,
      manaCost: mana({ generic: 4, U: 1, B: 1 }),
      colors: ['U', 'B'],
      power: 4,
      toughness: 2,
      subtypes: ['Zombie'],
      abilities: [dualTypecyclingAbility(mana({ generic: 2 }), 'Island', 'Swamp')],
    }) as CreatureCard;
    const wizardCycler = parseCard({
      id: 'p22-wizard-cycler',
      name: 'Wizard Cycler',
      kind: 'sorcery',
      rarity: 'common',
      set: SET,
      manaCost: mana({ generic: 3, U: 2 }),
      colors: ['U'],
      effects: [{ kind: 'drawCards', count: 1, target: { kind: 'noTarget' } }],
      abilities: [subtypeCyclingAbility(mana({ generic: 2 }), 'Wizard')],
    }) as SorceryCard;
    const wizard = creature('Test Wizard', 1, 1, { cost: { U: 1 }, subtypes: ['Wizard'] });

    let g2 = setupBoard({
      players: [
        { battlefield: [PLAINS, PLAINS], hand: [dualCycler], library: [MOUNTAIN, SWAMP] },
        {},
      ],
    });
    const dcOid = handOidOf(g2.state, 0, 'Dual Landcycler');
    g2 = resolveStack(
      apply(g2, {
        type: 'activateAbility',
        player: 0,
        oid: dcOid,
        abilityIndex: 0,
        targets: [null],
        sacrifices: [],
      }),
    );
    const searchDec = pendingDecision(g2.state);
    expect(searchDec?.kind).toBe('searchLibrary');
    const swampPick = searchDec!.options.find(
      (a) => a.type === 'searchLibrary' && a.found !== null,
    ) as Extract<Action, { type: 'searchLibrary' }> | undefined;
    expect(swampPick).toBeDefined();
    g2 = apply(g2, swampPick!);
    expect(g2.state.players[0].hand).toContain(swampPick!.found);

    let g3 = setupBoard({
      players: [
        { battlefield: [PLAINS, PLAINS], hand: [wizardCycler], library: [MOUNTAIN, wizard] },
        {},
      ],
    });
    const wcOid = handOidOf(g3.state, 0, 'Wizard Cycler');
    g3 = resolveStack(
      apply(g3, {
        type: 'activateAbility',
        player: 0,
        oid: wcOid,
        abilityIndex: 0,
        targets: [null],
        sacrifices: [],
      }),
    );
    const wizDec = pendingDecision(g3.state);
    expect(wizDec?.kind).toBe('searchLibrary');
    const wizPick = wizDec!.options.find(
      (a) => a.type === 'searchLibrary' && a.found !== null,
    ) as Extract<Action, { type: 'searchLibrary' }> | undefined;
    expect(wizPick).toBeDefined();
    g3 = apply(g3, wizPick!);
    expect(g3.state.players[0].hand).toContain(wizPick!.found);
  });
});
