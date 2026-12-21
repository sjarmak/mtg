// @vitest-environment jsdom
import { createElement as h } from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import {
  BASIC_LANDS,
  hasTransformBackFace,
  parseCard,
  transformedBackFaceOf,
  type Card as DslCard,
} from '@mtg/dsl';
import { pendingDecision, reduce, scenario } from '@mtg/kernel';
import {
  artMapsFromCards,
  resolveCardArt,
  withArtMapFallback,
  withNativeInventoryArtFallback,
} from '../../src/lab/art-manifest';
import type { NativeConstructedInventory } from '../../src/lab/native-constructed';
import { CardsRoute } from '../../src/routes/CardsRoute';
import { findInspected } from '../../src/routes/play/inspect';
import { ReadCard } from '../../src/routes/play/full-view';
import { boardPosition } from '../../src/routes/play/position';
import {
  SAVED_GAME_SCHEMA_VERSION,
  exportSavedGameReplayJson,
  readSavedGameRecord,
  saveLocalGameRecord,
} from '../../src/replay/saved-games';

const FRONT_ART_URL = 'https://cards.scryfall.io/art_crop/front/a/a/aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa.jpg';
const BACK_ART_URL = 'https://cards.scryfall.io/art_crop/back/a/a/aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa.jpg';

const HUNTMASTER = parseCard({
  id: 'his-140-huntmaster-of-the-fells',
  name: 'Huntmaster of the Fells',
  rarity: 'mythic',
  set: { code: 'DKA', collectorNumber: 140 },
  kind: 'creature',
  manaCost: { generic: 2, R: 1, G: 1 },
  colors: ['R', 'G'],
  supertypes: [],
  subtypes: ['Human', 'Werewolf'],
  power: 2,
  toughness: 2,
  keywords: [],
  effects: [],
  abilities: [{ kind: 'activated', cost: { mana: { R: 1 } }, transformSelf: true, effects: [] }],
  backFace: {
    kind: 'creature',
    name: 'Ravager of the Fells',
    colors: ['R', 'G'],
    supertypes: [],
    subtypes: ['Werewolf'],
    power: 4,
    toughness: 4,
    keywords: ['trample'],
    effects: [],
    abilities: [],
  },
});

if (!hasTransformBackFace(HUNTMASTER)) {
  throw new Error('Expected Huntmaster of the Fells fixture to have a transform back face');
}
const RAVAGER_BACK: DslCard = transformedBackFaceOf(HUNTMASTER)!;

interface ElementLike {
  readonly querySelector: (selector: string) => ElementLike | null;
  readonly querySelectorAll: (selector: string) => Iterable<ElementLike>;
  readonly getAttribute: (name: string) => string | null;
}

const el = (node: unknown): ElementLike => node as ElementLike;

