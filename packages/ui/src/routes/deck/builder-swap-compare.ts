/**
 * Adapters binding `SwapComparePanel` to both builder models:
 *   - DSL Sealed/Draft builds (`SealedBuild` + `ManualDeck`)
 *   - Physical Limited builds (`LimitedDeck<CardType>` + `PrintedCardCatalogEntry`)
 *
 * Kept next to `./builder-sample-hand.ts` so each builder only mounts one
 * element in its deck pane's `above` slot.
 */
import { createElement } from 'react';
import type { ReactElement } from 'react';
import type { Card as DslCard, Color, ManaColor } from '@mtg/dsl';
import { BASIC_LAND_COLOR, BASIC_LAND_TYPES, isLand } from '@mtg/dsl';
import type { ManualDeck } from '@mtg/deckbuild';
import type { CanonicalBasicName, LimitedDeck } from '@mtg/limited';
import { CANONICAL_BASIC_NAMES } from '@mtg/limited';
import type { PrintedCardCatalogEntry } from '@mtg/printed-card';
import type { SealedBuild } from '../play/sealed';
import { SwapComparePanel } from './SwapComparePanel';
import type { SwapCompareOpenRequest, SwapInOption, SwapOutOption } from './SwapComparePanel';
import { dslSwapFacts, printedSwapFacts } from './swap-compare';
import type { SwapCardFacts } from './swap-compare';

const BASIC_PRODUCES: Readonly<Record<CanonicalBasicName, ManaColor>> = {
  Plains: 'W',
  Island: 'U',
  Swamp: 'B',
  Mountain: 'R',
  Forest: 'G',
};

const BASIC_NAME_BY_COLOR: Readonly<Record<Color, CanonicalBasicName>> = {
  W: 'Plains',
  U: 'Island',
  B: 'Swamp',
  R: 'Mountain',
  G: 'Forest',
};

export interface AppliedDslSwap {
  readonly out:
    { readonly kind: 'pool'; readonly index: number } | { readonly kind: 'basic'; readonly color: Color };
  readonly in:
    { readonly kind: 'pool'; readonly index: number } | { readonly kind: 'basic'; readonly color: Color };
}

export interface AppliedPhysicalSwap {
  readonly out:
    | { readonly kind: 'copy'; readonly physicalId: string }
    | { readonly kind: 'basic'; readonly name: CanonicalBasicName };
  readonly in:
    | { readonly kind: 'copy'; readonly physicalId: string }
    | { readonly kind: 'basic'; readonly name: CanonicalBasicName };
}

function parseDslOutId(id: string): AppliedDslSwap['out'] | null {
  if (id.startsWith('pool:')) {
    const index = Number(id.slice(5));
    return Number.isInteger(index) && index >= 0 ? { kind: 'pool', index } : null;
  }
  if (id.startsWith('basic:')) {
    const color = id.slice(6) as Color;
    return color in BASIC_NAME_BY_COLOR ? { kind: 'basic', color } : null;
  }
  return null;
}

function parseDslInId(id: string): AppliedDslSwap['in'] | null {
  return parseDslOutId(id);
}

function parsePhysicalId(id: string): AppliedPhysicalSwap['out'] | null {
  if (id.startsWith('copy:')) return { kind: 'copy', physicalId: id.slice(5) };
  if (id.startsWith('basic:')) {
    const name = id.slice(6) as CanonicalBasicName;
    return name in BASIC_PRODUCES ? { kind: 'basic', name } : null;
  }
  return null;
}

function basicFacts(name: CanonicalBasicName): SwapCardFacts {
  return {
    kind: 'land',
    name,
    produces: new Set([BASIC_PRODUCES[name]]),
    entersTapped: false,
  };
}

function landTag(facts: SwapCardFacts): string {
  if (facts.kind !== 'land') return '';
  return facts.entersTapped ? ' (land, tapped)' : ' (land)';
}

function printedFactsFor(printing: PrintedCardCatalogEntry): SwapCardFacts {
  return printedSwapFacts(
    printing.manaCost !== null ? printing : { ...printing, manaCost: printing.faces[0]?.manaCost ?? null },
  );
}

export interface DslSwapCompareProps {
  readonly build: SealedBuild;
  readonly deck: ManualDeck;
  readonly seed: string;
  readonly onApplySwap?: (swap: AppliedDslSwap) => void;
  readonly onInspectSeed?: (seed: string, onThePlay: boolean) => void;
  readonly openRequest?: SwapCompareOpenRequest | null;
}

