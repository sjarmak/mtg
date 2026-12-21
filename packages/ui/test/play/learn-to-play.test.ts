// @vitest-environment jsdom
import { createElement as h } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { canonicalJson, EXAMPLE_CARDS, parseCard } from '@mtg/dsl';
import { botSeat, choose, createSession, humanSeat, replaySession, stateFingerprint } from '@mtg/kernel';
import type { GameSetup, Seat } from '@mtg/kernel';
import { greedyBot } from '@mtg/sim/bot';
import { strongBot } from '@mtg/sim/strong';
import { sha256Text } from '../../src/routes/analysis/calibration-read';
import { hashSource } from '../../src/app/router';
import { LabApp } from '../../src/dev/LabApp';
import { PlayLibrary, PLAY_LIBRARY_QUICK_BAND } from '../../src/routes/play/PlayLibrary';
import { LiveGame } from '../../src/routes/play/LiveGame';
import { dealDeckMatch } from '../../src/routes/play/deal';
import { buildPlayLibraryCatalog } from '../../src/routes/play/play-library-catalog';
import {
  clearLastMatchup,
  PLAY_LIBRARY_LAST_MATCHUP_KEY,
  readLastMatchup,
} from '../../src/routes/play/play-library-history';
import {
  listSavedGameRecords,
  SAVED_GAME_SCHEMA_VERSION,
  savedGameId,
  saveLocalGameRecord,
} from '../../src/replay/saved-games';
import type { PlayLibraryDeviceSnapshot } from '../../src/routes/play/play-library-model';
import {
  buildLearnToPlayEntries,
  isLearnToPlayLevelCompleted,
  LEARN_TO_PLAY_BUNDLE,
  LEARN_TO_PLAY_COMPLETED_KEY,
  LEARN_TO_PLAY_SHELF_LABEL,
  LearnToPlayBundleSchema,
  learnToPlayArtById,
  learnToPlayArtByName,
  readCompletedLearnToPlayLevels,
  resolveLearnToPlayDeckList,
  setLearnToPlayLevelCompleted,
} from '../../src/routes/play/learn-to-play';

function attr(node: unknown, name: string): string | null {
  return (node as { readonly getAttribute: (key: string) => string | null }).getAttribute(name);
}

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

