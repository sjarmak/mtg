/** Printed graveyard predicates use CR 603.3d targeting and CR 608.2b rechecks. */
import { describe, expect, it } from 'vitest';
import type { AbilityInput, KeywordAbility, TargetKind } from '@mtg/dsl';
import {
  choose,
  createSession,
  eventsOfType,
  humanSeat,
  legalActions,
  lookupObject,
  pendingDecision,
  reduce,
  replaySession,
  scenario,
  serializeEvents,
  stateFingerprint,
  tableObjects,
  validateAction,
  type Action,
  type GameState,
  type ReduceResult,
} from '@mtg/kernel';
import { creature, instant } from './cards';
import { apply } from './helpers';

const INFECT = creature('Buried Body', 2, 2, { keywordAbilities: [{ kind: 'infect' }] });
const ORDINARY = creature('Their Buried Body', 2, 2);
const DEFENDER = creature('Expensive Buried Body', 2, 2, { keywordAbilities: [{ kind: 'defender' }] });
const BOTH = creature('Grave Lifter', 2, 2, {
  keywordAbilities: [{ kind: 'infect' }, { kind: 'defender' }],
});
const EXILE = instant(
  'Vile Return',
  [
    {
      kind: 'exileTarget',
      target: { kind: 'targetCardInAGraveyard' },
    },
  ],
  { generic: 0 },
);

function opening(
  player: 0 | 1,
  keywordAbilities: KeywordAbility['kind'][] = ['infect'],
  kind: TargetKind = 'targetCardInYourGraveyard',
  matching = true,
): ReduceResult {
  const ability: AbilityInput = {
    kind: 'triggered',
    condition: 'selfEnters',
    optional: true,
    effects: [
      { kind: 'returnToHand', target: { kind, filter: { cardTypes: ['creature'], keywordAbilities } } },
    ],
  };
  const source = {
    ...creature('Recall Post', 2, 2, { cost: { generic: 0 }, abilities: [ability] }),
    id: 'tst-recall-post',
    set: { code: 'TST', collectorNumber: 1 },
  };
  const ours = matching ? [INFECT, ORDINARY, DEFENDER, BOTH] : [ORDINARY];
  return scenario({
    seed: 'graveyard-keyword-target/v1',
    active: player,
    graveyards: player === 0 ? [ours, [INFECT]] : [[INFECT], ours],
    hands: player === 0 ? [[source], [EXILE]] : [[EXILE], [source]],
  });
}

function cardOid(state: GameState, player: 0 | 1, name: string): string {
  const object = tableObjects(state.objects).find(
    (object) => object.owner === player && object.card.name === name,
  );
  if (object === undefined) throw new Error(`missing ${name} for ${player}`);
  return object.oid;
}

/** Stop before the next decision other than priority, or when the stack empties. */
function settleStack(start: ReduceResult, record: Action[] = []): ReduceResult {
  let current = start;
  for (let guard = 0; guard < 20; guard += 1) {
    const decision = pendingDecision(current.state);
    if (decision?.kind !== 'priority' || current.state.stack.length === 0) return current;
    const action: Action = { type: 'passPriority', player: decision.player };
    record.push(action);
    current = apply(current, action);
  }
  throw new Error('stack did not settle');
}

function enter(start: ReduceResult): ReduceResult {
  const player = start.state.turn.active;
  return settleStack(
    apply(start, {
      type: 'castSpell',
      player,
      oid: cardOid(start.state, player, 'Recall Post'),
      targets: [],
    }),
  );
}

