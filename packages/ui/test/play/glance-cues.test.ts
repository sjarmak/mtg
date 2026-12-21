// @vitest-environment jsdom
import { createElement } from 'react';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { EXAMPLE_CARDS, parseCard } from '@mtg/dsl';
import type { Card } from '@mtg/dsl';
import { Battlefield } from '../../src/board/Battlefield';
import { Hand } from '../../src/board/Hand';
import { GLANCE_CUES_READOUT_LABEL, MAX_GLANCE_CUES, glanceCuesFor } from '../../src/board/glance-cues';
import { PlayContextRail } from '../../src/routes/play/PlayRail';

afterEach(cleanup);

const FLYER = parseCard({
  kind: 'creature',
  id: 'tst-sky-drake',
  name: 'Sky Drake',
  rarity: 'common',
  set: { code: 'TST', collectorNumber: 1 },
  manaCost: { generic: 2, U: 1 },
  colors: ['U'],
  power: 2,
  toughness: 2,
  subtypes: ['Drake'],
  keywords: ['flying'],
  abilities: [],
});

const KEYWORD_SOUP = parseCard({
  kind: 'creature',
  id: 'tst-seraph',
  name: 'Crown Seraph',
  rarity: 'mythic',
  set: { code: 'TST', collectorNumber: 2 },
  manaCost: { generic: 3, W: 2 },
  colors: ['W'],
  power: 5,
  toughness: 5,
  subtypes: ['Angel'],
  keywords: ['flying', 'firstStrike', 'lifelink', 'vigilance'],
  abilities: [],
});

const FLASH_TRICK = parseCard({
  kind: 'creature',
  id: 'tst-ambush-wolf',
  name: 'Ambush Wolf',
  rarity: 'uncommon',
  set: { code: 'TST', collectorNumber: 3 },
  manaCost: { generic: 2, G: 1 },
  colors: ['G'],
  power: 3,
  toughness: 2,
  subtypes: ['Wolf'],
  keywords: ['reach'],
  keywordAbilities: [{ kind: 'flash' }],
  abilities: [],
});

const SAGA = parseCard({
  kind: 'enchantment',
  id: 'tst-history',
  name: 'Song of Heroes',
  rarity: 'rare',
  set: { code: 'TST', collectorNumber: 4 },
  manaCost: { generic: 1, W: 2 },
  colors: ['W'],
  subtypes: ['Saga'],
  keywords: [],
  abilities: [
    {
      kind: 'triggered',
      condition: 'structured',
      event: { kind: 'chapter', chapters: [1] },
      effects: [{ kind: 'gainLife', amount: 2, target: { kind: 'noTarget' } }],
    },
    {
      kind: 'triggered',
      condition: 'structured',
      event: { kind: 'chapter', chapters: [2] },
      effects: [{ kind: 'scry', count: 2 }],
    },
    {
      kind: 'triggered',
      condition: 'structured',
      event: { kind: 'chapter', chapters: [3] },
      effects: [{ kind: 'gainLife', amount: 4, target: { kind: 'noTarget' } }],
    },
  ],
});

const LAND = parseCard({
  kind: 'land',
  id: 'tst-plains',
  name: 'Plains',
  rarity: 'common',
  set: { code: 'TST', collectorNumber: 5 },
  supertypes: ['basic'],
  basicLandType: 'Plains',
  producesMana: ['W'],
  abilities: [],
});

const EXAMPLE_TRAMPLER = EXAMPLE_CARDS.find(
  (card) => card.kind === 'creature' && card.keywords.includes('trample'),
);
if (EXAMPLE_TRAMPLER === undefined || EXAMPLE_TRAMPLER.kind !== 'creature') {
  throw new Error('the examples hold no creature with trample');
}
const TRAMPLER: Card = { ...EXAMPLE_TRAMPLER, keywords: ['trample'] };

