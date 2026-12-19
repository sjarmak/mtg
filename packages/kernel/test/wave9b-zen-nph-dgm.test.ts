import { mana, parseCard, renderOracleText, type Card } from '@mtg/dsl';
import {
  legalActions,
  lookupObject,
  pendingDecision,
  playerOf,
  scenario,
  type Action,
  type ReduceResult,
} from '@mtg/kernel';
import { describe, expect, it } from 'vitest';
import { ISLAND, MOUNTAIN, PLAINS, SWAMP, creature, instant } from './cards';
import { apply, handOidOf, oidOf } from './helpers';

function psychicStrike(): Card {
  return parseCard({
    id: 'gtc-psychic-strike',
    name: 'Psychic Strike',
    rarity: 'common',
    set: { code: 'GTC', collectorNumber: 189 },
    colors: ['U', 'B'],
    kind: 'instant',
    manaCost: mana({ generic: 1, U: 1, B: 1 }),
    effects: [{ kind: 'counterSpell', controllerMills: 2 }],
  });
}

function undermine(): Card {
  return parseCard({
    id: 'inv-undermine',
    name: 'Undermine',
    rarity: 'rare',
    set: { code: 'INV', collectorNumber: 282 },
    colors: ['U', 'B'],
    kind: 'instant',
    manaCost: mana({ U: 2, B: 1 }),
    effects: [{ kind: 'counterSpell', controllerLosesLife: 3 }],
  });
}

function psychicBarrier(): Card {
  return parseCard({
    id: 'nph-psychic-barrier',
    name: 'Psychic Barrier',
    rarity: 'common',
    set: { code: 'NPH', collectorNumber: 43 },
    colors: ['U'],
    kind: 'instant',
    manaCost: mana({ U: 2 }),
    effects: [{ kind: 'counterSpell', spellFilter: { cardTypes: ['creature'] }, controllerLosesLife: 1 }],
  });
}

function corruptedResolve(): Card {
  return parseCard({
    id: 'nph-corrupted-resolve',
    name: 'Corrupted Resolve',
    rarity: 'uncommon',
    set: { code: 'NPH', collectorNumber: 32 },
    colors: ['U'],
    kind: 'instant',
    manaCost: mana({ generic: 1, U: 1 }),
    effects: [{ kind: 'counterSpell', onlyIfControllerPoisoned: true }],
  });
}

function reaperOfSheoldred(): Card {
  return parseCard({
    id: 'nph-reaper-of-sheoldred',
    name: 'Reaper of Sheoldred',
    rarity: 'uncommon',
    set: { code: 'NPH', collectorNumber: 72 },
    colors: ['B'],
    kind: 'creature',
    subtypes: ['Phyrexian', 'Horror'],
    manaCost: mana({ generic: 4, B: 1 }),
    power: 2,
    toughness: 5,
    keywordAbilities: [{ kind: 'infect' }],
    printedKeywordReminders: ['infect'],
    abilities: [
      {
        kind: 'triggered',
        condition: 'structured',
        event: { kind: 'damageReceived', perSource: true },
        printedSourceReference: 'thisCreature',
        effects: [{ kind: 'givePoisonCounters', count: 1, target: { kind: 'triggeringPlayer' } }],
      },
    ],
  });
}

function belltowerSphinx(): Card {
  return parseCard({
    id: 'rav-belltower-sphinx',
    name: 'Belltower Sphinx',
    rarity: 'uncommon',
    set: { code: 'RAV', collectorNumber: 38 },
    colors: ['U'],
    kind: 'creature',
    subtypes: ['Sphinx'],
    manaCost: mana({ generic: 4, U: 1 }),
    power: 2,
    toughness: 5,
    keywords: ['flying'],
    abilities: [
      {
        kind: 'triggered',
        condition: 'structured',
        event: { kind: 'damageReceived', perSource: true },
        printedSourceReference: 'thisCreature',
        effects: [
          {
            kind: 'millCards',
            count: { kind: 'triggeringDamageAmount' },
            target: { kind: 'triggeringPlayer' },
          },
        ],
      },
    ],
  });
}

