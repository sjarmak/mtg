/** @vitest-environment jsdom */
import { createElement as h } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, within } from '@testing-library/react';
import type { PrintedConstructedDeck } from '@mtg/printed-card';
import { PrintedPreconPicker } from '../../src/routes/printed/PrintedPreconPicker';
import { PrintedPreconRoute } from '../../src/routes/printed/PrintedPreconRoute';
import type { PrintedPreconFacts } from '../../src/routes/printed/printed-precon-facts';
import type { LoadedPrintedConstructedFormat } from '../../src/lab/printed-constructed-format';
import type { UiRoute } from '../../src/app/router';

afterEach(cleanup);

interface DomNode {
  readonly textContent: string | null;
  readonly disabled?: boolean;
  readonly value?: string;
  getAttribute(name: string): string | null;
  querySelector(selector: string): DomNode | null;
  querySelectorAll(selector: string): Iterable<DomNode>;
}

const asDom = (value: unknown): DomNode => value as DomNode;

const deck = (id: string, name: string): PrintedConstructedDeck => ({
  id,
  name,
  commanders: [],
  cards: [],
});

const factsOf = (colors: readonly ('W' | 'U' | 'B' | 'R' | 'G')[]): PrintedPreconFacts => ({
  colors,
  creatures: 20,
  spells: 36,
  lands: 24,
  rares: 2,
});

describe('PrintedPreconPicker unavailable DSL deck state', () => {
  it('grays out uncompiled DSL decks, disables play selection, and keeps View enabled', () => {
    const decks = [
      deck('compiled-a', 'Compiled Deck A'),
      deck('compiled-b', 'Compiled Deck B'),
      deck('uncompiled-c', 'Uncompiled Deck C'),
    ];
    const facts = new Map<string, PrintedPreconFacts>([
      ['compiled-a', factsOf(['W', 'U'])],
      ['compiled-b', factsOf(['R', 'G'])],
      ['uncompiled-c', factsOf(['B'])],
    ]);

    const { container } = render(
      h(PrintedPreconPicker, {
        decks,
        facts,
        yourDeckId: 'compiled-a',
        opponentDeckId: 'compiled-b',
        unavailableDeckIds: new Set(['uncompiled-c']),
        onChooseYours: vi.fn(),
        onChooseTheirs: vi.fn(),
        onOpenDeck: vi.fn(),
        children: null,
      }),
    );

    const root = asDom(container);
    const compiledCard = root.querySelector('article[aria-label="Compiled Deck B"]')!;
    const uncompiledCard = root.querySelector('article[aria-label="Uncompiled Deck C"]')!;
    expect(compiledCard.getAttribute('data-unavailable')).toBeNull();
    expect(uncompiledCard.getAttribute('data-unavailable')).toBe('true');

    const uncompiledScope = within(uncompiledCard as unknown as Parameters<typeof within>[0]);
    const compiledScope = within(compiledCard as unknown as Parameters<typeof within>[0]);
    expect(uncompiledScope.getByText('Not on DSL yet')).toBeTruthy();
    expect(asDom(uncompiledScope.getByRole('button', { name: 'Use this deck' })).disabled).toBe(true);
    expect(asDom(uncompiledScope.getByRole('button', { name: 'vs Opponent' })).disabled).toBe(true);
    expect(asDom(uncompiledScope.getByRole('button', { name: /View Uncompiled Deck C/i })).disabled).toBe(
      false,
    );
    expect(asDom(compiledScope.getByRole('button', { name: 'Use this deck' })).disabled).toBe(false);

    const selects = [...root.querySelectorAll('select')];
    const yourOptions = [...selects[0]!.querySelectorAll('option')];
    const uncompiledOption = yourOptions.find((opt) => opt.value === 'uncompiled-c');
    expect(uncompiledOption?.disabled).toBe(true);
    expect(uncompiledOption?.textContent).toContain('(not on DSL yet)');
  });
});

describe('PrintedPreconRoute native-only Forge copy omission', () => {
  it('omits Plays against Forge and Forge bot controls when nativeOnly is active', () => {
    const printing = {
      physicalId: 'm11:1',
      name: 'Plains',
      manaCost: '',
      typeLine: 'Basic Land — Plains',
      oracleText: '',
      colors: [] as const,
      colorIdentity: [] as const,
      manaValue: 0,
      layout: 'normal' as const,
      faces: [
        {
          name: 'Plains',
          manaCost: '',
          typeLine: 'Basic Land — Plains',
          oracleText: '',
          colors: [] as const,
        },
      ],
      art: { kind: 'none' as const },
    };
    const slot = { physicalId: 'm11:1', name: 'Plains', count: 60 };
    const loaded = {
      format: {
        schemaVersion: 1,
        id: 'm11',
        name: 'Magic 2011',
        origin: 'printed',
        rules: { variant: 'standard', startingLife: 20, deckSize: 60, maxCopies: 4 },
        decks: [
          { id: 'compiled-a', name: 'Compiled A', commanders: [], cards: [slot] },
          { id: 'uncompiled-b', name: 'Uncompiled B', commanders: [], cards: [slot] },
        ],
      },
      catalogs: [
        {
          code: 'M11',
          catalog: { schemaVersion: 1, set: { code: 'M11', name: 'Magic 2011' }, cards: [printing] },
        },
      ],
      printings: new Map([['m11:1', printing]]),
      rarities: { 'm11:1': 'common' },
      tokens: [],
      availability: {
        draft: 'unavailable',
        sealed: 'unavailable',
        play: { status: 'supported', reason: 'Plays against Forge.' },
      },
    } as unknown as LoadedPrintedConstructedFormat;
    const route: UiRoute = {
      mode: 'play',
      sub: 'constructed',
      params: { deck: 'uncompiled-b', against: 'compiled-a' },
    };
    const { container } = render(
      h(PrintedPreconRoute, {
        loaded,
        title: 'Magic 2011',
        sourceCode: 'M11',
        page: 'constructed',
        route,
        onSetParams: vi.fn(),
        nativeConstructed: {
          formatId: 'm11',
          parityVerified: true,
          availableDeckIds: ['compiled-a'],
          onPlay: vi.fn(),
        },
      }),
    );

    const root = asDom(container);
    expect(root.textContent).not.toContain('Plays against Forge');
    expect(root.textContent).not.toContain('Forge engine');
    expect(root.textContent).toContain('Not on DSL yet');
    const uncompiledCard = root.querySelector('article[aria-label="Uncompiled B"]')!;
    expect(uncompiledCard.getAttribute('data-unavailable')).toBe('true');
  });
});
