// @vitest-environment jsdom
import { createElement as h } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { EXAMPLE_CARDS, parseCard, type Card as DslCard, type CardInput } from '@mtg/dsl';
import { BATTLE_BOX_LANDS, battleBoxPoolCode, momirPoolCode } from '@mtg/kernel';
import { hashSource, type UiRoute } from '../../src/app/router';
import { LabApp } from '../../src/dev/LabApp';
import {
  BEN_STARK_BATTLE_BOX_STEM,
  TAPROOM_BATTLE_BOX_STEM,
  type BattleBoxPreset,
  type CompiledBattleBox,
} from '../../src/lab/battle-box';
import { BEN_STARK_BATTLE_BOX_TOTAL } from '../../src/lab/ben-stark-battle-box';
import type { CompiledMomir } from '../../src/lab/compiled-momir';
import {
  CARDS_ALL_KERNEL_SETS_LABEL,
  CARDS_FORMAT_POOLS_LABEL,
  CARDS_POOL_LOADING_TITLE,
  CARDS_SEARCH_LABEL,
  CARDS_SET_LABEL,
  CardsRoute,
  type CardsLibrary,
} from '../../src/routes/CardsRoute';
import { BattleBoxRoute } from '../../src/routes/play/BattleBoxRoute';
import { CuratedMomirRoute } from '../../src/routes/play/CuratedMomirRoute';
import { PlayLibrary } from '../../src/routes/play/PlayLibrary';
import type { PlayLibraryDeviceSnapshot } from '../../src/routes/play/play-library-model';

interface ElementLike {
  readonly getAttribute: (name: string) => string | null;
  readonly textContent: string | null;
  readonly value?: string;
  readonly closest?: (selector: string) => ElementLike | null;
}

const el = (node: unknown): ElementLike => node as ElementLike;

function pageHeadOf(container: unknown): { readonly textContent: string | null } {
  const root = container as {
    readonly querySelector: (selector: string) => { readonly textContent: string | null } | null;
  };
  return root.querySelector('.mtg-page-head')!;
}

function setHash(next: string): void {
  const source = hashSource();
  if (source !== null) source.location.hash = next;
}

const cardsRoute = (params: Readonly<Record<string, string>> = {}): UiRoute => ({
  mode: 'cards',
  sub: 'gallery',
  params,
});

function makeCreature(id: string, name: string, code: string, mv = 2): DslCard {
  return parseCard({
    id,
    name,
    kind: 'creature',
    rarity: 'common',
    set: { code, collectorNumber: 1 },
    manaCost: { generic: Math.max(0, mv - 1), G: 1 },
    colors: ['G'],
    power: 2,
    toughness: 2,
  });
}

function makeSpell(id: string, name: string, kind: 'instant' | 'sorcery'): DslCard {
  return parseCard({
    id,
    name,
    kind,
    rarity: 'common',
    set: { code: 'MOM', collectorNumber: 2 },
    manaCost: { R: 1 },
    colors: ['R'],
    effects: [{ kind: 'dealDamage', amount: 3, target: { kind: 'anyTarget' } }],
  } as CardInput);
}

function makeEquipment(id: string, name: string): DslCard {
  return parseCard({
    id,
    name,
    kind: 'artifact',
    rarity: 'uncommon',
    set: { code: 'MOM', collectorNumber: 3 },
    manaCost: { generic: 1 },
    colors: [],
    subtypes: ['Equipment'],
    abilities: [
      {
        kind: 'activated',
        cost: { mana: { generic: 1 }, tapSelf: false, sacrificeSelf: false },
        effects: [],
        attach: { modifications: [{ kind: 'statBonus', power: 1, toughness: 1 }] },
      },
    ],
  } as CardInput);
}

function makeCompiledMomirFixture(): CompiledMomir {
  const creatures = [
    makeCreature('mom-grizzly', 'Grizzly Bears', 'MOM', 2),
    makeCreature('mom-elves', 'Llanowar Elves', 'MOM', 1),
  ];
  const jhoiraCards = [makeSpell('mom-bolt', 'Lightning Bolt', 'instant')];
  const stonehewerCards = [makeEquipment('mom-sword', 'Short Sword')];
  return {
    version: 1,
    contentCode: momirPoolCode(creatures),
    creatures: creatures.length,
    cards: creatures,
    jhoiraCards,
    stonehewerCards,
    art: {
      'mom-grizzly': 'https://cards.scryfall.io/art_crop/front/g/r/grizzly.jpg',
      'mom-bolt': 'https://cards.scryfall.io/art_crop/front/b/o/bolt.jpg',
      'mom-sword': 'https://cards.scryfall.io/art_crop/front/s/w/sword.jpg',
    },
  };
}

