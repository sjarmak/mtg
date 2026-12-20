import { canonicalJson, isBasicLand, type Card } from '@mtg/dsl';
import { CONSTRUCTED_COPY_LIMIT, CONSTRUCTED_DECK_SIZE, copyExcesses } from '@mtg/deckbuild';
import type { DeckList, GameSetup } from '@mtg/kernel';
import { PrintedCardCatalogEntrySchema } from '@mtg/printed-card';
import { z } from 'zod';
import { rollForFirst } from '../routes/play/opening-roll';
import { sha256Text } from '../routes/analysis/calibration-read';

const text = z.string().min(1);
const printing = { physicalId: text, name: text };
const deckSchema = z.strictObject({
  id: text,
  name: text,
  cards: z
    .array(
      z.strictObject({
        ...printing,
        count: z.number().int().positive(),
        art: PrintedCardCatalogEntrySchema.shape.art,
      }),
    )
    .min(1)
    .readonly(),
  native: z.discriminatedUnion('kind', [
    z.strictObject({ kind: z.literal('available'), cardIds: z.array(text).min(1).readonly() }),
    z.strictObject({
      kind: z.literal('unavailable'),
      reasons: z
        .array(
          z.strictObject({
            ...printing,
            code: z.enum(['missing-card', 'printing-mismatch', 'unqualified']),
          }),
        )
        .min(1)
        .readonly(),
    }),
  ]),
});
const formatSchema = z.strictObject({
  id: text,
  name: text,
  origin: z.literal('printed'),
  startingLife: z.number().int().positive(),
  decks: z.array(deckSchema).min(1).readonly(),
});
const inventorySchema = z.strictObject({
  schemaVersion: z.literal(1),
  formats: z.array(formatSchema).min(1).readonly(),
});

export type NativeConstructedInventory = Readonly<z.infer<typeof inventorySchema>>;
export type NativeConstructedFormat = Readonly<z.infer<typeof formatSchema>>;
export type NativeConstructedDeck = Readonly<z.infer<typeof deckSchema>>;

export const NativeConstructedSavedDeckSchema = z.strictObject({
  schemaVersion: z.literal(1),
  formatId: text,
  name: text,
  slots: z.array(z.strictObject({ cardId: text, count: z.number() })).readonly(),
});
export type NativeConstructedSavedDeck = Readonly<z.infer<typeof NativeConstructedSavedDeckSchema>>;
export type NativeConstructedDeckSelection = string | NativeConstructedSavedDeck;

export function cardBelongsToFormat(card: Card, formatId: string): boolean {
  const code = card.set.code.toLowerCase();
  return code === formatId || formatId.split('-').includes(code);
}

export function printedCardName(card: Card): string {
  if ('backFace' in card && card.backFace !== undefined) return `${card.name} // ${card.backFace.name}`;
  if ('modalLand' in card && card.modalLand !== undefined) return `${card.name} // ${card.modalLand.name}`;
  if ('modalBackFace' in card && card.modalBackFace !== undefined)
    return `${card.name} // ${card.modalBackFace.name}`;
  if ('adventure' in card && card.adventure !== undefined) return `${card.name} // ${card.adventure.name}`;
  return card.name;
}

export function validateNativeConstructedDeck(
  cards: ReadonlyMap<string, Card>,
  formatId: string,
  deck: NativeConstructedSavedDeck,
) {
  const findings: {
    code: 'wrong-format' | 'unsupported-card' | 'invalid-count' | 'deck-size' | 'copy-limit';
    detail: string;
  }[] = [];
  const resolved: { card: Card; count: number }[] = [];
  if (deck.formatId !== formatId) findings.push({ code: 'wrong-format', detail: deck.formatId });
  let total = 0;
  for (const { cardId, count } of deck.slots) {
    if (!Number.isSafeInteger(count) || count < 1 || count > 65535 - total) {
      findings.push({ code: 'invalid-count', detail: cardId });
      continue;
    }
    total += count;
    const card = cards.get(cardId);
    if (card === undefined || card.id !== cardId || !cardBelongsToFormat(card, formatId))
      findings.push({ code: 'unsupported-card', detail: cardId });
    else resolved.push({ card, count });
  }
  if (total < CONSTRUCTED_DECK_SIZE) findings.push({ code: 'deck-size', detail: String(total) });
  if (findings.length > 0) return { ok: false as const, findings };
  const ordered = resolved.flatMap(({ card, count }) => Array<Card>(count).fill(card));
  for (const { name } of copyExcesses(ordered, CONSTRUCTED_COPY_LIMIT))
    findings.push({ code: 'copy-limit', detail: name });
  return findings.length > 0
    ? { ok: false as const, findings }
    : { ok: true as const, deck: { name: deck.name, cards: ordered } satisfies DeckList };
}