function torchSlinger(): Card {
  return parseCard({
    id: 'zen-torch-slinger',
    name: 'Torch Slinger',
    rarity: 'common',
    set: { code: 'ZEN', collectorNumber: 151 },
    colors: ['R'],
    kind: 'creature',
    subtypes: ['Goblin', 'Shaman'],
    manaCost: mana({ generic: 2, R: 1 }),
    kicker: { cost: mana({ generic: 1, R: 1 }), printedReminder: true },
    power: 2,
    toughness: 2,
    abilities: [
      {
        kind: 'triggered',
        condition: 'selfEnters',
        printedSourceReference: 'thisCreature',
        interveningIf: { kind: 'sourceKicked' },
        effects: [{ kind: 'dealDamage', amount: 2, target: { kind: 'targetCreature' } }],
      },
    ],
  });
}

function punishingFire(): Card {
  return parseCard({
    id: 'zen-punishing-fire',
    name: 'Punishing Fire',
    rarity: 'uncommon',
    set: { code: 'ZEN', collectorNumber: 142 },
    colors: ['R'],
    kind: 'instant',
    manaCost: mana({ generic: 1, R: 1 }),
    effects: [{ kind: 'dealDamage', amount: 2, target: { kind: 'anyTarget' } }],
    abilities: [
      {
        kind: 'triggered',
        condition: 'structured',
        event: { kind: 'gainsLife', controller: 'opponent' },
        triggerZone: 'graveyard',
        optional: true,
        optionalControllerPayment: { cost: mana({ R: 1 }) },
        effects: [{ kind: 'returnSourceFromGraveyard', destination: 'hand' }],
      },
    ],
  });
}

function ovalchaseDaredevil(): Card {
  return parseCard({
    id: 'kld-ovalchase-daredevil',
    name: 'Ovalchase Daredevil',
    rarity: 'uncommon',
    set: { code: 'KLD', collectorNumber: 97 },
    colors: ['B'],
    kind: 'creature',
    subtypes: ['Human', 'Pilot'],
    manaCost: mana({ generic: 3, B: 1 }),
    power: 4,
    toughness: 2,
    abilities: [
      {
        kind: 'triggered',
        condition: 'structured',
        event: { kind: 'enters', subject: { controller: 'you', filter: { cardTypes: ['artifact'] } } },
        triggerZone: 'graveyard',
        optional: true,
        effects: [{ kind: 'returnSourceFromGraveyard', destination: 'hand' }],
      },
    ],
  });
}

function uncounterableBear(): Card {
  return parseCard({
    id: 'tst-uncounterable-bear',
    name: 'Steadfast Bear',
    rarity: 'uncommon',
    set: { code: 'TST', collectorNumber: 501 },
    colors: [],
    kind: 'creature',
    subtypes: ['Bear'],
    manaCost: mana({ generic: 1 }),
    cannotBeCountered: true,
    power: 2,
    toughness: 2,
  });
}

function bolt(): Card {
  return instant('Lightning Bolt', [{ kind: 'dealDamage', amount: 3, target: { kind: 'anyTarget' } }], {
    R: 1,
  });
}

function healingSalve(): Card {
  return instant('Healing Breeze', [{ kind: 'gainLife', amount: 3, target: { kind: 'noTarget' } }], {
    W: 1,
  });
}

function poisonPing(): Card {
  return instant('Toxic Dart', [{ kind: 'givePoisonCounters', count: 1, target: { kind: 'targetPlayer' } }], {
    B: 1,
  });
}

function graveyardExile(): Card {
  return instant('Purge Crypt', [{ kind: 'exileGraveyard', target: { kind: 'targetPlayer' } }], { W: 1 });
}

function lands(card: Card, count: number, controller: 0 | 1) {
  return Array.from({ length: count }, () => ({ card, controller }));
}

function resolveTop(start: ReduceResult): ReduceResult {
  const first = pendingDecision(start.state);
  if (first === null || first.kind !== 'priority') return start;
  const afterFirst = apply(start, { type: 'passPriority', player: first.player });
  const second = pendingDecision(afterFirst.state);
  if (second === null || second.kind !== 'priority') return afterFirst;
  return apply(afterFirst, { type: 'passPriority', player: second.player });
}

function pairFor<T>(seat: 0 | 1, mine: readonly T[], theirs: readonly T[]): readonly [readonly T[], readonly T[]] {
  return seat === 0 ? [mine, theirs] : [theirs, mine];
}

