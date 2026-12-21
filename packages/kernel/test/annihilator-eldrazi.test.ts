import { KeywordAbilitySchema, mana, renderOracleText } from '@mtg/dsl';
import type { AbilityInput, Card, KeywordAbility } from '@mtg/dsl';
import {
  beginTrace,
  legalActions,
  lookupObject,
  onlyObject,
  opponentOf,
  pendingDecision,
  powerOf,
  scenario,
  toughnessOf,
  validateAction,
  type Action,
  type ObjectId,
  type PlayerId,
  type ReduceResult,
} from '@mtg/kernel';
import { describe, expect, it } from 'vitest';
import { artifact, creature, FOREST, instant, MOUNTAIN, planeswalker, PLAINS } from './cards';
import { abilities, withContinuous } from './continuous-helpers';
import { apply, handOidOf, oidOf } from './helpers';

function annihilator(count: number): KeywordAbility {
  return KeywordAbilitySchema.parse({ kind: 'annihilator', count, printedReminder: true });
}

const CRUSHER = creature("Ulamog's Crusher", 8, 8, {
  cost: { generic: 8 },
  subtypes: ['Eldrazi'],
  keywordAbilities: [annihilator(2)],
  abilities: [
    {
      kind: 'static',
      scope: 'self',
      subtype: null,
      printedSubjectReference: 'thisCreature',
      modification: { kind: 'attacksEachCombatIfAble' },
    },
  ],
});

const ARTISAN = creature('Artisan of Kozilek', 10, 9, {
  cost: { generic: 9 },
  subtypes: ['Eldrazi'],
  keywordAbilities: [
    KeywordAbilitySchema.parse({ kind: 'annihilator', count: 2, printedReminder: true, printedLast: true }),
  ],
  abilities: [
    {
      kind: 'triggered',
      condition: 'youCastThisSpell',
      optional: true,
      effects: [
        {
          kind: 'returnFromGraveyard',
          target: { kind: 'targetCardInYourGraveyard', filter: { cardTypes: ['creature'] } },
        },
      ],
    },
  ],
});

const MYCOSYNTH_FIEND = creature('Mycosynth Fiend', 2, 2, {
  cost: { generic: 2, G: 1 },
  subtypes: ['Phyrexian', 'Horror'],
  abilities: [
    {
      kind: 'static',
      scope: 'self',
      subtype: null,
      printedSubjectReference: 'thisCreature',
      modification: {
        kind: 'statBonusPer',
        power: 1,
        toughness: 1,
        each: { kind: 'playerPoisonCounters', whose: 'opponent' },
      },
    },
  ],
});

const PANIC_SPELLBOMB = artifact('Panic Spellbomb', { generic: 1 }, [
  {
    kind: 'activated',
    cost: { mana: mana({}), tapSelf: true, sacrificeSelf: true },
    printedSourceReference: 'thisArtifact',
    effects: [{ kind: 'cantBlockThisTurn', target: { kind: 'targetCreature' } }],
  },
  {
    kind: 'triggered',
    condition: 'selfPutIntoGraveyardFromBattlefield',
    optional: true,
    optionalControllerPayment: { cost: mana({ R: 1 }) },
    printedSourceReference: 'thisArtifact',
    effects: [{ kind: 'drawCards', count: 1, target: { kind: 'noTarget' } }],
  },
]);

const COUNTERSPELL = instant('Cancel', [{ kind: 'counterSpell' }], { generic: 1, U: 2 });

const MURDER = instant('Murder', [{ kind: 'destroyPermanent', target: { kind: 'targetCreature' } }], {
  generic: 1,
  B: 2,
});

const GIVE_POISON = instant(
  'Infectious Sting',
  [{ kind: 'givePoisonCounters', count: 2, target: { kind: 'targetPlayer' } }],
  { B: 1 },
);

function pickAction(
  current: ReduceResult,
  predicate: (action: Action) => boolean,
  label = 'matching action',
): ReduceResult {
  const chosen = legalActions(current.state).find(predicate);
  if (chosen === undefined) {
    throw new Error(`missing ${label}; pending=${JSON.stringify(pendingDecision(current.state))}`);
  }
  expect(validateAction(current.state, chosen)).toBeNull();
  return apply(current, chosen);
}