describe('DFC back-face art resolution end-to-end', () => {
  afterEach(() => {
    (globalThis as { localStorage?: { clear(): void } }).localStorage?.clear();
    cleanup();
  });

  it('resolves front and back face illustrations across withArtMapFallback, copy=1, and transformed faceCard', () => {
    const artById = { [HUNTMASTER.id]: FRONT_ART_URL };
    const backArtById = { [HUNTMASTER.id]: BACK_ART_URL };
    const maps = artMapsFromCards([HUNTMASTER], artById, backArtById)!;
    const artFor = withArtMapFallback(() => null, artById, 'official', maps.artByName, {
      backArtById,
      backArtByName: maps.backArtByName,
      frontNameByBackName: maps.frontNameByBackName,
    });

    expect(artFor(HUNTMASTER, 0)).toEqual({
      src: FRONT_ART_URL,
      alt: 'Huntmaster of the Fells illustration',
      origin: 'official',
      backArt: {
        src: BACK_ART_URL,
        alt: 'Ravager of the Fells illustration',
        origin: 'official',
      },
    });
    expect(artFor(HUNTMASTER, 1)).toEqual({
      src: BACK_ART_URL,
      alt: 'Ravager of the Fells illustration',
      origin: 'official',
    });

    // Transformed permanent has Ravager's name, no backFace, and Huntmaster's id.
    expect(artFor(RAVAGER_BACK, 0)).toEqual({
      src: BACK_ART_URL,
      alt: 'Ravager of the Fells illustration',
      origin: 'official',
      backArt: {
        src: FRONT_ART_URL,
        alt: 'huntmaster of the fells illustration',
        origin: 'official',
      },
    });
    expect(artFor(RAVAGER_BACK, 1)).toEqual({
      src: FRONT_ART_URL,
      alt: 'huntmaster of the fells illustration',
      origin: 'official',
    });

    // Even an id-only map (without name maps) swaps cleanly via companionCard.
    const idOnlyArtFor = withArtMapFallback(() => null, artById, 'official', undefined, {
      backArtById,
    });
    const companionResolved = resolveCardArt(idOnlyArtFor, RAVAGER_BACK, 0, HUNTMASTER);
    expect(companionResolved?.src).toBe(BACK_ART_URL);
    expect(companionResolved?.backArt?.src).toBe(FRONT_ART_URL);
  });

  it('indexes both front and back faces from native-constructed-inventory.json entries', () => {
    const inventory: NativeConstructedInventory = {
      schemaVersion: 1,
      formats: [
        {
          id: 'standard',
          name: 'Standard',
          origin: 'printed',
          startingLife: 20,
          decks: [
            {
              id: 'rg-ramp',
              name: 'RG Ramp',
              native: { kind: 'available', cardIds: [HUNTMASTER.id] },
              cards: [
                {
                  physicalId: 'dka:140:aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',
                  name: 'Huntmaster of the Fells // Ravager of the Fells',
                  count: 4,
                  art: {
                    status: 'available',
                    source: 'scryfall',
                    scryfallId: 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',
                    images: [
                      { face: 0, uris: { art_crop: FRONT_ART_URL } },
                      { face: 1, uris: { art_crop: BACK_ART_URL } },
                    ],
                  },
                },
              ],
            },
          ],
        },
      ],
    };

    const artFor = withNativeInventoryArtFallback(() => null, inventory, 'official');
    const front = artFor(HUNTMASTER, 0);
    expect(front?.src).toBe(FRONT_ART_URL);
    expect(front?.backArt?.src).toBe(BACK_ART_URL);
    expect(artFor(HUNTMASTER, 1)?.src).toBe(BACK_ART_URL);

    const flipped = artFor(RAVAGER_BACK, 0);
    expect(flipped?.src).toBe(BACK_ART_URL);
    expect(flipped?.backArt?.src).toBe(FRONT_ART_URL);
  });

  it('updates battlefield and ReadCard art when Huntmaster of the Fells transforms into Ravager of the Fells', () => {
    const artById = { [HUNTMASTER.id]: FRONT_ART_URL };
    const backArtById = { [HUNTMASTER.id]: BACK_ART_URL };
    const maps = artMapsFromCards([HUNTMASTER], artById, backArtById)!;
    const artFor = withArtMapFallback(() => null, artById, 'official', maps.artByName, {
      backArtById,
      backArtByName: maps.backArtByName,
      frontNameByBackName: maps.frontNameByBackName,
    });

    const baseState = scenario({
      battlefield: [
        { card: HUNTMASTER, controller: 0 },
        { card: BASIC_LANDS[3]!, controller: 0 },
      ],
    }).state;
    const permOid = baseState.battlefield[0]!;

    // Untransformed on battlefield and in ReadCard
    const frontBoard = boardPosition(baseState, 0, ['You', 'Bot'], artFor);
    const frontPerm = frontBoard.you.battlefield.permanents[0]!;
    expect(frontPerm.card.name).toBe('Huntmaster of the Fells');
    expect(frontPerm.art?.src).toBe(FRONT_ART_URL);
    expect(frontPerm.art?.backArt?.src).toBe(BACK_ART_URL);

    const frontInspected = findInspected(frontBoard, String(permOid))!;
    const { container: frontContainer } = render(h(ReadCard, { inspected: frontInspected }));
    const frontRoot = el(frontContainer);
    expect(frontRoot.querySelector('img.mtg-art__image')?.getAttribute('src')).toBe(FRONT_ART_URL);
    fireEvent.click(
      screen.getByRole('button', { name: 'Show Ravager of the Fells face of Huntmaster of the Fells' }),
    );
    expect(frontRoot.querySelector('img.mtg-art__image')?.getAttribute('src')).toBe(BACK_ART_URL);
    cleanup();

    // Transform into Ravager of the Fells in kernel state
    const decision = pendingDecision(baseState)!;
    const activate = decision.options.find((opt) => opt.type === 'activateAbility' && opt.oid === permOid)!;
    const afterActivate = reduce(baseState, activate).state;
    const afterPass0 = reduce(afterActivate, { type: 'passPriority', player: 0 }).state;
    const transformedState = reduce(afterPass0, { type: 'passPriority', player: 1 }).state;

    const backBoard = boardPosition(transformedState, 0, ['You', 'Bot'], artFor);
    const backPerm = backBoard.you.battlefield.permanents[0]!;
    expect(backPerm.card.name).toBe('Ravager of the Fells');
    expect(backPerm.art?.src).toBe(BACK_ART_URL);
    expect(backPerm.art?.backArt?.src).toBe(FRONT_ART_URL);

    const backInspected = findInspected(backBoard, String(permOid))!;
    const { container: backContainer } = render(h(ReadCard, { inspected: backInspected }));
    const backRoot = el(backContainer);
    expect(backRoot.querySelector('img.mtg-art__image')?.getAttribute('src')).toBe(BACK_ART_URL);
    fireEvent.click(
      screen.getByRole('button', { name: 'Show Huntmaster of the Fells face of Ravager of the Fells' }),
    );
    expect(backRoot.querySelector('img.mtg-art__image')?.getAttribute('src')).toBe(FRONT_ART_URL);
  });

  it('shows Ravager of the Fells art when flipping the DFC in #/cards gallery and modal viewer', () => {
    const artById = { [HUNTMASTER.id]: FRONT_ART_URL };
    const backArtById = { [HUNTMASTER.id]: BACK_ART_URL };
    const maps = artMapsFromCards([HUNTMASTER], artById, backArtById)!;
    const artFor = withArtMapFallback(() => null, artById, 'official', maps.artByName, {
      backArtById,
      backArtByName: maps.backArtByName,
      frontNameByBackName: maps.frontNameByBackName,
    });

    const { container } = render(
      h(CardsRoute, {
        cards: [HUNTMASTER],
        artFor,
        route: { mode: 'cards', sub: 'gallery', params: {} },
        onSetParams: () => {},
      }),
    );
    const root = el(container);
    expect(root.querySelector('img.mtg-art__image')?.getAttribute('src')).toBe(FRONT_ART_URL);

    fireEvent.click(
      screen.getByRole('button', { name: 'Show Ravager of the Fells face of Huntmaster of the Fells' }),
    );
    expect(root.querySelector('img.mtg-art__image')?.getAttribute('src')).toBe(BACK_ART_URL);

    // Clicking the card opens the cardpeek modal keeping Ravager's back-face art.
    fireEvent.click(screen.getByRole('button', { name: /^Ravager of the Fells/ }));
    const peekImages = Array.from(root.querySelectorAll('.mtg-cardpeek img.mtg-art__image')).map((img) =>
      img.getAttribute('src'),
    );
    expect(peekImages).toContain(BACK_ART_URL);
  });

  it('persists and exports backArtById on SavedGameRecord for replay fidelity', () => {
    const recordId = 'dfc-replay-art-test';
    saveLocalGameRecord({
      schemaVersion: SAVED_GAME_SCHEMA_VERSION,
      id: recordId,
      setup: {
        seed: 'historical-dfc-test',
        decks: [
          { name: 'Wolves', cards: [HUNTMASTER] },
          { name: 'Mirror', cards: [HUNTMASTER] },
        ],
      },
      seed: 'historical-dfc-test',
      choices: [],
      setCode: 'DKA',
      format: 'constructed',
      timestamp: '2026-12-20T00:00:00.000Z',
      result: null,
      viewer: 0,
      names: ['You', 'Bot'],
      botPolicy: 'greedy',
      turns: 1,
      decisions: 0,
      status: 'saved',
      artById: { [HUNTMASTER.id]: FRONT_ART_URL },
      backArtById: { [HUNTMASTER.id]: BACK_ART_URL },
    });

    const loaded = readSavedGameRecord(recordId);
    expect(loaded?.artById?.[HUNTMASTER.id]).toBe(FRONT_ART_URL);
    expect(loaded?.backArtById?.[HUNTMASTER.id]).toBe(BACK_ART_URL);

    const exported = JSON.parse(exportSavedGameReplayJson(loaded!)) as {
      record?: { artById?: Record<string, string>; backArtById?: Record<string, string> };
    };
    expect(exported.record?.backArtById?.[HUNTMASTER.id]).toBe(BACK_ART_URL);
  });
});