describe('minimal glanceable board and hand cues', () => {
  it('shows flying and next Saga chapter cues with readable seat-neutral tap labels', () => {
    const flyCues = glanceCuesFor({ card: FLYER, zone: 'play' });
    expect(flyCues).toHaveLength(1);
    expect(flyCues[0]?.badge).toBe('Fly');
    expect(flyCues[0]?.label).toContain('Flying');

    const sagaAtOne = glanceCuesFor({ card: SAGA, zone: 'play', lore: 1 });
    expect(sagaAtOne).toHaveLength(1);
    expect(sagaAtOne[0]?.badge).toBe('Next II');
    expect(sagaAtOne[0]?.label).toContain('Next Saga chapter: II of III');

    const sagaAtFinal = glanceCuesFor({ card: SAGA, zone: 'play', lore: 3 });
    expect(sagaAtFinal).toHaveLength(1);
    expect(sagaAtFinal[0]?.badge).toBe('Final III');
    expect(sagaAtFinal[0]?.label).toContain('Final Saga chapter');

    const sagaInHand = glanceCuesFor({ card: SAGA, zone: 'hand' });
    expect(sagaInHand[0]?.badge).toBe('Saga');

    // All cue labels must stay seat-neutral (zero second-person pronouns).
    for (const cue of [...flyCues, ...sagaAtOne, ...sagaAtFinal, ...sagaInHand]) {
      expect(cue.label).not.toMatch(/\b(you|your|yours)\b/i);
    }
  });

  it('strictly caps visible cues at 2 to prevent battlefield clutter while keeping overflow in the tap label', () => {
    const cues = glanceCuesFor({ card: KEYWORD_SOUP, zone: 'play' });
    expect(cues).toHaveLength(MAX_GLANCE_CUES);
    expect(cues.map((cue) => cue.badge)).toEqual(['Fly', 'FS']);
    expect(cues[1]?.label).toContain('Also: Lifelink, Vigilance.');
  });

  it('extracts flying and next Saga chapter cues from printed card frames too', () => {
    const printedDummy = parseCard({
      kind: 'creature',
      id: 'prt-angel',
      name: 'Serra Angel',
      rarity: 'uncommon',
      set: { code: 'TST', collectorNumber: 9 },
      manaCost: { generic: 3, W: 2 },
      colors: ['W'],
      power: 4,
      toughness: 4,
      subtypes: ['Angel'],
      keywords: [],
      abilities: [],
    });
    const cues = glanceCuesFor({
      card: printedDummy,
      zone: 'play',
      art: {
        src: 'about:blank',
        alt: 'Serra Angel illustration',
        printedFrame: {
          physicalId: 'prt-angel',
          position: 0,
          name: 'Serra Angel',
          manaCost: '{3}{W}{W}',
          typeLine: 'Creature — Angel',
          oracleText: 'Flying, vigilance',
          power: '4',
          toughness: '4',
          loyalty: null,
        },
      },
    });
    expect(cues.map((cue) => cue.badge)).toEqual(['Fly', 'Vig']);
  });

  it('renders cues on Battlefield and Hand slots without cluttering lands, and pairs tap labels in PlayRail', () => {
    const { container } = render(
      createElement(
        'div',
        null,
        createElement(Battlefield, {
          label: 'Battlefield',
          permanents: [
            { key: 'p-fly', card: FLYER },
            { key: 'p-saga', card: SAGA, lore: 1 },
            { key: 'p-land', card: LAND },
          ],
        }),
        createElement(Hand, {
          label: 'Hand',
          cards: [{ key: 'h-wolf', card: FLASH_TRICK }],
        }),
      ),
    );
    const root = container as unknown as {
      querySelector(selector: string): { readonly textContent: string | null } | null;
    };
    expect(
      root.querySelector('[data-permanent-key="p-fly"] .mtg-cue[data-cue="kw-flying"]')?.textContent,
    ).toBe('Fly');
    expect(
      root.querySelector('[data-permanent-key="p-saga"] .mtg-cue[data-cue="saga-next"]')?.textContent,
    ).toBe('Next II');
    expect(root.querySelector('[data-permanent-key="p-land"] .mtg-slot__cues')).toBeNull();
    expect(
      root.querySelector('[data-permanent-key="h-wolf"] .mtg-cue[data-cue="kw-flash"]')?.textContent,
    ).toBe('Flash');

    // Inspecting the Saga in PlayRail pairs readable tap labels beside ReadCard without replacing FullCardView.
    cleanup();
    render(
      createElement(PlayContextRail, {
        entries: [],
        history: null,
        inspected: { key: 'p-saga', card: SAGA, art: null, zone: 'play', lore: 1 },
        reveal: 'p-saga',
      }),
    );
    const readout = screen.getByRole('list', { name: GLANCE_CUES_READOUT_LABEL }) as unknown as {
      readonly textContent: string | null;
    };
    expect(readout.textContent).toContain('Next II');
    expect(readout.textContent).toContain('Next Saga chapter: II of III');
  });

  it('spells out Trample in full instead of truncating to Tramp on compact hand and play pills', () => {
    const handCues = glanceCuesFor({ card: TRAMPLER, zone: 'hand' });
    const playCues = glanceCuesFor({ card: TRAMPLER, zone: 'play' });
    expect(handCues[0]?.badge).toBe('Trample');
    expect(playCues[0]?.badge).toBe('Trample');

    const { container } = render(
      createElement(
        'div',
        null,
        createElement(Hand, {
          label: 'Hand',
          cards: [{ key: 'h-ram', card: TRAMPLER }],
        }),
        createElement(Battlefield, {
          label: 'Battlefield',
          permanents: [{ key: 'p-ram', card: TRAMPLER }],
        }),
      ),
    );
    const root = container as unknown as {
      querySelector(selector: string): { readonly textContent: string | null } | null;
    };
    expect(
      root.querySelector('[data-permanent-key="h-ram"] .mtg-cue[data-cue="kw-trample"]')?.textContent,
    ).toBe('Trample');
    expect(
      root.querySelector('[data-permanent-key="p-ram"] .mtg-cue[data-cue="kw-trample"]')?.textContent,
    ).toBe('Trample');
  });
});
