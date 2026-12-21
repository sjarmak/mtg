/**
 * @vitest-environment jsdom
 */
import { createElement as h } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { basicLand, parseCard, type Card } from '@mtg/dsl';
import {
  botSeat,
  choose,
  createSession,
  humanSeat,
  type DeckList,
  type GameSetup,
  type Seat,
} from '@mtg/kernel';
import { FIXTURE_DECK_RW, FIXTURE_DECK_UB, greedyBot } from '@mtg/sim';
import { shareOrDownloadFile } from '../../src/export-file';
import {
  SAVED_GAME_SCHEMA_VERSION,
  SAVED_GAME_STORAGE_PREFIX,
  deleteSavedGameRecord,
  exportSavedGameReplayJson,
  inferSetCodeFromSetup,
  listSavedGameRecords,
  readSavedGameRecord,
  reconstructSavedGameEventLog,
  saveLocalGameRecord,
  savedGameId,
  summarizeSavedGame,
  type SavedGameRecord,
} from '../../src/replay/saved-games';
import { ReplayViewer } from '../../src/routes/replay/ReplayViewer';
import { LiveGame } from '../../src/routes/play/LiveGame';
import { PlayView } from '../../src/routes/play/PlayView';
import { resultPanel } from '../../src/routes/play/rail';
import { uiStyleSheet } from '../../src/styles/index';

function buildPlayedRecord(options: {
  readonly seed: string;
  readonly setCode: string | null;
  readonly format: SavedGameRecord['format'];
  readonly timestamp: string;
  readonly finish: boolean;
  readonly maxTurns?: number;
}): SavedGameRecord {
  const setup: GameSetup = {
    seed: options.seed,
    decks: [FIXTURE_DECK_RW, FIXTURE_DECK_UB],
    startingPlayer: 0,
    maximumTurns: options.maxTurns ?? 3,
  };
  const seats: readonly [Seat, Seat] = [humanSeat('You'), botSeat(greedyBot('Opponent'))];
  let session = createSession(setup, seats);
  const limit = options.finish ? 2000 : 3;
  for (let i = 0; i < limit && session.result === null; i += 1) {
    session = choose(session, 0);
  }
  const id = savedGameId(options.setCode, options.format, options.seed);
  return {
    schemaVersion: SAVED_GAME_SCHEMA_VERSION,
    id,
    setup,
    seed: options.seed,
    choices: [...session.choices],
    setCode: options.setCode,
    format: options.format,
    timestamp: options.timestamp,
    result: session.result,
    viewer: 0,
    names: ['You', 'Opponent'],
    botPolicy: 'greedy',
    turns: session.state.turn.number,
    decisions: session.decisions,
    status: session.result === null ? 'saved' : 'finished',
  };
}

interface BrowserGlobals {
  readonly localStorage: {
    clear(): void;
    setItem(key: string, value: string): void;
  };
}

function makeCreature(
  id: string,
  name: string,
  colors: readonly ('W' | 'U' | 'B' | 'R' | 'G')[],
  setCode: string,
  collectorNumber: number,
  legendary = false,
): Card {
  return parseCard({
    id,
    name,
    kind: 'creature',
    rarity: legendary ? 'rare' : 'common',
    set: { code: setCode, collectorNumber },
    colors: [...colors],
    manaCost: Object.fromEntries(colors.map((color) => [color, 1])),
    supertypes: legendary ? ['legendary'] : [],
    subtypes: ['Soldier'],
    keywords: [],
    effects: [],
    abilities: [],
    costReduction: null,
    power: 2,
    toughness: 2,
  });
}

function buildCommanderDeck(
  prefix: string,
  deckName: string,
  commanderName: string,
  colors: readonly ('W' | 'G' | 'B' | 'R')[],
): DeckList {
  const commander = makeCreature(`${prefix}-cmd`, commanderName, colors, 'SCD', 1, true);
  const nonLand = makeCreature(`${prefix}-spell-1`, `${deckName} Vanguard`, [colors[0] ?? 'W'], 'SCD', 2);
  const basic = basicLand(colors[0] === 'G' ? 'Forest' : colors[0] === 'B' ? 'Swamp' : 'Plains', 'SCD', 3);
  return {
    name: deckName,
    commander,
    cards: [nonLand, ...Array.from({ length: 98 }, () => basic)],
  };
}

function browserGlobals(): BrowserGlobals {
  return globalThis as unknown as BrowserGlobals;
}

