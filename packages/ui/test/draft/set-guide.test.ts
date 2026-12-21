// @vitest-environment jsdom
import { createElement as h } from 'react';
import type { ReactElement } from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { parseCard } from '@mtg/dsl';
import { DraftPackSurface } from '../../src/routes/draft/DraftPack';
import type { DraftCardPresentation } from '../../src/routes/draft/DraftPack';
import { DraftChooser } from '../../src/routes/draft/DraftChooser';
import { buildDslSetGuide, buildSetGuide } from '../../src/routes/draft/set-guide';
import type { SetGuideCardInput } from '../../src/routes/draft/set-guide';

afterEach(() => {
  cleanup();
  localStorage.clear();
});

function sampleCard(
  overrides: Partial<SetGuideCardInput> & { readonly id: string; readonly name: string },
): SetGuideCardInput {
  return {
    rarity: 'common',
    colorIdentity: 'W',
    manaCost: '{1}{W}',
    manaValue: 2,
    typeLine: 'Creature — Human',
    oracleText: '',
    isLand: false,
    rating: null,
    ...overrides,
  };
}

function buildSampleSet(withRatings: boolean): readonly SetGuideCardInput[] {
  const source = '17lands measured human play';
  const r = (value: number) => (withRatings ? { value, source } : null);
  const cards: SetGuideCardInput[] = [
    sampleCard({
      id: 'wu-1',
      name: 'Skyguard Captain',
      rarity: 'uncommon',
      colorIdentity: 'WU',
      manaCost: '{1}{W}{U}',
      manaValue: 3,
      oracleText:
        'Flying\nProwess (Whenever you cast a noncreature spell, this creature gets +1/+1 until end of turn.)',
      rating: r(4.1),
    }),
    sampleCard({
      id: 'wu-2',
      name: 'Windspire Tactician',
      rarity: 'uncommon',
      colorIdentity: 'WU',
      manaCost: '{2}{W}{U}',
      manaValue: 4,
      oracleText: 'Flying\nProwess',
      rating: r(3.7),
    }),
    sampleCard({
      id: 'bg-1',
      name: 'Rotwood Scavenger',
      rarity: 'uncommon',
      colorIdentity: 'BG',
      manaCost: '{2}{B}{G}',
      manaValue: 4,
      oracleText: 'Delve (Each card you exile from your graveyard while casting this spell pays for {1}.)',
      rating: r(4.0),
    }),
    sampleCard({
      id: 'rw-1',
      name: 'Vanguard Striker',
      rarity: 'uncommon',
      colorIdentity: 'RW',
      manaCost: '{R}{W}',
      manaValue: 2,
      oracleText:
        'Raid — When Vanguard Striker enters, if you attacked this turn, create a 1/1 Warrior token.',
      rating: r(3.9),
    }),
    sampleCard({
      id: 'bomb-1',
      name: 'Apex Skybreaker',
      rarity: 'mythic',
      colorIdentity: 'U',
      manaCost: '{4}{U}{U}',
      manaValue: 6,
      oracleText: 'Flying\nDelve',
      rating: r(4.8),
    }),
    sampleCard({
      id: 'raid-2',
      name: 'Borderland Raider',
      rarity: 'common',
      colorIdentity: 'R',
      manaCost: '{2}{R}',
      manaValue: 3,
      oracleText: 'Raid — This enters with a +1/+1 counter if you attacked this turn.',
      rating: r(3.1),
    }),
  ];
  // Pad with enough commons to test non-sparse behavior when ratings are present
  for (let i = 0; i < 60; i += 1) {
    cards.push(
      sampleCard({
        id: `pad-${String(i)}`,
        name: `Set Filler ${String(i)}`,
        colorIdentity: ['W', 'U', 'B', 'R', 'G'][i % 5]!,
        oracleText: i % 3 === 0 ? 'Morph {3}{W}' : '',
        rating: r(2.6),
      }),
    );
  }
  return cards;
}