function untilDecision(current: ReduceResult, kind: string): ReduceResult {
  for (let i = 0; i < 30; i += 1) {
    const decision = pendingDecision(current.state);
    if (decision?.kind === kind) return current;
    if (decision?.kind !== 'priority') {
      throw new Error(`unexpected decision ${JSON.stringify(decision)} while waiting for ${kind}`);
    }
    current = apply(current, { type: 'passPriority', player: decision.player });
  }
  throw new Error(`did not reach ${kind}`);
}

function passBoth(current: ReduceResult): ReduceResult {
  for (let i = 0; i < 2; i += 1) {
    const decision = pendingDecision(current.state);
    if (decision?.kind !== 'priority') {
      throw new Error(`expected priority while passing, got ${JSON.stringify(decision)}`);
    }
    current = apply(current, { type: 'passPriority', player: decision.player });
  }
  return current;
}

function resolveAllStack(current: ReduceResult): ReduceResult {
  for (let i = 0; i < 30 && current.state.stack.length > 0; i += 1) {
    const decision = pendingDecision(current.state);
    if (decision?.kind !== 'priority') break;
    current = apply(current, { type: 'passPriority', player: decision.player });
  }
  return current;
}

function withMana(
  current: ReduceResult,
  player: PlayerId,
  pool: Partial<Record<'W' | 'U' | 'B' | 'R' | 'G' | 'C', number>>,
): ReduceResult {
  const seat = current.state.players[player];
  const players: [typeof seat, typeof seat] =
    player === 0
      ? [{ ...seat, pool: { ...seat.pool, ...pool } }, current.state.players[1]]
      : [current.state.players[0], { ...seat, pool: { ...seat.pool, ...pool } }];
  return { ...current, state: { ...current.state, players } };
}

function zoneOf(current: ReduceResult, oid: ObjectId): string | undefined {
  return lookupObject(current.state.objects, oid)?.zone;
}

