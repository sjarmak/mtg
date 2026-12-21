/**
 * @vitest-environment jsdom
 */
import { createElement as h } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { EXAMPLE_CARDS } from '@mtg/dsl';
import { LabApp } from '../../src/dev/LabApp';
import { SET_INDEX_VERSION, readSetIndex } from '../../src/lab/set-index';
import { AnalysisSurface } from '../../src/routes/analysis/AnalysisView';
import { ANALYSIS_CSS } from '../../src/routes/analysis/styles';
import {
  buildAnalysisExportCsv,
  buildAnalysisExportJson,
  computeLocalSetAnalysis,
  type LocalPlayedGameSummary,
} from '../../src/routes/analysis/local-set-analysis';

function jsonResponse(body: unknown, status: number = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

interface BrowserGlobals {
  readonly localStorage: { clear(): void };
  readonly location: { hash: string };
  readonly window: EventTarget;
}

function browserGlobals(): BrowserGlobals {
  return globalThis as unknown as BrowserGlobals;
}

function attr(node: unknown, name: string): string | null {
  return (node as { getAttribute(attrName: string): string | null }).getAttribute(name);
}

beforeEach(() => {
  browserGlobals().localStorage.clear();
  browserGlobals().location.hash = '#/analysis/explorer';
});

afterEach(() => {
  cleanup();
  browserGlobals().localStorage.clear();
  vi.restoreAllMocks();
});

describe('per-set Explorer analysis metadata, client-side fallback, and export', () => {
  it('accepts optional per-set analysisUrl, replayUrl, and calibrationUrl in sets/index.json', () => {
    const parsed = readSetIndex(
      {
        formatVersion: SET_INDEX_VERSION,
        selected: 'alpha',
        sets: [
          {
            stem: 'alpha',
            name: 'Alpha Set',
            code: 'ALP',
            what: 'test build',
            cardCount: 10,
            reduced: false,
            origin: 'custom',
            setUrl: 'sets/alpha/set.json',
            analysisUrl: 'sets/alpha/analysis.json',
            replayUrl: 'sets/alpha/replay.jsonl',
            calibrationUrl: 'sets/alpha/calibration.json',
          },
        ],
      },
      'sets/index.json',
    );
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    expect(parsed.index.sets[0]?.analysisUrl).toBe('sets/alpha/analysis.json');
    expect(parsed.index.sets[0]?.replayUrl).toBe('sets/alpha/replay.jsonl');
    expect(parsed.index.sets[0]?.calibrationUrl).toBe('sets/alpha/calibration.json');
  });

  it('computes client-side set composition, mana curve, and local played games, and exports JSON/CSV', () => {
    const localGames: readonly LocalPlayedGameSummary[] = [
      {
        id: 'TST:draft:seed-1',
        seed: 'seed-1',
        setCode: 'TST',
        format: 'draft',
        timestamp: '2026-12-19T12:00:00.000Z',
        status: 'finished',
        seats: [
          { name: 'You', deck: 'RW Aggro' },
          { name: 'Opponent', deck: 'UB Control' },
        ],
        turns: 7,
        decisions: 42,
        winner: 0,
        resultLabel: 'You won · 7 turns',
      },
    ];

    const analysis = computeLocalSetAnalysis(
      { code: 'TST', name: 'Test Set', cards: EXAMPLE_CARDS },
      localGames,
    );
    expect(analysis.totalCards).toBe(EXAMPLE_CARDS.length);
    expect(analysis.curve).toHaveLength(7);
    expect(analysis.localGames.total).toBe(1);
    expect(analysis.localGames.seat0Wins).toBe(1);
    expect(analysis.localGames.meanTurns).toBe(7);

    const json = JSON.parse(buildAnalysisExportJson({ localAnalysis: analysis })) as {
      schema: string;
      localAnalysis: { set: { code: string }; totalCards: number };
    };
    expect(json.schema).toBe('mtg-ui/explorer-analysis-export/1');
    expect(json.localAnalysis.set.code).toBe('TST');
    expect(json.localAnalysis.totalCards).toBe(EXAMPLE_CARDS.length);

    const csv = buildAnalysisExportCsv({
      localSubject: { code: 'TST', name: 'Test Set', cards: EXAMPLE_CARDS },
      localAnalysis: analysis,
    });
    const lines = csv.trim().split('\n');
    expect(lines[0]).toBe('set_code,card_id,name,kind,rarity,color_identity,mana_value,power,toughness');
    expect(lines.length).toBe(EXAMPLE_CARDS.length + 1);
  });

  it('renders client-side fallback underline tabs that switch panels and Export Analysis actions in AnalysisSurface', () => {
    const onExport = vi.fn();
    const onWatchReplay = vi.fn();
    const onSelectTab = vi.fn();
    const onSetParams = vi.fn();
    const localGames: readonly LocalPlayedGameSummary[] = [
      {
        id: 'TST:sealed:seed-9',
        seed: 'seed-9',
        setCode: 'TST',
        format: 'sealed',
        timestamp: '2026-12-19T12:00:00.000Z',
        status: 'finished',
        seats: [
          { name: 'You', deck: 'Deck A' },
          { name: 'Opponent', deck: 'Deck B' },
        ],
        turns: 6,
        decisions: 30,
        winner: 1,
        resultLabel: 'Opponent won · 6 turns',
      },
    ];

    render(
      h(AnalysisSurface, {
        runs: { status: 'absent' },
        games: { status: 'absent' },
        route: { mode: 'analysis', sub: 'explorer', params: {} },
        onSetParams,
        onSelectTab,
        localSet: { code: 'TST', name: 'Test Set', cards: EXAMPLE_CARDS },
        localGames,
        onWatchReplay,
        onExportAnalysis: onExport,
      }),
    );

    expect(screen.getByLabelText('Client-side set analysis')).toBeTruthy();

    // Client-side mode shows only supported tabs, never sweep-only tabs or unready optional sections.
    expect(attr(screen.getByRole('button', { name: 'Overview' }), 'aria-current')).toBe('page');
    expect(screen.getByRole('button', { name: 'Composition' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Local games' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Archetype health' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Reference calibration' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Evidence' })).toBeNull();

    // Overview shows stats + Mana curve, not Composition or Local games panels.
    expect(screen.getByLabelText('Mana curve')).toBeTruthy();
    expect(screen.queryByLabelText('Color identity composition')).toBeNull();
    expect(screen.queryByLabelText('Local played games')).toBeNull();

    // Clicking Composition switches to Colors + Rarities & types.
    fireEvent.click(screen.getByRole('button', { name: 'Composition' }));
    expect(onSelectTab).toHaveBeenCalledWith('composition');
    expect(onSetParams).toHaveBeenCalledWith({ section: '', tab: 'composition' });
    expect(attr(screen.getByRole('button', { name: 'Composition' }), 'aria-current')).toBe('page');
    expect(screen.getByLabelText('Color identity composition')).toBeTruthy();
    expect(screen.getByLabelText('Rarity and card type composition')).toBeTruthy();
    expect(screen.queryByLabelText('Mana curve')).toBeNull();
    expect(screen.queryByLabelText('Local played games')).toBeNull();

    // Clicking Local games switches to local game stats + Watch Replay table.
    fireEvent.click(screen.getByRole('button', { name: 'Local games' }));
    expect(onSelectTab).toHaveBeenCalledWith('games');
    expect(onSetParams).toHaveBeenCalledWith({ section: '', tab: 'games' });
    expect(attr(screen.getByRole('button', { name: 'Local games' }), 'aria-current')).toBe('page');
    expect(screen.getByLabelText('Local played games')).toBeTruthy();
    expect(screen.queryByLabelText('Mana curve')).toBeNull();
    expect(screen.queryByLabelText('Color identity composition')).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: 'Watch Replay' }));
    expect(onWatchReplay).toHaveBeenCalledWith('TST:sealed:seed-9');

    // Clicking Overview switches back to Mana curve.
    fireEvent.click(screen.getByRole('button', { name: 'Overview' }));
    expect(onSelectTab).toHaveBeenCalledWith('overview');
    expect(screen.getByLabelText('Mana curve')).toBeTruthy();
    expect(screen.queryByLabelText('Local played games')).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: 'Export Analysis (JSON)' }));
    expect(onExport).toHaveBeenCalledWith(
      expect.objectContaining({
        format: 'json',
        filename: 'tst-analysis.json',
        mimeType: 'application/json',
      }),
    );

    fireEvent.click(screen.getByRole('button', { name: 'Export Analysis (CSV)' }));
    expect(onExport).toHaveBeenCalledWith(
      expect.objectContaining({
        format: 'csv',
        filename: 'tst-analysis.csv',
        mimeType: 'text/csv',
      }),
    );

    expect(ANALYSIS_CSS).toContain('box-shadow: inset 0 -2px 0 0 var(--mtg-accent);');
    expect(ANALYSIS_CSS).toContain('.mtg-analysis__export');
  });

  it('loads per-set analysisUrl when switching sets in LabApp and falls back to client-side analysis', async () => {
    const requestedUrls: string[] = [];
    const index = {
      formatVersion: SET_INDEX_VERSION,
      selected: 'alpha',
      sets: [
        {
          stem: 'alpha',
          name: 'Alpha Set',
          code: 'ALP',
          what: 'test',
          cardCount: EXAMPLE_CARDS.length,
          reduced: false,
          origin: 'custom',
          setUrl: 'sets/alpha/set.json',
          analysisUrl: 'sets/alpha/analysis.json',
        },
        {
          stem: 'beta',
          name: 'Beta Set',
          code: 'BET',
          what: 'test',
          cardCount: EXAMPLE_CARDS.length,
          reduced: false,
          origin: 'official',
          setUrl: 'sets/beta/set.json',
        },
      ],
    };

    const setDoc = (code: string, name: string) => ({
      name,
      code,
      cards: EXAMPLE_CARDS,
    });

    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: string | URL) => {
        const url = String(input);
        requestedUrls.push(url);
        if (url === 'sets/index.json') return jsonResponse(index);
        if (url === 'sets/alpha/set.json') return jsonResponse(setDoc('ALP', 'Alpha Set'));
        if (url === 'sets/beta/set.json') return jsonResponse(setDoc('BET', 'Beta Set'));
        return new Response('not found', { status: 404 });
      }),
    );

    browserGlobals().location.hash = '#/analysis/explorer?source=alpha';
    render(h(LabApp, { setIndexUrl: 'sets/index.json', cards: EXAMPLE_CARDS }));

    await waitFor(() => {
      expect(requestedUrls).toContain('sets/alpha/analysis.json');
      expect(screen.getByLabelText('Client-side set analysis')).toBeTruthy();
    });
    expect(screen.getByText('ALP · Alpha Set')).toBeTruthy();

    // Switch to beta (no analysisUrl on row -> should NOT fetch alpha's analysisUrl again, renders beta fallback)
    const beforeCount = requestedUrls.filter((u) => u === 'sets/alpha/analysis.json').length;
    browserGlobals().location.hash = '#/analysis/explorer?source=beta';
    fireEvent(browserGlobals().window, new Event('hashchange'));

    await waitFor(() => {
      expect(screen.getByText('BET · Beta Set')).toBeTruthy();
    });
    expect(requestedUrls.filter((u) => u === 'sets/alpha/analysis.json').length).toBe(beforeCount);
  });
});
