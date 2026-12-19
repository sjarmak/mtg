import { describe, expect, it } from 'vitest';
import type { Card, Effect, EmblemSpec } from '@mtg/dsl';
import type { Action, GameState, ReduceResult, Target } from '@mtg/kernel';
import { lookupObject, pendingDecision, reduce, scenario } from '@mtg/kernel';
import { creature, MOUNTAIN, sorcery } from './cards';
import { apply, handOidOf, oidOf } from './helpers';

const STUDY: Effect = { kind: 'drawCards', count: 2, target: { kind: 'noTarget' } };
const GIFT: Effect = { kind: 'drawCards', count: 2, target: { kind: 'targetPlayer' } };

const castTrigger = (filter: object, effect: object): EmblemSpec =>
  ({
    name: 'Probe Emblem',
    triggers: [
      {
        kind: 'triggered',
        event: { kind: 'casts', subject: { controller: 'you', filter } },
        effects: [effect],
      },
    ],
  }) as EmblemSpec;

const TORCH = castTrigger({}, { kind: 'dealDamage', amount: 5, target: { kind: 'anyTarget' } });
const ANCIENT_WAY = castTrigger(
  { excludeCardTypes: ['creature'] },
  { kind: 'dealDamage', amount: 2, target: { kind: 'anyTarget' } },
);
const HERO = {
  name: 'Exile Emblem',
  triggers: [
    {
      kind: 'triggered',
      event: { kind: 'draws', controller: 'you' },
      effects: [{ kind: 'exileTarget', target: { kind: 'targetPermanentOpponentControls' } }],
    },
  ],
} as EmblemSpec;
const VITAL_FORCE = {
  name: 'Land Draw Emblem',
  triggers: [
    {
      kind: 'triggered',
      event: { kind: 'enters', subject: { controller: 'you', filter: { cardTypes: ['land'] } } },
      optional: true,
      effects: [{ kind: 'drawCards', count: 1, target: { kind: 'noTarget' } }],
    },
  ],
} as EmblemSpec;

const OPPONENT: Target = { kind: 'player', player: 1 };

function filler(): Card[] {
  return Array.from({ length: 10 }, (_, index) => creature(`Filler ${String(index)}`, 1, 1));
}

function settle(from: ReduceResult, aims: Target | readonly Target[], accept = true): ReduceResult {
  const queue = Array.isArray(aims) ? [...aims] : [aims as Target];
  let current = from;
  for (let guard = 0; guard < 60 && current.state.stack.length > 0; guard += 1) {
    const decision = pendingDecision(current.state);
    if (decision === null) throw new Error('the stack stalled with no decision');
    let action: Action | undefined;
    if (decision.kind === 'triggerTargets') {
      const aim = queue.length > 1 ? queue.shift()! : queue[0]!;
      action = decision.options.find(
        (option) =>
          option.type === 'chooseTriggerTargets' && JSON.stringify(option.targets[0]) === JSON.stringify(aim),
      );
    } else if (decision.kind === 'optionalTrigger') {
      action = { type: 'answerOptionalTrigger', player: decision.player, oid: decision.oid, accept };
    } else if (decision.kind === 'priority') {
      action = { type: 'passPriority', player: decision.player };
    }
    if (action === undefined) throw new Error(`no scripted answer for ${decision.kind}`);
    current = apply(current, action);
  }
  return current;
}

function cast(
  from: ReduceResult,
  name: string,
  aim: Target | readonly Target[],
  targets: readonly (Target | null)[] = [null],
): ReduceResult {
  const oid = handOidOf(from.state, 0, name);
  const result = reduce(from.state, { type: 'castSpell', player: 0, oid, targets });
  return settle({ state: result.state, events: [...from.events, ...result.events] }, aim);
}

function withEmblem(
  emblem: EmblemSpec,
  hand: readonly Card[],
  battlefield: { card: Card; controller: 0 | 1 }[] = [],
): ReduceResult {
  const grant = sorcery('Grant', [{ kind: 'createEmblem', emblem }], {});
  const state = scenario({
    battlefield,
    hands: [[grant, ...hand], []],
    libraries: [filler(), filler()],
  }).state;
  return cast({ state, events: [] }, 'Grant', OPPONENT);
}

