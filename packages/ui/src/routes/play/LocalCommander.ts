import { createElement as h, Fragment, useMemo, useState } from 'react';
import { COLORS, type Card, type Color } from '@mtg/dsl';
import { normalizeQuickEmblems } from '@mtg/kernel';
import { greedyBot } from '@mtg/sim/bot';
import { strongBot } from '@mtg/sim/strong';
import type { UiRouter } from '../../app/router';
import { colorToIdentity } from '../../card/identity';
import { registryPip } from '../../card/ManaPips';
import { setIconHref } from '../../card/set-icon';
import { colorWord, DEFAULT_SYMBOL_SET } from '../../card/symbols';
import type { ArtResolver } from '../../lab/art-manifest';
import { commanderTableName, seatedCommander, type CommanderTable } from '../../lab/commander-table';
import { deckColorPips } from '../deck/DeckCard';
import {
  CommanderDeckInspectSheet,
  CommanderOpponentSheet,
  commanderDeckColors,
  commanderDeckTitle,
  commanderKindLabel,
  commanderOptionLabel,
  computeCommanderDeckStats,
  deckColorAttributes,
  filterCommanderDecks,
  pickRandomOpponent,
  resolveCommanderHeroArt,
  type CommanderDeckEntry,
} from './CommanderHub';
import { LiveGame } from './LiveGame';
import { useOpponent } from './opponent';
import { playButton } from './PlayLanding';
import { decodeQuickEmblemsParam } from './quick-emblems';
import { newSeed } from './seed';

function deckMonogram(title: string, setCode: string): string {
  const cleaned = setCode.trim();
  if (cleaned.length > 0 && cleaned.length <= 4) return cleaned.toUpperCase();
  return title
    .split(/\s+/u)
    .slice(0, 2)
    .map((word) => word[0] ?? '')
    .join('')
    .toUpperCase();
}

function findRouteDeck(
  table: CommanderTable,
  deckParam: string | undefined,
  commander: string | undefined,
): CommanderDeckEntry | undefined {
  if (deckParam !== undefined && deckParam !== '') {
    const byDeckId = table.decks.find((entry) => entry.id === deckParam);
    if (byDeckId !== undefined) return byDeckId;
  }
  const byCommander = table.decks.find((entry) =>
    [entry.commander, ...entry.alternativeCommanders].some((card) => card.id === commander),
  );
  if (byCommander !== undefined) return byCommander;
  if (deckParam !== undefined && deckParam !== '') {
    return table.decks.find((entry) => entry.commander.id === deckParam);
  }
  return undefined;
}

function findRouteOpponent(
  table: CommanderTable,
  deck: CommanderDeckEntry,
  opponentParam: string | undefined,
): CommanderDeckEntry {
  if (opponentParam !== undefined && opponentParam !== '') {
    const explicit =
      table.decks.find((entry) => entry.id === opponentParam) ??
      table.decks.find((entry) => entry.commander.id === opponentParam);
    if (explicit !== undefined) return explicit;
  }
  const deckIndex = table.decks.indexOf(deck);
  return table.decks[(deckIndex + 1) % table.decks.length]!;
}