export function readNativeConstructedInventory(input: unknown): NativeConstructedInventory {
  const inventory = inventorySchema.parse(input);
  if (new Set(inventory.formats.map(({ id }) => id)).size !== inventory.formats.length)
    throw new Error('Duplicate native Constructed format IDs');
  for (const format of inventory.formats) {
    if (new Set(format.decks.map(({ id }) => id)).size !== format.decks.length)
      throw new Error(`Duplicate native Constructed deck IDs for ${format.id}`);
  }
  return inventory;
}

/**
 * The formats qualified for native play and the digests of the exact inventory and executable
 * cards each was qualified on. One inventory holds one format; a different list or card is refused.
 */
const QUALIFIED: Readonly<
  Record<string, { readonly format: string; readonly inventory: string; readonly cards: string }>
> = {
  m11: {
    format: '59d18ada007a38df2fb100aae4fd28bc19639ba8b924ef6a13edebedd91f9a21',
    inventory: '006e9e0e78a41ebc023b6a8862fea4db77003cfe72bafaa8b2b294308a64fde6',
    cards: 'bc67f93e668210218d02d7098bc5e37c6b3f7912cf27f8381a332f0059fa0228',
  },
  rtr: {
    format: 'e7e7e007c9f7782b30aa460cb1f5e2f28c3e10f8fd8cfe173b4a2e131f4fb7c3',
    inventory: '72acc2cc082f36861286a791ac247224723039f8dfe8a52632728a9f49cbc525',
    cards: 'e0c83156dfe618d5d509a0ae0aa3601cacef0f2e41f7a1a981551b630861c414',
  },
};

/** The printed formats that play natively, keyed by format id. */
export const NATIVE_CONSTRUCTED_FORMATS: ReadonlySet<string> = new Set(Object.keys(QUALIFIED));

/** Whether a printed format file is the one this format was qualified on. */
export function nativeFormatPinned(formatId: string, contentSha256: string): boolean {
  return QUALIFIED[formatId]?.format === contentSha256;
}

export async function nativeConstructedQualified(
  inventory: NativeConstructedInventory,
  cards: readonly Card[],
): Promise<boolean> {
  const [inventoryDigest, cardsDigest] = await Promise.all([
    sha256Text(canonicalJson(inventory)),
    sha256Text(canonicalJson(cards)),
  ]);
  const [format, ...others] = inventory.formats;
  const pinned = format === undefined || others.length > 0 ? undefined : QUALIFIED[format.id];
  return pinned?.inventory === inventoryDigest && pinned.cards === cardsDigest;
}

