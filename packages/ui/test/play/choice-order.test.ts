// @vitest-environment jsdom
import { createElement } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { CREATURE_TYPES, parseCard } from '@mtg/dsl';
import type { Decision, GameState } from '@mtg/kernel';
import { scenario } from '@mtg/kernel';
import { PROJECTION_VERSION, type TableView } from '@mtg/engine';
import { orderBackendChoices } from '../../src/routes/play/choice-order';
import { buildPrompt, type PlayChoice, type PlayPrompt } from '../../src/routes/play/prompt';
import { LEGAL_MOVES_LABEL, promptPanel } from '../../src/routes/play/rail';

afterEach(cleanup);

function makeCreature(
  id: string,
  name: string,
  subtypes: readonly string[],
  colors: readonly ('W' | 'U' | 'B' | 'R' | 'G')[] = ['G'],
  extra: Record<string, unknown> = {},
) {
  return parseCard({
    id,
    name,
    kind: 'creature',
    manaCost: {
      generic: 1,
      W: colors.includes('W') ? 1 : 0,
      U: colors.includes('U') ? 1 : 0,
      B: colors.includes('B') ? 1 : 0,
      R: colors.includes('R') ? 1 : 0,
      G: colors.includes('G') ? 1 : 0,
    },
    colors: [...colors],
    supertypes: [],
    subtypes: [...subtypes],
    keywords: [],
    power: 2,
    toughness: 2,
    rarity: 'common',
    set: { code: 'TST', collectorNumber: 1 },
    ...extra,
  });
}

