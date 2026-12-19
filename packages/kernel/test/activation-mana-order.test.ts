import { COLORS, mana, parseCard, type Card, type CardInput, type ManaCostInput } from '@mtg/dsl';
import {
  canPay,
  legalActions,
  planPayment,
  reduce,
  scenario,
  type Action,
  type GameState,
  type PlayerId,
  lookupObject,
} from '@mtg/kernel';
import { describe, expect, it } from 'vitest';
import { creature, FOREST, PLAINS, ISLAND, SWAMP, MOUNTAIN } from './cards';
import { oidOf } from './helpers';

function source(name: string, printedManaPips?: ['G', 'W']): Card {
  return parseCard({
    kind: 'artifact',
    id: `tst-${name.toLowerCase().replaceAll(' ', '-')}`,
    name,
    rarity: 'uncommon',
    set: { code: 'TST', collectorNumber: printedManaPips === undefined ? 1 : 2 },
    colors: [],
    manaCost: { generic: 2 },
    abilities: [
      {
        kind: 'activated',
        cost: {
          mana: { generic: 2, G: 1, W: 1 },
          ...(printedManaPips === undefined ? {} : { printedManaPips }),
        },
        effects: [{ kind: 'gainLife', amount: 1, target: { kind: 'noTarget' } }],
      },
    ],
  } as CardInput);
}

function activation(state: GameState, card: Card): Extract<Action, { type: 'activateAbility' }> {
  const oid = oidOf(state, card.name);
  const action = legalActions(state).find(
    (candidate): candidate is Extract<Action, { type: 'activateAbility' }> =>
      candidate.type === 'activateAbility' && candidate.oid === oid,
  );
  if (action === undefined) throw new Error(`${card.name} activation was not payable`);
  return action;
}

function paidState(card: Card): { readonly tappedLands: number; readonly stackDepth: number } {
  const start = scenario({
    battlefield: [
      { card, controller: 0 },
      { card: FOREST, controller: 0 },
      { card: FOREST, controller: 0 },
      { card: PLAINS, controller: 0 },
      { card: PLAINS, controller: 0 },
    ],
  });
  const paid = reduce(start.state, activation(start.state, card));
  return {
    tappedLands: paid.state.battlefield.filter((oid) => {
      const object = lookupObject(paid.state.objects, oid);
      return object?.card.kind === 'land' && object.tapped;
    }).length,
    stackDepth: paid.state.stack.length,
  };
}

describe('activation mana pip presentation order in the kernel', () => {
  it('charges the same structured mana with and without the printed-order override', () => {
    expect(paidState(source('Canonical Source'))).toEqual({ tappedLands: 4, stackDepth: 1 });
    expect(paidState(source('Ordered Source', ['G', 'W']))).toEqual({ tappedLands: 4, stackDepth: 1 });
  });
});

function repeatable(costs: readonly ManaCostInput[]): Card {
  return creature('Ability Bear', 1, 1, {
    abilities: costs.map((cost) => ({
      kind: 'activated',
      cost: { mana: mana(cost) },
      effects: [{ kind: 'gainLife', amount: 1, target: { kind: 'noTarget' } }],
    })),
  });
}

function activateAt(state: GameState, card: Card, abilityIndex = 0): GameState {
  const action = legalActions(state).find(
    (candidate) =>
      candidate.type === 'activateAbility' &&
      candidate.oid === oidOf(state, card.name) &&
      candidate.abilityIndex === abilityIndex,
  );
  expect(action, `${card.name} ability ${String(abilityIndex)} is payable`).toBeDefined();
  if (action === undefined) throw new Error('missing activation');
  return reduce(state, action).state;
}

function standingLands(state: GameState): string[] {
  return state.battlefield.flatMap((oid) => {
    const object = lookupObject(state.objects, oid);
    return object?.card.kind === 'land' && !object.tapped ? [object.card.name] : [];
  });
}

