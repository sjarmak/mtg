/**
 * "Last Cuts to 40" disclosure panel for Sealed and Draft deckbuilders.
 *
 * Follows the exact same closed-by-default / unmounted-when-closed disclosure
 * pattern as `SampleHandPanel` and `SwapComparePanel`:
 *   - Never overwrites user edits unless the player explicitly clicks Apply.
 *   - Surfaces 2–3 high-signal structural weakness flags.
 *   - Lists concrete leftover swaps with short reasons that open directly into
 *     `SwapComparePanel` (issue 699) with both sides pre-selected.
 */
import { createElement, useMemo, useRef, useState } from 'react';
import type { ReactElement } from 'react';
import type { Card as DslCard, Color, ManaColor, ManaCost } from '@mtg/dsl';
import { COLORS, isCreature, isLand, manaValue } from '@mtg/dsl';
import type { ManualDeck } from '@mtg/deckbuild';
import type { CanonicalBasicName, LimitedDeck } from '@mtg/limited';
import type { PrintedCardCatalogEntry } from '@mtg/printed-card';
import { plural } from '../../copy';
import type { DraftCardRating } from '../draft/DraftPack';
import { useDismissable } from '../play/dismiss';
import type { ContainerNode } from '../play/focus';
import type { SealedBuild } from '../play/sealed';
import { analyzeLastCuts } from './last-cuts';
import type { LastCutsCard, LastCutsInput, LeftoverSwapSuggestion, WeaknessFlag } from './last-cuts';
import { dslSwapFacts, printedSwapFacts } from './swap-compare';

export const LAST_CUTS_LABEL = 'Last cuts to 40';
export const APPLY_SUGGESTED_40_LABEL = 'Apply 40-card suggestion';
export const COMPARE_THIS_SWAP_LABEL = 'Compare swap';
export const EDITS_PRESERVED_NOTE = 'Your edits stay intact unless you apply the 40-card suggestion.';

const BASIC_NAME_BY_COLOR: Readonly<Record<Color, CanonicalBasicName>> = {
  W: 'Plains',
  U: 'Island',
  B: 'Swamp',
  R: 'Mountain',
  G: 'Forest',
};

function coloredMana(colors: Iterable<ManaColor>): readonly Color[] {
  const result: Color[] = [];
  for (const color of colors) {
    if (color !== 'C') result.push(color);
  }
  return result;
}

function pipsFromCost(cost: ManaCost | null): {
  readonly colors: readonly Color[];
  readonly pips: Readonly<Partial<Record<Color, number>>>;
} {
  if (cost === null) return { colors: [], pips: {} };
  const pips: Partial<Record<Color, number>> = {};
  const colors: Color[] = [];
  for (const color of COLORS) {
    const count = cost[color] ?? 0;
    if (count > 0) {
      pips[color] = count;
      colors.push(color);
    }
  }
  return { colors, pips };
}

function summaryBadgeText(cardsInDeck: number, targetDeckSize: number, flagCount: number): string | null {
  if (cardsInDeck > targetDeckSize) return `+${String(cardsInDeck - targetDeckSize)}`;
  if (cardsInDeck < targetDeckSize && cardsInDeck > 0)
    return `${String(cardsInDeck)}/${String(targetDeckSize)}`;
  if (flagCount > 0) return plural(flagCount, 'flag');
  return null;
}

function statusSentence(cardsInDeck: number, targetDeckSize: number, spells: number, lands: number): string {
  const diff = cardsInDeck - targetDeckSize;
  const split = `${String(spells)} spells · ${String(lands)} lands`;
  if (diff === 0) return `${String(cardsInDeck)}/${String(targetDeckSize)} legal (${split}).`;
  if (diff > 0) {
    return `${String(cardsInDeck)}/${String(targetDeckSize)} — ${plural(diff, 'cut')} to reach ${String(targetDeckSize)} (${split}).`;
  }
  return `${String(cardsInDeck)}/${String(targetDeckSize)} — ${plural(-diff, 'card')} short of ${String(targetDeckSize)} (${split}).`;
}

function flagItem(flag: WeaknessFlag): ReactElement {
  return createElement(
    'li',
    { key: flag.kind, className: 'mtg-last-cuts__flag', 'data-flag': flag.kind },
    createElement('strong', { className: 'mtg-last-cuts__flag-title' }, flag.title),
    createElement('span', { className: 'mtg-last-cuts__flag-detail' }, flag.detail),
  );
}

