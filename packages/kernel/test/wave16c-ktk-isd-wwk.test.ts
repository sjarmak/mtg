import { mana, parseCard, type Card } from '@mtg/dsl';
import {
  counterCount,
  legalActions,
  lookupObject,
  pendingDecision,
  powerOf,
  scenario,
  toughnessOf,
  type Action,
  type ManaColor,
  type ReduceResult,
} from '@mtg/kernel';
import { describe, expect, it } from 'vitest';
import { FOREST, ISLAND, MOUNTAIN, PLAINS, SWAMP, creature, instant, sorcery } from './cards';
import { apply, handOidOf, oidOf } from './helpers';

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

function tapLand(start: ReduceResult, player: 0 | 1, landName: string, color: ManaColor): ReduceResult {
  const landOid = start.state.battlefield.find((oid) => {
    const obj = lookupObject(start.state.objects, oid);
    return obj !== undefined && obj.controller === player && obj.card.name === landName && !obj.tapped;
  });
  if (landOid === undefined) throw new Error(`no untapped ${landName} for player ${String(player)}`);
  return apply(start, { type: 'activateManaAbility', player, oid: landOid, color });
}

function abzanCharm(): Card {
  return parseCard({
    kind: 'instant',
    id: 'ktk-175',
    name: 'Abzan Charm',
    rarity: 'uncommon',
    set: { code: 'KTK', collectorNumber: 175 },
    manaCost: mana({ W: 1, B: 1, G: 1 }),
    colors: ['W', 'B', 'G'],
    effects: [],
    modes: [
      {
        effects: [
          {
            kind: 'exileTarget',
            target: { kind: 'targetCreature', restriction: { kind: 'minPower', power: 3 } },
          },
        ],
      },
      {
        effects: [
          { kind: 'drawCards', count: 2, target: { kind: 'noTarget' } },
          { kind: 'loseLife', amount: 2, target: { kind: 'noTarget' }, printedJoinedAfterDraw: 'youLose' },
        ],
      },
      {
        effects: [
          {
            kind: 'putCounters',
            counter: 'plusOnePlusOne',
            count: 2,
            target: { kind: 'targetCreature', minimum: 1, count: 2 },
            division: { kind: 'asYouChoose' },
          },
        ],
      },
    ],
  });
}

function anafenza(): Card {
  return parseCard({
    kind: 'creature',
    id: 'ktk-177',
    name: 'Anafenza, the Foremost',
    rarity: 'mythic',
    set: { code: 'KTK', collectorNumber: 177 },
    manaCost: mana({ W: 1, B: 1, G: 1 }),
    colors: ['W', 'B', 'G'],
    supertypes: ['legendary'],
    subtypes: ['Human', 'Soldier'],
    power: 4,
    toughness: 4,
    abilities: [
      {
        kind: 'triggered',
        condition: 'selfAttacks',
        printedSourceReference: 'cardNameBeforeComma',
        effects: [
          {
            kind: 'putCounters',
            counter: 'plusOnePlusOne',
            count: 1,
            target: {
              kind: 'targetCreatureYouControl',
              excludeSource: true,
              restriction: { kind: 'tapped' },
            },
          },
        ],
      },
      {
        kind: 'staticPlayerRule',
        players: 'eachOpponent',
        rule: 'creatureCardsToGraveyardAreExiled',
      },
    ],
  });
}

function evilTwin(): Card {
  return parseCard({
    kind: 'creature',
    id: 'isd-212',
    name: 'Evil Twin',
    rarity: 'rare',
    set: { code: 'ISD', collectorNumber: 212 },
    manaCost: mana({ generic: 2, U: 1, B: 1 }),
    colors: ['U', 'B'],
    subtypes: ['Shapeshifter'],
    power: 0,
    toughness: 0,
    entryReplacement: {
      kind: 'entersAsCopyOfCreature',
      except: {
        addActivatedAbilities: [
          {
            kind: 'activated',
            cost: { mana: mana({ U: 1, B: 1 }), tapSelf: true },
            effects: [
              {
                kind: 'destroyPermanent',
                target: { kind: 'targetCreature', restriction: { kind: 'sameNameAsSource' } },
              },
            ],
          },
        ],
      },
    },
  });
}

