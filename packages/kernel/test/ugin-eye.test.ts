import { describe, expect, it } from 'vitest';
import { parseCard, type AbilityInput, type Effect } from '@mtg/dsl';
import {
  counterCount,
  beginTrace,
  legalActions,
  lookupObject,
  moveObject,
  pendingDecision,
  scenario,
  validateAction,
  type Action,
  type PlayerId,
  type ReduceResult,
} from '@mtg/kernel';
import { artifact, creature, instant, planeswalker, sorcery, FOREST } from './cards';
import { apply, handOidOf, oidOf } from './helpers';

const EXILE: Effect = {
  kind: 'exileTarget',
  target: { kind: 'targetPermanent', count: 1, filter: { colors: ['W', 'U', 'B', 'R', 'G'] } },
};
const SEARCH: Effect = {
  kind: 'searchLibrary',
  filter: { excludeCardTypes: ['land'], colorless: true },
  destination: 'exile',
  anyNumber: true,
  castFoundWithoutManaUntilEndOfTurn: true,
};
const ABILITIES: AbilityInput[] = [
  { kind: 'triggered', condition: 'youCastThisSpell', effects: [EXILE] },
  { kind: 'triggered', condition: 'youCastSpell', spellIsColorless: true, effects: [EXILE] },
  {
    kind: 'activated',
    loyaltyCost: 2,
    cost: { mana: {} },
    effects: [
      { kind: 'gainLife', amount: 3, target: { kind: 'noTarget' } },
      { kind: 'drawCards', count: 1, target: { kind: 'noTarget' } },
    ],
  },
  {
    kind: 'activated',
    loyaltyCost: 0,
    cost: { mana: {} },
    effects: [{ kind: 'addMana', produces: ['C'], amount: 3 }],
  },
  { kind: 'activated', loyaltyCost: -11, cost: { mana: {} }, effects: [SEARCH] },
];
const WALKER = planeswalker('Eye Testbound', 7, ABILITIES, {});

function action(start: ReduceResult, type: Action['type'], predicate: (a: Action) => boolean = () => true) {
  const chosen = legalActions(start.state).find((a) => a.type === type && predicate(a));
  if (chosen === undefined)
    throw new Error(`missing ${type}: ${JSON.stringify(pendingDecision(start.state))}`);
  expect(validateAction(start.state, chosen)).toBeNull();
  return apply(start, chosen);
}

function resolve(start: ReduceResult): ReduceResult {
  let current = start;
  for (let i = 0; i < 20 && current.state.stack.length > 0; i++) {
    current = action(current, 'passPriority');
  }
  return current;
}

function search(population: number, player: PlayerId = 0) {
  const library = [
    FOREST,
    creature('Colored Decoy', 1, 1, { cost: { G: 1 } }),
    ...Array.from({ length: population }, (_, i) => artifact(`Found ${i}`, { generic: 9 })),
  ];
  const start = scenario({
    active: player,
    battlefield: [{ card: WALKER, controller: player, loyalty: 11 }],
    libraries: player === 0 ? [library, [FOREST]] : [[FOREST], library],
  });
  const paid = action(start, 'activateAbility', (a) => a.type === 'activateAbility' && a.abilityIndex === 4);
  expect(lookupObject(paid.state.objects, oidOf(start.state, WALKER.name))?.zone).toBe('graveyard');
  const asked = resolve(paid);
  expect(pendingDecision(asked.state)?.kind).toBe('searchLibrary');
  return asked;
}