describe('CR 702.86 Annihilator and ROE Eldrazi', () => {
  it('renders exact Oracle text for Crusher, Artisan, Mycosynth Fiend, and Panic Spellbomb', () => {
    expect(renderOracleText(CRUSHER)).toBe(
      'Annihilator 2 (Whenever this creature attacks, defending player sacrifices two permanents of their choice.)\nThis creature attacks each combat if able.',
    );
    expect(renderOracleText(ARTISAN)).toBe(
      'When you cast this spell, you may return target creature card from your graveyard to the battlefield.\nAnnihilator 2 (Whenever this creature attacks, defending player sacrifices two permanents of their choice.)',
    );
    expect(renderOracleText(MYCOSYNTH_FIEND)).toBe(
      'This creature gets +1/+1 for each poison counter your opponents have.',
    );
    expect(renderOracleText(PANIC_SPELLBOMB)).toBe(
      "{T}, Sacrifice this artifact: Target creature can't block this turn.\nWhen this artifact is put into a graveyard from the battlefield, you may pay {R}. If you do, draw a card.",
    );
  });

  it.each([0, 1] as const)(
    'triggers Annihilator 2 when attacking and defending player chooses two permanents across card types (seat %s)',
    (attackerSeat) => {
      const defenderSeat = opponentOf(attackerSeat);
      const relic = artifact('Mind Stone', { generic: 2 });
      const bear = creature('Grizzly Bears', 2, 2);
      const start = scenario({
        active: attackerSeat,
        step: 'precombatMain',
        battlefield: [
          { card: CRUSHER, controller: attackerSeat, summoningSick: false },
          { card: PLAINS, controller: defenderSeat },
          { card: relic, controller: defenderSeat },
          { card: bear, controller: defenderSeat, summoningSick: false },
        ],
      });
      const crusherOid = oidOf(start.state, "Ulamog's Crusher");
      const plainsOid = oidOf(start.state, 'Plains');
      const relicOid = oidOf(start.state, 'Mind Stone');
      const bearOid = oidOf(start.state, 'Grizzly Bears');

      const atDeclare = untilDecision(start, 'declareAttackers');
      // Ulamog's Crusher attacks each combat if able: declaring zero attackers is illegal.
      expect(
        validateAction(atDeclare.state, {
          type: 'declareAttackers',
          player: attackerSeat,
          attackers: [],
        }),
      ).not.toBeNull();

      const declared = apply(atDeclare, {
        type: 'declareAttackers',
        player: attackerSeat,
        attackers: [{ oid: crusherOid, defender: defenderSeat }],
      });
      // Annihilator 2 trigger is on the stack before blockers.
      expect(declared.state.stack).toHaveLength(1);
      expect(declared.state.stack[0]?.annihilator).toEqual({
        count: 2,
        defendingPlayer: defenderSeat,
      });

      const resolving = passBoth(declared);
      const decision1 = pendingDecision(resolving.state);
      expect(decision1?.kind).toBe('permanentSacrifice');
      expect(decision1?.player).toBe(defenderSeat);

      // Defending player chooses a land and an artifact, keeping their creature.
      const firstChoice = pickAction(
        resolving,
        (action) => action.type === 'sacrificePermanent' && action.oid === plainsOid,
        'sacrifice Plains',
      );
      expect(pendingDecision(firstChoice.state)?.kind).toBe('permanentSacrifice');
      // Still simultaneous: Plains has not left battlefield until all N choices are made.
      expect(zoneOf(firstChoice, plainsOid)).toBe('battlefield');

      const afterSacrifice = pickAction(
        firstChoice,
        (action) => action.type === 'sacrificePermanent' && action.oid === relicOid,
        'sacrifice Mind Stone',
      );
      expect(zoneOf(afterSacrifice, plainsOid)).toBe('graveyard');
      expect(zoneOf(afterSacrifice, relicOid)).toBe('graveyard');
      expect(zoneOf(afterSacrifice, bearOid)).toBe('battlefield');
    },
  );

  it.each([0, 1] as const)(
    'sacrifices all controlled permanents when defending player controls fewer than N, and resolves cleanly at 0 (seat %s)',
    (attackerSeat) => {
      const defenderSeat = opponentOf(attackerSeat);
      // Case 1: defending player controls only 1 permanent vs Annihilator 2.
      const onePerm = scenario({
        active: attackerSeat,
        step: 'precombatMain',
        battlefield: [
          { card: CRUSHER, controller: attackerSeat, summoningSick: false },
          { card: PLAINS, controller: defenderSeat },
        ],
      });
      const crusherOid = oidOf(onePerm.state, "Ulamog's Crusher");
      const plainsOid = oidOf(onePerm.state, 'Plains');
      const declaredOne = apply(untilDecision(onePerm, 'declareAttackers'), {
        type: 'declareAttackers',
        player: attackerSeat,
        attackers: [{ oid: crusherOid, defender: defenderSeat }],
      });
      const resolvedOne = passBoth(declaredOne);
      expect(zoneOf(resolvedOne, plainsOid)).toBe('graveyard');
      expect(pendingDecision(resolvedOne.state)?.kind).toBe('priority');

      // Case 2: defending player controls 0 permanents vs Annihilator 2.
      const zeroPerm = scenario({
        active: attackerSeat,
        step: 'precombatMain',
        battlefield: [{ card: CRUSHER, controller: attackerSeat, summoningSick: false }],
      });
      const crusherZero = oidOf(zeroPerm.state, "Ulamog's Crusher");
      const declaredZero = apply(untilDecision(zeroPerm, 'declareAttackers'), {
        type: 'declareAttackers',
        player: attackerSeat,
        attackers: [{ oid: crusherZero, defender: defenderSeat }],
      });
      const resolvedZero = passBoth(declaredZero);
      expect(resolvedZero.state.stack).toHaveLength(0);
      expect(pendingDecision(resolvedZero.state)?.kind).toBe('priority');
    },
  );

  it.each([0, 1] as const)(
    'still resolves Annihilator if the attacking Eldrazi is destroyed before the trigger resolves (seat %s)',
    (attackerSeat) => {
      const defenderSeat = opponentOf(attackerSeat);
      const start = withMana(
        scenario({
          active: attackerSeat,
          step: 'precombatMain',
          hands: attackerSeat === 0 ? [[], [MURDER]] : [[MURDER], []],
          battlefield: [
            { card: CRUSHER, controller: attackerSeat, summoningSick: false },
            { card: PLAINS, controller: defenderSeat },
            { card: MOUNTAIN, controller: defenderSeat },
          ],
        }),
        defenderSeat,
        { B: 3 },
      );
      const crusherOid = oidOf(start.state, "Ulamog's Crusher");
      const plainsOid = oidOf(start.state, 'Plains');
      const mountainOid = oidOf(start.state, 'Mountain');
      const murderOid = handOidOf(start.state, defenderSeat, 'Murder');

      const declared = apply(untilDecision(start, 'declareAttackers'), {
        type: 'declareAttackers',
        player: attackerSeat,
        attackers: [{ oid: crusherOid, defender: defenderSeat }],
      });
      // Active player passes priority; defending player casts Murder targeting Crusher.
      const passedToDefender = withMana(
        apply(declared, { type: 'passPriority', player: attackerSeat }),
        defenderSeat,
        { B: 3 },
      );
      const castMurder = pickAction(
        passedToDefender,
        (action) =>
          action.type === 'castSpell' &&
          action.oid === murderOid &&
          action.targets[0]?.kind === 'permanent' &&
          action.targets[0].oid === crusherOid,
        'cast Murder on Crusher',
      );
      const afterMurder = passBoth(castMurder);
      expect(zoneOf(afterMurder, crusherOid)).toBe('graveyard');
      // Annihilator trigger is still on the stack and resolves independently (CR 113.7a).
      expect(afterMurder.state.stack).toHaveLength(1);
      const afterTrigger = passBoth(afterMurder);
      expect(zoneOf(afterTrigger, plainsOid)).toBe('graveyard');
      expect(zoneOf(afterTrigger, mountainOid)).toBe('graveyard');
    },
  );

  it('does NOT trigger Annihilator when blocking, and triggers each instance separately (CR 702.86b)', () => {
    const bear = creature('Attacker Bear', 2, 2);
    const blockStart = scenario({
      active: 0,
      step: 'precombatMain',
      battlefield: [
        { card: bear, controller: 0, summoningSick: false },
        { card: PLAINS, controller: 0 },
        { card: CRUSHER, controller: 1, summoningSick: false },
      ],
    });
    const bearOid = oidOf(blockStart.state, 'Attacker Bear');
    const crusherOid = oidOf(blockStart.state, "Ulamog's Crusher");
    const plainsOid = oidOf(blockStart.state, 'Plains');

    const attacked = apply(untilDecision(blockStart, 'declareAttackers'), {
      type: 'declareAttackers',
      player: 0,
      attackers: [{ oid: bearOid, defender: 1 }],
    });
    const atBlockers = untilDecision(attacked, 'declareBlockers');
    const blocked = apply(atBlockers, {
      type: 'declareBlockers',
      player: 1,
      blocks: [{ blocker: crusherOid, attacker: bearOid }],
    });
    expect(blocked.state.stack).toHaveLength(0);
    expect(zoneOf(blocked, plainsOid)).toBe('battlefield');

    // CR 702.86b: multiple Annihilator instances (printed Annihilator 1 + granted Annihilator 2) trigger separately.
    const singleEldrazi = creature('Double Annihilator', 5, 5, {
      cost: { generic: 6 },
      keywordAbilities: [annihilator(1)],
    });
    const multiBase = scenario({
      active: 0,
      step: 'precombatMain',
      battlefield: [
        { card: singleEldrazi, controller: 0, summoningSick: false },
        { card: PLAINS, controller: 1 },
        { card: MOUNTAIN, controller: 1 },
        { card: FOREST, controller: 1 },
        { card: artifact('Spare Rock', { generic: 1 }), controller: 1 },
      ],
    });
    const doubleOid = oidOf(multiBase.state, 'Double Annihilator');
    const multiStart: ReduceResult = {
      ...multiBase,
      state: withContinuous(multiBase.state, [
        abilities(onlyObject(doubleOid), { addKeywordAbilities: [annihilator(2)] }, { source: doubleOid }),
      ]),
    };
    const multiDeclared = apply(untilDecision(multiStart, 'declareAttackers'), {
      type: 'declareAttackers',
      player: 0,
      attackers: [{ oid: doubleOid, defender: 1 }],
    });
    expect(multiDeclared.state.stack).toHaveLength(2);
    // First resolving trigger (top of stack: Annihilator 2) -> choose 2 of 4 permanents.
    const firstAsk = passBoth(multiDeclared);
    expect(pendingDecision(firstAsk.state)?.kind).toBe('permanentSacrifice');
    const firstSac1 = pickAction(
      firstAsk,
      (action) => action.type === 'sacrificePermanent',
      'first annihilator sacrifice 1',
    );
    const firstSac2 = pickAction(
      firstSac1,
      (action) => action.type === 'sacrificePermanent',
      'first annihilator sacrifice 2',
    );
    expect(
      firstSac2.state.battlefield.filter(
        (oid) => lookupObject(firstSac2.state.objects, oid)?.controller === 1,
      ),
    ).toHaveLength(2);
    // Second resolving trigger (Annihilator 1) -> choose 1 of remaining 2 permanents.
    const secondAsk = passBoth(firstSac2);
    expect(pendingDecision(secondAsk.state)?.kind).toBe('permanentSacrifice');
    const secondSac = pickAction(
      secondAsk,
      (action) => action.type === 'sacrificePermanent',
      'second annihilator sacrifice',
    );
    expect(
      secondSac.state.battlefield.filter(
        (oid) => lookupObject(secondSac.state.objects, oid)?.controller === 1,
      ),
    ).toHaveLength(1);
  });

  it('triggers Annihilator against the controller of an attacked planeswalker', () => {
    const walker = planeswalker('Jace Probe', 4, []);
    const start = scenario({
      active: 0,
      step: 'precombatMain',
      battlefield: [
        { card: CRUSHER, controller: 0, summoningSick: false },
        { card: walker, controller: 1 },
        { card: PLAINS, controller: 1 },
      ],
    });
    const crusherOid = oidOf(start.state, "Ulamog's Crusher");
    const walkerOid = oidOf(start.state, 'Jace Probe');
    const plainsOid = oidOf(start.state, 'Plains');
    const declared = apply(untilDecision(start, 'declareAttackers'), {
      type: 'declareAttackers',
      player: 0,
      attackers: [{ oid: crusherOid, defender: { kind: 'planeswalker', oid: walkerOid } }],
    });
    expect(declared.state.stack[0]?.annihilator).toEqual({ count: 2, defendingPlayer: 1 });
    const resolved = passBoth(declared);
    expect(zoneOf(resolved, walkerOid)).toBe('graveyard');
    expect(zoneOf(resolved, plainsOid)).toBe('graveyard');
  });
});

