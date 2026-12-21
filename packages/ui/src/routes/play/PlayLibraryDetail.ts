/**
 * Inline Detail Sheet / Drawer over Play -> Browse.
 *
 * Renders full-height on mobile & compact handheld viewports (390x844, 960x540)
 * and as a centered modal drawer on tablet/desktop (1024x768, 1440x900).
 * Preserves the underlying PlayLibrary scroll position and filters on close, and
 * preserves sheet scroll position, selected side, and setup state across card
 * art + rules inspection.
 */
import { createElement as h, Fragment, useEffect, useMemo, useRef, useState } from 'react';
import type { ReactElement } from 'react';
import type { Card } from '@mtg/dsl';
import type { QuickFormatEmblem } from '@mtg/kernel';
import { OptionSheetSelect } from '../../app/OptionSheetSelect';
import {
  artMapsFromCards,
  resolveArtHref,
  resolveCardArt,
  withArtMapFallback,
  type ArtResolver,
} from '../../lab/art-manifest';
import { combineJumpstartPacks, JUMPSTART_PACKS, pickRandomJumpstartPacks } from '../../lab/jumpstart';
import { ReadCard } from './full-view';
import { CommanderTableSchema, type CommanderTable } from '../../lab/commander-table';
import { readNativeConstructedInventory } from '../../lab/native-constructed';
import type { NativeConstructedInventory } from '../../lab/native-constructed';
import { cardManaValue, curveFrom } from '../deck/build';
import { curveStrip } from '../deck/CurveStrip';
import { deckColorPips } from '../deck/DeckCard';
import type { ChaosSetOption } from '../draft/DraftChooser';
import type { Opponent } from './availability';
import { useDismissable } from './dismiss';
import type { ContainerNode } from './focus';
import { renderLearnToPlayDetailSection } from './learn-to-play';
import { BotChoice, useOpponent } from './opponent';
import { getMatchupBriefing } from './play-library-briefings';
import type { DeckMatchupBriefing } from './play-library-briefings';
import { createFreshSeed, type PlayLibraryLastMatchup } from './play-library-history';
import {
  cardSlotsFromDslCards,
  explorePoolStemForEntry,
  type PlayLibraryDeckSlot,
  type PlayLibraryEntry,
  type PlayLibraryLaunchTarget,
  type PlayLibraryResume,
} from './play-library-model';
import { QuickEmblemToggles } from './quick-emblems';

const inventoryCache = new Map<string, Promise<NativeConstructedInventory | null>>();
const commanderTableCache = new Map<string, Promise<CommanderTable | null>>();

function loadInventoryPreview(url: string): Promise<NativeConstructedInventory | null> {
  if (typeof fetch !== 'function') return Promise.resolve(null);
  const cached = inventoryCache.get(url);
  if (cached !== undefined) return cached;
  const promise = fetch(url)
    .then(async (response): Promise<NativeConstructedInventory | null> => {
      if (!response.ok) return null;
      const contentType = response.headers.get('content-type') ?? '';
      if (contentType.length > 0 && !contentType.toLowerCase().includes('json')) return null;
      return readNativeConstructedInventory(await response.json());
    })
    .catch(() => null)
    .then((parsed) => {
      if (parsed === null) inventoryCache.delete(url);
      return parsed;
    });
  inventoryCache.set(url, promise);
  return promise;
}

function loadCommanderTablePreview(url: string): Promise<CommanderTable | null> {
  if (typeof fetch !== 'function') return Promise.resolve(null);
  const cached = commanderTableCache.get(url);
  if (cached !== undefined) return cached;
  const promise = fetch(url)
    .then(async (response): Promise<CommanderTable | null> => {
      if (!response.ok) return null;
      const contentType = response.headers.get('content-type') ?? '';
      if (contentType.length > 0 && !contentType.toLowerCase().includes('json')) return null;
      const parsed = CommanderTableSchema.safeParse((await response.json()) as unknown);
      if (!parsed.success) return null;
      return {
        setCode: parsed.data.setCode,
        decks: parsed.data.decks,
        ...(parsed.data.art === undefined ? {} : { art: parsed.data.art }),
        ...(parsed.data.backArt === undefined ? {} : { backArt: parsed.data.backArt }),
      };
    })
    .catch(() => null)
    .then((parsed) => {
      if (parsed === null) commanderTableCache.delete(url);
      return parsed;
    });
  commanderTableCache.set(url, promise);
  return promise;
}

function useCachedPreview<T>(
  url: string | undefined,
  loader: (targetUrl: string) => Promise<T | null>,
): {
  readonly data: T | null;
  readonly loading: boolean;
} {
  const [loaded, setLoaded] = useState<{
    readonly url: string;
    readonly data: T | null;
  } | null>(null);
  useEffect(() => {
    if (url === undefined) return undefined;
    let live = true;
    void loader(url).then((data) => {
      if (live) setLoaded({ url, data });
    });
    return () => {
      live = false;
    };
  }, [url, loader]);
  if (url === undefined) return { data: null, loading: false };
  return {
    data: loaded?.url === url ? loaded.data : null,
    loading: loaded?.url !== url,
  };
}

export interface PlayLibraryDetailProps {
  readonly entry: PlayLibraryEntry;
  readonly heroArtSrc?: string | null;
  readonly initialSwapped?: boolean;
  readonly learnCompleted?: boolean;
  readonly onToggleLearnComplete?: () => void;
  readonly chaosOptions?: readonly ChaosSetOption[];
  readonly cardsByName?: ReadonlyMap<string, Card>;
  readonly artFor?: ArtResolver;
  readonly lastMatchup?: PlayLibraryLastMatchup | null;
  readonly initialQuickEmblems?: readonly QuickFormatEmblem[];
  readonly onPlayAgain?: () => void;
  readonly onClose: () => void;
  readonly onLaunch: (target: PlayLibraryLaunchTarget, opponent: Opponent) => void;
  readonly onResume?: (resume: PlayLibraryResume) => void;
  readonly onExploreCards?: (poolStem: string) => void;
}

function totalSlotCount(slots: readonly PlayLibraryDeckSlot[]): number {
  return slots.reduce((sum, slot) => sum + slot.count, 0);
}

function formatListCountsLabel(mainTotal: number, sideboardTotal: number): string {
  return sideboardTotal > 0 ? `${String(mainTotal)}+${String(sideboardTotal)}` : `${String(mainTotal)}`;
}

function resolveCardByName(cardsByName: ReadonlyMap<string, Card> | undefined, name: string): Card | null {
  if (cardsByName === undefined) return null;
  const cleaned = name
    .replace(/\s*\(Commander\)\s*$/i, '')
    .trim()
    .toLocaleLowerCase();
  return cardsByName.get(cleaned) ?? cardsByName.get(name.trim().toLocaleLowerCase()) ?? null;
}

type DecklistGroupName =
  'Commander' | 'Creatures' | 'Spells' | 'Artifacts & Enchantments' | 'Lands' | 'Other';

const DECKLIST_GROUP_ORDER: readonly DecklistGroupName[] = [
  'Commander',
  'Creatures',
  'Spells',
  'Artifacts & Enchantments',
  'Lands',
  'Other',
];

function classifySlotGroup(
  slot: PlayLibraryDeckSlot,
  resolved: Card | null,
): { readonly group: DecklistGroupName; readonly known: boolean } {
  const cat = slot.category?.trim().toLocaleLowerCase() ?? '';
  if (cat === 'commander') return { group: 'Commander', known: true };
  if (resolved !== null) {
    if (resolved.kind === 'creature') return { group: 'Creatures', known: true };
    if (resolved.kind === 'land') return { group: 'Lands', known: true };
    if (resolved.kind === 'artifact' || resolved.kind === 'enchantment') {
      return { group: 'Artifacts & Enchantments', known: true };
    }
    return { group: 'Spells', known: true };
  }
  if (cat === 'creature') return { group: 'Creatures', known: true };
  if (cat === 'land' || cat === 'basic land') return { group: 'Lands', known: true };
  if (cat === 'artifact' || cat === 'enchantment') {
    return { group: 'Artifacts & Enchantments', known: true };
  }
  if (cat === 'instant' || cat === 'sorcery' || cat === 'planeswalker' || cat === 'spell') {
    return { group: 'Spells', known: true };
  }
  return { group: 'Other', known: false };
}

