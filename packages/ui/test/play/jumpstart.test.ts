// @vitest-environment jsdom
import { createElement as h } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { EXAMPLE_CARDS } from '@mtg/dsl';
import { botSeat, choose, createSession, humanSeat } from '@mtg/kernel';
import { strongBot } from '@mtg/sim/strong';
import { UI_SUBS, hashSource, parseHash, routeAt } from '../../src/app/router';
import { LabApp } from '../../src/dev/LabApp';
import {
  JUMPSTART_BUNDLE,
  JUMPSTART_PACKS,
  JUMPSTART_SET_CODE,
  combineJumpstartPacks,
} from '../../src/lab/jumpstart';
import {
  PlayLibraryEntrySchema,
  adaptJumpstartEntries,
  canLaunchLibraryEntry,
  playLibraryHashTarget,
} from '../../src/lab/play-library';
import {
  SAVED_GAME_SCHEMA_VERSION,
  reconstructSavedGameEventLog,
  saveLocalGameRecord,
  savedGameId,
  summarizeSavedGame,
} from '../../src/replay/saved-games';
import { PlayRoute } from '../../src/routes/PlayRoute';
import {
  JUMPSTART_BACK_LABEL,
  JUMPSTART_HEADING,
  JUMPSTART_PLAY_LABEL,
  JUMPSTART_RANDOMIZE_LABEL,
} from '../../src/routes/play/JumpstartRoute';
import { PLAY_LIBRARY_QUICK_BAND, PlayLibrary } from '../../src/routes/play/PlayLibrary';
import { clearLastMatchup, readLastMatchup } from '../../src/routes/play/play-library-history';
import type { PlayLibraryDeviceSnapshot } from '../../src/routes/play/play-library-model';
import { QUICK_EMBLEM_HUD_LABEL, QUICK_EMBLEM_TOGGLES_LABEL } from '../../src/routes/play/quick-emblems';
import { uiStyleSheet } from '../../src/styles/index';

function emptySnapshot(): PlayLibraryDeviceSnapshot {
  return {
    stagedSets: [],
    printedFormats: [],
    compiledMomir: null,
    compiledBattleBox: null,
    compiledHistoricalDecks: null,
    commanderTable: null,
    hasLegacyCube: false,
    nativeOnly: true,
    lanAvailable: false,
    qualifiedConstructedFormats: new Set(),
  };
}

beforeEach(() => {
  const source = hashSource();
  if (source !== null) source.location.hash = '#/play';
  localStorage.clear();
  clearLastMatchup();
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  localStorage.clear();
  clearLastMatchup();
});

