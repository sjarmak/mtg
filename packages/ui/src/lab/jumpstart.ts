/**
 * Jumpstart Two-Pack Mashups: curated 20-card themed half-decks, 40-card
 * deck combiner, deterministic seeded mashup & bot selection, and offline
 * localized card art helpers.
 */
import type { Card, Color } from '@mtg/dsl';
import { createRng, nextBelow, type DeckList, type RngState } from '@mtg/kernel';
import rawJumpstartBundle from './jumpstart-bundle.json';
import {
  JUMPSTART_DECK_CARD_COUNT,
  JUMPSTART_PACK_CARD_COUNT,
  JumpstartBundleSchema,
  type JumpstartBundle,
  type JumpstartPack,
  type JumpstartSlot,
} from './jumpstart-schema';
import type { JumpstartPlayStyle } from './jumpstart-themes';

export {
  JUMPSTART_DECK_CARD_COUNT,
  JUMPSTART_PACK_CARD_COUNT,
  JumpstartBundleSchema,
  JumpstartPackSchema,
  JumpstartSlotSchema,
  type JumpstartBundle,
  type JumpstartPack,
  type JumpstartSlot,
} from './jumpstart-schema';
export type { JumpstartPlayStyle } from './jumpstart-themes';

export const JUMPSTART_SET_CODE = 'JMP';
export const JUMPSTART_SOURCE_PREFIX = 'jumpstart:';

export const JUMPSTART_BUNDLE: JumpstartBundle = JumpstartBundleSchema.parse(rawJumpstartBundle);
export const JUMPSTART_PACKS: readonly JumpstartPack[] = JUMPSTART_BUNDLE.packs;

const CARDS_BY_ID: ReadonlyMap<string, Card> = new Map(JUMPSTART_BUNDLE.cards.map((card) => [card.id, card]));

const PACKS_BY_ID: ReadonlyMap<string, JumpstartPack> = new Map(
  JUMPSTART_PACKS.map((pack) => [pack.id, pack]),
);

const ART_BY_NAME: Readonly<Record<string, string>> = (() => {
  const byName: Record<string, string> = {};
  for (const card of JUMPSTART_BUNDLE.cards) {
    const uri = JUMPSTART_BUNDLE.art[card.id];
    if (uri === undefined || uri.length === 0) continue;
    const key = card.name.trim().toLocaleLowerCase();
    if (byName[key] === undefined) byName[key] = uri;
  }
  return byName;
})();

const WUBRG_ORDER: readonly Color[] = ['W', 'U', 'B', 'R', 'G'];

export function jumpstartArtById(): Readonly<Record<string, string>> {
  return JUMPSTART_BUNDLE.art;
}

export function jumpstartBackArtById(): Readonly<Record<string, string>> {
  return JUMPSTART_BUNDLE.backArt ?? {};
}

export function jumpstartArtByName(): Readonly<Record<string, string>> {
  return ART_BY_NAME;
}

export function resolveJumpstartPack(packOrId: JumpstartPack | string): JumpstartPack {
  if (typeof packOrId !== 'string') {
    const found = PACKS_BY_ID.get(packOrId.id);
    return found ?? packOrId;
  }
  const found = PACKS_BY_ID.get(packOrId);
  if (found === undefined) {
    throw new Error(`Unknown Jumpstart half-deck "${packOrId}".`);
  }
  return found;
}

export function jumpstartPackCards(packOrId: JumpstartPack | string): readonly Card[] {
  const pack = resolveJumpstartPack(packOrId);
  const cards = pack.cardIds.map((cardId) => {
    const card = CARDS_BY_ID.get(cardId);
    if (card === undefined) {
      throw new Error(`Jumpstart bundle is missing compiled card "${cardId}" for "${pack.id}".`);
    }
    return card;
  });
  if (cards.length !== JUMPSTART_PACK_CARD_COUNT) {
    throw new Error(
      `Jumpstart half-deck "${pack.id}" must contain ${String(JUMPSTART_PACK_CARD_COUNT)} cards, got ${String(cards.length)}.`,
    );
  }
  return cards;
}

export interface CombinedJumpstartDeck {
  readonly name: string;
  readonly packIds: readonly [string, string];
  readonly packNames: readonly [string, string];
  readonly packs: readonly [JumpstartPack, JumpstartPack];
  readonly colors: readonly Color[];
  readonly styles: readonly JumpstartPlayStyle[];
  readonly slots: readonly JumpstartSlot[];
  readonly cards: readonly Card[];
  readonly deckList: DeckList;
  readonly spellCount: number;
  readonly landCount: number;
}

