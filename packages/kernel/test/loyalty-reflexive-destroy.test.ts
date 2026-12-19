import { expect, it } from 'vitest';
import type { AbilityInput } from '@mtg/dsl';
import {
  beginTrace,
  controllerOf,
  createRng,
  eventsOfType,
  legalActions,
  lookupObject,
  moveObject,
  nextBelow,
  scenario,
  validateAction,
  type PlayerId,
  type ReduceResult,
} from '@mtg/kernel';
import { creature, instant, planeswalker } from './cards';
import { apply, oidOf } from './helpers';
import { controlledBy, onlyObject, withContinuous } from './continuous-helpers';

const loyalty: AbilityInput = {
  kind: 'activated',
  loyaltyCost: -2,
  cost: { mana: {} },
  effects: [{ kind: 'sacrificeCreatureForReflexiveDestroy' }],
};

function pass(from: ReduceResult): ReduceResult {
  const action = legalActions(from.state).find((candidate) => candidate.type === 'passPriority');
  if (action === undefined) throw new Error('priority is not available');
  return apply(from, action);
}

function paused(
  player: PlayerId,
  options: { loyalty?: number; body?: boolean; death?: boolean; toll?: boolean; stealSource?: boolean } = {},
) {
  const enemy = player === 0 ? 1 : 0;
  const source = planeswalker('Reflexive Source', options.loyalty ?? 3, [loyalty]);
  const body = creature('Offering', 2, 4, {
    abilities: options.death
      ? [
          {
            kind: 'triggered',
            condition: 'selfDies',
            effects: [{ kind: 'gainLife', amount: 3, target: { kind: 'noTarget' } }],
          },
        ]
      : [],
  });
  const victim = creature('Victim', 5, 7, {
    abilities: options.toll
      ? [
          {
            kind: 'triggered',
            condition: 'selfBecomesTargetByOpponent',
            effects: [],
            counterTriggeringSpellOrAbilityUnless: { cost: { generic: 2 } },
          },
        ]
      : [],
  });
  const response = instant('Answer', [{ kind: 'returnToHand', target: { kind: 'targetCreature' } }], {});
  const start = scenario({
    active: player,
    battlefield: [
      { card: source, controller: player },
      ...(options.body === false ? [] : [{ card: body, controller: player }]),
      { card: victim, controller: enemy },
    ],
    hands: player === 0 ? [[], [response]] : [[response], []],
  });
  const sourceOid = oidOf(start.state, source.name);
  const victimOid = oidOf(start.state, victim.name);
  const action = legalActions(start.state).find((candidate) => candidate.type === 'activateAbility');
  if (action === undefined) throw new Error('loyalty activation missing');
  let current = apply(start, action);
  if (options.stealSource) {
    current = {
      ...current,
      state: withContinuous(current.state, [controlledBy(onlyObject(sourceOid), enemy)]),
    };
  }
  current = pass(pass(current));
  return { current, source: sourceOid, victim: victimOid, enemy, player };
}

function sacrifice(from: ReduceResult): ReduceResult {
  const action = legalActions(from.state).find(
    (candidate) => candidate.type === 'chooseOptionalSacrifice' && candidate.oid !== null,
  );
  if (action === undefined) throw new Error('optional sacrifice missing');
  return apply(from, action);
}

function aim(from: ReduceResult, victim: string): ReduceResult {
  const action = legalActions(from.state).find(
    (candidate) =>
      candidate.type === 'chooseTriggerTargets' &&
      candidate.targets[0]?.kind === 'permanent' &&
      candidate.targets[0].oid === victim,
  );
  if (action === undefined) throw new Error('late target missing');
  return apply(from, action);
}

it.each([0, 1] as const)('keeps a source that died paying loyalty usable for seat %s', (player) => {
  const board = paused(player, { loyalty: 2 });
  expect(lookupObject(board.current.state.objects, board.source)?.zone).toBe('graveyard');
  const triggered = sacrifice(board.current);
  const entry = triggered.state.stack.find((candidate) => candidate.reflexiveDestroy);
  expect(entry?.controller).toBe(player);
  expect(entry?.sourceCard?.name).toBe('Reflexive Source');
  const finished = pass(pass(aim(triggered, board.victim)));
  expect(lookupObject(finished.state.objects, board.victim)?.zone).toBe('graveyard');
});

it.each([0, 1] as const)('does not prompt or trigger without a controlled creature for seat %s', (player) => {
  const board = paused(player, { body: false });
  expect(board.current.state.stack).toHaveLength(0);
  expect(board.current.state.pendingOptionalSacrifice).toBeUndefined();
  expect(eventsOfType(board.current.events, 'abilityTriggered')).toHaveLength(0);
  expect(lookupObject(board.current.state.objects, board.victim)?.zone).toBe('battlefield');
});