function swapItem(
  swap: LeftoverSwapSuggestion,
  onCompare: ((outId: string, inId: string) => void) | undefined,
): ReactElement {
  return createElement(
    'li',
    { key: `${swap.outId}->${swap.inId}`, className: 'mtg-last-cuts__swap', 'data-tag': swap.tag },
    createElement(
      'div',
      { className: 'mtg-last-cuts__swap-copy' },
      createElement(
        'span',
        { className: 'mtg-last-cuts__swap-pair' },
        `Cut ${swap.outName} → Add ${swap.inName}`,
      ),
      createElement('span', { className: 'mtg-last-cuts__swap-reason' }, swap.reason),
    ),
    onCompare === undefined
      ? null
      : createElement(
          'button',
          {
            type: 'button',
            className: 'mtg-btn mtg-last-cuts__compare-btn',
            'aria-label': `${COMPARE_THIS_SWAP_LABEL}: cut ${swap.outName} for ${swap.inName}`,
            onClick: (): void => onCompare(swap.outId, swap.inId),
          },
          COMPARE_THIS_SWAP_LABEL,
        ),
  );
}

export interface LastCutsPanelProps {
  readonly input: LastCutsInput;
  /** Explicitly applies a legal 40-card starting build (never triggered automatically). */
  readonly onApplySuggestion?: () => void;
  /** Opens Compare a swap (issue 699) directly with the selected out/in pair. */
  readonly onCompareSwap?: (outId: string, inId: string) => void;
}

export function LastCutsPanel(props: LastCutsPanelProps): ReactElement {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<ContainerNode | null>(null);

  useDismissable({
    open,
    within: (): ContainerNode | null => rootRef.current,
    onDismiss: (): void => setOpen(false),
  });

  const analysis = useMemo(() => analyzeLastCuts(props.input), [props.input]);
  const badge = summaryBadgeText(analysis.cardsInDeck, analysis.targetDeckSize, analysis.flags.length);

  const toggle = createElement(
    'button',
    {
      type: 'button',
      className: 'mtg-last-cuts__summary',
      'aria-expanded': open,
      onClick: (): void => setOpen((was) => !was),
    },
    LAST_CUTS_LABEL,
    badge === null ? null : createElement('span', { className: 'mtg-last-cuts__pill' }, badge),
  );

  if (!open) return createElement('div', { ref: rootRef, className: 'mtg-last-cuts' }, toggle);

  const handleCompare =
    props.onCompareSwap === undefined
      ? undefined
      : (outId: string, inId: string): void => {
          setOpen(false);
          props.onCompareSwap?.(outId, inId);
        };

  return createElement(
    'div',
    { ref: rootRef, className: 'mtg-last-cuts', 'data-open': 'true' },
    toggle,
    createElement(
      'div',
      { className: 'mtg-last-cuts__body', role: 'region', 'aria-label': LAST_CUTS_LABEL },
      createElement(
        'div',
        { className: 'mtg-last-cuts__head' },
        createElement(
          'p',
          { className: 'mtg-last-cuts__status' },
          statusSentence(
            analysis.cardsInDeck,
            analysis.targetDeckSize,
            analysis.spellsCount,
            analysis.landsCount,
          ),
        ),
        props.onApplySuggestion === undefined
          ? null
          : createElement(
              'button',
              {
                type: 'button',
                className: 'mtg-btn mtg-last-cuts__suggest-btn',
                onClick: (): void => props.onApplySuggestion?.(),
              },
              APPLY_SUGGESTED_40_LABEL,
            ),
      ),
      createElement('p', { className: 'mtg-last-cuts__note' }, EDITS_PRESERVED_NOTE),
      createElement(
        'div',
        { className: 'mtg-last-cuts__section' },
        createElement('h4', { className: 'mtg-last-cuts__section-title' }, 'Key deck checks'),
        analysis.flags.length === 0
          ? createElement(
              'p',
              { className: 'mtg-last-cuts__empty' },
              analysis.spellsCount < 10
                ? 'Add more spells or apply a 40-card suggestion to run curve and mana checks.'
                : 'No major structural flags on early plays, mana sources, or creature count.',
            )
          : createElement(
              'ul',
              { className: 'mtg-last-cuts__flags', role: 'list' },
              ...analysis.flags.map(flagItem),
            ),
      ),
      createElement(
        'div',
        { className: 'mtg-last-cuts__section' },
        createElement('h4', { className: 'mtg-last-cuts__section-title' }, 'Leftover swaps to test'),
        analysis.swaps.length === 0
          ? createElement(
              'p',
              { className: 'mtg-last-cuts__empty' },
              'No concrete on-color leftover swaps stand out right now.',
            )
          : createElement(
              'ul',
              { className: 'mtg-last-cuts__swaps', role: 'list' },
              ...analysis.swaps.map((swap) => swapItem(swap, handleCompare)),
            ),
      ),
    ),
  );
}