describe('auto-payment preserves affordable activated-ability colors', () => {
  it.each([0, 1] as const)('pays two six-mana activations from twelve basics for seat %i', (seat) => {
    const card = repeatable([{ generic: 5, G: 1 }]);
    const start = scenario({
      active: seat,
      hands: [[], []],
      battlefield: [
        { card, controller: seat, summoningSick: true },
        ...[FOREST, FOREST, ...Array.from({ length: 10 }, () => PLAINS)].map((land) => ({
          card: land,
          controller: seat,
        })),
      ],
    }).state;
    const first = activateAt(start, card);
    expect(first.stack).toHaveLength(1);
    expect(standingLands(first).sort()).toEqual(['Forest', ...Array.from({ length: 5 }, () => 'Plains')]);
    expect(lookupObject(first.objects, oidOf(first, card.name))?.tapped).toBe(false);
    const second = activateAt(first, card);
    expect(second.stack).toHaveLength(2);
    expect(standingLands(second)).toEqual([]);
    expect(Object.values(second.players[seat].pool).every((amount) => amount === 0)).toBe(true);
  });

  it('preserves both colored activations for every basic-color pair and source ordering', () => {
    const basics = { W: PLAINS, U: ISLAND, B: SWAMP, R: MOUNTAIN, G: FOREST };
    const orders = ['AABB', 'ABAB', 'ABBA', 'BAAB', 'BABA', 'BBAA'];
    for (const a of COLORS) {
      for (const b of COLORS.filter((color) => color !== a)) {
        const card = repeatable([
          { generic: 1, [a]: 1 },
          { generic: 1, [b]: 1 },
        ]);
        for (const seat of [0, 1] as const) {
          for (const order of orders) {
            const start = scenario({
              active: seat,
              hands: [[], []],
              battlefield: [
                { card, controller: seat, summoningSick: true },
                ...[...order].map((color) => ({
                  card: basics[color === 'A' ? a : b],
                  controller: seat,
                })),
              ],
            }).state;
            const first = activateAt(start, card);
            expect(standingLands(first).sort(), `${a}/${b}/${String(seat)}/${order}`).toEqual(
              [basics[a].name, basics[b].name].sort(),
            );
            const alternatives = legalActions(first).filter((action) => action.type === 'activateAbility');
            expect(alternatives).toHaveLength(2);
            const second = activateAt(first, card);
            expect(standingLands(second)).toEqual([]);
            expect(second.stack).toHaveLength(2);
          }
        }
      }
    }
  });

  it.each([0, 1] as const)(
    'preserves a second six-mana activation in all 66 source orders for seat %i',
    (seat) => {
      const card = repeatable([{ generic: 5, G: 1 }]);
      for (let firstGreen = 0; firstGreen < 11; firstGreen += 1) {
        for (let secondGreen = firstGreen + 1; secondGreen < 12; secondGreen += 1) {
          const start = scenario({
            active: seat,
            battlefield: [
              { card, controller: seat, summoningSick: true },
              ...Array.from({ length: 12 }, (_, index) => ({
                card: index === firstGreen || index === secondGreen ? FOREST : PLAINS,
                controller: seat,
              })),
            ],
          }).state;
          const first = activateAt(start, card);
          expect(standingLands(first).sort()).toEqual([
            'Forest',
            ...Array.from({ length: 5 }, () => 'Plains'),
          ]);
          const second = activateAt(first, card);
          expect(second.stack).toHaveLength(2);
          expect(standingLands(second)).toEqual([]);
        }
      }
    },
  );

  it.each([0, 1] as const)('retains explicitly floated mana choices for seat %i', (seat) => {
    const card = repeatable([{ generic: 5, G: 1 }]);
    let state = scenario({
      active: seat,
      battlefield: [
        { card, controller: seat, summoningSick: true },
        ...[FOREST, FOREST, ...Array.from({ length: 10 }, () => PLAINS)].map((land) => ({
          card: land,
          controller: seat,
        })),
      ],
    }).state;
    for (const oid of state.battlefield.slice(1)) {
      const action = legalActions(state).find(
        (candidate) => candidate.type === 'activateManaAbility' && candidate.oid === oid,
      );
      if (action === undefined) throw new Error('missing public mana activation');
      state = reduce(state, action).state;
    }
    const first = activateAt(state, card);
    expect(first.players[seat].pool).toEqual({ W: 5, U: 0, B: 0, R: 0, G: 1, C: 0 });
    const second = activateAt(first, card);
    expect(second.players[seat].pool).toEqual({ W: 0, U: 0, B: 0, R: 0, G: 0, C: 0 });
    expect(second.stack).toHaveLength(2);
  });
});