/** Resolves a checked inventory against its staged executable cards, without substituting copies. */
export function nativeConstructedSetup(
  inventory: NativeConstructedInventory,
  cards: ReadonlyMap<string, Card>,
  formatId: string,
  deckIds: readonly [NativeConstructedDeckSelection, NativeConstructedDeckSelection],
  seed: string,
): GameSetup {
  const format = inventory.formats.find((entry) => entry.id === formatId);
  if (format === undefined) throw new Error(`Unknown native Constructed format ${formatId}`);
  const resolve = (deckId: NativeConstructedDeckSelection): DeckList => {
    if (typeof deckId !== 'string') {
      const verdict = validateNativeConstructedDeck(
        cards,
        formatId,
        NativeConstructedSavedDeckSchema.parse(deckId),
      );
      if (!verdict.ok)
        throw new Error(verdict.findings.map(({ code, detail }) => `${code}: ${detail}`).join('; '));
      return verdict.deck;
    }
    const deck = format.decks.find((entry) => entry.id === deckId);
    if (deck === undefined) throw new Error(`Unknown native Constructed deck ${formatId}/${deckId}`);
    if (deck.native.kind === 'unavailable') {
      throw new Error(`Native Constructed deck ${formatId}/${deckId} is unavailable`);
    }
    const names = deck.cards.flatMap(({ name, count }) => Array<string>(count).fill(name));
    if (names.length !== deck.native.cardIds.length)
      throw new Error(`Native Constructed deck ${formatId}/${deckId} has the wrong copy count`);
    const orderedCards = deck.native.cardIds.map((id, index) => {
      const card = cards.get(id);
      if (card === undefined || card.id !== id || printedCardName(card) !== names[index])
        throw new Error(`Missing or mismatched native Constructed card ${id}`);
      return card;
    });
    return { name: deck.name, cards: orderedCards };
  };
  return {
    seed,
    startingLife: format.startingLife,
    startingPlayer: rollForFirst(seed).winner,
    decks: [resolve(deckIds[0]), resolve(deckIds[1])],
  };
}

/** Maximum sideboard size for 60+15 Constructed formats (CR 100.4a). */
export const CONSTRUCTED_SIDEBOARD_MAX_SIZE = 15;

const STANDARD_BASIC_ORACLE_NAMES: ReadonlySet<string> = new Set([
  'plains',
  'island',
  'swamp',
  'mountain',
  'forest',
]);

export const ConstructedSnapshotSlotSchema = z.strictObject({
  cardId: text,
  count: z.number(),
});

export const ConstructedSnapshotDeckSchema = z.strictObject({
  schemaVersion: z.literal(1),
  formatId: text,
  name: text,
  slots: z.array(ConstructedSnapshotSlotSchema).readonly(),
  sideboard: z.array(ConstructedSnapshotSlotSchema).readonly().optional(),
});
export type ConstructedSnapshotDeck = Readonly<z.infer<typeof ConstructedSnapshotDeckSchema>>;

export const HistoricalFormatLegalityPolicySchema = z.strictObject({
  formatId: text,
  name: text,
  snapshotDate: z.string().min(1).optional(),
  allowedSets: z.array(text).readonly(),
  allowedCardNames: z.array(text).readonly().optional(),
  bannedCardNames: z.array(text).readonly(),
  reprintEquivalence: z.boolean(),
  legalCardNames: z.array(text).readonly().optional(),
  minMainboardSize: z.number().int().positive().optional(),
  maxSideboardSize: z.number().int().nonnegative().optional(),
  copyLimit: z.number().int().positive().optional(),
  bo3Verified: z.boolean().optional(),
});
export type HistoricalFormatLegalityPolicy = Readonly<z.infer<typeof HistoricalFormatLegalityPolicySchema>>;

export type SnapshotMatchMode = 'bo1' | 'bo3';

export type SnapshotModeStatus =
  | { readonly ready: true }
  | { readonly ready: false; readonly code: 'unverified-bo3'; readonly message: string };

export interface SnapshotModeReadiness {
  readonly bo1: { readonly ready: true };
  readonly bo3: SnapshotModeStatus;
}

export type ConstructedSnapshotFindingCode =
  | 'wrong-format'
  | 'unsupported-card'
  | 'banned-card'
  | 'invalid-count'
  | 'deck-size'
  | 'sideboard-size'
  | 'copy-limit';

export interface ConstructedSnapshotFinding {
  readonly code: ConstructedSnapshotFindingCode;
  readonly detail: string;
}

export interface ConstructedSnapshotDeckList {
  readonly name: string;
  readonly cards: readonly Card[];
  readonly sideboard: readonly Card[];
}