function makeBattleBoxPreset(id: BattleBoxPreset['id'], name: string, count = 20): BattleBoxPreset {
  const baseSpells = EXAMPLE_CARDS.filter((card) => card.kind !== 'land');
  const cards = Array.from({ length: count }, (_, index) => {
    const base = baseSpells[index % baseSpells.length]!;
    return {
      ...base,
      id: `${id}-${String(index + 1)}`,
      set: { code: 'BBX', collectorNumber: index + 1 },
    };
  });
  return {
    id,
    name,
    subtitle: `${String(count)} / ${String(BEN_STARK_BATTLE_BOX_TOTAL)} spells`,
    description: 'Battle Box test preset.',
    compiledCount: count,
    totalCount: BEN_STARK_BATTLE_BOX_TOTAL,
    contentCode: battleBoxPoolCode(cards),
    cards,
  };
}

function makeCompiledBattleBoxFixture(): CompiledBattleBox {
  const taproom = makeBattleBoxPreset(TAPROOM_BATTLE_BOX_STEM, 'Taproom Battle Box', 20);
  const benStark = makeBattleBoxPreset(BEN_STARK_BATTLE_BOX_STEM, "Ben Stark's Battle Box", 22);
  const art: Record<string, string> = {};
  for (const card of [...taproom.cards, ...benStark.cards, ...BATTLE_BOX_LANDS]) {
    art[card.id] = `https://cards.scryfall.io/art_crop/front/b/b/${card.id}.jpg`;
  }
  return {
    version: 1,
    presets: [taproom, benStark],
    lands: [...BATTLE_BOX_LANDS],
    art,
  };
}

function makeLibrarySnapshot(overrides: Partial<PlayLibraryDeviceSnapshot> = {}): PlayLibraryDeviceSnapshot {
  return {
    stagedSets: [],
    printedFormats: [],
    compiledMomir: makeCompiledMomirFixture(),
    compiledBattleBox: makeCompiledBattleBoxFixture(),
    compiledHistoricalDecks: null,
    commanderTable: null,
    hasLegacyCube: false,
    nativeOnly: true,
    lanAvailable: false,
    qualifiedConstructedFormats: new Set(),
    fallbackCards: EXAMPLE_CARDS,
    fallbackSetReady: false,
    fallbackSetName: null,
    fallbackSetCode: null,
    fallbackPrecons: null,
    ...overrides,
  };
}

beforeEach(() => {
  localStorage.clear();
  setHash('#/play');
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  localStorage.clear();
});

