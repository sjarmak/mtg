/**
 * Classic Limited GP / Pro Tour Events, curated 100%-compiled 40-card Draft
 * Showcase Matchups (`dealLimitedShowcaseMatch`), and Classics grouping helpers
 * (`By Era`, `By Tournament`, `By Sets Covered`, `By Year`).
 */
import { createElement as h } from 'react';
import type { ReactElement } from 'react';
import type { Card } from '@mtg/dsl';
import type { DeckList } from '@mtg/kernel';
import type { Opponent } from './availability';
import rawClassicLimitedBundle from './classic-limited-bundle.json';
import {
  CLASSIC_LIMITED_COHORT_PREFIX,
  CLASSIC_LIMITED_ENTRY_PREFIX,
  CLASSIC_LIMITED_EVENT_SPECS,
  ClassicLimitedBundleSchema,
  type ClassicLimitedBundle,
  type ClassicLimitedDeck,
  type ClassicLimitedEventSpec,
  type ClassicLimitedShowcaseEvent,
} from './classic-limited-specs';
import { dealDeckMatch, type DealOptions, type DealtGame } from './deal';
import type {
  PlayLibraryBoosterSlot,
  PlayLibraryDeckOption,
  PlayLibraryDeviceSnapshot,
  PlayLibraryEntry,
  PlayLibraryLaunchTarget,
  PlayLibraryStatus,
} from './play-library-model';

export {
  CLASSIC_LIMITED_COHORT_PREFIX,
  CLASSIC_LIMITED_DECK_SIZE,
  CLASSIC_LIMITED_ENTRY_PREFIX,
  CLASSIC_LIMITED_EVENT_SPECS,
  CLASSIC_LIMITED_LAND_COUNT,
  CLASSIC_LIMITED_SPELL_COUNT,
  ClassicLimitedBundleSchema,
  ClassicLimitedDeckSchema,
  ClassicLimitedShowcaseEventSchema,
  ClassicLimitedSlotSchema,
  type ClassicLimitedBundle,
  type ClassicLimitedDeck,
  type ClassicLimitedDeckSpec,
  type ClassicLimitedEventSpec,
  type ClassicLimitedFavoriteTier,
  type ClassicLimitedShowcaseEvent,
  type ClassicLimitedSlot,
} from './classic-limited-specs';

export const CLASSIC_LIMITED_FORMAT_FILTERS = [
  'All Classics',
  'Standard',
  'Modern',
  'Limited GP/PT',
] as const;
export type ClassicLimitedFormatFilter = (typeof CLASSIC_LIMITED_FORMAT_FILTERS)[number];

export const CLASSIC_LIMITED_GROUP_MODES = ['By Era', 'By Tournament', 'By Sets Covered', 'By Year'] as const;
export type ClassicLimitedGroupMode = (typeof CLASSIC_LIMITED_GROUP_MODES)[number];

export const CLASSIC_LIMITED_BUNDLE: ClassicLimitedBundle =
  ClassicLimitedBundleSchema.parse(rawClassicLimitedBundle);

const CARDS_BY_ID: ReadonlyMap<string, Card> = new Map(
  CLASSIC_LIMITED_BUNDLE.cards.map((card) => [card.id, card]),
);

const ART_BY_NAME: Readonly<Record<string, string>> = (() => {
  const byName: Record<string, string> = {};
  for (const card of CLASSIC_LIMITED_BUNDLE.cards) {
    const uri = CLASSIC_LIMITED_BUNDLE.art[card.id];
    if (uri === undefined || uri.length === 0) continue;
    const key = card.name.trim().toLocaleLowerCase();
    if (byName[key] === undefined) byName[key] = uri;
  }
  return byName;
})();

const SPEC_BY_ID: ReadonlyMap<string, ClassicLimitedEventSpec> = new Map(
  CLASSIC_LIMITED_EVENT_SPECS.map((spec) => [spec.id, spec]),
);

const SHOWCASE_BY_ID: ReadonlyMap<string, ClassicLimitedShowcaseEvent> = new Map(
  CLASSIC_LIMITED_BUNDLE.events.map((event) => [event.id, event]),
);

const STANDARD_15_SLOTS: readonly PlayLibraryBoosterSlot[] = [
  { slot: 'Rare / Mythic', count: 1 },
  { slot: 'Uncommon', count: 3 },
  { slot: 'Common', count: 10 },
  { slot: 'Basic Land', count: 1 },
];

