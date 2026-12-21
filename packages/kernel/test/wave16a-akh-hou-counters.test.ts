import { mana, parseCard, type Card } from '@mtg/dsl';
import {
  counterCount,
  legalActions,
  lookupObject,
  pendingDecision,
  powerOf,
  scenario,
  toughnessOf,
  type ManaColor,
  type ObjectId,
  type ReduceResult,
} from '@mtg/kernel';
import { describe, expect, it } from 'vitest';
import { FOREST, MOUNTAIN, SWAMP, creature, instant } from './cards';
import { apply, handOidOf, oidOf } from './helpers';

function passBoth(start: ReduceResult): ReduceResult {
  let current = start;
  while (current.state.turn.priority !== null && current.state.result === null) {
    const firstPlayer = current.state.turn.priority;
    current = apply(current, { type: 'passPriority', player: firstPlayer });
    if (current.state.turn.priority === null || current.state.result !== null) break;
    const secondPlayer = current.state.turn.priority;
    if (secondPlayer === firstPlayer) break;
    const next = apply(current, { type: 'passPriority', player: secondPlayer });
    if (
      next.state.turn.step !== current.state.turn.step ||
      next.state.stack.length < current.state.stack.length
    ) {
      current = next;
      break;
    }
    current = next;
  }
  return current;
}

function resolveAll(start: ReduceResult): ReduceResult {
  let current = start;
  let guard = 0;
  while (
    (current.state.stack.length > 0 || current.state.turn.awaiting !== null) &&
    current.state.result === null &&
    guard++ < 40
  ) {
    const awaiting = current.state.turn.awaiting;
    if (awaiting === 'optionalTrigger') {
      const dec = pendingDecision(current.state)!;
      current = apply(
        current,
        dec.options.find((o) => o.type === 'answerOptionalTrigger' && o.accept)!,
      );
      continue;
    }
    if (awaiting === 'may') {
      const dec = pendingDecision(current.state)!;
      current = apply(
        current,
        dec.options.find((o) => o.type === 'answerMay' && o.accept)!,
      );
      continue;
    }
    if (awaiting !== null) break;
    const player = current.state.turn.priority;
    if (player === null) break;
    current = apply(current, { type: 'passPriority', player });
  }
  return current;
}

function advanceToNextTurnAwaiting(
  start: ReduceResult,
  targetPlayer: 0 | 1,
  targetAwaiting: 'priority' | 'declareAttackers',
): ReduceResult {
  let current = start;
  const startTurn = start.state.turn.number;
  let guard = 0;
  while (guard++ < 120 && current.state.result === null) {
    const dec = pendingDecision(current.state);
    if (
      current.state.turn.number > startTurn &&
      current.state.turn.active === targetPlayer &&
      dec?.kind === targetAwaiting &&
      (targetAwaiting !== 'priority' || current.state.turn.step === 'precombatMain')
    ) {
      return current;
    }
    if (dec === null) break;
    if (dec.kind === 'priority') {
      current = apply(current, { type: 'passPriority', player: dec.player });
    } else if (dec.kind === 'declareAttackers') {
      current = apply(current, { type: 'declareAttackers', player: dec.player, attackers: [] });
    } else if (dec.kind === 'declareBlockers') {
      current = apply(current, { type: 'declareBlockers', player: dec.player, blocks: [] });
    } else if (dec.kind === 'discard') {
      current = apply(current, dec.options[0]!);
    } else {
      current = apply(current, dec.options[0]!);
    }
  }
  throw new Error(`failed to reach turn ${targetAwaiting} for player ${String(targetPlayer)}`);
}

function tapLand(start: ReduceResult, player: 0 | 1, landName: string, color: ManaColor): ReduceResult {
  const landOid = start.state.battlefield.find((oid) => {
    const obj = lookupObject(start.state.objects, oid);
    return obj !== undefined && obj.controller === player && obj.card.name === landName && !obj.tapped;
  });
  if (landOid === undefined) throw new Error(`no untapped ${landName} for player ${String(player)}`);
  return apply(start, { type: 'activateManaAbility', player, oid: landOid, color });
}

function chooseSingleTarget(start: ReduceResult, targetOid: ObjectId): ReduceResult {
  const dec = pendingDecision(start.state);
  if (dec?.kind !== 'triggerTargets') throw new Error(`expected triggerTargets, got ${dec?.kind}`);
  const opt = dec.options.find(
    (o) =>
      o.type === 'chooseTriggerTargets' &&
      o.targets[0]?.kind === 'permanent' &&
      o.targets[0].oid === targetOid,
  );
  if (opt === undefined) throw new Error(`no triggerTargets option for ${targetOid}`);
  return apply(start, opt);
}

