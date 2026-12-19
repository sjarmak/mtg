import { describe, expect, it } from 'vitest';
import { basicLand, parseCard } from '@mtg/dsl';
import type { Card, CardInput } from '@mtg/dsl';
import type { GameState, PlayerId } from '@mtg/kernel';
import { legalActions, pendingDecision, reduce, scenario } from '@mtg/kernel';
import { describeAction } from '../../src/log/narrate';
import type { LogNames } from '../../src/log/narrate';
import { ActionSchema } from '../../src/routes/replay/log-schema';
import type { SeatNames } from '../../src/routes/play/position';
import { buildPrompt, choiceText } from '../../src/routes/play/prompt';

const FOREST = basicLand('Forest', 'TST', 80);
const CAVE = parseCard({
  kind: 'land',
  id: 'tst-optional-cave',
  name: 'Source',
  rarity: 'rare',
  set: { code: 'TST', collectorNumber: 81 },
  producesMana: ['G'],
} as CardInput);

function spell(searcher: string): Card {
  return parseCard({
    kind: 'sorcery',
    id: 'tst-optional-raze',
    name: 'Source',
    rarity: 'common',
    set: { code: 'TST', collectorNumber: 82 },
    manaCost: { generic: 1 },
    colors: [],
    effects: [
      {
        kind: 'destroyPermanent',
        target: {
          kind: 'targetPermanentOpponentControls',
          filter: { cardTypes: ['land'], excludeSupertypes: ['basic'] },
        },
      },
      {
        kind: 'searchLibrary',
        filter: { cardTypes: ['land'], supertypes: ['basic'] },
        destination: 'battlefield',
        searcher,
      },
    ],
  } as unknown as CardInput);
}

function asked(caster: PlayerId, searcher: string): GameState {
  const card = spell(searcher);
  const other: PlayerId = caster === 0 ? 1 : 0;
  const built = scenario({
    active: caster,
    seed: `ui/optional-search/${String(caster)}`,
    battlefield: [
      { card: FOREST, controller: caster },
      { card: CAVE, controller: other },
    ],
    hands: caster === 0 ? [[card], []] : [[], [card]],
    libraries: [
      [FOREST, FOREST, FOREST],
      [FOREST, FOREST, FOREST],
    ],
  }).state;
  let state: GameState = { ...built, turn: { ...built.turn, priority: caster } };
  const cave = state.battlefield[1]!;
  state = reduce(state, {
    type: 'castSpell',
    player: caster,
    oid: state.players[caster].hand[0]!,
    targets: [{ kind: 'permanent', oid: cave }, null],
  }).state;
  for (let guard = 0; guard < 6 && pendingDecision(state)?.kind !== 'searchLibrary'; guard += 1) {
    const pass = legalActions(state).find((action) => action.type === 'passPriority');
    if (pass === undefined) throw new Error('fixture ran out of actions');
    state = reduce(state, pass).state;
  }
  return state;
}

const TABLES: readonly SeatNames[] = [
  ['You', 'Bot'],
  ['Player one', 'Player two'],
];

describe('the optional search prompt reads correctly for either seat in either voice', () => {
  it.each([0, 1] as const)('asks the land controller before showing any card (caster seat %i)', (caster) => {
    const state = asked(caster, 'thatPermanentsController');
    const decision = pendingDecision(state);
    if (decision?.kind !== 'searchLibrary') throw new Error('no search is pending');
    expect(decision.player).toBe(caster === 0 ? 1 : 0);
    for (const names of TABLES) {
      const prompt = buildPrompt(state, decision, names);
      const who = names[decision.player];
      expect(prompt.explain).toBe(
        `${who} may search the library for a basic land card. Declining searches nothing and does not shuffle the library.`,
      );
      expect(prompt.explain).not.toMatch(/may searches/);
      expect(prompt.choices.map((choice) => choice.label)).toEqual(['Search library', 'Decline to search']);
      expect(prompt.choices.every((choice) => choice.oids.length === 0)).toBe(true);
    }
  });

  it.each([0, 1] as const)(
    'keeps the mandatory each-player search in its ordinary voice (caster seat %i)',
    (caster) => {
      const state = asked(caster, 'eachPlayer');
      const decision = pendingDecision(state);
      if (decision?.kind !== 'searchLibrary') throw new Error('no search is pending');
      for (const names of TABLES) {
        const prompt = buildPrompt(state, decision, names);
        expect(prompt.explain).not.toMatch(/\bmay\b|Declining/);
        expect(prompt.choices.some((choice) => choice.label === 'Decline to search')).toBe(false);
      }
    },
  );

  it('labels the accepted search menu with the cards and the fail option, never the answer words', () => {
    const state = asked(0, 'thatPermanentsController');
    const decision = pendingDecision(state);
    if (decision?.kind !== 'searchLibrary') throw new Error('no search is pending');
    const accept = decision.options.find(
      (action) => action.type === 'searchLibrary' && action.answer === 'accept',
    )!;
    const open = reduce(state, accept).state;
    const menu = pendingDecision(open);
    if (menu?.kind !== 'searchLibrary') throw new Error('no menu');
    const prompt = buildPrompt(open, menu, TABLES[1]!);
    expect(prompt.choices.map((choice) => choice.label)).toEqual([
      'Take Forest',
      'Take Forest',
      'Take Forest',
      'Find nothing',
    ]);
    expect(prompt.explain).toContain('finding nothing is allowed');
    expect(choiceText(open, TABLES[0]!, menu.options[0]!).label).toBe('Take Forest');
  });
});

describe('the optional search answers in the log and the replay schema', () => {
  const names: LogNames = {
    player: (id: PlayerId) => (id === 0 ? 'You' : 'Bot'),
    card: () => 'Forest',
    target: () => 'Forest',
    ability: () => 'ability',
  } as unknown as LogNames;

  it.each([
    ['accept', 'search their library'],
    ['decline', 'decline to search'],
  ] as const)('narrates %s', (answer, words) => {
    expect(describeAction({ type: 'searchLibrary', player: 1, found: null, answer }, names)).toBe(words);
  });

  it('keeps a bare null as finding nothing', () => {
    expect(describeAction({ type: 'searchLibrary', player: 1, found: null }, names)).toBe('find nothing');
  });

  it.each(['accept', 'decline'])('replay schema accepts answer %s', (answer) => {
    expect(ActionSchema.safeParse({ type: 'searchLibrary', player: 1, found: null, answer }).success).toBe(
      true,
    );
  });

  it('replay schema refuses an unknown answer and still accepts the old shape', () => {
    expect(
      ActionSchema.safeParse({ type: 'searchLibrary', player: 1, found: null, answer: 'maybe' }).success,
    ).toBe(false);
    expect(ActionSchema.safeParse({ type: 'searchLibrary', player: 1, found: null }).success).toBe(true);
  });
});