export function classicLimitedCards(): readonly Card[] {
  return CLASSIC_LIMITED_BUNDLE.cards;
}

export function classicLimitedArtById(): Readonly<Record<string, string>> {
  return CLASSIC_LIMITED_BUNDLE.art;
}

export function classicLimitedBackArtById(): Readonly<Record<string, string>> {
  return CLASSIC_LIMITED_BUNDLE.backArt ?? {};
}

export function classicLimitedArtByName(): Readonly<Record<string, string>> {
  return ART_BY_NAME;
}

export function isClassicLimitedCohortId(cohortId: string): boolean {
  return cohortId.startsWith(CLASSIC_LIMITED_COHORT_PREFIX);
}

export function isClassicLimitedEventEntry(entry: PlayLibraryEntry): boolean {
  return entry.id.startsWith(CLASSIC_LIMITED_ENTRY_PREFIX);
}

function stripCohortPrefix(cohortIdOrEventId: string): string {
  return cohortIdOrEventId.startsWith(CLASSIC_LIMITED_COHORT_PREFIX)
    ? cohortIdOrEventId.slice(CLASSIC_LIMITED_COHORT_PREFIX.length)
    : cohortIdOrEventId;
}

export function resolveClassicLimitedEvent(cohortIdOrEventId: string): {
  readonly spec: ClassicLimitedEventSpec;
  readonly showcase: ClassicLimitedShowcaseEvent;
} {
  const eventId = stripCohortPrefix(cohortIdOrEventId);
  const spec = SPEC_BY_ID.get(eventId);
  const showcase = SHOWCASE_BY_ID.get(eventId);
  if (spec === undefined || showcase === undefined) {
    throw new Error(`Unknown Classic Limited Showcase event "${cohortIdOrEventId}".`);
  }
  return { spec, showcase };
}

export function resolveClassicLimitedDeckList(
  cohortIdOrEventId: string,
  deckId: string,
): {
  readonly spec: ClassicLimitedEventSpec;
  readonly deck: ClassicLimitedDeck;
  readonly list: DeckList;
} {
  const { spec, showcase } = resolveClassicLimitedEvent(cohortIdOrEventId);
  const deck = showcase.decks.find((candidate) => candidate.id === deckId);
  if (deck === undefined) {
    throw new Error(`Unknown deck "${deckId}" in Classic Limited event "${spec.title}".`);
  }
  const cards = deck.cardIds.map((cardId) => {
    const card = CARDS_BY_ID.get(cardId);
    if (card === undefined) {
      throw new Error(`Classic Limited bundle is missing compiled card "${cardId}" for "${deck.id}".`);
    }
    return card;
  });
  return {
    spec,
    deck,
    list: {
      name: deck.name,
      cards,
    },
  };
}

/**
 * Deals a 40-card Classic Limited Draft Showcase Match between two curated
 * set-native decks, returning a `DealtGame` ready for `LiveGame`.
 */
export function dealLimitedShowcaseMatch(
  cohortIdOrEventId: string,
  deckId: string,
  opponentDeckId: string,
  options: DealOptions = {},
): DealtGame {
  const yours = resolveClassicLimitedDeckList(cohortIdOrEventId, deckId);
  const theirs = resolveClassicLimitedDeckList(cohortIdOrEventId, opponentDeckId);
  return dealDeckMatch(yours.list, theirs.list, {
    ...options,
    youName: options.youName ?? yours.list.name,
    opponentName: options.opponentName ?? theirs.list.name,
  });
}

function findSetRow(snapshot: PlayLibraryDeviceSnapshot | undefined, setId: string) {
  if (snapshot === undefined) return undefined;
  const lower = setId.toLocaleLowerCase();
  return snapshot.stagedSets.find(
    (row) =>
      row.origin === 'official' &&
      (row.stem.toLocaleLowerCase() === lower || (row.code ?? '').toLocaleLowerCase() === lower),
  );
}