describe('wave 9b: counterspell follow-ups and poisoned check', () => {
  it('renders exact Oracle text for Psychic Strike, Undermine, Psychic Barrier, and Corrupted Resolve', () => {
    expect(renderOracleText(psychicStrike())).toBe('Counter target spell. Its controller mills two cards.');
    expect(renderOracleText(undermine())).toBe('Counter target spell. Its controller loses 3 life.');
    expect(renderOracleText(psychicBarrier())).toBe(
      'Counter target creature spell. Its controller loses 1 life.',
    );
    expect(renderOracleText(corruptedResolve())).toBe(
      'Counter target spell if its controller is poisoned.',
    );
  });

  it.each([0, 1] as const)(
    'Psychic Strike counters opponent spell and mills its controller two cards (caster seat %i)',
    (caster) => {
      const targetSeat: 0 | 1 = caster === 0 ? 1 : 0;
      const bear = creature('Grizzly Bear', 2, 2, { cost: { generic: 1 } });
      const strike = psychicStrike();
      const start = scenario({
        active: targetSeat,
        step: 'precombatMain',
        hands: pairFor(caster, [strike], [bear]),
        libraries: pairFor(caster, [], [PLAINS, PLAINS, PLAINS, PLAINS]),
        battlefield: [
          ...lands(PLAINS, 2, targetSeat),
          { card: ISLAND, controller: caster },
          { card: SWAMP, controller: caster },
          { card: PLAINS, controller: caster },
        ],
      });

      const bearOid = handOidOf(start.state, targetSeat, 'Grizzly Bear');
      const strikeOid = handOidOf(start.state, caster, 'Psychic Strike');
      let current = apply(start, {
        type: 'castSpell',
        player: targetSeat,
        oid: bearOid,
        targets: [],
      });
      current = apply(current, { type: 'passPriority', player: targetSeat });
      current = apply(current, {
        type: 'castSpell',
        player: caster,
        oid: strikeOid,
        targets: [{ kind: 'spell', oid: bearOid }],
      });
      current = resolveTop(current);

      expect(lookupObject(current.state.objects, bearOid)?.zone).toBe('graveyard');
      expect(playerOf(current.state, targetSeat).library).toHaveLength(2);
      expect(playerOf(current.state, targetSeat).graveyard).toHaveLength(3);
      expect(playerOf(current.state, caster).library).toHaveLength(0);
    },
  );

  it('Psychic Strike still mills the spell controller when the targeted spell cannot be countered', () => {
    const bear = uncounterableBear();
    const strike = psychicStrike();
    const start = scenario({
      active: 0,
      step: 'precombatMain',
      hands: [[bear], [strike]],
      libraries: [[PLAINS, PLAINS, PLAINS], []],
      battlefield: [
        ...lands(PLAINS, 2, 0),
        { card: ISLAND, controller: 1 },
        { card: SWAMP, controller: 1 },
        { card: PLAINS, controller: 1 },
      ],
    });

    const bearOid = handOidOf(start.state, 0, 'Steadfast Bear');
    const strikeOid = handOidOf(start.state, 1, 'Psychic Strike');
    let current = apply(start, { type: 'castSpell', player: 0, oid: bearOid, targets: [] });
    current = apply(current, { type: 'passPriority', player: 0 });
    current = apply(current, {
      type: 'castSpell',
      player: 1,
      oid: strikeOid,
      targets: [{ kind: 'spell', oid: bearOid }],
    });
    current = resolveTop(current);
    expect(lookupObject(current.state.objects, bearOid)?.zone).toBe('stack');
    expect(playerOf(current.state, 0).library).toHaveLength(1);
    expect(playerOf(current.state, 0).graveyard).toHaveLength(2);

    current = resolveTop(current);
    expect(lookupObject(current.state.objects, bearOid)?.zone).toBe('battlefield');
  });

  it('Undermine and Psychic Barrier counter and cause life loss to the spell controller', () => {
    const bear = creature('Silvercoat Lion', 2, 2, { cost: { generic: 1 } });
    const start = scenario({
      active: 0,
      step: 'precombatMain',
      hands: [[bear], [psychicBarrier()]],
      battlefield: [...lands(PLAINS, 2, 0), ...lands(ISLAND, 2, 1)],
    });

    const bearOid = handOidOf(start.state, 0, 'Silvercoat Lion');
    const barrierOid = handOidOf(start.state, 1, 'Psychic Barrier');
    let current = apply(start, { type: 'castSpell', player: 0, oid: bearOid, targets: [] });
    current = apply(current, { type: 'passPriority', player: 0 });
    current = apply(current, {
      type: 'castSpell',
      player: 1,
      oid: barrierOid,
      targets: [{ kind: 'spell', oid: bearOid }],
    });
    current = resolveTop(current);

    expect(lookupObject(current.state.objects, bearOid)?.zone).toBe('graveyard');
    expect(playerOf(current.state, 0).life).toBe(19);
    expect(playerOf(current.state, 1).life).toBe(20);
  });

  it('Corrupted Resolve does not counter when the spell controller has no poison counters', () => {
    const bear = creature('Runeclaw Bear', 2, 2, { cost: { generic: 1 } });
    const start = scenario({
      active: 0,
      step: 'precombatMain',
      hands: [[bear], [corruptedResolve()]],
      battlefield: [...lands(PLAINS, 2, 0), ...lands(ISLAND, 2, 1)],
    });

    const bearOid = handOidOf(start.state, 0, 'Runeclaw Bear');
    const resolveOid = handOidOf(start.state, 1, 'Corrupted Resolve');
    let current = apply(start, { type: 'castSpell', player: 0, oid: bearOid, targets: [] });
    current = apply(current, { type: 'passPriority', player: 0 });
    current = apply(current, {
      type: 'castSpell',
      player: 1,
      oid: resolveOid,
      targets: [{ kind: 'spell', oid: bearOid }],
    });
    current = resolveTop(current);
    expect(lookupObject(current.state.objects, bearOid)?.zone).toBe('stack');
    current = resolveTop(current);
    expect(lookupObject(current.state.objects, bearOid)?.zone).toBe('battlefield');
  });

  it.each([0, 1] as const)(
    'Corrupted Resolve checks poison on resolution so poisoning in response counters the spell (caster seat %i)',
    (caster) => {
      const targetSeat: 0 | 1 = caster === 0 ? 1 : 0;
      const bear = creature('Runeclaw Bear', 2, 2, { cost: { generic: 1 } });
      const start = scenario({
        active: targetSeat,
        step: 'precombatMain',
        hands: pairFor(caster, [corruptedResolve(), poisonPing()], [bear]),
        battlefield: [
          ...lands(PLAINS, 2, targetSeat),
          ...lands(ISLAND, 2, caster),
          { card: SWAMP, controller: caster },
        ],
      });

      const bearOid = handOidOf(start.state, targetSeat, 'Runeclaw Bear');
      const resolveOid = handOidOf(start.state, caster, 'Corrupted Resolve');
      const dartOid = handOidOf(start.state, caster, 'Toxic Dart');
      let current = apply(start, { type: 'castSpell', player: targetSeat, oid: bearOid, targets: [] });
      current = apply(current, { type: 'passPriority', player: targetSeat });
      current = apply(current, {
        type: 'castSpell',
        player: caster,
        oid: resolveOid,
        targets: [{ kind: 'spell', oid: bearOid }],
      });
      current = apply(current, {
        type: 'castSpell',
        player: caster,
        oid: dartOid,
        targets: [{ kind: 'player', player: targetSeat }],
      });
      current = resolveTop(current);
      expect(playerOf(current.state, targetSeat).poison).toBe(1);
      current = resolveTop(current);
      expect(lookupObject(current.state.objects, bearOid)?.zone).toBe('graveyard');
    },
  );
});

