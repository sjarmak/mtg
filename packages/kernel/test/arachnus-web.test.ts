import { parseCard, renderOracleText, validateCard, type Card } from '@mtg/dsl';
import {
  attachmentOf,
  beginTrace,
  characteristicsOf,
  conditionHolds,
  derivedCharacteristics,
  eligibleAttackers,
  eligibleBlockers,
  legalActions,
  lookupObject,
  moveObject,
  pendingDecision,
  scenario,
  stateFingerprint,
  updateObject,
  type Action,
  type GameState,
  type ObjectId,
  type ReduceResult,
} from '@mtg/kernel';
import { describe, expect, it } from 'vitest';
import { attachAuraTo } from '../src/attach';
import { artifact, creature, FOREST, instant, ISLAND, lands, PLAINS, SWAMP } from './cards';
import { apply } from './helpers';

const ARACHNUS_WEB: Card = parseCard({
  kind: 'enchantment',
  id: 'm12-arachnus-web',
  name: 'Arachnus Web',
  rarity: 'common',
  set: { code: 'M12', collectorNumber: 163 },
  manaCost: { generic: 2, G: 1 },
  colors: ['G'],
  subtypes: ['Aura'],
  aura: {
    enchant: 'creature',
    printedModificationsBeforeAbilities: true,
    modifications: [{ kind: 'cantAttack' }, { kind: 'cantBlock' }, { kind: 'cantActivateAbilities' }],
  },
  abilities: [
    {
      kind: 'triggered',
      condition: 'beginningOfEndStep',
      interveningIf: { kind: 'enchantedCreaturePowerAtLeast', atLeast: 4 },
      effects: [{ kind: 'destroyPermanent', target: { kind: 'selfPermanent' } }],
      printedSourceReference: 'thisAura',
    },
  ],
} as never);

const DOMESTICATION: Card = parseCard({
  kind: 'enchantment',
  id: 'm14-domestication',
  name: 'Domestication',
  rarity: 'rare',
  set: { code: 'M14', collectorNumber: 53 },
  manaCost: { generic: 2, U: 2 },
  colors: ['U'],
  subtypes: ['Aura'],
  aura: {
    enchant: 'creature',
    printedModificationsBeforeAbilities: true,
    modifications: [{ kind: 'gainControl' }],
  },
  abilities: [
    {
      kind: 'triggered',
      condition: 'beginningOfYourEndStep',
      interveningIf: { kind: 'enchantedCreaturePowerAtLeast', atLeast: 4 },
      effects: [{ kind: 'sacrificeSelf', target: { kind: 'selfPermanent' } }],
      printedSourceReference: 'thisAura',
    },
  ],
} as never);

const HOLY_STRENGTH: Card = parseCard({
  kind: 'enchantment',
  id: 'm12-holy-strength',
  name: 'Holy Strength',
  rarity: 'common',
  set: { code: 'M12', collectorNumber: 22 },
  manaCost: { W: 1 },
  colors: ['W'],
  subtypes: ['Aura'],
  aura: {
    enchant: 'creature',
    modifications: [{ kind: 'statBonus', power: 1, toughness: 2 }],
  },
} as never);

const GLORIOUS_ANTHEM: Card = parseCard({
  kind: 'enchantment',
  id: 'm12-glorious-anthem',
  name: 'Glorious Anthem',
  rarity: 'rare',
  set: { code: 'M12', collectorNumber: 17 },
  manaCost: { generic: 1, W: 2 },
  colors: ['W'],
  abilities: [
    {
      kind: 'static',
      scope: 'creaturesYouControl',
      subtype: null,
      modification: { kind: 'statBonus', power: 1, toughness: 1 },
    },
  ],
} as never);

const GIANT_GROWTH = instant(
  'Giant Growth',
  [{ kind: 'pumpUntilEndOfTurn', power: 3, toughness: 3, target: { kind: 'targetCreature' } }],
  { G: 1 },
);