const onBattlefield = (state: GameState, name: string) =>
  state.battlefield.some((oid) => lookupObject(state.objects, oid)?.card.name === name);

describe('emblem triggers beyond draws (CR 114.4, 603.2)', () => {
  it('Chandra, Torch of Defiance: the emblem deals 5 damage to a chosen target for each spell cast', () => {
    const granted = withEmblem(TORCH, [sorcery('Study', [STUDY], {}), sorcery('Second Study', [STUDY], {})]);
    const before = granted.state.players[1].life;
    const first = cast(granted, 'Study', OPPONENT);
    expect(first.state.players[1].life).toBe(before - 5);
    expect(first.state.players[0].life).toBe(granted.state.players[0].life);
    const second = cast(first, 'Second Study', OPPONENT);
    expect(second.state.players[1].life).toBe(before - 10);
  });

  it('Narset of the Ancient Way: a noncreature spell triggers 2 damage and a creature spell does not', () => {
    const granted = withEmblem(ANCIENT_WAY, [
      creature('Bear', 2, 2, { cost: {} }),
      sorcery('Study', [STUDY], {}),
    ]);
    const before = granted.state.players[1].life;
    const afterCreature = cast(granted, 'Bear', OPPONENT, []);
    expect(afterCreature.state.players[1].life).toBe(before);
    const afterSorcery = cast(afterCreature, 'Study', OPPONENT);
    expect(afterSorcery.state.players[1].life).toBe(before - 2);
  });

  it('Teferi, Hero of Dominaria: each card its holder draws exiles a permanent an opponent controls, and an opponent’s draw does not', () => {
    const granted = withEmblem(
      HERO,
      [sorcery('Study', [STUDY], {}), sorcery('Gift', [GIFT], {})],
      [
        { card: creature('Wolf A', 2, 2), controller: 1 },
        { card: creature('Wolf B', 2, 2), controller: 1 },
        { card: creature('Mine', 2, 2), controller: 0 },
      ],
    );
    const wolfA = oidOf(granted.state, 'Wolf A');
    const wolfB = oidOf(granted.state, 'Wolf B');
    const gift = cast(granted, 'Gift', { kind: 'permanent', oid: wolfA }, [OPPONENT]);
    expect(onBattlefield(gift.state, 'Wolf A')).toBe(true);
    expect(onBattlefield(gift.state, 'Wolf B')).toBe(true);
    const study = cast(gift, 'Study', [
      { kind: 'permanent', oid: wolfA },
      { kind: 'permanent', oid: wolfB },
    ]);
    expect(onBattlefield(study.state, 'Wolf A')).toBe(false);
    expect(onBattlefield(study.state, 'Wolf B')).toBe(false);
    expect(onBattlefield(study.state, 'Mine')).toBe(true);
    expect([wolfA, wolfB].map((oid) => lookupObject(study.state.objects, oid)?.zone)).toEqual([
      'exile',
      'exile',
    ]);
  });

  it('Nissa, Vital Force: a land its holder puts onto the battlefield offers a draw that may be declined', () => {
    const granted = withEmblem(VITAL_FORCE, [MOUNTAIN, MOUNTAIN]);
    const handSize = granted.state.players[0].hand.length;
    const play = (from: ReduceResult, accept: boolean) =>
      settle(
        {
          state: reduce(from.state, {
            type: 'playLand',
            player: 0,
            oid: handOidOf(from.state, 0, MOUNTAIN.name),
          }).state,
          events: [],
        },
        OPPONENT,
        accept,
      );
    const declined = play(granted, false);
    expect(declined.state.players[0].hand.length).toBe(handSize - 1);
    const accepted = play(granted, true);
    expect(accepted.state.players[0].hand.length).toBe(handSize - 1 + 1);
  });
});
