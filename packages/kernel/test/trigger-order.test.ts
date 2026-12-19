import { parseCard, type Card, type CardInput } from '@mtg/dsl';
import {
  lookupObject,
  pendingDecision,
  scenario,
  validateAction,
  type ObjectId,
  type ReduceResult,
} from '@mtg/kernel';
import { describe, expect, it } from 'vitest';
import { creature, FOREST } from './cards';
import { apply, handOidOf } from './helpers';

function watcher(name: string, id: string, amount: number): Card {
  return parseCard({
    kind: 'creature',
    id,
    name,
    rarity: 'common',
    set: { code: 'TST', collectorNumber: 200 + amount },
    manaCost: { generic: 1 },
    colors: [],
    power: 1,
    toughness: 1,
    abilities: [
      {
        kind: 'triggered',
        condition: 'anotherControlledCreatureEnters',
        effects: [{ kind: 'gainLife', amount, target: { kind: 'noTarget' } }],
      },
    ],
  } as unknown as CardInput);
}

const SMALL = watcher('Small Watcher', 'tst-small-watcher', 1);
const LARGE = watcher('Large Watcher', 'tst-large-watcher', 3);
const ENTRANT = creature('Walk In', 1, 1, { cost: { generic: 1 } });
const SEATS = [0, 1] as const;

function castEntrant(
  player: 0 | 1,
  watchers: readonly Card[],
  stops: readonly [boolean, boolean] | null = [true, true],
): ReduceResult {
  let current = scenario({
    triggerOrderStops: stops ?? undefined,
    active: player,
    battlefield: [
      { card: FOREST, controller: player },
      ...watchers.map((card) => ({ card, controller: player })),
    ],
    hands: player === 0 ? [[ENTRANT], []] : [[], [ENTRANT]],
  });
  const land = current.state.battlefield[0]!;
  current = apply(current, { type: 'activateManaAbility', player, oid: land, color: 'G' });
  const oid = handOidOf(current.state, player, ENTRANT.name);
  current = apply(current, { type: 'castSpell', player, oid, targets: [] });
  current = apply(current, { type: 'passPriority', player });
  return apply(current, { type: 'passPriority', player: player === 0 ? 1 : 0 });
}

function nameOf(result: ReduceResult, oid: ObjectId): string {
  return lookupObject(result.state.objects, oid)!.card.name;
}