const DISFIGURE = instant(
  'Disfigure',
  [{ kind: 'pumpUntilEndOfTurn', power: -2, toughness: -2, target: { kind: 'targetCreature' } }],
  { B: 1 },
);

const MURDER = instant('Murder', [{ kind: 'destroyPermanent', target: { kind: 'targetCreature' } }], {
  generic: 1,
  B: 2,
});

const UNSUMMON = instant('Unsummon', [{ kind: 'returnToHand', target: { kind: 'targetPermanent' } }], {
  U: 1,
});

const CENTAUR_COURSER = creature('Centaur Courser', 3, 3, {
  cost: { generic: 2, G: 1 },
  subtypes: ['Centaur', 'Warrior'],
  abilities: [
    {
      kind: 'activated',
      cost: { mana: { generic: 0 }, tapSelf: true },
      effects: [{ kind: 'addMana', produces: ['G'], amount: 1 }],
    },
    {
      kind: 'activated',
      cost: { mana: { generic: 1 }, tapSelf: false },
      effects: [{ kind: 'gainLife', amount: 1, target: { kind: 'noTarget' } }],
    },
  ],
});

const RUNECLAW_BEAR = creature('Runeclaw Bear', 2, 2, { cost: { generic: 1, G: 1 }, subtypes: ['Bear'] });
const HILL_GIANT = creature('Hill Giant', 4, 4, { cost: { generic: 3, R: 1 }, subtypes: ['Giant'] });
const CRAW_WURM = creature('Craw Wurm', 5, 4, { cost: { generic: 4, G: 2 }, subtypes: ['Wurm'] });
const RELIC = artifact('Ornithopter');

function named(state: GameState, name: string): ObjectId {
  const oid = state.battlefield.find(
    (candidate) => lookupObject(state.objects, candidate)?.card.name === name,
  );
  if (oid === undefined) throw new Error(`no ${name} on the battlefield`);
  return oid;
}

function inHand(state: GameState, player: 0 | 1, name: string): ObjectId {
  const oid = state.players[player].hand.find(
    (candidate) => lookupObject(state.objects, candidate)?.card.name === name,
  );
  if (oid === undefined) throw new Error(`no ${name} in seat ${player} hand`);
  return oid;
}

function inGraveyard(state: GameState, name: string): boolean {
  return [0, 1].some((seat) =>
    state.players[seat as 0 | 1].graveyard.some(
      (candidate) => lookupObject(state.objects, candidate)?.card.name === name,
    ),
  );
}

function onBattlefield(state: GameState, name: string): boolean {
  return state.battlefield.some((candidate) => lookupObject(state.objects, candidate)?.card.name === name);
}

function settle(start: ReduceResult, limit = 16): ReduceResult {
  let current = start;
  for (let guard = 0; guard < limit && current.state.stack.length > 0; guard += 1) {
    const decision = pendingDecision(current.state);
    if (decision?.kind !== 'priority') break;
    current = apply(current, { type: 'passPriority', player: decision.player });
  }
  return current;
}

function advanceUntil(
  start: ReduceResult,
  predicate: (state: GameState) => boolean,
  limit = 80,
): ReduceResult {
  let current = start;
  for (let guard = 0; guard < limit; guard += 1) {
    if (guard > 0 && predicate(current.state)) return current;
    const decision = pendingDecision(current.state);
    if (decision === null) break;
    const action =
      decision.kind === 'priority'
        ? { type: 'passPriority' as const, player: decision.player }
        : decision.kind === 'declareAttackers'
          ? { type: 'declareAttackers' as const, player: decision.player, attackers: [] }
          : decision.kind === 'declareBlockers'
            ? { type: 'declareBlockers' as const, player: decision.player, blocks: [] }
            : decision.options[0];
    if (action === undefined) break;
    current = apply(current, action);
  }
  if (!predicate(current.state)) {
    throw new Error(
      `advanceUntil did not reach target state (active=${current.state.turn.active}, step=${current.state.turn.step})`,
    );
  }
  return current;
}

