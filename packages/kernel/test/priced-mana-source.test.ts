/**
 * A mana source that costs mana beside the tap pays through the planner (#135).
 *
 * A filter (`{1}, {T}: Add {G}{G}`) is paid by hand without a thought: tap the
 * Forest, spend its `{G}` on the filter, cast the two-drop. The planner used to
 * refuse any mana ability whose cost was more than the tap, so that spell was
 * uncastable to every bot and never enumerated. The planner now plans the
 * filter's own cost inside the payment it funds, one level deep.
 *
 * A Signet (`{1}, {T}: Add {W}{U}`) is the same recursion with a fixed bundle,
 * which adds both pips rather than a choice of one.
 *
 * Each case is chosen so a plausible wrong planner fails it: one that ignores
 * the filter's cost pays a three-mana spell off a Forest and a filter; one that
 * lets the filter fund itself pays `{G}` off the filter alone; one that funds
 * the filter with whatever land comes first strands the green the spell needs;
 * and one that reaches for the filter when lands alone pay changes taps that
 * existing games already make.
 */
import { describe, expect, it } from 'vitest';
import type { AbilityInput } from '@mtg/dsl';
import { mana } from '@mtg/dsl';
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
import { artifact, creature, FOREST, PLAINS, SWAMP } from './cards';
import { oidOf } from './helpers';

/** `{1}, {T}: Add {G}{G}.` */
const FILTER_ABILITY: AbilityInput = {
  kind: 'activated',
  cost: { mana: { generic: 1 }, tapSelf: true },
  effects: [{ kind: 'addMana', produces: ['G'], amount: 2 }],
};

/** `{1}, {T}: Add {W}{U}.` A fixed bundle: both pips, no choice. */
const SIGNET_ABILITY: AbilityInput = {
  kind: 'activated',
  cost: { mana: { generic: 1 }, tapSelf: true },
  effects: [{ kind: 'addMana', produces: ['W', 'U'], amount: 1, distribution: 'fixed' }],
};

const filter = (): ReturnType<typeof artifact> =>
  artifact('Verdant Filter', { generic: 2 }, [FILTER_ABILITY]);
const TWO_DROP = creature('Test Green Two-Drop', 2, 2, { cost: { G: 2 } });
const THREE_DROP = creature('Test Green Three-Drop', 3, 3, { cost: { G: 3 } });

type CastAction = Extract<Action, { type: 'castSpell' }>;

function castsOffered(state: GameState): readonly CastAction[] {
  return (pendingDecision(state)?.options ?? []).filter(
    (option): option is CastAction => option.type === 'castSpell',
  );
}

describe('a mana source whose cost is more than the tap (#135)', () => {
  it('pays {G}{G} off a Forest and a {1}, {T}: Add {G}{G} filter, and the cast is offered', () => {
    const start = scenario({
      battlefield: [
        { card: filter(), controller: 0 },
        { card: FOREST, controller: 0 },
      ],
      hands: [[TWO_DROP], []],
    }).state;
    const [twoDrop] = playerOf(start, 0).hand;

    expect(canPay(start, 0, mana({ G: 2 }))).toBe(true);
    const casts = castsOffered(start);
    expect(casts.map((option) => option.oid)).toEqual([twoDrop]);

    const cast = reduce(start, casts[0]!);
    expect(cast.state.stack.map((entry) => entry.oid)).toContain(twoDrop);
    expect(lookupObject(cast.state.objects, oidOf(start, 'Verdant Filter'))?.tapped).toBe(true);
    expect(lookupObject(cast.state.objects, oidOf(start, 'Forest'))?.tapped).toBe(true);
    // The Forest's {G} went into the filter and both of the filter's {G} into
    // the spell, so nothing floats and both payments are in the log.
    expect(playerOf(cast.state, 0).pool).toEqual({ W: 0, U: 0, B: 0, R: 0, G: 0, C: 0 });
    expect(eventsOfType(cast.events, 'manaPaid').map((event) => event.cost.generic)).toEqual([1, 0]);
  });

  it("charges the filter's cost: a Forest and a filter make two mana, not three", () => {
    const start = scenario({
      battlefield: [
        { card: filter(), controller: 0 },
        { card: FOREST, controller: 0 },
      ],
      hands: [[THREE_DROP], []],
    }).state;

    expect(canPay(start, 0, mana({ G: 3 }))).toBe(false);
    expect(canPay(start, 0, mana({ generic: 1, G: 2 }))).toBe(false);
    expect(castsOffered(start)).toEqual([]);
    expect(availableMana(start, 0)).toBe(2);
  });

  it('never pays a filter out of its own mana, which arrives after its cost', () => {
    const start = scenario({ battlefield: [{ card: filter(), controller: 0 }] }).state;

    expect(canPay(start, 0, mana({ G: 1 }))).toBe(false);
    expect(planPayment(start, 0, mana({ G: 1 }))).toBeNull();
  });

  it("funds the filter with the Swamp and keeps the Forest the spell's third {G} needs", () => {
    // Forest first in board order, so a planner that funds the filter with
    // whichever land comes first taps it and is left with {B}{G}{G}.
    const start = scenario({
      battlefield: [
        { card: FOREST, controller: 0 },
        { card: filter(), controller: 0 },
        { card: SWAMP, controller: 0 },
      ],
      hands: [[THREE_DROP], []],
    }).state;

    expect(castsOffered(start).map((option) => option.oid)).toEqual(playerOf(start, 0).hand);
    const cast = reduce(start, castsOffered(start)[0]!);
    for (const name of ['Forest', 'Verdant Filter', 'Swamp']) {
      expect(lookupObject(cast.state.objects, oidOf(start, name))?.tapped, name).toBe(true);
    }
    expect(playerOf(cast.state, 0).pool).toEqual({ W: 0, U: 0, B: 0, R: 0, G: 0, C: 0 });
  });

  it('pays {W}{U} off a Plains and a {1}, {T}: Add {W}{U} bundle, which adds both pips', () => {
    const signet = artifact('Test Azorius Signet', { generic: 2 }, [SIGNET_ABILITY]);
    const spell = creature('Test Azorius Two-Drop', 2, 2, { cost: { W: 1, U: 1 } });
    const start = scenario({
      battlefield: [
        { card: signet, controller: 0 },
        { card: PLAINS, controller: 0 },
      ],
      hands: [[spell], []],
    }).state;

    // Read as a choice of {W} or {U}, the bundle would make one mana and the
    // two-drop would be uncastable.
    expect(availableMana(start, 0)).toBe(2);
    const casts = castsOffered(start);
    expect(casts.map((option) => option.oid)).toEqual(playerOf(start, 0).hand);
    const cast = reduce(start, casts[0]!);
    const produced = eventsOfType(cast.events, 'manaProduced').filter(
      (event) => event.sourceOid === oidOf(start, signet.name),
    );
    expect(produced.map((event) => [event.color, event.amount])).toEqual([
      ['W', 1],
      ['U', 1],
    ]);
    expect(playerOf(cast.state, 0).pool).toEqual({ W: 0, U: 0, B: 0, R: 0, G: 0, C: 0 });
  });

  it('leaves the filter untapped when lands alone pay', () => {
    const start = scenario({
      battlefield: [
        { card: filter(), controller: 0 },
        { card: FOREST, controller: 0 },
        { card: FOREST, controller: 0 },
      ],
    }).state;

    const plan = planPayment(start, 0, mana({ G: 2 }));
    expect(plan?.taps).toHaveLength(2);
    expect(plan?.taps).not.toContain(oidOf(start, 'Verdant Filter'));
    expect(plan).not.toHaveProperty('activations');
  });
});
