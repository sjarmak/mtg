/**
 * Quick Format Emblems: toggleable global format modifiers (`Omniscience`,
 * `Cascade`, `Treasure-per-Upkeep`) configured on `GameSetup` and carried in
 * `GameState.config.quickEmblems`.
 */
import type { Card } from '@mtg/dsl';
import { parseCard, STANDARD_TREASURE_TOKEN } from '@mtg/dsl';
import type { GameEvent } from './events';
import type { ObjectId } from './ids';
import type { GameState } from './state';
import type { PendingTrigger } from './triggers';

export const QUICK_FORMAT_EMBLEMS = ['omniscience', 'cascade', 'treasure-per-upkeep'] as const;
export type QuickFormatEmblem = (typeof QUICK_FORMAT_EMBLEMS)[number];

export interface QuickFormatEmblemMeta {
  readonly id: QuickFormatEmblem;
  readonly name: string;
  readonly shortLabel: string;
  readonly badge: string;
  readonly description: string;
}

export const QUICK_FORMAT_EMBLEM_META: Readonly<Record<QuickFormatEmblem, QuickFormatEmblemMeta>> = {
  omniscience: {
    id: 'omniscience',
    name: 'Omniscience',
    shortLabel: 'Omniscience',
    badge: 'Omni',
    description: 'Players may cast spells from their hand without paying their mana costs.',
  },
  cascade: {
    id: 'cascade',
    name: 'Cascade',
    shortLabel: 'Cascade',
    badge: 'Cascade',
    description:
      'The first spell each player casts each turn has cascade (in Momir, also creates a bonus random creature with mana value X - 1).',
  },
  'treasure-per-upkeep': {
    id: 'treasure-per-upkeep',
    name: 'Treasure-per-Upkeep',
    shortLabel: 'Treasure-per-Upkeep',
    badge: 'Treasure',
    description: "At the beginning of each player's upkeep, that player creates a Treasure token.",
  },
};

export const QUICK_TREASURE_EMBLEM_SOURCE_ID: ObjectId = 'quick-emblem-treasure-per-upkeep';

const EMBLEM_ORDER: ReadonlyMap<QuickFormatEmblem, number> = new Map(
  QUICK_FORMAT_EMBLEMS.map((emblem, index) => [emblem, index]),
);

let cachedTreasureEmblemCard: Card | null = null;

function quickTreasureEmblemSourceCard(): Card {
  if (cachedTreasureEmblemCard === null) {
    cachedTreasureEmblemCard = parseCard({
      kind: 'enchantment',
      id: QUICK_TREASURE_EMBLEM_SOURCE_ID,
      name: QUICK_FORMAT_EMBLEM_META['treasure-per-upkeep'].name,
      rarity: 'common',
      set: { code: 'EMB', collectorNumber: 1 },
      manaCost: {},
      abilities: [
        {
          kind: 'triggered',
          condition: 'structured',
          event: { kind: 'phase', step: 'upkeep', controller: 'you' },
          effects: [{ kind: 'createToken', count: 1, token: STANDARD_TREASURE_TOKEN }],
        },
      ],
    });
  }
  return cachedTreasureEmblemCard;
}

export function isQuickFormatEmblem(value: unknown): value is QuickFormatEmblem {
  return typeof value === 'string' && EMBLEM_ORDER.has(value as QuickFormatEmblem);
}

/** Deduplicates and canonically orders Quick Format Emblems for deterministic config digests. */
export function normalizeQuickEmblems(
  emblems: readonly QuickFormatEmblem[] | undefined,
): readonly QuickFormatEmblem[] {
  if (emblems === undefined || emblems.length === 0) return [];
  const unique = new Set<QuickFormatEmblem>();
  for (const emblem of emblems) unique.add(emblem);
  return [...unique].sort((a, b) => EMBLEM_ORDER.get(a)! - EMBLEM_ORDER.get(b)!);
}

export function quickEmblemsOf(state: GameState): readonly QuickFormatEmblem[] {
  return state.config.quickEmblems ?? [];
}

export function hasQuickEmblem(state: GameState, emblem: QuickFormatEmblem): boolean {
  return state.config.quickEmblems?.includes(emblem) === true;
}

export function quickEmblemNameFromSourceId(oid: ObjectId): string | null {
  return oid === QUICK_TREASURE_EMBLEM_SOURCE_ID
    ? QUICK_FORMAT_EMBLEM_META['treasure-per-upkeep'].name
    : null;
}

/** Emits upkeep Treasure triggers for the active player when `treasure-per-upkeep` is enabled. */
export function quickEmblemTriggersFrom(state: GameState, event: GameEvent): readonly PendingTrigger[] {
  if (
    event.type !== 'stepBegan' ||
    event.step !== 'upkeep' ||
    !hasQuickEmblem(state, 'treasure-per-upkeep')
  ) {
    return [];
  }
  return [
    {
      sourceOid: QUICK_TREASURE_EMBLEM_SOURCE_ID,
      sourceCard: quickTreasureEmblemSourceCard(),
      index: 0,
      condition: 'structured',
      controller: event.active,
      triggeringPlayer: event.active,
      sourceCharacteristics: { colors: [], subtypes: [], keywords: [] },
    },
  ];
}
