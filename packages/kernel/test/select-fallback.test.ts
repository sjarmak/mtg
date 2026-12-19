import { parseCard } from '@mtg/dsl';
import type { CardInput } from '@mtg/dsl';
import { describe, expect, it } from 'vitest';
import type { PlayerId, ReduceResult } from '@mtg/kernel';
import { eventsOfType, pendingDecision, scenario } from '@mtg/kernel';
import { creature, enchantment, FOREST, lands } from './cards';
import { apply, handOidOf } from './helpers';

const select = (fallback: string | undefined, rest: string) => ({
  kind: 'selectFromTopLibrary',
  count: 5,
  filter: { cardTypes: ['creature'] },
  optional: true,
  reveal: true,
  destination: 'hand',
  rest,
  ...(fallback === undefined ? {} : { ifNoneTaken: fallback }),
});

const spell = (fallback: string | undefined, rest = 'randomBottom') =>
  parseCard({
    kind: 'sorcery',
    id: 'select-fallback',
    name: 'Source',
    rarity: 'common',
    set: { code: 'TST', collectorNumber: 1 },
    manaCost: { generic: 1, G: 1 },
    colors: ['G'],
    effects: [select(fallback, rest)],
  } as unknown as CardInput);

const WINDOW_WITH_CREATURE = [
  enchantment('Pacifism'),
  creature('Grizzly Bears', 2, 2),
  enchantment('Pacifism'),
  enchantment('Pacifism'),
  enchantment('Pacifism'),
];
const WINDOW_WITHOUT_CREATURE = [
  enchantment('Pacifism'),
  enchantment('Pacifism'),
  enchantment('Pacifism'),
  enchantment('Pacifism'),
  enchantment('Pacifism'),
];
const TAIL = [creature('Hill Giant', 3, 3), creature('Serra Angel', 4, 4)];

function ask(
  caster: PlayerId,
  card: ReturnType<typeof spell>,
  window: typeof WINDOW_WITH_CREATURE,
): ReduceResult {
  let current = scenario({
    active: caster,
    seed: `fallback/${String(caster)}`,
    battlefield: lands(FOREST, 3).map((land) => ({ card: land, controller: caster })),
    hands: caster === 0 ? [[card], []] : [[], [card]],
    libraries: [
      [...window, ...TAIL],
      [...window, ...TAIL],
    ],
  });
  current = apply(current, {
    type: 'castSpell',
    player: caster,
    oid: handOidOf(current.state, caster, card.name),
    targets: [null],
  });
  for (let guard = 0; guard < 20; guard += 1) {
    const decision = pendingDecision(current.state);
    if (decision === null || decision.kind !== 'priority') return current;
    current = apply(current, { type: 'passPriority', player: decision.player });
  }
  throw new Error('the selection never came up');
}

function answer(asked: ReduceResult, pick: 'creature' | 'none') {
  const decision = pendingDecision(asked.state);
  if (decision?.kind !== 'topLibrarySelect') throw new Error('no selection pending');
  const chosen = pick === 'creature' ? decision.eligible[0]! : null;
  const rest = decision.cards.filter((oid) => oid !== chosen);
  const action = decision.options.find(
    (option) =>
      option.type === 'selectFromTopLibrary' &&
      option.chosen === chosen &&
      JSON.stringify(option.rest) === JSON.stringify(rest),
  );
  if (action === undefined) throw new Error('canonical answer not offered');
  return { done: apply(asked, action), chosen };
}

const summary = (state: ReduceResult['state'], seat: PlayerId) => ({
  hand: state.players[seat].hand.length,
  library: state.players[seat].library.length,
  life: state.players[seat].life,
});

describe('the optional fallback when nothing is taken', () => {
  describe.each([
    ['drawCard', { hand: 0, library: -1, life: 0 }],
    ['gainFourLife', { hand: 0, library: 0, life: 4 }],
  ] as const)('%s', (fallback, delta) => {
    it.each([0, 1] as const)(
      'applies when the caster declines an eligible card (caster seat %i)',
      (caster) => {
        const asked = ask(caster, spell(fallback), WINDOW_WITH_CREATURE);
        const before = summary(asked.state, caster);
        const { done } = answer(asked, 'none');
        const after = summary(done.state, caster);
        expect(after.life - before.life).toBe(delta.life);
        expect(after.library - before.library).toBe(delta.library);
        expect(after.hand - before.hand).toBe(fallback === 'drawCard' ? 1 : 0);
      },
    );

    it.each([0, 1] as const)('applies when no card was eligible (caster seat %i)', (caster) => {
      const asked = ask(caster, spell(fallback), WINDOW_WITHOUT_CREATURE);
      const before = summary(asked.state, caster);
      const { done } = answer(asked, 'none');
      const after = summary(done.state, caster);
      expect(after.life - before.life).toBe(delta.life);
      expect(after.hand - before.hand).toBe(fallback === 'drawCard' ? 1 : 0);
    });

    it.each([0, 1] as const)('does not apply when a card is taken (caster seat %i)', (caster) => {
      const asked = ask(caster, spell(fallback), WINDOW_WITH_CREATURE);
      const before = summary(asked.state, caster);
      const { done } = answer(asked, 'creature');
      const after = summary(done.state, caster);
      expect(after.life).toBe(before.life);
      expect(after.hand - before.hand).toBe(1);
      expect(eventsOfType(done.events, 'cardDrawn')).toEqual([]);
    });

    it.each(['bottom', 'randomBottom'])('works with the %s rest', (rest) => {
      const asked = ask(0, spell(fallback, rest), WINDOW_WITH_CREATURE);
      const before = summary(asked.state, 0);
      const { done } = answer(asked, 'none');
      expect(summary(done.state, 0).life - before.life).toBe(delta.life);
    });
  });

  it('does nothing extra without the field', () => {
    const asked = ask(0, spell(undefined), WINDOW_WITH_CREATURE);
    const before = summary(asked.state, 0);
    const { done } = answer(asked, 'none');
    expect(summary(done.state, 0)).toEqual(before);
  });

  it('draws after the rest is on the bottom, so a five-card library draws from the shuffled window', () => {
    const card = spell('drawCard');
    let current = scenario({
      seed: 'fallback/short',
      battlefield: lands(FOREST, 3).map((land) => ({ card: land, controller: 0 as const })),
      hands: [[card], []],
      libraries: [WINDOW_WITHOUT_CREATURE, WINDOW_WITHOUT_CREATURE],
    });
    current = apply(current, {
      type: 'castSpell',
      player: 0,
      oid: handOidOf(current.state, 0, card.name),
      targets: [null],
    });
    for (let guard = 0; guard < 20; guard += 1) {
      const decision = pendingDecision(current.state);
      if (decision === null || decision.kind !== 'priority') break;
      current = apply(current, { type: 'passPriority', player: decision.player });
    }
    const { done } = answer(current, 'none');
    expect(done.state.players[0].library).toHaveLength(4);
    expect(done.state.players[0].hand).toHaveLength(1);
  });
});