describe('buildSetGuide', () => {
  it('synthesizes archetypes, signature mechanics, and key pulls with honest measured-play attribution', () => {
    const guide = buildSetGuide('Khans Sample', 'KTK', buildSampleSet(true));
    expect(guide.evidenceKind).toBe('measured');
    expect(guide.sparse).toBe(false);
    expect(guide.sparseNote).toBeNull();
    expect(guide.evidenceBadge).toContain('17lands measured human play');
    expect(guide.evidenceBadge).toContain('heuristic');

    const wu = guide.archetypes.find((arch) => arch.colors === 'WU');
    expect(wu).toBeDefined();
    expect(wu?.signposts).toContain('Skyguard Captain');
    expect(wu?.heuristic).toBe(true);

    const morph = guide.mechanics.find((mech) => mech.name === 'Morph');
    const prowess = guide.mechanics.find((mech) => mech.name === 'Prowess');
    expect(morph?.count).toBeGreaterThanOrEqual(2);
    expect(prowess?.summary).toContain('noncreature spell');

    expect(guide.keyPulls[0]?.name).toBe('Apex Skybreaker');
    expect(guide.keyPulls[0]?.value).toBe(4.8);
  });

  it('labels unranked and sparse sets honestly without inventing ratings', () => {
    const smallUnranked = buildSampleSet(false).slice(0, 8);
    const guide = buildSetGuide('Sparse Sample', 'TST', smallUnranked);
    expect(guide.evidenceKind).toBe('unranked');
    expect(guide.sparse).toBe(true);
    expect(guide.sparseNote).toContain('Sparse evidence');
    expect(guide.evidenceBadge).toContain('no format ratings staged');
    expect(guide.keyPulls[0]?.value).toBeNull();
    expect(guide.keyPulls[0]?.reason).toContain('Unranked');
  });

  it('uses power-4-or-greater text for Ferocious instead of capturing Flash reminder text', () => {
    const cards: readonly SetGuideCardInput[] = [
      sampleCard({
        id: 'ktk-1',
        name: 'Savage Punch',
        colorIdentity: 'G',
        manaCost: '{1}{G}',
        typeLine: 'Sorcery',
        oracleText:
          'Target creature gets +2/+2 until end of turn. Ferocious — If you control a creature with power 4 or greater, it gets +2/+2 and fights.',
      }),
      sampleCard({
        id: 'ktk-2',
        name: 'Temur Sabretooth',
        colorIdentity: 'G',
        manaCost: '{2}{G}',
        typeLine: 'Creature — Bear',
        oracleText:
          'Ferocious — If you control a creature with power 4 or greater, you may cast this spell as though it had flash. (You may cast it any time you could cast an instant.)',
      }),
    ];
    const guide = buildSetGuide('Khans of Tarkir', 'KTK', cards);
    const ferocious = guide.mechanics.find((mech) => mech.name === 'Ferocious');
    expect(ferocious).toBeDefined();
    expect(ferocious?.summary).toContain('power 4 or greater');
    expect(ferocious?.summary).not.toContain('any time you could cast an instant');
  });

  it('detects 3-color wedge archetypes from DSL cards such as Khans of Tarkir clans', () => {
    const wedge = (
      id: string,
      name: string,
      colors: readonly ('W' | 'U' | 'B' | 'R' | 'G')[],
      manaCost: Record<string, number>,
    ) =>
      parseCard({
        id,
        name,
        kind: 'creature',
        rarity: 'uncommon',
        set: { code: 'KTK', collectorNumber: 1 },
        manaCost,
        colors: [...colors],
        power: 3,
        toughness: 3,
      });

    const dslCards = [
      wedge('abzan-1', 'Abzan Guide', ['W', 'B', 'G'], { generic: 3, W: 1, B: 1, G: 1 }),
      wedge('abzan-2', 'Siege Rhino', ['W', 'B', 'G'], { generic: 1, W: 1, B: 1, G: 1 }),
      wedge('jeskai-1', 'Mantis Rider', ['W', 'U', 'R'], { U: 1, R: 1, W: 1 }),
      wedge('jeskai-2', 'Warden of the Eye', ['W', 'U', 'R'], { generic: 2, U: 1, R: 1, W: 1 }),
      wedge('sultai-1', 'Sultai Soothsayer', ['U', 'B', 'G'], { generic: 2, B: 1, G: 1, U: 1 }),
      wedge('sultai-2', 'Rakshasa Vizier', ['U', 'B', 'G'], { generic: 2, B: 1, G: 1, U: 1 }),
      wedge('mardu-1', 'Crackling Doom', ['W', 'B', 'R'], { R: 1, W: 1, B: 1 }),
      wedge('mardu-2', 'Ponyback Brigade', ['W', 'B', 'R'], { generic: 3, R: 1, W: 1, B: 1 }),
      wedge('temur-1', 'Savage Knuckleblade', ['U', 'R', 'G'], { G: 1, U: 1, R: 1 }),
      wedge('temur-2', 'Bear Companion', ['U', 'R', 'G'], { generic: 2, G: 1, U: 1, R: 1 }),
    ];

    const guide = buildDslSetGuide('Khans of Tarkir', dslCards);

    expect(guide.sparseNote ?? '').not.toContain('No multicolor signpost pairs');
    const keys = guide.archetypes.map((arch) => arch.colors);
    expect(keys).toEqual(expect.arrayContaining(['WBG', 'WUR', 'UBG', 'WBR', 'URG']));
    const abzan = guide.archetypes.find((arch) => arch.colors === 'WBG');
    expect(abzan?.label).toContain('Abzan');
    expect(abzan?.signposts).toContain('Abzan Guide');
  });
});

