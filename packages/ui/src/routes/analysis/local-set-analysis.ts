/**
 * Client-side set-composition, mana-curve, and local-played-games analysis for
 * sets that do not have a staged simulation sweep, plus JSON / CSV export
 * serializers for Explorer.
 */
import { createElement } from 'react';
import type { ReactElement } from 'react';
import { cardManaValue, type Card } from '@mtg/dsl';
import { cardColorIdentity } from '../../card/identity';
import { IDENTITY_LABELS, type ColorIdentity } from '../../styles/tokens';
import { DataTable, Stat, type TableRow } from './chart';
import { integer, percent } from './evidence';
import type { AnalysisRunView } from './AnalysisView';

export interface LocalSetSubject {
  readonly code: string;
  readonly name: string;
  readonly cards: readonly Card[];
}

export interface LocalPlayedGameSummary {
  readonly id: string;
  readonly seed: string;
  readonly setCode: string | null;
  readonly format: string;
  readonly timestamp: string;
  readonly status: 'saved' | 'finished';
  readonly seats: readonly [
    { readonly name: string; readonly deck: string },
    { readonly name: string; readonly deck: string },
  ];
  readonly turns: number;
  readonly decisions: number;
  readonly winner: 0 | 1 | null;
  readonly resultLabel: string;
}

export interface CountEntry {
  readonly key: string;
  readonly label: string;
  readonly count: number;
  readonly share: number;
}

export interface ManaCurveBucket {
  readonly bucket: string;
  readonly allNonLands: number;
  readonly creatures: number;
  readonly nonCreatures: number;
}

export interface LocalGamesSummary {
  readonly total: number;
  readonly finished: number;
  readonly inProgress: number;
  readonly seat0Wins: number;
  readonly seat1Wins: number;
  readonly draws: number;
  readonly meanTurns: number;
  readonly meanDecisions: number;
  readonly byFormat: readonly { readonly format: string; readonly count: number }[];
  readonly games: readonly LocalPlayedGameSummary[];
}

export interface LocalSetAnalysis {
  readonly set: { readonly code: string; readonly name: string };
  readonly totalCards: number;
  readonly creatures: number;
  readonly creatureShare: number;
  readonly lands: number;
  readonly nonLands: number;
  readonly meanManaValue: number;
  readonly creatureMeanManaValue: number;
  readonly colors: readonly CountEntry[];
  readonly rarities: readonly CountEntry[];
  readonly kinds: readonly CountEntry[];
  readonly curve: readonly ManaCurveBucket[];
  readonly localGames: LocalGamesSummary;
}

const COLOR_ORDER: readonly ColorIdentity[] = ['w', 'u', 'b', 'r', 'g', 'm', 'c'];
const RARITY_ORDER = ['common', 'uncommon', 'rare', 'mythic'] as const;
const KIND_ORDER = [
  'creature',
  'instant',
  'sorcery',
  'enchantment',
  'artifact',
  'planeswalker',
  'battle',
  'land',
] as const;
const CURVE_LABELS = ['0', '1', '2', '3', '4', '5', '6+'] as const;

function curveIndex(manaValue: number): number {
  if (manaValue <= 0) return 0;
  if (manaValue >= 6) return 6;
  return Math.floor(manaValue);
}