function groupDecklistSlots(
  slots: readonly PlayLibraryDeckSlot[],
  cardsByName: ReadonlyMap<string, Card> | undefined,
):
  | readonly {
      readonly name: DecklistGroupName;
      readonly count: number;
      readonly slots: readonly PlayLibraryDeckSlot[];
    }[]
  | null {
  if (slots.length === 0) return null;
  const buckets = new Map<DecklistGroupName, PlayLibraryDeckSlot[]>();
  for (const name of DECKLIST_GROUP_ORDER) buckets.set(name, []);
  let anyKnown = false;
  for (const slot of slots) {
    const resolved = resolveCardByName(cardsByName, slot.name);
    const classified = classifySlotGroup(slot, resolved);
    if (classified.known) anyKnown = true;
    buckets.get(classified.group)!.push(slot);
  }
  if (!anyKnown) return null;

  return DECKLIST_GROUP_ORDER.flatMap((name) => {
    const items = buckets.get(name)!;
    if (items.length === 0) return [];
    const sorted =
      name === 'Commander'
        ? items
        : name === 'Lands'
          ? [...items].sort((a, b) => a.name.localeCompare(b.name))
          : [...items].sort((a, b) => {
              const cardA = resolveCardByName(cardsByName, a.name);
              const cardB = resolveCardByName(cardsByName, b.name);
              if (cardA !== null && cardB !== null) {
                const mvDiff = cardManaValue(cardA) - cardManaValue(cardB);
                if (mvDiff !== 0) return mvDiff;
              }
              return a.name.localeCompare(b.name);
            });
    return [{ name, count: totalSlotCount(sorted), slots: sorted }];
  });
}

function renderSlotRow(
  slot: PlayLibraryDeckSlot,
  index: number,
  onInspectCard: (name: string) => void,
  cardsByName?: ReadonlyMap<string, Card>,
): ReactElement {
  const resolved = resolveCardByName(cardsByName, slot.name);
  const metaLabel =
    slot.category ??
    (resolved === null
      ? undefined
      : resolved.kind === 'land'
        ? 'Land'
        : `${resolved.kind.charAt(0).toUpperCase() + resolved.kind.slice(1)} · MV ${String(cardManaValue(resolved))}`);
  return h(
    'li',
    { key: `${slot.name}-${String(index)}`, className: 'mtg-lib-detail__slot' },
    h(
      'button',
      {
        type: 'button',
        className: 'mtg-lib-detail__slot-btn',
        'data-inspectable': String(resolved !== null),
        'aria-label': `Inspect ${slot.name}`,
        onClick: () => onInspectCard(slot.name),
      },
      h('span', { className: 'mtg-lib-detail__slot-count' }, `${String(slot.count)}×`),
      h('span', { className: 'mtg-lib-detail__slot-name' }, slot.name),
      metaLabel === undefined ? null : h('span', { className: 'mtg-lib-detail__slot-cat' }, metaLabel),
    ),
  );
}

function computeDeckCurve(
  slots: readonly PlayLibraryDeckSlot[],
  cardsByName: ReadonlyMap<string, Card> | undefined,
): {
  readonly steps: ReturnType<typeof curveFrom>;
  readonly landCount: number;
  readonly spellCount: number;
} {
  if (cardsByName === undefined || slots.length === 0) {
    return { steps: [], landCount: 0, spellCount: 0 };
  }
  const spellEntries: { readonly manaValue: number; readonly cards: number }[] = [];
  let landCount = 0;
  let spellCount = 0;
  for (const slot of slots) {
    const card = resolveCardByName(cardsByName, slot.name);
    if (card === null) continue;
    if (card.kind === 'land') {
      landCount += slot.count;
    } else {
      spellCount += slot.count;
      spellEntries.push({ manaValue: cardManaValue(card), cards: slot.count });
    }
  }
  return {
    steps: curveFrom(spellEntries),
    landCount,
    spellCount,
  };
}

function renderDecklistSlots(
  title: string,
  slots: readonly PlayLibraryDeckSlot[],
  onInspectCard: (name: string) => void,
  cardsByName?: ReadonlyMap<string, Card>,
  emptyNote?: string,
  groupedByType = false,
): ReactElement {
  const total = totalSlotCount(slots);
  const groups = groupedByType ? groupDecklistSlots(slots, cardsByName) : null;
  return h(
    'div',
    { className: 'mtg-lib-detail__list-group' },
    h(
      'div',
      { className: 'mtg-lib-detail__list-head' },
      h('span', { className: 'mtg-lib-detail__list-title' }, title),
      h('span', { className: 'mtg-lib-detail__list-count' }, `${String(total)} cards`),
    ),
    slots.length === 0
      ? h('p', { className: 'mtg-lib-detail__list-empty' }, emptyNote ?? 'No cards in this section.')
      : groups !== null
        ? h(
            'div',
            { className: 'mtg-lib-detail__grouped-lists' },
            ...groups.map((grp) =>
              h(
                'div',
                { key: grp.name, className: 'mtg-lib-detail__subgroup' },
                h(
                  'div',
                  { className: 'mtg-lib-detail__subgroup-head' },
                  h('span', { className: 'mtg-lib-detail__subgroup-title' }, grp.name),
                  h('span', { className: 'mtg-lib-detail__list-count' }, String(grp.count)),
                ),
                h(
                  'ul',
                  { className: 'mtg-lib-detail__slots' },
                  ...grp.slots.map((slot, index) => renderSlotRow(slot, index, onInspectCard, cardsByName)),
                ),
              ),
            ),
          )
        : h(
            'ul',
            { className: 'mtg-lib-detail__slots' },
            ...slots.map((slot, index) => renderSlotRow(slot, index, onInspectCard, cardsByName)),
          ),
  );
}

function ctaLabel(entry: PlayLibraryEntry, opponent: Opponent): string {
  if (!entry.status.playable) return 'Unavailable on this device';
  if (opponent === 'lan') return `Play ${entry.mode} over LAN`;
  switch (entry.launch.kind) {
    case 'draft':
      return 'Start Draft';
    case 'chaos-draft':
      return 'Start Chaos Draft';
    case 'supreme-draft':
      return 'Start Supreme Draft';
    case 'sealed':
      return 'Open Sealed Pool';
    case 'pack-wars':
      return 'Play Pack Wars';
    case 'commander-1v1':
    case 'printed-commander':
      return 'Play Commander 1v1';
    case 'momir':
      return `Play ${entry.title}`;
    case 'battle-box':
      return `Play ${entry.title}`;
    case 'jumpstart':
      return entry.launch.randomize === true ? 'Play Random Mashup' : 'Play Jumpstart Mashup';
    case 'cube-draft':
      return 'Draft Legacy Cube';
    case 'native-cube-draft':
      return `Draft ${entry.title}`;
    case 'historical-match':
    case 'learn-to-play':
    case 'native-constructed':
    case 'precon':
      return 'Play Match';
    case 'unavailable':
      return 'Unavailable on this device';
  }
}

type TwoDeckMatchupLaunch =
  | Extract<
      PlayLibraryLaunchTarget,
      {
        readonly kind:
          'historical-match' | 'learn-to-play' | 'native-constructed' | 'precon' | 'printed-commander';
      }
    >
  | (Extract<PlayLibraryLaunchTarget, { readonly kind: 'commander-1v1' }> & {
      readonly deckId: string;
      readonly opponentDeckId: string;
    });

