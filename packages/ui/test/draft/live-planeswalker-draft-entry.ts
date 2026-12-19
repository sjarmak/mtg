/**
 * Live DraftPack host with a three-ability planeswalker (Liliana Vess) beside
 * ordinary pack cards, plus an optional `?printed` query for a printed-card
 * three-ability planeswalker (Liliana of the Veil) from the pinned Legacy Cube
 * catalog. Used by `./pack-planeswalker-phone.browser.test.ts` (#488).
 */
import { createElement as h, useState } from 'react';
import type { ReactElement } from 'react';
import { EXAMPLE_CARDS, parseCard } from '@mtg/dsl';
import type { Card as DslCard } from '@mtg/dsl';
import type { HumanDraftChoice, HumanDraftProgress } from '@mtg/draft-export';
import { parsePrintedCardCatalog } from '@mtg/printed-card';
import type { PrintedCardCatalogEntry } from '@mtg/printed-card';
import catalogJson from '../../../data/data/legacy-cube-2021-card-catalog-v1.json';
import { mount } from '../../src/mount';
import { Shell } from '../../src/app/Shell';
import { PrintedCardFace } from '../../src/card/PrintedCardFace';
import { DraftPack, DraftPackSurface } from '../../src/routes/draft/DraftPack';
import type { DraftCardPresentation } from '../../src/routes/draft/DraftPack';

const FREE_COST = {
  mana: { generic: 0, W: 0, U: 0, B: 0, R: 0, G: 0, hasX: false },
  tapSelf: false,
  sacrificeSelf: false,
};

const LILIANA_VESS: DslCard = parseCard({
  id: 'm11-102',
  name: 'Liliana Vess',
  rarity: 'mythic',
  set: { code: 'M11', collectorNumber: 102 },
  colors: ['B'],
  supertypes: ['legendary'],
  subtypes: ['Liliana'],
  keywords: [],
  effects: [],
  abilities: [
    {
      kind: 'activated',
      cost: FREE_COST,
      effects: [{ kind: 'discardCards', count: 1, target: { kind: 'targetPlayer' } }],
      loyaltyCost: 1,
    },
    {
      kind: 'activated',
      cost: FREE_COST,
      effects: [{ kind: 'searchLibrary', filter: {}, destination: 'libraryTop', count: 1 }],
      loyaltyCost: -2,
    },
    {
      kind: 'activated',
      cost: FREE_COST,
      effects: [
        {
          kind: 'returnFromGraveyard',
          scope: 'creatureCardsInAllGraveyards',
          control: 'you',
          target: { kind: 'noTarget' },
        },
      ],
      loyaltyCost: -8,
    },
  ],
  costReduction: null,
  kind: 'planeswalker',
  manaCost: { generic: 3, W: 0, U: 0, B: 2, R: 0, G: 0, hasX: false },
  startingLoyalty: 5,
});

const ART_CROP =
  'data:image/svg+xml,' +
  encodeURIComponent(
    '<svg xmlns="http://www.w3.org/2000/svg" width="626" height="457" viewBox="0 0 626 457"><rect width="626" height="457" fill="#2a2135"/></svg>',
  );

const printedMode = new URLSearchParams(
  (globalThis as { readonly location?: { readonly search: string } }).location?.search,
).has('printed');

const dslCards: readonly DslCard[] = [LILIANA_VESS, ...EXAMPLE_CARDS.slice(0, 12)];

const catalog = parsePrintedCardCatalog(catalogJson);
const printedLiliana = catalog.cards.find((card) => card.name === 'Liliana of the Veil');
if (printedLiliana === undefined) throw new Error('missing Liliana of the Veil in catalog');
const withArt = (card: PrintedCardCatalogEntry): PrintedCardCatalogEntry => ({
  ...card,
  art:
    card.art.status === 'missing'
      ? card.art
      : {
          ...card.art,
          images: card.art.images.map((image) => ({
            ...image,
            uris: { art_crop: ART_CROP },
          })),
        },
});
const printedCards: readonly PrintedCardCatalogEntry[] = [
  withArt(printedLiliana),
  ...catalog.cards
    .filter((card) => card.physicalId !== printedLiliana.physicalId)
    .slice(0, 12)
    .map(withArt),
];

const printedPresentation: DraftCardPresentation<PrintedCardCatalogEntry> = {
  keyOf: (card) => card.physicalId,
  nameOf: (card) => card.name,
  groupingFactsOf: (card) => ({
    name: card.name,
    manaValue: card.manaValue,
    colorIdentity: card.colorIdentity.join(''),
    typeLine: card.typeLine,
    rarity: null,
  }),
  stripFactsOf: (card, key) => ({
    key,
    name: card.name,
    manaCost: card.manaCost,
    colorIdentity: card.colorIdentity.join(''),
    copies: 1,
  }),
  orderPack: (cards) => cards.map((card, index) => ({ card, index })),
  renderFace: (card, options) => h(PrintedCardFace, { ...options, card }),
};

function DslHost(): ReactElement {
  const [pool] = useState<readonly DslCard[]>([]);
  const next: HumanDraftChoice = {
    round: 1,
    pickNumber: 1,
    packSize: dslCards.length,
    openedBy: 0,
    cards: dslCards,
  };
  const draft: HumanDraftProgress = {
    seed: 'ui/mobile-draft-planeswalker-488',
    humanSeat: 0,
    picks: [],
    seats: [],
    rounds: 3,
    directions: [],
    ratings: [],
    botPolicy: 'native-deck-conditioned/v1',
    nextPick: next,
    result: null,
  };
  return h(DraftPack, {
    draft,
    next,
    pool,
    artFor: () => ({ src: ART_CROP, alt: 'Fixture art' }),
    onPick: () => undefined,
    onNewDraft: () => undefined,
  });
}

function PrintedHost(): ReactElement {
  return h(DraftPackSurface<PrintedCardCatalogEntry>, {
    draft: { picks: [] },
    next: {
      round: 1,
      pickNumber: 1,
      packSize: printedCards.length,
      cards: printedCards,
    },
    pool: [],
    presentation: printedPresentation,
    onPick: () => undefined,
    onNewDraft: () => undefined,
  });
}

mount(
  'root',
  h(Shell, {
    mode: 'play',
    sub: 'draft',
    onSelectMode: () => undefined,
    title: 'MTG Lab',
    children: printedMode ? h(PrintedHost) : h(DslHost),
  }),
);
