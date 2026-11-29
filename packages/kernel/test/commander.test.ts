import { describe, expect, it } from 'vitest';
import { BASIC_LANDS, parseCard, renderOracleText } from '@mtg/dsl';
import type { Card } from '@mtg/dsl';
import { COMMANDER_RULES } from '@mtg/engine';
import type { SessionSpec } from '@mtg/engine';
import type { Action, GameSetup, ReduceResult } from '@mtg/kernel';
import { createGame, kernelBackend, legalActions, lookupObject, reduce } from '@mtg/kernel';

const mountain = BASIC_LANDS.find((card) => card.name === 'Mountain')!;
const island = BASIC_LANDS.find((card) => card.name === 'Island')!;
const commander = parseCard({
  id: 'test-mountain-chief',
  name: 'Mountain Chief',
  kind: 'creature',
  rarity: 'rare',
  set: { code: 'TST', collectorNumber: 1 },
  manaCost: { R: 1 },
  colors: ['R'],
  supertypes: ['legendary'],
  power: 7,
  toughness: 1,
});
const bolt = parseCard({
  id: 'test-one-damage',
  name: 'One Damage',
  kind: 'instant',
  rarity: 'common',
  set: { code: 'TST', collectorNumber: 2 },
  manaCost: { R: 1 },
  colors: ['R'],
  effects: [{ kind: 'dealDamage', amount: 1, target: { kind: 'anyTarget' } }],
});
const bounce = parseCard({
  id: 'test-bounce',
  name: 'Bounce',
  kind: 'instant',
  rarity: 'common',
  set: { code: 'TST', collectorNumber: 3 },
  manaCost: { R: 1 },
  colors: ['R'],
  effects: [{ kind: 'returnToHand', target: { kind: 'targetCreature' } }],
});

const WALKER_INPUT = {
  id: 'test-ember-sage',
  name: 'Ember Sage, Hill Warden',
  kind: 'planeswalker',
  rarity: 'mythic',
  set: { code: 'TST', collectorNumber: 4 },
  manaCost: { R: 1 },
  colors: ['R'],
  supertypes: ['legendary'],
  subtypes: ['Ember'],
  startingLoyalty: 1,
  deckConstruction: { kind: 'canBeYourCommander' },
} as const;
const walker = parseCard(WALKER_INPUT);

function setup(extra: readonly Card[] = [], first: Card = commander): GameSetup {
  return {
    seed: 'test-commander',
    decks: [
      { name: 'First', commander: first, cards: Array<Card>(99).fill(mountain) },
      { name: 'Second', commander, cards: [...extra, ...Array<Card>(99 - extra.length).fill(mountain)] },
    ],
  };
}

function take(game: ReduceResult, predicate: (action: Action) => boolean): ReduceResult {
  const action = legalActions(game.state).find(predicate);
  if (!action) throw new Error('Expected action was not offered');
  return reduce(game.state, action);
}

function until(game: ReduceResult, predicate: (game: ReduceResult) => boolean): ReduceResult {
  for (let i = 0; i < 240; i++) {
    if (predicate(game)) return game;
    game = take(
      game,
      (action) =>
        action.type === 'keepHand' ||
        action.type === 'passPriority' ||
        (action.type === 'declareAttackers' && action.attackers.length === 0) ||
        (action.type === 'declareBlockers' && action.blocks.length === 0) ||
        action.type === 'discard',
    );
  }
  throw new Error('Position did not become reachable');
}

const has = (game: ReduceResult, predicate: (action: Action) => boolean) =>
  legalActions(game.state).some(predicate);

const land = (player: 0 | 1) => (action: Action) => action.type === 'playLand' && action.player === player;
const cast = (oid: string) => (action: Action) => action.type === 'castSpell' && action.oid === oid;