/** Computes instant client-side set composition, mana curve, and local played-games statistics. */
export function computeLocalSetAnalysis(
  subject: LocalSetSubject,
  localGames: readonly LocalPlayedGameSummary[],
): LocalSetAnalysis {
  const totalCards = subject.cards.length;
  const creatures = subject.cards.filter((card) => card.kind === 'creature');
  const lands = subject.cards.filter((card) => card.kind === 'land');
  const nonLands = subject.cards.filter((card) => card.kind !== 'land');

  const byColor = new Map<ColorIdentity, number>();
  const byRarity = new Map<string, number>();
  const byKind = new Map<string, number>();

  for (const card of subject.cards) {
    const id = cardColorIdentity(card);
    byColor.set(id, (byColor.get(id) ?? 0) + 1);
    byRarity.set(card.rarity, (byRarity.get(card.rarity) ?? 0) + 1);
    byKind.set(card.kind, (byKind.get(card.kind) ?? 0) + 1);
  }

  const colors: CountEntry[] = COLOR_ORDER.map((id) => {
    const count = byColor.get(id) ?? 0;
    return {
      key: id,
      label: IDENTITY_LABELS[id],
      count,
      share: totalCards > 0 ? count / totalCards : 0,
    };
  }).filter((row) => row.count > 0);

  const rarityKeys = [...new Set([...RARITY_ORDER, ...byRarity.keys()])];
  const rarities: CountEntry[] = rarityKeys
    .map((rarity) => {
      const count = byRarity.get(rarity) ?? 0;
      return {
        key: rarity,
        label: rarity,
        count,
        share: totalCards > 0 ? count / totalCards : 0,
      };
    })
    .filter((row) => row.count > 0);

  const kindKeys = [...new Set([...KIND_ORDER, ...byKind.keys()])];
  const kinds: CountEntry[] = kindKeys
    .map((kind) => {
      const count = byKind.get(kind) ?? 0;
      return {
        key: kind,
        label: kind,
        count,
        share: totalCards > 0 ? count / totalCards : 0,
      };
    })
    .filter((row) => row.count > 0);

  const allBuckets = [0, 0, 0, 0, 0, 0, 0];
  const creatureBuckets = [0, 0, 0, 0, 0, 0, 0];
  let totalMv = 0;
  let creatureMv = 0;

  for (const card of nonLands) {
    const mv = cardManaValue(card);
    totalMv += mv;
    const idx = curveIndex(mv);
    allBuckets[idx] = (allBuckets[idx] ?? 0) + 1;
    if (card.kind === 'creature') {
      creatureMv += mv;
      creatureBuckets[idx] = (creatureBuckets[idx] ?? 0) + 1;
    }
  }

  const curve: ManaCurveBucket[] = CURVE_LABELS.map((bucket, idx) => {
    const allCount = allBuckets[idx] ?? 0;
    const creatureCount = creatureBuckets[idx] ?? 0;
    return {
      bucket,
      allNonLands: allCount,
      creatures: creatureCount,
      nonCreatures: allCount - creatureCount,
    };
  });

  const finishedGames = localGames.filter((game) => game.status === 'finished');
  const formatCounts = new Map<string, number>();
  let totalTurns = 0;
  let totalDecisions = 0;
  for (const game of localGames) {
    formatCounts.set(game.format, (formatCounts.get(game.format) ?? 0) + 1);
    totalTurns += game.turns;
    totalDecisions += game.decisions;
  }

  const localGamesSummary: LocalGamesSummary = {
    total: localGames.length,
    finished: finishedGames.length,
    inProgress: localGames.length - finishedGames.length,
    seat0Wins: finishedGames.filter((game) => game.winner === 0).length,
    seat1Wins: finishedGames.filter((game) => game.winner === 1).length,
    draws: finishedGames.filter((game) => game.winner === null).length,
    meanTurns: localGames.length > 0 ? totalTurns / localGames.length : 0,
    meanDecisions: localGames.length > 0 ? totalDecisions / localGames.length : 0,
    byFormat: [...formatCounts.entries()]
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([format, count]) => ({ format, count })),
    games: localGames,
  };

  return {
    set: { code: subject.code, name: subject.name },
    totalCards,
    creatures: creatures.length,
    creatureShare: totalCards > 0 ? creatures.length / totalCards : 0,
    lands: lands.length,
    nonLands: nonLands.length,
    meanManaValue: nonLands.length > 0 ? totalMv / nonLands.length : 0,
    creatureMeanManaValue: creatures.length > 0 ? creatureMv / creatures.length : 0,
    colors,
    rarities,
    kinds,
    curve,
    localGames: localGamesSummary,
  };
}