describe('printed graveyard keyword ability targets', () => {
  it.each([0, 1] as const)('enumerates the exact owner and conjunction for seat %i', (player) => {
    for (const [keywords, names] of [
      [['infect'], ['Buried Body', 'Grave Lifter']],
      [['defender'], ['Expensive Buried Body', 'Grave Lifter']],
      [['infect', 'defender'], ['Grave Lifter']],
    ] as const) {
      const current = enter(opening(player, [...keywords]));
      const actions = legalActions(current.state).filter((action) => action.type === 'chooseTriggerTargets');
      expect(actions.map((action) => action.targets)).toEqual(
        names.map((name) => [{ kind: 'card', oid: cardOid(current.state, player, name) }]),
      );
      const trigger = actions[0];
      if (trigger === undefined) throw new Error('no trigger targeting decision');
      for (const oid of [
        cardOid(current.state, player, ORDINARY.name),
        cardOid(current.state, player === 0 ? 1 : 0, INFECT.name),
      ]) {
        const illegal: Action = { ...trigger, targets: [{ kind: 'card', oid }] };
        const before = stateFingerprint(current.state);
        expect(validateAction(current.state, illegal)).not.toBeNull();
        expect(() => reduce(current.state, illegal)).toThrow();
        expect(stateFingerprint(current.state)).toBe(before);
      }
      expect(validateAction(current.state, { ...trigger, targets: [] })).not.toBeNull();
    }
  });

  it('uses the same predicate across either graveyard', () => {
    const current = enter(opening(0, ['infect'], 'targetCardInAGraveyard'));
    const targets = legalActions(current.state).flatMap((action) =>
      action.type === 'chooseTriggerTargets' ? action.targets : [],
    );
    expect(targets).toEqual([
      { kind: 'card', oid: cardOid(current.state, 0, INFECT.name) },
      { kind: 'card', oid: cardOid(current.state, 0, BOTH.name) },
      { kind: 'card', oid: cardOid(current.state, 1, INFECT.name) },
    ]);
  });

  it('removes an optional targeted trigger with no legal target', () => {
    const current = enter(opening(0, ['infect'], 'targetCardInYourGraveyard', false));
    expect(current.state.stack).toHaveLength(0);
    expect(pendingDecision(current.state)?.kind).toBe('priority');
    expect(eventsOfType(current.events, 'triggerTargetsChosen')).toHaveLength(0);
  });

  it.each([true, false])('records and replays optional acceptance %s and target legality', (accept) => {
    for (const invalidate of [false, true]) {
      const start = opening(0);
      const actions: Action[] = [];
      let current = start;
      function act(action: Action) {
        actions.push(action);
        current = apply(current, action);
      }
      act({ type: 'castSpell', player: 0, oid: cardOid(current.state, 0, 'Recall Post'), targets: [] });
      current = settleStack(current, actions);
      const trigger = legalActions(current.state).find((action) => action.type === 'chooseTriggerTargets');
      if (trigger?.type !== 'chooseTriggerTargets') throw new Error('no trigger');
      const target = cardOid(current.state, 0, INFECT.name);
      act({ ...trigger, targets: [{ kind: 'card', oid: target }] });
      if (invalidate) {
        act({ type: 'passPriority', player: 0 });
        act({
          type: 'castSpell',
          player: 1,
          oid: cardOid(current.state, 1, EXILE.name),
          targets: [{ kind: 'card', oid: target }],
        });
      }
      current = settleStack(current, actions);
      const permission = pendingDecision(current.state);
      if (permission?.kind === 'optionalTrigger') {
        act({ type: 'answerOptionalTrigger', player: 0, oid: permission.oid, accept });
      } else {
        expect(invalidate).toBe(true);
      }
      expect(lookupObject(current.state.objects, target)?.zone).toBe(
        invalidate ? 'exile' : accept ? 'hand' : 'graveyard',
      );
      if (invalidate) {
        expect(eventsOfType(current.events, 'effectSkipped')).toContainEqual(
          expect.objectContaining({ why: 'target is no longer legal' }),
        );
      } else {
        expect(permission?.kind).toBe('optionalTrigger');
      }

      // Replay the recorded actions against a fresh seeded position.
      let replayed = opening(0);
      for (const action of actions) {
        expect(pendingDecision(replayed.state)?.options).toContainEqual(action);
        replayed = apply(replayed, action);
      }
      expect(serializeEvents(replayed.events)).toBe(serializeEvents(current.events));
      expect(stateFingerprint(replayed.state)).toBe(stateFingerprint(current.state));
      expect(pendingDecision(replayed.state)).toEqual(pendingDecision(current.state));
    }
  });

  it('replays session choices through targeted and optional decisions', () => {
    const source = creature('Recall Post', 2, 2, {
      cost: { generic: 0 },
      keywordAbilities: [{ kind: 'infect' }],
      abilities: [
        {
          kind: 'triggered',
          condition: 'selfEnters',
          optional: true,
          effects: [
            {
              kind: 'returnToHand',
              target: {
                kind: 'targetCardInYourGraveyard',
                filter: { cardTypes: ['creature'], keywordAbilities: ['infect'] },
              },
            },
          ],
        },
      ],
    });
    const deck = { name: 'Recall Post', cards: Array.from({ length: 20 }, () => source) };
    const setup = {
      seed: 'graveyard-keyword-session/v1',
      decks: [deck, deck] as const,
      openingHandSize: 8,
      maximumTurns: 6,
      startingPlayer: 0 as const,
    };
    const seats = [humanSeat('first'), humanSeat('second')] as const;
    let played = createSession(setup, seats);
    let permissions = 0;
    for (let guard = 0; guard < 1_000 && permissions < 2; guard += 1) {
      const decision = played.pending;
      if (decision === null) break;
      let index = 0;
      if (decision.kind === 'priority') {
        // Cleanup puts printed infect creatures in the graveyard before casting.
        const cast =
          played.state.turn.number >= 3
            ? decision.options.findIndex((action) => action.type === 'castSpell')
            : -1;
        index = cast >= 0 ? cast : decision.options.findIndex((action) => action.type === 'passPriority');
      } else if (decision.kind === 'optionalTrigger') {
        const accept = permissions === 0;
        index = decision.options.findIndex(
          (action) => action.type === 'answerOptionalTrigger' && action.accept === accept,
        );
        permissions += 1;
      }
      played = choose(played, index);
    }
    expect(permissions).toBe(2);
    expect(eventsOfType(played.events, 'triggerTargetsChosen')).toHaveLength(2);
    expect(eventsOfType(played.events, 'triggerDeclined')).toHaveLength(1);
    const replayed = replaySession(setup, seats, played.choices, {});
    expect(replayed.choices).toEqual(played.choices);
    expect(serializeEvents(replayed.events)).toBe(serializeEvents(played.events));
    expect(stateFingerprint(replayed.state)).toBe(stateFingerprint(played.state));
    expect(replayed.pending).toEqual(played.pending);
  });
});