function jwariShapeshifter(): Card {
  return parseCard({
    kind: 'creature',
    id: 'wwk-32',
    name: 'Jwari Shapeshifter',
    rarity: 'rare',
    set: { code: 'WWK', collectorNumber: 32 },
    manaCost: mana({ generic: 1, U: 1 }),
    colors: ['U'],
    subtypes: ['Shapeshifter', 'Ally'],
    power: 0,
    toughness: 0,
    entryReplacement: {
      kind: 'entersAsCopyOfCreature',
      filter: { subtypes: ['Ally'] },
    },
  });
}

function agadeemOccultist(): Card {
  return parseCard({
    kind: 'creature',
    id: 'wwk-48',
    name: 'Agadeem Occultist',
    rarity: 'rare',
    set: { code: 'WWK', collectorNumber: 48 },
    manaCost: mana({ generic: 2, B: 1 }),
    colors: ['B'],
    subtypes: ['Human', 'Shaman', 'Ally'],
    power: 0,
    toughness: 2,
    abilities: [
      {
        kind: 'activated',
        cost: { mana: mana({}), tapSelf: true },
        effects: [
          {
            kind: 'returnFromGraveyard',
            control: 'you',
            target: { kind: 'targetCardInOpponentsGraveyard', filter: { cardTypes: ['creature'] } },
            ifManaValueAtMost: { kind: 'countMatching', whose: 'you', filter: { subtypes: ['Ally'] } },
          },
        ],
      },
    ],
  });
}

function smother(): Card {
  return parseCard({
    kind: 'instant',
    id: 'wwk-68',
    name: 'Smother',
    rarity: 'uncommon',
    set: { code: 'WWK', collectorNumber: 68 },
    manaCost: mana({ generic: 1, B: 1 }),
    colors: ['B'],
    effects: [
      {
        kind: 'destroyPermanent',
        target: { kind: 'targetCreature', filter: { maxManaValue: 3 } },
        noRegenerate: true,
      },
    ],
  });
}