describe('CardsRoute Format Pools', () => {
  const regularAlpha = [makeCreature('alp-bear', 'Alpha Bear', 'ALP')];
  const regularBeta = [makeCreature('bet-wolf', 'Beta Wolf', 'BET')];
  const momirCreatures = [
    makeCreature('pool-c1', 'Pool Bear', 'MOM', 2),
    makeCreature('pool-c2', 'Pool Giant', 'MOM', 4),
  ];
  const jhoiraSpells = [makeSpell('pool-s1', 'Pool Bolt', 'instant')];
  const stonehewerGear = [makeEquipment('pool-e1', 'Pool Sword')];
  const bbPreset = makeBattleBoxPreset(TAPROOM_BATTLE_BOX_STEM, 'Taproom Battle Box', 20);
  const bbPoolCards = [...bbPreset.cards, ...BATTLE_BOX_LANDS];

  const library: CardsLibrary = {
    selected: 'alp',
    elsewhere: [{ stem: 'printed:m11', name: 'Magic 2011', origin: 'official', cardCount: 249 }],
    sets: [
      { stem: 'alp', name: 'Alpha Custom', origin: 'custom', cards: regularAlpha },
      { stem: 'bet', name: 'Beta Official', origin: 'official', cards: regularBeta },
      {
        stem: 'pool:momir',
        name: 'Momir Basic',
        origin: 'official',
        kind: 'format-pool',
        subtitle: '2 compiled creatures',
        playHref: '#/play/momir',
        cards: momirCreatures,
      },
      {
        stem: 'pool:mojho',
        name: 'MoJho',
        origin: 'official',
        kind: 'format-pool',
        subtitle: '2 creatures + 1 instant',
        playHref: '#/play/momir?variant=mojho',
        cards: [...momirCreatures, ...jhoiraSpells],
      },
      {
        stem: 'pool:mojhosto',
        name: 'MoJhoSto',
        origin: 'official',
        kind: 'format-pool',
        subtitle: '2 creatures + 1 spell + 1 Equipment',
        playHref: '#/play/momir?variant=mojhosto',
        cards: [...momirCreatures, ...jhoiraSpells, ...stonehewerGear],
      },
      {
        stem: `pool:battle-box:${TAPROOM_BATTLE_BOX_STEM}`,
        name: 'Taproom Battle Box',
        origin: 'official',
        kind: 'format-pool',
        subtitle: '20 spells + 10 land station cards',
        playHref: `#/play/battle-box?source=${TAPROOM_BATTLE_BOX_STEM}`,
        cards: bbPoolCards,
      },
    ],
  };

  it('lists Format Pools in their own optgroup and excludes pool:* from All kernel sets', () => {
    render(
      h(CardsRoute, {
        cards: regularAlpha,
        library,
        route: cardsRoute({ set: 'all' }),
        onSetParams: () => undefined,
      }),
    );

    const select = screen.getByLabelText(CARDS_SET_LABEL);
    const groups = within(select).getAllByRole('group');
    expect(groups.map((group) => el(group).getAttribute('label'))).toEqual([
      'Custom',
      'Magic',
      CARDS_FORMAT_POOLS_LABEL,
    ]);
    expect(within(select).getByRole('option', { name: CARDS_ALL_KERNEL_SETS_LABEL })).toBeTruthy();

    const formatPoolGroup = within(select).getByRole('group', { name: CARDS_FORMAT_POOLS_LABEL });
    expect(within(formatPoolGroup).getByRole('option', { name: 'Momir Basic' })).toBeTruthy();
    expect(within(formatPoolGroup).getByRole('option', { name: 'MoJho' })).toBeTruthy();
    expect(within(formatPoolGroup).getByRole('option', { name: 'MoJhoSto' })).toBeTruthy();
    expect(within(formatPoolGroup).getByRole('option', { name: 'Taproom Battle Box' })).toBeTruthy();

    // All kernel sets has only the two regular sets (1 + 5 basics each = 12), NOT pool:* cards
    expect(el(screen.getByRole('status')).textContent).toBe('12 of 12 shown');
    expect(screen.queryByText('Pool Bear')).toBeNull();
    expect(screen.queryByText('Pool Bolt')).toBeNull();
    expect(screen.queryByText('Pool Sword')).toBeNull();

    // Cross-set search from default set also stays scoped to regular kernel sets
    cleanup();
    render(
      h(CardsRoute, {
        cards: regularAlpha,
        library,
        route: cardsRoute(),
        onSetParams: () => undefined,
      }),
    );
    fireEvent.change(screen.getByLabelText(CARDS_SEARCH_LABEL), { target: { value: 'Pool' } });
    expect(screen.queryByText('Pool Bear')).toBeNull();
    expect(screen.getByText('every set the kernel runs, 2 of them')).toBeTruthy();
  });

  it('renders pool:momir, pool:mojho, pool:mojhosto, and pool:battle-box:* with exact counts and filtering', () => {
    const cases: readonly {
      readonly stem: string;
      readonly title: string;
      readonly subtitle: string;
      readonly expectedCount: number;
      readonly expectedCard: string;
      readonly absentCard?: string;
    }[] = [
      {
        stem: 'pool:momir',
        title: 'Momir Basic',
        subtitle: '2 compiled creatures',
        expectedCount: 2,
        expectedCard: 'Pool Bear',
        absentCard: 'Pool Bolt',
      },
      {
        stem: 'pool:mojho',
        title: 'MoJho',
        subtitle: '2 creatures + 1 instant',
        expectedCount: 3,
        expectedCard: 'Pool Bolt',
        absentCard: 'Pool Sword',
      },
      {
        stem: 'pool:mojhosto',
        title: 'MoJhoSto',
        subtitle: '2 creatures + 1 spell + 1 Equipment',
        expectedCount: 4,
        expectedCard: 'Pool Sword',
      },
      {
        stem: `pool:battle-box:${TAPROOM_BATTLE_BOX_STEM}`,
        title: 'Taproom Battle Box',
        subtitle: '20 spells + 10 land station cards',
        expectedCount: 30,
        expectedCard: 'Coastal Tower',
      },
    ];

    for (const testCase of cases) {
      cleanup();
      const { container } = render(
        h(CardsRoute, {
          cards: regularAlpha,
          library,
          route: cardsRoute({ set: testCase.stem }),
          onSetParams: () => undefined,
        }),
      );
      const headText = pageHeadOf(container).textContent ?? '';
      expect(headText).toContain(testCase.title);
      expect(headText).toContain(testCase.subtitle);
      expect(el(screen.getByRole('status')).textContent).toBe(
        `${String(testCase.expectedCount)} of ${String(testCase.expectedCount)} shown`,
      );
      expect(screen.getByText(testCase.expectedCard)).toBeTruthy();
      if (testCase.absentCard !== undefined) {
        expect(screen.queryByText(testCase.absentCard)).toBeNull();
      }
    }

    // Searching inside pool:mojhosto filters within the pool rather than widening to regular sets
    fireEvent.change(screen.getByLabelText(CARDS_SEARCH_LABEL), { target: { value: 'Coastal' } });
    expect(screen.getByText('Coastal Tower')).toBeTruthy();
    expect(el(screen.getByRole('status')).textContent).toBe('1 of 30 shown');
  });
});