describe('native Commander', () => {
  it('opens and replays a native Commander table through the backend', async () => {
    const seat = (name: string) => ({
      name,
      controller: 'local' as const,
      deck: {
        name,
        cards: [{ name: mountain.name, count: 99 }],
        commanders: [{ name: commander.name, count: 1 }],
      },
    });
    const spec: SessionSpec = {
      content: { kind: 'dsl-set', setCode: 'TST' },
      rules: COMMANDER_RULES,
      seats: [seat('North'), seat('South')],
      seed: 'commander-backend',
      maximumTurns: null,
    };
    const backend = kernelBackend({
      content: {
        resolve: (_ref, _decks, seed) => ({
          ok: true,
          setup: { ...setup(), seed },
        }),
      },
    });
    expect(await backend.supports(spec)).toEqual([]);
    const opened = await backend.open(spec);
    if (!opened.ok) throw new Error(opened.error.message);
    for (const seat of opened.session.view.seats) {
      expect(seat.life).toBe(40);
      expect(seat.commandZone?.map(({ name }) => name)).toEqual([commander.name]);
    }
    const first = opened.session.decision?.options[0];
    if (first === undefined) throw new Error('Expected an opening decision');
    const moved = await opened.session.submit(first.id);
    if (!moved.ok) throw new Error(moved.error.message);
    const replayed = await backend.reopen(moved.session.record);
    if (!replayed.ok) throw new Error(replayed.error.message);
    expect(replayed.session.fingerprint).toBe(moved.session.fingerprint);
  });

  it('sets aside the commander, starts at 40, and validates identity and singleton', () => {
    const state = createGame(setup()).state;
    for (const player of state.players) {
      expect(player.life).toBe(40);
      expect(player.hand).toHaveLength(7);
      expect(player.library).toHaveLength(92);
    }
    for (const oid of state.commander!.cards) {
      expect(lookupObject(state.objects, oid)?.zone).toBe('command');
    }
    const input = setup();
    const [first, second] = input.decks;
    expect(() =>
      createGame({ ...input, decks: [{ ...first, cards: [island, ...first.cards.slice(1)] }, second] }),
    ).toThrow(/color identity/i);
    expect(() => createGame(setup([bolt, bolt]))).toThrow(/singleton/i);
    expect(() =>
      createGame({ ...input, decks: [{ ...first, cards: first.cards.slice(1) }, second] }),
    ).toThrow(/100/);
  });

  it('allows a first cast at face cost and charges two more after returning from death', () => {
    const initial = setup([bolt]);
    const [first, second] = initial.decks;
    let game = createGame({ ...initial, seed: 'commander-answers-0', decks: [first, second] });
    const oid = game.state.commander!.cards[0];
    game = take(
      until(game, (g) => has(g, land(0))),
      land(0),
    );
    game = take(game, cast(oid));
    expect(game.state.commander!.casts[0]).toBe(1);
    game = take(
      until(game, (g) => has(g, land(1))),
      land(1),
    );
    const shoot = (action: Action) =>
      action.type === 'castSpell' &&
      action.player === 1 &&
      action.targets[0]?.kind === 'permanent' &&
      action.targets[0].oid === oid;
    game = take(game, shoot);
    game = until(game, (g) => has(g, (a) => a.type === 'chooseCommanderReturn'));
    expect(lookupObject(game.state.objects, oid)?.zone).toBe('graveyard');
    const deathChoice = game;
    const decline = take(game, (a) => a.type === 'chooseCommanderReturn' && !a.returnToCommand);
    expect(lookupObject(decline.state.objects, oid)?.zone).toBe('graveyard');
    expect(has(decline, (a) => a.type === 'chooseCommanderReturn')).toBe(false);
    game = take(deathChoice, (a) => a.type === 'chooseCommanderReturn' && a.returnToCommand);
    expect(lookupObject(game.state.objects, oid)?.zone).toBe('command');
    game = take(
      until(game, (g) => has(g, land(0))),
      land(0),
    );
    expect(has(game, cast(oid))).toBe(false);
    game = take(
      until(game, (g) => has(g, land(0))),
      land(0),
    );
    game = take(game, cast(oid));
    expect(game.state.commander!.casts[0]).toBe(2);
  });

  it('offers a bounce replacement before moving the card to a hidden zone', () => {
    let game = createGame({ ...setup([bounce]), seed: 'commander-answers-0' });
    const oid = game.state.commander!.cards[0];
    game = take(
      until(game, (g) => has(g, land(0))),
      land(0),
    );
    game = take(game, cast(oid));
    game = take(
      until(game, (g) => has(g, land(1))),
      land(1),
    );
    game = take(
      game,
      (a) => a.type === 'castSpell' && a.targets[0]?.kind === 'permanent' && a.targets[0].oid === oid,
    );
    game = until(game, (g) => has(g, (a) => a.type === 'chooseCommanderReturn'));
    expect(lookupObject(game.state.objects, oid)?.zone).toBe('battlefield');
    expect(
      lookupObject(
        take(game, (a) => a.type === 'chooseCommanderReturn' && !a.returnToCommand).state.objects,
        oid,
      )?.zone,
    ).toBe('hand');
    expect(
      lookupObject(
        take(game, (a) => a.type === 'chooseCommanderReturn' && a.returnToCommand).state.objects,
        oid,
      )?.zone,
    ).toBe('command');
  });

  it('ends the game at 21 combat damage despite the opponent still having life', () => {
    let game = createGame(setup());
    const oid = game.state.commander!.cards[0];
    game = take(
      until(game, (g) => has(g, land(0))),
      land(0),
    );
    game = take(game, cast(oid));
    const attack = (a: Action) =>
      a.type === 'declareAttackers' && a.attackers.some((attacker) => attacker.oid === oid);
    for (let total = 7; total <= 21; total += 7) {
      game = take(
        until(game, (g) => has(g, attack)),
        attack,
      );
      game = until(game, (g) => g.state.commander!.damage[1][0] === total);
      expect(game.state.players[1].life).toBe(40 - total);
      if (total < 21) expect(game.state.result).toBeNull();
    }
    expect(game.state.result).toMatchObject({ winner: 0, reason: 'commanderDamage' });
  });

  it('seats a planeswalker printed "can be your commander" and charges it commander tax', () => {
    expect(renderOracleText(walker)).toBe('Ember Sage, Hill Warden can be your commander.');
    const { deckConstruction: _line, ...unmarked } = WALKER_INPUT;
    expect(() => createGame(setup([], parseCard(unmarked)))).toThrow(/legendary creature commander/);
    expect(() => parseCard({ ...WALKER_INPUT, supertypes: [] })).toThrow(/legendary planeswalker/);
    expect(() => parseCard({ ...commander, deckConstruction: { kind: 'canBeYourCommander' } })).toThrow(
      /legendary planeswalker/,
    );

    const initial = setup([bolt], walker);
    let game = createGame({ ...initial, seed: 'commander-answers-0' });
    const oid = game.state.commander!.cards[0];
    expect(lookupObject(game.state.objects, oid)?.zone).toBe('command');
    game = take(
      until(game, (g) => has(g, land(0))),
      land(0),
    );
    game = take(game, cast(oid));
    game = until(game, (g) => lookupObject(g.state.objects, oid)?.zone === 'battlefield');
    expect(game.state.commander!.casts[0]).toBe(1);
    game = take(
      until(game, (g) => has(g, land(1))),
      land(1),
    );
    game = take(
      game,
      (a) =>
        a.type === 'castSpell' &&
        a.player === 1 &&
        a.targets[0]?.kind === 'permanent' &&
        a.targets[0].oid === oid,
    );
    game = until(game, (g) => has(g, (a) => a.type === 'chooseCommanderReturn'));
    expect(lookupObject(game.state.objects, oid)?.zone).toBe('graveyard');
    game = take(game, (a) => a.type === 'chooseCommanderReturn' && a.returnToCommand);
    expect(lookupObject(game.state.objects, oid)?.zone).toBe('command');
    game = take(
      until(game, (g) => has(g, land(0))),
      land(0),
    );
    expect(has(game, cast(oid))).toBe(false);
    game = take(
      until(game, (g) => has(g, land(0))),
      land(0),
    );
    game = take(game, cast(oid));
    expect(game.state.commander!.casts[0]).toBe(2);
  });
});