export function formatJumpstartMashupLabel(
  packA: JumpstartPack | string,
  packB: JumpstartPack | string,
): string {
  const first = resolveJumpstartPack(packA);
  const second = resolveJumpstartPack(packB);
  return `${first.name} + ${second.name}`;
}

/**
 * Combines two 20-card Jumpstart half-decks into a legal 40-card deck and
 * aggregated metadata for deck previews and game setup.
 */
export function combineJumpstartPacks(
  packA: JumpstartPack | string,
  packB: JumpstartPack | string,
): CombinedJumpstartDeck {
  const first = resolveJumpstartPack(packA);
  const second = resolveJumpstartPack(packB);
  const cardsA = jumpstartPackCards(first);
  const cardsB = jumpstartPackCards(second);
  const cards = [...cardsA, ...cardsB];
  if (cards.length !== JUMPSTART_DECK_CARD_COUNT) {
    throw new Error(
      `Combined Jumpstart deck must contain ${String(JUMPSTART_DECK_CARD_COUNT)} cards, got ${String(cards.length)}.`,
    );
  }

  const colorSet = new Set<Color>([...first.colors, ...second.colors]);
  const colors = WUBRG_ORDER.filter((color) => colorSet.has(color));
  const styles = [...new Set<JumpstartPlayStyle>([first.style, second.style])];

  const slotMap = new Map<string, { name: string; count: number; category: JumpstartSlot['category'] }>();
  for (const slot of [...first.slots, ...second.slots]) {
    const existing = slotMap.get(slot.name);
    if (existing !== undefined) {
      existing.count += slot.count;
    } else {
      slotMap.set(slot.name, { name: slot.name, count: slot.count, category: slot.category });
    }
  }
  const slots = [...slotMap.values()];
  const landCount = cards.filter((card) => card.kind === 'land').length;
  const spellCount = cards.length - landCount;
  const name = `${first.name} + ${second.name}`;

  return {
    name,
    packIds: [first.id, second.id],
    packNames: [first.name, second.name],
    packs: [first, second],
    colors,
    styles,
    slots,
    cards,
    deckList: { name, cards },
    spellCount,
    landCount,
  };
}

function pickDistinctPair(
  initialRng: RngState,
  packs: readonly JumpstartPack[],
  excludePair?: readonly [string, string],
): readonly [JumpstartPack, JumpstartPack] {
  if (packs.length < 2) {
    throw new Error('At least 2 Jumpstart half-decks are required to form a mashup.');
  }
  const excluded = excludePair === undefined ? null : new Set([excludePair[0], excludePair[1]]);

  let rng = initialRng;
  for (let attempt = 0; attempt < 24; attempt += 1) {
    const [firstIndex, rng1] = nextBelow(rng, packs.length);
    const [rawSecond, rng2] = nextBelow(rng1, packs.length - 1);
    rng = rng2;
    const secondIndex = rawSecond >= firstIndex ? rawSecond + 1 : rawSecond;
    const first = packs[firstIndex]!;
    const second = packs[secondIndex]!;
    if (
      excluded === null ||
      !(excluded.has(first.id) && excluded.has(second.id) && (excluded.size === 2 || first.id === second.id))
    ) {
      return [first, second];
    }
  }

  for (const first of packs) {
    for (const second of packs) {
      if (first.id === second.id) continue;
      if (excluded === null || !(excluded.has(first.id) && excluded.has(second.id))) {
        return [first, second];
      }
    }
  }
  return [packs[0]!, packs[1]!];
}

/**
 * Deterministic seeded player mashup selector for "Randomize Both" and
 * "Random Jumpstart Mashup".
 */
export function pickRandomJumpstartPacks(
  seed: string,
  excludePair?: readonly [string, string],
): readonly [JumpstartPack, JumpstartPack] {
  const rng = createRng(`${seed}:jumpstart-player`);
  return pickDistinctPair(rng, JUMPSTART_PACKS, excludePair);
}

/**
 * Deterministic seeded bot mashup selector. Picks two distinct half-decks
 * from `JUMPSTART_PACKS`, avoiding an identical mirror against `excludePair`
 * when possible.
 */
export function pickBotJumpstartPacks(
  seed: string,
  excludePair?: readonly [string, string],
): readonly [JumpstartPack, JumpstartPack] {
  const rng = createRng(`${seed}:jumpstart-bot`);
  return pickDistinctPair(rng, JUMPSTART_PACKS, excludePair);
}
