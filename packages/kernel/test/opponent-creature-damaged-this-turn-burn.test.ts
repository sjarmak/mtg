import { describe, expect, it } from 'vitest';
import { parseCard, renderOracleText, safeParseCard, validateCard, type CardInput } from '@mtg/dsl';
import {
  applyDamage,
  beginTrace,
  getObject,
  legalActions,
  onlyObject,
  reduce,
  reduceAll,
  scenario,
  eventsOfType,
  type DamageInstance,
  type GameState,
  type ObjectId,
  type PlayerId,
} from '@mtg/kernel';
import { creature, lands, MOUNTAIN } from './cards';
import { controlledBy, withContinuous } from './continuous-helpers';
import { damageOn } from './helpers';

const target = (extra: Record<string, unknown> = {}) => ({
  kind: 'targetCreatureOpponentControls',
  filter: { wasDealtDamageThisTurn: true },
  ...extra,
});

const burn = (t: unknown, extra: Record<string, unknown> = {}): CardInput =>
  ({
    kind: 'instant',
    id: 'tst-opponent-damaged-burn',
    name: 'Source',
    rarity: 'rare',
    set: { code: 'TST', collectorNumber: 1 },
    manaCost: { generic: 1, R: 1 },
    colors: ['R'],
    effects: [{ kind: 'dealDamage', amount: 2, target: t, ...extra }],
  }) as unknown as CardInput;

const other = (seat: PlayerId): PlayerId => (seat === 0 ? 1 : 0);

const hit = (sourceOid: ObjectId, recipient: ObjectId, controller: PlayerId): DamageInstance => ({
  sourceOid,
  sourceIncarnation: 0,
  controller,
  recipient: { kind: 'permanent', oid: recipient },
  amount: 1,
  deathtouch: false,
  lifelink: false,
  combat: false,
  preventable: true,
});

const find = (state: GameState, name: string): ObjectId =>
  state.battlefield.find((id) => getObject(state, id).card.name === name)!;

function board(seat: PlayerId, damaged: readonly string[]): GameState {
  const card = parseCard(burn(target()));
  const start = scenario({
    active: seat,
    battlefield: [
      ...lands(MOUNTAIN, 2).map((land) => ({ card: land, controller: seat })),
      { card: creature('Mine Hurt', 2, 5), controller: seat },
      { card: creature('Theirs Hurt', 2, 5), controller: other(seat) },
      { card: creature('Theirs Hurt Too', 2, 5), controller: other(seat) },
      { card: creature('Theirs Fresh', 2, 5), controller: other(seat) },
    ],
    hands: seat === 0 ? [[card], []] : [[], [card]],
  }).state;
  return damaged.reduce(
    (state, name) =>
      applyDamage(beginTrace(state), [hit(find(start, 'Theirs Fresh'), find(start, name), other(seat))])
        .state,
    start,
  );
}

const offered = (state: GameState): readonly ObjectId[] =>
  legalActions(state).flatMap((a) =>
    a.type === 'castSpell' && a.targets[0]?.kind === 'permanent' ? [a.targets[0].oid] : [],
  );

describe('a burn aimed at a creature an opponent controls that was dealt damage this turn', () => {
  it('validates the single slot and renders the printed sentence', () => {
    const card = parseCard(burn(target()));
    expect(validateCard(card)).toEqual([]);
    expect(renderOracleText(card)).toBe(
      'Source deals 2 damage to target creature an opponent controls that was dealt damage this turn.',
    );
  });

  it.each([
    ['a plural count', target({ count: 2 }), { division: 'divided' }],
    ['any number', target({ anyNumber: true }), {}],
    ['an orSelf rider', target({ filter: { wasDealtDamageThisTurn: true, orSelf: true } }), {}],
    ['an empty filter', target({ filter: {} }), {}],
    ['a misspelled filter key', target({ filter: { wasDealtDamageThisTurns: true } }), {}],
  ])('keeps refusing %s', (_label, t, extra) => {
    expect(safeParseCard(burn(t, extra)).ok).toBe(false);
  });

  it.each([0, 1] as const)(
    'offers only the damaged opposing creatures and burns the chosen one (seat %i)',
    (seat) => {
      const state = board(seat, ['Theirs Hurt', 'Theirs Hurt Too', 'Mine Hurt']);
      expect([...offered(state)].sort()).toEqual(
        [find(state, 'Theirs Hurt'), find(state, 'Theirs Hurt Too')].sort(),
      );
      const cast = legalActions(state).find(
        (a) =>
          a.type === 'castSpell' &&
          a.targets[0]?.kind === 'permanent' &&
          a.targets[0].oid === find(state, 'Theirs Hurt'),
      )!;
      const done = reduceAll(reduce(state, cast).state, [
        { type: 'passPriority', player: seat },
        { type: 'passPriority', player: other(seat) },
      ]);
      expect(damageOn(done.state, find(state, 'Theirs Hurt'))).toBe(3);
      expect(damageOn(done.state, find(state, 'Theirs Hurt Too'))).toBe(1);
      expect(damageOn(done.state, find(state, 'Mine Hurt'))).toBe(1);
      expect(damageOn(done.state, find(state, 'Theirs Fresh'))).toBe(0);
    },
  );

  it.each([0, 1] as const)('offers nothing when no opposing creature was damaged (seat %i)', (seat) => {
    expect(offered(board(seat, ['Mine Hurt']))).toEqual([]);
    expect(offered(board(seat, []))).toEqual([]);
  });

  it.each([0, 1] as const)(
    'fizzles when the target changes controller before resolution (seat %i)',
    (seat) => {
      const state = board(seat, ['Theirs Hurt']);
      const oid = find(state, 'Theirs Hurt');
      const cast = legalActions(state).find((a) => a.type === 'castSpell')!;
      const stolen = withContinuous(reduce(state, cast).state, [controlledBy(onlyObject(oid), seat)]);
      const done = reduceAll(stolen, [
        { type: 'passPriority', player: seat },
        { type: 'passPriority', player: other(seat) },
      ]);
      expect(damageOn(done.state, oid)).toBe(1);
      expect(eventsOfType(done.events, 'spellFizzled')).toHaveLength(1);
    },
  );

  it('property: every damaged subset on both seats is offered exactly for the opposing members', () => {
    const names = ['Mine Hurt', 'Theirs Hurt', 'Theirs Hurt Too', 'Theirs Fresh'];
    let checked = 0;
    for (const seat of [0, 1] as const)
      for (let mask = 0; mask < 16; mask += 1) {
        const damaged = names.filter((_, index) => Math.floor(mask / 2 ** index) % 2 === 1);
        const state = board(seat, damaged);
        const expected = damaged.filter((name) => name !== 'Mine Hurt').map((name) => find(state, name));
        expect([...offered(state)].sort(), `${seat} ${mask}`).toEqual([...expected].sort());
        checked += 1;
      }
    expect(checked).toBe(32);
  });
});