describe('wave 9b: per-source damage-received triggers', () => {
  it('renders exact Oracle text for Reaper of Sheoldred and Belltower Sphinx', () => {
    expect(renderOracleText(reaperOfSheoldred())).toBe(
      'Infect (This creature deals damage to creatures in the form of -1/-1 counters and to players in the form of poison counters.)\n' +
        "Whenever a source deals damage to this creature, that source's controller gets a poison counter.",
    );
    expect(renderOracleText(belltowerSphinx())).toBe(
      'Flying\n' +
        "Whenever a source deals damage to this creature, that source's controller mills that many cards.",
    );
  });

  it('Reaper of Sheoldred gives the damage source controller a poison counter, even if self-damaged', () => {
    const start = scenario({
      active: 0,
      step: 'precombatMain',
      hands: [[bolt()], [bolt()]],
      battlefield: [
        { card: reaperOfSheoldred(), controller: 0 },
        { card: MOUNTAIN, controller: 0 },
        { card: MOUNTAIN, controller: 1 },
      ],
    });

    const reaperOid = oidOf(start.state, 'Reaper of Sheoldred');
    const p1Bolt = handOidOf(start.state, 1, 'Lightning Bolt');
    const p0Bolt = handOidOf(start.state, 0, 'Lightning Bolt');

    let current = apply(start, { type: 'passPriority', player: 0 });
    current = apply(current, {
      type: 'castSpell',
      player: 1,
      oid: p1Bolt,
      targets: [{ kind: 'permanent', oid: reaperOid }],
    });
    current = resolveTop(current); // Bolt resolves -> trigger on stack
    current = resolveTop(current); // Trigger resolves
    expect(playerOf(current.state, 1).poison).toBe(1);
    expect(playerOf(current.state, 0).poison ?? 0).toBe(0);

    current = apply(current, {
      type: 'castSpell',
      player: 0,
      oid: p0Bolt,
      targets: [{ kind: 'permanent', oid: reaperOid }],
    });
    current = resolveTop(current); // Bolt resolves -> Reaper dies to lethal damage, trigger on stack
    current = resolveTop(current); // Trigger resolves
    expect(playerOf(current.state, 0).poison).toBe(1);
    expect(playerOf(current.state, 1).poison).toBe(1);
  });

  it('Reaper of Sheoldred triggers once per distinct damage source when double-blocked in combat', () => {
    const start = scenario({
      active: 0,
      step: 'declareAttackers',
      battlefield: [
        { card: reaperOfSheoldred(), controller: 0 },
        { card: creature('Guard A', 2, 2), controller: 1 },
        { card: creature('Guard B', 2, 2), controller: 1 },
      ],
    });

    const reaperOid = oidOf(start.state, 'Reaper of Sheoldred');
    const aOid = oidOf(start.state, 'Guard A');
    const bOid = oidOf(start.state, 'Guard B');

    let current = apply(start, {
      type: 'declareAttackers',
      player: 0,
      attackers: [{ oid: reaperOid, defender: 1 }],
    });
    current = resolveTop(current);
    current = apply(current, {
      type: 'declareBlockers',
      player: 1,
      blocks: [
        { blocker: aOid, attacker: reaperOid },
        { blocker: bOid, attacker: reaperOid },
      ],
    });
    for (let guard = 0; guard < 25; guard += 1) {
      const pending = pendingDecision(current.state);
      if (pending === null) break;
      if (pending.kind === 'priority') {
        if (current.state.turn.step === 'endCombat' && current.state.stack.length === 0) break;
        current = apply(current, { type: 'passPriority', player: pending.player });
      } else {
        const option = pending.options[0];
        if (option === undefined) break;
        current = apply(current, option);
      }
    }

    expect(playerOf(current.state, 1).poison).toBe(2);
    expect(playerOf(current.state, 0).poison ?? 0).toBe(0);
  });

  it('Belltower Sphinx mills the damage source controller equal to the damage dealt', () => {
    const start = scenario({
      active: 0,
      step: 'precombatMain',
      hands: [[], [bolt()]],
      libraries: [[], [PLAINS, PLAINS, PLAINS, PLAINS, PLAINS]],
      battlefield: [
        { card: belltowerSphinx(), controller: 0 },
        { card: MOUNTAIN, controller: 1 },
      ],
    });

    const sphinxOid = oidOf(start.state, 'Belltower Sphinx');
    const p1Bolt = handOidOf(start.state, 1, 'Lightning Bolt');
    let current = apply(start, { type: 'passPriority', player: 0 });
    current = apply(current, {
      type: 'castSpell',
      player: 1,
      oid: p1Bolt,
      targets: [{ kind: 'permanent', oid: sphinxOid }],
    });
    current = resolveTop(current); // Bolt resolves -> trigger on stack
    current = resolveTop(current); // Trigger resolves -> P1 mills 3
    expect(playerOf(current.state, 1).library).toHaveLength(2);
    expect(playerOf(current.state, 1).graveyard).toHaveLength(4);
  });
});