function isTwoDeckMatchupLaunch(target: PlayLibraryLaunchTarget): target is TwoDeckMatchupLaunch {
  if (target.kind === 'commander-1v1') {
    return target.deckId !== undefined && target.opponentDeckId !== undefined;
  }
  return (
    target.kind === 'historical-match' ||
    target.kind === 'learn-to-play' ||
    target.kind === 'native-constructed' ||
    target.kind === 'precon' ||
    target.kind === 'printed-commander'
  );
}

function renderDeckBriefingCard(
  deckBrief: DeckMatchupBriefing,
  roleLabel: string,
  onInspectCard: (name: string) => void,
): ReactElement {
  return h(
    'article',
    {
      key: deckBrief.deckId,
      className: 'mtg-lib-briefing__deck',
      'aria-label': `${deckBrief.deckLabel} briefing`,
    },
    h(
      'div',
      { className: 'mtg-lib-briefing__deck-head' },
      h('span', { className: 'mtg-lib-tag' }, roleLabel),
      h('h4', { className: 'mtg-lib-briefing__deck-title' }, deckBrief.deckLabel),
    ),
    h(
      'dl',
      { className: 'mtg-lib-briefing__points' },
      h('dt', null, 'Keepable opener'),
      h('dd', null, deckBrief.keepableOpener),
      h('dt', null, 'Turns 1–4'),
      h('dd', null, deckBrief.turnsOneToFour),
      h('dt', null, 'Key cards to recognize'),
      h(
        'dd',
        { className: 'mtg-lib-briefing__keycards' },
        ...deckBrief.keyCards.map((cardName) =>
          h(
            'button',
            {
              key: cardName,
              type: 'button',
              className: 'mtg-chip mtg-lib-briefing__card-chip',
              onClick: () => onInspectCard(cardName),
            },
            cardName,
          ),
        ),
      ),
      h('dt', null, 'Mistake to avoid'),
      h('dd', null, deckBrief.mistakeToAvoid),
    ),
  );
}

