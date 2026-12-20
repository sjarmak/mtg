/**
 * Inline Detail Sheet / Drawer over Play -> Browse.
 *
 * Renders full-height on mobile & compact handheld viewports (390x844, 960x540)
 * and as a centered modal drawer on tablet/desktop (1024x768, 1440x900).
 * Preserves the underlying PlayLibrary scroll position and filters on close.
 */
import { createElement as h, Fragment, useEffect, useMemo, useRef, useState } from 'react';
import type { ReactElement } from 'react';
import { OptionSheetSelect } from '../../app/OptionSheetSelect';
import { readNativeConstructedInventory } from '../../lab/native-constructed';
import type { NativeConstructedInventory } from '../../lab/native-constructed';
import { deckColorPips } from '../deck/DeckCard';
import type { ChaosSetOption } from '../draft/DraftChooser';
import type { Opponent } from './availability';
import { useDismissable } from './dismiss';
import type { ContainerNode } from './focus';
import { BotChoice, useOpponent } from './opponent';
import type {
  PlayLibraryDeckSlot,
  PlayLibraryEntry,
  PlayLibraryLaunchTarget,
  PlayLibraryResume,
} from './play-library-model';

const inventoryCache = new Map<string, Promise<NativeConstructedInventory | null>>();

function loadInventoryPreview(url: string): Promise<NativeConstructedInventory | null> {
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

function useInventoryPreview(url: string | undefined): {
  readonly data: NativeConstructedInventory | null;
  readonly loading: boolean;
} {
  const [loaded, setLoaded] = useState<{
    readonly url: string;
    readonly data: NativeConstructedInventory | null;
  } | null>(null);
  useEffect(() => {
    if (url === undefined) return undefined;
    let live = true;
    void loadInventoryPreview(url).then((data) => {
      if (live) setLoaded({ url, data });
    });
    return () => {
      live = false;
    };
  }, [url]);
  if (url === undefined) return { data: null, loading: false };
  return {
    data: loaded?.url === url ? loaded.data : null,
    loading: loaded?.url !== url,
  };
}

export interface PlayLibraryDetailProps {
  readonly entry: PlayLibraryEntry;
  readonly initialSwapped?: boolean;
  readonly chaosOptions?: readonly ChaosSetOption[];
  readonly onClose: () => void;
  readonly onLaunch: (target: PlayLibraryLaunchTarget, opponent: Opponent) => void;
  readonly onResume?: (resume: PlayLibraryResume) => void;
}

function renderDecklistSlots(
  title: string,
  slots: readonly PlayLibraryDeckSlot[],
  emptyNote?: string,
): ReactElement {
  const total = slots.reduce((sum, slot) => sum + slot.count, 0);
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
      : h(
          'ul',
          { className: 'mtg-lib-detail__slots' },
          ...slots.map((slot, index) =>
            h(
              'li',
              { key: `${slot.name}-${String(index)}`, className: 'mtg-lib-detail__slot' },
              h('span', { className: 'mtg-lib-detail__slot-count' }, `${String(slot.count)}×`),
              h('span', { className: 'mtg-lib-detail__slot-name' }, slot.name),
              slot.category === undefined
                ? null
                : h('span', { className: 'mtg-lib-detail__slot-cat' }, slot.category),
            ),
          ),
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
    case 'cube-draft':
      return 'Draft Legacy Cube';
    case 'historical-match':
    case 'native-constructed':
    case 'precon':
      return 'Play Match';
    case 'unavailable':
      return 'Unavailable on this device';
  }
}

export function PlayLibraryDetail(props: PlayLibraryDetailProps): ReactElement {
  const { entry } = props;
  const dialogRef = useRef<ContainerNode | null>(null);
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

  const initialPacks: readonly [string, string, string] =
    entry.launch.kind === 'chaos-draft' ? entry.launch.packs : ['', '', ''];
  const [chaosPacks, setChaosPacks] = useState<readonly [string, string, string]>(initialPacks);

  const inventoryUrl = entry.contents.kind === 'decklist' ? entry.contents.inventoryUrl : undefined;
  const inventoryState = useInventoryPreview(inventoryUrl);
  const loadedInventory = inventoryState.data;
  const inventoryLoading = inventoryState.loading;

  useEffect(() => {
    setOpponent('bot');
    setSelectedDeckId(initialDeckId);
    setSelectedOpponentDeckId(initialOpponentDeckId);
    setInspectSide('yours');
    setChaosPacks(initialPacks);
  }, [entry.id, props.initialSwapped]);

  useDismissable({
    open: true,
    within: () => dialogRef.current,
    outside: true,
    onDismiss: () => props.onClose(),
  });

  const resolvedDecklists = useMemo(() => {
    const contents = entry.contents;
    if (contents.kind !== 'decklist') return null;
    const formatDecks = loadedInventory?.formats.find((item) => item.id === contents.formatId)?.decks;
    const pickInventoryDeck = (deckId: string) => formatDecks?.find((deck) => deck.id === deckId);
    const pickOptionDeck = (deckId: string) => contents.deckOptions?.find((option) => option.id === deckId);

    const yourInv = pickInventoryDeck(selectedDeckId);
    const theirInv = pickInventoryDeck(selectedOpponentDeckId);
    const yourOpt = pickOptionDeck(selectedDeckId);
    const theirOpt = pickOptionDeck(selectedOpponentDeckId);

    const yourMain: readonly PlayLibraryDeckSlot[] =
      yourInv !== undefined
        ? yourInv.cards.map((card) => ({ name: card.name, count: card.count }))
        : yourOpt?.main !== undefined
          ? yourOpt.main
          : contents.main;
    const yourSideboard: readonly PlayLibraryDeckSlot[] = yourOpt?.sideboard ?? contents.sideboard;
    const theirMain: readonly PlayLibraryDeckSlot[] =
      theirInv !== undefined
        ? theirInv.cards.map((card) => ({ name: card.name, count: card.count }))
        : theirOpt?.main !== undefined
          ? theirOpt.main
          : (contents.opponentMain ?? []);
    const theirSideboard: readonly PlayLibraryDeckSlot[] =
      theirOpt?.sideboard ?? contents.opponentSideboard ?? [];

    return {
      yourName: yourInv?.name ?? yourOpt?.name ?? contents.deckName,
      yourMain,
      yourSideboard,
      yourMeta: yourOpt,
      theirName: theirInv?.name ?? theirOpt?.name ?? contents.opponentDeckName,
      theirMain,
      theirSideboard,
      theirMeta: theirOpt,
      loading: inventoryLoading,
    };
  }, [entry.contents, loadedInventory, inventoryLoading, selectedDeckId, selectedOpponentDeckId]);

  const effectiveLaunch = useMemo((): PlayLibraryLaunchTarget => {
    if (!entry.status.playable) return entry.launch;
    if (
      entry.launch.kind === 'historical-match' ||
      entry.launch.kind === 'native-constructed' ||
      entry.launch.kind === 'precon' ||
      entry.launch.kind === 'printed-commander'
    ) {
      return {
        ...entry.launch,
        deckId: selectedDeckId || entry.launch.deckId,
        opponentDeckId: selectedOpponentDeckId || entry.launch.opponentDeckId,
      };
    }
    if (entry.launch.kind === 'chaos-draft') {
      return { kind: 'chaos-draft', packs: chaosPacks };
    }
    return entry.launch;
  }, [entry, selectedDeckId, selectedOpponentDeckId, chaosPacks]);

  const lanBlocked = opponent === 'lan' && !entry.lanSupported;
  const playDisabled = !entry.status.playable || lanBlocked;
  const blockingMessage = !entry.status.playable
    ? (entry.status.blockingReason ?? 'This entry cannot be launched on this device yet.')
    : lanBlocked
      ? (entry.lanReason ?? 'LAN play is not supported for this entry; switch to Against a bot.')
      : null;

  const deckOptions = entry.contents.kind === 'decklist' ? (entry.contents.deckOptions ?? []) : [];
  const chaosChoices = props.chaosOptions ?? [];

  return h(
    'div',
    {
      className: 'mtg-lib-sheet-backdrop',
      role: 'presentation',
      onClick: (event: { target: unknown; currentTarget: unknown }) => {
        if (event.target === event.currentTarget) props.onClose();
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
        { className: 'mtg-lib-sheet__head' },
        h(
          'div',
          { className: 'mtg-lib-sheet__title-wrap' },
          h(
            'div',
            { className: 'mtg-lib-sheet__badges' },
            h(
              'span',
              {
                className: 'mtg-lib-status-pill',
                'data-status': entry.status.kind,
              },
              entry.status.pillLabel,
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
        { className: 'mtg-lib-sheet__body' },
        h('p', { className: 'mtg-lib-detail__blurb' }, entry.blurb),
        h(
          'div',
          { className: 'mtg-lib-detail__tags', 'aria-label': 'Classification tags' },
          h('span', { className: 'mtg-lib-tag' }, entry.format),
          h('span', { className: 'mtg-lib-tag' }, entry.mode),
          h('span', { className: 'mtg-lib-tag' }, entry.era),
          ...entry.styles.map((style) => h('span', { key: style, className: 'mtg-lib-tag' }, style)),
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
                h(
                  'button',
                  {
                    type: 'button',
                    className: 'mtg-btn mtg-lib-detail__swap',
                    onClick: () => {
                      setSelectedDeckId(selectedOpponentDeckId);
                      setSelectedOpponentDeckId(selectedDeckId);
                    },
                  },
                  'Swap sides',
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
        ),
        entry.contents.kind === 'decklist' && resolvedDecklists !== null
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
                        resolvedDecklists.yourName,
                      ),
                      h(
                        'button',
                        {
                          type: 'button',
                          className: 'mtg-btn',
                          'aria-pressed': inspectSide === 'opponent',
                          onClick: () => setInspectSide('opponent'),
                        },
                        `Opp: ${resolvedDecklists.theirName}`,
                      ),
                    )
                  : null,
              ),
              resolvedDecklists.loading
                ? h('p', { className: 'mtg-lib-detail__hint', role: 'status' }, 'Loading bundled decklist…')
                : h(
                    Fragment,
                    null,
                    renderDecklistSlots(
                      'Main Deck',
                      inspectSide === 'yours' ? resolvedDecklists.yourMain : resolvedDecklists.theirMain,
                      'Full card list loads from the staged bundle.',
                    ),
                    renderDecklistSlots(
                      'Sideboard',
                      inspectSide === 'yours'
                        ? resolvedDecklists.yourSideboard
                        : resolvedDecklists.theirSideboard,
                      'Game 1 only; no sideboarding.',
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
                )
              : null,
      ),
      h(
        'footer',
        { className: 'mtg-lib-sheet__foot' },
        blockingMessage === null
          ? null
          : h('p', { className: 'mtg-lib-sheet__blocker', role: 'status' }, blockingMessage),
        h(
          'div',
          { className: 'mtg-lib-sheet__actions' },
          entry.resume !== undefined && props.onResume !== undefined
            ? h(
                'button',
                {
                  type: 'button',
                  className: 'mtg-btn',
                  onClick: () => props.onResume!(entry.resume!),
                },
                entry.resume.detail === undefined
                  ? entry.resume.label
                  : `${entry.resume.label} (${entry.resume.detail})`,
              )
            : null,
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
            ctaLabel(entry, opponent),
          ),
        ),
      ),
    ),
  );
}