describe('Explore cards entry points across Momir, Battle Box, and Play Library', () => {
  it('updates CuratedMomirRoute Explore target as variant switches between Momir, MoJho, and MoJhoSto', () => {
    const onExploreCards = vi.fn();
    render(
      h(CuratedMomirRoute, {
        cards: [makeCreature('mom-1', 'Grizzly Bears', 'MOM')],
        jhoiraCards: [makeSpell('mom-2', 'Lightning Bolt', 'instant')],
        stonehewerCards: [makeEquipment('mom-3', 'Short Sword')],
        name: 'Momir (1 creatures)',
        kind: 'compiled-momir',
        artFor: () => null,
        sources: [],
        selected: null,
        onSource: () => undefined,
        opponent: 'bot',
        onOpponent: () => undefined,
        onExploreCards,
      }),
    );

    fireEvent.click(screen.getByRole('button', { name: 'Explore Momir cards' }));
    expect(onExploreCards).toHaveBeenLastCalledWith('pool:momir');

    fireEvent.click(screen.getByRole('button', { name: 'MoJho' }));
    fireEvent.click(screen.getByRole('button', { name: 'Explore MoJho cards' }));
    expect(onExploreCards).toHaveBeenLastCalledWith('pool:mojho');

    fireEvent.click(screen.getByRole('button', { name: 'MoJhoSto' }));
    fireEvent.click(screen.getByRole('button', { name: 'Explore MoJhoSto cards' }));
    expect(onExploreCards).toHaveBeenLastCalledWith('pool:mojhosto');
  });

  it('calls onExploreCards from BattleBoxRoute with the exact pool:battle-box:<id> stem', () => {
    const onExploreCards = vi.fn();
    const preset = makeBattleBoxPreset(BEN_STARK_BATTLE_BOX_STEM, "Ben Stark's Battle Box", 20);
    render(
      h(BattleBoxRoute, {
        preset,
        lands: BATTLE_BOX_LANDS,
        artFor: () => null,
        sources: [],
        selected: preset.id,
        onSource: () => undefined,
        opponent: 'bot',
        onOpponent: () => undefined,
        onExploreCards,
      }),
    );

    fireEvent.click(screen.getByRole('button', { name: 'Explore cards' }));
    expect(onExploreCards).toHaveBeenCalledWith(`pool:battle-box:${BEN_STARK_BATTLE_BOX_STEM}`);
  });

  it('renders Explore cards on PlayLibrary cards and inside PlayLibraryDetail for Momir and Battle Box', () => {
    const onExploreCards = vi.fn();
    render(
      h(PlayLibrary, {
        snapshot: makeLibrarySnapshot(),
        onLaunch: vi.fn(),
        onExploreCards,
      }),
    );

    // Filter to Quick Modes so Momir Basic, MoJho, MoJhoSto, and Battle Boxes are visible in the grid
    const categories = screen.getByRole('group', { name: 'Categories' });
    fireEvent.click(within(categories).getByRole('button', { name: 'Quick Modes' }));

    // Classic featured MoJhoSto card + Quick Modes cards all expose Explore cards
    const momirCard = el(screen.getByRole('button', { name: /Momir Basic/i })).closest!('.mtg-lib-card')!;
    fireEvent.click(within(momirCard as never).getByRole('button', { name: 'Explore cards' }));
    expect(onExploreCards).toHaveBeenLastCalledWith('pool:momir');

    const taproomCard = el(screen.getByRole('button', { name: /Taproom Battle Box/i })).closest!(
      '.mtg-lib-card',
    )!;
    fireEvent.click(within(taproomCard as never).getByRole('button', { name: 'Explore cards' }));
    expect(onExploreCards).toHaveBeenLastCalledWith(`pool:battle-box:${TAPROOM_BATTLE_BOX_STEM}`);

    const mojhostoArticle = screen.getByRole('article', { name: /MoJhoSto featured setup/i });
    fireEvent.click(within(mojhostoArticle).getByRole('button', { name: 'Explore cards' }));
    expect(onExploreCards).toHaveBeenLastCalledWith('pool:mojhosto');

    // Opening Battle Box detail sheet exposes Explore cards inside the sheet footer
    fireEvent.click(screen.getByRole('button', { name: /Taproom Battle Box/i }));
    const dialog = screen.getByRole('dialog', { name: /Taproom Battle Box details/i });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Explore cards' }));
    expect(onExploreCards).toHaveBeenLastCalledWith(`pool:battle-box:${TAPROOM_BATTLE_BOX_STEM}`);
  });
});

