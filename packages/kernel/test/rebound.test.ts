import { abilityLineReminder, mana, parseCard, renderOracleText, type Card } from '@mtg/dsl';
import {
  eventsOfType,
  lookupObject,
  pendingDecision,
  playerOf,
  powerOf,
  scenario,
  seatState,
  toughnessOf,
  type Action,
  type ReduceResult,
} from '@mtg/kernel';
import { describe, expect, it } from 'vitest';
import { FOREST, ISLAND, MOUNTAIN, PLAINS, SWAMP, creature, instant, sorcery } from './cards';
import { apply, handOidOf, oidOf } from './helpers';

function reboundBurn(): Card {
  return parseCard({
    ...instant('Staggershock', [{ kind: 'dealDamage', amount: 2, target: { kind: 'anyTarget' } }], {
      generic: 2,
      R: 1,
    }),
    rebound: true,
    printedKeywordReminders: ['rebound'],
  });
}

function reboundPump(): Card {
  return parseCard({
    ...instant(
      "Prey's Vengeance",
      [{ kind: 'pumpUntilEndOfTurn', power: 2, toughness: 2, target: { kind: 'targetCreature' } }],
      { G: 1 },
    ),
    rebound: true,
    printedKeywordReminders: ['rebound'],
  });
}

function reboundSorcery(): Card {
  return parseCard({
    ...sorcery('Rebound Sorcery', [{ kind: 'gainLife', amount: 3, target: { kind: 'noTarget' } }], {
      generic: 1,
      W: 1,
    }),
    rebound: true,
  });
}

function reboundWithFlashback(): Card {
  return parseCard({
    ...instant('Flashback Rebound', [{ kind: 'gainLife', amount: 2, target: { kind: 'noTarget' } }], {
      R: 1,
    }),
    flashback: mana({ R: 1 }),
    rebound: true,
  });
}

function counterspell(): Card {
  return instant('Counterspell', [{ kind: 'counterSpell' }], { U: 2 });
}

function murder(): Card {
  return instant('Murder', [{ kind: 'destroyPermanent', target: { kind: 'targetCreature' } }], {
    generic: 1,
    B: 2,
  });
}

function copySpellCard(): Card {
  return instant('Reverberate', [{ kind: 'copySpell', spellFilter: { cardTypes: ['instant', 'sorcery'] } }], {
    R: 2,
  });
}

function bear() {
  return creature('Grizzly Bears', 2, 2);
}

function lands(card: Card, count: number, controller: 0 | 1) {
  return Array.from({ length: count }, () => ({ card, controller }));
}

function passUntil(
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
    } else if (decision.kind === 'discard') {
      current = apply(current, decision.options[0]!);
    } else {
      throw new Error(`unexpected decision ${decision.kind}`);
    }
  }
  throw new Error('passUntil exceeded maxSteps');
}

function resolveAllOnStack(start: ReduceResult): ReduceResult {
  let current = start;
  for (let i = 0; i < 40; i += 1) {
    if (current.state.stack.length === 0) return current;
    const decision = pendingDecision(current.state);
    if (decision?.kind !== 'priority') return current;
    current = apply(current, { type: 'passPriority', player: decision.player });
  }
  throw new Error('stack did not empty');
}

function castFromDecision(
  current: ReduceResult,
  oid: string,
  match?: (action: Extract<Action, { type: 'castSpell' }>) => boolean,
): ReduceResult {
  const decision = pendingDecision(current.state);
  if (decision === null) throw new Error('no pending decision');
  const action = decision.options.find(
    (option): option is Extract<Action, { type: 'castSpell' }> =>
      option.type === 'castSpell' && option.oid === oid && (match === undefined || match(option)),
  );
  if (action === undefined) throw new Error(`no matching castSpell option for ${oid}`);
  return apply(current, action);
}