it('settles a real death trigger beside the later reflexive trigger without duplicating either', () => {
  const board = paused(0, { death: true });
  const triggered = sacrifice(board.current);
  expect(eventsOfType(triggered.events, 'abilityTriggered')).toHaveLength(2);
  expect(triggered.state.stack).toHaveLength(2);
  let current = aim(triggered, board.victim);
  for (let count = 0; count < 4; count++) current = pass(current);
  expect(current.state.players[0].life).toBe(23);
  expect(lookupObject(current.state.objects, board.victim)?.zone).toBe('graveyard');
  const sacrificedAt = current.events.findIndex((event) => event.type === 'permanentSacrificed');
  const firedAt = current.events.findIndex((event) => event.type === 'abilityTriggered');
  expect(sacrificedAt).toBeLessThan(firedAt);
  expect(eventsOfType(current.events, 'abilityTriggered')).toHaveLength(2);
});

it('counts a sacrifice replaced by exile as success without inventing a death', () => {
  const board = paused(0, { death: true });
  const pending = board.current.state.pendingOptionalSacrifice!;
  const body = pending.permanents[0]!.oid;
  const replaced: ReduceResult = {
    ...board.current,
    state: {
      ...board.current.state,
      replacements: [
        {
          id: 'graveyard-exile',
          sourceOid: board.source,
          controller: 0,
          timestamp: 99,
          duration: 'permanent',
          selfReplacement: false,
          trigger: {
            kind: 'zoneChange',
            owner: null,
            from: 'battlefield',
            destination: 'graveyard',
            cardOnly: false,
          },
          modification: { kind: 'moveToZone', destination: 'exile' },
        },
      ],
    },
  };
  const triggered = sacrifice(replaced);
  expect(lookupObject(triggered.state.objects, body)?.zone).toBe('exile');
  expect(eventsOfType(triggered.events, 'abilityTriggered')).toHaveLength(1);
  expect(triggered.state.stack[0]?.reflexiveDestroy).toBe(true);
});

it('refuses enemy, stale and changed-incarnation sacrifice choices through public validation', () => {
  const board = paused(0);
  const body = board.current.state.pendingOptionalSacrifice!.permanents[0]!.oid;
  expect(
    validateAction(board.current.state, { type: 'chooseOptionalSacrifice', player: 0, oid: board.victim }),
  ).not.toBeNull();
  const stolen = withContinuous(board.current.state, [controlledBy(onlyObject(body), 1)]);
  expect(validateAction(stolen, { type: 'chooseOptionalSacrifice', player: 0, oid: body })).not.toBeNull();
  const left = moveObject(beginTrace(board.current.state), body, 'exile');
  expect(
    validateAction(left.state, { type: 'chooseOptionalSacrifice', player: 0, oid: body }),
  ).not.toBeNull();
  const returned = moveObject(left, body, 'battlefield');
  expect(
    validateAction(returned.state, { type: 'chooseOptionalSacrifice', player: 0, oid: body }),
  ).not.toBeNull();
  expect(
    validateAction(returned.state, { type: 'chooseOptionalSacrifice', player: 1, oid: null }),
  ).not.toBeNull();
});

it('offers real responses to the created target and fizzles when that target leaves', () => {
  const board = paused(0);
  let current = aim(sacrifice(board.current), board.victim);
  const reflexive = current.state.stack[0]!.oid;
  current = pass(current);
  const response = legalActions(current.state).find(
    (action) =>
      action.type === 'castSpell' &&
      action.targets[0]?.kind === 'permanent' &&
      action.targets[0].oid === board.victim,
  );
  if (response === undefined) throw new Error('opponent cannot respond to reflexive trigger');
  current = pass(pass(apply(current, response)));
  expect(lookupObject(current.state.objects, board.victim)?.zone).toBe('hand');
  current = pass(pass(current));
  expect(current.state.stack).toHaveLength(0);
  expect(eventsOfType(current.events, 'resolutionBegan').map((event) => event.oid)).toContain(reflexive);
  expect(eventsOfType(current.events, 'permanentDestroyed')).toHaveLength(0);
  expect(lookupObject(current.state.objects, board.source)?.zone).toBe('battlefield');
});

it('allows the created trigger to be countered by an actual target toll', () => {
  const board = paused(0, { toll: true });
  let current = aim(sacrifice(board.current), board.victim);
  expect(current.state.stack).toHaveLength(2);
  current = pass(pass(current));
  expect(current.state.stack).toHaveLength(0);
  expect(lookupObject(current.state.objects, board.victim)?.zone).toBe('battlefield');
  expect(eventsOfType(current.events, 'abilityCountered')).toHaveLength(1);
  expect(current.state.players[0].graveyard).toHaveLength(1);
});