describe('Wave 16C kernel semantics (Abzan Charm, Anafenza, Evil Twin, Jwari Shapeshifter, Agadeem Occultist, Smother)', () => {
  it('Abzan Charm distributes two +1/+1 counters among one or two targets and handles CR 608.2b partial survival', () => {
    const charm = abzanCharm();
    const bearA = creature('Bear A', 2, 2, { cost: { G: 1 } });
    const bearB = creature('Bear B', 2, 2, { cost: { G: 1 } });
    const bolt = instant(
      'Shock Probe',
      [{ kind: 'dealDamage', amount: 2, target: { kind: 'targetCreature' } }],
      {
        R: 1,
      },
    );

    // Mode 2: 2 counters on 1 creature
    const singleStart = scenario({
      active: 0,
      step: 'precombatMain',
      battlefield: [
        { card: bearA, controller: 0 },
        { card: PLAINS, controller: 0 },
        { card: SWAMP, controller: 0 },
        { card: FOREST, controller: 0 },
      ],
      hands: [[charm], []],
    });
    const charmOne = handOidOf(singleStart.state, 0, 'Abzan Charm');
    const bearAOid = oidOf(singleStart.state, 'Bear A');
    let cur1 = tapLand(tapLand(tapLand(singleStart, 0, 'Plains', 'W'), 0, 'Swamp', 'B'), 0, 'Forest', 'G');
    const begin1 = legalActions(cur1.state).find(
      (a) => a.type === 'beginCastSpell' && a.oid === charmOne && a.mode === 2,
    );
    expect(begin1).toBeDefined();
    cur1 = apply(cur1, begin1!);
    cur1 = apply(cur1, {
      type: 'choosePluralTarget',
      player: 0,
      oid: charmOne,
      target: { kind: 'permanent', oid: bearAOid },
    });
    cur1 = apply(cur1, { type: 'choosePluralTarget', player: 0, oid: charmOne, target: null });
    cur1 = apply(cur1, { type: 'allocateDividedDamage', player: 0, oid: charmOne, amount: 2 });
    const after1 = resolveAll(cur1);
    expect(counterCount(lookupObject(after1.state.objects, bearAOid)!.counters, 'plusOnePlusOne')).toBe(2);
    expect(powerOf(after1.state, bearAOid)).toBe(4);

    // Mode 2: 1 counter each on 2 creatures, with one destroyed before resolution -> survivor still gets 1
    const dualStart = scenario({
      active: 0,
      step: 'precombatMain',
      battlefield: [
        { card: bearA, controller: 0 },
        { card: bearB, controller: 0 },
        { card: PLAINS, controller: 0 },
        { card: SWAMP, controller: 0 },
        { card: FOREST, controller: 0 },
        { card: creature('Red Source', 1, 1), controller: 1 },
        { card: MOUNTAIN, controller: 1 },
      ],
      hands: [[charm], [bolt]],
    });
    const charmTwo = handOidOf(dualStart.state, 0, 'Abzan Charm');
    const aOid = oidOf(dualStart.state, 'Bear A');
    const bOid = oidOf(dualStart.state, 'Bear B');
    const shockOid = handOidOf(dualStart.state, 1, 'Shock Probe');
    let cur2 = tapLand(tapLand(tapLand(dualStart, 0, 'Plains', 'W'), 0, 'Swamp', 'B'), 0, 'Forest', 'G');
    const begin2 = legalActions(cur2.state).find(
      (a) => a.type === 'beginCastSpell' && a.oid === charmTwo && a.mode === 2,
    )!;
    cur2 = apply(cur2, begin2);
    cur2 = apply(cur2, {
      type: 'choosePluralTarget',
      player: 0,
      oid: charmTwo,
      target: { kind: 'permanent', oid: aOid },
    });
    cur2 = apply(cur2, {
      type: 'choosePluralTarget',
      player: 0,
      oid: charmTwo,
      target: { kind: 'permanent', oid: bOid },
    });
    cur2 = apply(cur2, { type: 'allocateDividedDamage', player: 0, oid: charmTwo, amount: 1 });
    cur2 = apply(cur2, { type: 'allocateDividedDamage', player: 0, oid: charmTwo, amount: 1 });
    // Player 0 passes priority, player 1 taps Mountain and kills Bear A with Shock Probe
    cur2 = apply(cur2, { type: 'passPriority', player: 0 });
    cur2 = tapLand(cur2, 1, 'Mountain', 'R');
    cur2 = apply(cur2, {
      type: 'castSpell',
      player: 1,
      oid: shockOid,
      targets: [{ kind: 'permanent', oid: aOid }],
    });
    const after2 = resolveAll(cur2);
    expect(lookupObject(after2.state.objects, aOid)?.zone).toBe('graveyard');
    expect(counterCount(lookupObject(after2.state.objects, bOid)!.counters, 'plusOnePlusOne')).toBe(1);
    expect(powerOf(after2.state, bOid)).toBe(3);
  });

  it('Anafenza puts +1/+1 counter on another target tapped creature you control on attack, and exiles opponent nontoken creatures/cards going to graveyard', () => {
    const ana = anafenza();
    const tappedAlly = creature('Tapped Ally', 2, 2);
    const untappedAlly = creature('Untapped Ally', 2, 2);
    const oppNontoken = creature('Opp Nontoken', 2, 2, {
      abilities: [
        {
          kind: 'triggered',
          condition: 'selfDies',
          effects: [{ kind: 'gainLife', amount: 5, target: { kind: 'noTarget' } }],
        },
      ],
    });
    const oppSpell = instant('Opp Instant', [{ kind: 'gainLife', amount: 1, target: { kind: 'noTarget' } }], {
      W: 1,
    });
    const millOpp = sorcery(
      'Mill Opp',
      [{ kind: 'millCards', count: 2, target: { kind: 'targetOpponent' } }],
      { U: 1 },
    );
    const destroyOpp = instant(
      'Kill Creature',
      [{ kind: 'destroyPermanent', target: { kind: 'targetCreature' } }],
      { B: 1 },
    );

    const start = scenario({
      active: 0,
      step: 'declareAttackers',
      battlefield: [
        { card: ana, controller: 0 },
        { card: tappedAlly, controller: 0, tapped: true },
        { card: untappedAlly, controller: 0, tapped: false },
        { card: oppNontoken, controller: 1 },
        { card: creature('Opp Token', 1, 1), controller: 1, token: true },
        { card: SWAMP, controller: 0 },
        { card: ISLAND, controller: 0 },
        { card: PLAINS, controller: 1 },
      ],
      hands: [[destroyOpp, millOpp], [oppSpell]],
      libraries: [[], [creature('Milled Creature', 3, 3), oppSpell]],
    });
    const anaOid = oidOf(start.state, 'Anafenza, the Foremost');
    const tappedOid = oidOf(start.state, 'Tapped Ally');
    const untappedOid = oidOf(start.state, 'Untapped Ally');
    const oppNontokenOid = oidOf(start.state, 'Opp Nontoken');
    const oppTokenOid = oidOf(start.state, 'Opp Token');

    // Declare Anafenza attacking -> trigger offers ONLY Tapped Ally (not Anafenza, not Untapped Ally)
    let cur = apply(start, {
      type: 'declareAttackers',
      player: 0,
      attackers: [{ oid: anaOid, defender: 1 }],
    });
    const dec = pendingDecision(cur.state);
    expect(dec?.kind).toBe('triggerTargets');
    if (dec?.kind === 'triggerTargets') {
      const targetIds = dec.options.map((o) =>
        o.type === 'chooseTriggerTargets' && o.targets[0]?.kind === 'permanent' ? o.targets[0].oid : null,
      );
      expect(targetIds).toEqual([tappedOid]);
      expect(targetIds).not.toContain(anaOid);
      expect(targetIds).not.toContain(untappedOid);
      cur = apply(cur, dec.options[0]!);
    }
    cur = resolveAll(cur);
    expect(counterCount(lookupObject(cur.state.objects, tappedOid)!.counters, 'plusOnePlusOne')).toBe(1);

    // Move to postcombatMain with priority on player 0
    while (!(
      cur.state.turn.step === 'postcombatMain' &&
      pendingDecision(cur.state)?.kind === 'priority' &&
      pendingDecision(cur.state)?.player === 0
    )) {
      const d = pendingDecision(cur.state)!;
      if (d.kind === 'priority') {
        cur = apply(cur, { type: 'passPriority', player: d.player });
      } else if (d.kind === 'declareBlockers') {
        cur = apply(cur, { type: 'declareBlockers', player: d.player, blocks: [] });
      } else {
        cur = apply(cur, d.options[0]!);
      }
    }

    // Destroy opponent's nontoken creature -> exiled instead, does NOT trigger selfDies!
    cur = tapLand(cur, 0, 'Swamp', 'B');
    cur = apply(cur, {
      type: 'castSpell',
      player: 0,
      oid: handOidOf(cur.state, 0, 'Kill Creature'),
      targets: [{ kind: 'permanent', oid: oppNontokenOid }],
    });
    cur = resolveAll(cur);
    expect(lookupObject(cur.state.objects, oppNontokenOid)?.zone).toBe('exile');
    expect(cur.state.players[1].life).toBe(16);

    // Mill opponent: top two cards of player 1 library are Milled Creature (exiled!) and Opp Instant (goes to graveyard!)
    cur = apply(tapLand(cur, 0, 'Island', 'U'), {
      type: 'castSpell',
      player: 0,
      oid: handOidOf(cur.state, 0, 'Mill Opp'),
      targets: [{ kind: 'player', player: 1 }],
    });
    const afterMill = resolveAll(cur);
    expect(afterMill.state.exile.map((id) => lookupObject(afterMill.state.objects, id)?.card.name)).toContain(
      'Milled Creature',
    );
    expect(
      afterMill.state.players[1].graveyard.map((id) => lookupObject(afterMill.state.objects, id)?.card.name),
    ).toContain('Opp Instant');
    expect(
      afterMill.state.players[1].graveyard.map((id) => lookupObject(afterMill.state.objects, id)?.card.name),
    ).not.toContain('Milled Creature');

    // Verify token is still on battlefield and if killed would NOT go to exile
    expect(lookupObject(afterMill.state.objects, oppTokenOid)?.zone).toBe('battlefield');
  });

  it('Anafenza does not exile opponent token creatures when they die, nor controller creatures', () => {
    const ana = anafenza();
    const ownCreature = creature('Own Bear', 2, 2);
    const kill = instant('Kill Spell', [{ kind: 'destroyPermanent', target: { kind: 'targetCreature' } }], {
      B: 1,
    });
    const start = scenario({
      active: 0,
      step: 'precombatMain',
      battlefield: [
        { card: ana, controller: 0 },
        { card: ownCreature, controller: 0 },
        { card: creature('Opp Token', 2, 2), controller: 1, token: true },
        { card: SWAMP, controller: 0 },
        { card: SWAMP, controller: 0 },
      ],
      hands: [[kill, kill], []],
    });
    const ownOid = oidOf(start.state, 'Own Bear');
    const tokOid = oidOf(start.state, 'Opp Token');
    const killIds = start.state.players[0].hand;
    let cur = tapLand(tapLand(start, 0, 'Swamp', 'B'), 0, 'Swamp', 'B');
    cur = resolveAll(
      apply(cur, {
        type: 'castSpell',
        player: 0,
        oid: killIds[0]!,
        targets: [{ kind: 'permanent', oid: tokOid }],
      }),
    );
    // Token died to graveyard (triggers/events fire) before SBA CR 704.5d removes it, and Anafenza did not replace its death
    expect(
      cur.events.some(
        (event) =>
          event.type === 'zoneChanged' &&
          event.oid === tokOid &&
          event.from === 'battlefield' &&
          event.to === 'graveyard',
      ),
    ).toBe(true);
    expect(cur.events.some((event) => event.type === 'replacementApplied')).toBe(false);

    // Own creature goes to graveyard normally
    cur = resolveAll(
      apply(cur, {
        type: 'castSpell',
        player: 0,
        oid: killIds[1]!,
        targets: [{ kind: 'permanent', oid: ownOid }],
      }),
    );
    expect(lookupObject(cur.state.objects, ownOid)?.zone).toBe('graveyard');
  });

  it('Evil Twin copies any creature plus {U}{B},{T}: Destroy target creature with the same name, and passes its exception to another Clone', () => {
    const twin = evilTwin();
    const zombie = creature('Walking Corpse', 2, 2, { cost: { generic: 1, B: 1 }, subtypes: ['Zombie'] });
    const otherCreature = creature('Goblin Piker', 2, 1, {
      cost: { generic: 1, R: 1 },
      subtypes: ['Goblin'],
    });
    const clone = parseCard({
      kind: 'creature',
      id: 'm11-clone',
      name: 'Clone',
      rarity: 'rare',
      set: { code: 'M11', collectorNumber: 49 },
      manaCost: mana({ generic: 3, U: 1 }),
      colors: ['U'],
      subtypes: ['Shapeshifter'],
      power: 0,
      toughness: 0,
      entryReplacement: { kind: 'entersAsCopyOfCreature' },
    });

    const start = scenario({
      active: 0,
      step: 'precombatMain',
      battlefield: [
        { card: zombie, controller: 1 },
        { card: otherCreature, controller: 1 },
        { card: ISLAND, controller: 0 },
        { card: ISLAND, controller: 0 },
        { card: ISLAND, controller: 0 },
        { card: SWAMP, controller: 0 },
        { card: SWAMP, controller: 0 },
        { card: SWAMP, controller: 0 },
        { card: ISLAND, controller: 0 },
        { card: ISLAND, controller: 0 },
        { card: ISLAND, controller: 0 },
        { card: ISLAND, controller: 0 },
      ],
      hands: [[twin, clone], []],
    });
    const twinHandOid = handOidOf(start.state, 0, 'Evil Twin');
    const zombieOid = oidOf(start.state, 'Walking Corpse');
    const pikerOid = oidOf(start.state, 'Goblin Piker');

    let cur = tapLand(
      tapLand(tapLand(tapLand(start, 0, 'Island', 'U'), 0, 'Swamp', 'B'), 0, 'Island', 'U'),
      0,
      'Swamp',
      'B',
    );
    cur = apply(cur, { type: 'castSpell', player: 0, oid: twinHandOid, targets: [] });
    cur = apply(cur, { type: 'passPriority', player: 0 });
    cur = apply(cur, { type: 'passPriority', player: 1 });
    // Now awaiting entryCopy
    const twinCopy = pendingDecision(cur.state);
    expect(twinCopy?.kind).toBe('entryCopy');
    cur = apply(cur, { type: 'chooseEntryCopy', player: 0, oid: twinHandOid, copyOf: zombieOid });
    expect(lookupObject(cur.state.objects, twinHandOid)?.zone).toBe('battlefield');
    expect(powerOf(cur.state, twinHandOid)).toBe(2);
    expect(toughnessOf(cur.state, twinHandOid)).toBe(2);

    // Clone copies Evil Twin -> inherits both Walking Corpse AND Evil Twin's destroy ability!
    const cloneHandOid = handOidOf(cur.state, 0, 'Clone');
    cur = tapLand(
      tapLand(tapLand(tapLand(cur, 0, 'Island', 'U'), 0, 'Island', 'U'), 0, 'Island', 'U'),
      0,
      'Island',
      'U',
    );
    cur = apply(cur, { type: 'castSpell', player: 0, oid: cloneHandOid, targets: [] });
    cur = apply(cur, { type: 'passPriority', player: 0 });
    cur = apply(cur, { type: 'passPriority', player: 1 });
    cur = apply(cur, { type: 'chooseEntryCopy', player: 0, oid: cloneHandOid, copyOf: twinHandOid });

    // Remove summoning sickness on Evil Twin for test by moving to next turn or clearing summoningSick,
    // wait: Clone IS summoned this turn, let's check legal activations for Clone vs Evil Twin if untapping/next turn!
    // Actually let's advance to player 0's next precombatMain so neither has summoning sickness:
    let nextTurn = cur;
    for (let i = 0; i < 40; i += 1) {
      if (
        nextTurn.state.turn.number >= 3 &&
        nextTurn.state.turn.active === 0 &&
        nextTurn.state.turn.step === 'precombatMain'
      ) {
        break;
      }
      const d = pendingDecision(nextTurn.state)!;
      if (d.kind === 'priority') nextTurn = apply(nextTurn, { type: 'passPriority', player: d.player });
      else if (d.kind === 'declareAttackers')
        nextTurn = apply(nextTurn, { type: 'declareAttackers', player: d.player, attackers: [] });
      else if (d.kind === 'declareBlockers')
        nextTurn = apply(nextTurn, { type: 'declareBlockers', player: d.player, blocks: [] });
      else nextTurn = apply(nextTurn, d.options[0]!);
    }

    // Check legal targets of Clone's inherited Evil Twin ability: Walking Corpse, Evil Twin, Clone itself (NOT Goblin Piker!)
    nextTurn = tapLand(tapLand(nextTurn, 0, 'Island', 'U'), 0, 'Swamp', 'B');
    const acts = legalActions(nextTurn.state).filter(
      (a) => a.type === 'activateAbility' && a.oid === cloneHandOid,
    );
    const targetedIds = acts.map((a) =>
      a.type === 'activateAbility' && a.targets[0]?.kind === 'permanent' ? a.targets[0].oid : null,
    );
    expect(targetedIds).toContain(zombieOid);
    expect(targetedIds).toContain(twinHandOid);
    expect(targetedIds).toContain(cloneHandOid);
    expect(targetedIds).not.toContain(pikerOid);

    const killZombie = acts.find(
      (a) =>
        a.type === 'activateAbility' && a.targets[0]?.kind === 'permanent' && a.targets[0].oid === zombieOid,
    )!;
    const afterDestroy = resolveAll(apply(nextTurn, killZombie));
    expect(lookupObject(afterDestroy.state.objects, zombieOid)?.zone).toBe('graveyard');
  });

  it('Jwari Shapeshifter copies only Ally creatures and enters as 0/0 when none exist', () => {
    const jwari = jwariShapeshifter();
    const excavator = creature('Halimar Excavator', 1, 3, {
      cost: { generic: 1, U: 1 },
      subtypes: ['Human', 'Wizard', 'Ally'],
    });
    const bear = creature('Runeclaw Bear', 2, 2, { cost: { generic: 1, G: 1 }, subtypes: ['Bear'] });

    const start = scenario({
      active: 0,
      step: 'precombatMain',
      battlefield: [
        { card: excavator, controller: 0 },
        { card: bear, controller: 1 },
        { card: ISLAND, controller: 0 },
        { card: ISLAND, controller: 0 },
      ],
      hands: [[jwari], []],
    });
    const jwariOid = handOidOf(start.state, 0, 'Jwari Shapeshifter');
    const excavatorOid = oidOf(start.state, 'Halimar Excavator');
    const bearOid = oidOf(start.state, 'Runeclaw Bear');

    let cur = tapLand(tapLand(start, 0, 'Island', 'U'), 0, 'Island', 'U');
    cur = apply(cur, { type: 'castSpell', player: 0, oid: jwariOid, targets: [] });
    cur = apply(cur, { type: 'passPriority', player: 0 });
    cur = apply(cur, { type: 'passPriority', player: 1 });
    const dec = pendingDecision(cur.state);
    expect(dec?.kind).toBe('entryCopy');
    if (dec?.kind === 'entryCopy') {
      expect(dec.creatures).toEqual([excavatorOid]);
      expect(dec.creatures).not.toContain(bearOid);
    }
    cur = apply(cur, { type: 'chooseEntryCopy', player: 0, oid: jwariOid, copyOf: excavatorOid });
    expect(lookupObject(cur.state.objects, jwariOid)?.zone).toBe('battlefield');
    expect(powerOf(cur.state, jwariOid)).toBe(1);
    expect(toughnessOf(cur.state, jwariOid)).toBe(3);

    // Without any Allies on battlefield, only copyOf: null is offered and Jwari dies to SBA 704.5f
    const noAllyStart = scenario({
      active: 0,
      step: 'precombatMain',
      battlefield: [
        { card: bear, controller: 1 },
        { card: ISLAND, controller: 0 },
        { card: ISLAND, controller: 0 },
      ],
      hands: [[jwari], []],
    });
    const jwari2 = handOidOf(noAllyStart.state, 0, 'Jwari Shapeshifter');
    let cur2 = tapLand(tapLand(noAllyStart, 0, 'Island', 'U'), 0, 'Island', 'U');
    cur2 = apply(cur2, { type: 'castSpell', player: 0, oid: jwari2, targets: [] });
    cur2 = apply(cur2, { type: 'passPriority', player: 0 });
    cur2 = apply(cur2, { type: 'passPriority', player: 1 });
    const dec2 = pendingDecision(cur2.state);
    expect(dec2?.kind).toBe('entryCopy');
    if (dec2?.kind === 'entryCopy') {
      expect(dec2.creatures).toEqual([]);
      cur2 = apply(cur2, { type: 'chooseEntryCopy', player: 0, oid: jwari2, copyOf: null });
    }
    expect(lookupObject(cur2.state.objects, jwari2)?.zone).toBe('graveyard');
  });

  it('Agadeem Occultist reanimates opponent graveyard creature iff MV <= Allies you control at resolution', () => {
    const occultist = agadeemOccultist();
    const ally = creature('Bojuka Brigand', 1, 1, {
      cost: { generic: 1, B: 1 },
      subtypes: ['Human', 'Warrior', 'Ally'],
    });
    const mv2Opp = creature('Small Zombie', 2, 2, { cost: { generic: 1, B: 1 }, subtypes: ['Zombie'] });
    const mv5Opp = creature('Big Sphinx', 4, 4, { cost: { generic: 3, U: 2 }, subtypes: ['Sphinx'] });
    const killAlly = instant(
      'Kill Ally',
      [{ kind: 'destroyPermanent', target: { kind: 'targetCreature' } }],
      { B: 1 },
    );

    const start = scenario({
      active: 0,
      step: 'precombatMain',
      battlefield: [
        { card: occultist, controller: 0 },
        { card: ally, controller: 0 },
        { card: SWAMP, controller: 1 },
      ],
      graveyards: [[], [mv2Opp, mv5Opp]],
      hands: [[], [killAlly]],
    });
    const occOid = oidOf(start.state, 'Agadeem Occultist');
    const allyOid = oidOf(start.state, 'Bojuka Brigand');
    const mv2Oid = start.state.players[1].graveyard.find(
      (id) => lookupObject(start.state.objects, id)?.card.name === 'Small Zombie',
    )!;
    const mv5Oid = start.state.players[1].graveyard.find(
      (id) => lookupObject(start.state.objects, id)?.card.name === 'Big Sphinx',
    )!;

    // Can legally activate targeting BOTH mv2 and mv5 (targeting doesn't check MV!)
    const occActs = legalActions(start.state).filter(
      (a): a is Extract<Action, { type: 'activateAbility' }> =>
        a.type === 'activateAbility' && a.oid === occOid,
    );
    expect(occActs).toHaveLength(2);

    // Target MV 5 (2 Allies controlled -> fails on resolution, stays in opponent's graveyard)
    const afterTooBig = resolveAll(
      apply(
        start,
        occActs.find((a) => a.targets[0]?.kind === 'card' && a.targets[0].oid === mv5Oid)!,
      ),
    );
    expect(lookupObject(afterTooBig.state.objects, mv5Oid)?.zone).toBe('graveyard');

    // Now on a fresh scenario: target MV 2 while controlling 2 Allies -> succeeds!
    const okCur = resolveAll(
      apply(
        start,
        occActs.find((a) => a.targets[0]?.kind === 'card' && a.targets[0].oid === mv2Oid)!,
      ),
    );
    const reanimated = lookupObject(okCur.state.objects, mv2Oid);
    expect(reanimated?.zone).toBe('battlefield');
    expect(reanimated?.controller).toBe(0);
    expect(reanimated?.owner).toBe(1);

    // If opponent kills Bojuka Brigand in response so Allies drops from 2 to 1 -> MV 2 stays in graveyard!
    let responded = apply(
      start,
      occActs.find((a) => a.targets[0]?.kind === 'card' && a.targets[0].oid === mv2Oid)!,
    );
    responded = apply(responded, { type: 'passPriority', player: 0 });
    responded = tapLand(responded, 1, 'Swamp', 'B');
    responded = apply(responded, {
      type: 'castSpell',
      player: 1,
      oid: handOidOf(responded.state, 1, 'Kill Ally'),
      targets: [{ kind: 'permanent', oid: allyOid }],
    });
    const afterKill = resolveAll(responded);
    expect(lookupObject(afterKill.state.objects, mv2Oid)?.zone).toBe('graveyard');
  });

  it('Smother destroys MV <= 3 creature without allowing regeneration and cannot target MV >= 4', () => {
    const smotherCard = smother();
    const regenGoblin = creature('Regen Goblin', 2, 2, {
      cost: { generic: 2, R: 1 },
      abilities: [
        {
          kind: 'activated',
          cost: { mana: mana({ R: 1 }) },
          effects: [],
          regenerateSelf: true,
        },
      ],
    });
    const bigGiant = creature('Hill Giant', 3, 3, { cost: { generic: 3, R: 1 } });

    const start = scenario({
      active: 0,
      step: 'precombatMain',
      battlefield: [
        { card: regenGoblin, controller: 1 },
        { card: bigGiant, controller: 1 },
        { card: SWAMP, controller: 0 },
        { card: SWAMP, controller: 0 },
        { card: MOUNTAIN, controller: 1 },
      ],
      hands: [[smotherCard], []],
    });
    const smotherOid = handOidOf(start.state, 0, 'Smother');
    const goblinOid = oidOf(start.state, 'Regen Goblin');
    const giantOid = oidOf(start.state, 'Hill Giant');

    // Give Goblin a regeneration shield first
    let cur = apply(start, { type: 'passPriority', player: 0 });
    cur = tapLand(cur, 1, 'Mountain', 'R');
    cur = resolveAll(
      apply(cur, {
        type: 'activateAbility',
        player: 1,
        oid: goblinOid,
        abilityIndex: 0,
        targets: [],
        sacrifices: [],
      }),
    );

    // Cast Smother: legal targets include Regen Goblin (MV 3), NOT Hill Giant (MV 4)
    cur = tapLand(tapLand(cur, 0, 'Swamp', 'B'), 0, 'Swamp', 'B');
    const casts = legalActions(cur.state).filter(
      (a): a is Extract<Action, { type: 'castSpell' }> => a.type === 'castSpell' && a.oid === smotherOid,
    );
    const targetIds = casts.map((c) => (c.targets[0]?.kind === 'permanent' ? c.targets[0].oid : null));
    expect(targetIds).toEqual([goblinOid]);
    expect(targetIds).not.toContain(giantOid);

    const after = resolveAll(apply(cur, casts[0]!));
    expect(lookupObject(after.state.objects, goblinOid)?.zone).toBe('graveyard');
  });
});
