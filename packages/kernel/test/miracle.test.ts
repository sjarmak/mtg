import { mana, parseCard, type Card } from '@mtg/dsl';
import {
  eventsOfType,
  lookupObject,
  pendingDecision,
  scenario,
  seatState,
  validateAction,
  type ReduceResult,
} from '@mtg/kernel';
import { describe, expect, it } from 'vitest';
import { FOREST, MOUNTAIN, instant, sorcery } from './cards';
import { apply, handOidOf } from './helpers';

/**
 * CR 702.94: miracle. The card under test is shaped like Thunderous Wrath,
 * {4}{R}{R} for five damage to any target with miracle {R}, so every price in
 * these tests is the one the printed card names.
 */
function miracleBolt(): Card {
  return parseCard({
    ...sorcery('Test Thunder', [{ kind: 'dealDamage', amount: 5, target: { kind: 'anyTarget' } }], {
      generic: 4,
      R: 2,
    }),
    miracle: mana({ R: 1 }),
  });
}

function toUpkeep(spec: Parameters<typeof scenario>[0]): ReduceResult {
  // `scenario` walks forward to the next upkeep, so the player who draws there is the
  // opponent of `active`: these tests pass active: 1 and seat 0 draws the miracle card.
  return scenario({ step: 'upkeep', turn: 3, ...spec });
}

function passUntilAsked(start: ReduceResult, kinds: readonly string[]): ReduceResult {
  let current = start;
  for (let guard = 0; guard < 8; guard += 1) {
    const decision = pendingDecision(current.state);
    if (decision === null || kinds.includes(decision.kind)) return current;
    if (decision.kind !== 'priority') throw new Error(`unexpected ${decision.kind}`);
    current = apply(current, { type: 'passPriority', player: decision.player });
  }
  throw new Error('never reached the asked decision');
}

function revealAnswer(current: ReduceResult, reveal: boolean) {
  const decision = pendingDecision(current.state);
  if (decision?.kind !== 'miracleReveal') throw new Error('expected a reveal question');
  const answer = decision.options.find(
    (option) => option.type === 'answerMiracleReveal' && option.reveal === reveal,
  );
  if (answer === undefined) throw new Error('reveal answer is not offered');
  return answer;
}

