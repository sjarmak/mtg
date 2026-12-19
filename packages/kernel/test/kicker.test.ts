import { describe, expect, it } from 'vitest';
import { mana, parseCard, renderOracleText, type Card, type CardInput } from '@mtg/dsl';
import type { Action, GameState } from '@mtg/kernel';
import {
  counterCount,
  legalActions,
  lookupObject,
  pendingDecision,
  playerOf,
  reduce,
  scenario,
  validateAction,
} from '@mtg/kernel';
import { lands, PLAINS, FOREST, MOUNTAIN } from './cards';

const gain = (amount: number) => ({ kind: 'gainLife', amount, target: { kind: 'noTarget' } });

function tonic(kicker: Record<string, unknown>): Card {
  return parseCard({
    kind: 'instant',
    id: 'tst-kicked-tonic',
    name: 'Kicked Tonic',
    rarity: 'common',
    set: { code: 'TST', collectorNumber: 1 },
    manaCost: mana({ W: 1 }),
    colors: ['W'],
    kicker,
    effects: [gain(2)],
    kickedEffects: [gain(3)],
  } as unknown as CardInput);
}

type Cast = Extract<Action, { type: 'castSpell' }>;

function casts(state: GameState): readonly Cast[] {
  return (pendingDecision(state)?.options ?? []).filter((o): o is Cast => o.type === 'castSpell');
}

const tappedCount = (state: GameState): number =>
  state.battlefield.filter((oid) => lookupObject(state.objects, oid)?.tapped === true).length;

const lifeAfter = (state: GameState, action: Action): number => {
  const cast = reduce(state, action);
  let current = cast.state;
  while (current.stack.length > 0) {
    const next = legalActions(current).find((a) => a.type === 'passPriority');
    if (next === undefined) break;
    current = reduce(current, next).state;
  }
  return playerOf(current, 0).life;
};