function setup(
  hand0: readonly Card[],
  battlefield: readonly { card: Card; controller: 0 | 1; tapped?: boolean }[],
  hand1: readonly Card[] = [],
): ReduceResult {
  return scenario({
    battlefield: [
      ...battlefield,
      ...lands(FOREST, 4).map((card) => ({ card, controller: 0 as const })),
      ...lands(PLAINS, 3).map((card) => ({ card, controller: 0 as const })),
      ...lands(ISLAND, 4).map((card) => ({ card, controller: 0 as const })),
      ...lands(SWAMP, 3).map((card) => ({ card, controller: 0 as const })),
      ...lands(FOREST, 3).map((card) => ({ card, controller: 1 as const })),
      ...lands(SWAMP, 3).map((card) => ({ card, controller: 1 as const })),
      ...lands(ISLAND, 3).map((card) => ({ card, controller: 1 as const })),
    ],
    hands: [[...hand0], [...hand1]],
    libraries: [lands(FOREST, 5), lands(FOREST, 5)],
  });
}

function castTargeted(
  start: ReduceResult,
  player: 0 | 1,
  cardName: string,
  target: ObjectId,
  resolve = true,
): ReduceResult {
  const oid = inHand(start.state, player, cardName);
  const cast = apply(start, {
    type: 'castSpell',
    player,
    oid,
    targets: [{ kind: 'permanent', oid: target }],
  });
  return resolve ? settle(cast) : cast;
}