describe('Learn to Play Magic offline bundle & kernel verification', () => {
  it('validates all 13 levels (8 basics + 5 archetype matchups), 40-card decks, native DSL cards, and art map', async () => {
    expect(LearnToPlayBundleSchema.safeParse(LEARN_TO_PLAY_BUNDLE).success).toBe(true);
    const digest = await sha256Text(canonicalJson(LEARN_TO_PLAY_BUNDLE.cards));
    expect(LEARN_TO_PLAY_BUNDLE.contentCode).toBe(`learn-to-play-${digest}`);

    expect(LEARN_TO_PLAY_BUNDLE.levels).toHaveLength(13);
    const artById = learnToPlayArtById();
    const artByName = learnToPlayArtByName();

    for (const card of LEARN_TO_PLAY_BUNDLE.cards) {
      const parsed = parseCard(card);
      expect(parsed.id).toBe(card.id);
      const uri = artById[card.id];
      expect(uri).toMatch(/^https:\/\/cards\.scryfall\.io\/art_crop\//u);
      expect(artByName[card.name.trim().toLocaleLowerCase()]).toBe(uri);
    }

    let deckCount = 0;
    const archetypeDeckIds = new Set<string>();
    for (const level of LEARN_TO_PLAY_BUNDLE.levels) {
      expect(level.whatYoullLearn.length).toBeGreaterThanOrEqual(3);
      expect(level.howToWin.length).toBeGreaterThan(10);
      for (const deck of level.decks) {
        deckCount += 1;
        if (deck.id.startsWith('archetype-')) archetypeDeckIds.add(deck.id);
        const resolved = resolveLearnToPlayDeckList(level.id, deck.id);
        expect(resolved.list.cards).toHaveLength(40);
        const slotSum = deck.slots.reduce((sum, slot) => sum + slot.count, 0);
        expect(slotSum).toBe(40);
      }
    }
    expect(deckCount).toBe(26);
    expect([...archetypeDeckIds].sort()).toEqual([
      'archetype-aggro',
      'archetype-control',
      'archetype-midrange',
      'archetype-ramp',
      'archetype-synergy',
    ]);

    const level6A = resolveLearnToPlayDeckList('learn-to-play:level-6', 'level-6-white-planeswalkers').list;
    const level6B = resolveLearnToPlayDeckList('learn-to-play:level-6', 'level-6-rg-planeswalkers').list;
    expect(level6A.cards.filter((card) => card.kind === 'planeswalker')).toHaveLength(4);
    expect(level6B.cards.filter((card) => card.kind === 'planeswalker')).toHaveLength(4);

    const level7A = resolveLearnToPlayDeckList('learn-to-play:level-7', 'level-7-wr-skyships').list;
    const level7B = resolveLearnToPlayDeckList('learn-to-play:level-7', 'level-7-ub-ironclads').list;
    expect(level7A.cards.filter((card) => card.subtypes.includes('Vehicle')).length).toBeGreaterThanOrEqual(
      6,
    );
    expect(level7B.cards.filter((card) => card.subtypes.includes('Vehicle')).length).toBeGreaterThanOrEqual(
      6,
    );

    const level8A = resolveLearnToPlayDeckList('learn-to-play:level-8', 'level-8-wg-auras').list;
    const level8B = resolveLearnToPlayDeckList('learn-to-play:level-8', 'level-8-wr-equipment').list;
    expect(level8A.cards.filter((card) => card.subtypes.includes('Aura')).length).toBeGreaterThanOrEqual(8);
    expect(level8B.cards.filter((card) => card.subtypes.includes('Equipment')).length).toBeGreaterThanOrEqual(
      6,
    );

    // Every Intro to Archetypes entry allows resolving any of the 5 archetype decks via deckOptions
    for (const levelId of [
      'learn-to-play:level-9',
      'learn-to-play:level-10',
      'learn-to-play:level-11',
      'learn-to-play:level-12',
      'learn-to-play:level-13',
    ]) {
      for (const deckId of archetypeDeckIds) {
        expect(resolveLearnToPlayDeckList(levelId, deckId).list.cards).toHaveLength(40);
      }
    }
    expect(() => resolveLearnToPlayDeckList('learn-to-play:level-1', 'archetype-aggro')).toThrow();
  });

  it('plays deterministic error-free games across all 13 levels on @mtg/kernel and @mtg/sim', () => {
    for (const level of LEARN_TO_PLAY_BUNDLE.levels) {
      const deckA = resolveLearnToPlayDeckList(level.id, level.decks[0].id).list;
      const deckB = resolveLearnToPlayDeckList(level.id, level.decks[1].id).list;
      const setup = {
        seed: `ltp-smoke-${level.id}`,
        decks: [deckA, deckB] as const,
        maximumTurns: 8,
      };
      const greedySeats = [botSeat(greedyBot(deckA.name)), botSeat(greedyBot(deckB.name))] as const;
      const first = createSession(setup, greedySeats);
      const replayed = replaySession(setup, greedySeats, first.choices);
      expect(first.result).not.toBeNull();
      expect(stateFingerprint(replayed.state)).toBe(stateFingerprint(first.state));

      const strongSetup = {
        seed: `ltp-strong-${level.id}`,
        decks: [deckA, deckB] as const,
        maximumTurns: 3,
      };
      const strongSeats = [
        botSeat(greedyBot(deckA.name)),
        botSeat(strongBot(deckB.name, { ownDeck: deckB.cards, opponentPool: deckA.cards })),
      ] as const;
      const strongSession = createSession(strongSetup, strongSeats);
      expect(strongSession.result).not.toBeNull();
    }
  });

  it('runs deterministic strongBot vs strongBot games across all 5 Intro to Archetypes matchups', () => {
    for (const levelId of [
      'learn-to-play:level-9',
      'learn-to-play:level-10',
      'learn-to-play:level-11',
      'learn-to-play:level-12',
      'learn-to-play:level-13',
    ]) {
      const level = LEARN_TO_PLAY_BUNDLE.levels.find((candidate) => candidate.id === levelId)!;
      const deckA = resolveLearnToPlayDeckList(level.id, level.decks[0].id).list;
      const deckB = resolveLearnToPlayDeckList(level.id, level.decks[1].id).list;
      const seats = [
        botSeat(strongBot(deckA.name, { ownDeck: deckA.cards, opponentPool: deckB.cards })),
        botSeat(strongBot(deckB.name, { ownDeck: deckB.cards, opponentPool: deckA.cards })),
      ] as const;
      const setup = { seed: `arch-strong-${level.id}`, decks: [deckA, deckB] as const, maximumTurns: 8 };
      const session = createSession(setup, seats);
      expect(session.result).not.toBeNull();
      expect(stateFingerprint(replaySession(setup, seats, session.choices).state)).toBe(
        stateFingerprint(session.state),
      );
    }
  }, 60_000);

  it('executes Level 6 Planeswalker loyalty abilities cleanly with strongBot', () => {
    const level6A = resolveLearnToPlayDeckList('learn-to-play:level-6', 'level-6-white-planeswalkers').list;
    const level6B = resolveLearnToPlayDeckList('learn-to-play:level-6', 'level-6-rg-planeswalkers').list;
    const level6Seats = [
      botSeat(strongBot(level6A.name, { ownDeck: level6A.cards, opponentPool: level6B.cards })),
      botSeat(strongBot(level6B.name, { ownDeck: level6B.cards, opponentPool: level6A.cards })),
    ] as const;
    const level6Setup = { seed: 'l6-mech-0', decks: [level6A, level6B] as const, maximumTurns: 12 };
    const level6Session = createSession(level6Setup, level6Seats);
    expect(level6Session.result).not.toBeNull();
    expect(stateFingerprint(replaySession(level6Setup, level6Seats, level6Session.choices).state)).toBe(
      stateFingerprint(level6Session.state),
    );
    expect(
      level6Session.events.some(
        (event) => event.type === 'countersChanged' && typeof event.loyalty === 'number' && event.loyalty > 0,
      ),
    ).toBe(true);
    expect(level6Session.events.some((event) => event.type === 'abilityActivated')).toBe(true);
  }, 30_000);

  it('executes Level 7 Vehicle Crew abilities cleanly with strongBot', () => {
    const level7A = resolveLearnToPlayDeckList('learn-to-play:level-7', 'level-7-wr-skyships').list;
    const level7B = resolveLearnToPlayDeckList('learn-to-play:level-7', 'level-7-ub-ironclads').list;
    const level7Seats = [
      botSeat(strongBot(level7A.name, { ownDeck: level7A.cards, opponentPool: level7B.cards })),
      botSeat(strongBot(level7B.name, { ownDeck: level7B.cards, opponentPool: level7A.cards })),
    ] as const;
    const level7Setup = { seed: 'l7-mech-1', decks: [level7A, level7B] as const, maximumTurns: 10 };
    const level7Session = createSession(level7Setup, level7Seats);
    expect(level7Session.result).not.toBeNull();
    expect(stateFingerprint(replaySession(level7Setup, level7Seats, level7Session.choices).state)).toBe(
      stateFingerprint(level7Session.state),
    );
    expect(level7Session.events.some((event) => event.type === 'creatureCrewedVehicle')).toBe(true);
  }, 30_000);

  it('executes Level 8 Aura and Equipment abilities cleanly with strongBot', () => {
    const level8A = resolveLearnToPlayDeckList('learn-to-play:level-8', 'level-8-wg-auras').list;
    const level8B = resolveLearnToPlayDeckList('learn-to-play:level-8', 'level-8-wr-equipment').list;
    const level8Seats = [
      botSeat(strongBot(level8A.name, { ownDeck: level8A.cards, opponentPool: level8B.cards })),
      botSeat(strongBot(level8B.name, { ownDeck: level8B.cards, opponentPool: level8A.cards })),
    ] as const;
    const level8Setup = { seed: 'l8-mech-2', decks: [level8A, level8B] as const, maximumTurns: 12 };
    const level8Session = createSession(level8Setup, level8Seats);
    expect(level8Session.result).not.toBeNull();
    expect(stateFingerprint(replaySession(level8Setup, level8Seats, level8Session.choices).state)).toBe(
      stateFingerprint(level8Session.state),
    );
    expect(level8Session.events.some((event) => event.type === 'abilityActivated')).toBe(true);
    expect(level8Session.events.some((event) => event.type === 'abilityTriggered')).toBe(true);
  }, 30_000);
});

describe('Learn to Play Magic PlayLibrary UX, Swap Sides, and completion tracking', () => {
  it('exposes all 13 levels (8 basics + 5 Intro to Archetypes matchups) in the Play Library catalog', () => {
    const entries = buildLearnToPlayEntries();
    expect(entries).toHaveLength(13);
    const catalog = buildPlayLibraryCatalog(emptySnapshot());
    const learnEntries = catalog.filter((entry) => entry.format === 'Learn to Play');
    expect(learnEntries).toHaveLength(13);
    expect(learnEntries.every((entry) => entry.status.playable)).toBe(true);
    expect(learnEntries.map((entry) => entry.learnToPlay?.level)).toEqual([
      1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13,
    ]);

    const archetypeEntries = learnEntries.slice(8);
    expect(archetypeEntries).toHaveLength(5);
    for (const entry of archetypeEntries) {
      expect(entry.contents.kind).toBe('decklist');
      if (entry.contents.kind === 'decklist') {
        expect(entry.contents.deckOptions?.map((option) => option.id)).toEqual([
          'archetype-aggro',
          'archetype-control',
          'archetype-ramp',
          'archetype-midrange',
          'archetype-synergy',
        ]);
      }
    }
  });

  it('renders lesson concepts, How to win, Swap Sides, detail inspection, and offline completion tracking', () => {
    const onLaunch = vi.fn();
    const firstRender = render(h(PlayLibrary, { snapshot: emptySnapshot(), onLaunch }));

    const shelf = screen.getByRole('region', { name: LEARN_TO_PLAY_SHELF_LABEL });
    expect(within(shelf).getByText('0/13 completed')).toBeTruthy();

    const level1Card = within(shelf).getByRole('article', {
      name: /Level 1 — Lands, Mana & Combat Basics lesson card/i,
    });
    expect(within(level1Card).getByText("What you'll learn")).toBeTruthy();
    expect(
      within(level1Card).getByText(/Attacking and blocking using Power and Toughness math/i),
    ).toBeTruthy();
    expect(within(level1Card).getByText(/How to win:/i)).toBeTruthy();

    // Swap sides flips deck selection & launch target
    fireEvent.click(within(level1Card).getByRole('button', { name: 'Swap sides' }));
    fireEvent.click(within(level1Card).getByRole('button', { name: 'Play as Green Pack' }));
    expect(onLaunch).toHaveBeenCalledWith(
      expect.objectContaining({
        kind: 'learn-to-play',
        levelId: 'learn-to-play:level-1',
        deckId: 'level-1-green-pack',
        opponentDeckId: 'level-1-white-vanguard',
      }),
      'bot',
    );

    // Mark Complete persists in localStorage across remounts
    fireEvent.click(within(level1Card).getByRole('button', { name: 'Mark Complete' }));
    expect(isLearnToPlayLevelCompleted('learn-to-play:level-1')).toBe(true);
    expect(within(shelf).getByText('1/13 completed')).toBeTruthy();
    expect(localStorage.getItem(LEARN_TO_PLAY_COMPLETED_KEY)).toContain('learn-to-play:level-1');

    firstRender.unmount();
    render(h(PlayLibrary, { snapshot: emptySnapshot(), onLaunch }));
    const remountedShelf = screen.getByRole('region', { name: LEARN_TO_PLAY_SHELF_LABEL });
    expect(within(remountedShelf).getByText('1/13 completed')).toBeTruthy();
    const remountedLevel1 = within(remountedShelf).getByRole('article', {
      name: /Level 1 — Lands, Mana & Combat Basics lesson card/i,
    });
    expect(within(remountedLevel1).getByTestId('learn-completed-badge')).toBeTruthy();

    // Detail sheet shows 40-card lists, Strong bot choice, lesson guide, and completion toggle
    fireEvent.click(
      within(remountedLevel1).getByRole('button', {
        name: /Inspect Level 1 — Lands, Mana & Combat Basics/i,
      }),
    );
    const dialog = screen.getByRole('dialog');
    expect(within(dialog).getByText('40 cards')).toBeTruthy();
    expect((within(dialog).getByRole('combobox', { name: 'Bot' }) as { value: string }).value).toBe('strong');
    expect(within(dialog).getByText(/auto-defaults to Learning/i)).toBeTruthy();
    expect(attr(within(dialog).getByRole('button', { name: 'Completed' }), 'aria-pressed')).toBe('true');

    // Toggle back to incomplete inside detail sheet
    fireEvent.click(within(dialog).getByRole('button', { name: 'Completed' }));
    expect(readCompletedLearnToPlayLevels().has('learn-to-play:level-1')).toBe(false);
    setLearnToPlayLevelCompleted('learn-to-play:level-2', true);
    expect(isLearnToPlayLevelCompleted('learn-to-play:level-2')).toBe(true);

    // Editorial Home shows 3 progressive levels and expands all 13 levels cleanly via Categories / "See all 13 levels"
    fireEvent.click(within(dialog).getByRole('button', { name: 'Close details' }));
    expect(
      screen.queryByRole('article', { name: /Level 9 — Archetypes: Aggro vs Control lesson card/i }),
    ).toBeNull();
    const categoriesGroup = screen.getByRole('group', { name: 'Categories' });
    fireEvent.click(within(categoriesGroup).getByRole('button', { name: 'Learn to Play' }));
    expect(
      screen.getByRole('article', { name: /Level 5 — Two-Color Fantasy Showdown lesson card/i }),
    ).toBeTruthy();
    expect(
      screen.getByRole('article', { name: /Level 6 — Planeswalkers & Loyalty Powers lesson card/i }),
    ).toBeTruthy();
    expect(
      screen.getByRole('article', { name: /Level 7 — Vehicles, Crew & Skyships lesson card/i }),
    ).toBeTruthy();
    expect(
      screen.getByRole('article', { name: /Level 8 — Auras, Equipment & Enchanted Champions lesson card/i }),
    ).toBeTruthy();
    expect(
      screen.getByRole('article', { name: /Level 9 — Archetypes: Aggro vs Control lesson card/i }),
    ).toBeTruthy();
    expect(
      screen.getByRole('article', { name: /Level 13 — Archetypes: Synergy vs Midrange lesson card/i }),
    ).toBeTruthy();
    expect(screen.queryByRole('button', { name: /Momir Basic/i })).toBeNull();
  });
});

describe('Learn to Play Magic launcher defaults in LabApp', () => {
  it('auto-defaults Read pace to Learning and keeps full-strength Strong bot on launch', async () => {
    localStorage.setItem('mtg.play.read-pace', 'short');
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => ({
        ok: false,
        status: 404,
        headers: { get: () => 'text/html' },
      })),
    );
    render(h(LabApp, { cards: EXAMPLE_CARDS }));

    const shelf = await screen.findByRole('region', { name: LEARN_TO_PLAY_SHELF_LABEL });
    const level1Card = within(shelf).getByRole('article', {
      name: /Level 1 — Lands, Mana & Combat Basics lesson card/i,
    });
    fireEvent.click(within(level1Card).getByRole('button', { name: 'Play as White Vanguard' }));

    await waitFor(() => {
      expect(hashSource()?.location.hash).toContain('#/play/constructed');
      expect(hashSource()?.location.hash).toContain('source=learn-to-play%3Alearn-to-play%3Alevel-1');
    });
    expect(await screen.findByRole('button', { name: 'Back to Play Library' })).toBeTruthy();

    // Opening hand Keep -> open TurnStops disclosure -> Card read time defaults to Learning
    fireEvent.click(screen.getAllByRole('button', { name: /Keep/i })[0]!);
    const turnToggle = await screen.findByRole('button', { name: /^Turn \d+:/i });
    fireEvent.click(turnToggle);
    const readPaceSelect = await screen.findByRole('combobox', { name: 'Card read time' });
    expect((readPaceSelect as { readonly value: string }).value).toBe('learning');

    // User's normal-mode read pace preference in localStorage remains untouched
    expect(localStorage.getItem('mtg.play.read-pace')).toBe('short');

    // Return to Play Library, swap sides, and relaunch as Green Pack
    fireEvent.click(screen.getByRole('button', { name: 'Back to Play Library' }));
    const returnedShelf = await screen.findByRole('region', { name: LEARN_TO_PLAY_SHELF_LABEL });
    const returnedLevel1 = within(returnedShelf).getByRole('article', {
      name: /Level 1 — Lands, Mana & Combat Basics lesson card/i,
    });
    fireEvent.click(within(returnedLevel1).getByRole('button', { name: 'Swap sides' }));
    fireEvent.click(within(returnedLevel1).getByRole('button', { name: 'Play as Green Pack' }));
    await waitFor(() => {
      expect(hashSource()?.location.hash).toContain('deck=level-1-green-pack');
      expect(hashSource()?.location.hash).toContain('against=level-1-white-vanguard');
    });
  });

  it('keeps strong bot policy by default and marks completion when a Learn to Play game finishes', () => {
    const deckA = resolveLearnToPlayDeckList('learn-to-play:level-1', 'level-1-white-vanguard').list;
    const deckB = resolveLearnToPlayDeckList('learn-to-play:level-1', 'level-1-green-pack').list;
    const dealt = dealDeckMatch(deckA, deckB, {
      seed: 'ltp-finish-test',
      opponent: 'strong',
      youName: deckA.name,
      opponentName: deckB.name,
    });
    expect(dealt.config.botPolicy).toBe('strong');
    expect(dealt.config.botThinks).toBe(true);

    const testSetup = { ...dealt.config.setup, maximumTurns: 30 };
    const botSeats = [botSeat(greedyBot(deckA.name)), botSeat(greedyBot(deckB.name))] as const;
    const finishedSession = createSession(testSetup, botSeats);
    expect(finishedSession.result).not.toBeNull();
    const onGameFinished = vi.fn();
    render(
      h(LiveGame, {
        config: { ...dealt.config, setup: testSetup, seats: botSeats },
        report: null,
        defaultReadPace: 'learning',
        onGameFinished,
      }),
    );
    expect(onGameFinished).toHaveBeenCalledTimes(1);
  });

  it('launches any archetype pair chosen from deckOptions in PlayLibraryDetail through LabApp', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => ({
        ok: false,
        status: 404,
        headers: { get: () => 'text/html' },
      })),
    );
    render(h(LabApp, { cards: EXAMPLE_CARDS }));

    const shelf = await screen.findByRole('region', { name: LEARN_TO_PLAY_SHELF_LABEL });
    fireEvent.click(within(shelf).getByRole('button', { name: 'See all 13 levels' }));
    const fullShelf = screen.getByRole('region', { name: LEARN_TO_PLAY_SHELF_LABEL });
    const level9Card = within(fullShelf).getByRole('article', {
      name: /Level 9 — Archetypes: Aggro vs Control lesson card/i,
    });
    fireEvent.click(
      within(level9Card).getByRole('button', {
        name: /Inspect Level 9 — Archetypes: Aggro vs Control/i,
      }),
    );

    const dialog = screen.getByRole('dialog');
    const yourDeckSelect = within(dialog).getByRole('combobox', { name: 'Your deck' });
    const opponentDeckSelect = within(dialog).getByRole('combobox', { name: 'Opponent deck' });
    fireEvent.change(yourDeckSelect, { target: { value: 'archetype-ramp' } });
    fireEvent.change(opponentDeckSelect, { target: { value: 'archetype-synergy' } });

    expect(within(dialog).getByText('Dragonlord Atarka')).toBeTruthy();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Play as Intro to Ramp' }));

    await waitFor(() => {
      expect(hashSource()?.location.hash).toContain('#/play/constructed');
      expect(hashSource()?.location.hash).toContain('source=learn-to-play%3Alearn-to-play%3Alevel-9');
      expect(hashSource()?.location.hash).toContain('deck=archetype-ramp');
      expect(hashSource()?.location.hash).toContain('against=archetype-synergy');
    });
    expect(await screen.findByRole('button', { name: 'Back to Play Library' })).toBeTruthy();
    expect(screen.getAllByRole('button', { name: /Keep/i }).length).toBeGreaterThan(0);
  });

  it('allows clearing Level 1 from both Last Matchup and Unfinished Saves cleanly', () => {
    const deckA = resolveLearnToPlayDeckList('learn-to-play:level-1', 'level-1-white-vanguard').list;
    const deckB = resolveLearnToPlayDeckList('learn-to-play:level-1', 'level-1-green-pack').list;
    const seed = 'learn-to-play/learn-to-play:level-1/clear-test';
    const setup: GameSetup = {
      seed,
      decks: [deckA, deckB],
      startingPlayer: 0,
      maximumTurns: 20,
    };
    const seats: readonly [Seat, Seat] = [humanSeat('You'), botSeat(greedyBot('Opponent'))];
    let session = createSession(setup, seats);
    for (let i = 0; i < 2 && session.result === null; i += 1) {
      session = choose(session, 0);
    }
    expect(session.result).toBeNull();
    const id = savedGameId('LTP', 'constructed', seed);
    expect(
      saveLocalGameRecord({
        schemaVersion: SAVED_GAME_SCHEMA_VERSION,
        id,
        setup,
        seed,
        choices: [...session.choices],
        setCode: 'LTP',
        format: 'constructed',
        timestamp: '2026-12-20T12:00:00.000Z',
        result: null,
        viewer: 0,
        names: ['You', 'Opponent'],
        botPolicy: 'strong',
        turns: session.state.turn.number,
        decisions: session.decisions,
        status: 'saved',
      }),
    ).toBe(true);

    const onLaunch = vi.fn();
    const firstRender = render(h(PlayLibrary, { snapshot: emptySnapshot(), onLaunch, onResume: vi.fn() }));
    const shelf = screen.getByRole('region', { name: LEARN_TO_PLAY_SHELF_LABEL });
    const level1Card = within(shelf).getByRole('article', {
      name: /Level 1 — Lands, Mana & Combat Basics lesson card/i,
    });
    expect(within(level1Card).getByText('Resume')).toBeTruthy();

    // Launch Level 1 so Last Matchup also populates for Level 1.
    fireEvent.click(within(level1Card).getByRole('button', { name: /Play as/i }));
    expect(readLastMatchup()?.entryId).toBe('learn-to-play:level-1');

    const quickBand = screen.getByRole('region', { name: PLAY_LIBRARY_QUICK_BAND });
    expect(within(quickBand).getByText('Unfinished Saves (1)')).toBeTruthy();
    expect(within(quickBand).getByText(/last matchup/i)).toBeTruthy();

    // Both Unfinished Save and Last Matchup for Level 1 show Clear buttons.
    const clearButtons = within(quickBand).getAllByRole('button', { name: 'Clear' });
    expect(clearButtons).toHaveLength(2);

    // Clear Unfinished Save (2-tap confirm) -> removes SavedGameRecord and Resume pill.
    fireEvent.click(clearButtons[0]!);
    fireEvent.click(within(quickBand).getByRole('button', { name: 'Confirm clear?' }));
    expect(listSavedGameRecords()).toHaveLength(0);
    expect(within(quickBand).queryByText(/Unfinished Saves \(/i)).toBeNull();
    expect(within(level1Card).queryByText('Resume')).toBeNull();

    // Clear Last Matchup -> removes PLAY_LIBRARY_LAST_MATCHUP_KEY and hides the empty Continue strip completely.
    fireEvent.click(within(quickBand).getByRole('button', { name: 'Clear' }));
    expect(readLastMatchup()).toBeNull();
    expect(localStorage.getItem(PLAY_LIBRARY_LAST_MATCHUP_KEY)).toBeNull();
    expect(screen.queryByRole('region', { name: PLAY_LIBRARY_QUICK_BAND })).toBeNull();

    firstRender.unmount();
    render(h(PlayLibrary, { snapshot: emptySnapshot(), onLaunch, onResume: vi.fn() }));
    expect(screen.queryByRole('region', { name: PLAY_LIBRARY_QUICK_BAND })).toBeNull();
  });
});