function dslCardEntry(
  id: string,
  card: DslCard,
  ratingOf: ((card: DslCard) => DraftCardRating | null) | undefined,
  appliable = true,
): LastCutsCard {
  const facts = dslSwapFacts(card);
  const rated = ratingOf?.(card) ?? null;
  if (facts.kind === 'land') {
    return {
      id,
      name: card.name,
      manaValue: 0,
      isLand: true,
      isCreature: false,
      colors: [],
      produces: coloredMana(facts.produces),
      rating: rated?.value ?? null,
      ratingSource: rated?.source ?? null,
      appliable,
    };
  }
  const { colors, pips } = pipsFromCost(facts.cost);
  return {
    id,
    name: card.name,
    manaValue: facts.cost === null ? 0 : manaValue(facts.cost),
    isLand: false,
    isCreature: isCreature(card),
    colors,
    pips,
    produces: [],
    rating: rated?.value ?? null,
    ratingSource: rated?.source ?? null,
    appliable,
  };
}

/** Builds `LastCutsInput` matching `dslSwapCompare`'s exact `outId` / `inId` keys. */
export function dslLastCutsInput(
  build: SealedBuild,
  deck: ManualDeck,
  ratingOf?: (card: DslCard) => DraftCardRating | null,
): LastCutsInput {
  const chosenSet = new Set(build.chosen);
  const chosenCards: LastCutsCard[] = [];
  const seenChosenIds = new Map<string, string>();
  for (const poolIndex of build.chosen) {
    const card = build.pool[poolIndex];
    if (card === undefined) continue;
    // Match `dslSwapCompare`, which maps each distinct `card.id` to its first chosen pool index.
    const existingId = seenChosenIds.get(card.id);
    const id = existingId ?? `pool:${String(poolIndex)}`;
    if (existingId === undefined) seenChosenIds.set(card.id, id);
    chosenCards.push(dslCardEntry(id, card, ratingOf, true));
  }

  const retainedLands: LastCutsCard[] = [];
  const retainedCounts = new Map<string, number>();
  for (const land of deck.lands) {
    if (!isLand(land) || land.basicLandType !== undefined) continue;
    retainedCounts.set(land.id, (retainedCounts.get(land.id) ?? 0) + 1);
    retainedLands.push(dslCardEntry(`retained:${land.id}`, land, ratingOf, false));
  }

  const leftovers: LastCutsCard[] = [];
  const remainingRetained = new Map(retainedCounts);
  const seenLeftoverIds = new Set<string>();
  for (let index = 0; index < build.pool.length; index += 1) {
    if (chosenSet.has(index)) continue;
    const card = build.pool[index];
    if (card === undefined) continue;
    if (isLand(card) && card.basicLandType !== undefined) continue;
    const held = remainingRetained.get(card.id) ?? 0;
    if (held > 0) {
      remainingRetained.set(card.id, held - 1);
      continue;
    }
    if (seenLeftoverIds.has(card.id)) continue;
    seenLeftoverIds.add(card.id);
    leftovers.push(dslCardEntry(`pool:${String(index)}`, card, ratingOf, true));
  }

  return {
    chosenCards,
    retainedLands,
    leftovers,
    basicsByColor: deck.manaBase.landsByColor,
    basicIdOf: (color: Color): string => `basic:${color}`,
    basicNameOf: (color: Color): string => BASIC_NAME_BY_COLOR[color],
    targetDeckSize: deck.config.deckSize,
  };
}

export interface DslLastCutsProps {
  readonly build: SealedBuild;
  readonly deck: ManualDeck;
  readonly ratingOf?: (card: DslCard) => DraftCardRating | null;
  readonly onApplySuggestion?: () => void;
  readonly onCompareSwap?: (outId: string, inId: string) => void;
}