it('removes the created trigger without a target prompt when no legal target remains', () => {
  const board = paused(0, { loyalty: 2 });
  const removed = moveObject(beginTrace(board.current.state), board.victim, 'exile');
  const finished = sacrifice({ state: removed.state, events: board.current.events });
  expect(finished.state.stack).toHaveLength(0);
  expect(finished.state.turn.awaiting).not.toBe('triggerTargets');
  expect(eventsOfType(finished.events, 'permanentSacrificed')).toHaveLength(1);
  expect(eventsOfType(finished.events, 'triggerRemoved')).toHaveLength(1);
});

it.each([0, 1] as const)(
  'keeps original ability control after source control changes for seat %s',
  (player) => {
    const board = paused(player, { stealSource: true });
    expect(controllerOf(board.current.state, board.source)).toBe(board.enemy);
    expect(board.current.state.pendingOptionalSacrifice?.player).toBe(player);
    const triggered = sacrifice(board.current);
    expect(triggered.state.stack[0]?.controller).toBe(player);
    const finished = pass(pass(aim(triggered, board.victim)));
    expect(lookupObject(finished.state.objects, board.victim)?.zone).toBe('graveyard');
    expect(controllerOf(finished.state, board.source)).toBe(board.enemy);
  },
);

it.each([0, 1] as const)(
  'retains the old source incarnation when a different incarnation returns for seat %s',
  (player) => {
    const board = paused(player);
    const original = lookupObject(board.current.state.objects, board.source)!;
    const left = moveObject(beginTrace(board.current.state), board.source, 'exile');
    const returned = moveObject(left, board.source, 'battlefield');
    const triggered = sacrifice({ state: returned.state, events: board.current.events });
    const entry = triggered.state.stack[0]!;
    expect(entry.sourceIncarnationAtStackCreation).toBe(original.incarnation ?? 0);
    expect(entry.sourceIncarnationAtStackCreation).not.toBe(
      lookupObject(returned.state.objects, board.source)!.incarnation,
    );
    const finished = pass(pass(aim(triggered, board.victim)));
    expect(lookupObject(finished.state.objects, board.victim)?.zone).toBe('graveyard');
    expect(lookupObject(finished.state.objects, board.source)?.zone).toBe('battlefield');
  },
);

it('preserves optionality and one-sacrifice conservation on generated asymmetric boards', () => {
  let rng = createRng('reflexive-sacrifice-property');
  const draw = (bound: number): number => {
    const [value, next] = nextBelow(rng, bound);
    rng = next;
    return value;
  };
  for (let sample = 0; sample < 32; sample++) {
    const player: PlayerId = draw(2) === 0 ? 0 : 1;
    const count = draw(5) + 1;
    const starting = draw(4) + 2;
    const decline = draw(2) === 0;
    const source = planeswalker(`Generated Source ${sample}`, starting, [loyalty]);
    const bodies = Array.from({ length: count }, (_, index) =>
      creature(`Body ${sample} ${index}`, draw(7) + 1, draw(6) + 2),
    );
    const victim = creature(`Enemy ${sample}`, 8, 9);
    const start = scenario({
      active: player,
      battlefield: [
        { card: source, controller: player },
        ...bodies.map((card) => ({ card, controller: player })),
        { card: victim, controller: player === 0 ? 1 : 0 },
      ],
    });
    const activation = legalActions(start.state).find((action) => action.type === 'activateAbility');
    if (activation === undefined) throw new Error('generated activation missing');
    let current = pass(pass(apply(start, activation)));
    const pending = current.state.pendingOptionalSacrifice!;
    expect(pending.permanents).toHaveLength(count);
    const chosen = decline ? null : pending.permanents[draw(count)]!.oid;
    current = apply(current, { type: 'chooseOptionalSacrifice', player, oid: chosen });
    expect(eventsOfType(current.events, 'permanentSacrificed')).toHaveLength(decline ? 0 : 1);
    expect(eventsOfType(current.events, 'abilityTriggered')).toHaveLength(decline ? 0 : 1);
    if (!decline) {
      current = pass(pass(aim(current, oidOf(current.state, victim.name))));
      expect(lookupObject(current.state.objects, chosen!)?.zone).toBe('graveyard');
      expect(
        current.state.battlefield.filter(
          (oid) => lookupObject(current.state.objects, oid)?.card.kind === 'creature',
        ),
      ).toHaveLength(count - 1);
    } else
      expect(
        current.state.battlefield.filter(
          (oid) => lookupObject(current.state.objects, oid)?.card.kind === 'creature',
        ),
      ).toHaveLength(count + 1);
    expect(current.state.stack).toHaveLength(0);
  }
});