describe('Jumpstart Two-Pack Mashups routing, library integration, and UI', () => {
  it('parses #/play/jumpstart cleanly without altering UI_SUBS.play', () => {
    expect(UI_SUBS.play).toEqual([
      'library',
      'constructed',
      'draft',
      'sealed',
      'commander',
      'momir',
      'battle-box',
    ]);
    expect(parseHash('#/play/jumpstart')).toEqual(routeAt('play', 'library', { view: 'jumpstart' }));
    expect(parseHash('#/play/jumpstart?pack1=goblins&pack2=dragons&start=1')).toEqual(
      routeAt('play', 'library', {
        view: 'jumpstart',
        pack1: 'goblins',
        pack2: 'dragons',
        start: '1',
      }),
    );

    const starterEntries = adaptJumpstartEntries();
    expect(starterEntries).toHaveLength(2);
    for (const entry of starterEntries) {
      expect(() => PlayLibraryEntrySchema.parse(entry)).not.toThrow();
      expect(canLaunchLibraryEntry(entry)).toBe(true);
    }
    expect(playLibraryHashTarget(starterEntries[0]!.target)).toEqual({
      mode: 'play',
      sub: 'library',
      params: { view: 'jumpstart', pack1: 'angels', pack2: 'wizards' },
    });
  });

  it('supports Pack 1 + Pack 2 selection, Randomize Both, Quick Emblems, and live launch in PlayLibrary & PlayLibraryDetail', () => {
    const onLaunch = vi.fn();
    render(h(PlayLibrary, { snapshot: emptySnapshot(), onLaunch }));

    fireEvent.click(screen.getByRole('button', { name: 'Quick Modes' }));
    const entryBtn = screen.getByRole('button', { name: /Jumpstart \(Two-Pack Mashup\)/i });
    fireEvent.click(entryBtn);

    const dialog = screen.getByRole('dialog', { name: /Jumpstart \(Two-Pack Mashup\) details/i });
    expect(within(dialog).getByText('40 cards')).toBeTruthy();

    const pack1Select = within(dialog).getByRole('combobox', { name: 'Jumpstart Pack 1' });
    const pack2Select = within(dialog).getByRole('combobox', { name: 'Jumpstart Pack 2' });
    fireEvent.change(pack1Select, { target: { value: 'goblins' } });
    fireEvent.change(pack2Select, { target: { value: 'elves' } });
    expect(within(dialog).getByText('Goblins + Elves · 40 cards')).toBeTruthy();

    const randomBtn = within(dialog).getByRole('button', { name: JUMPSTART_RANDOMIZE_LABEL });
    fireEvent.click(randomBtn);
    expect(within(dialog).queryByText('Goblins + Elves · 40 cards')).toBeNull();
    expect(within(dialog).getByText(/· 40 cards$/u)).toBeTruthy();

    const emblemGroup = within(dialog).getByRole('group', { name: QUICK_EMBLEM_TOGGLES_LABEL });
    fireEvent.click(within(emblemGroup).getByRole('button', { name: 'Cascade' }));

    fireEvent.click(within(dialog).getByRole('button', { name: JUMPSTART_PLAY_LABEL }));
    expect(onLaunch).toHaveBeenCalledTimes(1);
    const [target, opponent] = onLaunch.mock.calls[0]!;
    expect(opponent).toBe('bot');
    expect(target).toMatchObject({
      kind: 'jumpstart',
      quickEmblems: ['cascade'],
    });
    expect(readLastMatchup()?.title).toBe('Jumpstart (Two-Pack Mashup)');
    expect(readLastMatchup()?.summary).toContain('Cascade');
  });

  it('renders JumpstartRoute through PlayRoute, supports Randomize Both + Quick Emblems, and launches Strong Bot offline', () => {
    render(
      h(PlayRoute, {
        sub: 'library',
        jumpstart: {},
      }),
    );

    expect(screen.getByRole('heading', { name: JUMPSTART_HEADING })).toBeTruthy();
    const pack1Group = screen.getByRole('group', { name: 'Pack 1 themes' });
    const pack2Group = screen.getByRole('group', { name: 'Pack 2 themes' });
    expect(within(pack1Group).getAllByRole('button')).toHaveLength(JUMPSTART_PACKS.length);
    expect(within(pack2Group).getAllByRole('button')).toHaveLength(JUMPSTART_PACKS.length);

    fireEvent.click(within(pack1Group).getByRole('button', { name: 'Pack 1: Zombies' }));
    fireEvent.click(within(pack2Group).getByRole('button', { name: 'Pack 2: Dragons' }));
    expect(screen.getByRole('heading', { name: 'Zombies + Dragons' })).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: JUMPSTART_RANDOMIZE_LABEL }));
    const preview = screen.getByRole('region', { name: 'Combined 40-card deck preview' });
    expect(within(preview).getByText(/40 cards ·/u)).toBeTruthy();

    const emblemGroup = screen.getByRole('group', { name: QUICK_EMBLEM_TOGGLES_LABEL });
    fireEvent.click(within(emblemGroup).getByRole('button', { name: 'Omniscience' }));

    fireEvent.click(screen.getByRole('button', { name: JUMPSTART_PLAY_LABEL }));
    const hud = screen.getByRole('group', { name: QUICK_EMBLEM_HUD_LABEL });
    expect(within(hud).getByText('Omni')).toBeTruthy();
    expect(screen.getByRole('button', { name: JUMPSTART_BACK_LABEL })).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: JUMPSTART_BACK_LABEL }));
    expect(screen.getByRole('heading', { name: JUMPSTART_HEADING })).toBeTruthy();
  });

  it('launches #/play/jumpstart in LabApp and preserves JMP naming in Unfinished Saves & Replays', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => ({
        ok: false,
        status: 404,
        headers: { get: () => 'text/html' },
      })),
    );
    const source = hashSource();
    if (source !== null) source.location.hash = '#/play/jumpstart';

    render(h(LabApp, { cards: EXAMPLE_CARDS }));
    expect(await screen.findByRole('heading', { name: JUMPSTART_HEADING })).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Pack 1: Angels' }));
    fireEvent.click(screen.getByRole('button', { name: 'Pack 2: Artifacts' }));
    fireEvent.click(screen.getByRole('button', { name: JUMPSTART_PLAY_LABEL }));

    await waitFor(() => {
      expect(screen.getByRole('button', { name: JUMPSTART_BACK_LABEL })).toBeTruthy();
    });
    expect(hashSource()?.location.hash).toContain('pack1=angels');
    expect(hashSource()?.location.hash).toContain('pack2=artifacts');
    expect(hashSource()?.location.hash).toContain('start=1');

    // Verify Unfinished Save + Replay naming and event log reconstruction for Jumpstart
    const playerMashup = combineJumpstartPacks('angels', 'artifacts');
    const botMashup = combineJumpstartPacks('zombies', 'dragons');
    const seed = 'jumpstart-save-test-1';
    const setup = {
      seed,
      decks: [playerMashup.deckList, botMashup.deckList] as const,
    };
    const seats = [
      humanSeat('You'),
      botSeat(strongBot('Opponent', { ownDeck: botMashup.cards, opponentPool: playerMashup.cards })),
    ] as const;
    let session = createSession(setup, seats);
    if (session.pending !== null) {
      session = choose(session, 0);
    }
    const artById: Record<string, string> = {};
    for (const card of [...playerMashup.cards, ...botMashup.cards]) {
      const uri = JUMPSTART_BUNDLE.art[card.id];
      if (uri !== undefined) artById[card.id] = uri;
    }
    const id = savedGameId(JUMPSTART_SET_CODE, 'jumpstart', seed);
    saveLocalGameRecord({
      schemaVersion: SAVED_GAME_SCHEMA_VERSION,
      id,
      setup,
      seed,
      choices: [...session.choices],
      setCode: JUMPSTART_SET_CODE,
      format: 'jumpstart',
      timestamp: '2026-12-21T12:00:00.000Z',
      result: null,
      viewer: 0,
      names: ['You', 'Opponent'],
      botPolicy: 'strong',
      turns: 2,
      decisions: 1,
      status: 'saved',
      artById,
    });

    const summary = summarizeSavedGame({
      schemaVersion: SAVED_GAME_SCHEMA_VERSION,
      id,
      setup,
      seed,
      choices: [...session.choices],
      setCode: JUMPSTART_SET_CODE,
      format: 'jumpstart',
      timestamp: '2026-12-21T12:00:00.000Z',
      result: null,
      viewer: 0,
      names: ['You', 'Opponent'],
      botPolicy: 'strong',
      turns: 2,
      decisions: 1,
      status: 'saved',
      artById,
    });
    expect(summary.setCode).toBe('JMP');
    expect(summary.format).toBe('jumpstart');
    expect(summary.seats.map((seat) => seat.deck)).toEqual(['Angels + Artifacts', 'Zombies + Dragons']);

    const log = reconstructSavedGameEventLog({
      schemaVersion: SAVED_GAME_SCHEMA_VERSION,
      id,
      setup,
      seed,
      choices: [...session.choices],
      setCode: JUMPSTART_SET_CODE,
      format: 'jumpstart',
      timestamp: '2026-12-21T12:00:00.000Z',
      result: null,
      viewer: 0,
      names: ['You', 'Opponent'],
      botPolicy: 'strong',
      turns: 2,
      decisions: 1,
      status: 'saved',
      artById,
    });
    expect(log.games[0]?.seats.map((seat) => seat.deck)).toEqual(['Angels + Artifacts', 'Zombies + Dragons']);

    cleanup();
    render(h(PlayLibrary, { snapshot: emptySnapshot(), onLaunch: vi.fn() }));
    const continueRegion = screen.getByRole('region', { name: PLAY_LIBRARY_QUICK_BAND });
    expect(within(continueRegion).getByText(/Angels \+ Artifacts vs Zombies \+ Dragons/u)).toBeTruthy();
    const css = uiStyleSheet();
    expect(css).toContain('.mtg-jumpstart__pack-btn');
    expect(css).toContain('.mtg-jumpstart__preview');
  });
});
