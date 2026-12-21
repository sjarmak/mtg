import { mana, parseCard, renderOracleText, type Card } from '@mtg/dsl';
import {
  counterCount,
  hasCardType,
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
import { FOREST, ISLAND, MOUNTAIN, PLAINS, SWAMP, creature, instant, sorcery } from './cards';
import { apply, handOidOf, oidOf, playCombat } from './helpers';

function satyrHedonist(): Card {
  return parseCard({
    id: 'bng-138-satyr-hedonist',
    name: 'Satyr Hedonist',
    rarity: 'common',
    set: { code: 'BNG', collectorNumber: 138 },
    colors: ['G'],
    kind: 'creature',
    subtypes: ['Satyr'],
    manaCost: mana({ generic: 1, G: 1 }),
    power: 2,
    toughness: 1,
    abilities: [
      {
        kind: 'activated',
        printedSourceReference: 'thisCreature',
        cost: { mana: mana({ R: 1 }), tapSelf: false, sacrificeSelf: true },
        effects: [{ kind: 'addMana', produces: ['R'], amount: 3 }],
      },
    ],
  });
}

function thunderBrute(): Card {
  return parseCard({
    id: 'bng-113-thunder-brute',
    name: 'Thunder Brute',
    rarity: 'uncommon',
    set: { code: 'BNG', collectorNumber: 113 },
    colors: ['R'],
    kind: 'creature',
    subtypes: ['Cyclops'],
    manaCost: mana({ generic: 4, R: 2 }),
    power: 5,
    toughness: 5,
    keywords: ['trample'],
    keywordAbilities: [{ kind: 'tribute', count: 3, printedReminder: true }],
    abilities: [
      {
        kind: 'triggered',
        condition: 'selfEnters',
        printedSourceReference: 'thisCreature',
        interveningIf: { kind: 'tributeNotPaid' },
        effects: [{ kind: 'grantKeywordUntilEndOfTurn', keyword: 'haste', target: { kind: 'selfCreature' } }],
      },
    ],
  });
}

function fanaticOfXenagos(): Card {
  return parseCard({
    id: 'bng-147-fanatic-of-xenagos',
    name: 'Fanatic of Xenagos',
    rarity: 'uncommon',
    set: { code: 'BNG', collectorNumber: 147 },
    colors: ['R', 'G'],
    kind: 'creature',
    subtypes: ['Centaur', 'Warrior'],
    manaCost: mana({ generic: 1, R: 1, G: 1 }),
    power: 3,
    toughness: 3,
    keywords: ['trample'],
    keywordAbilities: [{ kind: 'tribute', count: 1, printedReminder: true }],
    abilities: [
      {
        kind: 'triggered',
        condition: 'selfEnters',
        printedSourceReference: 'thisCreature',
        interveningIf: { kind: 'tributeNotPaid' },
        effects: [
          {
            kind: 'pumpUntilEndOfTurn',
            power: 1,
            toughness: 1,
            keyword: 'haste',
            target: { kind: 'selfCreature' },
          },
        ],
      },
    ],
  });
}

function ornitharch(): Card {
  return parseCard({
    id: 'bng-23-ornitharch',
    name: 'Ornitharch',
    rarity: 'uncommon',
    set: { code: 'BNG', collectorNumber: 23 },
    colors: ['W'],
    kind: 'creature',
    subtypes: ['Archon'],
    manaCost: mana({ generic: 3, W: 2 }),
    power: 3,
    toughness: 3,
    keywords: ['flying'],
    keywordAbilities: [{ kind: 'tribute', count: 2, printedReminder: true }],
    abilities: [
      {
        kind: 'triggered',
        condition: 'selfEnters',
        printedSourceReference: 'thisCreature',
        interveningIf: { kind: 'tributeNotPaid' },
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
      },
    ],
  });
}

function xenagosGodOfRevels(): Card {
  return parseCard({
    id: 'bng-156-xenagos-god-of-revels',
    name: 'Xenagos, God of Revels',
    rarity: 'mythic',
    set: { code: 'BNG', collectorNumber: 156 },
    colors: ['R', 'G'],
    kind: 'creature',
    enchantment: true,
    supertypes: ['legendary'],
    subtypes: ['God'],
    manaCost: mana({ generic: 3, R: 1, G: 1 }),
    power: 6,
    toughness: 5,
    keywordAbilities: [{ kind: 'indestructible' }],
    abilities: [
      {
        kind: 'static',
        scope: 'self',
        printedSubjectReference: 'cardNameBeforeComma',
        modification: { kind: 'notACreature' },
        enabledWhile: { kind: 'devotionLessThan', colors: ['R', 'G'], lessThan: 7 },
      },
      {
        kind: 'triggered',
        condition: 'structured',
        event: { kind: 'phase', step: 'beginCombat', controller: 'you' },
        effects: [
          {
            kind: 'pumpUntilEndOfTurn',
            power: { kind: 'targetPower' },
            toughness: { kind: 'targetPower' },
            target: { kind: 'targetCreatureYouControl', excludeSource: true },
            keyword: 'haste',
            printedKeywordFirst: true,
          },
        ],
      },
    ],
  });
}

function dimirCharm(): Card {
  return parseCard({
    id: 'gtc-154-dimir-charm',
    name: 'Dimir Charm',
    rarity: 'uncommon',
    set: { code: 'GTC', collectorNumber: 154 },
    colors: ['U', 'B'],
    kind: 'instant',
    manaCost: mana({ U: 1, B: 1 }),
    modes: [
      { effects: [{ kind: 'counterSpell', spellFilter: { cardTypes: ['sorcery'] } }] },
      {
        effects: [
          {
            kind: 'destroyPermanent',
            target: { kind: 'targetCreature', restriction: { kind: 'maxPower', power: 2 } },
          },
        ],
      },
      {
        effects: [
          {
            kind: 'selectFromTopLibrary',
            count: 3,
            filter: {},
            destination: 'top',
            optional: false,
            reveal: false,
            rest: 'graveyard',
            target: { kind: 'targetPlayer' },
          },
        ],
      },
    ],
  });
}

function nightveilSpecter(): Card {
  return parseCard({
    id: 'gtc-222-nightveil-specter',
    name: 'Nightveil Specter',
    rarity: 'rare',
    set: { code: 'GTC', collectorNumber: 222 },
    colors: ['U', 'B'],
    kind: 'creature',
    subtypes: ['Specter'],
    manaCost: mana({ hybrid: { 'U/B': 3 } }),
    power: 2,
    toughness: 3,
    keywords: ['flying'],
    abilities: [
      {
        kind: 'triggered',
        condition: 'selfDealsCombatDamageToPlayer',
        printedSourceReference: 'thisCreature',
        effects: [
          { kind: 'exileTopLibrary', count: 1, target: { kind: 'triggeringPlayer' }, linkToSource: true },
        ],
      },
      {
        kind: 'staticPlayerRule',
        players: 'controller',
        rule: 'playLandsAndCastSpellsFromLinkedExile',
      },
    ],
  });
}

function aetherling(): Card {
  return parseCard({
    id: 'dgm-11-aetherling',
    name: 'Aetherling',
    rarity: 'rare',
    set: { code: 'DGM', collectorNumber: 11 },
    colors: ['U'],
    kind: 'creature',
    subtypes: ['Shapeshifter'],
    manaCost: mana({ generic: 4, U: 2 }),
    power: 4,
    toughness: 5,
    abilities: [
      {
        kind: 'activated',
        cost: { mana: mana({ U: 1 }), tapSelf: false, sacrificeSelf: false },
        effects: [
          {
            kind: 'exileTarget',
            target: { kind: 'selfCreature' },
            returnAtNextEndStep: { under: 'owner' },
          },
        ],
      },
      {
        kind: 'activated',
        cost: { mana: mana({ U: 1 }), tapSelf: false, sacrificeSelf: false },
        effects: [{ kind: 'cantBeBlockedThisTurn', target: { kind: 'selfCreature' } }],
      },
      {
        kind: 'activated',
        cost: { mana: mana({ generic: 1 }), tapSelf: false, sacrificeSelf: false },
        effects: [{ kind: 'pumpUntilEndOfTurn', power: 1, toughness: -1, target: { kind: 'selfCreature' } }],
      },
      {
        kind: 'activated',
        cost: { mana: mana({ generic: 1 }), tapSelf: false, sacrificeSelf: false },
        effects: [{ kind: 'pumpUntilEndOfTurn', power: -1, toughness: 1, target: { kind: 'selfCreature' } }],
      },
    ],
  });
}

function passBoth(start: ReduceResult): ReduceResult {
  let current = start;
  for (let i = 0; i < 2; i += 1) {
    const decision = pendingDecision(current.state);
    if (decision?.kind !== 'priority') break;
    current = apply(current, { type: 'passPriority', player: decision.player });
  }
  return current;
}

function advanceToStep(start: ReduceResult, targetStep: string): ReduceResult {
  let current = start;
  for (let guard = 0; guard < 40 && current.state.turn.step !== targetStep; guard += 1) {
    const decision = pendingDecision(current.state);
    if (decision === null) throw new Error(`Game ended before ${targetStep}`);
    if (decision.kind === 'priority') {
      current = apply(current, { type: 'passPriority', player: decision.player });
    } else if (decision.kind === 'declareAttackers') {
      current = apply(current, { type: 'declareAttackers', player: decision.player, attackers: [] });
    } else if (decision.kind === 'declareBlockers') {
      current = apply(current, { type: 'declareBlockers', player: decision.player, blocks: [] });
    } else {
      throw new Error(`Unexpected decision while advancing to ${targetStep}: ${decision.kind}`);
    }
  }
  return current;
}

describe('wave 14c: BNG Tribute, Xenagos, Satyr Hedonist & DGM Dimir Control', () => {
  it('Satyr Hedonist pays {R} and sacrifices itself while summoning sick to add {R}{R}{R}', () => {
    const satyr = satyrHedonist();
    expect(renderOracleText(satyr)).toBe('{R}, Sacrifice this creature: Add {R}{R}{R}.');

    const start = scenario({
      active: 0,
      step: 'precombatMain',
      battlefield: [
        { card: satyr, controller: 0, summoningSick: true },
        { card: MOUNTAIN, controller: 0 },
      ],
    });
    const satyrOid = oidOf(start.state, satyr.name);
    const manaAction = legalActions(start.state).find(
      (action): action is Extract<Action, { type: 'activateManaAbility' }> =>
        action.type === 'activateManaAbility' && action.oid === satyrOid,
    );
    expect(manaAction).toBeDefined();

    const after = apply(start, manaAction!);
    expect(lookupObject(after.state.objects, satyrOid)?.zone).toBe('graveyard');
    expect(after.state.players[0].pool.R).toBe(3);
  });

  it('Tribute N (CR 702.104): opponent paying adds counters and suppresses the ETB trigger; declining fires it', () => {
    const brute = thunderBrute();
    const fanatic = fanaticOfXenagos();
    expect(renderOracleText(brute)).toBe(
      "Trample\nTribute 3 (As this creature enters, an opponent of your choice may put three +1/+1 counters on it.)\nWhen this creature enters, if tribute wasn't paid, it gains haste until end of turn.",
    );
    expect(renderOracleText(fanatic)).toBe(
      "Trample\nTribute 1 (As this creature enters, an opponent of your choice may put a +1/+1 counter on it.)\nWhen this creature enters, if tribute wasn't paid, it gets +1/+1 and gains haste until end of turn.",
    );

    // Branch 1: Opponent PAYS Tribute 3 on Thunder Brute -> enters as 8/8, NO haste trigger.
    const startPay = scenario({
      active: 0,
      step: 'precombatMain',
      battlefield: Array.from({ length: 6 }, () => ({ card: MOUNTAIN, controller: 0 as const })),
      hands: [[brute], []],
    });
    const bruteHandOid = handOidOf(startPay.state, 0, brute.name);
    const castPay = apply(startPay, { type: 'castSpell', player: 0, oid: bruteHandOid, targets: [] });
    const resolvingPay = passBoth(castPay);
    const payDecision = pendingDecision(resolvingPay.state);
    expect(payDecision?.kind).toBe('entryOptionalCounter');
    expect(payDecision?.player).toBe(1);

    const paid = apply(resolvingPay, {
      type: 'chooseEntryOptionalCounter',
      player: 1,
      oid: bruteHandOid,
      accept: true,
    });
    expect(lookupObject(paid.state.objects, bruteHandOid)?.zone).toBe('battlefield');
    expect(counterCount(lookupObject(paid.state.objects, bruteHandOid)!.counters, 'plusOnePlusOne')).toBe(3);
    expect(powerOf(paid.state, bruteHandOid)).toBe(8);
    expect(toughnessOf(paid.state, bruteHandOid)).toBe(8);
    expect(paid.state.stack).toHaveLength(0);
    expect(hasKeyword(paid.state, bruteHandOid, 'haste')).toBe(false);

    // Branch 2: Opponent DECLINES Tribute 1 on Fanatic of Xenagos -> enters 3/3, ETB gives +1/+1 & haste!
    const startDecline = scenario({
      active: 0,
      step: 'precombatMain',
      battlefield: [
        { card: MOUNTAIN, controller: 0 },
        { card: FOREST, controller: 0 },
        { card: FOREST, controller: 0 },
      ],
      hands: [[fanatic], []],
    });
    const fanaticHandOid = handOidOf(startDecline.state, 0, fanatic.name);
    const castDecline = apply(startDecline, {
      type: 'castSpell',
      player: 0,
      oid: fanaticHandOid,
      targets: [],
    });
    const resolvingDecline = passBoth(castDecline);
    const declineDecision = pendingDecision(resolvingDecline.state);
    expect(declineDecision?.kind).toBe('entryOptionalCounter');
    expect(declineDecision?.player).toBe(1);

    const declined = apply(resolvingDecline, {
      type: 'chooseEntryOptionalCounter',
      player: 1,
      oid: fanaticHandOid,
      accept: false,
    });
    expect(declined.state.stack).toHaveLength(1);
    const resolved = passBoth(declined);
    expect(
      counterCount(lookupObject(resolved.state.objects, fanaticHandOid)!.counters, 'plusOnePlusOne'),
    ).toBe(0);
    expect(powerOf(resolved.state, fanaticHandOid)).toBe(4);
    expect(toughnessOf(resolved.state, fanaticHandOid)).toBe(4);
    expect(hasKeyword(resolved.state, fanaticHandOid, 'haste')).toBe(true);
  });

  it('Tribute intervening-if survives source departure before resolution (CR 702.104b)', () => {
    const birdMaker = ornitharch();
    const murder = instant('Murder', [{ kind: 'destroyPermanent', target: { kind: 'targetCreature' } }], {
      generic: 1,
      B: 2,
    });
    const start = scenario({
      active: 0,
      step: 'precombatMain',
      battlefield: [
        ...Array.from({ length: 5 }, () => ({ card: PLAINS, controller: 0 as const })),
        ...Array.from({ length: 3 }, () => ({ card: SWAMP, controller: 1 as const })),
      ],
      hands: [[birdMaker], [murder]],
    });
    const birdOid = handOidOf(start.state, 0, birdMaker.name);
    const murderOid = handOidOf(start.state, 1, murder.name);
    const cast = apply(start, { type: 'castSpell', player: 0, oid: birdOid, targets: [] });
    const resolving = passBoth(cast);
    const declined = apply(resolving, {
      type: 'chooseEntryOptionalCounter',
      player: 1,
      oid: birdOid,
      accept: false,
    });
    expect(declined.state.stack).toHaveLength(1);

    const p0Pass = apply(declined, { type: 'passPriority', player: 0 });
    const killed = apply(p0Pass, {
      type: 'castSpell',
      player: 1,
      oid: murderOid,
      targets: [{ kind: 'permanent', oid: birdOid }],
    });
    const afterMurder = passBoth(killed);
    expect(lookupObject(afterMurder.state.objects, birdOid)?.zone).toBe('graveyard');

    const afterTrigger = passBoth(afterMurder);
    const birds = afterTrigger.state.battlefield.filter(
      (oid) => lookupObject(afterTrigger.state.objects, oid)?.card.name === 'Bird',
    );
    expect(birds).toHaveLength(2);
  });

  it('Xenagos, God of Revels checks red+green devotion and doubles another creature power with haste at combat', () => {
    const xenagos = xenagosGodOfRevels();
    expect(renderOracleText(xenagos)).toBe(
      "Indestructible\nAs long as your devotion to red and green is less than seven, Xenagos isn't a creature.\nAt the beginning of combat on your turn, another target creature you control gains haste and gets +X/+X until end of turn, where X is that creature's power.",
    );

    const grizzly = creature('Alpine Grizzly', 4, 2, { cost: { generic: 2, G: 1 } });
    const boar = creature('Rubblebelt Raiders', 3, 3, { cost: { R: 2, G: 2 } });

    // Low devotion: Xenagos (R+G = 2) + Alpine Grizzly (G = 1) = 3 < 7 -> NOT a creature
    const lowDev = scenario({
      active: 0,
      step: 'precombatMain',
      battlefield: [
        { card: xenagos, controller: 0 },
        { card: grizzly, controller: 0, summoningSick: true },
      ],
    });
    const xenOidLow = oidOf(lowDev.state, xenagos.name);
    expect(hasCardType(lowDev.state, xenOidLow, 'creature')).toBe(false);

    // High devotion: Xenagos (2) + Alpine Grizzly (1) + Rubblebelt Raiders (4) = 7 -> IS a creature
    const highDev = scenario({
      active: 0,
      step: 'precombatMain',
      battlefield: [
        { card: xenagos, controller: 0 },
        { card: grizzly, controller: 0, summoningSick: true },
        { card: boar, controller: 0 },
      ],
    });
    const xenOidHigh = oidOf(highDev.state, xenagos.name);
    const grizzlyOid = oidOf(highDev.state, grizzly.name);
    expect(hasCardType(highDev.state, xenOidHigh, 'creature')).toBe(true);

    // Advance to beginCombat: Xenagos triggers, must target ANOTHER creature (never itself!)
    const atCombat = passBoth(highDev);
    const triggerDecision = pendingDecision(atCombat.state);
    expect(triggerDecision?.kind).toBe('triggerTargets');
    const targetOids = triggerDecision!.options.flatMap((opt) =>
      opt.type === 'chooseTriggerTargets' && opt.targets[0]?.kind === 'permanent' ? [opt.targets[0].oid] : [],
    );
    expect(targetOids).not.toContain(xenOidHigh);
    expect(targetOids).toContain(grizzlyOid);

    const chooseAction = triggerDecision!.options.find(
      (opt) =>
        opt.type === 'chooseTriggerTargets' &&
        opt.targets[0]?.kind === 'permanent' &&
        opt.targets[0].oid === grizzlyOid,
    );
    expect(chooseAction).toBeDefined();
    const chosen = apply(atCombat, chooseAction!);
    const resolved = passBoth(chosen);
    // 4/2 Alpine Grizzly gets +4/+4 and haste -> 8/6 with haste!
    expect(powerOf(resolved.state, grizzlyOid)).toBe(8);
    expect(toughnessOf(resolved.state, grizzlyOid)).toBe(6);
    expect(hasKeyword(resolved.state, grizzlyOid, 'haste')).toBe(true);
  });

  it("Dimir Charm mode 3 looks at top 3 of target player's library, puts one back, mills the rest", () => {
    const charm = dimirCharm();
    expect(renderOracleText(charm)).toBe(
      "Choose one —\n• Counter target sorcery spell.\n• Destroy target creature with power 2 or less.\n• Look at the top three cards of target player's library. Put one back and the rest into that player's graveyard.",
    );

    const bear1 = creature('Grizzly Bears', 2, 2, { cost: { generic: 1, G: 1 } });
    const bear2 = creature('Runeclaw Bear', 2, 2, { cost: { generic: 1, G: 1 } });
    const bear3 = creature('Balduvian Bears', 2, 2, { cost: { generic: 1, G: 1 } });
    const bear4 = creature('Forest Bear', 2, 2, { cost: { generic: 1, G: 1 } });

    const start = scenario({
      active: 0,
      step: 'precombatMain',
      battlefield: [
        { card: ISLAND, controller: 0 },
        { card: SWAMP, controller: 0 },
      ],
      hands: [[charm], []],
      libraries: [[], [bear1, bear2, bear3, bear4]],
    });
    const charmOid = handOidOf(start.state, 0, charm.name);
    const [top0, top1, top2, top3] = start.state.players[1].library;

    const cast = apply(start, {
      type: 'castSpell',
      player: 0,
      oid: charmOid,
      mode: 2,
      targets: [{ kind: 'player', player: 1 }],
    });
    const resolving = passBoth(cast);
    const selectDecision = pendingDecision(resolving.state);
    expect(selectDecision?.kind).toBe('topLibrarySelect');
    expect(selectDecision?.player).toBe(0);
    if (selectDecision?.kind === 'topLibrarySelect') {
      expect(selectDecision.cards).toEqual([top0, top1, top2]);
    }

    // Put top1 back on top of opponent's library, mill top0 and top2 into opponent's graveyard
    const selected = apply(resolving, {
      type: 'selectFromTopLibrary',
      player: 0,
      chosen: top1!,
      rest: [top0!, top2!],
    });
    expect(selected.state.players[1].library).toEqual([top1, top3]);
    expect(selected.state.players[1].graveyard).toEqual([top0, top2]);

    // Mode 1: Counter target sorcery spell
    const divination = sorcery(
      'Divination',
      [{ kind: 'drawCards', count: 2, target: { kind: 'noTarget' } }],
      {
        generic: 2,
        U: 1,
      },
    );
    const counterStart = scenario({
      active: 1,
      step: 'precombatMain',
      battlefield: [
        { card: ISLAND, controller: 0 },
        { card: SWAMP, controller: 0 },
        { card: ISLAND, controller: 1 },
        { card: ISLAND, controller: 1 },
        { card: ISLAND, controller: 1 },
      ],
      hands: [[charm], [divination]],
    });
    const sorcOid = handOidOf(counterStart.state, 1, divination.name);
    const charm2Oid = handOidOf(counterStart.state, 0, charm.name);
    const oppCast = apply(counterStart, { type: 'castSpell', player: 1, oid: sorcOid, targets: [null] });
    const p1Pass = apply(oppCast, { type: 'passPriority', player: 1 });
    const countered = apply(p1Pass, {
      type: 'castSpell',
      player: 0,
      oid: charm2Oid,
      mode: 0,
      targets: [{ kind: 'spell', oid: sorcOid }],
    });
    const afterCounter = passBoth(countered);
    expect(lookupObject(afterCounter.state.objects, sorcOid)?.zone).toBe('graveyard');
  });

  it('Nightveil Specter exiles top card on combat damage, allows playing exiled land/spell under controller, and respects CR 607.2a when it leaves', () => {
    const specter = nightveilSpecter();
    expect(renderOracleText(specter)).toBe(
      'Flying\nWhenever this creature deals combat damage to a player, that player exiles the top card of their library.\nYou may play lands and cast spells from among cards exiled with this creature.',
    );

    const oppSpell = creature('Goblin Piker', 2, 1, { cost: { generic: 1, R: 1 } });
    const start = scenario({
      active: 0,
      step: 'precombatMain',
      battlefield: [
        { card: specter, controller: 0 },
        { card: MOUNTAIN, controller: 0 },
        { card: ISLAND, controller: 0 },
      ],
      libraries: [[], [FOREST, oppSpell]],
    });
    const specterOid = oidOf(start.state, specter.name);
    const exiledLandOid = start.state.players[1].library[0]!;

    // Combat damage triggers Specter -> opponent exiles Forest linked to Specter
    const atAttackers = advanceToStep(start, 'declareAttackers');
    const afterCombat = playCombat(atAttackers, { attackers: [specterOid], blocks: [] });
    const afterTrigger = passBoth(afterCombat);
    expect(lookupObject(afterTrigger.state.objects, exiledLandOid)?.zone).toBe('exile');
    expect(lookupObject(afterTrigger.state.objects, specterOid)?.linkedExile).toHaveLength(1);

    // Advance to postcombatMain and play the opponent's exiled Forest under Player 0's control!
    const main2 = advanceToStep(afterTrigger, 'postcombatMain');
    const playLandAction = legalActions(main2.state).find(
      (action) => action.type === 'playLand' && action.oid === exiledLandOid,
    );
    expect(playLandAction).toBeDefined();
    const played = apply(main2, playLandAction!);
    expect(lookupObject(played.state.objects, exiledLandOid)?.zone).toBe('battlefield');
    expect(lookupObject(played.state.objects, exiledLandOid)?.controller).toBe(0);
    expect(lookupObject(played.state.objects, exiledLandOid)?.owner).toBe(1);

    // Second test: exile a creature spell, verify castable while Specter lives, NOT castable after Specter dies!
    const killSpecter = instant(
      'Murder',
      [{ kind: 'destroyPermanent', target: { kind: 'targetCreature' } }],
      { generic: 1, B: 2 },
    );
    const start2 = scenario({
      active: 0,
      step: 'precombatMain',
      battlefield: [
        { card: specter, controller: 0 },
        { card: MOUNTAIN, controller: 0 },
        { card: ISLAND, controller: 0 },
        { card: SWAMP, controller: 1 },
        { card: SWAMP, controller: 1 },
        { card: SWAMP, controller: 1 },
      ],
      hands: [[], [killSpecter]],
      libraries: [[], [oppSpell]],
    });
    const specter2Oid = oidOf(start2.state, specter.name);
    const exiledSpellOid = start2.state.players[1].library[0]!;
    const killOid = handOidOf(start2.state, 1, killSpecter.name);
    const atAttackers2 = advanceToStep(start2, 'declareAttackers');
    const afterCombat2 = passBoth(playCombat(atAttackers2, { attackers: [specter2Oid], blocks: [] }));
    const main2b = advanceToStep(afterCombat2, 'postcombatMain');

    const canCastAlive = legalActions(main2b.state).some(
      (action) => action.type === 'castSpell' && action.oid === exiledSpellOid,
    );
    expect(canCastAlive).toBe(true);

    // Cast opponent's exiled creature spell -> enters under Player 0's control!
    const castExiled = apply(main2b, {
      type: 'castSpell',
      player: 0,
      oid: exiledSpellOid,
      targets: [],
    });
    const resolvedExiled = passBoth(castExiled);
    expect(lookupObject(resolvedExiled.state.objects, exiledSpellOid)?.zone).toBe('battlefield');
    expect(lookupObject(resolvedExiled.state.objects, exiledSpellOid)?.controller).toBe(0);
    expect(lookupObject(resolvedExiled.state.objects, exiledSpellOid)?.owner).toBe(1);

    // CR 607.2a: if opponent destroys Specter BEFORE casting, spell is NO LONGER castable!
    const p0Pass = apply(main2b, { type: 'passPriority', player: 0 });
    const murdered = passBoth(
      apply(p0Pass, {
        type: 'castSpell',
        player: 1,
        oid: killOid,
        targets: [{ kind: 'permanent', oid: specter2Oid }],
      }),
    );
    expect(lookupObject(murdered.state.objects, specter2Oid)?.zone).toBe('graveyard');
    const canCastDead = legalActions(murdered.state).some(
      (action) => action.type === 'castSpell' && action.oid === exiledSpellOid,
    );
    expect(canCastDead).toBe(false);
  });

  it('Aetherling blinks until next end step, becomes unblockable, shifts P/T, and dies to 0 toughness SBA', () => {
    const ling = aetherling();
    expect(renderOracleText(ling)).toBe(
      "{U}: Exile this creature. Return it to the battlefield under its owner's control at the beginning of the next end step.\n{U}: This creature can't be blocked this turn.\n{1}: This creature gets +1/-1 until end of turn.\n{1}: This creature gets -1/+1 until end of turn.",
    );

    const blocker = creature('Hill Giant', 3, 3, { cost: { generic: 3, R: 1 } });
    const start = scenario({
      active: 0,
      step: 'precombatMain',
      battlefield: [
        { card: ling, controller: 0 },
        ...Array.from({ length: 6 }, () => ({ card: ISLAND, controller: 0 as const })),
        { card: blocker, controller: 1 },
      ],
    });
    const lingOid = oidOf(start.state, ling.name);

    // Activate +1/-1 (ability 2) -> 5/4
    const pumpUp = passBoth(
      apply(start, {
        type: 'activateAbility',
        player: 0,
        oid: lingOid,
        abilityIndex: 2,
        targets: [null],
        sacrifices: [],
      }),
    );
    expect(powerOf(pumpUp.state, lingOid)).toBe(5);
    expect(toughnessOf(pumpUp.state, lingOid)).toBe(4);

    // Activate unblockable (ability 1) -> opponent cannot block in combat
    const unblockable = passBoth(
      apply(pumpUp, {
        type: 'activateAbility',
        player: 0,
        oid: lingOid,
        abilityIndex: 1,
        targets: [null],
        sacrifices: [],
      }),
    );
    const atAttackersLing = advanceToStep(unblockable, 'declareAttackers');
    const combat = playCombat(atAttackersLing, { attackers: [lingOid], blocks: [] });
    expect(combat.state.players[1].life).toBe(15);

    // Activate self-blink (ability 0) in postcombatMain -> exiled, returns untapped at next end step!
    const main2 = advanceToStep(combat, 'postcombatMain');
    const blinked = passBoth(
      apply(main2, {
        type: 'activateAbility',
        player: 0,
        oid: lingOid,
        abilityIndex: 0,
        targets: [null],
        sacrifices: [],
      }),
    );
    expect(lookupObject(blinked.state.objects, lingOid)?.zone).toBe('exile');

    // Advance to endStep and resolve delayed return trigger
    const atEnd = advanceToStep(blinked, 'endStep');
    const returned = passBoth(atEnd);
    const lingAfter = lookupObject(returned.state.objects, lingOid);
    expect(lingAfter?.zone).toBe('battlefield');
    expect(lingAfter?.controller).toBe(0);
    expect(lingAfter?.tapped).toBe(false);
    expect(powerOf(returned.state, lingOid)).toBe(4);
    expect(toughnessOf(returned.state, lingOid)).toBe(5);

    // Activating +1/-1 five times lowers toughness to 0 -> SBA puts Aetherling into graveyard
    let sbaResult = scenario({
      active: 0,
      step: 'precombatMain',
      battlefield: [
        { card: ling, controller: 0 },
        ...Array.from({ length: 5 }, () => ({ card: ISLAND, controller: 0 as const })),
      ],
    });
    const lingSbaOid = oidOf(sbaResult.state, ling.name);
    for (let i = 0; i < 5; i += 1) {
      sbaResult = passBoth(
        apply(sbaResult, {
          type: 'activateAbility',
          player: 0,
          oid: lingSbaOid,
          abilityIndex: 2,
          targets: [null],
          sacrifices: [],
        }),
      );
    }
    expect(lookupObject(sbaResult.state.objects, lingSbaOid)?.zone).toBe('graveyard');
  });
});
