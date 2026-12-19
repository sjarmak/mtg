import { describe, expect, it } from 'vitest';
import { mana, parseCard, type CardInput } from '@mtg/dsl';
import type { Action, GameState } from '@mtg/kernel';
import {
  availableMana,
  canPay,
  eventsOfType,
  lookupObject,
  pendingDecision,
  planPayment,
  playerOf,
  reduce,
  scenario,
} from '@mtg/kernel';
import { creature, FOREST } from './cards';
import { oidOf } from './helpers';

const bounceLand = (name: string, produces: readonly string[]) =>
  parseCard({
    kind: 'land',
    id: `tst-${name.toLowerCase().replace(/ /g, "-")}`,
    name,
    rarity: 'uncommon',
    set: { code: 'TST', collectorNumber: 1 },
    producesMana: [],
    abilities: [
      {
        kind: 'activated',
        cost: { mana: {}, tapSelf: true },
        effects: [{ kind: 'addMana', produces, amount: 1, distribution: 'fixed' }],
      },
    ],
  } as unknown as CardInput);

const SANCTUARY = bounceLand('Test Sanctuary', ['G', 'W']);
const EMPTY_POOL = { W: 0, U: 0, B: 0, R: 0, G: 0, C: 0 };

type CastAction = Extract<Action, { type: 'castSpell' }>;

function castsOffered(state: GameState): readonly CastAction[] {
  return (pendingDecision(state)?.options ?? []).filter(
    (option): option is CastAction => option.type === 'castSpell',
  );
}

describe('a land that taps for a fixed two-color bundle with no mana cost', () => {
  it('pays {G}{W} by itself: both pips arrive from one tap (CR 106.1, 605.1a)', () => {
    const spell = creature('Test Naya Two-Drop', 2, 2, { cost: { G: 1, W: 1 } });
    const start = scenario({
      battlefield: [{ card: SANCTUARY, controller: 0 }],
      hands: [[spell], []],
    }).state;

    expect(canPay(start, 0, mana({ G: 1, W: 1 }))).toBe(true);
    expect(canPay(start, 0, mana({ G: 2 }))).toBe(false);
    expect(canPay(start, 0, mana({ generic: 3 }))).toBe(false);
    expect(availableMana(start, 0)).toBe(2);

    const casts = castsOffered(start);
    expect(casts.map((option) => option.oid)).toEqual(playerOf(start, 0).hand);
    const cast = reduce(start, casts[0]!);
    expect(lookupObject(cast.state.objects, oidOf(start, 'Test Sanctuary'))?.tapped).toBe(true);
    expect(playerOf(cast.state, 0).pool).toEqual(EMPTY_POOL);
    const produced = eventsOfType(cast.events, 'manaProduced').filter(
      (event) => event.sourceOid === oidOf(start, 'Test Sanctuary'),
    );
    expect(produced.map((event) => [event.color, event.amount])).toEqual([
      ['G', 1],
      ['W', 1],
    ]);
  });

  it('pays a three-mana spell together with a Forest, and never twice from one tap', () => {
    const spell = creature('Test Green Three-Drop', 3, 3, { cost: { generic: 1, G: 1, W: 1 } });
    const start = scenario({
      battlefield: [
        { card: SANCTUARY, controller: 0 },
        { card: FOREST, controller: 0 },
      ],
      hands: [[spell], []],
    }).state;

    expect(canPay(start, 0, mana({ generic: 1, G: 1, W: 1 }))).toBe(true);
    expect(canPay(start, 0, mana({ generic: 2, G: 1, W: 1 }))).toBe(false);
    expect(planPayment(start, 0, mana({ generic: 1, G: 1, W: 1 }))?.taps).toHaveLength(2);
    expect(availableMana(start, 0)).toBe(3);
  });

  it('cannot pay a pip the bundle lacks', () => {
    const start = scenario({ battlefield: [{ card: SANCTUARY, controller: 0 }] }).state;
    expect(canPay(start, 0, mana({ U: 1 }))).toBe(false);
    expect(canPay(start, 0, mana({ G: 1, U: 1 }))).toBe(false);
  });

  it('cannot be used once tapped', () => {
    const start = scenario({
      battlefield: [{ card: SANCTUARY, controller: 0, tapped: true }],
    }).state;
    expect(canPay(start, 0, mana({ G: 1 }))).toBe(false);
    expect(availableMana(start, 0)).toBe(0);
  });
});