function limitedModeAvailability(
  snapshot: PlayLibraryDeviceSnapshot | undefined,
  setId: string,
): {
  readonly draftTarget: PlayLibraryLaunchTarget | null;
  readonly sealedTarget: PlayLibraryLaunchTarget | null;
} {
  if (snapshot === undefined) {
    return { draftTarget: null, sealedTarget: null };
  }
  const row = findSetRow(snapshot, setId);
  const printedRow = snapshot.printedFormats.find((item) => item.id === setId);
  const nativeDraft = row?.nativeLimitedModes?.includes('draft') === true;
  const nativeSealed = row?.nativeLimitedModes?.includes('sealed') === true;
  const forgeDraft =
    !snapshot.nativeOnly &&
    printedRow?.availability.draft === 'available' &&
    printedRow.availability.play.status !== 'unavailable';
  const forgeSealed =
    !snapshot.nativeOnly &&
    printedRow?.availability.sealed === 'available' &&
    printedRow.availability.play.status !== 'unavailable';

  const draftStem = nativeDraft && row !== undefined ? row.stem : `printed:${setId}`;
  const sealedStem = nativeSealed && row !== undefined ? row.stem : `printed:${setId}`;

  return {
    draftTarget: nativeDraft || forgeDraft ? { kind: 'draft', sourceStem: draftStem } : null,
    sealedTarget: nativeSealed || forgeSealed ? { kind: 'sealed', sourceStem: sealedStem } : null,
  };
}

function playableStatus(bundled: boolean, missingReason: string): PlayLibraryStatus {
  if (bundled) {
    return {
      compiled: true,
      qualified: true,
      bundled: true,
      playable: true,
      kind: 'playable',
      pillLabel: 'Playable on this device',
    };
  }
  return {
    compiled: true,
    qualified: true,
    bundled: false,
    playable: false,
    kind: 'qualified-not-bundled',
    pillLabel: 'Qualified · Not Bundled',
    blockingReason: missingReason,
  };
}

function toDeckOption(deck: ClassicLimitedDeck): PlayLibraryDeckOption {
  return {
    id: deck.id,
    name: deck.name,
    archetype: deck.archetype,
    style: deck.style,
    colors: deck.colors,
    main: deck.slots.map((slot) => ({ name: slot.name, count: slot.count, category: slot.category })),
    sideboard: [],
  };
}

function favoriteLabel(spec: ClassicLimitedEventSpec): string | null {
  if (spec.favoriteTier === 'top5' && spec.favoriteRank !== undefined) {
    return `Top ${String(spec.favoriteRank)} Favorite`;
  }
  if (spec.favoriteTier === 'core-favorite') {
    return 'Favorite Core Set';
  }
  return null;
}