export type ConstructedSnapshotVerdict =
  | {
      readonly ok: true;
      readonly formatId: string;
      readonly mainboardCount: number;
      readonly sideboardCount: number;
      readonly deck: ConstructedSnapshotDeckList;
      readonly modeReadiness: SnapshotModeReadiness;
    }
  | {
      readonly ok: false;
      readonly formatId: string;
      readonly mainboardCount: number;
      readonly sideboardCount: number;
      readonly findings: readonly ConstructedSnapshotFinding[];
      readonly modeReadiness: SnapshotModeReadiness;
    };

function normalizeOracleKey(name: string): string {
  return name.trim().toLowerCase();
}

function buildSnapshotModeReadiness(policy: HistoricalFormatLegalityPolicy): SnapshotModeReadiness {
  return {
    bo1: { ready: true },
    bo3:
      policy.bo3Verified === true
        ? { ready: true }
        : {
            ready: false,
            code: 'unverified-bo3',
            message: `Bo3 sideboarding is unverified for ${policy.formatId}; only Game 1 (Bo1) launch is enabled.`,
          },
  };
}

function cardIsBanned(card: Card, bannedKeys: ReadonlySet<string>): boolean {
  return (
    bannedKeys.has(normalizeOracleKey(card.name)) || bannedKeys.has(normalizeOracleKey(printedCardName(card)))
  );
}

/**
 * Validates a historical Constructed snapshot deck (60+15 mainboard/sideboard) against an
 * explicit format policy without altering single-set/dual-set `cardBelongsToFormat` rules.
 */
