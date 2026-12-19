/**
 * Live browser entry for `./swap-compare.browser.test.ts`: mounts
 * `PhysicalLimitedBuilder` on a real 40-card RTR Sealed build (with an unchosen
 * tapped Gate available in the pool) and wires atomic `onApplySwap`.
 */
import { createElement as h, useState } from 'react';
import { preparePrintedLimitedFormat } from '@mtg/draft-export';
import type { PreparedPrintedLimitedFormat, PrintedBoosterPayload } from '@mtg/draft-export';
import {
  addBasic,
  addPhysicalCard,
  cutBasic,
  cutPhysicalCard,
  prepareLimitedDeck,
  validateLimitedDeck,
} from '@mtg/limited';
import type { LimitedDeck } from '@mtg/limited';
import rtrCatalogJson from '../../../data/data/rtr/rtr-printed-catalog-v1.json';
import rtrFormatJson from '../../../data/data/rtr/rtr-limited-format-v1.json';
import { PrintedCardFace } from '../../src/card/PrintedCardFace';
import { mount } from '../../src/mount';
import { sha256Text } from '../../src/routes/analysis/calibration-read';
import { PhysicalLimitedBuilder } from '../../src/routes/play/SealedBuilder';
import type { LimitedCardPresentation } from '../../src/routes/play/SealedBuilder';
import { suggestPrintedDeck } from '../../src/routes/printed/deck-evaluation';
import { printedLimitedFacts } from '../../src/routes/printed/limited-facts';

const presentation: LimitedCardPresentation<PrintedBoosterPayload> = {
  nameOf: (payload) => payload.printing.name,
  groupingFactsOf: (payload) => ({
    name: payload.printing.name,
    manaValue: payload.printing.manaValue,
    colorIdentity: payload.printing.colorIdentity.join(''),
    typeLine: payload.printing.typeLine,
    rarity: null,
  }),
  manaCostOf: (payload) => payload.printing.manaCost,
  renderFace: (payload, options) => h(PrintedCardFace, { ...options, card: payload.printing }),
};

function findDeckWithUnchosenGate(prepared: PreparedPrintedLimitedFormat): {
  readonly deck: LimitedDeck<PrintedBoosterPayload>;
  readonly seed: string;
} {
  for (let s = 1; s <= 40; s += 1) {
    const seed = `rtr-sealed-swap-test-${String(s)}`;
    const pool = prepared.openSealedPool(seed).cards;
    const raw = prepareLimitedDeck(pool, (card) => printedLimitedFacts(card.payload.printing));
    const suggested = suggestPrintedDeck(raw);
    const selected = new Set(suggested.selectedPhysicalIds);
    const unchosenGate = suggested.pool.find(
      (entry) => !selected.has(entry.physicalId) && /\bGate\b/u.test(entry.payload.printing.typeLine),
    );
    if (unchosenGate !== undefined) return { deck: suggested, seed };
  }
  throw new Error('No RTR Sealed seed yielded an unchosen gate');
}

function SwapCompareRig({
  initial,
  seed,
}: {
  readonly initial: LimitedDeck<PrintedBoosterPayload>;
  readonly seed: string;
}) {
  const [deck, setDeck] = useState(initial);
  return h(PhysicalLimitedBuilder<PrintedBoosterPayload>, {
    physicalDeck: deck,
    report: validateLimitedDeck(deck),
    presentation,
    printingOf: (payload) => payload.printing,
    onToggle: (physicalId) =>
      setDeck((current) =>
        current.selectedPhysicalIds.includes(physicalId)
          ? cutPhysicalCard(current, physicalId)
          : addPhysicalCard(current, physicalId),
      ),
    onSuggest: (): void => undefined,
    onClear: (): void => undefined,
    onAdjustBasic: (name, delta) =>
      setDeck((current) => (delta > 0 ? addBasic(current, name, delta) : cutBasic(current, name, -delta))),
    onSuggestBasics: (): void => undefined,
    onApplySwap: (swap): void =>
      setDeck((current) => {
        let next =
          swap.out.kind === 'copy'
            ? cutPhysicalCard(current, swap.out.physicalId)
            : cutBasic(current, swap.out.name, 1);
        next =
          swap.in.kind === 'copy'
            ? addPhysicalCard(next, swap.in.physicalId)
            : addBasic(next, swap.in.name, 1);
        return next;
      }),
    onPlay: (): void => undefined,
    seed,
    contextNote: `${String(deck.pool.length)} physical cards · RTR Sealed`,
    poolLabel: 'Sealed pool',
    title: 'RTR Sealed',
  });
}

void preparePrintedLimitedFormat(rtrFormatJson, [rtrCatalogJson], sha256Text).then(
  (prepared) => {
    const { deck, seed } = findDeckWithUnchosenGate(prepared);
    mount(
      'root',
      h(
        'div',
        { className: 'mtg-shell' },
        h('main', { className: 'mtg-shell__main' }, h(SwapCompareRig, { initial: deck, seed })),
      ),
    );
  },
  (cause: unknown) => mount('root', h('p', { role: 'alert' }, String(cause))),
);
