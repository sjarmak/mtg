import { describe, expect, it } from 'vitest';
import { parseCard, type Card, type AbilityInput } from '@mtg/dsl';
import {
  beginTrace,
  counterCount,
  eventsOfType,
  legalActions,
  lookupObject,
  onlyObject,
  pendingDecision,
  placeCounters,
  scenario,
  seatState,
  stateFingerprint,
  validateAction,
  type Action,
  type PlayerId,
  type ReduceResult,
} from '@mtg/kernel';
import { artifact, creature, instant, MOUNTAIN, planeswalker } from './cards';
import { copies, recolor, withContinuous } from './continuous-helpers';
import { apply, oidOf } from './helpers';

const sweep: AbilityInput = {
  kind: 'activated',
  loyaltyCost: { kind: 'removeChosenX' },
  cost: { mana: {} },
  effects: [{ kind: 'exileColoredPermanentsManaValueChosenX' }],
};
const ultimate: AbilityInput = {
  kind: 'activated',
  loyaltyCost: -10,
  cost: { mana: {} },
  effects: [
    { kind: 'gainLife', amount: 7, target: { kind: 'noTarget' } },
    { kind: 'drawCards', count: 7, target: { kind: 'noTarget' } },
    { kind: 'chooseUpToSevenPermanentsFromHand' },
  ],
};
const walker = planeswalker('Spirit Witness', 12, [sweep, ultimate], { generic: 8 });
const emptySpell = instant('Private Spell', [{ kind: 'gainLife', amount: 1, target: { kind: 'noTarget' } }]);

function act(start: ReduceResult, predicate: (action: Action) => boolean): ReduceResult {
  const action = legalActions(start.state).find(predicate);
  if (action === undefined) throw new Error(`missing action at ${pendingDecision(start.state)?.kind}`);
  return apply(start, action);
}

function resolve(start: ReduceResult): ReduceResult {
  let current = start;
  for (let guard = 0; guard < 40 && current.state.stack.length > 0; guard++) {
    if (current.state.pendingRevealedHandChoice !== undefined) return current;
    current = act(current, (action) => action.type === 'passPriority');
  }
  return current;
}

function activate(start: ReduceResult, player: PlayerId, abilityIndex: number, x?: number): ReduceResult {
  return act(
    start,
    (action) =>
      action.type === 'activateAbility' &&
      action.player === player &&
      action.oid === oidOf(start.state, walker.name) &&
      action.abilityIndex === abilityIndex &&
      (x === undefined || action.x === x),
  );
}

function choose(start: ReduceResult, player: PlayerId, chosen: string | null): ReduceResult {
  return apply(start, { type: 'chooseFromRevealedHand', player, chosen });
}

function finishEntry(start: ReduceResult): ReduceResult {
  let current = start;
  while (pendingDecision(current.state)?.kind === 'entryTimestampOrder')
    current = act(current, (action) => action.type === 'chooseEntryTimestampNext');
  return current;
}

function pause(player: PlayerId, cards: readonly Card[]): ReduceResult {
  const start = scenario({
    active: player,
    battlefield: [{ card: walker, controller: player }],
    hands: player === 0 ? [cards, []] : [[], cards],
    libraries: [
      [emptySpell, emptySpell, emptySpell, emptySpell, emptySpell, emptySpell, emptySpell],
      [emptySpell, emptySpell, emptySpell, emptySpell, emptySpell, emptySpell, emptySpell],
    ],
  });
  return resolve(activate(start, player, 1));
}