export function validateConstructedSnapshotDeck(
  cards: ReadonlyMap<string, Card>,
  policyInput: HistoricalFormatLegalityPolicy,
  deck: ConstructedSnapshotDeck,
): ConstructedSnapshotVerdict {
  const policy = HistoricalFormatLegalityPolicySchema.parse(policyInput);
  const modeReadiness = buildSnapshotModeReadiness(policy);
  const findings: ConstructedSnapshotFinding[] = [];
  if (deck.formatId !== policy.formatId) {
    findings.push({ code: 'wrong-format', detail: deck.formatId });
  }

  const allowedSetCodes = new Set(policy.allowedSets.map((code) => code.trim().toLowerCase()));
  const allowedCardKeys = new Set((policy.allowedCardNames ?? []).map(normalizeOracleKey));
  const legalReprintKeys = new Set((policy.legalCardNames ?? []).map(normalizeOracleKey));
  const bannedKeys = new Set(policy.bannedCardNames.map(normalizeOracleKey));

  // Derive the Oracle names present in allowedSets from the provided card pool for reprint equivalence.
  const allowedPoolKeys = new Set<string>();
  if (policy.reprintEquivalence) {
    for (const candidate of cards.values()) {
      if (allowedSetCodes.has(candidate.set.code.toLowerCase())) {
        allowedPoolKeys.add(normalizeOracleKey(candidate.name));
        allowedPoolKeys.add(normalizeOracleKey(printedCardName(candidate)));
      }
    }
  }

  const isCardLegalInPolicy = (card: Card): boolean => {
    if (allowedSetCodes.has(card.set.code.toLowerCase())) return true;
    const oracleKey = normalizeOracleKey(card.name);
    const printedKey = normalizeOracleKey(printedCardName(card));
    if (allowedCardKeys.has(oracleKey) || allowedCardKeys.has(printedKey)) return true;
    if (!policy.reprintEquivalence) return false;
    if (
      allowedPoolKeys.has(oracleKey) ||
      allowedPoolKeys.has(printedKey) ||
      legalReprintKeys.has(oracleKey) ||
      legalReprintKeys.has(printedKey)
    ) {
      return true;
    }
    return (
      allowedSetCodes.size > 0 &&
      isBasicLand(card) &&
      !card.supertypes.includes('snow') &&
      STANDARD_BASIC_ORACLE_NAMES.has(oracleKey)
    );
  };

  let runningTotal = 0;
  const resolveSlots = (slots: readonly { readonly cardId: string; readonly count: number }[]) => {
    let sectionTotal = 0;
    const resolved: { readonly card: Card; readonly count: number }[] = [];
    for (const { cardId, count } of slots) {
      if (!Number.isSafeInteger(count) || count < 1 || count > 65535 - runningTotal) {
        findings.push({ code: 'invalid-count', detail: cardId });
        continue;
      }
      runningTotal += count;
      sectionTotal += count;
      const card = cards.get(cardId);
      if (card === undefined || card.id !== cardId) {
        findings.push({ code: 'unsupported-card', detail: cardId });
        continue;
      }
      if (cardIsBanned(card, bannedKeys)) {
        findings.push({ code: 'banned-card', detail: card.name });
        continue;
      }
      if (!isCardLegalInPolicy(card)) {
        findings.push({ code: 'unsupported-card', detail: cardId });
        continue;
      }
      resolved.push({ card, count });
    }
    return { sectionTotal, resolved };
  };

  const main = resolveSlots(deck.slots);
  const side = resolveSlots(deck.sideboard ?? []);
  const minMainboard = policy.minMainboardSize ?? CONSTRUCTED_DECK_SIZE;
  const maxSideboard = policy.maxSideboardSize ?? CONSTRUCTED_SIDEBOARD_MAX_SIZE;
  const copyLimit = policy.copyLimit ?? CONSTRUCTED_COPY_LIMIT;

  if (main.sectionTotal < minMainboard) {
    findings.push({ code: 'deck-size', detail: String(main.sectionTotal) });
  }
  if (side.sectionTotal > maxSideboard) {
    findings.push({ code: 'sideboard-size', detail: String(side.sectionTotal) });
  }

  const displayNames = new Map<string, string>();
  const combinedNormalized: Card[] = [];
  for (const { card, count } of [...main.resolved, ...side.resolved]) {
    const key = normalizeOracleKey(card.name);
    if (!displayNames.has(key)) displayNames.set(key, card.name);
    const normalizedCard: Card = key === card.name ? card : { ...card, name: key };
    for (let i = 0; i < count; i += 1) combinedNormalized.push(normalizedCard);
  }
  for (const { name } of copyExcesses(combinedNormalized, copyLimit)) {
    findings.push({ code: 'copy-limit', detail: displayNames.get(name) ?? name });
  }

  if (findings.length > 0) {
    return {
      ok: false,
      formatId: policy.formatId,
      mainboardCount: main.sectionTotal,
      sideboardCount: side.sectionTotal,
      findings,
      modeReadiness,
    };
  }

  return {
    ok: true,
    formatId: policy.formatId,
    mainboardCount: main.sectionTotal,
    sideboardCount: side.sectionTotal,
    deck: {
      name: deck.name,
      cards: main.resolved.flatMap(({ card, count }) => Array<Card>(count).fill(card)),
      sideboard: side.resolved.flatMap(({ card, count }) => Array<Card>(count).fill(card)),
    },
    modeReadiness,
  };
}

/** Returns whether a validated snapshot deck can launch in the requested match mode. */
export function canLaunchSnapshotDeck(
  verdict: ConstructedSnapshotVerdict,
  mode: SnapshotMatchMode = 'bo1',
): boolean {
  if (!verdict.ok) return false;
  return mode === 'bo1' ? verdict.modeReadiness.bo1.ready : verdict.modeReadiness.bo3.ready;
}

/** Enforces snapshot deck legality and mode readiness, refusing unverified Bo3 launches. */
export function assertLaunchableSnapshotDeck(
  verdict: ConstructedSnapshotVerdict,
  mode: SnapshotMatchMode = 'bo1',
): ConstructedSnapshotDeckList {
  if (!verdict.ok) {
    throw new Error(verdict.findings.map(({ code, detail }) => `${code}: ${detail}`).join('; '));
  }
  if (mode === 'bo3' && !verdict.modeReadiness.bo3.ready) {
    throw new Error(`${verdict.modeReadiness.bo3.code}: ${verdict.modeReadiness.bo3.message}`);
  }
  return verdict.deck;
}
