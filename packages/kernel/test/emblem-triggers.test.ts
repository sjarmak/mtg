import { describe, expect, it } from 'vitest';
import type { Card, Effect, EmblemSpec } from '@mtg/dsl';
import type { GameState, ReduceResult } from '@mtg/kernel';
import { pendingDecision, reduce, scenario } from '@mtg/kernel';
import { creature, planeswalker, sorcery } from './cards';
import { apply, handOidOf, oidOf } from './helpers';

const DRAWS_EMBLEM: EmblemSpec = {
  name: 'Draw Emblem',
  triggers: [{ kind: 'triggered', event: { kind: 'draws' }, effects: [{ kind: 'loseLife', amount: 2 }] }],
};

const OWN_DRAWS_EMBLEM: EmblemSpec = {
  name: 'Own Draw Emblem',
  triggers: [
    {
      kind: 'triggered',
      event: { kind: 'draws', controller: 'you' },
      effects: [{ kind: 'loseLife', amount: 3 }],
    },
  ],
};

const STUDY: Effect = { kind: 'drawCards', count: 2, target: { kind: 'noTarget' } };
const GIFT: Effect = { kind: 'drawCards', count: 2, target: { kind: 'targetPlayer' } };

function filler(): readonly Card[] {
  return Array.from({ length: 10 }, (_, index) => creature(`Filler ${String(index)}`, 1, 1));
}

function settle(from: ReduceResult): ReduceResult {
  let current = from;
  for (let guard = 0; guard < 40 && current.state.stack.length > 0; guard += 1) {
    const decision = pendingDecision(current.state);
    if (decision?.kind === 'triggerTargets') {
      const choice = decision.options.find((option) => option.type !== 'concede');
      if (choice === undefined) throw new Error('the trigger offered no target');
      current = apply(current, choice);
      continue;
    }
    if (decision === null || decision.kind !== 'priority') {
      throw new Error(`the stack stalled on ${String(decision?.kind)}`);
    }
    current = apply(current, { type: 'passPriority', player: decision.player });
  }
  return current;
}

function activateGive(state: GameState): ReduceResult {
  const start: ReduceResult = { state, events: [] };
  return settle(
    apply(start, {
      type: 'activateAbility',
      player: 0,
      oid: oidOf(state, 'Test Ob'),
      abilityIndex: 0,
      targets: [{ kind: 'player', player: 1 }],
      sacrifices: [],
    }),
  );
}

function castDraw(from: ReduceResult, name: 'Study' | 'Gift'): ReduceResult {
  const oid = handOidOf(from.state, 0, name);
  const targets = name === 'Gift' ? [{ kind: 'player' as const, player: 1 as const }] : [null];
  const result = reduce(from.state, { type: 'castSpell', player: 0, oid, targets });
  return settle({ state: result.state, events: [...from.events, ...result.events] });
}

const OB = planeswalker('Test Ob', 8, [
  {
    kind: 'activated',
    loyaltyCost: -8,
    cost: { mana: {} },
    effects: [{ kind: 'giveEmblem', target: { kind: 'targetOpponent' }, emblem: DRAWS_EMBLEM }],
  },
]);

function table() {
  return scenario({
    battlefield: [{ card: OB, controller: 0 }],
    hands: [[sorcery('Study', [STUDY], {}), sorcery('Gift', [GIFT], {})], []],
    libraries: [filler(), filler()],
  }).state;
}

describe('an emblem given to a target opponent, with a draw trigger (CR 114.2, 603.2)', () => {
  it('makes the targeted opponent the emblem’s controller and owner of its trigger', () => {
    const given = activateGive(table());
    expect(given.state.emblems.map((emblem) => emblem.controller)).toEqual([1]);
  });

  it('costs the emblem’s controller 2 life per card drawn, whoever draws it', () => {
    const given = activateGive(table());
    const [mine, theirs] = given.state.players.map((player) => player.life) as [number, number];
    const ownDraw = castDraw(given, 'Study');
    expect(ownDraw.state.players[0].hand.length).toBe(given.state.players[0].hand.length - 1 + 2);
    expect(ownDraw.state.players.map((player) => player.life)).toEqual([mine, theirs - 4]);
    const theirDraw = castDraw(ownDraw, 'Gift');
    expect(theirDraw.state.players[1].hand.length).toBe(ownDraw.state.players[1].hand.length + 2);
    expect(theirDraw.state.players.map((player) => player.life)).toEqual([mine, theirs - 8]);
  });

  it('does nothing before the emblem exists', () => {
    const start: ReduceResult = { state: table(), events: [] };
    const drawn = castDraw(castDraw(start, 'Study'), 'Gift');
    expect(drawn.state.players.map((player) => player.life)).toEqual(
      start.state.players.map((player) => player.life),
    );
  });

  it('a draw trigger limited to its controller ignores the other player’s draws', () => {
    const state = scenario({
      hands: [
        [
          sorcery('Grant', [{ kind: 'createEmblem', emblem: OWN_DRAWS_EMBLEM }], {}),
          sorcery('Study', [STUDY], {}),
          sorcery('Gift', [GIFT], {}),
        ],
        [],
      ],
      libraries: [filler(), filler()],
    }).state;
    const grantOid = handOidOf(state, 0, 'Grant');
    const granted = settle({
      state: reduce(state, { type: 'castSpell', player: 0, oid: grantOid, targets: [null] }).state,
      events: [],
    });
    expect(granted.state.emblems).toHaveLength(1);
    const lifeBefore = granted.state.players[0].life;
    const opponentDraws = castDraw(granted, 'Gift');
    expect(opponentDraws.state.players[0].life).toBe(lifeBefore);
    const ownDraws = castDraw(opponentDraws, 'Study');
    expect(ownDraws.state.players[0].life).toBe(lifeBefore - 6);
  });

  it('mills a target opponent five cards each time its holder casts a spell', () => {
    const jaceEmblem: EmblemSpec = {
      name: 'Jace Emblem',
      triggers: [
        {
          kind: 'triggered',
          event: { kind: 'casts', subject: { controller: 'you', filter: {} } },
          effects: [{ kind: 'millCards', count: 5, target: { kind: 'targetOpponent' } }],
        },
      ],
    };
    const state = scenario({
      hands: [
        [sorcery('Grant', [{ kind: 'createEmblem', emblem: jaceEmblem }], {}), sorcery('Study', [STUDY], {})],
        [sorcery('Study', [STUDY], {})],
      ],
      libraries: [filler(), filler()],
    }).state;
    const granted = settle({
      state: reduce(state, {
        type: 'castSpell',
        player: 0,
        oid: handOidOf(state, 0, 'Grant'),
        targets: [null],
      }).state,
      events: [],
    });
    const before = granted.state.players[1].library.length;
    const cast = castDraw(granted, 'Study');
    expect(cast.state.players[1].library.length).toBe(before - 5);
    expect(cast.state.players[1].graveyard.length).toBe(granted.state.players[1].graveyard.length + 5);
    expect(cast.state.players[0].library.length).toBe(granted.state.players[0].library.length - 2);
  });
});