describe('Rebound (CR 702.88)', () => {
  const library = () => Array.from({ length: 12 }, () => FOREST);

  it('renders Rebound bare and with reminder text, and exposes its reminder gloss', () => {
    const withReminder = reboundBurn();
    expect(renderOracleText(withReminder)).toBe(
      'Staggershock deals 2 damage to any target.\n' +
        'Rebound (If you cast this spell from your hand, exile it as it resolves. At the beginning of your next upkeep, you may cast this card from exile without paying its mana cost.)',
    );
    expect(renderOracleText(reboundSorcery())).toBe('You gain 3 life.\nRebound');
    expect(abilityLineReminder('Rebound', 'instant')).toEqual({
      keyword: 'Rebound',
      gloss:
        '(If you cast this spell from your hand, exile it as it resolves. At the beginning of your next upkeep, you may cast this card from exile without paying its mana cost.)',
    });
  });

  it('casts from hand, exiles on resolution, casts free at next upkeep, and goes to graveyard without rebounding again', () => {
    const start = scenario({
      step: 'precombatMain',
      active: 0,
      hands: [[reboundBurn()], []],
      battlefield: lands(MOUNTAIN, 3, 0),
      libraries: [library(), library()],
    });
    const oid = handOidOf(start.state, 0, 'Staggershock');

    // Cast from hand targeting opponent.
    let current = castFromDecision(
      start,
      oid,
      (action) => action.targets[0]?.kind === 'player' && action.targets[0].player === 1,
    );
    expect(lookupObject(current.state.objects, oid)?.castFromHand).toBe(true);
    current = resolveAllOnStack(current);

    // Resolved: dealt 2 damage, exiled instead of graveyard, delayed rebound scheduled.
    expect(playerOf(current.state, 1).life).toBe(18);
    expect(lookupObject(current.state.objects, oid)?.zone).toBe('exile');
    expect(lookupObject(current.state.objects, oid)?.castFromHand).toBeUndefined();
    expect(playerOf(current.state, 0).graveyard).toEqual([]);
    expect(current.state.delayedRebounds).toHaveLength(1);

    // Opponent's upkeep does NOT trigger rebound.
    current = passUntil(current, (r) => r.state.turn.active === 1 && r.state.turn.step === 'upkeep');
    expect(current.state.stack).toEqual([]);
    expect(current.state.delayedRebounds).toHaveLength(1);

    // Controller's next upkeep triggers rebound and puts it on the stack.
    current = passUntil(current, (r) => r.state.turn.active === 0 && r.state.turn.step === 'upkeep');
    expect(current.state.stack).toHaveLength(1);
    expect(current.state.delayedRebounds).toBeUndefined();
    expect(eventsOfType(current.events, 'abilityTriggered')).toEqual([
      expect.objectContaining({ condition: 'rebound', source: oid, player: 0 }),
    ]);

    // Resolving the delayed trigger offers optional freeCast from exile.
    current = apply(current, { type: 'passPriority', player: 0 });
    current = apply(current, { type: 'passPriority', player: 1 });
    const decision = pendingDecision(current.state);
    expect(decision).toMatchObject({ kind: 'freeCast', optional: true, player: 0, oid });
    expect(decision?.options.some((o) => o.type === 'declineFreeCast')).toBe(true);

    // Visibility: delayedRebounds already consumed, pendingFreeCast visible only to seat 0.
    expect(seatState(current.state, 0, 'k').pendingFreeCast?.rebound).toBe(true);
    expect(seatState(current.state, 1, 'k').pendingFreeCast).toBeUndefined();

    // Cast for free targeting opponent (all lands untapped; costs no mana).
    current = castFromDecision(
      current,
      oid,
      (action) =>
        action.castingCost === 'withoutMana' &&
        action.targets[0]?.kind === 'player' &&
        action.targets[0].player === 1,
    );
    expect(lookupObject(current.state.objects, oid)?.zone).toBe('stack');
    expect(lookupObject(current.state.objects, oid)?.castFromHand).toBeUndefined();

    // Second resolution: deals 2 more damage and goes to graveyard, NOT exiled again!
    current = resolveAllOnStack(current);
    expect(playerOf(current.state, 1).life).toBe(16);
    expect(lookupObject(current.state.objects, oid)?.zone).toBe('graveyard');
    expect(current.state.delayedRebounds).toBeUndefined();

    // Advance to the following controller upkeep: no further rebound trigger.
    const turnAfter = current.state.turn.number;
    current = passUntil(
      current,
      (r) =>
        r.state.turn.number > turnAfter && r.state.turn.active === 0 && r.state.turn.step === 'upkeep',
    );
    expect(current.state.stack).toEqual([]);
  });

  it('allows casting a sorcery with rebound during upkeep without paying its mana cost', () => {
    const game = scenario({
      step: 'precombatMain',
      active: 0,
      hands: [[reboundSorcery()], []],
      battlefield: lands(PLAINS, 2, 0),
      libraries: [library(), library()],
    });
    const oid = handOidOf(game.state, 0, 'Rebound Sorcery');
    let current = resolveAllOnStack(castFromDecision(game, oid));
    expect(playerOf(current.state, 0).life).toBe(23);
    expect(lookupObject(current.state.objects, oid)?.zone).toBe('exile');

    current = passUntil(
      current,
      (r) => r.state.turn.number > game.state.turn.number && r.state.turn.active === 0 && r.state.turn.step === 'upkeep',
    );
    current = apply(current, { type: 'passPriority', player: 0 });
    current = apply(current, { type: 'passPriority', player: 1 });
    expect(pendingDecision(current.state)).toMatchObject({ kind: 'freeCast', optional: true, player: 0 });

    current = resolveAllOnStack(
      castFromDecision(current, oid, (action) => action.castingCost === 'withoutMana'),
    );
    expect(playerOf(current.state, 0).life).toBe(26);
    expect(lookupObject(current.state.objects, oid)?.zone).toBe('graveyard');
    expect(current.state.delayedRebounds).toBeUndefined();
  });

  it('does not rebound when the spell is countered', () => {
    const start = scenario({
      step: 'precombatMain',
      active: 0,
      hands: [[reboundBurn()], [counterspell()]],
      battlefield: [...lands(MOUNTAIN, 3, 0), ...lands(ISLAND, 2, 1)],
      libraries: [library(), library()],
    });
    const burnOid = handOidOf(start.state, 0, 'Staggershock');
    const counterOid = handOidOf(start.state, 1, 'Counterspell');

    let current = castFromDecision(
      start,
      burnOid,
      (action) => action.targets[0]?.kind === 'player' && action.targets[0].player === 1,
    );
    current = apply(current, { type: 'passPriority', player: 0 });
    current = castFromDecision(current, counterOid);
    current = resolveAllOnStack(current);

    expect(lookupObject(current.state.objects, burnOid)?.zone).toBe('graveyard');
    expect(current.state.delayedRebounds).toBeUndefined();
    expect(playerOf(current.state, 1).life).toBe(20);
  });

  it('does not rebound when the spell fizzles because all targets became illegal (CR 608.2b)', () => {
    const start = scenario({
      step: 'precombatMain',
      active: 0,
      hands: [[reboundPump()], [murder()]],
      battlefield: [
        { card: bear(), controller: 0 },
        ...lands(FOREST, 1, 0),
        ...lands(SWAMP, 3, 1),
      ],
      libraries: [library(), library()],
    });
    const pumpOid = handOidOf(start.state, 0, "Prey's Vengeance");
    const murderOid = handOidOf(start.state, 1, 'Murder');
    const bearOid = oidOf(start.state, 'Grizzly Bears');

    let current = castFromDecision(
      start,
      pumpOid,
      (action) => action.targets[0]?.kind === 'permanent' && action.targets[0].oid === bearOid,
    );
    current = apply(current, { type: 'passPriority', player: 0 });
    current = castFromDecision(
      current,
      murderOid,
      (action) => action.targets[0]?.kind === 'permanent' && action.targets[0].oid === bearOid,
    );
    current = resolveAllOnStack(current);

    expect(eventsOfType(current.events, 'spellFizzled')).toEqual([{ type: 'spellFizzled', oid: pumpOid }]);
    expect(lookupObject(current.state.objects, pumpOid)?.zone).toBe('graveyard');
    expect(current.state.delayedRebounds).toBeUndefined();
  });

  it('leaves the card in exile permanently and never re-triggers when the upkeep cast is declined', () => {
    const start = scenario({
      step: 'precombatMain',
      active: 0,
      hands: [[reboundBurn()], []],
      battlefield: lands(MOUNTAIN, 3, 0),
      libraries: [library(), library()],
    });
    const oid = handOidOf(start.state, 0, 'Staggershock');

    let current = resolveAllOnStack(
      castFromDecision(
        start,
        oid,
        (action) => action.targets[0]?.kind === 'player' && action.targets[0].player === 1,
      ),
    );
    expect(lookupObject(current.state.objects, oid)?.zone).toBe('exile');

    // Reach controller's next upkeep and resolve the delayed rebound trigger.
    current = passUntil(
      current,
      (r) =>
        r.state.turn.number > start.state.turn.number &&
        r.state.turn.active === 0 &&
        r.state.turn.step === 'upkeep',
    );
    current = apply(current, { type: 'passPriority', player: 0 });
    current = apply(current, { type: 'passPriority', player: 1 });
    expect(pendingDecision(current.state)).toMatchObject({ kind: 'freeCast', optional: true, player: 0 });

    // Decline the optional free cast.
    current = apply(current, { type: 'declineFreeCast', player: 0, oid });
    expect(eventsOfType(current.events, 'freeCastDeclined')).toEqual([
      { type: 'freeCastDeclined', oid, player: 0 },
    ]);
    expect(lookupObject(current.state.objects, oid)?.zone).toBe('exile');
    expect(current.state.delayedRebounds).toBeUndefined();
    expect(playerOf(current.state, 1).life).toBe(18);

    // Advance to the NEXT controller upkeep: must NOT trigger again.
    const declinedTurn = current.state.turn.number;
    current = passUntil(
      current,
      (r) =>
        r.state.turn.number > declinedTurn && r.state.turn.active === 0 && r.state.turn.step === 'upkeep',
    );
    expect(current.state.stack).toEqual([]);
    expect(lookupObject(current.state.objects, oid)?.zone).toBe('exile');
  });

  it('resolves cleanly and leaves the card in exile when there are no legal targets at upkeep', () => {
    const start = scenario({
      step: 'precombatMain',
      active: 0,
      hands: [[reboundPump()], [murder()]],
      battlefield: [
        { card: bear(), controller: 0 },
        ...lands(FOREST, 1, 0),
        ...lands(SWAMP, 3, 1),
      ],
      libraries: [library(), library()],
    });
    const pumpOid = handOidOf(start.state, 0, "Prey's Vengeance");
    const murderOid = handOidOf(start.state, 1, 'Murder');
    const bearOid = oidOf(start.state, 'Grizzly Bears');

    // Cast Prey's Vengeance from hand and let it resolve while Bear is alive.
    let current = resolveAllOnStack(
      castFromDecision(
        start,
        pumpOid,
        (action) => action.targets[0]?.kind === 'permanent' && action.targets[0].oid === bearOid,
      ),
    );
    expect(powerOf(current.state, bearOid)).toBe(4);
    expect(toughnessOf(current.state, bearOid)).toBe(4);
    expect(lookupObject(current.state.objects, pumpOid)?.zone).toBe('exile');
    expect(current.state.delayedRebounds).toHaveLength(1);

    // Now opponent destroys the only creature before controller's next upkeep.
    current = apply(current, { type: 'passPriority', player: 0 });
    current = resolveAllOnStack(
      castFromDecision(
        current,
        murderOid,
        (action) => action.targets[0]?.kind === 'permanent' && action.targets[0].oid === bearOid,
      ),
    );
    expect(lookupObject(current.state.objects, bearOid)?.zone).toBe('graveyard');

    // At controller's next upkeep, rebound triggers, resolves without hanging, and card stays in exile.
    current = passUntil(
      current,
      (r) =>
        r.state.turn.number > start.state.turn.number &&
        r.state.turn.active === 0 &&
        r.state.turn.step === 'upkeep',
    );
    expect(current.state.stack).toHaveLength(1);
    current = resolveAllOnStack(current);
    expect(pendingDecision(current.state)).toMatchObject({ kind: 'priority', player: 0 });
    expect(lookupObject(current.state.objects, pumpOid)?.zone).toBe('exile');
    expect(current.state.delayedRebounds).toBeUndefined();
  });

  it('does not rebound when cast from a zone other than hand (e.g. flashback from graveyard)', () => {
    const start = scenario({
      step: 'precombatMain',
      active: 0,
      graveyards: [[reboundWithFlashback()], []],
      battlefield: lands(MOUNTAIN, 1, 0),
      libraries: [library(), library()],
    });
    const oid = playerOf(start.state, 0).graveyard[0]!;
    let current = castFromDecision(start, oid, (action) => action.castingCost === 'flashback');
    expect(lookupObject(current.state.objects, oid)?.castFromHand).toBeUndefined();
    current = resolveAllOnStack(current);

    expect(playerOf(current.state, 0).life).toBe(22);
    // Flashback exiles it, but rebound MUST NOT schedule a delayed trigger.
    expect(lookupObject(current.state.objects, oid)?.zone).toBe('exile');
    expect(current.state.delayedRebounds).toBeUndefined();
  });

  it('does not rebound a spell copy on the stack while still rebounding the original cast from hand', () => {
    const start = scenario({
      step: 'precombatMain',
      active: 0,
      hands: [[reboundBurn(), copySpellCard()], []],
      battlefield: lands(MOUNTAIN, 5, 0),
      libraries: [library(), library()],
    });
    const burnOid = handOidOf(start.state, 0, 'Staggershock');
    const copyOid = handOidOf(start.state, 0, 'Reverberate');

    let current = castFromDecision(
      start,
      burnOid,
      (action) => action.targets[0]?.kind === 'player' && action.targets[0].player === 1,
    );
    current = castFromDecision(current, copyOid);
    // Resolve Reverberate -> choose targets for copy (keep targeting player 1).
    current = apply(current, { type: 'passPriority', player: 0 });
    current = apply(current, { type: 'passPriority', player: 1 });
    const targetChoice = pendingDecision(current.state);
    expect(targetChoice?.kind).toBe('spellTargets');
    current = apply(
      current,
      targetChoice!.options.find(
        (o) =>
          o.type === 'chooseSpellTargets' &&
          o.targets[0]?.kind === 'player' &&
          o.targets[0].player === 1,
      )!,
    );
    // Resolve copy + original.
    current = resolveAllOnStack(current);
    expect(playerOf(current.state, 1).life).toBe(16);
    expect(lookupObject(current.state.objects, burnOid)?.zone).toBe('exile');
    // Only ONE delayed rebound (for the original, NOT for the copy).
    expect(current.state.delayedRebounds).toHaveLength(1);
    expect(current.state.delayedRebounds?.[0]?.oid).toBe(burnOid);
  });
});