export function buildClassicLimitedEventEntries(
  snapshot: PlayLibraryDeviceSnapshot,
): readonly PlayLibraryEntry[] {
  const entries: PlayLibraryEntry[] = [];

  for (const spec of CLASSIC_LIMITED_EVENT_SPECS) {
    const { draftTarget } = limitedModeAvailability(snapshot, spec.setId);
    const showcase = SHOWCASE_BY_ID.get(spec.id);
    const tierNote = favoriteLabel(spec);
    const searchTerms = [
      spec.setCode,
      spec.setId,
      ...spec.setsCovered,
      spec.setsCoveredLabel,
      spec.tournamentName,
      spec.eventLabel,
      String(spec.year),
      spec.date,
      spec.classicEraGroup,
      'Limited GP/PT',
      'Limited',
      'Draft',
      'Sealed',
      ...(tierNote === null ? [] : [tierNote]),
    ];

    if (showcase !== undefined) {
      const [deckA, deckB] = showcase.decks;
      const colors = [...new Set([...deckA.colors, ...deckB.colors])];
      const styles = [...new Set([deckA.style, deckB.style])];
      const subtitlePrefix = tierNote === null ? '' : `${tierNote} · `;

      entries.push({
        id: `${CLASSIC_LIMITED_ENTRY_PREFIX}${spec.id}`,
        title: spec.title,
        subtitle: `${subtitlePrefix}${deckA.name} vs ${deckB.name} · 40-card Draft showcase`,
        eventLabel: `${spec.eventLabel} · ${spec.setsCovered.join(' / ')}`,
        blurb: spec.blurb,
        featuredClassic: true,
        shelf: 'classic',
        format: 'Limited',
        styles: [...styles, 'Limited'],
        era: spec.era,
        classicEraGroup: spec.classicEraGroup,
        searchTerms,
        mode: 'Draft',
        formatCode: spec.formatCode,
        colors,
        engine: 'kernel',
        lanSupported: false,
        lanReason: '40-card Limited Draft Showcase matches play offline against the native bot.',
        status: playableStatus(true, ''),
        provenance: {
          source: `Curated Limited Event Showcase · ${spec.setCode}`,
          event: spec.tournamentName,
          date: spec.date,
          rulesNote: spec.rulesNote,
          formatLabel: 'Limited GP/PT',
          pairingKind: 'app-curated',
          pairingBadge: 'Curated Event Draft Matchup',
        },
        contents: {
          kind: 'decklist',
          deckName: deckA.name,
          main: deckA.slots.map((slot) => ({ name: slot.name, count: slot.count, category: slot.category })),
          sideboard: [],
          opponentDeckName: deckB.name,
          opponentMain: deckB.slots.map((slot) => ({
            name: slot.name,
            count: slot.count,
            category: slot.category,
          })),
          opponentSideboard: [],
          formatId: `${CLASSIC_LIMITED_COHORT_PREFIX}${spec.id}`,
          deckId: deckA.id,
          opponentDeckId: deckB.id,
          deckOptions: [toDeckOption(deckA), toDeckOption(deckB)],
        },
        launch: {
          kind: 'historical-match',
          cohortId: `${CLASSIC_LIMITED_COHORT_PREFIX}${spec.id}`,
          deckId: deckA.id,
          opponentDeckId: deckB.id,
        },
      });
    } else {
      const bundled = draftTarget !== null;
      const missingReason = `${spec.title} (${spec.setCode}) Draft & Sealed bundle is not staged on this device.`;
      entries.push({
        id: `${CLASSIC_LIMITED_ENTRY_PREFIX}${spec.id}`,
        title: spec.title,
        subtitle: `${spec.setsCoveredLabel} · Limited GP/PT event`,
        eventLabel: `${spec.eventLabel} · ${spec.setsCovered.join(' / ')}`,
        blurb: spec.blurb,
        featuredClassic: true,
        shelf: 'classic',
        format: 'Limited',
        styles: ['Limited'],
        era: spec.era,
        classicEraGroup: spec.classicEraGroup,
        searchTerms,
        mode: 'Draft',
        formatCode: spec.formatCode,
        colors: ['W', 'U', 'B', 'R', 'G'],
        engine: 'kernel',
        lanSupported: bundled && snapshot.lanAvailable,
        ...(snapshot.lanAvailable ? {} : { lanReason: 'LAN drafting room is not wired on this page.' }),
        status: playableStatus(bundled, missingReason),
        provenance: {
          source: bundled
            ? `Native Limited Bundle · ${spec.setCode}`
            : `Qualified Limited Catalog · ${spec.setCode}`,
          event: spec.tournamentName,
          date: spec.date,
          rulesNote: spec.rulesNote,
          formatLabel: 'Limited GP/PT',
        },
        contents: {
          kind: 'booster',
          packCount: 3,
          cardsPerPack: 15,
          slots: STANDARD_15_SLOTS,
          notes: spec.blurb,
        },
        launch:
          draftTarget ??
          ({
            kind: 'unavailable',
            reason: missingReason,
          } satisfies PlayLibraryLaunchTarget),
      });
    }
  }

  return entries;
}

export function classicLimitedSpecForEntry(entry: PlayLibraryEntry): ClassicLimitedEventSpec | undefined {
  if (!isClassicLimitedEventEntry(entry)) return undefined;
  return SPEC_BY_ID.get(entry.id.slice(CLASSIC_LIMITED_ENTRY_PREFIX.length));
}

export function renderClassicLimitedEventActions(input: {
  readonly entry: PlayLibraryEntry;
  readonly snapshot: PlayLibraryDeviceSnapshot | undefined;
  readonly onLaunch: (entry: PlayLibraryEntry, target: PlayLibraryLaunchTarget, opponent: Opponent) => void;
}): ReactElement | null {
  const spec = classicLimitedSpecForEntry(input.entry);
  if (spec === undefined) return null;
  const { draftTarget, sealedTarget } = limitedModeAvailability(input.snapshot, spec.setId);
  const showDraftButton = input.entry.launch.kind !== 'draft';
  if (!showDraftButton && sealedTarget === null && draftTarget === null) return null;

  return h(
    'div',
    { className: 'mtg-lib-card__actions-row mtg-lib-classic-limited-actions' },
    showDraftButton
      ? h(
          'button',
          {
            type: 'button',
            className: 'mtg-btn',
            'aria-label': `Start Draft — ${spec.title}`,
            disabled: draftTarget === null,
            title:
              draftTarget === null ? `${spec.setCode} Draft bundle is not staged on this device` : undefined,
            onClick: () => {
              if (draftTarget !== null) input.onLaunch(input.entry, draftTarget, 'bot');
            },
          },
          'Start Draft',
        )
      : null,
    h(
      'button',
      {
        type: 'button',
        className: 'mtg-btn',
        'aria-label': `Start Sealed — ${spec.title}`,
        disabled: sealedTarget === null,
        title:
          sealedTarget === null ? `${spec.setCode} Sealed bundle is not staged on this device` : undefined,
        onClick: () => {
          if (sealedTarget !== null) input.onLaunch(input.entry, sealedTarget, 'bot');
        },
      },
      'Start Sealed',
    ),
  );
}