beforeEach(() => {
  browserGlobals().localStorage.clear();
});

afterEach(() => {
  cleanup();
  browserGlobals().localStorage.clear();
  vi.restoreAllMocks();
});

describe('saved-game local persistence and deterministic replay reconstruction', () => {
  it('persists compact records, filters by setCode and format, and sorts newest first', () => {
    const older = buildPlayedRecord({
      seed: 'saved-replay-1',
      setCode: 'M11',
      format: 'draft',
      timestamp: '2026-12-19T10:00:00.000Z',
      finish: false,
    });
    const newer = buildPlayedRecord({
      seed: 'saved-replay-2',
      setCode: 'RTR',
      format: 'sealed',
      timestamp: '2026-12-19T12:00:00.000Z',
      finish: true,
    });

    expect(saveLocalGameRecord(older)).toBe(true);
    expect(saveLocalGameRecord(newer)).toBe(true);

    const all = listSavedGameRecords();
    expect(all.map((record) => record.id)).toEqual([newer.id, older.id]);

    expect(listSavedGameRecords({ setCode: 'M11' }).map((record) => record.id)).toEqual([older.id]);
    expect(listSavedGameRecords({ format: 'sealed' }).map((record) => record.id)).toEqual([newer.id]);
    expect(listSavedGameRecords({ setCode: 'M11', format: 'sealed' })).toEqual([]);

    expect(readSavedGameRecord(older.id)?.choices).toEqual(older.choices);
    deleteSavedGameRecord(older.id);
    expect(readSavedGameRecord(older.id)).toBeNull();
  });

  it('reconstructs deterministic event-log frames on demand for finished and in-progress games', () => {
    const finished = buildPlayedRecord({
      seed: 'reconstruct-finished',
      setCode: 'RTR',
      format: 'constructed',
      timestamp: '2026-12-19T12:00:00.000Z',
      finish: true,
    });
    const inProgress = buildPlayedRecord({
      seed: 'reconstruct-saved',
      setCode: 'M11',
      format: 'draft',
      timestamp: '2026-12-19T12:05:00.000Z',
      finish: false,
    });

    const finishedOnce = reconstructSavedGameEventLog(finished);
    const finishedTwice = reconstructSavedGameEventLog(finished);
    expect(finishedOnce.games).toHaveLength(1);
    expect(finishedOnce.games[0]?.steps.length).toBe(finished.choices.length + 1);
    expect(JSON.stringify(finishedOnce.games[0]?.steps)).toBe(JSON.stringify(finishedTwice.games[0]?.steps));

    const savedLog = reconstructSavedGameEventLog(inProgress);
    expect(savedLog.games).toHaveLength(1);
    expect(savedLog.games[0]?.steps.length).toBe(inProgress.choices.length + 1);

    const exported = JSON.parse(exportSavedGameReplayJson(finished)) as {
      schema: string;
      record: { seed: string; setCode: string; format: string; choices: unknown[] };
      eventLog: { steps: unknown[] };
    };
    expect(exported.schema).toBe('mtg-ui/saved-replay-export/1');
    expect(exported.record.seed).toBe('reconstruct-finished');
    expect(exported.record.setCode).toBe('RTR');
    expect(exported.record.format).toBe('constructed');
    expect(exported.eventLog.steps.length).toBe(finished.choices.length + 1);
  });

  it('renders saved-game picker with set/format filters and Export Replay in ReplayViewer', () => {
    const m11 = buildPlayedRecord({
      seed: 'viewer-m11',
      setCode: 'M11',
      format: 'draft',
      timestamp: '2026-12-19T11:00:00.000Z',
      finish: false,
    });
    const rtr = buildPlayedRecord({
      seed: 'viewer-rtr',
      setCode: 'RTR',
      format: 'constructed',
      timestamp: '2026-12-19T12:00:00.000Z',
      finish: true,
    });
    const onSelectSaved = vi.fn();
    const onExportReplay = vi.fn();
    const log = reconstructSavedGameEventLog(rtr);

    render(
      h(ReplayViewer, {
        state: { status: 'ready', log },
        route: { mode: 'analysis', sub: 'replay', params: { saved: rtr.id } },
        onSetParams: vi.fn(),
        savedGames: [summarizeSavedGame(rtr), summarizeSavedGame(m11)],
        selectedSavedId: rtr.id,
        hasStagedLog: false,
        onSelectSaved,
        onExportReplay,
      }),
    );

    const setSelect = screen.getByLabelText('Filter saved games by set');
    const formatSelect = screen.getByLabelText('Filter saved games by format');
    const savedSelect = screen.getByLabelText('Saved games');

    expect(within(savedSelect).getAllByRole('option')).toHaveLength(3);
    fireEvent.change(setSelect, { target: { value: 'M11' } });
    expect(within(savedSelect).getAllByRole('option')).toHaveLength(2);
    fireEvent.change(formatSelect, { target: { value: 'draft' } });
    expect(within(savedSelect).getAllByRole('option')).toHaveLength(2);

    fireEvent.change(savedSelect, { target: { value: m11.id } });
    expect(onSelectSaved).toHaveBeenCalledWith(m11.id);

    fireEvent.click(screen.getByRole('button', { name: 'Export Replay' }));
    expect(onExportReplay).toHaveBeenCalledTimes(1);
  });

  it('persists finished LiveGame records locally and triggers Watch Replay', () => {
    const finished = buildPlayedRecord({
      seed: 'live-finished-1',
      setCode: 'RTR',
      format: 'constructed',
      timestamp: '2026-12-19T12:00:00.000Z',
      finish: true,
    });
    const onWatchReplay = vi.fn();
    const seats: readonly [Seat, Seat] = [humanSeat('You'), botSeat(greedyBot('Opponent'))];

    render(
      h(LiveGame, {
        config: {
          setup: finished.setup,
          seats,
          viewer: 0,
          names: ['You', 'Opponent'],
          choices: finished.choices,
          botPolicy: 'greedy',
        },
        report: null,
        setCode: 'RTR',
        format: 'constructed',
        onWatchReplay,
      }),
    );

    const stored = listSavedGameRecords({ setCode: 'RTR', format: 'constructed' });
    expect(stored).toHaveLength(1);
    expect(stored[0]?.status).toBe('finished');
    expect(stored[0]?.choices.length).toBe(finished.choices.length);

    const watchButton = screen.getByRole('button', { name: 'Watch Replay' });
    fireEvent.click(watchButton);
    expect(onWatchReplay).toHaveBeenCalledWith(finished.id);
  });

  it('supports Web Share API (iOS Share Sheet) and falls back to file download', async () => {
    const share = vi.fn(async () => undefined);
    const canShare = vi.fn(() => true);
    vi.stubGlobal('navigator', { share, canShare });
    const outcome = await shareOrDownloadFile({
      filename: 'rtr-replay.json',
      content: '{"ok":true}',
      mimeType: 'application/json',
      title: 'Replay',
    });
    expect(outcome).toBe('shared');
    expect(share).toHaveBeenCalledTimes(1);

    vi.stubGlobal('navigator', {});
    const downloadOutcome = await shareOrDownloadFile({
      filename: 'rtr-replay.json',
      content: '{"ok":true}',
      mimeType: 'application/json',
    });
    expect(downloadOutcome).toBe('downloaded');
  });

  it('round-trips artById cleanly and stays backward-compatible with legacy v1 records lacking artById', () => {
    const withArt: SavedGameRecord = {
      ...buildPlayedRecord({
        seed: 'art-roundtrip-1',
        setCode: 'SCD',
        format: 'commander',
        timestamp: '2026-12-20T10:00:00.000Z',
        finish: false,
      }),
      artById: {
        'scd-emmara': 'https://cards.scryfall.io/art_crop/front/1/2/emmara.jpg',
        'scd-kardur': 'https://cards.scryfall.io/art_crop/front/3/4/kardur.jpg',
      },
    };
    expect(saveLocalGameRecord(withArt)).toBe(true);
    const loadedWithArt = readSavedGameRecord(withArt.id);
    expect(loadedWithArt?.artById).toEqual(withArt.artById);

    const legacy = buildPlayedRecord({
      seed: 'legacy-v1-no-art',
      setCode: 'SCD',
      format: 'commander',
      timestamp: '2026-12-20T09:00:00.000Z',
      finish: false,
    });
    const rawLegacy = JSON.stringify(legacy);
    expect('artById' in JSON.parse(rawLegacy)).toBe(false);
    browserGlobals().localStorage.setItem(`${SAVED_GAME_STORAGE_PREFIX}${legacy.id}`, rawLegacy);

    const loadedLegacy = readSavedGameRecord(legacy.id);
    expect(loadedLegacy).not.toBeNull();
    expect(loadedLegacy?.id).toBe(legacy.id);
    expect(loadedLegacy?.artById).toBeUndefined();
  });

  it('populates artById for commander and non-land cards when LiveGame saves a record', () => {
    const tokenTriumph = buildCommanderDeck('tt', 'Token Triumph', 'Emmara, Soul of the Accord', ['G', 'W']);
    const chaosIncarnate = buildCommanderDeck('ci', 'Chaos Incarnate', 'Kardur, Doomscourge', ['B', 'R']);
    const setup: GameSetup = {
      seed: 'live-cmd-art-1',
      decks: [tokenTriumph, chaosIncarnate],
      startingPlayer: 0,
      maximumTurns: 1,
    };
    const seats: readonly [Seat, Seat] = [humanSeat('You'), botSeat(greedyBot('Chaos Incarnate'))];
    let session = createSession(setup, seats);
    for (let i = 0; i < 2000 && session.result === null; i += 1) {
      session = choose(session, 0);
    }
    const onWatchReplay = vi.fn();

    render(
      h(LiveGame, {
        config: {
          setup,
          seats,
          viewer: 0,
          names: ['You', 'Chaos Incarnate'],
          choices: [...session.choices],
          botPolicy: 'greedy',
        },
        report: null,
        setCode: 'SCD',
        format: 'commander',
        artFor: (card) => ({ src: `https://art.example/${card.id}.jpg`, alt: card.name }),
        onWatchReplay,
      }),
    );

    const stored = listSavedGameRecords({ setCode: 'SCD', format: 'commander' });
    expect(stored).toHaveLength(1);
    const saved = stored[0]!;
    expect(saved.artById).toEqual({
      'tt-cmd': 'https://art.example/tt-cmd.jpg',
      'tt-spell-1': 'https://art.example/tt-spell-1.jpg',
      'scd-forest': 'https://art.example/scd-forest.jpg',
      'ci-cmd': 'https://art.example/ci-cmd.jpg',
      'ci-spell-1': 'https://art.example/ci-spell-1.jpg',
      'scd-swamp': 'https://art.example/scd-swamp.jpg',
    });

    fireEvent.click(screen.getByRole('button', { name: 'Watch Replay' }));
    expect(onWatchReplay).toHaveBeenCalledWith(saved.id);
    expect(readSavedGameRecord(saved.id)?.artById).toEqual(saved.artById);
  });

  it('displays In progress · turn N instead of Draw on turn N for unfinished saved replays', () => {
    const inProgress = buildPlayedRecord({
      seed: 'in-progress-badge-check',
      setCode: 'GP MIA',
      format: 'constructed',
      timestamp: '2026-12-20T12:00:00.000Z',
      finish: false,
      maxTurns: 10,
    });
    expect(inProgress.status).toBe('saved');
    expect(inProgress.result).toBeNull();

    const log = reconstructSavedGameEventLog(inProgress);
    const view = render(
      h(ReplayViewer, {
        state: { status: 'ready', log },
        route: { mode: 'analysis', sub: 'replay', params: { saved: inProgress.id } },
        onSetParams: vi.fn(),
        savedGames: [summarizeSavedGame(inProgress)],
        selectedSavedId: inProgress.id,
        hasStagedLog: false,
        onSelectSaved: vi.fn(),
      }),
    );

    const expectedTurn = String(log.games[0]?.result.endedOnTurn ?? inProgress.turns);
    expect(screen.getAllByText(new RegExp(`In progress · turn ${expectedTurn}`, 'i')).length).toBeGreaterThan(
      0,
    );
    expect(screen.queryByText(/Draw on turn/i)).toBeNull();
    expect(screen.queryByText(/the turn limit was reached/i)).toBeNull();
    view.unmount();

    // Even when ReplayViewer receives the reconstructed EventLog directly without savedGames prop
    render(
      h(ReplayViewer, {
        state: { status: 'ready', log },
        route: { mode: 'analysis', sub: 'replay', params: {} },
        onSetParams: vi.fn(),
      }),
    );
    expect(screen.getAllByText(new RegExp(`In progress · turn ${expectedTurn}`, 'i')).length).toBeGreaterThan(
      0,
    );
    expect(screen.queryByText(/Draw on turn/i)).toBeNull();
  });

  it('infers the dominant non-basic set code instead of letting one reprint override the whole deck', () => {
    const c16Card = makeCreature('reprint-c16', 'test-reprint-card', ['B'], 'C16', 1);
    const rtrCardA = makeCreature('rtr-a', 'test-rtr-a', ['B'], 'RTR', 1);
    const rtrCardB = makeCreature('rtr-b', 'test-rtr-b', ['G'], 'RTR', 2);
    const rtrCardC = makeCreature('rtr-c', 'test-rtr-c', ['R'], 'RTR', 3);
    const setup: GameSetup = {
      seed: 'dominant-set-code-test',
      decks: [
        { name: 'Jund', cards: [c16Card, rtrCardA, rtrCardB] },
        { name: 'Reanimator', cards: [rtrCardC] },
      ],
      startingPlayer: 0,
      maximumTurns: 10,
    };
    expect(inferSetCodeFromSetup(setup)).toBe('RTR');
  });

  it('falls back to in-memory saved replay cache when localStorage quota throws, and does not write 0-choice records on mount', () => {
    const finished = buildPlayedRecord({
      seed: 'quota-fallback-1',
      setCode: 'RTR',
      format: 'constructed',
      timestamp: '2026-12-20T13:00:00.000Z',
      finish: true,
    });
    const proto = Object.getPrototypeOf(localStorage) as { setItem(k: string, v: string): void };
    const spy = vi.spyOn(proto, 'setItem').mockImplementation(() => {
      throw new Error('QuotaExceededError');
    });
    try {
      expect(saveLocalGameRecord(finished)).toBe(false);
      expect(readSavedGameRecord(finished.id)?.seed).toBe('quota-fallback-1');
      expect(listSavedGameRecords().some((r) => r.id === finished.id)).toBe(true);
      deleteSavedGameRecord(finished.id);
      expect(readSavedGameRecord(finished.id)).toBeNull();
    } finally {
      spy.mockRestore();
    }

    // 0-choice LiveGame with a checkpoint must not persist an empty SavedGameRecord on initial draw
    const setup: GameSetup = {
      seed: 'zero-choice-live-test',
      decks: [FIXTURE_DECK_RW, FIXTURE_DECK_UB],
      startingPlayer: 0,
      maximumTurns: 3,
    };
    const seats: readonly [Seat, Seat] = [humanSeat('You'), botSeat(greedyBot('Opponent'))];
    render(
      h(LiveGame, {
        config: { setup, seats, viewer: 0, names: ['You', 'Opponent'], botPolicy: 'greedy' },
        report: null,
        setCode: 'RTR',
        format: 'constructed',
        checkpoint: { key: 'ck:zero-choice', saved: null },
      }),
    );
    expect(listSavedGameRecords({ setCode: 'RTR', format: 'constructed' })).toEqual([]);
  });

  it('marks resultPanel with data-result and mtg-prompt__actions so mobile/iPad CSS never hides Watch Replay', () => {
    const setup: GameSetup = {
      seed: 'result-panel-css-test',
      decks: [FIXTURE_DECK_RW, FIXTURE_DECK_UB],
      startingPlayer: 0,
      maximumTurns: 1,
    };
    const seats: readonly [Seat, Seat] = [humanSeat('You'), botSeat(greedyBot('Opponent'))];
    let session = createSession(setup, seats);
    for (let i = 0; i < 2000 && session.result === null; i += 1) {
      session = choose(session, 0);
    }
    const onWatchReplay = vi.fn();
    const onNewGame = vi.fn();

    const view = render(h('div', null, resultPanel(session, ['You', 'Opponent'], onNewGame, onWatchReplay)));
    const root = view.container as unknown as {
      querySelector(s: string): {
        getAttribute(n: string): string | null;
        querySelector(s: string): unknown;
      } | null;
    };
    const section = root.querySelector('section.mtg-prompt');
    expect(section?.getAttribute('data-result')).toBe('true');
    const actions = section?.querySelector('.mtg-prompt__actions');
    expect(actions).not.toBeNull();
    fireEvent.click(
      within(actions as Parameters<typeof within>[0]).getByRole('button', { name: 'Watch Replay' }),
    );
    expect(onWatchReplay).toHaveBeenCalledTimes(1);
    view.unmount();

    const css = uiStyleSheet();
    expect(css).toContain(':not(.mtg-prompt__actions)');
    expect(css).toContain(':not([data-result])');

    // PlayView opens resultPanel automatically when collapsed on coarse viewports
    render(
      h(PlayView, {
        session,
        viewer: 0,
        names: ['You', 'Opponent'],
        onChoose: () => undefined,
        onNewGame,
        onWatchReplay,
      }),
    );
    expect(screen.getByRole('button', { name: 'Watch Replay' })).toBeTruthy();
  });
});