/** Swap comparator for a kernel Sealed/Draft build. */
export function dslSwapCompare(props: DslSwapCompareProps): ReactElement {
  const deckCards = props.deck.deck.map(dslSwapFacts);
  const chosenSet = new Set(props.build.chosen);

  // Build Out options: chosen pool cards (spells/nonbasics) + basic land colors + retained nonbasics (read-only preview).
  const outOptions: SwapOutOption[] = [];
  const seenSpellIds = new Map<string, number>();
  for (let i = 0; i < props.build.chosen.length; i += 1) {
    const poolIndex = props.build.chosen[i];
    if (poolIndex === undefined) continue;
    const card = props.build.pool[poolIndex];
    if (card === undefined) continue;
    // `deck.deck` places `spells` (the chosen pool cards in `build.chosen` order) first.
    const count = (seenSpellIds.get(card.id) ?? 0) + 1;
    seenSpellIds.set(card.id, count);
    if (count > 1) continue;
    const facts = dslSwapFacts(card);
    outOptions.push({
      id: `pool:${String(poolIndex)}`,
      label: `${card.name}${landTag(facts)}`,
      group: card.kind === 'land' ? 'Lands' : 'Spells',
      slot: i,
      facts,
      appliable: true,
    });
  }

  const landsOffset = props.deck.spells.length;
  const chosenNonbasicCounts = new Map<string, number>();
  for (const poolIndex of props.build.chosen) {
    const card = props.build.pool[poolIndex];
    if (card !== undefined && isLand(card) && card.basicLandType === undefined) {
      chosenNonbasicCounts.set(card.id, (chosenNonbasicCounts.get(card.id) ?? 0) + 1);
    }
  }
  const retainedNames = new Set<string>();
  const retainedCounts = new Map<string, number>();
  const basicFirstSlot = new Map<Color, number>();

  for (let j = 0; j < props.deck.lands.length; j += 1) {
    const land = props.deck.lands[j];
    if (land === undefined || !isLand(land)) continue;
    if (land.basicLandType !== undefined) {
      const color = BASIC_LAND_COLOR[land.basicLandType];
      if (!basicFirstSlot.has(color)) basicFirstSlot.set(color, landsOffset + j);
    } else {
      const chosenCopies = chosenNonbasicCounts.get(land.id) ?? 0;
      if (chosenCopies > 0) {
        chosenNonbasicCounts.set(land.id, chosenCopies - 1);
        continue;
      }
      retainedCounts.set(land.id, (retainedCounts.get(land.id) ?? 0) + 1);
      if (!retainedNames.has(land.id)) {
        retainedNames.add(land.id);
        const facts = dslSwapFacts(land);
        outOptions.push({
          id: `retained:${land.id}`,
          label: `${land.name}${landTag(facts)} [auto-retained]`,
          group: 'Lands',
          slot: landsOffset + j,
          facts,
          appliable: false,
        });
      }
    }
  }

  for (const type of BASIC_LAND_TYPES) {
    const color = BASIC_LAND_COLOR[type];
    const slot = basicFirstSlot.get(color);
    const count = props.deck.manaBase.landsByColor[color];
    if (slot === undefined || count <= 0) continue;
    outOptions.push({
      id: `basic:${color}`,
      label: `${type} (×${String(count)})`,
      group: 'Lands',
      slot,
      facts: basicFacts(type),
      appliable: true,
    });
  }

  // Build In options: pool cards not currently in deck (skip already-retained nonbasic copies), plus 5 basics.
  const inOptions: SwapInOption[] = [];
  const remainingRetained = new Map(retainedCounts);
  const seenInIds = new Set<string>();
  for (let index = 0; index < props.build.pool.length; index += 1) {
    if (chosenSet.has(index)) continue;
    const card: DslCard | undefined = props.build.pool[index];
    if (card === undefined) continue;
    if (isLand(card) && card.basicLandType !== undefined) continue;
    const heldRetained = remainingRetained.get(card.id) ?? 0;
    if (heldRetained > 0) {
      remainingRetained.set(card.id, heldRetained - 1);
      continue;
    }
    if (seenInIds.has(card.id)) continue;
    seenInIds.add(card.id);
    const facts = dslSwapFacts(card);
    inOptions.push({
      id: `pool:${String(index)}`,
      label: `${card.name}${landTag(facts)}`,
      group: 'Pool',
      facts,
      appliable: true,
    });
  }

  // Put lands first within Pool so Guildgates are easy to spot on mobile.
  inOptions.sort((left, right) => {
    const leftLand = left.facts.kind === 'land' ? 0 : 1;
    const rightLand = right.facts.kind === 'land' ? 0 : 1;
    if (leftLand !== rightLand) return leftLand - rightLand;
    return left.label.localeCompare(right.label);
  });

  for (const type of BASIC_LAND_TYPES) {
    const color = BASIC_LAND_COLOR[type];
    inOptions.push({
      id: `basic:${color}`,
      label: type,
      group: 'Basics',
      facts: basicFacts(type),
      appliable: true,
    });
  }

  return createElement(SwapComparePanel, {
    deckCards,
    outOptions,
    inOptions,
    seed: props.seed,
    onApplySwap:
      props.onApplySwap === undefined
        ? undefined
        : (outId: string, inId: string): void => {
            const out = parseDslOutId(outId);
            const incoming = parseDslInId(inId);
            if (out === null || incoming === null) return;
            props.onApplySwap?.({ out, in: incoming });
          },
    onInspectSeed: props.onInspectSeed,
    ...(props.openRequest === undefined ? {} : { openRequest: props.openRequest }),
  });
}

