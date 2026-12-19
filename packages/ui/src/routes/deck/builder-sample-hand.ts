/**
 * The sample hand, bound to each kind of build: a kernel `ManualDeck` of DSL
 * cards, and a physical Limited deck of printed copies plus counted basics.
 *
 * Kept apart from the builders so each builder's own change is one element in
 * its deck pane. The physical deck holds basics as counts rather than copies,
 * so a hand is dealt from the chosen copies followed by one entry per basic.
 */
import { createElement } from 'react';
import type { ReactElement, ReactNode } from 'react';
import type { Card as DslCard } from '@mtg/dsl';
import type { CanonicalBasicName, LimitedDeck, PreparedPoolCard } from '@mtg/limited';
import { CANONICAL_BASIC_NAMES } from '@mtg/limited';
import type { PrintedCardCatalogEntry } from '@mtg/printed-card';
import { Card } from '../../card/Card';
import { SampleHandPanel } from './SampleHandPanel';
import type { SampleHandOpenRequest } from './SampleHandPanel';
import { printedCastingFacts, readDslHand, readPrintedHand } from './sample-hand';
import type { CastingFacts } from './sample-hand';

const BASIC_PRODUCES: Readonly<Record<CanonicalBasicName, 'W' | 'U' | 'B' | 'R' | 'G'>> = {
  Plains: 'W',
  Island: 'U',
  Swamp: 'B',
  Mountain: 'R',
  Forest: 'G',
};

/** The sample hand for a kernel build: `deck.deck` is the spells then the mana base. */
export function dslSampleHand(
  cards: readonly DslCard[],
  seed: string,
  openRequest?: SampleHandOpenRequest | null,
): ReactElement {
  return createElement(SampleHandPanel<DslCard>, {
    cards,
    seed,
    nameOf: (card) => card.name,
    readHand: readDslHand,
    ...(openRequest === undefined ? {} : { openRequest }),
    renderCard: (card, options) =>
      createElement(Card, { key: options.key, card, size: 'compact', selected: options.selected }),
  });
}

type PhysicalHandCard<CardType> =
  | { readonly kind: 'copy'; readonly card: PreparedPoolCard<CardType> }
  | { readonly kind: 'basic'; readonly name: CanonicalBasicName };

export interface PhysicalSampleHandProps<CardType> {
  readonly deck: LimitedDeck<CardType>;
  readonly seed: string;
  readonly nameOf: (card: CardType) => string;
  readonly renderFace: (card: PreparedPoolCard<CardType>, key: string, selected: boolean) => ReactNode;
  /** The printing behind a copy; absent, the hand is dealt without a castability reading. */
  readonly printingOf?: (card: CardType) => PrintedCardCatalogEntry;
  /** Optional external request to open the panel on a matched seed. */
  readonly openRequest?: SampleHandOpenRequest | null;
}

/** The sample hand for a physical Limited build: chosen copies, then the counted basics. */
export function physicalSampleHand<CardType>(props: PhysicalSampleHandProps<CardType>): ReactElement {
  const chosen = new Set(props.deck.selectedPhysicalIds);
  const cards: PhysicalHandCard<CardType>[] = [
    ...props.deck.pool
      .filter((card) => chosen.has(card.physicalId))
      .map((card) => ({ kind: 'copy', card }) as const),
    ...CANONICAL_BASIC_NAMES.flatMap((name) =>
      Array.from({ length: props.deck.basics[name] }, () => ({ kind: 'basic', name }) as const),
    ),
  ];
  const printingOf = props.printingOf;
  const readHand =
    printingOf === undefined
      ? undefined
      : (hand: readonly PhysicalHandCard<CardType>[]) =>
          readPrintedHand(
            hand.map((entry): CastingFacts =>
              entry.kind === 'basic'
                ? { kind: 'land', produces: new Set([BASIC_PRODUCES[entry.name]]) }
                : printedCastingFacts(printingOf(entry.card.payload)),
            ),
          );
  return createElement(SampleHandPanel<PhysicalHandCard<CardType>>, {
    cards,
    seed: props.seed,
    nameOf: (entry) => (entry.kind === 'basic' ? entry.name : props.nameOf(entry.card.payload)),
    ...(readHand === undefined ? {} : { readHand }),
    ...(props.openRequest === undefined ? {} : { openRequest: props.openRequest }),
    renderCard: (entry, options) =>
      entry.kind === 'basic'
        ? createElement(
            'span',
            { key: options.key, className: 'mtg-sample__basic', 'data-basic': entry.name },
            entry.name,
          )
        : props.renderFace(entry.card, options.key, options.selected),
  });
}