describe('activation reservations are preferences, not available-action claims', () => {
  it.each([
    { label: 'affordable own cost', cost: { G: 1 }, controller: 0, reserved: true },
    { label: 'opponent permanent', cost: { G: 1 }, controller: 1, reserved: false },
    { label: 'unaffordable colored cost', cost: { G: 2 }, controller: 0, reserved: false },
    { label: 'unaffordable total cost', cost: { generic: 4, G: 1 }, controller: 0, reserved: false },
  ] as const)('reserves only payer-affordable costs: $label', ({ cost, controller, reserved }) => {
    const card = repeatable([cost]);
    const state = scenario({
      battlefield: [
        { card: FOREST, controller: 0 },
        ...Array.from({ length: 3 }, () => ({ card: PLAINS, controller: 0 as PlayerId })),
        { card, controller },
      ],
    }).state;
    const plan = planPayment(state, 0, mana({ generic: 3 }));
    expect(plan?.taps).toHaveLength(3);
    expect(plan?.taps.includes(oidOf(state, 'Forest'))).toBe(!reserved);
    expect(canPay(state, 0, mana({ generic: 3 }))).toBe(true);
    expect(canPay(state, 0, mana({ generic: 5 }))).toBe(false);
    expect(planPayment(state, 0, mana({ generic: 5 }))).toBeNull();
  });

  it.each(['tapped', 'summoning sick', 'sorcery timing', 'missing discard'] as const)(
    'conservatively preserves an affordable color even when blocked by %s',
    (blocker) => {
      const card = creature('Unavailable Grove Helper', 1, 1, {
        abilities: [
          {
            kind: 'activated',
            cost: {
              mana: { G: 1 },
              ...(blocker === 'missing discard' ? { discard: 1 } : {}),
              ...(blocker === 'tapped' || blocker === 'summoning sick' ? { tapSelf: true } : {}),
            },
            ...(blocker === 'sorcery timing' ? { activateOnlyAsSorcery: true } : {}),
            effects: [{ kind: 'gainLife', amount: 1, target: { kind: 'noTarget' } }],
          },
        ],
      });
      const state = scenario({
        step: blocker === 'sorcery timing' ? 'beginCombat' : 'precombatMain',
        hands: [[], []],
        battlefield: [
          { card: FOREST, controller: 0 },
          ...Array.from({ length: 3 }, () => ({ card: PLAINS, controller: 0 as PlayerId })),
          { card, controller: 0, tapped: blocker === 'tapped', summoningSick: blocker === 'summoning sick' },
        ],
      }).state;
      expect(legalActions(state).some((action) => action.type === 'activateAbility')).toBe(false);
      expect(planPayment(state, 0, mana({ generic: 3 }))?.taps).toEqual(state.battlefield.slice(1, 4));
      expect(canPay(state, 0, mana({ generic: 3 }))).toBe(true);
      expect(planPayment(state, 0, mana({ generic: 4 }))?.taps).toHaveLength(4);
    },
  );

  it('keeps hand and activation colors together, with stable ordering among spare Plains', () => {
    const card = repeatable([{ G: 1 }]);
    const white = creature('White Two', 1, 1, { cost: { W: 2 } });
    for (const seed of ['stable/a', 'stable/b', 'stable/c']) {
      const state = scenario({
        seed,
        hands: [[white], []],
        battlefield: [
          { card: FOREST, controller: 0 },
          ...Array.from({ length: 4 }, () => ({ card: PLAINS, controller: 0 as PlayerId })),
          { card, controller: 0 },
        ],
      }).state;
      expect(planPayment(state, 0, mana({ generic: 2 }))?.taps).toEqual(state.battlefield.slice(1, 3));
      expect(planPayment(state, 0, mana({ generic: 5 }))?.taps).toHaveLength(5);
    }
  });
});
