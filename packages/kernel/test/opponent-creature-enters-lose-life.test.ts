import { describe, expect, it } from 'vitest';
import { parseCard, type Card, type CardInput } from '@mtg/dsl';
import {
  beginTrace,
  moveObject,
  pendingDecision,
  resolveAnswered,
  resolveTop,
  scenario,
  settle,
  type PlayerId,
  type Trace,
} from '@mtg/kernel';
import { artifact, creature, lands, MOUNTAIN, sorcery } from './cards';
import { apply, handOidOf } from './helpers';

const seeker = (name: string, optional: boolean): Card =>
  parseCard({
    kind: 'creature',
    id: `tst-${name.toLowerCase().replace(/ /gu, '-')}`,
    name,
    rarity: 'common',
    set: { code: 'TST', collectorNumber: 1 },
    manaCost: { generic: 2, B: 1 },
    colors: ['B'],
    subtypes: ['Vampire', 'Shaman'],
    power: 2,
    toughness: 2,
    abilities: [
      {
        kind: 'triggered',
        condition: 'structured',
        event: { kind: 'enters', subject: { controller: 'opponent', filter: { cardTypes: ['creature'] } } },
        ...(optional ? { optional: true } : {}),
        effects: [{ kind: 'loseLife', amount: 1, target: { kind: 'triggeringPlayer' } }],
      },
    ],
  } as unknown as CardInput);

const BLOOD_SEEKER = seeker('Blood Seeker', true);
const FORCED = seeker('Forced Seeker', false);
const BEAR = creature('Entering Bear', 2, 2);

function arrival(source: Card, entrant: Card, seeker: PlayerId, enterer: PlayerId): Trace {
  const start = scenario({
    battlefield: [{ card: source, controller: seeker }],
    hands: enterer === 0 ? [[entrant], []] : [[], [entrant]],
  }).state;
  return settle(moveObject(beginTrace(start), handOidOf(start, enterer, entrant.name), 'battlefield'));
}

const lives = (trace: Trace) => trace.state.players.map((player) => player.life);

describe('Blood Seeker: whenever a creature an opponent controls enters, you may have that player lose 1 life', () => {
  it.each([0, 1] as const)('the opponent of seat %i loses 1 life when the seat accepts', (owner) => {
    const enterer = (1 - owner) as PlayerId;
    const run = arrival(BLOOD_SEEKER, BEAR, owner, enterer);
    expect(run.state.stack).toHaveLength(1);
    const asked = resolveTop(run);
    expect(asked.state.turn.awaiting).toBe('optionalTrigger');
    expect(lives(resolveAnswered(asked, true))).toEqual(enterer === 0 ? [19, 20] : [20, 19]);
  });

  it('loses nothing when the choice is declined', () => {
    const asked = resolveTop(arrival(BLOOD_SEEKER, BEAR, 0, 1));
    expect(lives(resolveAnswered(asked, false))).toEqual([20, 20]);
  });

  it("does not trigger for the controller's own creature, a noncreature, or the source entering", () => {
    expect(arrival(BLOOD_SEEKER, BEAR, 0, 0).state.stack).toHaveLength(0);
    expect(arrival(BLOOD_SEEKER, artifact('Entering Relic', { generic: 2 }), 0, 1).state.stack).toHaveLength(
      0,
    );
    const start = scenario({ hands: [[BLOOD_SEEKER], []] }).state;
    const entered = settle(
      moveObject(beginTrace(start), handOidOf(start, 0, BLOOD_SEEKER.name), 'battlefield'),
    );
    expect(entered.state.stack).toHaveLength(0);
  });
});

describe('the mandatory wording: whenever a creature an opponent controls enters, that player loses 1 life', () => {
  it.each([0, 1] as const)(
    "makes the entering creature's controller lose 1 life, seeker seat %i",
    (owner) => {
      const enterer = (1 - owner) as PlayerId;
      const run = arrival(FORCED, BEAR, owner, enterer);
      expect(run.state.stack).toHaveLength(1);
      expect(lives(resolveTop(run))).toEqual(enterer === 0 ? [19, 20] : [20, 19]);
    },
  );
});

describe("the entering creature's controller, not its owner, is the player", () => {
  const enterUnder = (owner: PlayerId, controller: PlayerId, source: Card, seekerSeat: PlayerId) => {
    const start = scenario({
      battlefield: [{ card: source, controller: seekerSeat }],
      hands: owner === 0 ? [[BEAR], []] : [[], [BEAR]],
    }).state;
    return settle(
      moveObject(beginTrace(start), handOidOf(start, owner, BEAR.name), 'battlefield', { controller }),
    );
  };

  it.each([0, 1] as const)(
    'makes the new controller lose 1 life when the owner is the seeker, seat %i',
    (seeker) => {
      const other = (1 - seeker) as PlayerId;
      const run = enterUnder(seeker, other, FORCED, seeker);
      expect(run.state.stack).toHaveLength(1);
      expect(lives(resolveTop(run))).toEqual(other === 0 ? [19, 20] : [20, 19]);
    },
  );

  it.each([0, 1] as const)(
    "ignores a creature the seeker's opponent owns but the seeker controls, seat %i",
    (seeker) => {
      const other = (1 - seeker) as PlayerId;
      expect(enterUnder(other, seeker, FORCED, seeker).state.stack).toHaveLength(0);
    },
  );
});

describe('a token entering under the opponent', () => {
  const TOKEN_MAKER = sorcery(
    'Seeker Token Maker',
    [
      {
        kind: 'createToken',
        count: 1,
        token: { name: 'Seeker Cat', power: 1, toughness: 1, colors: ['W'], subtypes: ['Cat'], keywords: [] },
      },
    ] as never,
    { R: 1 },
  );

  it.each([0, 1] as const)(
    'triggers the seeker of seat %i when the other seat makes a creature token',
    (seeker) => {
      const maker = (1 - seeker) as PlayerId;
      const start = scenario({
        active: maker,
        battlefield: [
          { card: FORCED, controller: seeker },
          ...lands(MOUNTAIN, 1).map((land) => ({ card: land, controller: maker })),
        ],
        hands: maker === 0 ? [[TOKEN_MAKER], []] : [[], [TOKEN_MAKER]],
      });
      let current = apply(start, {
        type: 'castSpell',
        player: maker,
        oid: handOidOf(start.state, maker, TOKEN_MAKER.name),
        targets: [null],
      });
      for (let guard = 0; guard < 12 && current.state.stack.length > 0; guard += 1) {
        const decision = pendingDecision(current.state);
        if (decision?.kind !== 'priority') throw new Error(`paused at ${decision?.kind ?? 'none'}`);
        current = apply(current, { type: 'passPriority', player: decision.player });
      }
      expect(current.state.players.map((player) => player.life)).toEqual(maker === 0 ? [19, 20] : [20, 19]);
    },
  );
});