export function dslLastCuts(props: DslLastCutsProps): ReactElement {
  return createElement(LastCutsPanel, {
    input: dslLastCutsInput(props.build, props.deck, props.ratingOf),
    ...(props.onApplySuggestion === undefined ? {} : { onApplySuggestion: props.onApplySuggestion }),
    ...(props.onCompareSwap === undefined ? {} : { onCompareSwap: props.onCompareSwap }),
  });
}

function physicalCardEntry<CardType>(
  id: string,
  card: CardType,
  printing: PrintedCardCatalogEntry,
  ratingOf: ((card: CardType) => DraftCardRating | null) | undefined,
): LastCutsCard {
  const facts = printedSwapFacts(printing);
  const rated = ratingOf?.(card) ?? null;
  if (facts.kind === 'land') {
    return {
      id,
      name: printing.name,
      manaValue: 0,
      isLand: true,
      isCreature: false,
      colors: [],
      produces: coloredMana(facts.produces),
      rating: rated?.value ?? null,
      ratingSource: rated?.source ?? null,
      appliable: true,
    };
  }
  const { colors, pips } = pipsFromCost(facts.cost);
  return {
    id,
    name: printing.name,
    manaValue: printing.manaValue,
    isLand: false,
    isCreature: /\bcreature\b/iu.test(printing.typeLine),
    colors,
    pips,
    produces: [],
    rating: rated?.value ?? null,
    ratingSource: rated?.source ?? null,
    appliable: true,
  };
}

/** Builds `LastCutsInput` matching `physicalSwapCompare`'s exact `outId` / `inId` keys. */
export function physicalLastCutsInput<CardType>(
  deck: LimitedDeck<CardType>,
  printingOf: (card: CardType) => PrintedCardCatalogEntry,
  ratingOf?: (card: CardType) => DraftCardRating | null,
  targetDeckSize = 40,
): LastCutsInput {
  const chosenSet = new Set(deck.selectedPhysicalIds);
  const chosenCards: LastCutsCard[] = [];
  const seenChosenByName = new Map<string, string>();
  for (const entry of deck.pool) {
    if (!chosenSet.has(entry.physicalId)) continue;
    const printing = printingOf(entry.payload);
    // Match `physicalSwapCompare`, which maps each distinct `printing.name` to its first chosen physicalId.
    const existingId = seenChosenByName.get(printing.name);
    const id = existingId ?? `copy:${entry.physicalId}`;
    if (existingId === undefined) seenChosenByName.set(printing.name, id);
    chosenCards.push(physicalCardEntry(id, entry.payload, printing, ratingOf));
  }

  const leftovers: LastCutsCard[] = [];
  const seenLeftoverNames = new Set<string>();
  for (const entry of deck.pool) {
    if (chosenSet.has(entry.physicalId)) continue;
    const printing = printingOf(entry.payload);
    if (/\bBasic\b/u.test(printing.typeLine)) continue;
    if (seenLeftoverNames.has(printing.name)) continue;
    seenLeftoverNames.add(printing.name);
    leftovers.push(physicalCardEntry(`copy:${entry.physicalId}`, entry.payload, printing, ratingOf));
  }

  const basicsByColor: Record<Color, number> = {
    W: deck.basics.Plains,
    U: deck.basics.Island,
    B: deck.basics.Swamp,
    R: deck.basics.Mountain,
    G: deck.basics.Forest,
  };

  return {
    chosenCards,
    leftovers,
    basicsByColor,
    basicIdOf: (color: Color): string => `basic:${BASIC_NAME_BY_COLOR[color]}`,
    basicNameOf: (color: Color): string => BASIC_NAME_BY_COLOR[color],
    targetDeckSize,
  };
}

export interface PhysicalLastCutsProps<CardType> {
  readonly deck: LimitedDeck<CardType>;
  readonly printingOf: (card: CardType) => PrintedCardCatalogEntry;
  readonly ratingOf?: (card: CardType) => DraftCardRating | null;
  readonly targetDeckSize?: number;
  readonly onApplySuggestion?: () => void;
  readonly onCompareSwap?: (outId: string, inId: string) => void;
}

export function physicalLastCuts<CardType>(props: PhysicalLastCutsProps<CardType>): ReactElement {
  return createElement(LastCutsPanel, {
    input: physicalLastCutsInput(props.deck, props.printingOf, props.ratingOf, props.targetDeckSize),
    ...(props.onApplySuggestion === undefined ? {} : { onApplySuggestion: props.onApplySuggestion }),
    ...(props.onCompareSwap === undefined ? {} : { onCompareSwap: props.onCompareSwap }),
  });
}
