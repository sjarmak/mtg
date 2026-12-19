import { describe, expect, it } from 'vitest';
import { parseCard, renderOracleText, validateCard, type CardInput } from '@mtg/dsl';
import {
  beginTrace,
  legalActions,
  moveObject,
  reduce,
  reduceAll,
  scenario,
  type GameState,
  type PlayerId,
} from '@mtg/kernel';
import { artifact, creature, SWAMP } from './cards';
import { oidOf } from './helpers';

const revolt = { kind: 'controllerPermanentLeftThisTurn' };

const cullingThrust = (overrides: Record<string, unknown> = {}): CardInput =>
  ({
    kind: 'sorcery',
    id: 'tst-culling-thrust',
    name: 'Culling Thrust',
    rarity: 'uncommon',
    set: { code: 'TST', collectorNumber: 1 },
    manaCost: { B: 1 },
    colors: ['B'],
    effects: [
      {
        kind: 'destroyPermanent',
        target: { kind: 'targetCreature' },
        ifManaValueAtMost: 2,
        insteadIf: { condition: revolt, abilityWord: 'Revolt', ifManaValueAtMost: 4 },
        ...overrides,
      },
    ],
  }) as unknown as CardInput;

type Departure = 'none' | 'graveyard' | 'exile' | 'hand' | 'token' | 'opponent';

function survives(manaValue: number, departure: Departure): boolean {
  const base = scenario({
    active: 0,
    battlefield: [
      { card: SWAMP, controller: 0 },
      { card: creature('Quarry', 2, 2, { cost: { generic: manaValue } }), controller: 1 },
      { card: artifact('Mine Trinket'), controller: 0 },
      { card: artifact('Their Trinket'), controller: 1 },
      { card: artifact('Mine Token'), controller: 0, token: true },
    ],
    hands: [[parseCard(cullingThrust())], []],
  }).state;
  const leaving = {
    none: null,
    graveyard: 'Mine Trinket',
    exile: 'Mine Trinket',
    hand: 'Mine Trinket',
    token: 'Mine Token',
    opponent: 'Their Trinket',
  }[departure];
  const destination = departure === 'exile' ? 'exile' : departure === 'hand' ? 'hand' : 'graveyard';
  const state: GameState =
    leaving === null ? base : moveObject(beginTrace(base), oidOf(base, leaving), destination).state;
  const quarry = oidOf(state, 'Quarry');
  const cast = legalActions(state).find(
    (a) => a.type === 'castSpell' && a.targets[0]?.kind === 'permanent' && a.targets[0].oid === quarry,
  )!;
  const done = reduceAll(reduce(state, cast).state, [
    { type: 'passPriority', player: 0 as PlayerId },
    { type: 'passPriority', player: 1 as PlayerId },
  ]).state;
  return done.battlefield.includes(quarry);
}

describe('"Destroy target creature if it has mana value 2 or less. Revolt — … 4 or less instead" (CR 608.2c, 608.2b)', () => {
  it('renders both lines as Oracle prints them', () => {
    expect(renderOracleText(parseCard(cullingThrust()))).toBe(
      'Destroy target creature if it has mana value 2 or less.\nRevolt — Destroy that creature if it has mana value 4 or less instead if a permanent left the battlefield under your control this turn.',
    );
  });

  it.each([
    [0, false],
    [2, false],
    [3, true],
    [4, true],
  ])('without revolt, a mana value %i creature is destroyed: %s survives', (value, survived) => {
    expect(survives(value, 'none')).toBe(survived);
  });

  it.each([
    [2, false],
    [3, false],
    [4, false],
    [5, true],
  ])(
    'after a permanent of yours goes to the graveyard, a mana value %i creature survives: %s',
    (value, survived) => {
      expect(survives(value, 'graveyard')).toBe(survived);
    },
  );

  it.each(['exile', 'hand', 'token'] as const)('a permanent of yours leaving to %s counts', (departure) => {
    expect(survives(4, departure)).toBe(false);
    expect(survives(5, departure)).toBe(true);
  });

  it('does not count a permanent the opponent controlled', () => {
    expect(survives(4, 'opponent')).toBe(true);
    expect(survives(2, 'opponent')).toBe(false);
  });

  it('refuses an instead-cap with no base cap, and a cap on a sweep', () => {
    const { ifManaValueAtMost: _cap, ...noBase } = (
      cullingThrust().effects as unknown as Record<string, unknown>[]
    )[0]!;
    expect(
      validateCard({ ...cullingThrust(), effects: [noBase] }).map((violation) => violation.code),
    ).toContain('ILLEGAL_TARGET_FILTER');
    expect(
      validateCard(
        cullingThrust({ scope: 'permanentsOpponentsControl', scopeFilter: { cardTypes: ['creature'] } }),
      ).map((violation) => violation.code),
    ).toContain('ILLEGAL_TARGET_FILTER');
  });
});