function stringPresentation(): DraftCardPresentation<string> {
  return {
    keyOf: (card) => card,
    nameOf: (card) => card,
    groupingFactsOf: (card) => ({
      name: card,
      manaValue: 2,
      colorIdentity: 'W',
      typeLine: 'Creature',
      rarity: 'common',
    }),
    stripFactsOf: (card, key) => ({ key, name: card, manaCost: '{1}{W}', colorIdentity: 'W', copies: 1 }),
    orderPack: (cards) => cards.map((card, index) => ({ card, index })),
    renderFace: (card, options): ReactElement =>
      h('button', { key: options.key ?? card, onClick: options.onSelect, type: 'button' }, card),
  };
}

describe('SetGuideSheet integration', () => {
  it('opens mid-pack during Draft and closes back to the exact pick and selection without losing state', () => {
    const guide = buildSetGuide('Khans Sample', 'KTK', buildSampleSet(true));
    render(
      h(DraftPackSurface<string>, {
        draft: { picks: { length: 1 } },
        next: { round: 1, pickNumber: 2, packSize: 3, cards: ['Card Alpha', 'Card Beta', 'Card Gamma'] },
        pool: ['First Pick'],
        onPick: (): void => undefined,
        onNewDraft: (): void => undefined,
        presentation: stringPresentation(),
        setGuide: guide,
      }),
    );

    const pack = screen.getByRole('group', { name: 'Draft pack 1, pick 2' });
    fireEvent.click(within(pack).getByRole('button', { name: 'Card Beta' }));
    expect(screen.getByRole('button', { name: 'Pick Card Beta' })).toBeTruthy();

    // Open Set Guide mid-pack
    fireEvent.click(screen.getByRole('button', { name: 'Set guide' }));
    const dialog = screen.getByRole('dialog', { name: 'Khans Sample Set Guide' });
    expect(within(dialog).getByText('Supported archetypes')).toBeTruthy();
    expect(within(dialog).getByText('Signature mechanics')).toBeTruthy();
    expect(within(dialog).getByText('Key pulls')).toBeTruthy();

    // Close via Escape and verify pick + selection are intact
    fireEvent.keyDown(dialog, { key: 'Escape' });
    expect(screen.queryByRole('dialog', { name: 'Khans Sample Set Guide' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Pick Card Beta' })).toBeTruthy();
    expect(screen.getByRole('group', { name: 'Draft pack 1, pick 2' })).toBeTruthy();
  });

  it('opens and closes from DraftChooser on the set page before starting a draft', () => {
    const guide = buildSetGuide('Khans Sample', 'KTK', buildSampleSet(true));
    render(
      h(DraftChooser, {
        onNew: (): void => undefined,
        setGuide: guide,
      }),
    );

    fireEvent.click(screen.getByRole('button', { name: 'Set guide' }));
    const dialog = screen.getByRole('dialog', { name: 'Khans Sample Set Guide' });
    expect(within(dialog).getByText('Apex Skybreaker')).toBeTruthy();

    fireEvent.click(within(dialog).getByRole('button', { name: 'Close' }));
    expect(screen.queryByRole('dialog', { name: 'Khans Sample Set Guide' })).toBeNull();
  });
});