export function LocalCommander({
  table,
  router,
  artFor,
  sourceStem,
  collectionName,
}: {
  readonly table: CommanderTable;
  readonly router: UiRouter;
  readonly artFor: ArtResolver;
  readonly sourceStem?: string;
  readonly collectionName?: string;
}) {
  const botPreference = useOpponent();
  const [chosenByDeck, setChosenByDeck] = useState<Readonly<Record<string, string>>>({});
  const [failedArt, setFailedArt] = useState<ReadonlySet<string>>(() => new Set());
  const [query, setQuery] = useState('');
  const [colorFilter, setColorFilter] = useState<Color | null>(null);
  const [opponentPickerDeckId, setOpponentPickerDeckId] = useState<string | null>(null);
  const [inspectDeckId, setInspectDeckId] = useState<string | null>(null);

  const {
    commander,
    deck: deckParam,
    opponent: opponentParam,
    seed,
    emblems: emblemsParam,
  } = router.route.params;
  const quickEmblems = normalizeQuickEmblems(decodeQuickEmblemsParam(emblemsParam));
  const deck = findRouteDeck(table, deckParam, commander);

  const availableColors = useMemo((): readonly Color[] => {
    const present = new Set<Color>();
    for (const entry of table.decks) {
      for (const leader of [entry.commander, ...entry.alternativeCommanders]) {
        for (const color of leader.colors) present.add(color);
      }
    }
    return COLORS.filter((color) => present.has(color));
  }, [table.decks]);

  const showToolbar = table.decks.length >= 3;
  const filteredDecks = useMemo(
    () => (showToolbar ? filterCommanderDecks(table.decks, query, colorFilter, table.setCode) : table.decks),
    [showToolbar, table.decks, query, colorFilter, table.setCode],
  );

  if (deck !== undefined && seed !== undefined) {
    const you = seatedCommander(deck, commander ?? null);
    const other = findRouteOpponent(table, deck, opponentParam);
    const opponent = seatedCommander(other, null);
    const policy = botPreference.kind;
    const agent =
      policy === 'strong'
        ? strongBot(opponent.name, {
            ownDeck: [...opponent.cards, opponent.commander],
            opponentPool: [...you.cards, you.commander],
          })
        : greedyBot(opponent.name);
    return h(LiveGame, {
      key: `${you.commander.id}/${opponent.name}/${seed}`,
      report: null,
      artFor,
      gameUtilities: playButton('Back to commander decks', null, () =>
        router.setParams({ commander: '', deck: '', opponent: '', seed: '' }),
      ),
      config: {
        setup: {
          seed,
          decks: [you, opponent],
          ...(quickEmblems.length > 0 ? { quickEmblems } : {}),
        },
        seats: [
          { kind: 'human', name: 'You' },
          { kind: 'bot', agent },
        ],
        names: ['You', opponent.name],
        viewer: 0,
        botPolicy: policy,
        ...(policy === 'strong' ? { botThinks: true } : {}),
      },
    });
  }

  const resolvedSource = sourceStem ?? 'local-commander';
  const collectionTitle =
    collectionName !== undefined && collectionName.trim().length > 0
      ? collectionName.trim()
      : commanderTableName(table);
  const iconHref = setIconHref(table.setCode);

  const activeLeaderFor = (entry: CommanderDeckEntry): Card => {
    const leaders = [entry.commander, ...entry.alternativeCommanders];
    const selectedId = chosenByDeck[entry.id] ?? entry.commander.id;
    return leaders.find((card) => card.id === selectedId) ?? entry.commander;
  };

  const launchMatchup = (
    playerDeck: CommanderDeckEntry,
    playerCommander: Card,
    opponentDeck: CommanderDeckEntry,
  ): void => {
    setOpponentPickerDeckId(null);
    setInspectDeckId(null);
    router.setParams({
      source: resolvedSource,
      deck: playerDeck.id,
      commander: playerCommander.id,
      opponent: opponentDeck.id,
      seed: newSeed('commander'),
    });
  };

  const launchRandom = (entry: CommanderDeckEntry): void => {
    const active = activeLeaderFor(entry);
    const picked = pickRandomOpponent(table.decks, entry.id);
    launchMatchup(entry, active, picked);
  };

  const markArtFailed = (src: string): void => {
    setFailedArt((prev) => {
      if (prev.has(src)) return prev;
      const next = new Set(prev);
      next.add(src);
      return next;
    });
  };

  const opponentPickerDeck =
    opponentPickerDeckId === null
      ? undefined
      : table.decks.find((entry) => entry.id === opponentPickerDeckId);
  const inspectDeck =
    inspectDeckId === null ? undefined : table.decks.find((entry) => entry.id === inspectDeckId);

  const cardCountSample = 1 + (table.decks[0]?.cards.length ?? 99);
  const isFiltered = showToolbar && (query.trim().length > 0 || colorFilter !== null);
  const summaryText = isFiltered
    ? `Showing ${String(filteredDecks.length)} of ${String(table.decks.length)} decks · ${String(cardCountSample)} cards · 1v1 vs. bot`
    : `${String(table.decks.length)} decks · ${String(cardCountSample)} cards · 1v1 vs. bot`;

  return h(
    Fragment,
    null,
    h(
      'section',
      { className: 'mtg-cmd-hub', 'aria-label': collectionTitle },
      h(
        'header',
        { className: 'mtg-cmd-hub__head' },
        h(
          'div',
          { className: 'mtg-lib-head__titles' },
          h(
            'div',
            { className: 'mtg-cmd-hub__title-row' },
            h('h2', { className: 'mtg-lib-head__title' }, collectionTitle),
            h('span', { className: 'mtg-lib-tag' }, table.setCode),
          ),
          h('p', { className: 'mtg-lib-head__summary' }, summaryText),
        ),
        showToolbar
          ? h(
              'div',
              { className: 'mtg-cmd-hub__toolbar' },
              h('input', {
                type: 'search',
                className: 'mtg-input mtg-lib-search',
                value: query,
                placeholder: 'Search commanders or decks…',
                'aria-label': 'Search commander decks',
                onChange: (event: { readonly target: { readonly value: string } }) =>
                  setQuery(event.target.value),
              }),
              availableColors.length > 1
                ? h(
                    'div',
                    {
                      className: 'mtg-cmd-hub__colors',
                      role: 'group',
                      'aria-label': 'Filter by color',
                    },
                    h(
                      'button',
                      {
                        type: 'button',
                        className: 'mtg-btn mtg-lib-pill mtg-cmd-filter-pill',
                        'aria-pressed': colorFilter === null,
                        onClick: () => setColorFilter(null),
                      },
                      'All',
                    ),
                    ...availableColors.map((color) =>
                      h(
                        'button',
                        {
                          key: color,
                          type: 'button',
                          className: 'mtg-btn mtg-lib-pill mtg-cmd-filter-pill',
                          'aria-label': `Filter ${colorWord(color) ?? color}`,
                          'aria-pressed': colorFilter === color,
                          onClick: () => setColorFilter((prev) => (prev === color ? null : color)),
                        },
                        registryPip(color, color, colorToIdentity(color), DEFAULT_SYMBOL_SET, color),
                      ),
                    ),
                  )
                : null,
            )
          : null,
      ),
      filteredDecks.length === 0
        ? h(
            'div',
            { className: 'mtg-cmd-hub__empty' },
            h('p', { className: 'mtg-lib-detail__hint' }, 'No commander decks match that search.'),
            h(
              'button',
              {
                type: 'button',
                className: 'mtg-btn',
                onClick: () => {
                  setQuery('');
                  setColorFilter(null);
                },
              },
              'Reset filters',
            ),
          )
        : h(
            'div',
            {
              className: 'mtg-cmd-grid',
              'data-count': String(filteredDecks.length),
            },
            ...filteredDecks.map((entry) => {
              const leaders = [entry.commander, ...entry.alternativeCommanders];
              const active = activeLeaderFor(entry);
              const title = commanderDeckTitle(entry.commander, entry.name);
              const colors = commanderDeckColors(active, entry.commander);
              const colorAttrs = deckColorAttributes(colors);
              const heroArtSrc = resolveCommanderHeroArt(
                artFor,
                active,
                entry.commander,
                table.art,
                failedArt,
              );
              const stats = computeCommanderDeckStats(active, entry.cards);
              const showCommanderSub = title !== active.name;

              return h(
                'article',
                {
                  key: entry.id,
                  className: 'mtg-lib-card mtg-lib-card--featured mtg-cmd-card',
                  ...colorAttrs,
                  'aria-label': title,
                },
                h(
                  'div',
                  {
                    className: 'mtg-lib-card__hero mtg-cmd-card__hero',
                    'data-has-art': String(heroArtSrc !== null),
                  },
                  heroArtSrc !== null
                    ? h('img', {
                        className: 'mtg-lib-card__hero-img',
                        src: heroArtSrc,
                        alt: `${active.name} art`,
                        loading: 'lazy',
                        onError: () => markArtFailed(heroArtSrc),
                      })
                    : null,
                  h('div', { className: 'mtg-lib-card__hero-scrim', 'aria-hidden': 'true' }),
                  h(
                    'div',
                    { className: 'mtg-lib-card__hero-top' },
                    h(
                      'p',
                      { className: 'mtg-lib-card__event' },
                      `${table.setCode} · ${String(stats.totalCards)} cards`,
                    ),
                    h('div', { className: 'mtg-lib-card__hero-badges' }, deckColorPips(colors)),
                  ),
                  heroArtSrc === null
                    ? iconHref !== null
                      ? h('span', {
                          className: 'mtg-lib-card__hero-icon',
                          'aria-hidden': 'true',
                          style: { '--mtg-set-icon': `url("${iconHref}")` } as Record<string, string>,
                        })
                      : h(
                          'span',
                          { className: 'mtg-cmd-card__monogram', 'aria-hidden': 'true' },
                          deckMonogram(title, table.setCode),
                        )
                    : null,
                ),
                h(
                  'div',
                  { className: 'mtg-lib-card__body' },
                  h('h3', { className: 'mtg-lib-card__title' }, title),
                  h(
                    'p',
                    { className: 'mtg-cmd-card__commander' },
                    showCommanderSub
                      ? active.name
                      : `${commanderKindLabel(active)} · ${String(stats.totalCards)} cards`,
                  ),
                  h(
                    'p',
                    { className: 'mtg-cmd-card__plan' },
                    `${String(stats.creatureCount)} creatures · ${String(stats.nonCreatureSpellCount)} spells · ${String(stats.landCount)} lands`,
                  ),
                  leaders.length > 1
                    ? h(
                        'div',
                        {
                          className: 'mtg-cmd-card__leaders',
                          role: 'group',
                          'aria-label': `${title} commander`,
                        },
                        ...leaders.map((card) =>
                          h(
                            'button',
                            {
                              key: card.id,
                              type: 'button',
                              className: 'mtg-btn mtg-cmd-card__leader',
                              'aria-pressed': card.id === active.id,
                              'aria-label': card.name,
                              onClick: () =>
                                setChosenByDeck((prev) => ({
                                  ...prev,
                                  [entry.id]: card.id,
                                })),
                            },
                            h('span', null, commanderOptionLabel(card, title)),
                            h('span', { className: 'mtg-cmd-card__leader-kind' }, commanderKindLabel(card)),
                          ),
                        ),
                      )
                    : null,
                  h(
                    'div',
                    { className: 'mtg-lib-card__actions' },
                    h(
                      'button',
                      {
                        type: 'button',
                        className: 'mtg-btn mtg-lib-card__play',
                        'data-variant': 'primary',
                        'aria-label': `Play random matchup — ${active.name}`,
                        onClick: () => launchRandom(entry),
                      },
                      'Play random matchup',
                    ),
                    h(
                      'div',
                      { className: 'mtg-lib-card__actions-row' },
                      h(
                        'button',
                        {
                          type: 'button',
                          className: 'mtg-btn',
                          'aria-label': `Choose opponent — ${title}`,
                          onClick: () => setOpponentPickerDeckId(entry.id),
                        },
                        'Choose opponent',
                      ),
                      h(
                        'button',
                        {
                          type: 'button',
                          className: 'mtg-btn',
                          'aria-label': `Inspect decklist — ${title}`,
                          onClick: () => setInspectDeckId(entry.id),
                        },
                        'Inspect decklist',
                      ),
                    ),
                  ),
                ),
              );
            }),
          ),
    ),
    opponentPickerDeck !== undefined
      ? h(CommanderOpponentSheet, {
          playerDeck: opponentPickerDeck,
          playerCommander: activeLeaderFor(opponentPickerDeck),
          candidates: table.decks.filter((candidate) => candidate.id !== opponentPickerDeck.id),
          setCode: table.setCode,
          artFor,
          ...(table.art === undefined ? {} : { tableArt: table.art }),
          failedArt,
          onArtError: markArtFailed,
          onSelectOpponent: (opponentDeck) =>
            launchMatchup(opponentPickerDeck, activeLeaderFor(opponentPickerDeck), opponentDeck),
          onClose: () => setOpponentPickerDeckId(null),
        })
      : null,
    inspectDeck !== undefined
      ? h(CommanderDeckInspectSheet, {
          deck: inspectDeck,
          activeCommander: activeLeaderFor(inspectDeck),
          collectionTitle,
          setCode: table.setCode,
          artFor,
          ...(table.art === undefined ? {} : { tableArt: table.art }),
          failedArt,
          onArtError: markArtFailed,
          onSelectCommander: (commanderId) =>
            setChosenByDeck((prev) => ({
              ...prev,
              [inspectDeck.id]: commanderId,
            })),
          onPlayRandom: () => launchRandom(inspectDeck),
          onOpenChooseOpponent: () => {
            setInspectDeckId(null);
            setOpponentPickerDeckId(inspectDeck.id);
          },
          onClose: () => setInspectDeckId(null),
        })
      : null,
  );
}