describe('Artisan of Kozilek on-cast trigger (CR 603.2 / CR 603.3)', () => {
  it.each([0, 1] as const)(
    'fires on cast, optionally returns target creature card from graveyard, and supports declining (seat %s)',
    (casterSeat) => {
      const targetBear = creature('Dead Bear', 2, 2);
      const base = withMana(
        scenario({
          active: casterSeat,
          step: 'precombatMain',
          hands: casterSeat === 0 ? [[ARTISAN], []] : [[], [ARTISAN]],
          graveyards: casterSeat === 0 ? [[targetBear], []] : [[], [targetBear]],
        }),
        casterSeat,
        { C: 9 },
      );
      const artisanOid = handOidOf(base.state, casterSeat, 'Artisan of Kozilek');
      const bearOid = base.state.players[casterSeat].graveyard[0]!;

      // Branch A: cast, target Dead Bear, accept optional return.
      const cast = pickAction(
        base,
        (action) => action.type === 'castSpell' && action.oid === artisanOid,
        'cast Artisan of Kozilek',
      );
      expect(pendingDecision(cast.state)?.kind).toBe('triggerTargets');
      const targeted = pickAction(
        cast,
        (action) =>
          action.type === 'chooseTriggerTargets' &&
          action.targets[0]?.kind === 'card' &&
          action.targets[0].oid === bearOid,
        'target Dead Bear in graveyard',
      );
      // Stack has Artisan on bottom, cast trigger on top.
      expect(targeted.state.stack).toHaveLength(2);
      const asked = passBoth(targeted);
      expect(pendingDecision(asked.state)?.kind).toBe('optionalTrigger');
      const accepted = pickAction(
        asked,
        (action) => action.type === 'answerOptionalTrigger' && action.accept,
        'accept Artisan return',
      );
      expect(zoneOf(accepted, bearOid)).toBe('battlefield');
      const finished = resolveAllStack(accepted);
      expect(zoneOf(finished, artisanOid)).toBe('battlefield');

      // Branch B: cast, target Dead Bear, decline optional return.
      const declined = pickAction(
        asked,
        (action) => action.type === 'answerOptionalTrigger' && !action.accept,
        'decline Artisan return',
      );
      expect(zoneOf(declined, bearOid)).toBe('graveyard');
      const finishedDecline = resolveAllStack(declined);
      expect(zoneOf(finishedDecline, artisanOid)).toBe('battlefield');
      expect(zoneOf(finishedDecline, bearOid)).toBe('graveyard');
    },
  );

  it.each([0, 1] as const)(
    'still resolves Artisan cast trigger even when Artisan itself is countered (seat %s)',
    (casterSeat) => {
      const oppSeat = opponentOf(casterSeat);
      const targetBear = creature('Fallen Hydra', 4, 4);
      const start = withMana(
        withMana(
          scenario({
            active: casterSeat,
            step: 'precombatMain',
            hands: casterSeat === 0 ? [[ARTISAN], [COUNTERSPELL]] : [[COUNTERSPELL], [ARTISAN]],
            graveyards: casterSeat === 0 ? [[targetBear], []] : [[], [targetBear]],
          }),
          casterSeat,
          { C: 9 },
        ),
        oppSeat,
        { U: 3 },
      );
      const artisanOid = handOidOf(start.state, casterSeat, 'Artisan of Kozilek');
      const cancelOid = handOidOf(start.state, oppSeat, 'Cancel');
      const hydraOid = start.state.players[casterSeat].graveyard[0]!;

      const cast = pickAction(
        start,
        (action) => action.type === 'castSpell' && action.oid === artisanOid,
        'cast Artisan',
      );
      const targeted = pickAction(
        cast,
        (action) =>
          action.type === 'chooseTriggerTargets' &&
          action.targets[0]?.kind === 'card' &&
          action.targets[0].oid === hydraOid,
        'target Fallen Hydra',
      );
      // Active player passes priority; opponent counters Artisan of Kozilek on the stack!
      const toOpp = apply(targeted, { type: 'passPriority', player: casterSeat });
      const countered = pickAction(
        toOpp,
        (action) =>
          action.type === 'castSpell' &&
          action.oid === cancelOid &&
          action.targets[0]?.kind === 'spell' &&
          action.targets[0].oid === artisanOid,
        'counter Artisan of Kozilek',
      );
      const afterCancel = passBoth(countered);
      expect(zoneOf(afterCancel, artisanOid)).toBe('graveyard');
      // Cast trigger is still on the stack and resolves!
      expect(afterCancel.state.stack).toHaveLength(1);
      const asked = passBoth(afterCancel);
      expect(pendingDecision(asked.state)?.kind).toBe('optionalTrigger');
      const accepted = pickAction(
        asked,
        (action) => action.type === 'answerOptionalTrigger' && action.accept,
        'accept return after counterspell',
      );
      expect(zoneOf(accepted, hydraOid)).toBe('battlefield');
      expect(zoneOf(accepted, artisanOid)).toBe('graveyard');
    },
  );

  it('casts Artisan cleanly when caster has no creature cards in their graveyard', () => {
    const start = withMana(
      scenario({
        active: 0,
        step: 'precombatMain',
        hands: [[ARTISAN], []],
      }),
      0,
      { C: 9 },
    );
    const artisanOid = handOidOf(start.state, 0, 'Artisan of Kozilek');
    const cast = pickAction(
      start,
      (action) => action.type === 'castSpell' && action.oid === artisanOid,
      'cast Artisan with empty graveyard',
    );
    // Trigger has no legal targets and is removed cleanly per CR 603.3d; only Artisan is on the stack.
    expect(cast.state.stack).toHaveLength(1);
    const resolved = resolveAllStack(cast);
    expect(zoneOf(resolved, artisanOid)).toBe('battlefield');
  });
});