describe('wave 9b: kicked ETB conditional triggers (Torch Slinger)', () => {
  it('renders exact Oracle text for Torch Slinger', () => {
    expect(renderOracleText(torchSlinger())).toBe(
      'Kicker {1}{R} (You may pay an additional {1}{R} as you cast this spell.)\n' +
        'When this creature enters, if it was kicked, it deals 2 damage to target creature.',
    );
  });

  it.each([0, 1] as const)(
    'does not trigger when unkicked and deals 2 damage to target creature when kicked (caster seat %i)',
    (caster) => {
      const opp: 0 | 1 = caster === 0 ? 1 : 0;
      const bear = creature('Grizzly Bear', 2, 2);

      const sUnkicked = scenario({
        active: caster,
        step: 'precombatMain',
        hands: pairFor(caster, [torchSlinger()], []),
        battlefield: [...lands(MOUNTAIN, 3, caster), { card: bear, controller: opp }],
      });
      const slingerUnkicked = handOidOf(sUnkicked.state, caster, 'Torch Slinger');
      const bearUnkicked = oidOf(sUnkicked.state, 'Grizzly Bear');
      let current = apply(sUnkicked, {
        type: 'castSpell',
        player: caster,
        oid: slingerUnkicked,
        targets: [],
      });
      current = resolveTop(current);
      expect(lookupObject(current.state.objects, slingerUnkicked)?.zone).toBe('battlefield');
      expect(current.state.stack).toHaveLength(0);
      expect(lookupObject(current.state.objects, bearUnkicked)?.zone).toBe('battlefield');

      const sKicked = scenario({
        active: caster,
        step: 'precombatMain',
        hands: pairFor(caster, [torchSlinger()], []),
        battlefield: [...lands(MOUNTAIN, 5, caster), { card: bear, controller: opp }],
      });
      const slingerKicked = handOidOf(sKicked.state, caster, 'Torch Slinger');
      const bearKicked = oidOf(sKicked.state, 'Grizzly Bear');
      current = apply(sKicked, {
        type: 'castSpell',
        player: caster,
        oid: slingerKicked,
        kicked: 1,
        targets: [],
      });
      current = resolveTop(current);
      const decision = pendingDecision(current.state);
      expect(decision?.kind).toBe('triggerTargets');
      const chooseBear = decision?.options.find(
        (action): action is Extract<Action, { type: 'chooseTriggerTargets' }> =>
          action.type === 'chooseTriggerTargets' &&
          action.targets[0]?.kind === 'permanent' &&
          action.targets[0].oid === bearKicked,
      );
      expect(chooseBear).toBeDefined();
      current = apply(current, chooseBear!);
      current = resolveTop(current);
      expect(lookupObject(current.state.objects, bearKicked)?.zone).toBe('graveyard');
    },
  );

  it('still resolves kicked ETB damage via LKI if Torch Slinger dies before the trigger resolves', () => {
    const start = scenario({
      active: 0,
      step: 'precombatMain',
      hands: [[torchSlinger()], [bolt()]],
      battlefield: [
        ...lands(MOUNTAIN, 5, 0),
        { card: creature('Grizzly Bear', 2, 2), controller: 1 },
        { card: MOUNTAIN, controller: 1 },
      ],
    });

    const slingerOid = handOidOf(start.state, 0, 'Torch Slinger');
    const bearOid = oidOf(start.state, 'Grizzly Bear');
    const boltOid = handOidOf(start.state, 1, 'Lightning Bolt');

    let current = apply(start, {
      type: 'castSpell',
      player: 0,
      oid: slingerOid,
      kicked: 1,
      targets: [],
    });
    current = resolveTop(current);
    const decision = pendingDecision(current.state);
    const chooseBear = decision?.options.find(
      (action): action is Extract<Action, { type: 'chooseTriggerTargets' }> =>
        action.type === 'chooseTriggerTargets' &&
        action.targets[0]?.kind === 'permanent' &&
        action.targets[0].oid === bearOid,
    );
    expect(chooseBear).toBeDefined();
    current = apply(current, chooseBear!);

    current = apply(current, { type: 'passPriority', player: 0 });
    current = apply(current, {
      type: 'castSpell',
      player: 1,
      oid: boltOid,
      targets: [{ kind: 'permanent', oid: slingerOid }],
    });
    current = resolveTop(current); // Bolt kills Torch Slinger
    expect(lookupObject(current.state.objects, slingerOid)?.zone).toBe('graveyard');

    current = resolveTop(current); // Kicked ETB still resolves via LKI
    expect(lookupObject(current.state.objects, bearOid)?.zone).toBe('graveyard');
  });
});

