// @vitest-environment jsdom
/** Human-play prompts for M13's bounded top-library decisions. */
import { fireEvent, render } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { BASIC_LANDS } from '@mtg/dsl';
import { scenario, type Decision } from '@mtg/kernel';
import { buildPrompt } from '../../src/routes/play/prompt';
import { promptPanel } from '../../src/routes/play/rail';
import { ActionSchema } from '../../src/routes/replay/log-schema';

const STATE = scenario().state;
const NAMES = ['You', 'Bot'] as const;

describe('top-library play prompts', () => {
  it.each([
    [
      {
        kind: 'topLibraryOrder',
        player: 0,
        cards: ['o1'],
        options: [{ type: 'orderTopLibrary', player: 0, cards: ['o1'] }],
        complete: true,
      },
      'Order library cards',
      'orderTopLibrary',
    ],
    [
      {
        kind: 'topLibrarySelect',
        player: 0,
        cards: ['o1'],
        eligible: ['o1'],
        options: [{ type: 'selectFromTopLibrary', player: 0, chosen: 'o1', rest: [] }],
        complete: true,
      },
      'Choose a card',
      'selectFromTopLibrary',
    ],
    [
      {
        kind: 'topLibraryPartition',
        player: 1,
        cards: ['o1'],
        options: [{ type: 'separateTopLibraryPiles', player: 1, first: ['o1'], second: [] }],
        complete: true,
      },
      'Make two piles',
      'separateTopLibraryPiles',
    ],
    [
      {
        kind: 'topLibraryPile',
        player: 0,
        piles: [['o1'], []],
        options: [{ type: 'chooseTopLibraryPile', player: 0, pile: 0 }],
        complete: true,
      },
      'Choose a pile',
      'chooseTopLibraryPile',
    ],
  ] as const)('renders $kind as an actionable prompt', (decision, headline, actionType) => {
    const state =
      decision.kind === 'topLibraryPile'
        ? {
            ...STATE,
            pendingTopLibrary: {
              player: 0 as const,
              chooser: 0 as const,
              kind: 'pile' as const,
              cards: ['o1'],
              piles: [['o1'], []] as const,
              sourceOid: 'source',
              controller: 0 as const,
              remaining: [],
              x: null,
              objectToGraveyard: null,
              tally: { exiled: 0, exiledPermanents: 0, damage: 0, lifeLost: 0 },
              deferredTriggers: [],
            },
          }
        : STATE;
    const prompt = buildPrompt(state, decision as Decision, NAMES);
    expect(prompt.headline).toBe(headline);
    expect(prompt.choices).toHaveLength(1);
    expect(prompt.choices[0]?.kind).toBe(actionType);
    expect(prompt.truncated).toBe(false);
    if (decision.kind === 'topLibraryPartition') {
      expect(prompt.choices[0]?.label).toContain('Pile 1:');
      expect(prompt.choices[0]?.label).toContain('pile 2:');
    }
    if (decision.kind === 'topLibraryPile') expect(prompt.choices[0]?.oids).toEqual(['o1']);
  });

  it('names both taken cards and the exact bottom order on the legal rail', () => {
    const { state } = scenario({
      libraries: [BASIC_LANDS.slice(0, 4), []],
    });
    const cards = state.players[0].library;
    const [plains, island, swamp, mountain] = cards;
    const take = {
      type: 'selectFromTopLibrary',
      player: 0,
      chosen: plains!,
      alsoChosen: [swamp!],
      rest: [mountain!, island!],
    } as const;
    const prompt = buildPrompt(
      state,
      {
        kind: 'topLibrarySelect',
        player: 0,
        cards,
        eligible: cards,
        complete: true,
        options: [take, { ...take, rest: [island!, mountain!] }],
      },
      NAMES,
    );
    expect(prompt.headline).toBe('Choose two cards');
    expect(prompt.choices[0]?.oids).toEqual([plains, swamp, mountain, island]);
    const chosen: unknown[] = [];
    const panel = render(promptPanel(prompt, (choice) => chosen.push(choice), 0));
    try {
      fireEvent.click(
        panel.getByRole('button', { name: 'Take Plains, Swamp; put on bottom in order: Island, Mountain' }),
      );
      fireEvent.click(
        panel.getByRole('button', { name: 'Take Plains, Swamp; put on bottom in order: Mountain, Island' }),
      );
      expect(chosen).toEqual([1, 0]);
    } finally {
      panel.unmount();
    }
    expect(ActionSchema.parse(take)).toEqual(take);
    const single = { type: take.type, player: 0, chosen: plains, rest: [swamp] };
    expect(ActionSchema.parse(single)).toEqual(single);
  });

  it('offers keeping or shuffling as named choices with no card identities', () => {
    const prompt = buildPrompt(
      STATE,
      {
        kind: 'topLibraryShuffle',
        player: 0,
        options: [
          { type: 'chooseTopLibraryShuffle', player: 0, shuffle: false },
          { type: 'chooseTopLibraryShuffle', player: 0, shuffle: true },
        ],
        complete: true,
      },
      NAMES,
    );
    expect(prompt.choices.map(({ label, oids }) => [label, oids])).toEqual([
      ['Keep the chosen order', []],
      ['Shuffle your library', []],
    ]);
    const chosen: unknown[] = [];
    const panel = render(promptPanel(prompt, (choice) => chosen.push(choice), 0));
    try {
      fireEvent.click(panel.getByRole('button', { name: 'Shuffle your library' }));
      fireEvent.click(panel.getByRole('button', { name: 'Keep the chosen order' }));
      expect(chosen).toEqual([1, 0]);
    } finally {
      panel.unmount();
    }
  });
});