export function matchesClassicFormatFilter(
  entry: PlayLibraryEntry,
  filter: ClassicLimitedFormatFilter,
): boolean {
  switch (filter) {
    case 'All Classics':
      return (
        entry.format === 'Standard (Historical)' ||
        entry.format === 'Modern Classics' ||
        isClassicLimitedEventEntry(entry)
      );
    case 'Standard':
      return entry.format === 'Standard (Historical)';
    case 'Modern':
      return entry.format === 'Modern Classics';
    case 'Limited GP/PT':
      return isClassicLimitedEventEntry(entry);
  }
}

function tournamentHeadingFor(entry: PlayLibraryEntry): string {
  const limitedSpec = classicLimitedSpecForEntry(entry);
  if (limitedSpec !== undefined) return limitedSpec.tournamentName;

  if (entry.provenance.event !== undefined && entry.provenance.event.length > 0) {
    const raw = entry.provenance.event.split('·')[0]?.trim() ?? entry.provenance.event;
    return raw.replace(/\s+(?:Top\s+\d+|Finals)$/u, '').trim() || raw;
  }
  return entry.title.split('—')[0]?.trim() ?? entry.title;
}

function setsCoveredHeadingFor(entry: PlayLibraryEntry): string {
  const limitedSpec = classicLimitedSpecForEntry(entry);
  if (limitedSpec !== undefined) return limitedSpec.setsCoveredLabel;

  const source = entry.provenance.source;
  const parenMatch = /\(([^)]+Standard[^)]*)\)/u.exec(source);
  if (parenMatch?.[1] !== undefined) return parenMatch[1];
  if (entry.format === 'Modern Classics') return 'Modern (8ED–Current Snapshot)';
  return entry.era === '2011–2017 Classics' ? '2011–2017 Standard Sets' : entry.era;
}

function yearHeadingFor(entry: PlayLibraryEntry): string {
  const limitedSpec = classicLimitedSpecForEntry(entry);
  if (limitedSpec !== undefined) return String(limitedSpec.year);

  const dateMatch = /\b((?:19|20)\d{2})\b/u.exec(entry.provenance.date ?? '');
  if (dateMatch?.[1] !== undefined) return dateMatch[1];
  const eventMatch = /\b((?:19|20)\d{2})\b/u.exec(entry.eventLabel ?? entry.classicEraGroup ?? '');
  if (eventMatch?.[1] !== undefined) return eventMatch[1];
  return 'Other Classics';
}

export interface ClassicGroupBucket {
  readonly heading: string;
  readonly items: readonly PlayLibraryEntry[];
}

export function groupClassicsEntries(
  entries: readonly PlayLibraryEntry[],
  mode: ClassicLimitedGroupMode,
  groupByEra: (items: readonly PlayLibraryEntry[]) => readonly ClassicGroupBucket[],
): readonly ClassicGroupBucket[] {
  if (mode === 'By Era') return groupByEra(entries);

  const grouped = new Map<string, PlayLibraryEntry[]>();
  const keyFn =
    mode === 'By Tournament'
      ? tournamentHeadingFor
      : mode === 'By Sets Covered'
        ? setsCoveredHeadingFor
        : yearHeadingFor;

  for (const entry of entries) {
    const heading = keyFn(entry);
    const bucket = grouped.get(heading);
    if (bucket !== undefined) bucket.push(entry);
    else grouped.set(heading, [entry]);
  }

  const buckets: ClassicGroupBucket[] = [...grouped.entries()].map(([heading, items]) => ({
    heading,
    items,
  }));

  if (mode === 'By Year') {
    buckets.sort((a, b) => a.heading.localeCompare(b.heading));
  }
  return buckets;
}