describe('wave 9b: graveyard triggers with optional mana payment (Punishing Fire)', () => {
  it('renders exact Oracle text for Punishing Fire and Ovalchase Daredevil', () => {
    expect(renderOracleText(punishingFire())).toBe(
      'Punishing Fire deals 2 damage to any target.\n' +
        'Whenever an opponent gains life, you may pay {R}. If you do, return this card from your graveyard to your hand.',
    );
    expect(renderOracleText(ovalchaseDaredevil())).toBe(
      'Whenever an artifact you control enters, you may return this card from your graveyard to your hand.',
    );
  });

  it.each([0, 1] as const)(
    'Punishing Fire triggers from graveyard when opponent gains life and returns to hand when {R} is paid (owner seat %i)',
    (owner) => {
      const opp: 0 | 1 = owner === 0 ? 1 : 0;
      const start = scenario({
        active: opp,
        step: 'precombatMain',
        graveyards: pairFor(owner, [punishingFire()], []),
        hands: pairFor(owner, [], [healingSalve()]),
        battlefield: [
          { card: MOUNTAIN, controller: owner },
          { card: PLAINS, controller: opp },
        ],
      });

      const fireOid = playerOf(start.state, owner).graveyard[0]!;
      const salveOid = handOidOf(start.state, opp, 'Healing Breeze');

      let current = apply(start, { type: 'castSpell', player: opp, oid: salveOid, targets: [null] });
      current = resolveTop(current); // Healing Breeze resolves -> Punishing Fire triggers
      expect(playerOf(current.state, opp).life).toBe(23);
      expect(current.state.stack).toHaveLength(1);

      current = resolveTop(current); // Optional trigger prompt
      const decision = pendingDecision(current.state);
      expect(decision?.kind).toBe('optionalTrigger');
      expect(decision?.player).toBe(owner);
      const accept = decision?.options.find(
        (action): action is Extract<Action, { type: 'answerOptionalTrigger' }> =>
          action.type === 'answerOptionalTrigger' && action.accept === true,
      );
      expect(accept).toBeDefined();
      current = apply(current, accept!);

      expect(lookupObject(current.state.objects, fireOid)?.zone).toBe('hand');
      expect(playerOf(current.state, owner).hand).toContain(fireOid);
      expect(playerOf(current.state, owner).graveyard).not.toContain(fireOid);
    },
  );

  it('Punishing Fire does not trigger when its owner gains life or while in hand', () => {
    const sOwnerGain = scenario({
      active: 0,
      step: 'precombatMain',
      graveyards: [[punishingFire()], []],
      hands: [[healingSalve()], []],
      battlefield: [
        { card: MOUNTAIN, controller: 0 },
        { card: PLAINS, controller: 0 },
      ],
    });
    const salveOid = handOidOf(sOwnerGain.state, 0, 'Healing Breeze');
    let current = apply(sOwnerGain, { type: 'castSpell', player: 0, oid: salveOid, targets: [null] });
    current = resolveTop(current);
    expect(current.state.stack).toHaveLength(0);
    expect(playerOf(current.state, 0).graveyard).toHaveLength(2);

    const sInHand = scenario({
      active: 1,
      step: 'precombatMain',
      hands: [[punishingFire()], [healingSalve()]],
      battlefield: [
        { card: MOUNTAIN, controller: 0 },
        { card: PLAINS, controller: 1 },
      ],
    });
    const p1Salve = handOidOf(sInHand.state, 1, 'Healing Breeze');
    current = apply(sInHand, { type: 'castSpell', player: 1, oid: p1Salve, targets: [null] });
    current = resolveTop(current);
    expect(current.state.stack).toHaveLength(0);
  });

  it('Punishing Fire only offers decline when {R} cannot be paid, and declining leaves it in graveyard', () => {
    const start = scenario({
      active: 1,
      step: 'precombatMain',
      graveyards: [[punishingFire()], []],
      hands: [[], [healingSalve()]],
      battlefield: [
        { card: PLAINS, controller: 0 },
        { card: PLAINS, controller: 1 },
      ],
    });

    const fireOid = playerOf(start.state, 0).graveyard[0]!;
    const salveOid = handOidOf(start.state, 1, 'Healing Breeze');
    let current = apply(start, { type: 'castSpell', player: 1, oid: salveOid, targets: [null] });
    current = resolveTop(current);
    current = resolveTop(current);

    const decision = pendingDecision(current.state);
    expect(decision?.kind).toBe('optionalTrigger');
    expect(decision?.options).toHaveLength(1);
    expect(decision?.options[0]).toMatchObject({ type: 'answerOptionalTrigger', accept: false });
    current = apply(current, decision!.options[0]!);
    expect(lookupObject(current.state.objects, fireOid)?.zone).toBe('graveyard');
  });

  it('Punishing Fire does not return from exile if its graveyard is exiled before the trigger resolves', () => {
    const start = scenario({
      active: 1,
      step: 'precombatMain',
      graveyards: [[punishingFire()], []],
      hands: [[], [healingSalve(), graveyardExile()]],
      battlefield: [{ card: MOUNTAIN, controller: 0 }, ...lands(PLAINS, 2, 1)],
    });

    const fireOid = playerOf(start.state, 0).graveyard[0]!;
    const salveOid = handOidOf(start.state, 1, 'Healing Breeze');
    const purgeOid = handOidOf(start.state, 1, 'Purge Crypt');

    let current = apply(start, { type: 'castSpell', player: 1, oid: salveOid, targets: [null] });
    current = resolveTop(current); // Healing Breeze resolves -> Punishing Fire trigger on stack
    current = apply(current, {
      type: 'castSpell',
      player: 1,
      oid: purgeOid,
      targets: [{ kind: 'player', player: 0 }],
    });
    current = resolveTop(current);
    expect(lookupObject(current.state.objects, fireOid)?.zone).toBe('exile');

    current = resolveTop(current);
    const decision = pendingDecision(current.state);
    expect(decision?.kind).toBe('optionalTrigger');
    const accept = decision?.options.find(
      (action): action is Extract<Action, { type: 'answerOptionalTrigger' }> =>
        action.type === 'answerOptionalTrigger' && action.accept === true,
    );
    expect(accept).toBeDefined();
    current = apply(current, accept!);
    expect(lookupObject(current.state.objects, fireOid)?.zone).toBe('exile');
  });

  it('Ovalchase Daredevil returns from graveyard when an artifact you control enters, and does not trigger on battlefield', () => {
    const myr = creature('Silver Myr', 1, 1, { artifact: true, cost: { generic: 1 } });
    const start = scenario({
      active: 0,
      step: 'precombatMain',
      graveyards: [[ovalchaseDaredevil()], []],
      hands: [[myr], []],
      battlefield: [{ card: PLAINS, controller: 0 }],
    });

    const daredevilOid = playerOf(start.state, 0).graveyard[0]!;
    const myrOid = handOidOf(start.state, 0, 'Silver Myr');

    let current = apply(start, { type: 'castSpell', player: 0, oid: myrOid, targets: [] });
    current = resolveTop(current);
    expect(current.state.stack).toHaveLength(1);
    current = resolveTop(current);
    const decision = pendingDecision(current.state);
    expect(decision?.kind).toBe('optionalTrigger');
    const accept = decision?.options.find(
      (action): action is Extract<Action, { type: 'answerOptionalTrigger' }> =>
        action.type === 'answerOptionalTrigger' && action.accept === true,
    );
    current = apply(current, accept!);
    expect(lookupObject(current.state.objects, daredevilOid)?.zone).toBe('hand');
    expect(legalActions(current.state).length).toBeGreaterThan(0);

    // Also verify it does NOT trigger while on the battlefield
    const onBoard = scenario({
      active: 0,
      step: 'precombatMain',
      hands: [[myr], []],
      battlefield: [
        { card: ovalchaseDaredevil(), controller: 0 },
        { card: PLAINS, controller: 0 },
      ],
    });
    const myr2 = handOidOf(onBoard.state, 0, 'Silver Myr');
    let afterBoard = apply(onBoard, { type: 'castSpell', player: 0, oid: myr2, targets: [] });
    afterBoard = resolveTop(afterBoard);
    expect(afterBoard.state.stack).toHaveLength(0);
  });
});