function obeliskSpider(): Card {
  return parseCard({
    id: 'hou-141-obelisk-spider',
    name: 'Obelisk Spider',
    rarity: 'uncommon',
    set: { code: 'HOU', collectorNumber: 141 },
    colors: ['B', 'G'],
    kind: 'creature',
    subtypes: ['Spider'],
    manaCost: mana({ generic: 1, B: 1, G: 1 }),
    power: 1,
    toughness: 4,
    keywords: ['reach'],
    abilities: [
      {
        kind: 'triggered',
        condition: 'selfDealsCombatDamageToCreature',
        effects: [
          {
            kind: 'putCounters',
            counter: 'minusOneMinusOne',
            count: 1,
            target: { kind: 'triggeringCreature' },
          },
        ],
      },
      {
        kind: 'triggered',
        condition: 'structured',
        event: {
          kind: 'countersPlaced',
          placer: 'you',
          counter: 'minusOneMinusOne',
          subject: { filter: { cardTypes: ['creature'] } },
        },
        effects: [
          { kind: 'loseLife', amount: 1, players: 'eachOpponent', target: { kind: 'noTarget' } },
          { kind: 'gainLife', amount: 1, target: { kind: 'noTarget' } },
        ],
      },
    ],
  });
}

function hapatraVizierOfPoisons(): Card {
  return parseCard({
    id: 'akh-199-hapatra',
    name: 'Hapatra, Vizier of Poisons',
    rarity: 'rare',
    set: { code: 'AKH', collectorNumber: 199 },
    colors: ['B', 'G'],
    supertypes: ['legendary'],
    kind: 'creature',
    subtypes: ['Human', 'Cleric'],
    manaCost: mana({ B: 1, G: 1 }),
    power: 2,
    toughness: 2,
    abilities: [
      {
        kind: 'triggered',
        condition: 'selfDealsCombatDamageToPlayer',
        printedSourceReference: 'cardNameBeforeComma',
        optional: true,
        effects: [
          {
            kind: 'putCounters',
            counter: 'minusOneMinusOne',
            count: 1,
            target: { kind: 'targetCreature' },
          },
        ],
      },
      {
        kind: 'triggered',
        condition: 'structured',
        event: {
          kind: 'countersPlaced',
          placer: 'you',
          counter: 'minusOneMinusOne',
          subject: { filter: { cardTypes: ['creature'] } },
        },
        effects: [
          {
            kind: 'createToken',
            count: 1,
            token: {
              name: 'Snake',
              power: 1,
              toughness: 1,
              colors: ['G'],
              subtypes: ['Snake'],
              keywords: ['deathtouch'],
            },
          },
        ],
      },
    ],
  });
}

function nestOfScarabs(): Card {
  return parseCard({
    id: 'akh-101-nest-of-scarabs',
    name: 'Nest of Scarabs',
    rarity: 'uncommon',
    set: { code: 'AKH', collectorNumber: 101 },
    colors: ['B'],
    kind: 'enchantment',
    manaCost: mana({ generic: 2, B: 1 }),
    abilities: [
      {
        kind: 'triggered',
        condition: 'structured',
        event: {
          kind: 'countersPlaced',
          placer: 'you',
          counter: 'minusOneMinusOne',
          subject: { filter: { cardTypes: ['creature'] } },
        },
        effects: [
          {
            kind: 'createToken',
            count: { kind: 'triggeringCounterCount' },
            token: {
              name: 'Insect',
              power: 1,
              toughness: 1,
              colors: ['B'],
              subtypes: ['Insect'],
              keywords: [],
            },
          },
        ],
      },
    ],
  });
}

function ammitEternal(): Card {
  return parseCard({
    id: 'hou-57-ammit-eternal',
    name: 'Ammit Eternal',
    rarity: 'rare',
    set: { code: 'HOU', collectorNumber: 57 },
    colors: ['B'],
    kind: 'creature',
    subtypes: ['Zombie', 'Crocodile', 'Demon'],
    manaCost: mana({ generic: 2, B: 1 }),
    power: 5,
    toughness: 5,
    keywordAbilities: [{ kind: 'afflict', count: 3, printedReminder: true }],
    abilities: [
      {
        kind: 'triggered',
        condition: 'structured',
        event: { kind: 'casts', subject: { controller: 'opponent', filter: {} } },
        effects: [
          { kind: 'putCounters', counter: 'minusOneMinusOne', count: 1, target: { kind: 'selfCreature' } },
        ],
      },
      {
        kind: 'triggered',
        condition: 'selfDealsCombatDamageToPlayer',
        effects: [
          {
            kind: 'removeAllCounters',
            counter: 'minusOneMinusOne',
            target: { kind: 'selfCreature' },
            printedPronoun: 'it',
          },
        ],
      },
    ],
  });
}

function channelerInitiate(): Card {
  return parseCard({
    id: 'akh-160-channeler-initiate',
    name: 'Channeler Initiate',
    rarity: 'rare',
    set: { code: 'AKH', collectorNumber: 160 },
    colors: ['G'],
    kind: 'creature',
    subtypes: ['Human', 'Druid'],
    manaCost: mana({ generic: 1, G: 1 }),
    power: 3,
    toughness: 4,
    abilities: [
      {
        kind: 'triggered',
        condition: 'selfEnters',
        effects: [
          {
            kind: 'putCounters',
            counter: 'minusOneMinusOne',
            count: 3,
            target: { kind: 'targetCreatureYouControl' },
          },
        ],
      },
      {
        kind: 'activated',
        cost: {
          mana: mana(),
          tapSelf: true,
          sacrificeSelf: false,
          removeCounter: { counter: 'minusOneMinusOne', count: 1 },
        },
        effects: [{ kind: 'addMana', produces: ['W', 'U', 'B', 'R', 'G'], amount: 1 }],
      },
    ],
  });
}

