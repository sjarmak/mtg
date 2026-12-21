// @vitest-environment jsdom
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { createElement as h } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { BASIC_LANDS, EXAMPLE_CARDS } from '@mtg/dsl';
import { botSeat, choose, createSession, humanSeat, type GameSetup, type Seat } from '@mtg/kernel';
import { greedyBot } from '@mtg/sim';
import { hashSource } from '../../src/app/router';
import { LabApp } from '../../src/dev/LabApp';
import { type CompiledHistoricalDecks } from '../../src/lab/historical-decks';
import { PlayLibrary, PLAY_LIBRARY_CLASSIC_SHELF } from '../../src/routes/play/PlayLibrary';
import {
  beginEraTourMatch,
  ERA_TOUR_DEFAULT_ID,
  ERA_TOUR_HONEST_LABEL,
  ERA_TOUR_STORAGE_KEY,
  ERA_TOURS,
  eraTourCheckpointKey,
  eraTourForClassicGroup,
  getEraTourPath,
  isEraTourPlayable,
  MODERN_CLASSICS_TOUR,
  readEraTourState,
  recordEraTourMatchResult,
  requiredDeckIdsForTour,
  resetEraTour,
  RETURN_TO_RAVNICA_TOUR,
  startEraTour,
} from '../../src/routes/play/era-tour';
import { LEARN_TO_PLAY_SHELF_LABEL } from '../../src/routes/play/learn-to-play';
import { LiveGame } from '../../src/routes/play/LiveGame';
import { openCheckpoint, saveCheckpoint } from '../../src/routes/play/local-checkpoint';
import type { PlayLibraryDeviceSnapshot } from '../../src/routes/play/play-library-model';

interface Wave1CohortJson {
  readonly cohorts: readonly {
    readonly id: string;
    readonly decks: readonly {
      readonly id: string;
      readonly nativeStatus?: { readonly completeFull?: boolean };
    }[];
  }[];
}

function clearHash(): void {
  const source = hashSource();
  if (source !== null) source.location.hash = '#/play';
}

function makeMiamiHistoricalBundle(): CompiledHistoricalDecks {
  const plains = { ...BASIC_LANDS[0]!, id: 'mia-1-plains' };
  const island = { ...BASIC_LANDS[1]!, id: 'mia-2-island' };
  const swamp = { ...BASIC_LANDS[2]!, id: 'mia-3-swamp' };
  const mountain = { ...BASIC_LANDS[3]!, id: 'mia-4-mountain' };
  const forest = { ...BASIC_LANDS[4]!, id: 'mia-5-forest' };
  const sixty = (id: string) => Array<string>(60).fill(id);
  const fifteen = (id: string) => Array<string>(15).fill(id);

  const deckDefs = [
    {
      id: 'gp-miami-2013-230045',
      player: 'Reid Duke',
      archetype: 'Jund Midrange',
      placement: '1',
      colors: ['B', 'R', 'G'] as const,
      card: forest,
      side: swamp,
    },
    {
      id: 'gp-miami-2013-230039',
      player: 'Josh McClain',
      archetype: 'Reanimator',
      placement: '2',
      colors: ['W', 'B', 'G'] as const,
      card: swamp,
      side: plains,
    },
    {
      id: 'gp-miami-2013-230040',
      player: 'Brad Nelson',
      archetype: 'Junk (BWG)',
      placement: '3-4',
      colors: ['W', 'B', 'G'] as const,
      card: plains,
      side: swamp,
    },
    {
      id: 'gp-miami-2013-230041',
      player: 'Valentin Mackl',
      archetype: 'Bant Hexproof',
      placement: '3-4',
      colors: ['W', 'U', 'G'] as const,
      card: island,
      side: forest,
    },
    {
      id: 'gp-miami-2013-230042',
      player: 'Samuel Tharmaratnam',
      archetype: 'UWr Midrange',
      placement: '5-8',
      colors: ['W', 'U', 'R'] as const,
      card: island,
      side: mountain,
    },
    {
      id: 'gp-miami-2013-230043',
      player: 'Peter Ingram',
      archetype: 'Naya Aggro',
      placement: '5-8',
      colors: ['R', 'G', 'W'] as const,
      card: plains,
      side: mountain,
    },
    {
      id: 'gp-miami-2013-230044',
      player: 'Christoffer Larsen',
      archetype: 'Gruul Aggro',
      placement: '5-8',
      colors: ['R', 'G'] as const,
      card: mountain,
      side: forest,
    },
    {
      id: 'gp-miami-2013-230038',
      player: 'Matthew Costa',
      archetype: 'UWr Midrange',
      placement: '5-8',
      colors: ['W', 'U', 'R'] as const,
      card: island,
      side: plains,
    },
  ];

  return {
    version: 1,
    contentCode: `historical-decks-${'e'.repeat(64)}`,
    cards: [plains, island, swamp, mountain, forest],
    cohorts: [
      {
        id: 'gp-miami-2013',
        format: 'standard',
        name: 'Grand Prix Miami 2013 Top 8',
        eraLabel: 'ISD–RTR / M13 Standard (2013)',
        sets: ['ISD', 'DKA', 'AVR', 'M13', 'RTR', 'GTC', 'DGM'],
        banlistNotes: 'June 2013 ISD–RTR Standard.',
        sourceUrl: 'https://www.mtgtop8.com/event?e=5241&f=ST',
        eventDate: '2013-06-30',
        totalDecks: deckDefs.length,
        completeMainDecks: deckDefs.length,
        completeFullDecks: deckDefs.length,
        topMissingCards: [],
        decks: deckDefs.map((d) => ({
          id: d.id,
          name: `GP Miami 2013 #${d.placement} — ${d.player} (${d.archetype})`,
          archetype: d.archetype,
          player: d.player,
          placement: d.placement,
          eventId: 'gp-miami-2013',
          eventDate: '2013-06-30',
          sourceUrl: 'https://www.mtgtop8.com/event?e=5241&f=ST',
          colors: [...d.colors],
          mainboard: [{ name: d.card.name, count: 60 }],
          sideboard: [{ name: d.side.name, count: 15 }],
          compiledMain: 60,
          totalMain: 60,
          compiledSideboard: 15,
          totalSideboard: 15,
          completeMain: true,
          completeFull: true,
          missingCards: [],
          cardIds: sixty(d.card.id),
          sideboardCardIds: fifteen(d.side.id),
        })),
      },
    ],
  };
}

