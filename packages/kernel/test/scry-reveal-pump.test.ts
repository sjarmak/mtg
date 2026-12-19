import { describe, expect, it } from 'vitest';
import { parseCard, type Card } from '@mtg/dsl';
import {
  eventsOfType,
  lookupObject,
  pendingDecision,
  powerOf,
  scenario,
  toughnessOf,
  type Action,
  type ObjectId,
  type ReduceResult,
} from '@mtg/kernel';
import { creature, ISLAND, lands, MOUNTAIN } from './cards';
import { apply, oidOf } from './helpers';

const CHIMERA = parseCard({
  kind: 'creature',
  id: 'jou-stormchaser-chimera',
  name: 'Stormchaser Chimera',
  rarity: 'uncommon',
  set: { code: 'JOU', collectorNumber: 160 },
  manaCost: { generic: 2, U: 1 },
  colors: ['U'],
  subtypes: ['Chimera'],
  keywords: ['flying'],
  power: 2,
  toughness: 2,
  abilities: [
    {
      kind: 'activated',
      cost: { mana: { generic: 2, U: 1, R: 1 }, tapSelf: false },
      effects: [
        { kind: 'scry', count: 1 },
        { kind: 'revealTopCards', count: 1 },
        {
          kind: 'pumpUntilEndOfTurn',
          power: { kind: 'revealedCardManaValueThisResolution', printed: 'thatCard' },
          toughness: 0,
          target: { kind: 'selfCreature' },
        },
      ],
    },
  ],
});

const FIVE = creature('Five Drop', 5, 5, { cost: { generic: 5 } });
const TWO = creature('Two Drop', 2, 2, { cost: { generic: 1, U: 1 } });

function untilScry(library: readonly Card[]): { readonly asked: ReduceResult; readonly chimera: ObjectId } {
  const start = scenario({
    battlefield: [
      { card: CHIMERA, controller: 0 },
      ...[...lands(ISLAND, 2), ...lands(MOUNTAIN, 2)].map((card) => ({ card, controller: 0 as const })),
    ],
    libraries: [library, [TWO]],
  });
  const chimera = oidOf(start.state, 'Stormchaser Chimera');
  let current = apply(start, {
    type: 'activateAbility',
    player: 0,
    oid: chimera,
    abilityIndex: 0,
    targets: [null, null, null],
    sacrifices: [],
  });
  current = apply(current, { type: 'passPriority', player: 0 });
  return { asked: apply(current, { type: 'passPriority', player: 1 }), chimera };
}

function answerScry(current: ReduceResult, toBottom: boolean): ReduceResult {
  const decision = pendingDecision(current.state);
  if (decision?.kind !== 'scry') throw new Error('scry was not pending');
  const card = decision.cards[0];
  if (card === undefined) throw new Error('scry showed no card');
  const wanted = toBottom ? { top: [], bottom: [card] } : { top: [card], bottom: [] };
  const action = decision.options.find(
    (option): option is Extract<Action, { type: 'scry' }> =>
      option.type === 'scry' &&
      JSON.stringify(option.top) === JSON.stringify(wanted.top) &&
      JSON.stringify(option.bottom) === JSON.stringify(wanted.bottom),
  );
  if (action === undefined) throw new Error('wanted scry action was not enumerated');
  return apply(current, action);
}

describe('Stormchaser Chimera: scry 1, reveal the top card, +X/+0 for its mana value', () => {
  it('pumps by the mana value of the card scry left on top, and reveals that card', () => {
    const { asked, chimera } = untilScry([FIVE, TWO]);
    const done = answerScry(asked, false);
    expect(powerOf(done.state, chimera)).toBe(7);
    expect(toughnessOf(done.state, chimera)).toBe(2);
    const revealed = eventsOfType(done.events, 'libraryTopRevealed');
    expect(revealed).toHaveLength(1);
    expect(lookupObject(done.state.objects, revealed[0]!.oids[0]!)?.card.name).toBe('Five Drop');
    expect(done.state.players[0].library).toHaveLength(2);
  });

  it('reads the new top card when scry sends the first card to the bottom', () => {
    const { asked, chimera } = untilScry([FIVE, TWO]);
    const done = answerScry(asked, true);
    expect(powerOf(done.state, chimera)).toBe(4);
    const revealed = eventsOfType(done.events, 'libraryTopRevealed');
    expect(lookupObject(done.state.objects, revealed[0]!.oids[0]!)?.card.name).toBe('Two Drop');
  });

  it('gives +0 for a land on top, whose mana value is zero', () => {
    const { asked, chimera } = untilScry([ISLAND, FIVE]);
    expect(powerOf(answerScry(asked, false).state, chimera)).toBe(2);
  });

  it('adds nothing and does not fail on an empty library', () => {
    const start = scenario({
      battlefield: [
        { card: CHIMERA, controller: 0 },
        ...[...lands(ISLAND, 2), ...lands(MOUNTAIN, 2)].map((card) => ({ card, controller: 0 as const })),
      ],
      libraries: [[], [TWO]],
    });
    const chimera = oidOf(start.state, 'Stormchaser Chimera');
    let current = apply(start, {
      type: 'activateAbility',
      player: 0,
      oid: chimera,
      abilityIndex: 0,
      targets: [null, null, null],
      sacrifices: [],
    });
    current = apply(apply(current, { type: 'passPriority', player: 0 }), { type: 'passPriority', player: 1 });
    expect(powerOf(current.state, chimera)).toBe(2);
  });
});