export function PlayLibraryDetail(props: PlayLibraryDetailProps): ReactElement {
  const { entry } = props;
  const dialogRef = useRef<ContainerNode | null>(null);
  const cardPeekRef = useRef<ContainerNode | null>(null);
  const bodyRef = useRef<{ scrollTop: number } | null>(null);
  const savedBodyScrollTop = useRef(0);
  const botPreference = useOpponent();
  const [opponent, setOpponent] = useState<Opponent>('bot');

  const baseDeckId = entry.contents.kind === 'decklist' ? (entry.contents.deckId ?? '') : '';
  const baseOpponentDeckId = entry.contents.kind === 'decklist' ? (entry.contents.opponentDeckId ?? '') : '';
  const initialDeckId =
    props.initialSwapped === true && baseOpponentDeckId.length > 0 ? baseOpponentDeckId : baseDeckId;
  const initialOpponentDeckId =
    props.initialSwapped === true && baseOpponentDeckId.length > 0 ? baseDeckId : baseOpponentDeckId;
  const [selectedDeckId, setSelectedDeckId] = useState(initialDeckId);
  const [selectedOpponentDeckId, setSelectedOpponentDeckId] = useState(initialOpponentDeckId);
  const [inspectSide, setInspectSide] = useState<'yours' | 'opponent'>('yours');
  const [whatElseOpen, setWhatElseOpen] = useState(false);
  const [confirmNewDraft, setConfirmNewDraft] = useState(false);
  const [heroArtFailed, setHeroArtFailed] = useState(false);
  const [inspectedSlot, setInspectedSlot] = useState<{
    readonly name: string;
    readonly card: Card | null;
  } | null>(null);

  const initialPacks: readonly [string, string, string] =
    entry.launch.kind === 'chaos-draft' ? entry.launch.packs : ['', '', ''];
  const [chaosPacks, setChaosPacks] = useState<readonly [string, string, string]>(initialPacks);
  const initialJumpPack1 = entry.launch.kind === 'jumpstart' ? entry.launch.pack1Id : JUMPSTART_PACKS[0]!.id;
  const initialJumpPack2 = entry.launch.kind === 'jumpstart' ? entry.launch.pack2Id : JUMPSTART_PACKS[2]!.id;
  const [jumpPack1, setJumpPack1] = useState(initialJumpPack1);
  const [jumpPack2, setJumpPack2] = useState(initialJumpPack2);
  const [jumpRandomize, setJumpRandomize] = useState(
    entry.launch.kind === 'jumpstart' && entry.launch.randomize === true,
  );
  const [quickEmblems, setQuickEmblems] = useState<readonly QuickFormatEmblem[]>(
    () => props.initialQuickEmblems ?? [],
  );

  const inventoryUrl = entry.contents.kind === 'decklist' ? entry.contents.inventoryUrl : undefined;
  const commanderTableUrl = entry.contents.kind === 'decklist' ? entry.contents.commanderTableUrl : undefined;
  const inventoryState = useCachedPreview(inventoryUrl, loadInventoryPreview);
  const commanderTableState = useCachedPreview(commanderTableUrl, loadCommanderTablePreview);
  const loadedInventory = inventoryState.data;
  const loadedCommanderTable = commanderTableState.data;
  const inventoryLoading = inventoryState.loading || commanderTableState.loading;

  useEffect(() => {
    setOpponent('bot');
    setSelectedDeckId(initialDeckId);
    setSelectedOpponentDeckId(initialOpponentDeckId);
    setInspectSide('yours');
    setWhatElseOpen(false);
    setConfirmNewDraft(false);
    setHeroArtFailed(false);
    setInspectedSlot(null);
    setChaosPacks(initialPacks);
    setJumpPack1(initialJumpPack1);
    setJumpPack2(initialJumpPack2);
    setJumpRandomize(entry.launch.kind === 'jumpstart' && entry.launch.randomize === true);
    setQuickEmblems(props.initialQuickEmblems ?? []);
  }, [entry.id, props.initialSwapped, props.initialQuickEmblems]);

  const effectiveCardsByName = useMemo((): ReadonlyMap<string, Card> | undefined => {
    if (loadedCommanderTable === null) return props.cardsByName;
    const map = new Map<string, Card>(props.cardsByName ?? []);
    for (const deck of loadedCommanderTable.decks) {
      for (const card of [deck.commander, ...deck.alternativeCommanders, ...deck.cards]) {
        const key = card.name.trim().toLocaleLowerCase();
        if (!map.has(key)) map.set(key, card);
      }
    }
    return map;
  }, [props.cardsByName, loadedCommanderTable]);

  const effectiveArtFor = useMemo((): ArtResolver | undefined => {
    if (loadedCommanderTable === null) return props.artFor;
    const allCards = loadedCommanderTable.decks.flatMap((deck) => [
      deck.commander,
      ...deck.alternativeCommanders,
      ...deck.cards,
    ]);
    const maps = artMapsFromCards(allCards, loadedCommanderTable.art, loadedCommanderTable.backArt);
    const base: ArtResolver = props.artFor ?? (() => null);
    return withArtMapFallback(base, loadedCommanderTable.art, 'official', maps?.artByName, {
      backArtById: loadedCommanderTable.backArt,
      backArtByName: maps?.backArtByName,
      frontNameByBackName: maps?.frontNameByBackName,
    });
  }, [props.artFor, loadedCommanderTable]);

  const openCardInspector = (cardName: string): void => {
    if (bodyRef.current !== null) {
      savedBodyScrollTop.current = bodyRef.current.scrollTop;
    }
    setInspectedSlot({
      name: cardName,
      card: resolveCardByName(effectiveCardsByName, cardName),
    });
  };

  const closeCardInspector = (): void => {
    setInspectedSlot(null);
    const top = savedBodyScrollTop.current;
    const restore = (): void => {
      if (bodyRef.current !== null) bodyRef.current.scrollTop = top;
    };
    restore();
    const raf = (globalThis as { readonly requestAnimationFrame?: (cb: () => void) => number })
      .requestAnimationFrame;
    if (typeof raf === 'function') {
      raf(restore);
    }
  };

  useDismissable({
    open: inspectedSlot === null,
    within: () => dialogRef.current,
    outside: true,
    onDismiss: () => props.onClose(),
  });

  useDismissable({
    open: inspectedSlot !== null,
    within: () => cardPeekRef.current,
    outside: true,
    onDismiss: () => closeCardInspector(),
  });

  const combinedJumpstart = useMemo(
    () => (entry.launch.kind === 'jumpstart' ? combineJumpstartPacks(jumpPack1, jumpPack2) : null),
    [entry.launch.kind, jumpPack1, jumpPack2],
  );

  const resolvedDecklists = useMemo(() => {
    if (combinedJumpstart !== null) {
      return {
        yourName: combinedJumpstart.name,
        yourMain: combinedJumpstart.slots.map((slot) => ({
          name: slot.name,
          count: slot.count,
          category: slot.category,
        })),
        yourSideboard: [] as readonly PlayLibraryDeckSlot[],
        yourMeta: undefined,
        theirName: undefined,
        theirMain: [] as readonly PlayLibraryDeckSlot[],
        theirSideboard: [] as readonly PlayLibraryDeckSlot[],
        theirMeta: undefined,
        loading: false,
      };
    }
    const contents = entry.contents;
    if (contents.kind !== 'decklist') return null;
    const formatDecks = loadedInventory?.formats.find((item) => item.id === contents.formatId)?.decks;
    const pickInventoryDeck = (deckId: string) => formatDecks?.find((deck) => deck.id === deckId);
    const pickCommanderDeck = (deckId: string) =>
      loadedCommanderTable?.decks.find((deck) => deck.id === deckId);
    const pickOptionDeck = (deckId: string) => contents.deckOptions?.find((option) => option.id === deckId);

    const yourInv = pickInventoryDeck(selectedDeckId);
    const theirInv = pickInventoryDeck(selectedOpponentDeckId);
    const yourCmd = pickCommanderDeck(selectedDeckId);
    const theirCmd = pickCommanderDeck(selectedOpponentDeckId);
    const yourOpt = pickOptionDeck(selectedDeckId);
    const theirOpt = pickOptionDeck(selectedOpponentDeckId);

    const commanderSlots = (deck: NonNullable<typeof yourCmd>): readonly PlayLibraryDeckSlot[] => [
      { name: `${deck.commander.name} (Commander)`, count: 1, category: 'Commander' },
      ...cardSlotsFromDslCards(deck.cards),
    ];

    const yourMain: readonly PlayLibraryDeckSlot[] =
      yourInv !== undefined
        ? yourInv.cards.map((card) => ({ name: card.name, count: card.count }))
        : yourCmd !== undefined
          ? commanderSlots(yourCmd)
          : yourOpt?.main !== undefined
            ? yourOpt.main
            : contents.main;
    const yourSideboard: readonly PlayLibraryDeckSlot[] = yourOpt?.sideboard ?? contents.sideboard;
    const theirMain: readonly PlayLibraryDeckSlot[] =
      theirInv !== undefined
        ? theirInv.cards.map((card) => ({ name: card.name, count: card.count }))
        : theirCmd !== undefined
          ? commanderSlots(theirCmd)
          : theirOpt?.main !== undefined
            ? theirOpt.main
            : (contents.opponentMain ?? []);
    const theirSideboard: readonly PlayLibraryDeckSlot[] =
      theirOpt?.sideboard ?? contents.opponentSideboard ?? [];

    return {
      yourName: yourInv?.name ?? yourCmd?.name ?? yourOpt?.name ?? contents.deckName,
      yourMain,
      yourSideboard,
      yourMeta: yourOpt,
      theirName: theirInv?.name ?? theirCmd?.name ?? theirOpt?.name ?? contents.opponentDeckName,
      theirMain,
      theirSideboard,
      theirMeta: theirOpt,
      loading: inventoryLoading,
    };
  }, [
    entry.contents,
    loadedInventory,
    loadedCommanderTable,
    inventoryLoading,
    selectedDeckId,
    selectedOpponentDeckId,
    combinedJumpstart,
  ]);

  const supportsQuickEmblems =
    entry.engine === 'kernel' &&
    entry.status.playable &&
    opponent === 'bot' &&
    entry.launch.kind !== 'learn-to-play' &&
    entry.launch.kind !== 'unavailable';

  const effectiveLaunch = useMemo((): PlayLibraryLaunchTarget => {
    if (!entry.status.playable) return entry.launch;
    const base: PlayLibraryLaunchTarget = isTwoDeckMatchupLaunch(entry.launch)
      ? {
          ...entry.launch,
          deckId: selectedDeckId || entry.launch.deckId,
          opponentDeckId: selectedOpponentDeckId || entry.launch.opponentDeckId,
        }
      : entry.launch.kind === 'chaos-draft'
        ? { kind: 'chaos-draft', packs: chaosPacks }
        : entry.launch.kind === 'jumpstart'
          ? {
              kind: 'jumpstart',
              pack1Id: jumpPack1,
              pack2Id: jumpPack2,
              ...(jumpRandomize ? { randomize: true } : {}),
            }
          : entry.launch;
    if (
      supportsQuickEmblems &&
      quickEmblems.length > 0 &&
      base.kind !== 'unavailable' &&
      base.kind !== 'printed-commander' &&
      base.kind !== 'learn-to-play' &&
      base.kind !== 'cube-draft' &&
      base.kind !== 'native-cube-draft'
    ) {
      return { ...base, quickEmblems };
    }
    return base;
  }, [
    entry,
    selectedDeckId,
    selectedOpponentDeckId,
    chaosPacks,
    jumpPack1,
    jumpPack2,
    jumpRandomize,
    supportsQuickEmblems,
    quickEmblems,
  ]);

  const swappedLaunch = useMemo((): PlayLibraryLaunchTarget | null => {
    if (!entry.status.playable || !isTwoDeckMatchupLaunch(entry.launch)) return null;
    if (resolvedDecklists?.theirName === undefined) return null;
    const base: PlayLibraryLaunchTarget = {
      ...entry.launch,
      deckId: selectedOpponentDeckId || entry.launch.opponentDeckId,
      opponentDeckId: selectedDeckId || entry.launch.deckId,
    };
    if (
      supportsQuickEmblems &&
      quickEmblems.length > 0 &&
      base.kind !== 'printed-commander' &&
      base.kind !== 'learn-to-play'
    ) {
      return { ...base, quickEmblems };
    }
    return base;
  }, [
    entry,
    resolvedDecklists?.theirName,
    selectedDeckId,
    selectedOpponentDeckId,
    supportsQuickEmblems,
    quickEmblems,
  ]);

  const briefing = useMemo(
    () => getMatchupBriefing(entry.id, selectedDeckId, selectedOpponentDeckId),
    [entry.id, selectedDeckId, selectedOpponentDeckId],
  );

  const activeMainSlots = useMemo(() => {
    if (resolvedDecklists === null) return [];
    return inspectSide === 'yours' ? resolvedDecklists.yourMain : resolvedDecklists.theirMain;
  }, [resolvedDecklists, inspectSide]);

  const activeCurve = useMemo(
    () => computeDeckCurve(activeMainSlots, effectiveCardsByName),
    [activeMainSlots, effectiveCardsByName],
  );

  const lanBlocked = opponent === 'lan' && !entry.lanSupported;
  const playDisabled = !entry.status.playable || lanBlocked;
  const blockingMessage = !entry.status.playable
    ? (entry.status.blockingReason ?? 'This entry cannot be launched on this device yet.')
    : lanBlocked
      ? (entry.lanReason ?? 'LAN play is not supported for this entry; switch to Against a bot.')
      : null;

  const deckOptions = entry.contents.kind === 'decklist' ? (entry.contents.deckOptions ?? []) : [];
  const chaosChoices = props.chaosOptions ?? [];
  const isSingleGameBo1 = entry.mode === 'Constructed' || entry.mode === 'Commander 1v1';
  const showDualPlayButtons =
    entry.status.playable &&
    opponent === 'bot' &&
    resolvedDecklists !== null &&
    resolvedDecklists.theirName !== undefined &&
    swappedLaunch !== null;
  const hasDraftResume = entry.launch.kind === 'draft' && entry.resume !== undefined;
  const explorePoolStem = explorePoolStemForEntry(entry);
  const showMatchingPlayAgain =
    props.lastMatchup !== undefined &&
    props.lastMatchup !== null &&
    props.lastMatchup.entryId === entry.id &&
    props.onPlayAgain !== undefined &&
    !hasDraftResume;

  const yourCountsLabel =
    resolvedDecklists === null
      ? ''
      : formatListCountsLabel(
          totalSlotCount(resolvedDecklists.yourMain),
          totalSlotCount(resolvedDecklists.yourSideboard),
        );
  const theirCountsLabel =
    resolvedDecklists === null || resolvedDecklists.theirName === undefined
      ? ''
      : formatListCountsLabel(
          totalSlotCount(resolvedDecklists.theirMain),
          totalSlotCount(resolvedDecklists.theirSideboard),
        );

  const orderedBriefingDecks = useMemo((): readonly {
    readonly brief: DeckMatchupBriefing;
    readonly roleLabel: string;
  }[] => {
    if (briefing === null) return [];
    const [first, second] = briefing.decks;
    if (selectedDeckId === second.deckId && selectedOpponentDeckId === first.deckId) {
      return [
        { brief: second, roleLabel: 'Your deck' },
        { brief: first, roleLabel: 'Opponent' },
      ];
    }
    if (selectedDeckId === first.deckId && selectedOpponentDeckId === second.deckId) {
      return [
        { brief: first, roleLabel: 'Your deck' },
        { brief: second, roleLabel: 'Opponent' },
      ];
    }
    return [
      { brief: first, roleLabel: 'Showcase Deck A' },
      { brief: second, roleLabel: 'Showcase Deck B' },
    ];
  }, [briefing, selectedDeckId, selectedOpponentDeckId]);

  const inspectedArt =
    inspectedSlot?.card !== null && inspectedSlot !== null
      ? resolveCardArt(effectiveArtFor, inspectedSlot.card)
      : null;

  const commanderTableHeroArt = useMemo((): string | null => {
    if (loadedCommanderTable === null || loadedCommanderTable.art === undefined) return null;
    const cmdDeck =
      loadedCommanderTable.decks.find(
        (deck) => deck.id === selectedDeckId || deck.commander.id === selectedDeckId,
      ) ?? loadedCommanderTable.decks[0];
    if (cmdDeck === undefined) return null;
    const raw = loadedCommanderTable.art[cmdDeck.commander.id];
    return raw !== undefined && raw.length > 0 ? resolveArtHref(raw) : null;
  }, [loadedCommanderTable, selectedDeckId]);

  const rawHeroArtSrc =
    props.heroArtSrc !== undefined && props.heroArtSrc !== null && props.heroArtSrc.length > 0
      ? props.heroArtSrc
      : commanderTableHeroArt;
  const heroArtSrc = rawHeroArtSrc !== null && !heroArtFailed ? rawHeroArtSrc : null;
  const classificationParts = [entry.format, entry.mode, entry.era, ...entry.styles].filter(
    (item, idx, arr) => item.length > 0 && arr.indexOf(item) === idx,
  );

  return h(
    'div',
    {
      className: 'mtg-lib-sheet-backdrop',
      role: 'presentation',
      onClick: (event: { target: unknown; currentTarget: unknown }) => {
        if (event.target === event.currentTarget && inspectedSlot === null) props.onClose();
      },
    },
    h(
      'section',
      {
        ref: (node: unknown) => {
          dialogRef.current = node as ContainerNode | null;
        },
        className: 'mtg-lib-sheet',
        'data-playable': String(entry.status.playable),
        'data-status': entry.status.kind,
        role: 'dialog',
        'aria-modal': 'true',
        'aria-label': `${entry.title} details`,
      },
      h(
        'header',
        { className: 'mtg-lib-sheet__head', 'data-has-art': String(heroArtSrc !== null) },
        heroArtSrc !== null
          ? h('img', {
              className: 'mtg-lib-sheet__hero-img',
              src: heroArtSrc,
              alt: '',
              'aria-hidden': 'true',
              onError: () => setHeroArtFailed(true),
            })
          : null,
        heroArtSrc !== null
          ? h('div', { className: 'mtg-lib-sheet__hero-scrim', 'aria-hidden': 'true' })
          : null,
        h(
          'div',
          { className: 'mtg-lib-sheet__title-wrap' },
          h(
            'div',
            { className: 'mtg-lib-sheet__badges' },
            !entry.status.playable
              ? h(
                  'span',
                  {
                    className: 'mtg-lib-status-pill',
                    'data-status': entry.status.kind,
                  },
                  entry.status.pillLabel,
                )
              : null,
            entry.provenance.pairingBadge === undefined
              ? null
              : h(
                  'span',
                  {
                    className: 'mtg-lib-provenance-pill',
                    'data-pairing': entry.provenance.pairingKind ?? 'app-curated',
                  },
                  entry.provenance.pairingBadge,
                ),
            entry.formatCode === undefined ? null : h('span', { className: 'mtg-lib-tag' }, entry.formatCode),
            deckColorPips(entry.colors),
          ),
          h('h2', { className: 'mtg-lib-sheet__title' }, entry.title),
          h('p', { className: 'mtg-lib-sheet__subtitle' }, entry.subtitle),
        ),
        h(
          'button',
          {
            type: 'button',
            className: 'mtg-btn mtg-lib-sheet__close',
            'aria-label': 'Close details',
            onClick: props.onClose,
          },
          'Close',
        ),
      ),
      h(
        'div',
        {
          ref: (node: unknown) => {
            bodyRef.current = node as { scrollTop: number } | null;
          },
          className: 'mtg-lib-sheet__body',
        },
        h('p', { className: 'mtg-lib-detail__blurb' }, entry.blurb),
        h(
          'p',
          { className: 'mtg-lib-detail__tags', 'aria-label': 'Classification tags' },
          classificationParts.join(' · '),
        ),
        renderLearnToPlayDetailSection({
          entry,
          completed: props.learnCompleted === true,
          onToggleComplete: () => props.onToggleLearnComplete?.(),
        }),
        briefing === null
          ? null
          : h(
              'section',
              { className: 'mtg-lib-briefing', 'aria-label': '30-Second Matchup Briefing' },
              h(
                'div',
                { className: 'mtg-lib-briefing__head' },
                h('h3', { className: 'mtg-lib-detail__section-title' }, '30-Second Matchup Briefing'),
                h('span', { className: 'mtg-lib-tag' }, 'Offline Guide'),
              ),
              h('p', { className: 'mtg-lib-briefing__record' }, briefing.documentedContext),
              h(
                'div',
                { className: 'mtg-lib-briefing__why' },
                h('span', { className: 'mtg-lib-briefing__label' }, 'Why this pairing is interesting'),
                h('p', { className: 'mtg-lib-briefing__text' }, briefing.whyInteresting),
              ),
              h(
                'div',
                { className: 'mtg-lib-briefing__decks' },
                ...orderedBriefingDecks.map((item) =>
                  renderDeckBriefingCard(item.brief, item.roleLabel, openCardInspector),
                ),
              ),
              briefing.whatElseWasPopular === undefined
                ? null
                : h(
                    'div',
                    { className: 'mtg-lib-briefing__popular' },
                    h(
                      'button',
                      {
                        type: 'button',
                        className: 'mtg-btn mtg-lib-briefing__popular-toggle',
                        'aria-expanded': whatElseOpen,
                        onClick: () => setWhatElseOpen((prev) => !prev),
                      },
                      briefing.whatElseWasPopular.heading,
                    ),
                    whatElseOpen
                      ? h(
                          'div',
                          { className: 'mtg-lib-briefing__popular-body' },
                          h(
                            'p',
                            { className: 'mtg-lib-briefing__text' },
                            briefing.whatElseWasPopular.summary,
                          ),
                          h(
                            'ul',
                            { className: 'mtg-lib-briefing__popular-list' },
                            ...briefing.whatElseWasPopular.archetypes.map((item) =>
                              h('li', { key: item }, item),
                            ),
                          ),
                        )
                      : null,
                  ),
            ),
        h(
          'div',
          { className: 'mtg-lib-detail__provenance' },
          h('h3', { className: 'mtg-lib-detail__section-title' }, 'Provenance & Status'),
          h(
            'dl',
            { className: 'mtg-lib-detail__facts' },
            ...(entry.provenance.event === undefined
              ? []
              : [
                  h('dt', { key: 'event-dt' }, 'Event'),
                  h('dd', { key: 'event-dd' }, entry.provenance.event),
                ]),
            ...(resolvedDecklists?.yourMeta?.player !== undefined
              ? [
                  h('dt', { key: 'pilot-dt' }, 'Pilot'),
                  h(
                    'dd',
                    { key: 'pilot-dd' },
                    resolvedDecklists.theirMeta?.player !== undefined
                      ? `${resolvedDecklists.yourMeta.player} (#${resolvedDecklists.yourMeta.placement ?? '?'}) vs ${resolvedDecklists.theirMeta.player} (#${resolvedDecklists.theirMeta.placement ?? '?'})`
                      : `${resolvedDecklists.yourMeta.player} (#${resolvedDecklists.yourMeta.placement ?? '?'})`,
                  ),
                ]
              : entry.provenance.player === undefined
                ? []
                : [
                    h('dt', { key: 'pilot-dt' }, 'Pilot'),
                    h('dd', { key: 'pilot-dd' }, entry.provenance.player),
                  ]),
            h('dt', null, 'Source'),
            h('dd', null, entry.provenance.source),
            ...((resolvedDecklists?.yourMeta?.sourceUrl ?? entry.provenance.sourceUrl) === undefined
              ? []
              : [
                  h('dt', { key: 'url-dt' }, 'Record'),
                  h(
                    'dd',
                    { key: 'url-dd' },
                    resolvedDecklists?.yourMeta?.sourceUrl ?? entry.provenance.sourceUrl,
                  ),
                ]),
            ...((resolvedDecklists?.yourMeta?.eventDate ?? entry.provenance.date) === undefined
              ? []
              : [
                  h('dt', { key: 'date-dt' }, entry.provenance.event === undefined ? 'Release' : 'Date'),
                  h(
                    'dd',
                    { key: 'date-dd' },
                    resolvedDecklists?.yourMeta?.eventDate ?? entry.provenance.date,
                  ),
                ]),
            ...(entry.legalSets === undefined || entry.legalSets.length === 0
              ? []
              : [
                  h('dt', { key: 'sets-dt' }, 'Sets'),
                  h('dd', { key: 'sets-dd' }, entry.legalSets.join(' · ')),
                ]),
            h('dt', null, 'Rules'),
            h('dd', null, entry.provenance.rulesNote),
            h('dt', null, 'Readiness'),
            h(
              'dd',
              { className: 'mtg-lib-detail__axes' },
              h(
                'span',
                { className: 'mtg-lib-axis', 'data-active': String(entry.status.compiled) },
                entry.status.compiled ? 'Compiled' : 'Uncompiled',
              ),
              h(
                'span',
                { className: 'mtg-lib-axis', 'data-active': String(entry.status.qualified) },
                entry.status.qualified ? 'Qualified' : 'Unqualified',
              ),
              h(
                'span',
                { className: 'mtg-lib-axis', 'data-active': String(entry.status.bundled) },
                entry.status.bundled ? 'Bundled' : 'Not Bundled',
              ),
              h(
                'span',
                { className: 'mtg-lib-axis', 'data-active': String(entry.status.playable) },
                entry.status.playable ? 'Playable on device' : 'Blocked',
              ),
            ),
          ),
          entry.missingSummary === undefined
            ? null
            : h(
                'div',
                { className: 'mtg-lib-detail__missing', 'aria-label': 'Missing cards and blockers' },
                h(
                  'p',
                  { className: 'mtg-lib-detail__hint' },
                  `Native qualification progress: ${String(entry.missingSummary.completeDecks)}/${String(entry.missingSummary.totalDecks)} complete 60+15 tournament lists (zero card substitution).`,
                ),
                entry.missingSummary.topMissingCards.length === 0
                  ? null
                  : h(
                      'ul',
                      { className: 'mtg-lib-detail__slots' },
                      ...entry.missingSummary.topMissingCards
                        .slice(0, 8)
                        .map((card) =>
                          h(
                            'li',
                            { key: card.name, className: 'mtg-lib-detail__slot' },
                            h(
                              'span',
                              { className: 'mtg-lib-detail__slot-count' },
                              card.decksBlocked !== undefined
                                ? `${String(card.decksBlocked)}d`
                                : `${String(card.count)}×`,
                            ),
                            h('span', { className: 'mtg-lib-detail__slot-name' }, card.name),
                            h(
                              'span',
                              { className: 'mtg-lib-detail__slot-cat' },
                              `${String(card.count)} copies · ${card.reason}`,
                            ),
                          ),
                        ),
                    ),
              ),
        ),
        h(
          'div',
          { className: 'mtg-lib-detail__controls' },
          h('h3', { className: 'mtg-lib-detail__section-title' }, 'Match Setup'),
          h(
            'div',
            { className: 'mtg-lib-detail__opponent-row' },
            h(
              'div',
              { className: 'mtg-opponents', role: 'group', 'aria-label': 'Opponent mode' },
              h(
                'button',
                {
                  type: 'button',
                  className: 'mtg-btn',
                  'aria-pressed': opponent === 'bot',
                  ...(opponent === 'bot' ? { 'data-variant': 'primary' } : {}),
                  onClick: () => setOpponent('bot'),
                },
                'Against a bot',
              ),
              h(
                'button',
                {
                  type: 'button',
                  className: 'mtg-btn',
                  'aria-pressed': opponent === 'lan',
                  ...(opponent === 'lan' ? { 'data-variant': 'primary' } : {}),
                  disabled: !entry.lanSupported,
                  title: entry.lanSupported ? undefined : (entry.lanReason ?? 'LAN unavailable'),
                  onClick: () => setOpponent('lan'),
                },
                'Over this network',
              ),
            ),
            opponent === 'bot'
              ? entry.engine === 'kernel'
                ? h(BotChoice, { engine: 'kernel', opponent: botPreference })
                : h(BotChoice, { engine: 'forge' })
              : null,
          ),
          !entry.lanSupported && entry.lanReason !== undefined
            ? h('p', { className: 'mtg-lib-detail__hint' }, `LAN: ${entry.lanReason}`)
            : null,
          deckOptions.length > 1
            ? h(
                'div',
                { className: 'mtg-lib-detail__matchup-selects' },
                h(
                  'label',
                  { className: 'mtg-field' },
                  'Your deck',
                  h(OptionSheetSelect, {
                    label: 'Your deck',
                    value: selectedDeckId,
                    options: deckOptions.map((option) => ({ value: option.id, label: option.name })),
                    onChange: (value: string) => setSelectedDeckId(value),
                  }),
                ),
                h(
                  'label',
                  { className: 'mtg-field' },
                  'Opponent deck',
                  h(OptionSheetSelect, {
                    label: 'Opponent deck',
                    value: selectedOpponentDeckId,
                    options: deckOptions.map((option) => ({ value: option.id, label: option.name })),
                    onChange: (value: string) => setSelectedOpponentDeckId(value),
                  }),
                ),
              )
            : null,
          entry.launch.kind === 'chaos-draft' && chaosChoices.length > 0
            ? h(
                'div',
                { className: 'mtg-lib-detail__matchup-selects' },
                ...([0, 1, 2] as const).map((slot) =>
                  h(
                    'label',
                    { key: slot, className: 'mtg-field' },
                    `Pack ${String(slot + 1)}`,
                    h(OptionSheetSelect, {
                      label: `Chaos Pack ${String(slot + 1)}`,
                      title: `Pack ${String(slot + 1)}`,
                      value: chaosPacks[slot],
                      options: chaosChoices.map((option) => ({ value: option.stem, label: option.name })),
                      onChange: (value: string) => {
                        setChaosPacks((prev) => [
                          slot === 0 ? value : prev[0],
                          slot === 1 ? value : prev[1],
                          slot === 2 ? value : prev[2],
                        ]);
                      },
                    }),
                  ),
                ),
              )
            : null,
          entry.launch.kind === 'jumpstart'
            ? h(
                'div',
                { className: 'mtg-lib-detail__jumpstart' },
                h(
                  'div',
                  { className: 'mtg-lib-detail__matchup-selects' },
                  h(
                    'label',
                    { className: 'mtg-field' },
                    'Pack 1',
                    h(OptionSheetSelect, {
                      label: 'Jumpstart Pack 1',
                      title: 'Pack 1',
                      value: jumpPack1,
                      options: JUMPSTART_PACKS.map((pack) => ({
                        value: pack.id,
                        label: `${pack.name} (${pack.colors.length > 0 ? pack.colors.join('') : 'C'} · ${pack.style})`,
                      })),
                      onChange: (value: string) => {
                        setJumpPack1(value);
                        setJumpRandomize(false);
                      },
                    }),
                  ),
                  h(
                    'label',
                    { className: 'mtg-field' },
                    'Pack 2',
                    h(OptionSheetSelect, {
                      label: 'Jumpstart Pack 2',
                      title: 'Pack 2',
                      value: jumpPack2,
                      options: JUMPSTART_PACKS.map((pack) => ({
                        value: pack.id,
                        label: `${pack.name} (${pack.colors.length > 0 ? pack.colors.join('') : 'C'} · ${pack.style})`,
                      })),
                      onChange: (value: string) => {
                        setJumpPack2(value);
                        setJumpRandomize(false);
                      },
                    }),
                  ),
                ),
                h(
                  'div',
                  { className: 'mtg-lib-detail__jumpstart-actions' },
                  h(
                    'button',
                    {
                      type: 'button',
                      className: 'mtg-btn',
                      onClick: () => {
                        const [next1, next2] = pickRandomJumpstartPacks(createFreshSeed('jumpstart-detail'), [
                          jumpPack1,
                          jumpPack2,
                        ]);
                        setJumpPack1(next1.id);
                        setJumpPack2(next2.id);
                        setJumpRandomize(false);
                      },
                    },
                    'Randomize Both',
                  ),
                  combinedJumpstart === null
                    ? null
                    : h(
                        'span',
                        { className: 'mtg-lib-detail__hint' },
                        `${combinedJumpstart.name} · ${String(combinedJumpstart.cards.length)} cards`,
                      ),
                ),
              )
            : null,
          supportsQuickEmblems
            ? h(QuickEmblemToggles, {
                emblems: quickEmblems,
                onChange: setQuickEmblems,
              })
            : null,
        ),
        (entry.contents.kind === 'decklist' || entry.launch.kind === 'jumpstart') &&
          resolvedDecklists !== null
          ? h(
              'div',
              { className: 'mtg-lib-detail__contents' },
              h(
                'div',
                { className: 'mtg-lib-detail__contents-head' },
                h('h3', { className: 'mtg-lib-detail__section-title' }, 'Decklist'),
                resolvedDecklists.theirName !== undefined
                  ? h(
                      'div',
                      {
                        className: 'mtg-lib-detail__side-switch',
                        role: 'group',
                        'aria-label': 'Inspect list',
                      },
                      h(
                        'button',
                        {
                          type: 'button',
                          className: 'mtg-btn',
                          'aria-pressed': inspectSide === 'yours',
                          onClick: () => setInspectSide('yours'),
                        },
                        `${resolvedDecklists.yourName} (${yourCountsLabel})`,
                      ),
                      h(
                        'button',
                        {
                          type: 'button',
                          className: 'mtg-btn',
                          'aria-pressed': inspectSide === 'opponent',
                          onClick: () => setInspectSide('opponent'),
                        },
                        `Opp: ${resolvedDecklists.theirName} (${theirCountsLabel})`,
                      ),
                    )
                  : null,
              ),
              resolvedDecklists.loading
                ? h('p', { className: 'mtg-lib-detail__hint', role: 'status' }, 'Loading bundled decklist…')
                : h(
                    Fragment,
                    null,
                    activeCurve.steps.length > 0
                      ? h(
                          'div',
                          { className: 'mtg-lib-detail__curve', 'aria-label': 'Deck mana curve summary' },
                          h(
                            'div',
                            { className: 'mtg-lib-detail__curve-head' },
                            h('span', { className: 'mtg-lib-detail__list-title' }, 'Mana curve'),
                            h(
                              'span',
                              { className: 'mtg-lib-detail__list-count' },
                              `${String(activeCurve.spellCount)} spells · ${String(activeCurve.landCount)} lands`,
                            ),
                          ),
                          curveStrip(activeCurve.steps),
                        )
                      : null,
                    renderDecklistSlots(
                      'Main Deck',
                      inspectSide === 'yours' ? resolvedDecklists.yourMain : resolvedDecklists.theirMain,
                      openCardInspector,
                      effectiveCardsByName,
                      'Full card list loads from the staged bundle.',
                      entry.mode === 'Constructed' || entry.mode === 'Commander 1v1',
                    ),
                    renderDecklistSlots(
                      'Sideboard',
                      inspectSide === 'yours'
                        ? resolvedDecklists.yourSideboard
                        : resolvedDecklists.theirSideboard,
                      openCardInspector,
                      effectiveCardsByName,
                      'No sideboard cards.',
                    ),
                  ),
            )
          : entry.contents.kind === 'booster'
            ? h(
                'div',
                { className: 'mtg-lib-detail__contents' },
                h('h3', { className: 'mtg-lib-detail__section-title' }, 'Booster Pack Recipe'),
                h(
                  'p',
                  { className: 'mtg-lib-detail__hint' },
                  `${String(entry.contents.packCount)} pack${entry.contents.packCount === 1 ? '' : 's'} × ${String(entry.contents.cardsPerPack)} cards per pack`,
                ),
                h(
                  'ul',
                  { className: 'mtg-lib-detail__slots' },
                  ...entry.contents.slots.map((slot) =>
                    h(
                      'li',
                      { key: slot.slot, className: 'mtg-lib-detail__slot' },
                      h('span', { className: 'mtg-lib-detail__slot-count' }, `${String(slot.count)}×`),
                      h('span', { className: 'mtg-lib-detail__slot-name' }, slot.slot),
                      slot.note === undefined
                        ? null
                        : h('span', { className: 'mtg-lib-detail__slot-cat' }, slot.note),
                    ),
                  ),
                ),
                entry.contents.notes === undefined
                  ? null
                  : h('p', { className: 'mtg-lib-detail__hint' }, entry.contents.notes),
              )
            : entry.contents.kind === 'pool'
              ? h(
                  'div',
                  { className: 'mtg-lib-detail__contents' },
                  h('h3', { className: 'mtg-lib-detail__section-title' }, 'Pool Overview'),
                  h('p', { className: 'mtg-lib-detail__hint' }, entry.contents.summary),
                  h(
                    'ul',
                    { className: 'mtg-lib-detail__slots' },
                    ...entry.contents.breakdown.map((row) =>
                      h(
                        'li',
                        { key: row.label, className: 'mtg-lib-detail__slot' },
                        h('span', { className: 'mtg-lib-detail__slot-count' }, String(row.count)),
                        h('span', { className: 'mtg-lib-detail__slot-name' }, row.label),
                      ),
                    ),
                  ),
                  entry.contents.sampleCards !== undefined && entry.contents.sampleCards.length > 0
                    ? h(
                        'p',
                        { className: 'mtg-lib-detail__hint' },
                        `Sample pool cards: ${entry.contents.sampleCards.join(', ')}`,
                      )
                    : null,
                  entry.cubeMeta === undefined
                    ? null
                    : h(
                        'div',
                        {
                          className: 'mtg-lib-detail__cube-guide',
                          'aria-label': 'Cube Archetypes & Expected Builds',
                        },
                        h('h3', { className: 'mtg-lib-detail__section-title' }, 'Expected Builds'),
                        h(
                          'div',
                          { className: 'mtg-cube-build-box' },
                          h(
                            'p',
                            { className: 'mtg-cube-build-box__line' },
                            h('strong', null, `${entry.cubeMeta.powerLevel} · ${entry.cubeMeta.origin} · `),
                            `${String(entry.cubeMeta.expectedBuild.targetDeckSize)}-card deck (${entry.cubeMeta.expectedBuild.typicalLands} · ${entry.cubeMeta.expectedBuild.typicalSpells})`,
                          ),
                          h(
                            'p',
                            { className: 'mtg-cube-build-box__line' },
                            entry.cubeMeta.expectedBuild.curveNotes,
                          ),
                          h(
                            'div',
                            { className: 'mtg-cube-sheet__sets' },
                            h('span', { className: 'mtg-cube-sheet__sets-label' }, 'Sets represented: '),
                            ...entry.cubeMeta.setsIncluded.map((code) =>
                              h('span', { key: code, className: 'mtg-cube-set-chip' }, code),
                            ),
                          ),
                        ),
                        h('h3', { className: 'mtg-lib-detail__section-title' }, 'Supported Archetypes'),
                        h(
                          'ul',
                          { className: 'mtg-set-guide__list' },
                          ...entry.cubeMeta.archetypes.map((arch) =>
                            h(
                              'li',
                              { key: `${arch.colors}-${arch.name}`, className: 'mtg-set-guide__item' },
                              h(
                                'div',
                                { className: 'mtg-set-guide__item-head' },
                                h('span', { className: 'mtg-set-guide__colors' }, arch.colors),
                                h('strong', { className: 'mtg-set-guide__item-name' }, arch.name),
                              ),
                              h('p', { className: 'mtg-set-guide__item-plan' }, arch.gameplan),
                              h(
                                'p',
                                { className: 'mtg-set-guide__item-sub' },
                                `Expected curve: ${arch.expectedCurve}`,
                              ),
                              h(
                                'p',
                                { className: 'mtg-set-guide__item-sub' },
                                `Build-arounds & payoffs: ${arch.payoffs.join(', ')}`,
                              ),
                            ),
                          ),
                        ),
                      ),
                )
              : null,
      ),
      h(
        'footer',
        { className: 'mtg-lib-sheet__foot' },
        blockingMessage === null
          ? null
          : h('p', { className: 'mtg-lib-sheet__blocker', role: 'status' }, blockingMessage),
        isSingleGameBo1 && entry.status.playable
          ? h('p', { className: 'mtg-lib-sheet__mode-note' }, 'Single game · no sideboarding')
          : null,
        h(
          'div',
          { className: 'mtg-lib-sheet__actions' },
          entry.resume !== undefined && props.onResume !== undefined
            ? h(
                'button',
                {
                  type: 'button',
                  className: 'mtg-btn',
                  ...(hasDraftResume ? { 'data-variant': 'primary' } : {}),
                  onClick: () => props.onResume!(entry.resume!),
                },
                entry.resume.detail === undefined
                  ? entry.resume.label
                  : `${entry.resume.label} (${entry.resume.detail})`,
              )
            : null,
          showMatchingPlayAgain
            ? h(
                'button',
                {
                  type: 'button',
                  className: 'mtg-btn',
                  onClick: () => props.onPlayAgain?.(),
                },
                'Play Again',
              )
            : null,
          deckOptions.length > 1
            ? h(
                'button',
                {
                  type: 'button',
                  className: 'mtg-btn mtg-lib-sheet__swap-btn',
                  onClick: () => {
                    setSelectedDeckId(selectedOpponentDeckId);
                    setSelectedOpponentDeckId(selectedDeckId);
                  },
                },
                'Swap sides',
              )
            : null,
          showDualPlayButtons
            ? h(
                Fragment,
                null,
                h(
                  'button',
                  {
                    type: 'button',
                    className: 'mtg-btn',
                    'data-variant': 'primary',
                    disabled: playDisabled,
                    onClick: () => {
                      if (playDisabled) return;
                      props.onLaunch(effectiveLaunch, opponent);
                    },
                  },
                  `Play as ${resolvedDecklists.yourName}`,
                ),
                h(
                  'button',
                  {
                    type: 'button',
                    className: 'mtg-btn',
                    'data-variant': 'primary',
                    disabled: playDisabled,
                    onClick: () => {
                      if (playDisabled || swappedLaunch === null) return;
                      props.onLaunch(swappedLaunch, opponent);
                    },
                  },
                  `Play as ${resolvedDecklists.theirName}`,
                ),
              )
            : hasDraftResume
              ? h(
                  'button',
                  {
                    type: 'button',
                    className: 'mtg-btn',
                    'data-confirming': String(confirmNewDraft),
                    disabled: playDisabled,
                    onBlur: () => {
                      if (confirmNewDraft) setConfirmNewDraft(false);
                    },
                    onClick: () => {
                      if (playDisabled || effectiveLaunch.kind !== 'draft') return;
                      if (!confirmNewDraft) {
                        setConfirmNewDraft(true);
                        return;
                      }
                      setConfirmNewDraft(false);
                      props.onLaunch({ ...effectiveLaunch, newDraft: true }, opponent);
                    },
                  },
                  confirmNewDraft ? 'Confirm New Draft?' : 'New Draft',
                )
              : h(
                  'button',
                  {
                    type: 'button',
                    className: 'mtg-btn',
                    'data-variant': 'primary',
                    disabled: playDisabled,
                    onClick: () => {
                      if (playDisabled) return;
                      props.onLaunch(effectiveLaunch, opponent);
                    },
                  },
                  ctaLabel(entry, opponent),
                ),
          explorePoolStem !== null && props.onExploreCards !== undefined
            ? h(
                'button',
                {
                  type: 'button',
                  className: 'mtg-btn',
                  onClick: () => props.onExploreCards?.(explorePoolStem),
                },
                entry.cubeMeta !== undefined ? 'Explore cube cards' : 'Explore cards',
              )
            : null,
        ),
      ),
    ),
    inspectedSlot === null
      ? null
      : h(
          'div',
          {
            className: 'mtg-lib-cardpeek-backdrop',
            role: 'presentation',
            onClick: (event: { target: unknown; currentTarget: unknown }) => {
              if (event.target === event.currentTarget) closeCardInspector();
            },
          },
          h(
            'div',
            {
              ref: (node: unknown) => {
                cardPeekRef.current = node as ContainerNode | null;
              },
              className: 'mtg-lib-cardpeek',
              role: 'dialog',
              'aria-modal': 'true',
              'aria-label': `Card inspector: ${inspectedSlot.name}`,
            },
            inspectedSlot.card !== null
              ? h(ReadCard, {
                  inspected: {
                    key: `library-peek-${inspectedSlot.card.id}`,
                    card: inspectedSlot.card,
                    art: inspectedArt,
                  },
                })
              : h(
                  'div',
                  { className: 'mtg-lib-cardpeek__fallback' },
                  h('h3', { className: 'mtg-lib-cardpeek__title' }, inspectedSlot.name),
                  h(
                    'p',
                    { className: 'mtg-lib-detail__hint' },
                    'Full compiled card face is not staged in this test or preview bundle.',
                  ),
                ),
            h(
              'button',
              {
                type: 'button',
                className: 'mtg-btn mtg-lib-cardpeek__close',
                onClick: closeCardInspector,
              },
              'Close card preview',
            ),
          ),
        ),
  );
}