describe('the controller orders simultaneous triggers (CR 603.3b)', () => {
  it.each(SEATS)('asks which of two different triggers goes on the stack first (seat %i)', (player) => {
    const asked = castEntrant(player, [SMALL, LARGE]);
    const decision = pendingDecision(asked.state);
    if (decision?.kind !== 'triggerOrder') throw new Error(`expected a trigger order, got ${decision?.kind}`);
    expect(decision.player).toBe(player);
    expect(decision.ordered).toEqual([]);
    expect(decision.remaining.map((entry) => nameOf(asked, entry.source)).sort()).toEqual([
      'Large Watcher',
      'Small Watcher',
    ]);
    expect(decision.options).toEqual([
      { type: 'chooseTriggerNext', player, position: 0 },
      { type: 'chooseTriggerNext', player, position: 1 },
    ]);
    expect(asked.state.stack.map((entry) => entry.ability).filter(Boolean)).toEqual([]);
  });

  it.each(SEATS.flatMap((player) => [0, 1].map((position) => ({ player, position }))))(
    'puts the chosen trigger on the stack first, so it resolves last (seat $player, position $position)',
    ({ player, position }) => {
      const asked = castEntrant(player, [SMALL, LARGE]);
      const decision = pendingDecision(asked.state);
      if (decision?.kind !== 'triggerOrder') throw new Error('expected a trigger order');
      const first = decision.remaining[position]!;
      const second = decision.remaining[1 - position]!;
      const answered = apply(asked, { type: 'chooseTriggerNext', player, position });
      expect(pendingDecision(answered.state)?.kind).toBe('priority');
      const abilities = answered.state.stack.flatMap((entry) =>
        entry.ability ? [entry.ability.sourceOid] : [],
      );
      expect(abilities).toEqual([first.source, second.source]);
    },
  );

  it.each(SEATS)('does not ask when the triggers are the same ability twice (seat %i)', (player) => {
    const twin = watcher('Small Watcher', 'tst-small-watcher', 1);
    const result = castEntrant(player, [SMALL, twin]);
    expect(pendingDecision(result.state)?.kind).toBe('priority');
    expect(result.state.stack.filter((entry) => entry.ability !== null)).toHaveLength(2);
  });

  it('does not ask for a single trigger', () => {
    const result = castEntrant(0, [SMALL]);
    expect(pendingDecision(result.state)?.kind).toBe('priority');
    expect(result.state.stack.filter((entry) => entry.ability !== null)).toHaveLength(1);
  });

  it('refuses an out-of-range position, the wrong seat and an answer with nothing pending', () => {
    const asked = castEntrant(0, [SMALL, LARGE]);
    expect(validateAction(asked.state, { type: 'chooseTriggerNext', player: 0, position: 2 })).toMatch(
      /not a trigger/,
    );
    expect(validateAction(asked.state, { type: 'chooseTriggerNext', player: 0, position: -1 })).toMatch(
      /not a trigger/,
    );
    expect(validateAction(asked.state, { type: 'chooseTriggerNext', player: 1, position: 0 })).not.toBeNull();
    const idle = scenario({ hands: [[ENTRANT], []] });
    expect(validateAction(idle.state, { type: 'chooseTriggerNext', player: 0, position: 0 })).toMatch(
      /no trigger order/,
    );
  });

  it('asks for three triggers one position at a time and places the last without a question', () => {
    const medium = watcher('Medium Watcher', 'tst-medium-watcher', 2);
    const asked = castEntrant(0, [SMALL, LARGE, medium]);
    const first = pendingDecision(asked.state);
    if (first?.kind !== 'triggerOrder') throw new Error('expected a trigger order');
    expect(first.remaining).toHaveLength(3);
    const second = pendingDecision(apply(asked, { type: 'chooseTriggerNext', player: 0, position: 2 }).state);
    if (second?.kind !== 'triggerOrder') throw new Error('expected a second question');
    expect(second.ordered).toEqual([first.remaining[2]]);
    expect(second.remaining).toEqual([first.remaining[0], first.remaining[1]]);
    const done = apply(apply(asked, { type: 'chooseTriggerNext', player: 0, position: 2 }), {
      type: 'chooseTriggerNext',
      player: 0,
      position: 1,
    });
    expect(done.state.pendingTriggerOrder).toBeUndefined();
    expect(done.state.stack.flatMap((entry) => (entry.ability ? [entry.ability.sourceOid] : []))).toEqual([
      first.remaining[2]!.source,
      first.remaining[1]!.source,
      first.remaining[0]!.source,
    ]);
  });

  it.each(SEATS)(
    'asks each controller in turn order when both have different triggers (active seat %i)',
    (active: 0 | 1) => {
      const ender = (name: string, id: string, amount: number): Card =>
        parseCard({
          kind: 'creature',
          id,
          name,
          rarity: 'common',
          set: { code: 'TST', collectorNumber: 300 + amount },
          manaCost: { generic: 1 },
          colors: [],
          power: 1,
          toughness: 1,
          abilities: [
            {
              kind: 'triggered',
              condition: 'beginningOfEndStep',
              effects: [{ kind: 'gainLife', amount, target: { kind: 'noTarget' } }],
            },
          ],
        } as unknown as CardInput);
      const mine = [ender('Dusk One', 'tst-dusk-one', 1), ender('Dusk Two', 'tst-dusk-two', 2)];
      const theirs = [ender('Dawn One', 'tst-dawn-one', 3), ender('Dawn Two', 'tst-dawn-two', 4)];
      const other: 0 | 1 = active === 0 ? 1 : 0;
      let current = scenario({
        triggerOrderStops: [true, true],
        active,
        battlefield: [
          ...mine.map((card) => ({ card, controller: active })),
          ...theirs.map((card) => ({ card, controller: other })),
        ],
      });
      for (let guard = 0; guard < 40; guard += 1) {
        const decision = pendingDecision(current.state);
        if (decision?.kind === 'priority') {
          current = apply(current, { type: 'passPriority', player: decision.player });
        } else if (decision?.kind === 'declareAttackers') {
          current = apply(current, { type: 'declareAttackers', player: decision.player, attackers: [] });
        } else break;
      }
      const first = pendingDecision(current.state);
      if (first?.kind !== 'triggerOrder') throw new Error(`expected a trigger order, got ${first?.kind}`);
      expect(first.player).toBe(active);
      expect(first.remaining.map((entry) => nameOf(current, entry.source)).sort()).toEqual([
        'Dusk One',
        'Dusk Two',
      ]);
      current = apply(current, { type: 'chooseTriggerNext', player: active, position: 1 });
      const second = pendingDecision(current.state);
      if (second?.kind !== 'triggerOrder')
        throw new Error(`expected a second trigger order, got ${second?.kind}`);
      expect(second.player).toBe(other);
      expect(second.remaining.map((entry) => nameOf(current, entry.source)).sort()).toEqual([
        'Dawn One',
        'Dawn Two',
      ]);
      expect(second.ordered).toEqual([]);
      current = apply(current, { type: 'chooseTriggerNext', player: other, position: 0 });
      const stacked = current.state.stack.flatMap((entry) =>
        entry.ability ? [nameOf(current, entry.ability.sourceOid)] : [],
      );
      expect(stacked).toEqual([
        'Dusk Two',
        'Dusk One',
        ...second.remaining.map((entry) => nameOf(current, entry.source)),
      ]);
    },
  );

  it.each([0, 1])(
    'keeps identical triggers together when one of them is chosen (position %i)',
    (position) => {
      const twin = watcher('Small Watcher', 'tst-small-watcher', 1);
      const asked = castEntrant(0, [SMALL, twin, LARGE]);
      const decision = pendingDecision(asked.state);
      if (decision?.kind !== 'triggerOrder') throw new Error('expected a trigger order');
      expect(decision.remaining).toHaveLength(3);
      const chosen = decision.remaining[position === 0 ? 0 : 2]!;
      const answered = apply(asked, {
        type: 'chooseTriggerNext',
        player: 0,
        position: position === 0 ? 0 : 2,
      });
      expect(pendingDecision(answered.state)?.kind).toBe('priority');
      const names = answered.state.stack.flatMap((entry) =>
        entry.ability ? [nameOf(answered, entry.ability.sourceOid)] : [],
      );
      expect(names).toHaveLength(3);
      expect(names[0]).toBe(nameOf(answered, chosen.source));
      expect(names).toEqual(
        nameOf(answered, chosen.source) === 'Large Watcher'
          ? ['Large Watcher', 'Small Watcher', 'Small Watcher']
          : ['Small Watcher', 'Small Watcher', 'Large Watcher'],
      );
    },
  );

  it.each([null, [false, false] as const, [false, true] as const])(
    'keeps the fixed order and records no extra decision when this seat has no stop (%j)',
    (stops) => {
      const result = castEntrant(0, [SMALL, LARGE], stops);
      expect(pendingDecision(result.state)?.kind).toBe('priority');
      expect(result.state.pendingTriggerOrder).toBeUndefined();
      const sources = result.state.stack.flatMap((entry) =>
        entry.ability ? [nameOf(result, entry.ability.sourceOid)] : [],
      );
      expect(sources).toEqual(['Small Watcher', 'Large Watcher']);
    },
  );

  it('leaves a game created without the setting byte-identical in its config', () => {
    const start = scenario({});
    expect(Object.keys(start.state.config)).not.toContain('triggerOrderStops');
    expect(JSON.stringify(start.state.config)).not.toContain('triggerOrderStops');
  });
});