function makeSnapshot(bundle: CompiledHistoricalDecks): PlayLibraryDeviceSnapshot {
  return {
    stagedSets: [],
    printedFormats: [],
    compiledMomir: null,
    compiledBattleBox: null,
    compiledHistoricalDecks: bundle,
    commanderTable: null,
    hasLegacyCube: false,
    nativeOnly: true,
    lanAvailable: false,
    qualifiedConstructedFormats: new Set<string>(),
    savedGames: [],
  };
}

describe('Era Tour cohort verification and state lifecycle', () => {
  beforeEach(() => {
    localStorage.clear();
    clearHash();
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it('uses only verified playable gp-miami-2013 deck IDs from the staged cohort', () => {
    const wave1 = JSON.parse(
      readFileSync(
        join(process.cwd(), 'packages/data/data/play-library/historical-standard-wave1-v1.json'),
        'utf8',
      ),
    ) as Wave1CohortJson;
    const miami = wave1.cohorts.find((cohort) => cohort.id === 'gp-miami-2013');
    expect(miami).toBeDefined();

    const playableIds = new Set(
      miami!.decks.filter((deck) => deck.nativeStatus?.completeFull === true).map((deck) => deck.id),
    );
    const requiredIds = requiredDeckIdsForTour(RETURN_TO_RAVNICA_TOUR);
    expect(requiredIds.length).toBeGreaterThanOrEqual(6);
    for (const deckId of requiredIds) {
      expect(playableIds.has(deckId), `Missing playable deck ${deckId}`).toBe(true);
    }

    expect(isEraTourPlayable(RETURN_TO_RAVNICA_TOUR, makeMiamiHistoricalBundle())).toBe(true);

    for (const playerDeckId of RETURN_TO_RAVNICA_TOUR.featuredPlayerDeckIds) {
      const path = getEraTourPath(ERA_TOUR_DEFAULT_ID, playerDeckId);
      expect(path).not.toBeNull();
      expect(path!.semifinalOpponentDeckIds).toHaveLength(2);
      expect(path!.semifinalOpponentDeckIds[0]).not.toBe(path!.semifinalOpponentDeckIds[1]);
      expect(path!.openerDeckId).not.toBe(playerDeckId);
      expect(path!.finalsDeckId).not.toBe(playerDeckId);
    }
  });

  it('progresses through Match 1, Semifinals 2-opponent checkpoint, Finals, and completion with storage persistence', () => {
    expect(readEraTourState(ERA_TOUR_DEFAULT_ID)).toBeNull();

    const started = startEraTour(ERA_TOUR_DEFAULT_ID, 'gp-miami-2013-230045');
    expect(started.roundIndex).toBe(0);
    expect(started.completed).toBe(false);
    expect(started.activeMatch).toBeNull();
    expect(started.completedMatchIds).toEqual([]);
    expect(started.results).toEqual([]);
    expect(localStorage.getItem(ERA_TOUR_STORAGE_KEY)).toContain('gp-miami-2013-230045');

    // Match 1: Quarterfinals opener
    const m1 = beginEraTourMatch(ERA_TOUR_DEFAULT_ID, 'gp-miami-2013-230044', 'seed-m1');
    expect(m1.match.roundIndex).toBe(0);
    expect(m1.match.opponentDeckId).toBe('gp-miami-2013-230044');
    expect(m1.match.seed).toBe('seed-m1');

    // Re-reading after reopen mid-match preserves exact activeMatch
    const reopenedMidM1 = readEraTourState(ERA_TOUR_DEFAULT_ID)!;
    expect(reopenedMidM1.activeMatch).toEqual(m1.match);
    expect(beginEraTourMatch(ERA_TOUR_DEFAULT_ID).match).toEqual(m1.match);

    // Finish Match 1 (win)
    const afterM1 = recordEraTourMatchResult(ERA_TOUR_DEFAULT_ID, m1.match.matchId, true)!;
    expect(afterM1.roundIndex).toBe(1);
    expect(afterM1.completed).toBe(false);
    expect(afterM1.activeMatch).toBeNull();
    expect(afterM1.completedMatchIds).toEqual([m1.match.matchId]);
    expect(afterM1.results).toHaveLength(1);
    expect(afterM1.results[0]!.won).toBe(true);

    // Close & reopen from localStorage between Match 1 and Match 2
    const reopenedAfterM1 = readEraTourState(ERA_TOUR_DEFAULT_ID)!;
    expect(reopenedAfterM1.roundIndex).toBe(1);
    expect(reopenedAfterM1.results).toHaveLength(1);

    // Invalid opponent for Semifinals is rejected
    expect(() => beginEraTourMatch(ERA_TOUR_DEFAULT_ID, 'gp-miami-2013-230044')).toThrow();

    // Match 2: choose one of the two Semifinals opponents
    const m2 = beginEraTourMatch(ERA_TOUR_DEFAULT_ID, 'gp-miami-2013-230041', 'seed-m2');
    expect(m2.match.roundIndex).toBe(1);
    expect(m2.match.opponentDeckId).toBe('gp-miami-2013-230041');
    const afterM2 = recordEraTourMatchResult(ERA_TOUR_DEFAULT_ID, m2.match.matchId, false)!;
    expect(afterM2.roundIndex).toBe(2);
    expect(afterM2.completed).toBe(false);
    expect(afterM2.results).toHaveLength(2);

    // Match 3: Finals boss
    const m3 = beginEraTourMatch(ERA_TOUR_DEFAULT_ID, 'gp-miami-2013-230039', 'seed-m3');
    expect(m3.match.roundIndex).toBe(2);
    const afterM3 = recordEraTourMatchResult(ERA_TOUR_DEFAULT_ID, m3.match.matchId, true)!;
    expect(afterM3.roundIndex).toBe(3);
    expect(afterM3.completed).toBe(true);
    expect(afterM3.activeMatch).toBeNull();
    expect(afterM3.completedMatchIds).toEqual([m1.match.matchId, m2.match.matchId, m3.match.matchId]);
    expect(afterM3.results.map((r) => r.won)).toEqual([true, false, true]);

    // Reset clears tour state and any checkpoints cleanly
    localStorage.setItem(eraTourCheckpointKey(ERA_TOUR_DEFAULT_ID, m1.match.matchId), '{"test":true}');
    resetEraTour(ERA_TOUR_DEFAULT_ID);
    expect(readEraTourState(ERA_TOUR_DEFAULT_ID)).toBeNull();
    expect(localStorage.getItem(eraTourCheckpointKey(ERA_TOUR_DEFAULT_ID, m1.match.matchId))).toBeNull();
  });

  it('is strictly idempotent: recording or resuming the same matchId multiple times never double-advances', () => {
    startEraTour(ERA_TOUR_DEFAULT_ID, 'gp-miami-2013-230039');
    const m1 = beginEraTourMatch(ERA_TOUR_DEFAULT_ID, 'gp-miami-2013-230042', 'seed-idem-1');

    const once = recordEraTourMatchResult(ERA_TOUR_DEFAULT_ID, m1.match.matchId, true)!;
    expect(once.roundIndex).toBe(1);
    expect(once.results).toHaveLength(1);

    // Repeat calls with the same matchId (even with flipped won flag) do not advance or append
    const twice = recordEraTourMatchResult(ERA_TOUR_DEFAULT_ID, m1.match.matchId, false)!;
    expect(twice.roundIndex).toBe(1);
    expect(twice.results).toHaveLength(1);
    expect(twice.results[0]!.won).toBe(true);
    expect(twice.completedMatchIds).toEqual([m1.match.matchId]);

    // Out-of-order / bogus matchId while no activeMatch is set does not advance
    const stale = recordEraTourMatchResult(ERA_TOUR_DEFAULT_ID, 'stale-unknown-match', true)!;
    expect(stale.roundIndex).toBe(1);
    expect(stale.results).toHaveLength(1);
  });
});

describe('Era Tour UI, checkpointing, and LabApp integration', () => {
  beforeEach(() => {
    localStorage.clear();
    clearHash();
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it('renders PlayLibrary tour entry, preserves normal classics & Learn to Play, and advances through 3-match UI', () => {
    const bundle = makeMiamiHistoricalBundle();
    const onLaunch = vi.fn();

    const view = render(
      h(PlayLibrary, {
        snapshot: makeSnapshot(bundle),
        onLaunch,
      }),
    );

    // Normal Learn to Play and Play a Classic remain untouched
    expect(screen.getByRole('region', { name: LEARN_TO_PLAY_SHELF_LABEL })).toBeTruthy();
    const classicShelf = screen.getByRole('region', { name: PLAY_LIBRARY_CLASSIC_SHELF });
    expect(classicShelf).toBeTruthy();

    // Era Tour banner sits cleanly in the 2013 Return to Ravnica group with honest label
    const eraGroup2013 = within(classicShelf).getByRole('region', {
      name: '2013 · Return to Ravnica / Gatecrash–Theros era',
    });
    expect(within(eraGroup2013).getByText(ERA_TOUR_HONEST_LABEL)).toBeTruthy();

    // Open Era Tour sheet and pick Reid Duke's Jund Midrange
    fireEvent.click(within(eraGroup2013).getByRole('button', { name: 'Tour this era' }));
    const dialog = screen.getByRole('dialog', { name: '2013 · Return to Ravnica Era Tour' });
    expect(within(dialog).getByText(ERA_TOUR_HONEST_LABEL)).toBeTruthy();

    fireEvent.click(within(dialog).getByRole('button', { name: 'Start 3-Match Tour' }));
    expect(readEraTourState(ERA_TOUR_DEFAULT_ID)?.playerDeckId).toBe('gp-miami-2013-230045');

    // Launch Match 1 (Quarterfinals vs Christoffer Larsen)
    fireEvent.click(within(dialog).getByRole('button', { name: 'Play Match 1' }));
    expect(onLaunch).toHaveBeenCalledTimes(1);
    const launch1 = onLaunch.mock.calls[0]![0];
    expect(launch1).toMatchObject({
      kind: 'historical-match',
      cohortId: 'gp-miami-2013',
      deckId: 'gp-miami-2013-230045',
      opponentDeckId: 'gp-miami-2013-230044',
      tourId: 'gp-miami-2013',
    });

    // Finish Match 1 and close/reopen PlayLibrary from storage
    recordEraTourMatchResult(ERA_TOUR_DEFAULT_ID, launch1.tourMatchId, true);
    view.unmount();

    render(
      h(PlayLibrary, {
        snapshot: makeSnapshot(bundle),
        initialTourId: ERA_TOUR_DEFAULT_ID,
        onLaunch,
      }),
    );

    // Checkpoint between Match 1 and Match 2 offers 2 Semifinals opponent choices
    const reopenedDialog = screen.getByRole('dialog', { name: '2013 · Return to Ravnica Era Tour' });
    expect(within(reopenedDialog).getByText(/Record 1–0/i)).toBeTruthy();
    expect(
      within(reopenedDialog).getByText('Checkpoint · Choose your Semifinals opponent (1 of 2)'),
    ).toBeTruthy();
    const vsBrad = within(reopenedDialog).getByRole('button', { name: 'Play Match 2 vs Brad Nelson' });
    const vsValentin = within(reopenedDialog).getByRole('button', {
      name: 'Play Match 2 vs Valentin Mackl',
    });
    expect(vsBrad).toBeTruthy();
    expect(vsValentin).toBeTruthy();

    fireEvent.click(vsValentin);
    const launch2 = onLaunch.mock.calls[1]![0];
    expect(launch2.opponentDeckId).toBe('gp-miami-2013-230041');
    recordEraTourMatchResult(ERA_TOUR_DEFAULT_ID, launch2.tourMatchId, true);

    // Reopen at Match 3 Finals
    cleanup();
    render(
      h(PlayLibrary, {
        snapshot: makeSnapshot(bundle),
        initialTourId: ERA_TOUR_DEFAULT_ID,
        onLaunch,
      }),
    );
    const finalsDialog = screen.getByRole('dialog', { name: '2013 · Return to Ravnica Era Tour' });
    expect(within(finalsDialog).getByText('Match 3 · Championship Finals')).toBeTruthy();
    fireEvent.click(within(finalsDialog).getByRole('button', { name: 'Play Finals' }));
    const launch3 = onLaunch.mock.calls[2]![0];
    expect(launch3.opponentDeckId).toBe('gp-miami-2013-230039');
    recordEraTourMatchResult(ERA_TOUR_DEFAULT_ID, launch3.tourMatchId, false);

    // Reopen at Tour Complete summary
    cleanup();
    render(
      h(PlayLibrary, {
        snapshot: makeSnapshot(bundle),
        initialTourId: ERA_TOUR_DEFAULT_ID,
        onLaunch,
      }),
    );
    const completeDialog = screen.getByRole('dialog', { name: '2013 · Return to Ravnica Era Tour' });
    expect(within(completeDialog).getByText(/Tour Complete · Final Record 2–1/i)).toBeTruthy();
  });

  it('wires LabApp tour params, LocalCheckpoint resume, LiveGame onGameFinished, and idempotent reload', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => ({
        ok: false,
        status: 404,
        headers: { get: () => 'text/html' },
      })),
    );
    const bundle = makeMiamiHistoricalBundle();
    startEraTour(ERA_TOUR_DEFAULT_ID, 'gp-miami-2013-230045');
    const { match } = beginEraTourMatch(ERA_TOUR_DEFAULT_ID, 'gp-miami-2013-230044', 'tour-checkpoint-seed');

    const cohort = bundle.cohorts[0]!;
    const cardById = new Map(bundle.cards.map((card) => [card.id, card]));
    const deckA = {
      name: 'Reid Duke — Jund Midrange (#1)',
      cards: cohort.decks[0]!.cardIds.map((id) => cardById.get(id)!),
    };
    const deckB = {
      name: 'Christoffer Larsen — Gruul Aggro (#5-8)',
      cards: cohort.decks[6]!.cardIds.map((id) => cardById.get(id)!),
    };
    const setup: GameSetup = {
      seed: match.seed,
      decks: [deckA, deckB],
      startingPlayer: 0,
      maximumTurns: 30,
    };

    // Save an in-progress mid-game LocalCheckpoint under era-tour/${tourId}/${matchId}
    const midSeats: readonly [Seat, Seat] = [humanSeat(deckA.name), botSeat(greedyBot(deckB.name))];
    let midSession = createSession(setup, midSeats);
    for (let i = 0; i < 2 && midSession.result === null; i += 1) {
      midSession = choose(midSession, 0);
    }
    expect(midSession.result).toBeNull();
    const { seats: _midSeats, ...midPos } = midSession;
    const ckKey = eraTourCheckpointKey(ERA_TOUR_DEFAULT_ID, match.matchId);
    expect(
      saveCheckpoint(ckKey, {
        session: midPos,
        viewer: 0,
        rolled: true,
        strong: false,
        autoPass: {
          enabled: false,
          passUnstopped: false,
          stops: { yourTurn: new Set(), theirTurn: new Set() },
        },
        watchBeats: new Set(),
      }),
    ).toBe(true);
    expect(openCheckpoint(ckKey, match.seed, undefined)).toHaveProperty('saved');

    // Navigate directly to the tour match hash and confirm LabApp restores the checkpoint
    const src = hashSource();
    if (src !== null) {
      src.location.hash = `#/play/constructed?source=historical%3Agp-miami-2013&deck=gp-miami-2013-230045&against=gp-miami-2013-230044&seed=${encodeURIComponent(match.seed)}&tour=${ERA_TOUR_DEFAULT_ID}&tourMatch=${encodeURIComponent(match.matchId)}`;
    }

    const firstView = render(
      h(LabApp, {
        cards: EXAMPLE_CARDS,
        compiledHistoricalDecks: bundle,
      }),
    );

    expect(await screen.findByRole('button', { name: 'Continue Era Tour' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Back to Play Library' })).toBeTruthy();
    // Since rolled: true was restored from checkpoint, opening roll overlay is skipped
    expect(screen.queryByRole('button', { name: /Keep/i })).toBeTruthy();

    // Clicking "Continue Era Tour" returns to Play Library with the tour dialog open
    fireEvent.click(screen.getByRole('button', { name: 'Continue Era Tour' }));
    await waitFor(() => {
      expect(hashSource()?.location.hash).toContain('#/play/library?tour=gp-miami-2013');
    });
    expect(await screen.findByRole('dialog', { name: '2013 · Return to Ravnica Era Tour' })).toBeTruthy();
    firstView.unmount();

    // Verify LiveGame passes { winner, viewer } to onGameFinished and reload never double-advances
    const botSeats: readonly [Seat, Seat] = [botSeat(greedyBot(deckA.name)), botSeat(greedyBot(deckB.name))];
    const finished = createSession(setup, botSeats);
    expect(finished.result).not.toBeNull();
    const expectedWon = finished.result!.winner === 0;

    const onGameFinished = vi.fn((result?: { readonly winner: 0 | 1 | null; readonly viewer: 0 | 1 }) => {
      const won = result !== undefined && result.winner !== null && result.winner === result.viewer;
      recordEraTourMatchResult(ERA_TOUR_DEFAULT_ID, match.matchId, won);
    });

    const gameProps = {
      config: {
        setup,
        seats: botSeats,
        viewer: 0 as const,
        names: [deckA.name, deckB.name] as const,
      },
      report: null,
      checkpoint: { key: ckKey, saved: null },
      onGameFinished,
    };

    const g1 = render(h(LiveGame, gameProps));
    expect(onGameFinished).toHaveBeenCalledTimes(1);
    expect(onGameFinished).toHaveBeenCalledWith({ winner: finished.result!.winner, viewer: 0 });
    expect(readEraTourState(ERA_TOUR_DEFAULT_ID)?.roundIndex).toBe(1);
    expect(readEraTourState(ERA_TOUR_DEFAULT_ID)?.results[0]?.won).toBe(expectedWon);
    g1.unmount();

    // Re-mounting / reloading the finished LiveGame checkpoint never double-advances the tour
    const reopenedFinished = openCheckpoint(ckKey, match.seed, undefined);
    expect('saved' in reopenedFinished && reopenedFinished.saved !== null).toBe(true);
    render(
      h(LiveGame, {
        ...gameProps,
        checkpoint: { key: ckKey, saved: 'saved' in reopenedFinished ? reopenedFinished.saved : null },
      }),
    );
    expect(readEraTourState(ERA_TOUR_DEFAULT_ID)?.roundIndex).toBe(1);
    expect(readEraTourState(ERA_TOUR_DEFAULT_ID)?.results).toHaveLength(1);
  });

  it('defines a second 3-match Modern Classics Era Tour backed 100% by GP Los Angeles 2016 complete decks', () => {
    expect(ERA_TOURS.map((tour) => tour.id)).toEqual(['gp-miami-2013', 'gp-la-2016-modern']);
    expect(eraTourForClassicGroup('2012–2016 · Modern Classics')?.id).toBe(MODERN_CLASSICS_TOUR.id);
    expect(MODERN_CLASSICS_TOUR.featuredPlayerDeckIds).toHaveLength(4);

    const requiredIds = requiredDeckIdsForTour(MODERN_CLASSICS_TOUR);
    expect(requiredIds).toHaveLength(8);
    const wave1Modern = JSON.parse(
      readFileSync(
        join(__dirname, '..', '..', '..', 'data', 'data', 'play-library', 'historical-modern-wave1-v1.json'),
        'utf8',
      ),
    ) as Wave1CohortJson;
    const gpLa = wave1Modern.cohorts.find((c) => c.id === 'gp-la-2016-modern')!;
    const completeSet = new Set(
      gpLa.decks.filter((d) => d.nativeStatus?.completeFull === true).map((d) => d.id),
    );
    for (const deckId of requiredIds) {
      expect(completeSet.has(deckId)).toBe(true);
    }

    const forest = { ...BASIC_LANDS[4]!, id: 'gpla-forest' };
    const island = { ...BASIC_LANDS[1]!, id: 'gpla-island' };
    const sixty = (id: string) => Array<string>(60).fill(id);
    const fifteen = (id: string) => Array<string>(15).fill(id);
    const gpLaBundle: CompiledHistoricalDecks = {
      version: 1,
      contentCode: `historical-decks-${'f'.repeat(64)}`,
      cards: [forest, island],
      cohorts: [
        {
          id: 'gp-la-2016-modern',
          format: 'modern',
          name: 'Grand Prix Los Angeles 2016 Modern Top 8',
          eraLabel: '2012–2016 · Modern Classics',
          sets: ['ZEN', 'SOM', 'ISD', 'RTR', 'THS', 'KTK', 'BFZ', 'SOI'],
          banlistNotes: 'May 2016 Modern.',
          sourceUrl: 'https://www.mtgtop8.com/event?e=12516&f=MO',
          eventDate: '2016-05-22',
          totalDecks: 8,
          completeMainDecks: 8,
          completeFullDecks: 8,
          topMissingCards: [],
          decks: requiredIds.map((deckId, idx) => ({
            id: deckId,
            name: `GP LA 2016 #${idx + 1} — Player ${idx + 1}`,
            archetype: `Archetype ${idx + 1}`,
            player: `Player ${idx + 1}`,
            placement: idx === 0 ? '1' : idx === 1 ? '2' : '3-8',
            eventId: 'gp-la-2016-modern',
            eventDate: '2016-05-22',
            sourceUrl: `https://www.mtgtop8.com/event?e=12516&d=${deckId.split('-').pop()}&f=MO`,
            colors: idx % 2 === 0 ? (['U'] as const) : (['B', 'R', 'G'] as const),
            mainboard: [{ name: idx % 2 === 0 ? 'Island' : 'Forest', count: 60 }],
            sideboard: [{ name: 'Forest', count: 15 }],
            compiledMain: 60,
            totalMain: 60,
            compiledSideboard: 15,
            totalSideboard: 15,
            completeMain: true,
            completeFull: true,
            missingCards: [],
            cardIds: sixty(idx % 2 === 0 ? island.id : forest.id),
            sideboardCardIds: fifteen(forest.id),
          })),
        },
      ],
    };

    expect(isEraTourPlayable(MODERN_CLASSICS_TOUR, gpLaBundle)).toBe(true);
    const tourState = startEraTour(MODERN_CLASSICS_TOUR.id, 'gp-la-2016-271903');
    expect(tourState.tourId).toBe('gp-la-2016-modern');
    const match = beginEraTourMatch(MODERN_CLASSICS_TOUR.id, 'gp-la-2016-271917');
    expect(match.match.roundIndex).toBe(0);
    const doneState = recordEraTourMatchResult(MODERN_CLASSICS_TOUR.id, match.match.matchId, true);
    expect(doneState?.roundIndex).toBe(1);
    expect(doneState?.results[0]?.won).toBe(true);
  });
});