function csvCell(value: string | number | null | undefined): string {
  if (value === null || value === undefined) return '';
  const text = String(value);
  if (/[",\r\n]/.test(text)) {
    return `"${text.replace(/"/g, '""')}"`;
  }
  return text;
}

function csvLine(cells: readonly (string | number | null | undefined)[]): string {
  return cells.map(csvCell).join(',');
}

/** Builds a portable JSON export for Explorer (staged sweep and/or client-side set analysis). */
export function buildAnalysisExportJson(options: {
  readonly runView?: AnalysisRunView | null;
  readonly localAnalysis?: LocalSetAnalysis | null;
}): string {
  return JSON.stringify(
    {
      schema: 'mtg-ui/explorer-analysis-export/1',
      exportedAt: new Date().toISOString(),
      ...(options.runView === null || options.runView === undefined
        ? {}
        : {
            run: {
              id: options.runView.run.id,
              label: options.runView.run.label,
              set: options.runView.run.set,
              seed: options.runView.run.seed,
              producedBy: options.runView.run.producedBy,
              fairness: options.runView.run.fairness,
              health: options.runView.run.health,
              cards: options.runView.run.cards,
              precons: options.runView.run.precons,
            },
          }),
      ...(options.localAnalysis === null || options.localAnalysis === undefined
        ? {}
        : { localAnalysis: options.localAnalysis }),
    },
    null,
    2,
  );
}

/**
 * Builds an RFC-4180 CSV export for Explorer.
 *
 * Exports per-card sweep performance when a staged analysis run is active, or
 * per-card set composition & mana value rows when client-side fallback analysis
 * is active.
 */
export function buildAnalysisExportCsv(options: {
  readonly runView?: AnalysisRunView | null;
  readonly localSubject?: LocalSetSubject | null;
  readonly localAnalysis?: LocalSetAnalysis | null;
}): string {
  if (options.runView !== null && options.runView !== undefined) {
    const header = csvLine([
      'set_code',
      'run_id',
      'card_id',
      'name',
      'rarity',
      'identity',
      'games',
      'distinct_games',
      'wins',
      'win_rate',
    ]);
    const rows = options.runView.run.cards.entries.map((entry) =>
      csvLine([
        options.runView!.run.set.code,
        options.runView!.run.id,
        entry.cardId,
        entry.name,
        entry.rarity,
        entry.identity,
        entry.games,
        entry.distinctGames,
        entry.wins,
        entry.winRate === null ? '' : entry.winRate.toFixed(4),
      ]),
    );
    return `${[header, ...rows].join('\n')}\n`;
  }

  if (
    options.localSubject !== null &&
    options.localSubject !== undefined &&
    options.localSubject.cards.length > 0
  ) {
    const header = csvLine([
      'set_code',
      'card_id',
      'name',
      'kind',
      'rarity',
      'color_identity',
      'mana_value',
      'power',
      'toughness',
    ]);
    const rows = options.localSubject.cards.map((card) =>
      csvLine([
        options.localSubject!.code,
        card.id,
        card.name,
        card.kind,
        card.rarity,
        cardColorIdentity(card),
        card.kind === 'land' ? '' : cardManaValue(card),
        card.kind === 'creature' ? card.power : '',
        card.kind === 'creature' ? card.toughness : '',
      ]),
    );
    return `${[header, ...rows].join('\n')}\n`;
  }

  const header = csvLine(['set_code', 'bucket', 'all_non_lands', 'creatures', 'non_creatures']);
  const curveRows = (options.localAnalysis?.curve ?? []).map((row) =>
    csvLine([
      options.localAnalysis?.set.code ?? '',
      row.bucket,
      row.allNonLands,
      row.creatures,
      row.nonCreatures,
    ]),
  );
  return `${[header, ...curveRows].join('\n')}\n`;
}

export const LOCAL_ANALYSIS_TABS = ['overview', 'composition', 'games'] as const;
export type LocalAnalysisTab = (typeof LOCAL_ANALYSIS_TABS)[number];

export const LOCAL_TAB_LABELS: Readonly<Record<LocalAnalysisTab, string>> = {
  overview: 'Overview',
  composition: 'Composition',
  games: 'Local games',
};

export interface LocalSetAnalysisPanelProps {
  readonly analysis: LocalSetAnalysis;
  readonly tab?: LocalAnalysisTab;
  readonly onWatchReplay?: (savedGameId: string) => void;
}

/** Client-side set composition, mana curve, and local played-games view. */
export function LocalSetAnalysisPanel(props: LocalSetAnalysisPanelProps): ReactElement {
  const { analysis } = props;
  const tab = props.tab ?? 'overview';

  const colorRows: readonly TableRow[] = analysis.colors.map((row) => ({
    key: row.key,
    cells: [row.label, integer(row.count), percent(row.share)],
  }));

  const rarityRows: readonly TableRow[] = analysis.rarities.map((row) => ({
    key: row.key,
    cells: [row.label, integer(row.count), percent(row.share)],
  }));

  const kindRows: readonly TableRow[] = analysis.kinds.map((row) => ({
    key: row.key,
    cells: [row.label, integer(row.count), percent(row.share)],
  }));

  const curveRows: readonly TableRow[] = analysis.curve.map((row) => ({
    key: row.bucket,
    cells: [row.bucket, integer(row.allNonLands), integer(row.creatures), integer(row.nonCreatures)],
  }));

  const overviewSection = createElement(
    'div',
    { className: 'mtg-analysis' },
    createElement(
      'div',
      { className: 'mtg-stats' },
      createElement(Stat, {
        label: 'Cards in set',
        value: integer(analysis.totalCards),
        note: `${integer(analysis.creatures)} creatures (${percent(analysis.creatureShare)})`,
      }),
      createElement(Stat, {
        label: 'Mean mana value',
        value: analysis.meanManaValue.toFixed(2),
        note: `creatures ${analysis.creatureMeanManaValue.toFixed(2)}`,
      }),
      createElement(Stat, {
        label: 'Local games played',
        value: integer(analysis.localGames.total),
        note:
          analysis.localGames.total === 0
            ? 'play a match to record'
            : `${integer(analysis.localGames.finished)} finished · ${integer(analysis.localGames.inProgress)} saved`,
      }),
    ),
    createElement(
      'section',
      { className: 'mtg-panel', 'aria-label': 'Mana curve' },
      createElement(
        'div',
        { className: 'mtg-panel__head' },
        createElement('span', { className: 'mtg-panel__title' }, 'Mana curve'),
        createElement('span', { className: 'mtg-panel__note' }, `${integer(analysis.nonLands)} non-lands`),
      ),
      createElement(
        'div',
        { className: 'mtg-panel__body' },
        createElement(DataTable, {
          columns: ['MV', 'All', 'Creatures', 'Non-creatures'],
          rows: curveRows,
        }),
      ),
    ),
  );

  const compositionSection = createElement(
    'div',
    { className: 'mtg-grid' },
    createElement(
      'section',
      { className: 'mtg-panel', 'aria-label': 'Color identity composition' },
      createElement(
        'div',
        { className: 'mtg-panel__head' },
        createElement('span', { className: 'mtg-panel__title' }, 'Colors'),
        createElement('span', { className: 'mtg-panel__note' }, `${integer(analysis.totalCards)} cards`),
      ),
      createElement(
        'div',
        { className: 'mtg-panel__body' },
        createElement(DataTable, {
          columns: ['Identity', 'Cards', 'Share'],
          rows: colorRows,
        }),
      ),
    ),
    createElement(
      'section',
      { className: 'mtg-panel', 'aria-label': 'Rarity and card type composition' },
      createElement(
        'div',
        { className: 'mtg-panel__head' },
        createElement('span', { className: 'mtg-panel__title' }, 'Rarities & types'),
        createElement('span', { className: 'mtg-panel__note' }, analysis.set.code),
      ),
      createElement(
        'div',
        { className: 'mtg-panel__body' },
        createElement(DataTable, {
          columns: ['Rarity', 'Cards', 'Share'],
          rows: rarityRows,
        }),
        createElement(DataTable, {
          columns: ['Type', 'Cards', 'Share'],
          rows: kindRows,
        }),
      ),
    ),
  );

  const gamesSection = createElement(
    'div',
    { className: 'mtg-analysis' },
    createElement(
      'div',
      { className: 'mtg-stats' },
      createElement(Stat, {
        label: 'Local games played',
        value: integer(analysis.localGames.total),
        note:
          analysis.localGames.total === 0
            ? 'play a match to record'
            : `${integer(analysis.localGames.finished)} finished · ${integer(analysis.localGames.inProgress)} saved`,
      }),
      createElement(Stat, {
        label: 'Match record',
        value: `${integer(analysis.localGames.seat0Wins)}-${integer(analysis.localGames.seat1Wins)}-${integer(analysis.localGames.draws)}`,
        note: 'You - Opponent - Draws',
      }),
      createElement(Stat, {
        label: 'Average length',
        value:
          analysis.localGames.total === 0 ? '0.0 turns' : `${analysis.localGames.meanTurns.toFixed(1)} turns`,
        note:
          analysis.localGames.total === 0
            ? 'no decisions yet'
            : `avg ${analysis.localGames.meanDecisions.toFixed(0)} decisions`,
      }),
    ),
    createElement(
      'section',
      { className: 'mtg-panel', 'aria-label': 'Local played games' },
      createElement(
        'div',
        { className: 'mtg-panel__head' },
        createElement('span', { className: 'mtg-panel__title' }, 'Local played games'),
        createElement(
          'span',
          { className: 'mtg-panel__note' },
          analysis.localGames.total === 0
            ? 'none recorded yet'
            : `${integer(analysis.localGames.seat0Wins)}-${integer(analysis.localGames.seat1Wins)}-${integer(analysis.localGames.draws)} · avg ${analysis.localGames.meanTurns.toFixed(1)} turns`,
        ),
      ),
      createElement(
        'div',
        { className: 'mtg-panel__body' },
        analysis.localGames.games.length === 0
          ? createElement(
              'p',
              { className: 'mtg-page-note' },
              `No local ${analysis.set.name} games recorded yet. Play a match to see local results and offline replays here.`,
            )
          : createElement(
              'div',
              { className: 'mtg-scroll' },
              createElement(
                'table',
                { className: 'mtg-table' },
                createElement(
                  'thead',
                  null,
                  createElement(
                    'tr',
                    null,
                    createElement('th', { key: 'fmt' }, 'Format'),
                    createElement('th', { key: 'match' }, 'Match'),
                    createElement('th', { key: 'res' }, 'Result'),
                    createElement('th', { key: 'act' }, 'Replay'),
                  ),
                ),
                createElement(
                  'tbody',
                  null,
                  ...analysis.localGames.games.map((game) =>
                    createElement(
                      'tr',
                      { key: game.id },
                      createElement('td', { key: 'fmt' }, game.format),
                      createElement('td', { key: 'match' }, `${game.seats[0].deck} vs ${game.seats[1].deck}`),
                      createElement('td', { key: 'res' }, game.resultLabel),
                      createElement(
                        'td',
                        { key: 'act' },
                        props.onWatchReplay === undefined
                          ? game.status
                          : createElement(
                              'button',
                              {
                                type: 'button',
                                className: 'mtg-btn',
                                onClick: () => props.onWatchReplay?.(game.id),
                              },
                              'Watch Replay',
                            ),
                      ),
                    ),
                  ),
                ),
              ),
            ),
      ),
    ),
  );

  return createElement(
    'div',
    { className: 'mtg-analysis', 'aria-label': 'Client-side set analysis' },
    tab === 'overview' ? overviewSection : tab === 'composition' ? compositionSection : gamesSection,
  );
}