describe('smart choice ordering and type-to-search', () => {
  it('orders creature types by in play, then in your deck, then alphabetical, preserving kernel indices', () => {
    const elfBoard = makeCreature('c-1', 'board-one', ['Elf', 'Druid'], ['G']);
    const goblinBoard = makeCreature('c-2', 'board-two', ['Goblin'], ['R']);
    const zombieHand = makeCreature('c-3', 'hand-one', ['Zombie'], ['B']);
    const wizardLib = makeCreature('c-4', 'deck-one', ['Wizard'], ['U']);
    const oppDragon = makeCreature('c-5', 'opp-one', ['Dragon'], ['R']);

    const changelingBoard = makeCreature('c-6', 'board-three', ['Shapeshifter'], ['U'], {
      keywordAbilities: [{ kind: 'changeling' }],
    });
    const state: GameState = scenario({
      seed: 'ui/choice-order-types',
      battlefield: [
        { card: elfBoard, controller: 0 },
        { card: goblinBoard, controller: 0 },
        { card: changelingBoard, controller: 0 },
        { card: oppDragon, controller: 1 },
      ],
      hands: [[zombieHand], []],
      libraries: [[wizardLib], []],
    }).state;

    const decision: Decision = {
      kind: 'entryCreatureType',
      player: 0,
      oid: state.battlefield[0]!,
      options: CREATURE_TYPES.map((creatureType) => ({
        type: 'chooseEntryCreatureType',
        player: 0,
        oid: state.battlefield[0]!,
        creatureType,
      })),
      complete: true,
    };

    const prompt = buildPrompt(state, decision, ['You', 'Bot']);
    const inPlay = prompt.choices.filter((c) => c.section === 'In play').map((c) => c.label);
    const inDeck = prompt.choices.filter((c) => c.section === 'In your deck').map((c) => c.label);
    const rest = prompt.choices.filter((c) => c.section === 'All creature types');

    const pick = (type: string): string => `Choose ${type}`;
    expect(inPlay).toEqual([pick('Druid'), pick('Elf'), pick('Goblin'), pick('Shapeshifter')]);
    expect(inDeck).toEqual([pick('Wizard'), pick('Zombie')]);
    expect(rest[0]?.label).toBe(pick('Advisor'));
    expect(prompt.choices.length).toBe(CREATURE_TYPES.length);

    // Original kernel indices are preserved for every option.
    const elfChoice = prompt.choices.find((c) => c.label === pick('Elf'))!;
    expect(elfChoice.index).toBe(CREATURE_TYPES.indexOf('Elf'));
    const wizardChoice = prompt.choices.find((c) => c.label === pick('Wizard'))!;
    expect(wizardChoice.index).toBe(CREATURE_TYPES.indexOf('Wizard'));
    expect(prompt.searchable?.placeholder).toBe('Search creature types…');
  });

  it('filters creature types as you type and submits the exact original option index on click or Enter', () => {
    const elfBoard = makeCreature('c-1', 'board-one', ['Elf'], ['G']);
    const state: GameState = scenario({
      seed: 'ui/choice-search',
      battlefield: [{ card: elfBoard, controller: 0 }],
    }).state;
    const decision: Decision = {
      kind: 'entryCreatureType',
      player: 0,
      oid: state.battlefield[0]!,
      options: CREATURE_TYPES.map((creatureType) => ({
        type: 'chooseEntryCreatureType',
        player: 0,
        oid: state.battlefield[0]!,
        creatureType,
      })),
      complete: true,
    };

    const choose = vi.fn();
    render(createElement(() => promptPanel(buildPrompt(state, decision, ['You', 'Bot']), choose, 1)));

    const search = screen.getByRole('searchbox', { name: 'Search creature types' });
    const group = screen.getByRole('group', { name: LEGAL_MOVES_LABEL });

    const textOf = (node: unknown): string | null =>
      (node as { readonly textContent?: string | null } | undefined)?.textContent ?? null;

    // First button in the group is the in-play creature type (Elf), not Advisor.
    const initialButtons = within(group).getAllByRole('button');
    expect(textOf(initialButtons[0])).toBe(`Choose ${'Elf'}`);

    // Type to filter down to Sliver.
    fireEvent.change(search, { target: { value: 'sliv' } });
    const filteredButtons = within(group).getAllByRole('button');
    expect(filteredButtons.map((btn) => textOf(btn))).toEqual([`Choose ${'Sliver'}`]);

    // Pressing Enter submits the single matching option with its original index.
    fireEvent.keyDown(search, { key: 'Enter' });
    expect(choose).toHaveBeenCalledWith(CREATURE_TYPES.indexOf('Sliver'));

    // Clear resets the full list.
    fireEvent.click(screen.getByRole('button', { name: 'Clear search' }));
    expect(within(group).getAllByRole('button').length).toBe(CREATURE_TYPES.length);
  });

  it('prioritizes colors in play and in deck for entry color choices', () => {
    const greenBoard = makeCreature('c-1', 'board-one', ['Elf'], ['G']);
    const blueDeck = makeCreature('c-2', 'deck-one', ['Wizard'], ['U']);
    const state: GameState = scenario({
      seed: 'ui/choice-order-colors',
      battlefield: [{ card: greenBoard, controller: 0 }],
      libraries: [[blueDeck], []],
    }).state;
    const pairs: readonly (readonly ['W' | 'U' | 'B' | 'R' | 'G', 'W' | 'U' | 'B' | 'R' | 'G'])[] = [
      ['W', 'U'],
      ['W', 'B'],
      ['W', 'R'],
      ['W', 'G'],
      ['U', 'B'],
      ['U', 'R'],
      ['U', 'G'],
      ['B', 'R'],
      ['B', 'G'],
      ['R', 'G'],
    ];
    const decision: Decision = {
      kind: 'entryColors',
      player: 0,
      oid: state.battlefield[0]!,
      options: pairs.map((colors) => ({
        type: 'chooseEntryColors',
        player: 0,
        oid: state.battlefield[0]!,
        colors,
      })),
      complete: true,
    };
    const prompt = buildPrompt(state, decision, ['You', 'Bot']);
    const inPlay = prompt.choices.filter((c) => c.section === 'In play').map((c) => c.label);
    const inDeck = prompt.choices.filter((c) => c.section === 'In your deck').map((c) => c.label);
    expect(inPlay).toContain('Choose U and G');
    expect(inDeck).toContain('Choose W and U');
    expect(prompt.searchable?.label).toBe('Search colors');
  });

  it('orders backend creature-type lists and enables search automatically for long flat choice lists', () => {
    const view: TableView = {
      version: PROJECTION_VERSION,
      turn: { number: 3, active: 0, phase: 'main1', step: 'main1' },
      priority: 0,
      seats: [
        {
          id: 0,
          name: 'You',
          life: 20,
          handSize: 1,
          librarySize: 40,
          battlefield: [
            {
              oid: 'o-1',
              name: 'board-one',
              typeLine: 'Creature — Zombie Warrior',
              power: 2,
              toughness: 2,
              tapped: false,
              attacking: false,
              damage: 0,
              controller: 0,
              counters: {},
            },
          ],
          hand: [
            {
              oid: 'o-2',
              name: 'hand-one',
              typeLine: 'Creature — Vampire',
              power: 2,
              toughness: 1,
              tapped: false,
              attacking: false,
              damage: 0,
              controller: 0,
              counters: {},
            },
          ],
          graveyard: [],
          exile: [],
        },
        {
          id: 1,
          name: 'Bot',
          life: 20,
          handSize: 2,
          librarySize: 40,
          battlefield: [],
          hand: null,
          graveyard: [],
          exile: [],
        },
      ],
      stack: [],
    };

    const rawChoices: PlayChoice[] = CREATURE_TYPES.slice(0, 40)
      .concat(['Vampire', 'Warrior', 'Zombie'])
      .map((name, index) => ({
        index,
        label: name,
        detail: null,
        kind: 'other',
        oids: [],
      }));

    const ordered = orderBackendChoices(rawChoices, view, 0);
    expect(ordered.searchable?.placeholder).toBe('Search creature types…');
    expect(ordered.choices.filter((c) => c.section === 'In play').map((c) => c.label)).toEqual([
      'Warrior',
      'Zombie',
    ]);
    expect(ordered.choices.filter((c) => c.section === 'In your deck').map((c) => c.label)).toEqual([
      'Vampire',
    ]);

    // Any generic flat list with >= 8 choices also gets type-to-search automatically.
    const genericPrompt: PlayPrompt = {
      headline: 'Choose one',
      explain: 'Pick an option.',
      choices: Array.from({ length: 10 }, (_, index) => ({
        index,
        label: `Option ${String(index + 1)}`,
        detail: null,
        kind: 'other',
        oids: [],
      })),
      textInput: null,
      truncated: false,
    };
    const onChoose = vi.fn();
    render(createElement(() => promptPanel(genericPrompt, onChoose, 2)));
    const genericSearch = screen.getByRole('searchbox', { name: 'Search choices' });
    fireEvent.change(genericSearch, { target: { value: 'Option 10' } });
    fireEvent.keyDown(genericSearch, { key: 'Enter' });
    expect(onChoose).toHaveBeenCalledWith(9);
  });

  it('offers visible-card quick-pick suggestions on card-name prompts without leaking library cards', () => {
    const boardCard = makeCreature('c-1', 'visible-board-card', ['Elf'], ['G']);
    const hiddenCard = makeCreature('c-2', 'hidden-library-card', ['Dragon'], ['R']);
    const state: GameState = scenario({
      seed: 'ui/card-name-suggestions',
      battlefield: [{ card: boardCard, controller: 0 }],
      libraries: [[hiddenCard], []],
    }).state;
    const decision: Decision = {
      kind: 'cardName',
      player: 0,
      chosen: [],
      input: { kind: 'text', label: 'Card name', minLength: 1, maxLength: 256 },
      options: [],
      complete: true,
    };
    const choose = vi.fn();
    render(createElement(() => promptPanel(buildPrompt(state, decision, ['You', 'Bot']), choose, 3)));
    const btn = screen.getByRole('button', { name: 'visible-board-card' });
    expect(screen.queryByRole('button', { name: 'hidden-library-card' })).toBeNull();
    fireEvent.click(btn);
    expect(choose).toHaveBeenCalledWith({
      type: 'chooseCardName',
      player: 0,
      name: 'visible-board-card',
    });
  });
});