describe('Arachnus Web and enchantedCreaturePowerAtLeast (#461)', () => {
  it('validates and renders the exact Arachnus Web Oracle text', () => {
    expect(validateCard(ARACHNUS_WEB)).toEqual([]);
    expect(renderOracleText(ARACHNUS_WEB)).toBe(
      "Enchant creature\nEnchanted creature can't attack or block, and its activated abilities can't be activated.\nAt the beginning of the end step, if enchanted creature's power is 4 or greater, destroy this Aura.",
    );
  });

  it('prevents a power-3 creature from attacking, blocking, and activating mana or non-mana abilities without triggering', () => {
    const start = setup(
      [ARACHNUS_WEB],
      [
        { card: CENTAUR_COURSER, controller: 1 },
        { card: RUNECLAW_BEAR, controller: 0 },
      ],
    );
    const courser = named(start.state, 'Centaur Courser');
    const attached = castTargeted(start, 0, 'Arachnus Web', courser);

    // On seat 0's combat step, seat 1's enchanted Courser cannot block.
    expect(eligibleBlockers(attached.state)).not.toContain(courser);

    // Passing to seat 0's end step does not trigger because Courser's power is 3.
    const endStep0 = advanceUntil(attached, (state) => state.turn.active === 0 && state.turn.step === 'end');
    expect(endStep0.state.stack).toHaveLength(0);
    expect(onBattlefield(endStep0.state, 'Arachnus Web')).toBe(true);

    // On seat 1's main phase (even with floating mana), Courser cannot activate its mana ability OR its non-mana ability.
    const main1 = advanceUntil(
      endStep0,
      (state) => state.turn.active === 1 && state.turn.step === 'precombatMain',
    );
    const seat1LandMana = legalActions(main1.state).find(
      (action) => action.type === 'activateManaAbility' && action.oid !== courser,
    );
    expect(seat1LandMana).toBeDefined();
    const main1WithMana = apply(main1, seat1LandMana!);
    const actionsForSeat1 = legalActions(main1WithMana.state);
    expect(
      actionsForSeat1.some(
        (action) =>
          (action.type === 'activateAbility' || action.type === 'activateManaAbility') &&
          action.oid === courser,
      ),
    ).toBe(false);

    // On seat 1's turn, Courser cannot attack either.
    expect(eligibleAttackers(main1WithMana.state)).not.toContain(courser);

    // On seat 1's end step, Arachnus Web still does not trigger because power is 3.
    const endStep1 = advanceUntil(
      main1WithMana,
      (state) => state.turn.active === 1 && state.turn.step === 'end',
    );
    expect(endStep1.state.stack).toHaveLength(0);
    expect(onBattlefield(endStep1.state, 'Arachnus Web')).toBe(true);
    expect(attachmentOf(endStep1.state, named(endStep1.state, 'Arachnus Web'))).toBe(courser);
  });

  it('triggers and destroys Arachnus Web when a 3/3 is pumped to 4+ by Giant Growth, +1/+1 counter, anthem, or second Aura', () => {
    // 1) Instant pump (Giant Growth, layer 7c) -> destroys Arachnus Web at end step, freeing the creature next turn.
    const pumpStart = setup([ARACHNUS_WEB, GIANT_GROWTH], [{ card: CENTAUR_COURSER, controller: 1 }]);
    const courser1 = named(pumpStart.state, 'Centaur Courser');
    const webbed1 = castTargeted(pumpStart, 0, 'Arachnus Web', courser1);
    const pumped = castTargeted(webbed1, 0, 'Giant Growth', courser1);
    expect(characteristicsOf(pumped.state, courser1).power).toBe(6);

    const endWithTrigger = advanceUntil(
      pumped,
      (state) => state.turn.active === 0 && state.turn.step === 'end',
    );
    expect(endWithTrigger.state.stack).toHaveLength(1);
    const afterResolve = settle(endWithTrigger);
    expect(inGraveyard(afterResolve.state, 'Arachnus Web')).toBe(true);
    expect(onBattlefield(afterResolve.state, 'Centaur Courser')).toBe(true);

    // Next turn, seat 1's Courser can attack and activate both its mana and non-mana abilities again.
    const seat1Main = advanceUntil(
      afterResolve,
      (state) => state.turn.active === 1 && state.turn.step === 'precombatMain',
    );
    expect(eligibleAttackers(seat1Main.state)).toContain(courser1);
    expect(
      legalActions(seat1Main.state).some(
        (action) => action.type === 'activateManaAbility' && action.oid === courser1,
      ),
    ).toBe(true);
    const landTap = legalActions(seat1Main.state).find(
      (action) => action.type === 'activateManaAbility' && action.oid !== courser1,
    );
    expect(landTap).toBeDefined();
    const seat1WithMana = apply(seat1Main, landTap!);
    expect(
      legalActions(seat1WithMana.state).some(
        (action) => action.type === 'activateAbility' && action.oid === courser1,
      ),
    ).toBe(true);

    // 2) +1/+1 counter (layer 7d) brings 3/3 to 4/4.
    const counterStart = setup([ARACHNUS_WEB], [{ card: CENTAUR_COURSER, controller: 1 }]);
    const courser2 = named(counterStart.state, 'Centaur Courser');
    const webbed2 = castTargeted(counterStart, 0, 'Arachnus Web', courser2);
    const withCounter: ReduceResult = {
      ...webbed2,
      state: updateObject(webbed2.state, courser2, (object) => ({
        ...object,
        counters: { ...object.counters, plusOnePlusOne: 1 },
      })),
    };
    expect(characteristicsOf(withCounter.state, courser2).power).toBe(4);
    const afterCounterEnd = settle(advanceUntil(withCounter, (state) => state.turn.step === 'end'));
    expect(inGraveyard(afterCounterEnd.state, 'Arachnus Web')).toBe(true);

    // 3) Static anthem (Glorious Anthem, layer 7c) brings 3/3 to 4/4.
    const anthemStart = setup(
      [ARACHNUS_WEB],
      [
        { card: CENTAUR_COURSER, controller: 1 },
        { card: GLORIOUS_ANTHEM, controller: 1 },
      ],
    );
    const courser3 = named(anthemStart.state, 'Centaur Courser');
    const webbed3 = castTargeted(anthemStart, 0, 'Arachnus Web', courser3);
    expect(characteristicsOf(webbed3.state, courser3).power).toBe(4);
    const afterAnthemEnd = settle(advanceUntil(webbed3, (state) => state.turn.step === 'end'));
    expect(inGraveyard(afterAnthemEnd.state, 'Arachnus Web')).toBe(true);

    // 4) Second Aura (Holy Strength, layer 7c) brings 3/3 to 4/5.
    const auraStart = setup([ARACHNUS_WEB, HOLY_STRENGTH], [{ card: CENTAUR_COURSER, controller: 1 }]);
    const courser4 = named(auraStart.state, 'Centaur Courser');
    const webbed4 = castTargeted(auraStart, 0, 'Arachnus Web', courser4);
    const boosted = castTargeted(webbed4, 0, 'Holy Strength', courser4);
    expect(characteristicsOf(boosted.state, courser4).power).toBe(4);
    const afterAuraEnd = settle(advanceUntil(boosted, (state) => state.turn.step === 'end'));
    expect(inGraveyard(afterAuraEnd.state, 'Arachnus Web')).toBe(true);
    expect(onBattlefield(afterAuraEnd.state, 'Holy Strength')).toBe(true);
  });

  it("triggers on the opponent's end step too, unlike Domestication's beginningOfYourEndStep", () => {
    const webStart = setup([ARACHNUS_WEB], [{ card: CENTAUR_COURSER, controller: 1 }], [GIANT_GROWTH]);
    const courser = named(webStart.state, 'Centaur Courser');
    const webbed = castTargeted(webStart, 0, 'Arachnus Web', courser);
    const seat1Main = advanceUntil(
      webbed,
      (state) => state.turn.active === 1 && state.turn.step === 'precombatMain',
    );
    expect(onBattlefield(seat1Main.state, 'Arachnus Web')).toBe(true);

    // Opponent pumps their own creature on their turn; Arachnus Web triggers at opponent's end step.
    const oppPumped = castTargeted(seat1Main, 1, 'Giant Growth', courser);
    const oppEnd = advanceUntil(oppPumped, (state) => state.turn.active === 1 && state.turn.step === 'end');
    expect(oppEnd.state.stack).toHaveLength(1);
    const resolved = settle(oppEnd);
    expect(inGraveyard(resolved.state, 'Arachnus Web')).toBe(true);

    // Contrast: Domestication only checks on its controller's end step, NOT the opponent's end step.
    const domStart = setup([DOMESTICATION], [{ card: CENTAUR_COURSER, controller: 1 }], [GIANT_GROWTH]);
    const domCourser = named(domStart.state, 'Centaur Courser');
    const stolen = castTargeted(domStart, 0, 'Domestication', domCourser);
    const domOppMain = advanceUntil(
      stolen,
      (state) => state.turn.active === 1 && state.turn.step === 'precombatMain',
    );
    const domOppPumped = castTargeted(domOppMain, 1, 'Giant Growth', domCourser);
    const domOppEnd = advanceUntil(
      domOppPumped,
      (state) => state.turn.active === 1 && state.turn.step === 'end',
    );
    expect(domOppEnd.state.stack).toHaveLength(0);
    expect(onBattlefield(domOppEnd.state, 'Domestication')).toBe(true);
  });

  it('CR 603.4: does not destroy Arachnus Web when enchanted creature drops below power 4 before resolution', () => {
    const start = setup([ARACHNUS_WEB, DISFIGURE], [{ card: HILL_GIANT, controller: 1 }]);
    const giant = named(start.state, 'Hill Giant');
    const webbed = castTargeted(start, 0, 'Arachnus Web', giant);

    // Beginning of end step: Hill Giant has power 4, so the trigger goes on the stack.
    const atEndStep = advanceUntil(webbed, (state) => state.turn.active === 0 && state.turn.step === 'end');
    expect(atEndStep.state.stack).toHaveLength(1);

    // In response, cast Disfigure (-2/-2) on Hill Giant; power drops to 2 before the trigger resolves.
    const disfigured = castTargeted(atEndStep, 0, 'Disfigure', giant, false);
    // Resolve Disfigure only (top of stack), leaving Arachnus Web's trigger on the stack.
    const afterDisfigure = apply(apply(disfigured, { type: 'passPriority', player: 0 }), {
      type: 'passPriority',
      player: 1,
    });
    expect(characteristicsOf(afterDisfigure.state, giant).power).toBe(2);
    expect(afterDisfigure.state.stack).toHaveLength(1);

    // Resolve the intervening-if trigger: condition is now false, so Arachnus Web survives.
    const afterTrigger = settle(afterDisfigure);
    expect(afterTrigger.state.stack).toHaveLength(0);
    expect(onBattlefield(afterTrigger.state, 'Arachnus Web')).toBe(true);
    expect(attachmentOf(afterTrigger.state, named(afterTrigger.state, 'Arachnus Web'))).toBe(giant);
  });

  it('CR 603.4: pumping a power-3 creature after the end step begins does not retroactively trigger', () => {
    const start = setup([ARACHNUS_WEB, GIANT_GROWTH], [{ card: CENTAUR_COURSER, controller: 1 }]);
    const courser = named(start.state, 'Centaur Courser');
    const webbed = castTargeted(start, 0, 'Arachnus Web', courser);

    const atEndStep = advanceUntil(webbed, (state) => state.turn.active === 0 && state.turn.step === 'end');
    expect(atEndStep.state.stack).toHaveLength(0);

    const pumpedDuringEnd = castTargeted(atEndStep, 0, 'Giant Growth', courser);
    expect(characteristicsOf(pumpedDuringEnd.state, courser).power).toBe(6);
    expect(pumpedDuringEnd.state.stack).toHaveLength(0);
    expect(onBattlefield(pumpedDuringEnd.state, 'Arachnus Web')).toBe(true);
  });

  it('checks the current host on resolution when attachment changes in response', () => {
    // Move from 4/4 to 2/2 before resolution -> intervening-if becomes false, Aura survives.
    const toSmallStart = setup(
      [ARACHNUS_WEB],
      [
        { card: HILL_GIANT, controller: 1 },
        { card: RUNECLAW_BEAR, controller: 1 },
      ],
    );
    const giant1 = named(toSmallStart.state, 'Hill Giant');
    const bear1 = named(toSmallStart.state, 'Runeclaw Bear');
    const webbed1 = castTargeted(toSmallStart, 0, 'Arachnus Web', giant1);
    const webOid1 = named(webbed1.state, 'Arachnus Web');
    const triggered1 = advanceUntil(webbed1, (state) => state.turn.step === 'end');
    expect(triggered1.state.stack).toHaveLength(1);

    const movedToBear: ReduceResult = {
      ...triggered1,
      state: attachAuraTo(beginTrace(triggered1.state), webOid1, bear1).state,
    };
    const resolvedOnBear = settle(movedToBear);
    expect(onBattlefield(resolvedOnBear.state, 'Arachnus Web')).toBe(true);
    expect(attachmentOf(resolvedOnBear.state, webOid1)).toBe(bear1);

    // Move from 4/4 to 5/4 before resolution -> intervening-if stays true, Aura is destroyed.
    const toBigStart = setup(
      [ARACHNUS_WEB],
      [
        { card: HILL_GIANT, controller: 1 },
        { card: CRAW_WURM, controller: 1 },
      ],
    );
    const giant2 = named(toBigStart.state, 'Hill Giant');
    const wurm2 = named(toBigStart.state, 'Craw Wurm');
    const webbed2 = castTargeted(toBigStart, 0, 'Arachnus Web', giant2);
    const webOid2 = named(webbed2.state, 'Arachnus Web');
    const triggered2 = advanceUntil(webbed2, (state) => state.turn.step === 'end');
    expect(triggered2.state.stack).toHaveLength(1);

    const movedToWurm: ReduceResult = {
      ...triggered2,
      state: attachAuraTo(beginTrace(triggered2.state), webOid2, wurm2).state,
    };
    const resolvedOnWurm = settle(movedToWurm);
    expect(inGraveyard(resolvedOnWurm.state, 'Arachnus Web')).toBe(true);
  });

  it('handles creature departure and Aura departure safely before resolution', () => {
    // 1) Enchanted creature destroyed before trigger resolves -> SBA sends Aura to graveyard, trigger pops cleanly.
    const killHostStart = setup([ARACHNUS_WEB, MURDER], [{ card: HILL_GIANT, controller: 1 }]);
    const giant = named(killHostStart.state, 'Hill Giant');
    const webbed = castTargeted(killHostStart, 0, 'Arachnus Web', giant);
    const triggered = advanceUntil(webbed, (state) => state.turn.step === 'end');
    expect(triggered.state.stack).toHaveLength(1);

    const afterMurder = castTargeted(triggered, 0, 'Murder', giant);
    expect(afterMurder.state.stack).toHaveLength(0);
    expect(inGraveyard(afterMurder.state, 'Hill Giant')).toBe(true);
    expect(inGraveyard(afterMurder.state, 'Arachnus Web')).toBe(true);

    // 2) Arachnus Web bounced to hand before trigger resolves -> trigger pops cleanly without crashing.
    const bounceAuraStart = setup([ARACHNUS_WEB, UNSUMMON], [{ card: HILL_GIANT, controller: 1 }]);
    const giant2 = named(bounceAuraStart.state, 'Hill Giant');
    const webbed2 = castTargeted(bounceAuraStart, 0, 'Arachnus Web', giant2);
    const webOid = named(webbed2.state, 'Arachnus Web');
    const triggered2 = advanceUntil(webbed2, (state) => state.turn.step === 'end');
    expect(triggered2.state.stack).toHaveLength(1);

    const afterUnsummon = castTargeted(triggered2, 0, 'Unsummon', webOid);
    expect(afterUnsummon.state.stack).toHaveLength(0);
    expect(afterUnsummon.state.players[0].hand).toContain(webOid);
    expect(inGraveyard(afterUnsummon.state, 'Arachnus Web')).toBe(false);
  });

  it('CR 400.7: an old trigger does not destroy a departed-and-re-entered incarnation of Arachnus Web', () => {
    const start = setup(
      [ARACHNUS_WEB],
      [
        { card: HILL_GIANT, controller: 1 },
        { card: CRAW_WURM, controller: 1 },
      ],
    );
    const giant = named(start.state, 'Hill Giant');
    const wurm = named(start.state, 'Craw Wurm');
    const webbed = castTargeted(start, 0, 'Arachnus Web', giant);
    const webOid = named(webbed.state, 'Arachnus Web');

    // End step begins -> trigger from incarnation 1 goes on the stack.
    const triggered = advanceUntil(webbed, (state) => state.turn.step === 'end');
    expect(triggered.state.stack).toHaveLength(1);

    // Simulate flicker (exile then return to battlefield via CR 303.4f entryAura choice onto Craw Wurm)
    // while the old trigger from incarnation 1 is still on the stack.
    const exiled = moveObject(beginTrace(triggered.state), webOid, 'exile');
    const returned = moveObject(exiled, webOid, 'battlefield');
    const entryDecision = pendingDecision(returned.state);
    expect(entryDecision?.kind).toBe('entryAura');
    const chooseWurm = entryDecision?.options.find(
      (option) => option.type === 'chooseEntryAuraHost' && option.host === wurm,
    );
    expect(chooseWurm).toBeDefined();
    const flickered = apply({ ...triggered, state: returned.state }, chooseWurm!);
    expect(attachmentOf(flickered.state, webOid)).toBe(wurm);
    expect(flickered.state.stack).toHaveLength(1);

    // Resolve the OLD trigger from incarnation 1: it must NOT destroy incarnation 2!
    const afterOldTrigger = settle(flickered);
    expect(afterOldTrigger.state.stack).toHaveLength(0);
    expect(onBattlefield(afterOldTrigger.state, 'Arachnus Web')).toBe(true);
    expect(attachmentOf(afterOldTrigger.state, webOid)).toBe(wurm);

    // On the NEXT end step (seat 1's end step), incarnation 2 triggers for itself and destroys itself.
    const nextEnd = advanceUntil(
      afterOldTrigger,
      (state) => state.turn.active === 1 && state.turn.step === 'end',
    );
    expect(nextEnd.state.stack).toHaveLength(1);
    const afterNewTrigger = settle(nextEnd);
    expect(inGraveyard(afterNewTrigger.state, 'Arachnus Web')).toBe(true);
  });

  it('evaluates enchantedCreaturePowerAtLeast as false for a non-creature host even with +1/+1 counters', () => {
    const start = setup([ARACHNUS_WEB], [{ card: RELIC, controller: 1 }]);
    const relic = named(start.state, 'Ornithopter');
    const webOid = inHand(start.state, 0, 'Arachnus Web');
    const entered = moveObject(beginTrace(start.state), webOid, 'battlefield');
    const withCounters = updateObject(entered.state, relic, (object) => ({
      ...object,
      counters: { ...object.counters, plusOnePlusOne: 5 },
    }));
    const attached = updateObject(withCounters, webOid, (object) => ({
      ...object,
      attachedTo: relic,
    }));
    expect(
      conditionHolds(
        { state: attached, battlefield: attached.battlefield, map: derivedCharacteristics(attached) },
        { kind: 'enchantedCreaturePowerAtLeast', atLeast: 4 },
        webOid,
      ),
    ).toBe(false);
  });

  it('replays casting, pumping, triggering, and resolving Arachnus Web deterministically', () => {
    const start = setup([ARACHNUS_WEB, GIANT_GROWTH], [{ card: CENTAUR_COURSER, controller: 1 }]);
    const courser = named(start.state, 'Centaur Courser');
    const webOid = inHand(start.state, 0, 'Arachnus Web');
    const growthOid = inHand(start.state, 0, 'Giant Growth');

    const recorded: Action[] = [];
    const step = (current: ReduceResult, action: Action): ReduceResult => {
      recorded.push(action);
      return apply(current, action);
    };

    let current = step(start, {
      type: 'castSpell',
      player: 0,
      oid: webOid,
      targets: [{ kind: 'permanent', oid: courser }],
    });
    while (current.state.stack.length > 0) {
      const decision = pendingDecision(current.state);
      if (decision?.kind !== 'priority') break;
      current = step(current, { type: 'passPriority', player: decision.player });
    }
    current = step(current, {
      type: 'castSpell',
      player: 0,
      oid: growthOid,
      targets: [{ kind: 'permanent', oid: courser }],
    });
    for (let guard = 0; guard < 60; guard += 1) {
      if (inGraveyard(current.state, 'Arachnus Web') && current.state.stack.length === 0) break;
      const decision = pendingDecision(current.state);
      if (decision === null) break;
      const action: Action | undefined =
        decision.kind === 'priority'
          ? { type: 'passPriority', player: decision.player }
          : decision.kind === 'declareAttackers'
            ? { type: 'declareAttackers', player: decision.player, attackers: [] }
            : decision.kind === 'declareBlockers'
              ? { type: 'declareBlockers', player: decision.player, blocks: [] }
              : decision.options[0];
      if (action === undefined) break;
      current = step(current, action);
    }

    expect(inGraveyard(current.state, 'Arachnus Web')).toBe(true);

    const replayed = recorded.reduce(
      (acc, action) => apply(acc, structuredClone(action)),
      structuredClone(start),
    );
    expect(stateFingerprint(replayed.state)).toBe(stateFingerprint(current.state));
    expect(replayed.events).toEqual(current.events);
  });
});
