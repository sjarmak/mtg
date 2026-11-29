/**
 * The browser entry for `./sample-hand.browser.test.ts`: the printed Limited
 * builder, mounted live, on the first twenty-three M11 printings with seventeen
 * Plains and the committed M11 role file, so the sample hand, its printed
 * castability reading and the role counts are all the real components.
 *
 * Built through `packages/ui/vite.config.ts` by `../support/live-page.ts`.
 */
import { createElement as h, useState } from 'react';
import { validatePrintedCardRoles } from '@mtg/draft-export';
import { addPhysicalCard, cutPhysicalCard, validateLimitedDeck } from '@mtg/limited';
import type { LimitedDeck } from '@mtg/limited';
import { parsePrintedCardCatalog } from '@mtg/printed-card';
import type { PrintedCardCatalogEntry } from '@mtg/printed-card';
import catalogJson from '../../../data/data/m11/m11-printed-catalog-v1.json';
import rolesJson from '../../../data/data/m11/card-roles-v1.json';
import { PrintedCardFace } from '../../src/card/PrintedCardFace';
import { mount } from '../../src/mount';
import { PhysicalLimitedBuilder } from '../../src/routes/play/SealedBuilder';
import type { LimitedCardPresentation } from '../../src/routes/play/SealedBuilder';

const catalog = parsePrintedCardCatalog(catalogJson);
const roles = validatePrintedCardRoles(rolesJson, [{ code: 'M11', catalog }]);
const cards = catalog.cards.slice(0, 23);

const presentation: LimitedCardPresentation<PrintedCardCatalogEntry> = {
  nameOf: (card) => card.name,
  groupingFactsOf: (card) => ({
    name: card.name,
    manaValue: card.manaValue,
    colorIdentity: card.colorIdentity.join(''),
    typeLine: card.typeLine,
    rarity: null,
  }),
  manaCostOf: (card) => card.manaCost,
  renderFace: (card, options) => h(PrintedCardFace, { ...options, card }),
};

function initialDeck(): LimitedDeck<PrintedCardCatalogEntry> {
  const pool = cards.map((card) => ({
    physicalId: card.physicalId,
    payload: card,
    facts: {
      name: card.name,
      colors: card.colors,
      manaValue: card.manaValue,
      type: 'creature' as const,
      score: 1,
    },
  }));
  return {
    pool,
    selectedPhysicalIds: pool.map((card) => card.physicalId),
    basics: { Plains: 17, Island: 0, Swamp: 0, Mountain: 0, Forest: 0 },
    minimumDeckSize: 40,
    suggestedBasicLands: 17,
  };
}

function SampleHandRig(): ReturnType<typeof PhysicalLimitedBuilder<PrintedCardCatalogEntry>> {
  const [deck, setDeck] = useState(initialDeck);
  return h(PhysicalLimitedBuilder<PrintedCardCatalogEntry>, {
    physicalDeck: deck,
    report: validateLimitedDeck(deck),
    presentation,
    printingOf: (card) => card,
    cardRoles: roles,
    onToggle: (physicalId) =>
      setDeck((current) =>
        current.selectedPhysicalIds.includes(physicalId)
          ? cutPhysicalCard(current, physicalId)
          : addPhysicalCard(current, physicalId),
      ),
    onSuggest: (): void => undefined,
    onClear: (): void => undefined,
    onAdjustBasic: (): void => undefined,
    onSuggestBasics: (): void => undefined,
    onPlay: (): void => undefined,
    seed: 'm11/sealed/sample-hand-rig',
    contextNote: '23 physical cards · M11',
    poolLabel: 'Sealed pool',
    title: 'M11 sealed',
  });
}

mount(
  'root',
  h('div', { className: 'mtg-shell' }, h('main', { className: 'mtg-shell__main' }, h(SampleHandRig))),
);