export interface PhysicalSwapCompareProps<CardType> {
  readonly deck: LimitedDeck<CardType>;
  readonly seed: string;
  readonly printingOf: (card: CardType) => PrintedCardCatalogEntry;
  readonly onApplySwap?: (swap: AppliedPhysicalSwap) => void;
  readonly onInspectSeed?: (seed: string, onThePlay: boolean) => void;
  readonly openRequest?: SwapCompareOpenRequest | null;
}

/** Swap comparator for a physical Limited build (printed Sealed/Draft/Cube). */
export function physicalSwapCompare<CardType>(props: PhysicalSwapCompareProps<CardType>): ReactElement {
  const chosenSet = new Set(props.deck.selectedPhysicalIds);
  const chosenEntries = props.deck.pool.filter((entry) => chosenSet.has(entry.physicalId));
  const deckCards: SwapCardFacts[] = [
    ...chosenEntries.map((entry) => printedFactsFor(props.printingOf(entry.payload))),
    ...CANONICAL_BASIC_NAMES.flatMap((name) =>
      Array.from({ length: props.deck.basics[name] }, () => basicFacts(name)),
    ),
  ];

  const outOptions: SwapOutOption[] = [];
  const seenOutNames = new Set<string>();
  for (let i = 0; i < chosenEntries.length; i += 1) {
    const entry = chosenEntries[i];
    if (entry === undefined) continue;
    const printing = props.printingOf(entry.payload);
    if (seenOutNames.has(printing.name)) continue;
    seenOutNames.add(printing.name);
    const facts = printedFactsFor(printing);
    outOptions.push({
      id: `copy:${entry.physicalId}`,
      label: `${printing.name}${landTag(facts)}`,
      group: facts.kind === 'land' ? 'Lands' : 'Spells',
      slot: i,
      facts,
      appliable: true,
    });
  }

  let basicCursor = chosenEntries.length;
  for (const name of CANONICAL_BASIC_NAMES) {
    const count = props.deck.basics[name];
    if (count > 0) {
      outOptions.push({
        id: `basic:${name}`,
        label: `${name} (×${String(count)})`,
        group: 'Lands',
        slot: basicCursor,
        facts: basicFacts(name),
        appliable: true,
      });
    }
    basicCursor += count;
  }

  const inOptions: SwapInOption[] = [];
  const seenInNames = new Set<string>();
  for (const entry of props.deck.pool) {
    if (chosenSet.has(entry.physicalId)) continue;
    const printing = props.printingOf(entry.payload);
    if (/\bBasic\b/u.test(printing.typeLine)) continue;
    if (seenInNames.has(printing.name)) continue;
    seenInNames.add(printing.name);
    const facts = printedFactsFor(printing);
    inOptions.push({
      id: `copy:${entry.physicalId}`,
      label: `${printing.name}${landTag(facts)}`,
      group: 'Pool',
      facts,
      appliable: true,
    });
  }

  inOptions.sort((left, right) => {
    const leftLand = left.facts.kind === 'land' ? 0 : 1;
    const rightLand = right.facts.kind === 'land' ? 0 : 1;
    if (leftLand !== rightLand) return leftLand - rightLand;
    return left.label.localeCompare(right.label);
  });

  for (const name of CANONICAL_BASIC_NAMES) {
    inOptions.push({
      id: `basic:${name}`,
      label: name,
      group: 'Basics',
      facts: basicFacts(name),
      appliable: true,
    });
  }

  return createElement(SwapComparePanel, {
    deckCards,
    outOptions,
    inOptions,
    seed: props.seed,
    onApplySwap:
      props.onApplySwap === undefined
        ? undefined
        : (outId: string, inId: string): void => {
            const out = parsePhysicalId(outId);
            const incoming = parsePhysicalId(inId);
            if (out === null || incoming === null) return;
            props.onApplySwap?.({ out, in: incoming });
          },
    onInspectSeed: props.onInspectSeed,
    ...(props.openRequest === undefined ? {} : { openRequest: props.openRequest }),
  });
}