function exemplarOfStrength(): Card {
  return parseCard({
    id: 'akh-165-exemplar-of-strength',
    name: 'Exemplar of Strength',
    rarity: 'uncommon',
    set: { code: 'AKH', collectorNumber: 165 },
    colors: ['G'],
    kind: 'creature',
    subtypes: ['Human', 'Warrior'],
    manaCost: mana({ generic: 1, G: 1 }),
    power: 4,
    toughness: 4,
    abilities: [
      {
        kind: 'triggered',
        condition: 'selfEnters',
        effects: [
          {
            kind: 'putCounters',
            counter: 'minusOneMinusOne',
            count: 3,
            target: { kind: 'targetCreatureYouControl' },
          },
        ],
      },
      {
        kind: 'triggered',
        condition: 'selfAttacks',
        effects: [
          {
            kind: 'removeCounters',
            counter: 'minusOneMinusOne',
            count: 1,
            target: { kind: 'selfCreature' },
            printedPronoun: 'it',
          },
          {
            kind: 'gainLife',
            amount: 1,
            target: { kind: 'noTarget' },
            onlyIfCounterRemovedThisResolution: true,
          },
        ],
      },
    ],
  });
}

function banewhipPunisher(): Card {
  return parseCard({
    id: 'hou-59-banewhip-punisher',
    name: 'Banewhip Punisher',
    rarity: 'uncommon',
    set: { code: 'HOU', collectorNumber: 59 },
    colors: ['B'],
    kind: 'creature',
    subtypes: ['Human', 'Warrior'],
    manaCost: mana({ generic: 2, B: 1 }),
    power: 2,
    toughness: 2,
    abilities: [
      {
        kind: 'triggered',
        condition: 'selfEnters',
        optional: true,
        effects: [
          { kind: 'putCounters', counter: 'minusOneMinusOne', count: 1, target: { kind: 'targetCreature' } },
        ],
      },
      {
        kind: 'activated',
        cost: { mana: mana({ B: 1 }), tapSelf: false, sacrificeSelf: true },
        effects: [
          {
            kind: 'destroyPermanent',
            target: {
              kind: 'targetCreature',
              restriction: { kind: 'withCounter', counter: 'minusOneMinusOne', printedThatHas: true },
            },
          },
        ],
      },
    ],
  });
}

function splendidAgony(): Card {
  return parseCard({
    id: 'akh-109-splendid-agony',
    name: 'Splendid Agony',
    rarity: 'common',
    set: { code: 'AKH', collectorNumber: 109 },
    colors: ['B'],
    kind: 'instant',
    manaCost: mana({ generic: 2, B: 1 }),
    effects: [
      {
        kind: 'putCounters',
        counter: 'minusOneMinusOne',
        count: 2,
        target: { kind: 'targetCreature', minimum: 1, count: 2 },
        division: { kind: 'asYouChoose' },
      },
    ],
  });
}

function quarryHauler(): Card {
  return parseCard({
    id: 'akh-181-quarry-hauler',
    name: 'Quarry Hauler',
    rarity: 'common',
    set: { code: 'AKH', collectorNumber: 181 },
    colors: ['G'],
    kind: 'creature',
    subtypes: ['Camel'],
    manaCost: mana({ generic: 3, G: 1 }),
    power: 4,
    toughness: 3,
    abilities: [
      {
        kind: 'triggered',
        condition: 'selfEnters',
        effects: [{ kind: 'adjustEachCounterKind', target: { kind: 'targetPermanent' } }],
      },
    ],
  });
}