describe('Mycosynth Fiend opponent-poison scaling and Spellbomb dies-may-pay-draw', () => {
  it.each([0, 1] as const)(
    'scales Mycosynth Fiend +1/+1 for each poison counter opponents have, ignoring own poison (seat %s)',
    (controllerSeat) => {
      const oppSeat = opponentOf(controllerSeat);
      const start = withMana(
        scenario({
          active: controllerSeat,
          step: 'precombatMain',
          hands: controllerSeat === 0 ? [[GIVE_POISON, GIVE_POISON], []] : [[], [GIVE_POISON, GIVE_POISON]],
          battlefield: [{ card: MYCOSYNTH_FIEND, controller: controllerSeat, summoningSick: false }],
        }),
        controllerSeat,
        { B: 2 },
      );
      const fiendOid = oidOf(start.state, 'Mycosynth Fiend');
      expect(powerOf(start.state, fiendOid)).toBe(2);
      expect(toughnessOf(start.state, fiendOid)).toBe(2);

      // Give opponent 2 poison counters -> Fiend becomes 4/4.
      const castOpp = pickAction(
        start,
        (action) =>
          action.type === 'castSpell' &&
          action.targets[0]?.kind === 'player' &&
          action.targets[0].player === oppSeat,
        'poison opponent',
      );
      const afterOppPoison = resolveAllStack(castOpp);
      expect(afterOppPoison.state.players[oppSeat].poison).toBe(2);
      expect(powerOf(afterOppPoison.state, fiendOid)).toBe(4);
      expect(toughnessOf(afterOppPoison.state, fiendOid)).toBe(4);

      // Give controller 2 poison counters -> Fiend stays 4/4 (opponent-only tally).
      const castSelf = pickAction(
        afterOppPoison,
        (action) =>
          action.type === 'castSpell' &&
          action.targets[0]?.kind === 'player' &&
          action.targets[0].player === controllerSeat,
        'poison self',
      );
      const afterSelfPoison = resolveAllStack(castSelf);
      expect(afterSelfPoison.state.players[controllerSeat].poison).toBe(2);
      expect(powerOf(afterSelfPoison.state, fiendOid)).toBe(4);
      expect(toughnessOf(afterSelfPoison.state, fiendOid)).toBe(4);
    },
  );

  it.each([0, 1] as const)(
    'triggers Panic Spellbomb dies-may-pay-{R}-to-draw on sacrifice (pay draws, decline leaves mana) (seat %s)',
    (seat) => {
      const targetCreature = creature('Target Bear', 2, 2);
      const start = withMana(
        scenario({
          active: seat,
          step: 'precombatMain',
          libraries: seat === 0 ? [[FOREST], [PLAINS]] : [[PLAINS], [FOREST]],
          battlefield: [
            { card: PANIC_SPELLBOMB, controller: seat },
            { card: targetCreature, controller: opponentOf(seat) },
          ],
        }),
        seat,
        { R: 1 },
      );
      const bombOid = oidOf(start.state, 'Panic Spellbomb');
      const bearOid = oidOf(start.state, 'Target Bear');

      const activated = pickAction(
        start,
        (action) =>
          action.type === 'activateAbility' &&
          action.oid === bombOid &&
          action.targets[0]?.kind === 'permanent' &&
          action.targets[0].oid === bearOid,
        'activate Panic Spellbomb',
      );
      expect(zoneOf(activated, bombOid)).toBe('graveyard');
      // Stack has activated ability on bottom, dies trigger on top.
      expect(activated.state.stack).toHaveLength(2);
      const asked = passBoth(activated);
      expect(pendingDecision(asked.state)?.kind).toBe('optionalTrigger');

      // Branch A: pay {R} -> draws a card and spends {R}.
      const paid = pickAction(
        asked,
        (action) => action.type === 'answerOptionalTrigger' && action.accept,
        'pay {R} to draw',
      );
      expect(paid.state.players[seat].hand).toHaveLength(1);
      expect(paid.state.players[seat].pool.R).toBe(0);

      // Branch B: decline -> draws nothing and preserves {R}.
      const declined = pickAction(
        asked,
        (action) => action.type === 'answerOptionalTrigger' && !action.accept,
        'decline Spellbomb draw',
      );
      expect(declined.state.players[seat].hand).toHaveLength(0);
      expect(declined.state.players[seat].pool.R).toBe(1);
    },
  );

  // Sanity check that an unused AbilityInput / Card / beginTrace import is never left dangling.
  it('keeps helper types aligned', () => {
    const sample: AbilityInput = {
      kind: 'static',
      scope: 'self',
      subtype: null,
      modification: { kind: 'attacksEachCombatIfAble' },
    };
    const card: Card = CRUSHER;
    expect(beginTrace(scenario({ active: 0 }).state).events).toHaveLength(0);
    expect(sample.kind).toBe('static');
    expect(card.name).toBe("Ulamog's Crusher");
  });
});