describe('chosen-X colored exile and simultaneous seven-permanent placement', () => {
  it('satisfies the bounded color/mana-value boundary property for either seat and captures paid X', () => {
    let cases = 0;
    for (const player of [0, 1] as const)
      for (const x of [0, 1, 3, 7]) {
        const cards = [
          creature('Colored Below', 2, 2, { cost: { R: 1 } }),
          creature('Colored Boundary', 2, 2, { cost: { generic: x, R: 1 } }),
          artifact('Colorless Low', {}),
          MOUNTAIN,
        ];
        const start = scenario({
          active: player,
          battlefield: [
            { card: walker, controller: player },
            ...cards.map((card, index) => ({ card, controller: (index % 2) as PlayerId })),
          ],
        });
        const paid = activate(start, player, 0, x);
        const oid = oidOf(paid.state, walker.name);
        expect(counterCount(lookupObject(paid.state.objects, oid)!.counters, 'loyalty')).toBe(12 - x);
        expect(paid.state.stack.at(-1)?.x).toBe(x);
        const changed = placeCounters(beginTrace(paid.state), oid, 'loyalty', 4);
        const resolved = resolve({ state: changed.state, events: paid.events });
        expect(lookupObject(resolved.state.objects, oidOf(start.state, cards[0]!.name))?.zone).toBe(
          x >= 1 ? 'exile' : 'battlefield',
        );
        for (const card of cards.slice(1))
          expect(lookupObject(resolved.state.objects, oidOf(start.state, card.name))?.zone).toBe(
            'battlefield',
          );
        expect(lookupObject(resolved.state.objects, oid)?.zone).toBe('battlefield');
        cases++;
      }
    expect(cases).toBe(8);
  });

  it('reads live colors and copied mana value rather than printed source characteristics', () => {
    const high = creature('High Copy', 3, 3, { cost: { generic: 5, G: 1 } });
    const low = creature('Low Copy', 2, 2, { cost: { R: 1 } });
    const removedColor = creature('Color Removed', 2, 2, { cost: { R: 1 } });
    const addedColor = artifact('Color Added', { generic: 2 });
    let start = scenario({
      battlefield: [walker, high, low, removedColor, addedColor].map((card) => ({ card, controller: 0 })),
    });
    start = {
      ...start,
      state: withContinuous(start.state, [
        copies(onlyObject(oidOf(start.state, high.name)), oidOf(start.state, low.name)),
        recolor(onlyObject(oidOf(start.state, removedColor.name)), []),
        recolor(onlyObject(oidOf(start.state, addedColor.name)), ['U']),
      ]),
    };
    const resolved = resolve(activate(start, 0, 0, 2));
    for (const [name, zone] of [
      [high.name, 'exile'],
      [low.name, 'exile'],
      [addedColor.name, 'exile'],
      [removedColor.name, 'battlefield'],
    ] as const)
      expect(lookupObject(resolved.state.objects, oidOf(start.state, name))?.zone).toBe(zone);
  });

  it('keeps a transformed original at front mana value while its copy and copy-of-copy cost zero', () => {
    const front = parseCard({
      kind: 'creature',
      id: 'color-backface',
      name: 'Colored Front',
      rarity: 'rare',
      set: { code: 'TST', collectorNumber: 41 },
      manaCost: { G: 1 },
      colors: ['G'],
      power: 2,
      toughness: 2,
      abilities: [{ kind: 'activated', cost: { mana: { generic: 1 } }, transformSelf: true, effects: [] }],
      backFace: { kind: 'creature', name: 'Colored Back', colors: ['G'], power: 3, toughness: 4 },
    });
    for (const x of [0, 1]) {
      const one = creature('Back Copy One', 2, 2, { cost: { generic: 5 } });
      const two = creature('Back Copy Two', 2, 2, { cost: { generic: 6 } });
      const initial = scenario({
        battlefield: [walker, front, one, two, MOUNTAIN].map((card) => ({
          card,
          controller: 0,
          summoningSick: false,
        })),
      });
      const source = oidOf(initial.state, front.name);
      const copyOne = oidOf(initial.state, one.name);
      const copyTwo = oidOf(initial.state, two.name);
      let transformed = resolve(
        act(initial, (action) => action.type === 'activateAbility' && action.oid === source),
      );
      expect(lookupObject(transformed.state.objects, source)?.faceCard?.name).toBe('Colored Back');
      transformed = {
        ...transformed,
        state: withContinuous(transformed.state, [
          copies(onlyObject(copyOne), source, { ts: 1 }),
          copies(onlyObject(copyTwo), copyOne, { ts: 2 }),
        ]),
      };
      const result = resolve(activate(transformed, 0, 0, x));
      expect(lookupObject(result.state.objects, source)?.zone).toBe(x === 0 ? 'battlefield' : 'exile');
      expect(lookupObject(result.state.objects, copyOne)?.zone).toBe('exile');
      expect(lookupObject(result.state.objects, copyTwo)?.zone).toBe('exile');
    }
  });

  it('banks private choices without early movement, rejects duplicates/nonpermanents, and finishes at seven', () => {
    for (const player of [0, 1] as const) {
      const cards = Array.from({ length: 8 }, (_, index) => creature(`Private Permanent ${index}`, 2, 2));
      const paused = pause(player, cards);
      const hand = paused.state.players[player].hand;
      const permanentIds = hand.slice(0, 8);
      const spell = hand[8]!;
      expect(paused.state.players[player].life).toBe(27);
      expect(hand).toHaveLength(15);
      expect(pendingDecision(paused.state)).toMatchObject({
        kind: 'revealedHandChoice',
        privatePlacement: true,
      });
      const privateView = JSON.stringify(seatState(paused.state, player === 0 ? 1 : 0, 'private-proof'));
      expect(privateView).not.toContain('Private Permanent');
      expect(privateView).not.toContain('Private Spell');
      expect(
        validateAction(paused.state, { type: 'chooseFromRevealedHand', player, chosen: spell }),
      ).not.toEqual([]);
      let current = paused;
      for (let index = 0; index < 7; index++) {
        const chosen = permanentIds[index]!;
        current = choose(current, player, chosen);
        if (index < 6) {
          expect(current.state.players[player].hand).toEqual(hand);
          expect(lookupObject(current.state.objects, chosen)?.zone).toBe('hand');
          expect(
            validateAction(current.state, { type: 'chooseFromRevealedHand', player, chosen }),
          ).not.toEqual([]);
        }
      }
      expect(current.state.pendingRevealedHandChoice).toBeUndefined();
      current = finishEntry(current);
      for (const oid of permanentIds.slice(0, 7))
        expect(lookupObject(current.state.objects, oid)?.zone).toBe('battlefield');
      expect(lookupObject(current.state.objects, permanentIds[7]!)?.zone).toBe('hand');
      expect(current.events.filter((event) => event.type === 'spellCast')).toHaveLength(0);
    }
  });

  it('allows zero or one placement and replays the same public actions deterministically', () => {
    for (const player of [0, 1] as const) {
      expect(pause(player, []).state.pendingRevealedHandChoice).toBeUndefined();
      const start = pause(player, [MOUNTAIN]);
      const oid = start.state.players[player].hand[0]!;
      const declined = choose(start, player, null);
      expect(lookupObject(declined.state.objects, oid)?.zone).toBe('hand');
      const chosen = choose(start, player, oid);
      expect(lookupObject(chosen.state.objects, oid)?.zone).toBe('hand');
      const finished = choose(chosen, player, null);
      expect(lookupObject(finished.state.objects, oid)?.zone).toBe('battlefield');
      const replay = choose(choose(start, player, oid), player, null);
      expect(stateFingerprint(replay.state)).toBe(stateFingerprint(finished.state));
      expect(
        eventsOfType(finished.events, 'permanentEntered').filter((event) => event.oid === oid),
      ).toHaveLength(1);
    }
  });

  it('commits the chosen permanents as one batch so entrants see each other', () => {
    const watcher = parseCard({
      kind: 'creature',
      id: 'batch-watcher',
      name: 'Batch Watcher',
      rarity: 'rare',
      set: { code: 'TST', collectorNumber: 40 },
      manaCost: {},
      power: 2,
      toughness: 2,
      abilities: [
        {
          kind: 'triggered',
          condition: 'anotherCreatureEnters',
          effects: [{ kind: 'gainLife', amount: 1, target: { kind: 'noTarget' } }],
        },
      ],
    });
    const start = pause(0, [watcher, watcher]);
    const [first, second] = start.state.players[0].hand;
    const finished = finishEntry(choose(choose(choose(start, 0, first!), 0, second!), 0, null));
    const settled = resolve(finished);
    expect(settled.state.players[0].life).toBe(29);
  });
});