describe('cast triggers and the lasting any-number exile permission', () => {
  it.each([0, 1] as const)(
    'pays loyalty before resolving and does not turn the zero ability into a mana ability (seat %s)',
    (player) => {
      for (const index of [2, 3]) {
        const start = scenario({ active: player, battlefield: [{ card: WALKER, controller: player }] });
        const oid = oidOf(start.state, WALKER.name);
        const paid = action(
          start,
          'activateAbility',
          (a) => a.type === 'activateAbility' && a.abilityIndex === index,
        );
        expect(paid.state.stack).toHaveLength(1);
        expect(counterCount(lookupObject(paid.state.objects, oid)!.counters, 'loyalty')).toBe(
          index === 2 ? 9 : 7,
        );
        expect(legalActions(paid.state).some((a) => a.type === 'activateAbility')).toBe(false);
        const done = resolve(paid);
        if (index === 2) {
          expect(done.state.players[player].life).toBe(23);
          expect(done.state.players[player].hand.length).toBe(start.state.players[player].hand.length + 1);
        } else expect(done.state.players[player].pool.C).toBe(3);
      }
    },
  );

  it.each([0, 1] as const)(
    'allows each sequential subset, including none, without a fixed-count cap (seat %s)',
    (player) => {
      for (const population of [0, 1, 4, 5, 16, 24]) {
        const asked = search(population, player);
        const candidates = asked.state.pendingSearch!.cards;
        expect(candidates).toHaveLength(population);
        const masks = population <= 5 ? Array.from({ length: 2 ** population }, (_, i) => i) : [0, -1];
        for (const mask of masks) {
          let current = asked;
          const selected = candidates.filter((_, index) => mask === -1 || (mask & (1 << index)) !== 0);
          for (const oid of selected) current = apply(current, { type: 'searchLibrary', player, found: oid });
          if (current.state.pendingSearch !== undefined)
            current = apply(current, { type: 'searchLibrary', player, found: null });
          expect(current.state.pendingSearch).toBeUndefined();
          expect(current.state.exile).toEqual(selected);
          for (const oid of selected) {
            expect(lookupObject(current.state.objects, oid)?.exileCastPermission?.player).toBe(player);
            const cast = legalActions(current.state).find((a) => a.type === 'castSpell' && a.oid === oid);
            expect(cast).toMatchObject({ castingCost: 'withoutMana' });
          }
        }
      }
    },
  );

  it('keeps the remaining cards castable after one cast, expires at cleanup and never grants the other seat permission', () => {
    let current = search(2);
    const cards = current.state.pendingSearch!.cards;
    for (const oid of cards) current = apply(current, { type: 'searchLibrary', player: 0, found: oid });
    const first = cards[0]!;
    const second = cards[1]!;
    const free: Action = {
      type: 'castSpell',
      player: 0,
      oid: first,
      targets: [],
      castingCost: 'withoutMana',
    };
    expect(validateAction(current.state, { ...free, player: 1 })).not.toBeNull();
    expect(validateAction(current.state, { ...free, castingCost: 'mana' })).not.toBeNull();
    current = apply(current, free);
    expect(lookupObject(current.state.objects, first)?.exileCastPermission).toBeUndefined();
    expect(validateAction(current.state, { ...free, oid: second })).not.toBeNull();
    current = resolve(current);
    expect(validateAction(current.state, { ...free, oid: second })).toBeNull();
    const away = moveObject(beginTrace(current.state), second, 'graveyard');
    const returned = moveObject(away, second, 'exile');
    expect(lookupObject(returned.state.objects, second)?.exileCastPermission).toBeUndefined();
    expect(validateAction(returned.state, { ...free, oid: second })).not.toBeNull();
    expect(
      validateAction(
        { ...current.state, turn: { ...current.state.turn, step: 'cleanup' } },
        { ...free, oid: second },
      ),
    ).not.toBeNull();
    expect(
      validateAction(
        { ...current.state, turn: { ...current.state.turn, number: current.state.turn.number + 1 } },
        { ...free, oid: second },
      ),
    ).not.toBeNull();
  });

  it('fires the self-cast trigger while the source is still a spell, and the battlefield trigger only for its controller colorless casts', () => {
    const start = scenario({
      hands: [[WALKER], []],
      battlefield: [{ card: creature('Colored Mark', 1, 1, { cost: { G: 1 } }), controller: 1 }],
    });
    const cast = apply(start, {
      type: 'castSpell',
      player: 0,
      oid: handOidOf(start.state, 0, WALKER.name),
      targets: [],
    });
    expect(cast.state.stack).toHaveLength(2);
    expect(pendingDecision(cast.state)?.kind).toBe('triggerTargets');
    const targeted = action(cast, 'chooseTriggerTargets');
    expect(targeted.state.stack).toHaveLength(2);
    for (const colorless of [true, false]) {
      const spell = instant(
        'Cast Probe',
        [{ kind: 'gainLife', amount: 1, target: { kind: 'noTarget' } }],
        colorless ? {} : { G: 1 },
      );
      const board = scenario({
        battlefield: [
          { card: WALKER, controller: 0 },
          { card: FOREST, controller: 0 },
        ],
        hands: [[spell], []],
      });
      const result = apply(board, {
        type: 'castSpell',
        player: 0,
        oid: handOidOf(board.state, 0, spell.name),
        targets: [null],
      });
      expect(result.state.stack.length).toBe(colorless ? 2 : 1);
    }
  });

  it.each([0, 1] as const)(
    'exiles a chosen colored permanent even if the source spell is countered (seat %s)',
    (player) => {
      const counter = instant('Counter Probe', [{ kind: 'counterSpell' }], {});
      const mark = creature('Colored Target', 1, 1, { cost: { G: 1 } });
      const start = scenario({
        active: player,
        hands: player === 0 ? [[WALKER], [counter]] : [[counter], [WALKER]],
        battlefield: [{ card: mark, controller: player }],
      });
      const source = handOidOf(start.state, player, WALKER.name);
      const target = oidOf(start.state, mark.name);
      let current = apply(start, { type: 'castSpell', player, oid: source, targets: [] });
      const trigger = current.state.stack.at(-1)!;
      current = apply(current, {
        type: 'chooseTriggerTargets',
        player,
        oid: trigger.oid,
        targets: [null],
        multiTargets: { 0: [{ kind: 'permanent', oid: target }] },
      });
      current = action(current, 'passPriority');
      current = apply(current, {
        type: 'castSpell',
        player: player === 0 ? 1 : 0,
        oid: handOidOf(current.state, player === 0 ? 1 : 0, counter.name),
        targets: [{ kind: 'spell', oid: source }],
      });
      current = resolve(current);
      expect(lookupObject(current.state.objects, source)?.zone).toBe('graveyard');
      expect(lookupObject(current.state.objects, target)?.zone).toBe('exile');
    },
  );

  it('requires additional payments and X zero on searched spells', () => {
    const payment = creature('Discard Payment', 1, 1);
    const spell = parseCard({
      ...sorcery('Additional Probe', [{ kind: 'gainLife', amount: 1, target: { kind: 'noTarget' } }], {
        generic: 8,
      }),
      additionalCost: { discard: 1 },
    });
    const xSpell = sorcery('X Probe', [{ kind: 'gainLife', amount: 2, target: { kind: 'noTarget' } }], {
      hasX: true,
    });
    for (const pay of [false, true]) {
      let current = scenario({
        battlefield: [{ card: WALKER, controller: 0, loyalty: 11 }],
        hands: [pay ? [payment] : [], []],
        libraries: [[spell, xSpell], [FOREST]],
      });
      current = resolve(
        action(current, 'activateAbility', (a) => a.type === 'activateAbility' && a.abilityIndex === 4),
      );
      for (const oid of [...current.state.pendingSearch!.cards])
        current = apply(current, { type: 'searchLibrary', player: 0, found: oid });
      const named = (name: string) =>
        current.state.exile.find((oid) => lookupObject(current.state.objects, oid)?.card.name === name)!;
      const options = legalActions(current.state).filter((a) => a.type === 'castSpell');
      expect(options.some((a) => a.type === 'castSpell' && a.oid === named(spell.name))).toBe(pay);
      const xs = options.filter((a) => a.type === 'castSpell' && a.oid === named(xSpell.name));
      expect(xs).toHaveLength(1);
      expect(xs[0]).toMatchObject({ x: 0, castingCost: 'withoutMana' });
      expect(
        validateAction(current.state, {
          type: 'castSpell',
          player: 0,
          oid: named(xSpell.name),
          targets: [null],
          x: 1,
          castingCost: 'withoutMana',
        }),
      ).not.toBeNull();
      for (const chosen of options) expect(validateAction(current.state, chosen)).toBeNull();
      if (pay) {
        const paymentOid = handOidOf(current.state, 0, payment.name);
        current = action(current, 'castSpell', (a) => a.type === 'castSpell' && a.oid === named(spell.name));
        expect(current.state.players[0].graveyard).toContain(paymentOid);
      }
    }
  });
});