describe('Wave 16A AKH/HOU -1/-1 counters and Afflict semantics', () => {
  it('Ammit Eternal triggers Afflict 3 once even with multiple blockers, adds -1/-1 on opponent spell, and clears on combat damage to player', () => {
    const ammit = ammitEternal();
    const bearA = creature('Bear A', 1, 2, { cost: { G: 1 } });
    const bearB = creature('Bear B', 1, 2, { cost: { G: 1 } });
    const shock = instant('Shock', [{ kind: 'dealDamage', amount: 2, target: { kind: 'anyTarget' } }], {
      R: 1,
    });

    // 1. Multi-blocker Afflict 3: blocked by TWO 1/2 bears -> Afflict triggers ONCE (3 life lost, not 6)
    const combatStart = scenario({
      active: 0,
      step: 'declareAttackers',
      battlefield: [
        { card: ammit, controller: 0 },
        { card: bearA, controller: 1 },
        { card: bearB, controller: 1 },
      ],
    });
    const ammitOid = oidOf(combatStart.state, 'Ammit Eternal');
    const bearAOid = oidOf(combatStart.state, 'Bear A');
    const bearBOid = oidOf(combatStart.state, 'Bear B');

    const attacked = passBoth(
      apply(combatStart, {
        type: 'declareAttackers',
        player: 0,
        attackers: [{ oid: ammitOid, defender: 1 }],
      }),
    );
    const blocked = apply(attacked, {
      type: 'declareBlockers',
      player: 1,
      blocks: [
        { blocker: bearAOid, attacker: ammitOid },
        { blocker: bearBOid, attacker: ammitOid },
      ],
    });
    let afterOrder = blocked;
    if (pendingDecision(afterOrder.state)?.kind === 'orderBlockers') {
      afterOrder = apply(afterOrder, pendingDecision(afterOrder.state)!.options[0]!);
    }
    const afterAfflict = resolveAll(afterOrder);
    expect(afterAfflict.state.players[1].life).toBe(17);

    // 2. Unblocked Ammit Eternal does NOT trigger Afflict
    const unblockedStart = scenario({
      active: 0,
      step: 'declareAttackers',
      battlefield: [{ card: ammit, controller: 0 }],
    });
    const amU = oidOf(unblockedStart.state, 'Ammit Eternal');
    const atkU = passBoth(
      apply(unblockedStart, { type: 'declareAttackers', player: 0, attackers: [{ oid: amU, defender: 1 }] }),
    );
    const blkU =
      pendingDecision(atkU.state)?.kind === 'declareBlockers'
        ? apply(atkU, { type: 'declareBlockers', player: 1, blocks: [] })
        : atkU;
    const afterUnblocked = resolveAll(passBoth(blkU));
    expect(afterUnblocked.state.players[1].life).toBe(15); // 20 - 5 combat damage only (no Afflict 3!)

    // 3. Opponent casts spell -> Ammit gets -1/-1 counter (4/4), then Ammit connects -> removes all -1/-1 counters (5/5)
    const spellStart = scenario({
      active: 1,
      step: 'precombatMain',
      battlefield: [
        { card: ammit, controller: 0 },
        { card: MOUNTAIN, controller: 1 },
      ],
      hands: [[], [shock]],
    });
    const ammit2 = oidOf(spellStart.state, 'Ammit Eternal');
    const shockOid = handOidOf(spellStart.state, 1, 'Shock');
    const tappedM = tapLand(spellStart, 1, 'Mountain', 'R');
    const afterSpell = resolveAll(
      apply(tappedM, {
        type: 'castSpell',
        player: 1,
        oid: shockOid,
        targets: [{ kind: 'player', player: 0 }],
      }),
    );
    expect(counterCount(lookupObject(afterSpell.state.objects, ammit2)!.counters, 'minusOneMinusOne')).toBe(
      1,
    );
    expect(powerOf(afterSpell.state, ammit2)).toBe(4);

    // Pass to P0's turn & combat, hit P1 unblocked (deals 4 damage -> removes all -1/-1 counters -> back to 5/5!)
    const p0Turn = advanceToNextTurnAwaiting(afterSpell, 0, 'declareAttackers');
    const atk3 = passBoth(
      apply(p0Turn, { type: 'declareAttackers', player: 0, attackers: [{ oid: ammit2, defender: 1 }] }),
    );
    const noBlk =
      pendingDecision(atk3.state)?.kind === 'declareBlockers'
        ? apply(atk3, { type: 'declareBlockers', player: 1, blocks: [] })
        : atk3;
    const afterHit = resolveAll(passBoth(noBlk));
    expect(counterCount(lookupObject(afterHit.state.objects, ammit2)!.counters, 'minusOneMinusOne')).toBe(0);
    expect(powerOf(afterHit.state, ammit2)).toBe(5);
  });

  it('Exemplar of Strength removes a -1/-1 counter on attack and only gains 1 life if a counter was removed', () => {
    const exemplar = exemplarOfStrength();

    // Cast Exemplar and put 3 -1/-1 counters on itself -> 1/1; then attack next turn -> 2/2 and +1 life!
    const withCountersStart = scenario({
      active: 0,
      step: 'precombatMain',
      life: [15, 20],
      battlefield: [
        { card: FOREST, controller: 0 },
        { card: FOREST, controller: 0 },
      ],
      hands: [[exemplar], []],
    });
    let cur = tapLand(tapLand(withCountersStart, 0, 'Forest', 'G'), 0, 'Forest', 'G');
    const exHand = handOidOf(cur.state, 0, 'Exemplar of Strength');
    cur = resolveAll(apply(cur, { type: 'castSpell', player: 0, oid: exHand, targets: [] }));
    const exOid = oidOf(cur.state, 'Exemplar of Strength');
    cur = resolveAll(chooseSingleTarget(cur, exOid));
    expect(counterCount(lookupObject(cur.state.objects, exOid)!.counters, 'minusOneMinusOne')).toBe(3);

    // Advance to P0's next combat declareAttackers
    cur = advanceToNextTurnAwaiting(cur, 0, 'declareAttackers');
    const atkWith = resolveAll(
      apply(cur, { type: 'declareAttackers', player: 0, attackers: [{ oid: exOid, defender: 1 }] }),
    );
    expect(counterCount(lookupObject(atkWith.state.objects, exOid)!.counters, 'minusOneMinusOne')).toBe(2);
    expect(atkWith.state.players[0].life).toBe(16);

    // Attack with 0 counters -> "If you do" fails, NO life gained!
    const withoutCounter = scenario({
      active: 0,
      step: 'declareAttackers',
      life: [15, 20],
      battlefield: [{ card: exemplar, controller: 0 }],
    });
    const ex2 = oidOf(withoutCounter.state, 'Exemplar of Strength');
    const atkWithout = resolveAll(
      apply(withoutCounter, { type: 'declareAttackers', player: 0, attackers: [{ oid: ex2, defender: 1 }] }),
    );
    expect(atkWithout.state.players[0].life).toBe(15);
  });

  it('Obelisk Spider puts a -1/-1 counter on blocker and drains 1 life per counter placement event', () => {
    const spider = obeliskSpider();
    const ox = creature('Yoked Ox', 0, 4, { cost: { W: 1 } });

    const start = scenario({
      active: 0,
      step: 'declareAttackers',
      life: [18, 20],
      battlefield: [
        { card: spider, controller: 0 },
        { card: ox, controller: 1 },
      ],
    });
    const spiderOid = oidOf(start.state, 'Obelisk Spider');
    const oxOid = oidOf(start.state, 'Yoked Ox');

    const atk = passBoth(
      apply(start, { type: 'declareAttackers', player: 0, attackers: [{ oid: spiderOid, defender: 1 }] }),
    );
    const blk = apply(atk, {
      type: 'declareBlockers',
      player: 1,
      blocks: [{ blocker: oxOid, attacker: spiderOid }],
    });
    const afterCombat = resolveAll(passBoth(blk));
    expect(counterCount(lookupObject(afterCombat.state.objects, oxOid)!.counters, 'minusOneMinusOne')).toBe(
      1,
    );
    expect(afterCombat.state.players[0].life).toBe(19);
    expect(afterCombat.state.players[1].life).toBe(19);
  });

  it('Hapatra creates 1/1 deathtouch Snake and Nest of Scarabs creates X 1/1 Insects matching counter count', () => {
    const hapatra = hapatraVizierOfPoisons();
    const nest = nestOfScarabs();
    const initiate = channelerInitiate();
    const targetWall = creature('Wall of Roots', 0, 5, { cost: { G: 1 } });

    // 1. Cast Channeler Initiate (places 3 -1/-1 counters on Wall of Roots in one event):
    //    Hapatra sees "one or more" -> 1 Snake token; Nest of Scarabs sees 3 -> 3 Insect tokens!
    const start = scenario({
      active: 0,
      step: 'precombatMain',
      battlefield: [
        { card: hapatra, controller: 0 },
        { card: nest, controller: 0 },
        { card: targetWall, controller: 0 },
        { card: FOREST, controller: 0 },
        { card: FOREST, controller: 0 },
      ],
      hands: [[initiate], []],
    });
    const initHand = handOidOf(start.state, 0, 'Channeler Initiate');
    const wallOid = oidOf(start.state, 'Wall of Roots');
    const tapped = tapLand(tapLand(start, 0, 'Forest', 'G'), 0, 'Forest', 'G');
    const afterCast = resolveAll(apply(tapped, { type: 'castSpell', player: 0, oid: initHand, targets: [] }));
    const afterEtb = resolveAll(chooseSingleTarget(afterCast, wallOid));

    expect(counterCount(lookupObject(afterEtb.state.objects, wallOid)!.counters, 'minusOneMinusOne')).toBe(3);
    const snakes = afterEtb.state.battlefield.filter(
      (oid) => lookupObject(afterEtb.state.objects, oid)?.card.name === 'Snake',
    );
    const insects = afterEtb.state.battlefield.filter(
      (oid) => lookupObject(afterEtb.state.objects, oid)?.card.name === 'Insect',
    );
    expect(snakes).toHaveLength(1);
    expect(insects).toHaveLength(3);

    // 2. Hapatra combat damage to player puts a -1/-1 counter on opponent's Wall and makes a Snake
    const combatStart = scenario({
      active: 0,
      step: 'declareAttackers',
      battlefield: [
        { card: hapatra, controller: 0 },
        { card: targetWall, controller: 1 },
      ],
    });
    const hapOid = oidOf(combatStart.state, 'Hapatra, Vizier of Poisons');
    const oppWall = oidOf(combatStart.state, 'Wall of Roots');
    const atk = passBoth(
      apply(combatStart, { type: 'declareAttackers', player: 0, attackers: [{ oid: hapOid, defender: 1 }] }),
    );
    const blk = apply(atk, { type: 'declareBlockers', player: 1, blocks: [] });
    let cur = passBoth(blk);
    while (
      cur.state.turn.awaiting === 'optionalTrigger' ||
      cur.state.turn.awaiting === 'triggerTargets' ||
      cur.state.turn.awaiting === 'may'
    ) {
      const dec = pendingDecision(cur.state)!;
      if (dec.kind === 'optionalTrigger') {
        cur = apply(
          cur,
          dec.options.find((o) => o.type === 'answerOptionalTrigger' && o.accept)!,
        );
      } else if (dec.kind === 'may') {
        cur = apply(
          cur,
          dec.options.find((o) => o.type === 'answerMay' && o.accept)!,
        );
      } else {
        cur = apply(
          cur,
          dec.options.find(
            (o) =>
              o.type === 'chooseTriggerTargets' &&
              o.targets[0]?.kind === 'permanent' &&
              o.targets[0].oid === oppWall,
          )!,
        );
      }
    }
    const afterHap = resolveAll(cur);
    expect(counterCount(lookupObject(afterHap.state.objects, oppWall)!.counters, 'minusOneMinusOne')).toBe(1);
    const snakesAfter = afterHap.state.battlefield.filter(
      (oid) => lookupObject(afterHap.state.objects, oid)?.card.name === 'Snake',
    );
    expect(snakesAfter).toHaveLength(1);
  });

  it('Channeler Initiate enters with 3 -1/-1 counters and activates {T}, Remove a -1/-1 counter for any color until exhausted', () => {
    const initiate = channelerInitiate();
    // Cast Channeler Initiate placing 3 counters on itself, wait 1 turn cycle so not summoning sick, then activate!
    const start = scenario({
      active: 0,
      step: 'precombatMain',
      battlefield: [
        { card: FOREST, controller: 0 },
        { card: FOREST, controller: 0 },
      ],
      hands: [[initiate], []],
    });
    let cur = tapLand(tapLand(start, 0, 'Forest', 'G'), 0, 'Forest', 'G');
    cur = resolveAll(
      apply(cur, {
        type: 'castSpell',
        player: 0,
        oid: handOidOf(cur.state, 0, 'Channeler Initiate'),
        targets: [],
      }),
    );
    const initOid = oidOf(cur.state, 'Channeler Initiate');
    cur = resolveAll(chooseSingleTarget(cur, initOid));
    expect(counterCount(lookupObject(cur.state.objects, initOid)!.counters, 'minusOneMinusOne')).toBe(3);

    // Exhaust all 3 counters across 3 turns, verify 4th attempt has no legal mana ability!
    for (let step = 0; step < 3; step += 1) {
      cur = advanceToNextTurnAwaiting(cur, 0, 'priority');
      const manaAction = legalActions(cur.state).find(
        (a) => a.type === 'activateManaAbility' && a.oid === initOid && a.color === 'B',
      );
      expect(manaAction).toBeDefined();
      cur = apply(cur, manaAction!);
      expect(cur.state.players[0].pool.B).toBe(1);
    }
    expect(counterCount(lookupObject(cur.state.objects, initOid)!.counters, 'minusOneMinusOne')).toBe(0);

    cur = advanceToNextTurnAwaiting(cur, 0, 'priority');
    const exhausted = legalActions(cur.state).find(
      (a) => a.type === 'activateManaAbility' && a.oid === initOid,
    );
    expect(exhausted).toBeUndefined();
  });

  it('Banewhip Punisher places -1/-1 counter on ETB and only destroys creatures with a -1/-1 counter on them', () => {
    const punisher = banewhipPunisher();
    const bearA = creature('Bear A', 2, 2, { cost: { G: 1 } });
    const bearB = creature('Bear B', 2, 2, { cost: { G: 1 } });

    const start = scenario({
      active: 0,
      step: 'precombatMain',
      battlefield: [
        { card: SWAMP, controller: 0 },
        { card: SWAMP, controller: 0 },
        { card: SWAMP, controller: 0 },
        { card: SWAMP, controller: 0 },
        { card: bearA, controller: 1 },
        { card: bearB, controller: 1 },
      ],
      hands: [[punisher], []],
    });
    let cur = tapLand(tapLand(tapLand(start, 0, 'Swamp', 'B'), 0, 'Swamp', 'B'), 0, 'Swamp', 'B');
    cur = resolveAll(
      apply(cur, {
        type: 'castSpell',
        player: 0,
        oid: handOidOf(cur.state, 0, 'Banewhip Punisher'),
        targets: [],
      }),
    );
    const punOid = oidOf(cur.state, 'Banewhip Punisher');
    const bearAOid = oidOf(cur.state, 'Bear A');
    const bearBOid = oidOf(cur.state, 'Bear B');

    // ETB trigger: put a -1/-1 counter on Bear A (leaves Bear B with 0 counters)
    if (cur.state.turn.awaiting === 'optionalTrigger') {
      cur = apply(
        cur,
        pendingDecision(cur.state)!.options.find((o) => o.type === 'answerOptionalTrigger' && o.accept)!,
      );
    }
    cur = resolveAll(chooseSingleTarget(cur, bearAOid));
    expect(counterCount(lookupObject(cur.state.objects, bearAOid)!.counters, 'minusOneMinusOne')).toBe(1);

    // Tap 4th Swamp for {B}, check Banewhip Punisher can target Bear A but NOT Bear B!
    cur = tapLand(cur, 0, 'Swamp', 'B');
    const activateA = legalActions(cur.state).find(
      (a) =>
        a.type === 'activateAbility' &&
        a.oid === punOid &&
        a.targets[0]?.kind === 'permanent' &&
        a.targets[0].oid === bearAOid,
    );
    const activateB = legalActions(cur.state).find(
      (a) =>
        a.type === 'activateAbility' &&
        a.oid === punOid &&
        a.targets[0]?.kind === 'permanent' &&
        a.targets[0].oid === bearBOid,
    );
    expect(activateA).toBeDefined();
    expect(activateB).toBeUndefined();

    const after = resolveAll(apply(cur, activateA!));
    expect(lookupObject(after.state.objects, bearAOid)?.zone).toBe('graveyard');
    expect(lookupObject(after.state.objects, bearBOid)?.zone).toBe('battlefield');
  });

  it('Splendid Agony distributes two -1/-1 counters among one or two target creatures and triggers Nest of Scarabs', () => {
    const agony = splendidAgony();
    const nest = nestOfScarabs();
    const bearA = creature('Bear A', 2, 3, { cost: { G: 1 } });
    const bearB = creature('Bear B', 2, 3, { cost: { G: 1 } });

    const start = scenario({
      active: 0,
      step: 'precombatMain',
      battlefield: [
        { card: nest, controller: 0 },
        { card: bearA, controller: 1 },
        { card: bearB, controller: 1 },
        { card: SWAMP, controller: 0 },
        { card: SWAMP, controller: 0 },
        { card: SWAMP, controller: 0 },
      ],
      hands: [[agony], []],
    });
    const agonyOid = handOidOf(start.state, 0, 'Splendid Agony');
    const bearAOid = oidOf(start.state, 'Bear A');
    const bearBOid = oidOf(start.state, 'Bear B');

    let cur = tapLand(tapLand(tapLand(start, 0, 'Swamp', 'B'), 0, 'Swamp', 'B'), 0, 'Swamp', 'B');
    const begin = legalActions(cur.state).find((a) => a.type === 'beginCastSpell' && a.oid === agonyOid);
    expect(begin).toBeDefined();
    cur = apply(cur, begin!);
    cur = apply(cur, {
      type: 'choosePluralTarget',
      player: 0,
      oid: agonyOid,
      target: { kind: 'permanent', oid: bearAOid },
    });
    cur = apply(cur, {
      type: 'choosePluralTarget',
      player: 0,
      oid: agonyOid,
      target: { kind: 'permanent', oid: bearBOid },
    });
    cur = apply(cur, { type: 'allocateDividedDamage', player: 0, oid: agonyOid, amount: 1 });
    cur = apply(cur, { type: 'allocateDividedDamage', player: 0, oid: agonyOid, amount: 1 });
    const after = resolveAll(cur);

    expect(counterCount(lookupObject(after.state.objects, bearAOid)!.counters, 'minusOneMinusOne')).toBe(1);
    expect(counterCount(lookupObject(after.state.objects, bearBOid)!.counters, 'minusOneMinusOne')).toBe(1);
    expect(toughnessOf(after.state, bearAOid)).toBe(2);
    const insects = after.state.battlefield.filter(
      (oid) => lookupObject(after.state.objects, oid)?.card.name === 'Insect',
    );
    expect(insects).toHaveLength(2);
  });

  it('Quarry Hauler no-ops on 0 counter kinds, adjusts multiple counter kinds cleanly, and triggers Nest of Scarabs when adding -1/-1', () => {
    const hauler = quarryHauler();
    const nest = nestOfScarabs();
    const bareBear = creature('Bare Bear', 2, 2, { cost: { G: 1 } });
    const agony = splendidAgony();

    // 1. 0 counter kinds -> no adjustCounterKind pause!
    const zeroStart = scenario({
      active: 0,
      step: 'precombatMain',
      battlefield: [
        { card: bareBear, controller: 0 },
        { card: FOREST, controller: 0 },
        { card: FOREST, controller: 0 },
        { card: FOREST, controller: 0 },
        { card: FOREST, controller: 0 },
      ],
      hands: [[hauler], []],
    });
    const hZero = handOidOf(zeroStart.state, 0, 'Quarry Hauler');
    const bareOid = oidOf(zeroStart.state, 'Bare Bear');
    let zCur = tapLand(
      tapLand(tapLand(tapLand(zeroStart, 0, 'Forest', 'G'), 0, 'Forest', 'G'), 0, 'Forest', 'G'),
      0,
      'Forest',
      'G',
    );
    zCur = resolveAll(apply(zCur, { type: 'castSpell', player: 0, oid: hZero, targets: [] }));
    const afterZeroEtb = resolveAll(chooseSingleTarget(zCur, bareOid));
    expect(afterZeroEtb.state.turn.awaiting).toBeNull();
    expect(oidOf(afterZeroEtb.state, 'Quarry Hauler')).toBeDefined();

    // 2. Permanent with BOTH charge counters AND loyalty counters -> pauses once per kind!
    const bigBear = creature('Towering Bear', 4, 5, { cost: { G: 1 } });
    const pw = parseCard({
      id: 'test-pw',
      name: 'Test Walker',
      rarity: 'rare',
      set: { code: 'AKH', collectorNumber: 251 },
      colors: ['W'],
      kind: 'planeswalker',
      subtypes: ['Gideon'],
      manaCost: mana({ generic: 2, W: 1 }),
      startingLoyalty: 3,
      abilities: [],
    });
    const twoKindsStart = scenario({
      active: 0,
      step: 'precombatMain',
      battlefield: [
        { card: pw, controller: 1, loyalty: 3, charge: 2 },
        { card: FOREST, controller: 0 },
        { card: FOREST, controller: 0 },
        { card: FOREST, controller: 0 },
        { card: FOREST, controller: 0 },
      ],
      hands: [[hauler], []],
    });
    const pwOid = oidOf(twoKindsStart.state, 'Test Walker');
    let pwCur = tapLand(
      tapLand(tapLand(tapLand(twoKindsStart, 0, 'Forest', 'G'), 0, 'Forest', 'G'), 0, 'Forest', 'G'),
      0,
      'Forest',
      'G',
    );
    pwCur = resolveAll(
      apply(pwCur, {
        type: 'castSpell',
        player: 0,
        oid: handOidOf(pwCur.state, 0, 'Quarry Hauler'),
        targets: [],
      }),
    );
    pwCur = resolveAll(chooseSingleTarget(pwCur, pwOid));
    const kindsSeen: string[] = [];
    while (pwCur.state.turn.awaiting === 'adjustCounterKind') {
      const dec = pendingDecision(pwCur.state);
      expect(dec?.kind).toBe('adjustCounterKind');
      if (dec?.kind !== 'adjustCounterKind') break;
      kindsSeen.push(dec.counter);
      // Remove loyalty from opponent's planeswalker, add charge
      const direction = dec.counter === 'loyalty' ? 'remove' : 'add';
      pwCur = apply(pwCur, {
        type: 'adjustCounterKind',
        player: 0,
        oid: pwOid,
        counter: dec.counter,
        direction,
      });
    }
    expect(kindsSeen).toHaveLength(2);
    expect(kindsSeen).toContain('loyalty');
    expect(kindsSeen).toContain('charge');
    const afterPw = resolveAll(pwCur);
    expect(counterCount(lookupObject(afterPw.state.objects, pwOid)!.counters, 'loyalty')).toBe(2);
    expect(counterCount(lookupObject(afterPw.state.objects, pwOid)!.counters, 'charge')).toBe(3);

    // 3. Quarry Hauler adding a -1/-1 counter on a creature triggers Nest of Scarabs!
    const nestStart = scenario({
      active: 0,
      step: 'precombatMain',
      battlefield: [
        { card: nest, controller: 0 },
        { card: bigBear, controller: 1 },
        { card: SWAMP, controller: 0 },
        { card: SWAMP, controller: 0 },
        { card: SWAMP, controller: 0 },
        { card: FOREST, controller: 0 },
        { card: FOREST, controller: 0 },
        { card: FOREST, controller: 0 },
        { card: FOREST, controller: 0 },
      ],
      hands: [[agony, hauler], []],
    });
    const bearOid = oidOf(nestStart.state, 'Towering Bear');
    let nCur = tapLand(tapLand(tapLand(nestStart, 0, 'Swamp', 'B'), 0, 'Swamp', 'B'), 0, 'Swamp', 'B');
    const agony2Oid = handOidOf(nCur.state, 0, 'Splendid Agony');
    const bCast = legalActions(nCur.state).find((a) => a.type === 'beginCastSpell' && a.oid === agony2Oid)!;
    nCur = apply(nCur, bCast);
    nCur = apply(nCur, {
      type: 'choosePluralTarget',
      player: 0,
      oid: agony2Oid,
      target: { kind: 'permanent', oid: bearOid },
    });
    nCur = apply(nCur, { type: 'choosePluralTarget', player: 0, oid: agony2Oid, target: null });
    nCur = apply(nCur, { type: 'allocateDividedDamage', player: 0, oid: agony2Oid, amount: 2 });
    nCur = resolveAll(nCur); // 2 -1/-1 counters on bear, Nest creates 2 Insects
    expect(counterCount(lookupObject(nCur.state.objects, bearOid)!.counters, 'minusOneMinusOne')).toBe(2);

    // Now cast Quarry Hauler, target bear, add 1 more -1/-1 counter -> Nest creates a 3rd Insect!
    nCur = tapLand(
      tapLand(tapLand(tapLand(nCur, 0, 'Forest', 'G'), 0, 'Forest', 'G'), 0, 'Forest', 'G'),
      0,
      'Forest',
      'G',
    );
    nCur = resolveAll(
      apply(nCur, {
        type: 'castSpell',
        player: 0,
        oid: handOidOf(nCur.state, 0, 'Quarry Hauler'),
        targets: [],
      }),
    );
    nCur = resolveAll(chooseSingleTarget(nCur, bearOid));
    expect(pendingDecision(nCur.state)?.kind).toBe('adjustCounterKind');
    nCur = resolveAll(
      apply(nCur, {
        type: 'adjustCounterKind',
        player: 0,
        oid: bearOid,
        counter: 'minusOneMinusOne',
        direction: 'add',
      }),
    );
    expect(counterCount(lookupObject(nCur.state.objects, bearOid)!.counters, 'minusOneMinusOne')).toBe(3);
    const insects = nCur.state.battlefield.filter(
      (oid) => lookupObject(nCur.state.objects, oid)?.card.name === 'Insect',
    );
    expect(insects).toHaveLength(3);
  });
});