describe('LabApp direct navigation and loading state for #/cards?set=pool:*', () => {
  it('shows a loading state while compiledMomir is fetching, then renders the pool with its art', async () => {
    const momir = makeCompiledMomirFixture();
    let resolveMomirFetch!: (value: unknown) => void;
    const momirPromise = new Promise((resolve) => {
      resolveMomirFetch = resolve;
    });

    vi.stubGlobal(
      'fetch',
      vi.fn((url: string) => {
        if (url === 'compiled-momir.json') return momirPromise;
        return Promise.resolve({
          ok: false,
          status: 404,
          headers: { get: () => 'text/html' },
        });
      }),
    );

    setHash('#/cards?set=pool:mojhosto');
    const { container } = render(
      h(LabApp, {
        cards: EXAMPLE_CARDS,
        compiledMomirUrl: 'compiled-momir.json',
      }),
    );

    expect(screen.getByText(CARDS_POOL_LOADING_TITLE)).toBeTruthy();

    resolveMomirFetch({
      ok: true,
      status: 200,
      headers: { get: () => 'application/json' },
      json: async () => momir,
    });

    await waitFor(() => {
      expect(pageHeadOf(container).textContent ?? '').toContain('MoJhoSto');
      expect(screen.getByText('Grizzly Bears')).toBeTruthy();
      expect(screen.getByText('Lightning Bolt')).toBeTruthy();
      expect(screen.getByText('Short Sword')).toBeTruthy();
    });

    expect(el(screen.getByRole('status')).textContent).toBe('4 of 4 shown');
    const images = screen
      .getAllByRole('img')
      .map((node) => el(node).getAttribute('src'))
      .filter((src): src is string => src !== null);
    expect(images).toContain('https://cards.scryfall.io/art_crop/front/g/r/grizzly.jpg');
    expect(images).toContain('https://cards.scryfall.io/art_crop/front/b/o/bolt.jpg');
    expect(images).toContain('https://cards.scryfall.io/art_crop/front/s/w/sword.jpg');
  });

  it('navigates from PlayLibrary Explore cards into #/cards?set=pool:battle-box:* in LabApp', async () => {
    const battleBox = makeCompiledBattleBoxFixture();
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) => {
        if (url === 'compiled-battle-box.json') {
          return {
            ok: true,
            status: 200,
            headers: { get: (): string => 'application/json' },
            json: async () => battleBox,
          };
        }
        return {
          ok: false,
          status: 404,
          headers: { get: (): string => 'text/html' },
        };
      }),
    );

    setHash('#/play');
    render(
      h(LabApp, {
        cards: EXAMPLE_CARDS,
        compiledBattleBoxUrl: 'compiled-battle-box.json',
      }),
    );

    const categories = await screen.findByRole('group', { name: 'Categories' });
    fireEvent.click(within(categories).getByRole('button', { name: 'Quick Modes' }));

    const taproomBtn = await screen.findByRole('button', { name: /Taproom Battle Box/i });
    const taproomCard = el(taproomBtn).closest!('.mtg-lib-card')!;
    fireEvent.click(within(taproomCard as never).getByRole('button', { name: 'Explore cards' }));

    await waitFor(() => {
      expect(hashSource()?.location.hash).toBe(`#/cards?set=pool%3Abattle-box%3A${TAPROOM_BATTLE_BOX_STEM}`);
      expect(screen.getByText('Coastal Tower')).toBeTruthy();
      expect(el(screen.getByRole('status')).textContent).toBe('30 of 30 shown');
    });
  });
});
