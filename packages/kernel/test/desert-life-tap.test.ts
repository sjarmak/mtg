import { describe, expect, it } from 'vitest';
import { BASIC_LANDS, parseCard, safeParseCard, type CardInput } from '@mtg/dsl';
import {
  getObject,
  legalActions,
  pendingDecision,
  reduce,
  scenario,
  validateAction,
  type PlayerId,
} from '@mtg/kernel';

const COLORS = ['W', 'U', 'B', 'R', 'G'] as const;

const desert = (color: string, overrides: Record<string, unknown> = {}): CardInput =>
  ({
    kind: 'land',
    id: 'tst-desert-life-tap',
    name: 'Source',
    rarity: 'rare',
    set: { code: 'TST', collectorNumber: 1 },
    producesMana: ['C'],
    abilities: [
      {
        kind: 'activated',
        cost: { mana: {}, tapSelf: true, payLife: 1 },
        effects: [{ kind: 'addMana', produces: [color], amount: 1 }],
        ...overrides,
      },
    ],
  }) as unknown as CardInput;

const withCost = (cost: Record<string, unknown>) =>
  desert('U', { cost: { mana: {}, tapSelf: true, payLife: 1, ...cost } });
const withEffect = (effect: Record<string, unknown>) =>
  desert('U', { effects: [{ kind: 'addMana', produces: ['U'], amount: 1, ...effect }] });

describe('a land that taps for colorless beside a pay-one-life colored tap', () => {
  it.each(COLORS)('validates the %s tap', (color) => {
    expect(safeParseCard(desert(color)).ok).toBe(true);
  });

  it.each([
    ['two life', withCost({ payLife: 2 })],
    ['no life', withCost({ payLife: undefined })],
    ['no tap', withCost({ tapSelf: false })],
    ['a paid mana', withCost({ mana: { generic: 1 } })],
    ['a self sacrifice', withCost({ sacrificeSelf: true })],
    ['a discard', withCost({ discard: 1 })],
    ['a second color', withEffect({ produces: ['U', 'B'] })],
    ['colorless output', withEffect({ produces: ['C'] })],
    ['two mana', withEffect({ amount: 2 })],
    ['a fixed bundle', withEffect({ produces: ['U', 'B'], distribution: 'fixed' })],
  ])('refuses %s', (_label, input) => {
    expect(safeParseCard(input).ok).toBe(false);
  });

  it('refuses a land whose intrinsic mana is not colorless alone', () => {
    expect(safeParseCard({ ...desert('U'), producesMana: ['W'] }).ok).toBe(false);
    expect(safeParseCard({ ...desert('U'), producesMana: ['C', 'W'] }).ok).toBe(false);
  });

  it('refuses a second printed mana ability beside it', () => {
    const base = desert('U') as unknown as { abilities: unknown[] };
    expect(safeParseCard({ ...base, abilities: [...base.abilities, ...base.abilities] }).ok).toBe(false);
  });

  it('refuses the same ability on a nonland permanent', () => {
    const base = desert('U') as unknown as { abilities: unknown[] };
    expect(
      safeParseCard({
        kind: 'artifact',
        id: 'tst-desert-artifact',
        name: 'Source',
        rarity: 'rare',
        set: { code: 'TST', collectorNumber: 2 },
        manaCost: { generic: 1 },
        colors: [],
        abilities: base.abilities,
      }).ok,
    ).toBe(false);
  });

  const card = parseCard(desert('U'));
  const board = (seat: PlayerId, life: number, tapped = false) => {
    const life2: [number, number] = seat === 0 ? [life, 20] : [20, life];
    const state = scenario({
      active: seat,
      life: life2,
      battlefield: [
        { card, controller: seat, tapped },
        { card: BASIC_LANDS[0]!, controller: (1 - seat) as PlayerId },
      ],
    }).state;
    return { state, oid: state.battlefield.find((id) => getObject(state, id).card.id === card.id)! };
  };

  it.each([0, 1] as const)(
    'offers the free colorless tap and the paid colored tap apart (seat %i)',
    (seat) => {
      const { state, oid } = board(seat, 5);
      const moves = legalActions(state).filter((a) => a.type === 'activateManaAbility' && a.oid === oid);
      const summary = moves.map((a) => (a.type === 'activateManaAbility' ? [a.color, a.abilityIndex] : []));
      expect(summary).toEqual(
        expect.arrayContaining([
          ['C', undefined],
          ['U', 0],
        ]),
      );
      expect(moves).toHaveLength(2);
    },
  );

  it.each([0, 1] as const)(
    'the free tap costs no life and the paid tap costs exactly one (seat %i)',
    (seat) => {
      const { state, oid } = board(seat, 5);
      const free = reduce(state, { type: 'activateManaAbility', player: seat, oid, color: 'C' }).state;
      expect(free.players[seat].life).toBe(5);
      expect(free.players[seat].pool.C).toBe(1);
      expect(free.players[seat].pool.U).toBe(0);
      const paid = reduce(state, {
        type: 'activateManaAbility',
        player: seat,
        oid,
        color: 'U',
        abilityIndex: 0,
      }).state;
      expect(paid.players[seat].life).toBe(4);
      expect(paid.players[seat].pool.U).toBe(1);
      expect(paid.players[seat].pool.C).toBe(0);
      expect(getObject(paid, oid).tapped).toBe(true);
      expect(paid.players[seat === 0 ? 1 : 0].life).toBe(20);
      expect(paid.stack).toHaveLength(0);
      expect(pendingDecision(paid)?.kind).toBe('priority');
    },
  );

  it.each([0, 1] as const)(
    'pays the last life point, and refuses at zero life without changing state (seat %i)',
    (seat) => {
      const last = board(seat, 1);
      const action = {
        type: 'activateManaAbility',
        player: seat,
        oid: last.oid,
        color: 'U',
        abilityIndex: 0,
      } as const;
      expect(validateAction(last.state, action)).toBeNull();
      expect(reduce(last.state, action).state.players[seat].life).toBe(0);

      const empty = board(seat, 0);
      const refused = { ...action, oid: empty.oid } as const;
      expect(validateAction(empty.state, refused)).not.toBeNull();
      const before = JSON.stringify(empty.state);
      expect(() => reduce(empty.state, refused)).toThrow();
      expect(JSON.stringify(empty.state)).toBe(before);
      expect(
        legalActions(empty.state).some(
          (a) => a.type === 'activateManaAbility' && a.oid === empty.oid && a.abilityIndex === 0,
        ),
      ).toBe(false);
    },
  );

  it.each([0, 1] as const)('a tapped desert offers neither tap (seat %i)', (seat) => {
    const { state, oid } = board(seat, 5, true);
    expect(legalActions(state).some((a) => a.type === 'activateManaAbility' && a.oid === oid)).toBe(false);
  });

  it('property: every life total 1..6 and color pays exactly one life and makes exactly its color', () => {
    let checked = 0;
    for (const seat of [0, 1] as const)
      for (const color of COLORS)
        for (let life = 1; life <= 6; life += 1) {
          const land = parseCard(desert(color));
          const state = scenario({
            active: seat,
            life: seat === 0 ? [life, 20] : [20, life],
            battlefield: [{ card: land, controller: seat }],
          }).state;
          const oid = state.battlefield[0]!;
          const next = reduce(state, {
            type: 'activateManaAbility',
            player: seat,
            oid,
            color,
            abilityIndex: 0,
          }).state;
          expect(next.players[seat].life, `${seat} ${color} ${life}`).toBe(life - 1);
          expect(next.players[seat].pool[color]).toBe(1);
          checked += 1;
        }
    expect(checked).toBe(60);
  });
});