describe('Miracle (CR 702.94a)', () => {
  const library = (top: Card): readonly Card[] => [top, FOREST, FOREST];

  it('asks the drawing player, and only them, whether to reveal the first card drawn', () => {
    const start = toUpkeep({ active: 1, libraries: [library(miracleBolt()), library(FOREST)] });
    const asked = passUntilAsked(start, ['miracleReveal']);
    const decision = pendingDecision(asked.state);
    expect(decision).toMatchObject({ kind: 'miracleReveal', player: 0 });
    expect(decision?.options).toEqual([
      expect.objectContaining({ type: 'answerMiracleReveal', reveal: true }),
      expect.objectContaining({ type: 'answerMiracleReveal', reveal: false }),
    ]);
    // Nothing is public yet: no reveal event, an empty stack, and the other seat's
    // view of the position carries no record that a miracle card was drawn.
    expect(eventsOfType(asked.events, 'handRevealed')).toEqual([]);
    expect(asked.state.stack).toEqual([]);
    expect(seatState(asked.state, 1, 'k').pendingMiracles).toBeUndefined();
    expect(seatState(asked.state, 0, 'k').pendingMiracles).toHaveLength(1);
  });

  it('declining reveals nothing and keeps the card in hand', () => {
    const start = toUpkeep({ active: 1, libraries: [library(miracleBolt()), library(FOREST)] });
    const asked = passUntilAsked(start, ['miracleReveal']);
    const declined = apply(asked, revealAnswer(asked, false));
    expect(eventsOfType(declined.events, 'handRevealed')).toEqual([]);
    expect(declined.state.stack).toEqual([]);
    expect(declined.state.pendingMiracles).toBeUndefined();
    expect(pendingDecision(declined.state)).toMatchObject({ kind: 'priority', player: 0 });
    expect(declined.state.turn.step).toBe('draw');
    const oid = handOidOf(declined.state, 0, 'Test Thunder');
    expect(lookupObject(declined.state.objects, oid)?.zone).toBe('hand');
  });

  it('revealing shows the card and puts the linked trigger on the stack', () => {
    const start = toUpkeep({ active: 1, libraries: [library(miracleBolt()), library(FOREST)] });
    const asked = passUntilAsked(start, ['miracleReveal']);
    const oid = handOidOf(asked.state, 0, 'Test Thunder');
    const revealed = apply(asked, revealAnswer(asked, true));
    expect(eventsOfType(revealed.events, 'handRevealed')).toEqual([
      { type: 'handRevealed', player: 0, oids: [oid] },
    ]);
    expect(revealed.state.stack).toHaveLength(1);
    expect(revealed.state.stack[0]?.miracle).toMatchObject({ player: 0, oid });
    expect(pendingDecision(revealed.state)).toMatchObject({ kind: 'priority', player: 0 });
  });

  it('casts for the miracle cost at any timing, and the spell then resolves for its full effect', () => {
    const start = toUpkeep({
      active: 1,
      battlefield: [{ card: MOUNTAIN, controller: 0 }],
      libraries: [library(miracleBolt()), library(FOREST)],
    });
    const asked = passUntilAsked(start, ['miracleReveal']);
    const oid = handOidOf(asked.state, 0, 'Test Thunder');
    let current = apply(asked, revealAnswer(asked, true));
    // The trigger resolves once both players pass. This is the draw step, where a
    // sorcery could not otherwise be cast.
    current = apply(current, { type: 'passPriority', player: 0 });
    current = apply(current, { type: 'passPriority', player: 1 });
    const decision = pendingDecision(current.state);
    expect(decision).toMatchObject({ kind: 'freeCast', optional: true, player: 0 });
    const casts = decision?.options.filter((option) => option.type === 'castSpell') ?? [];
    expect(casts.map((option) => (option.type === 'castSpell' ? option.castingCost : null))).toEqual([
      'miracle',
      'miracle',
    ]);
    expect(decision?.options.some((option) => option.type === 'declineFreeCast')).toBe(true);
    const aimedAtOpponent = casts.find(
      (option) =>
        option.type === 'castSpell' && option.targets[0]?.kind === 'player' && option.targets[0].player === 1,
    );
    if (aimedAtOpponent === undefined) throw new Error('no cast aimed at the opponent');
    current = apply(current, aimedAtOpponent);
    // One Mountain paid the {R}: the printed {4}{R}{R} was never charged.
    expect(lookupObject(current.state.objects, current.state.battlefield[0]!)?.tapped).toBe(true);
    expect(current.state.stack.map((entry) => entry.oid)).toEqual([oid]);
    expect(current.state.stack[0]?.castingCost).toBe('miracle');
    current = apply(current, { type: 'passPriority', player: 0 });
    current = apply(current, { type: 'passPriority', player: 1 });
    expect(current.state.players[1].life).toBe(15);
    expect(lookupObject(current.state.objects, oid)?.zone).toBe('graveyard');
  });

  it('offers no cast when {R} cannot be paid: the trigger ends and the card stays in hand', () => {
    const start = toUpkeep({ active: 1, libraries: [library(miracleBolt()), library(FOREST)] });
    const asked = passUntilAsked(start, ['miracleReveal']);
    const oid = handOidOf(asked.state, 0, 'Test Thunder');
    let current = apply(asked, revealAnswer(asked, true));
    current = apply(current, { type: 'passPriority', player: 0 });
    current = apply(current, { type: 'passPriority', player: 1 });
    expect(pendingDecision(current.state)).toMatchObject({ kind: 'priority' });
    expect(current.state.stack).toEqual([]);
    expect(lookupObject(current.state.objects, oid)?.zone).toBe('hand');
    expect(
      validateAction(current.state, {
        type: 'castSpell',
        player: 0,
        oid,
        targets: [{ kind: 'player', player: 1 }],
        castingCost: 'miracle',
      }),
    ).not.toBeNull();
  });

  it('offers the reveal only for the first card drawn each turn', () => {
    const draw = instant('Test Divination', [{ kind: 'drawCards', count: 1, target: { kind: 'noTarget' } }], {
      generic: 1,
    });
    // The draw step has already drawn a Forest, so the miracle card drawn second is not eligible.
    let current = scenario({
      active: 1,
      step: 'draw',
      turn: 3,
      battlefield: [{ card: MOUNTAIN, controller: 0 }],
      hands: [[draw], []],
      libraries: [[FOREST, miracleBolt(), FOREST], [FOREST]],
    });
    const mountain = current.state.battlefield[0]!;
    current = apply(current, { type: 'activateManaAbility', player: 0, oid: mountain, color: 'R' });
    current = apply(current, {
      type: 'castSpell',
      player: 0,
      oid: handOidOf(current.state, 0, 'Test Divination'),
      targets: [null],
    });
    current = apply(current, { type: 'passPriority', player: 0 });
    current = apply(current, { type: 'passPriority', player: 1 });
    const bolt = handOidOf(current.state, 0, 'Test Thunder');
    expect(lookupObject(current.state.objects, bolt)?.zone).toBe('hand');
    expect(pendingDecision(current.state)?.kind).toBe('priority');
    expect(current.state.pendingMiracles).toBeUndefined();
  });
});