describe('kicker (CR 702.33, 601.2b, 601.2f)', () => {
  const single = tonic({ cost: mana({ W: 1, generic: 1 }) });

  it('offers only the unkicked cast when the kicker is unaffordable', () => {
    const start = scenario({
      battlefield: lands(PLAINS, 2).map((card) => ({ card, controller: 0 })),
      hands: [[single], []],
    }).state;
    expect(casts(start).map((c) => c.kicked)).toEqual([undefined]);
  });

  it('offers both casts when base cost plus kicker is affordable, and charges their sum', () => {
    const start = scenario({
      battlefield: lands(PLAINS, 3).map((card) => ({ card, controller: 0 })),
      hands: [[single], []],
    }).state;
    const offered = casts(start);
    expect(offered.map((c) => c.kicked)).toEqual([undefined, 1]);
    const kicked = reduce(start, offered[1]!);
    const tapped = tappedCount(kicked.state);
    expect(tapped).toBe(3);
    const plain = reduce(start, offered[0]!);
    expect(tappedCount(plain.state)).toBe(1);
  });

  it('adds the kicked-only effects on resolution and nothing otherwise', () => {
    const start = scenario({
      battlefield: lands(PLAINS, 3).map((card) => ({ card, controller: 0 })),
      hands: [[single], []],
    }).state;
    const [plain, kicked] = casts(start);
    const base = playerOf(start, 0).life;
    expect(lifeAfter(start, plain!)).toBe(base + 2);
    expect(lifeAfter(start, kicked!)).toBe(base + 5);
  });

  it('refuses a second payment of a single kicker and a kick on an unkickable card', () => {
    const start = scenario({
      battlefield: lands(PLAINS, 5).map((card) => ({ card, controller: 0 })),
      hands: [[single], []],
    }).state;
    const [plain] = casts(start);
    expect(validateAction(start, { ...plain!, kicked: 2 })).not.toBeNull();
    expect(validateAction(start, { ...plain!, kicked: 0 })).not.toBeNull();
  });

  it('lets multikicker be paid several times, each adding its cost', () => {
    const multi = tonic({ cost: mana({ G: 1 }), multi: true });
    const start = scenario({
      battlefield: lands(FOREST, 3).map((card) => ({ card, controller: 0 })),
      hands: [[multi], []],
    }).state;
    expect(casts(start)).toEqual([]);
    const withPlains = scenario({
      battlefield: [...lands(PLAINS, 1), ...lands(FOREST, 2)].map((card) => ({ card, controller: 0 })),
      hands: [[multi], []],
    }).state;
    expect(casts(withPlains).map((c) => c.kicked)).toEqual([undefined, 1, 2]);
  });

  it('renders the printed kicker line and kicked clause', () => {
    const text = renderOracleText(tonic({ cost: mana({ W: 1, generic: 1 }) }));
    expect(text).toContain('Kicker {1}{W}');
    expect(text).toContain('If this spell was kicked, you gain 3 life.');
  });

  describe('an "instead" rider', () => {
    const bolt = (kickedTarget: unknown, plainTarget: unknown = { kind: 'anyTarget' }): Card =>
      parseCard({
        kind: 'instant',
        id: 'tst-kicked-bolt',
        name: 'Kicked Bolt',
        rarity: 'common',
        set: { code: 'TST', collectorNumber: 2 },
        manaCost: mana({ R: 1 }),
        colors: ['R'],
        kicker: { cost: mana({ generic: 2 }) },
        effects: [{ kind: 'dealDamage', amount: 2, target: plainTarget }],
        kickedInstead: [{ kind: 'dealDamage', amount: 4, target: kickedTarget }],
      } as unknown as CardInput);
    const lifeOf = (state: GameState, action: Action): number => {
      let current = reduce(state, action).state;
      while (current.stack.length > 0) {
        const pass = legalActions(current).find((a) => a.type === 'passPriority');
        if (pass === undefined) break;
        current = reduce(current, pass).state;
      }
      return playerOf(current, 1).life;
    };
    const board = (card: Card) =>
      scenario({
        battlefield: lands(MOUNTAIN, 3).map((land) => ({ card: land, controller: 0 })),
        hands: [[card], []],
      }).state;
    const faceCasts = (state: GameState): readonly Cast[] =>
      casts(state).filter((c) => c.targets[0]?.kind === 'player' && c.targets[0].player === 1);

    it('deals 2 unkicked and 4 instead, not 6, when kicked', () => {
      const start = board(bolt({ kind: 'anyTarget' }));
      const [plain, kicked] = faceCasts(start);
      expect([plain?.kicked, kicked?.kicked]).toEqual([undefined, 1]);
      const base = playerOf(start, 1).life;
      expect(lifeOf(start, plain!)).toBe(base - 2);
      expect(lifeOf(start, kicked!)).toBe(base - 4);
    });

    it('chooses targets from the kicked effect: with no creature, only the kicked cast has a legal target', () => {
      const start = board(bolt({ kind: 'anyTarget' }, { kind: 'targetCreature' }));
      const offered = casts(start);
      expect(offered.length).toBeGreaterThan(0);
      expect(offered.every((c) => c.kicked === 1)).toBe(true);
    });

    it('renders the printed rider', () => {
      expect(renderOracleText(bolt({ kind: 'anyTarget' }))).toContain(
        'If this spell was kicked, it deals 4 damage instead.',
      );
    });
  });

  describe('kicks counted into entry counters', () => {
    const bear = (multi: boolean): Card =>
      parseCard({
        kind: 'creature',
        id: 'tst-kick-bear',
        name: 'Kick Bear',
        rarity: 'common',
        set: { code: 'TST', collectorNumber: 3 },
        manaCost: mana({ G: 1 }),
        colors: ['G'],
        power: 1,
        toughness: 1,
        kicker: { cost: mana({ G: 1 }), ...(multi ? { multi: true } : {}) },
        entryReplacement: {
          kind: 'entersWithCounters',
          counter: 'plusOnePlusOne',
          count: { kind: 'timesKicked', each: 1 },
        },
      } as unknown as CardInput);
    const power = (card: Card, offered: number): number | undefined => {
      const start = scenario({
        battlefield: lands(FOREST, 4).map((land) => ({ card: land, controller: 0 })),
        hands: [[card], []],
      }).state;
      const action = casts(start).find((c) => (c.kicked ?? 0) === offered);
      if (action === undefined) return undefined;
      let current = reduce(start, action).state;
      while (current.stack.length > 0) {
        const pass = legalActions(current).find((a) => a.type === 'passPriority');
        if (pass === undefined) break;
        current = reduce(current, pass).state;
      }
      const oid = current.battlefield[current.battlefield.length - 1]!;
      return counterCount(lookupObject(current.objects, oid)!.counters, 'plusOnePlusOne');
    };

    it('enters with no counters unkicked, one kicked once', () => {
      expect(power(bear(false), 0)).toBe(0);
      expect(power(bear(false), 1)).toBe(1);
      expect(power(bear(false), 2)).toBeUndefined();
    });

    it('multikicker adds one counter per payment', () => {
      expect(power(bear(true), 3)).toBe(3);
    });

    it('renders both printings', () => {
      expect(renderOracleText(bear(false))).toContain(
        'If Kick Bear was kicked, it enters with a +1/+1 counter on it.',
      );
      expect(renderOracleText(bear(true))).toContain('for each time it was kicked.');
    });
  });
});
